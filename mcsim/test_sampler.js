const C = require('./core.js'), MC = require('./mc.js');
const c = (code) => C.fromCode(code);
const cards = ['8S','9S','12H','13D'].map(c);
const cannot = [new Uint8Array(52), new Uint8Array(52), new Uint8Array(52)];
cannot[1][c('8S')] = 1; // B (seat 1) cannot hold 8S
const s = MC.makeSampler(cards, [1, 2], [2, 2], cannot);
console.log('valid deals', s.total);
const cnt = {}, r = C.rng(5);
for (let i = 0; i < 30000; i++) { const h = s.sample(r); const k = h[0].map(C.toCode).sort().join('+'); cnt[k] = (cnt[k]||0)+1; }
console.log(cnt);
// bigger: 39 cards, 3 opponents of 13, random constraints; check marginal vs brute-force-free sanity and validity
const all = []; for (let i = 0; i < 52; i++) if (i % 4) all.push(i); // 39 cards
const cn = [0,1,2,3].map(() => new Uint8Array(52)); const rr = C.rng(9);
for (const x of all) { if (rr() < 0.2) cn[1][x] = 1; else if (rr() < 0.2) cn[2][x] = 1; }
const s2 = MC.makeSampler(all, [1,2,3], [13,13,13], cn);
let bad = 0; const t0 = Date.now();
for (let i = 0; i < 2000; i++) { const h = s2.sample(rr); h.forEach((hand, j) => { if (hand.length !== 13) bad++; for (const x of hand) if (cn[j+1][x]) bad++; }); }
console.log('total', s2.total.toExponential(3), 'violations', bad, 'ms per sample', (Date.now()-t0)/2000);
