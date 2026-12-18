// @ts-check
/**
 * settings-panel.js — the ⚙ panel (my settings for everyone; table settings above them for the host), the
 * "Set up your table" screen (A.10, redrawn in A.18), the lobby's folding Settings section (A.18), and the game
 * length steppers.
 *
 * The table settings are the same rows everywhere (A.18): the game length as three choices (Open-ended, Rounds and
 * Points limit, each with − value +), switches for the hints, and − value + steppers for the pace settings. Locked
 * settings are greyed out with a reason: the game length during a match, the pace settings during a round. Hints can
 * change at any time. The buttons send codes (data-f: hints, hintOv, think, timer); controls.js turns them into the
 * engine's setting names.
 *
 * Depends on: session.js, storage.js, model/settings.js, ui/view.js, ui/dom.js, ui/sound.js, ui/feedback.js, ui/chat.js.
 * Never put here: Firebase code; changes go through controls.js to the host.
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import {
  DEFAULT_SETTINGS,
  THINK_SECONDS,
  TIMER_SECONDS,
  CUSTOM_LENGTH_RANGE,
  WATCHER_OPTIONS,
  lengthText,
  estimateText,
} from '../model/settings.js?v=A.25';
import { byId, escapeHtml } from './dom.js?v=A.25';
import { isMatchOn } from '../engine/match.js?v=A.25';
import { isSoundOn } from './sound.js?v=A.25';
import { openFeedback } from './feedback.js?v=A.25';
import { closeChat, bubblesOn } from './chat.js?v=A.25';
import { tableSettings, gameLength, settingsSummary, tableName } from './view.js?v=A.25';
import { TABLE_NAME_LENGTH } from '../engine/actions.js?v=A.25';

/** @typedef {'rounds'|'pts'} CustomLengthType */

let panelOpen = false;
/** Is the lobby's Settings section open (A.18)? Only on this phone. */
let lobbySettingsOpen = false;
/** A value typed or stepped but not yet sent. @type {{type: CustomLengthType, value: number}|null} */
let lengthDraft = null;
/** What Rounds and Points limit show before they were ever picked: a short match (≈ 4 rounds either way). */
const CUSTOM_START = { rounds: 4, pts: 50 };
/** Steps are sent after this pause, so holding + doesn't write on every step. */
const SEND_DELAY_MS = 450;

/** Is the ⚙ panel open? */
export const isPanelOpen = () => panelOpen;

/** The custom value shown: the draft, else the table's, else the starting value. @param {CustomLengthType} type */
function customValue(type) {
  const length = gameLength();
  if (lengthDraft && lengthDraft.type === type) return lengthDraft.value;
  return length.type === type ? length.value : CUSTOM_START[type];
}

/**
 * One row of choices (the player's own "Hints for me": table, on or off).
 * @param {string} label
 * @param {string} action   data-a of the buttons
 * @param {Array<string|number>} values
 * @param {string|number} current
 * @param {(value: *) => string} nameOf
 */
function choiceRow(label, action, values, current, nameOf) {
  const buttons = values
    .map(
      value =>
        `<button type="button" data-a="${action}" data-v="${value}" aria-pressed="${value === current}">${nameOf(value)}</button>`
    )
    .join('');
  return `<div class="srow" role="group" aria-label="${label}"><span>${label}</span>${buttons}</div>`;
}

/**
 * A setting's label with its explanation and, when locked, the reason.
 * @param {string} label
 * @param {string} [note]
 * @param {string} [lockReason]
 */
const labelHtml = (label, note, lockReason) =>
  `<span class="lbl">${label}${note ? `<small>${note}</small>` : ''}${lockReason ? `<small class="lock">🔒 ${lockReason}</small>` : ''}</span>`;

/**
 * An on/off switch. Its data-v is the value a tap sends (the opposite of now).
 * @param {string} label
 * @param {string} action   data-a
 * @param {string} field    data-f ('' for none)
 * @param {boolean} on
 * @param {string} [note]
 */
function switchRow(label, action, field, on, note) {
  return (
    `<div class="opt">${labelHtml(label, note)}<button type="button" class="sw" role="switch" aria-checked="${on}" aria-label="${label}" ` +
    `data-a="${action}"${field ? ` data-f="${field}"` : ''} data-v="${on ? 0 : 1}"></button></div>`
  );
}

/**
 * − value + through a list of allowed values; each button sends the neighbouring value.
 * @param {string} label
 * @param {string} field    data-f
 * @param {number[]} values
 * @param {number} current
 * @param {(value: number) => string} nameOf
 * @param {string} lockReason
 * @param {string} [note]
 */
