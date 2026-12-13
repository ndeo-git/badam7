// Simulated tournaments between AI levels, using the page's own Badam 7 AI (js/games/badam7/ai.js).
// Run: node tests/ai-sim.js [rounds per player count, default 4000]
//      node tests/ai-sim.js --estimate [matches]   (rounds until someone reaches a points limit, for index.html)
//      node tests/ai-sim.js --calibrate [rounds]   (Normal's slip rate: where Normal sits between Easy and Hard)
//      node tests/ai-sim.js --tune [tries]   (search Hard's weights on one set of deals, report on another; OBJ=pts to tune for points;
//                                              VS=hard18 tunes against A.18's Hard; LEVEL=normal tunes Normal's weights;
//                                              KEYS=a,b tunes only those; TROUNDS=3000 rounds per try, less noise)
//      node tests/ai-sim.js --before-after [rounds]   (this release's levels against A.18's, at the same tables)
// Levels ending in 18 ('hard18', 'normal18') play A.18's AI, frozen in tests/ai-a18.js (OLD=<path> plays another file).
// HIST=all gives the AI the round's whole history instead of the game's last 8 moves.
// Exit code 1 if Hard doesn't clearly beat Normal, or Normal doesn't clearly beat Easy, any AI move breaks a rule, or
// Hard fails a case in tests/ai-cases.js.
const fs = require('fs'), path = require('path');
// the page's own engine modules (ES modules, loaded with require(); Node 22.12 or newer)
const { pickCard, HARD_WEIGHTS, NORMAL_MODEL, AI_OPTIONS } = require('../js/games/badam7/ai.js');
// OLD=<path to another ai.js> makes the '18' levels play that file instead (to compare against a draft)
const A18 = require(process.env.OLD ? path.resolve(process.env.OLD) : './ai-a18.js');
const { fitsPiles, growPiles, canGoOutAlone } = require('../js/games/badam7/rules.js');
const { AI_LEVELS } = require('../js/model/settings.js');
// W (only from the tuner) replaces the weights of the level being tuned (TUNE_LEVEL); every other level keeps its own
let TUNE_LEVEL = 'hard';
const pick = (level, hand, view, rnd, W) => level.endsWith('18') ? A18.pickCard(level.slice(0, -2), hand, view, rnd) : pickCard(level, hand, view, rnd, level === TUNE_LEVEL ? W : undefined);
const AI = { pick, sure: canGoOutAlone, fits: fitsPiles, grow: growPiles, HW: HARD_WEIGHTS, NW: NORMAL_MODEL, OPT: AI_OPTIONS }, AIL = AI_LEVELS;

// seeded random numbers, so every run with the same seed plays the same deals
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const DECK = []; for (const s of 'SHCD') for (let r = 1; r <= 13; r++) DECK.push(r + s);
let ruleErrors = 0;
// HIST=all gives the AI the round's whole history (the game keeps only the last 8 moves), to see what a longer log would be worth
const HIST_ALL = process.env.HIST === 'all';

// One round under the house rules. levels[i] = level of seat i. Returns points left per seat and the winner.
function round(levels, rnd, W) {
  const n = levels.length, d = DECK.slice();
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  const hands = levels.map(() => []); d.forEach((c, i) => hands[i % n].push(c));
  let rows = { S: null, H: null, C: null, D: null }, first = true, turn = hands.findIndex(h => h.includes('7H'));
  const decl = {}, hist = [];
  for (let steps = 0; steps < 2000; steps++) {
    const h = hands[turn], legal = h.filter(c => AI.fits(c, rows, first));
    if (legal.length) {
      const view = { me: turn, piles: rows, isFirstMove: first, cardsLeft: hands.map(x => x.length), calls: decl, history: HIST_ALL ? hist.slice() : hist.slice(-8) };
      const c = AI.pick(levels[turn], h, view, rnd, W);
      if (!legal.includes(c)) { ruleErrors++; return null; }
      h.splice(h.indexOf(c), 1); rows = AI.grow(rows, c); first = false; hist.push({ seat: turn, card: c });
      if (!h.length) return { winner: turn, pts: hands.map(x => x.reduce((a, c) => a + parseInt(c, 10), 0)) };
      hands.forEach((x, i) => { if (x.length >= 1 && x.length <= 2) decl[i] = { call: AI.sure(x, rows) ? 'sure' : 'unsure', cardsLeft: x.length }; });
    } else hist.push({ seat: turn, card: 'pass' });
    turn = (turn + 1) % n;
  }
  ruleErrors++; return null; // a round that never ends is a bug
}

