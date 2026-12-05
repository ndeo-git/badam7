# Satti Lavani (Badam 7) — family card game

Multiplayer web game so Nikhil can play Satti Lavani (सत्ती लावणी, a.k.a. Badam 7 / Sevens) with family and relatives over WhatsApp links. No accounts for players.

- Live site: https://ndeo-git.github.io/badam7/ (GitHub Pages, `main` branch, repo root)
- Native ES modules, no build step (since A.15): `index.html` (markup), `styles.css`, `js/**` (see "Code layout" below and ARCHITECTURE.md). GitHub Pages serves the repo as it is.
- Deploy = commit and push to `main`. Pages updates in ~1–2 minutes. The link must never change.

## Code layout (since A.15)

Full map, data layout, the life of a move and the host lease: **ARCHITECTURE.md**.

### Where things live

- **Rules, scoring, match, seats:** `js/engine/round.js`, `match.js`, `actions.js`
- **Cards:** `js/engine/cards.js`
- **AI:** `js/engine/ai.js`
- **State shape and the stored-key ↔ readable-name mapping:** `js/model/schema.js`
- **Settings, game length, rounds estimate:** `js/model/settings.js`
- **Firebase, host lease, table, stats and log:** `js/sync/*`
- **Following the table and running the host:** `js/sync/connection.js`
- **Screens:** `js/ui/render.js` (panels), `board.js` (felt, chips, hand), `show.js` (round and champion shows), `settings-panel.js` (⚙), `social.js` (reactions, chat, notices, prompts, feedback), `controls.js` (every tap), `sound.js`, `view.js` (read-only helpers)
- **Styles:** `styles.css`
- **Entry points:** `js/main.js` (game), `js/admin/admin.js` (admin)
- **Version:** `js/version.js`, the `VER='…'` marker in index.html, and every `?v=`

### Module rules

- **Engine and model are pure:** no DOM, Firebase, storage, timers, `Date.now()` or `Math.random()`. Time, random numbers and side effects come in through `env` (`now`, `random`, `emit`, `newRoundStatsId`).
- **Sync never draws:** it reaches the screen through the `screen` hooks in `connection.js`.
- **UI never writes Firebase:** it calls sync (`sendRequest`, `hostControl`, `rename`, `leaveTable`).
- **`main.js` only wires;** it is the only reader of the Firebase global.
- **Stored keys never change.** Code uses readable names; `fromStored()` / `toStored()` in `js/model/schema.js` is the only translation. Unknown keys pass through, so newer and older pages lose nothing. A new field needs an entry there, and a default wherever it's read.
- **Every import and asset carries `?v=<version>`,** so a phone always loads one matching set. Releasing means replacing the version everywhere (index.html, admin.html, `js/`). `tests/lint.js` checks they agree.
- **No inline event handlers:** all taps go through `controls.js` (admin: `admin.js`). Nothing else on `window` except the Firebase global and the admin test hook `__adminTest`.

### Readability standard

- **Every file** opens with a header comment: what it does, what it depends on, and what must never go in it.
- **Every top-level function** has JSDoc: what it does, its inputs and outputs, and why (rule reasons, edge cases). `tests/lint.js` checks this.
- **Comments explain why,** not what.
- **Descriptive names** (`gameState`, `weights`, `score`), and named constants for timings and limits (e.g. `TAKEOVER_GRACE_MS`).
- **One statement per line,** short single-purpose functions under section headings. Prettier formats (`.prettierrc.json`, dev-only): `tests/node_modules/.bin/prettier --write js styles.css`.
- **Light type safety:** `// @ts-check` with JSDoc types in every module; TypeScript checks them in `tests/lint.js`. Nothing is compiled.

### Supported browsers

- **Pages:** ES2020 only (Safari 14+, Chrome 90+, recent Firefox and Samsung Internet). No top-level await, class fields, `??=`, `.at()`, `structuredClone` or `Object.hasOwn`. `tests/lint.js` parses every module as ES2020.
- **Tests:** Node 22.12+ (they load the modules with `require`).

### Rollback

`a14-baseline` is a git tag on the last single-file release (A.14, 47b8750). To go back if A.15 misbehaves at a game night:

- **Fastest:**
  ```
  git revert --no-edit a14-baseline..HEAD
  git push
  ```
  This adds commits that undo A.15; the history is kept. Phones pick it up within 10 minutes, or with `?v=2`.
- **Or:** `git checkout a14-baseline -- index.html admin.html tests`, delete `styles.css`, `js/` and `ARCHITECTURE.md`, then commit and push.
- **After either:** tell everyone to reload. Phones on A.15 see A.14 as older, so the update banner won't prompt them. Stored data needs nothing: the format never changed.

## Game rules (this family's house rules)

- 3–8 players, whole deck dealt round-robin.
- Holder of 7♥ opens with 7♥. Turns go in seat order.
- Each suit is built from its 7: up to K and down to A, one card at a time. Any 7 can start its suit (after 7♥ is down).
- If you can play, you must. If you cannot, you pass.
- First player out wins the round. Everyone else scores the cards left in hand: A=1, 2–10 face value, J=11, Q=12, K=13. Lowest running total leads.
- At 2 cards and again at 1 card, the game calls "Sure" or "Not sure" for the player (automatic, AI players too). Sure = certain to go out without anyone else's help: every card fits now, or will once the player's own other card is down. When someone's play unblocks a Not-sure player, the game announces "now SURE" out of turn.

## Architecture

- Libraries from CDN only: Firebase 10.14.1 compat (`firebase-app-compat.js`, `firebase-database-compat.js` from gstatic; `admin.html` also loads `firebase-auth-compat.js`). Google Fonts: Yatra One + Mukta.
- Firebase Realtime Database, project `badam7-90b56`. The config in `index.html` is public by design.
- **Rules** live in the Firebase console (Realtime Database → Rules). The repo copy is `database.rules.json`, with `ADMIN_EMAIL` in place of Nikhil's address; never commit the real address. Change the repo copy first, run `tests/rules.test.js`, then paste it into the console with the real email.
  - `t/$code`: anyone can read and write, as before. The whole of `t` is readable only by the admin, who can also delete tables.
  - `stats/…` and `feedback/<id>`: anyone may add an entry once, only with known fields, sane sizes and the server time (`== now`); nobody but the admin can read, change or delete.
  - `admin/…` (excluded devices, read marks): admin only. The admin is the Google account whose verified email matches the rules.
