// @ts-check
/**
 * actions.js — what players and the host can ask for, checked and applied to the game state: joining, playing,
 * passing, chatting, reacting (from any phone, through the actions queue), and the host's own controls (AI seats,
 * settings, dealing, new game, ending a match, answering prompts). Also how a phone takes over as host.
 *
 * Every request is validated here, because it may come from an older page or a bad network message: anything
 * malformed or out of turn is ignored and changes nothing.
 *
 * Depends on: round.js, match.js, model/settings.js. Used by: sync (the host).
 * Never put here: DOM, Firebase, Date.now(), Math.random(), localStorage.
 */

import {
  seatOfPlayer,
  nameOfSeat,
  legalMoves,
  playCard,
  passTurn,
  dealRound,
  clearBoard,
} from './round.js?v=A.25';
import {
  seatLimit,
  newSeat,
  newShortId,
  addAiPlayer,
  freeAiName,
  seatIndexById,
  removeSeat,
  leaveSeat,
  seatWaitingPlayers,
  isMatchOn,
  isGameOverShown,
  endMatch,
  startNewGame,
  answerHostQuestion,
} from './match.js?v=A.25';
import {
  AI_LEVELS,
  AI_LEVEL_NAMES,
  DEFAULT_SETTINGS,
  THINK_SECONDS,
  TIMER_SECONDS,
  LENGTH_PRESETS,
  isValidLength,
  settingsOf,
  PLAYER_LIMITS,
  WATCHER_OPTIONS,
} from '../model/settings.js?v=A.25';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../model/schema.js').ChatMessage} ChatMessage */
/** @typedef {import('../model/schema.js').Settings} Settings */
/** @typedef {import('./round.js').EngineEnv} EngineEnv */

/** The reactions in the emoji line, in order. */
export const REACTION_EMOJI = ['😂', '👏', '😤', '🙏', '😈', '😱'];
/** Reactions the host accepts: the emoji line, plus 🔥, which older pages still send (it was replaced by 😈 in A.13). */
export const ACCEPTED_EMOJI = REACTION_EMOJI.concat(['🔥']);

/** Names are cut to this length. */
const NAME_LENGTH = 18;
/** Chat messages are cut to this length, and only the latest are kept. */
const CHAT_MESSAGE_LENGTH = 200;
const CHAT_KEPT = 40;
const REACTIONS_KEPT = 8;
const QUESTIONS_KEPT = 6;
/** A reaction id sent by a phone must look like one; otherwise the host makes its own. */
const REACTION_ID_PATTERN = /^[a-z0-9]{4,12}$/;
/** A quick phrase's id (A.25), as a phone sends it with the phrase's text; anything else is dropped (the text stays). */
const PHRASE_ID_PATTERN = /^[a-z0-9]{1,16}$/;

/**
 * Player-typed text as stored: trimmed and short. (It's escaped when drawn, never here.)
 * @param {*} text
 * @returns {string}
 */
export const cleanName = text =>
  String(text || '')
    .trim()
    .slice(0, NAME_LENGTH);

/** The longest table name (A.21): it has to fit the lobby and the invite on a phone. */
export const TABLE_NAME_LENGTH = 30;

/**
 * A table name as typed by the host: no control characters, single spaces, trimmed, at most TABLE_NAME_LENGTH.
 * Typed text: the screens escape it.
 * @param {*} text
 * @returns {string}
 */
export const cleanTableName = text =>
  String(text || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TABLE_NAME_LENGTH);

/**
 * A brand-new table.
 * @param {Partial<Settings>} settings  The host's remembered settings, already validated.
 * @param {boolean} settingUp  Show the host the "Set up your table" screen first.
 * @param {import('./game.js').GameModule} game  Sets up its own (empty) board.
 * @returns {GameState}
 */
export function newGameState(settings, settingUp, game) {
  /** @type {GameState} */
  const state = /** @type {*} */ ({
    phase: 'lobby',
    seats: [],
    hands: [],
    turn: 0,
    turnStartsAt: 0,
    isFirstMove: true,
    lastMove: null,
    statusLine: '',
    scores: [],
    lastRoundPoints: [],
    round: 0,
    lastCardBySeat: {},
    history: [],
    seq: {},
    chat: [],
    reaction: null,
    hostName: '',
    announcements: [],
    moveCount: 0,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    settingUp,
  });
  game.clearBoard(state);
  return state;
}

