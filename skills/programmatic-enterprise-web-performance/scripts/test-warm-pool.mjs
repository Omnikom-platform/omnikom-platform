// PROFILE-WARM phase A test (written red first). Usage: node --import <netguard-import.mjs url> test-warm-pool.mjs [--scripts <dir>] [--no-mutants]
// Stub launchers throw; nothing here reaches Edge or the internet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-warm-pool.mjs [--scripts <dir>] [--no-mutants]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const fail = async (p) => { try { await p; return null; } catch (e) { return e; } };
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

import { makeExitRest } from "./lib-pace.mjs";
const NAME = (e, s) => "omnikom-google-" + e + "-" + s;
function clock(t0 = 10_000_000) { let t = t0; return { now: () => t, adv: (ms) => { t += ms; } }; }
async function scenarios(dir) {
  const results = [], check = checker(results);
  const m = await imp(dir, "lib-warm-pool.mjs");
  const tmp = mkTmp("warmpool");
  let n = 0;
  try {
    const mkRoot = () => path.join(tmp, "r" + (n++));
    const seed = (root, exit, side, state, extra = {}) => writeFile(path.join(root, NAME(exit, side), "profile.json"), { state, exit, warmedAt: 1, ...extra });
    const mk = (root, ck, over = {}) => m.makeWarmPool({ root, now: ck.now, rand: () => 0.5, rest: makeExitRest({ now: ck.now }), pidAlive: () => true, copySeasoned: (d) => writeFile(path.join(d, "profile.json"), { state: "cold" }), warm: async () => ({ state: "warm" }), ...over });
    const lockOf = (root, exit, side) => path.join(root, NAME(exit, side) + ".lock");
    // (a) -a locked by a running read -> -b, never waits
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      writeFile(lockOf(root, "us", "a"), { pid: 4242, time: ck.now() });
      const p = mk(root, ck); const got = await p.pick("us");
      check("(a) -a is locked by a running read: the next read takes -b and does not wait (m3)", got && got.name === NAME("us", "b"), JSON.stringify(got));
      if (got && got.release) await got.release();
      check("a lock is a wx-flag file with pid and time, removed on release", !fs.existsSync(lockOf(root, "us", "b")), "lock still there"); }
    // (F2) the lock file holds this process's pid and the clock time while held
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm");
      const p = mk(root, ck); const got = await p.pick("us"); const held = got && got.name ? readJ(lockOf(root, "us", "a")) : null;
      check("(F2) while held, the lock file holds pid and time of the clock", held && held.pid === process.pid && held.time === ck.now(), JSON.stringify(held));
      if (got && got.release) await got.release(); }
    // (K8) a third read while both profiles are leased waits (a wait in ms), it is not refused; after a release it gets that profile
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      const p = mk(root, ck); const g1 = await p.pick("us"), g2 = await p.pick("us"), g3 = await p.pick("us");
      check("(K8) a third read while both are in use gets a wait in ms, not null (F1)", g1 && g1.name && g2 && g2.name && g3 && !g3.name && typeof g3.waitMs === "number" && g3.waitMs > 0, JSON.stringify([g1 && g1.name, g2 && g2.name, g3]));
      if (g1 && g1.release) await g1.release(); ck.adv(200000);
      const g4 = await p.pick("us");
      check("(K8) after one is given back the next read gets that profile", g4 && g4.name === (g1 && g1.name), JSON.stringify(g4));
      const rootC = mkRoot(); seed(rootC, "us", "a", "worn"); seed(rootC, "us", "b", "cold"); const pc = mk(rootC, ck);
      check("(K8) no profile in state warm at all still returns null", (await pc.pick("us")) === null, "not null"); }
    // stale lock with a dead pid is taken
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      writeFile(lockOf(root, "us", "a"), { pid: 4242, time: ck.now() - 9e6 }); writeFile(lockOf(root, "us", "b"), { pid: 4243, time: ck.now() });
      const p = mk(root, ck, { pidAlive: (pid) => pid === 4243 }); const got = await p.pick("us");
      check("a stale lock with a dead pid is taken", got && got.name === NAME("us", "a"), JSON.stringify(got)); }
    // (b) -a read 30 s ago, -b free -> -b, -a keeps 120 s + jitter
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      const p = mk(root, ck);
      const first = await p.pick("us"); await first.release(); ck.adv(30000);
      const got = await p.pick("us"); const lastA = first.name;
      const readyA = p.readyAt("us", lastA.endsWith("-a") ? "a" : "b");
      check("(b) the profile read 30 s ago keeps its 120 s plus jitter gap; the other one goes", got && got.name !== first.name && readyA - ck.now() >= 90000, "first " + first.name + " got " + (got && got.name) + " readyIn " + (readyA - ck.now())); }
    // (c) both within gap -> wait the earlier; or another exit free sooner
    { const root = mkRoot(), ck = clock(); for (const e of ["us", "us2"]) { seed(root, e, "a", "warm"); seed(root, e, "b", "warm"); }
      const p = mk(root, ck);
      const x = await p.pick("us"); await x.release(); ck.adv(10000); const y = await p.pick("us"); await y.release(); ck.adv(5000);
      const w = await p.pick("us");
      check("(c) both profiles within their gap: the read waits for the earlier one (a wait in ms, no profile)", w && !w.name && typeof w.waitMs === "number" && w.waitMs > 0 && w.waitMs <= 135000, JSON.stringify(w));
      const any = await p.pickAny(["us", "us2"]);
      check("(c) another exit that is free sooner is taken instead", any && any.exit === "us2" && any.name === NAME("us2", "a"), JSON.stringify(any)); }
    // (d) worn -> leaves the pool, re-warmed beside the run, never on a resting exit; rejoins
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      const warmCalls = []; let result = { state: "cold" };
      const rest = makeExitRest({ now: ck.now });
      const p = mk(root, ck, { rest, warm: async (d, e) => { warmCalls.push(path.basename(d)); return result; } });
      await p.onHeldWall("us", NAME("us", "a")); await p.onHeldWall("us", NAME("us", "a"));
      check("(d) two held walls mark the profile worn in profile.json", readJ(path.join(root, NAME("us", "a"), "profile.json")).state === "worn", JSON.stringify(readJ(path.join(root, NAME("us", "a"), "profile.json"))));
      const got = await p.pick("us"); await got.release(); ck.adv(200000); const got2 = await p.pick("us");
      check("(d) a worn profile leaves the pool: -b carries the exit alone (m4)", got.name === NAME("us", "b") && got2 && got2.name === NAME("us", "b"), JSON.stringify([got && got.name, got2 && got2.name]));
      rest.hold("us"); await p.tick();
      check("(d) the re-warm never runs on a resting exit", warmCalls.length === 0, JSON.stringify(warmCalls));
      ck.adv(121000); await p.tick();
      check("(d) once the exit is awake the WARM step runs on the worn profile at once", warmCalls.length === 1 && warmCalls[0] === NAME("us", "a"), JSON.stringify(warmCalls));
      result = { state: "warm" }; seed(root, "us", "a", "warm"); await p.tick(); const lock = await p.pick("us"); // -b busy below
      const busyB = await p.pick("us");
      check("(d) when warm again it rejoins the pool", [lock, busyB].some((g) => g && g.name === NAME("us", "a")), JSON.stringify([lock && lock.name, busyB && busyB.name])); }
    // (e) new exit: copy twice from the seasoned source, warm both, no read before one is warm
    { const root = mkRoot(), ck = clock(); const copies = []; let release; const gate = new Promise((r) => { release = r; });
      const p = mk(root, ck, { copySeasoned: (d) => { copies.push(path.basename(d)); writeFile(path.join(d, "profile.json"), { state: "cold" }); }, warm: async (d) => { await gate; writeFile(path.join(d, "profile.json"), { state: "warm", warmedAt: 2 }); return { state: "warm" }; } });
      const ens = p.ensure("us9"); await new Promise((r) => setTimeout(r, 20));
      const before = await p.pick("us9");
      check("(e) a new exit with no profiles gets no Google read until one is warm (m5)", !before || !before.name, JSON.stringify(before));
      release(); await ens; const after = await p.pick("us9");
      check("(e) -a and -b are copied once from the seasoned source, then one is warm and is handed out", copies.length === 2 && copies.includes(NAME("us9", "a")) && copies.includes(NAME("us9", "b")) && after && after.name, JSON.stringify({ copies, after })); }
    // (f) the real copy step starts clean: Preferences exit_type Normal, no Sessions, no Tabs_/Session_ files; the seasoned original is unchanged
    { const root = mkRoot(), ck = clock(), us = path.join(root, "omnikom-google-us"), def = path.join(us, "Default");
      writeFile(path.join(def, "Preferences"), { profile: { exit_type: "Crashed", exited_cleanly: false, name: "p" } });
      writeFile(path.join(def, "Sessions", "Session_1"), { x: 1 }); writeFile(path.join(def, "Tabs_1"), { x: 2 }); writeFile(path.join(def, "Session_2"), { x: 3 }); writeFile(path.join(def, "Cookies"), { keep: 1 });
      const hashAll = (d) => { const o = {}; const walk = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); if (e.isDirectory()) walk(f); else o[path.relative(d, f)] = fs.readFileSync(f).toString("base64"); } }; walk(d); return JSON.stringify(o); };
      const before = hashAll(us);
      const p = m.makeWarmPool({ root, now: ck.now, rand: () => 0.5, rest: makeExitRest({ now: ck.now }), pidAlive: () => true, warm: async () => ({ state: "cold" }) });
      await p.ensure("us9");
      const cd = path.join(root, NAME("us9", "a"), "Default"), pr = readJ(path.join(cd, "Preferences")) || {};
      check("(f) the copy's Preferences read exit_type Normal and exited_cleanly true, other keys kept", pr.profile && pr.profile.exit_type === "Normal" && pr.profile.exited_cleanly === true && pr.profile.name === "p", JSON.stringify(pr));
      check("(f) the copy has no Sessions folder and no Tabs_ or Session_ files", !fs.existsSync(path.join(cd, "Sessions")) && !fs.existsSync(path.join(cd, "Tabs_1")) && !fs.existsSync(path.join(cd, "Session_2")), fs.readdirSync(cd).join(","));
      check("(f) the rest of the copy is kept (Cookies)", fs.existsSync(path.join(cd, "Cookies")), "Cookies gone");
      check("(f) the seasoned original is byte for byte unchanged", hashAll(us) === before, "original changed");
      const root2 = mkRoot(), us2 = path.join(root2, "omnikom-google-us"); fs.mkdirSync(path.join(us2, "Default"), { recursive: true }); fs.writeFileSync(path.join(us2, "Default", "Preferences"), "{not json");
      await m.makeWarmPool({ root: root2, now: ck.now, rand: () => 0.5, rest: makeExitRest({ now: ck.now }), pidAlive: () => true, warm: async () => ({ state: "cold" }) }).ensure("us9");
      check("(f) a Preferences that does not parse is left as it is", fs.readFileSync(path.join(root2, NAME("us9", "a"), "Default", "Preferences"), "utf8") === "{not json", "changed"); }
    // (OWNERLOCK) a profile the owner warmed by hand (profile.json warmedBy owner) is never turned worn, re-warmed or copied over by code
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm", { warmedBy: "owner" }); seed(root, "us", "b", "warm", { warmedBy: "owner" });
      const pa = path.join(root, NAME("us", "a"), "profile.json"), before = fs.readFileSync(pa, "utf8");
      const p = mk(root, ck); await p.onHeldWall("us", NAME("us", "a")); await p.onHeldWall("us", NAME("us", "a")); await p.onHeldWall("us", NAME("us", "a"));
      check("(OL-a) an owner profile after held walls keeps its profile.json byte for byte", fs.readFileSync(pa, "utf8") === before, fs.readFileSync(pa, "utf8"));
      const got = await p.pick("us");
      check("(OL-a) the owner profile stays warm: pick still hands it out", !!(got && got.name), JSON.stringify(got));
      if (got && got.release) await got.release(); }
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "worn", { warmedBy: "owner" }); seed(root, "us", "b", "cold", { warmedBy: "owner" });
      const warmed = []; const p = mk(root, ck, { warm: async (d) => { warmed.push(d); return { state: "warm" }; } });
      await p.tick(); await p.ensure("us");
      check("(OL-b) tick and ensure never warm an owner profile, worn or cold", warmed.length === 0, warmed.join(","));
      check("(OL-b) the owner profiles keep their state", (readJ(path.join(root, NAME("us", "a"), "profile.json")) || {}).state === "worn" && (readJ(path.join(root, NAME("us", "b"), "profile.json")) || {}).state === "cold", "state changed"); }
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm", { warmedBy: "owner" }); seed(root, "us", "b", "warm");
      const copied = []; const p = mk(root, ck, { copySeasoned: async (d) => { copied.push(d); } });
      await p.ensure("us");
      check("(OL-c) ensure never copies over an existing folder, owner or not", copied.length === 0, copied.join(",")); }
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm");
      const p = mk(root, ck); await p.onHeldWall("us", NAME("us", "a")); await p.onHeldWall("us", NAME("us", "a"));
      check("(OL-d) a profile not marked owner still goes worn after two held walls", (readJ(path.join(root, NAME("us", "a"), "profile.json")) || {}).state === "worn", JSON.stringify(readJ(path.join(root, NAME("us", "a"), "profile.json")))); }
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "m3: no gap between two reads of one profile", patches: [{ file: "lib-warm-pool.mjs", from: "ready.set(name, now() + GAP_MS + rand() * JITTER_MS);", to: "ready.set(name, 0);" }], expect: [/^\(b\)/] },
  { name: "m4: two held walls never mark a profile worn", patches: [{ file: "lib-warm-pool.mjs", from: "if (n >= WORN_AFTER_WALLS) {", to: "if (false) {" }], expect: [/^\(d\) two held walls/] },
  { name: "m5: a held lock is taken at once (no lock)", patches: [{ file: "lib-warm-pool.mjs", from: "if (held && held.pid && pidAlive(held.pid)) return null;", to: "if (false) return null;" }], expect: [/^\(a\)|^a lock is a wx|^a stale lock/] },
  { name: "m6: a third read while both are in use is refused (null), not waited", patches: [{ file: "lib-warm-pool.mjs", from: "if (!warmOnes.length) return { waitMs: LOCK_WAIT_MS, exit };", to: "if (!warmOnes.length) return null;" }], expect: [/^\(K8\)/] },
  { name: "m7: the lock file is written without pid and time", patches: [{ file: "lib-warm-pool.mjs", from: "JSON.stringify({ pid: process.pid, time: now() })", to: "JSON.stringify({})" }], expect: [/^\(F2\)/] },
  { name: "m8: the copy keeps the crash state (clean step skipped)", patches: [{ file: "lib-warm-pool.mjs", from: "cleanCopy(dir);", to: "" }], expect: [/^\(f\)/] },
  { name: "OL-a: an owner profile is turned worn by held walls", patches: [{ file: "lib-warm-pool.mjs", from: "if (isOwnerWarmed(readMeta(name))) return;", to: "" }], expect: [/^\(OL-a\)/] },
  { name: "OL-b: an owner profile is re-warmed by code", patches: [{ file: "lib-warm-pool.mjs", from: "|| isOwnerWarmed(readMeta(name))", to: "" }], expect: [/^\(OL-b\)/] },
  { name: "OL-c: ensure copies over an existing folder", patches: [{ file: "lib-warm-pool.mjs", from: "if (!fs.existsSync(dirOf(name))) await copySeasoned", to: "if (true) await copySeasoned" }], expect: [/^\(OL-c\)/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM POOL", scenarios, MUTANTS, scriptsDir, argv: A }));
