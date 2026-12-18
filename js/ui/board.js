// @ts-check
/**
 * board.js — the felt and what's around it: the four suit piles, the player chips (turn ring, played card, PASS,
 * badges), your hand, the turn bar with its countdown, and the effects of a move (fly-in, PASS stamp, sounds).
 *
 * Moves settle before the next turn starts (A.3): when a new move arrives, flashMove() starts its effects and live()
 * stays false until they're done; everything about the next turn (glow, chime, unlocked cards, countdown) waits.
 *
 * Depends on: session.js, ui/view.js, ui/dom.js, ui/sound.js, ui/show.js, ui/social.js (reaction badges),
 * engine/round.js (SETTLE_MS). Never put here: Firebase code or game rules.
 */

import { session, now } from '../session.js?v=A.25';
import { SETTLE_MS } from '../engine/round.js?v=A.25';
import { byId, escapeHtml, reducedMotion, vibrate, toast } from './dom.js?v=A.25';
import {
  yourTurnChime,
  myPlaySound,
  myPassSound,
  otherPlaySound,
  otherPassSound,
  timerTick,
  ding,
} from './sound.js?v=A.25';
import { isFinale, finaleMs } from './show.js?v=A.25';
import { reactionBadges } from './social.js?v=A.25';
import { render } from './render.js?v=A.25';
import { gameView } from './game-views.js?v=A.25';
import {
  game,
  mySeat,
  nameOf,
  movesOf,
  isPresent,
  isReconnecting,
  absenceWord,
  hintsOn,
  seatColor,
  moveKey,
  cardHtml,
  cardLabel,
  cardText,
  sortedHand,
  isMatchOn,
  takeSeatButton,
  SUITS,
  SUIT_SYMBOL,
  RANK_LABEL,
  CARD_PATTERN,
  parseCard,
  isRedSuit,
} from './view.js?v=A.25';

/** The countdown (number and shrinking ring) shows only in the last 15 s of a turn (A.2). */
const COUNTDOWN_MS = 15000;
/** The PASS mark stays on a player's chip this long. */
const CHIP_STAMP_MS = 2600;

/**
 * The move being shown right now: who, what, why the host moved for them, and until when.
 * @type {{seat: number, card: string, autoReason: string, at: number, className: 'ps'|'ok', text: string, until: number}|null}
 */
let flash = null;
/** The last pass, so the stamp on the player's chip survives redraws. @type {{seat: number, at: number}|null} */
let chipStamp = null;
let lastFlashKey = '';

/** @returns {boolean} False while the last move is still settling on this screen. */
export const live = () => !flash || Date.now() >= flash.until;

/** When the last move's effects end (0 = no move yet); notices wait for it. */
export const flashEndsAt = () => (flash ? flash.until : 0);

/** The move being shown, while it is. */
export const currentFlash = () => (flash && Date.now() < flash.until ? flash : null);

/**
 * A new move arrived: start its effects on this phone (the chip turns green or amber, the turn bar says what
 * happened, the right sound plays) and hold the next turn until they're done. Nothing plays for the first state a
 * phone sees, which is old news.
 */
export function flashMove() {
  const state = game();
  const last = (state.history || []).slice(-1)[0];
  const key = moveKey();
  if (key === lastFlashKey) return;
  const previous = lastFlashKey;
  lastFlashKey = key;
  if (!previous || !session.hasState) return;
  if (!last || state.phase === 'lobby') {
    flash = null;
    return;
  }
  const autoReason =
    state.lastMove && state.lastMove.seat === last.seat ? state.lastMove.autoReason || '' : '';
  const isMe = last.seat === mySeat();
  const isPass = last.card === 'pass';
  if (!isPass && !CARD_PATTERN.test(String(last.card))) return;
  const who = isMe ? 'You' : nameOf(last.seat);
  const why = autoReason === 'time' ? ' — time’s up' : autoReason === 'away' ? ' (AI stood in)' : '';
  const settleMs = state.phase === 'over' ? finaleMs() : isPass ? SETTLE_MS.pass : SETTLE_MS.play;
  flash = {
    seat: last.seat,
    card: String(last.card),
    autoReason,
    at: Date.now(),
    className: isPass ? 'ps' : 'ok',
    text: who + (isPass ? ' passed' : ' played ' + cardText(String(last.card))) + why,
    until: Date.now() + settleMs,
  };
  const shown = flash;
  setTimeout(
    () => {
      if (session.gameState && flash === shown) render();
    },
    shown.until - Date.now() + 30
  );
  if (isPass) chipStamp = { seat: last.seat, at: Date.now() };
  if (isMe) (isPass ? myPassSound : myPlaySound)();
  else (isPass ? otherPassSound : otherPlaySound)();
}

