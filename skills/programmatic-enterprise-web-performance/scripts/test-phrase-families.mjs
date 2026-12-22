// Usage: node test-phrase-families.mjs [--no-mutants] [--mutant <part of a name>] [--targets-only] [--json]
// The shape check of rules/phrase-families/<trade>.json (SELLING-PHRASES, part 1): text files of the searches of people close to paying, per trade.
// No file, no network. The check itself is lib-phrase-families.mjs; this test runs it over the real files and over one broken copy per rule.
// Client names: the same keyed hashes as test-client-names.mjs (CLIENT_NAMES_GUARD_KEY); without the key the real files are not checked for names
// here (CI has the key, and test-client-names.mjs reads every tracked file anyway). The broken-copy case runs on an invented key and word.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checker, main } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const TRADES = ["real-estate-agent", "insurance-agency", "cash-home-buyer", "default"];
const J = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

async function scenarios(dir) {
  const results = [], check = checker(results);
  const L = await import(pathToFileURL(path.join(dir, "lib-phrase-families.mjs")).href + "?" + Date.now());
  const rules = path.join(dir, "..", "rules");
  const town = L.townFinder(J(path.join(here, "..", "rules", "gazetteer", "us.json")));
  const guard = J(path.join(here, "client-names-guard.json"));
  const realName = L.nameFinder(process.env.CLIENT_NAMES_GUARD_KEY, guard);
  if (!realName) console.log("NOTE client names: no CLIENT_NAMES_GUARD_KEY, the real files are not checked for names here");
  const tradeFile = (t) => { try { return J(path.join(rules, "industries", t + ".json")); } catch { return null; } };
  const needsOf = (t) => { const i = tradeFile(t)?.intents; return i ? Object.keys(i) : null; };

  const docs = {};
  for (const t of TRADES) {
    let found = [{ rule: "file", at: t, text: "not read" }];
    try {
      docs[t] = J(path.join(rules, "phrase-families", t + ".json"));
      found = L.problems(docs[t], { trade: t, needs: needsOf(t), town, isName: realName });
    } catch (e) { found[0].text = e.message; }
    check("file " + t + " is well formed", !found.length, found.map((p) => p.rule + " " + p.at + " " + p.text).join(" | "));
  }

  const fam = (t) => docs[t]?.families || [];
  const ids = (t) => fam(t).map((f) => f.id);
  const needs = (t) => new Set(fam(t).map((f) => f.need));
  const missing = (have, want) => want.filter((w) => !have.includes(w));
  const covers = (name, t, want, have = ids(t)) => check(name, docs[t] && !missing(have, want).length, "missing: " + missing(have, want).join(", "));
  covers("real estate has every ordered family", "real-estate-agent", ["best-agent", "agent-cost", "sell-fast", "probate-inherited", "divorce", "relocation", "downsizing", "first-home"]);
  covers("insurance has every ordered family and product line", "insurance-agency", ["best-agency", "mortgage-protection-cost", "term-life-cost", "whole-life-cost", "universal-life-cost", "fixed-annuity", "fixed-indexed-annuity", "income-annuity", "life-do-i-need", "after-life-event", "join-as-agent"]);
  const lines = [...new Set((tradeFile("insurance-agency")?.seeds?.queries || []).map((q) => q.productLine))];
  check("insurance covers every product line the trade file names", lines.length >= 5 && !missing([...needs("insurance-agency")], lines).length, "lines " + lines.join(",") + " missing: " + missing([...needs("insurance-agency")], lines).join(", "));
  const joins = fam("insurance-agency").filter((f) => f.need === "recruiting");
  check("joining as an agent is its own second audience", joins.length > 0 && joins.every((f) => f.audience === "recruit") && fam("insurance-agency").every((f) => f.need === "recruiting" || !f.audience), JSON.stringify(joins.map((f) => [f.id, f.audience])));
  covers("cash buyer has best, cost, fast, as-is and inherited", "cash-home-buyer", ["best-buyer", "offer-cost", "sell-fast", "as-is", "inherited"]);
  covers("a local service has best, cost, emergency and repair or replace", "default", ["best", "cost", "emergency", "repair-or-replace"]);
  const cash = fam("real-estate-agent").flatMap((f) => f.forms || []).filter((f) => /\bcash\b|we buy/.test(f.text));
  check("no cash family in the agent file", docs["real-estate-agent"] && !cash.length, cash.map((f) => f.text).join(" | "));

  const legal = fam("real-estate-agent").flatMap((f) => f.forms || []).filter((f) => /who gets the house/.test(f.text));
  check("no lawyer's question in the agent file", docs["real-estate-agent"] && !legal.length, legal.map((f) => f.text).join(" | "));

  // one broken copy per rule; every name and word here is invented
  const key = "invented-key", hm = (w) => crypto.createHmac("sha256", key).update(w).digest("hex");
  const invented = L.nameFinder(key, { check: hm("guardcheckword"), names: [hm("zorvane")] });
  const good = () => ({ trade: "invented-trade", note: "invented", families: [
    { id: "best", need: "best", who: "Someone comparing before calling", town: true, near: "now", forms: [{ text: "best {service} in {place}", source: "held suggestions of a client run, 2026-10-23" }] },
    { id: "cost", need: "cost", who: "Someone weighing the price", town: false, near: "choosing", forms: [{ text: "how much does it cost", source: "held suggestions of a client run, 2026-10-23" }] },
  ] });
  const found = (doc, ctx) => L.problems(doc, { trade: "invented-trade", needs: null, town, isName: invented, ...ctx }).map((p) => p.rule);
  check("a good invented file passes", !found(good()).length, found(good()).join(","));
  const broken = (rule, name, change, ctx) => { const d = good(); change(d, d.families[0], d.families[0].forms[0], d.families[1]); const r = found(d, ctx); check("broken copy fails: " + name, r.includes(rule), "expected " + rule + ", got [" + r.join(",") + "]"); };
  broken("key", "an unknown key in the file", (d) => { d.extra = 1; });
  broken("key", "a volume on a family", (d, f) => { f.volume = 90; });
  broken("key", "a volume on a form", (d, f, x) => { x.volume = 90; });
  broken("trade", "the trade is not the file name", (d) => { d.trade = "other"; });
  broken("family-id", "the same id twice", (d, f, x, g) => { g.id = f.id; });
  broken("need", "a need the trade's table does not hold", () => {}, { needs: ["best"] });
  check("an own label listed by the file passes beside the table", !found({ ...good(), ownNeeds: ["cost"] }, { needs: ["best"] }).length, found({ ...good(), ownNeeds: ["cost"] }, { needs: ["best"] }).join(","));
  broken("need", "a family with no need", (d, f) => { delete f.need; });
  broken("who", "no who", (d, f) => { f.who = ""; });
  broken("who", "a proper name in who", (d, f) => { f.who = "A seller called Zed"; });
  broken("near", "an unknown nearness", (d, f) => { f.near = "soon"; });
  broken("town", "needs a town but a form has none", (d, f, x) => { x.text = "best {service}"; });
  broken("town", "needs no town but a form has one", (d, f, x, g) => { g.forms[0].text = "cost in {place}"; });
  broken("forms", "no form", (d, f) => { f.forms = []; });
  broken("forms", "five forms", (d, f) => { f.forms = [1, 2, 3, 4, 5].map((n) => ({ text: "best {service} " + n + " {place}", source: f.forms[0].source })); });
  broken("placeholder", "an unknown placeholder", (d, f, x) => { x.text = "best {agent} in {place}"; });
  broken("length", "a form over 80 characters", (d, f, x) => { x.text = "best {service} in {place} " + "very ".repeat(12); });
  broken("twice", "a phrase twice", (d, f) => { f.forms.push({ ...f.forms[0], text: "best {service}  in {place}" }); });
  broken("source", "no source", (d, f, x) => { delete x.source; });
  broken("source", "a source that names no kind and date", (d, f, x) => { x.source = "seen somewhere"; });
  broken("off", "a form with no source that is on", (d, f, x) => { x.source = "own reading, no source yet"; });
  broken("off", "a form with no source that says off: false", (d, f, x) => { x.source = "own reading, no source yet"; x.off = false; });
  broken("off", "an off mark that is not true", (d, f, x) => { x.off = "yes"; });
  broken("repair", "repair or replace without the mark for a service that ends in repair", (d, f, x, g) => { g.forms[0].text = "{service} or replace"; });
  const asleep = good(); Object.assign(asleep.families[0].forms[0], { source: "own reading, no source yet", off: true });
  check("a form with no source passes when it is off", !found(asleep).length, found(asleep).join(","));
  broken("lowercase", "a capital letter in a form", (d, f, x) => { x.text = "Best {service} in {place}"; });
  broken("town-name", "a town in a form", (d, f, x) => { x.text = "best {service} in springfield {place}"; });
  broken("rival", "a rival in a form", (d, f, x) => { x.text = "best zillow {service} in {place}"; });
  broken("client-name", "a client name in a form", (d, f, x) => { x.text = "best zorvane {service} {place}"; });
  broken("client-name", "a client name in who", (d, f) => { f.who = "Someone who knows zorvane"; });
  check("a wrong key finds no names and says so", L.nameFinder("other-key", { check: hm("guardcheckword"), names: [] }) === null, "a finder was built on a wrong key");
  return results;
}

