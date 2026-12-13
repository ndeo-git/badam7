// A frozen copy of A.18's js/games/badam7/ai.js (commit 9709777), for tests/ai-sim.js only: the new levels play
// against it at the same tables, so every release can show before and after numbers. Never edit; never load it in a page.

/**
 * ai.js — the AI players: Easy, Normal, Hard, and Classic (who plays for people who are away or out of time).
 *
 * The AI sees only what a person at the table could see: its own hand and an AiView (piles, cards left per player,
 * recent moves, Sure / Not-sure calls). It is never given other hands, so it can't peek even by mistake.
 * tests/ai-sim.js plays thousands of rounds with this same file; the weights were tuned there for the family's
 * scoring (fewest points left in hand). Changing any arithmetic here changes every simulated result.
 *
 * Depends on: ./rules.js. Used by: the Badam 7 module (./index.js), tests/ai-sim.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). The random function is always passed in.
 */

import { fitsPiles, growPiles, canGoOutAlone } from '../js/games/badam7/rules.js';

/** @typedef {import('../../model/schema.js').Card} Card */
/** @typedef {import('../../model/schema.js').Piles} Piles */
/** @typedef {import('../../model/schema.js').AiStyle} AiStyle */

/**
 * What one player may know when choosing a card.
 * @typedef {object} AiView
 * @property {number} me              The AI's own seat.
 * @property {Piles} piles
 * @property {boolean} isFirstMove
 * @property {number[]} cardsLeft     Cards left per seat.
 * @property {Object<string, {call: string, cardsLeft: number}>} calls  Current Sure / Not-sure call per seat.
 * @property {{seat: number, card?: string}[]} history  Recent moves.
 */

/**
 * Weights for Hard, tuned with `OBJ=pts node tests/ai-sim.js --tune` for fewest points left, checked on fresh deals.
 * Several are 0 because tuning switched those ideas off; they stay so the tuner can try them again.
 */
export const HARD_WEIGHTS = {
  /** play towards your own stuck cards early (others need turns to fill the gap) */
  stuck: 1.76,
  /** the same for cards you can reach on your own (tuned to 0: little value) */
  reachable: 0,
  /** avoid unlocking cards for others */
  unlock: 1.31,
  /** weaken the unlock penalty at bigger tables (tuned to 0) */
  unlockBigTable: 0,
  /** keep standalone cards in reserve (tuned to 0) */
  reserve: 0,
  /** open a 7 early when you hold far-off or high cards of that suit */
  sevenUrgency: 0.66,
  /** keep a lone 7 as a blocker */
  loneSeven: 3.28,
  /** unlock even less when an opponent is close to going out */
  nearUnlock: 0.54,
  /** shed high cards when an opponent is close to going out */
  dumpHigh: 0.12,
  /** when going out on your own, play the card that unlocks others last */
  goingOutUnlock: 1.44,
  /** prefer high cards in general (tuned to 0) */
  points: 0,
  /** a tiny random tie-break */
  noise: 0.001,
};

/** Tuning for Normal: the share of its moves that are a random legal card (calibrated with ai-sim --calibrate). */
export const AI_OPTIONS = { slip: 0.35 };

/** @param {Card} card */
const rankOf = card => parseInt(card, 10);
/** @param {Card} card */
const suitOf = card => card.slice(-1);

/**
 * Classic: the original AI. It prefers cards that lead towards more of its own cards and dislikes opening a 7 it
 * can't follow. Kept unchanged because it stands in for people who are away or out of time: they shouldn't be
 * punished or helped by the table's level.
 * @param {Card[]} hand
 * @param {Card[]} legal
 * @returns {Card|null}
 */
