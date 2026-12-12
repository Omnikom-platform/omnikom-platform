#!/usr/bin/env node
// measure-google-reads: measures today's Google SERP reads of the collector on a frozen 8-job fixture, so every fix is measured before and after.
// Prints, with its source line count: seconds per read (min, p50, max, never a mean), the lane each read really left by (the port of the
// "[us-browser-reader] lane=... port=..." line), launches, duplicate reads, wall rate per exit (the exit= of the job line, never a launch's port), bytes per read.
// A stage that never settles is cut after 25 min: each job without an outcome line gets one outcome=timeout row, and measure.md is still written.
//
//   node measure-google-reads.mjs <folder>     live run (heavy: goes through heavy.mjs; the tester runs it); writes <folder>/measure.json and measure.md
//
// parseLog, spread, judgeCalibration, bytesReport and render are pure and tested (test-measure-google-reads.mjs). The pewp folder of the run is <folder>/pewp.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";

const city = (name, state) => ({ city: name, state, requested: name + ", " + state, canonical: name + "," + { TX: "Texas", CO: "Colorado", OH: "Ohio", FL: "Florida", AZ: "Arizona" }[state] + ",United States" });
const AUSTIN = city("Austin", "TX"), DENVER = city("Denver", "CO"), COLUMBUS = city("Columbus", "OH"), TAMPA = city("Tampa", "FL"), PHOENIX = city("Phoenix", "AZ");
// 7 distinct generic phrases over 5 US cities, plus phrase 1 again in a second city = 8 jobs. Invented; no client name or fact. Frozen: every AFTER reads the same 8.
export const FIXTURE = Object.freeze([
  ["emergency plumber", AUSTIN], ["water heater repair", DENVER], ["drain cleaning", COLUMBUS], ["roof leak repair", TAMPA],
  ["hvac tune up", PHOENIX], ["electrician panel upgrade", AUSTIN], ["garage door repair", DENVER], ["emergency plumber", DENVER],
].map(([query, c]) => Object.freeze({ query, service: query, ...c, device: "mobile", language: "en" })));
export const PROFILE = Object.freeze({ id: "measure-fixture", business: { name: "Measure Fixture Co", domain: "example.com" }, services: ["emergency plumber"], serviceAreas: [{ city: "Austin", state: "TX" }] });   // a collector profile field: collect()'s validateProfile (collector/src/profile.mjs:9) requires it; on test-business-shape's allow list
export const PORTS = [1081, 1082, 1083, 1084, 1085];
export const CALIBRATION = { url: "https://speed.cloudflare.com/__down?bytes=1048576", bytes: 1048576, tolerance: 0.05 };

// min, p50 (nearest rank), max; never a mean
export function spread(values) {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b), n = s.length;
  if (!n) return { n: 0, min: null, p50: null, max: null };
  return {
    n, min: s[0],
    p50: s[Math.ceil(n / 2) - 1],
    max: s[n - 1],
  };
}

const JOB = /^(?:\[collect\] )?job (\S+) "(.*)" city=(.*?) exit=(\S+) outcome=(\S+) seconds=([\d.]+)(?:.*? swapped=(true|false))?/;
const LANE = /\[us-browser-reader\] lane=(\S+) url=(\S+) port=(\d+)/;
const queryOf = (u) => { try { const p = new URL(u).searchParams; return p.get("typed") || p.get("q") || u; } catch { return u; } };   // the typed lane line (us-browser-reader.mjs typedLaneUrl) names the query as typed=

export function parseLog(text) {
  const jobs = [], lanes = [], bad = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (/^(?:\[collect\] )?job /.test(line)) { const m = JOB.exec(line); if (m) jobs.push({ type: m[1], query: m[2], city: m[3], exit: m[4], outcome: m[5], seconds: +m[6], swapped: m[7] === "true" }); else bad.push(line); }
    else if (/\[us-browser-reader\] lane=/.test(line)) { const m = LANE.exec(line); if (m) lanes.push({ lane: m[1], url: m[2], port: +m[3], query: queryOf(m[2]) }); else bad.push(line); }
  }
  // a job takes the next unused lane line of its own query (lanes of one query read the same URL, so their order is the job order)
  const queue = new Map();
  for (const l of lanes) (queue.get(l.query) || queue.set(l.query, []).get(l.query)).push(l);
  // a query read more than once (the 2-city phrase) has lane lines with one URL and no city: which of its jobs left by which port is not provable, so its rows say shared
  const count = (list) => list.reduce((n, x) => n.set(x.query, (n.get(x.query) || 0) + 1), new Map());
  const jobsOf = count(jobs), lanesOf = count(lanes);
  const table = jobs.map((j) => {
    // a read retried on another exit (swapped=true) has two lane lines of one query: the first is the lane it left, the second is the retry lane, the one its exit= names
    const q = queue.get(j.query) || [];
    let lane = q.shift();
    if (j.swapped && q.length) lane = q.shift();
    const port = lane ? lane.port : null;
    return { query: j.query, city: j.city, exit: j.exit, port, shared: jobsOf.get(j.query) > 1 || (lanesOf.get(j.query) || 0) > 1, outcome: j.outcome, seconds: j.seconds, url: lane ? lane.url : null };
  });
  const urls = lanes.map((l) => l.url);
  const wallByExit = {};   // grouped by the exit of the job line (exit=us..us5), never by the Edge DevTools port of a launch
  for (const r of table) {
    const w = (wallByExit[r.exit] ||= { reads: 0, walls: 0, rate: 0 });
    w.reads++; if (r.outcome === "wall") w.walls++;
    w.rate = w.walls / w.reads;
  }
  return {
    sources: { jobLines: jobs.length, laneLines: lanes.length },
    seconds: spread(jobs.map((j) => j.seconds)),
    table,
    launches: lanes.length,
    readsPerLaunch: lanes.length ? jobs.length / lanes.length : null,
    duplicates: urls.length - new Set(urls).size,
    wallByExit,
    unparsed: { count: bad.length, lines: bad },
  };
}

