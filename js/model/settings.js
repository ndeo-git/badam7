// @ts-check
/**
 * settings.js — the table settings: defaults, allowed values, game length, and the "≈ N rounds" estimate.
 *
 * Depends on: nothing. Used by: engine (rules that depend on settings), ui (settings screens), admin.
 * Never put here: localStorage, DOM or Firebase code. Callers read and write storage; this file only validates.
 */

/** @typedef {import('./schema.js').Settings} Settings */
/** @typedef {import('./schema.js').GameLength} GameLength */
/** @typedef {import('./schema.js').AiLevel} AiLevel */

/**
 * Every AI level a seat or the settings may hold, weakest first. 'hard' is the A.19 Hard (stored by older hosts, and
 * still a level in the simulator); 'expert' is the Monte Carlo AI. Validation uses this list, so both stay valid.
 */
export const AI_LEVELS = /** @type {AiLevel[]} */ (['easy', 'normal', 'hard', 'expert']);

/**
 * The levels a host can pick, weakest first (A.20). The public Hard is the 'expert' level: three levels people can tell
 * apart are clearer than four, and Expert beat the old Hard in every match test (docs/ai/hard-ai-simulation-results.md).
 */
export const PUBLIC_AI_LEVELS = /** @type {AiLevel[]} */ (['easy', 'normal', 'expert']);

/** How the levels are written on screen. Both Hards read "Hard": the old one is only ever played as the new one. */
export const AI_LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', hard: 'Hard', expert: 'Hard' };

/**
 * The public level a stored level stands for, which is also how it plays (A.20): a plain 'hard' seat, from a table
 * started before A.20 or added by an older host, is the public Hard, so an A.20 host plays it as 'expert'. The
 * internal 'hard' style stays as Expert's fallback (6+ players, too few deals in time) and in the simulator.
 * @param {AiLevel} level
 * @returns {AiLevel}
 */
export const publicAiLevel = level => (level === 'hard' ? 'expert' : level);

/**
 * Seat limits the engine accepts (A.21). No screen offers a choice: every table seats up to 8, and the lobby fills
 * as people come. Kept for open tables (later), where a host may want to cap the seats.
 */
export const PLAYER_LIMITS = [3, 4, 5, 6, 7, 8];

/**
 * Who may watch (A.21), in the order the buttons show: anyone with the link (the default, as before), or nobody
 * without a seat. "Anyone" (open tables, later) isn't a value yet.
 */
export const WATCHER_OPTIONS = /** @type {Array<'link'|'none'>} */ (['link', 'none']);

/** Tables from before A.21 have no limit stored: they keep the 8 seats they always had. */
export const OLD_TABLE_MAX_PLAYERS = 8;

/** AI think time choices, in seconds. */
export const THINK_SECONDS = [1, 2, 3, 4, 5];

/** Turn timer choices, in seconds; 0 = no timer. */
export const TIMER_SECONDS = [0, 15, 20, 30, 45, 60];

/**
 * A new table's settings. Hints on and the 30 s timer are the family's choice (A.2). A points limit of 50 is the
 * default length (Nikhil, 2026-12-16: a short match, about 3 rounds with 4 players); open-ended is one tap away.
 * @type {Settings}
 */
export const DEFAULT_SETTINGS = {
  hints: true,
  playersCanChangeHints: false,
  aiThinkSeconds: 2,
  turnTimerSeconds: 30,
  aiLevel: 'normal',
  length: { type: 'pts', value: 50 },
  maxPlayers: 8, // every table seats up to 8, as before A.21: the lobby fills as people come
  watchers: 'link',
  watchersChat: true,
  watcherNotices: true,
};

/** The game-length presets, in the order the buttons show them. */
export const LENGTH_PRESETS = /** @type {GameLength[]} */ ([
  { type: 'open', value: 0 },
  { type: 'rounds', value: 3 },
  { type: 'rounds', value: 5 },
  { type: 'rounds', value: 7 },
  { type: 'rounds', value: 10 },
  { type: 'pts', value: 100 },
  { type: 'pts', value: 150 },
  { type: 'pts', value: 200 },
  { type: 'pts', value: 300 },
]);

/** Custom game length: smallest, largest and the − / + step, per type. */
export const CUSTOM_LENGTH_RANGE = {
  rounds: { min: 1, max: 50, step: 1 },
  pts: { min: 50, max: 1000, step: 25 },
};

/**
 * Is this a game length the host may choose? Custom values outside the range are refused, not clamped: the screen
 * clamps what people type, so anything out of range here came from somewhere else.
 * @param {*} length
 * @returns {length is GameLength}
 */
export function isValidLength(length) {
  if (!length || typeof length !== 'object') return false;
  if (length.type === 'open') return true;
  const range = CUSTOM_LENGTH_RANGE[/** @type {'rounds'|'pts'} */ (length.type)];
  return !!range && Number.isInteger(length.value) && length.value >= range.min && length.value <= range.max;
}

/**
 * The table's settings with every missing field filled in from the defaults. Older tables were saved before some
 * settings existed, so nothing may assume a field is there.
 * @param {{settings?: Partial<Settings>}|null} gameState
 * @returns {Settings}
 */