/**
 * The creator's name for "Kaka's phone went quiet": their seat's name, or the name saved when they hosted.
 * @param {GameState} gameState
 */
export function creatorNameOf(gameState) {
  const index = gameState.creatorId ? seatOfPlayer(gameState, gameState.creatorId) : -1;
  return index >= 0 ? nameOfSeat(gameState, index) : gameState.creatorName || 'the host';
}

// ---------------------------------------------------------------------------------------------------------------
// Player actions (from any phone)
// ---------------------------------------------------------------------------------------------------------------

/**
 * A player asks for a seat. Before round 1 they just sit down. During a match:
 * - the original player of an AI-held seat gets it back, with its points (mid-round, with its hand);
 * - a player whose seat the host removed this match gets it back (mid-round: at the next deal);
 * - anyone else waits for the host's decision (a prompt).
 * Nobody can sit down mid-round or on a round-end screen, because a new seat changes the deal.
 * @param {GameState} gameState
 * @param {string} playerId
 * @param {string} typedName
 * @param {EngineEnv} env
 */
function joinTable(gameState, playerId, typedName, env, skipNameMatch = false) {
  if (seatOfPlayer(gameState, playerId) >= 0) return;
  const name = cleanName(typedName) || 'Player';
  gameState.hostQuestions = Array.isArray(gameState.hostQuestions) ? gameState.hostQuestions : [];
  gameState.waitingSeats = Array.isArray(gameState.waitingSeats) ? gameState.waitingSeats : [];
  const heldByAi = gameState.seats.findIndex(
    seat => seat.isAI && seat.formerPlayer && seat.formerPlayer.playerId === playerId
  );
  if (heldByAi >= 0) {
    const seat = gameState.seats[heldByAi];
    seat.playerId = playerId;
    seat.isAI = false;
    seat.name = cleanName(typedName) || /** @type {*} */ (seat.formerPlayer).name;
    delete seat.formerPlayer;
    gameState.hostQuestions = gameState.hostQuestions.filter(
      question => question.seatId !== seat.seatId && question.playerId !== playerId
    );
    if (gameState.phase === 'play' && gameState.turn === heldByAi) gameState.turnStartsAt = env.now();
    gameState.statusLine = seat.name + ' is back';
    return;
  }
  const removed = gameState.removedSeats && gameState.removedSeats[playerId];
  if (removed && isMatchOn(gameState)) {
    if (gameState.seats.length + gameState.waitingSeats.length >= seatLimit(gameState)) return;
    delete (/** @type {*} */ (gameState.removedSeats)[playerId]);
    gameState.hostQuestions = gameState.hostQuestions.filter(question => question.playerId !== playerId);
    if (gameState.phase === 'play') {
      gameState.waitingSeats.push({ ...removed, playerId, name });
    } else {
      const seat = newSeat(playerId, name, env);
      seat.seatId = removed.seatId || seat.seatId;
      seat.record = removed.record || seat.record;
      gameState.seats.push(seat);
      gameState.scores.push(removed.score || 0);
    }
    gameState.statusLine = name + ' is back';
    return;
  }
  if (gameState.waitingSeats.some(waiting => waiting.playerId === playerId)) return;
  // the same person on another phone or browser (A.17): the host confirms, it's never automatic
  const sameName = skipNameMatch ? -1 : offlineSeatNamed(gameState, name, env);
  if (sameName >= 0) {
    if (!gameState.hostQuestions.some(question => question.playerId === playerId)) {
      const seatId = /** @type {string} */ (gameState.seats[sameName].seatId);
      gameState.hostQuestions = gameState.hostQuestions
        .concat([{ id: newShortId(env), type: 'back', playerId, name, seatId }])
        .slice(-QUESTIONS_KEPT);
    }
    return;
  }
  const roundEndShowing = gameState.phase === 'over' && !isGameOverShown(gameState);
  const busy = isMatchOn(gameState) || gameState.phase === 'play' || roundEndShowing;
  if (busy || gameState.seats.length >= seatLimit(gameState)) {
    askToJoin(gameState, playerId, name, env); // the host decides (A.9); since A.21 also at a full table
    return;
  }
  gameState.seats.push(newSeat(playerId, name, env));
  gameState.scores.push(0);
}

