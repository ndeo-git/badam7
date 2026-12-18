// @ts-check
/**
 * feedback.js — asking for feedback without getting in the way (A.16): the 📝 Feedback panel from the header, and
 * the "Enjoying the app?" card on the round scores screen and the end-of-match screen.
 *
 * Where it may appear:
 * - the header panel: any time, for anyone (source 'menu');
 * - round end: a quiet "📝 Feedback" link on the round scores screen. Someone who has never sent feedback from this
 *   phone gets the card instead, once per browser session, from the end of round 2 (source 'round');
 * - end of match: the card on the final standings, once per match, for a champion ('champ') or a match ended early
 *   after at least 1 finished round ('early'; it gets the same podium since A.19).
 * Never during a turn (only round-end and game-over screens carry it), and only for seated people: watchers don't
 * get it, and AI players have no phone. Sending or dismissing is remembered on the phone.
 *
 * Depends on: session.js, storage.js, sync/stats.js, ui/dom.js, ui/view.js, ui/chat.js. Never put here: game rules.
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import { sendFeedback, FEEDBACK_RATINGS } from '../sync/stats.js?v=A.25';
import { byId, escapeHtml, toast } from './dom.js?v=A.25';
import { mySeat, isGameOverShown } from './view.js?v=A.25';
import { closeChat } from './chat.js?v=A.25';

/** The card asks from the end of this round on (the same rule on the round and early-end screens). */
const ASK_FROM_ROUND = 2;
/** Text box limit, as the rules allow. */
const TEXT_LIMIT = 1000;

/** Phone keys: has ever sent feedback; the match already asked about. */
const SENT_KEY = 'sl.fb.sent';
const MATCH_KEY = 'sl.fb.match';
/** Session key: the round whose screen shows the card this session ('<code>:<round>'), or 'done'. */
const SESSION_KEY = 'sl.fb.session';

/** sessionStorage with errors ignored (private browsing may refuse it). */
const sessionStore = {
  /** @param {string} key */
  get(key) {
    try {
      return sessionStorage.getItem(key);
    } catch (error) {
      return null;
    }
  },
  /** @param {string} key @param {string} value */
  set(key, value) {
    try {
      sessionStorage.setItem(key, value);
    } catch (error) {
      // the session just won't remember it
    }
  },
};

/** Text typed in a card, kept across redraws. */
let draftText = '';
/** The card that was just sent, to thank the player on that screen ('' = none). */
let thankedKey = '';

/** Rounds finished this match (older hosts don't count them: then the round number). */
function roundsFinished() {
  const state = session.gameState;
  if (!state) return 0;
  return state.finishedRounds != null ? state.finishedRounds : state.round;
}

/** @returns {boolean} A seated person at a table (not a watcher, not the landing page). */
const seatedHere = () => !!session.gameState && mySeat() >= 0;

/** This round's key for the once-per-session rule. */
const roundKey = () => session.tableCode + ':' + (session.gameState ? session.gameState.round : 0);

/**
 * The rating card. One tap on a rating sends it (with any text typed first).
 * @param {string} key     Which card this is (thanks are shown on its own screen only).
 * @param {string} source  round | champ | early
 */
function cardHtml(key, source) {
  if (thankedKey === key)
    return '<div class="fbcard done" role="status">Thank you! 🙏 Nikhil will read it.</div>';
  const ratings = FEEDBACK_RATINGS.map(
    rating =>
      `<button type="button" data-a="fbcard" data-src="${source}" data-v="${rating.id}" aria-label="${rating.label}"><span>${rating.emoji}</span><small>${rating.label}</small></button>`
  ).join('');
  return (
    `<div class="fbcard" role="group" aria-label="Enjoying the app?"><button type="button" class="fbx" data-a="fbcardx" data-src="${source}" aria-label="Not now">✕</button>` +
    `<b>Enjoying the app?</b><small class="sub">Rate the app, not your score 🙂</small><div class="fbq">${ratings}</div>` +
    `<textarea class="fbtext" maxlength="${TEXT_LIMIT}" rows="2" placeholder="What should we improve? (optional)">${escapeHtml(draftText)}</textarea></div>`
  );
}

/** The quiet link on the round scores screen. */
const linkHtml = () =>
  '<p class="fblink"><button type="button" class="lnk" data-a="fb" data-src="round">📝 Feedback</button></p>';

/**
 * What the round scores screen carries: the card for a first-timer (once per session, from round 2), otherwise
 * the link. Nothing for watchers.
 * @returns {string} HTML.
 */
export function roundEndFeedback() {
  if (!seatedHere()) return '';
  const key = roundKey();
  if (thankedKey === key) return cardHtml(key, 'round');
  const asked = sessionStore.get(SESSION_KEY);
  const firstTimer = storage.get(SENT_KEY) !== '1';
  if (firstTimer && roundsFinished() >= ASK_FROM_ROUND && (!asked || asked === key)) {
    sessionStore.set(SESSION_KEY, key); // this round's screen keeps the card; later rounds get the link
    return cardHtml(key, 'round');
  }
  return linkHtml();
}

/**
 * The card on the final standings, once per match: after a champion, or after a match ended early with a finished
 * round (it gets the same podium, A.19). Nothing for watchers.
 * @returns {string} HTML.
 */
