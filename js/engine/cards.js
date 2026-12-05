// @ts-check
/**
 * cards.js — cards and the piles they're played on: parsing, points, which card fits, how a pile grows, the deck.
 *
 * House rules (Satti Lavani): each suit is built from its 7, up to K and down to A, one card at a time. 7♥ opens the
 * round; after that any 7 can start its suit.
 *
 * Depends on: nothing. Used by: the rest of the engine, the AI, the UI (drawing cards), tests/ai-sim.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). Randomness is passed in.
 */

/** @typedef {import('../model/schema.js').Card} Card */
/** @typedef {import('../model/schema.js').Suit} Suit */
/** @typedef {import('../model/schema.js').Piles} Piles */

/** The suits in the order the piles are drawn and hands are sorted. */
export const SUITS = /** @type {Suit[]} */ (['S', 'H', 'C', 'D']);

export const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };

/** Rank labels, indexed by rank number (1 = ace … 13 = king). */
export const RANK_LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** A well-formed card code. Anything else coming from the network is ignored. */
export const CARD_PATTERN = /^(1[0-3]|[1-9])[SHDC]$/;

/** The card that opens every round. */
export const OPENING_CARD = '7H';

/** The rank every pile starts from. */
const SEVEN = 7;

/**
 * @param {Card} card
 * @returns {{rank: number, suit: Suit}}
 */
export function parseCard(card) {
  return { rank: parseInt(card, 10), suit: /** @type {Suit} */ (card.slice(-1)) };
}

/**
 * Points left in hand count face value: A = 1, 2–10, J = 11, Q = 12, K = 13. So the points are the rank number.
 * @param {Card} card
 * @returns {number}
 */
export function cardPoints(card) {
  return parseCard(card).rank;
}

/** @param {Suit} suit */
export const isRedSuit = suit => suit === 'H' || suit === 'D';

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

/** @returns {Card[]} The 52 cards, suit by suit, ace to king. */
export function fullDeck() {
  /** @type {Card[]} */
  const deck = [];
  for (const suit of SUITS) for (let rank = 1; rank <= 13; rank++) deck.push(rank + suit);
  return deck;
}

/**
 * Shuffles in place (Fisher–Yates), drawing from the random function it's given.
 * @param {Card[]} deck
 * @param {() => number} random  Like Math.random: [0, 1).
 */
export function shuffle(deck, random) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
}
