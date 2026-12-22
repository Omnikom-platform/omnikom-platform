// Usage: node test-phrases-readers-c.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// PHRASES-FROM-PREP PB2C: three readers onto the phrase sheet. e: research-seeds.mjs and research.mjs take their queries from sheetPhrases and BLOCK without "sheet ok";
// f: phrases-check.mjs puts the Claude phrases into the sheet (engine claude, source "claude phrases.md") and reads them back from it, never from seeds.json.
// Fixtures use INVENTED names and fake files; a stub stands in for claude; no network (run under netguard-import.mjs), no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { W, mkTmp, rmTmp, checker, main, runner } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const REALSKILL = path.resolve(here, "..");
const REPO = path.resolve(here, "..", "..", "..");
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const SA = "service" + "Area";
const BIZ = { name: "Lantern Row Candle Studio", domain: "not decided yet", kind: "candle studio", offer: "hand poured candles", audience: "buyers and sellers", vocabulary: ["soy candles", "candle making class"],
  competitors: ["rival-one.test"], locations: [{ name: "Main studio", [SA]: ["Marlow", "Pinecrest"] }], credentials: { brokerage: "Lantern Row Collective" }, market: { country: "US", language: "en" } };
const STUB = String.raw`
const t = process.env.STUB_RESULT; let s = ""; process.stdin.on("data", (d) => { s += d; });
process.stdin.on("end", () => { require("fs").appendFileSync(process.env.STUB_CALLS, "x\n"); process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: t, usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0.001 })); });
`;
const ROWS = [
  { phrase: "candle gift for a new neighbour", form: "problem", place: null, why: "people look for a small gift" },
  { phrase: "where can i learn to pour candles in marlow", form: "question", place: "Marlow, OR", why: "a class question" },
];

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("readers-c");
  const safe = async (label, fn) => { try { return await fn(); } catch (e) { check(label + " (no crash)", false, String(e.message || e).slice(0, 200)); return null; } };
  const lib = await safe("load lib", () => imp(dir, "lib-phrase-sheet.mjs"));
  const S1 = await safe("load research-seeds", () => imp(dir, "research-seeds.mjs"));
  const PC = await safe("load phrases-check", () => imp(dir, "phrases-check.mjs"));
  const RS = await safe("load research", () => imp(dir, "research.mjs"));
  if (!lib || !S1 || !PC || !RS) { rmTmp(tmp); return results; }
  const tpl = lib.loadTemplates();
  const mk = (label, { sheet = false, ok = false } = {}) => {
    const pewp = path.join(tmp, label, ".pewp");
    W(path.join(pewp, "business.json"), BIZ); W(path.join(pewp, "approved", "business.json"), BIZ);
    if (sheet) lib.writeSheet(pewp, lib.buildSheet(lib.intakeFromBusiness(BIZ), tpl, []));
    if (ok) lib.markOk(pewp, tpl);
    return { pewp, rdir: path.join(pewp, "research"), business: BIZ, market: BIZ.market, domain: BIZ.domain, loc: { target: label, pewp } };
  };
  const tryRun = async (fn) => { try { return { v: await fn() }; } catch (e) { return { err: String(e.message || e) }; } };
  const seedsFile = (c) => path.join(c.rdir, "seeds.json");

  // e1: no sheet: the run builds it itself from business.json and waits for a person (PHRASESHEET); no shell command in the line
  const WAITRE = /^NEEDS-INPUT: phrase sheet/, NOCMD = (m) => !/\bnode\b|\.mjs|BLOCKED|omnikom phrases|unblocks/.test(m);
  { const c = mk("e1"); const r = await tryRun(() => S1.run(c, {}));
    check("e1: research-seeds with no phrase sheet builds it from business.json and WAITS for a person (a NEEDS-INPUT line in plain words, no shell command), writes no seeds",
      WAITRE.test(r.err || "") && NOCMD(r.err || "") && fs.existsSync(path.join(c.pewp, "phrases.tsv")) && fs.existsSync(path.join(c.pewp, "phrases.json")) && !fs.existsSync(seedsFile(c)), JSON.stringify(r).slice(0, 200)); }
  // e2: sheet, no ok
  { const c = mk("e2", { sheet: true }); const r = await tryRun(() => S1.run(c, {}));
    check("e2: a sheet nobody said 'sheet ok' to makes research-seeds WAIT for a person (NEEDS-INPUT, no shell command) and write no queries", WAITRE.test(r.err || "") && NOCMD(r.err || "") && !(fs.existsSync(seedsFile(c)) && (JSON.parse(fs.readFileSync(seedsFile(c), "utf8")).queries || []).length), JSON.stringify(r).slice(0, 200)); }
  // e5: a sheet a person edited is never built again
  { const c = mk("e5", { sheet: true }); const tsv = path.join(c.pewp, "phrases.tsv"), edited = fs.readFileSync(tsv, "utf8").replace(/^(google\t[^\t]*\t[^\t]*\t[^\t]*\t[^\t]*\t)[^\t]*/m, "$1hand edited candle phrase"); fs.writeFileSync(tsv, edited);
    const r = await tryRun(() => S1.run(c, {}));
    check("e5: research-seeds never overwrites a sheet that is there (a person's edit stays byte for byte)", WAITRE.test(r.err || "") && fs.readFileSync(tsv, "utf8") === edited && edited.includes("hand edited candle phrase"), JSON.stringify(r).slice(0, 200)); }
  // e6: the hash rule: an ok mark is void once the sheet changed
  { const c = mk("e6", { sheet: true, ok: true }); const tsv = path.join(c.pewp, "phrases.tsv");
    const okRun = await tryRun(() => S1.run(c, {}));
    fs.writeFileSync(tsv, fs.readFileSync(tsv, "utf8").replace(/^(google\t[^\t]*\t[^\t]*\t[^\t]*\t[^\t]*\t)[^\t]*/m, "$1changed after the ok"));
    const r = await tryRun(() => S1.run(c, {}));
    check("e6: a sheet changed after 'sheet ok' is not ok: seeds ran on the ok sheet, then WAITS again", !okRun.err && (okRun.v?.queries || []).length > 0 && WAITRE.test(r.err || ""), JSON.stringify([okRun.err, r]).slice(0, 200)); }
  // e7: the command line: exit 3 and the one NEEDS-INPUT line on stdout (the seo run reads that as a wait for a person); after the ok, exit 0
  { const cwd = path.join(tmp, "e7"), pewp = path.join(cwd, "site-checks", "test-shop", ".pewp"); W(path.join(pewp, "business.json"), BIZ); W(path.join(pewp, "approved", "business.json"), BIZ);
    const run = runner(dir, tmp, path.join(tmp, "e7-net.log")), a = await run("research-seeds.mjs", ["profile:test-shop", "--cwd", cwd], { timeout: 60000 });
    try { lib.markOk(pewp, tpl); } catch { /* no sheet was built */ } const b = await run("research-seeds.mjs", ["profile:test-shop", "--cwd", cwd], { timeout: 60000 });
    check("e7: research-seeds on the command line exits 3 with one NEEDS-INPUT line before the ok, and 0 after it", a.code === 3 && /^NEEDS-INPUT: phrase sheet/m.test(a.so) && NOCMD(a.so) && b.code === 0, JSON.stringify([a.code, a.out.slice(0, 160), b.code, b.out.slice(0, 160)])); }
  // e3: ok sheet, one phrase edited by a person
  { const c = mk("e3", { sheet: true });
    const tsv = path.join(c.pewp, "phrases.tsv"), t = fs.readFileSync(tsv, "utf8").split("\n"), i = t.findIndex((l) => l.startsWith("google\t"));
    const cols = t[i].split("\t"); cols[5] = "hand edited candle phrase"; t[i] = cols.join("\t"); fs.writeFileSync(tsv, t.join("\n")); lib.markOk(c.pewp, tpl);
    const want = [...lib.sheetPhrases(c.pewp, "google", tpl), ...lib.sheetPhrases(c.pewp, "claude", tpl)].map((l) => l.phrase.toLowerCase());
    const r = await tryRun(() => S1.run(c, {})); const q = (r.v?.queries || []).map((x) => x.query);
    check("e3: with 'sheet ok' research-seeds queries are exactly the sheet's google lines (the person's edit included), each naming its template, none from the vocabulary",
      !r.err && q.includes("hand edited candle phrase") && q.length === new Set(want).size && q.every((x) => want.includes(x)) && !q.includes("soy candles") && (r.v.queries || []).every((x) => /^(sheet: |brand: sheet )[a-z]-/.test(x.source)), JSON.stringify(r.err || { q: q.slice(0, 4), want: want.length })); }
  // e8 (PHRASES-GAP): seeds with no need phrase state the gap themselves (kindGaps.need, with the reason it measured); a seed that asks a need states none; phrases-check then passes the need kind
  { const bad = [], need = /\b(need|needs|fix|repair|emergency|help|how to|how do i|problem|where can i)\b/;
    const c = mk("e8a", { sheet: true }); lib.markOk(c.pewp, tpl); const r = await tryRun(() => S1.run(c, {}));
    const seedsDoc = JSON.parse(fs.readFileSync(seedsFile(c), "utf8")), withNeed = (seedsDoc.queries || []).some((x) => need.test(x.query));
    if (r.err) bad.push("run: " + r.err); else if (withNeed) bad.push("fixture sheet already holds a need phrase: pick another fixture");
    const gap = seedsDoc.kindGaps?.need;
    if (!(typeof gap === "string" && /\d+ seed/.test(gap) && /need/i.test(gap))) bad.push("no kindGaps.need with a measured reason: " + JSON.stringify(seedsDoc.kindGaps));
    const miss = PC.missingSearchKinds(["candle shop", "sell candles", "best candles", "lantern row candle studio"], seedsDoc, BIZ);
    if (miss.includes("need")) bad.push("phrases-check still misses need: " + JSON.stringify(miss));
    const c2 = mk("e8b", { sheet: true }); const tsv2 = path.join(c2.pewp, "phrases.tsv"), t2 = fs.readFileSync(tsv2, "utf8").split("\n"), i2 = t2.findIndex((l) => l.startsWith("google\t"));
    const cols2 = t2[i2].split("\t"); cols2[5] = "how to pour candles at home"; t2[i2] = cols2.join("\t"); fs.writeFileSync(tsv2, t2.join("\n")); lib.markOk(c2.pewp, tpl);
    const r2 = await tryRun(() => S1.run(c2, {})); if (r2.err) bad.push("run2: " + r2.err); else if (r2.v.kindGaps?.need) bad.push("a need seed exists but a gap is stated: " + r2.v.kindGaps.need);
    check("e8: seeds with no need phrase write kindGaps.need with the count they measured, so phrases-check passes; a need seed writes no gap", !bad.length, bad.join(" | ").slice(0, 400)); }
  // e4: research.mjs: bing gets the bing lines of the sheet; no sheet stops the run before any demand source
  { const bad = [];
    const c0 = mk("e4a"); let called0 = 0;
    const r0 = await tryRun(() => RS.run(c0, { yes: true, bingRun: async () => { called0++; return { keywords: [], calls: 0 }; } }));
    if (!/no phrase sheet/.test(r0.err || "") || called0) bad.push("no sheet: " + JSON.stringify(r0).slice(0, 160) + " bing called " + called0);
    const c1 = mk("e4b", { sheet: true, ok: true }); let got = null;
    const r1 = await tryRun(() => RS.run(c1, { yes: true, bingRun: async (cx, o) => { got = o; return { keywords: [], calls: 0, skippedSeeds: [] }; } }));
    const want = [...new Set(lib.sheetPhrases(c1.pewp, "bing", tpl).map((l) => l.phrase.toLowerCase()))];
    if (!got || JSON.stringify(got.seeds) !== JSON.stringify(want.slice(0, 40)) || !want.length) bad.push("bing seeds " + JSON.stringify(got && got.seeds).slice(0, 160) + " vs " + want.length + " " + JSON.stringify(r1.err || ""));
    check("e4: research.mjs stops with 'no phrase sheet' before Bing is asked; with the ok sheet Bing is asked the sheet's bing lines (40 at most)", !bad.length, bad.join(" | ")); }

  // f: phrases-check
  const stubFile = path.join(tmp, "stub-claude.cjs"); W(stubFile, STUB);
  process.env.PEWP_MODELS_FILE = path.join(REALSKILL, "schemas", "models.json");
  const guard = await import(pathToFileURL(path.join(REPO, "tools", "proc-guard", "index.mjs")).href);
  const calls = path.join(tmp, "calls.txt");
  const runStep = (c) => PC.runClaudeStep({ mark: { playbook: "playbooks/phrases.md", modelKey: "phrases" }, skillDir: REALSKILL, pewp: c.pewp, env: { ...process.env, PEWP_CLAUDE_CMD: stubFile, STUB_CALLS: calls, STUB_RESULT: JSON.stringify({ phrases: ROWS }) }, timeoutMs: 30000, kill: guard.killTree, now: () => Date.now() });
  const nCalls = () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).length : 0);
  { const c = mk("f0"); const r = await tryRun(() => runStep(c));
    check("f0: with no phrase sheet the step is BLOCKED 'no phrase sheet' and claude is never called", r.v?.state === "BLOCKED" && /no phrase sheet/.test(r.v.line || "") && nCalls() === 0, JSON.stringify(r).slice(0, 220)); }
  const c1 = mk("f1", { sheet: true, ok: true });
  { const r = await tryRun(() => runStep(c1));
    const claude = (() => { try { return lib.readSheet(c1.pewp, tpl).filter((l) => l.engine === "claude"); } catch (e) { return String(e.message).slice(0, 120); } })();
    const bad = [];
    if (r.v?.state !== "RUN") bad.push("state " + JSON.stringify(r).slice(0, 200));
    if (!Array.isArray(claude) || claude.length !== 2 || !claude.every((l) => Object.values(l.vars).every((v) => v.source === "claude phrases.md") && l.template === "claude")) bad.push("sheet claude lines " + JSON.stringify(claude).slice(0, 200));
    if (!fs.existsSync(path.join(c1.pewp, "sheet-ok.json"))) bad.push("sheet-ok.json lost: the staff ok must hold through the Claude step");
    const sd = fs.existsSync(seedsFile(c1)) ? fs.readFileSync(seedsFile(c1), "utf8") : "";
    if (/claude/.test(sd)) bad.push("seeds.json holds a claude row");
    check("f1: the Claude phrases join the sheet as engine claude lines (template claude, source 'claude phrases.md'), the staff 'sheet ok' holds, seeds.json is not written", !bad.length, bad.join(" | ")); }
  { lib.markOk(c1.pewp, tpl);
    const keep = ROWS[0].phrase; const asked = [];
    const bingRun = async (cx, o) => { asked.push(...o.seeds); return { keywords: [{ query: keep, volume: { value: 10 } }], skippedSeeds: [] }; };
    const r = await tryRun(() => PC.checkPhrases(PC.contextOf(c1.pewp), { pewp: c1.pewp, bingRun }));
    check("f2: phrases-check measures the claude lines of the sheet (no seeds.json needed): the phrase with a Bing estimate is kept as bing, the other is dropped 'no source'",
      !r.err && r.v.kept.some((k) => k.phrase === keep && k.source === "bing") && r.v.dropped.some((d) => d.phrase === ROWS[1].phrase) && asked.includes(keep), JSON.stringify(r.err || { kept: r.v.kept, dropped: r.v.dropped, asked })); }
  // K: a staff "sheet ok" holds through the Claude phrases step (addLines carries an ok that matched the sheet before it)
  { const c = mk("k1", { sheet: true, ok: true }); const before = JSON.parse(fs.readFileSync(path.join(c.pewp, "sheet-ok.json"), "utf8")).hash;
    const r = await tryRun(() => lib.addLines(c.pewp, [{ engine: "claude", kind: "query", template: "claude", phrase: "candle gift for a new neighbour", audience: "", place: "", vars: { phrase: { value: "candle gift for a new neighbour", source: "claude phrases.md" } } }], tpl));
    let ok = null, why = ""; try { lib.requireSheetOk(c.pewp, tpl); ok = JSON.parse(fs.readFileSync(path.join(c.pewp, "sheet-ok.json"), "utf8")); } catch (e) { why = String(e.message).slice(0, 120); }
    check("k1: a sheet marked ok, then addLines adds a claude line: requireSheetOk passes and sheet-ok.json holds the new sheet hash (carriedBy 'claude phrases')",
      !r.err && r.v?.added?.length === 1 && !!ok && ok.hash === lib.sheetHash(c.pewp) && ok.hash !== before && ok.carriedBy === "claude phrases", JSON.stringify({ err: r.err, why, ok, before })); }
  { const c = mk("k2", { sheet: true, ok: true });
    const f = path.join(c.pewp, "phrases.tsv"); fs.appendFileSync(f, "");
    const old = fs.readFileSync(f, "utf8"); const lines = old.split("\n"); lines.splice(1, 1); fs.writeFileSync(f, lines.join("\n")); // the sheet changed after the ok: the mark is stale
    const r = await tryRun(() => lib.addLines(c.pewp, [{ engine: "claude", kind: "query", template: "claude", phrase: "candle gift for a new neighbour", audience: "", place: "", vars: { phrase: { value: "candle gift for a new neighbour", source: "claude phrases.md" } } }], tpl));
    let passed = true; try { lib.requireSheetOk(c.pewp, tpl); } catch { passed = false; }
    const c2 = mk("k3", { sheet: true }); const r2 = await tryRun(() => lib.addLines(c2.pewp, [{ engine: "claude", kind: "query", template: "claude", phrase: "candle gift for a new neighbour", audience: "", place: "", vars: { phrase: { value: "candle gift for a new neighbour", source: "claude phrases.md" } } }], tpl));
    check("k2: a stale mark (older sheet) and a sheet with no mark stay not ok after addLines", !r.err && !passed && !fs.existsSync(path.join(c.pewp, "sheet-ok.json")) && !r2.err && !fs.existsSync(path.join(c2.pewp, "sheet-ok.json")), JSON.stringify({ r: r.err, passed, r2: r2.err })); }
  { const c = mk("k4", { sheet: true, ok: true }); lib.writeSheet(c.pewp, lib.buildSheet(lib.intakeFromBusiness(BIZ), tpl, []));
    check("k4: writeSheet (a new sheet) still voids the ok", !fs.existsSync(path.join(c.pewp, "sheet-ok.json")), ""); }
  // PB2G: the explicit path (--service, --query, --file, --industry) builds from phrase-templates.json too, and refuses an operator or a URL
  const seedQ = (c) => (fs.existsSync(seedsFile(c)) ? JSON.parse(fs.readFileSync(seedsFile(c), "utf8")).queries || [] : []);
  { const c = mk("x1"); const r = await tryRun(() => S1.run(c, { services: ["soy candles"] }));
    const want = new Set(lib.buildSheet({ ...lib.intakeFromBusiness(BIZ), services: [{ value: "soy candles", source: "answers.vocabulary[0]" }] }, tpl, []).lines.filter((l) => l.engine === "google" && (l.vars.service || l.audience === "brand")).map((l) => l.phrase.toLowerCase()));
    const q = seedQ(c);
    check("x1: --service fills the google templates of phrase-templates.json (every query is a template line of the service)", !r.err && q.length > 0 && want.size > 0 && q.every((x) => want.has(x.query) && /^(template: |brand: template )g-/.test(x.source)), JSON.stringify(r.err || q.slice(0, 3))); }
  { const c = mk("x2"); const r = await tryRun(() => S1.run(c, { raw: ["site:example.test candles"] }));
    check("x2: --query with an operator is refused and writes nothing", /operator or URL/.test(r.err || "") && !seedQ(c).length, JSON.stringify(r).slice(0, 200)); }
  { const c = mk("x3"); const r = await tryRun(() => S1.run(c, { raw: ["https://example.test/candles"] }));
    check("x3: --query with a URL is refused", /operator or URL/.test(r.err || "") && !seedQ(c).length, JSON.stringify(r).slice(0, 200)); }
  { const c = mk("x4"); const f = path.join(tmp, "x4.txt"); fs.writeFileSync(f, "candle gift\nbuy \"soy candle\" -wax\n");
    const r = await tryRun(() => S1.run(c, { file: f }));
    check("x4: --file with an operator line is refused", /operator or URL/.test(r.err || "") && !seedQ(c).length, JSON.stringify(r).slice(0, 200)); }
  { const c = mk("x5"); const r = await tryRun(() => S1.run(c, { raw: ["candle gift for a new neighbour"] }));
    check("x5: a plain --query still passes", !r.err && seedQ(c).some((x) => x.query === "candle gift for a new neighbour"), JSON.stringify(r).slice(0, 200)); }
  { const pl = JSON.parse(fs.readFileSync(path.join(REALSKILL, "pipeline.json"), "utf8")); const st = pl.steps.find((s) => s.id === "phrases");
    check("x6: pipeline.json phrases step lists the sheet, not research/seeds.json", !!st && st.inputs.includes("{pewp}/phrases.tsv") && !st.inputs.some((i) => /research\/seeds\.json/.test(i)), JSON.stringify(st?.inputs)); }
  rmTmp(tmp); return results;
}

