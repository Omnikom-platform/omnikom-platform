// staff-beta: the staff tool's one door to the 10 beta functions (migrations 43, 56, 57). The walls are in the database (tenancy.test.sql T56/T57); these tests prove the function
// passes the verified claims on, calls the right function with the right arguments, answers the documented shapes and refuses what it must: a login that is not staff, staff at aal1 and
// staff without an open window all get 404 S-NOT-FOUND (staff_open and staff_close need staff at aal2 only), an action that is not in the table is 400, and nothing is written by a refused call. TEST rows only.
import { handle } from '../staff-beta/index.ts';
import { call, eq, mint, SUB, sessionOf, t, withSql } from './util.ts';

const ACTIONS = ['add_client', 'client_board', 'client_data', 'remove_test_client', 'staff_open', 'staff_close', 'set_answer', 'confirm_answer', 'set_part', 'apply_plan', 'replan', 'queue_run', 'run_resume', 'doc_link'];
const NOBODY_ROW = '99999999-9999-4999-8999-999999999999';
const door = (who: Parameters<typeof call>[3], body: Record<string, unknown>) => call(handle, 'staff-beta', body, who);
const aal1 = async () => ({ token: await mint('staff', { aal: 'aal1' }) });
/** valid arguments for each action, so a refusal is the wall's and never a bad body */
const ARGS: Record<string, Record<string, unknown>> = {
  add_client: { name: 'TEST door refused', industry: 'real-estate-agent', slug: 'te' + 'st-door-refused' },
  client_board: {}, client_data: { workspace: NOBODY_ROW }, remove_test_client: { workspace: NOBODY_ROW }, staff_open: { reason: 'TEST door: a window that must not open', minutes: 5 }, staff_close: {},
  set_answer: { workspace: NOBODY_ROW, question: 'position.site', value: 'none', source: 'told' }, confirm_answer: { answer: NOBODY_ROW },
  set_part: { workspace: NOBODY_ROW, part: 'speed', mode: 'off', reason: 'TEST door' }, apply_plan: { workspace: NOBODY_ROW, parts: [] }, replan: { workspace: NOBODY_ROW }, queue_run: { workspace: NOBODY_ROW },
  run_resume: { run: NOBODY_ROW }, doc_link: { document: NOBODY_ROW },
};
const closeWindows = () => withSql(sql => sql`delete from public.staff_access where user_id = ${SUB.staff}::uuid`);
/** a window for the staff login as the database makes one (service.staff_open, the staff's own claims) */
const openWindow = () => withSql(sql => sql`select service.staff_open(${{ sub: SUB.staff, aal: 'aal2', role: 'authenticated', email: 'staff@test' }}::jsonb, 'TEST door: functions tests', 5)`);
const clients = (slug: string) => withSql(async sql => (await sql`select count(*)::int as n from public.workspaces where slug = ${slug}`)[0].n as number);

t('staff-beta: staff at aal2 with an open window: client_board lists the TEST client that add_client made; remove_test_client removes it', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-one';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door one', industry: 'real-estate-agent', slug });
    eq(made.status, 200, 'add_client: ' + made.text);
    const id = String(made.json?.id);
    const board = await door('staff', { action: 'client_board' });
    eq(board.status, 200, 'client_board: ' + board.text);
    const rows = (board.json?.clients as { id: string; slug: string; name: string }[]).filter(x => x.id === id);
    eq(rows.length, 1, 'the board lists the new client'); eq(rows[0].slug, slug, 'its slug'); eq(rows[0].name, 'TEST door one', 'its name');
    const one = await door('staff', { action: 'client_board', workspace: id });
    eq((one.json?.clients as unknown[]).length, 1, 'one client when one is asked for');
    const data = await door('staff', { action: 'client_data', workspace: id });
    eq(data.status, 200, 'client_data: ' + data.text); eq(data.json?.deploys_total, 0, 'a new client has no deploys'); eq(data.json?.requests_total, 0, 'no requests'); eq(Array.isArray(data.json?.measures), true, 'measures is a list');
    eq((await door('staff', { action: 'client_data' })).status, 400, 'client_data without a workspace is 400, not a database error');
    const audits = await withSql(async sql => (await sql`select count(*)::int as n from public.audit_log where action = 'client-add' and target = ${id}`)[0].n as number);
    eq(audits, 1, 'one client-add audit row');
    const gone = await door('staff', { action: 'remove_test_client', workspace: id });
    eq(gone.status, 204, 'remove_test_client: ' + gone.text); eq(await clients(slug), 0, 'the client is gone');
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