// Tables of n players drawn from `pool` levels, rotated so every level sits in every seat equally often.
// Score per player-round: win index (n if it won, else 0; 1.0 = fair share), points left in hand (what the family scores),
// points in rounds it didn't win, and points relative to the table average.
function tourney(pool, ns, rounds, seed, W) {
  const st = {}; for (const l of pool) st[l] = { pr: 0, win: 0, w2: 0, rel: 0, r2: 0, p: 0, p2: 0, lost: 0, lp: 0, oth: 0 };
  const rnd = rng(seed);
  for (const n of ns) for (let k = 0; k < rounds; k++) {
    const levels = Array.from({ length: n }, (_, j) => pool[(j + k) % pool.length]);
    const res = round(levels, rnd, W); if (!res) continue;
    const avg = res.pts.reduce((a, b) => a + b, 0) / n;
    levels.forEach((l, i) => { const w = i === res.winner ? n : 0, rel = res.pts[i] - avg, s = st[l]; s.pr++; s.oth += (avg * n - res.pts[i]) / (n - 1); s.win += w; s.w2 += w * w; s.rel += rel; s.r2 += rel * rel; s.p += res.pts[i]; s.p2 += res.pts[i] ** 2; if (!w) { s.lost++; s.lp += res.pts[i]; } });
  }
  const out = {}; for (const l of pool) { const s = st[l], m = s.win / s.pr, sd = Math.sqrt(s.w2 / s.pr - m * m), mr = s.rel / s.pr, sr = Math.sqrt(s.r2 / s.pr - mr * mr);
    const mp = s.p / s.pr, sp = Math.sqrt(s.p2 / s.pr - mp * mp);
    out[l] = { n: s.pr, win: m, winCI: 1.96 * sd / Math.sqrt(s.pr), pts: mr, ptsCI: 1.96 * sr / Math.sqrt(s.pr), avg: mp, avgCI: 1.96 * sp / Math.sqrt(s.pr), lossAvg: s.lp / Math.max(1, s.lost), others: s.oth / s.pr }; }
  return out;
}
const f = (m, ci, d = 3) => `${m.toFixed(d)} ± ${ci.toFixed(d)}`;
function show(title, r) {
  console.log('\n' + title);
  console.log('  level    player-rounds   win index (1 = fair)   points left per round   points when not winning   vs table average   others left with');
  for (const [l, v] of Object.entries(r)) console.log(`  ${l.padEnd(8)} ${String(v.n).padStart(13)}   ${f(v.win, v.winCI).padStart(20)}   ${f(v.avg, v.avgCI, 2).padStart(21)}   ${v.lossAvg.toFixed(2).padStart(23)}   ${f(v.pts, v.ptsCI, 2).padStart(16)}   ${v.others.toFixed(2).padStart(16)}`);
}
const beats = (r, a, b) => r[a].win - r[a].winCI > r[b].win + r[b].winCI; // a's 95% range is wholly above b's

