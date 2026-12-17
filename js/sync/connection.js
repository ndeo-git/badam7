// @ts-check
/**
 * connection.js — this phone at a table: opening it, following the state, presence, sending requests, and, when
 * this phone is the host, running the engine: the actions queue, the turn loop, saving the state, the lease.
 *
 * The life of one move: a tap → sendRequest('mv') → the actions queue (or straight to the engine on the host) →
 * the host's engine plays the card → saveState() writes t/<code>/state → every phone's state listener → render().
 * The state is converted between the stored keys and readable names here, at the edge (model/schema.js).
 *
 * Depends on: session.js, storage.js, version.js, model/*, engine/*, sync/*. It talks to the screen only through
 * `screen` (filled in by main.js), so nothing here draws.
 * Never put here: DOM code.
 */

import { session, now } from '../session.js?v=A.24';
import { storage } from '../storage.js?v=A.24';
import { VERSION, PAGE_PROTOCOL } from '../version.js?v=A.24';
import { fromStored, toStored, SAVED_SETTINGS, ACTION } from '../model/schema.js?v=A.24';
import { validSavedSettings } from '../model/settings.js?v=A.24';
import { seatOfPlayer, turnDeadline, moveForTurn } from '../engine/round.js?v=A.24';
import { leaveSeat } from '../engine/match.js?v=A.24';
import {
  newGameState,
  applyPlayerAction,
  applyQueuedAction,
  applyHostControl,
  takeOverAsHost,
  dropAsksOfAbsent,
} from '../engine/actions.js?v=A.24';
import {
  newRoundStatsId,
  recordRoundDealt,
  recordRoundFinished,
  recordTableCreated,
  recordSeenAtTable,
  recordMatchStarted,
  recordMatchFinished,
  recordConcurrency,
  appendTableLog,
} from './stats.js?v=A.24';
import {
  LEASE_CHECK_MS,
  HOST_WRITE_STALE_MS,
  HOST_LOOP_MS,
  WAKE_GAP_MS,
  WAKE_HOLD_MS,
  nextLease,
  creatorHandBack,
} from './host.js?v=A.24';
import {
  TABLE_CLOSED_AFTER_MS,
  tableRefs,
  parseStoredState,
  writeStoredState,
  announcePresence,
  sendAction,
} from './table.js?v=A.24';
import { isNewerVersion, fetchLiveVersion } from './updates.js?v=A.24';
import {
  startRoundUsage,
  finishRoundUsage,
  noteStateWrite,
  utf8Bytes,
  concSlot,
  CONC_CHECK_MS,
} from './usage.js?v=A.24';
import { gameFor, isKnownGame, DEFAULT_GAME_ID } from '../games/index.js?v=A.24';
import { readAccess, savedHostKey, forgetHostKey } from './access.js?v=A.24';

/** @typedef {import('../model/schema.js').GameState} GameState */
/** @typedef {import('../engine/round.js').EngineEnv} EngineEnv */
/** @typedef {import('../engine/round.js').EngineEvent} EngineEvent */
/** @typedef {'paused'|'nokey'|'badkey'} CreateRefusal  Why a table can't be started (A.24). */

/**
 * What this file needs from the screen. main.js fills these in.
 */
export const screen = {
  render: () => {},
  /** @param {string} text */
  toast: text => {},
  /** @param {string} text */
  netStatus: text => {},
  showInvite: () => {},
  /** The table is closed or missing: clear the board and say why. @param {string} message */
  showClosed: message => {},
  /** The table plays a game this page doesn't know (a newer page made it): ask for a reload. */
  showNewerGame: () => {},
  /**
   * This page can't start the table (A.24): new tables are paused, or keys are required and this browser has none,
   * or its key was refused (revoked).
   * @param {CreateRefusal} reason
   */
  showCreateRefused: reason => {},
  /** Someone came online or left (A.21: the 👀 chip, notices); on every phone, the host's too. */
  presenceChanged: () => {},
};

