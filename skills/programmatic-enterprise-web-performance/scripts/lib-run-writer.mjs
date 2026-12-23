// The run writer (job 5a-1): every step a taken run settles goes to the database as ONE call (service.run_step, service.run_wait; run-level files by service.run_document),
// through an outbox file that is written BEFORE the send and read from its oldest unsent call on. The contract is RUN-TAKER-2 contract.md (sections 1, 2, 5, A1-A3).
// The sink is injected: { call(fn, args), upload(name, bytes) -> { storage_path, sha256 } }. A sink failure never stops the run; finish() says what is left.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { APPROVAL_FILE, APPROVAL_STEP } from "./lib-approval-files.mjs";
import { SHEET_DOC } from "./lib-phrase-sheet.mjs";
import { familiesOf, SEND_BEFORE_WAIT } from "./lib-family-rows.mjs";

export const LIMITS = { body: 200000, docs: 200, name: 300 };
// the two steps whose files the board reads by kind (the run screen's PDF link and plan view): their documents carry the step id as the kind, every other document is "evidence"; a test reads both ids from pipeline.json
export const KIND_STEPS = ["client-copy-pdf", "page-plan"];
// the kind of a run document that is a file a person signs FROM (an input of an approval step), named by its path in the run folder; "approval-<kind>" stays the signed file itself (run-view.ts docName reads that prefix)
export const SIGNED_INPUT = "signed-input";
// the files the run screen reads that are no step's evidence, by the step that writes them: sent with that step's own documents (name <step>/<path>), only when the file is there
export const ALSO_SENT = {
  classify: ["business.json"],   // the found trade in words ("kind") is written here; intake's copy is older
  "rivals-check": ["research/competitors-checked.json"],
  "analysis-judge": ["analysis.json"],
  "page-plan": ["plan/pages.json"],   // without it the plan came back only when an approval waited
};
// HEAD, 2026-12-23: the line to the database and the store breaks for a moment; the same waits for an upload and for the last send
export const RETRY_MS = [10000, 20000, 40000, 60000];
const BROKEN_LINE = /fetch failed|ECONN|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|timed? ?out|aborted|socket|network|could not connect|connection (to server|refused|reset|closed)|closed the connection|HTTP (429|5\d\d)/i;   // a refusal is not tried again
const RULE_ID = { manager: "off-manager" };
const PASSED_ON = "nothing-to-work-on";   // the runner's skip of a step whose every source skipped itself (tools/omnikom-cli/lib/seo-run.mjs passesOn): no script ran, so no rule, no skippedBy and no exit
const OUTBOX = "db-outbox.jsonl";
// J1: a lost connection keeps run_families unsent for the next resend, and keeps it out of finish()'s left count
const FAMILIES_KEEP_ON_CONNECTION = true;
const WALL = /I-ANSWER|^S-|does not exist|could not find/;
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const msgOf = (e) => String((e && e.message) || e);   // a sink may throw a string or nothing
const first = (t) => String(t || "").split("\n")[0].trim();
// a file's name on the board and in the store: its path from the run folder, without the leading "../" of a file beside it (<client>/work): the store refuses a path with ".." (run-sink.mjs)
export const docName = (pewp, abs) => path.relative(pewp, abs).split(path.sep).join("/").replace(/^(\.\.\/)+/, "");

// the outbox file is append-only: a call line {seq, run, take, fn, step, state, args}, then {ack: seq} when sent, {closed: seq} when a newer run or take took it over,
// {refused: seq|null, run, step?, error} when the database refused it (settled: never sent again), {stopped: seq, run, error} when a stop ended the flush (the call is still unsent)
const CUT = 500, CUT_TAIL = " [cut]";
// the detail is scrubbed by the caller first, then cut here by code points (a key cut in half would escape the scrub)
export function cutDetail(s) { const cp = Array.from(String(s)); return cp.length <= CUT ? String(s) : cp.slice(0, CUT - Array.from(CUT_TAIL).length).join("") + CUT_TAIL; }
function readOutbox(pewp) {
  let text = "";
  try { text = fs.readFileSync(path.join(pewp, OUTBOX), "utf8"); } catch { return { entries: [], unsent: [], maxSeq: 0, refused: [] }; }
  const entries = [], gone = new Set(), refused = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    let x; try { x = JSON.parse(l); } catch { continue; }
    if (x.fn) entries.push(x); else if (x.ack !== undefined) gone.add(x.ack); else if (x.closed !== undefined) gone.add(x.closed); else if (x.refused !== undefined) { gone.add(x.refused); refused.push(x); }   // {stopped} adds nothing: the call stays unsent
  }
  return { entries, unsent: entries.filter((e) => !gone.has(e.seq)), maxSeq: entries.reduce((m, e) => Math.max(m, e.seq), 0), refused: refused.map((r) => ({ ...r, step: r.step ?? (entries.find((e) => e.seq === r.refused) || {}).step })) };
}

