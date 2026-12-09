// @ts-check
/**
 * dom.js — small DOM helpers shared by the UI: element lookup, escaping, the toast, message bubbles, vibration.
 *
 * Every piece of player-typed text (names, chat) goes through escapeHtml before it becomes HTML; tests/e2e.js
 * (scenario xss) checks every screen for it.
 * Depends on: storage.js. Never put here: game rules or Firebase code.
 */

import { storage } from '../storage.js?v=A.17';

/** @param {string} id @returns {HTMLElement} An element of index.html (they always exist). */
export const byId = id => /** @type {HTMLElement} */ (document.getElementById(id));

const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Makes text safe to put into HTML (also inside attribute values).
 * @param {*} text
 * @returns {string}
 */
export const escapeHtml = text =>
  String(text ?? '').replace(/[&<>"']/g, char => HTML_ENTITIES[/** @type {'&'} */ (char)]);

/** The player asked their system for less motion: no flying cards, confetti or trails. */
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** "Kaka", "Kaka and Tai", "Aaji, Kaka and Tai". @param {string[]} items */
export const andList = items =>
  items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];

/** How long a toast stays. */
const TOAST_MS = 3000;
/** @type {number|undefined} */
let toastTimer;

/** A short message at the bottom of the screen. @param {string} text */
export function toast(text) {
  const element = byId('toast');
  element.textContent = text;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), TOAST_MS);
}

/** Bubbles at the top: at most this many at once, each for this long. */
const BUBBLES_SHOWN = 2;
const BUBBLE_MS = 5100;

/**
 * A message bubble at the top of the screen (chat, Sure / Not-sure notices). A bubble with the same key replaces the
 * older one, so each player has at most one notice showing.
 * @param {string} html  Already escaped.
 * @param {string} [key]
 */
export function bubble(html, key) {
  const element = document.createElement('div');
  element.className = 'bub';
  element.innerHTML = html;
  const box = byId('bubbles');
  if (key)
    for (const other of [...box.children])
      if (/** @type {HTMLElement} */ (other).dataset.k === key) other.remove();
  element.dataset.k = key || '';
  box.appendChild(element);
  while (box.children.length > BUBBLES_SHOWN) /** @type {Element} */ (box.firstChild).remove();
  setTimeout(() => element.remove(), BUBBLE_MS);
}

/**
 * Vibrates where supported, unless turned off in ⚙ My settings.
 * @param {number|number[]} pattern
 */
export function vibrate(pattern) {
  if (storage.get('sl.vib') === '0' || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch (error) {
    // some browsers refuse without a recent tap; nothing to do
  }
}
