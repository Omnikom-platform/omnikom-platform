// Usage: node test-phrase-hand.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Test of job PHRASE-WORTH slice 2: the cut reaches the phrase sheet before "sheet ok". The google lines of phrases.tsv are the HAND LIST (the best searches by
// worth, a person reads them), the bing lines are the "yes" and "maybe" phrases by worth, everything else stands in the footer with its reason.
// Every business and phrase here is made up. No network, no browser, no model run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, testTmp, rmTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const MARKET = { country: "US", language: "en" };
const BIZ = { name: "Valley Pine Realty", domain: "valleypine.test", industry: "real-estate-agent", kind: "local-business", offer: "Residential real estate agent for buyers and sellers: buying, selling and free home valuations.", notOffer: "not a lender, not a property manager", vocabulary: ["real estate agent"], audience: "buyers and sellers", market: MARKET, locations: [{ name: "Central, CA", serviceArea: ["Fresno, CA", "Clovis, CA"] }], existing: { socials: ["https://www.facebook.com/dana.quillfeather7", "https://www.instagram.com/clovishomes/"] } };
const W = (file, o) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof o === "string" ? o : JSON.stringify(o, null, 1) + "\n"); };
const read = (f) => fs.readFileSync(f, "utf8");
const lines = (dir, engine) => read(path.join(dir, "phrases.tsv")).split("\n").filter((l) => l.startsWith(engine + "\t")).map((l) => l.split("\t"));
const footer = (dir) => read(path.join(dir, "phrases.tsv")).split("\n").filter((l) => l.startsWith("#"));

