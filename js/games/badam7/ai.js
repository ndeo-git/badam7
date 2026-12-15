// @ts-check
/**
 * ai.js — the AI players: Easy, Normal, Hard, Expert (./expert.js), and Classic (who plays for people who are away or
 * out of time).
 *
 * The AI sees only what a person at the table could see: its own hand and an AiView (piles, cards left per player,
 * recent moves, Sure / Not-sure calls). It is never given other hands, so it can't peek even by mistake.
 * tests/ai-sim.js plays thousands of rounds with this same file; the weights were tuned there for the family's
 * scoring (fewest points left in hand). Changing any arithmetic here changes every simulated result.
 *
 * Depends on: ./rules.js, ./expert.js. Used by: the Badam 7 module (./index.js), tests/ai-sim.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). The random function is always passed in.
 */

import { fitsPiles, growPiles, canGoOutAlone } from './rules.js?v=A.20';
import { expertPick, EXPERT_MAX_PLAYERS } from './expert.js?v=A.20';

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
 * Hard's weights: the blocking and tempo scores of A.19's first draft, plus the model's shedding (mix). Tuned with
 * `OBJ=pts VS=hard18 node tests/ai-sim.js --tune` for fewest points left, checked on fresh deals; the tuner rejects
 * any setting that fails tests/ai-cases.js. Any that are 0 were switched off by tuning.
 */
export const HARD_WEIGHTS = {
  /** play towards your own stuck cards early (others need turns to fill the gap) */
  stuck: 0.96,
  /** the same for cards you can reach on your own (tuned to 0: little value) */
  reachable: 0,
  /** avoid opening the next card for others */
  unlock: 0.47,
  /** weaken the unlock penalty at bigger tables */
  unlockBigTable: 0,
  /** keep standalone cards in reserve (tuned to 0) */
  reserve: 0,
  /** open a 7 early when you hold far-off or high cards of that suit */
  sevenUrgency: 0.07,
  /** keep a lone 7 as a blocker */
  loneSeven: 3.62,
  /** a blocker's value: the points of others' cards it keeps stuck (per 13 points) */
  release: 0.8,
  /** as danger rises, blocking matters less (0: never; 1: not at all at full danger) */
  releaseEase: 0.08,
  /** unlock even less when whoever may hold the opened card is close to going out (scaled by their danger) */
  nearUnlock: 1.3,
  /** shed high cards as the table's danger rises */
  dumpHigh: 1.09,
  /** shed high cards when your own stuck points are high (tuned to 0: the danger and Q/K terms already do it) */
  riskShed: 0.11,
  /** A and K open nothing for others: a cheap move that keeps the blockers */
  freeTempo: 0.3,
  /** shed Q and K early: being caught with them costs the most */
  highShed: 0.43,
  /** when going out on your own, open the fewest cards for others first */
  goingOutUnlock: 1.59,
  /** when going out on your own, play last the card that keeps the most points stuck (per 13 points) */
  goingOutRelease: 0.66,
  /** prefer high cards in general */
  points: 0,
  /** the expected-points model's shedding (Hard's own expected points, from HARD_MODEL): this × those points is
   * subtracted from the score. Near 0 until someone is close to going out, so it changes the endgame only. */
  mix: 1.3,
  /** a tiny random tie-break */
  noise: 0.001,
};

/**
 * The expected-points model: Normal's careful moves, and the shedding part of Hard's score. Tuned on its own (as
 * Hard, against A.18's Hard) with `OBJ=pts VS=hard18 node tests/ai-sim.js --tune`, before Hard became the hybrid.
 */
export const HARD_MODEL = {
  /** w: what a point stranded in an opponent's hand is worth, in points of the AI's own */
  block: 0.05,
  /** how fast blocking fades as the round nears its end: w × (1 − ease × p_end) */
  ease: 1.16,
  /** w instead of block when the AI is sure of going out (its own points will be 0 if no one beats it to it) */
  blockOut: 0.23,
  /** turns an opponent's card in a gap takes to fill, in the AI's own turns */
  gapTurns: 0.93,
  /** the chance an opponent who can still play opens a given unseen card on a turn, × unseen candidates */
  chain: 1.84,
  /** per-turn chance a 2-card opponent goes out over the coming turns */
  two: 0.14,
  /** a Not-sure call scales that */
  notSure: 0.66,
  /** the same for a 3-card opponent */
  three: 0.06,
  /** the same for more cards: this ÷ cards left */
  more: 0.16,
  /** noise on p_end (Normal only: ± this share) */
  pNoise: 0,
  /** a tiny random tie-break */
  noise: 0.001,
};

