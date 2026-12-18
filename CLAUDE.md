# Badam 7 (Satti Lavani) — family card game

Multiplayer web game so Nikhil can play Badam 7 (known in Vidarbha as Satti Lavani, सत्ती लावणी; a.k.a. Sevens) with
family and relatives over WhatsApp links. No accounts for players.

- **Current version:** A.24 (the master pause and host keys, both off; admin's Host access panel), live since
  2026-12-17.
- **Live site:** https://ndeo-git.github.io/badam7/ (GitHub Pages, `main` branch, repo root). The link must never
  change.
- **This file** is the working guide.
  - **ARCHITECTURE.md:** how the code fits together (module map, data layout, the life of a move, the host lease,
    game modules).
  - **CHANGELOG.md:** what changed when, and each phase's detailed plan.
  - **PERSONALITY.md:** the planned table personality, narrator and line banks. Not built yet.
  - **docs/ai/:** the Monte Carlo AI spec (v2.2), its simulation results with the follow-up decisions, a plain
    explainer of the maths behind it, and how Easy, Normal and Hard play (`ai-levels.md`).
  - **mcsim/:** the offline Monte Carlo simulator (research only; the pages never load it).

## House rules (Badam 7)

- **Deal:** 3–8 players, the whole deck dealt round-robin.
- **Opening:** the holder of 7♥ opens with 7♥. Turns go in seat order.
- **Building suits:** each suit is built from its 7, up to K and down to A, one card at a time. Any 7 can start
  its suit once 7♥ is down.
- **Must play:** if you can play, you must. If you can't, you pass.
- **Scoring:** the first player out wins the round. Everyone else scores the cards left in hand: A = 1, 2–10 face
  value, J = 11, Q = 12, K = 13. The lowest running total leads.
- **Sure / Not sure:** at 2 cards and again at 1 card, the game calls "Sure" or "Not sure" for the player
  (automatic, AI players too).
  - Sure means certain to go out without anyone else's help: every card fits now, or will once the player's own
    other card is down.
  - When someone's play unblocks a Not-sure player, the game announces "now SURE" out of turn.

## Where things live

| What | Where |
|---|---|
| Markup | `index.html` (game), `admin.html` (admin, with its styles) |
| Game styles | `styles.css` |
| Game-module interface | `js/engine/game.js` |
| Rules for any game (turns, deal, passing, timeouts) | `js/engine/round.js` |
| Match, seats, scoring totals, tie-breaks | `js/engine/match.js` |
| Player requests, host controls, host takeover | `js/engine/actions.js` |
| Cards for every game | `js/engine/cards.js` |
| Badam 7 | `js/games/badam7/`: `index.js` (the module), `rules.js` (piles, points, Sure), `ai.js`, `view.js` (piles) |
| The list of games | `js/games/index.js` |
| State shape; the stored-key ↔ readable-name mapping | `js/model/schema.js` |
| Settings, game length, rounds estimate | `js/model/settings.js` |
| Firebase, host lease, table data, stats and log, update check | `js/sync/*` |
| Following a table, running the host | `js/sync/connection.js` |
| Screens | `js/ui/`: `render.js` (panels), `board.js` (felt, chips, hand), `show.js` (round and champion shows), `settings-panel.js` (⚙), `social.js` (reactions, notices, prompts), `chat.js` (bubbles, the 💬 tray, history, typing mode), `feedback.js` (the 📝 Feedback panel and card), `watchers.js` (the 👀 chip, the ✋ join badge, join notices and alerts), `controls.js` (every tap), `sound.js`, `view.js` (read-only helpers), `game-views.js` |
| Entry points | `js/main.js` (game), `js/admin/admin.js` (admin) |
| Version | `js/version.js`, the `VER='…'` marker in index.html, every `?v=` |
| Database rules | `database.rules.json` (with `ADMIN_EMAIL` as a placeholder) |
| Tests | `tests/` |

## Module rules

- **Engine, model and game rules are pure:** no DOM, Firebase, storage, timers, `Date.now()` or `Math.random()`.
  - Time, random numbers, side effects and the game module come in through `env` (`now`, `random`, `emit`,
    `newRoundStatsId`, `game`).
  - A game's `view.js` is the one part of `js/games/` that draws.
- **Game-specific rules belong in the game module** (`js/games/<id>/`), behind the interface in `js/engine/game.js`.
  Everything else stays game-agnostic where practical.
- **Sync never draws:** it reaches the screen through the `screen` hooks in `connection.js`.
- **UI never writes Firebase:** it calls sync (`sendRequest`, `hostControl`, `rename`, `leaveTable`).
- **`main.js` only wires,** and it is the only reader of the Firebase global.
- **Stored keys never change:**
  - Code uses readable names; `fromStored()` / `toStored()` in `js/model/schema.js` is the only translation.
  - Unknown keys pass through, so newer and older pages lose nothing.
  - A new field needs a mapping entry, and a default wherever it's read (tables in progress may hold the older
    shape).
  - Keep writing the old fields that older pages read.
- **Every import and asset carries `?v=<version>`,** so a phone always loads one matching set. Each page's
  `modulepreload` list is exactly its import graph. `tests/lint.js` checks both.
- **No inline event handlers:** every tap goes through `controls.js` (admin: `admin.js`). Nothing on `window` except
  the Firebase global and the admin test hook `__adminTest`.
- **Escape every bit of player-typed text** (names, chat) before it becomes HTML (`escapeHtml`; the `xss` test
  checks every screen).

## Readability standard

- **Every file** opens with a header comment: what it does, what it depends on, and what must never go in it.
- **Every top-level function** has JSDoc: what it does, its inputs and outputs, and why (rule reasons, edge cases).
- **Comments explain why,** not what.
- **Descriptive names** (`gameState`, `weights`, `score`) and named constants for timings and limits
  (`TAKEOVER_GRACE_MS`).
- **One statement per line;** short single-purpose functions under section headings.
- **Prettier formats** (`.prettierrc.json`, dev-only): `tests/node_modules/.bin/prettier --write js styles.css`.
- **Types:** `// @ts-check` with JSDoc types in every module; TypeScript checks them. Nothing is compiled.
- `tests/lint.js` checks the headers, the JSDoc, the formatting and the types.

## Supported browsers

- **Pages:** ES2020 only (Safari 14+, Chrome 90+, recent Firefox and Samsung Internet).
  - Not allowed: top-level await, class fields, `??=`, `.at()`, `structuredClone`, `Object.hasOwn`.
  - `tests/lint.js` parses every module as ES2020.
- **Mobile-first:** about 390 px wide; respects `prefers-reduced-motion`.

## How to test

- **One-time setup:** in `tests/`, run `npm i` (Node 22.12 or newer; needs Google Chrome). Firebase's own emulator
  needs Java, which isn't installed.
- **After every change:** `sh tests/check.sh [--estimate]`, about 10 minutes. It runs:
  - `node tests/rules.test.js`: the database rules, offline.
  - `node tests/admin-measures.js`: admin's A.23 numbers offline (reach, peaks and compaction, bandwidth, matches).
  - `node tests/expert-fidelity.js` and `node tests/ai-cases.js`: Expert against `mcsim`, and Nikhil's cases for Hard
    and Expert (see "The AI on its own").
  - `node tests/e2e.js [scenario …]`: real pages in Chrome against `tests/fakefb.js`, a fake Firebase that checks
    every read and write against the rules. At most 4 browsers run at once (`E2E_JOBS`); `DEBUG=1` shows the
    pages' console errors. Screenshots go to `tests/out/`. Scenarios:
    - `game`, `feedback`, `admin`, `match`, `seats`, `aiseats`, `takeover`, `settings`;
    - `mixed`: the previous release (from git) against this page, both ways, two players each. Update its commit
      in `e2e.js` after each release. Until the version is bumped, both pages have the same version and every page
      runs the working copy;
    - `replay`: a seeded 3-round AI match with a frozen clock, recording every state write;
    - `shots`: 9 screens at 390×844;
    - `xss`: player-typed text stays text on every screen;
    - `fbplaces`: where the feedback card and link appear and how often (A.16);
    - `cleanup2`: cleanup with two admin tabs, tables it must never touch, archived tables in the Day view, a phone at a closed table (A.17);
    - `seatmemory`: "reconnecting…", the same person on another device, seats held for someone who left (A.17).
    - `firstscreen`: every screen from a page's first frame. The first is the setup screen after "Start a new table",
      after a reload during setup and after "Reopen my last table"; a joining player never sees it (A.18).
    - `expertcpu`: Expert's decision times in Chrome at 1×, 4× and 6× CPU slowdown, with the real 250 ms budget
      (A.20).
    - `watchers`: the 👀 chip and popup, watchers = No, the watchers' chat switch and Mute, join asks in the ✋ badge
      (once per table with no watchers, expiry, handing over an AI seat), 44 px taps (A.21).
    - `alerts`: the join alert fires once for a burst of joins, only on the host for watchers, and never with watcher
      notices off; counted from `navigator.vibrate` and the chime's oscillator in the page (A.21).
    - `adminstats`: admin's Reach (by creator: a table a developer device creates and hands off stays (a)), Connections
      (the warning at 80), Bandwidth and Matches panels from seeded stats; old samples folded on open; the developer-device
      mark, per browser (A.23).
    - `access`: the master pause (the landing page, a new code, a cleaned-up link and "Reopen" show the paused message
      and write nothing; a table in progress carries on; an older page is refused; the pause arriving mid-creation),
      host keys (a key link, a mistyped key, the key as a table's first write and gone right after, a watcher can't
      read it, a revoked key, a typed key), keys left behind (removed by the next host and by admin's cleanup), and
      admin's Host access panel (A.24).
    - `chat`: bubbles at the sender's seat (by player id, and by name for an older host's message), one per seat, 2
      lines, never over the pile, the hand or each other, at 3, 5 and 8 players on 375×667 and 430×932; how long they
      stay; the watchers' line; the 💬 tray (a phrase sent with its id) and the history count; typing mode with a
      stubbed `visualViewport` (the table fits above the input, Send keeps the focus, my turn shows the warning and
      Play now keeps the draft, the round's show closes it, 💬 reopens it); the round fits (the table, two rows of
      cards and the emoji line on six phone sizes); bubbles off; reduced motion (A.25). `mixed` exchanges chat both
      ways.
  - `node tests/compare.js [--estimate]`: compares this run with `tests/out/baseline/`:
    - replay states, parsed (key order ignored);
    - screenshots, pixel by pixel (scattered anti-aliasing and dithering are ignored);
    - `ai-sim` output, byte for byte.

    A change meant to look or behave differently re-records the baseline: `node tests/compare.js save`. Record it
    from the previous release first, then compare. `--allow-header` ignores the header strip, for a release that
    changes only the header on the existing screens.
  - `node tests/lint.js`: versions and preload lists, ES2020, engine purity, headers and JSDoc, Prettier,
    TypeScript. `--fix-preloads` rewrites the preload lists.
