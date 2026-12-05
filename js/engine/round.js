// @ts-check
/**
 * round.js — one round: dealing, playing a card, passing, the Sure / Not-sure calls, and when the host must move
 * for a player (AI think time, turn timer, people who are away).
 *
 * Every function here changes the GameState it's given (only the host runs them) and reaches the outside world
 * only through `env`: the clock, the random numbers and `emit` for stats, log entries and notices. That keeps the
 * engine runnable in Node tests and, later, on a server.
 *
 * Depends on: cards.js, ai.js, match.js (round end and seats; the two import each other, functions only),
 * model/settings.js. Used by: engine/actions.js, sync (the host).
 * Never put here: DOM, Firebase, Date.now(), Math.random(), localStorage.
 */

import {
  CARD_PATTERN,
  RANK_LABEL,
  SUIT_SYMBOL,
  OPENING_CARD,
  fitsPiles,
  emptyPiles,
  fullDeck,
  shuffle,
  canGoOutAlone,
} from './cards.js?v=A.15';
import { pickCard } from './ai.js?v=A.15';
import { endRound, seatWaitingPlayers, aiLevelOf } from './match.js?v=A.15';
import { settingsOf } from '../model/settings.js?v=A.15';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').Card} Card */
/** @typedef {import('./ai.js').AiView} AiView */

/**
 * What the engine may use from the outside world. The page passes the real clock and Math.random; tests pass
 * fixed ones.
 * @typedef {object} EngineEnv
 * @property {() => number} now        Server time in ms (the phone's clock corrected by Firebase's offset).
 * @property {() => number} random     Like Math.random.
 * @property {(event: EngineEvent) => void} emit  Stats, log entries and notices. Performed at once, in order.
 * @property {() => string|null} newRoundStatsId  A fresh id for this round's stats, or null when offline.
 */

/**
 * Something the outside world should do. The engine never does I/O itself.
 * @typedef {{type: 'roundDealt', roundStatsId: string, round: number, players: number, humans: number}
 *   | {type: 'roundFinished', roundStatsId: string, durationMs: number, players: number, humans: number, aiWon: boolean}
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

/** Only the last few calls are kept; each phone shows each call id once. */
const ANNOUNCEMENTS_KEPT = 8;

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
 * Is this card a legal play right now? Malformed codes from the network are never legal.
 * @param {GameState} gameState
 * @param {Card} card
 */
export function isLegalMove(gameState, card) {
  if (!CARD_PATTERN.test(card)) return false;
  return fitsPiles(card, gameState.piles, !!gameState.isFirstMove);
}

/** @param {GameState} gameState @param {number} seat @returns {Card[]} The cards this seat may play now. */
export const legalMoves = (gameState, seat) =>
  (gameState.hands[seat] || []).filter(card => isLegalMove(gameState, card));

/**
 * What a player at this seat may see. AI players get only this, never other hands.
 * @param {GameState} gameState
 * @param {number} seat
 * @returns {AiView}
 */
