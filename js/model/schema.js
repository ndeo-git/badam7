// @ts-check
/**
 * schema.js — the shape of everything the game stores, and THE one mapping between stored keys and in-code names.
 *
 * The game state is saved in Firebase as a JSON string with short keys (mv, rs, k, m.rp …). Older pages read and
 * write those keys, so they never change. The code works with readable names instead (moveCount, roundStats,
 * playerId, record.roundPoints …). fromStored() and toStored() translate between the two at the edges: when the
 * state is read from Firebase and when it is written back. Keys this page doesn't know (written by a newer or older
 * page) pass through untouched in both directions, so nothing is ever lost.
 *
 * Depends on: nothing. Used by: engine (types only), sync (reading and writing), admin.
 * Never put here: game rules, Firebase calls, DOM code.
 */

// ---------------------------------------------------------------------------------------------------------------
// Types (JSDoc only; nothing here is compiled)
// ---------------------------------------------------------------------------------------------------------------

/** @typedef {'S'|'H'|'C'|'D'} Suit */
/** @typedef {string} Card  A card code: rank then suit, e.g. '7H', '13S' (king of spades), '1D' (ace of diamonds). */
/** @typedef {[number, number]} PileRange  Lowest and highest rank on a suit's pile; a pile starts at [7, 7]. */
/** @typedef {{S: PileRange|null, H: PileRange|null, C: PileRange|null, D: PileRange|null}} Piles */
/** @typedef {'easy'|'normal'|'hard'|'expert'} AiLevel */
/** @typedef {'easy'|'normal'|'hard'|'expert'|'classic'} AiStyle  'classic' only plays for away or timed-out people. */
/** @typedef {{type: 'open'|'rounds'|'pts', value: number}} GameLength */

/**
 * @typedef {object} Settings  The table's settings, chosen by the host.
 * @property {boolean} hints                  Playable cards glow on your turn.
 * @property {boolean} playersCanChangeHints  Each player may override hints for themselves.
 * @property {number} aiThinkSeconds          How long AI players wait before playing.
 * @property {number} turnTimerSeconds        0 = no timer.
 * @property {AiLevel} aiLevel                The last AI level the host picked (pre-selected next time; older hosts play it).
 * @property {GameLength} length              Open-ended, a number of rounds, or a points limit.
 * @property {number} maxPlayers              Seats at the table, AI players included (A.21; 8 for older tables).
 * @property {'link'|'none'} watchers         Who may watch (A.21): anyone with the link, or nobody ('any' comes with open tables).
 * @property {boolean} watchersChat            Watchers may chat and react (A.21; as before).
 * @property {boolean} watcherNotices          Notices and the host's chime when someone watches or asks to join (A.21).
 */

/** @typedef {{roundsWon: number, roundPoints: number[]}} SeatRecord  This match: rounds won, points left per finished round. */

/**
 * @typedef {object} Seat
 * @property {string} playerId       The person's random id (localStorage 'sl.pid'), or 'bot…' for an AI player.
 * @property {string} name
 * @property {boolean} [isAI]
 * @property {AiLevel} [aiLevel]     An AI player's own level (since A.8).
 * @property {string} [seatId]       Stable id of the seat for the whole match (sudden death and prompts refer to it).
 * @property {SeatRecord} [record]
 * @property {{playerId: string, name: string}} [formerPlayer]  Who sat here before leaving mid-match (gets it back on return).
 */

/** @typedef {{seat: number, card?: Card, isPass?: boolean, autoReason?: 'time'|'away'|'old'}} Move */
/**
 * A chat message. playerId (A.25) says who sent it, so new pages show it at the sender's seat (older hosts leave it
 * out: new pages then match the author's name to a seat). phrase (A.25) is the id of a quick phrase from the 💬 tray,
 * so a later phrase bank can show it in the reader's own words; the text is always there for older pages.
 * @typedef {{author: string, text: string, at: number, playerId?: string, phrase?: string}} ChatMessage
 */
