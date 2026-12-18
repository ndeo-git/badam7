// @ts-check
/**
 * view.js — what the screens need to know about the game state, computed the same way on every phone: my seat,
 * names, who is online, hints, the match progress line, the limit-bust tease, card and name markup.
 * Read-only: nothing here changes the state (only the host's engine does).
 *
 * Depends on: session.js, storage.js, engine (lookups), model/settings.js, ui/dom.js.
 * Never put here: Firebase code, event handlers.
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import {
  SUITS,
  SUIT_SYMBOL,
  RANK_LABEL,
  CARD_PATTERN,
  parseCard,
  isRedSuit,
} from '../engine/cards.js?v=A.25';
import { seatOfPlayer, nameOfSeat } from '../engine/round.js?v=A.25';
import { cleanTableName, cleanName, maySpeak } from '../engine/actions.js?v=A.25';
import { gameFor } from '../games/index.js?v=A.25';
import {
  seatIndexById,
  aiLevelOf,
  isMatchOn,
  isGameOverShown,
  MAX_SEATS,
  seatLimit,
} from '../engine/match.js?v=A.25';
import {
  settingsOf,
  lengthOf,
  AI_LEVELS,
  PUBLIC_AI_LEVELS,
  AI_LEVEL_NAMES,
  publicAiLevel,
} from '../model/settings.js?v=A.25';
import { escapeHtml, andList } from './dom.js?v=A.25';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').Seat} Seat */
/** @typedef {import('../model/schema.js').Card} Card */

/** The state this phone draws. Callers check it's there first. */
export const game = () => /** @type {GameState} */ (session.gameState);

/** @returns {number} My seat, or -1 when I'm watching. */
export const mySeat = () => (session.gameState ? seatOfPlayer(session.gameState, session.playerId) : -1);

/** @param {number} seat */
export const nameOf = seat => nameOfSeat(game(), seat);

/** @param {number} seat @returns {Card[]} */
export const movesOf = seat => activeGame().legalMoves(game(), seat);

/** The table's game module. */
export const activeGame = () => gameFor(session.gameId);

/** AI players never go away; people are "up" when online (my own seat always is). @param {Seat} seat */
export const isPresent = seat =>
  !!seat.isAI || session.online.has(seat.playerId) || seat.playerId === session.playerId;

/** How long someone who dropped shows as "reconnecting…" before "away" (the AI moves faster for them after this). */
export const RECONNECTING_MS = 30000;

/**
 * Did this person drop moments ago (A.17)? Then the table shows "reconnecting…" instead of "away". Someone this phone
 * never saw online is simply away.
 * @param {Seat} seat
 */
export const isReconnecting = seat =>
  !isPresent(seat) &&
  !!session.wentOffline[seat.playerId] &&
  Date.now() - session.wentOffline[seat.playerId] < RECONNECTING_MS;

/** "reconnecting…" or "away", for someone who isn't here. @param {Seat} seat */
export const absenceWord = seat => (isReconnecting(seat) ? 'reconnecting…' : 'away');

/** The fewest players a round can be dealt to. */
export const MIN_PLAYERS = 3;

/**
 * Is this phone looking at the lobby (setup screen included), rather than a round or the final standings? (A.18:
 * the felt shrinks to a strip and the Players card leads.)
 */
export const inLobby = () =>
  !!session.gameState && session.gameState.phase === 'lobby' && !isGameOverShown(session.gameState);

/** The table's settings, defaults filled in. */
export const tableSettings = () => settingsOf(session.gameState);

/** The game length in force. */
export const gameLength = () => lengthOf(session.gameState);

/**
 * Who is watching (A.21): everyone online at the table without a seat, from presence (no writes), in the order
 * their phones joined. Names are cleaned again (anyone can write presence); the screens escape them.
 * @returns {Array<{playerId: string, name: string}>}
 */
export function watchers() {
  const state = game();
  if (!state || !state.seats) return [];
  const seated = new Set(state.seats.map(seat => seat.playerId));
  return Object.keys(session.presence || {})
    .filter(playerId => !seated.has(playerId))
    .map(playerId => ({ playerId, name: cleanName((session.presence[playerId] || {}).nick) || 'Guest' }));
}

/**
 * Does this phone see the game (A.21)? Seated players always; people without a seat unless the host chose "no
 * watchers", and even then in the lobby (who's playing, and asking for a seat).
 */
export function seesGame() {
  const state = game();
  if (!state || mySeat() >= 0 || state.phase === 'lobby') return true;
  return tableSettings().watchers !== 'none';
}

/** May I chat and react here (A.21)? Players always; a watcher unless the host stopped it. */
export function iMaySpeak() {
  const state = game();
  return !state || !state.seats || maySpeak(state, session.playerId, mySeat());
}

