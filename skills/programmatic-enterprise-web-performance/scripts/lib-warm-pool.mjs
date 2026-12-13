// lib-warm-pool.mjs -- PROFILE-WARM: each exit keeps two warm profiles (-a, -b) that take turns, so one rests while the other works (HEAD 03:27 (4)).
// A profile is a folder <root>/omnikom-google-<exit>-<a|b> with profile.json { state: warm|cold|worn|needs-check, lastUsedAt, lastWall } (ROTATE: pickAny leases over the exits, the gap is per exit and kept in the file). A read takes one under a wx lock file { pid, time }
// and gives it back with a gap of 120 s plus jitter. Two held walls in a row mark a profile worn; the WARM step re-warms it beside the run, never on a resting exit.
// Pure of engine imports: every outside is an option (now, rand, rest, pidAlive, copySeasoned, warm).
import fs from "node:fs";
import path from "node:path";

export const SIDES = ["a", "b"];
export const GAP_MS = 120000, JITTER_MS = 40000, WORN_AFTER_WALLS = 2, LOCK_WAIT_MS = 5000;
// a profile the owner warmed by hand is locked: code never marks it worn, re-warms it or copies over it (HEAD 03:47)
export const isOwnerWarmed = (meta) => !!meta && meta.warmedBy === "owner";
export const profileName = (exit, side) => "omnikom-google-" + exit + "-" + side;
export const exitLockName = (exit) => "omnikom-exit-" + exit;   // <root>/omnikom-exit-<exit>.lock: one lease per exit across processes
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function makeWarmPool({ root, now = Date.now, rand = Math.random, rest = null, pidAlive = alive, copySeasoned = defaultCopy(root), warm = async () => ({ state: "cold" }) }) {
  const ready = new Map(), walls = new Map(), busy = new Set(), benched = new Set();   // benched: profiles this pool instance (= this run) met a wall on
  const dirOf = (name) => path.join(root, name), lockOf = (name) => dirOf(name) + ".lock", metaOf = (name) => path.join(dirOf(name), "profile.json");
  const readMeta = (name) => { try { return JSON.parse(fs.readFileSync(metaOf(name), "utf8")); } catch { return null; } };
  const stateOf = (name) => (readMeta(name) || {}).state || "unmarked";
  // an exclusive-create lock file; a lock whose pid is not alive is taken. Returns a release function or null (held).
  function lock(name) {
    for (let i = 0; i < 2; i++) {
      try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(lockOf(name), JSON.stringify({ pid: process.pid, time: now() }), { flag: "wx" }); return () => { try { fs.rmSync(lockOf(name), { force: true }); } catch {} }; }
      catch (e) { if (e.code !== "EEXIST") throw e; }
      let held = null; try { held = JSON.parse(fs.readFileSync(lockOf(name), "utf8")); } catch {}
      if (held && held.pid && pidAlive(held.pid)) return null;
      try { fs.rmSync(lockOf(name), { force: true }); } catch {}
    }
    return null;
  }
  const readyAt = (exit, side) => ready.get(profileName(exit, side)) || 0;
  const usedAtOf = (m) => { const t = Date.parse((m || {}).lastUsedAt || ""); return Number.isFinite(t) ? t : 0; };   // ROTATE: written by release, so a new process still waits out the gap
  const freeAt = (name, m) => Math.max(ready.get(name) || 0, usedAtOf(m) ? usedAtOf(m) + GAP_MS : 0);
  // one lease over the listed exits: the least recently used rested warm profile; null = no warm profile at all (the caller runs the warm step or opens the warm panel);
  // {waitMs} = warm ones exist but are in use, resting or inside their gap. useRest: skip an exit that rests (pickAny only; pick(exit) names its exit on purpose)
  // ROTATE conditions (OMNIFRAME 20:02): rotating (useRest) never leases an exit that another lease holds (e), keeps the gap per EXIT (f), and gives a needs-check profile
  // one re-check read in a NEW run, skipping it inside the run that benched it (g: needs-check is never a cross-run refusal).
  const exitHeld = (exit) => SIDES.some((s) => busy.has(profileName(exit, s)));
  const exitFreeAt = (exit) => Math.max(...SIDES.map((s) => { const n = profileName(exit, s); return freeAt(n, readMeta(n)); }));
  async function leaseFrom(exits, useRest, runRest = rest) {   // runRest: the run's exit rest, handed in by pickAny (the production pool is built with none)
    const warmAll = [];
    for (const exit of exits) for (const s of SIDES) { const name = profileName(exit, s), m = readMeta(name); if (m && (m.state === "warm" || (m.state === "needs-check" && !benched.has(name)))) warmAll.push({ name, exit, m }); }
    if (!warmAll.length) return null;
    const t = now(), resting = (x) => useRest && runRest && runRest.resting(x.exit);
    const open = warmAll.filter((x) => !busy.has(x.name) && !resting(x) && !(useRest && exitHeld(x.exit)));
    if (!open.length) {
      const wake = useRest && runRest && runRest.nextWake ? runRest.nextWake([...new Set(warmAll.map((x) => x.exit))]) : null;
      return { waitMs: wake ? Math.max(1, wake - t) : LOCK_WAIT_MS, exit: exits[0] };   // all warm ones are in use or resting: wait, never refuse
    }
    const gapAt = (x) => (useRest ? exitFreeAt(x.exit) : freeAt(x.name, x.m));
    const byUse = open.slice().sort((x, y) => (y.m.state === "needs-check") - (x.m.state === "needs-check") || usedAtOf(x.m) - usedAtOf(y.m) || (ready.get(x.name) || 0) - (ready.get(y.name) || 0));
    for (const x of byUse) {
      const { name, exit } = x;
      if (gapAt(x) > t) continue;
      const unlockExit = useRest ? lock(exitLockName(exit)) : () => {};   // the exit is held by a lock file too: a lane or a run in another process never leases it at once (OMNIFRAME (e))
      if (!unlockExit) continue;
      const unlock = lock(name);
      if (!unlock) { unlockExit(); continue; }
      busy.add(name);
      return { name, dir: dirOf(name), exit, release: async () => {
        busy.delete(name); ready.set(name, now() + GAP_MS + rand() * JITTER_MS);
        const cur = readMeta(name); if (cur) { try { fs.writeFileSync(metaOf(name), JSON.stringify({ ...cur, lastUsedAt: new Date(now()).toISOString() }), "utf8"); } catch {} }
        unlock(); unlockExit(); } };
    }
    const waits = byUse.map((x) => Math.max(0, gapAt(x) - t)).filter((w) => w > 0);
    return { waitMs: waits.length ? Math.min(...waits) : LOCK_WAIT_MS, exit: exits[0] };   // a locked one may free any time: poll soon
  }
  const pickOne = (exit) => leaseFrom([exit], false);
  async function pick(exit) { return pickOne(exit); }
  const pickAny = (exits, o = {}) => leaseFrom(exits, true, o.rest || rest);
  // a held wall (the recovery did not clear it): lastWall on ANY profile and state needs-check, the owner's check clears it; a code-warmed one that holds a second wall is worn
  async function onHeldWall(exit, name, info = {}) {
    benched.add(name);
    const m = readMeta(name) || {};
    const mark = (state) => fs.writeFileSync(metaOf(name), JSON.stringify({ ...m, state, ...(isOwnerWarmed(m) ? {} : { exit }), lastWall: { at: new Date(now()).toISOString(), kind: info.kind || "robot", host: info.host || "google" } }), "utf8");
    if (isOwnerWarmed(m)) { mark("needs-check"); return; }   // owner-warmed: the walls are not counted and it is never worn
    const n = (walls.get(name) || 0) + 1; walls.set(name, n);
    mark(n >= WORN_AFTER_WALLS ? "worn" : "needs-check");
  }
  // a clean read: the wall count restarts; a needs-check profile that read clean is warm again (lastWall stays as history)
  const onClean = (name) => { walls.set(name, 0); const m = readMeta(name); if (m && m.state === "needs-check") { try { fs.writeFileSync(metaOf(name), JSON.stringify({ ...m, state: "warm" }), "utf8"); } catch {} } };
  // warm every profile of one exit that is not warm, never while the exit rests; a profile is locked while it is warmed
  async function warmExit(exit) {
    for (const s of SIDES) {
      const name = profileName(exit, s);
      if (!fs.existsSync(dirOf(name)) || stateOf(name) === "warm" || stateOf(name) === "needs-check" || isOwnerWarmed(readMeta(name)) || busy.has(name)) continue;
      if (rest && rest.resting(exit)) return;
      const unlock = lock(name); if (!unlock) continue;
      busy.add(name);
      try { const r = await warm(dirOf(name), exit); if (r && r.state === "warm") { walls.set(name, 0); ready.set(name, 0); } } finally { busy.delete(name); unlock(); }
    }
  }
  async function tick() {
    let names = []; try { names = fs.readdirSync(root); } catch {}
    const exits = [...new Set(names.map((n) => (n.match(/^omnikom-google-(.+)-[ab]$/) || [])[1]).filter(Boolean))];
    for (const e of exits) await warmExit(e);
  }
  // a new exit: copy the seasoned profile twice, warm both; no read is handed out until one is warm (pick sees only warm profiles)
  async function ensure(exit) {
    for (const s of SIDES) { const name = profileName(exit, s); if (!fs.existsSync(dirOf(name))) await copySeasoned(dirOf(name), exit); }
    await warmExit(exit);
  }
  return { pick, pickAny, readyAt, onHeldWall, onClean, tick, ensure };
}

