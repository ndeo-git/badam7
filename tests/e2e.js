// Browser tests: stats, feedback, admin, the AI level setting, and that the game still plays with the previous release.
// Run from the repo root:  node tests/e2e.js [scenario ...]
// Needs playwright-core and targaryen (npm i in tests/, or NODE_PATH) and Google Chrome.
// Scenarios: game, feedback, admin, match, seats, mixed. Screenshots go to tests/out/ (git-ignored).
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const { FakeFB, ADMIN } = require('./fakefb');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OLD = execSync('git show 240c4e5:index.html', { cwd: ROOT }).toString(); // Phase A.8, the previous release
const ORIGIN = 'http://game.test', LENS_N = 9;
const VER = (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/VER='([^']+)'/) || [])[1]; // the page version written into stats and feedback
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('  FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
async function until(fn, ms = 20000, name = 'condition') { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(150); } throw new Error('timed out waiting for ' + name); }

let browser;
async function open(fb, name, opt = {}) {
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: !!opt.touch });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  await page.route(ORIGIN + '/**', r => {
    const u = new URL(r.request().url()); let f = u.pathname === '/' ? '/index.html' : u.pathname;
    if (f === '/old.html') return r.fulfill({ contentType: 'text/html', body: OLD });
    const p = path.join(ROOT, f); if (!fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nope' });
    r.fulfill({ contentType: f.endsWith('.html') ? 'text/html' : 'text/plain', body: fs.readFileSync(p) });
  });
  if (opt.pid) await page.addInitScript(p => { try { localStorage.setItem('sl.pid', p) } catch (e) {} }, opt.pid);
  if (opt.ls) await page.addInitScript(o => { try { for (const k in o) localStorage.setItem(k, o[k]) } catch (e) {} }, opt.ls);
  await fb.attach(page, { name, user: opt.user });
  page.ctxClose = () => ctx.close();
  return page;
}
const state = (fb, code) => { const v = fb.get(`t/${code}/state`); try { return JSON.parse(v) } catch (e) { return null } };
const click = (page, sel) => page.locator(sel).first().click();
async function tap(page) { // the player whose turn it is plays a glowing card, or passes
  const t = await page.evaluate(() => {
    const el = document.querySelector('#hand [data-a=play].ok') || (() => { const p = document.querySelector('#passb'); return p && !p.disabled ? p : null })();
    if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 + 3 };
  }).catch(() => null);
  if (t) await page.mouse.click(t.x, t.y).catch(() => {});
}
async function playOut(fb, code, pages, ms = 300000) {
  try { await until(async () => { const s = state(fb, code); if (s && s.phase === 'over') return true; for (const p of pages) await tap(p); return false; }, ms, 'round over'); }
  catch (e) { const s = state(fb, code) || {}; throw new Error(e.message + ' — turn ' + s.turn + ', seats ' + JSON.stringify(s.seats) + ', hands ' + JSON.stringify(s.hands) + ', rows ' + JSON.stringify(s.rows) + ', host ' + JSON.stringify(fb.get('t/' + code + '/host')) + ', errors ' + JSON.stringify(pages.map(p => p.errors))); }
}
async function startTable(fb, url, hostName) {
  const h = await open(fb, 'host:' + hostName);
  await h.goto(ORIGIN + url); await h.fill('#nick', hostName); await click(h, '[data-a=host]');
  await h.waitForURL(/\?t=/); const code = new URL(h.url()).searchParams.get('t');
  await until(() => { const s = state(fb, code); return s && s.seats.length === 1; }, 15000, 'host seated');
  return { h, code };
}
async function join(fb, code, name, file = '/') {
  const p = await open(fb, 'player:' + name); await p.goto(ORIGIN + file + '?t=' + code); await p.fill('#nick', name);
  await until(async () => (await p.locator('[data-a=join]').count()) > 0, 15000, 'join button'); await click(p, '[data-a=join]');
  await until(() => (state(fb, code) || { seats: [] }).seats.some(x => x.name === name), 15000, name + ' seated');
  return p;
}
const statDenied = fb => fb.denied.filter(d => !/^stats\/(players|visits)\//.test(d.path)); // repeat first-visit writes are refused on purpose
const endgame = (s, turn) => ({ ...s, rows: { S: [1, 12], H: [2, 13], C: [1, 12], D: [1, 13] }, hands: [['13S'], ['1H'], ['13C']], first: false, turn, turnAt: 0, decl: {}, anns: [] });

const S = {};
S.game = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  const p = await join(fb, code, 'Kaka');
  await click(h, '[data-a=set][data-f=ai][data-v="2"]'); await until(() => (state(fb, code).set || {}).ai === 'hard', 10000, 'Hard selected');
  await click(h, '[data-a=bot]'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=set][data-f=ai][data-v="0"]');
  await until(() => state(fb, code).seats.length === 3 && state(fb, code).set.think === 1 && state(fb, code).set.ai === 'easy', 10000, 'AI + think + Easy');
  ok(state(fb, code).seats[2].lvl === 'hard', 'the AI keeps the level it was added at', state(fb, code).seats[2]);
  ok(/AI · Hard/.test(await p.textContent('#mid')), 'players see the AI player\'s level', await p.textContent('#mid'));
  ok(await h.getAttribute('[data-a=set][data-f=ai][data-v="0"]', 'aria-pressed') === 'true', 'host sees Easy selected for the next AI');
  await h.screenshot({ path: path.join(OUT, 'lobby-ai-levels.png'), fullPage: true });
  ok(!!fb.get('stats/tables/' + code) && fb.get('stats/tables/' + code).v === VER, 'table created stat', fb.get('stats/tables'));
  await click(h, '[data-a=deal]');
  await until(() => state(fb, code).phase === 'play', 10000, 'dealt');
  const rs = state(fb, code).rs, r1 = () => fb.get('stats/rounds/' + rs.id) || {};
  ok(rs && rs.r === 1, 'state keeps the round stats id', rs);
  ok(r1().dealt && r1().dealt.code === code && r1().dealt.n === 3 && r1().dealt.humans === 2 && r1().dealt.ai === 1 && r1().dealt.round === 1, 'round dealt stat', r1());
  await h.screenshot({ path: path.join(OUT, 'game-playing.png') });
  await playOut(fb, code, [h, p]);
  await until(() => r1().done, 8000, 'done stat');
  const d = r1().done, st = state(fb, code);
  ok(d && d.n === 3 && d.humans === 2 && d.ai === 1 && d.ms > 10000 && d.aiWon === !!st.seats[st.winner].bot, 'round finished stat', d);
  const pl = fb.get('stats/players') || {}, day = new Date().toISOString().slice(0, 10), vis = fb.get('stats/visits/' + day) || {};
  const pids = st.seats.filter(x => !x.bot).map(x => x.k);
  ok(pids.every(k => pl[k] && pl[k].v === VER) && pids.every(k => typeof vis[k] === 'number'), 'players and visits recorded', { pl, vis, pids });
  // abandoned round, then New game: round numbers restart but stats ids don't collide
  await until(async () => (await h.locator('[data-a=deal]').count()) > 0, 20000, 'deal again'); await click(h, '[data-a=deal]');
  await until(() => state(fb, code).phase === 'play' && state(fb, code).round === 2, 10000, 'round 2');
  await click(h, '[data-a=lobby]'); await until(() => state(fb, code).phase === 'lobby', 10000, 'stopped');
  await click(h, '[data-a=reset]'); await until(() => state(fb, code).round === 0, 10000, 'reset');
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play' && state(fb, code).round === 1, 10000, 'new game round 1');
  const R = fb.get('stats/rounds'), ids = Object.keys(R);
  ok(ids.length === 3 && ids.filter(i => R[i].done).length === 1 && Object.values(R).filter(r => r.dealt.round === 1).length === 2, 'abandoned round kept, new game gets a new id', R);
  // the host leaves mid-round: the next host finishes the round and its stats
  const rid = state(fb, code).rs.id, hostSeat = state(fb, code).seats.findIndex(x => x.name === 'Asha');
  await h.ctxClose();
  await sleep(500); const s0 = state(fb, code); fb.put(`t/${code}/state`, JSON.stringify(endgame(s0, (hostSeat + 1) % 3))); // a quick end, prepared while nobody is host
  await until(() => (fb.get(`t/${code}/host`) || {}).k === pids.find(k => k !== s0.seats[hostSeat].k), 40000, 'Kaka takes over as host');
  await playOut(fb, code, [p], 60000);
  await until(() => (fb.get('stats/rounds/' + rid) || {}).done, 8000, 'done by new host');
  ok((fb.get('stats/rounds/' + rid) || {}).done.humans === 2, 'new host records the round (Asha is away, still a person)', fb.get('stats/rounds/' + rid));
  ok(statDenied(fb).length === 0, 'no refused writes', statDenied(fb).map(d => d.path + ' ' + JSON.stringify(d.value)));
  ok(!h.errors.length && !p.errors.length, 'no page errors', [...h.errors, ...p.errors]);
  await p.ctxClose();
};