const F = "lib-phrase-families.mjs";
const off = (name, from, expect) => ({ name, patches: [{ file: F, from, to: "if (false) " }], expect: [expect] });
const MUTANTS = [
  off("unknown keys pass", "if (extra.length) ", /unknown key|a volume/),
  off("the trade is not checked", "if (doc.trade !== ctx.trade) ", /trade is not the file name/),
  off("an id may repeat", "if (ids.has(f.id)) ", /same id twice/),
  off("any need passes the table", "if (ctx.needs && !ctx.needs.includes(f.need) && !(doc.ownNeeds || []).includes(f.need)) ", /table does not hold/),
  off("who is not checked", "if (!oneLine(f.who)) ", /no who|proper name/),
  off("any nearness passes", "if (!NEAR.includes(f.near)) ", /unknown nearness/),
  off("the town flag is not checked", "if (x.text.includes(\"{place}\") !== f.town) ", /town/),
  off("any number of forms passes", "if (forms.length < 1 || forms.length > 4) ", /no form|five forms/),
  off("any placeholder passes", "if (/[{}]/.test(bare)) ", /unknown placeholder/),
  off("any length passes", "if (x.text.length > 80) ", /over 80/),
  off("a phrase may be there twice", "if (seen.has(norm)) ", /phrase twice/),
  off("any source passes", "if (!SOURCE.test(x.source || \"\")) ", /no source|names no kind/),
  off("a form with no source may be on", "if (x.source === OWN_READING && x.off !== true) ", /with no source that is on/),
  off("any off mark passes", "if (\"off\" in x && x.off !== true) ", /off mark that is not true/),
  off("repair or replace for any service", "if (/\\breplace(ment)?\\b/.test(x.text) && f.serviceEnds !== \"repair\") ", /repair or replace without the mark/),
  off("capitals pass", "if (x.text !== x.text.toLowerCase()) ", /capital letter/),
  off("towns pass", "if (town) ", /town in a form/),
  off("rivals pass", "if (rival) ", /a rival/),
  off("client names pass in forms", "if (ctx.isName?.(bare)) ", /client name in a form/),
  off("client names pass in who", "if (ctx.isName?.(f.who)) ", /client name in who/),
  { name: "a cash form in the agent file", patches: [{ file: "../rules/phrase-families/real-estate-agent.json", from: "\"sell my house fast in {place}\"", to: "\"we buy houses {place}\"" }], expect: [/no cash family/] },
  { name: "an ordered family is dropped", patches: [{ file: "../rules/phrase-families/real-estate-agent.json", from: "\"id\": \"downsizing\"", to: "\"id\": \"downsizing-gone\"" }], expect: [/every ordered family$/] },
  { name: "a product line is dropped", patches: [{ file: "../rules/phrase-families/insurance-agency.json", from: "\"id\": \"universal-life-cost\"", to: "\"id\": \"universal-gone\"" }], expect: [/every ordered family and product line/] },
];

process.exit(await main({ label: "PHRASE FAMILIES", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
