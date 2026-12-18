// Browser tests: stats, feedback, admin, the AI level setting, and that the game still plays with the previous release.
// Run from the repo root:  node tests/e2e.js [scenario ...]
// Needs playwright-core and targaryen (npm i in tests/, or NODE_PATH) and Google Chrome.
// Scenarios: game, feedback, admin, match, seats, aiseats, takeover, settings, mixed, replay, shots, xss, newergame, fbplaces, cleanup2, seatmemory, firstscreen, watchers, alerts, adminstats, expertcpu, access, chat. Screenshots go to tests/out/ (git-ignored).
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const { FakeFB, ADMIN } = require('./fakefb');
const ROOT = path.join(__dirname, '..'), OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OLD = execSync('git show 5d6b920:index.html', { cwd: ROOT }).toString(); // the previous release (A.25); after each release, point both commits here at it
const ORIGIN = 'http://game.test', LENS_N = 3, OLD_VER = (OLD.match(/VER='([^']+)'/) || [])[1];
let NEWER = ''; // when set, the version check sees this newer release
const VER = (fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/VER='([^']+)'/) || [])[1]; // the page version written into stats and feedback
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('  FAIL', name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
async function until(fn, ms = 20000, name = 'condition') { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(150); } throw new Error('timed out waiting for ' + name); }

