// staff-beta plan inside the door: a set_answer replans, in one transaction; queue_run plans before it freezes; replan keeps a manager's hold.
// Against a STATEFUL FAKE database (store of answers and parts); the real-database run is the staging run. TEST rows only.
import { ACTIONS } from '../staff-beta/index.ts';
import { badBody } from '../_shared/dashboard.ts';
import { Fields } from '../_shared/http.ts';
import { assert, eq, t } from './util.ts';

const WS = 'aaaaaaaa-0000-4000-8000-000000000001';
type Call = { text: string; values: unknown[] };
type Part = { part: string; mode: string; reason: string | null; by_staff: string | null };
type Answer = { question: string; item: string; value: unknown; source: string };
type Store = { answers: Answer[]; parts: Part[]; frozen: Part[][] };

const IDS = (JSON.parse(await Deno.readTextFile(new URL('../../../skills/programmatic-enterprise-web-performance/schemas/engine-parts.json', import.meta.url))) as { id: string }[]).map(p => p.id);
const SITE: Answer = { question: 'position.site', item: '', value: 'https://two-state-realty.test/', source: 'told' };
const clone = (s: Store): Store => structuredClone(s);

function fake(opts: { failQueue?: boolean; failApply?: boolean; answers?: Answer[]; parts?: Partial<Part>[] } = {}) {
  const store: Store = {
    answers: structuredClone(opts.answers ?? []),
    parts: IDS.map(id => ({ part: id, mode: 'on', reason: null, by_staff: null, ...(opts.parts?.find(p => p.part === id) ?? {}) })),
    frozen: [],
  };
  const log: Call[] = [];
  const bind = (st: Store) => {
    const q = (s: TemplateStringsArray, ...values: unknown[]) => {
      const text = s.join('?').replace(/\s+/g, ' ').trim(); log.push({ text, values });
      if (/enum_range/.test(text)) return Promise.resolve([{ ok: true }]);
      if (/service\.set_answer/.test(text)) {
        // the door binds the answer wrapped, { v: value }, and postgres unwraps it (nullif(<bind>::jsonb -> 'v', 'null'::jsonb)); store what postgres stores, and the raw bind if the door does not unwrap
        const raw = values[4], unwrap = /\?::jsonb -> 'v', 'null'::jsonb\)/.test(text) && raw !== null && typeof raw === 'object';
        const [question, item, value] = [values[2] as string, (values[3] ?? '') as string, unwrap ? ((raw as { v?: unknown }).v ?? null) : raw];
        st.answers = st.answers.filter(a => !(a.question === question && a.item === item));
        st.answers.push({ question, item, value, source: 'told' });
        return Promise.resolve([{ id: 'answer-1' }]);
      }
      if (/service\.plan_inputs/.test(text)) return Promise.resolve([{ r: { answers: st.answers.map(a => ({ ...a })), parts: st.parts.map(p => ({ ...p })) } }]);
      if (/from public\.(business_answers|engine_parts)/.test(text)) throw new Error('omnikom_fn reads no table: use service.plan_inputs');
      if (/service\.apply_plan/.test(text)) {
        if (opts.failApply) return Promise.reject(new Error('apply_plan failed'));
        const raw = values[2]; const list = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { part: string; mode: string; reason?: string }[];
        for (const e of list) { const p = st.parts.find(x => x.part === e.part); if (p && p.by_staff === null) { p.mode = e.mode === 'off' ? 'off_criteria' : e.mode; p.reason = e.mode === 'off' ? (e.reason ?? null) : null; } }
        return Promise.resolve([{ n: list.length }]);
      }
      if (/service\.set_part/.test(text)) {
        const p = st.parts.find(x => x.part === values[2]); if (p) { p.mode = values[3] as string; p.by_staff = 'staff'; }
        return Promise.resolve([{}]);
      }
      if (/service\.queue_run/.test(text)) { if (opts.failQueue) return Promise.reject(new Error('a run is active')); st.frozen.push(structuredClone(st.parts)); return Promise.resolve([{ id: 'run-1' }]); }
      return Promise.resolve([{}]);
    };
    return q;
  };
  const sql: any = bind(store);
  sql.begin = async (fn: (tx: unknown) => Promise<unknown>) => {
    const copy = clone(store);
    const out = await fn(bind(copy)); // a throw leaves the live store as it was
    store.answers = copy.answers; store.parts = copy.parts; store.frozen = copy.frozen;
    return out;
  };
  const c = { sql, jwtClaims: { sub: 'u', aal: 'aal2', role: 'authenticated', email: null }, workspace: null as string | null };
  return { store, log, c };
}
const door = async (c: unknown, action: string, d: Record<string, unknown>) => {
  const f = new Fields(d);
  const fn = ACTIONS[action];
  assert(fn, 'ACTIONS.' + action + ' exists');
  return (await fn(c as never, f, d)) ?? badBody(f.problems);
};
const modeOf = (parts: Part[], id: string) => parts.find(p => p.part === id)!;

t('a set_answer of position.reach online turns maps off by not-local with no click', async () => {
  const { store, log, c } = fake({ answers: [SITE] });
  const r = await door(c, 'set_answer', { workspace: WS, question: 'position.reach', value: 'online', source: 'told' });
  eq(r.status, 200, 'status');
  eq(log.filter(x => /service\.apply_plan/.test(x.text)).length >= 1, true, 'the door planned (an apply_plan ran) without the caller asking');
  for (const id of ['maps', 'directories']) { eq(modeOf(store.parts, id).mode, 'off_criteria', id + ' off_criteria'); eq(modeOf(store.parts, id).reason, 'not-local', id + ' reason'); }
  eq(modeOf(store.parts, 'listing').mode, 'on', 'listing still on');
});