// the curl calibration: the tunnel's counter delta must be within 5% of the file's known size
export function judgeCalibration(delta, size, tolerance = CALIBRATION.tolerance) {
  const gap = Math.abs(delta - size) / size;
  return { ok: gap <= tolerance, gap, delta, size };
}

export function bytesReport({ before, after, readsByPort, calibration }) {
  if (!calibration || !calibration.ok) return { status: "UNPROVEN", text: "UNPROVEN: the calibration download moved " + (calibration && Number.isFinite(calibration.gap) ? calibration.delta + " bytes for a " + calibration.size + " byte file, gap " + (calibration.gap * 100).toFixed(1) + "%" : "no calibration ran or its counter was unreadable, gap unknown") + "; bytes per read are not printed" };
  const deltaByPort = {}, per = [];
  for (const p of Object.keys(readsByPort)) {
    if (before[p] == null || after[p] == null) continue;
    deltaByPort[p] = after[p] - before[p];
    if (readsByPort[p] > 0) per.push(deltaByPort[p] / readsByPort[p]);
  }
  return { status: "OK", deltaByPort, perRead: spread(per), text: "bytes per read on the ports used (min, p50, max over ports)" };
}

export function render({ parsed, bytes, exits, wallClockS, calibration }) {
  const sp = parsed.seconds, L = [];
  L.push("# Google reads: measure", "");
  L.push("Seconds per read (" + parsed.sources.jobLines + " job lines): min " + sp.min + ", p50 " + sp.p50 + ", max " + sp.max + "; stage wall-clock " + wallClockS + " s");
  L.push("Launches (" + parsed.sources.laneLines + " lane lines): " + parsed.launches + "; reads per launch " + parsed.readsPerLaunch);
  L.push("Duplicate reads (" + parsed.sources.laneLines + " lane lines): " + parsed.duplicates, "");
  L.push("Wall rate per exit named on the job line (" + parsed.sources.jobLines + " job lines):");
  for (const [e, w] of Object.entries(parsed.wallByExit)) L.push("- exit " + e + ": " + w.walls + " of " + w.reads + " reads, rate " + w.rate);
  L.push("", "Read, exit named, port used", "");
  L.push("| query | city | exit named | port used | outcome | seconds |", "| --- | --- | --- | --- | --- | --- |");
  for (const r of parsed.table) L.push("| " + [r.query, r.city, r.exit, r.port + (r.shared ? " (shared query, order not proven)" : ""), r.outcome, r.seconds].join(" | ") + " |");
  L.push("", "Bytes: " + bytes.text);
  if (bytes.status === "OK") { L.push("- per port delta: " + JSON.stringify(bytes.deltaByPort)); L.push("- per read: min " + bytes.perRead.min + ", p50 " + bytes.perRead.p50 + ", max " + bytes.perRead.max); }
  L.push("- calibration (" + CALIBRATION.url + "): " + JSON.stringify(calibration));
  L.push("", "Exits before the run (net.mjs status): " + JSON.stringify(exits));
  L.push("", "Lines that did not parse: " + parsed.unparsed.count + (parsed.unparsed.count ? "\n" + parsed.unparsed.lines.map((l) => "- " + l).join("\n") : ""));
  return L.join("\n") + "\n";
}

