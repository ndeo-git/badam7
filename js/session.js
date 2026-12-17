// @ts-check
/**
 * session.js — this phone's view of the table while the page is open: who I am, the game state I draw, whether I'm
 * the host, who is online. One shared object, so the sync and UI modules read the same values; nothing here is
 * stored anywhere.
 *
 * Depends on: storage.js. Never put here: functions with behaviour (they live in sync/ and ui/).
 */

import { storage, loadPlayerId } from './storage.js?v=A.23';

/** @typedef {import('./model/schema.js').GameState} GameState */

export const session = {
  /** This phone's player id (also the key of its seat). */
  playerId: loadPlayerId(Math.random),
  /** The name typed at the top. */
  nick: storage.get('sl.nick') || '',
  /** The table code from the link, '' on the landing page. */
  tableCode: '',
  /** @type {GameState|null} What this phone draws. On the host it's the working copy the engine changes. */
  gameState: null,
  /** @type {GameState|null} The latest state from Firebase (the host keeps it to step down to). */
  remoteState: null,
  /** This phone runs the engine and writes the state. */
  isHost: false,
  /** A state has arrived (or this phone hosts): effects and sounds may play from now on, not for old news. */
  hasState: false,
  /**
   * This phone opened the table as its creator and its first lease check hasn't answered yet (A.18). Until it does,
   * the screen shows no panel: it can't yet tell the host's setup screen or lobby from a guest's lobby.
   */
  awaitingLease: false,
  /** @type {Set<string>} Player ids online at the table. */
  online: new Set(),
  /** @type {Object<string, {nick?: string, v?: number, ver?: string, at?: number}>} Presence per player id. */
  presence: {},
  /** The first presence snapshot has arrived (A.21): join notices start from what it shows, never for it. */
  presenceLoaded: false,
  /** @type {Object<string, number>} When each player was last seen going offline (this phone's clock), for "reconnecting…". */
  wentOffline: {},
  /** The admin closed this table (A.17): stop everything. */
  closed: false,
  /** @type {string|null} A tap sent to the host and not yet confirmed: the card code, or 'pass'. */
  pendingTap: null,
  /** Server time (the phone's clock corrected by Firebase's offset); replaced once connected. */
  serverNow: () => Date.now(),
  /** Firebase handles, set when the table opens. */
  db: /** @type {*} */ (null),
  tableRef: /** @type {*} */ (null),
  hostRef: /** @type {*} */ (null),
  actionsRef: /** @type {*} */ (null),
  /** The table's game (t/<code>/game); tables without one are Badam 7. */
  gameId: 'badam7',
  /** Newer version found by the host's update check ('' = none). */
  newVersion: '',
  /** The host key this phone started the table with (A.24; '' = none), for the table's stats. */
  hostKeyUsed: '',
};

/** @returns {number} Server time in ms. */
export const now = () => session.serverNow();
