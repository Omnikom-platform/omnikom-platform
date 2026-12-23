import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { POLL_MS, readRun, readSignalDocs, readStepFacts, watchRun, type RunData } from './run-data';
import type { DocRow, RunRow, StepRow } from './run-view';

const run = (state: RunRow['state']): RunRow => ({ id: 'r1', state, waiting_for: null, error: null, created_at: '2026-12-05T10:00:00Z', started_at: null, finished_at: null });
const data = (state: RunRow['state']): RunData => ({ run: run(state), steps: [], docs: [] });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('watchRun', () => {
  it('reads at once, then every 5 s while the run is going', async () => {
    const read = vi.fn(async () => data('running'));
    const stop = watchRun(read, () => {}, () => {}, { hidden: () => false });
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    expect(read).toHaveBeenCalledTimes(4);
    stop();
  });
  it('keeps asking in every active state: queued, running, waiting_person, waiting_claude', async () => {
    for (const s of ['queued', 'running', 'waiting_person', 'waiting_claude'] as const) {
      const read = vi.fn(async () => data(s));
      const stop = watchRun(read, () => {}, () => {}, { hidden: () => false });
      await vi.advanceTimersByTimeAsync(POLL_MS * 2);
      expect(read.mock.calls.length, s).toBe(3);
      stop();
    }
  });
  it('seeded fault: the page keeps asking after the run ended (done, failed, blocked, cancelled: one read, then none)', async () => {
    for (const s of ['done', 'failed', 'blocked', 'cancelled'] as const) {
      const read = vi.fn(async () => data(s));
      const stop = watchRun(read, () => {}, () => {}, { hidden: () => false });
      await vi.advanceTimersByTimeAsync(POLL_MS * 12);
      expect(read.mock.calls.length, s).toBe(1);
      stop();
    }
  });
  it('a run that goes from running to done is read until it is done, then never again', async () => {
    const states = ['running', 'running', 'done'] as const; let i = 0;
    const read = vi.fn(async () => data(states[Math.min(i++, 2)]!));
    const seen: string[] = [];
    watchRun(read, d => seen.push(String(d.run?.state)), () => {}, { hidden: () => false });
    await vi.advanceTimersByTimeAsync(POLL_MS * 20);
    expect(seen).toEqual(['running', 'running', 'done']);
  });
  it('no client run yet (no row) is one read and stops', async () => {
    const read = vi.fn(async (): Promise<RunData> => ({ run: null, steps: [], docs: [] }));
    watchRun(read, () => {}, () => {}, { hidden: () => false });
    await vi.advanceTimersByTimeAsync(POLL_MS * 5);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('seeded fault: a read while the page is hidden (no read while hidden; reading resumes when it shows again)', async () => {
    let hidden = true;
    const read = vi.fn(async () => data('running'));
    const stop = watchRun(read, () => {}, () => {}, { hidden: () => hidden });
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(read).toHaveBeenCalledTimes(0);
    hidden = false;
    await vi.advanceTimersByTimeAsync(POLL_MS);
    expect(read).toHaveBeenCalledTimes(1);
    stop();
  });
  it('stop ends the watch: no read after it', async () => {
    const read = vi.fn(async () => data('running'));
    const stop = watchRun(read, () => {}, () => {}, { hidden: () => false });
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(POLL_MS * 5);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('a failed read tells the page and stops (the page offers its own way to read again)', async () => {
    const onError = vi.fn(); const read = vi.fn(async () => { throw new Error('x'); });
    watchRun(read, () => {}, onError, { hidden: () => false });
    await vi.advanceTimersByTimeAsync(POLL_MS * 4);
    expect(onError).toHaveBeenCalledTimes(1); expect(read).toHaveBeenCalledTimes(1);
  });
});

/** a fake of supabase.from(table).select().eq()...: every call is recorded, the answer is the table's rows */
function fakeDb(tables: Record<string, unknown[]>, fail?: string) {
  const calls: { table: string; cols: string; eq: [string, unknown][] }[] = [];
  return {
    calls,
    db: { from(table: string) {
      const c = { table, cols: '', eq: [] as [string, unknown][] }; calls.push(c);
      const q: Record<string, unknown> = {
        select(cols: string) { c.cols = cols; return q; }, eq(k: string, v: unknown) { c.eq.push([k, v]); return q; }, order() { return q; }, limit() { return q; }, in() { return q; },
        then(res: (v: unknown) => void) { res(fail === table ? { data: null, error: { message: 'x' } } : { data: tables[table] ?? [], error: null }); },
      };
      return q;
    } },
  };
}
const STEP: StepRow = { step: 'snapshot', station: 'site', part: null, state: 'done', skip_reason: null, detail: null };
const DOC: DocRow = { id: 'd1', kind: 'client-copy-pdf', name: '', step: null, body: null, storage_path: 'w/r1/audit.pdf', sha256: null };

describe('readRun', () => {
  it('reads the newest run of the client, then its steps and documents by that run id, by supabase.from only', async () => {
    const { db, calls } = fakeDb({ audit_runs: [run('done')], audit_run_steps: [STEP], audit_documents: [DOC] });
    const d = await readRun('ws1', db);
    expect(d.run?.id).toBe('r1'); expect(d.steps).toEqual([STEP]); expect(d.docs).toEqual([DOC]);
    // one read of the runs, then the files of the results from every one of them
    expect(calls.map(c => c.table)).toEqual(['audit_runs', 'audit_run_steps', 'audit_documents', 'business_answers', 'audit_documents', 'audit_documents']);
    expect(calls[3]!.eq).toEqual([['workspace_id', 'ws1']]);
    expect(calls[0]!.eq).toEqual([['workspace_id', 'ws1']]); expect(calls[1]!.eq).toEqual([['run_id', 'r1']]); expect(calls[2]!.eq).toEqual([['run_id', 'r1']]);
    expect(calls[2]!.cols).toContain('step'); expect(calls[2]!.cols).toContain('storage_path'); expect(calls[2]!.cols).toContain('sha256');
  });
  it('the re-read never asks for a link: only the four tables are touched (a link is signed on the press, by the function)', async () => {
    const { db, calls } = fakeDb({ audit_runs: [run('running')] });
    await readRun('ws1', db);
    expect(calls.every(c => ['audit_runs', 'audit_run_steps', 'audit_documents', 'business_answers'].includes(c.table))).toBe(true);
  });
  it('a client with no run: no run and nothing else is read', async () => {
    const { db, calls } = fakeDb({});
    expect(await readRun('ws1', db)).toEqual({ run: null, steps: [], docs: [] }); expect(calls).toHaveLength(1);
  });
  it('a refused read is an error, never an empty run', async () => {
    await expect(readRun('ws1', fakeDb({ audit_runs: [run('done')] }, 'audit_runs').db)).rejects.toBeTruthy();
    await expect(readRun('ws1', fakeDb({ audit_runs: [run('done')] }, 'audit_documents').db)).rejects.toBeTruthy();
  });
});

describe('readStepFacts: the steps of every run of the client, newest run first (AUDIT-7AM)', () => {
  const db = (runs: unknown[], steps: unknown[]) => ({ from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'order', 'limit', 'in']) q[k] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === 'audit_runs' ? runs : steps, error: null }).then(ok);
    return q as never;
  } });
  it('orders the steps by how new their run is, whatever order they come in', async () => {
    const out = await readStepFacts('w', ['psi'], db([{ id: 'new' }, { id: 'old' }], [{ run_id: 'old', step: 'psi', detail: 'b' }, { run_id: 'new', step: 'psi', detail: 'a' }]));
    expect(out.map(x => x.detail)).toEqual(['a', 'b']);
  });
  it('a client with no run has no facts', async () => { expect(await readStepFacts('w', ['psi'], db([], [{ run_id: 'x' }]))).toEqual([]); });
});

