# Badam 7 Hard AI strategy spec v2.2

Dec 14, 2026 · @Nikhil Deo

v2 makes the AI play to **win the match**, not just the round, and simplifies the machinery. It replaces [v1](https://claude.ai/artifact/JhBHJX5QJH1NaWytx1xaPp) and incorporates the external critical review and the reviewer's answers to eight design questions. v2.1 adds the corrections from the v2 critical review: a tactical safety check, a corrected match win probability, stricter tie handling, an interruptible time budget, clarified details and a quality-testing plan. v2.2 adopts the findings of the stage 2 simulations ([results](hard-ai-simulation-results.md)) and the review of the simulator code (11.4). The spec is now frozen for implementation; further changes should come from tests and playtesting. Guiding rule from that review: every layer of intelligence must earn its place by improving play within the same time budget.

## 1. Purpose, rules and match settings

The Hard AI picks a card whenever it has two or more legal cards. It aims to maximize its chance of winning the match, using only information its seat can see.

### Round rules (house rules)

- 52 cards, 4 players (must also work for 3–6); all cards dealt; hand sizes may differ by one.
- 7♥ opens. Afterwards any 7 starts its suit; suits grow one card at a time down to A and up to K.
- **Forced play:** a player with a legal card must play one. A player with none passes.
- The round ends when a player plays their last card (the **round winner**). Everyone else scores the cards left in hand: A = 1, 2–10 face value, J = 11, Q = 12, K = 13.

**Sure / Not-sure calls (table setting).** The game announces for each player, at a set number of cards or fewer, whether they can go out with no one's help (**Sure**: every card fits now, or will once their own other cards are down) or not (**Not sure**). It re-announces whenever the status changes. Today calls happen at 2 and 1 cards; a planned table setting allows no calls, or calls from 3 cards. The AI uses whatever the table announces, and nothing more.

### Match rules

The host picks one ending mode per game. A game never has both.

| Mode | Match ends | Winner |
| --- | --- | --- |
| Rounds | After round N (N set by the host) | Lowest cumulative points |
| Threshold | After the round in which any player's cumulative points go over X (X set by the host) | Lowest cumulative points |

- **Tie for lowest:** the tied player with more round wins wins. If still tied, they share the win equally: with k tied winners, each gets 1/k of a win.
- **Threshold check:** “goes over X” means cumulative > X. Keep the comparison configurable (> or ≥) in code.
- The host can also end a game early. The AI ignores this possibility.
- With no match settings, and by default in matches too (v2.2), the AI uses the round utility in section 7.3.

### Scope

Card choice only. With 0 or 1 legal cards there is no decision. The AI must never read hidden hands from the game state.

## 2. Core concepts

Strategy is about controlling which cards become playable, when, and for whom.

- **Board state.** Each suit is unstarted, or has a low end L and a high end H. Playable cards: the 7 of any unstarted suit, plus L−1 (if L > A) and H+1 (if H < K) for each started suit.
- **Gate.** A card in my hand on a suit side. The *front gate* is the currently playable one; cards beyond it are locked behind it.
- **Unlock.** Playing a card makes the next card on that side playable. **A 7 unlocks two cards** (its 6 and its 8); any other card unlocks at most one.
- **Free move.** A play whose unlocked card(s) are all in my hand or don't exist. Examples: 8♠ while holding 9♠; K or A at a suit end; an unopened 7 while holding both its 6 and 8.
- **Run.** My consecutive cards on one side, starting at the front gate. A run of length k gives k−1 free moves if it stops before the suit end, and **k free moves if it reaches A or K**. Play runs from the 7 outward; the outermost card is the real gate.
- **Free moves for an unopened 7 I hold.** The 7 itself counts as free only if I hold both the 6 and the 8. Each side then continues as a run.
- **Tempo.** Play is forced, so each turn I either spend a free move or open something. Free moves let me wait while opponents are forced to open their gates.
- **High/low asymmetry.** A suit's high side (8–K) holds 63 points; its low side (A–6) holds 21.
- **Exit readiness.** Points measure exposure, but going out needs every card shed. A low card locked behind someone else's gate can stop me going out as surely as a K. A hand is **self-contained** when it can be played out in some legal order with no help from opponents.
- **Last-card principle.** The card I go out with unlocks nothing that matters. Keep the most valuable unlock for last.
- **Two kinds of target in a match.** The *competitive target* is whoever threatens my first place. The *termination target* is whoever's points could end the match (threshold mode). They may be different players.

## 3. Architecture

The AI is seven independently replaceable modules, run in this order on each decision. Nothing is carried between decisions except the public history and match scores.

1. **Knowledge engine** (4.1): own hand, public history, passes, hand sizes, match scores.
2. **Deal generator** (4.2): fresh, uniformly random valid deals of the unseen cards.
3. **Belief weighting** (5): weights each deal by how well it explains opponents' past choices.
4. **Shared strategic policy** (6): the cheap heuristic plus softmax, used for history likelihood and for every simulated player.
5. **Search**: Monte Carlo rollouts when my hand has more than 3 cards (8.1); priority-order evaluation with 3 or fewer (8.2).
6. **Match-aware utility** (7): scores finished rounds in match terms.
7. **Decision engine** (8.3–8.4): paired comparisons, time budget, fallback move.

A small deterministic **tactical safety check** (8.5) sits between the knowledge engine and the decision engine. It acts only on outcomes that are certain.

### Information boundaries

| Component | May see | Must never see |
| --- | --- | --- |
| Real Hard AI | Own hand, public history, hand sizes, scores | Other players' hands |
| Simulator (inside a rollout) | The complete sampled deal, only to apply the rules | Not applicable: it makes no decisions |
| Simulated AI and simulated opponents | Own hand in that deal, public board and history, hand sizes, scores, pass exclusions | Any other hand in the sampled deal |

The last row removes the v1 flaw where simulated players were effectively omniscient. Enforce it through the interface: the policy function receives a seat-view object, never the deal.

**Explicitly prohibited:** nested Bayesian inference or nested Monte Carlo search inside rollouts.

## 4. Knowledge engine and deal generation

### 4.1 Knowledge engine (certain facts only)

| Field | Contents | Updated when |
| --- | --- | --- |
| `myHand` | My cards | Deal; my plays |
| `played` | Cards on the table, with player and turn | Any play |
| `handSize[p]` | Each opponent's card count | Deal; any play |
| `unseen` | Cards not in `myHand` or `played`; exactly these are held by opponents | Any play |
| `cannotHold[p]` | Cards p is proven not to hold | Any pass |
| `history` | Every turn: player, board before, action | Every turn |
| `match` | Mode, N or X, cumulative scores, round wins, rounds played | Each round end |

- **Pass rule:** when p passes, every card playable at that moment goes into `cannotHold[p]`, permanently.
- **Play rule:** remove the card from `unseen`, add to `played`, decrement `handSize[p]`.
- A valid deal gives each opponent exactly `handSize[p]` cards from `unseen`, none from `cannotHold[p]`.
- **History length (v2.2):** the game keeps only the last 8 moves, so passes older than that are lost. Build with these 8 moves; the simulations showed no measurable difference from the whole round (+0.35 vs +0.26). Don't lengthen the game's history for the AI: it would grow every state write (bandwidth goal).
- **Call rule:** `calls[p]` holds p's current call (Sure or Not sure) while p has no more cards than the table's call threshold. Because calls are re-announced on every change, the current call is a fact about p's hand **now**: Sure means p's hand can be played out alone on the current piles; Not sure means it can't. A stored call counts only while its card count equals p's current hand size. With calls switched off, this field stays empty.

### 4.2 Fresh deal generation: completion-count sampling

At each decision, generate S fresh valid deals, **uniformly** over all valid deals, then discard them after the decision. No particles are carried between decisions.

**Counting.** Order the unseen cards c₀ … cₙ₋₁ (most constrained first is fastest). Let r be the vector of remaining capacities per opponent. The number of valid completions from card i is:

```latex
C(i, r) = \sum_{p \,:\, c_i \notin \mathrm{cannotHold}[p],\ r_p > 0} C(i+1,\ r - e_p), \qquad C(n, \mathbf{0}) = 1
```

e\_p means one card for player p. Memoize C once per decision (key: i and r; one entry of r is implied by the others).

**Sampling.** For each card in order, give it to player p with probability C(i+1, r − e\_p) / C(i, r). This produces every valid deal with equal probability.

**Example.** Unseen 8♠, 9♠, Q♥, K♦; B and C get two each; B cannot hold 8♠. 8♠ must go to C; the other three cards fill B's two slots and C's last slot. There are exactly 3 valid deals, each sampled with probability 1/3.

**Implementation notes**

- Counts can exceed 2⁵³; store them as doubles (only ratios are used) or in log space.
- With 3 opponents of 13 cards the table has at most about 40 × 14² entries: cheap.
- For 5–6 players, benchmark separately. If too slow, fall back to **sequential importance sampling**: give each card to a random eligible player with capacity, record the proposal probability q of the whole deal, and multiply that deal's weight by 1/q to correct the bias.
- If no valid deal exists, the knowledge engine has a bug. Log it and play the heuristic fallback.

**Calls in the sampler.**

- **1 card:** a per-card constraint, like a pass. Sure: p's card is one of the currently playable cards, so every other unseen card goes into `cannotHold[p]`. Not sure: every currently playable card goes into `cannotHold[p]`.
- **2 or more cards:** the call is about the cards together, so it can't be a per-card constraint. Generate the deal as usual, then reject it if p's cards in that deal don't match the call (check with the same “can go out alone” test the game uses), and draw again. Cap at 200 attempts per deal; if all fail, keep the last deal and log it.
- Rejection keeps sampling uniform over the deals that satisfy all constraints, and costs little because only one or two players' few cards are checked.

## 5. Belief weighting from history

Each sampled deal D gets a weight equal to how probable the opponents' observed choices are if D were the real deal (Bayes' rule with a uniform prior over valid deals):

