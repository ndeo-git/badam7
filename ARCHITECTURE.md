# Satti Lavani — architecture

How the game page and the admin page are put together (since Phase A.15). For the rules, the roadmap and the
working rules, see CLAUDE.md.

## Principles

- **No build step.** Native ES modules, loaded straight from GitHub Pages. What's in the repo is what runs.
- **One version for a whole page.** Every file is loaded with `?v=<version>` (`styles.css?v=A.15`,
  `js/main.js?v=A.15`, and every `import` inside the modules). A phone always gets one matching set, never a mix of
  old and new files. `tests/lint.js` checks that all of them agree with the `VER='…'` marker in index.html.
- **Host-authoritative.** One phone (the host) runs the engine and writes the state; everyone else draws it and
  sends requests.
- **The engine is pure.** No DOM, no Firebase, no `Date.now()`, no `Math.random()`. Time, random numbers and side
  effects come in through an `env` object, so the engine runs the same in the browser, in Node tests
  (`tests/ai-sim.js`) and, later, on a server or in an app.
- **Stored keys never change.** Firebase holds short keys (`mv`, `rs`, `k` …) that older pages read and write. The
  code uses readable names; `js/model/schema.js` is the one place that translates (see below).
- **Readable code.** Every file opens with what it does, what it depends on and what must never go in it. Every
  function has JSDoc saying why. Prettier formats, TypeScript checks the JSDoc types (`// @ts-check`), both dev-only.

## Files

```
index.html              markup only; loads styles.css, the Firebase compat <script>s (CDN) and js/main.js
styles.css              every style of the game page (rule order matters: a later rule wins); spacing tokens
                        (--sp-1…--sp-5, --tap) and button roles (b-secondary, b-share, b-quiet, b-icon) since A.18
admin.html              the admin page: markup and its styles; loads js/admin/admin.js
js/version.js           VERSION ('A.15') and PAGE_PROTOCOL (presence `v`)
js/storage.js           localStorage with errors ignored; the list of keys the phone remembers
js/session.js           this phone's view of the table (one shared object: my id, the state I draw, host or not …)
js/main.js              the game page's entry point: reads the Firebase global once, wires everything, opens the table

js/model/schema.js      JSDoc types (GameState, Seat, Move, Settings …) and the stored-key ↔ readable-name mapping
js/model/settings.js    defaults, allowed values, game length, the rounds estimate

js/engine/game.js       the game-module interface (types only)
js/engine/cards.js      playing cards for every game: codes, suits, ranks, labels, the 52-card deck, shuffling
js/engine/round.js      a round for any game: dealing, playing, passing, turns, history, when the host moves for a player
js/engine/match.js      round end and scoring totals, game length, standings, tie-breaks, sudden death, seats, prompts
js/engine/actions.js    player requests and host controls, validated; taking over as host; a new table

js/games/index.js       the games by id (GAMES, gameFor); tables without t/<code>/game are 'badam7'
js/games/badam7/index.js  Badam 7 as a game module: deal, legal moves, play, round winner and points, Sure calls
js/games/badam7/rules.js  piles, which card fits, how a pile grows, card points, "can go out alone"
js/games/badam7/ai.js     Easy / Normal / Hard / Expert (public Hard) / Classic; what an AI may see
js/games/badam7/expert.js Expert: the Monte Carlo search (deals consistent with passes and calls); 3–5 players
js/games/badam7/expert-policy.js  Expert's card numbers 0–51 and the imagined players' quick move score
js/games/badam7/view.js   the four suit piles in the middle of the table

js/sync/firebase.js     the Firebase connection and the server clock
js/sync/table.js        t/<code>: the state string, presence, the actions queue
js/sync/host.js         the host lease rules and their timings, as plain functions
js/sync/access.js       who may start a table (A.24): the master pause and host keys (cfg/, this browser's key)
js/sync/stats.js        stats, the per-table event log, feedback (paths and payloads, shared with admin)
js/sync/updates.js      "New version available"
js/sync/usage.js        the host's measurements (A.23): each round's state writes and downloads, the 5-minute slot
js/sync/connection.js   this phone at a table: following the state, sending requests; as host, running the engine

js/ui/dom.js            element lookup, escaping, toast, bubbles, vibration
js/ui/sound.js          every sound (Web Audio), the 🔊 button
js/ui/view.js           what the screens need to know about the state (read-only): my seat, names, progress …
js/ui/board.js          piles, player chips, hand, turn bar, countdown, fly-in, PASS stamp
js/ui/show.js           the end-of-round show and the champion show
js/ui/settings-panel.js the ⚙ panel, the setup screen, the lobby's folding Settings, the game-length choices
js/ui/social.js         reactions, Sure / Not-sure notices, the host's seat prompts, update banner
js/ui/gameview.js       the game view in a round (A.25): the table at the top; the only automatic scroll in a round (my turn, Play now, Send on my turn, a deal)
js/ui/chat.js           table chat (A.25): the newest message in a bubble at its seat (or a line at the top), the chat section under the hand
                        (messages, phrases, "Type a message…"), typing mode (the input above the keyboard)
js/ui/feedback.js       the 📝 Feedback panel and the "Enjoying the app?" card (round end, match end)
js/ui/watchers.js       who's watching and joining (A.21): the 👀 chip and popup, the host's ✋ join badge and list, join notices and alerts
js/ui/render.js         render(): the whole screen, the middle panels (lobby's Players card, scores, standings) and
                        the bar above the emoji line with whatever moves the game forward (#go, A.18)
js/ui/game-views.js     each game's drawing for the middle of the table, by game id
js/ui/controls.js       every tap, key and form (one delegated click handler; no inline handlers)

js/admin/admin.js       the admin page (stats, reach, connections, bandwidth, matches, Day view, active tables, inbox, upkeep)
js/admin/measures.js    the numbers behind admin's A.23 panels (no DOM): reach by creator and circle, daily peaks and
                        their compaction, bandwidth per round, match stats
js/package.json         {"type": "module"} so Node tests can load the modules; browsers never fetch it
```

