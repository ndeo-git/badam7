// Hand-made positions Hard and Expert must play a set way (Nikhil's cases from real games, and the endgame example in
// CLAUDE.md). Each step of expect is a card, or a list of acceptable cards (spec v2.2, 10.4). Run alone:
// node tests/ai-cases.js [path to another ai.js] (Hard, then Expert if that ai.js has it). tests/ai-sim.js runs them
// for Hard as checks, and its tuner rejects weights that fail them. A case with levels runs only for those levels.
// Card codes are rank + suit: 11D is J♦, 1C is A♣.
const path = require('path');
const { growPiles } = require('../js/games/badam7/rules.js');

// A seeded random, so the tiny tie-break noise is the same on every run.
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

const CASES = [
  {
    // Mavshi (next to play) is at 1 card, Not sure; everyone else passes. Every open pile end is one of Aaji's cards,
    // so the piles are forced: ♠ 5–K, ♥ A–10, ♣ 4–K, ♦ A–10, and only 6 cards are unseen (Mavshi 1, Kaka 3, Atya 2).
    // The diamonds open nothing and the round is likely to last, so they go first; then J♥ (shed 11 points while
    // Mavshi may go out) or 3♣: Nikhil accepts 3♣ too, a calculated risk (decided 2026-12-14; Expert plays it).
    name: 'Mavshi at 1 card (Not sure), others passing: J♦ Q♦ K♦, then J♥ or 3♣',
    hand: ['11D', '12D', '13D', '3C', '4S', '11H', '1C'],
    piles: { S: [5, 13], H: [1, 10], C: [4, 13], D: [1, 10] },
    cardsLeft: [7, 1, 3, 2],
    calls: { 1: { call: 'unsure', cardsLeft: 1 }, 3: { call: 'unsure', cardsLeft: 2 } },
    history: [{ seat: 0, card: '4C' }, { seat: 1, card: 'pass' }, { seat: 2, card: 'pass' }, { seat: 3, card: 'pass' }],
    others: 'pass', // after each of Aaji's plays, everyone else passes again
    expect: ['11D', '12D', '13D', ['11H', '3C']],
  },
  {
    // An opponent is at 1 card, Not sure, and moves last before the bot; the two players between them are still
    // playing, so either may open her card. A♠ 2♠ 3♠ open nothing for anyone, but the round may end before the bot's
    // next turn: shed Q♥ first. (Were she next to play, 3♠ first would be safe: only the bot's own play could free
    // her card before Q♥ goes next turn.)
    name: 'opponent at 1 card, others still playing: Q♥ before A♠ 2♠ 3♠',
    hand: ['1S', '2S', '3S', '12H'],
    piles: { S: [4, 13], H: [5, 11], C: [3, 10], D: [6, 9] },
    cardsLeft: [4, 9, 9, 1],
    calls: { 3: { call: 'unsure', cardsLeft: 1 } },
    history: [{ seat: 0, card: '4S' }, { seat: 1, card: '11H' }, { seat: 2, card: '10C' }, { seat: 3, card: 'pass' }],
    expect: ['12H'],
  },
  {
    // CLAUDE.md's endgame example: sure of going out with a 3 and a 10 of different suits, play the 3 first so the
    // J, Q and K behind the 10 stay stuck in others' hands as long as possible.
    name: 'sure of going out with 3♦ and 10♠: 3♦ first',
    hand: ['3D', '10S'],
    piles: { S: [7, 9], H: [7, 7], C: null, D: [4, 7] },
    cardsLeft: [2, 6, 6],
    calls: { 0: { call: 'sure', cardsLeft: 2 } },
    history: [],
    expect: ['3D'],
  },
  {
    // From a live 4-player game (2026-12-16). Expert holds 4♥ and J♣; ♥ 5–K and ♣ A–10 are down, ♠ and ♦ complete.
    // Five cards are unseen (A♥ 2♥ 3♥ Q♣ K♣): one opponent holds 1 (Not sure), the other two hold 2 each. Either
    // card first, Expert fails to go out about as often (the 1-card player holding the card it opens), and J♣ first
    // keeps Expert's own points lower (4 at risk, not 11). But 4♥ first keeps J♣ back, so Q♣ and K♣ (25 points) stay
    // stuck in the others' hands when Expert goes out; J♣ first lets Q♣ go. Expert's goal counts the others' points
    // too (the others' average minus its own): 4♥ scores about 2.4 points better per round, whichever seat the 1-card
    // player is in. Tested against own points only, own × 1.5, and the gap to the closest rival, in 3–5-player
    // matches against Hard and against Expert (docs/ai/hard-ai-simulation-results.md, "Round goal"): none beat the
    // current goal, so 4♥ is the expected play. Expert only: Hard (A.19) plays J♣ by its own rules.
    name: 'Expert, 4♥ or J♣, 1-card player in seat 1: 4♥ (keeps Q♣ K♣ stuck)',
    levels: ['expert'],
    hand: ['4H', '11C'],
    piles: { S: [1, 13], H: [5, 13], C: [1, 10], D: [1, 13] },
    cardsLeft: [2, 1, 2, 2],
    calls: { 1: { call: 'unsure', cardsLeft: 1 }, 2: { call: 'unsure', cardsLeft: 2 }, 3: { call: 'unsure', cardsLeft: 2 } },
    history: [],
    expect: ['4H'],
  },
  {
    // the same position, the 1-card player in another seat (see above)
    name: 'Expert, 4♥ or J♣, 1-card player in seat 2: 4♥ (keeps Q♣ K♣ stuck)',
    levels: ['expert'],
    hand: ['4H', '11C'],
    piles: { S: [1, 13], H: [5, 13], C: [1, 10], D: [1, 13] },
    cardsLeft: [2, 2, 1, 2],
    calls: { 1: { call: 'unsure', cardsLeft: 2 }, 2: { call: 'unsure', cardsLeft: 1 }, 3: { call: 'unsure', cardsLeft: 2 } },
    history: [],
    expect: ['4H'],
  },
  {
    // the same position, the 1-card player in another seat (see above)
    name: 'Expert, 4♥ or J♣, 1-card player in seat 3: 4♥ (keeps Q♣ K♣ stuck)',
    levels: ['expert'],
    hand: ['4H', '11C'],
    piles: { S: [1, 13], H: [5, 13], C: [1, 10], D: [1, 13] },
    cardsLeft: [2, 2, 2, 1],
    calls: { 1: { call: 'unsure', cardsLeft: 2 }, 2: { call: 'unsure', cardsLeft: 2 }, 3: { call: 'unsure', cardsLeft: 1 } },
    history: [],
    expect: ['4H'],
  },
];

