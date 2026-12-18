// @ts-check
/**
 * chat.js — table chat (A.25): the newest message in a speech bubble at the sender's seat (or one line at the top
 * of the screen), the chat section under the
 * hand (the last few messages, the quick phrases, "Type a message…"), the unread count on 💬, and typing mode (the
 * input above the keyboard, the hand hidden, the table fitted into the space that's left).
 *
 * The chat section sits right under my hand during a round (the points and recent moves follow it), and below the
 * middle panel otherwise (the lobby's Players card, the scores between rounds). A message's colour is its sender's
 * seat colour: the seat named by its playerId, or, from an older host that doesn't send one, the seat whose person
 * has the author's name. Anyone else is a watcher (👀).
 *
 * Typing mode places the input from visualViewport (iOS Safari doesn't resize the page for the keyboard; Android
 * Chrome does) and shrinks only the pile so the table fits above it; the seats and card counts keep their size.
 *
 * Depends on: session.js, storage.js, ui/view.js, ui/dom.js, ui/show.js, ui/gameview.js. Never put here: Firebase code (requests go
 * through the send function controls.js passes in), game rules, or what a phrase means to the game (a game module
 * names its phrase ids; their wording is here).
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import { byId, escapeHtml, reducedMotion } from './dom.js?v=A.25';
import { showOpen, isFinale } from './show.js?v=A.25';
import { game, mySeat, seatColor, activeGame } from './view.js?v=A.25';
import { toGameView } from './gameview.js?v=A.25';

/** @typedef {import('../model/schema.js').ChatMessage} ChatMessage */
/** @typedef {(type: string, data: Object<string, *>) => void} Send */

// ---------------------------------------------------------------------------------------------------------------
// Quick phrases: ids are stored with a message, the words live here (the personality layer may swap them later)
// ---------------------------------------------------------------------------------------------------------------

/** The common phrases, in order (PERSONALITY.md's plain tone). */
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

/** The phrase ids offered: the common ones, then the game's own. @returns {string[]} */
function phraseIds() {
  const own = (activeGame().phrases || []).filter(id => PHRASE_TEXT[id]);
  return COMMON_PHRASES.map(([id]) => id).concat(own);
}

/**
 * A message's words for this reader: a known phrase in this page's wording, otherwise the text as sent.
 * @param {ChatMessage} message
 */
const messageText = message => (message.phrase && PHRASE_TEXT[message.phrase]) || message.text;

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

/**
 * Who wrote a message, as this phone shows it: "You" for my own, the name otherwise.
 * @param {ChatMessage} message
 * @param {number} seat
 */
const authorOf = (message, seat) =>
  seat >= 0 && seat === mySeat() ? 'You' : String(message.author || 'Guest');

// ---------------------------------------------------------------------------------------------------------------
// The newest message: a speech bubble at the sender's seat, or one line at the top of the screen
// ---------------------------------------------------------------------------------------------------------------

/** A message shows 5 s, a second longer per 25 characters, up to 9 s (Nikhil, 2026-12-18: easy to miss at 4–7 s). */
const MESSAGE_MIN_MS = 5000;
const MESSAGE_MAX_MS = 9000;
const MESSAGE_MS_PER_CHAR = 1000 / 25;
/** Bubbles off in ⚙ My settings (per phone): messages then show in the line at the top. */
const BUBBLES_STORAGE = 'sl.bub';
/** How far a bubble overlaps its seat: only the seat's coloured ring, never the cards-left line. */
const BUBBLE_OVERLAP_PX = 3;
/** A bubble keeps this far inside the felt's edges. */
const BUBBLE_EDGE_PX = 4;

/** @param {string} text @returns {number} How long a bubble or the line shows it. */
export const messageMs = text =>
  Math.min(MESSAGE_MAX_MS, MESSAGE_MIN_MS + Math.round(text.length * MESSAGE_MS_PER_CHAR));

/** Speech bubbles at the seats are on for this phone (the default). */
export const bubblesOn = () => storage.get(BUBBLES_STORAGE) !== '0';

/** @param {boolean} on */
export function setBubblesOn(on) {
  storage.set(BUBBLES_STORAGE, on ? '1' : '0');
  if (!on) clearBubbles();
}

/** @type {number|undefined} */
let lineTimer;

/**
 * The newest message in one line at the top (just above the input while typing); a newer one replaces it. Tapping
 * it goes to the chat section. Used for watchers (they have no seat), with bubbles off, and when the seats aren't
 * on screen (the lobby, between rounds).
 * @param {ChatMessage} message
 * @param {number} seat
 */
