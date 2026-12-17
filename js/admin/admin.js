// @ts-check
/**
 * admin.js — the admin page (admin.html): stats, the Day view, active tables, the feedback inbox and upkeep.
 *
 * Only Nikhil's Google account can read stats/, feedback/, admin/ and the whole of t/: the database rules enforce
 * it, not this page. It loads everything once; Refresh (or coming back to the tab after a minute) loads again.
 * The game's state and event log are read through the same mapping as the game (model/schema.js), so admin
 * never keeps its own copy of the stored keys.
 *
 * Depends on: the Firebase compat global (app, auth, database), model/*, sync/firebase.js, sync/table.js,
 * sync/stats.js, ui/dom.js. Never put here: game rules.
 */

import { FIREBASE_CONFIG } from '../sync/firebase.js?v=A.24';
import { parseStoredState } from '../sync/table.js?v=A.24';
import {
  PLAYER_ID_PATTERN,
  HOST_KEY_PATTERN,
  FEEDBACK_RATINGS,
  FEEDBACK_SOURCES,
} from '../sync/stats.js?v=A.24';
import { fromStored, toStored, LOG_ENTRY, FEEDBACK, ARCHIVE_SUMMARY } from '../model/schema.js?v=A.24';
import { cleanTableName } from '../engine/actions.js?v=A.24';
import { AI_LEVEL_NAMES } from '../model/settings.js?v=A.24';
import { escapeHtml as esc } from '../ui/dom.js?v=A.24';
import {
  reachOfTables,
  reachByWeek,
  circleByWeek,
  dailyPeaks,
  connectedNow,
  connectionLevel,
  sampleCompaction,
  bandwidth,
  matchSummary,
  CONNECTION_LIMIT,
  CONNECTION_WARNING,
  SAMPLE_KEEP_DAYS,
} from './measures.js?v=A.24';

/** @typedef {import('../model/schema.js').GameState} GameState */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const DAY = 864e5;
/** Tables idle this long, with nobody online, are offered for clean-up. */
/** Cleanup (A.17): a table with nobody online and a stale host lease is archived and removed after this long without
 * activity: never dealt, finished (game over) or without a game … */
const QUIET_AFTER_MS = 24 * 36e5;
/** … or stopped mid-round or between rounds (abandoned). */
const ABANDONED_AFTER_MS = 48 * 36e5;
/** A host lease older than this can't belong to a phone that's still playing. */
const LEASE_STALE_MS = 36e5;
/** A round or round-end screen with nobody online and no activity for this long shows as abandoned. */
const ABANDONED_STATUS_MS = 2 * 36e5;
/** This admin tab's name on a table's host lease while it archives it: a second tab can't claim the same table. */
const CLEANUP_LEASE = 'admin-cleanup-' + Math.random().toString(36).slice(2, 8);
/** Coming back to the tab after this long reloads the data. */
const RELOAD_AFTER_MS = 6e4;
/** Earliest plausible timestamp in a backfilled table (before the game existed = junk). */
const EARLIEST_TIME = 1.6e12;

/** @type {*} */
let firebase = null;
/** @type {*} */
let auth = null;
/** @type {*} */
let db = null;
let serverOffset = 0;
/** Everything loaded: stats, feedback, admin marks, tables. @type {*} */
let data = null;
/** Activity charts: the last 30 days or 12 weeks. */
let period = 'day';
let loading = false;
/** The Day view's date (YYYY-MM-DD) and the table opened in it. */
let selectedDay = '';
let openTable = '';

/** Server time (the device clock corrected by Firebase's offset), for "ago" and the active-tables check. */
const now = () => Date.now() + serverOffset;
/** Replaces the page's main area. */
const showMain = (/** @type {string} */ html) => {
  $('main').innerHTML = html;
};
/** Two digits: 7 → '07'. */
const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------------------------------------------------------
// Dates and numbers, in this device's time zone
// ---------------------------------------------------------------------------------------------------------------

/** @param {number} time @returns {string} YYYY-MM-DD in local time. */
const dayKey = time => {
  const date = new Date(time);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
};
/** @param {number} time @returns {number} Monday 00:00 of that week. */
const weekStart = time => {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.getTime();
};
/** @param {number} time */
const formatDate = time => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
/** @param {number} time */
const formatTime = time =>
  new Date(time).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
/** @param {number} time */
const formatClock = time =>
  new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** @param {number} ms */
const ago = ms =>
  ms < 6e4
    ? 'just now'
    : ms < 36e5
      ? Math.round(ms / 6e4) + ' min ago'
      : ms < DAY
        ? Math.round(ms / 36e5) + ' h ago'
        : Math.round(ms / DAY) + ' days ago';
/** @param {number} ms */
const duration = ms =>
  !isFinite(ms)
    ? '—'
    : ms < 6e4
      ? Math.round(ms / 1e3) + ' s'
      : Math.floor(ms / 6e4) + ' min ' + pad(Math.round((ms % 6e4) / 1e3)) + ' s';
/** A finite number, or null (the data may hold anything). @param {*} value @returns {number|null} */
const num = value => (typeof value === 'number' && isFinite(value) ? value : null);
/** @param {number[]} values */
const average = values => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN);
/** @param {number} value */
const oneDecimal = value => (isFinite(value) ? (Math.round(value * 10) / 10).toString() : '—');
/** A Firebase list may come back as an object keyed 0, 1, 2 … @param {*} value @returns {*[]} */
const asList = value =>
  Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? Object.keys(value)
          .sort((a, b) => +a - +b)
          .map(key => value[key])
      : [];
/** A table's state, in readable form, or null. @param {*} value @returns {GameState|null} */
const readState = value => {
  const stored = parseStoredState(value);
  return stored ? fromStored(stored) : null;
};
/** @param {*} length */
const lengthWords = length =>
  !length || typeof length !== 'object' || length.type === 'open'
    ? 'Open-ended'
    : length.type === 'rounds'
      ? num(length.value) + ' round' + (length.value === 1 ? '' : 's')
      : 'Limit ' + num(length.value);

const myPlayerId = (() => {
  try {
    return localStorage.getItem('sl.pid');
  } catch (error) {
    return null;
  }
})();

// ---------------------------------------------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------------------------------------------

/** @param {string} [error] */
function signInView(error) {
  $('who').textContent = '';
  $('out').hidden = $('refresh').hidden = true;
  showMain(
    `<div class="panel"><h2>Sign in</h2><p>This page shows the game's stats and feedback. Only the game's owner can read them.</p><button type="button" data-a="in">Sign in with Google</button>${error ? `<p class="msg">${esc(error)}</p>` : ''}</div>`
  );
}

/** Google sign-in in a popup, or a redirect where popups are blocked. */
function signIn() {
  const provider = new firebase.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  auth.signInWithPopup(provider).catch(
    /** @param {*} error */ error => {
      if (
        error.code === 'auth/popup-blocked' ||
        error.code === 'auth/operation-not-supported-in-this-environment'
      )
        auth.signInWithRedirect(provider);
      else if (error.code !== 'auth/popup-closed-by-user' && error.code !== 'auth/cancelled-popup-request') {
        signInView(
          error.code === 'auth/unauthorized-domain'
            ? 'This web address is not in Firebase → Authentication → Settings → Authorized domains yet.'
            : 'Sign-in failed: ' + (error.message || error.code)
        );
      }
    }
  );
}

/** @param {{email?: string}} user */
function deniedView(user) {
  showMain(
    `<div class="panel"><h2>Not allowed</h2><p>You're signed in as <b>${esc(user.email || '(no email)')}</b>, but the database rules don't let this account read the stats.</p><p class="note">If this is the owner's account, check that the rules in the Firebase console have this exact email in place of ADMIN_EMAIL, and that they were published.</p><button type="button" data-a="out">Sign out</button></div>`
  );
}

/**
 * Loads everything; the first time after signing in, it also runs the cleanup (A.17) and loads again if it removed
 * any table.
 */
async function load() {
  await loadData();
  if (autoCleanupDone || !data) return;
  autoCleanupDone = true;
  try {
    const removed = await runCleanup();
    const compacted = await compactSamples();
    if (removed.length || compacted || (lastCleanup && lastCleanup.keys)) await loadData();
    else draw();
  } catch (error) {
    // cleanup failing must never stop the page; the button is still there
    console.warn('cleanup failed', error);
  }
}

