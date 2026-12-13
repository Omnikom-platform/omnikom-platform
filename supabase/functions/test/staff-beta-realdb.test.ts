// staff-beta run actions on the REAL schema (migrations 43, 56, 57, 58): doc_link and run_resume through the door, with a real run and a real document. TEST rows only.
// The fake storage records every signing (harness.mjs: buckets 'media' and 'audit'). Tests are tagged [RUNDB] (FN_TEST_FILTER="[RUNDB]").
import { handle } from '../staff-beta/index.ts';
import { asCaller } from '../_shared/db.ts';
import { assert, call, eq, fake, mint, SUB, securityEvents, sessionOf, t, withSql } from './util.ts';

const door = (who: Parameters<typeof call>[3], body: Record<string, unknown>) => call(handle, 'staff-beta', body, who);
const STAFF: { sub: string; aal: string; role: string; email: string; session_id: string } = { sub: SUB.staff, aal: 'aal2', role: 'authenticated', email: 'staff@test', session_id: sessionOf(SUB.staff) };
const closeWindows = () => withSql(sql => sql`delete from public.staff_access where user_id = ${SUB.staff}::uuid`);
const openWindow = () => withSql(sql => sql`select service.staff_open(${STAFF}::jsonb, 'TEST door: run actions on the real schema', 5)`);
const count = (q: string, ...v: unknown[]) => withSql(async sql => (await sql.unsafe(q, v))[0].n as number);
const signedAudit = async () => ((await fake.recorded()) as unknown as { signed: { path: string; bucket: string; expiresIn: number | null }[] }).signed.filter(s => s.bucket === 'audit');

/** a TEST client with a run the worker holds, a step, a document with a file and a step document; the run is then put in the state asked for */
async function fixture(slug: string, state: 'waiting_person' | 'running' | 'done') {
  const made = await door('staff', { action: 'add_client', name: 'TEST ' + slug, industry: 'real-estate-agent', slug });
  eq(made.status, 200, 'add_client: ' + made.text);
  const ws = String(made.json?.id);
  const q = await door('staff', { action: 'queue_run', workspace: ws });
  eq(q.status, 200, 'queue_run: ' + q.text);
  const run = String(q.json?.id);
  const path = ws + '/' + run + '/audit.pdf';
  await withSql(async sql => {
    await sql`update public.audit_runs set state = 'running', worker = 't-door', started_at = now(), heartbeat_at = now() where id = ${run}::uuid`;
    await sql`select service.run_step(${run}::uuid, 't-door', 'collect-serp', 'demand', 'serp', 'done', null, now(), now(), 'TEST')`;
    await sql`select service.run_document(${run}::uuid, 't-door', 'pdf', 'audit', null, ${path}, ${'a'.repeat(64)})`;
    await sql`insert into public.audit_documents (run_id, workspace_id, step, kind, name, body) values (${run}::uuid, ${ws}::uuid, 'collect-serp', 'ranks', '', '{"a":1}'::jsonb)`;
    if (state === 'waiting_person') await sql`update public.audit_runs set state = 'waiting_person', waiting_for = 'TEST need', worker = null where id = ${run}::uuid`;
    if (state === 'done') await sql`update public.audit_runs set state = 'done', finished_at = now() where id = ${run}::uuid`;
  });
  const doc = await withSql(async sql => (await sql`select id from public.audit_documents where run_id = ${run}::uuid and storage_path is not null`)[0].id as string);
  return { ws, run, doc, path, slug };
}
const cleanup = (slug: string) => withSql(sql => sql`delete from public.workspaces where slug = ${slug}`);

t('[RUNDB] doc_link: a REAL document and a login that is not staff, staff at aal1 or staff with no window = 404, one refused event each (fn doc-link), nothing signed, no audit row', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-doc-wall';
  try {
    const f = await fixture(slug, 'running');
    const logins: [string, () => Promise<Parameters<typeof call>[3]>, string][] = [
      ['owner', async () => 'owner-a', SUB['owner-a']], ['nobody', async () => 'nobody', SUB.nobody], ['staff aal1', async () => ({ token: await mint('staff', { aal: 'aal1' }) }), SUB.staff],
    ];
    await fake.reset();
    for (const [name, who, actor] of logins) {
      const before = await securityEvents({ actor, code: 'S-NOT-FOUND', kind: 'refused' });
      const r = await door(await who(), { action: 'doc_link', document: f.doc });
      eq(r.status, 404, name + ': ' + r.text); eq(r.json?.code, 'S-NOT-FOUND', name + ' code');
      eq((await securityEvents({ actor, code: 'S-NOT-FOUND', kind: 'refused' })) - before, 1, name + ': exactly one refused event');
    }
    await closeWindows();
    const before = await securityEvents({ actor: SUB.staff, code: 'S-NOT-FOUND', kind: 'refused' });
    const r = await door('staff', { action: 'doc_link', document: f.doc });
    eq(r.status, 404, 'no window: ' + r.text);
    eq((await securityEvents({ actor: SUB.staff, code: 'S-NOT-FOUND', kind: 'refused' })) - before, 1, 'no window: exactly one refused event');
    eq((await signedAudit()).length, 0, 'nothing was signed');
    eq(await count(`select count(*)::int as n from public.audit_log where action = 'doc-link'`), 0, 'no doc-link audit row');
  } finally { await cleanup(slug); await closeWindows(); }
});

