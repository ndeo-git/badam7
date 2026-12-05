// @ts-check
/**
 * cards.js — playing cards, for every game: card codes, suits and ranks, labels, the 52-card deck, shuffling.
 * What a card is worth and where it may be played are each game's own rules (js/games/<game>/).
 *
 * Depends on: nothing. Used by: the game modules, the engine, the UI (drawing cards), tests/ai-sim.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). Randomness is passed in.
 */

/** @typedef {import('../model/schema.js').Card} Card */
/** @typedef {import('../model/schema.js').Suit} Suit */

/** The suits in the order the piles are drawn and hands are sorted. */
export const SUITS = /** @type {Suit[]} */ (['S', 'H', 'C', 'D']);

export const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };

/** Rank labels, indexed by rank number (1 = ace … 13 = king). */
export const RANK_LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/** A well-formed card code. Anything else coming from the network is ignored. */
export const CARD_PATTERN = /^(1[0-3]|[1-9])[SHDC]$/;

/**
 * @param {Card} card
 * @returns {{rank: number, suit: Suit}}
 */
export function parseCard(card) {
  return { rank: parseInt(card, 10), suit: /** @type {Suit} */ (card.slice(-1)) };
}

/** @param {Suit} suit */
export const isRedSuit = suit => suit === 'H' || suit === 'D';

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
