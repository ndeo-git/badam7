const C = require('./core.js'), MC = require('./mc.js');
const { runCases } = require((process.env.REPO || require('path').join(__dirname, '..')) + '/tests/ai-cases.js');
const pick = (style, hand, view) => {
  const lo = [0,0,0,0], hi = [0,0,0,0];
  for (let s = 0; s < 4; s++) { const p = view.piles[C.SUITS[s]]; if (p) { lo[s] = p[0]; hi[s] = p[1]; } }
  const h = hand.map(C.fromCode);
  const history = view.history.map(e => ({ seat: e.seat, card: e.card === 'pass' ? -1 : C.fromCode(e.card) }));
  const c = MC.mcPick({ me: 0, hand: h, lo, hi, first: false, sizes: view.cardsLeft, history, historyIsFull: false }, { K: 200, seed: 3, ctx: { mode: 'pts' } });
  return C.toCode(c);
};
// the Monte Carlo AI is Expert: every case, the Expert-only ones too
for (const r of runCases(pick, undefined, 'expert')) console.log(r.ok ? 'PASS' : 'FAIL', r.name, r.ok ? '' : `(played ${r.got.join(' ')})`);
