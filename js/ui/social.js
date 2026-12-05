// @ts-check
/**
 * social.js — everything between people at the table: flying reactions (A.4), chat, the Sure / Not-sure notices
 * (A.5), feedback (⭐), the host's seat prompts (A.9, A.12) and the "new version" banner (A.10).
 *
 * New reactions and notices are told apart by their ids, never by comparing the host's clock with this phone's
 * (phones' clocks can be minutes off).
 *
 * Depends on: session.js, version.js, sync/stats.js, ui/view.js, ui/dom.js, ui/sound.js, ui/board.js, ui/show.js.
 * Never put here: game rules; host decisions go through controls.js.
 */

import { session } from '../session.js?v=A.15';
import { VERSION } from '../version.js?v=A.15';
import { isNewerVersion } from '../sync/updates.js?v=A.15';
import { sendFeedback } from '../sync/stats.js?v=A.15';
import { ACCEPTED_EMOJI } from '../engine/actions.js?v=A.15';
import { standings, seatIndexById, MAX_SEATS } from '../engine/match.js?v=A.15';
import { byId, escapeHtml, bubble, toast, reducedMotion, andList } from './dom.js?v=A.15';
import { ding, sureDing } from './sound.js?v=A.15';
import { drawChips, flashEndsAt } from './board.js?v=A.15';
import { isFinale, showOpen } from './show.js?v=A.15';
import { setSettingsPanel, isPanelOpen } from './settings-panel.js?v=A.15';
import {
  game,
  mySeat,
  nameOf,
  seatColor,
  isMatchOn,
  ordinal,
  tableSettings,
  AI_LEVELS,
  AI_LEVEL_NAMES,
} from './view.js?v=A.15';

// ---------------------------------------------------------------------------------------------------------------
// Reactions (A.4): fly from the sender's chip to the middle of the board, with a trail and the sender's name
// ---------------------------------------------------------------------------------------------------------------

/** Reaction ids already shown on this phone. */
const reactionsSeen = new Set();
/** A small badge on the sender's chip for a few seconds. @type {Object<number, {emoji: string, until: number}>} */
export const reactionBadges = {};
let reactionsReady = false;
/** When I last sent one (a short guard against double taps, and against showing my own twice). */
let myLastReactionAt = 0;
const REACTION_BADGE_MS = 4500;
const REACTIONS_REMEMBERED = 200;

/** Shows reactions this phone hasn't shown yet (not the ones already there when the page opened). */
export function checkReactions() {
  const state = game();
  const list = (Array.isArray(state.reactions) ? state.reactions : []).filter(
    reaction => reaction && ACCEPTED_EMOJI.includes(reaction.emoji)
  );
  const latest = state.reaction;
  // a host on a page before A.4 writes only the latest reaction, without an id
  if (latest && !latest.id && ACCEPTED_EMOJI.includes(latest.emoji)) {
    const sender = state.seats.find(seat => seat.name === latest.author);
    list.push({
      id: 'o' + latest.at,
      author: latest.author,
      emoji: latest.emoji,
      playerId: sender ? sender.playerId : undefined,
    });
  }
  for (const reaction of list) {
    if (reactionsSeen.has(reaction.id)) continue;
    reactionsSeen.add(reaction.id);
    const myOwnEcho =
      reaction.playerId === session.playerId &&
      !(state.reaction && state.reaction.id) &&
      Date.now() - myLastReactionAt < 5000;
    if (!reactionsReady || myOwnEcho) continue;
    flyReaction(reaction);
  }
  if (session.hasState) reactionsReady = true;
  if (reactionsSeen.size > REACTIONS_REMEMBERED)
    for (const id of [...reactionsSeen].slice(0, 100)) reactionsSeen.delete(id);
}

/**
 * I tapped an emoji: show it at once on my phone and send it.
 * @param {string} emoji
 * @param {(type: string, data: Object<string, *>) => void} send
 */
export function sendReaction(emoji, send) {
  if (!session.gameState || Date.now() - myLastReactionAt < 250) return;
  myLastReactionAt = Date.now();
  const id = Math.random().toString(36).slice(2, 10).padEnd(6, '0');
  reactionsSeen.add(id);
  flyReaction({ id, playerId: session.playerId, author: session.nick, emoji });
  send('rx', { emoji, id });
}

