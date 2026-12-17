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

### Calls and the tactical rule, rerun in the repo's `mcsim` (Dec 14, 2026)

The merged simulator (calls, the unclipped points goal) plus the tactical rule of spec 8.5: a Sure 1-card opponent ends the round before the AI plays again. If they move next, the AI plays its highest-value legal card (provably best: nobody else plays before the round ends); otherwise it searches single moves, and every simulation stops at their turn. 500 deals each, against Hard, 200 deals per decision.

| Players | Calls at | Reads calls | + tactical rule | Rounds won |
| --- | --- | --- | --- | --- |
| 4 | 2 cards (today) | −0.95 ± 0.38 | −0.95 ± 0.38 | 28.0% |
| 4 | 3 cards | −0.89 ± 0.38 | −0.89 ± 0.38 | 27.8% |
| 3 | 2 cards | −1.97 ± 0.56 | −1.97 ± 0.56 | 37.5% |

- **The calls results reproduce** (−0.95 and −1.97 against −0.96 and −1.97 above).
- **The tactical rule never makes the AI weaker:** paired deal by deal, all 500 deals give the same result with and without it, at every setting. It fired in about 2% of decisions (4 players: 317 of 13,723; the Sure player next 123, someone in between 194) and chose differently from the plain search 0 times: once calls are read, every imagined round already ends at the Sure player's turn. Its value is certainty, speed and a sure answer when time runs out.
- **Rejection for 2+ card calls is cheap:** 1.6–1.7 tries per deal on average at 4 players (1.2 at 3), p95 of decision means 4.4. The 200-try cap was hit in 2 decisions in about 13,700 with calls at 2 cards, and 6 (22 deals) with calls at 3.
- **3-card calls aren't slow:** decision times match calls at 2 (4 players: mean about 12 ms, p95 about 30 ms, max 108–231 ms, with six experiments sharing the machine). Exact sampling of the called player's hand isn't needed; it would only remove the rare cap hits.
- **Checks** (`mcsim/checks.js`): with 2 cards and a Sure 1-card opponent next, the AI plays its higher-value legal card (Q♣ over 9♥); with three legal cards at 4 players, the highest; with someone in between, 9♥ rather than its highest card Q♣, which would free K♣ for that player (gap +2.5 against −1).

### Table sizes 5–8, port settings (Dec 14, 2026; A.20)

Expert as it will be ported (points goal, 200 deals, endgame, calls at 2 cards read, tactical rule) against Hard,
1000 duplicate deals per size (`node exp.js size<n>`, `node analyze.js size5 size6 size7 size8`). Points: Expert's
points left minus the opponents' average (negative is better). Times: one decision, with 6 simulations running at
once on the Mac, so slower than one alone.

| Players | Points vs Hard | Rounds won (fair) | Decision ms: mean / p95 / max |
| --- | --- | --- | --- |
| 3 (calls2T_3p, 500 deals) | −1.97 ± 0.56 | 37.5% (33.3%) | 19 / 47 / 187 |
| 4 (calls2T, 500 deals) | −0.95 ± 0.38 | 28.0% (25.0%) | 12 / 29 / 108 |
| 5 | −0.40 ± 0.19 | 21.5% (20.0%) | 11 / 26 / 117 |
| 6 | −0.11 ± 0.15 | 17.5% (16.7%) | 14 / 34 / 189 |
| 7 | +0.01 ± 0.11 | 14.2% (14.3%) | 31 / 104 / 370 |
| 8 | +0.02 ± 0.09 | 12.3% (12.5%) | 124 / 527 / 1561 |

- **The lead shrinks as the table grows,** and is gone by 7 players. At 6 it is within one standard error of zero.
- **Time grows sharply at 7–8:** more unseen cards and more rejected deals (3.3 tries per deal at 8, cap hit in 52 of
  about 15,500 decisions). At 8 the p95 is already twice the 250 ms cap on the Mac.
- **Decision (the rule agreed with Nikhil):** Expert plays at 3–5 players; at 6–8 it is not clearly better, so it plays
  as Hard there.
- The tactical rule fired in 863–1478 decisions per size and never chose differently from the plain search.

### Matches with the game's levels: Easy, Normal, Hard and Expert (Dec 15, 2026; A.20)

