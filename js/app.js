// js/app.js — the game page's script while it is being split into modules (Phase A.15). Step b moved the engine
// (rules, scoring, match, AI) out to js/engine/; steps c and d move the sync and the UI out too.
import { fromStored, toStored, SAVED_SETTINGS, ACTION, ACTION_DATA, LOG_ENTRY } from './model/schema.js?v=A.15';
import { AI_LEVELS, validSavedSettings } from './model/settings.js?v=A.15';
import { SETTLE_MS, turnDeadline, moveForTurn } from './engine/round.js?v=A.15';
import { leaveSeat as engineLeaveSeat } from './engine/match.js?v=A.15';
import { REACTION_EMOJI, ACCEPTED_EMOJI, newGameState, applyPlayerAction, applyQueuedAction, applyHostControl, takeOverAsHost } from './engine/actions.js?v=A.15';
{
const SU=['S','H','C','D'],SYM={S:'♠',H:'♥',D:'♦',C:'♣'},RN=['','A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const EMO=REACTION_EMOJI,EMOK=ACCEPTED_EMOJI;
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m]);
const OKC=/^(1[0-3]|[1-9])[SHDC]$/;
const pc=c=>({r:parseInt(c,10),s:c.slice(-1)});
const pts=c=>pc(c).r;
const red=s=>s==='H'||s==='D';
const clip=s=>String(s||'').trim().slice(0,18);
const ls={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}}};
let pid=ls.get('sl.pid');if(!pid){pid='p'+Math.random().toString(36).slice(2,10);ls.set('sl.pid',pid)}
let nick=ls.get('sl.nick')||'',myKey=pid,S=null,isHost=false,got=false,online=new Set(),pend=null,lastRx=0,myN=0,msg='';
const DEF={hints:true,hintOv:false,think:2,timer:30,ai:'normal',len:{t:'open',v:0}};
const fresh=()=>({phase:'lobby',seats:[],hands:[],rows:{S:null,H:null,D:null,C:null},turn:0,turnAt:0,first:true,last:null,log:'',scores:[],lastPts:[],round:0,lastBy:{},hist:[],seq:{},chat:[],rx:null,host:'',anns:[],mv:0,set:{...DEF}});
const THINK=[1,2,3,4,5],TIMER=[0,15,20,30,45,60],cfg=()=>({...DEF,...(S&&S.set||{})});
const hintsOn=()=>{const o=cfg().hintOv?ls.get('sl.hints'):null;return o==='1'?true:o==='0'?false:cfg().hints!==false};
const clone=o=>JSON.parse(JSON.stringify(o));
const vib=p=>{if(ls.get('sl.vib')!=='0'&&navigator.vibrate)try{navigator.vibrate(p)}catch(e){}};/* vibration can be turned off in ⚙ My settings */

function legal(c){if(!OKC.test(c))return false;const{r,s}=pc(c);if(S.first)return c==='7H';const row=S.rows[s];if(r===7)return!row;return!!row&&(r===row[0]-1||r===row[1]+1)}
const moves=i=>(S.hands[i]||[]).filter(legal);
const seatOf=k=>S?S.seats.findIndex(x=>x.k===k):-1;
const nameOf=i=>S.seats[i]?S.seats[i].name:'?';

/* ---- UI helpers on the stored state S (the UI still reads stored keys; they go away in step d) ---- */
/* per-table event log for the admin's Day view (A.14): host only, fire-and-forget, outside the state so moves stay small */
function tlog(o){if(!isHost||!base)return;try{base.child('log').push({...o,at:firebase.database.ServerValue.TIMESTAMP}).catch(()=>{})}catch(e){}}
const SETTLE=SETTLE_MS;
const LENS=[['open',0],['rounds',3],['rounds',5],['rounds',7],['rounds',10],['pts',100],['pts',150],['pts',200],['pts',300]];
const LR={rounds:[1,50,1],pts:[50,1000,10]};/* custom game length: min, max, step */
const okLen=l=>!!l&&typeof l==='object'&&(l.t==='open'||!!LR[l.t]&&Number.isInteger(l.v)&&l.v>=LR[l.t][0]&&l.v<=LR[l.t][1]);
const lenOf=()=>{const l=cfg().len;return okLen(l)?l:{t:'open',v:0}};
/* rounds until someone reaches a points limit: median of simulated matches with Normal AI players (node tests/ai-sim.js --estimate), limits 50, 100 … 1000 */
const EST={"3":[5,10,16,22,28,34,40,46,52,58,64,70,76,83,89,95,101,107,114,120],"4":[4,9,14,19,25,30,36,41,47,53,58,64,70,75,81,87,93,99,104,110],"5":[4,8,13,17,22,27,32,37,41,46,51,56,61,66,71,76,81,86,91,96],"6":[3,7,12,16,20,25,29,34,38,43,48,52,57,61,66,71,75,80,85,89],"7":[3,7,11,15,19,23,27,31,35,39,44,48,52,56,60,65,68,73,77,81],"8":[3,7,10,14,18,22,26,30,33,37,41,45,49,53,57,61,65,69,73,77]};
function estR(v,n){const a=EST[Math.min(8,Math.max(3,n))],x=Math.max(0,v/50-1),i=Math.min(a.length-2,Math.floor(x)),f=x-i;return Math.max(1,Math.round(a[i]+(a[i+1]-a[i])*f))}
const estTxt=v=>{const n=S&&S.seats.length>=3?S.seats.length:4;return`≈ ${estR(v,n)} rounds with ${n} players`};
/* the host's settings, remembered on this phone for the next table they start */
const SETK=['hints','hintOv','think','timer','ai','len'];
function saveSet(settings){try{const o=toStored(settings,SAVED_SETTINGS),v={};for(const k of SETK)v[k]=o[k];ls.set('sl.set',JSON.stringify(v))}catch(e){}}
const lenTxt=l=>l.t==='rounds'?l.v+' rounds':l.t==='pts'?'points limit '+l.v:'open-ended';
const rec=x=>{if(!x.m||!Array.isArray(x.m.rp))x.m={w:0,rp:[]};return x.m};/* per seat: rounds won, points per finished round */
const sidIx=s=>S.seats.findIndex(x=>x.sid===s);
const moOn=()=>!!S.mo&&S.mo.r===S.round;/* the game-over screen; r guards against a stale one left by an older host */
const inMatch=()=>S.round>0&&!moOn();
const lastRp=i=>{const r=rec(S.seats[i]).rp;return r.length?r[r.length-1]:0};
/* lowest total first; ties: more rounds won, then fewer points in the last round */
const standings=()=>S.seats.map((x,i)=>i).sort((a,b)=>(S.scores[a]||0)-(S.scores[b]||0)||rec(S.seats[b]).w-rec(S.seats[a]).w||lastRp(a)-lastRp(b)||a-b);
const AIL=AI_LEVELS;
/* ---- bridge to the engine (step b): the engine works on readable names (js/model/schema.js); S stays in the stored
   form until the UI moves out, so each engine call converts S, runs, and converts back ---- */
const engineEnv={now:()=>now(),random:()=>Math.random(),emit:engineEvent,newRoundStatsId:()=>db?db.ref('stats/rounds').push().key:null};
function runEngine(fn){const g=fromStored(S);const r=fn(g);S=toStored(g);return r}
function engineEvent(ev){
 if(ev.type==='roundDealt')stat('rounds/'+ev.roundStatsId+'/dealt',{at:TS(),code,round:ev.round,n:ev.players,humans:ev.humans,ai:ev.players-ev.humans,v:VER});
 else if(ev.type==='roundFinished')stat('rounds/'+ev.roundStatsId+'/done',{at:TS(),ms:ev.durationMs,n:ev.players,humans:ev.humans,ai:ev.players-ev.humans,aiWon:ev.aiWon,v:VER});
 else if(ev.type==='log')tlog(toStored(ev.entry,LOG_ENTRY));
 else if(ev.type==='notice')toast(ev.text);
 else if(ev.type==='settingsChanged')saveSet(ev.settings)}
const SETTING_FIELD={hints:'hints',hintOv:'playersCanChangeHints',len:'length',think:'aiThinkSeconds',timer:'turnTimerSeconds',ai:'aiLevel'};
function hostValue(a,v){if(a==='set')return{field:SETTING_FIELD[v.f],value:v.f==='len'&&v.v&&typeof v.v==='object'?{type:v.v.t,value:v.v.v}:v.v};
 if(a==='airep')return{seatId:v&&v.s,level:v&&v.l};if(a==='aiend')return{seatId:v&&v.s};if(a==='ask')return{id:v.id,choice:v.c};return v}
