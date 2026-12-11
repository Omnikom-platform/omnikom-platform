// Usage: node test-exit-routing.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of ENGINE-F21 commit B: a Google read leaves by the socks port of the exit collect gave the job (sources.mjs), the geo is never an exit name,
// and stage 2 holds a second Google read on an exit until the first ends (stage2.mjs). No network, no browser: the reader and browserJob are stubs.
// A mutant copy of scripts/ has no collector/: a mutant patches a temp copy of collector/src (file, from, to).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SRC = process.env.PEWP_SRC || path.resolve(here, "..", "collector", "src");   // a mutant copy of scripts/ has no collector/: main sets PEWP_SRC to the real one
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("exitrouting");
  try {
    let src = SRC;
    if (mu?.srcPatch) {
      src = path.join(tmp, "collector", "src");
      fs.cpSync(SRC, src, { recursive: true });
      fs.symlinkSync(path.resolve(SRC, "..", "..", "scripts"), path.join(tmp, "scripts"), "junction");   // the collector files import ../../scripts/lib-*
      const f = path.join(src, mu.srcPatch.file), text = fs.readFileSync(f, "utf8");
      if (text.split(mu.srcPatch.from).length - 1 !== 1) throw new Error("srcPatch target not found exactly once");
      fs.writeFileSync(f, text.replace(mu.srcPatch.from, () => mu.srcPatch.to));
    }
    const stamp = "?" + Math.random();
    const S = await import(pathToFileURL(path.join(src, "sources.mjs")).href + stamp);
    const S2 = await import(pathToFileURL(path.join(src, "stage2.mjs")).href + stamp);
    // B1 + B3
    const seen = [];
    const stub = async (o) => { seen.push(o); return { serp: [], footerCity: "x" }; };
    for (const e of ["us2", "us3"]) await S.serpViaUsBrowser?.({ type: "serp", egress: e, s: { query: "q " + e, city: "c" } }, stub).catch(() => {});
    check("B1: a job on us2 reaches the reader with port 1082", seen[0]?.socksPort === 1082, JSON.stringify(seen[0]));
    check("B1: a job on us3 reaches the reader with port 1083", seen[1]?.socksPort === 1083, JSON.stringify(seen[1]));
    check("B3: geo is never an exit name", seen.length === 2 && seen.every((o) => !/^us\d?$/i.test(String(o.geo ?? "")) ), JSON.stringify(seen.map((o) => o.geo)));
    // B2: 8 Google jobs on 2 exits, concurrency 5, each read takes 30 ms
    const live = new Map(); let maxOne = 0, maxAll = 0, all = 0;
    const browserJob = async (j) => {
      const n = (live.get(j.egress) || 0) + 1; live.set(j.egress, n); all++; maxOne = Math.max(maxOne, n); maxAll = Math.max(maxAll, all);
      await sleep(30); live.set(j.egress, n - 1); all--; return { result: "OK" };
    };
    const jobs = Array.from({ length: 8 }, (_, i) => ({ type: "serp", egress: i % 2 ? "us2" : "us", s: { query: "q" + i, city: "c" } }));
    await S2.runStage2({ jobs, concurrency: 5, browserJob, swap: (fn, e) => fn(e), log: () => {} }).catch(() => {});
    check("B2: never two Google reads on one exit at once under concurrency 5", maxOne === 1, "max on one exit " + maxOne);
    check("B2: different exits still read side by side", maxAll === 2, "max at once " + maxAll);
    const cs = fs.readFileSync(path.join(src, "collect.mjs"), "utf8");
    check("B2: collect gives stage 2 its option as a cap on the live exits", /runStage2\(\{[^)]*concurrency: laneCap\(concurrency, exits\.length\)/.test(cs) && /concurrency = null/.test(cs), "collect.mjs runStage2 call");
    // C3 + C4: the option is a cap of min(option, live exits); no option = one lane per live exit
    const XM = await import(pathToFileURL(path.join(src, "exits.mjs")).href + stamp);
    const live5 = ["us", "us2", "us3", "us4", "us5"]; let one = 0, many = 0;
    const bj5 = async () => { one++; many = Math.max(many, one); await sleep(30); one--; return { result: "OK" }; };
    const jobs5 = Array.from({ length: 10 }, (_, i) => ({ type: "serp", egress: live5[i % 5], s: { query: "q" + i, city: "c" } }));
    await S2.runStage2({ jobs: jobs5, concurrency: XM.laneCap?.(2, 5), browserJob: bj5, swap: (fn, e) => fn(e), log: () => {} }).catch(() => {});
    check("C3: option 2 over five live exits runs at most 2 Google reads at once", XM.laneCap?.(2, 5) === 2 && many === 2, "cap " + XM.laneCap?.(2, 5) + ", max at once " + many);
    check("C3: an option above the live exits is held to the live exits", XM.laneCap?.(9, 3) === 3, String(XM.laneCap?.(9, 3)));
    check("C4: no option uses the live-exit count", XM.laneCap?.(null, 5) === 5 && XM.laneCap?.(undefined, 4) === 4 && XM.laneCap?.(0, 2) === 2, JSON.stringify([XM.laneCap?.(null, 5), XM.laneCap?.(undefined, 4), XM.laneCap?.(0, 2)]));
    // B4: a read that transport.swapOnCatch moves to another exit holds the exit it now uses: it waits for that exit's read in flight
    const T = await import(pathToFileURL(path.join(src, "transport.mjs")).href + stamp);
    const live4 = new Map(); let max4 = 0; const swapped4 = [];
    const bj4 = async (j) => {
      if (j.s.query === "fail" && j.egress === "us") { await sleep(5); throw new Error("socks reset"); }
      const n = (live4.get(j.egress) || 0) + 1; live4.set(j.egress, n); max4 = Math.max(max4, n);
      if (j.s.query === "fail") swapped4.push(j.egress);
      await sleep(60); live4.set(j.egress, n - 1); return { result: "OK" };
    };
    const jobs4 = [{ type: "serp", egress: "us", s: { query: "fail", city: "c" } }, { type: "serp", egress: "us2", s: { query: "long", city: "c" } }];
    await S2.runStage2({ jobs: jobs4, concurrency: 2, browserJob: bj4, swap: (fn, e, ctx, opts) => T.swapOnCatch(fn, e, ["us", "us2"], ctx, opts), log: () => {} }).catch(() => {});
    check("B4: a read swapped to another exit waits for that exit's read in flight", swapped4[0] === "us2" && max4 === 1, "swapped to " + swapped4[0] + ", max on one exit " + max4);
  } finally {
    const link = path.join(tmp, "scripts");
    try { if (fs.lstatSync(link).isSymbolicLink()) { try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); } } } catch {}   // drop the junction first: never recurse into the real scripts/
    rmTmp(tmp);
  }
  return results;
}

