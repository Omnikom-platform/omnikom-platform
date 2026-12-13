// Usage: node checker-rules.mjs <url or profile:slug> [--cwd DIR]
// The checker step of audit-live by program (AB-7, parts AU.D-6 and SS.B-4): the measurable rules of tools/audit judge the run's newest complete snapshot, and every rule
// that has a defect becomes one root cause. No model, no network, no snapshot taken here: it reads the snapshot folder the snapshot step left.
//   {work}/checker/.checks/causes.json   the list report-live reads (the 9 keys merge.mjs writes, one cause per rule with a FAIL or a WARN)
//   {work}/checker/.checks/plan.json     { createdAt, snapshot: true, engine: { rulesRun, rulesInChecklist, pages }, slices: [], skipped: {}, families: [] }
//   {work}/checker/.checks/REPORT.md     its first line says it was written by program from <rulesRun> of <rulesInChecklist> rules, then one line per cause
// The ledger (AB-17, lib-ledger.mjs): LEDGER.md and ledger.json beside them, one row for every rule of the checklist: FAIL (WARN for a W rule) or WARN
// from the program's findings, NOT CHECKED "SKIP: <why>" for a SKIP, PASS with the program's evidence, and NOT CHECKED "no program check" for a rule the
// program does not have. The LEDGER line is printed before the CHECKER line. A broken checklist is exit 3.
// A local business (VE-4): when the run's profile ({pewp}/approved/business.json, else {pewp}/business.json) has a local kind (LOCAL_KIND) and names a place, three
// more rules judge the pages' JSON-LD: LOC-005 no LocalBusiness-family node (the type the kind names is said), LOC-006 a local node with no address (PostalAddress with a
// locality and a region), LOC-007 a Person with no sameAs (a person of the business; no Person at all is no finding). They join the program's rules (rulesRun counts them).
// A site not known to be local gets none of them, and its ledger rows say so.
// It never says the whole checklist was checked: the rules the program has are a part of the checklist, and the rest is not checked in a live audit.
// Exit 0: last line CHECKER: <c> causes from <f> findings, <rulesRun> of <rulesInChecklist> rules checked by program. Exit 3 (BLOCKED, nothing written, an older causes.json stays):
// no snapshot, the rule program is not there or throws, no checklist index. Exit 2: usage.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { makeVars } from "./lib-pipeline.mjs";
import { runFolderOf } from "./lib-home.mjs";
import { latestComplete } from "./live-target.mjs";
import { walledNewest } from "./lib-snapwall.mjs";
import { readChecklist, finishLedger, ledgerLine, writeLedger } from "./lib-ledger.mjs";

const USAGE = "usage: node checker-rules.mjs <url or profile:slug> [--cwd DIR]";
const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The program's words for a finding's status (tools/audit/index.mjs and its checks): FAIL, WARN and SKIP; a pass is no finding at all.
// FAIL and WARN are defects; SKIP (the rule could not judge) and every other word are not, and are left out.
const DEFECT = new Set(["FAIL", "WARN"]);
// the head's table: the program's severity word to the word causes.json and the report use
const SEVERITY = { P0: "critical", P1: "high", P2: "medium", W: "low" };
const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

