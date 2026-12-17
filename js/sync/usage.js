// @ts-check
/**
 * usage.js — what the host measures for admin (A.23): the state writes of each round (count, size, and the
 * estimated download to every other phone at the table), and the 5-minute slot for the connection samples.
 *
 * It only counts; stats.js writes the results with the round's and the slot's stats entries. The estimate leaves out
 * presence, the host lease, the actions queue and Firebase's own protocol and TLS overhead, so admin labels it an
 * estimate.
 *
 * Depends on: nothing. Used by: sync/connection.js.
 * Never put here: Firebase or DOM code, or game rules.
 */

/** Connection samples are taken once per slot of this length. */
export const CONC_SLOT_MS = 5 * 60 * 1000;
/** How often the host checks whether a new slot has started. */
export const CONC_CHECK_MS = 60 * 1000;

const BYTES_PER_KB = 1024;
const encoder = typeof TextEncoder === 'function' ? new TextEncoder() : null;

/**
 * The 5-minute slot a time falls in: a whole number, used as the stats key (stats/conc/<slot>/<code>).
 * @param {number} time  Server time in ms.
 * @returns {number}
 */
export const concSlot = time => Math.floor(time / CONC_SLOT_MS);

/**
 * A string's size in UTF-8 bytes, as Firebase sends it (names, chat and Devanagari take more than one byte a letter).
 * @param {string} text
 * @returns {number}
 */
export const utf8Bytes = text => (encoder ? encoder.encode(text).length : text.length);

/**
 * @typedef {object} RoundUsage
 * @property {string} roundStatsId  The round being measured: only this phone's own deal is measured, so a round it
 *   took over halfway isn't reported as a small one.
 * @property {number} writes
 * @property {number} bytesWritten
 * @property {number} bytesDownloaded  Each write × the other phones online at that moment.
 * @property {number} chatBytesDownloaded  The part caused by chat and reactions.
 */

/** @type {RoundUsage|null} */
let current = null;

/**
 * The host dealt a round: start counting from zero.
 * @param {string} roundStatsId
 */
export function startRoundUsage(roundStatsId) {
  current = { roundStatsId, writes: 0, bytesWritten: 0, bytesDownloaded: 0, chatBytesDownloaded: 0 };
}

/**
 * One state write during the round.
 * @param {number} bytes
 * @param {number} listeners  The other phones online at the table, which each download the whole state.
 * @param {boolean} isChat     Written for a chat message or reaction.
 */
export function noteStateWrite(bytes, listeners, isChat) {
  if (!current) return;
  const downloaded = bytes * Math.max(0, listeners);
  current.writes++;
  current.bytesWritten += bytes;
  current.bytesDownloaded += downloaded;
  if (isChat) current.chatBytesDownloaded += downloaded;
}

/** @param {number} bytes @returns {number} KB to one decimal. */
const kb = bytes => Math.round((bytes / BYTES_PER_KB) * 10) / 10;

/**
 * The finished round's numbers in the stored stats form ({w, kb, dl, chat}), or null if this phone didn't deal it
 * (a host that took over mid-round), and stops counting.
 * @param {string} roundStatsId
 * @returns {{w: number, kb: number, dl: number, chat: number}|null}
 */
export function finishRoundUsage(roundStatsId) {
  const usage = current;
  current = null;
  if (!usage || usage.roundStatsId !== roundStatsId) return null;
  return {
    w: usage.writes,
    kb: kb(usage.bytesWritten),
    dl: kb(usage.bytesDownloaded),
    chat: kb(usage.chatBytesDownloaded),
  };
}
