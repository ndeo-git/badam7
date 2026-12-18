// @ts-check
/**
 * gameview.js — the game view in a round: the table at the top of the screen, the hand and the emoji line below it
 * (scrolled a little further when that's needed to show every row of the hand).
 * The page goes there on its own only on my turn, after a deal, and when I leave typing to play (Play now, or Send
 * on my turn). Nothing else scrolls the page during a round (Nikhil, 2026-12-18: no automatic scrolling except back
 * to the game on my turn); the browser's own scroll anchoring is off too (styles.css), so the page stays put when the
 * hand loses a row.
 *
 * Depends on: session.js, ui/dom.js, ui/show.js, ui/view.js. Never put here: Firebase code, game rules, or scrolling
 * the person didn't ask for.
 */

import { session } from '../session.js?v=A.25';
import { reducedMotion } from './dom.js?v=A.25';
import { showOpen } from './show.js?v=A.25';
import { mySeat } from './view.js?v=A.25';

/** Closer than this to the game view counts as on it (sub-pixel rounding, the address bar settling). */
const SLACK_PX = 2;

/** A round is on and nothing covers or replaces the table (the show, typing mode). */
function inRound() {
  const state = session.gameState;
  return !!state && state.phase === 'play' && !showOpen() && !document.body.classList.contains('typing');
}

/** How much of the hand's last row must show above the emoji line: a card's corner (its rank and suit). */
const CARD_PEEK_PX = 36;

/**
 * How far the page is from the game view: the felt's top at its scroll margin (room for the messages above), or a
 * little further down if that would hide a row of my hand behind the emoji line, so I always see every row (Nikhil,
 * 2026-12-18: a second row out of view went unnoticed).
 */
function offset() {
  const felt = /** @type {HTMLElement|null} */ (document.querySelector('.felt'));
  if (!felt || !felt.offsetParent) return 0;
  const margin = parseFloat(getComputedStyle(felt).scrollMarginTop) || 0;
  const distance = felt.getBoundingClientRect().top - margin;
  return distance + Math.max(0, lastRowTop() - distance + CARD_PEEK_PX - visibleBottom());
}

/**
 * The top of my hand's last row on screen now (cards that can be played bob up, so rows come from their layout
 * offsets, not where they're drawn); -Infinity without a hand.
 */
function lastRowTop() {
  const hand = document.getElementById('hand');
  const cards = hand ? /** @type {HTMLElement[]} */ (Array.from(hand.querySelectorAll('.cd'))) : [];
  if (!hand || !cards.length || !hand.offsetParent) return -Infinity;
  const tops = cards.map(card => card.offsetTop);
  return hand.getBoundingClientRect().top + Math.max(...tops) - Math.min(...tops);
}

/** The bottom of what I can see: the top of the emoji line when it shows, else the window's bottom. */
function visibleBottom() {
  const emoji = document.getElementById('emo');
  // the emoji line is fixed, so offsetParent can't tell whether it shows; its size can
  const box = emoji && !emoji.hidden ? emoji.getBoundingClientRect() : null;
  return box && box.height ? box.top : innerHeight;
}

/**
 * Moves to the game view, if a round is on and the page isn't there already.
 * @param {boolean} [smooth] glide there (my turn, a deal), unless reduced motion; otherwise jump.
 */
export function toGameView(smooth) {
  if (!inRound()) return;
  const distance = offset();
  if (Math.abs(distance) <= SLACK_PX) return;
  window.scrollTo({
    top: window.scrollY + distance,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto',
  });
}

/** It's my turn: back to the game view (unless I'm typing: the turn warning shows instead). */
export function gameViewForMyTurn() {
  if (mySeat() >= 0) toGameView(true);
}
