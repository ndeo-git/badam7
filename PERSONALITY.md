# Table personality (planned, not built)

Status: design only. Unveil after the server-side game and per-move deltas (A.24) are done. Discussed with Nikhil,
Dec 2026.

## Goal

Give every table a voice so the game feels alive, at AI tables and all-human tables alike, across every game in the
app (Badam 7, 5-3-2, Teen Patti, 7-8). Look, layout and flow stay identical across games; only words, characters and
sounds change. This can set the app apart and later become a paid extra.

## Two host choices (table settings)

- **Mood** (tone):
  - **Ghar** (default): warm, gentle teasing.
  - **Masti:** cheeky, playful trash talk, big moments.
  - **Shaant:** minimal, factual lines; AI characters stay silent; soft sounds.
- **Household** (cultural flavour):
  - **Plain** (default): plain English, no regional words, no festival or setting assumptions.
  - **Marathi household:** Marathi words, relatives as AI characters (Aaji, Kaka, Mavshi, Atya, Mama, Dada, Tai).
  - Later: other households as packs (e.g. Punjabi, Gujarati, Tamil).
- **Occasion** (optional, off by default): Diwali, Holi, Christmas, a wedding, a birthday. Lines only mention an
  occasion when the table picked it.
- Language of the interface is per player, separate from these.

## Who speaks

- **Narrator:** the table's own voice, not a seat, like a sports commentator. Always present (except quieter in
  Shaant), so all-human tables keep the personality.
- **AI characters:** each has one quirk and keeps it in every game. Names and wording come from the household
  (neutral names in Plain).
  - Example (Marathi household): Aaji, sly and sweet, blocks you then offers chai; Kaka grumbles at every pass; Mama
    shows off when winning; Mavshi praises everyone; Dada the quiet strategist.

## Where it shows

- AI speech bubbles over a seat chip for about 2 s.
- Announcement wording: pass, Sure / Not sure, now SURE, out (and each game's own moments).
- Round and champion shows: headline and one line.
- Per-mood sound sets. No spoken voice at first (synthesized voices sound robotic); a later idea is family-recorded
  lines.

## Teasing rules

- Tease the situation, the AI and the narrator itself. Tease a human only in Masti, lightly, never about a big loss.
- Never anything about real-life traits, religion, region, gender or age.
- At most one line every few turns; big moments always get one.

## Keeping it fresh

1. **Line banks with blanks** ("{name} has held {card} for {n} turns…"), many lines per moment, a per-table
   no-repeat memory, and situation triggers (comebacks, streaks, near-misses, long blocks, two players Sure at once).
   Free, works offline.
2. **New packs with releases:** written in batches with Claude offline, reviewed by Nikhil before shipping.
3. **Live AI commentator** (later, paid host extra): an AI writes lines about the actual game. Needs the server (no
   API key on phones), with a safety filter and a cost cap per table.

## How it fits the engine

- Each game module emits named moments with plain facts through `env.emit` (Badam 7: opener, pass, sure, notSure,
  nowSure, out, roundEnd, champion; trick games: trickWon, trumpCalled, contractMade…; Teen Patti: blind, show,
  fold…).
- A game-agnostic personality layer turns moments + mood + household + occasion into a line. Same line on every
  phone: picked from a seed shared by the table (round id + moment index), so no extra Firebase writes.
- Mood, household and occasion are table settings with stored-key mappings and defaults; old phones that don't know
  them show today's plain text.

## Example lines (to react to, not final)

- Ghar / Plain: deal "Cards are out. Good luck, everyone." · pass "Nothing for me this time." · round end "Well
  played, {name}! Round to you."
- Masti / Plain: "PASS. Saving my cards for retirement." · "Who is sitting on 7♠? I can see you…" · "Caught holding
  the King! 👑 13 points of shame."
- Shaant: "Round 3. Your turn, {name}." · "{name} · Sure" · "Champion: {name}"
- Narrator (any game): "7♥ is down. Let the games begin." · "Third pass in a row for {name}. Someone is holding the
  key card…" · "{name} goes from last to first. What a comeback!"
- Marathi household, Ghar: "Chala, cards are out." · Kaka: "Arre, nothing for me again." · "Shabbas, {name}!"

## Open questions

- Neutral AI names for the Plain household.
- How many lines per moment before launch (suggest 10+).
- Whether players can mute the chatter for themselves.
- Pricing of packs and the live commentator.
