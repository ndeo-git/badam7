// Checks database.rules.json offline with targaryen (a JS evaluator of Realtime Database rules).
// Run: node tests/rules.test.js   (needs: npm i targaryen in tests/ or NODE_PATH pointing at it)
const fs=require('fs'),path=require('path'),targaryen=require('targaryen');
const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'..','database.rules.json'),'utf8').replace(/ADMIN_EMAIL/g,'admin@example.com'));
const TS={'.sv':'timestamp'};
const ADMIN={uid:'a1',token:{email:'admin@example.com',email_verified:true}};
const FAKE={uid:'a2',token:{email:'admin@example.com',email_verified:false}};
const OTHER={uid:'u3',token:{email:'someone@example.com',email_verified:true}};
const initial={t:{abc123:{state:'{}'}},stats:{tables:{old1:{at:1,v:'A.6'}},players:{pold:{at:1,v:'A.6'}},rounds:{'-AAAAAAAAAAAAAAAAAAA':{dealt:{at:1,code:'abc',round:1,n:3,humans:2,ai:1,v:'A.6'}}},seen:{abc123:{pold:1}},conc:{'6000000':{abc123:{n:3,at:1}}},matches:{'-MMMMMMMMMMMMMMMMMMM':{start:{at:1,code:'abc123',len:'pts',lv:50,n:3,humans:2,ai:1,v:'A.23'},end:{at:2,how:'won',rd:3,bot:false,v:'A.23'}}}},feedback:{'-FFFFFFFFFFFFFFFFFFF':{r:5,msg:'hi',at:1,v:'A.6'}}};
let db=targaryen.database(rules,initial).with({debug:false});
let pass=0,fail=0;
function chk(name,res,want){const ok=!!res.allowed===want;ok?pass++:fail++;if(!ok)console.log('FAIL',name,'expected',want?'allowed':'denied','\n',res.info)}
const R=(who,p,want,n)=>chk(n||`read ${p}`,db.as(who).read(p),want);
const W=(who,p,v,want,n)=>chk(n||`write ${p} ${JSON.stringify(v)}`,db.as(who).write(p,v),want);
const U=(who,p,v,want,n)=>chk(n||`update ${p}`,db.as(who).update(p,v),want);
const anon=null,rid='-NaBcDeFgHiJkLmNoPqR',fid='-NzYxWvUtSrQpOnMlKjI';
// game tables stay open
R(anon,'t/abc123',true);W(anon,'t/abc123/state','{"x":1}',true);W(anon,'t/zz/acts/-x',{k:'p1'},true);
R(anon,'t',false);R(OTHER,'t',false);R(FAKE,'t',false);R(ADMIN,'t',true);W(ADMIN,'t/abc123',null,true,'admin deletes a table');W(anon,'t',null,false,'anon cannot wipe t');
// nobody but admin reads stats/feedback/admin
for(const p of['stats','stats/tables','stats/tables/old1','feedback','feedback/'+'-FFFFFFFFFFFFFFFFFFF','admin','']){R(anon,p,false);R(OTHER,p,false)}
for(const p of['stats','feedback','admin'])R(ADMIN,p,true);
// tables
W(anon,'stats/tables/abc123',{at:TS,v:'A.6'},true);
W(anon,'stats/tables/old1',{at:TS,v:'A.6'},false,'table write-once');
W(anon,'stats/tables/old1',null,false,'anon cannot delete');
W(anon,'stats/tables/abc123',{at:12345,v:'A.6'},false,'client clock rejected');
W(anon,'stats/tables/abc123',{at:TS,v:'A.6',x:1},false,'extra field');
W(anon,'stats/tables/abc123',{at:TS},false,'missing v');
W(anon,'stats/tables/ABC!',{at:TS,v:'A.6'},false,'bad code');
W(anon,'stats/tables/abc123',{at:TS,v:'x'.repeat(11)},false,'long v');
W(anon,'stats/junk/x',{a:1},false,'unknown stats branch');
// rounds
const dealt={at:TS,code:'abc123',round:2,n:4,humans:3,ai:1,v:'A.6'},done={at:TS,ms:600000,n:4,humans:3,ai:1,aiWon:false,v:'A.6'};
W(anon,`stats/rounds/${rid}/dealt`,dealt,true);W(anon,`stats/rounds/${rid}/done`,done,true);
W(anon,'stats/rounds/-AAAAAAAAAAAAAAAAAAA/dealt',dealt,false,'dealt write-once');
W(anon,'stats/rounds/-AAAAAAAAAAAAAAAAAAA/done',done,true,'done after old dealt');
W(anon,`stats/rounds/${rid}/dealt`,{...dealt,n:5},false,'n != humans+ai');
W(anon,`stats/rounds/${rid}/dealt`,{...dealt,n:9,humans:8,ai:1},false,'9 players');
W(anon,`stats/rounds/${rid}/dealt`,{...dealt,round:1.5},false,'fractional round');
W(anon,`stats/rounds/${rid}/dealt`,{...dealt,code:'x'.repeat(13)},false,'long code');
W(anon,`stats/rounds/${rid}/dealt`,{...dealt,nick:'Kaka'},false,'extra field');
W(anon,`stats/rounds/${rid}/done`,{...done,aiWon:'no'},false,'aiWon not boolean');
W(anon,`stats/rounds/${rid}/done`,{...done,ms:-5},false,'negative ms');
W(anon,`stats/rounds/${rid}/done`,{...done,ms:1e12},false,'huge ms');
W(anon,`stats/rounds/${rid}/other`,{at:TS},false,'unknown round part');
W(anon,'stats/rounds/short/dealt',dealt,false,'bad rid');
W(anon,'stats/rounds/'+rid,{dealt},false,'whole round node: only dealt/done paths are writable');
// players and visits
W(anon,'stats/players/pab12cd34',{at:TS,v:'A.6'},true);W(anon,'stats/players/pold',{at:TS,v:'A.6'},false,'player write-once');
W(anon,'stats/players/Nikhil',{at:TS,v:'A.6'},false,'name as pid');W(anon,'stats/players/pab12cd34',{at:TS,v:'A.6',nick:'K'},false,'player extra');
W(anon,'stats/visits/2026-11-30/pab12cd34',TS,true);W(anon,'stats/visits/2026-11-30/pab12cd34',123,false,'visit client time');
W(anon,'stats/visits/yesterday/pab12cd34',TS,false,'bad day');W(anon,'stats/visits/2026-11-30/pab12cd34',{a:1},false,'visit object');
// backfill: admin only
W(ADMIN,'stats/bf/tables/abc123',{at:5,last:6,rounds:3,humans:2,ai:1,pids:['pa1']},true);W(anon,'stats/bf/tables/abc123',{at:5},false,'anon bf');
W(ADMIN,'stats/tables/abc123',null,true,'admin delete stat');
// feedback
const fb={r:4,msg:'Lovely game',name:'Kaka',code:'abc123',dev:'iPhone · Safari · 390×844',v:'A.6',at:TS};
W(anon,'feedback/'+fid,fb,true);W(anon,'feedback/'+fid,{r:3,msg:'',at:TS,v:'A.6'},true,'minimal feedback');
W(anon,'feedback/-FFFFFFFFFFFFFFFFFFF',fb,false,'feedback overwrite');W(anon,'feedback/-FFFFFFFFFFFFFFFFFFF',null,false,'feedback delete');
W(anon,'feedback/'+fid,{...fb,r:0},false,'r 0');W(anon,'feedback/'+fid,{...fb,r:6},false,'r 6');W(anon,'feedback/'+fid,{...fb,r:3.5},false,'r 3.5');W(anon,'feedback/'+fid,{...fb,r:'5'},false,'r string');
W(anon,'feedback/'+fid,{...fb,msg:'x'.repeat(1000)},true,'msg 1000');W(anon,'feedback/'+fid,{...fb,msg:'x'.repeat(1001)},false,'msg 1001');
W(anon,'feedback/'+fid,{...fb,name:'x'.repeat(41)},false,'long name');W(anon,'feedback/'+fid,{...fb,dev:'x'.repeat(121)},false,'long dev');
W(anon,'feedback/'+fid,{...fb,code:'<b>'},false,'bad code');W(anon,'feedback/'+fid,{...fb,img:'data:...'},false,'extra field');
W(anon,'feedback/'+fid,{...fb,at:1},false,'client time');W(anon,'feedback/'+fid,{r:4,at:TS,v:'A.6'},true,'no msg (optional since A.16)');
W(anon,'feedback/bad',fb,false,'bad id');
// A.16: four-choice rating, source, game id and rounds; stars still accepted from A.15 pages, message optional
const q={q:'love',src:'champ',g:'badam7',rd:3,at:TS,v:'A.16'};
W(anon,'feedback/'+fid,q,true,'rating only (one tap)');W(anon,'feedback/'+fid,{...q,msg:'more AI names',code:'abc123',dev:'iPhone · Safari · 390×844',name:'Kaka'},true,'rating with text');
for(const v of['down','ok','up','love'])W(anon,'feedback/'+fid,{...q,q:v},true,'rating '+v);
for(const v of['meh','5','',5])W(anon,'feedback/'+fid,{...q,q:v},false,'bad rating '+v);
for(const v of['menu','round','champ','early'])W(anon,'feedback/'+fid,{...q,src:v},true,'source '+v);
W(anon,'feedback/'+fid,{...q,src:'popup'},false,'bad source');
W(anon,'feedback/'+fid,{...q,g:'test-game'},true,'game id');W(anon,'feedback/'+fid,{...q,g:'<b>'},false,'bad game id');W(anon,'feedback/'+fid,{...q,g:'x'.repeat(21)},false,'long game id');
W(anon,'feedback/'+fid,{...q,rd:0},true,'0 rounds');W(anon,'feedback/'+fid,{...q,rd:-1},false,'negative rounds');W(anon,'feedback/'+fid,{...q,rd:2.5},false,'fractional rounds');W(anon,'feedback/'+fid,{...q,rd:'3'},false,'rounds string');W(anon,'feedback/'+fid,{...q,rd:1001},false,'too many rounds');
W(anon,'feedback/'+fid,{src:'menu',at:TS,v:'A.16'},false,'neither stars nor rating');W(anon,'feedback/'+fid,{r:4,at:TS,v:'A.15'},true,'A.15 stars without a message');
W(anon,'feedback/'+fid,{...q,at:1},false,'rating with client time');W(anon,'feedback/'+fid,{...q,extra:1},false,'rating with extra field');W(anon,'feedback',{x:1},false,'feedback root');
W(ADMIN,'feedback/-FFFFFFFFFFFFFFFFFFF',null,true,'admin deletes feedback');
// A.17: archive/<code> (cleaned-up and closed tables: summary and event log), admin only
const arc={s:{cr:1,la:2,st:'over',rd:3},log:{'-L':{e:'reset',at:1}},at:TS};
W(ADMIN,'archive/abc123',arc,true,'admin archives a table');R(ADMIN,'archive',true);R(ADMIN,'archive/abc123',true);
W(anon,'archive/abc123',arc,false,'anyone else cannot archive');W(OTHER,'archive/abc123',arc,false,'another account cannot archive');
R(anon,'archive',false);R(OTHER,'archive',false);R(anon,'archive/abc123',false);
W(ADMIN,'archive/abc123',null,true,'admin deletes an archive');
W(ADMIN,'admin/read/-FFFFFFFFFFFFFFFFFFF',true,true);W(anon,'admin/read/x',true,false,'anon admin');W(OTHER,'admin/me/pab',true,false,'other admin');
// A.23: the table's creator; bandwidth on round done; seen, conc, peaks and matches
W(anon,'stats/tables/abc123',{at:TS,v:'A.23',h:'pab12cd34'},true,'table with creator');
W(anon,'stats/tables/abc123',{at:TS,v:'A.23',h:'Nikhil'},false,'creator not a pid');
W(anon,'stats/tables/abc123',{at:TS,v:'A.23',h:5},false,'creator not a string');
W(anon,'stats/tables/old1',{at:TS,v:'A.23',h:'pab12cd34'},false,'creator cannot be added later');
const bw={...done,v:'A.23',w:420,kb:2100.5,dl:8400.25,chat:300};
W(anon,`stats/rounds/${rid}/done`,bw,true,'done with bandwidth');
W(anon,`stats/rounds/${rid}/done`,{...done,v:'A.23',w:420},true,'done with some bandwidth fields');
W(anon,`stats/rounds/${rid}/done`,{...bw,w:1.5},false,'fractional writes');
W(anon,`stats/rounds/${rid}/done`,{...bw,w:-1},false,'negative writes');
W(anon,`stats/rounds/${rid}/done`,{...bw,kb:-1},false,'negative kb');
W(anon,`stats/rounds/${rid}/done`,{...bw,dl:1e8},false,'huge dl');
W(anon,`stats/rounds/${rid}/done`,{...bw,chat:'lots'},false,'chat not a number');
W(anon,`stats/rounds/${rid}/done`,{...bw,ul:5},false,'unknown bandwidth field');
W(anon,'stats/seen/abc123/pab12cd34',TS,true,'seen');
W(anon,'stats/seen/abc123/pold',TS,false,'seen write-once');
W(anon,'stats/seen/abc123/pold',null,false,'seen delete');
W(anon,'stats/seen/abc123/pab12cd34',123,false,'seen client time');
W(anon,'stats/seen/abc123/pab12cd34',{at:TS},false,'seen object');
W(anon,'stats/seen/ABC!/pab12cd34',TS,false,'seen bad code');
W(anon,'stats/seen/abc123/Nikhil',TS,false,'seen bad pid');
W(anon,'stats/seen/abc123',{pab12cd34:TS},false,'seen whole table node');
R(anon,'stats/seen',false);R(anon,'stats/seen/abc123',false);
W(anon,'stats/conc/6000001/abc123',{n:4,at:TS},true,'conc sample');
W(anon,'stats/conc/6000001/abc123',{n:0,at:TS},true,'conc zero');
W(anon,'stats/conc/6000000/abc123',{n:4,at:TS},false,'conc write-once');
W(anon,'stats/conc/6000000/abc123',null,false,'conc delete');
W(anon,'stats/conc/6000001/abc123',{n:4,at:5},false,'conc client time');
W(anon,'stats/conc/6000001/abc123',{n:2.5,at:TS},false,'conc fractional');
W(anon,'stats/conc/6000001/abc123',{n:201,at:TS},false,'conc huge');
W(anon,'stats/conc/6000001/abc123',{n:4},false,'conc missing at');
W(anon,'stats/conc/6000001/abc123',{n:4,at:TS,who:'x'},false,'conc extra');
W(anon,'stats/conc/today/abc123',{n:4,at:TS},false,'conc bad slot');
W(anon,'stats/conc/6000001/ABC!',{n:4,at:TS},false,'conc bad code');
W(ADMIN,'stats/conc/6000000',null,true,'admin deletes old samples');
W(ADMIN,'stats/peaks/2026-12-17',12,true,'admin keeps a day peak');
W(anon,'stats/peaks/2026-12-17',12,false,'anon cannot write a peak');
W(ADMIN,'stats/peaks/yesterday',12,false,'peak bad day');
W(ADMIN,'stats/peaks/2026-12-17','12',false,'peak not a number');
const mid='-NmAtChAbCdEfGhIjKlM',mstart={at:TS,code:'abc123',len:'pts',lv:50,n:4,humans:3,ai:1,v:'A.23'},mend={at:TS,how:'won',rd:4,bot:false,tb:'',v:'A.23'};
W(anon,`stats/matches/${mid}/start`,mstart,true,'match start');
W(anon,`stats/matches/${mid}/start`,{...mstart,len:'open',lv:0},true,'open-ended match');
W(anon,`stats/matches/${mid}/end`,mend,true,'match end');
W(anon,`stats/matches/${mid}/end`,{...mend,how:'early',bot:false,rd:0},true,'match ended early');
W(anon,`stats/matches/${mid}/end`,{...mend,bot:true,tb:'sd'},true,'AI champion after sudden death');
W(anon,`stats/matches/${mid}/end`,{at:TS,how:'won',rd:4,bot:false,v:'A.23'},true,'end without tie-break');
W(anon,'stats/matches/-MMMMMMMMMMMMMMMMMMM/start',mstart,false,'start write-once');
W(anon,'stats/matches/-MMMMMMMMMMMMMMMMMMM/end',mend,false,'end write-once');
W(anon,'stats/matches/-MMMMMMMMMMMMMMMMMMM',null,false,'match delete');
W(anon,`stats/matches/${mid}/start`,{...mstart,at:1},false,'start client time');
W(anon,`stats/matches/${mid}/start`,{...mstart,n:5},false,'start n != humans+ai');
W(anon,`stats/matches/${mid}/start`,{...mstart,n:9,humans:9,ai:0},false,'start 9 seats');
W(anon,`stats/matches/${mid}/start`,{...mstart,len:'<b>'},false,'start bad length');
W(anon,`stats/matches/${mid}/start`,{...mstart,lv:-5},false,'start negative length value');
W(anon,`stats/matches/${mid}/start`,{...mstart,code:'x'.repeat(13)},false,'start long code');
W(anon,`stats/matches/${mid}/start`,{...mstart,name:'Deo family'},false,'start extra field');
const {lv:_lv,...noLv}=mstart;W(anon,`stats/matches/${mid}/start`,noLv,false,'start missing value');
W(anon,`stats/matches/${mid}/end`,{...mend,how:'lost'},false,'end bad how');
W(anon,`stats/matches/${mid}/end`,{...mend,bot:'no'},false,'end bot not boolean');
W(anon,`stats/matches/${mid}/end`,{...mend,rd:1.5},false,'end fractional rounds');
W(anon,`stats/matches/${mid}/end`,{...mend,tb:'x'.repeat(11)},false,'end long tie-break');
W(anon,`stats/matches/${mid}/end`,{...mend,champ:'Aaji'},false,'end extra field (no names)');
W(anon,`stats/matches/${mid}/other`,{at:TS},false,'unknown match part');
W(anon,'stats/matches/short/start',mstart,false,'bad match id');
W(anon,`stats/matches/${mid}`,{start:mstart},false,'whole match node');
R(anon,'stats/matches',false);R(OTHER,'stats/conc',false);R(ADMIN,'stats/matches',true);R(ADMIN,'stats/seen',true);
// A.24: the master pause (cfg/pause) and host keys (cfg/keys, hk/<key>); "creating" a table is its first write
const KEY='abcdefghij',KEY2='klmnopqrst',pres={nick:'Kaka',v:3,ver:'A.24',at:TS};
const withData=(extra,fn)=>{const before=db;db=targaryen.database(rules,{...initial,...extra,t:{...initial.t,...(extra.t||{})}}).with({debug:false});fn();db=before};
// both switches off (no cfg): as today
R(anon,'cfg',true,'anyone reads cfg');R(anon,'cfg/pause',true);
W(anon,'t/fresh1/online/pab12',pres,true,'off: a new table, no key');
W(anon,'t/fresh1/hk',KEY2,true,'off: a key-shaped hk on a new table is fine (not checked)');
W(anon,'t/fresh1/hk','Not a key!',false,'hk must look like a key');W(anon,'t/fresh1/hk',12,false,'hk must be a string');
W(anon,'cfg/pause',true,false,'anon cannot pause');W(OTHER,'cfg/keys',true,false,'another account cannot require keys');W(FAKE,'cfg/pause',true,false,'unverified admin email');
W(ADMIN,'cfg/pause',true,true,'admin pauses');W(ADMIN,'cfg/pause',null,true,'admin unpauses');W(ADMIN,'cfg/keys',true,true,'admin requires keys');
W(ADMIN,'cfg/pause','yes',false,'pause is a boolean');W(ADMIN,'cfg/other',1,false,'unknown cfg field');
R(anon,'hk',false,'nobody lists keys');R(anon,'hk/'+KEY,false,'nobody reads a key');R(OTHER,'hk',false);R(ADMIN,'hk',true);
W(anon,'hk/'+KEY,{name:'Me',at:1},false,'anon cannot make a key');
W(ADMIN,'hk/'+KEY,{name:'Pune cousins',at:TS},true,'admin makes a key');
W(ADMIN,'hk/ABC',{name:'x',at:1},false,'bad key shape');W(ADMIN,'hk/'+KEY,{name:'',at:1},false,'empty name');
W(ADMIN,'hk/'+KEY,{name:'x'.repeat(41),at:1},false,'long name');W(ADMIN,'hk/'+KEY,{name:'x'},false,'missing at');
W(ADMIN,'hk/'+KEY,{name:'x',at:1,uses:3},false,'extra key field');
// tables per key (admin-only stats): k must name a key that exists
withData({hk:{[KEY]:{name:'Pune',at:1}}},()=>{
  W(anon,'stats/tables/abc123',{at:TS,v:'A.24',h:'pab12',k:KEY},true,'table stat with its key');
  W(anon,'stats/tables/abc123',{at:TS,v:'A.24',k:KEY2},false,'a key that does not exist (or was revoked)');
  W(anon,'stats/tables/abc123',{at:TS,v:'A.24',k:'../hk'},false,'k must look like a key');
});
// paused
withData({cfg:{pause:true},hk:{[KEY]:{name:'Pune',at:1}},t:{live1:{state:'{"seats":[]}',online:{pa:{nick:'A'}},host:{k:'pa'}}}},()=>{
  W(anon,'t/fresh2/online/pab12',pres,false,'paused: a new table is refused');
  W(anon,'t/fresh2/hk',KEY,false,'paused: a valid key does not help');
  W(anon,'t/fresh2/acts/-x',{k:'pab12'},false,'paused: no queue write to a missing table (a cleaned-up link)');
  W(anon,'t/fresh2',{state:'{}'},false,'paused: no whole-table write');
  W(anon,'t/live1/state','{"seats":[1]}',true,'paused: a table in progress carries on');
  W(anon,'t/live1/online/pnew1',pres,true,'paused: someone joins a table in progress');
  W(anon,'t/live1/online/pa',null,true,'paused: leaving');
  W(anon,'t/live1/acts/-y',{k:'pa'},true,'paused: a request to the host');
  W(anon,'t/live1/host',{k:'pnew1'},true,'paused: host takeover');
  W(ADMIN,'t/live1',null,true,'paused: cleanup still removes tables');
  R(anon,'t/live1',true,'paused: tables stay readable');
});
// keys required
withData({cfg:{keys:true},hk:{[KEY]:{name:'Pune',at:1}},t:{live2:{state:'{}',online:{pa:{nick:'A'}}},keyed:{hk:KEY,online:{pb:{nick:'B'}}}}},()=>{
  W(anon,'t/fresh3/hk',KEY,true,'keys: a new table with a valid key (its first write)');
  U(anon,'t/fresh3',{hk:KEY,'online/pab12':pres},true,'keys: key and presence in one update');
  W(anon,'t/fresh3/online/pab12',pres,false,'keys: a new table without a key');
  W(anon,'t/fresh3/hk',KEY2,false,'keys: a key that does not exist (revoked)');
  W(anon,'t/fresh3/hk','ABCDEFGHIJ',false,'keys: a malformed key');
  W(anon,'t/fresh3/hk',KEY+'/name',false,'keys: a path inside a key is not a key');
  W(anon,'t/fresh3',{state:'{}'},false,'keys: a whole new table without a key (an A.23 page)');
  W(anon,'t/live2/online/pnew2',pres,true,'keys: joining a table in progress needs no key');
  W(anon,'t/live2/state','{"x":1}',true,'keys: playing needs no key');
  W(anon,'t/keyed/hk',null,true,'keys: the creator deletes the key once its presence is written');
});
withData({cfg:{keys:true,pause:true},hk:{[KEY]:{name:'Pune',at:1}}},()=>{W(anon,'t/fresh4/hk',KEY,false,'paused with keys: refused')});
withData({cfg:{keys:false,pause:false}},()=>{W(anon,'t/fresh5/online/pab12',pres,true,'switches stored as false: as off')});
// A.23 pages' first writes still pass with both switches off
W(anon,'t/fresh6/online/pab12',{nick:'K',v:3,ver:'A.23',at:TS},true,'A.23 presence on a new table');W(anon,'t/fresh6/host',{k:'pab12',at:TS},true,'A.23 host lease on a new table');
// A.22 pages' writes still pass
W(anon,'stats/tables/abc123',{at:TS,v:'A.22'},true,'A.22 table');W(anon,`stats/rounds/${rid}/done`,{...done,v:'A.22'},true,'A.22 done');
W(anon,'junk',1,false,'root junk');
console.log(`rules: ${pass} passed, ${fail} failed`);process.exit(fail?1:0);
