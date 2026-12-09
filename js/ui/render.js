// @ts-check
/**
 * render.js — draws the whole screen from the game state: board, chips, hand, turn bar, the lines under the board,
 * and the panel in the middle (setup, lobby, round scores, final standings), plus the overlays (shows, prompts,
 * ⚙ panel, update banner). Called after every state change; each part redraws only when its content changed.
 *
 * Depends on: session.js, storage.js, ui/* modules. Never put here: Firebase code or game rules.
 */

import { session } from '../session.js?v=A.17';
import { storage } from '../storage.js?v=A.17';
import { byId, escapeHtml, reducedMotion } from './dom.js?v=A.17';
import {
  drawPiles,
  animateNewMove,
  flashMove,
  drawTurnBar,
  tickUI,
  drawHand,
  showPassStamp,
  announceYourTurn,
  oldHostTwoCardsBell,
} from './board.js?v=A.17';
import {
  syncShowWithState,
  showRunning,
  isFinale,
  checkChampion,
  podiumHtml,
  TIE_BREAK_TEXT,
  stopShow,
} from './show.js?v=A.17';
import {
  checkReactions,
  checkAnnouncements,
  checkChat,
  drawChatLog,
  drawHostPrompt,
  drawUpdateBanner,
} from './social.js?v=A.17';
import { drawSettingsPanel, setupPanel } from './settings-panel.js?v=A.17';
import { roundEndFeedback, matchEndFeedback } from './feedback.js?v=A.17';
import {
  game,
  mySeat,
  nameOf,
  isPresent,
  seatColor,
  aiTag,
  standingName,
  sortedHand,
  miniCards,
  progressText,
  limitBust,
  isBuster,
  limitBustText,
  hostLine,
  summaryLine,
  endMatchButton,
  takeSeatButton,
  iAmCreator,
  isGameOverShown,
  tableSettings,
  AI_LEVELS,
  AI_LEVEL_NAMES,
  MAX_SEATS,
  CARD_PATTERN,
  cardText,
  isRedSuit,
  parseCard,
} from './view.js?v=A.17';

/** Hooks the page sets up (main.js): the host's update check when a round ends. */
export const renderHooks = { onRoundEnd: () => {} };

let lastPhase = '';
let lastScrolledRound = 0;
let middleHtml = '';

/** Draws everything. */
export function render() {
  const state = session.gameState;
  if (!state) return;
  if (session.hasState) {
    if (syncShowWithState(lastPhase) && session.isHost) renderHooks.onRoundEnd();
    lastPhase = state.phase;
  }
  const me = mySeat();
  drawPiles();
  animateNewMove();
  drawPlayerTiles(me);
  drawPointsLine(me);
  drawStatusLine();
  flashMove();
  drawTurnBar();
  tickUI();
  drawRecentLine();
  oldHostTwoCardsBell();
  showPassStamp();
  checkAnnouncements();
  checkChat();
  document.body.classList.toggle('playing', state.phase === 'play' || isFinale());
  document.body.classList.toggle('watch', me < 0); // someone watching can still type a name and ask for a seat
  /** @type {HTMLElement} */ (document.querySelector('.felt')).classList.toggle('final', isFinale());
  scrollToBoardOnDeal();
  announceYourTurn();
  drawHand();
  byId('board').style.setProperty(
    '--x',
    (state.phase === 'play' || isFinale()) && byId('hand').offsetHeight < 90 ? '56px' : '0px'
  );
  drawMiddle(me);
  byId('invite').hidden =
    !session.tableCode ||
    !!(session.isHost && state.settingUp && state.phase === 'lobby' && !state.round && iAmCreator());
  drawChatLog();
  checkReactions();
  checkChampion();
  drawHostPrompt();
  drawSettingsPanel();
  drawUpdateBanner();
}

/** Player tiles, in the lobby only (during a round the chips and the points line replace them). @param {number} me */
function drawPlayerTiles(me) {
  const state = game();
  byId('players').innerHTML =
    state.phase !== 'lobby'
      ? ''
      : state.seats
          .map((seat, index) => {
            const points = state.round > 0 ? `<small>${state.scores[index] || 0} pts</small>` : '';
            return `<div class="pl" data-p="${index}" style="border-left:5px solid ${seatColor(index)}"><span class="dot ${isPresent(seat) ? 'up' : ''}"></span><b>${escapeHtml(seat.name)}${index === me ? ' (you)' : ''}</b>${aiTag(seat)}${points}</div>`;
          })
          .join('');
}

