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

import { toStored, LOG_ENTRY, FEEDBACK } from '../model/schema.js?v=A.24';
import { VERSION } from '../version.js?v=A.24';

/** A player id as the rules accept it ('p' + up to 12 lowercase letters or digits). */
export const PLAYER_ID_PATTERN = /^p[a-z0-9]{1,12}$/;

/** A host key as the rules accept it (A.24): 10 lowercase letters or digits. */
export const HOST_KEY_PATTERN = /^[a-z0-9]{10}$/;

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

/** The rules' ceilings for the bandwidth fields: a runaway count is clamped rather than losing the round's entry. */
const USAGE_LIMITS = { w: 100000, kb: 1000000, dl: 10000000, chat: 10000000 };

/**
 * The round finished: stats/rounds/<id>/done. A round dealt but never finished was abandoned. Since A.23 the host
 * that dealt it adds what the round's state writes cost (usage.js): writes, KB written, KB downloaded (estimated),
 * and the chat's share.
 * @param {StatsSink} sink
 * @param {{roundStatsId: string, durationMs: number, players: number, humans: number, aiWon: boolean}} round
 * @param {{w: number, kb: number, dl: number, chat: number}|null} [usage]
 */
export function recordRoundFinished(sink, { roundStatsId, durationMs, players, humans, aiWon }, usage) {
  /** @type {Object<string, *>} */
  const entry = {
    at: sink.serverTimestamp(),
    ms: durationMs,
    n: players,
    humans,
    ai: players - humans,
    aiWon,
    v: VERSION,
  };
  if (usage) {
    for (const key of /** @type {('w'|'kb'|'dl'|'chat')[]} */ (Object.keys(USAGE_LIMITS)))
      entry[key] = Math.max(0, Math.min(USAGE_LIMITS[key], usage[key]));
  }
  writeStat(sink, 'rounds/' + roundStatsId + '/done', entry);
}

/**
 * How many phones are at this table (A.23), once per 5-minute slot while a phone hosts it: stats/conc/<slot>/<code>.
 * Admin adds up the tables in each slot for the peak.
 * @param {StatsSink} sink
 * @param {number} slot  usage.concSlot(server time).
 * @param {string} tableCode
 * @param {number} phones  Players and watchers online, the host included.
 */
export function recordConcurrency(sink, slot, tableCode, phones) {
  writeStat(sink, 'conc/' + slot + '/' + tableCode, {
    n: Math.max(0, Math.min(200, Math.round(phones))),
    at: sink.serverTimestamp(),
  });
}

/**
 * A table was created (written by its first host): stats/tables/<code>. Since A.23 it names the creator (h), so admin
 * can split tables by who started them even after a hand-off or a cleanup; since A.24 the host key it was started
 * with (k), so admin can count tables per key (stats are admin-only to read, so the key stays private).
 * @param {StatsSink} sink
 * @param {string} tableCode
 * @param {string} creatorId  The creating phone's player id; left out if the rules wouldn't accept it.
 * @param {string} [hostKey]  The key the table was started with ('' or missing: none, keys weren't required).
 */
export function recordTableCreated(sink, tableCode, creatorId, hostKey) {
  /** @type {Object<string, *>} */
  const entry = { at: sink.serverTimestamp(), v: VERSION };
  if (PLAYER_ID_PATTERN.test(creatorId)) entry.h = creatorId;
  if (hostKey && HOST_KEY_PATTERN.test(hostKey)) entry.k = hostKey;
  writeStat(sink, 'tables/' + tableCode, entry);
}

/**
 * This phone opened this table (A.23): stats/seen/<code>/<pid>, seated or watching. Write-once: a later visit's
 * write is refused by the rules and ignored, so the first visit's time stays.
 * @param {StatsSink} sink
 * @param {string} tableCode
 * @param {string} playerId
 */
export function recordSeenAtTable(sink, tableCode, playerId) {
  if (!PLAYER_ID_PATTERN.test(playerId)) return;
  writeStat(sink, 'seen/' + tableCode + '/' + playerId, sink.serverTimestamp());
}

/**
 * A match's first deal (A.23): stats/matches/<id>/start. No names: only the length chosen and the seats.
 * @param {StatsSink} sink
 * @param {{matchStatsId: string, length: {type: string, value: number}, players: number, humans: number}} match
 * @param {string} tableCode
 */
export function recordMatchStarted(sink, { matchStatsId, length, players, humans }, tableCode) {
  writeStat(sink, 'matches/' + matchStatsId + '/start', {
    at: sink.serverTimestamp(),
    code: tableCode,
    len: length.type,
    lv: length.value || 0,
    n: players,
    humans,
    ai: players - humans,
    v: VERSION,
  });
}

/**
 * The match ended (A.23): stats/matches/<id>/end. how: 'won' (a champion) or 'early' (the host ended it).
 * @param {StatsSink} sink
 * @param {{matchStatsId: string, how: string, finishedRounds: number, championIsAI: boolean, tieBreak: string}} match
 */
export function recordMatchFinished(sink, { matchStatsId, how, finishedRounds, championIsAI, tieBreak }) {
  writeStat(sink, 'matches/' + matchStatsId + '/end', {
    at: sink.serverTimestamp(),
    how,
    rd: finishedRounds,
    bot: championIsAI,
    tb: tieBreak,
    v: VERSION,
  });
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
