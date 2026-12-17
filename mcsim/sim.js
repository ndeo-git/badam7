// sim.js — plays rounds and matches with any mix of bots: the repo's live AI levels (easy/normal/hard, A.19),
// the spec heuristic ('spec'), and the Monte Carlo AI ('mc', 'mc8' = only the last 8 moves visible).
'use strict';
const C = require('./core.js');
const MC = require('./mc.js');
const REPO = process.env.REPO || require('path').join(__dirname, '..');
const { pickCard } = require(REPO + '/js/games/badam7/ai.js');

const SUITS = C.SUITS;
function pilesObj(lo, hi) {
  const o = {};
  for (let s = 0; s < 4; s++) o[SUITS[s]] = lo[s] ? [lo[s], hi[s]] : null;
  return o;
}

/**
 * One round. lineup[i] = bot name at seat i. deck = shuffled int cards. ctx = match context for MC utility (or null).
 * callAt = the table's call threshold: calls at that many cards or fewer (default 2, today's game; 0 = no calls).
 * Returns {pts, winner, times (MC decision times, ms), stats}.
 */
function playRound(lineup, deck, seed, mcOpts, ctxFor, callAt) {
  if (callAt === undefined) callAt = 2;
  const n = lineup.length;
  const hands = lineup.map(() => []);
  deck.forEach((c, i) => hands[i % n].push(c));
  const lo = [0, 0, 0, 0], hi = [0, 0, 0, 0];
  let first = true, turn = hands.findIndex(h => h.includes(C.OPEN));
  const hist = [], decl = {}, rnd = C.rng(seed), times = [], stats = {};
  let decision = 0;
  for (let steps = 0; steps < 3000; steps++) {
    const h = hands[turn], legal = C.legalOf(h, lo, hi, first, []);
    if (legal.length) {
      const bot = lineup[turn];
      let c;
      if (legal.length === 1) c = legal[0];
      else if (bot === 'spec') {
        const own = new Uint8Array(52); for (const x of h) own[x] = 1;
        c = C.policyPick(legal, h, own, lo, hi, hands.map(x => x.length), turn, Infinity, 0, rnd, C.W);
      } else if (bot.startsWith('mc')) {
        const t0 = process.hrtime.bigint();
        const full = !bot.startsWith('mc8');
        const opts = Object.assign({}, mcOpts[bot] || {}, { seed: seed * 1000 + (decision++), stats });
        if (ctxFor) opts.ctx = Object.assign({}, opts.ctx || {}, ctxFor(turn)); // a match's totals join the bot's own goal
        const auditBefore = stats.auditMs || 0;
        // a call counts only while its card count is the player's current count (as the port reads AiView.calls)
        const calls = hands.map((x, i) => (decl[i] && decl[i].cardsLeft === x.length ? decl[i].call === 'sure' : null));
        c = MC.mcPick({ me: turn, hand: h, lo, hi, first, sizes: hands.map(x => x.length), history: full ? hist : hist.slice(-8), historyIsFull: full, calls }, opts);
        times.push(Number(process.hrtime.bigint() - t0) / 1e6 - ((stats.auditMs || 0) - auditBefore));
      } else {
        const view = { me: turn, piles: pilesObj(lo, hi), isFirstMove: first, cardsLeft: hands.map(x => x.length), calls: decl,
          history: hist.slice(-8).map(e => ({ seat: e.seat, card: e.card < 0 ? 'pass' : C.toCode(e.card) })) };
        const code = pickCard(bot, h.map(C.toCode), view, rnd);
        c = C.fromCode(code);
      }
      if (!legal.includes(c)) throw new Error(`illegal move by ${lineup[turn]}: ${C.toCode(c)}`);
      h.splice(h.indexOf(c), 1); C.grow(lo, hi, c); first = false; hist.push({ seat: turn, card: c });
      if (!h.length) return { winner: turn, pts: hands.map(x => x.reduce((a, y) => a + y % 13 + 1, 0)), times, stats };
      hands.forEach((x, i) => { if (x.length >= 1 && x.length <= callAt) decl[i] = { call: C.goOutAlone(x, lo, hi) ? 'sure' : 'unsure', cardsLeft: x.length }; });
    } else hist.push({ seat: turn, card: -1 });
    turn = (turn + 1) % n;
  }
  throw new Error('round did not end');
}

/** The live Hard AI as a rollout policy: sees only its own hand, piles and hand sizes (no history or calls inside rollouts). */
function hardRollout(hand, lo, hi, sizes, me, rnd) {
  const view = { me, piles: pilesObj(lo, hi), isFirstMove: false, cardsLeft: sizes.slice(), calls: {}, history: [] };
  return C.fromCode(pickCard('hard', hand.map(C.toCode), view, rnd));
}

function shuffled(seed) {
  const d = Array.from({ length: 52 }, (_, i) => i), r = C.rng(seed);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}

/**
 * Duplicate rounds: each deal is played n times with the lineup rotated one seat each time.
 * Returns per-deal records: for each rotation, the bot at each seat, points and winner.
 */
function duplicateRounds(lineup, deals, seedBase, mcOpts, callAt) {
  const n = lineup.length, out = [];
  for (let d = 0; d < deals; d++) {
    const deck = shuffled(seedBase + d), plays = [];
    for (let k = 0; k < n; k++) {
      const lu = lineup.map((_, i) => lineup[(i + k) % n]);
      const res = playRound(lu, deck, (seedBase + d) * 31 + k, mcOpts, null, callAt);
      plays.push({ lineup: lu, pts: res.pts, winner: res.winner, times: res.times, stats: res.stats });
    }
    out.push(plays);
  }
  return out;
}

/** A points-limit match under the live rules (limit reached = end; tie-breaks: rounds won, last round points, then sudden death). */
function playMatch(lineup, limit, seed, mcOpts, matchAware) {
  const n = lineup.length, scores = Array(n).fill(0), won = Array(n).fill(0);
  let last = Array(n).fill(0), times = [], round = 0;
  for (; round < 200; round++) {
    // matchAware true: the win-probability goal ('limit'); 'scores': only hand each bot the totals (its own goal stays)
    const ctxFor = matchAware === 'scores' ? () => ({ scores: scores.slice(), roundsWon: won.slice(), limit })
      : matchAware ? (me => ({ mode: 'limit', limit, scores: scores.slice(), roundsWon: won.slice() })) : null;
    const res = playRound(lineup, shuffled(seed * 1009 + round), seed * 977 + round, mcOpts, ctxFor);
    res.pts.forEach((p, i) => { scores[i] += p; });
    won[res.winner]++; last = res.pts; times = times.concat(res.times);
    if (scores.some(s => s >= limit)) break;
  }
  // winner share (sudden death treated as an equal split)
  const share = lineup.map((_, i) => MC.matchShare(scores, won, last, i));
  return { share, scores, rounds: round + 1, times };
}

module.exports = { playRound, duplicateRounds, playMatch, shuffled, hardRollout };
