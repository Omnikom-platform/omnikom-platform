#!/usr/bin/env node
// Usage: node test-rerun-print.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// RERUN-PRINT (owner order 2026-12-11): each Google read's stage-2 outcome line prints cleared=, clicks=, reloads=, restarts= (what the wall ladder did) and edgePid= (which Edge ran the read).
// No network, no Edge, no client data: the reader is a stub, withEdge gets a stub spawn (a loopback stub server, a pid that cannot exist) and invented queries.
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
const SRC = process.env.PEWP_SRC || path.resolve(here, "..", "collector", "src");   // a mutant copy of scripts/ has no collector/: main sets PEWP_SRC to the real one
const ROWS = [{ url: "https://a.example/", title: "A" }];
const OK = { rows: ROWS, footer: "", footerCity: "Austin", blocked: false, robot: false };
const WALLED = { blocked: true, robot: false, wallText: "Error 429", wallKind: "status", recovered: { cleared: false, clicks: 0, reloads: 3, restarts: 1, wall: "throttled" }, edgePid: 4242 };
const tokens = (line) => String(line || "").split(" ");

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("rerunprint");
  const profileName = "omnikom-audit-browser-rerunprint";
  const warmDir = path.join(tmp, "omnikom-chrome-us-a");   // PROFILE-WARM: an invented warm profile in this test's own temp folder; withEdge refuses a profile not marked warm
  fs.mkdirSync(warmDir, { recursive: true }); fs.writeFileSync(path.join(warmDir, "profile.json"), JSON.stringify({ state: "warm", exit: "us" }));
  const savedTimeout = globalThis.setTimeout;
  try {
    let src = SRC;
    if (mu?.srcPatch) {
      src = path.join(tmp, "collector", "src");
      fs.cpSync(SRC, src, { recursive: true });
      fs.symlinkSync(path.resolve(SRC, "..", "..", "scripts"), path.join(tmp, "scripts"), "junction");   // the collector files import ../../scripts/lib-*
      const f = path.join(src, mu.srcPatch.file), text = fs.readFileSync(f, "utf8");
      if (text.split(mu.srcPatch.from).length - 1 !== 1) throw new Error("srcPatch target not found exactly once");
      fs.writeFileSync(f, text.replace(mu.srcPatch.from, () => mu.srcPatch.to));
    }
    const stamp = "?" + Math.random();
    const S = await import(pathToFileURL(path.join(src, "sources.mjs")).href + stamp);
    const S2 = await import(pathToFileURL(path.join(src, "stage2.mjs")).href + stamp);
    const R = await import(pathToFileURL(path.join(src, "us-browser-reader.mjs")).href + stamp);
    const pace = await import(pathToFileURL(path.join(dir, "lib-pace.mjs")).href + stamp);
    process.env.OMNIKOM_PACE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "rerun-pace-"));
    // one Google job through the real browserJob (reader stubbed) and the real stage 2; returns the job's outcome line
    async function line(readResult) {
      const lines = []; let n = 0;
      globalThis.setTimeout = (fn, ms, ...a) => savedTimeout(fn, ms >= 6000 && ms <= 14000 ? 0 : ms, ...a);   // browserJob's 6-14 s jitter is not under test
      try {
        const job = { type: "serp", s: { query: "invented query", canonical: "Austin,Texas,United States" }, city: "Austin", egress: "us" };
        const rest = pace.makeExitRest({ now: () => n });
        await S2.runStage2({ jobs: [job], concurrency: 1, rest, now: () => n, sleep: async () => {}, exits: ["us"], swap: (fn, e) => fn(e), log: (l) => lines.push(l),
          browserJob: (j) => S.browserJob(j, true, { read: async () => readResult }) });
      } catch (e) { lines.push("ERR " + e.message); } finally { globalThis.setTimeout = savedTimeout; }
      return lines.find((l) => l.startsWith("job serp")) || "NO LINE: " + lines.join(" | ");
    }
    const l1 = await line({ ...OK, recovered: { cleared: true, clicks: 1, reloads: 0, restarts: 0 }, edgePid: 4242 });
    check("P1: a cleared wall prints cleared=yes clicks=1 reloads=0 restarts=0 edgePid=4242", ["cleared=yes", "clicks=1", "reloads=0", "restarts=0", "edgePid=4242"].every((t) => tokens(l1).includes(t)), l1);
    const l2 = await line({ ...OK, recovered: null, edgePid: 4242 });
    check("P2: a read with no wall prints the ladder fields as - and the edgePid", ["cleared=-", "clicks=-", "reloads=-", "restarts=-", "edgePid=4242"].every((t) => tokens(l2).includes(t)), l2);
    const l3 = await line(WALLED);
    check("P3: a held wall prints cleared=no clicks=0 reloads=3 restarts=1", ["cleared=no", "clicks=0", "reloads=3", "restarts=1", "edgePid=4242"].every((t) => tokens(l3).includes(t)), l3);
    check("P3: the held-wall part (wall=, WALL_HELD rest) stays on the line, and there is no box= field", l3.includes("outcome=wall") && l3.includes("BLOCKED: WALL_HELD us rest=2m") && !/\bbox=/.test(l3), l3);
    { // the one box= field (BING-REASON) sits in errorPart's no-reason branch only, never in the job line parts
      const s2 = fs.readFileSync(path.join(src, "stage2.mjs"), "utf8");
      const hits = s2.split("\n").map((t, i) => [i, t]).filter(([, t]) => /\bbox=/.test(t));
      const start = s2.split("\n").findIndex((t) => t.startsWith("const errorPart"));
      const end = s2.split("\n").findIndex((t) => t.startsWith("const profilePart"));
      check("P3: stage2.mjs has box= only in errorPart (no-reason branch)", hits.length === 1 && start >= 0 && hits[0][0] > start && hits[0][0] < end, "box= lines: " + hits.map(([i]) => i + 1).join(","));
    }
    // P4: withEdge hands work() the pid of the Edge it spawned (777 is not a multiple of 4: no Windows process has it, so the cleanup taskkill hits nothing)
    const servers = [];
    const spawn = (_exe, args) => {
      const dirArg = args.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
      const srv = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ webSocketDebuggerUrl: "ws://127.0.0.1:" + srv.address().port + "/devtools/browser/x" })); });
      servers.push(srv);
      srv.listen(0, "127.0.0.1", () => fs.writeFileSync(path.join(dirArg, "DevToolsActivePort"), srv.address().port + "\n/devtools/browser/x"));
      return { pid: 777, kill() {} };
    };
    const cdpConn = (url) => ({ url, ready: Promise.resolve(), send: async (m) => (m === "Target.createTarget" ? { targetId: "T1" } : {}), on() { return () => {}; }, close() {} });
    let got = "NOT CALLED"; const killed = [];
    try { await R.withEdge({ profileDir: warmDir, deps: { cleanupWaitMs: 0, pollMs: 20, spawn, cdpConn, exitIsUS: async () => ({ ok: true }), taskkill(pid) { killed.push(pid); } } }, async (_c, info) => { got = info; }); }
    catch (e) { got = "ERR " + e.message; } finally { for (const s of servers) s.close(); }
    check("P4: withEdge hands work() the pid of the Edge it spawned", got && got.pid === 777 && killed.length === 1 && killed[0] === 777, JSON.stringify({ got, killed }));   // the cleanup ends that pid through the recorded seam, no real taskkill
    // P5: the robot branch of usSerpFallback (P1 covers PASS, P3 blocked) carries the ladder keys, and no branch adds them when the read had no Edge
    const FB = await import(pathToFileURL(path.join(src, "us-browser-fallback.mjs")).href + stamp);
    const noPid = FB.usSerpFallback({ robot: true, wallKind: "robot-check", recovered: null }, null).r;
    const withPid = FB.usSerpFallback({ robot: true, wallKind: "robot-check", recovered: { cleared: false, clicks: 2, reloads: 1, restarts: 0 }, edgePid: 4242 }, null).r;
    check("P5: usSerpFallback keeps recovered and edgePid on a robot wall, and adds neither key when the read had no Edge", !("edgePid" in noPid) && !("recovered" in noPid) && withPid.edgePid === 4242 && withPid.recovered && withPid.recovered.clicks === 2, JSON.stringify({ noPid: Object.keys(noPid), withPid: Object.keys(withPid) }));

    // A (HEAD 23:31): a wall ladder that threw leaves no counts: they print as err, never as undefined; "-" stays "no wall met"
    const lA = await line({ ...OK, recovered: { cleared: false }, edgePid: 4242 });
    check("A: a ladder that threw prints clicks=err reloads=err restarts=err (cleared=no)", ["cleared=no", "clicks=err", "reloads=err", "restarts=err", "edgePid=4242"].every((t) => tokens(lA).includes(t)), lA);
    // B (HEAD 23:31): the Edge read cleared its wall but found no rows: the headless result keeps the ladder fields and edgePid
    const FBM = await import(pathToFileURL(path.join(src, "us-browser-fallback.mjs")).href + stamp);
    const clearedNoRows = { recovered: { cleared: true, clicks: 1, reloads: 0, restarts: 0 }, edgePid: 4242, serp: { organic: [] } };
    const headless = async () => ({ r: { status: 200, result: "PASS", names: ["H"], serp: { organic: [{ title: "H" }] } }, swaps: 0 });
    const rB = await FBM.readSerp({ reader: async () => clearedNoRows, headless }).catch((e) => ({ err: e.message }));
    const rB0 = await FBM.readSerp({ reader: async () => { throw new Error("no Edge"); }, headless }).catch((e) => ({ err: e.message }));
    check("B: a cleared read with no rows keeps clicks, reloads, restarts and edgePid on the headless result; a reader that threw adds none", rB.via === "google-serp" && rB.r && rB.r.edgePid === 4242 && rB.r.recovered && rB.r.recovered.clicks === 1 && rB0.r && !("edgePid" in rB0.r) && !("recovered" in rB0.r), JSON.stringify({ rB, rB0 }));
    // N: no outcome line holds the word undefined, on any path (cleared, no wall, held, ladder threw, cleared-no-rows, no Edge, cut)
    const viaStage2 = async (rec) => { const ls = []; await S2.runStage2({ jobs: [{ type: "serp", s: { query: "invented query" }, city: "Austin", egress: "us" }], concurrency: 1, exits: ["us"], sleep: async () => {}, swap: (fn, e) => fn(e), log: (l) => ls.push(l), browserJob: async () => rec }).catch((e) => ls.push("job ERR " + e.message)); return ls.find((l) => l.startsWith("job serp")) || "NO LINE"; };
    const lBraw = await viaStage2({ type: "serp", ...rB.r });
    const lNone = await viaStage2({ type: "serp", status: 200, result: "PASS", names: ["H"] });
    check("B: the line of a cleared-no-rows read prints cleared=yes clicks=1 reloads=0 restarts=0 edgePid=4242", ["cleared=yes", "clicks=1", "reloads=0", "restarts=0", "edgePid=4242"].every((t) => tokens(lBraw).includes(t)), lBraw);
    // C2: the per-read timeout aborts the read; withEdge's finally closes its Edge and profile before the job line prints
    async function cutRun({ jobTimeoutMs, work }) {
      const events = [], ls = [], servers = [], signals = [];
      const base = tmp;   // run-* profile folders: none may be left when the line prints
      const lockF = path.join(base, "omnikom-chrome-us-a.lock");   // PROFILE-WARM: the pool's lock of the warm profile is held through the Edge cleanup and freed before the line prints
      const lease = async () => { fs.writeFileSync(lockF, "{}"); return { name: "omnikom-chrome-us-a", exit: "us", dir: warmDir, release: async () => { fs.rmSync(lockF, { force: true }); } }; };   // ROTATE: the launcher leases through pickAny unless the caller pins its exit
      const pool = { pick: lease, pickAny: lease, onClean() {}, onHeldWall: async () => {} };
      const spawnE = (_exe, args) => {
        const dirArg = args.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
        const srv = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ webSocketDebuggerUrl: "ws://127.0.0.1:" + srv.address().port + "/devtools/browser/x" })); });
        servers.push(srv);
        srv.listen(0, "127.0.0.1", () => fs.writeFileSync(path.join(dirArg, "DevToolsActivePort"), srv.address().port + "\n/devtools/browser/x"));
        return { pid: 777, kill() {} };
      };
      const cdp = (url) => ({ url, ready: Promise.resolve(), send: async (m) => { if (m === "Target.closeTarget") await new Promise((r) => savedTimeout(r, 40)); return m === "Target.createTarget" ? { targetId: "T1" } : {}; }, on() { return () => {}; }, close() {} });
      const read = (o) => {
        signals.push(o.signal);
        if (o.signal) o.signal.addEventListener("abort", () => events.push("abort"));
        return R.withWarmEdge({ signal: o.signal, deps: { cleanupWaitMs: 0, pollMs: 20, spawn: spawnE, cdpConn: cdp, exitIsUS: async () => ({ ok: true }), taskkill() { events.push(fs.existsSync(lockF) ? "cleanup" : "cleanup-after-unlock"); } } }, work, { pool });
      };
      globalThis.setTimeout = (fn, ms, ...a) => savedTimeout(fn, ms >= 6000 && ms <= 14000 ? 0 : ms, ...a);
      try {
        const lim = (p) => Promise.race([p, new Promise((res) => savedTimeout(() => res("HUNG"), 20000))]);
        const o = await lim(S2.runStage2({ jobs: [{ type: "serp", s: { query: "invented query", canonical: "Austin,Texas,United States" }, city: "Austin", egress: "us" }], concurrency: 1, jobTimeoutMs, abortGraceMs: 5000, exits: ["us"], sleep: async () => {}, swap: (fn, e) => fn(e),
          log: (l) => { if (l.startsWith("job serp")) { let left = []; try { left = fs.readdirSync(base).filter((n) => n.startsWith("run-")); } catch {} events.push(left.length ? "LINE-PROFILE-LEFT" : fs.existsSync(lockF) ? "LINE-LOCK-HELD" : "LINE"); } ls.push(l); }, browserJob: (j) => S.browserJob(j, true, { read }) }).catch((e) => "ERR " + e.message));
        events.push(o === "HUNG" ? "HUNG" : "END");
      } finally { globalThis.setTimeout = savedTimeout; for (const s of servers) s.close(); }
      return { events, line: ls.find((l) => l.startsWith("job serp")) || "NO LINE", signals };
    }
    const c1 = await cutRun({ jobTimeoutMs: 1500, work: () => new Promise(() => {}) });
    const at = (n) => c1.events.indexOf(n);
    check("T1: a read cut at the timeout gets the abort signal, and its Edge cleanup ran and its profile folder was gone before the job line printed", at("abort") >= 0 && at("cleanup") > at("abort") && at("LINE") > at("cleanup"), c1.events.join(","));
    check("T3: the cut line is unchanged: outcome=timeout result=TIMEOUT", /outcome=timeout /.test(c1.line) && /result=TIMEOUT/.test(c1.line), c1.line);
    const c2 = await cutRun({ jobTimeoutMs: 30000, work: async () => "done" });
    check("T2: a read that ends before the timeout gets no abort, and its Edge is still closed once", !c2.events.includes("abort") && c2.events.filter((e) => e === "cleanup").length === 1 && c2.signals[0] && c2.signals[0].aborted === false && !/outcome=timeout/.test(c2.line), c2.events.join(",") + " | " + c2.line);
    // a read that threw: stage 2's own catch, and the swap's error record (transport.mjs swapOnCatch: error + status ERROR, no result)
    const viaFn = async (browserJob, swap) => { const ls = []; await S2.runStage2({ jobs: [{ type: "serp", s: { query: "invented query" }, city: "Austin", egress: "us" }], concurrency: 1, exits: ["us"], sleep: async () => {}, swap, log: (l) => ls.push(l), browserJob }).catch(() => {}); return ls.find((l) => l.startsWith("job serp")) || "NO LINE"; };
    const lThrow = await viaFn(async () => { throw new Error("no Edge"); }, (fn, e) => fn(e));
    const lSwapErr = await viaFn(async () => { throw new Error("no Edge"); }, async (fn, e) => { try { return await fn(e); } catch (x) { return { error: x.message, status: "ERROR", swapped: false }; } });
    const all = { lA, lBraw, lNone, l1, l2, l3, cut: c1.line, lThrow, lSwapErr };
    check("N: no outcome line holds the word undefined (cleared, no wall, held, ladder threw, cleared-no-rows, no Edge, cut, read threw)", Object.entries(all).every(([, v]) => !/undefined/.test(v)), JSON.stringify(Object.entries(all).filter(([, v]) => /undefined/.test(v))));
  } finally {
    globalThis.setTimeout = savedTimeout;
    // the warm profile and the run folders live in this test's temp folder, removed with it
    const link = path.join(tmp, "scripts");
    try { if (fs.lstatSync(link).isSymbolicLink()) { try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); } } } catch {}   // drop the junction first: never recurse into the real scripts/
    rmTmp(tmp);
  }
  return results;
}

