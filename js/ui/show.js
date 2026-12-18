// @ts-check
/**
 * show.js — the end-of-round show and the champion show, full screen over the board.
 *
 * Round show (A): the final card gets its moment first (finale), then the winner banner with fanfare and confetti,
 * then the other players one by one in ascending points with their leftover cards and totals (A.11), and the
 * limit-bust tease. Champion show (A.9): after the round show, on every phone that sees the match end; a match the
 * host ended early gets the same show with its standings so far (A.19). A match ended before any round finished gets
 * a short "Match ended" note instead.
 * Each phone runs its own show, only if it saw the round end; tapping skips; the scores panel waits for it.
 *
 * Depends on: session.js, ui/view.js, ui/dom.js, ui/sound.js, ui/render.js. Never put here: Firebase code.
 */

import { session } from '../session.js?v=A.25';
import { byId, escapeHtml, reducedMotion, toast } from './dom.js?v=A.25';
import { finaleSound, winnerFanfare, revealSound, championFanfare, boing } from './sound.js?v=A.25';
import { render } from './render.js?v=A.25';
import {
  game,
  mySeat,
  nameOf,
  seatColor,
  sortedHand,
  miniCards,
  gameLength,
  limitBust,
  isBuster,
  limitBustText,
  isGameOverShown,
  standingName,
  standingPlaces,
  SEAT_COLORS,
} from './view.js?v=A.25';
import { NO_ROUND_MATCH_END } from '../engine/match.js?v=A.25';

/** How long the final card is shown before the winner banner (shorter with reduced motion). */
export const finaleMs = () => (reducedMotion.matches ? 2800 : 4800);
/** Time before the first reveal, and between reveals. */
const FIRST_REVEAL_MS = 2600;
const REVEAL_GAP_MS = 1600;
/** The show closes by itself after the last reveal (longer when the bust banner shows). */
const SHOW_CLOSES_MS = 9000;
const SHOW_CLOSES_BUST_MS = 11000;
const CHAMPION_CLOSES_MS = 14000;
const CONFETTI_PIECES = 70;

/** How a tie for first was broken, for the champion line. */
export const TIE_BREAK_TEXT = {
  wins: 'tied on points, more rounds won',
  last: 'tied on points and rounds won, fewer points in the last round',
  sd: 'decided by sudden death',
};

/**
 * The show running on this phone: null, a round show {round, order, revealed, open}, or a champion show.
 * @type {{round: number, order: number[], revealed: number, open: boolean, timers: number[], champion?: boolean, id?: string}|null}
 */
let show = null;

/** Is a show running (the panels wait for it)? */
export const showRunning = () => !!show;
/** Is the champion show running? */
export const championShowing = () => !!show && !!show.champion;
/** The final card is on its way (the show hasn't opened yet). */
export const isFinale = () => !!show && !show.open;
/** Is a show open over the board? */
export const showOpen = () => !!show && show.open;

/**
 * Starts the round show when this phone sees the round end. The losers are revealed in ascending points.
 */
export function startRoundShow() {
  stopShow();
  const state = game();
  const order = state.seats
    .map((_, seat) => seat)
    .filter(seat => seat !== state.winner)
    .sort((a, b) => (state.lastRoundPoints[a] || 0) - (state.lastRoundPoints[b] || 0) || a - b);
  /** @type {NonNullable<typeof show>} */
  const current = (show = { round: state.round, revealed: 0, open: false, timers: [], order });
  /** @param {number} delayMs @param {() => void} task */
  const later = (delayMs, task) =>
    current.timers.push(
      setTimeout(() => {
        if (show === current && session.gameState) task();
      }, delayMs)
    );
  finaleSound();
  later(finaleMs(), () => {
    current.open = true;
    render();
    const winner = /** @type {number} */ (game().winner);
    const title = winner === mySeat() ? 'You win' : escapeHtml(nameOf(winner)) + ' wins';
    byId('show').innerHTML =
      `<div class="shwin"><span>🏆</span><h2>${title} round ${game().round}!</h2><p>First one out — 0 points${totalText(winner, true)}</p></div>` +
      '<ol id="reveal" aria-live="polite"></ol><p class="shtip">Tap to skip</p>';
    byId('show').hidden = false;
    byId('show').scrollTop = 0;
    winnerFanfare();
    confetti();
    if (reducedMotion.matches) revealAll();
    else
      current.order.forEach((_, step) => later(FIRST_REVEAL_MS + step * REVEAL_GAP_MS, () => reveal(step)));
  });
}