## Who may depend on whom

```
            model  ◄──────────────┐
              ▲                   │
engine ───────┘                   │
  ▲   (a game module comes in env.game; the engine never imports a game)
games/<id> ──► engine/cards, model
  ▲                               │
sync  (Firebase; no DOM) ─────────┤
  ▲     ▲                         │
  │     └── ui (DOM; never writes Firebase itself) ── session, storage
main ──► everything (wiring only)
admin ──► model, sync/firebase, sync/table, sync/stats, ui/dom
```

- **engine**, **model** and each game's rules (`js/games/<id>/`, except its `view.js`) import only each other. `tests/lint.js` refuses DOM, Firebase, storage, timers, `Date.now`
  and `Math.random` in them.
- **sync** never draws. It reaches the screen through `screen` hooks in `connection.js` (render, toast, netStatus,
  showInvite, showClosed, presenceChanged), which `main.js` fills in.
- **ui** asks sync to do things (`sendRequest`, `hostControl`, `rename`, `leaveTable` …) and draws from
  `session.gameState`.
- The engine talks back through `env.emit(event)`: `roundDealt` and `roundFinished` (stats), `log` (event log),
  `notice` (a toast) and `settingsChanged` (remember the host's settings). `connection.js` performs each one at once,
  in order. The order matters: Firebase push ids draw random numbers.

## Game modules (multi-game)

The engine runs any game that implements `GameModule` (`js/engine/game.js`). A table stores its game id at
`t/<code>/game`, written once by the table's first host.

- **No id:** the table is Badam 7. That covers every table from before the interface.
- **An id this page doesn't know** (a game added by a newer page): the page is never played as another game.
  - Opening the table reads the id before anything else.
  - The page shows "This table uses a newer game. Please reload to update." with a Reload button, which reloads past
    the cache.
  - It never joins, takes the lease, announces presence or writes anything, not even its first-visit stats
    (`tests/e2e.js newergame`).
  - Pages from before the interface (A.14) don't read the id at all. They'd treat such a table as Badam 7, so a new
    game should only ship once those pages are gone, or with a protocol bump.

| Hook | What the game decides | Badam 7 |
|---|---|---|
| `players` | how many seats can deal | 3–8 |
| `newDeck(random)` / `dealHands(deck, n)` | the deck, the deal | 52 cards, round-robin |
| `firstTurn(state)` / `openingText(state)` | who leads, the deal line | holder of 7♥, " opens with 7♥" |
| `clearBoard(state)` | its own table | empty piles, 7♥ still to open |
| `legalMoves(state, seat)` | what may be played (empty = pass) | fits a pile |
| `playCard(state, seat, card)` | take the card from the hand and place it | onto its pile |
| `nextSeat(state, seat)` (optional) | who plays next | the next seat (default) |
| `roundWinner(state, seat)` | whether the play ended the round | the player who went out |
| `roundPoints(state)` | each seat's points for the round (lowest total leads) | cards left, face value |
| `updateCalls(state, env)` | game notices that follow from the state | Sure / Not sure |
| `ai.pick(style, state, seat, random, now)` | the AI's card, from what the seat may see (`now`: the host's clock, for a time budget) | Easy / Normal / Hard / Expert / Classic |
| `settings` | the game's own settings | none yet |

