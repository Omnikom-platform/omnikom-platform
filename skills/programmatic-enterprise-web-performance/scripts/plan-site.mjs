// S3 plan: from <pewp>/targets.json (+ business.json) build <pewp>/plan/ : sitemap.json (one cluster = one page, hubs and
// spokes, slugs, internal-link plan with anchors), briefs/<slug>.md (the builder's spec; the S5 gate tests the built page
// against it), programmatic.json (data source + numeric quality gate), offsite.json (links, local, AI visibility),
// priorities.json (impact / effort, quick wins first), summary.md. Deterministic, no network, no model.
// Words (contract C7): sitemap.json is "the page plan" (which pages exist, what each targets); the file search engines read is the
// sitemap file (sitemap.xml), made later from the built pages. Owner-facing text never calls the plan a bare "sitemap".
// Usage: node plan-site.mjs <pewp dir> [--today YYYY-MM-DD] [--authority <authority.json>] [--citations <citations.json>]
//        [--hub-min 4] [--home-max-links 40] [--prog-min-words 1000] [--prog-min-unique 600] [--prog-min-facts 5]
//        [--prog-max-similarity 0.4] [--data-source "<text>"] [--require-approved-business]
// --require-approved-business (put it after the folder): refuse (exit 1) unless approved/business.json exists and is the current business.json.
// Prompt map (DECISIONS 35, schemas/prompt-map.md): when approved/prompt-map.json or research/prompt-map.json exists, every row is answered. improve-page adds the prompt to that
// page's brief (## Prompts this page answers), new-page adds a `situation` or `comparison` page, earn-mention goes to plan/offsite.json; plan/prompt-coverage.json says which
// page covers which row (GT-014 and the publish audit read it). A comparison page's facts about the other option come from plan/comparison-facts.json, each with a URL and a date.
// Exit 0 written, 1 targets.json / business.json / prompt-map.json / comparison facts invalid (nothing written), 2 cannot judge (file missing).
// Ported from this project's own specs (Harbor & Pine): icm/work/seo-analyst/CODE-NEEDS-SEO.md (§1 page types, §2 schema per
// page type, §5 internal-linking rules, §6 content templates and the city-page floor), icm/knowledge/market/must-have.md
// (M-01..M-13), icm/phase-1/protocols/p1.2-site-plan (one target keyword per page, title <=60, description <=160).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validate, validateBusiness } from "./targets-validate.mjs";
import { tokens, overlap, slugify, titleCase, STOP, THRESHOLD } from "./lib-text.mjs";
import { normPath } from "./lib-site.mjs";
import { loadIndustry, RULES_DIR, readFindings } from "./lib-plan.mjs";
import { planAdds } from "./lib-ai-intents.mjs";
import { compatibleTypes } from "./lib-growth.mjs";
import * as state from "./state.mjs";
import { latestComplete } from "./live-target.mjs";
import * as approveLib from "./approve.mjs";
import { writePlanDigest } from "./lib-plan-digest.mjs";
import { PromptMapError, loadPromptMap, routeRows, loadFacts, factLine, coverageDoc, mentionId, NO_FACTS, FACTS_FILE } from "./lib-prompt-plan.mjs";
import { pageTitle, pageWords, planFromData, needOf } from "./lib-plan-data.mjs";
import * as planRows from "./lib-plan-rows.mjs";
import { newestExport, exportDays, byDayOf, automatedIn } from "./lib-loop-needs.mjs";
import { automatedPhrases } from "./lib-machine-showings.mjs";
import { loadWorth } from "./lib-plan-worth.mjs";
import * as research from "./research-lib.mjs";
import { checkLists, markCommand } from "./list-audience.mjs";
const { knownPlaces } = research;
import * as siteFile from "./lib-plan-site-file.mjs";

const args = process.argv.slice(2);
const opt = (k, d = null) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const pos = args.filter((x, i) => !x.startsWith("--") && !String(args[i - 1] || "").startsWith("--"));
const OPTS = {
  today: opt("--today", new Date().toISOString().slice(0, 10)), hubMin: +opt("--hub-min", 4), homeMax: +opt("--home-max-links", 40),
  progMinWords: +opt("--prog-min-words", 1000), progMinUnique: +opt("--prog-min-unique", 600), progMinFacts: +opt("--prog-min-facts", 5),
  progMaxSim: +opt("--prog-max-similarity", 0.4), dataSource: opt("--data-source"),
};
const noBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s); // a UTF-8 BOM (PowerShell 5.1, Notepad) is not a JSON error
const j = (f) => JSON.parse(noBom(fs.readFileSync(f, "utf8")));
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const trunc = (s, n) => (s.length <= n ? s : s.slice(0, n + 1).replace(/\s+\S*$/, "").replace(/[\s,;:|-]+$/, ""));

// ---- the page kinds and their outlines (CODE-NEEDS-SEO §1, §6) ----

function kindOf(c, p) {
  if (p === "/") return "home";
  if (c.location && /city|area|location|neighbou?rhood|local/i.test(c.winningFormat)) return "city-landing";
  if (c.intent === "informational" || /guide|blog|article|how-to|question/i.test(c.winningFormat)) return "guide";
  return "money";
}
function outlineFor(kind, ctx) {
  const { brand, City } = ctx;
  const faq = ctx.questions.length ? ["Frequently asked questions"] : [];
  switch (kind) {
    case "home": return ["Who we are", "How we help", "Areas we serve", ...faq, `Talk to ${brand}`];
    case "city-landing": return [`Why work with ${brand} in ${City}`, `How we help in ${City}`, `${City} market and neighbourhood facts`, "What it costs", ...faq, `Talk to ${brand}`];
    case "guide": return ["The short answer", "What changes the answer", "Step by step", "Common mistakes", ...faq, "Next step"];
    case "situation": return ["The short answer", "Your situation", "How the options compare", "What your limit changes", "Next step"];
    case "comparison": return ["The short answer", "The options side by side", "Where each option is stronger", "Who each option suits", "Next step"];
    case "hub": return ["Where we work", "How we choose what to cover"];
    default: return ["How it works", "What you get", "Proof: reviews and results", ...faq, "Get started"];
  }
}
function schemaFor(kind, nQuestions, bizKind) {
  const packed = industry?.pageTypes?.find((t) => t.plannerKind === kind)?.schema; // an industry pack names the schema of each page kind it knows
  if (packed) return [...packed.filter((t) => t !== "FAQPage"), ...(nQuestions >= 2 && kind !== "home" && kind !== "hub" ? ["FAQPage"] : [])]; // like the built-in choice: no FAQPage on the home or a hub page
  const biz = bizKind === "real-estate-agent" ? "RealEstateAgent" : business.locations?.length ? "LocalBusiness" : "Organization"; // no place in the record: nothing local is claimed
  const faq = nQuestions >= 2 ? ["FAQPage"] : [];
  switch (kind) {
    case "home": return [biz, "WebSite"];
    case "city-landing": return [bizKind === "real-estate-agent" ? "WebPage" : "Service", ...faq];
    case "guide": return ["Article", ...faq];
    case "situation": case "comparison": return ["Article", ...faq];
    case "hub": return ["WebPage"];
    default: return ["Service", ...faq];
  }
}
const DEFAULT_WORDS = { home: [600, 1200], "city-landing": [1000, 1800], guide: [900, 2200], money: [700, 1400], hub: [250, 800], situation: [700, 1600], comparison: [800, 1800] };
const CTA = { leads: "Contact us", calls: "Call us", bookings: "Book a time", sales: "Get a quote" };