```latex
w(D) \;\propto\; P(H \mid D) = \prod_{t} P\big(a_t \mid \text{seat view of } p_t \text{ at } t,\ D\big)
```

- The product runs over every past opponent turn t. p\_t is the player, a\_t the card they played.
- **Their hand at time t** = their hand in D plus the card played at t and every card they played after t.
- **Legal set per deal.** Compute p\_t's legal set from that hand. If it holds one card, the play was forced in D: factor 1. Otherwise use the shared policy's probability (6.3). Passes are already enforced as hard constraints, so they contribute 1.
- The policy sees only what p\_t could see at t: their own hand, the public board and history, hand sizes, scores.
- Work in log space and normalize at the end.

This gives retroactive reads automatically: when later facts change a player's hand at time t, the deals generated at the next decision re-score that old choice.

### Effective sample size

```latex
\mathrm{ESS} = \frac{(\sum w)^2}{\sum w^2}
```

- If ESS < S/10 and time remains, generate more deals.
- If ESS stays low, temper only the behavioural likelihood: w(D) = P(H | D)^τ / q(D), with τ = 0.5 and q(D) the probability the sampler produced D. Completion counting makes q uniform, so the divisor only matters for the sequential-sampling fallback. Never temper or switch off the 1/q correction, even when behavioural weighting is disabled.
- Log ESS per decision for testing.

