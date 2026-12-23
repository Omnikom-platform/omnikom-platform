import { describe, expect, it } from 'vitest';
import { makeApprover, runCalls } from './run-calls';

const WS = 'aaaaaaaa-0000-4000-8000-000000000001', RUN = 'bbbbbbbb-0000-4000-8000-000000000002', DOC = 'cccccccc-0000-4000-8000-000000000003';
const sender = (answer: Record<string, unknown> | null = {}) => { const calls: [string, Record<string, unknown>][] = []; return { calls, send: async (a: string, args: Record<string, unknown>) => { calls.push([a, args]); return answer; } }; };

describe('runCalls: the three presses of the run screen go to the staff-beta door with the keys the door reads', () => {
  it('Run is queue_run with the client (workspace)', async () => {
    const s = sender(); await runCalls(WS, s.send).queue();
    expect(s.calls).toEqual([['queue_run', { workspace: WS }]]);
  });
  it('Resume is run_resume with the run id (run)', async () => {
    const s = sender(); await runCalls(WS, s.send).resume(RUN);
    expect(s.calls).toEqual([['run_resume', { run: RUN }]]);
  });
  it('Get the file is doc_link with the document id (document) and gives the url', async () => {
    const s = sender({ url: 'https://signed.test/a.pdf', seconds: 300 });
    expect(await runCalls(WS, s.send).fileLink(DOC)).toBe('https://signed.test/a.pdf');
    expect(s.calls).toEqual([['doc_link', { document: DOC }]]);
  });
  it('an answer with no url is an error, never a link to nowhere', async () => {
    await expect(runCalls(WS, sender({}).send).fileLink(DOC)).rejects.toThrow();
    await expect(runCalls(WS, sender(null).send).fileLink(DOC)).rejects.toThrow();
  });
});

describe('Run pressed again (HEAD, 2026-12-23 3:36 AM)', () => {
  it('a client that has a run queues kind missing: a full run over kept steps is refused by the taker', async () => {
    const s = sender(); await runCalls(WS, s.send).queue(true);
    expect(s.calls).toEqual([['queue_run', { workspace: WS, kind: 'missing' }]]);
  });
});

describe('makeApprover: set_answer, confirm_answer, run_resume, in that order', () => {
  const SHA = 'a'.repeat(64), ANS = 'dddddddd-0000-4000-8000-000000000004';
  const seq = (fail: string | null = null) => {
    const calls: [string, Record<string, unknown>][] = [];
    const send = async (a: string, args: Record<string, unknown>) => { calls.push([a, args]); if (a === fail) throw new Error('refused'); return a === 'set_answer' ? { id: ANS } : null; };
    return { calls, send };
  };
  it('sends the stored sha under approval.<kind>, then confirms that answer, then resumes the run', async () => {
    const s = seq(); await makeApprover(s.send, WS)('business', SHA, RUN);
    expect(s.calls).toEqual([
      ['set_answer', { workspace: WS, question: 'approval.business', item: '', value: { approved: true, sha256: SHA }, source: 'told' }],
      ['confirm_answer', { answer: ANS }],
      ['run_resume', { run: RUN }],
    ]);
  });
  it('seeded fault: a failed set_answer still resumes (or confirms); nothing after the failed step is sent', async () => {
    const s = seq('set_answer'); await expect(makeApprover(s.send, WS)('seeds', SHA, RUN)).rejects.toThrow();
    expect(s.calls.map(c => c[0])).toEqual(['set_answer']);
    const c = seq('confirm_answer'); await expect(makeApprover(c.send, WS)('seeds', SHA, RUN)).rejects.toThrow();
    expect(c.calls.map(x => x[0])).toEqual(['set_answer', 'confirm_answer']);
  });
  it('seeded fault: a second press sends a second answer row (after a failure it goes on from the failed step; after success it sends nothing)', async () => {
    let fail = true; const calls: string[] = [];
    const send = async (a: string) => { calls.push(a); if (a === 'confirm_answer' && fail) throw new Error('refused'); return a === 'set_answer' ? { id: ANS } : null; };
    const press = makeApprover(send, WS);
    await expect(press('business', SHA, RUN)).rejects.toThrow();
    fail = false; await press('business', SHA, RUN); await press('business', SHA, RUN);
    expect(calls).toEqual(['set_answer', 'confirm_answer', 'confirm_answer', 'run_resume']);
  });
  it('a press while the first is in flight sends nothing; a changed sha is a new answer', async () => {
    const calls: [string, Record<string, unknown>][] = []; let release = () => {};
    const gate = new Promise<void>(r => { release = r; });
    const send = async (a: string, args: Record<string, unknown>) => { calls.push([a, args]); if (a === 'set_answer') await gate; return a === 'set_answer' ? { id: ANS } : null; };
    const press = makeApprover(send, WS);
    const first = press('business', SHA, RUN); await press('business', SHA, RUN); release(); await first;
    expect(calls.filter(c => c[0] === 'set_answer')).toHaveLength(1);
    await press('business', 'b'.repeat(64), RUN);
    expect(calls.filter(c => c[0] === 'set_answer')).toHaveLength(2);
  });
});