// ---- load and validate ----
if (!pos[0]) { console.error("usage: node plan-site.mjs <pewp dir> [options]"); process.exit(2); }
const pewp = path.resolve(pos[0]);
// AUDIENCE-CONFIRM 3b: an older plan is withdrawn before anything is judged, so a refusal, a crash or a stop at the time limit leaves none to sign: it stays readable, but
// without its digest approve.mjs refuses it. The last write of a good run puts the new digest there.
const older = path.join(pewp, "plan", "digest.json");
fs.rmSync(older, { force: true });
function withdraw() { // -> the line a refusal says about the older plan, or null
  return fs.existsSync(path.join(pewp, "plan", "sitemap.json")) ? "the plan in plan/ is from an earlier run, not from this data: it can no longer be signed" : null;
}
const sayWithdrawn = () => { const gone = withdraw(); if (gone) console.log(gone); };
let targets, business;
try { targets = j(path.join(pewp, "targets.json")); business = j(path.join(pewp, "business.json")); } catch (e) {
  sayWithdrawn();
  if (e.code === "ENOENT" && args.includes("--as-step")) { console.log("BLOCKED: targets.json or business.json not found | unblocks: run the analysis and approve-business"); process.exit(3); }
  console.log(`ERROR plan cannot judge: ${e.code === "ENOENT" ? "targets.json or business.json not found in " + pewp : e.message}`); process.exit(2);
}
// G2: the owner approved the business definition (approve.mjs <target> business --by NAME). Kept behind one helper so the check is easy to switch:
// the shared approvedMatches (C1: the lock's sha256) when approve.mjs exports it, else approved/business.json equal to business.json byte for byte.
function businessApproved() {
  if (typeof approveLib.approvedMatches === "function") { try { return approveLib.approvedMatches(pewp, "business").ok === true; } catch { return false; } }
  try { return fs.readFileSync(path.join(pewp, "approved", "business.json")).equals(fs.readFileSync(path.join(pewp, "business.json"))); } catch { return false; }
}
if (args.includes("--require-approved-business") && !businessApproved()) {
  sayWithdrawn();
  if (args.includes("--as-step")) { console.log("BLOCKED: business.json is not the approved one | unblocks: approve.mjs <target> business --by NAME"); process.exit(3); }
  console.error("business.json is not approved by the owner: run approve.mjs <target> business --by NAME (or intake again if it changed)");
  process.exit(1);
}
const vt = validate(targets), vb = validateBusiness(business);
if (!vt.ok || !vb.ok) {
  sayWithdrawn();
  console.log(`FAIL plan targets.json / business.json invalid, nothing written (${vt.errors.length + vb.errors.length} error(s); run targets-validate.mjs)`);
  for (const e of [...vt.errors, ...vb.errors].slice(0, 10)) console.log(`  ${e.rule} ${e.path}: ${e.message}`);
  process.exit(1);
}
// The business read (job PROFILE-FROM-DATA, owner 2026-12-13 17:26: "the decision on making the website will never come from before the data"):
// {pewp}/business-read.json holds the site type and the audiences the data shows, each resting on rows (file + field and/or quote). The form's
// answers are drafts: where the read exists the plan follows it. A type or audience with no row that checks out is BLOCKED, nothing written.
const readPath = path.join(pewp, "business-read.json");
let readDoc = null;
try { readDoc = j(readPath); } catch (e) { if (e.code !== "ENOENT") readDoc = { bad: e.message }; }
// The refusal is written plain first and BLOCKED for a pipeline step (--as-step) second, so the "--as-step flag ignored" mutant of test-page-plan-step.mjs
// finds its patch text once, on the approval check above (UNIFY 2026-12-19: both lines carried the same text after the merge).
const blockPlan = (why, unblock) => { sayWithdrawn(); if (!args.includes("--as-step")) { console.error(`plan refused: ${why}`); process.exit(1); } console.log(`BLOCKED: ${why} | unblocks: ${unblock}`); process.exit(3); };
if (args.includes("--require-business-read") && !readDoc) blockPlan("no business-read.json: the plan never comes before the data", "run the business-read step");
function rowHolds(row) { // a row counts only when its file is in the run, its field is set and its words are found
  if (!row || typeof row.file !== "string" || !row.file) return false;
  const f = path.resolve(pewp, row.file);
  if (!f.startsWith(path.dirname(pewp) + path.sep) || !fs.existsSync(f)) return false;
  let hay;
  try { hay = fs.readFileSync(f, "utf8"); } catch { return false; }
  if (row.field) {
    let v; try { v = String(row.field).split(".").reduce((o, k) => (o == null ? undefined : o[k]), JSON.parse(noBom(hay))); } catch { return false; }
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return false;
    hay = typeof v === "string" ? v : JSON.stringify(v);
  } else if (!row.quote) return false;
  if (row.quote && !hay.toLowerCase().includes(String(row.quote).toLowerCase())) return false;
  return true;
}
// the read names the snapshot it was made from: a site saved again since then has not been read
if (readDoc && typeof readDoc.snapshot === "string") { const now = latestComplete(path.join(pewp, "..", "snapshots")); if (now && path.resolve(pewp, readDoc.snapshot) !== path.resolve(now.dir)) blockPlan("the business read was made from an older snapshot of the site", "run the business-read step again"); }
const basis = { state: "no business read", siteType: null, audiences: [], questions: [] };
const formAudience = business.audience;
if (readDoc) {
  if (readDoc.bad) blockPlan(`business-read.json cannot be read (${readDoc.bad})`, "run the business-read step again");
  const withRows = (x) => (x && typeof x.value === "string" && x.value.trim() && Array.isArray(x.rows) ? { value: x.value.trim(), rows: x.rows.filter(rowHolds) } : null);
  const st = withRows(readDoc.read?.siteType);
  if (!st || !st.rows.length) blockPlan("the site type rests on no data row", "the business-read step names the file and field the site type comes from");
  const auds = (readDoc.read?.audiences || []).slice(0, readDoc.read?.second?.state === "unsure" ? 1 : 2).map(withRows);
  if (!auds.length || auds.some((x) => !x || !x.rows.length)) blockPlan("an audience rests on no data row", "the business-read step names the file and field each audience comes from");
  basis.state = "from business read"; basis.siteType = st; basis.audiences = auds;
  if (readDoc.read.second?.state === "unsure") basis.second = readDoc.read.second;   // unsure who comes second: the plan is for the first audience only, the candidates stay a question
  basis.questions = (readDoc.questions || []).filter((q) => q && q.form && q.data).map((q) => ({ field: q.field, form: q.form, data: q.data, rows: q.rows || [] }));
  if (basis.audiences.length) business.audience = basis.audiences.map((x) => x.value).join(" and ");
}
// AUDIENCE-CONFIRM: no plan on a list made for another audience (list-audience.mjs); a list staff marked goes on, and its age stays printed
const lists = readDoc ? checkLists(pewp, readDoc.read.audiences.map((a) => String(a?.value ?? "").trim()).filter(Boolean), OPTS.today) : { stale: [], marked: [] };
if (lists.stale.length) {
  for (const s of lists.stale) console.log(`${s.why}. Gather it again: ${s.again}. Or look at it and mark it made for this audience: ${markCommand(pewp, s.id)}`);
  const ids = lists.stale.map((s) => s.id);
  blockPlan(`made for another audience, or for none on record: ${ids.join(", ")}`, `gather it again (the commands above), or look at it and mark it: ${ids.map((id) => markCommand(pewp, id)).join(" ; ")}`);
}
for (const l of lists.marked) console.log(l);
let industry = null;
if (business.industry) { try { industry = loadIndustry(business.industry); } catch (e) { sayWithdrawn(); console.log(`ERROR plan cannot judge: ${e.message}`); process.exit(2); } }
// the prompt map (approved copy first); a bad map or a bad fact stops the plan before anything is written
const stopPrompt = (e) => { if (!(e instanceof PromptMapError)) throw e; sayWithdrawn(); console.log(e.code === 2 ? `ERROR plan cannot judge: ${e.message}` : `FAIL plan ${e.message}, nothing written`); for (const l of e.lines) console.log(`  ${l}`); process.exit(e.code); };
let pm = null;
try { pm = loadPromptMap(pewp, { today: OPTS.today }); } catch (e) { stopPrompt(e); }

