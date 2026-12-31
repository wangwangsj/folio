(async()=>{
const $=s=>document.querySelector(s), site=$('#site'),game=$('#game'), pane=$('aside'), msg=$('#msg'), args=new URLSearchParams(location.hash.slice(1));
const state=args.has('k')?{k:args.get('k'),go:args.get('go')}:history.state;
if(!state?.k)return;
history.replaceState(state,'',location.pathname);
const id=crypto.randomUUID(),prefix='v/'+id+'/';
const fail=(m)=>{document.body.className='';msg.textContent=m;$('#retry').hidden=false};
document.body.className='busy';msg.textContent='正在打开作品集…';
let fallback;
try{
 if(!/^[a-zA-Z0-9_-]{43}$/.test(state.k))return fail('链接不完整，请重新点击简历中的作品链接。');
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(state.k.replaceAll('-','+').replaceAll('_','/')+'='),s=>s.charCodeAt(0)),'AES-GCM',false,['decrypt']);
const decode=id=>Uint8Array.from(atob($('#'+id).textContent.trim()),x=>x.charCodeAt(0));
const unseal=async b=>new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},key,b.slice(12)));
const quick=$('#quick'),info=$('#qinfo'),full=$('#full'),manifest=decode('manifest');
let interacting=false,done=false;
let cards;
try{cards=JSON.parse(new TextDecoder().decode(await unseal(decode('cards'))))}
catch{return fail('邀请链接无效，请重新点击简历中的作品链接。')}
const make=(tag,text)=>{let el=document.createElement(tag);if(text)el.textContent=text;return el};
const videoBytes=async n=>{
 const urls=[new URL('p/'+n,location.href).href];
 if(location.hostname==='wangwangsj.github.io')urls.push('https://gcore.jsdelivr.net/gh/wangwangsj/folio@main/p/'+n,'https://raw.githubusercontent.com/wangwangsj/folio/main/p/'+n);
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),60000);
 try{
 const buf=await Promise.any(urls.map(async(url,i)=>{
  if(i)await new Promise(r=>setTimeout(r,1450*i));
  const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'force-cache',signal:ctrl.signal});
  if(!r.ok)throw Error();
  return unseal(new Uint8Array(await r.arrayBuffer()))
 }));
 return buf[0]===90?new Uint8Array(await new Response(new Blob([buf.slice(1)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()):buf.slice(1)
 }finally{ctrl.abort();clearTimeout(timer)}
};
for(const card of cards){
 const item=make('article'),btn=make('button'),pic=make('img'),out=make('output');
 pic.src='data:image/webp;base64,'+card.picture;pic.alt=card.title;btn.append(pic);
 item.append(btn,make('h3',card.title),make('p',card.source),out);
 if(card.bv&&/^BV\w+$/.test(card.bv)){
  const a=make('a','　B 站原片 ↗');a.href='https://www.bilibili.com/video/'+card.bv+'/';a.rel='noreferrer';a.target='_blank';item.append(a)
 }
 $('#pieces').append(item);
 btn.onclick=async()=>{
  interacting=true;btn.disabled=true;
  try{
   const [type,len,parts]=card.file,bufs=[];let received=0;
   if(card.stream){
    const meta=card.stream,bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    const v=make('video'),choose=make('select');
    choose.setAttribute('aria-label','选择实机章节');
    choose.style.cssText='color:#eee;background:#242424;padding:8px;max-width:100%;margin-top:8px';
    meta.clips.forEach(([name],i)=>choose.add(new Option((i+1)+' · '+name,i)));
    v.controls=true;v.playsInline=true;v.muted=true;v.poster=pic.src;
    v.onplay=()=>quick.querySelectorAll('video').forEach(x=>{if(v!==x)x.pause()});
    btn.replaceWith(v);v.after(choose);
    const cache=new Map();
    const slice=async(a,len)=>{
     let pos=0;const chunks=[];
     for(const [n,start,l] of parts){
      if(pos<a+len&&pos+l>a){
       if(!cache.has(n))cache.set(n,videoBytes(n).catch(e=>{cache.delete(n);throw e}));
       const block=await cache.get(n);
       chunks.push(block.subarray(start+Math.max(0,a-pos),start+Math.min(l,a+len-pos)));
       if(cache.size>6)cache.delete(cache.keys().next().value);
      }
      pos+=l;if(pos>=a+len)break;
     }
     return chunks
    };
    let native=false,epoch=0;
    const clip=async i=>{
     const token=++epoch;
     native=true;v.onseeking=v.ontimeupdate=v.onplaying=v.onerror=null;
     v.pause();choose.value=i;choose.onchange=()=>clip(+choose.value);
     v.onended=()=>{if(i+1<meta.clips.length)clip(i+1)};
     const [name,a,l,pre,post]=meta.clips[i];
     out.textContent='加载 '+name+'…';
     try{
      const chunks=await slice(a,l);if(token!==epoch)return;
      URL.revokeObjectURL(v.src);
      v.src=URL.createObjectURL(new Blob([bytes(pre),...chunks,bytes(post)],{type}));
      out.textContent='';if(!quick.hidden)v.play().catch(()=>{});
     }catch{if(token===epoch){choose.selectedIndex=-1;out.textContent='请重新选择章节重试。'}}
    };
    const codec='video/mp4; codecs="avc1.640028"';
    if(!window.MediaSource?.isTypeSupported(codec))return clip(0);
    const ms=new MediaSource(),rows=meta.fragments;
    v.onerror=()=>clip(+choose.value);
    v.src=URL.createObjectURL(ms);
    ms.addEventListener('sourceopen',async()=>{
     if(native)return;
     try{
      const sb=ms.addSourceBuffer(codec);
      const update=fn=>new Promise((res,rej)=>{
       sb.onupdateend=res;sb.onerror=rej;fn();
      });
      await update(()=>sb.appendBuffer(bytes(meta.init)));
      ms.duration=meta.duration;
      let busy=false;
      const pump=async()=>{
       if(native||busy||quick.hidden)return;
       busy=true;
       try{
        const t=v.currentTime;
        choose.value=meta.starts.findLastIndex(s=>s<=t+.005);
        const next=rows.findLastIndex(r=>r[0]<=t+.005);
        for(let i=Math.max(next,0);i<rows.length&&rows[i][0]<=t+3.5;i++){
         const [s,a,l,h]=rows[i];
         let stored=false;
         for(let j=0;j<sb.buffered.length;j++)if(sb.buffered.start(j)<=s+.10&&sb.buffered.end(j)>s+.10)stored=true;
         if(stored)continue;
         if(t>7)await update(()=>sb.remove(0,t-6));
         if(t+9<meta.duration)await update(()=>sb.remove(t+8,meta.duration));
         const chunks=await slice(a,l);
         if(native)return;
         const data=await new Blob([bytes(h),...chunks]).arrayBuffer();
         await update(()=>sb.appendBuffer(data));
         out.textContent='';
         if(i===0&&t===0&&!quick.hidden)v.play().catch(()=>{});
         if(Math.abs(t-v.currentTime)>2)break;
        }
       }catch{if(!native)clip(+choose.value)}
       finally{busy=false}
      };
      choose.onchange=()=>{v.currentTime=meta.starts[+choose.value];v.play().catch(()=>{});pump()};
      v.ontimeupdate=v.onseeking=v.onplaying=pump;
      await pump();
      if(!native&&!quick.hidden)v.play().catch(()=>{});
     }catch{if(!native)clip(+choose.value)}
    },{once:true});
    const timer=setInterval(()=>{if(native||!v.isConnected)return clearInterval(timer);if(!v.paused||v.seeking)v.ontimeupdate?.()},350);
    return
   }
   out.textContent='正在载入原片…';
   for(let i=0;i<parts.length;i+=3){
    const batch=await Promise.all(parts.slice(i,i+3).map(async([n,start,len])=>(await videoBytes(n)).slice(start,start+len)));
    for(const part of batch){bufs.push(part);received+=part.length}
    out.textContent='载入原片 '+Math.round(received*100/len)+'%';
   }
   if(received!==len)throw Error();
   const v=make('video');v.controls=true;v.playsInline=true;v.muted=true;v.poster=pic.src;
   v.src=URL.createObjectURL(new Blob(bufs,{type}));
   v.onplay=()=>quick.querySelectorAll('video').forEach(x=>{if(v!==x)x.pause()});
   btn.replaceWith(v);out.textContent='';if(!quick.hidden)v.play().catch(()=>{})
  }catch{out.textContent='视频连接暂时中断，点封面重试。';btn.disabled=false}
 };
}
const compact=()=>{if(!done){quick.hidden=false;$('main').hidden=true;document.body.className=''}};
const slow=()=>{compact();info.textContent='精选案例 · 点封面看实机';};
setTimeout(compact,1100);
for(const ev of ['pointerdown','wheel','keydown','touchstart'])quick.addEventListener(ev,()=>interacting=true,{passive:true});
const showFull=()=>{
 quick.querySelectorAll('video').forEach(v=>v.pause());quick.hidden=true;$('main').hidden=true;site.hidden=false;done=true;
};
full.onclick=showFull;
const handoff=()=>{if(interacting&&!quick.hidden){full.hidden=false;info.textContent='完整版已就绪，可进入游戏试玩。';site.contentDocument?.querySelectorAll('video').forEach(v=>v.pause())}else showFull()};
if(!navigator.serviceWorker||!window.DecompressionStream)return slow();
fallback=slow;
 const sw=navigator.serviceWorker;
 if(!await window.installing)await sw.register('./sw.js');
 const reg=await sw.ready;
 const send=()=>new Promise(resolve=>{
  const ch=new MessageChannel();const timer=setTimeout(()=>resolve('error'),45000);
  ch.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};
  reg.active.postMessage({id,key,manifest,shell:decode('shell'),warm:!state.go&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!navigator.connection?.saveData},[ch.port2]);
 });
 sw.onmessage=e=>{if(e.data?.restore===id)send()};
 const status=await send();
 if(status==='invalid')return fail('邀请链接无效，请重新点击简历中的作品链接。');
 if(status!=='ok')throw Error();
 const target=state.go==='v28'?'#work/v28':state.go==='games'?'#games':'';
 // Reveal the interactive page without waiting for unrelated images or video buffers.
 let shown=false;
 const reveal=()=>{
  clearInterval(ready);
  if(shown)return;
  shown=true;
  if(!site.contentDocument?.querySelector('.hero, #games'))return slow();
  // Reuse authenticated card art until the original full-size posters arrive.
  const doc=site.contentDocument;
  const posters=['show-ink','inn-door','inmo-live','4','7','show-zombie','show-rhythm','v28'];
  for(const el of doc.querySelectorAll('img[src],video[poster]')){
   const src=el.getAttribute('poster')||el.getAttribute('src');
   const index=posters.findIndex(name=>src==='media/'+name+'.webp');
   const art=cards[index]?.picture;
   if(!art||el.complete||!/^[-+/a-zA-Z0-9_=]+$/.test(art))continue;
   el.style.backgroundImage='url("data:image/webp;base64,'+art+'")';
   el.style.backgroundSize='cover';el.style.backgroundPosition='center';
   const clean=()=>{el.style.backgroundImage='';el.style.backgroundSize='';el.style.backgroundPosition=''};
   el.addEventListener(el.tagName==='IMG'?'load':'playing',clean,{once:true});
  }
  handoff();
  document.body.className='';
  if(target==='#games')site.contentDocument.querySelector('#games').scrollIntoView({behavior:'instant'});
 };
 const ready=setInterval(()=>{
  const doc=site.contentDocument;
  if(doc?.readyState!=='loading'&&doc?.querySelector('#games-grid article'))reveal();
 },80);
 site.onload=reveal;
 site.src=prefix+'site/index.html'+target;
 const tips={ink:'墨刃·无相　/　WASD 移动 · 鼠标左键攻击',rhythm:'墨侠　/　Enter 开始 · F / J 击拍',zombie:'行尸余生　/　WASD 移动 · 长按 Esc 跳过开场'};
 let launched=null;
 const retryGame=document.createElement('button');
 retryGame.id='retryGame';retryGame.textContent='重试加载';retryGame.hidden=true;
 $('#tip').after(retryGame);
 const startGame=g=>{
  launched=g;retryGame.hidden=true;
  site.hidden=true;site.contentDocument.querySelectorAll('video').forEach(v=>v.pause());
  pane.hidden=false;$('#tip').textContent=tips[g];
  game.onload=()=>{if(!pane.hidden)game.focus()};
  game.contentWindow.location.replace(new URL(prefix+'play/'+g+'/index.html'+(g==='zombie'?'?quality=low':''),location.href).href);
 };
 retryGame.onclick=()=>{if(launched)startGame(launched)};
 sw.addEventListener('message',e=>{
  if(e.data?.failedGame!==launched||!launched||pane.hidden)return;
  $('#tip').textContent='游戏资源加载中断';retryGame.hidden=false;
 });
 addEventListener('message',e=>{
  const g=e.data?.playGame;
  if(e.source!==site.contentWindow||e.origin!==location.origin||!Object.hasOwn(tips,g))return;
  startGame(g);
 });
 $('#wide').onclick=()=>pane.requestFullscreen?.();
 $('#back').onclick=()=>{
  if(document.fullscreenElement)document.exitFullscreen();
  launched=null;retryGame.hidden=true;pane.hidden=true;game.contentWindow.location.replace('about:blank');site.hidden=false;site.focus();
 };
}catch{if(fallback)fallback();else fail('浏览器未能读取邀请，请在系统浏览器中重新打开。')}
})();