/** During a round: the match progress and "Points: You 12 · Kaka 30", lowest first. @param {number} me */
function drawPointsLine(me) {
  const state = game();
  const progress = state.phase === 'play' ? progressText() : '';
  let html = progress ? `<span class="prog">${progress}</span><br>` : '';
  if (state.phase === 'play' && state.round > 0) {
    const order = state.seats
      .map((_, seat) => seat)
      .sort((a, b) => (state.scores[a] || 0) - (state.scores[b] || 0) || a - b);
    html +=
      'Points: ' +
      order
        .map(seat => `${seat === me ? 'You' : escapeHtml(nameOf(seat))} <b>${state.scores[seat] || 0}</b>`)
        .join(' · ');
  }
  byId('pts').innerHTML = html;
}

/** The line above the board: waiting for players, ready to deal, who won the round or the match. */
function drawStatusLine() {
  const state = game();
  const players = state.seats.length;
  let status = '';
  if (state.phase === 'lobby')
    status =
      players < 3 ? 'Waiting for players — need at least 3' : players + ' at the table — ready to deal';
  if (isGameOverShown(state)) {
    const over = /** @type {*} */ (state.matchOver);
    status =
      over.how === 'won'
        ? '🏆 ' + escapeHtml(over.standings[0].name) + ' wins the match!'
        : 'Match ended early';
  } else if (state.phase === 'over') {
    status = escapeHtml(nameOf(/** @type {number} */ (state.winner))) + ' wins round ' + state.round + '!';
  }
  if (showRunning()) status = '';
  byId('status').innerHTML = status;
  byId('status').hidden = !status;
}

/** "Recent: Kaka 10♥ · Aaji passed …", newest first. */
function drawRecentLine() {
  const state = game();
  const history = state.history || [];
  byId('log').innerHTML =
    state.phase === 'play' && history.length
      ? 'Recent: ' +
        history
          .slice()
          .reverse()
          .map(move => {
            const card = String(move.card);
            const what =
              card === 'pass'
                ? '<em>passed</em>'
                : CARD_PATTERN.test(card)
                  ? `<b class="${isRedSuit(parseCard(card).suit) ? 'rd' : ''}">${cardText(card)}</b>`
                  : '';
            return escapeHtml(nameOf(move.seat)) + ' ' + what;
          })
          .join(' · ')
      : '';
}

/** After a deal the board scrolls into view, once the fonts have loaded (late fonts change the header height). */
function scrollToBoardOnDeal() {
  const state = game();
  const round = state.phase === 'play' ? state.round : 0;
  if (round && round !== lastScrolledRound && session.hasState) {
    const scroll = () =>
      setTimeout(() => {
        try {
          /** @type {HTMLElement} */ (document.querySelector('.felt')).scrollIntoView({
            block: 'start',
            behavior: reducedMotion.matches ? 'auto' : 'smooth',
          });
        } catch (error) {
          // older browsers: no scrolling options
        }
      }, 100);
    Promise.race([
      document.fonts ? document.fonts.ready : 0,
      new Promise(resolve => setTimeout(resolve, 1500)),
    ]).then(scroll, scroll);
  }
  lastScrolledRound = round;
}

// ---------------------------------------------------------------------------------------------------------------
// The panel in the middle
// ---------------------------------------------------------------------------------------------------------------

/** "Start my own table" and "Leave table", under every panel. @param {number} me */
const tableButtons = me =>
  `<button class="alt" data-a="newtable">Start my own table</button>${me >= 0 ? '<button class="x" data-a="leave">Leave table</button>' : ''}`;

