// One call that runs a client's research capture lanes side by side (AUDIT-MINUTES, owner M365/M366: minutes, not 773).
// 1 the first answer (within 10 min): the site snapshot (live-target.mjs) and the capture plan (research.mjs --dry), then firstAnswerAt is written.
// 2 the request lane (request-lane.mjs) and the work-browser lane (work-lane.mjs) start together, each bounded to 30 min.
// 3 the desktop queue (Google results, Google site: check, Trends; no assistant, owner M380) is ONE queue run by desktop control through the US exit; its file
//   <pewp>/lanes/desktop.json is read here, or the entry says NOT RUN with what it waits for. This script never opens a Google page.
// Writes <pewp>/lanes.json (record judged by lib-lanes judgeRecord). Usage: node run-lanes.mjs <url> [--cwd DIR] [--us-exit-port 1081] [--seeds-file F]
// Last line: LANES: first answer <m> min, request <m> min, work <m> min, desktop <state>, <n> stops | JUDGE ok|<problems>. Exit 0 when the record judges ok, 1 otherwise, 2 usage.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { context } from "./research-lib.mjs";
import { judgeRecord, LANE_MIN } from "./lib-lanes.mjs";
import { writeTiming, formatTable } from "./lib-run-timing.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = process.env.RUN_LANES_SCRIPTS || HERE, BOUND_MS = Number(process.env.RUN_LANES_BOUND_MS) || 0;   // both only for the test: stub steps, a short bound
const run = (script, args, limitMs) => new Promise((res) => {
  const t0 = new Date().toISOString(); let out = "", bound = false;
  const c = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], { stdio: ["ignore", "pipe", "pipe"] });
  const timer = setTimeout(() => { bound = true; try { c.kill(); } catch {} }, BOUND_MS || limitMs);
  c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d));
  c.on("close", (code) => { clearTimeout(timer); const l = out.trim().split("\n"); res({ startedAt: t0, endedAt: new Date().toISOString(), exit: code, ...(bound ? { endedOnBound: true } : {}), last: l[l.length - 1] || "" }); });
});
const rjAt = (dir, f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { return null; } };
async function main() {
  const argv = process.argv.slice(2), val = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : null; };
  if (!argv[0] || argv[0].startsWith("--")) { console.error("usage: node run-lanes.mjs <url> [--cwd DIR] [--us-exit-port 1081] [--seeds-file F]"); process.exit(2); }
  const cwd = val("cwd") || process.cwd(), ctx = context(argv[0], { cwd }), base = [argv[0], "--cwd", cwd];
  const rec = { runStartedAt: new Date().toISOString(), lanes: {}, stops: [], steps: [] };
  fs.mkdirSync(path.join(ctx.pewp, "lanes"), { recursive: true });
  const fa = await Promise.all([run("live-target.mjs", [argv[0], "--cwd", cwd], 9 * 60000), run("research.mjs", [...base, "--dry"], 9 * 60000)]);
  rec.steps.push({ id: "snapshot", ...fa[0] }, { id: "research-plan", ...fa[1] });
  // the first answer is when the site check AND the list are both written: a step that ended on its bound or with a failure is no answer (NOT MET)
  const faFail = rec.steps.filter((s) => s.endedOnBound || s.exit !== 0).map((s) => s.id + (s.endedOnBound ? " (ended on its bound)" : " (exit " + s.exit + ")"));
  rec.firstAnswerAt = faFail.length ? null : new Date().toISOString();
  rec.firstAnswer = faFail.length ? "NOT MET: " + faFail.join(", ") : "met";
  const cityFile = rjAt(ctx.pewp, "captures/local/grid/cities.json");
  if (Array.isArray(cityFile)) rec.cities = { count: cityFile.length, by: [...new Set(cityFile.map((c) => c.by).filter(Boolean))], readAt: [...new Set(cityFile.map((c) => c.readAt).filter(Boolean))], file: "captures/local/grid/cities.json" };
  const sf = val("seeds-file") ? ["--seeds-file", val("seeds-file")] : [], us = val("us-exit-port") ? ["--us-exit-port", val("us-exit-port")] : [];
  const [rq, wk] = await Promise.all([run("request-lane.mjs", [...base, ...us, ...sf], LANE_MIN * 60000), run("work-lane.mjs", [...base, ...sf], LANE_MIN * 60000)]);
  rec.lanes.request = rq; rec.lanes.work = wk;   // a lane's own endedOnBound is kept: judgeRecord does not count it as done
  const rj = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ctx.pewp, "lanes", f), "utf8")); } catch { return null; } };
  const dk = rj("desktop.json"), now = new Date().toISOString();
  rec.lanes.desktop = dk || { startedAt: now, endedAt: now, state: "NOT RUN", reason: "the desktop queue is run by desktop control through the US exit; lanes/desktop.json is not written yet" };
  rec.stops = [...(rj("request.json")?.stops || []), ...(rj("work.json")?.stops || []), ...(dk?.stops || [])];
  rec.usExit = rj("request.json")?.usExit || null; rec.googleCounter = rj("request.json")?.googleCounter || null;   // loc=US read before the first Google request; the hourly counter
  rec.ai = (() => { try { return JSON.parse(fs.readFileSync(path.join(ctx.pewp, "approved", "lock.json"), "utf8")).ai ? "AI: two texts locked, NOT MEASURED here: the AI lane is the next job (AI-TWO-PROMPTS)" : "AI: two texts not locked, NOT MEASURED"; } catch { return "AI: two texts not locked, NOT MEASURED"; } })();   // owner M380
  rec.googleMaps = "NOT MEASURED, waits AUDIT-MAPS"; rec.zillow = "STOPPED (robot page 00:16), NOT MEASURED: no Zillow request in any lane until 2026-12-02 00:16"; rec.googleResults = "NOT MEASURED, waits RESULTS-READER"; rec.googleSiteCheck = "NOT MEASURED, waits RESULTS-READER";
  fs.writeFileSync(path.join(ctx.pewp, "lanes.json"), JSON.stringify(rec, null, 1) + "\n");
  const j = judgeRecord(rec);
  // run-timing.json (BROWSE-TIMING): a row per step and lane that ran; the desktop queue has none (it is run elsewhere); a lane's stations come from its own lane file
  const row = (n, r, extra = {}) => ({ name: n, startedAt: r.startedAt, endedAt: r.endedAt, exit: r.exit, blocked: [3, 4].includes(r.exit) || r.endedOnBound === true, ...extra });
  const timing = writeTiming(ctx.pewp, { steps: rec.steps.map((s) => row(s.id, s)), lanes: [["request", rq], ["work", wk]].map(([n, r]) => row(n, r, { stations: rj(n + ".json")?.stations || [] })) });
  console.log(formatTable(timing));
  console.log("LANES: first answer " + (rec.firstAnswerAt ? j.firstAnswerMin + " min" : "NOT MET (" + rec.firstAnswer.replace(/^NOT MET: /, "") + ")") + ", request " + j.laneMin.request + " min, work " + j.laneMin.work + " min, desktop " + (rec.lanes.desktop.state || "run") + ", " + rec.stops.length + " stops | Google Maps: NOT MEASURED, waits AUDIT-MAPS | JUDGE " + (j.ok ? "ok" : j.problems.join("; ")));
  process.exit(j.ok ? 0 : 1);
}
main().catch((e) => { console.error("FAILED: " + e.message); process.exit(1); });