// ---------------------------------------------------------------------------------------------------------------
// Piles
// ---------------------------------------------------------------------------------------------------------------

let pilesKey = '';
let animatedMoveKey = /** @type {string|null} */ (null);

/**
 * Draws the middle of the table: the game's own view (Badam 7: the four suit piles). It redraws only when the board
 * changed.
 */
export function drawPiles() {
  const state = game();
  const key = JSON.stringify([state.piles, state.lastMove, state.round]);
  if (key === pilesKey) return;
  pilesKey = key;
  byId('board').innerHTML = gameView().centerHtml(state);
}

/** Starts the fly-in of a new move (not for the first state a phone sees, and not with reduced motion). */
export function animateNewMove() {
  const key = moveKey();
  if (key === animatedMoveKey) return;
  const previous = animatedMoveKey;
  animatedMoveKey = key;
  const state = game();
  const last = (state.history || []).slice(-1)[0];
  if (previous !== null && session.hasState && last && state.phase !== 'lobby' && !reducedMotion.matches) {
    const me = mySeat();
    requestAnimationFrame(() => flyCard(last.seat, String(last.card), me));
  }
}

/**
 * The card flies from the player's chip (or my hand) to its pile; a pass shakes the chip. The final card of a
 * round flies slowly through the middle of the board (A.3).
 * @param {number} seat
 * @param {string} card
 * @param {number} me
 */
function flyCard(seat, card, me) {
  const chip = /** @type {HTMLElement|null} */ (document.querySelector(`.chip[data-p="${seat}"]`));
  if (card === 'pass') {
    if (chip)
      chip.animate(
        [
          { transform: 'none' },
          { transform: 'translateX(-6px)' },
          { transform: 'translateX(6px)' },
          { transform: 'none' },
        ],
        { duration: 380, iterations: 2 }
      );
    return;
  }
  const element = /** @type {HTMLElement|null} */ (document.querySelector(`#board [data-c="${card}"]`));
  const source = seat === me ? byId('hand') : chip;
  if (!element || !source) return;
  const finale = game().phase === 'over';
  const from = source.getBoundingClientRect();
  const to = element.getBoundingClientRect();
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const spin = (seat % 2 ? 1 : -1) * (160 + Math.random() * 120);
  element.style.zIndex = '50';
  const felt = /** @type {HTMLElement} */ (document.querySelector('.felt')).getBoundingClientRect();
  const mx = felt.left + felt.width / 2 - (to.left + to.width / 2);
  const my = felt.top + felt.height / 2 - (to.top + to.height / 2);
  const frames = finale
    ? [
        { transform: `translate(${dx}px,${dy}px) rotate(${spin / 8}deg) scale(.6)`, opacity: 0.6 },
        { transform: `translate(${mx}px,${my}px) scale(1.9)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${mx}px,${my}px) scale(1.9)`, offset: 0.72 },
        { transform: 'none', opacity: 1 },
      ]
    : [
        { transform: `translate(${dx}px,${dy}px) rotate(${spin}deg) scale(.55)`, opacity: 0.4 },
        {
          transform: `translate(${dx * 0.25}px,${dy * 0.25 - 30}px) rotate(${spin * 0.15}deg) scale(1.15)`,
          opacity: 1,
          offset: 0.7,
        },
        { transform: 'none', opacity: 1 },
      ];
  const animation = element.animate(frames, {
    duration: finale ? 2400 : 750,
    easing: finale ? 'ease-in-out' : 'cubic-bezier(.2,.75,.25,1)',
  });
  animation.onfinish = () => {
    if (!finale) element.style.zIndex = String(parseCard(card).rank + 1);
  };
  if (chip)
    chip.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], {
      duration: 300,
    });
}

// ---------------------------------------------------------------------------------------------------------------
// Player chips (A.1)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Seats around the felt: I'm always at the bottom right, then clockwise (bottom row leftwards, top row
 * rightwards). The bottom row holds half the players, rounded down.
 */
