// checks.js — hand-made positions for Sure / Not-sure calls and the tactical rule (spec 4.2, 8.5).
// node checks.js. Each position lists the card Expert must play; the in-between position also checks that the rule
// doesn't blindly shed its highest card. Card codes: rank + suit (12C is Q♣).
'use strict';
const C = require('./core.js'), MC = require('./mc.js');

const OPTS = { K: 200, seed: 7, ctx: { mode: 'pts' }, useCalls: true, tactical: true };
const card = C.fromCode;
// piles as [lo, hi] per suit S H C D (0 = not started)
const PILES = { lo: [1, 1, 1, 1], hi: [13, 8, 11, 12] }; // ♠ A–K, ♥ A–8, ♣ A–J, ♦ A–Q: 44 cards down

const CHECKS = [
  {
    // 2 cards, both legal; the Sure 1-card opponent (seat 1, holding K♦, the only playable unseen card) moves next.
    // Nobody else plays before the round ends, so only Expert's shed counts: Q♣ (12) over 9♥ (9).
    name: 'Expert holds 2 cards, a Sure 1-card opponent moves next: the higher-value legal card',
    hand: ['9H', '12C'], sizes: [2, 1, 5], calls: [null, true, null],
    history: [{ seat: 2, card: 'pass' }],
    expect: '12C',
  },
  {
    // Same, at 4 players with three legal cards.
    name: '4 players, Sure 1-card opponent next, three legal cards: the highest',
    hand: ['9H', '12C', '10H'], sizes: [3, 1, 2, 2], calls: [null, true, null, null], history: [],
    expect: '12C',
  },
  {
    // Seat 1 moves before the Sure player (seat 2, holding K♦). Seat 1 passed, so it holds none of the playable
    // cards, and the unseen J♥ Q♥ K♥ K♣ are all its cards. Q♣ (12) would hand it K♣ (13): Expert ends with 19
    // against seat 1's 36, a gap of −1. 9♥ (free: Expert holds 10♥) leaves seat 1 stuck with 49: a gap of +2.5.
    name: 'someone moves in between: 9♥, not the highest card Q♣ (which frees K♣ for them)',
    hand: ['9H', '10H', '12C'], sizes: [3, 4, 1], calls: [null, null, true],
    history: [{ seat: 1, card: 'pass' }],
    expect: '9H',
  },
];

let failed = 0;
for (const k of CHECKS) {
  const history = k.history.map(e => ({ seat: e.seat, card: e.card === 'pass' ? -1 : card(e.card) }));
  const view = { me: 0, hand: k.hand.map(card), lo: PILES.lo.slice(), hi: PILES.hi.slice(), first: false, sizes: k.sizes,
    history, historyIsFull: false, calls: k.calls };
  const got = C.toCode(MC.mcPick(view, Object.assign({}, OPTS, { stats: {} })));
  const plain = C.toCode(MC.mcPick(view, Object.assign({}, OPTS, { tactical: false })));
  const ok = got === k.expect;
  if (!ok) failed++;
  console.log(ok ? 'PASS' : 'FAIL', k.name, ok ? '' : `(played ${got})`, `| without the rule: ${plain}`);
}
process.exitCode = failed ? 1 : 0;
