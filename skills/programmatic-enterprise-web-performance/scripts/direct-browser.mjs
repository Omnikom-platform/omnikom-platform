// The direct browser (ai-ask, OMNIKOM 2026-12-02): the SAME audit profile the owner signed in to (ChatGPT, Gemini, ...) opened as a normal Edge window with a
// debugging port on 127.0.0.1, its traffic leaving by this laptop's OWN connection (residential IP) — NO proxy, NO tunnel. The ai-ask check does not need a US exit:
// an AI engine's answer about a business is not IP-localized the way Google's local pack is, and the prompts are written to be location-correct (owner 2026-12-02).
// Running ChatGPT here also clears its Cloudflare Turnstile wall, which only fires for our US datacenter exit IP (proven 2026-12-02: ChatGPT and Gemini both load clean direct).
//   node direct-browser.mjs <open|status|close> [--json]
//   open    already open (the port in the state file answers): say so, touch nothing. Else close the audit profile's own Edge (politely, force only after 20 s),
//           start Edge on the profile with a port and NO proxy, record it. (Only one Edge can hold the audit profile at a time, so this and work-browser take turns.)
//   status  one line: the port and that traffic exits by the laptop's own connection
//   close   Browser.close over the port (it saves the sign-ins), wait for the process to be gone
// Other scripts: import { directPort } and ask for the port; null means it is not open.
// Never change the profile, the user agent, the timing or the way a tab is opened in order to get past a check: that is evasion and is not ours to do. A check is recorded and its source is not gathered.
// Never start this through heavy.mjs: that tool's kill-on-close job ends the browser when the command ends.
// Exit codes: 0 ok, 2 usage, 3 BLOCKED (the last line is "BLOCKED: <what> | unblocks: <what would>").
// Hard limits: only a pid whose command line passes isAuditMain() is ever closed (the owner's own Edge is never touched); the profile is read only for "Local State" and "DevToolsActivePort";
// no sign-in or cookie handling; no location override and no permission grant, ever; no headless. Every outside thing comes in through one io object, so test-direct-browser.mjs starts nothing.
import nodeFs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { spawnBrowser as libSpawnBrowser } from "./lib-browser-profile.mjs";
import { auditDir, isAuditMain } from "./work-browser.mjs";

// The standing browser starts through `proc keep` (lib-keep.mjs), outside the session's job object: a detached node spawn would die with the session.
const KEEP_EDGE = { name: "pewp-direct-edge", why: "PEWP direct browser: audit profile Edge, no proxy, debugging port on 127.0.0.1" };
const POLITE_WAIT_MS = 20_000, PORT_WAIT_MS = 180_000;
// NO proxy arg: traffic leaves by the laptop's own connection. (work-browser adds --proxy-server here; this one must not.)
const BROWSER_ARGS = ["--remote-debugging-port=0", "--disable-features=msImplicitSignin", "--disable-sync", "--no-first-run",
  "--no-default-browser-check", "--new-window", "--window-size=1300,900", "about:blank"];

