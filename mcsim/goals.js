// goals.js — which round goal should Expert play for? (2026-12-16, Nikhil's 4♥/J♣ position)
// A focal Monte Carlo bot with one goal against the current Expert (mc8, the port settings) or the live Hard, in
// matches to a points limit. Each set is one sequence of deals; its n matches rotate the seats, so every seat plays
// every hand, and every goal plays the same sets: results are compared set by set.
// node goals.js <players> <opp: hard|expert> <goal: pts|own|own15|rival> <sets> <shard> <shards> [limit = 100]
// node goals.js --report <players> <opp> <sets> <shards> [limit]   — the comparison table against the current goal
'use strict';
const fs = require('fs');
const OUT = `${__dirname}/out`;
const PORT = { K: 200, useCalls: true, tactical: true }; // the A.20 port's settings; ctx.mode is the goal

if (process.argv[2] === '--report') report(+process.argv[3], process.argv[4], +process.argv[5], +process.argv[6], +process.argv[7] || 100);
else play(+process.argv[2], process.argv[3], process.argv[4], +process.argv[5], +process.argv[6], +process.argv[7], +process.argv[8] || 100);

function file(n, opp, goal, limit, shard) { return `${OUT}/goal_${n}_${opp}_${goal}_${limit}.${shard}.json`; }

function play(n, opp, goal, sets, shard, shards, limit) {
  const S = require('./sim.js');
  const mcOpts = { mc8x: Object.assign({}, PORT, { ctx: { mode: goal } }), mc8e: Object.assign({}, PORT, { ctx: { mode: 'pts' } }) };
  const base = ['mc8x'].concat(Array(n - 1).fill(opp === 'expert' ? 'mc8e' : 'hard'));
  const out = [];
  for (let job = shard; job < sets * n; job += shards) {
    const set = Math.floor(job / n), rot = job % n;
    const lineup = base.map((_, i) => base[(i + rot) % n]);
    const r = S.playMatch(lineup, limit, 900000 + set, mcOpts, 'scores');
    const me = lineup.indexOf('mc8x');
    const others = r.scores.reduce((a, x, i) => a + (i === me ? 0 : x), 0) / (n - 1);
    out.push({ set, rot, share: r.share[me], gap: (r.scores[me] - others) / r.rounds, rounds: r.rounds });
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file(n, opp, goal, limit, shard), JSON.stringify(out));
}

function load(n, opp, goal, limit, shards) {
  let all = [];
  for (let s = 0; s < shards; s++) { const f = file(n, opp, goal, limit, s); if (fs.existsSync(f)) all = all.concat(JSON.parse(fs.readFileSync(f))); }
  const bySet = {};
  for (const m of all) (bySet[m.set] = bySet[m.set] || []).push(m);
  return bySet;
}

function report(n, opp, sets, shards, limit) {
  const ci = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; const v = a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); return [m, 1.96 * Math.sqrt(v / a.length)]; };
  const f = ([m, c], d = 2) => `${m >= 0 ? '+' : ''}${m.toFixed(d)} ± ${c.toFixed(d)}`;
  const base = load(n, opp, 'pts', limit, shards);
  const setMean = (ms, k) => ms.reduce((a, m) => a + m[k], 0) / ms.length;
  console.log(`${n} players vs ${opp}, matches to ${limit} (match wins; points per round minus the others' average; differences per set against the current goal)`);
  for (const goal of ['pts', 'own', 'own15', 'rival']) {
    const g = load(n, opp, goal, limit, shards);
    const ids = Object.keys(g).filter(id => base[id] && g[id].length === n && base[id].length === n);
    if (!ids.length) continue;
    const share = ids.map(id => setMean(g[id], 'share')), gap = ids.map(id => setMean(g[id], 'gap'));
    const dShare = ids.map(id => setMean(g[id], 'share') - setMean(base[id], 'share'));
    const dGap = ids.map(id => setMean(g[id], 'gap') - setMean(base[id], 'gap'));
    console.log(`${goal.padEnd(6)} ${ids.length * n} matches | wins ${(100 * ci(share)[0]).toFixed(1)}% (fair ${(100 / n).toFixed(1)}%) | pts ${f(ci(gap))}` +
      (goal === 'pts' ? '' : ` | vs current: wins ${f(ci(dShare).map(x => 100 * x), 1)} pts, pts ${f(ci(dGap))}`));
  }
}
