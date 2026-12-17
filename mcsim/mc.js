// mc.js — the spec v2.1 Monte Carlo AI (stage 2: uniform valid deals, no behavioural weighting).
// Sees only: own hand, piles, hand sizes, the public move history (optionally only the last 8 moves), match scores.
'use strict';
const C = require('./core.js');

// ---- hard constraints from passes ----
function cannotHoldFrom(history, n) {
  const cannot = Array.from({ length: n }, () => new Uint8Array(52));
  const lo = [0, 0, 0, 0], hi = [0, 0, 0, 0];
  let first = true;
  // history entries: {seat, card} with card = -1 for a pass. If the history is truncated (last 8), the piles at
  // its start are unknown, so we rebuild them backwards from the current piles instead (see caller).
  for (const h of history) {
    if (h.card < 0) {
      for (let c = 0; c < 52; c++) if (C.fits(c, lo, hi, first)) cannot[h.seat][c] = 1;
    } else { C.grow(lo, hi, h.card); first = false; }
  }
  return cannot;
}
// For a truncated history: undo plays newest-first from the current piles to see each pass's board.
function cannotHoldTruncated(history, n, lo0, hi0) {
  const cannot = Array.from({ length: n }, () => new Uint8Array(52));
  const lo = lo0.slice(), hi = hi0.slice();
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.card < 0) {
      for (let c = 0; c < 52; c++) if (C.fits(c, lo, hi, false)) cannot[h.seat][c] = 1;
    } else {
      const s = (h.card / 13) | 0, r = h.card % 13 + 1;
      if (lo[s] === hi[s]) { lo[s] = 0; hi[s] = 0; } else if (r === lo[s]) lo[s]++; else hi[s]--;
    }
  }
  return cannot;
}

// ---- completion-count sampler (spec 4.2): every valid deal equally likely ----
function makeSampler(cards, opps, caps, cannot) {
  // order cards most constrained first
  const elig = cards.map(c => opps.map((q, j) => (cannot[q][c] ? -1 : j)).filter(j => j >= 0));
  const order = cards.map((c, i) => i).sort((a, b) => elig[a].length - elig[b].length);
  const cs = order.map(i => cards[i]), el = order.map(i => elig[i]);
  const k = opps.length, mult = [];
  let m = 1;
  for (let j = 0; j < k; j++) { mult.push(m); m *= caps[j] + 1; }
  const stride = m, memo = new Map(), n = cs.length;
  const count = (i, key, r) => {
    if (i === n) return 1;
    const mk = i * stride + key;
    const got = memo.get(mk);
    if (got !== undefined) return got;
    let total = 0;
    for (const j of el[i]) if (r[j] > 0) { r[j]--; total += count(i + 1, key - mult[j], r); r[j]++; }
    memo.set(mk, total);
    return total;
  };
  const key0 = caps.reduce((a, cap, j) => a + cap * mult[j], 0);
  const total = count(0, key0, caps.slice());
  return {
    total,
    sample(rnd) {
      const r = caps.slice(), hands = opps.map(() => []);
      let key = key0;
      for (let i = 0; i < n; i++) {
        let sum = 0;
        const ws = [];
        for (const j of el[i]) { let w = 0; if (r[j] > 0) { r[j]--; w = count(i + 1, key - mult[j], r); r[j]++; } ws.push(w); sum += w; }
        let u = rnd() * sum, pick = el[i][el[i].length - 1];
        for (let t = 0; t < ws.length; t++) { u -= ws[t]; if (u < 0) { pick = el[i][t]; break; } }
        hands[pick].push(cs[i]); r[pick]--; key -= mult[pick];
      }
      return hands;
    },
  };
}

