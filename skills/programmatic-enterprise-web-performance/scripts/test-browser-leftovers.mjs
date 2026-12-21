// Usage: node test-browser-leftovers.mjs [path to cdp-measure.mjs] [--only=b,j]   (default: the cdp-measure.mjs beside this file)
//        run it through the machine heavy-job lock: node ~/.claude/scripts/heavy.mjs -- node scripts/test-browser-leftovers.mjs
// Proof that launchBrowser() (cdp-measure.mjs) leaves nothing behind: no browser process and no pewp-chrome-* profile folder.
// History: on 2026-11-01 orphaned headless browsers and 149 leftover pewp-chrome-* folders in %TEMP% overloaded the laptop.
// Each case runs a small child Node script that imports cdp-measure.mjs (path given as an argument, so the test can be pointed at
// another copy, e.g. the old file for a watched-fail) and calls launchBrowser() under a PRIVATE temp root (TEMP/TMP/TMPDIR of the
// child), so the only pewp-chrome-* folder in it is the case's own. The child records the profile folder and the browser PID
// (DevTools SystemInfo.getProcessInfo) in a file, then:
//   a  close      await b.close() and end normally
//   b  exit       open a page (Target.createTarget about:blank) and call process.exit(0) without close: the exit guard must act
//   c  uncaught   throw an uncaught error after launch, without close
//   e  held exit  (Windows) a holder child opens a file in the profile folder without delete sharing (100 s), then process.exit(0): the exit path
//                 kills its own browser tree, waits up to 64 s for it, retries the folder 10 s, names the left folder on stderr ("profile folder left:
//                 PATH (CODE)") and ends within 84 s (64 + 10 + 10 for the tree kill and the listing), never until the holder lets go.
//   f  limits     the close limit is 120000 ms, the exit limit 10000 ms, the exit wait limit 64000 ms.
//   g  waited exit (Windows) the holder holds the folder 20 s and is waited on through the seam PEWP_TEST_EXIT_WAIT_PID (set by this test only):
//                 the child ends 18 to 84 s after process.exit, the folder is gone and no "left" line is written.
//   j  signal held (Windows) the holder holds the folder 20 s; the seam holds its signal until 28 s (PEWP_TEST_EXIT_WAIT_PID=<pid>:28000: an exit code, not yet signalled):
//                 the exit path waits for the signal, the child ends 26 to 84 s after process.exit, the folder is gone and no "left" line is written.
//   h  seam off   without PEWP_TEST_EXIT_WAIT_PID exitWaitPids() adds nothing; with it, it adds that pid.
//   i  exit code  (Windows) waitTreeDead() reports a live pid (exit code 259), nothing for a killed pid or a pid that cannot be opened.
//   k  budget     (Windows) a live pid waited on with an 8 s limit: the whole wait, powershell's own start included, ends within 9 s (HEAD 23:05).
//   m  ended      a browser that ends at once (node given as CHROME_PATH refuses the Chrome flags): launchBrowser fails with "Chrome did not open its DevTools port" without waiting out the clock
//                 (POSIX: within 9 s, the old fixed wait was 10 s) and says on stderr that the browser had ended, with its exit code.
//   m2 not started a CHROME_PATH that is a file but no program (EACCES): the spawn error ends the wait at once too, and stderr says the browser did not start.
//   n  port wait  a browser that is running gets DEVTOOLS_PORT_WAIT_MS (60000) to write its port, not the fixed 10 s that failed case a on GitHub's runner (UNIFY fix sm, 2026-12-21); the cap stays under the case limit of 90 s.
//   l  left lines the filter of e, g and j counts "profile folder left:" and "browser process left:" lines, never the phase line's "pids left:".
// Each line of b, c, e, g and j also holds the child's "exit phases" line (phase times; per pid left: in the kill list or not, and taskkill's line); a missing line is a FAIL.
// Each line of a, b, c, e, g and j (ok or FAIL) ends with the child's time, the signal line from its stderr and the pids left. b is limited to 84 s from process.exit (64 + 10 + 10), like e; its work time before the exit is printed too.
// A case passes only if, within 10 s of the child's end, (1) no process whose command line contains that profile folder exists
// and (2) the profile folder is gone. A FAIL names every survivor (PID, image, exit code) and the folder. The test never kills a
// survivor or anything found by folder name (KILL RULE, HEAD 22:57: only pids its own spawn() returned); it removes that case's folder only.
// NOT tested: a hard kill of the child (TerminateProcess, SIGKILL) runs no handler by definition; the machine reaper
// ~/.claude/hooks/reap-orphans.mjs covers it. A signal (Ctrl-C) cannot be sent portably on Windows either, so SIGINT/SIGTERM are
// not tested here.
// Process listing: Windows  powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object ... CommandLine contains
// the folder (passed in an environment variable, so the lister's own command line never holds it)"; POSIX  ps -eo pid,args.
// No Chrome or Edge on the machine: prints a BLOCKED line naming what is missing and exits 1 (never passes silently).
// Local only: about:blank, no network. Output: ok/FAIL lines, then `OK: N of N` or `FAILED: N of N`. Exit 0 or 1.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
// PEWP_GUARD_ALLOW (TEST-PRELOAD): the test must really start a headless Chrome on a temp profile (cdp-measure launchBrowser) to prove nothing is left behind; powershell and ps list processes (read-only); taskkill stops the browser pids the child recorded
process.env.PEWP_GUARD_ALLOW = "chrome,google-chrome,powershell,ps,taskkill";   // chrome.exe here, google-chrome on the GitHub runner
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === "win32";
let MOD = null; // the loaded cdp-measure.mjs (set in main)
// For a FAIL line: each pid with its image and exit code (259 = still running). Read only, never a kill.
const namePids = (pids) => pids.map((p) => {
  if (!WIN) return `PID ${p}`;
  let code = "unknown", img = "unknown image";
  try { if (MOD?.waitTreeDeadDetail) { const l = MOD.waitTreeDeadDetail([p], 0).left; code = l.length ? String(l[0].code) : "set, signalled"; } } catch {}
  try { if (MOD?.imageOf) img = MOD.imageOf(p); } catch {}
  return `PID ${p} ${img} (exit code ${code})`;
}).join(", ");
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const CHILD = String.raw`import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
const [, , cdp, mode, info] = process.argv;
const m = await import(pathToFileURL(cdp).href);
const b = await m.launchBrowser();
let pid = null;
try { const r = await b.send("SystemInfo.getProcessInfo", {}, undefined, 8000); pid = (r.processInfo.find((p) => p.type === "browser") || {}).id ?? null; } catch {}
const dirs = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("pewp-chrome-")).map((n) => path.join(os.tmpdir(), n));
fs.writeFileSync(info, JSON.stringify({ dir: dirs[0] || null, dirs, pid }));
if (mode === "close") { await b.close(); }
else if (mode === "exit") { await b.send("Target.createTarget", { url: "about:blank" }); fs.writeFileSync(info, JSON.stringify({ dir: dirs[0] || null, dirs, pid, exitAt: Date.now() })); process.exit(0); }
else if (mode === "uncaught") { throw new Error("browser-leftovers test: uncaught error after launch, no close()"); }
else if (mode === "held" || mode === "heldwait" || mode === "heldsig") {
  const { spawn } = await import("node:child_process");
  const f = path.join(dirs[0], "held.bin");
  fs.writeFileSync(f, "x");
  const ps = "$s = [IO.File]::Open($env:PEWP_HELD_FILE, 'Open', 'ReadWrite', 'Read'); 'HELD'; Start-Sleep -Seconds " + (mode === "held" ? 100 : 20) + "; $s.Close()";
  const h = spawn("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, env: { ...process.env, PEWP_HELD_FILE: f } });
  const held = await new Promise((res) => { let o = ""; h.stdout.on("data", (d) => { o += d; if (o.includes("HELD")) res(true); }); h.on("exit", () => res(false)); setTimeout(() => res(false), 30000); });
  fs.writeFileSync(info, JSON.stringify({ dir: dirs[0] || null, dirs, pid, holder: h.pid, held, exitAt: Date.now() }));
  if (mode === "heldwait") process.env.PEWP_TEST_EXIT_WAIT_PID = String(h.pid);
  if (mode === "heldsig") process.env.PEWP_TEST_EXIT_WAIT_PID = h.pid + ":28000";
  process.exit(0);
}
`;

