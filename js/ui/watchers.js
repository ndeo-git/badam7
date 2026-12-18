// @ts-check
/**
 * watchers.js — the people watching and joining a table (A.21): the small 👀 chip on the felt and the popup it opens
 * with their names, and the host's ✋ badge for join asks. Built from presence (t/<code>/online), which every phone
 * already follows, and the host's questions in the state: nothing here writes.
 *
 * Watcher names take no space on the screen (Nikhil, 2026-12-15): the chip shows only a count, and only when someone
 * is watching; the names are one tap away.
 *
 * Join asks never interrupt the host (Nikhil, 2026-12-15): they collect in one badge, "✋ 3 want to join", and a tap
 * opens a list where the host seats someone: an AI's seat with its points, a seat an AI holds for someone who left
 * (a second tap), or an open seat. An ask expires when the asker leaves. At a table with no watchers the host hears
 * about asks at most once per round, quietly.
 *
 * Join notices (built on each phone from presence and the seats, so nothing is written): "Priya joined", "Rohan is
 * watching 👀", and quieter "Kaka is away" / "Rohan left", grouped when several come within 3 s, never for what the
 * page finds on load or for this phone. With them a join alert, a soft chime and a buzz: everyone for a new player,
 * only the host for a new watcher or ask; at most one per 10 s, never on top of "your turn". The host can turn the
 * watcher notices (and their alerts) off for the whole table.
 *
 * The host's popup also holds the watchers' chat switch and a Mute button per watcher. A watcher who may not speak
 * loses the chat box and the emoji bar (the host drops what they send anyway).
 *
 * Depends on: session.js, engine/round.js (seat lookup), ui/dom.js, ui/sound.js, ui/view.js, ui/chat.js. Used by: render.js (each redraw), controls.js (taps), main.js
 * (presence changes).
 * Never put here: Firebase code or game rules; the host's choices go through controls.js.
 */

import { session } from '../session.js?v=A.25';
import { byId, escapeHtml, toast } from './dom.js?v=A.25';
import {
  game,
  watchers,
  tableSettings,
  tableSeatLimit,
  iMaySpeak,
  isMuted,
  mySeat,
  nameOf,
} from './view.js?v=A.25';
import { seatOfPlayer } from '../engine/round.js?v=A.25';
import { joinChime, msSinceTurnSound } from './sound.js?v=A.25';
import { closeChat } from './chat.js?v=A.25';

/** Is the "Watching" popup open? Only on this phone. */
let panelOpen = false;
/** Is the host's join list open? */
let joinListOpen = false;
/** Join asks the host has already heard about, by question id; null until the first redraw (nothing said on load). */
let asksSeen = /** @type {Set<string>|null} */ (null);
/** The round in which the host last heard "Someone asked to join" at a table with no watchers. */
let quietToastRound = -1;
/** Could I speak at the last redraw? null before the first, so nothing is said on load. @type {boolean|null} */
let couldSpeak = null;

// ---------------------------------------------------------------------------------------------------------------
// The 👀 chip
// ---------------------------------------------------------------------------------------------------------------

/** The 👀 chip: "👀 2" while anyone watches, hidden otherwise; it also keeps the open popup up to date. */
export function drawWatcherChip() {
  noticeComings();
  const chip = byId('wchip');
  const count = session.tableCode ? watchers().length : 0;
  chip.hidden = count === 0;
  if (count) {
    const text = '👀 ' + count;
    if (chip.textContent !== text) chip.textContent = text;
    chip.setAttribute('aria-label', count + (count === 1 ? ' person' : ' people') + ' watching');
  } else {
    panelOpen = false;
  }
  drawWatchPanel();
}

// ---------------------------------------------------------------------------------------------------------------
// The "Watching" popup
// ---------------------------------------------------------------------------------------------------------------

/** Is the "Watching" popup open? */
export const isWatchPanelOpen = () => panelOpen;

/**
 * Opens or closes the "Watching" popup.
 * @param {boolean} open
 */
export function setWatchPanel(open) {
  panelOpen = open && watchers().length > 0;
  byId('wchip').setAttribute('aria-expanded', String(panelOpen));
  drawWatchPanel();
}