- **The AI on its own:**
  - `node tests/ai-sim.js [rounds]`: the Easy / Normal / Hard tournament, about 6 s. It fails if the levels aren't
    clearly ordered or a move is illegal. Keep the default 4000 rounds per table size: Hard's lead is small.
  - `--estimate` prints the rounds-per-points-limit table (`ROUNDS_ESTIMATE` in `js/model/settings.js`); rerun it if
    the AI changes.
  - `--calibrate` and `--tune` tune Normal's slips and Hard's weights (the tuner rejects weights that fail
    `tests/ai-cases.js`; `LEVEL`, `VS`, `KEYS`, `TROUNDS` and `OBJ` are explained at the top of `ai-sim.js`).
  - `--before-after` plays this release's levels against the previous release's AI, frozen in `tests/ai-a18.js`
    (update the copy after each release that changes the AI).
  - `node tests/ai-cases.js`: hand-made positions Hard and Expert must play a set way (Nikhil's cases; a step may list
    acceptable cards); run by `check.sh`, and for Hard also by `ai-sim`.
  - `node tests/ai-gaps.js [rounds] [jobs]`: how far apart the public levels are (Easy, Normal and the public Hard,
    the `expert` level) at 3–5 players: all three at one table, and each pair head to head. About 10 minutes at
    3000 rounds on 8 jobs. `LEVELS=easy,normal,hard` compares the internal levels.
  - `node tests/expert-fidelity.js [positions]`: Expert picks the same card as `mcsim` (500 positions in `check.sh`),
    its time budget, mcsim's call and tactical-rule positions, the deal sampler, and that a `hard` or `expert` seat
    plays with the expert style. Run by `check.sh`.
- **The Monte Carlo AI** (`mcsim/`, offline; see its README): `node exp.js <experiment> <shard> <shards>`, then
  `node analyze.js <experiment>`; `node cases.js` runs Nikhil's cases with it, `node test_sampler.js` checks the
  deal sampler.
- **Tips:**
  - Cards bob, so automated tests use real pointer taps.
  - Card codes are `13S`, not `KS`.
  - Deals are random: rerun a test that missed a branch.
  - Check 3 and 8 players on short (640 px) and tall (844 px) screens, and with reduced motion.
  - **Try a branch privately:** `python3 -m http.server 8000` in the repo, then `http://localhost:8000/` on the Mac or
    `http://<the Mac's Wi-Fi address>:8000/` on a phone. It uses the real Firebase, so test tables show in admin and
    stats; nobody can reach them without the link.

## How to deploy

0. **Rules first:** if `database.rules.json` changed, publish the rules in the Firebase console before pushing
   (see Firebase below). New rules must accept both the old and the new pages.
1. **Bump the version:** replace the old version with the new one everywhere, in index.html (the `VER` marker, every
   `?v=`), admin.html, `js/version.js` and every import in `js/`. Then run `node tests/lint.js --fix-preloads`.
   Phones only see a newer version if it reads as `A.<number>` higher.
2. **Test:** `sh tests/check.sh` must pass.
3. **Record:** add a line to CHANGELOG.md (date, what changed, commit).
4. **Push** to `main`. Pages updates in about 1–2 minutes. Check that the live files match the repo.
5. **Reload, host first:** GitHub Pages lets browsers keep a page for up to 10 minutes. Tell people to wait 10
   minutes, press ⌘⇧R on a laptop, or add `?v=2` to the link. Between rounds, the host's "New version available"
   banner reloads past the cache.
6. **Family test:** ask Nikhil to test a real game with family before starting the next phase.

**Firebase**
- **Project:** `badam7-90b56`, Realtime Database. The web config (`js/sync/firebase.js`) is public by design.
  Libraries come from the CDN only: Firebase 10.14.1 compat (app, database; admin also auth) and Google Fonts (Yatra
  One, Mukta).
- **Rules:** change `database.rules.json` first (with `ADMIN_EMAIL`, never the real address), run
  `tests/rules.test.js`, then paste the rules into the console (Realtime Database → Rules) with the real email.
  - `t/$code`: anyone can read and write. The whole of `t`, and deleting tables, is admin only.
  - `stats/…` and `feedback/…`: anyone may add an entry once, with known fields, sane sizes and the server time.
    Only the admin can read, change or delete them.
  - `admin/…` and `archive/…`: admin only. The admin is the Google account whose verified email matches the rules.
- **Authorized domains:** Google sign-in (admin.html) only works on the domains listed in Firebase → Authentication
  → Settings → Authorized domains: today `ndeo-git.github.io` and `localhost`. Add any new hosting domain there.

## How to roll back

- **Undo a release:**
  ```
  git revert --no-edit <first commit>^..<last commit>
  git push
  ```
  Then everyone reloads. A phone on the undone version sees the older one as older, so its update banner won't
  prompt it.
- **Back to the last single-file page:** `a14-baseline` is a git tag on the last single-file release (A.14,
  47b8750). Either `git revert --no-edit a14-baseline..HEAD`, or `git checkout a14-baseline -- index.html admin.html
  tests` and delete `styles.css`, `js/` and `ARCHITECTURE.md`. Then commit and push.
- **Data:** the stored format never changed since A.14, so data needs nothing.

## Working rules

- After every change, add an entry to CHANGELOG.md (date, what changed, commit).
- Plan in this file first when asked for a plan. Test locally before pushing, and never push without Nikhil's go.
- **Mixed versions:** some phones will still have the previous page. Every release must work with an old host and
  new players, and with a new host and old players (`e2e.js mixed`).
- Only royalty-free or synthesized audio; never copyrighted songs.

### Design goal: multi-game engine (every phase from A.15 on)

- **Games:** Badam 7 is the first game. Planned:
  - 5-3-2: exactly 3 players;
  - 7-8: exactly 2 players.

  Both are trick-taking: trump, follow suit, target tricks, and over/under carrying into the next round.
- **The engine is a game-module interface** (see ARCHITECTURE.md). Everything else stays game-agnostic where
  practical:
  - tables and links, the lobby, host takeover, presence;
  - chat and reactions, sounds, the end-of-round show;
  - stats and admin, match length, the AI framework;
  - the Phase B/C visuals.
- **The lobby supports each game's player counts,** with AI players filling empty seats.
- **One codebase:** browser, iPhone and Android apps cross-play at the same tables (e.g. Capacitor).
- **Keep room for the personality layer** (PERSONALITY.md): each game reports its notable moments through `env.emit`
  with a named moment type and plain facts (who, which card, scores), not finished sentences. Don't hard-code new
  chatty player-facing text in game modules; keep announcement wording in the UI where practical.

### Design goal: efficiency (bandwidth and storage, every phase from A.15 on)

- **Today:** each move rewrites the full state (about 5–10 KB) to every phone, about 2 MB per round. At 5,000
  households in a busy week that's about 100 GB, about $100 at Firebase's ~$1/GB.
- **Targets:**
  - per-move deltas instead of the full state;
  - chat, history and logs out of the per-move payload;
  - with the server-side game, each phone gets only its own view;
  - under 300 KB per round per table.
- **Lean storage:** stale-table cleanup, compact stats, archived event logs.
- **Expected result at viral scale:** about $10–30 a month instead of $100+.

## Roadmap

Done phases and their detailed plans: CHANGELOG.md.

- **A.15 — Module refactor and readability** (done, live). With the game-module interface and
  modulepreload.

