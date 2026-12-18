// @ts-check
/**
 * chat.js — table chat (A.25): a speech bubble at the sender's seat, the watchers' line, the 💬 tray of quick
 * phrases, the history sheet with its unread count, and typing mode (the input above the keyboard, the hand hidden,
 * the table fitted into the space that's left).
 *
 * Where a message shows: at the seat named by its playerId; a message from an older host has none, so it goes to the
 * seat whose player has the author's name. Anyone else (a watcher) gets the one-line watchers' line. In the lobby,
 * and while a show covers the table, seated players' messages use the bubbles at the top, as before A.25.
 *
 * Typing mode places the input from visualViewport (iOS Safari doesn't resize the page for the keyboard; Android
 * Chrome does), and shrinks only the pile to fit: the seats, card counts and bubble bands keep their size.
 *
 * Depends on: session.js, storage.js, ui/view.js, ui/dom.js, ui/show.js, ui/board.js (fitting the round). Never put here: Firebase code (requests go
 * through the send function controls.js passes in), game rules, or what a phrase means to the game (a game module
 * names its phrase ids; their wording is here).
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import { byId, escapeHtml, bubble } from './dom.js?v=A.25';
import { showOpen } from './show.js?v=A.25';
import { game, mySeat, seatColor, activeGame } from './view.js?v=A.25';
import { fitBoard } from './board.js?v=A.25';

/** @typedef {import('../model/schema.js').ChatMessage} ChatMessage */
/** @typedef {(type: string, data: Object<string, *>) => void} Send */

// ---------------------------------------------------------------------------------------------------------------
// Quick phrases: ids are stored with a message, the words live here (the personality layer may swap them later)
// ---------------------------------------------------------------------------------------------------------------

/** The common phrases, in the tray's order (PERSONALITY.md's plain tone). */
const COMMON_PHRASES = [
  ['nice', 'Nice one! 👏'],
  ['wah', 'Wah!'],
  ['shabbas', 'Shabbas!'],
  ['nothing', 'Arre, nothing for me'],
  ['hurry', 'Hurry up 😄'],
  ['gg', 'Good game 🙏'],
  ['more', 'One more round?'],
];

/** The words for the games' own phrase ids (a game module lists its ids in `phrases`). */
const GAME_PHRASES = { sevens: 'Who’s sitting on the 7s?' };

/** @type {Object<string, string>} */
const PHRASE_TEXT = Object.assign(Object.fromEntries(COMMON_PHRASES), GAME_PHRASES);

/** The tray's phrase ids: the common ones, then the game's own. @returns {string[]} */
function trayPhraseIds() {
  const own = (activeGame().phrases || []).filter(id => PHRASE_TEXT[id]);
  return COMMON_PHRASES.map(([id]) => id).concat(own);
}

/**
 * A message's words for this reader: a known phrase in this page's wording, otherwise the text as sent.
 * @param {ChatMessage} message
 */
const messageText = message => (message.phrase && PHRASE_TEXT[message.phrase]) || message.text;

// ---------------------------------------------------------------------------------------------------------------
// Bubbles at the seat, and the watchers' line
// ---------------------------------------------------------------------------------------------------------------

/** A bubble stays 4 s, a second longer per 30 characters, up to 7 s (decided by Nikhil). */
const BUBBLE_MIN_MS = 4000;
const BUBBLE_MAX_MS = 7000;
const BUBBLE_MS_PER_CHAR = 1000 / 30;
/** At most this many new messages are shown at once (a burst after a reconnect stays readable). */
const MESSAGES_SHOWN = 8;
/** Bubbles off in ⚙ My settings (per phone). */
const BUBBLES_STORAGE = 'sl.bub';

/** @param {string} text @returns {number} How long its bubble stays. */
export const bubbleMs = text =>
  Math.min(BUBBLE_MAX_MS, BUBBLE_MIN_MS + Math.round(text.length * BUBBLE_MS_PER_CHAR));

/** Bubbles on for this phone (the default). */
export const bubblesOn = () => storage.get(BUBBLES_STORAGE) !== '0';

/** @param {boolean} on */
export function setBubblesOn(on) {
  storage.set(BUBBLES_STORAGE, on ? '1' : '0');
  document.body.classList.toggle('nobub', !on);
  if (!on) {
    document.querySelectorAll('.sbub').forEach(element => element.remove());
    byId('wline').classList.remove('show');
  }
}

/**
 * The seat a message belongs to, or -1 (a watcher). Without a playerId (an older host), the seat whose person has
 * the author's name.
 * @param {ChatMessage} message
 * @returns {number}
 */