/** a second, unverified factor of the staff login and a session that used it: a session of ANOTHER factor than the one the staff row names (migration 59) */
const otherSession = '58c00001-0000-4000-8000-0000000000aa', otherFactor = '58c0f001-0000-4000-8000-0000000000aa';
const makeOtherSession = () => withSql(async sql => {
  await sql`insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (${otherFactor}::uuid, ${SUB.staff}::uuid, 'totp', 'unverified', now(), now()) on conflict (id) do nothing`;
  await sql`insert into auth.sessions (id, user_id, factor_id, aal, created_at, updated_at) values (${otherSession}::uuid, ${SUB.staff}::uuid, ${otherFactor}::uuid, 'aal2', now(), now()) on conflict (id) do nothing`;
});
const dropOtherSession = () => withSql(async sql => { await sql`delete from auth.sessions where id = ${otherSession}::uuid`; await sql`delete from auth.mfa_factors where id = ${otherFactor}::uuid`; });

t('staff-beta: staff at aal2 whose session sits on another factor gets 404; a body or header that names the paired session changes nothing', async () => {
  await closeWindows(); await openWindow(); await makeOtherSession();
  const slug = 'te' + 'st-door-session';
  try {
    // control: the paired session (the token's own) passes, so the 404 below is the factor and not a closed door (red when session_id is not sent to SQL)
    const ok = await door('staff', { action: 'client_board' });
    eq(ok.status, 200, 'the paired session: ' + ok.text);
    const wrong = { token: await mint('staff', { session_id: otherSession }) };
    const no = await door(wrong, { action: 'client_board' });
    eq(no.status, 404, 'a session of another factor: ' + no.text); eq(no.json?.code, 'S-NOT-FOUND', 'its code');
    const made = await door(wrong, { action: 'add_client', name: 'TEST door session', industry: 'real-estate-agent', slug });
    eq(made.status, 404, 'add_client on that session: ' + made.text); eq(await clients(slug), 0, 'nothing written');
    // the body or a header naming the paired session does not lend it
    const paired = sessionOf(SUB.staff);
    const viaBody = await door(wrong, { action: 'client_board', session_id: paired, claims: { session_id: paired } });
    eq(viaBody.status, 404, 'a body naming the paired session: ' + viaBody.text);
    const viaHeader = await handle(new Request('http://localhost/staff-beta', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + wrong.token, 'x-session-id': paired, session_id: paired }, body: JSON.stringify({ action: 'client_board' }) }));
    eq(viaHeader.status, 404, 'a header naming the paired session');
    // no session_id in the token at all
    const bare = await door({ token: await mint('staff', { session_id: 'none' }) }, { action: 'client_board' });
    eq(bare.status, 404, 'a token without a usable session_id: ' + bare.text);
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await dropOtherSession(); await closeWindows(); }
});