const stateFile = (env = process.env) => path.join(env.DIRECT_BROWSER_HOME || path.join(os.homedir(), ".claude", "state", "omnikom-direct-browser"), "state.json");
const readState = (io) => { try { return JSON.parse(io.fs.readFileSync(stateFile(io.env), "utf8")); } catch { return null; } };
const writeState = (io, s) => { const f = stateFile(io.env); io.fs.mkdirSync(path.dirname(f), { recursive: true }); io.fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n"); };
const blocked = (io, what, unblocks) => { io.log(`BLOCKED: ${what} | unblocks: ${unblocks}`); return 3; };

/** The port when the state file's port answers /json/version, else null. */
export async function directPort(io = realIo()) {
  const s = readState(io);
  if (!s || !Number.isInteger(s.port)) return null;
  try { await io.fetchJson(`http://127.0.0.1:${s.port}/json/version`); return s.port; } catch { return null; }
}

async function waitFor(io, ms, test) {
  const end = io.now() + ms;
  for (;;) { if (await test()) return true; if (io.now() >= end) return false; await io.sleep(500); }
}

export async function openBrowser(io) {
  const dir = auditDir(io.env);
  const known = await directPort(io);
  if (known) { io.log(`direct browser: already open on port ${known}`); return 0; }

  // the audit profile's own Edge windows (whether the US work browser or a stale direct one), closed the polite way first
  const procs = await io.listEdge();
  const mains = procs.filter((p) => isAuditMain(p.commandLine, dir));
  for (const { pid } of mains) {
    await io.kill(pid, false);
    const gone = await waitFor(io, POLITE_WAIT_MS, async () => !(await io.listEdge()).some((p) => p.pid === pid));
    if (!gone) { await io.kill(pid, true); io.log(`closed by force: pid ${pid}`); }
  }

  const exe = io.edgeExe();
  if (!exe) return blocked(io, "Microsoft Edge not found", "install Edge or set EDGE_PATH");
  const before = await io.failedLogons();
  const startedMs = io.now();
  let child;
  try { child = io.spawnBrowser({ exe, dir, args: [...BROWSER_ARGS], keep: KEEP_EDGE }, { keepState: true }); }
  catch (e) { return blocked(io, `the audit profile was not started: ${e.message}`, e.unblocks || "a readable Local State in the audit profile folder (it was not touched)"); }
  if (child?.already) { const p = await directPort(io); if (p) { io.log(`direct browser: already open on port ${p}`); return 0; } return blocked(io, "proc keep pewp-direct-edge is live but its DevTools port does not answer", "proc stop pewp-direct-edge, then run open again"); }

  let port = null;
  while (!port && io.now() - startedMs < PORT_WAIT_MS) {
    const ap = await io.activePort(dir);
    if (ap && ap.port && ap.mtimeMs >= startedMs) { try { await io.fetchJson(`http://127.0.0.1:${ap.port}/json/version`); port = ap.port; } catch { /* not answering yet */ } }
    if (!port) await io.sleep(250);
  }
  if (!port) {
    const alive = child?.pid != null && (await io.listEdge()).some((p) => p.pid === child.pid);
    return blocked(io, `Edge did not open its DevTools port in 180 s; the Edge it started ${alive ? "is still running" : "has exited"}: pid ${child?.pid ?? "unknown"}`, "no other Edge window holding the audit profile; run open again");
  }
  const bound = await checkBound(io, port);
  if (bound !== 0) { await io.browserClose(port).catch(() => {}); return 3; }
  writeState(io, { pid: child?.pid ?? null, port, startedAt: new Date(startedMs).toISOString(), dir });
  io.log(`direct browser: open on port ${port} (laptop's own connection, no proxy)`);
  io.log(`failed logons: before ${before}, after ${await io.failedLogons()}`);
  return 0;
}

const LOCAL = new Set(["127.0.0.1", "::1"]);
async function checkBound(io, port) {
  const addrs = (await io.listenerAddresses(port)) || [];
  const shown = addrs.length ? addrs.join(", ") : "unknown";
  io.log(`bound to ${shown}`);
  if (addrs.length && addrs.every((a) => LOCAL.has(a))) return 0;
  return blocked(io, `the debugging port is bound to ${shown}, not to this machine only`, "remove whatever sets a debugging address");
}

export async function statusBrowser(io) {
  const port = await directPort(io);
  if (!port) return blocked(io, "the direct browser is not open", "node direct-browser.mjs open");
  io.log(`direct browser: open on port ${port}, exit laptop's own connection (no proxy)`);
  return checkBound(io, port);
}

export async function closeBrowser(io) {
  const state = readState(io);
  const port = await directPort(io);
  if (!port) { io.log("direct browser: not open"); return 0; }
  try { await io.browserClose(port); } catch { /* it may already be closing */ }
  const dir = state?.dir || auditDir(io.env);
  const gone = await waitFor(io, POLITE_WAIT_MS, async () => !(await io.listEdge()).some((p) => isAuditMain(p.commandLine, dir)));
  if (!gone) return blocked(io, "the direct browser did not close in 20 s", "close its window by hand");
  io.log("direct browser: closed");
  return 0;
}

export async function run(argv, io = realIo()) {
  const cmd = argv.find((a) => !a.startsWith("--"));
  const fn = { open: openBrowser, status: statusBrowser, close: closeBrowser }[cmd];
  if (!fn) { io.log("usage: node direct-browser.mjs <open|status|close> [--json]"); return 2; }
  const lines = [], inner = { ...io, log: (l) => { lines.push(l); io.log(l); } };
  const code = await fn(inner);
  if (argv.includes("--json")) io.log(JSON.stringify({ command: cmd, ok: code === 0, exit: code, lines, port: await directPort(io) }));
  return code;
}

// ---------- the real outside world ---------- (no ssh/tunnel/exitTrace: this browser uses no proxy)
const ps = (script) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 30_000, windowsHide: true });
export function realIo(env = process.env, seam = {}) { // seam: { run, exists } for lib-keep.mjs; only test-browser-keeps.mjs passes it
  return {
    env, fs: nodeFs,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (l) => console.log(l),
    edgeExe: () => [env.EDGE_PATH, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find((p) => p && nodeFs.existsSync(p)) || null,
    listEdge: async () => {
      const r = ps("Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress");
      let j = null; try { j = JSON.parse(r.stdout || "null"); } catch { /* none */ }
      return (Array.isArray(j) ? j : j ? [j] : []).map((x) => ({ pid: x.ProcessId, commandLine: x.CommandLine || "" }));
    },
    kill: async (pid, force) => { spawnSync("taskkill", force ? ["/PID", String(pid), "/T", "/F"] : ["/PID", String(pid)], { stdio: "ignore", timeout: 15_000, windowsHide: true }); },
    fetchJson: async (url) => (await fetch(url, { signal: AbortSignal.timeout(3000) })).json(),
    spawnBrowser: (opts, flags) => libSpawnBrowser(opts, { ...flags, ...seam }),
    activePort: async (dir) => { try { const f = path.join(dir, "DevToolsActivePort"); const st = nodeFs.statSync(f); return { port: Number(nodeFs.readFileSync(f, "utf8").split("\n")[0].trim()) || null, mtimeMs: st.mtimeMs }; } catch { return null; } },
    failedLogons: async () => { const r = ps("([ADSI]\"WinNT://$env:COMPUTERNAME/$env:USERNAME,user\").BadPasswordAttempts"); const n = Number((r.stdout || "").trim()); return Number.isFinite(n) && r.stdout?.trim() !== "" ? n : "unknown"; },
    listenerAddresses: async (port) => { const r = ps(`(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalAddress) -join ','`); return (r.stdout || "").trim().split(",").map((s) => s.trim()).filter(Boolean); },
    browserClose: async (port) => { const { connect } = await import("./vantage.mjs"); const c = await connect(port); try { await c.send("Browser.close", {}, undefined, 5000); } catch { /* closing */ } c.close(); },
  };
}

if (isMain(import.meta.url)) {
  process.exit(await run(process.argv.slice(2)));
}