### Reads are conditional, not rules

Do not hand-code reads such as “an early 7♠ means high spades”. Such inferences must come only from the weighting above, and they depend on the rest of the hand and the board. Behavioural weighting is a switchable feature: with it off, all valid deals weigh the same. Keep it only if tests show it improves card-ownership prediction or results (10.2).

## 6. Shared strategic policy

One cheap policy serves three uses: history likelihood (5), simulated opponents and the simulated AI in rollouts (8). Using the same policy everywhere keeps beliefs and simulations consistent. It sees only a seat view (section 3). One set of weights applies all round: no phase weights.

### 6.1 Move score

```latex
s(m) = -\mathrm{OpenCost} + \beta\, v(m) + \lambda\, F_{\text{after}} + \mathrm{SelfProgress} + \eta\, \mathrm{SelfContained} - \mathrm{BlockRisk}
```

| Term | Definition |
| --- | --- |
| OpenCost | For each side m opens (two for a 7): list cards beyond m in order c₁, c₂ …, stopping before my next card or at the suit end. OpenCost = Σ γ^(k−1) · v(cₖ). Zero for a free move. |
| β · v(m) | Points shed by playing m. |
| λ · F\_after | Free moves I still hold after m, counted per section 2 (k−1 per run, k if the run reaches A or K, unopened 7 free only with both 6 and 8). |
| SelfProgress | For each of my cards c on a side m opens: d = cards between the new table end and c that are not mine. SelfProgress = ρ · Σ (v(c) + κ) · γₛ^d over all d ≥ 0. κ is a flat going-out value, so low cards count too. |
| η · SelfContained | 1 if after m my hand can be played out in some legal order without opponents' help, else 0. |
| BlockRisk | See 6.2. |

**Tempo scaling.** λ = λ₀ · (1 + share of opponents with E\[L\_q\] ≤ 1), where E\[L\_q\] is q's expected number of legal cards next turn from the lightweight estimate in 6.2.

### 6.2 Lightweight ownership estimate and BlockRisk

Without sampling, estimate the chance that opponent q holds unseen card c:

```latex
\hat P(c \in H_q) = \frac{I_q(c)\, r_q}{\sum_j I_j(c)\, r_j}
```

r\_q is q's hand size; I\_q(c) is 0 if c is in `cannotHold[q]` (or, inside a rollout, q's own seat view rules it out), else 1. E\[L\_q\] = Σ over currently playable cards of P̂(c ∈ H\_q). This is approximate; it ignores capacity dependencies.

**BlockRisk**, active only when some opponent q has 2 or fewer cards:

