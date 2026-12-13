// A small stand-in for Firebase (compat API) for local browser tests.
// The data lives in node; every read and write is checked against database.rules.json
// with targaryen, so the pages can only do what the real rules allow.
// Pages talk to it through Playwright: attach(page, {user}) before page.goto().
const fs = require('fs'), path = require('path'), targaryen = require('targaryen');

const ADMIN = 'admin@example.com';
const rulesText = fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8').replace(/ADMIN_EMAIL/g, ADMIN);
const RULES = JSON.parse(rulesText);
const parts = p => String(p || '').split('/').filter(Boolean);
const norm = p => parts(p).join('/');
const clone = v => v === undefined ? null : JSON.parse(JSON.stringify(v));
const getAt = (data, p) => { let v = data; for (const k of parts(p)) { if (v == null || typeof v !== 'object') return null; v = v[k]; } return v === undefined ? null : v; };
const toAuth = u => u ? { uid: u.uid || 'u-' + u.email, token: { email: u.email, email_verified: u.verified !== false } } : null;

class FakeFB {
  constructor(data) { this.data = clone(data || {}); this.pages = new Set(); this.denied = []; this.log = []; }
  db(auth) { const d = targaryen.database(RULES, this.data); return auth ? d.as(auth) : d; }
  canRead(auth, p) { return this.db(auth).read('/' + norm(p)).allowed; }
  get(p) { return clone(getAt(this.data, p)); }
  async settle() { for (let i = 0; i < 3; i++) { await Promise.all([...this.pages].map(c => c.q)); await new Promise(r => setTimeout(r, 5)); } } // every queued delivery has reached its page
  record(re) { this.rec = re; this.recorded = []; } // keep every value written to paths matching re (replay test)
  put(p, v) { // test helper: write without rules
    const ks = parts(p); if (!ks.length) { this.data = clone(v) || {}; return this.broadcast(); }
    let o = this.data; for (const k of ks.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
    if (v == null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = clone(v); this.broadcast();
  }
  write(ctx, kind, p, v) {
    const d = this.db(ctx.auth), at = '/' + norm(p);
    const res = kind === 'update' ? d.update(at, v) : d.write(at, v);
    if (!res.allowed) { this.denied.push({ who: ctx.name, kind, path: norm(p), value: v, info: res.info }); return false; }
    this.data = clone(res.newDatabase.snapshot('/').val()) || {};
    this.log.push({ who: ctx.name, kind, path: norm(p) });
    if (this.rec && this.rec.test(norm(p))) this.recorded.push({ path: norm(p), v: this.get(p) }); // record(): what was written, in order
    this.broadcast(); return true;
  }
  broadcast() { for (const ctx of this.pages) for (const l of ctx.L.values()) this.deliver(ctx, l); }
  deliver(ctx, l, first) {
    if (!this.canRead(ctx.auth, l.path)) { if (first) this.send(ctx, { id: l.id, err: 'PERMISSION_DENIED' }); return; }
    const v = this.get(l.path);
    if (l.type === 'value') { const j = JSON.stringify(v); if (first || j !== l.last) { l.last = j; this.send(ctx, { id: l.id, val: v }); } return; }
    const keys = v && typeof v === 'object' ? Object.keys(v).sort() : [];
    for (const k of [...l.known]) if (!keys.includes(k)) l.known.delete(k);
    for (const k of keys) if (!l.known.has(k)) { l.known.add(k); this.send(ctx, { id: l.id, key: k, val: v[k] }); }
  }
  send(ctx, ev) { if (ctx.asleep) return; ctx.q = ctx.q.then(() => ctx.page.evaluate(e => window.__fbEv && window.__fbEv(e), ev)).catch(() => {}); }
  async attach(page, opt = {}) {
    const ctx = { page, name: opt.name || 'page', auth: null, user: opt.user || null, L: new Map(), od: new Map(), q: Promise.resolve() };
    this.pages.add(ctx);
    await page.exposeBinding('__fbCall', async (src, m) => { if (this.hold) await this.hold(ctx.name, m.op, norm(m.path)); return this.call(ctx, m); }); // a test may set hold(name, op, path) to hold a page's calls back
    await page.addInitScript(u => { window.__testUser = u; }, opt.user || null);
    await page.route(/gstatic\.com\/firebasejs\/.*\.js$/, r => r.fulfill({ contentType: 'text/javascript', body: /app-compat/.test(r.request().url()) ? SHIM : '' }));
    page.on('close', () => this.drop(ctx));
    return ctx;
  }
  // a phone that goes into the background: its connection drops (onDisconnect writes run), later it reconnects
  ctxOf(page) { return [...this.pages].find(c => c.page === page); }
  away(page) { const ctx = this.ctxOf(page); for (const [p, o] of ctx.od) this.write(ctx, o.kind, p, o.v); ctx.od.clear(); ctx.asleep = true; }
  async back(page) { const ctx = this.ctxOf(page); ctx.asleep = false; for (const l of ctx.L.values()) { l.last = undefined; l.known.clear(); this.deliver(ctx, l, true); } await page.evaluate(() => window.__fbConn && window.__fbConn()); }
  drop(ctx) { if (!this.pages.has(ctx)) return; this.pages.delete(ctx); for (const [p, o] of ctx.od) this.write(ctx, o.kind, p, o.v); }
  call(ctx, m) {
    const p = norm(m.path);
    switch (m.op) {
      case 'on': { const l = { id: m.id, path: p, type: m.type, known: new Set(), last: undefined }; ctx.L.set(m.id, l); setTimeout(() => this.deliver(ctx, l, true), 5); return true; }
      case 'off': for (const id of m.ids) ctx.L.delete(id); return true;
      case 'get': if (!this.canRead(ctx.auth, p)) return { err: 'PERMISSION_DENIED' }; return { val: this.get(p) };
      case 'set': return this.write(ctx, 'set', p, m.v) ? {} : { err: 'PERMISSION_DENIED' };
      case 'update': return this.write(ctx, 'update', p, m.v) ? {} : { err: 'PERMISSION_DENIED' };
      case 'cas': { const cur = this.get(p); if (JSON.stringify(cur) !== JSON.stringify(m.expect)) return { retry: true, val: cur };
        if (m.v === undefined) return { val: cur }; return this.write(ctx, 'set', p, m.v) ? { ok: true, val: this.get(p) } : { err: 'PERMISSION_DENIED' }; }
      case 'od': if (m.cancel) ctx.od.delete(p); else ctx.od.set(p, { kind: m.kind, v: m.v }); return true;
      case 'auth': ctx.auth = toAuth(m.user); for (const l of ctx.L.values()) { l.last = undefined; l.known.clear(); this.deliver(ctx, l, true); } return true;
      case 'disconnect': this.drop(ctx); return true;
    }
    return { err: 'unknown op ' + m.op };
  }
}

// Browser side: the parts of the Firebase compat API that index.html and admin.html use.
const SHIM = `(()=>{
const call=m=>window.__fbCall(m),parts=p=>String(p||'').split('/').filter(Boolean),norm=p=>parts(p).join('/');
const clone=v=>v===undefined||v===null?null:JSON.parse(JSON.stringify(v));
const L=new Map(),CONN=[];let lid=0;
window.__fbConn=()=>{for(const cb of CONN)cb(snap('.info/connected',true))};/* reconnected */
window.__fbEv=e=>{const l=L.get(e.id);if(!l)return;if(e.err){L.delete(e.id);l.cancel&&l.cancel(Object.assign(new Error('permission_denied at /'+l.path+': PERMISSION_DENIED'),{code:'PERMISSION_DENIED'}));return}
 if(l.type==='value')l.cb(snap(l.path,e.val));else l.cb(snap(l.path+'/'+e.key,e.val))};
const fail=r=>{if(r&&r.err)throw Object.assign(new Error(r.err.toLowerCase()+': '+r.err),{code:r.err});return r};
function snap(p,v){p=norm(p);return{key:parts(p).pop()||null,val:()=>clone(v),exists:()=>v!=null,ref:ref(p),child:k=>snap(p+'/'+k,v&&typeof v==='object'&&v[k]!=null?v[k]:null),forEach(f){if(v&&typeof v==='object')for(const k of Object.keys(v))if(f(snap(p+'/'+k,v[k]))===true)return true;return false}}}
const PC='-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';let lastT=0,lastR=[];
function pushKey(){let t=Date.now();const same=t===lastT;lastT=t;const c=[];for(let i=7;i>=0;i--){c[i]=PC.charAt(t%64);t=Math.floor(t/64)}
 if(!same)for(let i=0;i<12;i++)lastR[i]=Math.floor(Math.random()*64);else{let i=11;for(;i>=0&&lastR[i]===63;i--)lastR[i]=0;lastR[i]++}return c.join('')+lastR.map(i=>PC.charAt(i)).join('')}
const info=p=>p==='.info/connected'?true:p==='.info/serverTimeOffset'?0:undefined;
function ref(p){p=norm(p);const r={key:parts(p).pop()||null,path:p,
 child:k=>ref(p+'/'+k),parent:()=>ref(parts(p).slice(0,-1).join('/')),toString:()=>'fake:/'+p,
 on(type,cb,cancel){if(info(p)!==undefined){if(p==='.info/connected')CONN.push(cb);setTimeout(()=>cb(snap(p,info(p))),0);return cb}const id=++lid;L.set(id,{path:p,type,cb,cancel});call({op:'on',id,path:p,type});return cb},
 off(type,cb){const ids=[];for(const[id,l]of L)if(l.path===p&&(!type||l.type===type)&&(!cb||l.cb===cb)){L.delete(id);ids.push(id)}if(ids.length)call({op:'off',ids})},
 once(type){if(info(p)!==undefined)return Promise.resolve(snap(p,info(p)));return call({op:'get',path:p}).then(fail).then(x=>snap(p,x.val))},
 set:v=>call({op:'set',path:p,v:clone(v)}).then(fail).then(()=>{}),
 update:v=>call({op:'update',path:p,v:clone(v)}).then(fail).then(()=>{}),
 remove:()=>call({op:'set',path:p,v:null}).then(fail).then(()=>{}),
 push(v){const c=ref(p+'/'+pushKey());if(v===undefined)return c;const pr=c.set(v);c.then=(a,b)=>pr.then(a,b);c.catch=b=>pr.catch(b);return c},
 transaction(fn,done){return new Promise((resolve,reject)=>{const end=(e,ok,sn)=>{done&&done(e,ok,sn);if(e)reject(e);else resolve({committed:ok,snapshot:sn})};/* like Firebase: a callback and a promise */
  const go=async()=>{for(let n=0;n<25;n++){const cur=(await call({op:'get',path:p}).then(fail)).val;const nv=fn(clone(cur));
   if(nv===undefined){end(null,false,snap(p,cur));return}const r=await call({op:'cas',path:p,expect:cur,v:nv});if(r.err){end(new Error(r.err),false,null);return}if(r.ok){end(null,true,snap(p,r.val));return}}};go().catch(e=>end(e,false,null))})},
 onDisconnect:()=>({remove:()=>call({op:'od',path:p,kind:'set',v:null}),set:v=>call({op:'od',path:p,kind:'set',v:clone(v)}),update:v=>call({op:'od',path:p,kind:'update',v:clone(v)}),cancel:()=>call({op:'od',path:p,cancel:true})})};return r}
const database=()=>({ref:p=>ref(p||'')});database.ServerValue={TIMESTAMP:{'.sv':'timestamp'}};
let user=null;const subs=[];const setUser=u=>{user=u;call({op:'auth',user:u});A.currentUser=u;subs.forEach(f=>f(u))};
const A={currentUser:null,onAuthStateChanged(f){subs.push(f);setTimeout(()=>f(user),0);return()=>{}},
 signInWithPopup(){const u=window.__testUser;if(!u)return Promise.reject(Object.assign(new Error('closed'),{code:'auth/popup-closed-by-user'}));setUser(u);return Promise.resolve({user:u})},
 signInWithRedirect(){return this.signInWithPopup()},getRedirectResult:()=>Promise.resolve({user:null}),signOut(){setUser(null);return Promise.resolve()}};
const auth=()=>A;auth.GoogleAuthProvider=class{setCustomParameters(){}};
window.firebase={initializeApp:()=>({}),database,auth};
})();`;

module.exports = { FakeFB, ADMIN, SHIM };