// ---- pages ----
const brand = business.name;
// A "near me" query has no place, and a "location" that is the business's own name is not a place: the page is local by intent only.
const normName = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const effLocation = (c) => (!c.location || /\b(near me|nearby|close to me)\b/i.test(c.primaryQuery) || normName(c.location) === normName(business.name) ? null : c.location);
// AI questions (phrases.json lines of kind ai-question / ai-follow-up) are not pages: a cluster whose primary query is one is left out
const aiKey = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
let aiSet = new Set();
try { aiSet = new Set((j(path.join(pewp, "phrases.json")).lines || []).filter((l) => l && (l.kind === "ai-question" || l.kind === "ai-follow-up")).map((l) => aiKey(l.phrase))); } catch { aiSet = new Set(); }
const aiClusters = targets.clusters.filter((c) => aiSet.has(aiKey(c.primaryQuery)));
const aiLeftOut = aiClusters.length;
// a page slug over 80 characters: cut at a word end, plus the first 8 hex of the sha1 of the full slug (two long slugs never collide)
const capSlug = (s) => (s.length <= 80 ? s : s.slice(0, 80).replace(/-[^-]*$/, "") + "-" + crypto.createHash("sha1").update(s).digest("hex").slice(0, 8));
const clusters = targets.clusters.filter((c) => !aiSet.has(aiKey(c.primaryQuery))).map((c) => ({ ...c, location: effLocation(c) }));
// PHRASE-WORTH: what the worth check, the held results pages and the newest snapshot say (lib-plan-worth.mjs)
const worth = loadWorth(pewp, { today: OPTS.today });
worth.forgetGone(clusters);
const usedPaths = new Set();
const uniquePath = (p) => { let x = p, n = 2; while (usedPaths.has(x)) x = p.replace(/\/$/, "") + `-${n++}/`; usedPaths.add(x); return x; };
let pages = clusters.map((c) => {
  const kind0 = c.targetPage === "new" ? null : kindOf(c, normPath(c.targetPage));
  const kind = kind0 || kindOf(c, "?");
  const want = c.targetPage === "new" ? `${kind === "guide" ? "/guides" : ""}/${slugify(pageWords(c.primaryQuery))}/` : normPath(c.targetPage), p = uniquePath(want);
  return { cluster: c, path: p, want, kind: p === "/" ? "home" : kind, isNew: c.targetPage === "new" };
});
// ---- which groups become pages (job PLAN-FROM-DATA; rules in lib-plan-data.mjs): only what the run's data supports, one page per intent and town. Every
// group that makes no page is listed with its reason (plan/sitemap.json leftOut and merged, plan/summary.md): the plan gates accept a listed group and
// fail a missing one. Too little data for the first audience stops the plan here, before anything is written.
const optJson = (f) => { try { return j(path.join(pewp, f)); } catch { return null; } };
const serp = optJson("research/serp.json"), checked = optJson("research/phrases-checked.json"), records = { ...(optJson("plan/programmatic-data.json")?.records || {}) };
// given-facts.json: what a document of the client says, by page, each fact with its source and date (the same shape); it is newer than the pages it corrects
for (const [at, r] of Object.entries(optJson("given-facts.json")?.records || {})) records[at] = { ...(records[at] || {}), facts: [...(records[at]?.facts || []), ...(r?.facts || [])] };
// research-lib's demandCaptures (where the run has it) also reads the Google pages taken from outside the area, for demand only
const results = research.demandCaptures ? research.demandCaptures(serp, business) : serp?.captures || [];
const signed = new Set((pm?.rows || []).filter((r) => r.fix?.kind === "improve-page").map((r) => normPath(r.fix.target)));
// the newest Search Console export that holds rows: research/gsc.json can be blocked while a measure run holds a good one
const shownExport = newestExport(pewp);
// showings that look automated stand behind no page on their own (lib-machine-showings)
const machine = automatedPhrases(automatedIn(shownExport?.rows, business, byDayOf(pewp, shownExport)));
// the person's answers on the plan before this one (job PLAN-ROWS): refused ones stop the plan here, before anything is written
const answered = planRows.openPlan(pewp);
if (answered.blocked) {
  for (const l of answered.refused) console.log(`  answer refused: ${l}`);
  blockPlan(answered.blocked, "correct answers/plan-answers.json on the plan screen, then run page-plan again");
}
const places = knownPlaces(business).filter((p) => !/\b(office|branch|headquarters|and)\b|&/i.test(p.city));
// a Yes on a maybe holds its page like a signed prompt row does
const wanted = new Set(planRows.wantedGroups(answered, clusters));
for (const x of pages) if (wanted.has(x.cluster.id)) signed.add(x.path);
const people = optJson("research/bing.json"), judged = new Map((optJson("research/phrase-worth.json")?.phrases || []).map((r) => [String(r.phrase).toLowerCase().trim(), r])), homes = siteFile.homesOf(business, { places, typed: people?.national, judged });
const chosen = planFromData({
  groups: clusters,
  data: {
    kept: checked?.kept, notMeasured: checked?.notMeasured, dropped: optJson("research/phrases-dropped.json")?.dropped,
    suggestions: optJson("research/autocomplete.json")?.rows, results, searchConsole: shownExport?.rows.filter((r) => !machine.has(r.query)),
    readRows: basis.audiences.length ? [basis.siteType, ...basis.audiences].flatMap((x) => [x.value, ...x.rows.map((r) => r.quote).filter(Boolean)]) : [],
    townFacts: pages.flatMap((x) => (x.cluster.location ? (records[x.path]?.facts || []).map((f) => ({ town: x.cluster.location, source: f.source })) : [])),
  },
  // a location's name ("Main office") or a region of two ("X and Y") is not a town to search for
  places, intents: industry?.intents || {},
  rivals: [...(business.competitors || []), ...(optJson("research/competitors.json")?.sites || []).map((s) => ({ domain: s.domain }))],
  audience: basis.audiences[0]?.value || formAudience, served: basis.audiences.map((x) => x.value), unsure: readDoc?.read?.second?.state === "unsure",
  keep: pages.filter((x) => signed.has(x.path)).map((x) => x.cluster.id),
  gate: worth.gate, serviceOf: homes.of,
  signed: (optJson("approved/targets.json")?.clusters || []).filter((c) => clusters.some((x) => x.id === c.id && x.primaryQuery === c.primaryQuery)).map((c) => c.id),
});
const unmatched = chosen.unmatched.map((w) => `audience none of the searches matches, so nothing is left out for it: ${w}`);
// chain-6: the business's own live pages are a plan too. With no new page that data supports, they are written all the same and the step ends PARTIAL with the searches that are missing
const ownPages = siteFile.livePages(pewp), thin = chosen.blocked && ownPages.length ? chosen.blocked.message.split("\n") : null;
if (thin) chosen.blocked = null;
if (chosen.blocked) {
  const [why, ...rest] = chosen.blocked.message.replace(/^BLOCKED plan: /, "").split("\n");
  const asStep = args.includes("--as-step");
  const lines = [...rest, ...unmatched];
  const gone = withdraw();
  if (gone) lines.push(gone);
  // the runner reads and shows the LAST line of a step and keeps the whole output in {pewp}/seo-run/<step>.log: the searches come first, the contract line last
  const asked = rest.filter((l) => l.startsWith("search: ")).length;
  console.log((asStep ? [...lines, `BLOCKED: ${why} | unblocks: gather the ${asked} searches listed above this line (a run keeps them in ${path.join(pewp, "seo-run", "page-plan.log").split(path.sep).join("/")}), then run the plan again`] : [`plan refused: ${why}`, ...lines]).join("\n"));
  process.exit(asStep ? 3 : 1);
}
const uniq = (list) => [...new Set(list)];
// lasting ids, then the person's No: after the data's own judgment, so a group joined into a page he refused does not come up in its place
const phrasesOf = (c) => [c.primaryQuery, ...(c.queries || []), ...(c.secondaryQueries || [])].filter(Boolean).map(planRows.norm);
const liveAt = (c) => (c.targetPage && c.targetPage !== "new" ? normPath(c.targetPage) : null);
const rowId = planRows.sortOut(answered, chosen, clusters, (c) => ({ group: c.id, ...needOf(c, places, industry?.intents || {}), address: liveAt(c), live: !!liveAt(c), phrases: phrasesOf(c) }));
if (Object.keys(answered.store.no).length && !chosen.pages.some((g) => liveAt(g) !== "/")) blockPlan("no page would be left after your answers", "take a No back on the plan screen, then run page-plan again");
const refusedAt = planRows.refusedAt(answered, chosen.leftOut.filter((x) => x.kind === "you-said-no").map((x) => ({ reason: x.reason, paths: pages.filter((p) => p.cluster.id === x.id).flatMap((p) => [p.path, p.want]) })));
const refusedTowns = pages.filter((x) => x.kind === "city-landing" && chosen.leftOut.some((l) => l.id === x.cluster.id && l.kind === "you-said-no")).length;
const chosenById = new Map(chosen.pages.map((g) => [g.id, g]));
worth.existing(chosen, chosenById, clusters);
pages = pages.filter((x) => chosenById.has(x.cluster.id)).map((x) => {
  const g = chosenById.get(x.cluster.id), joined = chosen.merged.filter((m) => m.into === g.id).map((m) => clusters.find((c) => c.id === m.id));
  return { ...x, rowId: rowId.get(x.cluster.id), audienceUnsure: g.audienceUnsure, cluster: { ...x.cluster, secondaryQueries: g.secondaryPhrases, questions: uniq([x.cluster, ...joined].flatMap((c) => c.questions || [])) } };
});
for (const x of pages) { const at = chosenById.get(x.cluster.id).existingAt; if (at) Object.assign(x, { isNew: false, want: at, path: at }); }
// addresses again, now that some groups are gone: live and signed pages first, so a new page takes its plain address when only a merged or left-out group held it
usedPaths.clear();
for (const x of pages) if (!x.isNew || signed.has(x.path)) x.path = uniquePath(x.isNew ? x.path : x.want), x.set = true;
for (const x of pages) { const held = !x.set && planRows.heldAddress(answered, x.rowId, x.want); if (held && !usedPaths.has(held)) x.path = uniquePath(held), x.set = true; }
for (const x of pages) if (!x.set) x.path = uniquePath(x.want);
let home = pages.find((x) => x.path === "/");
if (!home) { usedPaths.add("/"); home = { cluster: null, path: "/", kind: "home", isNew: false, role: "home", rowId: planRows.supportId(answered, "home", "/") }; pages.unshift(home); } else home.role = "home";
const cityPages = pages.filter((x) => x.kind === "city-landing"), townsOf = (l) => new Set(l.map((x) => x.cluster.location)).size; // four services in one town are no list of towns
let hub = null;
// a No on a town takes that page only: the list of towns stands as long as it would have stood with it
const hubId = cityPages.length && townsOf(cityPages) + refusedTowns > 1 && cityPages.length + refusedTowns >= OPTS.hubMin ? planRows.supportId(answered, "areas-hub", "/areas-we-serve/") : null;
if (hubId && !planRows.saidNo(answered, hubId)) { hub = { cluster: null, path: uniquePath("/areas-we-serve/"), kind: "hub", isNew: true, role: "hub", rowId: hubId }; pages.push(hub); }
// prompt rows: improve-page rows join the brief of the page they name, new-page rows become `situation` / `comparison` pages (no cluster, a support page under home)
const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const promptHead = (r) => { const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), a = squash(r.scenario), b = squash(r.comparison), c = squash(r.constraint); return r.fix.pageType === "comparison" ? `${cap(b)}: ${a}, ${c}` : `${cap(a)}: ${b}, ${c}`; };
const cutSlug = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/-[^-]*$/, ""));
let route = null, factsOf = new Map();
if (pm) {
  route = routeRows(pm.rows, new Set(pages.map((x) => x.path)), normPath, refusedAt);
  if (route.problems.length) stopPrompt(new PromptMapError(`${pm.rel} names a page the plan does not have (${route.problems.length} row(s))`, 1, route.problems.slice(0, 12)));
  try { factsOf = loadFacts(pewp, new Set(route.create.filter((r) => r.fix.pageType === "comparison").map((r) => r.id)), OPTS.today); } catch (e) { stopPrompt(e); }
  for (const r of route.create) {
    const head = promptHead(r), slug = cutSlug(slugify(head), 60) || r.id, at = `/${r.fix.pageType === "comparison" ? "vs" : "situations"}/${slug}/`;
    const id = planRows.supportId(answered, "prompt:" + r.id, at, head);
    if (planRows.saidNo(answered, id)) route.left.push({ row: r, reason: planRows.noText(answered, id) });
    else pages.push({ cluster: null, path: uniquePath(at), kind: r.fix.pageType, isNew: true, promptRow: r, head, prompts: [r], rowId: id });
  }
}
// chain-6: the business's own pages stay at their own address, each fact gets one home, and with --own-facts a new page with too few of its own leaves here, before links, menu and briefs
const settled = siteFile.settle({ business, pages, live: ownPages, chosen, places, records, audience: basis.audiences[0]?.value || formAudience || null, day: OPTS.today, floor: args.includes("--own-facts"), no: (id) => planRows.saidNo(answered, id),
  judged, homes, typed: people?.national || [], missing: people?.missingWords || [],
  rowIdOf: (p) => planRows.assignIds(answered.store, [{ need: "own page " + p, town: null, address: p, live: true, phrases: [] }], answered.claimed)[0].id });