```latex
\mathrm{BlockRisk}(m) = \mu \sum_{q:\ r_q \le 2} \hat P(q \text{ holds a card } m \text{ unlocks}) \cdot \theta_q \cdot \text{myHandPoints}
```

θ\_q is how much q finishing hurts me in match terms: 1.0 if q is my competitive target, or if the round ending now would leave me losing the match; 0.25 otherwise. Indirect releases (I unlock a card for one player, which unlocks q) and “let a harmless player finish” are left to the simulations, which score them through the match utility.

**As built (v2.2):** inside the simulations, P̂ uses hand sizes only (I\_q(c) = 1): the imagined players carry no pass history. A pass-aware version is a deferred ablation (11.1), to be tried only if the AI shows a weakness around opponents with 1–2 cards, and kept only if it beats this version.

### 6.3 Opponent choice model

For a player with seat view V and legal set A (|A| ≥ 2):

```latex
P(a \mid V) = (1-\varepsilon)\,\frac{e^{\alpha\, s(a)}}{\sum_{a' \in A} e^{\alpha\, s(a')}} + \frac{\varepsilon}{|A|}
```

- s(a) is 6.1 computed from that player's seat.
- α = 1/T is the **inverse temperature**: α = 0 is random play, large α is sharp play. Using α avoids arithmetic with infinite temperature.
- Every opponent is **neutral**: α = 0.25 (T = 4), ε = 0.1.
- The simulated AI uses α = 2 (T = 0.5).

**Per-player calibration is deferred.** Keep α as a per-player field so it can be calibrated later, but leave it neutral in v2. If enabled later, it applies only within one table session to the same in-session player ID, never matches by display name, and shrinks towards neutral until about 30 real choices are seen.

### 6.4 Clarifications

- **Before or after the move:** myHandPoints, F\_after, SelfContained and tempo scaling are all computed on the hand and board **after** the candidate move.
- **A 7 unlocks two cards:** in BlockRisk, P(q holds a card m unlocks) = 1 − (1 − P̂₁)(1 − P̂₂).
- **Competitive target:** the opponent with the lowest pairwise chance of being beaten by me (7.2 model with only that opponent). Any other opponent within 0.05 of that chance is also a competitive target.
- **θ = 1 when the round ending now would leave me losing:** evaluate 7.1 with my hand points after m and each opponent's points estimated as their hand size × the average value of unseen cards. If that ending is a match loss, or would leave my win probability below 50%, θ = 1.
- **ε applies to opponents only.** The simulated AI uses ε = 0.
- **Unopened suits:** free moves from an unopened suit count only when I hold its 7.
- **Threshold comparison:** one configurable function (> or ≥) used everywhere: match end, rounds-remaining estimate and tactical checks.
- **SelfProgress refinement deferred:** a before/after “accessibility” version (does m actually make my cards reachable, and how many outside dependencies remain?) is only to be tried if tests show poor suit-opening behaviour.

## 7. Match-aware utility

Every simulated round ends with updated cumulative scores S′ and round wins W′. Utility U is on one scale from −1 (certain match loss) to +1 (certain match win).

**Status (v2.2): behind a setting, off by default.** In simulations of matches to 100 points it won 26.8% of matches against 27.8% for the round utility (7.3), so it is not better yet. The AI uses 7.3 in every round until a test shows the match utility helps (for example with longer matches or rounds mode).

### 7.1 If the match ends after this round

The match ends in rounds mode when this is round N, and in threshold mode when any S′ > X. Apply the tie rule from section 1 exactly:

- Sole winner is the AI: U = +1.
- AI shares the win with k − 1 others (tied on points and round wins): U = 2/k − 1 (a two-way share gives 0).
- Someone else wins: U = −1.

### 7.2 If the match continues

```latex
U = 2\,\hat P(\text{win} \mid S', W', R) - 1
```

v2 approximation of the win probability:

1. **Rounds remaining R.** Rounds mode: N minus rounds played. Threshold mode: R = max(1, (X − max S′) / μ\_r), where μ\_r is the average points a player scores per round (default 15; once 3 rounds are played, use this match's average).
2. **Model.** Each player's future added points are normal with the same mean and standard deviation σ\_r√R (σ\_r default 15). Let g\_j = S′\_j − S′\_me (positive means I'm ahead).
3. **Win probability.** My future score is shared by every comparison, so the pairwise chances must not simply be multiplied (that gives 12.5% instead of 25% for four level players). Condition on my own standardized future score z instead:

```latex
\hat P(\text{win}) = \int_{-\infty}^{\infty} \varphi(z) \prod_{j} \Phi\!\left(\frac{g_j}{\sigma_r \sqrt{R}} - z\right) dz
```