- **A.16 — Discoverable feedback** (done, live)
  - **Labelling:** the feedback entry is labelled everywhere: an icon plus the word "Feedback", never a bare star.
  - **Champion screen:** an "Enjoying the app?" card, subline "Rate the app, not your score 🙂".
    - One tap: 👎 👌 👍 ❤️ (Needs work / OK / Good / Love it), and an optional "What should we improve?" text.
    - Once per match, and dismissible.
  - **Round end:** a quiet "💬 Feedback" link. First-timers see the rating card once per session, after round 2.
  - **Never** during a turn, and never for AI seats or watchers.
  - **Stored:** rating, text, source and version. Admin shows counts by source. Needs a rules change for the new
    fields.

- **A.17 — Table hygiene** (done, live; as built: see CHANGELOG.md and ARCHITECTURE.md)
  - **Admin status by last activity:** "Abandoned mid-round", or "Idle" after 2 h, instead of "in progress".
  - **Seats remember the original person:** "Name (left)" if no round was played since they left, otherwise
    "Name → AI covered N rounds".
  - **Auto-cleanup of stale tables with nobody online:** after 24 h if no round was dealt, after 7 days if rounds
    were played.
    - It runs when admin opens, and opportunistically when a table is created.
    - It keeps the stats and the per-table event log, so the Day view still works.

- **A.18 — Lobby and host UI polish** (done, live; as built: see CHANGELOG.md. UI only: game logic, stored keys and
  writes unchanged)
  - **Audit (A.17, host lobby with 3 seated):** on an iPhone SE nothing you can act on shows on the first screen.
    Add AI sits at 884 px, Deal at 1026 px and WhatsApp at 1371 px, and the screen ends at 622 px. A guest's "Take a
    seat" sits at 691 px. On a large phone, Deal is at 1041 px and the screen ends at 887 px.
    - The empty felt takes about 420 px in the lobby.
    - The players show twice (tiles and the list), with about 90 px of empty lines between them.
    - Add AI looks like the other outlined buttons.
    - Settings take 850 px on the setup screen.
    - Under 44 px: Remove, Leave, End match and Stop round (36), the AI levels (36), Edit (27), the settings
      choices (40), the header buttons (40).
  - **Lobby:** the felt becomes a 60 px strip of the four 7s. One "Players" card replaces the tiles and the list.
    - **Header:** "1 of 3 needed" / "3 players · ready".
    - **One row per seat:** a coloured initial with an online dot, the name, and You / ★ Host / AI · level / Away
      badges. The host gets a 44 px ✕ to remove.
    - **Empty seats** up to 3, then one more while under 8: "+ Add AI" and "Invite" for the host, "Open seat" for
      others. The AI level is a segmented control under them.
  - **Forward bar:** whatever moves the game forward sits in a bar fixed above the emoji line, so it never needs
    scrolling.
    - **Host:** Deal + WhatsApp invite in the lobby (Deal greyed until 3, with "Need 3 players to deal" in the card),
      Deal next round (or the sudden-death round) between rounds, and Play again after a match.
    - **Without a seat:** Take a seat (or why they wait).
    - **Nothing** during a round, on the setup screen (its Next is at the top), while a show runs, or for seated
      players waiting on the host.
    - The update banner moves up above it.
  - **Footer:** Copy link, Start my own table and Leave table become quiet links. The separate Invite box is hidden
    in the lobby (it stays during rounds).
  - **Settings:** "⚙ Settings · Open-ended · Hints on · 30 s timer · Change ▾" expands in place, with the same rows
    as ⚙ (the ⚙ panel uses the same rows).
  - **Setup screen** (stays a separate first step):
    - **Steps:** "① Settings – ② Add players", with "Next: add players →" at the top and the bottom.
    - **Game length:** three choices: Open-ended (still the default), Rounds with − 4 + (typing allowed), and Points
      limit with − 50 + and the rounds estimate (≈ 4 rounds). Tapping a stepper picks its row.
    - **Hints** and **Players can change hints:** switches.
    - **AI think time** and **Turn timer:** − value + steppers through the existing choices (Off at the timer's
      low end).
    - **Points limit** steps by 25 (− from a typed 273 lands on 250); typing any value from 50 to 1000 still works.
  - **Styles:** spacing tokens (`--sp-1`…`--sp-5`, `--tap`) and button roles (primary, secondary, share, quiet,
    icon) in styles.css.
  - **Tap targets:** 44 px everywhere in the lobby, setup and ⚙. The header buttons and the round screens' quiet
    buttons stay as they are for now (their screenshots stay identical).
  - **Version:** A.18, not "A.17.1": the update check on phones only reads `A.<number>`.
  - **Checks:** new screenshot baselines for 01-lobby, 02-setup and 03-settings-panel. Everything else stays
    identical, the replay stays identical, and `mixed` runs against A.17.

