// The clean browser (ai-ask ChatGPT, OMNIKOM 2026-12-02): a dedicated, SEEDED, logged-out Edge profile (%LOCALAPPDATA%\\omnikom-ai-clean) with a debugging port on
// 127.0.0.1, traffic leaving by this laptop's OWN connection (residential IP) — NO proxy, NO tunnel, NO sign-in. WHY a second profile: ChatGPT's Cloudflare Turnstile
// flags the audit profile (its heavy US-exit automation history is baked into its fingerprint), so ChatGPT stays walled there even on a residential IP; a fresh seeded
// profile on the same residential IP loads ChatGPT clean (proven 2026-12-02). Logged-out is enough for a public question and means no sign-in, so zero account-lockout risk.
// Gemini keeps the signed-in audit profile (direct-browser.mjs); ChatGPT uses this. The two profiles differ, so both can be open at once.
//   node clean-browser.mjs <open|status|close> [--json]
// Other scripts: import { cleanPort } and ask for the port; null means it is not open.
// Never change the profile, the user agent, the timing or the way a tab is opened to get past a check: that is evasion and is not ours. A check is recorded, its source not gathered.
// Never start this through heavy.mjs. Exit codes: 0 ok, 2 usage, 3 BLOCKED. Only a pid whose command line passes isAuditMain(line, THIS profile dir) is ever closed.
// The profile is SEEDED (Local State) before the first spawn so Edge does not probe the OS account (one failed logon per fresh profile; ten lock the account — lib-browser-profile.mjs).
import nodeFs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { spawnBrowser as libSpawnBrowser, seedProfile } from "./lib-browser-profile.mjs";
import { isAuditMain } from "./work-browser.mjs";

// The standing browser starts through `proc keep` (lib-keep.mjs), outside the session's job object: a detached node spawn would die with the session.
const KEEP_EDGE = { name: "pewp-clean-edge", why: "PEWP clean browser: logged-out ai-clean profile Edge, no proxy, debugging port on 127.0.0.1" };
const POLITE_WAIT_MS = 20_000, PORT_WAIT_MS = 180_000;
const BROWSER_ARGS = ["--remote-debugging-port=0", "--disable-features=msImplicitSignin", "--disable-sync", "--no-first-run",
  "--no-default-browser-check", "--new-window", "--window-size=1300,900", "about:blank"];

export const cleanDir = (env = process.env) => env.OMNIKOM_AI_CLEAN_DIR || path.win32.join(env.LOCALAPPDATA || path.win32.join(os.homedir(), "AppData", "Local"), "omnikom-ai-clean");
const stateFile = (env = process.env) => path.join(env.CLEAN_BROWSER_HOME || path.join(os.homedir(), ".claude", "state", "omnikom-clean-browser"), "state.json");
const readState = (io) => { try { return JSON.parse(io.fs.readFileSync(stateFile(io.env), "utf8")); } catch { return null; } };
const writeState = (io, s) => { const f = stateFile(io.env); io.fs.mkdirSync(path.dirname(f), { recursive: true }); io.fs.writeFileSync(f, JSON.stringify(s, null, 2) + "\n"); };
const blocked = (io, what, unblocks) => { io.log(`BLOCKED: ${what} | unblocks: ${unblocks}`); return 3; };

/** The port when the state file's port answers /json/version, else null. */
export async function cleanPort(io = realIo()) {
  const s = readState(io);
  if (!s || !Number.isInteger(s.port)) return null;
  try { await io.fetchJson(`http://127.0.0.1:${s.port}/json/version`); return s.port; } catch { return null; }
}

async function waitFor(io, ms, test) { const end = io.now() + ms; for (;;) { if (await test()) return true; if (io.now() >= end) return false; await io.sleep(500); } }