φ is the standard normal density and Φ its cumulative distribution. Evaluate with a fixed quadrature (for example z from −4 to 4 in steps of 0.25) or a cached table. Check: four level players give exactly 25%.

This restores fairness under the model, though real scores are correlated within a round and never negative. Don't build a full future-match simulator yet.

This is deliberately simple. It makes nearby rivals matter much more than distant ones, and it makes ending the match attractive when the AI is ahead and unattractive when behind.

### 7.3 Round utility: the points gap (every round, v2.2)

U = (mean opponent points − my points) / 50, **not clipped**. The divisor only sets the scale; clipping at ±1 would score a very lopsided round the same as a merely bad one, and the family plays for the lowest total.

v2.1's casual-round utility (U = 0.7 × W + 0.3 × Q, with W = ±1 for going out) was tested and rejected: it wins more rounds but leaves the AI with more points (+0.26 against −0.51 points per round relative to Hard at 100 deals; +0.08 against −0.91 at 200).

### 7.4 Worked example: threshold targeting

Threshold X = 200. Current totals: AI 110, B 108, C 155, D 185. Two possible round outcomes:

| Player | Start | Move A: round / total | Move B: round / total |
| --- | --- | --- | --- |
| AI | 110 | 0 / 110 | 5 / 115 |
| B | 108 | 4 / 112 | 15 / 123 |
| C | 155 | 20 / 175 | 8 / 163 |
| D | 185 | 10 / 195 | 20 / 205 |

- **Move A:** nobody passes 200, so the match continues with the AI only 2 ahead of B. R = 1; P(beat B) = Φ(2 / (15√2)) ≈ 0.54; C and D are far behind. U ≈ 2 × 0.54 − 1 ≈ **+0.08**.
- **Move B:** D passes 200, the match ends, and the AI wins with 115. U = **+1**.

The AI prefers B even though it takes 5 points itself. D is the termination target, B the competitive target.

**Behaviour must emerge, not be hard-coded.** Seeking a favourable end when leading, avoiding one when trailing, overtaking a narrow leader and reducing own exposure near the threshold should all fall out of this utility plus the simulations.

**Later (deferred):** replace 7.2 with a win-probability table learned from self-play. Store whole round score vectors and sample them jointly, since scores within one round are dependent (one player always scores 0).

## 8. Decision engine

On each decision with two or more legal cards:

1. **Fallback first.** Compute the heuristic's best move (6.1), then pass it through the tactical check (8.5). This is what gets played if time runs out.
2. **Tactical check** (8.5). If it proves an outcome, act on it and stop.
3. **Generate and weight deals** (4.2, 5).
4. **Search**: Monte Carlo (8.1) if my hand has more than 3 cards, otherwise priority orders (8.2).
5. **Compare and choose** (8.3) within the time budget (8.4).
6. Play the card. Throw away all deals; next decision starts fresh.

### 8.1 Monte Carlo rollouts (hand of 4 or more)

For each candidate move m and each sampled deal i:

- Play m, then let the simulator run to the end of the round.
- Every simulated decision, mine and opponents', uses the shared policy (6) on that player's seat view only. Opponents sample with α = 0.25; the simulated AI samples with α = 2.
- Score the result with the utility (7: the round utility 7.3 by default).
- **Common random numbers:** every candidate uses the same deals and, for deal i, the same random seed.

A move's value is the weighted mean of U over deals.

### 8.2 Endgame: priority orders with replanning (hand of 3 or fewer)

This replaces v1's per-deal search, which picked a different best continuation for each deal as if it knew the real deal (strategy fusion).

1. Enumerate every ordering of my remaining cards whose first card is currently legal (at most 6 for 3 cards).
2. Treat each ordering as a **priority list**: on each of my simulated turns, play the highest-priority legal card; pass only if none is legal; never break forced play.
3. Simulate every ordering on the same weighted deals. Opponents stay stochastic (α = 0.25), not argmax.
4. Choose the ordering with the best weighted mean U, i.e. maximize over orders the expectation over deals, not the reverse.
5. Play its first card. At my next turn, generate fresh deals and evaluate the remaining orders again (receding-horizon replanning).

Use 4 cards (24 orders) only when the time estimate allows.

### 8.3 Paired comparison and tie-breaking

For the current best move b and each other move m, use per-deal differences D\_i = U\_i(b) − U\_i(m):

