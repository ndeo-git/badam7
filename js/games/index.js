// @ts-check
/**
 * index.js — the games this app can run, by id. A table stores its game id at t/<code>/game; tables without one
 * (every table before the multi-game interface) are Badam 7. An id this page doesn't know (a game added by a newer
 * page) is never played as another game: the page asks to be reloaded instead.
 *
 * Depends on: each game module. Never put here: game rules.
 */

import { badam7 } from './badam7/index.js?v=A.18';

/** @type {Object<string, import('../engine/game.js').GameModule>} */
export const GAMES = { badam7 };

/** The game of tables that don't say. */
export const DEFAULT_GAME_ID = 'badam7';

/** @param {*} id @returns {boolean} No id at all: the table is from before the interface (Badam 7). */
const isMissing = id => id === null || id === undefined || id === '';

/**
 * Can this page run the table's game? A missing id can (Badam 7); an id from a newer page can't.
 * @param {*} id
 */
export const isKnownGame = id => isMissing(id) || Object.prototype.hasOwnProperty.call(GAMES, id);

/**
 * The game module for a stored id: Badam 7 when there's none. Callers check isKnownGame first; an unknown id gets
 * the default here only so that nothing crashes, never to play the table.
 * @param {*} id
 */
export const gameFor = id =>
  isMissing(id) ? GAMES[DEFAULT_GAME_ID] : GAMES[/** @type {string} */ (id)] || GAMES[DEFAULT_GAME_ID];
