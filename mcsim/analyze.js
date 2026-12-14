// analyze.js — summarise out/<name>.*.json. node analyze.js name [name …]
'use strict';
const fs = require('fs');
const ci = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; const v = a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1); return [m, 1.96 * Math.sqrt(v / a.length)]; };
const f = ([m, c], d = 2) => `${m.toFixed(d)} ± ${c.toFixed(d)}`;
const res = {};
// one experiment's records, shard by shard (the same deal order for any two experiments with the same deals)
const load = name => fs.readdirSync(__dirname + '/out').filter(x => x.startsWith(name + '.') && /\.\d+\.json$/.test(x)).sort()
  .flatMap(x => JSON.parse(fs.readFileSync(__dirname + '/out/' + x)));
/** Per deal: the focal bot's points minus the opponents' average, over the seat rotations. */
const perDeal = data => data.map(plays => {
  const focal = plays[0].lineup[0];
  let fs_ = 0, fn = 0, os_ = 0, on = 0;
  for (const p of plays) p.lineup.forEach((b, i) => { if (b === focal) { fs_ += p.pts[i]; fn++; } else { os_ += p.pts[i]; on++; } });
  return fs_ / fn - os_ / on;
});
// node analyze.js --pair a b: per-deal change from experiment a to b on the same deals; negative means b is better.
if (process.argv[2] === '--pair') {
  const [a, b] = [load(process.argv[3]), load(process.argv[4])];
  if (a.length !== b.length) throw new Error('different deal counts');
  const [da, db] = [perDeal(a), perDeal(b)];
  const d = da.map((x, i) => db[i] - x);
  const same = d.filter(x => x === 0).length;
  console.log(`pair ${process.argv[3]} → ${process.argv[4]}: ${d.length} deals, change ${f(ci(d))} points per round (negative = better); deals with the same result ${same}`);
  process.exit(0);
}
for (const name of process.argv.slice(2)) {
  const data = load(name);
  if (!data.length) { console.log(name, 'no data'); continue; }
  if (Array.isArray(data[0])) { // rounds: data = deals, each = plays
    const n = data[0][0].lineup.length, focal = data[0][0].lineup[0];
    const diffs = [], fp = [], op = [], fw = [], times = [], rej = [], tac = {};
    for (const plays of data) {
      let fs_ = 0, os_ = 0, fn = 0, on = 0, w = 0;
      for (const p of plays) {
        p.lineup.forEach((b, i) => { if (b === focal) { fs_ += p.pts[i]; fn++; if (p.winner === i) w++; } else { os_ += p.pts[i]; on++; } });
        if (p.times) times.push(...p.times);
        if (p.stats) {
          if (p.stats.rej) rej.push(...p.stats.rej);
          for (const k of ['decisions', 'tacFired', 'tacNext', 'tacBetween', 'tacDiffer', 'badConstraints']) tac[k] = (tac[k] || 0) + (p.stats[k] || 0);
        }
      }
      fp.push(fs_ / fn); op.push(os_ / on); diffs.push(fs_ / fn - os_ / on); fw.push(w / fn);
    }
    const t = times.sort((a, b) => a - b);
    const r = { name, focal, players: n, deals: data.length, focalPts: ci(fp), oppPts: ci(op), diff: ci(diffs), winRate: ci(fw),
      ms: t.length ? { mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], max: t[t.length - 1] } : null };
    res[name] = r;
    console.log(`${name.padEnd(14)} ${n}p ${String(data.length).padStart(5)} deals | ${focal} pts ${f(r.focalPts)} vs opp ${f(r.oppPts)} | diff ${f(r.diff)} | win ${(100 * r.winRate[0]).toFixed(1)}% ± ${(100 * r.winRate[1]).toFixed(1)} (fair ${(100 / n).toFixed(1)}%)` + (r.ms ? ` | ms mean ${r.ms.mean.toFixed(1)} p95 ${r.ms.p95.toFixed(1)} max ${r.ms.max.toFixed(0)}` : ''));
    if (rej.length) {
      const means = rej.map(x => x.mean).sort((a, b) => a - b);
      r.rej = { decisions: rej.length, meanTries: means.reduce((a, b) => a + b, 0) / rej.length, p95MeanTries: means[Math.floor(rej.length * 0.95)],
        maxTries: Math.max(...rej.map(x => x.max)), decisionsHittingCap: rej.filter(x => x.capHits > 0).length, capHits: rej.reduce((a, x) => a + x.capHits, 0) };
      console.log(`${''.padEnd(14)} rejection: ${r.rej.decisions} decisions with a 2+ card call; tries per deal mean ${r.rej.meanTries.toFixed(2)} (p95 of decision means ${r.rej.p95MeanTries.toFixed(1)}), max ${r.rej.maxTries}; 200-try cap hit in ${r.rej.decisionsHittingCap} decisions (${r.rej.capHits} deals)`);
    }
    r.counts = tac;
    if (tac.tacFired) console.log(`${''.padEnd(14)} tactical rule: fired in ${tac.tacFired} of ${tac.decisions} decisions (Sure player next ${tac.tacNext || 0}, someone in between ${tac.tacBetween || 0}); chose differently from the plain search ${tac.tacDiffer || 0}`);
    if (tac.badConstraints) console.log(`${''.padEnd(14)} inconsistent constraints: ${tac.badConstraints}`);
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