const MUTANTS = [
  { name: "socksPort dropped (falls back to 1081)", patches: [], srcPatch: { file: "sources.mjs", from: "socksPort: portForExit(job.egress) ?? undefined", to: "geo: 'US'" }, expect: [/^B1:/] },
  { name: "the exit name is passed as geo again", patches: [], srcPatch: { file: "sources.mjs", from: "socksPort: portForExit(job.egress) ?? undefined", to: "socksPort: portForExit(job.egress) ?? undefined, geo: job.egress" }, expect: [/^B3:/] },
  { name: "concurrency not bound per exit", patches: [], srcPatch: { file: "stage2.mjs", from: "const next = (tails.get(e) || Promise.resolve()).then(() => fn());", to: "const next = Promise.resolve().then(() => fn());" }, expect: [/^B2: never/] },
  { name: "one lock for every exit", patches: [], srcPatch: { file: "stage2.mjs", from: "tails.get(e) || Promise.resolve()", to: "tails.get('all') || Promise.resolve()" }, expect: [/^B2: never/] },
  { name: "stage 2 keeps its fixed concurrency", patches: [], srcPatch: { file: "collect.mjs", from: "concurrency: laneCap(concurrency, exits.length),", to: "concurrency,", }, expect: [/^B2: collect/] },
  { name: "the concurrency cap is ignored", patches: [], srcPatch: { file: "exits.mjs", from: "Math.min(Math.floor(n), live)", to: "live" }, expect: [/^C3: option 2/] },
  { name: "a swapped read is held on the exit it left", patches: [], srcPatch: { file: "stage2.mjs", from: "return onExit(e, async", to: "return onExit(j.egress, async" }, expect: [/^B4:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-exit-routing.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.env.PEWP_SRC ??= SRC;
  if (A.includes("--targets-only")) {
    const bad = MUTANTS.filter((m) => m.srcPatch && fs.readFileSync(path.join(SRC, m.srcPatch.file), "utf8").split(m.srcPatch.from).length - 1 !== 1);
    for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name + " (test-exit-routing.mjs): ../collector/src/" + m.srcPatch.file);
    if (bad.length) { console.log("TARGETS-ONLY test-exit-routing.mjs: " + MUTANTS.length + " mutants, " + bad.length + " missing"); process.exit(1); }
  }
  process.exit(await main({ label: "EXIT-ROUTING", scenarios, MUTANTS, scriptsDir, argv: A }));
}
