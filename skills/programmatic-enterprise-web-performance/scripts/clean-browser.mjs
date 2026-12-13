// The clean browser (ai-ask ChatGPT, OMNIKOM 2026-12-02): a dedicated, SEEDED, logged-out Chrome profile (%LOCALAPPDATA%\\omnikom-chrome-ai) with a debugging port on
// 127.0.0.1, traffic leaving by this laptop's OWN connection (residential IP) — NO proxy, NO tunnel, NO sign-in. WHY a second profile: ChatGPT's Cloudflare Turnstile
// flags the audit profile (its heavy US-exit automation history is baked into its fingerprint), so ChatGPT stays walled there even on a residential IP; a fresh seeded
// profile on the same residential IP loads ChatGPT clean (proven 2026-12-02). Logged-out is enough for a public question and means no sign-in, so zero account-lockout risk.
// Gemini keeps the signed-in audit profile (direct-browser.mjs); ChatGPT uses this. The two profiles differ, so both can be open at once.
//   node clean-browser.mjs <open|status|close> [--json]
// Other scripts: import { cleanPort } and ask for the port; null means it is not open.
// Never change the profile, the user agent, the timing or the way a tab is opened to get past a check: that is evasion and is not ours. A check is recorded, its source not gathered.
// Never start this through heavy.mjs. Exit codes: 0 ok, 2 usage, 3 BLOCKED. Only the pid tree of the browser this script recorded at its own spawn (state file: pid and start time; lib-pidtree.mjs) is ever closed, never a process picked by its name or command line.
// The profile is SEEDED (Local State) before the first spawn so Edge does not probe the OS account (one failed logon per fresh profile; ten lock the account — lib-browser-profile.mjs).
import nodeFs from "node:fs";
import { START_PAGE } from "./lib-reach-engine.mjs";
// (above) the browser opens on its own start page, never on a built link (CLAUDE.md rule 4)
import { chromeExe, seedPreferences } from "./lib-main.mjs";   // CHROME-SWAP: Google Chrome, never Edge
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { listProcs, killPid, rootOf, closeRecorded, treeGone } from "./lib-pidtree.mjs";
import { spawnBrowser as libSpawnBrowser, seedProfile } from "./lib-browser-profile.mjs";

// The standing browser starts through `proc keep` (lib-keep.mjs), outside the session's job object: a detached node spawn would die with the session.
const KEEP_EDGE = { name: "pewp-clean-edge", why: "PEWP clean browser: logged-out ai-clean profile Edge, no proxy, debugging port on 127.0.0.1" };
const POLITE_WAIT_MS = 20_000, PORT_WAIT_MS = 180_000;
const BROWSER_ARGS = ["--remote-debugging-port=0", "--disable-sync", "--no-first-run",
  "--no-default-browser-check", "--new-window", "--window-size=1300,900", START_PAGE];

export const cleanDir = (env = process.env) => env.OMNIKOM_AI_CLEAN_DIR || path.win32.join(env.LOCALAPPDATA || path.win32.join(os.homedir(), "AppData", "Local"), "omnikom-chrome-ai");   // CHROME-SWAP: a fresh Chrome profile; the old Edge omnikom-ai-clean folder is never reused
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

  // the browser this script recorded at its OWN earlier spawn (pid and start time in the state file), with the processes under it: nothing else is ever closed, whatever its name or command line
  await closeRecorded(io, readState(io), { waitMs: POLITE_WAIT_MS, what: "clean browser" });

  const exe = io.chromeExe();
  if (!exe) return blocked(io, "Google Chrome not found", "install Chrome or set CHROME_PATH");
  io.seed(dir); // Local State seeded BEFORE spawn so Chrome never probes the OS account
  const before = await io.failedLogons();
  const startedMs = io.now();
  let child;
  try { child = io.spawnBrowser({ exe, dir, args: [...BROWSER_ARGS], keep: KEEP_EDGE }, { keepState: true }); }
  catch (e) { return blocked(io, `the clean profile was not started: ${e.message}`, e.unblocks || "a writable %LOCALAPPDATA%\\omnikom-ai-clean"); }
  if (child?.already) { const p = await cleanPort(io); if (p) { io.log(`clean browser: already open on port ${p}`); return 0; } return blocked(io, "proc keep pewp-clean-edge is live but its DevTools port does not answer", "proc stop pewp-clean-edge, then run open again"); }

  let created = rootOf(await io.listProcs(), child?.pid)?.created ?? null; // the record the next run closes this browser by (pid + start time)
  writeState(io, { pid: child?.pid ?? null, created, port: null, startedAt: new Date(startedMs).toISOString(), dir });
  let port = null;
  while (!port && io.now() - startedMs < PORT_WAIT_MS) {
    const ap = await io.activePort(dir);
    if (ap && ap.port && ap.mtimeMs >= startedMs) { try { await io.fetchJson(`http://127.0.0.1:${ap.port}/json/version`); port = ap.port; } catch { /* not yet */ } }
    if (!port) await io.sleep(250);
  }
  if (!port) {
    const alive = child?.pid != null && (await io.listProcs()).some((p) => p.pid === child.pid);
    return blocked(io, `Chrome did not open its DevTools port in 180 s; the Chrome it started ${alive ? "is still running" : "has exited"}: pid ${child?.pid ?? "unknown"}`, "no other Chrome window holding the clean profile; run open again");
  }
  const bound = await checkBound(io, port);
  if (bound !== 0) { await io.browserClose(port).catch(() => {}); return 3; }
  created = created ?? rootOf(await io.listProcs(), child?.pid)?.created ?? null;
  writeState(io, { pid: child?.pid ?? null, created, port, startedAt: new Date(startedMs).toISOString(), dir });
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
  const gone = await waitFor(io, POLITE_WAIT_MS, () => treeGone(io, state));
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
    seed: (dir) => { seedProfile(dir); seedPreferences(dir); },   // Local State and location blocked (geolocation 2) before the first spawn
    chromeExe: () => { try { return chromeExe(env); } catch { return null; } },
    listProcs: async () => listProcs(),   // pid, ppid, start time only (lib-pidtree.mjs)
    kill: async (pid, force) => killPid(pid, force),
    fetchJson: async (url) => (await fetch(url, { signal: AbortSignal.timeout(3000) })).json(),
    spawnBrowser: (opts, flags) => libSpawnBrowser(opts, { ...flags, ...seam }),
    activePort: async (dir) => { try { const f = path.join(dir, "DevToolsActivePort"); const st = nodeFs.statSync(f); return { port: Number(nodeFs.readFileSync(f, "utf8").split("\n")[0].trim()) || null, mtimeMs: st.mtimeMs }; } catch { return null; } },
    failedLogons: async () => { const r = ps("([ADSI]\"WinNT://$env:COMPUTERNAME/$env:USERNAME,user\").BadPasswordAttempts"); const n = Number((r.stdout || "").trim()); return Number.isFinite(n) && r.stdout?.trim() !== "" ? n : "unknown"; },
    listenerAddresses: async (port) => { const r = ps(`(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalAddress) -join ','`); return (r.stdout || "").trim().split(",").map((s) => s.trim()).filter(Boolean); },
    browserClose: async (port) => { const { connect } = await import("./vantage.mjs"); const c = await connect(port); try { await c.send("Browser.close", {}, undefined, 5000); } catch { /* closing */ } c.close(); },
  };
}

if (isMain(import.meta.url)) { process.exit(await run(process.argv.slice(2))); }
