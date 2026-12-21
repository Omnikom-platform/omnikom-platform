// Shared parts of the small per-script tests (test-bing-refusal, test-crux, test-importers, test-city-centres): a local fake server, a script
// runner with an empty home folder and the network guard, and the watched-fail mutant loop in the pattern of test-psi.mjs.
// Nothing here talks to a network: the fake servers listen on 127.0.0.1 and netguard-import.mjs refuses every non-local request.
import "./netguard-import.mjs";   // TEST-PRELOAD: a kit test run by hand is guarded too (no outside program, no US-exit or debug-Edge socket, no internet)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";

// handler(req{url,method,headers,body}) -> { status?, body (object -> JSON, string -> as is), headers?, hang? }
export async function serve(handler) {
  const reqs = [], sockets = new Set();
  const server = http.createServer(async (req, res) => {
    let body = ""; await new Promise((done) => { req.on("data", (d) => (body += d)); req.on("end", done); });
    const r = { url: req.url, method: req.method, headers: req.headers, body, t: Date.now() };
    reqs.push(r);
    const a = (await handler(r, reqs)) || { status: 404, body: {} };
    if (a.hang) return;
    res.statusCode = a.status || 200;
    for (const [k, v] of Object.entries(a.headers || {})) res.setHeader(k, v);
    if (!a.headers?.["content-type"]) res.setHeader("content-type", typeof a.body === "string" ? "text/plain" : "application/json");
    res.end(typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {}));
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, reqs, close: () => { for (const s of sockets) s.destroy(); server.close(); } };
}

// run a script of `dir` with the network guard; env keys listed in `clear` are removed unless the scenario sets them
export function runner(dir, home, netLog, clear = []) {
  return (file, argv, { env = {}, timeout = 60000 } = {}) => new Promise((resolve) => {
    const e = { ...process.env, USERPROFILE: home, HOME: home, NODE_OPTIONS: "", PEWP_NETGUARD_LOG: netLog, ...env };
    for (const k of clear) if (!(k in env)) delete e[k];
    const win = process.platform === "win32";
    const c = spawn(process.execPath, ["--import", pathToFileURL(path.join(dir, "netguard-import.mjs")).href, path.join(dir, file), ...argv], { stdio: ["ignore", "pipe", "pipe"], env: e, windowsHide: true, detached: !win });
    let so = "", se = "", done = false;
    c.stdout.on("data", (d) => (so += d)); c.stderr.on("data", (d) => (se += d));
    // A grandchild that holds the pipe keeps "close" from firing (test-ledger hung 3 h, 2026-11-27): at the timeout stop the whole tree,
    // and end on "exit" plus a short drain when "close" does not come.
    const stopTree = () => { if (win) spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], { stdio: "ignore", windowsHide: true, timeout: 15000 }); else try { process.kill(-c.pid, "SIGKILL"); } catch { c.kill("SIGKILL"); } };
    const timer = setTimeout(() => { se += "TIMED OUT"; stopTree(); }, timeout);
    const end = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, so, se, out: so + se }); };
    c.on("close", end);
    c.on("exit", (code) => setTimeout(() => end(code), 1000));
  });
}

export const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)])) : []);
export const J = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
export const W = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
export const mkTmp = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `pewp-${label}-`));
// A folder in %TEMP% that the process removes when it ends (normal end, process.exit or a thrown error). Only the folders made here.
const testTmps = new Set();
export function testTmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  if (!testTmps.size) process.on("exit", () => { for (const x of testTmps) try { fs.rmSync(x, { recursive: true, force: true, maxRetries: 5 }); } catch {} });
  testTmps.add(d);
  return d;
}
export const rmTmp =(d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
export const checker = (results) => (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });

// One seeded fault, one process (2026-12-04: four board tests reached the 256 MB limit on GitHub; every fault loaded a fresh copy of the scripts
// into the one test process, and a loaded module is never unloaded). The child is this same test started again with its own arguments plus
// --mutant-child <index in MUTANTS> <the patched copy>: it runs scenarios(copy, fault) and writes [{ name, ok }] to <copy>.result.json.
function runMutant(index, sdir) {
  const c = spawnSync(process.execPath, [...process.execArgv, process.argv[1], ...process.argv.slice(2), "--mutant-child", String(index), sdir], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true, timeout: 30 * 60000 });
  try { return J(sdir + ".result.json"); } catch { return [{ name: `crashed: the fault's process ended with exit ${c.status}${c.signal ? ", " + c.signal : ""}${c.error ? ", " + c.error.message : ""} and no result`, ok: false }]; }
}

// A patch's file is relative to the mutant copy's scripts/ folder and may be "../pipeline.json", "../rules/<file>" or "../schemas/<file>" (the copies beside scripts/);
// a file that leaves the copy, or an absolute path, is refused with "patch file <file> leaves the mutant copy" and counted FAIL.
// The test's main: runs `scenarios(dir)` on the real tree, prints PASS/FAIL, then every mutant (a patch applied to a copy of the scripts folder
// that must turn the named assertions red). Returns the exit code. label: "BING REFUSAL" etc. With --json the LAST line is one JSON object:
// { suite, ok, assertions: { total, failed }, mutants: { ran, caught, failed } | null, wallMs }.
export async function main({ label, scenarios, MUTANTS, scriptsDir, argv }) {
  process.env.PEWP_PROFILE_INPUTS ??= path.join(scriptsDir, "..", "schemas", "profile-inputs.json"); // intake.mjs reads the profile input list; mutant copies of the scripts folder have no schemas folder beside them
  // work-browser.mjs imports ../collector/src/exits.mjs and a mutant copy of scripts/ has no collector/ beside it: PEWP_EXITS names the real file (the seam work-browser.mjs reads), for every test at once
  { const exitsFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "collector", "src", "exits.mjs"); if (!process.env.PEWP_EXITS && fs.existsSync(exitsFile)) process.env.PEWP_EXITS = exitsFile; }
  const opt = (k, d = null) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  // --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): count each patch's "from" in its file, exactly the loop below, and start no scenario and no mutant
  if (argv.includes("--targets-only")) {
    let missing = 0, n = 0;
    for (const mu of MUTANTS.filter(() => true)) { // filter skips an empty slot, as the real loop below does
      n++;
      for (const p of mu.patches) {
        let src = ""; try { src = fs.readFileSync(path.join(scriptsDir, p.file), "utf8"); } catch { /* counted as 0 times */ }
        const count = p.from instanceof RegExp ? (src.match(new RegExp(p.from.source, p.from.flags.replace("g", "") + "g")) || []).length : src.split(p.from).length - 1;
        if (count !== 1) { missing++; console.log(`MUTANT TARGET MISSING: ${mu.name} (${path.basename(process.argv[1])}): ${p.file} found ${count} times`); break; }
      }
    }
    console.log(`TARGETS-ONLY ${path.basename(process.argv[1])}: ${n} mutants, ${missing} missing`);
    return missing ? 1 : 0;
  }
  const mc = argv.indexOf("--mutant-child");
  if (mc >= 0) {
    let res;
    try { res = await scenarios(argv[mc + 2], MUTANTS[Number(argv[mc + 1])]); } catch (e) { res = [{ name: `crashed: ${e.message}`, ok: false }]; }
    fs.writeFileSync(argv[mc + 2] + ".result.json", JSON.stringify(res.map((r) => ({ name: r.name, ok: !!r.ok }))));
    return 0;
  }
  const t0 = Date.now();
  const out = await scenarios(scriptsDir);
  for (const r of out) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.ok ? "" : `\n     ${r.detail}`}`);
  let failed = out.filter((r) => !r.ok).length; const mainFailed = failed; let caught = 0, ran = 0;
  console.log(failed ? `${label} TEST FAIL: ${failed} of ${out.length}` : `${label} TEST PASS: ${out.length} of ${out.length}`);
  if (!failed && !argv.includes("--no-mutants")) {
    console.log("\nWatched-fail mutants (each must turn the named assertions red; the unmutated tree is green above):");
    // a skill folder (pipeline.json beside scripts/) must hold playbooks/ and schemas/ for its mutant copies: checked before any copy is made, so a missing one leaves no copy behind; factory/advisor's folders hold neither and copy neither
    if (fs.existsSync(path.join(scriptsDir, "..", "pipeline.json"))) for (const n of ["playbooks", "schemas"]) { const src = path.join(scriptsDir, "..", n); if (!fs.existsSync(src)) throw new Error(`the mutant copy needs the ${n} folder, not found: ${src}`); }
    for (const mu of MUTANTS.filter((m) => !opt("--mutant") || m.name.includes(opt("--mutant")))) {
      ran++;
      const mdir = mkTmp("mutant"), sdir = path.join(mdir, "scripts");
      for (let t = 0; ; t++) { try { fs.mkdirSync(sdir, { recursive: true }); fs.cpSync(scriptsDir, sdir, { recursive: true }); break; } catch (e) { if (t >= 4) throw e; } }
      // research-lib reads ../rules (the intent ruleset): a copy of scripts/ alone cannot run the board, so the sibling rules/ comes with it
      { const rsrc = path.join(scriptsDir, "..", "rules"); if (fs.existsSync(rsrc)) fs.cpSync(rsrc, path.join(mdir, "rules"), { recursive: true }); }
      // playbooks/ comes with it too (2026-12-11): a test that reads a playbook (verify-ai's row filter) fails in every copy otherwise, so its mutants prove nothing; read-only source (a skill without it fails above, with its path)
      { const bsrc = path.join(scriptsDir, "..", "playbooks"); if (fs.existsSync(bsrc)) fs.cpSync(bsrc, path.join(mdir, "playbooks"), { recursive: true }); }
      // schemas/ too (HEAD 2026-12-11 23:21): verify-ai reads schemas/models.json from the copy's skill folder; same rule
      { const ssrc = path.join(scriptsDir, "..", "schemas"); if (fs.existsSync(ssrc)) fs.cpSync(ssrc, path.join(mdir, "schemas"), { recursive: true }); }
      // collector/src too (JOIN6 2026-12-12): local-grid.mjs imports ../collector/src/mapsList.mjs; without it every mutant of test-step-contracts crashed on ENOENT. Only src, never collector/node_modules
      { const csrc = path.join(scriptsDir, "..", "collector", "src"); if (fs.existsSync(csrc)) fs.cpSync(csrc, path.join(mdir, "collector", "src"), { recursive: true }); }
      { const psrc = path.join(scriptsDir, "..", "pipeline.json"); if (fs.existsSync(psrc)) fs.copyFileSync(psrc, path.join(mdir, "pipeline.json")); } // the manifest sits beside scripts/: a test that reads it needs it in the copy
      // lib-position.mjs imports ../schemas/engine-parts.json (a JSON import, no disk read at run time): the copy carries the schemas/ folder beside it
      { const ssrc = path.join(scriptsDir, "..", "schemas"); if (fs.existsSync(ssrc)) fs.cpSync(ssrc, path.join(mdir, "schemas"), { recursive: true }); }
      let applied = true;
      for (const p of mu.patches) {
        // a patch file is a path inside the mutant copy: scripts/ files, or ../pipeline.json, ../rules/..., ../schemas/... beside it; one that leaves the copy is refused
        const target = path.resolve(sdir, p.file), rel = path.relative(mdir, target);
        if (path.isAbsolute(p.file) || rel.startsWith("..") || path.isAbsolute(rel)) { console.log(`FAIL mutant "${mu.name}": patch file ${p.file} leaves the mutant copy`); failed++; applied = false; break; }
        const src = fs.readFileSync(target, "utf8"), count = src.split(p.from).length - 1;
        if (count !== 1) { console.log(`FAIL mutant "${mu.name}": patch target found ${count} times in ${p.file} (the patch did not apply)`); failed++; applied = false; break; }
        fs.writeFileSync(target, src.replace(p.from, () => p.to));
      }
      if (!applied) { rmTmp(mdir); continue; }
      const res = runMutant(MUTANTS.indexOf(mu), sdir);
      const red = res.filter((r) => !r.ok);
      const missing = mu.expect.filter((re) => !red.some((r) => re.test(r.name)));
      const ok = red.length > 0 && !missing.length;
      if (ok) caught++; else failed++;
      console.log(`${ok ? "RED (caught)" : "FAIL (survived)"} ${mu.name}: ${red.length} assertion(s) red${red.length ? ` e.g. "${red[0].name.slice(0, 80)}"` : ""}${missing.length ? `; expected red but green: ${missing.map(String).join(" ")}` : ""}`);
      rmTmp(mdir);
    }
    console.log(failed ? `MUTANTS FAIL: ${caught} of ${ran} caught` : `MUTANTS PASS: ${caught} of ${ran} caught`);
  }
  if (argv.includes("--json")) console.log(JSON.stringify({ suite: label.toLowerCase().replace(/ /g, "-"), ok: !failed, assertions: { total: out.length, failed: mainFailed }, mutants: ran ? { ran, caught, failed: ran - caught } : null, wallMs: Date.now() - t0 }));
  await new Promise((r) => process.stdout.write("", r)); // a pipe is asynchronous on Linux: let the JSON line leave before the caller's process.exit
  return failed ? 1 : 0;
}

// merge.mjs fails an audit whose slices have no complete verdict file (AB-17). A test whose fake repo only wants merge's other outputs gives every slice
// of its .checks/plan.json a complete one: every rule id of the real checklist, N/A with a reason. Call it after writing plan.json.
export function writeVerdicts(root) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "checklist");
  const ids = fs.readdirSync(dir).filter((x) => x.endsWith(".md") && x !== "INDEX.md").flatMap((n) => fs.readFileSync(path.join(dir, n), "utf8").split(/\r?\n/).map((l) => /^- ([A-Z][A-Z0-9]{1,4}-\d{3}) (?:P0|P1|P2|W)/.exec(l)?.[1]).filter(Boolean));
  const plan = J(path.join(root, ".checks", "plan.json"));
  for (const s of plan.slices) W(path.join(root, ".checks", "verdicts", s.id + ".tsv"), ids.map((id) => id + "\tN/A\tfixture: no such code").join("\n") + "\n");
}

// ---- Chrome leftovers (UNIFY fix-sl 2026-12-21): a test that drives a real headless Chrome proves none is left when it ends ----
// A Chrome of this skill carries --user-data-dir=<tmp>/pewp-chrome-*. chromeState() lists, at the start, the pids whose command line holds that marker and the
// profile folders already there; chromeLeftover(before) waits up to waitMs for what is NEW to go and returns { pids, dirs } still there (both empty = nothing left).
// Windows lists through PowerShell (Get-CimInstance; the test names powershell in PEWP_GUARD_ALLOW, the Chrome job holder starts it too); POSIX reads /proc, no child at all.
const CHROME_MARK = "pewp-chrome-";
function chromePids() {
  if (process.platform === "win32") {
    const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.ProcessId -ne $PID -and $_.CommandLine.Contains($env:PEWP_LEFTOVER_MARK) } | Select -Expand ProcessId";
    const r = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PEWP_LEFTOVER_MARK: CHROME_MARK } });
    if (r.error || r.status !== 0) throw new Error("chrome process listing failed: " + (r.error ? r.error.message : "exit " + r.status + " " + String(r.stderr || "").slice(0, 200)));
    return r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  }
  return fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n) && Number(n) !== process.pid).filter((n) => { try { return fs.readFileSync("/proc/" + n + "/cmdline", "utf8").includes(CHROME_MARK); } catch { return false; } }).map(Number);
}
const chromeDirs = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith(CHROME_MARK));
export const chromeState = () => ({ pids: chromePids(), dirs: chromeDirs() });
export async function chromeLeftover(before, waitMs = 20000) {
  const t0 = Date.now();
  for (;;) {
    const pids = chromePids().filter((p) => !before.pids.includes(p)), dirs = chromeDirs().filter((d) => !before.dirs.includes(d));
    if ((!pids.length && !dirs.length) || Date.now() - t0 > waitMs) return { pids, dirs };
    await new Promise((r) => setTimeout(r, 500));
  }
}
