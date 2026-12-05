// The real sink of the run writer (job 5a-2). Staging only (beta): the production port replaces it with a signed machine call.
//   call(fn, args)       select service.<fn>(named => value, ...) over psql (makeSql, STAGING_DB_URL by name); answers { ok:true }; THROWS on any failure (the refusal text in the message)
//   upload(relPath, bytes)  puts the bytes to the private bucket 'audit' at <workspace_id>/<run_id>/<relPath> (STAGING_SUPABASE_REF, STAGING_SUPABASE_SECRET_KEY by name);
//                        answers { ok:true, storage_path (no bucket), sha256 of the bytes } ; THROWS on any failure
// No answer carries a key, a password or a response body. UNPROVEN until job 7: a real write to staging (the audit_runs.workspace_id lookup and the bucket are the contract's, not yet run).
import { createHash } from 'node:crypto';
import { Blocked, Usage } from './errors.mjs';
import { resolveTarget } from './target.mjs';
import { makeSql, lit, uuidLit, jsonLit } from './sql.mjs';
import { isUuid } from './args.mjs';
import { redact } from './redact.mjs';

export const BUCKET = 'audit';

const valueLit = (k, v) => {
  if (v === null || v === undefined) return 'null';
  if (k === 'p_run') return uuidLit(v);
  if (typeof v === 'object') return jsonLit(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return lit(v);
};

export function makeRunSink({ env = process.env, spawn, fetch = globalThis.fetch, runId, worker = null, workspaceId = null, target = 'staging' } = {}) {
  if (target !== 'staging') throw new Blocked('the run sink writes to staging only (beta): it runs for --target staging and for no other target', 'use --target staging');
  if (!isUuid(runId)) throw new Usage('the run sink needs OMNIKOM_RUN_ID, a uuid');
  const tgt = resolveTarget('staging', env);
  const sql = makeSql({ url: tgt.dbUrl, spawn, env });
  const safe = text => redact(String(text), env).slice(0, 300);
  let ws = workspaceId;

  async function call(fn, args = {}) {
    if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Usage('the sink calls a service function by its plain name');
    const list = Object.entries(args).map(([k, v]) => {
      if (!/^p_[a-z0-9_]+$/.test(k)) throw new Usage('a sink argument is named p_<name>');
      return `${k} => ${valueLit(k, v)}`;
    });
    const r = sql.exec(`select service.${fn}(${list.join(', ')});`);
    if (!r.ok) throw new Error(safe(r.message));   // one meaning: a failure throws, the refusal text in the message
    return { ok: true, message: '' };
  }

  function workspace() {
    if (ws) return ws;
    const r = sql.scalar(`select workspace_id from public.audit_runs where id = ${uuidLit(runId)}`);
    if (!r.ok || !isUuid(r.value)) return null;
    return (ws = r.value);
  }

  async function upload(relPath, bytes) {
    const rel = String(relPath || '');
    if (!rel || rel.startsWith('/') || rel.split('/').some(s => s === '' || s === '..')) throw new Usage('an upload path is relative, with no empty or .. part');
    const w = workspace();
    if (!w) throw new Error('could not read the workspace of the run');
    const path = `${w}/${runId}/${rel}`;
    const body = Buffer.from(bytes);
    const sha256 = createHash('sha256').update(body).digest('hex');
    const key = env[tgt.vars.secretKey] || '';
    if (!tgt.ref || !key) throw new Error(`${tgt.vars.ref} and ${tgt.vars.secretKey} are needed for an upload`);
    try {
      const res = await fetch(`https://${tgt.ref}.supabase.co/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST', body, signal: AbortSignal.timeout(120000),
        headers: { authorization: 'Bearer ' + key, apikey: key, 'content-type': 'application/octet-stream', 'x-upsert': 'true' },
      });
      if (!res.ok) throw new Error(`upload refused: HTTP ${res.status}`);
    } catch (e) { throw new Error(safe((e && e.message) || e)); }
    return { ok: true, storage_path: path, sha256 };
  }

  return { call, upload, worker, runId };
}
