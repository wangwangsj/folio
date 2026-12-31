const root=self.registration.scope, sessions=new Map(), pending=new Map(), cache=new Map();
self.oninstall=()=>self.skipWaiting();
self.onactivate=e=>e.waitUntil(clients.claim());
async function inflate(b){return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}
async function decrypt(key,b){
 const iv=new Uint8Array(b,0,12);
 return crypto.subtle.decrypt({name:'AES-GCM',iv},key,new Uint8Array(b,12));
}
// The invite, manifest and all decrypted responses stay on the original origin.
// A delayed mirror request only carries a content-addressed encrypted blob.
// Yield pending gallery media while the user is loading a game.
// Resume automatically after the last game transfer (including on back).
let playing=0, resumeGallery, timer, blocked;
const gallery=new Set(), galleryQueue=[];
let activeGallery=0;
async function gallerySlot(load){
 if(activeGallery>=3)await new Promise(r=>galleryQueue.push(r));else activeGallery++;
 try{return await load()}finally{if(galleryQueue.length)galleryQueue.shift()();else activeGallery--}
}
async function download(path,kind){
 if(kind==='game'||kind==='detail'){
  clearTimeout(timer);
  if(!blocked)blocked=new Promise(r=>resumeGallery=r);
  playing++;
  for(const stop of gallery)stop.abort();
  try{return await transfer(path,null,kind==='detail')}
  finally{
   if(!--playing)timer=setTimeout(()=>{blocked=null;resumeGallery()},2400)
  }
 }
 if(kind!=='gallery')return transfer(path,null,kind==='hero');
 for(;;){
  while(blocked)await blocked;
  const stop=new AbortController();gallery.add(stop);
  try{return await transfer(path,stop.signal)}
  catch(err){if(!stop.signal.aborted)throw err}
  finally{gallery.delete(stop)}
 }
}
// Only ciphertext with a verified content address can use an alternate origin.
const cdn='https://gcore.jsdelivr.net/gh/wangwangsj/folio@main/';
let preferredUntil=0, lane=0;
async function transfer(path,pause,urgent=false){
 const media=/^p\/[a-f0-9]{32}\.bin$/.test(path);
 const mirror=media&&root==='https://wangwangsj.github.io/folio/';
 const get=async(url,signal,retry,progress)=>{
  const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',
   priority:urgent?'high':pause?'low':'auto',cache:media?(retry?'reload':'force-cache'):'no-cache',signal});
  if(!res.ok)throw Error('HTTP '+res.status);
  let b;
  if(res.body){
   // Do not discard a large, still-progressing bundle on slow connections.
   const reader=res.body.getReader(), parts=[];
   for(;;){
    const {done,value}=await reader.read();if(done)break;
    parts.push(value);progress(value.length)
   }
   b=await new Blob(parts).arrayBuffer()
  }else b=await res.arrayBuffer();
  if(media){
   const h=new Uint8Array(await crypto.subtle.digest('SHA-256',b),0,16);
   const name=Array.from(h,x=>x.toString(16).padStart(2,'0')).join('');
   if(path!=='p/'+name+'.bin')throw Error('Incomplete download')
  }
  return b;
 };
 for(let i=0;i<2;i++){
  const ctrl=new AbortController();
  let timeout,delay,lastByte=0;
  const abort=()=>ctrl.abort();
  const progress=()=>{clearTimeout(timeout);timeout=setTimeout(abort,media?20000:18000)};
  if(pause?.aborted)throw new Error('Paused');
  pause?.addEventListener('abort',abort);
  try{
   progress();
   if(!mirror)return await get(root+path,ctrl.signal,i,progress);
   const split=urgent&&!self.navigator?.connection?.saveData&&lane++<3;
   const preferCDN=split?lane%2===1:performance.now()<preferredUntil;
   const first=preferCDN?cdn:root, second=preferCDN?root:cdn;
   const race=!self.navigator?.connection?.saveData;
   // Measure delivery, not just first byte: slow trickles used to suppress fallback forever.
   let count=0,received=0;
   const load=async origin=>{
    const buf=await get(origin+path,ctrl.signal,i,bytes=>{
     if(origin===first){lastByte=performance.now();count++;received+=bytes}
     progress()
    });
    if(origin===cdn)preferredUntil=performance.now()+90000;
    else if(origin===root&&preferCDN)preferredUntil=0;
    return buf
   };
   const main=load(first);
   const fallback=new Promise((resolve,reject)=>{
    let started=false;
    const run=()=>{
     if(started||ctrl.signal.aborted)return;
     started=true;load(second).then(resolve,reject)
    };
    if(race){
     const check=()=>{
      if(!count||performance.now()-lastByte>1400||received<lowLimit)return run();
      delay=setTimeout(run,urgent?1800:3200)
     };
     const lowLimit=urgent?420000:240000;
     delay=setTimeout(check,urgent?1350:2100)
    }
    main.catch(run);
    ctrl.signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
   });
   try{return await Promise.any([main,fallback])}
   catch(e){
    if(ctrl.signal.aborted)throw e;
    return await get('https://raw.githubusercontent.com/wangwangsj/folio/main/'+path,ctrl.signal,i,progress)
   }
  }catch(e){if(i||pause?.aborted)throw e}
  finally{pause?.removeEventListener('abort',abort);clearTimeout(delay);clearTimeout(timeout);ctrl.abort()}
 }
}
const validOwner=c=>c&&c.frameType==='top-level'&&[root,root+'index.html'].includes(c.url.split(/[?#]/)[0]);
self.onmessage=e=>{
 if(!validOwner(e.source))return;
 // De-duplicate early work against the first range read. Never open a session
 // until the full encrypted manifest has passed authentication.
 if(e.data?.hintKey&&Array.isArray(e.data.prime)){
  const names=e.data.prime.slice(0,3).filter(n=>/^[a-f0-9]{32}\.bin$/.test(n));
  e.waitUntil(Promise.allSettled(names.map(n=>chunk(e.data.hintKey,n,'hero'))));
  return
 }
 if(!e.data?.key)return;
 const {key,id}=e.data, port=e.ports[0];
 e.waitUntil((async()=>{
  try{
   const files=JSON.parse(new TextDecoder().decode(await inflate(await decrypt(key,e.data.manifest?.buffer||await download('index.bin')))));
   if(e.data.shell){
    const boot=files['site/index.html'][2][0][0];
    cache.set(boot,await unpack(key,e.data.shell.buffer));
   }
   sessions.set(id,{files,key,owner:e.source.id,id,allowIdle:e.data.warm===true});
   const preview=(files['site/abr/ink-hero-web/540/0.m4s']||files['site/media/ink-hero-web.mp4'])?.[2];
   if(preview&&e.data.warm!==false){
    for(const [n] of preview.slice(0,3))chunk(key,n,'hero').catch(()=>{});
   }

   pending.get(id)?.();port?.postMessage('ok');
   for(const [sid,s] of sessions)if(!await clients.get(s.owner))sessions.delete(sid);
  }catch(err){port?.postMessage(err.name==='OperationError'?'invalid':'error')}
 })());
};
async function authorize(id){
 if(!sessions.has(id)){
  if(!pending.has(id)){
   let done;
   const p=new Promise(r=>done=r);
   done.promise=p;pending.set(id,done);
   setTimeout(()=>{pending.delete(id);done()},9000);
   for(const c of await clients.matchAll({type:'window',includeUncontrolled:true}))if(validOwner(c))c.postMessage({restore:id});
  }
  await pending.get(id)?.promise
 }
 const s=sessions.get(id);
 if(s&&validOwner(await clients.get(s.owner)))return s;
 sessions.delete(id);
}
const inflight=new Map(), line=[];
let runningGames=0;
async function limitedGame(load){
 if(runningGames>=6)await new Promise(r=>line.push(r));else runningGames++;
 try{return await load()}
 finally{if(line.length)line.shift()();else runningGames--}
}
async function unpack(key,data){
 const plain=await decrypt(key,data);
 return new Uint8Array(new Uint8Array(plain)[0]===90?await inflate(plain.slice(1)):plain.slice(1))
}
async function chunk(key,n,kind){
 const hit=cache.get(n);
 if(hit){cache.delete(n);cache.set(n,hit);return hit}
 if(inflight.has(n))return inflight.get(n);
 const work=(async()=>{
  const load=()=>kind==='gallery'?gallerySlot(()=>download('p/'+n,kind)):download('p/'+n,kind);
  const hit=await cached(n);
  const data=hit||await (kind==='game'?limitedGame(load):load());
  const result=await unpack(key,data);
  if(!hit&&kind!=='game')await keep(n,data);
  cache.set(n,result);
  if(cache.size>24)cache.delete(cache.keys().next().value);
  return result
 })();
 inflight.set(n,work);
 try{return await work}finally{inflight.delete(n)}
}
// Use spare bandwidth only after the entire opening reel has arrived.
async function cueNext(session){
 const network=self.navigator.connection;
 if(!session.allowIdle||session.cued||network?.saveData||/2g|3g/.test(network?.effectiveType))return;
 session.cued=true;
 const names=['show-zombie','show-rhythm'];
 const groups=names.map((name,i)=>session.files['site/media/'+name+'.mp4']?.[2].slice(0,i?3:5)||[]);
 // Alternating chunks limits speculative transfers to one at a time and 12 MiB total.
 let budget=12*1024*1024;
 for(let i=0;i<5;i++)for(const parts of groups){
  if(!parts[i])continue;
  const [n,,size]=parts[i];
  if(size>budget||session.busy||playing||sessions.get(session.id)!==session)return;
  const owner=await clients.get(session.owner);
  if(!owner||owner.visibilityState==='hidden')return;
  budget-=size;
  await chunk(session.key,n,'gallery')
 }
}
async function serve(req){
 const path=decodeURIComponent(req.url.slice(root.length+2).split(/[?#]/)[0]), k=path.indexOf('/');
 const session=await authorize(path.slice(0,k));
 if(!session)return new Response('请从简历重新打开作品集。',{status:403});
 const name=path.slice(k+1);
 if(!Object.hasOwn(session.files,name))return new Response('',{status:404});
 const [mime,len,parts]=session.files[name];
 let a=0,b=len-1,status=200;
 const h={'Content-Type':mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'};
 const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range'));
 if(m){
  if(!m[1])a=Math.max(0,len-Number(m[2]));
  else{a=+m[1];if(m[2])b=Math.min(b,+m[2])}
  if(a>b)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+len}});
  status=206;h['Content-Range']='bytes '+a+'-'+b+'/'+len;
 }
 h['Content-Length']=String(b-a+1);
 const todo=[];let pos=0;
 for(const [n,offset,L] of parts){
  if(pos<=b&&pos+L>a)todo.push([n,offset+Math.max(0,a-pos),offset+Math.min(L,b+1-pos)]);
  pos+=L;
 }
 // Pause poster/preview transfers while a film chosen in a case is downloading.
 const detail=name.endsWith('.mp4')&&!/\/(ink-hero-web|show-zombie|show-rhythm)\.mp4$/.test(name);
 const kind=name.startsWith('site/abr/')?'hero':!detail&&name.startsWith('site/')&&name.endsWith('.mp4')?'hero':name==='site/media/ink-hero-web.webp'?null:/^site\/media\/(show-zombie|show-rhythm)\.webp$/.test(name)?'cover':name.startsWith('play/')?'game':detail?'detail':/\.(webp|jpg|png|mp4)$/i.test(name)?'gallery':null;
 const opening=name==='site/media/ink-hero-web.mp4';
 if(!opening&&(kind==='hero'||kind==='game'||kind==='detail'))session.busy=true;
 let i=0,ended=false;
 const body=req.method==='HEAD'?null:new ReadableStream({
  async pull(controller){
   if(i===todo.length){
    controller.close();
    if(opening&&a===0&&b===len-1&&!ended)cueNext(session).catch(()=>{});
    return
   }
   const [n,s,t]=todo[i++];
   const fetching=chunk(session.key,n,kind);
   // Pair small sequential fragments so round-trip latency is not paid for every second.
   const seg=/^(site\/abr\/[^/]+\/\d+\/)(\d+)\.m4s$/.exec(name);
   if(seg&&Number(seg[2])%2===0&&!self.navigator?.connection?.saveData){
    const adjacent=session.files[seg[1]+(Number(seg[2])+1)+'.m4s'];
    if(adjacent)chunk(session.key,adjacent[2][0][0],'hero').catch(()=>{})
   }
   if(kind==='hero'&&i+1<todo.length&&!self.navigator?.connection?.saveData)
    chunk(session.key,todo[i+1][0],kind).catch(()=>{});
   if(i<todo.length)chunk(session.key,todo[i][0],kind).catch(()=>{});
   let bytes;
   try{bytes=await fetching}
   catch(error){
    if(kind==='game'&&!ended){
     const owner=await clients.get(session.owner);
     owner?.postMessage({failedGame:name.split('/')[1]});
    }
    throw error
   }
   if(!ended)controller.enqueue(bytes.subarray(s,t));
  },cancel(){ended=true}
 });
 return new Response(body,{status,headers:h})
}
// Store immutable ciphertext only. Never cache a decrypted /v/ response or an invitation.
const vaultName='folio-cipher-v1', pageName='folio-entry-v1';
const saved=()=>self.caches.open(vaultName);
async function cached(n){
 if(!self.caches)return;
 try{
  const store=await saved(),url=root+'p/'+n, hit=await store.match(url);
  if(!hit)return;
  const data=await hit.arrayBuffer();
  const h=new Uint8Array(await crypto.subtle.digest('SHA-256',data),0,16);
  if(Array.from(h,x=>x.toString(16).padStart(2,'0')).join('')+'.bin'===n)return data;
  await store.delete(url)
 }catch{}
}
let writes=Promise.resolve();
function keep(n,data){
 if(!self.caches||data.byteLength>2200000)return;
 writes=writes.then(async()=>{
  const store=await saved(),url=root+'p/'+n;
  // Limit the fragment count; clear oldest non-opening blocks first.
  const keys=await store.keys();
  if(keys.length>=240||keys.length>=96&&data.byteLength>900000){
   const pinned=new Set();
   for(const s of sessions.values()){
    for(const [k,r] of Object.entries(s.files))if(k.startsWith('site/abr/ink-hero-web/'))pinned.add(root+'p/'+r[2][0][0])
   }
   for(const req of keys.filter(r=>!pinned.has(r.url)).slice(0,Math.max(8,keys.length-239)))await store.delete(req)
  }
  await store.put(url,new Response(data,{headers:{'Content-Type':'application/octet-stream'}}))
 }).catch(()=>{});
 return writes
}
async function saveEntry(r){
 if(!r.ok||r.redirected||!r.headers.get('content-type')?.includes('text/html'))return r;
 const text=await r.clone().text();
 if(text.includes('id="manifest"')&&text.includes('id="shell"')&&text.includes('id="cards"')){
  const cache=await self.caches.open(pageName);
  await cache.put(root,new Response(text,{headers:{'Content-Type':'text/html;charset=utf-8','Referrer-Policy':'no-referrer','Cache-Control':'no-store'}})).catch(()=>{})
 }
 return r
}
// A first navigation usually predates worker activation. Reuse the HTTP cache;
// only-if-cached ensures this never adds another download.
if(self.caches)self.addEventListener('activate',e=>{
 e.waitUntil(fetch(root,{cache:'only-if-cached',mode:'same-origin'}).then(saveEntry).catch(()=>{}))
});
async function entry(event){
 const req=event.request;
 const fresh=fetch(req);
 const update=fresh.then(saveEntry).catch(()=>null);
 event.waitUntil(update);
 const hit=await self.caches.open(pageName).then(c=>c.match(root)).catch(()=>null);
 if(!hit)return fresh;
 return Promise.race([update.then(r=>r?.ok?r:hit),new Promise(r=>setTimeout(()=>r(hit),1200))])
}
self.onfetch=e=>{
 const u=new URL(e.request.url);
 if(e.request.url.startsWith(root+'v/'))return e.respondWith(serve(e.request));
 if(self.caches&&e.request.method==='GET'&&e.request.mode==='navigate'&&!u.search&&[root,root+'index.html'].includes(u.origin+u.pathname))e.respondWith(entry(e))
};
