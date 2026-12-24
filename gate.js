(async()=>{
const $=s=>document.querySelector(s), site=$('#site'),game=$('#game'), pane=$('aside'), msg=$('#msg'), args=new URLSearchParams(location.hash.slice(1));
const state=args.has('k')?{k:args.get('k'),go:args.get('go')}:history.state;
if(!state?.k)return;
history.replaceState(state,'',location.pathname);
const id=crypto.randomUUID(),prefix='v/'+id+'/';
const fail=(m)=>{document.body.className='';msg.textContent=m;$('#retry').hidden=false};
document.body.className='busy';msg.textContent='正在打开作品集…';
if(!navigator.serviceWorker||!window.DecompressionStream)return fail('请用新版 Chrome、Edge 或 Safari 打开简历中的链接。');
try{
 if(!/^[a-zA-Z0-9_-]{43}$/.test(state.k))return fail('链接不完整，请重新点击简历中的作品链接。');
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(state.k.replaceAll('-','+').replaceAll('_','/')+'='),s=>s.charCodeAt(0)),'AES-GCM',false,['decrypt']);
 const sw=navigator.serviceWorker;
 await sw.register('./sw.js');
 const reg=await sw.ready;
 const send=()=>new Promise(resolve=>{
  const ch=new MessageChannel();const timer=setTimeout(()=>resolve('error'),45000);
  ch.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data)};
  reg.active.postMessage({id,key},[ch.port2]);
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
  if(!site.contentDocument?.querySelector('.hero, #games'))return fail('暂时无法加载作品，请重试。');
  site.hidden=false;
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
 addEventListener('message',e=>{
  const g=e.data?.playGame;
  if(e.source!==site.contentWindow||e.origin!==location.origin||!Object.hasOwn(tips,g))return;
  site.hidden=true;site.contentDocument.querySelectorAll('video').forEach(v=>v.pause());
  pane.hidden=false;$('#tip').textContent=tips[g];
  game.onload=()=>{if(!pane.hidden)game.focus()};
  game.contentWindow.location.replace(new URL(prefix+'play/'+g+'/index.html'+(g==='zombie'?'?quality=low':''),location.href).href);
 });
 $('#wide').onclick=()=>pane.requestFullscreen?.();
 $('#back').onclick=()=>{
  if(document.fullscreenElement)document.exitFullscreen();
  pane.hidden=true;game.contentWindow.location.replace('about:blank');site.hidden=false;site.focus();
 };
}catch{fail('连接未完成，请检查网络后重试。')}
})();
