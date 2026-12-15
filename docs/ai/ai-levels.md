# How the AI levels play

How each AI level in Badam 7 chooses its card, and how the levels differ. Written for people who play against them; the
code is `js/games/badam7/ai.js` (Easy, Normal, Hard's rules, Classic) and `js/games/badam7/expert.js` (Hard's
simulations).

**Three levels to pick (since A.20):** Easy · Normal · Hard. Hard is the simulation player, called `expert` in the code
and the other docs. The rule-of-thumb player that was Hard until A.19 (`hard` in the code) still plays, in two places:
at tables of 6–8 players, and on any move where the simulations run out of time. Tables saved by older pages that say
"hard" are played by the simulations too.

**What every level shares:**

- **The same rules:** every level must play if it can, and with only one legal card it simply plays it. The levels
  differ only when there is a choice.
- **No peeking:** no level sees anyone else's hand. Each sees only what a person at the table sees:
  - its own cards and the piles;
  - how many cards each player holds;
  - the Sure / Not-sure calls;
  - the last 8 moves, passes included.
- **The same goal:** end the round with as few points in hand as possible, and leave the others with as many as
  possible.

## In one line each

| Level | How it plays |
| --- | --- |
| **Easy** | Plays a random legal card. |
| **Normal** | Plays sensibly about two moves in three; the other third it plays a random legal card, like a person who isn't concentrating. |
| **Hard** | Imagines how the round could go: deals the unseen cards many times and plays each card out to the end of the round. At 6–8 players it plays by Hard's rules (below). |
| **Hard's rules** | Not a level you pick: Hard's fallback, and the Hard before A.20. Never slips. Blocks the others, plays towards its own stuck cards early, sheds high cards when the round may end soon, and plays its last cards in the best order. |
| **Classic** | Not a level you pick: it plays for people who are away or out of time. |

## Easy

- **How it plays:** whenever it has a choice, Easy picks one of its legal cards at random. It has no plan: it may open a
  7 nobody needed, play a 6 that hands someone their 5, or keep a King to the end.
- **Why:** a level that anyone, including a child, can beat while learning the game.

## Normal

Normal plays like a decent player who doesn't concentrate on every move.

- **About 35% of its moves are slips:** a random legal card, as Easy would play.
- **The other moves are careful.** It asks one question of each card: "if I play this, how many points do I expect to
  be left holding when the round ends?" To answer it, it:
  - **guesses how soon the round may end.** Someone at 1 card ends it far sooner than someone at 2, and 2 sooner than
    3 or more. A Sure call makes that certain or nearly; a Not-sure call makes it less likely. Players who just passed
    count as stuck. The more players can still play between it and someone close to going out, the more likely one
    of them opens that player's card;
  - **plans its own coming turns:** which of its cards it can play on which turn, counting the turns others take to
    fill the gaps it can't fill itself;
  - **counts what it will probably be left with.** A card it can only play late is likely still in its hand when the
    round ends, and costs its points. So when the round may end soon it gets rid of high cards first, and when the
    round has a long way to go it keeps flexible cards.
- **It barely tries to block.** It counts the points a card opens up for others, but only lightly. Hard's rules
  block with their own scores, much more strongly.
- **It misjudges how close the round is to ending** by up to ±40% on each move, so it sometimes sheds too early or
  too late.

## Hard's rules (the fallback; Hard until A.19)

Hard's rules never slip. They score every legal card on several ideas at once and play the best score. Today they play
at 6–8 players, and on any move where Hard's simulations run out of time. The main habits:

- **Plays towards its own stuck cards early.** If it holds the 9♣ and the 7♣ is down, it plays the 8♣ early. A card it
  can't reach on its own needs other players to fill the gap first, and that takes turns, so it starts the chain
  sooner.
- **Blocks.** A card is worth holding by the points of others' cards it keeps stuck. Holding the 8♥ keeps the 9, 10,
  J, Q and K of hearts in other hands, a lot of points. It is reluctant to open a card for others, and most
  reluctant when the player likely to hold that card is close to going out.
- **Keeps a lone 7.** A 7 with no other cards of its suit in hand opens the whole suit for everyone and helps it not
  at all, so it holds it as a strong block.
