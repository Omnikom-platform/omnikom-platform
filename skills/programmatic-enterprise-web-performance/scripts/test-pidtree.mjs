// Usage: node test-pidtree.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// Proof of lib-pidtree.mjs and of the three browser scripts' kill paths (KILL-NARROW, owner 2026-12-11): clean-browser.mjs, direct-browser.mjs and work-browser.mjs end only
// the processes of the pid tree they started themselves (ProcessId, ParentProcessId, CreationDate), never a process picked by its name or command line.
// The decoy is REAL: a copy of node renamed msedge in a temp folder, started with the same --user-data-dir command line, outside the tree. It runs on Linux (ps) and Windows (CIM).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
// PEWP_GUARD_ALLOW (TEST-PRELOAD): powershell and ps read the process list (read-only); the DECOY (a copy of node renamed msedge.exe in the test's temp folder, it only idles; never the real Edge) is named by its EXACT path when it is made; taskkill stops only pids the test started or read from its own tree ("pid:<n>")
process.env.PEWP_GUARD_ALLOW = "powershell,ps,taskkill";
const guardPid = (pid) => { process.env.PEWP_GUARD_ALLOW += ",pid:" + pid; };
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const WIN = process.platform === "win32";
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const killNow = (pid) => { guardPid(pid); if (WIN) spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore", timeout: 20000, windowsHide: true }); else try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } };
const waitDead = async (pid, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (!alive(pid)) return true; await sleepReal(100); } return !alive(pid); };
const waitAlive = async (pid, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (alive(pid)) return true; await sleepReal(100); } return alive(pid); };