let browser;
async function open(fb, name, opt = {}) {
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: !!opt.touch, reducedMotion: opt.rm ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (process.env.DEBUG && (m.type() === 'error' || m.type() === 'warning')) console.log('  [' + name + '] ' + m.text().slice(0, 300)); }); // DEBUG=1 shows the page's console errors
  await page.route(ORIGIN + '/**', r => {
    const u = new URL(r.request().url()); let f = u.pathname === '/' ? '/index.html' : u.pathname;
    if (f === '/old.html') return r.fulfill({ contentType: 'text/html', body: OLD });
    // the old page loads its own modules and styles, stamped with its version: serve those from git. Right after a
    // release both pages have the same version, so the working copy is served: otherwise every page would run the
    // released code and changes made since would go untested
    if ((f.startsWith('/js/') || f === '/styles.css') && u.searchParams.get('v') === OLD_VER && OLD_VER !== VER) return r.fulfill({ contentType: f.endsWith('.css') ? 'text/css' : 'text/javascript', body: execSync(`git show 5d6b920:${f.slice(1)}`, { cwd: ROOT }) });
    if (NEWER && u.searchParams.has('vc')) return r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/VER='[^']+'/, `VER='${NEWER}'`) });
    const p = path.join(ROOT, f); if (!fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nope' });
    const CT = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' };
    r.fulfill({ contentType: CT[f.split('.').pop()] || 'text/plain', body: fs.readFileSync(p) });
  });
  if (opt.seed != null) await page.addInitScript(seed => { let a = seed >>> 0; Math.random = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, opt.seed); // same random numbers every run
  if (opt.clock != null) { await page.clock.install({ time: opt.clock }); await page.clock.pauseAt(opt.clock + 1000); } // time only moves when the test says so
  if (opt.init) await page.addInitScript(opt.init); // a script to run before the page's own (e.g. counting alerts)
  if (opt.pid) await page.addInitScript(p => { try { localStorage.setItem('sl.pid', p) } catch (e) {} }, opt.pid);
  if (opt.ls) await page.addInitScript(o => { try { for (const k in o) localStorage.setItem(k, o[k]) } catch (e) {} }, opt.ls);
  await fb.attach(page, { name, user: opt.user });
  page.ctxClose = () => ctx.close(); page.fb = fb;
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
async function startTable(fb, url, hostName, keepSetup) {
  const h = await open(fb, 'host:' + hostName);
  await h.goto(ORIGIN + url); await h.fill('#nick', hostName); await click(h, '[data-a=host]');
  await h.waitForURL(/\?t=/); const code = new URL(h.url()).searchParams.get('t');
  await until(() => { const s = state(fb, code); return s && s.seats.length === 1; }, 15000, 'host seated');
  if (!keepSetup) { // pages since A.10 open on the setup screen
    await until(async () => (await h.locator('[data-a=setupok]').count()) > 0, 10000, 'setup screen');
    // open-ended, as these flows were written for (new tables default to a 50-point limit since A.22, which can end a match after one round); `settings` checks the default
    if (await h.locator('#mid [data-a=lent][data-t=open]').count()) { await click(h, '#mid [data-a=lent][data-t=open]'); await until(() => state(fb, code).set.len.t === 'open', 5000, 'open-ended'); }
    await click(h, '[data-a=setupok]'); }
  return { h, code };
}
async function join(fb, code, name, file = '/') {
  const p = await open(fb, 'player:' + name); await p.goto(ORIGIN + file + '?t=' + code); await p.fill('#nick', name);
  await until(async () => (await p.locator('[data-a=join]').count()) > 0, 15000, 'join button'); await click(p, '[data-a=join]');
  await until(() => (state(fb, code) || { seats: [] }).seats.some(x => x.name === name), 15000, name + ' seated');
  return p;
}
const addAI = async (h, l) => { if (l) await click(h, `[data-a=ailvl][data-l=${l}]`); await click(h, '[data-a=bot]'); }; // pick the level (radio), then Add AI player
const statDenied = fb => fb.denied.filter(d => !/^stats\/(players|visits|seen|conc)\//.test(d.path)); // repeat first-visit, seen-at-table and same-slot writes are refused on purpose
const endgame = (s, turn) => ({ ...s, rows: { S: [1, 12], H: [2, 13], C: [1, 12], D: [1, 13] }, hands: [['13S'], ['1H'], ['13C']], first: false, turn, turnAt: 0, decl: {}, anns: [] });

const S = {};
S.game = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  const p = await join(fb, code, 'Kaka');
  ok((await h.locator('#mid [data-a=ailvl][role=radio]').count()) === 3 && (await h.locator('#mid [data-a=ailvl][data-l=hard]').count()) === 0 && await h.getAttribute('[data-a=ailvl][data-l=normal]', 'aria-checked') === 'true', 'Easy / Normal / Hard radios next to Add AI player (Hard is the expert level), Normal first time');
  // Hard (A.20, the expert level): the hint shows while it's picked; the three levels fit at 390 px with 44 px taps
  ok(!(await h.locator('#mid .seghint').count()), 'no Hard hint while another level is picked');
  await click(h, '[data-a=ailvl][data-l=expert]'); await until(() => state(fb, code).set.ai === 'hard' && state(fb, code).set.aix === 'expert', 5000, 'Hard picked: stored as hard + aix, which older pages read as Hard');
  await until(async () => (await txt(h, '#mid .seghint')) === 'Hard: thinks ahead with simulations', 5000, 'Hard hint');
  ok(!/Expert/.test(await txt(h, 'body')), 'the word Expert shows nowhere');
  const lvlBoxes = await h.$$eval('#mid [data-a=ailvl]', els => els.map(e => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, fits: e.scrollWidth <= e.clientWidth, right: e.getBoundingClientRect().right })));
  ok(lvlBoxes.every(b => b.h >= 44 && b.w >= 44 && b.fits && b.right <= 390), 'the three levels fit at 390 px with 44 px taps', lvlBoxes);
  await h.screenshot({ path: path.join(OUT, 'lobby-hard.png'), fullPage: true });
  await addAI(h, 'expert'); await click(h, '#gear'); ok(!(await h.locator('#setpanel [data-f=ai]').count()), 'no AI level in the table settings'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=gearx]');
  await until(() => state(fb, code).seats.length === 3 && state(fb, code).set.think === 1, 10000, 'AI + think');
  ok(state(fb, code).seats[2].lvl === 'hard' && state(fb, code).set.ai === 'hard', 'the AI gets the level picked; it is remembered for next time', [state(fb, code).seats[2], state(fb, code).set]);
  await until(async () => /AI · Hard/.test(await p.textContent('#mid')) && /AI: Hard/.test(await txt(p, '#mid .sum')), 5000, 'players see the level');
  ok(!(await p.locator('[data-a=lvl]').count()) && !(await p.locator('[data-a=ailvl]').count()), 'only the host can change a level');
  ok(!(await h.locator('#mid [data-a=lvl]').count()) && /AI · Hard/.test(await txt(h, '#mid .seats')), 'AI rows show the level as a tag, no buttons'); await h.screenshot({ path: path.join(OUT, 'lobby-ai-levels.png'), fullPage: true });
  await click(h, '#mid [data-a=rm][data-i="2"]'); await until(() => state(fb, code).seats.length === 2, 5000, 'before round 1, Remove is immediate');
  await addAI(h, 'easy'); await until(() => state(fb, code).seats.length === 3 && state(fb, code).seats[2].lvl === 'easy', 5000, 're-added at Easy');
  await until(async () => /AI: Easy/.test(await txt(p, '#mid .sum')), 5000, 'summary follows');
  ok(!!fb.get('stats/tables/' + code) && fb.get('stats/tables/' + code).v === VER, 'table created stat', fb.get('stats/tables'));
  const creator = state(fb, code).owner;
  ok(/^p[a-z0-9]+$/.test(creator) && fb.get('stats/tables/' + code).h === creator, 'A.23: the table stat names its creator', [creator, fb.get('stats/tables/' + code)]);
  await until(() => Object.keys(fb.get('stats/seen/' + code) || {}).length === 2, 5000, 'seen by both phones');
  ok(Object.values(fb.get('stats/seen/' + code)).every(t => typeof t === 'number') && creator in fb.get('stats/seen/' + code), 'A.23: each phone is seen at the table once, with the server time', fb.get('stats/seen/' + code));
  { const samples = Object.values(fb.get('stats/conc') || {}).map(slot => slot[code]).filter(Boolean);
    ok(samples.length >= 1 && samples.every(x => x.n >= 1 && x.n <= 2 && typeof x.at === 'number') && samples.some(x => x.n === 2), 'A.23: the host samples the phones at the table once per 5-minute slot', fb.get('stats/conc')); }
  ok(fb.get(`t/${code}/game`) === 'badam7', 'the table stores its game id (multi-game interface)', fb.get(`t/${code}/game`));
  await click(h, '[data-a=deal]');
  await until(() => state(fb, code).phase === 'play', 10000, 'dealt');
  const rs = state(fb, code).rs, r1 = () => fb.get('stats/rounds/' + rs.id) || {};
  ok(rs && rs.r === 1, 'state keeps the round stats id', rs);
  ok(!(await h.locator('[data-a=lvl]').count()), 'no level changes during play');
  ok(r1().dealt && r1().dealt.code === code && r1().dealt.n === 3 && r1().dealt.humans === 2 && r1().dealt.ai === 1 && r1().dealt.round === 1, 'round dealt stat', r1());
  await h.screenshot({ path: path.join(OUT, 'game-playing.png') });
  await playOut(fb, code, [h, p]);
  await until(() => r1().done, 8000, 'done stat');
  const d = r1().done, st = state(fb, code);
  ok(d && d.n === 3 && d.humans === 2 && d.ai === 1 && d.ms > 10000 && d.aiWon === !!st.seats[st.winner].bot, 'round finished stat', d);
  // one other phone (Kaka) listens, so the download estimate is about the KB written; chat is part of it
  ok(d.w > 10 && d.kb > 10 && d.dl > 0.5 * d.kb && d.dl <= d.kb + 0.2 && d.chat >= 0 && d.chat <= d.dl, 'A.23: the round stat has its bandwidth (writes, KB written, KB downloaded, chat share)', d);
  { const M = Object.values(fb.get('stats/matches') || {}).filter(m => m.start && m.start.code === code);
    ok(M.length === 1 && M[0].start.len === 'open' && M[0].start.lv === 0 && M[0].start.n === 3 && M[0].start.humans === 2 && M[0].start.ai === 1 && M[0].start.v === VER && !M[0].end, 'A.23: the match start is recorded at its first deal (open-ended, still running)', M);
    ok(typeof st.msid === 'string' && st.msid.length === 20, 'A.23: the state keeps the match stats id', st.msid); }
  const pl = fb.get('stats/players') || {}, day = new Date().toISOString().slice(0, 10), vis = fb.get('stats/visits/' + day) || {};
  const pids = st.seats.filter(x => !x.bot).map(x => x.k);
  ok(pids.every(k => pl[k] && pl[k].v === VER) && pids.every(k => typeof vis[k] === 'number'), 'players and visits recorded', { pl, vis, pids });
  // abandoned round, then New game: round numbers restart but stats ids don't collide
  { const L = Object.values(fb.get(`t/${code}/log`) || {}); const r = L.find(x => x.e === 'round');
    ok(L[0] && L[0].e === 'host' && L[0].why === 'new' && L[0].name === 'Asha' && L.some(x => x.e === 'deal' && x.r === 1 && Object.values(x.s).length === 3 && x.ai === 1), 'log: host started the table, round dealt', L);
    ok(r && r.r === 1 && r.w === st.seats[st.winner].name && Object.values(r.p).length === 3 && Object.values(r.t).join() === st.scores.join() && r.ms > 10000 && typeof r.at === 'number', 'log: round with winner, points, totals, time', r); }
  await until(async () => (await h.locator('[data-a=deal]').count()) > 0, 20000, 'deal again');
  ok(!state(fb, code).bust && !(await h.locator('.bustl').count()), 'no limit tease in an open-ended game');
  ok(!(await h.locator('[data-a=lvl]').count()), 'no level buttons on the end-of-round screen');
  await click(h, '[data-a=deal]');
  await until(() => state(fb, code).phase === 'play' && state(fb, code).round === 2, 10000, 'round 2');
  await click(h, '[data-a=lobby]'); await until(() => state(fb, code).phase === 'lobby', 10000, 'stopped');
  await click(h, '[data-a=reset]'); await until(() => state(fb, code).round === 0, 10000, 'reset');
  ok(Object.values(fb.get(`t/${code}/log`) || {}).some(x => x.e === 'reset'), 'log: new game');
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play' && state(fb, code).round === 1, 10000, 'new game round 1');
  const R = fb.get('stats/rounds'), ids = Object.keys(R);
  ok(ids.length === 3 && ids.filter(i => R[i].done).length === 1 && Object.values(R).filter(r => r.dealt.round === 1).length === 2, 'abandoned round kept, new game gets a new id', R);
  { const M = Object.values(fb.get('stats/matches') || {}).filter(m => m.start && m.start.code === code);
    ok(M.length === 2 && M.every(m => !m.end), 'A.23: New game starts a second match record; the reset one stays without an end (not finished)', M); }
  // the host leaves mid-round: the next host finishes the round and its stats
  const rid = state(fb, code).rs.id, hostSeat = state(fb, code).seats.findIndex(x => x.name === 'Asha');
  await h.ctxClose();
  await sleep(500); const s0 = state(fb, code); fb.put(`t/${code}/state`, JSON.stringify(endgame(s0, (hostSeat + 1) % 3))); // a quick end, prepared while nobody is host
  await until(() => (fb.get(`t/${code}/host`) || {}).k === pids.find(k => k !== s0.seats[hostSeat].k), 40000, 'Kaka takes over as host');
  await playOut(fb, code, [p]); // usually the prepared endgame; if Kaka took over before it was written, the whole round
  await until(() => (fb.get('stats/rounds/' + rid) || {}).done, 8000, 'done by new host');
  ok((fb.get('stats/rounds/' + rid) || {}).done.humans === 2, 'new host records the round (Asha is away, still a person)', fb.get('stats/rounds/' + rid));
  ok(!('w' in fb.get('stats/rounds/' + rid).done) && !('dl' in fb.get('stats/rounds/' + rid).done), 'A.23: a round taken over mid-way has no bandwidth (only the dealing host measures)', fb.get('stats/rounds/' + rid).done);
  ok(fb.get('stats/tables/' + code).h === creator, 'A.23: after the hand-off the table stat still names the creator, not the new host', fb.get('stats/tables/' + code));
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
    lastBy: {}, hist: [], seq: {}, chat: [], rx: null, host: 'Asha', anns: [], decl: {}, mv: 40, fr: o.fr, upd: Date.now(), set: { hints: true, hintOv: false, think: 1, timer: 30, ai: 'normal', len: o.len }, ...(o.msid ? { msid: o.msid } : {}) };
}
async function seeded(fb, code, o) {
  fb.put(`t/${code}/state`, JSON.stringify(seedState(o)));
  const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/?t=' + code);
  await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'Asha hosts');
  const k = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + (o.kFile || '/') + '?t=' + code);
  await until(async () => (await k.locator('.chip').count()) === 3, 15000, 'Kaka sees the table'); await sleep(600);
  return { h, k };
}
S.aiseats = async () => { // Phase A.12: removing or adding an AI during a match asks the host
  const fb = new FakeFB({}), m = (w, rp) => ({ w, rp });
  const seed = (extra) => { const st = seedState({ len: { t: 'rounds', v: 5 }, round: 2, fr: 2, scores: [40, 50, 60], m: [[1, [0, 40]], [0, [25, 25]], [1, [60, 0]]], hands: [] });
    st.seats.push({ k: 'bot2', name: 'Tai (AI)', bot: true, lvl: 'easy', sid: 'sid004', m: m(0, [35, 35]) }); st.scores.push(70);
    return { ...st, phase: 'lobby', hands: [], rows: { S: null, H: null, C: null, D: null }, first: true, ...extra }; };
  const host = async code => { const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/?t=' + code);
    await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'Asha hosts'); await until(async () => (await h.locator('#mid [data-a=rm]').count()) === 4, 10000, 'lobby'); return h; };
  { const code = 'aiseat'; fb.put(`t/${code}/state`, JSON.stringify(seed({ msid: '-NmAtChEaRlY00000001' }))); const h = await host(code);
    ok(!(await h.locator('[data-a=lvl]').count()) && /AI · Normal/.test(await txt(h, '#mid .seats')), 'mid-match: AI rows show a tag only');
    await click(h, '#mid [data-a=rm][data-i="0"]'); await until(async () => /Remove Aaji \(AI\)\?/.test(await txt(h, '#ask')), 5000, 'remove prompt');
    ok(/40 points \(1st\)/.test(await txt(h, '#ask')) && state(fb, code).seats.length === 4, 'prompt names the points and place; nothing removed yet', await txt(h, '#ask'));
    await h.screenshot({ path: path.join(OUT, 'aiseats-remove.png') });
    ok((await h.locator('#ask [data-c^="rep:"]').count()) === 3 && (await h.locator('#ask [data-c="rep:hard"]').count()) === 0 && !/Expert/.test(await txt(h, '#ask')), 'the replace prompt offers New AI · Easy, Normal and Hard (expert)');
    await click(h, '#ask [data-c="rep:expert"]'); await until(() => state(fb, code).seats[0].lvl === 'hard' && state(fb, code).seats[0].lvx === 'expert', 5000, 'replaced');
    { const x = state(fb, code).seats[0]; ok(x.bot && x.name !== 'Aaji (AI)' && x.sid === 'sid001' && state(fb, code).scores[0] === 40 && x.m.w === 1, 'new AI at Hard keeps the seat’s points and record', x); }
    await click(h, '#mid [data-a=rm][data-i="3"]'); await click(h, '#ask [data-c=only]'); await until(() => state(fb, code).seats.length === 3, 5000, 'removed only');
    ok(state(fb, code).scores.join() === '40,50,60' && state(fb, code).round === 2 && !state(fb, code).mo, 'remove only: the match goes on without Tai', state(fb, code).scores);
    await click(h, '#mid [data-a=rm][data-i="0"]'); await until(async () => /Only 2 players left/.test(await txt(h, '#ask')), 5000, 'too-few note');
    await click(h, '#ask [data-c=cancel]'); await sleep(400); ok(state(fb, code).seats.length === 3 && !(await h.isVisible('#ask')), 'cancel changes nothing');
    await click(h, '[data-a=ailvl][data-l=easy]'); await click(h, '#mid [data-a=bot]'); await until(async () => /Add an AI player \(Easy\)\?/.test(await txt(h, '#ask')), 5000, 'add prompt');
    ok(state(fb, code).seats.length === 3, 'not added before the host answers');
    await click(h, '#ask [data-c=hi]'); await until(() => state(fb, code).seats.length === 4, 5000, 'added');
    ok(state(fb, code).scores[3] === 60 && state(fb, code).seats[3].lvl === 'easy', 'new AI starts at the highest total', state(fb, code).scores);
    await click(h, '#mid [data-a=rm][data-i="3"]'); await click(h, '#ask [data-c=end]'); await click(h, '#ask [data-c=end]');
    await until(() => (state(fb, code) || {}).mo, 5000, 'match ended');
    { const e = state(fb, code); ok(e.mo.how === 'early' && e.mo.rows.length === 4 && e.seats.length === 3 && e.phase === 'lobby', 'end match: standings with everyone, then the AI is gone', e.mo); }
    await until(() => fb.get('stats/matches/-NmAtChEaRlY00000001/end'), 5000, 'early end stat');
    { const e = fb.get('stats/matches/-NmAtChEaRlY00000001/end'); ok(e.how === 'early' && e.rd === 2 && e.bot === false, 'A.23: a match ended early is recorded as early, with its rounds and no champion', e); }
    await until(async () => /Match ended early/.test(await txt(h, '#mid')), 5000, 'standings shown');
    await click(h, '[data-a=tolobby]'); await until(() => state(fb, code).round === 0, 5000, 'new game');
    await addAI(h); await until(() => state(fb, code).seats.length === 4 && !(state(fb, code).asks || []).length, 5000, 'before round 1, Add AI is immediate again');
    ok(!h.errors.length, 'no page errors (AI seats)', h.errors); await h.ctxClose(); }
  // A.20: a Hard AI (the expert level) is stored as hard + lvx (older pages read Hard), shows as Hard, and plays a whole round
  { const { h, code } = await startTable(fb, '/', 'Asha'); const p = await join(fb, code, 'Kaka');
    await addAI(h, 'expert'); await until(() => state(fb, code).seats.length === 3, 5000, 'Hard AI added');
    { const x = state(fb, code).seats[2]; ok(x.bot && x.lvl === 'hard' && x.lvx === 'expert', 'a Hard AI is stored as lvl hard + lvx expert', x); }
    await until(async () => /AI · Hard/.test(await txt(p, '#mid .seats')) && !/Expert/.test(await txt(p, '#mid')), 5000, 'another player sees AI · Hard');
    await click(h, '#gear'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=gearx]'); await sleep(500); await click(h, '[data-a=deal]');
    await until(() => state(fb, code).phase === 'play', 8000, 'dealt');
    await playOut(fb, code, [h, p]);
    ok(state(fb, code).seats[2].lvx === 'expert', 'still the expert level after a round');
    ok(![h, p].some(x => x.errors.length), 'no page errors (Hard seat)', [h, p].map(x => x.errors)); await h.ctxClose(); await p.ctxClose(); }
  // a removed AI drops out of a pending sudden death; the one left wins first place
  { const code = 'aisd'; fb.put(`t/${code}/state`, JSON.stringify(seed({ scores: [40, 50, 40, 70], sd: ['sid001', 'sid003'] }))); const h = await host(code);
    await click(h, '#mid [data-a=rm][data-i="0"]'); await click(h, '#ask [data-c=only]');
    await until(() => (state(fb, code) || {}).mo, 5000, 'match decided');
    const mo = state(fb, code).mo; ok(mo.how === 'won' && mo.rows[0].name === 'Kaka' && mo.tb === 'sd', 'Kaka wins when the other tied player is removed', mo);
    ok(!h.errors.length, 'no page errors (sudden death removal)', h.errors); await h.ctxClose(); }
};
// Phase A.13: the creator's phone goes into the background (WhatsApp): its page freezes and its connection drops
S.takeover = async () => {
  const fb = new FakeFB({}), hostK = code => (fb.get(`t/${code}/host`) || {}).k;
  const away = async pg => { pg.cdp = pg.cdp || await pg.context().newCDPSession(pg); await pg.cdp.send('Page.setWebLifecycleState', { state: 'frozen' }); fb.away(pg); };
  const back = async pg => { await pg.cdp.send('Page.setWebLifecycleState', { state: 'active' }); await fb.back(pg); };
  const { h, code } = await startTable(fb, '/', 'Asha'); const k = await join(fb, code, 'Kaka');
  const A = state(fb, code).seats[0].k, K = state(fb, code).seats[1].k;
  ok(state(fb, code).owner === A, 'the creator is recorded', state(fb, code).owner);
  await until(async () => /Asha/.test(await txt(k, '#mid .seats li.host')), 5000, 'Kaka sees the host'); ok(/Asha/.test(await txt(h, '#mid .seats li.host')) && /★ Host/.test(await txt(h, '#mid .seats li.host')), 'the host’s seat is marked in the lobby');
  ok((await h.locator('#emo [data-e="😈"]').count()) === 1 && !(await h.locator('#emo [data-e="🔥"]').count()), 'emoji bar: 😈 instead of 🔥');
  // a quick trip to WhatsApp (40 s) in the lobby: nobody takes over, and the creator is host again at once
  await away(h); await sleep(40000); ok(!hostK(code) || hostK(code) === A, 'no takeover in the lobby within 40 s', fb.get(`t/${code}/host`));
  await back(h); await until(() => hostK(code) === A, 10000, 'Asha host again'); await until(async () => (await h.locator('#go [data-a=deal]').count()) > 0, 10000, 'Deal button back');
  ok(true, 'short trip: Asha keeps the table');
  // the bug: a long trip (over 90 s). Kaka stands in; when Asha is back she gets the table and the Deal button back
  await away(h); await until(() => hostK(code) === K, 120000, 'Kaka stands in after 90 s');
  await until(async () => /Host: You, for now — Asha’s phone went quiet/.test(await txt(k, '#mid .hostl')), 5000, 'stand-in told why');
  await k.screenshot({ path: path.join(OUT, 'takeover-standin.png') });
  await back(h); await until(async () => /Host: Kaka, while you were away/.test(await txt(h, '#mid .hostl')), 10000, 'Asha told who is hosting');
  await h.screenshot({ path: path.join(OUT, 'takeover-away.png') });
  await until(() => hostK(code) === A, 30000, 'table handed back to Asha');
  await until(async () => (await h.locator('#go [data-a=deal]').count()) > 0 && /Asha/.test(await txt(h, '#mid .seats li.host')), 10000, 'Asha has the Deal button again');
  await until(async () => /Asha/.test(await txt(k, '#mid .seats li.host')) && !(await k.locator('#go [data-a=deal]').count()), 10000, 'Kaka is a player again');
  ok(true, 'long trip: the table comes back to the creator');
  // mid-round: Kaka stands in straight away; Asha gets the table back only at the end of the round
  await addAI(h); await click(h, '#go [data-a=deal]'); await until(() => state(fb, code).phase === 'play', 10000, 'dealt');
  await away(h); await until(() => hostK(code) === K, 30000, 'Kaka stands in mid-round'); await sleep(3000); await back(h);
  await until(async () => /at the end of this round/.test(await txt(h, '#mid')), 10000, 'Asha told she gets it back after the round');
  await sleep(16000); ok(hostK(code) === K || state(fb, code).phase !== 'play', 'no hand-back mid-round', [hostK(code), state(fb, code).phase]);
  await playOut(fb, code, [h, k]); await until(() => hostK(code) === A, 30000, 'handed back at the end of the round');
  await until(async () => (await h.locator('#go [data-a=deal]').count()) > 0, 30000, 'Asha can deal the next round');
  ok(true, 'mid-round: the table comes back after the round');
  ok(!h.errors.length && !k.errors.length, 'no page errors (takeover)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose();
};
// ---- Phase A.15 safety net ----
// Replay: the same seed and the same frozen clock must give the same sequence of game states, write for write.
// A host who isn't seated runs a 3-round match between Easy, Hard and Normal AI players. The written states go to
// tests/out/replay.json; tests/compare.js checks them against the A.14 baseline.
const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
// Moving the frozen clock: after each step, wait (in real time) until the fake server has delivered everything, so
// events land in the same clock step however busy the machine is. loaded(): the page's files and fonts are in before
// the clock first moves (a page split into more files takes longer to load, which must not shift any game time).
async function steady(page) { await sleep(10); if (page.fb) await page.fb.settle(); }
async function loaded(page) { await page.waitForLoadState('load'); await page.evaluate(() => document.fonts.ready); await steady(page); }
async function advance(page, ms, step = 500) { for (let t = 0; t < ms; t += step) { await page.clock.runFor(step); await steady(page); } }
async function advanceUntil(page, fn, maxMs, name) { for (let t = 0; t < maxMs; t += 500) { if (await fn()) return; await page.clock.runFor(500); await steady(page); } throw new Error('replay: never reached ' + name); }
S.replay = async () => {
  const fb = new FakeFB({}); fb.record(/^t\/[^/]+\/state$/);
  const h = await open(fb, 'host:Asha', { seed: 20261201, clock: T0, rm: true });
  await h.goto(ORIGIN + '/'); await loaded(h); await h.fill('#nick', 'Asha'); await click(h, '[data-a=host]'); await h.waitForURL(/\?t=/); await loaded(h);
  const code = new URL(h.url()).searchParams.get('t');
  await advanceUntil(h, async () => (await h.locator('[data-a=setupok]').count()) > 0, 30000, 'setup screen');
  await h.fill('#mid .lenv[data-t=rounds]', '3'); await h.press('#mid .lenv[data-t=rounds]', 'Enter'); await click(h, '#mid [data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=setupok]'); await advance(h, 2000);
  await click(h, '#mid [data-a=rm][data-i="0"]'); await advance(h, 1000);
  for (const l of ['easy', 'expert', 'normal']) { await click(h, `[data-a=ailvl][data-l=${l}]`); await click(h, '#mid [data-a=bot]'); await advance(h, 1000); }
  for (let r = 1; r <= 4; r++) {
    await advanceUntil(h, async () => (await h.locator('#go [data-a=deal]').count()) > 0, 60000, 'deal button ' + r);
    await click(h, '#go [data-a=deal]');
    await advanceUntil(h, async () => { const s = state(fb, code); return s && s.phase === 'over' && s.round === r; }, 1200000, 'round ' + r + ' over');
    if (state(fb, code).mo) break;
  }
  const st = state(fb, code); ok(st.mo && st.mo.how === 'won', 'replay: the match ends with a champion', st.mo);
  const out = fb.recorded.map(x => JSON.parse(x.v)); fs.writeFileSync(path.join(OUT, 'replay.json'), JSON.stringify(out));
  ok(out.length > 50, 'replay: states recorded (' + out.length + ')'); ok(!h.errors.length, 'replay: no page errors', h.errors); await h.ctxClose();
};
// Screens for the before/after comparison (390×844, reduced motion, frozen clock). Pages watch states the test writes;
// a made-up host holds the lease, so no page runs the engine. Saved to tests/out/shots/; tests/compare.js diffs them.
const PIDS = { A: 'pasha01', K: 'pkaka02' };
const phantom = { k: 'phantom', at: 4e12 }; // a host lease that never goes stale
function screenState(o) {
  const seat = (k, name, sid, x) => ({ k, name, sid, m: { w: 0, rp: [] }, ...x });
  return { phase: 'lobby', seats: [seat(PIDS.A, 'Asha', 's1'), seat(PIDS.K, 'Kaka', 's2'), seat('bot1', 'Aaji (AI)', 's3', { bot: true, lvl: 'hard' })],
    hands: [], rows: { S: null, H: null, D: null, C: null }, turn: 0, turnAt: T0, first: true, last: null, log: '', scores: [0, 0, 0], lastPts: [], round: 0, lastBy: {}, hist: [], seq: {},
    chat: [], rx: null, rxs: [], host: 'Kaka', anns: [], decl: {}, mv: 0, upd: T0, fr: 0, owner: PIDS.K, hostK: PIDS.K, ownN: 'Kaka',
    set: { hints: true, hintOv: false, think: 2, timer: 0, ai: 'normal', len: { t: 'rounds', v: 5 } }, ...o };
}
const playState = o => screenState({ phase: 'play', round: 2, fr: 1, scores: [12, 30, 21], first: false, turn: 0, mv: 20,
  rows: { S: [5, 9], H: [4, 10], D: [7, 7], C: null }, hands: [['3S', '11S', '3H', '11H', '6D', '8D', '7C', '2C'], ['12S', '13S', '1H', '9D', '10D', '12C'], ['4S', '2H', '13H', '5D', '1C', '9C']],
  hist: [{ i: 1, c: '10H' }, { i: 2, c: 'pass' }], last: { i: 1, c: '10H' }, lastBy: { H: 1 }, ...o });
async function shot(page, name) { await page.evaluate(() => document.fonts.ready); await advance(page, 1000); fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); await page.screenshot({ path: path.join(OUT, 'shots', name + '.png'), animations: 'disabled', caret: 'hide' }); } // CSS animations run on real time, so they're stopped
S.shots = async () => {
  const fb = new FakeFB({}), code = 'shots1', put = st => fb.put(`t/${code}/state`, JSON.stringify(st));
  fb.put(`t/${code}/host`, phantom); put(screenState({}));
  const a = await open(fb, 'Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0' }, seed: 7, clock: T0, rm: true });
  await a.goto(ORIGIN + '/?t=' + code); await loaded(a); await advanceUntil(a, async () => (await a.locator('#mid .seats').count()) > 0, 20000, 'lobby');
  await shot(a, '01-lobby');
  put(playState({})); await advanceUntil(a, async () => (await a.locator('#hand .cd').count()) > 0, 20000, 'hand'); await shot(a, '04-turn-hints-on');
  put(playState({ set: { ...screenState({}).set, hints: false }, mv: 21 })); await advance(a, 1500); await shot(a, '05-turn-hints-off');
  put(playState({ mv: 22, turn: 1, hist: [{ i: 1, c: '10H' }, { i: 2, c: 'pass' }, { i: 0, c: 'pass' }] })); await advance(a, 500); await shot(a, '06-pass-stamp');
  // the last card, then the round's end on this phone: the finale and the show
  put(playState({ mv: 30, turn: 1, hands: [['3S', '11S', '6D'], ['13S'], ['4S', '2H', '5D']], rows: { S: [5, 12], H: [1, 13], D: [7, 8], C: [1, 13] } })); await advance(a, 3000);
  put(playState({ phase: 'over', mv: 31, turn: 1, winner: 1, hands: [['3S', '11S', '6D'], [], ['4S', '2H', '5D']], rows: { S: [5, 13], H: [1, 13], D: [7, 8], C: [1, 13] }, lastPts: [20, 0, 11], scores: [32, 30, 32], fr: 2,
    hist: [{ i: 1, c: '13S' }], last: { i: 1, c: '13S' }, lastBy: { S: 1 } })); await advance(a, 6000); await shot(a, '07-round-show');
  await click(a, '#show [data-a=showx]'); await advance(a, 1000);
  const over = playState({ phase: 'over', mv: 31, turn: 1, winner: 1, hands: [['3S', '11S', '6D'], [], ['4S', '2H', '5D']], rows: { S: [5, 13], H: [1, 13], D: [7, 8], C: [1, 13] }, lastPts: [20, 0, 11], scores: [32, 30, 32], fr: 2, hist: [{ i: 1, c: '13S' }], last: { i: 1, c: '13S' } });
  put({ ...over, mo: { id: 'mo1', r: 2, how: 'won', tb: '', fr: 2, len: { t: 'rounds', v: 2 }, rows: [{ k: PIDS.K, name: 'Kaka', bot: false, total: 30, w: 2, avg: 15, worst: 30 }, { k: PIDS.A, name: 'Asha', bot: false, total: 32, w: 0, avg: 16, worst: 20 }, { k: 'bot1', name: 'Aaji (AI)', bot: true, total: 32, w: 0, avg: 16, worst: 21 }] } });
  await advance(a, 3000); await shot(a, '08-champion');
  ok(!a.errors.length, 'shots: no page errors', a.errors); await a.ctxClose();
  // A.16: the labelled Feedback button and its panel; the round scores screen with the card; the final standings with the card
  const f = await open(fb, 'Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0' }, seed: 7, clock: T0, rm: true });
  put(playState({ phase: 'over', round: 2, fr: 2, mv: 31, turn: 1, winner: 1, hands: [['3S', '11S', '6D'], [], ['4S', '2H', '5D']], lastPts: [20, 0, 11], scores: [32, 30, 32], hist: [{ i: 1, c: '13S' }], last: { i: 1, c: '13S' } }));
  await f.goto(ORIGIN + '/?t=' + code); await loaded(f); await advanceUntil(f, async () => (await f.locator('#mid .fbcard').count()) > 0, 20000, 'round card');
  await f.evaluate(() => document.querySelector('#mid .fbcard').scrollIntoView({ block: 'center' })); await shot(f, '11-round-end-feedback');
  await click(f, '#fbb'); await advance(f, 500); await shot(f, '10-feedback-panel'); await click(f, '[data-a=fbx]');
  put({ ...over, mo: { id: 'mo9', r: 2, how: 'won', tb: '', fr: 2, len: { t: 'rounds', v: 2 }, rows: [{ k: PIDS.K, name: 'Kaka', bot: false, total: 30, w: 2, avg: 15, worst: 30 }, { k: PIDS.A, name: 'Asha', bot: false, total: 32, w: 0, avg: 16, worst: 20 }, { k: 'bot1', name: 'Aaji (AI)', bot: true, total: 32, w: 0, avg: 16, worst: 21 }] } });
  await f.reload(); await loaded(f); await advanceUntil(f, async () => (await f.locator('#mid .fbcard').count()) > 0, 20000, 'champion card');
  await f.evaluate(() => document.querySelector('#mid .fbcard').scrollIntoView({ block: 'center' })); await shot(f, '12-champion-feedback');
  ok(!f.errors.length, 'shots: no feedback page errors', f.errors); await f.ctxClose();
  // a new table: setup screen and the ⚙ panel (this page is the host)
  const h = await open(fb, 'host:Mira', { seed: 11, clock: T0, rm: true, ls: { 'sl.bell': '0' } });
  await h.goto(ORIGIN + '/'); await loaded(h); await h.fill('#nick', 'Mira'); await click(h, '[data-a=host]'); await h.waitForURL(/\?t=/); await loaded(h);
  await advanceUntil(h, async () => (await h.locator('[data-a=setupok]').count()) > 0, 30000, 'setup'); await shot(h, '02-setup');
  await click(h, '[data-a=setupok]'); await advance(h, 1000); await click(h, '#gear'); await advance(h, 500); await shot(h, '03-settings-panel');
  ok(!h.errors.length, 'shots: no host page errors', h.errors); await h.ctxClose();
  // admin Day view
  const t0 = T0 + 3600e3, M = 60000;
  fb.put('t/day1', { state: JSON.stringify(screenState({ phase: 'over', round: 3, fr: 3, scores: [20, 35, 50], upd: t0 + 120 * M })),
    log: { a: { e: 'host', name: 'Kaka', why: 'new', at: t0 }, b: { e: 'deal', r: 1, sd: false, s: ['Asha', 'Kaka', 'Aaji (AI)'], ai: 1, at: t0 + M },
      c: { e: 'round', r: 1, sd: false, ms: 600000, w: 'Kaka', n: ['Asha', 'Kaka', 'Aaji (AI)'], p: [13, 0, 20], t: [13, 0, 20], at: t0 + 11 * M }, d: { e: 'match', how: 'won', len: { t: 'rounds', v: 3 }, fr: 3, champ: 'Kaka', bot: false, tb: '', at: t0 + 40 * M } } });
  fb.put('stats/tables', { day1: { at: t0, v: 'A.14' } }); // the fake server stamps real time; keep only fixed dates
  const ad = await open(fb, 'admin', { user: { email: ADMIN }, clock: T0 + 6 * 3600e3, rm: true });
  await ad.goto(ORIGIN + '/admin.html'); await loaded(ad); await advance(ad, 1000); await click(ad, '[data-a=in]'); await advanceUntil(ad, async () => (await ad.locator('#dayv').count()) > 0, 20000, 'admin');
  await click(ad, '#dayv [data-c=day1]'); await advance(ad, 500); await ad.evaluate(() => document.getElementById('dayv').scrollIntoView()); await shot(ad, '09-admin-day');
  await ad.evaluate(() => document.getElementById('tables').scrollIntoView()); await advance(ad, 300); await shot(ad, '13-admin-tables'); // A.17
  ok(!ad.errors.length, 'shots: no admin errors', ad.errors); await ad.ctxClose();
};
// A.18: the first screen after "Start a new table" is the setup screen, with no lobby in between; the same after a
// reload during setup and after "Reopen my last table"; a player joining meanwhile never sees the setup screen.
// Every change of the middle panel and the bar is recorded from the page's first frame.
const RECORD_SCREENS = () => {
  const screens = (window.__screens = []);
  const label = () => {
    const mid = document.getElementById('mid'), go = document.getElementById('go');
    const h2 = mid && mid.querySelector('h2');
    const panel = !mid || !mid.innerHTML.trim() ? '' : h2 ? h2.textContent.trim() : 'other';
    const bar = !go || go.hidden ? '' : go.textContent.trim();
    return panel + ' | ' + bar;
  };
  const note = () => { const now = label(); if (now !== screens[screens.length - 1]) screens.push(now); };
  new MutationObserver(note).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
};
const screensOf = p => p.evaluate(() => window.__screens.filter(x => x !== ' | '));
S.firstscreen = async () => {
  const fb = new FakeFB({});
  const h = await open(fb, 'host:Mira', { ls: { 'sl.nick': 'Mira' } }); await h.addInitScript(RECORD_SCREENS);
  await h.goto(ORIGIN + '/'); await click(h, '[data-a=host]'); await h.waitForURL(/\?t=/); const code = new URL(h.url()).searchParams.get('t');
  await until(async () => (await h.locator('[data-a=setupok]').count()) > 0, 15000, 'setup screen');
  let seen = await screensOf(h);
  ok(/^Set up your table \| $/.test(seen[0]), 'new table: the first screen is ① Settings, with no lobby or bar before it', seen);
  // a player opens the link while the host sets up: the lobby, never the setup screen
  const k = await open(fb, 'player:Kaka', { ls: { 'sl.nick': 'Kaka' } }); await k.addInitScript(RECORD_SCREENS);
  await k.goto(ORIGIN + '/?t=' + code); await until(async () => (await k.locator('#mid .lobbyp').count()) > 0, 15000, 'Kaka sees the lobby');
  await sleep(1500); seen = await screensOf(k);
  ok(!seen.some(x => /Set up your table/.test(x)) && /^Players \| Take a seat$/.test(seen[0]), 'a joining player never sees the setup screen', seen);
  // the host reloads during setup
  await h.reload(); await until(async () => (await h.locator('[data-a=setupok]').count()) > 0, 15000, 'setup after reload');
  seen = await screensOf(h);
  ok(/^Set up your table \| $/.test(seen[0]), 'reload during setup: the first screen is ① Settings', seen);
  // the host goes back to the first page and reopens the table
  await h.goto(ORIGIN + '/'); await until(async () => (await h.locator('[data-a=reopen]').count()) > 0, 10000, 'reopen button');
  await click(h, '[data-a=reopen]'); await h.waitForURL(/\?t=/); await until(async () => (await h.locator('[data-a=setupok]').count()) > 0, 15000, 'setup after reopening');
  seen = await screensOf(h);
  ok(/^Set up your table \| $/.test(seen[0]), 'reopen my last table during setup: the first screen is ① Settings', seen);
  // after setup the creator's reload opens straight on the lobby with the host's bar
  await click(h, '[data-a=setupok]'); await until(async () => (await h.locator('#mid .lobbyp').count()) > 0, 5000, 'lobby');
  await h.reload(); await until(async () => (await h.locator('#go [data-a=deal]').count()) > 0, 15000, 'host lobby after reload');
  seen = await screensOf(h);
  ok(/^Players \| Deal cards/.test(seen[0]), 'host reload in the lobby: the first screen is the host’s lobby, not a guest’s', seen);
  ok(!h.errors.length && !k.errors.length, 'firstscreen: no page errors', [h.errors, k.errors]); await h.ctxClose(); await k.ctxClose();
};
// Every bit of player-typed text (names, chat) must reach the screen as text, never as HTML.
S.xss = async () => {
  const fb = new FakeFB({}), code = 'xss1', put = st => fb.put(`t/${code}/state`, JSON.stringify(st)), X = '<img src=x onerror="window.__xss=1">K<b>!</b>';
  const probe = async (p, where) => { const r = await p.evaluate(() => ({ img: !!document.querySelector('img[src="x"]'), b: [...document.querySelectorAll('b,strong')].some(b => b.textContent === '!'), ran: !!window.__xss, text: document.body.innerText.includes('<img src=x') }));
    ok(!r.img && !r.b && !r.ran, 'player text stays text: ' + where, r); return r; };
  fb.put(`t/${code}/host`, phantom);
  const named = o => { const s = screenState(o); s.seats[1].name = X; s.host = X; s.ownN = X; s.tn = X; return s; }; // A.21: the table's name too
  put(named({ chat: [{ w: X, t: X, at: T0 }] }));
  const a = await open(fb, 'Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0' }, clock: T0, rm: true });
  await a.goto(ORIGIN + '/?t=' + code); await advanceUntil(a, async () => (await a.locator('#mid .seats').count()) > 0, 20000, 'lobby');
  const r0 = await probe(a, 'lobby, host line, chat'); ok(r0.text, 'the name shows as typed');
  put(named({ ...playState({ mv: 25, turn: 1, hist: [{ i: 1, c: '10H' }], last: { i: 1, c: '10H' }, chat: [{ w: X, t: X, at: T0 }, { w: X, t: 'again ' + X, at: T0 + 1 }, { w: X, t: 'watching ' + X, k: 'pnobody', at: T0 + 2 }], rxs: [{ id: 'rx1', k: PIDS.K, w: X, e: '😂' }],
    anns: [{ id: 'an1', i: 1, s: 'sure', n: 1, now: false, at: T0 }], decl: { 1: { s: 'sure', n: 1 } } }) }));
  await advance(a, 1000); ok(/watching/.test(await txt(a, '#chatline')) && /again/.test(await txt(a, '#chatlog')), 'xss: the line at the top and the chat section show'); await probe(a, 'play: the message line, the chat section');
  put(named({ ...playState({ mv: 26, turn: 1, hist: [{ i: 1, c: '10H' }], last: { i: 1, c: '10H' }, chat: [{ w: X, t: X, at: T0 }, { w: X, t: 'again ' + X, at: T0 + 1 }, { w: X, t: 'watching ' + X, k: 'pnobody', at: T0 + 2 }, { w: X, t: 'bubble ' + X, at: T0 + 3 }], rxs: [{ id: 'rx1', k: PIDS.K, w: X, e: '😂' }],
    anns: [{ id: 'an1', i: 1, s: 'sure', n: 1, now: false, at: T0 }], decl: { 1: { s: 'sure', n: 1 } } }) }));
  await advance(a, 500); ok(/bubble/.test(await txt(a, '#cbubs')), 'xss: a seated player’s message in a bubble'); await probe(a, 'play: the speech bubble');
  await advance(a, 2000); await probe(a, 'play: chips, last card, calls, chat bubble, reaction');
  await click(a, '#chatb'); await advance(a, 300); await probe(a, 'chat section');
  put(named({ ...playState({ phase: 'over', mv: 26, winner: 1, hands: [['3S'], [], ['4S']], lastPts: [3, 0, 4], scores: [103, 30, 50], fr: 3, set: { ...screenState({}).set, len: { t: 'pts', v: 100 } }, bust: { r: 2, v: 100, l: [{ sid: 's2', k: PIDS.K, name: X, t: 103 }] }, hist: [{ i: 1, c: '13S' }] }) }));
  await advance(a, 8000); await probe(a, 'round show, bust banner');
  if (await a.locator('#show [data-a=showx]').count()) await click(a, '#show [data-a=showx]'); await advance(a, 1000); await probe(a, 'scores table, cards left, bust caption');
  const over = named(playState({ phase: 'over', mv: 26, winner: 1, hands: [['3S'], [], ['4S']], lastPts: [3, 0, 4], scores: [33, 30, 50], fr: 3 }));
  put({ ...over, mo: { id: 'mo1', r: 2, how: 'won', tb: '', fr: 3, len: { t: 'rounds', v: 3 }, rows: [{ k: PIDS.K, name: X, bot: false, total: 30, w: 2, avg: 10, worst: 20 }, { k: PIDS.A, name: 'Asha', bot: false, total: 33, w: 1, avg: 11, worst: 20 }] } });
  await advance(a, 4000); await probe(a, 'champion show, podium');
  if (await a.locator('#show [data-a=showx]').count()) await click(a, '#show [data-a=showx]'); await advance(a, 1000); await probe(a, 'final standings');
  await a.ctxClose();
  // as host: seat prompts and the stand-in line carry names too
  const c2 = 'xss2'; fb.put(`t/${c2}/state`, JSON.stringify({ ...named({ round: 2, fr: 1, scores: [10, 20, 30], owner: PIDS.K, hostK: PIDS.K }), asks: [{ id: 'q1', t: 'join', k: 'pzzz9', name: X }] }));
  const h = await open(fb, 'host:Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0', 'sl.host.xss2': '1' }, clock: T0, rm: true });
  await h.goto(ORIGIN + '/?t=' + c2); await advanceUntil(h, async () => (await h.locator('#mid .seats').count()) > 0 && fb.get(`t/${c2}/host`) && fb.get(`t/${c2}/host`).k === PIDS.A, 150000, 'Asha hosts (others wait 90 s in the lobby)');
  fb.put(`t/${c2}/online/pzzz9`, { nick: X, v: 1, ver: 'A.21', at: T0 }); await advance(h, 1000); // the asker is online, so the ask shows
  await click(h, '#jbadge'); await advance(h, 500); await probe(h, 'join list, stand-in line');
  await click(h, '#joinpanel [data-a=joinx]'); await click(h, '#wchip'); await advance(h, 500); await probe(h, 'watcher popup'); ok(!a.errors.length && !h.errors.length, 'xss: no page errors', [...a.errors, ...h.errors]); await h.ctxClose();
};
// A table of a game this page doesn't know (made by a newer page): ask for a reload, never play it as Badam 7,
// and write nothing at all (no presence, no lease, no state, no stats). Even the table's creator.
S.newergame = async () => {
  const fb = new FakeFB({}), code = 'newer1', before = screenState({ phase: 'lobby' });
  fb.put(`t/${code}/state`, JSON.stringify(before)); fb.put(`t/${code}/game`, 'test-game');
  const p = await open(fb, 'Creator', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }), firstWrite = fb.log.length;
  await p.goto(ORIGIN + '/?t=' + code);
  await until(async () => /This table uses a newer game\. Please reload to update\./.test(await txt(p, '#mid')), 10000, 'newer-game message');
  ok((await p.locator('#mid [data-a=update]').count()) === 1 && !(await p.locator('#mid .seats, #mid [data-a=join], #go [data-a=deal]').count()), 'only a Reload button, no table');
  await sleep(7000); // longer than a lease check (5 s) and presence
  const writes = fb.log.slice(firstWrite).filter(w => w.who === 'Creator');
  ok(!writes.length, 'nothing written by the page', writes);
  ok(!fb.get(`t/${code}/online`) && !fb.get(`t/${code}/host`) && fb.get(`t/${code}/state`) === JSON.stringify(before) && fb.get(`t/${code}/game`) === 'test-game', 'no presence, no lease, state and game id untouched');
  await click(p, '#mid [data-a=update]'); await p.waitForURL(/[?&]t=newer1&v=/);
  ok(true, 'Reload asks for a fresh page, same table link');
  ok(!p.errors.length, 'no page errors (newer game)', p.errors); await p.ctxClose();
};
// A.16: where the feedback card and link appear, and how often. A made-up host holds the lease; pages only draw.
S.fbplaces = async () => {
  const fb = new FakeFB({}), code = 'fbplace1', put = st => fb.put(`t/${code}/state`, JSON.stringify(st));
  fb.put(`t/${code}/host`, phantom);
  const over = (round, o) => playState({ phase: 'over', round, fr: round, mv: 30 + round, turn: 1, winner: 1, hands: [['3S', '6D'], [], ['4S']], lastPts: [9, 0, 4], scores: [20, 30, 25], hist: [{ i: 1, c: '13S' }], last: { i: 1, c: '13S' }, upd: Date.now(), ...o }); // real clock here: T0 would read as a table closed after 12 h
  const phone = async (name, pid) => { const p = await open(fb, name, { pid, ls: { 'sl.nick': name, 'sl.bell': '0' } }); return p; };
  const view = async (p, st) => { put(st); await p.goto(ORIGIN + '/?t=' + code); await until(async () => (await p.locator('#mid .panel').count()) > 0, 15000, 'panel'); await sleep(400); };
  const card = p => p.locator('#mid .fbcard:not(.done)').count(), link = p => p.locator('#mid .fblink [data-a=fb]').count();
  const sent = () => Object.values(fb.get('feedback') || {});
  // a first-timer: the link after round 1; the card after round 2 (kept while that screen redraws); the link after round 3
  const a = await phone('Asha', PIDS.A);
  await view(a, over(1)); ok((await link(a)) === 1 && !(await card(a)), 'round 1 ends: a quiet Feedback link, no card');
  ok(/📝 Feedback/.test(await txt(a, '#mid .fblink')), 'the link says 📝 Feedback');
  put(over(2)); await until(async () => (await card(a)) === 1, 8000, 'card after round 2'); ok(!(await link(a)), 'round 2 ends: the card instead of the link (never given feedback)');
  ok(/Enjoying the app\?/.test(await txt(a, '#mid .fbcard')) && /Rate the app, not your score/.test(await txt(a, '#mid .fbcard')) && (await a.locator('#mid .fbcard [data-a=fbcard]').count()) === 4, 'the card: title, subline, four ratings');
  put({ ...over(2), mv: 99, chat: [{ w: 'Kaka', t: 'gg', at: Date.now() }] }); await sleep(800); ok((await card(a)) === 1, 'the card stays while the same screen redraws');
  put(playState({ round: 3, fr: 2, mv: 100 })); await sleep(1500);
  ok(!(await a.locator('.fbcard, .fblink').count()), 'during a turn: no card, no link');
  put(over(3, { mv: 140 })); await until(async () => (await link(a)) === 1, 30000, 'link after round 3 (the round show runs first)'); ok(!(await card(a)), 'once per session: round 3 gets the link');
  await a.ctxClose();
  // ✕ dismisses, and the session remembers it
  const b = await phone('Asha', PIDS.A);
  await view(b, over(2)); ok((await card(b)) === 1, 'another session: the card again'); await click(b, '#mid .fbcard [data-a=fbcardx]');
  await until(async () => (await link(b)) === 1, 5000, 'link after ✕'); ok(!(await card(b)) && (await b.evaluate(() => sessionStorage.getItem('sl.fb.session'))) === 'done' && !sent().length, '✕: the link instead, nothing sent');
  await b.ctxClose();
  // one tap sends (with text typed first); thanks; never asked as a first-timer again
  const c = await phone('Asha', PIDS.A);
  await view(c, over(2)); await c.fill('#mid .fbtext', 'Bigger <b>cards</b> please'); await click(c, '#mid .fbcard [data-v="up"]');
  await until(() => sent().length === 1, 5000, 'card sent');
  const f1 = sent()[0]; ok(f1.q === 'up' && f1.src === 'round' && f1.rd === 2 && f1.g === 'badam7' && f1.code === code && f1.msg === 'Bigger <b>cards</b> please' && f1.v === VER, 'card feedback fields', f1);
  await until(async () => /Thank you/.test(await txt(c, '#mid .fbcard.done')), 5000, 'thanks'); ok(!(await c.locator('#mid .fbcard b:text-is("cards")').count()), 'text stays text');
  ok((await c.evaluate(() => localStorage.getItem('sl.fb.sent'))) === '1', 'the phone remembers it gave feedback');
  await c.goto(ORIGIN + '/?t=' + code + '&x=1'); await until(async () => (await link(c)) === 1, 15000, 'link'); ok(!(await card(c)), 'a new session after sending: the link only');
  // the champion screen: once per match, for every seated person
  const champion = mo => ({ ...over(3), mo: { id: mo.id, r: 3, how: mo.how, tb: '', fr: mo.fr, len: { t: 'rounds', v: 3 }, rows: [{ k: PIDS.K, name: 'Kaka', bot: false, total: 30, w: 2, avg: 10, worst: 20 }, { k: PIDS.A, name: 'Asha', bot: false, total: 33, w: 1, avg: 11, worst: 20 }, { k: 'bot1', name: 'Aaji (AI)', bot: true, total: 40, w: 0, avg: 13, worst: 20 }] } });
  await view(c, champion({ id: 'm1', how: 'won', fr: 3 })); ok((await card(c)) === 1 && /wins the match/.test(await txt(c, '#mid')), 'final standings: the card (even after sending feedback before)');
  await c.fill('#mid .fbtext', 'Love the champion show'); await click(c, '#mid .fbcard [data-v="love"]'); await until(() => sent().length === 2, 5000, 'champion feedback');
  const f2 = sent().find(x => x.src === 'champ'); ok(f2 && f2.q === 'love' && f2.rd === 3 && f2.msg === 'Love the champion show', 'champion feedback fields', f2);
  await c.reload(); await until(async () => (await c.locator('#mid .panel').count()) > 0, 15000, 'reloaded'); await sleep(500); ok(!(await card(c)), 'once per match: not again after a reload');
  await c.ctxClose();
  // match ended early: after at least 1 finished round (A.19: it gets the podium too), source "early"
  const d = await phone('Asha', PIDS.A);
  await view(d, champion({ id: 'm2', how: 'early', fr: 1 })); ok(/Match ended early/.test(await txt(d, '#mid')) && (await card(d)) === 1, 'ended early after 1 round: the card (A.19)');
  await view(d, champion({ id: 'm3', how: 'early', fr: 2 })); ok((await card(d)) === 1, 'ended early after 2 rounds: the card');
  await click(d, '#mid .fbcard [data-v="ok"]'); await until(() => sent().some(x => x.src === 'early'), 5000, 'early feedback'); ok(sent().find(x => x.src === 'early').q === 'ok', 'source early');
  await d.ctxClose();
  // watchers (no seat) get neither; AI players have no phone
  const w = await phone('Ravi', 'pwatch99');
  await view(w, over(2)); ok(!(await w.locator('#mid .fbcard, #mid .fblink').count()), 'a watcher: no card or link at round end');
  await view(w, champion({ id: 'm4', how: 'won', fr: 3 })); ok(!(await card(w)), 'a watcher: no card at match end');
  ok((await w.locator('#fbb').count()) === 1, 'the header button stays available to everyone');
  ok(![w].some(p => p.errors.length), 'no page errors (feedback placements)', w.errors); await w.ctxClose();
};
// A.17: cleanup with two admin tabs at once, tables it must never touch, and a phone at a table the admin closes
S.cleanup2 = async () => {
  const T = Date.now(), H = 36e5, st = o => JSON.stringify({ phase: 'lobby', seats: [{ k: 'paaa1', name: 'Asha' }], round: 0, hands: [], scores: [0], ...o });
  const log = { a: { e: 'host', name: 'Asha', why: 'new', at: T - 30 * H }, b: { e: 'deal', r: 1, sd: false, s: ['Asha', 'Kaka', 'Aaji (AI)'], ai: 1, at: T - 29 * H } };
  const fb = new FakeFB({ t: {
    done1: { state: st({ upd: T - 30 * H, phase: 'over', round: 3, mo: { id: 'm', r: 3, how: 'won', rows: [] } }), log },              // finished 30 h ago: goes
    fresh1: { state: st({ upd: T - 20 * H, phase: 'over', round: 3, mo: { id: 'm', r: 3, how: 'won', rows: [] } }) },                   // finished 20 h ago: stays
    mid1: { state: st({ upd: T - 30 * H, phase: 'play', round: 2 }) },                                                                   // abandoned 30 h: stays (48 h)
    mid2: { state: st({ upd: T - 50 * H, phase: 'play', round: 2 }) },                                                                   // abandoned 50 h: goes
    here1: { state: st({ upd: T - 90 * H }), online: { pzz1: { nick: 'Ravi', v: 2, at: T - 90 * H } } },                                 // someone online: never touched
    hosted1: { state: st({ upd: T - 90 * H }), host: { k: 'pzz2', at: T - 10 * 60000 } },                                               // a host lease 10 min old: never touched
  } });
  const admin = async name => { const p = await open(fb, name, { user: { email: ADMIN }, viewport: { width: 1200, height: 900 } }); p.on('dialog', d => d.accept()); await p.goto(ORIGIN + '/admin.html'); await click(p, '[data-a=in]'); return p; };
  // the worst order for two tabs, every time: both list the tables, then tab 2's claim on each due table waits until
  // tab 1 has archived and removed it (its claim then finds no lease at all)
  let tab2Listed, tab1Done; const listed = new Promise(r => (tab2Listed = r)), done = new Promise(r => (tab1Done = r));
  fb.hold = async (name, op, p) => {
    if (!/^t\/[^/]+\/host$/.test(p)) return;
    if (name === 'admin2') { tab2Listed(); await done; } else if (name === 'admin1') await listed;
  };
  const [x, y] = await Promise.all([admin('admin1'), admin('admin2')]);
  await until(() => !fb.get('t/done1') && !fb.get('t/mid2'), 15000, 'cleanup by tab 1'); tab1Done();
  await sleep(2500); fb.hold = null;
  ok(Object.keys(fb.get('archive/done1') || {}).length === 1 && Object.keys(fb.get('archive/mid2') || {}).length === 1, 'two tabs at once: each table archived exactly once', fb.get('archive'));
  ok(!fb.get('t/done1') && !fb.get('t/mid2'), 'the late tab leaves no lease-only stub behind', [fb.get('t/done1'), fb.get('t/mid2')]);
  ok(['fresh1', 'mid1', 'here1', 'hosted1'].every(c => fb.get('t/' + c + '/state')), 'kept: finished 20 h ago, abandoned 30 h ago, someone online, a fresh host lease');
  ok(Object.keys(fb.get('archive') || {}).sort().join() === 'done1,mid2', 'nothing else archived');
  const d = Object.values(fb.get('archive/done1'))[0]; ok(d.s.st === 'over' && Object.keys(d.log).length === 2, 'the event log is kept in the archive', d);
  // the Day view still shows an archived table, from its archived log
  await x.reload(); await click(x, '[data-a=in]'); await x.waitForSelector('#dayv');
  const yesterday = await x.evaluate(t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }, T - 29 * H);
  await x.fill('#dsel', yesterday); await x.dispatchEvent('#dsel', 'change');
  await until(async () => /done1/.test(await txt(x, '#dayv')), 5000, 'archived table in the Day view');
  await click(x, '#dayv [data-c=done1]'); ok(/Archived .* \(cleaned up\)/.test(await txt(x, '#det')) && /Round 1 dealt/.test(await txt(x, '#det')), 'Day view detail of an archived table', await txt(x, '#det'));
  // a phone at a table the admin closes: it says so and stops (no lease taken, nothing written back)
  fb.put('t/open1', { state: st({ upd: T, phase: 'lobby', seats: [{ k: 'pkkk7', name: 'Kaka' }], scores: [0] }), host: { k: 'phost', at: 4e12 } });
  const k = await open(fb, 'Kaka', { pid: 'pkkk7', ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + '/?t=open1');
  await until(async () => (await k.locator('#mid .seats').count()) > 0, 10000, 'Kaka at the table');
  await x.reload(); await click(x, '[data-a=in]'); await x.waitForSelector('#tables'); await click(x, '#tables tr:has(a[href$="t=open1"]) [data-a=tclose]');
  await until(async () => /This table was closed\./.test(await txt(k, '#status')), 8000, 'Kaka is told the table was closed');
  await sleep(6000); ok(Object.keys(fb.get('t/open1') || {}).join() === 'closed', 'nothing written back by the phone', fb.get('t/open1'));
  ok(![x, y, k].some(p => p.errors.length), 'no page errors (cleanup)', [x, y, k].map(p => p.errors)); for (const p of [x, y, k]) await p.ctxClose();
};
// A.17: seat memory. Reconnecting, the same person on another device (host confirms), seats held for someone who left.
S.seatmemory = async () => {
  const fb = new FakeFB({}), code = 'seatmem1';
  const st = seedState({ len: { t: 'open', v: 0 }, round: 2, fr: 1, scores: [10, 12, 9], m: [[0, [10]], [1, [0]], [0, [9]]], hands: [['3S', '4S', '5H'], ['1H', '2H', '6D'], ['13C', '12C', '11D']] });
  st.set.timer = 0; // no turn timer: nothing moves while we watch the chips
  fb.put(`t/${code}/state`, JSON.stringify(st));
  const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/?t=' + code);
  await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'Asha hosts');
  const k = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await k.locator('.chip').count()) === 3, 15000, 'Kaka at the table');
  const kakaChip = () => txt(h, '.chip[data-p="2"]');
  await until(async () => !/away|reconnecting/.test(await kakaChip()), 8000, 'Kaka online on Asha’s screen');
  // Kaka's phone drops: "reconnecting…" for 30 s, then "away"
  await k.ctxClose();
  await until(async () => /reconnecting…/.test(await kakaChip()), 8000, 'reconnecting… on the chip');
  ok(true, 'a player who drops shows "reconnecting…"');
  await sleep(31000); await until(async () => /away/.test(await kakaChip()), 5000, 'then away');
  ok(!/reconnecting/.test(await kakaChip()), 'after 30 s: "away"');
  // someone else typing "kaka" on another phone: the host is asked; No makes them an ordinary newcomer
  const f = await open(fb, 'player:fake', { pid: 'pfake001', ls: { 'sl.nick': 'kaka' } }); await f.goto(ORIGIN + '/?t=' + code);
  await until(async () => /Ask to join/.test(await txt(f, '#hand')), 15000, 'ask button'); await click(f, '#hand [data-a=join]');
  await until(async () => /Back on another device\?/.test(await txt(h, '#ask')), 10000, 'back prompt');
  ok(/kaka<\/b> \(another phone or browser\) wants Kaka’s seat back \(9 pts\)/.test(await h.innerHTML('#ask')), 'the prompt names the seat and its points', await h.innerHTML('#ask'));
  await click(h, '#ask [data-c=no]'); await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join' && await h.isHidden('#ask'), 8000, 'after No: an ordinary ask, in the ✋ badge, no popup (A.21)');
  ok(state(fb, code).seats[2].k === P.K, 'No: Kaka’s seat untouched'); await f.ctxClose();
  await until(async () => await h.isHidden('#jbadge'), 10000, 'the ask expires when the asker leaves'); ok(true, 'an ask expires when the asker leaves');
  // the real Kaka on a new browser: Yes moves the seat, its hand and points
  const k2 = await open(fb, 'player:Kaka2', { pid: 'pkkknew1', ls: { 'sl.nick': 'Kaka' } }); await k2.goto(ORIGIN + '/?t=' + code);
  await until(async () => /Ask to join/.test(await txt(k2, '#hand')), 15000, 'ask button'); await click(k2, '#hand [data-a=join]');
  await until(async () => /Back on another device\?/.test(await txt(h, '#ask')), 10000, 'back prompt'); await click(h, '#ask [data-c=yes]');
  await until(() => state(fb, code).seats[2].k === 'pkkknew1', 8000, 'seat moved');
  ok(state(fb, code).scores[2] === 9 && state(fb, code).hands[2].length === 3 && state(fb, code).seats[2].name === 'Kaka', 'Yes: same seat, hand and points on the new device');
  await until(async () => (await k2.locator('#hand .cd').count()) === 3, 10000, 'the new device shows the hand'); ok(true, 'the new device gets the hand');
  // Kaka leaves for good: the AI holds his seat; a newcomer's prompt lists it last, and one tap isn't enough
  await click(k2, '[data-a=leave]'); await click(k2, '[data-a=leave]'); await k2.ctxClose();
  await until(() => state(fb, code).seats[2].bot && state(fb, code).seats[2].was, 10000, 'AI holds Kaka’s seat');
  await until(async () => /Kaka<\/b> left/.test(await h.innerHTML('#ask')), 10000, 'left prompt'); await click(h, '#ask [data-c=ok]');
  const r = await open(fb, 'player:Ravi', { pid: 'pravi001', ls: { 'sl.nick': 'Ravi' } }); await r.goto(ORIGIN + '/?t=' + code);
  await until(async () => /Ask to join/.test(await txt(r, '#hand')), 15000, 'ask'); await click(r, '#hand [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 10000, 'the ✋ badge'); await click(h, '#jbadge');
  await until(async () => /Ravi/.test(await txt(h, '#joinpanel')), 5000, 'the join list');
  const seats = await h.$$eval('#joinpanel [data-c^="seat:"]', b => b.map(x => x.textContent));
  ok(seats.length === 2 && /Aaji/.test(seats[0]) && /held for Kaka/.test(seats[1]), 'the held seat is marked and listed last', seats);
  await click(h, '#joinpanel [data-held]'); await sleep(800);
  ok(state(fb, code).seats[2].bot && /held for Kaka/.test(await h.textContent('#toast')), 'one tap on a held seat: only a warning');
  await click(h, '#joinpanel [data-held]'); await until(() => state(fb, code).seats[2].k === 'pravi001', 8000, 'second tap gives it');
  ok(state(fb, code).seats[2].name === 'Ravi', 'second tap: Ravi takes the held seat');
  ok(![h, r].some(p => p.errors.length), 'no page errors (seat memory)', [h, r].map(p => p.errors)); for (const p of [h, r]) await p.ctxClose();
};
const txt = (p, sel) => p.textContent(sel).catch(() => '');
const inView = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }, sel); // on screen without scrolling (A.18)
// A.23 fix: after a match is decided the length is free again: ⚙ shows no lock, the host picks a 50-point limit
async function pickNextLength(h, fb, code) {
  await click(h, '#gear');
  ok((await h.locator('#setpanel [data-a=lent]:not([disabled])').count()) === LENS_N && !/Locked until this match ends/.test(await txt(h, '#setpanel')), 'after the match: the game length is editable, no lock note', await txt(h, '#setpanel'));
  await click(h, '#setpanel [data-a=lent][data-t=pts]'); await h.fill('#setpanel .lenv[data-t=pts]', '50'); await h.press('#setpanel .lenv[data-t=pts]', 'Enter');
  await until(() => state(fb, code).set.len.t === 'pts' && state(fb, code).set.len.v === 50, 5000, 'next match: points limit 50');
  await click(h, '[data-a=gearx]');
}
// …and Play again starts a match with it: on every phone, in the match stats, and locked again mid-match
async function nextMatchUses50(h, fb, code, others) {
  for (const x of others) await until(async () => /Limit 50 · highest/.test(await txt(x, '#pts')), 10000, 'the new limit on ' + x.name);
  ok(true, 'the new match shows Limit 50 on ' + others.map(x => x.name).join(', '));
  await until(() => Object.values(fb.get('stats/matches') || {}).some(m => m.start && m.start.code === code), 5000, 'new match stat');
  const M = Object.values(fb.get('stats/matches')).filter(m => m.start && m.start.code === code);
  ok(M.length === 1 && M[0].start.len === 'pts' && M[0].start.lv === 50 && !M[0].end, 'the new match’s stats record shows the 50-point limit', M);
  await click(h, '#gear'); ok((await h.locator('#setpanel [data-a=lent][disabled]').count()) === LENS_N && /Locked until this match ends \(now points limit 50\)/.test(await txt(h, '#setpanel')), 'mid-match: locked again', await txt(h, '#setpanel')); await click(h, '[data-a=gearx]');
}
S.match = async () => {
  const fb = new FakeFB({});
  // 1. last of 3 rounds: an AI is champion
  { const code = 'mrounds';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 3 }, round: 2, fr: 2, scores: [15, 30, 20], m: [[1, [0, 15]], [0, [10, 20]], [1, [20, 0]]], hands: [['13S'], ['1H'], ['13C']], msid: '-NmAtChRoUnDs0000001' });
    ok(/Round 3 of 3/.test(await txt(k, '#pts')), 'progress: Round 3 of 3', await txt(k, '#pts'));
    await click(h, '#gear'); ok((await h.locator('#setpanel [data-a=lent][disabled]').count()) === LENS_N && /Locked until this match ends/.test(await txt(h, '#setpanel')), 'game length is locked during a match'); await click(h, '[data-a=gearx]');
    await tap(h);
    await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    const mo = state(fb, code).mo;
    ok(mo.how === 'won' && mo.rows[0].name === 'Aaji (AI)' && mo.rows[0].bot && mo.rows.map(x => x.total).join() === '28,30,33' && mo.fr === 3, 'AI wins the match on the lowest total', mo);
    ok(!state(fb, code).bust, 'no limit tease in a rounds match');
    { const L = Object.values(fb.get(`t/${code}/log`) || {}), x = L.find(x => x.e === 'match'); ok(x && x.how === 'won' && x.champ === 'Aaji (AI)' && x.bot === true && x.fr === 3 && x.len.t === 'rounds' && x.len.v === 3, 'log: match result', L); }
    await until(() => fb.get('stats/matches/-NmAtChRoUnDs0000001/end'), 5000, 'match end stat');
    { const e = fb.get('stats/matches/-NmAtChRoUnDs0000001/end'); ok(e.how === 'won' && e.rd === 3 && e.bot === true && e.tb === '' && e.v === VER && typeof e.at === 'number' && !state(fb, code).msid, 'A.23: the match end is recorded (won, 3 rounds, an AI champion) and the id leaves the state', e); }
    ok(mo.rows[0].w === 1 && Math.abs(mo.rows[0].avg - 28 / 3) < 1e-9 && mo.rows[0].worst === 15 && mo.rows[1].w === 1, 'rounds won, average, worst round', mo.rows);
    await until(async () => /champion/.test(await txt(k, '#show')), 20000, 'champion show on Kaka’s phone');
    ok(/Aaji \(AI\) is the champion/.test(await txt(k, '#show')) && (await k.locator('#show .pod .p1 .tag').count()) === 1, 'champion show names the AI, with its tag on the podium');
    await k.screenshot({ path: path.join(OUT, 'match-champion.png') });
    await click(k, '#show [data-a=showx]'); await until(async () => !(await k.isVisible('#show')), 5000, 'show closed');
    ok(/Aaji \(AI\) wins the match/.test(await txt(k, '#mid')) && /Waiting for the host/.test(await txt(k, '#mid')) && (await k.locator('#mid table tbody tr').count()) === 3, 'final standings for players', await txt(k, '#mid'));
    await until(async () => (await h.locator('[data-a=again]').count()) > 0, 25000, 'host buttons');
    await h.screenshot({ path: path.join(OUT, 'match-standings.png'), fullPage: true });
    // A.23 fix: once the match is decided, the host can pick the next match's length before Play again
    await pickNextLength(h, fb, code);
    ok(state(fb, code).mo.len.t === 'rounds' && state(fb, code).mo.len.v === 3 && /Aaji \(AI\) wins the match/.test(await txt(k, '#mid')), 'the decided match keeps its own length in the standings', state(fb, code).mo.len);
    await click(h, '[data-a=again]');
    await until(() => { const s = state(fb, code); return s.phase === 'play' && s.round === 1 && !s.mo; }, 10000, 'play again deals');
    const s1 = state(fb, code);
    ok(s1.scores.join() === '0,0,0' && s1.fr === 0 && s1.set.len.t === 'pts' && s1.set.len.v === 50 && s1.seats.every(x => x.m.rp.length === 0), 'play again: same players, scores at 0, the new length (points limit 50)', s1);
    k.name = 'Kaka'; await nextMatchUses50(h, fb, code, [k]);
    ok(!h.errors.length && !k.errors.length, 'no page errors (rounds)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
  // 1b. A.23 fix with an A.22 player (Kaka) and a watcher: the new length reaches every phone
  { const code = 'mnext';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 3 }, round: 2, fr: 2, scores: [15, 30, 20], m: [[1, [0, 15]], [0, [10, 20]], [1, [20, 0]]], hands: [['13S'], ['1H'], ['13C']], kFile: '/old.html' });
    const w = await open(fb, 'watcher:Ravi', { pid: 'pwatch1', ls: { 'sl.nick': 'Ravi' } }); await w.goto(ORIGIN + '/?t=' + code);
    await until(async () => (await w.locator('.chip').count()) === 3, 15000, 'the watcher sees the table');
    k.name = `Kaka (${OLD_VER})`; w.name = 'the watcher';
    await tap(h); await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    await until(async () => (await h.locator('[data-a=again]').count()) > 0, 25000, 'host buttons');
    await pickNextLength(h, fb, code);
    await click(h, '[data-a=again]');
    await until(() => { const s = state(fb, code); return s.phase === 'play' && s.round === 1 && !s.mo; }, 10000, 'play again deals (old player)');
    await nextMatchUses50(h, fb, code, [k, w]);
    ok(![h, k, w].some(x => x.errors.length), 'no page errors (next length, old player, watcher)', [h, k, w].map(x => x.errors)); for (const x of [h, k, w]) await x.ctxClose(); }
  // 2. points limit, tie on points and rounds won: fewer points in the last round wins
  { const code = 'mlimit';
    const { h, k } = await seeded(fb, code, { len: { t: 'pts', v: 100 }, round: 4, fr: 4, scores: [50, 63, 90], m: [[1, [0, 20, 10, 20]], [0, [20, 13, 15, 15]], [1, [30, 0, 30, 30]]], hands: [['13S'], ['1H'], ['13C']] });
    ok(/Limit 100 · highest: Kaka 90/.test(await txt(k, '#pts')), 'progress: points limit and highest', await txt(k, '#pts'));
    await tap(h); await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    const mo = state(fb, code).mo;
    ok(mo.how === 'won' && mo.rows[0].name === 'Asha' && mo.tb === 'last' && mo.rows[1].name === 'Aaji (AI)' && mo.rows[2].total === 103, 'limit reached; tie broken by the last round', mo);
    const bu = state(fb, code).bust; ok(bu && bu.l.length === 1 && bu.l[0].name === 'Kaka' && bu.l[0].t === 103, 'Kaka busted the limit', bu);
    await until(async () => /💥 You busted the limit — 103 points! 😜/.test(await txt(k, '#show .bustb')), 20000, 'tease in Kaka’s round show');
    ok((await k.locator('#reveal .bustm').count()) === 1, '💥 on the buster’s row in the show');
    ok(/\+13 pts · 63 total/.test(await txt(k, '#reveal')) && /\+13 pts · 103 total/.test(await txt(k, '#reveal')) && (await k.locator('#reveal .over').count()) === 1 && /0 points · 63 total · Limit 100/.test(await txt(k, '.shwin')), 'show has totals, the limit, and the total over it stands out', await txt(k, '#show')); await sleep(1300); await k.screenshot({ path: path.join(OUT, 'match-bust.png') });
    await click(k, '#show [data-a=showx]'); await until(async () => /champion/.test(await txt(k, '#show')), 10000, 'champion show after the tease'); await click(k, '#show [data-a=showx]');
    await until(async () => /You busted the limit/.test(await txt(k, '#mid .bustl')), 10000, 'tease in the final standings');
    await until(async () => /Kaka busted the limit — 103 points/.test(await txt(h, '#mid .bustl')), 30000, 'host sees the tease');
    ok(/Kaka 💥/.test(await txt(h, '#mid table')), '💥 next to Kaka in the standings', await txt(h, '#mid table'));
    // Play again when someone is away: back to the lobby
    await k.ctxClose(); await sleep(800);
    await until(async () => (await h.locator('[data-a=again]').count()) > 0, 25000, 'host buttons');
    await click(h, '[data-a=again]'); await until(() => { const s = state(fb, code); return !s.mo && s.round === 0; }, 10000, 'reset');
    ok(state(fb, code).phase === 'lobby' && /Not everyone/.test(state(fb, code).log), 'play again with someone away goes to the lobby', state(fb, code).log);
    await click(h, '#gear'); ok((await h.locator('#setpanel [data-a=lent]:not([disabled])').count()) === LENS_N, 'game length unlocked in the lobby'); await click(h, '[data-a=gearx]');
    ok(!h.errors.length, 'no page errors (limit)', h.errors); await h.ctxClose(); }
  // 2b. two players bust the limit in the same round
  { const code = 'mbust2';
    const { h, k } = await seeded(fb, code, { len: { t: 'pts', v: 100 }, round: 4, fr: 4, scores: [95, 63, 90], m: [[1, [0, 35, 30, 30]], [0, [20, 13, 15, 15]], [1, [30, 0, 30, 30]]], hands: [['13S'], ['1H'], ['13C']] });
    await tap(h); await until(() => (state(fb, code) || {}).mo, 10000, 'match over');
    await until(async () => /💥 Aaji \(AI\) and you busted the limit — 108 and 103 points! 😜/.test(await txt(k, '#show .bustb')), 20000, 'two busters in Kaka’s show');
    await until(async () => /Aaji \(AI\) and Kaka busted the limit — 108 and 103 points/.test(await txt(h, '#mid .bustl, #show .bustb')), 30000, 'two busters for the host');
    ok(!h.errors.length && !k.errors.length, 'no page errors (two busters)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
  // 3. tie on everything: sudden death decides first place, totals don't change
  { const code = 'msudden';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 3 }, round: 2, fr: 2, scores: [19, 40, 19], m: [[1, [0, 19]], [0, [20, 20]], [1, [19, 0]]], hands: [['1C'], ['1H'], ['1S']], rows: { S: [2, 12], H: [2, 13], C: [2, 12], D: [1, 13] } });
    await tap(h); await until(() => (state(fb, code) || {}).sd, 10000, 'sudden death set');
    const s = state(fb, code);
    ok(!s.mo && s.sd.join() === 'sid001,sid003' && s.scores.join() === '20,40,20', 'tie on points, wins and last round: sudden death', s);
    await until(async () => /Deal sudden-death round/.test(await txt(h, '#go')), 20000, 'sudden-death deal button');
    await h.evaluate(() => scrollTo(0, 0)); ok(await inView(h, '#go [data-a=deal]'), 'round end: the Deal button is on screen without scrolling (A.18)');
    await until(async () => /Sudden death: Aaji \(AI\) vs Kaka/.test(await txt(k, '#mid')), 25000, 'players see who is in the sudden death (after their round show)'); ok(true, 'players see who is in the sudden death');
    await click(h, '#go [data-a=deal]'); await until(() => state(fb, code).phase === 'play', 10000, 'sudden death dealt');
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
  // 5. End match after 2 rounds (A.19): the champion show and podium on every phone, labelled as ended early; places
  //    from the finished rounds only (the round in progress is dropped); Aaji and Kaka tie on 30 and share 2nd
  { const code = 'mearly2';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 5 }, round: 3, fr: 2, scores: [30, 12, 30], m: [[0, [15, 15]], [1, [0, 12]], [1, [30, 0]]], hands: [['13S', '12S'], ['1H', '2D'], ['13C', '12C']] });
    await click(h, '[data-a=endm]'); await click(h, '[data-a=endm]');
    await until(() => (state(fb, code) || {}).mo, 10000, 'match ended');
    const s = state(fb, code);
    ok(s.mo.how === 'early' && s.mo.fr === 2 && s.mo.rows.map(r => r.total).join() === '12,30,30' && s.phase === 'lobby', 'End match after 2 rounds: ended early, totals of the finished rounds', s.mo);
    for (const [page, who] of [[k, 'Kaka'], [h, 'host']]) {
      await until(async () => /Match ended early · after 2 rounds/.test(await txt(page, '#show')), 15000, 'ended-early show for ' + who);
      const show = await txt(page, '#show');
      ok(/after 2 rounds/.test(show) && (show.match(/🥈/g) || []).length === 2 && /🥇/.test(show), `${who}: the show says "after 2 rounds"; the tie shares 2nd on the podium`, show);
    }
    await k.screenshot({ path: path.join(OUT, 'match-early-show.png') });
    await click(k, '#show [data-a=showx]'); await until(async () => /Match ended early · after 2 rounds/.test(await txt(k, '#mid')), 10000, 'final standings');
    await k.screenshot({ path: path.join(OUT, 'match-early-standings.png'), fullPage: true });
    ok((await k.locator('#mid .pod').count()) === 1, 'final standings show the podium');
    const places = await k.locator('#mid table tbody tr td:first-child').allTextContents();
    ok(places.join() === '1,2,2', 'ties share a place in the table', places);
    ok((await k.locator('#mid .fbcard').count()) === 1, 'the feedback card shows, as after a normal match end');
    { const L = Object.values(fb.get(`t/${code}/log`) || {}), x = L.find(x => x.e === 'match'); ok(x && x.how === 'early' && x.fr === 2, 'log: match ended early after 2 rounds', L); }
    ok(!h.errors.length && !k.errors.length, 'no page errors (ended after 2 rounds)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
  // 6. End match before any round finished (A.19): no podium, a short note on every phone
  { const code = 'mearly0';
    const { h, k } = await seeded(fb, code, { len: { t: 'rounds', v: 5 }, round: 1, fr: 0, scores: [0, 0, 0], m: [[0, []], [0, []], [0, []]], hands: [['13S', '12S'], ['1H', '2D'], ['13C', '12C']] });
    await click(h, '[data-a=endm]'); await click(h, '[data-a=endm]');
    await until(() => state(fb, code).phase === 'lobby', 10000, 'back to the lobby');
    ok(!state(fb, code).mo, 'no finished round: no final standings', state(fb, code));
    for (const [page, who] of [[k, 'Kaka'], [h, 'host']]) {
      await until(async () => /Match ended · no round was finished/.test(await txt(page, '#toast')), 10000, '"Match ended" note for ' + who);
      ok(await page.locator('#show').isHidden(), `${who}: no podium show when no round finished`);
    }
    ok(!h.errors.length && !k.errors.length, 'no page errors (ended after 0 rounds)', [...h.errors, ...k.errors]); await h.ctxClose(); await k.ctxClose(); }
};

