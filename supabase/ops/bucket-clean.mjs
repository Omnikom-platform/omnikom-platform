// bucket-clean: remove every storage object under <workspace uuid>/ in the staging bucket 'audit' (JOB-7 step 11: a TEST client's run files).
//   node tools/with-env.mjs "<env file>" -- node supabase/ops/bucket-clean.mjs --target staging --workspace <uuid> [--dry]
// Reads storage.objects over STAGING_DB_URL (one read-only transaction, promote-check.mjs's helper; SQL deletes on storage.objects are
// refused by Supabase) and removes by the Storage API: DELETE /storage/v1/object/audit, {prefixes: [...]} in batches of 100, with
// STAGING_SUPABASE_REF and STAGING_SUPABASE_SECRET_KEY read by name and never printed.
// Exit 2 before any read or write when: --target is not staging (or STAGING_DB_URL is a PROD_ url); --workspace is not exactly one uuid;
// any other flag is given (the bucket is a constant, there is no flag); or the workspace's client name (public.workspaces.name) does not
// start with "TEST " (real clients are on staging too; no flag overrides this). A listed name that does not start with <uuid>/ is never sent.
// Exit 3 BLOCKED: a STAGING_ name is unset. Exit 1: the API refused, or objects are left after the delete. Exit 0: "left: 0" (or --dry).
// UNPROVEN: the real Storage API call; the tests use a fake fetch. JOB-7 step X1 runs it (--dry, then real) on the TEST workspace.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { psqlReadOnly } from './promote-check.mjs';
import { stagingDbUrl } from '../tests/e2e-cleanup.mjs';

const BUCKET = 'audit';
const BATCH = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USAGE = 'usage: bucket-clean.mjs --target staging --workspace <uuid> [--dry]';

function parse(argv) {
  const o = { target: null, workspace: null, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry' && !o.dry) o.dry = true;
    else if ((a === '--target' || a === '--workspace') && o[a.slice(2)] === null && i + 1 < argv.length) o[a.slice(2)] = argv[++i];
    else return null;
  }
  return o;
}

export async function main(argv, env = process.env, log = console.log, err = console.error, deps = {}) {
  const exec = deps.exec || psqlReadOnly, doFetch = deps.fetch || globalThis.fetch;
  const o = parse(argv);
  if (!o) { err(USAGE); return 2; }
  const { target, workspace: ws, dry } = o;
  if (target !== 'staging') { err('REFUSED: --target must be staging'); return 2; }
  if (!UUID.test(ws || '')) { err('REFUSED: --workspace must be exactly one uuid'); return 2; }
  let url;
  try { url = stagingDbUrl(env); } catch (e) {
    if (String(e.message).startsWith('BLOCKED')) { err('BLOCKED: set STAGING_SUPABASE_REF and STAGING_DB_URL (read by name)'); return 3; }
    err(String(e.message)); return 2;
  }
  const ref = env.STAGING_SUPABASE_REF, key = env.STAGING_SUPABASE_SECRET_KEY;
  if (!key) { err('BLOCKED: set STAGING_SUPABASE_SECRET_KEY (read by name)'); return 3; }
  const read = sql => { try { return JSON.parse(exec(url, sql)); } catch (e) { throw new Error('cannot read STAGING_DB_URL: ' + String(e.message).split(url).join('<db url>').slice(0, 200)); } };
  const list = () => read("select coalesce(json_agg(name order by name), '[]') from storage.objects where bucket_id = '" + BUCKET + "' and name like '" + ws + "/%';")
    .filter(n => typeof n === 'string').filter(n => n.startsWith(ws + '/'));
  try {
    const found = read("select coalesce(json_agg(name), '[]') from public.workspaces where id = '" + ws + "';");
    if (found.length !== 1) { err('REFUSED: no such workspace'); return 2; }
    const wsName = String(found[0] || '');
    if (!wsName.startsWith('TEST ')) { err('REFUSED: the workspace is not a TEST client (its name does not start with "TEST "); nothing listed, nothing removed'); return 2; }
    const names = list();
    log('objects under ' + ws + '/: ' + names.length);
    if (dry) return 0;
    for (let i = 0; i < names.length; i += BATCH) {
      const r = await doFetch('https://' + ref + '.supabase.co/storage/v1/object/' + BUCKET, {
        method: 'DELETE', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: names.slice(i, i + BATCH) }),
      });
      if (!r.ok) { err('the Storage API refused a delete batch: status ' + r.status); return 1; }
    }
    const left = list().length;
    log('left: ' + left);
    return left === 0 ? 0 : 1;
  } catch (e) { err(String(e.message).split(key).join('***').slice(0, 300)); return 2; }
}

if (realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exit(await main(process.argv.slice(2)));
