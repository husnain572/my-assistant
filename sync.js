// Sync between devices. With a login, the data lives in the user's own Supabase project, where each account
// can only reach its own row. Without a login, the older way still works: a private GitHub repo.
// The key below is the public one made for apps; passwords and tokens are never in this code.
const SB={url:'https://marboumvlzzzeaccdypu.supabase.co',key:'sb_publishable_lFFxjdC5lKOg1B70rwPi6Q_cPM1Djgu'};
const SYNC_KEYS=['schedule','plan_study','ticks','studydone','studypart','iecdone','ideas','resources','activity','cats','jobs','arealog','money','journal','reviews','sleep','focus','habits','habitdone','prayers','zikr','ztarget','journey','timer','sleepgoal','navorder','boardorder','finlit'];
const stable=v=>JSON.stringify(v,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
const same=(a,b)=>stable(a)===stable(b);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const idOf=x=>x.id??x.date??x.at;
function keyed(a){if(!a.every(x=>plain(x)&&idOf(x)!==undefined))return null;const m=Object.fromEntries(a.map(x=>[idOf(x),x]));return Object.keys(m).length===a.length?m:null}
// three-way merge: b = last synced copy, l = this device, r = the copy online
function merge3(b,l,r){
 if(same(l,b))return r;if(same(r,b)||same(l,r))return l;
 if(l===undefined)return r;if(r===undefined)return l;
 if(plain(l)&&plain(r)){const o={},old=plain(b)?b:{};
  for(const k of new Set([...Object.keys(r),...Object.keys(l)])){const v=merge3(old[k],l[k],r[k]);if(v!==undefined)o[k]=v}return o}
 if(Array.isArray(l)&&Array.isArray(r)){const old=Array.isArray(b)?b:[];
  if([...l,...r,...old].every(x=>typeof x!=='object')){const gone=old.filter(x=>!l.includes(x)||!r.includes(x));return [...new Set([...l,...r])].filter(x=>!gone.includes(x))}
  const L=keyed(l),R=keyed(r),B=keyed(old);
  if(L&&R&&B){const m=merge3(B,L,R),order=[...new Set([...l,...r].map(x=>String(idOf(x))))];return order.filter(k=>m[k]!==undefined).map(k=>m[k])}}
 return b===undefined?r:l}

async function localData(){
 const data={tasks:{}};
 for(const k of SYNC_KEYS){const s=localStorage.getItem(k);if(s!==null)try{data[k]=JSON.parse(s)}catch(e){}}
 for(const t of await all('tasks')){if(!t.uid){t.uid=crypto.randomUUID();await put('tasks',t)}const{id,...rest}=t;data.tasks[t.uid]=rest}
 return data}
async function applyData(data){
 for(const k of SYNC_KEYS){if(data[k]===undefined)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(data[k]))}
 const have=new Map();for(const t of await all('tasks')){if(have.has(t.uid))await del('tasks',t.id);else have.set(t.uid,t)}
 for(const[uid,t]of Object.entries(data.tasks||{})){const old=have.get(uid);if(!old)await put('tasks',{...t});else{const{id,...rest}=old;if(!same(rest,t))await put('tasks',{...t,id})}}
 for(const[uid,t]of have)if(!(data.tasks||{})[uid])await del('tasks',t.id)}