// ---- VE-4: a local business and its schema ----
// The profile kind (intake's KIND_BY_TYPE, the other way round) to the schema.org type a business of that kind names. Every value is LocalBusiness or one of its
// subtypes in rules/schema-subtypes.json (the test checks it). "local" is decided here and only here: a kind in this table AND at least one named place in locations[].
const LOCAL_KIND = { "real-estate-agent": "RealEstateAgent", plumber: "Plumber", electrician: "Electrician", dentist: "Dentist", "insurance-agency": "InsuranceAgency", lawyer: "LegalService", restaurant: "Restaurant", hvac: "HVACBusiness", "roofing-contractor": "RoofingContractor", "general-contractor": "GeneralContractor", "auto-repair": "AutoRepair", "medical-practice": "MedicalBusiness", "financial-service": "FinancialService", accountant: "AccountingService", "home-services": "HomeAndConstructionBusiness", "local-service": "LocalBusiness", "professional-service": "ProfessionalService" };
export const LOCAL_RULES = [{ id: "LOC-005", severity: "P1" }, { id: "LOC-006", severity: "P1" }, { id: "LOC-007", severity: "W" }].map((r) => ({ ...r, source: "scripts/checker-rules.mjs, checklist/search-engines.md " + r.id, notCovered: [] }));
const LOCAL_IDS = new Set(LOCAL_RULES.map((r) => r.id));
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
export function localFacts(pewp) {
  const b = readJson(pewp + "/approved/business.json") || readJson(pewp + "/business.json");
  if (!b || typeof b !== "object") return { local: false, why: "the run holds no business profile" };
  const type = LOCAL_KIND[String(b.kind || "").trim()];
  if (!type) return { local: false, why: "the profile's kind (" + (b.kind || "none") + ") is not a local-business kind" };
  const places = (Array.isArray(b.locations) ? b.locations : []).filter((l) => l && typeof l === "object" && (l.name || l.address || (Array.isArray(l.serviceArea) && l.serviceArea.length)));
  if (!places.length) return { local: false, why: "the profile names no place" };
  return { local: true, type };
}
// the review and rating parts of a node hold other people's names: a Person there is a reviewer, not a person of the business
const OTHERS = new Set(["review", "reviews", "author", "aggregateRating", "reviewRating", "comment"]);
const typesOf = (n) => [].concat(n["@type"] ?? []).map(String);
const text = (v) => typeof v === "string" && v.trim().length > 0;
// a node whose only keys are @id (and @type) points at another node: it is not an entity, the full node is judged where it stands (a reference to nothing says nothing)
const isRef = (n) => n["@id"] !== undefined && Object.keys(n).every((k) => k === "@id" || k === "@type");
function nodesOf(page) {
  const out = [];
  const walk = (n, line) => {
    if (Array.isArray(n)) return n.forEach((x) => walk(x, line));
    if (!n || typeof n !== "object") return;
    if (n["@type"] !== undefined && !isRef(n)) out.push({ node: n, line });
    for (const [k, v] of Object.entries(n)) if (!OTHERS.has(k)) walk(v, line);
  };
  for (const blk of page.jsonld || []) if (blk && blk.parsed) walk(blk.parsed, blk.line);
  return out;
}
export function localFindings(pages, facts, subtypes) {
  const isLocalType = (t) => t === "LocalBusiness" || subtypes.includes(t);
  const f = (rule, page, line, what, status) => ({ rule, page, line, what, status });
  if (!pages.length) return LOCAL_RULES.map((r) => f(r.id, undefined, undefined, "no page of the site was read", "SKIP"));
  const out = [], all = [...pages].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).map((p) => ({ p, nodes: nodesOf(p) }));
  if (!all.some((x) => x.nodes.some((n) => typesOf(n.node).some(isLocalType)))) {
    const paths = pages.map((p) => p.path).sort(), shown = paths.slice(0, 5).join(", ") + (paths.length > 5 ? " and " + (paths.length - 5) + " more" : "");
    out.push(f("LOC-005", undefined, undefined, "The site does not tell search engines it is a local business: no page carries structured data (JSON-LD) of type " + facts.type + " or of another LocalBusiness type. Expected type: " + facts.type + ". Read " + paths.length + " page" + (paths.length === 1 ? "" : "s") + ": " + shown + ".", "FAIL"));
  }
  const okAddress = (a) => [].concat(a ?? []).some((x) => x && typeof x === "object" && typesOf(x).includes("PostalAddress") && text(x.addressLocality) && text(x.addressRegion));
  for (const { p, nodes } of all) for (const { node, line } of nodes) {
    const types = typesOf(node);
    if (types.some(isLocalType) && !okAddress(node.address)) {
      const given = node.areaServed !== undefined && node.areaServed !== null && node.areaServed !== "" && !(Array.isArray(node.areaServed) && !node.areaServed.length);
      out.push(f("LOC-006", p.path, line, "The " + types.find(isLocalType) + " entry" + (text(node.name) ? " for " + node.name : "") + " has no address with a town and a state or region (PostalAddress)." + (given ? " It lists the places it serves (areaServed), but that is not an address." : ""), "FAIL"));
    }
    if (types.includes("Person") && ![].concat(node.sameAs ?? []).some(text)) out.push(f("LOC-007", p.path, line, "The person " + (text(node.name) ? node.name : "(no name given)") + " has no sameAs link to a profile on another site.", "WARN"));
  }
  return out;
}
function subtypesOf(skillDir) {
  const j = readJson(path.join(skillDir, "rules", "schema-subtypes.json")) || readJson(path.join(SKILL, "rules", "schema-subtypes.json"));
  if (!Array.isArray(j?.LocalBusiness) || !j.LocalBusiness.length) throw blocked("the schema subtype table has no LocalBusiness row (rules/schema-subtypes.json)", "restore skills/programmatic-enterprise-web-performance/rules/schema-subtypes.json");
  return j.LocalBusiness;
}
async function pagesOf(snapDir, skillDir, io) {
  const load = io.loadSite || (await import(pathToFileURL(path.join(skillDir, "..", "..", "tools", "audit", "lib", "site.mjs")).href)).loadSite;
  return [...load(snapDir).pages.values()].filter((p) => p.status === 200);
}