/** Filled in by main.js: the server timestamp placeholder for writes. @type {() => object} */
let serverTimestamp = () => ({});
/** @param {() => object} timestamp */
export function useServerTimestamp(timestamp) {
  serverTimestamp = timestamp;
}

const statsSink = {
  get db() {
    return session.db;
  },
  serverTimestamp: () => serverTimestamp(),
};

/** The engine's window on the world (see engine/round.js). @type {EngineEnv} */
const engineEnv = {
  now,
  random: () => Math.random(),
  emit: handleEngineEvent,
  newRoundStatsId: () => newRoundStatsId(statsSink),
  isOnline: (/** @type {string} */ playerId) => session.online.has(playerId),
  get game() {
    return gameFor(session.gameId);
  },
};

/** @param {EngineEvent} event */
function handleEngineEvent(event) {
  if (event.type === 'roundDealt') {
    recordRoundDealt(statsSink, event, session.tableCode);
    startRoundUsage(event.roundStatsId);
  } else if (event.type === 'roundFinished')
    recordRoundFinished(statsSink, event, finishRoundUsage(event.roundStatsId));
  else if (event.type === 'matchStarted') recordMatchStarted(statsSink, event, session.tableCode);
  else if (event.type === 'matchFinished') recordMatchFinished(statsSink, event);
  else if (event.type === 'log') {
    if (session.isHost && session.tableRef) appendTableLog(session.tableRef, event.entry, serverTimestamp);
  } else if (event.type === 'notice') screen.toast(event.text);
  else if (event.type === 'settingsChanged') rememberHostSettings(event.settings);
}