pages = settled.pages; chosen.leftOut.push(...settled.leftOut.map(({ row, ...x }) => { if (row) rowId.set(x.id, row); return x; }));
cityPages.splice(0, cityPages.length, ...pages.filter((x) => x.kind === "city-landing"));
if (hub && !cityPages.length) { pages = pages.filter((x) => x !== hub); hub = null; }
const byPath = new Map(pages.map((x) => [x.path, x]));
if (route) for (const { row, path: p } of route.improve) (byPath.get(p).prompts ||= []).push(row);

// hubs and spokes: a cluster whose words are a strict subset of another's is that page's spoke; city pages go under the areas hub
const qset = (x) => new Set(tokens(x.cluster.primaryQuery));
for (const pg of pages) {
  if (pg === home || pg === hub) continue;
  if (pg.promptRow || pg.own) { pg.parent = pg.parentPath || "/"; continue; } // a prompt page and a page of the business's own have no cluster to compare words with: home, or the page above it
  let parent = null, best = 0;
  for (const o of pages) {
    if (o === pg || !o.cluster || o === home) continue;
    const a = qset(pg), b = qset(o);
    if (b.size >= 2 && b.size < a.size && [...b].every((t) => a.has(t)) && b.size > best) { parent = o; best = b.size; }
  }
  pg.parent = parent ? parent.path : pg.kind === "city-landing" && hub ? hub.path : "/";
}
if (hub) hub.parent = "/";
home.parent = null;
for (const pg of pages) pg.role = pg === home ? "home" : pg === hub ? "hub" : pages.some((o) => o.parent === pg.path) ? "hub" : pg.cluster ? "spoke" : "support";
const children = (p) => pages.filter((x) => x.parent === p.path).map((x) => x.path);

// ---- titles, descriptions, outline, schema ----
const bizCta = (kind) => (kind === "guide" ? "Ask us a question" : CTA[business.goals[0]] || "Contact us");
const progGroupOf = (pg) => (pg.kind === "city-landing" && cityPages.length >= 2 && townsOf(cityPages) > 1 ? "g-city" : null);
for (const pg of pages) {
  const c = pg.cluster;
  const City = c?.location ? c.location.split(",")[0].trim() : (business.locations[0]?.serviceArea[0] || business.locations[0]?.name || "your area");
  const pretty = c ? pageTitle(c, knownPlaces(business)) : pg.promptRow ? pg.head : pg.kind === "hub" ? "Areas We Serve" : brand;
  pg.pretty = pretty;
  const headForTitle = pretty;
  const hasBrand = (x) => normName(x).includes(normName(brand));
  let title = hasBrand(headForTitle) ? headForTitle : `${headForTitle} | ${brand}`; // never append the brand to a title that already carries it
  if (!c && pg.kind === "home" && !business.offer.toLowerCase().includes(brand.toLowerCase()) && `${brand} | ${titleCase(business.offer)}`.length <= 60) title = `${brand} | ${titleCase(business.offer)}`;
  if (title.length > 60 && !hasBrand(headForTitle)) title = headForTitle;
  if (title.length > 60) title = trunc(title, 60);
  pg.title = title;
  pg.h1 = pretty;
  const lead = hasBrand(pretty) ? "" : `${pretty}: `;
  const bodies = (withOffer) => ({
    "city-landing": `${lead}${brand} helps ${business.audience}${withOffer ? " with " + business.offer : ""}. ${bizCta(pg.kind)}.`,
    home: `${lead}${brand} helps ${business.audience}${withOffer ? " with " + business.offer : ""}. ${bizCta(pg.kind)}.`,
    guide: `${pretty}${/[?.!]$/.test(pretty) ? "" : "."} The plain answer, what changes it and the next step, from ${brand}.`,
    money: `${pretty}: how it works, what you get and what to do next with ${brand}. ${bizCta(pg.kind)}.`,
    hub: `Every area ${brand} works in, with a local page for each. ${bizCta(pg.kind)}.`,
    situation: `${pretty}${/[?.!]$/.test(pretty) ? "" : "."} The plain answer and the next step, from ${brand}.`,
    comparison: `${pretty}${/[?.!]$/.test(pretty) ? "" : "."} A fair side by side with sourced facts, from ${brand}.`,
  })[pg.kind];
  let body = bodies(true);
  if (body.length > 155) body = bodies(false);
  if (body.length > 155) { const cut = body.slice(0, 156).match(/^(.*[.?!])\s/); body = cut && cut[1].length >= 90 ? cut[1] : trunc(body, 155); }
  pg.metaDescription = body;
  pg.questions = c?.questions || [];
  pg.outline = outlineFor(pg.kind, { brand, City, questions: pg.questions });
  pg.schema = schemaFor(pg.kind, pg.questions.length, business.kind);
  pg.programmatic = progGroupOf(pg);
  const wr = c?.wordRange?.value;
  pg.wordRange = wr ? { min: wr[0], max: wr[1], source: `${c.wordRange.source} (${c.wordRange.fetchedAt.slice(0, 10)})` } : { min: DEFAULT_WORDS[pg.kind][0], max: DEFAULT_WORDS[pg.kind][1], source: "default for this page kind (no SERP depth data in targets.json); " + (pg.kind === "city-landing" ? "CODE-NEEDS-SEO §6 floor about 1,000 words of non-template text" : "adjust when SERP depth is measured") };
  pg.cta = bizCta(pg.kind) + (business.goals.includes("calls") && pg.kind !== "guide" ? " or call {{PHONE}}" : "");
  siteFile.dress(pg, { business, places }); // the words it is printed with: live ones, its search, its own facts
  pg.slug = pg.path === "/" ? "home" : capSlug(slugify(pg.path));
}

worth.judgePages(pages); // the three judgments of each page, and the order they put the pages in

