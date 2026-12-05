// Tests for run-check.mjs (job 7): the read-back of one run on staging. sql and fetch are fakes; no network. Invented business: Fernbrook Test Kennels.
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "./lib-test-kit.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN = "5b1c2d3e-0000-4000-8000-00000000a001", KEYVAL = "sbp_FAKEKEYVALUE0123456789", BODY = "Fernbrook Test Kennels page plan BODYTEXT";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const ENV = { STAGING_DB_URL: "postgres://u:pw@db.staging.test:5432/postgres", STAGING_SUPABASE_REF: "abcdref", STAGING_SUPABASE_SECRET_KEY: KEYVAL };

async function scenarios(dir) {
  const results = [];
  const ck = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 800) });
  let C;
  try { C = await import(pathToFileURL(path.join(dir, "run-check.mjs")).href); } catch (e) { return [{ name: "run-check.mjs loads", ok: false, detail: e.message }]; }
  const docRows = (over = {}) => over.docs || [
    { name: "page-plan/plan.json", storage_path: "ws/" + RUN + "/page-plan/plan.json", sha256: sha(BODY) },
    { name: "intake/a.json", storage_path: null, sha256: null },
    { name: "site-scan/b.json", storage_path: "ws/" + RUN + "/site-scan/b.json", sha256: sha(BODY) },
  ];
  const go = async (argv, over = {}) => {
    const calls = [], urls = [], lines = [];
    const sql = { rows: (query) => {
      calls.push(query);
      if (/audit_runs/.test(query)) return { ok: true, rows: over.noRun ? [] : [{ state: "done", kind: "full", workspace_id: "w" }] };
      if (/audit_run_steps/.test(query)) return { ok: true, rows: [{ state: "done", n: 5 }, { state: "skipped", n: 2 }, { state: "failed", n: 1 }, { state: "waiting", n: 3 }] };
      return { ok: true, rows: docRows(over) };
    } };
    const fetchFn = async (u) => { urls.push(u); return { ok: true, arrayBuffer: async () => Buffer.from(over.bytes || BODY) }; };
    const exit = await C.runCheck({ argv, sql, fetchFn, env: ENV, out: (l) => lines.push(l), err: (l) => lines.push(l) });
    return { exit, calls, urls, lines, text: lines.join("\n") };
  };
  const base = [RUN, "--target", "staging"];
  await (async () => {
    const r = await go(base);
    ck("check a: a good run gives the four lines and exit 0", r.exit === 0 && r.lines[0] === "RUN " + RUN + ": state done, kind full, steps 11 (done 5, skipped 2, failed 1, waiting 3)" && r.lines[1] === "DOCS: 3 rows, 2 in storage" && r.lines[2] === "SHA: 2 of 2 checked match (2 in storage)" && r.lines.length === 3, JSON.stringify(r));
    ck("check a2: the download URL holds the storage path under the audit bucket", r.urls[0] === "https://abcdref.supabase.co/storage/v1/object/audit/ws/" + RUN + "/page-plan/plan.json", JSON.stringify(r.urls));
    const w = await go([...base, "--want", "page-plan,intake"]);
    ck("check a3: wants found", w.exit === 0 && w.lines.includes("WANT page-plan: found") && w.lines.includes("WANT intake: found"), JSON.stringify(w.lines));
  })();
  await (async () => {
    const r = await go([...base, "--want", "page-plan,seo-brief"]);
    ck("check b: a missing want is named and exits 1", r.exit === 1 && r.lines.includes("WANT seo-brief: MISSING") && r.lines.includes("WANT page-plan: found"), JSON.stringify(r.lines));
    const p = await go([...base, "--want", "page"]);
    ck("check b2: a want is matched by its step prefix, not by a name that only starts with the same letters", p.exit === 1 && p.lines.includes("WANT page: MISSING"), JSON.stringify(p.lines));
    const s = await go([...base, "--want", "plan.json"]);
    ck("check b3: a want is not matched inside a name", s.exit === 1 && s.lines.includes("WANT plan.json: MISSING"), JSON.stringify(s.lines));
  })();
  await (async () => {
    const r = await go(base, { bytes: "other bytes" });
    ck("check c: a sha that differs exits 1 and names the document", r.exit === 1 && r.lines.includes("SHA: 0 of 2 checked match (2 in storage)") && r.lines.includes("SHA MISMATCH: page-plan/plan.json") && r.lines.includes("SHA MISMATCH: site-scan/b.json"), JSON.stringify(r.lines));
  })();
  await (async () => {
    const r = await go([RUN, "--target", "production"]);
    ck("check d: --target production exits 3 with no call", r.exit === 3 && r.calls.length === 0 && r.urls.length === 0, JSON.stringify(r));
    const l = await go([RUN, "--target", "local"]);
    ck("check d2: --target local exits 3 with no call", l.exit === 3 && l.calls.length === 0, JSON.stringify(l));
  })();
  await (async () => {
    const r = await go(base, { noRun: true });
    ck("check e: an unknown run id gives one line and exit 1", r.exit === 1 && r.lines.length === 1 && r.lines[0] === "RUN " + RUN + ": not found", JSON.stringify(r.lines));
  })();
  await (async () => {
    const r = await go([...base, "--want", "page-plan,seo-brief"], { bytes: "x" });
    const r2 = await go(base);
    ck("check f: the key value is in no output line, and no body", !r.text.includes(KEYVAL) && !r2.text.includes(KEYVAL) && !r.text.includes("BODYTEXT") && !r2.text.includes("postgres://"), r.text);
  })();
  await (async () => {
    const r = await go(["--target", "staging"]);
    const b = await go([RUN]);
    const c = await go(["not-a-uuid", "--target", "staging"]);
    ck("check g: usage errors exit 2 with no call", r.exit === 2 && b.exit === 2 && c.exit === 2 && r.calls.length + b.calls.length + c.calls.length === 0, JSON.stringify([r.exit, b.exit, c.exit]));
  })();
  await (async () => {
    const docs = Array.from({ length: 25 }, (_, i) => ({ name: "s/" + i, storage_path: "p/" + i, sha256: sha(BODY) }));
    const r = await go(base, { docs });
    ck("check h: at most 20 files are downloaded", r.exit === 0 && r.urls.length === 20 && r.lines[2] === "SHA: 20 of 20 checked match (25 in storage)", JSON.stringify([r.urls.length, r.lines]));
  })();
  await (async () => {
    const boom = { rows: () => { throw new Error("no route to db.abcdref.supabase.co"); } };
    const lines = [];
    const exit = await C.runCheck({ argv: base, sql: boom, fetchFn: async () => ({ ok: false }), env: ENV, out: (l) => lines.push(l), err: (l) => lines.push(l) });
    ck("check i: the project ref is in no line when the read throws", exit === 1 && lines.length === 1 && !lines.join("\n").includes("abcdref"), JSON.stringify(lines));
  })();
  return results;
}