/** Loads everything once. */
async function loadData() {
  if (loading) return;
  loading = true;
  /** @type {HTMLButtonElement} */ ($('refresh')).disabled = true;
  try {
    const get = (/** @type {string} */ path) =>
      db
        .ref(path)
        .once('value')
        .then((/** @type {*} */ snapshot) => snapshot.val());
    const [stats, feedback, admin, tables, archive, cfg, keys] = await Promise.all([
      get('stats'),
      get('feedback'),
      get('admin'),
      get('t'),
      get('archive'),
      get('cfg'),
      get('hk'),
    ]);
    data = {
      cfg: cfg || {},
      keys: keys || {},
      stats: stats || {},
      feedback: feedback || {},
      admin: admin || {},
      archive: archive || {},
      tables: tables || {},
      at: now(),
    };
    draw();
  } catch (error) {
    const message = /** @type {*} */ (error);
    if (/permission/i.test((message && (message.code || message.message)) || ''))
      deniedView(auth.currentUser || {});
    else
      showMain(
        `<div class="panel"><p class="msg">Couldn't load: ${esc(message.message || message)}</p><button type="button" data-a="refresh">Try again</button></div>`
      );
  } finally {
    loading = false;
    /** @type {HTMLButtonElement} */ ($('refresh')).disabled = false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The numbers
// ---------------------------------------------------------------------------------------------------------------

/**
 * Tables, rounds and player sightings from the stats (and the backfill), with this admin's excluded devices left
 * out of player counts.
 */
function model() {
  const stats = data.stats;
  const excluded = (data.admin && data.admin.me) || {};
  const time = now();
  /** @type {*[]} */
  const tables = [];
  /** @type {*[]} */
  const rounds = [];
  /** Every time a player was seen. @type {{pid: string, t: number}[]} */
  const sightings = [];
  const live = stats.tables || {};
  const backfilled = (stats.bf && stats.bf.tables) || {};
  for (const [code, entry] of Object.entries(live))
    if (entry && num(entry.at)) tables.push({ code, at: entry.at, bf: false });
  for (const [code, entry] of Object.entries(backfilled)) {
    if (!entry || !num(entry.at) || live[code]) continue;
    tables.push({
      code,
      at: entry.at,
      last: num(entry.last) || entry.at,
      bf: true,
      rounds: num(entry.rounds) || 0,
      n: (num(entry.humans) || 0) + (num(entry.ai) || 0),
      humans: num(entry.humans) || 0,
      ai: num(entry.ai) || 0,
    });
  }
  for (const [id, round] of Object.entries(stats.rounds || {})) {
    const dealt = round && round.dealt;
    const done = round && round.done;
    if (!dealt || !num(dealt.at)) continue;
    rounds.push({
      id,
      at: dealt.at,
      code: dealt.code,
      n: dealt.n,
      humans: dealt.humans,
      ai: dealt.ai,
      done: done && num(done.at) ? done : null,
    });
  }
  for (const [pid, entry] of Object.entries(stats.players || {}))
    if (entry && num(entry.at) && !excluded[pid]) sightings.push({ pid, t: entry.at });
  for (const day of Object.values(stats.visits || {}))
    for (const [pid, at] of Object.entries(day || {}))
      if (num(at) && !excluded[pid]) sightings.push({ pid, t: at });
  for (const entry of Object.values(backfilled)) {
    // Firebase may return the list as an object
    for (const pid of Object.values((entry && typeof entry.pids === 'object' && entry.pids) || {})) {
      if (excluded[pid] || !PLAYER_ID_PATTERN.test(pid)) continue;
      sightings.push({ pid, t: entry.at });
      if (num(entry.last)) sightings.push({ pid, t: entry.last });
    }
  }
  /** @type {Object<string, number>} */
  const firstSeen = {};
  /** @type {Object<string, Set<string>>} */
  const daysSeen = {};
  for (const sighting of sightings) {
    firstSeen[sighting.pid] = Math.min(firstSeen[sighting.pid] ?? Infinity, sighting.t);
    (daysSeen[sighting.pid] = daysSeen[sighting.pid] || new Set()).add(dayKey(sighting.t));
  }
  // players per table: the most seen in any round there
  /** @type {Object<string, number>} */
  const perTable = {};
  for (const round of rounds)
    if (round.code) perTable[round.code] = Math.max(perTable[round.code] || 0, round.n || 0);
  for (const table of tables)
    if (table.bf && table.n) perTable[table.code] = Math.max(perTable[table.code] || 0, table.n);
  const perTableValues = Object.values(perTable).filter(Boolean);
  /** @type {Object<string, number>} */
  const humansAt = {};
  /** @type {Object<string, number>} */
  const aiAt = {};
  for (const round of rounds) {
    if (round.code && round.n === perTable[round.code]) {
      humansAt[round.code] = round.humans;
      aiAt[round.code] = round.ai;
    }
  }
  for (const table of tables) {
    if (table.bf && table.n === perTable[table.code] && humansAt[table.code] == null) {
      humansAt[table.code] = table.humans;
      aiAt[table.code] = table.ai;
    }
  }
  const done = rounds.filter(round => round.done);
  const durations = done
    .map(round => round.done.ms)
    .filter(ms => num(ms) != null)
    .sort((a, b) => a - b);
  const abandoned = rounds.filter(round => !round.done && time - round.at > 6 * 36e5).length;
  const backfilledRounds = tables.filter(table => table.bf).reduce((sum, table) => sum + table.rounds, 0);
  return {
    tables,
    rounds,
    ev: sightings,
    first: firstSeen,
    days: daysSeen,
    perV: perTableValues,
    hum: Object.values(humansAt),
    ai: Object.values(aiAt),
    done,
    ms: durations,
    abandoned,
    bfRounds: backfilledRounds,
    ex: excluded,
  };
}

/** Day or week buckets for the charts, oldest first. */
function buckets() {
  const time = now();
  const out = [];
  if (period === 'day') {
    const today = new Date(time);
    today.setHours(0, 0, 0, 0);
    for (let back = 29; back >= 0; back--) {
      const start = new Date(today);
      start.setDate(today.getDate() - back);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      out.push({
        s: start.getTime(),
        e: end.getTime(),
        l: back % 7 === 0 ? formatDate(start.getTime()) : '',
      });
    }
  } else {
    const week = weekStart(time);
    for (let back = 11; back >= 0; back--) {
      const start = new Date(week);
      start.setDate(start.getDate() - 7 * back);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      out.push({ s: start.getTime(), e: end.getTime(), l: back % 2 ? '' : formatDate(start.getTime()) });
    }
  }
  return out;
}
/** @param {{s: number, e: number}} bucket @param {number} time */
const inBucket = (bucket, time) => time >= bucket.s && time < bucket.e;

/**
 * Stacked bars. In the day view each day's bar opens that day in the Day view.
 * @param {string} title
 * @param {string[]} labels
 * @param {{name: string, cls?: string, color?: string, vals: number[]}[]} series
 * @param {string[]} tips
 * @param {number[]|null} [days]
 */
function chart(title, labels, series, tips, days) {
  const totals = labels.map((_, index) => series.reduce((sum, item) => sum + item.vals[index], 0));
  const highest = Math.max(1, ...totals);
  const legend =
    series.length > 1
      ? `<div class="legend">${series.map(item => `<span><i class="${item.cls || ''}" style="${item.color ? 'background:' + item.color : ''}"></i>${esc(item.name)}</span>`).join('')}</div>`
      : '';
  const columns = labels
    .map((_, index) => {
      const tip = esc(tips[index] + ': ' + series.map(item => item.name + ' ' + item.vals[index]).join(', '));
      const clickable = days
        ? ` class="dayb" data-a="day" data-d="${days[index]}" role="button" tabindex="0" aria-label="${esc('Open ' + tips[index] + ' in the Day view')}"`
        : '';
      const total = totals[index]
        ? `<em style="bottom:calc(${(totals[index] / highest) * 100}% + 3px)">${totals[index]}</em>`
        : '';
      const bars = series
        .slice()
        .reverse()
        .map(item =>
          item.vals[index]
            ? `<i class="${item.cls || ''}" style="height:${(item.vals[index] / highest) * 100}%;${item.color ? 'background:' + item.color : ''}"></i>`
            : ''
        )
        .join('');
      return `<div title="${tip}"${clickable}>${total}${bars}</div>`;
    })
    .join('');
  const sum = series.map(item => item.name + ': ' + item.vals.reduce((a, b) => a + b, 0)).join(', ');
  return `<p class="ctitle">${esc(title)}</p>${legend}<div class="chart" role="img" aria-label="${esc(title + ' — total ' + sum)}">${columns}</div><div class="xl" aria-hidden="true">${labels.map(label => `<span>${esc(label)}</span>`).join('')}</div>`;
}

/** @param {ReturnType<typeof model>} m */
function activity(m) {
  const list = buckets();
  const labels = list.map(bucket => bucket.l);
  const tips = list.map(bucket =>
    period === 'day' ? formatDate(bucket.s) : 'Week of ' + formatDate(bucket.s)
  );
  const days = period === 'day' ? list.map(bucket => bucket.s) : null;
  const tablesLive = list.map(
    bucket => m.tables.filter(table => !table.bf && inBucket(bucket, table.at)).length
  );
  const tablesBackfilled = list.map(
    bucket => m.tables.filter(table => table.bf && inBucket(bucket, table.at)).length
  );
  const roundsLive = list.map(bucket => m.rounds.filter(round => inBucket(bucket, round.at)).length);
  const roundsBackfilled = list.map(bucket =>
    m.tables
      .filter(table => table.bf && inBucket(bucket, table.last))
      .reduce((sum, table) => sum + table.rounds, 0)
  );
  /** @type {number[]} */
  const newPlayers = [];
  /** @type {number[]} */
  const returning = [];
  for (const bucket of list) {
    const seen = new Set(m.ev.filter(sighting => inBucket(bucket, sighting.t)).map(sighting => sighting.pid));
    let count = 0;
    for (const pid of seen) if (m.first[pid] >= bucket.s) count++;
    newPlayers.push(count);
    returning.push(seen.size - count);
  }
  const hasBackfill = tablesBackfilled.some(Boolean) || roundsBackfilled.some(Boolean);
  return `<section class="panel"><div class="hd"><h2>Activity</h2><div role="group" aria-label="Period"><button type="button" class="alt sm" data-a="view" data-v="day" aria-pressed="${period === 'day'}">Last 30 days</button> <button type="button" class="alt sm" data-a="view" data-v="week" aria-pressed="${period === 'week'}">Last 12 weeks</button></div></div>
 ${chart('Tables created', labels, [{ name: 'Recorded', color: 'var(--c1)', vals: tablesLive }, ...(hasBackfill ? [{ name: 'From backfill (estimated date)', cls: 'bfp', vals: tablesBackfilled }] : [])], tips, days)}
 ${chart('Rounds dealt', labels, [{ name: 'Recorded', color: 'var(--c1)', vals: roundsLive }, ...(hasBackfill ? [{ name: 'From backfill (dated by the table’s last activity)', cls: 'bfp', vals: roundsBackfilled }] : [])], tips, days)}
 ${chart(
   'Players',
   labels,
   [
     { name: 'New', color: 'var(--c2)', vals: newPlayers },
     { name: 'Returning', color: 'var(--c3)', vals: returning },
   ],
   tips,
   days
 )}
 <p class="note">Times are in this device's time zone. Hover or long-press a bar for the exact numbers${period === 'day' ? '; click a day to open it in the Day view' : ''}.</p></section>`;
}

/** @param {ReturnType<typeof model>} m */
function hours(m) {
  const perHour = Array(24).fill(0);
  for (const round of m.rounds) perHour[new Date(round.at).getHours()]++;
  const labels = perHour.map((_, hour) => (hour % 3 ? '' : (hour % 12 || 12) + (hour < 12 ? 'a' : 'p')));
  const body = m.rounds.length
    ? chart(
        'Rounds started, by hour of the day',
        labels,
        [{ name: 'Rounds', color: 'var(--c2)', vals: perHour }],
        perHour.map((_, hour) => `${hour % 12 || 12}${hour < 12 ? ' am' : ' pm'}`)
      )
    : '<p class="empty">No recorded rounds yet. Backfilled rounds have no time of day.</p>';
  return `<section class="panel"><h2>Busiest hours</h2>${body}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Reach, connections, bandwidth and matches (A.23; the numbers come from measures.js)
// ---------------------------------------------------------------------------------------------------------------

/** One line under every reach view: what the estimates can't see. */
const REACH_DISCLAIMER =
  'Estimates: phones get reset, devices are shared, and a phone first seen after its table was cleaned up is missed.';

/** The last 12 weeks, oldest first, Monday to Monday in this device's time zone. */
function lastWeeks() {
  const week = weekStart(now());
  const out = [];
  for (let back = 11; back >= 0; back--) {
    const start = new Date(week);
    start.setDate(start.getDate() - 7 * back);
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    out.push({ s: start.getTime(), e: end.getTime(), l: back % 2 ? '' : formatDate(start.getTime()) });
  }
  return out;
}

/** @param {number|null} share @returns {string} '67%', or '—' for a week without tables. */
const percent = share => (share == null || !isFinite(share) ? '—' : Math.round(share * 100) + '%');

/** A table's name, from the live table or its latest archive ('' when it has none). @param {string} code */
function tableNameOf(code) {
  const live = readState(data.tables[code] && data.tables[code].state);
  if (live && live.tableName) return live.tableName;
  const archived = latestArchive(code);
  return (archived && archived.summary && archived.summary.tableName) || '';
}

/** Rounds dealt at a table, from the round stats. @param {string} code */
const roundsAt = code =>
  Object.values(data.stats.rounds || {}).filter(round => round && round.dealt && round.dealt.code === code)
    .length;

/** The Reach panel: tables by who created them (the growth metric), then the known circle as a second view. */
function reachPanel() {
  const developers = (data.admin && data.admin.me) || {};
  const tables = reachOfTables(data.stats, developers);
  const weeks = lastWeeks();
  const byHost = reachByWeek(tables, weeks);
  const byCircle = circleByWeek(tables, data.stats, developers, weeks);
  const labels = weeks.map(week => week.l);
  const tips = weeks.map(week => 'Week of ' + formatDate(week.s));
  const rows = weeks
    .map((week, index) => ({ week, counts: byHost[index] }))
    .filter(row => row.counts.a + row.counts.b + row.counts.c + row.counts.unknown)
    .reverse()
    .map(
      ({ week, counts }) =>
        `<tr><td>${esc(formatDate(week.s))}</td><td class="n">${counts.a}</td><td class="n">${counts.b}</td><td class="n">${counts.c}</td><td class="n">${counts.unknown}</td><td class="n"><b>${percent(counts.shareBC)}</b></td><td class="n"><b>${percent(counts.shareC)}</b></td></tr>`
    )
    .join('');
  const outsiders = tables
    .filter(table => table.host === 'c')
    .sort((x, y) => y.at - x.at)
    .slice(0, 30)
    .map(table => {
      const name = tableNameOf(table.code);
      return `<tr><td>${esc(table.code)}${name ? `<br><span class="note">${esc(name)}</span>` : ''}</td><td class="n">${table.phones.length}</td><td class="n">${roundsAt(table.code)}</td><td>${esc(formatTime(table.at))}</td></tr>`;
    })
    .join('');
  const hasDevelopers = Object.values(developers).some(Boolean);
  return `<section class="panel" id="reach"><h2>Reach</h2>
 <p class="note">By who created the table: <b>(a)</b> a developer device; <b>(b)</b> another phone, with a developer device there at some point; <b>(c)</b> another phone, with no developer device ever there. Unknown: created by a page older than A.23. The shares (out of tables with a known creator) are the growth metric.</p>
 ${hasDevelopers ? '' : '<p class="msg">No developer device is marked yet, so every table counts as (b) or (c). Mark yours under Upkeep.</p>'}
 ${chart(
   'Tables by who created them, per week',
   labels,
   [
     { name: '(a) developer', color: 'var(--c1)', vals: byHost.map(w => w.a) },
     { name: '(b) with a developer there', color: 'var(--c2)', vals: byHost.map(w => w.b) },
     { name: '(c) no developer ever there', color: 'var(--c3)', vals: byHost.map(w => w.c) },
     { name: 'Unknown', cls: 'bfp', vals: byHost.map(w => w.unknown) },
   ],
   tips
 )}
 ${rows ? `<div class="scroll"><table class="reach"><thead><tr><th>Week of</th><th class="n">(a)</th><th class="n">(b)</th><th class="n">(c)</th><th class="n">Unknown</th><th class="n">(b)+(c)</th><th class="n">(c) alone</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="empty">No tables with a recorded creator in the last 12 weeks.</p>'}
 <h3>Tables in (c)</h3>
 ${outsiders ? `<div class="scroll"><table class="outc"><thead><tr><th>Table</th><th class="n">Phones</th><th class="n">Rounds</th><th>Created</th></tr></thead><tbody>${outsiders}</tbody></table></div>` : '<p class="empty">None yet.</p>'}
 <h3>Known circle (second view)</h3>
 <p class="note">The circle is the developer devices plus every phone that has been at a table with one of them. A table is known if any phone there is in the circle, outside if none is; unknown if no phone was recorded there (older pages).</p>
 ${chart(
   'Tables, known or outside the circle, per week',
   labels,
   [
     { name: 'Known', color: 'var(--c1)', vals: byCircle.map(w => w.known) },
     { name: 'Outside', color: 'var(--c3)', vals: byCircle.map(w => w.outside) },
     { name: 'Unknown', cls: 'bfp', vals: byCircle.map(w => w.unknown) },
   ],
   tips
 )}
 ${chart(
   'Phones first seen at a table, per week',
   labels,
   [
     { name: 'In the circle', color: 'var(--c1)', vals: byCircle.map(w => w.phonesKnown) },
     { name: 'Outside', color: 'var(--c3)', vals: byCircle.map(w => w.phonesOutside) },
   ],
   tips
 )}
 <p class="note" id="reachnote">${REACH_DISCLAIMER}</p></section>`;
}

/** The Connections panel: phones at tables now, the daily peak for 30 days, and the warning at 80 of 100. */
function connectionsPanel() {
  const peaks = dailyPeaks(data.stats, dayKey);
  const days = [];
  const today = new Date(now());
  today.setHours(0, 0, 0, 0);
  for (let back = 29; back >= 0; back--) {
    const start = new Date(today);
    start.setDate(today.getDate() - back);
    days.push({
      s: start.getTime(),
      key: dayKey(start.getTime()),
      l: back % 7 === 0 ? formatDate(start.getTime()) : '',
    });
  }
  const values = days.map(day => peaks[day.key] || 0);
  const current = connectedNow(data.tables);
  const highest = Math.max(current, ...values);
  const level = connectionLevel(highest);
  const warning =
    level === 'warn'
      ? `<p class="cwarn" role="alert">Warning: ${highest} of ${CONNECTION_LIMIT} connections${current >= CONNECTION_WARNING ? ' right now' : ' at the busiest moment of the last 30 days'}. At ${CONNECTION_LIMIT}, Firebase refuses new connections: upgrade the plan, or use the pause (A.24) before then.</p>`
      : level === 'amber'
        ? `<p class="camber">${highest} of ${CONNECTION_LIMIT} connections at the busiest moment: getting busy.</p>`
        : '';
  return `<section class="panel" id="conns"><h2>Connections</h2>${warning}
 <p><b class="lvl-${connectionLevel(current) || 'ok'}" id="connnow">${current}</b> phone${current === 1 ? '' : 's'} at tables now, of ${CONNECTION_LIMIT} allowed (players and watchers).</p>
 ${chart(
   'Most phones at tables at once, per day',
   days.map(day => day.l),
   [{ name: 'Peak', color: 'var(--c2)', vals: values }],
   days.map(day => formatDate(day.s))
 )}
 <p class="note">From each host's count of the phones at its table, every 5 minutes, added up over tables. It misses phones on the start screen and pages left open in a background tab, which hold a connection too, and tables hosted by pages older than A.23: Firebase's Usage tab has the true count.</p></section>`;
}

/** @param {number} kb @returns {string} '640 KB' or '1.4 MB'. */
const kbWords = kb =>
  !isFinite(kb) ? '—' : kb >= 1024 ? oneDecimal(kb / 1024) + ' MB' : Math.round(kb) + ' KB';

/** The Bandwidth panel: what a round's state writes cost in downloads, by table size, and the month at this pace. */
function bandwidthPanel() {
  const b = bandwidth(data.stats, now());
  if (!b.rounds)
    return '<section class="panel" id="bandw"><h2>Bandwidth</h2><p class="empty">No measured rounds yet: hosts measure from A.23 on.</p></section>';
  const rows = Object.entries(b.bySize)
    .map(
      ([size, row]) =>
        `<tr><td>${esc(size)} players</td><td class="n">${row.rounds}</td><td class="n">${kbWords(row.median)}</td><td class="n">${kbWords(row.p90)}</td></tr>`
    )
    .join('');
  const dollars = isFinite(b.monthDollars)
    ? '$' + (b.monthDollars < 10 ? b.monthDollars.toFixed(2) : Math.round(b.monthDollars))
    : '—';
  return `<section class="panel" id="bandw"><h2>Bandwidth</h2>
 <p>Downloaded per round per table: median <b>${kbWords(b.median)}</b>, 90th percentile <b>${kbWords(b.p90)}</b>, over ${b.rounds} measured round${b.rounds === 1 ? '' : 's'}. Target for per-move deltas (A.25): under 300 KB.</p>
 <div class="scroll"><table class="bw"><thead><tr><th>Table size</th><th class="n">Rounds</th><th class="n">Median</th><th class="n">90th percentile</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p>A round's state writes: median ${Math.round(b.writesMedian)} writes, ${kbWords(b.writtenMedian)} written by the host. Chat and reactions: ${percent(b.chatShare)} of the downloads.</p>
 <p>At the last 30 days' pace (${b.roundsLastMonth} round${b.roundsLastMonth === 1 ? '' : 's'}): about <b>${b.monthGb < 0.1 ? oneDecimal(b.monthGb * 1024) + ' MB' : oneDecimal(b.monthGb) + ' GB'}</b> a month, about <b>${dollars}</b> at $1 per GB.</p>
 <p class="note">An estimate: each state write × the other phones online at that moment. It leaves out presence, the host lease, players' requests, and Firebase's own protocol and TLS overhead (compare one day with Firebase's Usage tab for the factor).</p></section>`;
}

/** The Matches panel: how matches start and end. */
function matchesPanel() {
  const m = matchSummary(data.stats);
  if (!m.started)
    return '<section class="panel" id="matches"><h2>Matches</h2><p class="empty">No matches recorded yet: hosts record them from A.23 on.</p></section>';
  const tile = (/** @type {*} */ value, /** @type {string} */ label) =>
    `<div class="tile"><b>${value}</b><span>${label}</span></div>`;
  return `<section class="panel" id="matches"><h2>Matches</h2><div class="tiles">${tile(m.started, 'started')}${tile(m.won, 'played to a champion')}${tile(m.early, 'ended early')}${tile(m.unfinished, 'without an end (running, abandoned or New game)')}${tile(oneDecimal(m.averageRounds), 'rounds per ended match')}${tile(`${m.humanChampions} · ${m.aiChampions}`, 'champions: people · AI')}</div>
 <p>Length chosen: points limit ${m.lengths.pts} (${m.lengths.pts50} at the 50 default), rounds ${m.lengths.rounds}, open-ended ${m.lengths.open}.</p></section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Day view (A.14): every table active on one day
// ---------------------------------------------------------------------------------------------------------------

/** @param {string} key */
const dayRange = key => {
  const [year, month, day] = key.split('-').map(Number);
  return { s: new Date(year, month - 1, day).getTime(), e: new Date(year, month - 1, day + 1).getTime() };
};
/** @param {string} key @param {number} days */
const shiftDay = (key, days) => {
  const [year, month, day] = key.split('-').map(Number);
  return dayKey(new Date(year, month - 1, day + days).getTime());
};

/** A table's event log entries (stored keys): the live table's and every archived copy's. @param {string} code */
function storedLogOf(code) {
  const live = Object.values((data.tables[code] || {}).log || {});
  const archived = Object.values(data.archive[code] || {}).flatMap(entry =>
    Object.values((entry && entry.log) || {})
  );
  return [...live, ...archived].filter(Boolean);
}

/** The most recent archive of a table, readable ({summary, at}), or null. @param {string} code */
function latestArchive(code) {
  const entries = Object.values(data.archive[code] || {}).filter(entry => entry && num(entry.at) != null);
  if (!entries.length) return null;
  const entry = entries.sort((a, b) => b.at - a.at)[0];
  return { summary: fromStored(entry.s || {}, ARCHIVE_SUMMARY), at: entry.at };
}

/**
 * The tables active on a day: created, a round dealt or finished, an event logged (live or archived), or the state
 * saved (or chat).
 * @param {string} key
 */
function dayData(key) {
  const { s, e } = dayRange(key);
  const inDay = (/** @type {*} */ time) => num(time) != null && time >= s && time < e;
  const stats = data.stats;
  /** @type {Object<string, *>} */
  const found = {};
  const get = (/** @type {string} */ code) => (found[code] = found[code] || { c: code, rounds: [] });
  for (const [code, entry] of Object.entries(stats.tables || {})) if (entry && inDay(entry.at)) get(code);
  for (const round of Object.values(stats.rounds || {})) {
    const dealt = round && round.dealt;
    const done = round && round.done;
    if (!dealt || typeof dealt.code !== 'string') continue;
    if (inDay(dealt.at) || (done && inDay(done.at)))
      get(dealt.code).rounds.push({ d: dealt, f: done && num(done.at) ? done : null });
  }
  for (const code of Object.keys(data.archive)) {
    if (storedLogOf(code).some(entry => entry && inDay(entry.at))) get(code);
  }
  for (const [code, table] of Object.entries(data.tables)) {
    if (!table || typeof table !== 'object') continue;
    const state = readState(table.state);
    const logged = Object.values(table.log || {}).some(entry => entry && inDay(entry.at));
    if (
      logged ||
      (state && (inDay(state.updatedAt) || asList(state.chat).some(message => message && inDay(message.at))))
    )
      get(code);
  }
  const backfilled = (stats.bf && stats.bf.tables) || {};
  return Object.values(found)
    .map(table => {
      const stored = data.tables[table.c] || {};
      const log = storedLogOf(table.c)
        .map(entry => fromStored(entry, LOG_ENTRY))
        .filter(entry => entry && num(entry.at) != null && typeof entry.kind === 'string')
        .sort((a, b) => a.at - b.at);
      table.state = readState(stored.state);
      table.archived = latestArchive(table.c);
      table.all = log;
      table.log = log.filter(entry => inDay(entry.at));
      table.inDay = inDay;
      table.created = num((stats.tables || {})[table.c] && stats.tables[table.c].at) ?? null;
      table.createdEstimate =
        table.created == null && backfilled[table.c] && num(backfilled[table.c].at) != null
          ? backfilled[table.c].at
          : null;
      const times = [
        ...table.log.map((/** @type {*} */ entry) => entry.at),
        ...table.rounds.map((/** @type {*} */ round) => round.d.at),
      ].filter(time => num(time) != null);
      table.firstAt =
        table.created ??
        (times.length ? Math.min(...times) : (table.state && num(table.state.updatedAt)) || e);
      return table;
    })
    .sort((a, b) => a.firstAt - b.firstAt);
}

/** Host changes that day; a reclaim by the same host (a reload) and starting the table don't count. @param {*} table */
function hostChanges(table) {
  let previous = null;
  let changes = 0;
  const hostEntries = table.all.filter((/** @type {*} */ entry) => entry.kind === 'host');
  for (const entry of hostEntries) {
    if (table.inDay(entry.at) && previous !== null && entry.name !== previous && entry.reason !== 'new')
      changes++;
    previous = entry.name;
  }
  return hostEntries.length ? changes : null;
}

/** One row of the Day view. @param {*} table */
function dayRow(table) {
  const deals = table.log.filter((/** @type {*} */ entry) => entry.kind === 'deal');
  const finishes = table.log.filter((/** @type {*} */ entry) => entry.kind === 'round');
  const statsDealt = table.rounds.filter((/** @type {*} */ round) => table.inDay(round.d.at));
  const statsDone = table.rounds.filter((/** @type {*} */ round) => round.f && table.inDay(round.f.at));
  const dealt = Math.max(deals.length, statsDealt.length);
  const finished = Math.max(finishes.length, statsDone.length);
  const lastDeal = deals[deals.length - 1];
  const lastStatsDeal = statsDealt
    .slice()
    .sort((/** @type {*} */ a, /** @type {*} */ b) => b.d.at - a.d.at)[0];
  const seats = table.state ? table.state.seats : [];
  const players = lastDeal
    ? { n: asList(lastDeal.seatNames).length, ai: num(lastDeal.aiCount) || 0 }
    : lastStatsDeal
      ? { n: num(lastStatsDeal.d.n) || 0, ai: num(lastStatsDeal.d.ai) || 0 }
      : { n: seats.length, ai: seats.filter((/** @type {*} */ seat) => seat.isAI).length };
  const durations = (
    finishes.length
      ? finishes.map((/** @type {*} */ entry) => entry.durationMs)
      : statsDone.map((/** @type {*} */ round) => round.f.ms)
  ).filter((/** @type {*} */ ms) => num(ms) != null && ms > 0);
  const matches = table.log.filter((/** @type {*} */ entry) => entry.kind === 'match');
  const lastMatch = matches[matches.length - 1];
  const state = table.state;
  const length = state && state.settings && state.settings.length;
  let match = state ? 'Open-ended' : '—';
  if (lastMatch)
    match = `${lengthWords(lastMatch.length)} · ${lastMatch.how === 'won' ? esc(lastMatch.champion || '?') + ' won' : 'ended early'}${matches.length > 1 ? ` <span class="note">+${matches.length - 1} more</span>` : ''}`;
  else if (state && length && length.type && length.type !== 'open' && state.round > 0)
    match = `${lengthWords(length)} · in progress`;
  const changes = hostChanges(table);
  const base = location.href.replace(/admin\.html.*$/, '');
  const open = openTable === table.c;
  const created =
    table.created != null
      ? table.inDay(table.created)
        ? formatClock(table.created)
        : formatTime(table.created)
      : table.createdEstimate != null
        ? '≈ ' + formatDate(table.createdEstimate)
        : '—';
  return `<tr class="${open ? 'open' : ''}"><td data-l="Table"><button type="button" class="alt sm" data-a="topen" data-c="${esc(table.c)}" aria-expanded="${open}">${esc(table.c)} ${open ? '▴' : '▾'}</button> <a class="note" href="${esc(base + '?t=' + encodeURIComponent(table.c))}" target="_blank" rel="noopener" title="Open the table (you’ll show as online there)">↗</a></td>
 <td data-l="Created">${created}</td><td class="n" data-l="Rounds dealt / finished">${dealt} / ${finished}</td><td data-l="Players">${players.n ? `${players.n} <span class="note">(${players.n - players.ai} people${players.ai ? ` + ${players.ai} AI` : ''})</span>` : '—'}</td>
 <td data-l="Round time">${durations.length ? `${duration(average(durations))}${durations.length > 1 ? ` <span class="note">avg of ${durations.length}</span>` : ''}` : '—'}</td><td data-l="Match">${match}</td><td class="n" data-l="Host changes">${changes == null ? '<span class="note">not recorded</span>' : changes}</td></tr>`;
}

/** Why the host changed. */
const HOST_REASON = {
  new: 'started the table',
  standin: 'took over (the creator’s phone went quiet)',
  back: 'got the table back',
  claim: 'took over',
};

/** One event of the timeline. @param {*} entry @param {string|null} previousHost */
function eventText(entry, previousHost) {
  if (entry.kind === 'host') {
    const why =
      entry.reason === 'claim' && previousHost === entry.name
        ? 'reconnected'
        : HOST_REASON[/** @type {'new'} */ (entry.reason)] || 'took over';
    return `Host: <b>${esc(entry.name)}</b> — ${why}`;
  }
  if (entry.kind === 'deal') {
    const names = asList(entry.seatNames);
    return `Round ${num(entry.round)} dealt${entry.suddenDeath ? ' (sudden death)' : ''} — ${names.length} players: ${esc(names.join(', '))}`;
  }
  if (entry.kind === 'round') {
    const totals = asList(entry.totals);
    const points = asList(entry.points);
    const rows = asList(entry.names)
      .map((name, index) => ({ name: String(name), points: num(points[index]), total: num(totals[index]) }))
      .sort((a, b) => (a.points ?? 0) - (b.points ?? 0));
    const list = rows
      .map(
        row =>
          `${esc(row.name)} +${row.points ?? '?'}${row.total != null && !entry.suddenDeath ? ` (${row.total})` : ''}`
      )
      .join(' · ');
    return `Round ${num(entry.round)} finished${num(entry.durationMs) ? ' in ' + duration(entry.durationMs) : ''} — <b>${esc(entry.winner)}</b> went out first${entry.suddenDeath ? ' (sudden death)' : ''}<br><span class="note">${list}</span>`;
  }
  if (entry.kind === 'match') {
    const result =
      entry.how === 'won'
        ? `<b>${esc(entry.champion)}</b> is the champion` + (entry.tieBreak === 'sd' ? ' (sudden death)' : '')
        : 'ended early, no champion';
    return `Match over: ${lengthWords(entry.length)} · ${result} · ${num(entry.finishedRounds)} rounds`;
  }
  if (entry.kind === 'reset') return 'New game — scores cleared';
  return esc(entry.kind);
}

/** The opened table: that day's timeline and the current state, read-only. @param {*} table */
function dayDetail(table) {
  /** @type {{at: number, h: string}[]} */
  const events = [];
  const fromStatsOnly = !table.log.some(
    (/** @type {*} */ entry) => entry.kind === 'deal' || entry.kind === 'round'
  );
  if (table.created != null && table.inDay(table.created))
    events.push({ at: table.created, h: 'Table created' });
  let previousHost = null;
  for (const entry of table.all) {
    if (table.inDay(entry.at)) events.push({ at: entry.at, h: eventText(entry, previousHost) });
    if (entry.kind === 'host') previousHost = entry.name;
  }
  if (fromStatsOnly) {
    for (const round of table.rounds) {
      if (table.inDay(round.d.at))
        events.push({
          at: round.d.at,
          h: `Round ${num(round.d.round)} dealt — ${num(round.d.n)} players (${num(round.d.humans)} people${round.d.ai ? ` + ${num(round.d.ai)} AI` : ''})`,
        });
      if (round.f && table.inDay(round.f.at)) {
        events.push({
          at: round.f.at,
          h: `Round ${num(round.d.round)} finished in ${duration(round.f.ms)} — ${round.f.aiWon ? 'an AI' : 'a person'} went out first <span class="note">(no names: hosted by an older page)</span>`,
        });
      }
    }
  }
  events.sort((a, b) => a.at - b.at);
  const state = table.state;
  const settings = (state && state.settings) || {};
  const seats = state ? state.seats : [];
  let now0 = '<p class="empty">The table’s state is gone (cleaned up).</p>';
  if (!state && table.archived) {
    const summary = table.archived.summary;
    const how = summary.reason === 'closed' ? 'closed by you' : 'cleaned up';
    const subject = summary.tableName ? `“${esc(cleanTableName(summary.tableName))}”` : 'It';
    now0 = `<p class="empty">Archived ${esc(formatTime(table.archived.at))} (${how}). ${subject} was ${esc(STATUS_WORDS[summary.endState] || summary.endState || '—')}: ${num(summary.rounds) ?? 0} round${summary.rounds === 1 ? '' : 's'} dealt, ${num(summary.humans) ?? 0} people${summary.aiPlayers ? ` + ${num(summary.aiPlayers)} AI` : ''}.</p>`;
  }
  if (state) {
    const where =
      state.phase === 'play'
        ? 'playing round ' + num(state.round)
        : state.phase === 'over'
          ? 'round ' + num(state.round) + ' finished'
          : 'in the lobby';
    const seatRows = seats
      .map(
        (/** @type {*} */ seat, /** @type {number} */ index) =>
          `<tr><td>${esc(seat.name)}${seat.isAI ? ` <span class="tag">AI${AI_LEVEL_NAMES[/** @type {'easy'} */ (seat.aiLevel)] ? ' · ' + AI_LEVEL_NAMES[/** @type {'easy'} */ (seat.aiLevel)] : ''}</span>` : ''}</td><td class="n">${num((state.scores || [])[index]) ?? 0}</td><td class="n">${seat.record && num(seat.record.roundsWon) != null ? seat.record.roundsWon : '—'}</td></tr>`
      )
      .join('');
    now0 =
      `${state.tableName ? `<p><b>“${esc(cleanTableName(state.tableName))}”</b></p>` : ''}<p><b>Now:</b> ${where}${state.hostName ? ` · host <b>${esc(state.hostName)}</b>` : ''}${state.creatorName ? ` · started by <b>${esc(state.creatorName)}</b>` : ''}${num(state.updatedAt) ? ` · last update ${esc(formatTime(/** @type {number} */ (state.updatedAt)))}` : ''}</p>
  <p class="note">⚙ Hints ${settings.hints === false ? 'off' : 'on'}${settings.playersCanChangeHints ? ' (players can change)' : ''} · ${settings.turnTimerSeconds === 0 ? 'no timer' : (num(settings.turnTimerSeconds) || 30) + ' s timer'} · AI think ${num(settings.aiThinkSeconds) || 2} s · ${lengthWords(settings.length)}${num(state.finishedRounds) != null ? ` · ${num(state.finishedRounds)} finished round${state.finishedRounds === 1 ? '' : 's'} this match` : ''}</p>
  ` +
      (seats.length
        ? `<table class="mini"><thead><tr><th>Player</th><th class="n">Total</th><th class="n">Rounds won</th></tr></thead><tbody>${seatRows}</tbody></table>`
        : '<p class="empty">Nobody seated.</p>');
  }
  const timeline = events.length
    ? `<ol class="tl">${events.map(event => `<li><time>${esc(formatClock(event.at))}</time><span>${event.h}</span></li>`).join('')}</ol>`
    : '<p class="empty">No recorded events this day.</p>';
  const olderPage = !table.all.length
    ? '<p class="note">This table’s host was on an older page, so winners, matches and host changes weren’t recorded.</p>'
    : '';
  return `<div class="cols"><div><h3>Timeline</h3>${timeline}${olderPage}</div><div><h3>Current state</h3>${now0}</div></div>`;
}

/** The Day view panel: date picker, one row per active table, and the opened table's detail. */
function dayView() {
  if (!selectedDay) selectedDay = dayKey(now());
  const tables = dayData(selectedDay);
  const { s } = dayRange(selectedDay);
  const today = dayKey(now());
  const opened = tables.find(table => table.c === openTable);
  const list = tables.length
    ? `<div class="scroll"><table class="day"><thead><tr><th>Table</th><th>Created</th><th class="n">Rounds dealt / finished</th><th>Players</th><th>Round time</th><th>Match</th><th class="n">Host changes</th></tr></thead><tbody>${tables.map(dayRow).join('')}</tbody></table></div>${opened ? `<div class="det" id="det"><h3 class="deth">Table ${esc(opened.c)}</h3>${dayDetail(opened)}</div>` : ''}`
    : '<p class="empty">No table was active this day.</p>';
  return `<section class="panel" id="dayv"><div class="hd"><h2>Day view</h2><div class="dnav"><button type="button" class="alt sm" data-a="dprev" aria-label="Previous day">‹</button><input type="date" id="dsel" value="${selectedDay}" max="${today}" aria-label="Day"><button type="button" class="alt sm" data-a="dnext" aria-label="Next day" ${selectedDay >= today ? 'disabled' : ''}>›</button>${selectedDay !== today ? '<button type="button" class="alt sm" data-a="dtoday">Today</button>' : ''}</div></div>
 <p class="note">${esc(new Date(s).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${tables.length} table${tables.length === 1 ? '' : 's'} active · times in this device's time zone</p>
 ${list}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Active tables, inbox, upkeep
// ---------------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------------
// Tables: status, cleanup and closing (A.17)
// ---------------------------------------------------------------------------------------------------------------

/** How a table's status is written. */
const STATUS_WORDS = {
  lobby: 'in the lobby',
  round: 'in a round',
  between: 'between rounds',
  over: 'game over',
  abandoned: 'abandoned',
  nogame: 'no game yet',
  closed: 'closed',
};

/**
 * Everything the Tables panel and cleanup need to know about one table, from what's stored (no new fields): who's
 * there, its status, rounds, when it was created and last active, and the version that last ran it (its latest
 * round's stats, else its created stat, else its host's presence).
 * @param {string} code
 * @param {*} table  t/<code> as stored.
 */
function tableInfo(code, table) {
  const time = now();
  const state = readState(table && table.state);
  const presence = (table && table.online) || {};
  const online = Object.keys(presence);
  const seated = state ? state.seats : [];
  const humans = seated.filter(seat => !seat.isAI);
  const watchers = online.filter(pid => !seated.some(seat => seat.playerId === pid)).length;
  const lease = table && table.host;
  const logTimes = Object.values((table && table.log) || {}).map(entry => entry && entry.at);
  const chatTimes = state ? asList(state.chat).map(message => message && message.at) : [];
  const presenceTimes = Object.values(presence).map(entry => entry && entry.at);
  const leaseIsCleanup = !!lease && String(lease.k).startsWith('admin-cleanup-'); // an admin tab archiving it, not a player
  const times = [
    state && state.updatedAt,
    lease && !leaseIsCleanup && lease.at,
    ...logTimes,
    ...chatTimes,
    ...presenceTimes,
  ]
    .map(num)
    .filter(value => value != null);
  const lastActivity = times.length ? Math.max(.../** @type {number[]} */ (times)) : null;
  const quietFor = lastActivity == null ? Infinity : time - lastActivity;
  const gameOver = !!state && !!state.matchOver && state.matchOver.round === state.round;
  let status = 'nogame';
  if (table && table.closed) status = 'closed';
  else if (state) {
    if (gameOver) status = 'over';
    else if (state.phase === 'play') status = 'round';
    else if (state.phase === 'over') status = 'between';
    else status = 'lobby';
    const midGame = status === 'round' || status === 'between';
    if (midGame && !online.length && quietFor > ABANDONED_STATUS_MS) status = 'abandoned';
  }
  const rounds = Object.values(data.stats.rounds || {})
    .map(round => round && round.dealt)
    .filter(dealt => dealt && dealt.code === code && num(dealt.at) != null)
    .sort((a, b) => b.at - a.at);
  const hostPresence = lease && presence[lease.k];
  const version =
    (rounds[0] && rounds[0].v) ||
    ((data.stats.tables || {})[code] || {}).v ||
    (hostPresence && hostPresence.ver) ||
    '';
  const created = num(((data.stats.tables || {})[code] || {}).at);
  return {
    code,
    state,
    online: online.length,
    humans: humans.length,
    ai: seated.length - humans.length,
    names: seated.map(seat => String(seat.name || '')),
    watchers,
    hostName: state ? state.hostName || '' : '',
    tableName: state ? cleanTableName(state.tableName) : '', // A.21; typed text, escaped where shown
    status,
    rounds: state ? num(state.round) || 0 : 0,
    finishedRounds: state ? num(state.finishedRounds) : null,
    created,
    lastActivity,
    quietFor,
    leaseAge: lease && num(lease.at) != null ? time - lease.at : Infinity,
    leaseHolder: lease ? lease.k : '',
    version,
    gameId: (table && table.game) || 'badam7',
    // never dealt, game over or no game: 24 h; stopped mid-game: 48 h
    quietLimit: !state || state.round === 0 || gameOver ? QUIET_AFTER_MS : ABANDONED_AFTER_MS,
  };
}

/** Is this table due for cleanup? Nobody online, nobody holding the lease, and quiet for long enough. @param {*} info */
const isStale = info =>
  info.status !== 'closed' &&
  info.online === 0 &&
  info.leaseAge > LEASE_STALE_MS &&
  info.quietFor > info.quietLimit;

/** Every table, most recently active first. */
function allTables() {
  return Object.entries(data.tables)
    .filter(([, table]) => table && typeof table === 'object')
    .map(([code, table]) => tableInfo(code, table))
    .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
}

/** The Tables panel: every table with its status, people and versions, and a Close button. */
function tablesPanel() {
  const time = now();
  const rows = allTables();
  const base = location.href.replace(/admin\.html.*$/, '');
  const body = rows
    .map(info => {
      const seated = info.state
        ? `${info.humans} ${info.humans === 1 ? 'person' : 'people'}${info.ai ? ` + ${info.ai} AI` : ''}`
        : '—';
      const stale = isStale(info) ? ' <span class="note">(due for cleanup)</span>' : '';
      const close =
        info.status === 'closed'
          ? ''
          : `<button type="button" class="alt sm" data-a="tclose" data-c="${esc(info.code)}">Close…</button>`;
      return (
        `<tr><td data-l="Table"><a href="${esc(base + '?t=' + encodeURIComponent(info.code))}" target="_blank" rel="noopener">${esc(info.code)}</a>${info.tableName ? `<br><small>${esc(info.tableName)}</small>` : ''}</td>` +
        `<td data-l="Host">${esc(info.hostName) || '—'}</td><td data-l="Seated">${seated}</td><td class="n" data-l="Watchers">${info.watchers}</td>` +
        `<td data-l="State">${esc(STATUS_WORDS[info.status])}${stale}</td><td class="n" data-l="Rounds">${info.rounds}</td>` +
        `<td data-l="Created">${info.created != null ? esc(formatTime(info.created)) : '—'}</td><td data-l="Last activity">${info.lastActivity != null ? ago(time - info.lastActivity) : '—'}</td>` +
        `<td data-l="Version">${esc(info.version) || '—'}</td><td>${close}</td></tr>`
      );
    })
    .join('');
  const online = rows.filter(info => info.online).length;
  const table = `<div class="scroll"><table class="tables"><thead><tr><th>Table</th><th>Host</th><th>Seated</th><th class="n">Watchers</th><th>State</th><th class="n">Rounds</th><th>Created</th><th>Last activity</th><th>Version</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
  return `<section class="panel" id="tables"><h2>Tables <span class="note">(${rows.length}, ${online} with someone online)</span></h2>${rows.length ? table + '<p class="note">Opening a table link joins it as a watcher, and everyone there sees you online.</p>' : '<p class="empty">No tables.</p>'}</section>`;
}

/**
 * Did our cleanup claim land on a table another admin tab had just archived and removed? Then all that's there is
 * our own lease (the claim found no lease and wrote one, bringing the table back as a stub), though the table had
 * more than a lease when this page listed it. Without this check the stub would be archived a second time.
 * @param {string} code
 * @param {*} fresh  The table as stored, read after the claim.
 */
function claimedAGhost(code, fresh) {
  const listed = data.tables[code];
  const onlyOurLease = Object.keys(fresh).every(key => key === 'host');
  return onlyOurLease && !!listed && Object.keys(listed).some(key => key !== 'host');
}

/**
 * Archives a table (a compact summary and its whole event log, at archive/<code>/<push id>) and removes its live
 * data. Cleanup first takes the table's host lease, which only works on a lease over an hour old, so a second admin
 * tab can't take the same table and no phone can be hosting it; then it re-reads the table and stops if anyone came
 * back. Closing (reason 'closed') goes ahead on a live table too, and leaves a "closed" marker that A.17 pages obey.
 * @param {string} code
 * @param {'cleanup'|'closed'} reason
 * @returns {Promise<boolean>} Whether the table was archived and removed.
 */
async function archiveAndRemove(code, reason) {
  const tableRef = db.ref('t/' + code);
  if (reason === 'cleanup') {
    const claim = await tableRef
      .child('host')
      .transaction(
        (/** @type {*} */ lease) =>
          !lease || now() - (num(lease.at) || 0) > LEASE_STALE_MS
            ? { k: CLEANUP_LEASE, at: now() }
            : undefined,
        undefined,
        false
      );
    if (!claim.committed) return false;
  }
  const fresh = (await tableRef.once('value')).val();
  if (!fresh) return false;
  const info = tableInfo(code, fresh);
  if (
    reason === 'cleanup' &&
    (claimedAGhost(code, fresh) ||
      !(info.online === 0 && info.quietFor > info.quietLimit && info.leaseHolder === CLEANUP_LEASE))
  ) {
    // someone came back meanwhile, or another admin tab already archived it: give the lease back (that also removes
    // the lease-only stub our claim made) and leave the table alone
    await tableRef
      .child('host')
      .transaction(
        (/** @type {*} */ lease) => (lease && lease.k === CLEANUP_LEASE ? null : undefined),
        undefined,
        false
      );
    return false;
  }
  // stats of tables from before stats were recorded are kept, as the old clean-up did
  const notYetBackfilled = backfillList().filter(([listed]) => listed === code);
  if (notYetBackfilled.length) await backfill(notYetBackfilled, true);
  const summary = {
    createdAt: info.created,
    lastActivityAt: info.lastActivity,
    endState: info.status,
    rounds: info.rounds,
    finishedRounds: info.finishedRounds,
    humans: info.humans,
    aiPlayers: info.ai,
    names: info.names,
    version: info.version || null,
    gameId: info.gameId,
    reason,
    tableName: info.tableName || null,
  };
  await db.ref('archive/' + code).push({
    s: toStored(summary, ARCHIVE_SUMMARY),
    log: fresh.log || null,
    at: firebase.database.ServerValue.TIMESTAMP,
  });
  if (reason === 'closed') {
    await tableRef.update({
      state: null,
      acts: null,
      online: null,
      host: null,
      own: null,
      log: null,
      game: null,
      hk: null,
      closed: { at: firebase.database.ServerValue.TIMESTAMP },
    });
  } else {
    await tableRef.remove();
  }
  return true;
}

/** What the last cleanup did, for the Upkeep panel. @type {{at: number, removed: string[], keys: number}|null} */
let lastCleanup = null;
let autoCleanupDone = false;

/** What the last sample compaction did, for the Upkeep panel. @type {{at: number, slots: number}|null} */
let lastCompaction = null;

/**
 * Folds connection samples older than 90 days into one peak per day and deletes them (A.23), in one update.
 * @returns {Promise<boolean>} Whether anything changed.
 */
async function compactSamples() {
  const updates = sampleCompaction(data.stats, now(), dayKey);
  const slots = Object.keys(updates).filter(path => path.startsWith('conc/')).length;
  lastCompaction = { at: now(), slots };
  if (!Object.keys(updates).length) return false;
  await db.ref('stats').update(updates);
  return true;
}

/**
 * Archives and removes every stale table, one at a time, then deletes any host key left on a table (A.24: its
 * creator dropped before removing it; anyone at the table could read it).
 * @returns {Promise<string[]>} The codes removed.
 */
async function runCleanup() {
  const removed = [];
  for (const info of allTables().filter(isStale))
    if (await archiveAndRemove(info.code, 'cleanup')) removed.push(info.code);
  const withKeys = Object.keys(data.tables).filter(
    code => data.tables[code] && data.tables[code].hk && !removed.includes(code)
  );
  for (const code of withKeys) await db.ref('t/' + code + '/hk').remove();
  lastCleanup = { at: now(), removed, keys: withKeys.length };
  return removed;
}

/**
 * How each feedback entry rated the app: the four-choice rating (A.16), or stars from pages before A.16.
 * @param {*} entry  Readable (schema.FEEDBACK).
 */
function ratingHtml(entry) {
  const rating = FEEDBACK_RATINGS.find(option => option.id === entry.rating);
  if (rating)
    return `<span class="st" aria-label="${esc(rating.label)}">${rating.emoji} ${esc(rating.label)}</span>`;
  const stars = Math.max(0, Math.min(5, Math.round(num(entry.stars) || 0)));
  return `<span class="st" aria-label="${stars} out of 5 stars">${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}</span>`;
}

/**
 * Counts per rating, and per source × rating (A.16), so we can see which placement works. Entries without a
 * source came from the header panel before A.16; star ratings are counted on their own.
 * @param {*[]} entries  Readable feedback.
 */
function feedbackSummary(entries) {
  const rated = entries.filter(entry => FEEDBACK_RATINGS.some(option => option.id === entry.rating));
  const stars = entries.filter(entry => num(entry.stars) != null && !entry.rating);
  if (!rated.length && !stars.length) return '';
  const count = (/** @type {*[]} */ list, /** @type {string} */ rating) =>
    list.filter(entry => entry.rating === rating).length;
  const totals = FEEDBACK_RATINGS.map(
    option => `${option.emoji} ${esc(option.label)} <b>${count(rated, option.id)}</b>`
  ).join(' · ');
  const starAverage = stars.length
    ? ` · older star ratings: <b>${stars.length}</b> (average ${oneDecimal(average(stars.map(entry => entry.stars)))} ★)`
    : '';
  const rows = Object.entries(FEEDBACK_SOURCES)
    .map(([source, label]) => {
      const fromSource = rated.filter(entry => (entry.source || 'menu') === source);
      return `<tr><td>${esc(label)}</td>${FEEDBACK_RATINGS.map(option => `<td class="n">${count(fromSource, option.id)}</td>`).join('')}<td class="n"><b>${fromSource.length}</b></td></tr>`;
    })
    .join('');
  return (
    `<p class="note">${totals}${starAverage}</p>` +
    `<div class="scroll"><table class="mini"><thead><tr><th>Where</th>${FEEDBACK_RATINGS.map(option => `<th class="n" title="${esc(option.label)}">${option.emoji}</th>`).join('')}<th class="n">All</th></tr></thead><tbody>${rows}</tbody></table></div>`
  );
}

/** The feedback inbox, newest first, with read marks and delete; counts by rating and by source on top. */
function inbox() {
  const read = (data.admin && data.admin.read) || {};
  const list = Object.entries(data.feedback)
    .filter(([, entry]) => entry && typeof entry === 'object')
    .map(([id, entry]) => /** @type {[string, *]} */ ([id, fromStored(entry, FEEDBACK)]))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  const unread = list.filter(([id]) => !read[id]).length;
  const items = list
    .map(([id, entry]) => {
      const meta = [
        entry.tableCode ? 'Table ' + esc(entry.tableCode) : 'Not at a table',
        entry.source ? esc(FEEDBACK_SOURCES[/** @type {'menu'} */ (entry.source)] || entry.source) : '',
        num(entry.rounds) != null ? num(entry.rounds) + ' round' + (entry.rounds === 1 ? '' : 's') : '',
        entry.gameId && entry.gameId !== 'badam7' ? 'game ' + esc(entry.gameId) : '',
        esc(entry.device || ''),
        entry.version ? 'version ' + esc(entry.version) : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const buttons = `<span class="acts"><button type="button" class="alt sm" data-a="read" data-id="${esc(id)}">${read[id] ? 'Mark unread' : 'Mark read'}</button><button type="button" class="alt sm" data-a="del" data-id="${esc(id)}">Delete</button></span>`;
      return `<div class="fb ${read[id] ? '' : 'new'}"><div class="top">${ratingHtml(entry)}<b>${esc(entry.name || '(no name)')}</b><span class="meta">${num(entry.at) ? esc(formatTime(entry.at)) : ''}</span>${buttons}</div>${entry.text ? `<p>${esc(entry.text)}</p>` : '<p class="note">(no message)</p>'}<div class="meta">${meta}</div></div>`;
    })
    .join('');
  return `<section class="panel" id="inbox"><h2>Feedback ${unread ? `<span class="badge">${unread} new</span>` : ''}</h2>${feedbackSummary(list.map(([, entry]) => entry))}${list.length ? items : '<p class="empty">No feedback yet.</p>'}</section>`;
}

/** @param {ReturnType<typeof model>} m */
function upkeep(m) {
  const stats = data.stats;
  const backfilledAt = stats.bf && num(stats.bf.at);
  const todo = backfillList().length;
  const due = allTables().filter(isStale).length;
  const report = lastCleanup
    ? ` Last run ${esc(formatTime(lastCleanup.at))}: ${lastCleanup.removed.length ? `archived and removed ${lastCleanup.removed.map(code => esc(code)).join(', ')}` : 'nothing to do'}.`
    : '';
  const keysReport =
    lastCleanup && lastCleanup.keys
      ? ` Deleted ${lastCleanup.keys} host key${lastCleanup.keys === 1 ? '' : 's'} left on a table.`
      : '';
  const me = myPlayerId && PLAYER_ID_PATTERN.test(myPlayerId) ? myPlayerId : null;
  const mine = me && m.ex[me];
  const excludedCount = Object.keys(m.ex).length;
  return `<section class="panel"><h2>Upkeep</h2>
 <p><b>Backfill</b> — stats for tables from before stats were recorded. ${backfilledAt ? `Last run ${esc(formatTime(backfilledAt))}. ` : ''}${todo ? `${todo} table${todo > 1 ? 's' : ''} to add.` : 'Nothing left to add.'} <button type="button" class="sm" data-a="bf" ${todo ? '' : 'disabled'}>Backfill</button></p>
 <p><b>Clean up</b> — tables with nobody online are archived (summary and event log) and removed after 24 h without activity (never dealt or finished) or 48 h (abandoned). Any host key left on a table is deleted too. This runs when you open this page.${report}${keysReport} ${due ? `${due} table${due > 1 ? 's' : ''} due.` : 'Nothing due.'} <button type="button" class="sm" data-a="clean" ${due ? '' : 'disabled'}>Clean up now</button></p>
 <p><b>Connection samples</b> — kept ${SAMPLE_KEEP_DAYS} days, then folded into one peak per day. This runs when you open this page.${lastCompaction ? ` Last run ${esc(formatTime(lastCompaction.at))}: ${lastCompaction.slots ? `${lastCompaction.slots} slot${lastCompaction.slots === 1 ? '' : 's'} folded` : 'nothing to fold'}.` : ''}</p>
 <p id="devdev"><b>Developer device</b> — this browser ${me ? (mine ? 'is marked as a developer device: left out of player counts, and the tables it creates count as (a) in Reach.' : 'isn’t marked: it counts as a player when it opens the game.') : 'hasn’t opened the game yet; open it once, then come back.'} ${me ? `<button type="button" class="alt sm" data-a="me">${mine ? 'Unmark this browser' : 'Mark this browser as a developer device'}</button>` : ''}<br><span class="note">The mark is kept per browser, in its storage: mark each browser you use (Safari and Chrome on each phone, each computer). A private window, or clearing the browser's data, makes a new unmarked device. ${excludedCount} developer device${excludedCount === 1 ? '' : 's'} marked.</span></p></section>`;
}

/** Draws the whole admin page from the loaded data. */
function draw() {
  const m = model();
  const returning = Object.values(m.days).filter(days => days.size >= 2).length;
  const players = Object.keys(m.first).length;
  const active = Object.values(data.tables).filter(
    table => table && Object.keys(table.online || {}).length
  ).length;
  const read = (data.admin && data.admin.read) || {};
  const unread = Object.keys(data.feedback).filter(id => !read[id]).length;
  const aiWon = m.done.filter(round => round.done.aiWon).length;
  // winners and round times exist only for rounds recorded since Phase A.6; backfilled tables never saved them
  const since = m.done.length ? Math.min(...m.done.map(round => round.at)) : 0;
  const recorded = `${m.done.length} finished round${m.done.length === 1 ? '' : 's'} recorded since ${since ? formatDate(since) : ''}`;
  const tile = (/** @type {*} */ value, /** @type {string} */ label) =>
    `<div class="tile"><b>${value}</b><span>${label}</span></div>`;
  showMain(`${pausedLine()}<div class="tiles">${tile(m.tables.length, 'tables')}${tile(m.rounds.length + m.bfRounds, 'rounds dealt' + (m.bfRounds ? ` (${m.bfRounds} backfilled)` : ''))}${tile(m.done.length, 'rounds finished' + (m.abandoned ? ` · ${m.abandoned} abandoned` : ''))}
 ${tile(players, 'players')}${tile(returning, 'returning (seen on 2+ days)')}${tile(oneDecimal(average(m.perV)), `players per table (${oneDecimal(average(m.hum))} people, ${oneDecimal(average(m.ai))} AI)`)}
 ${tile(duration(m.ms.length ? average(m.ms) : NaN), m.ms.length ? `average round (median ${duration(m.ms[m.ms.length >> 1])}) · ${recorded}` : 'average round · none recorded yet')}${tile(m.done.length ? Math.round((aiWon / m.done.length) * 100) + '%' : '—', m.done.length ? `won by AI: ${aiWon} of ${recorded}` : 'won by AI · none recorded yet')}
 ${tile(active, 'tables active now')}${tile(unread, 'new feedback')}</div>
 ${activity(m)}${reachPanel()}${connectionsPanel()}${bandwidthPanel()}${matchesPanel()}${dayView()}${hours(m)}${tablesPanel()}${inbox()}${hostAccessPanel()}${upkeep(m)}<p class="note">Loaded ${esc(formatTime(data.at))}.</p>`);
}

// ---------------------------------------------------------------------------------------------------------------
// Host access (A.24): the master pause and host keys
// ---------------------------------------------------------------------------------------------------------------

/** The characters of a host key (the rules accept 10 of them). */
const KEY_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A key made in the last load, shown with its link until the page is reloaded. */
let lastMadeKey = '';

/** @returns {string} A new random host key (10 lowercase letters and digits, from the browser's crypto). */
function newHostKey() {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => KEY_CHARS[byte % KEY_CHARS.length]).join('');
}

/**
 * The link that gives a browser a key: the game page with ?key=… (the page keeps it and cleans the address).
 * @param {string} key
 */
const keyLink = key => location.origin + location.pathname.replace(/admin\.html$/, '') + '?key=' + key;

/**
 * Tables started with each key, and when one was last started, from the tables' stats (k, A.24). Only tables
 * started while keys were required carry a key.
 * @returns {Object<string, {tables: number, last: number}>}
 */
function keyUsage() {
  /** @type {Object<string, {tables: number, last: number}>} */
  const usage = {};
  for (const entry of Object.values(data.stats.tables || {})) {
    if (!entry || typeof entry.k !== 'string' || !HOST_KEY_PATTERN.test(entry.k)) continue;
    const use = (usage[entry.k] = usage[entry.k] || { tables: 0, last: 0 });
    use.tables++;
    use.last = Math.max(use.last, num(entry.at) || 0);
  }
  return usage;
}

/** The keys admin made, newest first. @returns {{key: string, name: string, at: number}[]} */
function hostKeys() {
  return Object.entries(data.keys)
    .filter(([key, entry]) => HOST_KEY_PATTERN.test(key) && entry && typeof entry === 'object')
    .map(([key, entry]) => ({ key, name: String(entry.name || ''), at: num(entry.at) || 0 }))
    .sort((a, b) => b.at - a.at);
}

/** The red line at the top of admin while new tables are paused. */
const pausedLine = () =>
  data.cfg.pause === true
    ? '<p class="msg cwarn" id="pausedline">New tables are paused: nobody can start a table. Tables in progress carry on.</p>'
    : '';

/** The Host access panel: pause new tables, require keys, make, list and revoke keys. */
function hostAccessPanel() {
  const paused = data.cfg.pause === true;
  const required = data.cfg.keys === true;
  const usage = keyUsage();
  const keys = hostKeys();
  const share = (/** @type {string} */ key) =>
    `<button type="button" class="alt sm" data-a="kcopy" data-k="${esc(key)}">Copy link</button> <a class="sm" href="https://wa.me/?text=${encodeURIComponent('Your Badam 7 host key: open this link on the phone you host from. ' + keyLink(key))}" target="_blank" rel="noopener">WhatsApp</a>`;
  const rows = keys
    .map(({ key, name, at }) => {
      const use = usage[key];
      return `<tr><td>${esc(name)}</td><td>${at ? esc(formatDate(at)) : '—'}</td><td>${use ? use.tables : 0}</td><td>${use ? esc(ago(now() - use.last)) : 'never'}</td><td>${share(key)} <button type="button" class="sm" data-a="krevoke" data-k="${esc(key)}">Revoke</button></td></tr>`;
    })
    .join('');
  const made = keys.find(entry => entry.key === lastMadeKey);
  return `<section class="panel" id="access"><h2>Host access</h2>
 <p><b>New tables</b> — ${paused ? '<span class="lvl-warn">paused</span>: nobody can start a table, on any version; tables in progress carry on, and their links still work.' : 'open: anyone can start a table.'} <button type="button" class="sm" data-a="pause">${paused ? 'Resume new tables' : 'Pause new tables'}</button></p>
 <p><b>Host keys</b> — ${required ? '<span class="lvl-amber">required</span>: only a browser with a key can start a table (developer devices too); pages older than A.24 can’t start tables. Joining by link needs no key.' : 'not required: anyone can start a table.'} <button type="button" class="sm" data-a="keys">${required ? 'Stop requiring keys' : 'Require keys'}</button></p>
 <p><input id="kname" type="text" maxlength="40" placeholder="Who it’s for, e.g. Pune cousins" aria-label="Key name" autocomplete="off"> <button type="button" class="sm" data-a="kmake">Make a key</button></p>
 ${made ? `<p id="newkey">Key for <b>${esc(made.name)}</b>: <code>${esc(keyLink(made.key))}</code> ${share(made.key)}</p>` : ''}
 ${keys.length ? `<table class="keys"><tr><th>Key for</th><th>Made</th><th>Tables started</th><th>Last used</th><th></th></tr>${rows}</table>` : '<p class="note">No keys yet.</p>'}
 <p class="note">A key is kept per browser, like the developer-device mark: open the link on each browser that hosts. Tables started counts tables started while keys were required. Revoking stops new tables with that key; tables already started carry on.</p></section>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Backfill and clean-up
// ---------------------------------------------------------------------------------------------------------------

/** Tables with a state but no stats entry (live or backfilled). @returns {[string, GameState][]} */
function backfillList() {
  const stats = data.stats;
  const live = stats.tables || {};
  const backfilled = (stats.bf && stats.bf.tables) || {};
  /** @type {[string, GameState][]} */
  const out = [];
  for (const [code, table] of Object.entries(data.tables)) {
    if (live[code] || backfilled[code] || !/^[a-z0-9]{1,12}$/.test(code)) continue;
    const state = readState(table && table.state);
    if (state) out.push([code, state]);
  }
  return out;
}

/**
 * One backfill entry (stats/bf/tables/<code>), from what the old table's state still shows: dated by its earliest
 * chat or call (else its last update), its rounds minus those recorded live, its people and AI players.
 * @param {string} code
 * @param {GameState} state
 */
function backfillEntry(code, state) {
  const times = [
    state.updatedAt,
    ...asList(state.chat).map(message => message && message.at),
    ...(Array.isArray(state.announcements) ? state.announcements : []).map(call => call && call.at),
    state.announcement && state.announcement.at,
    state.reaction && state.reaction.at,
  ]
    .map(num)
    .filter(time => time && time > EARLIEST_TIME);
  const people = state.seats.filter(seat => !seat.isAI);
  const liveRounds = Object.values(data.stats.rounds || {}).filter(
    round => round && round.dealt && round.dealt.code === code
  ).length;
  return {
    at: times.length ? Math.min(.../** @type {number[]} */ (times)) : now(),
    last: num(state.updatedAt) || (times.length ? Math.max(.../** @type {number[]} */ (times)) : now()),
    rounds: Math.max(0, (num(state.round) || 0) - liveRounds),
    humans: people.length,
    ai: state.seats.length - people.length,
    pids: people.map(seat => String(seat.playerId || '')).filter(pid => PLAYER_ID_PATTERN.test(pid)),
  };
}

/** @param {[string, GameState][]} list @param {boolean} [quiet] */
async function backfill(list, quiet) {
  /** @type {Object<string, *>} */
  const update = {};
  for (const [code, state] of list) update['tables/' + code] = backfillEntry(code, state);
  update.at = firebase.database.ServerValue.TIMESTAMP;
  await db.ref('stats/bf').update(update);
  if (!quiet)
    alert(`Added ${list.length} table${list.length === 1 ? '' : 's'} from before stats were recorded.`);
}

// ---------------------------------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------------------------------

/** @param {HTMLElement} button */
async function handleAction(button) {
  const action = button.dataset.a;
  try {
    if (action === 'in') signIn();
    else if (action === 'out') auth.signOut();
    else if (action === 'refresh') load();
    else if (action === 'view') {
      period = /** @type {string} */ (button.dataset.v);
      draw();
    } else if (action === 'day') {
      selectedDay = dayKey(+(/** @type {string} */ (button.dataset.d)));
      openTable = '';
      draw();
      $('dayv').scrollIntoView({ block: 'start' });
    } else if (action === 'dprev' || action === 'dnext') {
      selectedDay = shiftDay(selectedDay, action === 'dprev' ? -1 : 1);
      openTable = '';
      draw();
    } else if (action === 'dtoday') {
      selectedDay = dayKey(now());
      openTable = '';
      draw();
    } else if (action === 'topen') {
      openTable = openTable === button.dataset.c ? '' : /** @type {string} */ (button.dataset.c);
      draw();
      if (openTable) $('det').scrollIntoView({ block: 'nearest' });
    } else if (action === 'read') {
      const id = /** @type {string} */ (button.dataset.id);
      const markRead = !(data.admin.read || {})[id];
      await db.ref('admin/read/' + id).set(markRead || null);
      (data.admin.read = data.admin.read || {})[id] = markRead || undefined;
      if (!markRead) delete data.admin.read[id];
      draw();
    } else if (action === 'del') {
      const id = /** @type {string} */ (button.dataset.id);
      if (!confirm('Delete this feedback for good?')) return;
      await db.ref('feedback/' + id).remove();
      await db.ref('admin/read/' + id).remove();
      delete data.feedback[id];
      draw();
    } else if (action === 'bf') {
      /** @type {HTMLButtonElement} */ (button).disabled = true;
      await backfill(backfillList());
      await load();
    } else if (action === 'clean') {
      /** @type {HTMLButtonElement} */ (button).disabled = true;
      await runCleanup();
      await load();
    } else if (action === 'tclose') {
      const code = /** @type {string} */ (button.dataset.c);
      const info = tableInfo(code, data.tables[code]);
      const warning = info.online
        ? `\n\n${info.online} ${info.online === 1 ? 'person is' : 'people are'} at this table right now; their phones will say the table was closed. A host still on version A.16 or older could bring it back until they reload.`
        : '';
      if (
        !confirm(`Close table ${code}? Its link stops working. Its summary and event log are kept.${warning}`)
      )
        return;
      await archiveAndRemove(code, 'closed');
      await load();
    } else if (action === 'pause') {
      const paused = data.cfg.pause === true;
      const question = paused
        ? 'Resume new tables? Anyone can start a table again.'
        : 'Pause new tables? Nobody can start a table, on any version, until you resume. Tables in progress carry on.';
      if (!confirm(question)) return;
      await db.ref('cfg/pause').set(paused ? null : true);
      await load();
    } else if (action === 'keys') {
      const required = data.cfg.keys === true;
      const question = required
        ? 'Stop requiring keys? Anyone can start a table again.'
        : hostKeys().length
          ? 'Require keys? Only browsers with a key can start tables, yours too; pages older than A.24 can’t start tables.'
          : 'No key exists yet: nobody could start a table, you included. Require keys anyway?';
      if (!confirm(question)) return;
      await db.ref('cfg/keys').set(required ? null : true);
      await load();
    } else if (action === 'kmake') {
      const name = /** @type {HTMLInputElement} */ ($('kname')).value.trim().slice(0, 40);
      if (!name) {
        alert('Type who the key is for first.');
        return;
      }
      const key = newHostKey();
      await db.ref('hk/' + key).set({ name, at: firebase.database.ServerValue.TIMESTAMP });
      lastMadeKey = key;
      await load();
    } else if (action === 'kcopy') {
      await navigator.clipboard.writeText(keyLink(/** @type {string} */ (button.dataset.k)));
      button.textContent = 'Copied';
    } else if (action === 'krevoke') {
      const key = /** @type {string} */ (button.dataset.k);
      const entry = hostKeys().find(listed => listed.key === key);
      if (
        !confirm(
          `Revoke the key for “${entry ? entry.name : key}”? Browsers with it can’t start new tables any more; tables already started carry on.`
        )
      )
        return;
      await db.ref('hk/' + key).remove();
      if (lastMadeKey === key) lastMadeKey = '';
      await load();
    } else if (action === 'me') {
      const exclude = !(data.admin.me || {})[/** @type {string} */ (myPlayerId)];
      await db.ref('admin/me/' + myPlayerId).set(exclude || null);
      await load();
    }
  } catch (error) {
    alert('That didn’t work: ' + /** @type {*} */ (error.message || error));
  }
}

document.addEventListener('click', event => {
  const button = /** @type {HTMLButtonElement|null} */ (
    /** @type {HTMLElement} */ (event.target).closest('[data-a]')
  );
  if (button && !button.disabled) handleAction(button);
});
document.addEventListener('change', event => {
  const input = /** @type {HTMLInputElement} */ (event.target);
  if (input.id === 'dsel' && /^\d{4}-\d\d-\d\d$/.test(input.value)) {
    selectedDay = input.value;
    openTable = '';
    draw();
  }
});
document.addEventListener('keydown', event => {
  const button = /** @type {HTMLElement|null} */ (
    /** @type {HTMLElement} */ (event.target).closest &&
      /** @type {HTMLElement} */ (event.target).closest('[role=button][data-a]')
  );
  if (button && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    handleAction(button);
  }
});
document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    data &&
    auth &&
    auth.currentUser &&
    now() - data.at > RELOAD_AFTER_MS
  )
    load();
});

// ---------------------------------------------------------------------------------------------------------------
// Start: the Firebase compat global (app, auth, database) is the page's only global
// ---------------------------------------------------------------------------------------------------------------

firebase = /** @type {*} */ (window).firebase;
if (!firebase || !firebase.auth) {
  showMain(
    '<div class="panel"><p class="msg">Couldn’t load Firebase — check the internet connection and reload.</p></div>'
  );
} else {
  firebase.initializeApp(FIREBASE_CONFIG);
  auth = firebase.auth();
  db = firebase.database();
  // test hook: lets the local tests point at a fake database
  const testHook = /** @type {*} */ (window).__adminTest;
  if (testHook) testHook(firebase);
  db.ref('.info/serverTimeOffset').on('value', (/** @type {*} */ snapshot) => {
    serverOffset = snapshot.val() || 0;
  });
  auth
    .getRedirectResult()
    .catch((/** @type {*} */ error) => signInView('Sign-in failed: ' + (error.message || error.code)));
  auth.onAuthStateChanged((/** @type {*} */ user) => {
    if (!user) {
      data = null;
      signInView();
      return;
    }
    $('who').textContent = user.email || '';
    $('out').hidden = $('refresh').hidden = false;
    showMain('<p class="note">Loading…</p>');
    load();
  });
}
