// The real sink of the run writer (job 5a-2). Staging only (beta): the production port replaces it with a signed machine call.
//   call(fn, args)       select service.<fn>(named => value, ...) over psql (makeSql, STAGING_DB_URL by name); RETURNS the function's value (null for a void one); THROWS on any failure (the refusal text in the message)
//   setRun(id)           binds the run id when the sink was built without one (the import: run_import's id); a second different id throws; until then only run_import may be called
//   upload(relPath, bytes)  the NAME only (<step>/<path> or run/<file>); puts the bytes to the private bucket 'audit' at <workspace_id>/<run_id>/<relPath> (STAGING_SUPABASE_REF, STAGING_SUPABASE_SECRET_KEY by name);
//                        answers { ok:true, storage_path (no bucket), sha256 of the bytes } ; THROWS on any failure
// No answer carries a key, a password or a response body. UNPROVEN until job 7: a real write to staging (the audit_runs.workspace_id lookup and the bucket are the contract's, not yet run).
import { createHash } from 'node:crypto';
import { Blocked, Usage } from './errors.mjs';
import { resolveTarget } from './target.mjs';
import { makeSql, lit, uuidLit, jsonLit } from './sql.mjs';
import { isUuid } from './args.mjs';
import { redact } from './redact.mjs';

export const BUCKET = 'audit', UPLOAD_AGAIN_MS = [10000, 20000, 40000, 60000];   // the waits before an upload is tried again when the line breaks (HEAD 2026-12-23)

export const valueLit = (k, v) => {
  if (v === null || v === undefined) return 'null';
  if (k === 'p_run') return uuidLit(v);
  if (typeof v === 'object') return jsonLit(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return lit(v);
};

// the pure call text, shared with the local test sink (writer-db): select service.<fn>(p_a => value, ...)
export function buildCall(fn, args = {}) {
  const list = Object.entries(args).map(([k, v]) => {
    if (!/^p_[a-z0-9_]+$/.test(k)) throw new Usage('a sink argument is named p_<name>');
    return `${k} => ${valueLit(k, v)}`;
  });
  return `select service.${fn}(${list.join(', ')})`;
}

// a failed call as an Error: kind 'refused' (code I-*, or SQLSTATE class 22 or 23) or 'stop' (everything else)
export function callFailure(r, safe) {
  const e = new Error(safe(r.message));
  e.code = r.code; e.state = r.state;
  e.kind = (/^I-/.test(r.code || '') || /^2[23]/.test(r.state || '')) ? 'refused' : 'stop';
  return e;
}

export function makeRunSink({ env = process.env, spawn, fetch = globalThis.fetch, runId, worker = null, workspaceId = null, target = 'staging', pause = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  if (target !== 'staging') throw new Blocked('the run sink writes to staging only (beta): it runs for --target staging and for no other target', 'use --target staging');
  if (runId !== undefined && runId !== null && !isUuid(runId)) throw new Usage('the run sink needs OMNIKOM_RUN_ID, a uuid');   // job 10b: the import builds it with no run id and binds run_import's with setRun
  const tgt = resolveTarget('staging', env);
  const sql = makeSql({ url: tgt.dbUrl, spawn, env, verbose: true });
  const hostName = (() => { try { return new URL(tgt.dbUrl).hostname; } catch { return ''; } })();
  const mask = (t, s, to) => (s ? t.split(s).join(to) : t);
  const safe = text => mask(mask(redact(String(text), env), hostName, '[host]'), tgt.ref, '[ref]').slice(0, 300);
  let ws = workspaceId, run = runId || null;
  const needRun = what => { if (!run) throw new Error(`the run id is not bound yet: ${what} waits for run_import and setRun`); };

  function setRun(id) {
    if (!isUuid(id)) throw new Usage('setRun needs the run id, a uuid');
    if (run && run !== id) throw new Usage('this sink is bound to another run already');
    run = id;
  }

  // one meaning: a failure throws, the refusal text in the message; call and rows share this one line (the mutant row "sink: a refusal answered, not thrown" hits both)
  function must(r) {
    if (!r.ok) throw callFailure(r, safe);
    return r;
  }

  async function call(fn, args = {}) {
    if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Usage('the sink calls a service function by its plain name');
    if (fn !== 'run_import') needRun(`the call ${fn}`);
    const r = must(sql.scalar(buildCall(fn, args)));
    return r.value === undefined || r.value === '' ? null : r.value;   // job 10b: the function's value (run_import: the run id, run_end: the state), null for a void one
  }

  function workspace() {
    if (ws) return ws;
    const r = sql.scalar(`select workspace_id from public.audit_runs where id = ${uuidLit(run)}`);
    if (!r.ok || !isUuid(r.value)) return null;
    return (ws = r.value);
  }

  // the one retry of every upload (the PDF, the pictures, the zip): a broken line or a server fault is tried again, a refusal (HTTP 4xx) is not
  async function upload(relPath, bytes) {
    for (let i = 0; ; i++) try { return await uploadOnce(relPath, bytes); } catch (e) { if (!e.again || i >= UPLOAD_AGAIN_MS.length) throw e; await pause(UPLOAD_AGAIN_MS[i]); }
  }

  async function uploadOnce(relPath, bytes) {
    needRun('an upload');
    const rel = String(relPath || '');
    if (!rel || rel.startsWith('/') || rel.split('/').some(s => s === '' || s === '..')) throw new Usage('an upload path is relative, with no empty or .. part');
    const w = workspace();
    if (!w) throw Object.assign(new Error('could not read the workspace of the run'), { again: true });
    const path = `${w}/${run}/${rel}`;
    const body = Buffer.from(bytes);
    const sha256 = createHash('sha256').update(body).digest('hex');
    const key = env[tgt.vars.secretKey] || '';
    if (!tgt.ref || !key) throw new Error(`${tgt.vars.ref} and ${tgt.vars.secretKey} are needed for an upload`);
    try {
      const res = await fetch(`https://${tgt.ref}.supabase.co/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST', body, signal: AbortSignal.timeout(120000),
        headers: { authorization: 'Bearer ' + key, apikey: key, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
      });
      if (!res.ok) throw Object.assign(new Error(`upload refused: HTTP ${res.status}`), { final: res.status < 500 && ![408, 429].includes(res.status) });
    } catch (e) { throw Object.assign(new Error(safe((e && e.message) || e)), { again: !(e && e.final) }); }
    return { ok: true, storage_path: path, sha256 };
  }

  // a read for the commands that must look before they claim (seo resume by command): the rows of one select, a failure throws
  async function rows(q) { return must(sql.rows(q)).rows; }

  return { call, upload, rows, setRun, worker, get runId() { return run; } };
}