S.seats = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  const k = await open(fb, 'player:Kaka', { pid: P.K }); await k.goto(ORIGIN + '/?t=' + code); await k.fill('#nick', 'Kaka');
  await until(async () => (await k.locator('[data-a=join]').count()) > 0, 15000, 'join button'); await click(k, '[data-a=join]');
  await until(() => state(fb, code).seats.length === 2, 10000, 'Kaka seated');
  await addAI(h, 'expert'); await click(h, '#gear'); await click(h, '#setpanel [data-a=lent][data-t=rounds]'); await h.fill('#setpanel .lenv[data-t=rounds]', '5'); await h.press('#setpanel .lenv[data-t=rounds]', 'Enter'); await click(h, '[data-a=set][data-f=think][data-v="1"]');
  await click(h, '[data-a=gearx]');
  await until(() => state(fb, code).seats.length === 3 && state(fb, code).set.len.v === 5, 10000, '5 rounds');
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play', 10000, 'dealt');
  // Kaka leaves: the AI plays on with the seat's points; the host is told
  const ks = state(fb, code).seats.find(x => x.k === P.K).sid;
  await click(k, '[data-a=leave]'); await click(k, '[data-a=leave]'); await k.ctxClose();
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === ks); return x.bot && x.was && x.was.k === P.K; }, 10000, 'AI takes Kaka’s seat');
  ok(state(fb, code).seats.find(x => x.sid === ks).lvl === 'normal', 'the AI in a leaver’s seat plays Normal');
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
  await until(async () => /Ask to join/.test(await txt(rv, '#hand')), 15000, 'Ask to join'); await click(rv, '#hand [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join' && await h.isHidden('#ask'), 10000, 'Ravi’s ask in the ✋ badge, no popup');
  await click(h, '#jbadge'); await until(async () => /Ravi/.test(await txt(h, '#joinpanel')), 5000, 'the join list');
  ok(/Asked to join: waiting for the host/.test(await txt(rv, '#hand')), 'Ravi sees he is waiting');
  await h.screenshot({ path: path.join(OUT, 'seats-join.png') });
  ok(await h.isHidden('#ask') && !(await h.locator('#ask [data-c^="seat:"]').count()), 'one way in: the ✋ list, never also a popup for the same ask');
  const b4 = state(fb, code), aiIx = b4.seats.findIndex(x => x.sid === ai);
  await click(h, `#joinpanel [data-c="seat:${ai}"]`);
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === ai); return !x.bot && x.name === 'Ravi'; }, 10000, 'Ravi takes the AI seat');
  { const a = state(fb, code), moved = a.mv - b4.mv, was = b4.hands[aiIx], now = a.hands[aiIx];
    ok(a.phase === 'play' && a.round === b4.round, 'mid-round: the round goes on');
    ok(a.seats.map(x => x.sid).join() === b4.seats.map(x => x.sid).join() && a.seats.findIndex(x => x.sid === ai) === aiIx, 'the seat order is unchanged: Ravi sits where the AI sat', [b4.seats.map(x => x.sid), a.seats.map(x => x.sid)]);
    ok(a.scores.join() === b4.scores.join(), 'every score carries over, the AI seat’s points included', [b4.scores, a.scores]);
    ok(now.length > 0 && now.every(c => was.includes(c)) && was.length - now.length <= moved, 'Ravi gets the AI’s own hand (less any card it played just before)', { was, now, moved });
    ok(moved > 0 || a.turn === b4.turn, 'the turn is unchanged by the handover', [b4.turn, a.turn]); }
  await until(async () => (await rv.locator('#hand .cd').count()) === state(fb, code).hands[aiIx].length, 10000, 'Ravi’s phone shows that hand');
  ok(true, 'Ravi’s phone shows the AI’s hand');
  // Mira gets a new seat at the highest total, from the next deal
  const mi = await open(fb, 'player:Mira'); await mi.goto(ORIGIN + '/?t=' + code); await mi.fill('#nick', 'Mira');
  await until(async () => /Ask to join/.test(await txt(mi, '#hand')), 15000, 'Mira ask'); await click(mi, '#hand [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 10000, 'Mira’s ask'); await click(h, '#jbadge');
  await until(async () => /Mira/.test(await txt(h, '#joinpanel')), 5000, 'the join list'); await click(h, '#joinpanel [data-c=new]');
  await until(() => (state(fb, code).wait || []).some(w => w.name === 'Mira'), 10000, 'Mira waits');
  await until(async () => /seated when the next round/.test(await txt(mi, '#hand')), 10000, 'Mira told');
  const mvBefore = state(fb, code).mv; await playOut(fb, code, [h, k2, rv]); // Ravi must play his turns for the round to end
  ok(state(fb, code).mv > mvBefore && state(fb, code).seats[aiIx].k !== undefined && !state(fb, code).seats[aiIx].bot, 'the round plays out in turn order with Ravi in the seat');
  const after = state(fb, code), hi = Math.max(...after.scores);
  await click(h, '#go [data-a=deal]'); await until(() => state(fb, code).round === 2, 10000, 'round 2');
  const s2 = state(fb, code), mIx = s2.seats.findIndex(x => x.name === 'Mira');
  ok(mIx === 3 && s2.scores[mIx] === hi && s2.hands[mIx].length === 13, 'Mira seated at the next deal with the highest total', { scores: s2.scores, hi });
  // Tai asks and waits in the ✋ badge; the host ends the match: standings marked ended early, then everyone at 0 and Tai seated
  const ta = await open(fb, 'player:Tai'); await ta.goto(ORIGIN + '/?t=' + code); await ta.fill('#nick', 'Tai');
  await until(async () => /Ask to join/.test(await txt(ta, '#hand')), 15000, 'Tai ask'); await click(ta, '#hand [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 10000, 'Tai’s ask');
  await click(h, '#mid [data-a=endm]'); await click(h, '#mid [data-a=endm]');
  await until(() => (state(fb, code) || {}).mo, 10000, 'match ended');
  const e = state(fb, code);
  ok(e.mo.how === 'early' && e.mo.rows.length === 4 && !e.mo.rows.some(x => x.name === 'Tai') && e.phase === 'lobby', 'ended early, without Tai', e.mo);
  await sleep(1500);
  ok(/Match ended early · after \d+ rounds?/.test(await txt(k2, '#show')) && (await k2.isVisible('#show .pod')), 'players see the ended-early show with the podium (A.19)', await txt(k2, '#show'));
  await click(h, '[data-a=tolobby]'); await until(() => !state(fb, code).mo, 10000, 'back to lobby');
  const l = state(fb, code);
  ok(l.round === 0 && l.scores.every(x => x === 0) && l.seats.length === 5 && l.seats.some(x => x.name === 'Tai'), 'back to lobby: everyone at 0, Tai seated', l.scores);
  const pg = [h, k2, rv, mi, ta]; ok(pg.every(p => !p.errors.length), 'no page errors (seats)', pg.map(p => p.errors));
  for (const p of pg) await p.ctxClose();
};

// ---- Phase A.10: setup screen, custom length, ⚙ panels, remembered settings, update banner ----
S.settings = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha', true);
  ok(/Set up your table/.test(await txt(h, '#mid')) && !(await h.isVisible('#invite')), 'a new table starts on the setup screen, invite hidden');
  ok(/How long AI players wait/.test(await txt(h, '#mid')) && /Cards you can play glow/.test(await txt(h, '#mid')), 'setup explains each setting');
  ok((await h.locator('#mid [data-a=setupok]').count()) === 2 && /Add players/.test(await txt(h, '#mid .steps')), 'setup: two steps, Next at the top and the bottom (A.18)');
  const s0 = state(fb, code).set; ok(s0.hints === true && s0.len.t === 'pts' && s0.len.v === 50 && s0.timer === 30, 'first-time host gets the defaults: a points limit of 50', s0);
  ok(await h.$eval('#mid', el => { const secs = [...el.querySelectorAll('.sec')].map(x => x.textContent.trim()); const timer = [...el.querySelectorAll('[aria-label]')].findIndex(x => x.getAttribute('aria-label') === 'Turn timer'); return secs[secs.length - 1] === 'Table' && el.innerHTML.indexOf('Turn timer') < el.innerHTML.indexOf('tnrow') && timer !== null; }) && (await h.getAttribute('#mid .tnv', 'placeholder')) === 'e.g. Summer of 86', 'the Table section (name, watchers) comes last, after the turn timer; the name’s example is Summer of 86');
  const k = await join(fb, code, 'Kaka');
  ok(/Asha is setting up the table/.test(await txt(k, '#mid')), 'players see the host is setting up', await txt(k, '#mid'));
  // points limit: + steps by 25 (A.18), the estimate follows, typing is clamped
  await click(h, '#mid [data-a=lent][data-t=pts]'); await until(() => state(fb, code).set.len.t === 'pts', 5000, 'custom points');
  ok(state(fb, code).set.len.v === 50 && /≈ 3 rounds with 4 players/.test(await txt(h, '#mid .est')), 'points limit starts at 50 (≈ 4 rounds) with an estimate', await txt(h, '#mid .est'));
  for (let n = 0; n < 3; n++) await click(h, '#mid [data-a=lens][data-t=pts][data-d="1"]');
  await until(() => state(fb, code).set.len.v === 125, 5000, '125 after three taps');
  await h.fill('#mid .lenv[data-t=pts]', '273'); await h.press('#mid .lenv[data-t=pts]', 'Enter'); await until(() => state(fb, code).set.len.v === 273, 5000, 'typed 273');
  await click(h, '#mid [data-a=lens][data-t=pts][data-d="-1"]'); await until(() => state(fb, code).set.len.v === 250, 5000, '− from 273 lands on 250');
  await h.fill('#mid .lenv[data-t=pts]', '5000'); await h.press('#mid .lenv[data-t=pts]', 'Enter');
  await until(() => state(fb, code).set.len.v === 1000, 5000, 'clamped to 1000');
  ok(/≈ 86 rounds with 4 players/.test(await txt(h, '#mid .est')), 'estimate at 1000', await txt(h, '#mid .est'));
  // rounds: hold + to repeat; typing 0 gives 1
  await click(h, '#mid [data-a=lent][data-t=rounds]'); await until(() => state(fb, code).set.len.t === 'rounds', 5000, 'custom rounds'); ok(state(fb, code).set.len.v === 4, 'rounds start at 4', state(fb, code).set.len);
  const bx = await h.locator('#mid [data-a=lens][data-t=rounds][data-d="1"]').boundingBox(); await h.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await h.mouse.down(); await sleep(1300); await h.mouse.up();
  await until(() => state(fb, code).set.len.v >= 10, 5000, 'hold + repeats'); 
  await h.fill('#mid .lenv[data-t=rounds]', '0'); await h.press('#mid .lenv[data-t=rounds]', 'Enter'); await until(() => state(fb, code).set.len.v === 1, 5000, 'clamped to 1');
  // the stepper of a choice not picked picks it
  await click(h, '#mid [data-a=lens][data-t=pts][data-d="1"]'); await until(() => state(fb, code).set.len.t === 'pts', 5000, '+ on Points limit picks it');
  await click(h, '#mid [data-a=lent][data-t=open]'); await until(() => state(fb, code).set.len.t === 'open', 5000, 'open-ended');
  await h.screenshot({ path: path.join(OUT, 'settings-setup.png'), fullPage: true });
  // the other settings: switches and − value + (each button sends its neighbouring value)
  await click(h, '#mid [data-a=lent][data-t=pts]'); await h.fill('#mid .lenv[data-t=pts]', '150'); await h.press('#mid .lenv[data-t=pts]', 'Enter');
  await click(h, '#mid [data-a=set][data-f=hints][data-v="0"]'); await click(h, '#mid [data-a=set][data-f=timer][data-v="45"]');
  await until(() => { const o = state(fb, code).set; return o.len.v === 150 && o.hints === false && o.timer === 45; }, 5000, 'settings chosen');
  ok(!(await h.locator('#mid [data-f=ai]').count()) && /think time/.test(await txt(h, '#mid')), 'setup screen: no AI level, think time stays');
  ok(/≈ 11 rounds with 4 players/.test(await txt(h, '#mid .est')), 'estimate for 150', await txt(h, '#mid .est'));
  // the table's name (A.21): typed on the setup screen, cleaned by the host, shown in the lobby, the invite and the title
  await h.fill('#mid .tnv', '  Deo   family <b>tea</b>'); await h.press('#mid .tnv', 'Enter');
  await until(() => state(fb, code).tn === 'Deo family <b>tea</b>', 5000, 'table name stored, cleaned');
  // no players-per-table choice: a new table seats up to 8, as before A.21
  ok(state(fb, code).set.max === 8 && !(await h.locator('#mid [data-f=max]').count()), 'a new table seats 8; no Players stepper', state(fb, code).set);
  await click(h, '[data-a=setupok]'); await until(async () => (await h.locator('#mid .lobbyp').count()) > 0, 5000, 'lobby');
  ok(await inView(h, '#go [data-a=deal]') && await inView(h, '#go .b-share'), 'lobby: Deal and the invite on screen without scrolling (A.18)');
  ok(!(await h.isVisible('#invite')) && (await h.getAttribute('#go .b-share', 'href')).includes(encodeURIComponent('?t=' + code)), 'the bar has Deal and the WhatsApp invite; the invite box waits for the round');
  ok(!state(fb, code).setup, 'setup done');
  await until(async () => (await txt(k, '#mid .tname')) === 'Deo family <b>tea</b>' && (await k.title()) === 'Deo family <b>tea</b> · Badam 7', 5000, 'a player sees the name (as text) and the title');
  ok((await h.getAttribute('#go .b-share', 'href')).includes(encodeURIComponent('Badam 7 at Deo family <b>tea</b>! 🃏')), 'the WhatsApp invite names the table');
  await click(h, '#gear'); await h.fill('#setpanel .tnv', 'Deo family'); await h.press('#setpanel .tnv', 'Enter'); await click(h, '[data-a=gearx]');
  await until(async () => state(fb, code).tn === 'Deo family' && (await txt(k, '#mid .tname')) === 'Deo family', 5000, 'renamed in ⚙');
  await addAI(h, 'expert'); await addAI(h, 'easy'); await addAI(h, 'expert'); await until(() => state(fb, code).seats.length === 5, 5000, '5 seats');
  await until(async () => /Limit 150 · Hints off · AI: Easy, Hard · 45 s timer · “Deo family” · Watchers with the link/.test(await txt(k, '#mid .sum')), 5000, 'summary line for players');
  ok(/Limit 150 · Hints off · AI: Easy, Hard · 45 s timer · “Deo family” · Watchers with the link/.test(await txt(h, '#mid [data-a=setx]')) && !(await k.locator('#mid [data-a=setx]').count()), 'the folding Settings for the host only, with the summary');
  await click(h, '#mid [data-a=setx]'); ok(/≈ 10 rounds with 5 players/.test(await txt(h, '#mid .est')), 'estimate follows the player count', await txt(h, '#mid .est'));
  await click(h, '#mid [data-a=setx]'); ok(!(await h.locator('#mid .lens').count()), 'Settings folds again');
  await click(h, '#gear'); ok(!(await h.locator('#setpanel [data-f=max]').count()), 'no Players stepper in ⚙'); await click(h, '[data-a=gearx]');
  ok(/3–8 players/.test(await txt(h, '#mid .cue')), 'the host note gives 3–8 players', await txt(h, '#mid .cue'));
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=hintOv][data-v="1"]'); await until(() => state(fb, code).set.hintOv === true, 5000, 'players may change hints');
  await h.screenshot({ path: path.join(OUT, 'settings-host.png') }); await click(h, '[data-a=gearx]');
  // a player's own settings
  await click(k, '#gear'); await until(async () => /My settings/.test(await txt(k, '#setpanel')), 5000, 'player panel');
  ok(!(await k.locator('#setpanel [data-a=set]').count()), 'players see no table settings');
  await click(k, '#setpanel [data-a=myh][data-v="1"]'); if ((await k.getAttribute('#setpanel [data-a=mys]', 'aria-checked')) === 'true') await click(k, '#setpanel [data-a=mys]');
  if (await k.locator('#setpanel [data-a=myv]').count()) await click(k, '#setpanel [data-a=myv][data-v="0"]');
  const lsK = await k.evaluate(() => [localStorage.getItem('sl.hints'), localStorage.getItem('sl.bell'), localStorage.getItem('sl.vib')]);
  ok(lsK[0] === '1' && lsK[1] === '0' && (await k.textContent('#bell')) === '🔇', 'player turns own hints on and sound off', lsK);
  await k.screenshot({ path: path.join(OUT, 'settings-player.png') }); await click(k, '[data-a=gearx]');
  // during a round: pace settings and game length are locked, hints are not
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play', 5000, 'dealt');
  await click(h, '#gear');
  ok((await h.locator('#setpanel [data-f=timer][disabled]').count()) === 2 && (await h.locator('#setpanel [data-f=hints]:not([disabled])').count()) === 1 && /Change between rounds/.test(await txt(h, '#setpanel')), 'mid-round: timer locked, hints open');
  await click(h, '#setpanel [data-a=set][data-f=hints][data-v="1"]'); await until(() => state(fb, code).set.hints === true, 5000, 'hints changed mid-round');
  ok(!(await h.locator('[data-a=hs]').count()) && !(await k.locator('.hintb').count()), 'no more 💡 buttons'); await click(h, '[data-a=gearx]');
  // the host's choices are remembered for the next table; a newer release shows a banner between rounds only
  NEWER = 'A.99';
  await click(h, '[data-a=lobby]'); await until(() => state(fb, code).phase === 'lobby', 5000, 'stopped');
  const kp = k; await click(h, '[data-a=newtable]'); await click(h, '[data-a=newtable]');
  await until(() => new URL(h.url()).searchParams.get('t') !== code, 10000, 'new table'); const c2 = new URL(h.url()).searchParams.get('t');
  await until(() => { const s = state(fb, c2); return s && s.seats.length === 1; }, 15000, 'new table ready');
  const s2 = state(fb, c2).set; ok(s2.hints === true && s2.timer === 45 && s2.ai === 'hard' && s2.len.t === 'pts' && s2.len.v === 150 && s2.hintOv === true, 'new table starts with the host’s last settings', s2);
  ok(/Set up your table/.test(await txt(h, '#mid')), 'setup screen again for the new table');
  await until(async () => /New version available/.test(await txt(h, '#updb')), 10000, 'update banner');
  await click(h, '[data-a=setupok]');
  // Tai joins on the previous release's page. Right after a release that page is this version, so Tai's presence is
  // made to report an older one before the seat appears (the host redraws its banner when the seats change)
  const old = await open(fb, 'player:Tai'); await old.goto(ORIGIN + '/old.html?t=' + c2); await old.fill('#nick', 'Tai');
  await until(async () => (await old.locator('[data-a=join]').count()) > 0, 15000, 'join button');
  if (OLD_VER === VER) {
    const online = fb.get(`t/${c2}/online`) || {}, seated = state(fb, c2).seats.map(x => x.k), tai = Object.keys(online).find(k => !seated.includes(k)); // its nick is set on joining
    ok(!!tai, 'Tai is online before joining'); fb.put(`t/${c2}/online/${tai}/ver`, 'A.1');
  }
  await click(old, '[data-a=join]'); await until(() => state(fb, c2).seats.some(x => x.name === 'Tai'), 15000, 'Tai seated');
  await until(async () => /Tai is on an older page/.test(await txt(h, '#updb')), 10000, 'old page named');
  await h.screenshot({ path: path.join(OUT, 'settings-banner.png') });
  ok(await h.getAttribute('[data-a=ailvl][data-l=expert]', 'aria-checked') === 'true', 'last level picked is pre-selected on the new table');
  await addAI(h); await click(h, '[data-a=deal]'); await until(() => state(fb, c2).phase === 'play', 5000, 'dealt');
  await sleep(400); ok(!(await h.isVisible('#updb')), 'no banner mid-round');
  await click(h, '[data-a=lobby]'); await until(async () => await h.isVisible('#updb'), 5000, 'banner back between rounds');
  await click(h, '#updb [data-a=reload]'); await h.waitForURL(/v=A\.99/);
  await until(() => (fb.get(`t/${c2}/host`) || {}).k === state(fb, c2).seats[0].k, 30000, 'host back after reload');
  ok(/t=/.test(await txt(h, '#ilink')) && !/v=/.test(await txt(h, '#ilink')), 'invite link unchanged', await txt(h, '#ilink'));
  NEWER = '';
  // a brand-new phone gets the defaults
  const f = await open(fb, 'fresh'); await f.goto(ORIGIN + '/'); await f.fill('#nick', 'Mira'); await click(f, '[data-a=host]'); await f.waitForURL(/\?t=/);
  const c3 = new URL(f.url()).searchParams.get('t'); await until(() => state(fb, c3), 10000, 'fresh table');
  const s3 = state(fb, c3).set; ok(s3.hints === true && s3.len.t === 'pts' && s3.len.v === 50 && s3.timer === 30 && s3.ai === 'normal', 'a new phone starts with the defaults', s3);
  const pg = [h, kp, old, f]; ok(pg.every(p => !p.errors.length), 'no page errors (settings)', pg.map(p => p.errors));
  for (const p of pg) await p.ctxClose();
};