/** The most people a table remembers as having asked to join while it had no watchers. */
const JOIN_ASKED_KEPT = 100;

/**
 * Someone who can't simply sit asks to join: a question for the host (the ✋ badge since A.21; a popup on older
 * hosts). One open ask per person. At a table with no watchers each person may ask once per table, so a stranger
 * with the link can't keep nagging the host.
 * @param {GameState} gameState
 * @param {string} playerId
 * @param {string} name
 * @param {EngineEnv} env
 */
function askToJoin(gameState, playerId, name, env) {
  const questions = gameState.hostQuestions || [];
  if (questions.some(question => question.playerId === playerId)) return;
  if (settingsOf(gameState).watchers === 'none') {
    const asked = Array.isArray(gameState.joinAsked) ? gameState.joinAsked : [];
    if (asked.includes(playerId)) return;
    gameState.joinAsked = asked.concat([playerId]).slice(-JOIN_ASKED_KEPT);
  }
  gameState.hostQuestions = questions
    .concat([{ id: newShortId(env), type: 'join', playerId, name }])
    .slice(-QUESTIONS_KEPT);
}

/**
 * Join asks expire when the asker leaves (A.21): drops the asks of people no longer online.
 * @param {GameState} gameState
 * @param {HostContext} context
 * @returns {boolean} Whether any ask was dropped.
 */
export function dropAsksOfAbsent(gameState, context) {
  const questions = gameState.hostQuestions || [];
  const kept = questions.filter(
    question =>
      question.type !== 'join' ||
      context.isOnline(/** @type {string} */ (question.playerId)) ||
      question.playerId === context.myId
  );
  if (kept.length === questions.length) return false;
  gameState.hostQuestions = kept;
  return true;
}

/**
 * A player's request, checked and applied.
 * - join: see joinTable.
 * - mv (play a card) and pass: only the seat on turn, only during play, and only if the move number matches the
 *   one the player saw, so a late tap can't count for a later turn. A pass from someone who can play is ignored
 *   (you must play if you can).
 * - ch (chat) and rx (reaction): seated players, and watchers the table lets speak (maySpeak, A.21).
 * @param {GameState} gameState
 * @param {string} playerId
 * @param {string} type  'join' | 'mv' | 'pass' | 'ch' | 'rx' (the codes stored in the actions queue).
 * @param {{card?: string, moveNumber?: number, text?: string, phrase?: string, emoji?: string, id?: string, nick?: string}} data
 * @param {EngineEnv} env
 */
export function applyPlayerAction(gameState, playerId, type, data, env) {
  const seat = seatOfPlayer(gameState, playerId);
  const author = seat >= 0 ? nameOfSeat(gameState, seat) : cleanName(data.nick) || 'Guest';
  if (type === 'join') {
    joinTable(gameState, playerId, /** @type {string} */ (data.nick), env);
  } else if (type === 'mv' || type === 'pass') {
    const staleTap = data.moveNumber != null && data.moveNumber !== (gameState.moveCount || 0);
    if (gameState.phase !== 'play' || seat < 0 || seat !== gameState.turn || staleTap) return;
    if (type === 'mv') playCard(gameState, seat, String(data.card), env);
    else if (!legalMoves(gameState, seat, env.game).length) passTurn(gameState, seat, env);
  } else if ((type === 'ch' || type === 'rx') && !maySpeak(gameState, playerId, seat)) {
    // a watcher the table doesn't let speak (A.21): dropped
  } else if (type === 'ch') {
    const text = String(data.text || '')
      .trim()
      .slice(0, CHAT_MESSAGE_LENGTH);
    if (!text) return;
    /** @type {ChatMessage} */
    const message = { author, text, at: env.now(), playerId };
    if (PHRASE_ID_PATTERN.test(String(data.phrase || ''))) message.phrase = String(data.phrase);
    gameState.chat.push(message);
    if (gameState.chat.length > CHAT_KEPT) gameState.chat.splice(0, gameState.chat.length - CHAT_KEPT);
  } else if (type === 'rx') {
    if (!ACCEPTED_EMOJI.includes(/** @type {string} */ (data.emoji))) return;
    const id = REACTION_ID_PATTERN.test(/** @type {string} */ (data.id))
      ? /** @type {string} */ (data.id)
      : env.random().toString(36).slice(2, 10);
    const emoji = /** @type {string} */ (data.emoji);
    gameState.reaction = { author, emoji, at: env.now(), id }; // the latest alone, for pages before A.4
    gameState.reactions = (Array.isArray(gameState.reactions) ? gameState.reactions : [])
      .concat([{ id, playerId, author, emoji }])
      .slice(-REACTIONS_KEPT);
  }
}

