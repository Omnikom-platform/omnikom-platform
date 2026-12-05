// Tests for lib/run-sink.mjs (job 5a-2): the real sink of the run writer. A fake psql (deps.spawn) and a fake fetch; no database, no network.
// Keys are generated at run time and only by name in the environment; the tests prove none of them reaches an answer.
import { randomBytes, createHash } from 'node:crypto';

export async function runSinkTests({ check, lib }) {
  const { makeRunSink } = await lib('run-sink.mjs');
  const { Blocked } = await lib('errors.mjs');
  const RUN = '33333333-3333-4333-8333-333333333333', WS = '44444444-4444-4444-8444-444444444444';
  const KEY = 'sk-' + randomBytes(12).toString('hex'), PW = 'pw' + randomBytes(8).toString('hex');
  const env = { STAGING_DB_URL: `postgres://u:${PW}@db.staging.test:5432/postgres`, STAGING_SUPABASE_REF: 'abcdref', STAGING_SUPABASE_SECRET_KEY: KEY };
  const world = ({ failSql = false, failFetch = false, value = WS } = {}) => {
    const sql = [], fetches = [];
    const spawn = (cmd, args, o) => {
      const input = String((o && o.input) || ''); sql.push(input);
      if (failSql) return { status: 1, stdout: '', stderr: `psql: error: connection to server failed ${PW} ${KEY}`, error: undefined };
      return { status: 0, stdout: JSON.stringify([{ v: value }]) + '\n', stderr: '' };
    };
    const fetch = async (url, init) => { fetches.push({ url, init }); return failFetch ? { ok: false, status: 500, text: async () => `boom ${KEY}` } : { ok: true, status: 200, text: async () => '{}' }; };
    return { sql, fetches, spawn, fetch };
  };
  const mk = (w, extra = {}) => makeRunSink({ env, spawn: w.spawn, fetch: w.fetch, runId: RUN, worker: 'w1', ...extra });
  const docs = [{ kind: 'evidence', name: 'serp/out.json', body: { a: 1 } }];
  const said = (name, ok, d = '') => check('run-sink: ' + name, ok === true, d);

  // call: one select service.<fn>(named arguments); p_documents goes as jsonb
  { const w = world(), s = mk(w), r = await s.call('run_step', { p_run: RUN, p_worker: 'w1', p_step: 'serp', p_state: 'done', p_documents: docs });
    const q = w.sql.join('\n');
    said('call runs select service.run_step with the run as uuid and p_documents as jsonb', r === WS && /select service\.run_step\(/.test(q) && q.includes(`p_run => '${RUN}'::uuid`) && q.includes("p_state => 'done'") && q.includes(`p_documents => '${JSON.stringify(docs)}'::jsonb`), q.slice(0, 300)); }
  { const w = world(), s = mk(w); await s.call('run_step', { p_run: RUN, p_step: 'a', p_documents: [] });
    said('an empty p_documents is still sent as []', w.sql.join('').includes("p_documents => '[]'::jsonb"), w.sql.join('').slice(0, 200)); }
  // upload: private bucket 'audit', path <workspace>/<run>/<step>/<path>, sha256 of the BYTES
  const bytes = Buffer.from([0xff, 0xfe, 0x41, 0x80, 0x00, 0x7f]);
  { const w = world(), s = mk(w), r = await s.upload('serp/big/out.bin', bytes), f = w.fetches[0];
    const want = `${WS}/${RUN}/serp/big/out.bin`;
    said('upload puts the bytes to the audit bucket at workspace/run/step/path with the key by header', !!f && f.url === `https://abcdref.supabase.co/storage/v1/object/audit/${want}` && f.init.method === 'POST' && Buffer.compare(Buffer.from(f.init.body), bytes) === 0
      && f.init.headers.authorization === 'Bearer ' + KEY && f.init.headers.apikey === KEY, f && f.url);
    said('upload answers storage_path (no bucket) and the sha256 of the bytes', r.storage_path === want && r.sha256 === createHash('sha256').update(bytes).digest('hex'), JSON.stringify(r)); }
  { const w = world(), s = mk(w), r = await s.upload('run/seo-run.json', Buffer.from('{}'));
    said('a run-level file lands under <workspace>/<run>/run/<file>', r.storage_path === `${WS}/${RUN}/run/seo-run.json`, JSON.stringify(r)); }
  { const w = world(), s = mk(w, { workspaceId: WS });
    await s.upload('x/y.txt', Buffer.from('a'));
    said('a given workspace id is used and no database is asked for it', w.sql.length === 0, String(w.sql.length)); }
  // the wall and the secrets
  for (const t of ['production', 'local']) {
    let e; try { makeRunSink({ env: { ...env, PROD_DB_URL: env.STAGING_DB_URL + 'x' }, target: t, spawn: world().spawn, fetch: world().fetch, runId: RUN }); } catch (x) { e = x; }
    said('target ' + t + ' is refused (Blocked)', e instanceof Blocked, String(e)); }
  { let e; try { makeRunSink({ env, spawn: world().spawn, fetch: world().fetch, runId: 'not-a-uuid' }); } catch (x) { e = x; } said('a run id that is no uuid is refused', !!e, String(e)); }
  // ONE meaning (head 07:18): call and upload THROW on any failure, the refusal text in the message; they never answer { ok: false } (the writer acks a call that returns)
  const thrown = async fn => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, message: String((e && e.message) || e) }; } };
  { const w = world({ failSql: true, failFetch: true }), s = mk(w), c = await thrown(() => s.call('run_step', { p_run: RUN })), u = await thrown(() => s.upload('a/b', Buffer.from('z')));
    const all = JSON.stringify([c, u]);
    said('a failed call and a failed upload THROW (never answer ok:false) and carry no key or password', c.ok === false && u.ok === false && !all.includes(KEY) && !all.includes(PW), all.slice(0, 300)); }
  { const w = world({ failSql: true }), s = mk(w), c = await thrown(() => s.call('run_step', { p_run: RUN }));
    said('a refusal of the database is in the error message', c.ok === false && /could not connect to the database/.test(c.message), c.message); }
  { const w = world({ failFetch: true }), s = mk(w, { workspaceId: WS }), u = await thrown(() => s.upload('a/b', Buffer.from('z')));
    said('an upload the storage refuses throws with the HTTP status', u.ok === false && /HTTP 500/.test(u.message), u.message); }
  { const w = world(), s = mk(w), r = await s.call('run_step', { p_run: RUN }); said('a good call answers the function value and does not throw', r === WS, JSON.stringify(r)); }
  // job 10b: call RETURNS the value (scalar form of makeSql): the id of run_import, the state of run_end, null for a void function
  { const w = world({ value: RUN }), s = mk(w, { runId: undefined }), id = await s.call('run_import', { p_workspace: WS, p_position: {}, p_started: '2026-12-01T00:00:00.000Z', p_worker: 'import:t', p_again: false });
    said('call answers the value the function returned (run_import: the run id)', id === RUN && /select service\.run_import\(/.test(w.sql.join('')), JSON.stringify([id, w.sql.join('').slice(0, 120)])); }
  { const w = world({ value: null }), s = mk(w), r = await s.call('run_beat', { p_run: RUN, p_worker: 'w1' }); said('a void function answers null', r === null, JSON.stringify(r)); }
  { const w = world({ value: 'done' }), s = mk(w), r = await s.call('run_end', { p_run: RUN, p_worker: 'w1', p_state: 'done' }); said('run_end answers its state text', r === 'done', JSON.stringify(r)); }
  // job 10b: built with no run id (the import): upload and every call but run_import throw until setRun binds the id; a second different id is refused
  { const w = world({ value: RUN }), s = mk(w, { runId: undefined, workspaceId: WS });
    const u = await thrown(() => s.upload('a/b', Buffer.from('z'))), c = await thrown(() => s.call('run_step', { p_run: RUN })), n0 = w.fetches.length + w.sql.length;
    said('unbound: an upload and a call other than run_import throw and send nothing', u.ok === false && c.ok === false && /run_import|setRun|run id/.test(u.message + c.message) && n0 === 0, JSON.stringify([u, c, n0]));
    const id = await s.call('run_import', { p_workspace: WS, p_position: {}, p_started: 'x', p_worker: 'import:t' });
    s.setRun(id);
    const r = await s.upload('s1/a.json', Buffer.from('{}'));
    said('after setRun the upload lands at <workspace>/<run>/<name> once', r.storage_path === WS + '/' + RUN + '/s1/a.json' && w.fetches[0].url.endsWith('/audit/' + WS + '/' + RUN + '/s1/a.json') && w.fetches[0].url.split(RUN).length === 2 && w.fetches[0].url.split(WS).length === 2, JSON.stringify([r, w.fetches[0] && w.fetches[0].url]));
    const again = await thrown(async () => s.setRun('55555555-5555-4555-8555-555555555555')), same = await thrown(async () => s.setRun(RUN)), bad = await thrown(async () => mk(w, { runId: undefined }).setRun('nope'));
    said('setRun refuses a second different id and a non-uuid; the same id again is harmless', again.ok === false && same.ok === true && bad.ok === false, JSON.stringify([again, same, bad])); }
}
