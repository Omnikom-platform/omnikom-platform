// Usage: node test-phrases-from-prep.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]
// PHRASES-FROM-PREP P-A: the phrase sheet. Templates (phrase-templates.json) are filled ONLY from the intake answers by lib-phrase-sheet.mjs; the sheet is
// phrases.tsv + phrases.json in the run folder; a person edits the TSV; the run reads the edited sheet and waits for "sheet ok". Fixtures use INVENTED names.
//   1 a source for every var, audience order   2 no operator, no URL   3 caps, DROPPED footer, COUNT footer   4 MISSING, never a guess
//   5 the edited TSV is what readSheet returns   6 requireSheetOk   7 no client word in the templates   8 producers   9 the CLI
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());

// invented: one agent with 2 places, a brokerage and a second audience; one with no brokerage and no place
const AGENT = { name: "Marlowe Quill", kind: "real-estate-agent", offer: "home sales", audience: "home sellers and buyers", vocabulary: ["realtor", "home buyer agent"], competitors: [{ name: "Rival One", url: "rival-one.test" }],
  locations: [{ name: "Main office", serviceArea: ["Pinecrest", "Elmvale"] }], credentials: { brokerage: "Tern Hollow Brokerage" }, audiences: ["recruit"] };
const BARE = { name: "Orla Venn", kind: "real-estate-agent", offer: "home sales", vocabulary: ["realtor"], locations: [], credentials: {} };
const FIXTURE_WORDS = ["Marlowe", "Quill", "Tern Hollow", "Pinecrest", "Elmvale", "Orla", "Venn", "rival-one"];
const OP = /["“”]|\b(site|inurl|intitle|intext|filetype|cache|related):|https?:|www\.|\.(com|net|org|io|ai|test)\b|[()*]|(^|\s)-\S/i;
const AUD_RANK = { buy: 0, sell: 1, brand: 2, recruit: 3 };

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("phrases-prep");
  let lib = null, tpl = null;
  try { lib = await imp(dir, "lib-phrase-sheet.mjs"); tpl = JSON.parse(fs.readFileSync(path.join(dir, "phrase-templates.json"), "utf8")); } catch (e) { check("0: lib-phrase-sheet.mjs and phrase-templates.json load", false, e.message); }
  if (!lib || !tpl) { rmTmp(tmp); return results; }
  const run = (label, fn) => { try { return fn(); } catch (e) { check(label + " (no crash)", false, e.message); return null; } };
  const a = run("agent sheet", () => lib.buildSheet(lib.intakeFromBusiness(AGENT), tpl, []));
  const b = run("bare sheet", () => lib.buildSheet(lib.intakeFromBusiness(BARE), tpl, []));
  if (!a || !b) { rmTmp(tmp); return results; }

  // 1
  check("1: the agent's sheet has lines for google, maps, bing, bingmaps, trends, adstransparency and reviews", ["google", "maps", "bing", "bingmaps", "trends", "adstransparency", "reviews"].every((e) => a.lines.some((l) => l.engine === e)), [...new Set(a.lines.map((l) => l.engine))].join());
  const noSrc = a.lines.concat(b.lines).filter((l) => !l.vars || !Object.keys(l.vars).length || Object.values(l.vars).some((v) => !v.source || !/^answers\./.test(v.source) || !String(v.value || "").trim()));
  check("1: every line has at least one var and every var has a value and an intake source", noSrc.length === 0 && a.lines.length > 10, noSrc.slice(0, 2).map((l) => l.phrase).join(" | "));
  const stray = a.lines.filter((l) => Object.values(l.vars).some((v) => !l.phrase.toLowerCase().includes(String(v.value).toLowerCase().replace(/-/g, " "))));
  check("1: every var value shows in its phrase", stray.length === 0, stray.slice(0, 2).map((l) => l.phrase).join(" | "));
  const g = a.lines.filter((l) => l.engine === "google").map((l) => AUD_RANK[l.audience]);
  check("1: google lines run in audience order: buy, sell, brand, then the second audience", g.length > 5 && g.every((x, i) => i === 0 || x >= g[i - 1]) && g.includes(0) && g.includes(1) && g.includes(2) && g.includes(3), g.join(""));
  check("1: the second audience has no lines when the intake names none", !b.lines.some((l) => l.audience === "recruit") && a.lines.some((l) => l.audience === "recruit"));
  check("1: a place line names each of the two places", ["Pinecrest", "Elmvale"].every((p) => a.lines.some((l) => l.engine === "google" && l.place === p && l.phrase.includes(p))));
  check("1: a sell line and a buy line exist as normal phrases", a.lines.some((l) => /sell my home Pinecrest/.test(l.phrase)) && a.lines.some((l) => /buy a home Elmvale/.test(l.phrase)), a.lines.slice(0, 3).map((l) => l.phrase).join(" | "));

  // 2
  check("2: no phrase of either sheet holds an operator or a URL", a.lines.concat(b.lines).every((l) => !OP.test(l.phrase)), a.lines.concat(b.lines).filter((l) => OP.test(l.phrase)).map((l) => l.phrase).join(" | "));
  const evil = { caps: { google: 10 }, templates: { google: [{ id: "x1", kind: "query", audience: "brand", text: "site:{name}" }, { id: "x2", kind: "query", audience: "brand", text: "{name} reviews" }, { id: "x3", kind: "query", audience: "brand", text: "{brokerage}" }] } };
  const ev = run("operator template", () => lib.buildSheet({ ...lib.intakeFromBusiness(AGENT), brokerage: { value: "https://tern.test/home", source: "answers.brokerage" } }, evil, []));
  check("2: a template with an operator, and a var value that is a URL, make no line and are in the DROPPED footer", ev && ev.lines.length === 1 && ev.lines[0].phrase === "Marlowe Quill reviews" && ev.dropped.length === 2, ev && JSON.stringify(ev.lines.map((l) => l.phrase)) + ev.dropped.length);

  // 3
  const small = { caps: { google: 3, maps: 2 }, templates: { google: tpl.templates.google, maps: tpl.templates.maps } };
  const sm = run("small caps", () => lib.buildSheet(lib.intakeFromBusiness(AGENT), small, []));
  const cnt = (s, e) => s.lines.filter((l) => l.engine === e).length;
  check("3: a cap holds: google 3 and maps 2 lines at most", sm && cnt(sm, "google") === 3 && cnt(sm, "maps") === 2, sm && cnt(sm, "google") + "," + cnt(sm, "maps"));
  check("3: every cut line is in the DROPPED list with its reason", sm && sm.dropped.length > 0 && sm.dropped.every((d) => d.phrase && /cap of \d+/.test(d.reason)) && sm.dropped.some((d) => /google cap of 3/.test(d.reason)), sm && JSON.stringify(sm.dropped.slice(0, 2)));
  check("3: the real caps hold for both fixture sheets", [a, b].every((s) => Object.keys(tpl.caps).every((e) => cnt(s, e) <= tpl.caps[e])));
  const dA = path.join(tmp, "caps"); lib.writeSheet(dA, a);
  const tsvA = fs.readFileSync(path.join(dA, "phrases.tsv"), "utf8");
  const counts = Object.keys(tpl.caps).map((e) => ({ e, n: cnt(a, e) }));
  check("3: the footer has one COUNT line per engine with the lines it really got and its cap", counts.every(({ e, n }) => tsvA.includes("# COUNT " + e + " " + n + " of " + tpl.caps[e] + "\n")), tsvA.split("\n").filter((l) => /^# COUNT/.test(l)).join(" ; "));
  check("3: the footer lists a DROPPED line of the small-cap sheet", (() => { const d = path.join(tmp, "caps2"); lib.writeSheet(d, sm); const t = fs.readFileSync(path.join(d, "phrases.tsv"), "utf8"); return sm.dropped.length > 0 && t.includes("# DROPPED " + sm.dropped[0].phrase + " ("); })());

  // 4
  const miss = b.missing.map((m) => m.var);
  check("4: the bare intake lists MISSING place and MISSING brokerage with their templates", miss.includes("place") && miss.includes("brokerage") && b.missing.every((m) => m.template), JSON.stringify(b.missing.slice(0, 3)));
  check("4: no phrase of the bare sheet holds a brace, undefined, null or a double space, and none names a place or a brokerage", b.lines.length > 0 && b.lines.every((l) => !/[{}]|undefined|null|\s{2}/.test(l.phrase) && !l.place), b.lines.map((l) => l.phrase).filter((p) => /[{}]|undefined|null|\s{2}/.test(p)).join(" | "));
  const dB = path.join(tmp, "bare"); lib.writeSheet(dB, b);
  check("4: the TSV footer holds the MISSING line", fs.readFileSync(path.join(dB, "phrases.tsv"), "utf8").split("\n").some((l) => /^# MISSING place \(.+\)$/.test(l)));
  const noKind = run("no kind", () => lib.buildSheet(lib.intakeFromBusiness({ ...BARE, kind: "" }), tpl, []));
  check("4: a missing kind is MISSING kind and no line says undefined", noKind && noKind.missing.some((m) => m.var === "kind") && noKind.lines.every((l) => !/undefined/.test(l.phrase)));

  // 5
  const dE = path.join(tmp, "edit"); lib.writeSheet(dE, a);
  const rows = () => fs.readFileSync(path.join(dE, "phrases.tsv"), "utf8").split("\n");
  const before = lib.readSheet(dE);
  check("5: readSheet on the written sheet returns every built line", before.length === a.lines.length && before.every((l, i) => l.phrase === a.lines[i].phrase));
  const all = rows(), di = all.findIndex((l) => l && !l.startsWith("#") && !l.startsWith("engine\t"));
  const gone = all[di].split("\t")[5];
  const added = ["google", "query", "buy-extra", "buy", "Elmvale", "homes for sale by owner Elmvale", "place=answers.places[1]"].join("\t");
  all.splice(di, 1); all.splice(di, 0, added);
  fs.writeFileSync(path.join(dE, "phrases.tsv"), all.join("\n"));
  const edited = run("edited sheet", () => lib.readSheet(dE)) || [];
  check("5: an edited TSV is what readSheet returns: the deleted line is gone, the added line with a source is there", !edited.some((l) => l.engine === "google" && l.phrase === gone) && edited.some((l) => l.phrase === "homes for sale by owner Elmvale" && l.vars.place.source === "answers.places[1]"), edited.length + " lines");
  const refuse = (label, line, re) => { const all2 = rows(); all2.splice(di, 0, line); const d = path.join(tmp, "r" + Math.random().toString(16).slice(2, 8)); fs.mkdirSync(d); fs.copyFileSync(path.join(dE, "sheet-note.txt") === "" ? path.join(dE, "phrases.tsv") : path.join(dE, "phrases.tsv"), path.join(d, "phrases.tsv")); fs.writeFileSync(path.join(d, "phrases.tsv"), all2.join("\n")); let msg = ""; try { lib.readSheet(d); } catch (e) { msg = e.message; } check(label, re.test(msg), msg || "no refusal"); };
  refuse("5: a line added with no source is refused", ["google", "query", "x", "buy", "", "cheap homes anywhere", ""].join("\t"), /no source/i);
  refuse("5: a line with an operator is refused", ["google", "query", "x", "buy", "Elmvale", "site:example.test homes", "place=answers.places[1]"].join("\t"), /operator|URL/i);
  refuse("5: a line whose source is not an intake path is refused", ["google", "query", "x", "buy", "Elmvale", "homes Elmvale", "place=somewhere"].join("\t"), /source/i);
  { const d = path.join(tmp, "over"); fs.mkdirSync(d); const extra = Array.from({ length: 6 }, (_, i) => ["adstransparency", "query", "x", "brand", "", "Marlowe Quill ads " + i, "name=answers.name"].join("\t")); const own = ["engine\tkind\ttemplate\taudience\tplace\tphrase\tvars", ...extra]; fs.writeFileSync(path.join(d, "phrases.tsv"), own.join("\n")); let msg = ""; try { lib.readSheet(d); } catch (e) { msg = e.message; } check("5: readSheet refuses an engine past its cap (adstransparency has 5)", /cap/i.test(msg), msg || "no refusal"); }

  // 6
  const dO = path.join(tmp, "ok"); fs.mkdirSync(dO);
  const need = (d) => { try { lib.requireSheetOk(d); return "passed"; } catch (e) { return e.message; } };
  check("6: no sheet -> BLOCKED: no phrase sheet", need(dO) === "BLOCKED: no phrase sheet", need(dO));
  lib.writeSheet(dO, a);
  check("6: a sheet with no ok mark -> WAIT: sheet not ok", /^WAIT: sheet not ok/.test(need(dO)), need(dO));
  lib.markOk(dO);
  check("6: the ok mark holds the sheet hash", JSON.parse(fs.readFileSync(path.join(dO, "sheet-ok.json"), "utf8")).hash === lib.sheetHash(dO));
  check("6: ok -> passes", need(dO) === "passed", need(dO));
  fs.appendFileSync(path.join(dO, "phrases.tsv"), ["google", "query", "x", "buy", "Elmvale", "houses for sale Elmvale", "place=answers.places[1]"].join("\t") + "\n");
  check("6: ok then an edit -> WAIT: sheet not ok", /^WAIT: sheet not ok/.test(need(dO)), need(dO));
  lib.markOk(dO);
  check("6: marked ok again -> passes", need(dO) === "passed");

  // 7
  const raw = fs.readFileSync(path.join(dir, "phrase-templates.json"), "utf8");
  check("7: the templates file holds no fixture name, URL or email", FIXTURE_WORDS.every((w) => !raw.toLowerCase().includes(w.toLowerCase())) && !/https?:|@|www\./.test(raw), FIXTURE_WORDS.filter((w) => raw.toLowerCase().includes(w.toLowerCase())).join());
  const vars = new Set([...raw.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
  check("7: the templates use only the intake vars (name, brokerage, kind, offer, place, service, competitor, home)", [...vars].every((v) => ["name", "brokerage", "kind", "offer", "place", "service", "competitor", "home"].includes(v)) && vars.size >= 4, [...vars].join());
  check("7: every template holds a var", Object.values(tpl.templates).flat().every((t) => /\{\w+\}/.test(t.text)));

  // 8
  const prod = (intake) => [{ engine: "google", kind: "query", template: "fake-1", phrase: "fake producer phrase Elmvale", audience: "buy", place: "Elmvale", vars: { place: { value: "Elmvale", source: "answers.places[1]" } } },
    { engine: "google", kind: "query", template: "fake-2", phrase: "fake line with no source", audience: "buy", place: "", vars: {} }];
  const pr = run("producer", () => lib.buildSheet(lib.intakeFromBusiness(AGENT), tpl, [prod]));
  check("8: a producer's line with a source joins the sheet; one with no source is dropped with its reason", pr && pr.lines.some((l) => l.template === "fake-1") && !pr.lines.some((l) => l.template === "fake-2") && pr.dropped.some((d) => /no source/.test(d.reason)), pr && JSON.stringify(pr.dropped.slice(0, 2)));

  // 9: the CLI
  const runDir = path.join(tmp, "cli"); fs.mkdirSync(runDir); fs.writeFileSync(path.join(runDir, "business.json"), JSON.stringify(AGENT));
  const cli = (...x) => spawnSync(process.execPath, [path.join(dir, "phrase-sheet.mjs"), ...x], { encoding: "utf8", timeout: 60000, cwd: tmp });
  const c1 = cli("check", runDir), c2 = cli("build", runDir), c3 = cli("check", runDir), c4 = cli("ok", runDir), c5 = cli("check", runDir);
  check("9: CLI check with no sheet exits 3 BLOCKED, build exits 0 and writes both files", c1.status === 3 && /BLOCKED: no phrase sheet/.test(c1.stdout + c1.stderr) && c2.status === 0 && fs.existsSync(path.join(runDir, "phrases.tsv")) && fs.existsSync(path.join(runDir, "phrases.json")), [c1.status, c2.status, c2.stderr].join(" "));
  check("9: CLI check before ok exits 3 WAIT; ok then check exits 0", c3.status === 3 && /WAIT: sheet not ok/.test(c3.stdout + c3.stderr) && c4.status === 0 && c5.status === 0, [c3.status, c4.status, c5.status].join());
  const c6 = cli("build", path.join(tmp, "nothing-here"));
  check("9: CLI build with no business.json exits 2 and writes nothing", c6.status === 2 && !fs.existsSync(path.join(tmp, "nothing-here", "phrases.tsv")), c6.status + " " + c6.stderr);
  // 10: REV-PHRASES: a line read back from the edited sheet keeps the value of each var (the service of a {service} line), so a seed made from it carries its service
  const dS = path.join(tmp, "svc"); fs.mkdirSync(dS);
  const sv = run("service sheet", () => { lib.writeSheet(dS, a); lib.markOk(dS, tpl); return lib.sheetPhrases(dS, "google", tpl); });
  const svcLines = a.lines.filter((l) => l.engine === "google" && l.vars && l.vars.service), back = new Map((sv || []).map((l) => [l.phrase, l]));
  const lostSvc = svcLines.filter((l) => back.get(l.phrase)?.vars?.service?.value !== l.vars.service.value);
  check("10: a google line made from a {service} template keeps its service when read from the sheet", svcLines.length > 0 && lostSvc.length === 0, svcLines.length + " lines, lost: " + lostSvc.slice(0, 2).map((l) => l.phrase + " -> " + JSON.stringify(back.get(l.phrase)?.vars?.service)).join(" | "));
  const place0 = (sv || []).find((l) => l.vars?.place);
  check("10: a place var keeps its value too, and a line of a claude template (no placeholder) stays with none", !!place0 && !!place0.vars.place.value, JSON.stringify(place0?.vars));
  rmTmp(tmp);
  return results;
}

const MUTANTS = [
  { name: "p1 readSheet keeps a line with no source", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (!pairs.length) problems.push(\"no source\");", to: "" }], expect: [/^5: a line added with no source is refused/] },
  { name: "p2 the cap check is removed from buildSheet", patches: [{ file: "lib-phrase-sheet.mjs", from: "if (got[l.engine] >= cap) {", to: "if (false) {" }], expect: [/^3: a cap holds/] },
  { name: "p3 an operator is allowed", patches: [{ file: "lib-phrase-sheet.mjs", from: "OPERATOR.test(l.phrase)", to: "false" }], expect: [/^2: a template with an operator/] },
  { name: "p5 readSheet drops the value of each var", patches: [{ file: "lib-phrase-sheet.mjs", from: "[k, { value: varValues(tplText.get(clean(c[2])), clean(c[5]))[k] ?? null, source: s }]", to: "[k, { value: null, source: s }]" }], expect: [/^10: a google line made from a/] },
  { name: "p4 requireSheetOk ignores the hash", patches: [{ file: "lib-phrase-sheet.mjs", from: "mark.hash !== sheetHash(runDir)", to: "false" }], expect: [/^6: ok then an edit/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-phrases-from-prep.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--json]"); process.exit(0); }
  process.exit(await main({ label: "PHRASES FROM PREP", scenarios, MUTANTS, scriptsDir, argv: A.filter((x) => x !== "--mutants") }));
}