/** @typedef {{id: string, playerId?: string, author: string, emoji: string, at?: number}} Reaction */
/** @typedef {{call: 'sure'|'unsure', cardsLeft: number}} Call */
/** @typedef {{id: string, seat: number, call: 'sure'|'unsure', cardsLeft: number, outOfTurn: boolean, at: number}} Announcement */
/** @typedef {{id: string, round: number, dealtAt: number}} RoundStats */
/** @typedef {{playerId: string, name: string, isAI: boolean, total: number, roundsWon: number, averagePoints: number|null, worstRound: number|null}} StandingRow */
/** @typedef {{id: string, round: number, how: 'won'|'early', tieBreak: string, finishedRounds: number, length: GameLength, standings: StandingRow[]}} MatchOver */
/** @typedef {{id: string, type: 'join'|'left'|'back', playerId?: string, seatId?: string, name: string}} HostQuestion  'back': the same name on another device (A.17). */
/** @typedef {{playerId: string, name: string, atHighestTotal?: boolean, seatId?: string, record?: SeatRecord, score?: number}} WaitingSeat */
/** @typedef {{name: string, score: number, record: SeatRecord, seatId: string}} RemovedSeat */
/** @typedef {{round: number, limit: number, busters: {seatId: string, playerId: string, name: string, total: number}[]}} LimitBust */

/**
 * @typedef {object} GameState  Everything about one table. Written only by the host; every phone draws from it.
 * Older tables may lack the newer fields, so code must default them.
 * @property {'lobby'|'play'|'over'} phase
 * @property {Seat[]} seats
 * @property {Card[][]} hands             One hand per seat (hidden only by the UI: honor system).
 * @property {Piles} piles
 * @property {number} turn                Seat whose turn it is.
 * @property {number} turnStartsAt        Server time the turn starts; can be in the future while a move settles.
 * @property {boolean} isFirstMove        Until 7♥ is down, only 7♥ may be played.
 * @property {Move|null} lastMove
 * @property {string} statusLine          The "Recent" line.
 * @property {number[]} scores            Running totals, one per seat.
 * @property {number[]} lastRoundPoints
 * @property {number} round               Rounds dealt (restarts at a new game).
 * @property {Object<string, Card>} lastCardBySeat
 * @property {Move[]} history             The last 8 moves. Never use its length to spot a new move: use moveCount.
 * @property {ChatMessage[]} chat
 * @property {Reaction|null} reaction     The latest reaction alone (kept for pages before A.4).
 * @property {Reaction[]} [reactions]     The last 8 reactions.
 * @property {string} hostName
 * @property {Announcement[]} announcements  The last 8 Sure / Not-sure calls.
 * @property {Announcement|null} [announcement]  The latest alone (kept for pages before A.5).
 * @property {Object<string, Call>} [calls]  The current call per seat.
 * @property {number} moveCount           Counts every play and pass.
 * @property {Settings} settings
 * @property {number} [updatedAt]
 * @property {RoundStats|null} [roundStats]
 * @property {number} [finishedRounds]    Finished rounds this match.
 * @property {string[]|null} [suddenDeathSeats]
 * @property {number} [suddenDeathRound]
 * @property {MatchOver|null} [matchOver]
 * @property {string|null} [matchStatsId]  This match's stats id (A.23), from its first deal until it ends.
 * @property {HostQuestion[]} [hostQuestions]
 * @property {WaitingSeat[]} [waitingSeats]   People seated at the next deal.
 * @property {Object<string, RemovedSeat>} [removedSeats]  Seats removed mid-match, by player id.
 * @property {boolean} [settingUp]        The host is on the setup screen.
 * @property {LimitBust|null} [limitBust]
 * @property {string} [creatorId]         The table's creator; gets the table back after a stand-in.
 * @property {string} [creatorName]
 * @property {string} [hostId]
 * @property {number} [winner]
 * @property {*} [seq]                    Unused, kept for old tables.
 * @property {string} [tableName]        The host's name for the table (A.21): lobby, invite, page title, admin.
 * @property {string[]} [muted]           Watchers the host muted (A.21): their chat and reactions are dropped.
 * @property {string[]} [joinAsked]       Who asked to join while the table had no watchers (A.21): once per table.
 */

