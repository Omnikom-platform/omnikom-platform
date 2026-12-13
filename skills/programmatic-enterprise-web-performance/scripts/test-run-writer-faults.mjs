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
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
if (fails.length) { console.log("FAILED " + fails.length); process.exitCode = 1; } else console.log("ALL OK");
