// Tests for lib-run-writer.mjs (job 5a-1): every settled step of a taken run goes to the database as one call, through an outbox that never skips ahead.
// The fake sink IS the contract (RUN-TAKER-2 contract.md sections 1, 2, 5, A2, A3): it refuses with their texts word for word. Invented business: Harbour Bakery.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";
import { APPROVAL_FILE } from "./lib-approval-files.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KEYVAL = "sbp_FAKEKEYVALUE0123456789";
// job 10b: the real parameter names of the service functions, read BY TEXT from migration 58 (stands in for a database until job 7); a function not found in the file is a FAIL
export const MIGRATIONS = path.resolve(HERE, "../../../supabase/migrations");   // migration 58 and every later file (58b-2 adds p_documents to run_step); the last definition of a function wins
export const SEAM_FNS = ["run_step", "run_document", "run_wait", "run_beat", "run_end", "run_import", "run_families"];
export function paramsOf(fn) {
  const sql = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort().map((f) => fs.readFileSync(path.join(MIGRATIONS, f), "utf8")).join("\n");
  const all = [...sql.matchAll(new RegExp("create (?:or replace )?function service\\." + fn + "\\(([\\s\\S]*?)\\)\\s*returns", "g"))], m = all[all.length - 1];
  return m ? m[1].split(",").map((x) => x.trim().split(/\s+/)[0]) : null;
}
export function nameProblems(sqls) {   // every p_ name a sent statement carries must be a parameter of its function; every seam function must be in the file
  const bad = SEAM_FNS.filter((f) => !paramsOf(f)).map((f) => "function " + f + " not found in the migration");
  for (const q of sqls) {
    const m = q.match(/select service\.([a-z_]+)\(/); if (!m) continue;
    const have = paramsOf(m[1]); if (!have) { bad.push("function " + m[1] + " not found in the migration"); continue; }
    for (const n of new Set(q.match(/\bp_[a-z0-9_]+(?= =>)/g) || [])) if (!have.includes(n)) bad.push(m[1] + " has no parameter " + n);
  }
  return bad;
}
export const WS_KNOWN = "11111111-2222-4333-8444-555555555555";   // the one workspace the fake knows
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

const refusal = (m) => Object.assign(new Error(m), { kind: "refused", code: "I-ANSWER" });   // what the real sink throws for a database refusal (run-sink.mjs): the writer reads err.kind
export function fakeSink(workers = { "run-1": "w1" }, opt = {}) {   // opt (job 10): clock {t}, cost {fn: ms}, upCost, failStep, failEnd
  const s = { attempts: [], ok: [], refused: [], uploads: [], down: false, docsOf: new Map(), held: new Map(), rows: new Set(), runs: {}, imports: new Map(), n: 0, beats: [] };
  const tick = (ms) => { if (opt.clock) opt.clock.t += ms || 0; };
  for (const [r, w] of Object.entries(workers)) s.runs[r] = { worker: w, state: "running" };
  s.call = async (fn, a) => {
    s.attempts.push({ fn, step: a.p_step });
    if (s.down) throw new Error("connection refused for " + KEYVAL);
    if (opt.failStep && fn === "run_step" && a.p_step === opt.failStep) throw new Error("connection refused for " + KEYVAL + " at Fernbrook");
    if (opt.failEnd && fn === "run_end") throw new Error("connection lost");
    tick((opt.cost || {})[fn]);
    if (fn === "run_import") {   // service.run_import (58:229-247): the rules word for word
      if (!/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$/.test(a.p_worker || "")) throw new Error("I-ANSWER worker: Give a worker name of 1 to 80 letters, digits and . _ : @ -.");   // 58:232
      if (!a.p_started) throw new Error("I-ANSWER started: Give the time the imported run started.");   // 58:233
      if (!a.p_position || typeof a.p_position !== "object" || Array.isArray(a.p_position)) throw new Error("I-ANSWER position: Give the position as a JSON object.");   // 58:234
      if (a.p_workspace !== WS_KNOWN) throw new Error("S-NOT-FOUND: not found");   // 58:235
      const k = a.p_workspace + "|" + a.p_started;
      if (!a.p_again && s.imports.has(k)) throw new Error("S-ALREADY: this run was imported");   // 58:243
      const id = "run-" + (++s.n); s.imports.set(k, id); s.runs[id] = { worker: a.p_worker, state: "running" };
      s.ok.push({ fn, step: undefined, args: JSON.parse(JSON.stringify(a)) }); s.beats.push(opt.clock ? opt.clock.t : 0); return id;
    }
    if (fn === "run_wait") {
      const need = String(a.p_need || "").trim();
      if (need.length < 3 || need.length > 300) throw new Error("I-ANSWER need: Give the need in 3 to 300 characters.");
    }
    const run = s.runs[a.p_run];   // private.run_mine (58:59-65): the run is running under this worker, else every call is refused
    if (!run || run.worker !== a.p_worker || run.state !== "running") { s.refused.push(fn); throw new Error("S-RUN-STATE: this run is not running under this worker"); }
    if (fn === "run_families") {   // service.run_families (migration 60:58-125): the wall's refusals, word for word
      if (opt.famDown) throw new Error("connection lost");
      if (opt.famErr) throw new Error(opt.famErr);
      const KEYS = ["family", "n", "state", "score", "have", "of", "missing", "needs", "fixedBy", "reading", "example", "note", "source", "short", "detail", "read_on"];
      if (!Array.isArray(a.p_rows) || a.p_rows.length > 14) throw new Error("I-ANSWER families: Send an array of 14 rows at most.");
      const fams = new Set();
      for (const x of a.p_rows) {
        if (Object.keys(x).some((k) => !KEYS.includes(k))) throw new Error("I-ANSWER families: A row has a key that is not on the list.");
        if (fams.has(x.family)) throw new Error("I-ANSWER families: A family is sent twice.");
        fams.add(x.family);
        if (typeof x.example === "string" && x.example.length > 200) throw new Error("I-ANSWER families: A text is too long or not text.");
      }
    }
    if (fn === "run_wait" && !s.rows.has(a.p_run + "|" + a.p_step)) { s.refused.push(fn); throw refusal("I-ANSWER step: This run has no such step."); }
    if (fn === "run_wait") run.state = "waiting_person";   // 58:166: the worker is released
    if (fn === "run_step" && a.p_state === "skipped" && !a.p_skip_reason) { s.refused.push(fn); throw refusal("I-ANSWER skip_reason: Give the reason a step was skipped."); }   // 56:126 and 56:129: a skipped step with no reason is refused
    if (fn === "run_step" && opt.refuseStep === a.p_step) { s.refused.push(fn); throw refusal("I-ANSWER step: refused for the test\nDETAIL: MARKERWORD Failing row"); }
    if (fn === "run_step") s.rows.add(a.p_run + "|" + a.p_step);
    if (fn === "run_step") {
      const d = a.p_documents === undefined ? [] : a.p_documents;
      if (!Array.isArray(d)) throw new Error("I-ANSWER documents: Give the documents as a JSON array.");
      if (d.length && !["done", "blocked"].includes(a.p_state)) throw new Error("I-ANSWER documents: Only a done or blocked step carries documents.");
      if (d.length > 200) throw new Error("I-ANSWER documents: Send at most 200 documents in one call.");
      const seen = new Set();
      for (const x of d) {
        const keys = Object.keys(x), bad = keys.some((k) => !["kind", "name", "body", "storage_path", "sha256"].includes(k)) || !/^[a-z][a-z0-9-]{1,39}$/.test(x.kind || "") ||
          (x.body === undefined && !x.storage_path) || (x.storage_path && !x.sha256) || (x.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(x.sha256)) || String(x.name || "").length > 300;
        if (bad) throw new Error("I-ANSWER document: Each document needs a kind (a-z, 0-9, -; 2 to 40), a name of at most 300 characters, and a body or a storage_path with its sha256.");
        if (x.body !== undefined && Buffer.byteLength(JSON.stringify(x.body)) > 262144) throw new Error("audit_documents_size");
        const k = x.kind + "|" + x.name;
        if (seen.has(k)) throw new Error("I-ANSWER document: A document is named twice in this step.");
        seen.add(k);
        const owner = s.held.get(k);
        if (owner && owner !== a.p_step) throw new Error("I-ANSWER document: This document belongs to another step of this run.");
      }
      if (["done", "blocked"].includes(a.p_state)) {
        for (const [k, o] of [...s.held]) if (o === a.p_step) s.held.delete(k);
        for (const x of d) s.held.set(x.kind + "|" + x.name, a.p_step);
      }
    }
    s.ok.push({ fn, step: a.p_step, args: JSON.parse(JSON.stringify(a)) });
    if (fn === "run_beat" || fn === "run_end") s.beats.push(opt.clock ? opt.clock.t : 0);
    if (fn === "run_end") { run.state = a.p_state; return a.p_state; }   // 6c: run_end answers the state
    return null;   // job 10b: the real sink answers the function's value, null for a void one
  };
  s.upload = async (rel, bytes) => { tick(opt.upCost); s.uploads.push({ rel, n: bytes.length }); return { storage_path: "ws/run-1/" + rel, sha256: sha(bytes) }; };
  return s;
}
const jsonOfSize = (n) => { const head = '{"pad":"'; return head + "x".repeat(n - head.length - 2) + '"}'; };
const stateOf = (s) => s.ok.map((c) => c.fn === "run_wait" ? "wait:" + c.step : c.step + ":" + c.args.p_state);

async function scenarios(dir) {
  const results = [], tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-writer-"));
  const ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  let W;
  try { W = await import(pathToFileURL(path.join(dir, "lib-run-writer.mjs")).href); } catch (e) { return [{ name: "lib-run-writer.mjs loads", ok: false, detail: e.message }]; }
  const pewp = (n) => { const p = path.join(tmp, n, ".pewp"); fs.mkdirSync(p, { recursive: true }); return p; };
  const put = (p, rel, text, mtime) => { const f = path.join(p, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); if (mtime) fs.utimesSync(f, mtime, mtime); return f; };
  const mk = (n, extra = {}) => { const p = pewp(n), sink = extra.sink || fakeSink(), logs = []; const w = W.createWriter({ sink, pewp: p, run: extra.run || "run-1", worker: "w1", env: extra.env || {}, log: (l) => logs.push(l) }); return { p, sink, logs, w }; };
  const step = (id, maxAgeDays) => ({ id, module: "m", station: "st", part: null, ...(maxAgeDays === undefined ? {} : { maxAgeDays }) });
  const E = (state, more = {}) => ({ id: "x", module: "m", state, startedAt: "2026-12-05T01:00:00.000Z", endedAt: "2026-12-05T01:01:00.000Z", ...more });
  const safe = async (name, fn) => { try { await fn(); } catch (e) { ck(name, false, "crashed: " + e.message); } };

  await safe("writer a: crash", async () => {
    const { p, sink, w } = mk("a");
    const f1 = put(p, "captures/home.json", '{"title":"Harbour Bakery"}');
    await w.settle(step("s1"), E("RUN", { evidence: [f1], evidenceCount: 1 }));
    await w.settle(step("s2"), E("PARTIAL", { exit: 0, line: "3 of 5 pages read" }));
    await w.settle(step("s3"), E("BLOCKED", { reason: "BLOCKED: key X not set | unblocks: set it" }));
    await w.settle(step("s4"), E("BLOCKED"));
    await w.settle(step("s5"), E("FAILED", { exit: 1, reason: "timeout" }));
    await w.settle(step("s6"), E("RUN", { adopted: true, evidence: [f1] }));
    ck("writer a: one call per settled step, in settle order, with the mapped state", JSON.stringify(stateOf(sink)) === JSON.stringify(["s1:done", "s2:done", "s3:blocked", "s4:blocked", "s5:failed", "s6:skipped"]), JSON.stringify(stateOf(sink)));
    const by = (id) => (sink.ok.find((c) => c.step === id) || { args: {} }).args;
    ck("writer a: PARTIAL keeps its line in the detail", by("s2").p_detail === "PARTIAL: 3 of 5 pages read", by("s2").p_detail);
    ck("writer a: a BLOCKED call never has an empty detail (its line, else a stated gap)", by("s3").p_detail === "BLOCKED: key X not set | unblocks: set it" && /^BLOCKED: /.test(by("s4").p_detail || ""), JSON.stringify([by("s3").p_detail, by("s4").p_detail]));
    ck("writer a: the call carries run, worker, step, station and the times", by("s1").p_run === "run-1" && by("s1").p_worker === "w1" && by("s1").p_station === "m" && by("s1").p_started === "2026-12-05T01:00:00.000Z" && by("s1").p_ended === "2026-12-05T01:01:00.000Z", JSON.stringify(by("s1")));
    ck("writer a: a document name starts with its step id and the path inside the run folder", JSON.stringify((by("s1").p_documents || []).map((d) => [d.kind, d.name])) === JSON.stringify([["evidence", "s1/captures/home.json"]]), JSON.stringify(by("s1").p_documents));
    ck("writer a: an adopted step is sent as skipped, held, with no documents", by("s6").p_state === "skipped" && by("s6").p_skip_reason === "held" && Array.isArray(by("s6").p_documents) && by("s6").p_documents.length === 0, JSON.stringify(by("s6")));
    ck("writer a: failed carries no documents", Array.isArray(by("s5").p_documents) && by("s5").p_documents.length === 0, JSON.stringify(by("s5")));
  });

  await safe("writer also: crash", async () => {   // RUN-SCREEN: what the run screen reads that is no step's evidence goes with the step that writes it
    const { p, sink, w } = mk("also");
    const def = put(p, "business-definition.md", "# Harbour Bakery");
    put(p, "business.json", '{"kind":"bakery","businessName":"Harbour Bakery"}');
    await w.settle(step("classify"), E("RUN", { evidence: [def] }));
    const read = put(p, "business-read.json", '{"audience":"neighbours"}');
    await w.settle(step("business-read"), E("RUN", { evidence: [read] }));   // this step writes no business.json: no second copy
    const prop = put(p, "research/competitors-proposed.json", '{"rows":[]}');
    put(p, "research/competitors-checked.json", '{"rows":[{"name":"Quay Loaves","state":"checked"}]}');
    await w.settle(step("rivals-check"), E("RUN", { evidence: [prop] }));
    const chk = put(p, "analysis.checked.json", "{}");
    put(p, "analysis.json", '{"plan":[]}');
    await w.settle(step("analysis-judge"), E("RUN", { evidence: [chk] }));
    const map = put(p, "plan/sitemap.json", "{}");
    put(p, "plan/pages.json", jsonOfSize(200001));
    await w.settle(step("page-plan"), E("RUN", { evidence: [map] }));
    const names = (id) => ((sink.ok.find((c) => c.step === id) || { args: {} }).args.p_documents || []).map((d) => d.kind + " " + d.name).sort();
    const same = (id, want) => ck("writer also: step " + id + " sends " + want.join(" and "), JSON.stringify(names(id)) === JSON.stringify([...want].sort()), JSON.stringify(names(id)));
    same("classify", ["evidence classify/business-definition.md", "evidence classify/business.json"]);
    same("business-read", ["evidence business-read/business-read.json"]);
    same("rivals-check", ["evidence rivals-check/research/competitors-proposed.json", "evidence rivals-check/research/competitors-checked.json"]);
    same("analysis-judge", ["evidence analysis-judge/analysis.checked.json", "evidence analysis-judge/analysis.json"]);
    same("page-plan", ["page-plan page-plan/plan/sitemap.json", "page-plan page-plan/plan/pages.json"]);
    ck("writer also: a file over the body limit goes by the upload", sink.uploads.filter((u) => u.rel === "page-plan/plan/pages.json" && u.n === 200001).length === 1, JSON.stringify(sink.uploads));
    const o = mk("also2", { sink: fakeSink() });
    const d2 = put(o.p, "business-definition.md", "x");
    await o.w.settle(step("classify"), E("RUN", { evidence: [d2] }));
    put(o.p, "research/competitors-checked.json", "{}");
    await o.w.settle(step("rivals-check"), E("SKIPPED", { rule: "not-local" }));
    ck("writer also: a file that is not there is left out, a skipped step sends none, and nothing is counted as lost", JSON.stringify(o.sink.ok.map((c) => (c.args.p_documents || []).map((d) => d.name))) === JSON.stringify([["classify/business-definition.md"], []]) && o.sink.ok.every((c) => !/left out/.test(c.args.p_detail || "")), JSON.stringify(o.sink.ok.map((c) => [c.args.p_documents, c.args.p_detail])));
    const ids = JSON.parse(fs.readFileSync(path.join(HERE, "..", "pipeline.json"), "utf8")).steps.map((x) => x.id);
    ck("writer also: every step in the list is a step of pipeline.json", Object.keys(W.ALSO_SENT || {}).length > 0 && Object.keys(W.ALSO_SENT || {}).every((k) => ids.includes(k)), JSON.stringify(Object.keys(W.ALSO_SENT || {})));
  });

  await safe("writer b: crash", async () => {
    const { sink, w } = mk("b");
    await w.settle(step("p1"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the menu page\nthen the hours", inputs: [], outputs: [], evidence: [] } }));
    await w.settle(step("p2"), E("WAITING", { exit: 3, line: "NEEDS-INPUT: the owner's answers to the intake questions", waiting: { who: ["the owner's answers"], brief: "answer", inputs: [], outputs: [], evidence: [] } }));
    await w.settle(step("p3"), E("WAITING", { waiting: { who: ["the owner's browser"], brief: "Sign in once", inputs: [], outputs: [], evidence: [] } }));
    await w.finish();
    ck("writer b: person steps give a pending row each and ONE run_wait, the last call of the run", JSON.stringify(sink.ok.map((c) => c.fn)) === JSON.stringify(["run_step", "run_step", "run_step", "run_wait"]) && sink.ok.slice(0, 3).every((c) => c.args.p_state === "pending") && sink.refused.length === 0, JSON.stringify([stateOf(sink), sink.refused]));
    ck("writer b: the need is the NEEDS-INPUT line, else the first line of the brief; it sits in each pending row's detail; the wait carries the first step's need", JSON.stringify(sink.ok.slice(0, 3).map((c) => c.args.p_detail)) === JSON.stringify(["Check the menu page", "NEEDS-INPUT: the owner's answers to the intake questions", "Sign in once"]) && sink.ok[3].args.p_step === "p1" && sink.ok[3].args.p_need === "Check the menu page", JSON.stringify(sink.ok.map((c) => [c.args.p_detail, c.args.p_need])));
  });

  await safe("writer m: crash", async () => {
    const { sink, w } = mk("m");
    let e1 = "", e2 = "", e3 = "", e4 = "";
    try { await sink.call("run_wait", { p_run: "run-1", p_worker: "w1", p_step: "nope", p_need: "abc def" }); } catch (e) { e1 = e.message; }
    ck("writer m: run_wait for a step with no row is refused with the contract's text", e1 === "I-ANSWER step: This run has no such step.", e1);
    await w.settle(step("q1"), E("RUN"));
    await w.settle(step("q2"), E("WAITING", { waiting: { who: ["a person"], brief: "Check hours", inputs: [], outputs: [], evidence: [] } }));
    await w.runDocuments([]);
    await w.finish();
    try { await sink.call("run_step", { p_run: "run-1", p_worker: "w1", p_step: "q3", p_state: "done", p_documents: [] }); } catch (e) { e2 = e.message; }
    ck("writer m: after run_wait every call is refused with the run_mine text, and the writer's own calls all went before it", e2 === "S-RUN-STATE: this run is not running under this worker" && sink.ok[sink.ok.length - 1].fn === "run_wait" && sink.refused.length === 2, JSON.stringify([e2, stateOf(sink), sink.refused]));
    const o = mk("m2", { sink: fakeSink({ "run-1": "w1" }) });
    try { await o.sink.call("run_step", { p_run: "run-1", p_worker: "w9", p_step: "q1", p_state: "done", p_documents: [] }); } catch (e) { e3 = e.message; }
    o.sink.runs["run-1"].state = "ended";
    try { await o.sink.call("run_step", { p_run: "run-1", p_worker: "w1", p_step: "q1", p_state: "done", p_documents: [] }); } catch (e) { e4 = e.message; }
    ck("writer m: a call under another worker, or on a run that is not running, is refused with the run_mine text", e3 === e4 && e3 === "S-RUN-STATE: this run is not running under this worker", JSON.stringify([e3, e4]));
    const bad = mk("m3", { sink: fakeSink({ "run-1": "w9" }) });
    await bad.w.settle(step("r1"), E("RUN"));
    const fin = await bad.w.finish();
    ck("writer m: a writer whose worker is not the run's sends nothing and ends with the DB OUTBOX line", bad.sink.ok.length === 0 && fin.exit === 1, JSON.stringify([bad.sink.ok.length, fin]));
  });

  await safe("writer o: crash", async () => {   // job 7d: a Claude step nobody answers is parked like an approval (the sweep fails a run left waiting_claude after 15 minutes)
    const cl = (brief) => ({ waiting: { who: ["a Claude session"], brief, inputs: [], outputs: [], evidence: [] } });
    const pe = (more = {}) => E("WAITING", { waiting: { who: ["a person"], brief: "Check hours", inputs: [], outputs: [], evidence: [] }, ...more });
    const a = mk("o1", { sink: fakeSink(), run: "run-1" });
    await a.w.settle(step("o1a"), E("RUN"));
    await a.w.settle(step("o1b"), E("WAITING", cl("write the plan\nsecond line")));
    const fa = await a.w.finish(), last = a.sink.ok[a.sink.ok.length - 1] || { args: {} };
    ck("writer o (a): a Claude step left waiting ends with run_wait 'Claude step <step>: <brief>', and the run is not left waiting_claude", last.fn === "run_wait" && last.step === "o1b" && last.args.p_need === "Claude step o1b: write the plan" && a.sink.runs["run-1"].state === "waiting_person" && fa.exit === 0, JSON.stringify([stateOf(a.sink), last.args.p_need, a.sink.runs["run-1"].state, fa]));
    const l = mk("o2", { sink: fakeSink() });
    await l.w.settle(step("o2a"), E("WAITING", cl("x".repeat(500))));
    await l.w.finish();
    const lw = l.sink.ok.filter((c) => c.fn === "run_wait");
    ck("writer o (a2): a 500-character brief is cut to 300 and passes the contract's run_wait rule (3 to 300), nothing refused", lw.length === 1 && lw[0].args.p_need.length === 300 && lw[0].args.p_need.startsWith("Claude step o2a: ") && l.sink.refused.length === 0, JSON.stringify([lw.map((c) => c.args.p_need.length), l.sink.refused]));
    const nb = mk("o3", { sink: fakeSink() });
    await nb.w.settle(step("o3a"), E("WAITING", cl("")));
    await nb.w.finish();
    ck("writer o (a3): a Claude step with no brief says 'the step's brief'", (nb.sink.ok.filter((c) => c.fn === "run_wait")[0] || { args: {} }).args.p_need === "Claude step o3a: the step's brief", JSON.stringify(nb.sink.ok.map((c) => c.args.p_need)));
    const b = mk("o4", { sink: fakeSink() });
    await b.w.settle(step("o4a"), E("WAITING", { waiting: { who: ["a person"], brief: "Claude step phrases needs your answer", inputs: [], outputs: [], evidence: [] } }));
    await b.w.finish();
    const bw = b.sink.ok.filter((c) => c.fn === "run_wait");
    ck("writer o (b): a person approval's reason never starts with 'Claude step ', also when its need text does", bw.length === 1 && !/^Claude step /i.test(bw[0].args.p_need) && bw[0].args.p_need.includes("Claude step phrases needs your answer"), JSON.stringify(bw.map((c) => c.args.p_need)));
    const c1 = mk("o5", { sink: fakeSink() });
    await c1.w.settle(step("o5p"), pe());
    await c1.w.settle(step("o5c"), E("WAITING", cl("write")));
    await c1.w.finish();
    const c2 = mk("o6", { sink: fakeSink() });
    await c2.w.settle(step("o6c"), E("WAITING", cl("write")));
    await c2.w.settle(step("o6p"), pe());
    await c2.w.finish();
    const w1 = c1.sink.ok.filter((c) => c.fn === "run_wait"), w2 = c2.sink.ok.filter((c) => c.fn === "run_wait");
    ck("writer o (c): a person wait and a Claude wait give ONE run_wait, for the first in settle order", w1.length === 1 && w1[0].step === "o5p" && w2.length === 1 && w2[0].step === "o6c" && w2[0].args.p_need.startsWith("Claude step o6c: ") && c1.sink.refused.length === 0 && c2.sink.refused.length === 0, JSON.stringify([w1.map((c) => c.step), w2.map((c) => c.step), c1.sink.refused, c2.sink.refused]));
  });

  await safe("writer c: crash", async () => {
    const { sink, w } = mk("c");
    await w.settle(step("c1"), E("WAITING", { line: "agent brief", waiting: { who: ["a Claude session"], brief: "write the plan", inputs: [], outputs: [], evidence: [] } }));
    await w.settle(step("c2"), E("WAITING", { waiting: { who: ["an AI agent"], brief: "read the page", inputs: [], outputs: [], evidence: [] } }));
    ck("writer c: a playbook step is run_step waiting_claude with no documents", JSON.stringify(stateOf(sink)) === JSON.stringify(["c1:waiting_claude", "c2:waiting_claude"]) && sink.ok.every((c) => c.args.p_documents.length === 0), JSON.stringify(stateOf(sink)));
  });

  await safe("writer d: crash", async () => {
    const { p, sink, w } = mk("d");
    const f = put(p, "x/a.json", '{"a":1}');
    await w.settle(step("k1"), E("SKIPPED", { rule: "site-none", line: "SKIPPED: the client has no site", evidence: [f] }));
    await w.settle(step("k2"), E("SKIPPED", { rule: "manager", line: "SKIPPED: turned off", evidence: [f] }));
    const a = sink.ok.map((c) => c.args);
    ck("writer d: a skipped step carries its rule id and an empty document list, and the sink took it", a.length === 2 && a[0].p_state === "skipped" && a[0].p_skip_reason === "site-none" && a[1].p_skip_reason === "off-manager" && a.every((x) => Array.isArray(x.p_documents) && x.p_documents.length === 0), JSON.stringify([a, sink.attempts]));
  });

  await safe("writer e: crash", async () => {
    const { p, sink, w } = mk("e");
    const big = put(p, "j/at-limit.json", jsonOfSize(200000)), over = put(p, "j/over.json", jsonOfSize(250000)), txt = put(p, "j/note.txt", "plain words, not json");
    await w.settle(step("e1"), E("RUN", { evidence: [big, over, txt], evidenceCount: 3 }));
    const d = ((sink.ok[0] || { args: {} }).args.p_documents || []), byName = (n) => d.find((x) => x.name === "e1/j/" + n) || {};
    ck("writer e: a 200000-byte JSON file goes as body", byName("at-limit.json").body !== undefined && byName("at-limit.json").storage_path === undefined, JSON.stringify(Object.keys(byName("at-limit.json"))));
    ck("writer e: a 250000-byte file goes as one upload with storage_path and the sha256 of its bytes, and no body", sink.uploads.filter((u) => u.rel === "e1/j/over.json").length === 1 && byName("over.json").storage_path === "ws/run-1/e1/j/over.json" && byName("over.json").sha256 === sha(fs.readFileSync(over)) && !("body" in byName("over.json")), JSON.stringify([sink.uploads, byName("over.json")]));
    ck("writer e: a file that is not JSON is uploaded, never sent as a body", sink.uploads.some((u) => u.rel === "e1/j/note.txt") && !("body" in byName("note.txt")), JSON.stringify([sink.uploads, byName("note.txt")]));
  });

  await safe("writer f: crash", async () => {
    const { p, sink, w } = mk("f");
    const files = [];
    for (let i = 1; i <= 205; i++) files.push(put(p, "many/f" + String(i).padStart(3, "0") + ".json", '{"i":' + i + "}", new Date(1780000000000 + i * 1000)));
    await w.settle(step("f1"), E("RUN", { evidence: files, evidenceCount: 205 }));
    const a = (sink.ok[0] || { args: { p_documents: [] } }).args, names = a.p_documents.map((x) => x.name);
    ck("writer f: 205 files send the newest 200 and say 'evidence: 200 of 205'", names.length === 200 && names.includes("f1/many/f205.json") && !names.includes("f1/many/f005.json") && /evidence: 200 of 205/.test(a.p_detail || ""), JSON.stringify([names.length, a.p_detail, sink.attempts.length]));
  });

  await safe("writer g: crash", async () => {
    const { p, sink, w } = mk("g");
    const rest = 301 - "g1/n/".length - 2 * 101 - ".json".length, longRel = "n/" + ("y".repeat(100) + "/").repeat(2) + "y".repeat(rest) + ".json";   // directories of 100: one path part over 255 characters cannot exist on Windows
    const okf = put(p, "n/fine.json", '{"a":1}'), longf = put(p, longRel, '{"b":2}');
    await w.settle(step("g1"), E("RUN", { evidence: [okf, longf] }));
    const a = (sink.ok[0] || { args: { p_documents: [] } }).args;
    ck("writer g: a document name over 300 characters is left out and counted", a.p_documents.length === 1 && /left out: 1 \(name over 300\)/.test(a.p_detail || "") && ("g1/" + longRel).length === 301, JSON.stringify([a.p_documents.map((x) => x.name.length), a.p_detail]));
    const o = mk("g2");
    const shared = put(o.p, "shared/both.json", '{"s":1}');
    await o.w.settle(step("h1"), E("RUN", { evidence: [shared] }));
    await o.w.settle(step("h2"), E("RUN", { evidence: [shared] }));
    ck("writer g: two steps that list the same file both go through (the name carries the step)", o.sink.ok.length === 2 && o.sink.attempts.length === 2, JSON.stringify([o.sink.attempts, o.logs]));
  });

  await safe("writer h: crash", async () => {
    const { p, sink, w } = mk("h");
    await w.settle(step("h1"), E("RUN"));
    sink.down = true;
    await w.settle(step("h2"), E("RUN"));
    await w.settle(step("h3"), E("RUN"));
    await w.settle(step("h4"), E("RUN"));
    ck("writer h: the sink fails on call 2 of 4: calls 3 and 4 are not sent", JSON.stringify(sink.ok.map((c) => c.step)) === JSON.stringify(["h1"]) && !sink.attempts.some((x) => x.step === "h3" || x.step === "h4"), JSON.stringify(sink.attempts));
    sink.down = false;
    const fin = await w.finish();
    ck("writer h: after recovery the flush sends 2, 3, 4 in that order and none twice", JSON.stringify(sink.ok.map((c) => c.step)) === JSON.stringify(["h1", "h2", "h3", "h4"]) && fin.exit === 0 && fin.line === null, JSON.stringify([sink.ok.map((c) => c.step), fin]));
    ck("writer h: the outbox file holds the calls with a sequence number", fs.readFileSync(path.join(p, "db-outbox.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.fn).map((x) => x.seq).join() === "1,2,3,4");
  });

  await safe("writer i: crash", async () => {
    const { p, sink, w } = mk("i");
    sink.down = true;
    await w.settle(step("i1"), E("RUN"));
    await w.settle(step("i2"), E("RUN"));
    const fin = await w.finish();
    ck("writer i: calls left in the outbox at the end give the DB OUTBOX line and exit 1", fin.exit === 1 && fin.line === "DB OUTBOX: 2 calls not sent (db-outbox.jsonl); the run is not complete on the board", JSON.stringify(fin));
    ck("writer i: unsentSteps names the steps with an unsent done or blocked call", JSON.stringify(W.unsentSteps(p).sort()) === JSON.stringify(["i1", "i2"]), JSON.stringify(W.unsentSteps(p)));
    const q = mk("i2e"); await q.w.settle(step("z1"), E("RUN"));
    const f2 = await q.w.finish();
    ck("writer i: an empty outbox at the end writes no line and exits 0", f2.exit === 0 && f2.line === null && JSON.stringify(W.unsentSteps(q.p)) === "[]", JSON.stringify(f2));
  });

  await safe("writer up: crash", async () => {   // UPLOAD-LEFT: a failed upload is not a done run (rehearsal run 9 A8-up; JOB-7 sheet J:55). take.mjs:149 stores the LAST stderr line, so the line must be the last log line.
    const throwUp = (s) => { s.upload = async () => { throw new Error("upload refused"); }; return s; };
    const u = mk("up1", { sink: throwUp(fakeSink()) });
    await u.w.settle(step("u1"), E("RUN", { evidence: [put(u.p, "j/note.txt", "plain words, not json")], evidenceCount: 1 }));
    const f1 = await u.w.finish(), L1 = "DB UPLOADS: 1 files not stored; the run is not complete on the board";
    ck("writer up: a failed upload gives exit 1 and the DB UPLOADS line, as the last log line", f1.exit === 1 && f1.line === L1 && u.logs[u.logs.length - 1] === L1, JSON.stringify([f1, u.logs]));
    const b = mk("up2", { sink: throwUp(fakeSink()) }); b.sink.down = true;
    await b.w.settle(step("u2"), E("RUN", { evidence: [put(b.p, "j/note.txt", "plain words, not json")], evidenceCount: 1 }));
    const f2 = await b.w.finish(), L2 = "DB OUTBOX: 1 calls not sent (db-outbox.jsonl); DB UPLOADS: 1 files not stored; the run is not complete on the board";
    ck("writer up: calls and uploads both left give ONE line with both halves, as the last log line", f2.exit === 1 && f2.line === L2 && b.logs[b.logs.length - 1] === L2, JSON.stringify([f2, b.logs]));
    const c = mk("up3"); c.sink.down = true;
    await c.w.settle(step("u3"), E("RUN"));
    const f3 = await c.w.finish(), L3 = "DB OUTBOX: 1 calls not sent (db-outbox.jsonl); the run is not complete on the board";
    ck("writer up: calls only keep today's text, as the last log line", f3.exit === 1 && f3.line === L3 && c.logs[c.logs.length - 1] === L3, JSON.stringify([f3, c.logs]));
  });

  await safe("writer end: crash", async () => {   // JUDGE-DONE: a run that planned its end documents and did not make them is not done
    const END = (n) => "END DOCUMENTS: " + n + "; the run is not complete on the board";
    const last = (m, f) => f.line === null ? m.logs[m.logs.length - 1] !== undefined || true : m.logs[m.logs.length - 1] === f.line;
    const BL = E("BLOCKED", { reason: "BLOCKED: waits for analysis-judge (BLOCKED)" });
    const a = mk("end-a"); await a.w.settle(step("client-copy-pdf"), E("RUN")); await a.w.settle(step("page-plan"), E("RUN"));
    const fa = await a.w.finish();
    ck("writer end: (a): both end documents made: exit 0, no line", fa.exit === 0 && fa.line === null, JSON.stringify(fa));
    const b = mk("end-b"); await b.w.settle(step("client-copy-pdf"), E("RUN")); await b.w.settle(step("page-plan"), BL);
    const fb = await b.w.finish();
    ck("writer end: (b): page-plan blocked: exit 1, 1 of 2, as the last log line", fb.exit === 1 && fb.line === END("1 of 2 not made") && last(b, fb), JSON.stringify([fb, b.logs]));
    const c = mk("end-c"); await c.w.settle(step("page-plan"), E("BLOCKED", { reason: "BLOCKED: x" }));
    const fc = await c.w.finish();
    ck("writer end: (c): only page-plan planned and blocked: exit 1, 1 of 1, as the last log line", fc.exit === 1 && fc.line === END("1 of 1 not made") && last(c, fc), JSON.stringify([fc, c.logs]));
    const d = mk("end-d"); await d.w.settle(step("page-plan"), BL);
    await d.w.settle(step("approve-business"), E("WAITING", { waiting: { who: ["a person"], brief: "Read business.json and approve" } }));
    const fd = await d.w.finish();
    ck("writer end: (d): a wait pending: no END line, exit 0", fd.exit === 0 && fd.line === null, JSON.stringify([fd, d.logs]));
    const e = mk("end-e"); e.sink.down = true; await e.w.settle(step("client-copy-pdf"), E("RUN")); await e.w.settle(step("page-plan"), BL);
    const fe = await e.w.finish();
    const unsent = fs.readFileSync(path.join(e.p, "db-outbox.jsonl"), "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)).filter((x) => x.fn).length;
    ck("writer end: (e): calls left and end documents: ONE line, as the last log line", unsent > 0 && fe.exit === 1 && fe.line === "DB OUTBOX: " + unsent + " calls not sent (db-outbox.jsonl); " + END("1 of 2 not made") && last(e, fe), JSON.stringify([fe, unsent, e.logs]));
    const f = mk("end-f"); await f.w.settle(step("s1"), E("RUN"));
    const ff = await f.w.finish();
    ck("writer end: (f): a run that plans no end step is not checked", ff.exit === 0 && ff.line === null, JSON.stringify(ff));
    const g = mk("end-g"); await g.w.settle(step("client-copy-pdf"), E("RUN")); await g.w.settle(step("page-plan"), E("SKIPPED", { rule: "not-local", line: "SKIPPED: off by position" }));
    const fg = await g.w.finish();
    ck("writer end: (g): a part off by position counts as made", fg.exit === 0 && fg.line === null, JSON.stringify([fg, g.logs]));
    const h = mk("end-h"); await h.w.settle(step("client-copy-pdf"), E("RUN")); await h.w.settle(step("page-plan"), E("SKIPPED", { exit: 4, line: "SKIPPED: no analysis" }));
    const fh = await h.w.finish();
    ck("writer end: (h): a script's own SKIPPED (no rule) is not made: exit 1, 1 of 2, as the last log line", fh.exit === 1 && fh.line === END("1 of 2 not made") && last(h, fh), JSON.stringify([fh, h.logs]));
    const i = mk("end-i"); await i.w.settle(step("client-copy-pdf"), E("RUN")); await i.w.settle(step("page-plan"), E("SKIPPED", { rule: "some-new-rule", line: "SKIPPED: x" }));
    const fi = await i.w.finish();
    ck("writer end: (i): a skip by a rule not on the list is not made: exit 1, 1 of 2", fi.exit === 1 && fi.line === END("1 of 2 not made") && last(i, fi), JSON.stringify([fi, i.logs]));
    const j = mk("end-j"); await j.w.settle(step("client-copy-pdf"), E("RUN")); await j.w.settle(step("page-plan"), E("SKIPPED", { rule: "source-ruled", line: "SKIPPED: its source analysis-judge was ruled not gathered" }));
    const fj = await j.w.finish();
    ck("writer end: (j): a skip by source-ruled counts as made", fj.exit === 0 && fj.line === null, JSON.stringify([fj, j.logs]));
  });

  await safe("writer j: crash", async () => {
    const { p, sink, logs, w } = mk("j", { env: { STAGING_SUPABASE_SECRET_KEY: KEYVAL, PATH: "x" } });
    sink.down = true;
    await w.settle(step("j1"), E("BLOCKED", { reason: "BLOCKED: the call said " + KEYVAL + " | unblocks: nothing" }));
    sink.down = false;
    await w.settle(step("j2"), E("FAILED", { exit: 1, reason: "failed with " + KEYVAL }));
    await w.finish();
    const all = JSON.stringify([sink.ok, logs, fs.readFileSync(path.join(p, "db-outbox.jsonl"), "utf8")]);
    ck("writer j: no key value in any row, log line or outbox line", !all.includes(KEYVAL) && logs.length > 0, all.slice(0, 300));
  });

  await safe("writer k: crash", async () => {
    const p = pewp("k"), old = fakeSink({ "run-A": "w1" }); old.down = true;
    const w0 = W.createWriter({ sink: old, pewp: p, run: "run-A", worker: "w1", env: {}, log: () => {} });
    const f = put(p, "cap/page.json", '{"t":1}');
    await w0.settle(step("a1"), E("RUN", { evidence: [f] }));
    const before = W.unsentSteps(p);
    const sink = fakeSink({ "run-B": "w2" }), w1 = W.createWriter({ sink, pewp: p, run: "run-B", worker: "w2", env: {}, log: () => {} });
    await w1.settle(step("a1"), E("RUN", { adopted: true, evidence: [f] }));
    const fin = await w1.finish(), c = sink.ok[0] || { args: {} };
    const lines = fs.readFileSync(path.join(p, "db-outbox.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    ck("writer k: an adopted step with an unsent done call goes out in the new run as done with its documents, never as held", JSON.stringify(before) === JSON.stringify(["a1"]) && sink.ok.length === 1 && c.args.p_run === "run-B" && c.args.p_state === "done" && c.args.p_documents.length === 1 && !c.args.p_skip_reason, JSON.stringify([before, sink.ok]));
    ck("writer k: the old unsent entry is marked closed, not sent, and nothing is left unsent", old.ok.length === 0 && lines.some((x) => x.closed === 1) && fin.exit === 0 && W.unsentSteps(p).length === 0, JSON.stringify([lines.map((x) => Object.keys(x).join("+")), fin, W.unsentSteps(p)]));
  });

  await safe("writer l: crash", async () => {
    const { p, sink, w } = mk("l");
    put(p, "seo-run.json", '{"steps":[]}'); put(p, "position.json", jsonOfSize(250000));
    await w.runDocuments(["seo-run.json", "position.json", "missing.json"]);
    await w.finish();
    const d = sink.ok.filter((c) => c.fn === "run_document").map((c) => [c.args.p_name, c.args.p_kind, c.args.p_body !== undefined && c.args.p_body !== null, c.args.p_storage_path || null]);
    ck("writer l: the run-level files go by run_document named run/<file>, a large one by upload", JSON.stringify(d) === JSON.stringify([["run/seo-run.json", "evidence", true, null], ["run/position.json", "evidence", false, "ws/run-1/run/position.json"]]), JSON.stringify(d));
  });
  // job 9: the "gather missing data" run: adoption is the missing-only rule, held rows carry fresh_until, one line says what would run
  await safe("writer m9: crash", async () => {
    const P = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href);
    const dirM = path.join(tmp, "miss"), day = 86400000, now = Date.now(), fwd = (f) => f.split(path.sep).join("/");
    const mkStep = (id, maxAgeDays) => { const f = fwd(path.join(dirM, id + ".json")); return { id, module: "m", evidence: [f], inputs: [], outputs: [f], maxAgeDays, file: f }; };
    const sOk = mkStep("ok1", 7), sOk2 = mkStep("ok2", null), sOld = mkStep("old1", 7), sMiss = mkStep("miss1", 7), sOffP = mkStep("offp", 7), sOffM = mkStep("offm", 7);
    fs.mkdirSync(dirM, { recursive: true });
    fs.writeFileSync(sOk.file, '{"a":1}'); fs.writeFileSync(sOk2.file, '{"a":2}'); fs.writeFileSync(sOld.file, '{"a":3}');
    const okAt = new Date(now - 2 * day), oldAt = new Date(now - 30 * day);
    fs.utimesSync(sOk.file, okAt, okAt); fs.utimesSync(sOk2.file, okAt, okAt); fs.utimesSync(sOld.file, oldAt, oldAt);
    const steps = [sOk, sOk2, sOld, sMiss, sOffP, sOffM];
    const planRows = new Map([["ok1", { mode: "ON" }], ["ok2", { mode: "ON" }], ["old1", { mode: "ON" }], ["miss1", { mode: "ON" }], ["offp", { mode: "OFF", by: "rule", rule: "site-none" }], ["offm", { mode: "OFF", by: "manager", rule: null }]]);
    const isHeld = (s) => P.adoptStep(s, { vars: {} }).ok;
    const L = (o) => W.wouldRunLine({ steps, planRows, isHeld, ...o });
    ck("writer m9 (a): without --fresh the line counts exactly the missing and too-old steps; the rest are held", L({}).line === "would run: 2 steps; held: 2", JSON.stringify(L({})));
    ck("writer m9 (b): --fresh runs every step that is ON", L({ fresh: true }).line === "would run: 4 steps; held: 0", JSON.stringify(L({ fresh: true })));
    ck("writer m9 (c): a part OFF by position is not in would-run", W.wouldRunLine({ steps: [sMiss, sOffP], planRows, isHeld }).line === "would run: 1 steps; held: 0", JSON.stringify(W.wouldRunLine({ steps: [sMiss, sOffP], planRows, isHeld })));
    ck("writer m9 (c): a part the manager turned OFF is not in would-run", W.wouldRunLine({ steps: [sMiss, sOffM], planRows, isHeld }).line === "would run: 1 steps; held: 0", JSON.stringify(W.wouldRunLine({ steps: [sMiss, sOffM], planRows, isHeld })));
    // the rows the runner would send: adopted steps as held, the others as done
    const { sink, w } = mk("m9");
    const ent = (s) => { const ev = P.adoptStep(s, { vars: {} }); return ev.ok ? E("RUN", { adopted: true, evidence: [s.file], evidenceAt: ev.at, startedAt: undefined, endedAt: ev.adoptedAt }) : E("RUN", { evidence: [], endedAt: new Date(now).toISOString() }); };
    for (const s of [sOk, sOk2, sOld, sMiss]) await w.settle(step(s.id, s.maxAgeDays), ent(s));
    const by = (id) => (sink.ok.find((c) => c.step === id) || { args: {} }).args;
    ck("writer m9 (a): the held steps go as skipped, held, with '[]'; the missing and too-old steps go as done", ["ok1", "ok2"].every((id) => by(id).p_state === "skipped" && by(id).p_skip_reason === "held" && Array.isArray(by(id).p_documents) && by(id).p_documents.length === 0) && by("old1").p_state === "done" && by("miss1").p_state === "done", JSON.stringify(stateOf(sink)));
    ck("writer m9 (a): p_fresh_until is the evidence time plus maxAgeDays; null for a step with no limit", by("ok1").p_fresh_until === new Date(okAt.getTime() + 7 * day).toISOString() && by("miss1").p_fresh_until === new Date(now + 7 * day).toISOString() && by("ok2").p_fresh_until === null, JSON.stringify([by("ok1").p_fresh_until, by("miss1").p_fresh_until, by("ok2").p_fresh_until]));
    {   // (d) a step dated by its own field: the fresh-until is that date plus maxAgeDays, not the file's mtime
      const NOWD = Date.parse("2026-12-07T12:00:00.000Z"), fD = fwd(path.join(dirM, "dated.json"));
      fs.writeFileSync(fD, JSON.stringify({ askedAt: "2026-11-25T12:00:00.000Z" })); fs.utimesSync(fD, new Date(NOWD), new Date(NOWD));
      const sD = { id: "dated", module: "m", evidence: [fD], inputs: [], outputs: [fD], maxAgeDays: 30, datedBy: "askedAt" }, evD = P.adoptStep(sD, { vars: {}, now: NOWD });
      const kd = mk("m9d"); await kd.w.settle(step("dated", 30), E("RUN", { adopted: true, evidence: [fD], evidenceAt: evD.at }));
      const ad = (kd.sink.ok.find((c) => c.step === "dated") || { args: {} }).args;
      ck("writer m9 (d): a step dated by its own askedAt (mtime now) is fresh until that date plus maxAgeDays: 2026-12-25T12:00:00.000Z", evD.ok === true && ad.p_fresh_until === "2026-12-25T12:00:00.000Z", JSON.stringify([evD, ad.p_fresh_until]));
    }
    // R1: a step the folder's log already holds (kept: "already done") is not run now: held in a new run; nothing again in the same run id; rule k wins
    {
      const k = mk("m9k"), ev = put(k.p, "ws/k1.json", "{}");
      await k.w.settle(step("k1", 7), E("RUN", { kept: true, evidence: [ev], evidenceAt: new Date(now - day).toISOString() }));
      const a = (k.sink.ok.find((c) => c.step === "k1") || { args: {} }).args;
      ck("writer m9 (R1): a kept step in a new run is held, with '[]' and p_fresh_until", a.p_state === "skipped" && a.p_skip_reason === "held" && Array.isArray(a.p_documents) && a.p_documents.length === 0 && a.p_fresh_until === new Date(now - day + 7 * day).toISOString(), JSON.stringify(a));
      const r = mk("m9r", { run: "run-same", sink: fakeSink({ "run-same": "w1" }) }), ev2 = put(r.p, "ws/r1.json", "{}");
      await r.w.settle(step("r1", 7), E("RUN", { evidence: [ev2] }));
      const n1 = r.sink.ok.length;
      const w2 = W.createWriter({ sink: r.sink, pewp: r.p, run: "run-same", worker: "w1", env: {}, log: () => {} });
      await w2.settle(step("r1", 7), E("RUN", { kept: true, evidence: [ev2] }));
      ck("writer m9 (R1): a kept step in the same run id, already sent as done, sends nothing again", n1 === 1 && r.sink.ok.length === 1, JSON.stringify(stateOf(r.sink)));
      const u = mk("m9u", { sink: { call: async () => { throw new Error("down"); } } }), ev3 = put(u.p, "ws/u1.json", "{}");
      await u.w.settle(step("u1", 7), E("RUN", { evidence: [ev3] }));
      const sk2 = fakeSink({ "run-2": "w1" }), u2 = W.createWriter({ sink: sk2, pewp: u.p, run: "run-2", worker: "w1", env: {}, log: () => {} });
      await u2.settle(step("u1", 7), E("RUN", { kept: true, evidence: [ev3] }));
      ck("writer m9 (R2 line): kept steps count as held", W.wouldRunLine({ steps: [sOk, sMiss], planRows, isHeld: (s) => s.id === "ok1" }).line === "would run: 1 steps; held: 1", "line");
      const ku = (sk2.ok.find((c) => c.step === "u1") || { args: {} }).args;
      ck("writer m9 (R1 k): a kept step with an unsent done call goes done with its documents, not held", ku.p_state === "done" && ku.p_documents.length === 1, JSON.stringify(ku));
    }
    // (d) nothing due: every ON step held, the run ends done
    const nd = mk("m9d"), due = [sOk, sOk2, sOffP];
    const line = W.wouldRunLine({ steps: due, planRows, isHeld }).line;
    for (const s of [sOk, sOk2]) await nd.w.settle(step(s.id, s.maxAgeDays), ent(s));
    await nd.w.settle(step("offp", 7), E("SKIPPED", { rule: "site-none", line: "SKIPPED: the client has no site" }));
    const fin = await nd.w.finish();
    ck("writer m9 (d): nothing due gives the line with 0 to run, every ON step held, and the run ends with exit 0", line === "would run: 0 steps; held: 2" && fin.exit === 0 && nd.sink.ok.filter((c) => c.args.p_skip_reason === "held").length === 2 && nd.sink.ok.every((c) => c.args.p_state === "skipped"), JSON.stringify([line, fin, stateOf(nd.sink)]));
  });
  // job 10b: the WRITER through the REAL makeRunSink (spawn and fetch injected): the SQL, the storage URL once, and every p_ name is a parameter in migration 58
  await safe("writer n: crash", async () => {
    const { makeRunSink } = await import(pathToFileURL(path.resolve(HERE, "../../../tools/omnikom-cli/lib/run-sink.mjs")).href);
    const RUN = "33333333-3333-4333-8333-333333333333", sqls = [], urls = [];
    const spawn = (c, a, o) => { sqls.push(String((o && o.input) || "")); return { status: 0, stdout: '[{"v":null}]\n', stderr: "" }; };
    const fetchF = async (url) => { urls.push(url); return { ok: true, status: 200, text: async () => "{}" }; };
    const env = { STAGING_DB_URL: "postgres://u:pw@db.staging.test:5432/postgres", STAGING_SUPABASE_REF: "abcdref", STAGING_SUPABASE_SECRET_KEY: KEYVAL };
    const sink = makeRunSink({ env, spawn, fetch: fetchF, runId: RUN, workspaceId: WS_KNOWN, worker: "w1" });
    const { p, w } = mk("n", { sink, run: RUN });
    const small = put(p, "j/small.json", '{"a":1}'), large = put(p, "j/large.json", jsonOfSize(250000));
    await w.settle(step("n1"), E("RUN", { evidence: [small, large] }));
    await w.settle(step("n2"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the menu page", inputs: [], outputs: [], evidence: [] } }));
    put(p, "seo-run.json", '{"steps":[]}'); await w.runDocuments(["seo-run.json"]);
    const fin = await w.finish(), q0 = sqls[0] || "", want = WS_KNOWN + "/" + RUN + "/n1/j/large.json";
    ck("writer n: a done step with a small and a large document gives select service.run_step(p_run => <run>, ...) and ONE storage URL with <ws>/<run>/<name> once", q0.includes("select service.run_step(p_run => '" + RUN + "'::uuid") && urls.length === 1 && urls[0] === "https://abcdref.supabase.co/storage/v1/object/audit/" + want && urls[0].split(WS_KNOWN).length === 2 && urls[0].split(RUN).length === 2 && q0.split(want).length === 2 && fin.exit === 0, JSON.stringify([q0.slice(0, 200), urls, fin]));
    ck("writer n: the run_wait and the run-level run_document went through the same sink", sqls.some((q) => /select service\.run_wait\(/.test(q)) && sqls.some((q) => /select service\.run_document\(/.test(q)), JSON.stringify(sqls.map((q) => q.slice(0, 40))));
    const bad = nameProblems(sqls);
    ck("writer n: every p_ name the writer sends is a parameter of its function in migration 58, and a function missing from the file fails", bad.length === 0, JSON.stringify(bad));
  });
  // job 7d review: the Claude-wait through the REAL makeRunSink (psql stubbed)
  await safe("writer n2: crash", async () => {
    const { makeRunSink } = await import(pathToFileURL(path.resolve(HERE, "../../../tools/omnikom-cli/lib/run-sink.mjs")).href);
    const RUN = "44444444-4444-4444-8444-444444444444", sqls = [];
    const spawn = (c, a, o) => { sqls.push(String((o && o.input) || "")); return { status: 0, stdout: '[{"v":null}]\n', stderr: "" }; };
    const fetchF = async () => ({ ok: true, status: 200, text: async () => "{}" });
    const env = { STAGING_DB_URL: "postgres://u:pw@db.staging.test:5432/postgres", STAGING_SUPABASE_REF: "abcdref", STAGING_SUPABASE_SECRET_KEY: KEYVAL };
    const sink = makeRunSink({ env, spawn, fetch: fetchF, runId: RUN, workspaceId: WS_KNOWN, worker: "w1" });
    const { w } = mk("n2", { sink, run: RUN });
    await w.settle(step("n2a"), E("RUN"));
    await w.settle(step("n2b"), E("WAITING", { waiting: { who: ["a Claude session"], brief: "write the plan", inputs: [], outputs: [], evidence: [] } }));
    const fin = await w.finish(), calls = sqls.flatMap((q) => q.split(/;\s*\n?/)).filter((q) => /service\.run_(step|wait|end)\(/.test(q));
    const last = calls[calls.length - 1] || "", m = /p_need => '((?:[^']|'')*)'/.exec(last), need = m ? m[1] : "";
    ck("writer n2: a Claude step left waiting ends with the real sink's run_wait, reason 'Claude step <step>: ' of 3 to 300 characters", /service\.run_wait\(/.test(last) && need.startsWith("Claude step n2b: ") && need.length >= 3 && need.length <= 300 && !/run_(step|end)\(.*waiting_claude/.test(last) && fin.exit === 0, JSON.stringify([last.slice(0, 300), fin]));
  });
  // J1-FAMILY-ROWS cases (a) to (e): the 14 family rows and the client score go to run_families once, before run_wait
  const FAMS = ["demand","trends","serp","bing","maps","competitors","reviews","ai","ads","index","social","speed","authority","site-phrases"], KEYS16 = ["family", "n", "state", "score", "have", "of", "missing", "needs", "fixedBy", "reading", "example", "note", "source", "short", "detail", "read_on"];
  const famRun = async (n, opt = {}, waiting = false) => {
    const m = mk(n, { sink: fakeSink({ "run-1": "w1" }, opt) });
    put(m.p, "research/serp.json", JSON.stringify({ captures: [{ query: "Harbour Bakery near me " + "x".repeat(227), location: { localized: true } }] }));
    await m.w.settle(step("f1"), E("RUN"));
    if (waiting) await m.w.settle(step("f2"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the menu page", inputs: [], outputs: [], evidence: [] } }));
    const fin = await m.w.finish();
    return { ...m, fin, fam: m.sink.ok.filter((c) => c.fn === "run_families"), tried: m.sink.attempts.filter((c) => c.fn === "run_families").length };
  };
  await safe("writer fam: crash", async () => {
    const r = await famRun("fam1", {}, true), seq = r.sink.ok.map((c) => c.fn);
    ck("writer fam (a): a run end sends ONE run_families, after the run steps and before the one run_wait", r.fam.length === 1 && JSON.stringify(seq) === JSON.stringify(["run_step", "run_step", "run_families", "run_wait"]) && r.sink.refused.length === 0, JSON.stringify([seq, r.sink.refused]));
    const a = (r.fam[0] || { args: {} }).args, rows = a.p_rows || [];
    ck("writer fam (b): 14 rows, each with only the 16 keys, no perService or got key", rows.length === 14 && JSON.stringify(rows.map((x) => x.family).sort()) === JSON.stringify([...FAMS].sort()) && rows.every((x) => Object.keys(x).every((k) => KEYS16.includes(k))) && !JSON.stringify(rows).includes("perService"), JSON.stringify(rows.map((x) => Object.keys(x)).slice(0, 2)));
    const serp = rows.find((x) => x.family === "serp") || {};
    ck("writer fam (b): an example of 250 characters goes out as 200", typeof serp.example === "string" && serp.example.length === 200, String((serp.example || "").length));
    const fb = (a.p_client || {}).firstBreak;
    ck("writer fam (c): firstBreak is a family id or null, never the sentence", fb === null || FAMS.includes(fb), JSON.stringify(a.p_client));
    ck("writer fam (e): no row value appears in a log line", !r.logs.join("\n").includes("Harbour Bakery"), r.logs.join("\n").slice(0, 300));
  });
  await safe("writer fam d: crash", async () => {
    const famKept = (r) => { const L = fs.readFileSync(path.join(r.p, "db-outbox.jsonl"), "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x)), acked = new Set(L.filter((x) => x.ack !== undefined || x.closed !== undefined).map((x) => x.ack ?? x.closed)); return L.filter((x) => x.fn === "run_families" && !acked.has(x.seq)).length; };   // a kept run_families would be resent by the next run
    const d1 = await famRun("fam-d1", { famErr: "I-ANSWER families: A family is sent twice." });
    ck("writer fam (d1): a refused run_families is ONE line with the error code only, not resent, exit 0", d1.logs.filter((l) => /DB FAMILIES/.test(l)).join("|") === "DB FAMILIES: not written (I-ANSWER)" && d1.tried === 1 && d1.fin.exit === 0 && d1.fin.line === null && !/DB OUTBOX/.test(d1.logs.join("\n")) && famKept(d1) === 0, JSON.stringify([d1.logs, d1.tried, d1.fin, famKept(d1)]));
    const d2 = await famRun("fam-d2", { famErr: "function service.run_families(uuid, text, jsonb, jsonb) does not exist" });
    ck("writer fam (d2): a function missing on the database is the same: one line, exit 0, not resent", d2.logs.filter((l) => /^DB FAMILIES: not written \(.+\)$/.test(l)).length === 1 && d2.tried === 1 && d2.fin.exit === 0 && d2.fin.line === null && famKept(d2) === 0, JSON.stringify([d2.logs, d2.tried, d2.fin, famKept(d2)]));
    const d3 = await famRun("fam-d3", { famDown: true }), out = fs.readFileSync(path.join(d3.p, "db-outbox.jsonl"), "utf8");
    ck("writer fam (d3): a lost connection keeps run_families in the outbox, outside the exit; the other calls are sent", d3.fam.length === 0 && /"fn":"run_families"/.test(out) && d3.sink.ok.some((c) => c.fn === "run_step") && d3.fin.exit === 0 && !/DB FAMILIES/.test(d3.logs.join("\n")), JSON.stringify([d3.fin, d3.logs]));
  });
  // WRITER-SKIP-REASON rows s1 to s10: a script's own skip reaches the board as 'script'; a refused call is recorded and passed over; a stop still stops; a resumed run is never put back to waiting
  const boxOf = (p) => fs.readFileSync(path.join(p, "db-outbox.jsonl"), "utf8").split("\n").filter(Boolean).map((x) => JSON.parse(x));
  const stepArgs = (sink, id) => (sink.ok.find((c) => c.fn === "run_step" && c.step === id) || { args: {} }).args;
  await safe("writer s1-s5: crash", async () => {
    const { p, sink, w, logs } = mk("s1", { env: { TEST_API_KEY: KEYVAL } });
    await w.settle(step("k1"), E("SKIPPED", { skippedBy: "script", line: "SKIPPED: no US exit" }));
    await w.settle(step("k2"), E("SKIPPED", { exit: 4, line: "SKIPPED: no US exit" }));
    await w.settle(step("k3"), E("SKIPPED", { rule: "not-local", exit: 0, line: "SKIPPED: not local" }));
    await w.settle(step("k3b"), E("SKIPPED", { rule: "not-local", exit: 4, skippedBy: "script", line: "SKIPPED: not local" }));
    ck("writer s1: a step its own script skipped is skip_reason script", stepArgs(sink, "k1").p_skip_reason === "script" && stepArgs(sink, "k1").p_state === "skipped", JSON.stringify(stepArgs(sink, "k1")));
    ck("writer s2: an old entry (SKIPPED, exit 4, no rule, no skippedBy) is script", stepArgs(sink, "k2").p_skip_reason === "script", JSON.stringify(stepArgs(sink, "k2")));
    ck("writer s3: a rule keeps its own reason, never script (exit 0, and exit 4 with skippedBy)", stepArgs(sink, "k3").p_skip_reason === "not-local" && stepArgs(sink, "k3b").p_skip_reason === "not-local", JSON.stringify([stepArgs(sink, "k3"), stepArgs(sink, "k3b")]));
    await w.settle(step("k4"), E("SKIPPED", { exit: 0, line: "SKIPPED: unknown" }));
    const fin4 = await w.finish(), ref4 = boxOf(p).filter((x) => x.refused === null);
    ck("writer s4: a skip with no rule, no skippedBy and exit 0 is refused: {refused: null}, nothing sent, finish says DB REFUSED: 1", ref4.length === 1 && ref4[0].step === "k4" && /no reason/.test(ref4[0].error || "") && !sink.attempts.some((c) => c.step === "k4") && /DB REFUSED: 1 calls \(k4\)/.test(fin4.line || "") && fin4.exit === 1 && logs.some((l) => /DB REFUSED: 1/.test(l)), JSON.stringify([ref4, fin4, logs]));
    const n4 = mk("s4b");
    await n4.w.settle(step("k5"), E("SKIPPED", { passesOn: true, line: "SKIPPED: nothing to work on, authority was skipped" }));
    await n4.w.settle(step("k6"), E("SKIPPED"));
    const fin6 = await n4.w.finish(), a5 = stepArgs(n4.sink, "k5"), a6 = stepArgs(n4.sink, "k6");
    ck("writer s4b: a skip no script made (no rule, no skippedBy, no exit) is sent skipped, with its own line", a5.p_state === "skipped" && a5.p_skip_reason === "nothing-to-work-on" && a5.p_detail === "SKIPPED: nothing to work on, authority was skipped" && fin6.exit === 0, JSON.stringify([a5, fin6]));
    ck("writer s4b: with no line the row says skipped: nothing to work on", a6.p_skip_reason === "nothing-to-work-on" && a6.p_detail === "skipped: nothing to work on", JSON.stringify(a6));
    const m5 = mk("s5", { env: { TEST_API_KEY: KEYVAL } });
    await m5.w.settle(step("c1"), E("SKIPPED", { skippedBy: "script", line: "SKIPPED: " + "a".repeat(481) + KEYVAL + "b".repeat(1400) }));
    const d5 = String(stepArgs(m5.sink, "c1").p_detail), raw5 = fs.readFileSync(path.join(m5.p, "db-outbox.jsonl"), "utf8");
    ck("writer s5: a 2000-character detail is stored as 500 code points ending ' [cut]', and holds no part of the key", Array.from(d5).length === 500 && d5.endsWith(" [cut]") && !d5.includes("sbp_") && !raw5.includes("sbp_"), JSON.stringify([Array.from(d5).length, d5.slice(-20), d5.includes("sbp_")]));
  });
  await safe("writer s6-s9: crash", async () => {
    const mkr = (n, opt) => mk(n, { sink: fakeSink({ "run-1": "w1" }, opt) });
    const a = mkr("s6", { refuseStep: "r1" });
    await a.w.settle(step("r0"), E("RUN"));
    await a.w.settle(step("r1"), E("BLOCKED", { reason: "BLOCKED: x | unblocks: y" }));
    await a.w.settle(step("r2"), E("RUN"));
    const fa = await a.w.finish(), ra = boxOf(a.p).filter((x) => x.refused !== undefined && x.refused !== null);
    ck("writer s6: a refused call is passed over, the next call is sent, the exit is 1 and the line names the step", JSON.stringify(stateOf(a.sink)) === JSON.stringify(["r0:done", "r2:done"]) && fa.exit === 1 && /DB REFUSED: 1 calls \(r1\)/.test(fa.line || "") && !/DB OUTBOX/.test(fa.line || "") && a.logs.some((l) => /^DB: step r1 refused \(I-ANSWER\)$/.test(l)), JSON.stringify([stateOf(a.sink), fa, a.logs]));
    ck("writer s6: {refused: seq, error} keeps the error's first line only (no DETAIL line)", ra.length === 1 && /^I-ANSWER step: refused for the test$/.test(ra[0].error || "") && !fs.readFileSync(path.join(a.p, "db-outbox.jsonl"), "utf8").includes("MARKERWORD"), JSON.stringify(ra));
    const b = mk("s6", { sink: a.sink }), before = a.sink.attempts.filter((c) => c.step === "r1").length;
    await b.w.settle(step("r1"), E("RUN", { kept: true }));
    const fb = await b.w.finish();
    ck("writer s7: a resume sends no {refused} call again and writes no held row for it", a.sink.attempts.filter((c) => c.step === "r1").length === before && boxOf(a.p).filter((x) => x.fn === "run_step" && x.step === "r1").length === 1 && fb.exit === 1, JSON.stringify([before, a.sink.attempts, fb]));
    const c = mkr("s8", {}); c.sink.down = true;
    await c.w.settle(step("t1"), E("RUN")); await c.w.settle(step("t2"), E("RUN"));
    const sc = boxOf(c.p).filter((x) => x.stopped !== undefined), fc = await c.w.finish();
    ck("writer s8: a stop writes {stopped}, the flush ends (no later call tried), the error holds no key", sc.length >= 1 && sc.every((x) => x.refused === undefined && typeof x.error === "string") && c.sink.ok.length === 0 && fc.exit === 1 && /DB OUTBOX: 2 calls not sent/.test(fc.line || ""), JSON.stringify([sc, fc]));
    c.sink.down = false;
    const c2 = mk("s8", { sink: c.sink }); await c2.w.finish();
    ck("writer s8: a resume sends the stopped calls again", JSON.stringify(stateOf(c.sink)) === JSON.stringify(["t1:done", "t2:done"]), JSON.stringify(stateOf(c.sink)));
    const pl = mkr("s9p", {});
    const planBytes = '{"pages":["home","menu"]}', planFile = put(pl.p, "plan/digest.json", planBytes);
    await pl.w.settle(step("approve-plan"), E("WAITING", { waiting: { who: ["a person"], brief: "Read the page plan", inputs: [], outputs: [], evidence: [] } })); await pl.w.finish();
    const seqP = pl.sink.ok.map((x) => x.fn), planDoc = pl.sink.ok.find((x) => x.fn === "run_document" && x.args.p_kind === "approval-plan");
    ck("writer s9p: approve-plan sends plan/digest.json as approval-plan with its sha256, before run_wait", !!planDoc && planDoc.args.p_name === "plan/digest.json" && planDoc.args.p_sha256 === sha(fs.readFileSync(planFile)) && seqP.lastIndexOf("run_document") < seqP.indexOf("run_wait"), JSON.stringify([seqP, planDoc && [planDoc.args.p_kind, planDoc.args.p_name]]));
    const d = mkr("s9", { refuseStep: "approve-business" });
    put(d.p, APPROVAL_FILE.business, '{"approved":false}');
    await d.w.settle(step("approve-business"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the business facts", inputs: [], outputs: [], evidence: [] } }));
    const fd = await d.w.finish(), box9 = boxOf(d.p), waitCall = box9.find((x) => x.fn === "run_wait");
    ck("writer s9: the refused step's run_wait is recorded refused once, and its approval document is stored", waitCall && box9.filter((x) => x.refused === waitCall.seq).length === 1 && !d.sink.ok.some((x) => x.fn === "run_wait") && d.sink.ok.some((x) => x.fn === "run_document" && x.args.p_kind === "approval-business") && fd.exit === 1, JSON.stringify([box9.map((x) => Object.keys(x)[0] + ":" + (x.fn || x.step || "")), d.sink.ok.map((x) => x.fn), fd]));
  });
  await safe("writer pd: crash", async () => {   // PLAN-DOCS: every file a person signs from goes out as a signed-input run document with its sha256, before the one run_wait
    const waitEntry = (inputs, brief = "Read the files and sign") => E("WAITING", { waiting: { who: ["a person"], brief, inputs, outputs: [], evidence: [] } });
    const docsOf = (sink, kind) => sink.ok.filter((c) => c.fn === "run_document" && c.args.p_kind === kind);
    const a = mk("pd1");
    const sm = put(a.p, "plan/sitemap.json", '{"pages":["home","menu"]}'), tg = put(a.p, "approved/targets.json", '{"targets":["bakery"]}');
    await a.w.settle(step("approve-business"), waitEntry([sm, tg])); await a.w.finish();
    const si = docsOf(a.sink, "signed-input"), seq = a.sink.ok.map((c) => c.fn), lastDoc = seq.lastIndexOf("run_document"), wait = seq.indexOf("run_wait");
    ck("writer pd (1): approve-business sends both inputs as signed-input, named by their path in the run folder, each with its raw-bytes sha256, before run_wait",
      si.length === 2 && si[0].args.p_name === "plan/sitemap.json" && si[1].args.p_name === "approved/targets.json" && si[0].args.p_sha256 === sha(fs.readFileSync(sm)) && si[1].args.p_sha256 === sha(fs.readFileSync(tg)) && wait > lastDoc && lastDoc >= 0, JSON.stringify([si.map((c) => [c.args.p_name, c.args.p_sha256]), seq]));
    const b = mk("pd2");
    put(b.p, APPROVAL_FILE.seeds, '{"seeds":["fresh bread"]}');
    await b.w.settle(step("approve-seeds"), waitEntry(["research/seeds.json"])); await b.w.finish();
    const bi = docsOf(b.sink, "signed-input"), ba = docsOf(b.sink, "approval-seeds");
    ck("writer pd (2): approve-seeds sends research/seeds.json as signed-input (a name relative to the run folder) beside its approval file", bi.length === 1 && bi[0].args.p_name === "research/seeds.json" && ba.length === 1 && bi[0].args.p_sha256 === ba[0].args.p_sha256, JSON.stringify([bi, ba]));
    const c = mk("pd3");
    const only = put(c.p, "plan/sitemap.json", '{"pages":[]}');
    await c.w.settle(step("approve-business"), waitEntry([only, "approved/targets.json"])); await c.w.finish();
    const cs = c.sink.ok.find((x) => x.fn === "run_step" && x.step === "approve-business");
    ck("writer pd (3): a missing input is named in the step detail, the others still go", cs && /signed input missing: approved\/targets\.json/.test(cs.args.p_detail) && docsOf(c.sink, "signed-input").length === 1, JSON.stringify([cs && cs.args.p_detail, c.sink.ok.map((x) => x.fn)]));
    const d = mk("pd4"), many = [];
    for (let i = 0; i < W.LIMITS.docs + 5; i++) many.push(put(d.p, "plan/p" + i + ".json", '{"i":' + i + "}"));
    await d.w.settle(step("approve-business"), waitEntry(many)); await d.w.finish();
    ck("writer pd (4): no cap applies to signed inputs", docsOf(d.sink, "signed-input").length === W.LIMITS.docs + 5, String(docsOf(d.sink, "signed-input").length));
    const f = mk("pd5");
    const sheet = put(f.p, "plan/sitemap.json", '{"pages":[]}');
    await f.w.settle(step("p1"), waitEntry([sheet, "approved/targets.json"], "Check the menu page")); await f.w.finish();
    const fs5 = f.sink.ok.find((x) => x.fn === "run_step" && x.step === "p1");
    ck("writer pd (5): a person-wait that is not an approval stage sends no signed-input, and no missing-input note", docsOf(f.sink, "signed-input").length === 0 && f.sink.ok.some((x) => x.fn === "run_wait") && !!fs5 && !/signed input missing/.test(fs5.args.p_detail || ""), JSON.stringify([f.sink.ok.map((x) => x.fn), fs5 && fs5.args.p_detail]));
  });
  // AUDIT-7AM: the runner's signals.json (every axis: state, count, date, source, reason, step) goes to the client page as one run document of kind "signals"
  await safe("writer sg: crash", async () => {
    const a = mk("sg1"), sent = () => a.sink.ok.filter((c) => c.fn === "run_document" && c.args.p_kind === "signals");
    await a.w.settle(step("s1"), E("RUN"));
    const noFile = sent().length;
    put(a.p, "signals.json", '{"at":"2026-12-23T01:00:00.000Z","axes":[{"axis":"ads","state":"missing","count":0}]}');
    await a.w.settle(step("s2"), E("RUN"));
    await a.w.settle(step("s3"), E("RUN"));
    const unchanged = sent().length;
    put(a.p, "signals.json", '{"at":"2026-12-23T02:00:00.000Z","axes":[{"axis":"ads","state":"gathered","count":3}]}');
    await a.w.settle(step("s4"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the hours", inputs: [], outputs: [], evidence: [] } }));
    const changed = sent().length;
    put(a.p, "signals.json", '{"at":"2026-12-23T03:00:00.000Z","axes":[{"axis":"ads","state":"gathered","count":4}]}');   // the runner writes it at the end of the run
    const f = await a.w.finish(), fns = a.sink.ok.map((c) => c.fn), last = sent()[sent().length - 1] || { args: {} };
    ck("writer sg (1): with no signals.json nothing of that kind is sent", noFile === 0, String(noFile));
    ck("writer sg (2): signals.json goes as one document of kind signals, body as written, sent once while unchanged", unchanged === 1 && sent()[0].args.p_name === "run/signals.json" && sent()[0].args.p_body?.axes?.[0]?.axis === "ads", JSON.stringify(sent().map((c) => [c.args.p_name, c.args.p_body])));
    ck("writer sg (3): a changed file is sent again, and the last one at the end before run_wait", changed === 2 && sent().length === 3 && last.args.p_body?.axes?.[0]?.count === 4 && fns.lastIndexOf("run_document") < fns.indexOf("run_wait") && f.exit === 0 && a.sink.refused.length === 0, JSON.stringify([changed, sent().length, fns, f]));
  });
  await safe("writer s10: crash", async () => {
    const sink = fakeSink(), down = mk("s10", { sink }); sink.down = true;
    await down.w.settle(step("p1"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the menu page", inputs: [], outputs: [], evidence: [] } }));
    await down.w.finish();
    const oldWait = boxOf(down.p).find((x) => x.fn === "run_wait");
    sink.down = false;
    const again = mk("s10", { sink });
    await again.w.settle(step("p2"), E("RUN")); await again.w.finish();
    ck("writer s10: a run_wait of another take is closed and not sent; the run_step before it is sent", !!oldWait && boxOf(down.p).some((x) => x.closed === oldWait.seq) && !sink.ok.some((x) => x.fn === "run_wait") && sink.ok.some((x) => x.step === "p1" && x.fn === "run_step"), JSON.stringify([oldWait, sink.ok.map((x) => x.fn + ":" + x.step)]));
    const third = mk("s10", { sink });
    await third.w.settle(step("p3"), E("WAITING", { waiting: { who: ["a person"], brief: "Check the hours", inputs: [], outputs: [], evidence: [] } })); await third.w.finish();
    const waits10 = sink.ok.filter((x) => x.fn === "run_wait");
    ck("writer s10: a run_wait of this take is sent (once, for its own step)", waits10.length === 1 && waits10[0].step === "p3", JSON.stringify(waits10.map((x) => x.step)));
  });
  return results;
}

const MUTANTS = [
  { name: "writer: signals.json never read", patches: [{ file: "lib-run-writer.mjs", from: "if (!fs.existsSync(abs)) return;   // no signals.json", to: "return;" }], expect: [/^writer sg \(2\)/] },
  { name: "writer: signals.json not sent at the end", patches: [{ file: "lib-run-writer.mjs", from: "await signalsDocument();   // before run_wait", to: "// before run_wait" }], expect: [/^writer sg \(3\)/] },
  { name: "writer: an unchanged signals.json sent again", patches: [{ file: "lib-run-writer.mjs", from: "if (!d || d.sha256 === signalsSent) return;", to: "if (!d) return;" }], expect: [/^writer sg \(2\)/] },
  { name: "families: the call is not sent", patches: [{ file: "lib-run-writer.mjs", from: 'enqueueCall("run_families"', to: 'void ("run_families"' }], expect: [/^writer fam \(a\)/] },
  { name: "families: sent after run_wait", patches: [{ file: "lib-family-rows.mjs", from: "export const SEND_BEFORE_WAIT = true;", to: "export const SEND_BEFORE_WAIT = false;" }], expect: [/^writer fam \(a\)/] },
  { name: "families: the whole got sent on the row", patches: [{ file: "lib-family-rows.mjs", from: "const row = { family: r.id,", to: "const row = { got: r.got, family: r.id," }], expect: [/^writer fam \(b\): 14 rows/] },
  { name: "families: example not cut to 200", patches: [{ file: "lib-family-rows.mjs", from: "example: cut(r.got && r.got.example, CAP.example)", to: "example: r.got && r.got.example" }], expect: [/^writer fam \(b\): an example/] },
  { name: "families: firstBreak is the sentence", patches: [{ file: "lib-family-rows.mjs", from: "firstBreak: breakId(cov.rows)", to: "firstBreak: String(rows.length) + \" families\"" }], expect: [/^writer fam \(c\)/] },
  { name: "families: a refused call kept and counted", patches: [{ file: "lib-run-writer.mjs", from: 'fs.appendFileSync(file, JSON.stringify({ ack: e.seq }) + "\\n"); say("DB FAMILIES: not written (" + code + ")"); continue;', to: 'say("DB FAMILIES: not written (" + code + ")"); continue;' }], expect: [/^writer fam \(d1\)/, /^writer fam \(d2\)/] },
  { name: "families: the refusal line loses its words", patches: [{ file: "lib-run-writer.mjs", from: 'say("DB FAMILIES: not written (" + code + ")"); continue;', to: 'say("DB OUTBOX: not written (" + code + ")"); continue;' }], expect: [/^writer fam \(d1\)/, /^writer fam \(d2\)/] },
  { name: "families: a missing function not acked", patches: [{ file: "lib-run-writer.mjs", from: 'does not exist|could not find', to: 'never-matches-x' }], expect: [/^writer fam \(d2\)/] },
  { name: "families: a lost connection acked as sent", patches: [{ file: "lib-run-writer.mjs", from: "const FAMILIES_KEEP_ON_CONNECTION = true;", to: "const FAMILIES_KEEP_ON_CONNECTION = false;" }], expect: [/^writer fam \(d3\)/] },
  { name: "families: a row value in a log line", patches: [{ file: "lib-run-writer.mjs", from: 'say("DB FAMILIES: not written (" + code + ")")', to: 'say("DB FAMILIES: not written (" + err.message + ")")' }], expect: [/^writer fam \(d1\)/] },
  { name: "writer: an argument the function does not have", patches: [{ file: "lib-run-writer.mjs", from: "p_detail: detail, p_fresh_until", to: "p_detail: detail, p_note: null, p_fresh_until" }], expect: [/^writer n: every p_ name/] },
  { name: "writer: settle without the call", patches: [{ file: "lib-run-writer.mjs", from: "enqueueCall(\"run_step\", step.id, row.state,", to: "void (\"run_step\", step.id, row.state," }], expect: [/^writer a: one call/] },
  { name: "writer: WAITING mapped to failed", patches: [{ file: "lib-run-writer.mjs", from: "const person = who.length === 0 || who.some((w) => /person|owner/i.test(w));", to: "const person = false; if (!person) { row.state = \"failed\"; row.detail = \"waiting\"; return row; }" }], expect: [/^writer b: person steps/] },
  { name: "writer: playbook step not waiting_claude", patches: [{ file: "lib-run-writer.mjs", from: "row.state = \"waiting_claude\"; row.detail = brief || null;", to: "row.state = \"failed\"; row.detail = brief || \"x\";" }], expect: [/^writer c/] },
  { name: "writer: documents sent with a skipped step", patches: [{ file: "lib-run-writer.mjs", from: "case \"SKIPPED\": row.state = \"skipped\";", to: "case \"SKIPPED\": row.docs = true; row.state = \"skipped\";" }], expect: [/^writer d/] },
  { name: "writer: a body over 200000 bytes sent inline", patches: [{ file: "lib-run-writer.mjs", from: "if (bytes.length <= LIMITS.body) {", to: "if (bytes.length <= 300000) {" }], expect: [/^writer e: a 250000/] },
  { name: "writer: more than 200 documents in one call", patches: [{ file: "lib-run-writer.mjs", from: "if (all.length > LIMITS.docs) {", to: "if (all.length > 100000) {" }], expect: [/^writer f/] },
  { name: "writer: a document name without its step", patches: [{ file: "lib-run-writer.mjs", from: "const name = stepId + \"/\" + docName(pewp, abs)", to: "const name = docName(pewp, abs)" }], expect: [/^writer a: a document name/] },
  { name: "outbox: skips ahead past a failed call", patches: [{ file: "lib-run-writer.mjs", from: "BROKEN_LINE.test(msgOf(err))); return false; }", to: "BROKEN_LINE.test(msgOf(err))); continue; }" }], expect: [/^writer h: the sink fails/] },
  { name: "outbox: a duplicate send", patches: [{ file: "lib-run-writer.mjs", from: "return false; }\n      fs.appendFileSync(file, JSON.stringify({ ack: e.seq }) + \"\\n\");", to: "return false; }\n      " }], expect: [/^writer h: after recovery/] },
  { name: "outbox: exit 0 with calls not sent", patches: [{ file: "lib-run-writer.mjs", from: "left ? \"DB OUTBOX: \" + left", to: "0 ? \"DB OUTBOX: \" + left" }], expect: [/^writer i: calls left/] },
  { name: "writer: a key value in a log line", patches: [{ file: "lib-run-writer.mjs", from: "const say = (l) => log(scrub(l));", to: "const say = (l) => log(l);" }], expect: [/^writer j/] },
  { name: "writer: failed uploads dropped from the exit", patches: [{ file: "lib-run-writer.mjs", from: "upLeft ? \"DB UPLOADS: \" + upLeft", to: "0 ? \"DB UPLOADS: \" + upLeft" }], expect: [/^writer up: a failed upload/] },
  { name: "writer: end documents not checked at finish", patches: [{ file: "lib-run-writer.mjs", from: "(!waits.length && [...endPlanned].some(", to: "(false && [...endPlanned].some(" }], expect: [/^writer end:/] },
  { name: "writer: any skipped end step counts as made", patches: [{ file: "lib-run-writer.mjs", from: '(row.state === "skipped" && MADE_SKIPS.includes(entry.rule))', to: '(row.state === "skipped")' }], expect: [/^writer end: \(h\)/, /^writer end: \(i\)/] },
  { name: "writer: source-ruled dropped from the made list", patches: [{ file: "lib-run-writer.mjs", from: '"manager", "source-ruled"]', to: '"manager"]' }], expect: [/^writer end: \(j\)/] },
  { name: "writer: run_wait without the step's row", patches: [{ file: "lib-run-writer.mjs", from: "if (row.need) waits.push({ step: step.id, need: row.need });", to: "if (row.need) waits.push({ step: step.id, need: row.need }); if (row.need) { /* no row */ } else" }], expect: [/^writer b: person steps/] },
  { name: "writer: run_wait before the other calls", patches: [{ file: "lib-run-writer.mjs", from: "for (const e of old) fs.appendFileSync(file, JSON.stringify({ closed: e.seq }) + \"\\n\");", to: "for (const e of old) fs.appendFileSync(file, JSON.stringify({ closed: e.seq }) + \"\\n\"); if (row.need && !waitSent) { waitSent = true; enqueueCall(\"run_wait\", step.id, \"waiting_person\", { p_run: run, p_worker: worker, p_step: step.id, p_need: row.need }); }" }], expect: [/^writer b: person steps/] },
  { name: "a Claude step nobody answers is left to the sweep", patches: [{ file: "lib-run-writer.mjs", from: "if (row.claude) waits.push(", to: "if (false) waits.push(" }], expect: [/^writer o \(a\)/, /^writer o \(c\)/] },
  { name: "an approval's reason starts with Claude step", patches: [{ file: "lib-run-writer.mjs", from: "row.need = need.length >= 3 ? (/^Claude step /i.test(need) ? \"Person needed: \" + need : need).slice(0, 300) : \"a person is needed\";", to: "row.need = need.length >= 3 ? need : \"a person is needed\";" }], expect: [/^writer o \(b\)/] },
  { name: "a Claude step left waiting is not sent through the real sink", patches: [{ file: "lib-run-writer.mjs", from: "if (row.claude) waits.push(", to: "if (false) waits.push(" }], expect: [/^writer n2/] },
  { name: "writer: station left empty", patches: [{ file: "lib-run-writer.mjs", from: "p_station: entry.module ?? step.module ?? null,", to: "p_station: null," }], expect: [/^writer a: the call carries/] },
  { name: "writer: an adopted step with an unsent done row sent as held", patches: [{ file: "lib-run-writer.mjs", from: "if ((entry.adopted || entry.kept) && old.length) {", to: "if ((entry.adopted || entry.kept) && old.length) { row.state = \"skipped\"; row.skipReason = \"held\"; row.docs = false; } if (false) {" }], expect: [/^writer k: an adopted/] },
  { name: "missing: a too-old step is adopted", patches: [{ file: "lib-pipeline.mjs", from: "now - newest > step.maxAgeDays * 86400000", to: "now - newest > step.maxAgeDays * 86400000 * 1000000" }], expect: [/^writer m9 \(a\)/] },
  { name: "missing: a part OFF by position counts in would-run", patches: [{ file: "lib-run-writer.mjs", from: "pr.by === \"rule\") continue;", to: "pr.by === \"none\") continue;" }], expect: [/^writer m9 \(c\): a part OFF by position/] },
  { name: "missing: a manager-OFF part counts in would-run", patches: [{ file: "lib-run-writer.mjs", from: "pr.by === \"manager\") continue;", to: "pr.by === \"none\") continue;" }], expect: [/^writer m9 \(c\): a part the manager/] },
  { name: "missing: p_fresh_until null for a step with maxAgeDays", patches: [{ file: "lib-run-writer.mjs", from: "p_fresh_until: freshUntil,", to: "p_fresh_until: null," }], expect: [/^writer m9 \(a\): p_fresh_until/] },
  { name: "missing: an adopted step written done, not skipped/held", patches: [{ file: "lib-run-writer.mjs", from: "const held = !END_STEPS.includes(step.id) && (entry.adopted || entry.kept) && !new Set", to: "const held = false && !new Set" }], expect: [/^writer a: an adopted step/, /^writer m9 \(a\): the held/] },
  { name: "missing: a kept step sent as done", patches: [{ file: "lib-run-writer.mjs", from: "(entry.adopted || entry.kept) && !new Set", to: "entry.adopted && !new Set" }], expect: [/^writer m9 \(R1\): a kept step in a new run/] },
  { name: "missing: a resumed run resends a done step as held", patches: [{ file: "lib-run-writer.mjs", from: "if (entry.kept && sentHere.entries", to: "if (false && sentHere.entries" }], expect: [/^writer m9 \(R1\): a kept step in the same run id/] },
  { name: "writer: the script skip reason dropped", patches: [{ file: "lib-run-writer.mjs", from: "(entry.skippedBy === \"script\" ? \"script\" : null) || ", to: "" }], expect: [/^writer s1/] },
  { name: "writer: the exit-4 fallback dropped", patches: [{ file: "lib-run-writer.mjs", from: " || (!entry.rule && !entry.skippedBy && entry.exit === 4 ? \"script\" : null)", to: "" }], expect: [/^writer s2/] },
  { name: "writer: the exit-4 fallback before the rule", patches: [{ file: "lib-run-writer.mjs", from: "row.skipReason = RULE_ID[entry.rule] || entry.rule || ", to: "row.skipReason = (entry.exit === 4 ? \"script\" : null) || RULE_ID[entry.rule] || entry.rule || " }], expect: [/^writer s3/] },
  { name: "writer: a refused toRows not counted", patches: [{ file: "lib-run-writer.mjs", from: "refusedNow.length ? \"DB REFUSED: \"", to: "0 ? \"DB REFUSED: \"" }], expect: [/^writer s4/] },
  { name: "writer: a passed-on skip refused again", patches: [{ file: "lib-run-writer.mjs", from: " || (!entry.rule && !entry.skippedBy && entry.exit === undefined ? PASSED_ON : null)", to: "" }], expect: [/^writer s4b/] },
  { name: "writer: the detail cut removed", patches: [{ file: "lib-run-writer.mjs", from: "return cp.length <= CUT ?", to: "return cp.length <= 1e9 ?" }], expect: [/^writer s5/] },
  { name: "writer: the detail cut before the scrub", patches: [{ file: "lib-run-writer.mjs", from: "cutDetail(scrub([row.detail, ...notes].filter(Boolean).join(\"; \")))", to: "scrub(cutDetail([row.detail, ...notes].filter(Boolean).join(\"; \")))" }], expect: [/^writer s5/] },
  { name: "writer: a refusal read as a stop", patches: [{ file: "lib-run-writer.mjs", from: "if (err && err.kind === \"refused\") { append({ refused: e.seq, run, error:", to: "if (false) { append({ refused: e.seq, run, error:" }], expect: [/^writer s6/] },
  { name: "writer: a refusal acked silently", patches: [{ file: "lib-run-writer.mjs", from: "append({ refused: e.seq, run, error: first(msgOf(err)) });", to: "append({ ack: e.seq });" }], expect: [/^writer s6/] },
  { name: "writer: a refusal without its error", patches: [{ file: "lib-run-writer.mjs", from: "append({ refused: e.seq, run, error: first(msgOf(err)) });", to: "append({ refused: e.seq, run });" }], expect: [/^writer s6: \{refused/] },
  { name: "writer: {refused} read as unsent", patches: [{ file: "lib-run-writer.mjs", from: "{ gone.add(x.refused); refused.push(x); }", to: "{ refused.push(x); }" }], expect: [/^writer s7/] },
  { name: "writer: an old take run_wait resent", patches: [{ file: "lib-run-writer.mjs", from: "if (e.fn === \"run_wait\" && e.take !== take) {", to: "if (false) {" }], expect: [/^writer s10/] },
  { name: "writer: this take run_wait closed", patches: [{ file: "lib-run-writer.mjs", from: "if (e.fn === \"run_wait\" && e.take !== take) {", to: "if (e.fn === \"run_wait\") {" }], expect: [/^writer s10/] },
  { name: "writer: the signed inputs not sent", patches: [{ file: "lib-run-writer.mjs", from: "for (const f of ins.found) {", to: "for (const f of []) {" }], expect: [/^writer pd \(1\)/] },
  { name: "writer: signed inputs sent for every person-wait", patches: [{ file: "lib-run-writer.mjs", from: "const ins = row.need && APPROVAL_STEP[step.id] ? signedInputs(pewp, entry)", to: "const ins = row.need ? signedInputs(pewp, entry)" }], expect: [/^writer pd \(5\)/] },
  { name: "writer: the run screen's files not sent", patches: [{ file: "lib-run-writer.mjs", from: "...(ALSO_SENT[stepId] || []).map(", to: "...[].map(" }], expect: [/^writer also/] },
  { name: "writer: the DETAIL line kept in the error", patches: [{ file: "lib-run-writer.mjs", from: "append({ refused: e.seq, run, error: first(msgOf(err)) });", to: "append({ refused: e.seq, run, error: String(msgOf(err)) });" }], expect: [/^writer s6: \{refused/] },
];
if (isMain(import.meta.url) && process.argv.slice(2).includes("--help")) { console.log("usage: node test-run-writer.mjs [--no-mutants] [--mutant <name part>]"); process.exit(0); }
if (isMain(import.meta.url)) process.exitCode = await main({ label: "RUN WRITER", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
