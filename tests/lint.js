// Module checks (Phase A.15). Run: node tests/lint.js
// 1. Versions: every ?v= in index.html, admin.html and js/**/*.js equals the version in index.html's VER marker,
//    so a page always loads a matching set of files.
// 2. Browser support: every module parses as ES2020 (Safari 14 / Chrome 90): no top-level await, class fields, ??= …
// 3. Engine purity: js/engine and js/model never touch the DOM, Firebase, storage, Date.now() or Math.random().
// 4. Readability: every module starts with // @ts-check; files already rewritten are Prettier-formatted.
// 5. Types: TypeScript checks the JSDoc types of the rewritten files (nothing is compiled).
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const acorn = require('acorn');
const ROOT = path.join(__dirname, '..'), BIN = path.join(__dirname, 'node_modules', '.bin');
let bad = 0; const fail = m => { bad++; console.log('FAIL ' + m); };
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const js = walk(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')), rel = f => path.relative(ROOT, f);
// files that have had their readability pass (the rest are verbatim moves, rewritten in later steps)
const REWRITTEN = js.filter(f => !f.endsWith('app.js')); // every module (app.js was the temporary pre-split script)
const PURE = js.filter(f => /[/\\](engine|model|games)[/\\]/.test(f) && !/[/\\]games[/\\][^/\\]+[/\\]view\.js$/.test(f)); // no DOM, Firebase, clock or randomness (a game's view.js draws)

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), VERSION = (html.match(/VER='([^']+)'/) || [])[1];
if (!VERSION) fail('index.html has no VER marker');
for (const f of [path.join(ROOT, 'index.html'), path.join(ROOT, 'admin.html'), ...js]) {
  const text = fs.readFileSync(f, 'utf8');
  for (const m of text.matchAll(/\?v=([A-Za-z0-9.]+)/g)) if (m[1] !== VERSION) fail(`${rel(f)}: ?v=${m[1]} but the version is ${VERSION}`);
  for (const m of text.matchAll(/VER\s*=\s*'([A-Z]\.\d+)'/g)) if (m[1] !== VERSION) fail(`${rel(f)}: VER='${m[1]}' but index.html says ${VERSION}`);
  for (const m of text.matchAll(/from\s+'(\.[^']+)'/g)) if (!/\?v=/.test(m[1])) fail(`${rel(f)}: import '${m[1]}' has no ?v=`);
}
for (const f of js) {
  const text = fs.readFileSync(f, 'utf8');
  try { acorn.parse(text, { ecmaVersion: 2020, sourceType: 'module' }); } catch (e) { fail(`${rel(f)}: not ES2020 (${e.message})`); }
  if (/\.at\(|structuredClone|Object\.hasOwn|replaceAll\(/.test(text)) fail(`${rel(f)}: uses an API newer than Safari 14`);
  if (!/^\/\/ @ts-check/m.test(text.split('\n').slice(0, 3).join('\n')) && REWRITTEN.includes(f)) fail(`${rel(f)}: no // @ts-check at the top`);
}
for (const f of PURE) {
  const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const w of ['document', 'window', 'localStorage', 'navigator', 'firebase', 'Date.now', 'Math.random', 'setTimeout', 'setInterval'])
    if (new RegExp('\\b' + w.replace('.', '\\.') + '\\b').test(code)) fail(`${rel(f)}: uses ${w} (engine and model must stay pure)`);
}
// every top-level function (declarations and functions assigned to constants) has a JSDoc comment
for (const f of REWRITTEN) {
  const text = fs.readFileSync(f, 'utf8'), comments = [];
  const ast = acorn.parse(text, { ecmaVersion: 2020, sourceType: 'module', onComment: (block, value, start, end) => { if (block && value.startsWith('*')) comments.push(end); } });
  const documented = node => comments.some(end => end <= node.start && !/\S/.test(text.slice(end, node.start).replace(/^\s*export\s*/, '')));
  for (let node of ast.body) {
    const outer = node;
    if (node.type === 'ExportNamedDeclaration' && node.declaration) node = node.declaration;
    const fn = node.type === 'FunctionDeclaration' ? node.id.name
      : node.type === 'VariableDeclaration' && node.declarations.length === 1 && /Function/.test((node.declarations[0].init || {}).type) ? node.declarations[0].id.name : null;
    if (fn && !documented(outer)) fail(`${rel(f)}: function ${fn} has no JSDoc comment`);
  }
}
try { execFileSync(path.join(BIN, 'prettier'), ['--check', ...REWRITTEN], { cwd: ROOT, stdio: 'pipe' }); } catch (e) { fail('Prettier: not formatted:\n' + e.stdout.toString() + e.stderr.toString()); }
// TypeScript can't follow imports with ?v=, so it checks a copy with the queries removed (same lines, same columns)
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'lint-'));
for (const f of js) { const t = path.join(TMP, rel(f)); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, fs.readFileSync(f, 'utf8').replace(/\?v=[A-Za-z0-9.]+'/g, "'")); }
try {
  execFileSync(path.join(BIN, 'tsc'), ['--noEmit', '--allowJs', '--checkJs', '--target', 'es2020', '--module', 'es2020', '--moduleResolution', 'bundler', '--lib', 'es2020,dom,dom.iterable', '--skipLibCheck', ...REWRITTEN.map(f => path.join(TMP, rel(f)))], { cwd: TMP, stdio: 'pipe' });
} catch (e) { fail('TypeScript (JSDoc types):\n' + e.stdout.toString().split('\n').slice(0, 40).join('\n')); }
fs.rmSync(TMP, { recursive: true, force: true });
console.log(bad ? `lint: ${bad} problem(s)` : `lint: ${js.length} modules, version ${VERSION}, all checks passed`);
process.exit(bad ? 1 : 0);