/** The host's settings, remembered on this phone for the next table it starts (A.10), in the stored format. */
const SAVED_SETTING_KEYS = ['hints', 'hintOv', 'think', 'timer', 'ai', 'len', 'wch', 'wcr', 'wnt'];
/** @param {import('../model/schema.js').Settings} settings */
function rememberHostSettings(settings) {
  try {
    const stored = toStored(settings, SAVED_SETTINGS);
    /** @type {Object<string, *>} */
    const saved = {};
    for (const key of SAVED_SETTING_KEYS) saved[key] = stored[key];
    storage.set('sl.set', JSON.stringify(saved));
  } catch (error) {
    // the phone just won't remember them
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Requests (any phone) and host controls
// ---------------------------------------------------------------------------------------------------------------

/**
 * Sends a request for this player: on the host it's applied at once, elsewhere it goes through the actions queue.
 * @param {string} type  'join' | 'mv' | 'pass' | 'ch' | 'rx'
 * @param {Object<string, *>} data  Readable (card, moveNumber, text, emoji, id).
 */
export function sendRequest(type, data) {
  if (session.isHost) {
    markIfChat(type);
    applyPlayerAction(
      /** @type {GameState} */ (session.gameState),
      session.playerId,
      type,
      { ...data, nick: session.nick },
      engineEnv
    );
    session.pendingTap = null;
    saveState();
    return;
  }
  if (!session.actionsRef) {
    screen.toast('Not connected yet — hang on a moment');
    session.pendingTap = null;
    screen.render();
    return;
  }
  sendAction(session.actionsRef, {
    playerId: session.playerId,
    type,
    data: data || {},
    nick: session.nick,
  }).catch(() => screen.toast('Could not send — check your connection'));
}

/**
 * The host uses one of its controls (see engine/actions.js applyHostControl).
 * @param {string} control
 * @param {*} [value]
 */
export function hostControl(control, value) {
  if (!session.isHost || !session.gameState) return;
  const context = {
    isOnline: (/** @type {string} */ playerId) => session.online.has(playerId),
    myId: session.playerId,
  };
  if (applyHostControl(session.gameState, control, value, engineEnv, context)) saveState();
}

/**
 * Draws, and on the host writes the state for everyone. A host that may have been asleep checks its lease first
 * (a stale host must never overwrite a newer host's state).
 */
export function saveState() {
  screen.render();
  if (!session.isHost || !session.tableRef || !session.gameState) return;
  if (now() - hostConfirmedAt > HOST_WRITE_STALE_MS) {
    checkLease();
    return;
  }
  session.gameState.updatedAt = now();
  const json = JSON.stringify(toStored(session.gameState));
  // every other phone online downloads the whole string (A.23's bandwidth estimate)
  const listeners = session.online.size - (session.online.has(session.playerId) ? 1 : 0);
  noteStateWrite(utf8Bytes(json), listeners, writingForChat);
  writingForChat = false;
  writeStoredState(session.tableRef, json).catch(() =>
    screen.toast('Could not save — check your connection')
  );
}

/** The next state write is for a chat message or reaction (A.23: admin shows chat's share of the bandwidth). */
let writingForChat = false;
/** @param {string} type  An action code ('ch', 'rx', 'mv', …). */
const markIfChat = type => {
  writingForChat = type === 'ch' || type === 'rx';
};

/** The last 5-minute slot this phone sampled as host. */
let lastConcSlot = -1;

/** While this phone hosts, it records how many phones are at the table once per 5-minute slot (A.23). */
function sampleConcurrency() {
  if (!session.isHost || !session.presenceLoaded || !session.tableCode) return;
  const slot = concSlot(now());
  if (slot === lastConcSlot) return;
  lastConcSlot = slot;
  recordConcurrency(statsSink, slot, session.tableCode, session.online.size);
}

// ---------------------------------------------------------------------------------------------------------------
// The host lease (see host.js)
// ---------------------------------------------------------------------------------------------------------------

let hostConfirmedAt = 0;
let stateLoaded = false;
/** @type {{k: string, at: number}|null} */
let currentLease = null;
let leaseEmptySince = 0;
let creatorPingAt = 0;
let creatorBackSince = 0;

/** Did this phone create the table? (Tables before A.13 have no creator: the flag on this phone decides.) */
function iAmCreator() {
  const state = session.gameState;
  if (!state) return false;
  return state.creatorId
    ? state.creatorId === session.playerId
    : storage.get('sl.host.' + session.tableCode) === '1';
}

/** May this phone host? It must be online, and either the table's creator or seated as a person. */
function mayHost() {
  if (!session.online.has(session.playerId)) return false;
  if (storage.get('sl.host.' + session.tableCode) === '1') return true;
  const state = /** @type {GameState} */ (session.gameState);
  const seat = seatOfPlayer(state, session.playerId);
  return seat >= 0 && !state.seats[seat].isAI;
}

/** Hands the lease to the creator who is back (A.13); this phone steps down once Firebase confirms. */
function handBackToCreator() {
  const creator = /** @type {GameState} */ (session.gameState).creatorId;
  saveState();
  session.hostRef.transaction(
    /** @param {*} lease */ lease =>
      lease && lease.k === session.playerId ? { k: creator, at: now() } : undefined,
    /** @param {*} error @param {*} committed @param {*} snapshot */ (error, committed, snapshot) => {
      const lease = snapshot && snapshot.val();
      if (!error && lease && lease.k !== session.playerId && session.isHost) stepDown();
    },
    false
  );
}

/** Runs every LEASE_CHECK_MS: the creator's "I'm back" ping, the hand-back, and the lease transaction. */
function checkLease() {
  if (!session.hostRef || !stateLoaded || session.closed) return;
  const state = session.gameState;
  if (state && !session.isHost && iAmCreator() && state.creatorId)
    session.tableRef
      .child('own')
      .set(serverTimestamp())
      .catch(() => {});
  if (session.isHost && state && state.creatorId && state.creatorId !== session.playerId) {
    const decision = creatorHandBack({
      creatorOnline: session.online.has(state.creatorId),
      creatorPingAt,
      backSince: creatorBackSince,
      roundInProgress: state.phase === 'play',
      now: now(),
    });
    creatorBackSince = decision.backSince;
    if (decision.handBack) {
      handBackToCreator();
      return;
    }
  } else {
    creatorBackSince = 0;
  }
  session.hostRef.transaction(
    /** @param {*} lease */ lease =>
      nextLease(
        lease,
        { playerId: session.playerId, mayHost: mayHost(), isCreator: iAmCreator() },
        !!state && state.phase === 'lobby',
        leaseEmptySince,
        now()
      ),
    /** @param {*} error @param {*} committed @param {*} snapshot */ (error, committed, snapshot) => {
      const firstAnswer = session.awaitingLease;
      session.awaitingLease = false;
      if (error) {
        // a new table refused by the rules (A.24): the pause or a key came in while this page was creating it
        if (firstAnswer && !session.remoteState && createdHere()) explainRefusedTable();
        else if (firstAnswer) screen.render(); // no answer: show what there is (the next check retries)
        return;
      }
      const lease = snapshot && snapshot.val();
      const mine = !!lease && lease.k === session.playerId;
      if (mine) hostConfirmedAt = now();
      if (mine && !session.isHost) becomeHost();
      else if (!mine && session.isHost) stepDown();
      else if (firstAnswer) screen.render(); // someone else hosts: the creator's lobby, with the stand-in note
    },
    false
  );
}

/** This phone just became the host: take over the state (or start a new table) and the actions queue. */
function becomeHost() {
  session.isHost = true;
  session.hasState = true;
  screen.netStatus('');
  const remote = session.remoteState;
  if (remote && Array.isArray(remote.seats)) {
    session.gameState = JSON.parse(JSON.stringify(remote));
  } else {
    let saved = {};
    try {
      saved = JSON.parse(storage.get('sl.set') || '{}') || {};
    } catch (error) {
      // unreadable: defaults
    }
    session.gameState = newGameState(
      validSavedSettings(fromStored(saved, SAVED_SETTINGS)),
      storage.get('sl.setup.' + session.tableCode) === '1',
      engineEnv.game
    );
  }
  // a host key never stays in the table (A.24): anyone at the table could read it. The creator removes it here, and
  // so does every later host, in case the creator dropped before it could (cleanup removes any that are left too)
  session.tableRef
    .child('hk')
    .remove()
    .catch(() => {});
  if (!remote) {
    recordTableCreated(statsSink, session.tableCode, session.playerId, session.hostKeyUsed);
    // the table's game, stored once beside the state (tables without it are Badam 7)
    session.tableRef
      .child('game')
      .set(session.gameId)
      .catch(() => {});
  }
  takeOverAsHost(
    /** @type {GameState} */ (session.gameState),
    { playerId: session.playerId, nick: session.nick },
    engineEnv
  );
  session.hostRef.onDisconnect().remove();
  session.actionsRef.on('child_added', onQueuedAction);
  if (storage.get('sl.autoseat.' + session.tableCode) === '1') {
    storage.set('sl.autoseat.' + session.tableCode, '');
    const state = /** @type {GameState} */ (session.gameState);
    if (seatOfPlayer(state, session.playerId) < 0)
      applyPlayerAction(state, session.playerId, 'join', { nick: session.nick }, engineEnv);
  }
  keepScreenAwake();
  saveState();
  checkForNewVersion();
}

/** Another phone holds the lease now: stop running the engine and draw what Firebase has. */
function stepDown() {
  session.isHost = false;
  session.actionsRef.off('child_added', onQueuedAction);
  try {
    session.hostRef.onDisconnect().cancel();
  } catch (error) {
    // nothing to cancel
  }
  if (session.remoteState) session.gameState = session.remoteState;
  screen.render();
}

/** A request from the queue (host only). Each is removed as soon as it's read. @param {*} snapshot */
function onQueuedAction(snapshot) {
  const action = snapshot.val() || {};
  snapshot.ref.remove();
  if (!session.isHost) return;
  const readable = fromStored(action, ACTION);
  markIfChat(readable.type);
  if (applyQueuedAction(/** @type {GameState} */ (session.gameState), readable, engineEnv)) saveState();
  else writingForChat = false;
}

/** The screen stays on while this phone hosts (where the browser allows it). */
async function keepScreenAwake() {
  if (keepScreenAwake.started) return;
  keepScreenAwake.started = true;
  const request = async () => {
    try {
      if (/** @type {*} */ (navigator).wakeLock)
        await /** @type {*} */ (navigator).wakeLock.request('screen');
    } catch (error) {
      // not allowed right now
    }
  };
  await request();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') request();
  });
}
keepScreenAwake.started = false;

