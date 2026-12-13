// @ts-check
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

import { fitsPiles, growPiles, canGoOutAlone } from './rules.js?v=A.19';

/** @typedef {import('../../model/schema.js').Card} Card */
/** @typedef {import('../../model/schema.js').Piles} Piles */
/** @typedef {import('../../model/schema.js').Suit} Suit */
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
 * Weights for Hard, tuned with `OBJ=pts VS=hard18 node tests/ai-sim.js --tune` for fewest points left, checked on
 * fresh deals. Any that are 0 were switched off by tuning; they stay so the tuner can try them again.
 */
export const HARD_WEIGHTS = {
  /** play towards your own stuck cards early (others need turns to fill the gap) */
  stuck: 1.42,
  /** the same for cards you can reach on your own (tuned to 0: little value) */
  reachable: 0,
  /** avoid opening the next card for others */
  unlock: 0.56,
  /** weaken the unlock penalty at bigger tables */
  unlockBigTable: 0.03,
  /** keep standalone cards in reserve (tuned to 0) */
  reserve: 0,
  /** open a 7 early when you hold far-off or high cards of that suit */
  sevenUrgency: 0.33,
  /** keep a lone 7 as a blocker */
  loneSeven: 3.74,
  /** a blocker's value: the points of others' cards it keeps stuck (per 13 points) */
  release: 0.24,
  /** as danger rises, blocking matters less (0: never; 1: not at all at full danger) */
  releaseEase: 0.6,
  /** unlock even less when whoever may hold the opened card is close to going out (scaled by their danger) */
  nearUnlock: 2.22,
  /** shed high cards as the table's danger rises */
  dumpHigh: 1.07,
  /** shed high cards when your own stuck points are high (tuned to 0: the danger and Q/K terms already do it) */
  riskShed: 0,
  /** A and K open nothing for others: a cheap move that keeps the blockers */
  freeTempo: 0.32,
  /** shed Q and K early: being caught with them costs the most */
  highShed: 0.98,
  /** when going out on your own, open the fewest cards for others first */
  goingOutUnlock: 2.78,
  /** when going out on your own, play last the card that keeps the most points stuck (per 13 points) */
  goingOutRelease: 0.2,
  /** prefer high cards in general */
  points: 0.02,
  /** a tiny random tie-break */
  noise: 0.001,
};

/**
 * Weights for Normal's moves when it doesn't slip: "nasty" but plain. It blocks, and prefers the blocks that keep the
 * most points stuck, without Hard's sense of danger, timing or endgame order (those weights stay 0). Tuned with
 * `LEVEL=normal OBJ=pts VS=normal18 node tests/ai-sim.js --tune`, which keeps the zeros at 0.
 */
export const NORMAL_WEIGHTS = {
  stuck: 1.61,
  reachable: 0.11,
  unlock: 0.25,
  unlockBigTable: 0.04,
  reserve: 0,
  sevenUrgency: 0.91,
  loneSeven: 0.48,
  release: 1.01,
  releaseEase: 0,
  nearUnlock: 0,
  dumpHigh: 0,
  riskShed: 0,
  freeTempo: 0,
  highShed: 0,
  goingOutUnlock: 0,
  goingOutRelease: 0,
  points: 0.3,
  noise: 0.001,
};

/** Tuning for Normal: the share of its moves that are a random legal card (calibrated with ai-sim --calibrate). */
export const AI_OPTIONS = { slip: 0.35 };

/** How close a player is to going out, by cards left (more than 3 cards: no danger). */
const DANGER_BY_CARDS = /** @type {Object<number, number>} */ ({ 1: 1, 2: 0.6, 3: 0.25 });

/** A Not-sure call makes a player less dangerous than a Sure one (no call at 1–2 cards counts as Sure). */
const NOT_SURE_FACTOR = 0.6;

/** The player who moves last before the AI counts this much less than the one who moves next. */
const LATER_SEAT_EASING = 0.3;

/** Stuck points in the AI's own hand at which its own risk counts in full. */
const FULL_RISK_POINTS = 40;

/** Every card, for working out which cards were playable when someone passed. */
const ALL_CARDS = /** @type {Card[]} */ (
  ['S', 'H', 'C', 'D'].flatMap(suit => Array.from({ length: 13 }, (_, index) => index + 1 + suit))
);