const MUTANTS = [
  { name: "check: the project ref is printed", patches: [{ file: "run-check.mjs", from: "keys.push(env.STAGING_SUPABASE_REF);", to: "0;" }], expect: [/^check i/] },
  { name: "check: a missing want passes", patches: [{ file: "run-check.mjs", from: "if (!found) bad++;", to: "" }], expect: [/^check b: a missing want/] },
  { name: "check: a wrong sha passes", patches: [{ file: "run-check.mjs", from: "if (mismatches.length) bad++;", to: "" }], expect: [/^check c/] },
  { name: "check: another target reaches the database", patches: [{ file: "run-check.mjs", from: "if (target !== \"staging\") {", to: "if (false) {" }], expect: [/^check d/] },
  { name: "check: a want matched by a name without its step prefix", patches: [{ file: "run-check.mjs", from: "String(d.name).startsWith(w + \"/\")", to: "String(d.name).includes(w)" }], expect: [/^check b2/, /^check b3/] },
  { name: "check: the key is printed", patches: [{ file: "run-check.mjs", from: "const say = (l, f = out) => f(keys.reduce((a, v) => a.split(v).join(\"[key]\"), String(l)));", to: "const say = (l, f = out) => f(String(l) + (l.startsWith(\"DOCS\") ? \" \" + secret : \"\"));" }], expect: [/^check f/] },
  { name: "check: every stored file is downloaded", patches: [{ file: "run-check.mjs", from: "stored.slice(0, MAX_SHA)", to: "stored" }], expect: [/^check h/] },
];
process.exitCode = await main({ label: "RUN CHECK", scenarios, MUTANTS, scriptsDir: HERE, argv: process.argv.slice(2) });