export function seatOfMessage(message) {
  const seats = game().seats;
  if (message.playerId) return seats.findIndex(seat => seat.playerId === message.playerId);
  return seats.findIndex(seat => !seat.isAI && seat.name === message.author);
}

/** The newest message time already shown (null until the first state). @type {number|null} */
let lastChatAt = null;
/** Messages since the history was last open. */
let unreadCount = 0;

/** New messages: a bubble each (not the ones already there when the page opened), counted until the history opens. */
export function checkChat() {
  const chat = game().chat || [];
  const newest = chat.reduce((latest, message) => Math.max(latest, message.at || 0), 0);
  if (lastChatAt === null) {
    if (session.hasState) lastChatAt = newest;
    return;
  }
  if (newest <= lastChatAt) return;
  const since = lastChatAt;
  for (const message of chat.filter(message => message.at > since).slice(-MESSAGES_SHOWN)) {
    showMessage(message);
    if (byId('chatsheet').hidden) unreadCount++;
  }
  lastChatAt = newest;
  drawUnread();
}

/** @param {ChatMessage} message */
function showMessage(message) {
  const seat = seatOfMessage(message);
  const text = messageText(message);
  const who = seat >= 0 && seat === mySeat() ? 'You' : String(message.author || 'Guest');
  byId('chatsr').textContent = who + ': ' + text;
  if (!bubblesOn()) return;
  if (seat < 0) return watcherLine(who, text);
  const chip = /** @type {HTMLElement|null} */ (document.querySelector(`.chip[data-p="${seat}"]`));
  if (!chip || showOpen()) return bubble(`<b>${escapeHtml(who)}</b>: ${escapeHtml(text)}`);
  seatBubble(seat, chip, text);
}

/**
 * The bubble in the band between the sender's row and the pile, as wide as the seat's column, at most 2 lines.
 * A newer message from the same seat replaces it. Tapping it opens the history.
 * @param {number} seat
 * @param {HTMLElement} chip
 * @param {string} text
 */
function seatBubble(seat, chip, text) {
  const top = !!chip.closest('#chT');
  const row = byId(top ? 'bubT' : 'bubB');
  document.querySelectorAll(`.sbub[data-p="${seat}"]`).forEach(element => element.remove());
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'sbub ' + (top ? 'dn' : 'up');
  element.dataset.a = 'chathist';
  element.dataset.p = String(seat);
  element.style.setProperty('--pc', seatColor(seat));
  element.innerHTML = `<span>${escapeHtml(text)}</span>`;
  const ms = bubbleMs(text);
  element.style.animationDuration = ms + 'ms';
  row.appendChild(element);
  placeBubble(element);
  setTimeout(() => element.remove(), ms);
}

/** Lines a bubble up with its seat's column (chips move when the screen turns or the table changes). @param {HTMLElement} element */
function placeBubble(element) {
  const chip = /** @type {HTMLElement|null} */ (
    document.querySelector(`.chip[data-p="${element.dataset.p}"]`)
  );
  const row = /** @type {HTMLElement} */ (element.parentElement);
  if (!chip || !row) return element.remove();
  // the layout box, not the drawn one: a chip may be mid-animation (scaled)
  element.style.left = chip.offsetLeft - row.offsetLeft + 'px';
  element.style.width = chip.offsetWidth + 'px';
}

/** Re-aligns the bubbles showing (after the chips are redrawn or the screen changes size). */
export function placeBubbles() {
  document.querySelectorAll('.sbub').forEach(element => placeBubble(/** @type {HTMLElement} */ (element)));
}

/** @type {number|undefined} */
let watcherTimer;

/**
 * A watcher's message: one line where the table's notices show (just above the input while typing).
 * @param {string} name
 * @param {string} text
 */
function watcherLine(name, text) {
  const element = byId('wline');
  element.textContent = '👀 ' + name + ': ' + text;
  element.classList.add('show');
  clearTimeout(watcherTimer);
  watcherTimer = setTimeout(() => element.classList.remove('show'), bubbleMs(text));
}

// ---------------------------------------------------------------------------------------------------------------
// The 💬 tray and the history sheet
// ---------------------------------------------------------------------------------------------------------------

/** It's my turn in a round: typing mode then shows a warning with a way back to the hand. */
export function isMyTurn() {
  const state = session.gameState;
  return !!state && state.phase === 'play' && mySeat() >= 0 && state.turn === mySeat();
}

/** The unread count on 💬 and in the tray's History button. */
function drawUnread() {
  byId('unread').textContent = unreadCount ? String(unreadCount) : '';
  const history = document.querySelector('#chattray [data-a=chathist]');
  if (history) history.textContent = 'History' + (unreadCount ? ` · ${unreadCount} new` : '');
}