class Stop extends Error { constructor(message, exit) { super(message); this.exit = exit; } }
const blocked = (what, unblocks) => new Stop("BLOCKED: " + what + " | unblocks: " + unblocks, 3);

// the rule program, from the repository root two folders above the skill; the skill may be linked outside the repository
async function loadProgram(skillDir) {
  const file = path.join(skillDir, "..", "..", "tools", "audit", "index.mjs");
  if (!fs.existsSync(file)) throw blocked("the rule program is not here (" + file.replace(/\\/g, "/") + ")", "run this from a clone of the repository, where tools/audit/index.mjs is");
  try { const m = await import(pathToFileURL(file).href); return { audit: m.audit, listRules: m.listRules }; }
  catch (e) { throw blocked("the rule program failed (" + e.message + ")", "node tools/audit/run.mjs --help"); }
}

// the checklist: the count report-live reads from INDEX.md, and the rule's own text from its line ("- SEC-010 P1 [http, edge] text")
function checklist(skillDir) {
  const dirPath = path.join(skillDir, "checklist"), index = fs.existsSync(path.join(dirPath, "INDEX.md")) ? fs.readFileSync(path.join(dirPath, "INDEX.md"), "utf8") : "";
  const m = /shipgate spec ([\d.]+), (\d+) rules/.exec(index);
  if (!m) throw blocked("the checklist has no index with its rule count (" + path.join(dirPath, "INDEX.md").replace(/\\/g, "/") + ")", "restore skills/programmatic-enterprise-web-performance/checklist/INDEX.md");
  const text = new Map();
  for (const name of fs.readdirSync(dirPath).filter((x) => x.endsWith(".md") && x !== "INDEX.md")) {
    for (const line of fs.readFileSync(path.join(dirPath, name), "utf8").split(/\r?\n/)) {
      const l = /^- ([A-Z][A-Z0-9]*-\d+) (?:P0|P1|P2|W)\S*(?: \([^)]*\))? \[[^\]]*\] (.+)$/.exec(line);
      if (l && !text.has(l[1])) text.set(l[1], l[2].trim());
    }
  }
  const ck = readChecklist(dirPath);
  if (ck.broken) throw blocked("the checklist is broken: " + ck.problems.slice(0, 4).join("; "), "fix skills/programmatic-enterprise-web-performance/checklist (INDEX.md and the pack files must agree)");
  return { total: Number(m[2]), text, ck };
}