function stepRow(label, field, values, current, nameOf, lockReason, note) {
  const index = values.indexOf(current);
  const less = index > 0 ? values[index - 1] : undefined;
  const more = index < values.length - 1 ? values[index + 1] : undefined;
  /** @param {number|undefined} value @param {string} sign @param {string} words */
  const button = (value, sign, words) =>
    `<button type="button" data-a="set" data-f="${field}" data-v="${value}" aria-label="${words} ${label.toLowerCase()}" ${value === undefined || lockReason ? 'disabled' : ''}>${sign}</button>`;
  return (
    `<div class="opt${lockReason ? ' locked' : ''}" role="group" aria-label="${label}">${labelHtml(label, note, lockReason)}` +
    `<span class="stp">${button(less, '−', 'Less')}<span class="val">${nameOf(current)}</span>${button(more, '+', 'More')}</span></div>`
  );
}

/**
 * One game-length choice: the radio part picks it; Rounds and Points limit have − value + (typing allowed).
 * @param {'open'|CustomLengthType} type
 * @param {boolean} chosen
 * @param {string} lockReason
 * @param {string} note
 */
function lengthOption(type, chosen, lockReason, note) {
  const names = { open: 'Open-ended', rounds: 'Rounds', pts: 'Points limit' };
  const disabled = lockReason ? 'disabled' : '';
  const pick =
    `<button type="button" class="pick" role="radio" aria-checked="${chosen}" data-a="lent" data-t="${type}" ${disabled}>` +
    `<span class="radio" aria-hidden="true"></span>${labelHtml(names[type], note)}</button>`;
  if (type === 'open') return `<div class="opt${chosen ? ' on' : ''}">${pick}</div>`;
  const range = CUSTOM_LENGTH_RANGE[type];
  const words = type === 'rounds' ? 'rounds' : 'points';
  const stepper =
    `<span class="stp"><button type="button" data-a="lens" data-t="${type}" data-d="-1" aria-label="Fewer ${words}" ${disabled}>−</button>` +
    `<input class="lenv" data-t="${type}" type="number" inputmode="numeric" min="${range.min}" max="${range.max}" value="${customValue(type)}" aria-label="${type === 'rounds' ? 'Number of rounds' : 'Points limit'}" ${disabled}>` +
    `<button type="button" data-a="lens" data-t="${type}" data-d="1" aria-label="More ${words}" ${disabled}>+</button></span>`;
  return `<div class="opt${chosen ? ' on' : ''}">${pick}${stepper}</div>`;
}

/** How the watcher choices read (A.21). */
const WATCHER_NAMES = { link: 'With the link', none: 'No' };

/**
 * Who may watch (A.21): a segmented choice, with "Anyone" greyed until open tables exist.
 * @param {'link'|'none'} current
 * @param {boolean} explained
 */
function watchersRow(current, explained) {
  const buttons = WATCHER_OPTIONS.map(
    (option, index) =>
      `<button type="button" role="radio" data-a="set" data-f="wch" data-v="${index}" aria-checked="${option === current}">${WATCHER_NAMES[option]}</button>`
  ).join('');
  const later =
    '<button type="button" role="radio" aria-checked="false" disabled title="Comes with open tables">Anyone</button>';
  const note = explained
    ? 'Watchers see the cards played, never a hand. “Anyone” comes later, with open tables.'
    : '';
  return (
    `<div class="opt tnrow">${labelHtml('Watchers', note)}` +
    `<span class="lvls wlv" role="radiogroup" aria-label="Who may watch">${buttons}${later}</span></div>`
  );
}

/**
 * The host's table settings. With explanations on the setup screen.
 * @param {boolean} explained
 */