- Mean difference = weighted mean of D\_i. Standard error SE = weighted standard deviation of D\_i / √ESS.
- **Successive elimination:** after each batch (minimum 50 deals), drop any m whose mean difference exceeds 2 SE.
- **Near-ties:** statistical uncertainty is not equivalence. Normally play the move with the highest mean, and use uncertainty only to give close contenders more simulations. Randomize only among moves within δ of the best mean **and** within the noise of the estimate (2 SE), so humans can't read the AI's hand from its habits. With the points utility (7.3), δ = 0.25 points per round (0.005 on the utility scale). Ship the randomization only if a simulation run shows no measurable loss. Never randomize away from a move the tactical check proved favourable. Use tactical safety, then heuristic score, as secondary tie-breaks.

### 8.4 Time budget (anytime)

- Run in a Web Worker. Represent cards as integers 0–51 and hands as bitmasks.
- **Everything is interruptible.** Deal generation, weighting and rollouts check a deadline flag at least once per rollout, not only between batches.
- **Progressive answers.** The worker posts each improvement to the main thread as soon as it exists: (1) legal heuristic move, (2) tactically checked fallback, (3) preliminary paired result, (4) refined result.
- Shrink batches as the deadline nears; start no new batch after about 250 ms.
- **Main-thread watchdog** at 300 ms: play the best answer received so far. If the worker sent nothing, play a legal heuristic move computed on the main thread.
- Never return an illegal move or nothing. Target: fallback on fewer than 1% of meaningful decisions, measured by game phase and device class.

### 8.5 Tactical safety check

A small deterministic check that uses **only certain facts** from the knowledge engine. It prevents obvious blunders that sampling noise, model error or a timeout could cause.

- **Proven favourable ending:** if a legal move guarantees a match win (e.g. I go out and the rules then make me the winner), play it.
- **Proven unfavourable ending:** if a candidate move certainly lets an opponent go out before my next turn (their last card is proven by passes and card counting, and their turn comes first), and that ending is a certain match loss, exclude the move when another legal move avoids it.
- **Exit race:** check whether any opponent can certainly finish before me after each candidate, using turn order.
- **Self-contained hand:** once I can play out my hand without help, spend free moves (A/K ends, run interiors) first and keep the most damaging gate for last.
- **Remaining dependencies:** report how many of my cards still depend on opponents; the search uses this, the check does not override on it.

**Using calls in the check.** A Sure player with 1 card goes out on their very next turn, with certainty: their card fits now, piles only grow, and nobody else holds it. If their turn comes before mine, this round ends before I play again, whatever I do now, so the check tells the search to treat this move as my last one (shed the most points now). A Not-sure player with 1 card can only go out after someone opens their card, so the check flags candidate moves that could open one of their possible cards.

Only certain outcomes override the search. Uncertain preferences stay with the simulations: letting another player finish can be the winning move.

**Example (golden position TACTICAL-EXIT-001).** AI holds 9♥, K♠, Q♦, 3♣. Opponent B, next to play, has one card, proven to be 10♥. Playing 9♥ lets B go out at once. If that ending is a certain loss and another legal card avoids it, 9♥ is excluded.

## 9. Parameters

Starting values only. Tune by self-play on deals kept separate from evaluation deals.

| Parameter | Meaning | Default |
| --- | --- | --- |
| S | Deals per decision (more if ESS is low and time allows) | 200 |
| τ | Tempering of the behavioural likelihood only | 0.5 |
| α (opponents) | Inverse temperature, neutral model | 0.25 |
| α (simulated AI) | Inverse temperature for my own simulated moves | 2 |
| ε | Random-move share: opponents / simulated AI | 0.1 / 0 |
| γ | Depth discount in OpenCost | 0.5 |
| β | Weight on points shed | 0.3 |
| λ₀ | Points per free move held | 4 |
| ρ | Weight on SelfProgress | 1.0 |
| γₛ | Distance discount in SelfProgress | 0.7 |
| κ | Going-out value per locked card | 5 |
| η | Bonus for a self-contained hand | 8 |
| μ | Weight on BlockRisk | 1.0 |
| θ | BlockRisk weight for a non-threatening finisher | 0.25 |
| Competitive-target band | Opponents this close to the main rival also count | 0.05 |
| μ\_r, σ\_r | Default per-player round points: mean, spread | 15, 15 |
| Quadrature | Grid for the win-probability integral | z from −4 to 4, step 0.25 |
| Round utility | Points gap ÷ 50, not clipped (7.3) | — |
| Match-aware utility (7.1–7.2) | Behind a setting | Off |
| δ | Randomization band around the best mean | 0.25 points (0.005 utility), and within 2 SE |
| History | Moves the AI can see | The game's last 8 |
| Endgame trigger | My hand size for priority-order search | ≤ 3 (4 after benchmarking) |
| Batch, minimum | Deals per batch; minimum before trusting search | 25; 50 |
| No new batch after | Soft cutoff inside the budget | 250 ms |
| Time budget | Watchdog deadline per decision | 300 ms |

