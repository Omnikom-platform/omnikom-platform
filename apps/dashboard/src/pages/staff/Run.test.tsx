import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView, type RunViewProps } from './Run';
import { bodyText, controls, nothingToRun, countSteps, countsLine, groupDocs, stepView, type DocRow, type RunRow, type RunState, type StepRow, type StepState } from './run-view';
import { text, walk } from './tree.test.kit';

const run = (state: RunState, o: Partial<RunRow> = {}): RunRow => ({ id: 'r1', state, waiting_for: null, error: null, created_at: '2026-12-05T10:00:00Z', started_at: null, finished_at: null, ...o });
const step = (name: string, state: StepState, o: Partial<StepRow> = {}): StepRow => ({ step: name, station: 'collect', part: null, state, skip_reason: null, detail: null, ...o });
const ALL_STEP_STATES: StepState[] = ['pending', 'running', 'done', 'skipped', 'waiting_person', 'waiting_claude', 'failed', 'blocked'];
const noop = () => {};
const props = (o: Partial<RunViewProps> & { run: RunRow | null; steps?: StepRow[]; docs?: DocRow[] }): RunViewProps => ({
  data: { run: o.run, steps: o.steps ?? [], docs: o.docs ?? [] }, note: o.note ?? null, busy: o.busy ?? false, onRun: o.onRun ?? noop, onResume: o.onResume ?? noop, onFile: o.onFile ?? noop,
});
const view = (o: Parameters<typeof props>[0]) => RunView(props(o));
const buttons = (tree: ReturnType<typeof view>) => walk(tree).filter(e => e.type === 'button');
const labelled = (tree: ReturnType<typeof view>, label: string) => buttons(tree).find(b => text(b) === label);

describe('step words', () => {
  it('gives each of the 8 step states its own words', () => {
    const labels = ALL_STEP_STATES.map(s => stepView(step('a', s, { skip_reason: 'no-site', detail: 'x' })).label);
    expect(new Set(labels).size).toBe(8);
  });
  it('skipped and blocked are pills with their line; the others are plain', () => {
    expect(stepView(step('a', 'skipped', { skip_reason: 'no-site' }))).toMatchObject({ kind: 'pill', note: 'no-site' });
    expect(stepView(step('a', 'blocked', { detail: 'the page would not load' }))).toMatchObject({ kind: 'pill', note: 'the page would not load' });
    for (const s of ['pending', 'running', 'done', 'waiting_person', 'waiting_claude', 'failed'] as StepState[]) expect(stepView(step('a', s)).kind).toBe('plain');
  });
  it('seeded fault: blocked shown as failed (own words, own pill)', () => {
    const b = stepView(step('a', 'blocked', { detail: 'x' })), f = stepView(step('a', 'failed', { detail: 'x' }));
    expect(b.label).not.toBe(f.label); expect(b.kind).not.toBe(f.kind);
    const tree = view({ run: run('blocked', { error: 'cannot go on' }), steps: [step('a', 'blocked', { detail: 'x' })] });
    expect(walk(tree).filter(e => e.props['data-step'] === 'a')[0]!.props['data-state']).toBe('blocked');
    expect(text(tree)).toContain('Blocked'); expect(text(tree)).not.toContain('Failed');
  });
  it('seeded fault: a skipped step counted as missing (also blocked and failed: not missing)', () => {
    const c = countSteps([step('a', 'done'), step('b', 'skipped', { skip_reason: 'no-site' }), step('c', 'blocked', { detail: 'x' }), step('d', 'failed'), step('e', 'pending'), step('f', 'waiting_claude')]);
    expect(c).toEqual({ done: 1, skipped: 1, blocked: 1, failed: 1, missing: 2 });
    expect(countsLine(c)).toBe('1 done, 1 skipped, 1 blocked, 1 failed, 2 to do');
    const tree = view({ run: run('running'), steps: [step('a', 'skipped', { skip_reason: 'no-site' })] });
    expect(text(tree)).toContain('0 to do');
  });
});

describe('nothing to run', () => {
  const held = (n: string) => step(n, 'skipped', { skip_reason: 'held' });
  it('a done run whose steps are all skipped as held says "nothing to run: N held" and is not failed', () => {
    const tree = view({ run: run('done'), steps: [held('a'), held('b'), held('c')] });
    expect(nothingToRun(run('done'), [held('a'), held('b'), held('c')])).toBe(3);
    expect(text(tree)).toContain('nothing to run: 3 held');
    expect(text(tree)).not.toContain('Failed');
    expect(walk(tree).some(e => e.props.role === 'alert')).toBe(false);
  });
  it('guard: a done run with one step that ran and 2 held is not "nothing to run"', () => {
    const steps = [step('a', 'done'), held('b'), held('c')];
    expect(nothingToRun(run('done'), steps)).toBeNull();
    expect(text(view({ run: run('done'), steps }))).not.toContain('nothing to run');
  });
  it('guard: skipped for another reason, or a run not done, is not this line', () => {
    expect(nothingToRun(run('done'), [step('a', 'skipped', { skip_reason: 'no-site' })])).toBeNull();
    expect(nothingToRun(run('running'), [held('a')])).toBeNull();
    expect(nothingToRun(run('done'), [])).toBeNull();
  });
});