// ---- Phase A.9: match length, tie-breaks, game over, seat changes ----
// A table prepared in the fake database: Aaji (AI), Asha (host) and Kaka; one card each, Asha to play her last card.
const P = { A: 'paaaa01', K: 'pkkkk02' };
function seedState(o) {
  const m = (w, rp) => ({ w, rp });
  return { phase: 'play', seats: [{ k: 'bot1', name: 'Aaji (AI)', bot: true, lvl: 'normal', sid: 'sid001', m: m(...o.m[0]) }, { k: P.A, name: 'Asha', sid: 'sid002', m: m(...o.m[1]) }, { k: P.K, name: 'Kaka', sid: 'sid003', m: m(...o.m[2]) }],
    hands: o.hands, rows: o.rows || { S: [1, 12], H: [2, 13], C: [1, 12], D: [1, 13] }, turn: 1, turnAt: 0, first: false, last: null, log: '', scores: o.scores, lastPts: [], round: o.round,
    lastBy: {}, hist: [], seq: {}, chat: [], rx: null, host: 'Asha', anns: [], decl: {}, mv: 40, fr: o.fr, upd: Date.now(), set: { hints: true, hintOv: false, think: 1, timer: 30, ai: 'normal', len: o.len } };
}
async function seeded(fb, code, o) {
  fb.put(`t/${code}/state`, JSON.stringify(seedState(o)));
  const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/?t=' + code);
  await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'Asha hosts');
  const k = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await k.locator('.chip').count()) === 3, 15000, 'Kaka sees the table'); await sleep(600);
  return { h, k };
}
const txt = (p, sel) => p.textContent(sel).catch(() => '');
S.match = async () => {
  const fb = new FakeFB({});
  // 1. last of 3 rounds: an AI is champion
  { const code = 'mrounds';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 3 }, round: 2, fr: 2, scores: [15, 30, 20], m: [[1, [0, 15]], [0, [10, 20]], [1, [20, 0]]], hands: [['13S'], ['1H'], ['13C']] });
    ok(/Round 3 of 3/.test(await txt(k, '#pts')), 'progress: Round 3 of 3', await txt(k, '#pts'));
    ok(!(await h.locator('[data-a=set][data-f=len]').count()), 'game length is locked during a match');
    await tap(h);
    await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    const mo = state(fb, code).mo;
    ok(mo.how === 'won' && mo.rows[0].name === 'Aaji (AI)' && mo.rows[0].bot && mo.rows.map(x => x.total).join() === '28,30,33' && mo.fr === 3, 'AI wins the match on the lowest total', mo);
    ok(mo.rows[0].w === 1 && Math.abs(mo.rows[0].avg - 28 / 3) < 1e-9 && mo.rows[0].worst === 15 && mo.rows[1].w === 1, 'rounds won, average, worst round', mo.rows);
    await until(async () => /champion/.test(await txt(k, '#show')), 20000, 'champion show on Kaka’s phone');
    ok(/Aaji \(AI\) is the champion/.test(await txt(k, '#show')) && (await k.locator('#show .pod .p1 .tag').count()) === 1, 'champion show names the AI, with its tag on the podium');
    await k.screenshot({ path: path.join(OUT, 'match-champion.png') });
    await click(k, '#show [data-a=showx]'); await until(async () => !(await k.isVisible('#show')), 5000, 'show closed');
    ok(/Aaji \(AI\) wins the match/.test(await txt(k, '#mid')) && /Waiting for the host/.test(await txt(k, '#mid')) && (await k.locator('#mid table tbody tr').count()) === 3, 'final standings for players', await txt(k, '#mid'));
    await until(async () => (await h.locator('[data-a=again]').count()) > 0, 25000, 'host buttons');
    await h.screenshot({ path: path.join(OUT, 'match-standings.png'), fullPage: true });
    await click(h, '[data-a=again]');
    await until(() => { const s = state(fb, code); return s.phase === 'play' && s.round === 1 && !s.mo; }, 10000, 'play again deals');
    const s1 = state(fb, code);
    ok(s1.scores.join() === '0,0,0' && s1.fr === 0 && s1.set.len.v === 3 && s1.seats.every(x => x.m.rp.length === 0), 'play again: same players and settings, scores at 0', s1);
    ok(!h.errors.length && !k.errors.length, 'no page errors (rounds)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
  // 2. points limit, tie on points and rounds won: fewer points in the last round wins
  { const code = 'mlimit';
    const { h, k } = await seeded(fb, code, { len: { t: 'pts', v: 100 }, round: 4, fr: 4, scores: [50, 63, 90], m: [[1, [0, 20, 10, 20]], [0, [20, 13, 15, 15]], [1, [30, 0, 30, 30]]], hands: [['13S'], ['1H'], ['13C']] });
    ok(/Limit 100 · highest: Kaka 90/.test(await txt(k, '#pts')), 'progress: points limit and highest', await txt(k, '#pts'));
    await tap(h); await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    const mo = state(fb, code).mo;
    ok(mo.how === 'won' && mo.rows[0].name === 'Asha' && mo.tb === 'last' && mo.rows[1].name === 'Aaji (AI)' && mo.rows[2].total === 103, 'limit reached; tie broken by the last round', mo);
    // Play again when someone is away: back to the lobby
    await k.ctxClose(); await sleep(800);
    await until(async () => (await h.locator('[data-a=again]').count()) > 0, 25000, 'host buttons');
    await click(h, '[data-a=again]'); await until(() => { const s = state(fb, code); return !s.mo && s.round === 0; }, 10000, 'reset');
    ok(state(fb, code).phase === 'lobby' && /Not everyone/.test(state(fb, code).log), 'play again with someone away goes to the lobby', state(fb, code).log);
    ok((await h.locator('[data-a=set][data-f=len]').count()) === LENS_N, 'game length unlocked in the lobby');
    ok(!h.errors.length, 'no page errors (limit)', h.errors); await h.ctxClose(); }
  // 3. tie on everything: sudden death decides first place, totals don't change
  { const code = 'msudden';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 3 }, round: 2, fr: 2, scores: [19, 40, 19], m: [[1, [0, 19]], [0, [20, 20]], [1, [19, 0]]], hands: [['1C'], ['1H'], ['1S']], rows: { S: [2, 12], H: [2, 13], C: [2, 12], D: [1, 13] } });
    await tap(h); await until(() => (state(fb, code) || {}).sd, 10000, 'sudden death set');
    const s = state(fb, code);
    ok(!s.mo && s.sd.join() === 'sid001,sid003' && s.scores.join() === '20,40,20', 'tie on points, wins and last round: sudden death', s);
    await until(async () => /Deal sudden-death round/.test(await txt(h, '#mid')), 20000, 'sudden-death deal button');
    ok(/Sudden death: Aaji \(AI\) vs Kaka/.test(await txt(k, '#mid')), 'players see who is in the sudden death', await txt(k, '#mid'));
    await click(h, '#mid [data-a=deal]'); await until(() => state(fb, code).phase === 'play', 10000, 'sudden death dealt');
    ok(/Sudden death/.test(await txt(k, '#pts')), 'progress shows sudden death', await txt(k, '#pts'));
    await playOut(fb, code, [h, k]); await sleep(300);
    const e = state(fb, code);
    ok(e.scores.join() === '20,40,20' && e.fr === 3, 'sudden death leaves the totals alone', e.scores);
    ok(e.mo ? e.mo.tb === 'sd' && ['Aaji (AI)', 'Kaka'].includes(e.mo.rows[0].name) : e.sd && e.sd.length === 2, 'sudden death decides first place (or goes again)', e.mo || e.sd);
    ok(!h.errors.length && !k.errors.length, 'no page errors (sudden death)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
  // 4. open-ended: End game crowns the leader
  { const code = 'mopen';
    const { h, k } = await seeded(fb, code, { len: { t: 'open', v: 0 }, round: 3, fr: 2, scores: [30, 12, 25], m: [[0, [15, 15]], [1, [0, 12]], [1, [25, 0]]], hands: [['13S', '12S'], ['1H', '2D'], ['13C', '12C']] });
    ok((await h.locator('[data-a=endm]').count()) && /End game/.test(await txt(h, '[data-a=endm]')), 'End game button in an open-ended game');
    await click(h, '[data-a=endm]'); await click(h, '[data-a=endm]');
    await until(() => (state(fb, code) || {}).mo, 10000, 'game ended');
    const s = state(fb, code);
    ok(s.mo.how === 'won' && s.mo.rows[0].name === 'Asha' && s.mo.fr === 2 && s.phase === 'lobby', 'End game: leader is champion, unfinished round dropped', s.mo);
    await until(async () => /You are the champion|Asha is the champion/.test(await txt(k, '#show')), 15000, 'champion show after End game');
    ok(!h.errors.length && !k.errors.length, 'no page errors (open)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
};

S.seats = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  const k = await open(fb, 'player:Kaka', { pid: P.K }); await k.goto(ORIGIN + '/?t=' + code); await k.fill('#nick', 'Kaka');
  await until(async () => (await k.locator('[data-a=join]').count()) > 0, 15000, 'join button'); await click(k, '[data-a=join]');
  await until(() => state(fb, code).seats.length === 2, 10000, 'Kaka seated');
  await click(h, '[data-a=bot]'); await click(h, '[data-a=set][data-f=len][data-v="2"]'); await click(h, '[data-a=set][data-f=think][data-v="1"]');
  await until(() => state(fb, code).seats.length === 3 && state(fb, code).set.len.v === 5, 10000, '5 rounds');
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play', 10000, 'dealt');
  // Kaka leaves: the AI plays on with the seat's points; the host is told
  const ks = state(fb, code).seats.find(x => x.k === P.K).sid;
  await click(k, '[data-a=leave]'); await click(k, '[data-a=leave]'); await k.ctxClose();
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === ks); return x.bot && x.was && x.was.k === P.K; }, 10000, 'AI takes Kaka’s seat');
  await until(async () => /Kaka<\/b> left/.test(await h.innerHTML('#ask')), 10000, 'host is asked');
  await h.screenshot({ path: path.join(OUT, 'seats-left.png') });
  await click(h, '#ask [data-c=ok]'); await until(() => !(state(fb, code).asks || []).length, 5000, 'left notice dismissed');
  // Kaka comes back: seat and points back, mid-round
  const k2 = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k2.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await k2.locator('[data-a=join]').count()) > 0, 15000, 'ask button'); await click(k2, '[data-a=join]');
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === ks); return !x.bot && x.k === P.K && x.name === 'Kaka'; }, 10000, 'Kaka gets the seat back');
  // Ravi asks mid-round and takes over the AI seat
  const ai = state(fb, code).seats.find(x => x.bot).sid;
  const rv = await open(fb, 'player:Ravi'); await rv.goto(ORIGIN + '/?t=' + code); await rv.fill('#nick', 'Ravi');
  await until(async () => /Ask to take a seat/.test(await txt(rv, '#hand')), 15000, 'Ask to take a seat'); await click(rv, '#hand [data-a=join]');
  await until(async () => /Ravi<\/b> wants to join/.test(await h.innerHTML('#ask')), 10000, 'host prompt for Ravi');
  ok(/Waiting for the host/.test(await txt(rv, '#hand')), 'Ravi sees he is waiting');
  await h.screenshot({ path: path.join(OUT, 'seats-join.png') });
  await click(h, `#ask [data-c="seat:${ai}"]`);
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === ai); return !x.bot && x.name === 'Ravi'; }, 10000, 'Ravi takes the AI seat');
  ok((state(fb, code).hands[state(fb, code).seats.findIndex(x => x.sid === ai)] || []).length > 0, 'Ravi gets that hand mid-round');
  // Mira gets a new seat at the highest total, from the next deal
  const mi = await open(fb, 'player:Mira'); await mi.goto(ORIGIN + '/?t=' + code); await mi.fill('#nick', 'Mira');
  await until(async () => /Ask to take a seat/.test(await txt(mi, '#hand')), 15000, 'Mira ask'); await click(mi, '#hand [data-a=join]');
  await until(async () => /Mira<\/b> wants/.test(await h.innerHTML('#ask')), 10000, 'host prompt for Mira'); await click(h, '#ask [data-c=new]');
  await until(() => (state(fb, code).wait || []).some(w => w.name === 'Mira'), 10000, 'Mira waits');
  await until(async () => /seated when the next round/.test(await txt(mi, '#hand')), 10000, 'Mira told');
  await playOut(fb, code, [h, k2, rv]);
  const after = state(fb, code), hi = Math.max(...after.scores);
  await click(h, '#mid [data-a=deal]'); await until(() => state(fb, code).round === 2, 10000, 'round 2');
  const s2 = state(fb, code), mIx = s2.seats.findIndex(x => x.name === 'Mira');
  ok(mIx === 3 && s2.scores[mIx] === hi && s2.hands[mIx].length === 13, 'Mira seated at the next deal with the highest total', { scores: s2.scores, hi });
  // Tai asks; the host ends the match: standings marked ended early, then everyone at 0
  const ta = await open(fb, 'player:Tai'); await ta.goto(ORIGIN + '/?t=' + code); await ta.fill('#nick', 'Tai');
  await until(async () => /Ask to take a seat/.test(await txt(ta, '#hand')), 15000, 'Tai ask'); await click(ta, '#hand [data-a=join]');
  await until(async () => /Tai<\/b> wants/.test(await h.innerHTML('#ask')), 10000, 'host prompt for Tai');
  await click(h, '#ask [data-c=end]'); await click(h, '#ask [data-c=end]');
  await until(() => (state(fb, code) || {}).mo, 10000, 'match ended');
  const e = state(fb, code);
  ok(e.mo.how === 'early' && e.mo.rows.length === 4 && !e.mo.rows.some(x => x.name === 'Tai') && e.seats.some(x => x.name === 'Tai') && e.phase === 'lobby', 'ended early; Tai seated for the new game', e.mo);
  await sleep(1500);
  ok(/Match ended early/.test(await txt(k2, '#mid')) && !(await k2.isVisible('#show')), 'players see "Match ended early", no champion show');
  await click(h, '[data-a=tolobby]'); await until(() => !state(fb, code).mo, 10000, 'back to lobby');
  const l = state(fb, code);
  ok(l.round === 0 && l.scores.every(x => x === 0) && l.seats.length === 5, 'back to lobby: everyone at 0', l.scores);
  const pg = [h, k2, rv, mi, ta]; ok(pg.every(p => !p.errors.length), 'no page errors (seats)', pg.map(p => p.errors));
  for (const p of pg) await p.ctxClose();
};

