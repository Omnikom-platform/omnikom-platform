// phrase-worth.mjs: judge every search phrase of a run folder (job PHRASE-WORTH; the judgments themselves are lib-phrase-worth.mjs).
//   node phrase-worth.mjs <run folder: .pewp> [--no-model]
// Writes research/phrase-worth.json: per phrase the need, the town, "sells" (does the client sell it) and "near" (how near the searcher is to hiring),
// each with its reason and source. The needs the industry table does not know go to one Claude step (playbooks/needs.md, model and effort from
// schemas/models.json "phrase-worth"). Its answers are kept in research/phrase-needs.json, so a need is asked once per client; they are asked again
// only when what the record says the client sells has changed. --no-model asks nothing and says how many needs wait.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ask as askModel, modelRow } from "./lib-model.mjs";
import { readModels } from "./lib-pipeline.mjs";
import { isMain } from "./lib-main.mjs";
import { contextOf, judgePhrases, unknownNeeds, askNeeds, SELLS } from "./lib-phrase-worth.mjs";
import { draftSheet } from "./lib-phrase-sheet.mjs";
import { newestExport, byDayOf, automatedIn, streetAddress } from "./lib-loop-needs.mjs";
import { automatedPhrases } from "./lib-machine-showings.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const BATCH = 60; // needs in one Claude call; the answers are kept after each call
const BUDGET_MS = 20 * 60000; // all calls together: under the step's timeoutMinutes in pipeline.json, so the judgments are always written and the run goes on
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const jwrite = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(o, null, 1) + "\n"); fs.renameSync(f + ".tmp", f); };

// every search phrase the run folder holds: the page plan's groups, the clusters, the seeds, the suggestions, Bing and Search Console
const HELD = [
  ["targets.json", (d) => (d.clusters || []).flatMap((c) => [c.primaryQuery, ...(c.queries || [])])],
  ["research/clusters.json", (d) => (d.clusters || []).flatMap((c) => c.queries || [])],
  ["research/unmeasured.json", (d) => (d.searches || []).flatMap((c) => [c.primaryQuery, ...(c.queries || [])])],
  ["research/seeds.json", (d) => (d.queries || []).map((q) => q.query)],
  ["research/phrases-proposed.json", (d) => (d.phrases || []).map((p) => p.phrase)],   // the searches proposed from the client's own page: without a judgment none of them reaches the seed list
  ["research/autocomplete.json", (d) => (d.rows || []).map((r) => r.suggestion)],
  ["research/bing.json", (d) => [...(d.keywords || []), ...(d.national || [])].map((k) => k.query)],
  ["research/gsc.json", (d) => (d.rows || []).map((r) => r.query)],
];
const phraseKey = (q) => String((typeof q === "string" ? q : q?.query ?? q?.q) ?? "").toLowerCase().replace(/\s+/g, " ").trim();
export function phrasesOf(pewp) {
  const all = HELD.flatMap(([file, take]) => take(jread(path.join(pewp, file)) || {}));
  return [...new Set(all.map(phraseKey).filter(Boolean))];
}

// the newest Search Console read: the newest export (lib-loop-needs), or a later read by day and device (measure/<date>.../query-date-device.json). -> Map phrase -> showings
function newestShowings(pewp, business) {
  const root = path.join(pewp, "measure"), x = newestExport(pewp);
  let rows = x?.rows || [], end = x?.end || "", byDay = x ? byDayOf(pewp, x) : null;
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const g = jread(path.join(root, d, "query-date-device.json"));
    if (!g?.rows?.length || g.dimensions?.join() !== "query,date,device" || !(String(g.range?.endDate) > end)) continue;
    end = g.range.endDate;
    byDay = g.rows.map((r) => ({ query: r.keys[0], day: r.keys[1], device: r.keys[2], impressions: r.impressions, clicks: r.clicks }));
    const sum = new Map();
    for (const r of byDay) { const q = sum.get(r.query) || { query: r.query, impressions: 0, clicks: 0 }; q.impressions += r.impressions || 0; q.clicks += r.clicks || 0; sum.set(r.query, q); }
    rows = [...sum.values()];
  }
  const machine = automatedPhrases(automatedIn(rows, business, byDay)), out = new Map();
  for (const r of rows) out.set(phraseKey(r.query), machine.has(r.query) ? 0 : (out.get(phraseKey(r.query)) || 0) + (r.impressions || 0)); // showings that look automated count for nothing
  return out;
}

// what is already held about a phrase: a results page that was read, a suggestion, a Bing estimate. -> (phrase) -> [the kinds held]
function heldEvidence(pewp) {
  const dir = path.join(pewp, "captures", "serp");
  const pages = (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.json$/i.test(f)).map((f) => jread(path.join(dir, f))) : [])
    .filter((j) => j && (j.result !== undefined ? j.result === "PASS" : !j.robotCheck && !j.blocked && j.organic?.length));
  const imported = (jread(path.join(pewp, "research", "serp.json"))?.captures || []).filter((c) => c.status !== "BLOCKED");
  const kinds = [
    ["results page", [...pages, ...imported].map((c) => c.query)],
    ["suggestion", (jread(path.join(pewp, "research", "autocomplete.json"))?.rows || []).map((r) => r.suggestion)],
    ["Bing estimate", (jread(path.join(pewp, "research", "bing.json"))?.keywords || []).filter((k) => Number(k.volume?.value ?? k.volume) > 0).map((k) => k.query)],
  ].map(([name, list]) => [name, new Set(list.map(phraseKey))]);
  return (phrase) => kinds.filter(([, set]) => set.has(phrase)).map(([name]) => name);
}

