// Usage: node test-phrases-wire.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// PHRASES-FROM-PREP P-B: the wiring. a the intake splits the one audience answer into audiences[] in written order and maps the answers to business.prep;
// b offer fills templates, MISSING when empty; c competitor lines (name + home place), capped per engine, MISSING when empty; d a run with no prep BLOCKS with the
// intake line, never vocabulary questions; e sheetPhrases reads nothing before "sheet ok"; g the vantage probe phrase is named in the sheet footer;
// h CAPS come from phrase-templates.json. Fixtures use INVENTED names; no network (run under netguard-import.mjs), no browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { runner, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const SA = "service" + "Area";
const AGENT = { name: "Marlowe Quill", kind: "real-estate-agent", offer: "home sales", audience: "buyers and sellers, plus agents", vocabulary: ["realtor"],
  competitors: [{ name: "Rival One", url: "rival-one.test" }, { name: "Rival Two", url: "rival-two.test" }, { name: "Rival Three", url: "rival-three.test" }, { name: "Rival Four", url: "rival-four.test" }], locations: [{ name: "Main office", [SA]: ["Pinecrest", "Elmvale"] }], credentials: { brokerage: "Tern Hollow Brokerage" } };
const BARE = { name: "Orla Venn", kind: "real-estate-agent", vocabulary: ["realtor"], locations: [], credentials: {} };
const HOST = "sample-valley-realty.test", SITE = "https://" + HOST + "/";
const BIZ = { name: "Sample Valley Realty", domain: HOST, phone: "(555) 010-2000", kind: "real estate agent", market: { country: "US", language: "en" },
  locations: [{ name: "Sampleville, CA", address: "1 Main St", [SA]: ["Sampleville, CA", "Testburg, CA"] }], vocabulary: ["homes for sale", "zebra crossing realty"] };

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("phrases-wire");
  const safe = async (label, fn) => { try { return await fn(); } catch (e) { check(label + " (no crash)", false, String(e.message || e).slice(0, 200)); return null; } };
  const lib = await safe("load lib", () => imp(dir, "lib-phrase-sheet.mjs"));
  const tpl = await safe("load templates", () => JSON.parse(fs.readFileSync(path.join(dir, "phrase-templates.json"), "utf8")));
  const intake = await safe("load intake", () => imp(dir, "intake.mjs"));
  const ai = await safe("load lib-ai-intents", () => imp(dir, "lib-ai-intents.mjs"));
  if (!lib || !tpl) { rmTmp(tmp); return results; }

  // a
  const sp = lib.splitAudiences;
  check("a: 'buyers and sellers, plus agents' splits into [buyers, sellers, agents] in the order written", typeof sp === "function" && JSON.stringify(sp("buyers and sellers, plus agents")) === '["buyers","sellers","agents"]', typeof sp === "function" ? JSON.stringify(sp("buyers and sellers, plus agents")) : "no splitAudiences");
  check("a: one audience stays one; an empty answer is none", typeof sp === "function" && JSON.stringify(sp("home sellers")) === '["home sellers"]' && sp("").length === 0 && sp(null).length === 0);
  const asm = intake && intake.assemble ? await safe("assemble", () => intake.assemble({ ...AGENT, locations: AGENT.locations.map((l) => ({ name: l.name, [SA]: l[SA] })) })) : null;
  const bz = asm && asm.business;
  check("a: intake.assemble carries audiences[] and the audience answer is kept", !!bz && JSON.stringify(bz.audiences) === '["buyers","sellers","agents"]' && bz.audience === AGENT.audience, bz ? JSON.stringify(bz.audiences) : "no business");
  const pr = bz && bz.prep;
  check("a: intake.assemble maps the answers to business.prep: company, buy and sell intents, the recruit ask", !!pr && pr.company === "Tern Hollow Brokerage" && pr.audiences?.[0]?.buy === tpl.intents?.buy && pr.audiences?.[0]?.sell === tpl.intents?.sell && pr.audiences?.[1]?.ask === tpl.intents?.recruit, JSON.stringify(pr));

  // b
  const a = await safe("agent sheet", () => lib.buildSheet(lib.intakeFromBusiness({ ...AGENT, audiences: undefined }), tpl, []));
  const b = await safe("bare sheet", () => lib.buildSheet(lib.intakeFromBusiness(BARE), tpl, []));
  if (!a || !b) { rmTmp(tmp); return results; }
  const off = a.lines.filter((l) => l.vars.offer);
  check("b: the offer reaches the AI intake and fills no search template (PHRASE-SHEET-FIX R1: an offer is never a query)", lib.intakeFromBusiness({ ...AGENT, audiences: undefined }).aiIntake?.offer === "home sales" && off.length === 0 && !a.lines.some((l) => /home sales/.test(l.phrase) && l.engine !== "chatgpt"), off.map((l) => l.phrase).join("|") + "");
  check("b: no offer -> no offer line (an offer is never a query, so no MISSING offer in the search footer)", !b.lines.some((l) => l.vars.offer) && !b.missing.some((m) => m.var === "offer"), JSON.stringify(b.missing.map((m) => m.var)));
  const al = ai ? ai.aiLines({ name: "Marlowe Quill", kind: "real estate agent", company: "Tern Hollow Brokerage", offer: "home sales", places: [{ full: "Pinecrest, CA, United States", source: "answers.places[0]" }], audiences: [{ label: "buyers", buy: "buy a home", sell: "sell a home" }], services: [] }) : null;
  const alB = ai ? ai.aiLines({ name: "Orla Venn", kind: "real estate agent", places: [{ full: "Pinecrest, CA, United States" }], audiences: [{ label: "buyers", buy: "buy a home", sell: "sell a home" }], services: [] }) : null;
  check("b: the AI questions use the offer as an intent, with its source", !!al && al.lines.some((l) => l.kind === "ai-question" && /home sales/.test(l.phrase) && l.vars.intent?.source === "answers.offer"), al ? al.lines.map((l) => l.phrase).join("|") : "no aiLines");
  check("b: the AI questions with no offer say MISSING offer", !!alB && alB.missing.some((m) => /^MISSING offer/.test(m)), alB ? JSON.stringify(alB.missing) : "no aiLines");

  // c
  const comp = a.lines.filter((l) => l.vars.competitor), cc = tpl.competitorCaps || {};
  check("c: a competitor line is the competitor's name + the home place, with its source and its host", comp.some((l) => l.engine === "google" && l.phrase === "Rival One Pinecrest" && l.vars.competitor.source === "answers.competitors[0]" && l.vars.competitor.host === "rival-one.test" && l.vars.home.source === "answers.places[0]"), comp.slice(0, 2).map((l) => l.phrase).join("|"));
  const per = (e) => comp.filter((l) => l.engine === e).length;
  check("c: competitor lines are capped per engine by competitorCaps, the rest are DROPPED with that reason", Object.keys(cc).length > 0 && Object.entries(cc).every(([e, n]) => per(e) > 0 && per(e) <= n) && a.dropped.some((d) => /competitor cap of \d+/.test(d.reason)), JSON.stringify(cc) + " " + per("google") + " " + JSON.stringify(a.dropped.slice(-2)));
  check("c: no competitor -> no competitor line and MISSING competitor", !b.lines.some((l) => l.vars.competitor) && b.missing.some((m) => m.var === "competitor"));
  check("c: no competitor phrase carries a host or an operator", comp.length > 0 && comp.every((l) => !/\.test|\./.test(l.phrase)));

  // d
  const home = path.join(tmp, "home"); fs.mkdirSync(home);
  const run = runner(dir, home, path.join(tmp, "net.log"));
  const world = (biz, i) => { const cwd = path.join(tmp, "w" + i), pewp = path.join(cwd, "site-checks", HOST, ".pewp"); W(path.join(pewp, "business.json"), biz); return { cwd, pewp }; };
  const w1 = world(BIZ, 1), r1 = await run("ai-oneshot.mjs", ["build", SITE, "--cwd", w1.cwd]);
  check("d: a run with no prep BLOCKS (exit 3) with 'the intake sets the offer, the audience and the places' and writes no prompt", r1.code === 3 && /the intake sets the offer, the audience and the places/.test(r1.out) && !fs.existsSync(path.join(w1.pewp, "research", "ai-oneshot-prompt.json")), r1.code + " " + r1.out.slice(0, 300));
  const w2 = world({ ...BIZ, prep: { company: "Beta Realty", audiences: [{ label: "buyers", buy: "buy a home", sell: "sell a home" }], services: [] } }, 2), r2 = await run("ai-oneshot.mjs", ["build", SITE, "--cwd", w2.cwd]);
  const p2 = path.join(w2.pewp, "research", "ai-oneshot-prompt.json"), t2 = fs.existsSync(p2) ? fs.readFileSync(p2, "utf8") : "";
  check("d: a run with a prep builds, and no vocabulary word is in a question", r2.code === 0 && /buy a home/.test(t2) && !/zebra crossing|homes for sale/.test(t2), r2.code + " " + r2.out.slice(0, 300));

  // e
  const sp2 = lib.sheetPhrases, rd = path.join(tmp, "run"); fs.mkdirSync(rd);
  lib.writeSheet(rd, a);
  const r3 = (() => { try { return { ok: sp2(rd, "google", tpl) }; } catch (e) { return { err: String(e.message) }; } })();
  check("e: sheetPhrases before 'sheet ok' throws WAIT and returns nothing", typeof sp2 === "function" && !!r3.err && /^WAIT: sheet not ok/.test(r3.err), JSON.stringify(r3).slice(0, 200));
  lib.markOk(rd, tpl);
  const r4 = (() => { try { return sp2(rd, "google", tpl); } catch (e) { return String(e.message); } })();
  check("e: after 'sheet ok' it returns the google lines of the sheet and no other engine's", Array.isArray(r4) && r4.length > 5 && r4.every((l) => l.engine === "google") && r4.some((l) => l.phrase === "buy a home Pinecrest"), Array.isArray(r4) ? r4.length : String(r4));
  fs.appendFileSync(path.join(rd, "phrases.tsv"), "google\tquery\tx\tbuy\t\tadded by hand\tname=answers.name\n");
  const r5 = (() => { try { return sp2(rd, "google", tpl); } catch (e) { return String(e.message); } })();
  check("e: an edit after the ok makes it WAIT again", typeof r5 === "string" && /^WAIT: sheet not ok/.test(r5), String(r5).slice(0, 100));

  // g
  const tsv = fs.readFileSync(path.join(rd, "phrases.tsv"), "utf8");
  check("g: the sheet footer names the vantage probe phrase, which holds no client word", typeof tpl.probe?.vantage === "string" && new RegExp("^# PROBE vantage " + tpl.probe?.vantage + " ", "m").test(tsv) && !/Marlowe|Quill|Tern|Pinecrest|Elmvale|Sample Valley/i.test(tpl.probe.vantage), tsv.split("\n").filter((x) => /PROBE/.test(x)).join("|"));
  const vsrc = fs.readFileSync(path.join(dir, "vantage.mjs"), "utf8");
  check("g: vantage.mjs takes FOOTER_QUERY from the templates file, no literal phrase", /export const FOOTER_QUERY = [^;]*loadTemplates|export const FOOTER_QUERY = [^;]*PROBE/.test(vsrc) && !/export const FOOTER_QUERY = "/.test(vsrc));

  // h
  const isrc = fs.readFileSync(path.join(dir, "lib-ai-intents.mjs"), "utf8");
  check("h: CAPS are read from phrase-templates.json, not written as numbers in lib-ai-intents.mjs", !!ai && ["chatgpt", "gemini"].every((e) => ai.CAPS?.[e] === tpl.caps?.[e]) && !("perplexity" in (ai.CAPS || {})) && !(ai.ENGINES || []).includes("perplexity") && !/export const CAPS = \{\s*chatgpt: \d/.test(isrc) && /phrase-templates\.json/.test(isrc.split("export const CAPS")[1]?.split("\n")[0] || ""), (isrc.match(/export const CAPS.*/) || [""])[0]);
  rmTmp(tmp);
  return results;
}

const MUTANTS = [
  { name: "b1 offer dropped from the AI intake", patches: [{ file: "lib-ai-intents.mjs", from: "offer: txt(b.offer),", to: "offer: \"\"," }], expect: [/^b: the offer reaches/] },
  { name: "c1 competitor cap removed", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (l.group === \"competitor\" && (gotC[l.engine] || 0) >= (templates.competitorCaps?.[l.engine] ?? 0))", to: "if (false)" }], expect: [/^c: competitor lines are capped/] },
  { name: "c2 competitor host not kept", patches: [{ file: "lib-phrase-sheet.mjs", from: "host: r.host, source", to: "host: null, source" }], expect: [/^c: a competitor line is/] },
  { name: "d1 a run with no prep goes on", patches: [{ file: "ai-oneshot.mjs", from: "if (!b.prep || typeof b.prep !== \"object\") throw new Blocked(", to: "if (false) throw new Blocked(" }], expect: [/^d: a run with no prep BLOCKS/] },
  { name: "e1 sheetPhrases skips requireSheetOk", patches: [{ file: "lib-phrase-sheet.mjs", from: "const lines = requireSheetOk(runDir, templates);", to: "const lines = readSheet(runDir, templates);" }], expect: [/^e: sheetPhrases before/] },
  { name: "a1 the audience split drops the order", patches: [{ file: "lib-phrase-sheet.mjs", from: ".filter(Boolean))];\nexport const audienceKey", to: ".filter(Boolean).sort())];\nexport const audienceKey" }], expect: [/^a: 'buyers and sellers/] },
  { name: "g1 the probe line left out of the footer", patches: [{ file: "lib-phrase-sheet.mjs", from: "out.push(\"# PROBE vantage \"", to: "out.push(\"# NOTE vantage \"" }], expect: [/^g: the sheet footer names/] },
  { name: "h1 CAPS written as numbers again", patches: [{ file: "lib-ai-intents.mjs", from: "export const CAPS = capsFromTemplates();", to: "export const CAPS = { chatgpt: 10, gemini: 10 };" }], expect: [/^h: CAPS are read/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-phrases-wire.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "PHRASES WIRE", scenarios, MUTANTS, scriptsDir, argv: A.filter((x) => x !== "--mutants") }));
}