S.feedback = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  await click(h, '#fbb'); ok(await h.isVisible('#fbpanel'), 'panel opens');
  await h.screenshot({ path: path.join(OUT, 'feedback-panel.png') });
  await click(h, '#fbsend'); ok(/star/.test(await h.textContent('#toast')), 'asks for a rating first');
  ok(!fb.get('feedback'), 'nothing sent without a rating');
  await click(h, '#fbs [data-v="4"]');
  ok((await h.$$eval('#fbs button.on', b => b.length)) === 4, 'four stars lit');
  await h.fill('#fbm', 'Lovely <b>game</b> — more AI names please'); await h.fill('#fbn', 'Kaka');
  await click(h, '#fbsend');
  await until(() => fb.get('feedback'), 5000, 'feedback saved');
  const f = Object.values(fb.get('feedback'))[0];
  ok(f.r === 4 && f.msg.startsWith('Lovely <b>') && f.name === 'Kaka' && f.code === code && f.v === VER && typeof f.at === 'number' && /^Mac · Chrome · \d+×\d+$/.test(f.dev), 'feedback fields', f);
  await until(async () => !(await h.isVisible('#fbpanel')), 3000, 'panel closes'); ok(/Thank you/.test(await h.textContent('#toast')), 'thank-you toast');
  // players cannot read or change feedback, or read stats
  const fid = Object.keys(fb.get('feedback'))[0];
  const tries = await h.evaluate(async fid => { const r = []; const db = firebase.database();
    for (const f of [() => db.ref('feedback').once('value'), () => db.ref('stats').once('value'), () => db.ref('t').once('value'), () => db.ref('feedback/' + fid).set(null), () => db.ref('feedback/' + fid + '/r').set(1), () => db.ref('feedback').push({ r: 9, msg: 'x', at: firebase.database.ServerValue.TIMESTAMP, v: 'A.6' })])
      r.push(await f().then(() => 'allowed', e => 'denied')); return r; }, fid);
  ok(tries.join() === 'denied,denied,denied,denied,denied,denied', 'players are refused', tries);
  // outside tap closes; landing page has no table code
  await click(h, '#fbb'); await h.mouse.click(200, 600); ok(!(await h.isVisible('#fbpanel')), 'outside tap closes');
  const l = await open(fb, 'landing'); await l.goto(ORIGIN + '/'); await click(l, '#fbb'); await click(l, '#fbs [data-v="5"]'); await click(l, '#fbsend');
  await until(() => Object.keys(fb.get('feedback') || {}).length === 2, 5000, 'second feedback');
  ok(Object.values(fb.get('feedback')).some(x => x.code === '' && x.r === 5 && x.msg === ''), 'landing feedback without table code or message');
  await l.screenshot({ path: path.join(OUT, 'landing-header.png'), clip: { x: 0, y: 0, width: 390, height: 120 } });
  ok(!h.errors.length && !l.errors.length, 'no page errors', [...h.errors, ...l.errors]);
  await h.ctxClose(); await l.ctxClose();
};