const NS = [3, 4, 5, 6, 7, 8];
if (process.argv[2] === '--tune') {
  // random search around the current weights on deals from seed 1; the best is then checked on seed 2
  TUNE_LEVEL = process.env.LEVEL || 'hard'; const VS = process.env.VS || (TUNE_LEVEL === 'hard' ? 'normal' : 'easy');
  const tries = +process.argv[3] || 60, base = TUNE_LEVEL === 'hard' ? AI.HW : AI.NW, rnd = rng(99);
  const OBJ = process.env.OBJ || 'win'; // OBJ=pts tunes for fewer points left in hand instead of more wins
  const TNS = process.env.TNS ? process.env.TNS.split(',').map(Number) : NS; // TNS=6,7,8 tunes for those table sizes only
  const score = (W, seed, rounds) => { const r = tourney([TUNE_LEVEL, VS], TNS, rounds, seed, W); return OBJ === 'pts' ? r[VS].avg - r[TUNE_LEVEL].avg : r[TUNE_LEVEL].win - r[VS].win; };
  // Hard's weights must still play Nikhil's cases (tests/ai-cases.js) the set way
  const { runCases } = require('./ai-cases.js'), passes = W => TUNE_LEVEL !== 'hard' || runCases(pickCard, W).every(r => r.ok);
  const TR = +process.env.TROUNDS || 1500; // TROUNDS: rounds per table size for each try (more: slower, less noise)
  let best = base, bs = score(base, 1, TR); console.log('start', bs.toFixed(3), passes(base) ? '' : '(the starting weights fail tests/ai-cases.js)');
  for (let t = 0; t < tries; t++) {
    // Normal's switched-off ideas (0) stay off, so it stays plainer than Hard
    // KEYS=a,b tunes only those weights
    const W = {}; for (const [k, v] of Object.entries(best)) W[k] = k === 'noise' || (process.env.KEYS && !process.env.KEYS.split(',').includes(k)) || (TUNE_LEVEL === 'normal' && !v) ? v : Math.max(0, v * (0.6 + 0.8 * rnd()) + (rnd() < 0.15 ? rnd() - 0.5 : 0));
    if (!passes(W)) continue;
    const s = score(W, 1, TR); if (s > bs) { bs = s; best = W; console.log(`try ${t}: ${s.toFixed(3)}`, JSON.stringify(Object.fromEntries(Object.entries(W).map(([k, v]) => [k, +v.toFixed(2)])))); }
  }
  console.log('\nbest on tuning deals:', bs.toFixed(3), '\nsame weights on fresh deals:', score(best, 2, 3000).toFixed(3), ' (base weights on fresh deals:', score(base, 2, 3000).toFixed(3) + ')');
  console.log('HW=' + JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, v]) => [k, +v.toFixed(2)]))));
  process.exit(0);
}

