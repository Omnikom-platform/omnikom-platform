// Usage: node test-browser-job.mjs [path to lib-browser-profile.mjs]   (default: the one beside this file; cdp-measure.mjs and lib-browser-job.mjs are read from the same folder)
// Proof that a browser started through spawnBrowser()/launchBrowser() is inside a Windows job object with kill-on-close (BROWSER-JOB-OBJECT, HEAD 2026-12-11 23:32).
// The stand-in "browser" is a small exe made once from C# (powershell Add-Type -OutputAssembly into a temp folder): the ROOT starts MID, MID starts GRAND and ends
// at once, so GRAND is an orphan (its parent is gone) whose current folder is the profile folder: it holds the folder, and a tree kill by parent links cannot reach it.
//   e   orphan: ROOT ends by itself; GRAND must end within 20 s and the profile folder must be removable (master: GRAND stays alive, the folder stays locked)
//   j1  job: the job named in the holder's line holds ROOT and GRAND (IsProcessInJob true for both, false for this test process unless it runs inside an outer job)
//   h   holder end: the holder (our own spawn, the one kill) ends early: ROOT and GRAND end with it, the folder is removable
//   m   mutant: the same as h on a copy whose kill-on-close flag is removed: GRAND must SURVIVE there (the check catches the mutant)
//   j3  real browser: launchBrowser(); the holder ends early; the next command fails with a message that names the job holder, and the browser process is gone
// Kill rule (HEAD 2026-12-11 22:57/23:00): the only process this test ends is the holder, the pid its own spawn() returned. The stand-in processes end by themselves
// (a stop file; at most 60 s). Local only: no network. Output: ok/FAIL lines, then OK: N of N or FAILED: N of N. Exit 0 or 1. Windows only (other systems: SKIP, exit 0).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const PS = path.join(process.env.SystemRoot || process.env.windir || "", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

const STANDIN_CS = String.raw`
using System; using System.IO; using System.Diagnostics; using System.Threading;
public static class P {
  static Process Again(string role, string dir) {
    ProcessStartInfo si = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "\"--user-data-dir=" + dir + "\"");
    si.UseShellExecute = false; si.CreateNoWindow = true; si.EnvironmentVariables["STANDIN_ROLE"] = role;
    return Process.Start(si);
  }
  public static int Main(string[] a) {
    string dir = null; foreach (string s in a) if (s.StartsWith("--user-data-dir=")) dir = s.Substring(16);
    string role = Environment.GetEnvironmentVariable("STANDIN_ROLE");
    if (role == "grand") {
      Directory.SetCurrentDirectory(dir);
      File.WriteAllText(Path.Combine(dir, "grand.pid"), Process.GetCurrentProcess().Id.ToString());
      for (int i = 0; i < 600 && !File.Exists(Path.Combine(dir, "stop")); i++) Thread.Sleep(100);
      return 0;
    }
    if (role == "mid") { Again("grand", dir); return 0; }
    File.WriteAllText(Path.Combine(dir, "root.pid"), Process.GetCurrentProcess().Id.ToString());
    Again("mid", dir);
    for (int i = 0; i < 600 && !File.Exists(Path.Combine(dir, "root-exit")); i++) Thread.Sleep(100);
    return 0;
  }
}
`;

const JOBCHECK_PS = String.raw`
param($name)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class JC {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr OpenJobObjectW(uint acc, bool inh, string name);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint acc, bool inh, int pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool IsProcessInJob(IntPtr p, IntPtr job, out bool r);
  public static string Check(string name, int pid) {
    IntPtr job = IntPtr.Zero;
    if (name != "any") { job = OpenJobObjectW(0x4, false, name); if (job == IntPtr.Zero) return pid + "=nojob"; }
    IntPtr p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return pid + "=noproc";
    bool r; if (!IsProcessInJob(p, job, out r)) return pid + "=error"; return pid + "=" + r;
  }
}
'@
foreach ($p in $args) { $n = $name; $q = $p; if ($p.StartsWith('any:')) { $n = 'any'; $q = $p.Substring(4) }; [JC]::Check($n, [int]$q) }
`;

const work = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-jobtest-"));
const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); return true; } catch { return false; } };

