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
    const picks = [{ waitMs: 5 }, { waitMs: 5 }, { name: "omnikom-google-us-a", dir: mk("lease", "warm"), release: async () => { order.push("release"); } }];
    const pool = { pick: async (x) => { order.push("pick:" + x); return picks.shift(); }, onHeldWall: async () => {}, onClean: () => {} };
    spawnLog.length = 0;
    const eW = await fail(r.withWarmEdge({ deps: stubDeps({ spawn: () => { order.push("spawn"); throw new Error("stub launcher: no browser in tests"); } }) }, async () => "ran", { pool, sleep: async (ms) => { order.push("sleep"); } }));
    check("(m3) a read waits while both warm profiles are in use: two sleeps, then one launch, then the release (K9b)", order.join(",") === "pick:us,sleep,pick:us,sleep,pick:us,spawn,release" && !(eW && eW.name === "ProfileNotWarm"), order.join(",") + "; " + (eW && eW.name));
    order.length = 0; picks.length = 0; picks.push(null);
    const eN = await fail(r.withWarmEdge({ deps: stubDeps() }, async () => "ran", { pool, sleep: async () => { order.push("sleep"); } }));
    check("a pool with no warm profile at all refuses at once with ProfileNotWarm: no sleep, no launch", eN && eN.name === "ProfileNotWarm" && !order.includes("sleep"), (eN && eN.name) + "; " + order.join(","));
  } finally { rmTmp(t); }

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
    const e = await fail(s.browserJob(job, true, { read: warmRead, readPage: headless }));
    check("sources.browserJob " + label + " reads Google through the warm Edge launcher; the headless reader is never called", calls.length === 1 && !e, "launcher calls " + calls.length + (e ? "; " + String(e.message).slice(0, 80) : ""));
  }
  calls.length = 0;
  const wallRead = async (o) => { calls.push(o); return { blocked: true, wall: "sorry" }; };
  const e3 = await fail(s.browserJob({ type: "serp", s: { query: "plain query", city: "x", canonical: "x" }, egress: "us" }, true, { read: wallRead, readPage: headless }));
  check("a walled warm read does not fall back to the headless reader for Google", !e3, e3 && String(e3.message).slice(0, 80));
  calls.length = 0;
  const e4 = await fail(x.reputation("Plain Co", "google", "plain co", { read: headless, warmRead }));
  check("sources-extra.reputation (google) reads through the warm launcher; the headless reader is never called", calls.length === 1 && !e4, "launcher calls " + calls.length + (e4 ? "; " + String(e4.message).slice(0, 80) : ""));
  return results;
}

const MUTANTS = [
  { name: "m2: a profile not marked warm still launches", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "if (!opts.allowCold && !isWarmProfile(given)) throw new ProfileNotWarm(", to: "if (false) throw new ProfileNotWarm(" }, expect: [/^withEdge on a (cold|worn|unmarked)/] },
  { name: "m3: the wait loop is a single pick (a busy pool is not waited for)", patches: [], srcPatch: { file: "us-browser-reader.mjs", from: "while (!(lease && lease.name)) {", to: "if (!(lease && lease.name)) {" }, expect: [/^\(m3\)/] },
];
if (process.argv.includes("--targets-only")) {   // a dry check that every srcPatch target is found exactly once
  const bad = MUTANTS.filter((m) => fs.readFileSync(path.join(SRC, m.srcPatch.file), "utf8").split(m.srcPatch.from).length - 1 !== 1);
  for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name);
  if (bad.length) process.exit(1);
}
if (isMain(import.meta.url)) { process.env.PEWP_SRC ??= SRC; process.exit(await main({ label: "WARM LAUNCHER", scenarios, MUTANTS, scriptsDir, argv: A })); }