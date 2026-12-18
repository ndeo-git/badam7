// @ts-check
/**
 * expert.js — the Expert AI: a Monte Carlo search (spec v2.2, docs/ai/). For each card it may play, it deals the
 * unseen cards to the other players many times in ways consistent with everything public (hand sizes, passes in the
 * game's last 8 moves, Sure / Not-sure calls), plays each deal to the end of the round with reasonable imagined
 * players (./expert-policy.js), and keeps the card that leaves it the fewest points against the others' average.
 *
 * Like every AI here it sees only what a person at the table could: its own hand and the AiView. It never sees
 * other hands; the deals it imagines are drawn from what it can't see.
 *
 * Ported from mcsim/mc.js with the settings the simulator chose (points goal, 200 deals, priority-order endgame,
 * the last 8 moves, calls read, the tactical rule). tests/expert-fidelity.js checks it picks the same cards as mcsim
 * on thousands of positions. Changing any arithmetic, or the order random numbers are drawn, breaks that check.
 *
 * Depends on: ./expert-policy.js. Used by: ./ai.js (pickCard's 'expert' style), tests.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). The clock and the random function are passed in.
 */

import {
  POLICY_WEIGHTS,
  fromCode,
  toCode,
  seededRandom,
  fits,
  grow,
  legalOf,
  goOutAlone,
  policyPick,
} from './expert-policy.js?v=A.25';

/** @typedef {import('../../model/schema.js').Card} Card */
/** @typedef {import('./ai.js').AiView} AiView */

// ---------------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------------

/**
 * Expert plays only at tables up to this size; bigger tables get Hard. Simulator, 1000 deals per size: Expert's
 * lead over Hard is clear at 3–5 players, within noise at 6 and gone at 7–8, where it is also slow (CLAUDE.md, A.20).
 */
export const EXPERT_MAX_PLAYERS = 5;

/** Deals imagined per decision when there is time (spec: 200; more gained nothing measurable). */
export const EXPERT_DEALS = 200;

/** Deals are imagined in batches; the clock is read only between batches. */
export const EXPERT_BATCH = 25;

/** No new batch starts after this long: the search runs on the host's phone while the game waits. */
export const EXPERT_TIME_BUDGET_MS = 250;

/** With fewer deals than this when time runs out, the search is too noisy: the caller plays Hard instead. */
export const EXPERT_MIN_DEALS = 50;

/** Tries to draw a deal that matches every 2+-card Sure / Not-sure call before keeping one that doesn't. */
const REJECT_TRIES = 200;

/**
 * How the imagined players choose (spec 5): others softly (alpha 0.25) with a 10% random card; Expert's own later
 * moves more sharply (alpha 2).
 */
const ROLLOUT_POLICY = { alphaOpp: 0.25, epsOpp: 0.1, alphaSelf: 2 };

/** Safety limit on the moves in one imagined round (a round can't take this many). */
const ROLLOUT_STEP_LIMIT = 3000;

// ---------------------------------------------------------------------------------------------------------------
// From the game's view to the search's
// ---------------------------------------------------------------------------------------------------------------

/**
 * What the search works from, with cards as numbers.
 * @typedef {object} SearchView
 * @property {number} me
 * @property {number[]} hand
 * @property {number[]} lo  Lowest rank down per suit S H C D (0 = not started).
 * @property {number[]} hi
 * @property {boolean} first  The round's first move.
 * @property {number[]} sizes  Cards left per seat.
 * @property {{seat: number, card: number}[]} history  The game's last moves, oldest first; card −1 is a pass.
 * @property {(boolean|null)[]} calls  Per seat: true = Sure, false = Not sure, null = no current call.
 */

/**
 * Converts the game's AiView and hand into the search's numbers. A call counts only while its cardsLeft equals the
 * player's current card count (an older call is stale). No call threshold is assumed: whatever the table announces
 * is used, so a table with calls from 3 cards, or none, needs no change here.
 * @param {Card[]} hand
 * @param {AiView} view
 * @returns {SearchView}
 */
