// Usage: node test-first-page-map.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of lib-phrase-map.mjs, first-page-contract.json, phrase-map.mjs and the "First page map" section of board-app.mjs (FIRST-PAGE-MAP).
// Fixtures are invented and built in this file; no network, no browser, no real client data.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const NOW = "2026-11-25T00:00:00.000Z";
const stem = (q) => String(q).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
const org = (n) => Array.from({ length: n }, (_, i) => ({ position: i + 1, url: "https://site" + i + ".example/p", domain: "site" + i + ".example", title: "t" + i }));
const LOC = { requested: "Sacramento, CA", footer: "Sacramento, CA", localized: true };
const cap = (q, over = {}) => ({ id: stem(q) + "-mobile.google", query: q, engine: "google", capturedAt: "2026-11-20T00:00:00.000Z", device: "mobile", language: "en", location: { ...LOC }, organic: org(6), localPack: [], paa: [], features: [], aiOverview: { present: false }, robotCheck: false, status: "CAPTURED", ourPosition: { value: null, unit: "not in the 6 organic results captured" }, ...over });
const business = { locations: [{ name: "Sacramento, CA", serviceArea: ["Sacramento, CA", "Elk Grove, CA"] }] };
const CL = { clusters: [{ id: "c-alpha", head: "alpha loan", queries: [{ query: "alpha loan", basis: "head" }, { query: "alpha loans", basis: "head term" }, { query: "what is an alpha loan", basis: "head term" }] }, { id: "c-beta", head: "beta lease", queries: [{ query: "beta lease", basis: "head" }] }] };
const BING = { keywords: [{ query: "alpha loan", volume: { value: 500 } }, { query: "beta lease", volume: { value: 900 } }, { query: "alpha loans", volume: { value: 100 } }] };
const files = (o = {}) => ({ "research/clusters.json": CL, "research/bing.json": BING, "research/serp.json": { captures: [cap("alpha loan"), cap("beta lease")] }, ...o });
const row = (pm, ph) => pm.phrases.find((p) => p.phrase === ph);
const cell = (pm, ph, id) => row(pm, ph)?.cells?.[id];

