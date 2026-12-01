// Tests for run-lanes.mjs (AUDIT-MINUTES): the run record is written BY THE RUN with every field the head asked for (no patching afterwards), a step that ends on its bound is no first answer. Stub step scripts: no network, no browser.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN = process.env.RUN_LANES_UNDER_TEST || path.join(HERE, "run-lanes.mjs");
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-lanes-"));
function world(name, snapshotBody) {
  const root = path.join(tmp, name), stubs = path.join(root, "stubs"), pewp = path.join(root, "cwd", "site-checks", "x.test", ".pewp");
  fs.mkdirSync(stubs, { recursive: true }); fs.mkdirSync(path.join(pewp, "captures", "local", "grid"), { recursive: true }); fs.mkdirSync(path.join(pewp, "lanes"), { recursive: true });
  fs.writeFileSync(path.join(pewp, "business.json"), JSON.stringify({ name: "X", domain: "x.test", market: { country: "US", language: "en" } }));
  fs.writeFileSync(path.join(pewp, "captures", "local", "grid", "cities.json"), JSON.stringify([{ city: "A, CA", by: "wikipedia", readAt: "2026-12-01", source: "https://en.wikipedia.org/wiki/A" }, { city: "B, CA", by: "wikipedia", readAt: "2026-12-01", source: "https://en.wikipedia.org/wiki/B" }]));
  const stub = (f, body) => fs.writeFileSync(path.join(stubs, f), body);
  stub("live-target.mjs", snapshotBody || 'console.log("NEW snap");');
  stub("research.mjs", 'console.log("DRY RUN ok");');
  stub("request-lane.mjs", 'import fs from "node:fs"; import path from "node:path"; const i=process.argv.indexOf("--cwd"); const p=path.join(process.argv[i+1],"site-checks","x.test",".pewp","lanes","request.json"); fs.writeFileSync(p, JSON.stringify({stops:[{host:"h",reason:"HTTP 429"}],usExit:{ok:true,loc:"US",at:"t"},googleCounter:{lastHour:3,hourMax:120}})); console.log("REQUEST LANE: ok");');
  stub("work-lane.mjs", 'console.log("WORK LANE: ok");');
  return { root, stubs, cwd: path.join(root, "cwd"), pewp };
}
const go = (w, env = {}) => { const r = spawnSync(process.execPath, [RUN, "https://x.test", "--cwd", w.cwd], { encoding: "utf8", timeout: 60000, env: { ...process.env, RUN_LANES_SCRIPTS: w.stubs, ...env } }); const rec = (() => { try { return JSON.parse(fs.readFileSync(path.join(w.pewp, "lanes.json"), "utf8")); } catch { return null; } })(); return { code: r.status, out: (r.stdout || "") + (r.stderr || ""), rec }; };

await t("the record is written by the run: the NOT MEASURED lines, Zillow, the cities with their source, the stops, loc=US and the Google counter", async () => {
  const r = go(world("ok")); const rec = r.rec || {};
  eq(r.code, 0, r.out.slice(-300));
  eq([rec.googleResults, rec.googleSiteCheck, rec.googleMaps], ["NOT MEASURED, waits RESULTS-READER", "NOT MEASURED, waits RESULTS-READER", "NOT MEASURED, waits AUDIT-MAPS"]);
  eq(/^STOPPED \(robot page 00:16\), NOT MEASURED/.test(rec.zillow || ""), true, "zillow");
  eq([rec.cities && rec.cities.count, rec.cities && rec.cities.by, rec.cities && rec.cities.readAt], [2, ["wikipedia"], ["2026-12-01"]]);
  eq([rec.stops.length, rec.usExit && rec.usExit.loc, rec.googleCounter && rec.googleCounter.lastHour], [1, "US", 3]);
  eq(/first answer \d/.test(r.out), true, r.out.slice(-300));
  eq(rec.ai, "AI: two texts not locked, NOT MEASURED");   // owner M380: the two locked texts per assistant are the AI lane; none is locked in this world
});
await t("a snapshot that ends on its bound: endedOnBound true, no firstAnswerAt, the line says NOT MET, exit 1", async () => {
  const r = go(world("bound", 'setTimeout(() => console.log("late"), 20000);'), { RUN_LANES_BOUND_MS: "400" }); const rec = r.rec || {};
  eq(rec.steps && rec.steps[0].endedOnBound, true, r.out.slice(-300));
  eq([rec.firstAnswerAt || null, /first answer NOT MET/.test(r.out), r.code], [null, true, 1], r.out.slice(-300));
});
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 0 });
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