t('staff-beta: the answers, the parts and a run: set_answer, confirm_answer, set_part, apply_plan and queue_run reach the database and answer their shapes', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-two';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door two', industry: 'real-estate-agent', slug });
    const ws = String(made.json?.id);
    const a = await door('staff', { action: 'set_answer', workspace: ws, question: 'position.site', value: 'none', source: 'told', by_step: 'site' });
    eq(a.status, 200, 'set_answer: ' + a.text);
    const answer = String(a.json?.id);
    eq((await door('staff', { action: 'confirm_answer', answer })).status, 204, 'confirm_answer');
    const board = await door('staff', { action: 'client_board', workspace: ws });
    eq(JSON.stringify((board.json?.clients as { answers: unknown }[])[0].answers), JSON.stringify({ count: 1, confirmed: 1 }), 'one answer, confirmed');
    eq((await door('staff', { action: 'set_part', workspace: ws, part: 'speed', mode: 'off', reason: 'TEST door: held by the manager' })).status, 204, 'set_part');
    const p = await door('staff', { action: 'apply_plan', workspace: ws, parts: [] });
    eq(p.status, 200, 'apply_plan: ' + p.text); eq(typeof p.json?.count, 'number', 'a count');
    const r = await door('staff', { action: 'queue_run', workspace: ws });
    eq(r.status, 200, 'queue_run: ' + r.text); eq(typeof r.json?.id, 'string', 'a run id');
    eq((await door('staff', { action: 'set_part', workspace: ws, part: 'not-a-part', mode: 'on' })).status, 400, 'a part that is not one: 400, not 500');
    eq((await door('staff', { action: 'set_answer', workspace: ws, question: 'position.site', value: 'none', source: 'guess' })).status, 400, 'a source that is not one: 400');
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

t('staff-beta: a login that is not staff, staff at aal1 and staff without a window get 404 S-NOT-FOUND from every action; nothing is written', async () => {
  const slug = 'te' + 'st-door-refused';
  // a window of the staff login is open for the first three: only the claims differ, so a function that passed the wrong claims on would be seen
  const rows: [string, () => Promise<Parameters<typeof call>[3]>][] = [['owner', async () => 'owner-a'], ['nobody', async () => 'nobody'], ['staff aal1', aal1]];
  await closeWindows(); await openWindow();
  try {
    for (const action of ACTIONS) for (const [name, w] of rows) {
      const r = await door(await w(), { action, ...ARGS[action] });
      eq(r.status, 404, `${action} as ${name}: ${r.text}`); eq(r.json?.code, 'S-NOT-FOUND', `${action} as ${name}: code`);
    }
  } finally { await closeWindows(); }
  for (const action of ACTIONS) {
    if (action === 'staff_open' || action === 'staff_close') continue;
    const r = await door('staff', { action, ...ARGS[action] });
    eq(r.status, 404, `${action} as staff, no window: ${r.text}`); eq(r.json?.code, 'S-NOT-FOUND', `${action} as staff, no window: code`);
  }
  eq(await clients(slug), 0, 'no client was made');
});

t('staff-beta: staff_open opens a window with a reason and staff_close closes it; a short reason is 400 with the database words', async () => {
  await closeWindows();
  try {
    eq((await door('staff', { action: 'staff_open', reason: 'short' })).status, 400, 'a reason under 10 characters');
    const o = await door('staff', { action: 'staff_open', reason: 'TEST door: open and close', minutes: 5 });
    eq(o.status, 200, 'staff_open: ' + o.text); eq(typeof o.json?.until, 'string', 'until');
    eq((await door('staff', { action: 'client_board' })).status, 200, 'the window lets staff read');
    await new Promise(r => setTimeout(r, 1100)); // a window closes not earlier than one second after it opened
    const c = await door('staff', { action: 'staff_close' });
    eq(c.status, 200, 'staff_close: ' + c.text); eq(c.json?.closed, 1, 'one window closed');
    eq((await door('staff', { action: 'client_board' })).status, 404, 'closed: staff read nothing');
  } finally { await closeWindows(); }
});

t('staff-beta: a bad value answers 400 with the reason, never 500: a question the table CHECK refuses', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-three';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door three', industry: 'real-estate-agent', slug });
    const ws = String(made.json?.id);
    const bad = await door('staff', { action: 'set_answer', workspace: ws, question: 'Not A Question!', value: 'none', source: 'told' });
    eq(bad.status, 400, 'a CHECK violation answers 400, not 500: ' + bad.text);
    eq(bad.json?.code, 'BODY', 'its code');
    eq(String(bad.json?.message ?? bad.json?.msg ?? bad.text).includes('business_answers_question_check'), true, 'the reason names the rule that refused: ' + bad.text);
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