// ---- internal-link plan (CODE-NEEDS-SEO §5) ----
const linkKey = new Set(), links = [];
const stateTok = new Set(["ca", "tx", "fl", "ny", "wa", "or", "az", "nv", "co", "ut"]);
const locTokens = (pg) => new Set(pg.cluster?.location ? tokens(pg.cluster.location) : []);
const contentTokens = (pg) => new Set(tokens(pg.cluster?.primaryQuery || "").filter((t) => !locTokens(pg).has(t) && !stateTok.has(t)));
function anchorFor(from, to) {
  if (!to.cluster) return to.pretty.toLowerCase();
  const prim = to.cluster.primaryQuery;
  const cands = [prim, ...to.cluster.queries.filter((q) => q !== prim)].filter((q) => overlap(prim, q) > 0);
  return cands[hash(from.path) % cands.length].toLowerCase();
}
function addLink(from, to, type) {
  if (from === to) return;
  const k = from.path + ">" + to.path;
  if (linkKey.has(k)) return;
  linkKey.add(k); links.push({ from: from.path, to: to.path, anchor: anchorFor(from, to), type });
}
const byPrio = (a, b) => ((a.worthRank ?? 1e9) - (b.worthRank ?? 1e9)) || (b.cluster?.priority ?? 0) - (a.cluster?.priority ?? 0) || a.path.localeCompare(b.path);
const others = pages.filter((x) => x !== home).sort(byPrio);
const homeTargets = others.length <= OPTS.homeMax ? others : [...others.filter((x) => x.role === "hub"), ...others.filter((x) => x.role !== "hub")].slice(0, OPTS.homeMax);
for (const t of homeTargets) addLink(home, t, "home");
for (const pg of pages) if (pg.parent) { addLink(byPath.get(pg.parent), pg, "down"); addLink(pg, byPath.get(pg.parent), "up"); }
for (const pg of pages) { // siblings of one kind under one parent: next and previous by priority
  if (!pg.cluster) continue;
  const sib = pages.filter((x) => x !== pg && x.cluster && x.parent === pg.parent && x.kind === pg.kind).sort(byPrio);
  for (const s of sib.slice(0, 2)) addLink(pg, s, "sibling");
}
for (const pg of pages.filter((x) => x.kind === "guide")) { // a guide links to the one money page it supports
  const mine = contentTokens(pg);
  const best = pages.filter((x) => x.cluster && x !== pg && x.kind !== "guide" && x !== home).map((x) => ({ x, n: [...contentTokens(x)].filter((t) => mine.has(t)).length })).filter((e) => e.n >= 1).sort((a, b) => b.n - a.n || byPrio(a.x, b.x))[0];
  addLink(pg, best ? best.x : home, "supports");
}
for (const pg of pages.filter((x) => x.cluster && x !== home)) { // cross-links on shared words (city <-> situation, guide <-> guide), at most 2
  const mine = contentTokens(pg);
  const cand = pages.filter((x) => x.cluster && x !== pg && x !== home && !linkKey.has(pg.path + ">" + x.path)).map((x) => ({ x, n: [...contentTokens(x)].filter((t) => mine.has(t)).length })).filter((e) => e.n >= 1).sort((a, b) => b.n - a.n || byPrio(a.x, b.x)).slice(0, 2);
  for (const e of cand) addLink(pg, e.x, "cross");
}
for (const pg of pages) for (const to of pg.factLinks || []) if (byPath.has(to)) addLink(pg, byPath.get(to), "fact"); // a fact stands on one page: the others that said it link there
const outOf = (p) => links.filter((l) => l.from === p.path), inTo = (p) => links.filter((l) => l.to === p.path);

// ---- briefs ----
const proofFor = (pg) => {
  const out = ["First-party reviews: count, average rating and 2-3 real, attributable quotes, each with source and date (no invented testimonials)"];
  if (pg.kind === "city-landing") out.push(`Local market facts for ${pg.cluster.location.split(",")[0]}: each with source and date (median price, days on market, neighbourhoods); no fact without a source`);
  if (pg.kind === "guide") out.push("Every figure or rule quoted names its authority and date (state law, trade-body survey, official statistics)");
  if (pg.kind === "home" || pg.kind === "money") out.push("Years in business, deals closed or people helped, only with a verifiable source");
  if (industry) out.push(...industry.items.filter((i) => i.proofHint).map((i) => i.proofHint));
  return out;
};
const sections = (pg) => pg.outline.filter((h) => !/^(frequently asked questions|talk to|next step|get started)/i.test(h));
// a prompt page has no cluster, so no intent from the research: a situation answers an informational ask, a comparison a commercial one (labelled, not measured)
const intentOf = (pg) => (pg.cluster ? pg.cluster.intent : pg.promptRow ? (pg.kind === "comparison" ? "commercial" : "informational") : "navigational");
function briefMd(pg) {
  const c = pg.cluster, L = [];
  L.push(`# Brief: ${pg.h1}`, "", `> Written by plan-site.mjs on ${OPTS.today} from ${pg.promptRow ? "prompt-map.json" : "targets.json"}${c ? ` (cluster ${c.id})` : pg.promptRow ? ` (prompt page, row ${pg.promptRow.id})` : " (support page)"}. The S5 gate tests the built page against this file.`, "");
  L.push(`- Page: ${pg.path}`, `- Cluster: ${c ? c.id : "none"}`, `- Role: ${pg.role}${pg.parent ? ` (parent ${pg.parent})` : ""}`, `- Kind: ${pg.kind}`);
  L.push(`- Primary query: ${c ? c.primaryQuery : pg.promptRow ? "none (prompt page, see Prompts this page answers)" : "none (support page)"}`, `- Intent: ${intentOf(pg)}`, `- Location: ${c?.location || pg.promptRow?.location || "none"}`);
  if (c?.secondaryQueries?.length) L.push(`- Secondary phrases: ${c.secondaryQueries.join("; ")}`);
  L.push(`- Title: ${pg.title}`, `- H1: ${pg.h1}`, `- Meta description: ${pg.metaDescription}`, `- Schema: ${pg.schema.join(", ")}`);
  L.push(`- Word range: ${pg.wordRange.min}-${pg.wordRange.max} (${pg.wordRange.source})`, `- CTA: ${pg.cta}`);
  // 03 section 22.2 / 06 section 9.3: the page types that fit this intent (the S5 gate, GT-012, judges the built page's type against them); every planned page has a CTA.
  L.push(`- Page types that fit: ${compatibleTypes(intentOf(pg), { cta: true }).join(", ")}`);
  L.push(`- Programmatic: ${pg.programmatic ? "group " + pg.programmatic : "no"}`, `- New page: ${pg.isNew ? "yes" : "no, keep the URL"}`, "");
  L.push("## Outline", ...pg.outline.map((h) => `- H2: ${h}`), "");
  const sec = sections(pg);
  // 06 section 9.5: the terms that recur in the headings, list items and bold text of the winning pages; the S5 gate (GT-005) warns when the page covers fewer than 60%.
  if (c?.requiredTerms?.length) L.push("## Required terms", ...c.requiredTerms.map((t) => `- ${t}`), "");
  L.push("## Entities to cover", ...(c?.requiredEntities.length ? c.requiredEntities.map((e, i) => `- ${e} (in: ${sec[i % Math.max(sec.length, 1)] || pg.outline[0]})`) : ["- (none required)"]).filter((x) => x !== "- (none required)"), "");
  L.push("## Questions to answer", ...pg.questions.map((q) => `- ${q}`), "");
  // DECISIONS 35: the buyer's whole sentences this page answers (id | prompt); GT-014 and the publish audit trace a row to this page by its path
  if (pg.prompts?.length) L.push("## Prompts this page answers",...pg.prompts.map((r) => `- ${r.id} | ${squash(r.prompt)}`), "");
  if (pg.promptRow) { const r = pg.promptRow; L.push("## What the buyer asked", `- Scenario: ${squash(r.scenario)}`, `- Comparison: ${squash(r.comparison)}`, `- Constraint: ${squash(r.constraint)}`, `- Location: ${squash(r.location) || "none named"}`, ""); }
  if (pg.kind === "comparison") { const fl = factsOf.get(pg.promptRow.id) || []; L.push("## Facts about the other option", ...(fl.length ? fl.map((x) => `- ${factLine(x)}`) : [`- ${NO_FACTS}`]), ""); }
  L.push("## Proof and statistics to include", ...proofFor(pg).map((x) => `- ${x}`), "");
  if (pg.ask?.length) L.push("## To ask the business (a person asks; never text on the page)", ...pg.ask.map((q) => `- ${q}`), "");
  L.push("## Links out", ...outOf(pg).map((l) => `- ${l.to} | anchor: "${l.anchor}"`), "");
  L.push("## Links in", ...inTo(pg).map((l) => `- ${l.from} | anchor: "${l.anchor}"`), "");
  L.push("## Industry rules that apply", ...(industry ? industry.items.map((i) => `- ${i.id}: ${i.description}`) : ["- (no industry rules selected in business.json)"]), "");
  L.push("## Notes for the builder", "- Title, H1 and the first paragraph carry the primary query; one H1; one canonical URL (self).",
    "- The first paragraph answers the query in plain words (answer first), then the sections in the outline order.",
    `- Server-rendered HTML: content, links and JSON-LD (${pg.schema.join(", ")}) in the first response.`);
  if (pg.prompts?.length) {
    L.push("- Answer each prompt listed above in the first paragraph, in the buyer's own terms (answer first), then the sections in the outline order.");
    for (const r of pg.prompts) L.push(`- Prompt ${r.id}: ${squash(r.fix.note)}`);
  }
  if (pg.kind === "comparison") L.push('- Claims about the other option are only the lines under "Facts about the other option": no other claim, no superlative, no price or rating without a line there (a claim with no public source URL and date is not published).');
  if (pg.programmatic) L.push(`- Programmatic page: it must pass plan/programmatic.json (unique words, sourced local facts, similarity). Real local content, never a swapped city name.`);
  if (business.launchState !== "live") L.push(`- Site is "${business.launchState}": noindex until launch is expected, not a defect.`);
  return L.join("\n") + "\n";
}

