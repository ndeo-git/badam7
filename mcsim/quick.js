const S = require('./sim.js');
const t0 = Date.now();
const r = S.duplicateRounds(['mc','hard','hard','hard'], 2, 100, { mc: { K: +process.argv[2] || 50 } });
const times = r.flat().flatMap(p => p.times);
console.log('plays', r.flat().length, 'mc decisions', times.length, 'avg ms', (times.reduce((a,b)=>a+b,0)/times.length).toFixed(1), 'max', Math.max(...times).toFixed(1), 'total s', (Date.now()-t0)/1000);
for (const p of r.flat()) console.log(p.lineup.join(','), p.pts.join(' '), 'w', p.winner);