export function toSearchView(hand, view) {
  const lo = [0, 0, 0, 0];
  const hi = [0, 0, 0, 0];
  /** @type {('S'|'H'|'C'|'D')[]} */
  const suits = ['S', 'H', 'C', 'D'];
  suits.forEach((suit, index) => {
    const pile = view.piles[suit];
    if (pile) {
      lo[index] = pile[0];
      hi[index] = pile[1];
    }
  });
  const sizes = view.cardsLeft.slice();
  /** @type {{seat: number, card: number}[]} */
  const history = [];
  for (const move of view.history || []) {
    if (move.card === 'pass') history.push({ seat: move.seat, card: -1 });
    else if (move.card) history.push({ seat: move.seat, card: fromCode(move.card) });
  }
  const calls = sizes.map((size, seat) => {
    const entry = view.calls && view.calls[seat];
    return entry && entry.cardsLeft === size ? entry.call === 'sure' : null;
  });
  return { me: view.me, hand: hand.map(fromCode), lo, hi, first: view.isFirstMove, sizes, history, calls };
}

// ---------------------------------------------------------------------------------------------------------------
// What passes rule out
// ---------------------------------------------------------------------------------------------------------------

/**
 * The cards each seat can't hold: a pass means none of the cards that fit at that moment. The history holds only
 * the last 8 moves, so the piles at its start are unknown; they are rebuilt by undoing plays newest-first from the
 * current piles.
 * @param {{seat: number, card: number}[]} history
 * @param {number} players
 * @param {number[]} currentLo
 * @param {number[]} currentHi
 * @returns {Uint8Array[]}  Per seat, 1 for each card it can't hold.
 */
export function cannotHoldFromHistory(history, players, currentLo, currentHi) {
  const cannot = Array.from({ length: players }, () => new Uint8Array(52));
  const lo = currentLo.slice();
  const hi = currentHi.slice();
  for (let i = history.length - 1; i >= 0; i--) {
    const move = history[i];
    if (move.card < 0) {
      for (let card = 0; card < 52; card++) if (fits(card, lo, hi, false)) cannot[move.seat][card] = 1;
    } else {
      const suit = (move.card / 13) | 0;
      const rank = (move.card % 13) + 1;
      if (lo[suit] === hi[suit]) {
        lo[suit] = 0;
        hi[suit] = 0;
      } else if (rank === lo[suit]) lo[suit]++;
      else hi[suit]--;
    }
  }
  return cannot;
}

// ---------------------------------------------------------------------------------------------------------------
// Imagined deals (spec 4.2)
// ---------------------------------------------------------------------------------------------------------------

/**
 * @typedef {object} Sampler
 * @property {number} total  How many valid deals exist (0: the constraints contradict each other).
 * @property {(random: () => number) => number[][]} sample  One deal, per opponent in opps order; every valid deal
 *   equally likely.
 */

/**
 * A deal sampler by completion counts: it counts, for each card in turn, how many valid ways the rest can be dealt
 * if this card goes to each opponent, and picks in proportion. So every deal that respects hand sizes and what
 * passes rule out is equally likely, with no rejected tries.
 * @param {number[]} cards  The unseen cards.
 * @param {number[]} opps  The opponents' seats.
 * @param {number[]} caps  Their hand sizes.
 * @param {Uint8Array[]} cannot  Per seat, the cards it can't hold.
 * @returns {Sampler}
 */
