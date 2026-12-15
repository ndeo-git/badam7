// @ts-check
/**
 * expert-policy.js — the fast card engine and the quick move score the Expert AI uses inside its simulations
 * (spec v2.2, section 6). The imagined players in each simulation pick their cards with this score, softened at
 * random (a softmax), so they play like reasonable people rather than perfect ones.
 *
 * Cards are numbers 0–51 here, because the simulations play hundreds of thousands of moves per decision:
 * suit = card / 13 (S, H, C, D), rank = card % 13 + 1 (A = 1 … K = 13), points = rank. Piles are two arrays, lo and
 * hi, per suit (0 = suit not started). ./expert.js converts the game's card codes at its edges.
 *
 * Ported from mcsim/core.js; tests/expert-fidelity.js checks the port picks the same cards as mcsim. Changing any
 * arithmetic here, or the order random numbers are drawn, changes Expert's moves and breaks that check.
 *
 * Depends on: nothing. Used by: ./expert.js.
 * Never put here: DOM, Firebase, Date.now() or Math.random(). Random numbers come from seededRandom.
 */

// ---------------------------------------------------------------------------------------------------------------
// Cards as numbers
// ---------------------------------------------------------------------------------------------------------------

/** Suit letters in card-number order. */
export const SUIT_LETTERS = 'SHCD';

/** 7♥, the opening card. */
export const OPENING = 1 * 13 + 6;

/**
 * The card number for a suit index and rank.
 * @param {number} suit  0–3 (S, H, C, D).
 * @param {number} rank  1–13.
 * @returns {number}
 */
export const cardOf = (suit, rank) => suit * 13 + rank - 1;

/**
 * The game's card code ('13S') for a card number.
 * @param {number} card
 * @returns {string}
 */
export const toCode = card => (card % 13) + 1 + SUIT_LETTERS[(card / 13) | 0];

/**
 * The card number for a game card code ('13S').
 * @param {string} code
 * @returns {number}
 */
export const fromCode = code => cardOf(SUIT_LETTERS.indexOf(code.slice(-1)), parseInt(code, 10));

/**
 * A seeded random function (mulberry32, the same as tests/ai-sim.js and mcsim), so a decision can be replayed exactly.
 * @param {number} seed
 * @returns {() => number}  Like Math.random.
 */
