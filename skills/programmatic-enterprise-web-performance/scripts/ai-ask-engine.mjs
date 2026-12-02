// ai-ask-engine.mjs — the ai-ask slot (OMNIFRAME, 2026-12-02): ChatGPT and Gemini are asked in the work browser, logged-out or signed-in, one at a time,
// the locked text 1 then the follow-up text 2 in the SAME chat each, at the work browser's debugging port. Text goes in by paste/insertText (never key-typed);
// the send is per engine (Enter for ChatGPT, the Send button for Gemini); the reply is waited for by an in-page MutationObserver that resolves when the Copy button appears (render-complete);
// the reply is taken by the page's OWN copy button, called through CDP by selector with userGesture (no coordinate click); ai-oneshot.mjs does every box/save/blocked check.
// A sign-in form is never typed into; a robot/human wall is never passed — it is recorded with: ai-oneshot blocked <url> <engine> --reason "...". No model is called.
// Usage: node ai-ask-engine.mjs <url> [--cwd DIR] [--port N] [--engines a,b] [--engines-file F]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2), pos = [], opt = new Map();
for (let i=0;i<argv.length;i++){ if(!argv[i].startsWith('--')){pos.push(argv[i]);continue;} const k=argv[i].slice(2); opt.set(k, (i+1<argv.length && !argv[i+1].startsWith('--'))?argv[++i]:'true'); }
const URL = pos[0]; if(!URL){console.error('need <url>');process.exit(2);}
const cwd = opt.get('cwd') || process.cwd();
const engList = (opt.get('engines')||'chatgpt,gemini').split(',').map(s=>s.trim()).filter(Boolean);
const engFile = opt.get('engines-file') || path.join(here,'work-browser-engines.json');
const CFGALL = JSON.parse(fs.readFileSync(engFile,'utf8'));
// port: --port, else the open work browser's port
let port = opt.has('port') ? Number(opt.get('port')) : null;
if(!port){ try { port = Number((await import('./work-browser.mjs')).workPort()) || null; } catch { port = null; } }
if(!port){ console.error('BLOCKED: the work browser is not open | unblocks: node work-browser.mjs open'); process.exit(3); }
const base='http://127.0.0.1:'+port;
const aoo=(args)=>{const r=spawnSync(process.execPath,[path.join(here,'ai-oneshot.mjs'),...args],{cwd:here,encoding:'utf8',timeout:30000});const out=((r.stdout||'')+(r.stderr||'')).trim();return {code:r.status,out};};
const ps=(cmd)=>{const r=spawnSync('powershell',['-NoProfile','-ExecutionPolicy','Bypass','-Command',cmd],{encoding:'utf8',timeout:15000});return (r.stdout||'');};
const getClip=()=>ps('Get-Clipboard -Raw');
const setClip=(text)=>{const f=path.join(cwd,'_clip.txt');fs.writeFileSync(f,text);ps("Set-Clipboard -Value ([IO.File]::ReadAllText('"+f.replace(/\\/g,'\\\\')+"'))");};
const q=s=>String(s).replace(/'/g,"\\'");
const log=[]; const asked={}; const say=(m)=>{log.push(m); console.log(m);};
async function run(engine){
  const C = CFGALL[engine]; if(!C){say(engine+': no config');return;}
  asked[engine]={asked:false};
  const listR=await fetch(base+'/json/list',{signal:AbortSignal.timeout(8000)}).then(r=>r.json());
  // always start on a FRESH renderer: a wedged tab can't process Page.navigate, so close any existing tab for this engine and open a new one. The /json HTTP endpoints are renderer-independent.
  for(const t of listR.filter(t=>t.type==='page'&&(t.url||'').includes(C.match))){ try{ await fetch(base+'/json/close/'+t.id,{signal:AbortSignal.timeout(5000)}); }catch(e){} }
  await new Promise(r=>setTimeout(r,900));
  const openUrl=base+'/json/new?'+encodeURIComponent(C.base);
  let target=await fetch(openUrl,{method:'PUT',signal:AbortSignal.timeout(8000)}).then(r=>r.json()).catch(()=>null);
  if(!target||!target.webSocketDebuggerUrl){ target=await fetch(openUrl,{signal:AbortSignal.timeout(8000)}).then(r=>r.json()).catch(()=>null); }
  if(!target||!target.webSocketDebuggerUrl){say(engine+': could not open a fresh tab');asked[engine]={asked:false,blocked:'no tab'};return;}
  say(engine+': fresh tab '+String(target.id).slice(0,8));
  const ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r);ws.addEventListener('error',j);});
  let id=0;const pend=new Map();let answerReqId=null;let streamBuf='';const streamChunks=[];let lastChunkAt=0;let armed=false;
  ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);
   if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;}
   if(C.wake==='network'&&m.method==='Network.responseReceived'){const mt=(m.params.response&&m.params.response.mimeType)||'';const u=m.params.response.url||'';const re=new RegExp(C.streamRe||'conversation','i');if(armed&&!answerReqId&&(re.test(mt)||re.test(u))){answerReqId=m.params.requestId;}}
   if(C.wake==='network'&&m.method==='Network.dataReceived'&&m.params.requestId===answerReqId&&m.params.data){streamChunks.push(m.params.data);lastChunkAt=Date.now();}
  });
  const cmd=(me,pa={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:me,params:pa}));});
  const evalJS=async(e,g=false,ms=20000)=>{const r=await Promise.race([cmd('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true,userGesture:g}),new Promise(res=>setTimeout(()=>res('__TO__'),ms))]);if(r==='__TO__')return '__EVAL_TIMEOUT__';return r&&r.result&&r.result.result?r.result.result.value:undefined;};
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const getBody=async(rid,ms=15000)=>{ if(!rid)return ''; const r=await Promise.race([cmd('Network.getResponseBody',{requestId:rid}),new Promise(res=>setTimeout(()=>res('__TO__'),ms))]); if(r==='__TO__'||!r||!r.result)return ''; return r.result.body||''; };
  const extractNdjson=(body)=>{ if(!body)return ''; const lines=String(body).split('\n'); let best=''; for(const ln of lines){ if(!ln.trim())continue; let o; try{o=JSON.parse(ln);}catch(e){continue;} if(o.type!=='content')continue; let t=''; if(typeof o.fallbackMarkdown==='string'&&o.fallbackMarkdown.length)t=o.fallbackMarkdown; else if(o.dil&&typeof o.dil.fallbackMarkdown==='string'&&o.dil.fallbackMarkdown.length)t=o.dil.fallbackMarkdown; else if(typeof o.markdown==='string'&&o.markdown.length)t=o.markdown; else if(o.dil&&o.dil.constants){t=Object.keys(o.dil.constants).sort((a,b)=>(+a)-(+b)).map(k=>o.dil.constants[k]).filter(v=>typeof v==='string').join('\n');} if(t.length>best.length)best=t; } return best; };
  const key=async(k,vk,mods)=>{const code=k==='Enter'?'Enter':('Key'+k.toUpperCase());await cmd('Input.dispatchKeyEvent',{type:'keyDown',key:k,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:mods||0});await cmd('Input.dispatchKeyEvent',{type:'keyUp',key:k,code,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk,modifiers:mods||0});};
  const focusExpr="(function(){var el=document.querySelector(\""+q(C.composer)+"\");if(el){el.focus();el.click&&el.click()}return el?'ok':'NONE'})()";
  const readExpr="(function(){var el=document.querySelector(\""+q(C.composer)+"\");return el?((el.value||el.innerText||'')+''):''})()";
  const dismissExpr="(function(){var out=[];var pats="+JSON.stringify((C.dismiss||'').split('|'))+";var els=[].slice.call(document.querySelectorAll('a,button'));els.forEach(function(e){var tx=(e.innerText||'').toLowerCase();pats.forEach(function(p){if(p&&tx.indexOf(p)>=0&&out.length<2){e.click();out.push(p)}})});var c=document.querySelector(\"[data-testid='modal-close-button'],button[aria-label='Close']\");if(c){c.click();out.push('x')}return out.join(',')||'none'})()";
  const copyExpr="(function(){var b=[].slice.call(document.querySelectorAll(\""+q(C.copy)+"\"));var el=b[b.length-1];if(!el)return 'NO_BTN';el.click();return 'copied '+b.length})()";
  await cmd('Runtime.enable');await cmd('Page.enable');if(C.wake==='network'){await cmd('Network.enable');if(Array.isArray(C.blockUrls)&&C.blockUrls.length){try{await cmd('Network.setBlockedURLs',{urls:C.blockUrls});}catch(e){}}}
  // force the tab to render and own the clipboard even when the window is backgrounded (owner 2026-12-02: the page needs focus to render + copy). CDP-native, steals no desktop focus.
  try{await cmd('Emulation.setFocusEmulationEnabled',{enabled:true});}catch(e){}
  await cmd('Page.navigate',{url:C.base});
  try{await cmd('Emulation.setFocusEmulationEnabled',{enabled:true});}catch(e){}
  { let ready=false; for(let i=0;i<30;i++){ await sleep(1000); if((await evalJS(focusExpr,true))==='ok'){ready=true;break;} } say(engine+(ready?' composer ready':' composer NOT ready after 30s')); }
  await evalJS(dismissExpr,true);
  const fillComposer=async(txt)=>{ setClip(txt); await evalJS(focusExpr,true); await sleep(300); await key('a',65,2); await sleep(150); if(C.entry==='paste'){await key('v',86,2);}else{await cmd('Input.insertText',{text:txt});} await sleep(1000); return (await evalJS(readExpr)||''); };
  let blocked=null;
  for(const n of [1,2]){
    const clip=aoo(['clip',URL,engine,String(n),'--cwd',cwd]); if(clip.code!==0){say(engine+' msg'+n+' clip: '+clip.out.split('\n')[0]);blocked='clip';break;}
    const text=getClip();
    const comp=await fillComposer(text);
    if(comp.trim().length>50)setClip(comp); else setClip(text);
    const box=aoo(['box',URL,engine,String(n),'--from-clipboard','--cwd',cwd]); if(box.code!==0){say(engine+' msg'+n+' box: '+box.out.split('\n')[0]);blocked='box';break;}
    let how='';
    if(C.wake==='network'){
      let ans='';
      for(let attempt=1; attempt<=2 && (!ans||ans.trim().length<=200); attempt++){
        if(attempt>1){ const c2=await fillComposer(text); if(c2.trim().length<=50){say(engine+' msg'+n+' composer empty on retry '+attempt);continue;} }
        answerReqId=null; streamChunks.length=0; streamBuf=''; lastChunkAt=0; armed=true; await key('Enter',13);
        let w=0; while(!answerReqId&&w<30000){await sleep(500);w+=500;}
        if(!answerReqId){armed=false;say(engine+' msg'+n+' no stream (attempt '+attempt+')');await sleep(1500);continue;}
        const sc=await Promise.race([cmd('Network.streamResourceContent',{requestId:answerReqId}),new Promise(r=>setTimeout(()=>r('__TO__'),15000))]); if(sc&&sc!=='__TO__'&&sc.result&&sc.result.bufferedData)streamBuf=sc.result.bufferedData; if(!lastChunkAt)lastChunkAt=Date.now();
        let waited=0; while(waited<200000){await sleep(2000);waited+=2000; if(lastChunkAt&&(Date.now()-lastChunkAt)>6000&&streamChunks.length)break;}
        armed=false;
        const dec=s=>{try{return Buffer.from(s,'base64').toString('utf8')}catch(e){return ''}};
        ans=extractNdjson(dec(streamBuf)+streamChunks.map(dec).join(''));
        if(!ans||ans.trim().length<=200)say(engine+' msg'+n+' empty capture (chunks '+streamChunks.length+', attempt '+attempt+')');
      }
      if(!ans||ans.trim().length<=200){blocked='empty capture';break;}
      setClip(ans);
      const save=aoo(['save',URL,engine,String(n),'--from-clipboard','--browser','work browser port '+port,'--mode','ai-ask','--cwd',cwd]);
      say(engine+' msg'+n+': netcap='+ans.trim().length+'ch | '+save.out.split('\n')[0]);
      if(save.code!==0){blocked='save';break;}
      asked[engine]={asked:true,['msg'+n]:true,...asked[engine]};
      continue;
    }
    else{if(C.send==='click'){await evalJS("(function(){var b=document.querySelector(\""+q(C.sendSel)+"\");if(b)b.click();return b?'s':'NO'})()",true);}else{await key('Enter',13);}
      // event-driven wait: a MutationObserver IN the page resolves when the Copy button appears and no Stop button remains. No outside polling, no innerText reflow.
      const waitExpr="(function(){return new Promise(function(resolve){function ready(){var copy=document.querySelectorAll(\""+q(C.doneCopy)+"\").length;var stop=[].slice.call(document.querySelectorAll('button')).some(function(b){return /stop/i.test(b.getAttribute('aria-label')||'')});return copy>="+n+"&&!stop}var st=null,hard=setTimeout(function(){cleanup();resolve('timeout')},180000);function cleanup(){if(st)clearTimeout(st);clearTimeout(hard);try{mo.disconnect()}catch(e){}}function sched(){if(st)clearTimeout(st);st=setTimeout(function(){if(ready()){cleanup();resolve('observed')}},700)}if(ready()){cleanup();resolve('immediate');return}var mo=new MutationObserver(sched);mo.observe(document.documentElement,{childList:true,subtree:true});sched()})})()";
      const guard=new Promise(r=>setTimeout(()=>r('TIMEOUT'),200000));
      how=await Promise.race([evalJS(waitExpr,false,195000),guard]);}
    if(how==='TIMEOUT'||how==='timeout'){say(engine+' msg'+n+' no reply ('+how+')');blocked='no reply';break;}
  try{await cmd('Emulation.setFocusEmulationEnabled',{enabled:true});}catch(e){}
    await sleep(1000);await evalJS(dismissExpr,true);await sleep(400);
    // Capture the reply WITHOUT the OS clipboard: override navigator.clipboard.write/writeText so the Copy button's own handler hands us the clean markdown, then set the OS clipboard from Node (focus-independent). The async clipboard API needs real window focus; this does not. (owner 2026-12-02)
    const capInstall="(function(){try{window.__clipCap=null;window.__clipCapErr=null;var c=navigator.clipboard;c.writeText=function(t){window.__clipCap=String(t);return Promise.resolve()};c.write=function(items){return (async function(){try{for(var k=0;k<items.length;k++){var it=items[k];var types=it.types||[];for(var j=0;j<types.length;j++){var ty=types[j];if(ty.indexOf('text/plain')>=0){var bl=await it.getType(ty);window.__clipCap=await bl.text()}}}}catch(e){window.__clipCapErr=(e&&e.message)||'err'}return Promise.resolve()})()};return 'ok'}catch(e){return 'ERR:'+e.message}})()";
    let cp='NO_BTN',cap='',clipLen=0;
    for(let attempt=0;attempt<3;attempt++){
      await evalJS(capInstall,false);
      cp=await evalJS(copyExpr,true);
      if(cp==='NO_BTN'){ await sleep(1500); continue; }
      await sleep(900);
      cap=(await evalJS("(window.__clipCap||'')+''"))||'';
      clipLen=cap.trim().length;
      if(clipLen>200) break;
      await sleep(1300);
    }
    if(cp==='NO_BTN'){say(engine+' msg'+n+' no copy button');blocked='no copy';break;}
    if(clipLen<=200){say(engine+' msg'+n+' copy empty ('+clipLen+' chars)');blocked='empty copy';break;}
    setClip(cap);
    const save=aoo(['save',URL,engine,String(n),'--from-clipboard','--browser','work browser port '+port,'--mode','ai-ask','--cwd',cwd]);
    say(engine+' msg'+n+': wake='+how+' copy='+cp+' | '+save.out.split('\n')[0]);
    if(save.code!==0){blocked='save';break;}
    asked[engine]={asked:true,['msg'+n]:true,...asked[engine]};
  }
  if(blocked){ aoo(['blocked',URL,engine,'--reason',blocked,'--cwd',cwd]); asked[engine]={...asked[engine],blocked}; }
  ws.close();
}
for(const e of engList){ try{ await run(e);}catch(err){ say(e+' ERROR '+err.message); asked[e]={asked:false,error:err.message}; } }
// evidence
try{ const ctxOut=aoo(['count',URL,'--cwd',cwd]); say('--- COUNT ---'); say(ctxOut.out); }catch(e){}
// write asked.json into the captures dir (resolve via ai-oneshot's own path by reading count output is indirect; write beside _clip)
const askedPath=(opt.get('asked-out'))||path.join(cwd,'asked.json');
fs.writeFileSync(askedPath, JSON.stringify({askedAt:new Date().toISOString(),url:URL,port,engines:asked,log},null,1));
console.log('ASKED_JSON '+askedPath);
process.exit(0);