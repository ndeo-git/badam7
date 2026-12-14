# Badam 7 Hard AI simulation results

Dec 14, 2026 · @Nikhil Deo

**Go.** The stage 2 Monte Carlo AI from [spec v2.1](https://claude.ai/artifact/J9p3CqiqYAuhAYBKVhNEHG), with a points-only goal and 200 imagined deals, ends 4-player rounds with **0.9 fewer points than your live Hard AI (A.19)**, about 6% fewer. Even at 100 deals it wins 27.8% of matches to 100 points against three Hards (fair share 25%). It decides in about 18 ms on average on this server. Building the rest of the spec (behavioural weighting, tactical check) is not needed to beat Hard.

## Results

Each row: one AI against copies of your live Hard at the same table. Every deal is played once per seat with the seats rotated, so card luck cancels out. “Points vs Hard” is the AI's points per round minus the Hard players' average on the same deals; **negative is better**. ± is the 95% margin.

### Rounds, 4 players (against 3 Hard)

| AI | Deals | Points vs Hard | Rounds won (fair 25%) | Decision time mean / p95 (ms) |
| --- | --- | --- | --- | --- |
| **Monte Carlo, points goal, 200 deals** | 500 | **−0.91 ± 0.38** | 27.9% | 18 / 41 |
| Monte Carlo, points goal, 200 deals, live Hard plays opponents in its simulations | 400 | −0.93 ± 0.42 | 26.9% | 126 / 328 |
| Monte Carlo, points goal, 100 deals | 1,000 | −0.51 ± 0.26 | 26.4% | 10 / 25 |
| Monte Carlo, casual-round goal (70% on going out), 200 deals | 500 | +0.08 ± 0.38 | 27.7% | 18 / 45 |
| Monte Carlo, casual-round goal, 100 deals | 1,000 | +0.26 ± 0.27 | 27.0% | 12 / 29 |
| Same, without the endgame priority orders | 1,000 | +0.29 ± 0.27 | 27.1% | 9 / 22 |
| Same, seeing only the last 8 moves | 1,000 | +0.35 ± 0.27 | 26.9% | 9 / 20 |
| Monte Carlo, casual-round goal, 50 deals | 500 | +0.93 ± 0.41 | 24.3% | 5 / 11 |
| Spec heuristic alone (stage 1, untuned) | 2,000 | +1.24 ± 0.20 | 22.8% | under 1 |

### Other table sizes (Monte Carlo, points goal, 200 deals, against Hard)

| Players | Deals | Points vs Hard | Rounds won (fair share) | Decision time mean / p95 (ms) |
| --- | --- | --- | --- | --- |
| 3 | 500 | **−1.93 ± 0.56** | 37.3% (33.3%) | 29 / 73 |
| 4 | 500 | **−0.91 ± 0.38** | 27.9% (25%) | 18 / 41 |
| 5 | 300 | **−0.37 ± 0.34** | 21.1% (20%) | 17 / 41 |

### Matches to 100 points, 4 players (against 3 Hard, about 5.4 rounds each)

| AI | Matches | Match wins (fair 25%) |
| --- | --- | --- |
| Monte Carlo, points goal, 100 deals | 2,000 | **27.8% ± 2.0** |
| Monte Carlo, match-aware goal (win probability), 100 deals | 2,000 | 26.8% ± 1.9 |

## What the numbers mean for spec v2.1

| Spec feature | Verdict | Evidence |
| --- | --- | --- |
| Monte Carlo over fair, valid deals (stage 2) | **Keep: the core gain** | Turns the spec heuristic's +1.24 into −0.91 |
| Points-only round goal | **Adopt instead of the casual-round goal** | −0.51 vs +0.26 at 100 deals; −0.91 vs +0.08 at 200. The 70% weight on going out wins more rounds but keeps more points, and your family scores lowest total |
| Number of imagined deals | **Use 200** (more if the phone allows) | 50: +0.93, 100: +0.26, 200: +0.08 (same goal) |
| Live Hard as the opponent model in simulations | Drop | Same strength (−0.93) at 7× the time |
| Endgame priority orders | Keep only for correctness | No measurable gain (+0.29 without vs +0.26 with); it prevents strategy fusion, which matters little here |
| Full history vs last 8 moves | Either | No measurable difference (+0.35 vs +0.26) |
| Match-aware goal | **Don't ship yet** | 26.8% vs 27.8% match wins for the points goal: not better. At a 100-point limit matches last only \~5 rounds |
| Spec heuristic as a standalone AI | Not a player | 1.24 points worse than Hard; it is only good enough as the simulation policy |

**The edge shrinks as tables grow:** −1.93 at 3 players, −0.91 at 4, −0.37 at 5. With more players, each decision matters less and the deals are harder to guess. Tables of 6–8 were not tested.

**Spec corrections to make:** use the points goal for every round (section 7.3); default to 200 deals; keep the match-aware goal behind a setting until a test shows it helps. *(Done: spec v2.2.)*

## Recommendation for Claude Code

Ship it as a **new level alongside Hard** (for example “Expert”), not as a replacement, so the family can compare and Hard stays the fallback.

1. **Port the two files** (`core.js`, `mc.js`, about 350 lines) into `js/games/badam7/` as ES modules, following the repo's rules: header comment, JSDoc, `@ts-check`, no `Math.random` (use the `random` passed to `pickCard`). Wire the new level into `pickCard`, `AI_LEVELS` and the level picker.
2. **Settings:** points-only goal (not clipped, see below), 200 deals, priority-order endgame on, the AiView's last 8 moves are enough (`mc8` is the reference bot from now on).
3. **Time cap:** decisions here average 18 ms, p95 41 ms, worst 170 ms. Phones are roughly 3–5× slower, so the worst cases could approach a second. Add the spec's anytime loop: deals in batches of 25, stop at about 250 ms, and fall back to Hard's pick if fewer than 50 deals finished.
4. **Large tables:** the deal sampler's table grows with the number of opponents. Tested at 3–5 players only. For 6–8 players, either benchmark first or let the new level play as Hard there.
5. **Tests:** add the level to `tests/ai-sim.js` (keep its legality checks) and to the replay baseline.
6. **Your hand-made cases:** the Monte Carlo AI passes 2 of the 3 cases in `tests/ai-cases.js`. In the Mavshi case it plays J♦ Q♦ K♦ as expected, then **3♣ instead of J♥**, consistently across seeds and at 2,000 deals. Decide whether the case or the AI is right before shipping; it is exactly the kind of golden position the spec's test plan asks for. *(Plan: settle it by exact enumeration; see the follow-up below.)*

**Stop here on features.** Behavioural weighting, the tactical check and the match-aware goal can each be tested later with this same simulator, and kept only if they beat this version.

## Method, caveats and how to rerun

- **Opponents:** your live AI file (`js/games/badam7/ai.js`, A.19), called exactly as the game calls it, with the game's 8-move history and Sure / Not-sure calls. Rules from your `rules.js`; points-limit matches use your live rules (limit reached ends the match; ties go to rounds won, then last-round points, then sudden death, counted here as a shared win).
- **Fairness:** each deal is played once per seat with seats rotated; differences are paired per deal. Every AI move is checked for legality (none failed). The Monte Carlo AI is given only its own hand, the piles, hand sizes and the public history; its deal sampler was checked to produce every valid deal equally often (3 valid deals in the spec's example: 33.5% / 33.4% / 33.2% over 30,000 samples).
- **Not built:** behavioural weighting, tactical check, time cap, per-player calibration (stage 3 and later of the spec).
- **Caveats:** the simulator gives Hard slightly different Sure / Not-sure calls than the game does (a call, once made, is never renewed or upgraded), so the headline numbers are to be rerun after that fix (follow-up 2). Results are against your Hard AI, not humans; Hard may be easier or harder to beat than your relatives. Server timings, not phones. 6–8 player tables and rounds-mode matches were not tested. Match results have wide margins (±2 percentage points over 2,000 matches).
- **Rerun:** the simulator is the repo's `mcsim/` folder (it reads the live AI from the repo): `node exp.js <experiment> <shard> <shards>`, then `node analyze.js <experiment>`. `runall.sh` runs experiments two at a time. Experiments are listed at the top of `exp.js`.

## Follow-up: decisions after the code review (Dec 14, 2026)

Decided by Nikhil, in this order. Spec v2.2 records the design changes.

| # | Item | Decision | Status |
| --- | --- | --- | --- |
| 1 | The points goal is clipped at a 50-point gap per round | Remove the clip (the divisor stays, as scale only). Rerun `mcptsK200` and `pts3`; expect no change at 4+ players, a small gain at 3 | To do, before porting |
| 2 | The simulator's Sure / Not-sure calls are never renewed or upgraded | Call exactly as the game does, from the repo's own rules (at 2 and at 1 card, and "now SURE"). Rerun `mcptsK200`, `pts3`, `pts5`, `matchP`; if the −0.91 edge shrinks, the true edge was smaller | To do, before porting |
| 3 | BlockRisk ignores passes | Leave it. Deferred ablation; try only if the AI is weak around opponents with 1–2 cards, keep only if it beats this version | Deferred |
| 4 | `mcPick` always takes the first best move | Randomize among moves within 0.25 points of the best and within the estimate's noise; ship only with no measurable loss | After porting |
| 5 | The `mc` bot sees the whole round | Port with the game's 8 moves; `mc8` is the reference bot. Don't lengthen the game's history (bandwidth) | Decided |
| 6 | Mavshi case: the AI plays 3♣, the case expects J♥ | Settle by exact enumeration of the 60 consistent deals; then the case lists acceptable moves | To do, before porting |

Items 1, 2 and 6 come before any port into the game. Then this report gets the rerun numbers.
