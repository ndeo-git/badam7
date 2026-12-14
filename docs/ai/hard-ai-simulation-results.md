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

### Sure / Not-sure calls (points goal, 200 deals, against Hard)

The Monte Carlo AI now reads calls as hard facts in its deal sampler (spec, 4.2). “Calls announced at” is the table setting, applied to every player, including the Hard opponents (who read calls at 1–2 cards).

| Players | Calls announced at | Monte Carlo reads calls | Deals | Points vs Hard |
| --- | --- | --- | --- | --- |
| 4 | 2 cards (today's game) | No | 500 | −0.91 ± 0.38 |
| 4 | 2 cards (today's game) | **Yes** | 500 | **−0.96 ± 0.39** |
| 4 | No calls | Yes (nothing to read) | 500 | −1.08 ± 0.39 |
| 4 | 3 cards | Yes | 500 | −0.90 ± 0.38 |
| 3 | 2 cards | No | 500 | −1.93 ± 0.56 |
| 3 | 2 cards | **Yes** | 500 | **−1.97 ± 0.56** |

- **Reading calls helps, but only a little:** about 0.05 points per round on the same deals (paired: −0.05 ± 0.06 at 4 players, −0.04 ± 0.05 at 3). It never hurt and costs no time, so keep it on.
- **Why so small:** passes already tell the AI most of what a call does, and its simulated players don't react to calls yet.
- **The table setting barely changes the AI's edge.** With no calls the edge is slightly larger (−1.08), probably because your Hard AI leans on calls more than the Monte Carlo AI does; the differences are within the margins.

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
2. **Settings:** points-only goal (not clipped, see below), 200 deals, priority-order endgame on, the AiView's last 8 moves are enough (`mc8` is the reference bot from now on), and read Sure / Not-sure calls from the AiView whenever the table announces them (any threshold).
3. **Time cap:** decisions here average 18 ms, p95 41 ms, worst 170 ms. Phones are roughly 3–5× slower, so the worst cases could approach a second. Add the spec's anytime loop: deals in batches of 25, stop at about 250 ms, and fall back to Hard's pick if fewer than 50 deals finished.
4. **Large tables:** the deal sampler's table grows with the number of opponents. Tested at 3–5 players only. For 6–8 players, either benchmark first or let the new level play as Hard there.
5. **Tests:** add the level to `tests/ai-sim.js` (keep its legality checks) and to the replay baseline.
6. **Your hand-made cases:** the Monte Carlo AI passes 2 of the 3 cases in `tests/ai-cases.js`. In the Mavshi case it plays J♦ Q♦ K♦ as expected, then **3♣ instead of J♥**, consistently across seeds and at 2,000 deals. Decide whether the case or the AI is right before shipping; it is exactly the kind of golden position the spec's test plan asks for. *(Plan: settle it by exact enumeration; see the follow-up below.)*

**Stop here on features.** Behavioural weighting, the tactical check and the match-aware goal can each be tested later with this same simulator, and kept only if they beat this version.

## Method, caveats and how to rerun

- **Opponents:** your live AI file (`js/games/badam7/ai.js`, A.19), called exactly as the game calls it, with the game's 8-move history and Sure / Not-sure calls. Rules from your `rules.js`; points-limit matches use your live rules (limit reached ends the match; ties go to rounds won, then last-round points, then sudden death, counted here as a shared win).
- **Fairness:** each deal is played once per seat with seats rotated; differences are paired per deal. Every AI move is checked for legality (none failed). The Monte Carlo AI is given only its own hand, the piles, hand sizes and the public history; its deal sampler was checked to produce every valid deal equally often (3 valid deals in the spec's example: 33.5% / 33.4% / 33.2% over 30,000 samples).
- **Not built:** behavioural weighting, tactical check, time cap, per-player calibration (stage 3 and later of the spec).
- **Caveats:** results are against your Hard AI, not humans; Hard may be easier or harder to beat than your relatives. Server timings, not phones. 6–8 player tables and rounds-mode matches were not tested. Match results have wide margins (±2 percentage points over 2,000 matches).
- **Rerun:** the simulator is the repo's `mcsim/` folder (it reads the live AI from the repo): `node exp.js <experiment> <shard> <shards>`, then `node analyze.js <experiment>`. `runall.sh` runs experiments two at a time. Experiments are listed at the top of `exp.js`.

## Follow-up: decisions after the code review (Dec 14, 2026)

Decided by Nikhil, in this order. Spec v2.2 records the design changes.

| # | Item | Decision | Status |
| --- | --- | --- | --- |
| 1 | The points goal is clipped at a 50-point gap per round | Remove the clip (the divisor stays, as scale only). Rerun `mcptsK200` and `pts3`. Result: no change (4 players −0.91 ± 0.38, 27.9% rounds won; 3 players −1.93 ± 0.56, 37.1%): the clip almost never applied | Done |
| 2 | Raised in review: the simulator's Sure / Not-sure calls might differ from the game's | Checked against the game's code: they match (recomputed after every play for each player at 1–2 cards with the same test, so renewed at 2 and 1 card and upgraded to Sure). Nothing to fix | Closed |
| 3 | BlockRisk ignores passes | Leave it. Deferred ablation; try only if the AI is weak around opponents with 1–2 cards, keep only if it beats this version | Deferred |
| 4 | `mcPick` always takes the first best move | Randomize among moves within 0.25 points of the best and within the estimate's noise; ship only with no measurable loss | After porting |
| 5 | The `mc` bot sees the whole round | Port with the game's 8 moves; `mc8` is the reference bot. Don't lengthen the game's history (bandwidth) | Decided |
| 6 | Mavshi case: the AI plays 3♣, the case expects J♥ | Nikhil accepts 3♣ as a calculated risk (it keeps J♥ as the gate on Q♥ K♥, 25 points in others' hands, for the same 1-in-6 chance that Mavshi goes out at once). When the cases move to acceptable sets, this one accepts J♥ and 3♣. The exact enumeration of the 60 consistent deals is optional | Decided |
| 7 | Sure / Not-sure calls are public facts the Monte Carlo AI ignored | Read them in the deal sampler (1 card: a per-card constraint; 2+ cards: reject non-matching deals, 200 tries), at whatever threshold the table announces. Measured: about 0.05 points per round better, never worse (see “Sure / Not-sure calls” above). Plus the tactical rule of spec 8.5 for a Sure 1-card opponent | Calls measured; merge into `mcsim` and the tactical rule planned |

Item 1 is done; the numbers above stand.