// 40 judged rows, written here in the order the hand list must take them
const row = (phrase, sells, near, extra = {}) => ({ phrase, need: phrase, known: null, town: [], area: null, sells: { value: sells, reason: sells + " because of " + phrase }, near: near ? { value: near, reason: "r" } : null, evidence: [], showings: 0, ...extra });
const GOOD = [
  ...[[[], 9], [[], 4], [["Bing estimate"], 50], [["Bing estimate", "suggestion"], 70], [["results page", "Bing estimate", "suggestion"], 90]].map(([evidence, showings], i) => row("yes now " + i, "yes", "now", { evidence, showings })),
  ...[0, 1, 2, 3].map((i) => row("yes choosing " + i, "yes", "choosing", { showings: 40 - i })),
  ...[0, 1, 2].map((i) => row("yes learning " + i, "yes", "learning", { showings: 30 - i })),
  ...[0, 1, 2, 3, 4].map((i) => row("maybe now " + i, "maybe", "now", { showings: 900 - i })),
  ...[0, 1, 2].map((i) => row("maybe choosing " + i, "maybe", "choosing", { showings: 800 - i })),
];
const OUT = [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [row("refused " + i, "no", "now", { showings: 999 }), "not sold: no because of refused " + i]),
  ...[0, 1, 2].map((i) => [row("partner thing " + i, "no, partner", "now", { showings: 999 }), "sold by a partner: no, partner because of partner thing " + i]),
  ...[0, 1, 2, 3].map((i) => [row("jobseeker " + i, "maybe", "not a client", { showings: 999 }), "not a client: r"]),
  ...[0, 1, 2].map((i) => [row("own name " + i, "yes", "now", { brand: true, showings: 999 }), "brand: kept apart"]),
  ...[0, 1].map((i) => [row("12" + i + " oak street", "yes", "now", { address: true, showings: 999 }), "a street address"]),
];

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const load = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const tmp = testTmp("phrase-hand-");
  const sheetLib = await load("lib-phrase-sheet.mjs");
  const templates = sheetLib.loadTemplates();
  check("S0: the limit of the hand list is a setting in the templates, 10 to 20", templates.handList >= 10 && templates.handList <= 20, String(templates.handList));

  // ---- 40 judged phrases, 15 on the hand list
  const run = path.join(tmp, "forty");
  const all = [...OUT.map((x) => x[0]), ...GOOD].sort((a, b) => a.phrase.split("").reverse().join("").localeCompare(b.phrase.split("").reverse().join("")));
  // another wording of the first row's need in the same town: one results page answers both
  all.push(row("yes now 0 other wording", "yes", "now", { need: "yes now 0", showings: 1 }));
  W(path.join(run, "research", "phrase-worth.json"), { version: 1, phrases: all });
  const { sheet } = await sheetLib.buildRunSheet(run, BIZ, { ...templates, handList: 15 });
  check("A0: a second wording of a need and town already on the list waits for next month", !lines(run, "google").some((c) => c[5] === "yes now 0 other wording") && footer(run).some((l) => l.startsWith("# DROPPED yes now 0 other wording (next month: same need and town as yes now 0)")), footer(run).filter((l) => /other wording/.test(l)).join(" | "));
  // of the wordings of one need and town the one with the most showings is the line, whatever is held for it
  const pick = path.join(tmp, "pick");
  W(path.join(pick, "research", "phrase-worth.json"), { version: 1, phrases: [row("agent in clovis", "yes", "now", { known: "agent", need: "agent", town: ["clovis"], showings: 3 }), row("clovis agent", "yes", "now", { known: "agent", need: "agent", town: ["clovis"], showings: 60, evidence: ["suggestion"] }), row("agents clovis", "yes", "now", { known: "agent", need: "agents", town: ["clovis"], showings: 9 })] });
  await sheetLib.buildRunSheet(pick, BIZ, templates);
  check("A8: the line kept for a need and town is its wording with the most showings", lines(pick, "google").map((c) => c[5]).join() === "clovis agent", lines(pick, "google").map((c) => c[5]).join());
  const google = lines(run, "google").map((c) => c[5]), want = GOOD.slice(0, 15).map((r) => r.phrase);
  check("A1: the google lines are the hand list only: 15, yes first, then how near, then the least evidence held, then the most showings", JSON.stringify(google) === JSON.stringify(want), JSON.stringify(google));
  const foot = footer(run), dropped = (p) => foot.find((l) => l.startsWith("# DROPPED " + p + " (")) || "";
  const bad = OUT.filter(([r, why]) => !dropped(r.phrase).includes(why)).map(([r]) => r.phrase + " -> " + dropped(r.phrase));
  check("A2: every phrase not on the list for its own sake stands in the footer with its reason", bad.length === 0, bad.slice(0, 4).join(" | "));
  const late = GOOD.slice(15).filter((r) => !dropped(r.phrase).includes("next month"));
  check("A3: what is good but over the limit says next month", late.length === 0 && GOOD.slice(0, 15).every((r) => !dropped(r.phrase)), late.map((r) => dropped(r.phrase)).join(" | "));
  const hand = foot.filter((l) => l.startsWith("# HAND "));
  check("A4: the google lines are marked for a person in a normal browser, best first, each with its reason", /a person reads these in a normal browser/.test(hand[0] || "") && hand.length === 16 && hand[1].startsWith("# HAND 1 yes now 0 (") && hand[1].includes("yes because of yes now 0") && hand[1].includes("9 showings") && hand[5].includes("results page"), hand.slice(0, 2).join(" | "));
  const bing = lines(run, "bing"), byWorth = bing.filter((c) => c[3] !== "brand").map((c) => c[5]);
  check("A5: the bing lines are the yes and maybe phrases by worth, then the brand lines, within the cap", JSON.stringify(byWorth.filter((p) => !/other wording/.test(p))) === JSON.stringify(GOOD.map((r) => r.phrase)) && bing.filter((c) => c[3] === "brand").some((c) => c[5] === BIZ.name) && bing.at(-1)[3] === "brand" && bing.length <= templates.caps.bing, bing.map((c) => c[5]).join(", "));
  check("A6: the other engines keep their lines", lines(run, "maps").length > 0 && lines(run, "chatgpt").length + lines(run, "claude").length > 0 && sheet.counts.google === 15, JSON.stringify(sheet.counts));
  sheetLib.markOk(run);
  check("A7: the sheet is readable and ok after the cut", sheetLib.sheetPhrases(run, "google").map((l) => l.phrase).join() === want.join(), "");

  // ---- the judging step on a run folder: brand, street address, evidence, showings; then the sheet
  const pewp = path.join(tmp, "judged");
  W(path.join(pewp, "approved", "business.json"), BIZ); W(path.join(pewp, "business.json"), BIZ);
  const gsc = [["sell my house fresno", 80], ["valley realty", 70], ["central valley home values", 12], ["4410 n cedar ave fresno", 60], ["sell my house clovis", 30], ["homes for rent fresno", 500], ["kvusd boundaries fresno", 5], ["dana quillfeather", 9], ["dana quillfeather realtor clovis", 2], ["clovis homes", 8], ["sell my house in clovis", 6]];
  W(path.join(pewp, "measure", "2026-12-20", "gsc.json"), { status: "ok", windows: { current: { start: "2026-11-20", end: "2026-12-18" } }, tables: { current: { query: gsc.map(([q, n]) => ({ keys: [q], impressions: n, clicks: 0, position: 12 })) } } });
  W(path.join(pewp, "research", "serp.json"), { captures: [{ query: "sell my house fresno", engine: "google", status: "OK" }] });
  W(path.join(pewp, "research", "autocomplete.json"), { rows: [{ suggestion: "sell my house fresno" }] });
  W(path.join(pewp, "research", "bing.json"), { keywords: [{ query: "sell my house fresno", volume: { value: 40 } }] });
  const worth = await load("phrase-worth.mjs"), asked = [];
  const ask = async ({ prompt }) => { const needs = JSON.parse(prompt.slice(prompt.indexOf("<<<BUSINESS-DATA") + 16, prompt.lastIndexOf("BUSINESS-DATA>>>"))).needs; asked.push(...needs); return { kind: "ok", structured: { needs: needs.map((need) => ({ need, sells: "maybe", near: "learning", reason: "recorded answer" })) } }; };
  await worth.judgeRun(pewp, { ask });
  const rows = JSON.parse(read(path.join(pewp, "research", "phrase-worth.json"))).phrases, of = (p) => rows.find((r) => r.phrase === p) || {};
  check("B1: a search holding the client's own name is brand, never not served, and not asked", of("valley realty").brand === true && of("valley realty").sells.value !== "no" && !asked.some((n) => /valley realty/.test(n)), JSON.stringify([of("valley realty"), asked]));
  check("B2: the brand is no town and no need: a region with the same word is not the brand", of("central valley home values").brand !== true && of("central valley home values").known === "value", JSON.stringify(of("central valley home values")));
  check("B3: a street address is marked", of("4410 n cedar ave fresno").address === true && of("sell my house fresno").address !== true, JSON.stringify(of("4410 n cedar ave fresno")));
  check("B4: the evidence held and the showings of the newest Search Console read stand on the row", JSON.stringify(of("sell my house fresno").evidence) === JSON.stringify(["results page", "suggestion", "Bing estimate"]) && of("sell my house fresno").showings === 80 && of("sell my house clovis").evidence.length === 0, JSON.stringify([of("sell my house fresno"), of("sell my house clovis")]));
  check("B5: the sheet's own template lines are judged too", !!of("sell my home fresno").sells && !!of("homes for sale clovis").sells, String(rows.length));
  check("B6: no rival or own-name template line and no street address is put to the model", !asked.some((n) => /valley pine|cedar/.test(n)), JSON.stringify(asked));
  const dana = ["dana quillfeather", "dana quillfeather realtor clovis"].map(of);
  check("B8: the agent's own name, as the approved record's profile addresses hold it, is brand too, told apart from the firm's name", dana.every((r) => r.brand === true && r.brandOf === "agent") && of("valley realty").brandOf === "business" && !asked.some((n) => /quillfeather/.test(n)), JSON.stringify(dana));
  check("B9: an address made of a town and a word of the trade is nobody's name", of("clovis homes").brand !== true && of("clovis homes").known === "buy", JSON.stringify(of("clovis homes")));
  check("B10: a town with and without \"in\" is one need and one town", of("sell my house in clovis").known === of("sell my house clovis").known && of("sell my house in clovis").town.join() === "clovis" && of("sell my house clovis").town.join() === "clovis", JSON.stringify(of("sell my house in clovis")));
  // a newer day-and-device read is the newest read
  W(path.join(pewp, "measure", "2026-12-21-day-device", "query-date-device.json"), { range: { startDate: "2026-11-01", endDate: "2026-12-21" }, dimensions: ["query", "date", "device"], rows: [{ keys: ["sell my house clovis", "2026-12-01", "MOBILE"], impressions: 4, clicks: 0 }, { keys: ["sell my house clovis", "2026-12-02", "MOBILE"], impressions: 3, clicks: 0 }] });
  await worth.judgeRun(pewp, { ask });
  const again = JSON.parse(read(path.join(pewp, "research", "phrase-worth.json"))).phrases, sh = (p) => again.find((r) => r.phrase === p)?.showings;
  check("B7: a later day-and-device read is the newest one", sh("sell my house clovis") === 7 && sh("sell my house fresno") === 0, JSON.stringify([sh("sell my house clovis"), sh("sell my house fresno")]));

  const seedsLib = await load("research-seeds.mjs");
  const ctx = { pewp, rdir: path.join(pewp, "research"), business: BIZ, market: MARKET, loc: { target: "valleypine.test", pewp } };
  const waited = await seedsLib.run(ctx).then(() => "no wait", (e) => e.message);
  check("C1: the seeds step builds the cut sheet and waits for sheet ok", /phrase sheet/.test(waited) && footer(pewp).some((l) => l.startsWith("# HAND ")), waited);
  check("C3: two wordings of one need in one town are one hand line", lines(pewp, "google").filter((c) => /^sell .*clovis/i.test(c[5])).length === 1, lines(pewp, "google").map((c) => c[5]).join(" | "));
  sheetLib.markOk(pewp);
  const seeds = (await seedsLib.run(ctx)).queries.map((q) => q.query), hands = lines(pewp, "google").map((c) => c[5].toLowerCase()), bings = lines(pewp, "bing").map((c) => c[5].toLowerCase());
  check("C2: the seeds hold the hand list and the bing lines, and nothing the client does not sell", hands.concat(bings).every((p) => seeds.includes(p)) && !seeds.includes("homes for rent fresno") && !hands.includes("4410 n cedar ave fresno"), JSON.stringify(seeds));

  // ---- an edited sheet stays byte for byte
  const edited = read(path.join(pewp, "phrases.tsv")).replace(/^google\t/m, "google\t").replace("\n\n", "\n# a person's note\n\n");
  W(path.join(pewp, "phrases.tsv"), edited); sheetLib.markOk(pewp);
  await worth.judgeRun(pewp, { ask }); await seedsLib.run(ctx);
  check("D1: a sheet a person has edited stays byte for byte", read(path.join(pewp, "phrases.tsv")) === edited, "");

  // ---- the old ask list follows the same cut
  const research = await load("research.mjs");
  W(path.join(pewp, "approved", "seeds.json"), { queries: [...seeds.map((query) => ({ query })), { query: "homes for rent fresno" }] });
  const req = research.captureRequests(ctx, {}, {});
  const askedPages = req.items.map((i) => i.engine + ":" + i.query);
  check("E1: the results pages asked are the hand list, in order, for a person; none of Bing's", JSON.stringify(askedPages) === JSON.stringify(lines(pewp, "google").map((c) => "google:" + c[5])) && /person/.test(req.reader || ""), JSON.stringify([askedPages, req.reader]));
  check("E2: no minutes are printed for searches no program asks", !("estimatedMinutes" in req), JSON.stringify(Object.keys(req)));
  const typed = req.autocompleteRequests.map((a) => a.seed);
  check("E3: the typed seeds follow the cut: nothing not sold", !typed.includes("homes for rent fresno") && typed.includes("sell my house fresno") && req.dropped?.no >= 1, JSON.stringify([req.dropped, typed.slice(0, 6)]));
  const old = path.join(tmp, "old"); W(path.join(old, "approved", "seeds.json"), { queries: [{ query: "homes for rent fresno" }] });
  const before = research.captureRequests({ ...ctx, pewp: old, rdir: path.join(old, "research") }, {}, {});
  check("E4: with no judgments the list is as before", before.items.length === 2 && before.estimatedMinutes === 2 && !("reader" in before), JSON.stringify(before.items));

  // ---- the run: the judging ends before the sheet is built
  const man = JSON.parse(read(path.join(here, "..", "pipeline.json"))), at = (id) => man.steps.findIndex((s) => s.id === id), step = man.steps[at("phrase-worth")];
  check("F1: the judging is a step of the run, after business-read and before the sheet (seeds waits for it)", !!step && step.script === "scripts/phrase-worth.mjs" && at("phrase-worth") > at("business-read") && at("phrase-worth") < at("seeds") && man.steps[at("seeds")].dependsOn.includes("phrase-worth"), JSON.stringify(step));

  // ---- nothing in this slice opens a page or a browser
  const seen = new Set(), walk = (f) => { if (seen.has(f)) return; seen.add(f); for (const m of read(path.join(dir, f)).matchAll(/from "\.\/([\w.-]+\.mjs)"/g)) walk(m[1]); };
  walk("phrase-worth.mjs"); walk("lib-phrase-sheet.mjs");
  const own = ["phrase-worth.mjs", "lib-phrase-worth.mjs", "lib-phrase-sheet.mjs"];
  const opens = [...seen].filter((f) => /reach|browse|capture|cdp|playwright|puppeteer/i.test(f) || /from ["'](playwright|puppeteer)|chromium\./.test(read(path.join(dir, f))) || (own.includes(f) && /\bfetch\(/.test(read(path.join(dir, f)))));
  check("G1: no code path of the judging or the sheet opens a page or a browser", opens.length === 0, opens.join(", ") + " of " + seen.size);
  rmTmp(tmp);
  return R;
}

const MUTANTS = [
  { name: "no limit on the hand list", patches: [{ file: "lib-phrase-sheet.mjs", from: "const hand = distinct.slice(0, limit)", to: "const hand = distinct.slice(0, 99)" }], expect: [/^A1:/] },
  { name: "evidence held no longer orders", patches: [{ file: "lib-phrase-sheet.mjs", from: "|| held(a) - held(b)", to: "|| 0" }], expect: [/^A1:/] },
  { name: "every wording of one search goes on the list", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (first) dropped.push", to: "if (false) dropped.push" }], expect: [/^A0:/] },
  { name: "a street address goes on the list", patches: [{ file: "lib-phrase-sheet.mjs", from: "r.address ? ", to: "false ? " }], expect: [/^A1:|^A2:/] },
  { name: "the brand rule gone", patches: [{ file: "lib-phrase-worth.mjs", from: "if (firmIn(phrase, business, known, regions, towns)) return \"business\";", to: "" }], expect: [/^B1:/] },
  { name: "the line kept is not the one most shown", patches: [{ file: "lib-phrase-sheet.mjs", from: "|| shows(b) - shows(a) || byWorth(a, b)", to: "|| byWorth(a, b)" }], expect: [/^A8:/] },
  { name: "the agent's own name is no brand", patches: [{ file: "lib-phrase-worth.mjs", from: "if (personIn(phrase, business, known, regions, towns)) return \"agent\";", to: "" }], expect: [/^B8:/] },
  { name: "a town in a profile address is a name", patches: [{ file: "lib-phrase-worth.mjs", from: "!isPlace(a + \" \" + b) &&", to: "" }, { file: "lib-phrase-worth.mjs", from: "!known.has(one(a)) && !known.has(one(b)) &&", to: "" }], expect: [/^B9:/] },
  { name: "the ask list keeps Bing's pages", patches: [{ file: "research.mjs", from: "hand ? [\"google\"] : ", to: "" }], expect: [/^E1:/] },
];

process.exitCode = await main({ label: "PHRASE HAND", scenarios, MUTANTS, scriptsDir, argv });