/** @param {Card} card */
const rankOf = card => parseInt(card, 10);
/** @param {Card} card */
const suitOf = card => /** @type {Suit} */ (card.slice(-1));

// ---- Classic ----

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

// ---- What the table shows (public information only) ----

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
 * The piles as they were before a card was played: the inverse of growPiles. A played card is always at its pile's
 * end when the history is undone newest first.
 * @param {Piles} piles
 * @param {Card} card
 * @returns {Piles}
 */
function shrinkPiles(piles, card) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  const pile = piles[suit];
  if (!pile) return piles;
  if (pile[0] === pile[1]) return { ...piles, [suit]: null };
  return { ...piles, [suit]: rank === pile[0] ? [pile[0] + 1, pile[1]] : [pile[0], pile[1] - 1] };
}

/**
 * What passes prove: a player who passed held none of the cards playable at that moment, and hands only shrink, so
 * they still hold none of those cards that are still out. Read from the recent history (the game keeps the last few
 * moves), undoing the plays newest first to see the piles as each passer saw them.
 * @param {Card[]} hand
 * @param {AiView} view
 * @returns {Set<Card>[]}  Per seat, the cards it certainly doesn't hold.
 */
function cardsKnownMissing(hand, view) {
  const missing = view.cardsLeft.map(() => new Set());
  const history = view.history || [];
  let piles = view.piles;
  for (let index = history.length - 1; index >= 0; index--) {
    const move = history[index];
    if (move.card === 'pass') {
      for (const card of ALL_CARDS) {
        if (!hand.includes(card) && fitsPiles(card, piles, false)) missing[move.seat].add(card);
      }
    } else if (move.card) {
      piles = shrinkPiles(piles, /** @type {Card} */ (move.card));
    }
  }
  return missing;
}

/**
 * How close one opponent is to going out, 0 to 1: fewer cards is more urgent, a Sure call more than a Not-sure one,
 * and the player who moves next more than one who moves later.
 * @param {AiView} view
 * @param {number} seat
 * @returns {number}
 */
function dangerOf(view, seat) {
  const left = view.cardsLeft[seat];
  const base = DANGER_BY_CARDS[left] || 0;
  if (!base) return 0;
  const call = view.calls && view.calls[seat];
  const callFactor = call && call.cardsLeft === left && call.call !== 'sure' ? NOT_SURE_FACTOR : 1;
  const players = view.cardsLeft.length;
  const distance = (seat - view.me + players) % players;
  const orderFactor = 1 - (LATER_SEAT_EASING * (distance - 1)) / Math.max(1, players - 2);
  return base * callFactor * orderFactor;
}

/**
 * The points of others' cards this play brings within reach: walking outwards from the card, every card up to the
 * AI's own next card of the suit. The whole deck is dealt, so each of them is certainly in someone else's hand.
 * @param {Card} card
 * @param {Set<Card>} own
 * @returns {number}
 */
function releasedPoints(card, own) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  const directions = rank === 7 ? [-1, 1] : [rank < 7 ? -1 : 1];
  let points = 0;
  for (const step of directions) {
    for (let next = rank + step; next >= 1 && next <= 13 && !own.has(next + suit); next += step)
      points += next;
  }
  return points;
}

/**
 * The cards this play makes playable right away for others.
 * @param {Card} card
 * @param {Set<Card>} own
 * @returns {Card[]}
 */
function openedCards(card, own) {
  const rank = rankOf(card);
  const suit = suitOf(card);
  const next = rank === 7 ? [6, 8] : rank < 7 ? (rank > 1 ? [rank - 1] : []) : rank < 13 ? [rank + 1] : [];
  return next.map(r => r + suit).filter(opened => !own.has(opened));
}

// ---- Hard and Normal ----

