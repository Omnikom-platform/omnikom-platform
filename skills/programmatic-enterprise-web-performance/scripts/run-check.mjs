// run-check.mjs (job 7): read one run back from staging. The run row, its step counts, its documents; every stored file is downloaded and its sha256 compared with the row.
// usage: node run-check.mjs <run id> --target staging [--want <step>,<step>]   exit 0 all good, 1 something wrong, 2 usage, 3 not staging
// sql and fetch are injected (the tests give fakes; the real ones are makeSql over resolveTarget('staging').dbUrl and global fetch). No output line carries a key, a URL or a document body.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CLI_LIB = "../../../tools/omnikom-cli/lib/";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_SHA = 20;

export async function runCheck({ argv, sql = null, fetchFn = (u, o) => fetch(u, { ...o, signal: AbortSignal.timeout(60000) }), env = {}, out = console.log, err = console.error }) {
  const keys = Object.entries(env).filter(([k, v]) => /KEY|SECRET|TOKEN|PASSWORD|DB_URL/i.test(k) && typeof v === "string" && v.length >= 8).map(([, v]) => v);
  if (typeof env.STAGING_SUPABASE_REF === "string" && env.STAGING_SUPABASE_REF.length >= 4) keys.push(env.STAGING_SUPABASE_REF);
  const say = (l, f = out) => f(keys.reduce((a, v) => a.split(v).join("[key]"), String(l)));
  const flagAt = (f) => argv.indexOf(f);
  const value = (f) => (flagAt(f) >= 0 ? argv[flagAt(f) + 1] : undefined);
  const target = value("--target"), wantArg = value("--want");
  const id = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--target" && argv[i - 1] !== "--want");
  if (!id || !target || (flagAt("--want") >= 0 && !wantArg)) { say("usage: run-check.mjs <run id> --target staging [--want <step>,<step>]", err); return 2; }
  if (target !== "staging") { say("run-check reads staging only: --target staging", err); return 3; }
  if (!UUID.test(id)) { say("give the run id (a uuid)", err); return 2; }
  const wants = wantArg ? wantArg.split(",").map((s) => s.trim()).filter(Boolean) : [];
  const ref = env.STAGING_SUPABASE_REF || "", secret = env.STAGING_SUPABASE_SECRET_KEY || "";
  if (!sql) {
    const lib = (f) => import(new URL(CLI_LIB + f, import.meta.url).href);
    const { makeSql } = await lib("sql.mjs"), { resolveTarget } = await lib("target.mjs");
    sql = makeSql({ url: resolveTarget("staging", env).dbUrl, env, readOnly: true });
  }
  const q = (query) => { const r = sql.rows(query); if (!r.ok) throw new Error(r.code || "SQL"); return r.rows; };
  const lit = "'" + id.toLowerCase() + "'::uuid";
  let run, steps, docs;
  try {
    run = q("select state, kind, workspace_id from public.audit_runs where id = " + lit)[0];
    if (!run) { say("RUN " + id + ": not found"); return 1; }
    steps = q("select state, count(*)::int as n from public.audit_run_steps where run_id = " + lit + " group by state");
    docs = q("select name, storage_path, sha256 from public.audit_documents where run_id = " + lit + " order by created_at desc");
  } catch (e) { say("RUN " + id + ": the read failed (" + String(e.message).slice(0, 40) + ")"); return 1; }
  const n = (s) => steps.filter((x) => x.state === s).reduce((a, x) => a + x.n, 0);
  let bad = 0;
  say("RUN " + id + ": state " + run.state + ", kind " + run.kind + ", steps " + steps.reduce((a, x) => a + x.n, 0) + " (done " + n("done") + ", skipped " + n("skipped") + ", failed " + n("failed") + ", waiting " + n("waiting") + ")");
  const stored = docs.filter((d) => d.storage_path);
  say("DOCS: " + docs.length + " rows, " + stored.length + " in storage");
  const check = stored.slice(0, MAX_SHA), mismatches = [];
  for (const d of check) {
    let got = null;
    try {
      const r = await fetchFn("https://" + ref + ".supabase.co/storage/v1/object/audit/" + d.storage_path, { headers: { Authorization: "Bearer " + secret, apikey: secret } });
      if (r.ok) got = crypto.createHash("sha256").update(Buffer.from(await r.arrayBuffer())).digest("hex");
    } catch { /* counted as a mismatch */ }
    if (got !== d.sha256) mismatches.push(d.name);
  }
  say("SHA: " + (check.length - mismatches.length) + " of " + check.length + " checked match (" + stored.length + " in storage)");
  for (const m of mismatches) say("SHA MISMATCH: " + m);
  if (mismatches.length) bad++;
  for (const w of wants) {
    const found = docs.some((d) => String(d.name).startsWith(w + "/"));
    say("WANT " + w + ": " + (found ? "found" : "MISSING"));
    if (!found) bad++;
  }
  return bad ? 1 : 0;
}

if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) {
  process.exitCode = await runCheck({ argv: process.argv.slice(2), env: process.env });
}
