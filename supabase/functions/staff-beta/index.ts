// staff-beta: the staff tool's one door to the beta functions of migrations 43, 56 and 57. Body { action, ...args }; the action names the function, the rest are its arguments.
// Every action is one call of service.<fn>(<the login's claims>::jsonb, ...): the wall (staff + aal2 + an open window) is in the database, never here. A refusal from the
// database is the platform's answer for it (a wall: 404 S-NOT-FOUND, a security event; bad input: 400 with the database's words), an action that is not in the table is 400 BODY, a CHECK or NOT NULL of a table that the function does not test first (23514, 23502) is 400 with the rule's name, and anything else is a plain 500.
// Answers: add_client { id }, client_board the board, client_data the client's record (body: workspace), remove_test_client / confirm_answer / set_part 204, staff_open { until }, staff_close { closed }, set_answer { id }, apply_plan { count }, queue_run { id } (body: workspace, audit_type, kind full or missing; no kind is full), run_resume 204, doc_link { url, seconds } (run-actions.ts: it reads the row as the caller and signs after the record).
import { dashboard, badBody, type Ctx } from '../_shared/dashboard.ts';
import { Fields, json, noContent, problem, serve } from '../_shared/http.ts';
import { docLink, runResume } from './run-actions.ts';
import { replan } from './plan.ts';

/** the 14 family ids (migration 60:13, migration 67): the door checks them before the database does */
const FAMILIES = ['demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews', 'ai', 'ads', 'index', 'social', 'speed', 'authority', 'site-phrases'];

type Act = (c: Ctx, f: Fields, d: Record<string, unknown>) => Promise<Response | null>;

/** the value is one of the labels of an enum type of the database (the database stays the one list) */
async function label(c: Ctx, f: Fields, k: string, type: 'engine_part' | 'answer_source' | 'audit_type', required: boolean): Promise<string | null> {
  const v = f.str(k, { max: 40, required });
  if (v === null) return null;
  const [{ ok }] = type === 'engine_part' ? await c.sql`select ${v}::text = any (enum_range(null::public.engine_part)::text[]) as ok`
    : type === 'answer_source' ? await c.sql`select ${v}::text = any (enum_range(null::public.answer_source)::text[]) as ok`
    : await c.sql`select ${v}::text = any (enum_range(null::public.audit_type)::text[]) as ok`;
  if (!ok) { f.problems.push({ code: 'ENUM', path: k, msg: 'Not one of the allowed values.' }); return null; }
  return v;
}