function tableRows(explained) {
  const state = /** @type {*} */ (session.gameState);
  const settings = tableSettings();
  const length = gameLength();
  /** @param {string} text */
  const explain = text => (explained ? text : '');
  const paceLocked = state.phase === 'play' ? 'Change between rounds' : '';
  // free again once the match is decided, so the host can pick the next match's length before Play again
  const lengthLocked = isMatchOn(state)
    ? 'Locked until this match ends (now ' + lengthText(length) + ')'
    : '';
  const chosen = lengthDraft ? lengthDraft.type : length.type;
  const estimate = `<span class="est">${estimateText(customValue('pts'), state.seats.length)}</span>`;
  const nameRow =
    `<div class="opt tnrow">${labelHtml('Table name', explain('Optional. Shows in the lobby and the invite.'))}` +
    `<input class="tnv" type="text" maxlength="${TABLE_NAME_LENGTH}" value="${escapeHtml(tableName())}" placeholder="e.g. Summer of 86" aria-label="Table name" autocomplete="off"></div>`;
  return (
    `<p class="sec">Game length</p>${lengthLocked ? `<p class="lock">🔒 ${lengthLocked}</p>` : ''}` +
    `<div class="lens${lengthLocked ? ' locked' : ''}" role="radiogroup" aria-label="Game length">` +
    lengthOption('open', chosen === 'open', lengthLocked, explain('Play as long as you like')) +
    lengthOption('rounds', chosen === 'rounds', lengthLocked, '') +
    lengthOption('pts', chosen === 'pts', lengthLocked, estimate) +
    '</div><p class="sec">Play</p>' +
    switchRow('Hints', 'set', 'hints', settings.hints, explain('Cards you can play glow on your turn.')) +
    switchRow(
      'Players can change hints',
      'set',
      'hintOv',
      settings.playersCanChangeHints,
      explain('Each player then picks in their own ⚙.')
    ) +
    stepRow(
      'AI think time',
      'think',
      THINK_SECONDS,
      settings.aiThinkSeconds,
      value => value + ' s',
      paceLocked,
      explain('How long AI players wait before playing.')
    ) +
    stepRow(
      'Turn timer',
      'timer',
      TIMER_SECONDS,
      settings.turnTimerSeconds,
      value => (value ? value + ' s' : 'Off'),
      paceLocked,
      explain('When it runs out, the AI plays for that person.')
    ) +
    // the table's name and who may watch come last: rarely changed, and the game plays the same without them
    `<p class="sec">Table</p>${nameRow}${watchersRow(settings.watchers, explained)}` +
    switchRow(
      'Notices about watchers',
      'set',
      'wnt',
      settings.watcherNotices !== false,
      explain('A short note when someone starts watching or asks to join, and a chime for you.')
    )
  );
}

/** Every player's own settings, saved on this phone: hints (when allowed), sound, vibration, the message line (A.25). */
function myRows() {
  const settings = session.gameState ? tableSettings() : DEFAULT_SETTINGS;
  const myHints = storage.get('sl.hints');
  const vibrationOn = storage.get('sl.vib') !== '0';
  const hints = settings.playersCanChangeHints
    ? choiceRow(
        'Hints for me',
        'myh',
        ['t', '1', '0'],
        myHints === '1' ? '1' : myHints === '0' ? '0' : 't',
        value =>
          value === 't' ? 'Table (' + (settings.hints ? 'on' : 'off') + ')' : value === '1' ? 'On' : 'Off'
      )
    : `<div class="opt">${labelHtml('Hints for me', 'The host sets hints for everyone: ' + (settings.hints ? 'on' : 'off') + '.')}</div>`;
  const sound = switchRow('Sound', 'mys', '', isSoundOn(), 'All game sounds on this phone (same as 🔊).');
  const vibration = navigator.vibrate
    ? switchRow('Vibration', 'myv', '', vibrationOn, 'A buzz on your turn and when you pass.')
    : '';
  const messageLine = switchRow(
    'Chat bubbles',
    'myb',
    '',
    bubblesOn(),
    'New messages show briefly in a bubble at the sender’s seat. Off: in a line at the top of the screen instead.'
  );
  return hints + sound + vibration + messageLine;
}

/** The ⚙ panel: table settings above my own for the host; my own (and a summary of the table's) for others. */
function panelHtml() {
  const hostView = session.isHost && session.gameState;
  const tableNote =
    !session.isHost && session.gameState && session.gameState.seats
      ? `<p class="note">Table: ${escapeHtml(settingsSummary())}. Only the host can change these.</p>`
      : '';
  return (
    `<div class="cph"><b>${hostView ? 'Settings' : 'My settings'}</b><button type="button" class="x" data-a="gearx">Close</button></div>` +
    `${hostView ? `<h3>Table settings</h3>${tableRows(false)}<h3>My settings</h3>` : ''}${myRows()}${tableNote}`
  );
}

/** Redraws the ⚙ panel when it's open (not while the host is typing a number in it). */
export function drawSettingsPanel() {
  const panel = byId('setpanel');
  if (!panelOpen) {
    panel.hidden = true;
    return;
  }
  const focused = document.activeElement;
  if (
    focused &&
    panel.contains(focused) &&
    (focused.classList.contains('lenv') || focused.classList.contains('tnv'))
  )
    return;
  const html = panelHtml();
  if (panel.dataset.h !== html) {
    panel.innerHTML = html;
    panel.dataset.h = html;
  }
  panel.hidden = false;
}

/** Opens or closes ⚙; opening closes the chat and feedback panels. @param {boolean} open */
export function setSettingsPanel(open) {
  panelOpen = open;
  byId('gear').setAttribute('aria-expanded', String(open));
  if (open) {
    closeChat();
    if (!byId('fbpanel').hidden) openFeedback(false);
  }
  drawSettingsPanel();
}