/** The button that opens typing mode (also on my turn: a message may be urgent, Nikhil 2026-12-18). */
function typeButtonHtml() {
  return '<button type="button" class="ctype" data-a="chattype">⌨ Type a message…</button>';
}

/** Draws the tray's contents (the phrases, typing, history). */
function drawTray() {
  const phrases = trayPhraseIds()
    .map(id => `<button type="button" data-a="phrase" data-q="${id}">${escapeHtml(PHRASE_TEXT[id])}</button>`)
    .join('');
  byId('chattray').innerHTML =
    `<div class="phr">${phrases}</div>` +
    `<div class="crow">${typeButtonHtml()}<button type="button" class="alt" data-a="chathist"></button></div>`;
  drawUnread();
}

/** Opens or closes the tray. @param {boolean} open */
function setTray(open) {
  const tray = byId('chattray');
  if (open) drawTray();
  tray.hidden = !open;
  byId('chatb').setAttribute('aria-expanded', String(open));
}

/**
 * 💬: back to typing if a draft waits, otherwise the tray opens or closes.
 */
export function chatButton() {
  const draft = /** @type {HTMLInputElement} */ (byId('msg')).value.trim();
  if (draft) return enterTyping();
  setTray(byId('chattray').hidden);
}

/**
 * A phrase from the tray: sent as an ordinary message with its id, and the tray closes.
 * @param {string} id
 * @param {Send} send
 */
export function sendPhrase(id, send) {
  if (!PHRASE_TEXT[id]) return;
  send('ch', { text: PHRASE_TEXT[id], phrase: id });
  setTray(false);
}

/** The history sheet's messages, in the seats' colours, watchers in italics. Only drawn while it's open. */
export function drawChatLog() {
  if (byId('chatsheet').hidden) return;
  const log = byId('chatlog');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  const me = mySeat();
  const html =
    (game().chat || [])
      .map(message => {
        const seat = seatOfMessage(message);
        const name = seat >= 0 && seat === me ? 'You' : message.author;
        const style = seat >= 0 ? ` style="--pc:${seatColor(seat)}"` : '';
        return `<p class="${seat >= 0 ? '' : 'w'}"${style}><b>${escapeHtml(name)}${seat >= 0 ? '' : ' 👀'}:</b> ${escapeHtml(messageText(message))}</p>`;
      })
      .join('') || '<p class="note">Chat with the table here.</p>';
  if (log.dataset.h !== html) {
    log.dataset.h = html;
    log.innerHTML = html;
  }
  const foot = byId('chatfoot');
  const button = typeButtonHtml();
  if (foot.dataset.h !== button) {
    foot.dataset.h = button;
    foot.innerHTML = button;
  }
  if (atEnd) log.scrollTop = log.scrollHeight;
}

/** Opens the history sheet (from the tray or a bubble); it clears the unread count. */
export function openHistory() {
  setTray(false);
  if (isTyping()) exitTyping();
  byId('chatsheet').hidden = false;
  unreadCount = 0;
  drawUnread();
  drawChatLog();
  const log = byId('chatlog');
  log.scrollTop = log.scrollHeight;
}

/** Closes the tray, the history and typing mode (another panel opened, or this person may no longer speak). */
export function closeChat() {
  setTray(false);
  byId('chatsheet').hidden = true;
  if (isTyping()) exitTyping();
}

/**
 * A tap somewhere on the page: closes whatever chat part it was outside of.
 * @param {HTMLElement} target
 */
export function closeChatOutside(target) {
  if (!byId('chattray').hidden && !target.closest('#chattray,#chatb')) setTray(false);
  if (!byId('chatsheet').hidden && !target.closest('#chatsheet,#chatb,.sbub'))
    byId('chatsheet').hidden = true;
  if (isTyping() && !target.closest('#chatbar')) exitTyping();
}

// ---------------------------------------------------------------------------------------------------------------
// Typing mode
// ---------------------------------------------------------------------------------------------------------------

/**
 * The input bar's height, the line kept free just above it (the watchers' line, or the taller "your turn" warning),
 * and the gap below the table.
 */
const BAR_PX = 56;
const WATCHER_LINE_PX = 30;
const TURN_WARNING_PX = 50;
const TABLE_GAP_PX = 4;
/** The pile's narrowest width while typing, and the widest (the board's own max-width). */
const PILE_MIN_PX = 90;
const PILE_MAX_PX = 460;
/** Steps of the search for the widest pile that fits. */
const FIT_STEPS = 12;

