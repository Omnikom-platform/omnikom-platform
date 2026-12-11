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
    check("P3: stage2.mjs has no box= field", !/\bbox=/.test(fs.readFileSync(path.join(src, "stage2.mjs"), "utf8")), "grep box= in stage2.mjs");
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
    let got = "NOT CALLED";
    try { await R.withEdge({ profileName, deps: { spawn, cdpConn, exitIsUS: async () => ({ ok: true }), killByProfile() {} } }, async (_c, info) => { got = info; }); }
    catch (e) { got = "ERR " + e.message; } finally { for (const s of servers) s.close(); }
    check("P4: withEdge hands work() the pid of the Edge it spawned", got && got.pid === 777, JSON.stringify(got));
    // P5: the robot branch of usSerpFallback (P1 covers PASS, P3 blocked) carries the ladder keys, and no branch adds them when the read had no Edge
    const FB = await import(pathToFileURL(path.join(src, "us-browser-fallback.mjs")).href + stamp);
    const noPid = FB.usSerpFallback({ robot: true, wallKind: "robot-check", recovered: null }, null).r;
    const withPid = FB.usSerpFallback({ robot: true, wallKind: "robot-check", recovered: { cleared: false, clicks: 2, reloads: 1, restarts: 0 }, edgePid: 4242 }, null).r;
    check("P5: usSerpFallback keeps recovered and edgePid on a robot wall, and adds neither key when the read had no Edge", !("edgePid" in noPid) && !("recovered" in noPid) && withPid.edgePid === 4242 && withPid.recovered && withPid.recovered.clicks === 2, JSON.stringify({ noPid: Object.keys(noPid), withPid: Object.keys(withPid) }));
  } finally {
    globalThis.setTimeout = savedTimeout;
    try { fs.rmSync(path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), profileName), { recursive: true, force: true, maxRetries: 0 }); } catch {}
    const link = path.join(tmp, "scripts");
    try { if (fs.lstatSync(link).isSymbolicLink()) { try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); } } } catch {}   // drop the junction first: never recurse into the real scripts/
    rmTmp(tmp);
  }
  return results;
}

const MUTANTS = [
  { name: "sources drops recovered and edgePid", patches: [], srcPatch: { file: "sources.mjs", from: "recovered: r && r.recovered, edgePid: r && r.edgePid };", to: "recovered: undefined, edgePid: undefined };" }, expect: [/^P1:/, /^P2:/, /^P3:/] },
  { name: "withEdge does not pass the pid", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "work(conn, { runId, port, pid: proc.pid })", to: "work(conn, { runId, port })" }, expect: [/^P4:/] },
  { name: "usSerpFallback adds the keys without an Edge", patches: [], srcPatch: { file: "us-browser-fallback.mjs", from: "fb && fb.edgePid != null ? {", to: "fb ? {" }, expect: [/^P5:/] },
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