// what an answer was given for: another offer, service list, notOffer, audience or partner means the kept answers no longer hold
const recordOf = ({ business: b, partners }) => createHash("sha256").update(JSON.stringify([b.offer ?? null, b.services ?? [], b.notOffer ?? null, b.audiences ?? b.audience ?? null, partners.map((p) => p.sells || [])])).digest("hex").slice(0, 16);

// -> { line, waiting: [needs], problems: [] }. ask: lib-model's ask (a test hands in a recorded answer).
export async function judgeRun(pewp, { skillDir = path.join(here, ".."), noModel = false, ask = askModel, env = process.env, timeoutMs = 600000, now = () => Date.now() } = {}) {
  const ctx = contextOf(pewp, { skillDir }), at = new Date(now()).toISOString();
  // the sheet's own search lines are judged with the held phrases, before the sheet is built; its own-name and rival lines are kept apart and never asked
  const lines = (await draftSheet(pewp, ctx.business)).sheet.lines.filter((l) => (l.engine === "google" || l.engine === "bing") && l.kind === "query");
  const apart = new Set(lines.filter((l) => l.audience === "brand").map((l) => phraseKey(l.phrase))), showings = newestShowings(pewp, ctx.business);
  const all = [...new Set([...phrasesOf(pewp), ...(newestExport(pewp)?.rows || []).map((r) => phraseKey(r.query)), ...showings.keys(), ...lines.map((l) => phraseKey(l.phrase))])].filter(Boolean), phrases = all.filter((p) => !apart.has(p));
  if (!phrases.length) throw new Error("no search phrase in " + pewp + ": nothing to judge (run the research step first)");
  const keptFile = path.join(pewp, "research", "phrase-needs.json"), outFile = path.join(pewp, "research", "phrase-worth.json");
  const record = recordOf(ctx), kept = jread(keptFile), problems = [];
  const answers = new Map(kept?.record === record ? Object.entries(kept.needs || {}) : []);
  if (kept && kept.record !== record) problems.push("the business record changed since the kept answers: those needs are asked again");
  // a street address is never read by hand, so its words are never put to the model either
  const open = () => unknownNeeds(judgePhrases(phrases, { ...ctx, answers }).filter((r) => !streetAddress(r.phrase, r.known, ctx.industry))).filter((n) => !answers.has(n));
  const asked = noModel ? [] : open();
  if (asked.length) {
    const row = modelRow(readModels(skillDir), "phrase-worth");
    if (!row) throw new Error("schemas/models.json has no model and effort for phrase-worth");
    const playbook = fs.readFileSync(path.join(skillDir, "playbooks", "needs.md"), "utf8");
    fs.mkdirSync(path.dirname(keptFile), { recursive: true });
    const start = now();
    for (let i = 0; i < asked.length; i += BATCH) {
      const left = BUDGET_MS - (now() - start);
      if (left <= 0) { problems.push("the time for the needs step is used up: " + (asked.length - i) + " needs were not asked and stay maybe; run the step again to ask them"); break; }
      const got = await askNeeds({ needs: asked.slice(i, i + BATCH), business: ctx.business, partners: ctx.partners, playbook, model: row.model, effort: row.effort, ask, cwd: path.dirname(keptFile), env, timeoutMs: Math.min(timeoutMs, left) });
      for (const [need, a] of got.answers) answers.set(need, { ...a, model: row.model, at });
      problems.push(...got.problems);
      if (got.answers.size) jwrite(keptFile, { record, needs: Object.fromEntries(answers) });
    }
  }
  const evidence = heldEvidence(pewp), waiting = open();
  const own = { value: "yes", reason: "a search for the business or a rival by name: kept apart", source: "phrase sheet: brand line", towns: ctx.towns.label };
  const rows = [...judgePhrases(phrases, { ...ctx, answers }), ...all.filter((p) => apart.has(p)).map((phrase) => ({ phrase, need: "", known: null, brand: true, town: [], area: null, sells: own, near: null }))]
    .map((r) => ({ ...r, ...(!r.brand && streetAddress(r.phrase, r.known, ctx.industry) ? { address: true } : {}), evidence: evidence(r.phrase), showings: showings.get(r.phrase) || 0 }));
  jwrite(outFile, { version: 1, generatedAt: at, towns: ctx.towns.label, phrases: rows, waiting, problems });
  const count = SELLS.map((v) => v + " " + rows.filter((r) => r.sells.value === v).length).join(", ");
  const line = "PHRASE WORTH: " + rows.length + " phrases (" + count + "); " + waiting.length + (waiting.length === 1 ? " need waits" : " needs wait") + " for an answer" + (noModel ? " (no model run)" : "") + " -> " + outFile;
  return { line, waiting, problems };
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), dir = a.find((x) => !x.startsWith("--"));
  if (!dir || a.includes("--help")) { console.log("usage: node phrase-worth.mjs <run folder: .pewp> [--no-model]"); process.exit(a.includes("--help") ? 0 : 2); }
  const pewp = path.resolve(dir), blocked = (why, unblocks) => { console.log("BLOCKED: " + why + " | unblocks: " + unblocks); process.exit(3); };
  if (![["approved", "business.json"], ["business.json"]].some((f) => jread(path.join(pewp, ...f)))) blocked("no business record in " + pewp, "run intake and approve the business first");
  try {
    const r = await judgeRun(pewp, { noModel: a.includes("--no-model") });
    for (const p of r.problems) console.log("  " + p);
    console.log(r.line);
  } catch (e) { blocked("phrase-worth: " + e.message, "read the reason, then run the step again"); }
}