export function matchEndFeedback() {
  const state = session.gameState;
  if (!seatedHere() || !state || !isGameOverShown(state)) return '';
  const over = /** @type {import('../model/schema.js').MatchOver} */ (state.matchOver);
  const key = 'match:' + over.id;
  if (thankedKey === key) return cardHtml(key, 'champ');
  if (storage.get(MATCH_KEY) === over.id) return '';
  if (over.how === 'won') return cardHtml(key, 'champ');
  if (over.finishedRounds >= 1) return cardHtml(key, 'early');
  return '';
}

/** The key of the card shown for a source. @param {string} source */
const cardKeyFor = source =>
  source === 'round' ? roundKey() : 'match:' + /** @type {*} */ (session.gameState).matchOver.id;

/** Remembers that this card was answered (sent or dismissed), so it isn't asked again. @param {string} source */
function rememberAnswered(source) {
  if (source === 'round') sessionStore.set(SESSION_KEY, 'done');
  else storage.set(MATCH_KEY, /** @type {*} */ (session.gameState).matchOver.id);
}

/** The text typed in a card. @param {string} text */
export function setDraftText(text) {
  draftText = text.slice(0, TEXT_LIMIT);
}

/** ✕ on a card: not now. @param {string} source */
export function dismissCard(source) {
  rememberAnswered(source);
}

/**
 * A tap on a rating in a card sends it at once, with the text typed so far.
 * @param {string} source
 * @param {string} rating
 * @param {() => object} serverTimestamp
 * @param {() => void} redraw
 */
export function sendFromCard(source, rating, serverTimestamp, redraw) {
  if (!session.db) {
    toast('Not connected — try again in a moment');
    return;
  }
  const key = cardKeyFor(source);
  sendFeedback(session.db, feedbackRecord(rating, source, draftText, ''), serverTimestamp).then(
    () => {
      storage.set(SENT_KEY, '1');
      draftText = '';
      thankedKey = key;
      rememberAnswered(source);
      redraw();
    },
    () => toast('Couldn’t send — check your connection and try again')
  );
}

/**
 * One feedback entry (readable; see schema.FEEDBACK). Away from a table there's no game or rounds.
 * @param {string} rating @param {string} source @param {string} text @param {string} name
 * @returns {import('../sync/stats.js').Feedback}
 */
function feedbackRecord(rating, source, text, name) {
  /** @type {import('../sync/stats.js').Feedback} */
  const record = {
    rating,
    source,
    tableCode: (session.tableCode || '').slice(0, 12),
    device: deviceSummary().slice(0, 120),
  };
  if (text.trim()) record.text = text.trim().slice(0, TEXT_LIMIT);
  if (name) record.name = name;
  if (session.gameState && session.tableCode) {
    record.gameId = session.gameId;
    record.rounds = roundsFinished();
  }
  return record;
}

// ---------------------------------------------------------------------------------------------------------------
// The 📝 Feedback panel (header, or the link on the round scores screen)
// ---------------------------------------------------------------------------------------------------------------

/** The panel's chosen rating ('' = none yet). */
let panelRating = '';
/** Where the panel was opened from: the header ('menu') or the round-end link ('round'). */
let panelSource = 'menu';

/** Shows the chosen rating in the panel. @param {string} rating */
export function setPanelRating(rating) {
  panelRating = rating;
  document.querySelectorAll('#fbs button').forEach(button => {
    const chosen = /** @type {HTMLElement} */ (button).dataset.v === rating;
    button.classList.toggle('on', chosen);
    button.setAttribute('aria-checked', String(chosen));
  });
}

/**
 * Opens or closes the panel; opening closes the chat and settings panels.
 * @param {boolean} open
 * @param {string} [source]  'menu' (header) or 'round' (the round-end link).
 * @param {() => void} [closeOthers]
 */
export function openFeedback(open, source, closeOthers) {
  byId('fbpanel').hidden = !open;
  byId('fbb').setAttribute('aria-expanded', String(open));
  if (!open) return;
  panelSource = source || 'menu';
  closeChat();
  if (closeOthers) closeOthers();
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
 * Sends the panel: a rating is required; the message and the name are optional. The table code, device, version,
 * game and rounds are attached.
 * @param {() => object} serverTimestamp
 */
export function submitFeedback(serverTimestamp) {
  if (!panelRating) {
    toast('Tap a rating first — 👎 👌 👍 or ❤️');
    return;
  }
  if (!session.db) {
    toast('Not connected — try again in a moment');
    return;
  }
  const button = /** @type {HTMLButtonElement} */ (byId('fbsend'));
  const message = /** @type {HTMLTextAreaElement} */ (byId('fbm'));
  const name = /** @type {HTMLInputElement} */ (byId('fbn')).value.trim().slice(0, 40);
  button.disabled = true;
  sendFeedback(session.db, feedbackRecord(panelRating, panelSource, message.value, name), serverTimestamp)
    .then(
      () => {
        storage.set(SENT_KEY, '1');
        toast('Thank you! Nikhil will read it 🙏');
        message.value = '';
        setPanelRating('');
        openFeedback(false);
      },
      () => toast('Couldn’t send — check your connection and try again')
    )
    .finally(() => {
      button.disabled = false;
    });
}