- **A.19 — Hard AI endgame awareness** (done, live; as built: see the plan below and CHANGELOG.md)
  - **Name: Badam 7** (UI text only; stored keys, link and repo unchanged). A small, separate UI item:
    - Main name becomes **Badam 7**; सत्ती लावणी stays visible as the Devanagari subtitle, so Satti Lavani keeps its
      place.
    - Change: `<title>` in index.html ("Badam 7") and admin.html ("Badam 7 — admin"); the index.html header (h1
      "Badam 7", the `.sub` line "सत्ती लावणी · Satti Lavani"); admin.html's h1 ("Badam 7 admin"); the WhatsApp invite
      in `js/ui/render.js` ("Badam 7! 🃏 Tap to join…"); the game module's `name` in `js/games/badam7/index.js`
      ("Badam 7 (Satti Lavani)"); the CLAUDE.md title and project line.
    - Add one line where the rules or help text appear: "Known in Vidarbha as Satti Lavani (सत्ती लावणी)."
    - Check the header still fits at 390 px with the ⚙, Feedback and bell buttons, and that Yatra One still renders
      the Devanagari subtitle.
    - Do it as its own commit inside A.19, before the AI work: run `node tests/compare.js --allow-header` for that
      commit (only the header strip should differ), then re-record the baselines.
    - `mixed` must pass: old pages only see a different title and header text.
  - **A danger score** replaces the yes/no "near" flag:
    - 1 card is more urgent than 2 cards;
    - Sure is more urgent than Not sure, which is more urgent than no call;
    - sooner in turn order is more urgent.
  - **Own risk:** points in hand, stuck cards.
  - **As danger rises,** shift from blocking towards shedding high cards. Public information only.
  - **Goal:** leave the others with as many points as possible, and the bot with as few as possible.
  - **Strategy by situation** (Nikhil's plan; to be tweaked during A.19):
    - **Neutral game** (nobody close to going out, the bot not stuck): block higher cards early. Hold the cards that
      keep high runs of a suit closed.
    - **Likely to lose, or certain to:** shed high cards instead.
    - **Always shed Q and K early:** being left with them costs the most. A K blocks nothing, and a Q blocks only its K.
  - **Ideas to try** (Claude):
    - **Mode from danger:** the danger score above decides which mode the bot is in, gradually rather than as a
      switch.
    - **Value of a blocker:** the points it strands × how likely others hold those cards (unseen cards, minus what
      passes and calls have shown). Hold it while that value is more than the points the bot risks by holding it.
    - **Free plays first:** A and K open nothing for others, so they're cheap to play at any time. Use them as
      tempo when the bot wants to keep its blockers.
    - **Passes as evidence:** a pass means that player holds none of the playable cards. Use it to tell which blocks
      are really hurting someone.
  - **Deliberate blocking:** keep cards that keep a suit closed while others likely hold its high cards, and
    release them when holding costs more points than it saves.
  - **Endgame, sure of going out:** its own points will be 0 whatever the order, so it orders its plays to leave the
    others the most points. It plays first the cards that open the least for others, and holds the card that keeps
    the most high cards blocked until last. Example: its last two cards are a 3 and a 10 of different suits. It plays
    the 3 first and the 10 last, so the J, Q and K of the 10's suit stay stuck in others' hands as long as possible.
  - **Strength by level:**
    - Easy: unchanged (random).
    - Normal: "nasty" on about 65% of its moves (the moves where it doesn't slip). On those it blocks more, and goes
      for the blocks that strand the highest-value cards.
    - Hard: always.
  - **Measure before and after** with `tests/ai-sim.js`, at the same tables as the other levels: win rate and average
    points left in hand. Re-tune with it and report both.
  - **Plan as agreed** (2026-12-12; branch `a19`):
    1. **First, two small commits:** merge `cleanup-race` (the admin double-archive fix), then the Badam 7 rename
       above.
    2. **Measure first:** record A.18's simulator numbers (win index and points left, per level and table size). Add
       to `ai-sim.js` the points left to the others, and a head-to-head of the new levels against A.18's.
    3. **The expected-points model** (revised 2026-12-12). Public information only. For each legal card, the
       lowest score wins: score = my expected points left at round end − w × expected points stranded for opponents.
       - **p_end:** the chance the round ends before my next turn, from opponents' card counts (1 card ≫ 2 ≫ more),
         Sure / Not-sure calls, how many opponents can still play (recent passes = stuck) and turn order. Unseen cards
         are narrowed by passes (a pass means none of the cards playable then).
       - **My expected points:** each card I keep costs its points × the chance I still hold it at the end, from a
         quick run of my own coming turns (gaps others hold fill while I play elsewhere). Higher p_end: shed big
         cards now. Free cards are cheap to keep only when p_end is low.
       - **Blocking value:** the points a play releases for others; w shrinks as p_end rises, so blocking fades into
         shedding with no mode switch. Going out for sure: strand the most opponent points.
       - **Regression cases** (`tests/ai-cases.js`, written first): Mavshi at 1 card (Not sure), others passing:
         Aaji plays J♦ Q♦ K♦, then J♥, not 3♣. An opponent at 1 card, others still playing (moving between the bot
         and her): Q♥ before A♠ 2♠ 3♠. The 3-then-10 endgame.
    4. **As built** (chosen by Nikhil 2026-12-13): **Hard is a hybrid**: the first draft's blocking and tempo scores
       (danger score, blocker values, A/K tempo, Q/K shedding, endgame order) minus `mix` × the model's expected
       points, retuned together. Against the draft it's level on points (it wins slightly fewer rounds) and it plays
       the cases; the model alone was about 0.35 points per round weaker than the draft. Points over a few rounds are
       what count. **Normal** uses the model with half Hard's w and ± 40% noise on p_end; the 35% slip stays.
       Classic stays unchanged for away and timed-out seats. **Easy stays unchanged.**
       - **Tried and dropped:** opponent reading (soft evidence from holding a card or choosing one) gave no gain in
         the simulator, even with the round's whole history (the game keeps 8 moves). Further tweaks wait for the AI
         lab (Monte Carlo).
    5. **Tune:** `--tune` and `--calibrate`. Easy < Normal < Hard stays clearly ordered, and the new Hard must beat
       A.18's Hard on win rate and points. Then rerun `--estimate` (`ROUNDS_ESTIMATE`).
    6. **Checks:** re-record the replay and `ai-sim` baselines from A.18 first, then compare (screens identical apart
       from the header); `mixed` against A.18 (the AI runs only on the host; nothing stored changes).
    7. **Before pushing:** show Nikhil the before and after simulator numbers. Then the family test.
  - Then **Expert AI**: A.20 below.

- **A.20 — Expert AI** (done, live 2026-12-15, d2951c7; plan agreed 2026-12-14; as built: three public levels, Hard
  is the expert level, below; family test next)
  - **What:** the Monte Carlo AI from `docs/ai/` (spec v2.2), as the internal level `expert`. The A.19 Hard stays
    as the internal `hard` and is Expert's fallback. Easy, Normal and Classic (away and timed-out seats) are
    unchanged. It must beat Hard in the simulator (`mcsim/`). No database rules change.
  - **Three public levels** (decided by Nikhil 2026-12-15, before the release): Easy · Normal · **Hard**, and the
    public Hard is the `expert` level (it plays as the internal `hard` at 6+ players or when the time cap leaves too
    few deals). Nobody sees the word Expert: the picker, seat badges, replace prompt, ⚙ and admin say Hard
    (`PUBLIC_AI_LEVELS`, `AI_LEVEL_NAMES` in `js/model/settings.js`). The hint under the picker while Hard is picked:
    "Hard: thinks ahead with simulations".
    - **Stored as planned below** (`hard` in the old fields plus the `expert` marker), so A.19 hosts still play these
      seats as their Hard. A plain `hard` seat (a table started before A.20, or a seat an older host added) is played
      by an A.20 host as the public Hard (`publicAiLevel`, used where `round.js` picks the style); its stored level
      stays as it is.
    - **Internal levels unchanged:** easy, normal, hard, expert and classic stay in `ai.js`, `ai-sim.js`,
      `ai-cases.js` and the fidelity test.
    - **The levels are clearly apart** (`node tests/ai-gaps.js 3000`, 3,000 rounds per view and table size; points
      left per round): at 4 players, all three at one table, Easy 16.62, Normal 13.41, Hard 9.78 (gaps 3.21 ± 0.63
      and 3.64 ± 0.59); head to head, Easy − Normal 3.82 ± 0.42 and Normal − Hard 4.34 ± 0.52. The target was 1.5,
      so no tweak was needed. At 5 players the gaps are about 2 points; at 3, 5 and more.
  - **Before porting** (decided 2026-12-14; the follow-up table in `docs/ai/hard-ai-simulation-results.md`):
    1. remove the clip on the points goal (done 2026-12-14: no measurable change);
    2. the cases list acceptable moves; the Mavshi case accepts 3♣ as well as J♥ (Nikhil: a calculated risk).
    - Checked, nothing to fix: `mcsim` gives Hard the same Sure / Not-sure calls as the game.
  - **The module:** `js/games/badam7/expert.js` (deal sampler with passes and calls, simulations, endgame orders,
    points goal, tactical rule) and `expert-policy.js` (the spec's quick move score for the imagined players), ported
    from `mcsim`'s `core.js` and `mc.js` under the module and readability rules. Cards are numbers 0–51 inside and
    the game's codes at the edges. `pickCard` gains `style === 'expert'`; the rest of `ai.js` is untouched.
    - **Settings:** points goal, 200 deals, priority-order endgame at 3 cards or fewer, the game's last 8 moves.
    - **Pure:** no `Math.random` and no clock of its own. The `random` the engine passes in seeds Expert's own random
      numbers (seeded tests stay repeatable); the clock comes in through `env`. Tests freeze it and cap by deals.
  - **Sure / Not-sure calls** (spec 1, 4.1, 4.2, 8.5): read from `AiView.calls`, a call counting only while its
    `cardsLeft` equals the player's current card count; passed to `mcPick` as `view.calls` (per seat: true = Sure,
    false = Not sure, null = none) with `useCalls: true`. At 1 card a call is a `cannotHold` constraint; at 2+ cards,
    sampled deals that don't match are rejected (200 tries, then keep the last). Nothing assumes calls start at 2
    cards, so a future "no calls" or "from 3 cards" setting needs no change. Plus the tactical rule: a Sure 1-card
    opponent ends the round before Expert plays again; if they move next, Expert plays its highest-value legal card
    at once, without simulating. Measured: about 0.05 points per round; it must never make Expert weaker.
  - **Time:** synchronous on the host, as the AI is today. Batches of 25 deals; no new batch after about 250 ms;
    Hard's pick if fewer than 50 deals finished.
    - If the phone test shows a noticeable pause: first propose spreading the batches across the AI think time
      (yield between batches), plan only. A Web Worker only after that.
  - **Mixed versions:** the existing level fields (settings `ai`, seat `lvl`) keep `hard` for an Expert seat, and a
    new schema-mapped field names the actual level (`expert`), with defaults wherever it's read. New pages play it
    as the public Hard; old hosts play the seat as their Hard and old pages show Hard. `e2e mixed` against A.19,
    both ways.
  - **Screens** (as built, after the three-level decision above): the picker shows Easy · Normal · Hard (fits at
    390 px, 44 px taps), with the hint under it while Hard is picked. None of the baseline screenshots shows the
    picker, so every screen stays identical; the replay changes (its Hard seat is now the expert level).
  - **6–8 players: Expert plays as Hard** (benchmarked 2026-12-14, 1000 deals each; `docs/ai/` results, "Table sizes
    5–8"). Points vs Hard: 5 players −0.40 ± 0.19, 6 −0.11 ± 0.15, 7 +0.01, 8 +0.02; at 8 the p95 decision time is
    about 530 ms. (The first hint said so; with three public levels it's simply Hard.)
  - **Tests:**
    - **Port fidelity:** the port and `mcsim` choose the same card on a few thousand seeded random positions.
    - **Cases:** `tests/ai-cases.js` lists acceptable moves (Mavshi: J♥ or 3♣) and runs Expert too; `mcsim`'s three
      call and tactical-rule checks (`checks.js`) and the sampler's uniformity check join the repo tests.
    - **`ai-sim`:** an Expert option measures it against Hard at 3–8 players (fewer rounds; it's slower). The default
      Easy < Normal < Hard tournament, its baseline and `ROUNDS_ESTIMATE` stay as they are.
    - **e2e:** `aiseats` gets an Expert seat; `mixed` both ways; `replay` identical (no Expert seat in it); a Chrome
      CPU-slowdown run (4–6×) for decision times nearer a phone's. `sh tests/check.sh` passes.
  - **Before pushing:** show Nikhil Expert against Hard by table size (points, rounds won) and decision times (mean,
    p95, max on the Mac, with the CPU slowed down, and on his phone). Then a private try-out from the Mac on his phone,
    then the release on his go (version A.20, CHANGELOG, push) and the family test.
  - **After porting:** a small random choice among near-equal moves (within 0.25 points), only with no measurable
    loss. Deferred: pass-aware BlockRisk, behavioural weighting, the match-aware goal.
  - **Later, a table setting for calls** (none, from 2 cards as today, or from 3 cards). Expert and `mcsim` already
    take any threshold. The game needs two changes then:
    - `makeCalls` (`js/games/badam7/index.js`) hard-codes 1–2 cards; it reads the setting instead;
    - Hard (`ai.js`) treats "no call" at 1 card as Not sure, which is right only while calls are on: with calls off
      it would wrongly rule out the playable cards for every 1-card player. No call must mean unknown. Hard also
      ignores 3-card calls (harmless; it could use them).

- **A.21 — Table identity and watchers** (friends' link tables; plan drafted and decided with Nikhil 2026-12-15;
  done, live 2026-12-16, 2b19e2d; family test next. As built: CHANGELOG.md. Changed after the plan: no players-per-table
  setting, every table seats up to 8; the ✋ badge pulses gently while an ask waits)
  - **What exists today** (the plan builds on it):
    - Anyone with the link can watch: a phone at the table without a seat sees the board, never hands ("You're
      watching this round"), and can take a seat in the lobby before a match starts.
    - Once a match is on, a join request becomes a host popup (A.9): take over an AI seat with its points (mid-round
      at once, with its hand), a new seat at the highest total, end the match, or not now. Seats an AI holds for
      someone who left need a second tap (A.17).
    - Watchers can already chat and react (the host accepts `ch` and `rx` from anyone).
    - Presence (`t/<code>/online/<player id>` = `{nick, v, ver, at}`) says who is online; seated or watching comes
      from comparing it with the seats. Admin already counts watchers.
    - Seats: 3 to deal, 8 at most (`MIN_PLAYERS`, `MAX_SEATS`, the game module's `players: {min: 3, max: 8}`).
    - `t/<code>` is open to read and write, so **no database rules change** for anything below.
  - **Table name:**
    - The host names the table on the setup screen (step ① Settings, first row) and can change it in ⚙. Optional;
      up to 30 characters; trimmed; player-typed text, so escaped everywhere (`xss` covers it).
    - Shows in the lobby (above Players), in the WhatsApp invite ("Badam 7 at Deo family table! 🃏 Tap to
      join…"), as the page title ("Deo family table · Badam 7"), and in admin.
    - Stored as a new state key (`tn` → `tableName`), empty by default.
  - **Players per table:** no choice (Nikhil, 2026-12-16: the host often doesn't know how many will come; the lobby
    fills as people join). Every table seats up to 8, as before. `seatLimit()` in `match.js` is always 8 and
    ignores a stored `max` → `maxPlayers` (the earlier a21 build wrote 3–7); it stays as the one place for a limit,
    for open tables later or a game with fixed counts (5-3-2: 3, 7-8: 2).
    - A full table (8) shows no open seat or "Take a seat"; a watcher can still ask to join, and the host makes room
      by handing over an AI seat.
  - **Watchers setting** (`wch` → `watchers`, on the setup screen and in ⚙): **Yes (only with link)** (the default and
    today's behaviour) / **No**. "Yes (any)" shows greyed, "with Open tables", until that phase.
    - **Yes:** a watcher follows the game like a person beside the table: who played what (the felt, each player's
      last card and card count, the status line, scores and the round show), never anyone's hand.
    - **No:** someone at the link without a seat doesn't see the game. Outside the lobby they get a "This table is
      for players only" card. They can't chat or react (the host drops it). They can ask to join **once per table**
      (`jn` → `joinAsked`: player ids, kept with the table).
    - Enforced by new pages and the host only; the state stays readable: the same honour system as hands.
  - **Asking to join, and the host's ✋ badge** (decided 2026-12-15: asks never interrupt the host):
    - A watcher's "Ask to join" (shown whenever they can't simply sit: a match is on, a round is running, or the
      table is full) is a join question as today (`hostQuestions`, type `join`).
    - The host gets **no popup** for it: join asks collect in one badge, "✋ 3 want to join", on the host's screen.
      The badge pulses gently while any ask waits (a steady ring with reduced motion; no sound beyond the chime).
      Tapping it opens a list, one row per asker: hand over an AI seat (with its points), a seat an AI holds for
      someone who left (second tap, as A.17), or an open seat (a new seat at the highest total, from the next deal,
      as the A.9 "new" choice). No "Not now".
    - **Asks expire when the asker leaves:** the list shows only askers who are online; the host drops an offline
      asker's question at its next write.
    - The asker sees "Asked: waiting for the host", or their seat.
    - **Watchers = No:** the host gets at most **one quiet toast per round**, "Someone asked to join", never more.
    - The A.17 "is it them on another phone?" question and the "left the table" question stay as popups: they are
      about a seat, not a join.
  - **Who's watching: a 👀 chip** (decided 2026-12-15: watcher names take no space):
    - A small "👀 2" chip, the same in the lobby and in rounds, hidden when nobody is watching.
    - Tapping it opens a popup with the names. For the host the popup also holds "Watchers can chat and react"
      (`wcr` → `watchersChat`, default on, today's behaviour), Mute per watcher (`mut` → `muted`: player ids, in
      the state so a new host keeps it), and "Give a seat" for a watcher who asked.
    - Muted watchers, or all watchers with chat off: the host drops their `ch` and `rx`, and their chat box and
      emoji bar hide ("The host muted you" / "Chat is for players at this table").
  - **Join/leave notices:** toasts built on each phone from presence changes, so there are no new writes.
    - "Priya joined" (a seated player comes online, or back after being away), "Rohan is watching 👀", and quieter
      "Priya left" or "Priya is away".
    - None for the presence the page finds on load, or for this phone's own presence.
    - Bursts within 3 s are grouped: "3 people are watching".
    - Mid-round: a small pill under the header that never covers the hand or the felt, and taps pass through it.
    - The host can turn off notices for watchers for the whole table (decided): a setting in ⚙
      (`wnt` → `watcherNotices`). Players' notices stay.
  - **Join alerts** (decided 2026-12-15): a short, soft synthesized chime plus a brief vibration
    (`navigator.vibrate`, skipped where unsupported, e.g. iPhone).
    - **New player** (a seat filled, or a seated player back): everyone at the table.
    - **New watcher or join ask:** the host only, and off when the host turns watcher notices off. (With watchers =
      No, an ask only gets the one quiet toast per round, no chime.)
    - At most one alert per 10 s, bundled like the toasts; none on the page's first load; none for your own join.
    - Never on top of the turn sound: an alert due within a second of "your turn" waits until after it.
    - Respects the sound setting (off: no chime and no vibration); the audio unlocks on the first tap, as the turn
      sound does.
  - **Mixed versions:**
    - New fields have defaults wherever they're read (no name; `maxPlayers` 8 when missing; watchers "link"; chat
      on; nobody muted; notices on; nobody asked).
    - An A.20 host ignores them all (no limit below 8, no mute, watchers can chat) and shows join asks as its popup.
      The settings take effect once the host is on A.21, which the update banner speeds up between rounds.
    - A.20 pages don't show the name, the 👀 chip, the badge, the notices or the alerts.
    - `e2e mixed` against A.20 (d2951c7), both ways.
  - **Admin:** the table name in the tables list and the Day view (archive summary key `tn`); the watcher count stays.
  - **Version:** A.21. No rules change. Stored keys: `tn`, `max`, `wch`, `wcr`, `mut`, `wnt`, `jn` (readable names
    above).
  - **Tests:**
    - **e2e:**
      - `settings`: the name on the setup screen and in ⚙; no Players stepper, new tables seat 8.
      - New `watchers`:
        - the 👀 chip (hidden with nobody watching) and its popup;
        - chat off and mute;
        - watchers = No: the players-only card, one ask per table, one toast per round;
        - the ✋ badge and list: handing over an AI seat; an ask expires when the asker leaves; no popup;
        - the notices (grouped, never on load);
        - the alert fires once for a burst of joins and not at all with watcher notices off (counted from
          `navigator.vibrate` and the chime's oscillator in the test page).
      - `aiseats`: join asks go through the badge, not the popup.
      - `xss`: the table name on every screen and in the invite.
      - `mixed`: both ways.
    - **Screenshot baselines:** new for 01-lobby, 02-setup and 03-settings-panel; the chip and the badge show only
      with watchers or asks, so the round screens stay identical.
    - **Unchanged:** the replay and `ai-sim`.
  - **Order** (a commit each): the name; the limit; the watchers setting and the 👀 chip; chat and mute; join asks
    and the ✋ badge; the notices and alerts; admin; then the checks and the version.

- **A.22 — Settings order and defaults** (done, live 2026-12-17, eb5755a; family test done; decided by Nikhil 2026-12-16; UI and defaults only,
  no stored keys or rules change)
  - The Table section (name, watchers, notices about watchers) comes last, after the turn timer, on the setup screen
    and in ⚙. The name's example is "e.g. Summer of 86".
  - New tables default to a points limit of 50 (about 3 rounds with 4 players). A table stored without a length
    (older than A.10) still counts as open-ended; a host's phone still remembers its last settings.

- **A.23 — Admin: reach, concurrency and bandwidth** (plan drafted 2026-12-17 and decided with Nikhil the same
  day; done, live 2026-12-17, 5783141, rules published first; family test and the Firebase console cross-check next)
  - **Goal:** measure before A.26 changes the protocol: who plays beyond the family, how close we get to Firebase's
    100-connection limit, and what a round really costs in downloads. Plus match stats. **One rules change** for all
    of it; game play and the table state (`t/<code>`) don't change.
  - **What exists today** (the plan builds on it):
    - `stats/tables/<code>` (created), `stats/rounds/<id>/dealt|done` (players, humans, AI, duration, AI won),
      `stats/players/<pid>` and `stats/visits/<day>/<pid>` (phones), all write-once from any page, admin-only to read.
    - The per-table event log (`t/<code>/log`) already holds a `match` entry (how it ended, length, rounds, champion,
      champion is AI), and it's archived on cleanup. It isn't counted anywhere, and anyone can write `t/`.
    - Admin reads `stats`, `feedback`, `admin`, `t` and `archive` once on open; "Exclude this device" marks Nikhil's
      phones (`admin/me`).
    - Every page opens a Firebase connection, the landing screen too. The state is one JSON string at
      `t/<code>/state`, rewritten whole by the host for every move, chat message and reaction; every phone at the
      table (players and watchers) downloads each write.
  - **Reach: tables by host** (decided by Nikhil 2026-12-17). Every view here is an estimate, and admin says so in
    one line: "Estimates: phones get reset, devices are shared, and a phone first seen after its table was cleaned up
    is missed."
    - **Developer devices:** the devices admin's "Exclude this device" already marks (`admin/me`), relabelled
      "Developer device (left out of player counts)". Nikhil marks each phone and computer he plays or tests on.
    - **New stats:** the table's creator in `stats/tables/<code>` (an optional `h` = player id, written once with the
      table), and `stats/seen/<code>/<pid>` = server time, written once by each phone the first time it opens a
      table (seated or watching), like the visits. Nothing stored today links phones to tables once a table is
      cleaned up.
    - **Primary split, by host** (the host = the phone that created the table):
      - **(a)** hosted by a developer device;
      - **(b)** hosted by another phone, with a developer device present at some point;
      - **(c)** hosted by another phone, with no developer device ever present.
      - Tables without a creator (created by an older page) show as "unknown host".
    - **Admin:** weekly counts of (a), (b) and (c), and two shares: (b)+(c) of all tables, and (c) alone. **These
      shares are the growth metric.** The tables in (c) are listed with their name, players, rounds and first seen.
    - **Secondary view, known versus outside:** the circle is the developer devices plus every phone that has been at
      a table with one of them; a table is known if any phone there is in the circle, outside otherwise. Weekly
      counts of tables and phones, with the same disclaimer.
  - **Concurrency: peak simultaneous connections.**
    - **New stats:** while a phone hosts, it writes `stats/conc/<UTC 5-minute slot>/<code>` = the number of phones
      online at the table (players and watchers), once per slot. About 12 tiny writes an hour per table.
    - **Admin:** "connected now" (the sum of online phones over live tables, from data admin already loads), and the
      peak per day for the last 30 days (the sum over tables in each slot, highest slot of the day). Amber at 60,
      red with a warning at 80 of Firebase's 100 (Spark plan).
    - **Known undercount:** phones on the landing screen, and pages left open in a background tab, hold a connection
      but sit at no table. Admin says so next to the number; the Firebase console's Usage tab is the true count, and
      the plan includes one cross-check against it on a family game day.
    - **The warning is in admin only** (decided): it can't send email or push without a server, and the master pause
      (A.24) covers emergencies.
  - **Bandwidth per round per table, from real games.**
    - The host counts, for each round: its state writes, their total size, and size × phones online at that moment
      (each listener downloads the whole string), split into moves, chat and reactions, and everything else.
      Added to `stats/rounds/<id>/done` as optional fields (`w` writes, `kb` written, `dl` estimated KB downloaded,
      `chat` its share); older pages simply leave them out.
    - **Not counted:** presence, host lease, the action queue and Firebase's own overhead (protocol and TLS, roughly
      10–30%). Admin labels it an estimate, and the cross-check against the console's Downloads for one day gives the
      factor.
    - **Admin:** median and p90 KB downloaded per round, by table size; per round per phone; the share that's chat;
      and the month's projection at the current pace. This is A.26's before-number (target under 300 KB per round
      per table).
  - **Match stats.**
    - **New stats:** `stats/matches/<id>/start` {at, code, length type and value, players, humans, AI, version} when a
      match's first round is dealt, and `.../end` {at, how (won / ended early), rounds finished, champion is AI,
      tie-break, version} when it ends. The engine emits `matchStarted` / `matchFinished` events (facts only), and
      sync writes them, like the round stats. The match id is the one `matchOver` already gets, made at the start.
    - **Admin:** matches started and finished, ended early, open-ended versus rounds versus points limit (and how
      many keep the 50 default), rounds per match, champion human or AI.
  - **Rules change** (published before the push; accepts A.22 and A.23 pages): the new `stats/seen`, `stats/conc`
    and `stats/matches` paths, write-once with known fields, sane sizes and the server time; optional `h` on
    `stats/tables/<code>`; optional `w`, `kb`, `dl`, `chat` on `rounds/<id>/done`; `stats/peaks/<day>` for admin
    only. A match's id is a push id (like a round's), since the 6-character match ids repeat across tables. Only admin reads them. `tests/rules.test.js` covers each.
  - **Storage:** `seen` is a few bytes per phone per table; `conc` about 30 bytes per table per 5 minutes while
    hosted. Admin's cleanup compacts `conc` older than 90 days into one peak per day (`stats/peaks/<day>`) and deletes
    the 5-minute samples (decided).
  - **Host keys and the master pause:** their own release, A.24 (decided), below.
  - **Mixed versions:** A.22 pages write none of the new stats; their tables count as unknown reach and miss from
    concurrency and bandwidth until the host updates. Nothing they read changes. `e2e mixed` against A.22 (eb5755a).
  - **Tests:**
    - `rules.test.js`: each new path, its fields and write-once, and A.22's writes still pass.
    - **e2e:** a new `stats` scenario: a short match writes `seen` for every phone, `conc` once per slot (with a
      frozen clock), round `done` with the bandwidth fields, and match `start` and `end`; admin shows the Reach,
      Concurrency, Bandwidth and Matches panels from seeded data, including the 80 warning. `admin` updated.
    - **Replay:** the states gain one key, `msid` (the match's stats id, kept in the state so a new host can record
      the end); nothing else changes. Re-record its baseline from A.22 first, then compare. The game screenshots stay
      identical; the two admin screenshots (09, 13) shift by about a pixel as the page above them grows.
  - **Fix in A.23** (Nikhil's report, 2026-12-17; the bug dates from A.10): once a match is decided, the host can
    change the game length before Play again, which starts the next match with it. It stays locked mid-match. An A.22
    host keeps the lock until it updates.
  - **Version:** A.23. **Order** (a commit each): rules and their tests; match stats; `seen` and Reach; `conc` and
    Concurrency; bandwidth; admin panels; the checks and the version. Then the cross-check against the Firebase
    console on a family game day.

- **A.24 — Host keys and the master pause** (decided by Nikhil 2026-12-17; plan drafted and its open points
  decided the same day; one rules change; done, live 2026-12-17, 30bb6d9, rules published first)
  - **Goal:** two emergency levers for admin, both off by default, so nothing changes for the family until one is
    needed: stop new tables (the pause), or let only people with a key start them (host keys). Tables in progress
    always carry on, and anyone can still join an existing table by its link.
  - **What exists today** (the plan builds on it):
    - `t/<code>` is open to read and write. A table comes into being with its first write (the opening phone's
      presence, `online/<pid>`, then the host lease and the state); nothing else marks "created".
    - "Start a new table" (`host`) and "Start my own table" (`newtable`) make a random code and open it; "Reopen my
      last table" opens a code that may have been cleaned up, which creates it again. A link to a cleaned-up table
      does the same.
    - Admin already reads `admin/…` once on open and writes there (the developer-device mark).
  - **How the rules tell "creating" from "using":** at `t/$code`, `.write` becomes "the table already exists, or
    creating is allowed". Firebase evaluates a parent's `.write` with the data at the parent, so a write anywhere
    under an existing table (presence, moves, chat, the lease) passes as today, and the first write of a new table
    is the one checked. Deleting needs the table to exist, so cleanup and leaving are unaffected.
    - Creating is allowed when `cfg/pause` isn't true and, if `cfg/keys` is true, the creating write carries a valid
      key (below).
    - **Edge:** a table that never got a state (the host left on the setup screen) vanishes when its last phone
      leaves; reopening it then counts as creating. Fine: it was never played.
  - **Master pause:**
    - `cfg/pause` (true or absent): readable by everyone, written by admin only.
    - **New pages** read it before "Start a new table" / "Start my own table" and when a link or "Reopen" finds no
      table. While it's set, the landing screen shows "New tables are paused for now; tables in progress carry on"
      in place of "Start a new table"; links to existing tables work as usual. A link to a table that no longer
      exists (cleaned up), "Reopen my last table" for one, and a page that loses the race (the pause is set while it
      creates) all show the same paused message, never "connecting…" (decided).
    - **Older pages** (A.23 and before) are stopped by the rules: their writes to a new code are refused. What they
      show then is measured in e2e (probably "connecting…"); acceptable for an emergency switch, and their update
      banner brings them to A.24.
    - **Admin:** a "Pause new tables" switch at the top of a new "Host access" panel, with a confirmation, and a red
      "New tables are paused" line at the top of admin while it's on.
  - **Host keys** (`cfg/keys`, the "keys required" switch, off by default):
    - **A key:** 10 random characters (`[a-z0-9]`), made by admin with a name ("Pune cousins"). Stored at
      `hk/<key>` = {name, at} (admin only: nobody can list or read keys; the rules still read them).
    - **Sharing:** admin shows a link, `…/badam7/?key=<key>`, with Copy and WhatsApp buttons. Opening it stores the
      key on that browser (`sl.hkey`), removes it from the address bar and says "Host key saved: you can start
      tables". A key can also be pasted on the landing screen. Like the developer-device mark, it's per browser.
    - **Creating with a key:** the new page's first write to a new table is the key itself, `t/<code>/hk`, before
      presence or anything else. The rules accept it when `hk/<that key>` exists.
    - **Revoking:** admin deletes `hk/<key>`. Tables already made with it carry on; the next table it tries is
      refused, and the page says "This host key no longer works; ask for a new link" and forgets it.
    - **Without a key, while keys are required:** the landing screen shows "Starting a table needs a host key"
      (with the paste field) in place of "Start a new table". Joining by link works as usual.
    - **Older pages** send no key, so with keys required they can't start tables (refused by the rules, as with the
      pause) but still join existing ones.
    - **Admin:** in "Host access": the "Keys required" switch (it warns if no key exists yet), "Make a key" (name),
      and the list: name, made, tables started with it, last used, Revoke (with a confirmation).
    - **Tables per key:** `stats/tables/<code>` gains an optional `k`, the key (validated against `hk/`;
      stats are admin-only to read; decided).
  - **Decided** (Nikhil, 2026-12-17):
    1. **The key leaves the table at once:** the creating phone deletes `t/<code>/hk` right after its presence is
       written (the rules allow it: the table exists by then). A watcher who opens the link afterwards can't read it
       (e2e checks it).
    2. **Tables per key** are counted in admin-only stats (`k` on `stats/tables/<code>`).
    3. **No exception for developer devices:** with keys required they need a key too (one named "Nikhil").
    4. **The pause blocks every new table,** links to cleaned-up tables included; those show the paused message.
  - **Rules change** (published before the push; accepts A.23 and A.24 pages while both switches are off):
    - `cfg`: `.read: true`; `pause` and `keys` booleans, written by admin only.
    - `hk/<key>`: admin only to read and write; {name (1–40 characters), at}.
    - `t/$code/.write`: `data.exists() || (root.child('cfg/pause').val() != true && (root.child('cfg/keys').val() !=
      true || root.child('hk').child(newData.child('hk').val() + '').exists()))`, written so a missing `hk` can't
      match a key.
    - `stats/tables/<code>`: optional `k` (point 2).
    - `tests/rules.test.js`: each switch on and off; existing tables keep working (presence, state, moves, leaving,
      cleanup); valid, missing, wrong and revoked keys; a key on an existing table changes nothing; A.23's writes
      pass with both switches off.
  - **Mixed versions:** with both switches off, nothing changes for any page. With either on, A.23 pages can't
    start tables (refused) but play existing ones; A.24 pages explain why. `e2e mixed` against A.23 (5783141).
  - **Tests:**
    - **e2e:** a new `access` scenario: the pause (the landing message, an existing table still plays and accepts a
      join, a new code and a cleaned-up link refused, an A.23 page refused), the key link (saved, address bar
      cleaned), starting with a key, no key, a revoked key (message, key forgotten), the key gone from the table
      (a watcher who opens the link afterwards can't read it), and admin's panel (both switches, making, listing and revoking a key, tables per key).
    - **Screens:** the landing and game screens stay identical with both switches off; admin's shots (09, 13) shift
      for the new panel; the replay stays identical.
  - **Version:** A.24. **Order** (a commit each): rules and their tests; the pause (pages, then admin); host keys
    (pages, then admin); the checks and the version.

- **A.25 — Chat redesign** (plan drafted 2026-12-17; open points decided by Nikhil 2026-12-18; built on branch
  `a25`, not pushed; as built: the notes marked "As built" below and CHANGELOG.md. Layout mockups in
  `docs/chat-redesign/`: `3-players.png`, `5-players.png`, `8-players.png` at 390×844, and `typing-mode.png` at
  3, 5 and 8 players on an iPhone SE (375×667) and a large phone (430×932). They are the real page with the proposed
  elements drawn over it; the keyboard is simulated.)
  - **Problem:** 💬 opens a panel at the top that covers the seats and the pile (the first column of each mockup), so
    people rarely chat. Messages pop up at the top of the screen, away from whoever said them.
  - **What exists today** (the plan builds on it):
    - `chat` in the state: the last 40 messages, each `{w: author name, t: text, at}`, up to 200 characters; sent
      through the `ch` request; the host adds them. A message doesn't say which seat sent it (reactions do: `k`).
    - The emoji bar at the bottom: 💬 (with an unread count) and six one-tap reactions.
    - New messages show as bubbles at the top, 2 at a time, for about 5 s. Watchers may chat unless the host says no
      (A.21).
  - **1. Speech bubbles at the seat:**
    - A new message shows in a bubble at the sender's seat for about 4 s, then fades.
    - **Where:** in the band between a seat row and the pile: below a seat in the top row, above one in the bottom
      row, with a tail pointing at the seat. It is exactly as wide as the seat's column, so neighbouring bubbles never
      overlap (the first 8-player mockup let them overlap; the final one doesn't), and at most 2 lines long, then "…".
      Tapping a bubble opens the history.
    - **One bubble per seat:** a newer message from the same seat replaces it, so even 8 at once never pile up.
    - **Never over the hand or the pile:** the table always keeps a band at least 44 px (2 lines) high above and below
      the pile. Today the band is about 75 px at 390×844 at every table size; typing mode reserves it explicitly.
      - **As built:** those 75 px were the empty ends of the piles mid-round; a pile that reaches its A or K fills
        them. So every round now has two fixed bands, 40 px each (plus the 7 px gaps already there), between the seat
        rows and the pile, and the pile's strips give back the space where they can (`--bands` in the strip-height
        formula). With bubbles off in ⚙ the bands go.
      - **The round fits** (Nikhil, 2026-12-18, after trying it: on small phones the cards needed scrolling): with
        the table at the top, the felt, the turn bar, two rows of my cards and the emoji line always fit. The pile
        narrows only as far as needed (`fitBoard` in `board.js`; never below 150 px; a third row of cards may
        scroll). On phones under 700 px tall the bubbles are one line, so the bands take 22 px each instead of 40.
        Measured pile widths: 360×640 203 px and 375×667 228 px (A.24: about 340); 360×740 263; 390×844 and taller
        unchanged.
    - **How long** (decided): 4 s, plus a second per 30 characters, up to 7 s.
    - Your own message bubbles at your seat too, as the sign it was sent.
    - **Watchers' messages:** one line at a time where the table's notices already show (over the header, as A.21's
      pill; while typing, just above the input): "👀 Nikhil: go Aaji, go!".
    - The bubble text also goes to the existing screen-reader live region.
  - **2. Quick tray (💬):**
    - 💬 opens a tray above the emoji bar and below the table: short phrases in two rows that scroll sideways, then
      "Type a message…" and "History · 3 new". One tap on a phrase sends it and closes the tray.
    - **No emoji row:** the reactions stay one tap away in the bar as today. (A first mockup put them in the tray as
      well; it grew tall enough to cover the bottom row of seats.) The tray never covers the table; on a short screen
      the phrases take one row.
    - **Phrases:** 8, in the plain tone (PERSONALITY.md's Ghar / Plain): "Nice one! 👏", "Wah!", "Shabbas!", "Arre,
      nothing for me", "Hurry up 😄", "Good game 🙏", "One more round?", plus one from the game (Badam 7: "Who's
      sitting on the 7s?"). The wording lives in the UI; a game module may add phrase ids, never sentences. The
      personality layer later swaps the bank by mood and household, keeping the ids.
    - A phrase is sent as an ordinary message (its text) with a phrase id, so older pages show the text and a later
      bank can show it in the reader's own words.
  - **3. History:** "History" (or tapping a bubble) opens a sheet over the lower half: the messages in the seats'
    colours, watchers in italics, and the input at the bottom. It's closed by default. The unread count on 💬 counts
    the messages since it was last open.
  - **4. Typing mode** (Nikhil's addition):
    - **The layout:** "Type a message…" (or the history's input) opens the keyboard. The input bar sits just above
      the keyboard, where the hand was. The hand, the status line, the scores and the header are hidden while typing.
    - **The table fits the space above:** the seats and card counts keep their size and the full width. Only the pile
      shrinks, through its own size variable (the strip height `--st` and the card size), not a CSS transform. It
      keeps the 44 px bubble bands above and below.
      - In the mockups that leaves the table 317 px on an iPhone SE (667 px screen, about 260 px of keyboard) and
        506 px on a large phone (932 px, about 336 px of keyboard). Nothing overlaps at 3, 5 or 8 players.
      - Shrinking the whole table instead (the first try) left it as a narrow strip on the large phone.
    - **Keyboard height:** from `visualViewport` (its `resize` and `scroll` events: height and offsetTop). iOS
      Safari doesn't resize the page for the keyboard and Android Chrome does, so the bar is placed from the visual
      viewport on both. Without `visualViewport`, the input simply sits at the bottom and the page scrolls, as today.
    - **My turn while typing** (as changed 2026-12-18): the keyboard stays, the normal turn alert plays, and a
      warning above the input offers "Play now", which closes the keyboard, keeps the draft and shows the hand. 💬
      reopens typing mode with the draft.
    - **Send keeps the keyboard open** (the Send button never takes the focus; Enter sends too), for quick
      back-and-forth, until a tap outside the input or Play now.
    - **The round's show or the champion screen** closes typing mode the same way, keeping the draft.
  - **5. Settings and access:**
    - **Mute:** "Chat bubbles: On / Off" in ⚙ My settings, per phone. Off hides the bubbles and the watchers' line;
      messages still count on 💬 and stay in the history.
    - **Reduced motion:** bubbles, the tray and the sheet appear and disappear without fading or sliding.
    - **44 px:** every phrase, button, Send and Close, and each bubble (2 lines tall) as a tap target.
  - **6. Mixed versions:**
    - The stored chat stays one list, `chat`. New pages add two optional keys to a message: `k` → `playerId` (the
      sender) and `q` → `phrase` (a phrase id). They get schema entries, with defaults where read.
    - **A message without `k`** (from an A.24 host) goes to the seat whose player has that name, else to the
      watchers' line.
    - **Older pages** ignore `k` and `q` and show every message as today: the text is always there.
    - **The `ch` request** gains an optional phrase id; an older host ignores it.
    - No rules change and no extra writes: a message is still one state write, as today.
    - Per-move deltas (A.26) will move chat out of the state; `k` makes that easier.
  - **Tests:**
    - **e2e, a new `chat` scenario:**
      - a bubble at the right seat (by `k`, and by name for a message from an older host) and one per seat;
      - the 2-line clamp;
      - no overlap with the pile or the hand, by bounding boxes, at 3, 5 and 8 players on 375×667 and 430×932;
      - the tray sends a phrase (stored with its id), and the history count;
      - typing mode with a stubbed `visualViewport` and a shorter viewport: the table fits, the input sits above,
        my turn closes it and keeps the draft, 💬 reopens it, Send keeps the focus;
      - mute, and reduced motion.
    - `xss`: bubbles, the watchers' line and the history. `mixed` both ways, against A.24.
    - **Screens:** unchanged unless a bubble or the tray shows. New screenshots for bubbles, the tray, the history
      and typing mode.
    - **Before release:** a real iPhone and a real Android phone, since keyboards and `visualViewport` differ.
  - **Decided** (Nikhil, 2026-12-18):
    1. **Typing on my own turn** (changed 2026-12-18, after trying it: a message about the game may need to go out
       before my move): allowed. If my turn comes while I type, the keyboard stays, the turn chime plays as usual,
       and a red "🔔 It’s your turn · Play now" warning sits above the input; Play now goes back to the hand and
       keeps the draft for 💬. (First built as "no typing on my turn", with my turn closing the keyboard.)
    2. **A bubble stays** 4 s, plus a second per 30 characters, up to 7 s.
    3. **The phrase list** stays as above.
    4. **My own message** shows at my seat.
  - **As built** (beyond the plan):
    - In the lobby (no seat chips yet) and while a show covers the table, players' messages use the bubbles at the
      top, as before A.25. Watchers' messages always use the watchers' line.
    - A show starting closes the tray and the history too, not just typing mode.
    - The history's input is a "Type a message…" button that opens typing mode (the keyboard opens from that tap).
    - Typing mode keeps a 30 px line free between the table and the input for the watchers' line.
    - The module is `js/ui/chat.js`; the old chat panel and its code in `social.js` are gone.
    - **Settings in one order** (Nikhil, 2026-12-18): the one-line settings summary (the lobby's ⚙ Settings, the
      round-end line with Edit, other players' "Table: …" in ⚙) follows the setup screen: game length, hints, AI,
      timer, then the table's name and watchers. The ⚙ panel itself already did.
  - **Order** (a commit each): `k` and `q` with the host; bubbles; the tray; the history; typing mode; mute and
    reduced motion; the checks and the version.

- **A.26 — Per-move deltas** (needs A.23's measurements)
  - **Smaller writes:** send per-move changes (the card played, whose turn) instead of the full state, and move
    chat, history and logs out of the per-move payload. Target: under 300 KB per round per table.
  - **Compatibility:** needs a protocol bump and mixed-version handling. Use A.23's measurements for before and
    after.

- **A.27 — Voice chat** (after A.26)
  - **Opt-in voice per table**, off by default. Each player turns it on for themselves.
  - **How:** a WebRTC mesh between the players (3–6), with Firebase for signalling (offers, answers, ICE candidates
    under the table) and a TURN relay as the fallback when phones can't connect directly.
  - **Controls:**
    - a mute button for each player;
    - the host can mute others;
    - a "talking" glow on the speaker's seat chip.
  - **Watchers** listen only.
  - **iOS:** audio may only start after a tap, and it stops when the phone locks or switches apps. Show that state and
    offer a tap to rejoin.
  - **Bandwidth:** voice travels between phones (or through the TURN relay), not through Firebase, so it doesn't
    count towards the bandwidth target. Only the signalling messages do, and they're tiny.
  - **Trial on one table first,** before offering it to everyone.

- **Phase B — Cards and players** (game-agnostic visuals)
  - **Player icon:** the last card played, cards left, and a proportional mini fan.
  - **Own hand:** a traditional fan, grouped by suit. The first tap lifts a card; a second tap on it plays it.

- **Phase C — Landscape table** (after Phase B)
  - Wide screens (phone sideways, iPad, laptop) get a poker-style table with seats around the edge, built from
    Phase B components.
  - Upright phones keep the current layout. Web pages can't lock orientation.

- **Phase D — Music**
  - Optional background music, off by default, with a mute toggle.
  - Only royalty-free audio (e.g. a Pixabay track Nikhil adds) or synthesized via Web Audio.

- **Hosting**
  - **Own domain** (e.g. sattilavani.com or badam7.app). Move to Vercel or Firebase Hosting from a private repo, and
    minify and strip comments on deploy.
  - **Old links:** github.io links (including `?t=`) redirect to the new domain.
  - **Firebase:** add the new domain to Authorized domains.

- **Server-side game**
  - The engine runs on a server (Firebase Cloud Functions or similar); there's no host phone.
  - Each phone receives only its own hand.
  - Anonymous auth gives real player identity.
  - **Triggers:** strangers playing, money involved, App Store preparation, or nearing Firebase's limits.

- **Open tables** (after the server-side game)
  - A host can wait for strangers, not only friends with the link.
  - Players browse open tables by name (seats filled out of the maximum, whether watchers are allowed) and join one.
  - Enables "Yes (any)" watchers. Needs moderation basics: mute, remove, report.

- **Table personality** (after the server-side game and per-move deltas; design in PERSONALITY.md)
  - The host picks a mood (Ghar / Masti / Shaant) and a household (plain English by default); a game-agnostic
    narrator and AI characters speak at the moments each game emits.
  - Unveiled as one release, not piecemeal.
  - A live AI commentator is a later paid host extra (see App Store).

- **More games: 5-3-2, then Teen Patti, then 7-8** (after the server-side game)
  - 5-3-2 and 7-8: trick-taking modules on the game-module interface (see the sketch in ARCHITECTURE.md).
  - Hidden hands and trump calls need the server-side game.
  - Teen Patti is a betting game: chips only, never real money; hidden hands need the server-side game; the App
    Store rates simulated gambling, so check its age rating before launch.

- **App Store** (after the server-side game)
  - **Pricing:** free to download and join. Optional paid extras for hosts (card decks, table themes, music,
    personality packs and a live AI commentator), and a tip jar ("Buy me a chai").
  - **Audience:** Marathi and Indian diaspora families, via WhatsApp.
  - **Build:** one codebase (e.g. Capacitor), cross-play with the browser.

- **AI lab:** the Monte Carlo AI itself moved up to Expert AI (above), since it runs on the host phone within the
  time budget. Left for after the server-side game: ISMCTS, self-play tuning, a learned match win probability
  (spec v2.2, 11.1), measured in `mcsim` against the Monte Carlo AI.
  - **Match-context goal** (Nikhil, 2026-12-17; can run in `mcsim` any time): Expert's goal weights its own points by
    a factor k against the others' average, with k rising near the points limit or in a match's final rounds (k = 1
    is today's goal). The plain goals (own only, own × 1.5, closest rival) gave no gain over a whole match
    (`docs/ai/hard-ai-simulation-results.md`, "Round goal"), so measure where the context should matter: the
    closing-round decisions (rounds where someone may reach the limit) and match wins, with `mcsim/goals.js`, against
    the current Expert and Hard at 3–5 players. Adopt only if it clearly beats the current goal on match wins.

- **Research** (`mcsim/` in this repo; can run alongside)
  - The fast simulator is `mcsim/`; next: information-set Monte Carlo search, self-play learning, and a strategy
    report.
  - Public information only. Findings feed Expert AI and later tuning.

- **Portfolio**
  - A case study (decisions, testing, stats) and a short gameplay video.