// ---------------------------------------------------------------------------------------------------------------
// Opening a table
// ---------------------------------------------------------------------------------------------------------------

/**
 * Opens the table from the link. First the table's game: a game this page doesn't know (made by a newer page) stops
 * here, with a request to reload; the page then never joins, takes the lease or writes anything. Otherwise it
 * follows the table (followTable).
 * @param {() => void} onUsable  Runs once the table is known to be playable (records the visit).
 */
export function openTable(onUsable) {
  const refs = tableRefs(session.db, session.tableCode);
  session.gameState = newGameState({}, false, engineEnv.game);
  screen.render();
  screen.showInvite();
  screen.netStatus('Connecting…');
  refs.table
    .child('game')
    .once('value')
    .then(
      /** @param {*} snapshot */ snapshot => {
        const gameId = snapshot.val();
        if (!isKnownGame(gameId)) {
          session.gameState = null;
          screen.netStatus('');
          screen.showNewerGame();
          return;
        }
        session.gameId = gameId || DEFAULT_GAME_ID;
        onUsable();
        startFollowing(refs);
      },
      () => {
        // the game id couldn't be read: carry on as Badam 7, as before the interface
        onUsable();
        startFollowing(refs);
      }
    );
}

/** This phone opened the table as its creator: a new table, its own link, or "Reopen my last table". */
const createdHere = () => storage.get('sl.host.' + session.tableCode) === '1';