/**
 * Totals in the round show (A.11): "· 103 total", red at or over a points limit; the winner's line names the
 * limit. A sudden-death round shows none, because it doesn't change totals.
 * @param {number} seat
 * @param {boolean} [isWinnerLine]
 */
function totalText(seat, isWinnerLine) {
  const state = game();
  if (state.suddenDeathRound === state.round) return '';
  // the decided match's own length: the host may already have picked the next match's (A.23)
  const length = isGameOverShown(state) && state.matchOver ? state.matchOver.length : gameLength();
  const total = state.scores[seat] || 0;
  const over = length.type === 'pts' && total >= length.value;
  const limit = isWinnerLine && length.type === 'pts' ? ' · Limit ' + length.value : '';
  return ` · <em class="tot${over ? ' over' : ''}">${total} total</em>${limit}`;
}

/** Reveals one player. After the last: the bust banner (with its boing) and "See scores". @param {number} step */
function reveal(step) {
  if (!show || show.revealed !== step) return;
  show.revealed = step + 1;
  const state = game();
  const seat = show.order[step];
  /** @param {number} other */
  const points = other => state.lastRoundPoints[other] || 0;
  const rank = 2 + show.order.filter(other => points(other) < points(seat)).length;
  const row = document.createElement('li');
  row.style.setProperty('--pc', seatColor(seat));
  const bust = limitBust();
  const bustMark = isBuster(bust, state.seats[seat])
    ? ' <span class="bustm" aria-label="busted the limit">💥</span>'
    : '';
  row.innerHTML =
    `<b>${rank}. ${escapeHtml(nameOf(seat))}${seat === mySeat() ? ' (you)' : ''}${bustMark}</b>` +
    `<strong>+${points(seat)} pts${totalText(seat)}</strong><span class="minis">${miniCards(sortedHand(state.hands[seat]))}</span>`;
  byId('reveal').appendChild(row);
  revealSound(step);
  if (show.revealed >= show.order.length) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shbtn';
    button.dataset.a = 'showx';
    button.textContent = 'See scores';
    /** @type {Element} */ (byId('show').querySelector('.shtip')).replaceWith(button);
    if (bust) {
      const banner = document.createElement('div');
      banner.className = 'bustb';
      banner.setAttribute('role', 'status');
      banner.textContent = limitBustText();
      byId('reveal').after(banner);
      boing();
    }
    const current = show;
    current.timers.push(
      setTimeout(
        () => {
          if (show === current) closeShow();
        },
        bust ? SHOW_CLOSES_BUST_MS : SHOW_CLOSES_MS
      )
    );
    if (document.activeElement === document.body) {
      try {
        button.focus({ preventScroll: true });
      } catch (error) {
        // older browsers: no focus options
      }
    }
  }
  const box = byId('show');
  box.scrollTo({ top: box.scrollHeight, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

/** Tap to skip: reveal everyone at once. */
export function revealAll() {
  if (!show) return;
  show.timers.forEach(clearTimeout);
  while (show && show.revealed < show.order.length) reveal(show.revealed);
}

/** Ends any show at once (no scrolling). */
export function stopShow() {
  if (show) show.timers.forEach(clearTimeout);
  show = null;
  byId('show').hidden = true;
  byId('show').innerHTML = '';
  document.querySelectorAll('.conf').forEach(piece => piece.remove());
}

/** Closes the show and brings the scores into view. */
export function closeShow() {
  stopShow();
  render();
  try {
    byId('mid').scrollIntoView({ block: 'start', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  } catch (error) {
    // older browsers: no scrolling options
  }
}

/** Confetti in the seat colours (not with reduced motion). */
function confetti() {
  if (reducedMotion.matches) return;
  for (let piece = 0; piece < CONFETTI_PIECES; piece++) {
    const element = document.createElement('i');
    element.className = 'conf';
    element.style.cssText = `left:${Math.random() * 100}vw;background:${SEAT_COLORS[piece % 8]}`;
    document.body.appendChild(element);
    const animation = element.animate(
      [
        { transform: 'none', opacity: 1 },
        {
          transform: `translate(${(Math.random() - 0.5) * 220}px,${innerHeight + 60}px) rotate(${(Math.random() - 0.5) * 1800}deg)`,
          opacity: 0.9,
        },
      ],
      {
        duration: 2400 + Math.random() * 2200,
        delay: Math.random() * 1400,
        easing: 'cubic-bezier(.25,.5,.6,1)',
        fill: 'backwards',
      }
    );
    animation.onfinish = () => element.remove();
  }
}

/**
 * The podium: the top three in their usual spots. The medal follows the place, so players who tie share a medal.
 * @param {import('../model/schema.js').MatchOver} over
 */
export function podiumHtml(over) {
  const rows = over.standings;
  const places = standingPlaces(over);
  return `<div class="pod">${[1, 0, 2]
    .filter(position => rows[position])
    .map(
      position =>
        `<div class="p${position + 1}"><span>${['🥇', '🥈', '🥉'][places[position] - 1] || '🏅'}</span><b>${standingName(rows[position])}</b><small>${rows[position].total} pts</small><i></i></div>`
    )
    .join('')}</div>`;
}

/** "Match ended early · after 2 rounds": how a match the host ended early is labelled. @param {number} rounds */
export const endedEarlyText = rounds => `Match ended early · after ${rounds} round${rounds === 1 ? '' : 's'}`;

/** The game-over snapshot this phone has already celebrated ('' = none; undefined until the first state). */
let championSeen = /** @type {string|undefined} */ (undefined);

/**
 * Starts the champion show once per match end, after the round show. A phone that opens the table on a
 * game-over screen doesn't replay it.
 */
export function checkChampion() {
  if (!session.hasState) return;
  const state = game();
  const over = isGameOverShown(state) ? /** @type {*} */ (state.matchOver) : null;
  const id = over ? over.id : '';
  if (championSeen === undefined) {
    championSeen = id;
    return;
  }
  if (!over || id === championSeen || show) return;
  championSeen = id;
  startChampionShow();
}

/** The status line this phone last saw (undefined until the first state, so opening a table shows nothing). */
let statusSeen = /** @type {string|undefined} */ (undefined);

/**
 * A match ended before any round finished: no podium, just a short note on every phone. It comes from the status
 * line the host already writes, so it needs no extra writes and works with older hosts too.
 */
export function checkEmptyMatchEnd() {
  if (!session.hasState) return;
  const status = game().statusLine || '';
  if (statusSeen !== undefined && status !== statusSeen && status === NO_ROUND_MATCH_END) {
    toast('Match ended · no round was finished');
  }
  statusSeen = status;
}

/**
 * The champion show: fanfare, confetti twice, the champion's name (or "Match ended early" and the number of rounds)
 * and the podium; it closes itself after a while.
 */
function startChampionShow() {
  const over = /** @type {import('../model/schema.js').MatchOver} */ (game().matchOver);
  const champion = over.standings[0];
  const early = over.how !== 'won';
  const current = (show = {
    champion: true,
    id: over.id,
    round: game().round,
    revealed: 0,
    order: [],
    open: true,
    timers: [],
  });
  const who = champion.playerId === session.playerId ? 'You are' : escapeHtml(champion.name) + ' is';
  const tieBreak = TIE_BREAK_TEXT[/** @type {'wins'} */ (over.tieBreak)];
  const banner = early
    ? `<div class="shwin"><span>🏁</span><h2>Final standings</h2><p>${endedEarlyText(over.finishedRounds)}</p></div>`
    : `<div class="shwin"><span>🏆</span><h2>${who} the champion!</h2><p>${champion.total} points after ${over.finishedRounds} round${over.finishedRounds === 1 ? '' : 's'}${tieBreak ? ' · ' + tieBreak : ''}</p></div>`;
  byId('show').innerHTML =
    banner +
    `${podiumHtml(over)}<button type="button" class="shbtn" data-a="showx">See final standings</button>`;
  byId('show').hidden = false;
  byId('show').scrollTop = 0;
  championFanfare();
  confetti();
  current.timers.push(
    setTimeout(() => {
      if (show === current) confetti();
    }, 1700)
  );
  current.timers.push(
    setTimeout(() => {
      if (show === current) closeShow();
    }, CHAMPION_CLOSES_MS)
  );
}

/**
 * Keeps the shows in step with the state: starts the round show when the round ends on this phone, and stops a
 * show that no longer fits (a new round, a stopped round, a new game).
 * @param {string} previousPhase
 * @returns {boolean} Whether a round show just started.
 */
export function syncShowWithState(previousPhase) {
  const state = game();
  if (state.phase === 'over' && previousPhase === 'play') {
    startRoundShow();
    return true;
  }
  if (show && !show.champion && (state.phase !== 'over' || show.round !== state.round)) stopShow();
  else if (
    show &&
    show.champion &&
    (!isGameOverShown(state) || /** @type {*} */ (state.matchOver).id !== show.id)
  )
    stopShow();
  return false;
}