// the ids of the steps whose done or blocked call is still unsent (job 9 reads this; it never reads the outbox itself)
export function unsentSteps(pewp) {
  return [...new Set(readOutbox(pewp).unsent.filter((e) => e.fn === "run_step" && ["done", "blocked"].includes(e.state)).map((e) => e.step))];
}

// job 9 (the "gather missing data" run): what a run without --fresh would run and what it holds. A step off by position or by the manager is in neither count.
// steps: the manifest's steps; planRows: id -> { mode, by }; isHeld(step): its evidence is current (adopted); fresh: --fresh holds nothing
export function wouldRunLine({ steps, planRows, isHeld, fresh = false }) {
  let run = 0, held = 0;
  for (const s of steps) {
    const pr = planRows.get(s.id);
    if (pr && pr.mode === "OFF" && pr.by === "rule") continue;      // off by position
    if (pr && pr.mode === "OFF" && pr.by === "manager") continue;   // turned off by a manager
    if (pr && pr.mode === "BLOCKED") continue;
    if (!fresh && isHeld(s)) held++; else run++;
  }
  return { run, held, line: "would run: " + run + " steps; held: " + held };
}

// the step's settled entry as one database row: { fn, state, skipReason, detail, need, docs }
export function toRows(step, entry) {
  const who = (entry.waiting && entry.waiting.who) || [];
  const row = { fn: "run_step", state: null, skipReason: null, detail: null, need: null, docs: false };
  switch (entry.state) {
    case "RUN": row.state = "done"; row.docs = true; if (entry.adopted) row.detail = "adopted"; break;
    case "PARTIAL": row.state = "done"; row.docs = true; row.detail = "PARTIAL: " + (entry.line || "(no output)"); break;
    case "SKIPPED": row.state = "skipped"; row.skipReason = RULE_ID[entry.rule] || entry.rule || (entry.skippedBy === "script" ? "script" : null) || (!entry.rule && !entry.skippedBy && entry.exit === 4 ? "script" : null) || (!entry.rule && !entry.skippedBy && entry.exit === undefined ? PASSED_ON : null); if (!row.skipReason) throw new Error("SKIPPED with no reason (no rule, no skippedBy, exit " + entry.exit + ")"); row.detail = entry.line || entry.reason || (row.skipReason === PASSED_ON ? "skipped: nothing to work on" : null); break;
    case "HELD": row.state = "skipped"; row.skipReason = "held"; row.detail = entry.line || entry.reason || null; break;   // HOLDCOPY: a manifest hold; the same row the writer already sends for current evidence kept
    case "BLOCKED": row.state = "blocked"; row.docs = true; row.detail = entry.reason || entry.line || "BLOCKED: no reason was recorded"; break;
    case "FAILED": row.state = "failed"; row.detail = entry.reason || entry.line || "failed"; break;
    case "WAITING": {
      const person = who.length === 0 || who.some((w) => /person|owner/i.test(w));
      const brief = first(entry.waiting && entry.waiting.brief);
      if (person) {
        row.state = "pending";   // the step's row (run_wait needs it; the wait itself is sent last, at finish)
        const need = (/^NEEDS-INPUT/.test(entry.line || "") ? entry.line : brief).trim().slice(0, 300);
        row.need = need.length >= 3 ? (/^Claude step /i.test(need) ? "Person needed: " + need : need).slice(0, 300) : "a person is needed";
        row.detail = row.need;
      } else { row.state = "waiting_claude"; row.detail = brief || null; row.claude = brief || "the step's brief"; }
      break;
    }
    default: throw new Error("the writer does not know the state " + entry.state);
  }
  return row;
}

