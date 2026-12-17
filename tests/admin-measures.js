// Admin's A.23 numbers (js/admin/measures.js), offline: reach by creator and by the known circle, daily connection
// peaks and their 90-day compaction, bandwidth per round, match stats.
// Run: node tests/admin-measures.js
const M = require('../js/admin/measures.js');
let pass = 0, fail = 0;
function ok(cond, name, info) { if (cond) pass++; else { fail++; console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info)); } }

const DAY = 864e5, T = Date.UTC(2026, 11, 14, 12); // a Monday, midday UTC
const weeks = [{ s: T - 7 * DAY, e: T }, { s: T, e: T + 7 * DAY }];
const dayKey = t => new Date(t).toISOString().slice(0, 10);
const DEV = { pdev1: true, pdev2: true, pold: false }; // pold: a device once marked, then unmarked

// --- reach ---
const stats = {
  tables: {
    mine: { at: T + 1e3, v: 'A.23', h: 'pdev1' },           // (a)
    handoff: { at: T + 2e3, v: 'A.23', h: 'pdev2' },        // (a): created by a developer device, then hosted by Kaka
    withme: { at: T + 3e3, v: 'A.23', h: 'pkaka' },         // (b): Kaka's table, a developer device came by
    theirs: { at: T + 4e3, v: 'A.23', h: 'pfriend' },       // (c): a friend's table with someone Kaka played with
    stranger: { at: T + 5e3, v: 'A.23', h: 'pstranger' },   // (c), and outside the circle
    old: { at: T + 6e3, v: 'A.22' },                        // unknown host
    oldweek: { at: T - 3 * DAY, v: 'A.23', h: 'pfriend' },  // (c), the week before
    unmarked: { at: T + 7e3, v: 'A.23', h: 'pold' },        // a device no longer marked: not a developer
    junk: { at: 'x', h: 'pdev1' },                          // skipped
    badh: { at: T + 8e3, v: 'A.23', h: '<b>' },             // a creator the rules wouldn't accept: unknown
  },
  seen: {
    mine: { pdev1: T, paaji: T },
    handoff: { pdev2: T, pkaka: T },
    withme: { pkaka: T, pdev1: T },
    theirs: { pfriend: T, paaji: T + 10 },
    stranger: { pstranger: T, pother: T },
    oldweek: { pfriend: T - 3 * DAY },
    unmarked: { pold: T },
    badh: { Nikhil: T, pdev1: 'x' },                        // invalid ids and times are ignored
  },
};
const R = M.reachOfTables(stats, DEV), by = Object.fromEntries(R.map(t => [t.code, t]));
ok(!by.junk && R.length === 9, 'a table without a valid time is skipped', R.map(t => t.code));
ok(by.mine.host === 'a', 'created by a developer device: (a)', by.mine);
ok(by.handoff.host === 'a', 'created by a developer device and handed off: still (a) (the creator, not the current host)', by.handoff);
ok(by.withme.host === 'b', 'another phone created it, a developer device was there: (b)', by.withme);
ok(by.theirs.host === 'c' && by.stranger.host === 'c' && by.oldweek.host === 'c', 'no developer device ever there: (c)', [by.theirs, by.stranger]);
ok(by.old.host === 'unknown' && by.badh.host === 'unknown', 'no creator recorded (older page) or an invalid one: unknown', [by.old, by.badh]);
ok(by.unmarked.host === 'c', 'an unmarked device counts as any other phone', by.unmarked);
// the circle: developer devices + everyone who has been at a table with one (paaji, pkaka); one step only
ok(by.theirs.circle === 'known', 'a friend’s table with Aaji (who played with a developer device) is known', by.theirs);
ok(by.stranger.circle === 'outside' && by.oldweek.circle === 'outside' && by.unmarked.circle === 'outside', 'no circle phone there: outside (friends of friends are not followed)', [by.stranger, by.oldweek]);
ok(by.old.circle === 'unknown' && by.badh.circle === 'unknown', 'no phones recorded: unknown', [by.old, by.badh]);
const W = M.reachByWeek(R, weeks);
ok(W[0].a === 0 && W[0].c === 1 && W[0].shareC === 1 && W[0].shareBC === 1, 'last week: one (c) table', W[0]);
ok(W[1].a === 2 && W[1].b === 1 && W[1].c === 3 && W[1].unknown === 2, 'this week: 2 (a), 1 (b), 3 (c), 2 unknown', W[1]);
ok(Math.abs(W[1].shareBC - 4 / 6) < 1e-9 && Math.abs(W[1].shareC - 3 / 6) < 1e-9, 'shares leave the unknown tables out', W[1]);
ok(M.reachByWeek([], weeks)[0].shareC === null, 'a week without tables has no share');
const C = M.circleByWeek(R, stats, DEV, weeks);
ok(C[1].known === 4 && C[1].outside === 2 && C[1].unknown === 2, 'circle view: tables known, outside, unknown this week', C[1]);
ok(C[0].outside === 1 && C[0].phonesOutside === 1 && C[0].phonesKnown === 0, 'a phone counts in the week it was first seen (the friend, last week, outside the circle)', C[0]);
ok(C[1].phonesKnown === 4 && C[1].phonesOutside === 3, 'this week’s new phones: 4 in the circle (2 developer devices, Aaji, Kaka), 3 outside', C[1]);