// Process ids (not this lister) whose command line contains <dir>.
function listByDir(dir) {
  if (WIN) {
    const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.ProcessId -ne $PID -and $_.CommandLine.Contains($env:PEWP_LEFTOVER_DIR) } | Select -Expand ProcessId";
    const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PEWP_LEFTOVER_DIR: dir } });
    if (r.error || r.status !== 0) throw new Error(`process listing failed: ${r.error ? r.error.message : `exit ${r.status} ${(r.stderr || "").slice(0, 200)}`}`);
    return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  }
  const r = spawnSync("ps", ["-eo", "pid,args"], { encoding: "utf8", timeout: 30000 });
  if (r.error || r.status !== 0) throw new Error(`process listing failed: ${r.error ? r.error.message : `exit ${r.status}`}`);
  return r.stdout.split("\n").map((l) => l.trim().match(/^(\d+)\s+(.*)$/)).filter((x) => x && x[2].includes(dir) && Number(x[1]) !== process.pid && !/^ps -eo/.test(x[2])).map((x) => Number(x[1]));
}
// Only pids this test's own spawn() returned (KILL RULE, HEAD 22:57; /T on one such pid is one kill, HEAD 23:00). More than 5 stops and asks first.
function killPids(pids) {
  if (!pids.length) return;
  if (pids.length > 5) throw new Error(`killPids: ${pids.length} pids is more than 5, stopped to ask first (KILL RULE): ${pids.join(", ")}`);
  for (const p of pids) process.env.PEWP_GUARD_ALLOW += ",pid:" + p;   // the pids of this test's own Chrome tree (found by its temp folder), named one by one
  if (WIN) spawnSync("taskkill", ["/T", "/F", ...pids.flatMap((p) => ["/PID", String(p)])], { stdio: "ignore", timeout: 30000, windowsHide: true });
  else for (const p of pids) { try { process.kill(p, "SIGKILL"); } catch {} }
}