t('[RUNDB] doc_link: staff with a window on a real document = 200 { url, seconds: 300 }, one doc-link audit row, the path signed from the audit bucket', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-doc-ok';
  try {
    const f = await fixture(slug, 'running');
    await fake.reset();
    const r = await door('staff', { action: 'doc_link', document: f.doc });
    eq(r.status, 200, 'doc_link: ' + r.text); eq(r.json?.seconds, 300, 'seconds'); eq(typeof r.json?.url, 'string', 'url');
    const s = await signedAudit();
    eq(s.length, 1, 'one signing in the audit bucket'); eq(s[0].path, f.path, 'that file'); eq(s[0].expiresIn, 300, '300 s');
    eq(await count(`select count(*)::int as n from public.audit_log where action = 'doc-link' and target = $1 and detail ->> 'seconds' = '300' and workspace_id = $2`, f.doc, f.ws), 1, 'one doc-link audit row');
    assert(((await withSql(sql => sql`select detail ->> 'path' as p from public.audit_log where action = 'doc-link' and target = ${f.doc}`)) as { p: string }[])[0].p === f.path, 'the audit row holds the path');
  } finally { await cleanup(slug); await closeWindows(); }
});

t('[RUNDB] run_resume: a waiting_person run = 204 and queued again; a run in any other state is refused and unchanged', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-resume';
  try {
    const f = await fixture(slug, 'running');
    const bad = await door('staff', { action: 'run_resume', run: f.run });
    eq(bad.status, 400, 'a running run is not a resume: ' + bad.text);
    eq(await count(`select count(*)::int as n from public.audit_runs where id = $1 and state = 'running'`, f.run), 1, 'still running');
    eq(await count(`select count(*)::int as n from public.audit_log where action = 'run-resume' and target = $1`, f.run), 0, 'no audit row for a refusal');
    await withSql(sql => sql`update public.audit_runs set state = 'done', finished_at = now() where id = ${f.run}::uuid`);
    eq((await door('staff', { action: 'run_resume', run: f.run })).status, 400, 'a done run is not a resume');
    await withSql(sql => sql`update public.audit_runs set state = 'waiting_person', waiting_for = 'TEST need', finished_at = null, worker = null where id = ${f.run}::uuid`);
    const ok = await door('staff', { action: 'run_resume', run: f.run });
    eq(ok.status, 204, 'waiting_person: ' + ok.text);
    eq(await count(`select count(*)::int as n from public.audit_runs where id = $1 and state = 'queued' and waiting_for is null`, f.run), 1, 'queued again');
    eq(await count(`select count(*)::int as n from public.audit_log where action = 'run-resume' and target = $1`, f.run), 1, 'one run-resume audit row');
  } finally { await cleanup(slug); await closeWindows(); }
});

t('[RUNDB] run_resume: a login that is not staff, staff at aal1 or with no window = 404 and one refused event (fn run-resume); the run stays waiting', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-resume-wall';
  try {
    const f = await fixture(slug, 'waiting_person');
    const logins: [string, () => Promise<Parameters<typeof call>[3]>, string][] = [
      ['owner', async () => 'owner-a', SUB['owner-a']], ['nobody', async () => 'nobody', SUB.nobody], ['staff aal1', async () => ({ token: await mint('staff', { aal: 'aal1' }) }), SUB.staff],
    ];
    for (const [name, who, actor] of logins) {
      const before = await securityEvents({ actor, code: 'S-NOT-FOUND', kind: 'refused' });
      const r = await door(await who(), { action: 'run_resume', run: f.run });
      eq(r.status, 404, name + ': ' + r.text);
      eq((await securityEvents({ actor, code: 'S-NOT-FOUND', kind: 'refused' })) - before, 1, name + ': exactly one refused event');
    }
    await closeWindows();
    const before = await securityEvents({ actor: SUB.staff, code: 'S-NOT-FOUND', kind: 'refused' });
    eq((await door('staff', { action: 'run_resume', run: f.run })).status, 404, 'no window');
    eq((await securityEvents({ actor: SUB.staff, code: 'S-NOT-FOUND', kind: 'refused' })) - before, 1, 'no window: one refused event');
    eq(await count(`select count(*)::int as n from public.audit_runs where id = $1 and state = 'waiting_person'`, f.run), 1, 'still waiting');
    eq(await count(`select count(*)::int as n from public.audit_log where action = 'run-resume' and target = $1`, f.run), 0, 'no audit row');
  } finally { await cleanup(slug); await closeWindows(); }
});

t('[RUNDB] audit_documents.step is read under RLS: staff with a window sees the step of a step document, another login sees no row', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-step';
  try {
    const f = await fixture(slug, 'running');
    const read = (claims: typeof STAFF) => withSql(sql => asCaller(sql, claims, tx => tx`select step, kind from public.audit_documents where run_id = ${f.run}::uuid order by kind`));
    const rows = await read(STAFF) as { step: string | null; kind: string }[];
    eq(JSON.stringify(rows), JSON.stringify([{ step: null, kind: 'pdf' }, { step: 'collect-serp', kind: 'ranks' }]), 'staff reads the step column: the run-level file has none, the step document names its step');
    eq((await read({ ...STAFF, sub: SUB['owner-a'] }) as unknown[]).length, 0, 'an owner reads no row');
    eq((await read({ ...STAFF, aal: 'aal1' }) as unknown[]).length, 0, 'staff at aal1 reads no row');
    await closeWindows();
    eq((await read(STAFF) as unknown[]).length, 0, 'staff with no window reads no row');
  } finally { await cleanup(slug); await closeWindows(); }
});