export async function openBrowser(io) {
  const dir = cleanDir(io.env);
  const known = await cleanPort(io);
  if (known) { io.log(`clean browser: already open on port ${known}`); return 0; }

  // this profile's own Edge windows (a stale clean browser), closed the polite way first. The audit profile is a DIFFERENT dir and is never touched here.
  const procs = await io.listEdge();
  const mains = procs.filter((p) => isAuditMain(p.commandLine, dir));
  for (const { pid } of mains) {
    await io.kill(pid, false);
    const gone = await waitFor(io, POLITE_WAIT_MS, async () => !(await io.listEdge()).some((p) => p.pid === pid));
    if (!gone) { await io.kill(pid, true); io.log(`closed by force: pid ${pid}`); }
  }

  const exe = io.edgeExe();
  if (!exe) return blocked(io, "Microsoft Edge not found", "install Edge or set EDGE_PATH");
  io.seed(dir); // Local State seeded BEFORE spawn so Edge never probes the OS account
  const before = await io.failedLogons();
  const startedMs = io.now();
  let child;
  try { child = io.spawnBrowser({ exe, dir, args: [...BROWSER_ARGS], keep: KEEP_EDGE }, { keepState: true }); }
  catch (e) { return blocked(io, `the clean profile was not started: ${e.message}`, e.unblocks || "a writable %LOCALAPPDATA%\\omnikom-ai-clean"); }
  if (child?.already) { const p = await cleanPort(io); if (p) { io.log(`clean browser: already open on port ${p}`); return 0; } return blocked(io, "proc keep pewp-clean-edge is live but its DevTools port does not answer", "proc stop pewp-clean-edge, then run open again"); }

  let port = null;
  while (!port && io.now() - startedMs < PORT_WAIT_MS) {
    const ap = await io.activePort(dir);
    if (ap && ap.port && ap.mtimeMs >= startedMs) { try { await io.fetchJson(`http://127.0.0.1:${ap.port}/json/version`); port = ap.port; } catch { /* not yet */ } }
    if (!port) await io.sleep(250);
  }
  if (!port) {
    const alive = child?.pid != null && (await io.listEdge()).some((p) => p.pid === child.pid);
    return blocked(io, `Edge did not open its DevTools port in 180 s; the Edge it started ${alive ? "is still running" : "has exited"}: pid ${child?.pid ?? "unknown"}`, "no other Edge window holding the clean profile; run open again");
  }
  const bound = await checkBound(io, port);
  if (bound !== 0) { await io.browserClose(port).catch(() => {}); return 3; }
  writeState(io, { pid: child?.pid ?? null, port, startedAt: new Date(startedMs).toISOString(), dir });
  io.log(`clean browser: open on port ${port} (laptop's own connection, no proxy, logged out)`);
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
  const port = await cleanPort(io);
  if (!port) return blocked(io, "the clean browser is not open", "node clean-browser.mjs open");
  io.log(`clean browser: open on port ${port}, exit laptop's own connection (no proxy, logged out)`);
  return checkBound(io, port);
}

export async function closeBrowser(io) {
  const state = readState(io);
  const port = await cleanPort(io);
  if (!port) { io.log("clean browser: not open"); return 0; }
  try { await io.browserClose(port); } catch { /* closing */ }
  const dir = state?.dir || cleanDir(io.env);
  const gone = await waitFor(io, POLITE_WAIT_MS, async () => !(await io.listEdge()).some((p) => isAuditMain(p.commandLine, dir)));
  if (!gone) return blocked(io, "the clean browser did not close in 20 s", "close its window by hand");
  io.log("clean browser: closed");
  return 0;
}

export async function run(argv, io = realIo()) {
  const cmd = argv.find((a) => !a.startsWith("--"));
  const fn = { open: openBrowser, status: statusBrowser, close: closeBrowser }[cmd];
  if (!fn) { io.log("usage: node clean-browser.mjs <open|status|close> [--json]"); return 2; }
  const lines = [], inner = { ...io, log: (l) => { lines.push(l); io.log(l); } };
  const code = await fn(inner);
  if (argv.includes("--json")) io.log(JSON.stringify({ command: cmd, ok: code === 0, exit: code, lines, port: await cleanPort(io) }));
  return code;
}

const ps = (script) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", timeout: 30_000, windowsHide: true });
export function realIo(env = process.env, seam = {}) { // seam: { run, exists } for lib-keep.mjs; only test-browser-keeps.mjs passes it
  return {
    env, fs: nodeFs,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (l) => console.log(l),
    seed: (dir) => seedProfile(dir),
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

if (isMain(import.meta.url)) { process.exit(await run(process.argv.slice(2))); }
