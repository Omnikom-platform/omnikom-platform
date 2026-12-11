// The self-tuning pace per engine (owner 2026-12-03). It REPLACES the 24 h stop idea for a bulk-data host: we never refuse a run. Instead we
// LEARN the gap between requests that keeps a free data host from throttling us. Start at a floor; on any rate wall (403, 429, 503 or a dropped
// connection) raise the learned gap by one step of seconds and reset the clean-run count; a run that finishes with no rate wall counts as clean;
// once more than CLEAR_RUNS runs in a row are clean, the current gap is the found sweet spot and is marked locked (written to disk, not frozen:
// a later wall unlocks it and raises the gap again). One file per engine: ~/.claude/state/omnikom-pace/<engine>.json (OMNIKOM_PACE_DIR or a
// `dir` argument overrides the folder; tests do). Shape: { engine, gapMs, cleanRuns, locked, stepMs, floorMs, lastEvent, updatedAt }.
// Nothing here ever refuses a run or writes a time-based lockout: the only thing it changes is how long we wait between requests next time.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ENGINE_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const paceDir = (dir) => dir || process.env.OMNIKOM_PACE_DIR || path.join(os.homedir(), ".claude", "state", "omnikom-pace");
const fileOf = (engine, dir) => {
  if (!ENGINE_RE.test(String(engine))) throw new Error(`bad engine name "${engine}" (lowercase letters, digits and dashes)`);
  return path.join(paceDir(dir), `${engine}.json`);
};
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** The learned pace for an engine, or the floor when there is no readable file. Never throws on a bad file: a floor gap is always safe. */
export function readPace(engine, { floorMs = 0, dir } = {}) {
  const file = fileOf(engine, dir);
  let j = null;
  try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch { j = null; }
  if (!j || typeof j !== "object") return { engine, gapMs: floorMs, cleanRuns: 0, locked: false, floorMs, file, fresh: true };
  return { engine, gapMs: Math.max(floorMs, num(j.gapMs, floorMs)), cleanRuns: Math.max(0, Math.trunc(num(j.cleanRuns, 0))), locked: !!j.locked, stepMs: num(j.stepMs, undefined), floorMs, file };
}

function write(engine, rec, dir) {
  const file = fileOf(engine, dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ engine, ...rec, updatedAt: new Date().toISOString() }, null, 2) + "\n");
  return { engine, ...rec, file };
}

/** A rate wall was hit: raise the gap by one step (never below the floor), reset the clean-run count, unlock. Returns the new pace. */
export function onWall(engine, { stepMs = 1000, floorMs = 0, status = null, dir } = {}) {
  const cur = readPace(engine, { floorMs, dir });
  return write(engine, { gapMs: Math.max(floorMs, cur.gapMs + Math.max(0, stepMs)), cleanRuns: 0, locked: false, stepMs, floorMs, lastEvent: `wall${status ? ` ${status}` : ""}` }, dir);
}

/** A run finished with no rate wall: count it clean. Once more than `clearRuns` clean runs in a row, the gap is the found sweet spot (locked). */
export function onClean(engine, { clearRuns = 3, floorMs = 0, dir } = {}) {
  const cur = readPace(engine, { floorMs, dir });
  const cleanRuns = cur.cleanRuns + 1, locked = cleanRuns > clearRuns;
  return write(engine, { gapMs: Math.max(floorMs, cur.gapMs), cleanRuns, locked, stepMs: cur.stepMs, floorMs, lastEvent: locked ? "clean (sweet spot locked)" : "clean" }, dir);
}
// The exit rest (owner 2026-12-11, fix 4): an exit whose wall held (a 429/403/503 or a wall the refresh and restart did not clear) rests for a growing time,
// 2, then 4, then 8 minutes, at most 15, while the other exits carry its jobs. A clean read on that exit resets it. IN MEMORY ONLY: it lives inside one run,
// ends with the run and never refuses a later run; nothing in it touches the disk (test-exit-rest.mjs R3 and its written-to-disk mutant).
export const REST_CAP_MIN = 15;
export function makeExitRest({ now = Date.now } = {}) {
  const state = new Map();
  const get = (e) => state.get(e) || state.set(e, { holds: 0, until: 0 }).get(e);
  return {
    hold(e) { const s = get(e); s.holds++; const m = Math.min(REST_CAP_MIN, 2 * 2 ** (s.holds - 1)); s.until = now() + m * 60000; return m; },
    clean(e) { const s = get(e); s.holds = 0; s.until = 0; },
    resting(e) { return now() < get(e).until; },
    // the earliest time any of these exits wakes, or null when none rests
    nextWake(list) { const u = list.map((e) => get(e).until).filter((t) => t > now()); return u.length ? Math.min(...u) : null; },
  };
}
