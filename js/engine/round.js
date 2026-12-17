// @ts-check
/**
 * round.js — one round, for any game: dealing, playing a card, passing, turns and the move history, and when the
 * host must move for a player (AI think time, turn timer, people who are away). The game's own rules come from the
 * game module in env.game (see game.js).
 *
 * Every function here changes the GameState it's given (only the host runs them) and reaches the outside world
 * only through `env`: the clock, the random numbers and `emit` for stats, log entries and notices. That keeps the
 * engine runnable in Node tests and, later, on a server.
 *
 * Depends on: cards.js, match.js (round end and seats; the two import each other, functions only),
 * model/settings.js, and the game module passed in env. Used by: engine/actions.js, sync (the host).
 * Never put here: DOM, Firebase, Date.now(), Math.random(), localStorage.
 */

import { RANK_LABEL, SUIT_SYMBOL } from './cards.js?v=A.23';
import { endRound, seatWaitingPlayers, aiLevelOf } from './match.js?v=A.23';
import { settingsOf, publicAiLevel, lengthOf } from '../model/settings.js?v=A.23';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').Card} Card */
/** @typedef {import('./game.js').GameModule} GameModule */

/**
 * What the engine may use from the outside world. The page passes the real clock and Math.random; tests pass
 * fixed ones.
 * @typedef {object} EngineEnv
 * @property {() => number} now        Server time in ms (the phone's clock corrected by Firebase's offset).
 * @property {() => number} random     Like Math.random.
 * @property {(event: EngineEvent) => void} emit  Stats, log entries and notices. Performed at once, in order.
 * @property {() => string|null} newRoundStatsId  A fresh, globally unique stats id (a round's or, since A.23, a
 *   match's), or null when offline.
 * @property {GameModule} game        The table's game.
 * @property {(playerId: string) => boolean} [isOnline]  Who is at the table right now (the host's presence list).
 */

/**
 * Something the outside world should do. The engine never does I/O itself.
 * @typedef {{type: 'roundDealt', roundStatsId: string, round: number, players: number, humans: number}
 *   | {type: 'roundFinished', roundStatsId: string, durationMs: number, players: number, humans: number, aiWon: boolean}
 *   | {type: 'matchStarted', matchStatsId: string, length: import('../model/schema.js').GameLength, players: number, humans: number}
 *   | {type: 'matchFinished', matchStatsId: string, how: 'won'|'early', finishedRounds: number, championIsAI: boolean, tieBreak: string}
 *   | {type: 'log', entry: Object<string, *>}
 *   | {type: 'notice', text: string}
 *   | {type: 'settingsChanged', settings: import('../model/schema.js').Settings}} EngineEvent
 */

/**
 * How long a move takes to settle on every phone before the next turn starts: the card flies in and lands, the name
 * tag fades. The next player's turn (and timer) begins only then (A.3).
 */
export const SETTLE_MS = { play: 1600, pass: 1200 };

/** Only the last few moves are kept for the "Recent" line and the AI; the move count is what tells moves apart. */
const HISTORY_LENGTH = 8;

// ---------------------------------------------------------------------------------------------------------------
// Looking things up
// ---------------------------------------------------------------------------------------------------------------

/**
 * @param {GameState} gameState
 * @param {string} playerId
 * @returns {number} The player's seat, or -1.
 */
export const seatOfPlayer = (gameState, playerId) =>
  gameState.seats.findIndex(seat => seat.playerId === playerId);

/** @param {GameState} gameState @param {number} seat */
export const nameOfSeat = (gameState, seat) => (gameState.seats[seat] ? gameState.seats[seat].name : '?');

/** @param {GameState} gameState @returns {string[]} */
export const seatNames = gameState => gameState.seats.map(seat => String(seat.name || '?'));

/** @param {GameState} gameState @returns {number} How many seats are people (not AI). */
export const humanCount = gameState => gameState.seats.filter(seat => !seat.isAI).length;

/**
 * The cards this seat may play now (the game's rules); empty means the seat must pass.
 * @param {GameState} gameState
 * @param {number} seat
 * @param {GameModule} game
 * @returns {Card[]}
 */
export const legalMoves = (gameState, seat, game) => game.legalMoves(gameState, seat);

// ---------------------------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------------------------

/**
 * Plays a card for a seat. The game refuses (false) a card the seat doesn't hold or that isn't legal, so a bad
 * message from the network can't change the game. When the play ends the round, the round is scored; otherwise
 * the next turn is set up and the game makes its calls.
 * @param {GameState} gameState
 * @param {number} seat
 * @param {Card} card
 * @param {EngineEnv} env
 * @returns {boolean} Whether the card was played.
 */