// IO read+write transfer counts of the process that owns each listening tunnel port (Windows)
// a fixture job with no job line when the stage was cut: one outcome=timeout line, on the exit of its "read" line (none when it never started)
export function timeoutLines(lines, seconds) {
  const text = lines.join("\n"), out = [];
  for (const f of FIXTURE) {
    if (new RegExp("job \\S+ \"" + f.query + "\" city=" + f.city + " ").test(text)) continue;
    const m = new RegExp("read \\S+ \"" + f.query + "\" city=" + f.city + " egress=(\\S+)").exec(text);
    out.push("[collect] job serp \"" + f.query + "\" city=" + f.city + " exit=" + (m ? m[1] : "none") + " outcome=timeout seconds=" + seconds + " result=TIMEOUT swapped=false");
  }
  return out;
}
function countersLive(dir) {
  const ps = path.join(dir, "io-counters.ps1");
  fs.writeFileSync(ps, [
    "$o = @{}",
    "foreach ($p in " + PORTS.join(",") + ") {",
    "  $c = Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue | Select-Object -First 1",
    "  if ($c) { $w = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $c.OwningProcess); if ($w) { $o[[string]$p] = [double]$w.ReadTransferCount + [double]$w.WriteTransferCount } }",
    "}",
    "$o | ConvertTo-Json -Compress", "",
  ].join("\n"));
  const r = spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps], { encoding: "utf8", timeout: 60000 });
  try { return JSON.parse(r.stdout); } catch { return {}; }
}

// opts are test seams: collectFn, exitStatusFn, countersFn, calibrate:false (no curl), deadlineMs (the whole stage is cut after it, default 25 min: heavy.mjs holds 30)
export async function run(folder, opts = {}) {
  fs.mkdirSync(folder, { recursive: true });
  // resolved against this file's URL, as the other CLIs' imports of ../collector/src are (a hand-built file:// path broke through a junction)
  const exitStatus = opts.exitStatusFn || (await import("../collector/src/net.mjs")).exitStatus;
  const collect = opts.collectFn || (await import("../collector/src/collect.mjs")).collect;
  const counters = opts.countersFn || countersLive;
  const deadlineMs = opts.deadlineMs || 1500000;
  const names = ["us", "us2", "us3", "us4", "us5"];
  const exits = [];
  for (const n of names) exits.push(await exitStatus(n));
  const tmp = folder;   // the counter script goes in the folder given: no write elsewhere
  // calibration: a fixed-size public file through the first tunnel
  const c0 = counters(tmp);
  if (opts.calibrate !== false) spawnSync("curl.exe", ["-s", "-m", "60", "-o", process.platform === "win32" ? "NUL" : "/dev/null", "--socks5-hostname", "127.0.0.1:1081", CALIBRATION.url], { timeout: 70000 });
  const c1 = counters(tmp);
  const calibration = c0[1081] != null && c1[1081] != null ? judgeCalibration(c1[1081] - c0[1081], CALIBRATION.bytes) : { ok: false, gap: NaN, delta: null, size: CALIBRATION.bytes };
  const before = counters(tmp);
  const buf = [], orig = console.error;
  console.error = (...a) => { const s = a.join(" "); buf.push(s); orig.apply(console, a); };
  const t0 = Date.now();
  let timer, timedOut = false;
  try {
    // a collect that never settles (the BEFORE run died on "unsettled top-level await", node exit 13) is cut here and the tool still writes measure.md
    await Promise.race([
      Promise.resolve(collect({ ...PROFILE }, { seedsOverride: [...FIXTURE], only: "serp", exits: names, pewpDir: path.join(folder, "pewp") })),
      new Promise((res) => { timer = setTimeout(() => { timedOut = true; res(); }, deadlineMs); }),
    ]);
  } finally { clearTimeout(timer); console.error = orig; }
  if (timedOut) buf.push(...timeoutLines(buf, ((Date.now() - t0) / 1000).toFixed(1)));
  const wallClockS = +((Date.now() - t0) / 1000).toFixed(1);
  const after = counters(tmp);
  const parsed = parseLog(buf.join("\n"));
  const readsByPort = {};
  for (const r of parsed.table) if (r.port != null) readsByPort[r.port] = (readsByPort[r.port] || 0) + 1;
  const bytes = bytesReport({ before, after, readsByPort, calibration });
  fs.writeFileSync(path.join(folder, "measure.json"), JSON.stringify({ fixture: FIXTURE, exits, wallClockS, parsed, bytes, calibration, counters: { before, after } }, null, 1));
  fs.writeFileSync(path.join(folder, "measure.md"), render({ parsed, bytes, exits, wallClockS, calibration }));
  return { folder, parsed, bytes };
}

if (isMain(import.meta.url)) {
  const folder = process.argv[2];
  // --help (or any flag) prints the usage before any import or write: never a folder named "--help"
  if (!folder || folder.startsWith("-")) { console.error("usage: node measure-google-reads.mjs <folder>   (live run through heavy.mjs; writes measure.json and measure.md there)"); process.exit(folder === "--help" || folder === "-h" ? 0 : 2); }
  const r = await run(path.resolve(folder));
  console.log("wrote " + path.join(r.folder, "measure.md"));
}
