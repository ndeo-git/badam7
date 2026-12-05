// @ts-check
/**
 * index.js — the games this app can run, by id. A table stores its game id at t/<code>/game; tables without one
 * (every table before the multi-game interface) are Badam 7.
 *
 * Depends on: each game module. Never put here: game rules.
 */

import { badam7 } from './badam7/index.js?v=A.15';

/** @type {Object<string, import('../engine/game.js').GameModule>} */
export const GAMES = { badam7 };

/** The game of tables that don't say. */
export const DEFAULT_GAME_ID = 'badam7';

/**
 * The game module for a stored id; an unknown id (written by a newer page) falls back to the default, so this page
 * still opens the table rather than breaking.
 * @param {*} id
 */
export const gameFor = id => GAMES[/** @type {string} */ (id)] || GAMES[DEFAULT_GAME_ID];