/** The popup: who is watching. */
function drawWatchPanel() {
  const panel = byId('watchpanel');
  if (!panelOpen) {
    panel.hidden = true;
    return;
  }
  const list = watchers();
  const host = session.isHost;
  const chatOn = tableSettings().watchersChat !== false;
  const rows = list
    .map(watcher => {
      const you = watcher.playerId === session.playerId ? ' (you)' : '';
      const muted = isMuted(watcher.playerId);
      const mute =
        host && !you && chatOn
          ? `<button type="button" class="b-quiet" data-a="mute" data-k="${escapeHtml(watcher.playerId)}" data-v="${muted ? 0 : 1}">${muted ? 'Unmute' : 'Mute'}</button>`
          : '';
      const asked = host && openAsks().some(question => question.playerId === watcher.playerId);
      const seat = asked ? '<button type="button" data-a="joins">Give a seat</button>' : '';
      return `<li><span class="nm">${escapeHtml(watcher.name)}${you}${muted ? ' 🔇' : ''}</span>${seat}${mute}</li>`;
    })
    .join('');
  const chatSwitch = host
    ? `<div class="opt"><span class="lbl">Watchers can chat and react</span><button type="button" class="sw" role="switch" aria-checked="${chatOn}" aria-label="Watchers can chat and react" data-a="set" data-f="wcr" data-v="${chatOn ? 0 : 1}"></button></div>`
    : '';
  const html =
    `<div class="cph"><b>Watching (${list.length})</b><button type="button" class="x" data-a="watchx">Close</button></div>` +
    `<ul class="wlist">${rows}</ul>${chatSwitch}<p class="note">Watchers see the cards played, never anyone’s hand.</p>`;
  if (panel.dataset.h !== html) {
    panel.innerHTML = html;
    panel.dataset.h = html;
  }
  panel.hidden = false;
}

// ---------------------------------------------------------------------------------------------------------------
// A watcher who may not speak
// ---------------------------------------------------------------------------------------------------------------

/**
 * Hides the chat box and the emoji bar from a watcher who may not speak (muted, watchers' chat off, or no watchers),
 * and says why once when it changes. Players always may.
 */
export function drawSpeakState() {
  const may = iMaySpeak();
  document.body.classList.toggle('nospeak', !may);
  if (!may) closeChat();
  if (couldSpeak === true && !may && mySeat() < 0)
    toast(isMuted(session.playerId) ? 'The host muted you' : 'Chat is for the players at this table');
  if (couldSpeak === false && may && mySeat() < 0) toast('You can chat and react again');
  couldSpeak = may;
}

// ---------------------------------------------------------------------------------------------------------------
// Join asks: the host's ✋ badge and list
// ---------------------------------------------------------------------------------------------------------------

/**
 * The join asks the host can answer now: askers who are online and not yet seated or waiting (an ask expires when
 * the asker leaves; the host also drops it from the state at its next write).
 * @returns {import('../model/schema.js').HostQuestion[]}
 */
export function openAsks() {
  const state = game();
  if (!session.isHost || !state) return [];
  const waiting = new Set((state.waitingSeats || []).map(seat => seat.playerId));
  return (state.hostQuestions || []).filter(question => {
    const playerId = /** @type {string} */ (question.playerId);
    return (
      question.type === 'join' &&
      session.online.has(playerId) &&
      seatOfPlayer(state, playerId) < 0 &&
      !waiting.has(playerId)
    );
  });
}

/** The ✋ badge (host only), the join list, and the host's notice about new asks. */
export function drawJoinBadge() {
  const badge = byId('jbadge');
  const asks = openAsks();
  badge.hidden = asks.length === 0;
  if (asks.length) {
    const text = '✋ ' + asks.length + (asks.length === 1 ? ' wants to join' : ' want to join');
    if (badge.textContent !== text) badge.textContent = text;
  } else {
    joinListOpen = false;
  }
  noticeNewAsks(asks);
  drawJoinList(asks);
}

/**
 * Tells the host about new asks once. With watchers allowed, a toast names them; at a table with no watchers, at most
 * one quiet "Someone asked to join" per round, never more.
 * @param {import('../model/schema.js').HostQuestion[]} asks
 */
function noticeNewAsks(asks) {
  const fresh = asks.filter(question => !asksSeen || !asksSeen.has(question.id));
  const firstDraw = !asksSeen;
  asksSeen = new Set([...(asksSeen || []), ...asks.map(question => question.id)]);
  if (firstDraw || !fresh.length) return;
  if (tableSettings().watchers === 'none') {
    const round = game().round || 0;
    if (quietToastRound === round) return;
    quietToastRound = round;
    showNotice('Someone asked to join', true);
    return;
  }
  for (const question of fresh) addNotice('ask', question.name, true);
}

/** Is the host's join list open? */
export const isJoinListOpen = () => joinListOpen;

/**
 * Opens or closes the host's join list.
 * @param {boolean} open
 */
export function setJoinList(open) {
  joinListOpen = open && openAsks().length > 0;
  byId('jbadge').setAttribute('aria-expanded', String(joinListOpen));
  if (joinListOpen) setWatchPanel(false);
  drawJoinList(openAsks());
}

/**
 * The join list: one row per asker, with the seats the host can give them.
 * @param {import('../model/schema.js').HostQuestion[]} asks
 */