/** The lobby: seats, AI players and the host's buttons. @param {number} me */
function lobbyPanel(me) {
  const state = game();
  const players = state.seats.length;
  const progress = progressText();
  const seats =
    state.seats
      .map(
        (seat, index) =>
          `<li><b>${escapeHtml(seat.name)}${index === me ? ' (you)' : ''}</b>${aiTag(seat)}${session.isHost ? `<button class="x" data-a="rm" data-i="${index}" aria-label="Remove ${escapeHtml(seat.name)}">Remove</button>` : ''}</li>`
      )
      .join('') || '<li class="note">Nobody seated yet.</li>';
  const suddenDeath = state.suddenDeathSeats && state.suddenDeathSeats.length;
  const hostButtons = session.isHost
    ? `<button data-a="deal" ${players < 3 ? 'disabled' : ''}>${suddenDeath ? 'Deal sudden-death round' : 'Deal cards'}</button>${state.round > 0 ? '<button class="alt" data-a="reset">New game (clear scores)</button>' : ''}${endMatchButton()}`
    : '';
  const hostName = escapeHtml(state.hostName) || 'the host';
  const note = session.isHost
    ? 'You’re hosting. If you step away, another player takes over automatically. 3–8 players.'
    : (state.settingUp
        ? (escapeHtml(state.hostName) || 'The host') + ' is setting up the table…'
        : 'Waiting for ' + hostName + ' to deal.') + ' Type your name at the top first.';
  return (
    `<div class="panel"><h2>The table</h2>${hostLine()}${summaryLine()}${progress ? `<p class="prog">${progress}</p>` : ''}<ol class="seats">${seats}</ol>\n  ` +
    `${session.isHost && players < MAX_SEATS ? addAiRow() : ''}<div class="btns">${takeSeatButton()}${hostButtons}${tableButtons(me)}</div>\n  ` +
    `<p class="note">${note}</p></div>`
  );
}

/** Add AI player, with the level picked next to it (radio buttons: one level is always on, A.12). */
function addAiRow() {
  const level = tableSettings().aiLevel;
  const levels = AI_LEVELS.map(
    option =>
      `<button type="button" role="radio" data-a="ailvl" data-l="${option}" aria-checked="${option === level}">${AI_LEVEL_NAMES[option]}</button>`
  ).join('');
  return `<div class="addai"><button class="alt" data-a="bot">Add AI player</button><span class="lvls" role="radiogroup" aria-label="Level for the AI players you add">${levels}</span><small>Easy plays at random, Normal like a casual player, Hard blocks and plans ahead.</small></div>`;
}

/** The round's scores: totals with this round's change, cards left in hand, and the host's next steps. @param {number} me */
function roundScoresPanel(me) {
  const state = game();
  const order = state.seats
    .map((_, seat) => seat)
    .sort((a, b) => (state.scores[a] || 0) - (state.scores[b] || 0));
  const isSuddenDeathRound = state.suddenDeathRound === state.round;
  const suddenDeathNext = state.suddenDeathSeats && state.suddenDeathSeats.length;
  const progress = progressText();
  const bust = limitBust();
  const bustText = limitBustText();
  const title = isSuddenDeathRound
    ? 'Sudden-death round'
    : 'Round ' + (state.finishedRounds || state.round) + ' scores';
  const tieNote = suddenDeathNext
    ? `<p class="note">${isSuddenDeathRound ? 'Still tied for first.' : 'Tie for first!'} The next round is sudden death. Totals don’t change; it only decides first place.</p>`
    : '';
  const rows = order
    .map(seat => {
      const marks = (seat === state.winner ? ' 🏆' : '') + (isBuster(bust, state.seats[seat]) ? ' 💥' : '');
      const roundColumn = isSuddenDeathRound ? `<td class="n">${state.lastRoundPoints[seat] || 0}</td>` : '';
      const change = isSuddenDeathRound
        ? ''
        : ` <small class="chg">(+${state.lastRoundPoints[seat] || 0})</small>`;
      return `<tr><td>${escapeHtml(nameOf(seat))}${marks}</td><td class="n">${(state.hands[seat] || []).length}</td>${roundColumn}<td class="n"><b>${state.scores[seat] || 0}</b>${change}</td></tr>`;
    })
    .join('');
  const leftovers = order
    .map(seat => {
      const hand = sortedHand(state.hands[seat]);
      return `<div class="lrow" style="border-left:5px solid ${seatColor(seat)}"><b>${escapeHtml(nameOf(seat))}</b><span class="minis">${hand.length ? miniCards(hand) : '<em>Went out first 🏆</em>'}</span><small>${state.lastRoundPoints[seat] || 0} pts</small></div>`;
    })
    .join('');
  const hostButtons = session.isHost
    ? `<div class="btns"><button data-a="deal">${suddenDeathNext ? 'Deal sudden-death round' : 'Deal next round'}</button><button class="alt" data-a="lobby">Change players</button><button class="alt" data-a="reset">New game</button>${endMatchButton()}</div>`
    : '<p class="note">Waiting for the host to deal the next round.</p>';
  return (
    `<div class="panel"><h2>${title}</h2>${hostLine()}${summaryLine()}${progress ? `<p class="prog">${progress}</p>` : ''}${tieNote}` +
    `<table><thead><tr><th>Player</th><th class="n">Left</th><th class="n">${isSuddenDeathRound ? 'This round' : 'Total'}</th>${isSuddenDeathRound ? '<th class="n">Total</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>` +
    `${bustText ? `<p class="bustl">${escapeHtml(bustText)}</p>` : ''}\n  <h2 class="lefth">Cards left in hand</h2><div class="left">${leftovers}</div>\n  ` +
    `${hostButtons}<div class="btns">${me < 0 ? takeSeatButton() : ''}${tableButtons(me)}</div>${roundEndFeedback()}</div>`
  );
}