const toB64=s=>{const u=new TextEncoder().encode(s);let out='';for(let i=0;i<u.length;i+=32768)out+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(out)};
const fromB64=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));
const stored=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}};
const account=()=>stored('account'),ghConf=()=>stored('sync'),syncConf=()=>account()?{sb:true}:ghConf();
function fail(message,status){const e=new Error(message);e.status=status;return e}
async function sbLogin(grant,body){
 const r=await fetch(SB.url+'/auth/v1/token?grant_type='+grant,{method:'POST',headers:{apikey:SB.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok)throw fail(r.status>=500?'Supabase error '+r.status:grant==='password'?'Wrong email or password':'Please log in again',r.status);
 const j=await r.json();return {email:j.user.email,access:j.access_token,refresh:j.refresh_token,until:Date.now()+j.expires_in*1000}}
async function sbRows(path,options={}){
 let a=account();if(!a)throw fail('Please log in again',401);
 if(Date.now()>a.until-60000){a=await sbLogin('refresh_token',{refresh_token:a.refresh});if(!account())throw fail('Logged out',401);localStorage.setItem('account',JSON.stringify(a))}
 const r=await fetch(SB.url+'/rest/v1/app_data'+path,{...options,cache:'no-store',headers:{apikey:SB.key,Authorization:'Bearer '+a.access,'Content-Type':'application/json',Prefer:'return=representation'}});
 if(!r.ok)throw fail(r.status===401||r.status===403?'Please log in again':r.status===540?'The Supabase project is paused. Restore it on supabase.com':'Supabase error '+r.status,r.status);
 return r.json()}
async function gh(conf,path,options={}){
 const r=await fetch('https://api.github.com/repos/'+conf.repo+path,{...options,cache:'no-store',headers:{Authorization:'Bearer '+conf.token,Accept:'application/vnd.github.object+json'}});
 if(r.status===404&&(!options.method)&&path)return null;
 if(!r.ok){const e=new Error(r.status===401?'The token is wrong or has expired':r.status===404?'Repo not found, or the token cannot open it':r.status===403?'GitHub refused: give the token "Contents: Read and write"':'GitHub error '+r.status);e.status=r.status;throw e}
 return r.json()}
async function readOnline(conf){
 if(conf.sb){const [row]=await sbRows('?select=data,version');return row?{data:row.data,version:row.version}:{}}
 const f=await gh(conf,'/contents/data.json');if(!f)return {};
 const content=f.content||(await gh(conf,'/git/blobs/'+f.sha)).content;
 return {sha:f.sha,data:JSON.parse(fromB64(content))}}

// a write only goes through if nobody else has written since we read (otherwise: 409, read again)
async function writeOnline(conf,online,data){
 if(!conf.sb)return gh(conf,'/contents/data.json',{method:'PUT',body:JSON.stringify({message:'sync',content:toB64(JSON.stringify(data)),sha:online.sha})});
 if(!online.version)return sbRows('',{method:'POST',body:JSON.stringify({data})});
 const done=await sbRows('?version=eq.'+online.version,{method:'PATCH',body:JSON.stringify({data,version:online.version+1,updated_at:new Date().toISOString()})});
 if(!done.length)throw fail('Changed elsewhere',409)}

let syncing=false,stale=false;
async function syncNow(tries=0){
 const conf=syncConf();if(!conf||syncing||!db||!navigator.onLine)return;
 syncing=true;
 try{
  const base=JSON.parse(localStorage.getItem('syncbase')||'null'),mine=await localData(),online=await readOnline(conf);
  if(!base&&online.data){const byName=new Map(Object.entries(online.data.tasks||{}).map(([u,t])=>[t.title+'|'+t.due,u]));
   for(const t of await all('tasks')){const u=byName.get(t.title+'|'+t.due);if(u&&u!==t.uid){delete mine.tasks[t.uid];t.uid=u;await put('tasks',t);const{id,...rest}=t;mine.tasks[u]=rest;byName.delete(t.title+'|'+t.due)}}}
  const merged=online.data?merge3(base||undefined,mine,online.data):mine;
  if(merged.activity)merged.activity=[...merged.activity].sort((a,b)=>b.at-a.at).slice(0,30);
  if(!online.data||!same(merged,online.data))await writeOnline(conf,online,merged);
  // logged in, logged out or turned off while we were away: this round no longer counts
  const still=syncConf();if(!still||!!still.sb!==!!conf.sb)return;
  // anything changed on this device while we were online is kept
  const now=await localData(),next=merge3(mine,now,merged);
  if(!same(next,now)){await applyData(next);stale=true}
  localStorage.setItem('syncbase',JSON.stringify(merged));localStorage.setItem('syncok',Date.now());
  lastPull=Date.now();syncSay('Synced at '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}));
 }catch(e){
  if((e.status===409||e.status===422)&&tries<3){syncing=false;return syncNow(tries+1)}
  lastPull=Date.now();syncSay('Not synced: '+(e.status?e.message:'no connection'));
 }finally{syncing=false}
 redraw()}

let lastPull=0;
function syncSay(text){const el=document.getElementById('syncstate');el.textContent=syncConf()?text:'Sync is off';showAccount();syncCheck()}
function showAccount(){
 const a=account();$('loginform').hidden=!!a;$('loggedin').hidden=!a;$('who').textContent=a?'Logged in as '+a.email:'';
 $('oldsync').hidden=!!a;$('syncoff').hidden=!ghConf()}