function drawJoinList(asks) {
  const panel = byId('joinpanel');
  if (!joinListOpen) {
    panel.hidden = true;
    return;
  }
  const rows = asks
    .map(
      question =>
        `<li><span class="nm">${escapeHtml(question.name)}</span><div class="btns">${seatChoices(question)}</div></li>`
    )
    .join('');
  const html =
    `<div class="cph"><b>Want to join (${asks.length})</b><button type="button" class="x" data-a="joinx">Close</button></div>` +
    `<ul class="wlist jlist">${rows}</ul><p class="note">An ask goes away when the person leaves.</p>`;
  if (panel.dataset.h !== html) {
    panel.innerHTML = html;
    panel.dataset.h = html;
  }
  panel.hidden = false;
}

/**
 * The seats the host can give one asker (A.9's choices, without "Not now": an ask just waits or expires). An AI's
 * seat comes with its points (mid-round, with its hand at once); a seat an AI holds for someone who left needs a
 * second tap (A.17); an open seat starts at the highest total, from the next deal if a round is on.
 * @param {import('../model/schema.js').HostQuestion} question
 * @returns {string} HTML.
 */
function seatChoices(question) {
  const state = game();
  /** @param {string} choice @param {string} text @param {string} [className] */
  const button = (choice, text, className = '') =>
    `<button type="button" class="${className}" data-a="ask" data-id="${escapeHtml(question.id)}" data-c="${escapeHtml(choice)}">${text}</button>`;
  const isHeld = (/** @type {number} */ seat) => !!state.seats[seat].formerPlayer;
  const aiSeats = state.seats
    .map((_, seat) => seat)
    .filter(seat => state.seats[seat].isAI)
    .sort((a, b) => Number(isHeld(a)) - Number(isHeld(b)) || a - b);
  const takeOver = aiSeats
    .map((seat, index) => {
      const points = state.scores[seat] || 0;
      const seatId = 'seat:' + state.seats[seat].seatId;
      if (!isHeld(seat)) {
        const name = escapeHtml(nameOf(seat).replace(/ \(AI\)$/, ''));
        return button(seatId, `${name}’s seat (${points} pts)`, index ? 'alt' : '');
      }
      const holder = escapeHtml(/** @type {*} */ (state.seats[seat].formerPlayer).name);
      return button(seatId, `${holder}’s seat, held for ${holder} (${points} pts)`, 'alt held').replace(
        'data-a="ask"',
        `data-a="ask" data-held="${holder}"`
      );
    })
    .join('');
  const full = state.seats.length + (state.waitingSeats || []).length >= tableSeatLimit();
  const highest = Math.max(0, ...state.scores);
  const openSeat = full
    ? ''
    : button(
        'new',
        `Open seat${highest ? ' at ' + highest + ' pts' : ''}${state.phase === 'play' ? ', from the next round' : ''}`,
        aiSeats.length ? 'alt' : ''
      );
  return takeOver + openSeat || '<span class="note">No seat to give: the table is full of people.</span>';
}

// ---------------------------------------------------------------------------------------------------------------
// Join notices and alerts
// ---------------------------------------------------------------------------------------------------------------

/** Notices that come within this long of each other show as one ("3 people are watching"). */
const GROUP_QUIET_MS = 800;
const GROUP_MAX_MS = 3000;
/** How long a notice stays up. */
const NOTICE_MS = 3500;
/** At most one join alert (chime and buzz) in this long. */
const ALERT_GAP_MS = 10000;
/** A join alert waits this long after "your turn" played, so the two never sound together. */
const AFTER_TURN_SOUND_MS = 1200;

/** @typedef {'player'|'watcher'|'ask'|'away'|'left'} NoticeKind */

/**
 * Who was here at the last redraw: seated people online, and watchers. null until both the state and presence have
 * arrived: the first look is the starting point, never news.
 * @type {{players: Set<string>, watching: Set<string>, names: Map<string, string>}|null}
 */
let lastSeen = null;
/** Notices waiting to be shown together. @type {Array<{kind: NoticeKind, name: string, aboutWatcher: boolean}>} */
let pending = [];
let groupTimer = 0;
let groupStartedAt = 0;
let noticeTimer = 0;
let lastAlertAt = -Infinity;

/**
 * Compares who is here with the last redraw and queues the news: someone seated came online or took a seat
 * ("joined"), someone started watching, a player went away, a watcher left. Never this phone.
 */