export function settingsOf(gameState) {
  return {
    ...DEFAULT_SETTINGS,
    maxPlayers: OLD_TABLE_MAX_PLAYERS, // a table with no limit stored is older than A.21
    length: { type: 'open', value: 0 }, // a table with no length stored is older than A.10: it was open-ended
    ...((gameState && gameState.settings) || {}),
  };
}

/**
 * The game length in force: an unknown or out-of-range value (e.g. a custom length an older host wrote) counts as
 * open-ended, which is what an older host would play anyway.
 * @param {{settings?: Partial<Settings>}|null} gameState
 * @returns {GameLength}
 */
export function lengthOf(gameState) {
  const length = settingsOf(gameState).length;
  return isValidLength(length) ? length : { type: 'open', value: 0 };
}

/**
 * Words for a game length, used in the "Locked until this match ends (now …)" note.
 * @param {GameLength} length
 * @returns {string}
 */
export function lengthText(length) {
  if (length.type === 'rounds') return length.value + ' rounds';
  if (length.type === 'pts') return 'points limit ' + length.value;
  return 'open-ended';
}

/**
 * Settings remembered on the host's phone, checked field by field. The phone may hold anything (an older page's
 * values, a hand-edited value): each field is kept only if it's one of today's allowed values.
 * @param {*} saved  Already in readable form (see schema.SAVED_SETTINGS).
 * @returns {Partial<Settings>}
 */
export function validSavedSettings(saved) {
  /** @type {Partial<Settings>} */
  const valid = {};
  if (!saved || typeof saved !== 'object') return valid;
  if (typeof saved.hints === 'boolean') valid.hints = saved.hints;
  if (typeof saved.playersCanChangeHints === 'boolean')
    valid.playersCanChangeHints = saved.playersCanChangeHints;
  if (THINK_SECONDS.includes(saved.aiThinkSeconds)) valid.aiThinkSeconds = saved.aiThinkSeconds;
  if (TIMER_SECONDS.includes(saved.turnTimerSeconds)) valid.turnTimerSeconds = saved.turnTimerSeconds;
  if (AI_LEVELS.includes(saved.aiLevel)) valid.aiLevel = saved.aiLevel;
  if (WATCHER_OPTIONS.includes(saved.watchers)) valid.watchers = saved.watchers;
  if (typeof saved.watchersChat === 'boolean') valid.watchersChat = saved.watchersChat;
  if (typeof saved.watcherNotices === 'boolean') valid.watcherNotices = saved.watcherNotices;
  if (isValidLength(saved.length)) {
    valid.length = { type: saved.length.type, value: saved.length.type === 'open' ? 0 : saved.length.value };
  }
  return valid;
}

/**
 * Rounds until someone reaches a points limit: the median of simulated matches with Normal AI players, for limits
 * 50, 100 … 1000 and 3–8 players (node tests/ai-sim.js --estimate). Players can't read the stats, and the stats
 * don't record points per round yet, so this table stands in for family numbers.
 */
export const ROUNDS_ESTIMATE = {
  3: [4, 8, 12, 17, 21, 26, 30, 35, 40, 45, 50, 54, 59, 64, 69, 74, 78, 83, 88, 93],
  4: [3, 7, 11, 15, 20, 24, 28, 32, 37, 41, 45, 50, 54, 59, 63, 68, 73, 77, 81, 86],
  5: [3, 7, 10, 14, 18, 22, 26, 30, 34, 38, 42, 47, 51, 55, 59, 63, 67, 71, 75, 80],
  6: [3, 6, 10, 14, 17, 21, 25, 29, 33, 37, 41, 44, 48, 52, 56, 60, 64, 68, 72, 76],
  7: [3, 6, 9, 13, 17, 20, 24, 27, 31, 35, 38, 42, 46, 50, 53, 57, 61, 64, 68, 72],
  8: [3, 6, 9, 13, 16, 19, 23, 26, 30, 34, 37, 41, 44, 48, 51, 55, 59, 62, 66, 69],
};

/** The limits ROUNDS_ESTIMATE is measured at start at 50 and go up in steps of 50. */
const ESTIMATE_LIMIT_STEP = 50;

/**
 * About how many rounds a points-limit match lasts, interpolated between the measured limits.
 * @param {number} limit
 * @param {number} players  Clamped to the 3–8 the table covers.
 * @returns {number}  At least 1.
 */
export function estimateRounds(limit, players) {
  const table = ROUNDS_ESTIMATE[/** @type {3} */ (Math.min(8, Math.max(3, players)))];
  const position = Math.max(0, limit / ESTIMATE_LIMIT_STEP - 1);
  const index = Math.min(table.length - 2, Math.floor(position));
  const fraction = position - index;
  return Math.max(1, Math.round(table[index] + (table[index + 1] - table[index]) * fraction));
}

/**
 * The "≈ 14 rounds with 4 players" note next to a points limit. Before 3 people are seated the estimate assumes 4,
 * the family's usual table.
 * @param {number} limit
 * @param {number} seatedPlayers
 * @returns {string}
 */
export function estimateText(limit, seatedPlayers) {
  const players = seatedPlayers >= 3 ? seatedPlayers : 4;
  return `≈ ${estimateRounds(limit, players)} rounds with ${players} players`;
}
