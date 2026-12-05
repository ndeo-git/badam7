// @ts-check
/**
 * game-views.js — each game's own drawing for the middle of the table, by game id (see js/games/<id>/view.js).
 * Everything else on screen is shared by all games.
 *
 * Depends on: session.js, each game's view. Never put here: game rules.
 */

import { session } from '../session.js?v=A.15';
import * as badam7View from '../games/badam7/view.js?v=A.15';

/** @type {Object<string, {centerHtml: (state: import('../model/schema.js').GameState) => string}>} */
const VIEWS = { badam7: badam7View };

/** The view of the table's game (Badam 7 for tables that don't say). */
export const gameView = () => VIEWS[session.gameId] || VIEWS.badam7;
