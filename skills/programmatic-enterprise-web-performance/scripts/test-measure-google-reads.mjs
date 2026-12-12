// Usage: node test-measure-google-reads.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// ENGINE-STEP0: measure-google-reads.mjs turns the collector's own stderr (stage-2 job lines, us-browser-reader lane lines) into seconds per read,
// the lane each read really left by (port from the LANE line, never from exit=), launches, duplicate reads, wall rate per port and bytes per read.
// This test feeds the pure parser a fixed log text. No network, no browser, no live run.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);

// query, city, exit named on the job line, outcome, seconds, port on the lane line
const ROWS = [
  ["emergency plumber", "Austin", "us", "ok", 10, 1081],
  ["emergency plumber", "Denver", "us2", "ok", 12, 1081],
  ["water heater repair", "Denver", "us2", "ok", 14, 1081],
  ["drain cleaning", "Columbus", "us3", "ok", 16, 1083],
  ["roof leak repair", "Tampa", "us4", "wall", 20, 1083],
  ["hvac tune up", "Phoenix", "us5", "ok", 30, 1081],
  ["electrician panel upgrade", "Austin", "us", "ok", 40, 1081],
  ["garage door repair", "Denver", "us3", "ok", 60, 1081],
];
const url = (q) => "https://www.google.com/?hl=en&gl=us&typed=" + encodeURIComponent(q);   // the typed lane line (GOOGLE-TYPED-SEARCH): the query is typed, never built into a /search URL
const lanes = [...ROWS].reverse().map((r, i) => "[us-browser-reader] lane=L" + i + " url=" + url(r[0]) + " port=" + r[5]);
const jobs = ROWS.map((r, i) => "[collect] job serp \"" + r[0] + "\" city=" + r[1] + " exit=" + r[2] + " outcome=" + r[3] + " seconds=" + r[4].toFixed(1) + " result=x swapped=false" + (r[3] === "wall" ? " wall=captcha text=\"x\"" : "") + " +" + (i + 5) + ".0s");
const LOG = ["[collect] stage2 plan: jobs 8, duplicates: 1", ...lanes, "[collect] read serp \"x\" city=y egress=us", ...jobs, "[collect] job serp \"broken line", ""].join("\n");