- **Uses passes as evidence.** A player who passed holds none of the cards that were playable then. So it knows who
  a card it opens can't help, and who it might.
- **Uses A and K as free moves.** They open nothing for anyone, so playing them buys time while it keeps its blockers.
- **Sheds Q and K early.** Being caught with them costs the most, and they block little: a K blocks nothing, and a Q
  blocks only its K.
- **Weighs danger.** It rates each opponent's danger of going out: fewer cards is more dangerous, a Sure call more
  than a Not sure, and the next player to move more than a later one. As danger rises it blocks less and sheds high
  cards more.
- **Adds Normal's points model, at full strength.** On top of the habits above it adds Normal's careful calculation,
  without the misjudging. That calculation barely matters until someone is close to going out, so it mainly changes
  the end of the round.
- **Plays its last cards in the best order.** When it is sure of going out, its own points will be 0 in any order, so
  it plays first the cards that open least for others and keeps the strongest block for last. With a 3 and a 10 of
  different suits it plays the 3 first, so the J, Q and K of the 10's suit stay stuck as long as possible.

## Normal and Hard's rules side by side

| Situation | Normal | Hard's rules |
| --- | --- | --- |
| Any move | 1 in 3 is a random card | Always its best card |
| A card that opens high cards for others | Barely minds | Holds it while those points are worth blocking |
| A lone 7 | No special treatment | Keeps it as a block |
| A player who just passed | Counts them as stuck | Also rules out the cards they can't hold, and lets them guide which block matters |
| Someone close to going out | Sheds high cards, but misjudges how close by up to ±40% | Sheds high cards, blocks that player's likely cards hardest |
| A and K | Plays them when its points model says so | Uses them as free moves to keep its blockers |
| Sure of going out | Plays in the order its plan finds | Plays first what opens least, keeps its best block for last |

## Classic: playing for people who are away

When a person is away or runs out of time, the host plays for them with **Classic**, whatever level the table's AI
players are. Classic is the game's original AI, unchanged since A.14. It prefers cards that lead towards more of its
own cards of the same suit, and avoids opening a 7 it can't follow up. It stays the same so that being away neither
punishes nor helps anyone.

## Hard (simulations)

Hard works differently from the levels above: instead of scoring each card with rules of thumb, it simulates many
possible rounds and plays the card that does best across them. The docs call it Expert, its name in the code. Its
strategy is described in:

- `docs/ai/hard-ai-strategy-spec-v2.md`: the specification (v2.2);
- `docs/ai/hard-ai-explained.md`: the maths behind it, in plain words;
- `docs/ai/hard-ai-simulation-results.md`: how it was tested and how it compares with Hard's rules.

At 6–8 players Hard plays by Hard's rules: in the simulator the simulations weren't clearly better there, and they
were slow. On a slow phone, if fewer than 50 simulated deals finish in about 250 ms, Hard's rules play that move.

## How strong each level is

All four players played each other: 50 sets of deals, each played with the levels in all 24 seat orders, 1200 matches
per limit (from `docs/ai/hard-ai-simulation-results.md`).

| Player | Matches won, to 100 points | Matches won, to 200 points | Points left per round |
| --- | --- | --- | --- |
| Easy | 63 (5%) | 26 (2%) | 17.9 |
| Normal | 162 (14%) | 113 (9%) | 15.2 |
| Hard's rules (`hard`) | 437 (36%) | 496 (41%) | 11.4 |
| Hard (`expert`) | 538 (45%) | 565 (47%) | 10.7 |

**The three levels you pick, at one table** (`tests/ai-gaps.js`, 3,000 rounds per table size, every level in every
seat; points left per round):

| Players | Easy | Normal | Hard | Easy − Normal | Normal − Hard |
| --- | --- | --- | --- | --- | --- |
| 3 | 21.70 | 16.82 | 5.46 | 4.88 | 11.36 |
| 4 | 16.62 | 13.41 | 9.78 | 3.21 | 3.64 |
| 5 | 14.94 | 13.09 | 10.75 | 1.85 | 2.34 |

The longer the match, the less luck counts: at 200 points Easy and Normal win less often than at 100.
