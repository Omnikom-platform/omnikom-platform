// warm-panel.mjs -- "Omnikom profiles": the owner's window on the browser profiles (status, open, mark warm, test read, close).
// Usage: node warm-panel.mjs [--port <n>] [--root <folder>]   (warm-panel.cmd starts it and shows it in a Chrome --app window)
// Serves 127.0.0.1 only. Real outsides for lib-warm-panel.mjs: TCP probe, curl trace through the tunnel, detached chrome.exe, taskkill of the panel's own pid, CDP over WebSocket.
import path from "node:path";
import net from "node:net";
import { spawn, execFile } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { fileURLToPath } from "node:url";
import { makeWarmPanel, startServer, seedLocalState, PANEL_TITLE } from "./lib-warm-panel.mjs";

const PANEL_PROFILE = "omnikom-chrome-panel";   // the panel window's own profile (warm-panel.cmd), never an audit profile
import { typeQuery } from "./lib-reach-engine.mjs";

const probe = (port) => new Promise((ok) => { const s = net.connect({ host: "127.0.0.1", port }); const done = (v) => { s.destroy(); ok(v); }; s.setTimeout(2000, () => done(false)); s.once("connect", () => done(true)); s.once("error", () => done(false)); });
const trace = (port) => new Promise((ok) => execFile("curl.exe", ["-s", "-m", "8", "--socks5-hostname", "127.0.0.1:" + port, "https://www.cloudflare.com/cdn-cgi/trace"], { encoding: "utf8", timeout: 10000, windowsHide: true }, (err, out) => {
  const loc = ((out || "").match(/^loc=(.*)$/m) || [])[1], ip = ((out || "").match(/^ip=(.*)$/m) || [])[1];
  ok(err || !loc ? null : { ip: ip || null, loc: loc.trim() }); }));
const spawnChrome = (exe, args) => { const c = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false }); c.unref(); return { pid: c.pid }; };
const kill = (pid) => { spawn("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore", windowsHide: true, timeout: 15000 }); };
// PANEL-ALERT: bring the panel's own window to the front (powershell -File, 15 s timeout); the pid is the one spawn returned
const raise = (title) => { try { const c = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", fileURLToPath(new URL("./raise-window.ps1", import.meta.url)), "-Title", title || PANEL_TITLE], { stdio: "ignore", windowsHide: true, timeout: 15000 }); c.on("error", () => {}); } catch {} };
async function openConn(port) {
  const tab = await (await fetch("http://127.0.0.1:" + port + "/json/new?chrome://newtab/", { method: "PUT", signal: AbortSignal.timeout(8000) })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; setTimeout(() => bad(new Error("ws timeout")), 8000); });
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.bad(new Error(d.error.message)) : w.ok(d.result); } };
  const conn = { send: (method, params = {}) => new Promise((ok, bad) => { const i = ++id; wait.set(i, { ok, bad }); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (wait.has(i)) { wait.delete(i); bad(new Error(method + " timeout")); } }, 20000); }), close: () => ws.close() };
  await conn.send("Page.enable"); await conn.send("Runtime.enable"); await conn.send("Page.bringToFront");
  await new Promise((r) => setTimeout(r, 2500));
  return conn;
}

async function run(argv) {
  if (argv.includes("--help")) { console.log("usage: node warm-panel.mjs [--port <n>] [--root <folder>] [--seed-panel]\n  --seed-panel  write Local State into the panel window's own profile " + PANEL_PROFILE + " (before its first launch), then exit"); return 0; }
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const root = opt("--root", process.env.LOCALAPPDATA);
  if (!root) { console.error("no --root and no LOCALAPPDATA"); return 2; }
  if (argv.includes("--seed-panel")) { seedLocalState(path.join(root, PANEL_PROFILE)); console.log("Local State ready for " + PANEL_PROFILE); return 0; }
  const panel = makeWarmPanel({ root, probe, trace, spawnChrome, kill, openConn, typeQuery, raise });
  try {
    const srv = await startServer(panel, { port: Number(opt("--port", 47600)) });
    console.log("Omnikom profiles on http://127.0.0.1:" + srv.port);
  } catch (e) {
    if (e.code === "EADDRINUSE") { console.log("the panel is already running"); return 0; }
    throw e;
  }
  return null;   // keep serving
}
if (isMain(import.meta.url)) { const code = await run(process.argv.slice(2)); if (code !== null) process.exit(code); }