export function seededRandom(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Piles
// ---------------------------------------------------------------------------------------------------------------

/**
 * Does the card fit the piles? Before 7♥ is down only 7♥ fits; an unstarted suit takes only its 7.
 * @param {number} card
 * @param {number[]} lo  Lowest rank down per suit (0 = not started).
 * @param {number[]} hi  Highest rank down per suit.
 * @param {boolean} first  Is this the round's first move?
 * @returns {boolean}
 */
export function fits(card, lo, hi, first) {
  if (first) return card === OPENING;
  const suit = (card / 13) | 0;
  const rank = (card % 13) + 1;
  if (lo[suit] === 0) return rank === 7;
  return rank === lo[suit] - 1 || rank === hi[suit] + 1;
}

/**
 * Puts a card on the piles (the caller has checked it fits).
 * @param {number[]} lo  Changed in place.
 * @param {number[]} hi  Changed in place.
 * @param {number} card
 */
export function grow(lo, hi, card) {
  const suit = (card / 13) | 0;
  const rank = (card % 13) + 1;
  if (lo[suit] === 0) {
    lo[suit] = 7;
    hi[suit] = 7;
  } else if (rank < lo[suit]) lo[suit] = rank;
  else hi[suit] = rank;
}

/**
 * The hand's cards that fit now, in hand order.
 * @param {number[]} hand
 * @param {number[]} lo
 * @param {number[]} hi
 * @param {boolean} first
 * @param {number[]} out  Reused to save allocations; cleared first.
 * @returns {number[]}  out.
 */
export function legalOf(hand, lo, hi, first, out) {
  out.length = 0;
  for (let i = 0; i < hand.length; i++) if (fits(hand[i], lo, hi, first)) out.push(hand[i]);
  return out;
}

/**
 * Can this hand be played out with no help from anyone (the game's Sure test, canGoOutAlone)?
 * @param {number[]} hand
 * @param {number[]} startLo
 * @param {number[]} startHi
 * @returns {boolean}
 */
export function goOutAlone(hand, startLo, startHi) {
  const lo = startLo.slice();
  const hi = startHi.slice();
  const rest = hand.slice();
  let progress = true;
  while (rest.length && progress) {
    progress = false;
    for (let i = 0; i < rest.length; i++) {
      if (fits(rest[i], lo, hi, false)) {
        grow(lo, hi, rest[i]);
        rest.splice(i, 1);
        progress = true;
        break;
      }
    }
  }
  return rest.length === 0;
}

// ---------------------------------------------------------------------------------------------------------------
// The quick move score (spec section 6)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The spec's heuristic weights (section 6): open cost decay (gamma), rank (beta), free moves held (lambda0), own
 * progress (rho, gammaS, kappa), going out alone (eta) and the risk of feeding a near-out player (mu).
 */
export const POLICY_WEIGHTS = {
  gamma: 0.5,
  beta: 0.3,
  lambda0: 4,
  rho: 1,
  gammaS: 0.7,
  kappa: 5,
  eta: 8,
  mu: 1,
};

/** @typedef {typeof POLICY_WEIGHTS} PolicyWeights */

/**
 * Free moves held (spec section 2): runs of own cards that start at an open pile end, which nobody can block.
 * @param {Uint8Array} own  1 for each card in the hand.
 * @param {number[]} lo
 * @param {number[]} hi
 * @returns {number}
 */
export function freeMoves(own, lo, hi) {
  let free = 0;
  for (let suit = 0; suit < 4; suit++) {
    if (lo[suit] > 0) {
      free += runFree(own, suit, lo[suit] - 1, -1) + runFree(own, suit, hi[suit] + 1, 1);
    } else if (own[cardOf(suit, 7)] && own[cardOf(suit, 6)] && own[cardOf(suit, 8)]) {
      free += 1 + runFree(own, suit, 6, -1) + runFree(own, suit, 8, 1);
    }
  }
  return free;
}

/**
 * The free moves in one run of own cards from start in direction dir: all of them if the run reaches A or K
 * (nothing beyond to open), otherwise all but the last (playing the last opens the next card for others).
 * @param {Uint8Array} own
 * @param {number} suit
 * @param {number} start  The first rank of the run.
 * @param {number} dir  -1 down, 1 up.
 * @returns {number}
 */
function runFree(own, suit, start, dir) {
  let count = 0;
  let rank = start;
  while (rank >= 1 && rank <= 13 && own[cardOf(suit, rank)]) {
    count++;
    rank += dir;
  }
  if (count === 0) return 0;
  return rank < 1 || rank > 13 ? count : count - 1;
}

/**
 * The score of playing card m (higher is better), from the player's own hand and public information only:
 * − the cards it opens for others (decaying with distance), + its rank (shedding), + free moves afterwards, + own
 * cards it brings closer, + going out alone afterwards, − the risk that a player with 1–2 cards holds what it opens.
 * @param {number} m  The card to score.
 * @param {number[]} hand  The player's hand, before the move.
 * @param {Uint8Array} own  1 for each card in the hand (briefly changed, restored before returning).
 * @param {number[]} lo
 * @param {number[]} hi
 * @param {number[]} sizes  Hand sizes per seat.
 * @param {number} me  The player's seat.
 * @param {PolicyWeights} w
 * @returns {number}
 */
export function scoreMove(m, hand, own, lo, hi, sizes, me, w) {
  const suit = (m / 13) | 0;
  const rank = (m % 13) + 1;
  const dirs = rank === 7 ? [-1, 1] : [rank > 7 ? 1 : -1];
  own[m] = 0;
  let openCost = 0;
  let selfProgress = 0;
  /** @type {number[]} */
  const unlocked = [];
  for (const dir of dirs) {
    let opened = 0;
    let blocked = false;
    let gaps = 0;
    for (let x = rank + dir; x >= 1 && x <= 13; x += dir) {
      const card = cardOf(suit, x);
      if (own[card]) {
        blocked = true;
        selfProgress += (x + w.kappa) * Math.pow(w.gammaS, gaps);
      } else {
        if (!blocked) {
          openCost += Math.pow(w.gamma, opened) * x;
          opened++;
          if (opened === 1) unlocked.push(card);
        }
        gaps++;
      }
    }
  }
  const loAfter = lo.slice();
  const hiAfter = hi.slice();
  grow(loAfter, hiAfter, m);
  const free = freeMoves(own, loAfter, hiAfter);
  let handPoints = 0;
  /** @type {number[]} */
  const rest = [];
  for (const card of hand) {
    if (card !== m) {
      rest.push(card);
      handPoints += (card % 13) + 1;
    }
  }
  const contained = goOutAlone(rest, loAfter, hiAfter) ? 1 : 0;
  // BlockRisk: a player with 1–2 cards may hold the card this opens (by hand size only; spec 6.2).
  let block = 0;
  if (unlocked.length) {
    let total = 0;
    for (let q = 0; q < sizes.length; q++) if (q !== me) total += sizes[q];
    for (let q = 0; q < sizes.length; q++) {
      if (q === me || sizes[q] === 0 || sizes[q] > 2) continue;
      const share = sizes[q] / total;
      let none = 1;
      for (let i = 0; i < unlocked.length; i++) none *= 1 - share;
      block += w.mu * (1 - none) * handPoints;
    }
  }
  own[m] = 1;
  return -openCost + w.beta * rank + w.lambda0 * free + w.rho * selfProgress + w.eta * contained - block;
}

/**
 * The imagined players' choice: with share eps a random legal card, otherwise a softmax over scoreMove with
 * inverse temperature alpha (Infinity = always the best score). One legal card draws no random number.
 * @param {number[]} legal
 * @param {number[]} hand
 * @param {Uint8Array} own
 * @param {number[]} lo
 * @param {number[]} hi
 * @param {number[]} sizes
 * @param {number} me
 * @param {number} alpha
 * @param {number} eps
 * @param {() => number} random
 * @param {PolicyWeights} w
 * @returns {number}
 */
export function policyPick(legal, hand, own, lo, hi, sizes, me, alpha, eps, random, w) {
  if (legal.length === 1) return legal[0];
  if (eps > 0 && random() < eps) return legal[(random() * legal.length) | 0];
  let best = legal[0];
  let bestScore = -Infinity;
  const scores = new Array(legal.length);
  for (let i = 0; i < legal.length; i++) {
    scores[i] = scoreMove(legal[i], hand, own, lo, hi, sizes, me, w);
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      best = legal[i];
    }
  }
  if (alpha === Infinity) return best;
  let total = 0;
  for (let i = 0; i < scores.length; i++) {
    scores[i] = Math.exp(alpha * (scores[i] - bestScore));
    total += scores[i];
  }
  let u = random() * total;
  for (let i = 0; i < scores.length; i++) {
    u -= scores[i];
    if (u <= 0) return legal[i];
  }
  return legal[legal.length - 1];
}
