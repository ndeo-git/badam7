// Expert checks (A.20), run by tests/check.sh:
// 1. Fidelity: on seeded random positions, the game's Expert (pickCard 'expert', through the game's AiView) and
//    mcsim's Monte Carlo AI (mcsim/mc.js, the settings A.20 ported) must pick the same card. 3000 positions before the
//    port was accepted (all the same); check.sh runs 500.
// 2. The time budget: a slow clock stops the search and Hard plays instead.
// 3. Calls and the tactical rule: mcsim's hand-made positions (mcsim/checks.js), played by the port.
// 4. The deal sampler: every valid deal equally likely, and no deal breaks a constraint.
// 5. The public Hard: seats at level 'hard' or 'expert' are both played with the expert style.
// node tests/expert-fidelity.js [positions = 500] [first seed = 1]
// Positions: 3–5 players (Expert plays as Hard at 6+), played part-way by the spec policy, with Sure / Not-sure calls
// from 2 cards (the game today), from 3 cards, or none (a future table setting), and the game's last 8 moves.
const C = require('../mcsim/core.js');
const MC = require('../mcsim/mc.js');
const { pickCard } = require('../js/games/badam7/ai.js');

const POSITIONS = +process.argv[2] || 500;
const FIRST_SEED = +process.argv[3] || 1;
const MC_OPTS = { K: 200, ctx: { mode: 'pts' }, useCalls: true, tactical: true };
const CALL_THRESHOLDS = [2, 2, 3, 0]; // mostly today's game

/** A position: play a seeded round with the spec policy up to a random move where the player on turn has a choice. */
function makePosition(seed) {
  const rnd = C.rng(seed);
  const n = 3 + Math.floor(rnd() * 3);
  const callAt = CALL_THRESHOLDS[Math.floor(rnd() * CALL_THRESHOLDS.length)];
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const hands = Array.from({ length: n }, () => []);
  deck.forEach((c, i) => hands[i % n].push(c));
  const lo = [0, 0, 0, 0], hi = [0, 0, 0, 0], hist = [], decl = {};
  let first = true, turn = hands.findIndex(h => h.includes(C.OPEN));
  const stopAfter = Math.floor(rnd() * 90); // late positions too, so calls and the tactical rule show up
  for (let step = 0; step < 3000; step++) {
    const h = hands[turn], legal = C.legalOf(h, lo, hi, first, []);
    if (step >= stopAfter && legal.length >= 2) return { n, callAt, hands, lo, hi, first, hist, decl, turn };
    if (legal.length) {
      const own = new Uint8Array(52); for (const x of h) own[x] = 1;
      const c = C.policyPick(legal, h, own, lo, hi, hands.map(x => x.length), turn, 0.25, 0.1, rnd, C.W);
      h.splice(h.indexOf(c), 1); C.grow(lo, hi, c); first = false; hist.push({ seat: turn, card: c });
      if (!h.length) return null; // the round ended first: try another seed
      hands.forEach((x, i) => { if (x.length >= 1 && x.length <= callAt) decl[i] = { call: C.goOutAlone(x, lo, hi) ? 'sure' : 'unsure', cardsLeft: x.length }; });
    } else hist.push({ seat: turn, card: -1 });
    turn = (turn + 1) % n;
  }
  throw new Error('round did not end');
}

const piles = (lo, hi) => { const o = {}; for (let s = 0; s < 4; s++) o[C.SUITS[s]] = lo[s] ? [lo[s], hi[s]] : null; return o; };

