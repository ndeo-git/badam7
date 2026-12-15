// @ts-check
/**
 * watchers.js — the people watching a table (A.21): the small 👀 chip on the felt and the popup it opens with their
 * names. Built from presence (t/<code>/online), which every phone already follows: nothing here writes.
 *
 * Watcher names take no space on the screen (Nikhil, 2026-12-15): the chip shows only a count, and only when someone
 * is watching; the names are one tap away.
 *
 * The host's popup also holds the watchers' chat switch and a Mute button per watcher. A watcher who may not speak
 * loses the chat box and the emoji bar (the host drops what they send anyway).
 *
 * Depends on: session.js, ui/dom.js, ui/view.js. Used by: render.js (each redraw), controls.js (taps), main.js
 * (presence changes).
 * Never put here: Firebase code or game rules; the host's choices go through controls.js.
 */

import { session } from '../session.js?v=A.20';
import { byId, escapeHtml, toast } from './dom.js?v=A.20';
import { watchers, tableSettings, iMaySpeak, isMuted, mySeat } from './view.js?v=A.20';

/** Is the "Watching" popup open? Only on this phone. */
let panelOpen = false;
/** Could I speak at the last redraw? null before the first, so nothing is said on load. @type {boolean|null} */
let couldSpeak = null;

// ---------------------------------------------------------------------------------------------------------------
// The 👀 chip
// ---------------------------------------------------------------------------------------------------------------

/** The 👀 chip: "👀 2" while anyone watches, hidden otherwise; it also keeps the open popup up to date. */
export function drawWatcherChip() {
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
      return `<li><span class="nm">${escapeHtml(watcher.name)}${you}${muted ? ' 🔇' : ''}</span>${mute}</li>`;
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
  if (!may) byId('chatpanel').hidden = true;
  if (couldSpeak === true && !may && mySeat() < 0)
    toast(isMuted(session.playerId) ? 'The host muted you' : 'Chat is for the players at this table');
  if (couldSpeak === false && may && mySeat() < 0) toast('You can chat and react again');
  couldSpeak = may;
}
