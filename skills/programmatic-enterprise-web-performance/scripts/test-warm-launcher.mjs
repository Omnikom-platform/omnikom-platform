// PROFILE-WARM phase A test (written red first). Usage: node --import <netguard-import.mjs url> test-warm-launcher.mjs [--scripts <dir>] [--no-mutants]
// Stub launchers throw; nothing here reaches Edge or the internet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-warm-launcher.mjs [--scripts <dir>] [--no-mutants]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const fail = async (p) => { try { await p; return null; } catch (e) { return e; } };
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const SRC = process.env.PEWP_SRC || path.resolve(here, "..", "collector", "src");   // a scripts-only mutant copy has no collector beside it: PEWP_SRC (or a srcPatch copy) names it
const spawnLog = [];
const stubDeps = (extra = {}) => ({
  spawn: () => { spawnLog.push("spawn"); throw new Error("stub launcher: no browser in tests"); },
  exitIsUS: async () => ({ ok: true, loc: "US", ip: "0.0.0.0", exit: "us" }),
  killByProfile: () => {},
  ...extra,
});
async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const t = mkTmp("warmlaunch");
  let src = SRC;
  if (mu && mu.srcPatch) {   // the fault goes into a temp copy of the collector source; its ../../scripts is a junction to the real scripts
    src = path.join(t, "collector", "src");
    fs.cpSync(SRC, src, { recursive: true });
    fs.symlinkSync(path.resolve(SRC, "..", "..", "scripts"), path.join(t, "scripts"), "junction");
    for (const p of [].concat(mu.srcPatch)) {
      const f = path.join(src, p.file), text = fs.readFileSync(f, "utf8");
      if (text.split(p.from).length - 1 !== 1) throw new Error("srcPatch target not found exactly once: " + p.from.slice(0, 40));
      fs.writeFileSync(f, text.replace(p.from, () => p.to));
    }
  }
  const r = await import(pathToFileURL(path.join(src, "us-browser-reader.mjs")).href + "?" + Math.random());
  try {
    const mk = (name, state) => { const d = path.join(t, name); writeFile(path.join(d, "profile.json"), state ? { state, exit: "us", warmedAt: 1 } : {}); return d; };
    check("us-browser-reader exports ProfileNotWarm", typeof r.ProfileNotWarm === "function", "export missing: " + Object.keys(r).join(","));
    for (const [label, d] of [["cold", mk("c", "cold")], ["worn", mk("w", "worn")], ["unmarked (no state)", mk("u", null)]]) {
      spawnLog.length = 0;
      const e = await fail(r.withEdge({ profileDir: d, deps: stubDeps() }, async () => "ran"));
      check("withEdge on a " + label + " profile throws ProfileNotWarm and the fake spawn is never called (m2)", e && e.name === "ProfileNotWarm" && spawnLog.length === 0, "threw " + (e && e.name) + ": " + (e && String(e.message).slice(0, 80)) + "; spawn calls " + spawnLog.length);
    }
    spawnLog.length = 0;
    const e0 = await fail(r.withEdge({ deps: stubDeps() }, async () => "ran"));
    check("withEdge with no kept profile (the old throwaway dir) is refused before spawn", e0 && e0.name === "ProfileNotWarm" && spawnLog.length === 0, "threw " + (e0 && e0.name) + "; spawn calls " + spawnLog.length);
    spawnLog.length = 0;
    const e1 = await fail(r.withEdge({ profileDir: mk("ok", "warm"), deps: stubDeps() }, async () => "ran"));
    check("a warm profile passes the check: the fake spawn IS reached (the stub then fails the launch, not the check)", spawnLog.length >= 1 && !(e1 && e1.name === "ProfileNotWarm"), "spawn calls " + spawnLog.length + "; " + (e1 && e1.name));
    spawnLog.length = 0;
    const e2 = await fail(r.withEdge({ profileDir: mk("allow", "cold"), allowCold: true, deps: stubDeps() }, async () => "ran"));
    check("only the warm step may open a cold profile (allowCold)", spawnLog.length >= 1 && !(e2 && e2.name === "ProfileNotWarm"), "spawn calls " + spawnLog.length);

    // K9b, aimed at the pool: a read waits while both warm profiles are in use (the pool answers {waitMs}), then takes the one that frees
    const order = [];
    const picks = [{ waitMs: 5 }, { waitMs: 5 }, { name: "omnikom-chrome-us-a", dir: mk("lease", "warm"), release: async () => { order.push("release"); } }];
    const pool = { pick: async (x) => { order.push("pick:" + x); return picks.shift(); }, pickAny: async (xs) => { order.push("pick:" + xs[0]); return picks.shift(); }, onHeldWall: async () => {}, onClean: () => {} };
    spawnLog.length = 0;
    const eW = await fail(r.withWarmEdge({ deps: stubDeps({ spawn: () => { order.push("spawn"); throw new Error("stub launcher: no browser in tests"); } }) }, async () => "ran", { pool, sleep: async (ms) => { order.push("sleep"); } }));
    check("(m3) a read waits while both warm profiles are in use: two sleeps, then one launch, then the release (K9b)", order.join(",") === "pick:us,sleep,pick:us,sleep,pick:us,spawn,release" && !(eW && eW.name === "ProfileNotWarm"), order.join(",") + "; " + (eW && eW.name));
    order.length = 0; picks.length = 0; picks.push(null);
    const eN = await fail(r.withWarmEdge({ deps: stubDeps() }, async () => "ran", { pool, sleep: async () => { order.push("sleep"); } }));
    check("a pool with no warm profile at all refuses at once with ProfileNotWarm: no sleep, no launch", eN && eN.name === "ProfileNotWarm" && !order.includes("sleep"), (eN && eN.name) + "; " + order.join(","));
    // ROTATE (a): the launcher leases through pickAny over the ready exits; the lease's exit sets the gate port; a caller that pins an exit keeps pick(exit)
    const seenGate = [], calls2 = [];
    const mkX = (name, exit) => { const d = path.join(t, name); writeFile(path.join(d, "profile.json"), { state: "warm", exit, warmedAt: 1 }); return d; };
    const ids = (port) => ({ ok: true, loc: "US", ip: "0.0.0.0", exit: ["us", "us2", "us3", "us4", "us5"][port - 1081] });
    const gateDeps = () => stubDeps({ exitIsUS: async (port) => { seenGate.push(port); return ids(port); } });
    const anyPool = { pick: async (x) => { calls2.push("pick:" + x); return null; }, pickAny: async (xs) => { calls2.push("pickAny:" + xs.join("/")); return { name: "omnikom-chrome-us3-a", exit: "us3", dir: mkX("l3", "us3"), release: async () => { calls2.push("release"); } }; }, onHeldWall: async () => {}, onClean: () => {} };
    await fail(r.withWarmEdge({ deps: gateDeps() }, async () => "ran", { pool: anyPool, sleep: async () => {}, exits: ["us", "us2", "us3"] }));
    check("(a) withWarmEdge leases through pickAny over the ready exits, never pick(exit) (m1)", calls2[0] === "pickAny:us/us2/us3" && !calls2.some((c) => c.startsWith("pick:")), calls2.join(","));
    check("(a) the leased exit sets the gate port (us3 = 1083)", seenGate[0] === 1083, JSON.stringify(seenGate));
    calls2.length = 0;
    const pinPool = { ...anyPool, pick: async (x) => { calls2.push("pick:" + x); return { name: "omnikom-chrome-us-a", exit: "us", dir: mkX("l1", "us"), release: async () => {} }; } };
    await fail(r.withWarmEdge({ pin: true, socksPort: 1081, deps: gateDeps() }, async () => "ran", { pool: pinPool, sleep: async () => {}, exits: ["us", "us2"] }));
    check("(a) a caller that pins its exit (pin: true) keeps pick(exit)", calls2[0] === "pick:us" && !calls2.some((c) => c.startsWith("pickAny")), calls2.join(","));
    // (f) no warm profile on any exit: ProfileNotWarm that names the warm panel, no sleep, no launch
    const nonePool = { pick: async () => null, pickAny: async () => null, onHeldWall: async () => {}, onClean: () => {} };
    spawnLog.length = 0; let slept = 0;
    const eF = await fail(r.withWarmEdge({ deps: stubDeps() }, async () => "ran", { pool: nonePool, sleep: async () => { slept++; }, exits: ["us", "us2"] }));
    check("(f) every profile of every exit needs-check or cold: ProfileNotWarm naming 'open the warm panel', no wait, no launch", eF && eF.name === "ProfileNotWarm" && /open the warm panel/.test(eF.message) && slept === 0 && spawnLog.length === 0, (eF && eF.name) + ": " + (eF && eF.message) + "; slept " + slept);
    // (g) the lane line names exit= and profile=
    const line = r.laneLine("lane1", "edge://newtab/ typed=a%20b", 51234, "us4", "omnikom-chrome-us4-b");
    check("(g) the lane log line names exit= and profile=, and keeps the lane= url= port= head the measure script reads", /^\[us-browser-reader\] lane=lane1 url=.+ port=51234 exit=us4 profile=omnikom-chrome-us4-b$/.test(line), line);
    // REVIEW (OMNIFRAME (a), gap 1): the run's exit rest and exits reach the REAL pool through the real chain stage2 -> sources.browserJob -> read -> withWarmEdge -> pickAny
    { const wp = await imp(dir, "lib-warm-pool.mjs"), pace = await imp(dir, "lib-pace.mjs");
      const st2 = await import(pathToFileURL(path.join(src, "stage2.mjs")).href + "?" + Math.random()), so = await import(pathToFileURL(path.join(src, "sources.mjs")).href + "?" + Math.random());
      const root = path.join(t, "chain"), ago = (min) => new Date(Date.now() - min * 60000).toISOString();
      for (const [e, min] of [["us", 60], ["us2", 30]]) writeFile(path.join(root, "omnikom-chrome-" + e + "-a", "profile.json"), { state: "warm", exit: e, warmedAt: 1, lastUsedAt: ago(min) });
      const realPool = wp.makeWarmPool({ root, pidAlive: () => true, copySeasoned: async () => {}, warm: async () => ({ state: "cold" }) });   // built with NO rest, like the production pool
      const runRest = pace.makeExitRest(); runRest.hold("us");   // us met a wall it could not clear earlier in this run: it rests
      const ids = (port) => ({ ok: true, loc: "US", ip: "0.0.0.0", exit: ["us", "us2", "us3", "us4", "us5"][port - 1081] });
      const viaChain = (job) => so.browserJob(job, true, { jitter: async () => {}, read: (o) => r.read({ ...o, withEdge: (eo, work) => r.withWarmEdge({ ...eo, deps: stubDeps({ exitIsUS: async (p) => ids(p) }) }, work, { pool: realPool, sleep: async () => {}, waitMaxMs: 0 }) }), readPage: async () => { throw new Error("headless reached"); } });
      await st2.runStage2({ jobs: [{ type: "index", domain: "plain.example", name: "Plain Co", egress: "us" }], concurrency: 1, minGapMs: 0, exits: ["us", "us2"], rest: runRest, sleep: async () => {}, swap: (fn, e) => fn(e), log: () => {}, browserJob: viaChain });
      const used = (e) => (readJ(path.join(root, "omnikom-chrome-" + e + "-a", "profile.json")) || {}).lastUsedAt;
      check("(a-rest) the real chain hands the run's rest to the pool: the resting exit us is never leased, us2 carries the read", Date.parse(used("us")) < Date.now() - 50 * 60000 && Date.parse(used("us2")) > Date.now() - 60000, JSON.stringify({ us: used("us"), us2: used("us2") }));
      // the way back: the exit the profile was leased from reaches stage2, so a held wall rests THAT exit and the run end report counts it
      const lines = [], rest2 = pace.makeExitRest();
      const wallChain = (job) => so.browserJob(job, true, { jitter: async () => {}, read: async () => ({ blocked: true, recovered: { wall: "sorry" }, edgePid: 7, leasedExit: "us3" }), readPage: async () => { throw new Error("headless reached"); } });
      await st2.runStage2({ jobs: [{ type: "serp", s: { query: "plain query", city: "Austin", state: "TX", canonical: "Austin, TX" }, city: "Austin", egress: "us" }], concurrency: 1, minGapMs: 0, exits: ["us", "us2", "us3"], rest: rest2, sleep: async () => {}, swap: (fn, e) => fn(e), log: (l) => lines.push(l), browserJob: wallChain });
      check("(a-rest) a held wall on the leased exit rests THAT exit (us3), not the exit stage2 asked for (us)", rest2.resting("us3") && !rest2.resting("us"), JSON.stringify({ us3: rest2.resting("us3"), us: rest2.resting("us") }));
      check("(a-rest) the job line and the run end report name the leased exit", lines.some((l) => /^job serp .* exit=us3 /.test(l)) && lines.includes("reads per exit: us=0 us2=0 us3=1"), lines.filter((l) => /^job |^reads per exit/.test(l)).join(" | ")); }
  } finally { rmTmp(t); }
  // (g) the run end report: "reads per exit: ..." counts each ready exit (10 reads over 5 exits)
  { const st = await import(pathToFileURL(path.join(SRC, "stage2.mjs")).href + "?" + Math.random());
    const names = ["us", "us2", "us3", "us4", "us5"], lines = []; let n = 0;
    const jobs = Array.from({ length: 10 }, (_, i) => ({ type: "serp", s: { query: "q" + i, city: "x", canonical: "x" }, city: "x", egress: "us" }));
    await st.runStage2({ jobs, concurrency: 5, minGapMs: 0, exits: names, sleep: async () => {}, swap: (fn, e) => fn(e), log: (l) => lines.push(l),
      browserJob: async () => ({ result: "PASS", status: 200, edgePid: ++n, leasedExit: names[(n - 1) % 5] }) });
    const rep = lines.filter((l) => l.startsWith("reads per exit:"));
    check("(g) the run end report prints one 'reads per exit:' line with a count for each of the 5 ready exits (10 reads: 2 each)", rep.length === 1 && rep[0] === "reads per exit: us=2 us2=2 us3=2 us4=2 us5=2", JSON.stringify(rep)); }

  // the headless Google jobs move to the warm Edge launcher: a fake records the call, the headless reader throws
  const s = await import(pathToFileURL(path.join(SRC, "sources.mjs")).href + "?" + Math.random());
  const x = await import(pathToFileURL(path.join(SRC, "sources-extra.mjs")).href + "?" + Math.random());
  const headless = async () => { throw new Error("HEADLESS reader reached for a Google job"); };
  const calls = [];
  const warmRead = async (o) => { calls.push(o); return { serp: { organic: [{ title: "a", url: "https://a.example/" }], resultStats: "1 result" }, footerCity: null }; };
  for (const [label, job] of [
    ["serp", { type: "serp", s: { query: "plain query", city: "Austin", state: "TX", canonical: "Austin,Texas,United States" }, egress: "us" }],
    ["site:", { type: "index", domain: "example.com", egress: "us" }],
  ]) {
    calls.length = 0;
    const e = await fail(s.browserJob(job, true, { jitter: async () => {}, read: warmRead, readPage: headless }));
    check("sources.browserJob " + label + " reads Google through the warm Edge launcher; the headless reader is never called", calls.length === 1 && !e, "launcher calls " + calls.length + (e ? "; " + String(e.message).slice(0, 80) : ""));
  }
  calls.length = 0;
  const wallRead = async (o) => { calls.push(o); return { blocked: true, wall: "sorry" }; };
  const e3 = await fail(s.browserJob({ type: "serp", s: { query: "plain query", city: "x", canonical: "x" }, egress: "us" }, true, { jitter: async () => {}, read: wallRead, readPage: headless }));
  check("a walled warm read does not fall back to the headless reader for Google", !e3, e3 && String(e3.message).slice(0, 80));
  calls.length = 0;
  const e4 = await fail(x.reputation("Plain Co", "google", "plain co", { read: headless, warmRead, pace: async () => {} }));
  check("sources-extra.reputation (google) reads through the warm launcher; the headless reader is never called", calls.length === 1 && !e4, "launcher calls " + calls.length + (e4 ? "; " + String(e4.message).slice(0, 80) : ""));
  // PIN (UNIFY slow tests): the tests above skip the real waits by seam (jitter, pace); the LIVE defaults stay 6-14 s (browserJob) and 9-15 s (reputation). Math.random is fixed to its two ends, so the pin is exact.
  const timersOf = async (rnd, fn) => { const rec = [], st = globalThis.setTimeout, rd = Math.random; Math.random = () => rnd; globalThis.setTimeout = (f, ms, ...a) => (ms >= 100 && ms < 20000 ? (rec.push(ms), st(f, 0, ...a)) : st(f, ms, ...a)); try { await fn(); } catch { /* only the timers matter */ } finally { globalThis.setTimeout = st; Math.random = rd; } return rec; };
  const jobPin = { type: "index", domain: "example.com", egress: "us" };
  const jLo = await timersOf(0, () => s.browserJob(jobPin, true, { read: warmRead, readPage: headless })), jHi = await timersOf(0.999999999, () => s.browserJob(jobPin, true, { read: warmRead, readPage: headless }));
  check("PIN: browserJob's live desync wait is still 6 s to 14 s (no jitter seam passed)", jLo[0] === 6000 && Math.round(jHi[0]) === 14000, JSON.stringify({ lo: jLo, hi: jHi }));
  const pLo = await timersOf(0, () => x.reputation("Plain Co", "google", "plain co", { read: headless, warmRead })), pHi = await timersOf(0.999999999, () => x.reputation("Plain Co", "google", "plain co", { read: headless, warmRead }));
  check("PIN: reputation's live pace is still 9 s to 15 s (no pace seam passed)", pLo[0] === 9000 && Math.round(pHi[0]) === 15000, JSON.stringify({ lo: pLo, hi: pHi }));
  return results;
}