const MUTANTS = [
  { name: "sources drops recovered and edgePid", patches: [], srcPatch: { file: "sources.mjs", from: "recovered: r && r.recovered, edgePid: r && r.edgePid, leasedExit: r && r.leasedExit };", to: "recovered: undefined, edgePid: undefined, leasedExit: r && r.leasedExit };" }, expect: [/^P1:/, /^P2:/, /^P3:/] },
  { name: "withEdge does not pass the pid", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "work(conn, { runId, port, pid: proc.pid, profile, exit: exitName })", to: "work(conn, { runId, port, profile, exit: exitName })" }, expect: [/^P4:/] },
  { name: "usSerpFallback adds the keys without an Edge", patches: [], srcPatch: { file: "us-browser-fallback.mjs", from: "fb && fb.edgePid != null ? {", to: "fb ? {" }, expect: [/^P5:/] },
  { name: "the read is not handed the abort signal", patches: [], srcPatch: { file: "sources.mjs", from: "signal: job.signal, socksPort", to: "socksPort" }, expect: [/^T1:/] },
  { name: "withEdge ignores the abort", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "return await Promise.race([w, aborted]);", to: "return await w;" }, expect: [/^T1:/] },
  { name: "stage 2 never aborts the cut read", patches: [], srcPatch: { file: "stage2.mjs", from: "cutting = true; ac.abort();", to: "cutting = true;" }, expect: [/^T1:/] },
  { name: "the headless result drops the Edge fields", patches: [], srcPatch: { file: "us-browser-fallback.mjs", from: "{ r: { ...h.r, ...ran, ...why }, via", to: "{ r: { ...h.r, ...why }, via" }, expect: [/^B:/] },
  { name: "a ladder that threw prints undefined", patches: [], srcPatch: { file: "stage2.mjs", from: "const seen = (v) => (v === undefined || v === null ? 'err' : v);", to: "const seen = (v) => v;" }, expect: [/^A:/, /^N:/] },
  { name: "withEdge does not wait for its cleanup", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "sig.removeEventListener('abort', onAbort); await cleanup(); }", to: "sig.removeEventListener('abort', onAbort); cleanup(); }" }, expect: [/^T1:/] },
  { name: "stage 2 prints the cut line without waiting for the read", patches: [], srcPatch: { file: "stage2.mjs", from: "await Promise.race([jobP, new Promise((g) => { graceTimer = setTimeout(g, abortGraceMs); })]);", to: "graceTimer = 0;" }, expect: [/^T1:/] },
  { name: "a read that threw prints result=undefined", patches: [], srcPatch: { file: "stage2.mjs", from: "' result=' + seen(r && r.result)", to: "' result=' + (r && r.result)" }, expect: [/^N:/] },
  { name: "cleared is printed from reloads", patches: [], srcPatch: { file: "stage2.mjs", from: "(rc.cleared ? 'yes' : 'no')", to: "(rc.reloads ? 'yes' : 'no')" }, expect: [/^P1:/, /^P3:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-rerun-print.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.env.PEWP_SRC ??= SRC;
  if (A.includes("--targets-only")) {
    const bad = MUTANTS.filter((m) => m.srcPatch && fs.readFileSync(path.join(SRC, m.srcPatch.file), "utf8").split(m.srcPatch.from).length - 1 !== 1);
    for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name + " (test-rerun-print.mjs): ../collector/src/" + m.srcPatch.file);
    if (bad.length) { console.log("TARGETS-ONLY test-rerun-print.mjs: " + MUTANTS.length + " mutants, " + bad.length + " missing"); process.exit(1); }
  }
  process.exit(await main({ label: "RERUN-PRINT", scenarios, MUTANTS, scriptsDir, argv: A }));
}
