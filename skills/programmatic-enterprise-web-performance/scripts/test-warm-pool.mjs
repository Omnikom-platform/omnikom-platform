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
      const oa = readJ(pa) || {}, ob = JSON.parse(before);
      check("(OL-a) an owner profile after held walls is never turned worn: it keeps warmedBy, warmedAt and exit (ROTATE: it is benched as needs-check, see (c))", oa.state === "needs-check" && oa.warmedBy === ob.warmedBy && oa.warmedAt === ob.warmedAt && oa.exit === ob.exit, fs.readFileSync(pa, "utf8"));
      const got = await p.pick("us");
      check("(OL-a) the benched owner profile is not handed out: -b is", !!(got && got.name === NAME("us", "b")), JSON.stringify(got));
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
    // ---- ROTATE (owner 2026-12-13 19:50): rotate over the exits, the gap holds across processes, a wall the recovery did not clear benches the profile
    const fileOf = (root, exit, side) => path.join(root, NAME(exit, side), "profile.json");
    // (a-pool) pickAny: the least recently used rested profile of ANY listed exit; a resting exit and an exit outside the list are never leased
    { const root = mkRoot(), ck = clock(), t = ck.now() - 3_600_000, iso = (k) => new Date(t - k).toISOString();
      seed(root, "us", "a", "warm", { lastUsedAt: iso(1000) }); seed(root, "us", "b", "warm", { lastUsedAt: iso(2000) });
      seed(root, "us2", "a", "warm", { lastUsedAt: iso(9000) }); seed(root, "us2", "b", "warm", { lastUsedAt: iso(500) });
      seed(root, "us3", "a", "warm", { lastUsedAt: iso(99000) });
      const rest = makeExitRest({ now: ck.now }); const p = mk(root, ck, { rest });
      const g1 = await p.pickAny(["us", "us2"]);
      check("(a) pickAny leases the least recently used rested profile over the listed exits (us2-a), not the first exit's", g1 && g1.name === NAME("us2", "a") && g1.exit === "us2", JSON.stringify(g1 && { name: g1.name, exit: g1.exit }));
      const g2 = await p.pickAny(["us", "us2"]);
      check("(a) the next lease is the next least recently used (us-b); us3 is outside the list and never leased", g2 && g2.name === NAME("us", "b"), JSON.stringify(g2 && g2.name));
      if (g1 && g1.release) await g1.release(); if (g2 && g2.release) await g2.release();
      rest.hold("us"); rest.hold("us2");
      const g3 = await p.pickAny(["us", "us2"]);
      check("(a) every listed exit resting: a wait, never a lease and never null", g3 && !g3.name && g3.waitMs > 0, JSON.stringify(g3));
      const g4 = await p.pickAny(["us", "us2", "us3"]);
      check("(a) a resting exit is never leased: us3 carries the read", g4 && g4.name === NAME("us3", "a"), JSON.stringify(g4 && (g4.name || g4)));
      if (g4 && g4.release) await g4.release(); }
    // (b) release writes lastUsedAt to profile.json; a NEW pool instance (a new process) still waits out the gap
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm");
      const p1 = mk(root, ck); const g = await p1.pick("us"); await g.release();
      const j = readJ(fileOf(root, "us", "a")) || {};
      check("(b) release writes lastUsedAt (ISO of the clock) to profile.json", j.lastUsedAt === new Date(ck.now()).toISOString(), JSON.stringify(j));
      const p2 = mk(root, ck); const w = await p2.pick("us");
      check("(b) a new pool instance reads lastUsedAt: the profile is not leased inside the 120 s gap", w && !w.name && w.waitMs > 0, JSON.stringify(w));
      ck.adv(m.GAP_MS + 1000); const w2 = await p2.pick("us");
      check("(b) after the gap the new instance leases it", !!(w2 && w2.name), JSON.stringify(w2)); if (w2 && w2.release) await w2.release(); }
    // (c) a wall the recovery did not clear writes lastWall and state needs-check on ANY profile, owner-warmed included
    for (const [label, extra] of [["a code-warmed profile", {}], ["an owner-warmed profile", { warmedBy: "owner" }]]) {
      const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm", extra); const p = mk(root, ck);
      await p.onHeldWall("us", NAME("us", "a"), { kind: "429", host: "google" });
      const j = readJ(fileOf(root, "us", "a")) || {};
      check("(c) " + label + ": a held wall writes lastWall {at, kind, host} and state needs-check", j.state === "needs-check" && j.lastWall && j.lastWall.kind === "429" && j.lastWall.host === "google" && j.lastWall.at === new Date(ck.now()).toISOString(), JSON.stringify(j)); }
    // (d) inside the run that benched it a needs-check profile is never leased (pick and pickAny); tick never re-warms it
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "warm"); seed(root, "us", "b", "warm");
      const warmed = []; const p = mk(root, ck, { warm: async (d) => { warmed.push(d); return { state: "warm" }; } });
      await p.onHeldWall("us", NAME("us", "a"), { kind: "robot", host: "google" }); await p.onHeldWall("us", NAME("us", "b"), { kind: "robot", host: "google" });
      check("(d) in the run that benched them: pick on an exit whose profiles are all needs-check is null", (await p.pick("us")) === null, "leased");
      check("(d) pickAny over those exits is null (the launcher then names the warm panel)", (await p.pickAny(["us"])) === null, "leased");
      await p.tick();
      check("(d) tick never re-warms a needs-check profile", warmed.length === 0, warmed.join(",")); }
    // (g) needs-check is never a cross-run refusal: a NEW pool instance leases it once for a re-check; clean -> warm, lastWall kept; walled again -> skipped for that run only
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "needs-check", { lastWall: { at: "2026-12-13T10:00:00.000Z", kind: "robot", host: "google" } });
      const p = mk(root, ck); const g = await p.pick("us");
      check("(g) a fresh pool instance leases a needs-check profile for the re-check read", !!(g && g.name === NAME("us", "a")), JSON.stringify(g));
      p.onClean(NAME("us", "a")); if (g && g.release) await g.release();
      const j = readJ(fileOf(root, "us", "a")) || {};
      check("(g) the re-check read was clean: state back to warm, lastWall kept as history", j.state === "warm" && j.lastWall && j.lastWall.kind === "robot", JSON.stringify(j));
      const root2 = mkRoot(); seed(root2, "us", "a", "needs-check"); const q = mk(root2, ck); const g2 = await q.pick("us");
      await q.onHeldWall("us", NAME("us", "a"), { kind: "429" }); if (g2 && g2.release) await g2.release(); ck.adv(m.GAP_MS * 2);
      check("(g) walled again: skipped for the rest of that run (no second re-check)", (await q.pick("us")) === null, "leased again");
      const r3 = mk(root2, ck); const g3 = await r3.pick("us");
      check("(g) a third, new run re-checks it again: never a standing refusal", !!(g3 && g3.name), JSON.stringify(g3)); if (g3 && g3.release) await g3.release(); }
    // (e) two lanes never hold the same exit at once: pickAny skips an exit that another lease holds (distinct exits), and waits when every exit is held
    { const root = mkRoot(), ck = clock(), old = new Date(ck.now() - 3_600_000).toISOString();
      for (const e of ["us", "us2"]) for (const s of ["a", "b"]) seed(root, e, s, "warm", { lastUsedAt: old });
      const p = mk(root, ck); const g1 = await p.pickAny(["us", "us2"]), g2 = await p.pickAny(["us", "us2"]), g3 = await p.pickAny(["us", "us2"]);
      check("(e) two leases at once sit on two DIFFERENT exits", g1 && g2 && g1.name && g2.name && g1.exit !== g2.exit, JSON.stringify([g1 && g1.exit, g2 && g2.exit]));
      check("(e) a third ask, both exits held, waits (no second lease on a held exit)", g3 && !g3.name && g3.waitMs > 0, JSON.stringify(g3 && (g3.name || g3)));
      if (g1 && g1.release) await g1.release(); if (g2 && g2.release) await g2.release(); }
    // (f) the gap is per EXIT: a read that just ended on us keeps both profiles of us waiting; another exit's lease never resets or lifts it
    { const root = mkRoot(), ck = clock(), old = new Date(ck.now() - 3_600_000).toISOString();
      seed(root, "us", "a", "warm", { lastUsedAt: new Date(ck.now() - 10_000).toISOString() }); seed(root, "us", "b", "warm", { lastUsedAt: old }); seed(root, "us2", "a", "warm", { lastUsedAt: old });
      const p = mk(root, ck); const w = await p.pickAny(["us"]);
      check("(f) the other profile of an exit read 10 s ago is not leased: the gap is per exit (-b rested, -a did not)", w && !w.name && w.waitMs > 0 && w.waitMs <= m.GAP_MS, JSON.stringify(w));
      const g = await p.pickAny(["us", "us2"]); check("(f) with another exit listed, that exit carries the read", g && g.exit === "us2", JSON.stringify(g && (g.exit || g)));
      if (g && g.release) await g.release();
      const w2 = await p.pickAny(["us"]); check("(f) leasing and releasing us2 does not lift us's gap", w2 && !w2.name && w2.waitMs > 0, JSON.stringify(w2));
      ck.adv(m.GAP_MS); const w3 = await p.pickAny(["us"]); check("(f) once the gap since the last read of the exit has passed, the exit leases again", !!(w3 && w3.name), JSON.stringify(w3)); if (w3 && w3.release) await w3.release(); }
    // (f-pool) every profile of every exit needs-check or cold: pickAny is null (the launcher then names the warm panel); warm but all in use is a wait
    { const root = mkRoot(), ck = clock(); seed(root, "us", "a", "cold"); seed(root, "us2", "a", "worn"); const p = mk(root, ck);
      check("(f-pool) cold and worn everywhere: pickAny is null", (await p.pickAny(["us", "us2"])) === null, "not null");
      seed(root, "us3", "a", "warm"); const g = await p.pickAny(["us", "us2", "us3"]); const w = await p.pickAny(["us", "us2", "us3"]);
      check("(f-pool) one warm profile in use: the next ask waits, it is not null", g && g.name && w && !w.name && w.waitMs > 0, JSON.stringify(w)); if (g && g.release) await g.release(); }
    // REVIEW (OMNIFRAME (a), gap 1): pickAny takes the run's rest as an argument, so the production pool (built with no rest) still skips an exit that rests in the run
    { const root = mkRoot(), ck = clock(), old = new Date(ck.now() - 3_600_000).toISOString(), newer = new Date(ck.now() - 1_800_000).toISOString();
      seed(root, "us", "a", "warm", { lastUsedAt: old }); seed(root, "us2", "a", "warm", { lastUsedAt: newer });
      const p = mk(root, ck, { rest: null }), runRest = makeExitRest({ now: ck.now }); runRest.hold("us");
      const g = await p.pickAny(["us", "us2"], { rest: runRest });
      check("(a-rest) a pool built with no rest skips the exit the run's rest holds (us rests: us2 carries the read)", g && g.name === NAME("us2", "a"), JSON.stringify(g && (g.name || g))); if (g && g.release) await g.release(); }
    // REVIEW (OMNIFRAME (e), gap 2): lanes are separate processes (run-lanes.mjs spawns request-lane and work-lane; two client runs at once): the exit is held by a lock FILE
    { const root = mkRoot(), ck = clock(), old = new Date(ck.now() - 3_600_000).toISOString();
      for (const e of ["us", "us2"]) for (const s of ["a", "b"]) seed(root, e, s, "warm", { lastUsedAt: old });
      const p1 = mk(root, ck), p2 = mk(root, ck);   // two pool instances on one root = two processes
      const g1 = await p1.pickAny(["us", "us2"]), g2 = await p2.pickAny(["us", "us2"]);
      check("(e-proc) a second process never leases the exit another process holds (the other side of it included)", g1 && g2 && g1.name && g2.name && g1.exit !== g2.exit, JSON.stringify([g1 && g1.name, g2 && g2.name]));
      const g3 = await p2.pickAny([g1 && g1.exit]);
      check("(e-proc) asked for only the held exit, the second process waits", g3 && !g3.name && g3.waitMs > 0, JSON.stringify(g3 && (g3.name || g3)));
      if (g1 && g1.release) await g1.release(); if (g2 && g2.release) await g2.release();
      check("(e-proc) release frees the exit lock file", !fs.existsSync(path.join(root, "omnikom-exit-us.lock")) && !fs.existsSync(path.join(root, "omnikom-exit-us2.lock")), fs.readdirSync(root).join(","));
      const root2 = mkRoot(); seed(root2, "us", "a", "warm", { lastUsedAt: old }); writeFile(path.join(root2, "omnikom-exit-us.lock"), { pid: 999999, time: 1 });
      const p3 = mk(root2, ck, { pidAlive: (pid) => Number(pid) !== 999999 }); const g4 = await p3.pickAny(["us"]);
      check("(e-proc) an exit lock whose pid is dead is taken over", !!(g4 && g4.name), JSON.stringify(g4)); if (g4 && g4.release) await g4.release(); }
    // REVIEW (gap 4, OWNERLOCK): an owner-warmed profile: a held wall writes ONLY state and lastWall; tick, ensure and a lease never copy over, clean or re-warm it
    { const root = mkRoot(), ck = clock(), name = NAME("us", "a"), dirA = path.join(root, name);
      writeFile(path.join(dirA, "profile.json"), { state: "warm", warmedBy: "owner", warmedAt: 5, note: "kept" });
      writeFile(path.join(dirA, "Default", "Preferences"), { profile: { exit_type: "Crashed" } }); writeFile(path.join(dirA, "Default", "Sessions", "s1"), { x: 1 });
      const prefs0 = fs.readFileSync(path.join(dirA, "Default", "Preferences"), "utf8"), copied = [], warmed = [];
      const p = mk(root, ck, { copySeasoned: async (d) => { copied.push(d); }, warm: async (d) => { warmed.push(d); return { state: "warm" }; } });
      await p.onHeldWall("us", name, { kind: "robot", host: "google" });
      const j = readJ(path.join(dirA, "profile.json")) || {}, changed = Object.keys({ ...j, ...{ state: "warm", warmedBy: "owner", warmedAt: 5, note: "kept" } }).filter((k) => JSON.stringify(j[k]) !== JSON.stringify({ state: "warm", warmedBy: "owner", warmedAt: 5, note: "kept" }[k])).sort();
      check("(OL-e) a held wall on an owner-warmed profile writes only state (needs-check) and lastWall", changed.join(",") === "lastWall,state" && j.state === "needs-check", changed.join(",") + " " + JSON.stringify(j));
      await p.tick(); await p.ensure("us");
      check("(OL-e) tick and ensure never copy over, clean or re-warm the owner profile", copied.every((d) => !d.endsWith(name)) && warmed.length === 0 && fs.readFileSync(path.join(dirA, "Default", "Preferences"), "utf8") === prefs0 && fs.existsSync(path.join(dirA, "Default", "Sessions", "s1")), JSON.stringify({ copied, warmed })); }
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "m3: no gap between two reads of one profile", patches: [{ file: "lib-warm-pool.mjs", from: "ready.set(name, now() + GAP_MS + rand() * JITTER_MS);", to: "ready.set(name, 0);" }], expect: [/^\(b\)/] },
  { name: "m4: two held walls never mark a profile worn", patches: [{ file: "lib-warm-pool.mjs", from: "mark(n >= WORN_AFTER_WALLS ? \"worn\" : \"needs-check\")", to: "mark(\"needs-check\")" }], expect: [/^\(d\) two held walls/] },
  { name: "ROTATE m2: the gap is kept only in memory (lastUsedAt not written)", patches: [{ file: "lib-warm-pool.mjs", from: "lastUsedAt: new Date(now()).toISOString()", to: "lastUsedAt: undefined" }], expect: [/^\(b\)/] },
  { name: "ROTATE m3: a wall on an owner-warmed profile is not written", patches: [{ file: "lib-warm-pool.mjs", from: "if (isOwnerWarmed(m)) { mark(\"needs-check\"); return; }", to: "if (isOwnerWarmed(m)) return;" }], expect: [/^\(c\) an owner-warmed/, /^\(OL-a\)/] },
  { name: "ROTATE m4: a needs-check profile is leased again inside the run that benched it", patches: [{ file: "lib-warm-pool.mjs", from: " && !benched.has(name))", to: ")" }], expect: [/^\(d\)/, /^\(g\) walled again/] },
  { name: "ROTATE g: a needs-check profile is never leased by a new run (a standing refusal)", patches: [{ file: "lib-warm-pool.mjs", from: "(m.state === \"needs-check\" && !benched.has(name))", to: "false" }], expect: [/^\(g\) a fresh pool/] },
  { name: "ROTATE e: two leases may hold the same exit", patches: [{ file: "lib-warm-pool.mjs", from: " && !(useRest && exitHeld(x.exit)));", to: ");" }, { file: "lib-warm-pool.mjs", from: "const unlockExit = useRest ? lock(exitLockName(exit)) : () => {};", to: "const unlockExit = () => {};" }], expect: [/^\(e\)/] },
  { name: "ROTATE f: the gap is per profile, not per exit", patches: [{ file: "lib-warm-pool.mjs", from: "const gapAt = (x) => (useRest ? exitFreeAt(x.exit) : freeAt(x.name, x.m));", to: "const gapAt = (x) => freeAt(x.name, x.m);" }], expect: [/^\(f\) the other profile/] },
  { name: "REVIEW a-rest: pickAny ignores the run's exit rest (the production pool is built with none)", patches: [{ file: "lib-warm-pool.mjs", from: "const pickAny = (exits, o = {}) => leaseFrom(exits, true, o.rest || rest);", to: "const pickAny = (exits, o = {}) => leaseFrom(exits, true, rest);" }], expect: [/^\(a-rest\)/] },
  { name: "REVIEW e-proc: no exit lock file (exclusivity only inside one process)", patches: [{ file: "lib-warm-pool.mjs", from: "const unlockExit = useRest ? lock(exitLockName(exit)) : () => {};", to: "const unlockExit = () => {};" }], expect: [/^\(e-proc\) a second process/] },
  { name: "REVIEW OL-e: a wall on an owner profile writes the exit field too", patches: [{ file: "lib-warm-pool.mjs", from: "...(isOwnerWarmed(m) ? {} : { exit })", to: "exit" }], expect: [/^\(OL-e\) a held wall/] },
  { name: "m5: a held lock is taken at once (no lock)", patches: [{ file: "lib-warm-pool.mjs", from: "if (held && held.pid && pidAlive(held.pid)) return null;", to: "if (false) return null;" }], expect: [/^\(a\)|^a lock is a wx|^a stale lock/] },
  { name: "m6: a third read while both are in use is refused (null), not waited", patches: [{ file: "lib-warm-pool.mjs", from: "return { waitMs: wake ? Math.max(1, wake - t) : LOCK_WAIT_MS, exit: exits[0] };", to: "return null;" }], expect: [/^\(K8\)/] },
  { name: "m7: the lock file is written without pid and time", patches: [{ file: "lib-warm-pool.mjs", from: "JSON.stringify({ pid: process.pid, time: now() })", to: "JSON.stringify({})" }], expect: [/^\(F2\)/] },
  { name: "m8: the copy keeps the crash state (clean step skipped)", patches: [{ file: "lib-warm-pool.mjs", from: "cleanCopy(dir);", to: "" }], expect: [/^\(f\)/] },
  { name: "OL-a: an owner profile is turned worn by held walls", patches: [{ file: "lib-warm-pool.mjs", from: "if (isOwnerWarmed(m)) { mark(\"needs-check\"); return; }", to: "" }], expect: [/^\(OL-a\)/] },
  { name: "OL-b: an owner profile is re-warmed by code", patches: [{ file: "lib-warm-pool.mjs", from: "|| isOwnerWarmed(readMeta(name))", to: "" }], expect: [/^\(OL-b\)/] },
  { name: "OL-c: ensure copies over an existing folder", patches: [{ file: "lib-warm-pool.mjs", from: "if (!fs.existsSync(dirOf(name))) await copySeasoned", to: "if (true) await copySeasoned" }], expect: [/^\(OL-c\)/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM POOL", scenarios, MUTANTS, scriptsDir, argv: A }));