function seatRing() {
  const state = game();
  const players = state.seats.length;
  const me = Math.max(0, mySeat());
  const order = state.seats.map((_, step) => (me + step) % players);
  const bottomCount = Math.floor(players / 2);
  return { bottom: order.slice(0, bottomCount).reverse(), top: order.slice(bottomCount) };
}

/**
 * The Sure / Not-sure badge on a chip at 1–2 cards (or "2 left!" before the call arrives).
 * @param {number} seat
 */
function callBadge(seat) {
  const state = game();
  if (state.phase !== 'play') return '';
  const cardsLeft = (state.hands[seat] || []).length;
  if (cardsLeft < 1 || cardsLeft > 2) return '';
  const call = (state.calls || {})[seat];
  if (call && call.cardsLeft === cardsLeft)
    return `<span class="${call.call}">${call.call === 'sure' ? 'Sure' : 'Not sure'}</span>`;
  return `<span class="two">${cardsLeft} left!</span>`;
}

/** One chip: name, cards left, AI tag or "away", the last card, badges. @param {number} seat */
function chipHtml(seat) {
  const state = game();
  const player = state.seats[seat];
  const time = Date.now();
  const playing = state.phase === 'play';
  const shown = flash && flash.seat === seat && time < flash.until ? flash : null;
  const onTurn = playing && state.turn === seat && live();
  const cardsLeft = (state.hands[seat] || []).length;
  const present = isPresent(player);
  const lastCard = (state.lastCardBySeat || {})[seat];
  const isMe = seat === mySeat();
  const shortName = player.name.replace(/ \(AI\)$/, '');
  const lastPlayed = !lastCard
    ? ''
    : lastCard === 'pass'
      ? 'pass'
      : CARD_PATTERN.test(lastCard)
        ? cardLabel(lastCard)
        : '';
  const badge = callBadge(seat);
  const stamped = playing && chipStamp && chipStamp.seat === seat && time - chipStamp.at < CHIP_STAMP_MS;
  const reaction =
    reactionBadges[seat] && time < reactionBadges[seat].until
      ? `<span class="rxb">${reactionBadges[seat].emoji}</span>`
      : '';
  const played =
    shown && shown.className === 'ok'
      ? `<span class="played ${isRedSuit(parseCard(shown.card).suit) ? 'rd' : ''}">${shown.autoReason === 'time' ? '⏱ ' : ''}${cardText(shown.card)}</span>`
      : '';
  const state3 = shown ? shown.className : onTurn ? 'on' : '';
  const tag = player.isAI
    ? '<em class="tag">AI</em>'
    : present
      ? ''
      : `<small>${absenceWord(player)}</small>`;
  return (
    `<div class="chip ${state3} ${present ? '' : 'away'}" data-p="${seat}" style="--pc:${seatColor(seat)}" title="${escapeHtml(player.name)}">` +
    `<span class="chin"><b>${isMe ? 'You' : escapeHtml(shortName)}</b><span><i class="cnt" title="cards left">${cardsLeft}</i>${tag}${lastPlayed}</span></span>` +
    `${reaction}${badge ? `<span class="bdg">${badge}</span>` : ''}${played}${stamped ? '<span class="pstamp"><b>PASS</b></span>' : ''}</div>`
  );
}

let chipsKey = '';