function classicPick(hand, legal) {
  let best = null;
  let bestScore = -1e9;
  for (const card of legal) {
    const rank = rankOf(card);
    const suit = suitOf(card);
    const sameSuit = hand.filter(other => suitOf(other) === suit && other !== card).map(rankOf);
    let score = rank / 10;
    if (rank === 7) score += sameSuit.length * 1.5 - 1;
    else score += (rank < 7 ? sameSuit.filter(r => r < rank) : sameSuit.filter(r => r > rank)).length * 2;
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

/**
 * The cards this hand can play on its own, one after another, with nobody else's help. The rest are "stuck"
 * behind a gap someone else has to fill.
 * @param {Card[]} hand
 * @param {Piles} piles
 * @returns {Set<Card>}
 */
function reachableAlone(hand, piles) {
  let rest = hand.slice();
  let current = piles;
  let index;
  const reached = new Set();
  while ((index = rest.findIndex(card => fitsPiles(card, current, false))) >= 0) {
    reached.add(rest[index]);
    current = growPiles(current, rest[index]);
    rest.splice(index, 1);
  }
  return reached;
}

/**
 * Hard: blocking-aware, with tempo. Each legal card gets a score; the highest wins. See HARD_WEIGHTS for the ideas.
 * The arithmetic order matters: it's exactly the order the weights were tuned with.
 * @param {Card[]} hand
 * @param {Card[]} legal
 * @param {AiView} view
 * @param {() => number} random
 * @param {typeof HARD_WEIGHTS} [weights]
 * @returns {Card|null}
 */
function hardPick(hand, legal, view, random, weights) {
  weights = weights || HARD_WEIGHTS;
  const own = new Set(hand);
  const reachable = reachableAlone(hand, view.piles);
  const goingOut = reachable.size === hand.length;
  const players = view.cardsLeft.length;
  const opponentNearOut =
    view.cardsLeft.some((left, seat) => seat !== view.me && left > 0 && left <= 2) ||
    Object.entries(view.calls || {}).some(
      ([seat, call]) => +seat !== view.me && call && call.call === 'sure'
    );
  // holding gates pays at small tables; with many players a block helps everyone else too
  const unlockWeight = weights.unlock * Math.max(0, 1 - (weights.unlockBigTable * (players - 3)) / 5);
  let best = null;
  let bestScore = -Infinity;
  for (const card of legal) {
    const rank = rankOf(card);
    const suit = suitOf(card);
    const sameSuit = hand.filter(other => suitOf(other) === suit && other !== card).map(rankOf);
    // its own cards this play leads towards
    const beyond =
      rank === 7 ? sameSuit : rank < 7 ? sameSuit.filter(r => r < rank) : sameSuit.filter(r => r > rank);
    // the cards this play makes playable, and how many of them belong to someone else
    const nextRanks =
      rank === 7 ? [6, 8] : rank < 7 ? (rank > 1 ? [rank - 1] : []) : rank < 13 ? [rank + 1] : [];
    const unlocks = nextRanks.filter(r => !own.has(r + suit)).length;
    let score;
    if (goingOut) {
      // going out: end cards first, the card that opens things for others last
      score = -weights.goingOutUnlock * unlocks;
    } else {
      const stuck = beyond.filter(r => !reachable.has(r + suit));
      // tempo: open the way to stuck cards early, others need turns to fill the gap
      score =
        weights.stuck * stuck.reduce((sum, r) => sum + 0.5 + r / 13, 0) +
        weights.reachable * (beyond.length - stuck.length) -
        unlockWeight * unlocks -
        (opponentNearOut ? weights.nearUnlock * unlocks : 0);
      if (rank === 7) {
        // far-off and high cards make an early 7 urgent; a lone 7 is a blocker, kept in reserve
        if (sameSuit.length)
          score += weights.sevenUrgency * sameSuit.reduce((sum, r) => sum + Math.abs(r - 7) / 6 + r / 13, 0);
        else score -= weights.loneSeven;
      } else if (!beyond.length) {
        // standalone: kept as a blocker and a move for later
        score -= weights.reserve;
      }
      // shed high cards when someone may go out soon
      score += ((opponentNearOut ? weights.dumpHigh : 0) * rank) / 13;
    }
    score += weights.points * rank + random() * weights.noise;
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

/**
 * Chooses the card an AI plays, or null when nothing fits (then it passes). With one legal card there's no choice,
 * so no random number is drawn. Easy plays a random legal card. Normal is Classic with human-like slips: on a share
 * of its moves (AI_OPTIONS.slip) it plays a random legal card, so the three levels feel different.
 * @param {AiStyle} style
 * @param {Card[]} hand
 * @param {AiView} view
 * @param {() => number} random  Like Math.random.
 * @param {typeof HARD_WEIGHTS} [weights]  Only the tuner passes other weights.
 * @returns {Card|null}
 */
export function pickCard(style, hand, view, random, weights) {
  const legal = hand.filter(card => fitsPiles(card, view.piles, view.isFirstMove));
  if (!legal.length) return null;
  if (legal.length === 1) return legal[0];
  if (style === 'easy' || (style === 'normal' && random() < AI_OPTIONS.slip)) {
    return legal[Math.floor(random() * legal.length)];
  }
  return style === 'hard' ? hardPick(hand, legal, view, random, weights) : classicPick(hand, legal);
}

export { canGoOutAlone };
