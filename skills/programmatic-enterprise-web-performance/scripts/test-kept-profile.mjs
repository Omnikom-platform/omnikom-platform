#!/usr/bin/env node
// Usage: node test-kept-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// PROFILE (owner HEAD 2026-12-12 02:21): every Google read on an exit uses that exit's own kept profile (omnikom-chrome-<exit>), one Edge at a time per profile
// under a lock file, at least 120 s (+0-30 s) between reads on one exit, a worn mark after two held walls, and job-line fields profile= and gap=.
// No network, no Edge, no client data: a stub spawn (a loopback server), a fake clock, a temp LOCALAPPDATA with invented files.
// A mutant copy of scripts/ has no collector/: a mutant patches a temp copy of collector/src (file, from, to).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SRC = process.env.PEWP_SRC || path.resolve(here, "..", "collector", "src");
const PORT = { us: 1081, us2: 1082, us3: 1083 };
const WALL = { result: "BLOCK", status: 429, wall: "throttled", wallText: "x" };
const job = (query, egress) => ({ type: "serp", s: { query, canonical: query + ",X" }, city: "Austin", egress });

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("keptprofile");
  const savedLocal = process.env.LOCALAPPDATA;
  const servers = [];
  try {
    let src = SRC;
    if (mu?.srcPatch) {
      src = path.join(tmp, "collector", "src");
      fs.cpSync(SRC, src, { recursive: true });
      fs.symlinkSync(path.resolve(SRC, "..", "..", "scripts"), path.join(tmp, "scripts"), "junction");
      for (const p of [].concat(mu.srcPatch)) {
        const f = path.join(src, p.file), text = fs.readFileSync(f, "utf8");
        if (text.split(p.from).length - 1 !== 1) throw new Error("srcPatch target not found exactly once: " + p.from.slice(0, 40));
        fs.writeFileSync(f, text.replace(p.from, () => p.to));
      }
    }
    const stamp = "?" + Math.random();
    const R = await import(pathToFileURL(path.join(src, "us-browser-reader.mjs")).href + stamp);
    const S2 = await import(pathToFileURL(path.join(src, "stage2.mjs")).href + stamp);
    const lim = (p, ms = 20000) => Promise.race([p, new Promise((res) => setTimeout(() => res("HUNG"), ms))]);
    const safe = (p) => lim(p.catch((e) => ({ err: String(e.message) })));   // a read that throws turns its checks red, never a crash of the case (m1, m2)

    // one rig per case: a temp LOCALAPPDATA, a stub spawn that records every launch, a stub CDP
    // season: the invented stand-in of the seasoned omnikom-chrome-us (PROFILE-WARM makes the real one); K0 runs without it
    function rig({ season = true } = {}) {
      const local = fs.mkdtempSync(path.join(tmp, "local-"));
      process.env.LOCALAPPDATA = local;
      // PROFILE-WARM: a warm profile per exit (omnikom-chrome-<exit>-a with profile.json state warm); season:false makes none, so a read is refused
      const warmDir = (e) => path.join(local, "omnikom-chrome-" + e + "-a");
      if (season) for (const e of ["us", "us2", "us3"]) { fs.mkdirSync(warmDir(e), { recursive: true }); fs.writeFileSync(path.join(warmDir(e), "profile.json"), JSON.stringify({ state: "warm", exit: e })); }
      const launches = [], events = [], kills = [];
      const spawn = (_exe, args) => {
        const dirArg = args.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
        launches.push({ dir: dirArg, localState: fs.existsSync(path.join(dirArg, "Local State")), stalePort: fs.existsSync(path.join(dirArg, "DevToolsActivePort")) });
        events.push("spawn:" + path.basename(dirArg));
        const srv = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ webSocketDebuggerUrl: "ws://127.0.0.1:" + srv.address().port + "/devtools/browser/x" })); });
        servers.push(srv);
        srv.listen(0, "127.0.0.1", () => fs.writeFileSync(path.join(dirArg, "DevToolsActivePort"), srv.address().port + "\n/devtools/browser/x"));
        return { pid: 777, kill() {} };
      };
      const cdpConn = (url) => ({ url, ready: Promise.resolve(), send: async (m) => (m === "Target.createTarget" ? { targetId: "T1" } : {}), on() { return () => {}; }, close() {} });
      const deps = { cleanupWaitMs: 0, pollMs: 20, spawn, cdpConn, exitIsUS: async () => ({ ok: true }), killByProfile() { events.push("namekill"); }, taskkill(pid) { events.push("kill"); kills.push(pid); }, sleep: async () => { await new Promise((r) => setImmediate(r)); }, alive: () => true };
      const read = (exit, work, extra = {}) => R.withEdge({ socksPort: PORT[exit], profileDir: warmDir(exit), deps: { ...deps, ...extra.deps }, ...extra.opts }, work || (async (_c, info) => info));
      return { launches, events, kills, deps, read, kept: warmDir, local };
    }

    // K0 (OWNER 03:21 via HEAD 03:27): no Google read ever runs on a fresh profile: with no warm profile, a read throws before any spawn and makes no folder
    {
      const r = rig({ season: false });
      const o1 = await lim(r.read("us").then(() => "READ", (e) => String(e.message)));
      const o2 = await lim(r.read("us2").then(() => "READ", (e) => String(e.message)));
      check("K0: with no warm profile, a read on us or us2 throws before any spawn, makes no profile folder and frees the lock", /not marked warm/.test(o1) && /not marked warm/.test(o2) && r.launches.length === 0 && !fs.existsSync(r.kept("us")) && !fs.existsSync(r.kept("us2")) && !fs.existsSync(r.kept("us") + ".lock") && !fs.existsSync(r.kept("us2") + ".lock"), JSON.stringify({ o1, o2, spawns: r.launches.length, us: fs.existsSync(r.kept("us")), us2: fs.existsSync(r.kept("us2")) }));
    }
    // PIN (UNIFY slow tests): the tests skip the launcher's real waits by seam (cleanupWaitMs, pollMs); the LIVE defaults stay a 400 ms poll of the DevTools port and a 1200 ms wait after the cleanup. The seams are set back to undefined here.
    {
      const r = rig(), rec = [], st = globalThis.setTimeout;
      globalThis.setTimeout = (f, ms, ...a) => (ms >= 100 && ms < 5000 ? (rec.push(ms), st(f, 0, ...a)) : st(f, ms, ...a));
      try { await r.read("us", undefined, { deps: { cleanupWaitMs: undefined, pollMs: undefined } }); } catch { /* only the timers matter */ } finally { globalThis.setTimeout = st; }
      check("PIN: withEdge's live waits are still a 400 ms port poll and a 1200 ms cleanup wait (no seam passed)", rec.includes(400) && rec.includes(1200), JSON.stringify(rec));
    }
    // K1 / K2: the same dir for two reads on one exit, a different dir per exit, and nothing removes it
    {
      const r = rig();
      const i1 = await safe(r.read("us")); const i2 = await safe(r.read("us")); const i3 = await safe(r.read("us2"));
      const [d1, d2, d3] = r.launches.map((l) => l.dir);
      check("K1: two reads on one exit get the same --user-data-dir (omnikom-chrome-us-a); two exits get different dirs", r.launches.length === 3 && d1 === d2 && path.basename(d1) === "omnikom-chrome-us-a" && d3 !== d1 && path.basename(d3) === "omnikom-chrome-us2-a", JSON.stringify({ n: r.launches.length, dirs: r.launches.map((l) => l.dir) }));
      check("K2: nothing removes a kept dir after a read (the dir and its profile.json are still there)", fs.existsSync(r.kept("us")) && fs.existsSync(path.join(r.kept("us"), "profile.json")) && fs.existsSync(r.kept("us2")), JSON.stringify({ us: fs.existsSync(r.kept("us")), us2: fs.existsSync(r.kept("us2")) }));
      check("K2b: every read runs on a kept profile (the seasoned us folder or its copy): profile=kept, never new", [i1, i2, i3].every((i) => i && i.profile === "kept"), JSON.stringify({ i1: i1 && i1.profile, i2: i2 && i2.profile, i3: i3 && i3.profile }));
    }
    // K3: never shared: a dir that names another exit is refused before any spawn
    {
      const r = rig();
      fs.writeFileSync(path.join(r.kept("us2"), "profile.json"), JSON.stringify({ state: "warm", exit: "us" }));
      const out = await lim(r.read("us2").then(() => "READ", (e) => String(e.message)));
      check("K3: a launch whose exit differs from the profile's recorded exit fails before spawn", /belongs to exit us/.test(String(out)) && r.launches.length === 0, JSON.stringify({ out, spawns: r.launches.length }));
    }
    // K4: Local State is seeded before the launch on a warm profile that has none
    {
      const r = rig();
      await safe(r.read("us"));
      fs.rmSync(path.join(r.kept("us"), "Local State"), { force: true });
      await safe(r.read("us"));
      check("K4: Local State exists before the fake spawn is called, on the first launch and on a launch whose profile lost it", r.launches[0]?.localState === true && r.launches[1]?.localState === true, JSON.stringify(r.launches.map((x) => x.localState)));
    }
    // K5 (PROFILE-WARM J3): prepareExitProfile no longer copies the old seasoned folder: no omnikom-chrome-<exit> folder is made, the reads use the warm pool's -a and -b
    {
      const local = fs.mkdtempSync(path.join(tmp, "copy-")), srcDir = path.join(local, "omnikom-chrome-us");
      fs.mkdirSync(path.join(srcDir, "Default", "Cache"), { recursive: true });
      fs.writeFileSync(path.join(srcDir, "Default", "Preferences"), "{\"seasoned\":1}");
      const info = await safe(Promise.resolve().then(() => R.prepareExitProfile("us2", local)));
      const d = path.join(local, "omnikom-chrome-us2");
      check("K5: prepareExitProfile copies nothing: no omnikom-chrome-us2 folder exists after it, and the seasoned folder is as it was", !fs.existsSync(d) && fs.existsSync(path.join(srcDir, "Default", "Preferences")) && !(info && info.profile === "kept"), JSON.stringify({ info, made: fs.existsSync(d), names: fs.readdirSync(local) }));
    }
    // K11 (J3, from J5's pick): both warm profiles in use -> pick says { waitMs, exit }; withWarmEdge waits in a bounded loop, then fails plainly; a later free profile is used
    {
      let sleeps = 0, picks = 0, spawns = 0;
      const busyPool = { pickAny: async () => { picks++; return { waitMs: 5000, exit: "us" }; }, pick: async () => { picks++; return { waitMs: 5000, exit: "us" }; }, onHeldWall: async () => {}, onClean() {} };
      const sleep = async () => { if (++sleeps > 2000) throw new Error("ENDLESS: more than 2000 waits"); };
      const e = await safe(R.withWarmEdge({ deps: { spawn: () => { spawns++; throw new Error("no spawn"); } } }, async () => "ran", { pool: busyPool, sleep }));
      check("K11: a pool that always answers waitMs makes withWarmEdge fail plainly after a bounded number of waits (no spawn, not ProfileNotWarm)", e && e.err && !/ENDLESS/.test(e.err) && !/no warm profile: run/.test(e.err) && /waiting for a warm profile/.test(e.err) && sleeps > 0 && sleeps <= 2000 && spawns === 0, JSON.stringify({ err: e && e.err, sleeps, picks, spawns }));
      let n = 0, released = 0, dirs = [];
      const dir = path.join(fs.mkdtempSync(path.join(tmp, "k11-")), "omnikom-chrome-us-a"); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify({ state: "warm", exit: "us" }));
      const freeAns = async () => (++n <= 2 ? { waitMs: 5000, exit: "us" } : { name: "omnikom-chrome-us-a", dir, release: async () => { released++; } });
      const freePool = { pick: freeAns, pickAny: freeAns, onHeldWall: async () => {}, onClean() {} };
      let s2 = 0;
      const e2 = await safe(R.withWarmEdge({ deps: { spawn: () => { spawns++; throw new Error("no spawn"); }, exitIsUS: async () => ({ ok: true }) } }, async () => "ran", { pool: freePool, sleep: async () => { s2++; } }));
      check("K11b: two waitMs answers then a lease: two waits, then the profile is used and released", s2 === 2 && released === 1 && spawns >= 1, JSON.stringify({ s2, released, spawns, err: e2 && e2.err }));
    }
    // K6: a stale DevToolsActivePort from an earlier launch is not used
    {
      const r = rig();
      fs.writeFileSync(path.join(r.kept("us"), "DevToolsActivePort"), "9\n/devtools/browser/stale");
      const out = await safe(r.read("us", async (c) => c.url));
      check("K6: a stale DevToolsActivePort is gone at the launch, and the read uses the port the new launch wrote", r.launches.length === 1 && r.launches[0].stalePort === false && typeof out === "string" && !/:9\//.test(out), JSON.stringify({ stale: r.launches[0] && r.launches[0].stalePort, out }));
    }
    // K7: no read of a cookie file in the changed code
    {
      const files = ["us-browser-reader.mjs", "kept-profile.mjs"].filter((f) => fs.existsSync(path.join(src, f)));
      const hits = files.filter((f) => /cookie/i.test(fs.readFileSync(path.join(src, f), "utf8")));
      check("K7: the reader and the kept-profile module never name a cookie file", files.length === 2 && hits.length === 0, JSON.stringify({ files, hits }));
    }
    // K10 (KILL RULE): cleanup ends only the pid its own spawn returned, through the taskkill seam; never a name-match kill, never a real taskkill
    {
      const r = rig();
      await safe(r.read("us")); await safe(r.read("us2"));
      check("K10: cleanup never calls a name-match kill", !r.events.includes("namekill"), JSON.stringify(r.events));
      check("K10b: cleanup's taskkill goes to the recorded seam once per read with the pid of the fake spawn (777), so no real taskkill runs", r.kills.length === 2 && r.kills.every((p) => p === 777), JSON.stringify(r.kills));
    }
    // K8, K8b, K8c, K9, K9b (the lock file, stale and live locks) moved to the warm pool: test-warm-pool.mjs holds them (PROFILE-WARM)

    // S7 (HEAD 04:23): the copies for the other exits are taken at the start of the run, before the first browser job: a wall on us never passes into a copy
    {
      const r = rig(); const order = [];
      fs.mkdirSync(path.join(r.local, "omnikom-chrome-us", "Default"), { recursive: true }); fs.writeFileSync(path.join(r.local, "omnikom-chrome-us", "Default", "Preferences"), "{\"invented\":1}");   // the invented seasoned folder the copies are taken from
      const dirsAt = () => ["us2", "us3"].map((e) => fs.existsSync(path.join(process.env.LOCALAPPDATA, "omnikom-chrome-" + e)));   // J3: an old-style copy folder of that exit
      const out = await lim(S2.runStage2({ jobs: [job("a", "us"), job("b", "us2"), job("c", "us3")], concurrency: 1, exits: ["us", "us2", "us3"], minGapMs: 0, jobTimeoutMs: 600000, swap: (fn, e) => fn(e), log: (l) => { if (/^profile prepare/.test(l)) order.push(l); },
        prepareExit: (e) => { order.push("prepare:" + e); return R.prepareExitProfile(e); },
        browserJob: async (j) => { order.push("job:" + j.s.query + ":" + dirsAt().join("/")); return { result: "PASS", status: 200, edgePid: 1, profile: "kept" }; } }).catch((x) => "ERR " + x.message));
      const firstJob = order.find((o) => /^job:/.test(o)) || "";
      const lastPrep = order.map((o, i) => (/^prepare:/.test(o) ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
      check("S7: in a run over us, us2 and us3 stage 2 prepares each exit before the first browser job and makes no old omnikom-chrome-<exit> copy (none exists when job a runs)", out !== "HUNG" && !/^ERR/.test(String(out)) && firstJob === "job:a:false/false" && lastPrep >= 0 && lastPrep < order.indexOf(firstJob), JSON.stringify({ out: typeof out === "string" ? out : "ok", order }));
      const cs = fs.readFileSync(path.join(src, "collect.mjs"), "utf8");
      check("S7c: collect passes a minGapMs seam to stage 2 and its default is the 120 s of stage 2 (production unchanged)", /minGapMs = MIN_GAP_MS[,}]/.test(cs) && /runStage2\(\{[^\n]*\bminGapMs,/.test(cs) && S2.MIN_GAP_MS === 120000, "collect.mjs options and runStage2 call");
      check("S7b: collect hands stage 2 the prepare seam of the reader", /runStage2\(\{[^\n]*prepareExit: src\.prepareExit/.test(cs), "collect.mjs runStage2 call");
    }

    // ---- stage 2: the gap, the busy exit, the worn mark ----
    const clock = () => { const c = { t: 0 }; const sleep = async (ms) => { const target = c.t + ms; await Promise.resolve(); c.t = Math.max(c.t, target); }; return { c, now: () => c.t, sleep }; };
    async function stage(jobs, behave, { exits, concurrency } = {}) {
      const { c, now, sleep } = clock(), lines = [], starts = [], ends = [], cur = {}; let overlap = 0; const seen = {};
      const pace = await import(pathToFileURL(path.join(dir, "lib-pace.mjs")).href + stamp);
      const rest = pace.makeExitRest({ now });
      const out = await lim(S2.runStage2({ jobs, concurrency: concurrency || jobs.length, rest, now, sleep, exits, jitterMs: () => 0, jobTimeoutMs: 600000, swap: (fn, e) => fn(e), log: (l) => lines.push(l),
        browserJob: async (j) => { const e = j.egress; seen[e] = (seen[e] || 0) + 1; cur[e] = (cur[e] || 0) + 1; if (cur[e] > 1) overlap++; starts.push({ e, q: j.s.query, at: c.t }); for (let i = 0; i < 4; i++) await Promise.resolve(); c.t += 5000; ends.push({ e, q: j.s.query, at: c.t }); cur[e]--; const w = behave ? behave(j, seen[e]) : false; return w ? WALL : { result: "PASS", status: 200, edgePid: 1, profile: "kept" }; } }).catch((x) => "ERR " + x.message));
      return { out, lines, starts, ends, overlap, c, rest };
    }
    // G1: the gap
    {
      const g = await stage([job("a", "us"), job("b", "us")], null, { exits: ["us"] });
      const second = g.starts.find((s) => s.q === "b"), firstEnd = g.ends.find((s) => s.q === "a");
      const lb = g.lines.find((l) => /^job serp "b" /.test(l)) || "", la = g.lines.find((l) => /^job serp "a" /.test(l)) || "";
      check("G1: the next read on one exit starts at least 120 s after the last one ended (fake clock)", g.out !== "HUNG" && second && firstEnd && second.at - firstEnd.at >= 120000, JSON.stringify({ starts: g.starts, ends: g.ends }));
      check("G1b: the job line carries profile=kept and gap=<s> (gap=- for the first read on the exit)", / gap=- /.test(la + " ") && / gap=120 /.test(lb + " ") && / profile=kept /.test(lb + " "), la + " || " + lb);
    }
    // G2: a busy exit is never handed a read
    {
      const g = await stage([job("a", "us"), job("b", "us"), job("c", "us"), job("d", "us2")], (j, n) => j.s.query === "a", { exits: ["us", "us2"] });
      check("G2: no exit runs two reads at once (a held wall rests us, its jobs go to a free exit or wait)", g.out !== "HUNG" && g.overlap === 0, JSON.stringify({ overlap: g.overlap, starts: g.starts }));
    }
    // G3: worn after two held walls on one exit
    {
      const g = await stage([job("a", "us3"), job("b", "us3"), job("c", "us3")], () => true, { exits: ["us3"], concurrency: 1 });
      const worn = g.lines.filter((l) => /profile=worn/.test(l));
      const wallsOn3 = g.starts.filter((s) => s.e === "us3").length;
      check("G3: two held walls on one exit give exactly one profile=worn line naming the exit, re-warmed by PROFILE-WARM (no line to HEAD)", g.out !== "HUNG" && worn.length === 1 && /profile=worn us3 .*re-warm by PROFILE-WARM/.test(worn[0]) && !/line to HEAD/.test(worn[0]), JSON.stringify({ worn, wallsOn3 }));
      const bEnd = g.ends.find((s) => s.q === "b"), cStart = g.starts.find((s) => s.q === "c");
      const lb = g.lines.find((l) => /^job serp "b" /.test(l)) || "";
      check("G3b: the worn exit rests (rest=4m on its second held wall; its next read waits that long); nothing re-seeds it", /BLOCKED: WALL_HELD us3 rest=4m/.test(lb) && bEnd && cStart && cStart.at - bEnd.at >= 240000 && wallsOn3 === 3, JSON.stringify({ lb, starts: g.starts }));
    }
  } finally {
    process.env.LOCALAPPDATA = savedLocal;
    for (const s of servers) { try { s.close(); } catch {} }
    const link = path.join(tmp, "scripts");
    try { if (fs.lstatSync(link).isSymbolicLink()) { try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); } } } catch {}
    rmTmp(tmp);
  }
  return results;
}

const MUTANTS = [
  { name: "m1: a fresh dir per launch", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "const profileDir = given, profile = 'kept';", to: "const profileDir = (fs.mkdirSync(given + '-' + Math.random().toString(36).slice(2), { recursive: true }), given + '-' + Math.random().toString(36).slice(2)), profile = 'kept';" }, expect: [/^K1:/] },
  { name: "m2: the kept dir is removed after a read", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "if (proc.pid) { try { killTree(proc.pid); } catch {} }", to: "if (proc.pid) { try { killTree(proc.pid); } catch {} } try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}" }, expect: [/^K2:/] },
  { name: "m3: a read is handed to a busy exit", patches: [], srcPatch: { file: "stage2.mjs", from: "if (!held.has(e)) {", to: "if (true) {" }, expect: [/^G2:/] },
  { name: "m4: no gap between reads on one exit", patches: [], srcPatch: { file: "stage2.mjs", from: "const need = lastEnd.get(e2) + (minGapMs > 0 ? minGapMs + jitterMs() : 0);", to: "const need = 0;" }, expect: [/^G1:/, /^G1b:/] },
  { name: "m7: a profile not marked warm still launches", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "if (!opts.allowCold && !isWarmProfile(given)) throw new ProfileNotWarm(", to: "if (false) throw new ProfileNotWarm(" }, expect: [/^K0:/] },
  { name: "m8: cleanup calls a name-match kill again", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "if (proc.pid) { try { killTree(proc.pid); } catch {} }", to: "if (proc.pid) { try { killTree(proc.pid); } catch {} } (deps.killByProfile || (() => {}))(runId + ' --proxy-server');" }, expect: [/^K10:/] },
  { name: "m9: the copies are taken on first use again (no prepare at the start of the run)", patches: [], srcPatch: { file: "stage2.mjs", from: "if (prepareExit) {", to: "if (false) {" }, expect: [/^S7:/] },
  { name: "m10: collect's default gap becomes 0", patches: [], srcPatch: { file: "collect.mjs", from: "minGapMs = MIN_GAP_MS,", to: "minGapMs = 0," }, expect: [/^S7c:/] },
  { name: "m6: a worn exit is re-seeded (its rest is cleared)", patches: [], srcPatch: { file: "stage2.mjs", from: "if (walls.get(used) === 2) wornNote =", to: "if (walls.get(used) === 2) rest.clean(used);\n        if (walls.get(used) === 2) wornNote =" }, expect: [/^G3b:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-kept-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.env.PEWP_SRC ??= SRC;
  if (A.includes("--targets-only")) {
    const bad = MUTANTS.flatMap((m) => [].concat(m.srcPatch || [])).filter((p) => fs.readFileSync(path.join(SRC, p.file), "utf8").split(p.from).length - 1 !== 1);
    for (const p of bad) console.log("MUTANT TARGET MISSING: test-kept-profile.mjs: ../collector/src/" + p.file);
    if (bad.length) { console.log("TARGETS-ONLY test-kept-profile.mjs: " + MUTANTS.length + " mutants, " + bad.length + " missing"); process.exit(1); }
  }
  process.exit(await main({ label: "KEPT PROFILE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