// ---------------------------------------------------------------------------------------------------------------
// The mapping: stored key → in-code name. A string is a plain rename; [name, spec] also maps what's inside.
// {items: spec} maps every element of an array, {values: spec} every value of an object keyed by id.
// $level: [old key, marker key] stores an AI level so that pages before A.20 can read it (see EXPERT_FOR_OLD_PAGES).
// ---------------------------------------------------------------------------------------------------------------

/**
 * Expert for pages before A.20, which know only easy / normal / hard: an Expert level is stored as 'hard' in the field
 * they read, with 'expert' in a marker key beside it that only A.20 and later read. So an older host plays an Expert
 * seat as Hard and older phones show "Hard". The marker counts only while the old field still says 'hard', so a level
 * an older host sets later wins (an older page keeps the marker, as it keeps every key it doesn't know).
 */
const EXPERT_FOR_OLD_PAGES = { level: 'expert', storedAs: 'hard' };

const GAME_LENGTH = { t: 'type', v: 'value' };
const SETTINGS = {
  hints: 'hints',
  hintOv: 'playersCanChangeHints',
  think: 'aiThinkSeconds',
  timer: 'turnTimerSeconds',
  ai: 'aiLevel',
  len: ['length', GAME_LENGTH],
  $level: ['ai', 'aix'],
  max: 'maxPlayers',
  wch: 'watchers',
  wcr: 'watchersChat',
  wnt: 'watcherNotices',
};
const SEAT_RECORD = { w: 'roundsWon', rp: 'roundPoints' };
const SEAT = {
  k: 'playerId',
  name: 'name',
  bot: 'isAI',
  lvl: 'aiLevel',
  $level: ['lvl', 'lvx'],
  sid: 'seatId',
  m: ['record', SEAT_RECORD],
  was: ['formerPlayer', { k: 'playerId', name: 'name' }],
};
const MOVE = { i: 'seat', c: 'card', pass: 'isPass', auto: 'autoReason' };
const CHAT_MESSAGE = { w: 'author', t: 'text', at: 'at', k: 'playerId', q: 'phrase' };
const REACTION = { id: 'id', k: 'playerId', w: 'author', e: 'emoji', at: 'at' };
const CALL = { s: 'call', n: 'cardsLeft' };
const ANNOUNCEMENT = { id: 'id', i: 'seat', s: 'call', n: 'cardsLeft', now: 'outOfTurn', at: 'at' };
const ROUND_STATS = { id: 'id', r: 'round', at: 'dealtAt' };
const STANDING_ROW = {
  k: 'playerId',
  name: 'name',
  bot: 'isAI',
  total: 'total',
  w: 'roundsWon',
  avg: 'averagePoints',
  worst: 'worstRound',
};
const MATCH_OVER = {
  id: 'id',
  r: 'round',
  how: 'how',
  tb: 'tieBreak',
  fr: 'finishedRounds',
  len: ['length', GAME_LENGTH],
  rows: ['standings', { items: STANDING_ROW }],
};
const HOST_QUESTION = { id: 'id', t: 'type', k: 'playerId', sid: 'seatId', name: 'name' };
const WAITING_SEAT = {
  k: 'playerId',
  name: 'name',
  hi: 'atHighestTotal',
  sid: 'seatId',
  m: ['record', SEAT_RECORD],
  score: 'score',
};
const REMOVED_SEAT = { name: 'name', score: 'score', m: ['record', SEAT_RECORD], sid: 'seatId' };
const LIMIT_BUST = {
  r: 'round',
  v: 'limit',
  l: ['busters', { items: { sid: 'seatId', k: 'playerId', name: 'name', t: 'total' } }],
};

