import { launch } from './engine.mjs';
import { humanClick } from './aim.mjs';

const report = {};
async function check(name, fn){ try { report[name] = await fn(); } catch(e){ report[name] = { ERROR: String(e.message).slice(0,160) }; } }

// 1-3: patchright no-leak + identity coupled to egress=us
await check('engine_us', async () => {
  const { ctx } = await launch({ profileId: 'selftest-us', egress: 'us', headless: true });
  const page = await ctx.newPage();
  await page.setContent('<button id=b style="position:absolute;left:300px;top:260px;width:120px;height:44px">go</button><script>window.__c=0;document.getElementById("b").onclick=()=>window.__c++;</script>');
  const r = await page.evaluate(() => ({
    webdriver: navigator.webdriver,
    language: navigator.language,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ua: navigator.userAgent.slice(0,60),
  }));
  // aim never-miss: click the button via box-model aim, confirm handler fired
  await humanClick(page, '#b');
  r.clicked = await page.evaluate(() => window.__c);
  await ctx.close();
  return r;
});

// 4: WebRTC leak watched-fail — flag OFF should leak a public (srflx) candidate; flag ON should suppress it
async function iceCandidates(webrtcLeak){
  const { ctx } = await launch({ profileId: 'selftest-rtc'+(webrtcLeak?'-leak':''), egress: 'direct', headless: true, webrtcLeak });
  const page = await ctx.newPage();
  await page.setContent('<p>rtc</p>');
  const cands = await page.evaluate(async () => {
    return await new Promise((resolve) => {
      const out = [];
      const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      pc.createDataChannel('x');
      pc.onicecandidate = (e) => { if(!e.candidate){ resolve(out); return; } out.push(e.candidate.candidate); };
      pc.createOffer().then(o => pc.setLocalDescription(o));
      setTimeout(() => resolve(out), 6000);
    });
  });
  await ctx.close();
  const pub = cands.filter(c => /srflx|relay/.test(c));
  return { total: cands.length, publicCandidates: pub.length, sample: pub.slice(0,1).concat(cands.slice(0,1)) };
}
await check('webrtc_leak_ON', async () => await iceCandidates(true));   // expect publicCandidates > 0
await check('webrtc_leak_OFF', async () => await iceCandidates(false)); // expect publicCandidates === 0

console.log(JSON.stringify(report, null, 1));
