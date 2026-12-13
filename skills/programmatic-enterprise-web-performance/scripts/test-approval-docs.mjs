// Tests for the approval documents of the run writer (job APPROVAL-DOCS): a run that stops at approve-<kind> hands the screen the very file the person reads,
// with the sha256 of its raw bytes, because take.mjs signs an approval only when the answer's sha256 equals the sha256 of that file on the laptop (take.mjs:77).
// The fake sink is the writer's own (test-run-writer.mjs, imported, never copied): after run_wait every call is refused (58:166). Invented business: Millrace Candle Works.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";
import { fakeSink } from "./test-run-writer.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const MARK = "Millrace-secret-0412";   // a fact of the invented business: it must never reach a log line
// the table: the step that waits, the kind the person approves, the file (take.mjs:50-51), written here as text so that the test does not read the map it checks
const KINDS = [
  { step: "approve-business", kind: "business", file: "business.json" },
  { step: "approve-seeds", kind: "seeds", file: "research/seeds.json" },
  { step: "approve-competitors", kind: "competitors", file: "research/competitors-proposed.json" },
  { step: "approve-cost", kind: "research-cost", file: "research/research-cost.json" },
  { step: "approve-targets", kind: "targets", file: "targets.json" },
];
const pretty = (o) => JSON.stringify(o, null, 2) + "\n";   // not the bytes JSON.stringify(parse(x)) gives: a sha of the parsed body would not match the file
const bigJson = (n) => { const head = '{"note":"' + MARK + '","pad":"'; return head + "x".repeat(n - head.length - 2) + '"}'; };
const waiting = (id) => ({ id, module: "m", state: "WAITING", line: "NEEDS-INPUT: read the file and approve it", waiting: { who: ["person"], brief: "A person reads the file and approves it" }, startedAt: "2026-12-05T10:00:00.000Z", endedAt: "2026-12-05T10:00:01.000Z" });

