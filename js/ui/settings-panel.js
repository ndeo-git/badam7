// @ts-check
/**
 * settings-panel.js — the ⚙ panel (my settings for everyone; table settings above them for the host), the
 * "Set up your table" screen (A.10), and the custom game length stepper.
 *
 * Locked settings are greyed out with a reason: the game length during a match, the pace settings during a round.
 * Hints can change at any time. The buttons send codes (data-f: hints, hintOv, len, think, timer, ai); controls.js
 * turns them into the engine's setting names.
 *
 * Depends on: session.js, storage.js, model/settings.js, ui/view.js, ui/dom.js, ui/sound.js, ui/social.js.
 * Never put here: Firebase code; changes go through controls.js to the host.
 */

import { session } from '../session.js?v=A.16';
import { storage } from '../storage.js?v=A.16';
import {
  DEFAULT_SETTINGS,
  THINK_SECONDS,
  TIMER_SECONDS,
  LENGTH_PRESETS,
  CUSTOM_LENGTH_RANGE,
  lengthText,
  estimateText,
} from '../model/settings.js?v=A.16';
import { byId, escapeHtml } from './dom.js?v=A.16';
import { isSoundOn } from './sound.js?v=A.16';
import { openFeedback } from './feedback.js?v=A.16';
import { tableSettings, gameLength, settingsSummary } from './view.js?v=A.16';

/** @typedef {'rounds'|'pts'} CustomLengthType */

let panelOpen = false;
/** The custom length type the host is editing ('' = none). @type {''|CustomLengthType} */
let editingLength = '';
/** A value typed or stepped but not yet sent. @type {{type: CustomLengthType, value: number}|null} */
let lengthDraft = null;
/** What a custom length starts at when first picked. */
const CUSTOM_START = { rounds: 12, pts: 250 };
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
 * One row of choices.
 * @param {string} label
 * @param {string} action   data-a of the buttons
 * @param {string} field    data-f ('' for none)
 * @param {Array<string|number>} values
 * @param {string|number} current
 * @param {(value: *) => string} nameOf
 * @param {string} [lockReason]
 * @param {string} [note]
 */
function choiceRow(label, action, field, values, current, nameOf, lockReason, note) {
  const buttons = values
    .map(
      value =>
        `<button type="button" data-a="${action}"${field ? ` data-f="${field}"` : ''} data-v="${value}" aria-pressed="${value === current}" ${lockReason ? 'disabled' : ''}>${nameOf(value)}</button>`
    )
    .join('');
  return (
    `<div class="srow${lockReason ? ' locked' : ''}" role="group" aria-label="${label}"><span>${label}` +
    `${note ? `<small>${note}</small>` : ''}${lockReason ? `<small class="lock">🔒 ${lockReason}</small>` : ''}</span>${buttons}</div>`
  );
}

/** @param {number} index */
function presetName(index) {
  const preset = LENGTH_PRESETS[index];
  if (preset.type === 'open') return 'Open-ended';
  return preset.type === 'rounds' ? preset.value + ' rounds' : preset.value + ' pts';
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
  const betweenRounds = state.phase === 'play' ? 'Change between rounds' : '';
  const lengthLocked = state.round ? 'Locked until this match ends (now ' + lengthText(length) + ')' : '';
  const preset = LENGTH_PRESETS.findIndex(
    option => option.type === length.type && option.value === length.value
  );
  const custom = length.type !== 'open' && (preset < 0 || editingLength === length.type) ? length.type : '';
  const presets = LENGTH_PRESETS.map(
    (_, index) =>
      `<button type="button" data-a="set" data-f="len" data-v="${index}" aria-pressed="${index === preset && !custom}" ${lengthLocked ? 'disabled' : ''}>${presetName(index)}</button>`
  ).join('');
  const customButtons = ['rounds', 'pts']
    .map(
      type =>
        `<button type="button" data-a="lenc" data-t="${type}" aria-pressed="${custom === type}" ${lengthLocked ? 'disabled' : ''}>Custom ${type === 'rounds' ? 'rounds' : 'points'}</button>`
    )
    .join('');
  let html =
    `<div class="srow${lengthLocked ? ' locked' : ''}" role="group" aria-label="Game length"><span>Game length` +
    explain(
      '<small>A set number of rounds, or play until someone reaches a points limit. Lowest total wins.</small>'
    ) +
    `${lengthLocked ? `<small class="lock">🔒 ${lengthLocked}</small>` : ''}</span>${presets}${customButtons}</div>`;
  if (custom && !lengthLocked) {
    const range = CUSTOM_LENGTH_RANGE[custom];
    html +=
      `<div class="step"><button type="button" data-a="lens" data-d="-1" aria-label="Less">−</button>` +
      `<input class="lenv" data-t="${custom}" type="number" inputmode="numeric" min="${range.min}" max="${range.max}" value="${customValue(custom)}" aria-label="${custom === 'rounds' ? 'Number of rounds' : 'Points limit'}">` +
      `<button type="button" data-a="lens" data-d="1" aria-label="More">+</button><span>${custom === 'rounds' ? 'rounds (1–50)' : 'points (50–1000)'}</span></div>`;
  }
  if (length.type === 'pts')
    html += `<p class="note est">${estimateText(customValue('pts'), state.seats.length)}</p>`;
  return (
    html +
    choiceRow(
      'Hints',
      'set',
      'hints',
      [1, 0],
      settings.hints ? 1 : 0,
      value => (value ? 'On' : 'Off'),
      '',
      explain('Cards you can play glow on your turn.')
    ) +
    choiceRow(
      'Players can change hints',
      'set',
      'hintOv',
      [0, 1],
      settings.playersCanChangeHints ? 1 : 0,
      value => (value ? 'Yes' : 'No'),
      '',
      explain('Each player can then turn their own hints on or off in ⚙.')
    ) +
    choiceRow(
      'AI think time',
      'set',
      'think',
      THINK_SECONDS,
      settings.aiThinkSeconds,
      value => value + ' s',
      betweenRounds,
      'How long AI players wait before playing. Only matters with AI players.'
    ) +
    choiceRow(
      'Turn timer',
      'set',
      'timer',
      TIMER_SECONDS,
      settings.turnTimerSeconds,
      value => (value ? value + ' s' : 'Off'),
      betweenRounds,
      explain(
        'Time for each turn. When it runs out, the AI plays for that person. The countdown shows for the last 15 s.'
      )
    )
  );
}