function buildStandin() {
  const cs = path.join(work, "standin.cs"), ps = path.join(work, "standin.ps1"), exe = path.join(work, "standin.exe");
  fs.writeFileSync(cs, STANDIN_CS);
  fs.writeFileSync(ps, "param($cs, $out)\n$src = Get-Content -Raw -LiteralPath $cs\nAdd-Type -TypeDefinition $src -OutputAssembly $out -OutputType ConsoleApplication\n");
  const r = spawnSync(PS, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps, cs, exe], { encoding: "utf8", timeout: 120000, windowsHide: true });
  if (!fs.existsSync(exe)) throw new Error("stand-in exe was not built: " + (r.stderr || r.stdout || "").slice(0, 300));
  return exe;
}

// Start the stand-in through the launcher under test; wait for ROOT and GRAND to write their pids.
async function scenario(profileLib, exe) {
  const m = await import(pathToFileURL(profileLib).href);
  const dir = fs.mkdtempSync(path.join(work, "prof-"));
  const proc = m.spawnBrowser({ exe, dir, args: [], options: { stdio: "ignore", windowsHide: true }, job: true });
  proc.on("error", () => {});
  let exited = false; proc.on("exit", () => { exited = true; });
  const read = (n) => { try { return Number(fs.readFileSync(path.join(dir, n), "utf8")); } catch { return 0; } };
  let rootPid = 0, grandPid = 0;
  for (let i = 0; i < 400 && !(rootPid && grandPid); i++) { await sleep(150); rootPid = read("root.pid"); grandPid = read("grand.pid"); }
  return { proc, dir, rootPid, grandPid, get exited() { return exited; } };
}
async function waitGone(pids, ms) { const end = Date.now() + ms; let left = pids.filter(alive); while (left.length && Date.now() < end) { await sleep(300); left = pids.filter(alive); } return left; }
async function folderFree(dir, ms) { const end = Date.now() + ms; for (;;) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); return true; } catch { if (Date.now() > end) return false; await sleep(300); } } }
function cleanup(s) { try { fs.writeFileSync(path.join(s.dir, "stop"), "x"); fs.writeFileSync(path.join(s.dir, "root-exit"), "x"); } catch {} } // the stand-ins end themselves