S.feedback = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  ok((await h.textContent('#fbb')).trim() === '📝 Feedback', 'the header button says Feedback, not a bare star', await h.textContent('#fbb'));
  await click(h, '#fbb'); ok(await h.isVisible('#fbpanel'), 'panel opens');
  ok(/Enjoying the app\?/.test(await txt(h, '#fbpanel')) && /Rate the app, not your score/.test(await txt(h, '#fbpanel')) && (await h.locator('#fbs button').count()) === 4, 'four-choice rating in the panel');
  await h.screenshot({ path: path.join(OUT, 'feedback-panel.png') });
  await click(h, '#fbsend'); ok(/rating/.test(await h.textContent('#toast')), 'asks for a rating first');
  ok(!fb.get('feedback'), 'nothing sent without a rating');
  await click(h, '#fbs [data-v="up"]');
  ok((await h.$$eval('#fbs button.on', b => b.map(x => x.dataset.v))).join() === 'up', 'one rating chosen');
  await h.fill('#fbm', 'Lovely <b>game</b> — more AI names please'); await h.fill('#fbn', 'Kaka');
  await click(h, '#fbsend');
  await until(() => fb.get('feedback'), 5000, 'feedback saved');
  const f = Object.values(fb.get('feedback'))[0];
  ok(f.q === 'up' && f.src === 'menu' && f.g === 'badam7' && f.rd === 0 && f.msg.startsWith('Lovely <b>') && f.name === 'Kaka' && f.code === code && f.v === VER && typeof f.at === 'number' && /^Mac · Chrome · \d+×\d+$/.test(f.dev) && f.r === undefined, 'feedback fields', f);
  await until(async () => !(await h.isVisible('#fbpanel')), 3000, 'panel closes'); ok(/Thank you/.test(await h.textContent('#toast')), 'thank-you toast');
  ok(await h.evaluate(() => localStorage.getItem('sl.fb.sent')) === '1', 'the phone remembers it gave feedback');
  // players cannot read or change feedback, or read stats
  const fid = Object.keys(fb.get('feedback'))[0];
  const tries = await h.evaluate(async fid => { const r = []; const db = firebase.database();
    for (const f of [() => db.ref('feedback').once('value'), () => db.ref('stats').once('value'), () => db.ref('t').once('value'), () => db.ref('feedback/' + fid).set(null), () => db.ref('feedback/' + fid + '/r').set(1), () => db.ref('feedback').push({ r: 9, msg: 'x', at: firebase.database.ServerValue.TIMESTAMP, v: 'A.6' })])
      r.push(await f().then(() => 'allowed', e => 'denied')); return r; }, fid);
  ok(tries.join() === 'denied,denied,denied,denied,denied,denied', 'players are refused', tries);
  // outside tap closes; landing page has no table code
  await click(h, '#fbb'); await h.mouse.click(200, 600); ok(!(await h.isVisible('#fbpanel')), 'outside tap closes');
  const l = await open(fb, 'landing'); await l.goto(ORIGIN + '/'); await click(l, '#fbb'); await click(l, '#fbs [data-v="love"]'); await click(l, '#fbsend');
  await until(() => Object.keys(fb.get('feedback') || {}).length === 2, 5000, 'second feedback');
  ok(Object.values(fb.get('feedback')).some(x => x.code === '' && x.q === 'love' && x.msg === undefined && x.g === undefined && x.rd === undefined), 'landing feedback: no table, no message, no game or rounds');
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
      recent: { state: st({ upd: T - 1.5 * D, round: 2, seats: [{ k: 'paaa1', name: 'Aaji' }, { k: 'pccc3', name: 'Tai' }, { k: 'bot2', name: 'Dada (AI)', bot: true }] }) },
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
  // A.17: opening admin archives and removes stale tables: old1 (abandoned 40 days) and old2 (no game, 50 days)
  await until(() => !fb.get('t/old1') && !fb.get('t/old2'), 10000, 'stale tables cleaned up on open');
  ok(!!fb.get('t/recent') && !!fb.get('t/live'), 'active and recent tables kept (recent: 36 h quiet, under the 48 h limit)');
  const arc1 = Object.values(fb.get('archive/old1') || {})[0], arc2 = Object.values(fb.get('archive/old2') || {})[0];
  ok(arc1 && arc1.s.why === 'cleanup' && arc1.s.rd === 5 && arc1.s.hu === 2 && arc1.s.ai === 1 && arc1.s.st === 'lobby' && Object.values(arc1.s.n).join() === 'Aaji,Mama,Kaka (AI)' && typeof arc1.at === 'number', 'old1 archived with its summary', arc1);
  ok(arc2 && arc2.s.st === 'nogame', 'old2 archived (it never had a game)', arc2);
  const b1 = fb.get('stats/bf/tables/old1');
  ok(b1 && b1.at === T - 41 * D && b1.last === T - 40 * D && b1.rounds === 5 && b1.humans === 2 && b1.ai === 1 && Object.values(b1.pids).join() === 'paaa1,pbbb2', 'stats of an old table are backfilled before it goes', b1);
  await until(async () => /archived and removed old1, old2|archived and removed old2, old1/.test(await a.textContent('#main')), 8000, 'cleanup report');
  ok(await a.$$eval('.fb p', p => p.some(x => x.textContent.includes('<script>'))), 'feedback text escaped');
  ok((await a.textContent('#main')).includes('1 table to add'), 'backfill count after cleanup', (await a.textContent('#main')).match(/Backfill.{0,120}/));
  await click(a, '[data-a=bf]');
  await until(() => fb.get('stats/bf/tables/recent'), 5000, 'backfilled');
  ok(!fb.get('stats/bf/tables/live'), 'tables already recorded are not backfilled');
  await a.waitForSelector('.tiles');
  const t2 = await a.$$eval('.tile', t => t.map(x => x.textContent));
  ok(t2.some(x => /^3tables/.test(x)) && t2.some(x => /^9rounds dealt \(7 backfilled\)/.test(x)) && t2.some(x => /^1tables active now/.test(x)), 'tiles after cleanup and backfill', t2);
  // the Tables panel: every table, its status and version
  const rowOf = async c => a.$eval(`#tables tr:has(a[href$="t=${c}"])`, r => [...r.cells].map(x => x.textContent.trim())).catch(() => null);
  const live = await rowOf('live'), rec = await rowOf('recent');
  ok(live && live[2] === '2 people + 1 AI' && live[3] === '0' && /in a round/.test(live[4]) && live[5] === '1' && live[8] === 'A.6', 'Tables: the live table', live);
  ok(rec && /in the lobby/.test(rec[4]) && rec[5] === '2' && /days ago|h ago/.test(rec[7]), 'Tables: the recent table', rec);
  // players: paaa1 is this device -> exclude it
  await click(a, '[data-a=me]'); await until(() => fb.get('admin/me/paaa1') === true, 5000, 'device excluded');
  await a.waitForSelector('.tiles'); const t3 = await a.$$eval('.tile', t => t.map(x => x.textContent));
  ok(t3.some(x => /^3players/.test(x)), 'players after excluding this device: pbbb2, pccc3, pddd4', t3);
  await a.screenshot({ path: path.join(OUT, 'admin-wide.png'), fullPage: true });
  // feedback: mark read, delete
  await click(a, '[data-a=read]'); await until(() => Object.keys(fb.get('admin/read') || {}).length === 1, 5000, 'marked read');
  await click(a, '.fb [data-a=del]'); await until(() => Object.keys(fb.get('feedback') || {}).length === 1, 5000, 'deleted');
  // close a table by hand: archived, live data gone, a "closed" marker left
  await click(a, `#tables tr:has(a[href$="t=recent"]) [data-a=tclose]`);
  await until(() => fb.get('t/recent/closed'), 5000, 'closed');
  ok(!fb.get('t/recent/state') && Object.keys(fb.get('t/recent')).join() === 'closed' && Object.values(fb.get('archive/recent')).some(x => x.s.why === 'closed'), 'closing: only the marker stays, the table is archived', fb.get('t/recent'));
  ok(fb.denied.length === 0, 'admin writes allowed', fb.denied.map(d => d.path));
  await a.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  await a.screenshot({ path: path.join(OUT, 'admin-phone.png'), fullPage: true });
  ok(!a.errors.length, 'no admin page errors', a.errors);
  // Day view (A.14): seeded tables with and without an event log
  { const D0 = new Date(); D0.setHours(10, 0, 0, 0); const t0 = D0.getTime(), M = 60000;
    const seats = [{ k: 'paaa1', name: 'Asha', m: { w: 1, rp: [13] } }, { k: 'pkkk2', name: 'Tai <b>x</b>', m: { w: 1, rp: [0] } }, { k: 'bot9', name: 'Aaji (AI)', bot: true, lvl: 'hard', m: { w: 0, rp: [20] } }];
    fb.put('t/daytbl', { state: st({ seats, scores: [20, 35, 50], phase: 'over', round: 3, fr: 3, host: 'Kaka', ownN: 'Asha', tn: 'Deo <b>fam</b>', upd: t0 + 120 * M, set: { hints: false, timer: 45, think: 2, len: { t: 'rounds', v: 3 } } }),
      log: { a: { e: 'host', name: 'X', why: 'claim', at: t0 - D }, b: { e: 'host', name: 'Asha', why: 'new', at: t0 }, c: { e: 'deal', r: 1, sd: false, s: ['Asha', 'Tai <b>x</b>', 'Aaji (AI)'], ai: 1, at: t0 + M },
        d: { e: 'round', r: 1, sd: false, ms: 600000, w: 'Tai <b>x</b>', n: ['Asha', 'Tai <b>x</b>', 'Aaji (AI)'], p: [13, 0, 20], t: [13, 0, 20], at: t0 + 11 * M },
        e: { e: 'host', name: 'Kaka', why: 'standin', at: t0 + 12 * M }, f: { e: 'host', name: 'Asha', why: 'back', at: t0 + 15 * M }, g: { e: 'match', how: 'won', len: { t: 'rounds', v: 3 }, fr: 3, champ: 'Aaji (AI)', bot: true, tb: '', at: t0 + 40 * M } } });
    fb.put('stats/tables/daytbl', { at: t0, v: 'A.14' });
    fb.put('stats/rounds/-Nday00000000000001', { dealt: { at: t0 + 180 * M, code: 'oldday', round: 1, n: 4, humans: 3, ai: 1, v: 'A.13' }, done: { at: t0 + 189 * M, ms: 540000, n: 4, humans: 3, ai: 1, aiWon: true, v: 'A.13' } });
    await click(a, '#refresh'); await until(async () => /daytbl/.test(await txt(a, '#dayv')), 8000, 'day view lists the table');
    const row = async c => a.$eval(`#dayv tr:has([data-c="${c}"])`, r => [...r.cells].map(x => x.textContent.trim()));
    const r1 = await row('daytbl'), tm = await a.evaluate(t => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), t0);
    ok(r1[1] === tm && r1[2] === '1 / 1' && /^3 \(2 people \+ 1 AI\)/.test(r1[3]) && /^10 min 00 s/.test(r1[4]) && r1[5] === '3 rounds · Aaji (AI) won' && r1[6] === '2', 'day row: created (local time), rounds, players, round time, match, host changes', r1);
    const r2 = await row('oldday'); ok(r2[2] === '1 / 1' && /^4 \(3 people \+ 1 AI\)/.test(r2[3]) && /^9 min 00 s/.test(r2[4]) && /not recorded/.test(r2[6]), 'older table: from stats, host changes not recorded', r2);
    await click(a, '#dayv [data-c=daytbl]'); const det = await txt(a, '#dayv #det');
    ok(/Host: Asha — started the table/.test(det) && /Host: Kaka — took over \(the creator’s phone went quiet\)/.test(det) && /Host: Asha — got the table back/.test(det) && !/Host: X/.test(det), 'timeline: host changes that day', det);
    ok(/Round 1 finished in 10 min 00 s — Tai <b>x<\/b> went out first/.test(det) && /Aaji \(AI\) \+20 \(20\)/.test(det) && /Match over: 3 rounds · Aaji \(AI\) is the champion · 3 rounds/.test(det), 'timeline: rounds with winner and points, match result', det);
    ok(/round 3 finished · host Kaka · started by Asha/.test(det) && /Hints off/.test(det) && /45 s timer/.test(det) && /AI · Hard/.test(det) && !(await a.locator('#dayv #det td b:text-is("x")').count()), 'current state, names escaped', det);
    ok(det.includes('“Deo <b>fam</b>”') && !(await a.locator('#dayv #det b b').count()), 'the table’s name (A.21), escaped', det);
    await a.screenshot({ path: path.join(OUT, 'admin-day.png'), fullPage: true });
    await click(a, '#dayv [data-c=oldday]'); ok(/an AI went out first/.test(await txt(a, '#dayv #det')) && /older page/.test(await txt(a, '#dayv #det')), 'older table: rounds from stats without names');
    ok(await a.getAttribute('#dayv [data-a=dnext]', 'disabled') !== null, 'no next day after today');
    const bars = a.locator('.dayb'), nb = await bars.count(); await bars.nth(nb - 2).click();
    const yk = await a.evaluate(() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });
    await until(async () => (await a.inputValue('#dsel')) === yk, 5000, 'chart bar opens that day'); ok(/daytbl/.test(await txt(a, '#dayv')), 'yesterday lists daytbl (its earlier host event)');
    await a.fill('#dsel', await a.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })); await a.dispatchEvent('#dsel', 'change');
    await until(async () => /oldday/.test(await txt(a, '#dayv')), 5000, 'date box picks a day');
    ok(!a.errors.length, 'no admin page errors (day view)', a.errors); }
  await click(a, '[data-a=out]'); await until(async () => /Sign in with Google/.test(await a.textContent('#main')), 5000, 'signed out'); ok(true, 'sign out');
  await a.ctxClose();
};