The engine owns everything else: turns and the move history, the settle time, passing, the timer and away players,
round and match scoring totals, game length, standings and tie-breaks, sudden death, seats and prompts, and the AI
framework (levels per AI player, Classic standing in for away people). The UI is shared too. Each game adds only
its middle-of-the-table drawing (`js/games/<id>/view.js`, listed in `js/ui/game-views.js`).

**Still Badam-7-flavoured, to generalise when the second game comes:**
- the Sure / Not-sure wording on chips and in notices;
- the "cards left in hand" panel on the round-end screen;
- the AI-level descriptions;
- the state fields `piles`, `isFirstMove` and `calls` live in the shared state shape (a game's own fields can be
  added the same way, with defaults).

### Sketch: a trick-taking game (5-3-2, 7-8)

5-3-2 is for exactly 3 players, 7-8 for exactly 2. Both have trump, follow suit, a target number of tricks, and
over/under carrying into the next round. As a module in `js/games/532/`:
- `players: {min: 3, max: 3}`; `newDeck` builds the game's deck (fewer than 52 cards) and shuffles it;
  `dealHands` deals the game's hand sizes.
- New state fields, with defaults: `trump`, `trick` (the cards on the table this trick), `tricksWon` per seat,
  `targets` per seat, and `carry` (over/under from the last round). Map them in `schema.js` like any field.
- `firstTurn`: the dealer's left (or whoever the game says), after trump is chosen. Choosing trump is an extra
  request type, validated in the module.
- `legalMoves`: follow the led suit if you can, otherwise anything. Never empty, so nobody passes.
- `playCard`: adds the card to `trick`. When the trick is complete, the module scores it and clears `trick`.
- `nextSeat`: the next seat within a trick; the trick's winner after a full trick.
- `roundWinner`: -1 until the hands are empty; then a seat for the round-end screen.
- `roundPoints`: from tricks won against targets, including the carry.
- `updateCalls`: nothing, or "needs 2 more tricks" style notices.
- `ai.pick`: a trick-taking AI over the same AI framework.
- `view.js`: draws the trick and the trump in the middle.
- Hidden hands and trump calls need the server-side game, so each phone receives only its own view. Until then
  hands are hidden only by the UI, as in Badam 7.

## Firebase data