/** Has the host muted this watcher (A.21)? @param {string} playerId */
export const isMuted = playerId => {
  const muted = game() && game().muted;
  return Array.isArray(muted) && muted.includes(playerId);
};

/** How many seats the table has (A.21: the host's setting; 8 for older tables). */
export const tableSeatLimit = () => seatLimit(game());

/** The table's name (A.21), cleaned again since anyone can write the state; '' when it has none. */
export const tableName = () => cleanTableName(session.gameState && session.gameState.tableName);

export {
  isMatchOn,
  isGameOverShown,
  seatIndexById,
  AI_LEVELS,
  PUBLIC_AI_LEVELS,
  AI_LEVEL_NAMES,
  publicAiLevel,
  MAX_SEATS,
};

/**
 * Do playable cards glow? The table decides; when the host allows it, each player may override it on their phone.
 * @returns {boolean}
 */
export function hintsOn() {
  const settings = tableSettings();
  const mine = settings.playersCanChangeHints ? storage.get('sl.hints') : null;
  if (mine === '1') return true;
  if (mine === '0') return false;
  return settings.hints !== false;
}

/** Seat colours, the same on every phone. */
export const SEAT_COLORS = [
  '#e8590c',
  '#1c7ed6',
  '#2f9e44',
  '#ae3ec9',
  '#f59f00',
  '#0c8599',
  '#d6336c',
  '#5c7cfa',
];
/** @param {number} seat */
export const seatColor = seat => SEAT_COLORS[seat % 8];

/**
 * Changes on every play or pass. The history is capped at 8, so its length alone can't tell moves apart.
 * @returns {string}
 */
export function moveKey() {
  const state = game();
  const last = (state.history || []).slice(-1)[0];
  return [
    state.round,
    state.moveCount || 0,
    (state.history || []).length,
    last ? last.seat + String(last.card) : '',
  ].join(':');
}

// ---------------------------------------------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------------------------------------------

/** @param {Card} card */
export const cardText = card => RANK_LABEL[parseCard(card).rank] + SUIT_SYMBOL[parseCard(card).suit];

/**
 * A card in a hand.
 * @param {Card} card
 * @param {string} [className]
 */
export function cardHtml(card, className = '') {
  const { rank, suit } = parseCard(card);
  return `<span class="cd ${isRedSuit(suit) ? 'r' : ''} ${className}" data-c="${card}"><b>${RANK_LABEL[rank]}</b><i>${SUIT_SYMBOL[suit]}</i></span>`;
}

/** A small card label on a player chip. @param {Card} card */
export const cardLabel = card =>
  `<u class="${isRedSuit(parseCard(card).suit) ? 'rd' : ''}">${cardText(card)}</u>`;

/** Mini cards (cards left in hand on the round screens). @param {Card[]} cards */
export const miniCards = cards =>
  cards
    .map(card => `<span class="mini ${isRedSuit(parseCard(card).suit) ? 'rd' : ''}">${cardText(card)}</span>`)
    .join('');

/**
 * A hand sorted by suit, then rank; malformed cards are left out.
 * @param {Card[]|undefined} hand
 * @returns {Card[]}
 */
export const sortedHand = hand =>
  (hand || [])
    .filter(card => CARD_PATTERN.test(card))
    .slice()
    .sort(
      (a, b) =>
        SUITS.indexOf(parseCard(a).suit) - SUITS.indexOf(parseCard(b).suit) ||
        parseCard(a).rank - parseCard(b).rank
    );

export { CARD_PATTERN, SUITS, SUIT_SYMBOL, RANK_LABEL, parseCard, isRedSuit };

// ---------------------------------------------------------------------------------------------------------------
// Names and tags
// ---------------------------------------------------------------------------------------------------------------

/** The level an AI player plays. @param {Seat} seat */
export const aiLevelOfSeat = seat => aiLevelOf(game(), seat);

/**
 * The AI tag next to a name: "AI · Hard". AI players from before A.8 with no table level get a plain "AI".
 * @param {Seat} seat
 */
export function aiTag(seat) {
  if (!seat.isAI) return '';
  const showLevel = seat.aiLevel || (game().settings && game().settings.aiLevel);
  return `<span class="tag">AI${showLevel ? ' · ' + AI_LEVEL_NAMES[aiLevelOfSeat(seat)] : ''}</span>`;
}

/**
 * A name in the standings and on the podium: without "(AI)", with an AI tag, and "(you)" for me.
 * @param {{name: string, isAI?: boolean, playerId?: string}} row
 */
export const standingName = row =>
  escapeHtml(String(row.name).replace(/ \(AI\)$/, '')) +
  (row.isAI ? ' <span class="tag">AI</span>' : '') +
  (row.playerId === session.playerId ? ' (you)' : '');