// ---------- the old-shape process list, kept HERE only so today's code (which asks io.listEdge) can be shown red: by name and command line ----------
function oldListEdge() {
  if (WIN) {
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'msedge*' } | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"], { encoding: "utf8", timeout: 60000, windowsHide: true });
    let j = null; try { j = JSON.parse(r.stdout || "null"); } catch { /* none */ }
    return (Array.isArray(j) ? j : j ? [j] : []).map((x) => ({ pid: x.ProcessId, commandLine: x.CommandLine || "" }));
  }
  const r = spawnSync("ps", ["-e", "-o", "pid=,comm=,args="], { encoding: "utf8", timeout: 30000 });
  return String(r.stdout || "").split("\n").map((l) => /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(l)).filter((m) => m && /^msedge/.test(m[2])).map((m) => ({ pid: Number(m[1]), commandLine: m[3] }));
}
const oldKill = async (pid, force) => { if (WIN) spawnSync("taskkill", ["/PID", String(pid), "/F"], { stdio: "ignore", timeout: 20000, windowsHide: true }); else try { process.kill(pid, force ? "SIGKILL" : "SIGTERM"); } catch { /* gone */ } };

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("pidtree");
  const started = [];
  let pt = null;
  try { pt = await imp(dir, "lib-pidtree.mjs"); } catch (e) { check("lib-pidtree.mjs loads", false, e.message); }

  // 1. the reader, on a fake table
  if (pt) {
    const table = [{ pid: 10, ppid: 1, created: 10_000 }, { pid: 11, ppid: 10, created: 20_000 }, { pid: 12, ppid: 11, created: 30_000 }, { pid: 20, ppid: 1, created: 15_000 }, { pid: 30, ppid: 10, created: 5_000 }];
    const got = (roots, t = table) => [...pt.pidTree(t, roots)].sort((a, b) => a - b).join();
    check("pidTree: the root, its child and its grandchild are picked, and nothing else (an unrelated process of the same kind is not)", got([{ pid: 10, created: 10_000 }]) === "10,11,12", got([{ pid: 10, created: 10_000 }]));
    check("pidTree: a process whose parent id is the root's but that started BEFORE the root (a stale link) is not picked", !got([{ pid: 10, created: 10_000 }]).split(",").includes("30"), got([{ pid: 10, created: 10_000 }]));
    check("pidTree: a reused root pid (it started later than the recorded start) picks nothing", got([{ pid: 10, created: 500 }]) === "", got([{ pid: 10, created: 500 }]));
    check("pidTree: a start a second off still matches (ps counts whole seconds)", got([{ pid: 10, created: 10_900 }]) === "10,11,12", got([{ pid: 10, created: 10_900 }]));
    check("pidTree: no roots, a root not in the table, or a record with no start time picks nothing", got([]) === "" && got([{ pid: 99, created: 1 }]) === "" && got([{ pid: 10 }]) === "" && got(null) === "", "");
    check("rootOf: the record of a pid is { pid, created } from the table, null when it is not there", JSON.stringify(pt.rootOf(table, 11)) === JSON.stringify({ pid: 11, created: 20_000 }) && pt.rootOf(table, 77) === null, JSON.stringify(pt.rootOf(table, 11)));
    const lines = pt.parsePs("  123     1 Fri Dec 11 00:27:47 2026\n    7     0 Mon Jan  5 03:02:01 2026\nnot a line\n");
    check("parsePs: reads pid, ppid and the start time of ps -o pid=,ppid=,lstart= lines and skips others", lines.length === 2 && lines[0].pid === 123 && lines[0].ppid === 1 && lines[0].created === new Date("Dec 11 00:27:47 2026").getTime() && lines[1].created === new Date("Jan 5 03:02:01 2026").getTime(), JSON.stringify(lines));
    // closeRecorded on a table where the polite end of the root takes the root at once (SIGTERM on Linux) and re-parents its child to pid 1: the child is still ended (CI 48702455375)
    const orphanRun = async (reuse) => {
      let procs = [{ pid: 1, ppid: 0, created: 1_000 }, { pid: 10, ppid: 1, created: 10_000 }, { pid: 11, ppid: 10, created: 20_000 }, { pid: 12, ppid: 11, created: 30_000 }, { pid: 20, ppid: 1, created: 15_000 }];
      const kills = []; let T = 0;
      const io = { listProcs: async () => procs.map((p) => ({ ...p })), now: () => T, sleep: async (ms) => { T += ms; }, log: () => {},
        kill: async (pid, force) => { kills.push({ pid, force });
          if (pid === 10 && !force) procs = procs.filter((p) => p.pid !== 10).map((p) => p.ppid === 10 ? { ...p, ppid: 1 } : p); // the root dies, its child goes to init
          if (force) procs = procs.filter((p) => p.pid !== pid);
          if (reuse && pid === 10 && !force) procs = procs.map((p) => p.pid === 12 ? { ...p, pid: 12, created: 99_000 } : p); } }; // the grandchild's pid now belongs to a process that started later
      const res = await pt.closeRecorded(io, { pid: 10, created: 10_000 }, { waitMs: 2000, what: "t" });
      return { res, kills, left: procs.map((p) => p.pid).sort((a, b) => a - b).join() };
    };
    const orph = await orphanRun(false), reused = await orphanRun(true);
    check("closeRecorded: a child whose parent was ended by the polite close (it moved to init) is still ended by force, and a process outside the tree is not", orph.res === "closed" && orph.left === "1,20" && orph.kills.some((k) => k.pid === 11 && k.force) && orph.kills.some((k) => k.pid === 12 && k.force) && !orph.kills.some((k) => k.pid === 20), JSON.stringify(orph));
    check("closeRecorded: a tree pid reused by a process that started later after the polite close is not ended", reused.left === "1,12,20" && reused.kills.some((k) => k.pid === 11 && k.force) && !reused.kills.some((k) => k.pid === 12), JSON.stringify(reused));
    const real = await pt.listProcs();
    const me = real.find((p) => p.pid === process.pid);
    check("listProcs: the real list holds this process with its parent id and its start time, and only pid, ppid and created", !!me && me.ppid === process.ppid && Math.abs(me.created - (Date.now() - process.uptime() * 1000)) < 8000 && Object.keys(me).sort().join() === "created,pid,ppid", JSON.stringify(me));
  }

  // 2. no select that leads to a kill reads a name or a command line
  { const files = ["clean-browser.mjs", "direct-browser.mjs", "work-browser.mjs", "lib-pidtree.mjs"].map((f) => [f, fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : ""]);
    const queries = files.flatMap(([f, t]) => t.split("\n").map((l, i) => [f, i + 1, l]).filter(([, , l]) => /Win32_Process/.test(l) && !/^\s*\/\//.test(l)));
    const bad = queries.filter(([, , l]) => /CommandLine|Name\b|-Filter|\bWhere-Object\b/.test(l));
    check("static: every Win32_Process query in the three scripts and lib-pidtree.mjs reads ProcessId, ParentProcessId and CreationDate only (none names CommandLine, Name or a filter)", queries.length >= 1 && bad.length === 0, bad.map(([f, n, l]) => f + ":" + n + " " + l.trim().slice(0, 140)).join(" || ") || "no Win32_Process query found");
    const old = files.filter(([f, t]) => f !== "lib-pidtree.mjs" && /listEdge/.test(t)).map(([f]) => f);
    check("static: the three scripts no longer list Edge by name (no listEdge)", old.length === 0, old.join()); }

  // 3. the decoy: the same name and command line, outside the tree, stays alive; the recorded tree is closed
  const decoyDir = path.join(tmp, "decoy"); fs.mkdirSync(decoyDir, { recursive: true });
  const exe = path.join(decoyDir, WIN ? "msedge.exe" : "msedge");
  fs.copyFileSync(process.execPath, exe); process.env.PEWP_GUARD_ALLOW += "," + exe; if (!WIN) fs.chmodSync(exe, 0o755);
  const IDLE = "setInterval(()=>{},1000)";
  const MAIN_JS = "require('child_process').spawn(process.execPath,['-e'," + JSON.stringify(IDLE) + "],{stdio:'ignore'});" + IDLE;
  const launch = (js, profile) => { const c = spawn(exe, ["-e", js, "--", "--user-data-dir=" + profile], { stdio: "ignore", windowsHide: true, detached: !WIN }); c.unref(); started.push(c.pid); return c.pid; };
  const childOf = async (pid) => { for (let i = 0; i < 60; i++) { const k = (await (pt ? pt.listProcs() : [])).find((p) => p.ppid === pid); if (k) return k.pid; await sleepReal(250); } return null; };

  // the kill seam hands the code under test a taskkill that the guard opens only to pids this test spawned or recorded (review 2026-12-12: a pid the code picked, such as a real Edge, is refused)
  if (WIN) { let why = "no throw";
    try { await oldKill(999999, true); } catch (e) { why = e.message; }   // 999999 is never a Windows pid (not a multiple of 4): harmless if the guard lets it through
    check("guard: the kill seam of the decoy runs refuses a pid this test did not spawn or record", /TEST GUARD: refused child taskkill on a pid this process did not spawn/.test(why), why); }

  for (const name of ["clean", "direct", "work"]) {
    const profile = path.join(tmp, name + "-profile"), home = path.join(tmp, name + "-home");
    fs.mkdirSync(profile, { recursive: true }); fs.mkdirSync(home, { recursive: true });
    const mod = await imp(dir, name + "-browser.mjs");
    const env = { OMNIKOM_AUDIT_BROWSER_DIR: profile, OMNIKOM_AI_CLEAN_DIR: profile, WORK_BROWSER_HOME: home, DIRECT_BROWSER_HOME: home, CLEAN_BROWSER_HOME: home, LOCALAPPDATA: tmp, OMNIKOM_US_VANTAGE_IP: "34.42.198.254" };
    const mk = (extra = {}) => {
      const w = { T: 1_000_000, lines: [], kills: [], active: false };
      const io = {
        env, fs, now: () => w.T, sleep: async (ms) => { w.T += ms; }, log: (l) => w.lines.push(l),
        edgeExe: () => "C:\\Edge\\msedge.exe", chromeExe: () => "C:\\Chrome\\chrome.exe", seed: () => {}, keyPath: () => "k", keyExists: () => true,
        portOpen: async (p) => p === 1081, startSsh: async () => {}, exitTrace: async () => "ip=34.42.198.254\nloc=US\n",
        listEdge: async () => oldListEdge(),                      // what today's code asks
        listProcs: async () => (pt ? pt.listProcs() : []),        // what the narrowed code asks
        kill: async (pid, force) => { w.kills.push({ pid, force }); return oldKill(pid, force); },
        fetchJson: async () => ({ Browser: "Edg/1" }),
        spawnBrowser: () => { w.active = true; return { pid: 4242 }; },
        activePort: async () => (w.active ? { port: 9222, mtimeMs: w.T + 500 } : null),
        failedLogons: async () => 0, listenerAddresses: async () => ["127.0.0.1"], browserClose: async () => {},
        ...extra,
      };
      return { w, io };
    };
    const profileHolder = launch(IDLE, profile);             // the decoy: same name, same --user-data-dir, not in any tree of ours
    check(name + " decoy: the decoy process is up", await waitAlive(profileHolder, 5000), "decoy did not start");
    // 3a. no record of an earlier browser: nothing is killed, one line says so
    let { w, io } = mk();
    let code = await mod.run(["open"], io);
    check(name + " decoy: with no record of an earlier browser, open ends no process and says so in one line; the decoy with the same name and command line stays alive",
      alive(profileHolder) && w.kills.length === 0 && w.lines.filter((l) => /no record/i.test(l)).length === 1 && code === 0, JSON.stringify({ code, decoyAlive: alive(profileHolder), kills: w.kills, lines: w.lines }));
    // 3b. a recorded tree (main + child) is closed, the decoy still stays
    const main1 = launch(MAIN_JS, profile);
    const kid = await childOf(main1); if (kid) guardPid(kid);   // the child of our own decoy main, recorded here: the guard lets the code under test end it
    const rec = pt ? pt.rootOf(await pt.listProcs(), main1) : null;
    fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ pid: main1, created: rec?.created, port: null, startedAt: "x", dir: profile }));
    ({ w, io } = mk());
    code = await mod.run(["open"], io);
    check(name + " decoy: the recorded main and its child are closed, and the decoy outside the tree is not", kid !== null && (await waitDead(main1, 5000)) && (await waitDead(kid, 5000)) && alive(profileHolder) && code === 0, JSON.stringify({ code, kid, mainAlive: alive(main1), kidAlive: kid ? alive(kid) : null, decoyAlive: alive(profileHolder), kills: w.kills, lines: w.lines }));
    // 3c. a record whose pid was reused (another start time) kills nothing
    const other = launch(IDLE, profile);
    await waitAlive(other, 5000);
    fs.writeFileSync(path.join(home, "state.json"), JSON.stringify({ pid: other, created: 12345, port: null, startedAt: "x", dir: profile }));
    ({ w, io } = mk());
    code = await mod.run(["open"], io);
    check(name + " decoy: a recorded pid that now belongs to a process with another start time (reused) is not killed", alive(other) && w.kills.length === 0 && code === 0, JSON.stringify({ code, otherAlive: alive(other), kills: w.kills }));
    // 3d. the JOIN: a browser with no record holds the profile (its DevToolsActivePort is older than the spawn and its port answers); the new spawn hands over to it and ends.
    // open must not believe that port: it ends with one BLOCKED line (exit 3), kills nothing, keeps the decoy, and records no port.
    fs.rmSync(path.join(home, "state.json"), { force: true });
    ({ w, io } = mk({ activePort: async () => ({ port: 9222, mtimeMs: 1_000_000 - 99_999 }) }));
    code = await mod.run(["open"], io);
    const st3d = (() => { try { return JSON.parse(fs.readFileSync(path.join(home, "state.json"), "utf8")); } catch { return null; } })();
    check(name + " join: a browser with no record holds the profile: open does not join it (exit 3, one BLOCKED line, nothing killed, no port recorded)",
      code === 3 && w.lines.filter((l) => /^BLOCKED: /.test(l)).length === 1 && w.kills.length === 0 && alive(profileHolder) && (!st3d || st3d.port === null), JSON.stringify({ code, kills: w.kills, lines: w.lines, st3d }));
    killNow(other); killNow(profileHolder);
  }
  for (const pid of started) killNow(pid);
  rmTmp(tmp);
  return results;
}

const MUTANTS = [
  { name: "a root with another start time is still picked", patches: [{ file: "lib-pidtree.mjs", from: "Math.abs(me.created - root.created) <= TOLERANCE_MS", to: "true" }], expect: [/^pidTree: a reused root pid/] },
  { name: "descendants are not walked", patches: [{ file: "lib-pidtree.mjs", from: "p.ppid === cur", to: "false" }], expect: [/^pidTree: the root, its child and its grandchild/] },
  { name: "a tree pid taken by a later process is still ended", patches: [{ file: "lib-pidtree.mjs", from: " && Math.abs(p.created - m.created) <= TOLERANCE_MS)); };", to: ")); };" }], expect: [/^closeRecorded: a tree pid reused/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-pidtree.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "PIDTREE", scenarios, MUTANTS, scriptsDir, argv: A.filter((a) => a !== "--mutants") }));
}