async function scenarios(dir) {
  const results = [], check = checker(results);
  const m = await import(pathToFileURL(path.join(dir, "measure-google-reads.mjs")).href + "?" + Math.random());
  const p = m.parseLog ? m.parseLog(LOG) : null;
  const F = m.FIXTURE || [];
  const phrases = new Set(F.map((s) => s.query));
  const perPhrase = {}; for (const s of F) (perPhrase[s.query] ||= new Set()).add(s.canonical);
  check("fixture: 8 jobs, 7 distinct phrases, one phrase in 2 cities, frozen", F.length === 8 && phrases.size === 7 && Object.values(perPhrase).filter((c) => c.size === 2).length === 1 && Object.isFrozen(F) && F.every(Object.isFrozen), JSON.stringify({ n: F.length, p: phrases.size }));
  check("parse: seconds per read min 10, p50 16, max 60 over 8 reads (not the mean 25.25)", p?.seconds?.min === 10 && p.seconds.p50 === 16 && p.seconds.max === 60 && p.seconds.n === 8 && p.seconds.mean === undefined, JSON.stringify(p?.seconds));
  const t = p?.table || [];
  const row = (q, c) => t.find((x) => x.query === q && x.city === c) || {};
  check("parse: the table names exit AND the port from the lane line (exit us2 left by 1081; exit us3 left by 1083)", row("emergency plumber", "Denver").exit === "us2" && row("emergency plumber", "Denver").port === 1081 && row("drain cleaning", "Columbus").exit === "us3" && row("drain cleaning", "Columbus").port === 1083 && row("garage door repair", "Denver").exit === "us3" && row("garage door repair", "Denver").port === 1081 && t.length === 8, JSON.stringify(t.slice(0, 3)));
  check("parse: launches 8, reads per launch 1", p?.launches === 8 && p.readsPerLaunch === 1, JSON.stringify({ l: p?.launches, r: p?.readsPerLaunch }));
  check("parse: duplicate reads 1 (the same Google URL twice)", p?.duplicates === 1, String(p?.duplicates));
  check("parse: wall rate per exit: us3 two reads no wall; us4 one read one wall rate 1", p?.wallByExit?.us3?.reads === 2 && p.wallByExit.us3.walls === 0 && p.wallByExit.us4?.reads === 1 && p.wallByExit.us4.walls === 1 && p.wallByExit.us4.rate === 1, JSON.stringify(p?.wallByExit));
  check("parse: a line that does not parse is counted and printed, not dropped", p?.unparsed?.count === 1 && /broken line/.test((p.unparsed.lines || []).join("")), JSON.stringify(p?.unparsed));
  check("parse: every number carries its source line count (8 job lines, 8 lane lines)", p?.sources?.jobLines === 8 && p.sources.laneLines === 8, JSON.stringify(p?.sources));
  // the 2-city phrase: its two lane lines carry the same URL and no city, so which of its jobs left by which port is not provable; both rows say so
  const sh = (q, c) => row(q, c).shared;
  check("parse: the two jobs of one query are marked shared (port order between them not proven); a query read once is not", sh("emergency plumber", "Austin") === true && sh("emergency plumber", "Denver") === true && sh("drain cleaning", "Columbus") === false, JSON.stringify(t.slice(0, 4).map((x) => [x.query, x.city, x.shared])));
  const md = m.render && p ? m.render({ parsed: p, bytes: { status: "UNPROVEN", text: "x" }, exits: [], wallClockS: 1, calibration: null }) : "";
  check("render: a shared row's port says shared, order not proven; a single row's does not", /\| emergency plumber \| Denver \| us2 \| 1081 \(shared query, order not proven\) \|/.test(md) && /\| drain cleaning \| Columbus \| us3 \| 1083 \| ok \|/.test(md), md.split("\n").filter((l) => /plumber|drain/.test(l)).join(" / "));
  // commit 0 (ENGINE-F21): an unreadable counter prints unknown, never NaN; a retried read reports the retry lane's own port
  const unread = m.bytesReport ? m.bytesReport({ before: {}, after: {}, readsByPort: {}, calibration: { ok: false, gap: NaN, delta: null, size: 1048576 } }) : null;
  check("bytes: an unreadable counter prints unknown, never NaN", unread?.status === "UNPROVEN" && /unknown/.test(unread.text || "") && !/NaN/.test(unread.text || ""), unread?.text);
  const RETRY = ["[us-browser-reader] lane=A url=" + url("retry q") + " port=1081", "[us-browser-reader] lane=A url=" + url("retry q") + " port=1083", "[collect] job serp \"retry q\" city=Austin exit=us3 outcome=ok seconds=9.0 result=x swapped=true +1.0s"].join("\n");
  const rp = m.parseLog ? m.parseLog(RETRY) : null;
  check("parse: a read retried on another exit reports the retry lane's own port (1083, not 1081)", rp?.table?.[0]?.port === 1083, JSON.stringify(rp?.table?.[0]));
  // commit 0 (ENGINE-F4-REST): the rate is grouped by the exit of the job line; a job that never settles ends with a timeout line; measure.md is still written
  const pe = m.parseLog ? m.parseLog(["[us-browser-reader] lane=A url=" + url("a") + " port=1081", "[us-browser-reader] lane=B url=" + url("b") + " port=1082",
    "[collect] job serp \"a\" city=Austin exit=us outcome=ok seconds=5.0 result=x swapped=false", "[collect] job serp \"b\" city=Denver exit=us outcome=wall seconds=6.0 result=x swapped=false wall=status text=\"x\""].join("\n")) : null;
  check("parse: two launches (two ports) on one exit give one row us: 2 reads, 1 wall, rate 0.5; no per-port table", pe?.wallByExit?.us?.reads === 2 && pe.wallByExit.us.walls === 1 && pe.wallByExit.us.rate === 0.5 && Object.keys(pe.wallByExit).length === 1 && pe.wallByPort === undefined, JSON.stringify(pe?.wallByExit));
  const mdE = m.render && pe ? m.render({ parsed: pe, bytes: { status: "UNPROVEN", text: "x" }, exits: [], wallClockS: 1, calibration: null }) : "";
  check("render: the wall rate is printed per exit (exit us: 1 of 2), not per port", /exit us: 1 of 2 reads, rate 0\.5/.test(mdE) && !/- port \d+:/.test(mdE), mdE.split("\n").filter((l) => /rate/.test(l)).join(" / "));
  const never = new Promise(() => {});
  const lim = (p) => Promise.race([p, new Promise((res) => setTimeout(() => res("HUNG"), 6000))]);
  const sm = await import(pathToFileURL(path.join(here, "..", "collector", "src", "stage2.mjs")).href + "?" + Math.random());
  const J2 = (query, city, egress) => ({ type: "serp", s: { query, canonical: city + ",X" }, city, egress });
  const lines = [];
  const wallRec = { result: "BLOCK", status: 429, wall: "throttled", wallText: "x" };
  let nRead = 0;
  const o1 = await lim(sm.runStage2({ jobs: [J2("held q", "Austin", "us"), J2("held q", "Denver", "us3")], concurrency: 2, jobTimeoutMs: 80, abortGraceMs: 0, browserJob: async () => (++nRead === 1 ? wallRec : never), swap: (fn, e) => fn(e), log: (l) => lines.push(l) }).catch((e) => "ERR " + e.message));
  const jl = lines.filter((l) => /^job /.test(l));
  check("stage2: a repeated query whose first read is held still ends with an outcome line for BOTH jobs (the second as timeout)", o1 !== "HUNG" && jl.length === 2 && jl.some((l) => /outcome=wall/.test(l)) && jl.some((l) => /outcome=timeout/.test(l)), o1 === "HUNG" ? "HUNG: no outcome line for the second job" : jl.join(" / "));
  const lines2 = [];
  const o2 = await lim(sm.runStage2({ jobs: [J2("lone q", "Austin", "us")], concurrency: 1, jobTimeoutMs: 80, abortGraceMs: 0, browserJob: () => never, swap: (fn, e) => fn(e), log: (l) => lines2.push(l) }).catch((e) => "ERR " + e.message));
  check("stage2: a read that never settles ends with outcome=timeout on its exit", o2 !== "HUNG" && lines2.some((l) => /^job serp "lone q" city=Austin exit=us outcome=timeout /.test(l)), o2 === "HUNG" ? "HUNG" : lines2.join(" / "));
  const seamOk = /collectFn/.test(fs.existsSync(path.join(dir, "measure-google-reads.mjs")) ? fs.readFileSync(path.join(dir, "measure-google-reads.mjs"), "utf8") : "");
  let ro = "no collectFn seam in run(): not called (a red run must not start a real collect)";
  if (seamOk) {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "mgr-"));
    const hang = async () => { console.error("[collect] read serp \"emergency plumber\" city=Austin egress=us"); return never; };
    const rr = await lim(m.run(out, { collectFn: hang, exitStatusFn: async () => ({}), countersFn: () => ({}), calibrate: false, deadlineMs: 150 }).catch((e) => "ERR " + e.message));
    const md = fs.existsSync(path.join(out, "measure.md")) ? fs.readFileSync(path.join(out, "measure.md"), "utf8") : "";
    ro = rr === "HUNG" ? "HUNG" : /\| emergency plumber \| Austin \| us \| .* \| timeout \|/.test(md) ? "OK" : "measure.md: " + (md.slice(0, 160) || "missing") + " / " + String(rr).slice(0, 80);
  }
  check("run(): a collect that never settles still writes measure.md with a timeout row on its exit", ro === "OK", ro);
  // run() writes only under the folder it is given
  const src = fs.existsSync(path.join(dir, "measure-google-reads.mjs")) ? fs.readFileSync(path.join(dir, "measure-google-reads.mjs"), "utf8") : "";
  check("run() writes only under the folder it is given (no temp folder elsewhere)", src.length > 0 && !/os\.tmpdir|mkdtemp/.test(src), (src.match(/.*(?:os\.tmpdir|mkdtemp).*/) || [""])[0].trim().slice(0, 160));
  // bytes
  const ok = m.judgeCalibration ? m.judgeCalibration(1048576 * 1.04, 1048576) : null;
  const off = m.judgeCalibration ? m.judgeCalibration(1048576 * 1.06, 1048576) : null;
  check("calibration: 4% off the known size is proven; 6% off is not, and the gap is kept", ok?.ok === true && off?.ok === false && Math.abs(off.gap - 0.06) < 0.001, JSON.stringify({ ok, off }));
  const bad = m.bytesReport ? m.bytesReport({ before: { 1081: 100, 1083: 50 }, after: { 1081: 700, 1083: 250 }, readsByPort: { 1081: 6, 1083: 2 }, calibration: off }) : null;
  check("bytes: calibration off by more than 5% prints UNPROVEN with the gap, no byte numbers", bad?.status === "UNPROVEN" && /gap/.test(bad.text || "") && bad.perRead === undefined, JSON.stringify(bad));
  const good = m.bytesReport ? m.bytesReport({ before: { 1081: 100, 1083: 50 }, after: { 1081: 700, 1083: 250 }, readsByPort: { 1081: 6, 1083: 2 }, calibration: ok }) : null;
  check("bytes: proven calibration gives per-port delta and min/p50/max per read (100 and 100)", good?.status === "OK" && good.deltaByPort?.[1081] === 600 && good.perRead?.min === 100 && good.perRead.max === 100 && good.perRead.p50 === 100, JSON.stringify(good));
  // CLI + run
  check("run() is exported", typeof m.run === "function", typeof m.run);
  const r = spawnSync(process.execPath, [path.join(dir, "measure-google-reads.mjs")], { encoding: "utf8", timeout: 20000 });
  check("CLI with no argument prints its usage line and exits 2", r.status === 2 && /usage: node measure-google-reads\.mjs <folder>/.test((r.stdout || "") + (r.stderr || "")), r.status + " " + (r.stderr || r.stdout || "").slice(0, 200));
  return results;
}

const MG = "measure-google-reads.mjs";
const MUTANTS = [
  { name: "the port is taken from exit= instead of the lane line", patches: [{ file: MG, from: "const port = lane ? lane.port : null;", to: "const port = 1080 + (+(/^us(\\d*)$/.exec(j.exit) || [0, 1])[1] || 1);" }], expect: [/^parse: the table names exit AND the port/] },
  { name: "a mean is printed in place of p50", patches: [{ file: MG, from: "p50: s[Math.ceil(n / 2) - 1],", to: "p50: s.reduce((a, b) => a + b, 0) / n," }], expect: [/^parse: seconds per read/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-measure-google-reads.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "MEASURE GOOGLE READS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
