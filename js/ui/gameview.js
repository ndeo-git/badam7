// @ts-check
/**
 * gameview.js — the game view during a round: the table at the top of the screen (as after a deal), with the hand
 * and the emoji line below it. Once on it, the page stays on it: whenever the layout shifts (a card played, the
 * turn bar changing, the hand losing a row, the keyboard closing), the page is put back. Scrolling by hand (to the
 * chat, the points) lets go of it until the next turn, Play now, or the keyboard closing (Nikhil, 2026-12-18: "it
 * should stay at the original game view; that should be the default if in doubt").
 *
 * Depends on: session.js, ui/dom.js, ui/show.js, ui/view.js. Never put here: Firebase code, game rules, or scrolling
 * for anything outside a round (the lobby and the scores scroll as usual).
 */

import { session } from '../session.js?v=A.25';
import { reducedMotion } from './dom.js?v=A.25';
import { showOpen } from './show.js?v=A.25';
import { mySeat } from './view.js?v=A.25';

/** A scroll within this long of a touch, wheel or key is the person's own. */
const GESTURE_MS = 1000;
/** Closer than this to the game view counts as on it (sub-pixel rounding, the address bar settling). */
const SLACK_PX = 2;

/** The page holds the game view (from a deal, my turn, Play now, the keyboard closing). */
let holding = false;
/** When the person last touched, wheeled or pressed a key (their own scrolling). */
let lastGestureAt = 0;

/** A round is on and nothing covers or replaces the table (the show, typing mode). */
function inRound() {
  const state = session.gameState;
  return !!state && state.phase === 'play' && !showOpen() && !document.body.classList.contains('typing');
}

/** How far the page is from the game view: the felt's top at its scroll margin (room for the messages above). */
function offset() {
  const felt = /** @type {HTMLElement|null} */ (document.querySelector('.felt'));
  if (!felt || !felt.offsetParent) return 0;
  const margin = parseFloat(getComputedStyle(felt).scrollMarginTop) || 0;
  return felt.getBoundingClientRect().top - margin;
}

/**
 * Moves to the game view (if not already there) and holds it from now on.
 * @param {boolean} [smooth] glide there (my turn), unless reduced motion; otherwise jump.
 */
export function holdGameView(smooth) {
  holding = true;
  if (!inRound()) return;
  const distance = offset();
  if (Math.abs(distance) <= SLACK_PX) return;
  window.scrollTo({
    top: window.scrollY + distance,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'auto',
  });
}

/** Lets go of the game view (the person went to the chat or scrolled away). */
export function releaseGameView() {
  holding = false;
}

/** After a redraw or a layout change: back to the game view if the page holds it and drifted. */
export function keepGameView() {
  if (!holding || !inRound()) return;
  const distance = offset();
  if (Math.abs(distance) > SLACK_PX) window.scrollTo({ top: window.scrollY + distance, behavior: 'auto' });
}

/** It's my turn: back to the game view (it replaces scrolling just far enough to show the hand). */
export function gameViewForMyTurn() {
  if (mySeat() >= 0) holdGameView(true);
}

/**
 * Watches the person's own scrolling (it lets go of the game view) and layout changes (they're undone while held).
 * Called once by controls.js.
 */
export function followGameView() {
  const gesture = () => {
    lastGestureAt = Date.now();
  };
  addEventListener('touchmove', gesture, { passive: true });
  addEventListener('wheel', gesture, { passive: true });
  // keys scroll the page only outside a field (typing a message is not scrolling)
  addEventListener('keydown', event => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (!target.closest || !target.closest('input, textarea')) gesture();
  });
  addEventListener(
    'scroll',
    () => {
      if (Date.now() - lastGestureAt < GESTURE_MS) holding = false;
    },
    { passive: true }
  );
  if (window.ResizeObserver) new ResizeObserver(() => keepGameView()).observe(document.body);
}