t('staff-beta: INTAKE-SAVE: one value of every answer type the 8 intake answers use (text, enum, list, boolean, enum) saves through set_answer = 200 and reads back unchanged', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-intake';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door intake', industry: 'real-estate-agent', slug });
    const ws = String(made.json?.id);
    // the 8 questions of migration 68 with one value each: enum (kind, launchState), text (offer, audience), list (goals, competitors, brand.constraints), boolean (existing.searchConsole)
    const want: [string, unknown][] = [['kind', 'local-service'], ['offer', 'Door repair'], ['audience', 'Households'], ['goals', ['leads', 'calls']], ['competitors', ['a.example', 'b.example']],
      ['brand.constraints', []], ['existing.searchConsole', true], ['launchState', 'live']];
    for (const [question, value] of want) {
      const r = await door('staff', { action: 'set_answer', workspace: ws, question, value, source: 'told', by_step: 'intake' });
      eq(r.status, 200, question + ': ' + r.text);
    }
    const got = await withSql(async sql => await sql`select question, value from public.business_answers where workspace_id = ${ws}::uuid`);
    eq(got.length, 8, 'all 8 answers are saved');
    for (const [question, value] of want) eq(JSON.stringify(got.find((g: { question: string }) => g.question === question)?.value), JSON.stringify(value), question + ' reads back as sent');
    // false is a boolean too (a no)
    const no = await door('staff', { action: 'set_answer', workspace: ws, question: 'existing.searchConsole', value: false, source: 'told', by_step: 'intake' });
    eq(no.status, 200, 'existing.searchConsole false: ' + no.text);
    const back = await withSql(async sql => await sql`select value from public.business_answers where workspace_id = ${ws}::uuid and question = 'existing.searchConsole'`);
    eq(JSON.stringify(back.map((b: { value: unknown }) => b.value)), '[false]', 'existing.searchConsole false reads back as false, not null');
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

t('staff-beta: a missing value the function does not check first answers 400 "This is needed: <column>", never 500 (NOT NULL, 23502)', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-four';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door four', industry: 'real-estate-agent', slug });
    const ws = String(made.json?.id);
    const bad = await door('staff', { action: 'set_answer', workspace: ws, question: 'position.site', value: null, source: 'told' });
    eq(bad.status, 400, 'a NOT NULL violation answers 400, not 500: ' + bad.text);
    eq(bad.json?.code, 'BODY', 'its code');
    eq(String(bad.json?.message ?? bad.json?.msg ?? bad.text).includes('This is needed: value'), true, 'the reason names the column: ' + bad.text);
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

t('staff-beta: any other database error (a plan entry that is not an object, 22023) stays a plain 500, never 400', async () => {
  await closeWindows(); await openWindow();
  const slug = 'te' + 'st-door-five';
  try {
    const made = await door('staff', { action: 'add_client', name: 'TEST door five', industry: 'real-estate-agent', slug });
    eq(made.status, 200, 'the client: ' + made.text);
    const bad = await door('staff', { action: 'apply_plan', workspace: String(made.json?.id), parts: [1] });
    eq(bad.status, 500, 'an error that is not a CHECK or a NOT NULL stays 500: ' + bad.text);
  } finally { await withSql(sql => sql`delete from public.workspaces where slug = ${slug}`); await closeWindows(); }
});

t('staff-beta: an unknown action, no action, bad arguments, no token and a GET', async () => {
  await closeWindows(); await openWindow();
  try {
    eq((await door('staff', { action: 'drop_everything' })).status, 400, 'an unknown action');
    eq((await door('staff', { action: 'constructor' })).status, 400, 'a name from the prototype is not an action');
    eq((await door('staff', {})).status, 400, 'no action');
    eq((await door('staff', { action: 'remove_test_client', workspace: 'nope' })).status, 400, 'a workspace that is not an id');
    eq((await door('staff', { action: 'add_client', name: 'TEST door bad' })).status, 400, 'no industry');
    eq((await door(null, { action: 'client_board' })).status, 401, 'no token');
    eq((await call(handle, 'staff-beta', {}, 'staff', { method: 'GET' })).status, 405, 'a GET');
  } finally { await closeWindows(); }
});