/**
 * Follows the table; first, on the creator's phone, makes sure it may start the table if it doesn't exist (A.24).
 * @param {{table: *, host: *, actions: *, state: *, online: *}} refs  From tableRefs().
 */
function startFollowing(refs) {
  if (!createdHere()) {
    followTable(refs);
    return;
  }
  readyToCreate(refs).then(ready => {
    if (ready) followTable(refs);
  });
}

/**
 * Before the creator's first write (A.24): with both switches off, nothing to check. Otherwise, if the table doesn't
 * exist yet, it may only be started when not paused, and, with keys required, with this browser's key, written
 * alone as the table's first write (so a dropped phone can't leave a presence behind). A refusal is explained on the
 * screen and nothing else is written.
 * @param {{table: *, state: *}} refs
 * @returns {Promise<boolean>}  Whether to follow the table.
 */
async function readyToCreate(refs) {
  const access = await readAccess(session.db);
  if (!access.paused && !access.keysRequired) return true;
  let exists = true;
  try {
    exists = (await refs.state.once('value')).exists();
  } catch (error) {
    return true; // can't tell: carry on as before; the rules decide, and a refusal is explained then
  }
  if (exists) return true;
  if (access.paused) return refuseBeforeFollowing('paused');
  const key = savedHostKey();
  if (!key) return refuseBeforeFollowing('nokey');
  try {
    await refs.table.child('hk').set(key);
  } catch (error) {
    const again = await readAccess(session.db);
    if (again.paused) return refuseBeforeFollowing('paused');
    forgetHostKey();
    return refuseBeforeFollowing('badkey');
  }
  session.hostKeyUsed = key;
  return true;
}