let checked = 0, differ = 0, seed = FIRST_SEED;
const kinds = { calls1: 0, calls2plus: 0, endgame: 0, tacNext: 0, tacBetween: 0, players: { 3: 0, 4: 0, 5: 0 } };
const t0 = Date.now();
while (checked < POSITIONS) {
  const pos = makePosition(seed++);
  if (!pos) continue;
  const { n, hands, lo, hi, first, hist, decl, turn } = pos;
  const sizes = hands.map(x => x.length);
  const recent = hist.slice(-8);
  // The number the game's random function hands Expert, and the seed Expert makes from it.
  const r = C.rng(seed * 7 + 3)();
  const mcSeed = 1 + Math.floor(r * 2147483646);
  // mcsim: integer view; a call counts only while its card count is the player's current count.
  const calls = sizes.map((s, i) => (decl[i] && decl[i].cardsLeft === s ? decl[i].call === 'sure' : null));
  const stats = {};
  const want = MC.mcPick({ me: turn, hand: hands[turn], lo, hi, first, sizes, history: recent, historyIsFull: false, calls },
    Object.assign({ seed: mcSeed, stats }, MC_OPTS));
  // The game: card codes, the piles object, the stored calls (stale ones included) and the history as the game keeps it.
  const view = { me: turn, piles: piles(lo, hi), isFirstMove: first, cardsLeft: sizes, calls: JSON.parse(JSON.stringify(decl)),
    history: recent.map(e => ({ seat: e.seat, card: e.card < 0 ? 'pass' : C.toCode(e.card) })) };
  const got = pickCard('expert', hands[turn].map(C.toCode), view, () => r);
  checked++;
  kinds.players[n]++;
  if (calls.some((c, i) => c !== null && i !== turn && sizes[i] === 1)) kinds.calls1++;
  if (stats.rej) kinds.calls2plus++;
  if (stats.endgame) kinds.endgame++;
  if (stats.tacNext) kinds.tacNext++;
  if (stats.tacBetween) kinds.tacBetween++;
  if (got !== C.toCode(want)) {
    differ++;
    if (differ <= 10) console.log(`DIFFER seed ${seed - 1}: port ${got}, mcsim ${C.toCode(want)}`);
  }
}
console.log(`${checked} positions (3 players ${kinds.players[3]}, 4 ${kinds.players[4]}, 5 ${kinds.players[5]}): ` +
  `${checked - differ} same card, ${differ} different. ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`covered: a 1-card call ${kinds.calls1}, a 2+-card call (rejection) ${kinds.calls2plus}, endgame orders ` +
  `${kinds.endgame}, tactical rule (Sure player next ${kinds.tacNext}, someone in between ${kinds.tacBetween})`);
process.exitCode = differ ? 1 : 0;

// The time budget: with a slow clock the search stops after one batch (25 deals, under the 50 needed) and pickCard
// plays Hard instead; with a fast clock it runs all 200 deals.
{
  const { expertSearch, toSearchView, EXPERT_DEALS, EXPERT_BATCH } = require('../js/games/badam7/expert.js');
  let pos = null;
  for (let s = 1; !pos || pos.n !== 4; s++) pos = makePosition(s);
  const view = { me: pos.turn, piles: piles(pos.lo, pos.hi), isFirstMove: pos.first, cardsLeft: pos.hands.map(x => x.length),
    calls: {}, history: [] };
  const hand = pos.hands[pos.turn].map(C.toCode);
  const clock = stepMs => { let t = 0; return () => (t += stepMs); };
  const slow = expertSearch(toSearchView(hand, view), { seed: 5, now: clock(300) });
  const fast = expertSearch(toSearchView(hand, view), { seed: 5, now: clock(1) });
  const hard = pickCard('hard', hand, view, () => 0.5);
  const fellBack = pickCard('expert', hand, view, () => 0.5, undefined, clock(300));
  const ok = slow.card === -1 && slow.deals === EXPERT_BATCH && fast.deals === EXPERT_DEALS && fellBack === hard;
  console.log(ok ? 'PASS' : 'FAIL', `time budget: slow clock ${slow.deals} deals (plays Hard: ${fellBack === hard}), fast clock ${fast.deals} deals`);
  if (!ok) process.exitCode = 1;
}

// Calls and the tactical rule (mcsim/checks.js, spec 4.2 and 8.5), played by the port. Piles: ♠ A–K, ♥ A–8, ♣ A–J,
// ♦ A–Q (44 cards down).
{
  const { expertSearch, makeSampler } = require('../js/games/badam7/expert.js');
  const P = require('../js/games/badam7/expert-policy.js');
  const CHECKS = [
    // 2 cards, both legal; the Sure 1-card opponent (seat 1) moves next: only Expert's shed counts, Q♣ over 9♥.
    { name: 'Sure 1-card opponent next: the higher-value legal card', hand: ['9H', '12C'], sizes: [2, 1, 5], calls: [null, true, null], history: [{ seat: 2, card: -1 }], expect: '12C' },
    { name: '4 players, Sure 1-card opponent next, three legal cards: the highest', hand: ['9H', '12C', '10H'], sizes: [3, 1, 2, 2], calls: [null, true, null, null], history: [], expect: '12C' },
    // Seat 1 moves before the Sure player and passed, so the unseen J♥ Q♥ K♥ K♣ are all its cards: Q♣ would hand it K♣.
    { name: 'someone moves in between: 9♥, not the highest card Q♣', hand: ['9H', '10H', '12C'], sizes: [3, 4, 1], calls: [null, null, true], history: [{ seat: 1, card: -1 }], expect: '9H' },
  ];
  for (const k of CHECKS) {
    const view = { me: 0, hand: k.hand.map(P.fromCode), lo: [1, 1, 1, 1], hi: [13, 8, 11, 12], first: false, sizes: k.sizes, history: k.history, calls: k.calls };
    const got = P.toCode(expertSearch(view, { seed: 7 }).card);
    console.log(got === k.expect ? 'PASS' : 'FAIL', k.name, got === k.expect ? '' : `(played ${got})`);
    if (got !== k.expect) process.exitCode = 1;
  }

  // The sampler (mcsim/test_sampler.js, now with pass/fail). Small: 4 cards to two players of 2, seat 1 can't hold
  // 8♠, so seat 1 holds 2 of 9♠ Q♥ K♦: 3 valid deals, each a third of the time (±3% of 10000 in 30000 draws).
  const cardsSmall = ['8S', '9S', '12H', '13D'].map(P.fromCode);
  const cannotSmall = [0, 1, 2].map(() => new Uint8Array(52));
  cannotSmall[1][P.fromCode('8S')] = 1;
  const small = makeSampler(cardsSmall, [1, 2], [2, 2], cannotSmall);
  const counts = {};
  const draw = P.seededRandom(5);
  for (let i = 0; i < 30000; i++) { const key = small.sample(draw)[0].map(P.toCode).sort().join('+'); counts[key] = (counts[key] || 0) + 1; }
  const uniform = small.total === 3 && Object.keys(counts).length === 3 && Object.values(counts).every(n => Math.abs(n - 10000) < 300);
  console.log(uniform ? 'PASS' : 'FAIL', 'sampler: 3 valid deals, each about a third of the time', JSON.stringify(counts));
  // Big: 39 cards to three players of 13 with random constraints: right sizes, nothing a player can't hold.
  const all = []; for (let c = 0; c < 52; c++) if (c % 4) all.push(c);
  const cannotBig = [0, 1, 2, 3].map(() => new Uint8Array(52)); const rr = P.seededRandom(9);
  for (const x of all) { if (rr() < 0.2) cannotBig[1][x] = 1; else if (rr() < 0.2) cannotBig[2][x] = 1; }
  const big = makeSampler(all, [1, 2, 3], [13, 13, 13], cannotBig);
  let broken = 0;
  for (let i = 0; i < 2000; i++) big.sample(rr).forEach((hand, j) => { if (hand.length !== 13) broken++; for (const x of hand) if (cannotBig[j + 1][x]) broken++; });
  console.log(broken === 0 ? 'PASS' : 'FAIL', `sampler: 2000 deals of 39 cards with constraints, ${broken} broken`);
  if (!uniform || broken) process.exitCode = 1;
}

// The public Hard (A.20): the host plays an AI seat at level 'hard' (a table from before A.20, or a seat an older host
// added) and one at 'expert' both with the expert style; Easy and Normal keep theirs, and people away get Classic.
{
  const { moveForTurn } = require('../js/engine/round.js');
  const styleFor = (aiLevel, isAI = true) => {
    let seen = null;
    const gameState = { turn: 0, seats: [{ isAI, aiLevel }], settings: { aiLevel: 'normal' } };
    const env = { random: Math.random, now: () => 0, emit() {}, game: { legalMoves: () => ['7H'], ai: { pick: style => { seen = style; return null; } } } };
    moveForTurn(gameState, null, env);
    return seen;
  };
  const got = [styleFor('easy'), styleFor('normal'), styleFor('hard'), styleFor('expert'), styleFor(undefined, false)];
  const ok = got.join() === 'easy,normal,expert,expert,classic';
  console.log(ok ? 'PASS' : 'FAIL', `public Hard: levels easy, normal, hard, expert and a person away play as ${got.join(', ')}`);
  if (!ok) process.exitCode = 1;
}