/** The game state, t/<code>/state. */
export const GAME_STATE = {
  phase: 'phase',
  seats: ['seats', { items: SEAT }],
  hands: 'hands',
  rows: 'piles',
  turn: 'turn',
  turnAt: 'turnStartsAt',
  first: 'isFirstMove',
  last: ['lastMove', MOVE],
  log: 'statusLine',
  scores: 'scores',
  lastPts: 'lastRoundPoints',
  round: 'round',
  lastBy: 'lastCardBySeat',
  hist: ['history', { items: MOVE }],
  seq: 'seq',
  chat: ['chat', { items: CHAT_MESSAGE }],
  rx: ['reaction', REACTION],
  rxs: ['reactions', { items: REACTION }],
  host: 'hostName',
  anns: ['announcements', { items: ANNOUNCEMENT }],
  ann: ['announcement', ANNOUNCEMENT],
  decl: ['calls', { values: CALL }],
  mv: 'moveCount',
  set: ['settings', SETTINGS],
  upd: 'updatedAt',
  rs: ['roundStats', ROUND_STATS],
  fr: 'finishedRounds',
  sd: 'suddenDeathSeats',
  sdr: 'suddenDeathRound',
  mo: ['matchOver', MATCH_OVER],
  msid: 'matchStatsId',
  asks: ['hostQuestions', { items: HOST_QUESTION }],
  wait: ['waitingSeats', { items: WAITING_SEAT }],
  gone: ['removedSeats', { values: REMOVED_SEAT }],
  setup: 'settingUp',
  bust: ['limitBust', LIMIT_BUST],
  owner: 'creatorId',
  ownN: 'creatorName',
  hostK: 'hostId',
  winner: 'winner',
  tn: 'tableName',
  mut: 'muted',
  jn: 'joinAsked',
};

/** One request in the actions queue, t/<code>/acts: {k: player id, t: type, d: data, nick}. */
export const ACTION_DATA = {
  c: 'card',
  n: 'moveNumber',
  text: 'text',
  q: 'phrase',
  e: 'emoji',
  id: 'id',
  nick: 'nick',
};
export const ACTION = { k: 'playerId', t: 'type', d: ['data', ACTION_DATA], nick: 'nick' };

/** The game length on its own (settings, log entries). */
export { GAME_LENGTH };

/**
 * The summary kept when a table is archived (A.17): archive/<code>/<push id> = {s: summary, log: the table's event
 * log as it was (LOG_ENTRY keys), at: when}. Used by the admin's Day view and, later, replays and AI research.
 */
export const ARCHIVE_SUMMARY = {
  cr: 'createdAt',
  la: 'lastActivityAt',
  st: 'endState',
  rd: 'rounds',
  fr: 'finishedRounds',
  hu: 'humans',
  ai: 'aiPlayers',
  n: 'names',
  v: 'version',
  g: 'gameId',
  why: 'reason',
  tn: 'tableName',
};

/**
 * One feedback entry, feedback/<push id> (A.6; the four-choice rating, source, game and rounds since A.16). Pages
 * before A.16 send stars (r) and always a message; the rules accept both.
 */
export const FEEDBACK = {
  r: 'stars',
  q: 'rating',
  msg: 'text',
  name: 'name',
  code: 'tableCode',
  dev: 'device',
  src: 'source',
  g: 'gameId',
  rd: 'rounds',
  v: 'version',
  at: 'at',
};

/** The host's settings remembered on the phone (localStorage 'sl.set'): stored with the same short keys. */
export const SAVED_SETTINGS = SETTINGS;

/** One entry of the per-table event log, t/<code>/log (A.14), read by admin.html. */
export const LOG_ENTRY = {
  e: 'kind',
  at: 'at',
  name: 'name',
  why: 'reason',
  r: 'round',
  sd: 'suddenDeath',
  s: 'seatNames',
  ai: 'aiCount',
  ms: 'durationMs',
  w: 'winner',
  n: 'names',
  p: 'points',
  t: 'totals',
  how: 'how',
  len: ['length', GAME_LENGTH],
  fr: 'finishedRounds',
  champ: 'champion',
  bot: 'championIsAI',
  tb: 'tieBreak',
};

