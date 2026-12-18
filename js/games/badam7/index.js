// @ts-check
/**
 * index.js — Badam 7 (Satti Lavani) as a game module (see engine/game.js): the whole deck dealt round-robin to
 * 3–8 players, 7♥ opens, suits are built up and down from their 7s, you must play if you can, the first player out
 * wins the round and everyone else scores the cards left in hand. The game calls Sure / Not sure for players at 2
 * cards and 1 card.
 *
 * Depends on: engine/cards.js, ./rules.js, ./ai.js. Used by: js/games/index.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random().
 */

import { fullDeck, shuffle, CARD_PATTERN } from '../../engine/cards.js?v=A.25';
import { OPENING_CARD, fitsPiles, emptyPiles, cardPoints, canGoOutAlone } from './rules.js?v=A.25';
import { pickCard } from './ai.js?v=A.25';

/** @typedef {import('../../model/schema.js').GameState} GameState */
/** @typedef {import('../../model/schema.js').Card} Card */
/** @typedef {import('../../engine/round.js').EngineEnv} EngineEnv */
/** @typedef {import('./ai.js').AiView} AiView */

/** Only the last few calls are kept; each phone shows each call id once. */
const ANNOUNCEMENTS_KEPT = 8;

/**
 * Is this card a legal play right now? Malformed codes from the network are never legal.
 * @param {GameState} gameState
 * @param {Card} card
 */
function isLegal(gameState, card) {
  if (!CARD_PATTERN.test(card)) return false;
  return fitsPiles(card, gameState.piles, !!gameState.isFirstMove);
}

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
 * The game makes everyone's calls (A.5): on reaching 2 cards and again at 1 card, and out of turn when someone's
 * play unblocks a Not-sure player ("now SURE"). Sure never turns back into Not sure, so only that one change is
 * announced out of turn.
 * @param {GameState} gameState
 * @param {EngineEnv} env
 */
function makeCalls(gameState, env) {
  gameState.calls = gameState.calls || {};
  gameState.announcements = Array.isArray(gameState.announcements) ? gameState.announcements : [];
  gameState.seats.forEach((_, seat) => {
    const cardsLeft = (gameState.hands[seat] || []).length;
    if (cardsLeft < 1 || cardsLeft > 2) return;
    const call = /** @type {'sure'|'unsure'} */ (isSure(gameState, seat) ? 'sure' : 'unsure');
    const calls = /** @type {*} */ (gameState.calls);
    const previous = calls[seat];
    const isNewCount = !previous || previous.cardsLeft !== cardsLeft;
    if (!isNewCount && previous.call === call) return;
    calls[seat] = { call, cardsLeft };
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

/** @type {import('../../engine/game.js').GameModule} */
export const badam7 = {
  id: 'badam7',
  name: 'Badam 7 (Satti Lavani)',
  players: { min: 3, max: 8 },

  newDeck(random) {
    const deck = fullDeck();
    shuffle(deck, random);
    return deck;
  },
  /** The whole deck, round-robin: with 52 cards some players get one more. */
  dealHands(deck, players) {
    /** @type {Card[][]} */
    const hands = Array.from({ length: players }, () => []);
    deck.forEach((card, index) => hands[index % players].push(card));
    return hands;
  },
  firstTurn: gameState => gameState.hands.findIndex(hand => hand.includes(OPENING_CARD)),
  openingText: () => ' opens with 7♥',
  clearBoard(gameState) {
    gameState.piles = emptyPiles();
    gameState.isFirstMove = true;
  },

  legalMoves: (gameState, seat) => (gameState.hands[seat] || []).filter(card => isLegal(gameState, card)),
  /** A 7 starts its pile at [7, 7]; any other card extends its pile by one. */
  playCard(gameState, seat, card) {
    const hand = gameState.hands[seat];
    const position = hand.indexOf(card);
    if (position < 0 || !isLegal(gameState, card)) return false;
    hand.splice(position, 1);
    const rank = parseInt(card, 10);
    const suit = /** @type {'S'|'H'|'C'|'D'} */ (card.slice(-1));
    const pile = gameState.piles[suit];
    gameState.piles[suit] = pile ? [Math.min(pile[0], rank), Math.max(pile[1], rank)] : [7, 7];
    gameState.isFirstMove = false;
    return true;
  },
  /** The first player out wins the round. */
  roundWinner: (gameState, seat) => (gameState.hands[seat].length ? -1 : seat),
  /** Everyone scores the cards left in hand at face value (the winner has none). */
  roundPoints: gameState =>
    gameState.hands.map(hand => hand.reduce((sum, card) => sum + cardPoints(card), 0)),
  updateCalls: makeCalls,

  ai: {
    pick: (style, gameState, seat, random, now) =>
      pickCard(style, gameState.hands[seat], aiViewFor(gameState, seat), random, undefined, now),
  },
  settings: {},
  // "Who's sitting on the 7s?" (the wording is in ui/chat.js)
  phrases: ['sevens'],
};