The game's own four levels (Expert as ported to `js/games/badam7/expert.js`, through `pickCard`), 4 players, Sure /
Not-sure calls at 2 cards. 50 sets, each with its own deals; each set plays all 24 seatings of the four levels on the
same deals (every round dealt the same), so every level plays every hand from every seat: 1200 matches per limit
(`node mcsim/seatings.js <limit> 50 <shard> <shards>`, then `--report`). "Not last": not the highest total at the
end. "Not over": not one of the players who crossed the limit. No match ended in a tie.

**To 100 points** (about 5.4 rounds a match):

| Level | Matches won | Not last | Not over 100 | Points per match | Per round |
| --- | --- | --- | --- | --- | --- |
| Easy | 63 (5%) | 591 | 487 | 96.6 | 17.91 |
| Normal | 162 (14%) | 859 | 756 | 81.9 | 15.19 |
| Hard | 437 (36%) | 1054 | 997 | 61.7 | 11.44 |
| Expert | 538 (45%) | 1081 | 1040 | 57.4 | 10.65 |

**To 200 points** (about 11.0 rounds a match):

| Level | Matches won | Not last | Not over 200 | Points per match | Per round |
| --- | --- | --- | --- | --- | --- |
| Easy | 26 (2%) | 477 | 413 | 196.3 | 17.86 |
| Normal | 113 (9%) | 868 | 815 | 167.1 | 15.20 |
| Hard | 496 (41%) | 1115 | 1093 | 125.2 | 11.39 |
| Expert | 565 (47%) | 1137 | 1123 | 117.8 | 10.72 |

- **Clearly ordered at both limits:** Easy < Normal < Hard < Expert, on wins, losses and points. The set-to-set spread
  of each level's win total is about ±15 matches, so Expert's lead over Hard (101 and 69 matches) is well beyond noise.
- **Per round, the levels don't change with the limit:** Expert about 0.75 points a round fewer than Hard. A longer
  match lets the stronger levels pull further ahead of Easy and Normal, so Hard and Expert share more of the wins.

**Other match tests** (the same day, 4 players, `mcsim/sim.js` `playMatch`):

| Test | Matches | Result |
| --- | --- | --- |
| Expert against three Hards, to 75, Expert's seat rotated | 2000 | Expert won 587 (29.3% ± 1.0; an equal player 25%); 54.5 points per match against Hard's 57.4 |
| Two Normals, Hard and Expert, to 100; each set two matches on the same deals, Hard and Expert swapping seats | 1000 sets, 2000 matches | Expert won 796, Hard 688, the Normals 258 each; per round Expert 11.36, Hard 12.04; not last: Expert 1722, Hard 1656; not over 100: Expert 1647, Hard 1568 |
| One of each level, to 75 and to 100, seats rotated | 300 each | Hard and Expert level (75: Hard 128, Expert 117; 100: Expert 127, Hard 122): too few matches to separate them at a table with Easy and Normal |

### The public levels: Easy, Normal and Hard (Dec 15, 2026; A.20)

From A.20 the host picks from three levels, and the public **Hard is Expert** (the A.19 Hard stays as its fallback at
6+ players and on the time cap). Before the release, the target was that each level leaves at least about 1.5 points
per round fewer than the one below, at 4 players. `node tests/ai-gaps.js 3000`: the game's own AI through `pickCard`,
3,000 rounds per view and table size, every level in every seat equally often, Sure / Not-sure calls at 2 cards.
Points left per round (lower is better) and share of rounds won; gaps with 95% ranges.

**All three at one table:**

| Players | Easy | Normal | Hard (Expert) | Easy − Normal | Normal − Hard |
| --- | --- | --- | --- | --- | --- |
| 3 | 21.70 (12.2%) | 16.82 (24.5%) | 5.46 (63.3%) | 4.88 ± 0.90 | 11.36 ± 0.74 |
| 4 | 16.62 (15.3%) | 13.41 (22.3%) | 9.78 (37.4%) | 3.21 ± 0.63 | 3.64 ± 0.59 |
| 5 | 14.94 (14.6%) | 13.09 (18.4%) | 10.75 (26.9%) | 1.85 ± 0.51 | 2.34 ± 0.48 |

**Head to head** (two levels, alternating seats):

| Players | Easy − Normal | Normal − Hard (Expert) | Normal − Hard (A.19 Hard, for comparison) |
| --- | --- | --- | --- |
| 3 | 5.07 ± 0.52 | 7.12 ± 0.73 | 5.89 ± 0.69 |
| 4 | 3.82 ± 0.42 | 4.34 ± 0.52 | 2.91 ± 0.50 |
| 5 | 2.20 ± 0.36 | 2.18 ± 0.42 | 1.79 ± 0.40 |

