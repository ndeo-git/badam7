// analyze.js — summarise out/<name>.*.json. node analyze.js name [name …]
'use strict';
const fs = require('fs');
const ci = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; const v = a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); return [m, 1.96 * Math.sqrt(v / a.length)]; };
const f = ([m, c], d = 2) => `${m.toFixed(d)} ± ${c.toFixed(d)}`;
const res = {};
for (const name of process.argv.slice(2)) {
  const files = fs.readdirSync(__dirname + '/out').filter(x => x.startsWith(name + '.') && x.endsWith('.json'));
  const data = files.flatMap(x => JSON.parse(fs.readFileSync(__dirname + '/out/' + x)));
  if (!data.length) { console.log(name, 'no data'); continue; }
  if (Array.isArray(data[0])) { // rounds: data = deals, each = plays
    const n = data[0][0].lineup.length, focal = data[0][0].lineup[0];
    const diffs = [], fp = [], op = [], fw = [], times = [];
    for (const plays of data) {
      let fs_ = 0, os_ = 0, fn = 0, on = 0, w = 0;
      for (const p of plays) {
        p.lineup.forEach((b, i) => { if (b === focal) { fs_ += p.pts[i]; fn++; if (p.winner === i) w++; } else { os_ += p.pts[i]; on++; } });
        if (p.times) times.push(...p.times);
      }
      fp.push(fs_ / fn); op.push(os_ / on); diffs.push(fs_ / fn - os_ / on); fw.push(w / fn);
    }
    const t = times.sort((a, b) => a - b);
    const r = { name, focal, players: n, deals: data.length, focalPts: ci(fp), oppPts: ci(op), diff: ci(diffs), winRate: ci(fw),
      ms: t.length ? { mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1] } : null };
    res[name] = r;
    console.log(`${name.padEnd(14)} ${n}p ${String(data.length).padStart(5)} deals | ${focal} pts ${f(r.focalPts)} vs opp ${f(r.oppPts)} | diff ${f(r.diff)} | win ${(100 * r.winRate[0]).toFixed(1)}% ± ${(100 * r.winRate[1]).toFixed(1)} (fair ${(100 / n).toFixed(1)}%)` + (r.ms ? ` | ms mean ${r.ms.mean.toFixed(1)} p95 ${r.ms.p95.toFixed(1)} max ${r.ms.max.toFixed(0)}` : ''));
  } else { // matches
    const n = data[0].lineup.length, focal = 'mc';
    const share = [], rounds = [], times = [];
    for (const m of data) {
      const idx = m.lineup.indexOf(focal);
      share.push(idx >= 0 ? m.share[idx] : m.share[0]);
      rounds.push(m.rounds);
      if (m.times) times.push(...m.times);
    }
    const r = { name, players: n, matches: data.length, share: ci(share), rounds: ci(rounds) };
    res[name] = r;
    console.log(`${name.padEnd(14)} ${n}p ${String(data.length).padStart(5)} matches | focal match-win share ${(100 * r.share[0]).toFixed(1)}% ± ${(100 * r.share[1]).toFixed(1)} (fair ${(100 / n).toFixed(1)}%) | rounds ${f(r.rounds, 1)}`);
  }
}
fs.writeFileSync(__dirname + '/out/summary.' + Date.now() + '.json', JSON.stringify(res, null, 1));