// one file as one document: a JSON body up to the limit, else one upload first. A body carries the sha256 of the file's RAW bytes beside it (58:156-165): an approval is signed only when the answer holds that sha256 (take.mjs)
export async function fileDoc(name, abs, kind, upload) {
  const bytes = fs.readFileSync(abs);
  if (bytes.length <= LIMITS.body) { try { return { kind, name, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), body: JSON.parse(bytes.toString("utf8")) }; } catch { /* not JSON: upload */ } }
  if (!upload) return null;
  const up = await upload(name, bytes);
  return { kind, name, storage_path: up.storage_path, sha256: up.sha256 };
}
// the approval file of step approve-<kind> in the run folder as one document, or null (no such step, no file, over the limit with no upload). take.mjs calls it with no upload when it re-waits.
export async function approvalDocOf(pewp, stepId, upload) {
  const rel = APPROVAL_FILE[APPROVAL_STEP[stepId]], abs = rel && path.join(pewp, ...rel.split("/"));
  return abs && fs.existsSync(abs) ? fileDoc(rel, abs, "approval-" + APPROVAL_STEP[stepId], upload) : null;
}

// PHRASESHEET: the phrase sheet the seeds step waits on, as one run document (kind phrase-sheet, body = the sheet text, so the Run page shows it as text); an upload past the body limit; null with no sheet
export async function sheetDocOf(pewp, upload) {
  const abs = path.join(pewp, SHEET_DOC.name);
  if (!fs.existsSync(abs)) return null;
  const bytes = fs.readFileSync(abs), sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  if (bytes.length <= LIMITS.body) return { ...SHEET_DOC, sha256, body: bytes.toString("utf8") };
  if (!upload) return null;
  const up = await upload(SHEET_DOC.name, bytes);
  return { ...SHEET_DOC, storage_path: up.storage_path, sha256: up.sha256 };
}

// the input files of a person-waiting step (entry.waiting.inputs: the manifest step's inputs, written by tools/omnikom-cli/lib/seo-run.mjs (waiting = { inputs: step.inputs }), absolute paths, or names relative to the run folder), as { found: [{ name, abs }], missing: [name] }; no cap
export function signedInputs(pewp, entry) {
  const found = [], missing = [], seen = new Set();
  for (const p of (entry.waiting && Array.isArray(entry.waiting.inputs) ? entry.waiting.inputs : [])) {
    if (typeof p !== "string" || !p) continue;
    const abs = path.resolve(pewp, p), name = docName(pewp, abs);
    if (seen.has(name)) continue; seen.add(name);
    let ok = false; try { ok = fs.statSync(abs).isFile(); } catch { /* missing */ }
    (ok ? found : missing).push(ok ? { name, abs } : name);
  }
  return { found, missing };
}