// A.23: admin's Reach, Connections, Bandwidth and Matches panels from seeded stats; the 80-connection warning; old
// samples folded into a daily peak on open; the developer-device mark, per browser
S.adminstats = async () => {
  const T = Date.now(), D = 864e5, SLOT = 300000, slot = t => Math.floor(t / SLOT);
  const st = o => JSON.stringify({ phase: 'lobby', seats: [], round: 0, upd: T - 60000, ...o });
  const oldSlot = slot(T - 100 * D);
  const fb = new FakeFB({
    t: {
      handoff: { state: st({ seats: [{ k: 'pkaka', name: 'Kaka' }, { k: 'pdev1', name: 'Nikhil' }], owner: 'pdev1', host: 'Kaka' }), host: { k: 'pkaka', at: T - 3000 }, online: { pkaka: { nick: 'Kaka', v: 2, at: T } } },
      summer: { state: st({ seats: [{ k: 'pfriend', name: 'Ravi' }], tn: 'Summer <b>86</b>' }), host: { k: 'pfriend', at: T - 3000 }, online: { pfriend: { nick: 'Ravi', v: 2, at: T }, pother: { nick: 'Watcher', v: 2, at: T } } },
    },
    admin: { me: { pdev1: true } },
    stats: {
      tables: {
        mine: { at: T - 600e3, v: 'A.23', h: 'pdev1' },
        handoff: { at: T - 500e3, v: 'A.23', h: 'pdev1' },   // created by a developer device, now hosted by Kaka: still (a)
        withme: { at: T - 400e3, v: 'A.23', h: 'pkaka' },    // (b)
        summer: { at: T - 300e3, v: 'A.23', h: 'pfriend' },  // (c), named
        older: { at: T - 200e3, v: 'A.22' },                 // unknown
      },
      seen: { mine: { pdev1: T }, handoff: { pdev1: T, pkaka: T }, withme: { pkaka: T, pdev1: T }, summer: { pfriend: T, pother: T } },
      conc: { [slot(T - 3600e3)]: { mine: { n: 40, at: T }, summer: { n: 45, at: T } }, [oldSlot]: { mine: { n: 6, at: T - 100 * D } } },
      rounds: {
        '-Nbandwidth000000001': { dealt: { at: T - 3000e3, code: 'summer', round: 1, n: 3, humans: 2, ai: 1, v: 'A.23' }, done: { at: T - 2400e3, ms: 600000, n: 3, humans: 2, ai: 1, aiWon: false, v: 'A.23', w: 300, kb: 1500, dl: 3000, chat: 300 } },
        '-Nbandwidth000000002': { dealt: { at: T - 2000e3, code: 'summer', round: 2, n: 3, humans: 2, ai: 1, v: 'A.23' }, done: { at: T - 1400e3, ms: 600000, n: 3, humans: 2, ai: 1, aiWon: true, v: 'A.23', w: 200, kb: 1000, dl: 2000, chat: 0 } },
      },
      matches: {
        '-Nmatch0000000000001': { start: { at: T - 3000e3, code: 'summer', len: 'pts', lv: 50, n: 3, humans: 2, ai: 1, v: 'A.23' }, end: { at: T - 1400e3, how: 'won', rd: 2, bot: true, tb: '', v: 'A.23' } },
        '-Nmatch0000000000002': { start: { at: T - 3000e3, code: 'mine', len: 'open', lv: 0, n: 3, humans: 3, ai: 0, v: 'A.23' } },
      },
    },
  });
  const a = await open(fb, 'admin', { user: { email: ADMIN }, pid: 'pnew1', viewport: { width: 1200, height: 900 } });
  a.on('dialog', d => d.accept());
  await a.goto(ORIGIN + '/admin.html'); await click(a, '[data-a=in]'); await a.waitForSelector('#reach');
  // compaction on open: the 100-day-old slot becomes a day's peak; recent samples stay
  await until(() => !fb.get('stats/conc/' + oldSlot), 8000, 'old samples folded');
  ok(Object.values(fb.get('stats/peaks') || {}).join() === '6' && !!fb.get('stats/conc/' + slot(T - 3600e3)), 'A.23: samples older than 90 days are folded into one peak per day; recent ones kept', [fb.get('stats/peaks'), Object.keys(fb.get('stats/conc') || {})]);
  await a.waitForSelector('#reach');
  // Reach
  const reachRow = await a.$eval('#reach table.reach tbody tr', r => [...r.cells].map(x => x.textContent.trim()));
  ok(reachRow.slice(1).join() === '2,1,1,1,50%,25%', 'A.23 Reach: this week 2 (a) (incl. the handed-off table), 1 (b), 1 (c), 1 unknown; shares of the 4 with a known creator: (b)+(c) 50%, (c) 25%', reachRow);
  const outc = await a.$$eval('#reach table.outc tbody tr', rows => rows.map(r => [...r.cells].map(x => x.textContent.trim())));
  ok(outc.length === 1 && /^summer/.test(outc[0][0]) && /Summer <b>86<\/b>/.test(outc[0][0]) && outc[0][1] === '2' && outc[0][2] === '2', 'A.23 Reach: the (c) table is listed with its name (escaped), phones and rounds', outc);
  ok((await a.locator('#reach b:text("86")').count()) === 0, 'A.23: the table name is text, not markup');
  ok(/phones get reset, devices are shared, and a phone first seen after its table was cleaned up is missed/.test(await txt(a, '#reachnote')), 'A.23 Reach: the estimates disclaimer');
  ok(/Known circle \(second view\)/.test(await txt(a, '#reach')), 'A.23 Reach: the known circle as a second view');
  // Connections: 85 at once an hour ago (40 + 45) -> the warning; 3 phones online now
  ok(/Warning: 85 of 100 connections at the busiest moment of the last 30 days/.test(await txt(a, '#conns .cwarn')), 'A.23 Connections: the warning at 80 and over', await txt(a, '#conns'));
  ok((await txt(a, '#connnow')) === '3' && /phones at tables now, of 100 allowed/.test(await txt(a, '#conns')), 'A.23 Connections: phones at tables now', await txt(a, '#conns'));
  // Bandwidth and matches
  ok(/median 2\.9 MB, 90th percentile 2\.9 MB, over 2 measured rounds/.test(await txt(a, '#bandw')) && /Chat and reactions: 6% of the downloads/.test(await txt(a, '#bandw')) && /An estimate/.test(await txt(a, '#bandw')), 'A.23 Bandwidth: per round, chat share, labelled an estimate', await txt(a, '#bandw'));
  const mt = await a.$$eval('#matches .tile', t => t.map(x => x.textContent));
  ok(mt[0] === '2started' && mt[1] === '1played to a champion' && mt[3].startsWith('1without an end') && mt[5].startsWith('0 · 1champions') && /points limit 1 \(1 at the 50 default\), rounds 0, open-ended 1/.test(await txt(a, '#matches')), 'A.23 Matches: tiles and lengths', mt);
  // the developer-device mark, per browser
  ok(/this browser isn’t marked/.test(await txt(a, '#devdev')) && /kept per browser/.test(await txt(a, '#devdev')) && /mark each browser you use/.test(await txt(a, '#devdev')), 'A.23: the developer-device label says the mark is per browser', await txt(a, '#devdev'));
  await click(a, '#devdev [data-a=me]'); await until(() => fb.get('admin/me/pnew1') === true, 5000, 'marked');
  await until(async () => /is marked as a developer device/.test(await txt(a, '#devdev')), 5000, 'label follows');
  ok(/2 developer devices marked/.test(await txt(a, '#devdev')) && /Unmark this browser/.test(await txt(a, '#devdev')), 'A.23: marked, with the count', await txt(a, '#devdev'));
  await a.screenshot({ path: path.join(OUT, 'admin-a23.png'), fullPage: true });
  await a.setViewportSize({ width: 390, height: 844 }); await sleep(300);
  ok(await a.evaluate(() => document.documentElement.scrollWidth <= 390 + 1), 'A.23 panels fit a 390 px phone (tables scroll inside)', await a.evaluate(() => document.documentElement.scrollWidth));
  await a.screenshot({ path: path.join(OUT, 'admin-a23-phone.png'), fullPage: true });
  ok(fb.denied.length === 0, 'A.23 admin writes allowed', fb.denied.map(d => d.path));
  ok(!a.errors.length, 'no admin page errors (A.23 panels)', a.errors); await a.ctxClose();
};
S.mixed = async () => { // both directions: a previous-release host with two new players, then a new host with two previous-release players
  const fb = new FakeFB({});
  const react = async (from, code, e) => { await click(from, `#emo [data-e="${e}"]`); await until(() => (state(fb, code).rxs || []).some(r => r.e === e), 8000, 'reaction ' + e + ' reaches the host'); };
  { const { h, code } = await startTable(fb, '/old.html', 'Old host'); const p = await join(fb, code, 'New player'), q = await join(fb, code, 'New player 2');
    await click(h, '[data-a=bot]'); await click(h, '#gear'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=gearx]'); await sleep(500); await click(h, '[data-a=deal]');
    await until(() => state(fb, code).phase === 'play', 8000, 'dealt'); await react(p, code, '😂');
    // A.25: a new player's phrase under an old host: stored as text (no id, no sender), shown at the sender's seat by name
    await click(p, '#phrases [data-q=wah]');
    await until(() => (state(fb, code).chat || []).some(m => m.t === 'Wah!' && m.w === 'New player'), 8000, 'a phrase reaches the old host');
    { const pSeat = state(fb, code).seats.findIndex(s => s.name === 'New player');
      await until(async () => /New player:? ?Wah!/.test((await txt(q, '#chatlog')).replace(/\s+/g, ' ')) && (await q.$eval('#chatlog p:last-child', e => getComputedStyle(e).getPropertyValue('--pc').trim())) === (await q.$eval(`.chip[data-p="${pSeat}"]`, e => getComputedStyle(e).getPropertyValue('--pc').trim())), 8000, 'the phrase in the chat section, in the sender’s colour (by name), under an old host'); ok(true, `old host (${OLD_VER}): a new page shows a phrase in the sender’s colour`); }
    await playOut(fb, code, [h, p, q]);
    { const R = Object.values(fb.get('stats/rounds') || {}); ok(R.length === 1 && R[0].done && R[0].dealt.v === OLD_VER && R[0].dealt.humans === 3, `old host (${OLD_VER}) + 2 new players: round played and recorded`, R); }
    // feedback (A.16) works for a new player under an old host: the round-end link opens the panel, as source "round"
    await until(async () => (await p.locator('#mid .fblink [data-a=fb]').count()) === 1, 30000, 'round-end Feedback link under the old host');
    await click(p, '#mid .fblink [data-a=fb]'); await click(p, '#fbs [data-v="up"]'); await click(p, '#fbsend');
    await until(() => Object.values(fb.get('feedback') || {}).some(x => x.src === 'round'), 8000, 'feedback from the round-end link');
    ok(Object.values(fb.get('feedback')).find(x => x.src === 'round').rd === 1, 'old host + new player: round-end feedback saved with its round count');
    ok(![h, p, q].some(x => x.errors.length), 'old host + new players: no errors', [h, p, q].map(x => x.errors)); for (const x of [h, p, q]) await x.ctxClose(); }
  { const { h, code } = await startTable(fb, '/', 'New host'); const p = await join(fb, code, 'Old player', '/old.html'), q = await join(fb, code, 'Old player 2', '/old.html');
    await addAI(h, 'expert'); await until(() => state(fb, code).seats.length === 4, 5000, 'Hard AI added');
    await click(h, '#gear'); await h.fill('#setpanel .tnv', 'Deo family'); await h.press('#setpanel .tnv', 'Enter'); await click(h, '[data-a=gearx]'); await until(() => state(fb, code).tn === 'Deo family', 5000, 'named table (A.21) with old players');
    await until(async () => /AI · Hard/.test(await txt(p, '#mid .seats')), 8000, 'an old player sees the Hard AI (expert) as Hard');
    ok(/AI · Hard/.test(await txt(h, '#mid .seats')), 'the new host sees it as Hard');
    await click(h, '#gear'); await click(h, '[data-a=set][data-f=think][data-v="1"]'); await click(h, '[data-a=gearx]'); await sleep(500); await click(h, '[data-a=deal]');
    await until(() => state(fb, code).phase === 'play', 8000, 'dealt'); await react(q, code, '🙏');
    // A.25: an old player's message under a new host is stored with its sender; the new host shows it at the seat, the
    // other old player as before; a phrase from the new host shows as text on the old pages
    // the old page's chat: A.24's panel (💬, then #bubbles at the top), or A.25's section under the hand
    const oldHasSection = !!(await p.$('#chatsec')), oldChat = oldHasSection ? '#chatlog' : '#bubbles';
    await click(p, oldHasSection ? '#chatsec .ctype' : '#chatb'); await p.fill('#msg', 'hello from old'); await p.press('#msg', 'Enter');
    await until(() => (state(fb, code).chat || []).some(m => m.t === 'hello from old' && m.k), 8000, 'an old player’s message, with its sender');
    { const pSeat = state(fb, code).seats.findIndex(s => s.name === 'Old player');
      await until(async () => /hello from old/.test(await txt(h, '#chatlog')) && (await h.$eval('#chatlog p:last-child', e => getComputedStyle(e).getPropertyValue('--pc').trim())) === (await h.$eval(`.chip[data-p="${pSeat}"]`, e => getComputedStyle(e).getPropertyValue('--pc').trim())), 8000, 'the new host shows it in the sender’s colour'); }
    await until(async () => /hello from old/.test(await txt(q, oldChat)), 8000, 'the other old player sees it');
    await click(h, '#phrases [data-q=gg]');
    await until(async () => /Good game 🙏/.test(await txt(p, oldChat)), 8000, 'an old player sees a new phrase as text'); ok(true, `new host + old players (${OLD_VER}): chat both ways`);
    await playOut(fb, code, [h, p, q]);
    const R = Object.values(fb.get('stats/rounds') || {});
    ok(R.length === 2 && R.every(r => r.done) && R.some(r => r.dealt.v === VER && r.dealt.humans === 3), `new host + 2 old players (${OLD_VER}): round played and recorded`, R);
    await until(async () => (await h.locator('#mid .fblink [data-a=fb]').count()) === 1, 30000, 'the new host gets the round-end link');
    await click(p, '#fbb'); ok(await p.isVisible('#fbpanel'), 'an old player still has its own feedback panel');
    ok(![h, p, q].some(x => x.errors.length), 'new host + old players: no errors', [h, p, q].map(x => x.errors)); for (const x of [h, p, q]) await x.ctxClose(); }
  // A.20: an older host at a table with an Expert AI (made by a newer host) plays it as Hard and keeps the marker
  { const code = 'oldexp', m = (w, rp) => ({ w, rp });
    const st = { ...seedState({ round: 1, fr: 0, scores: [0, 0, 0], m: [[0, []], [0, []], [0, []]], len: { t: 'open' },
      rows: { S: [1, 11], H: [2, 13], C: [1, 12], D: [1, 13] }, hands: [['12S', '1H'], ['13S'], ['13C']] }), turn: 0 };
    st.seats[0] = { ...st.seats[0], lvl: 'hard', lvx: 'expert' }; st.set = { ...st.set, ai: 'hard', aix: 'expert', max: 5, wch: 'none', wcr: false, wnt: false }; Object.assign(st, { tn: 'Deo family', mut: ['pzzz1'], jn: ['pzzz2'] }); // A.21 fields too
    fb.put(`t/${code}/state`, JSON.stringify(st));
    const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/old.html?t=' + code);
    const k = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + '/?t=' + code);
    await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'the old page hosts');
    await playOut(fb, code, [h, k]);
    const e = state(fb, code);
    ok(e.phase === 'over' && e.seats[0].lvl === 'hard' && e.seats[0].lvx === 'expert' && e.set.aix === 'expert', `old host (${OLD_VER}) plays an Expert seat as Hard and keeps the marker`, [e.seats[0], e.set]);
    ok(e.tn === 'Deo family' && e.set.max === 5 && e.set.wch === 'none' && e.set.wcr === false && e.set.wnt === false && (e.mut || []).join() === 'pzzz1' && (e.jn || []).join() === 'pzzz2', `old host (${OLD_VER}) keeps the A.21 fields`, [e.tn, e.set, e.mut, e.jn]);
    ok(![h, k].some(x => x.errors.length), 'old host + Expert seat: no errors', [h, k].map(x => x.errors)); await h.ctxClose(); await k.ctxClose(); }
  // A.20: a new host at a table where an older host added a plain Hard AI (lvl hard, no marker) plays it as the public
  // Hard (the expert style; tests/expert-fidelity.js checks the mapping) and leaves the seat's stored level alone
  { const code = 'newhard';
    const st = { ...seedState({ round: 1, fr: 0, scores: [0, 0, 0], m: [[0, []], [0, []], [0, []]], len: { t: 'open' },
      rows: { S: [1, 11], H: [2, 13], C: [1, 12], D: [1, 13] }, hands: [['12S', '1H'], ['13S'], ['13C']] }), turn: 0 };
    st.seats[0] = { ...st.seats[0], lvl: 'hard' }; delete st.seats[0].lvx; st.set = { ...st.set, ai: 'hard' }; delete st.set.aix;
    fb.put(`t/${code}/state`, JSON.stringify(st));
    const h = await open(fb, 'host:Asha', { pid: P.A, ls: { 'sl.nick': 'Asha', ['sl.host.' + code]: '1' } }); await h.goto(ORIGIN + '/?t=' + code);
    const k = await open(fb, 'player:Kaka', { pid: P.K, ls: { 'sl.nick': 'Kaka' } }); await k.goto(ORIGIN + '/old.html?t=' + code);
    await until(() => (fb.get(`t/${code}/host`) || {}).k === P.A, 15000, 'the new page hosts');
    await playOut(fb, code, [h, k]);
    const e = state(fb, code);
    ok(e.phase === 'over' && e.seats[0].lvl === 'hard' && !e.seats[0].lvx, `new host plays a plain Hard seat (from ${OLD_VER}) and keeps its stored level`, e.seats[0]);
    ok(![h, k].some(x => x.errors.length), 'new host + plain Hard seat: no errors', [h, k].map(x => x.errors)); await h.ctxClose(); await k.ctxClose(); }
  ok(statDenied(fb).length === 0, 'mixed: no refused writes', statDenied(fb).map(d => d.path));
};

