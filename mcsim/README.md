# mcsim — Monte Carlo AI simulator (research, not part of the game)

Standalone Node simulator: the Monte Carlo AI from the spec (`docs/ai/hard-ai-strategy-spec-v2.md`, v2.1 stage 2; the spec is now v2.2)
against the live AI levels in this repo. Results: `docs/ai/hard-ai-simulation-results.md`.

Nothing here is loaded by `index.html` or `admin.html`, and `tests/lint.js` doesn't check it. It reads the repo's
`js/games/badam7/ai.js` and `tests/ai-cases.js` from the folder above (set `REPO=/path/to/badam7` to use another
copy). Needs Node 22.12+ (it `require`s the repo's ES modules).

| File | What it does |
| --- | --- |
| `core.js` | integer-card engine, spec heuristic, shared softmax policy |
| `mc.js` | Monte Carlo AI: pass constraints, completion-count deal sampler, rollouts, priority-order endgame, utility |
| `sim.js` | rounds and matches with any mix of bots (`mc`, `mc8`, `spec`, or the repo's `easy` / `normal` / `hard`) |
| `exp.js` | experiment definitions; `node exp.js <name> <shard> <shards>` writes `out/<name>.<shard>.json` |
| `analyze.js` | `node analyze.js <name> …` prints points vs the opponents, round wins, match wins, decision times, rejection tries and tactical-rule counts; `node analyze.js --pair <a> <b>` compares two experiments deal by deal (same deals, same shard count) |
| `runall.sh` | `./runall.sh <name> …` runs each experiment on two cores |
| `quick.js` | `node quick.js [K]`: two 4-player deals, MC against three Hards, with timings |
| `cases.js` | runs `tests/ai-cases.js` from the repo with the Monte Carlo AI |
| `test_sampler.js` | checks the deal sampler is uniform and valid |
| `checks.js` | hand-made positions for calls and the tactical rule (spec 8.5) |
| `goals.js` | which round goal Expert should play for (Dec 2026): a focal bot with goal `pts` (current), `own`, `own15` or `rival` against the current Expert or Hard in matches, seats rotated, compared set by set; `node goals.js <players> <hard\|expert> <goal> <sets> <shard> <shards>`, then `--report <players> <opp> <sets> <shards>` |
| `seatings.js` | matches with the game's Easy, Normal, Hard and Expert: per set, all 24 seatings on the same deals; `node seatings.js <limit> [sets] [shard shards]`, then `--report <limit> [shards]` |

Recommended settings for porting: K = 200 deals, `ctx = { mode: 'pts' }`, endgame on, `mc8` (the game's last 8 moves),
`useCalls: true` and `tactical: true`.

**Sure / Not-sure calls** (spec 4.2): `view.calls` per seat is true = Sure, false = Not sure, null = no current call (a
call counts only while its card count is the player's current count). At 1 card a call is a `cannotHold` constraint; at
2+ cards, sampled deals that don't match are rejected (200 tries, then the last is kept). No threshold is assumed:
`callAt` in `sim.js` / `exp.js` sets the table's (2 today, 3, or 0 for no calls). **Tactical rule** (spec 8.5): a Sure
1-card opponent ends the round before Expert plays again; if they move next, Expert plays its highest-value legal card,
otherwise the search runs with single moves and each simulation stops at their turn. `audit: true` (experiments only)
counts the decisions where the rule changed the choice.

**Open items before porting** (decided 2026-12-14; the follow-up table in `docs/ai/hard-ai-simulation-results.md`):
the clip on the points goal is removed (`utility` in `mc.js`; rerun: no measurable change). The Mavshi case
accepts 3♣ as well as J♥. The Sure / Not-sure calls in `sim.js` match the game's (checked).

`out/` and `node_modules/` are git-ignored.
