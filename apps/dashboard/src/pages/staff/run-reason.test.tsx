import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView } from './Run';
import { runReason, type RunRow } from './run-view';
import { text, walk } from './tree.test.kit';

const CODE = /RESUME-NO-FOLDER|UNKNOWN-KIND|APPROVAL-NOT-SENT|heartbeat|seo run/i;
const PRODUCERS: [string, string][] = [
  ['no heartbeat', 'The run stopped answering'],
  ['RESUME-NO-FOLDER: run r1 was taken on another laptop or its folder is gone', 'The run cannot go on: its working files are not on this laptop'],
  ["UNKNOWN-KIND: run r1 has kind 'odd': take starts only full or missing runs", 'This kind of run cannot be started here'],
  ['seo run exit 2: the page did not load', 'The run stopped with an error'],
  ['seo run did not finish: timed out', 'The run did not finish'],
  ['APPROVAL-NOT-SENT: the business file could not be sent to be checked again: network down', 'The business details could not be sent to be checked again'],
];
const run = (error: string): RunRow => ({ id: 'r1', state: 'failed', waiting_for: null, error, created_at: '2026-12-05T10:00:00Z', started_at: null, finished_at: null });
const view = (error: string) => RunView({ data: { run: run(error), steps: [], docs: [] }, note: null, busy: false, onRun: () => {}, onResume: () => {}, onFile: () => {}, opened: new Set(), onApprove: () => {} });

const NOT_ON_BOARD = 'The run did its work, but part of its results did not reach the board. It is not complete here.';
describe('a run that did not fully reach the board', () => {
  const forms = [
    'seo run exit 1: DB OUTBOX: 3 calls not sent (db-outbox.jsonl); the run is not complete on the board',
    'seo run exit 1: DB UPLOADS: 2 files not stored; the run is not complete on the board',
    'seo run exit 1: DB OUTBOX: 3 calls not sent (db-outbox.jsonl); DB UPLOADS: 2 files not stored; the run is not complete on the board',
  ];
  for (const f of forms) {
    it('says part of the run did not reach the board: ' + f.slice(14, 30), () => {
      const r = runReason(f);
      expect(r.headline).toBe(NOT_ON_BOARD); expect(r.raw).toBeNull();
      expect(r.headline).not.toMatch(/\d|\.jsonl|\.json|\.pdf/);
    });
  }
  it('another seo run exit 1 still gives the generic headline', () => {
    expect(runReason('seo run exit 1: something else').headline).toBe('The run stopped with an error');
  });
});

const END_DOCS = 'The run ended without all of its end documents (the client PDF or the page plan). It is not complete here.';
describe('a run that ended without its end documents', () => {
  it('END DOCUMENTS 1 of 2 gives the plain headline', () => {
    const r = runReason('seo run exit 1: END DOCUMENTS: 1 of 2 not made; the run is not complete on the board');
    expect(r.headline).toBe(END_DOCS); expect(r.raw).toBeNull();
  });
  it('other counts give the same headline, with no number or file name', () => {
    const r = runReason('seo run exit 1: END DOCUMENTS: 2 of 2 not made; the run is not complete on the board');
    expect(r.headline).toBe(END_DOCS); expect(r.headline).not.toMatch(/\d|\.json|\.pdf/);
  });
  it('the joined line keeps the DB words', () => {
    const r = runReason('seo run exit 1: DB OUTBOX: 2 calls not sent (db-outbox.jsonl); END DOCUMENTS: 1 of 2 not made; the run is not complete on the board');
    expect(r.headline).toBe(NOT_ON_BOARD);
  });
});

describe('a run stop reason in plain words', () => {
  it('each producer gives its plain headline, with no code word in it', () => {
    for (const [raw, words] of PRODUCERS) {
      const r = runReason(raw);
      expect(r.headline).toBe(words); expect(r.headline).not.toMatch(CODE); expect(r.raw).toBeNull();
    }
  });
  it('the same prefix with a changed why gives the same headline', () => {
    expect(runReason('APPROVAL-NOT-SENT: the business file could not be sent to be checked again: disk full').headline).toBe(PRODUCERS[5]![1]);
    expect(runReason('seo run exit 137: other words').headline).toBe(PRODUCERS[3]![1]);
    expect(runReason('UNKNOWN-KIND: run z has kind "x": other words').headline).toBe(PRODUCERS[2]![1]);
    expect(runReason('APPROVAL-NOT-SENT: the seeds file could not be sent to be checked again: x').headline).toBe('The search seeds could not be sent to be checked again');
  });
  it('an unknown reason gives one plain sentence and the raw line in small type', () => {
    const r = runReason('KABOOM-7: the thing broke');
    expect(r.headline).toBe('The run stopped, and the reason has no plain words yet'); expect(r.headline).not.toMatch(/KABOOM/);
    expect(r.raw).toBe('KABOOM-7: the thing broke');
    const t = view('KABOOM-7: the thing broke'); const raw = walk(t).find(e => e.props['data-raw-reason'] !== undefined)!;
    expect(text(raw)).toBe('KABOOM-7: the thing broke');
  });
  it('a raw line with markup shows as text: no b or script element', () => {
    const s = '<b>x</b><script>alert(1)</script>';
    const t = view(s);
    expect(walk(t).some(e => e.type === 'b' || e.type === 'script')).toBe(false);
    expect(walk(t).some(e => e.props.dangerouslySetInnerHTML !== undefined)).toBe(false);
    expect(text(walk(t).find(e => e.props['data-raw-reason'] !== undefined)!)).toBe(s);
  });
});
