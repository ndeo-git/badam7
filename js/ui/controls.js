// @ts-check
/**
 * controls.js — every tap, key and form on the page. One delegated click handler reads the button's data-a code;
 * there are no inline handlers. Player requests go to sync (sendRequest), host controls to hostControl, and
 * screen-only changes (panels, sounds) stay here.
 *
 * Taps are checked here first for quick feedback (a ✗ and a buzz for a card that doesn't fit, or a pass while
 * holding a playable card); the host checks them again, because the rules live there.
 *
 * Depends on: session.js, storage.js, version.js, sync/connection.js, sync/table.js, engine (lookups), ui/*.
 * Never put here: game rules or Firebase calls.
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import { VERSION } from '../version.js?v=A.25';
import { sendRequest, hostControl, goToTable, leaveTable, rename } from '../sync/connection.js?v=A.25';
import { newTableCode } from '../sync/table.js?v=A.25';
import { saveHostKey } from '../sync/access.js?v=A.25';
import { cleanName, cleanTableName, REACTION_EMOJI } from '../engine/actions.js?v=A.25';
import { byId, toast, vibrate, reducedMotion } from './dom.js?v=A.25';
import { errorBuzz, toggleSound, isSoundOn, showSoundButton } from './sound.js?v=A.25';
import { live } from './board.js?v=A.25';
import { closeShow, revealAll, showOpen, championShowing, showRunning } from './show.js?v=A.25';
import { render } from './render.js?v=A.25';
import {
  setSettingsPanel,
  isPanelOpen,
  onSettingChange,
  pickLength,
  stepLength,
  toggleLobbySettings,
  setLength,
  CUSTOM_LENGTH_RANGE,
} from './settings-panel.js?v=A.25';
import { sendReaction, askAboutAiSeat, currentAiSeatQuestion } from './social.js?v=A.25';
import {
  chatButton,
  sendPhrase,
  goToChat,
  toggleMessage,
  closeChat,
  closeChatOutside,
  enterTyping,
  playNow,
  sendTyped,
  inputLeft,
  followViewport,
  setBubblesOn,
} from './chat.js?v=A.25';
import { followGameView } from './gameview.js?v=A.25';
import { setWatchPanel, isWatchPanelOpen, setJoinList, isJoinListOpen } from './watchers.js?v=A.25';
import { openFeedback, setPanelRating, sendFromCard, dismissCard, setDraftText } from './feedback.js?v=A.25';
import {
  game,
  mySeat,
  movesOf,
  isMatchOn,
  seatIndexById,
  tableSettings,
  gameLength,
  CARD_PATTERN,
  AI_LEVELS,
} from './view.js?v=A.25';

/** The settings buttons' codes (data-f) and the engine's names for them. */
const SETTING_FIELDS = {
  hints: 'hints',
  hintOv: 'playersCanChangeHints',
  think: 'aiThinkSeconds',
  timer: 'turnTimerSeconds',
  ai: 'aiLevel',
  max: 'maxPlayers',
  wch: 'watchers',
  wcr: 'watchersChat',
  wnt: 'watcherNotices',
};
/** A risky button (end the match, leave, new table) needs a second tap within this time. */
const CONFIRM_MS = 5000;
/** A tap sent to the host shows as pending until the state confirms it, or this long. */
const PENDING_MS = 6000;

/** @type {Object<string, number>} When each confirmation was first asked for. */
const confirmAskedAt = {};

/**
 * True on the second tap within CONFIRM_MS; on the first, shows the warning.
 * @param {string} key
 * @param {string} warning
 */
function confirmed(key, warning) {
  if (Date.now() - (confirmAskedAt[key] || 0) > CONFIRM_MS) {
    confirmAskedAt[key] = Date.now();
    toast(warning);
    return false;
  }
  confirmAskedAt[key] = 0;
  return true;
}

/**
 * A red ✗ over a card that can't be played (or the Pass button), with the error sound.
 * @param {HTMLElement} element
 * @param {string} [message]
 */
function refuse(element, message) {
  const box = element.getBoundingClientRect();
  const mark = document.createElement('div');
  mark.className = 'bad';
  mark.textContent = '✗';
  mark.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  document.body.appendChild(mark);
  setTimeout(() => mark.remove(), 800);
  errorBuzz();
  vibrate(90);
  if (message) toast(message);
}

/** @type {number|undefined} */
let pendingTimer;

/**
 * Play a card or pass, on my turn only, once the last move has settled. Must play if you can.
 * @param {HTMLElement} button
 * @param {boolean} isPass
 */
