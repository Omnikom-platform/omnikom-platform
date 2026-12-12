// Tests for lib-run-timing.mjs and its hooks (BROWSE-TIMING): run-timing.json in the run folder, one row per step and lane that RAN (none for a step that did not run),
// per-station rows for the browser lanes, a total, a printed table, the CLI. Fake steps and fake lane files: no network, no browser.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = process.env.RUN_TIMING_LIB || path.join(HERE, "lib-run-timing.mjs");
const { buildTiming, writeTiming, formatTable, readTiming } = await import(pathToFileURL(LIB).href);
let fails = 0;
const t = async (name, fn) => { try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-timing-"));
const at = (s) => "2026-12-12T10:00:" + String(s).padStart(2, "0") + ".000Z";
const fake = () => ({
  steps: [
    { name: "snapshot", startedAt: at(0), endedAt: at(5), exit: 0 },
    { name: "plan", startedAt: at(5), endedAt: at(8), exit: 3, blocked: true },
    { name: "report", startedAt: at(8), endedAt: at(20), exit: 0 },
  ],
  lanes: [
    { name: "request", startedAt: at(8), endedAt: at(40), exit: 0, stations: [{ station: "google", phrases: 12, ms: 20000, walls: 1 }, { station: "bing", phrases: 8, ms: 9000, walls: 0 }] },
    { name: "work", startedAt: at(8), endedAt: at(30), exit: 1, blocked: true },
  ],
});
await t("rows: one per step and lane that ran, ms from the clock, exit and blocked kept, stations kept, total = first start to last end", () => {
  const r = buildTiming(fake());
  eq(r.steps.map((s) => [s.name, s.ms, s.exit, s.blocked]), [["snapshot", 5000, 0, false], ["plan", 3000, 3, true], ["report", 12000, 0, false]]);
  eq(r.lanes.map((s) => [s.name, s.ms, s.exit, s.blocked]), [["request", 32000, 0, false], ["work", 22000, 1, true]]);
  eq(r.lanes[0].stations, [{ station: "google", phrases: 12, ms: 20000, walls: 1 }, { station: "bing", phrases: 8, ms: 9000, walls: 0 }]);
  eq(r.lanes[1].stations, []);
  eq(r.totalMs, 40000);
  eq([r.steps[0].started, r.steps[0].ended], [at(0), at(5)]);
});
await t("a step that did not run has no row: an empty run has no rows and a zero total", () => {
  const r = buildTiming({ steps: [], lanes: [] });
  eq([r.steps, r.lanes, r.totalMs], [[], [], 0]);
});
await t("writeTiming writes run-timing.json in the run folder; a second write adds its rows and keeps the first (steps then lanes)", () => {
  const d = path.join(tmp, "a"); fs.mkdirSync(d);
  const f = fake();
  writeTiming(d, { steps: f.steps, lanes: [] });
  writeTiming(d, { steps: [], lanes: f.lanes });
  const r = JSON.parse(fs.readFileSync(path.join(d, "run-timing.json"), "utf8"));
  eq([r.steps.length, r.lanes.length, r.totalMs], [3, 2, 40000]);
  writeTiming(d, { steps: [f.steps[0]], lanes: [] });   // the same row again: no double
  eq(readTiming(d).steps.length, 3);
});
await t("the table names every row, BLOCKED for a blocked one, the stations and the total", () => {
  const x = formatTable(buildTiming(fake()));
  eq(/snapshot\s+5 s\s+exit 0\s+ok/.test(x), true, x);
  eq(/plan\s+3 s\s+exit 3\s+BLOCKED/.test(x), true, x);
  eq(/work\s+22 s\s+exit 1\s+BLOCKED/.test(x), true, x);
  eq(/google\s+12 phrases\s+20 s\s+1 wall/.test(x), true, x);
  eq(/total\s+40 s/.test(x), true, x);
});
await t("the CLI prints the table of a run folder again; a folder with no run-timing.json exits 1", () => {
  const d = path.join(tmp, "b"); fs.mkdirSync(d); writeTiming(d, fake());
  const r = spawnSync(process.execPath, [LIB, d], { encoding: "utf8", timeout: 30000 });
  eq([r.status, /total\s+40 s/.test(r.stdout)], [0, true], r.stdout + r.stderr);
  const e = path.join(tmp, "c"); fs.mkdirSync(e);
  const r2 = spawnSync(process.execPath, [LIB, e], { encoding: "utf8", timeout: 30000 });
  eq(r2.status, 1);
});
const RL = process.env.RUN_LANES_UNDER_TEST || path.join(HERE, "run-lanes.mjs");
await t("run-lanes writes run-timing.json in its run folder (steps, the two lanes, the stations of a lane file; the desktop queue that did not run has no row) and prints the table", () => {
  const root = path.join(tmp, "rl"), stubs = path.join(root, "stubs"), pewp = path.join(root, "cwd", "site-checks", "x.test", ".pewp");
  fs.mkdirSync(stubs, { recursive: true }); fs.mkdirSync(path.join(pewp, "lanes"), { recursive: true });
  fs.writeFileSync(path.join(pewp, "business.json"), JSON.stringify({ name: "X", domain: "x.test", market: { country: "US", language: "en" } }));
  const stub = (f, b) => fs.writeFileSync(path.join(stubs, f), b);
  stub("live-target.mjs", 'console.log("NEW snap");'); stub("research.mjs", 'console.log("DRY RUN ok");');
  stub("request-lane.mjs", 'import fs from "node:fs"; import path from "node:path"; const i=process.argv.indexOf("--cwd"); fs.writeFileSync(path.join(process.argv[i+1],"site-checks","x.test",".pewp","lanes","request.json"), JSON.stringify({stations:[{station:"google",phrases:4,ms:1500,walls:1}]})); console.log("REQUEST LANE: ok");');
  stub("work-lane.mjs", 'console.log("BLOCKED: work browser closed"); process.exit(3);');
  const r = spawnSync(process.execPath, [RL, "https://x.test", "--cwd", path.join(root, "cwd")], { encoding: "utf8", timeout: 60000, env: { ...process.env, RUN_LANES_SCRIPTS: stubs } });
  const rec = readTiming(pewp) || { steps: [], lanes: [] };
  eq(rec.steps.map((s) => [s.name, s.exit, s.blocked]), [["snapshot", 0, false], ["research-plan", 0, false]], r.stdout + r.stderr);
  eq(rec.lanes.map((s) => [s.name, s.exit, s.blocked]), [["request", 0, false], ["work", 3, true]]);
  eq(rec.lanes[0].stations, [{ station: "google", phrases: 4, ms: 1500, walls: 1 }]);
  eq([typeof rec.totalMs, /RUN TIMING/.test(r.stdout), /lane work.*BLOCKED/.test(r.stdout)], ["number", true, true], r.stdout);
});
console.log(fails ? fails + " FAILED" : "ALL OK");
process.exit(fails ? 1 : 0);
