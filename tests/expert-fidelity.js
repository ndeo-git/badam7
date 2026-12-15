// Expert port fidelity: on seeded random positions, the game's Expert (pickCard 'expert', through the game's AiView)
// and mcsim's Monte Carlo AI (mcsim/mc.js, the settings A.20 ported) must pick the same card.
// node tests/expert-fidelity.js [positions = 3000] [first seed = 1]
// Positions: 3–5 players (Expert plays as Hard at 6+), played part-way by the spec policy, with Sure / Not-sure calls
// from 2 cards (the game today), from 3 cards, or none (a future table setting), and the game's last 8 moves.
const C = require('../mcsim/core.js');
const MC = require('../mcsim/mc.js');
const { pickCard } = require('../js/games/badam7/ai.js');

const POSITIONS = +process.argv[2] || 3000;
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