function playOrPass(button, isPass) {
  const state = session.gameState;
  if (session.pendingTap || !state || state.phase !== 'play' || state.turn !== mySeat() || !live()) return;
  const card = /** @type {string} */ (button.dataset.c);
  const moves = movesOf(state.turn);
  if (!isPass && !CARD_PATTERN.test(card)) return;
  if (!isPass && !moves.includes(card)) {
    refuse(button);
    return;
  }
  if (isPass && moves.length) {
    refuse(button, 'You must play if you can');
    return;
  }
  if (!session.isHost) {
    const pending = (session.pendingTap = isPass ? 'pass' : card);
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      if (session.pendingTap === pending) {
        session.pendingTap = null;
        render();
      }
    }, PENDING_MS);
  }
  // the move number I saw, so a late tap can't count for a later turn
  if (isPass) sendRequest('pass', { moveNumber: state.moveCount || 0 });
  else sendRequest('mv', { card, moveNumber: state.moveCount || 0 });
  render();
}

/** @param {string} type @param {Object<string, *>} data */
const send = (type, data) => sendRequest(type, data);

/**
 * Handles a tap on anything with data-a.
 * @param {HTMLElement} button
 * @param {Event} [event]
 */
export function handleAction(button, event) {
  const action = /** @type {string} */ (button.dataset.a);
  const state = session.gameState;
  switch (action) {
    case 'play':
    case 'pass':
      playOrPass(button, action === 'pass');
      break;
    case 'showtap':
      if (championShowing()) closeShow();
      else if (showOpen()) revealAll();
      break;
    case 'showx':
      closeShow();
      break;
    case 'ask':
      if (
        button.dataset.c === 'end' &&
        !confirmed('end', 'Tap again to end the match — everyone starts a new game at 0')
      )
        return;
      // a seat held for someone who left needs a second tap (A.17)
      if (
        button.dataset.held &&
        !confirmed('held', `Tap again — this seat is held for ${button.dataset.held}`)
      )
        return;
      hostControl('ask', { id: button.dataset.id, choice: button.dataset.c });
      break;
    case 'endm':
      if (
        !confirmed(
          'end',
          gameLength().type === 'open'
            ? 'Tap again to end the game and crown the champion'
            : 'Tap again to end the match early'
        )
      )
        return;
      hostControl('endm');
      break;
    case 'bot':
      // during a match, adding an AI asks the host first (A.12)
      if (state && isMatchOn(state)) {
        askAboutAiSeat({ type: 'add' });
        render();
      } else hostControl('bot');
      break;
    case 'ailvl':
      hostControl('set', { field: 'aiLevel', value: AI_LEVELS.indexOf(/** @type {*} */ (button.dataset.l)) });
      break;
    case 'rm': {
      const seat = state && state.seats[+(/** @type {string} */ (button.dataset.i))];
      if (seat && seat.isAI && isMatchOn(/** @type {*} */ (state))) {
        askAboutAiSeat({ type: 'rm', seatId: /** @type {string} */ (seat.seatId) });
        render();
      } else hostControl('rm', +(/** @type {string} */ (button.dataset.i)));
      break;
    }
    case 'hq':
      answerAiSeatQuestion(/** @type {string} */ (button.dataset.c));
      break;
    case 'gear':
      setSettingsPanel(button.id === 'gear' ? !isPanelOpen() : true);
      break;
    case 'gearx':
      setSettingsPanel(false);
      break;
    case 'watchers':
      setWatchPanel(!isWatchPanelOpen());
      break;
    case 'watchx':
      setWatchPanel(false);
      break;
    case 'joins':
      setJoinList(!isJoinListOpen() || button.id !== 'jbadge');
      break;
    case 'joinx':
      setJoinList(false);
      break;
    case 'mute':
      hostControl('mute', { playerId: button.dataset.k, on: button.dataset.v === '1' });
      break;
    case 'myh':
      if (!tableSettings().playersCanChangeHints) return;
      storage.set('sl.hints', button.dataset.v === 't' ? '' : /** @type {string} */ (button.dataset.v));
      render();
      break;
    case 'mys':
      if ((button.dataset.v === '1') !== isSoundOn()) toggleSound();
      render();
      break;
    case 'myb':
      setBubblesOn(button.dataset.v === '1');
      render();
      break;
    case 'myv':
      storage.set('sl.vib', /** @type {string} */ (button.dataset.v));
      if (button.dataset.v === '1') vibrate(60);
      render();
      break;
    case 'lent':
      pickLength(/** @type {*} */ (button.dataset.t));
      break;
    case 'lens':
      // taps are handled on pointerdown (hold to repeat); a click without a pointer is the keyboard
      if (!(event && /** @type {MouseEvent} */ (event).detail))
        stepLength(/** @type {*} */ (button.dataset.t), +(/** @type {string} */ (button.dataset.d)));
      break;
    case 'setx':
      toggleLobbySettings();
      render();
      break;
    case 'setupok':
      storage.set('sl.setup.' + session.tableCode, '');
      hostControl('setupok');
      // the Next button can be at the bottom of a long screen: the Players card starts near the top
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      break;
    case 'reload':
      // ?v= gets past GitHub Pages' 10-minute cache; the table link itself stays the same
      location.replace(
        location.pathname +
          '?t=' +
          session.tableCode +
          '&v=' +
          encodeURIComponent(session.newVersion || VERSION)
      );
      break;
    case 'update':
      // a newer page is needed: the changing ?v= gets past GitHub Pages' cache; the table link stays the same
      location.replace(location.pathname + '?t=' + session.tableCode + '&v=' + Date.now().toString(36));
      break;
    case 'set':
      hostControl('set', {
        field: SETTING_FIELDS[/** @type {'hints'} */ (button.dataset.f)],
        value: +(/** @type {string} */ (button.dataset.v)),
      });
      break;
    case 'join':
      if (!session.nick) {
        toast('Type your name at the top first');
        byId('nick').focus();
        return;
      }
      sendRequest('join', {});
      break;
    case 'host':
      goToTable(newTableCode(Math.random), true, true);
      break;
    case 'savekey': {
      // a typed host key (A.24): kept on this browser, then the page starts over with it
      const input = /** @type {HTMLInputElement} */ (byId('hkey'));
      if (!saveHostKey(input.value)) {
        toast('That isn’t a host key: it has 10 letters and digits');
        return;
      }
      location.reload();
      break;
    }
    case 'reopen': {
      const last = storage.get('sl.lasthost');
      if (last) goToTable(last, false, false);
      break;
    }
    case 'leave':
      if (!confirmed('leave', 'Tap “Leave table” again to confirm')) return;
      leaveTable(() => {
        location.href = location.pathname;
      });
      break;
    case 'newtable': {
      if (!confirmed('newtable', 'Tap again to confirm — you’ll leave this table and get a new link')) return;
      const seatMe = !state || mySeat() >= 0 || !state.seats.length;
      leaveTable(() => goToTable(newTableCode(Math.random), seatMe, true));
      break;
    }
    case 'copy': {
      const link = /** @type {string} */ (byId('ilink').textContent);
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(
        () => toast('Link copied — paste it in WhatsApp'),
        () => toast('Press and hold the link to copy it')
      );
      break;
    }
    case 'rx':
      sendReaction(/** @type {string} */ (button.dataset.e), send);
      break;
    case 'chatlog':
      chatButton();
      break;
    case 'phrase':
      sendPhrase(/** @type {string} */ (button.dataset.q), send);
      break;
    case 'chattype':
      enterTyping();
      break;
    case 'chatplay':
      playNow();
      break;
    case 'chatgo':
      goToChat();
      break;
    case 'chatmsg':
      toggleMessage(button);
      break;
    case 'chatx':
      closeChat();
      break;
    case 'fb':
      // the header button toggles the panel; the round-end link opens it as source 'round'
      openFeedback(
        button.id === 'fbb' ? byId('fbpanel').hidden : true,
        button.dataset.src || 'menu',
        closeSettings
      );
      break;
    case 'fbx':
      openFeedback(false);
      break;
    case 'fbr':
      setPanelRating(/** @type {string} */ (button.dataset.v));
      break;
    case 'fbcard':
      sendFromCard(
        /** @type {string} */ (button.dataset.src),
        /** @type {string} */ (button.dataset.v),
        feedbackTimestamp,
        render
      );
      break;
    case 'fbcardx':
      dismissCard(/** @type {string} */ (button.dataset.src));
      render();
      break;
    default:
      // deal, lobby, reset, tolobby, again: host controls without a value
      hostControl(action, +(/** @type {string} */ (button.dataset.i)));
  }
}