// The child's stderr line from the exit path: "browser tree signalled: slowest pid N ms after the kill" (or its absence).
const signalLine = (stderr) => { const l = String(stderr || "").split(/\r?\n/).find((x) => x.startsWith("browser tree signalled")); return l ? `signal line: "${l}"` : "signal line: none on stderr"; };
// The child's stderr line from the exit path with the phase times and, per pid left, the kill-list fact and taskkill's line (information only).
const PHASE_PREFIX = "exit phases";
const phaseLine = (stderr) => { const l = String(stderr || "").split(/\r?\n/).find((x) => x.startsWith(PHASE_PREFIX)); return l ? `phase line: "${l}"` : "phase line: none on stderr"; };
const hasPhase = (stderr) => /^phase line: "/.test(phaseLine(stderr));
// The exit path's "left" lines on the child's stderr (never the phase line, whose end reads "pids left: ...").
const leftLines = (stderr) => String(stderr || "").split(/\r?\n/).filter((x) => /^(profile folder|browser process) left: /.test(x));

// m: node itself as the browser refuses the Chrome flags and ends at once; launchBrowser must say so now, not after the port wait.
const ENDED_CHILD = `import { pathToFileURL } from "node:url";
const m = await import(pathToFileURL(process.argv[2]).href);
const t0 = Date.now();
try { await m.launchBrowser(); console.log("RESULT launched"); } catch (e) { console.log("RESULT " + (Date.now() - t0) + " " + e.message); }
process.exit(0);
`;
// notstart: an existing file that is not a program (EACCES on POSIX): the spawn fails, the child never runs and never ends, and the wait must not run its 60 s.
function endedCase(target, work, kind = "ended") {
  const root = fs.mkdtempSync(path.join(work, "case-" + kind + "-"));
  const exe = kind === "notstart" ? path.join(work, "not-a-browser.txt") : process.execPath;
  if (kind === "notstart") fs.writeFileSync(exe, "not a program\n");
  const f = path.join(work, "ended-child.mjs");
  fs.writeFileSync(f, ENDED_CHILD);
  const r = spawnSync(process.execPath, [f, target], { encoding: "utf8", timeout: 90000, windowsHide: true,
    env: { ...process.env, TEMP: root, TMP: root, TMPDIR: root, NODE_OPTIONS: "", CHROME_PATH: exe, PEWP_TEST_EXIT_WAIT_PID: "", PEWP_GUARD_ALLOW: kind === "notstart" ? exe : "" /* TEST-PRELOAD: the spawn of this one file must really fail (EACCES); the guard must not stand in for that failure, and only this exact path is named */ } });
  const m = /RESULT (\d+) (.*)/.exec(r.stdout || "");
  const ms = m ? Number(m[1]) : null, said = m ? m[2] : "";
  const named = /^(Chrome did not open its DevTools port|the job holder ended before the browser opened its DevTools port)/.test(said);
  const fast = WIN || (ms !== null && ms < 9000);
  const stderrSays = WIN || (kind === "notstart" ? /browser start: no DevTools port after \d+ ms; the browser did not start \(EACCES\)/ : /browser start: no DevTools port after \d+ ms; the browser had ended \(exit \d+\)/).test(r.stderr || "");
  return { name: kind === "notstart" ? "m2: a browser that did not start (a file that is no program) fails at once, naming the DevTools port, and says on stderr that it did not start (POSIX: within 9 s)" : "m: a browser that ended without a port fails at once, naming the DevTools port, and says on stderr that it had ended (POSIX: within 9 s)", ok: named && fast && stderrSays,
    info: `failed after ${ms} ms: ${said}`, detail: `failed after ${ms} ms (POSIX limit 9000): "${said}"; named ${named}, fast ${fast}, stderr says ${stderrSays}; stderr: ${String(r.stderr || "").slice(0, 300)}` };
}

