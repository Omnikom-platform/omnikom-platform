// staff-beta: the two actions of the run screen (BETA 6c). run_resume = service.run_resume with the caller's claims (the wall is in the database).
// doc_link: (1) the caller reads the document row under its OWN role (RLS: staff + aal2 + an open window, so anyone else sees no row: 404),
// (2) the row's path must sit under "<workspace_id>/<run_id>/" of that same row, (3) service.doc_link writes the audit_log row ('doc-link') and returns the path (no row = no link),
// (4) only then is the path signed, from the bucket 'audit', for 300 s with the service key. It runs on the press only; the page's re-read never calls it.
import { asCaller } from '../_shared/db.ts';
import type { Ctx } from '../_shared/dashboard.ts';
import { json, noContent, problem, type Fields } from '../_shared/http.ts';
import { signDownload, storageCfg } from '../_shared/storage.ts';

export const DOC_LINK_SECONDS = 300;
type DocRow = { id: string; workspace_id: string; run_id: string; storage_path: string | null };
export type Sign = (path: string, seconds: number, bucket: string) => Promise<string | null>;

const defaultSign: Sign = async (path, seconds, bucket) => {
  const cfg = storageCfg();
  return cfg ? await signDownload(cfg, path, seconds, bucket) : null;
};
const NOT_FOUND = () => problem(404, 'S-NOT-FOUND', 'Not found.');
/** the path is a file of its own run: <workspace>/<run>/<name>, with no dot segment */
const inside = (path: string, ws: string, run: string) => path.startsWith(ws + '/' + run + '/') && path.length > ws.length + run.length + 2 && !path.split('/').some(s => s === '..' || s === '.' || s === '');

export async function docLink(c: Ctx, f: Fields, sign: Sign = defaultSign): Promise<Response | null> {
  const doc = f.uuid('document');
  if (f.problems.length || !doc) return null;
  const [row] = (await asCaller(c.sql, c.jwtClaims, tx => tx`select id, workspace_id, run_id, storage_path from public.audit_documents where id = ${doc}::uuid`)) as DocRow[];
  if (!row || typeof row.storage_path !== 'string') return NOT_FOUND();
  c.workspace = row.workspace_id;
  if (!inside(row.storage_path, row.workspace_id, row.run_id)) return NOT_FOUND();
  const [r] = await c.sql`select service.doc_link(${c.jwtClaims}::jsonb, ${doc}::uuid) as path`;
  const path = r?.path;
  if (typeof path !== 'string' || !inside(path, row.workspace_id, row.run_id)) return NOT_FOUND();
  const url = await sign(path, DOC_LINK_SECONDS, 'audit');
  if (!url) return problem(502, 'STORAGE', 'The file link could not be made. Try again.');
  return json(200, { url, seconds: DOC_LINK_SECONDS });
}

export async function runResume(c: Ctx, f: Fields): Promise<Response | null> {
  const run = f.uuid('run');
  if (f.problems.length || !run) return null;
  await c.sql`select service.run_resume(${c.jwtClaims}::jsonb, ${run}::uuid)`;
  return noContent();
}