// A.20: Expert's decision time in Chrome with the CPU slowed down (4× and 6×: nearer a phone's speed than this Mac's),
// with the real 250 ms budget. Seeded positions at 3–5 players, played part-way at random; reports mean / p95 / max
// and how often time ran out (Hard plays then). Fails only on an error, an illegal card, or Hard filling in for over
// 5% of the moves at 4×.
// A.25: chat (as redesigned 2026-12-18). The newest message in a line at the top (the sender's colour, by playerId or,
// from an older host, by name; 👀 for a watcher) for 4–7 s; the chat section right under the hand (about 3 messages
// in view, the points after it; under the Players card in the lobby; not on the setup screen); the table, two rows of
// cards and the emoji line fit as in A.24; the unread count; the phrases (sent with their id); typing mode with a
// stubbed visualViewport (the table fits above the input at 3/5/8 players on 375×667 and 430×932, Send keeps the
// focus, my turn shows the warning, Play now keeps the draft, the round's show closes it, 💬 reopens it); the line off
// in ⚙. A made-up host holds the lease: the test writes the states.
const CHAT_NAMES = ['Asha', 'Kaka', 'Aaji (AI)', 'Mavshi', 'Rohan', 'Tai', 'Dada (AI)', 'Priya'];
const CHAT_PIDS = [PIDS.A, PIDS.K, 'bot2', 'pmav3', 'proh4', 'ptai5', 'bot6', 'ppri7'];
function chatTable(n, o = {}) {
  const rows = { S: [1, 13], H: [2, 12], D: [3, 11], C: [4, 10] }; // the S pile is full: the pile at its tallest
  const down = c => { const r = +c.slice(0, -1), s = c.slice(-1); return r >= rows[s][0] && r <= rows[s][1]; };
  const left = []; for (const s of ['S', 'H', 'D', 'C']) for (let r = 1; r <= 13; r++) if (!down(r + s)) left.push(r + s);
  const hands = Array.from({ length: n }, () => []); left.forEach((c, i) => hands[i % n].push(c));
  const seats = CHAT_NAMES.slice(0, n).map((name, i) => ({ k: CHAT_PIDS[i], name, sid: 's' + i, m: { w: 0, rp: [] }, ...(/AI/.test(name) ? { bot: true, lvl: 'hard' } : {}) }));
  return screenState({ phase: 'play', round: 2, fr: 1, seats, hands, rows, scores: seats.map((_, i) => 10 + i), turn: 1, first: false, mv: 40, hist: [{ i: 1, c: '10C' }], last: { i: 1, c: '10C' }, lastBy: { C: 1 }, ...o });
}
const LONG_TEXT = 'Thank you, thank you, I would like to thank my cards, my lucky chair, Aaji for the chai and everyone who passed on the sevens';
function chatMessages(n, at) {
  const list = [{ w: 'Asha', t: 'Hello from me', k: PIDS.A, at }, { w: 'Kaka', t: LONG_TEXT, at: at + 1 }]; // Kaka's has no k: an older host's message, matched by name
  if (n >= 5) list.push({ w: 'Mavshi', t: 'Shabbas!', k: 'pmav3', q: 'shabbas', at: at + 2 }, { w: 'Rohan', t: 'Wah!', k: 'proh4', q: 'wah', at: at + 3 });
  list.push({ w: 'Nikhil', t: 'go Aaji, go!', k: 'pwat9', at: at + 9 }); // a watcher, last
  return list;
}
const fakeViewport = () => { // a visualViewport the test controls: window.__kb(px) opens a keyboard that high
  const viewport = new EventTarget(); let keyboard = 0;
  Object.defineProperty(viewport, 'height', { get: () => innerHeight - keyboard }); Object.defineProperty(viewport, 'width', { get: () => innerWidth }); viewport.offsetTop = 0;
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
  window.__kb = px => { keyboard = px; viewport.dispatchEvent(new Event('resize')); };
};
const boxes = (page, sel) => page.$$eval(sel, els => els.map(e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, p: e.dataset.p, text: e.textContent }; }));
const overlaps = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5;
const acts = (fb, code) => Object.values(fb.get(`t/${code}/acts`) || {});
const pcOf = (page, sel) => page.$eval(sel, e => getComputedStyle(e).getPropertyValue('--pc').trim());
S.chat = async () => {
  const fb = new FakeFB({});
  const PHONES = { se: { width: 375, height: 667 }, big: { width: 430, height: 932 } };
  const put = (code, st) => fb.put(`t/${code}/state`, JSON.stringify(st));
  const opened = async (code, viewport, extra = {}) => {
    const a = await open(fb, 'Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0' }, clock: T0, viewport, init: fakeViewport, ...extra });
    await a.goto(ORIGIN + '/?t=' + code); await advanceUntil(a, async () => (await a.locator('#hand .cd').count()) > 0, 20000, 'hand'); return a;
  };
  // the line at the top and the section under the hand, at 3, 5 and 8 players on a small and a large phone; typing
  // mode on each
  for (const n of [3, 5, 8]) for (const [phone, viewport] of Object.entries(PHONES)) {
    const code = `chat${n}${phone}`, where = `${n} players, ${phone}`; fb.put(`t/${code}/host`, phantom); put(code, chatTable(n));
    const a = await opened(code, viewport);
    let sent = chatMessages(n, T0 + 5000); put(code, chatTable(n, { chat: sent, mv: 41 })); await advance(a, 1000);
    ok(/👀 Nikhil: go Aaji, go!/.test(await txt(a, '#chatline')) && await a.isVisible('#chatline'), `chat ${where}: a watcher’s message in the line at the top`, await txt(a, '#chatline'));
    { // a message from every seat: a bubble at each, overlapping only its seat's ring, never a cards-left box
      await a.evaluate(() => document.querySelector('.felt').scrollIntoView({ block: 'start' }));
      let more = sent; for (let i = 0; i < n; i++) { more = more.concat([{ w: CHAT_NAMES[i], t: i % 2 ? LONG_TEXT : "hi " + i, k: CHAT_PIDS[i], at: T0 + 6000 + i }]); put(code, chatTable(n, { chat: more, mv: 50 + i })); await advance(a, 150); }
      const bubs = await boxes(a, '#cbubs .cb'), chips = await boxes(a, '.chip'), counts = await boxes(a, '.chip .cnt'), felt = (await boxes(a, '.felt'))[0];
      const near = bubs.every(b => { const c = chips.find(x => x.p === b.p); const mid = (c.l + c.r) / 2; return c && b.l <= mid + 1 && b.r >= mid - 1 && (Math.abs(b.t - c.b) <= 6 || Math.abs(b.b - c.t) <= 6); });
      ok(bubs.length === n && near && bubs.every(b => b.l >= felt.l && b.r <= felt.r && b.h < 50), `chat ${where}: a bubble at each seat, touching it, inside the table, at most 2 lines`, { n: bubs.length, near, felt: [felt.l, felt.r], bubs: bubs.map(b => [b.p, b.l, b.t, b.r, b.b].map(Math.round)), chips: chips.map(c => [c.p, c.l, c.t, c.r, c.b].map(Math.round)) });
      ok(!bubs.some(b => counts.some(c => overlaps(b, c))) && !/hi 0|Thank you/.test(await txt(a, '#chatline')), `chat ${where}: no bubble covers a cards-left box; seated players not in the line`, bubs.flatMap(b => counts.filter(c => overlaps(b, c)).map(c => ({ bub: b.p, b: [b.l, b.t, b.r, b.b].map(Math.round), cnt: [c.l, c.t, c.r, c.b].map(Math.round) }))).concat([{ line: await a.isVisible('#chatline') }]));
      await a.screenshot({ path: path.join(OUT, `chat-bubbles-${n}p-${phone}.png`) });
      await advance(a, 9500); ok((await a.locator('#cbubs .cb').count()) === 0, `chat ${where}: the bubbles go`);
      sent = more;
    }
    const sec = (await boxes(a, '#chatsec'))[0], me = (await boxes(a, '#me'))[0], pts = (await boxes(a, '#pts'))[0];
    ok(sec.t >= me.b - 1 && sec.t - me.b < 20 && pts.t >= sec.b - 1, `chat ${where}: the chat section right under the hand, the points after it`, { me, sec, pts });
    const log = await a.$eval('#chatlog', e => ({ lines: e.children.length, client: e.clientHeight, scrolled: e.scrollHeight - e.scrollTop - e.clientHeight, last: e.lastElementChild.getBoundingClientRect().bottom - e.getBoundingClientRect().bottom }));
    ok(log.lines === sent.length && log.client > 55 && log.client < 100 && log.scrolled < 2 && log.last <= 1, `chat ${where}: about three messages in view, the newest at the bottom`, log);
    ok(await pcOf(a, '#chatlog p[data-i="1"]') === await pcOf(a, '.chip[data-p="1"]') && /^You:/.test(await txt(a, '#chatlog p[data-i="0"]')) && /go Aaji/.test(await txt(a, '#chatlog p.w')), `chat ${where}: the sender’s seat colour (by name from an older host), mine as You, the watcher marked`);
    await a.$eval('#chatsec', e => e.scrollIntoView({ block: 'end' })); await advance(a, 200);
    await a.screenshot({ path: path.join(OUT, `chat-${n}p-${phone}.png`) });
    // typing mode: the table fits above the input, the newest message just above it
    await click(a, '#chatsec .ctype');
    const keyboard = phone === 'se' ? 260 : 336; await a.evaluate(px => window.__kb(px), keyboard); await advance(a, 300);
    put(code, chatTable(n, { chat: sent = sent.concat([{ w: 'Kaka', t: 'bubble while typing', k: PIDS.K, at: T0 + 30000 }]), mv: 70 })); await advance(a, 300);
    put(code, chatTable(n, { chat: sent.concat([{ w: 'Nikhil', t: 'while you type', k: 'pwat9', at: T0 + 30001 }]), mv: 71 })); await advance(a, 500);
    const bar = (await boxes(a, '#chatbar'))[0], felt = (await boxes(a, '.felt'))[0], chips = await boxes(a, '.chip'), line = (await boxes(a, '#chatline'))[0];
    ok(await a.evaluate(() => document.body.classList.contains('typing') && document.activeElement.id === 'msg'), `chat typing ${where}: typing mode, the input focused`);
    ok(Math.abs(bar.b - (viewport.height - keyboard)) < 1 && felt.b <= bar.t && felt.t >= 0 && chips.length === n && chips.every(c => c.t >= 0 && c.b <= bar.t), `chat typing ${where}: the input on the keyboard, the table and every seat above it`, { bar, felt });
    { const bub = (await boxes(a, '#cbubs .cb[data-p="1"]'))[0]; ok(bub && bub.t >= felt.t && bub.b <= felt.b && /bubble while typing/.test(bub.text), `chat typing ${where}: a seat's bubble shows on the fitted table`, { bub, felt }); }
    ok(!(await a.isVisible('#hand')) && !(await a.isVisible('#chatsec')) && line.t >= felt.b - 0.5 && line.b <= bar.t + 0.5 && /while you type/.test(line.text), `chat typing ${where}: the hand hidden, the newest message between the table and the input`, { line, felt, bar });
    await a.screenshot({ path: path.join(OUT, `chat-typing-${n}p-${phone}.png`) });
    ok(!a.errors.length, `chat ${where}: no page errors`, a.errors); await a.ctxClose();
  }
  // the round fits as in A.24: with the table at the top, the table, two rows of cards and the emoji line
  const dealt = (n, mine) => { const deck = []; for (const s of 'SHDC') for (let r = 1; r <= 13; r++) if (r !== 7) deck.push(r + s);
    const t = chatTable(n, { rows: { S: [7, 7], H: [7, 7], D: [7, 7], C: [7, 7] }, turn: 0 }); t.hands = Array.from({ length: n }, (_, i) => i ? deck.slice(0, 5) : deck.slice(0, mine)); return t; };
  for (const [w, hgt] of [[360, 640], [375, 667], [360, 740], [390, 844], [412, 915], [430, 932]]) {
    const fcode = `fit${w}`; fb.put(`t/${fcode}/host`, phantom); put(fcode, dealt(4, 13));
    const f = await opened(fcode, { width: w, height: hgt }); await advance(f, 1500);
    const m = await f.evaluate(() => { document.querySelector('.felt').scrollIntoView({ block: 'start' }); const emo = document.querySelector('#emo').getBoundingClientRect();
      const els = [...document.querySelectorAll('#hand .cd')], tops = [...new Set(els.map(c => c.offsetTop))].sort((x, y) => x - y); // layout rows: playable cards bob up
      const twoRows = Math.max(...els.filter(c => c.offsetTop <= tops[Math.min(1, tops.length - 1)]).map(c => c.getBoundingClientRect().bottom));
      return { over: Math.round(twoRows - emo.top), rows: tops.length, pile: Math.round(document.querySelector('#board').getBoundingClientRect().width), room: Math.round(document.querySelector('.felt').getBoundingClientRect().width) }; });
    ok(m.over <= 0 && m.pile >= Math.min(460, m.room - 20), `chat fit ${w}×${hgt}: the table (pile ${m.pile} px, full width), two rows of cards and the emoji line fit`, m);
    ok(!f.errors.length, `chat fit ${w}×${hgt}: no page errors`, f.errors); await f.ctxClose();
  }
  // going to the game view on a phone too short for the table and every row of a full hand: it scrolls a little
  // further, so the top of every row shows above the emoji line
  { const rcode = 'chatrows'; fb.put(`t/${rcode}/host`, phantom); put(rcode, { ...dealt(4, 13), turn: 1 });
    const r = await opened(rcode, { width: 320, height: 568 }, { rm: true }); await advance(r, 1500);
    await r.evaluate(() => scrollTo(0, 0)); put(rcode, { ...dealt(4, 13), turn: 0, mv: 41 }); await advance(r, 4000);
    const m = await r.evaluate(() => { const emo = document.querySelector('#emo').getBoundingClientRect().top, hand = document.querySelector('#hand'), cards = [...hand.querySelectorAll('.cd')];
      const tops = cards.map(c => c.offsetTop), last = hand.getBoundingClientRect().top + Math.max(...tops) - Math.min(...tops);
      return { rows: new Set(tops).size, peek: Math.round(emo - last), felt: Math.round(document.querySelector('.felt').getBoundingClientRect().top), y: scrollY, max: document.documentElement.scrollHeight - innerHeight, emo, handTop: hand.getBoundingClientRect().top, tops }; });
    ok(m.rows >= 2 && m.peek >= 35 && m.felt < 48, 'game view on a short phone: every row of the hand shows (the table a little higher)', m);
    ok(!r.errors.length, 'game view rows: no page errors', r.errors); await r.ctxClose(); }
  // the flow on a small phone: the count, the line and 💬 lead to the section, phrases, a long message, typing
  const code = 'chatflow'; fb.put(`t/${code}/host`, phantom); put(code, chatTable(5));
  const a = await opened(code, PHONES.se, { rm: true }); // reduced motion: scrolling is instant under the frozen clock
  await a.evaluate(() => document.querySelector('.felt').scrollIntoView({ block: 'start' })); await advance(a, 300);
  let chat = chatMessages(5, T0 + 5000); put(code, chatTable(5, { chat, mv: 41 })); await advance(a, 500);
  ok(await txt(a, '#unread') === String(chat.length), 'chat: messages out of view count on 💬', await txt(a, '#unread'));
  await click(a, '#chatline'); await advance(a, 800);
  { const sec = (await boxes(a, '#chatsec'))[0]; ok(sec.t >= 0 && sec.b <= 668 && await txt(a, '#unread') === '', 'chat: a tap on the line goes to the chat section and clears the count', sec); }
  await a.evaluate(() => document.querySelector('.felt').scrollIntoView({ block: 'start' })); await advance(a, 300);
  put(code, chatTable(5, { chat: chat = chat.concat([{ w: 'Kaka', t: 'short', k: PIDS.K, at: T0 + 20000 }]), mv: 42 })); await advance(a, 300);
  ok(await txt(a, '#unread') === '1', 'chat: a new message counts again', await txt(a, '#unread'));
  const kakaBub = '#cbubs .cb[data-p="1"]';
  await advance(a, 4500); ok(await a.isVisible(kakaBub), 'chat: a short message stays in its bubble for 5 s'); await advance(a, 1000); ok((await a.locator(kakaBub).count()) === 0, '… and then goes');
  put(code, chatTable(5, { chat: chat = chat.concat([{ w: 'Kaka', t: LONG_TEXT, k: PIDS.K, at: T0 + 30000 }]), mv: 43 })); await advance(a, 8500);
  ok(await a.isVisible(kakaBub), 'chat: a long message stays longer'); await advance(a, 1000); ok((await a.locator(kakaBub).count()) === 0, '… up to 9 s');
  await click(a, '#chatb'); await advance(a, 800);
  ok(await txt(a, '#unread') === '' && (await boxes(a, '#chatsec'))[0].b <= 668, 'chat: 💬 goes to the chat section and clears the count');
  const phrases = await a.$$eval('#phrases [data-a=phrase]', els => els.map(e => [e.dataset.q, e.textContent, Math.round(e.getBoundingClientRect().height), e.offsetTop]));
  ok(phrases.length === 8 && phrases[7][0] === 'sevens' && /Who’s sitting on the 7s\?/.test(phrases[7][1]) && phrases.every(p => p[2] >= 44 && p[3] === phrases[0][3]), 'chat: the 8 phrases in one row (the game’s own last), 44 px each', phrases);
  await click(a, '#phrases [data-q=sevens]'); await advance(a, 300);
  ok(acts(fb, code).some(x => x.t === 'ch' && x.d.q === 'sevens' && x.d.text === 'Who’s sitting on the 7s?'), 'chat: a phrase is sent with its id and its text', acts(fb, code));
  { const last = '#chatlog p:last-child', before = (await boxes(a, last))[0].h; await click(a, last); await advance(a, 200); const after = (await boxes(a, last))[0].h;
    ok(after > before + 5, 'chat: a tap shows a long message whole', [before, after]); }
  // typing: Enter and Send keep the keyboard; my turn shows the warning; Play now keeps the draft; 💬 reopens it
  await click(a, '#chatsec .ctype'); await a.evaluate(() => window.__kb(260)); await advance(a, 200);
  await a.keyboard.type('quick one'); await a.keyboard.press('Enter'); await advance(a, 200);
  await a.keyboard.type('and another'); await click(a, '#chatsend'); await advance(a, 200);
  const typed = acts(fb, code).filter(x => x.t === 'ch').map(x => x.d.text);
  ok(typed.includes('quick one') && typed.includes('and another') && await a.evaluate(() => document.body.classList.contains('typing') && document.activeElement.id === 'msg'), 'chat: Enter and Send send, and the keyboard stays', typed);
  put(code, chatTable(5, { chat, turn: 0, mv: 44 })); await advance(a, 1500);
  { const warn = (await boxes(a, '#turnwarn'))[0], felt = (await boxes(a, '.felt'))[0];
    ok(await a.evaluate(() => document.body.classList.contains('typing') && document.activeElement.id === 'msg') && /your turn/.test(await txt(a, '#turnwarn')) && felt.b <= warn.t + 0.5, 'chat: my turn while typing: the keyboard stays, a warning above the input, the table above it', { warn, felt }); }
  await a.keyboard.type('before I play'); await a.keyboard.press('Enter'); await advance(a, 200);
  ok(acts(fb, code).some(x => x.t === 'ch' && x.d.text === 'before I play') && await a.evaluate(() => !document.body.classList.contains('typing')), 'chat: a message still goes out on my turn, and the keyboard closes');
  await click(a, '#chatsec .ctype'); await advance(a, 200); await a.keyboard.type('my draft'); await click(a, '#turnwarn [data-a=chatplay]'); await advance(a, 300);
  ok(await a.evaluate(() => !document.body.classList.contains('typing') && document.activeElement.id !== 'msg') && await a.inputValue('#msg') === 'my draft' && await a.isVisible('#hand'), 'chat: Play now: back to the hand, the draft kept');
  // the game view (the table at the top, as after a deal): only my turn, a deal, Play now and Send on my turn go there
  const feltOff = () => a.evaluate(() => Math.round(document.querySelector('.felt').getBoundingClientRect().top - parseFloat(getComputedStyle(document.querySelector('.felt')).scrollMarginTop)));
  ok(Math.abs(await feltOff()) <= 2, 'game view: Play now goes back to the table at the top', await feltOff());
  await click(a, '#chatb'); await advance(a, 200);
  ok(await a.evaluate(() => document.body.classList.contains('typing')) && await a.isVisible('#turnwarn') && await a.inputValue('#msg') === 'my draft', 'chat: 💬 reopens typing with the draft (with the warning on my turn)');
  put(code, chatTable(5, { chat, turn: 2, mv: 45 })); await advance(a, 1500);
  ok(await a.isHidden('#turnwarn') && await a.evaluate(() => document.body.classList.contains('typing')), 'chat: my turn over: the warning goes, typing goes on');
  await a.mouse.click(200, 20); await advance(a, 200);
  ok(await a.evaluate(() => !document.body.classList.contains('typing')), 'chat: a tap outside the input closes typing mode');
  { // nothing else moves the page in a round: scrolled to show the chat a little, the hand losing a row, moves and
    // messages leave it where it is; my turn goes back to the game view
    const many = ['1H', '3H', '13H', '1D', '2D', '12D', '13D', '1C', '2C', '3C', '11C', '12C'];
    const mine = (cards, o) => { const st = chatTable(5, o); st.hands[0] = cards; return st; };
    const top = () => a.evaluate(() => Math.round(document.querySelector('.felt').getBoundingClientRect().top));
    put(code, mine(many, { chat, turn: 1, mv: 60 })); await advance(a, 1500);
    await a.evaluate(() => document.querySelector('.felt').scrollIntoView({ block: 'start' })); await a.mouse.move(200, 400); await a.mouse.wheel(0, 150); await advance(a, 500);
    const before = await top(), rows = () => a.evaluate(() => new Set([...document.querySelectorAll('#hand .cd')].map(c => c.offsetTop)).size), rowsBefore = await rows();
    put(code, mine(many.slice(0, 4), { chat: chat = chat.concat([{ w: 'Kaka', t: 'a move and a message', k: PIDS.K, at: T0 + 35000 }]), turn: 2, mv: 61 })); await advance(a, 2500);
    put(code, mine(many.slice(0, 4), { chat, turn: 3, mv: 62 })); await advance(a, 2500);
    ok(rowsBefore === 2 && await rows() === 1 && Math.abs((await top()) - before) <= 1, 'game view: scrolled down a little, the hand losing a row, moves and messages don’t move the page', [rowsBefore, await rows(), before, await top()]);
    put(code, mine(many.slice(0, 4), { chat, turn: 0, mv: 63 })); await advance(a, 4000); // the last move's animation, then the turn
    ok(Math.abs(await feltOff()) <= 2, 'game view: my turn goes back to the table at the top', await feltOff());
    // Send on my turn: the message goes, the keyboard closes, back to the game view (the draft was the message)
    await a.evaluate(() => scrollBy(0, 200)); await advance(a, 200);
    await click(a, '#chatb'); await advance(a, 200); await a.keyboard.type(' now'); await a.keyboard.press('Enter'); await advance(a, 300);
    ok(acts(fb, code).some(x => x.t === 'ch' && x.d.text === 'my draft now') && await a.evaluate(() => !document.body.classList.contains('typing')) && Math.abs(await feltOff()) <= 2, 'game view: Send on my turn sends, closes the keyboard and goes back to the table', await feltOff());
    await a.evaluate(() => { document.getElementById('msg').value = 'my draft'; }); // the draft the steps below expect
    put(code, mine(many.slice(0, 4), { chat, turn: 2, mv: 64 })); await advance(a, 1500);
  }
  // the line off in ⚙: messages still reach the section and the count
  await click(a, '#gear'); await click(a, '#setpanel [data-a=myb]'); await click(a, '[data-a=gearx]'); await a.evaluate(() => document.querySelector('.felt').scrollIntoView({ block: 'start' })); await advance(a, 300);
  put(code, chatTable(5, { chat: chat = chat.concat([{ w: 'Kaka', t: 'line off', k: PIDS.K, at: T0 + 40000 }]), turn: 2, mv: 66 })); await advance(a, 300);
  ok(await a.isVisible('#chatline') && /line off/.test(await txt(a, '#chatline')) && (await a.locator('#cbubs .cb').count()) === 0 && /line off/.test(await txt(a, '#chatlog')) && await txt(a, '#unread') === '1', 'chat: bubbles off: the message in the line at the top, in the section and counted');
  // the round's show closes typing mode, keeping the draft
  await click(a, '#chatb'); await advance(a, 200); ok(await a.evaluate(() => document.body.classList.contains('typing')), 'chat: typing again (the draft waits)');
  { const end = chatTable(5, { chat, turn: 2, mv: 67 }); end.hands[1] = []; put(code, { ...end, phase: 'over', winner: 1, lastPts: end.hands.map(h => h.length), fr: 2 }); }
  await advanceUntil(a, async () => await a.isVisible('#show'), 15000, 'the round’s show');
  ok(await a.evaluate(() => !document.body.classList.contains('typing')) && await a.inputValue('#msg') === 'my draft', 'chat: the round’s show closes typing mode and keeps the draft');
  ok(!a.errors.length, 'chat flow: no page errors', a.errors); await a.ctxClose();
  // the lobby: under the Players card; the host's setup screen: none
  const lcode = 'chatlobby'; fb.put(`t/${lcode}/host`, phantom); put(lcode, screenState({ chat: [{ w: 'Kaka', t: 'see you soon', k: PIDS.K, at: T0 }] }));
  const l = await open(fb, 'Asha', { pid: PIDS.A, ls: { 'sl.nick': 'Asha', 'sl.bell': '0' }, clock: T0 });
  await l.goto(ORIGIN + '/?t=' + lcode); await advanceUntil(l, async () => (await l.locator('#mid .seats').count()) > 0, 20000, 'lobby');
  { const mid = (await boxes(l, '#mid'))[0], sec = (await boxes(l, '#chatsec'))[0]; ok(sec.t >= mid.b - 1 && /see you soon/.test(await txt(l, '#chatlog')), 'chat: in the lobby, the section under the Players card', { mid, sec }); }
  put(lcode, screenState({ setup: true, chat: [] })); await advance(l, 1000);
  ok(await l.isHidden('#chatsec'), 'chat: no section on the setup screen');
  ok(!l.errors.length, 'chat lobby: no page errors', l.errors); await l.ctxClose();
};
// A.21: who's watching (the 👀 chip and its popup), and a table with no watchers
S.watchers = async () => {
  const fb = new FakeFB({});
  const { h, code } = await startTable(fb, '/', 'Asha');
  const k = await join(fb, code, 'Kaka');
  await addAI(h); await until(() => state(fb, code).seats.length === 3, 5000, '3 seated');
  ok(await h.isHidden('#wchip') && await k.isHidden('#wchip'), 'no 👀 chip while nobody watches');
  const r = await open(fb, 'watcher:Rohan', { pid: 'prohan01', ls: { 'sl.nick': 'Rohan' } }); await r.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await txt(h, '#wchip')) === '👀 1' && (await txt(k, '#wchip')) === '👀 1', 10000, 'the host and a player see 👀 1');
  ok(!/Rohan/.test(await txt(h, '#mid')) && !/Rohan/.test(await txt(k, '#mid')), 'watcher names take no space in the lobby');
  await click(k, '#wchip'); await until(async () => /Watching \(1\)/.test(await txt(k, '#watchpanel')) && /Rohan/.test(await txt(k, '#watchpanel')), 5000, 'the popup names Rohan');
  await k.screenshot({ path: path.join(OUT, 'watchers-popup.png') });
  await click(k, '#watchpanel [data-a=watchx]'); ok(await k.isHidden('#watchpanel'), 'the popup closes');
  { const box = await k.$eval('#wchip', el => { const r = el.getBoundingClientRect(), a = getComputedStyle(el, '::after'); return { h: r.height - 2 * parseFloat(a.top), w: r.width - 2 * parseFloat(a.left) }; });
    ok(box.h >= 44 && box.w >= 44, 'the 👀 chip has a 44 px tap area', box); }
  // watchers: No. The watcher's chat is dropped, and once dealt they see a players-only card instead of the game
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=wch][data-v="1"]'); await until(() => state(fb, code).set.wch === 'none', 5000, 'watchers off'); await click(h, '[data-a=gearx]');
  const rohan = Object.keys(fb.get(`t/${code}/online`) || {}).find(pid => !state(fb, code).seats.some(x => x.k === pid));
  const sneak = async text => { fb.put(`t/${code}/acts/zz${Date.now()}`, { k: rohan, t: 'ch', d: { text }, nick: 'Rohan' }); await sleep(1500); return (state(fb, code).chat || []).some(m => m.t === text); }; // a page can always write to the queue
  await until(async () => await r.isHidden('#emo'), 5000, 'no emoji bar for the watcher');
  ok(!(await sneak('hello from Rohan')), 'a watcher’s chat is dropped when watchers are off');
  await click(h, '[data-a=deal]'); await until(() => state(fb, code).phase === 'play', 8000, 'dealt');
  await until(async () => /This table is for players only/.test(await txt(r, '#mid')), 8000, 'players-only card');
  ok(!(await r.isVisible('.felt')) && !(await r.isVisible('#hand')) && await k.isVisible('.felt'), 'the watcher sees no game; players do');
  await r.screenshot({ path: path.join(OUT, 'watchers-none.png') });
  // watchers back on (with the link): the game shows again, and their chat gets through
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=wch][data-v="0"]'); await until(() => state(fb, code).set.wch === 'link', 5000, 'watchers on'); await click(h, '[data-a=gearx]');
  await until(async () => await r.isVisible('.felt'), 8000, 'the watcher sees the game again');
  await click(r, '#chatsec .ctype'); await r.fill('#msg', 'hi again'); await r.press('#msg', 'Enter');
  await until(() => (state(fb, code).chat || []).some(m => m.t === 'hi again' && m.w === 'Rohan'), 8000, 'a watcher’s chat gets through with watchers on');
  // the host's popup (A.21): watchers' chat off, then on; then mute and unmute Rohan
  await click(h, '#wchip'); await until(async () => /Watchers can chat and react/.test(await txt(h, '#watchpanel')), 5000, 'the host’s popup has the chat switch');
  ok(/Rohan/.test(await txt(h, '#watchpanel')) && (await h.locator('#watchpanel [data-a=mute]').count()) === 1, 'the host’s popup: Rohan with a Mute button');
  await h.screenshot({ path: path.join(OUT, 'watchers-host-popup.png') });
  { const sizes = await h.$$eval('#watchpanel button', els => els.map(e => [e.textContent, Math.round(e.getBoundingClientRect().height)]));
    ok(sizes.every(([, height]) => height >= 44), 'the popup’s buttons are 44 px tall', sizes); }
  await click(h, '#watchpanel [data-f=wcr]'); await until(() => state(fb, code).set.wcr === false, 5000, 'watchers’ chat off');
  await until(async () => await r.isHidden('#emo') && /Chat is for the players/.test(await txt(r, '#toast')), 5000, 'the watcher loses the chat, and is told');
  ok(!(await sneak('chat off')), 'with watchers’ chat off, a watcher’s chat is dropped');
  await click(h, '#watchpanel [data-f=wcr]'); await until(() => state(fb, code).set.wcr === true, 5000, 'watchers’ chat on');
  await click(h, '#watchpanel [data-a=mute]'); await until(() => (state(fb, code).mut || []).includes(rohan), 5000, 'Rohan muted');
  await until(async () => await r.isHidden('#emo') && /The host muted you/.test(await txt(r, '#toast')), 5000, 'Rohan is told he is muted');
  ok(!(await sneak('muted')) && /Rohan 🔇/.test(await txt(h, '#watchpanel')), 'a muted watcher’s chat is dropped; the host sees 🔇');
  await click(h, '#watchpanel [data-a=mute]'); await until(() => !(state(fb, code).mut || []).includes(rohan), 5000, 'Rohan unmuted');
  await until(async () => await r.isVisible('#emo'), 5000, 'Rohan has the emoji bar again'); ok(await sneak('unmuted'), 'an unmuted watcher’s chat gets through');
  await click(h, '#watchpanel [data-a=watchx]');
  // join asks (A.21) never interrupt the host: the ✋ badge and its list. With watchers = No each person asks once per
  // table, and the host gets at most one quiet toast per round
  await h.evaluate(() => { const t = document.getElementById('notice'); t.dataset.asked = '0'; new MutationObserver(() => { if (/Someone asked to join/.test(t.textContent)) t.dataset.asked = String(+t.dataset.asked + 1); }).observe(t, { childList: true, characterData: true, subtree: true }); });
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=wch][data-v="1"]'); await until(() => state(fb, code).set.wch === 'none', 5000, 'watchers off again'); await click(h, '[data-a=gearx]');
  await until(async () => /Ask to join/.test(await txt(r, '#mid')), 8000, 'the players-only card offers Ask to join'); await click(r, '#mid [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 8000, 'the host’s ✋ badge');
  ok(await h.isHidden('#ask') && (await h.getAttribute('#notice', 'data-asked')) === '1', 'no popup; one quiet notice', await h.getAttribute('#notice', 'data-asked'));
  { const anim = () => h.$eval('#jbadge', el => getComputedStyle(el).animationName);
    ok((await anim()) === 'askpulse', 'the ✋ badge pulses while an ask waits', await anim());
    await h.emulateMedia({ reducedMotion: 'reduce' }); ok((await anim()) === 'none', 'reduced motion: no pulse, a steady ring', await anim()); await h.emulateMedia({ reducedMotion: 'no-preference' }); }
  ok(/Asked to join: waiting for the host/.test(await txt(r, '#mid')), 'Rohan sees he asked');
  const p2 = await open(fb, 'watcher:Priya', { pid: 'ppriya01', ls: { 'sl.nick': 'Priya' } }); await p2.goto(ORIGIN + '/?t=' + code);
  await until(async () => /Ask to join/.test(await txt(p2, '#mid')), 8000, 'Priya’s card'); await click(p2, '#mid [data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 2 want to join', 8000, '✋ 2');
  await sleep(500); ok((await h.getAttribute('#notice', 'data-asked')) === '1', 'a second ask in the same round: no second notice');
  await r.ctxClose(); await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 10000, 'Rohan leaves: his ask expires');
  const r2 = await open(fb, 'watcher:Rohan2', { pid: 'prohan01', ls: { 'sl.nick': 'Rohan' } }); await r2.goto(ORIGIN + '/?t=' + code);
  await until(async () => /You’ve asked to join this table/.test(await txt(r2, '#mid')), 10000, 'back again: no second ask');
  ok(!(await r2.locator('#mid [data-a=join]').count()) && !(state(fb, code).asks || []).some(q => q.k === 'prohan01'), 'once per table: no Ask button, no new ask');
  await click(h, '#jbadge'); await until(async () => /Priya/.test(await txt(h, '#joinpanel')), 5000, 'the join list');
  await h.screenshot({ path: path.join(OUT, 'watchers-join-list.png') });
  { const sizes = await h.$$eval('#joinpanel button', els => els.map(e => [e.textContent, Math.round(e.getBoundingClientRect().height)]));
    ok(sizes.every(([, height]) => height >= 44), 'the join list’s buttons are 44 px tall', sizes); }
  const aaji = state(fb, code).seats.find(x => x.bot).sid; await click(h, `#joinpanel [data-c="seat:${aaji}"]`);
  await until(() => { const x = state(fb, code).seats.find(x => x.sid === aaji); return x.k === 'ppriya01' && !x.bot; }, 8000, 'Priya takes the AI’s seat');
  await until(async () => await h.isHidden('#jbadge') && await p2.isVisible('.felt'), 8000, 'badge gone; Priya plays and sees the game');
  ok(true, 'the host hands an AI seat to someone who asked');
  // mid-match with plenty of open seats (3 seated, 5 free): an ask gets an open seat from the next round. A stored seat
  // limit (early A.21 builds wrote 3–8) is ignored: every table seats up to 8
  ok(await h.evaluate(async () => { const url = performance.getEntriesByType('resource').map(e => e.name).find(n => /engine\/match\.js/.test(n)); const m = await import(url); return [3, 4, 8, undefined].every(max => m.seatLimit({ settings: { maxPlayers: max } }) === 8); }), 'a stored seat limit is ignored: 8 seats');
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=wch][data-v="0"]'); await until(() => state(fb, code).set.wch === 'link', 5000, 'watchers on (with the link)'); await click(h, '[data-a=gearx]');
  ok(state(fb, code).phase === 'play' && state(fb, code).seats.length === 3, 'mid-round, 3 seated');
  const m = await open(fb, 'watcher:Mira', { pid: 'pmira001', ls: { 'sl.nick': 'Mira' } }); await m.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await m.locator('[data-a=join]').count()) > 0, 10000, 'Mira can ask to join mid-match'); await click(m, '[data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 8000, 'the ✋ badge for Mira');
  ok(await h.isHidden('#ask'), 'no popup for an ask mid-match');
  await click(h, '#jbadge'); await until(async () => /Mira/.test(await txt(h, '#joinpanel')), 5000, 'Mira in the join list');
  ok(/Open seat.*from the next round/.test(await txt(h, '#joinpanel')) && !(await h.locator('#joinpanel [data-c^="seat:"]').count()), 'an open seat from the next round (no AI seat left to give)', await txt(h, '#joinpanel'));
  await click(h, '#joinpanel [data-c=new]');
  await until(() => (state(fb, code).wait || []).some(x => x.k === 'pmira001'), 8000, 'Mira waits for the next deal');
  await until(async () => await h.isHidden('#jbadge') && !(state(fb, code).asks || []).length, 8000, 'the badge clears');
  ok(state(fb, code).seats.length === 3, 'the round goes on with 3');
  // an ask the host ignores: it stays in the badge while the asker is here; they leave, come back, and can ask again
  const n1 = await open(fb, 'watcher:Neel', { pid: 'pneel001', ls: { 'sl.nick': 'Neel' } }); await n1.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await n1.locator('[data-a=join]').count()) > 0, 10000, 'Neel can ask'); await click(n1, '[data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 8000, 'Neel in the badge');
  await sleep(3000); ok(await h.isHidden('#ask') && (await txt(h, '#jbadge')) === '✋ 1 wants to join' && /Asked to join: waiting for the host/.test(await txt(n1, 'body')), 'ignored: no popup, the ask waits, Neel is told');
  ok(await n1.isVisible('.felt') && !(await n1.locator('#hand .cd').count()), 'Neel watches meanwhile (the felt, no hand)');
  await n1.ctxClose(); await until(async () => await h.isHidden('#jbadge'), 10000, 'Neel leaves: the ask expires');
  const n2 = await open(fb, 'watcher:Neel2', { pid: 'pneel001', ls: { 'sl.nick': 'Neel' } }); await n2.goto(ORIGIN + '/?t=' + code);
  await until(async () => (await n2.locator('[data-a=join]').count()) > 0, 10000, 'back again, Neel can ask again (watchers with the link)'); await click(n2, '[data-a=join]');
  await until(async () => (await txt(h, '#jbadge')) === '✋ 1 wants to join', 8000, 'Neel’s new ask in the badge'); ok(await h.isHidden('#ask'), 'still no popup');
  await n2.ctxClose();
  ok(![h, k, r2, p2, m].some(x => x.errors.length), 'watchers: no page errors', [h, k, r2, p2, m].map(x => x.errors));
  for (const x of [h, k, r2, p2, m]) await x.ctxClose();
};

