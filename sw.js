// keeps a copy of the app on the device, so it opens and works without internet
const C='v13',F=['./','index.html','manifest.json','icon.png','sync.js','learn.js'],FONTS=['fonts.googleapis.com','fonts.gstatic.com'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'})))))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const q=e.request,u=new URL(q.url);if(q.method!=='GET')return;
 const own=u.origin===location.origin,font=FONTS.includes(u.hostname);if(!own&&!font)return;
 const saved=()=>caches.match(q,{ignoreSearch:own});
 const fresh=()=>fetch(q,own?{cache:'no-cache'}:undefined).then(r=>{if(r.ok||r.type==='opaque'){const x=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(q,x)))}return r});
 if(font){e.respondWith(saved().then(r=>r||fresh()));return}
 // newest version when the internet is good; the saved copy when it is off or slow
 const net=fresh();e.waitUntil(net.catch(()=>{}));
 e.respondWith(Promise.race([net,new Promise((ok,no)=>setTimeout(no,3000))]).catch(()=>saved().then(r=>r||net)))});