- **Hosting domains:** Google sign-in only works on domains listed in Firebase → Authentication → Settings → Authorized domains. Today that's `ndeo-git.github.io` and `localhost`. **Any new hosting domain must be added there**, or admin.html can't sign in.
- Data per table at `t/<code>/`:
  - `state`: the whole game state as a **JSON string** (stored as a string on purpose, so Firebase doesn't mangle arrays or nulls).
  - `acts`: a push queue of player actions `{k: pid, t, d, nick}`, `t` = join, mv, pass, ch, rx, nick or leave. Only the host consumes and deletes them. Firebase rejects `undefined` values in a push.
    - `mv` and `pass` carry `n`, the move number (`S.mv`) the player saw, so a late tap can't count for a later turn. The host ignores a pass from someone who can play.
  - `online/<pid>`: presence `{nick, v, at}`, with `onDisconnect().remove()`. `v` is the page version (`PV`, now 2); the host passes for players on pages older than 2, which have no Pass button.
  - `host`: `{k: pid, at}`, the host lease.
  - `log/<push id>`: the table's event log for the admin's Day view (A.14), written only by the host, never read by players: `host`, `deal`, `round`, `match`, `reset` entries with server time.
- **Host-authoritative.** One browser is the host. It runs the engine (`js/engine/`: `applyQueuedAction`, `playCard`, `passTurn`, `dealRound`, the AI) and writes `state`. Everyone else only renders `state` and pushes actions.
- **Host election:** every client runs a transaction on `host` every 5 s. You keep the lease by refreshing `at`, and you may claim it if it is empty or older than 20 s and you are a seated, online human (or the table creator). `hostOk` guards against a stale host writing after it wakes up from the background.
  - Since A.13: in the lobby, others wait 90 s (an empty lease counts from when they saw it empty), because a phone switching to WhatsApp drops its connection and the lease is removed at once. The creator (`S.owner`) can always claim an empty or stale lease, and a stand-in host hands the table back between rounds once the creator has been back 10 s (the creator's phone writes `t/<code>/own` every 5 s while it isn't host).
- Player identity is `pid` in localStorage. Names are free text (`nick`).
- A new host restarts the current turn's clock. A host that just woke up waits 2.5 s before enforcing any timeout, so queued taps arrive first.
- Disconnected human: the AI plays for them after 8 s, and after 1.4 s once they've been gone more than 30 s.
- Tables: `?t=<code>`. "Start a new table" or "Start my own table" makes a new code (new link). Tables untouched for 12 h count as closed.
- Hands are hidden only in the UI (honor system). Known trade-off.

### State fields added since the baseline (older tables may lack them; always default)

- `set`: table settings `{hints, hintOv, think, timer, ai, len}` (`ai` = the last AI level the host picked, pre-selected next time and played by older hosts, A.11; `len` = game length, A.9). Read through `cfg()`, which fills in `DEF` (hints on, players can't change them, AI 2 s, timer 30 s).
- `mv`: counts every play and pass. `hist` is capped at 8, so never use its length to detect a new move; use `moveKey()`.
- `last.auto`: why the host moved for a human: `time` (timer ran out), `away` or `old` (old page).
- `turnAt`: can be in the future while a move settles (A.3).
- `rxs`, `decl`, `anns`: reactions and calls (A.4, A.5). The older `rx` and `ann` are still written for older pages.
- `owner` (creator's pid; cleared when they Leave, and the next host becomes the creator; tables from before A.13: their first host), `ownN` (creator's name), `hostK` (pid of the current host) (A.13). Path `t/<code>/own`: the creator's "I'm back" ping (server time).
- `bust`: `{r, v, l:[{sid, k, name, t}]}`, who crossed the points limit in round `r` (A.11). Shown only while `r === round` and the phase is `over`.

### How each phone renders

- `now()` is server time. Compare host timestamps only with `now()`, or better, use ids.
- (Names below are in `js/ui/`.) `flashMove()` starts the local effects of a move. `live()` is false until they have settled, and everything about the next turn waits for it. `tickUI()` runs every 100 ms (chips, countdown).
- Sounds: every one goes through `playTones()` (`js/ui/sound.js`), which respects 🔊 and drops sounds that are late because the browser had audio locked. Saved per phone: `sl.bell` (sound) and `sl.hints` (own hint choice).
- End-of-round show (`js/ui/show.js`): `startRoundShow`, `reveal`, `closeShow`, `stopShow`. It runs separately on each phone, only if that phone saw the round end. Tap to skip; the scores panel waits for it.
- Layers (z-index): show 38, confetti and `#fx` 39, header and emoji line 40, chat panel 41, messages `#tops` 42.
- The page scrolls the board into view after a deal, but only once the fonts have loaded (max 1.5 s).

## Current features (keep working)

- Solitaire-style piles: 4 suit columns, A at the top down to K, each card showing its top strip, the highest card fully visible, and the 7s aligned.
- Fly-in animation from the player's chip. The last-played card is outlined in the player's color with a name tag. Per-seat colors.
- Table settings, changeable by the host in the lobby and on the end-of-round screen without losing scores: hints, players can change hints, AI think time, turn timer.
- Manual Pass, ✗ and error tone for an invalid card or pass, turn timer with the countdown in the last 15 s, and a clear "your turn" signal (glow, label, chime, vibration).
- Each move settles before the next turn starts. The final card gets a slow finale, then the winner show with confetti and players revealed in ascending points.
- Flying emoji reactions with trail, name and chip badge.
- Board with player chips around it on top, then the turn label and Pass, your hand, the points line, the Recent line and the invite box.
- Automatic Sure/Not-sure notice with bell (one notice per player, newer replaces older) and chip badge, and a big PASS stamp across the board (small one for other players).
- Sticky slim header with ⚙ (my settings; table settings for the host), ⭐ and 🔊 (mutes every game sound on that phone). Slim emoji line fixed at the bottom: one tap sends a reaction; 💬 opens the text box and history at the top of the screen (unread count on it). Chat bubbles and messages show at the top.
- Round results: scores table (totals with this round's change) plus each player's leftover cards.
- Game length (open / rounds / points limit), progress line, tie-breaks with sudden death, champion show, podium and final standings, Play again / Back to lobby (A.9).
- Seat changes during a match: host prompts for leavers and newcomers, returning players get their seat and points back (A.9).
- Leave table, Start my own table, New game (clear scores), Change players, AI players (Aaji, Kaka…), each with its own level (A.11).
- In points-limit matches, a 💥 tease for whoever busted the limit (A.11).
- Respects `prefers-reduced-motion`. Mobile-first (≈390 px wide).

## Roadmap

### Phase A — game feel (done, live; adjusted by Phase A.1 below)

1. **Pace and hints**
   - Host sets the table defaults in the lobby: **Hints on/off**, **AI think time** (1–5 s, default 2 s) and **Turn timer** (off/15/20/30/45/60 s, default ~~20 s~~ 30 s since A.2).
   - Each player can override the hints setting for themselves (stored locally).
   - Hints off: no glow on playable cards. Tapping an invalid card flashes a red ✗ on it and plays an error tone. The card is not played.
   - **Manual Pass button.** No more auto-pass for humans. Pressing Pass while holding a playable card gives a red ✗ and error tone ("must play if you can").
   - Timer runs out: if the player has no playable card, they pass; if they have one, the AI plays it for them. Show a countdown (~~on the turn banner~~ see A.1) and tick during the last 5 s, heard only by the player on turn.
2. **PASS stamp over the passing player's icon**, in addition to the board stamp.
3. ~~**Turn banner at the top:**~~ **Removed in A.1**, replaced by the player chips. Was: red "<name>'s turn" with the countdown → green "<name> played 8♥" for ~1.5 s → red for the next player.
4. **End-of-round show:** fanfare and a winner banner with confetti, then players revealed one at a time in ascending points, with their leftover cards.

### Phase A.1 — tweaks from the first family test (done)

1. **The top turn banner is removed.** Mini player chips sit around the edge of the card table (felt) instead, split across the top and bottom edges, up to 8 players.
   - Chip: name (shortened if needed), cards left, player color.
   - On that player's turn the chip border is red, with the turn timer as a ring shrinking around it.
   - Green for ~1.5 s after they play, with the card they played shown on or near the chip. Amber plus the PASS stamp for a pass.
   - You are always at the bottom right on your own phone; turns run clockwise (bottom row leftwards, top row rightwards). Bottom row holds half the players, rounded down.
   - Player tiles are shown in the lobby only. During a round a one-line "Points:" list replaces them.
2. **"It's your turn" must be unmistakable for the current player:** felt edge glows, hand area highlighted with a "Your turn" label and countdown, soft chime (respects the 🔊 mute button), short vibration where supported. Not distracting for others.
3. **Host table setting "Players can change hints"** (default: no). When off, the 💡 button is hidden and everyone uses the table's hint setting. Changing it applies immediately: the host can change the two hint settings mid-round too (Hint settings button). Other settings only between rounds.
4. **AI going out:** when an AI's turn would play its last card, it plays after ~1 s instead of the think time.
5. Everything else stays as is. The host can change table settings in the lobby and on the end-of-round screen without losing scores (added in Phase A).

### Phase A.2 — second round of family feedback (done)

1. Bigger pile cards: strip height and rank labels grow with the free screen height, and the highest card shows its rank and suit large.
2. Chat dock removed. ~~Chat opens from 💬 in the header~~ (since A.3, from 💬 in the emoji line).
3. The name tag on the last-played card fades after 1.5 s (the colored outline stays).
4. Turn timer default is 30 s. The countdown and ring only show for the last 15 s.
5. Gentle tone when you play a card, "wrong answer" tone when you pass, heard only on your own phone (others get their own soft sounds, A.5).
6. One 🔊/🔇 button replaces the Bell button and silences all game sounds (vibration is not affected).
7. ~~Nothing may ever cover the Sure / Not sure buttons.~~ The buttons are gone (A.5); messages still go to the top of the screen.

### Phase A.3 — third round of family feedback (done)

1. **Moves settle before the next turn:** card lands, name tag goes away, then the red indicator, chime, unlocked cards and timer move to the next player (1.6 s after a play, 1.2 s after a pass). The host sets `turnAt` that far ahead (`SETTLE`); each phone gates on its own animation (`live()`). AI think time counts from there.
2. **Finale:** the last card flies slowly (2.4 s) via the middle of the board, then stays highlighted with a "Final card!" caption before the winner show (4.8 s in all, 2.8 s with reduced motion).
3. **Emoji line** at the bottom, one tap to send; 💬 opens the text box, ready to type, and closes after sending.
4. Center cards grow when your hand needs only one row.

### Phase A.4 — flying reactions (done)

- A reaction flies from the sender's chip (lobby: their tile; spectators: bottom center) to the middle of the board with a trail, the sender's name in their color, and a small badge on their chip for 4.5 s. Reduced motion: it just appears at the chip.
- State: `rxs`, the last 8 reactions `{id, k, w, e}`. Each phone shows every id once. **Never compare host timestamps with a phone's own clock to decide whether to show something** (use ids, or `now()` on both sides). `rx` is still written for older pages.
- Anything drawn over the board goes in `#fx`; inside the felt it can end up under the cards (they have z-index).

### Phase A.5 — automatic calls (done)

1. The host makes all Sure / Not sure calls (`isSure`, `autoCalls`) after every play; manual buttons are gone and `decl` actions from older pages are ignored. State: `decl` (current call per seat) and `anns`, the last 8 announcements `{id, i, s, n, now}` (`ann` is still written for older pages). Sure never turns back into Not sure.
2. One notice per player, shown once the card has landed, replacing that player's previous notice. No separate "only 2 cards left" message.
3. Others hear a very soft chime on a play and a quick low sound on a pass. The player keeps the gentle tone and the "wrong answer" tone.
4. `isSure` plays the hand out on a copy of the piles using only that player's cards. A call is made on reaching 2 cards and 1 card (`decl[i].n` tells them apart), and out of turn only from Not sure to Sure. A new host re-runs `autoCalls`, which corrects wrong manual calls left over from older pages.
5. Notices are `bubble(html, 'call'+seat)`; a newer one with the same key replaces the older. Sure and Not sure have different bells. `bellCheck` (the old "only 2 cards left" message) runs only under a host on an older page.
6. The larger center cards (A.3) also apply at 1–2 cards and stay through the finale, so the board does not resize.
7. Status: live (787b253), waiting for family feedback before Phase B. Not yet tried on real phones; check how the new sounds feel.

### Phase A.6 — admin (done, live)

Nothing here may slow down or break a game. Every stats and feedback write is fire-and-forget, errors ignored, and dates use server time (`ServerValue.TIMESTAMP`).

1. **Anonymous stats** at `stats/`. Players can add entries but never read, change or delete them. No names are stored, only the random `pid`.
   - `stats/tables/<code>`: `{at, v}` when a table is created.
   - `stats/rounds/<rid>/dealt`: `{at, code, round, n, humans, ai}`. `stats/rounds/<rid>/done`: `{at, ms, n, humans, ai, aiWon}`. `rid` is a push id the host makes at the deal and keeps in state (`S.rs = {id, r: round, at}`), so a host change mid-round or "New game" (round numbers restart) can't mix rounds up. A round dealt but never finished was abandoned.
   - `stats/players/<pid>`: `{at}` on the first visit. `stats/visits/<UTC day>/<pid>`: time of the first visit that day, used for returning players. Each phone writes each of these once (remembered in localStorage).
   - Rounds hosted by an older page aren't recorded. Table-created is written by the first host of a table with no state.
   - **Backfill** (button in admin.html, run once) into `stats/bf/`, kept apart from live stats: one entry per existing `t/<code>`, with its date (earliest chat or call time, otherwise the last update), round count and seated humans and AI. Seated humans' pids count as players. Older rounds have no dates or durations of their own, so they are dated by the table's last update.
2. **admin.html** in the repo root, one file. It uses Firebase Auth compat 10.14.1 and Google sign-in, and only Nikhil's account can read (enforced by the database rules, not the page).
   - Tables and rounds per day (last 30 days) and per week (last 12 weeks).
   - Unique players per day or week, split into new and returning (seen on an earlier day).
   - Average players per table (humans and AI), average round length, abandoned rounds.
   - Busiest hours of the day, in the admin's local time.
   - Active tables right now: someone online and a fresh host lease. Shows code, players, round and idle time.
   - Simple CSS bars, no chart library. "Exclude this device" stores the device's pid under `admin/me`; it leaves Nikhil out of player counts only (tables and rounds still count).
   - Loads everything once; Refresh, or coming back to the tab after a minute, loads again. Sign-in uses a popup, with a redirect fallback where popups are blocked.
3. **Feedback** button ⭐ in the header. A panel at the top has stars 1–5 (required), a message (up to 1000 characters) and an optional name.
   - Attached automatically: table code, a short device summary (e.g. "iPhone · Safari · 390×844", not the full user agent), page version (`VER`) and date.
   - Saved at `feedback/<push id>`. Players can create entries but cannot read, change or delete them.
   - admin.html has an inbox: newest first, unread count, mark as read (`admin/read/<id>`), delete.
4. **Cleanup:** tables with no `state.upd` for 30+ days and nobody online. A button in admin.html lists them, runs the backfill first so their stats are kept, then deletes after a confirm. The free Firebase plan has no scheduled server jobs.
5. **Rules** validate every stats and feedback write (see Architecture). Checked offline by `tests/rules.test.js` (84 cases).

### Phase A.7 — AI difficulty (done)

1. **Host table setting "AI level": Easy / Normal / Hard**, default Normal. It sits in the table settings in the lobby and on the end-of-round screen, changeable only between rounds like the other pace settings. Others see it in the settings line. Saved as `set.ai` (`'easy' | 'normal' | 'hard'`); older tables without it play Normal. A host on an older page ignores it and plays Normal.
2. **The AI sees only what a player at the table could see:** its own hand, the piles, cards left per player, the move history (plays and passes) and the Sure / Not-sure calls. The code is the self-contained `AI` block in `index.html` (`AI.pick(level, hand, aiView(i))`), so it cannot read other hands even by mistake. `tests/ai-sim.js` runs that same block. Plain names stay ("Aaji (AI)"); the level shows only in the settings.
3. **Easy:** a random legal card.
4. **Normal:** the original AI ("Classic") with human-like slips: 35% of its moves are a random legal card (`AI.OPT.slip`). The rate is calibrated with `node tests/ai-sim.js --calibrate` so Normal's points sit halfway between Easy and Hard. It was made weaker on purpose, so the three levels feel different; Hard can't get much stronger.
5. **Hard:** blocking-aware with tempo. For each legal card it weighs:
   - **Unlocks for others:** the cards that become playable and aren't in its own hand. Fewer is better. A and K unlock nothing. (The code can weigh this less at bigger tables, `un`; tuning set it to 0.)
   - **Tempo:** it prefers plays that start or advance a chain towards its own stuck cards, even ones several steps away, because others need turns to fill the gap. "Stuck" = not reachable with its own cards alone; cards it can reach alone count for little.
   - **Reserve:** "standalone" cards (ones that lead to none of its own cards) are kept as blockers and as later moves. It plays them only when nothing better is available or when going out. A card that blocks others is held as long as it has other legal plays.
   - **Sevens:** if it holds other cards in that suit, it opens the 7 early. The farther those cards are from 7 (A, 2, Q, K) and the higher their points, the more urgent. A lone 7 is kept as a blocker and in reserve, especially when an opponent is close to going out. It plays a lone 7 only when it's the only move or it is going out.
   - **Going out:** when it can go out on its own (the Sure test), it plays end cards first (A/K, or cards that unlock nothing for others) and the card that unlocks others last.
   - **Dumping:** it still sheds high-point cards when it risks being stuck, for example when it has few legal plays left or an opponent is down to 1–2 cards or Sure.
   - Weights (`HW`) are tuned for **fewest points left in hand**, the family's scoring (`OBJ=pts node tests/ai-sim.js --tune`): search on one set of deals, check on another. Tuning for wins overfit and was dropped. Separate weights for 6–8 players didn't hold up on fresh deals either.
6. **Who plays for an away or timed-out human:** always Classic (the original AI, no slips), whatever the table level, so a person isn't punished or helped. Classic can't be chosen as a table level.
7. **Simulation test** `tests/ai-sim.js` (node only, the same engine code as the page): thousands of rounds at 3–8 players.
   - Seats and levels are rotated so each level sits in every position.
   - It reports per level: win rate, average points per round, and a 95% confidence range.
   - It also runs head-to-head tables (Hard vs Normal only) and checks every move is legal (must play if you can).
   - Pass condition: Hard beats Normal and Normal beats Easy, with confidence ranges that don't overlap.
8. **Judge an AI on points left in hand as well as wins.** Lowest total leads, so a strategy that wins a bit more but gets caught with high cards is worse. `tests/ai-sim.js` reports, per level and per table size: win index, points left per round, points in rounds it didn't win, and points vs the table average. Compare levels only at the same tables, because blocking raises everyone's points.
9. **Results** with Normal at 35% slips (4000 rounds per table size, win index 1.00 = fair share, points = left in hand per round):
   - Mixed tables: Easy 0.77 / 12.40 pts, Normal 1.01 / 10.83, Hard 1.23 / 9.67.
   - Hard vs Normal: 1.08 / 10.32 vs 0.92 / 11.26. By table size: 3 players 8.86 vs 12.43 points; 4 players 9.12 vs 10.99; 5 players 9.96 vs 10.87; 6 players 10.37 vs 10.96; 7–8 players within 0.3.
   - Normal vs Easy: 1.14 / 9.36 vs 0.86 / 11.03.
   - History: the first, hand-set Hard won a little more than Classic but was left with as many points or more (more in rounds it didn't win), because it held blockers too long. Tuning for points fixed that. Hard vs Classic is about 1 point per round better at 3–4 players and even at 5–8.
   - **Lesson: the game leaves little room for skill beyond Normal, except at small tables.** Several other scoring designs and a Monte Carlo look-ahead (random deals of the unseen cards, played out with Normal) all landed within about ±4% of Normal overall. Expert should be judged mainly at 3–4 players, and against points as well as wins.

### Phase A.8 — a level per AI player (done)

- Each AI player keeps the level the AI level button showed when the host pressed "Add AI player" (`seat.lvl`). The host can pick Hard, add Aaji, pick Easy, add Kaka. The button is labeled "Level for the next AI player you add"; changing it doesn't change AI players already seated (remove and re-add to change one).
- The level shows on the AI tag in the lobby ("AI · Hard"); the non-host settings line no longer lists a level. Names stay plain.
- `lvlOf(seat)`: an AI with no `lvl` (added before A.8, by an older host, or a person who left mid-round) plays the table level `set.ai`, as before. A host on an older page ignores `lvl` and plays `set.ai` for everyone.

### Phase A.9 — match length and seat replacement (done)

**1. Game length (host table setting)**
- Options: **Open-ended** (default), **Rounds** 3 / 5 / 7 / 10, **Points limit** 100 / 150 / 200 / 300. Saved as `set.len = {t:'open'|'rounds'|'pts', v}`; missing means open-ended.
- A match starts when round 1 is dealt. From then on, Game length is locked (greyed out, with a note) until the match ends or the host starts a new game. Other settings work as today.
- Only finished rounds count. A round the host stops ("Stop round") doesn't count towards the length or the totals.
- Progress shows in the points line during play and on the end-of-round screen: "Round 3 of 5", or "Limit 150 · highest: Kaka 118". Open-ended shows nothing new.

**2. When a match ends**
- Rounds: after the last round. Points limit: after the round in which anyone reaches the limit. Lowest total wins in both.
- Tie for first: most rounds won, then fewer points in the last round. If still tied, one **sudden-death round**: everyone plays, the board says "Sudden death: Kaka vs Aaji", and the tied player with fewer points in that round wins. Repeat if still tied. Sudden-death points **don't change anyone's totals**; the round only decides first place.
- The host can end any match early ("End match", with a confirm). Fixed-length matches then show the standings marked **"Match ended early"**, with no champion and no fanfare. In open-ended games the same button is called **"End game"** and gives the normal champion finish, because that is the natural way an open game ends.
- An AI can win. It shows as the champion with its AI tag.

**3. End-of-round screen**
- Totals show this round's change: "87 (+23)", and "(+0 🏆)" for the round winner. Plus the progress line from 1.

**4. Game-over screen** (after the usual round show)
- A champion show: its own fanfare, confetti, and the champion's name large.
- A podium for 1st–3rd (🥇🥈🥉, AI tagged), then final standings for everyone: total, rounds won, average points per round and worst round (most points left in one round).
- Host buttons: **"Play again"** (same players, same settings, scores reset to 0; deals round 1 right away if every seated human is online, otherwise goes to the lobby) and **"Back to lobby"** (scores reset to 0; the host can change players and Game length). Others see "Waiting for the host".
- State: `S.fin = {at, how:'won'|'early', champ, order, tb}` while the game-over screen shows. It keeps `phase:'over'`, so older pages just see a normal round-end screen.

**5. Per-seat match record**
- Each seat carries `m = {w: rounds won, rp: [points per finished round]}`. It is used for the tie-break, average and worst round, and "returning player gets their points back". It is reset with the scores.

**6. Seat replacement during a match** (round 1 dealt, match not ended)
- **A player leaves** (Leave table): the AI takes over at once, as today, so the round goes on. The seat remembers who it was (`was = {k, name}`). The host gets a notice: "Aaji left — AI keeps her 87 points", with buttons to change that: **Keep points** (default, nothing to do), **Start at the highest total (118)**, or **End match and start a new game**.
- **A new person takes a seat:** "Take a seat" works during a match too. It sends a join request instead of seating them, and the host gets a prompt:
  - **Take over an AI seat** (one button per AI seat, e.g. "Take Aaji's seat (87 pts)", which inherits the points; default when there is one). Mid-round they get that seat's hand straight away.
  - **New seat at the highest total (118).** Only between rounds, because a new seat changes the deal. Mid-round it is queued and seated at the next deal.
  - **End match and start a new game.**
  - **Not now.**
  The person sees "Waiting for the host…" until the host answers.
- **End match and start a new game:** first the ended match's standings, marked "Match ended early" (no champion, no fanfare). Then the lobby with everyone at 0, including the newcomer.
- **A returning original player** (same `pid`, either `was` on an AI seat or a seat removed in the lobby during this match) gets their seat and points back automatically, with no prompt. Mid-round they get the hand back. Seats removed in the lobby during a match are kept in `S.gone[pid] = {name, score, m}` until the match ends.
- This applies to every match, open-ended included: any table past round 1 asks the host. Before round 1, and on the game-over screen, joining works as before.
- Someone watching mid-round can type their name (the name box stays visible for people without a seat) and tap **Ask to take a seat**.
- Ending a match (End match / End game, or "End match, new game" in a prompt) needs a second tap to confirm.

**State** (all optional, defaulted): `fr` finished rounds this match; `sd` sids in sudden death and `sdr` the round that was one; `mo` game-over snapshot `{id, r, how, tb, fr, len, rows}`; `asks` host prompts `{id, t:'left'|'join', sid | k, name}`; `wait` people seated at the next deal; `gone[pid]` seats removed mid-match; per seat `sid` (stable id) and `m`.

**7. Mixed versions**
- An older host ignores `set.len`, so no match ever ends (open-ended). New pages under an older host show no progress line.
- New pages also don't claim the host role away from a working older host; this is unchanged.
- Older pages under a new host see normal round-end screens and can't send seat requests mid-match. They can still join in the lobby.
- The old fields (`scores`, `round`, `lastPts`, `winner`) keep their meaning.

**8. Tests**
- A pure `matchEnd(S)` / tie-break function, checked in node on hand-made totals: rounds, limit, every tie-break step, and an AI champion.
- e2e:
  - a 3-round match played to the game-over screen;
  - a points-limit match with a forced endgame;
  - the length lock;
  - End match early;
  - leave → AI inherits, then the original player returns;
  - newcomer prompt with all three choices;
  - Play again and Back to lobby;
  - the mixed test against the A.8 page.

### Phase A.10 — custom length, remembered settings, settings screen, update banner (done)

**1. Custom game length**
- Next to the presets: **Custom rounds** (1–50) and **Custom points limit** (50–1000). Picking one shows a number box with − / + (rounds step 1; points step 10, and holding the button repeats). Typed values are clamped to the range. Changes are sent after a short pause, so tapping + doesn't write on every tap.
- `set.len` stays `{t, v}`; the host now checks the range instead of the preset list. An A.9 host ignores a custom length and plays open-ended.
- Next to any points limit: **"≈ N rounds with 4 players"**. Players can't read `stats/`, and stats don't record points per round, so the estimate comes from a table built by `tests/ai-sim.js` (`--estimate`): for 3–8 players, the median number of rounds until someone reaches the limit, for limits 50–1000. The page interpolates. It can be replaced with family numbers once per-round points are recorded (with the Reach / Concurrency rules update).

**2. The host's settings are remembered** (per device, in localStorage `sl.set`)
- Every settings change the host makes is saved. A new table this phone starts begins with those settings. A first-time host gets the defaults (hints on, AI Normal, 2 s, 30 s timer, open-ended).
- Saved: hints, players can change hints, AI level (for the next AI added), AI think time, turn timer, game length. Values are checked on load; anything unknown falls back to the default.

**3. Settings are easier to find**
- **"Set up your table"** screen when a host starts a new table, before the lobby. Each setting has a one-line explanation:
  - game length;
  - hints;
  - level for AI players you add;
  - AI think time (with a note that it only matters with AI players);
  - turn timer;
  - players can change hints.
  It ends with **"Next: invite players"**, which opens the lobby with the invite box. It shows once per new table (remembered on the phone). Anyone who opens the link meanwhile sees the lobby, which says the host is setting up.
- **Settings summary line** at the top of the lobby and the end-of-round screen, for everyone: "⚙ Hints off · AI Hard · 30 s timer · 5 rounds". The AI part shows the seated AI players' level ("AI Hard", or "AI mixed"); it is left out when there are no AI players. The host gets an **Edit** link next to it.
- **⚙ in the header for everyone, any time.** It opens a panel at the top (like ⭐ feedback):
  - **My settings** for every player, saved on the phone: hints (On / Off / Table, only when the host lets players change hints; otherwise it says what the table uses), sound (same as 🔊, which stays in the header) and vibration (new, `sl.vib`, default on).
  - The host sees **Table settings** above their own. Locked settings are greyed out with a short reason:
    - game length: "Locked until this match ends";
    - AI level, think time and timer during a round: "Change between rounds".
- The table settings block lives only in the ⚙ panel (and on the setup screen). The lobby and end-of-round screens show the summary + Edit instead. The 💡 buttons (players' hints in the turn bar, the host's Hint settings during play) are replaced by ⚙.

**4. "New version available" banner for the host**
- The host's page checks for a newer version: on becoming host, at the end of each round, and every 5 minutes in the lobby. It fetches `index.html` with a cache-busting query and reads `VER` from it, so no new file is needed.
- If the live version is newer, the host sees a banner just above the emoji line (so it never covers the header buttons), between rounds only (lobby, end-of-round, game-over), never mid-round: **"New version available — tap to reload"**.
- The tap reloads with `?t=<code>&v=<new VER>`, which gets past GitHub Pages' 10-minute cache. The table link stays the same (the invite box never shows `v`). The host reclaims the table on reload, as today. Scores are safe: the state is in Firebase.
- Presence also carries `ver`, so the banner can add: "Kaka and Tai are on an older page — ask them to reload."

**State and storage:** `setup` (the host is on the setup screen; others see "setting up"); presence `ver`. On the phone: `sl.set` (host's settings), `sl.setup.<code>` (setup screen pending), `sl.vib`. The subtitle in the header is hidden below 440 px to make room for ⚙.

**5. Tests**
- e2e: setup screen → lobby; custom rounds and points with −/+ and typing (clamped); the estimate shows and changes with player count; settings remembered for the next table; ⚙ panel with locked rows mid-round; summary line for players; the update banner when the served page has a newer `VER`, not shown mid-round; the mixed test against the A.9 page.
- `tests/ai-sim.js --estimate` prints the table that goes into `index.html`.

### Phase A.11 — A.10 follow-ups: a level per AI player, limit-bust tease (done)

`VER='A.11'`: live A.10 pages only recognise versions written as `A.<number>` in the update check, so a follow-up still needs the next number.

**1. AI level per AI player**
- Next to **Add AI player**, always visible: radio buttons **Easy · Normal · Hard** (one is always on), with a one-line explanation. Pick a level, then Add AI player seats an AI at that level (`seat.lvl`). The level stays picked for the next AI and is remembered on the phone (`set.ai`, `sl.set`).
- ~~Each AI row has its own level buttons~~ Removed in A.12: an AI's level is fixed once added. Everyone sees the "AI · Hard" tag.
- AI level is gone from the setup screen and the ⚙ table settings. AI think time stays.
- Summary line: "AI: Easy, Hard" (levels in Easy → Hard order); left out without AI players.
- The AI that takes over a leaver's seat plays **Normal** (changeable between rounds). Away or timed-out people still get Classic.
- `set.ai` is still written, as the last level picked, so an older host plays something sensible. A.8–A.10 hosts honour `seat.lvl`.

**2. Limit-bust tease** (points-limit matches only)
- A player busts when their total crosses the limit in this round (below before, at or above after). The host stores it at the round end (`S.bust`). Sudden-death rounds never set it (totals don't change).
- Text: "💥 Kaka busted the limit — 152 points! 😜"; several: "💥 Kaka and Tai busted the limit — 152 and 160 points! 😜"; on the buster's own phone "You" / "you".
- Round show: 💥 on the buster's row; after the last reveal a big banner with a bounce and a comic "boing" (synthesized, respects 🔊; no bounce with reduced motion), then the champion show as usual. The show stays open 11 s instead of 9.
- **Totals in the round show** (every match type): each revealed row reads "+13 pts · 103 total", the winner's line "First one out — 0 points · 63 total"; in a points-limit match the winner's line adds "Limit 100" and totals at or over the limit are red. Sudden-death rounds show no totals (they don't change).
- End-of-round screen (a tie leading to sudden death) and the final standings: the tease as a caption, and 💥 next to the buster's name.
- An older host doesn't write `bust`, so there's no tease under it.

**Tests:** e2e `game` (picker, levels, change in the lobby and on the end-of-round screen, none during play, no tease in open-ended), `seats` (leaver's seat plays Normal), `settings` (no AI level in setup, "AI: Easy, Hard", last level pre-selected on the next table), `match` (one buster with show, banner, caption and 💥; two busters; none in a rounds match), `mixed` against the A.10 page (64fa9a8).

### Phase A.12 — AI seat changes during a match (done)

An AI's level can't change mid-match. Removing or adding an AI during a match (round 1 dealt, match not over; in the lobby via "Change players") works like a person leaving or joining (A.9). Before round 1 and after the match ends, Add and Remove are immediate, as before.

1. **Remove on an AI** asks the host (a prompt in the `#ask` box, kept on the host's phone only, `hq`): "Aaji has 40 points (1st)". Choices:
   - **New AI · Easy / Normal / Hard**: a new AI (new name, chosen level) takes the seat and keeps its points and record (same `sid`, so sudden death and a leaver's `was` still work);
   - **Remove only**: the match goes on without it; its points leave with it and it isn't in the final standings. With fewer than 3 left the prompt says "Only 2 players left — add someone to keep playing" (Deal stays off, as before);
   - **End match, new game** (second tap to confirm): standings marked "Match ended early" including the AI, then the AI is gone and everyone starts at 0;
   - **Cancel**.
2. **Add AI player** asks: **Add at the highest total (118)** (level from the radio buttons), **End match, new game** (the new AI is seated for the new game), or **Cancel**.
3. A removed player in a pending sudden death drops out of it; if one tied player is left, they win first place (`tb:'sd'`).
4. The per-row level buttons from A.11 are gone; levels are picked only next to Add AI player or in the Replace prompt.
5. `VER='A.12'`. Tests: e2e `aiseats` (every choice, the too-few note, Cancel, sudden-death removal, immediate add/remove outside a match); `mixed` against the A.11 page (36a65bb).

### Phase A.13 — the creator keeps the table; 😈 (done)

**Bug (seen twice):** the host opened a table, switched to WhatsApp, came back to a lobby with no Deal button, only Start my own table / Leave table. Cause: the backgrounded phone dropped its connection, the host lease was removed (onDisconnect), and the one other player took over as host at once. Back on the page the creator was a normal player ("Waiting for Kaka to deal"), and nothing explained it. The other person had the Deal button, greyed out with 2 players.

1. **The creator gets the table back** (`S.owner`): once the creator has been back for 10 s, the stand-in hands the lease over, in the lobby, on the end-of-round and game-over screens, never mid-round (then at the end of the round). Leaving the table on purpose clears `owner`.
2. **It's explained:** the stand-in gets a toast and "Host: You, for now — Asha's phone went quiet. The table goes back to Asha as soon as Asha is back." The creator sees "Host: Kaka, while you were away. You'll get the table back in a moment" (or "at the end of this round"), also mid-round.
3. **The lobby waits longer:** others take over after 90 s there instead of 20 s, so quick WhatsApp trips cause no switch. The "host stepped away" status line says so. Mid-round stays 20 s (immediate when the lease is empty, as before).
4. **"Host: <name>"** is always shown in the lobby and on the end-of-round screen.
5. The setup screen and the hidden invite box only apply to the creator, not a stand-in.
6. Emoji bar: 😈 replaces 🔥 (🔥 is still accepted from older pages, `EMOK`).
7. Tests: e2e `takeover` (the fake Firebase can now put a phone `away` (frozen page, connection dropped) and bring it `back`): a 40 s trip in the lobby causes no switch; a 100+ s trip gives Kaka the table, then it comes back to the creator with the Deal button; mid-round Kaka stands in and hands back only after the round. `mixed` against the A.12 page (9755ec1). `VER='A.13'`.

### Phase A.14 — admin Day view (done)

**Goal:** in admin.html, pick a date (default today, the admin's time zone) and see every table active that day; click a table for its round-by-round timeline and its current state, read-only. The daily Activity charts open that day when a bar is clicked. All times in the admin's local time.

**1. What's recorded today, and the gap**
- `stats/tables` (created), `stats/rounds` (dealt and finished: time, players, humans/AI, duration, AI won) and each table's current `state`.
- Not recorded: who won each round with the points, match results after the game-over screen is gone, and host changes.
- **New: a per-table event log `t/<code>/log/<push id>`**, written by the host, fire-and-forget, server time:
  - `{e:'host', name, why}`, where `why` is `new` (created the table), `standin` (took over from the creator), `back` (the creator got it back) or `claim` (anything else, e.g. a reload or the creator gone);
  - `{e:'deal', r, sd, s:[names], ai}`;
  - `{e:'round', r, sd, ms, w:winner name, n:[names], p:[points], t:[totals]}`;
  - `{e:'match', how, len, fr, champ, bot, tb}`;
  - `{e:'reset'}` for a new game.
- It sits outside `state`, so it doesn't make every move's write bigger. Players' phones never read it. `t/$code` is already open, so the rules don't change. Cleanup deletes it with the table. Older pages don't write it; their rows say "not recorded".

**2. Day view** (new panel in admin.html, after Activity)
- Date box (default today), ‹ previous / next › day.
- A table counts as active that day if it was created, dealt or finished a round, logged an event or saved state (`upd`, chat) that day.
- One row per table:
  - code (link opens the table, as in Active tables), created time;
  - rounds dealt / finished that day;
  - players (count, people vs AI);
  - round times (average; each one in the detail);
  - match: length and result if it ended that day ("5 rounds · Kaka won", "Limit 150 · ended early"), or progress if still going;
  - host changes that day (a host reclaiming after a reload doesn't count).
- **Clicking a row** opens the detail under it:
  - timeline of that day (created, host changes with the reason, each round dealt and finished with duration, winner and points, match end, new game);
  - current state, read-only: phase and round, scores (name, AI level, total, rounds won), settings line (hints, timer, AI think time, game length), host now, creator, last update.
- Rounds from `stats/rounds` without a log entry (older hosts) still show, with duration and "AI won" but no winner name.

**3. Clickable charts:** in the Last 30 days view, each day's bar in the three Activity charts opens that day in the Day view (also by keyboard).

**4. Tests:** e2e `admin` (seeded stats and logs: rows, counts, local times, detail, chart click, date box, escaping); `game` (the host writes host, deal, round and reset log entries); `match` (the match entry). `mixed` against the A.13 page (d633ba3). `VER='A.14'`.

**As built:** the opened table's detail shows under the day's table, not inside it; below 640 px each table is a small card. Starting a table doesn't count as a host change. Firebase may return the logged lists as numbered objects; admin.html reads both. While testing, the `game` test's "host leaves mid-round" step timed out now and then: if Kaka took over before the test wrote its prepared endgame, the whole round had to be played, which didn't fit in 60 s. That step now has the normal time limit.

### Phase A.15 — modules and readability (done, not yet pushed)

**Goal:** behaviour-neutral. index.html (116 KB, one dense script) split into native ES modules (engine / sync / ui / styles) and made readable. No gameplay, UI or data-format changes. Commits, each passing every check:
- step 0 (tests only): 6a954a7, 9300be2;
- a1 (CSS moved verbatim): 02ed9bd;
- a2 (CSS formatted): 01ebb56;
- b1 (script moved verbatim to `js/app.js`): d59a485;
- b2 (engine): 49ac619;
- c (sync): de7861f;
- d (UI): 8202349;
- e (admin): 5034c0a;
- f (docs and finish): see the changelog.

**Proof it changes nothing.** Before any change: `git tag a14-baseline`, then the baseline was recorded from the A.14 page. After every step:
- the rules tests (84) and every e2e scenario (153 checks), including both mixed-version directions (an A.14 host with two new players, a new host with two A.14 players);
- the replay: a seeded, frozen-clock AI match. All 176 state writes are identical to A.14's, including every random draw and timestamp;
- the 9 screenshots (lobby, setup, ⚙ panel, turn with hints on and off, PASS stamp, round show, champion, admin Day view): identical;
- `ai-sim`: byte-identical for the fixed seeds, plus `--estimate` at the end;
- the escaping test (`xss`) and lint.

**What isn't byte-identical (all harmless):**
- **Key order in the stored JSON string.** A.14 never compares stored strings; every page parses them.
- **AI player ids** (`'bot' + time`) use the server-corrected clock instead of the phone's raw clock. They only need to be unique.
- **The update check's version marker** is now an HTML comment in index.html.

**Not possible as separate verbatim commits:** steps c and d. That code shares mutable variables with the page, which ES modules can't share. The whole script had already moved verbatim in b1, and each later step is held to identical replay, screens and simulator output instead.

### Phase B — cards and players

5. Player icon: last card played, cards left and a proportional mini fan.
6. Own hand as a traditional fan, grouped by suit. First tap lifts a card, a second tap on it plays it.

### Phase C — landscape table

7. Wide screens (phone sideways, iPad, laptop) get a poker-style table with seats around the edge, built from Phase B components. Upright phones keep the current layout. Web pages can't lock orientation.

### Phase D — music

8. Optional background music, off by default, with a mute toggle. Only royalty-free audio (e.g. a Pixabay track Nikhil adds to the repo) or synthesized via Web Audio. Never copyrighted songs.

### Later (not now)

- **Match stats** (matches played, length chosen, ended early, champion human/AI): added together with the Reach / Concurrency admin work, so the Firebase rules change only once.

9. **Host keys:** control who can start tables, and a master pause switch.
10. **Expert AI level** (after Hard is validated): opponent modelling from public information only, never other players' hands.
   - A pass is certain evidence that the player holds none of the playable cards at that moment.
   - It counts unseen cards, and treats which suits a player opens or extends as soft evidence.
   - It uses Sure / Not-sure calls and cards left to block whoever is closest to going out.
   - Expert joins the simulated tournament and must beat Hard there before it ships.

## Changelog

Newest first. Add an entry after every change.

- 2026-12-05: Modulepreload for faster first load (60fb457): index.html and admin.html list every module they load as `<link rel="modulepreload">` with the same `?v=`; `tests/lint.js` checks each list equals the page's import graph (`--fix-preloads` rewrites them). Behavior-neutral.
- 2026-12-05: Game-module interface (behavior-neutral) (95a1164): `js/engine/game.js` interface; Badam 7 in `js/games/badam7/` (rules, AI, module, piles view); the engine and UI game-agnostic; the table's game id at `t/<code>/game` (missing = badam7). Replay, screenshots and ai-sim identical; ARCHITECTURE.md documents the interface with a trick-taking sketch.
- 2026-12-05: Phase A.15 (9b7cc7f, not yet pushed): index.html split into native ES modules (`styles.css`, `js/model`, `js/engine`, `js/sync`, `js/ui`, `js/main.js`, `js/admin/admin.js`), readable with JSDoc and `// @ts-check`; one stored-key ↔ readable-name mapping (`js/model/schema.js`); pure engine (clock, random and side effects passed in); admin on the shared modules; ARCHITECTURE.md. New checks: `replay`, `shots`, `xss` scenarios, `tests/compare.js`, `tests/lint.js`, `tests/check.sh`; mixed tests both ways with two players. Replay states, screenshots and ai-sim output identical to A.14. Tag `a14-baseline` = the last single-file release.
- 2026-12-04: Phase A.14 (240be16): admin Day view (pick a date; every table active that day with created time, rounds, players, round times, match result, host changes; click for the timeline and current state); daily Activity bars open that day; the host writes a per-table event log `t/<code>/log`.
- 2026-12-04: Phase A.14 (admin Day view, per-table event log) planned.
- 2026-12-04: Phase A.13 (1b2507b): fixes the missing Deal button after the host switches apps: the creator gets the table back, the lobby waits 90 s before another player takes over, "Host: <name>" line and stand-in explanations; 😈 replaces 🔥. e2e `takeover`.
- 2026-12-01: Phase A.12 (87c2021): AI seat changes mid-match ask the host (replace keeping the points / remove only / end match; add at the highest total / end match); no level changes on existing AIs; `aiseats` e2e scenario.
- 2026-12-01: A.11 follow-up (349ddf2): totals (and the limit) in the round show; AI levels as always-visible radio buttons next to Add AI player and on each AI row.
- 2026-12-01: Phase A.11 (10d012b): level picked per AI player when adding it, changeable by tapping its tag in the lobby and on the end-of-round screen; AI level removed from the table settings; summary shows "AI: Easy, Hard"; a leaver's seat plays Normal; 💥 limit-bust tease in points-limit matches. `mixed` now uses the A.10 page (64fa9a8).
- 2026-11-30: Phase A.10 (64fa9a8): custom rounds and points limit with −/+ and a rounds estimate, host settings remembered per phone, "Set up your table" screen, settings summary line, ⚙ panel (My settings for everyone incl. vibration, table settings for the host, locked rows with reasons), 💡 buttons replaced by ⚙, update banner for the host and old-page notice. `ai-sim.js --estimate`; e2e `settings` scenario; `mixed` now uses the A.9 page (b7f3448).
- 2026-11-30: Phase A.10 (custom length, remembered settings, settings screen, update banner) planned.

- 2026-11-30: Phase A.9 (b7f3448): game length setting, progress line, tie-breaks and sudden death, champion show, podium and final standings, Play again / Back to lobby, host prompts for seat changes, returning players get their seat and points back. People watching mid-round can type a name. e2e: new `match` and `seats` scenarios; `mixed` now uses the A.8 page (240c4e5).
- 2026-11-30: Phase A.9 (match length and seat replacement) planned.

- 2026-11-30: Phase A.8 (6cd2a2c): each AI player keeps the level chosen when it was added (`seat.lvl`), shown as "AI · Hard" in the lobby. The e2e mixed test now uses the A.7 page (af7720f) as the previous release.

- 2026-11-30: Normal AI now slips on 35% of moves (04d1dff) (calibrated to sit halfway between Easy and Hard); the original AI is kept as "Classic" for standing in for away or timed-out people. `tests/ai-sim.js --calibrate` added.
- 2026-11-30: Hard AI re-tuned for fewest points left (b39d95f); `tests/ai-sim.js` now reports points left per round, points when not winning, and a per-table-size breakdown, and checks Hard isn't left with more points than Normal.
- 2026-11-30: Phase A.7 (14860dc): AI level setting (Easy / Normal / Hard), Hard AI, `tests/ai-sim.js` tournament. The e2e tests now treat the A.6 page as the previous release.
- 2026-11-30: Phase A.7 (AI difficulty) planned; Expert AI added as a later item.
- 2026-11-30: admin.html: the AI-win and round-time tiles say how many recorded rounds they are based on and since when (backfilled rounds have no winner or duration).
- 2026-11-30: Rules published in the Firebase console and checked from outside: strangers can't read or change stats, feedback or admin data, junk writes are refused, tables still work.
- 2026-11-30: Phase A.6 (046764b): anonymous stats, ⭐ feedback, admin.html (Google sign-in, charts, active tables, inbox, backfill, cleanup), validated rules in `database.rules.json`, tests in `tests/`. The copy of this file outside the repo was removed.
- 2026-11-30: Phase A.6 (admin) planned. Changelog and the Host keys roadmap item added.
- 2026-11-25: CLAUDE.md now lists the state fields, how each phone renders, test tips and the mixed-version rules.
- 2026-11-25: Phase A.5 (787b253): automatic Sure / Not sure calls, out-of-turn "now SURE", one notice per player, soft sounds for others' moves.
- 2026-11-25: Phase A.4 (d1ac520): reactions fly from the sender's chip with a trail and name. Fixes reactions that didn't show.
- 2026-11-25: Phase A.3 (cf9daf1): moves settle before the next turn, slow finale, one-tap emoji line.
- 2026-11-25: Phase A.2 (cde9116): bigger pile cards, chat in the header, mute button, 30 s timer, play and pass tones.
- 2026-11-25: Phase A.1 (cdcb1a8–69564e5): player chips around the felt replace the turn banner, unmistakable "your turn", "Players can change hints" setting, AI goes out after 1 s.
- 2026-11-24: Phase A (1327573–80d4bca): table settings, hints, manual Pass, turn timer, PASS stamp, turn banner, end-of-round show.
- 2026-11-24: Baseline (9bec456). Earlier versions: 4e65aa5–8020e41.

## Working rules

- After every change, add an entry to the Changelog (date, what changed, commit).

- Escape all player-supplied text (names, chat) before putting it into HTML.
- Keep the old state readable: add new state fields with defaults, because tables in progress may hold the older shape.
- **Test locally before pushing.** The tests live in `tests/` (run `npm i` there once; needs Google Chrome):
  - `node tests/rules.test.js`: the rules, offline, with targaryen.
  - `node tests/ai-sim.js --estimate`: the rounds-per-points-limit table (`ROUNDS_ESTIMATE` in `js/model/settings.js`); rerun it if the AI changes.
  - `node tests/ai-sim.js [rounds]`: AI tournament (Easy / Normal / Hard), about 6 s; exits 1 if the levels aren't clearly ordered or an AI move is illegal. Keep the default 4000 rounds per table size: Hard's lead is small, and fewer rounds can't separate it from Normal.
  - `sh tests/check.sh [--estimate]`: everything below in one go (about 10 minutes): the rules, every e2e scenario, `compare.js` and `lint.js`. Run it after every change.
  - `node tests/lint.js`: module checks: every `?v=` matches the version, ES2020 syntax, engine purity, `// @ts-check` and JSDoc on every top-level function, Prettier formatting, TypeScript JSDoc types.
  - `node tests/compare.js [save] [--estimate]`: compares this run's outputs with `tests/out/baseline/`:
    - the replay's states, parsed (key order ignored);
    - the 9 screenshots, pixel by pixel (16+ changed pixels in a 16×16 area count; scattered anti-aliasing and gradient dithering don't);
    - the `ai-sim` output, byte for byte.
    `save` records a new baseline. Re-record it from the previous release when a change is meant to look or behave differently.
  - `node tests/e2e.js [game feedback admin match seats aiseats takeover settings mixed replay shots xss]`: real pages in Chrome against `tests/fakefb.js`, a fake Firebase in node that checks every read and write against `database.rules.json`. `mixed` plays the previous page (from git) against the new one, both directions with two players each; update its commit in `e2e.js` after each release. `replay` plays a seeded 3-round AI match with a frozen clock and records every state write. `shots` captures 9 screens at 390×844. `xss` checks player-typed text on every screen stays text. At most 4 scenarios run at once (`E2E_JOBS`), and `DEBUG=1` shows the pages' console errors. Screenshots go to `tests/out/`.
  - Firebase's own emulator needs Java, which isn't installed.
- Test tips: cards bob, so use real pointer taps in automated tests. Card codes are `13S`, not `KS`. Deals are random, so rerun a test that missed a branch. Check 3 and 8 players on short (640 px) and tall (844 px) screens, and reduced motion.
- **Mixed versions:** some phones will still have the previous page. Test a new host with an old page and an old host with a new page (`e2e.js mixed`). Keep writing old fields that older pages read.
- After pushing, check that the live page matches the repo, then ask everyone to reload, host first.
- GitHub Pages lets browsers keep a page for up to 10 minutes (`max-age=600`), so a normal reload right after a push can still show the old page. Tell people to wait 10 minutes, press ⌘⇧R on a laptop, or add `?v=2` to the link.
- After pushing, ask Nikhil to test a real game with family before starting the next phase.