/** Every player's own settings, saved on this phone: hints (when allowed), sound, vibration. */
function myRows() {
  const settings = session.gameState ? tableSettings() : DEFAULT_SETTINGS;
  const myHints = storage.get('sl.hints');
  const vibrationOn = storage.get('sl.vib') !== '0';
  const hints = settings.playersCanChangeHints
    ? choiceRow(
        'Hints for me',
        'myh',
        '',
        ['t', '1', '0'],
        myHints === '1' ? '1' : myHints === '0' ? '0' : 't',
        value =>
          value === 't' ? 'Table (' + (settings.hints ? 'on' : 'off') + ')' : value === '1' ? 'On' : 'Off'
      )
    : `<div class="srow"><span>Hints for me<small>The host sets hints for everyone: ${settings.hints ? 'on' : 'off'}.</small></span></div>`;
  const sound = choiceRow(
    'Sound',
    'mys',
    '',
    ['1', '0'],
    isSoundOn() ? '1' : '0',
    value => (value === '1' ? 'On' : 'Off'),
    '',
    'All game sounds on this phone (same as 🔊).'
  );
  const vibration = navigator.vibrate
    ? choiceRow(
        'Vibration',
        'myv',
        '',
        ['1', '0'],
        vibrationOn ? '1' : '0',
        value => (value === '1' ? 'On' : 'Off'),
        '',
        'A buzz on your turn and when you pass.'
      )
    : '';
  return hints + sound + vibration;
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
  if (focused && panel.contains(focused) && focused.classList.contains('lenv')) return;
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
    byId('chatpanel').hidden = true;
    if (!byId('fbpanel').hidden) openFeedback(false);
  }
  drawSettingsPanel();
}

/** "Set up your table": shown once to the creator of a new table, before the lobby (A.10). */
export const setupPanel = () =>
  `<div class="panel"><h2>Set up your table</h2><p class="note">Choose how you want to play. You can change these later with ⚙ at the top (the game length until round 1 is dealt).</p>${tableRows(true)}<div class="btns"><button data-a="setupok">Next: invite players</button></div></div>`;

// ---------------------------------------------------------------------------------------------------------------
// Custom game length: − / + (hold to repeat) and typing; sent to the table after a short pause
// ---------------------------------------------------------------------------------------------------------------

/** @type {(change: {field: string, value: *}) => void} */
let sendSetting = () => {};

/** controls.js gives the panel its way to change a setting. @param {(change: {field: string, value: *}) => void} send */
export function onSettingChange(send) {
  sendSetting = send;
}

/**
 * Picked "Custom rounds" or "Custom points": edit that type, switching the table to it (with a starting value) if
 * it isn't already. The caller redraws.
 * @param {CustomLengthType} type
 */
export function pickCustomLength(type) {
  editingLength = type;
  lengthDraft = null;
  if (gameLength().type !== type)
    sendSetting({ field: 'length', value: { type, value: CUSTOM_START[type] } });
}

/** A preset was picked: stop editing a custom value. */
export function stopEditingLength() {
  editingLength = '';
  lengthDraft = null;
}

/** − / +. @param {number} direction */
export function stepLength(direction) {
  if (!session.isHost || !session.gameState || session.gameState.round) return;
  const type = /** @type {*} */ (editingLength || gameLength().type);
  const range = CUSTOM_LENGTH_RANGE[/** @type {CustomLengthType} */ (type)];
  if (!range) return;
  setLength(type, customValue(type) + direction * range.step);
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
  const clamped = Math.max(range.min, Math.min(range.max, Math.round(+value) || range.min));
  lengthDraft = { type, value: clamped };
  document.querySelectorAll('.lenv').forEach(input => {
    if (input !== document.activeElement) /** @type {HTMLInputElement} */ (input).value = String(clamped);
  });
  if (type === 'pts') {
    const players = session.gameState ? session.gameState.seats.length : 0;
    document.querySelectorAll('.est').forEach(note => (note.textContent = estimateText(clamped, players)));
  }
  clearTimeout(sendTimer);
  sendTimer = setTimeout(
    () => {
      const draft = lengthDraft;
      lengthDraft = null;
      if (draft) sendSetting({ field: 'length', value: { type: draft.type, value: draft.value } });
    },
    sendNow ? 0 : SEND_DELAY_MS
  );
}

export { CUSTOM_LENGTH_RANGE };
