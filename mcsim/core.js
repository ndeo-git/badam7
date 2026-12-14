// core.js — fast Badam 7 engine on integer cards, the spec v2.1 heuristic, and the shared policy.
// Card c in 0..51: suit = c / 13 | 0 (S, H, C, D), rank = c % 13 + 1 (A = 1 … K = 13). Points = rank.
'use strict';

const SUITS = 'SHCD';
const OPEN = 1 * 13 + 6; // 7H
const cardOf = (s, r) => s * 13 + r - 1;
const toCode = c => (c % 13 + 1) + SUITS[(c / 13) | 0];
const fromCode = code => cardOf(SUITS.indexOf(code.slice(-1)), parseInt(code, 10));

// seeded random (same as tests/ai-sim.js)
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/** Does card c fit piles lo/hi (0 = suit not started)? */
function fits(c, lo, hi, first) {
  if (first) return c === OPEN;
  const s = (c / 13) | 0, r = c % 13 + 1;
  if (lo[s] === 0) return r === 7;
  return r === lo[s] - 1 || r === hi[s] + 1;
}
function grow(lo, hi, c) {
  const s = (c / 13) | 0, r = c % 13 + 1;
  if (lo[s] === 0) { lo[s] = 7; hi[s] = 7; } else if (r < lo[s]) lo[s] = r; else hi[s] = r;
}
function legalOf(hand, lo, hi, first, out) {
  out.length = 0;
  for (let i = 0; i < hand.length; i++) if (fits(hand[i], lo, hi, first)) out.push(hand[i]);
  return out;
}
/** Can this hand be played out with no help (repo's canGoOutAlone)? own is a Uint8Array(52) of the hand. */
function goOutAlone(hand, lo0, hi0) {
  const lo = lo0.slice(), hi = hi0.slice();
  const rest = hand.slice();
  let progress = true;
  while (rest.length && progress) {
    progress = false;
    for (let i = 0; i < rest.length; i++) {
      if (fits(rest[i], lo, hi, false)) { grow(lo, hi, rest[i]); rest.splice(i, 1); progress = true; break; }
    }
  }
  return rest.length === 0;
}

// ---- spec v2.1 heuristic (section 6) ----
const W = { gamma: 0.5, beta: 0.3, lambda0: 4, rho: 1, gammaS: 0.7, kappa: 5, eta: 8, mu: 1 };

/** Free moves held (section 2), for hand flags own and piles lo/hi. */
function freeMoves(own, lo, hi) {
  let free = 0;
  for (let s = 0; s < 4; s++) {
    if (lo[s] > 0) {
      free += runFree(own, s, lo[s] - 1, -1) + runFree(own, s, hi[s] + 1, 1);
    } else if (own[cardOf(s, 7)] && own[cardOf(s, 6)] && own[cardOf(s, 8)]) {
      free += 1 + runFree(own, s, 6, -1) + runFree(own, s, 8, 1);
    }
  }
  return free;
}
function runFree(own, s, start, dir) {
  let k = 0, x = start;
  while (x >= 1 && x <= 13 && own[cardOf(s, x)]) { k++; x += dir; }
  if (k === 0) return 0;
  return (x < 1 || x > 13) ? k : k - 1;
}

/**
 * Score of move m for a player with hand (array) / own flags, before the move. sizes = hand sizes per seat,
 * me = seat. Returns s(m). Uses only the player's own hand and public info.
 */
function scoreMove(m, hand, own, lo, hi, sizes, me, w) {
  const s = (m / 13) | 0, r = m % 13 + 1;
  const dirs = r === 7 ? [-1, 1] : [r > 7 ? 1 : -1];
  own[m] = 0;
  let openCost = 0, selfProg = 0;
  const unlocked = [];
  for (const dir of dirs) {
    let k = 0, blocked = false, d = 0;
    for (let x = r + dir; x >= 1 && x <= 13; x += dir) {
      const c = cardOf(s, x);
      if (own[c]) {
        blocked = true;
        selfProg += (x + w.kappa) * Math.pow(w.gammaS, d);
      } else {
        if (!blocked) { openCost += Math.pow(w.gamma, k) * x; k++; if (k === 1) unlocked.push(c); }
        d++;
      }
    }
  }
  // board after
  const lo2 = lo.slice(), hi2 = hi.slice();
  grow(lo2, hi2, m);
  const free = freeMoves(own, lo2, hi2);
  let handPts = 0;
  const rest = [];
  for (const c of hand) if (c !== m) { rest.push(c); handPts += c % 13 + 1; }
  const contained = goOutAlone(rest, lo2, hi2) ? 1 : 0;
  // BlockRisk: opponents with <= 2 cards might hold an unlocked card
  let block = 0;
  if (unlocked.length) {
    let total = 0;
    for (let q = 0; q < sizes.length; q++) if (q !== me) total += sizes[q];
    for (let q = 0; q < sizes.length; q++) {
      if (q === me || sizes[q] === 0 || sizes[q] > 2) continue;
      const p = sizes[q] / total;
      let none = 1;
      for (let i = 0; i < unlocked.length; i++) none *= 1 - p;
      block += w.mu * (1 - none) * handPts;
    }
  }
  own[m] = 1;
  return -openCost + w.beta * r + w.lambda0 * free + w.rho * selfProg + w.eta * contained - block;
}

/** Shared policy: softmax over s(m) with inverse temperature alpha (Infinity = argmax), random share eps. */
function policyPick(legal, hand, own, lo, hi, sizes, me, alpha, eps, rnd, w) {
  if (legal.length === 1) return legal[0];
  if (eps > 0 && rnd() < eps) return legal[(rnd() * legal.length) | 0];
  let best = legal[0], bestS = -Infinity;
  const sc = new Array(legal.length);
  for (let i = 0; i < legal.length; i++) {
    sc[i] = scoreMove(legal[i], hand, own, lo, hi, sizes, me, w);
    if (sc[i] > bestS) { bestS = sc[i]; best = legal[i]; }
  }
  if (alpha === Infinity) return best;
  let z = 0;
  for (let i = 0; i < sc.length; i++) { sc[i] = Math.exp(alpha * (sc[i] - bestS)); z += sc[i]; }
  let u = rnd() * z;
  for (let i = 0; i < sc.length; i++) { u -= sc[i]; if (u <= 0) return legal[i]; }
  return legal[legal.length - 1];
}

module.exports = { SUITS, OPEN, cardOf, toCode, fromCode, rng, fits, grow, legalOf, goOutAlone, freeMoves, scoreMove, policyPick, W };