const MUTANTS = [
  { name: "m2: a profile not marked warm still launches", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "if (!opts.allowCold && !isWarmProfile(given)) throw new ProfileNotWarm(", to: "if (false) throw new ProfileNotWarm(" }, expect: [/^withEdge on a (cold|worn|unmarked)/] },
  { name: "ROTATE m1: the launcher leases from the one exit again (pick(exit))", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "pool.pickAny(exits, { rest: rot.rest || null })", to: "pool.pick(exits[0])" }, expect: [/^\(a\) withWarmEdge leases through pickAny/] },
  { name: "REVIEW a-rest 1: stage2 does not hand the run's rest to the read", patches: [], srcPatch: { file: "stage2.mjs", from: "signal: ac.signal, rotation: { rest, exits: lane } })", to: "signal: ac.signal })" }, expect: [/^\(a-rest\) the real chain/] },
  { name: "REVIEW a-rest 2: stage2 rests the exit it asked for, not the leased one", patches: [], srcPatch: { file: "stage2.mjs", from: "const re = rec.leasedExit || e2;", to: "const re = e2;" }, expect: [/^\(a-rest\) a held wall/] },
  { name: "REVIEW a-rest 2b: the job line names the exit stage2 asked for, not the leased one", patches: [], srcPatch: { file: "stage2.mjs", from: "r.leasedExit || r.swapExit || r.usedExit", to: "r.swapExit || r.usedExit" }, expect: [/^\(a-rest\) the job line/] },
  { name: "REVIEW a-rest 3: the serp fallback drops the leased exit", patches: [], srcPatch: { file: "us-browser-fallback.mjs", from: "fb.edgePid != null ? { recovered: fb.recovered, edgePid: fb.edgePid, ...(fb.leasedExit ? { leasedExit: fb.leasedExit } : {}) }", to: "fb.edgePid != null ? { recovered: fb.recovered, edgePid: fb.edgePid }" }, expect: [/^\(a-rest\) a held wall/] },
  { name: "REVIEW a-rest 4: the launcher does not pass the rest to pickAny", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "pool.pickAny(exits, { rest: rot.rest || null })", to: "pool.pickAny(exits, {})" }, expect: [/^\(a-rest\) the real chain/] },
  { name: "m3: the wait loop is a single pick (a busy pool is not waited for)", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "while (!(lease && lease.name)) {", to: "if (!(lease && lease.name)) {" }, expect: [/^\(m3\)/] },
];
if (process.argv.includes("--targets-only")) {   // a dry check that every srcPatch target is found exactly once
  const bad = MUTANTS.filter((m) => fs.readFileSync(path.join(SRC, m.srcPatch.file), "utf8").split(m.srcPatch.from).length - 1 !== 1);
  for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name);
  if (bad.length) process.exit(1);
}
if (isMain(import.meta.url)) { process.env.PEWP_SRC ??= SRC; process.exit(await main({ label: "WARM LAUNCHER", scenarios, MUTANTS, scriptsDir, argv: A })); }