function showLine(message, seat) {
  const text = messageText(message);
  const line = byId('chatline');
  line.style.setProperty('--pc', seat >= 0 ? seatColor(seat) : '#888');
  line.innerHTML = `<b>${seat >= 0 ? '' : '👀 '}${escapeHtml(authorOf(message, seat))}</b>: ${escapeHtml(text)}`;
  line.classList.add('show');
  clearTimeout(lineTimer);
  lineTimer = setTimeout(() => line.classList.remove('show'), messageMs(text));
}

/** Each seat's bubble timer. @type {Object<number, number>} */
const bubbleTimers = {};

/** @param {number} seat @returns {HTMLElement|null} The seat's chip, if it's on screen. */
function chipOf(seat) {
  const chip = /** @type {HTMLElement|null} */ (document.querySelector(`.chip[data-p="${seat}"]`));
  return chip && chip.offsetParent ? chip : null;
}

/** The layer the bubbles sit in, over the felt (made on first use). */
function bubbleLayer() {
  let layer = document.getElementById('cbubs');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'cbubs';
    layer.setAttribute('aria-hidden', 'true');
    /** @type {HTMLElement} */ (document.querySelector('.felt')).appendChild(layer);
  }
  return layer;
}

/**
 * A speech bubble at the sender's seat: below a top-row seat, above a bottom-row one, overlapping only the seat's
 * ring so its cards left stay in view. Each seat has one bubble (a newer message replaces it); a neighbour's older
 * bubble greys under the newest. Taps pass through to the table.
 * @param {ChatMessage} message
 * @param {number} seat
 */
function showBubble(message, seat) {
  const layer = bubbleLayer();
  layer.querySelectorAll('.cb').forEach(other => other.classList.add('old'));
  let bubble = /** @type {HTMLElement|null} */ (layer.querySelector(`.cb[data-p="${seat}"]`));
  if (bubble) bubble.remove();
  bubble = document.createElement('div');
  bubble.className = 'cb';
  bubble.dataset.p = String(seat);
  bubble.style.setProperty('--pc', seatColor(seat));
  bubble.innerHTML = `<span>${escapeHtml(messageText(message))}</span>`;
  layer.appendChild(bubble);
  placeBubbles();
  clearTimeout(bubbleTimers[seat]);
  const shown = bubble;
  bubbleTimers[seat] = setTimeout(() => shown.remove(), messageMs(messageText(message)));
}

/**
 * The offset of an element from an ancestor, from layout positions (a chip's pop or shake animation doesn't move
 * them).
 * @param {HTMLElement} element
 * @param {HTMLElement} ancestor
 */
function offsetWithin(element, ancestor) {
  let left = 0;
  let top = 0;
  /** @type {HTMLElement|null} */
  let node = element;
  while (node && node !== ancestor) {
    left += node.offsetLeft;
    top += node.offsetTop;
    node = /** @type {HTMLElement|null} */ (node.offsetParent);
  }
  return { left, top };
}

/** Places every bubble at its seat again (after a redraw, typing mode fitting the table, a resize). */
export function placeBubbles() {
  const layer = document.getElementById('cbubs');
  if (!layer) return;
  const felt = /** @type {HTMLElement} */ (layer.parentElement);
  layer.querySelectorAll('.cb').forEach(element => {
    const bubble = /** @type {HTMLElement} */ (element);
    const chip = chipOf(Number(bubble.dataset.p));
    if (!chip) return bubble.remove();
    const at = offsetWithin(chip, felt);
    const below = !!chip.closest('#chT');
    const width = bubble.offsetWidth;
    const centre = at.left + chip.offsetWidth / 2;
    const left = Math.max(
      BUBBLE_EDGE_PX,
      Math.min(felt.clientWidth - BUBBLE_EDGE_PX - width, centre - width / 2)
    );
    const top = below
      ? at.top + chip.offsetHeight - BUBBLE_OVERLAP_PX
      : at.top + BUBBLE_OVERLAP_PX - bubble.offsetHeight;
    bubble.classList.toggle('up', !below);
    bubble.style.left = Math.round(left) + 'px';
    bubble.style.top = Math.round(top) + 'px';
    bubble.style.setProperty('--tx', Math.round(centre - left) + 'px');
  });
}

/** Removes every bubble (bubbles turned off, the table closed). */
export function clearBubbles() {
  const layer = document.getElementById('cbubs');
  if (layer) layer.innerHTML = '';
}

/**
 * The newest message: a bubble at its seat when there is one on screen and bubbles are on, otherwise the line at
 * the top. Screen readers hear it either way.
 * @param {ChatMessage} message
 */
function showMessage(message) {
  const seat = seatOfMessage(message);
  byId('chatsr').textContent = authorOf(message, seat) + ': ' + messageText(message);
  if (seat >= 0 && bubblesOn() && chipOf(seat)) return showBubble(message, seat);
  showLine(message, seat);
}

