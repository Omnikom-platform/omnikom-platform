// staff-beta queue_run: the kind of the run (full or missing, migration 58:76,80) against a FAKE database; the real-database run is the staging run.
// The fake logs every statement with its values, so what the door sent as the 4th argument, and the absence of any call, can be read. TEST rows only.
import { ACTIONS } from '../staff-beta/index.ts';
import { badBody } from '../_shared/dashboard.ts';
import { Fields } from '../_shared/http.ts';
import { assert, eq, t } from './util.ts';

const WS = 'aaaaaaaa-0000-4000-8000-000000000001', RUN = 'bbbbbbbb-0000-4000-8000-000000000002';
type Call = { text: string; values: unknown[] };

function fake() {
  const log: Call[] = [];
  const q = (s: TemplateStringsArray, ...values: unknown[]) => {
    const text = s.join('?').replace(/\s+/g, ' ').trim(); log.push({ text, values });
    return Promise.resolve(/service.queue_run/.test(text) ? [{ id: RUN }] : /service.plan_inputs/.test(text) ? [{ r: { answers: [], parts: [] } }] : /service.apply_plan/.test(text) ? [{ n: 0 }] : [{ ok: true }]);
  };
  (q as any).begin = (fn: (tx: unknown) => unknown) => fn(q);
  const c = { sql: q, jwtClaims: { sub: 'u', aal: 'aal2', role: 'authenticated', email: null }, workspace: null as string | null };
  return { log, c };
}
const queueRuns = (log: Call[]) => log.filter(x => /service.queue_run/.test(x.text));
const door = async (d: Record<string, unknown>) => {
  const { log, c } = fake(); const f = new Fields(d);
  const r = (await ACTIONS.queue_run!(c as never, f, d)) ?? badBody(f.problems);
  return { r, log };
};

t('queue_run: no kind in the body sends full as the 4th argument', async () => {
  const { r, log } = await door({ workspace: WS });
  eq(r.status, 200, 'status'); eq((await r.json()).id, RUN, 'the run id');
  const calls = queueRuns(log);
  eq(calls.length, 1, 'one queue_run call');
  assert(/::text\) as id/.test(calls[0]!.text), 'the kind is the 4th argument, as text: ' + calls[0]!.text);
  eq(calls[0]!.values[calls[0]!.values.length - 1], 'full', 'kind full');
});

t('queue_run: kind missing is sent as missing', async () => {
  const { r, log } = await door({ workspace: WS, kind: 'missing' });
  eq(r.status, 200, 'status');
  const calls = queueRuns(log);
  eq(calls.length, 1, 'one queue_run call');
  eq(calls[0]!.values[calls[0]!.values.length - 1], 'missing', 'kind missing');
});

t('queue_run: kind full is sent as full', async () => {
  const { log } = await door({ workspace: WS, kind: 'full' });
  eq(queueRuns(log)[0]!.values.at(-1), 'full', 'kind full');
});

t('queue_run: a kind that is not full or missing is 400 and no SQL runs', async () => {
  for (const kind of ['import', 'x', 'FULL', 'full; drop table x', 7, true]) {
    const { r, log } = await door({ workspace: WS, kind });
    eq(r.status, 400, 'status for ' + JSON.stringify(kind));
    eq(queueRuns(log).length, 0, 'no queue_run for ' + JSON.stringify(kind));
    eq(log.length, 0, 'no statement at all for ' + JSON.stringify(kind));
  }
});
