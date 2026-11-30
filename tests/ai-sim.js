// Simulated tournaments between AI levels, using the AI block from index.html itself.
// Run: node tests/ai-sim.js [rounds per player count, default 4000]
//      node tests/ai-sim.js --tune [tries]   (search Hard's weights on one set of deals, report on another)
// Exit code 1 if Hard doesn't clearly beat Normal, or Normal doesn't clearly beat Easy, or any AI move breaks a rule.
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const block = html.slice(html.indexOf('/* ---- AI (Phase A.7)'), html.indexOf('/* ---- end AI ---- */'));
if (!block.includes('const AI=')) throw new Error('AI block not found in index.html');
const { AI, AIL } = new Function(block + ';return{AI,AIL}')();

// seeded random numbers, so every run with the same seed plays the same deals
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const DECK = []; for (const s of 'SHCD') for (let r = 1; r <= 13; r++) DECK.push(r + s);
let ruleErrors = 0;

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
      const view = { me: turn, rows, first, counts: hands.map(x => x.length), decl, hist: hist.slice(-8) };
      const c = AI.pick(levels[turn], h, view, rnd, W);
      if (!legal.includes(c)) { ruleErrors++; return null; }
      h.splice(h.indexOf(c), 1); rows = AI.grow(rows, c); first = false; hist.push({ i: turn, c });
      if (!h.length) return { winner: turn, pts: hands.map(x => x.reduce((a, c) => a + parseInt(c, 10), 0)) };
      hands.forEach((x, i) => { if (x.length >= 1 && x.length <= 2) decl[i] = { s: AI.sure(x, rows) ? 'sure' : 'unsure', n: x.length }; });
    } else hist.push({ i: turn, c: 'pass' });
    turn = (turn + 1) % n;
  }
  ruleErrors++; return null; // a round that never ends is a bug
}

// Tables of n players drawn from `pool` levels, rotated so every level sits in every seat equally often.
// Score per player-round: win index (n if it won, else 0; 1.0 = fair share) and points relative to the table average.
function tourney(pool, ns, rounds, seed, W) {
  const st = {}; for (const l of pool) st[l] = { pr: 0, win: 0, w2: 0, rel: 0, r2: 0 };
  const rnd = rng(seed);
  for (const n of ns) for (let k = 0; k < rounds; k++) {
    const levels = Array.from({ length: n }, (_, j) => pool[(j + k) % pool.length]);
    const res = round(levels, rnd, W); if (!res) continue;
    const avg = res.pts.reduce((a, b) => a + b, 0) / n;
    levels.forEach((l, i) => { const w = i === res.winner ? n : 0, rel = res.pts[i] - avg, s = st[l]; s.pr++; s.win += w; s.w2 += w * w; s.rel += rel; s.r2 += rel * rel; });
  }
  const out = {}; for (const l of pool) { const s = st[l], m = s.win / s.pr, sd = Math.sqrt(s.w2 / s.pr - m * m), mr = s.rel / s.pr, sr = Math.sqrt(s.r2 / s.pr - mr * mr);
    out[l] = { n: s.pr, win: m, winCI: 1.96 * sd / Math.sqrt(s.pr), pts: mr, ptsCI: 1.96 * sr / Math.sqrt(s.pr) }; }
  return out;
}
const f = (m, ci, d = 3) => `${m.toFixed(d)} ± ${ci.toFixed(d)}`;
function show(title, r) {
  console.log('\n' + title);
  console.log('  level    player-rounds   win index (1 = fair share)   points vs table average (lower is better)');
  for (const [l, v] of Object.entries(r)) console.log(`  ${l.padEnd(8)} ${String(v.n).padStart(13)}   ${f(v.win, v.winCI).padStart(26)}   ${f(v.pts, v.ptsCI, 2).padStart(16)}`);
}
const beats = (r, a, b) => r[a].win - r[a].winCI > r[b].win + r[b].winCI; // a's 95% range is wholly above b's

const NS = [3, 4, 5, 6, 7, 8];
if (process.argv[2] === '--tune') {
  // random search around the current weights on deals from seed 1; the best is then checked on seed 2
  const tries = +process.argv[3] || 60, base = AI.HW, rnd = rng(99);
  const score = (W, seed, rounds) => { const r = tourney(['hard', 'normal'], NS, rounds, seed, W); return r.hard.win - r.normal.win; };
  let best = base, bs = score(base, 1, 1500); console.log('start', bs.toFixed(3));
  for (let t = 0; t < tries; t++) {
    const W = {}; for (const [k, v] of Object.entries(best)) W[k] = k === 'noise' ? v : Math.max(0, v * (0.6 + 0.8 * rnd()) + (rnd() < 0.15 ? rnd() - 0.5 : 0));
    const s = score(W, 1, 1500); if (s > bs) { bs = s; best = W; console.log(`try ${t}: ${s.toFixed(3)}`, JSON.stringify(Object.fromEntries(Object.entries(W).map(([k, v]) => [k, +v.toFixed(2)])))); }
  }
  console.log('\nbest on tuning deals:', bs.toFixed(3), '\nsame weights on fresh deals:', score(best, 2, 3000).toFixed(3), ' (base weights on fresh deals:', score(base, 2, 3000).toFixed(3) + ')');
  console.log('HW=' + JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, v]) => [k, +v.toFixed(2)]))));
  process.exit(0);
}

const N = +process.argv[2] || 4000, t0 = Date.now();
const all = tourney(['easy', 'normal', 'hard'], NS, N, 7);
show(`All three levels at the same tables, 3–8 players, ${N} rounds per table size`, all);
const hn = tourney(['hard', 'normal'], NS, N, 8);
show('Hard vs Normal only', hn);
const ne = tourney(['normal', 'easy'], NS, N, 9);
show('Normal vs Easy only', ne);
for (const n of NS) { const r = tourney(['hard', 'normal'], [n], Math.round(N / 2), 100 + n); console.log(`  ${n} players, Hard vs Normal: win index ${r.hard.win.toFixed(2)} vs ${r.normal.win.toFixed(2)}`); }
const checks = [[ruleErrors === 0, `every AI move was legal (${ruleErrors} errors)`], [beats(hn, 'hard', 'normal'), 'Hard beats Normal'], [beats(ne, 'normal', 'easy'), 'Normal beats Easy'],
  [beats(all, 'hard', 'normal') && beats(all, 'normal', 'easy'), 'mixed tables: Hard > Normal > Easy']];
console.log(''); for (const [ok, m] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + m);
console.log(`(${Math.round((Date.now() - t0) / 1000)} s)`);
process.exit(checks.every(c => c[0]) ? 0 : 1);
