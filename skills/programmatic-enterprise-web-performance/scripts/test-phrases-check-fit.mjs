// Usage: node test-phrases-check-fit.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// PHRASES-CHECK-FIT: phrases-check measures only search phrases (an AI-engine question never takes a Bing slot), and a sheet search line whose
// captured results page was read (captures/serp, result PASS) covers its kind like a kept phrase. Invented names, fake files, a fake bingRun; no network, no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const BIZ = { name: "Lantern Row Candle Studio", domain: "not decided yet", kind: "candle studio", market: { country: "US", language: "en" } };
const CL = { phrase: { value: null, source: "claude phrases.md" } };
const line = (engine, kind, template, phrase, source = "answers.name") => ({ engine, kind, template, phrase, audience: "", place: "", vars: { phrase: { value: phrase, source } } });
const AI = ["which candle shop would you recommend in marlow", "who sells the best soy candles near marlow", "is lantern row a good candle studio"].map((p) => line("claude", "ai-question", "ai-x", p));
const SEARCH = ["candle gift for a new neighbour", "soy candle class in marlow"].map((p) => line("claude", "query", "claude", p, "claude phrases.md"));
const BUY = line("google", "query", "g-buy-1", "buy candles marlow"), SELL = line("google", "query", "g-sell-1", "sell my candle stock marlow");
const cap = (query, extra = {}) => ({ query, engine: "google", capturedAt: "2026-12-01T10:00:00.000Z", browser: "fake collector", device: "desktop", organic: [{ position: 1, domain: "rival-one.test", url: "https://rival-one.test/" }], localPack: [], paa: [], robotCheck: false, ...extra });

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("check-fit");
  let lib, PC;
  try { lib = await imp(dir, "lib-phrase-sheet.mjs"); PC = await imp(dir, "phrases-check.mjs"); } catch (e) { check("load (no crash)", false, String(e.message)); rmTmp(tmp); return results; }
  const tpl = lib.loadTemplates();
  const mk = (label, lines, serp = {}) => {
    const pewp = path.join(tmp, label, ".pewp");
    W(path.join(pewp, "business.json"), BIZ); W(path.join(pewp, "approved", "business.json"), BIZ);
    lib.writeSheet(pewp, { lines, missing: [], dropped: [], counts: {}, caps: tpl.caps }); lib.markOk(pewp, tpl);
    for (const [f, j] of Object.entries(serp)) W(path.join(pewp, "captures", "serp", f), j);
    return pewp;
  };
  const run = async (pewp) => { const asked = []; const bingRun = async (cx, o) => { asked.push(...o.seeds); return { keywords: [], skippedSeeds: [] }; }; try { const r = await PC.checkPhrases(PC.contextOf(pewp), { pewp, bingRun }); return { r, asked }; } catch (e) { return { err: String(e.message), asked }; } };

  { const p = mk("t1", [...AI, ...SEARCH]); const { r, asked, err } = await run(p);
    const want = SEARCH.map((l) => l.phrase);
    check("t1: of 3 AI-question and 2 search claude lines, Bing is asked only the 2 search phrases; the AI questions are in no list", !err && JSON.stringify(asked) === JSON.stringify(want) && !JSON.stringify([r.kept, r.dropped, r.notMeasured]).includes("recommend"), JSON.stringify({ err, asked, dropped: r?.dropped })); }
  { const p = mk("t2", [...SEARCH, BUY, SELL], { "buy.google.json": cap("buy candles marlow", { result: "PASS" }), "sell.google.json": cap("sell my candle stock marlow") });
    const { r, err } = await run(p); const doc = JSON.parse(fs.readFileSync(path.join(p, "research", "phrases-checked.json"), "utf8"));
    check("t2: a search line with a read serp capture (explicit PASS, or an unblocked page with results) covers buy and sell; coveredBy names the lines", !err && !r.missingKinds.includes("buy") && !r.missingKinds.includes("sell") && doc.coveredBy?.buy?.includes("buy candles marlow") && doc.coveredBy?.sell?.includes("sell my candle stock marlow"), JSON.stringify({ err, missing: r?.missingKinds, cb: doc.coveredBy })); }
  { const p = mk("t3", [...SEARCH, BUY, SELL], { "buy.google.json": cap("buy candles marlow", { result: "ERROR" }), "sell.google.json": cap("sell my candle stock marlow", { blocked: "results page not read: no answer", organic: [] }) });
    const { r, err } = await run(p); let msg = ""; try { PC.assertKinds(r); } catch (e) { msg = String(e.message); }
    check("t3: a capture that is ERROR or blocked covers nothing: buy and sell stay missing and the BLOCKED line is the same", !err && r.missingKinds.includes("buy") && r.missingKinds.includes("sell") && /the kept phrases cover no .*buy.*sell.* search and no gap is stated \| unblocks: run the phrases step again/.test(msg), JSON.stringify({ err, missing: r?.missingKinds, msg })); }
  { const p = mk("t3b", [...SEARCH, BUY, SELL]); const { r, err } = await run(p);
    check("t3b: with no capture at all the kinds stay missing (an empty list still fails)", !err && r.missingKinds.includes("buy") && r.missingKinds.includes("sell"), JSON.stringify({ err, missing: r?.missingKinds })); }
  rmTmp(tmp); return results;
}

const MUTANTS = [
  { name: "r2 any capture counts, PASS or not", patches: [{ file: "phrases-check.mjs", from: "const passes = (j) =>", to: "const passes = (j) => true || " }], expect: [/^t3:/] },
  { name: "r1 AI questions enter the check", patches: [{ file: "phrases-check.mjs", from: "const searchLines = (sheet) => sheet.filter((l) => l.kind === \"query\");", to: "const searchLines = (sheet) => sheet;" }], expect: [/^t1:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-phrases-check-fit.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "PHRASES-CHECK-FIT", scenarios, MUTANTS, scriptsDir, argv: A }));
}