// ---------------------------------------------------------------------------------------------------------------
// New messages and the unread count
// ---------------------------------------------------------------------------------------------------------------

/** The newest message time already shown (null until the first state). @type {number|null} */
let lastChatAt = null;
/** Messages that came while the chat section was out of view. */
let unreadCount = 0;
/** The section's messages are on screen (from an IntersectionObserver; without one, never: 💬 clears the count). */
let logInView = false;
/** How much of the messages must be on screen to count as read, and the emoji line's height (it covers the bottom). */
const READ_RATIO = 0.6;
const EMOJI_LINE_PX = 48;

/** New messages (not the ones already there when the page opened): the line at the top, and counted if unseen. */
export function checkChat() {
  const chat = game().chat || [];
  const newest = chat.reduce((latest, message) => Math.max(latest, message.at || 0), 0);
  if (lastChatAt === null) {
    if (session.hasState) lastChatAt = newest;
    return;
  }
  if (newest <= lastChatAt) return;
  const since = lastChatAt;
  const fresh = chat.filter(message => message.at > since);
  showMessage(fresh[fresh.length - 1]);
  if (!logInView || isTyping()) unreadCount += fresh.length;
  lastChatAt = newest;
  drawUnread();
}

/** The unread count on 💬. */
function drawUnread() {
  byId('unread').textContent = unreadCount ? String(unreadCount) : '';
}

/** Clears the count once the messages are seen. */
function markRead() {
  unreadCount = 0;
  drawUnread();
}

// ---------------------------------------------------------------------------------------------------------------
// The chat section under the hand
// ---------------------------------------------------------------------------------------------------------------

/** Where the section sits now: 'me' (under the hand, in a round) or 'mid' (under the middle panel). */
let sectionPlace = '';

/** Draws the section: its messages (a few in view, the rest a scroll away) and the phrases, in the right place. */
export function drawChat() {
  placeBubbles();
  const section = byId('chatsec');
  const state = session.gameState;
  // not on the host's setup screen (nobody else is here yet)
  section.hidden = !state || !!state.settingUp;
  if (section.hidden) return;
  const place = state && (state.phase === 'play' || isFinale()) ? 'me' : 'mid';
  if (place !== sectionPlace) {
    byId(place).after(section);
    sectionPlace = place;
  }
  const log = byId('chatlog');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  const html =
    (game().chat || [])
      .map((message, index) => {
        const seat = seatOfMessage(message);
        const style = ` style="--pc:${seat >= 0 ? seatColor(seat) : '#888'}"`;
        const watcher = seat >= 0 ? '' : ' 👀';
        return `<p class="${seat >= 0 ? '' : 'w'}" data-a="chatmsg" data-i="${index}"${style}><b>${escapeHtml(authorOf(message, seat))}${watcher}:</b> ${escapeHtml(messageText(message))}</p>`;
      })
      .join('') || '<p class="note">No messages yet. Say hello!</p>';
  if (log.dataset.h !== html) {
    log.dataset.h = html;
    log.innerHTML = html;
    if (atEnd || !log.dataset.seen) log.scrollTop = log.scrollHeight;
    log.dataset.seen = '1';
  }
  const phrases = byId('phrases');
  const ids = phraseIds().join();
  if (phrases.dataset.h !== ids) {
    phrases.dataset.h = ids;
    phrases.innerHTML = phraseIds()
      .map(
        id => `<button type="button" data-a="phrase" data-q="${id}">${escapeHtml(PHRASE_TEXT[id])}</button>`
      )
      .join('');
  }
}

/**
 * A tap on a message: it shows whole (messages are cut at 2 lines), or cut again.
 * @param {HTMLElement} element
 */
export function toggleMessage(element) {
  element.classList.toggle('full');
}

/**
 * A quick phrase: sent as an ordinary message with its id.
 * @param {string} id
 * @param {Send} send
 */
export function sendPhrase(id, send) {
  if (!PHRASE_TEXT[id]) return;
  send('ch', { text: PHRASE_TEXT[id], phrase: id });
}

/** Scrolls to the chat section (💬, or a tap on the line at the top); the count clears. */
export function goToChat() {
  const log = byId('chatlog');
  log.scrollTop = log.scrollHeight;
  try {
    byId('chatsec').scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  } catch (error) {
    // older browsers: no scrolling options
  }
  markRead();
}

/** 💬: back to typing if a draft waits, otherwise to the chat section. */
export function chatButton() {
  const draft = /** @type {HTMLInputElement} */ (byId('msg')).value.trim();
  if (draft) return enterTyping();
  goToChat();
}

/** Closes typing mode (another panel opened, or this person may no longer speak). */
export function closeChat() {
  if (isTyping()) exitTyping();
}

/**
 * A tap somewhere on the page: outside the input bar, it closes typing mode.
 * @param {HTMLElement} target
 */