/** Redraws the chips only when they change, and resumes running animations where they were. */
export function drawChips() {
  const state = session.gameState;
  if (!state || state.phase === 'lobby' || !(state.hands || []).length) {
    if (chipsKey) {
      chipsKey = '';
      byId('chT').innerHTML = byId('chB').innerHTML = '';
    }
    return;
  }
  const ring = seatRing();
  const rows = [ring.top.map(chipHtml).join(''), ring.bottom.map(chipHtml).join('')];
  const key = rows.join('|');
  if (key === chipsKey) return;
  chipsKey = key;
  byId('chT').innerHTML = rows[0];
  byId('chB').innerHTML = rows[1];
  document.querySelectorAll('.chip .played').forEach(element => {
    /** @type {HTMLElement} */ (element).style.animationDelay =
      -(Date.now() - /** @type {*} */ (flash).at) + 'ms';
  });
  document.querySelectorAll('.chip .pstamp').forEach(element => {
    /** @type {HTMLElement} */ (element).style.animationDelay =
      -(Date.now() - /** @type {*} */ (chipStamp).at) + 'ms';
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Fitting the round on the screen (A.25)
// ---------------------------------------------------------------------------------------------------------------

/** The pile never gets narrower than this; below it the page scrolls instead. */
const PILE_MIN_PX = 150;
/** Steps of the search for the widest pile that fits. */
const FIT_STEPS = 10;
/** Room kept between the hand and the emoji line. */
const FIT_GAP_PX = 4;
/** The rows of my hand that always fit with the table; more scroll. */
const HAND_ROWS_SHOWN = 2;

/**
 * How far my hand reaches below its first rows.
 * @param {number} rows  The rows that must show.
 * @returns {number} px below the bottom of those rows (0 when the hand has no more).
 */
function handRowsBeyond(rows) {
  // layout positions, not drawn ones: playable cards bob up and would look like a row of their own
  const cards = /** @type {HTMLElement[]} */ ([...byId('hand').querySelectorAll('.cd')]);
  const tops = [...new Set(cards.map(card => card.offsetTop))].sort((a, b) => a - b);
  if (tops.length <= rows) return 0;
  const bottomOf = /** @param {HTMLElement[]} list */ list =>
    Math.max(...list.map(card => card.offsetTop + card.offsetHeight));
  return Math.max(0, bottomOf(cards) - bottomOf(cards.filter(card => card.offsetTop <= tops[rows - 1])));
}

/** What the last fit was for, and the pile width it chose ('' = no limit). */
let fitKey = '';
let fittedWidth = '';

/**
 * In a round, the pile narrows (only as far as needed) so the felt, the turn bar, the hand and the emoji line fit on
 * the screen together under the header. The chat bubbles' bands (A.25) took 80 px that short phones didn't have;
 * the strips were already at their smallest there, so only the pile's width can give. Typing mode fits the table its
 * own way (ui/chat.js).
 * @param {boolean} [force]  Fit again even if nothing seems to have changed (after typing mode).
 */
export function fitBoard(force) {
  const board = byId('board');
  if (document.body.classList.contains('typing')) return;
  const chipsShown = !!byId('chT').firstChild;
  const me = byId('me');
  const emo = byId('emo');
  const key = [
    innerWidth,
    innerHeight,
    chipsShown,
    me.offsetHeight,
    emo.hidden,
    byId('go').hidden,
    document.body.className,
  ].join('|');
  if (key === fitKey && !force) {
    board.style.maxWidth = fittedWidth;
    return;
  }
  fitKey = key;
  board.style.maxWidth = '';
  fittedWidth = '';
  if (!chipsShown) return;
  const felt = /** @type {HTMLElement} */ (document.querySelector('.felt'));
  const header = /** @type {HTMLElement} */ (document.querySelector('header'));
  // the emoji line, or the bar above it when something waits there (#go)
  const go = byId('go');
  const bars = [emo, go].filter(element => !element.hidden && element.offsetHeight);
  const bottom = Math.min(innerHeight, ...bars.map(element => element.getBoundingClientRect().top));
  const room = bottom - header.offsetHeight - FIT_GAP_PX;
  const lowest = me.offsetHeight ? me : byId('status');
  // two rows of cards must show (Nikhil, 2026-12-18); a third, at the start of a round with few players, may scroll
  const extraRows = me.offsetHeight ? handRowsBeyond(HAND_ROWS_SHOWN) : 0;
  const needed = () => lowest.getBoundingClientRect().bottom - extraRows - felt.getBoundingClientRect().top;
  if (needed() <= room) return;
  let low = PILE_MIN_PX;
  let high = board.offsetWidth;
  for (let step = 0; step < FIT_STEPS; step++) {
    const middle = (low + high) / 2;
    board.style.maxWidth = middle + 'px';
    if (needed() > room) high = middle;
    else low = middle;
  }
  fittedWidth = Math.floor(low) + 'px';
  board.style.maxWidth = fittedWidth;
}

// ---------------------------------------------------------------------------------------------------------------
// Turn bar and countdown
// ---------------------------------------------------------------------------------------------------------------

/** @returns {number|null} ms left on the turn timer; null without a countdown, or before its last 15 s. */
function turnTimeLeft() {
  const state = session.gameState;
  const player = state && state.phase === 'play' && state.seats[state.turn];
  const timerSeconds = state && state.settings && state.settings.turnTimerSeconds;
  if (!player || player.isAI || !isPresent(player) || !timerSeconds) return null;
  const left = Math.max(0, /** @type {*} */ (state).turnStartsAt + timerSeconds * 1000 - now());
  return left > COUNTDOWN_MS ? null : left;
}

/** The turn label: whose turn, "Your turn" with the countdown and hint, the move settling, or the final card. */
export function turnLine() {
  const state = game();
  const player = state.seats[state.turn];
  if (isFinale()) {
    const last = (state.history || []).slice(-1)[0];
    if (!last || !CARD_PATTERN.test(String(last.card))) return '';
    const who = last.seat === mySeat() ? 'You go' : escapeHtml(nameOf(last.seat)) + ' goes';
    return `<b class="fin">🏁 Final card! ${who} out with <span class="${isRedSuit(parseCard(String(last.card)).suit) ? 'rd' : ''}">${cardText(String(last.card))}</span></b>`;
  }
  if (!player) return '';
  if (!live()) return escapeHtml(/** @type {*} */ (flash).text);
  if (state.turn === mySeat()) {
    const hint = hintsOn()
      ? `<small>${movesOf(state.turn).length ? 'Tap a glowing card' : 'No card fits — press Pass'}</small>`
      : '';
    return `<b>Your turn</b> <span id="cd" aria-hidden="true"></span>${hint}`;
  }
  return (
    escapeHtml(player.name) +
    (isPresent(player) ? '’s turn' : isReconnecting(player) ? ' is reconnecting…' : ' is away — AI will play')
  );
}

/** The turn bar: the label, and Pass for seated players (it glows when no card fits and hints are on). */
export function drawTurnBar() {
  const state = game();
  const me = mySeat();
  const seated = state.phase === 'play' && me >= 0;
  const myTurn = seated && state.turn === me && live();
  if (state.phase !== 'play' && !isFinale()) {
    byId('bar').innerHTML = '';
    return;
  }
  const mustPass = myTurn && !session.pendingTap && hintsOn() && !movesOf(me).length;
  const pass = seated
    ? `<button type="button" id="passb" data-a="pass" class="${mustPass ? 'need' : ''}" ${myTurn && !session.pendingTap ? '' : 'disabled'}>Pass</button>`
    : '';
  byId('bar').innerHTML = `<span class="tl">${turnLine()}</span>` + pass;
}

let lastTickSecond = /** @type {number|null} */ (-1);

/**
 * Runs every 100 ms: redraws chips, the turn label and the countdown (number and shrinking ring), and ticks during
 * the last 5 s of my own turn.
 */
export function tickUI() {
  /** @param {string} text */
  const say = text => {
    if (byId('turnt').textContent !== text) byId('turnt').textContent = text;
  };
  drawChips();
  const state = session.gameState;
  if (!state || state.phase !== 'play' || !state.seats[state.turn]) {
    say(state && state.phase === 'over' && flash && Date.now() < flash.until ? flash.text : '');
    return;
  }
  const myTurn = state.turn === mySeat() && live();
  const left = turnTimeLeft();
  const seconds = left === null ? null : Math.ceil(left / 1000);
  const player = state.seats[state.turn];
  say(
    flash && Date.now() < flash.until
      ? flash.text
      : myTurn
        ? 'Your turn'
        : player.name + (isPresent(player) ? '’s turn' : ' is ' + absenceWord(player))
  );
  const chip = /** @type {HTMLElement|null} */ (document.querySelector('.chip.on'));
  if (chip)
    chip.style.setProperty(
      '--p',
      String(
        left === null
          ? 1
          : (reducedMotion.matches ? /** @type {number} */ (seconds) * 1000 : left) / COUNTDOWN_MS
      )
    );
  const countdown = byId('cd');
  if (countdown) {
    const text = seconds === null ? '' : seconds + 's';
    if (countdown.textContent !== text) countdown.textContent = text;
    countdown.className = seconds !== null && seconds <= 5 ? 'low' : '';
  }
  if (
    myTurn &&
    seconds !== null &&
    !session.pendingTap &&
    seconds >= 1 &&
    seconds <= 5 &&
    seconds !== lastTickSecond
  )
    timerTick();
  lastTickSecond = seconds;
}

// ---------------------------------------------------------------------------------------------------------------
// Your hand, the PASS stamp, your turn
// ---------------------------------------------------------------------------------------------------------------

/** My hand, grouped by suit. On my turn the cards can be tapped (and glow when playable, with hints on). */
export function drawHand() {
  const state = game();
  const hand = byId('hand');
  const me = mySeat();
  hand.className = 'hand';
  const myTurnNow = state.phase === 'play' && me >= 0 && state.turn === me && live();
  byId('me').classList.toggle('mine', myTurnNow);
  /** @type {HTMLElement} */ (document.querySelector('.felt')).classList.toggle('mine', myTurnNow);
  if ((state.phase === 'play' || isFinale()) && me >= 0) {
    const cards = sortedHand(state.hands[me]);
    const myTurn = state.phase === 'play' && state.turn === me && live();
    const hints = hintsOn();
    hand.classList.add('mine');
    if (myTurn) hand.classList.add('turn');
    if (hints) hand.classList.add('hint');
    let previousSuit = '';
    hand.innerHTML = cards
      .map(card => {
        const suit = parseCard(card).suit;
        const gap = previousSuit && previousSuit !== suit ? '<span class="gap"></span>' : '';
        previousSuit = suit;
        const className =
          card === session.pendingTap
            ? 'pend'
            : hints && myTurn && !session.pendingTap && movesOf(me).includes(card)
              ? 'ok'
              : '';
        const html = cardHtml(card, className);
        return (
          gap +
          (myTurn && !session.pendingTap
            ? html.replace('<span', '<span role="button" tabindex="0" data-a="play"')
            : html)
        );
      })
      .join('');
  } else if (state.phase === 'play') {
    hand.innerHTML =
      '<p class="note">You’re watching this round.</p><div class="btns">' + takeSeatButton() + '</div>';
  } else {
    hand.innerHTML = '';
  }
}

let stampedMoveKey = '';

/** The big PASS stamp across the board for my pass, a small one for others' (A.2). */
export function showPassStamp() {
  const state = game();
  const key = moveKey();
  if (key === stampedMoveKey) return;
  const previous = stampedMoveKey;
  stampedMoveKey = key;
  const last = (state.history || []).slice(-1)[0];
  if (!previous || !session.hasState || !last || last.card !== 'pass' || state.phase !== 'play') return;
  const isMe = last.seat === mySeat();
  const stamp = /** @type {HTMLElement & {timer?: number}} */ (byId('passed'));
  stamp.className = isMe ? '' : 'small';
  const auto = state.lastMove && state.lastMove.seat === last.seat && state.lastMove.autoReason;
  let line;
  if (isMe)
    line =
      auto === 'time'
        ? 'Time’s up — no card fits'
        : auto
          ? 'Your turn was passed — no card fits'
          : 'You passed';
  else line = escapeHtml(nameOf(last.seat)) + (auto === 'time' ? ' ran out of time' : ' had no card');
  stamp.innerHTML = `<div class="stamp"><b>PASS</b><small>${line}</small></div>`;
  clearTimeout(stamp.timer);
  stamp.timer = setTimeout(() => stamp.classList.remove('show'), isMe ? 3400 : 1800);
  void stamp.offsetWidth; // restart the animation
  stamp.classList.add('show');
  if (isMe) vibrate([80, 60, 120]);
}

let yourTurnKey = '';

/** "It's your turn": the chime (with vibration) once per turn, and the hand scrolls into view. */
export function announceYourTurn() {
  const state = game();
  const key = state.phase === 'play' && mySeat() >= 0 && state.turn === mySeat() && live() ? moveKey() : '';
  if (key && key !== yourTurnKey && session.hasState) {
    yourTurnChime();
    setTimeout(() => {
      try {
        byId('me').scrollIntoView({ block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      } catch (error) {
        // older browsers: no scrolling options
      }
    }, 900);
  }
  yourTurnKey = key;
}

let previousCardsLeft = /** @type {number[]|null} */ (null);
let previousRound = -1;

/**
 * "Only 2 cards left" — only under a host on a page before A.5, which doesn't make the Sure / Not-sure calls.
 */
export function oldHostTwoCardsBell() {
  const state = game();
  if (state.phase !== 'play' || Array.isArray(state.announcements)) {
    previousCardsLeft = null;
    return;
  }
  const cardsLeft = state.seats.map((_, seat) => (state.hands[seat] || []).length);
  if (previousCardsLeft && previousRound === state.round) {
    const before = previousCardsLeft;
    const seat = cardsLeft.findIndex((left, index) => left === 2 && before[index] > 2);
    if (seat >= 0) {
      ding();
      toast('🔔 ' + nameOf(seat) + ' has only 2 cards left!');
    }
  }
  previousCardsLeft = cardsLeft;
  previousRound = state.round;
}