/** Typing mode is open (the input above the keyboard). */
export const isTyping = () => document.body.classList.contains('typing');

/**
 * Typing mode: the input just above the keyboard (where the hand was), the hand, status, scores and header hidden,
 * the table fitted above. Called straight from a tap, so the phone opens its keyboard.
 */
export function enterTyping() {
  setTray(false);
  byId('chatsheet').hidden = true;
  document.body.classList.add('typing');
  byId('chatbar').hidden = false;
  const input = /** @type {HTMLInputElement} */ (byId('msg'));
  input.focus({ preventScroll: true });
  readViewport();
  drawTurnWarning(isMyTurn());
  fitTable();
}

/** Leaves typing mode. The draft stays in the input for the next time (💬 reopens it). */
export function exitTyping() {
  document.body.classList.remove('typing');
  byId('chatbar').hidden = true;
  const input = byId('msg');
  if (document.activeElement === input) input.blur();
  drawTurnWarning(false);
  byId('board').style.maxWidth = '';
  fitBoard(true);
  placeBubbles();
}

/**
 * "Play now" on the turn warning: back to the hand, the draft kept for later (💬 reopens it).
 */
export function playNow() {
  exitTyping();
  try {
    byId('me').scrollIntoView({ block: 'nearest' });
  } catch (error) {
    // older browsers: no scrolling options
  }
}

/**
 * The warning above the input while it's my turn and I'm typing: the turn chime plays as usual, and I choose when to
 * go back to the hand, so a message about the game can still go out first.
 * @param {boolean} shown
 */
function drawTurnWarning(shown) {
  const warning = byId('turnwarn');
  if (warning.hidden === !shown) return;
  warning.hidden = !shown;
  document.body.classList.toggle('turnwarn', shown);
}

/**
 * Sends what's typed; typing mode stays open (the Send button never takes the focus) for quick back-and-forth.
 * @param {Send} send
 */
export function sendTyped(send) {
  const input = /** @type {HTMLInputElement} */ (byId('msg'));
  const text = input.value.trim();
  if (!text) return;
  send('ch', { text });
  input.value = '';
}

/** The round's show was open at the last redraw. */
let showWasOpen = false;

/**
 * After each state: a show starting closes the tray, the history and typing mode (the draft stays). On my turn,
 * typing mode stays open with a warning above the input. While typing the table is fitted again, since the seats
 * may have changed.
 */
export function drawTyping() {
  const showing = showOpen();
  if (showing && !showWasOpen) closeChat();
  showWasOpen = showing;
  if (!isTyping()) return;
  if (showing) return exitTyping();
  drawTurnWarning(isMyTurn());
  fitTable();
}

/** The visible area's height and top, from visualViewport where there is one (else the window). */
function readViewport() {
  const viewport = window.visualViewport;
  const height = viewport ? viewport.height : innerHeight;
  const top = viewport ? viewport.offsetTop : 0;
  const root = document.documentElement.style;
  root.setProperty('--vvh', height + 'px');
  root.setProperty('--vvt', top + 'px');
  return height;
}

/** The widest pile that keeps the whole table above the input bar; the seats and bubble bands keep their size. */
function fitTable() {
  const line = byId('turnwarn').hidden ? WATCHER_LINE_PX : TURN_WARNING_PX;
  const room = readViewport() - BAR_PX - line - TABLE_GAP_PX;
  const felt = /** @type {HTMLElement} */ (document.querySelector('.felt'));
  const board = byId('board');
  board.style.maxWidth = PILE_MAX_PX + 'px';
  if (felt.offsetHeight > room) {
    let low = PILE_MIN_PX;
    let high = PILE_MAX_PX;
    for (let step = 0; step < FIT_STEPS; step++) {
      const middle = (low + high) / 2;
      board.style.maxWidth = middle + 'px';
      if (felt.offsetHeight > room) high = middle;
      else low = middle;
    }
    board.style.maxWidth = Math.floor(low) + 'px';
  }
  placeBubbles();
}

/**
 * Typing mode ends when the input loses the focus to something else (the phone's own Done or back key, another
 * field); Send keeps it, since its button never takes the focus.
 */
export function inputLeft() {
  setTimeout(() => {
    if (isTyping() && document.activeElement !== byId('msg')) exitTyping();
  }, 0);
}

/** Follows the keyboard: placing the bar and fitting the table whenever the visible area changes. */
export function followViewport() {
  const viewport = window.visualViewport;
  const update = () => (isTyping() ? fitTable() : placeBubbles());
  if (viewport) {
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', () => readViewport());
  }
  addEventListener('resize', update);
  document.body.classList.toggle('nobub', !bubblesOn());
}