export function makeSampler(cards, opps, caps, cannot) {
  // The most constrained cards first, so dead ends show early.
  const eligible = cards.map(card =>
    opps.map((seat, j) => (cannot[seat][card] ? -1 : j)).filter(j => j >= 0)
  );
  const order = cards.map((card, i) => i).sort((a, b) => eligible[a].length - eligible[b].length);
  const orderedCards = order.map(i => cards[i]);
  const orderedEligible = order.map(i => eligible[i]);
  const opponentCount = opps.length;
  /** @type {number[]} */
  const multipliers = [];
  let product = 1;
  for (let j = 0; j < opponentCount; j++) {
    multipliers.push(product);
    product *= caps[j] + 1;
  }
  const stride = product;
  /** @type {Map<number, number>} */
  const memo = new Map();
  const cardCount = orderedCards.length;
  /**
   * Ways to deal cards i… given the room left (encoded in key, and in room).
   * @param {number} i
   * @param {number} key
   * @param {number[]} room
   * @returns {number}
   */
  const count = (i, key, room) => {
    if (i === cardCount) return 1;
    const memoKey = i * stride + key;
    const known = memo.get(memoKey);
    if (known !== undefined) return known;
    let total = 0;
    for (const j of orderedEligible[i]) {
      if (room[j] > 0) {
        room[j]--;
        total += count(i + 1, key - multipliers[j], room);
        room[j]++;
      }
    }
    memo.set(memoKey, total);
    return total;
  };
  const startKey = caps.reduce((sum, cap, j) => sum + cap * multipliers[j], 0);
  const total = count(0, startKey, caps.slice());
  return {
    total,
    sample(random) {
      const room = caps.slice();
      /** @type {number[][]} */
      const hands = opps.map(() => []);
      let key = startKey;
      for (let i = 0; i < cardCount; i++) {
        let sum = 0;
        /** @type {number[]} */
        const weights = [];
        for (const j of orderedEligible[i]) {
          let weight = 0;
          if (room[j] > 0) {
            room[j]--;
            weight = count(i + 1, key - multipliers[j], room);
            room[j]++;
          }
          weights.push(weight);
          sum += weight;
        }
        let u = random() * sum;
        let pick = orderedEligible[i][orderedEligible[i].length - 1];
        for (let t = 0; t < weights.length; t++) {
          u -= weights[t];
          if (u < 0) {
            pick = orderedEligible[i][t];
            break;
          }
        }
        hands[pick].push(orderedCards[i]);
        room[pick]--;
        key -= multipliers[pick];
      }
      return hands;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Playing an imagined round to its end
// ---------------------------------------------------------------------------------------------------------------

/**
 * Plays an imagined round to its end and returns the seat that went out.
 * @param {number[][]} hands  Per seat (changed in place: what's left is scored).
 * @param {number[]} lo  Changed in place.
 * @param {number[]} hi  Changed in place.
 * @param {number} turn  The next seat to move.
 * @param {number} me
 * @param {number[]|null} myOrder  A priority order for Expert's own cards (the endgame), or null for the policy.
 * @param {() => number} random
 * @param {number} stopAt  A seat certain to go out on its turn (a Sure 1-card opponent), or −1.
 * @returns {number}
 */
function rollout(hands, lo, hi, turn, me, myOrder, random, stopAt) {
  const players = hands.length;
  const own = hands.map(hand => {
    const flags = new Uint8Array(52);
    for (const card of hand) flags[card] = 1;
    return flags;
  });
  const sizes = hands.map(hand => hand.length);
  /** @type {number[]} */
  const legal = [];
  for (let steps = 0; steps < ROLLOUT_STEP_LIMIT; steps++) {
    if (turn === stopAt) {
      hands[turn].length = 0;
      return turn;
    }
    const hand = hands[turn];
    legalOf(hand, lo, hi, false, legal);
    if (legal.length) {
      let card;
      if (turn === me && myOrder) {
        card = legal[0];
        for (const x of myOrder) {
          if (own[me][x] && fits(x, lo, hi, false)) {
            card = x;
            break;
          }
        }
      } else if (legal.length === 1) card = legal[0];
      else if (turn === me) {
        card = policyPick(
          legal,
          hand,
          own[turn],
          lo,
          hi,
          sizes,
          turn,
          ROLLOUT_POLICY.alphaSelf,
          0,
          random,
          POLICY_WEIGHTS
        );
      } else {
        card = policyPick(
          legal,
          hand,
          own[turn],
          lo,
          hi,
          sizes,
          turn,
          ROLLOUT_POLICY.alphaOpp,
          ROLLOUT_POLICY.epsOpp,
          random,
          POLICY_WEIGHTS
        );
      }
      hand.splice(hand.indexOf(card), 1);
      own[turn][card] = 0;
      sizes[turn]--;
      grow(lo, hi, card);
      if (!hand.length) return turn;
    }
    turn = (turn + 1) % players;
  }
  throw new Error('rollout did not end');
}

/**
 * The goal (spec 7.3, points goal, not clipped): the others' average points left minus Expert's own, per 50 points
 * (50 only sets the scale).
 * @param {number[]} points  Per seat, at the round's end.
 * @param {number} me
 * @returns {number}
 */
function pointsGoal(points, me) {
  const players = points.length;
  let others = 0;
  for (let j = 0; j < players; j++) if (j !== me) others += points[j];
  return (others / (players - 1) - points[me]) / 50;
}

/**
 * Every order of the cards (for the endgame's priority orders, at most 3 cards: 6 orders).
 * @param {number[]} cards
 * @returns {number[][]}
 */
function permutations(cards) {
  if (cards.length <= 1) return [cards.slice()];
  /** @type {number[][]} */
  const out = [];
  cards.forEach((x, i) => {
    for (const rest of permutations(cards.slice(0, i).concat(cards.slice(i + 1)))) out.push([x].concat(rest));
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------------------------------------------

/**
 * Expert's choice, with cards as numbers. Deals are imagined in batches; with a clock, no new batch starts after
 * EXPERT_TIME_BUDGET_MS, and with fewer than EXPERT_MIN_DEALS done the answer is −1 (the caller plays Hard). Without
 * a clock (tests, the simulator) it always runs EXPERT_DEALS deals, so the same seed gives the same card.
 * @param {SearchView} view
 * @param {{seed: number, deals?: number, now?: () => number}} options  seed: any whole number from 1.
 * @returns {{card: number, deals: number}}  card −1: too few deals in time.
 */
export function expertSearch(view, options) {
  const { me, hand, lo, hi, first, sizes } = view;
  const legal = legalOf(hand, lo, hi, first, []);
  if (legal.length <= 1) return { card: legal.length ? legal[0] : -1, deals: 0 };
  const startedAt = options.now ? options.now() : 0;
  const players = sizes.length;
  const dealsWanted = options.deals || EXPERT_DEALS;
  const cannot = cannotHoldFromHistory(view.history, players, lo, hi);
  const mine = new Uint8Array(52);
  for (const card of hand) mine[card] = 1;
  /** @type {number[]} */
  const unseen = [];
  for (let card = 0; card < 52; card++) {
    if (mine[card]) continue;
    const suit = (card / 13) | 0;
    const rank = (card % 13) + 1;
    if (lo[suit] > 0 && rank >= lo[suit] && rank <= hi[suit]) continue;
    unseen.push(card);
  }
  /** @type {number[]} */
  const opps = [];
  /** @type {number[]} */
  const caps = [];
  for (let q = 0; q < players; q++) {
    if (q !== me && sizes[q] > 0) {
      opps.push(q);
      caps.push(sizes[q]);
    }
  }
  const noConstraints = () => cannot.map(() => new Uint8Array(52));
  let sampler = makeSampler(unseen, opps, caps, cannot);
  // Contradicting constraints should not happen; if they do, deal freely rather than not at all.
  if (!(sampler.total > 0)) sampler = makeSampler(unseen, opps, caps, noConstraints());

  // Sure / Not-sure calls (spec 4.2). At 1 card a call says exactly which cards the player can hold (Sure: one that
  // fits now; Not sure: one that doesn't). At 2+ cards it is checked on each deal, and deals that don't match are
  // drawn again.
  const calls = view.calls;
  /** @type {{opponent: number, sure: boolean}[]} */
  const callChecks = [];
  let changed = false;
  for (let j = 0; j < opps.length; j++) {
    const q = opps[j];
    const call = calls[q];
    if (call == null) continue;
    if (sizes[q] === 1) {
      for (const card of unseen) {
        if (fits(card, lo, hi, false) !== call) {
          cannot[q][card] = 1;
          changed = true;
        }
      }
    } else callChecks.push({ opponent: j, sure: call });
  }
  if (changed) sampler = makeSampler(unseen, opps, caps, cannot);
  if (!(sampler.total > 0)) sampler = makeSampler(unseen, opps, caps, noConstraints());
  /**
   * One imagined deal that matches the 2+-card calls; after REJECT_TRIES misses, the last one anyway (spec 4.2).
   * @param {() => number} random
   * @returns {number[][]}
   */
  const drawDeal = random => {
    for (let t = 1; t <= REJECT_TRIES; t++) {
      const deal = sampler.sample(random);
      if (callChecks.every(check => goOutAlone(deal[check.opponent], lo, hi) === check.sure)) return deal;
    }
    return sampler.sample(random);
  };

  // The tactical rule (spec 8.5): a Sure 1-card opponent goes out on their turn, certainly (their card fits now and
  // piles only grow), and every opponent moves before Expert's next turn, so this is Expert's last play of the round.
  // In the simulator (A.20 benchmark, 3–8 players) it never changed a move: the plain search found the same card every
  // time. It is kept only so those moves are instant (no simulation when the Sure player moves next).
  let stopAt = -1;
  for (let k = 1; k < players && stopAt < 0; k++) {
    const q = (me + k) % players;
    if (sizes[q] === 1 && calls[q] === true) stopAt = q;
  }
  if (stopAt === (me + 1) % players) {
    // Nobody else plays before the round ends, so only Expert's shed counts: its highest-value legal card.
    let best = legal[0];
    for (const card of legal) if (card % 13 > best % 13) best = card;
    return { card: best, deals: 0 };
  }

  // Someone moves in between: keep searching (Expert's card may open one for them), but only the first card matters,
  // so no priority orders, and every imagined round stops at the Sure player's turn.
  const endgame = hand.length <= 3 && stopAt < 0;
  const candidates = endgame
    ? permutations(hand).filter(order => legal.includes(order[0]))
    : legal.map(card => [card]);
  const sums = new Float64Array(candidates.length);
  const dealRandom = seededRandom(options.seed);
  let deals = 0;
  for (let i = 0; i < dealsWanted; i++) {
    if (options.now && i > 0 && i % EXPERT_BATCH === 0 && options.now() - startedAt > EXPERT_TIME_BUDGET_MS)
      break;
    const dealt = drawDeal(dealRandom);
    // Every candidate plays the same deal with the same random numbers, so differences come from the card alone.
    const rolloutSeed = options.seed * 7919 + i;
    for (let c = 0; c < candidates.length; c++) {
      /** @type {number[][]} */
      const hands = Array.from({ length: players }, () => []);
      hands[me] = hand.slice();
      opps.forEach((q, j) => {
        hands[q] = dealt[j].slice();
      });
      const rolloutLo = lo.slice();
      const rolloutHi = hi.slice();
      const firstCard = candidates[c][0];
      hands[me].splice(hands[me].indexOf(firstCard), 1);
      grow(rolloutLo, rolloutHi, firstCard);
      if (hands[me].length) {
        const order = endgame ? candidates[c] : null;
        rollout(
          hands,
          rolloutLo,
          rolloutHi,
          (me + 1) % players,
          me,
          order,
          seededRandom(rolloutSeed),
          stopAt
        );
      }
      const points = hands.map(cards => cards.reduce((sum, card) => sum + (card % 13) + 1, 0));
      sums[c] += pointsGoal(points, me);
    }
    deals++;
  }
  if (deals < EXPERT_MIN_DEALS && dealsWanted >= EXPERT_MIN_DEALS) return { card: -1, deals };
  let best = 0;
  for (let c = 1; c < candidates.length; c++) if (sums[c] > sums[best]) best = c;
  return { card: candidates[best][0], deals };
}

/**
 * Expert's card for the game, or null when time ran out before enough deals (the caller plays Hard then). Draws one
 * number from random to seed the search, so a seeded game replays exactly.
 * @param {Card[]} hand
 * @param {AiView} view
 * @param {() => number} random  Like Math.random.
 * @param {() => number} [now]  The host's clock in ms; without it the search always runs EXPERT_DEALS deals.
 * @returns {Card|null}
 */
export function expertPick(hand, view, random, now) {
  const seed = 1 + Math.floor(random() * 2147483646);
  const result = expertSearch(toSearchView(hand, view), { seed, now });
  return result.card < 0 ? null : toCode(result.card);
}