/** The most watchers a table remembers as muted (the oldest drop off). */
const MUTED_KEPT = 50;

/**
 * May this person chat and react (A.21)? Seated players always. Watchers unless the table has no watchers, the host
 * turned watchers' chat off, or the host muted them.
 * @param {GameState} gameState
 * @param {string} playerId
 * @param {number} seat  Their seat, or -1.
 * @returns {boolean}
 */
export function maySpeak(gameState, playerId, seat) {
  if (seat >= 0) return true;
  const settings = settingsOf(gameState);
  if (settings.watchers === 'none' || settings.watchersChat === false) return false;
  return !(Array.isArray(gameState.muted) && gameState.muted.includes(playerId));
}

/**
 * One entry from the actions queue (t/<code>/acts), as the host receives it. Renames and leaving are handled here;
 * the rest goes to applyPlayerAction. The player id and name are cleaned first: the queue is open to anyone.
 * @param {GameState} gameState
 * @param {{playerId?: *, type?: *, data?: *, nick?: *}} action
 * @param {EngineEnv} env
 * @returns {boolean} Whether the state should be saved.
 */
export function applyQueuedAction(gameState, action, env) {
  const playerId = cleanName(action.playerId);
  if (!playerId) return false;
  const data = action.data && typeof action.data === 'object' ? action.data : {};
  const nick = cleanName(action.nick);
  if (action.type === 'nick') {
    const seat = seatOfPlayer(gameState, playerId);
    if (seat >= 0 && nick && !gameState.seats[seat].isAI) gameState.seats[seat].name = nick;
  } else if (action.type === 'leave') {
    leaveSeat(gameState, playerId, env);
  } else if (['join', 'mv', 'pass', 'ch', 'rx'].includes(action.type)) {
    applyPlayerAction(gameState, playerId, action.type, { ...data, nick }, env);
  } else {
    return false;
  }
  return true;
}

/** Names compare without case and spaces at the ends; an AI seat compares by the person it covers. @param {*} name */
const sameName = name =>
  String(name || '')
    .trim()
    .toLowerCase();

/**
 * A seat that looks like this newcomer's own: a person with the same name who is offline, or an AI covering a person
 * with that name who left. Without a presence list (tests, simulator) nothing matches.
 * @param {GameState} gameState
 * @param {string} name
 * @param {EngineEnv} env
 * @returns {number} The seat, or -1.
 */
function offlineSeatNamed(gameState, name, env) {
  if (!env.isOnline) return -1;
  const isOnline = env.isOnline;
  return gameState.seats.findIndex(seat => {
    if (seat.isAI) return !!seat.formerPlayer && sameName(seat.formerPlayer.name) === sameName(name);
    return sameName(seat.name) === sameName(name) && !isOnline(seat.playerId);
  });
}

/**
 * The host answers "Kaka (another phone or browser) wants Kaka's seat back" (A.17). Yes: the seat, its hand and
 * points move to the new device (an AI covering it steps back). No: they're treated like any other newcomer.
 * @param {GameState} gameState
 * @param {import('../model/schema.js').HostQuestion} question
 * @param {string} choice  'yes' | 'no'
 * @param {EngineEnv} env
 */