/**
 * Hard (and Normal's careful moves, with milder weights): each legal card gets a score and the highest wins.
 * - Tempo: play towards its own stuck cards early; others need turns to fill the gaps.
 * - Blocking: a card is worth holding by the points of others' cards it keeps stuck. As the table's danger rises
 *   (someone close to going out) blocking matters less and shedding high cards more.
 * - Who gets helped: opening a card matters most when the player who may hold it is close to going out; passes
 *   show who can't.
 * - Free moves: A and K open nothing, so they buy time while the blockers stay.
 * - Going out on its own: its points will be 0 whatever the order, so it plays first what opens least for others and
 *   keeps the strongest block for last.
 * @param {Card[]} hand
 * @param {Card[]} legal
 * @param {AiView} view
 * @param {() => number} random
 * @param {typeof HARD_WEIGHTS} weights
 * @returns {Card|null}
 */
function scoredPick(hand, legal, view, random, weights) {
  const own = new Set(hand);
  const reachable = reachableAlone(hand, view.piles);
  const goingOut = reachable.size === hand.length;
  const players = view.cardsLeft.length;
  const opponents = view.cardsLeft.map((_, seat) => seat).filter(seat => seat !== view.me);
  const danger = opponents.map(seat => dangerOf(view, seat));
  const tableDanger = Math.max(0, ...danger);
  const missing = tableDanger > 0 ? cardsKnownMissing(hand, view) : [];
  // the danger of whoever may still hold a card: passes rule some players out
  /** @param {Card} card */
  const holderDanger = card =>
    Math.max(
      0,
      ...opponents.map((seat, index) => (missing[seat] && missing[seat].has(card) ? 0 : danger[index]))
    );
  const stuckPoints = hand.filter(card => !reachable.has(card)).reduce((sum, card) => sum + rankOf(card), 0);
  const ownRisk = Math.min(1, stuckPoints / FULL_RISK_POINTS);
  // holding gates pays at small tables; with many players a block helps everyone else too
  const unlockWeight = weights.unlock * Math.max(0, 1 - (weights.unlockBigTable * (players - 3)) / 5);
  const releaseWeight = weights.release * Math.max(0, 1 - weights.releaseEase * tableDanger);
  let best = null;
  let bestScore = -Infinity;
  for (const card of legal) {
    const rank = rankOf(card);
    const suit = suitOf(card);
    const sameSuit = hand.filter(other => suitOf(other) === suit && other !== card).map(rankOf);
    // its own cards this play leads towards
    const beyond =
      rank === 7 ? sameSuit : rank < 7 ? sameSuit.filter(r => r < rank) : sameSuit.filter(r => r > rank);
    const opened = openedCards(card, own);
    const released = releasedPoints(card, own) / 13;
    let score;
    if (goingOut) {
      score = -weights.goingOutUnlock * opened.length - weights.goingOutRelease * released;
    } else {
      const stuck = beyond.filter(r => !reachable.has(r + suit));
      score =
        weights.stuck * stuck.reduce((sum, r) => sum + 0.5 + r / 13, 0) +
        weights.reachable * (beyond.length - stuck.length) -
        unlockWeight * opened.length -
        releaseWeight * released -
        weights.nearUnlock * opened.reduce((sum, next) => sum + holderDanger(next), 0);
      if (rank === 7) {
        // far-off and high cards make an early 7 urgent; a lone 7 is a blocker, kept in reserve
        if (sameSuit.length)
          score += weights.sevenUrgency * sameSuit.reduce((sum, r) => sum + Math.abs(r - 7) / 6 + r / 13, 0);
        else score -= weights.loneSeven;
      } else if (!beyond.length) {
        score -= weights.reserve;
      }
      score += ((weights.dumpHigh * tableDanger + weights.riskShed * ownRisk) * rank) / 13;
      if (rank === 1 || rank === 13) score += weights.freeTempo;
      if (rank >= 12) score += weights.highShed;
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
 * so no random number is drawn. Easy plays a random legal card. Normal slips like a person: on a share of its moves
 * (AI_OPTIONS.slip) it plays a random legal card, and otherwise blocks with NORMAL_WEIGHTS. Hard always plays its
 * best. Classic (away or timed-out people) is unchanged since A.14.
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
  if (style === 'hard') return scoredPick(hand, legal, view, random, weights || HARD_WEIGHTS);
  if (style === 'normal') return scoredPick(hand, legal, view, random, weights || NORMAL_WEIGHTS);
  return classicPick(hand, legal);
}

export { canGoOutAlone };