export function playCard(gameState, seat, card, env) {
  if (!env.game.playCard(gameState, seat, card)) return false;
  const rank = parseInt(card, 10);
  const suit = /** @type {'S'|'H'|'C'|'D'} */ (card.slice(-1));
  gameState.lastMove = { seat, card };
  gameState.statusLine = nameOfSeat(gameState, seat) + ' played ' + RANK_LABEL[rank] + SUIT_SYMBOL[suit];
  recordMove(gameState, seat, card);
  const winner = env.game.roundWinner(gameState, seat);
  if (winner >= 0) {
    endRound(gameState, winner, env);
  } else {
    startNextTurn(gameState, seat, SETTLE_MS.play, env);
    env.game.updateCalls(gameState, env);
  }
  return true;
}

/**
 * Passes the turn. The caller checks that the seat really has no legal card (you must play if you can).
 * @param {GameState} gameState
 * @param {number} seat
 * @param {EngineEnv} env
 */
export function passTurn(gameState, seat, env) {
  gameState.lastMove = { seat, isPass: true };
  recordMove(gameState, seat, 'pass');
  gameState.statusLine = nameOfSeat(gameState, seat) + ' passed';
  startNextTurn(gameState, seat, SETTLE_MS.pass, env);
}

/**
 * Counts the move and keeps it in the short history. Every phone spots a new move by the move count, never by the
 * history's length (the history is capped).
 * @param {GameState} gameState
 * @param {number} seat
 * @param {Card|'pass'} card
 */
function recordMove(gameState, seat, card) {
  gameState.moveCount = (gameState.moveCount || 0) + 1;
  gameState.lastCardBySeat = gameState.lastCardBySeat || {};
  gameState.lastCardBySeat[seat] = card;
  gameState.history = (gameState.history || []).concat([{ seat, card }]).slice(-HISTORY_LENGTH);
}

/**
 * Hands the turn to the next seat. Its clock starts only once the move has settled on every phone.
 * @param {GameState} gameState
 * @param {number} seat  The seat that just moved.
 * @param {number} settleMs
 * @param {EngineEnv} env
 */
function startNextTurn(gameState, seat, settleMs, env) {
  gameState.turn = env.game.nextSeat
    ? env.game.nextSeat(gameState, seat)
    : (seat + 1) % gameState.seats.length;
  gameState.turnStartsAt = env.now() + settleMs;
}

// ---------------------------------------------------------------------------------------------------------------
// Dealing
// ---------------------------------------------------------------------------------------------------------------

/**
 * Clears the board for a new round (or for the lobby): the hands, the move history and the calls here, the game's
 * own table (piles, a trick …) in the game module.
 * @param {GameState} gameState
 * @param {GameModule} game
 */
export function clearBoard(gameState, game) {
  gameState.hands = [];
  game.clearBoard(gameState);
  gameState.lastMove = null;
  gameState.lastCardBySeat = {};
  gameState.history = [];
  gameState.calls = {};
  gameState.announcement = null;
  gameState.announcements = [];
}

/**
 * Deals a round: seats anyone waiting for a seat, then (with enough players for the game) shuffles, deals, and
 * gives the first turn to whoever the game says. A round dealt while first place is tied is the sudden-death round.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
export function dealRound(gameState, env) {
  seatWaitingPlayers(gameState, env);
  const players = gameState.seats.length;
  if (players < env.game.players.min || players > env.game.players.max) return;
  const deck = env.game.newDeck(env.random);
  clearBoard(gameState, env.game);
  gameState.hands = env.game.dealHands(deck, players);
  while (gameState.scores.length < players) gameState.scores.push(0);
  gameState.phase = 'play';
  const isFirstDeal = !gameState.round;
  gameState.round++;
  gameState.suddenDeathRound =
    gameState.suddenDeathSeats && gameState.suddenDeathSeats.length ? gameState.round : 0;
  gameState.turn = env.game.firstTurn(gameState);
  gameState.turnStartsAt = env.now();
  // this round's stats id lives in the state, so a new host can still record the round's end
  gameState.roundStats = null;
  const roundStatsId = env.newRoundStatsId();
  if (roundStatsId) {
    gameState.roundStats = { id: roundStatsId, round: gameState.round, dealtAt: env.now() };
    env.emit({
      type: 'roundDealt',
      roundStatsId,
      round: gameState.round,
      players,
      humans: humanCount(gameState),
    });
  }
  if (isFirstDeal) startMatchStats(gameState, players, env);
  gameState.statusLine =
    (gameState.suddenDeathRound ? 'Sudden death' : 'Round ' + ((gameState.finishedRounds || 0) + 1)) +
    ' — ' +
    nameOfSeat(gameState, gameState.turn) +
    env.game.openingText(gameState);
  env.emit({
    type: 'log',
    entry: {
      kind: 'deal',
      round: gameState.round,
      suddenDeath: !!gameState.suddenDeathRound,
      seatNames: seatNames(gameState),
      aiCount: gameState.seats.filter(seat => seat.isAI).length,
    },
  });
}

/**
 * The match's first deal (A.23): a stats id for the whole match, kept in the state like the round's, so whichever
 * phone hosts at the end can record how it ended. Offline, the match goes unrecorded.
 * @param {GameState} gameState
 * @param {number} players
 * @param {EngineEnv} env
 */