/**
 * The table can't be started and nothing of it was followed yet: say why.
 * @param {CreateRefusal} reason
 * @returns {false}
 */
function refuseBeforeFollowing(reason) {
  session.closed = true;
  session.gameState = null;
  screen.netStatus('');
  screen.showCreateRefused(reason);
  return false;
}

/** The rules refused this creator's new table while it was following it (the switches changed meanwhile). */
function explainRefusedTable() {
  readAccess(session.db).then(access => {
    if (access.paused) closeTable('', 'paused');
    else if (access.keysRequired) {
      const hadKey = !!savedHostKey();
      if (hadKey) forgetHostKey();
      closeTable('', hadKey ? 'badkey' : 'nokey');
    } else screen.render();
  });
}

/**
 * Follows a table this page can play: presence, the lease, the creator's ping, the state, and the lease check
 * timer. A table nobody has touched for 12 h counts as closed, except for its creator.
 * @param {{table: *, host: *, actions: *, state: *, online: *}} refs  From tableRefs().
 */
function followTable(refs) {
  session.tableRef = refs.table;
  session.hostRef = refs.host;
  session.actionsRef = refs.actions;
  // once per page load: the rules keep the first visit's time and refuse the rest anyway
  let seenRecorded = false;
  setInterval(sampleConcurrency, CONC_CHECK_MS);
  session.awaitingLease = createdHere();
  session.db.ref('.info/connected').on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      if (snapshot.val() !== true) {
        screen.netStatus('Reconnecting…');
        return;
      }
      announcePresence(session.tableRef, session.playerId, session.nick, serverTimestamp).catch(() => {
        // refused (A.24): this phone's new table was paused or needs a key since it checked; at a missing table
        // someone else made, the state listener explains instead
        if (createdHere() && !session.remoteState && !session.isHost && !session.closed)
          explainRefusedTable();
      });
      if (!seenRecorded) {
        seenRecorded = true;
        recordSeenAtTable(statsSink, session.tableCode, session.playerId);
      }
      screen.netStatus(currentLease ? '' : 'Opening the table…');
      setTimeout(checkLease, 300);
    }
  );
  refs.online.on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      const before = session.online;
      session.presence = snapshot.val() || {};
      // remember when someone dropped, so the table can show "reconnecting…" for a little while (A.17)
      for (const playerId of before)
        if (!(playerId in session.presence)) session.wentOffline[playerId] = Date.now();
      session.online = new Set(Object.keys(session.presence));
      session.presenceLoaded = true;
      if (!session.isHost) screen.render();
      // join asks expire when the asker leaves (A.21): the host drops them at once, so they don't come back with them
      const hostContext = {
        isOnline: (/** @type {string} */ playerId) => session.online.has(playerId),
        myId: session.playerId,
      };
      if (session.isHost && session.gameState && dropAsksOfAbsent(session.gameState, hostContext))
        saveState();
      sampleConcurrency();
      screen.presenceChanged();
    }
  );
  session.hostRef.on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      currentLease = snapshot.val();
      leaseEmptySince = currentLease ? 0 : leaseEmptySince || now();
      if (session.isHost) {
        if (currentLease && currentLease.k !== session.playerId) stepDown();
        return;
      }
      const state = /** @type {GameState} */ (session.gameState);
      let status = '';
      if (!currentLease) {
        if (!stateLoaded || !state.seats.length) status = 'Waiting for the host to open the table…';
        else if (state.phase === 'lobby' && !iAmCreator())
          status =
            'The host stepped away — if they’re not back in about a minute and a half, someone takes over…';
        else status = 'The host stepped away — someone will take over in a few seconds…';
      }
      screen.netStatus(status);
    }
  );
  // the admin closed the table (A.17): a marker t/<code>/closed; this page stops and says so
  session.tableRef.child('closed').on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      if (snapshot.val()) closeTable('This table was closed.');
    }
  );
  session.tableRef.child('own').on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      creatorPingAt = +snapshot.val() || 0;
    }
  );
  refs.state.on(
    'value',
    /** @param {*} snapshot */ snapshot => {
      const stored = parseStoredState(snapshot.val());
      const remote = stored ? fromStored(stored) : null;
      session.remoteState = remote;
      const first = !stateLoaded;
      stateLoaded = true;
      if (first && !remote && !createdHere()) {
        // a link to a table that's gone: while new tables are paused, say so (it couldn't be started again) (A.24)
        session.closed = true; // no lease checks while the switches are read
        readAccess(session.db).then(access =>
          closeTable('This table doesn’t exist yet, or it has closed.', access.paused ? 'paused' : undefined)
        );
        return;
      }
      if (first && remote && now() - (remote.updatedAt || 0) > TABLE_CLOSED_AFTER_MS && !createdHere()) {
        closeTable('This table has closed.');
        return;
      }
      if (first) checkLease();
      if (!session.isHost && remote) {
        session.gameState = remote;
        session.hasState = true;
        const me = seatOfPlayer(remote, session.playerId);
        if (session.pendingTap && (remote.phase !== 'play' || remote.turn !== me)) session.pendingTap = null;
        screen.render();
      }
    }
  );
  setInterval(checkLease, LEASE_CHECK_MS);
}