// ---------------------------------------------------------------------------------------------------------------
// Translation
// ---------------------------------------------------------------------------------------------------------------

/** @param {*} value @returns {value is Object<string, *>} */
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Translates one value by a spec, in either direction.
 * Why so forgiving: old or half-written tables may hold anything; a value that doesn't have the expected shape
 * (null, a number, an array where an object was expected) is passed on unchanged rather than dropped.
 * @param {*} value
 * @param {*} spec  An object spec, {items: spec} or {values: spec}.
 * @param {boolean} toReadable
 * @returns {*}
 */
function translate(value, spec, toReadable) {
  if (spec.items)
    return Array.isArray(value) ? value.map(item => translate(item, spec.items, toReadable)) : value;
  if (spec.values) {
    if (!isPlainObject(value)) return value;
    /** @type {Object<string, *>} */
    const out = {};
    for (const key of Object.keys(value)) out[key] = translate(value[key], spec.values, toReadable);
    return out;
  }
  if (!isPlainObject(value)) return value;
  /** @type {Object<string, *>} */
  const out = {};
  const known = new Set();
  for (const storedKey of Object.keys(spec)) {
    if (storedKey === '$level') continue;
    const rule = spec[storedKey];
    const readableKey = Array.isArray(rule) ? rule[0] : rule;
    const inner = Array.isArray(rule) ? rule[1] : null;
    const from = toReadable ? storedKey : readableKey;
    const to = toReadable ? readableKey : storedKey;
    known.add(from);
    if (!(from in value) || value[from] === undefined) continue;
    out[to] = inner ? translate(value[from], inner, toReadable) : value[from];
  }
  // keys this page doesn't know: keep them, under the same name, so newer or older pages lose nothing
  for (const key of Object.keys(value))
    if (!known.has(key) && value[key] !== undefined) out[key] = value[key];
  if (spec.$level) translateLevel(out, spec, toReadable);
  return out;
}

/**
 * The level part of EXPERT_FOR_OLD_PAGES, on an object already translated by key. Reading: 'hard' with the marker is
 * Expert, and the marker itself never reaches the code. Storing: Expert becomes 'hard' plus the marker; any other
 * level drops the marker.
 * @param {Object<string, *>} out  Changed in place.
 * @param {*} spec  An object spec with $level: [old stored key, marker key].
 * @param {boolean} toReadable
 */
function translateLevel(out, spec, toReadable) {
  const [storedKey, markerKey] = spec.$level;
  if (toReadable) {
    const readableKey = spec[storedKey];
    if (out[readableKey] === EXPERT_FOR_OLD_PAGES.storedAs && out[markerKey] === EXPERT_FOR_OLD_PAGES.level)
      out[readableKey] = EXPERT_FOR_OLD_PAGES.level;
    delete out[markerKey];
  } else if (out[storedKey] === EXPERT_FOR_OLD_PAGES.level) {
    out[storedKey] = EXPERT_FOR_OLD_PAGES.storedAs;
    out[markerKey] = EXPERT_FOR_OLD_PAGES.level;
  } else {
    delete out[markerKey];
  }
}

/**
 * Stored (short keys, as in Firebase and older pages) → readable names. Returns a fresh copy; the input is untouched.
 * @param {*} stored
 * @param {*} [spec]  Defaults to the whole game state.
 * @returns {*}
 */
export function fromStored(stored, spec = GAME_STATE) {
  return translate(stored, spec, true);
}

/**
 * Readable names → stored short keys. Returns a fresh copy. Fields set to undefined are left out, just as
 * JSON.stringify would leave them out.
 * @param {*} readable
 * @param {*} [spec]  Defaults to the whole game state.
 * @returns {*}
 */
export function toStored(readable, spec = GAME_STATE) {
  return translate(readable, spec, false);
}
