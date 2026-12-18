# Changelog

Newest first: date, what changed, commit. Add an entry after every change. The detailed plans of the phases so far
are under "Phase history" below; CLAUDE.md has the working guide and the roadmap.

- 2026-12-18: **A.25 released** (5d6b920, pushed to `main` on Nikhil's go after his iPhone test; no rules change). Live files checked: 45, all match; the live page reports A.25. e2e `mixed` now runs against A.25 (5d6b920). Next: Android and the family test.
- 2026-12-18: A.25 game view shows every row of the hand (branch `a25`, not pushed; Nikhil saw only the top row after leaving the chat): going to the game view scrolls a little further when the hand's last row would sit behind the emoji line, until a card's corner (36 px) of every row shows. e2e `chat`: a 13-card hand on 320×568 (three rows).
- 2026-12-18: A.25 scrolling (branch `a25`, not pushed; Nikhil: scrolled a little to see the chat, the page still jumped up in steps): no automatic scrolling in a round except to the game view on my turn, on Play now and on Send on my turn (the keyboard closes; off my turn Send keeps it open). The held game view (re-pinning after every layout change) and the scroll on closing the keyboard are gone. The steps came from Chrome's scroll anchoring: when the hand lost a row it kept the chat section in place by pushing the table up; `overflow-anchor: none` turns it off. The deal and round-end scrolls stay (Nikhil). e2e `chat`: scrolled down, the hand losing a row, moves and messages leave the page where it is; my turn and Send on my turn go to the game view.
- 2026-12-18: A.25 game view (branch `a25`, not pushed; Nikhil: after Play now the table was partly off the top, and playing a card scrolled further): new `js/ui/gameview.js`. During a round the page holds the game view, the table at the top as after a deal; after every redraw and layout change (ResizeObserver) it's put back. Scrolling by hand (touch, wheel, keys outside a field) lets go; a deal, my turn, Play now and closing the keyboard bring it back. Replaces the turn's and Play now's "scroll the hand into view" (`block: nearest`), which left the table cut off. e2e `chat`: Play now, a card played, scrolling away and my turn.
- 2026-12-18: A.25 speech bubbles (branch `a25`, not pushed; Nikhil: the line at the top vanished too quickly and was easy to miss): the newest message shows in a bubble at the sender's seat, over the felt (no space reserved, the table keeps its size): below a top-row seat, above a bottom-row one, overlapping only the seat's ring (never the cards-left box); one per seat, a neighbour's older bubble greyed but solid under the newest; at most 2 lines and 60% of the table; above the pile's cards (z-index 20), with the card just played (21) and reactions (22) above it; taps pass through. 5 s plus a second per 25 characters, up to 9 s. The line at the top stays for watchers, with bubbles off and in the lobby. ⚙ "Messages at the top" becomes "Chat bubbles" (same per-phone key `sl.bub`). The 💬 count unchanged (option 1). e2e `chat`: a bubble at every seat at 3, 5 and 8 players on two phones (touching its seat, inside the table, never over a count), the 5–9 s timing, a bubble while typing, bubbles off; `xss` covers the bubble.
- 2026-12-18: A.25 chat redesigned with Nikhil (branch `a25`, not pushed): the pile and cards were too small with the bubble bands, and the history was hard to reach. Bubbles, their bands, the pile fit (`fitBoard`), the 💬 tray and the history sheet are gone; the table is back to A.24's size. Instead: the newest message in one line at the top (the sender's seat colour on its edge, 👀 for watchers, 4–7 s; tap to go to the chat), and a chat section right under the hand (3 messages in view, the rest a scroll back, a tap shows a long one whole; the quick phrases in one row; "Type a message…"), with the points and recent moves after it; under the Players card in the lobby and the scores between rounds; none on the setup screen. 💬 goes to the section or back to a draft; its count is of messages that came while the section was out of view. Typing mode, the turn warning and the draft stay. ⚙: "Messages at the top" (same stored switch as the bubbles one). e2e `chat` rewritten (85 checks: the line, the section's place and size at 3/5/8 players on two phones, the A.24 fit with the pile at full width on six phone sizes, the count, phrases, typing, the line off, the lobby); `xss` and `mixed` follow the section. `sh tests/check.sh`: e2e 454 passed; compare: 01 (the section under the Players card), 04–06 (the table back to A.24's size, the section under the hand), 10–11 (the section under the scores); baseline re-recorded; lint passes.
- 2026-12-18: A.25 after Nikhil's local try (branch `a25`, not pushed): (1) the round fits again: on small phones the bubble bands pushed the cards below the emoji line. With the table at the top, the felt, the turn bar, two rows of cards and the emoji line now always fit: the pile narrows only as far as needed (`fitBoard` in `board.js`, never below 150 px; a third row of cards may scroll), and under 700 px tall the bubbles are one line (bands 22 px instead of 40). Measured: on 360×640 and 375×667 the cards overflowed by 75 and 59 px; now they fit, with the pile 203 and 228 px wide (A.24: about 340); 390×844 and taller unchanged. Found on the way: playable cards bob up, so rows are counted from layout positions. (2) Typing on my own turn is allowed (Nikhil): the keyboard stays, the turn chime plays, and a "🔔 It’s your turn · Play now" warning above the input goes back to the hand, keeping the draft. (3) The one-line settings summary (lobby, round end, other players' ⚙) follows the setup order: game length, hints, AI, timer, then the table's name and watchers; the ⚙ panel already did. e2e `chat` gains the fit on six phone sizes and the turn warning; `settings` checks the summary's order. `sh tests/check.sh`: e2e 483 passed; compare: only 01-lobby changed (the summary's order); baseline re-recorded; lint passes.
- 2026-12-18: A.25 chat redesign (branch `a25`, not pushed; no rules change; version A.25). Nikhil's decisions: no typing on my own turn (phrases and reactions still work), a bubble stays 4 s plus a second per 30 characters up to 7 s, the phrase list as planned, my own message at my seat. New `js/ui/chat.js` (the chat part of `social.js` and the old top panel are gone): a bubble at the sender's seat in fixed 40 px bands between the seat rows and the pile, as wide as the seat's column, 2 lines, one per seat, tap for the history; watchers' messages on one line (`#wline`); the 💬 tray (8 phrases, the game's own `sevens` last, sent with their id; "Type a message…"; "History · N new"); the history sheet (seat colours, watchers in italics, the unread count clears); typing mode (the input placed from `visualViewport`, everything but the felt hidden, `#board` narrowed until the felt fits; Enter and Send keep the keyboard; my turn and the round's show close it and keep the draft; 💬 reopens it); "Chat bubbles" in ⚙ My settings. Stored: chat messages gain `k` → `playerId` (the host stamps it) and `q` → `phrase`; the `ch` request gains `q`; a message without `k` (an older host) goes to the seat with the author's name. The game interface gains optional `phrases` (ids only). Found while testing: the bands are needed in every round (a pile reaching its A or K fills the empty ends the plan counted on), so the felt is 80 px taller in a round at 390×844 (the points line moves below the fold); the history sheet stayed open over the round's show, so a show now closes the tray and the history too. e2e: new `chat` (88 checks), `mixed` exchanges chat both ways with A.24, `xss` covers the bubble and the watchers' line; `access` accepts an older page that explains the pause itself (A.24 does). `sh tests/check.sh`: rules 242, admin measures 32, e2e 457, lint passes. compare against A.24: the replay, `ai-sim` and every screen identical except the three in-round screens (04–06: the bands); baseline re-recorded.
- 2026-12-18: **A.24 released** (30bb6d9, pushed to `main`; rules published in the console first, then checked live: `cfg` reads as empty for anyone, so both switches are off, and `hk` is refused). Live files checked: 43, all match; the live page reports A.24. A new table started on the live site from headless Chrome (`trorkn`, the setup screen, nothing refused); its stats count it as an outside table (c) in Reach, since that browser isn't a developer device. e2e `mixed` now runs against A.24 (30bb6d9).
- 2026-12-17: A.25 plan (draft, docs only, branch `a24`): chat redesign. Speech bubbles at the sender's seat (in the band between the seats and the pile, one per seat, as wide as the seat's column, 2 lines), watchers' messages in the notice spot, a 💬 tray of phrases (no emoji row: the bar keeps them), a history sheet, typing mode (Nikhil: the input where the hand was, the table fitted above the keyboard from `visualViewport`, closed on my turn with the draft kept, Send keeps the keyboard), a bubbles switch in ⚙, and `k` / `q` on chat messages for placement and phrase ids, old pages unaffected. Mockups: `docs/chat-redesign/` (the real page with the proposed elements drawn over it, 3/5/8 players; typing mode on an iPhone SE and a large phone). Later phases renumbered: per-move deltas A.26, voice chat A.27. `sh tests/check.sh` on A.24 (8fb3b45): rules 242, admin measures 32, e2e 365, compare identical, lint passes.
- 2026-12-17: A.24: version A.24 (every `?v=`, the `VER` marker, `js/version.js`; preloads fixed). Found by the checks and fixed: the new `.hkin` style had split the `button:focus-visible, input:focus-visible` rule, so buttons lost the gold focus outline (screen 07); the `access` test quoted a key selector that can start with a digit, and leaves the A.23 page's own uncaught refusal out of its error check. Seen: an A.23 page that tries to start a table while paused shows "Waiting for the host to open the table…" (its code can't explain; the rules refuse it, nothing is written). compare: everything identical (no baseline change: the Host access panel sits below admin's screenshots).
- 2026-12-17: A.24 pages and admin (branch `a24`, not pushed): new `js/sync/access.js` (reads `cfg` once; this browser's key in `sl.hkey`, from a `?key=` link, which is then taken out of the address bar, or typed). Landing page: while paused, "New tables are paused for now; tables in progress carry on" in place of Start (Reopen stays); with keys required and no key, "Starting a table needs a host key" and a key field. A creator's phone (new table, own link, Reopen) checks the switches first; if either is on and the table doesn't exist, it shows the paused or needs-a-key message and writes nothing, or writes the key alone as the table's first write. A refused key is forgotten ("This host key no longer works; ask for a new link"). A link to a missing table shows the paused message while paused. If the switches change mid-creation, the refused presence write is explained the same way, never "connecting…". Every host removes `t/<code>/hk` when it takes the table (Nikhil: a creator that drops must not leave it), and admin's cleanup deletes any left (and Close clears it). Table stats record the key (`k`). Admin: a Host access panel (pause, require keys, make a key with its link, Copy and WhatsApp, the list with tables started and last used, revoke) and a red line at the top while paused. Fixed on the way: `closeTable`'s presence removal is refused at a missing table under the new rule, now caught. e2e: new `access` scenario, 29 checks.
- 2026-12-17: A.24 rules (branch `a24`, not published or pushed): `t/$code` may be written when the table exists, or when creating is allowed: `cfg/pause` not true and, while `cfg/keys` is true, the new table's `hk` names a key at `hk/<key>`. `t/<code>/hk` must look like a key (10 of `[a-z0-9]`). `cfg` (`pause`, `keys`, booleans) readable by all, written by admin; `hk/<key>` {name, at} admin only. `stats/tables/<code>` gains an optional `k` (a key that exists). `tests/rules.test.js`: 242 checks, up from 189 (both switches off as today; paused; keys required; both; A.23's first writes); a deliberately open rule fails 8 of them, a key check that ignores the key 3. e2e `game` and `seats` pass against the new rules. Plan: Nikhil's four decisions recorded (the key deleted from the table right after creation, tables per key in admin-only stats, no exception for developer devices, the pause blocks cleaned-up links too, with the paused message).
- 2026-12-17: A.24 plan (draft, branch `a24`; docs only): the master pause (`cfg/pause`) and optional host keys (`cfg/keys`, keys at `hk/<key>`, the key as a new table's first write), told apart by the rules as "the table exists, or creating is allowed"; a Host access panel in admin; four open points for Nikhil (the key readable in the table, tables per key, keys for developer devices, the pause for cleaned-up links).
- 2026-12-17: **A.23 released** (5783141, pushed to `main`; rules published in the console first, then checked live: a new `stats/seen` write is accepted with the server time and refused a second time or with a client time; `stats/peaks` and reading `stats` are refused. The one test entry is `stats/seen/rulecheck/pcheck`, at no table, so admin ignores it). Live files checked: 44, all match; the live page reports A.23. e2e `mixed` now runs against A.23 (5783141).
- 2026-12-17: Fix (A.23, branch `a23`; the bug dates from A.10, 64fa9a8): after a match was decided, the game length stayed locked until Play again, so the host couldn't pick the next match's length. Cause: three checks locked it on `round > 0` (the engine's `changeSetting`, the ⚙ panel's lock note and `lengthEditable`), and `round` keeps its value until Play again resets it. All three now use `isMatchOn` (dealt and not decided; sudden death still counts as on). A deal while the standings show was already refused, so the new length only takes effect through Play again or back to the lobby. The last round's show keeps the decided match's length. An A.22 host still locks it until it updates. e2e `match`: the match ends, the host picks a 50-point limit, Play again starts the next match with it (state, `Limit 50` on every phone including an A.22 player and a watcher, the match stats `len pts`, `lv 50`) and it's locked again mid-match; the standings keep the old match's length. `check.sh`: e2e 336 passed, compare identical.
- 2026-12-17: A.23: version A.23 (every `?v=`, the `VER` marker, `js/version.js`; preloads fixed). `sh tests/check.sh`: rules 189, admin measures 32, Expert fidelity 500/500, e2e 326 passed (incl. `mixed` A.22 ↔ A.23 both ways, `adminstats`). Compare against the A.22 baseline: the replay differs only by the new `msid` key (all 183 states identical without it); the two admin screenshots (09, 13) shift by about a pixel because the new panels make the page taller above them, content unchanged; every game screen and `ai-sim` identical. Baseline re-recorded. Not pushed; the rules aren't published yet.
- 2026-12-17: A.23 admin (branch `a23`, not pushed): new panels Reach (tables by creator: (a) a developer device, (b) another phone with a developer device there, (c) no developer device ever there, unknown for older pages; weekly counts and the shares (b)+(c) and (c); the (c) tables listed; the known circle as a second view; the estimates disclaimer), Connections (phones at tables now, the daily peak for 30 days, amber at 60, a warning at 80 of 100), Bandwidth (median and 90th percentile per round, by table size, chat's share, the month's projection) and Matches. The calculations are in the new `js/admin/measures.js` (no DOM), tested offline by `tests/admin-measures.js` (32 checks, in `check.sh`), including that a table a developer device creates and hands off stays (a). Opening admin folds connection samples older than 90 days into `stats/peaks/<day>`. "Exclude this device" becomes the developer-device mark, labelled as per browser ("mark each browser you use"). New e2e `adminstats` (15 checks); `admin` unchanged and passing.
- 2026-12-17: A.23 recording (branch `a23`, not pushed): match stats (the engine emits `matchStarted` at a match's first deal and `matchFinished` when it ends; the id lives in the state as `msid` → `matchStatsId`, so a new host records the end; a reset match keeps its start without an end), the table's creator on `stats/tables/<code>` (`h`), `stats/seen/<code>/<pid>` once per page load, a 5-minute connection sample from the host (on presence changes and every minute), and each round's bandwidth on `rounds/<id>/done` from the host that dealt it (new `js/sync/usage.js`: UTF-8 size of each state write × the other phones online; chat and reactions counted apart). e2e `game`, `match` and `aiseats` check all of it, including that the creator stays after a hand-off (92 checks pass).
- 2026-12-17: A.23 rules (branch `a23`, not published or pushed): `stats/seen/<code>/<pid>` (server time, write-once), `stats/conc/<5-minute slot>/<code>` {n, at} (write-once), `stats/matches/<push id>/start|end` (write-once, known fields, no names), `stats/peaks/<day>` (admin only); optional `h` (the creator's player id) on `stats/tables/<code>` and `w`, `kb`, `dl`, `chat` on `rounds/<id>/done`. A.22 pages' writes still pass. `tests/rules.test.js`: 189 checks (was 109).
- 2026-12-17: A.23 plan decided (Nikhil): reach split by host (a: a developer device hosts; b: another phone hosts with a developer device present; c: no developer device ever present), weekly, with the shares (b)+(c) and (c) as the growth metric; known versus outside as a secondary view; both labelled estimates. The 80-connection warning in admin only; 5-minute samples kept 90 days, then one peak per day. Host keys (optional, off by default) and the master pause (new tables only) become A.24; per-move deltas A.25, voice chat A.26.
- 2026-12-17: A.22 family test done (Nikhil). Docs only (branch `a23`): the A.23 plan in CLAUDE.md (reach from a new `stats/seen`, concurrency from 5-minute `stats/conc` samples with a warning at 80, bandwidth per round on `rounds/<id>/done`, match stats in `stats/matches`; one rules change; host keys and the master pause proposed as their own release), with open decisions marked.
- 2026-12-17: **A.22 released** (eb5755a, pushed to `main`; no rules change). Live files checked: 41, all match; the live page reports A.22. e2e `mixed` now runs against A.22 (eb5755a).
- 2026-12-17: A.22: version A.22 (settings order and defaults, below). CLAUDE.md: A.22 is this release; the admin phase becomes A.23, per-move deltas A.24, voice chat A.25; a new AI lab item, the match-context goal. e2e: `startTable` picks Open-ended for the flows written for it (a 50-point first round can end a match); `settings` checks the new default. `check.sh` passes; `mixed` runs A.21 (2b19e2d) against A.22 both ways.
- 2026-12-17: settings order and defaults (Nikhil; released as A.22): the Table section (name, watchers, notices about watchers) moves to the end, after the turn timer, on the setup screen and in ⚙; the name's example reads "e.g. Summer of 86"; a new table's game length is a points limit of 50 (was open-ended). A table stored without a length (older than A.10) still counts as open-ended; a host's phone keeps remembering its last settings. e2e `settings` checks the order, the example and the default. New baselines: 02-setup, 03-settings-panel and the replay (its first write's `len` only).
- 2026-12-17: Expert's round goal checked (Nikhil's 4♥/J♣ position from a live game). Expert played 4♥ on purpose: its goal (the others' average points minus its own) values keeping Q♣ K♣ stuck. `mcsim/goals.js` compared own points only, own × 1.5 and the gap to the closest rival, in matches to 100 at 3–5 players against Hard and against Expert (750–2,500 matches each): own-only is far worse (4–14 points fewer match wins), own × 1.5 is level, closest-rival is slightly worse. The goal stays; nothing in the game changed. `tests/ai-cases.js` gains the position as Expert-only cases expecting 4♥ (the 1-card player in each of three seats; a case's `levels` limits which levels run it). Results: `docs/ai/hard-ai-simulation-results.md`, "Round goal".
- 2026-12-16: **A.21 released** (2b19e2d, pushed to `main`; no rules change). Live files checked: 41, all match; the live page reports A.21. e2e `mixed` now runs against A.21 (2b19e2d). Next: the family test, host reloads first.
- 2026-12-16: A.21: the host's ✋ badge pulses gently while any ask waits (a soft gold ring, no sound beyond the join chime); with reduced motion, a steady ring instead. e2e `watchers` checks both.
- 2026-12-16: A.21 pre-release checks: a stored seat limit (`max` 3–7, written by the earlier a21 build's stepper) is ignored: `seatLimit()` is always 8. e2e `seats` now checks the mid-round handover in full (the asker gets the AI's own hand, the seat order, every score and the turn unchanged, the round plays out with them) and that the ask comes only through the ✋ list, never also a popup; `watchers` checks a mid-match ask with five open seats (an open seat from the next round), an ignored ask (stays while the asker is here, they watch meanwhile), and asking again after leaving and coming back.
- 2026-12-16: A.21: the Players stepper is gone (Nikhil: the host often doesn't know how many will come). Every table seats up to 8 again, as before A.21; `maxPlayers` stays in the engine (8, no screen sets it) and the host no longer remembers it. e2e `settings` checks there's no stepper and new tables seat 8. New baselines: 02-setup, 03-settings-panel and the replay (`set.max` 4 → 8 only).
- 2026-12-15: A.21 on branch `a21` (not pushed; no rules change), built step by step:
  - the table's name (`tn` → `tableName`): a row on the setup screen and in ⚙ (host only, up to 30 characters, cleaned by the host), shown in the lobby above Players, in the WhatsApp invite ("Badam 7 at <name>! 🃏 …") and as the tab title; escaped (`xss` covers it). e2e `settings`: typed, cleaned, shown to a player, renamed in ⚙.
  - players per table (`max` → `maxPlayers`): a Players stepper (3–8) on the setup screen and in ⚙; new tables start at 4, older tables keep 8; never below the people seated or waiting; the host remembers it for the next table. The engine's seat checks use `seatLimit()` instead of the fixed 8; a full table shows no open seat or Add AI; the host note says "3–N players". e2e `settings` (4 by default, up and down, not below the seated), `seats` raises the limit for its five people.
  - watchers (`wch` → `watchers`: with the link, as before, or No; "Anyone" greyed until open tables), on the setup screen and in ⚙. With No, someone without a seat sees a "This table is for players only" card outside the lobby (no felt, hand, chat or round show) and the host drops their chat and reactions (`maySpeak`). Who's watching: a 👀 chip on the felt's top edge (hidden with nobody watching) that opens a popup with the names; from presence, on every phone (a new `presenceChanged` screen hook, the host's too). New module `js/ui/watchers.js`. New e2e `watchers`.
  - watchers' chat (`wcr` → `watchersChat`, default on) and Mute (`mut` → `muted`, player ids in the state, so a new host keeps them): both in the host's 👀 popup. The host drops chat and reactions from watchers who may not speak; their chat box and emoji bar hide, with a one-time "The host muted you" / "Chat is for the players at this table". e2e `watchers`: chat off and on, mute and unmute, each checked by writing the watcher's chat straight to the queue.
  - join asks never interrupt the host: they collect in a "✋ N want to join" badge on the felt (host only); tapping it opens a list with the seats to give (an AI's seat with its points, a held seat with a second tap, an open seat at the highest total), no "Not now". A request to join becomes an ask whenever the person can't simply sit (a match on, a round running, or now also a full table), and the host can answer outside a match too. Asks expire when the asker leaves (the host drops them on the presence change, and at its next control). With watchers = No: one ask per person per table (`jn` → `joinAsked`) and at most one quiet "Someone asked to join" toast per round. "Ask to take a seat" is now "Ask to join"; a watcher's round note always offers it. The 👀 popup has "Give a seat" for watchers who asked. The A.17 "back on another device?" and "left" questions stay popups. e2e: `watchers` (badge, no popup, one toast, once per table, expiry, handing over an AI seat), `seats`, `seatmemory` and `xss` use the badge and list.
  - join notices and alerts, from presence and the seats on each phone (no writes): "Priya joined", "Rohan is watching 👀", quieter "Kaka is away" / "Rohan left", grouped within 3 s ("3 people are watching 👀"), never for what a page finds on load or for itself; a small pill under the header (`#notice`) that taps pass through; the host's 👀 chip flashes. The join alert (`joinChime`: a soft two-note chime and one 35 ms buzz, nothing with sounds off, the buzz also follows Vibration): everyone for a new player, the host only for a new watcher or ask; at most one per 10 s; it waits until 1.2 s after "your turn". A table setting "Notices about watchers" (`wnt` → `watcherNotices`, default on) turns the watcher notices and their alerts off. New e2e `alerts`: one alert for a burst of three watchers (host only), none on the joiner's own phone, none with the setting off, and a new player alerts the other players.
  - version A.21 (every `?v=`, the `VER` marker, `js/version.js`; preloads fixed), so `mixed` runs the A.20 release's own code against these pages.
  - admin: the table's name under its code in the tables list, above "Now:" in the Day view, and in the archive summary (`tn` → `tableName`), so an archived table keeps it; escaped. e2e `admin` checks it.
  - checks: 44 px tap areas for the 👀 and ✋ chips and the popups' buttons; `mixed` against A.20 (d2951c7) both ways, now also an A.20 host keeping every A.21 field and A.20 players at a named table. `check.sh`: rules 120, Expert tests and cases, e2e 282 passed, lint. Compare against the A.20 baseline (with `--allow-header` for the सत्ती fix shipped since): only 02-setup and 03-settings-panel (the new Table rows) and the replay (only the four new default settings in every write) differ; new baselines saved. Docs: CLAUDE.md (status, tests), ARCHITECTURE.md (watchers.js, the new keys).
- 2026-12-15: Docs only (branch `a21`): the A.21 plan in CLAUDE.md (table name, players per table, watchers setting, the watcher list with chat, mute and giving a seat, join/leave notices; no rules change), with four decisions open (ad19144). Decided by Nikhil the same day: up to 8 players (default 4); hand an AI seat over to a watcher; watcher notices off for the whole table; watchers follow the game like a person beside the table (who played what, never hands) and can ask to join at any time (an AI seat, a leaving player's seat, or an open seat). Then (Nikhil): join asks never interrupt the host (one ✋ badge and a list; asks expire when the asker leaves; with watchers = No one ask per person per table and at most one quiet toast per round); watcher names behind a 👀 chip with a popup; join alerts (a soft chime and a vibration, bundled, at most one per 10 s).
- 2026-12-15: Header fix, shipped without a version bump (Nikhil checked it on his iPhone; styles only, so phones pick it up within about 10 minutes, no update banner): सत्ती showed as सत्‌ती with a visible halant. Yatra One's Marathi rules (chosen by the header's `lang="mr"`) lack the त्त conjunct; the header now shapes with the font's default Hindi rules (`-webkit-locale`, `font-language-override`) and keeps `lang="mr"` for screen readers. Mukta (the house rules line) was already right. `compare --allow-header`: only the header strip differs.
- 2026-12-15: A.20 released: `a20` pushed to `main` (d2951c7, no rules change); the 40 live files match the repo and the live page reports A.20. After the release (docs and tests only): CLAUDE.md marks A.20 live; e2e `mixed` runs against A.20 (d2951c7).
- 2026-12-15: A.20 on branch `a20` (not pushed; no rules change): three public levels, decided by Nikhil before the release:
  - the picker, seat badges, replace prompt, ⚙ summary and admin show Easy · Normal · Hard, and the public Hard is the `expert` level (the A.19 Hard is its fallback at 6+ players and on the time cap); hint "Hard: thinks ahead with simulations"; the word Expert shows nowhere (`PUBLIC_AI_LEVELS`, `AI_LEVEL_NAMES`) (d532522);
  - stored as before (`hard` plus the `expert` marker), so A.19 hosts play these seats as their Hard; a plain `hard` seat (an older table, or added by an older host) plays as the public Hard on an A.20 host (`publicAiLevel`, where `round.js` picks the style), its stored level unchanged. Internal levels unchanged in `ai.js`, `ai-sim.js`, `ai-cases.js` and the fidelity test;
  - the gaps first (`tests/ai-gaps.js`, 3000 rounds per view and table size; 11d9773): at 4 players, all three at one table, Easy 16.62, Normal 13.41, Hard 9.78 points per round (gaps 3.21 ± 0.63 and 3.64 ± 0.59); head to head 3.82 ± 0.42 and 4.34 ± 0.52 (the A.19 Hard: 2.91). Target 1.5: no tweak;
  - tests: e2e `game` (three levels, the hint, no "Expert" on the page), `aiseats` (the replace prompt offers Easy, Normal, Hard), `mixed` (new: an A.20 host plays a plain `hard` seat from A.19 and keeps its stored level), `expert-fidelity.js` checks the level-to-style mapping. Every screen identical (the picker isn't on the shot screens); the replay re-recorded (its Hard seat is now the expert level); `ai-sim` identical. `check.sh`: e2e 250 passed, everything else passes;
  - docs: CLAUDE.md, ARCHITECTURE.md, `docs/ai/ai-levels.md` (Hard is the simulations; "Hard's rules" is the fallback) and the results report.
- 2026-12-15: Docs only: the 19 ```latex blocks in `docs/ai/` (explainer 10, spec 9) are `$$ … $$` display math now, so GitHub renders them; formulas unchanged. Each renders in KaTeX with strict checks (no unsupported commands).
- 2026-12-15: A.20 step 3 on branch `a20` (not pushed; no rules change):
  - older pages read Expert as Hard: an Expert level is stored as `hard` in `set.ai` / a seat's `lvl`, with `expert` in `set.aix` / `lvx`, which only A.20+ reads and only while the old field still says `hard` (`$level` in the schema; the code only sees `aiLevel: 'expert'`). An A.19 host plays an Expert AI as Hard and keeps the marker; A.19 phones show "AI · Hard";
  - version A.20 on the branch (so `mixed` really runs A.19 pages against these);
  - `tests/ai-cases.js`: steps may list acceptable cards (Mavshi: J♥ or 3♣); Expert plays every case too (the Q♥ case is a near-tie for it at 200 deals: Q♥ on 3 seeds of 5, on every seed with 4000 deals);
  - `tests/expert-fidelity.js` in `check.sh`: 500 positions the same as `mcsim`, the time budget, mcsim's call and tactical-rule positions, the deal sampler (uniform, no broken constraints);
  - e2e: `game` (four levels fit at 390 px; stored as hard + aix), `aiseats` (an Expert seat stored for old pages, shown as Expert, plays a round; the replace prompt offers Expert), `mixed` (new host + A.19 players see the Expert AI as Hard; an A.19 host plays an Expert seat as Hard and keeps the marker), new `expertcpu` (decision times in Chrome: p95 at 1× 21–30 ms, 4× 71–124 ms, 6× 110–181 ms; max 197 ms; Hard never had to fill in);
  - baselines re-recorded from A.19 first (fresh, on this machine): every screen and the replay identical (the picker isn't on the shot screens); `ai-sim` differs only in the Mavshi case's name. `check.sh`: rules, Expert tests, cases, e2e 247 passed, compare, lint all pass.
- 2026-12-15: Docs only: `docs/ai/ai-levels.md`, how Easy, Normal, Hard and Classic play and how they differ (Expert points to the spec, the explainer and the results), with the levels' strength from the match tests (1e61f40).
- 2026-12-15: Match tests with the game's levels in the results report (`mcsim/seatings.js`: 50 sets × all 24 seatings of Easy, Normal, Hard and Expert on the same deals). To 100 points: wins Easy 63, Normal 162, Hard 437, Expert 538 of 1200; to 200: 26, 113, 496, 565; Expert about 0.75 points a round fewer than Hard. Also Expert against three Hards (2000 matches to 75: 29.3% won) and the duplicate Hard/Expert swap (2000 matches to 100: Expert 796, Hard 688) (fffa39c).
- 2026-12-15: A.20 (branch `a20`, not pushed): Expert is a level the host can pick: Easy · Normal · Hard · Expert, with the hint "Expert: thinks ahead with simulations (plays as Hard at 6+)" under the picker while Expert is picked; "Expert" in seat badges, the add and replace prompts, the settings summary and admin (all from `AI_LEVEL_NAMES`). Stored as `expert` for now (the field old pages read as Hard comes after the try-out). e2e `game`: four radios, the hint, and the four levels fit at 390 px with 44 px taps (416bff3).
- 2026-12-15: A.20 on branch `a20` (not pushed): the Expert AI ported from `mcsim` as `js/games/badam7/expert.js` and `expert-policy.js` (points goal, 200 deals in batches of 25, no new batch after 250 ms and Hard under 50 deals, endgame orders, the last 8 moves, calls read from `AiView.calls` with no threshold assumed, the tactical rule kept for instant moves); `pickCard('expert')` plays it at 3–5 players and Hard at 6+; `ai.pick` gets the host's clock (`env.now`). Not yet selectable (no UI or stored field). `tests/expert-fidelity.js`: 3000 seeded positions, the port and `mcsim` pick the same card in all 3000; the time budget falls back to Hard. Port decision time on the Mac, alone: p95 41 / 24 / 19 ms at 3 / 4 / 5 players. `ai-sim`, the replay and lint unchanged (a9e1966).
- 2026-12-14: `mcsim` (branch `a20`): experiments `size5`–`size8` (port settings, 1000 deals each). Points vs Hard: 5 players −0.40 ± 0.19, 6 −0.11 ± 0.15, 7 +0.01 ± 0.11, 8 +0.02 ± 0.09; decision p95 26 / 34 / 104 / 527 ms (6 runs at once). So Expert plays as Hard at 6–8 players. Results report and CLAUDE.md updated (66055e8).
- 2026-12-14: Docs only (branch `a20`): the Expert AI plan as A.20 in CLAUDE.md (decided by Nikhil: synchronous with a 250 ms cap, then spreading batches over the think time before any Web Worker; old pages see and play Expert seats as Hard; at 6–8 players Expert plays as Hard unless the benchmark shows it fast enough and clearly better; hint "Expert: thinks ahead with simulations"). The later phases move up by one (Table identity A.21, Admin A.22, Per-move deltas A.23, Voice chat A.24) (b523c08).
- 2026-12-14: `mcsim`: Nikhil's calls code merged (keeping the unclipped goal and repo paths); the tactical rule (spec 8.5: a Sure 1-card opponent ends the round before the AI plays again; highest-value card when they move next); rejection and tactical-rule logging, `analyze.js --pair`, `checks.js`. Results (500 deals, against Hard): 4 players −0.95 with calls at 2 cards, −0.89 at 3; 3 players −1.97; the rule changed 0 of 317 decisions where it fired (never weaker); 1.6–1.7 rejection tries per deal, cap hit in 2–6 of about 13,700 decisions; 3-card calls not slower (p95 about 30 ms). Results report updated; CLAUDE.md: the game changes a later calls table setting needs (`makeCalls`, and Hard's "no call" meaning Not sure) (9203939).
- 2026-12-14: Docs only: Sure / Not-sure calls merged into spec v2.2 (sections 1, 4.1, 4.2, 8.5, 11.4) and the results report (the calls results: about 0.05 points per round better; follow-up item 7); `docs/ai/hard-ai-explained.md` added (the maths behind the spec, with a note on what v2.2 changed); CLAUDE.md: how Expert reads calls, and the tactical rule.
- 2026-12-14: `mcsim`: the points goal is no longer clipped (rerun: 4 players −0.91 ± 0.38, 3 players −1.93 ± 0.56 points vs Hard, as before). Docs corrected: the simulator's Sure / Not-sure calls already match the game's (my review was wrong); Nikhil accepts 3♣ in the Mavshi case (a calculated risk), so that case will accept J♥ or 3♣.
- 2026-12-14: Docs only: decisions after reviewing `mcsim` (Nikhil): spec v2.2 (points-gap goal not clipped, in every round; match-aware goal behind a setting; the game's 8 moves; BlockRisk without passes, pass-aware deferred; near-tie randomization in points; disputed cases settled by exact enumeration; the simulator must call Sure / Not sure as the game does); a follow-up table in the results report; CLAUDE.md: Expert AI is now the Monte Carlo AI with its before-porting steps, AI lab and Research updated, `mcsim` in How to test; the mcsim README lists the open items (451b66d).
- 2026-12-14: Docs and research (nothing the pages load): `docs/ai/` holds the Monte Carlo Hard AI spec v2.1 and its simulation results; `mcsim/` holds the offline simulator (paths made relative to the repo; `cases.js` reproduces the report: 2 of 3 cases pass, Mavshi plays 3♣); CLAUDE.md lists both (07ad8c8).
- 2026-12-13: A.19 released: pushed to `main` (761e883, no rules change); the 38 live files match the repo. After the release (00c8b7b, docs and tests only): CLAUDE.md marks A.19 live; e2e `mixed` runs against A.19 (761e883).
- 2026-12-13: A.19 continued on branch `a19` (not yet pushed; no rules change, nothing stored changes; b734ffe):
  - Hard is a hybrid (chosen by Nikhil): the first draft's blocking and tempo scores minus `mix` × the expected points of a new model (p_end from card counts, calls, who can still play and turn order; a run of its own coming turns; blocking that fades into shedding), retuned together. Nikhil's cases in `tests/ai-cases.js` (Mavshi at 1 card: J♦ Q♦ K♦ then J♥, not 3♣; an opponent at 1 card behind players still playing: Q♥ before A♠ 2♠ 3♠; the 3-then-10 endgame), run by `ai-sim`; the tuner rejects weights that fail them. Normal's careful moves use the model with half Hard's w and ± 40% noise on p_end (slip stays 35%; 0.49 of the way from Easy to Hard). Simulator, 3–8 players: Hard against A.18's Hard 11.92 vs 13.05 points per round, others 12.68 vs 12.29, win index 0.99 vs 1.01; Normal against A.18's Normal 10.05 vs 10.54. The model alone was level with A.18 on wins but about 0.35 points per round weaker than the first draft; the hybrid is level with the first draft on points and plays the cases. Opponent reading (soft evidence from holding or choosing cards) was tried and dropped: no gain even with the round's whole history. `ai-sim`: `KEYS`, `TROUNDS`, `HIST=all`, `OLD=`, the cases, and a by-table-size table in `--before-after`. `ROUNDS_ESTIMATE` rerun (50 points at 4 players ≈ 3 rounds);
  - a match the host ends early (with a finished round) gets the champion show and the podium on every phone, labelled "Match ended early · after N rounds", places from the finished rounds with ties shared, and the feedback card after 1 round (was 2); with no finished round every phone shows a "Match ended" note, read from the status line the host already writes (no new writes; older hosts work too). The event log already recorded early ends. e2e `match` ends after 2 rounds and after 0 rounds; new baselines for the replay, `ai-sim`, 02-setup and 03-settings-panel (the estimate); every other screen identical; `mixed` against A.18 passes.
- 2026-12-13: Roadmap: A.20 join/leave notices (toasts from presence data, no new writes) (docs only) (e53b959).
- 2026-12-12: Phase A.19 on branch `a19` (not yet pushed; no rules change, nothing stored changes):
  - merged `cleanup-race` (5e2e8ff); the plan in CLAUDE.md (cb131e7);
  - name: Badam 7 (59fb5d2): titles, headers, the WhatsApp invite and the module name; सत्ती लावणी stacked under the title on every screen (side by side they don't fit next to the header buttons at 390 px; at 320 px the title clips as before); the house rules add "Known in Vidarbha as Satti Lavani". `compare --allow-header`: only the lobby differed outside the header (the rules line), then new baselines;
  - Hard and Normal AI (a65031e): Hard gets a danger score, blocker values in points, pass evidence, A/K tempo, early Q/K shedding and the endgame order; Normal's non-slip moves get their own plainer blocking weights (slip stays 35%, Normal sits 0.49 of the way from Easy to Hard); Easy and Classic unchanged. Simulator (4000 rounds per table size, 3–8 players): Hard against A.18's Hard leaves itself 13.25 points per round vs 14.11 (better at every table size) and the others 13.88 vs 13.47; win index 1.016 vs 0.984 (within noise). Normal against A.18's Normal: 10.10 vs 10.62 points, others 10.44 vs 10.28. Mixed tables: Hard's win index 1.31 (A.18: 1.23). `ai-sim` gains `--before-after` (against A.18's AI, frozen in `tests/ai-a18.js`), an "others left with" column and the 3-then-10 endgame check. `ROUNDS_ESTIMATE` rerun (games are shorter at 4+ players); new replay and `ai-sim` baselines, every screen identical; `mixed` against A.18 passes; version A.19.
- 2026-12-12: Docs: PERSONALITY.md design and roadmap entries; Teen Patti planned after 5-3-2 (6194cdd).
- 2026-12-12: Test harness fix (tests only): right after a release the previous page and this one share a version, and the harness served every page's modules from git (the release), so changes made since went untested. Now it serves the working copy when the versions match. The admin cleanup race fix stays on branch `cleanup-race` for A.19 (84e9b30).
- 2026-12-10: Admin cleanup race fixed (branch `cleanup-race`, 682bb95, for A.19; admin only, needs a version bump to reach browsers):
  - the cause: when two admin tabs clean up at once, the late tab's claim found the table already archived and removed, wrote its lease (bringing the table back as a lease-only stub) and archived the stub a second time ("nogame");
  - the fix: if the claim left only our own lease but the table had more when listed, give the lease back (which removes the stub) and skip it;
  - e2e `cleanup2` now forces that order every time (a `hold` hook in `tests/fakefb.js`) and checks no stub is left; it failed every time without the fix and passes every time with it;
- 2026-12-10: A.18 released: pushed to `main` (61ccd2c, no rules change); the 37 live files match the repo. After the release (d3cffd7, docs and tests only): CLAUDE.md marks A.18 live; e2e `mixed` runs against A.18 (61ccd2c).
- 2026-12-10: A.18 fix (4a0063f): no lobby flash before the setup screen. The page drew its empty placeholder state (and, after a reload, the table's state) as a guest's lobby until its first lease check made it host. Now a creator's page shows no panel until that check answers, so the first screen is ① Settings after "Start a new table", a reload during setup and "Reopen my last table", and the host's own lobby after a reload. Joining players are unchanged. New e2e `firstscreen` records every screen from the first frame.
- 2026-12-10: A.18 approved by Nikhil after a look on the branch; CLAUDE.md marks it done and adds the private-preview tip; ARCHITECTURE.md lists the forward bar and the style tokens (docs only) (2646ebe).
- 2026-12-09: A.18 follow-up (aac03ea): a bar fixed above the emoji line holds whatever moves the game forward (the host's Deal + WhatsApp invite, Deal next round, Play again; Take a seat for someone without one), so it never needs scrolling; the panels no longer repeat those buttons; Rounds starts at 4 and Points limit at 50 (≈ 4 rounds); e2e checks the Deal button is on screen in the lobby and at round end; new baselines for 02-setup and 03-settings-panel.
- 2026-12-09: Phase A.18, lobby and host UI polish (927fd77; UI only, no stored-key or rules change):
  - lobby: the felt shrinks to a strip of the four 7s; one Players card (a row per seat with a coloured initial, online dot, You / ★ Host / AI level / away badges, 44 px ✕ to remove; open seats with "+ Add AI" and "Invite", or "Open seat") replaces the tiles and the list; Deal and WhatsApp invite side by side (Deal greyed until 3); "Take a seat" first for guests; quiet footer (Copy link, Start my own table, Leave table); the Invite box only during rounds. On an iPhone SE, Deal moved from 1026 px to 504 px (the screen ends at 622 px);
  - host settings: a folding "⚙ Settings · summary · Change" section in the lobby; the setup screen shows two steps ("① Settings – ② Add players") with Next at the top and the bottom; game length as Open-ended / Rounds / Points limit with − value + (points step 25, typing still free), switches for hints, − value + for AI think time and the turn timer; the ⚙ panel uses the same rows; 44 px tap targets in the lobby, setup and ⚙;
  - styles: spacing tokens and button roles (secondary, share, quiet, icon) in styles.css;
  - version A.18 (not "A.17.1": the update check only reads `A.<number>`), so the roadmap moved up by one (Hard AI is now A.19);
  - e2e: tests use the new controls; the replay types 3 rounds (same 176 states); new baselines for 01-lobby, 02-setup and 03-settings-panel, every other screen identical; `mixed` against A.17.
- 2026-12-08: After the A.17 release (2f14243, docs and tests only): CLAUDE.md marks A.15–A.17 live; e2e `mixed` runs against A.17 (0fd9a12) and reads the previous release's version from its page; `settings` makes the older-page player report an older version when the previous release is this version.
- 2026-12-08: Phase A.17, table hygiene (e580fdc, not yet pushed):
  - admin Tables panel: every table with host, seated, watchers, status (abandoned after 2 h quiet mid-game), rounds, created, last activity, version; Close… with a confirm;
  - automatic cleanup when admin opens (plus a button): nobody online, the host lease over an hour old, and quiet for 24 h (never dealt, finished, no game) or 48 h (abandoned). Each table is first archived to `archive/<code>`: summary and full event log. Safe with two admin tabs; never touches an active table;
  - the Day view reads archived tables;
  - seat memory: "reconnecting…" for 30 s after someone drops; the same name on another device asks the host ("Back on another device?"); seats held for someone who left are marked, listed last and need a second tap;
  - closing leaves a `t/<code>/closed` marker that A.17 phones obey;
  - rules: `archive/` admin only (publish before pushing); rules tests 120;
  - e2e `cleanup2` and `seatmemory`, the admin test reworked, `mixed` against A.16; game screens identical to A.16, new admin Tables screenshot; `fbplaces` stamps its tables with the real time (its fixed fixture date had aged past the 12 h close); version A.17.
- 2026-12-08: Roadmap: A.22 Voice chat added after A.21 (docs only) (6d59770).
- 2026-12-08: Roadmap: A.18 strategy by situation (block higher cards in a neutral game, shed high cards when likely to lose, always shed Q and K early) and ideas to try (docs only) (38c2d92).
- 2026-12-08: Roadmap: A.18 reworded around the goal (others left with the most points, the bot with the fewest); endgame when sure of going out plays the card that opens least first and holds the high-card block last (3 then 10 example); Normal is "nasty" on ~65% of moves (docs only) (76d7fa3).
- 2026-12-08: Roadmap: A.18 (Hard AI) adds shedding high cards first, deliberate blocking, endgame order (highest first), strength by level (Easy unchanged, Normal ~65%, Hard always), and before/after measurement with `tests/ai-sim.js` (docs only) (b275a42).
- 2026-12-08: Phase A.16, discoverable feedback (6f6abd6, not yet pushed):
  - the header button reads "📝 Feedback" (no bare star);
  - the panel and a new "Enjoying the app?" card use a four-choice rating (👎 Needs work · 👌 OK · 👍 Good · ❤️ Love it; one tap sends) with an optional "What should we improve?" box;
  - the card appears on the round scores screen (first-timers, once per session, from round 2; a quiet link otherwise) and on the final standings (once per match; after a champion, or after a match ended early with 2+ rounds);
  - only for seated people, never during a turn;
  - feedback saves rating (`q`), source (`src`), game (`g`) and rounds (`rd`); stars from older pages are still accepted;
  - admin shows counts by rating and by source;
  - rules updated (5 lines; publish before pushing); rules tests 111;
  - e2e `fbplaces`, feedback checks in `mixed` both ways, 3 new screenshots; version A.16.
- 2026-12-05: Unknown game id: a table whose game this page doesn't know shows "This table uses a newer game. Please reload to update." with a Reload button and writes nothing (no presence, lease, state or stats); a missing id is still Badam 7 (869975a). Behavior-neutral for every existing table. e2e `newergame`.
- 2026-12-05: CLAUDE.md cleanup; roadmap and design goals (multi-game engine, efficiency) added (docs only) (50a2484): CLAUDE.md is a working guide; this file holds the history; per-phone rendering notes moved to ARCHITECTURE.md.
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

## Phase history

The plans as written when each phase was done (names of code from before A.15 refer to the old single-file page).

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

### Phase A.15 — modules and readability (done)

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