function apply(k,t,d){runEngine(g=>applyPlayerAction(g,k,t,fromStored(d,ACTION_DATA),engineEnv))}
function hostDo(a,v){if(!isHost||!S)return;if(runEngine(g=>applyHostControl(g,a,hostValue(a,v),engineEnv,{isOnline:k=>online.has(k),myId:myKey})))commit()}
function leaveSeat(k){runEngine(g=>engineLeaveSeat(g,k,engineEnv))}
/* ---- networking: Firebase Realtime Database. One device is host (runs the rules); if it goes quiet, another player takes over. ---- */
/* Paste your Firebase web config here (Firebase console → Project settings → Your apps → Web app). */
const FIREBASE_CONFIG={apiKey:"AIzaSyB-AgTdLsovWlfc8xIvSJGMA6azeXGHWF0",authDomain:"badam7-90b56.firebaseapp.com",databaseURL:"https://badam7-90b56-default-rtdb.firebaseio.com",projectId:"badam7-90b56",storageBucket:"badam7-90b56.firebasestorage.app",messagingSenderId:"160409091789",appId:"1:160409091789:web:7506c82ca66aae3a747384"};
let code=(new URLSearchParams(location.search).get('t')||'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,12);
let db=null,base=null,hostRef=null,actsRef=null,remoteS=null,offset=0,loaded=false,hostV=null,hostOk=0;
const PV=2,VER='A.15';let onV={};/* VER: shown to the admin with feedback and stats *//* page version in presence: pages older than 2 have no Pass button, so the host still passes for them */
const now=()=>Date.now()+offset;
const netStatus=t=>{$('net').textContent=t};
/* ---- anonymous stats (Phase A.6): write-once entries that players can't read back. Failures are ignored, so the game never waits on them ---- */
const TS=()=>firebase.database.ServerValue.TIMESTAMP;
function stat(p,v){try{if(db)db.ref('stats/'+p).set(v).catch(()=>{})}catch(e){}}
function visit(){if(!/^p[a-z0-9]{1,12}$/.test(pid))return;const day=new Date().toISOString().slice(0,10),ok=(k,v)=>()=>ls.set(k,v);
 try{if(ls.get('sl.st.p')!=='1')db.ref('stats/players/'+pid).set({at:TS(),v:VER}).then(ok('sl.st.p','1'),()=>{});
  if(ls.get('sl.st.d')!==day)db.ref('stats/visits/'+day+'/'+pid).set(TS()).then(ok('sl.st.d',day),()=>{})}catch(e){}}
function commit(){render();if(!isHost||!base)return;if(now()-hostOk>15000){hostTick();return}S.upd=now();base.child('state').set(JSON.stringify(S)).catch(()=>toast('Could not save — check your connection'))}
function wantHost(){if(!online.has(pid))return false;if(ls.get('sl.host.'+code)==='1')return true;const i=seatOf(pid);return i>=0&&!S.seats[i].bot}
/* Phase A.13: the table's creator (S.owner) gets the table back. A stand-in host hands it back between rounds once the creator
   has been back for 10 s (the creator's phone pings t/<code>/own while it isn't host). In the lobby nothing is urgent, so others
   wait 90 s before taking over from a host who went quiet (20 s elsewhere); the creator may always claim an empty or stale lease. */
let ownAt=0,ownSince=0,emptySince=0;
const imOwner=()=>S&&(S.owner?S.owner===pid:ls.get('sl.host.'+code)==='1');
const ownName=()=>{const i=S.owner?seatOf(S.owner):-1;return i>=0?nameOf(i):S.ownN||'the host'};
function handBack(){const o=S.owner;commit();hostRef.transaction(cur=>cur&&cur.k===pid?{k:o,at:now()}:undefined,(err,ok,snap)=>{const v=snap&&snap.val();if(!err&&v&&v.k!==pid&&isHost)stepDown()},false)}
function hostTick(){if(!hostRef||!loaded)return;
 if(S&&!isHost&&imOwner()&&S.owner)base.child('own').set(firebase.database.ServerValue.TIMESTAMP).catch(()=>{});/* "I'm back" */
 if(isHost&&S&&S.owner&&S.owner!==pid){const back=online.has(S.owner)&&now()-ownAt<12000;ownSince=back?ownSince||now():0;if(back&&now()-ownSince>=10000&&S.phase!=='play'){handBack();return}}else ownSince=0;
 const L=S&&S.phase==='lobby'?90000:20000;
 hostRef.transaction(cur=>{const t=now();if(cur&&cur.k===pid)return{k:pid,at:t};if(!wantHost())return;const own=imOwner();
  if(cur?t-(cur.at||0)>(own?20000:L):own||L===20000||emptySince&&now()-emptySince>=L)return{k:pid,at:t};return},(err,ok,snap)=>{if(err)return;const v=snap&&snap.val(),am=!!v&&v.k===pid;if(am)hostOk=now();if(am&&!isHost)becomeHost();else if(!am&&isHost)stepDown()},false)}
function onQueued(snap){const a=snap.val()||{};snap.ref.remove();if(!isHost)return;if(runEngine(g=>applyQueuedAction(g,fromStored(a,ACTION),engineEnv)))commit()}
function becomeHost(){isHost=true;got=true;netStatus('');let saved={};try{saved=JSON.parse(ls.get('sl.set')||'{}')||{}}catch(e){}
 S=remoteS&&Array.isArray(remoteS.seats)?clone(remoteS):toStored(newGameState(validSavedSettings(fromStored(saved,SAVED_SETTINGS)),ls.get('sl.setup.'+code)==='1'));if(!remoteS)stat('tables/'+code,{at:TS(),v:VER});
 runEngine(g=>takeOverAsHost(g,{playerId:pid,nick},engineEnv));
 hostRef.onDisconnect().remove();actsRef.on('child_added',onQueued);
 if(ls.get('sl.autoseat.'+code)==='1'){ls.set('sl.autoseat.'+code,'');if(seatOf(pid)<0)apply(pid,'join',{nick})}
 keepAwake();commit();verCheck()}
function stepDown(){isHost=false;actsRef.off('child_added',onQueued);try{hostRef.onDisconnect().cancel()}catch(e){}if(remoteS)S=remoteS;render()}
function startTable(){base=db.ref('t/'+code);hostRef=base.child('host');actsRef=base.child('acts');S=fresh();render();showInvite();netStatus('Connecting…');
 const me=base.child('online/'+pid);
 db.ref('.info/connected').on('value',s=>{if(s.val()===true){me.onDisconnect().remove();me.set({nick:nick||'',v:PV,ver:VER,at:firebase.database.ServerValue.TIMESTAMP});netStatus(hostV?'':'Opening the table…');setTimeout(hostTick,300)}else netStatus('Reconnecting…')});
 base.child('online').on('value',s=>{onV=s.val()||{};online=new Set(Object.keys(onV));if(!isHost)render()});
 hostRef.on('value',s=>{hostV=s.val();emptySince=hostV?0:emptySince||now();if(isHost){if(hostV&&hostV.k!==pid)stepDown();return}netStatus(hostV?'':(loaded&&S.seats.length?(S.phase==='lobby'&&!imOwner()?'The host stepped away — if they’re not back in about a minute and a half, someone takes over…':'The host stepped away — someone will take over in a few seconds…'):'Waiting for the host to open the table…'))});
 base.child('own').on('value',s=>{ownAt=+s.val()||0});
 base.child('state').on('value',snap=>{const v=snap.val();let st=null;try{st=typeof v==='string'?JSON.parse(v):null}catch(e){}if(st&&!Array.isArray(st.seats))st=null;remoteS=st;
  const first=!loaded;loaded=true;
  if(first&&!st&&ls.get('sl.host.'+code)!=='1'){closed('This table doesn’t exist yet, or it has closed.');return}
  if(first&&st&&now()-(st.upd||0)>12*3600e3&&ls.get('sl.host.'+code)!=='1'){closed('This table has closed.');return}
  if(first)hostTick();
  if(!isHost&&st){S=st;got=true;if(pend&&(S.phase!=='play'||S.turn!==seatOf(pid)))pend=null;render()}});
 setInterval(hostTick,5000)}
function closed(msg){$('me').classList.remove('mine');document.querySelector('.felt').classList.remove('mine');$('chT').innerHTML=$('chB').innerHTML='';isHost=false;stopShow();try{base.child('online/'+pid).remove()}catch(e){}base.off();S=null;$('invite').hidden=true;$('status').textContent=msg;
 $('mid').innerHTML='<div class="panel"><p>Ask the host for a fresh link, or start your own table.</p><div class="btns"><button data-a="host">Start a new table</button></div></div>'}
async function keepAwake(){if(keepAwake.on)return;keepAwake.on=1;const req=async()=>{try{if(navigator.wakeLock)await navigator.wakeLock.request('screen')}catch(e){}};await req();document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')req()})}
function showInvite(){const link=location.origin+location.pathname+'?t='+code;$('invite').hidden=false;$('ilink').textContent=link;
 $('wa').href='https://wa.me/?text='+encodeURIComponent('Satti Lavani! 🃏 Tap to join our table, type your name and take a seat: '+link)}
function goTable(c,seat,fresh){ls.set('sl.host.'+c,'1');if(fresh)ls.set('sl.setup.'+c,'1');/* a new table starts on the setup screen */ls.set('sl.lasthost',c);if(seat)ls.set('sl.autoseat.'+c,'1');location.href=location.pathname+'?t='+c}
const newCode=()=>Math.random().toString(36).slice(2,8);
function quit(then){if(S&&base){if(isHost){leaveSeat(pid);commit();hostRef.remove()}else if(seatOf(pid)>=0)actsRef.push({k:pid,t:'leave',d:{},nick});base.child('online/'+pid).remove()}
 ls.set('sl.host.'+code,'');if(ls.get('sl.lasthost')===code)ls.set('sl.lasthost','');setTimeout(then,700)}
function leaveTable(){quit(()=>{location.href=location.pathname})}
function newTable(){const seated=!S||seatOf(pid)>=0||!S.seats.length;quit(()=>goTable(newCode(),seated,true))}
function landing(){const last=ls.get('sl.lasthost');$('status').textContent='Start a table, then share the link on WhatsApp';
 $('mid').innerHTML=`<div class="panel"><h2>Host a game</h2><p>Start a table on this phone or computer, then send the invite link to the family. Nobody needs an account.</p><div class="btns"><button data-a="host">Start a new table</button>${last?`<button class="alt" data-a="reopen">Reopen my last table</button>`:''}</div><p class="note">Got a link from someone? Just open it — it brings you straight to their table.</p></div>`}
const awayT={};let tickAt=0,hold=0;
setInterval(()=>{const t=now();if(t-tickAt>3000)hold=t+2500;tickAt=t;/* just woke up: let queued taps arrive before any timeout */
 if(!isHost||!S||S.phase!=='play'||t<hold||t-hostOk>15000)return;const i=S.turn,x=S.seats[i];if(!x)return;
 const away=!x.bot&&!online.has(x.k)&&x.k!==myKey;if(away)awayT[x.k]=awayT[x.k]||t;else delete awayT[x.k];
 const d=turnDeadline(fromStored(S),{isAway:away,awayForMs:away?t-awayT[x.k]:0,isMe:x.k===myKey,pageProtocol:(onV[x.k]||{}).v});
 if(t-S.turnAt<d.dueMs)return;if(runEngine(g=>moveForTurn(g,d.reason,engineEnv)))commit()},250);

/* ---- player actions ---- */
function act(t,d){if(isHost){apply(pid,t,{...d,nick});pend=null;commit();return}
 if(!actsRef){toast('Not connected yet — hang on a moment');pend=null;render();return}actsRef.push({k:pid,t,d:d||{},nick}).catch(()=>toast('Could not send — check your connection'))}

/* ---- render ---- */
const card=(c,cls='')=>{const{r,s}=pc(c);return`<span class="cd ${red(s)?'r':''} ${cls}" data-c="${c}"><b>${RN[r]}</b><i>${SYM[s]}</i></span>`};
const lbl=c=>`<u class="${red(pc(c).s)?'rd':''}">${RN[pc(c).r]}${SYM[pc(c).s]}</u>`;
let stampP=null;/* last pass, so the stamp on the player's chip survives redraws */
let boardSig='',animKey=null;const rm=matchMedia('(prefers-reduced-motion: reduce)');
const PCOL=['#e8590c','#1c7ed6','#2f9e44','#ae3ec9','#f59f00','#0c8599','#d6336c','#5c7cfa'],pcol=i=>PCOL[i%8];
function fly(i,c,mine){const chip=document.querySelector(`.chip[data-p="${i}"]`);
 if(c==='pass'){if(chip)chip.animate([{transform:'none'},{transform:'translateX(-6px)'},{transform:'translateX(6px)'},{transform:'none'}],{duration:380,iterations:2});return}
 const el=document.querySelector(`#board [data-c="${c}"]`),src=i===mine?$('hand'):chip;if(!el||!src)return;
 const end=S.phase==='over',a=src.getBoundingClientRect(),b=el.getBoundingClientRect(),dx=a.left+a.width/2-(b.left+b.width/2),dy=a.top+a.height/2-(b.top+b.height/2),rot=(i%2?1:-1)*(160+Math.random()*120);
 el.style.zIndex=50;const fb=document.querySelector('.felt').getBoundingClientRect(),mx=fb.left+fb.width/2-(b.left+b.width/2),my=fb.top+fb.height/2-(b.top+b.height/2);
 const an=el.animate(end?[{transform:`translate(${dx}px,${dy}px) rotate(${rot/8}deg) scale(.6)`,opacity:.6},{transform:`translate(${mx}px,${my}px) scale(1.9)`,opacity:1,offset:.45},{transform:`translate(${mx}px,${my}px) scale(1.9)`,offset:.72},{transform:'none',opacity:1}]:[{transform:`translate(${dx}px,${dy}px) rotate(${rot}deg) scale(.55)`,opacity:.4},{transform:`translate(${dx*.25}px,${dy*.25-30}px) rotate(${rot*.15}deg) scale(1.15)`,opacity:1,offset:.7},{transform:'none',opacity:1}],{duration:end?2400:750,easing:end?'ease-in-out':'cubic-bezier(.2,.75,.25,1)'});
 an.onfinish=()=>{if(!end)el.style.zIndex=pc(c).r+1};if(chip)chip.animate([{transform:'scale(1)'},{transform:'scale(1.08)'},{transform:'scale(1)'}],{duration:300})}
const audio=()=>{actx=actx||new (window.AudioContext||window.webkitAudioContext)();if(actx.state==='suspended')actx.resume();return actx};
function tones(list,type='sine',vol=.3,len=.6){if(!bellOn)return;try{const x=audio(),t0=Date.now(),go=()=>{const t=x.currentTime;list.forEach(([f,d,l=len])=>{const o=x.createOscillator(),g=x.createGain();o.type=type;o.frequency.value=f;g.gain.setValueAtTime(0,t+d);g.gain.linearRampToValueAtTime(vol,t+d+.01);g.gain.exponentialRampToValueAtTime(.001,t+d+l);o.connect(g).connect(x.destination);o.start(t+d);o.stop(t+d+l+.1)})};if(x.state==='running')go();else x.resume().then(()=>{if(Date.now()-t0<400)go()}).catch(()=>{})}catch(e){}}
const chime=()=>{tones([[784,0],[1175,.16]],'sine',.2,.5);vib([60,50,60])};
const softS=()=>tones([[587,0,.22],[880,.07,.3]],'sine',.14),wrongS=()=>tones([[311,0,.22],[233,.2,.45]],'triangle',.26);
const playS=()=>tones([[1175,0,.1]],'sine',.07),passS=()=>tones([[247,0,.09],[196,.08,.12]],'triangle',.11);
const buzz=()=>tones([[170,0],[130,.16]],'square',.16,.2),tickS=()=>tones([[1050,0]],'square',.09,.06);
function bad(el,m){const r=el.getBoundingClientRect(),x=document.createElement('div');x.className='bad';x.textContent='✗';x.style.cssText=`left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;document.body.appendChild(x);setTimeout(()=>x.remove(),800);buzz();vib(90);if(m)toast(m)}
let bellOn=ls.get('sl.bell')!=='0',actx=null,prevCnt=null,prevRound=-1;
const ding=()=>tones([[880,0],[1320,.18]],'sine',.35,1.2);
/* only under a host on an older page, which doesn't make the calls itself */
function bellCheck(){if(S.phase!=='play'||Array.isArray(S.anns)){prevCnt=null;return}const cnt=S.seats.map((x,i)=>(S.hands[i]||[]).length);if(prevCnt&&prevRound===S.round){const hit=cnt.findIndex((n,i)=>n===2&&prevCnt[i]>2);if(hit>=0){ding();toast('🔔 '+nameOf(hit)+' has only 2 cards left!')}}prevCnt=cnt;prevRound=S.round}
const chipBadge=i=>{if(S.phase!=='play')return'';const n=(S.hands[i]||[]).length;if(n<1||n>2)return'';const d=(S.decl||{})[i];if(d&&d.n===n)return`<span class="${d.s}">${d.s==='sure'?'Sure':'Not sure'}</span>`;return`<span class="two">${n} left!</span>`};
let lastChat=null,lastHist='',unread=0;
function bubble(html,key){const b=document.createElement('div');b.className='bub';b.innerHTML=html;const box=$('bubbles');if(key)for(const o of[...box.children])if(o.dataset.k===key)o.remove();b.dataset.k=key||'';box.appendChild(b);while(box.children.length>2)box.firstChild.remove();setTimeout(()=>b.remove(),5100)}
/* one notice per player: a newer call replaces the older one; shown once the card has landed */
const annSeen=new Set();let annReady=false;
function callCheck(){if(!got)return;const l=(Array.isArray(S.anns)?S.anns:[]).slice();if(S.ann&&!S.ann.id)l.push({...S.ann,id:'o'+S.ann.at});let k=0;
 for(const a of l){if(annSeen.has(a.id))continue;annSeen.add(a.id);if(!annReady)continue;const rd=S.round;
  setTimeout(()=>{if(!S||S.phase!=='play'||S.round!==rd||!S.seats[a.i])return;const me=a.i===seatOf(myKey),who=`<b>${me?'You':esc(nameOf(a.i))}</b>`,sure=a.s==='sure';
   bubble(a.now?`🔔 ${who} ${me?'are':'is'} now <span class="cs">SURE!</span>`:`🔔 ${who}: ${a.n} card${a.n>1?'s':''} left — <span class="${sure?'cs':'cn'}">${sure?'Sure':'Not sure'}</span>`,'call'+a.i);sure?ding3():ding()},Math.max(0,flash?flash.until-Date.now()-500:0)+700*k++)}
 annReady=true}
const ding3=()=>tones([[988,0],[1319,.12],[1760,.24]],'triangle');

/* changes on every play or pass (hist itself is capped, so its length is not enough) */
const moveKey=()=>{const l=(S.hist||[]).slice(-1)[0];return[S.round,S.mv||0,(S.hist||[]).length,l?l.i+l.c:''].join(':')};
let tickSec=-1,flash=null;
/* false while the last move is still settling on this screen */
const live=()=>!flash||Date.now()>=flash.until;
function flashMove(){const l=(S.hist||[]).slice(-1)[0],k=moveKey();if(k===flashMove.k)return;const was=flashMove.k;flashMove.k=k;if(!was||!got)return;if(!l||S.phase==='lobby'){flash=null;return}
 const au=S.last&&S.last.i===l.i?S.last.auto:'',who=l.i===seatOf(myKey)?'You':nameOf(l.i),p=l.c==='pass';
 if(!p&&!OKC.test(l.c))return;flash={i:l.i,c:l.c,au,at:Date.now(),cls:p?'ps':'ok',tx:who+(p?' passed':' played '+RN[pc(l.c).r]+SYM[pc(l.c).s])+(au==='time'?' — time’s up':au==='away'?' (AI stood in)':''),until:Date.now()+(S.phase==='over'?finMs():p?SETTLE.pass:SETTLE.play)};{const f=flash;setTimeout(()=>{if(S&&flash===f)render()},f.until-Date.now()+30)}if(p)stampP={i:l.i,at:Date.now()};(l.i===seatOf(myKey)?p?wrongS:softS:p?passS:playS)()}
/* seats around the felt: you at the bottom right, then clockwise — bottom row leftwards, top row rightwards */
function ring(){const n=S.seats.length,me=Math.max(0,seatOf(myKey)),o=S.seats.map((x,k)=>(me+k)%n),nb=Math.floor(n/2);return{bot:o.slice(0,nb).reverse(),top:o.slice(nb)}}
const isUp=x=>x.bot||online.has(x.k)||x.k===myKey;
function chip(i){const x=S.seats[i],t=Date.now(),play=S.phase==='play',f=flash&&flash.i===i&&t<flash.until?flash:null,on=play&&S.turn===i&&live(),n=(S.hands[i]||[]).length,up=isUp(x),c=(S.lastBy||{})[i],me=i===seatOf(myKey);
 const nm=x.name.replace(/ \(AI\)$/,''),last=!c?'':c==='pass'?'pass':OKC.test(c)?lbl(c):'',bg=chipBadge(i),st=play&&stampP&&stampP.i===i&&t-stampP.at<2600;
 return`<div class="chip ${f?f.cls:on?'on':''} ${up?'':'away'}" data-p="${i}" style="--pc:${pcol(i)}" title="${esc(x.name)}"><span class="chin"><b>${me?'You':esc(nm)}</b><span><i class="cnt" title="cards left">${n}</i>${x.bot?'<em class="tag">AI</em>':up?'':'<small>away</small>'}${last}</span></span>${rxBadge[i]&&t<rxBadge[i].until?`<span class="rxb">${rxBadge[i].e}</span>`:''}${bg?`<span class="bdg">${bg}</span>`:''}${f&&f.cls==='ok'?`<span class="played ${red(pc(f.c).s)?'rd':''}">${f.au==='time'?'⏱ ':''}${RN[pc(f.c).r]}${SYM[pc(f.c).s]}</span>`:''}${st?'<span class="pstamp"><b>PASS</b></span>':''}</div>`}
let chipSig='';
/* redraw chips only when they change, and resume running animations where they were */
function chips(){if(!S||S.phase==='lobby'||!(S.hands||[]).length){if(chipSig){chipSig='';$('chT').innerHTML=$('chB').innerHTML=''}return}
 const r=ring(),h=[r.top.map(chip).join(''),r.bot.map(chip).join('')],sg=h.join('|');if(sg!==chipSig){chipSig=sg;$('chT').innerHTML=h[0];$('chB').innerHTML=h[1];
  document.querySelectorAll('.chip .played').forEach(e=>{e.style.animationDelay=-(Date.now()-flash.at)+'ms'});document.querySelectorAll('.chip .pstamp').forEach(e=>{e.style.animationDelay=-(Date.now()-stampP.at)+'ms'})}}
/* ms left on the current turn's timer; null when there is no countdown, or it is not yet in the last 15 s */
const CDMS=15000;
function turnLeft(){const x=S&&S.phase==='play'&&S.seats[S.turn],t=S&&S.set&&S.set.timer;if(!x||x.bot||!isUp(x)||!t)return null;const l=Math.max(0,S.turnAt+t*1000-now());return l>CDMS?null:l}
function turnLine(){const x=S.seats[S.turn];if(fin()){const l=(S.hist||[]).slice(-1)[0];return l&&OKC.test(l.c)?`<b class="fin">🏁 Final card! ${l.i===seatOf(myKey)?'You go':esc(nameOf(l.i))+' goes'} out with <span class="${red(pc(l.c).s)?'rd':''}">${RN[pc(l.c).r]}${SYM[pc(l.c).s]}</span></b>`:''}if(!x)return'';if(!live())return esc(flash.tx);if(S.turn===seatOf(myKey))return`<b>Your turn</b> <span id="cd" aria-hidden="true"></span>${hintsOn()?`<small>${moves(S.turn).length?'Tap a glowing card':'No card fits — press Pass'}</small>`:''}`;return esc(x.name)+(isUp(x)?'’s turn':' is away — AI will play')}
function tickUI(){const say=t=>{if($('turnt').textContent!==t)$('turnt').textContent=t};chips();if(!S||S.phase!=='play'||!S.seats[S.turn]){say(S&&S.phase==='over'&&flash&&Date.now()<flash.until?flash.tx:'');return}
 const me=S.turn===seatOf(myKey)&&live(),l=turnLeft(),sec=l===null?null:Math.ceil(l/1000),x=S.seats[S.turn];
 say(flash&&Date.now()<flash.until?flash.tx:me?'Your turn':x.name+(isUp(x)?'’s turn':' is away'));
 const c=document.querySelector('.chip.on');if(c)c.style.setProperty('--p',l===null?1:(rm.matches?sec*1000:l)/CDMS);
 const cd=$('cd');if(cd){const t=sec===null?'':sec+'s';if(cd.textContent!==t)cd.textContent=t;cd.className=sec!==null&&sec<=5?'low':''}
 if(me&&sec!==null&&!pend&&sec>=1&&sec<=5&&sec!==tickSec)tickS();tickSec=sec}
setInterval(tickUI,100);
/* ---- end-of-round show: runs on each device, only when this device saw the round end ---- */
const fin=()=>!!show&&!show.open,finMs=()=>rm.matches?2800:4800;/* the final card gets its moment before the show */
let show=null;/* null = none; else {round,ord,k,open} — the scores panel waits until it closes */
const sortH=h=>(h||[]).filter(c=>OKC.test(c)).slice().sort((x,y)=>SU.indexOf(pc(x).s)-SU.indexOf(pc(y).s)||pc(x).r-pc(y).r);
const minis=h=>h.map(c=>`<span class="mini ${red(pc(c).s)?'rd':''}">${RN[pc(c).r]}${SYM[pc(c).s]}</span>`).join('');
function startShow(){stopShow();const me=show={round:S.round,k:0,open:false,tm:[],ord:S.seats.map((x,i)=>i).filter(i=>i!==S.winner).sort((a,b)=>(S.lastPts[a]||0)-(S.lastPts[b]||0)||a-b)};
 const at=(ms,f)=>me.tm.push(setTimeout(()=>{if(show===me&&S)f()},ms));
 tones([[392,0,.5],[440,.6,.5],[494,1.2,.5],[523,1.8,.4],[784,2.3,1.2]],'triangle',.2);
 at(finMs(),()=>{me.open=true;render();const mine=seatOf(myKey),w=S.winner;$('show').innerHTML=`<div class="shwin"><span>🏆</span><h2>${w===mine?'You win':esc(nameOf(w))+' wins'} round ${S.round}!</h2><p>First one out — 0 points${showTot(w,1)}</p></div><ol id="reveal" aria-live="polite"></ol><p class="shtip">Tap to skip</p>`;
  $('show').hidden=false;$('show').scrollTop=0;tones([[523,0,.18],[659,.15,.18],[784,.3,.18],[1047,.45,.5],[784,.8,.16],[1047,.95,1.1],[1319,.95,1.1]],'triangle',.22);confetti();
  if(rm.matches)revealAll();else me.ord.forEach((i,k)=>at(2600+k*1600,()=>reveal(k)))})}
function reveal(k){if(!show||show.k!==k)return;show.k=k+1;const i=show.ord[k],p=j=>S.lastPts[j]||0,rank=2+show.ord.filter(j=>p(j)<p(i)).length,h=sortH(S.hands[i]),li=document.createElement('li');li.style.setProperty('--pc',pcol(i));
 const bu=bustOn();li.innerHTML=`<b>${rank}. ${esc(nameOf(i))}${i===seatOf(myKey)?' (you)':''}${bustMe(bu,S.seats[i])?' <span class="bustm" aria-label="busted the limit">💥</span>':''}</b><strong>+${S.lastPts[i]||0} pts${showTot(i)}</strong><span class="minis">${minis(h)}</span>`;$('reveal').appendChild(li);
 tones([[440+k*45,0],[660+k*45,.1]],'triangle',.18,.35);
 if(show.k>=show.ord.length){const b=document.createElement('button');b.type='button';b.className='shbtn';b.dataset.a='showx';b.textContent='See scores';$('show').querySelector('.shtip').replaceWith(b);if(bu){const d=document.createElement('div');d.className='bustb';d.setAttribute('role','status');d.textContent=bustTxt();$('reveal').after(d);boing()}const me=show;me.tm.push(setTimeout(()=>{if(show===me)closeShow()},bu?11000:9000));if(document.activeElement===document.body)try{b.focus({preventScroll:true})}catch(e){}}
 const box=$('show');box.scrollTo({top:box.scrollHeight,behavior:rm.matches?'auto':'smooth'})}
/* totals in the round show; in a points-limit match the limit is named and totals at or over it stand out. Sudden death doesn't change totals */
function showTot(i,hd){if(S.sdr===S.round)return'';const L=lenOf(),t=S.scores[i]||0,o=L.t==='pts'&&t>=L.v;return` · <em class="tot${o?' over':''}">${t} total</em>${hd&&L.t==='pts'?' · Limit '+L.v:''}`}
function boing(){tones([[330,.35,.12],[220,.47,.14],[392,.62,.1],[262,.72,.12],[175,.84,.45]],'sine',.22)}/* comic, made in the browser */
function revealAll(){if(!show)return;show.tm.forEach(clearTimeout);while(show&&show.k<show.ord.length)reveal(show.k)}
function stopShow(){if(show)show.tm.forEach(clearTimeout);show=null;$('show').hidden=true;$('show').innerHTML='';document.querySelectorAll('.conf').forEach(x=>x.remove())}
function closeShow(){stopShow();render();const m=$('mid');try{m.scrollIntoView({block:'start',behavior:rm.matches?'auto':'smooth'})}catch(e){}}
function confetti(){if(rm.matches)return;for(let n=0;n<70;n++){const d=document.createElement('i');d.className='conf';d.style.cssText=`left:${Math.random()*100}vw;background:${PCOL[n%8]}`;document.body.appendChild(d);
 const an=d.animate([{transform:'none',opacity:1},{transform:`translate(${(Math.random()-.5)*220}px,${innerHeight+60}px) rotate(${(Math.random()-.5)*1800}deg)`,opacity:.9}],{duration:2400+Math.random()*2200,delay:Math.random()*1400,easing:'cubic-bezier(.25,.5,.6,1)',fill:'backwards'});an.onfinish=()=>d.remove()}}
const AIN={easy:'Easy',normal:'Normal',hard:'Hard'};
const lvlOf=x=>AIL.includes(x.lvl)?x.lvl:cfg().ai;/* AI players added before A.8 (or by an older host) have no lvl: table level */
const aiTag=x=>x.bot?`<span class="tag">AI${x.lvl||S.set&&S.set.ai?' · '+AIN[lvlOf(x)]:''}</span>`:'';
/* Phase A.11: the host picks each AI's level when adding it, and changes it by tapping its tag (lobby and end-of-round screen) */
/* always visible, radio buttons: one level is always on */
const lvlBtns=(a,cur,ex)=>AIL.map(l=>`<button type="button" role="radio" data-a="${a}" data-l="${l}"${ex} aria-checked="${l===cur}">${AIN[l]}</button>`).join('');
const addAI=()=>`<div class="addai"><button class="alt" data-a="bot">Add AI player</button><span class="lvls" role="radiogroup" aria-label="Level for the AI players you add">${lvlBtns('ailvl',cfg().ai,'')}</span><small>Easy plays at random, Normal like a casual player, Hard blocks and plans ahead.</small></div>`;
/* limit busted (points-limit matches): who crossed the limit this round. The host stores it at the round end */
function bustOn(){const b=S&&S.bust;return b&&b.r===S.round&&S.phase==='over'&&Array.isArray(b.l)&&b.l.length?b:null}
const bustMe=(b,x)=>b&&b.l.some(y=>x&&(y.sid&&y.sid===x.sid||y.k===x.k));
function bustTxt(){const b=bustOn();if(!b)return'';const i=seatOf(myKey),sid=i>=0?S.seats[i].sid:null,l=b.l.slice(0,8);
 return`💥 ${andList(l.map((x,j)=>sid&&x.sid===sid?(j?'you':'You'):String(x.name||'?')))} busted the limit — ${andList(l.map(x=>String(+x.t||0)))} points! 😜`}
/* progress of the match: "Round 3 of 5", "Limit 150 · highest: Kaka 118", or the sudden death */
function progTxt(){if(!S.round||S.fr==null||moOn())return'';if(S.sd&&S.sd.length)return'Sudden death: '+S.sd.map(sidIx).filter(i=>i>=0).map(i=>esc(nameOf(i))).join(' vs ');
 const L=lenOf();if(L.t==='rounds')return S.phase==='play'&&S.sdr!==S.round?`Round ${Math.min(S.fr+1,L.v)} of ${L.v}`:`${S.fr} of ${L.v} rounds played`;
 if(L.t==='pts'){const i=S.scores.reduce((b,p,j)=>(p||0)>(S.scores[b]||0)?j:b,0);return`Limit ${L.v} · highest: ${esc(nameOf(i))} ${S.scores[i]||0}`}return''}
const endBtn=()=>isHost&&inMatch()?`<button class="x" data-a="endm">${lenOf().t==='open'&&!(S.sd&&S.sd.length)?'End game':'End match'}</button>`:'';
/* "Take a seat"; during a match it asks the host, who decides which seat and how many points */
function seatAsk(){if(seatOf(myKey)>=0)return'';if((S.wait||[]).some(w=>w.k===myKey))return'<p class="note">You’ll be seated when the next round is dealt.</p>';
 if((S.asks||[]).some(a=>a.t==='join'&&a.k===myKey))return'<p class="note">Waiting for the host to seat you…</p>';
 const im=inMatch();return`<button data-a="join" ${!im&&S.seats.length>=8?'disabled':''}>${im?'Ask to take a seat':'Take a seat'}</button>`}
const nmS=x=>esc(String(x.name).replace(/ \(AI\)$/,''))+(x.bot?' <span class="tag">AI</span>':'')+(x.k===myKey?' (you)':'');
const podium=r=>`<div class="pod">${[1,0,2].filter(j=>r[j]).map(j=>`<div class="p${j+1}"><span>${['🥇','🥈','🥉'][j]}</span><b>${nmS(r[j])}</b><small>${r[j].total} pts</small><i></i></div>`).join('')}</div>`;
const TBT={wins:'tied on points, more rounds won',last:'tied on points and rounds won, fewer points in the last round',sd:'decided by sudden death'};
function moPanel(){const mo=S.mo,won=mo.how==='won',r=mo.rows,mine=seatOf(myKey),f1=v=>v==null?'—':String(Math.round(v*10)/10),rs=n=>n+' round'+(n===1?'':'s');
 return`<div class="panel"><h2>${won?'🏆 '+(r[0].k===myKey?'You win':esc(r[0].name)+' wins')+' the match!':'Match ended early'}</h2><p class="note">${won?`${mo.len.t==='pts'?'Points limit '+mo.len.v+' · ':mo.len.t==='open'?'Open-ended · ':''}${rs(mo.fr)}${TBT[mo.tb]?' · '+TBT[mo.tb]:''}`:`Standings after ${rs(mo.fr)}. No champion.`}</p>${won?podium(r):''}${bustTxt()?`<p class="bustl">${esc(bustTxt())}</p>`:''}
 <table><thead><tr><th>#</th><th>Player</th><th class="n">Total</th><th class="n">Won</th><th class="n">Avg</th><th class="n">Worst</th></tr></thead><tbody>${r.map((x,j)=>`<tr><td>${j+1}</td><td>${nmS(x)}${bustMe(bustOn(),x)?' 💥':''}</td><td class="n"><b>${x.total}</b></td><td class="n">${x.w}</td><td class="n">${f1(x.avg)}</td><td class="n">${x.worst==null?'—':x.worst}</td></tr>`).join('')}</tbody></table>
 <p class="note">Won = rounds won · Avg = average points per round · Worst = most points in one round</p>
 ${isHost?'<div class="btns"><button data-a="again">Play again</button><button class="alt" data-a="tolobby">Back to lobby</button></div><p class="note">Both start a new game with everyone at 0. Play again keeps the players and settings and deals at once if everyone is here.</p>':'<p class="note">Waiting for the host to start the next game.</p>'}
 <div class="btns">${mine<0?seatAsk():''}<button class="alt" data-a="newtable">Start my own table</button>${mine>=0?'<button class="x" data-a="leave">Leave table</button>':''}</div></div>`}
/* champion show: on each phone that sees the match end, after the round show */
let champSeen;
function champCheck(){if(!got)return;const mo=moOn()?S.mo:null,id=mo?mo.id:'';if(champSeen===undefined){champSeen=id;return}if(!mo||id===champSeen||show)return;champSeen=id;if(mo.how==='won')startChamp()}
function startChamp(){const mo=S.mo,r=mo.rows,c=r[0],me=show={champ:true,id:mo.id,round:S.round,k:0,ord:[],open:true,tm:[]};
 $('show').innerHTML=`<div class="shwin"><span>🏆</span><h2>${c.k===myKey?'You are':esc(c.name)+' is'} the champion!</h2><p>${c.total} points after ${mo.fr} round${mo.fr===1?'':'s'}${TBT[mo.tb]?' · '+TBT[mo.tb]:''}</p></div>${podium(r)}<button type="button" class="shbtn" data-a="showx">See final standings</button>`;
 $('show').hidden=false;$('show').scrollTop=0;
 tones([[523,0,.22],[523,.22,.12],[523,.36,.12],[659,.5,.5],[523,1,.22],[659,1.22,.22],[784,1.45,1.3],[1047,1.45,1.3],[1319,1.45,1.3]],'triangle',.22);confetti();
 me.tm.push(setTimeout(()=>{if(show===me)confetti()},1700));me.tm.push(setTimeout(()=>{if(show===me)closeShow()},14000))}
/* the host's decisions about seats during a match: one at a time, at the top */
const askSeen=new Set();let askReady=false;
/* the host's own questions about AI seats during a match (on this phone only) */
let hq=null;const ordN=n=>n+(n%10===1&&n%100!==11?'st':n%10===2&&n%100!==12?'nd':n%10===3&&n%100!==13?'rd':'th');
function hqHTML(){if(!hq||!isHost||!S||!inMatch()||S.phase!=='lobby'){hq=null;return''}const b=(c,t,cls='')=>`<button type="button" class="${cls}" data-a="hq" data-c="${c}">${t}</button>`,hi=Math.max(0,...S.scores);
 if(hq.t==='add'){if(S.seats.length>=8){hq=null;return''}return`<div class="cph"><b>Add an AI player (${AIN[cfg().ai]})?</b></div><p>The match has started, so a new player can’t start at 0.</p><div class="btns">${b('hi','Add at the highest total ('+hi+')')}${b('end','End match, new game','x')}${b('cancel','Cancel','x')}</div>`}
 const i=sidIx(hq.sid),x=S.seats[i];if(!x||!x.bot){hq=null;return''}const nm=esc(x.name.replace(/ \(AI\)$/,'')),p=S.scores[i]||0,n=S.seats.length-1;
 return`<div class="cph"><b>Remove ${esc(x.name)}?</b></div><p>${nm} has ${p} points (${ordN(standings().indexOf(i)+1)}). The match has started, so choose:</p><p class="note">Replace with a new AI that keeps the ${p} points:</p><div class="btns">${AIL.map(l=>b('rep:'+l,'New AI · '+AIN[l],'alt')).join('')}</div><div class="btns">${b('only','Remove only — the match goes on without '+nm,'alt')}${b('end','End match, new game','x')}${b('cancel','Cancel','x')}</div>${n<3?`<p class="note">Only ${n} players left — add someone to keep playing.</p>`:''}`}
function askBox(){const el=$('ask'),hh=hqHTML();if(hh){if(el.dataset.sg!==hh||el.hidden){el.dataset.sg=hh;el.innerHTML=hh;el.hidden=false}return}
 const l=isHost&&S?S.asks||[]:[],q=l[0];for(const a of l)if(!askSeen.has(a.id)){askSeen.add(a.id);if(askReady){ding();toast(a.t==='join'?a.name+' wants to join':a.name+' left the table')}}askReady=true;
 if(!q){if(!el.hidden){el.hidden=true;el.innerHTML=''}return}
 const hi=Math.max(0,...S.scores),b=(c,t,cls='')=>`<button type="button" class="${cls}" data-a="ask" data-id="${esc(q.id)}" data-c="${esc(c)}">${t}</button>`;let h;
 if(q.t==='left'){const i=sidIx(q.sid);h=`<p><b>${esc(q.name)}</b> left. The AI plays on and keeps their ${i>=0?S.scores[i]||0:0} points.</p><div class="btns">${b('ok','OK')}${b('hi','Start at the highest total ('+hi+')','alt')}${b('end','End match, new game','x')}</div>`}
 else{const ai=S.seats.map((x,i)=>i).filter(i=>S.seats[i].bot),full=S.seats.length+(S.wait||[]).length>=8;
  h=`<p><b>${esc(q.name)}</b> wants to join the match.</p><div class="btns">${ai.map((i,n)=>b('seat:'+S.seats[i].sid,`Take ${esc(nameOf(i).replace(/ \(AI\)$/,''))}’s seat (${S.scores[i]||0} pts)`,n?'alt':'')).join('')}${full?'':b('new',`New seat at the highest total (${hi})${S.phase==='play'?', from the next round':''}`,ai.length?'alt':'')}${b('end','End match, new game','x')}${b('no','Not now','x')}</div>`}
 const sg=JSON.stringify([q,hi,S.scores,S.phase,S.seats.map(x=>x.bot)]);if(el.dataset.sg===sg&&!el.hidden)return;el.dataset.sg=sg;
 el.innerHTML=`<div class="cph"><b>${q.t==='left'?'A player left':'Someone wants to join'}</b>${l.length>1?`<small class="note">+${l.length-1} more</small>`:''}</div>${h}`;el.hidden=false}
/* ---- settings (Phase A.10): ⚙ panel (my settings for everyone, table settings for the host), setup screen, summary line ---- */
let gearOpen=false,lenEdit='',lenDraft=null;
const lenNow=t=>{const L=lenOf();return lenDraft&&lenDraft.t===t?lenDraft.v:L.t===t?L.v:t==='rounds'?12:250};
const sRow=(l,a,f,vs,cur,nm,lock,note)=>`<div class="srow${lock?' locked':''}" role="group" aria-label="${l}"><span>${l}${note?`<small>${note}</small>`:''}${lock?`<small class="lock">🔒 ${lock}</small>`:''}</span>${vs.map(v=>`<button type="button" data-a="${a}"${f?` data-f="${f}"`:''} data-v="${v}" aria-pressed="${v===cur}" ${lock?'disabled':''}>${nm(v)}</button>`).join('')}</div>`;
/* the host's table settings; ex = with a one-line explanation each (setup screen) */
function tableRows(ex){const o=cfg(),L=lenOf(),x=t=>ex?t:'',pl=S.phase==='play'?'Change between rounds':'',lk=S.round?'Locked until this match ends (now '+lenTxt(L)+')':'';
 const li=LENS.findIndex(([t,v])=>t===L.t&&v===L.v),cu=L.t!=='open'&&(li<0||lenEdit===L.t)?L.t:'';
 const lnm=i=>{const[t,k]=LENS[i];return t==='open'?'Open-ended':t==='rounds'?k+' rounds':k+' pts'};
 let h=`<div class="srow${lk?' locked':''}" role="group" aria-label="Game length"><span>Game length${x('<small>A set number of rounds, or play until someone reaches a points limit. Lowest total wins.</small>')}${lk?`<small class="lock">🔒 ${lk}</small>`:''}</span>${LENS.map((z,i)=>`<button type="button" data-a="set" data-f="len" data-v="${i}" aria-pressed="${i===li&&!cu}" ${lk?'disabled':''}>${lnm(i)}</button>`).join('')}${['rounds','pts'].map(t=>`<button type="button" data-a="lenc" data-t="${t}" aria-pressed="${cu===t}" ${lk?'disabled':''}>Custom ${t==='rounds'?'rounds':'points'}</button>`).join('')}</div>`;
 if(cu&&!lk){const[mn,mx]=LR[cu];h+=`<div class="step"><button type="button" data-a="lens" data-d="-1" aria-label="Less">−</button><input class="lenv" data-t="${cu}" type="number" inputmode="numeric" min="${mn}" max="${mx}" value="${lenNow(cu)}" aria-label="${cu==='rounds'?'Number of rounds':'Points limit'}"><button type="button" data-a="lens" data-d="1" aria-label="More">+</button><span>${cu==='rounds'?'rounds (1–50)':'points (50–1000)'}</span></div>`}
 if(L.t==='pts')h+=`<p class="note est">${estTxt(lenNow('pts'))}</p>`;
 return h+sRow('Hints','set','hints',[1,0],o.hints?1:0,v=>v?'On':'Off','',x('Cards you can play glow on your turn.'))
  +sRow('Players can change hints','set','hintOv',[0,1],o.hintOv?1:0,v=>v?'Yes':'No','',x('Each player can then turn their own hints on or off in ⚙.'))
  +sRow('AI think time','set','think',THINK,o.think,v=>v+' s',pl,'How long AI players wait before playing. Only matters with AI players.')
  +sRow('Turn timer','set','timer',TIMER,o.timer,v=>v?v+' s':'Off',pl,x('Time for each turn. When it runs out, the AI plays for that person. The countdown shows for the last 15 s.'))}
/* every player's own settings, saved on this phone */
function myRows(){const o=S?cfg():DEF,h=ls.get('sl.hints'),vb=ls.get('sl.vib')!=='0';
 return(o.hintOv?sRow('Hints for me','myh','',['t','1','0'],h==='1'?'1':h==='0'?'0':'t',v=>({t:'Table ('+(o.hints?'on':'off')+')','1':'On','0':'Off'})[v]):`<div class="srow"><span>Hints for me<small>The host sets hints for everyone: ${o.hints?'on':'off'}.</small></span></div>`)
  +sRow('Sound','mys','',['1','0'],bellOn?'1':'0',v=>v==='1'?'On':'Off','','All game sounds on this phone (same as 🔊).')
  +(navigator.vibrate?sRow('Vibration','myv','',['1','0'],vb?'1':'0',v=>v==='1'?'On':'Off','','A buzz on your turn and when you pass.'):'')}
function sumTxt(){const o=cfg(),b=S.seats.filter(x=>x.bot),lv=[...new Set(b.map(lvlOf))],L=lenOf();
 return['Hints '+(o.hints?'on':'off'),b.length?'AI: '+AIL.filter(l=>lv.includes(l)).map(l=>AIN[l]).join(', '):'',o.timer?o.timer+' s timer':'No timer',L.t==='open'?'Open-ended':L.t==='rounds'?L.v+' round'+(L.v>1?'s':''):'Limit '+L.v].filter(Boolean).join(' · ')}
/* who hosts, always shown in the lobby and on the end-of-round screen; explains a stand-in */
function hostLine(){if(!S)return'';const hn=isHost?'You':S.host?esc(S.host):'';if(!hn)return'';const ow=esc(ownName());
 if(isHost&&S.owner&&S.owner!==pid)return`<p class="hostl">Host: <b>You</b>, for now — ${ow}’s phone went quiet. The table goes back to ${ow} as soon as ${ow} is back${S.phase==='play'?', at the end of the round':''}.</p>`;
 if(!isHost&&S.owner===pid&&S.hostK&&S.hostK!==pid)return`<p class="hostl">Host: <b>${hn}</b>, while you were away. You’ll get the table back ${S.phase==='play'?'at the end of this round':'in a moment'}.</p>`;
 return`<p class="hostl">Host: <b>${hn}</b></p>`}
const sumLine=()=>`<p class="sum">⚙ ${esc(sumTxt())}${isHost?' <button type="button" class="lnk" data-a="gear">Edit</button>':''}</p>`;
function gearHTML(){return`<div class="cph"><b>${isHost&&S?'Settings':'My settings'}</b><button type="button" class="x" data-a="gearx">Close</button></div>${isHost&&S?`<h3>Table settings</h3>${tableRows(false)}<h3>My settings</h3>`:''}${myRows()}${!isHost&&S&&S.seats?`<p class="note">Table: ${esc(sumTxt())}. Only the host can change these.</p>`:''}`}
function gearRender(){const el=$('setpanel');if(!gearOpen){el.hidden=true;return}if(document.activeElement&&el.contains(document.activeElement)&&document.activeElement.classList.contains('lenv'))return;const h=gearHTML();if(el.dataset.h!==h){el.innerHTML=h;el.dataset.h=h}el.hidden=false}
function gearOpenF(o){gearOpen=o;$('gear').setAttribute('aria-expanded',o);if(o){$('chatpanel').hidden=true;if(!$('fbpanel').hidden)fbOpen(false)}gearRender()}
const setupPanel=()=>`<div class="panel"><h2>Set up your table</h2><p class="note">Choose how you want to play. You can change these later with ⚙ at the top (the game length until round 1 is dealt).</p>${tableRows(true)}<div class="btns"><button data-a="setupok">Next: invite players</button></div></div>`;
/* custom game length: − / + (hold to repeat) and typing; sent to the table after a short pause */
function lenStep(d){if(!isHost||!S||S.round)return;const t=lenEdit||lenOf().t;if(!LR[t])return;const[mn,mx,st]=LR[t];lenSet(t,lenNow(t)+d*st)}
function lenSet(t,v,now){const[mn,mx]=LR[t];v=Math.max(mn,Math.min(mx,Math.round(+v)||mn));lenDraft={t,v};document.querySelectorAll('.lenv').forEach(e=>{if(e!==document.activeElement)e.value=v});if(t==='pts')document.querySelectorAll('.est').forEach(e=>e.textContent=estTxt(v));
 clearTimeout(lenSet.t);lenSet.t=setTimeout(()=>{const d=lenDraft;lenDraft=null;if(d)hostDo('set',{f:'len',v:d})},now?0:450)}
/* the host's page checks for a newer release; the banner shows between rounds only */
let newVer='';
const vkey=v=>{const m=String(v||'').match(/^([A-Z])\.(\d+)$/);return m?[m[1],+m[2]]:null},vNewer=(a,b)=>{const x=vkey(a),y=vkey(b);return!!x&&!!y&&(x[0]>y[0]||x[0]===y[0]&&x[1]>y[1])};
function verCheck(){if(!isHost||!window.fetch||verCheck.busy)return;verCheck.busy=1;fetch(location.pathname+'?vc='+Date.now(),{cache:'no-store'}).then(r=>r.ok?r.text():'').then(t=>{const m=t.match(/VER='([^']+)'/);if(m&&vNewer(m[1],VER)&&m[1]!==newVer){newVer=m[1];render()}}).catch(()=>{}).finally(()=>{verCheck.busy=0})}
setInterval(()=>{if(isHost&&S&&S.phase!=='play')verCheck()},300000);
const andList=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];
function updBanner(){const el=$('updb'),on=isHost&&S&&S.phase!=='play'&&!fin();
 const old=on?S.seats.filter(x=>!x.bot&&x.k!==myKey&&online.has(x.k)&&vNewer(VER,(onV[x.k]||{}).ver||'A.9')).map(x=>x.name):[];
 const h=(on&&newVer?'<button type="button" data-a="reload">New version available — tap to reload</button>':'')+(old.length?`<p>${esc(andList(old))} ${old.length>1?'are':'is'} on an older page — ask them to reload.</p>`:'');
 if(el.dataset.h!==h){el.dataset.h=h;el.innerHTML=h;el.hidden=!h}}
function render(){if(!S)return;
 if(got){const ph=S.phase;if(ph==='over'&&render.ph==='play'){startShow();if(isHost)verCheck()}else if(show&&!show.champ&&(ph!=='over'||show.round!==S.round))stopShow();else if(show&&show.champ&&(!moOn()||S.mo.id!==show.id))stopShow();render.ph=ph}
 const mine=seatOf(myKey),n=S.seats.length,last=S.last&&S.last.c;
 const bsig=JSON.stringify([S.rows,S.last,S.round]);
 if(bsig!==boardSig){boardSig=bsig;$('board').innerHTML=SU.map(s=>{const row=S.rows[s];let h=`<span class="ph" style="--i:6">7${SYM[s]}</span>`;
  if(row)for(let r=row[0];r<=row[1];r++){const c=r+s,hot=c===last;h+=`<span class="pc ${red(s)?'r':''} ${hot?'hot':''}" data-c="${c}" style="--i:${r-1};z-index:${r+1}${hot?';--pc:'+pcol(S.last.i):''}"><b>${RN[r]}${SYM[s]}</b><i>${RN[r]}${SYM[s]}</i>${hot?`<em class="who ${r===row[1]?'btm':''}">${esc(nameOf(S.last.i))}</em>`:''}</span>`}
  return`<div class="col" aria-label="${s} pile"><div class="stack">${h}</div></div>`}).join('')}
 const ak=moveKey();if(ak!==animKey){const prev=animKey;animKey=ak;const hl=(S.hist||[]).slice(-1)[0];if(prev!==null&&got&&hl&&S.phase!=='lobby'&&!rm.matches)requestAnimationFrame(()=>fly(hl.i,hl.c,mine))}
 $('players').innerHTML=S.phase!=='lobby'?'':S.seats.map((x,i)=>{const up=x.bot||online.has(x.k)||x.k===myKey;
  return`<div class="pl" data-p="${i}" style="border-left:5px solid ${pcol(i)}"><span class="dot ${up?'up':''}"></span><b>${esc(x.name)}${i===mine?' (you)':''}</b>${aiTag(x)}${S.round>0?`<small>${S.scores[i]||0} pts</small>`:''}</div>`}).join('');
 {const pg=S.phase==='play'?progTxt():'';$('pts').innerHTML=(pg?`<span class="prog">${pg}</span><br>`:'')}if(S.phase==='play'&&S.round>0)$('pts').innerHTML+='Points: '+S.seats.map((x,i)=>i).sort((a,b)=>(S.scores[a]||0)-(S.scores[b]||0)||a-b).map(i=>`${i===mine?'You':esc(nameOf(i))} <b>${S.scores[i]||0}</b>`).join(' · ');
 let st='',hint='';
 if(S.phase==='lobby')st=n<3?'Waiting for players — need at least 3':n+' at the table — ready to deal';
 if(moOn())st=S.mo.how==='won'?'🏆 '+esc(S.mo.rows[0].name)+' wins the match!':'Match ended early';else if(S.phase==='over')st=esc(nameOf(S.winner))+' wins round '+S.round+'!';
 if(show)st='';$('status').innerHTML=st;$('status').hidden=!st;flashMove();
 {const my=S.phase==='play'&&mine>=0,tn=my&&S.turn===mine&&live(),o=ls.get('sl.hints');$('bar').innerHTML=S.phase!=='play'&&!fin()?'':`<span class="tl">${turnLine()}</span>`+(my?`<button type="button" id="passb" data-a="pass" class="${tn&&!pend&&hintsOn()&&!moves(mine).length?'need':''}" ${tn&&!pend?'':'disabled'}>Pass</button>`:'')}
 tickUI();
 $('log').innerHTML=S.phase==='play'&&(S.hist||[]).length?'Recent: '+S.hist.slice().reverse().map(h=>esc(nameOf(h.i))+' '+(h.c==='pass'?'<em>passed</em>':OKC.test(h.c)?`<b class="${red(pc(h.c).s)?'rd':''}">${RN[pc(h.c).r]}${SYM[pc(h.c).s]}</b>`:'')).join(' · '):'';bellCheck();
 {const hk=moveKey(),hl=(S.hist||[]).slice(-1)[0];if(hk!==lastHist){const was=lastHist;lastHist=hk;if(was&&got&&hl&&hl.c==='pass'&&S.phase==='play'){const me=hl.i===mine,pz=$('passed');pz.className=me?'':'small';const au=S.last&&S.last.i===hl.i&&S.last.auto;pz.innerHTML=`<div class="stamp"><b>PASS</b><small>${me?(au==='time'?'Time’s up — no card fits':au?'Your turn was passed — no card fits':'You passed'):esc(nameOf(hl.i))+(au==='time'?' ran out of time':' had no card')}</small></div>`;clearTimeout(pz.t);pz.t=setTimeout(()=>pz.classList.remove('show'),me?3400:1800);void pz.offsetWidth;pz.classList.add('show');if(me)vib([80,60,120])}}}
 callCheck();
 {const ch=S.chat||[],mx=ch.reduce((a,c)=>Math.max(a,c.at||0),0);if(lastChat===null){if(got)lastChat=mx}else if(mx>lastChat){for(const c of ch.filter(c=>c.at>lastChat).slice(-3)){bubble(`<b>${esc(c.w)}</b>: ${esc(c.t)}`);if($('chatpanel').hidden)unread++}lastChat=mx;$('unread').textContent=unread?String(unread):''}}
 document.body.classList.toggle('playing',S.phase==='play'||fin());document.body.classList.toggle('watch',mine<0);/* someone watching can still type a name and ask for a seat */document.querySelector('.felt').classList.toggle('final',fin());
 const hd=$('hand');hd.className='hand';{const mt=S.phase==='play'&&mine>=0&&S.turn===mine&&live();$('me').classList.toggle('mine',mt);document.querySelector('.felt').classList.toggle('mine',mt)}
 {const pk=S.phase==='play'?S.round:0;if(pk&&pk!==render.pk&&got){const go=()=>setTimeout(()=>{try{document.querySelector('.felt').scrollIntoView({block:'start',behavior:rm.matches?'auto':'smooth'})}catch(e){}},100);/* late fonts change the header height */Promise.race([document.fonts?document.fonts.ready:0,new Promise(r=>setTimeout(r,1500))]).then(go,go)}render.pk=pk}
 {const tk=S.phase==='play'&&mine>=0&&S.turn===mine&&live()?moveKey():'';if(tk&&tk!==render.tk&&got){chime();setTimeout(()=>{try{$('me').scrollIntoView({block:'nearest',behavior:rm.matches?'auto':'smooth'})}catch(e){}},900)}render.tk=tk}
 if((S.phase==='play'||fin())&&mine>=0){const my=(S.hands[mine]||[]).filter(c=>OKC.test(c)).slice().sort((a,b)=>SU.indexOf(pc(a).s)-SU.indexOf(pc(b).s)||pc(a).r-pc(b).r);
  const turn=S.phase==='play'&&S.turn===mine&&live(),hint=hintsOn();hd.classList.add('mine');if(turn)hd.classList.add('turn');if(hint)hd.classList.add('hint');let ps=null;
  hd.innerHTML=my.map(c=>{const s=pc(c).s,g=ps&&ps!==s?'<span class="gap"></span>':'';ps=s;const cls=c===pend?'pend':hint&&turn&&!pend&&legal(c)?'ok':'';return g+(turn&&!pend?card(c,cls).replace('<span','<span role="button" tabindex="0" data-a="play"'):card(c,cls))}).join('')}
 else if(S.phase==='play')hd.innerHTML=inMatch()?'<p class="note">You’re watching this round.</p><div class="btns">'+seatAsk()+'</div>':'<p class="note">You’re watching this round. Seats open between rounds.</p>';else hd.innerHTML='';
 $('board').style.setProperty('--x',(S.phase==='play'||fin())&&hd.offsetHeight<90?'56px':'0px');
 let m='';
 if(moOn())m=show?'':moPanel();
 else if(S.phase==='lobby'&&isHost&&S.setup&&!S.round&&imOwner())m=setupPanel();
 else if(S.phase==='lobby'){const pg=progTxt();m=`<div class="panel"><h2>The table</h2>${hostLine()}${sumLine()}${pg?`<p class="prog">${pg}</p>`:''}<ol class="seats">${S.seats.map((x,i)=>`<li><b>${esc(x.name)}${i===mine?' (you)':''}</b>${aiTag(x)}${isHost?`<button class="x" data-a="rm" data-i="${i}" aria-label="Remove ${esc(x.name)}">Remove</button>`:''}</li>`).join('')||'<li class="note">Nobody seated yet.</li>'}</ol>
  ${isHost&&n<8?addAI():''}<div class="btns">${seatAsk()}${isHost?`<button data-a="deal" ${n<3?'disabled':''}>${S.sd&&S.sd.length?'Deal sudden-death round':'Deal cards'}</button>${S.round>0?'<button class="alt" data-a="reset">New game (clear scores)</button>':''}${endBtn()}`:''}<button class="alt" data-a="newtable">Start my own table</button>${mine>=0?'<button class="x" data-a="leave">Leave table</button>':''}</div>
  <p class="note">${isHost?'You’re hosting. If you step away, another player takes over automatically. 3–8 players.':(S.setup?(esc(S.host)||'The host')+' is setting up the table…':'Waiting for '+(esc(S.host)||'the host')+' to deal.')+' Type your name at the top first.'}</p></div>`}
 else if(S.phase==='over'&&show)m='';
 else if(S.phase==='over'){const ord=S.seats.map((x,i)=>i).sort((a,b)=>(S.scores[a]||0)-(S.scores[b]||0)),sdr=S.sdr===S.round,sd=S.sd&&S.sd.length,pg=progTxt(),bu=bustOn(),bt=bustTxt();
  m=`<div class="panel"><h2>${sdr?'Sudden-death round':'Round '+(S.fr||S.round)+' scores'}</h2>${hostLine()}${sumLine()}${pg?`<p class="prog">${pg}</p>`:''}${sd?`<p class="note">${sdr?'Still tied for first.':'Tie for first!'} The next round is sudden death. Totals don’t change; it only decides first place.</p>`:''}<table><thead><tr><th>Player</th><th class="n">Left</th><th class="n">${sdr?'This round':'Total'}</th>${sdr?'<th class="n">Total</th>':''}</tr></thead><tbody>${ord.map(i=>`<tr><td>${esc(nameOf(i))}${i===S.winner?' 🏆':''}${bustMe(bu,S.seats[i])?' 💥':''}</td><td class="n">${(S.hands[i]||[]).length}</td>${sdr?`<td class="n">${S.lastPts[i]||0}</td>`:''}<td class="n"><b>${S.scores[i]||0}</b>${sdr?'':` <small class="chg">(+${S.lastPts[i]||0})</small>`}</td></tr>`).join('')}</tbody></table>${bt?`<p class="bustl">${esc(bt)}</p>`:''}
  <h2 class="lefth">Cards left in hand</h2><div class="left">${ord.map(i=>{const h=sortH(S.hands[i]);return`<div class="lrow" style="border-left:5px solid ${pcol(i)}"><b>${esc(nameOf(i))}</b><span class="minis">${h.length?minis(h):'<em>Went out first 🏆</em>'}</span><small>${S.lastPts[i]||0} pts</small></div>`}).join('')}</div>
  ${isHost?`<div class="btns"><button data-a="deal">${sd?'Deal sudden-death round':'Deal next round'}</button><button class="alt" data-a="lobby">Change players</button><button class="alt" data-a="reset">New game</button>${endBtn()}</div>`:'<p class="note">Waiting for the host to deal the next round.</p>'}<div class="btns">${mine<0?seatAsk():''}<button class="alt" data-a="newtable">Start my own table</button>${mine>=0?'<button class="x" data-a="leave">Leave table</button>':''}</div></div>`}
 else m=`${S.owner&&(isHost?S.owner!==pid:S.owner===pid&&S.hostK!==pid)?hostLine():''}<div class="btns">${isHost?endBtn()+'<button class="x" data-a="lobby">Stop round</button>':''}${mine>=0?'<button class="x" data-a="leave">Leave table</button>':''}</div>`;
 {const md=$('mid'),fo=document.activeElement;if(m!==render.m&&!(fo&&md.contains(fo)&&fo.classList.contains('lenv'))){render.m=m;md.innerHTML=m}}/* don't rebuild while someone types a number */
 $('invite').hidden=!code||!!(isHost&&S.setup&&S.phase==='lobby'&&!S.round&&imOwner());
 const cl=$('chatlog'),atEnd=cl.scrollHeight-cl.scrollTop-cl.clientHeight<30;
 cl.innerHTML=(S.chat||[]).map(c=>`<p><b>${esc(c.w)}:</b> ${esc(c.t)}</p>`).join('')||'<p class="note">Chat with the table here.</p>';if(atEnd)cl.scrollTop=cl.scrollHeight;
 reactCheck();champCheck();askBox();gearRender();updBanner()}
/* ---- reactions: fly from the sender's chip with a trail. New ones are told apart by id, never by clock, so phones with wrong clocks see them too ---- */
const rxSeen=new Set(),rxBadge={};let rxReady=false,rxMine=0;
function reactCheck(){const l=(Array.isArray(S.rxs)?S.rxs:[]).filter(r=>r&&EMOK.includes(r.e)),o=S.rx;
 if(o&&!o.id&&EMOK.includes(o.e))l.push({id:'o'+o.at,w:o.w,e:o.e,k:(S.seats.find(x=>x.name===o.w)||{}).k});/* written by a host on an older page */
 for(const r of l){if(rxSeen.has(r.id))continue;rxSeen.add(r.id);if(!rxReady||(r.k===pid&&!S.rx.id&&Date.now()-rxMine<5000))continue;react(r)}
 if(got)rxReady=true;if(rxSeen.size>200)for(const id of[...rxSeen].slice(0,100))rxSeen.delete(id)}
function react(r){const i=seatOf(r.k),col=i>=0?pcol(i):'#555',nm=i>=0&&r.k===pid?'You':String((i>=0?nameOf(i):r.w)||'Guest').replace(/ \(AI\)$/,'');$('rx').textContent=nm+' '+r.e;
 if(i>=0){rxBadge[i]={e:r.e,until:Date.now()+4500};chips()}
 const box=$('fx');while(box.children.length>90)box.firstChild.remove();
 const W=innerWidth,H=innerHeight,src=document.querySelector(`.chip[data-p="${i}"]`)||document.querySelector(`.pl[data-p="${i}"]`),s=src&&src.getBoundingClientRect(),cl=(v,a,b)=>Math.max(a,Math.min(b,v));
 const x0=cl(s?s.left+s.width/2:W/2,40,W-40),y0=cl(s?s.top+s.height/2:H-70,70,H-80);
 const f=document.querySelector('.felt').getBoundingClientRect(),vis=!(show&&show.open)&&f.top>-f.height/3&&f.bottom<H+f.height/3;
 const x1=cl((vis?f.left+f.width/2:W/2)+(Math.random()-.5)*110,70,W-70),y1=cl((vis?f.top+f.height*.47:H*.42)+(Math.random()-.5)*70,90,H-140);
 const mk=(cls,html)=>{const e=document.createElement('div');e.className=cls;e.style.setProperty('--pc',col);e.innerHTML=html;box.appendChild(e);return e},big=`${r.e}<b>${esc(nm)}</b>`;
 if(rm.matches){const e=mk('rxe',big);e.style.transform=`translate(${x0}px,${y0}px)`;setTimeout(()=>e.remove(),2600);return}
 /* a curved path, bowed to one side, sampled into keyframes */
 const bow=(x0<W/2?1:-1)*Math.min(130,W*.28),cx=(x0+x1)/2+(Math.abs(x1-x0)<90?bow:0),cy=(y0+y1)/2-(Math.abs(y1-y0)<90?120:0),pt=t=>[(1-t)*(1-t)*x0+2*(1-t)*t*cx+t*t*x1,(1-t)*(1-t)*y0+2*(1-t)*t*cy+t*t*y1];
 const N=14,at=(t,k)=>{const[x,y]=pt(t);return`translate(${x}px,${y}px) scale(${k})`},path=(k0,k1)=>Array.from({length:N+1},(_,n)=>({transform:at(n/N,k0+(k1-k0)*n/N)}));
 const T=1300,run=(e,kf,o)=>{const a=e.animate(kf,{fill:'both',easing:'linear',...o});a.onfinish=()=>e.remove();setTimeout(()=>e.remove(),(o.duration+(o.delay||0))+400)};
 for(let n=12;n>=1;n--){const dot=n%2,e=mk('rxt'+(dot?' dot':''),dot?'':r.e),k=1.05-n*.05;run(e,path(k*.6,k).map((q,j,a)=>({...q,opacity:j===0?0:j===a.length-1?0:(.95-n*.06)})),{duration:T,delay:n*60})}
 const e=mk('rxe',big),tot=T+1300;run(e,[...path(.55,1).map((q,n)=>({...q,opacity:1,offset:n/N*T/tot})),{transform:at(1,1.45),opacity:1,offset:(T+180)/tot},{transform:at(1,1.15),opacity:1,offset:(T+380)/tot},{transform:at(1,1.15),opacity:1,offset:(T+950)/tot},{transform:`translate(${x1}px,${y1-50}px) scale(1)`,opacity:0,offset:1}],{duration:tot});
 if(src)src.animate([{transform:'scale(1)'},{transform:'scale(1.12)'},{transform:'scale(1)'}],{duration:420})}
function toast(t){const e=$('toast');e.textContent=t;e.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove('show'),3000)}

/* ---- wiring ---- */
$('emo').insertAdjacentHTML('beforeend',EMO.map(e=>`<button type="button" data-a="rx" data-e="${e}" aria-label="React ${e}">${e}</button>`).join(''));
$('nick').value=nick;
const bb=$('bell'),bset=()=>{bb.textContent=bellOn?'🔊':'🔇';bb.title=bellOn?'Mute all game sounds':'Turn game sounds on';bb.setAttribute('aria-label',bb.title);bb.setAttribute('aria-pressed',!bellOn)};bset();$('emo').hidden=!code;
function bellToggle(){bellOn=!bellOn;ls.set('sl.bell',bellOn?'1':'0');bset();if(bellOn)ding();else if(actx)actx.suspend();toast(bellOn?'Game sounds on':'All game sounds muted on this phone')}
bb.addEventListener('click',bellToggle);
document.addEventListener('pointerdown',()=>{if(bellOn&&(!actx||actx.state==='suspended'))try{audio()}catch(e){}});
$('nick').addEventListener('input',e=>{nick=clip(e.target.value);ls.set('sl.nick',nick);clearTimeout(act.n);act.n=setTimeout(()=>{if(base){base.child('online/'+pid).update({nick,v:PV});if(!isHost&&seatOf(pid)>=0)actsRef.push({k:pid,t:'nick',d:{},nick})}},600);if(isHost&&S){const i=seatOf(myKey);if(i>=0&&nick){S.seats[i].name=nick;}S.host=nick;clearTimeout(act.t);act.t=setTimeout(commit,800)}});
let fbR=0;
function fbStars(){document.querySelectorAll('#fbs button').forEach(b=>{const v=+b.dataset.v;b.textContent=v<=fbR?'★':'☆';b.classList.toggle('on',v<=fbR);b.setAttribute('aria-checked',v===fbR)})}
/* a short device summary, never the full user agent */
function device(){const u=navigator.userAgent,ipad=/iPad/.test(u)||/Macintosh/.test(u)&&navigator.maxTouchPoints>1;
 const os=/iPhone/.test(u)?'iPhone':ipad?'iPad':/Android/.test(u)?'Android':/Windows/.test(u)?'Windows':/CrOS/.test(u)?'ChromeOS':/Mac OS X/.test(u)?'Mac':/Linux/.test(u)?'Linux':'Other';
 const br=/; wv\)|FBAN|FBAV|Instagram|WhatsApp/.test(u)?'in-app':/EdgA?\/|EdgiOS/.test(u)?'Edge':/SamsungBrowser/.test(u)?'Samsung':/OPR\/|OPiOS/.test(u)?'Opera':/CriOS|Chrome\//.test(u)?'Chrome':/FxiOS|Firefox\//.test(u)?'Firefox':/Safari\//.test(u)?'Safari':'Other';
 return`${os} · ${br} · ${screen.width}×${screen.height}`}
function fbOpen(o){$('fbpanel').hidden=!o;$('fbb').setAttribute('aria-expanded',o);if(o){$('chatpanel').hidden=true;if(gearOpen)gearOpenF(false)}}
function onAct(b){const a=b.dataset.a;if(a==='play'||a==='pass'){if(pend||!S||S.phase!=='play'||S.turn!==seatOf(myKey)||!live())return;const c=b.dataset.c,m=moves(S.turn);
  if(a==='play'&&!OKC.test(c))return;if(a==='play'&&!legal(c)){bad(b);return}if(a==='pass'&&m.length){bad(b,'You must play if you can');return}
  if(!isHost){const p=pend=a==='pass'?'pass':c;clearTimeout(act.p);act.p=setTimeout(()=>{if(pend===p){pend=null;render()}},6000)}if(a==='pass')act('pass',{n:S.mv||0});else act('mv',{c,n:S.mv||0});render()}
 else if(a==='showtap'){if(show&&show.champ)closeShow();else if(show&&show.open&&show.k<show.ord.length)revealAll()}
 else if(a==='showx')closeShow();
 else if(a==='ask'){if(b.dataset.c==='end'&&Date.now()-(onAct.end||0)>5000){onAct.end=Date.now();toast('Tap again to end the match — everyone starts a new game at 0');return}onAct.end=0;hostDo('ask',{id:b.dataset.id,c:b.dataset.c})}
 else if(a==='endm'){if(Date.now()-(onAct.end||0)>5000){onAct.end=Date.now();toast(lenOf().t==='open'?'Tap again to end the game and crown the champion':'Tap again to end the match early');return}onAct.end=0;hostDo('endm')}
 else if(a==='bot'){if(S&&inMatch()){hq={t:'add'};render()}else hostDo('bot')}
 else if(a==='ailvl')hostDo('set',{f:'ai',v:AIL.indexOf(b.dataset.l)});
 else if(a==='rm'){const x=S&&S.seats[+b.dataset.i];if(x&&x.bot&&inMatch()){hq={t:'rm',sid:x.sid};render()}else hostDo('rm',+b.dataset.i)}
 else if(a==='hq'){const c=b.dataset.c,q=hq;if(!q)return;if(c==='end'&&Date.now()-(onAct.end||0)>5000){onAct.end=Date.now();toast('Tap again to end the match — everyone starts a new game at 0');return}onAct.end=0;hq=null;
  if(c.startsWith('rep:'))hostDo('airep',{s:q.sid,l:c.slice(4)});else if(c==='only')hostDo('rm',sidIx(q.sid));else if(c==='hi')hostDo('aiadd');else if(c==='end')hostDo('aiend',{s:q.t==='rm'?q.sid:''});else render()}
 else if(a==='gear')gearOpenF(b.id==='gear'?!gearOpen:true);else if(a==='gearx')gearOpenF(false);
 else if(a==='myh'){if(!cfg().hintOv)return;ls.set('sl.hints',b.dataset.v==='t'?'':b.dataset.v);render()}
 else if(a==='mys'){if((b.dataset.v==='1')!==bellOn)bellToggle();render()}
 else if(a==='myv'){ls.set('sl.vib',b.dataset.v);if(b.dataset.v==='1')vib(60);render()}
 else if(a==='lenc'){if(!isHost||!S||S.round)return;const t=b.dataset.t;lenEdit=t;lenDraft=null;if(lenOf().t!==t)hostDo('set',{f:'len',v:{t,v:t==='rounds'?12:250}});else render()}
 else if(a==='lens'){if(!(window.event&&window.event.detail))lenStep(+b.dataset.d)}/* taps are handled on pointerdown (hold to repeat); this is the keyboard */
 else if(a==='setupok'){ls.set('sl.setup.'+code,'');hostDo('setupok');setTimeout(()=>{try{$('invite').scrollIntoView({block:'center',behavior:rm.matches?'auto':'smooth'})}catch(e){}},150)}
 else if(a==='reload'){location.replace(location.pathname+'?t='+code+'&v='+encodeURIComponent(newVer||VER))}
 else if(a==='set'){if(b.dataset.f==='len'){lenEdit='';lenDraft=null}hostDo('set',{f:b.dataset.f,v:+b.dataset.v})}
 else if(a==='join'){if(!nick){toast('Type your name at the top first');$('nick').focus();return}act('join',{})}
 else if(a==='host')goTable(newCode(),true,true);
 else if(a==='reopen'){const c=ls.get('sl.lasthost');if(c)goTable(c,false)}
 else if(a==='leave'){if(Date.now()-(onAct.lv||0)>5000){onAct.lv=Date.now();toast('Tap “Leave table” again to confirm');return}leaveTable()}
 else if(a==='newtable'){if(Date.now()-(onAct.sure||0)>5000){onAct.sure=Date.now();toast('Tap again to confirm — you’ll leave this table and get a new link');return}onAct.sure=0;newTable()}
 else if(a==='copy'){const l=$('ilink').textContent;(navigator.clipboard?navigator.clipboard.writeText(l):Promise.reject()).then(()=>toast('Link copied — paste it in WhatsApp'),()=>toast('Press and hold the link to copy it'))}
 else if(a==='rx'){if(!S||Date.now()-rxMine<250)return;rxMine=Date.now();const id=Math.random().toString(36).slice(2,10).padEnd(6,'0'),e=b.dataset.e;rxSeen.add(id);react({id,k:pid,w:nick,e});act('rx',{e,id})}

 else if(a==='chatlog'){const p=$('chatpanel');p.hidden=!p.hidden;if(!p.hidden){$('msg').focus({preventScroll:true});unread=0;$('unread').textContent='';const cl=$('chatlog');cl.scrollTop=cl.scrollHeight}}
 else if(a==='chatx'){$('chatpanel').hidden=true}
 else if(a==='fb')fbOpen($('fbpanel').hidden);else if(a==='fbx')fbOpen(false);else if(a==='fbr'){fbR=+b.dataset.v;fbStars()}else hostDo(a,+b.dataset.i)}
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!e.target.closest('#chatpanel,#chatb'))$('chatpanel').hidden=true;if(!e.target.closest('#fbpanel,#fbb')&&!$('fbpanel').hidden)fbOpen(false);if(gearOpen&&!e.target.closest('#setpanel,[data-a=gear]'))gearOpenF(false);if(b)onAct(b)});
document.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-a=lens]');if(!b||b.disabled)return;e.preventDefault();const d=+b.dataset.d;lenStep(d);clearTimeout(lenStep.w);clearInterval(lenStep.r);lenStep.w=setTimeout(()=>{lenStep.r=setInterval(()=>lenStep(d),90)},420)});/* hold to repeat */
['pointerup','pointercancel'].forEach(t=>document.addEventListener(t,()=>{clearTimeout(lenStep.w);clearInterval(lenStep.r)}));
document.addEventListener('change',e=>{const t=e.target;if(t.classList&&t.classList.contains('lenv')&&LR[t.dataset.t])lenSet(t.dataset.t,t.value,true)});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.classList&&e.target.classList.contains('lenv')){e.target.blur()}});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.dataset&&e.target.dataset.a==='play'){e.preventDefault();onAct(e.target)}});
$('fbf').addEventListener('submit',e=>{e.preventDefault();if(!fbR){toast('Tap a star first — 1 to 5');return}if(!db){toast('Not connected — try again in a moment');return}
 const b=$('fbsend'),d={r:fbR,msg:$('fbm').value.trim().slice(0,1000),code:(code||'').slice(0,12),dev:device().slice(0,120),v:VER,at:TS()},nm=$('fbn').value.trim().slice(0,40);if(nm)d.name=nm;b.disabled=true;
 db.ref('feedback').push(d).then(()=>{toast('Thank you! Nikhil will read it 🙏');$('fbm').value='';fbR=0;fbStars();fbOpen(false)},()=>toast('Couldn’t send — check your connection and try again')).finally(()=>{b.disabled=false})});
$('chat').addEventListener('submit',e=>{e.preventDefault();const t=$('msg').value.trim();if(!t)return;act('ch',{text:t});$('msg').value='';$('msg').blur();$('chatpanel').hidden=true});
if(!window.firebase||!FIREBASE_CONFIG){S=null;$('status').textContent=FIREBASE_CONFIG?'Couldn’t load the game’s connection code — check your internet and reload.':'Setup needed: paste your Firebase config into index.html.'}
else{firebase.initializeApp(FIREBASE_CONFIG);db=firebase.database();visit();db.ref('.info/serverTimeOffset').on('value',s=>{offset=s.val()||0});if(!code)landing();else startTable()}
}
