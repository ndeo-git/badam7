// @ts-check
/**
 * game.js — the game-module interface. The engine runs any card game that implements it; everything else
 * (tables, lobby, host takeover, presence, chat and reactions, sounds, the round and champion shows, stats and
 * admin, match length and tie-breaks, the AI framework) stays the same for every game.
 *
 * A game lives in its own folder, js/games/<id>/, and is listed in js/games/index.js. Badam 7 is the first one
 * (js/games/badam7/). ARCHITECTURE.md sketches how a trick-taking game would plug in.
 *
 * Depends on: nothing (types only). Never put here: one game's rules.
 */

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').Card} Card */
/** @typedef {import('../model/schema.js').AiStyle} AiStyle */
/** @typedef {import('./round.js').EngineEnv} EngineEnv */

/**
 * @typedef {object} GameModule
 * @property {string} id                 Stored at t/<code>/game; tables without one are 'badam7'.
 * @property {string} name               As shown to people.
 * @property {{min: number, max: number}} players  Seats needed to deal.
 *
 * Dealing
 * @property {(random: () => number) => Card[]} newDeck              A shuffled deck for this game.
 * @property {(deck: Card[], players: number) => Card[][]} dealHands
 * @property {(gameState: GameState) => number} firstTurn             Who plays first.
 * @property {(gameState: GameState) => string} openingText           The end of the deal line: " opens with 7♥".
 * @property {(gameState: GameState) => void} clearBoard              The game's own table (piles, a trick …); the
 *   engine clears hands, history and calls itself.
 *
 * Playing
 * @property {(gameState: GameState, seat: number) => Card[]} legalMoves   Empty = the seat must pass.
 * @property {(gameState: GameState, seat: number, card: Card) => boolean} playCard  Takes a held, legal card from
 *   the hand and puts it on the table; false (and nothing changed) otherwise.
 * @property {(gameState: GameState, seat: number) => number} [nextSeat]  Who plays after `seat` (default: the next
 *   seat; a trick-taking game gives the lead to the trick's winner).
 * @property {(gameState: GameState, seat: number) => number} roundWinner  After `seat` played: the round's winner,
 *   or -1 when the round goes on.
 * @property {(gameState: GameState) => number[]} roundPoints          Points each seat scores for the round (the
 *   match is won on the lowest total).
 * @property {(gameState: GameState, env: EngineEnv) => void} updateCalls  Game notices that follow from the state
 *   (Badam 7: Sure / Not-sure). Runs after every play and when a new host takes over.
 *
 * AI
 * @property {{pick: (style: AiStyle, gameState: GameState, seat: number, random: () => number, now?: () => number) => Card|null}} ai
 *   The card an AI plays (or null: pass). It must use only what the seat may see.
 *
 * Settings
 * @property {Object<string, *>} settings  The game's own settings and their defaults (none for Badam 7 yet).
 *
 * Chat
 * @property {string[]} [phrases]  Ids of the game's own quick phrases for the 💬 tray (A.25), after the common ones.
 *   Ids only: the wording lives in the UI (ui/chat.js), so the personality layer can change it.
 */

export {};
