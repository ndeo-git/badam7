# Badam 7 Hard AI explained v2.1: the maths and AI behind spec v2.1

Dec 14, 2026 · @Nikhil Deo

This guide explains, from the ground up, every maths and AI idea in [spec v2](https://claude.ai/artifact/J9p3CqiqYAuhAYBKVhNEHG). Each section introduces one idea, shows it on a Badam 7 example, and says where the spec uses it. School arithmetic is all you need.

**Since spec v2.2** ([spec](hard-ai-strategy-spec-v2.md), 11.4): the AI scores every round by the points gap (opponents' average minus mine), not the casual-round or match utility described in sections 1 and 9, which stay as background; the near-tie band in section 7 is 0.25 points per round, not 0.01.

## 1. The big picture

The v2 Hard AI plays like a careful expert who wants to **win the match**, not just one round. Every time it has a choice of cards, it:

1. **Writes down the facts.** Cards on the table, hand sizes, match scores, and who passed when. A pass proves the player had none of the playable cards.
2. **Imagines possible deals.** It can't see opponents' hands, so it deals the unseen cards at random, a few hundred times, in ways that fit the facts.
3. **Trusts some deals more.** A deal that explains how opponents actually played gets more weight.
4. **Plays each option out in imagination.** For each card it could play, it plays the rest of the round in every imagined deal, with every imagined player seeing only their own hand.
5. **Scores each ending in match terms.** Did this outcome help me win the whole match?
6. **Picks the best average,** within 300 milliseconds.

Then it throws the imagined deals away and starts fresh next turn.

| Step | Idea used | Section |
| --- | --- | --- |
| Judge a risky choice | Probability, expected value | 2 |
| Learn from what players do | Bayes' rule | 3 |
| Imagine fair, valid deals | Completion counting, weights | 4 |
| Predict imperfect players | Softmax, inverse temperature | 5 |
| Score a move quickly | Heuristics | 6 |
| Play the future many times | Monte Carlo simulation | 7 |
| Finish the round well | Priority orders | 8 |
| Win the match | Win probability, normal distribution | 9 |

### The goal: utility U

The AI rates every imagined ending with one number, **U**, from −1 to +1:

- **+1:** the match ends and the AI wins.
- **−1:** the match ends and someone else wins.
- **In between:** the match continues, and U = 2 × (chance the AI eventually wins) − 1. A 50% chance gives U = 0; a 75% chance gives U = 0.5.

The AI picks the card with the highest average U. Section 9 explains how it estimates the chance of winning.

## 2. Probability and expected value

A **probability** is a number from 0 (impossible) to 1 (certain). When all cases are equally likely, it is favourable cases ÷ total cases.

- **Both of two independent things:** multiply. P(10♥ with Opponent 1 *and* J♥ with Opponent 2) = 1/3 × 1/3 = 1/9.
- **Either of two separate cases:** add.

**Expected value** is the long-run average of an uncertain result: each possible value times its probability, added up.

```latex
E[X] = \sum_{\text{outcomes}} P(\text{outcome}) \times \text{value}
```

A die averages (1+2+3+4+5+6) × 1/6 = 3.5, though no single roll gives 3.5. A good player picks the best expected value, not the best possible outcome.

### Worked example: 9♥ or J♦?

You hold 9♥ and J♦; all three opponents are blocked; you go out on your second turn. Assume each opponent is equally likely to hold any unseen card (equal hand sizes). Each opponent gets one turn before you go out.

**Play 9♥ first.** 10♥ becomes playable. Someone holds it and is forced to play it: 10 points, certain. J♥ is played only if its holder sits *after* the 10♥ holder:

| 10♥ holder | Chance | J♥ played if it's with | Chance |
| --- | --- | --- | --- |
| Opponent 1 | 1/3 | Opponent 2 or 3 | 2/3 |
| Opponent 2 | 1/3 | Opponent 3 | 1/3 |
| Opponent 3 | 1/3 | nobody left | 0 |

P(J♥ played) = 1/3 × 2/3 + 1/3 × 1/3 = 1/3. Q♥ needs 10, J, Q with Opponents 1, 2, 3 in order: about 1/27. (That treats ownership as independent. With fixed hand sizes it isn't quite: if each opponent held exactly 2 of 6 unseen cards, the chance would be 2/6 × 2/5 × 2/4 = 1/15. With bigger hands the difference shrinks, and the conclusion here doesn't change.)

Expected points opponents shed = 10 × 1 + 11 × 1/3 + 12 × 1/27 ≈ **14.1**.

**Play J♦ first.** Q♦ is certain (12). K♦ follows with the same 1/3 logic, and nothing comes after a K. Expected = 12 × 1 + 13 × 1/3 ≈ **16.3**.

Opponents keep about 2 more points on average with 9♥ first, so 9♥ is better.

**Hand sizes change the odds.** If opponents hold 2, 5 and 8 cards, the chance each holds a given unseen card is 2/15, 5/15 and 8/15, not 1/3 each. The method is the same; the numbers move. That's why spec v2 tests this example only from a fully specified position.

**In the spec:** expected value is everywhere: the AI maximizes the average of U (section 1).

## 3. Bayes' rule: reading opponents

Bayes' rule changes your mind by the right amount when you see evidence. P(A | B) means “probability of A, given that we know B”.

- **Prior:** belief before the evidence.
- **Likelihood:** how probable the evidence is under each possibility.
- **Posterior:** belief after the evidence.

```latex
P(H \mid E) = \frac{P(E \mid H)\, P(H)}{\sum_{\text{all possibilities } H'} P(E \mid H')\, P(H')}
```

In words: for each possibility multiply prior × likelihood, then divide each by the total.

### Worked example: an early 7♠

Opponent 1 opened 7♠. Three possible situations (the numbers are made up to show the method):

| Situation | Prior | Likelihood of opening 7♠ | Prior × likelihood | Posterior |
| --- | --- | --- | --- | --- |
| A. Holds spades worth releasing (8♠, Q♠, K♠ …), had other options | 0.4 | 0.8 | 0.32 | 0.50 |
| B. No useful spades, had other options | 0.4 | 0.3 | 0.12 | 0.19 |
| C. 7♠ was their only playable card (forced) | 0.2 | 1.0 | 0.20 | 0.31 |
| Total | 1.0 |  | 0.64 | 1.00 |

One play moved “holds useful spades” from 40% to 50%. A forced play explains it too, so the read stays cautious.

**Later evidence re-decides.** Opponent 1 later plays 6♥, which was playable back then. So they had a choice: C is ruled out. Re-dividing by 0.32 + 0.12 = 0.44: A becomes **73%**, B 27%.

### How v2 does this for real

The AI doesn't use three broad groups. For each imagined deal it knows the player's exact hand at that moment, so it can tell whether the play was forced:

- **Forced in that deal:** likelihood 1, the deal loses nothing.
- **A real choice in that deal:** likelihood = how probable that card was for that exact hand (section 5).

Example: a hand with 8♠ and A♠ opening 7♠ makes only about 10 points available to opponents (the low side; 8♠ still blocks the high side). A hand with no spades would make about 28 available. So 7♠ is a much more likely choice for the first hand, and deals giving that player such a hand gain weight.

- Even a random player's plays carry some information. Picking at random among 1, 2 or 4 legal cards makes the played card's likelihood 1, 1/2 or 1/4. So if three deals were equally likely and gave that player 1, 2 and 4 options, their posteriors become 4/7, 2/7 and 1/7. Deals where the play had fewer alternatives gain weight.
- A pass is a hard fact: deals where the passer held a playable card are never generated.

**Sure / Not-sure calls are hard facts too.** The game announces, at 2 cards and 1 card (a table setting may change this to none, or from 3 cards), whether a player can go out with nobody's help. It re-announces when that changes, so the current call describes their hand right now.

- **1 card, Not sure:** their card isn't playable right now. Every currently playable card is ruled out for them, exactly like after a pass.
- **1 card, Sure:** their card *is* playable right now. That usually narrows it to just 2–4 cards.
- **2 or 3 cards:** the call is about the cards together. The AI imagines deals as usual and throws away any where that player's cards wouldn't produce the call they made.

**In the spec:** section 5.

## 4. Imagining deals fairly

The AI imagines about 200 deals of the unseen cards per decision. Each must be **valid** (right hand sizes, nobody holds a card a pass ruled out) and the set must be **fair**: every valid deal equally likely before any behavioural evidence. Unfair sampling would quietly bias every decision.

There are far too many deals to list: 39 unseen cards split 13/13/13 gives about 10¹⁷. So the AI samples.

### Why the obvious methods fall short

- **Shuffle and reject:** deal at random, throw away invalid deals. Fair, but after a few passes almost every shuffle is invalid, so it gets very slow.
- **Deal card by card to any player who can take it:** fast, but subtly unfair: early choices squeeze later ones, so some deals come up too often.

### Completion counting

Deal card by card, but give each card to a player in proportion to **how many valid ways the rest of the deal could be completed** after that choice. That is exactly fair.

Example: unseen 8♠, 9♠, Q♥, K♦. B and C get two cards each. B passed when 8♠ was playable, so B can't hold it. There are exactly three valid deals:

| Deal | B | C |
| --- | --- | --- |
| 1 | 9♠, Q♥ | 8♠, K♦ |
| 2 | 9♠, K♦ | 8♠, Q♥ |
| 3 | Q♥, K♦ | 8♠, 9♠ |

Dealing in order:

1. **8♠:** only C can take it. C now has 1 slot left, B has 2.
2. **9♠ to B:** Q♥ and K♦ then fill B's last slot and C's last slot: **2 ways**. **9♠ to C:** Q♥ and K♦ both go to B: **1 way**. So give 9♠ to B with probability 2/3, C with 1/3.
3. Continue the same way for each remaining card.

Check: 9♠ is with B in 2 of the 3 deals, so 2/3 is right. Every deal comes out with probability 1/3.

The AI counts completions once per decision and stores them (memoization), then reuses the counts for all 200 deals.

### Weights and effective sample size

After dealing, each deal gets a weight from Bayes' rule (section 3): how well it explains opponents' past choices. Weighted averages then count believable deals more.

If a few deals carry nearly all the weight, the average rests on very few examples. The **effective sample size** measures this:

```latex
\mathrm{ESS} = \frac{(\sum w)^2}{\sum w^2}
```

Equal weights on 200 deals give ESS = 200; one deal with all the weight gives ESS = 1. If ESS is low, the AI deals more if time allows, or softens the behavioural part of the weights (raises it to the power 0.5) so a few lucky deals can't dominate. Any correction for uneven sampling is never softened.

### Fresh every turn

The original deal never changes; players only reveal cards. So the AI can rebuild its beliefs from the full history at every decision and throw the deals away afterwards. This avoids the slow loss of variety that comes from carrying the same guesses forward (v1's particle filter).

**In the spec:** sections 4.2 and 5.

## 5. Softmax and inverse temperature

Bayes' rule needs likelihoods: how probable is each card a player could choose? Real players usually pick good moves, not always. **Softmax** turns move scores into probabilities that behave like that.

```latex
P(a) = \frac{e^{\alpha\, s(a)}}{\sum_{\text{legal } a'} e^{\alpha\, s(a')}}
```

- s(a) is the move's score (section 6). Higher is better.
- e ≈ 2.718. Raising it to a power makes every score positive and magnifies the gap between scores.
- Dividing by the total makes the probabilities add up to 1.
- **α, the inverse temperature,** sets how strongly a player prefers better moves. α = 0 is pure random play; larger α is sharper play. (v1 used temperature T = 1/α; α avoids dividing by infinity for a random player.)

### Worked example

A player can play 7♠ (score 5) or 6♥ (score 3). Probability of 7♠:

| α | Who plays like this | P(7♠) |
| --- | --- | --- |
| 0 | Random | 0.50 |
| 0.25 | v2's neutral opponent | 0.62 |
| 1 | Strong player | 0.88 |
| 2 | The AI itself, in its simulations | 0.98 |

**Safety margin ε.** v2 mixes in a 10% chance of a uniformly random card: 0.9 × 0.62 + 0.1 × 0.5 = 0.61. Without it, one surprising play could wipe out deals that are actually right.

**Same model for everyone.** In v2 every opponent is modelled as neutral (α = 0.25). Learning each person's α or style needs far more data than a few rounds give, so it is deferred.

**In the spec:** section 6.3.

## 6. Heuristics: the quick move score

A **heuristic** is a rule of thumb: fast, usually good, never guaranteed. v2 uses one heuristic for three jobs: judging how likely opponents' past choices were (section 3), and choosing moves for every imagined player, opponents and the AI itself, inside simulations (section 7). It only ever looks at what that player could see: their own hand, the table, hand sizes and scores.

```latex
s(m) = -\mathrm{OpenCost} + \beta\, v(m) + \lambda\, F_{\text{after}} + \mathrm{SelfProgress} + \eta\, \mathrm{SelfContained} - \mathrm{BlockRisk}
```

| Term | Question it answers | Effect |
| --- | --- | --- |
| OpenCost | How many points does this make available to opponents? | Subtracted |
| β · v(m) | How many points am I getting rid of? | Added |
| λ · F\_after | How many free moves will I still hold? | Added |
| SelfProgress | How much closer are my own stuck cards to playable? | Added |
| η · SelfContained | Can I now play out my whole hand without anyone's help? | Added |
| BlockRisk | Could this help someone about to go out, who matters to me? | Subtracted |

### Discounts

OpenCost counts the card unlocked right away in full and cards further along less: with γ = 0.5, each step counts half the previous (100%, 50%, 25% …). This **geometric discount** reflects that deeper cards need more turns to reach. Playing 8♠ without 9♠: 9 + 0.5×10 + 0.25×11 + … Holding 9♠ makes it 0: a free move.

SelfProgress uses the same idea for my own cards, plus a flat **going-out value** κ = 5 per card, because every card, even an Ace, must go before I can go out. Opening 7♠ while holding Q♠ (four cards away): (12 + 5) × 0.7⁴ ≈ 4.1.

### Quick ownership estimate

Inside simulations there is no time for Bayes' rule, so a player estimates who holds an unseen card from hand sizes alone. If B, C and D hold 5, 3 and 1 cards, then P(B holds it) = 5/9 ≈ 56%, C 33%, D 11%. If D passed earlier when that card was playable, D is excluded: B 5/8 = 62.5%, C 37.5%.

Adding these chances over the playable cards estimates how many legal moves a player will have next turn. Few legal moves means they are squeezed, so free moves are worth more (λ grows).

### BlockRisk in match terms

When an opponent has 2 or fewer cards, unlocking a card they might need is risky. v2 weights that risk by how much it matters: full weight if that player threatens my first place or their finishing would leave me losing the match, a quarter weight otherwise. Sometimes letting a harmless player go out is fine; the simulations decide.

### Why the heuristic isn't the final judge

It can't see when the round ends. In the 9♥ / J♦ endgame its OpenCost is about 20.1 for 9♥ and 18.5 for J♦, so it leans the wrong way. Simulation and endgame search (sections 7 and 8) make the actual decision. The weights (β, γ, λ …) start as educated guesses and are tuned by **self-play**: versions of the AI play thousands of rounds against each other and the best settings are kept. One set of weights is used all round.

**In the spec:** section 6.

## 7. Monte Carlo simulation

**Monte Carlo** means estimating something by trying it many times at random and averaging. Roll a die 1,000 times and the average lands very close to 3.5.

### How the AI uses it (hand of 4 or more cards)

For each card it could play, in each of \~200 imagined deals:

1. Play the card.
2. Let everyone keep playing to the end of the round. Each imagined player uses the heuristic with softmax, seeing **only their own hand** in that deal plus the public table. Opponents play like neutral humans (α = 0.25); the AI's own later moves are sharper (α = 2).
3. Score the ending with U (section 1).

The card with the best weighted average U wins.

**Why “only their own hand” matters.** The simulator knows the whole imagined deal, because it has to apply the rules. If the imagined players could also see it, they would play impossibly well, and the AI would plan against opponents who don't exist. v2 hands each imagined player a “seat view” and nothing more.

### Paired comparisons

Each play-out is partly luck. To compare two cards fairly, the AI uses the **same deals and the same random choices** for both (common random numbers), then looks at the difference deal by deal:

```latex
D_i = U_i(\text{card A}) - U_i(\text{card B})
```

Like testing two tyres on the same road on the same day, luck mostly cancels out, and the differences show the real effect.

### How sure is the AI? Standard error

The **standard deviation** (SD) measures how spread out the differences are. The **standard error** of their average is:

```latex
\mathrm{SE} = \frac{\mathrm{SD}(D)}{\sqrt{K}}
```

With SD = 10 points and K = 200 deals, SE = 10 ÷ 14.1 ≈ 0.71. A 95% margin is about ±1.96 × SE ≈ ±1.4 points. Halving the error needs 4× as many deals.

- **Successive elimination:** after each batch, drop any card more than 2 SE behind the best. Spend the remaining time on close contenders.
- **Near-ties:** being within the margin of error doesn't make two cards equal. Estimates of 0.52, 0.48 and 0.36 might all overlap, but picking among them at random would choose the weakest a third of the time. So the AI normally plays the best average, and uses the uncertainty only to decide where to spend more simulations. It picks at random only between cards within 0.01 of the best, so humans can't read its hand from its habits.

### Always ready in 300 ms (anytime algorithm)

Before simulating anything, the AI notes the heuristic's best card as a fallback. Every part of the work (dealing, weighting, simulating) checks the clock often, so it can stop mid-batch. Each time the answer improves, it is sent ahead: first a legal card, then a safety-checked card, then early simulation results, then refined ones. At 300 ms a separate watchdog plays the best answer received so far. It can never return an illegal move or nothing.

### A safety net for obvious blunders

Sampling can miss things, so a small **tactical check** looks only at certainties. If an opponent with one card is proven (by passes and card counting) to hold 10♥, and their turn comes before mine, playing 9♥ hands them the round. If that ending is a certain match loss and another card avoids it, 9♥ is ruled out. Likewise, if a move guarantees a match win, the AI plays it. Anything uncertain stays with the simulations, because sometimes letting another player go out is exactly right.

**In the spec:** sections 8.1, 8.3, 8.4.

## 8. The endgame: priority orders

With 3 or fewer cards in hand, the AI checks every order in which it could play them, instead of relying on rough simulations. The way it does this avoids a subtle trap.

### The trap: strategy fusion

Suppose two deals are equally likely, and later in the round I must choose X or Y:

|  | Deal 1 | Deal 2 | Average |
| --- | --- | --- | --- |
| Choose X | +30 | −10 | +10 |
| Choose Y | −10 | +30 | +10 |
| “Best in each deal” | +30 (X) | +30 (Y) | +30 |

The last row picks X in deal 1 and Y in deal 2. That is only possible if I know which deal is real, and I don't. The true best I can do is +10. A search that optimizes separately in each imagined deal promises +30 that doesn't exist. v1's endgame made this mistake.

In symbols, the mistake is E\[max\] (average of each deal's best) when the honest quantity is max E (best of the averages):

```latex
\text{wrong: } \mathbb{E}_D\big[\max_o U(o, D)\big] \qquad \text{right: } \max_o \mathbb{E}_D\big[U(o, D)\big]
```

### The fix: one plan for all deals

1. List every order of my cards that starts with a card I can play now. Three cards have at most 3 × 2 × 1 = 6 orders (“3 factorial”); four have 24; seven would have 5,040.
2. Treat each order as a **priority list**: on each of my turns, play the highest-priority card that is legal; pass only if none is.
3. Play out every order across the same \~200 weighted deals. Opponents still play like real people (with some randomness), not as perfect calculators.
4. Pick the order with the best average U, and play its first card.

**Replan every turn.** After opponents move, the AI knows more. At its next turn it imagines fresh deals and evaluates the remaining orders again. It never has to stick to the old plan.

Example: holding 9♥, J♦, K♠, the AI tries all six orders. Suppose “9♥ → J♦ → K♠” averages best: it plays 9♥ now and replans next turn with two cards left.

This isn't perfect: it doesn't fully value information it will learn later. But it is honest, cheap (6 orders × 200 deals) and strong in practice. The more advanced method, ISMCTS, is deferred unless testing shows it is needed.

**In the spec:** section 8.2.

## 9. Winning the match

A match is several rounds. The host picks either a fixed number of rounds N, or a points threshold X (the match ends after the round in which someone goes over X). Lowest total wins; a tie goes to the player with more round wins; if still tied, the win is shared equally (k tied winners get 1/k each).

### When an imagined round ends the match

The AI applies the rules exactly: U = +1 if it wins outright, 2/k − 1 if it shares the win with k − 1 others (0 for a two-way share), −1 if someone else wins.

### When the match would continue: estimating the chance of winning

The AI needs P(win) from the new totals and the rounds left. v2 uses a simple model built from the **normal distribution**, the bell curve that describes many sums of random amounts.

**Step 1: rounds left, R.** Rounds mode: N minus rounds played. Threshold mode: estimate how many rounds until the highest total passes X, at about 15 points per player per round. With the leader at 170 and X = 200: R ≈ 30 ÷ 15 = 2.

**Step 2: chance of staying ahead of each opponent.** A player's round score varies, with a spread (standard deviation) of about 15 points. Over R rounds, the *difference* between two players' totals spreads by 15 × √(2R):

- **√R:** spreads of independent rounds don't add up directly; their squares do. 4 rounds spread twice as much as 1, not four times.
- **√2:** both players' scores are uncertain, not just one.

Then, with g = their total minus mine (positive means I'm ahead):

```latex
P(\text{beat } j) = \Phi\!\left(\frac{g_j}{15\sqrt{2R}}\right)
```

Φ (“phi”) turns a number of standard deviations into a probability: Φ(0) = 0.5, Φ(1) ≈ 0.84, Φ(2) ≈ 0.98.

Example: I lead B by 20 with 4 rounds left. 15 × √8 ≈ 42.4, so P(beat B) = Φ(20 ÷ 42.4) = Φ(0.47) ≈ 0.68.

**Step 3: combine, carefully.** It's tempting to multiply the chances of beating each opponent. But they aren't independent: they all depend on *my* future score. If my next rounds go badly, I lose to everyone at once. With four level players, multiplying gives 0.5 × 0.5 × 0.5 = 12.5%, when the fair answer is obviously 25%.

The fix is to fix my own future score first. For each possible value of it, the opponents' scores really are independent, so the chance of beating all of them is a simple product. Then average over my possible scores, weighting each by the bell curve:

```latex
\hat P(\text{win}) = \int \varphi(z) \prod_j \Phi\!\left(\frac{g_j}{15\sqrt{R}} - z\right) dz
```

z is how many standard deviations my own future score lands from average, and φ is the bell curve's height there. In code this is a short loop over about 33 values of z. Distant opponents contribute values near 1 and barely matter; close rivals dominate. That's how the AI learns whom to target without being told.

This is deliberately simple. A later version can learn P(win) from thousands of self-play matches.

### Worked example: ending the match on purpose

Threshold X = 200. Totals before the round: AI 110, B 108, C 155, D 185.

| Player | Move A: round / total | Move B: round / total |
| --- | --- | --- |
| AI | 0 / 110 | 5 / 115 |
| B | 4 / 112 | 15 / 123 |
| C | 20 / 175 | 8 / 163 |
| D | 10 / 195 | 20 / 205 |

- **Move A:** nobody passes 200, so the match goes on with the AI just 2 ahead of B. With R = 1: P(beat B) = Φ(2 ÷ 21.2) ≈ 0.54. U ≈ 2 × 0.54 − 1 ≈ **+0.08**.
- **Move B:** D passes 200, the match ends, and the AI wins with 115. U = **+1**.

The AI prefers B even though it takes 5 points itself. Two different players matter: D is the **termination target** (whose points end the match), B the **competitive target** (who threatens first place).

No rule tells the AI “push someone over the threshold when ahead” or “avoid ending the match when behind”. These behaviours come out of U and the simulations.

### A single casual round

With no match settings, going out matters most: U = 0.7 × (+1 if the AI goes out, −1 if not) + 0.3 × (−my points + average opponent points) ÷ 50. Without the going-out part, losing a round with scores (1, 0, 45, 45) would rate above winning one with (0, 5, 8, 2).

**In the spec:** section 7.

## 10. Glossary

| Term | Plain meaning | Section |
| --- | --- | --- |
| Anytime algorithm | Always has an answer ready; improves it until time runs out | 7 |
| Bayes' rule | Updating a belief by the right amount when evidence arrives | 3 |
| Common random numbers | Comparing options on the same deals and random choices | 7 |
| Competitive target | The player threatening my first place | 9 |
| Completion counting | Dealing cards in proportion to how many valid ways the deal can be finished, so every valid deal is equally likely | 4 |
| Conditional probability, P(A \| B) | Probability of A once you know B | 3 |
| Effective sample size (ESS) | How many imagined deals are really contributing | 4 |
| ε (epsilon) | Small chance of a random move, as a safety margin | 5 |
| Expected value | Long-run average of an uncertain result | 2 |
| Going-out value (κ) | Credit for every stuck card, since all cards must go before you can go out | 6 |
| Heuristic | Fast rule of thumb for scoring a move | 6 |
| Inverse temperature (α) | How strongly a player sticks to better moves; 0 = random | 5 |
| Likelihood | How probable the evidence is under a given possibility | 3 |
| Memoization | Storing results of a calculation so they can be reused | 4 |
| Monte Carlo | Estimating by repeated random trials | 7 |
| Normal distribution, Φ | The bell curve; Φ turns “standard deviations ahead” into a probability | 9 |
| Posterior / prior | Belief after / before seeing evidence | 3 |
| Priority order | A ranked list of my cards: play the highest-ranked legal one each turn | 8 |
| Replanning | Re-deciding each turn with what has been learned | 8 |
| Seat view | What one player can legitimately see: own hand, table, hand sizes, scores | 7 |
| Self-play | Tuning the AI by having versions play each other | 6 |
| Softmax | Turning scores into probabilities | 5 |
| Standard deviation / standard error | Spread of individual results / typical error of their average | 7 |
| Strategy fusion | The illusion of planning as if you knew which imagined deal is real | 8 |
| Termination target | The player whose points could end the match | 9 |
| Utility (U) | The AI's −1 to +1 rating of an outcome in match terms | 1 |
