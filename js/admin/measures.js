// @ts-check
/**
 * measures.js — the numbers behind admin's A.23 panels, worked out from the loaded stats: reach (tables by who
 * created them, and the known circle), connections (daily peaks from the hosts' 5-minute samples, and their 90-day
 * compaction), bandwidth per round, and match stats.
 *
 * Every function takes the data it needs and returns plain values, so tests can run them without a browser. Times
 * come in as arguments; day keys come from the caller, so they follow admin's time zone.
 *
 * Depends on: sync/usage.js (the sample slot length), sync/stats.js (the player id pattern).
 * Used by: admin/admin.js. Never put here: DOM or Firebase code.
 */

import { CONC_SLOT_MS } from '../sync/usage.js?v=A.23';
import { PLAYER_ID_PATTERN } from '../sync/stats.js?v=A.23';

/** Firebase's Spark plan allows 100 simultaneous connections; admin turns amber and then warns before that. */
export const CONNECTION_LIMIT = 100;
export const CONNECTION_AMBER = 60;
export const CONNECTION_WARNING = 80;
/** The 5-minute samples are kept this long, then folded into one peak per day. */
export const SAMPLE_KEEP_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Firebase's download price, for the monthly projection (about $1 per GB). */
export const DOLLARS_PER_GB = 1;
const KB_PER_GB = 1024 * 1024;

/** A finite number, or null. @param {*} value @returns {number|null} */
const num = value => (typeof value === 'number' && isFinite(value) ? value : null);
/** An object's entries, or none when the data holds something else. @param {*} value @returns {[string, *][]} */
const entriesOf = value => (value && typeof value === 'object' ? Object.entries(value) : []);

/** @typedef {{s: number, e: number}} TimeBucket  From s (included) to e (excluded). */
/** @param {TimeBucket} bucket @param {number} time */
const inBucket = (bucket, time) => time >= bucket.s && time < bucket.e;

// ---------------------------------------------------------------------------------------------------------------
// Reach
// ---------------------------------------------------------------------------------------------------------------

/**
 * @typedef {object} TableReach
 * @property {string} code
 * @property {number} at          When the table was created.
 * @property {'a'|'b'|'c'|'unknown'} host  a: a developer device created it; b: another phone did, with a developer
 *   device there at some point; c: another phone did and no developer device was ever there; unknown: created by a
 *   page older than A.23, which didn't record the creator.
 * @property {'known'|'outside'|'unknown'} circle  Whether any phone there is in the known circle; unknown when no
 *   phone was recorded there (older pages).
 * @property {string[]} phones     Phones recorded at the table.
 */

/**
 * The phones recorded at each table (stats/seen), valid player ids only.
 * @param {*} seen  stats/seen
 * @returns {Object<string, string[]>}
 */
function phonesByTable(seen) {
  /** @type {Object<string, string[]>} */
  const out = {};
  for (const [code, phones] of entriesOf(seen))
    out[code] = entriesOf(phones)
      .filter(([pid, at]) => PLAYER_ID_PATTERN.test(pid) && num(at) != null)
      .map(([pid]) => pid);
  return out;
}

/**
 * The known circle: the developer devices plus every phone that has been at a table with one of them. One step
 * only: friends of friends would soon take in everyone.
 * @param {Object<string, string[]>} phonesAt
 * @param {Object<string, *>} developers  admin/me: player id → true.
 * @returns {Set<string>}
 */
function knownCircle(phonesAt, developers) {
  const circle = new Set(Object.keys(developers).filter(pid => developers[pid]));
  for (const phones of Object.values(phonesAt))
    if (phones.some(pid => developers[pid])) for (const pid of phones) circle.add(pid);
  return circle;
}

/**
 * Every recorded table, classified by its creator (stats/tables/<code>.h) and by the known circle. The creator, not
 * whoever hosts now: a table a developer device creates and hands off stays in (a).
 * @param {*} stats  The whole stats node.
 * @param {Object<string, *>} developers  admin/me.
 * @returns {TableReach[]}
 */
export function reachOfTables(stats, developers) {
  const phonesAt = phonesByTable(stats && stats.seen);
  const circle = knownCircle(phonesAt, developers || {});
  /** @type {TableReach[]} */
  const out = [];
  for (const [code, entry] of entriesOf(stats && stats.tables)) {
    const at = entry && num(entry.at);
    if (at == null) continue;
    const creator = typeof entry.h === 'string' && PLAYER_ID_PATTERN.test(entry.h) ? entry.h : '';
    const phones = phonesAt[code] || [];
    /** @type {TableReach['host']} */
    let host = 'unknown';
    if (creator && developers[creator]) host = 'a';
    else if (creator) host = phones.some(pid => developers[pid]) ? 'b' : 'c';
    /** @type {TableReach['circle']} */
    const inCircle = !phones.length ? 'unknown' : phones.some(pid => circle.has(pid)) ? 'known' : 'outside';
    out.push({ code, at, host, circle: inCircle, phones });
  }
  return out;
}