function startMatchStats(gameState, players, env) {
  const matchStatsId = env.newRoundStatsId();
  gameState.matchStatsId = matchStatsId;
  if (!matchStatsId) return;
  env.emit({
    type: 'matchStarted',
    matchStatsId,
    length: lengthOf(gameState),
    players,
    humans: humanCount(gameState),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// When the host moves for a player
// ---------------------------------------------------------------------------------------------------------------

/** An AI about to play its last card plays after 1 s instead of its think time (A.1). */
const AI_GOING_OUT_MS = 1000;
/** A disconnected person's turn: the AI plays after 8 s, and after 1.4 s once they've been gone 30 s. */
const AWAY_FIRST_MS = 8000;
const AWAY_LONG_GONE_MS = 30000;
const AWAY_LATER_MS = 1400;
/** Grace after the turn timer, so a tap made in the last second still arrives. */
const TIMER_GRACE_MS = 1000;
/** A page older than protocol 2 has no Pass button, so the host passes for it quickly. */
const OLD_PAGE_PASS_MS = 1300;
const PASS_BUTTON_PROTOCOL = 2;

/**
 * How long the seat on turn may take before the host moves for it, and why.
 * @param {GameState} gameState
 * @param {object} seatInfo
 * @param {boolean} seatInfo.isAway       A person who isn't online (and isn't this phone).
 * @param {number} seatInfo.awayForMs
 * @param {boolean} seatInfo.isMe         The seat belongs to this phone's player.
 * @param {number|undefined} seatInfo.pageProtocol  The player's page protocol (presence `v`).
 * @param {GameModule} game
 * @returns {{dueMs: number, reason: ''|'away'|'time'|'old'}}
 */
export function turnDeadline(gameState, { isAway, awayForMs, isMe, pageProtocol }, game) {
  const seat = gameState.turn;
  const player = gameState.seats[seat];
  const canPlay = game.legalMoves(gameState, seat).length > 0;
  const settings = settingsOf(gameState);
  if (player.isAI) {
    const goingOut = canPlay && gameState.hands[seat].length === 1;
    return { dueMs: goingOut ? AI_GOING_OUT_MS : settings.aiThinkSeconds * 1000, reason: '' };
  }
  if (isAway) return { dueMs: awayForMs > AWAY_LONG_GONE_MS ? AWAY_LATER_MS : AWAY_FIRST_MS, reason: 'away' };
  /** @type {{dueMs: number, reason: ''|'away'|'time'|'old'}} */
  let deadline = { dueMs: Infinity, reason: '' };
  if (settings.turnTimerSeconds)
    deadline = { dueMs: settings.turnTimerSeconds * 1000 + TIMER_GRACE_MS, reason: 'time' };
  if (!canPlay && !isMe && !((pageProtocol || 0) >= PASS_BUTTON_PROTOCOL))
    deadline = { dueMs: OLD_PAGE_PASS_MS, reason: 'old' };
  return deadline;
}

/**
 * The host moves for the seat on turn: an AI player plays its own level; a person who is away or out of time gets
 * Classic, whatever the table's level, so they are neither punished nor helped. With no legal card, it passes.
 * @param {GameState} gameState
 * @param {''|'away'|'time'|'old'} reason
 * @param {EngineEnv} env
 * @returns {boolean} Whether a move was made.
 */
export function moveForTurn(gameState, reason, env) {
  const seat = gameState.turn;
  const player = gameState.seats[seat];
  if (env.game.legalMoves(gameState, seat).length > 0) {
    const style = player.isAI ? publicAiLevel(aiLevelOf(gameState, player)) : 'classic';
    const card = env.game.ai.pick(style, gameState, seat, env.random, env.now);
    if (!card || !playCard(gameState, seat, card, env)) return false;
    if (reason === 'away') gameState.statusLine += ' (AI stood in)';
  } else {
    passTurn(gameState, seat, env);
  }
  if (reason && gameState.lastMove) gameState.lastMove.autoReason = reason;
  return true;
}