async function caseE(lib, exe) {
  const s = await scenario(lib, exe);
  if (!s.rootPid || !s.grandPid) { cleanup(s); return { ok: false, detail: "stand-in did not start (no pids written)" }; }
  fs.writeFileSync(path.join(s.dir, "root-exit"), "x"); // ROOT ends by itself: GRAND is an orphan
  const left = await waitGone([s.grandPid], 20000);
  const free = left.length ? false : await folderFree(s.dir, 5000);
  const detail = left.length ? "orphan PID " + left.join(", ") + " is still alive and holds the profile folder " + s.dir + " (ROOT PID " + s.rootPid + " ended)" : (free ? "" : "profile folder still locked");
  cleanup(s); await sleep(500); rm(s.dir);
  return { ok: !left.length && free, detail };
}
async function caseH(lib, exe, label) {
  const s = await scenario(lib, exe);
  if (!s.rootPid || !s.grandPid) { cleanup(s); return { ok: false, detail: "stand-in did not start (no pids written)", s }; }
  s.proc.kill(); // the holder: the pid our own spawn() returned, the one kill
  const left = await waitGone([s.rootPid, s.grandPid], 20000);
  const free = left.length ? false : await folderFree(s.dir, 5000);
  const detail = left.length ? "PID " + left.join(", ") + " still alive after the holder (spawn PID " + s.proc.pid + ") ended" : (free ? "" : "profile folder still locked");
  cleanup(s); await sleep(500); rm(s.dir);
  return { ok: !left.length && free, detail, survivors: left };
}
async function caseJ1(lib, exe) {
  const s = await scenario(lib, exe);
  if (!s.rootPid || !s.grandPid) { cleanup(s); return { ok: false, detail: "stand-in did not start (no pids written)" }; }
  for (let i = 0; i < 100 && !s.proc.job; i++) await sleep(100);
  if (!s.proc.job) { cleanup(s); await sleep(500); rm(s.dir); return { ok: false, detail: "the launcher gave no job (proc.job is empty): the browser is not in a job object" }; }
  const ps = path.join(work, "jobcheck.ps1");
  fs.writeFileSync(ps, JOBCHECK_PS);
  const r = spawnSync(PS, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps, s.proc.job.name, String(s.rootPid), String(s.grandPid), "any:" + process.pid], { encoding: "utf8", timeout: 120000, windowsHide: true });
  const got = Object.fromEntries(r.stdout.split(/\r?\n/).map((l) => l.trim().split("=")).filter((x) => x.length === 2));
  const outer = got[String(process.pid)] === "True";
  const ok = got[String(s.rootPid)] === "True" && got[String(s.grandPid)] === "True" && s.proc.job.browserPid === s.rootPid;
  const detail = "job " + s.proc.job.name + ": ROOT " + got[String(s.rootPid)] + ", GRAND (orphan) " + got[String(s.grandPid)] + ", holder printed ROOT pid " + s.proc.job.browserPid + " (stand-in says " + s.rootPid + "); this test process is itself inside an outer job: " + outer;
  cleanup(s); await sleep(500); rm(s.dir);
  return { ok, detail: ok ? "" : detail, info: detail };
}
async function caseMutant(exe) {
  const mdir = path.join(work, "mutant"); fs.mkdirSync(mdir);
  for (const f of ["lib-browser-profile.mjs", "lib-keep.mjs", "lib-browser-job.mjs"]) fs.copyFileSync(path.join(here, f), path.join(mdir, f));
  const jf = path.join(mdir, "lib-browser-job.mjs");
  const text = fs.readFileSync(jf, "utf8");
  const from = "const int KILL_ON_JOB_CLOSE = 0x20" + "00;";
  if (!text.includes(from)) return { ok: false, detail: "the mutant anchor is not in lib-browser-job.mjs: the flag line changed, fix this test" };
  fs.writeFileSync(jf, text.replace(from, "const int KILL_ON_JOB_CLOSE = 0;"));
  const h = await caseH(path.join(mdir, "lib-browser-profile.mjs"), exe, "mutant");
  return { ok: !h.ok && (h.survivors || []).length > 0, detail: h.ok ? "the mutant (kill-on-close flag removed) was NOT caught: nothing survived the holder's end" : "", info: "survivors with the flag removed: PID " + (h.survivors || []).join(", ") };
}
async function caseJ3(lib) {
  const cm = path.join(path.dirname(lib), "cdp-measure.mjs");
  const m = await import(pathToFileURL(cm).href);
  if (!m.CHROME_PATH) return { ok: false, detail: "BLOCKED: no Chrome or Edge found (set CHROME_PATH)" };
  const b = await m.launchBrowser();
  let pid = null;
  try { const r = await b.send("SystemInfo.getProcessInfo", {}, undefined, 20000); pid = (r.processInfo.find((p) => p.type === "browser") || {}).id ?? null; } catch {}
  if (!b.holderPid) { await b.close(); return { ok: false, detail: "launchBrowser() gives no holderPid: the browser is not started through a job holder" }; }
  process.kill(b.holderPid); // the holder: our own spawn, the one kill
  const left = pid ? await waitGone([pid], 20000) : [];
  let msg = "";
  try { await b.send("Browser.getVersion", {}, undefined, 20000); msg = "no error"; } catch (e) { msg = e.message; }
  await b.close();
  const ok = /job holder/.test(msg) && !left.length && !!pid;
  return { ok, detail: ok ? "" : "message: " + msg + "; browser PID " + pid + (left.length ? " still alive" : " gone"), info: "message: " + msg + "; browser PID " + pid + " gone" };
}

async function main() {
  if (process.platform !== "win32") { console.log("SKIP: job objects exist on Windows only"); return 0; }
  const lib = path.resolve(process.argv[2] || path.join(here, "lib-browser-profile.mjs"));
  const exe = buildStandin();
  console.log("launcher: " + lib);
  const results = [];
  const run = async (name, fn) => { try { const r = await fn(); results.push({ name, ...r }); } catch (e) { results.push({ name, ok: false, detail: "test error: " + e.message }); } };
  await run("e: an orphan holding the profile folder ends within 20 s after its parent ended, and the folder can be removed", () => caseE(lib, exe));
  await run("j1: the browser and its orphan child are in the job (IsProcessInJob)", () => caseJ1(lib, exe));
  await run("h: when the holder ends early the browser and its child end with it (safe side)", () => caseH(lib, exe));
  await run("m: mutant, kill-on-close flag removed: the orphan survives the holder, so the check catches it", () => caseMutant(exe));
  await run("j3: real browser, holder ended early: the run says the job holder ended and the browser is gone", () => caseJ3(lib));
  rm(work);
  for (const r of results) console.log((r.ok ? "ok " : "FAIL ") + r.name + (r.ok ? (r.info ? "  [" + r.info + "]" : "") : "  " + r.detail));
  const bad = results.filter((r) => !r.ok).length;
  console.log(bad ? "FAILED: " + bad + " of " + results.length : "OK: " + results.length + " of " + results.length);
  return bad ? 1 : 0;
}
main().then((c) => process.exit(c), (e) => { console.log("FAILED: " + e.message); process.exit(1); });