// a clear warning on Today whenever there is no recent copy of the data online
const SYNC_LATE=12*3600000;
function syncCheck(){
 const on=syncConf(),ok=+localStorage.getItem('syncok'),late=on&&ok&&Date.now()-ok>SYNC_LATE,failed=on&&$('syncstate').textContent.startsWith('Not synced:')&&!$('syncstate').textContent.endsWith('no connection');
 $('syncwarn').hidden=!!on&&!late&&!failed;
 $('syncwarnhead').textContent=!on?'Your data has no online copy':'Your data is not backed up online';
 $('syncwarntext').textContent=!on?'You are not logged in on this device. Log in from Settings. If your data has disappeared, this also brings it back.':failed?$('syncstate').textContent+'. Open Settings to fix it.':'Last copy saved '+new Date(ok).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+'. Connect to the internet and keep the app open for a minute.'}
// redraw after new data arrives, but never while the user is typing
function redraw(){
 const a=document.activeElement;if(!stale||(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='checkbox'))return;
 stale=false;
 (load('cats').length?load('cats'):[]).forEach(c=>CATS.includes(c)||CATS.push(c));fillCats($('cat').value==='Other'?undefined:$('cat').value);
 render();renderDay();renderStudy();renderReport();renderIdeas();renderResources();renderJobs();renderMoney();renderJournal();renderSleep();renderWeek();renderHabits();renderZikr();renderTimer();window.renderLearn&&renderLearn();applyOrder();balance();
 if(!$('area').hidden)renderArea();if(!$('calendar').hidden)renderCalendar()}
async function tick(){
 if(!syncConf()||document.hidden||syncing)return redraw();
 const base=localStorage.getItem('syncbase');
 if(Date.now()-lastPull>30000||(db&&(!base||!same(await localData(),JSON.parse(base))))){if(Date.now()-lastPull>4000)await syncNow()}
 redraw()}
function startSync(){
 // ask the browser not to clear this app's data on its own when space runs low
 if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
 $('syncfix').onclick=()=>show('settings');
 const conf=ghConf();if(conf){$('syncrepo').value=conf.repo;$('oldsync').open=true}
 $('loginform').onsubmit=async e=>{e.preventDefault();$('syncstate').textContent='Logging in…';
  try{const a=await sbLogin('password',{email:$('email').value.trim(),password:$('password').value});
   await syncNow(); // first collect anything still waiting in the old GitHub copy
   while(syncing)await new Promise(r=>setTimeout(r,200));
   localStorage.setItem('account',JSON.stringify(a));localStorage.removeItem('syncbase');localStorage.removeItem('syncok');$('password').value='';stale=true;showAccount();await syncNow()
  }catch(err){$('syncstate').textContent=err.status?err.message:'No connection'}};
 $('logout').onclick=()=>{localStorage.removeItem('account');localStorage.removeItem('syncbase');localStorage.removeItem('syncok');syncSay('Logged out')};
 $('syncon').onclick=async()=>{
  const repo=$('syncrepo').value.trim().replace(/^https:\/\/github\.com\//,'').replace(/(\.git)?\/*$/,''),token=$('synctoken').value.trim()||(ghConf()||{}).token;
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!token){$('syncstate').textContent='Write the repo as name/repo and paste the token';return}
  $('syncstate').textContent='Checking…';
  try{const info=await gh({repo,token},'');
   if(!info||info.private!==true){$('syncstate').textContent='This repo is not private. Your data would be public, so sync was not turned on.';return}
   const before=ghConf();if(!before||before.repo!==repo)localStorage.removeItem('syncbase');
   localStorage.setItem('sync',JSON.stringify({repo,token}));$('synctoken').value='';stale=true;await syncNow()
  }catch(e){$('syncstate').textContent=e.status?e.message:'No connection'}};
 $('syncoff').onclick=()=>{localStorage.removeItem('sync');localStorage.removeItem('syncbase');localStorage.removeItem('syncok');syncSay('')};
 syncSay('Waiting to sync');
 setInterval(tick,3000);setInterval(syncCheck,60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastPull=0;tick()}else syncNow()});
 addEventListener('online',()=>{lastPull=0;tick()})}
startSync();
