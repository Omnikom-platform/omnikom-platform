// PROFILE-WARM phase A test (written red first). Usage: node --import <netguard-import.mjs url> test-warm-launcher.mjs [--scripts <dir>] [--no-mutants]
// Stub launchers throw; nothing here reaches Edge or the internet.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const fail = async (p) => { try { await p; return null; } catch (e) { return e; } };
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const READER = "../collector/src/us-browser-reader.mjs";
const spawnLog = [];
const stubDeps = (extra = {}) => ({
  spawn: () => { spawnLog.push("spawn"); throw new Error("stub launcher: no browser in tests"); },
  exitIsUS: async () => ({ ok: true, loc: "US", ip: "0.0.0.0", exit: "us" }),
  killByProfile: () => {},
  ...extra,
});
async function scenarios(dir) {
  const results = [], check = checker(results);
  const r = await import(pathToFileURL(path.resolve(dir, READER)).href + "?" + Math.random());
  const t = mkTmp("warmlaunch");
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
  } finally { rmTmp(t); }

  // the headless Google jobs move to the warm Edge launcher: a fake records the call, the headless reader throws
  const s = await import(pathToFileURL(path.resolve(dir, "../collector/src/sources.mjs")).href + "?" + Math.random());
  const x = await import(pathToFileURL(path.resolve(dir, "../collector/src/sources-extra.mjs")).href + "?" + Math.random());
  const headless = async () => { throw new Error("HEADLESS reader reached for a Google job"); };
  const calls = [];
  const warmRead = async (o) => { calls.push(o); return { serp: { organic: [{ title: "a", url: "https://a.example/" }], resultStats: "1 result" }, footerCity: null }; };
  for (const [label, job] of [
    ["serp", { type: "serp", s: { query: "plain query", city: "x", canonical: "x" }, egress: "us" }],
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

const MUTANTS = [];   // m1-m5, g1-g2 are written in PHASE B (the code they patch does not exist yet)
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM LAUNCHER", scenarios, MUTANTS, scriptsDir, argv: A }));
