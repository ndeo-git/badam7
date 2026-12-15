// @ts-check
/**
 * watchers.js — the people watching a table (A.21): the small 👀 chip on the felt and the popup it opens with their
 * names. Built from presence (t/<code>/online), which every phone already follows: nothing here writes.
 *
 * Watcher names take no space on the screen (Nikhil, 2026-12-15): the chip shows only a count, and only when someone
 * is watching; the names are one tap away.
 *
 * Depends on: session.js, ui/dom.js, ui/view.js. Used by: render.js (each redraw), controls.js (taps), main.js
 * (presence changes).
 * Never put here: Firebase code or game rules; the host's choices go through controls.js.
 */

import { session } from '../session.js?v=A.20';
import { byId, escapeHtml } from './dom.js?v=A.20';
import { watchers } from './view.js?v=A.20';

/** Is the "Watching" popup open? Only on this phone. */
let panelOpen = false;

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
  const rows = list
    .map(
      watcher =>
        `<li><span class="nm">${escapeHtml(watcher.name)}${watcher.playerId === session.playerId ? ' (you)' : ''}</span></li>`
    )
    .join('');
  const html =
    `<div class="cph"><b>Watching (${list.length})</b><button type="button" class="x" data-a="watchx">Close</button></div>` +
    `<ul class="wlist">${rows}</ul><p class="note">Watchers see the cards played, never anyone’s hand.</p>`;
  if (panel.dataset.h !== html) {
    panel.innerHTML = html;
    panel.dataset.h = html;
  }
  panel.hidden = false;
}