/**
 * The host answers its own question about an AI seat (A.12): replace it at a level (keeping its points), remove
 * it only, add at the highest total, or end the match (second tap).
 * @param {string} choice
 */
function answerAiSeatQuestion(choice) {
  const question = currentAiSeatQuestion();
  if (!question) return;
  if (choice === 'end' && !confirmed('end', 'Tap again to end the match — everyone starts a new game at 0'))
    return;
  askAboutAiSeat(null);
  const seatId = question.type === 'rm' ? question.seatId : '';
  if (choice.startsWith('rep:')) hostControl('airep', { seatId, level: choice.slice(4) });
  else if (choice === 'only') hostControl('rm', seatIndexById(game(), seatId));
  else if (choice === 'hi') hostControl('aiadd');
  else if (choice === 'end') hostControl('aiend', { seatId });
  else render();
}

/** Opening feedback closes ⚙. */
const closeSettings = () => {
  if (isPanelOpen()) setSettingsPanel(false);
};

/** The server time placeholder for feedback writes (set by main.js once connected). @type {() => object} */
let feedbackTimestamp = () => ({});
/** @param {() => object} timestamp */
export function setFeedbackTimestamp(timestamp) {
  feedbackTimestamp = timestamp;
}

/** @type {{wait?: number, repeat?: number}} */
const holdTimers = {};
/** Holding − / + repeats, after a short wait. */
const HOLD_WAIT_MS = 420;
const HOLD_REPEAT_MS = 90;