/** "Next: add players →", at the top and the bottom of the setup screen. */
const NEXT_BUTTON = '<button type="button" class="next" data-a="setupok">Next: add players →</button>';

/**
 * "Set up your table": shown once to the creator of a new table, before the lobby (A.10). Two steps (A.18), so it's
 * clear that adding players comes next.
 */
export const setupPanel = () =>
  '<div class="panel setup"><h2>Set up your table</h2>' +
  '<p class="steps"><span><b>1</b>Settings</span><span class="todo"><b>2</b>Add players</span></p>' +
  `${NEXT_BUTTON}${tableRows(true)}${NEXT_BUTTON}<p class="cue">You can change these later with ⚙ at the top.</p></div>`;

/** The lobby's Settings section for the host: a one-line summary that opens into the table settings (A.18). */
export const lobbySettings = () =>
  `<div class="sett"><button type="button" class="setx" data-a="setx" aria-expanded="${lobbySettingsOpen}">⚙ Settings ` +
  `<small>${escapeHtml(settingsSummary())}</small><b>${lobbySettingsOpen ? 'Done ▴' : 'Change ▾'}</b></button>` +
  `${lobbySettingsOpen ? `<div class="body">${tableRows(false)}</div>` : ''}</div>`;

/** Opens or closes the lobby's Settings section; the caller redraws. */
export function toggleLobbySettings() {
  lobbySettingsOpen = !lobbySettingsOpen;
}

// ---------------------------------------------------------------------------------------------------------------
// Game length: pick Open-ended, Rounds or Points limit; − / + (hold to repeat) and typing, sent after a short pause
// ---------------------------------------------------------------------------------------------------------------

/** @type {(change: {field: string, value: *}) => void} */
let sendSetting = () => {};

/** controls.js gives the panel its way to change a setting. @param {(change: {field: string, value: *}) => void} send */
export function onSettingChange(send) {
  sendSetting = send;
}

/** May the game length change now? Only the host, and only while no match is on (before round 1, or once decided). */
const lengthEditable = () => session.isHost && !!session.gameState && !isMatchOn(session.gameState);

/**
 * Picked a game-length choice: Open-ended, or Rounds / Points limit at the value its box shows.
 * @param {'open'|CustomLengthType} type
 */
export function pickLength(type) {
  if (!lengthEditable() || gameLength().type === type) return;
  lengthDraft = null;
  sendSetting({
    field: 'length',
    value: type === 'open' ? { type, value: 0 } : { type, value: customValue(type) },
  });
}

/**
 * − / + on Rounds or Points limit: picks that choice too. Steps land on the step's multiples (25, 50, 75 … points),
 * so a typed 273 goes to 300 or 250.
 * @param {CustomLengthType} type
 * @param {number} direction
 */
export function stepLength(type, direction) {
  const range = CUSTOM_LENGTH_RANGE[type];
  if (!lengthEditable() || !range) return;
  const stepped = customValue(type) + direction * range.step;
  setLength(type, Math.round(stepped / range.step) * range.step);
}

/** @type {number|undefined} */
let sendTimer;

/**
 * Sets a custom length: clamped to its range, shown at once, sent after a pause (or at once after typing).
 * @param {CustomLengthType} type
 * @param {*} value
 * @param {boolean} [sendNow]
 */
export function setLength(type, value, sendNow) {
  const range = CUSTOM_LENGTH_RANGE[type];
  if (!lengthEditable() || !range) return;
  const clamped = Math.max(range.min, Math.min(range.max, Math.round(+value) || range.min));
  lengthDraft = { type, value: clamped };
  document.querySelectorAll(`.lenv[data-t="${type}"]`).forEach(input => {
    if (input !== document.activeElement) /** @type {HTMLInputElement} */ (input).value = String(clamped);
  });
  // the chosen dot follows at once, before the table confirms
  document.querySelectorAll('.lens [data-a=lent]').forEach(pick => {
    const on = /** @type {HTMLElement} */ (pick).dataset.t === type;
    pick.setAttribute('aria-checked', String(on));
    /** @type {HTMLElement} */ (pick.parentElement).classList.toggle('on', on);
  });
  if (type === 'pts') {
    const players = session.gameState ? session.gameState.seats.length : 0;
    document.querySelectorAll('.est').forEach(note => (note.textContent = estimateText(clamped, players)));
  }
  clearTimeout(sendTimer);
  const send = () => {
    const draft = lengthDraft;
    lengthDraft = null;
    if (draft) sendSetting({ field: 'length', value: { type: draft.type, value: draft.value } });
  };
  // typed values go at once (no timer: the order of writes stays the same as a tap's)
  if (sendNow) send();
  else sendTimer = setTimeout(send, SEND_DELAY_MS);
}

export { CUSTOM_LENGTH_RANGE };