/**
 * Weekly counts of (a), (b), (c) and unknown, with the growth shares: (b)+(c) and (c) alone, out of the tables
 * whose creator is known (null in a week without any).
 * @param {TableReach[]} tables
 * @param {TimeBucket[]} weeks
 */
export function reachByWeek(tables, weeks) {
  return weeks.map(week => {
    const inWeek = tables.filter(table => inBucket(week, table.at));
    const count = (/** @type {string} */ kind) => inWeek.filter(table => table.host === kind).length;
    const a = count('a');
    const b = count('b');
    const c = count('c');
    const classified = a + b + c;
    return {
      a,
      b,
      c,
      unknown: count('unknown'),
      shareBC: classified ? (b + c) / classified : null,
      shareC: classified ? c / classified : null,
    };
  });
}

/**
 * Weekly counts for the secondary view: tables known, outside or unknown, and phones first seen that week, in the
 * circle or outside it.
 * @param {TableReach[]} tables
 * @param {*} stats
 * @param {Object<string, *>} developers
 * @param {TimeBucket[]} weeks
 */
export function circleByWeek(tables, stats, developers, weeks) {
  const phonesAt = phonesByTable(stats && stats.seen);
  const circle = knownCircle(phonesAt, developers || {});
  /** @type {Object<string, number>} */
  const firstSeen = {};
  for (const [, phones] of entriesOf(stats && stats.seen))
    for (const [pid, at] of entriesOf(phones))
      if (PLAYER_ID_PATTERN.test(pid) && num(at) != null)
        firstSeen[pid] = Math.min(firstSeen[pid] || Infinity, at);
  return weeks.map(week => {
    const inWeek = tables.filter(table => inBucket(week, table.at));
    const newPhones = Object.keys(firstSeen).filter(pid => inBucket(week, firstSeen[pid]));
    return {
      known: inWeek.filter(table => table.circle === 'known').length,
      outside: inWeek.filter(table => table.circle === 'outside').length,
      unknown: inWeek.filter(table => table.circle === 'unknown').length,
      phonesKnown: newPhones.filter(pid => circle.has(pid)).length,
      phonesOutside: newPhones.filter(pid => !circle.has(pid)).length,
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------------------------------------------

/**
 * Phones at a table, from each slot's samples: slot → the sum over tables.
 * @param {*} conc  stats/conc
 * @returns {Map<number, number>}
 */
function slotTotals(conc) {
  /** @type {Map<number, number>} */
  const totals = new Map();
  for (const [slotKey, tables] of entriesOf(conc)) {
    const slot = Number(slotKey);
    if (!Number.isInteger(slot)) continue;
    let sum = 0;
    for (const [, sample] of entriesOf(tables)) sum += (sample && num(sample.n)) || 0;
    totals.set(slot, sum);
  }
  return totals;
}

/**
 * The highest number of phones at tables at once, per day: from the 5-minute samples, and from the peaks already
 * compacted (stats/peaks), whichever is higher.
 * @param {*} stats
 * @param {(time: number) => string} dayKey  The day a time falls on, in admin's time zone.
 * @returns {Object<string, number>}  Day → peak.
 */
export function dailyPeaks(stats, dayKey) {
  /** @type {Object<string, number>} */
  const peaks = {};
  for (const [day, peak] of entriesOf(stats && stats.peaks)) if (num(peak) != null) peaks[day] = peak;
  for (const [slot, total] of slotTotals(stats && stats.conc)) {
    const day = dayKey(slot * CONC_SLOT_MS);
    peaks[day] = Math.max(peaks[day] || 0, total);
  }
  return peaks;
}

/**
 * Phones online at live tables now (players and watchers), from the tables admin has loaded.
 * @param {*} tables  t
 * @returns {number}
 */
export function connectedNow(tables) {
  let sum = 0;
  for (const [, table] of entriesOf(tables)) sum += entriesOf(table && table.online).length;
  return sum;
}

/**
 * How close a number of connections is to the limit: '' (fine), 'amber' (60 and over) or 'warn' (80 and over).
 * @param {number} connections
 * @returns {''|'amber'|'warn'}
 */
export const connectionLevel = connections =>
  connections >= CONNECTION_WARNING ? 'warn' : connections >= CONNECTION_AMBER ? 'amber' : '';

/**
 * The writes that fold samples older than 90 days into one peak per day and delete them, as one multi-path update
 * under stats/ (admin only). Empty when there's nothing to fold.
 * @param {*} stats
 * @param {number} time  Now, server time.
 * @param {(time: number) => string} dayKey
 * @returns {Object<string, number|null>}  'peaks/<day>' → peak, 'conc/<slot>' → null.
 */
export function sampleCompaction(stats, time, dayKey) {
  const oldestKept = Math.floor((time - SAMPLE_KEEP_DAYS * DAY_MS) / CONC_SLOT_MS);
  const existing = (stats && stats.peaks) || {};
  /** @type {Object<string, number|null>} */
  const updates = {};
  /** @type {Object<string, number>} */
  const peaks = {};
  for (const [slot, total] of slotTotals(stats && stats.conc)) {
    if (slot >= oldestKept) continue;
    const day = dayKey(slot * CONC_SLOT_MS);
    peaks[day] = Math.max(peaks[day] || num(existing[day]) || 0, total);
    updates['conc/' + slot] = null;
  }
  for (const [day, peak] of Object.entries(peaks)) updates['peaks/' + day] = peak;
  // slot keys the rules would never accept are junk: drop them too
  for (const [slotKey] of entriesOf(stats && stats.conc))
    if (!Number.isInteger(Number(slotKey))) updates['conc/' + slotKey] = null;
  return updates;
}

// ---------------------------------------------------------------------------------------------------------------
// Bandwidth
// ---------------------------------------------------------------------------------------------------------------

/** @param {number[]} sorted @param {number} fraction @returns {number} */
const quantile = (sorted, fraction) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] : NaN;

/**
 * The measured rounds' bandwidth: median and 90th percentile of KB downloaded per round, overall and by table size;
 * chat's share; and a monthly projection from the last 30 days' rounds (measured or not) at the measured average.
 * Rounds from pages before A.23 have no measurement and only count towards the projection's round count.
 * @param {*} stats
 * @param {number} time  Now.
 */
export function bandwidth(stats, time) {
  /** @type {{n: number, dl: number, kb: number, chat: number, w: number}[]} */
  const measured = [];
  let roundsLastMonth = 0;
  for (const [, round] of entriesOf(stats && stats.rounds)) {
    const dealt = round && round.dealt;
    const done = round && round.done;
    if (dealt && num(dealt.at) != null && time - dealt.at < 30 * DAY_MS) roundsLastMonth++;
    if (!done || num(done.dl) == null) continue;
    measured.push({
      n: num(done.n) || 0,
      dl: done.dl,
      kb: num(done.kb) || 0,
      chat: num(done.chat) || 0,
      w: num(done.w) || 0,
    });
  }
  const summary = (/** @type {typeof measured} */ rounds) => {
    const downloads = rounds.map(round => round.dl).sort((a, b) => a - b);
    return { rounds: rounds.length, median: quantile(downloads, 0.5), p90: quantile(downloads, 0.9) };
  };
  /** @type {Object<number, ReturnType<typeof summary>>} */
  const bySize = {};
  for (const size of [...new Set(measured.map(round => round.n))].sort((a, b) => a - b))
    bySize[size] = summary(measured.filter(round => round.n === size));
  const totalDownloaded = measured.reduce((sum, round) => sum + round.dl, 0);
  const totalChat = measured.reduce((sum, round) => sum + round.chat, 0);
  const averageKb = measured.length ? totalDownloaded / measured.length : NaN;
  const monthGb = (averageKb * roundsLastMonth) / KB_PER_GB;
  return {
    ...summary(measured),
    bySize,
    writtenMedian: quantile(
      measured.map(round => round.kb).sort((a, b) => a - b),
      0.5
    ),
    writesMedian: quantile(
      measured.map(round => round.w).sort((a, b) => a - b),
      0.5
    ),
    chatShare: totalDownloaded ? totalChat / totalDownloaded : NaN,
    roundsLastMonth,
    monthGb,
    monthDollars: monthGb * DOLLARS_PER_GB,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------------------------------------------

/**
 * Match stats: started, won, ended early, without an end (still running, abandoned or reset), the lengths chosen
 * (with how many keep the 50-point default), rounds per ended match and champions human or AI.
 * @param {*} stats
 */
export function matchSummary(stats) {
  let started = 0;
  let won = 0;
  let early = 0;
  let aiChampions = 0;
  /** @type {number[]} */
  const rounds = [];
  const lengths = { open: 0, rounds: 0, pts: 0, pts50: 0 };
  for (const [, match] of entriesOf(stats && stats.matches)) {
    const start = match && match.start;
    const end = match && match.end;
    if (!start || num(start.at) == null) continue;
    started++;
    if (start.len === 'open' || start.len === 'rounds' || start.len === 'pts') lengths[start.len]++;
    if (start.len === 'pts' && start.lv === 50) lengths.pts50++;
    if (!end || num(end.at) == null) continue;
    if (end.how === 'won') won++;
    else if (end.how === 'early') early++;
    if (end.how === 'won' && end.bot === true) aiChampions++;
    if (num(end.rd) != null) rounds.push(end.rd);
  }
  return {
    started,
    won,
    early,
    unfinished: started - won - early,
    lengths,
    averageRounds: rounds.length ? rounds.reduce((a, b) => a + b, 0) / rounds.length : NaN,
    aiChampions,
    humanChampions: won - aiChampions,
  };
}
