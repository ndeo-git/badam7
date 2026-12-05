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
styles.css              every style of the game page (rule order matters: a later rule wins)
admin.html              the admin page: markup and its styles; loads js/admin/admin.js
js/version.js           VERSION ('A.15') and PAGE_PROTOCOL (presence `v`)
js/storage.js           localStorage with errors ignored; the list of keys the phone remembers
js/session.js           this phone's view of the table (one shared object: my id, the state I draw, host or not …)
js/main.js              the game page's entry point: reads the Firebase global once, wires everything, opens the table

js/model/schema.js      JSDoc types (GameState, Seat, Move, Settings …) and the stored-key ↔ readable-name mapping
js/model/settings.js    defaults, allowed values, game length, the rounds estimate

js/engine/cards.js      cards, piles, which card fits, the deck, "can go out alone" (Sure)
js/engine/ai.js         Easy / Normal / Hard / Classic; what an AI may see
js/engine/round.js      dealing, playing, passing, the Sure / Not-sure calls, when the host moves for a player
js/engine/match.js      round end and scoring, game length, standings, tie-breaks, sudden death, seats and prompts
js/engine/actions.js    player requests and host controls, validated; taking over as host; a new table

js/sync/firebase.js     the Firebase connection and the server clock
js/sync/table.js        t/<code>: the state string, presence, the actions queue
js/sync/host.js         the host lease rules and their timings, as plain functions
js/sync/stats.js        stats, the per-table event log, feedback (paths and payloads, shared with admin)
js/sync/updates.js      "New version available"
js/sync/connection.js   this phone at a table: following the state, sending requests; as host, running the engine

js/ui/dom.js            element lookup, escaping, toast, bubbles, vibration
js/ui/sound.js          every sound (Web Audio), the 🔊 button
js/ui/view.js           what the screens need to know about the state (read-only): my seat, names, progress …
js/ui/board.js          piles, player chips, hand, turn bar, countdown, fly-in, PASS stamp
js/ui/show.js           the end-of-round show and the champion show
js/ui/settings-panel.js the ⚙ panel, the setup screen, the game-length stepper
js/ui/social.js         reactions, chat, Sure / Not-sure notices, feedback, the host's seat prompts, update banner
js/ui/render.js         render(): the whole screen and the middle panels (lobby, scores, standings)
js/ui/controls.js       every tap, key and form (one delegated click handler; no inline handlers)

js/admin/admin.js       the admin page (stats, Day view, active tables, inbox, upkeep)
js/package.json         {"type": "module"} so Node tests can load the modules; browsers never fetch it
```

## Who may depend on whom

```
            model  ◄──────────────┐
              ▲                   │
engine ───────┘                   │
  ▲                               │
sync  (Firebase; no DOM) ─────────┤
  ▲     ▲                         │
  │     └── ui (DOM; never writes Firebase itself) ── session, storage
main ──► everything (wiring only)
admin ──► model, sync/firebase, sync/table, sync/stats, ui/dom
```

- **engine** and **model** import only each other. `tests/lint.js` refuses DOM, Firebase, storage, timers, `Date.now`
  and `Math.random` in them.
- **sync** never draws. It reaches the screen through `screen` hooks in `connection.js` (render, toast, netStatus,
  showInvite, showClosed), which `main.js` fills in.
- **ui** asks sync to do things (`sendRequest`, `hostControl`, `rename`, `leaveTable` …) and draws from
  `session.gameState`.
- The engine talks back through `env.emit(event)`: `roundDealt` and `roundFinished` (stats), `log` (event log),
  `notice` (a toast) and `settingsChanged` (remember the host's settings). `connection.js` performs each one at once,
  in order. The order matters: Firebase push ids draw random numbers.

## Firebase data

| Path | Written by | Read by | What |
|---|---|---|---|
| `t/<code>/state` | host | every phone | the game state, one JSON string with stored keys |
| `t/<code>/acts/<push>` | any phone | host (then deleted) | requests `{k, t, d, nick}` |
| `t/<code>/online/<pid>` | each phone | every phone | presence `{nick, v, ver, at}`, removed on disconnect |
| `t/<code>/host` | lease transaction | every phone | the host lease `{k, at}` |
| `t/<code>/own` | the creator, when not host | the host | "I'm back" ping (server time) |
| `t/<code>/log/<push>` | host | admin | event log (host, deal, round, match, reset) |
| `stats/…`, `feedback/…` | players (add once) | admin only | anonymous stats, feedback |
| `admin/…` | admin | admin | excluded devices, read marks |

The rules live in `database.rules.json` (with `ADMIN_EMAIL` as a placeholder) and in the Firebase console.

### Stored keys and in-code names

The state is translated by `fromStored()` when it's read and by `toStored()` when the host writes it. Keys this
page doesn't know pass through untouched, so a newer or older page's fields survive. The main mappings:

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
| `owner` / `ownN` / `hostK` | `creatorId` / `creatorName` / `hostId` | | | |

Seats: `k` → `playerId`, `bot` → `isAI`, `lvl` → `aiLevel`, `sid` → `seatId`, `m` → `record` (`w` → `roundsWon`,
`rp` → `roundPoints`), `was` → `formerPlayer`. Settings: `hintOv` → `playersCanChangeHints`, `think` →
`aiThinkSeconds`, `timer` → `turnTimerSeconds`, `ai` → `aiLevel`, `len` → `length` (`{t, v}` → `{type, value}`).
Unchanged: `phase`, `seats`, `hands`, `turn`, `scores`, `round`, `chat` (`{w, t, at}` → `{author, text, at}`),
`winner`. Requests (`ACTION`) and log entries (`LOG_ENTRY`) have their own small mappings in the same file.

## The life of one move

1. **Tap** (`ui/controls.js`): on my turn, after the last move has settled (`live()`), the card is checked locally
   for quick feedback (✗ and a buzz if it doesn't fit). It's marked pending.
2. **Request** (`sync/connection.js` `sendRequest('mv', {card, moveNumber})`): the move number is the one I saw, so a
   late tap can't count for a later turn. On the host it goes straight to the engine; elsewhere it's pushed to
   `t/<code>/acts`.
3. **Host** (`onQueuedAction` → `engine/actions.js` `applyQueuedAction` → `applyPlayerAction` →
   `engine/round.js` `playCard`): checked again (the rules live here). The card goes on its pile, the move is counted
   and recorded, the next turn is set to start once the move has settled (`SETTLE_MS`), and the Sure / Not-sure
   calls are made. A last card ends the round (`engine/match.js` `endRound`).
4. **Save** (`saveState`): `toStored()` → one JSON string → `t/<code>/state`. The same `saveState` also redraws the
   host's own screen.
5. **Every phone** (the state listener in `openTable`): `fromStored()` → `session.gameState` → `render()`.
   `flashMove()` starts the move's effects (chip colour, sound, turn label); `animateNewMove()` flies the card in.
   The next player's glow, chime and countdown wait until the move has settled.
6. **The host's turn loop** (`startHostLoop`, every 250 ms) moves for AI players after their think time, for people
   who are away or out of time (Classic), and passes for pages without a Pass button (`engine/round.js`
   `turnDeadline`, `moveForTurn`).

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