// ---- write ----
const planDir = path.join(pewp, "plan");
// plan/pages.json: the rows the person reads (job PLAN-ROWS). Built before the first write, so a plan too large leaves the old one as it is.
const forWhat = (pg) => (pg.cluster ? `People who search for "${pg.cluster.primaryQuery}"` : pg.promptRow ? `People who ask: ${pg.head}` : pg.own ? `The business's own page, kept: ${pg.h1}` : pg.kind === "hub" ? `People who want to know which towns ${brand} works in` : `People who look for ${brand}`);
const sourcesOf = (pg) => {
  const mine = new Set(pg.cluster ? phrasesOf(pg.cluster) : []);
  return [...results.filter((c) => mine.has(planRows.norm(c.query))).map((c) => ({ what: c.engine === "bing" ? "Bing results page" : "Google results page", date: c.fetchedAt || c.capturedAt || serp?.fetchedAt })),
    ...(shownExport?.rows.some((r) => !machine.has(r.query) && mine.has(planRows.norm(r.query))) ? [{ what: "Search Console", date: shownExport.end || shownExport.fetchedAt }] : [])];
};
const pagesDoc = planRows.buildPages(answered, {
  pages: pages.map((pg) => ({ id: pg.rowId, address: pg.path, title: pg.title, forWhat: forWhat(pg), phrase: pg.cluster?.primaryQuery, town: pg.cluster?.location, others: pg.cluster?.secondaryQueries || [], sources: sourcesOf(pg), judged: pg.judged })),
  leftOut: chosen.leftOut, merged: chosen.merged, rowId, townOf: (id) => clusters.find((c) => c.id === id)?.location || null, today: OPTS.today,
  madeAt: args.includes("--today") ? OPTS.today + "T00:00:00Z" : null, // a run given its day writes the same bytes again
});
let pagesText; try { pagesText = planRows.pagesText(pagesDoc); } catch (e) { blockPlan(e.message, "tell the builder of the plan step: fewer pages or a larger limit on the screen"); }

fs.rmSync(path.join(planDir, "briefs"), { recursive: true, force: true });
fs.mkdirSync(path.join(planDir, "briefs"), { recursive: true });
const writeJson = (f, o) => fs.writeFileSync(path.join(planDir, f), JSON.stringify(o, null, 1) + "\n");
const pathOfGroup = new Map(pages.filter((x) => x.cluster).map((x) => [x.cluster.id, x.path]));
const leftOut = [...chosen.leftOut.map(({ intent, ...x }) => x), ...aiClusters.map((c) => ({ id: c.id, phrase: c.primaryQuery, kind: "ai-question", reason: "an AI assistant's question: a page answers it, it is not a page of its own" }))];
const merged = chosen.merged.map((m) => ({ ...m, intoPath: m.intoPath ?? pathOfGroup.get(m.into) }));
// every signed search has its place: a page, the page it went into, or the reason it has none (HEAD, 2026-12-23 8:35 AM: none is dropped silently)
const searches = targets.clusters.map((c) => { const at = pathOfGroup.get(c.id), m = merged.find((x) => x.id === c.id), l = leftOut.find((x) => x.id === c.id); return { search: c.primaryQuery, page: at || m?.intoPath || null, why: at ? "its page" : m?.intoPath ? m.reason : l?.reason || m?.reason || "NO REASON HELD" }; });
for (const pg of pages) pg.brief = `plan/briefs/${pg.slug}.md`;
for (const pg of pages) fs.writeFileSync(path.join(pewp, pg.brief), briefMd(pg) + planRows.noteText(answered, pg.rowId));

writeJson("sitemap.json", {
  version: 1, business: business.domain, generatedAt: OPTS.today, source: "targets.json", basis,
  summary: { pages: pages.length, clusterPages: pages.filter((x) => x.cluster).length, supportPages: pages.filter((x) => !x.cluster).length, links: links.length, aiQuestionsLeftOut: aiLeftOut, programmaticPages: pages.filter((x) => x.programmatic).length },
  pages: pages.map((pg) => ({ path: pg.path, slug: pg.slug, cluster: pg.cluster ? pg.cluster.id : null, role: pg.role, kind: pg.kind, parent: pg.parent, children: children(pg), primaryQuery: pg.cluster ? pg.cluster.primaryQuery : null, intent: pg.cluster ? pg.cluster.intent : null, location: pg.cluster?.location || null, title: pg.title, h1: pg.h1, metaDescription: pg.metaDescription, ...(pg.ownHeadline ? { ownHeadline: true } : {}), schema: pg.schema, programmatic: pg.programmatic, isNew: pg.isNew, wordRange: pg.wordRange, brief: pg.brief, ...(pg.cluster?.secondaryQueries?.length ? { secondaryPhrases: pg.cluster.secondaryQueries } : {}), ...(pg.audienceUnsure ? { audienceUnsure: true } : {}), ...(pg.judged ? { judged: pg.judged } : {}), ...(pg.draft ? { draft: pg.draft } : {}), ...(pg.demand ? { demand: pg.demand } : {}), ...(pg.oldResultsPage ? { oldResultsPage: pg.oldResultsPage } : {}), ...(pg.prompts?.length ? { prompts: pg.prompts.map((r) => r.id) } : {}) })),
  links, leftOut, merged, unmeasured: chosen.unmeasured, unmatchedAudiences: chosen.unmatched,
});

// programmatic.json: where the data comes from and the numbers that stop thin pages (CODE-NEEDS-SEO §6, must-have M-05)
const progPages = pages.filter((x) => x.programmatic);
writeJson("programmatic.json", {
  version: 1, generatedAt: OPTS.today,
  gate: { minWords: OPTS.progMinWords, minUniqueWords: OPTS.progMinUnique, minLocalFacts: OPTS.progMinFacts, maxSimilarity: OPTS.progMaxSim, shingleSize: 5,
    basis: "CODE-NEEDS-SEO §6: about 1,000 words of non-template text, publish blocked when a page is more than ~40% identical to another page of the template; MH M-05" },
  definitions: { uniqueWords: "words of the page not inside any 5-word run that also appears on another page of the same group", similarity: "share of the page's 5-word runs that also appear on another page of the group", localFact: "a record value from programmatic-data.json that appears in the page text and carries a source and a date" },
  source: { status: OPTS.dataSource ? "chosen" : "TO DECIDE", description: OPTS.dataSource || "Choose where each page's local facts come from (public records, census tables, the owner's own notes). Every fact needs a source and a date. No MLS feed unless the business's rules allow it.", recordsFile: "plan/programmatic-data.json" },
  groups: progPages.length ? [{ id: "g-city", template: "city-landing", pages: progPages.map((x) => x.path), uniqueBy: ["sourced and dated local market facts", "neighbourhoods and landmarks served", "local questions from the question bank", "a last-reviewed date"], rule: "real local content on every page; a page below the gate stays a draft and is not published" }] : [],
});
const dataFile = path.join(planDir, "programmatic-data.json");
if (progPages.length && !fs.existsSync(dataFile)) writeJson("programmatic-data.json", { note: "Fill from the chosen data source. A fact counts only with value, source and date.", records: Object.fromEntries(progPages.map((x) => [x.path, { facts: [] }])) });

// comparison pages: the facts about the other option are hand-filled from public pages (value, URL, date), created empty once and never overwritten
const comparisonRows = route ? route.create.filter((r) => r.fix.pageType === "comparison") : [];
if (comparisonRows.length && !fs.existsSync(path.join(pewp, FACTS_FILE))) writeJson("comparison-facts.json", { note: "Facts about the OTHER option of each comparison page. A fact counts only with the fact text, a public source URL and a date (YYYY-MM-DD); no fact, no claim. Never overwritten by plan-site.mjs.", facts: Object.fromEntries(comparisonRows.map((r) => [r.id, []])) });

