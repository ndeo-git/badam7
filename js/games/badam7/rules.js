// @ts-check
/**
 * rules.js — the Badam 7 (Satti Lavani) card rules: the piles, which card fits, how a pile grows, what a card is
 * worth, and whether a hand can go out on its own.
 *
 * House rules: each suit is built from its 7, up to K and down to A, one card at a time. 7♥ opens the round; after
 * that any 7 can start its suit. Cards left in hand score face value.
 *
 * Depends on: engine/cards.js. Used by: the Badam 7 module, its AI and view, tests/ai-sim.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random().
 */

/** @typedef {import('../../model/schema.js').Card} Card */
/** @typedef {import('../../model/schema.js').Suit} Suit */
/** @typedef {import('../../model/schema.js').Piles} Piles */

/** The card that opens every round. */
export const OPENING_CARD = '7H';

/** The rank every pile starts from. */
/** The rank every pile starts from. */
const SEVEN = 7;

/**
 * Points left in hand count face value: A = 1, 2–10, J = 11, Q = 12, K = 13. So the points are the rank number.
 * @param {Card} card
 * @returns {number}
 */
export function cardPoints(card) {
  return parseInt(card, 10);
}

/**
 * Can this card be played on these piles? Until the opening card is down, nothing else may be played.
 * A 7 starts its suit's pile; any other card must be one below the pile's lowest or one above its highest.
 * @param {Card} card
 * @param {Piles} piles
 * @param {boolean} isFirstMove
 * @returns {boolean}
 */
export function fitsPiles(card, piles, isFirstMove) {
  if (isFirstMove) return card === OPENING_CARD;
  const rank = parseInt(card, 10);
  const pile = piles[/** @type {Suit} */ (card.slice(-1))];
  if (rank === SEVEN) return !pile;
  return !!pile && (rank === pile[0] - 1 || rank === pile[1] + 1);
}

/**
 * The piles after a card is played (a new object; the input is untouched). A 7 starts its pile at [7, 7].
 * @param {Piles} piles
 * @param {Card} card
 * @returns {Piles}
 */
export function growPiles(piles, card) {
  const rank = parseInt(card, 10);
  const suit = /** @type {Suit} */ (card.slice(-1));
  const pile = piles[suit];
  return { ...piles, [suit]: pile ? [Math.min(pile[0], rank), Math.max(pile[1], rank)] : [SEVEN, SEVEN] };
}

/** @returns {Piles} Piles before anyone has played. */
export const emptyPiles = () => ({ S: null, H: null, D: null, C: null });

/**
 * Can this player go out without anyone else's help? True when every card fits now, or will once the player's own
 * other cards are down. The game makes the Sure / Not-sure calls with it. Piles only grow and only the holder can
 * play these cards, so a Sure hand stays Sure.
 * @param {Card[]} hand
 * @param {Piles} piles
 * @returns {boolean}
 */
export function canGoOutAlone(hand, piles) {
  let rest = hand.slice();
  let current = piles;
  let index;
  while ((index = rest.findIndex(card => fitsPiles(card, current, false))) >= 0) {
    current = growPiles(current, rest[index]);
    rest.splice(index, 1);
  }
  return !rest.length;
}