| Path | Written by | Read by | What |
|---|---|---|---|
| `t/<code>/state` | host | every phone | the game state, one JSON string with stored keys |
| `t/<code>/acts/<push>` | any phone | host (then deleted) | requests `{k, t, d, nick}` |
| `t/<code>/online/<pid>` | each phone | every phone | presence `{nick, v, ver, at}`, removed on disconnect |
| `t/<code>/host` | lease transaction | every phone | the host lease `{k, at}` |
| `t/<code>/own` | the creator, when not host | the host | "I'm back" ping (server time) |
| `t/<code>/game` | the table's first host | every phone, before anything else | the game id (missing = `badam7`; unknown = ask to reload) |
| `t/<code>/log/<push>` | host | admin | event log (host, deal, round, match, reset) |
| `t/<code>/closed` | admin | every phone | the admin closed the table (A.17): phones say so and stop |
| `archive/<code>/<push>` | admin | admin | an archived table: `{s: summary, log: its event log, at}` (A.17) |
| `stats/…` | players (add once) | admin only | anonymous stats |
| `feedback/<push>` | players (add once) | admin only | `{q or r, msg, name, code, dev, src, g, rd, v, at}` (see below) |
| `admin/…` | admin | admin | excluded devices, read marks |

The rules live in `database.rules.json` (with `ADMIN_EMAIL` as a placeholder) and in the Firebase console.

### Stored keys and in-code names

The state is translated by `fromStored()` when it's read and by `toStored()` when the host writes it. Keys this
page doesn't know pass through untouched, so a newer or older page's fields survive.