// ---- utility (spec 7) ----
const ZS = [], ZW = [];
for (let z = -4; z <= 4.0001; z += 0.25) { ZS.push(z); ZW.push(Math.exp(-z * z / 2)); }
const ZSUM = ZW.reduce((a, b) => a + b, 0);
for (let i = 0; i < ZW.length; i++) ZW[i] /= ZSUM;
function Phi(x) { // standard normal CDF (Abramowitz-Stegun)
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function winProb(totals, me, R, sigma) {
  const sd = sigma * Math.sqrt(R);
  let p = 0;
  for (let i = 0; i < ZS.length; i++) {
    let prod = 1;
    for (let j = 0; j < totals.length; j++) if (j !== me) prod *= Phi((totals[j] - totals[me]) / sd - ZS[i]);
    p += ZW[i] * prod;
  }
  return p;
}
/** Match winner share for seat me (1, 1/k, or 0) under the live tie-breaks; sudden death = equal share. */
function matchShare(totals, wins, last, me) {
  const better = (a, b) => totals[a] - totals[b] || wins[b] - wins[a] || last[a] - last[b];
  let best = 0;
  for (let j = 1; j < totals.length; j++) if (better(j, best) < 0) best = j;
  const tied = [];
  for (let j = 0; j < totals.length; j++) if (better(j, best) === 0) tied.push(j);
  return tied.includes(me) ? 1 / tied.length : 0;
}
function utility(pts, winner, me, ctx) {
  const n = pts.length;
  // goal experiments (2026-12-16): own points only; own points weighted 1.5 against the others' average; and the gap
  // to the closest rival in the running match totals (ctx.scores: the totals before this round, 0s without a match)
  if (ctx && (ctx.mode === 'own' || ctx.mode === 'own15')) {
    let opp = 0; for (let j = 0; j < n; j++) if (j !== me) opp += pts[j];
    return ctx.mode === 'own' ? -pts[me] / 50 : (opp / (n - 1) - 1.5 * pts[me]) / 50;
  }
  if (ctx && ctx.mode === 'rival') {
    const before = ctx.scores || Array(n).fill(0);
    let rival = Infinity; for (let j = 0; j < n; j++) if (j !== me) rival = Math.min(rival, before[j] + pts[j]);
    return (rival - (before[me] + pts[me])) / 50;
  }
  if (!ctx || ctx.mode === 'round' || ctx.mode === 'pts') {
    let opp = 0; for (let j = 0; j < n; j++) if (j !== me) opp += pts[j];
    const gap = (opp / (n - 1) - pts[me]) / 50; // points goal: not clipped (spec v2.2, 7.3); 50 only sets the scale
    if (ctx && ctx.mode === 'pts') return gap;
    return 0.7 * (winner === me ? 1 : -1) + 0.3 * Math.max(-1, Math.min(1, gap)); // v2.1 casual goal, unchanged
  }
  // limit match
  const totals = ctx.scores.map((s, j) => s + pts[j]);
  const wins = ctx.roundsWon.map((w, j) => w + (j === winner ? 1 : 0));
  if (totals.some(t => t >= ctx.limit)) return 2 * matchShare(totals, wins, pts, me) - 1;
  const R = Math.max(1, (ctx.limit - Math.max(...totals)) / (ctx.muR || 15));
  return 2 * winProb(totals, me, R, ctx.sigmaR || 15) - 1;
}

// ---- rollout ----
const POL = { alphaOpp: 0.25, epsOpp: 0.1, alphaSelf: 2 };
/**
 * Play to the end of the round. hands: array per seat (mutated), lo/hi mutated. turn = next seat to move.
 * myPolicy: null (shared policy, alphaSelf) or a priority array of my cards.
 * stopAt: a seat certain to go out on its turn (a Sure 1-card opponent, spec 8.5), or -1: the round ends there.
 */
function rollout(hands, lo, hi, turn, me, myOrder, rnd, w, pol, stopAt) {
  const n = hands.length;
  const own = hands.map(h => { const o = new Uint8Array(52); for (const c of h) o[c] = 1; return o; });
  const sizes = hands.map(h => h.length);
  const legal = [];
  for (let steps = 0; steps < 3000; steps++) {
    if (turn === stopAt) { hands[turn].length = 0; return turn; }
    const h = hands[turn];
    C.legalOf(h, lo, hi, false, legal);
    if (legal.length) {
      let c;
      if (turn === me && myOrder) {
        c = legal[0];
        for (const x of myOrder) if (own[me][x] && C.fits(x, lo, hi, false)) { c = x; break; }
      } else if (legal.length === 1) c = legal[0];
      else if (pol.external && (turn !== me || pol.externalSelf)) c = pol.external(h, lo, hi, sizes, turn, rnd);
      else if (turn === me) c = C.policyPick(legal, h, own[turn], lo, hi, sizes, turn, pol.alphaSelf, 0, rnd, w);
      else c = C.policyPick(legal, h, own[turn], lo, hi, sizes, turn, pol.alphaOpp, pol.epsOpp, rnd, w);
      h.splice(h.indexOf(c), 1); own[turn][c] = 0; sizes[turn]--; C.grow(lo, hi, c);
      if (!h.length) return turn;
    }
    turn = (turn + 1) % n;
  }
  throw new Error('rollout did not end');
}

function permutations(a) {
  if (a.length <= 1) return [a.slice()];
  const out = [];
  a.forEach((x, i) => { for (const p of permutations(a.slice(0, i).concat(a.slice(i + 1)))) out.push([x].concat(p)); });
  return out;
}

/**
 * The MC AI's choice. view: {me, hand:int[], lo, hi, first, sizes, history:[{seat, card}], historyIsFull,
 * calls (per seat: true = Sure, false = Not sure, null = no current call)}
 * opts: {K, seed, ctx, w, pol, endgame (bool), useCalls (bool), tactical (bool), audit (bool), stats (object to fill)}
 * stats.rej: per decision with rejection, {mean, max, capHits} tries per deal; stats.tac*: tactical-rule counts.
 */
function mcPick(view, opts) {
  const { me, hand, lo, hi, first, sizes } = view;
  const legal = C.legalOf(hand, lo, hi, first, []);
  if (legal.length <= 1) return legal[0];
  const n = sizes.length, w = opts.w || C.W, pol = opts.pol || POL, K = opts.K || 100;
  const cannot = view.historyIsFull ? cannotHoldFrom(view.history, n) : cannotHoldTruncated(view.history, n, lo, hi);
  const mine = new Uint8Array(52); for (const c of hand) mine[c] = 1;
  const unseen = [];
  for (let c = 0; c < 52; c++) {
    if (mine[c]) continue;
    const s = (c / 13) | 0, r = c % 13 + 1;
    if (lo[s] > 0 && r >= lo[s] && r <= hi[s]) continue;
    unseen.push(c);
  }
  const opps = [], caps = [];
  for (let q = 0; q < n; q++) if (q !== me && sizes[q] > 0) { opps.push(q); caps.push(sizes[q]); }
  let sampler = makeSampler(unseen, opps, caps, cannot);
  if (!(sampler.total > 0)) { // inconsistent constraints (should not happen): drop them
    if (opts.stats) opts.stats.badConstraints = (opts.stats.badConstraints || 0) + 1;
    sampler = makeSampler(unseen, opps, caps, cannot.map(() => new Uint8Array(52)));
  }
  // Sure / Not-sure calls (public, spec 4.2): a per-card constraint at 1 card, rejection at 2+ cards. Whatever the
  // table announces is used: no threshold is assumed, and with calls switched off every entry is null.
  const calls = opts.useCalls && view.calls ? view.calls : null;
  const callChecks = [];
  if (calls) {
    let changed = false;
    for (let j = 0; j < opps.length; j++) {
      const q = opps[j], call = calls[q];
      if (call == null) continue;
      if (sizes[q] === 1) {
        for (const c of unseen) if (C.fits(c, lo, hi, false) !== call) { cannot[q][c] = 1; changed = true; }
      } else callChecks.push({ j, sure: call });
    }
    if (changed) sampler = makeSampler(unseen, opps, caps, cannot);
    if (!(sampler.total > 0)) {
      if (opts.stats) opts.stats.badConstraints = (opts.stats.badConstraints || 0) + 1;
      sampler = makeSampler(unseen, opps, caps, cannot.map(() => new Uint8Array(52)));
    }
  }
  const REJECT_TRIES = 200;
  let triesSum = 0, triesMax = 0, capHits = 0;
  const draw = rnd => {
    for (let t = 1; t <= REJECT_TRIES; t++) {
      const d = sampler.sample(rnd);
      if (callChecks.every(k => C.goOutAlone(d[k.j], lo, hi) === k.sure)) {
        triesSum += t; if (t > triesMax) triesMax = t;
        return d;
      }
    }
    triesSum += REJECT_TRIES; triesMax = REJECT_TRIES; capHits++;
    return sampler.sample(rnd); // keep a deal that breaks a call rather than none (spec 4.2)
  };
  // Tactical rule (spec 8.5): a Sure 1-card opponent goes out on their turn, certainly (their card fits now and
  // piles only grow), and every opponent moves before my next turn, so this is my last play of the round.
  let stopAt = -1;
  if (calls && opts.tactical) {
    for (let k = 1; k < n && stopAt < 0; k++) {
      const q = (me + k) % n;
      if (sizes[q] === 1 && calls[q] === true) stopAt = q;
    }
  }
  if (stopAt >= 0 && opts.stats) opts.stats.tacFired = (opts.stats.tacFired || 0) + 1;
  if (stopAt === (me + 1) % n) {
    // They move next: nobody else plays before the round ends, so the others' points are fixed and only my shed
    // counts. The highest-value legal card is provably best: no simulation needed.
    let best = legal[0];
    for (const c of legal) if (c % 13 > best % 13) best = c;
    if (opts.stats) {
      opts.stats.tacNext = (opts.stats.tacNext || 0) + 1;
      if (opts.audit) auditTactical(view, opts, best);
      opts.stats.decisions = (opts.stats.decisions || 0) + 1;
    }
    return best;
  }
  // Someone moves in between: keep searching (my card may unlock a card for them), but only my first card matters,
  // so skip the priority orders, and every simulation stops at the Sure player's turn.
  const endgame = opts.endgame !== false && hand.length <= 3 && stopAt < 0;
  // candidates: either single moves, or priority orders whose first card is legal now
  const cands = endgame ? permutations(hand).filter(p => legal.includes(p[0])) : legal.map(c => [c]);
  const sums = new Float64Array(cands.length);
  const srnd = C.rng(opts.seed || 1);
  for (let i = 0; i < K; i++) {
    const dealt = draw(srnd);
    const seed = (opts.seed || 1) * 7919 + i;
    for (let ci = 0; ci < cands.length; ci++) {
      const hands = Array.from({ length: n }, () => []);
      hands[me] = hand.slice();
      opps.forEach((q, j) => { hands[q] = dealt[j].slice(); });
      const l = lo.slice(), h = hi.slice();
      const m = cands[ci][0];
      hands[me].splice(hands[me].indexOf(m), 1); C.grow(l, h, m);
      let winner;
      if (!hands[me].length) winner = me;
      else winner = rollout(hands, l, h, (me + 1) % n, me, endgame ? cands[ci] : null, C.rng(seed), w, pol, stopAt);
      const pts = hands.map(x => x.reduce((a, c) => a + c % 13 + 1, 0));
      sums[ci] += utility(pts, winner, me, opts.ctx);
    }
  }
  let best = 0;
  for (let ci = 1; ci < cands.length; ci++) if (sums[ci] > sums[best]) best = ci;
  if (opts.stats) {
    opts.stats.decisions = (opts.stats.decisions || 0) + 1;
    if (endgame) opts.stats.endgame = (opts.stats.endgame || 0) + 1;
    if (callChecks.length) (opts.stats.rej = opts.stats.rej || []).push({ mean: triesSum / K, max: triesMax, capHits });
    if (stopAt >= 0) {
      opts.stats.tacBetween = (opts.stats.tacBetween || 0) + 1;
      if (opts.audit) auditTactical(view, opts, cands[best][0]);
    }
  }
  return cands[best][0];
}

/** Audit (experiments only): would the search without the tactical rule have chosen differently? Time excluded. */
function auditTactical(view, opts, chosen) {
  const t0 = process.hrtime.bigint();
  const plain = mcPick(view, Object.assign({}, opts, { tactical: false, audit: false, stats: null }));
  if (plain !== chosen) opts.stats.tacDiffer = (opts.stats.tacDiffer || 0) + 1;
  opts.stats.auditMs = (opts.stats.auditMs || 0) + Number(process.hrtime.bigint() - t0) / 1e6;
}

module.exports = { mcPick, makeSampler, cannotHoldFrom, cannotHoldTruncated, utility, winProb, matchShare, POL };