describe('readSignalDocs: the signals documents of every run of the client (AUDIT-7AM)', () => {
  const db = (runs: unknown[], docs: unknown[], asked: unknown[][] = []) => ({ from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'order', 'limit', 'in']) q[k] = () => q;
    q.eq = (...a: unknown[]) => { asked.push([table, ...a]); return q; };
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === 'audit_runs' ? runs : docs, error: null }).then(ok);
    return q as never;
  } });
  it("asks for the kind signals and gives each body that holds axes", async () => {
    const asked: unknown[][] = [];
    const out = await readSignalDocs('w', db([{ id: 'r1' }], [{ body: { at: '2', axes: [] } }, { body: null }, { body: { at: '3' } }], asked));
    expect(out).toEqual([{ at: '2', axes: [] }]);
    expect(asked).toContainEqual(['audit_documents', 'kind', 'signals']);
  });
  it('a client with no run has no documents', async () => { expect(await readSignalDocs('w', db([], [{ body: { at: '1', axes: [] } }]))).toEqual([]); });
});

describe('readRun: the results are those of the newest run that ended done (AUDIT-7AM look 4)', () => {
  const at = (id: string, state: RunRow['state'], day: number) => ({ ...run(state), id, created_at: '2026-12-' + day + 'T10:00:00Z' });
  const pdf = (id: string, run_id: string, day: number) => ({ ...DOC, id, run_id, created_at: '2026-12-' + day + 'T11:00:00Z' });
  /** a fake that answers by run id, as the database does */
  const db = (runs: unknown[], docs: { run_id: string; kind: string }[]) => ({ from: (table: string) => {
    let ids: string[] | null = null, col = '', val: unknown;
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'order', 'limit']) q[k] = () => q;
    q.eq = (k: string, v: unknown) => { if (k === 'run_id') ids = [v as string]; return q; };
    q.in = (k: string, v: string[]) => { if (k === 'run_id') ids = v; else { col = k; val = v; } return q; };
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ error: null, data: table === 'audit_runs' ? runs
      : table === 'audit_run_steps' ? [{ ...STEP, detail: ids![0] }]
      : table === 'audit_documents' ? docs.filter(d => (!ids || ids.includes(d.run_id)) && (!col || (val as string[]).includes((d as never)[col]))) : [] }).then(ok);
    return q as never;
  } });
  const runs = [at('new', 'failed', 23), at('good', 'done', 22), at('first', 'failed', 21)];
  const docs = [pdf('p-new', 'new', 23), pdf('p-good', 'good', 22), pdf('p-first', 'first', 21)];
  it('a failed later run gives neither its files nor its states to the results', async () => {
    const d = await readRun('w', db(runs, docs));
    expect(d.run?.id).toBe('new');
    expect(d.docs.map(x => x.id)).toEqual(['p-new']);
    expect(d.held!.map(x => x.id)).toEqual(['p-first', 'p-good']);
    expect([d.results?.run.id, d.results?.steps[0]?.detail]).toEqual(['good', 'good']);
  });
  it('when the newest run ended done it is its own result', async () => {
    const d = await readRun('w', db(runs.slice(1), docs.slice(1)));
    expect(d.results).toBeUndefined();
    expect(d.held!.map(x => x.id)).toEqual(['p-first', 'p-good']);
  });
});
