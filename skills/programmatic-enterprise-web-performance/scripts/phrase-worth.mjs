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

const here = path.dirname(fileURLToPath(import.meta.url));
const BATCH = 60; // needs in one Claude call; the answers are kept after each call
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const jwrite = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(o, null, 1) + "\n"); fs.renameSync(f + ".tmp", f); };

// every search phrase the run folder holds: the page plan's groups, the clusters, the seeds, the suggestions, Bing and Search Console
const HELD = [
  ["targets.json", (d) => (d.clusters || []).flatMap((c) => [c.primaryQuery, ...(c.queries || [])])],
  ["research/clusters.json", (d) => (d.clusters || []).flatMap((c) => c.queries || [])],
  ["research/unmeasured.json", (d) => (d.searches || []).flatMap((c) => [c.primaryQuery, ...(c.queries || [])])],
  ["research/seeds.json", (d) => (d.queries || []).map((q) => q.query)],
  ["research/autocomplete.json", (d) => (d.rows || []).map((r) => r.suggestion)],
  ["research/bing.json", (d) => (d.keywords || []).map((k) => k.query)],
  ["research/gsc.json", (d) => (d.rows || []).map((r) => r.query)],
];
export function phrasesOf(pewp) {
  const all = HELD.flatMap(([file, take]) => take(jread(path.join(pewp, file)) || {}));
  return [...new Set(all.map((q) => String((typeof q === "string" ? q : q?.query ?? q?.q) ?? "").toLowerCase().replace(/\s+/g, " ").trim()).filter(Boolean))];
}

// what an answer was given for: another offer, service list, notOffer, audience or partner means the kept answers no longer hold
const recordOf = ({ business: b, partners }) => createHash("sha256").update(JSON.stringify([b.offer ?? null, b.services ?? [], b.notOffer ?? null, b.audiences ?? b.audience ?? null, partners.map((p) => p.sells || [])])).digest("hex").slice(0, 16);

// -> { line, waiting: [needs], problems: [] }. ask: lib-model's ask (a test hands in a recorded answer).
export async function judgeRun(pewp, { skillDir = path.join(here, ".."), noModel = false, ask = askModel, env = process.env, timeoutMs = 600000, now = () => Date.now() } = {}) {
  const ctx = contextOf(pewp, { skillDir }), phrases = phrasesOf(pewp), at = new Date(now()).toISOString();
  if (!phrases.length) throw new Error("no search phrase in " + pewp + ": nothing to judge (run the research step first)");
  const keptFile = path.join(pewp, "research", "phrase-needs.json"), outFile = path.join(pewp, "research", "phrase-worth.json");
  const record = recordOf(ctx), kept = jread(keptFile), problems = [];
  const answers = new Map(kept?.record === record ? Object.entries(kept.needs || {}) : []);
  if (kept && kept.record !== record) problems.push("the business record changed since the kept answers: those needs are asked again");
  const open = () => unknownNeeds(judgePhrases(phrases, { ...ctx, answers })).filter((n) => !answers.has(n));
  const asked = noModel ? [] : open();
  if (asked.length) {
    const row = modelRow(readModels(skillDir), "phrase-worth");
    if (!row) throw new Error("schemas/models.json has no model and effort for phrase-worth");
    const playbook = fs.readFileSync(path.join(skillDir, "playbooks", "needs.md"), "utf8");
    fs.mkdirSync(path.dirname(keptFile), { recursive: true });
    for (let i = 0; i < asked.length; i += BATCH) {
      const got = await askNeeds({ needs: asked.slice(i, i + BATCH), business: ctx.business, partners: ctx.partners, playbook, model: row.model, effort: row.effort, ask, cwd: path.dirname(keptFile), env, timeoutMs });
      for (const [need, a] of got.answers) answers.set(need, { ...a, model: row.model, at });
      problems.push(...got.problems);
      if (got.answers.size) jwrite(keptFile, { record, needs: Object.fromEntries(answers) });
    }
  }
  const rows = judgePhrases(phrases, { ...ctx, answers }), waiting = open();
  jwrite(outFile, { version: 1, generatedAt: at, towns: ctx.towns.label, phrases: rows, waiting, problems });
  const count = SELLS.map((v) => v + " " + rows.filter((r) => r.sells.value === v).length).join(", ");
  const line = "PHRASE WORTH: " + rows.length + " phrases (" + count + "); " + waiting.length + (waiting.length === 1 ? " need waits" : " needs wait") + " for an answer" + (noModel ? " (no model run)" : "") + " -> " + outFile;
  return { line, waiting, problems };
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), dir = a.find((x) => !x.startsWith("--"));
  if (!dir || a.includes("--help")) { console.log("usage: node phrase-worth.mjs <run folder: .pewp> [--no-model]"); process.exit(a.includes("--help") ? 0 : 2); }
  try {
    const r = await judgeRun(path.resolve(dir), { noModel: a.includes("--no-model") });
    for (const p of r.problems) console.log("  " + p);
    console.log(r.line);
  } catch (e) { console.log("BLOCKED phrase-worth: " + e.message); process.exit(1); }
}