describe('the Run button', () => {
  it('is enabled when no run is going (none, done, failed, blocked, cancelled) and says nothing of a reason', () => {
    for (const r of [null, run('done'), run('failed', { error: 'x' }), run('blocked', { error: 'x' }), run('cancelled')]) {
      const b = labelled(view({ run: r }), 'Run');
      expect(b, String(r?.state)).toBeTruthy(); expect(b!.props.disabled, String(r?.state)).toBe(false);
      expect(controls(r).runReason).toBeNull();
    }
  });
  it('seeded fault: Run enabled while a run is active (queued, running, waiting_person, waiting_claude: disabled, with the reason shown)', () => {
    for (const s of ['queued', 'running', 'waiting_person', 'waiting_claude'] as RunState[]) {
      const tree = view({ run: run(s, { waiting_for: 'the owner of the client' }) });
      expect(labelled(tree, 'Run')!.props.disabled, s).toBe(true);
      expect(text(tree), s).toContain('A run is already going');
    }
  });
  it('is also disabled while its own press is in flight, and the press calls onRun', () => {
    expect(labelled(view({ run: null, busy: true }), 'Run')!.props.disabled).toBe(true);
    const onRun = vi.fn(); (labelled(view({ run: null, onRun }), 'Run')!.props.onClick as () => void)();
    expect(onRun).toHaveBeenCalledTimes(1);
  });
});

describe('Resume and waiting', () => {
  it('Resume shows on a run waiting for a person, with what it waits for, and its press calls onResume', () => {
    const onResume = vi.fn();
    const tree = view({ run: run('waiting_person', { waiting_for: 'the client to confirm the address' }), onResume });
    expect(text(tree)).toContain('the client to confirm the address');
    (labelled(tree, 'Resume')!.props.onClick as () => void)();
    expect(onResume).toHaveBeenCalledTimes(1);
  });
  it('seeded fault: Resume shown on a run not waiting for a person (every other state has none)', () => {
    for (const s of ['queued', 'running', 'waiting_claude', 'done', 'failed', 'blocked', 'cancelled'] as RunState[]) {
      expect(labelled(view({ run: run(s, { error: 'x' }) }), 'Resume'), s).toBeUndefined();
    }
    expect(labelled(view({ run: null }), 'Resume')).toBeUndefined();
  });
  it('waiting for Claude has its words and no button but Run (which is disabled)', () => {
    const tree = view({ run: run('waiting_claude') });
    expect(text(tree)).toContain('Waiting for Claude');
    expect(buttons(tree).map(b => text(b))).toEqual(['Run']);
  });
});

describe('documents', () => {
  const pdf: DocRow = { id: 'd1', kind: 'audit-pdf', name: '', step: null, body: null, storage_path: 'w/r1/audit.pdf' };
  const plan: DocRow = { id: 'd2', kind: 'page-plan', name: '', step: null, body: { pages: ['home', 'contact'] }, storage_path: null };
  const stepDoc: DocRow = { id: 'd3', kind: 'findings', name: 'speed', step: 'site-scan', body: 'plain words', storage_path: null };
  it('groups by step, run-level documents first', () => {
    expect(groupDocs([stepDoc, pdf, plan]).map(g => [g.step, g.docs.map(d => d.id)])).toEqual([[null, ['d1', 'd2']], ['site-scan', ['d3']]]);
  });
  it('a body is text (a string as it is, a document as indented JSON); a path is a "Get the file" button that passes the document id', () => {
    const onFile = vi.fn();
    const tree = view({ run: run('done'), docs: [pdf, plan, stepDoc], onFile });
    const doc = (id: string) => walk(tree).find(e => e.props['data-doc'] === id)!;
    expect(doc('d1').props['data-form']).toBe('file'); expect(doc('d2').props['data-form']).toBe('body'); expect(doc('d3').props['data-form']).toBe('body');
    expect(text(doc('d3'))).toContain('plain words'); expect(text(doc('d2'))).toContain('"pages"');
    expect(bodyText({ a: 1 })).toBe('{\n  "a": 1\n}');
    const b = labelled(tree, 'Get the file')!; expect(buttons(tree).filter(x => text(x) === 'Get the file')).toHaveLength(1);
    (b.props.onClick as () => void)(); expect(onFile).toHaveBeenCalledWith('d1');
    expect(text(doc('d1'))).not.toContain('w/r1/audit.pdf');
  });
});

describe('states of the screen', () => {
  it('no run: Run, and "No run for this client yet."', () => { expect(text(view({ run: null }))).toContain('No run for this client yet.'); });
  it('a run with no steps or documents says so', () => { const t = text(view({ run: run('queued') })); expect(t).toContain('No steps yet.'); expect(t).toContain('No documents yet.'); });
  it('a failed run shows its error line and the note of a failed press', () => {
    const t = text(view({ run: run('failed', { error: 'no heartbeat' }), note: 'The run did not start. Try again.' }));
    expect(t).toContain('no heartbeat'); expect(t).toContain('The run did not start. Try again.');
  });
});
