// Before/after check for refactors (Phase A.15): compares this run's outputs with a saved baseline.
//   node tests/compare.js save         copy tests/out/{replay.json,shots/*.png} and a fresh ai-sim run into tests/out/baseline/
//   node tests/compare.js [--estimate] compare: replay states (parsed, key order ignored), screenshots pixel by pixel,
//                                      ai-sim output byte for byte (and the slow --estimate table when asked)
// Run tests/e2e.js replay shots first. Exit code 1 on any difference.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright-core');
const OUT = path.join(__dirname, 'out'), BASE = path.join(OUT, 'baseline'), CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sim = (...a) => execFileSync('node', [path.join(__dirname, 'ai-sim.js'), ...a], { maxBuffer: 1e8 }).toString().split('\n').filter(l => !/^\(\d+ s\)$/.test(l)).join('\n');

// A pixel counts as changed when its colour moves by more than 24 levels (R+G+B): Chrome dithers gradients
// slightly differently from run to run, by one or two levels. And a screen only counts as changed where changed pixels
// cluster (16+ in a 16×16 area): rotated shapes and text anti-alias a few scattered pixels differently when the machine is
// busy, while any real change (even one character) is a dense patch.
// deep equality that ignores the order of object keys (the stored JSON may list keys in another order)
const same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
};
const firstDiff = (a, b, p = '') => {
  if (same(a, b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return `${p || '(root)'}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`.slice(0, 300);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = firstDiff(a[k], b[k], p + '/' + k); if (d) return d; }
  return null;
};

/** --allow-header: ignore the header strip (a release that changes only the header, e.g. A.16's labelled button). */
const HEADER_PX = process.argv.includes('--allow-header') ? 104 : 0; // device pixels (52 CSS px at 2×)

async function pixelDiff(page, fa, fb, fd) {
  const url = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  const r = await page.evaluate(async ([a, b, skip]) => {
    const load = s => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = s; });
    const [x, y] = await Promise.all([load(a), load(b)]);
    if (x.width !== y.width || x.height !== y.height) return { size: `${x.width}×${x.height} vs ${y.width}×${y.height}` };
    const c = document.createElement('canvas'); c.width = x.width; c.height = x.height; const g = c.getContext('2d');
    g.drawImage(x, 0, 0); const A = g.getImageData(0, 0, c.width, c.height).data; g.drawImage(y, 0, 0); const B = g.getImageData(0, 0, c.width, c.height);
    let n = 0, tiny = 0; const D = B.data, blocks = {}; for (let i = skip * c.width * 4; i < A.length; i += 4) { const d = Math.abs(A[i] - D[i]) + Math.abs(A[i + 1] - D[i + 1]) + Math.abs(A[i + 2] - D[i + 2]); if (d > 24) { n++; D[i] = 255; D[i + 1] = 0; D[i + 2] = 255; const p = i / 4, k = ((p / c.width | 0) >> 4) * 1e5 + ((p % c.width) >> 4); blocks[k] = (blocks[k] || 0) + 1; } else if (d) tiny++; }
    const areas = Object.values(blocks).filter(v => v >= 16).length;
    g.putImageData(B, 0, 0); return { n, areas, tiny, total: A.length / 4, png: areas ? c.toDataURL() : '' };
  }, [url(fa), url(fb), HEADER_PX]);
  if (r.png) fs.writeFileSync(fd, Buffer.from(r.png.split(',')[1], 'base64'));
  return r;
}

(async () => {
  if (process.argv[2] === 'save') {
    fs.mkdirSync(path.join(BASE, 'shots'), { recursive: true });
    fs.copyFileSync(path.join(OUT, 'replay.json'), path.join(BASE, 'replay.json'));
    for (const f of fs.readdirSync(path.join(OUT, 'shots'))) fs.copyFileSync(path.join(OUT, 'shots', f), path.join(BASE, 'shots', f));
    fs.writeFileSync(path.join(BASE, 'sim.txt'), sim());
    if (process.argv.includes('--estimate')) fs.writeFileSync(path.join(BASE, 'estimate.txt'), sim('--estimate'));
    console.log('baseline saved'); return;
  }
  let bad = 0; const say = (ok, m) => { if (!ok) bad++; console.log((ok ? 'SAME  ' : 'DIFF  ') + m); };
  // 1. replay: the same seed and clock must give the same states, write for write
  const ra = JSON.parse(fs.readFileSync(path.join(BASE, 'replay.json'))), rb = JSON.parse(fs.readFileSync(path.join(OUT, 'replay.json')));
  let i = 0; while (i < Math.min(ra.length, rb.length) && same(ra[i], rb[i])) i++;
  say(ra.length === rb.length && i === ra.length, `replay: ${rb.length} states vs ${ra.length} in the baseline` + (i < ra.length ? `; first difference at write ${i}: ${firstDiff(ra[i], rb[i])}` : ''));
  // 2. screenshots
  const br = await chromium.launch({ executablePath: CHROME, headless: true }), pg = await br.newPage(); fs.mkdirSync(path.join(OUT, 'diff'), { recursive: true });
  for (const f of fs.readdirSync(path.join(BASE, 'shots'))) {
    const now = path.join(OUT, 'shots', f); if (!fs.existsSync(now)) { say(false, `screen ${f}: missing`); continue; }
    const r = await pixelDiff(pg, path.join(BASE, 'shots', f), now, path.join(OUT, 'diff', f));
    say(!r.size && !r.areas, `screen ${f}: ` + (r.size ? 'size ' + r.size : r.areas ? `${r.areas} changed area(s), ${r.n} pixels (see tests/out/diff/${f})` : 'identical' + (r.n || r.tiny ? ` (noise: ${r.n} scattered anti-aliasing pixels, ${r.tiny} within gradient dithering)` : '')));
  }
  await br.close();
  // 3. AI simulator with the fixed seeds
  const s = sim(), sb = fs.readFileSync(path.join(BASE, 'sim.txt'), 'utf8'); say(s === sb, 'ai-sim (fixed seeds): ' + (s === sb ? 'identical output' : 'output differs'));
  if (process.argv.includes('--estimate')) { const e = sim('--estimate'); say(e === fs.readFileSync(path.join(BASE, 'estimate.txt'), 'utf8'), 'ai-sim --estimate: rounds-per-limit table'); }
  console.log(bad ? `compare: ${bad} difference(s)` : 'compare: everything identical'); process.exit(bad ? 1 : 0);
})();
