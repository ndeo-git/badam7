// @ts-check
/**
 * render.js — draws the whole screen from the game state: board, chips, hand, turn bar, the lines under the board,
 * and the panel in the middle (setup, lobby, round scores, final standings), plus the overlays (shows, prompts,
 * ⚙ panel, update banner). Called after every state change; each part redraws only when its content changed.
 *
 * Depends on: session.js, storage.js, ui/* modules. Never put here: Firebase code or game rules.
 */

import { session } from '../session.js?v=A.25';
import { storage } from '../storage.js?v=A.25';
import { byId, escapeHtml, reducedMotion, toast } from './dom.js?v=A.25';
import { savedHostKey } from '../sync/access.js?v=A.25';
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
  fitBoard,
} from './board.js?v=A.25';
import {
  syncShowWithState,
  showRunning,
  isFinale,
  checkChampion,
  checkEmptyMatchEnd,
  podiumHtml,
  endedEarlyText,
  TIE_BREAK_TEXT,
  stopShow,
} from './show.js?v=A.25';
import { checkReactions, checkAnnouncements, drawHostPrompt, drawUpdateBanner } from './social.js?v=A.25';
import { drawSettingsPanel, setupPanel, lobbySettings } from './settings-panel.js?v=A.25';
import { checkChat, drawChatLog, drawTyping, placeBubbles, closeChat } from './chat.js?v=A.25';
import { roundEndFeedback, matchEndFeedback } from './feedback.js?v=A.25';
import { drawWatcherChip, drawSpeakState, drawJoinBadge } from './watchers.js?v=A.25';
import {
  game,
  mySeat,
  nameOf,
  isPresent,
  absenceWord,
  settingsSummary,
  inLobby,
  MIN_PLAYERS,
  seatColor,
  aiTag,
  standingName,
  standingPlaces,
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
  tableName,
  PUBLIC_AI_LEVELS,
  AI_LEVEL_NAMES,
  publicAiLevel,
  tableSeatLimit,
  seesGame,
  CARD_PATTERN,
  cardText,
  isRedSuit,
  parseCard,
} from './view.js?v=A.25';

/**
 * Is there a table to show yet? Not before the first real state, and not while this phone, the table's creator,
 * waits for its first lease check (A.18): drawing then would flash a guest's lobby before the host's setup screen.
 */
const tableReady = () => session.hasState && !session.awaitingLease;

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
  document.body.classList.toggle('lobby', inLobby()); // A.18: the felt shrinks to a strip, the Players card leads
  document.body.classList.toggle('noview', !seesGame()); // A.21: no watchers here, and I have no seat
  /** @type {HTMLElement} */ (document.querySelector('.felt')).classList.toggle('final', isFinale());
  scrollToBoardOnDeal();
  drawTyping(); // my turn closes the keyboard before the turn alert
  announceYourTurn();
  drawHand();
  byId('board').style.setProperty(
    '--x',
    (state.phase === 'play' || isFinale()) && byId('hand').offsetHeight < 90 ? '56px' : '0px'
  );
  drawMiddle(me);
  drawGoBar(me);
  fitBoard(); // after the bars at the bottom are drawn: the round fits above them
  byId('invite').hidden = !session.tableCode || inLobby(); // the lobby's Players card has the invite (A.18)
  drawChatLog();
  placeBubbles();
  checkReactions();
  checkChampion();
  checkEmptyMatchEnd();
  drawHostPrompt();
  drawSettingsPanel();
  drawUpdateBanner();
  drawTitle();
  drawWatcherChip();
  drawSpeakState();
  drawJoinBadge();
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