function runCase(label, mode, target, work) {
  const root = fs.mkdtempSync(path.join(work, `case-${mode}-`)); // the child's private temp root
  const info = path.join(work, `info-${mode}.json`);
  const childFile = path.join(work, "child.mjs");
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [childFile, target, mode, info], {
    encoding: "utf8", timeout: label === "b" ? 150000 : 90000, windowsHide: true,
    env: { ...process.env, TEMP: root, TMP: root, TMPDIR: root, NODE_OPTIONS: "", PEWP_TEST_EXIT_WAIT_PID: "" },
  });
  const endAt = Date.now();
  const ranMs = endAt - t0;
  const timedOut = !!(r.error && r.error.code === "ETIMEDOUT");
  let rec = null;
  try { rec = JSON.parse(fs.readFileSync(info, "utf8")); } catch {}
  // b (the exit path) is limited from process.exit: 84 s = 64 + 10 + 10 (as case e); a and c keep 90 s from the child's start.
  const exitLimited = label === "b" && !!rec && !!rec.exitAt;
  const tookMs = exitLimited ? endAt - rec.exitAt : null;
  const timing = exitLimited ? `child worked ${rec.exitAt - t0} ms before process.exit, ended ${tookMs} ms after it (limit 84000), ran ${ranMs} ms in all` : `child ran ${ranMs} ms (limit 90000)`;
  const finish = (ok, detail, left = null) => {
    const extra = `; ${signalLine(r.stderr)}; ${phaseLine(r.stderr)}; pids left: ${left === null ? "not listed" : left.join(", ") || "none"}`;
    return { name: `${label}: ${mode}`, ok, detail: `${detail}; ${timing}${extra}`, info: `${timing}${extra}` };
  };
  let result;
  const dirsNow = () => { try { return fs.readdirSync(root).filter((n) => n.startsWith("pewp-chrome-")).map((n) => path.join(root, n)); } catch { return []; } };
  if (!rec || !rec.dir) {
    const left = dirsNow();
    let named = ""; // named, never killed (KILL RULE)
    for (const d of left) { try { const s = listByDir(d); if (s.length) named += `; process(es) naming ${d}: ${namePids(s)}`; } catch {} }
    result = finish(false, `child did not launch a browser (exit ${r.status}${timedOut ? ", TIMED OUT after 90 s" : ""}); stderr: ${(r.stderr || "").trim().slice(0, 400)}${left.length ? `; folder(s) left: ${left.join(", ")}` : ""}${named}`);
  } else {
    const dir = rec.dir;
    const deadline = Date.now() + 10000;
    let survivors = [], folder = true;
    for (;;) {
      survivors = listByDir(dir);
      folder = fs.existsSync(dir);
      if ((!survivors.length && !folder) || Date.now() >= deadline) break;
      sleepSync(500);
    }
    const problems = [];
    if (timedOut) problems.push(label === "b" ? "child did not end within 150 s (test timeout)" : "child did not end within 90 s");
    if (exitLimited && WIN && !/^signal line: "/.test(signalLine(r.stderr))) problems.push("no signal line on the child's stderr (the exit path must print how long its browser tree took to signal)");
    if (WIN && (exitLimited || mode === "uncaught") && !hasPhase(r.stderr)) problems.push("no phase line on the child's stderr (the exit path must print its phase times and, per pid left, the kill-list fact and taskkill's line)");
    if (!timedOut && exitLimited && tookMs > 84000) problems.push(`child did not end within 84 s of process.exit (${tookMs} ms)`);
    if (survivors.length) problems.push(`${survivors.length} process(es) still hold the profile folder: ${namePids(survivors)}${rec.pid ? ` (browser PID was ${rec.pid})` : ""}`);
    if (folder) problems.push("profile folder still exists");
    result = finish(!problems.length, `${problems.join("; ")}; folder ${dir}; child exit ${r.status}`, survivors);
    // clean up: this case's folder only; survivors are named above and never killed (KILL RULE, HEAD 23:05 (2a))
    if (fs.existsSync(dir)) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {} }
  }
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  return result;
}