// --- connections ---
const SLOT = 5 * 60 * 1000, s0 = Math.floor(T / SLOT);
const cs = { conc: { [s0]: { a: { n: 3, at: 1 }, b: { n: 4, at: 1 } }, [s0 + 1]: { a: { n: 2, at: 1 } }, [s0 - 288]: { a: { n: 9, at: 1 } }, bad: { a: { n: 50 } } }, peaks: { [dayKey(T)]: 5, '2026-01-01': 12 } };
const P = M.dailyPeaks(cs, dayKey);
ok(P[dayKey(T)] === 7, 'the day’s peak is the busiest slot summed over tables (3 + 4), or a compacted peak if higher', P);
ok(P[dayKey(T - DAY)] === 9 && P['2026-01-01'] === 12, 'other days, and compacted peaks', P);
ok(M.connectedNow({ x: { online: { pa: {}, pb: {} } }, y: { online: { pc: {} } }, z: {}, w: null }) === 3, 'connected now: phones online over live tables');
ok(M.connectionLevel(59) === '' && M.connectionLevel(60) === 'amber' && M.connectionLevel(79) === 'amber' && M.connectionLevel(80) === 'warn', 'amber at 60, warning at 80');
const old = Math.floor((T - 100 * DAY) / SLOT);
const U = M.sampleCompaction({ conc: { [old]: { a: { n: 6 } }, [old + 1]: { b: { n: 8 } }, [s0]: { a: { n: 3 } }, junk: {} }, peaks: { [dayKey(old * SLOT)]: 7 } }, T, dayKey);
ok(U['conc/' + old] === null && U['conc/' + (old + 1)] === null && !('conc/' + s0 in U) && U['conc/junk'] === null, 'samples older than 90 days (and junk keys) are deleted; recent ones kept', U);
ok(U['peaks/' + dayKey(old * SLOT)] === 8, 'and folded into the day’s peak (the higher of 8 and the 7 already kept)', U);
ok(Object.keys(M.sampleCompaction({ conc: { [s0]: { a: { n: 3 } } } }, T, dayKey)).length === 0, 'nothing to compact: no writes');

// --- bandwidth ---
const rounds = {};
const add = (i, n, dl, chat, at = T, done = true) => { rounds['r' + i] = { dealt: { at, n }, ...(done ? { done: { n, ms: 1, dl, kb: dl / 2, chat, w: 100 } } : {}) }; };
for (let i = 0; i < 10; i++) add(i, i < 5 ? 3 : 4, (i + 1) * 100, 10);
rounds.older = { dealt: { at: T - 40 * DAY, n: 3 }, done: { n: 3, ms: 1 } }; // A.22: no measurement, outside the month
rounds.unmeasured = { dealt: { at: T - DAY, n: 3 }, done: { n: 3, ms: 1 } }; // A.22 host this month: counts towards the projection only
const B = M.bandwidth({ rounds }, T + 1);
ok(B.rounds === 10 && B.median === 600 && B.p90 === 1000, 'median and 90th percentile of KB downloaded per round', B);
ok(B.bySize[3].rounds === 5 && B.bySize[3].median === 300 && B.bySize[4].median === 800, 'by table size', B.bySize);
ok(Math.abs(B.chatShare - 100 / 5500) < 1e-9 && B.writtenMedian === 300 && B.writesMedian === 100, 'chat share, KB written, writes', B);
ok(B.roundsLastMonth === 11 && Math.abs(B.monthGb - (550 * 11) / (1024 * 1024)) < 1e-12 && B.monthDollars === B.monthGb * M.DOLLARS_PER_GB, 'projection: the month’s rounds × the measured average', B);
ok(isNaN(M.bandwidth({}, T).median) && M.bandwidth({}, T).rounds === 0, 'no measured rounds yet');

// --- matches ---
const MS = M.matchSummary({ matches: {
  m1: { start: { at: 1, len: 'pts', lv: 50 }, end: { at: 2, how: 'won', rd: 3, bot: true } },
  m2: { start: { at: 1, len: 'pts', lv: 100 }, end: { at: 2, how: 'won', rd: 5, bot: false } },
  m3: { start: { at: 1, len: 'open', lv: 0 }, end: { at: 2, how: 'early', rd: 1, bot: false } },
  m4: { start: { at: 1, len: 'rounds', lv: 3 } },
  m5: { end: { at: 2, how: 'won', rd: 2, bot: true } }, // an end without a start (an older host started it) is skipped
} });
ok(MS.started === 4 && MS.won === 2 && MS.early === 1 && MS.unfinished === 1, 'started, won, ended early, without an end', MS);
ok(MS.lengths.pts === 2 && MS.lengths.pts50 === 1 && MS.lengths.open === 1 && MS.lengths.rounds === 1, 'lengths chosen, and the 50-point default', MS.lengths);
ok(MS.averageRounds === 3 && MS.aiChampions === 1 && MS.humanChampions === 1, 'rounds per ended match, champions', MS);

console.log(`admin measures: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
