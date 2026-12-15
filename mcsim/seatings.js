// seatings.js — Easy, Normal, Hard and Expert (the game's own levels, through pickCard) in matches to a points limit.
// Each set is one sequence of deals (its own seed); its 24 matches seat the four levels in every order, so every level
// plays every hand from every seat and the luck of the deal cancels out.
// node seatings.js <limit> [sets = 50] [shard shards]   — writes out/seatings<limit>.<shard>.json
// node seatings.js --report <limit> [shards]            — the table: wins, not last, not over the limit, points
'use strict';
const fs = require('fs');
const LEVELS = ['easy', 'normal', 'hard', 'expert'];
const OUT = `${__dirname}/out`;

if (process.argv[2] === '--report') report(+process.argv[3], +process.argv[4] || 1);
else play(+process.argv[2], +process.argv[3] || 50, +process.argv[4] || 0, +process.argv[5] || 1);

function play(limit, sets, shard, shards) {
  const S = require('./sim.js');
  const perms = [];
  const rec = (a, rest) => (rest.length ? rest.forEach((x, i) => rec(a.concat([x]), rest.filter((_, j) => j !== i))) : perms.push(a));
  rec([], LEVELS);
  const out = [];
  for (let job = shard; job < sets * 24; job += shards) {
    const set = Math.floor(job / 24), lineup = perms[job % 24];
    const r = S.playMatch(lineup, limit, 500000 + set, {}, false); // same seed: every round dealt the same in the set
    out.push({ set, lineup, rounds: r.rounds, share: r.share, scores: r.scores });
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/seatings${limit}.${shard}.json`, JSON.stringify(out));
}

function report(limit, shards) {
  let ms = [];
  for (let s = 0; s < shards; s++) ms = ms.concat(JSON.parse(fs.readFileSync(`${OUT}/seatings${limit}.${s}.json`)));
  const st = {};
  LEVELS.forEach(l => (st[l] = { won: 0, shared: 0, last: 0, over: 0, pts: 0 }));
  let rounds = 0;
  for (const m of ms) {
    rounds += m.rounds;
    const top = Math.max(...m.scores);
    m.lineup.forEach((l, i) => {
      if (m.share[i] === 1) st[l].won++; else if (m.share[i] > 0) st[l].shared += m.share[i];
      if (m.scores[i] === top) st[l].last++;
      if (m.scores[i] >= limit) st[l].over++;
      st[l].pts += m.scores[i];
    });
  }
  const n = ms.length;
  console.log(`${n} matches to ${limit}, ${(rounds / n).toFixed(1)} rounds each`);
  for (const l of LEVELS) {
    const x = st[l];
    console.log(`${l.padEnd(7)} won ${x.won}${x.shared ? ` (+${x.shared.toFixed(1)} shared)` : ''} | not last ${n - x.last} | not over ${limit} ${n - x.over} | points per match ${(x.pts / n).toFixed(1)}, per round ${(x.pts / rounds).toFixed(2)}`);
  }
}
