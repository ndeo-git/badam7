// @ts-check
/**
 * main.js — starts the game page: reads the Firebase library (the page's only global, loaded from the CDN by
 * <script> tags), connects, wires the controls, and opens the table from the link (or the landing page).
 *
 * Module map (see ARCHITECTURE.md): model/ (state shape, settings) · engine/ (rules, AI; pure) · sync/ (Firebase,
 * host lease, stats) · ui/ (screens, sounds, controls) · session.js (this phone's view) · storage.js.
 * Never put here: anything but wiring.
 */

import { session } from './session.js?v=A.24';
import { connectFirebase } from './sync/firebase.js?v=A.24';
import { recordVisit } from './sync/stats.js?v=A.24';
import { tableCodeFrom } from './sync/table.js?v=A.24';
import {
  screen,
  useServerTimestamp,
  openTable,
  startHostLoop,
  startVersionChecks,
  checkForNewVersion,
} from './sync/connection.js?v=A.24';
import { byId, toast } from './ui/dom.js?v=A.24';
import { unlockAudioOnTap } from './ui/sound.js?v=A.24';
import { tickUI } from './ui/board.js?v=A.24';
import {
  render,
  renderHooks,
  showLanding,
  showInvite,
  showClosed,
  showNewerGame,
  showCreateRefused,
  noteHostKeySaved,
} from './ui/render.js?v=A.24';
import { wireControls } from './ui/controls.js?v=A.24';
import { drawWatcherChip, drawJoinBadge } from './ui/watchers.js?v=A.24';
import { submitFeedback } from './ui/feedback.js?v=A.24';
import { setFeedbackTimestamp } from './ui/controls.js?v=A.24';
import { storage } from './storage.js?v=A.24';
import { readAccess, hostKeyFromLink, saveHostKey, linkWithoutKey } from './sync/access.js?v=A.24';

/** How often chips, the countdown and the turn label refresh. */
const UI_TICK_MS = 100;

session.tableCode = tableCodeFrom(location.search);
screen.render = render;
screen.toast = toast;
screen.netStatus = text => {
  byId('net').textContent = text;
};
screen.showInvite = showInvite;
screen.showClosed = showClosed;
screen.showNewerGame = showNewerGame;
screen.showCreateRefused = showCreateRefused;
screen.presenceChanged = () => {
  drawWatcherChip();
  drawJoinBadge();
};
renderHooks.onRoundEnd = checkForNewVersion;

// timers in the same order as before the split (same-moment timers run in the order they were started)
startHostLoop();
setInterval(tickUI, UI_TICK_MS);
startVersionChecks();

wireControls();
unlockAudioOnTap();

const firebase = /** @type {*} */ (window).firebase;
if (!firebase) {
  session.gameState = null;
  byId('status').textContent = 'Couldn’t load the game’s connection code — check your internet and reload.';
} else {
  const connection = connectFirebase(firebase);
  session.db = connection.db;
  session.serverNow = connection.serverNow;
  useServerTimestamp(connection.serverTimestamp);
  setFeedbackTimestamp(connection.serverTimestamp);
  byId('fbf').addEventListener('submit', event => {
    event.preventDefault();
    submitFeedback(connection.serverTimestamp);
  });
  // this phone's first-visit stats, once the page is usable (not at a table of a game this page can't run)
  const recordThisVisit = () =>
    recordVisit(
      { db: session.db, serverTimestamp: connection.serverTimestamp },
      session.playerId,
      storage,
      new Date().toISOString().slice(0, 10)
    );
  // a host key link (A.24): keep the key on this browser and take it out of the address bar
  const linkedKey = hostKeyFromLink(location.search);
  if (linkedKey && saveHostKey(linkedKey)) {
    history.replaceState(null, '', linkWithoutKey(location.href));
    noteHostKeySaved();
  }
  if (!session.tableCode) {
    recordThisVisit();
    showLanding();
    readAccess(session.db).then(showLanding);
  } else openTable(recordThisVisit);
}
