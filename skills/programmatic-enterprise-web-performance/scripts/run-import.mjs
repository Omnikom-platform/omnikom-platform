// run-import.mjs (job 10): bring an old run folder into the tables. Reads <pewp>/seo-run.json and position.json in place; writes nothing into the folder.
// Calls: run_import, then per known entry ONE run_step (state, fresh_until, documents), run_document for the run-level files, run_end. The sink is injected
// ({ call(fn, args) -> the function's value (throws on failure), upload(name, bytes) -> { storage_path, sha256 }, setRun(id) }; the real one is tools/omnikom-cli/lib/run-sink.mjs makeRunSink, built here with no run id). Output: step ids, states and counts only.
// usage: node run-import.mjs <pewp> --workspace <id> [--dry] [--again]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LIMITS, toRows } from "./lib-run-writer.mjs";
import { isMain } from "./lib-main.mjs";
import { familiesOf } from "./lib-family-rows.mjs";

const BEAT_AFTER_MS = 60000;   // an upload that ends this long after the last beat is followed by one (run_take fails a run with no beat for 15 minutes)
const codeOf = (e) => (String(e && e.message).match(/^[A-Z]-[A-Z-]+/) || ["the call failed"])[0];

// the real sink (job 5a-2): staging only; the import builds it with no run id and binds run_import's id with setRun (job 10b)
export const REAL_SINK = "../../../tools/omnikom-cli/lib/run-sink.mjs";
const realMakeSink = async () => (await import(new URL(REAL_SINK, import.meta.url).href)).makeRunSink;