/** The line above the board: who won the round or the match. */
function drawStatusLine() {
  const state = game();
  let status = ''; // the lobby's Players card says who is seated (A.18)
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

// ---------------------------------------------------------------------------------------------------------------
// The lobby (A.18): one Players card with a row per seat, open seats to fill, the main actions and the settings
// ---------------------------------------------------------------------------------------------------------------

/** The first letter of a name, for the seat's round badge (Array.from keeps an emoji whole). @param {string} name */
const initialOf = name => (Array.from(name.trim())[0] || '?').toUpperCase();

/** Is this the seat of whoever hosts now? Tables from before A.13 only have the host's name. @param {import('../model/schema.js').Seat} seat */
function isHostSeat(seat) {
  const state = game();
  return state.hostId ? seat.playerId === state.hostId : !!state.hostName && seat.name === state.hostName;
}

/**
 * One seat: the coloured initial with an online dot, the name, badges (You, Host, AI level, away), points during a
 * match, and the host's ✕ to remove.
 * @param {import('../model/schema.js').Seat} seat
 * @param {number} index
 * @param {number} me
 */
function seatRow(seat, index, me) {
  const state = game();
  const present = isPresent(seat);
  const badges =
    (index === me ? '<span class="bd you">You</span>' : '') +
    (isHostSeat(seat) ? '<span class="bd host">★ Host</span>' : '') +
    aiTag(seat) +
    (present ? '' : `<span class="bd away">${absenceWord(seat)}</span>`);
  const details = [
    state.round > 0 ? (state.scores[index] || 0) + ' pts' : '',
    seat.formerPlayer ? 'Holding ' + escapeHtml(seat.formerPlayer.name) + '’s seat' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const remove = session.isHost
    ? `<button type="button" class="b-icon" data-a="rm" data-i="${index}" aria-label="Remove ${escapeHtml(seat.name)}">✕</button>`
    : '';
  return (
    `<li class="${isHostSeat(seat) ? 'host' : ''}"><span class="av" style="background:${seatColor(index)}" aria-hidden="true">${escapeHtml(initialOf(seat.name))}<i class="${present ? 'up' : ''}"></i></span>` +
    `<span class="nm"><b>${escapeHtml(seat.name)}</b>${details ? `<small>${details}</small>` : ''}</span>${badges}${remove}</li>`
  );
}

/**
 * The open seats: enough to reach the 3 a deal needs, then one more while there's room. The host can fill them
 * (Add AI, Invite); others see that seats are open until there are 3.
 */
function openSeatRows() {
  const players = game().seats.length;
  const count =
    players < MIN_PLAYERS ? MIN_PLAYERS - players : players < tableSeatLimit() && session.isHost ? 1 : 0;
  const row = session.isHost
    ? `<li class="open"><span class="av" aria-hidden="true">+</span><span class="fill"><button type="button" class="b-secondary" data-a="bot">＋ Add AI</button><a class="b-secondary" href="${whatsappLink()}" target="_blank" rel="noopener">Invite</a></span></li>`
    : '<li class="open"><span class="av" aria-hidden="true">+</span><span class="nm">Open seat</span></li>';
  return row.repeat(count);
}

/** What Hard is, under the level picker while it's picked (the Monte Carlo AI: CLAUDE.md, A.20). */
const HARD_HINT = 'Hard: thinks ahead with simulations';

/** The level for the AI players the host adds (radio buttons: one level is always on, A.12). */
function aiLevelPicker() {
  const level = publicAiLevel(tableSettings().aiLevel);
  const levels = PUBLIC_AI_LEVELS.map(
    option =>
      `<button type="button" role="radio" data-a="ailvl" data-l="${option}" aria-checked="${option === level}">${AI_LEVEL_NAMES[option]}</button>`
  ).join('');
  const hint = level === 'expert' ? `<p class="seghint">${HARD_HINT}</p>` : '';
  return `<div class="seg"><span>AI level</span><span class="lvls" role="radiogroup" aria-label="Level for the AI players you add">${levels}</span></div>${hint}`;
}

/** The host's notes and match buttons in the card (Deal and the invite are in the bar below, A.18). */
function hostActions() {
  const state = game();
  const players = state.seats.length;
  const need =
    players < MIN_PLAYERS
      ? `<p class="cue">Need ${MIN_PLAYERS} players to deal: invite family or add AI.</p>`
      : '';
  const match =
    state.round > 0
      ? `<div class="acts"><button type="button" class="alt" data-a="reset">New game (clear scores)</button>${endMatchButton()}</div>`
      : '';
  return `${need}${match}`;
}

/** "3–8 players", or "3 players" at a table of 3 (A.21: the host's players-per-table setting). */
function seatsWords() {
  const limit = tableSeatLimit();
  return limit > MIN_PLAYERS ? MIN_PLAYERS + '–' + limit + ' players' : limit + ' players';
}

/** For someone without a seat at a table with no watchers (A.21): what they see instead of the game. */
function playersOnlyPanel() {
  return (
    '<section class="panel"><h2>This table is for players only</h2>' +
    '<p class="note">The host has turned watching off. You can still ask for a seat.</p>' +
    `<div class="btns">${takeSeatButton()}</div></section>`
  );
}

/** The lobby. @param {number} me */
function lobbyPanel(me) {
  const state = game();
  const players = state.seats.length;
  const ready = players >= MIN_PLAYERS;
  const count = ready ? players + ' players · ready' : players + ' of ' + MIN_PLAYERS + ' needed';
  const progress = progressText();
  const hostName = escapeHtml(state.hostName) || 'the host';
  const waiting = state.settingUp
    ? (escapeHtml(state.hostName) || 'The host') + ' is setting up the table…'
    : 'Waiting for ' + hostName + ' to deal.';
  const note = session.isHost
    ? 'You’re hosting. If you step away, another player takes over automatically. ' + seatsWords() + '.'
    : waiting + (me < 0 ? ' Type your name at the top first.' : '');
  const actions = session.isHost
    ? hostActions()
    : `<div class="acts"><a class="b-share grow" href="${whatsappLink()}" target="_blank" rel="noopener">Invite on WhatsApp</a></div>`;
  const settings = session.isHost ? lobbySettings() : `<p class="sum">⚙ ${escapeHtml(settingsSummary())}</p>`;
  const footer =
    '<div class="foot"><button type="button" class="b-quiet" data-a="copy">Copy link</button><button type="button" class="b-quiet" data-a="newtable">Start my own table</button>' +
    `${me >= 0 ? '<button type="button" class="b-quiet" data-a="leave">Leave table</button>' : ''}</div>`;
  const name = tableName();
  return (
    `<section class="panel lobbyp">${name ? `<p class="tname">${escapeHtml(name)}</p>` : ''}<div class="card-h"><h2>Players</h2><span class="count${ready ? ' ok' : ''}">${count}</span></div>` +
    `${hostLine(true)}${progress ? `<p class="prog">${progress}</p>` : ''}` +
    `<ol class="seats">${state.seats.map((seat, index) => seatRow(seat, index, me)).join('')}${openSeatRows()}</ol>` +
    `${session.isHost && players < tableSeatLimit() ? aiLevelPicker() : ''}${actions}<p class="cue">${note}</p>${settings}${footer}</section>`
  );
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
    ? `<div class="btns"><button class="alt" data-a="lobby">Change players</button><button class="alt" data-a="reset">New game</button>${endMatchButton()}</div>`
    : '<p class="note">Waiting for the host to deal the next round.</p>';
  return (
    `<div class="panel"><h2>${title}</h2>${hostLine()}${summaryLine()}${progress ? `<p class="prog">${progress}</p>` : ''}${tieNote}` +
    `<table><thead><tr><th>Player</th><th class="n">Left</th><th class="n">${isSuddenDeathRound ? 'This round' : 'Total'}</th>${isSuddenDeathRound ? '<th class="n">Total</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>` +
    `${bustText ? `<p class="bustl">${escapeHtml(bustText)}</p>` : ''}\n  <h2 class="lefth">Cards left in hand</h2><div class="left">${leftovers}</div>\n  ` +
    `${hostButtons}<div class="btns">${tableButtons(me)}</div>${roundEndFeedback()}</div>`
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
    : '🏁 Final standings';
  const places = standingPlaces(over);
  const lengthWords =
    over.length.type === 'pts'
      ? 'Points limit ' + over.length.value + ' · '
      : over.length.type === 'open'
        ? 'Open-ended · '
        : '';
  const tieBreak = TIE_BREAK_TEXT[/** @type {'wins'} */ (over.tieBreak)];
  const subtitle = won
    ? `${lengthWords}${rounds(over.finishedRounds)}${tieBreak ? ' · ' + tieBreak : ''}`
    : endedEarlyText(over.finishedRounds) +
      (over.length.type === 'pts' ? ` · the ${over.length.value}-point limit wasn't reached` : '') +
      '. Places from the finished rounds; a round in progress doesn’t count.';
  const bustText = limitBustText();
  const table = rows
    .map(
      (row, index) =>
        `<tr><td>${places[index]}</td><td>${standingName(row)}${isBuster(limitBust(), row) ? ' 💥' : ''}</td><td class="n"><b>${row.total}</b></td><td class="n">${row.roundsWon}</td><td class="n">${oneDecimal(row.averagePoints)}</td><td class="n">${row.worstRound == null ? '—' : row.worstRound}</td></tr>`
    )
    .join('');
  const hostButtons = session.isHost
    ? '<div class="btns"><button class="alt" data-a="tolobby">Back to lobby</button></div><p class="note">Both start a new game with everyone at 0. Play again keeps the players and settings and deals at once if everyone is here.</p>'
    : '<p class="note">Waiting for the host to start the next game.</p>';
  return (
    `<div class="panel"><h2>${title}</h2><p class="note">${subtitle}</p>${podiumHtml(over)}${bustText ? `<p class="bustl">${escapeHtml(bustText)}</p>` : ''}${matchEndFeedback()}\n ` +
    `<table><thead><tr><th>#</th><th>Player</th><th class="n">Total</th><th class="n">Won</th><th class="n">Avg</th><th class="n">Worst</th></tr></thead><tbody>${table}</tbody></table>\n ` +
    `<p class="note">Won = rounds won · Avg = average points per round · Worst = most points in one round</p>\n ${hostButtons}\n ` +
    `<div class="btns">${tableButtons(me)}</div></div>`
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

// ---------------------------------------------------------------------------------------------------------------
// The bar above the emoji line (A.18): whatever moves the game forward, never scrolled off
// ---------------------------------------------------------------------------------------------------------------

/** Is the host looking at the one-time "Set up your table" screen? (Its Next button is at the top.) */
const onSetupScreen = () => {
  const state = game();
  return state.phase === 'lobby' && session.isHost && !!state.settingUp && !state.round && iAmCreator();
};

/**
 * What the bar holds. The host: Deal and the WhatsApp invite in the lobby, Deal next round between rounds, Play again
 * after a match. Someone without a seat: Take a seat (or why they wait). Nothing during a round, on the setup screen,
 * while a show runs, or for seated players waiting on the host (their panel says so).
 * @param {number} me
 * @returns {string} HTML.
 */
function goBarHtml(me) {
  const state = game();
  if (!tableReady() || showRunning() || onSetupScreen() || state.phase === 'play') return '';
  if (!session.isHost) return me < 0 ? takeSeatButton() : '';
  const suddenDeath = state.suddenDeathSeats && state.suddenDeathSeats.length;
  if (isGameOverShown(state)) return '<button type="button" data-a="again">Play again</button>';
  if (state.phase === 'over')
    return `<button type="button" data-a="deal">${suddenDeath ? 'Deal sudden-death round' : 'Deal next round'}</button>`;
  const players = state.seats.length;
  return (
    `<button type="button" data-a="deal" ${players < MIN_PLAYERS ? 'disabled' : ''}>${suddenDeath ? 'Deal sudden-death round' : 'Deal cards'}</button>` +
    `<a class="b-share" href="${whatsappLink()}" target="_blank" rel="noopener">WhatsApp invite</a>`
  );
}

let goBarShown = '';

/** Draws the bar (only when it changed) and leaves room for it at the bottom of the page. @param {number} me */
function drawGoBar(me) {
  const html = goBarHtml(me);
  if (html === goBarShown) return;
  goBarShown = html;
  const bar = byId('go');
  bar.innerHTML = html;
  bar.hidden = !html;
  document.body.classList.toggle('go', !!html);
}

/** Picks and draws the middle panel; never rebuilds it while someone is typing in it. @param {number} me */
function drawMiddle(me) {
  const state = game();
  let html = '';
  if (!tableReady()) html = '';
  else if (!seesGame()) html = playersOnlyPanel();
  else if (isGameOverShown(state)) html = showRunning() ? '' : finalStandingsPanel(me);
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
    (focused.classList.contains('lenv') ||
      focused.classList.contains('fbtext') ||
      focused.classList.contains('tnv'));
  if (html !== middleHtml && !typing) {
    middleHtml = html;
    middle.innerHTML = html;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Pages without a table: landing, closed table; the invite box
// ---------------------------------------------------------------------------------------------------------------

/** What the page says when new tables are paused (A.24). */
const PAUSED_TEXT = 'New tables are paused for now; tables in progress carry on.';

/** What the page says when keys are required and this browser has none (A.24). */
const NEEDS_KEY_TEXT = 'Starting a table needs a host key.';

/** The host key form: a key link does it in one tap; typing the key is the fallback (A.24). */
const HOST_KEY_FORM =
  '<p>Ask for a host key link and open it on this phone, or type the key here.</p>' +
  '<div class="btns"><input id="hkey" class="hkin" type="text" maxlength="10" placeholder="Host key" aria-label="Host key" autocomplete="off" autocapitalize="none" spellcheck="false"><button data-a="savekey">Save key</button></div>';

/**
 * The landing page (no table in the link): start a table, or reopen my last one. While new tables are paused, or
 * keys are required and this browser has none (A.24), it says so in place of "Start a new table".
 * @param {{paused: boolean, keysRequired: boolean}} [access]  The switches, once read (before that: as usual).
 */
export function showLanding(access) {
  const last = storage.get('sl.lasthost');
  const reopen = last ? '<button class="alt" data-a="reopen">Reopen my last table</button>' : '';
  const paused = !!access && access.paused;
  const needsKey = !paused && !!access && access.keysRequired && !savedHostKey();
  byId('status').textContent = paused
    ? PAUSED_TEXT
    : needsKey
      ? NEEDS_KEY_TEXT
      : 'Start a table, then share the link on WhatsApp';
  const start = paused
    ? `<p id="paused">${PAUSED_TEXT}</p>${reopen ? `<div class="btns">${reopen}</div>` : ''}`
    : needsKey
      ? `<p id="needkey">${NEEDS_KEY_TEXT}</p>${HOST_KEY_FORM}${reopen ? `<div class="btns">${reopen}</div>` : ''}`
      : `<div class="btns"><button data-a="host">Start a new table</button>${reopen}</div>`;
  byId('mid').innerHTML =
    '<div class="panel"><h2>Host a game</h2><p>Start a table on this phone or computer, then send the invite link to the family. Nobody needs an account.</p>' +
    start +
    '<p class="note">Got a link from someone? Just open it — it brings you straight to their table.</p></div>';
}

/**
 * This page can't start the table it opened (A.24): paused, no key, or a key that no longer works. Like a closed
 * table, without the "Start a new table" button (it would be refused too).
 * @param {'paused'|'nokey'|'badkey'} reason
 */
export function showCreateRefused(reason) {
  const message =
    reason === 'paused'
      ? PAUSED_TEXT
      : reason === 'badkey'
        ? 'This host key no longer works; ask for a new link.'
        : NEEDS_KEY_TEXT;
  showClosed(message);
  byId('mid').innerHTML =
    reason === 'paused'
      ? `<div class="panel"><p id="paused">${PAUSED_TEXT}</p><p class="note">Links to tables in progress still work.</p></div>`
      : `<div class="panel"><p id="needkey">${message}</p>${HOST_KEY_FORM}</div>`;
}

/** A key link was opened: the key is now kept on this browser (A.24). */
export function noteHostKeySaved() {
  toast('Host key saved: you can start tables');
}

/** The table's link, never with ?v= (it must keep working after updates). */
const inviteLink = () => location.origin + location.pathname + '?t=' + session.tableCode;

/** WhatsApp's share address, with the invite message and the table's link. */
const whatsappLink = () => {
  const name = tableName();
  const greeting = name ? 'Badam 7 at ' + name + '! 🃏' : 'Badam 7! 🃏';
  return (
    'https://wa.me/?text=' +
    encodeURIComponent(greeting + ' Tap to join our table, type your name and take a seat: ' + inviteLink())
  );
};

/** The browser tab's title: the table's name first when it has one (A.21). */
function drawTitle() {
  const name = tableName();
  const title = name ? name + ' · Badam 7' : 'Badam 7';
  if (document.title !== title) document.title = title;
}

/** The invite box (shown during rounds; the lobby's Players card has its own invite). */
export function showInvite() {
  byId('invite').hidden = inLobby();
  byId('ilink').textContent = inviteLink();
  /** @type {HTMLAnchorElement} */ (byId('wa')).href = whatsappLink();
}

/** The table is closed or doesn't exist: clear the board and offer a new table. @param {string} message */
export function showClosed(message) {
  byId('me').classList.remove('mine');
  document.body.classList.remove('lobby'); // the lobby hides the status line, which now carries the message
  goBarShown = '';
  byId('go').hidden = true;
  document.body.classList.remove('go');
  /** @type {HTMLElement} */ (document.querySelector('.felt')).classList.remove('mine');
  byId('chT').innerHTML = byId('chB').innerHTML = '';
  closeChat();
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