/**
 * The table is closed (untouched for 12 h, missing, or closed by the admin): stop following it and say why.
 * @param {string} message
 * @param {CreateRefusal} [refusal]  It can't be started either (A.24): this explanation replaces the message.
 */
function closeTable(message, refusal) {
  const wasHost = session.isHost;
  session.isHost = false;
  session.closed = true; // no more lease checks: a closed table must not come back
  try {
    if (wasHost) session.hostRef.onDisconnect().cancel();
    // refused when the table doesn't exist (A.24: deleting needs it to); nothing to remove then
    session.tableRef
      .child('online/' + session.playerId)
      .remove()
      .catch(() => {});
  } catch (error) {
    // already gone
  }
  // stop following every part of the table, so nothing redraws over the message
  for (const part of ['state', 'online', 'host', 'own', 'closed', 'acts']) session.tableRef.child(part).off();
  session.tableRef.off();
  session.gameState = null;
  screen.netStatus('');
  if (refusal) screen.showCreateRefused(refusal);
  else screen.showClosed(message);
}

// ---------------------------------------------------------------------------------------------------------------
// Leaving, new tables, my name
// ---------------------------------------------------------------------------------------------------------------

/**
 * Opens a table on this phone as its creator (a new link, or reopening the last one).
 * @param {string} code
 * @param {boolean} seatMe  Seat me when I arrive.
 * @param {boolean} isNew   Show the setup screen first.
 */
export function goToTable(code, seatMe, isNew) {
  storage.set('sl.host.' + code, '1');
  if (isNew) storage.set('sl.setup.' + code, '1');
  storage.set('sl.lasthost', code);
  if (seatMe) storage.set('sl.autoseat.' + code, '1');
  location.href = location.pathname + '?t=' + code;
}

/**
 * Leaves the table: the host leaves its own seat and frees the lease; others send "leave" (the AI takes over a
 * seat mid-round). Then `then` runs, after a moment for the writes to go out.
 * @param {() => void} then
 */
export function leaveTable(then) {
  const state = session.gameState;
  if (state && session.tableRef) {
    if (session.isHost) {
      leaveSeat(state, session.playerId, engineEnv);
      saveState();
      session.hostRef.remove();
    } else if (seatOfPlayer(state, session.playerId) >= 0) {
      sendAction(session.actionsRef, {
        playerId: session.playerId,
        type: 'leave',
        data: {},
        nick: session.nick,
      });
    }
    session.tableRef.child('online/' + session.playerId).remove();
  }
  storage.set('sl.host.' + session.tableCode, '');
  if (storage.get('sl.lasthost') === session.tableCode) storage.set('sl.lasthost', '');
  setTimeout(then, 700);
}