export const ACTIONS: Record<string, Act> = {
  async add_client(c, f) {
    const name = f.str('name', { max: 120, required: true }), industry = f.str('industry', { max: 60, required: true }), slug = f.str('slug', { max: 60 });
    if (f.problems.length) return null;
    const [{ id }] = await c.sql`select service.add_client(${c.jwtClaims}::jsonb, ${name}, ${industry}, ${slug}) as id`;
    return json(200, { id });
  },
  async client_board(c, f) {
    const ws = f.uuid('workspace', false);
    if (f.problems.length) return null;
    const [{ r }] = await c.sql`select service.client_board(${c.jwtClaims}::jsonb, ${ws}::uuid) as r`;
    return json(200, r);
  },
  async client_data(c, f) {
    const ws = f.uuid('workspace');
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    const [{ r }] = await c.sql`select service.client_data(${c.jwtClaims}::jsonb, ${ws}::uuid) as r`;
    return json(200, r);
  },
  async remove_test_client(c, f) {
    const ws = f.uuid('workspace');
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    await c.sql`select service.remove_test_client(${c.jwtClaims}::jsonb, ${ws}::uuid)`;
    return noContent();
  },
  async staff_open(c, f) {
    const reason = f.str('reason', { max: 200, required: true }), minutes = f.int('minutes');
    if (f.problems.length) return null;
    const [{ until }] = await c.sql`select service.staff_open(${c.jwtClaims}::jsonb, ${reason}, ${minutes ?? 60}::int) as until`;
    return json(200, { until });
  },
  async staff_close(c) {
    const [{ closed }] = await c.sql`select service.staff_close(${c.jwtClaims}::jsonb) as closed`;
    return json(200, { closed });
  },
  async set_answer(c, f, d) {
    const ws = f.uuid('workspace'), question = f.str('question', { max: 80, required: true }), item = f.str('item', { max: 120 });
    const evidence = f.str('evidence', { max: 2000 }), step = f.str('by_step', { max: 40 });
    if (!('value' in d)) f.problems.push({ code: 'REQUIRED', path: 'value', msg: 'This is needed.' });
    if (f.problems.length) return null;
    const source = await label(c, f, 'source', 'answer_source', true);
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    // a position answer changes the plan: the answer and the plan are ONE transaction, so a failing plan leaves no answer
    const id = await c.sql.begin(async (tx: Ctx['sql']) => {
      const [{ id }] = await tx`select service.set_answer(${c.jwtClaims}::jsonb, ${ws}::uuid, ${question}, ${item}, nullif(${{ v: d.value }}::jsonb -> 'v', 'null'::jsonb), ${source}::public.answer_source, ${evidence}, ${step}) as id`;
      if (question?.startsWith('position.')) await replan(tx, c.jwtClaims, ws);
      return id;
    });
    return json(200, { id });
  },
  async confirm_answer(c, f) {
    const answer = f.uuid('answer');
    if (f.problems.length || !answer) return null;
    await c.sql`select service.confirm_answer(${c.jwtClaims}::jsonb, ${answer}::uuid)`;
    return noContent();
  },
  async set_part(c, f) {
    const ws = f.uuid('workspace'), mode = f.str('mode', { max: 20, required: true }), reason = f.str('reason', { max: 500 });
    if (f.problems.length) return null;
    const part = await label(c, f, 'part', 'engine_part', true);
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    await c.sql`select service.set_part(${c.jwtClaims}::jsonb, ${ws}::uuid, ${part}::public.engine_part, ${mode}, ${reason})`;
    return noContent();
  },
  async apply_plan(c, f, d) {
    const ws = f.uuid('workspace');
    if (!Array.isArray(d.parts)) f.problems.push({ code: 'TYPE', path: 'parts', msg: 'Must be a list.' });
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    const [{ n }] = await c.sql`select service.apply_plan(${c.jwtClaims}::jsonb, ${ws}::uuid, ${d.parts}::jsonb) as n`;
    return json(200, { count: n });
  },
  async queue_run(c, f) {
    const ws = f.uuid('workspace');
    const kind = f.str('kind', { max: 20 }) ?? 'full';   // a missing kind stays full; the database's two words (migration 58:80), the door does not trust the screen
    if (kind !== 'full' && kind !== 'missing') f.problems.push({ code: 'ENUM', path: 'kind', msg: 'Use full or missing.' });
    const family = f.str('family', { max: 20 });   // one of the 14 ids of client_family (migration 60:13), on a missing run only; the database checks it again (migration 67)
    if (f.d.family === '' || (family !== null && !FAMILIES.includes(family))) f.problems.push({ code: 'ENUM', path: 'family', msg: 'Use one of the 14 families.' });
    if ((family !== null || f.d.family === '') && kind !== 'missing') f.problems.push({ code: 'ENUM', path: 'family', msg: 'A family needs kind missing.' });
    if (f.problems.length) return null;
    const type = await label(c, f, 'audit_type', 'audit_type', false);
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    // plan first, then freeze: the run starts with the parts the answers give; one transaction
    const id = await c.sql.begin(async (tx: Ctx['sql']) => {
      await replan(tx, c.jwtClaims, ws);
      const [{ id }] = await tx`select service.queue_run(${c.jwtClaims}::jsonb, ${ws}::uuid, ${type ?? 'one'}::public.audit_type, ${kind}::text, ${family}::text) as id`;
      return id;
    });
    return json(200, { id });
  },
  async replan(c, f) {
    const ws = f.uuid('workspace');
    if (f.problems.length || !ws) return null;
    c.workspace = ws;
    const count = await c.sql.begin(async (tx: Ctx['sql']) => await replan(tx, c.jwtClaims, ws));
    return json(200, { count });
  },
  run_resume: (c, f) => runResume(c, f),
  doc_link: (c, f) => docLink(c, f),
};

/** A value that breaks a CHECK (23514) or a NOT NULL (23502) of a table the function does not test first is bad input: 400 with the rule's own name. Any other error is not ours to word: it stays a 500. */
function ruleRefusal(e: unknown): string | null {
  const x = e as { code?: unknown; constraint_name?: unknown; column_name?: unknown } | null;
  if (x?.code === '23514') return `This value is not allowed by the rule ${String(x.constraint_name ?? 'of the table')}.`;
  if (x?.code === '23502') return `This is needed: ${String(x.column_name ?? 'a value')}.`;
  return null;
}

export async function handle(req: Request): Promise<Response> {
  return await dashboard(req, 'staff-beta', async (c, d) => {
    const action = typeof d.action === 'string' && Object.hasOwn(ACTIONS, d.action) ? d.action : null;
    if (!action) return problem(400, 'BODY', 'Send an action that this tool knows.', [{ code: 'ENUM', path: 'action', msg: 'Not one of the actions.' }]);
    const f = new Fields(d);
    try {
      return (await ACTIONS[action](c, f, d)) ?? badBody(f.problems);
    } catch (e) {
      const bad = ruleRefusal(e);
      if (bad) return problem(400, 'BODY', bad);
      throw e;
    }
  });
}

if (import.meta.main) serve('staff-beta', handle);
