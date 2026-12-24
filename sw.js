const root=self.registration.scope, sessions=new Map(), pending=new Map(), cache=new Map();
self.oninstall=()=>self.skipWaiting();
self.onactivate=e=>e.waitUntil(clients.claim());
async function inflate(b){return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()}
async function decrypt(key,b){
 const iv=new Uint8Array(b,0,12);
 return crypto.subtle.decrypt({name:'AES-GCM',iv},key,new Uint8Array(b,12));
}
async function download(path){
 for(let i=0;i<3;i++){
  try{
   const r=await fetch(root+path,{cache:path.startsWith('p/')?'force-cache':'no-cache',signal:AbortSignal.timeout(75000)});
   if(!r.ok)throw Error('HTTP '+r.status);
   return await r.arrayBuffer()
  }catch(e){if(i===2)throw e}
 }
}
const validOwner=c=>c&&c.frameType==='top-level'&&[root,root+'index.html'].includes(c.url.split(/[?#]/)[0]);
self.onmessage=e=>{
 if(!validOwner(e.source)||!e.data?.key)return;
 const {key,id}=e.data, port=e.ports[0];
 e.waitUntil((async()=>{
  try{
   const files=JSON.parse(new TextDecoder().decode(await inflate(await decrypt(key,await download('index.bin')))));
   sessions.set(id,{files,key,owner:e.source.id});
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
async function chunk(key,n){
 let p=cache.get(n);
 if(!p){
  p=(async()=>{
   const plain=await decrypt(key,await download('p/'+n));
   return new Uint8Array(new Uint8Array(plain)[0]===90?await inflate(plain.slice(1)):plain.slice(1))
  })();
  cache.set(n,p);p.catch(()=>cache.delete(n));
  if(cache.size>24)cache.delete(cache.keys().next().value);
 }else{cache.delete(n);cache.set(n,p)}
 return p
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
 let i=0,ended=false;
 const body=req.method==='HEAD'?null:new ReadableStream({
  async pull(controller){
   if(i===todo.length){controller.close();return}
   const [n,s,t]=todo[i++];
   const fetching=chunk(session.key,n);
   if(i<todo.length && i>1)chunk(session.key,todo[i][0]).catch(()=>{});
   const bytes=await fetching;
   if(!ended)controller.enqueue(bytes.subarray(s,t));
  },cancel(){ended=true}
 });
 return new Response(body,{status,headers:h})
}
self.onfetch=e=>{if(e.request.url.startsWith(root+'v/'))e.respondWith(serve(e.request))};