Heuristic weights are in card points; utility is on the −1 to +1 scale. They never mix: the heuristic only chooses moves inside simulations, and the utility only scores finished rounds.

## 10. Testing and staged implementation

Build in stages; each must pass before the next starts. Building everything at once makes failures hard to diagnose.

### 10.1 Stages

| Stage | Scope | Accept when |
| --- | --- | --- |
| 1. Heuristic player | Rules engine, knowledge engine, shared policy (6), tactical check (8.5), fallback, decision trace | Zero illegal moves; beats Random, Greedy and Blocker |
| 2. Monte Carlo | Deal generator (4.2) with uniform weights, information-restricted rollouts, priority-order endgame, paired comparisons, time budget | Clearly beats stage 1; p95 latency ≤ 300 ms |
| 3. Belief weighting | History likelihood and ESS (5) | Better card-ownership prediction and results than stage 2 |
| 4. Match awareness | Match utility (7) | Higher match win rate than the same AI with single-round utility |

### 10.2 Baselines and ablations

**Baselines:** Random; Greedy (sheds highest points); Blocker (minimum OpenCost); Full heuristic (stage 1); Monte Carlo (stage 2).

**Ablations (Hard AI with one feature off):** behavioural weighting; tempo; SelfProgress; BlockRisk; priority-order endgame; match awareness.

**Method:** reuse the same starting deals, rotate seats, report confidence intervals. Use small batches in development, 10,000 rounds for final comparisons. Include sessions with experienced human players.

### 10.3 Test checklist