export function createWriter({ sink, pewp, run, worker, env = {}, secrets = [], log = () => {}, now = () => new Date().toISOString(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const file = path.join(pewp, OUTBOX);
  const keys = [...secrets, ...Object.entries(env).filter(([k, v]) => /KEY|SECRET|TOKEN|PASSWORD|DB_URL/i.test(k) && typeof v === "string" && v.length >= 8).map(([, v]) => v)];
  const scrub = (s) => keys.reduce((a, v) => a.split(v).join("[key]"), String(s));
  const say = (l) => log(scrub(l));
  let upLeft = 0;   // UPLOAD-LEFT: files of the whole run whose upload failed; finish() exits 1 for them (take.mjs:149 shows the last stderr line)
  const END_STEPS = ["client-copy-pdf", "page-plan"], endPlanned = new Set(), endMade = new Set(), MADE_SKIPS = ["site-none", "profile-none", "not-local", "manager", "source-ruled"];   // a skipped end step is made only for these rule ids (lib-position.mjs:18, seo-run.mjs:370, lib-stations.mjs:20): a decision, not a fault; a script's own SKIPPED and any other rule = not made (head 20:57) // JUDGE-DONE: a run that planned its end documents and did not make them is not done (take ends a run done on exit 0)
  let queue = Promise.resolve();
  const take = crypto.randomUUID();   // one per writer: a run_wait of another take is closed unsent (a resumed run is never put back to waiting)
  const waits = []; let waitSent = false;   // person steps in settle order: ONE run_wait goes last (58:166 releases the worker, every later call is refused)
  const enqueue = (fn) => (queue = queue.then(fn, fn));

  // one file as one document (fileDoc below); null = left out
  const upload = sink.upload && (async (name, bytes) => {
    for (let i = 0; ; i++) {
      try { return await sink.upload(name, bytes); } catch (e) { if (i >= RETRY_MS.length || !(e?.kind === "stop" || BROKEN_LINE.test(msgOf(e)))) throw e; await sleep(RETRY_MS[i]); }
    }
  });
  const docOf = (name, abs, kind = "evidence") => fileDoc(name, abs, kind, upload);
  // the phrase sheet a person reads at the seeds wait; enqueued before the one run_wait like an approval file
  async function sheetDocument() {
    try {
      const d = await sheetDocOf(pewp, upload);
      if (d) enqueueCall("run_document", "sheet/" + d.name, null, { p_run: run, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
    } catch (e) { say("DB: phrase sheet not written: " + e.message); }
  }
  // AUDIT-7AM: the runner's signals.json (every axis: state, count, date, source, reason, step) as one run document of kind "signals", again when the file changed; no file = nothing sent
  let signalsSent = null;
  async function signalsDocument() {
    try {
      const abs = path.join(pewp, "signals.json");
      if (!fs.existsSync(abs)) return;   // no signals.json
      const d = await docOf("run/signals.json", abs, "signals");
      if (!d || d.sha256 === signalsSent) return;
      signalsSent = d.sha256;
      enqueueCall("run_document", "run/signals.json", null, { p_run: run, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
    } catch (e) { say("DB: signals.json not written: " + e.message); }
  }
  // the file a person reads at approve-<kind>, as a run document of kind approval-<kind>, named by its path in the run folder; enqueued before the one run_wait (58:166 refuses every later call)
  async function approvalDocument(stepId, ins = { found: [] }) {
    try {
      const d = await approvalDocOf(pewp, stepId, upload);
      if (d) enqueueCall("run_document", "approval/" + d.name, null, { p_run: run, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
    } catch (e) { say("DB: approval file for " + stepId + " not written: " + e.message); }
    for (const f of ins.found) {   // every input the person signs from, with the sha256 of its raw bytes; LIMITS.docs does not apply
      try {
        const d = await docOf(f.name, f.abs, SIGNED_INPUT);
        if (d) enqueueCall("run_document", "signed-input/" + d.name, null, { p_run: run, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
      } catch (e) { say("DB: signed input " + f.name + " not written: " + e.message); }
    }
  }
  async function documents(stepId, entry) {
    const seen = new Map();
    for (const p of [...(entry.evidence || []), ...(ALSO_SENT[stepId] || []).map((rel) => path.join(pewp, rel))]) {
      const abs = path.resolve(p);
      let st; try { st = fs.statSync(abs); } catch { continue; }
      if (!st.isFile()) continue;
      const name = stepId + "/" + docName(pewp, abs);
      if (!seen.has(name)) seen.set(name, { name, abs, mtime: st.mtimeMs });
    }
    let all = [...seen.values()].sort((a, b) => b.mtime - a.mtime || (a.name < b.name ? -1 : 1));
    const total = Math.max(entry.evidenceCount || 0, all.length);
    const notes = [];
    const long = all.filter((f) => f.name.length > LIMITS.name);
    all = all.filter((f) => f.name.length <= LIMITS.name);
    if (long.length) notes.push("left out: " + long.length + " (name over 300)");
    if (all.length > LIMITS.docs) { notes.push("evidence: " + LIMITS.docs + " of " + total); all = all.slice(0, LIMITS.docs); }
    const docs = []; let failedUp = 0;
    for (const f of all) { try { const d = await docOf(f.name, f.abs, KIND_STEPS.includes(stepId) ? stepId : "evidence"); if (d) docs.push(d); else { failedUp++; upLeft++; say("DB: " + f.name + " is over the body limit and the sink has no upload"); } } catch (e) { failedUp++; upLeft++; say("DB: upload of " + f.name + " failed: " + msgOf(e)); } }
    if (failedUp) notes.push("left out: " + failedUp + " (upload failed)");
    return { docs, notes };
  }

  const append = (obj) => fs.appendFileSync(file, scrub(JSON.stringify(obj)) + "\n");
  function enqueueCall(fn, step, state, args) {
    const seq = readOutbox(pewp).maxSeq + 1;
    append({ seq, run, take, fn, step, state, args });
    return seq;
  }
  let stopped = false;   // the last flush ended on a broken line, not on an answer of the database
  async function flush() {
    stopped = false;
    for (const e of readOutbox(pewp).unsent.filter((x) => x.run === run)) {
      if (e.fn === "run_wait" && e.take !== take) { append({ closed: e.seq }); continue; }
      try { await sink.call(e.fn, e.args); } catch (err) {
        if (e.fn === "run_families") {
          if (WALL.test(msgOf(err))) { const code = msgOf(err).trim().split(/[\s:]/)[0]; fs.appendFileSync(file, JSON.stringify({ ack: e.seq }) + "\n"); say("DB FAMILIES: not written (" + code + ")"); continue; }
          if (err && err.kind === "refused") { append({ refused: e.seq, run, step: "families", error: first(msgOf(err)) }); say("DB FAMILIES: refused and not sent (" + (err.code || "refused") + ")"); continue; }   // a refusal that matches no wall pattern: the family call is settled as refused, never kept to block the later calls, and finish() names it
          if (FAMILIES_KEEP_ON_CONNECTION) return false;
        }
        if (err && err.kind === "refused") { append({ refused: e.seq, run, error: first(msgOf(err)) }); say("DB: step " + e.step + " refused (" + (err.code || err.state || "refused") + ")"); continue; }
        append({ stopped: e.seq, run, error: first(msgOf(err)) });
        say("DB: step " + e.step + " not sent: " + msgOf(err)); stopped = err?.kind === "stop" && (err.code === "CONNECT" || BROKEN_LINE.test(msgOf(err))); return false; }
      fs.appendFileSync(file, JSON.stringify({ ack: e.seq }) + "\n");
    }
    return true;
  }

  const settle = (step, entry) => enqueue(async () => {
    try {
      let row;
      try { row = toRows(step, entry); } catch (e) { append({ refused: null, run, step: step.id, error: first(e.message) }); say("DB: step " + step.id + " refused (no reason)"); await flush(); return; }
      const old = (entry.adopted || entry.kept) ? readOutbox(pewp).unsent.filter((e) => e.step === step.id && e.run !== run && e.fn === "run_step" && ["done", "blocked"].includes(e.state)) : [];
      if ((entry.adopted || entry.kept) && old.length) { row.state = old[old.length - 1].state; row.detail = old[old.length - 1].args.p_detail; row.docs = true; }
      const sentHere = readOutbox(pewp);   // a resumed run (same run id): a done or blocked call for this step already sent is not sent again as held
      if (entry.kept && sentHere.entries.some((e) => e.run === run && e.step === step.id && e.fn === "run_step" && ["done", "blocked"].includes(e.state) && !sentHere.unsent.includes(e))) return;
      // HEAD, 2026-12-23 4:02 AM: an end document (the audit PDF, the page plan) is never held: it goes out done WITH its documents, because the Run page reads only the newest run
      const held = !END_STEPS.includes(step.id) && (entry.adopted || entry.kept) && !new Set(unsentSteps(pewp)).has(step.id);   // job 9: current evidence is held, not sent again; a step with an unsent done or blocked call goes out with its documents (5a rule k)
      if (held) { row.state = "skipped"; row.skipReason = "held"; row.docs = false; }
      const base = Date.parse(entry.evidenceAt ?? entry.endedAt ?? now());
      const freshUntil = (row.state === "done" || held) && typeof step.maxAgeDays === "number" && Number.isFinite(base) ? new Date(base + step.maxAgeDays * 86400000).toISOString() : null;
      if (END_STEPS.includes(step.id)) { endPlanned.add(step.id); if (row.state === "done" || held || (row.state === "skipped" && MADE_SKIPS.includes(entry.rule)) || entry.state === "HELD") endMade.add(step.id); }   // held (job 9) or skipped by a listed rule: made
      let docs = [], notes = [];
      if (row.docs) ({ docs, notes } = await documents(step.id, entry));
      const ins = row.need && APPROVAL_STEP[step.id] ? signedInputs(pewp, entry) : { found: [], missing: [] };   // approval stages only: a file signed from is not an input of any other wait
      for (const m of ins.missing) notes.push("signed input missing: " + m);
      if (row.claude) waits.push({ step: step.id, need: ("Claude step " + step.id + ": " + row.claude).slice(0, 300) });   // job 7d: nobody answers a Claude step in the taker's child; parked like an approval, else the sweep fails the run after 15 minutes
      if (row.need) waits.push({ step: step.id, need: row.need });
      {
        const detail = cutDetail(scrub([row.detail, ...notes].filter(Boolean).join("; "))) || null;
        enqueueCall("run_step", step.id, row.state, { p_run: run, p_worker: worker, p_step: step.id, p_station: entry.module ?? step.module ?? null, p_part: step.part ?? null, p_state: row.state, p_skip_reason: row.skipReason,
          p_started: entry.startedAt ?? null, p_ended: entry.endedAt ?? now(), p_detail: detail, p_fresh_until: freshUntil, p_documents: docs });
      }
      if (row.need && APPROVAL_STEP[step.id]) await approvalDocument(step.id, ins);
      if (row.need && step.id === "seeds") await sheetDocument();
      for (const e of old) fs.appendFileSync(file, JSON.stringify({ closed: e.seq }) + "\n");
    } catch (e) { say("DB: step " + step.id + " not written: " + e.message); }
    await signalsDocument();
    await flush();
  });

  const runDocuments = (names) => enqueue(async () => {
    for (const n of names) {
      const abs = path.join(pewp, n);
      if (!fs.existsSync(abs)) continue;
      try {
        const d = await docOf("run/" + n, abs);
        enqueueCall("run_document", "run/" + n, null, { p_run: run, p_worker: worker, p_kind: d.kind, p_name: d.name, p_body: d.body ?? null, p_storage_path: d.storage_path ?? null, p_sha256: d.sha256 ?? null });
      } catch (e) { upLeft++; say("DB: run file " + n + " not written: " + e.message); }
    }
    await flush();
  });

  const finish = () => enqueue(async () => {
    await signalsDocument();   // before run_wait: the database refuses every later call
    await flush();
    const sendFamilies = async () => { try { const f = familiesOf(pewp); if (f.rows.every((x) => ["NOT COLLECTED", "NOT BUILT"].includes(x.state))) return; enqueueCall("run_families", "families", null, { p_run: run, p_worker: worker, p_rows: f.rows, p_client: f.client }); await flush(); } catch (e) { say("DB FAMILIES: not written (" + String(e.message).trim().split(/[\s:]/)[0] + ")"); } };
    if (SEND_BEFORE_WAIT) await sendFamilies();
    if (waits.length && !waitSent) { waitSent = true; enqueueCall("run_wait", waits[0].step, "waiting_person", { p_run: run, p_worker: worker, p_step: waits[0].step, p_need: waits[0].need }); await flush(); }
    if (!SEND_BEFORE_WAIT) await sendFamilies();
    // HEAD, 2026-12-23: what a broken line left in the outbox is sent again; the database takes a repeated step, document and end once
    for (const ms of RETRY_MS) { if (!stopped) break; await sleep(ms); await flush(); }
    const left = readOutbox(pewp).unsent.filter((x) => x.run === run && !(FAMILIES_KEEP_ON_CONNECTION && x.fn === "run_families")).length;
    const refusedNow = readOutbox(pewp).refused.filter((r) => r.run === run);
    const parts = [left ? "DB OUTBOX: " + left + " calls not sent (db-outbox.jsonl)" : "", refusedNow.length ? "DB REFUSED: " + refusedNow.length + " calls (" + refusedNow.map((r) => r.step).join(", ") + ")" : "", upLeft ? "DB UPLOADS: " + upLeft + " files not stored" : "", (!waits.length && [...endPlanned].some((s) => !endMade.has(s))) ? "END DOCUMENTS: " + [...endPlanned].filter((s) => !endMade.has(s)).length + " of " + endPlanned.size + " not made" : ""].filter(Boolean);
    const line = parts.length ? parts.join("; ") + "; the run is not complete on the board" : null;   // ONE line, counts only: the run screen shows the child's last line
    if (line) say(line);
    return { exit: line ? 1 : 0, line };
  });

  return { settle, runDocuments, finish };
}