// e and g: the exit path with the profile folder held by a holder child (Windows only: a POSIX open file does not block removal).
// e (mode held): the holder holds 100 s and is not waited on; g (mode heldwait): it holds 20 s and is waited on through the seam.
function heldExitCase(label, mode, target, work) {
  const sig = mode === "heldsig";
  const waited = mode === "heldwait" || sig;
  const name = sig
    ? "j: signal held: a holder whose signal is held until 28 s is waited on for its signal, the child ends 26 to 84 s after process.exit, the folder is gone and no left line is written"
    : waited
    ? "g: waited exit: a holder waited on through the seam ends the child 18 to 84 s after process.exit, the folder is gone and no left line is written"
    : "e: held exit: the exit path names the left folder on stderr within 84 s of process.exit, while the holder still holds it";
  const root = fs.mkdtempSync(path.join(work, `case-${mode}-`));
  const info = path.join(work, `info-${mode}.json`);
  const r = spawnSync(process.execPath, [path.join(work, "child.mjs"), target, mode, info], {
    encoding: "utf8", timeout: 150000, windowsHide: true,
    env: { ...process.env, TEMP: root, TMP: root, TMPDIR: root, NODE_OPTIONS: "", PEWP_TEST_EXIT_WAIT_PID: "" },
  });
  const endAt = Date.now();
  let rec = null;
  try { rec = JSON.parse(fs.readFileSync(info, "utf8")); } catch {}
  let result;
  if (!rec || !rec.dir) result = { name, ok: false, detail: `child did not launch a browser (exit ${r.status}); stderr: ${(r.stderr || "").trim().slice(0, 400)}` };
  else {
    const dir = rec.dir, took = endAt - rec.exitAt, stillThere = fs.existsSync(dir);
    let holdersNow = []; // processes naming the folder, 10 s grace as in a, b and c; named and failed, never killed
    for (const dl = Date.now() + 10000; ;) { try { holdersNow = listByDir(dir); } catch { holdersNow = []; } if (!holdersNow.length || Date.now() >= dl) break; sleepSync(500); }
    const lines = (r.stderr || "").split(/\r?\n/);
    const line = lines.find((l) => l.startsWith(`profile folder left: ${dir} (`)) || "";
    const anyLeft = leftLines(r.stderr);
    const ok = waited
      ? holdersNow.length === 0 && rec.held === true && anyLeft.length === 0 && !stillThere && took >= (sig ? 26000 : 18000) && took <= 84000
      : holdersNow.length === 0 && rec.held === true && !!line && took <= 84000 && stillThere;
    result = { name, ok, info: `child ended ${took} ms after process.exit (limit 84000); ${signalLine(r.stderr)}; ${phaseLine(r.stderr)}; pids left: ${holdersNow.join(", ") || "none"}`,
      detail: `holder held ${rec.held}; child ended ${took} ms after process.exit (${sig ? "26000 to 84000" : waited ? "18000 to 84000" : "limit 84000"}); stderr left lines: ${anyLeft.join(" | ") || "none"}; folder still there ${stillThere}; process(es) naming the folder: ${namePids(holdersNow) || "none"}; child exit ${r.status}; ${signalLine(r.stderr)}; ${phaseLine(r.stderr)}` };
    if (!hasPhase(r.stderr)) { result.ok = false; result.detail = `no phase line on the child's stderr; ${result.detail}`; }
    // The holder is the pid the child's own spawn() returned. Only in e does it still hold (100 s); in g and j it has ended and its pid may be reused: never killed.
    if (rec.holder && mode === "held" && (MOD?.waitTreeDead?.([rec.holder], 0) ?? []).includes(rec.holder)) killPids([rec.holder]);
    sleepSync(1500);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  }
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  return result;
}