/**
 * The flying reaction: along a curved path from the sender's chip (lobby: their tile; spectators: bottom centre)
 * to the middle of the board, with a trail. With reduced motion it just appears at the chip.
 * @param {{id: string, playerId?: string, author: string, emoji: string}} reaction
 */
function flyReaction(reaction) {
  const state = game();
  const seat = reaction.playerId ? state.seats.findIndex(other => other.playerId === reaction.playerId) : -1;
  const color = seat >= 0 ? seatColor(seat) : '#555';
  const name =
    seat >= 0 && reaction.playerId === session.playerId
      ? 'You'
      : String((seat >= 0 ? nameOf(seat) : reaction.author) || 'Guest').replace(/ \(AI\)$/, '');
  byId('rx').textContent = name + ' ' + reaction.emoji;
  if (seat >= 0) {
    reactionBadges[seat] = { emoji: reaction.emoji, until: Date.now() + REACTION_BADGE_MS };
    drawChips();
  }
  const box = byId('fx');
  while (box.children.length > 90) /** @type {Element} */ (box.firstChild).remove();
  const width = innerWidth;
  const height = innerHeight;
  const source = /** @type {HTMLElement|null} */ (
    document.querySelector(`.chip[data-p="${seat}"]`) || document.querySelector(`.pl[data-p="${seat}"]`)
  );
  const from = source && source.getBoundingClientRect();
  /** @param {number} value @param {number} low @param {number} high */
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const x0 = clamp(from ? from.left + from.width / 2 : width / 2, 40, width - 40);
  const y0 = clamp(from ? from.top + from.height / 2 : height - 70, 70, height - 80);
  const felt = /** @type {HTMLElement} */ (document.querySelector('.felt')).getBoundingClientRect();
  const feltVisible = !showOpen() && felt.top > -felt.height / 3 && felt.bottom < height + felt.height / 3;
  const x1 = clamp(
    (feltVisible ? felt.left + felt.width / 2 : width / 2) + (Math.random() - 0.5) * 110,
    70,
    width - 70
  );
  const y1 = clamp(
    (feltVisible ? felt.top + felt.height * 0.47 : height * 0.42) + (Math.random() - 0.5) * 70,
    90,
    height - 140
  );
  /** @param {string} className @param {string} html */
  const make = (className, html) => {
    const element = document.createElement('div');
    element.className = className;
    element.style.setProperty('--pc', color);
    element.innerHTML = html;
    box.appendChild(element);
    return element;
  };
  const label = `${reaction.emoji}<b>${escapeHtml(name)}</b>`;
  if (reducedMotion.matches) {
    const element = make('rxe', label);
    element.style.transform = `translate(${x0}px,${y0}px)`;
    setTimeout(() => element.remove(), 2600);
    return;
  }
  // a curved path, bowed to one side, sampled into keyframes
  const bow = (x0 < width / 2 ? 1 : -1) * Math.min(130, width * 0.28);
  const cx = (x0 + x1) / 2 + (Math.abs(x1 - x0) < 90 ? bow : 0);
  const cy = (y0 + y1) / 2 - (Math.abs(y1 - y0) < 90 ? 120 : 0);
  /** @param {number} t */
  const point = t => [
    (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1,
    (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y1,
  ];
  const STEPS = 14;
  /** @param {number} t @param {number} scale */
  const at = (t, scale) => {
    const [x, y] = point(t);
    return `translate(${x}px,${y}px) scale(${scale})`;
  };
  /** @param {number} from @param {number} to */
  const path = (from, to) =>
    Array.from({ length: STEPS + 1 }, (_, step) => ({
      transform: at(step / STEPS, from + ((to - from) * step) / STEPS),
    }));
  const FLIGHT_MS = 1300;
  /** @param {HTMLElement} element @param {Keyframe[]} frames @param {KeyframeAnimationOptions & {duration: number, delay?: number}} options */
  const run = (element, frames, options) => {
    const animation = element.animate(frames, { fill: 'both', easing: 'linear', ...options });
    animation.onfinish = () => element.remove();
    setTimeout(() => element.remove(), options.duration + (options.delay || 0) + 400);
  };
  for (let piece = 12; piece >= 1; piece--) {
    const isDot = piece % 2;
    const element = make('rxt' + (isDot ? ' dot' : ''), isDot ? '' : reaction.emoji);
    const scale = 1.05 - piece * 0.05;
    run(
      element,
      path(scale * 0.6, scale).map((frame, index, all) => ({
        ...frame,
        opacity: index === 0 ? 0 : index === all.length - 1 ? 0 : 0.95 - piece * 0.06,
      })),
      { duration: FLIGHT_MS, delay: piece * 60 }
    );
  }
  const total = FLIGHT_MS + 1300;
  run(
    make('rxe', label),
    [
      ...path(0.55, 1).map((frame, step) => ({
        ...frame,
        opacity: 1,
        offset: ((step / STEPS) * FLIGHT_MS) / total,
      })),
      { transform: at(1, 1.45), opacity: 1, offset: (FLIGHT_MS + 180) / total },
      { transform: at(1, 1.15), opacity: 1, offset: (FLIGHT_MS + 380) / total },
      { transform: at(1, 1.15), opacity: 1, offset: (FLIGHT_MS + 950) / total },
      { transform: `translate(${x1}px,${y1 - 50}px) scale(1)`, opacity: 0, offset: 1 },
    ],
    { duration: total }
  );
  if (source)
    source.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], {
      duration: 420,
    });
}