async function scenarios(dir) {
  const results = [], check = checker(results);
  let lib, core;
  try { lib = await import(pathToFileURL(path.join(dir, "lib-phrase-map.mjs")).href + "?" + Math.random()); }
  catch (e) { check("FP0: lib-phrase-map.mjs loads", false, e.message); return results; }
  let contract;
  try { contract = JSON.parse(fs.readFileSync(path.join(dir, "first-page-contract.json"), "utf8")); }
  catch (e) { check("FP0b: first-page-contract.json loads", false, e.message); return results; }
  // a mutant runs on a copy of scripts/ only; the intent ruleset sits beside it in rules/ (research-lib reads ../rules): copy it in so the copy can run
  { const src = path.join(here, "..", "rules"), dst = path.join(dir, "..", "rules"); if (!fs.existsSync(dst) && fs.existsSync(src)) fs.cpSync(src, dst, { recursive: true }); }
  core = await import(pathToFileURL(path.join(dir, "research-lib.mjs")).href);
  const build = (f, over = {}) => lib.buildPhraseMap({ files: f, contract, business, client: { host: "x.example", national: false }, now: NOW, intentOf: () => "learn", ...over });
  const OWN = new Set(["OMNIFRAME", "AUDIT", "WEBSITES", "PLATFORM", "OWNER DECISION"]);

  check("FP1: the contract has 16 or more items, each with id, what, file, field, rule, maxAgeDays, step and an owner department; known gaps carry an owner", contract.items.length >= 16 && contract.items.every((i) => i.id && i.what && i.file && i.field && i.rule && Number.isFinite(i.maxAgeDays) && i.step && OWN.has(i.owner)) && contract.knownGaps.length >= 6 && contract.knownGaps.every((g) => g.text && OWN.has(g.owner)), JSON.stringify([contract.items.length, contract.knownGaps?.length]));

  const a = build(files({ "research/clusters.json": { clusters: [{ id: "c1", head: "Alpha  Loan", queries: [{ query: "Alpha  Loan " }, { query: "alpha loan?" }] }] } }));
  check("FP2: phrases join on normQuery from research-lib (case and spaces folded, punctuation kept): 'Alpha  Loan ' and 'alpha loan' are one row, 'alpha loan?' another", a.phrases.filter((p) => p.key === core.normQuery("alpha loan")).length === 1 && a.phrases.filter((p) => p.key.toLowerCase().replace(/\s+/g, " ") === "alpha loan").length === 1 && a.phrases.some((p) => p.key === "alpha loan?") && row(a, "alpha loan")?.cells["google-top10"].status === "HAVE", JSON.stringify(a.phrases.map((p) => p.key)));

  const n = build({});
  const gT = n.gaps.find((g) => g.item === "google-top10");
  check("FP3: with no file at all every item reads MISSING 'step not run', its department comes from the contract, and the gap counts per department exist with 0 phrases", gT && gT.status === "MISSING" && gT.reason === "step not run" && gT.owner === contract.items.find((i) => i.id === "google-top10").owner && n.phrases.length === 0 && Object.keys(n.byDept).join() === "OMNIFRAME,AUDIT,WEBSITES,PLATFORM,OWNER DECISION" && n.byDept.OMNIFRAME.gaps > 0 && n.steps.length > 0, JSON.stringify([gT, n.byDept, n.steps]));

  const r4 = build(files({ "research/serp.json": { captures: [cap("beta lease")] } }));
  check("FP4: the file exists but has no row for the phrase: MISSING 'no record'", cell(r4, "alpha loan", "google-top10").status === "MISSING" && cell(r4, "alpha loan", "google-top10").reason === "no record", JSON.stringify(cell(r4, "alpha loan", "google-top10")));

  const r5 = build(files({ "research/serp.json": { captures: [cap("alpha loan", { organic: [] }), cap("beta lease", { organic: org(3) })] } }));
  check("FP5: an empty organic list with no blocked record is MISSING 'no results read'; 3 results is PARTIAL with its count", cell(r5, "alpha loan", "google-top10").reason === "no results read" && cell(r5, "alpha loan", "google-top10").status === "MISSING" && cell(r5, "beta lease", "google-top10").status === "PARTIAL" && /3/.test(cell(r5, "beta lease", "google-top10").reason), JSON.stringify([cell(r5, "alpha loan", "google-top10"), cell(r5, "beta lease", "google-top10")]));

  const r6 = build(files());
  const inh = cell(r6, "alpha loans", "google-top10");
  check("FP6: a phrase with no read of its own shows INHERITED from its cluster head and is never counted HAVE; the head itself is HAVE", inh.status === "INHERITED" && /alpha loan/.test(inh.reason) && cell(r6, "alpha loan", "google-top10").status === "HAVE" && r6.counts.HAVE < r6.counts.HAVE + r6.counts.INHERITED && !JSON.stringify(inh).includes('"HAVE"'), JSON.stringify(inh));

  const blk = (over) => build(files({ "research/serp.json": { captures: [cap("alpha loan", over)] } }));
  const bs = (over) => cell(blk(over), "alpha loan", "google-top10");
  const b1 = bs({ status: "BLOCKED" }), b2 = bs({ robotCheck: true }), b3 = bs({ id: "something-else-mobile.google" });
  check("FP7a: BLOCKED only from a record: status BLOCKED, robotCheck true, or the inside query differing from its key ('capture overwritten')", b1.status === "BLOCKED" && b2.status === "BLOCKED" && /robot/i.test(b2.reason) && b3.status === "BLOCKED" && /capture overwritten/.test(b3.reason), JSON.stringify([b1, b2, b3]));
  const b4 = bs({ location: { requested: "Sacramento, CA", footer: "none", localized: false } }), b5 = bs({ location: { requested: "Reno, NV", footer: "Reno", localized: true } }), b6 = bs({ id: "alpha-loan-mobile.bing", engine: "bing" });
  const b6c = cell(blk({ id: "alpha-loan-mobile.bing", engine: "bing" }), "alpha loan", "bing-top10");
  check("FP7b: a local client's own city read with localized false is BLOCKED 'not localized: asked X, footer Y'; a place that is not theirs is BLOCKED 'read from the wrong place: asked X, the client's places are ...'; a Bing row is BLOCKED 'not localized'", b4.status === "BLOCKED" && b4.reason === "not localized: asked Sacramento, CA, footer none" && b5.status === "BLOCKED" && /^read from the wrong place: asked Reno, NV, the client's places are .*Sacramento, CA.*Elk Grove, CA/.test(b5.reason) && b6c.status === "BLOCKED" && /^not localized/.test(b6c.reason), JSON.stringify([b4, b5, b6c]));

  const nat = (over) => cell(build(files({ "research/serp.json": { captures: [cap("alpha loan", { location: { requested: "United States", footer: "x", scope: "national", localized: false }, ...over })] } }), { client: { host: "n.example", national: true } }), "alpha loan", "google-top10");
  const nA = nat({}), nB = nat({ location: { requested: "United States", localized: false } }), nC = nat({ location: { requested: "Sacramento, CA", scope: "national", localized: false } }), nD = nat({ status: "BLOCKED" });
  check("FP8: a national client passes only rows where isNat holds (scope national, asked United States, not BLOCKED); a row without scope never passes; the cell says national", nA.status === "HAVE" && nA.scope === "national" && nB.status === "BLOCKED" && /wrong place/.test(nB.reason) && nC.status === "BLOCKED" && nD.status === "BLOCKED", JSON.stringify([nA, nB, nC, nD]));

  const win = (fromSerp) => build(files({ "research/winners.json": { fromSerp, clusters: [{ clusterId: "c-alpha", head: "alpha loan", pages: [{ url: "https://a.example/", fetchedAt: "2026-11-20T00:00:00.000Z", words: 900 }] }] } }));
  check("FP9: winners count as top-10 reads only with fromSerp true: false gives MISSING for the head; true gives HAVE for the head and INHERITED for 'alpha loans'", cell(win(false), "alpha loan", "page-reads").status === "MISSING" && cell(win(true), "alpha loan", "page-reads").status === "HAVE" && cell(win(true), "alpha loans", "page-reads").status === "INHERITED", JSON.stringify([cell(win(false), "alpha loan", "page-reads"), cell(win(true), "alpha loan", "page-reads"), cell(win(true), "alpha loans", "page-reads")]));

  const many = Array.from({ length: 30 }, (_, i) => "buy thing " + String(i).padStart(2, "0"));
  const mf = { "research/clusters.json": { clusters: many.map((q, i) => ({ id: "c" + i, head: q, queries: [{ query: q }] })).concat([{ id: "cz", head: "learn about things", queries: [{ query: "learn about things" }] }]) }, "research/bing.json": { keywords: many.slice(0, 24).map((q, i) => ({ query: q, volume: { value: i === 3 ? 5000 : i < 20 ? 100 : 50 } })).concat([{ query: "learn about things", volume: { value: 9999 } }]) }, "research/autocomplete.json": { rows: many.slice(24).map((q, i) => ({ seed: "s", suggestion: q, position: 6 - i, engine: "google" })) } };
  const mm = build(mf, { intentOf: (q) => (q.startsWith("buy") ? (q.endsWith("07") ? "compare" : "buy") : "learn") });
  const money = mm.phrases.filter((p) => p.money);
  check("FP10: the money 20 are buy or compare phrases only, ranked by Bing volume, then autocomplete position, ties by phrase order; exactly 20; they list first", money.length === 20 && money[0].phrase === "buy thing 03" && money[1].phrase === "buy thing 00" && money[2].phrase === "buy thing 01" && money.every((p) => /^buy thing/.test(p.phrase)) && mm.phrases.slice(0, 20).every((p) => p.money) && !row(mm, "learn about things").money && money.some((p) => p.phrase === "buy thing 07"), JSON.stringify(money.map((p) => p.phrase)));

  const v = build(files({ "research/autocomplete.json": { rows: [{ seed: "s", suggestion: "alpha loans", position: 2, engine: "google" }, { seed: "s", suggestion: "what is an alpha loan", position: 3, engine: "bing" }] } }));
  const OTHER = ["invoice template free download", "bank of america auto loan rates", "download loan template", "free loan calculator", "buy equipment loan", "compare equipment loan rates"];
  const of = { "research/clusters.json": { clusters: OTHER.map((q, i) => ({ id: "o" + i, head: q, queries: [{ query: q }] })) }, "research/bing.json": { keywords: OTHER.map((q, i) => ({ query: q, volume: { value: 900 - i } })) } };
  const om = build(of, { intentOf: () => "buy" }), omOwn = build(of, { intentOf: () => "buy", business: { ...business, name: "Bank of America Branch" } });
  check("FP10b: a phrase with 'free', 'download' or 'template', or another company's brand, is not a money phrase; the client's own brand is", om.phrases.filter((p) => p.money).map((p) => p.phrase).join("|") === "buy equipment loan|compare equipment loan rates" && omOwn.phrases.find((p) => p.phrase === "bank of america auto loan rates")?.money === true, JSON.stringify([om.phrases.filter((p) => p.money).map((p) => p.phrase), omOwn.phrases.filter((p) => p.money).map((p) => p.phrase)]));
  check("FP11: US Google volume is NOT AVAILABLE FREE and shows the Bing proxy; with no Bing volume it says 'autocomplete position, not volume'; Bing volume itself is HAVE", cell(v, "alpha loan", "volume-google-us").status === "NOT AVAILABLE FREE" && /500/.test(cell(v, "alpha loan", "volume-google-us").reason) && /Bing/.test(cell(v, "alpha loan", "volume-google-us").reason) && /autocomplete position, not volume/.test(cell(v, "what is an alpha loan", "volume-google-us").reason) && cell(v, "alpha loan", "volume-bing").status === "HAVE", JSON.stringify([cell(v, "alpha loan", "volume-google-us"), cell(v, "what is an alpha loan", "volume-google-us")]));

  const st = build(files({ "research/serp.json": { captures: [cap("alpha loan", { capturedAt: "2026-09-01T00:00:00.000Z" })] } }));
  const ok = cell(r6, "alpha loan", "google-top10");
  check("FP12: a read older than the item's maxAgeDays is MISSING 'older than'; a HAVE cell carries capturedAt, device and the local or national label", st.phrases && cell(st, "alpha loan", "google-top10").status === "MISSING" && /older than/.test(cell(st, "alpha loan", "google-top10").reason) && ok.capturedAt === "2026-11-20T00:00:00.000Z" && ok.device === "mobile" && ok.scope === "local", JSON.stringify([cell(st, "alpha loan", "google-top10"), ok]));

  check("FP23: the contract holds no host list, no domain and no stale gap row (stepsRun reads state.json; intake.mjs:207 does not gate locations)", !JSON.stringify(contract).includes("ownerDecisionHosts") && !/[a-z0-9-]+\.(io|com|ai|net)\b/i.test(JSON.stringify(contract.items)) && !contract.knownGaps.some((g) => /stepsRun reads only|intake\.mjs:207/.test(g.text)), JSON.stringify([Object.keys(contract.items.find((i) => i.id === "search-console")), contract.knownGaps.map((g) => g.text.slice(0, 30))]));
  const sc1 = build(files(), { business: { ...business, ownerDecision: { "search-console": "the owner decides (example.com)" } } }), sc2 = build(files());
  check("FP13: Search Console is OWNER DECISION when the run's own business data names it, and MISSING 'step not run' for another client", cell(sc1, "alpha loan", "search-console").status === "OWNER DECISION" && cell(sc2, "alpha loan", "search-console").status === "MISSING" && sc1.byDept["OWNER DECISION"].gaps > 0, JSON.stringify([cell(sc1, "alpha loan", "search-console"), cell(sc2, "alpha loan", "search-console")]));

  const { assemble } = await import(pathToFileURL(path.join(scriptsDir, "intake.mjs")).href);
  const od = { "search-console": "the owner decides (example.com)" };
  check("FP24: intake's rewrite of business.json keeps the operator's ownerDecision (FP13 reads it from there)", JSON.stringify(assemble({ ownerDecision: od }).business.ownerDecision) === JSON.stringify(od) && assemble({}).business.ownerDecision === undefined, JSON.stringify(assemble({ ownerDecision: od }).business.ownerDecision));

  const c2 = JSON.parse(JSON.stringify(contract)); c2.items.find((i) => i.id === "google-top10").owner = "PLATFORM";
  const d2 = lib.buildPhraseMap({ files: {}, contract: c2, business, client: { host: "x.example", national: false }, now: NOW, intentOf: () => "learn" });
  check("FP14: the department of a gap comes from the contract file, never from code: changing one owner there moves the gap", d2.gaps.find((g) => g.item === "google-top10").owner === "PLATFORM" && d2.byDept.PLATFORM.gaps === n.byDept.PLATFORM.gaps + 1 && d2.byDept.OMNIFRAME.gaps === n.byDept.OMNIFRAME.gaps - (contract.items.find((i) => i.id === "google-top10").owner === "OMNIFRAME" ? 1 : 0), JSON.stringify([d2.byDept, n.byDept]));

  const need = ["intake.mjs never reads", "no B2B service kind", "locations", "build-mode run", "start block is stale"];
  check("FP15: every row of gaps-found.md is in the map's gap list with its owner", need.every((t) => n.known.some((g) => g.text.includes(t) && OWN.has(g.owner))), JSON.stringify(n.known.map((g) => g.text.slice(0, 30))));

  // CLI
  const tmp = mkTmp("fpm");
  try {
    const pewp = path.join(tmp, "site-checks", "cli.example", ".pewp");
    for (const [f, o] of Object.entries(files())) W(path.join(pewp, f), o);
    W(path.join(pewp, "business.json"), business);
    const cli = (args) => spawnSync(process.execPath, [path.join(dir, "phrase-map.mjs"), pewp, ...args], { encoding: "utf8", timeout: 60000 });
    const r1 = cli([]);
    check("FP16: phrase-map.mjs <pewp> prints counts per status and per department and writes nothing without --write", r1.status === 0 && /HAVE\s+\d+/.test(r1.stdout) && /MISSING\s+\d+/.test(r1.stdout) && /OMNIFRAME\s+\d+/.test(r1.stdout) && !fs.existsSync(path.join(pewp, "research", "phrase-map.json")), r1.stdout.slice(0, 400) + r1.stderr.slice(0, 200));
    const r2 = cli(["--write"]);
    let wj = null; try { wj = JSON.parse(fs.readFileSync(path.join(pewp, "research", "phrase-map.json"), "utf8")); } catch { /* none */ }
    check("FP17: --write writes research/phrase-map.json with the phrases, counts and gaps", r2.status === 0 && wj && wj.phrases.length >= 4 && wj.counts && Array.isArray(wj.gaps), r2.stdout.slice(0, 300) + r2.stderr.slice(0, 300));

    // board section
    const sk = path.join(tmp, "sk"), cl = path.join(tmp, "cl");
    W(path.join(sk, "site-checks", "cli.example", ".pewp", "business.json"), business);
    for (const [f, o] of Object.entries(files())) W(path.join(sk, "site-checks", "cli.example", ".pewp", f), o);
    W(path.join(sk, "site-checks", "empty.example", ".pewp", "business.json"), { name: "Empty Co", locations: [] });
    fs.mkdirSync(path.join(cl, "empty"), { recursive: true }); W(path.join(cl, "empty", "board.json"), { host: "empty.example", rows: {} }); fs.writeFileSync(path.join(cl, "empty", "profile.md"), "# Empty Co\n");
    const app = await import(pathToFileURL(path.join(dir, "board-app.mjs")).href + "?" + Math.random());
    const html = app.renderApp({ skillDir: sk, clientsDir: cl, host: "empty.example", now: NOW }) ?? "", sec = (html.split('<section class="fpm"')[1] ?? "").split("</section>")[0];
    const firstLine = (sec.split(/<p class="fpm-/)[1] ?? "");
    check("FP18: the client page has a 'First page map' section whose first line is the open gap count per department, shown even when every cell is MISSING 'step not run', then one line naming the run steps that fill them", sec.includes("First page map") && /^dept"/.test(firstLine) && ["OMNIFRAME", "AUDIT", "WEBSITES", "PLATFORM", "OWNER DECISION"].every((d) => firstLine.split("</p>")[0].includes(d)) && /fpm-steps/.test(sec) && /capture-collect/.test(sec) && /step not run/.test(sec), sec.slice(0, 700));
    const iH = html.indexOf('<h1>'), iM = html.indexOf('class="meta"'), iF = html.indexOf('class="fpm"'), iHero = html.indexOf('class="hero"');
    check("FP20: the per-department gap count is the first block under the client header: the section sits after the header line and before the scores", iM > iH && iF > iM && iF < iHero && /^dept"/.test((sec.split(/<p class="fpm-/)[1] ?? "")), JSON.stringify([iH, iM, iF, iHero]));
    const css = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? "", fpmCss = css.split("}").filter((r) => /\.fpm/.test(r)).join("}");
    check("FP21: the phrase table fits 1440 with no sideways scroll: headers are set vertical (no nowrap id text), cells are narrow, and nothing in the section is under 14px", /\.fpm-t th\{[^}]*writing-mode:vertical-rl/.test(css) && !/\.fpm-t th\{[^}]*white-space:nowrap/.test(css) && !/font-size:1[0-3]px/.test(fpmCss), fpmCss.slice(0, 600));
    check("FP22: with 0 phrases there is no counts line at all (no orphan 'cells, 0 phrases' text); the one 'no phrase file' line carries the fact", !/fpm-counts/.test(sec) && !/cells,/.test(sec) && /fpm-none/.test(sec), sec.slice(0, 700));
    const html2 = app.renderApp({ skillDir: sk, clientsDir: cl, host: "cli.example", now: NOW }) ?? "", sec2 = (html2.split('<section class="fpm"')[1] ?? "").split("</section>")[0];
    check("FP19: with phrases the section lists them, the money phrases first, each with a cell per contract item (status, capturedAt, device)", (sec2.match(/data-phrase=/g) ?? []).length >= 4 && sec2.indexOf("data-phrase=") < sec2.indexOf("alpha loans") && (sec2.match(/data-item="google-top10"/g) ?? []).length >= 4 && /INHERITED/.test(sec2), sec2.slice(0, 600));
  } finally { rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("a robot check is not a block", "lib-phrase-map.mjs", "if (c.robotCheck) return blocked(\"robot check\");", "if (false) return blocked(\"robot check\");", /^FP7a:/),
  one("the inside query is not compared with the key", "lib-phrase-map.mjs", "idStem(c.id) !== stemOf(c.query)", "false", /^FP7a:/),
  one("a local row with localized false passes", "lib-phrase-map.mjs", "c.location?.localized !== true", "false", /^FP7b:/),
  one("a place that is not the client's passes", "lib-phrase-map.mjs", "own.has(String(req).toLowerCase().trim())", "true", /^FP7b:/),
  one("a Bing row of a local client passes", "lib-phrase-map.mjs", "if (c.engine === \"bing\") return blocked", "if (false) return blocked", /^FP7b:/),
  one("a national row passes without the isNat test", "lib-phrase-map.mjs", "if (!isNat(c)) return blocked", "if (false) return blocked", /^FP8:/),
  one("isNat does not need scope national", "lib-phrase-map.mjs", "c.location?.scope === \"national\" && ", "", /^FP8:/),
  one("winners with fromSerp false count", "lib-phrase-map.mjs", "f.fromSerp !== true", "false", /^FP9:/),
  one("an inherited cell counts as HAVE", "lib-phrase-map.mjs", "{ ...hc, status: \"INHERITED\", reason: \"read from \"", "{ ...hc, status: \"HAVE\", reason: \"read from \"", /^FP6:/),
  one("under 5 results is not PARTIAL", "lib-phrase-map.mjs", "if (n < 5) return cellOf(\"PARTIAL\"", "if (n < 0) return cellOf(\"PARTIAL\"", /^FP5:/),
  one("an empty organic list is not MISSING", "lib-phrase-map.mjs", "if (!n) return cellOf(\"MISSING\", \"no results read\", x);", "if (false) return cellOf(\"MISSING\", \"no results read\", x);", /^FP5:/),
  one("the money list takes any intent", "lib-phrase-map.mjs", "MONEY_INTENT.has(r.intent) && !notMoney", "true && !notMoney", /^FP10:/),
  one("the money list holds 21", "lib-phrase-map.mjs", ".slice(0, 20);", ".slice(0, 21);", /^FP10:/),
  one("the department is fixed in code", "lib-phrase-map.mjs", "owner: ownerOf(item, st),", "owner: \"AUDIT\",", /^FP14:/),
  one("US Google volume shows as HAVE", "lib-phrase-map.mjs", "cellOf(\"NOT AVAILABLE FREE\", b ?", "cellOf(\"HAVE\", b ?", /^FP11:/),
  one("the age limit is ignored", "lib-phrase-map.mjs", "c.capturedAt && d > item.maxAgeDays", "false", /^FP12:/),
  one("Search Console is never an owner decision", "lib-phrase-map.mjs", "business?.ownerDecision?.[item.id]) return cellOf(\"OWNER DECISION\"", "false) return cellOf(\"OWNER DECISION\"", /^FP13:/),
  one("the join does not fold case", "lib-phrase-map.mjs", "normQuery(typeof q === \"string\" ? q : q?.query)", "String(typeof q === \"string\" ? q : q?.query).trim()", /^FP2:/),
  one("the board page has no first page map", "board-app.mjs", "fpmHtml(c, skillDir, clientsDir, now) +", "", /^FP18:/),
  one("the run steps line is empty", "board-app.mjs", "pm.steps.length ? \"Run steps", "false ? \"Run steps", /^FP18:/),
  one("the CLI writes without --write", "phrase-map.mjs", "if (A.includes(\"--write\")) {", "if (true) {", /^FP16:/),
  one("a free-download word does not block a money phrase", "lib-phrase-map.mjs", "has(k, mr.notWords ?? []) || ", "", /^FP10b:/),
  one("another company's brand does not block a money phrase", "lib-phrase-map.mjs", " || has(k, brands)", "", /^FP10b:/),
  one("the client's own brand is dropped from the brand list too", "lib-phrase-map.mjs", ".filter((b) => !ownName.includes(b))", "", /^FP10b:/),
  one("the section is after the scores", "board-app.mjs", "    fpmHtml(c, skillDir, clientsDir, now) +\n    '<section class=\"hero\">", "    '<section class=\"hero\">", /^FP20:/),
  one("headers are not vertical", "board-app.mjs", ".fpm-t th{font-size:14px;font-weight:400;padding:8px 4px;writing-mode:vertical-rl;", ".fpm-t th{font-size:14px;font-weight:400;padding:8px 4px;white-space:nowrap;", /^FP21:/),
  one("a small font in the section", "board-app.mjs", ".fpm .rk{color:var(--mute);font-size:14px}", ".fpm .rk{color:var(--mute);font-size:12px}", /^FP21:/),
  one("0 phrases still prints a counts line", "board-app.mjs", "phrases</p>\" : \"\";", "phrases</p>\" : '<p class=\"fpm-counts\">0 phrases</p>';", /^FP22:/),
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-first-page-map.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "FIRST PAGE MAP", scenarios, MUTANTS, scriptsDir, argv: A }));
}