// the ledger of a live audit: a row for every rule of the checklist, from the program's result
const NO_PROGRAM = "no program check in tools/audit (a live audit by program judges only the measurable rules)";
function ledgerOf(ck, list, res, notLocal) {
  const has = new Set(list.map((r) => r.id)), rows = [];
  for (const r of ck.rules) {
    if (!has.has(r.id)) { rows.push({ rule: r.id, verdict: "NOT CHECKED", evidence: notLocal && LOCAL_IDS.has(r.id) ? "not known to be a local business (" + notLocal + "): the local schema rules were not run" : NO_PROGRAM }); continue; }
    const mine = res.findings.filter((x) => x.rule === r.id), of = (s) => mine.filter((x) => x.status === s);
    if (of("FAIL").length) rows.push({ rule: r.id, verdict: r.grade === "W" ? "WARN" : "FAIL", evidence: [...new Set(of("FAIL").map(idOf))].slice(0, 3).join("; ") });
    else if (of("WARN").length) rows.push({ rule: r.id, verdict: "WARN", evidence: [...new Set(of("WARN").map(idOf))].slice(0, 3).join("; ") });
    else if (of("SKIP").length) rows.push({ rule: r.id, verdict: "NOT CHECKED", evidence: "SKIP: " + (of("SKIP")[0].what || "the rule could not judge") });
    else rows.push({ rule: r.id, verdict: "PASS", evidence: LOCAL_IDS.has(r.id) ? "checker-rules local schema rule " + r.id + ", " + res.localPages + " pages read" : "tools/audit rule " + r.id + ", " + res.pages.length + " pages, exit " + res.exit + " of the program" });
  }
  return finishLedger(ck, rows);
}

const idOf = (x) => x.rule + "@" + (x.page || "site") + (x.line === undefined || x.line === null ? "" : "#" + x.line);

// the program's result to the list of causes (and how many findings were defects): one per rule with a defect, sorted as merge.mjs sorts, numbered C01, C02, ...
function derive(res, list, texts) {
  if (!res || !Array.isArray(res.findings) || !Array.isArray(res.pages)) throw new Error("its result has no findings and pages");
  const sev = new Map([...list, ...(res.rules || [])].map((r) => [r.id, r.severity]));
  const byRule = new Map();
  for (const x of res.findings) if (DEFECT.has(x.status)) byRule.set(x.rule, [...(byRule.get(x.rule) || []), x]);
  const causes = [...byRule].map(([rule, mine]) => {
    const severity = SEVERITY[sev.get(rule)];
    if (!severity) throw new Error("rule " + rule + " has no severity of P0, P1, P2 or W");
    const ids = [...new Set(mine.map(idOf))], text = texts.get(rule);
    return {
      id: "", severity, rules: [rule], fixAt: ["platform"],
      problem: rule + ": " + mine[0].what + (ids.length > 1 ? " (and " + (ids.length - 1) + " more)" : ""),
      fix: text ? "Meet " + rule + ": " + text : "Meet " + rule,
      pages: new Set(mine.map((x) => x.page || "site")).size, findings: ids, scripts: [],
    };
  }).sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.pages - a.pages || b.findings.length - a.findings.length || a.rules[0].localeCompare(b.rules[0]));
  causes.forEach((c, i) => { c.id = "C" + String(i + 1).padStart(2, "0"); });
  return { causes, kept: [...byRule.values()].reduce((n, m) => n + m.length, 0) };
}