// ---------------------------------------------------------------------------------------------------------------
// Sure / Not-sure notices (A.5): one per player, a newer one replaces the older, shown once the card has landed
// ---------------------------------------------------------------------------------------------------------------

const announcementsSeen = new Set();
let announcementsReady = false;
/** Notices arriving together are spaced out. */
const NOTICE_GAP_MS = 700;

/**
 * Shows calls this phone hasn't shown yet (not the ones already there when the page opened), once the card that
 * caused them has landed, spaced out when several arrive together.
 */
export function checkAnnouncements() {
  if (!session.hasState) return;
  const state = game();
  const list = (Array.isArray(state.announcements) ? state.announcements : []).slice();
  // a host on a page before A.5 writes only the latest call, without an id
  if (state.announcement && !state.announcement.id)
    list.push({ ...state.announcement, id: 'o' + state.announcement.at });
  let queued = 0;
  for (const announcement of list) {
    if (announcementsSeen.has(announcement.id)) continue;
    announcementsSeen.add(announcement.id);
    if (!announcementsReady) continue;
    const round = state.round;
    setTimeout(
      () => {
        const now = session.gameState;
        if (!now || now.phase !== 'play' || now.round !== round || !now.seats[announcement.seat]) return;
        const isMe = announcement.seat === mySeat();
        const who = `<b>${isMe ? 'You' : escapeHtml(nameOf(announcement.seat))}</b>`;
        const sure = announcement.call === 'sure';
        const cards = announcement.cardsLeft;
        const html = announcement.outOfTurn
          ? `🔔 ${who} ${isMe ? 'are' : 'is'} now <span class="cs">SURE!</span>`
          : `🔔 ${who}: ${cards} card${cards > 1 ? 's' : ''} left — <span class="${sure ? 'cs' : 'cn'}">${sure ? 'Sure' : 'Not sure'}</span>`;
        bubble(html, 'call' + announcement.seat);
        if (sure) sureDing();
        else ding();
      },
      Math.max(0, flashEndsAt() ? flashEndsAt() - Date.now() - 500 : 0) + NOTICE_GAP_MS * queued++
    );
  }
  announcementsReady = true;
}

// ---------------------------------------------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------------------------------------------

/** The newest message time already shown (null until the first state). @type {number|null} */
let lastChatAt = null;
let unreadCount = 0;

/** New messages pop up as bubbles (at most 3 at once) and count as unread while the chat is closed. */
export function checkChat() {
  const chat = game().chat || [];
  const newest = chat.reduce((latest, message) => Math.max(latest, message.at || 0), 0);
  if (lastChatAt === null) {
    if (session.hasState) lastChatAt = newest;
    return;
  }
  if (newest <= lastChatAt) return;
  const since = lastChatAt;
  for (const message of chat.filter(message => message.at > since).slice(-3)) {
    bubble(`<b>${escapeHtml(message.author)}</b>: ${escapeHtml(message.text)}`);
    if (byId('chatpanel').hidden) unreadCount++;
  }
  lastChatAt = newest;
  byId('unread').textContent = unreadCount ? String(unreadCount) : '';
}