S.admin = async () => {
  const T = Date.now(), D = 864e5, st = (o) => JSON.stringify({ phase: 'lobby', seats: [], round: 0, ...o });
  const fb = new FakeFB({
    t: {
      old1: { state: st({ upd: T - 40 * D, round: 5, seats: [{ k: 'paaa1', name: 'Aaji' }, { k: 'pbbb2', name: 'Mama' }, { k: 'bot1', name: 'Kaka (AI)', bot: true }], chat: [{ w: 'Aaji', t: 'hi', at: T - 41 * D }] }) },
      old2: { host: { k: 'pzz', at: T - 50 * D } },
      recent: { state: st({ upd: T - 2 * D, round: 2, seats: [{ k: 'paaa1', name: 'Aaji' }, { k: 'pccc3', name: 'Tai' }, { k: 'bot2', name: 'Dada (AI)', bot: true }] }) },
      live: { state: st({ upd: T - 60000, phase: 'play', round: 1, seats: [{ k: 'pddd4', name: 'Atya' }, { k: 'pccc3', name: 'Tai' }, { k: 'bot3', name: 'X (AI)', bot: true }] }), online: { pddd4: { nick: 'Atya', v: 2, at: T } }, host: { k: 'pddd4', at: T - 3000 } },
    },
    stats: {
      tables: { live: { at: T - 3600e3, v: 'A.6' } },
      rounds: { '-Nabcdefghijklmnopqr': { dealt: { at: T - 3000e3, code: 'live', round: 1, n: 3, humans: 2, ai: 1, v: 'A.6' }, done: { at: T - 2400e3, ms: 600000, n: 3, humans: 2, ai: 1, aiWon: false, v: 'A.6' } },
                '-Nabcdefghijklmnopqs': { dealt: { at: T - 20 * 3600e3, code: 'live', round: 2, n: 3, humans: 2, ai: 1, v: 'A.6' } } },
      players: { pddd4: { at: T - 3600e3, v: 'A.6' }, pccc3: { at: T - 3600e3, v: 'A.6' } },
      visits: { [new Date(T).toISOString().slice(0, 10)]: { pddd4: T - 3600e3, pccc3: T - 3600e3 } },
    },
    feedback: { '-Nfeedback0000000001': { r: 5, msg: 'Wonderful!\n<script>alert(1)</script>', name: 'Aaji', code: 'old1', dev: 'iPhone · Safari · 390×844', v: 'A.6', at: T - 5000 },
                '-Nfeedback0000000002': { r: 2, msg: 'Cards too small', code: '', dev: 'Android · Chrome · 412×915', v: 'A.6', at: T - 9000 } },
  });
  // someone else's Google account
  const o = await open(fb, 'other', { user: { email: 'someone@example.com' } });
  await o.goto(ORIGIN + '/admin.html'); await click(o, '[data-a=in]');
  await until(async () => /Not allowed/.test(await o.textContent('#main')), 8000, 'not allowed');
  ok(true, 'other account refused'); await o.ctxClose();
  // the owner
  const a = await open(fb, 'admin', { user: { email: ADMIN }, pid: 'paaa1', viewport: { width: 1200, height: 900 } });
  a.on('dialog', d => d.accept());
  await a.goto(ORIGIN + '/admin.html'); ok(/Sign in with Google/.test(await a.textContent('#main')), 'sign-in screen');
  await click(a, '[data-a=in]'); await a.waitForSelector('.tiles');
  const tiles = await a.$$eval('.tile', t => t.map(x => x.textContent));
  ok(tiles.some(x => /^1tables/.test(x)) && tiles.some(x => /^2rounds dealt/.test(x)) && tiles.some(x => /^1rounds finished/.test(x)) && tiles.some(x => /won by AI: 0 of 1 finished round recorded since/.test(x)) && tiles.some(x => /^1tables active now/.test(x)) && tiles.some(x => /^2new feedback/.test(x)), 'tiles before backfill', tiles);
  ok(await a.$$eval('.fb p', p => p.some(x => x.textContent.includes('<script>'))), 'feedback text escaped');
  ok((await a.textContent('#main')).includes('2 tables to add'), 'backfill count', (await a.textContent('#main')).match(/Backfill.{0,120}/));
  await click(a, '[data-a=bf]');
  await until(() => fb.get('stats/bf/tables/old1'), 5000, 'backfilled');
  const b1 = fb.get('stats/bf/tables/old1'), bl = fb.get('stats/bf/tables/live');
  ok(b1.at === T - 41 * D && b1.last === T - 40 * D && b1.rounds === 5 && b1.humans === 2 && b1.ai === 1 && Object.values(b1.pids).join() === 'paaa1,pbbb2', 'backfill entry', b1);
  ok(!bl, 'tables already recorded are not backfilled', bl);
  ok(!!fb.get('stats/bf/tables/recent') && !fb.get('stats/bf/tables/old2'), 'backfill: recent yes, stateless no');
  await a.waitForSelector('.tiles');
  const t2 = await a.$$eval('.tile', t => t.map(x => x.textContent));
  ok(t2.some(x => /^3tables/.test(x)) && t2.some(x => /^9rounds dealt \(7 backfilled\)/.test(x)), 'tiles after backfill', t2);
  // players: paaa1 is this device -> exclude it
  await click(a, '[data-a=me]'); await until(() => fb.get('admin/me/paaa1') === true, 5000, 'device excluded');
  await a.waitForSelector('.tiles'); const t3 = await a.$$eval('.tile', t => t.map(x => x.textContent));
  ok(t3.some(x => /^3players/.test(x)), 'players after excluding this device: pbbb2, pccc3, pddd4', t3);
  await a.screenshot({ path: path.join(OUT, 'admin-wide.png'), fullPage: true });
  // feedback: mark read, delete
  await click(a, '[data-a=read]'); await until(() => Object.keys(fb.get('admin/read') || {}).length === 1, 5000, 'marked read');
  await click(a, '.fb [data-a=del]'); await until(() => Object.keys(fb.get('feedback') || {}).length === 1, 5000, 'deleted');
  // cleanup: old1 and old2 go, recent and live stay
  await a.waitForSelector('[data-a=clean]:not([disabled])'); await click(a, '[data-a=clean]');
  await until(() => !fb.get('t/old1') && !fb.get('t/old2'), 5000, 'cleaned');
  ok(!!fb.get('t/recent') && !!fb.get('t/live'), 'active and recent tables kept');
  ok(fb.denied.length === 0, 'admin writes allowed', fb.denied.map(d => d.path));
  await a.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  await a.screenshot({ path: path.join(OUT, 'admin-phone.png'), fullPage: true });
  ok(!a.errors.length, 'no admin page errors', a.errors);
  await click(a, '[data-a=out]'); await until(async () => /Sign in with Google/.test(await a.textContent('#main')), 5000, 'signed out'); ok(true, 'sign out');
  await a.ctxClose();
};

