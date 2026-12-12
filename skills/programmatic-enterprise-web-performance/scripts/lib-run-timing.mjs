// run-timing.json (BROWSE-TIMING): one row per step and per lane that RAN (a step that did not run has no row), per-station rows for the browser lanes, the total.
// Rows come in as { name, startedAt, endedAt, exit, blocked?, stations? }; ms is endedAt minus startedAt. totalMs = first start to last end (lanes run side by side, so it is not a sum).
// Usage: node lib-run-timing.mjs <run folder>   prints the table again (exit 1 when the folder has no run-timing.json).
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";

export const TIMING_FILE = "run-timing.json";
const ms = (a, b) => { const x = Date.parse(b) - Date.parse(a); return Number.isFinite(x) && x > 0 ? x : 0; };
const row = (r) => ({
  name: String(r.name), started: r.startedAt || r.started, ended: r.endedAt || r.ended,
  ms: ms(r.startedAt || r.started, r.endedAt || r.ended), exit: r.exit ?? null, blocked: r.blocked === true,
  ...(r.stations !== undefined || r.lane ? { stations: (r.stations || []).map((s) => ({ station: s.station, phrases: s.phrases ?? 0, ms: s.ms ?? 0, walls: s.walls ?? 0 })) } : {}),
});
const total = (rows) => { const s = rows.map((r) => Date.parse(r.started)).filter(Number.isFinite), e = rows.map((r) => Date.parse(r.ended)).filter(Number.isFinite); return s.length && e.length ? Math.max(0, Math.max(...e) - Math.min(...s)) : 0; };

export function buildTiming({ steps = [], lanes = [] } = {}) {
  const s = steps.map((x) => { const { stations, ...rest } = row(x); return rest; });
  const l = lanes.map((x) => ({ ...row({ ...x, lane: true }) }));
  return { steps: s, lanes: l, totalMs: total([...s, ...l]) };
}
export const readTiming = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, TIMING_FILE), "utf8")); } catch { return null; } };
// adds the rows to the file in the run folder; the same row (name and start) is kept once, the newer one wins
export function writeTiming(dir, { steps = [], lanes = [] } = {}) {
  const old = readTiming(dir) || { steps: [], lanes: [] }, add = buildTiming({ steps, lanes });
  const merge = (a, b) => { const m = new Map(a.map((r) => [r.name + "@" + r.started, r])); for (const r of b) m.set(r.name + "@" + r.started, r); return [...m.values()]; };
  const rec = { steps: merge(old.steps || [], add.steps), lanes: merge(old.lanes || [], add.lanes) };
  rec.totalMs = total([...rec.steps, ...rec.lanes]);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, TIMING_FILE), JSON.stringify(rec, null, 1) + "\n");
  return rec;
}
const sec = (n) => { const s = Math.round(n / 1000); return s >= 120 ? Math.floor(s / 60) + " min " + (s % 60) + " s" : s + " s"; };
export function formatTable(rec) {
  const out = ["RUN TIMING"], line = (kind, r) => out.push(("  " + kind + " " + r.name).padEnd(30) + sec(r.ms).padEnd(10) + ("exit " + r.exit).padEnd(9) + (r.blocked ? "BLOCKED" : "ok"));
  for (const r of rec.steps || []) line("step", r);
  for (const r of rec.lanes || []) { line("lane", r); for (const s of r.stations || []) out.push(("      " + s.station).padEnd(30) + (s.phrases + " phrases").padEnd(14) + sec(s.ms).padEnd(10) + s.walls + " wall" + (s.walls === 1 ? "" : "s")); }
  out.push("  total".padEnd(30) + sec(rec.totalMs || 0));
  return out.join("\n");
}
if (isMain(import.meta.url)) {
  const rec = process.argv[2] ? readTiming(path.resolve(process.argv[2])) : null;
  if (!rec) { console.error("no " + TIMING_FILE + " in that folder (usage: node lib-run-timing.mjs <run folder>)"); process.exit(1); }
  console.log(formatTable(rec));
}