/** The chat history in the 💬 panel; it stays scrolled to the bottom if it was. */
export function drawChatLog() {
  const log = byId('chatlog');
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  log.innerHTML =
    (game().chat || [])
      .map(message => `<p><b>${escapeHtml(message.author)}:</b> ${escapeHtml(message.text)}</p>`)
      .join('') || '<p class="note">Chat with the table here.</p>';
  if (atEnd) log.scrollTop = log.scrollHeight;
}

/** 💬 opens the text box (ready to type) and the history; closing it again with the same button. */
export function toggleChat() {
  const panel = byId('chatpanel');
  panel.hidden = !panel.hidden;
  if (panel.hidden) return;
  byId('msg').focus({ preventScroll: true });
  unreadCount = 0;
  byId('unread').textContent = '';
  const log = byId('chatlog');
  log.scrollTop = log.scrollHeight;
}

// ---------------------------------------------------------------------------------------------------------------
// Feedback (⭐, A.6)
// ---------------------------------------------------------------------------------------------------------------

let stars = 0;

/** @param {number} value */
export function setStars(value) {
  stars = value;
  document.querySelectorAll('#fbs button').forEach(button => {
    const starValue = +(/** @type {HTMLElement} */ (button).dataset.v);
    button.textContent = starValue <= stars ? '★' : '☆';
    button.classList.toggle('on', starValue <= stars);
    button.setAttribute('aria-checked', String(starValue === stars));
  });
}

/** @param {boolean} open */
export function openFeedback(open) {
  byId('fbpanel').hidden = !open;
  byId('fbb').setAttribute('aria-expanded', String(open));
  if (open) {
    byId('chatpanel').hidden = true;
    if (isPanelOpen()) setSettingsPanel(false);
  }
}

