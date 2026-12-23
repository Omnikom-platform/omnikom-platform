// Tests for two faults found by reading lib-run-writer.mjs line by line (AREA2-TAKE). Fake sink, temp folder, invented business: Harbour Bakery.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWriter } from "./lib-run-writer.mjs";

const fails = [];
const ck = (name, ok, d = "") => { console.log((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " :: " + d)); if (!ok) fails.push(name); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rw-faults-"));
const mk = (name) => { const p = path.join(tmp, name); fs.mkdirSync(p, { recursive: true }); return p; };
const step = { id: "harbour-step", module: "m", part: "p" };

try {
  // (1) a file over the body limit that is not JSON, with a sink that has no upload: no null may go into p_documents
  { const pewp = mk("a"), big = path.join(pewp, "big.txt"); fs.writeFileSync(big, "x".repeat(250000));
    const calls = [], logs = [];
    const w = createWriter({ sink: { call: async (fn, a) => { calls.push({ fn, a }); } }, pewp, run: "run-1", worker: "w1", log: (l) => logs.push(l) });
    await w.settle(step, { state: "RUN", evidence: [big] });
    const fin = await w.finish();
    const st = calls.find((c) => c.fn === "run_step");
    ck("no null document in p_documents", !!st && st.a.p_documents.every((d) => d && typeof d === "object") && st.a.p_documents.length === 0, JSON.stringify(st && st.a.p_documents));
    ck("a file that could not be stored is counted in the exit line", fin.exit === 1 && /DB UPLOADS: 1/.test(fin.line || ""), JSON.stringify(fin));
    ck("the detail names the left-out file", st && /left out: 1/.test(st.a.p_detail || ""), String(st && st.a.p_detail)); }
  // (2) a sink that throws a plain string: the log line carries the text, not "undefined"
  { const pewp = mk("b"), logs = [];
    const w = createWriter({ sink: { call: async () => { throw "link down"; }, upload: async () => ({}) }, pewp, run: "run-1", worker: "w1", log: (l) => logs.push(l) });
    await w.settle(step, { state: "RUN", evidence: [] });
    ck("a thrown string is logged with its text", logs.some((l) => /not sent: link down/.test(l)) && !logs.some((l) => /undefined/.test(l)), JSON.stringify(logs)); }
  // (3) a run_families call the database refuses with a text that matches no wall pattern: logged, the family call is marked refused (unsent), the later run_wait still goes, and the exit line names it
  { const pewp = mk("c"), logs = [], calls = [];
    fs.mkdirSync(path.join(pewp, "research"), { recursive: true });
    fs.writeFileSync(path.join(pewp, "research", "serp.json"), JSON.stringify({ captures: [{ query: "Harbour Bakery near me", location: { localized: true } }] }));
    const sink = { upload: async () => ({}), call: async (fn, a) => { calls.push(fn); if (fn === "run_families") throw Object.assign(new Error("permission denied for function run_families"), { kind: "refused", code: "42501" }); } };
    const w = createWriter({ sink, pewp, run: "run-1", worker: "w1", log: (l) => logs.push(l) });
    await w.settle(step, { state: "RUN", evidence: [] });
    await w.settle({ id: "harbour-wait" }, { state: "WAITING", waiting: { who: ["a person"], brief: "Check the menu page", inputs: [] } });
    const fin = await w.finish();
    const box = fs.readFileSync(path.join(pewp, "db-outbox.jsonl"), "utf8");
    ck("a refused run_families with an unlisted text does not stop the later calls (run_wait is sent)", calls.includes("run_families") && calls.includes("run_wait") && calls.indexOf("run_wait") > calls.indexOf("run_families"), JSON.stringify(calls));
    ck("that family call is marked refused, never silently kept or dropped", /"refused":\d+[^\n]*"step":"families"/.test(box) || /"step":"families"[^\n]*"refused"/.test(box), box.split("\n").filter((x) => /refused/.test(x)).join("|"));
    ck("it is logged and the exit line names it so the run row shows it", logs.some((l) => /families/i.test(l) && /refused/i.test(l)) && fin.exit === 1 && /families/.test(fin.line || ""), JSON.stringify([logs, fin])); }
  // (4) a second run of kind "missing" keeps the finished PDF and plan: a kept end document goes out done WITH its documents, the Run page reads only the newest run (HEAD, 2026-12-23 4:02 AM)
  { const pewp = mk("e"), pdf = path.join(pewp, "audit.pdf"); fs.writeFileSync(pdf, "%PDF invented");
    const calls = [];
    const w = createWriter({ sink: { upload: async () => ({ storage_path: "s/audit.pdf", sha256: "a".repeat(64) }), call: async (fn, a) => { calls.push({ fn, a }); } }, pewp, run: "run-2", worker: "w1", log: () => {} });
    await w.settle({ id: "client-copy-pdf", maxAgeDays: 30 }, { state: "RUN", kept: true, evidence: [pdf] });
    await w.settle({ id: "harbour-kept", maxAgeDays: 30 }, { state: "RUN", kept: true, evidence: [pdf] });
    const fin = await w.finish(), of = (id) => (calls.find((c) => c.a.p_step === id) || { a: {} }).a;
    ck("a kept PDF step goes out done with its document; another kept step stays held", fin.exit === 0 && of("client-copy-pdf").p_state === "done" && of("client-copy-pdf").p_documents.length === 1 && of("harbour-kept").p_state === "skipped" && of("harbour-kept").p_documents.length === 0, JSON.stringify([fin, calls.map((c) => [c.a.p_step, c.a.p_state, c.a.p_documents && c.a.p_documents.length])])); }
  // (5) a short break of the line during the PDF upload: the upload is tried again, the PDF is not lost (HEAD, 2026-12-23 4:02 AM)
  { const pewp = mk("f"), pdf = path.join(pewp, "audit.pdf"); fs.writeFileSync(pdf, "%PDF invented");
    const calls = [], waits = []; let down = 2;
    const w = createWriter({ sink: { upload: async () => { if (down-- > 0) throw new Error("fetch failed"); return { storage_path: "s/audit.pdf", sha256: "a".repeat(64) }; }, call: async (fn, a) => { calls.push({ fn, a }); } }, pewp, run: "run-1", worker: "w1", log: () => {}, sleep: async (ms) => { waits.push(ms); } });
    await w.settle({ id: "client-copy-pdf" }, { state: "RUN", evidence: [pdf] });
    const fin = await w.finish(), st = calls.find((c) => c.fn === "run_step");
    ck("a broken upload is tried again (10 s, 20 s) and the PDF goes with its step", fin.exit === 0 && !!st && st.a.p_documents.length === 1 && waits.join() === "10000,20000", JSON.stringify([fin, waits, st && st.a.p_documents])); }
  // (6) the line to the database breaks at the last send: finish() waits 10, 20, 40, 60 s and sends again, and the step goes once (HEAD, 2026-12-23 3:36 AM)
  { const pewp = mk("d"), waits = [], sent = []; let down = 3;
    const sink = { upload: async () => ({}), call: async (fn) => { if (down-- > 0) throw Object.assign(new Error("connection to server was lost"), { kind: "stop" }); sent.push(fn); } };
    const w = createWriter({ sink, pewp, run: "run-1", worker: "w1", log: () => {}, sleep: async (ms) => { waits.push(ms); } });
    await w.settle(step, { state: "RUN", evidence: [] });
    const fin = await w.finish();
    ck("the last send is tried again (after 10 s, then 20 s) and the run is complete on the board", fin.exit === 0 && sent.join() === "run_step" && waits.join() === "10000,20000", JSON.stringify([fin, sent, waits])); }
  // (7) a file one folder above the run folder (verify writes <client>/work/verifier-table.md, the run folder is <client>/.pewp): its name has no ".." part, the store takes it, nothing is left (HEAD, 2026-12-23)
  { const base = mk("g"), pewp = path.join(base, ".pewp"), up = path.join(base, "work", "verifier-table.md");
    fs.mkdirSync(pewp); fs.mkdirSync(path.dirname(up)); fs.writeFileSync(up, "# Verifier table, invented");
    const calls = [], asked = [];
    const store = async (rel) => { if (rel.split("/").includes("..")) throw new Error("an upload path is relative, with no empty or .. part"); asked.push(rel); return { storage_path: "s/" + rel, sha256: "a".repeat(64) }; };   // as tools/omnikom-cli/lib/run-sink.mjs refuses it
    const w = createWriter({ sink: { upload: store, call: async (fn, a) => { calls.push({ fn, a }); } }, pewp, run: "run-1", worker: "w1", log: () => {} });
    await w.settle({ id: "verify" }, { state: "RUN", evidence: [up] });
    await w.settle({ id: "approve-business" }, { state: "WAITING", waiting: { who: ["a person"], brief: "Sign the table", inputs: [up] } });
    const fin = await w.finish(), of = (id) => (calls.find((c) => c.fn === "run_step" && c.a.p_step === id) || { a: {} }).a;
    const signed = calls.filter((c) => c.fn === "run_document" && c.a.p_kind === "signed-input").map((c) => c.a.p_name);
    ck("a file one folder up is uploaded under a name with no .. part, and nothing is left", fin.exit === 0 && (of("verify").p_documents || []).map((d) => d.name).join() === "verify/work/verifier-table.md" && !/left out/.test(of("verify").p_detail || ""), JSON.stringify([fin, of("verify").p_documents, of("verify").p_detail]));
    ck("a signed input one folder up is named the same way", signed.join() === "work/verifier-table.md" && asked.includes("work/verifier-table.md"), JSON.stringify([signed, asked])); }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
if (fails.length) { console.log("FAILED " + fails.length); process.exitCode = 1; } else console.log("ALL OK");