**Watchers and joining (A.21):** everything about watchers is built on each phone from presence
(`t/<code>/online`) and the state; nothing new is written per watcher. `presenceChanged` (a `screen` hook, called on
every phone, the host's too) redraws the 👀 chip and queues join notices in `js/ui/watchers.js`. The table settings
gain `maxPlayers` (`max`, 8; no screen sets it; `seatLimit()` in `match.js` replaces the fixed 8 in every seat check), `watchers` (`wch`: link or none), `watchersChat` (`wcr`) and `watcherNotices` (`wnt`); the state gains
`tableName` (`tn`), `muted` (`mut`) and `joinAsked` (`jn`). The host drops chat and reactions from watchers who may
not speak (`maySpeak` in `actions.js`). A request to join becomes a `join` host question whenever the person can't
simply sit; join questions never open the host popup (`#ask`), they wait in the ✋ badge, and the host drops an
asker's question when they go offline (`dropAsksOfAbsent`, on the presence change and before every host control).
Older hosts keep every new field (unknown keys pass through) but ignore them.

**AI levels for older pages (A.20):** pages before A.20 know only Easy / Normal / Hard. An Expert level is stored as
`hard` in the field they read (`set.ai`, a seat's `lvl`), with `expert` in a marker beside it (`set.aix`, `lvx`) that
only A.20 and later read, and only while the old field still says `hard`. So an older host plays an Expert AI as
Hard and older phones show "Hard". The schema does this (`$level` in its specs); the code only ever sees
`aiLevel: 'expert'`.

**Public levels (A.20):** people see three levels, Easy · Normal · Hard (`PUBLIC_AI_LEVELS`), and the public Hard is
the `expert` level; `AI_LEVEL_NAMES` writes both `hard` and `expert` as "Hard". `publicAiLevel()` (in
`js/model/settings.js`) turns a plain `hard` into `expert`; `round.js` uses it to choose the style, so a seat stored
as plain `hard` (a table from before A.20, or added by an older host) plays as the public Hard on an A.20 host. The
internal `hard` style stays: Expert falls back to it, and the simulator still plays it.

The main mappings:

| Stored | In code | | Stored | In code |
|---|---|---|---|---|
| `rows` | `piles` | | `mv` | `moveCount` |
| `turnAt` | `turnStartsAt` | | `hist` | `history` (`{i, c}` → `{seat, card}`) |
| `first` | `isFirstMove` | | `last` | `lastMove` (`{i, c, pass, auto}` → `{seat, card, isPass, autoReason}`) |
| `log` | `statusLine` | | `lastPts` | `lastRoundPoints` |
| `lastBy` | `lastCardBySeat` | | `host` | `hostName` |
| `rx` / `rxs` | `reaction` / `reactions` | | `ann` / `anns` | `announcement` / `announcements` |
| `decl` | `calls` (`{s, n}` → `{call, cardsLeft}`) | | `set` | `settings` |
| `upd` | `updatedAt` | | `rs` | `roundStats` (`{id, r, at}` → `{id, round, dealtAt}`) |
| `fr` | `finishedRounds` | | `sd` / `sdr` | `suddenDeathSeats` / `suddenDeathRound` |
| `mo` | `matchOver` (`rows` → `standings`) | | `asks` | `hostQuestions` |
| `wait` | `waitingSeats` | | `gone` | `removedSeats` |
| `setup` | `settingUp` | | `bust` | `limitBust` (`l` → `busters`) |
| `owner` / `ownN` / `hostK` | `creatorId` / `creatorName` / `hostId` | | `tn` | `tableName` (A.21) |
| `mut` | `muted` (A.21) | | `jn` | `joinAsked` (A.21) |

Archive summary (`ARCHIVE_SUMMARY`): `cr` → `createdAt`, `la` → `lastActivityAt`, `st` → `endState`, `rd` → `rounds`,
`fr` → `finishedRounds`, `hu` → `humans`, `ai` → `aiPlayers`, `n` → `names`, `v` → `version`, `g` → `gameId`,
`why` → `reason` (`cleanup` / `closed`), `tn` → `tableName` (A.21). Host prompts (`asks`) gained the type `back`
(another device, A.17).

Feedback (`FEEDBACK`): `q` → `rating` (`down` / `ok` / `up` / `love`, A.16), `r` → `stars` (1–5, pages before
A.16), `msg` → `text`, `code` → `tableCode`, `dev` → `device`, `src` → `source` (`menu` / `round` / `champ` / `early`),
`g` → `gameId`, `rd` → `rounds` (finished this match), `v` → `version`. The rules want `at`, `v` and one of `q` or `r`.

Seats: `k` → `playerId`, `bot` → `isAI`, `lvl` → `aiLevel`, `sid` → `seatId`, `m` → `record` (`w` → `roundsWon`,
`rp` → `roundPoints`), `was` → `formerPlayer`. Settings: `hintOv` → `playersCanChangeHints`, `think` →
`aiThinkSeconds`, `timer` → `turnTimerSeconds`, `ai` → `aiLevel`, `len` → `length` (`{t, v}` → `{type, value}`),
and since A.21 `max` → `maxPlayers`, `wch` → `watchers`, `wcr` → `watchersChat`, `wnt` → `watcherNotices`.
Unchanged: `phase`, `seats`, `hands`, `turn`, `scores`, `round`, `chat` (`{w, t, at}` → `{author, text, at}`; since
A.25 also `k` → `playerId`, the sender, and `q` → `phrase`, a quick phrase's id; a `ch` request's data carries `q`),
`winner`. Requests (`ACTION`) and log entries (`LOG_ENTRY`) have their own small mappings in the same file.

**Chat (A.25):** a message is still one state write. The host stamps the sender (`playerId`) and keeps a phrase id
if one came with the text. `js/ui/chat.js` shows each new message in a speech bubble at the sender's chip (`#cbubs`, a layer over the felt
placed from the chips' layout offsets, above the pile's cards; the card just played and reactions stay above it),
or in `#chatline` at the top for watchers, with bubbles off, or when no chips are on screen. It draws the section
`#chatsec`, which it moves under `#me` during a round and under `#mid` otherwise. A message's colour is its sender's
seat (by `playerId`, or the author's name from an older host). Typing mode (`body.typing`) hides everything but the
felt and the input bar, places the bar from `visualViewport` (`--vvh`, `--vvt`), and narrows `#board` until the
felt fits above it, so only the pile shrinks. A game module may list phrase ids (`phrases`); their words live in
`chat.js`.

## The life of one move

1. **Tap** (`ui/controls.js`): on my turn, after the last move has settled (`live()`), the card is checked locally
   for quick feedback (✗ and a buzz if it doesn't fit). It's marked pending.
2. **Request** (`sync/connection.js` `sendRequest('mv', {card, moveNumber})`): the move number is the one I saw, so a
   late tap can't count for a later turn. On the host it goes straight to the engine; elsewhere it's pushed to
   `t/<code>/acts`.
3. **Host** (`onQueuedAction` → `engine/actions.js` `applyQueuedAction` → `applyPlayerAction` →
   `engine/round.js` `playCard` → the game's `playCard`): checked again (the rules live in the game module). The card
   goes on its pile, the move is counted and recorded, the next turn is set to start once the move has settled
   (`SETTLE_MS`), and the game makes its calls (`updateCalls`: Sure / Not sure). If the game says the round is over
   (`roundWinner`), it's scored (`engine/match.js` `endRound` with the game's `roundPoints`).
4. **Save** (`saveState`): `toStored()` → one JSON string → `t/<code>/state`. The same `saveState` also redraws the
   host's own screen.
5. **Every phone** (the state listener in `openTable`): `fromStored()` → `session.gameState` → `render()`.
   `flashMove()` starts the move's effects (chip colour, sound, turn label); `animateNewMove()` flies the card in.
   The next player's glow, chime and countdown wait until the move has settled.
6. **The host's turn loop** (`startHostLoop`, every 250 ms) moves for AI players after their think time, for people
   who are away or out of time (Classic), and passes for pages without a Pass button (`engine/round.js`
   `turnDeadline`, `moveForTurn`).

## How each phone draws

- **Clock:** `now()` is server time. Compare the host's timestamps only with `now()`, or better, use ids. Phones'
  clocks can be minutes off.
- **Moves settle:** `flashMove()` starts the local effects of a move. `live()` is false until they've settled, and
  everything about the next turn waits for it. `tickUI()` runs every 100 ms (chips, countdown).
- **Shows:** the end-of-round show (`startRoundShow`, `reveal`, `closeShow`, `stopShow`) runs separately on each
  phone, only if that phone saw the round end. Tap to skip; the scores panel waits for it.
- **Sounds:** every sound goes through `playTones()`, which respects 🔊 and drops sounds that come late because the
  browser had audio locked.
- **Scrolling:** after a deal the page scrolls the board into view, once the fonts have loaded (at most 1.5 s).
- **Layers (z-index):** show 38, confetti and `#fx` 39, header and emoji line 40, panels 41, messages `#tops` 42, the
  typing bar 43.
  Anything drawn over the board goes in `#fx`; inside the felt it can end up under the cards.
- **Timings:**
  - a disconnected person's turn: the AI plays after 8 s, or after 1.4 s once they've been gone 30 s;
  - a table untouched for 12 h counts as closed.
- **Honour system:** hands are hidden only by the UI. Every phone receives the whole state until the server-side game.

## Table hygiene (A.17)

- **Seat memory:**
  - A seat belongs to the phone's player id, so a reload or a dropped connection gets the same seat and hand back.
  - For 30 s after someone drops, the table shows "reconnecting…" on their chip and in the turn line, then "away".
    The AI plays their turns meanwhile, as before.
  - Seats are never given away automatically. Lobby seats stay until the host removes them.
  - **The same person on another phone or browser** (a different player id):
    - joining with the name of a seat whose player is offline (or of a person an AI is covering) asks the host:
      "Back on another device?";
    - Yes moves the seat, hand and points to the new device;
    - No treats them as an ordinary newcomer.
  - **Held seats:** in the join prompt, seats an AI holds for someone who left are marked "held", listed last, and
    need a second tap.
- **Admin Tables panel:**
  - Every table: host, seated, watchers, status, rounds, created, last activity, version.
  - Status: lobby / in a round / between rounds / game over / abandoned. Abandoned means nobody online for 2 h in
    the middle of a game.
  - Version: from the stats already recorded; no new field.
  - Close… archives the table, deletes its live data and leaves `t/<code>/closed`. A.17 phones stop and say "This
    table was closed." A host still on A.16 could recreate it until it reloads; the confirm warns about this.
- **Cleanup**, run by admin.html when it opens, plus a button:
  - **What's removed:** tables with nobody online and a host lease over an hour old.
    - After 24 h without activity: never dealt, game over, or no game.
    - After 48 h: stopped mid-round or between rounds.
  - **What's kept:** each table is archived to `archive/<code>/<push>` (a compact summary, `ARCHIVE_SUMMARY`, plus
    its whole event log) before `t/<code>` is removed. The stats were never inside tables. The Day view reads
    archived logs too.
  - **Safety:**
    - Cleanup first takes the table's host lease, which only succeeds on a lease over an hour old, so a second admin
      tab can't take the same table and no phone can be hosting it.
    - It then re-reads the table and stops (giving the lease back) if anyone came back.
    - Its own lease doesn't count as activity.

## Feedback (A.16)

- **Where:**
  - **The header's "📝 Feedback" panel:** any time, for anyone.
  - **"Enjoying the app?" card:**
    - on the round scores screen, for someone who has never sent feedback from this phone: once per browser
      session, from the end of round 2;
    - on the final standings: once per match, after a champion, or after a match ended early with at least 2
      finished rounds.
  - **A quiet "📝 Feedback" link:** on the round scores screen otherwise.
- **Who:** only seated people get the card or the link. Watchers don't, and AI players have no phone. Nothing ever
  appears during a turn: these screens only show between rounds.
- **Sending:** one tap on a rating sends it, with any text typed first.
- **Remembered on the phone:** `sl.fb.sent` (has given feedback), `sl.fb.match` (the match already asked about),
  and `sl.fb.session` in sessionStorage (asked this session).

## Host lease and takeover

- Every phone runs `checkLease()` every 5 s, a Firebase transaction on `t/<code>/host` that decides with
  `sync/host.js` `nextLease()`.
- **Keeping the lease:** the holder keeps it by refreshing `at`.
- **Taking over:** a seated, online person (or the table's creator) may take an empty or stale lease.
  - Mid-round, "stale" means 20 s (`TAKEOVER_GRACE_MS`).
  - In the lobby, others wait 90 s (`LOBBY_TAKEOVER_MS`), because a phone switching apps drops its lease at once.
  - The creator may always take an empty lease, or one stale for 20 s.
- **Handing back to the creator** (`creatorHandBack()`): a stand-in host hands the lease back between rounds, once
  the creator has been online and pinging `t/<code>/own` for 10 s.
- **Stale hosts:** a host that hasn't confirmed its lease for 15 s checks it before writing, so a phone waking up
  can't overwrite a newer host's state.
- **After waking:** a host that was asleep waits 2.5 s before enforcing any timeout, so taps already queued arrive
  first.
- **A new host** (`becomeHost` → `engine/actions.js` `takeOverAsHost`) fills in fields an older host left out,
  restarts the turn clock, redoes the calls, and logs who hosts and why.

## Versions and caching

- **Where the version lives:** `js/version.js`, the `VER='…'` comment marker in index.html (older pages' update check
  reads it), and every `?v=`. `tests/lint.js` keeps them equal.
- **Changing the version:** replace `A.15` with the new version everywhere, in index.html, admin.html and `js/`.
- **Caching:** GitHub Pages lets browsers keep a page for up to 10 minutes. The page and its files are cached
  together under the same `?v=`, so a phone never mixes versions. The host's "New version available" button reloads
  with `?t=<code>&v=<new version>` to get past the cache.
- **Mixed versions:** older pages at the same table keep working, because the stored format is unchanged.
  `tests/e2e.js mixed` checks both directions: an old host with new players, and a new host with old players.

## Tests

`sh tests/check.sh` runs everything a change must pass. Details in CLAUDE.md:
- the rules tests;
- every browser scenario, including both mixed-version directions, the replay, the screenshots and the escaping;
- the before/after comparison;
- lint.