t('a set_answer of position.reach one-state on a business with a branch keeps directories on and maps off by beta only', async () => {
  const branch: Answer = { question: 'position.place', item: 'p1', value: { kind: 'branch', city: 'Testville', state: 'CA', address: '1 Test St', profile: 'https://maps.test/place-1' }, source: 'told' };
  const served = (item: string, city: string): Answer => ({ question: 'position.place', item, value: { kind: 'served', city, state: 'CA', address: null, profile: 'none' }, source: 'told' });
  const { store, c } = fake({ answers: [SITE, branch, served('p2', 'Mockton'), served('p3', 'Fakeville')] });
  const r = await door(c, 'set_answer', { workspace: WS, question: 'position.reach', value: 'one-state', source: 'told' });
  eq(r.status, 200, 'status');
  eq(modeOf(store.parts, 'directories').mode, 'on', 'directories stay on (a branch is local)');
  eq(modeOf(store.parts, 'directories').reason, null, 'directories carry no not-local reason');
  eq(modeOf(store.parts, 'maps').mode, 'off_criteria', 'maps off');
  eq(modeOf(store.parts, 'maps').reason, 'beta', 'maps off by beta only');
});

t('set_answer and the plan are one transaction: a failing plan leaves the answer unsaved', async () => {
  const { store, log, c } = fake({ answers: [SITE], failApply: true });
  let status = 0;
  try { status = (await door(c, 'set_answer', { workspace: WS, question: 'position.reach', value: 'online', source: 'told' })).status; } catch { status = 500; }
  assert(status >= 400, 'the call failed, status ' + status);
  assert(log.some(x => /service\.apply_plan/.test(x.text)), 'apply_plan was attempted');
  assert(!store.answers.some(a => a.question === 'position.reach'), 'position.reach was rolled back');
});

t('queue_run plans before it freezes', async () => {
  const { store, c } = fake({ answers: [SITE, { question: 'position.reach', item: '', value: 'online', source: 'told' }] });
  const r = await door(c, 'queue_run', { workspace: WS });
  eq(r.status, 200, 'status');
  eq(store.frozen.length, 1, 'one freeze');
  eq(modeOf(store.frozen[0]!, 'maps').mode, 'off_criteria', 'maps was already off_criteria at the freeze');
});

t('a refused queue_run leaves the parts as they were', async () => {
  const { store, c } = fake({ failQueue: true, answers: [SITE, { question: 'position.reach', item: '', value: 'online', source: 'told' }] });
  const parts = structuredClone(store.parts), frozen = structuredClone(store.frozen);
  try { await door(c, 'queue_run', { workspace: WS }); } catch { /* the refusal */ }
  eq(JSON.stringify(store.parts), JSON.stringify(parts), 'the replan inside the transaction was rolled back');
  eq(JSON.stringify(store.frozen), JSON.stringify(frozen), 'nothing frozen');
});

t("replan leaves a manager's hold alone", async () => {
  const { store, log, c } = fake({
    answers: [SITE, { question: 'position.reach', item: '', value: 'online', source: 'told' }],
    parts: [{ part: 'maps', mode: 'on', by_staff: 'staff' }, { part: 'serp', mode: 'off_manager', by_staff: 'staff' }],
  });
  const r = await door(c, 'replan', { workspace: WS });
  eq(r.status, 200, 'status');
  eq(modeOf(store.parts, 'maps').mode, 'on', 'maps held on');
  eq(modeOf(store.parts, 'serp').mode, 'off_manager', 'serp held off');
  eq(modeOf(store.parts, 'directories').mode, 'off_criteria', 'directories planned off');
  assert(!log.some(x => /service\.set_part/.test(x.text)), 'no set_part ran');
});

t('lib-position.mjs and plan.mjs load in Deno with process.argv emptied', async () => {
  const g = globalThis as unknown as { process?: { argv: string[] } };
  const had = g.process; let n = 0;
  try {
    g.process = { ...(had ?? {}), argv: [] } as { argv: string[] };
    const lib = await import(new URL('../../../skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs', import.meta.url).href + '?t=' + (++n));
    const pl = await import(new URL('../../../tools/part-plan/plan.mjs', import.meta.url).href + '?t=' + (++n));
    eq(typeof lib.plan, 'function', 'plan is a function'); eq(typeof lib.positionOf, 'function', 'positionOf is a function');
    eq(pl.planOfAnswers([], []).parts.length, 20, 'planOfAnswers([], []) returns 20 parts');
  } finally { g.process = had; }
});

t('a position set_answer plans with no engine-parts.json on disk (the deployed bundle holds the imported modules only)', async () => {
  const had = Deno.env.get('PEWP_ENGINE_PARTS');
  Deno.env.delete('PEWP_ENGINE_PARTS');
  const fs = (await import('node:fs')).default, real = fs.readFileSync, reads: string[] = [];
  // deno-lint-ignore no-explicit-any
  (fs as any).readFileSync = (f: unknown, ...rest: unknown[]) => { if (/engine-parts/.test(String(f))) { reads.push(String(f)); throw new Error('ENOENT ' + f); } return (real as any)(f, ...rest); };
  try {
    const { store, c } = fake({ answers: [SITE] });
    const r = await door(c, 'set_answer', { workspace: WS, question: 'position.reach', value: 'online', source: 'told' });
    eq(r.status, 200, 'status');
    eq(modeOf(store.parts, 'maps').mode, 'off_criteria', 'planned with the parts the lib carries');
    eq(reads.length, 0, 'no engine-parts.json read from disk');
  } finally { fs.readFileSync = real; if (had === undefined) Deno.env.delete('PEWP_ENGINE_PARTS'); else Deno.env.set('PEWP_ENGINE_PARTS', had); }
});