/**
 * Each row's place in the final standings. A champion is 1st (tie-breaks decided it) and the rest follow in order.
 * A match ended early has no champion: places come from the totals of the finished rounds, and ties share a place
 * (1, 2, 2, 4).
 * @param {import('../model/schema.js').MatchOver} over
 * @returns {number[]}
 */
export function standingPlaces(over) {
  const rows = over.standings;
  if (over.how === 'won') return rows.map((_, index) => index + 1);
  return rows.map(row => 1 + rows.filter(other => other.total < row.total).length);
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. @param {number} n */
export const ordinal = n =>
  n +
  (n % 10 === 1 && n % 100 !== 11
    ? 'st'
    : n % 10 === 2 && n % 100 !== 12
      ? 'nd'
      : n % 10 === 3 && n % 100 !== 13
        ? 'rd'
        : 'th');

/** The creator's name for the stand-in notes. */
export function creatorName() {
  const state = game();
  const seat = state.creatorId ? seatOfPlayer(state, state.creatorId) : -1;
  return seat >= 0 ? nameOf(seat) : state.creatorName || 'the host';
}

/** Did this phone create the table? (Before A.13 tables had no creator: then it's whoever opened it with the flag.) */
export const iAmCreator = () =>
  !!session.gameState &&
  (session.gameState.creatorId
    ? session.gameState.creatorId === session.playerId
    : storage.get('sl.host.' + session.tableCode) === '1');

// ---------------------------------------------------------------------------------------------------------------
// Match progress and the limit-bust tease
// ---------------------------------------------------------------------------------------------------------------

/**
 * The match's progress: "Round 3 of 5", "Limit 150 · highest: Kaka 118", or who is in the sudden death.
 * Empty for an open-ended game, before round 1, and on the game-over screen. An older host (no finishedRounds)
 * shows nothing, because it doesn't play lengths.
 * @returns {string} HTML.
 */
export function progressText() {
  const state = game();
  if (!state.round || state.finishedRounds == null || isGameOverShown(state)) return '';
  if (state.suddenDeathSeats && state.suddenDeathSeats.length) {
    const tied = state.suddenDeathSeats.map(seatId => seatIndexById(state, seatId)).filter(seat => seat >= 0);
    return 'Sudden death: ' + tied.map(seat => escapeHtml(nameOf(seat))).join(' vs ');
  }
  const length = gameLength();
  if (length.type === 'rounds') {
    const playing = state.phase === 'play' && state.suddenDeathRound !== state.round;
    return playing
      ? `Round ${Math.min(state.finishedRounds + 1, length.value)} of ${length.value}`
      : `${state.finishedRounds} of ${length.value} rounds played`;
  }
  if (length.type === 'pts') {
    const highest = state.scores.reduce(
      (best, total, seat) => ((total || 0) > (state.scores[best] || 0) ? seat : best),
      0
    );
    return `Limit ${length.value} · highest: ${escapeHtml(nameOf(highest))} ${state.scores[highest] || 0}`;
  }
  return '';
}

/**
 * Who crossed the points limit this round, while the round's results show (the host records it at the round end).
 * @returns {import('../model/schema.js').LimitBust|null}
 */
export function limitBust() {
  const state = session.gameState;
  const bust = state && state.limitBust;
  return bust &&
    bust.round === state.round &&
    state.phase === 'over' &&
    Array.isArray(bust.busters) &&
    bust.busters.length
    ? bust
    : null;
}

/**
 * Is this seat (or standings row) one of the busters?
 * @param {import('../model/schema.js').LimitBust|null} bust
 * @param {{seatId?: string, playerId?: string}|undefined} who
 */
export const isBuster = (bust, who) =>
  !!bust &&
  bust.busters.some(
    buster => !!who && ((!!buster.seatId && buster.seatId === who.seatId) || buster.playerId === who.playerId)
  );

/**
 * "💥 Kaka busted the limit — 152 points! 😜" (A.11); "You" on the buster's own phone. Plain text.
 * @returns {string}
 */
export function limitBustText() {
  const bust = limitBust();
  if (!bust) return '';
  const me = mySeat();
  const mySeatId = me >= 0 ? game().seats[me].seatId : null;
  const busters = bust.busters.slice(0, 8);
  const names = busters.map((buster, index) =>
    mySeatId && buster.seatId === mySeatId ? (index ? 'you' : 'You') : String(buster.name || '?')
  );
  return `💥 ${andList(names)} busted the limit — ${andList(busters.map(buster => String(+buster.total || 0)))} points! 😜`;
}

// ---------------------------------------------------------------------------------------------------------------
// Lines shared by several screens
// ---------------------------------------------------------------------------------------------------------------

/**
 * The settings summary, in the setup screen's order (game length, play, then the table: Nikhil, 2026-12-18):
 * "5 rounds · Hints off · AI: Easy, Hard · 45 s timer · “Deo family” · Watchers with the link". Plain text.
 */
export function settingsSummary() {
  const settings = tableSettings();
  const aiSeats = game().seats.filter(seat => seat.isAI);
  const levels = [...new Set(aiSeats.map(seat => publicAiLevel(aiLevelOfSeat(seat))))];
  const length = gameLength();
  let lengthWords = 'Limit ' + length.value;
  if (length.type === 'open') lengthWords = 'Open-ended';
  else if (length.type === 'rounds') lengthWords = length.value + ' round' + (length.value > 1 ? 's' : '');
  const name = tableName();
  return [
    lengthWords,
    'Hints ' + (settings.hints ? 'on' : 'off'),
    aiSeats.length
      ? 'AI: ' +
        PUBLIC_AI_LEVELS.filter(level => levels.includes(level))
          .map(level => AI_LEVEL_NAMES[level])
          .join(', ')
      : '',
    settings.turnTimerSeconds ? settings.turnTimerSeconds + ' s timer' : 'No timer',
    name ? '“' + name + '”' : '',
    settings.watchers === 'none' ? 'No watchers' : 'Watchers with the link',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Who hosts, shown on the round-end screen (A.13); it explains a stand-in to both sides. The lobby marks the host's
 * seat instead and shows only the stand-in explanations (A.18).
 * @param {boolean} [standInOnly]  Nothing for the ordinary "Host: Kaka".
 * @returns {string} HTML.
 */
export function hostLine(standInOnly = false) {
  const state = session.gameState;
  if (!state) return '';
  const hostName = session.isHost ? 'You' : state.hostName ? escapeHtml(state.hostName) : '';
  if (!hostName) return '';
  const creator = escapeHtml(creatorName());
  if (session.isHost && state.creatorId && state.creatorId !== session.playerId) {
    const when = state.phase === 'play' ? ', at the end of the round' : '';
    return `<p class="hostl">Host: <b>You</b>, for now — ${creator}’s phone went quiet. The table goes back to ${creator} as soon as ${creator} is back${when}.</p>`;
  }
  if (
    !session.isHost &&
    state.creatorId === session.playerId &&
    state.hostId &&
    state.hostId !== session.playerId
  ) {
    const when = state.phase === 'play' ? 'at the end of this round' : 'in a moment';
    return `<p class="hostl">Host: <b>${hostName}</b>, while you were away. You’ll get the table back ${when}.</p>`;
  }
  return standInOnly ? '' : `<p class="hostl">Host: <b>${hostName}</b></p>`;
}

/** The settings summary line, with Edit for the host. */
export const summaryLine = () =>
  `<p class="sum">⚙ ${escapeHtml(settingsSummary())}${session.isHost ? ' <button type="button" class="lnk" data-a="gear">Edit</button>' : ''}</p>`;

/** The host's End match / End game button during a match (End game crowns a champion in open-ended games). */
export function endMatchButton() {
  if (!session.isHost || !isMatchOn(game())) return '';
  const state = game();
  const openGame = gameLength().type === 'open' && !(state.suddenDeathSeats && state.suddenDeathSeats.length);
  return `<button class="x" data-a="endm">${openGame ? 'End game' : 'End match'}</button>`;
}

/**
 * "Take a seat" for someone without one. When they can't simply sit (a match is on, a round is running, or the table
 * is full: A.21) it becomes "Ask to join": the host decides which seat and how many points. At a table with no
 * watchers each person asks once.
 * @returns {string} HTML.
 */
export function takeSeatButton() {
  const state = game();
  if (mySeat() >= 0) return '';
  if ((state.waitingSeats || []).some(waiting => waiting.playerId === session.playerId)) {
    return '<p class="note">You’ll be seated when the next round is dealt.</p>';
  }
  if (
    (state.hostQuestions || []).some(
      question => question.type === 'join' && question.playerId === session.playerId
    )
  ) {
    return '<p class="note">Asked to join: waiting for the host.</p>';
  }
  const askedOnce = Array.isArray(state.joinAsked) && state.joinAsked.includes(session.playerId);
  if (askedOnce && tableSettings().watchers === 'none')
    return '<p class="note">You’ve asked to join this table. The host can seat you when there’s room.</p>';
  const busy = isMatchOn(state) || state.phase !== 'lobby' || state.seats.length >= seatLimit(state);
  return `<button data-a="join">${busy ? 'Ask to join' : 'Take a seat'}</button>`;
}