/** A short device summary for feedback ("iPhone · Safari · 390×844"), never the full user agent. */
function deviceSummary() {
  const agent = navigator.userAgent;
  const iPad = /iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  let system = 'Other';
  if (/iPhone/.test(agent)) system = 'iPhone';
  else if (iPad) system = 'iPad';
  else if (/Android/.test(agent)) system = 'Android';
  else if (/Windows/.test(agent)) system = 'Windows';
  else if (/CrOS/.test(agent)) system = 'ChromeOS';
  else if (/Mac OS X/.test(agent)) system = 'Mac';
  else if (/Linux/.test(agent)) system = 'Linux';
  let browser = 'Other';
  if (/; wv\)|FBAN|FBAV|Instagram|WhatsApp/.test(agent)) browser = 'in-app';
  else if (/EdgA?\/|EdgiOS/.test(agent)) browser = 'Edge';
  else if (/SamsungBrowser/.test(agent)) browser = 'Samsung';
  else if (/OPR\/|OPiOS/.test(agent)) browser = 'Opera';
  else if (/CriOS|Chrome\//.test(agent)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//.test(agent)) browser = 'Firefox';
  else if (/Safari\//.test(agent)) browser = 'Safari';
  return `${system} · ${browser} · ${screen.width}×${screen.height}`;
}

/**
 * Sends the feedback form: stars are required; the message, table code and device are attached; the name is
 * optional.
 * @param {() => object} serverTimestamp
 */
export function submitFeedback(serverTimestamp) {
  if (!stars) {
    toast('Tap a star first — 1 to 5');
    return;
  }
  if (!session.db) {
    toast('Not connected — try again in a moment');
    return;
  }
  const button = /** @type {HTMLButtonElement} */ (byId('fbsend'));
  /** @type {{r: number, msg: string, code: string, dev: string, name?: string}} */
  const feedback = {
    r: stars,
    msg: /** @type {HTMLTextAreaElement} */ (byId('fbm')).value.trim().slice(0, 1000),
    code: (session.tableCode || '').slice(0, 12),
    dev: deviceSummary().slice(0, 120),
  };
  const name = /** @type {HTMLInputElement} */ (byId('fbn')).value.trim().slice(0, 40);
  if (name) feedback.name = name;
  button.disabled = true;
  sendFeedback(session.db, /** @type {*} */ (feedback), serverTimestamp)
    .then(
      () => {
        toast('Thank you! Nikhil will read it 🙏');
        /** @type {HTMLTextAreaElement} */ (byId('fbm')).value = '';
        setStars(0);
        openFeedback(false);
      },
      () => toast('Couldn’t send — check your connection and try again')
    )
    .finally(() => {
      button.disabled = false;
    });
}

// ---------------------------------------------------------------------------------------------------------------
// The host's prompts about seats, one at a time at the top (A.9, A.12)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The host's own question about an AI seat during a match (on this phone only): removing an AI ({type: 'rm'}) or
 * adding one ({type: 'add'}).
 * @type {{type: 'rm', seatId: string}|{type: 'add'}|null}
 */
let aiSeatQuestion = null;

/** @param {{type: 'rm', seatId: string}|{type: 'add'}|null} question */
export function askAboutAiSeat(question) {
  aiSeatQuestion = question;
}
/** The host's open AI-seat question, or null. */
export const currentAiSeatQuestion = () => aiSeatQuestion;

/** The AI-seat question, or '' when there's none (or it no longer applies). */
function aiSeatQuestionHtml() {
  const state = session.gameState;
  if (!aiSeatQuestion || !session.isHost || !state || !isMatchOn(state) || state.phase !== 'lobby') {
    aiSeatQuestion = null;
    return '';
  }
  /** @param {string} choice @param {string} text @param {string} [className] */
  const button = (choice, text, className = '') =>
    `<button type="button" class="${className}" data-a="hq" data-c="${choice}">${text}</button>`;
  const highest = Math.max(0, ...state.scores);
  if (aiSeatQuestion.type === 'add') {
    if (state.seats.length >= MAX_SEATS) {
      aiSeatQuestion = null;
      return '';
    }
    return (
      `<div class="cph"><b>Add an AI player (${AI_LEVEL_NAMES[tableSettings().aiLevel]})?</b></div><p>The match has started, so a new player can’t start at 0.</p>` +
      `<div class="btns">${button('hi', 'Add at the highest total (' + highest + ')')}${button('end', 'End match, new game', 'x')}${button('cancel', 'Cancel', 'x')}</div>`
    );
  }
  const seat = seatIndexById(state, aiSeatQuestion.seatId);
  const player = state.seats[seat];
  if (!player || !player.isAI) {
    aiSeatQuestion = null;
    return '';
  }
  const shortName = escapeHtml(player.name.replace(/ \(AI\)$/, ''));
  const points = state.scores[seat] || 0;
  const left = state.seats.length - 1;
  return (
    `<div class="cph"><b>Remove ${escapeHtml(player.name)}?</b></div><p>${shortName} has ${points} points (${ordinal(standings(state).indexOf(seat) + 1)}). The match has started, so choose:</p>` +
    `<p class="note">Replace with a new AI that keeps the ${points} points:</p><div class="btns">${AI_LEVELS.map(level => button('rep:' + level, 'New AI · ' + AI_LEVEL_NAMES[level], 'alt')).join('')}</div>` +
    `<div class="btns">${button('only', 'Remove only — the match goes on without ' + shortName, 'alt')}${button('end', 'End match, new game', 'x')}${button('cancel', 'Cancel', 'x')}</div>` +
    `${left < 3 ? `<p class="note">Only ${left} players left — add someone to keep playing.</p>` : ''}`
  );
}

const questionsSeen = new Set();
let questionsReady = false;

/** Draws the prompt box: the host's AI-seat question first, then the oldest question from players. */
export function drawHostPrompt() {
  const box = byId('ask');
  const own = aiSeatQuestionHtml();
  if (own) {
    if (box.dataset.sg !== own || box.hidden) {
      box.dataset.sg = own;
      box.innerHTML = own;
      box.hidden = false;
    }
    return;
  }
  const state = session.gameState;
  const questions = session.isHost && state ? state.hostQuestions || [] : [];
  const question = questions[0];
  for (const item of questions) {
    if (questionsSeen.has(item.id)) continue;
    questionsSeen.add(item.id);
    if (questionsReady) {
      ding();
      toast(item.type === 'join' ? item.name + ' wants to join' : item.name + ' left the table');
    }
  }
  questionsReady = true;
  if (!question || !state) {
    if (!box.hidden) {
      box.hidden = true;
      box.innerHTML = '';
    }
    return;
  }
  const highest = Math.max(0, ...state.scores);
  /** @param {string} choice @param {string} text @param {string} [className] */
  const button = (choice, text, className = '') =>
    `<button type="button" class="${className}" data-a="ask" data-id="${escapeHtml(question.id)}" data-c="${escapeHtml(choice)}">${text}</button>`;
  let html;
  if (question.type === 'left') {
    const seat = seatIndexById(state, /** @type {string} */ (question.seatId));
    html =
      `<p><b>${escapeHtml(question.name)}</b> left. The AI plays on and keeps their ${seat >= 0 ? state.scores[seat] || 0 : 0} points.</p>` +
      `<div class="btns">${button('ok', 'OK')}${button('hi', 'Start at the highest total (' + highest + ')', 'alt')}${button('end', 'End match, new game', 'x')}</div>`;
  } else {
    const aiSeats = state.seats.map((_, seat) => seat).filter(seat => state.seats[seat].isAI);
    const full = state.seats.length + (state.waitingSeats || []).length >= MAX_SEATS;
    const takeOver = aiSeats
      .map((seat, index) =>
        button(
          'seat:' + state.seats[seat].seatId,
          `Take ${escapeHtml(nameOf(seat).replace(/ \(AI\)$/, ''))}’s seat (${state.scores[seat] || 0} pts)`,
          index ? 'alt' : ''
        )
      )
      .join('');
    const newSeat = full
      ? ''
      : button(
          'new',
          `New seat at the highest total (${highest})${state.phase === 'play' ? ', from the next round' : ''}`,
          aiSeats.length ? 'alt' : ''
        );
    html =
      `<p><b>${escapeHtml(question.name)}</b> wants to join the match.</p>` +
      `<div class="btns">${takeOver}${newSeat}${button('end', 'End match, new game', 'x')}${button('no', 'Not now', 'x')}</div>`;
  }
  const key = JSON.stringify([
    question,
    highest,
    state.scores,
    state.phase,
    state.seats.map(seat => seat.isAI),
  ]);
  if (box.dataset.sg === key && !box.hidden) return;
  box.dataset.sg = key;
  box.innerHTML =
    `<div class="cph"><b>${question.type === 'left' ? 'A player left' : 'Someone wants to join'}</b>` +
    `${questions.length > 1 ? `<small class="note">+${questions.length - 1} more</small>` : ''}</div>${html}`;
  box.hidden = false;
}

// ---------------------------------------------------------------------------------------------------------------
// "New version available" (A.10): for the host, between rounds only
// ---------------------------------------------------------------------------------------------------------------

/** Players whose presence carries no version are on a page before A.10. */
const OLDEST_KNOWN_VERSION = 'A.9';

/**
 * For the host, between rounds only (never mid-round): "New version available — tap to reload", and who is still
 * on an older page.
 */
export function drawUpdateBanner() {
  const banner = byId('updb');
  const state = session.gameState;
  const betweenRounds = session.isHost && !!state && state.phase !== 'play' && !isFinale();
  const olderPages = betweenRounds
    ? /** @type {*} */ (state).seats
        .filter(
          /** @param {*} seat */ seat =>
            !seat.isAI &&
            seat.playerId !== session.playerId &&
            session.online.has(seat.playerId) &&
            isNewerVersion(VERSION, (session.presence[seat.playerId] || {}).ver || OLDEST_KNOWN_VERSION)
        )
        .map(/** @param {*} seat */ seat => seat.name)
    : [];
  const reload =
    betweenRounds && session.newVersion
      ? '<button type="button" data-a="reload">New version available — tap to reload</button>'
      : '';
  const older = olderPages.length
    ? `<p>${escapeHtml(andList(olderPages))} ${olderPages.length > 1 ? 'are' : 'is'} on an older page — ask them to reload.</p>`
    : '';
  const html = reload + older;
  if (banner.dataset.h === html) return;
  banner.dataset.h = html;
  banner.innerHTML = html;
  banner.hidden = !html;
}
