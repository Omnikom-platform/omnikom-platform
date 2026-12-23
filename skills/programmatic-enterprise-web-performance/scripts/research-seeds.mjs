// Seed queries for the research stage: the starting list that every demand source expands.
// Usage: node research-seeds.mjs <target> --service "realtor" [--service "we buy houses"]... [--pattern "{service} in {city} {st}"]...
//        [--query "raw query"]... [--file seeds.json|.txt] [--no-places] [--cwd DIR]
// service x place x pattern is the method this project used by hand on 2026-10-17 (11 cities x intents); the services and patterns come
// from the owner's answers (the main session passes them), the places from business.json. Default patterns: "{service} in {city}",
// "best {service} in {city}"; one bare "{service}" query per service. Nothing here is a volume or a ranking.
// --industry SLUG adds the seed queries of rules/industries/<slug>.json (seeds.queries: product line, intent, local or national; recalled, no volume).
// G3: seeds are a PROPOSAL the owner approves (approve.mjs <target> seeds). Every query carries `from` (where it came from: "service list (--service)",
// "definition vocabulary", "--query", "industry pack <slug>", "file <name>"). With no --service (and no --query/--file/--industry) the service list is business.json `vocabulary`
// (the words the owner said the business and its readers use) and the file says so: `serviceListFrom: "definition vocabulary"`.
// A location whose name is a list ("California, New York and Florida") is a label, not a place: each serviceArea entry is its own place (research-lib knownPlaces).
// Output: research/seeds.json { serviceListFrom, queries:[{query, source, from, location}] }. No service, no vocabulary and no query => BLOCKED (exit 3).
import fs from "node:fs";
import path from "node:path";
import { Blocked, Usage, stripBom, context, needBusiness, runCli, writeStep, writeBlocked, knownPlaces, normQuery, expandTemplate } from "./research-lib.mjs";
import { rulesDir } from "./lib-rules.mjs";
import { markOk, sheetPhrases, buildSheet, intakeFromBusiness, loadTemplates, lineProblem, buildRunSheet, SHEET_WAIT, NEED_WORDS, worthOf, withBusinessRead, chosenForOf, sheetChosenFor } from "./lib-phrase-sheet.mjs";

// The seed queries an industry pack ships (rules/industries/<slug>.json seeds.queries): recalled demand, no volume. A {city} template expands per service-area city.
// The folder follows PEWP_RULES_DIR like every other ruleset (the mutants runner copies the scripts elsewhere and points it at the real rules).
export function packSeeds(slug, dir = path.join(rulesDir(), "industries")) {
  if (!/^[a-z0-9-]+$/.test(String(slug))) throw new Usage(`--industry ${slug}: not a pack slug`);
  const f = path.join(dir, `${slug}.json`);
  let pack; try { pack = JSON.parse(stripBom(fs.readFileSync(f, "utf8"))); } catch (e) { throw new Usage(`--industry ${slug}: ${e.code === "ENOENT" ? "no rules/industries/" + slug + ".json" : e.message}`); }
  const qs = pack.seeds?.queries;
  if (!Array.isArray(qs) || !qs.length) throw new Usage(`--industry ${slug}: the pack has no seeds.queries`);
  return qs.map((x) => ({ query: x.query, source: `industry pack ${slug}: ${x.productLine || "general"} / ${x.intent || "?"} / ${x.scope || "?"} (recalled demand, no volume)` }));
}