if (process.argv[2] === '--before-after') {
  // this release's levels against A.18's: each pair at the same tables (head to head), and each mix of all three
  const R = +process.argv[3] || 4000;
  show(`Hard vs A.18's Hard, 3–8 players, ${R} rounds per table size`, tourney(['hard', 'hard18'], NS, R, 21));
  show(`Normal vs A.18's Normal`, tourney(['normal', 'normal18'], NS, R, 22));
  show(`A.18's three levels at the same tables`, tourney(['easy', 'normal18', 'hard18'], NS, R, 7));
  show(`This release's three levels at the same tables (same deals)`, tourney(['easy', 'normal', 'hard'], NS, R, 7));
  // all three levels at one table, per table size (3–6, the sizes most tables use): the same deals before and after
  console.log('\nAll three levels at one table, by table size: win rate (share of rounds won), points left per round (own; lower is better), others left with (higher is better)');
  console.log('  players  level     before: win    own  others      after: win    own  others');
  for (const n of [3, 4, 5, 6]) {
    const before = tourney(['easy', 'normal18', 'hard18'], [n], R, 500 + n), after = tourney(['easy', 'normal', 'hard'], [n], R, 500 + n);
    for (const [label, b, a] of [['Easy', before.easy, after.easy], ['Normal', before.normal18, after.normal], ['Hard', before.hard18, after.hard]])
      console.log(`  ${String(n).padStart(7)}  ${label.padEnd(8)}  ${(100 * b.win / n).toFixed(1).padStart(10)}% ${b.avg.toFixed(2).padStart(6)} ${b.others.toFixed(2).padStart(7)}   ${(100 * a.win / n).toFixed(1).padStart(10)}% ${a.avg.toFixed(2).padStart(6)} ${a.others.toFixed(2).padStart(7)}`);
  }
  process.exit(0);
}
if (process.argv[2] === '--estimate') {
  // rounds until someone reaches a points limit (median over simulated matches, all Normal), for the "≈ N rounds" hint in index.html
  const M = +process.argv[3] || 3000, Ls = Array.from({ length: 20 }, (_, i) => 50 * (i + 1)), out = {};
  for (const n of NS) { const rnd = rng(300 + n), at = Ls.map(() => []);
    for (let k = 0; k < M; k++) { const tot = Array(n).fill(0); let r = 0, j = 0;
      while (j < Ls.length && r < 500) { const res = round(Array(n).fill('normal'), rnd); if (!res) continue; r++; res.pts.forEach((p, i) => tot[i] += p); const hi = Math.max(...tot); while (j < Ls.length && hi >= Ls[j]) at[j++].push(r); } }
    out[n] = at.map(a => { a.sort((x, y) => x - y); return a[a.length >> 1]; }); }
  console.log('limits ' + Ls.join(','));
  console.log('const EST=' + JSON.stringify(out) + ';');
  process.exit(0);
}
if (process.argv[2] === '--calibrate') {
  // Normal's slip rate: where do Normal's points sit between Easy (0) and Hard (1) at mixed tables? Aim for 0.5.
  const rounds = +process.argv[3] || 3000;
  console.log('  slip   overall: Easy / Normal / Hard points  position     4 players: Easy / Normal / Hard  position');
  for (const slip of [0.25, 0.275, 0.3, 0.325, 0.35]) {
    AI.OPT.slip = slip; const all = tourney(['easy', 'normal', 'hard'], NS, rounds, 11), four = tourney(['easy', 'normal', 'hard'], [4], rounds * 2, 12);
    const pos = r => (r.easy.avg - r.normal.avg) / (r.easy.avg - r.hard.avg), t = r => `${r.easy.avg.toFixed(2)} / ${r.normal.avg.toFixed(2)} / ${r.hard.avg.toFixed(2)}`;
    console.log(`  ${slip.toFixed(3)}   ${t(all).padStart(26)}   ${pos(all).toFixed(2).padStart(8)}     ${t(four).padStart(24)}   ${pos(four).toFixed(2).padStart(8)}`);
  }
  process.exit(0);
}
const N = +process.argv[2] || 4000, t0 = Date.now();
const all = tourney(['easy', 'normal', 'hard'], NS, N, 7);
show(`All three levels at the same tables, 3–8 players, ${N} rounds per table size`, all);
const hn = tourney(['hard', 'normal'], NS, N, 8);
show('Hard vs Normal only', hn);
const ne = tourney(['normal', 'easy'], NS, N, 9);
show('Normal vs Easy only', ne);
console.log('\nBy table size (points = points left in hand per round, lower is better)');
console.log('  players   Hard vs Normal: win index | points | when not winning     Normal vs Easy: win index | points');
const fewer = [];
for (const n of NS) { const r = tourney(['hard', 'normal'], [n], N, 100 + n), e = tourney(['normal', 'easy'], [n], N, 200 + n), p2 = (a, b) => `${a.toFixed(2)} vs ${b.toFixed(2)}`;
  if (r.hard.avg + r.hard.avgCI < r.normal.avg - r.normal.avgCI) fewer.push(n);
  console.log(`  ${String(n).padStart(7)}   ${p2(r.hard.win, r.normal.win).padStart(12)} | ${p2(r.hard.avg, r.normal.avg).padStart(14)} | ${p2(r.hard.lossAvg, r.normal.lossAvg).padStart(14)}     ${p2(e.normal.win, e.easy.win).padStart(12)} | ${p2(e.normal.avg, e.easy.avg)}`); }
// Nikhil's cases and the endgame example (tests/ai-cases.js)
const cases = require('./ai-cases.js').runCases(pickCard);
const checks = [[ruleErrors === 0, `every AI move was legal (${ruleErrors} errors)`], ...cases.map(r => [r.ok, `Hard: ${r.name}` + (r.ok ? '' : ` (played ${r.got.join(' ')})`)]), [beats(hn, 'hard', 'normal'), 'Hard beats Normal'], [beats(ne, 'normal', 'easy'), 'Normal beats Easy'],
  [beats(all, 'hard', 'normal') && beats(all, 'normal', 'easy'), 'mixed tables: Hard > Normal > Easy'],
  [hn.hard.avg <= hn.normal.avg, `Hard is left with no more points than Normal (${hn.hard.avg.toFixed(2)} vs ${hn.normal.avg.toFixed(2)}; clearly fewer at ${fewer.join(', ') || 'no'} players)`]];
console.log(''); for (const [ok, m] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + m);
console.log(`(${Math.round((Date.now() - t0) / 1000)} s)`);
process.exit(checks.every(c => c[0]) ? 0 : 1);