const MUTANTS = [
  { name: "k1 addLines does not carry the ok", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (carried) fs.writeFileSync(", to: "if (false) fs.writeFileSync(" }], expect: [/^k1:/, /^f1:/] },
  { name: "e1 seeds fall back to the vocabulary without a sheet", patches: [{ file: "research-seeds.mjs", from: "const FROM_SHEET = true;", to: "const FROM_SHEET = false;" }], expect: [/^e1:/, /^e2:/, /^e3:/] },
  { name: "e2 seeds read the sheet without the ok", patches: [{ file: "research-seeds.mjs", from: "import { sheetPhrases, buildSheet", to: "import { readSheet, sheetPhrases, buildSheet" }, { file: "research-seeds.mjs", from: "engines.flatMap((e) => sheetPhrases(ctx.pewp, e))", to: "engines.flatMap((e) => readSheet(ctx.pewp).filter((l) => l.engine === e))" }], expect: [/^e2:/] },
  { name: "e8 seeds state no gap for the need kind", patches: [{ file: "research-seeds.mjs", from: "kg = kindGapsOf(queries)", to: "kg = {}" }], expect: [/^e8:/] },
  { name: "e4 research.mjs asks Bing the seeds of the old list", patches: [{ file: "research.mjs", from: "fromSheet ? seeds.sheetBingSeeds(ctx) : isLocalBusiness(b)", to: "isLocalBusiness(b)" }], expect: [/^e4:/] },
  { name: "f1 the claude lines are not written to the sheet", patches: [{ file: "phrases-check.mjs", from: "addLines(pewp, ", to: "void (pewp, " }], expect: [/^f1:/, /^f2:/] },
  { name: "f2 phrases-check reads claude phrases from seeds.json", patches: [{ file: "phrases-check.mjs", from: "const phrases = claudePhrases().filter(", to: "const phrases = [...new Set((seeds.queries || []).filter((q) => q.source === \"claude\").map((q) => normQuery(q.query)))].filter(" }], expect: [/^f2:/] },
  { name: "g1 --service goes back to the old generator", patches: [{ file: "research-seeds.mjs", from: "if (svc.length) {\n    const tpl = loadTemplates()", to: "if (false) {\n    const tpl = loadTemplates()" }], expect: [/^x1:/] },
  { name: "g2 --query operators are not refused", patches: [{ file: "research-seeds.mjs", from: "for (const q of raw) { plain(\"--query\", q);", to: "for (const q of raw) {" }], expect: [/^x2:/, /^x3:/] },
  { name: "g3 --file operators are not refused", patches: [{ file: "research-seeds.mjs", from: "{ plain(\"--file \" + path.basename(file), typeof x === \"string\" ? x : x?.query); add(", to: "{ add(" }], expect: [/^x4:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-phrases-readers-c.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "PHRASES-READERS-C", scenarios, MUTANTS, scriptsDir, argv: A }));
}
