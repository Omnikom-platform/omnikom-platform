// test-wall-clear.mjs — proof of lib-wall-clear's clearWall orchestration. No browser, no network. Exit 0 = all pass.
import { clearWall } from './lib-wall-clear.mjs';
let n = 0, fails = 0;
const eq = (a, b, m) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) { fails++; console.log('FAIL ' + m + ': got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); } else console.log('ok   ' + m); };
// scripted io: wallSeq[i] is the current walled state; reload/click can advance i (clear the wall). box may be null (no checkbox yet) or a rect.
function io({ wallSeq, image = false, box = { x: 100, y: 200, w: 300, h: 70 }, boxSeq, statusSeq, onReload, onClick, onRestart }) {
  let i = 0; const ev = [];
  return {
    ev,
    look: async () => wallSeq[Math.min(i, wallSeq.length - 1)],
    imagePresent: async () => image,
    boxOf: async () => boxSeq ? boxSeq[Math.min(i, boxSeq.length - 1)] : box,
    reload: async () => { ev.push('reload'); if (onReload) onReload(() => { i++; }); },
    clickXY: async (x, y) => { ev.push(['click', x, y]); if (onClick) onClick(() => { i++; }); },
    sleep: async () => {},
    ...(statusSeq ? { status: async () => statusSeq[Math.min(i, statusSeq.length - 1)] } : {}),
    ...(onRestart ? { restart: async () => { ev.push('restart'); onRestart(() => { i++; }); } } : {}),
  };
}
// 1: checkbox present, clears on the first click — and does NOT reload first
{ const seq = [true]; const o = io({ wallSeq: seq, onClick: (adv) => { seq.push(false); adv(); } });
  const r = await clearWall(o); eq([r.cleared, r.reloads, r.clicks], [true, 0, 1], '1: clicks a present checkbox, no reload');
  eq(o.ev.filter(e => e === 'reload').length, 0, '1: zero reloads when a checkbox is already there');
  const clicked = o.ev.find(e => Array.isArray(e) && e[0] === 'click'); eq([clicked[1], clicked[2]], [100 + Math.min(30, 300 * 0.12), 200 + 35], '1: click at the checkbox offset'); }
// 2: no checkbox yet -> hard-reload; after the reload a checkbox appears, click clears it
{ const seq = [true, true]; const boxSeq = [null, { x: 10, y: 20, w: 200, h: 60 }];
  const o = io({ wallSeq: seq, boxSeq, onReload: (adv) => { adv(); }, onClick: (adv) => { seq.push(false); adv(); } });
  const r = await clearWall(o); eq([r.cleared, r.reloads, r.clicks], [true, 1, 1], '2: reload until the checkbox appears, then click clears'); }
// 3: an image grid is a true wall — stop at once, never reload or click
{ const o = io({ wallSeq: [true], image: true });
  const r = await clearWall(o); eq([r.cleared, r.wall, r.reloads, r.clicks], [false, 'image-challenge', 0, 0], '3: image grid stops, nothing clicked'); }
// 4: persistent wall WITH a checkbox -> clicks used up, then reloads used up -> robot-check
{ const o = io({ wallSeq: [true] });
  const r = await clearWall(o); eq([r.cleared, r.wall, r.reloads, r.clicks], [false, 'robot-check', 3, 2], '4: checkbox present but wall never clears -> robot-check'); }
// 5: a checkbox-less wall (ChatGPT managed challenge on a datacenter IP) -> no-checkbox after the reloads
{ const o = io({ wallSeq: [true], box: null });
  const r = await clearWall(o); eq([r.cleared, r.wall, r.reloads, r.clicks], [false, 'no-checkbox', 3, 0], '5: no checkbox ever -> no-checkbox (the IP-reputation wall)'); }
// 6: a clean page clears immediately, no reload, no click
{ const o = io({ wallSeq: [false] });
  const r = await clearWall(o); eq([r.cleared, r.reloads, r.clicks, o.ev.length], [true, 0, 0, 0], '6: clean page, nothing done'); }
// 7: an HTTP 429 with no checkbox clears on a hard refresh (status-driven; the page text shows no challenge)
{ const o = io({ wallSeq: [false, false], statusSeq: [429, 200], onReload: (adv) => adv() });
  const r = await clearWall(o); eq([r.cleared, r.reloads, r.restarts, r.clicks], [true, 1, 0, 0], '7: a 429 clears on a hard refresh, no restart needed'); }
// 8: a 429 the refresh cannot clear is cleared by a tab restart
{ const o = io({ wallSeq: [false, false], statusSeq: [429, 200], onReload: () => {}, onRestart: (adv) => adv() });
  const r = await clearWall(o); eq([r.cleared, r.reloads, r.restarts, r.clicks], [true, 3, 1, 0], '8: refresh exhausts, then a tab restart clears the 429');
  eq(o.ev.filter((e) => e === 'restart').length, 1, '8: exactly one restart'); }
// 9: a 429 that survives refresh AND restart is recorded as a throttle wall (never a stop)
{ const o = io({ wallSeq: [false], statusSeq: [429], onReload: () => {}, onRestart: () => {} });
  const r = await clearWall(o); eq([r.cleared, r.wall, r.restarts], [false, 'throttled', 1], '9: 429 survives everything -> wall throttled, no stop'); }
// 10: a 429 goes straight to the refresh and never clicks a checkbox even if one is present
{ const o = io({ wallSeq: [false, false], statusSeq: [429, 200], box: { x: 1, y: 2, w: 3, h: 4 }, onReload: (adv) => adv() });
  const r = await clearWall(o); eq([r.cleared, r.clicks, r.reloads], [true, 0, 1], '10: a 429 refreshes, never clicks the box');
  eq(o.ev.some((e) => Array.isArray(e) && e[0] === 'click'), false, '10: no click on a throttle'); }
console.log('\nWALL-CLEAR TEST ' + (fails ? 'FAIL' : 'PASS') + ': ' + (n - fails) + ' of ' + n);
process.exit(fails ? 1 : 0);