// PHRASES-FROM-PREP PB2C: with no service, query, file or industry named by the caller, the seeds ARE the lines of the phrase sheet (engines google and claude), read only after "sheet ok".
// No sheet or no ok = BLOCKED, nothing is written. The generator below (services x places x patterns) stays only for a caller that names its own services, queries, file or pack.
const FROM_SHEET = true;
// PHRASES-GAP: a kind of search the seeds do not ask is stated here, with what was measured, so phrases-check (missingSearchKinds) passes on a stated gap. Only the need kind is judged here.
export function kindGapsOf(queries) {
  const n = (queries || []).length;
  return n && !queries.some((q) => NEED_WORDS.test(String(q.query).toLowerCase())) ? { need: "none of the " + n + " seed phrases asks a need (need, how to, help, fix, repair, emergency, problem, where can i)" } : {};
}
export const SHEET_LIST = "phrases.tsv (sheet ok)";
// PHRASESHEET: the seeds step is where the run waits for the sheet: it builds phrases.tsv when it is not there (never over a sheet that is), and a sheet with no "sheet ok" is a wait for a person (NeedsInput),
// not a BLOCKED line with a shell command; take.mjs marks the ok when the person presses Resume.
export class NeedsInput extends Error {}
const fromSheet = (ctx, engines, wait = false) => {
  try { return engines.flatMap((e) => sheetPhrases(ctx.pewp, e)); }
  catch (e) { const m = String(e.message || e); if (wait && /^WAIT: sheet not ok/.test(m)) throw new NeedsInput(SHEET_WAIT); throw new Blocked(m + (/^BLOCKED/.test(m) ? " | unblocks: node phrase-sheet.mjs build <run folder>, read phrases.tsv, then: sheet ok" : "")); }
};
// what the Bing step asks: the bing lines of the sheet, 40 at most
export const sheetBingSeeds = (ctx) => [...new Set(fromSheet(ctx, ["bing"]).map((l) => normQuery(l.phrase)).filter(Boolean))].slice(0, 40);
async function sheetSeeds(ctx, wait) { // wait false (research.mjs, which has no person to wait for): no sheet built, the old BLOCKED lines
  const out = new Map(), places = [];
  if (wait && !fs.existsSync(path.join(ctx.pewp, "phrases.tsv"))) await buildRunSheet(ctx.pewp, ctx.business);
  // CHAIN-2: a business the run read from its own site (intake --read writes notAsked) has nobody to press Resume: the sheet is ok by the same rule that signs the business
  if (wait && Array.isArray(ctx.business?.notAsked)) { markOk(ctx.pewp); console.log("phrase sheet ok by rule: the business was read from its own site; phrases.tsv stays to be read"); }
  // PHRASE-WORTH: in a cut sheet the google lines are the short hand list, so the bing lines (yes and maybe by worth) are seeds too
  for (const l of fromSheet(ctx, worthOf(ctx.pewp) ? ["google", "bing", "claude"] : ["google", "claude"], wait)) {
    const q = normQuery(l.phrase); if (l.kind !== "query" || !q || out.has(q)) continue;   // a question for an assistant is never a search nor a page
    // CHAIN-7 (HEAD's ruling): for a business read from its own site a proposed search worth "yes" counts for a draft, at most 25, never as measured demand
    const read = l.engine === "claude" && Array.isArray(ctx.business?.notAsked), judged = read ? worthOf(ctx.pewp) : null;
    if (read && ([...out.values()].filter((x) => x.source === "claude").length >= 25 || (judged && !judged.some((r) => normQuery(r.phrase) === q && String(r.sells?.value).startsWith("yes"))))) continue;
    if (l.place && !places.includes(l.place)) places.push(l.place);
    const svc = l.vars?.service?.value;
    out.set(q, l.engine === "claude" ? { query: q, source: "claude", from: read ? "proposed from the client's own page https://" + ctx.business.domain + "/, not measured" : "phrases.tsv (claude phrases.md)", location: l.place || null } : { query: q, source: (l.audience === "brand" ? "brand: sheet " : "sheet: ") + l.template, from: SHEET_LIST, ...(svc ? { service: svc } : {}), location: l.place || null });
  }
  const queries = [...out.values()], kg = kindGapsOf(queries);
  const made = sheetChosenFor(ctx.pewp);   // AUDIENCE-CONFIRM: these searches were chosen for the sheet's audience, not for the read of today
  return writeStep(ctx, "seeds", { ...(made ? { chosenFor: made } : {}), serviceListFrom: SHEET_LIST, placesUsed: places, patterns: [], droppedTemplates: [], queries, ...(Object.keys(kg).length ? { kindGaps: kg } : {}) });
}

