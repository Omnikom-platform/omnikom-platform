// test-wall-clear.mjs — proof of lib-wall-clear's clearWall orchestration. No browser, no network. Exit 0 = all pass.
// Usage: node test-wall-clear.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : path.dirname(fileURLToPath(import.meta.url)));
// scripted io: wallSeq[i] is the current walled state; reload/click can advance i (clear the wall). box may be null (no checkbox yet) or a rect.
async function scenarios(dir) {
  const results = [], check = checker(results);
  const { clearWall } = await import(pathToFileURL(path.join(dir, 'lib-wall-clear.mjs')).href + '?' + Math.random());
  const eq = (a, b, m) => check(m, JSON.stringify(a) === JSON.stringify(b), 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b));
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
  // 10: a 429 that carries the bot check (the check text shows) clicks the box first, before any reload
  { const seq = [true]; const o = io({ wallSeq: seq, statusSeq: [429, 200], box: { x: 1, y: 2, w: 3, h: 4 }, onReload: (adv) => adv(), onClick: (adv) => { seq.push(false); adv(); } });
    const r = await clearWall(o); eq([r.cleared, r.clicks, r.reloads, r.restarts], [true, 1, 0, 0], '10: a 429 check page clicks the box first, no reload');
    eq(o.ev.some((e) => Array.isArray(e) && e[0] === 'click'), true, '10: the box was clicked on a 429'); }
  // 11: the solve path on a 429 check page is the one of a 200 page: look, box found, click, sleep, no reload in between; restart is never called, cleared or not
  { const seq = [true]; const tr = []; const o = io({ wallSeq: seq, statusSeq: [429, 200], onClick: (adv) => { seq.push(false); adv(); }, onRestart: (adv) => adv() });
    const w = { look: o.look, boxOf: o.boxOf, clickXY: o.clickXY, sleep: o.sleep, reload: o.reload };
    const log = { ...o, look: async () => { tr.push('look'); return w.look(); }, boxOf: async () => { tr.push('box'); return w.boxOf(); }, clickXY: async (x, y) => { tr.push('click'); return w.clickXY(x, y); }, sleep: async () => { tr.push('sleep'); }, reload: async () => { tr.push('reload'); return w.reload(); } };
    const r = await clearWall(log); eq(tr.slice(0, 4), ['look', 'box', 'click', 'sleep'], '11: 429 check page: look, box found, click, sleep, in that order');
    eq(tr.includes('reload'), false, '11: no reload between the look and the click, none at all when the click clears');
    eq([r.cleared, r.restarts, o.ev.includes('restart')], [true, 0, false], '11: a 429 check page that clears never reaches the restart'); }
  { const o = io({ wallSeq: [true], statusSeq: [429], onReload: () => {}, onRestart: () => {} });
    const r = await clearWall(o); eq(o.ev.findIndex((e) => Array.isArray(e) && e[0] === 'click'), 0, '11: a 429 check page that never clears: the first event is the click');
    eq([r.restarts, o.ev.includes('restart')], [0, false], '11: restart is never called on a bot check that does not clear'); }
  // 12: a 429 check page that survives every click and reload ends robot-check with no restart (the caller still closes that Edge)
  { const o = io({ wallSeq: [true], statusSeq: [429], onReload: () => {}, onRestart: () => {} });
    const r = await clearWall(o); eq([r.cleared, r.wall, r.restarts, r.clicks, r.reloads], [false, 'robot-check', 0, 2, 3], '12: a 429 check that never clears -> robot-check, restarts 0'); }
  // 13: a bot check on a 200 page (no throttle status) that never clears also never reaches the restart
  { const o = io({ wallSeq: [true], onReload: () => {}, onRestart: () => {} });
    const r = await clearWall(o); eq([r.cleared, r.wall, r.restarts, o.ev.includes('restart')], [false, 'robot-check', 0, false], '13: a 200 check page that never clears ends robot-check, restart never called'); }
  
  return results;
}
const MUTANTS = [
  { name: 'a 429 check page skips the box', patches: [{ file: 'lib-wall-clear.mjs', from: 'const b = (thr && !lk) ? null : await boxOf();', to: 'const b = thr ? null : await boxOf();' }], expect: [/^10:/, /^11:/] },
  { name: 'a restart is allowed on a bot check', patches: [{ file: 'lib-wall-clear.mjs', from: 'if (restart && !sawCheck && restarts < maxRestarts)', to: 'if (restart && restarts < maxRestarts)' }], expect: [/^11:/, /^12:/] },
  { name: 'a bot check on a 200 page may restart', patches: [{ file: 'lib-wall-clear.mjs', from: 'const lk = await look(); if (lk) sawCheck = true;', to: 'const lk = await look(); if (lk && thr) sawCheck = true;' }], expect: [/^13:/] },
];
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-wall-clear.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "WALL-CLEAR", scenarios, MUTANTS, scriptsDir, argv: A.filter((a) => a !== "--mutants") }));
}