/**
 * Normal's careful moves (when it doesn't slip): Hard's model with half its w and a noisier p_end (± 40%). Its
 * strength is then set by the slip rate (ai-sim --calibrate). Tuning Normal's own weights raised its w above Hard's,
 * so they follow Hard's instead.
 */
export const NORMAL_MODEL = {
  ...HARD_MODEL,
  block: HARD_MODEL.block / 2,
  blockOut: HARD_MODEL.blockOut / 2,
  pNoise: 0.4,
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
 * Is this card already on the piles?
 * @param {Card} card
 * @param {Piles} piles
 * @returns {boolean}
 */
function isOnPiles(card, piles) {
  const pile = piles[suitOf(card)];
  const rank = rankOf(card);
  return !!pile && rank >= pile[0] && rank <= pile[1];
}

/** The suits, for walking the piles. */
const SUITS = /** @type {Suit[]} */ (['S', 'H', 'C', 'D']);

/** How many of its own turns ahead the AI plans; a card it can't play by then counts as stuck for good. */
const PLAN_TURNS = 40;

/**
 * The turn on which the AI expects to play each card it holds, from a quick run of its own coming turns. Each suit
 * grows outwards from its pile in lanes (down and up; a suit not started is one lane, its 7, until the 7 is down).
 * When the next card of a lane is someone else's, they fill it gapTurns after it became playable, while the AI goes
 * on playing elsewhere: so opening the way to its own stuck cards early pays. The AI plays one card a turn, the
 * biggest it can.
 * @param {Card[]} hand
 * @param {Piles} piles
 * @param {number} gapTurns
 * @returns {{points: number, turn: number}[]}  Cards it can't reach within PLAN_TURNS get Infinity.
 */
function playSchedule(hand, piles, gapTurns) {
  const own = new Set(hand);
  /** @type {{suit: Suit, next: number, step: number, openedAt: number}[]} */
  const lanes = [];
  for (const suit of SUITS) {
    const pile = piles[suit];
    if (pile) {
      lanes.push({ suit, next: pile[0] - 1, step: -1, openedAt: 0 });
      lanes.push({ suit, next: pile[1] + 1, step: 1, openedAt: 0 });
    } else {
      lanes.push({ suit, next: 7, step: 0, openedAt: 0 });
    }
  }
  // a lane moves on past its next card; a 7 splits into the two lanes of its suit
  const advance = (/** @type {typeof lanes[0]} */ lane, /** @type {number} */ turn) => {
    lane.openedAt = turn;
    if (lane.step) {
      lane.next += lane.step;
    } else {
      lane.next = 6;
      lane.step = -1;
      lanes.push({ suit: lane.suit, next: 8, step: 1, openedAt: turn });
    }
  };
  const isOpen = (/** @type {typeof lanes[0]} */ lane) => lane.next >= 1 && lane.next <= 13;
  /** @type {Map<Card, number>} */
  const turns = new Map();
  for (let turn = 1; turn <= PLAN_TURNS && turns.size < hand.length; turn++) {
    for (const lane of lanes) {
      while (isOpen(lane) && !own.has(lane.next + lane.suit) && lane.openedAt + gapTurns <= turn) {
        advance(lane, lane.openedAt + gapTurns);
      }
    }
    let bestLane = null;
    for (const lane of lanes) {
      if (isOpen(lane) && own.has(lane.next + lane.suit) && (!bestLane || lane.next > bestLane.next))
        bestLane = lane;
    }
    if (!bestLane) continue;
    turns.set(/** @type {Card} */ (bestLane.next + bestLane.suit), turn);
    advance(bestLane, turn);
  }
  return hand.map(card => ({ points: rankOf(card), turn: turns.get(card) || Infinity }));
}

/**
 * What the table shows about how soon the round may end, worked out once per move from public information only.
 * - For each 1-card opponent: the unseen cards that may be theirs (passes rule some out; a Not-sure call rules out
 *   every card that fits now, a Sure one every card that doesn't), and how many players who can still play (their
 *   last move wasn't a pass) move between the AI and them, since any of those may open their card first.
 * - hazard: the chance per turn, over the turns after the next, that someone goes out (1 card ≫ 2 ≫ more).
 * @param {Card[]} hand
 * @param {AiView} view
 * @param {typeof HARD_MODEL} model
 * @param {number} noiseFactor  1 for Hard; Normal misjudges by a random factor.
 * @returns {{endsBeforeMyTurn: (piles: Piles) => number, hazard: number}}
 */
function readTable(hand, view, model, noiseFactor) {
  const own = new Set(hand);
  const players = view.cardsLeft.length;
  const unseen = ALL_CARDS.filter(card => !own.has(card) && !isOnPiles(card, view.piles));
  const missing = cardsKnownMissing(hand, view);
  /** @type {Object<number, boolean>} */
  const canPlay = {};
  for (const move of view.history || []) canPlay[move.seat] = move.card !== 'pass';
  const opponents = view.cardsLeft
    .map((cards, seat) => ({ seat, cards, distance: (seat - view.me + players) % players }))
    .filter(player => player.seat !== view.me && player.cards > 0);
  const isActive = (/** @type {number} */ seat) => canPlay[seat] !== false;
  const activeCount = opponents.filter(player => isActive(player.seat)).length;
  let hazardStays = 1;
  /** @type {{sure: boolean, candidates: Card[], activeBefore: number}[]} */
  const lastCards = [];
  for (const player of opponents) {
    const call = view.calls && view.calls[player.seat];
    const sure = !!call && call.cardsLeft === player.cards && call.call === 'sure';
    let chance;
    if (player.cards === 1) {
      const fitsNow = (/** @type {Card} */ card) => fitsPiles(card, view.piles, false);
      let candidates = unseen.filter(card => !missing[player.seat].has(card) && fitsNow(card) === sure);
      if (!candidates.length) candidates = unseen;
      const activeBefore = opponents.filter(
        other => other.distance < player.distance && isActive(other.seat)
      ).length;
      lastCards.push({ sure, candidates, activeBefore });
      chance = sure ? 1 : (model.chain * (activeCount + 1)) / candidates.length;
    } else if (player.cards === 2) {
      chance = model.two * (sure ? 1 : model.notSure);
    } else if (player.cards === 3) {
      chance = model.three;
    } else {
      chance = model.more / player.cards;
    }
    hazardStays *= 1 - Math.min(1, chance * noiseFactor);
  }
  /** @param {Piles} piles  The piles after the AI's move. */
  const endsBeforeMyTurn = piles => {
    let stays = 1;
    for (const player of lastCards) {
      if (player.sure) return 1;
      const opened = player.candidates.filter(card => fitsPiles(card, piles, false)).length;
      const perTurn = Math.min(1, model.chain / player.candidates.length);
      const chance = 1 - (1 - opened / player.candidates.length) * Math.pow(1 - perTurn, player.activeBefore);
      stays *= 1 - Math.min(1, chance * noiseFactor);
    }
    return 1 - stays;
  };
  return { endsBeforeMyTurn, hazard: 1 - hazardStays };
}

// ---- The expected-points model (Normal; Hard's shedding) ----

/**
 * The AI's expected points left at round end if it plays this card now: each card it keeps costs its points × the
 * chance it's still in hand when the round ends, from the turn it can be played on (playSchedule), the chance the
 * round ends before the AI's next turn (which this play may raise), and the hazard per turn after that.
 * @param {Card[]} hand
 * @param {Card} card
 * @param {AiView} view
 * @param {typeof HARD_MODEL} model
 * @param {ReturnType<typeof readTable>} table
 * @returns {{endBeforeMyTurn: number, expected: number}}
 */
function expectedPoints(hand, card, view, model, table) {
  const piles = growPiles(view.piles, card);
  const rest = hand.filter(other => other !== card);
  const endBeforeMyTurn = table.endsBeforeMyTurn(piles);
  let expected = 0;
  for (const kept of playSchedule(rest, piles, model.gapTurns)) {
    // a card it can't reach in its plan stays in hand (and 1 ** Infinity would be NaN)
    const stillHeld =
      kept.turn === Infinity ? 1 : 1 - (1 - endBeforeMyTurn) * Math.pow(1 - table.hazard, kept.turn - 1);
    expected += kept.points * stillHeld;
  }
  return { endBeforeMyTurn, expected };
}

/**
 * Hard (and Normal's careful moves, with a smaller w and a noisier p_end). For each legal card, the lowest score wins:
 *   score = my expected points left at round end − w × points stranded for opponents.
 * - p_end, the chance the round ends before the AI's next turn, comes from readTable; later turns use its hazard.
 * - My expected points: each card kept costs its points × the chance it's still in hand when the round ends, from
 *   the turn it can be played on (playSchedule). So high cards go while p_end is high, and cards that open nothing
 *   ("free" cards) are cheap to keep only while it's low.
 * - Stranding: only the points a play releases differ between cards (releasedPoints). w = block × (1 − ease × p_end)
 *   at the start of the move, so blocking fades into shedding with no mode switch.
 * - Sure of going out: its own points will be 0 however it orders its plays (if no one gets out first), so w is
 *   blockOut: it plays first what opens least for others and keeps the strongest block for last.
 * @param {Card[]} hand
 * @param {Card[]} legal
 * @param {AiView} view
 * @param {() => number} random
 * @param {typeof HARD_MODEL} model
 * @param {{card: Card, endBeforeMyTurn: number, expected: number, release: number, score: number}[]} [details]
 *   When given, filled with what it worked out for each card (tests/ai-cases.js logs it).
 * @returns {Card|null}
 */
function modelPick(hand, legal, view, random, model, details) {
  const own = new Set(hand);
  const goingOut = reachableAlone(hand, view.piles).size === hand.length;
  const noiseFactor = model.pNoise ? 1 + model.pNoise * (2 * random() - 1) : 1;
  const table = readTable(hand, view, model, noiseFactor);
  const endNow = table.endsBeforeMyTurn(view.piles);
  const endSoon = 1 - (1 - endNow) * (1 - table.hazard);
  // being sure of going out pays only if no one gets there first, so that weight fades with p_end too
  const weight = (goingOut ? model.blockOut : model.block) * Math.max(0, 1 - model.ease * endSoon);
  let best = null;
  let bestScore = Infinity;
  for (const card of legal) {
    const { endBeforeMyTurn, expected } = expectedPoints(hand, card, view, model, table);
    const release = releasedPoints(card, own);
    const score = expected + weight * release + random() * model.noise;
    if (details) details.push({ card, endBeforeMyTurn, expected, release, score });
    if (score < bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

// ---- Hard: the first draft's scores plus the model's shedding ----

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

/**
 * Hard: each legal card gets a score and the highest wins. The blocking and tempo ideas of A.19's first draft, plus
 * the expected-points model's shedding: mix × the points it expects to be left with after this play is subtracted.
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
  // the model's view of how soon the round may end, for its shedding term
  const table = weights.mix ? readTable(hand, view, HARD_MODEL, 1) : null;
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
    if (table) score -= weights.mix * expectedPoints(hand, card, view, HARD_MODEL, table).expected;
    score += weights.points * rank + random() * weights.noise;
    if (score > bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

/**
 * What the expected-points model works out for each legal card: the chance the round ends before its next turn, its expected
 * points, the release cost and the score (lowest wins). For tests and tuning only.
 * @param {Card[]} hand
 * @param {AiView} view
 * @param {typeof HARD_MODEL} [model]
 * @returns {{card: Card, endBeforeMyTurn: number, expected: number, release: number, score: number}[]}
 */
export function explainModel(hand, view, model) {
  const legal = hand.filter(card => fitsPiles(card, view.piles, view.isFirstMove));
  /** @type {{card: Card, endBeforeMyTurn: number, expected: number, release: number, score: number}[]} */
  const details = [];
  modelPick(hand, legal, view, () => 0, model || HARD_MODEL, details);
  return details;
}

/**
 * Chooses the card an AI plays, or null when nothing fits (then it passes). With one legal card there's no choice,
 * so no random number is drawn. Easy plays a random legal card. Normal slips like a person: on a share of its moves
 * (AI_OPTIONS.slip) it plays a random legal card, and otherwise plays the model with NORMAL_MODEL. Hard always plays its
 * best. Expert runs the Monte Carlo search (./expert.js) at tables of up to EXPERT_MAX_PLAYERS; at bigger tables, or
 * when the host's phone ran out of time before enough deals, it plays Hard. Classic (away or timed-out people) is
 * unchanged since A.14.
 * @param {AiStyle} style
 * @param {Card[]} hand
 * @param {AiView} view
 * @param {() => number} random  Like Math.random.
 * @param {typeof HARD_WEIGHTS | typeof HARD_MODEL} [weights]  Only the tuner passes others (Hard's or Normal's).
 * @param {() => number} [now]  The host's clock in ms, for Expert's time budget. Without it Expert always runs its
 *   full search (the simulator and tests).
 * @returns {Card|null}
 */
export function pickCard(style, hand, view, random, weights, now) {
  const legal = hand.filter(card => fitsPiles(card, view.piles, view.isFirstMove));
  if (!legal.length) return null;
  if (legal.length === 1) return legal[0];
  if (style === 'easy' || (style === 'normal' && random() < AI_OPTIONS.slip)) {
    return legal[Math.floor(random() * legal.length)];
  }
  if (style === 'expert' && view.cardsLeft.length <= EXPERT_MAX_PLAYERS) {
    const card = expertPick(hand, view, random, now);
    if (card) return card;
  }
  if (style === 'hard' || style === 'expert') {
    return scoredPick(
      hand,
      legal,
      view,
      random,
      /** @type {typeof HARD_WEIGHTS} */ (weights || HARD_WEIGHTS)
    );
  }
  if (style === 'normal') {
    return modelPick(hand, legal, view, random, /** @type {typeof HARD_MODEL} */ (weights || NORMAL_MODEL));
  }
  return classicPick(hand, legal);
}

export { canGoOutAlone };