// A.21: the join alert (a soft chime and one 35 ms buzz) fires once for a burst of joins, only on the host's phone for
// watchers, and not at all for watchers once the host turns watcher notices off. Counted in the page: navigator.vibrate
// calls with the join pattern, and oscillators starting at the chime's first note (659 Hz).
S.alerts = async () => {
  const fb = new FakeFB({});
  const counting = () => {
    window.__buzz = 0; window.__chime = 0;
    navigator.vibrate = p => { if (p === 35) window.__buzz++; return true; };
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...a) { if (Math.round(this.frequency.value) === 659) window.__chime++; return start.apply(this, a); };
  };
  const counts = async p => p.evaluate(() => [window.__buzz, window.__chime]);
  const h = await open(fb, 'host:Asha', { init: counting }); await h.goto(ORIGIN + '/'); await h.fill('#nick', 'Asha'); await click(h, '[data-a=host]');
  await h.waitForURL(/\?t=/); const code = new URL(h.url()).searchParams.get('t');
  await until(async () => (await h.locator('[data-a=setupok]').count()) > 0, 10000, 'setup'); await click(h, '[data-a=setupok]');
  await addAI(h); await until(() => state(fb, code).seats.length === 2, 5000, 'AI added');
  const k = await open(fb, 'player:Kaka', { init: counting }); await k.goto(ORIGIN + '/?t=' + code); await k.fill('#nick', 'Kaka');
  await until(async () => (await k.locator('[data-a=join]').count()) > 0, 15000, 'join button'); await click(k, '[data-a=join]');
  await until(() => state(fb, code).seats.length === 3, 10000, 'Kaka seated');
  await until(async () => /Kaka joined/.test(await txt(h, '#notice')), 6000, 'the host sees "Kaka joined"');
  await sleep(1000); const h0 = await counts(h), k0 = await counts(k);
  ok(h0[0] === 1 && k0[0] === 0, 'a new player: one alert on the host, none on the joiner’s own phone', [h0, k0]);
  await sleep(10500); // past the 10 s gap
  // a burst: three watchers within a second → one notice everywhere, one alert, on the host only
  const ws = await Promise.all(['Rohan', 'Priya', 'Mira'].map(async n => { const w = await open(fb, 'watcher:' + n, { ls: { 'sl.nick': n } }); await w.goto(ORIGIN + '/?t=' + code); return w; }));
  await until(async () => /3 people are watching 👀/.test(await txt(h, '#notice')) && /3 people are watching 👀/.test(await txt(k, '#notice')), 10000, 'one grouped notice for the burst');
  await sleep(4000); const h1 = await counts(h), k1 = await counts(k);
  ok(h1[0] - h0[0] === 1 && k1[0] - k0[0] === 0, 'a burst of three watchers: one alert on the host, none on a player', [h1, k1]);
  ok(h1[1] - h0[1] <= 1, 'at most one chime for the burst (none where audio is still locked)', h1[1] - h0[1]);
  // watcher notices off: nothing on the host for more watchers
  await click(h, '#gear'); await click(h, '#setpanel [data-a=set][data-f=wnt][data-v="0"]'); await until(() => state(fb, code).set.wnt === false, 5000, 'watcher notices off'); await click(h, '[data-a=gearx]');
  await sleep(10500);
  const more = await Promise.all(['Tai', 'Ravi'].map(async n => { const w = await open(fb, 'watcher:' + n, { ls: { 'sl.nick': n } }); await w.goto(ORIGIN + '/?t=' + code); return w; }));
  await until(async () => (await txt(h, '#wchip')) === '👀 5', 10000, '5 watching'); await sleep(4000);
  const h2 = await counts(h);
  ok(h2[0] === h1[0] && h2[1] === h1[1] && !/watching/.test(await txt(h, '#notice.show')), 'watcher notices off: no alert, no notice for two more watchers', h2);
  // a watcher takes a seat: a player joined, which still alerts everyone (players' notices stay on)
  await click(ws[0], '[data-a=join]'); await until(() => state(fb, code).seats.length === 4, 10000, 'Rohan seated');
  await until(async () => /Rohan joined/.test(await txt(k, '#notice')), 6000, 'Kaka sees "Rohan joined"');
  await sleep(1000); const k3 = await counts(k);
  ok(k3[0] - k1[0] === 1, 'a new player alerts the other players too', k3);
  const pages = [h, k, ...ws, ...more]; ok(pages.every(p => !p.errors.length), 'alerts: no page errors', pages.map(p => p.errors));
  for (const p of pages) await p.ctxClose();
};

