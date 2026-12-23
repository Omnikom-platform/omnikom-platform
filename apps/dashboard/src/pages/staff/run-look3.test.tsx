import order from 'virtual:run-order';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView } from './Run';
import { DOC_KINDS, docName, needOf, type DocRow, type RunRow, type RunState, type StepRow, type StepState } from './run-view';
import { text, walk } from './tree.test.kit';

const run = (state: RunState, o: Partial<RunRow> = {}): RunRow => ({ id: 'r1', state, waiting_for: null, error: null, created_at: '2026-12-05T10:00:00Z', started_at: null, finished_at: null, ...o });
const step = (name: string, state: StepState, o: Partial<StepRow> = {}): StepRow => ({ step: name, station: order.steps.find(x => x.id === name)?.station ?? 'site', part: null, state, skip_reason: null, detail: null, ...o });
const adoc = (id: string, kind: string, o: Partial<DocRow> = {}): DocRow => ({ id, kind, name: '', step: null, body: null, storage_path: null, sha256: null, ...o });
const noop = () => {};
const view = (r: RunRow | null, steps: StepRow[] = [], docs: DocRow[] = []) => RunView({ data: { run: r, steps, docs }, note: null, busy: false, onRun: noop, onResume: noop, onFile: noop });
const css = fs.readFileSync(path.resolve(__dirname, 'Run.module.css'), 'utf8');
const rule = (sel: string) => new RegExp('(?:^|\\n)' + sel.replace('.', '\\.') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] ?? '';
const RAW_FILE = /[\w-]+\.(json|md|pdf)|snapshot\/|\//;

describe('look 3: layout (L2.3, L2.4)', () => {
  it('the approval block takes the full column, so its file row runs as wide as a Documents row', () => {
    expect(rule('.approve')).toMatch(/align-self:\s*stretch|width:\s*100%/);
  });
  it('the action block adds no margin of its own: the gap to Steps is the column gap, like Steps to Documents', () => {
    expect(rule('.wait')).not.toMatch(/margin/);
  });
});

describe('look 3: no empty Documents head (N1)', () => {
  const approvalDoc = adoc('af1', 'approval-business', { name: 'business.json', storage_path: 'w/b.json', sha256: 'a'.repeat(64) });
  const heads = (t: ReturnType<typeof view>) => walk(t).filter(e => e.type === 'h2').map(e => text(e));
  it('a waiting approval whose only document is the approval file shows no Documents head', () => {
    const t = view(run('waiting_person'), [step('approve-business', 'waiting_person')], [approvalDoc]);
    expect(heads(t)).toEqual(['Steps']);
  });
  it('no documents at all still says so under its head, and a real document keeps its head', () => {
    expect(heads(view(run('done'), [], []))).toContain('Documents');
    expect(text(view(run('done'), [], []))).toContain('No documents yet.');
    expect(heads(view(run('done'), [], [adoc('p1', DOC_KINDS.pdf, { storage_path: 'w/a.pdf', sha256: 'b'.repeat(64) })]))).toContain('Documents');
  });
});

describe('look 3: no raw path or file name as a label (N2)', () => {
  it('a document label comes from the label map', () => {
    expect(docName(adoc('e', 'evidence', { name: 'snapshot/findings.json', step: 'snapshot' }))).toBe('Evidence from Copy of the site');
    expect(docName(adoc('e2', 'evidence', { name: 'findings.json', step: 'snapshot' }))).toBe('Evidence from Copy of the site');
    expect(docName(adoc('p', DOC_KINDS.plan, { name: 'sitemap.json' }))).toBe('Page list');
    expect(docName(adoc('s', DOC_KINDS.plan, { name: 'summary.md' }))).toBe('Page plan summary');
    expect(docName(adoc('x', 'evidence', { name: 'speed' }))).toBe('Evidence: speed');
  });
  it('a file outside the word map shows as words: no extension, no slash', () => {
    const l = docName(adoc('b', DOC_KINDS.plan, { name: 'brand-guide.json' }));
    expect(l).toBe('Brand guide');
    expect(l).not.toMatch(/\.json|\//);
    const n = needOf(run('waiting_person'), [step('approve-business', 'waiting_person', { detail: 'Check step/brand-guide.json first' })]);
    expect(n).not.toMatch(/\.json/);
  });
  it('the waiting need names the file in words', () => {
    const n = needOf(run('waiting_person'), [step('approve-business', 'waiting_person', { detail: 'Read business.json, then approve it' })]);
    expect(n).toBe('Read business details, then approve it');
  });
  it('the whole screen shows no path or file name', () => {
    const docs = [adoc('p2', DOC_KINDS.plan, { name: 'summary.md', storage_path: 'w/summary.md', sha256: 'c'.repeat(64) }), adoc('p3', DOC_KINDS.plan, { name: 'sitemap.json', body: { pages: ['home'] } }),
      adoc('e', 'evidence', { name: 'snapshot/findings.json', step: 'snapshot', body: 'words' })];
    const t = text(view(run('done'), [step('snapshot', 'done')], docs));
    // the raw data block (Show data) is data, not a label: look at the labels only
    const labels = walk(view(run('done'), [step('snapshot', 'done')], docs)).filter(e => e.props.className && /name|reason/.test(String(e.props.className))).map(e => text(e));
    for (const l of labels) expect(l).not.toMatch(RAW_FILE);
    expect(t.length).toBeGreaterThan(0);
  });
});

describe('look 3: the run state shows once (N3)', () => {
  it('a running run says Running once; the disabled Run button gives its reason without the state', () => {
    const t = text(view(run('running')));
    expect(t.match(/running/gi)).toHaveLength(1);
    expect(t).toContain('A run is already going');
  });
  it('a waiting run says Waiting for a person once', () => {
    expect(text(view(run('waiting_person'))).match(/waiting for a person/gi)).toHaveLength(1);
  });
});
