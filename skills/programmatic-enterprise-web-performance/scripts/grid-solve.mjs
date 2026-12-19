// grid-solve.mjs — LIVE runner: wires a CDP session (DOM read + screenshot + human-paced click) and the headless
// `claude -p` vision classifier into the pure solveGrid loop, and runs it on an already-open reCAPTCHA grid.
// Reads nothing but the devtools port; never launches or navigates a browser (the warmer owns the window).
//   node grid-solve.mjs <port> [outPng]
import fs from "node:fs";
import { wallIo } from "./lib-wall-io.mjs";
import { humanClick } from "./lib-human-pointer.mjs";
import { solveGrid } from "./lib-grid-solver.mjs";
import { makeVisionClassify } from "./lib-grid-classify.mjs";

const [port, outPng] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TILE_DUMP = `(function(){
  var tiles=[].slice.call(document.querySelectorAll('td.rc-imageselect-tile'));
  var rects=tiles.map(function(t){var r=t.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height, selected:t.className.indexOf('selected')>=0};});
  var desc=document.querySelector('.rc-imageselect-desc, .rc-imageselect-desc-no-canonical');
  var verify=document.querySelector('#recaptcha-verify-button');
  var vr=verify?verify.getBoundingClientRect():null;
  var body=document.body?document.body.innerText:'';
  return {prompt:desc?desc.innerText.replace(/\\n/g,' '):null, nTiles:tiles.length,
    button:verify?verify.innerText.trim().toUpperCase():null, buttonRect:vr?{x:vr.x,y:vr.y,w:vr.width,h:vr.height}:null,
    expired:/expired|try again later|having trouble/i.test(body), tiles:rects};
})()`;

async function connect(port) {
  const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(10000) });
  const url = (await r.json()).webSocketDebuggerUrl;
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("ws fail")); });
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const i = ++id; pend.set(i, (d) => d.error ? no(new Error(method + ": " + d.error.message)) : ok(d.result));
    const msg = { id: i, method, params }; if (sessionId) msg.sessionId = sessionId; ws.send(JSON.stringify(msg));
    setTimeout(() => { if (pend.has(i)) { pend.delete(i); no(new Error(method + " timeout")); } }, 20000);
  });
  return { send, close: () => ws.close() };
}

(async () => {
  const c = await connect(port);
  const { targetInfos } = await c.send("Target.getTargets", {});
  const pg = targetInfos.find((t) => t.type === "page" && /google\.com/.test(t.url));
  if (!pg) throw new Error("no google page");
  const { sessionId: sid } = await c.send("Target.attachToTarget", { targetId: pg.targetId, flatten: true });
  await c.send("Page.enable", {}, sid); await c.send("DOM.enable", {}, sid); await c.send("Runtime.enable", {}, sid);

  const topEval = async (e) => (await c.send("Runtime.evaluate", { expression: e, returnByValue: true }, sid)).result.value;
  const io0 = { send: (m, p) => c.send(m, p, sid), evalJS: topEval, readText: async () => (await topEval("document.documentElement.innerText")) || "" };
  const w = wallIo(io0);
  const pointer = {
    moveXY: async (x, y) => { await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sid); },
    pressXY: async (x, y) => { await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, sid); },
    releaseXY: async (x, y) => { await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, sid); },
  };

  async function bframe() {
    const tree = await c.send("Page.getFrameTree", {}, sid);
    const frames = []; const walk = (n) => { frames.push({ id: n.frame.id, url: n.frame.url || "" }); for (const ch of n.childFrames || []) walk(ch); };
    walk(tree.frameTree);
    return frames.find((f) => /enterprise\/bframe|api2\/bframe/.test(f.url));
  }

  const io = {
    readGrid: async () => {
      const open = await w.imagePresent();
      const walled = await w.look();
      const bf = await bframe();
      if (!bf) return { open: false, walled, tiles: [], buttonCenter: { x: 0, y: 0 } };
      const box = await topEval(`(function(){var f=document.querySelector('iframe[src*="bframe"]');if(!f)return null;var r=f.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
      const { executionContextId } = await c.send("Page.createIsolatedWorld", { frameId: bf.id, worldName: "solve" }, sid);
      const d = (await c.send("Runtime.evaluate", { expression: TILE_DUMP, returnByValue: true, contextId: executionContextId }, sid)).result.value;
      const off = box || { x: 0, y: 0 };
      const tiles = (d.tiles || []).map((t) => ({ x: Math.round(off.x + t.x + t.w / 2), y: Math.round(off.y + t.y + t.h / 2), selected: t.selected }));
      const bc = d.buttonRect ? { x: Math.round(off.x + d.buttonRect.x + d.buttonRect.w / 2), y: Math.round(off.y + d.buttonRect.y + d.buttonRect.h / 2) } : { x: 0, y: 0 };
      return { open: !!(open && d.nTiles), walled, expired: !!d.expired, prompt: d.prompt, grid: d.nTiles === 16 ? "4x4" : "3x3", nTiles: d.nTiles, button: d.button || "VERIFY", tiles, buttonCenter: bc };
    },
    capture: async () => Buffer.from((await c.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }, sid)).data, "base64"),
    click: async (x, y) => { await humanClick(pointer, { to: { x, y } }); },
    sleep,
  };

  const classify = makeVisionClassify({ model: "claude-haiku-5-5", tmpDir: process.env.TMPDIR || "C:/Users/DELL/AppData/Local/Temp", log: (m) => console.log("[classify]", m) });

  const t0 = Date.now();
  const result = await solveGrid({ io, classify, budget: { maxRounds: 8, maxMs: 110000 } });
  result.seconds = ((Date.now() - t0) / 1000).toFixed(1);
  if (outPng) { try { fs.writeFileSync(outPng, await io.capture()); } catch {} }
  console.log("RESULT " + JSON.stringify(result));
  c.close();
})().catch((e) => { console.error("SOLVE ERR:", e.message); process.exit(1); });