/** The final standings after a match (A.9): champion or "ended early", podium, totals and records. @param {number} me */
function finalStandingsPanel(me) {
  const over = /** @type {import('../model/schema.js').MatchOver} */ (game().matchOver);
  const won = over.how === 'won';
  const rows = over.standings;
  /** @param {number|null} value */
  const oneDecimal = value => (value == null ? '—' : String(Math.round(value * 10) / 10));
  /** @param {number} count */
  const rounds = count => count + ' round' + (count === 1 ? '' : 's');
  const title = won
    ? '🏆 ' +
      (rows[0].playerId === session.playerId ? 'You win' : escapeHtml(rows[0].name) + ' wins') +
      ' the match!'
    : 'Match ended early';
  const lengthWords =
    over.length.type === 'pts'
      ? 'Points limit ' + over.length.value + ' · '
      : over.length.type === 'open'
        ? 'Open-ended · '
        : '';
  const tieBreak = TIE_BREAK_TEXT[/** @type {'wins'} */ (over.tieBreak)];
  const subtitle = won
    ? `${lengthWords}${rounds(over.finishedRounds)}${tieBreak ? ' · ' + tieBreak : ''}`
    : `Standings after ${rounds(over.finishedRounds)}. No champion.`;
  const bustText = limitBustText();
  const table = rows
    .map(
      (row, place) =>
        `<tr><td>${place + 1}</td><td>${standingName(row)}${isBuster(limitBust(), row) ? ' 💥' : ''}</td><td class="n"><b>${row.total}</b></td><td class="n">${row.roundsWon}</td><td class="n">${oneDecimal(row.averagePoints)}</td><td class="n">${row.worstRound == null ? '—' : row.worstRound}</td></tr>`
    )
    .join('');
  const hostButtons = session.isHost
    ? '<div class="btns"><button data-a="again">Play again</button><button class="alt" data-a="tolobby">Back to lobby</button></div><p class="note">Both start a new game with everyone at 0. Play again keeps the players and settings and deals at once if everyone is here.</p>'
    : '<p class="note">Waiting for the host to start the next game.</p>';
  return (
    `<div class="panel"><h2>${title}</h2><p class="note">${subtitle}</p>${won ? podiumHtml(rows) : ''}${bustText ? `<p class="bustl">${escapeHtml(bustText)}</p>` : ''}${matchEndFeedback()}\n ` +
    `<table><thead><tr><th>#</th><th>Player</th><th class="n">Total</th><th class="n">Won</th><th class="n">Avg</th><th class="n">Worst</th></tr></thead><tbody>${table}</tbody></table>\n ` +
    `<p class="note">Won = rounds won · Avg = average points per round · Worst = most points in one round</p>\n ${hostButtons}\n ` +
    `<div class="btns">${me < 0 ? takeSeatButton() : ''}${tableButtons(me)}</div></div>`
  );
}