async function scenarios(dir) {
  const results = [], tmp = fs.mkdtempSync(path.join(os.tmpdir(), "approval-docs-"));
  const ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  const safe = async (name, fn) => { try { await fn(); } catch (e) { ck(name, false, "crashed: " + e.message); } };
  let W;
  try { W = await import(pathToFileURL(path.join(dir, "lib-run-writer.mjs")).href); } catch (e) { return [{ name: "lib-run-writer.mjs loads", ok: false, detail: e.message }]; }
  const pewp = (n) => { const p = path.join(tmp, n, ".pewp"); fs.mkdirSync(p, { recursive: true }); return p; };
  const put = (p, rel, text) => { const f = path.join(p, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  const mk = (n, extra = {}) => { const p = extra.p || pewp(n), sink = extra.sink || fakeSink(), logs = []; const w = W.createWriter({ sink, pewp: p, run: "run-1", worker: "w1", log: (l) => logs.push(l) }); return { p, sink, logs, w }; };
  const docs = (sink) => sink.ok.filter((c) => c.fn === "run_document").map((c) => c.args);
  const idx = (sink, fn) => sink.ok.findIndex((c) => c.fn === fn);

  for (const t of KINDS) await safe("approval " + t.kind, async () => {
    const body = { business: "Millrace Candle Works", note: MARK, kind: t.kind }, raw = Buffer.from(pretty(body));
    const { p, sink, w } = mk("k-" + t.kind);
    put(p, t.file, raw.toString());
    w.settle({ id: t.step, module: "m" }, waiting(t.step)); const end = await w.finish();
    const d = docs(sink).filter((x) => x.p_kind === "approval-" + t.kind);
    ck("approval a: " + t.step + " sends its file as one document of kind approval-" + t.kind + ", named " + t.file, d.length === 1 && d[0].p_name === t.file, JSON.stringify(docs(sink).map((x) => [x.p_kind, x.p_name])));
    ck("approval b: " + t.kind + ": the document holds the parsed body and no storage path", d[0] && JSON.stringify(d[0].p_body) === JSON.stringify(body) && !d[0].p_storage_path, JSON.stringify(d[0] || null));
    ck("approval c: " + t.kind + ": the sha256 is the sha256 of the file's raw bytes (the bytes take.mjs hashes)", d[0] && d[0].p_sha256 === sha(raw) && d[0].p_sha256 !== sha(JSON.stringify(body)), (d[0] || {}).p_sha256);
    ck("approval d: " + t.kind + ": the document is enqueued before the one run_wait and no call is refused", idx(sink, "run_document") >= 0 && idx(sink, "run_document") < idx(sink, "run_wait") && sink.ok.filter((c) => c.fn === "run_wait").length === 1 && sink.refused.length === 0 && end.exit === 0, JSON.stringify([sink.ok.map((c) => c.fn), sink.refused]));
  });

  await safe("phrase sheet", async () => {   // PHRASESHEET: the seeds step waits for the phrase sheet; staff read the sheet's text on the Run page before they press Resume
    const SHEET = "engine\tkind\ttemplate\taudience\tplace\tphrase\tvars\ngoogle\tquery\tg-1\tbuy\tPinecrest\tcandle shop in Pinecrest\tplace=answers.places[0]\n";
    const line = "NEEDS-INPUT: phrase sheet ready: read it in the run documents, then press Resume";
    const wait = (id) => ({ ...waiting(id), line, waiting: { who: ["the owner's answers"], brief: line } });
    const { p, sink, w } = mk("sheet");
    put(p, "phrases.tsv", SHEET);
    w.settle({ id: "seeds", module: "m" }, wait("seeds")); const end = await w.finish();
    const d = docs(sink).filter((x) => x.p_kind === "phrase-sheet");
    ck("sheet a: a seeds wait sends phrases.tsv as one run document of kind phrase-sheet whose body is the sheet text (the Run page shows a string body as text)", d.length === 1 && d[0].p_name === "phrases.tsv" && d[0].p_body === SHEET && !d[0].p_storage_path && d[0].p_sha256 === sha(SHEET), JSON.stringify(docs(sink).map((x) => [x.p_kind, x.p_name])));
    ck("sheet b: the sheet document is enqueued before the one run_wait and no call is refused", idx(sink, "run_document") >= 0 && idx(sink, "run_document") < idx(sink, "run_wait") && sink.ok.filter((c) => c.fn === "run_wait").length === 1 && sink.refused.length === 0 && end.exit === 0, JSON.stringify([sink.ok.map((c) => c.fn), sink.refused.length]));
    const q = mk("nosheet"); q.w.settle({ id: "seeds", module: "m" }, wait("seeds")); await q.w.finish();
    ck("sheet c: a seeds wait with no phrases.tsv in the run folder sends no sheet document", docs(q.sink).filter((x) => x.p_kind === "phrase-sheet").length === 0 && q.sink.refused.length === 0, JSON.stringify(docs(q.sink).map((x) => x.p_kind)));
    const r = mk("othersheet"); put(r.p, "phrases.tsv", SHEET); r.w.settle({ id: "approve-seeds", module: "m" }, waiting("approve-seeds")); await r.w.finish();
    ck("sheet d: only the seeds step sends the sheet (an approval wait does not)", docs(r.sink).filter((x) => x.p_kind === "phrase-sheet").length === 0, JSON.stringify(docs(r.sink).map((x) => x.p_kind)));
  });

  await safe("approval over the limit", async () => {
    const raw = Buffer.from(bigJson(W.LIMITS.body + 1000));
    const { p, sink, w } = mk("over");
    put(p, "business.json", raw.toString());
    w.settle({ id: "approve-business", module: "m" }, waiting("approve-business")); await w.finish();
    const d = docs(sink).filter((x) => x.p_kind === "approval-business");
    ck("approval e: a file over the body limit goes by upload, with storage_path and the sha256 of its raw bytes, no body", d.length === 1 && d[0].p_name === "business.json" && !!d[0].p_storage_path && d[0].p_sha256 === sha(raw) && (d[0].p_body === null || d[0].p_body === undefined) && sink.uploads.length === 1, JSON.stringify(d.map((x) => [x.p_name, x.p_storage_path, x.p_sha256, x.p_body === null])));
    ck("approval f: the upload document is enqueued before run_wait", idx(sink, "run_document") >= 0 && idx(sink, "run_document") < idx(sink, "run_wait") && sink.refused.length === 0, JSON.stringify(sink.ok.map((c) => c.fn)));
  });

  await safe("second wait", async () => {   // the person did not approve, the file changed, the run waits again: the same (run, kind, name) row (58:182) must carry the new sha256
    const p = pewp("second"), sink = fakeSink();
    const first = Buffer.from(pretty({ business: "Millrace Candle Works", hours: "9 to 5" })), second = Buffer.from(pretty({ business: "Millrace Candle Works", hours: "9 to 6" }));
    put(p, "business.json", first.toString());
    const a = mk("second", { p, sink }); a.w.settle({ id: "approve-business", module: "m" }, waiting("approve-business")); await a.w.finish();
    put(p, "business.json", second.toString());
    sink.runs["run-1"].state = "running";   // the run was taken again (the same run id)
    const b = mk("second", { p, sink }); b.w.settle({ id: "approve-business", module: "m" }, waiting("approve-business")); await b.w.finish();
    const d = docs(sink).filter((x) => x.p_kind === "approval-business"), keys = new Set(d.map((x) => x.p_run + "|" + x.p_kind + "|" + x.p_name));
    ck("approval g: the file changed after the first wait: the next wait's document has the same run, kind and name and the NEW sha256", d.length === 2 && keys.size === 1 && d[0].p_sha256 === sha(first) && d[1].p_sha256 === sha(second) && sink.refused.length === 0, JSON.stringify(d.map((x) => x.p_sha256 && x.p_sha256.slice(0, 8))) + " refused " + sink.refused);
  });

  await safe("not an approval", async () => {
    const { p, sink, w } = mk("other");
    put(p, "business.json", pretty({ business: "Millrace Candle Works" }));
    w.settle({ id: "s9", module: "m" }, waiting("s9"));   // a person wait on a step that is no approval: no approval document
    const gone = mk("gone"); gone.w.settle({ id: "approve-seeds", module: "m" }, waiting("approve-seeds"));   // an approval wait whose file is not there: the wait still goes, no document
    await w.finish(); await gone.w.finish();
    ck("approval h: a person wait on another step sends no approval document", docs(sink).length === 0 && idx(sink, "run_wait") >= 0, JSON.stringify(sink.ok.map((c) => c.fn)));
    ck("approval i: an approval wait whose file is missing still sends run_wait and no document", docs(gone.sink).length === 0 && idx(gone.sink, "run_wait") >= 0, JSON.stringify(gone.sink.ok.map((c) => c.fn)));
  });

  await safe("logs", async () => {   // the files hold a client's business facts: a failed send says which step, never what the file holds
    const down = fakeSink(); down.down = true;
    const { p, logs, w } = mk("logs", { sink: down });
    put(p, "business.json", pretty({ business: "Millrace Candle Works", note: MARK }));
    put(p, "research/seeds.json", bigJson(W.LIMITS.body + 1000));
    w.settle({ id: "approve-business", module: "m" }, waiting("approve-business")); w.settle({ id: "approve-seeds", module: "m" }, waiting("approve-seeds"));
    const end = await w.finish();
    const outbox = fs.existsSync(path.join(p, "db-outbox.jsonl")) ? fs.readFileSync(path.join(p, "db-outbox.jsonl"), "utf8") : "";
    ck("approval j: with the database down the writer logs a line and no log line holds a body", logs.length > 0 && !logs.some((l) => l.includes(MARK) || l.includes("Millrace Candle Works")) && end.exit === 1, JSON.stringify(logs).slice(0, 300));
    ck("approval k: the outbox holds the approval document, to be sent later", /run_document/.test(outbox) && /approval-business/.test(outbox), outbox.slice(0, 200));
  });
  return results;
}

const MUTANTS = [
  { name: "approval: the sha256 dropped", patches: [{ file: "lib-run-writer.mjs", from: "sha256: crypto.createHash(\"sha256\").update(bytes).digest(\"hex\"), body: JSON.parse(bytes.toString(\"utf8\"))", to: "body: JSON.parse(bytes.toString(\"utf8\"))" }], expect: [/^approval .*(sha256|new sha)/] },
  { name: "approval: the document sent after run_wait", patches: [
    { file: "lib-run-writer.mjs", from: "const waits = []; let waitSent = false;", to: "const waits = []; let waitSent = false; const lateDocs = [];" },
    { file: "lib-run-writer.mjs", from: "if (row.need && APPROVAL_STEP[step.id]) await approvalDocument(step.id, ins);", to: "if (row.need && APPROVAL_STEP[step.id]) lateDocs.push(step.id);" },
    { file: "lib-run-writer.mjs", from: "p_need: waits[0].need }); await flush(); }", to: "p_need: waits[0].need }); await flush(); for (const s of lateDocs) await approvalDocument(s); await flush(); }" }], expect: [/^approval d/, /^approval f/] },
  { name: "approval: the kind left as evidence", patches: [{ file: "lib-run-writer.mjs", from: "fileDoc(rel, abs, \"approval-\" + APPROVAL_STEP[stepId], upload)", to: "fileDoc(rel, abs, \"evidence\", upload)" }], expect: [/^approval a/] },
];
if (isMain(import.meta.url)) {
  if (process.argv.slice(2).includes("--help")) { console.log("usage: node test-approval-docs.mjs [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exitCode = await main({ label: "APPROVAL DOCS", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
}