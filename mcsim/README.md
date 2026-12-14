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
| `analyze.js` | `node analyze.js <name> …` prints points vs the opponents, round wins, match wins, decision times |
| `runall.sh` | `./runall.sh <name> …` runs each experiment on two cores |
| `quick.js` | `node quick.js [K]`: two 4-player deals, MC against three Hards, with timings |
| `cases.js` | runs `tests/ai-cases.js` from the repo with the Monte Carlo AI |
| `test_sampler.js` | checks the deal sampler is uniform and valid |

Recommended settings for porting: K = 200 deals, `ctx = { mode: 'pts' }`, endgame on, `mc8` (the game's last 8 moves).

**Open items before porting** (decided 2026-12-14; the follow-up table in `docs/ai/hard-ai-simulation-results.md`):
remove the clip in `utility`'s points goal (`mc.js`); make `sim.js` call Sure / Not sure exactly as the game does,
then rerun `mcptsK200`, `pts3`, `pts5` and `matchP`; settle the Mavshi case by exact enumeration.

`out/` and `node_modules/` are git-ignored.
