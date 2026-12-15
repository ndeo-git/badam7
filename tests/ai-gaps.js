// How far apart the public levels are (A.20): Easy, Normal and the public Hard (the internal 'expert' style, which
// plays as the internal 'hard' at 6+ players). Uses the page's own AI (js/games/badam7/ai.js) and ai-sim.js's round rules.
// Run: node tests/ai-gaps.js [rounds per table size, default 2000] [jobs, default 8]
//   Three views per table size (3, 4, 5 players), each with every level in every seat equally often:
//   all three at one table; Normal vs Easy only; Hard vs Normal only.
//   Points = points left in hand per round (lower is better). Gap = the lower level's points minus the higher level's.
// LEVELS=easy,normal,hard compares the internal levels instead (the old Hard). Expert is slow here (200 deals a decision,
// no clock), so the rounds are split across jobs (child processes) and summed.
const { fork } = require('child_process');
const { pickCard } = require('../js/games/badam7/ai.js');
const { fitsPiles, growPiles, canGoOutAlone } = require('../js/games/badam7/rules.js');

const [EASY, NORMAL, HARD] = (process.env.LEVELS || 'easy,normal,expert').split(',');
const NS = [3, 4, 5];
const VIEWS = { all: [EASY, NORMAL, HARD], ne: [NORMAL, EASY], hn: [HARD, NORMAL] };
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const DECK = []; for (const s of 'SHCD') for (let r = 1; r <= 13; r++) DECK.push(r + s);

// One round under the house rules, as in ai-sim.js. Returns points left per seat and the winner, or null on an illegal move.
function round(levels, rnd) {
  const n = levels.length, d = DECK.slice();
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  const hands = levels.map(() => []); d.forEach((c, i) => hands[i % n].push(c));
  let rows = { S: null, H: null, C: null, D: null }, first = true, turn = hands.findIndex(h => h.includes('7H'));
  const decl = {}, hist = [];
  for (let steps = 0; steps < 2000; steps++) {
    const h = hands[turn], legal = h.filter(c => fitsPiles(c, rows, first));
    if (legal.length) {
      const view = { me: turn, piles: rows, isFirstMove: first, cardsLeft: hands.map(x => x.length), calls: decl, history: hist.slice(-8) };
      const c = pickCard(levels[turn], h, view, rnd);
      if (!legal.includes(c)) return null;
      h.splice(h.indexOf(c), 1); rows = growPiles(rows, c); first = false; hist.push({ seat: turn, card: c });
      if (!h.length) return { winner: turn, pts: hands.map(x => x.reduce((a, c) => a + parseInt(c, 10), 0)) };
      hands.forEach((x, i) => { if (x.length >= 1 && x.length <= 2) decl[i] = { call: canGoOutAlone(x, rows) ? 'sure' : 'unsure', cardsLeft: x.length }; });
    } else hist.push({ seat: turn, card: 'pass' });
    turn = (turn + 1) % n;
  }
  return null;
}

// One job's share: rounds k = job, job + jobs, … of each view and table size, so the jobs together play every k once.
function work(rounds, job, jobs) {
  const sums = {}; let errors = 0;
  for (const [view, pool] of Object.entries(VIEWS)) for (const n of NS) {
    const key = view + n, st = sums[key] = {}; for (const l of pool) st[l] = { pr: 0, p: 0, p2: 0, win: 0 };
    for (let k = job; k < rounds; k += jobs) {
      const levels = Array.from({ length: n }, (_, j) => pool[(j + k) % pool.length]);
      const res = round(levels, rng(1000003 * n + 7919 * k + (view === 'all' ? 1 : view === 'ne' ? 2 : 3)));
      if (!res) { errors++; continue; }
      levels.forEach((l, i) => { const s = st[l]; s.pr++; s.p += res.pts[i]; s.p2 += res.pts[i] ** 2; if (i === res.winner) s.win++; });
    }
  }
  return { sums, errors };
}

if (process.argv[2] === '--job') {
  process.send(work(+process.argv[3], +process.argv[4], +process.argv[5]));
} else {
  const rounds = +process.argv[2] || 2000, jobs = +process.argv[3] || 8, t0 = Date.now();
  const results = []; let done = 0;
  for (let j = 0; j < jobs; j++) {
    const child = fork(__filename, ['--job', rounds, j, jobs]);
    child.on('message', m => { results.push(m); if (++done === jobs) report(rounds); });
  }
  function report() {
    const total = {}; let errors = 0;
    for (const r of results) { errors += r.errors; for (const [key, st] of Object.entries(r.sums)) { total[key] = total[key] || {}; for (const [l, s] of Object.entries(st)) { const t = total[key][l] = total[key][l] || { pr: 0, p: 0, p2: 0, win: 0 }; t.pr += s.pr; t.p += s.p; t.p2 += s.p2; t.win += s.win; } } }
    const stat = s => { const m = s.p / s.pr, sd = Math.sqrt(s.p2 / s.pr - m * m); return { m, ci: 1.96 * sd / Math.sqrt(s.pr), win: s.win / s.pr }; };
    const name = l => ({ [EASY]: 'Easy', [NORMAL]: 'Normal', [HARD]: 'Hard' })[l] + (l === 'expert' ? ' (expert)' : '');
    console.log(`Points left per round (lower is better) and share of rounds won; ${rounds} rounds per view and table size; levels ${EASY}, ${NORMAL}, ${HARD}`);
    for (const [view, title] of [['all', 'All three at one table'], ['ne', 'Normal vs Easy only'], ['hn', 'Hard vs Normal only']]) {
      console.log('\n' + title);
      for (const n of NS) {
        const st = total[view + n], parts = VIEWS[view].map(l => { const s = stat(st[l]); return `${name(l)} ${s.m.toFixed(2)} ± ${s.ci.toFixed(2)} (${(100 * s.win).toFixed(1)}% won)`; });
        const gap = (lo, hi) => { const a = stat(st[lo]), b = stat(st[hi]); return `${(a.m - b.m).toFixed(2)} ± ${Math.hypot(a.ci, b.ci).toFixed(2)}`; };
        const gaps = view === 'all' ? `gaps: Easy−Normal ${gap(EASY, NORMAL)}, Normal−Hard ${gap(NORMAL, HARD)}` : view === 'ne' ? `gap ${gap(EASY, NORMAL)}` : `gap ${gap(NORMAL, HARD)}`;
        console.log(`  ${n} players: ${parts.join(' · ')}   ${gaps}`);
      }
    }
    console.log(`\nillegal moves or endless rounds: ${errors}   (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    process.exitCode = errors ? 1 : 0;
  }
}
