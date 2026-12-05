import { describe, expect, it } from 'vitest';
import { runCalls } from './run-calls';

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
