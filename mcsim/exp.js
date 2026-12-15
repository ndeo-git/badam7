// exp.js — run one experiment shard and write its raw results as JSON.
// node exp.js <name> <shard> <shards>
'use strict';
const fs = require('fs');
const S = require('./sim.js');
const [name, shard, shards] = [process.argv[2], +process.argv[3] || 0, +process.argv[4] || 1];

// focal bot vs (n-1) opponents, duplicate deals
const EXPS = {
  spec4:   { kind: 'rounds', lineup: ['spec', 'hard', 'hard', 'hard'], deals: 2000 },
  mc4:     { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100 } } },
  mc8_4:   { kind: 'rounds', lineup: ['mc8', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc8: { K: 100 } } },
  mcpts4:  { kind: 'rounds', lineup: ['mcpts', 'hard', 'hard', 'hard'], deals: 1000, mc: { mcpts: { K: 100, ctx: { mode: 'pts' } } } },
  mcK25:   { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, mc: { mc: { K: 25 } } },
  mcK50:   { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, mc: { mc: { K: 50 } } },
  mcK200:  { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, mc: { mc: { K: 200 } } },
  mcnoeg4: { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100, endgame: false } } },
  mc3:     { kind: 'rounds', lineup: ['mc', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100 } } },
  mc5:     { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard', 'hard'], deals: 800, mc: { mc: { K: 100 } } },
  mc6:     { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard', 'hard', 'hard'], deals: 600, mc: { mc: { K: 100 } } },
  hardvsnormal4: { kind: 'rounds', lineup: ['hard', 'normal', 'normal', 'normal'], deals: 2000 },
  match100:   { kind: 'match', lineup: ['mc', 'hard', 'hard', 'hard'], matches: 600, limit: 100, aware: true, mc: { mc: { K: 100 } } },
  match100r:  { kind: 'match', lineup: ['mc', 'hard', 'hard', 'hard'], matches: 600, limit: 100, aware: false, mc: { mc: { K: 100 } } },
  match100h:  { kind: 'match', lineup: ['hard', 'hard', 'hard', 'hard'], matches: 600, limit: 100, aware: false },
};
const HP = Object.assign({}, require('./mc.js').POL, { external: S.hardRollout });
const HPS = Object.assign({}, HP, { externalSelf: true });
EXPS.mcH4 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100, pol: HP } } };
EXPS.mcHS4 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100, pol: HPS } } };
EXPS.mcHSpts4 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 1000, mc: { mc: { K: 100, pol: HPS, ctx: { mode: 'pts' } } } };
EXPS.matchHS100 = { kind: 'match', lineup: ['mc', 'hard', 'hard', 'hard'], matches: 600, limit: 100, aware: true, mc: { mc: { K: 100, pol: HPS } } };
EXPS.mcptsK200 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, mc: { mc: { K: 200, ctx: { mode: 'pts' } } } };
EXPS.mcHSpts4.deals = 400;
EXPS.matchA = { kind: 'match', lineup: ['mc', 'hard', 'hard', 'hard'], matches: 2000, limit: 100, aware: true, mc: { mc: { K: 100 } } };
EXPS.matchP = { kind: 'match', lineup: ['mc', 'hard', 'hard', 'hard'], matches: 2000, limit: 100, aware: false, mc: { mc: { K: 100, ctx: { mode: 'pts' } } } };
EXPS.pts3 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard'], deals: 500, mc: { mc: { K: 200, ctx: { mode: 'pts' } } } };
EXPS.pts5 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard', 'hard'], deals: 300, mc: { mc: { K: 200, ctx: { mode: 'pts' } } } };
EXPS.mcptsK500 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, mc: { mc: { K: 500, ctx: { mode: 'pts' } } } };
// Sure / Not-sure calls (spec 4.2) and the tactical rule (8.5). callAt = the table's call threshold (0 = no calls).
const PC = { K: 200, ctx: { mode: 'pts' }, useCalls: true };
const PCT = Object.assign({}, PC, { tactical: true, audit: true });
EXPS.calls2 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, callAt: 2, mc: { mc: PC } };
EXPS.calls0 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, callAt: 0, mc: { mc: PC } };
EXPS.calls3 = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, callAt: 3, mc: { mc: PC } };
EXPS.calls2_3p = { kind: 'rounds', lineup: ['mc', 'hard', 'hard'], deals: 500, callAt: 2, mc: { mc: PC } };
EXPS.calls2T = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, callAt: 2, mc: { mc: PCT } };
EXPS.calls3T = { kind: 'rounds', lineup: ['mc', 'hard', 'hard', 'hard'], deals: 500, callAt: 3, mc: { mc: PCT } };
EXPS.calls2T_3p = { kind: 'rounds', lineup: ['mc', 'hard', 'hard'], deals: 500, callAt: 2, mc: { mc: PCT } };
// Table sizes 5-8 (A.20: Expert plays as Hard at 6-8 unless fast enough and clearly better). Port settings, no audit.
const PT = Object.assign({}, PC, { tactical: true });
for (const n of [5, 6, 7, 8]) {
  EXPS['size' + n] = { kind: 'rounds', lineup: ['mc'].concat(Array(n - 1).fill('hard')), deals: 1000, callAt: 2, mc: { mc: PT } };
}
const e = EXPS[name];
if (!e) throw new Error('unknown experiment ' + name);
const out = [];
// the mcpts bot is the mc bot with the points-only utility: map its name for sim.js (startsWith 'mc')
if (e.kind === 'rounds') {
  for (let d = shard; d < e.deals; d += shards) out.push(S.duplicateRounds(e.lineup, 1, 50000 + d, e.mc || {}, e.callAt)[0]);
} else {
  const n = e.lineup.length;
  for (let m = shard; m < e.matches; m += shards) {
    const lu = e.lineup.map((_, i) => e.lineup[(i + m) % n]); // rotate seats across matches
    const r = S.playMatch(lu, e.limit, 70000 + m, e.mc || {}, e.aware);
    out.push({ lineup: lu, share: r.share, scores: r.scores, rounds: r.rounds, times: r.times });
  }
}
fs.mkdirSync(__dirname + '/out', { recursive: true });
fs.writeFileSync(`${__dirname}/out/${name}.${shard}.json`, JSON.stringify(out));
console.log(name, shard, 'done', out.length);