- **Clearly apart:** at 4 players both gaps are more than twice the target, so Easy and Normal stay as they are.
- **Hard stands further above Normal than the A.19 Hard did,** most at 3 and 4 players.
- At 5 players the gaps are about 2 points; at 6+ Hard plays by the A.19 rules, so the gaps there are A.19's.

### Round goal: what Expert plays for (Dec 16–17, 2026)

From a live game: Expert played 4♥ before J♣ when J♣ first would have left it fewer points (the position is in
`tests/ai-cases.js`). Expert does this on purpose. Its goal is the others' average points left minus its own, and 4♥ first keeps
J♣ back, so Q♣ and K♣ (25 points) stay in the others' hands when Expert goes out (about 2.4 points better per round
by that goal). Three other goals were measured against it in `mcsim/goals.js`.

**Method:**
- A focal bot (the port's settings, the goal varied) plays against the current Expert or the live Hard, in matches
  to 100.
- Each set of deals is played once from every seat. Every goal plays the same sets, and the differences are taken
  set by set.
- **Wins:** match wins, with ties shared. **Points:** the focal bot's points per round minus the others' average.
- Every difference is the new goal minus the current goal, ± a 95% interval.
- Match wins are in percentage points; points are per round, and negative is better.
- 500 sets against Hard and 250 against Expert at each table size: 1,500–2,500 and 750–1,250 matches.

| Goal | Players | vs Hard: match wins | vs Hard: points | vs Expert: match wins | vs Expert: points |
|---|---|---|---|---|---|
| **Current: others' average − own** | 3 | 37.9% (fair 33.3%) | −1.86 | 33.3% (itself) | 0 |
| | 4 | 28.8% (fair 25%) | −1.07 | 25.0% (itself) | 0 |
| | 5 | 22.8% (fair 20%) | −0.42 | 20.0% (itself) | 0 |
| Own points only | 3 | −14.4 ± 2.3 | +4.66 ± 0.37 | −11.7 ± 2.3 | +4.44 ± 0.50 |
| | 4 | −9.0 ± 1.8 | +2.19 ± 0.22 | −7.6 ± 1.8 | +2.33 ± 0.32 |
| | 5 | −7.0 ± 1.5 | +1.33 ± 0.16 | −4.2 ± 1.6 | +1.36 ± 0.22 |
| Others' average − 1.5 × own | 3 | +0.9 ± 1.2 | −0.08 ± 0.17 | +0.0 ± 1.5 | +0.19 ± 0.29 |
| | 4 | −1.4 ± 1.2 | −0.01 ± 0.12 | +0.1 ± 1.3 | +0.15 ± 0.19 |
| | 5 | −0.0 ± 0.9 | +0.01 ± 0.08 | −0.6 ± 1.1 | +0.06 ± 0.13 |
| Gap to the closest rival (match totals) | 3 | −0.3 ± 1.7 | +0.30 ± 0.29 | −1.3 ± 1.8 | +0.54 ± 0.42 |
| | 4 | −0.7 ± 1.6 | +0.38 ± 0.18 | −1.0 ± 1.7 | +0.53 ± 0.27 |
| | 5 | −1.2 ± 1.3 | +0.25 ± 0.12 | +1.6 ± 1.5 | +0.10 ± 0.18 |

**Decision:** keep the current goal.
- **Own points only** is much worse at every size: 4–14 points fewer match wins, and 1.3–4.7 points per round
  worse. Leaving the others with points is a large part of Expert's strength.
- **Own × 1.5** is level with the current goal, within noise everywhere. Not clearly better, so not adopted.
- **Closest rival** gives up 0.25–0.5 points per round in most cells, with no clear gain in match wins.
- **Your position:** stays as Expert-only cases in `tests/ai-cases.js` (the 1-card player in each seat), expecting
  4♥.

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
| 7 | Sure / Not-sure calls are public facts the Monte Carlo AI ignored | Read them in the deal sampler (1 card: a per-card constraint; 2+ cards: reject non-matching deals, 200 tries), at whatever threshold the table announces. Measured: about 0.05 points per round better, never worse (see “Sure / Not-sure calls” above). Plus the tactical rule of spec 8.5 for a Sure 1-card opponent | Done in `mcsim`: calls about 0.05 points per round better; the tactical rule changed no decision (never weaker); rejection cheap, 3-card calls not slow (see “Calls and the tactical rule” above) |

Item 1 is done; the numbers above stand.