- [ ] **Rules:** legal moves, 7♥ opening, forced play, passes, scoring, both match modes, tie-break by round wins then shared.
- [ ] **Free moves:** 8♠ with 9♠ held; a run reaching K gives k free moves; an unopened 7 is free only with both 6 and 8 held.
- [ ] **Deal generator:** every deal valid; on the 8♠/9♠/Q♥/K♦ example (4.2), each of the 3 deals appears about 1/3 of the time over 30,000 samples.
- [ ] **No hidden information:** the policy only ever receives a seat view; scrambling the hidden hands in the game state never changes the AI's output.
- [ ] **Forced plays** contribute likelihood 1 in deals where they were forced.
- [ ] **Threshold example (7.4):** the AI prefers Move B.
- [ ] **9♥ / J♦ endgame:** give a fully specified state including opponent hand sizes, compute the exact answer, and check the AI matches it. (v1's 14.1 vs 16.3 assumed equal hand sizes; the answer depends on them.)
- [ ] **Identical Hard agents** score about equally over seat-rotated trials.
- [ ] **Metrics logged:** illegal moves (0), hidden-information violations (0), invalid deals (0), average points, match win rate, ownership prediction accuracy from revealed hands, ESS, latency median / p95 / max, fallback rate.

### 10.4 Golden position suite

Fully specified positions (legal board, history, hand sizes, turn order, match scores), each with a set of **acceptable** and **unacceptable** moves rather than one required move. Run each across several seeds, time budgets and device profiles.

- Start with 30–40 high-value positions; add one every time a human spots a bad move.
- Categories: gate preservation, free moves and tempo, immediate exit threats, last-card strategy, own-card dependencies, self-contained hands, forced release, match standings, threshold targeting, pass inference, deceptive opponent plays.
- Positions with a proven outcome must pass on every seed. Uncertain positions are judged on aggregate.
- **Settle disputed positions exactly.** When a hand-made case and the AI disagree and few cards are unseen, enumerate every deal consistent with the passes and calls and play each candidate out against all of them, rather than adding simulations. Example: the Mavshi case in `tests/ai-cases.js`, where the AI plays 3♣ and the case expected J♥; Nikhil accepts both.
- The cases in `tests/ai-cases.js` move to this format: a set of acceptable moves per position, not one required move.

### 10.5 Blunder severity

| Level | Meaning |
| --- | --- |
| 0 Reasonable | A strong human could justify it |
| 1 Minor inaccuracy | Slightly worse, little consequence |
| 2 Strategic mistake | A clearly better move was visible from available information |
| 3 Obvious blunder | Missed a proven favourable outcome, or chose a clearly dominated move |

Eliminate reproducible level 3s; make level 2s rare. Judge only with the information the AI had, never with hands revealed afterwards.

### 10.6 Reference AI, traces and opponent spectrum

- **Offline reference AI:** the same architecture with 5,000–20,000 deals and broader endgame search. Regret = reference value of its best move minus reference value of the move chosen. Investigate large regrets; the reference shares the model's biases, so it is not an oracle.
- **Developer-only decision trace:** public state, own hand, seed, AI version, parameters, deal count, ESS, latency, each candidate's heuristic and Monte Carlo scores, chosen move, fallback and endgame status. Must support deterministic replay. Never shown during play.
- **Opponent spectrum:** test against opponents with α = 0 (random), 0.10, 0.25, 0.75, 2.0 and argmax. If sharp opponents expose weaknesses, try mixing neutral and sharper opponents across rollouts.

### 10.7 Release criteria

| Metric | Criterion |
| --- | --- |
| Illegal moves, hidden-information violations, invalid deals | Zero |
| Critical golden-position failures | Zero |
| Other golden positions | 95% or more pass |
| Match win rate | Statistically better than the full heuristic |
| Sharp opponents | No significant exploitable weakness |
| Fallback rate | Below 1% on supported devices |
| Latency | p95 within 300 ms |
| Human testing | Experienced players find it challenging and credible |

Win-rate goals for 4 players (25% is an equal share): 30% is a meaningful edge, 35% strong, 40% formidable. These are goals, not pass/fail gates.

## 11. Deferred features and changes from v1

### 11.1 Deferred or experimental

Each of these must beat the v2 AI within the same 300 ms budget before it is adopted.

- Seat-aware OpenCost (chance each unlocked card is played before my next turn, using turn order).
- Pass-aware BlockRisk inside the simulations (6.2).
- Phase-dependent heuristic weights.
- Per-player calibration of α, then style weights, then archetype mixtures (blocker, shedder, suit opener, finisher). Only once there is enough same-session data.
- Learned match win probability from self-play round score vectors.
- Persistent particle filtering with rejuvenation.
- ISMCTS for the endgame or general play.
- Cross-session player learning (needs verified player accounts).

### 11.2 What changed from v1

| Area | v1 | v2 |
| --- | --- | --- |
| Objective | Round points vs opponents' average | Match win probability (7), with threshold and tie rules |
| Hidden cards | 500 persistent particles, resampling, rejuvenation | Fresh uniform valid deals each decision (completion counts) |
| Simulated players | Could effectively see the sampled deal | Seat view only; one shared cheap policy |
| Endgame | Best continuation per deal (strategy fusion) | Priority orders averaged across deals, replanned each turn |
| Opponent model | Per-player T and style weights | Neutral for everyone; α = 1/T; calibration deferred |
| Heuristic | No exit readiness | Adds κ going-out value, self-contained bonus, match-weighted BlockRisk |
| Move comparison | Independent averages, fixed 0.5-point tie band | Paired differences, statistical tie band, uniform choice among ties |
| Time | Fixed sample counts | Anytime batches with a guaranteed fallback |
| Corrections | A 7 opens “at most one” card; runs to A/K gave k−1 free moves | A 7 opens two; runs to A/K give k free moves |

### 11.3 What changed in v2.1

- Tactical safety check for proven outcomes (8.5).
- Match win probability conditions on my own future score instead of multiplying pairwise chances (7.2).
- Casual round rewards going out (7.3); k-way shared wins count 1/k (1, 7.1).
- Randomize only within δ = 0.01 of the best mean, never away from a proven favourable move (8.3).
- Interruptible decision engine with progressive answers and a main-thread watchdog (8.4).
- Tempering never touches the sampling-bias correction (5); historical hands include the card played (5); ten details clarified (6.4).
- Quality testing: golden positions, blunder severity, reference AI, decision traces, opponent spectrum, release criteria (10.4–10.7).

### 11.4 What changed in v2.2

From the stage 2 simulations and the review of the simulator code (Dec 14, 2026):

- **Round utility:** the points gap, not clipped, in every round (7.3). The casual-round utility is dropped.
- **Match-aware utility:** behind a setting, off by default, until a test shows it helps (7).
- **Deals per decision:** 200 (S, unchanged), with the anytime loop in 8.4.
- **History:** the game's last 8 moves (4.1).
- **BlockRisk:** hand sizes only inside the simulations; the pass-aware version is deferred (6.2, 11.1).
- **Near-ties:** δ in points, within the estimate's noise, shipped only with no measurable loss (8.3).
- **Golden positions:** disputed positions are settled by exact enumeration; cases list acceptable moves (10.4).
- **Sure / Not-sure calls** as hard facts (1, 4.1, 4.2, 8.5), with a table setting for none, 2 or 3 cards. Simulation results: the “Sure / Not-sure calls” section of the results report.

**Not to change:** persistent particles, ISMCTS, fully Bayesian simulated opponents, phase weights, neural networks, reinforcement learning, full game-tree search. Individual opponent learning, archetypes and learned match models stay deferred.