// off-site plan: link gap (authority.json), local, AI visibility
let authority = null; const af = opt("--authority", fs.existsSync(path.join(pewp, "authority.json")) ? path.join(pewp, "authority.json") : null);
if (af && fs.existsSync(af)) { try { authority = j(af); } catch {} }
let cited = null; const cf = opt("--citations");
if (cf && fs.existsSync(cf)) { try { const d = j(cf); const rows = d.citations || d; const m = new Map(); for (const r of rows) for (const s of r.citedSources || []) m.set(s, (m.get(s) || 0) + 1); cited = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([domain, questions]) => ({ domain, questions })); } catch {} }
const GBP = { "real-estate-agent": { primary: "Real estate agent", secondary: ["Real estate consultant", "Real estate agency"] }, "cash-home-buyer": { primary: "Home buying service", secondary: ["Real estate consultant"] }, "insurance-agency": { primary: "Insurance agency", secondary: ["Life insurance agency", "Insurance broker"] } };
const gb = GBP[business.kind];
const infoPages = pages.filter((x) => x.kind === "guide");
const offsite = {
  version: 1, generatedAt: OPTS.today,
  links: authority
    ? { status: "from authority.json", source: authority.source, fetchedAt: authority.fetchedAt, note: "domain-level Common Crawl graph: compare, do not read as absolutes", gap: (authority.linkGap || []).slice(0, 25).map((g) => ({ domain: g.domain, linksToCompetitors: g.linksToCompetitors, harmonicPos: g.harmonicPos ?? null, action: "find the contact and the reason it lists competitors (directory, roundup list, press); ask to be listed or featured; no paid links" })) }
    : { status: "BLOCKED: no authority.json", unblock: business.domain === "not decided yet" ? `the business has no site yet; compare the competitors: node authority.mjs <pewp>/authority.json ${business.competitors.map((d) => "--competitor " + d).join(" ")}` : `node authority.mjs <pewp>/authority.json --target ${business.domain} ${business.competitors.map((d) => "--competitor " + d).join(" ")}`, gap: [] },
  linkableAssets: infoPages.map((x) => ({ idea: `A citable, dated data or guide page answering "${x.cluster.primaryQuery}" with original figures`, page: x.path, cluster: x.cluster.id })),
  rules: ["No paid link schemes or link networks between the owner's own sites", "Directories, roundup lists and local press first (these are what AI engines and searchers read)", "Accounts and listings are created by the owner or client, not by the tool"],
  local: {
    businessProfile: { status: business.existing.businessProfile ? "exists: audit it" : "none known", categories: gb ? { ...gb, note: "plan default, UNVERIFIED: confirm in the Business Profile category picker" } : null, tasks: ["Primary and secondary categories, services, hours, photos, posts", "Review count, rating and recency against the 3 top local-pack competitors", "Owner replies to every review"], needs: "owner API access (OAuth) or a dated manual capture; not available to scripts otherwise" },
    nap: { rule: "One source of truth for name, address and phone feeding the site footer, schema, llms.txt and every directory; the gate fails if two places differ", name: business.name, locations: business.locations.map((l) => ({ name: l.name, address: l.address })) },
    citations: ["Bing Places", "Apple Business Connect", "Better Business Bureau", "Local chamber of commerce for each service area", "Industry directories for " + business.kind], citationNote: "each: status, URL, name/address/phone matches yes/no; owner creates the accounts",
    reviews: { policy: ["Ask one to one, after the service, every client (not only happy ones)", "No reward tied to a good review; no automated review-request texts or emails unless the business's rules allow them"] },
    serviceAreaPages: { rule: "one real page per confirmed service-area city with local content; never swapped-city doorway pages (see programmatic.json)", cities: cityPages.map((x) => x.cluster.location) },
  },
  aiVisibility: {
    entityConsistency: "the same name, address, phone, description and service area on the site, profile, directories and in schema",
    sameAs: [...(business.existing.socials || []), ...(business.existing.businessProfile ? [business.existing.businessProfile] : [])],
    wikidataWikipedia: "check notability first; a local business rarely qualifies; never create a self-promotional entry",
    citableStats: infoPages.map((x) => x.path),
    llmsTxt: `generated per domain from the content model: name, what the business does, service area, key pages (${business.domain})`,
    robots: "allow Googlebot, Bingbot and AI-search crawlers (OAI-SearchBot, PerplexityBot, Claude-SearchBot); check no CDN setting blocks them",
    sourcesEnginesCite: cited ? { status: "from citations file", domains: cited } : { status: "NOT MEASURED: needs AI citation rows (measure stage)", unblock: "re-run with --citations <citations.json>" },
  },
};
// earn-mention rows (DECISIONS 35): nothing on our site answers them, so the plan lists the mention to earn, by prompt id; the coverage reason names the item
if (pm) offsite.promptMentions = route.mention.map((r) => ({ id: mentionId(r), promptId: r.id, prompt: squash(r.prompt), target: r.fix.target, note: squash(r.fix.note), rule: "earned, never bought: the owner or client asks, the tool creates no account and no listing" }));
writeJson("offsite.json", offsite);
// prompt-coverage.json: which planned page answers which row (a row with no page carries its reason); approve.mjs copies it with the rest of plan/
const coveragePath = path.join(planDir, "prompt-coverage.json");
if (pm) {
  const pathOf = new Map([...route.improve.map(({ row, path: p }) => [row.id, p]), ...pages.filter((x) => x.promptRow).map((x) => [x.promptRow.id, x.path])]);
  writeJson("prompt-coverage.json", coverageDoc({ today: OPTS.today, mapRel: pm.rel, sha: pm.sha, rows: pm.rows, pathOf, left: new Map(route.left.map((x) => [x.row.id, x.reason])) }));
} else fs.rmSync(coveragePath, { force: true }); // no map: a coverage file left from an earlier map would be read as a plan for rows that are gone

const promptLine = pm ? `${pm.rows.length} prompt(s): ${route.improve.length} improve a page, ${pages.filter((x) => x.promptRow).length} new page(s), ${route.mention.length} off-site mention(s)${route.left.length ? `, ${route.left.length} left out after your answers` : ""}` : "";

// priorities: impact x effort, quick wins first
const prios = targets.clusters.map((c) => c.priority).sort((a, b) => a - b);
const tercile = (v) => (v >= prios[Math.floor(prios.length * 2 / 3)] ? 3 : v >= prios[Math.floor(prios.length / 3)] ? 2 : 1);
const items = pages.map((pg) => {
  const impact = pg.cluster ? tercile(pg.cluster.priority) : 1;
  const effort = pg.programmatic ? (pg === progPages[0] ? 3 : 1) : pg.isNew ? 2 : 1;
  return { id: pg.cluster ? pg.cluster.id : "support-" + pg.slug, kind: "page", what: `${pg.isNew ? "Build" : "Improve"} ${pg.path}`, page: pg.path, impact, effort, clusterPriority: pg.cluster?.priority ?? 0, ...(pg.worthRank ? { worthRank: pg.worthRank } : {}) };
});
const off = [
  { id: "offsite-links", kind: "offsite", what: "Link gap outreach: lists, directories, local press", impact: 3, effort: 3, clusterPriority: 0 },
  { id: "local-profile", kind: "local", what: "Business Profile categories, reviews, NAP everywhere", impact: 3, effort: 2, clusterPriority: 0 },
  { id: "ai-visibility", kind: "ai", what: "Entity consistency, sameAs, llms.txt, robots for AI crawlers", impact: 2, effort: 1, clusterPriority: 0 },
];
const order = [...items, ...off].map((x) => ({ ...x, score: Math.round((x.impact / x.effort) * 100) / 100, quickWin: x.effort === 1 && x.impact >= 2 }))
  .sort((a, b) => ((a.worthRank ?? 1e9) - (b.worthRank ?? 1e9)) || Number(b.quickWin) - Number(a.quickWin) || b.score - a.score || b.clusterPriority - a.clusterPriority || a.id.localeCompare(b.id)).map((x, i) => ({ rank: i + 1, ...x }));
writeJson("priorities.json", { version: 1, generatedAt: OPTS.today, rule: (worth.present ? "pages in the order of the worth check (nearness, place to win, demand); then " : "") + "quick wins (effort 1, impact >= 2) first, then impact / effort, then the cluster priority from targets.json", items: order });

// header menu, and the gaps between the plan and the business's services and kept phrases (job PAGE-PLAN-B)
const menuPage = (x) => ({ label: x.title, path: x.path });
writeJson("menu.json", { version: 1, generatedAt: OPTS.today, items: pages.filter((x) => x.parent === "/" && x.purpose !== "legal").sort(byPrio).map((x) => ({ ...menuPage(x), children: pages.filter((c) => c.parent === x.path).sort(byPrio).map(menuPage) })) });
const clusterPages = pages.filter((x) => x.cluster);
const heldBy = (words, texts) => texts.some((t) => overlap(words, t) >= THRESHOLD);
const svcList = Array.isArray(business.services) ? business.services.map((s) => String(s).trim()).filter(Boolean) : null;
const svcHeld = (s) => clusterPages.some((x) => heldBy(s, [x.cluster.primaryQuery, x.title || ""])) || settled.kept.some((x) => heldBy(s, [x.title, x.h1]));
const svcMissing = (svcList || []).filter((s) => !svcHeld(s));
let phrasesDoc = null;
try { phrasesDoc = j(path.join(pewp, "research", "phrases-checked.json")); } catch { phrasesDoc = null; }
const kept = phrasesDoc && Array.isArray(phrasesDoc.kept) ? phrasesDoc.kept.map((k) => String(k.phrase ?? k).trim()).filter(Boolean) : null;
const phraseMissing = (kept || []).filter((p) => !clusterPages.some((x) => heldBy(p, [x.cluster.primaryQuery, ...(x.cluster.queries || []), ...(x.cluster.secondaryQueries || [])])));
writeJson("gaps.json", { version: 1, generatedAt: OPTS.today,
  services: { state: svcList ? "from-services-list" : "from-clusters-only", missing: svcMissing },
  phrases: { state: kept ? "checked" : "not-checked", kept: kept ? kept.length : 0, missing: phraseMissing } });
const found = readFindings(pewp, path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "client-copy", "fixes.json"));   // line G6b83ee1 / G51e5e9e: the plan reads the judge's analysis and the run's places
const findLines = found.causes.length || found.places.length || found.line
  ? [...found.causes.map((c) => `- fix ${c.id}: ${c.text || "(no words for this fix in client-copy/fixes.json)"}`), ...(found.places.length ? [`Places: ${found.places.join("; ")}`] : []), ...(found.line ? [`Position: ${found.line}`] : [])]
  : ["Findings: none read (no analysis.json plan rows, no places in position.json)"];