S.expertcpu = async () => {
  const fb = new FakeFB({}); const pg = await open(fb, 'expert-cpu'); await pg.goto(ORIGIN + '/index.html');
  const cdp = await pg.context().newCDPSession(pg);
  for (const rate of [1, 4, 6]) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    const r = await pg.evaluate(async ver => {
      const E = await import('/js/games/badam7/expert.js?v=' + ver), P = await import('/js/games/badam7/expert-policy.js?v=' + ver);
      const out = { 3: [], 4: [], 5: [] }; let fallbacks = 0, illegal = 0;
      for (let seed = 1, done = 0; done < 150; seed++) {
        const rnd = P.seededRandom(seed), n = 3 + (seed % 3), deck = [...Array(52).keys()];
        for (let i = 51; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        const hands = [...Array(n)].map(() => []); deck.forEach((c, i) => hands[i % n].push(c));
        const lo = [0, 0, 0, 0], hi = [0, 0, 0, 0], hist = [], decl = {}; let first = true, turn = hands.findIndex(h => h.includes(P.OPENING)), pos = null;
        const stopAfter = Math.floor(rnd() * 70);
        for (let step = 0; step < 400 && !pos; step++) {
          const legal = P.legalOf(hands[turn], lo, hi, first, []);
          if (step >= stopAfter && legal.length >= 2) { pos = { turn }; break; }
          if (legal.length) { const c = legal[Math.floor(rnd() * legal.length)]; hands[turn].splice(hands[turn].indexOf(c), 1); P.grow(lo, hi, c); first = false; hist.push({ seat: turn, card: c });
            if (!hands[turn].length) break;
            hands.forEach((h, i) => { if (h.length <= 2) decl[i] = { sure: P.goOutAlone(h, lo, hi), n: h.length }; }); }
          else hist.push({ seat: turn, card: -1 });
          turn = (turn + 1) % n;
        }
        if (!pos) continue;
        const sizes = hands.map(h => h.length);
        const view = { me: pos.turn, hand: hands[pos.turn].slice(), lo: lo.slice(), hi: hi.slice(), first, sizes, history: hist.slice(-8), calls: sizes.map((k, i) => (decl[i] && decl[i].n === k ? decl[i].sure : null)) };
        const t = performance.now(); const res = E.expertSearch(view, { seed, now: () => performance.now() }); const ms = performance.now() - t;
        if (res.card < 0) fallbacks++; else if (!P.fits(res.card, lo, hi, first) || !view.hand.includes(res.card)) illegal++;
        out[n].push(ms); done++;
      }
      const stat = a => { a.sort((x, y) => x - y); return { n: a.length, mean: a.reduce((x, y) => x + y, 0) / a.length, p95: a[Math.floor(a.length * 0.95)], max: a[a.length - 1] }; };
      return { by: { 3: stat(out[3]), 4: stat(out[4]), 5: stat(out[5]) }, fallbacks, illegal };
    }, VER);
    const f = x => x.toFixed(0);
    console.log(`  expert CPU ${rate}x: ` + [3, 4, 5].map(k => `${k}p mean ${f(r.by[k].mean)} p95 ${f(r.by[k].p95)} max ${f(r.by[k].max)} ms`).join(' · ') + ` · Hard filled in ${r.fallbacks}/150`);
    ok(r.illegal === 0, `Expert at ${rate}x CPU: every card legal`, r.illegal);
    if (rate === 4) ok(r.fallbacks <= 7, 'Expert at 4x CPU: Hard fills in for at most 5% of moves', r.fallbacks);
  }
  ok(!pg.errors.length, 'no page errors (Expert timing)', pg.errors); await pg.ctxClose();
};

// A.24: the master pause and host keys. Refusals are explained (never "connecting…"); a key never stays in a table.
S.access = async () => {
  const KEY = 'pune123456', KEY2 = 'kaka987654', T = Date.now();
  const lobby = (pid, name) => JSON.stringify({ phase: 'lobby', seats: [{ k: pid, name }], round: 0, hands: [], scores: [0], upd: T });
  const fb = new FakeFB({});
  const pages = [];
  const page = async (name, opt) => { const p = await open(fb, name, opt); pages.push(p); return p; };
  const landing = async (name, opt) => { const p = await page(name, opt); await p.goto(ORIGIN + '/'); await sleep(800); return p; };
  const quiet = async p => { await sleep(2500); return txt(p, '#net'); };
  // --- both switches off: the landing page as before
  const l0 = await landing('landing:off');
  ok(await l0.locator('[data-a=host]').count() === 1 && !(await l0.locator('#paused, #needkey').count()), 'switches off: Start a new table as before');
  // a table in progress before the pause
  const { h, code } = await startTable(fb, '/', 'Asha');
  // --- paused
  fb.put('cfg/pause', true);
  const l1 = await landing('landing:paused');
  ok(/New tables are paused for now; tables in progress carry on/.test(await txt(l1, '#paused')) && !(await l1.locator('[data-a=host]').count()), 'paused: the landing page says so, no Start button', await txt(l1, '#mid'));
  const c1 = await page('creator:paused', { ls: { 'sl.host.newab1': '1', 'sl.setup.newab1': '1' } }); await c1.goto(ORIGIN + '/?t=newab1');
  await until(async () => /paused/.test(await txt(c1, '#paused')), 8000, 'creator told it is paused');
  ok(!fb.get('t/newab1') && !/Connecting|Opening/.test(await quiet(c1)), 'paused: a new table is never written, and the page doesn’t hang on “connecting”', [fb.get('t/newab1'), await txt(c1, '#net')]);
  ok(/paused/.test(await txt(c1, '#status')) && !(await c1.locator('[data-a=host]').count()), 'paused: the status line says so, no Start button', await txt(c1, '#status'));
  const g1 = await page('link:gone'); await g1.goto(ORIGIN + '/?t=gone12');
  await until(async () => /paused/.test(await txt(g1, '#paused')), 8000, 'a cleaned-up link shows the paused message');
  ok(!fb.get('t/gone12') && !/Connecting|Opening/.test(await quiet(g1)), 'paused: a link to a cleaned-up table shows the paused message, nothing written', fb.get('t/gone12'));
  const r1 = await page('reopen:paused', { ls: { 'sl.lasthost': 'gone34', 'sl.host.gone34': '1' } }); await r1.goto(ORIGIN + '/'); await sleep(800);
  ok(/paused/.test(await txt(r1, '#paused')) && await r1.locator('[data-a=reopen]').count() === 1, 'paused: Reopen my last table stays');
  await click(r1, '[data-a=reopen]'); await until(async () => /paused/.test(await txt(r1, '#paused')), 8000, 'reopening a cleaned-up table: paused');
  ok(!fb.get('t/gone34'), 'paused: reopening a cleaned-up table writes nothing');
  const m1 = await join(fb, code, 'Mama'); // a table in progress carries on
  ok((state(fb, code).seats || []).length === 2, 'paused: someone still joins a table in progress');
  // an older page's Start: what its button does (it marks itself the creator and opens the new link); until the version
  // is bumped, old.html runs this working copy, which hides the button
  const oldCode = 'oldab1', old = await page('old:paused', { ls: { 'sl.nick': 'Kaka', ['sl.host.' + oldCode]: '1', ['sl.setup.' + oldCode]: '1', ['sl.autoseat.' + oldCode]: '1' } });
  await old.goto(ORIGIN + '/old.html?t=' + oldCode); await sleep(4000);
  // an A.23 page tries and is refused by the rules; an A.24 page or newer knows the pause and explains it, writing nothing
  const explains = /paused/i.test((await txt(old, '#status')) + (await txt(old, '#mid')));
  ok(!fb.get('t/' + oldCode) && (OLD_VER === VER || explains || fb.denied.some(d => d.path.startsWith('t/' + oldCode + '/'))), `paused: an ${OLD_VER} page can’t start a table (refused, or it explains the pause)`, [fb.get('t/' + oldCode), explains]);
  console.log(`  ${OLD_VER} page while paused shows: “${(await txt(old, '#status')).trim()}” / “${(await txt(old, '#net')).trim()}”`);
  // the pause comes while a page is creating its table: the refused write is explained
  fb.put('cfg/pause', null);
  fb.hold = async (name, op, p) => { if (name === 'creator:race' && p === 't/race12/online/prace1') fb.put('cfg/pause', true); };
  const race = await page('creator:race', { pid: 'prace1', ls: { 'sl.host.race12': '1', 'sl.setup.race12': '1', 'sl.nick': 'Ravi' } }); await race.goto(ORIGIN + '/?t=race12');
  await until(async () => /paused/.test(await txt(race, '#paused')), 15000, 'the race is explained');
  fb.hold = null; ok(!fb.get('t/race12'), 'paused mid-creation: nothing of the table remains', fb.get('t/race12'));
  fb.put('cfg/pause', null);
  // --- keys required
  fb.put('cfg/keys', true); fb.put('hk/' + KEY, { name: 'Pune', at: T }); fb.put('hk/' + KEY2, { name: 'Kaka', at: T });
  const n1 = await landing('landing:nokey');
  ok(/needs a host key/.test(await txt(n1, '#needkey')) && !(await n1.locator('[data-a=host]').count()) && await n1.locator('#hkey').count() === 1, 'keys required, none here: the landing page asks for one');
  await n1.fill('#hkey', 'abc'); await click(n1, '[data-a=savekey]'); await sleep(300);
  ok(!(await n1.evaluate(() => localStorage.getItem('sl.hkey'))) && /isn’t a host key/.test(await txt(n1, '#toast')), 'a mistyped key is not kept', await txt(n1, '#toast'));
  const k1 = await page('host:keyed', { pid: 'pkeyd1', ls: { 'sl.nick': 'Priya' } });
  await k1.goto(ORIGIN + '/?key=' + KEY.toUpperCase() + '&x=1'); await sleep(800);
  ok(await k1.evaluate(() => localStorage.getItem('sl.hkey')) === KEY && !/key=/.test(k1.url()) && /x=1/.test(k1.url()), 'a key link: the key is kept, and taken out of the address bar', k1.url());
  ok(await k1.locator('[data-a=host]').count() === 1, 'with a key: Start a new table');
  await click(k1, '[data-a=host]'); await k1.waitForURL(/\?t=/); const kc = new URL(k1.url()).searchParams.get('t');
  await until(() => state(fb, kc), 15000, 'the keyed table is created');
  await until(() => fb.get(`t/${kc}`) && fb.get(`t/${kc}/hk`) === null, 8000, 'the key leaves the table');
  ok((fb.get('stats/tables/' + kc) || {}).k === KEY && (fb.get('stats/tables/' + kc) || {}).h === 'pkeyd1', 'the table’s stats name its key and creator', fb.get('stats/tables/' + kc));
  ok(fb.log.some(e => e.who === 'host:keyed' && e.path === `t/${kc}/hk`) && fb.log.findIndex(e => e.path === `t/${kc}/hk`) < fb.log.findIndex(e => e.path.startsWith(`t/${kc}/online`)), 'the key is the table’s first write, before any presence');
  const w1 = await page('watcher:keyed'); await w1.goto(ORIGIN + '/?t=' + kc); await sleep(1500);
  const seen = await w1.evaluate(c => window.firebase.database().ref('t/' + c + '/hk').once('value').then(s => s.val()), kc);
  ok(seen === null, 'a watcher who opens the link afterwards can’t read the key', seen);
  const j1 = await join(fb, kc, 'Mama2'); ok(!!j1, 'joining needs no key');
  // revoked: the next table is refused, the key forgotten; typing a good key starts it
  fb.put('hk/' + KEY, null);
  await k1.goto(ORIGIN + '/'); await sleep(800); await click(k1, '[data-a=host]'); await k1.waitForURL(/\?t=/); const rc = new URL(k1.url()).searchParams.get('t');
  await until(async () => /no longer works/.test(await txt(k1, '#needkey')), 8000, 'revoked key explained');
  ok(!fb.get('t/' + rc) && !(await k1.evaluate(() => localStorage.getItem('sl.hkey'))), 'revoked: nothing written, the key forgotten', fb.get('t/' + rc));
  await k1.fill('#hkey', KEY2); await click(k1, '[data-a=savekey]');
  await until(() => state(fb, rc), 15000, 'a typed key starts the same table');
  await until(() => fb.get(`t/${rc}/hk`) === null, 8000, 'its key leaves the table too');
  ok((fb.get('stats/tables/' + rc) || {}).k === KEY2, 'counted for the typed key', fb.get('stats/tables/' + rc));
  // no key on this browser: a creator's link explains, nothing written
  const nk = await page('creator:nokey', { ls: { 'sl.host.nokey1': '1' } }); await nk.goto(ORIGIN + '/?t=nokey1');
  await until(async () => /needs a host key/.test(await txt(nk, '#needkey')), 8000, 'no key explained');
  ok(!fb.get('t/nokey1') && !/Connecting|Opening/.test(await quiet(nk)), 'no key: nothing written, no “connecting”');
  // a creator that dropped before removing its key: the next host removes it
  fb.put('t/drop01', { hk: KEY2, state: lobby('pdrop1', 'Dev') });
  const d1 = await page('host:drop', { pid: 'pdrop1', ls: { 'sl.nick': 'Dev', 'sl.host.drop01': '1' } }); await d1.goto(ORIGIN + '/?t=drop01');
  await until(() => (fb.get('t/drop01/host') || {}).k === 'pdrop1', 15000, 'Dev hosts drop01');
  await until(() => fb.get('t/drop01/hk') === null, 8000, 'the next host removes a key left behind');
  ok(fb.get('t/drop01/hk') === null && !!fb.get('t/drop01/state'), 'a key left by a dropped creator: removed on takeover, the table kept');
  // ... and admin's cleanup removes any left (a table where someone is online, and a key-only stub)
  fb.put('t/drop02', { hk: KEY2, state: lobby('pdrop2', 'Eve'), online: { pdrop2: { nick: 'Eve', v: 3, at: T } } }); fb.put('t/drop03', { hk: KEY2 });
  fb.put('stats/tables/zz9', { at: T - 5000, v: 'A.24', k: KEY2 });
  const a = await page('admin', { user: { email: ADMIN }, viewport: { width: 1200, height: 900 } }); a.on('dialog', dl => dl.accept());
  await a.goto(ORIGIN + '/admin.html'); await click(a, '[data-a=in]'); await a.waitForSelector('#access');
  await until(() => fb.get('t/drop02/hk') === null && fb.get('t/drop03') === null, 10000, 'admin cleanup removes keys left on tables');
  ok(!!fb.get('t/drop02/state') && !!fb.get('t/drop02/online'), 'cleanup removes only the key (the table carries on)');
  await until(async () => /archived and removed drop03\. Deleted 1 host key left on a table/.test(await txt(a, '#main')), 8000, 'cleanup reports the keys');
  ok(!JSON.stringify(fb.get('archive') || {}).includes(KEY2), 'the stub’s archive doesn’t keep the key', fb.get('archive'));
  // --- admin's Host access panel
  const row = await a.$$eval('#access table.keys tr', rows => rows.slice(1).map(r => [...r.cells].slice(0, 3).map(c => c.textContent)));
  ok(row.length === 1 && row[0][0] === 'Kaka' && row[0][2] === '2', 'keys listed with tables started (2 for Kaka: one table here, one in the stats); a revoked key is gone', row);
  ok(/required/.test(await txt(a, '#access')) && !(await a.locator('#pausedline').count()), 'keys shown as required; no paused line');
  await click(a, '[data-a=pause]'); await until(() => fb.get('cfg/pause') === true, 5000, 'paused from admin');
  await a.waitForSelector('#pausedline'); ok(/New tables are paused/.test(await txt(a, '#pausedline')), 'the red line at the top while paused');
  await click(a, '[data-a=pause]'); await until(() => fb.get('cfg/pause') === null, 5000, 'resumed from admin');
  await click(a, '[data-a=keys]'); await until(() => fb.get('cfg/keys') === null, 5000, 'keys no longer required');
  await a.waitForSelector('#access'); await a.fill('#kname', 'Nagpur <b>mavshi</b>'); await click(a, '[data-a=kmake]');
  await until(() => Object.values(fb.get('hk') || {}).some(e => e.name === 'Nagpur <b>mavshi</b>'), 5000, 'a key made');
  const made = Object.keys(fb.get('hk')).find(k => fb.get('hk/' + k).name === 'Nagpur <b>mavshi</b>');
  await a.waitForSelector('#newkey');
  ok(/^[a-z0-9]{10}$/.test(made) && typeof fb.get('hk/' + made).at === 'number' && (await txt(a, '#newkey')).includes('?key=' + made) && !(await a.locator('#newkey b b').count()), 'the new key: its link shown, its name escaped', await txt(a, '#newkey'));
  await click(a, `[data-a=krevoke][data-k="${made}"]`); await until(() => !fb.get('hk/' + made), 5000, 'key revoked');
  ok(!pages.some(p => p !== old && p.errors.length), 'no page errors (access; the older page’s own refusals aside)', pages.map(p => p.errors));
  for (const p of [...pages, h, m1, j1]) await p.ctxClose();
};

(async () => {
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(S);
  // at most E2E_JOBS scenarios at once (default 4), longest first: with everything at once the machine gets so busy that a
  // host page's timers fall seconds behind and its "just woke up" pause kicks in, which stalls rounds at random
  const LONG = ['takeover', 'match', 'mixed', 'game', 'seats'], queue = names.slice().sort((a, b) => (LONG.indexOf(b) + 1 || 0) - (LONG.indexOf(a) + 1 || 0) || 0).sort((a, b) => (LONG.includes(b) ? 1 : 0) - (LONG.includes(a) ? 1 : 0));
  const run = async () => { while (queue.length) { const n = queue.shift(); const t = Date.now(); try { await S[n](); console.log(`${n}: finished in ${Math.round((Date.now() - t) / 1000)} s`); } catch (e) { fail++; console.log(`${n}: ERROR`, e.message); } } };
  await Promise.all(Array.from({ length: +process.env.E2E_JOBS || 4 }, run));
  await browser.close();
  console.log(`e2e: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