export function aiViewFor(gameState, seat) {
  return {
    me: seat,
    piles: gameState.piles,
    isFirstMove: !!gameState.isFirstMove,
    cardsLeft: gameState.hands.map(hand => (hand || []).length),
    calls: gameState.calls || {},
    history: (gameState.history || []).slice(),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------------------------

/**
 * Plays a card for a seat. Refuses (returns false) a card the seat doesn't hold or that doesn't fit, so a bad
 * message from the network can't change the game. Playing the last card ends the round.
 * @param {GameState} gameState
 * @param {number} seat
 * @param {Card} card
 * @param {EngineEnv} env
 * @returns {boolean} Whether the card was played.
 */
export function playCard(gameState, seat, card, env) {
  const hand = gameState.hands[seat];
  const position = hand.indexOf(card);
  if (position < 0 || !isLegalMove(gameState, card)) return false;
  hand.splice(position, 1);
  const rank = parseInt(card, 10);
  const suit = /** @type {'S'|'H'|'C'|'D'} */ (card.slice(-1));
  const pile = gameState.piles[suit];
  gameState.piles[suit] = pile ? [Math.min(pile[0], rank), Math.max(pile[1], rank)] : [7, 7];
  gameState.isFirstMove = false;
  gameState.lastMove = { seat, card };
  gameState.statusLine = nameOfSeat(gameState, seat) + ' played ' + RANK_LABEL[rank] + SUIT_SYMBOL[suit];
  recordMove(gameState, seat, card);
  if (!hand.length) {
    endRound(gameState, seat, env);
  } else {
    startNextTurn(gameState, seat, SETTLE_MS.play, env);
    makeCalls(gameState, env);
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
  gameState.turn = (seat + 1) % gameState.seats.length;
  gameState.turnStartsAt = env.now() + settleMs;
}

// ---------------------------------------------------------------------------------------------------------------
// Sure / Not-sure calls (A.5)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Can this seat go out on its own? Malformed cards are ignored.
 * @param {GameState} gameState
 * @param {number} seat
 */
export const isSure = (gameState, seat) =>
  canGoOutAlone(
    (gameState.hands[seat] || []).filter(card => CARD_PATTERN.test(card)),
    gameState.piles
  );

/**
 * The game makes everyone's calls, after every play: on reaching 2 cards and again at 1 card, and out of turn
 * when someone's play unblocks a Not-sure player ("now SURE"). Sure never turns back into Not sure, so only that
 * one change is announced out of turn.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
export function makeCalls(gameState, env) {
  gameState.calls = gameState.calls || {};
  gameState.announcements = Array.isArray(gameState.announcements) ? gameState.announcements : [];
  gameState.seats.forEach((_, seat) => {
    const cardsLeft = (gameState.hands[seat] || []).length;
    if (cardsLeft < 1 || cardsLeft > 2) return;
    const call = /** @type {'sure'|'unsure'} */ (isSure(gameState, seat) ? 'sure' : 'unsure');
    const previous = gameState.calls[seat];
    const isNewCount = !previous || previous.cardsLeft !== cardsLeft;
    if (!isNewCount && previous.call === call) return;
    gameState.calls[seat] = { call, cardsLeft };
    if (!isNewCount && call !== 'sure') return;
    const announcement = {
      id: [gameState.round, gameState.moveCount || 0, seat, cardsLeft, call].join('-'),
      seat,
      call,
      cardsLeft,
      outOfTurn: !isNewCount,
      at: env.now(),
    };
    gameState.announcement = announcement; // the latest alone, for pages before A.5
    gameState.announcements = gameState.announcements.concat([announcement]).slice(-ANNOUNCEMENTS_KEPT);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Dealing
// ---------------------------------------------------------------------------------------------------------------

/**
 * Clears the board for a new round (or for the lobby).
 * @param {GameState} gameState
 */
export function clearBoard(gameState) {
  gameState.hands = [];
  gameState.piles = emptyPiles();
  gameState.lastMove = null;
  gameState.isFirstMove = true;
  gameState.lastCardBySeat = {};
  gameState.history = [];
  gameState.calls = {};
  gameState.announcement = null;
  gameState.announcements = [];
}

/**
 * Deals a round: seats anyone waiting for a seat, shuffles, deals the whole deck round-robin, and gives the first
 * turn to whoever holds 7♥. Needs 3–8 seats. A round dealt while first place is tied is the sudden-death round.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
export function dealRound(gameState, env) {
  seatWaitingPlayers(gameState, env);
  const players = gameState.seats.length;
  if (players < 3 || players > 8) return;
  const deck = fullDeck();
  shuffle(deck, env.random);
  clearBoard(gameState);
  gameState.hands = gameState.seats.map(() => []);
  deck.forEach((card, index) => gameState.hands[index % players].push(card));
  while (gameState.scores.length < players) gameState.scores.push(0);
  gameState.phase = 'play';
  gameState.round++;
  gameState.suddenDeathRound =
    gameState.suddenDeathSeats && gameState.suddenDeathSeats.length ? gameState.round : 0;
  gameState.turn = gameState.hands.findIndex(hand => hand.includes(OPENING_CARD));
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
  gameState.statusLine =
    (gameState.suddenDeathRound ? 'Sudden death' : 'Round ' + ((gameState.finishedRounds || 0) + 1)) +
    ' — ' +
    nameOfSeat(gameState, gameState.turn) +
    ' opens with 7♥';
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
 * @returns {{dueMs: number, reason: ''|'away'|'time'|'old'}}
 */
export function turnDeadline(gameState, { isAway, awayForMs, isMe, pageProtocol }) {
  const seat = gameState.turn;
  const player = gameState.seats[seat];
  const canPlay = legalMoves(gameState, seat).length > 0;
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
  if (legalMoves(gameState, seat).length > 0) {
    const card = pickCard(
      player.isAI ? aiLevelOf(gameState, player) : 'classic',
      gameState.hands[seat],
      aiViewFor(gameState, seat),
      env.random
    );
    if (!card || !playCard(gameState, seat, card, env)) return false;
    if (reason === 'away') gameState.statusLine += ' (AI stood in)';
  } else {
    passTurn(gameState, seat, env);
  }
  if (reason && gameState.lastMove) gameState.lastMove.autoReason = reason;
  return true;
}
