// staff-beta run actions (BETA 6c): run_resume and doc_link, against a FAKE database (the real-database run follows the 58b-2 rebase, in one ticket).
// The fake answers by the text of the statement and logs every one, so the order (read as the caller, record, then sign) and the absence of a call can be read. TEST rows only.
import { docLink, runResume } from '../staff-beta/run-actions.ts';
import { Fields } from '../_shared/http.ts';
import { assert, eq, t } from './util.ts';

const WS = 'aaaaaaaa-0000-4000-8000-000000000001', RUN = 'bbbbbbbb-0000-4000-8000-000000000002', DOC = 'cccccccc-0000-4000-8000-000000000003';
const GOOD = WS + '/' + RUN + '/audit.pdf';
type Row = { id: string; workspace_id: string; run_id: string; storage_path: string | null };
type Fake = { log: string[]; roles: string[] };

function fake(o: { row?: Row | null; path?: string; recordFails?: boolean; resumeFails?: boolean }) {
  const f: Fake = { log: [], roles: [] };
  const q = (s: TemplateStringsArray, ..._v: unknown[]) => {
    const text = s.join('?'); f.log.push(text.replace(/\s+/g, ' ').trim());
    if (/from public.audit_documents/.test(text)) return Promise.resolve(o.row ? [o.row] : []);
    if (/service.doc_link/.test(text)) return o.recordFails ? Promise.reject(Object.assign(new Error('S-NOT-FOUND'), { code: 'P0002' })) : Promise.resolve([{ path: o.path ?? o.row?.storage_path }]);
    if (/service.run_resume/.test(text)) return o.resumeFails ? Promise.reject(Object.assign(new Error('S-NOT-FOUND'), { code: 'P0002' })) : Promise.resolve([{}]);
    return Promise.resolve([{}]);
  };
  q.unsafe = (text: string) => { f.roles.push(text); return Promise.resolve([]); };
  q.begin = (fn: (tx: unknown) => unknown) => fn(q);
  const c = { sql: q, jwtClaims: { sub: 'u', aal: 'aal2', role: 'authenticated', email: null }, workspace: null as string | null };
  return { f, c };
}
const row = (p: Partial<Row> = {}): Row => ({ id: DOC, workspace_id: WS, run_id: RUN, storage_path: GOOD, ...p });
const signer = () => { const calls: { path: string; seconds: number; bucket: string }[] = []; return { calls, sign: async (path: string, seconds: number, bucket: string) => { calls.push({ path, seconds, bucket }); return 'https://signed.test/' + path; } }; };
const body = (d: Record<string, unknown>) => new Fields(d);
const text = async (r: Response | null) => r ? await r.text() : '';

t('doc_link: the caller reads the row under its own role, the record is written, then the path is signed from the audit bucket for 300 s', async () => {
  const { f, c } = fake({ row: row() }); const s = signer();
  const r = await docLink(c as never, body({ document: DOC }), s.sign);
  eq(r?.status, 200, 'answers 200: ' + await text(r?.clone() ?? null));
  eq((await r!.json()).url, 'https://signed.test/' + GOOD, 'the url');
  eq(JSON.stringify(s.calls), JSON.stringify([{ path: GOOD, seconds: 300, bucket: 'audit' }]), 'one signing: that path, 300 s, bucket audit');
  assert(f.roles.some(x => /set local role authenticated/.test(x)), 'the row was read as the caller (role authenticated)');
  const iRead = f.log.findIndex(x => /from public.audit_documents/.test(x)), iRec = f.log.findIndex(x => /service.doc_link/.test(x));
  assert(iRead >= 0 && iRec > iRead, 'read first, then the record');
  eq(c.workspace, WS, 'the call is recorded against the document\'s workspace');
});

t('doc_link: a login the wall hides the row from (not staff) gets 404 and nothing is recorded or signed', async () => {
  const { f, c } = fake({ row: null }); const s = signer();
  const r = await docLink(c as never, body({ document: DOC }), s.sign);
  eq(r?.status, 404, 'status'); eq(s.calls.length, 0, 'nothing signed'); assert(!f.log.some(x => /service.doc_link/.test(x)), 'no record call');
});

t('doc_link: a path outside <workspace>/<run>/ of its own row, or with a dot or empty segment, is 404; nothing recorded or signed', async () => {
  for (const p of ['bbbbbbbb-0000-4000-8000-0000000000ff/' + RUN + '/audit.pdf', WS + '/dddddddd-0000-4000-8000-0000000000ee/audit.pdf', WS + '/' + RUN, '../' + GOOD, WS + '/' + RUN + '/../' + RUN + '/audit.pdf', WS + '/' + RUN + '/./audit.pdf', WS + '/' + RUN + '//audit.pdf', WS + '/' + RUN + '/']) {
    const { f, c } = fake({ row: row({ storage_path: p }) }); const s = signer();
    const r = await docLink(c as never, body({ document: DOC }), s.sign);
    eq(r?.status, 404, 'status for ' + p); eq(s.calls.length, 0, 'nothing signed for ' + p); assert(!f.log.some(x => /service.doc_link/.test(x)), 'no record for ' + p);
  }
});

t('doc_link: a document with a body (no file) is 404; a missing or bad id is 400', async () => {
  const { c } = fake({ row: row({ storage_path: null }) }); const s = signer();
  eq((await docLink(c as never, body({ document: DOC }), s.sign))?.status, 404, 'no file');
  const g = fake({ row: row() }); const fl = body({ document: 'nope' });
  eq(await docLink(g.c as never, fl, s.sign), null, 'null: the caller answers 400 from the problems'); assert(fl.problems.length > 0, 'a problem is listed'); eq(s.calls.length, 0, 'nothing signed');
});

t('doc_link: when the record is refused or fails, no link is signed (no row = no link)', async () => {
  const { c } = fake({ row: row(), recordFails: true }); const s = signer(); let threw = false;
  try { await docLink(c as never, body({ document: DOC }), s.sign); } catch { threw = true; }
  assert(threw, 'the refusal reaches the door'); eq(s.calls.length, 0, 'nothing signed');
});

t('doc_link: the path the record returns is what is signed, and it too must sit under <workspace>/<run>/', async () => {
  const { c } = fake({ row: row(), path: 'bbbbbbbb-0000-4000-8000-0000000000ff/x/a.pdf' }); const s = signer();
  const r = await docLink(c as never, body({ document: DOC }), s.sign);
  eq(r?.status, 404, 'a returned path of another workspace'); eq(s.calls.length, 0, 'nothing signed');
});

t('doc_link: Storage not signing is 502 STORAGE', async () => {
  const { c } = fake({ row: row() });
  const r = await docLink(c as never, body({ document: DOC }), async () => null);
  eq(r?.status, 502, 'status');
});

t('run_resume: calls service.run_resume with the caller\'s claims and the run; 204; a refusal reaches the door; a bad id is not called', async () => {
  const { f, c } = fake({}); 
  const r = await runResume(c as never, body({ run: RUN }));
  eq(r?.status, 204, 'status'); assert(f.log.some(x => /service.run_resume/.test(x)), 'the database function was called');
  const bad = fake({ resumeFails: true }); let threw = false;
  try { await runResume(bad.c as never, body({ run: RUN })); } catch { threw = true; }
  assert(threw, 'a non-staff refusal is not swallowed');
  const g = fake({}); const fl = body({ run: 'x' });
  eq(await runResume(g.c as never, fl), null, 'bad id: null'); eq(g.f.log.length, 0, 'no statement');
});