export function closeChatOutside(target) {
  if (isTyping() && !target.closest('#chatbar')) exitTyping();
}

// ---------------------------------------------------------------------------------------------------------------
// Typing mode
// ---------------------------------------------------------------------------------------------------------------

/**
 * The input bar's height, the line kept free just above it (the message line, or the taller "your turn" warning),
 * and the gap below the table.
 */
const BAR_PX = 56;
const MESSAGE_LINE_PX = 30;
const TURN_WARNING_PX = 50;
const TABLE_GAP_PX = 4;
/** The pile's narrowest width while typing, and the widest (the board's own max-width). */
const PILE_MIN_PX = 90;
const PILE_MAX_PX = 460;
/** Steps of the search for the widest pile that fits. */
const FIT_STEPS = 12;

/** Typing mode is open (the input above the keyboard). */
export const isTyping = () => document.body.classList.contains('typing');

/** It's my turn in a round: typing mode then shows a warning with a way back to the hand. */
export function isMyTurn() {
  const state = session.gameState;
  return !!state && state.phase === 'play' && mySeat() >= 0 && state.turn === mySeat();
}

/**
 * Typing mode: the input just above the keyboard (where the hand was), the hand, status, scores and header hidden,
 * the table fitted above. Called straight from a tap, so the phone opens its keyboard.
 */
export function enterTyping() {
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
  placeBubbles();
}

/**
 * "Play now" on the turn warning: back to the game view, the draft kept for later (💬
 * reopens it).
 */
export function playNow() {
  exitTyping();
  toGameView();
}

/**
 * The warning above the input while it's my turn and I'm typing: the turn chime plays as usual, and I choose when to
 * go back to the hand, so a message about the game can still go out first (Nikhil, 2026-12-18).
 * @param {boolean} shown
 */
function drawTurnWarning(shown) {
  const warning = byId('turnwarn');
  if (warning.hidden === !shown) return;
  warning.hidden = !shown;
  document.body.classList.toggle('turnwarn', shown);
}

/**
 * Sends what's typed. Typing mode stays open (the Send button never takes the focus) for quick back-and-forth; on my
 * turn it closes and the page goes back to the game.
 * @param {Send} send
 */
export function sendTyped(send) {
  const input = /** @type {HTMLInputElement} */ (byId('msg'));
  const text = input.value.trim();
  if (!text) return;
  send('ch', { text });
  input.value = '';
  // on my turn the message was the last thing before playing: back to the game (Nikhil, 2026-12-18)
  if (isMyTurn()) playNow();
}

/** The round's show was open at the last redraw. */
let showWasOpen = false;

/**
 * After each state: a show starting closes typing mode (the draft stays). On my turn, typing mode stays open with a
 * warning above the input. While typing the table is fitted again, since the seats may have changed.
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

/** The widest pile that keeps the whole table above the input bar; the seats keep their size. */
function fitTable() {
  const line = byId('turnwarn').hidden ? MESSAGE_LINE_PX : TURN_WARNING_PX;
  const room = readViewport() - BAR_PX - line - TABLE_GAP_PX;
  const felt = /** @type {HTMLElement} */ (document.querySelector('.felt'));
  const board = byId('board');
  board.style.maxWidth = PILE_MAX_PX + 'px';
  if (felt.offsetHeight > room) narrowPile(felt, board, room);
  placeBubbles();
}

/**
 * The widest pile, by halving, that keeps the felt within the room.
 * @param {HTMLElement} felt
 * @param {HTMLElement} board
 * @param {number} room
 */
function narrowPile(felt, board, room) {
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

/**
 * Typing mode ends when the input loses the focus to something else (the phone's own Done or back key, another
 * field); Send keeps it, since its button never takes the focus.
 */
export function inputLeft() {
  setTimeout(() => {
    if (isTyping() && document.activeElement !== byId('msg')) exitTyping();
  }, 0);
}

/**
 * Follows the keyboard (placing the bar and fitting the table whenever the visible area changes), and watches the
 * chat section: messages on screen count as read.
 */
export function followViewport() {
  const viewport = window.visualViewport;
  const update = () => {
    if (isTyping()) fitTable();
    else placeBubbles();
  };
  if (viewport) {
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', () => readViewport());
  }
  addEventListener('resize', update);
  if (window.IntersectionObserver) {
    // most of the messages on screen, not just their top edge peeking above the emoji line
    new IntersectionObserver(
      entries => {
        logInView = entries[entries.length - 1].intersectionRatio >= READ_RATIO && !isTyping();
        if (logInView) markRead();
      },
      { threshold: [0, READ_RATIO], rootMargin: `0px 0px -${EMOJI_LINE_PX}px 0px` }
    ).observe(byId('chatlog'));
  }
}