S.mixed = async () => { // a host on the old page with a new player, then a new host with an old player
  const fb = new FakeFB({});
  { const { h, code } = await startTable(fb, '/old.html', 'Old host'); const p = await join(fb, code, 'New player');
    await click(h, '[data-a=bot]'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await sleep(500); await click(h, '[data-a=deal]');
    await playOut(fb, code, [h, p]);
    { const R = Object.values(fb.get('stats/rounds') || {}); ok(R.length === 1 && R[0].done && R[0].dealt.v === 'A.8', 'old host (A.8) still records its round', R); }
    ok(!h.errors.length && !p.errors.length, 'old host + new player: no errors', [...h.errors, ...p.errors]); await h.ctxClose(); await p.ctxClose(); }
  { const { h, code } = await startTable(fb, '/', 'New host'); const p = await join(fb, code, 'Old player', '/old.html');
    await click(h, '[data-a=bot]'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await sleep(500); await click(h, '[data-a=deal]');
    await until(() => state(fb, code).phase === 'play', 8000, 'dealt');
    await playOut(fb, code, [h, p]);
    const R = Object.values(fb.get('stats/rounds') || {});
    ok(R.length === 2 && R.every(r => r.done && r.dealt.humans === 2) && R.some(r => r.dealt.v === VER), 'new host + old player: round recorded', R);
    ok(!h.errors.length && !p.errors.length, 'new host + old player: no errors', [...h.errors, ...p.errors]); await h.ctxClose(); await p.ctxClose(); }
  ok(statDenied(fb).length === 0, 'mixed: no refused writes', statDenied(fb).map(d => d.path));
};

(async () => {
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(S);
  await Promise.all(names.map(async n => { const t = Date.now(); try { await S[n](); console.log(`${n}: finished in ${Math.round((Date.now() - t) / 1000)} s`); } catch (e) { fail++; console.log(`${n}: ERROR`, e.message); } }));
  await browser.close();
  console.log(`e2e: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
