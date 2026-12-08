// @ts-check
/**
 * stats.js — what the game records for the admin page: anonymous stats (stats/…), the per-table event log
 * (t/<code>/log, A.14) and feedback (feedback/…). The paths and payloads are defined here once; admin.html reads
 * the same shapes.
 *
 * Players may add each stats entry once but never read, change or delete it (database.rules.json checks the fields,
 * sizes and the server time). Every write is fire-and-forget: errors are ignored, so a game never waits on them.
 *
 * Depends on: model/schema.js (log entry keys), version.js. Used by: the host's sync code, the feedback panel, admin.
 * Never put here: game rules or DOM code.
 */

import { toStored, LOG_ENTRY, FEEDBACK } from '../model/schema.js?v=A.16';
import { VERSION } from '../version.js?v=A.16';

/** A player id as the rules accept it ('p' + up to 12 lowercase letters or digits). */
export const PLAYER_ID_PATTERN = /^p[a-z0-9]{1,12}$/;

/**
 * @typedef {object} StatsSink
 * @property {*} db                          Firebase database, or null when not connected.
 * @property {() => object} serverTimestamp
 */

/**
 * Writes one stats entry, ignoring any error.
 * @param {StatsSink} sink
 * @param {string} path  Under stats/.
 * @param {*} value
 */
export function writeStat(sink, path, value) {
  try {
    if (sink.db)
      sink.db
        .ref('stats/' + path)
        .set(value)
        .catch(() => {});
  } catch (error) {
    // never let stats break a game
  }
}

/**
 * A fresh push id for this round's stats entry, or null when offline. Firebase makes the id on the phone.
 * @param {StatsSink} sink
 * @returns {string|null}
 */
export const newRoundStatsId = sink => (sink.db ? sink.db.ref('stats/rounds').push().key : null);

/**
 * The host dealt a round: stats/rounds/<id>/dealt. "Humans" are seats that aren't AI players.
 * @param {StatsSink} sink
 * @param {{roundStatsId: string, round: number, players: number, humans: number}} round
 * @param {string} tableCode
 */
export function recordRoundDealt(sink, { roundStatsId, round, players, humans }, tableCode) {
  writeStat(sink, 'rounds/' + roundStatsId + '/dealt', {
    at: sink.serverTimestamp(),
    code: tableCode,
    round,
    n: players,
    humans,
    ai: players - humans,
    v: VERSION,
  });
}

/**
 * The round finished: stats/rounds/<id>/done. A round dealt but never finished was abandoned.
 * @param {StatsSink} sink
 * @param {{roundStatsId: string, durationMs: number, players: number, humans: number, aiWon: boolean}} round
 */
export function recordRoundFinished(sink, { roundStatsId, durationMs, players, humans, aiWon }) {
  writeStat(sink, 'rounds/' + roundStatsId + '/done', {
    at: sink.serverTimestamp(),
    ms: durationMs,
    n: players,
    humans,
    ai: players - humans,
    aiWon,
    v: VERSION,
  });
}

/**
 * A table was created (written by its first host): stats/tables/<code>.
 * @param {StatsSink} sink
 * @param {string} tableCode
 */
export function recordTableCreated(sink, tableCode) {
  writeStat(sink, 'tables/' + tableCode, { at: sink.serverTimestamp(), v: VERSION });
}

/**
 * This phone's first visit ever (stats/players/<pid>) and first visit today (stats/visits/<UTC day>/<pid>). Each is
 * written once per phone, remembered in localStorage, because the rules refuse a second write anyway.
 * @param {StatsSink} sink
 * @param {string} playerId
 * @param {{get: (key: string) => string|null, set: (key: string, value: string) => void}} storage
 * @param {string} utcDay  e.g. '2026-12-05'.
 */
export function recordVisit(sink, playerId, storage, utcDay) {
  if (!PLAYER_ID_PATTERN.test(playerId)) return;
  /** @param {string} key @param {string} value */
  const remember = (key, value) => () => storage.set(key, value);
  try {
    if (storage.get('sl.st.p') !== '1') {
      sink.db
        .ref('stats/players/' + playerId)
        .set({ at: sink.serverTimestamp(), v: VERSION })
        .then(remember('sl.st.p', '1'), () => {});
    }
    if (storage.get('sl.st.d') !== utcDay) {
      sink.db
        .ref('stats/visits/' + utcDay + '/' + playerId)
        .set(sink.serverTimestamp())
        .then(remember('sl.st.d', utcDay), () => {});
    }
  } catch (error) {
    // never let stats break a game
  }
}

/**
 * Adds an entry to the table's event log (host only), in the stored format with the server's time.
 * @param {*} tableRef  t/<code>
 * @param {Object<string, *>} entry  Readable (see schema.LOG_ENTRY).
 * @param {() => object} serverTimestamp
 */
export function appendTableLog(tableRef, entry, serverTimestamp) {
  try {
    tableRef
      .child('log')
      .push({ ...toStored(entry, LOG_ENTRY), at: serverTimestamp() })
      .catch(() => {});
  } catch (error) {
    // never let the log break a game
  }
}

/**
 * The four-choice rating (A.16), in order. Thumbs and a heart, not faces: faces read as a mood about the result,
 * and the question is about the app.
 */
export const FEEDBACK_RATINGS = [
  { id: 'down', emoji: '👎', label: 'Needs work' },
  { id: 'ok', emoji: '👌', label: 'OK' },
  { id: 'up', emoji: '👍', label: 'Good' },
  { id: 'love', emoji: '❤️', label: 'Love it' },
];

/** Where feedback was given, so admin can see which placement works. */
export const FEEDBACK_SOURCES = {
  menu: 'Header button',
  round: 'Round end',
  champ: 'Champion screen',
  early: 'Match ended early',
};

/**
 * @typedef {object} Feedback  Readable (see schema.FEEDBACK).
 * @property {string} rating      One of FEEDBACK_RATINGS' ids.
 * @property {string} source      menu | round | champ | early
 * @property {string} [text]
 * @property {string} [name]
 * @property {string} tableCode   '' away from a table
 * @property {string} device      A short summary, never the full user agent.
 * @property {string} [gameId]
 * @property {number} [rounds]    Rounds finished this match.
 */

/**
 * Sends feedback (feedback/<push id>), with the page version and the server's time. Players can add entries but
 * never read, change or delete them.
 * @param {*} db
 * @param {Feedback} feedback
 * @param {() => object} serverTimestamp
 * @returns {Promise<void>}
 */
export function sendFeedback(db, feedback, serverTimestamp) {
  return db.ref('feedback').push({ ...toStored(feedback, FEEDBACK), v: VERSION, at: serverTimestamp() });
}
