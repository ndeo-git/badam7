// @ts-check
/**
 * table.js — one table's data in Firebase, t/<code>:
 *   state   the whole game state as a JSON string (a string on purpose, so Firebase can't mangle arrays or nulls),
 *           in the stored format (see model/schema.js); written only by the host
 *   acts    the actions queue: players push {k, t, d, nick}; only the host reads and deletes them
 *   online  presence per player {nick, v, ver, at}, removed by Firebase when the phone disconnects
 *   host    the host lease (see host.js)
 *   own     the creator's "I'm back" ping (A.13)
 *   log     the event log for the admin (see stats.js)
 *
 * Depends on: model/schema.js, version.js. Used by: the page's sync code.
 * Never put here: game rules or DOM code.
 */

import { toStored, ACTION } from '../model/schema.js?v=A.25';
import { VERSION, PAGE_PROTOCOL } from '../version.js?v=A.25';

/** A table nobody has touched for this long counts as closed (except for its creator, who may reopen it). */
export const TABLE_CLOSED_AFTER_MS = 12 * 3600e3;

/** Table codes: up to 12 lowercase letters and digits. */
const TABLE_CODE_LENGTH = 12;

/**
 * The table code from the page address (?t=…), cleaned up: anything else in the link is ignored.
 * @param {string} search  location.search
 * @returns {string}  '' when there is none.
 */
export function tableCodeFrom(search) {
  return (new URLSearchParams(search).get('t') || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, TABLE_CODE_LENGTH);
}

/**
 * A new random table code (the link changes with it).
 * @param {() => number} random
 */
export const newTableCode = random => random().toString(36).slice(2, 8);

/**
 * The Firebase references of one table.
 * @param {*} db
 * @param {string} code
 */
export function tableRefs(db, code) {
  const table = db.ref('t/' + code);
  return {
    table,
    host: table.child('host'),
    actions: table.child('acts'),
    state: table.child('state'),
    online: table.child('online'),
  };
}

/**
 * Reads the stored state string. Anything that isn't a well-formed state (no seats array) counts as no state.
 * @param {*} value  What Firebase holds at t/<code>/state.
 * @returns {*}  The stored-format state, or null.
 */
export function parseStoredState(value) {
  let state = null;
  try {
    state = typeof value === 'string' ? JSON.parse(value) : null;
  } catch (error) {
    // a broken string counts as no state
  }
  if (state && !Array.isArray(state.seats)) state = null;
  return state;
}

/**
 * Writes the state (host only), as one JSON string. The caller stringifies it, so it can measure the size (A.23).
 * @param {*} tableRef
 * @param {string} stateJson  JSON.stringify of the stored state.
 * @returns {Promise<void>}
 */
export const writeStoredState = (tableRef, stateJson) => tableRef.child('state').set(stateJson);

/**
 * Announces this phone at the table: name, page protocol and version (the host passes for pages without a Pass
 * button, and names players on older pages). Firebase removes it when the phone disconnects.
 * @param {*} tableRef
 * @param {string} playerId
 * @param {string} nick
 * @param {() => object} serverTimestamp
 * @returns {Promise<void>}  Refused when the rules refuse it (A.24: a new table while paused, or without a key).
 */
export function announcePresence(tableRef, playerId, nick, serverTimestamp) {
  const me = tableRef.child('online/' + playerId);
  me.onDisconnect().remove();
  return me.set({ nick: nick || '', v: PAGE_PROTOCOL, ver: VERSION, at: serverTimestamp() });
}

/**
 * Sends a request to the host through the actions queue.
 * @param {*} actionsRef
 * @param {{playerId: string, type: string, data: Object<string, *>, nick: string}} action  Readable.
 * @returns {Promise<void>}
 */
export const sendAction = (actionsRef, action) => actionsRef.push(toStored(action, ACTION));