export async function run(ctx, { services = [], patterns = [], raw = [], file = null, noPlaces = false, industry = null, sheetWait = true } = {}) {
  const b = needBusiness(ctx);
  if (FROM_SHEET && !services.some((x) => String(x).trim()) && !raw.length && !file && !industry) return sheetSeeds(ctx, sheetWait);
  const pats = patterns.length ? patterns : ["{service} in {city} {st}", "best {service} in {city} {st}"]; // with the state: "fremont" alone is also a town in Ohio, Nebraska ... (AMRIT-LIST)
  const out = new Map();
  const places = knownPlaces(b), dropped = [];
  const add = (query, source, location = null, from = "--query (given by the main session)", service = null) => { // a {city} template is expanded per service-area city; anything else unfilled is dropped and listed
    const raw = String(query ?? ""), texts = expandTemplate(raw, places.map((p) => p.city));
    if (!texts.length) { if (raw.trim()) dropped.push({ text: raw, source, why: "an unfilled placeholder and no service-area city to fill it" }); return; }
    texts.forEach((t, i) => { const q = normQuery(t); if (q && !out.has(q)) out.set(q, { query: q, source, from, ...(service ? { service } : {}), location: /\{city\}/i.test(raw) ? places[i].label : location }); });
  };
  // no --service: the definition's vocabulary is the service list (owner-only field of business.json, C2); the seeds are still a proposal the owner approves
  const given = services.map((x) => x.trim()).filter(Boolean);
  const vocab = (Array.isArray(b.vocabulary) ? b.vocabulary : []).map((x) => String(x ?? "").trim()).filter(Boolean);
  const explicit = raw.length > 0 || !!file || !!industry; // seeds the caller named itself (--query, --file, --industry) are not widened with the vocabulary
  const svc = given.length ? given : explicit ? [] : vocab, serviceListFrom = given.length ? "service list (--service)" : svc.length ? "definition vocabulary" : null;
  const listNote = given.length ? "owner-approved service list" : "the definition's vocabulary, proposed for the owner to approve";
  // PB2G: --service fills the google templates of phrase-templates.json (the lines that name a service), the same templates as the sheet; --pattern is no longer used
  if (svc.length) {
    const tpl = loadTemplates(), intake = { ...intakeFromBusiness(b), services: svc.map((v, i) => ({ value: v, source: "answers.vocabulary[" + i + "]" })) };
    for (const l of buildSheet(intake, tpl, []).lines) if (l.engine === "google" && (l.vars?.service || l.audience === "brand") && !(noPlaces && l.vars.place)) add(l.phrase, l.audience === "brand" ? `brand: template ${l.template} (what people type to find this business itself)` : `template: ${l.template} (${listNote})`, l.place || null, serviceListFrom, l.vars?.service?.value || null);
  }
  // PB2G: a query the caller names itself is refused when it holds an operator or a URL (the same rule as a sheet line)
  const plain = (flag, q) => { if (lineProblem({ engine: "google", kind: "query", phrase: String(q ?? "").replace(/\{city\}/gi, "x") || "x", vars: {} }, { google: 1 }) === "operator or URL in the phrase") throw new Usage(`${flag} "${q}": operator or URL in the query (type plain words)`); };
  for (const q of raw) { plain("--query", q); add(q, "given by the main session", null, "--query (given by the main session)"); }
  if (industry) for (const x of packSeeds(industry)) { plain("--industry " + industry, x.query); add(x.query, x.source, null, `industry pack ${industry}`); }
  let brought = null;   // AUDIENCE-CONFIRM: a list brought in from a file was chosen before today: it keeps the audience it records, or none
  if (file) {
    let txt; try { txt = stripBom(fs.readFileSync(file, "utf8")); } catch (e) { throw new Usage(`--file ${file}: ${e.code === "ENOENT" ? "file not found" : e.message}`); }
    let j = null; if (/\.json$/i.test(file)) { try { j = JSON.parse(txt); } catch (e) { throw new Usage(`--file ${file}: not valid JSON (${e.message})`); } }
    brought = j?.chosenFor || null;
    for (const x of j ? (j.queries || j) : txt.split(/\r?\n/)) { plain("--file " + path.basename(file), typeof x === "string" ? x : x?.query); add(typeof x === "string" ? x : x.query, `file ${path.basename(file)}`, x?.location || null, `file ${path.basename(file)}`); }
  }
  if (!out.size) { const m = "no seeds: pass --service \"<what customers search for>\" (with the places from business.json), --query, or --file, or have the owner state the business vocabulary at intake; the owner approves the list (approve.mjs <target> seeds)"; writeBlocked(ctx, "seeds", m); throw new Blocked(m); }
  const made = file ? brought : chosenForOf(withBusinessRead(ctx.pewp, b));
  return writeStep(ctx, "seeds", { ...(made ? { chosenFor: made } : {}), serviceListFrom, placesUsed: noPlaces ? [] : places.map((p) => p.label), patterns: pats, droppedTemplates: dropped, queries: [...out.values()] });
}

await runCli(import.meta.url, "node research-seeds.mjs <target> --service S [--pattern P]... [--query Q]... [--file F] [--industry SLUG] [--no-places] [--cwd DIR]", ["no-places"], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  let r;
  try {
    r = await run(ctx, { services: a.all("service"), patterns: a.all("pattern"), raw: a.all("query"), file: a.get("file"), noPlaces: a.has("no-places"), industry: a.get("industry") });
  } catch (e) { if (e instanceof NeedsInput) { console.log(e.message); process.exitCode = 3; return; } throw e; }
  return `OK seeds: ${r.queries.length} queries (${r.placesUsed.length} places) -> ${path.join(ctx.rdir, "seeds.json")}`;
});