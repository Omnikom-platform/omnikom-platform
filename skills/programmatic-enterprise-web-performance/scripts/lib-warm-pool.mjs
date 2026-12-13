// lib-warm-pool.mjs -- PROFILE-WARM: each exit keeps two warm profiles (-a, -b) that take turns, so one rests while the other works (HEAD 03:27 (4)).
// A profile is a folder <root>/omnikom-google-<exit>-<a|b> with profile.json { state: warm|cold|worn }. A read takes one under a wx lock file { pid, time }
// and gives it back with a gap of 120 s plus jitter. Two held walls in a row mark a profile worn; the WARM step re-warms it beside the run, never on a resting exit.
// Pure of engine imports: every outside is an option (now, rand, rest, pidAlive, copySeasoned, warm).
import fs from "node:fs";
import path from "node:path";

export const SIDES = ["a", "b"];
export const GAP_MS = 120000, JITTER_MS = 40000, WORN_AFTER_WALLS = 2, LOCK_WAIT_MS = 5000;
// a profile the owner warmed by hand is locked: code never marks it worn, re-warms it or copies over it (HEAD 03:47)
export const isOwnerWarmed = (meta) => !!meta && meta.warmedBy === "owner";
export const profileName = (exit, side) => "omnikom-google-" + exit + "-" + side;
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === "EPERM"; } };

export function makeWarmPool({ root, now = Date.now, rand = Math.random, rest = null, pidAlive = alive, copySeasoned = defaultCopy(root), warm = async () => ({ state: "cold" }) }) {
  const ready = new Map(), walls = new Map(), busy = new Set();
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
  async function pickOne(exit) {
    const warmAll = SIDES.map((s) => profileName(exit, s)).filter((n) => stateOf(n) === "warm");
    if (!warmAll.length) return null;   // no warm profile at all: the caller runs the warm step
    const warmOnes = warmAll.filter((n) => !busy.has(n));
    if (!warmOnes.length) return { waitMs: LOCK_WAIT_MS, exit };   // all warm ones are in use: wait, never refuse
    const t = now(), byReady = warmOnes.slice().sort((x, y) => (ready.get(x) || 0) - (ready.get(y) || 0));
    for (const name of byReady) {
      if ((ready.get(name) || 0) > t) continue;
      const unlock = lock(name);
      if (!unlock) continue;
      busy.add(name);
      return { name, dir: dirOf(name), exit, release: async () => { busy.delete(name); ready.set(name, now() + GAP_MS + rand() * JITTER_MS); unlock(); } };
    }
    const waits = byReady.map((n) => Math.max(0, (ready.get(n) || 0) - t)).filter((w) => w > 0);
    return { waitMs: waits.length ? Math.min(...waits) : LOCK_WAIT_MS, exit };   // a locked one may free any time: poll soon
  }
  async function pick(exit) { return pickOne(exit); }
  async function pickAny(exits) {
    let wait = null;
    for (const e of exits) { const g = await pickOne(e); if (g && g.name) return g; if (g && (wait === null || g.waitMs < wait.waitMs)) wait = g; }
    return wait;
  }
  async function onHeldWall(exit, name) {
    if (isOwnerWarmed(readMeta(name))) return;   // owner-warmed: the walls are not even counted
    const n = (walls.get(name) || 0) + 1; walls.set(name, n);
    if (n >= WORN_AFTER_WALLS) { const m = readMeta(name) || {}; fs.writeFileSync(metaOf(name), JSON.stringify({ ...m, state: "worn", exit }), "utf8"); }
  }
  const onClean = (name) => walls.set(name, 0);
  // warm every profile of one exit that is not warm, never while the exit rests; a profile is locked while it is warmed
  async function warmExit(exit) {
    for (const s of SIDES) {
      const name = profileName(exit, s);
      if (!fs.existsSync(dirOf(name)) || stateOf(name) === "warm" || isOwnerWarmed(readMeta(name)) || busy.has(name)) continue;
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