// i: waitTreeDead reads the exit code (259 = running), not the signal (Windows only).
function exitCodeCase(mod, work) {
  const sleeper = path.join(work, "sleeper-i.mjs");
  fs.writeFileSync(sleeper, "setTimeout(() => {}, 60000);\n");
  const p = spawn(process.execPath, [sleeper], { stdio: "ignore", windowsHide: true });
  let live = [], dead = [], gone = [];
  try {
    live = mod.waitTreeDead([p.pid], 0);
    killPids([p.pid]);
    dead = mod.waitTreeDead([p.pid], 20000);
    gone = mod.waitTreeDead([4194300], 0);
  } finally { try { p.kill(); } catch {} }
  const ok = live.length === 1 && live[0] === p.pid && !dead.length && !gone.length;
  return { name: "i: exit code: waitTreeDead names a live pid (259) and nothing for a killed pid or a pid that cannot be opened", ok, detail: `live ${live.join(",") || "none"} (pid ${p.pid}); after kill ${dead.join(",") || "none"}; unopenable ${gone.join(",") || "none"}` };
}

// k: the exit wait's ONE budget includes powershell's own start and Add-Type (HEAD 23:05: whole waits of 68-71 s against 64 s). A live pid
// waited on with an 8 s limit is named at 259 and the whole wait ends within 8 + 1 s (Windows only).
function budgetCase(mod, work) {
  const LIMIT = 8000, SLACK = 1000;
  const sleeper = path.join(work, "sleeper-k.mjs");
  fs.writeFileSync(sleeper, "setTimeout(() => {}, 60000);\n");
  const p = spawn(process.execPath, [sleeper], { stdio: "ignore", windowsHide: true });
  let wall = null, left = [];
  try { const t = Date.now(); left = mod.waitTreeDeadDetail([p.pid], LIMIT).left; wall = Date.now() - t; }
  finally { killPids([p.pid]); }
  const ok = wall !== null && wall <= LIMIT + SLACK && left.some((e) => e.pid === p.pid && e.code === 259);
  return { name: `k: exit wait budget: a live pid waited on with a ${LIMIT} ms limit is named at 259 within ${LIMIT + SLACK} ms, powershell's start included`, ok,
    info: `whole wait ${wall} ms`, detail: `whole wait ${wall} ms (limit ${LIMIT} + ${SLACK}); left ${JSON.stringify(left)} (pid ${p.pid})` };
}

