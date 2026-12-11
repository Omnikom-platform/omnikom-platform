// Usage: node test-measure-google-reads.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// ENGINE-STEP0: measure-google-reads.mjs turns the collector's own stderr (stage-2 job lines, us-browser-reader lane lines) into seconds per read,
// the lane each read really left by (port from the LANE line, never from exit=), launches, duplicate reads, wall rate per port and bytes per read.
// This test feeds the pure parser a fixed log text. No network, no browser, no live run.
import fs from "node:fs";
import path from "node:path";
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
const url = (q) => "https://www.google.com/search?q=" + encodeURIComponent(q) + "&num=20&pws=0&gl=us&hl=en";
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
  check("parse: wall rate per port: 1083 two reads one wall 0.5; 1081 six reads none", p?.wallByPort?.[1083]?.reads === 2 && p.wallByPort[1083].walls === 1 && p.wallByPort[1083].rate === 0.5 && p.wallByPort[1081]?.reads === 6 && p.wallByPort[1081].walls === 0, JSON.stringify(p?.wallByPort));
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
  { name: "the port is taken from exit= instead of the lane line", patches: [{ file: MG, from: "const port = lane ? lane.port : null;", to: "const port = 1080 + (+(/^us(\\d*)$/.exec(j.exit) || [0, 1])[1] || 1);" }], expect: [/^parse: the table names exit AND the port/, /^parse: wall rate per port/] },
  { name: "a mean is printed in place of p50", patches: [{ file: MG, from: "p50: s[Math.ceil(n / 2) - 1],", to: "p50: s.reduce((a, b) => a + b, 0) / n," }], expect: [/^parse: seconds per read/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-measure-google-reads.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "MEASURE GOOGLE READS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