function answerBackOnAnotherDevice(gameState, question, choice, env) {
  const playerId = /** @type {string} */ (question.playerId);
  gameState.hostQuestions = (gameState.hostQuestions || []).filter(item => item !== question);
  if (seatOfPlayer(gameState, playerId) >= 0) return true;
  if (choice !== 'yes') {
    joinTable(gameState, playerId, question.name, env, true);
    return true;
  }
  const index = seatIndexById(gameState, /** @type {string} */ (question.seatId));
  const seat = gameState.seats[index];
  if (!seat) return true;
  if (seat.isAI) {
    seat.name = seat.formerPlayer ? seat.formerPlayer.name : question.name;
    delete seat.formerPlayer;
    delete seat.aiLevel;
  }
  seat.playerId = playerId;
  seat.isAI = false;
  gameState.hostQuestions = gameState.hostQuestions.filter(
    item => item.seatId !== seat.seatId && item.playerId !== playerId
  );
  if (gameState.phase === 'play' && gameState.turn === index) gameState.turnStartsAt = env.now();
  gameState.statusLine = seat.name + ' is back on another device';
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Host controls
// ---------------------------------------------------------------------------------------------------------------

/**
 * What the host's controls need to know beyond the state.
 * @typedef {object} HostContext
 * @property {(playerId: string) => boolean} isOnline
 * @property {string} myId  This phone's player id (the host is always "here").
 */

/**
 * A table setting changed by the host. Hints apply at once, even mid-round; the game length only while no match is
 * on (before round 1, or once the match is decided and its standings show: Play again then starts the next match with
 * it); the pace settings only between rounds. Values must be allowed ones.
 * @param {GameState} gameState
 * @param {{field: string, value: *}} change  field: hints | playersCanChangeHints | length | aiThinkSeconds |
 *   turnTimerSeconds | aiLevel | maxPlayers | watchers | watchersChat | watcherNotices. A length is a preset index or a {type, value}; an AI level
 *   and a watchers choice are indexes.
 * @param {EngineEnv} env
 * @returns {boolean}
 */
function changeSetting(gameState, { field, value }, env) {
  const settings = settingsOf(gameState);
  const switches = ['hints', 'playersCanChangeHints', 'watchersChat', 'watcherNotices'];
  if (switches.includes(field)) {
    gameState.settings = { ...settings, [field]: value === 1 };
  } else if (field === 'length') {
    // locked during a match, sudden death included; not after it's decided (before A.23 it stayed locked until Play again)
    if (isMatchOn(gameState)) return false;
    let length = null;
    if (value && typeof value === 'object')
      length = { type: String(value.type), value: value.type === 'open' ? 0 : Math.round(+value.value) };
    else if (LENGTH_PRESETS[value]) length = { ...LENGTH_PRESETS[value] };
    if (!isValidLength(length)) return false;
    gameState.settings = { ...settings, length };
  } else if (field === 'maxPlayers') {
    // any time, but never below the people already seated or waiting for the next deal (A.21)
    const taken = gameState.seats.length + (gameState.waitingSeats || []).length;
    if (!PLAYER_LIMITS.includes(value) || value < taken) return false;
    gameState.settings = { ...settings, maxPlayers: value };
  } else if (field === 'watchers' && WATCHER_OPTIONS[value]) {
    gameState.settings = { ...settings, watchers: WATCHER_OPTIONS[value] }; // any time (A.21)
  } else if (gameState.phase === 'play') {
    return false; // pace settings only between rounds
  } else if (field === 'aiThinkSeconds' && THINK_SECONDS.includes(value)) {
    gameState.settings = { ...settings, aiThinkSeconds: value };
  } else if (field === 'turnTimerSeconds' && TIMER_SECONDS.includes(value)) {
    gameState.settings = { ...settings, turnTimerSeconds: value };
  } else if (field === 'aiLevel' && AI_LEVELS[value]) {
    gameState.settings = { ...settings, aiLevel: AI_LEVELS[value] };
  } else {
    return false;
  }
  env.emit({ type: 'settingsChanged', settings: gameState.settings }); // the host's phone remembers them for its next table
  return true;
}

/**
 * The host's controls, by the code the buttons send. Each returns whether the state changed (and must be saved).
 * During a match, adding or removing an AI player first asks the host (A.12); these are the answers.
 * @type {Object<string, (gameState: GameState, value: *, env: EngineEnv, context: HostContext) => boolean|void>}
 */
const HOST_CONTROLS = {
  /** Mute or unmute a watcher (A.21): {playerId, on}. */
  mute(gameState, value) {
    if (!value || typeof value.playerId !== 'string') return false;
    const muted = (Array.isArray(gameState.muted) ? gameState.muted : []).filter(id => id !== value.playerId);
    gameState.muted = (value.on ? muted.concat([value.playerId]) : muted).slice(-MUTED_KEPT);
  },
  /** Name the table (A.21), at any time; '' removes the name. */
  tname(gameState, value) {
    const name = cleanTableName(value);
    if ((gameState.tableName || '') === name) return false;
    gameState.tableName = name;
  },
  /** Add AI player (before round 1 or after a match): at the level picked next to the button. */
  bot(gameState, _value, env) {
    if (gameState.seats.length >= seatLimit(gameState) || gameState.phase !== 'lobby' || isMatchOn(gameState))
      return false;
    addAiPlayer(gameState, settingsOf(gameState).aiLevel, 0, env);
  },
  /** Replace an AI player mid-match: a new AI at another level takes the seat and keeps its points and record. */
  airep(gameState, value, env) {
    if (!isMatchOn(gameState) || gameState.phase !== 'lobby' || !value || !AI_LEVELS.includes(value.level))
      return false;
    const index = seatIndexById(gameState, value.seatId);
    const seat = gameState.seats[index];
    if (!seat || !seat.isAI) return false;
    const oldName = seat.name;
    seat.name = freeAiName(gameState);
    seat.aiLevel = value.level;
    seat.playerId = 'bot' + env.now();
    const level = AI_LEVEL_NAMES[/** @type {'easy'} */ (value.level)];
    gameState.statusLine = `${seat.name} (${level}) takes over ${oldName.replace(/ \(AI\)$/, '')}’s seat with ${gameState.scores[index] || 0} points`;
  },
  /** Add an AI player mid-match: it starts at the highest total, like any new seat. */
  aiadd(gameState, _value, env) {
    if (
      !isMatchOn(gameState) ||
      gameState.phase !== 'lobby' ||
      gameState.seats.length >= seatLimit(gameState)
    )
      return false;
    const highest = Math.max(0, ...gameState.scores);
    addAiPlayer(gameState, settingsOf(gameState).aiLevel, highest, env);
    gameState.statusLine =
      nameOfSeat(gameState, gameState.seats.length - 1) + ' joins with ' + highest + ' points';
  },
  /** End the match (standings marked ended early), then remove the AI (Remove prompt) or seat the new AI (Add prompt). */
  aiend(gameState, value, env) {
    if (!isMatchOn(gameState) || gameState.phase !== 'lobby') return false;
    endMatch(gameState, true, env);
    if (value && value.seatId) {
      const index = seatIndexById(gameState, value.seatId);
      if (index >= 0 && gameState.seats[index].isAI) {
        gameState.seats.splice(index, 1);
        gameState.scores.splice(index, 1);
      }
    } else if (gameState.seats.length < seatLimit(gameState)) {
      addAiPlayer(gameState, settingsOf(gameState).aiLevel, 0, env);
    }
  },
  rm: (gameState, index, env) => removeSeat(gameState, index, env),
  deal(gameState, _value, env) {
    if (isGameOverShown(gameState)) return false;
    dealRound(gameState, env);
  },
  set: (gameState, change, env) => changeSetting(gameState, change, env),
  setupok(gameState) {
    gameState.settingUp = false;
  },
  /** Stop round / Change players: back to the lobby. People waiting for a seat sit down. */
  lobby(gameState, _value, env) {
    if (isGameOverShown(gameState)) return false;
    gameState.phase = 'lobby';
    clearBoard(gameState, env.game);
    seatWaitingPlayers(gameState, env);
    gameState.statusLine = 'Back to the lobby';
  },
  reset: (gameState, _value, env) => startNewGame(gameState, env),
  tolobby: (gameState, _value, env) => startNewGame(gameState, env),
  /** Play again: same players and settings, scores at 0; deals at once only if every seated person is here. */
  again(gameState, _value, env, context) {
    startNewGame(gameState, env);
    const everyoneHere = gameState.seats.every(
      seat => seat.isAI || context.isOnline(seat.playerId) || seat.playerId === context.myId
    );
    if (gameState.seats.length >= 3 && everyoneHere) {
      dealRound(gameState, env);
    } else {
      gameState.statusLine = 'Not everyone is here — back in the lobby';
      env.emit({ type: 'notice', text: gameState.statusLine });
    }
  },
  endm: (gameState, _value, env) => endMatch(gameState, false, env),
  ask(gameState, value, env) {
    const question = (gameState.hostQuestions || []).find(item => item.id === String(value.id));
    if (question && question.type === 'back')
      return answerBackOnAnotherDevice(gameState, question, String(value.choice), env);
    answerHostQuestion(gameState, String(value.id), String(value.choice), env);
  },
};

/**
 * Applies one of the host's controls.
 * @param {GameState} gameState
 * @param {string} control  The button's code (data-a), e.g. 'deal', 'set', 'rm'.
 * @param {*} value
 * @param {EngineEnv} env
 * @param {HostContext} context
 * @returns {boolean} Whether the state changed and must be saved.
 */
export function applyHostControl(gameState, control, value, env, context) {
  const handler = HOST_CONTROLS[control];
  if (!handler) return false;
  const dropped = dropAsksOfAbsent(gameState, context); // rides along with whatever the host does (A.21)
  return handler(gameState, value, env, context) !== false || dropped;
}

// ---------------------------------------------------------------------------------------------------------------
// Taking over as host
// ---------------------------------------------------------------------------------------------------------------

/**
 * This phone has just become the host: fill in anything an older host left out, restart the turn clock (the old
 * host's timers are gone), redo the Sure / Not-sure calls (this also corrects wrong manual calls from pages before
 * A.5), and record who hosts and why. The first host of a table without a creator counts as its creator.
 * @param {GameState} gameState
 * @param {{playerId: string, nick: string}} me
 * @param {EngineEnv} env
 */
export function takeOverAsHost(gameState, { playerId, nick }, env) {
  gameState.chat = gameState.chat || [];
  gameState.settings = settingsOf(gameState);
  gameState.announcements = Array.isArray(gameState.announcements) ? gameState.announcements : [];
  gameState.seats.forEach(seat => {
    if (!seat.seatId) seat.seatId = newShortId(env);
  });
  if (gameState.finishedRounds == null) gameState.finishedRounds = gameState.round;
  if (gameState.matchOver && !isGameOverShown(gameState)) gameState.matchOver = null;
  if (gameState.phase === 'play') {
    gameState.turnStartsAt = env.now();
    env.game.updateCalls(gameState, env);
  }
  gameState.hostName = nick || 'Host';
  const previousHost = gameState.hostId;
  const brandNew = !gameState.creatorId && !gameState.seats.length && !gameState.round;
  if (!gameState.creatorId) gameState.creatorId = playerId;
  let reason = 'claim';
  if (brandNew) reason = 'new';
  else if (gameState.creatorId !== playerId) reason = 'standin';
  else if (previousHost && previousHost !== playerId) reason = 'back';
  env.emit({ type: 'log', entry: { kind: 'host', name: nick || 'Host', reason } });
  if (gameState.creatorId === playerId) gameState.creatorName = nick || gameState.creatorName || '';
  gameState.hostId = playerId;
  if (gameState.creatorId !== playerId && gameState.seats.length) {
    env.emit({
      type: 'notice',
      text: 'You’re hosting for now — ' + creatorNameOf(gameState) + '’s phone went quiet',
    });
  } else if (gameState.creatorId === playerId && previousHost && previousHost !== playerId) {
    env.emit({ type: 'notice', text: 'You’re hosting again' });
  }
}