/** Is the card one of the step's acceptable cards? */
const accepts = (step, card) => (Array.isArray(step) ? step.includes(card) : step === card);
/** A step as text: 11H, or 11H/3C for a choice. */
const stepText = step => (Array.isArray(step) ? step.join('/') : step);

/**
 * Plays each case with the given pick function (pickCard's signature) at the given level (Hard by default).
 * @returns {{name: string, ok: boolean, got: string[], expect: string[]}[]}
 */
function runCases(pickCard, weights, level = 'hard') {
  // a case with levels runs only for those levels (the 4♥ case is Expert's: Hard plays by its own rules)
  return CASES.filter(c => !c.levels || c.levels.includes(level)).map(c => {
    const hand = c.hand.slice(), got = [], history = c.history.slice(), cardsLeft = c.cardsLeft.slice();
    let piles = c.piles;
    const rnd = rng(1);
    for (let step = 0; step < c.expect.length; step++) {
      const view = { me: 0, piles, isFirstMove: false, cardsLeft: cardsLeft.slice(), calls: c.calls, history: history.slice(-8) };
      const card = pickCard(level, hand, view, rnd, weights);
      got.push(card);
      if (!card || !accepts(c.expect[step], card)) break;
      hand.splice(hand.indexOf(card), 1); cardsLeft[0]--; piles = growPiles(piles, card); history.push({ seat: 0, card });
      if (c.others === 'pass') for (let seat = 1; seat < cardsLeft.length; seat++) history.push({ seat, card: 'pass' });
    }
    const ok = got.length === c.expect.length && got.every((card, step) => accepts(c.expect[step], card));
    return { name: c.name, ok, got, expect: c.expect.map(stepText) };
  });
}

module.exports = { CASES, runCases };

if (require.main === module) {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : '../js/games/badam7/ai.js';
    const ai = require(file), results = runCases(ai.pickCard);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} Hard: ${r.name}${r.ok ? '' : ` (played ${r.got.join(' ')}; expected ${r.expect.join(' ')})`}`);
  // Expert (A.20), seeded like Hard. Case 2 is a near-tie for it at 200 deals (Q♥ on 3 seeds of 5; with 4000 deals Q♥ on
  // every seed), so a change in its random numbers may flip it: check with more deals before calling it wrong.
  const expert = /expert/.test(require('fs').readFileSync(require.resolve(file), 'utf8')) ? runCases(ai.pickCard, undefined, 'expert') : [];
  for (const r of expert) console.log(`${r.ok ? 'PASS' : 'FAIL'} Expert: ${r.name}${r.ok ? '' : ` (played ${r.got.join(' ')}; expected ${r.expect.join(' ')})`}`);
  // a failing case shows what the expected-points model worked out for each card it could play at that step
  for (const r of results.filter(r => !r.ok && ai.explainModel)) {
    const c = CASES.find(x => x.name === r.name), hand = c.hand.filter(card => !r.got.slice(0, -1).includes(card));
    let piles = c.piles; for (const card of r.got.slice(0, -1)) piles = growPiles(piles, card);
    const view = { me: 0, piles, isFirstMove: false, cardsLeft: c.cardsLeft.map((n, i) => i ? n : hand.length), calls: c.calls, history: c.history };
    for (const d of ai.explainModel(hand, view)) console.log(`    ${d.card.padEnd(4)} round ends before its next turn ${(d.endBeforeMyTurn * 100).toFixed(1).padStart(5)}%   expected points ${d.expected.toFixed(2).padStart(5)}   released ${String(d.release).padStart(3)}   score ${d.score.toFixed(3)}`);
  }
  process.exit(results.concat(expert).every(r => r.ok) ? 0 : 1);
}