export async function runImport({ argv, sink = null, makeSink = null, pipeline, clock = { now: () => Date.now() }, env = {}, host = os.hostname(), out = console.log, err = console.error }) {
  const flags = new Set(argv.filter((a) => a.startsWith("--") && a !== "--workspace")), wsAt = argv.indexOf("--workspace");
  const ws = wsAt >= 0 ? argv[wsAt + 1] : null, pewp = argv.find((a, i) => !a.startsWith("--") && i !== wsAt + 1);
  const dry = flags.has("--dry"), again = flags.has("--again");
  const keys = Object.entries(env).filter(([k, v]) => /KEY|SECRET|TOKEN|PASSWORD|DB_URL/i.test(k) && typeof v === "string" && v.length >= 8).map(([, v]) => v);
  const say = (l, f = out) => f(keys.reduce((a, v) => a.split(v).join("[key]"), String(l)));
  if (!pewp || !ws) { say("usage: run-import.mjs <pewp> --workspace <id> [--dry] [--again]", err); return 2; }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ws)) { say("--workspace: give the workspace id (a uuid)", err); return 2; }
  let log, position = {};
  try { log = JSON.parse(fs.readFileSync(path.join(pewp, "seo-run.json"), "utf8")); } catch { say("seo-run.json: not found or not JSON in the run folder", err); return 2; }
  try { position = JSON.parse(fs.readFileSync(path.join(pewp, "position.json"), "utf8")); } catch { /* none held */ }
  const known = new Map(pipeline.steps.map((s) => [s.id, s]));
  const worker = "import:" + String(host).replace(/[^A-Za-z0-9._:@-]/g, "-");

  // one file as one document: JSON text up to the limit as body, else uploaded first and sent as storage_path + sha256
  async function docOf(run, name, abs) {
    const bytes = fs.readFileSync(abs);
    if (bytes.length <= LIMITS.body) { try { return { kind: "evidence", name, body: JSON.parse(bytes.toString("utf8")) }; } catch { /* not JSON: upload */ } }
    const up = await sink.upload(name, bytes);   // the name only: the sink adds <workspace>/<run>/ once
    uploaded++;
    if (clock.now() - lastBeat >= BEAT_AFTER_MS) await beat(run);
    return { kind: "evidence", name, storage_path: up.storage_path, sha256: up.sha256 };
  }
  let uploaded = 0, lastBeat = clock.now(), runId = null;
  const beat = async (run) => { await sink.call("run_beat", { p_run: run, p_worker: worker }); lastBeat = clock.now(); };
  function filesOf(id, entry) {
    const seen = new Map();
    for (const p of entry.evidence || []) {
      const abs = path.resolve(pewp, p); let st; try { st = fs.statSync(abs); } catch { continue; }
      if (!st.isFile()) continue;
      const name = id + "/" + path.relative(pewp, abs).split(path.sep).join("/");
      if (!seen.has(name)) seen.set(name, { name, abs, mtime: st.mtimeMs });
    }
    const all = [...seen.values()].sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? -1 : 1));
    const notes = [], long = all.filter((f) => f.name.length > LIMITS.name);
    let use = all.filter((f) => f.name.length <= LIMITS.name);
    if (long.length) notes.push("left out: " + long.length + " (name over 300)");
    if (use.length > LIMITS.docs) { notes.push("evidence: " + LIMITS.docs + " of " + Math.max(entry.evidenceCount || 0, all.length)); use = use.slice(0, LIMITS.docs); }
    return { use, notes, newest: all.reduce((m, f) => Math.max(m, f.mtime), 0) };
  }

  // the plan: one row per known entry
  const plan = [], unknown = [];
  for (const entry of log.steps || []) {
    const step = known.get(entry.id);
    if (!step) { unknown.push(entry.id); say("not imported: " + entry.id + " (not in pipeline.json)"); continue; }
    if (entry.adopted) { plan.push({ step, entry, row: { state: "skipped", skipReason: "held", detail: "held", docs: false } }); continue; }
    plan.push({ step, entry, row: toRows(step, entry) });
  }
  if (dry) {
    for (const p of plan) say(p.step.id + ": " + p.row.state + " files=" + (p.row.docs ? Math.min(filesOf(p.step.id, p.entry).use.length, LIMITS.docs) : 0));
    say("import: dry run, " + plan.length + " steps, not imported " + unknown.length + ", " + (log.steps || []).length + " entries, nothing sent");
    return 0;
  }

  if (!sink) {
    try { sink = (makeSink || await realMakeSink())({ env, workspaceId: ws, worker }); }
    catch (e) { say("import refused: no sink (" + String((e && e.message) || e).slice(0, 200) + ")", err); return 2; }
  }
  try { runId = await sink.call("run_import", { p_workspace: ws, p_position: position, p_started: log.runStartedAt, p_worker: worker, p_again: again }); if (typeof sink.setRun === "function") sink.setRun(runId); }
  catch (e) { say("import refused: " + codeOf(e), err); return 1; }
  lastBeat = clock.now();
  say("import: run " + runId);
  const sent = []; let failedAt = null;
  try {
    for (const p of plan) {
      const { step, entry, row } = p, f = row.docs ? filesOf(step.id, entry) : { use: [], notes: [], newest: 0 };
      const documents = [];
      for (const x of f.use) documents.push(await docOf(runId, x.name, x.abs));
      const days = step.maxAgeDays, at = Date.parse(entry.endedAt) || f.newest;
      const fresh = row.docs && typeof days === "number" && at ? new Date(at + days * 86400000).toISOString() : null;
      await sink.call("run_step", { p_run: runId, p_worker: worker, p_step: step.id, p_station: entry.module ?? step.module ?? null, p_part: step.part ?? null, p_state: row.state, p_skip_reason: row.skipReason ?? null,
        p_started: entry.startedAt ?? null, p_ended: entry.endedAt ?? new Date(clock.now()).toISOString(), p_detail: [row.detail, ...f.notes].filter(Boolean).join("; ") || null, p_fresh_until: fresh, p_documents: documents });
      sent.push(row.state);
      say(step.id + ": " + row.state + " docs=" + documents.length + (f.notes.length ? " (" + f.notes.join("; ") + ")" : ""));
      await beat(runId);
    }
    for (const n of ["seo-run.json", "position.json"]) {
      const abs = path.join(pewp, n); if (!fs.existsSync(abs)) continue;
      const d = await docOf(runId, "run/" + n, abs);
      await sink.call("run_document", { p_run: runId, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
    }
  } catch (e) { failedAt = plan[sent.length] ? plan[sent.length].step.id : "run files"; say("failed at " + failedAt + ": " + codeOf(e), err); }

  const n = (s) => sent.filter((x) => x === s).length, open = n("blocked") + n("pending") + n("waiting_claude");
  const state = failedAt || n("failed") ? "failed" : open ? "blocked" : "done";
  const why = failedAt ? "import stopped at " + failedAt + "; " + sent.length + " of " + plan.length + " steps sent" : n("failed") ? n("failed") + " steps failed in the imported run" : open ? open + " steps open in the imported run" : null;
  // J1: families before run_end
  try { const f = familiesOf(pewp); await sink.call("run_families", { p_run: runId, p_worker: worker, p_rows: f.rows, p_client: f.client }); } catch (e) { say("DB FAMILIES: not written (" + codeOf(e) + ")"); }
  let ended = null, endFailed = false;
  try { ended = await sink.call("run_end", { p_run: runId, p_worker: worker, p_state: state, p_error: why }); }
  catch (e) { endFailed = true; say("run " + runId + " is still open: run_take fails it after 15 minutes without a beat", err); }
  if (failedAt && uploaded) say("left in storage: " + uploaded + " files under " + ws + "/" + runId);
  say("import: run " + runId + " ended " + (typeof ended === "string" ? ended : state) + "; " + sent.length + " steps sent, not imported " + unknown.length);
  return failedAt || endFailed ? 1 : 0;
}

if (isMain(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pipeline = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8"));
  process.exitCode = await runImport({ argv: process.argv.slice(2), pipeline, env: process.env });
}