/** During a round: the host's End match and Stop round, Leave table, and the stand-in note (A.13). @param {number} me */
function duringRoundButtons(me) {
  const state = game();
  const standIn =
    state.creatorId &&
    (session.isHost
      ? state.creatorId !== session.playerId
      : state.creatorId === session.playerId && state.hostId !== session.playerId);
  const hostButtons = session.isHost
    ? endMatchButton() + '<button class="x" data-a="lobby">Stop round</button>'
    : '';
  return `${standIn ? hostLine() : ''}<div class="btns">${hostButtons}${me >= 0 ? '<button class="x" data-a="leave">Leave table</button>' : ''}</div>`;
}

/** Picks and draws the middle panel; never rebuilds it while someone is typing in it. @param {number} me */
function drawMiddle(me) {
  const state = game();
  let html = '';
  if (isGameOverShown(state)) html = showRunning() ? '' : finalStandingsPanel(me);
  else if (state.phase === 'lobby' && session.isHost && state.settingUp && !state.round && iAmCreator())
    html = setupPanel();
  else if (state.phase === 'lobby') html = lobbyPanel(me);
  else if (state.phase === 'over' && showRunning()) html = '';
  else if (state.phase === 'over') html = roundScoresPanel(me);
  else html = duringRoundButtons(me);
  const middle = byId('mid');
  const focused = document.activeElement;
  // never while someone types a number (game length) or a feedback card's text
  const typing =
    focused &&
    middle.contains(focused) &&
    (focused.classList.contains('lenv') || focused.classList.contains('fbtext'));
  if (html !== middleHtml && !typing) {
    middleHtml = html;
    middle.innerHTML = html;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Pages without a table: landing, closed table; the invite box
// ---------------------------------------------------------------------------------------------------------------

/** The landing page (no table in the link): start a table, or reopen my last one. */
export function showLanding() {
  const last = storage.get('sl.lasthost');
  byId('status').textContent = 'Start a table, then share the link on WhatsApp';
  byId('mid').innerHTML =
    '<div class="panel"><h2>Host a game</h2><p>Start a table on this phone or computer, then send the invite link to the family. Nobody needs an account.</p>' +
    `<div class="btns"><button data-a="host">Start a new table</button>${last ? '<button class="alt" data-a="reopen">Reopen my last table</button>' : ''}</div>` +
    '<p class="note">Got a link from someone? Just open it — it brings you straight to their table.</p></div>';
}

/** The invite box: the table's link (never with ?v=) and a WhatsApp button. */
export function showInvite() {
  const link = location.origin + location.pathname + '?t=' + session.tableCode;
  byId('invite').hidden = false;
  byId('ilink').textContent = link;
  /** @type {HTMLAnchorElement} */ (byId('wa')).href =
    'https://wa.me/?text=' +
    encodeURIComponent('Satti Lavani! 🃏 Tap to join our table, type your name and take a seat: ' + link);
}

/** The table is closed or doesn't exist: clear the board and offer a new table. @param {string} message */
export function showClosed(message) {
  byId('me').classList.remove('mine');
  /** @type {HTMLElement} */ (document.querySelector('.felt')).classList.remove('mine');
  byId('chT').innerHTML = byId('chB').innerHTML = '';
  stopShow();
  byId('invite').hidden = true;
  byId('status').textContent = message;
  byId('mid').innerHTML =
    '<div class="panel"><p>Ask the host for a fresh link, or start your own table.</p><div class="btns"><button data-a="host">Start a new table</button></div></div>';
}

/**
 * The table plays a game this page doesn't know (made by a newer page): nothing of the table shows and nothing can
 * be sent; a reload fetches the newer page.
 */
export function showNewerGame() {
  showClosed('This table uses a newer game. Please reload to update.');
  byId('mid').innerHTML =
    '<div class="panel"><p>This table uses a newer game. Please reload to update.</p><div class="btns"><button data-a="update">Reload</button></div></div>';
  byId('emo').hidden = true;
}