/** @type {{presence?: number, save?: number}} */
const renameTimers = {};

/**
 * I typed a new name: tell the table (presence; my seat's name through the host) after a short pause.
 * @param {string} nick
 */
export function rename(nick) {
  session.nick = nick;
  storage.set('sl.nick', nick);
  clearTimeout(renameTimers.presence);
  renameTimers.presence = setTimeout(() => {
    if (!session.tableRef) return;
    session.tableRef.child('online/' + session.playerId).update({ nick, v: PAGE_PROTOCOL });
    if (!session.isHost && session.gameState && seatOfPlayer(session.gameState, session.playerId) >= 0) {
      sendAction(session.actionsRef, { playerId: session.playerId, type: 'nick', data: {}, nick });
    }
  }, 600);
  if (session.isHost && session.gameState) {
    const seat = seatOfPlayer(session.gameState, session.playerId);
    if (seat >= 0 && nick) session.gameState.seats[seat].name = nick;
    session.gameState.hostName = nick;
    clearTimeout(renameTimers.save);
    renameTimers.save = setTimeout(saveState, 800);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The host's turn loop and update check
// ---------------------------------------------------------------------------------------------------------------

/** When each away person was first seen gone (the AI moves faster once they've been gone 30 s). @type {Object<string, number>} */
const awaySince = {};
let lastLoopAt = 0;
let holdUntil = 0;

/**
 * The host's turn loop: moves for AI players after their think time, for people out of time or away, and passes
 * for older pages that have no Pass button. A phone that was asleep waits a moment first, so taps already queued
 * arrive before any timeout.
 */
export function startHostLoop() {
  setInterval(() => {
    const time = now();
    if (time - lastLoopAt > WAKE_GAP_MS) holdUntil = time + WAKE_HOLD_MS;
    lastLoopAt = time;
    const state = session.gameState;
    if (
      !session.isHost ||
      !state ||
      state.phase !== 'play' ||
      time < holdUntil ||
      time - hostConfirmedAt > HOST_WRITE_STALE_MS
    )
      return;
    const player = state.seats[state.turn];
    if (!player) return;
    const isAway =
      !player.isAI && !session.online.has(player.playerId) && player.playerId !== session.playerId;
    if (isAway) awaySince[player.playerId] = awaySince[player.playerId] || time;
    else delete awaySince[player.playerId];
    const deadline = turnDeadline(
      state,
      {
        isAway,
        awayForMs: isAway ? time - awaySince[player.playerId] : 0,
        isMe: player.playerId === session.playerId,
        pageProtocol: (session.presence[player.playerId] || {}).v,
      },
      engineEnv.game
    );
    if (time - state.turnStartsAt < deadline.dueMs) return;
    if (moveForTurn(state, deadline.reason, engineEnv)) saveState();
  }, HOST_LOOP_MS);
}

let checkingVersion = false;
/** How often the host looks for a newer page between rounds. */
const VERSION_CHECK_MS = 300000;

/** The host's page checks whether a newer version is live (on becoming host, at each round end, every 5 min). */
export function checkForNewVersion() {
  if (!session.isHost || !window.fetch || checkingVersion) return;
  checkingVersion = true;
  fetchLiveVersion(location.pathname, Date.now())
    .then(live => {
      if (live && isNewerVersion(live, VERSION) && live !== session.newVersion) {
        session.newVersion = live;
        screen.render();
      }
    })
    .catch(() => {})
    .finally(() => {
      checkingVersion = false;
    });
}

/** Between rounds, the host checks for a new version every few minutes. */
export function startVersionChecks() {
  setInterval(() => {
    if (session.isHost && session.gameState && session.gameState.phase !== 'play') checkForNewVersion();
  }, VERSION_CHECK_MS);
}