/** Wires every listener on the page. */
export function wireControls() {
  onSettingChange(change => hostControl('set', change));
  byId('emo').insertAdjacentHTML(
    'beforeend',
    REACTION_EMOJI.map(
      emoji =>
        `<button type="button" data-a="rx" data-e="${emoji}" aria-label="React ${emoji}">${emoji}</button>`
    ).join('')
  );
  /** @type {HTMLInputElement} */ (byId('nick')).value = session.nick;
  showSoundButton();
  byId('emo').hidden = !session.tableCode;
  byId('bell').addEventListener('click', toggleSound);
  byId('nick').addEventListener('input', event =>
    rename(cleanName(/** @type {HTMLInputElement} */ (event.target).value))
  );
  document.addEventListener('click', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    const button = /** @type {HTMLElement|null} */ (target.closest('[data-a]'));
    // a tap outside a panel closes it
    closeChatOutside(target);
    if (!target.closest('#fbpanel,#fbb') && !byId('fbpanel').hidden) openFeedback(false);
    if (isPanelOpen() && !target.closest('#setpanel,[data-a=gear]')) setSettingsPanel(false);
    if (isWatchPanelOpen() && !target.closest('#watchpanel,#wchip')) setWatchPanel(false);
    if (isJoinListOpen() && !target.closest('#joinpanel,[data-a=joins]')) setJoinList(false);
    if (button) handleAction(button, event);
  });
  document.addEventListener('pointerdown', event => {
    const button = /** @type {HTMLButtonElement|null} */ (
      /** @type {HTMLElement} */ (event.target).closest('[data-a=lens]')
    );
    if (!button || button.disabled) return;
    event.preventDefault();
    const direction = +(/** @type {string} */ (button.dataset.d));
    const type = /** @type {*} */ (button.dataset.t);
    stepLength(type, direction);
    clearTimeout(holdTimers.wait);
    clearInterval(holdTimers.repeat);
    holdTimers.wait = setTimeout(() => {
      holdTimers.repeat = setInterval(() => stepLength(type, direction), HOLD_REPEAT_MS);
    }, HOLD_WAIT_MS);
  });
  ['pointerup', 'pointercancel'].forEach(type =>
    document.addEventListener(type, () => {
      clearTimeout(holdTimers.wait);
      clearInterval(holdTimers.repeat);
    })
  );
  document.addEventListener('input', event => {
    const box = /** @type {HTMLTextAreaElement} */ (event.target);
    if (box.classList && box.classList.contains('fbtext')) setDraftText(box.value);
  });
  document.addEventListener('change', event => {
    const input = /** @type {HTMLInputElement} */ (event.target);
    const type = /** @type {'rounds'|'pts'} */ (input.dataset && input.dataset.t);
    if (input.classList && input.classList.contains('lenv') && CUSTOM_LENGTH_RANGE[type])
      setLength(type, input.value, true);
    if (input.classList && input.classList.contains('tnv')) hostControl('tname', cleanTableName(input.value));
  });
  document.addEventListener('keydown', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (
      event.key === 'Enter' &&
      target.classList &&
      (target.classList.contains('lenv') || target.classList.contains('tnv'))
    )
      target.blur();
  });
  document.addEventListener('keydown', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    if ((event.key === 'Enter' || event.key === ' ') && target.dataset && target.dataset.a === 'play') {
      event.preventDefault();
      handleAction(target, event);
    }
  });
  // typing mode (A.25): Send (and Enter) keep the keyboard open; Send never takes the focus from the input
  byId('chat').addEventListener('submit', event => {
    event.preventDefault();
    sendTyped(sendRequest);
  });
  byId('chatsend').addEventListener('pointerdown', event => event.preventDefault());
  byId('msg').addEventListener('blur', inputLeft);
  followViewport();
  followGameView();
}

export { showRunning };