async function produce(argv, io) {
  const skillDir = io.skillDir || SKILL, key = argv[0];
  const at = argv.indexOf("--cwd");
  if (!key || key.startsWith("--") || (at >= 0 && (!argv[at + 1] || argv[at + 1].startsWith("--")))) throw new Stop(USAGE, 2);
  let vars;
  try { vars = makeVars({ url: key, client: "", skillDir, data: at >= 0 ? path.resolve(argv[at + 1]) : runFolderOf(key).data }); } catch (e) { throw new Stop(e?.name === "HomeError" ? "BLOCKED: " + e.message : e.message + "\n" + USAGE, e?.name === "HomeError" ? 3 : 2); }   // no --cwd: the run's home (lib-home.mjs); two homes = BLOCKED (3)
  const snapshots = vars.runDir + "/snapshots", snap = latestComplete(snapshots);
  const wall = walledNewest(snapshots);   // SNAPWALL: the newest snapshot is a wall page saved as the page: never judged
  if (wall && (!snap || path.basename(wall.dir) > path.basename(snap.dir))) throw blocked("the snapshot of this site is WALLED (status " + wall.status + ", " + wall.dir.replace(/\\/g, "/") + "): the site answered a wall, not its pages", "run the snapshot step again (it reads by the US exit and the real Edge)");
  if (!snap) throw blocked("there is no snapshot of this site (" + snapshots + ")", "run the snapshot step first");
  const out = vars.work + "/checker/.checks", lines = checklist(skillDir);
  const program = io.audit && io.listRules ? { audit: io.audit, listRules: io.listRules } : await loadProgram(skillDir);
  let causes, kept, list, res;
  const facts = localFacts(vars.pewp);
  try {
    list = program.listRules(); res = await program.audit(snap.dir, {});
    if (facts.local) {
      if (!res || !Array.isArray(res.findings)) throw new Error("its result has no findings and pages");
      const pages = await pagesOf(snap.dir, skillDir, io);
      list = [...list, ...LOCAL_RULES]; res = { ...res, localPages: pages.length, findings: [...res.findings, ...localFindings(pages, facts, subtypesOf(skillDir))] };
    }
    ({ causes, kept } = derive(res, list, lines.text));
  }
  catch (e) { throw new Stop("BLOCKED: the rule program failed (" + e.message + ") | unblocks: node tools/audit/run.mjs --help", 3); }
  const ledger = ledgerOf(lines.ck, list, res, facts.local ? null : facts.why);
  const said = list.length + " of " + lines.total + " rules";
  const plan = { createdAt: new Date().toISOString(), snapshot: true, engine: { rulesRun: list.length, rulesInChecklist: lines.total, pages: res.pages.length }, slices: [], skipped: {}, families: [] };
  const md = ["This list was written by program from " + said + " of the checklist, with no model; the rest of the checklist was not checked.",
    ...causes.map((c) => [c.id, c.severity, c.rules[0], c.pages + " page" + (c.pages === 1 ? "" : "s"), c.problem].join(" | "))].join("\n") + "\n";
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + "/causes.json", JSON.stringify(causes, null, 1) + "\n");
  fs.writeFileSync(out + "/plan.json", JSON.stringify(plan, null, 1) + "\n");
  fs.writeFileSync(out + "/REPORT.md", md);
  writeLedger(out, ledger);
  io.ledgerLine = ledgerLine(ledger);
  return "CHECKER: " + causes.length + " causes from " + kept + " findings, " + said + " checked by program";
}

// io: { audit, listRules, skillDir } stand in for the rule program and the skill folder (the test hands in an invented result); returns { code, line }
export async function checkerRules(argv, io = {}) {
  try { const line = await produce(argv, io); return { code: 0, line, ledger: io.ledgerLine }; }
  catch (e) { if (!(e instanceof Stop)) throw e; return { code: e.exit, line: e.message }; }
}

if (isMain(import.meta.url)) {
  const r = await checkerRules(process.argv.slice(2));
  if (r.ledger) console.log(r.ledger);
  (r.code === 2 ? console.error : console.log)(r.line);
  process.exit(r.code);
}