let aiDoc = null;
try { aiDoc = j(path.join(pewp, "research", "ai-oneshot.json")); } catch { aiDoc = null; }
const aiAdds = planAdds(aiDoc);   // the assistants' own "missing" lines: each one is a page or a fact to add
const gapLines = [
  ...aiAdds,
  ...pages.flatMap((pg) => (pg.mustSay || []).filter((m) => m.times).map((m) => `the word "${m.word}": typed ${m.times} times in ${m.days} days (${m.engine}, ${m.area}), ${m.today}: it stands in the title, the heading and the text of ${pg.path}`)),
  ...settled.given.filter((g) => !g.on.length).map((g) => `a fact that was given has no place: "${g.text}": ${g.page} is not in the plan, or it is full`), ...settled.given.flatMap((g) => g.lost.map((t) => `a line that a given fact of ${g.page} replaces stands on no page that was read: "${t}"`)),
  `every signed search has its place: ${searches.filter((s) => s.page).length} of ${searches.length} on a page, ${searches.filter((s) => !s.page).length} on none, each with its reason`,
  ...(svcList ? svcMissing.map((s) => `service with no page: ${s}`) : ["services: checked against the page queries only (business.json has no services list)"]),
  ...(kept ? [`${pages.length} pages for ${kept.length} kept phrases`, ...phraseMissing.map((p) => `kept phrase with no page: ${p}`)] : ["phrases: not checked (no phrases-check output)"]),
];

// the pages counted by what they are, in the words of the person who signs
const countLine = () => {
  const searched = pages.filter((x) => x.cluster).length, asked = pages.filter((x) => x.promptRow).length, kept = settled.kept.length, needed = pages.filter((x) => !x.cluster && !x.promptRow && !x.own);
  const kinds = [searched && `${searched} for searches people make`, kept && `${kept} of the business's own, kept at their address`, asked && `${asked} that ${asked === 1 ? "answers a question" : "answer questions"} people ask AI assistants`,
    needed.length && `${needed.length} every site needs (${needed.map((x) => (x.kind === "hub" ? "areas list" : "home page")).join(", ")})`].filter(Boolean);
  return `${pages.length} pages: ${kinds.join(", ")}. ${links.length} links between the pages${progPages.length ? `, ${progPages.length} pages made from one pattern` : ""}.`;
};
const listed = (head, lines) => (lines.length ? [head, ...lines, ""] : []);
fs.writeFileSync(path.join(planDir, "summary.md"), [`# Plan summary (${business.name}, ${OPTS.today})`, "",
  countLine(), "",
  "Page titles:", ...pages.map((x) => `- ${x.path}: ${x.title}`), "",
  "This is the page plan (the file plan/sitemap.json): which pages the site should have and which search each one targets. It is not the sitemap file search engines read (sitemap.xml); that file is made later from the pages that are built.", "",
  "| Rank | Item | Impact | Effort | Quick win |", "|---|---|---|---|---|", ...order.map((x) => `| ${x.rank} | ${x.what} | ${x.impact} | ${x.effort} | ${x.quickWin ? "yes" : ""} |`), "",
  ...(found.causes.length ? ["Fixes from the analysis (task rows):"] : []), ...findLines, ...(found.unread.length ? [`Not read (cannot be parsed): ${found.unread.join(", ")}`] : []), "",
  ...(shownExport ? [`Search Console rows: ${exportDays(shownExport)}.`, ""] : ["Search Console rows: none held.", ""]),
  ...gapLines, ...(aiLeftOut ? [`left out ${aiLeftOut} AI question${aiLeftOut === 1 ? "" : "s"} (not pages)`] : []), "",
  ...planRows.summaryLines(answered),
  ...listed("AI questions left out with their page:", (route?.left || []).map(({ row, reason }) => `- ${squash(row.prompt)}: ${reason}`)),
  ...listed("To ask the business (a person asks; an answer becomes a fact of the page, the question is never text on it):", pages.flatMap((x) => (x.ask || []).map((q) => `- for ${x.path}: ${q}`))),
  ...listed("Kept, the business's own pages at their own address:", settled.kept.map((x) => `- kept ${x.path}: ${x.facts.length} fact(s) of its own`)),
  ...listed("Left out (no page), with the reason:", leftOut.map((x) => `- ${x.phrase} (${x.id}): ${x.reason}`)),
  ...listed("Merged into another page:", merged.map((x) => `- ${x.phrase} -> ${x.intoPath}: ${x.reason}`)),
  ...listed("Not measured (kept as unmeasured, not dropped):", chosen.unmeasured.map((x) => `- ${x.phrase}: ${x.why}`)),
  ...listed("Audience unsure (the second audience is not settled; these pages are not for the first one):", pages.filter((x) => x.audienceUnsure).map((x) => `- ${x.path}: audience unsure`)),
  ...listed("Audience:", unmatched),
  ((t) => `What earns the most: ${!t ? "not asked yet" : `${t.unknown ? "the client does not know yet" : t.said ? `"${t.said}" (as typed, not checked against the record)` : ["service", "area", "priceRange"].map((k) => `${k === "priceRange" ? "price range" : k} ${t[k] ? t[k] + (t.notInRecord?.includes(k) ? " (not in the record)" : "") : "not said"}`).join("; ")} (${t.by === "owner" ? "said by the client" : t.by === "unstated" ? "who said it is not recorded" : `entered for the client by ${t.by}`}, ${String(t.at).slice(0, 10)})`}`.replace(/\s+/g, " "))(business.topEarner), "",
  ...listed("Lists marked by staff:", lists.marked.map((l) => `- ${l}`)),
  ...(basis.second && !basis.questions.some((q) => q.field === "second audience") ? [`Unsure who comes second: ${(basis.second.candidates || []).map((c) => c.value).join(" or ")}`, ""] : []),
  ...(basis.questions.length ? [...basis.questions.map((q) => `Question: the form said ${q.form}; the data says ${q.data}`), ""] : []),
  `Programmatic data source: ${OPTS.dataSource || "TO DECIDE (plan/programmatic.json)"}.`, `Off-site link gap: ${offsite.links.status}.`,
  ...(pm ? [`Prompt map (${pm.rel}): ${promptLine}; the file plan/prompt-coverage.json says which page answers which prompt.`] : []), ""].join("\n"));
planRows.writeStore(pewp, answered.store); // the ids and what the answers changed; before pages.json, so a run cut here never loses a used No
fs.writeFileSync(path.join(planDir, planRows.PAGES_FILE), pagesText);
// logo, colours, fonts and services of the business's own site, read from the saved pages by SITES' reader when it is there (siteLook); without it these stay empty, never a guess
const lookFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "lib-page-facts.mjs"); let look = null, noLook = null;
if (ownPages.length && fs.existsSync(lookFile)) try { look = await (await import(pathToFileURL(lookFile).href)).siteLook(ownPages[0].snapshot); } catch (e) { noLook = "the look of the business's own site was not read: " + String(e.message).split("\n")[0]; }
writeJson(siteFile.SITE_FILE, siteFile.siteDoc({ look, business, pages, links, places, live: ownPages, audience: basis.audiences[0]?.value || formAudience || null, planId: pagesDoc.planId, madeAt: pagesDoc.madeAt, rowOf: (pg) => pagesDoc.rows.find((r) => r.id === pg.rowId) || null, searches }));
writePlanDigest(planDir); // last write into plan/: the one file the person signs (plan/digest.json)

// self-check: the plan itself must satisfy the rules the gate applies to pages
const warn = noLook ? [noLook] : [];
for (const pg of pages) if (pg.cluster) { if (overlap(pg.cluster.primaryQuery, pg.title) < 0.8 && pg.title.length > 0) warn.push(`${pg.path}: title does not carry the primary query`); if (overlap(pg.cluster.primaryQuery, pg.metaDescription) < 0.8) warn.push(`${pg.path}: meta description does not carry the primary query`); }
// PHRASE-WORTH: the plan's first lines and its judgments, then the digest again: it is the last write into plan/
worth.finishSummary(path.join(planDir, "summary.md"), { pages, leftOut });
writePlanDigest(planDir);
try { if (fs.existsSync(path.join(pewp, "state.json"))) state.markStage(state.locate(path.dirname(pewp)), "plan", { sitemap: "plan/sitemap.json", programmatic: "plan/programmatic.json", offsite: "plan/offsite.json", priorities: "plan/priorities.json" }); } catch {}
console.log(`PASS plan ${pages.length} pages (${pages.filter((x) => x.cluster).length} clusters, ${hub ? "1 hub" : "no hub"}), ${links.length} links, ${progPages.length} programmatic, wrote ${planDir}${pm ? `, prompt map ${promptLine}` : ""}; ${leftOut.length} group(s) left out, ${merged.length} merged (each with its reason in the summary)`);
for (const w of [...unmatched, ...warn]) console.log(`  WARN ${w}`);
for (const id of answered.stale) console.log(`  asked again: ${id} changed since it was answered yes`);
const factless = settled.leftOut.filter((x) => x.kind === "no-facts").length;
if (!thin && factless && pages.length < 2) console.log(`PARTIAL: the plan holds the home page only; ${factless} new page(s) left out for want of facts of their own (${siteFile.NEW_PAGE_FACTS} each): let the business say more about what it does, then run the plan again`);
if (thin) { for (const l of thin.slice(1)) console.log(l); console.log(`PARTIAL: the plan holds the business's own ${settled.kept.length + 1} pages; ${thin[0].replace(/^BLOCKED plan: /, "")} for new ones; gather the searches listed above, then run the plan again`); }