// Control: the process lister must see a live process whose command line holds a folder name, and stop seeing it once it is killed.
// Without this, "no survivors" could just mean the lister is blind.
function controlCase(work) {
  const dir = path.join(work, "pewp-chrome-control");
  const sleeper = path.join(work, "sleeper.mjs");
  fs.writeFileSync(sleeper, "setTimeout(() => {}, 60000);\n");
  const p = spawn(process.execPath, [sleeper, dir], { stdio: "ignore", windowsHide: true });
  let seen = [], gone = [];
  try {
    for (let i = 0; i < 20 && !seen.length; i++) { sleepSync(500); seen = listByDir(dir); }
    killPids([p.pid]); // its own spawn() pid only, never the lister's list (KILL RULE)
    for (let i = 0; i < 20; i++) { sleepSync(500); gone = listByDir(dir); if (!gone.length) break; }
  } finally { try { p.kill(); } catch {} }
  const ok = seen.includes(p.pid) && !gone.length;
  return { name: "control: the process lister sees a live process holding the folder name and loses it when killed", ok, detail: `saw PID(s) ${seen.join(", ") || "none"} (started PID ${p.pid}); after kill still listed: ${gone.join(", ") || "none"}` };
}

async function main() {
  const A = process.argv.slice(2);
  if (A.includes("--help") || A.includes("-h")) {
    console.log("Usage: node test-browser-leftovers.mjs [path to cdp-measure.mjs]  (exit 0 = no browser process or profile folder left in any case)");
    return 0;
  }
  const only = (A.find((x) => x.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean); // --only=b,j runs just those cases (default: all)
  const want = (l) => !only.length || only.includes(l);
  const target = path.resolve(A.find((x) => !x.startsWith("--")) || path.join(here, "cdp-measure.mjs"));
  if (!fs.existsSync(target)) { console.log(`BLOCKED: ${target} does not exist (needs the cdp-measure.mjs to test)`); return 1; }
  const mod = await import(pathToFileURL(target).href);
  if (!mod.CHROME_PATH) { console.log("BLOCKED: no Chrome or Edge found on this machine (set CHROME_PATH, or install Chrome or Edge); the browser-leftovers cases cannot run"); return 1; }
  MOD = mod;
  console.log(`target: ${target}\nbrowser: ${mod.CHROME_PATH}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-leftover-test-"));
  fs.writeFileSync(path.join(work, "child.mjs"), CHILD);
  const results = [];
  try {
    try { results.push(controlCase(work)); } catch (e) { results.push({ name: "control: process lister", ok: false, detail: `test error: ${e.message}` }); }
    for (const [label, mode] of [["a", "close"], ["b", "exit"], ["c", "uncaught"]].filter(([l]) => want(l))) {
      try { results.push(runCase(label, mode, target, work)); }
      catch (e) { results.push({ name: `${label}: ${mode}`, ok: false, detail: `test error: ${e.message}` }); }
    }
    if (WIN) {
      for (const [label, mode] of [["e", "held"], ["g", "heldwait"], ["j", "heldsig"]].filter(([l]) => want(l))) {
        try { results.push(heldExitCase(label, mode, target, work)); }
        catch (e) { results.push({ name: `${label}: ${mode}`, ok: false, detail: `test error: ${e.message}` }); }
      }
      try { results.push(exitCodeCase(mod, work)); }
      catch (e) { results.push({ name: "i: exit code", ok: false, detail: `test error: ${e.message}` }); }
      try { results.push(budgetCase(mod, work)); }
      catch (e) { results.push({ name: "k: exit wait budget", ok: false, detail: `test error: ${e.message}` }); }
    } else console.log("skip e, g, i, j, k (Windows only: an open file blocks a folder's removal only on Windows; the exit code is read with kernel32)");
    {
      const got = leftLines(["exit phases (ms): kill 993, exit-code wait 19551, signal wait 51381 (both of the wait of 51987), folder retry 458, listing 0; pids left: none",
        "profile folder left: C:\\t\\pewp-chrome-x (EPERM)", "browser process left: PID 7 chrome.exe (exit code 1, not signalled after 64 s)", "browser tree signalled: slowest pid 5 ms after the kill"].join("\n"));
      results.push({ name: "l: the left-line filter of e, g and j counts the profile folder and browser process left lines, never the phase line", ok: got.length === 2 && got.every((x) => !x.startsWith(PHASE_PREFIX)), detail: `counted ${JSON.stringify(got)}` });
    }
    if (want("m")) {
      try { results.push(endedCase(target, work)); }
      catch (e) { results.push({ name: "m: a browser that ended is not waited for", ok: false, detail: `test error: ${e.message}` }); }
      try { results.push(endedCase(target, work, "notstart")); }
      catch (e) { results.push({ name: "m2: a browser that did not start is not waited for", ok: false, detail: `test error: ${e.message}` }); }
    }
    results.push({ name: "n: a running browser gets 60 s to write its DevTools port (not the fixed 10 s that failed case a on GitHub's runner), and less than the 90 s case limit", ok: mod.DEVTOOLS_PORT_WAIT_MS === 60000, detail: `DEVTOOLS_PORT_WAIT_MS is ${mod.DEVTOOLS_PORT_WAIT_MS}` });
    results.push({ name: "f: the close removal limit is 120000 ms, the exit removal limit 10000 ms and the exit wait limit 64000 ms", ok: mod.PROFILE_REMOVE_LIMIT_MS === 120000 && mod.PROFILE_EXIT_REMOVE_LIMIT_MS === 10000 && mod.PROFILE_EXIT_WAIT_LIMIT_MS === 64000, detail: `close ${mod.PROFILE_REMOVE_LIMIT_MS}, exit ${mod.PROFILE_EXIT_REMOVE_LIMIT_MS}, wait ${mod.PROFILE_EXIT_WAIT_LIMIT_MS}` });
    {
      const saved = process.env.PEWP_TEST_EXIT_WAIT_PID;
      delete process.env.PEWP_TEST_EXIT_WAIT_PID;
      let off, on;
      try { off = mod.exitWaitPids ? mod.exitWaitPids([5]) : null; process.env.PEWP_TEST_EXIT_WAIT_PID = "7:5000"; on = mod.exitWaitPids ? mod.exitWaitPids([5]) : null; }
      finally { if (saved === undefined) delete process.env.PEWP_TEST_EXIT_WAIT_PID; else process.env.PEWP_TEST_EXIT_WAIT_PID = saved; }
      results.push({ name: "h: the seam PEWP_TEST_EXIT_WAIT_PID adds nothing by default and adds its pid when set (also as pid:ms)", ok: JSON.stringify(off) === "[5]" && JSON.stringify(on) === "[5,7]", detail: `unset ${JSON.stringify(off)}, set to 7 ${JSON.stringify(on)}` });
    }
  } finally {
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch {}
  }
  for (const r of results) console.log(`${r.ok ? "ok" : "FAIL"} ${r.name}${r.ok ? (r.info ? `  [${r.info}]` : "") : `  ${r.detail}`}`);
  const bad = results.filter((r) => !r.ok).length;
  console.log(bad ? `FAILED: ${bad} of ${results.length}` : `OK: ${results.length} of ${results.length}`);
  return bad ? 1 : 0;
}

if (isMain(import.meta.url)) main().then((c) => process.exit(c), (e) => { console.log(`FAILED: test crashed: ${e.stack || e.message}`); process.exit(1); });