// a copy starts clean (BROWSE-WARMCOPYCLEAN): exit_type Normal, no restored tabs; the COPY only, never the seasoned original.
// A Preferences file that does not parse is left as it is.
export function cleanCopy(dir) {
  const def = path.join(dir, "Default");
  try { fs.rmSync(path.join(def, "Sessions"), { recursive: true, force: true }); } catch {}
  let names = []; try { names = fs.readdirSync(def); } catch {}
  for (const n of names) if (/^(Tabs_|Session_)/i.test(n)) { try { fs.rmSync(path.join(def, n), { force: true }); } catch {} }
  const pf = path.join(def, "Preferences");
  try {
    const j = JSON.parse(fs.readFileSync(pf, "utf8"));
    if (j && j.profile && typeof j.profile === "object") { j.profile.exit_type = "Normal"; if ("exited_cleanly" in j.profile) j.profile.exited_cleanly = true; fs.writeFileSync(pf, JSON.stringify(j), "utf8"); }
  } catch {}
}

// the copy of the seasoned omnikom-google-us folder (caches and lock files skipped, signed into nothing); profile.json starts cold
function defaultCopy(root) {
  return async (dir, exit) => {
    const k = await import("../collector/src/kept-profile.mjs");
    k.copyKept(k.keptDir(root, "us"), dir);
    cleanCopy(dir);
    k.seedLocalState(dir);
    fs.writeFileSync(path.join(dir, "profile.json"), JSON.stringify({ state: "cold", exit }), "utf8");
  };
}
