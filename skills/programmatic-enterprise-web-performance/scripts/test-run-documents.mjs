// Tests for the run's two named documents (job 7 docs): the audit PDF and the page plan reach the board as documents of their OWN kinds,
// "client-copy-pdf" and "page-plan" (the pipeline step ids), every other document stays "evidence". The sink is the fake of test-run-writer.mjs,
// which refuses a document with migration 58's rule word for word. Invented business: Harbour Bakery. The steps and their evidence paths are read from pipeline.json.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";
import { fakeSink } from "./test-run-writer.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(HERE, "..");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const KINDS = ["client-copy-pdf", "page-plan"];

async function scenarios(dir) {
  const results = [], tmp = fs.mkdtempSync(path.join(os.tmpdir(), "run-documents-"));
  const ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  let W, P;
  try { W = await import(pathToFileURL(path.join(dir, "lib-run-writer.mjs")).href); P = await import(pathToFileURL(path.join(HERE, "lib-pipeline.mjs")).href); } catch (e) { return [{ name: "the libraries load", ok: false, detail: e.message }]; }
  try {
    const { manifest } = P.loadManifest(path.join(SKILL, "pipeline.json"));
    const vars = P.makeVars({ url: "https://harbour-bakery.example", client: "Harbour Bakery", skillDir: SKILL, data: tmp });
    const pewp = vars.pewp, put = (rel, bytes) => { const f = path.join(pewp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, bytes); return f; };
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from([0xff, 0xd8, 0x00, 0x9f, 0x92, 0x80]), Buffer.from("\n%%EOF\n")]);
    put("client-copy/harbour-bakery.pdf", pdf);
    put("plan/sitemap.json", JSON.stringify({ pages: [{ title: "Sourdough loaves" }] }));
    const summary = Buffer.from("3 pages\n\nHome\nSourdough loaves\nVisit us\n");
    put("plan/summary.md", summary);
    put("seo-run.json", '{"steps":[]}');
    const stepOf = (id) => manifest.steps.find((s) => s.id === id);
    const evidenceOf = (id) => P.substitute(stepOf(id).evidence, vars).flatMap((pat) => P.globPaths(pat).flatMap((g) => P.filesUnder(g))).map((f) => f.path);
    const sink = fakeSink();
    const w = W.createWriter({ sink, pewp, run: "run-1", worker: "w1", env: {}, log: () => {} });
    for (const id of KINDS) await w.settle({ id, module: "report", station: "report", part: null }, { id, module: "report", state: "RUN", startedAt: "2026-12-05T01:00:00.000Z", endedAt: "2026-12-05T01:01:00.000Z", evidence: evidenceOf(id) });
    await w.runDocuments(["seo-run.json"]);
    const fin = await w.finish();
    const docsOf = (id) => ((sink.ok.find((c) => c.fn === "run_step" && c.step === id) || { args: {} }).args.p_documents || []);
    const runDoc = sink.ok.find((c) => c.fn === "run_document");

    ck("documents a: both steps are in pipeline.json, the writer's KIND_STEPS names exactly them, and the fake sink took every call", KINDS.every((k) => stepOf(k)) && JSON.stringify(W.KIND_STEPS) === JSON.stringify(KINDS) && fin.exit === 0 && sink.refused.length === 0, JSON.stringify([KINDS.map((k) => !!stepOf(k)), fin, sink.refused]));
    const a = docsOf("client-copy-pdf");
    ck("documents a: the PDF is ONE document of kind client-copy-pdf, by storage_path and the sha256 of its bytes, never a body", a.length === 1 && a[0].kind === "client-copy-pdf" && a[0].name === "client-copy-pdf/client-copy/harbour-bakery.pdf" && a[0].body === undefined && a[0].storage_path === "ws/run-1/client-copy-pdf/client-copy/harbour-bakery.pdf" && a[0].sha256 === sha(pdf), JSON.stringify(a));
    const b = docsOf("page-plan"), byName = (n) => b.find((d) => d.name === n) || {};
    ck("documents b: the page plan files are documents of kind page-plan: the JSON as a body, the markdown by storage_path and its sha256", b.length === 2 && b.every((d) => d.kind === "page-plan") && byName("page-plan/plan/sitemap.json").body?.pages?.[0]?.title === "Sourdough loaves" && byName("page-plan/plan/summary.md").sha256 === sha(summary) && !!byName("page-plan/plan/summary.md").storage_path && byName("page-plan/plan/summary.md").body === undefined, JSON.stringify(b));
    ck("documents c: each kind passes migration 58's kind rule (a-z, 0-9, -; 2 to 40) and is the step id exactly", [...a, ...b].every((d) => /^[a-z][a-z0-9-]{1,39}$/.test(d.kind)) && JSON.stringify([...new Set([...a, ...b].map((d) => d.kind))]) === JSON.stringify(KINDS), JSON.stringify([...a, ...b].map((d) => d.kind)));
    ck("documents d: a run-level file stays kind evidence", !!runDoc && runDoc.args.p_kind === "evidence" && runDoc.args.p_name === "run/seo-run.json", JSON.stringify(runDoc));
    ck("documents e: the board's WANT check (a name starting with the step id and a slash) finds both", KINDS.every((k) => [...a, ...b].some((d) => d.name.startsWith(k + "/"))), JSON.stringify([...a, ...b].map((d) => d.name)));
    // a step that is neither: its documents stay evidence
    const sink2 = fakeSink(), w2 = W.createWriter({ sink: sink2, pewp, run: "run-1", worker: "w1", env: {}, log: () => {} });
    await w2.settle({ id: "other-step", module: "report", part: null }, { id: "other-step", module: "report", state: "RUN", evidence: [path.join(pewp, "plan/sitemap.json").split(path.sep).join("/")] });
    await w2.finish();
    const o = (sink2.ok[0] || { args: {} }).args.p_documents || [];
    ck("documents f: any other step's documents stay kind evidence", o.length === 1 && o[0].kind === "evidence" && o[0].name === "other-step/plan/sitemap.json", JSON.stringify(o));
  } catch (e) { ck("documents: crash", false, "crashed: " + e.message); }
  return results;
}

const MUTANTS = [
  { name: "documents: every kind back to evidence", patches: [{ file: "lib-run-writer.mjs", from: "KIND_STEPS.includes(stepId) ? stepId : \"evidence\"", to: "\"evidence\"" }], expect: [/^documents a: the PDF/, /^documents b/, /^documents c/] },
  { name: "documents: a non-JSON file sent as a body", patches: [{ file: "lib-run-writer.mjs", from: "catch { /* not JSON: upload */ }", to: "catch { return { kind, name, body: bytes.toString(\"base64\") }; }" }], expect: [/^documents a: the PDF/] },
];
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) process.exitCode = await main({ label: "RUN DOCUMENTS", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