function noticeComings() {
  const state = game();
  if (!state || !state.seats || !session.hasState || !session.presenceLoaded || !session.tableCode) return;
  const me = session.playerId;
  /** @type {Map<string, string>} */
  const names = new Map();
  const players = new Set();
  for (const seat of state.seats) {
    if (seat.isAI || seat.playerId === me) continue;
    names.set(seat.playerId, seat.name);
    if (session.online.has(seat.playerId)) players.add(seat.playerId);
  }
  const watching = new Set();
  for (const watcher of watchers()) {
    if (watcher.playerId === me) continue;
    names.set(watcher.playerId, watcher.name);
    watching.add(watcher.playerId);
  }
  const before = lastSeen;
  lastSeen = { players, watching, names };
  if (!before) return;
  const nameOfId = (/** @type {string} */ id) => names.get(id) || before.names.get(id) || 'Someone';
  const stillSeated = (/** @type {string} */ id) => state.seats.some(seat => seat.playerId === id);
  for (const id of players) if (!before.players.has(id)) addNotice('player', nameOfId(id), false);
  for (const id of watching)
    if (!before.watching.has(id) && !before.players.has(id)) addNotice('watcher', nameOfId(id), true);
  for (const id of before.players)
    if (!players.has(id) && !watching.has(id))
      addNotice(stillSeated(id) ? 'away' : 'left', nameOfId(id), false);
  for (const id of before.watching)
    if (!watching.has(id) && !players.has(id)) addNotice('left', nameOfId(id), true);
}

/**
 * Queues one notice; notices close together show as one. Notices about watchers (watching, a watcher leaving, an
 * ask) are dropped when the host turned them off.
 * @param {NoticeKind} kind
 * @param {string} name
 * @param {boolean} aboutWatcher
 */
function addNotice(kind, name, aboutWatcher) {
  if (aboutWatcher && tableSettings().watcherNotices === false) return;
  pending.push({ kind, name, aboutWatcher });
  const now = Date.now();
  if (!groupStartedAt) groupStartedAt = now;
  clearTimeout(groupTimer);
  const wait = Math.min(GROUP_QUIET_MS, Math.max(0, groupStartedAt + GROUP_MAX_MS - now));
  groupTimer = setTimeout(flushNotices, wait);
}

/** Shows the queued notices as one line, flashes the host's chip, and sounds the join alert if one is due. */
function flushNotices() {
  const batch = pending;
  pending = [];
  groupStartedAt = 0;
  if (!batch.length) return;
  /** @param {NoticeKind} kind */
  const namesOf = kind => batch.filter(item => item.kind === kind).map(item => item.name);
  const parts = [
    groupText(namesOf('player'), 'joined', 'joined'),
    groupText(namesOf('watcher'), 'is watching 👀', 'are watching 👀'),
    groupText(namesOf('ask'), 'wants to join', 'want to join'),
    groupText(namesOf('away'), 'is away', 'are away'),
    groupText(namesOf('left'), 'left', 'left'),
  ].filter(Boolean);
  const quiet = batch.every(item => item.kind === 'away' || item.kind === 'left');
  showNotice(parts.join(' · '), quiet);
  if (session.isHost && batch.some(item => item.kind === 'watcher' || item.kind === 'ask')) flash('wchip');
  const forEveryone = batch.some(item => item.kind === 'player');
  const forHost = session.isHost && batch.some(item => item.kind === 'watcher' || item.kind === 'ask');
  if (forEveryone || forHost) joinAlert();
}

/**
 * "Priya joined", "Priya and Kaka joined", "3 people joined".
 * @param {string[]} names
 * @param {string} one  The verb for one person.
 * @param {string} many  The verb for several.
 */
function groupText(names, one, many) {
  if (!names.length) return '';
  if (names.length === 1) return names[0] + ' ' + one;
  if (names.length === 2) return names[0] + ' and ' + names[1] + ' ' + many;
  return names.length + ' people ' + many;
}

/**
 * The notice line under the header: small, never over the hand or the felt, and taps pass through it.
 * @param {string} text
 * @param {boolean} quiet  Going away or leaving: lighter.
 */
function showNotice(text, quiet) {
  const element = byId('notice');
  element.textContent = text;
  element.classList.toggle('quiet', quiet);
  element.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => element.classList.remove('show'), NOTICE_MS);
}

/** How long a chip stays highlighted. */
const FLASH_MS = 2500;

/** A brief highlight on one of the host's chips. @param {string} id */
function flash(id) {
  const element = byId(id);
  element.classList.remove('flash');
  void element.offsetWidth; // restart the animation
  element.classList.add('flash');
  setTimeout(() => element.classList.remove('flash'), FLASH_MS);
}

/** The join alert: at most one per ALERT_GAP_MS, and never on top of "your turn" (it waits a moment instead). */
function joinAlert() {
  const now = Date.now();
  if (now - lastAlertAt < ALERT_GAP_MS) return;
  lastAlertAt = now;
  const sinceTurn = msSinceTurnSound();
  if (sinceTurn < AFTER_TURN_SOUND_MS) setTimeout(joinChime, AFTER_TURN_SOUND_MS - sinceTurn);
  else joinChime();
}
