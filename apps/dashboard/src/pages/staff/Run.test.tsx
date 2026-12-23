import order from 'virtual:run-order';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView, type RunViewProps } from './Run';
import { planLinks, APPROVAL_FILE, APPROVAL_STEP, DOC_KINDS, approveGate, approvalFor, openKey, bodyText, controls, nothingToRun, countSteps, countsLine, groupDocs, stepView, stepLabel, reasonText, type DocRow, type RunRow, type RunState, type StepRow, type StepState } from './run-view';
import { text, walk } from './tree.test.kit';

const run = (state: RunState, o: Partial<RunRow> = {}): RunRow => ({ id: 'r1', state, waiting_for: null, error: null, created_at: '2026-12-05T10:00:00Z', started_at: null, finished_at: null, ...o });
const step = (name: string, state: StepState, o: Partial<StepRow> = {}): StepRow => ({ step: name, station: order.steps.find(x => x.id === name)?.station ?? 'site', part: null, state, skip_reason: null, detail: null, ...o });
const ALL_STEP_STATES: StepState[] = ['pending', 'running', 'done', 'skipped', 'waiting_person', 'waiting_claude', 'failed', 'blocked'];
const noop = () => {};
const props = (o: Partial<RunViewProps> & { run: RunRow | null; steps?: StepRow[]; docs?: DocRow[] }): RunViewProps => ({
  data: { run: o.run, steps: o.steps ?? [], docs: o.docs ?? [] }, note: o.note ?? null, busy: o.busy ?? false, onRun: o.onRun ?? noop, onResume: o.onResume ?? noop, onFile: o.onFile ?? noop, opened: o.opened, onApprove: o.onApprove,
});
const view = (o: Parameters<typeof props>[0]) => RunView(props(o));
const buttons = (tree: ReturnType<typeof view>) => walk(tree).filter(e => e.type === 'button');
const labelled = (tree: ReturnType<typeof view>, label: string) => buttons(tree).find(b => text(b) === label);

describe('step words', () => {
  it('gives each of the 8 step states its own words', () => {
    const labels = ALL_STEP_STATES.map(s => stepView(step('doctor', s, { skip_reason: 'no-site', detail: 'x' })).label);
    expect(new Set(labels).size).toBe(8);
  });
  it('skipped and blocked are pills with their line; the others are plain', () => {
    expect(stepView(step('doctor', 'skipped', { skip_reason: 'no-site' }))).toMatchObject({ kind: 'pill', note: 'This part did not finish.' });
    expect(stepView(step('doctor', 'blocked', { detail: 'the page would not load' }))).toMatchObject({ kind: 'pill', note: 'This part did not finish.' });
    for (const s of ['pending', 'running', 'done', 'waiting_person', 'waiting_claude', 'failed'] as StepState[]) expect(stepView(step('doctor', s)).kind).toBe('plain');
  });
  it('seeded fault: blocked shown as failed (own words, own pill)', () => {
    const b = stepView(step('doctor', 'blocked', { detail: 'x' })), f = stepView(step('doctor', 'failed', { detail: 'x' }));
    expect(b.label).not.toBe(f.label); expect(b.kind).not.toBe(f.kind);
    const tree = view({ run: run('blocked', { error: 'cannot go on' }), steps: [step('doctor', 'blocked', { detail: 'x' })] });
    expect(walk(tree).filter(e => e.props['data-step'] === 'doctor')[0]!.props['data-state']).toBe('blocked');
    expect(text(tree)).toContain('Blocked'); expect(text(tree)).not.toContain('Failed');
  });
  it('seeded fault: a skipped step counted as missing (also blocked and failed: not missing)', () => {
    const c = countSteps([step('doctor', 'done'), step('vantage', 'skipped', { skip_reason: 'no-site' }), step('psi', 'blocked', { detail: 'x' }), step('crux', 'failed'), step('checker', 'pending'), step('intake', 'waiting_claude')]);
    expect(c).toEqual({ done: 1, skipped: 1, blocked: 1, failed: 1, missing: 2 });
    expect(countsLine(c)).toBe('1 done, 1 skipped, 1 blocked, 1 failed, 2 to do');
    const tree = view({ run: run('running'), steps: [step('doctor', 'skipped', { skip_reason: 'no-site' })] });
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
    const steps = [step('doctor', 'done'), held('b'), held('c')];
    expect(nothingToRun(run('done'), steps)).toBeNull();
    expect(text(view({ run: run('done'), steps }))).not.toContain('nothing to run');
  });
  it('guard: skipped for another reason, or a run not done, is not this line', () => {
    expect(nothingToRun(run('done'), [step('doctor', 'skipped', { skip_reason: 'no-site' })])).toBeNull();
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
      // never beside "Waiting for a person": that run is not going, it waits
      expect(text(tree).includes('A run is already going'), s).toBe(s !== 'waiting_person');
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
  it('a person wait with no question to answer and no file to approve says so, above the bare Resume (HEAD 2026-12-13 06:00)', () => {
    const LINE = 'Nothing to answer here. Press Resume to go on.';
    const tree = view({ run: run('waiting_person'), steps: [step('doctor', 'waiting_person')] });
    const all = walk(tree);
    const at = all.findIndex(e => e.type === 'p' && text(e) === LINE);
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(all.indexOf(labelled(tree, 'Resume')!));
    expect(text(waitApprove('approve-business', [bodyRow('business', SHA_A)]))).not.toContain(LINE);
    for (const s of ['queued', 'running', 'waiting_claude', 'done', 'failed'] as RunState[]) expect(text(view({ run: run(s) })), s).not.toContain(LINE);
  });
});

describe('documents', () => {
  const pdf: DocRow = { id: 'd1', kind: 'client-copy-pdf', name: '', step: null, body: null, storage_path: 'w/r1/audit.pdf', sha256: null };
  const plan: DocRow = { id: 'd2', kind: 'page-plan', name: '', step: null, body: { pages: ['home', 'contact'] }, storage_path: null, sha256: null };
  const stepDoc: DocRow = { id: 'd3', kind: 'findings', name: 'speed', step: 'snapshot', body: 'plain words', storage_path: null, sha256: null };
  it('groups by step, run-level documents first', () => {
    expect(groupDocs([stepDoc, pdf, plan]).map(g => [g.step, g.docs.map(d => d.id)])).toEqual([[null, ['d1', 'd2']], ['snapshot', ['d3']]]);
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
    expect(t).toContain('The run stopped answering'); expect(t).toContain('The run did not start. Try again.');
  });
});

const SHA_A = 'a'.repeat(64), SHA_B = 'b'.repeat(64);
const adoc = (id: string, kind: string, o: Partial<DocRow> = {}): DocRow => ({ id, kind, name: '', step: null, body: null, storage_path: null, sha256: null, ...o });
const bodyRow = (kind: string, sha: string | null, id = 'ab-' + kind): DocRow => adoc(id, DOC_KINDS.approvalPrefix + kind, { body: { ok: 1 }, sha256: sha });
const fileRow = (kind: string, sha: string | null, id = 'af-' + kind): DocRow => adoc(id, DOC_KINDS.approvalPrefix + kind, { storage_path: 'w/r1/' + kind + '.json', sha256: sha });
const waitApprove = (stepId: string, docs: DocRow[], o: Partial<RunViewProps> = {}) => view({ run: run('waiting_person'), steps: [step(stepId, 'waiting_person', { detail: 'Read business.json, then approve it' })], docs, ...o });

describe('the waiting need (RUN-SCREEN-2)', () => {
  it('a waiting run shows the waiting step detail as written, above Resume', () => {
    const tree = view({ run: run('waiting_person', { waiting_for: 'old line' }), steps: [step('snapshot', 'waiting_person', { detail: 'Person needed: confirm the address with the client' })] });
    const t = text(tree);
    expect(t).toContain('Person needed: confirm the address with the client');
    expect(t.indexOf('Person needed')).toBeLessThan(t.indexOf('Resume'));
    expect(t).not.toContain('old line');
  });
  it('without a step detail the run waiting_for is the line; other states show no need', () => {
    expect(text(view({ run: run('waiting_person', { waiting_for: 'the owner' }) }))).toContain('the owner');
    expect(walk(view({ run: run('running'), steps: [step('doctor', 'waiting_person', { detail: 'x' })] })).some(e => e.props['data-need'] !== undefined)).toBe(false);
  });
});

describe('Approve on an approve-<kind> wait', () => {
  it('the two kind lists equal those of lib-approval-files.mjs (the one the worker and take read)', () => {
    const src = readFileSync(new URL('../../../../../skills/programmatic-enterprise-web-performance/scripts/lib-approval-files.mjs', import.meta.url), 'utf8');
    const grab = (name: string): Record<string, string> => {
      const m = new RegExp('export const ' + name + ' = (\\{[^}]*\\});').exec(src);
      return m ? (new Function('return ' + m[1]!))() as Record<string, string> : {};
    };
    expect(Object.keys(grab('APPROVAL_STEP')).length).toBeGreaterThan(0);
    expect(APPROVAL_STEP).toEqual(grab('APPROVAL_STEP')); expect(APPROVAL_FILE).toEqual(grab('APPROVAL_FILE'));
  });
  it('shows the document and Approve, no Resume; the step ids map to their kinds', () => {
    const tree = waitApprove('approve-business', [bodyRow('business', SHA_A)]);
    expect(labelled(tree, 'Approve')).toBeTruthy(); expect(labelled(tree, 'Resume')).toBeUndefined();
    expect(text(walk(tree).find(e => e.props['data-approve'] === 'business')!)).toContain('"ok"');
    for (const [s, k] of [['approve-seeds', 'seeds'], ['approve-competitors', 'competitors'], ['approve-cost', 'research-cost'], ['approve-targets', 'targets']]) expect(approvalFor(run('waiting_person'), [step(s!, 'waiting_person')], [])!.kind).toBe(k);
  });
  it('the plan approval lists the files of digest.json, one link each, in its order (PLAN-FOLDER-DIGEST)', () => {
    const digest = adoc('ab-plan', DOC_KINDS.approvalPrefix + 'plan', { name: 'plan/digest.json', body: { files: [{ path: 'sitemap.json', sha256: 'a' }, { path: 'briefs/home.md', sha256: 'b' }] }, sha256: SHA_A });
    const pf = (id: string, name: string) => adoc(id, DOC_KINDS.plan, { name, storage_path: 'w/r1/' + id });
    const docs = [digest, pf('p-home', 'plan/briefs/home.md'), pf('p-sum', 'plan/summary.md'), pf('p-map', 'plan/sitemap.json')];
    const ap = approvalFor(run('waiting_person'), [step('approve-plan', 'waiting_person')], docs)!;
    expect(planLinks(ap, docs).map(d => d.id)).toEqual(['p-map', 'p-home']);
    const block = walk(waitApprove('approve-plan', docs)).find(e => e.props['data-approve'] === 'plan')!;
    const links = walk(block).filter(e => e.props['data-doc'] !== undefined && e.props['data-form'] === 'file');
    expect(links.map(e => e.props['data-doc'])).toEqual(['p-map', 'p-home']);
  });
  it('a waiting approve-plan step shows the plan file and Approve, no Resume (PLAN-APPROVAL-FILE)', () => {
    const tree = waitApprove('approve-plan', [bodyRow('plan', SHA_A)]);
    expect(approvalFor(run('waiting_person'), [step('approve-plan', 'waiting_person')], [])!.kind).toBe('plan');
    expect(labelled(tree, 'Approve')).toBeTruthy(); expect(labelled(tree, 'Resume')).toBeUndefined();
    const block = walk(tree).find(e => e.props['data-approve'] === 'plan');
    expect(block).toBeTruthy(); expect(text(block!)).toContain('"ok"');
    expect(text(tree)).toContain('Page plan file');
  });
  it('a body row is enabled at once (its body is shown); an upload row waits for its Get the file, and a changed sha needs it again', () => {
    const b = bodyRow('business', SHA_A), f = fileRow('business', SHA_A);
    expect(approveGate({ kind: 'business', doc: b }, new Set()).enabled).toBe(true);
    expect(approveGate({ kind: 'business', doc: f }, new Set()).enabled).toBe(false);
    expect(approveGate({ kind: 'business', doc: f }, new Set([openKey(f)])).enabled).toBe(true);
    expect(approveGate({ kind: 'business', doc: { ...f, sha256: SHA_B } }, new Set([openKey(f)])).enabled).toBe(false);
    const tree = waitApprove('approve-business', [f]);
    expect(labelled(tree, 'Approve')!.props.disabled).toBe(true); expect(text(tree)).toContain('Open the file first');
    expect(labelled(waitApprove('approve-business', [f], { opened: new Set([openKey(f)]) }), 'Approve')!.props.disabled).toBe(false);
  });
  it('seeded fault: Approve enabled without a fingerprint (either shape), or with no document', () => {
    for (const d of [bodyRow('business', null), fileRow('business', null)]) {
      const tree = waitApprove('approve-business', [d], { opened: new Set([openKey(d)]) });
      expect(labelled(tree, 'Approve')!.props.disabled).toBe(true); expect(text(tree)).toContain('Not checked yet, so it cannot be approved. Press Resume to check it again.');
    }
    const none = waitApprove('approve-business', []);
    expect(labelled(none, 'Approve')!.props.disabled).toBe(true); expect(text(none)).toContain('The file to approve is not here yet');
  });
  it('an unchecked file names a real way on: the sentence, and Resume shown and enabled (Approve stays off)', () => {
    const onResume = vi.fn();
    for (const d of [bodyRow('business', null), fileRow('business', null)]) {
      const tree = waitApprove('approve-business', [d], { opened: new Set([openKey(d)]), onResume });
      expect(text(tree)).toContain('Not checked yet, so it cannot be approved. Press Resume to check it again.');
      expect(labelled(tree, 'Approve')!.props.disabled).toBe(true);
      const r = labelled(tree, 'Resume')!;
      expect(r).toBeDefined(); expect(r.props.disabled).toBe(false);
      (r.props.onClick as () => void)();
    }
    expect(onResume).toHaveBeenCalledTimes(2);
    expect(labelled(waitApprove('approve-business', [bodyRow('business', SHA_A)]), 'Resume')).toBeUndefined();
  });
  it('seeded fault: Approve sends another document\'s sha (the row of the waiting kind is the one sent; a re-read row carries the new sha)', () => {
    const onApprove = vi.fn();
    const docs = [bodyRow('seeds', SHA_B), bodyRow('business', SHA_A)];
    (labelled(waitApprove('approve-business', docs, { onApprove }), 'Approve')!.props.onClick as () => void)();
    expect(onApprove).toHaveBeenCalledWith('business', SHA_A);
    const again = vi.fn();
    (labelled(waitApprove('approve-business', [bodyRow('business', SHA_B)], { onApprove: again }), 'Approve')!.props.onClick as () => void)();
    expect(again).toHaveBeenCalledWith('business', SHA_B);
  });
  it('a disabled Approve sends nothing even if pressed', () => {
    const onApprove = vi.fn();
    (labelled(waitApprove('approve-business', [bodyRow('business', null)], { onApprove }), 'Approve')!.props.onClick as () => void)();
    expect(onApprove).not.toHaveBeenCalled();
  });
});

describe('Report PDF and Page plan by kind', () => {
  it('a done run names the two by their kind, each with its own Get the file; evidence stays as it is', () => {
    const docs = [adoc('p1', DOC_KINDS.pdf, { storage_path: 'w/r1/a.pdf', sha256: SHA_A }), adoc('p2', DOC_KINDS.plan, { name: 'summary.md', storage_path: 'w/r1/summary.md', sha256: SHA_B }), adoc('p3', DOC_KINDS.plan, { name: 'sitemap.json', body: { pages: ['home'] } }), adoc('e1', 'evidence', { name: 'speed', body: 'x' })];
    const tree = view({ run: run('done'), docs });
    const name = (id: string) => text(walk(tree).find(e => e.props['data-doc'] === id)!);
    expect(name('p1')).toContain('Report PDF'); expect(name('p1')).not.toContain('Page plan');
    expect(name('p2')).toContain('Page plan'); expect(name('p2')).not.toContain('Report PDF');
    expect(name('p3')).toContain('Page list'); expect(name('p3')).toContain('"pages"'); expect(name('p3')).not.toContain('Report PDF');
    expect(name('p2')).toContain('Page plan summary');
    expect(name('e1')).toContain('Evidence: speed');
    expect(buttons(tree).filter(b => text(b) === 'Get the file')).toHaveLength(2);
  });
});

describe('the run screen speaks words (RS2-LOOKFIX)', () => {
  const RAW = ['city-centres', 'search-console', 'page-plan', 'audit-pdf', 'approval-business', 'findings: speed', 'client-copy-pdf', 'evidence:'];
  const docs = [adoc('p1', DOC_KINDS.pdf, { storage_path: 'w/a.pdf', sha256: SHA_A }), adoc('p2', DOC_KINDS.plan, { name: 'sitemap.json', body: { pages: ['home', 'services', 'contact'] } }),
    adoc('p3', 'evidence', { name: 'findings.json', step: 'city-centres', body: 'plain words' }), adoc('p4', 'approval-business', { name: 'business.json', step: 'page-plan', storage_path: 'w/b.json', sha256: SHA_B })];
  const steps = [step('city-centres', 'done'), step('search-console', 'failed', { detail: 'Search page did not load' }), step('page-plan', 'pending')];
  it('every step and document name comes from one label map; an unknown id falls back to words', () => {
    const t = text(view({ run: run('done'), steps, docs }));
    for (const raw of RAW) expect(t).not.toContain(raw);
    for (const w of ['Town locations', 'Search Console numbers', 'Page plan', 'Report PDF', 'Business file', 'Evidence from Town locations']) expect(t).toContain(w);
    expect(stepLabel('some-new-step')).toBe('Some new step');
    // every step of the pipeline has a plain name of its own, none is the engine id in words (Analysis judge, Authority vet)
    expect(order.steps.map(s => s.id).filter(id => stepLabel(id) === id.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase()) && id !== 'page-plan')).toEqual([]);
    expect(['analysis-judge', 'authority-vet', 'audit-writer', 'client-copy-pdf', 'client-copy'].map(stepLabel)).toEqual(['Check of the findings', 'Check of the linking sites', 'Report writing', 'Report PDF', 'Report layout']);
    expect(text(view({ run: run('done'), steps: [step('some-new-step', 'done')] }))).toContain('Some new step'); // unknown id on purpose
  });
  it('a run that failed after a step ran says where it stopped; "did not start" is only for a start error', () => {
    const t = text(view({ run: run('failed'), steps }));
    expect(t).toContain('The run stopped at Search Console numbers'); expect(t).not.toContain('did not start');
    expect(text(view({ run: run('failed'), steps: [step('city-centres', 'pending')] }))).not.toContain('The run stopped at');
  });
  it('a known reason is a plain sentence from one map, and a failed step puts its reason on its own line', () => {
    expect(reasonText('no heartbeat from the worker')).toBe('The run stopped answering');
    expect(reasonText('something else')).toBe('something else');
    const t = text(view({ run: run('failed', { error: 'no heartbeat from the worker' }), steps }));
    expect(t).toContain('The run stopped answering'); expect(t).not.toContain('heartbeat');
    const li = walk(view({ run: run('failed'), steps })).find(e => e.props['data-step'] === 'search-console')!;
    expect(walk(li).some(e => e.props['data-reason'] !== undefined && text(e) === 'This part did not finish.')).toBe(true);
  });
  it('the page plan shows as a list of page names, never as JSON text', () => {
    const tree = view({ run: run('done'), docs });
    const lines = walk(tree).find(e => e.props['data-doc'] === 'p2')!;
    const list = walk(lines).find(e => e.props['data-lines'] !== undefined)!;
    expect(text(list)).toBe('HomeServicesContact');
    expect(text(list)).not.toMatch(/[{}"]/);
  });
  it('an approval file has ONE Get the file button, not a second row under Documents', () => {
    const f = fileRow('business', SHA_A);
    const tree = waitApprove('approve-business', [f, adoc('x', 'evidence', { body: 'w' })]);
    expect(buttons(tree).filter(b => text(b) === 'Get the file')).toHaveLength(1);
    expect(walk(tree).filter(e => e.props['data-doc'] === f.id)).toHaveLength(1);
  });
});

import { Run } from './Run';
import { titleOf } from './effects.test.kit';
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('../../data', async orig => ({ ...(await orig<object>()), useClientBoard: () => ({ data: [{ id: 'ws-1', name: 'TEST title client' }], isLoading: false, error: null }) }));
vi.mock('./run-data', async orig => ({ ...(await orig<object>()), useRun: () => ({ data: { run: null, steps: [], docs: [] }, error: false, reload() {} }) }));
vi.mock('@tanstack/react-router', () => ({ Link: () => null, useParams: () => ({ ws: 'ws-1' }) }));
describe('the tab title (STAFF-WORDS)', () => {
  it('the run screen is titled with the client name from the board, then run', () => { expect(titleOf(Run, {})).toBe('TEST title client: run'); });
});

describe('the steps by station (RUNORDER)', () => {
  const steps = [step('capture-maps', 'done'), step('doctor', 'done'), step('classify', 'pending'), step('approve-business', 'waiting_person', { detail: 'x' }), step('local-grid-plan', 'running'), step('collect-maps', 'pending'), step('confirm-profile', 'waiting_person')];
  const tree = view({ run: run('waiting_person'), steps });
  const lines = (t: ReturnType<typeof view>) => walk(t).filter(e => e.props['data-step']);
  it('draws one heading per station in pipeline order, the step lines under their own', () => {
    const blocks = walk(tree).filter(e => e.props['data-station']);
    expect(blocks.map(b => b.props['data-station'])).toEqual(['site', 'business', 'local']);
    expect(walk(blocks[0]!).filter(e => e.props['data-step']).map(e => e.props['data-step'])).toEqual(['doctor']);
    expect(text(blocks[1]!)).toContain('Who the business is');
  });
  it('keeps every step line with its data-step and data-state', () => {
    expect(lines(tree).map(e => e.props['data-step']).sort()).toEqual(steps.map(s => s.step).sort());
    expect(lines(tree).find(e => e.props['data-step'] === 'approve-business')!.props['data-state']).toBe('waiting_person');
  });
  it('a pending step names the step it waits for', () => {
    const li = lines(tree).find(e => e.props['data-step'] === 'collect-maps')!;
    expect(walk(li).some(e => e.props['data-waits-for'])).toBe(true);
  });
  it('a blocked step shows one Waits for line and not the engine BLOCKED: waits for detail (RUNORDER-2)', () => {
    const dep = order.steps.find(x => x.id === 'collect-maps')!.dependsOn[0]!;
    const own = [step(dep, 'running'), step('collect-maps', 'blocked', { detail: 'BLOCKED: waits for ' + dep + ' (BLOCKED) | unblocks: x' })];
    const li = lines(view({ run: run('running'), steps: own })).find(e => e.props['data-step'] === 'collect-maps')!;
    expect(walk(li).filter(e => e.props['data-waits-for']).length).toBe(1);
    expect(text(li)).not.toContain('BLOCKED: waits for');
    const other = [step(dep, 'running'), step('collect-maps', 'blocked', { detail: 'no key set' })];
    expect(text(lines(view({ run: run('running'), steps: other })).find(e => e.props['data-step'] === 'collect-maps')!)).toContain('This part did not finish.');
  });
  it('a blocked step with no Waits for line says in plain words what it waits for (RUNORDER-2 review)', () => {
    const dep = order.steps.find(x => x.id === 'collect-maps')!.dependsOn[0]!;
    const own = [step(dep, 'done'), step('collect-maps', 'blocked', { detail: 'BLOCKED: waits for ' + dep + ' (BLOCKED) | unblocks: x' })];
    const li = lines(view({ run: run('running'), steps: own })).find(e => e.props['data-step'] === 'collect-maps')!;
    expect(walk(li).filter(e => e.props['data-waits-for']).length).toBe(0);
    expect(text(li)).toContain('Waits for ');
    expect(text(li)).not.toContain('BLOCKED');
  });
  it('a person step says what to do and which button', () => {
    const li = lines(tree).find(e => e.props['data-step'] === 'approve-business')!;
    expect(text(li)).toContain('Approve');
    expect(text(lines(tree).find(e => e.props['data-step'] === 'confirm-profile')!)).toContain('Resume');
  });
  it('what a step reads stands with the team details, not in its row', () => {
    const li = lines(tree).find(e => e.props['data-step'] === 'collect-maps')!;
    expect(text(li)).not.toContain('Google Maps grid');
    expect(text(walk(tree).find(e => e.props['data-team'] !== undefined)!)).toContain('Google Maps grid');
  });
});

describe('one place for the team (AUDIT-7AM look 4)', () => {
  it('a run with a raw reason, step notes and documents says "Details for our team" once', () => {
    const tree = view({ run: run('failed', { error: 'something odd happened' }), steps: [step('doctor', 'failed', { detail: 'raw words' })], docs: [{ id: 'd1', kind: 'evidence', name: 'x', step: 'doctor', body: 'w', storage_path: null, sha256: null }] });
    expect(walk(tree).filter(e => e.type === 'summary' && text(e) === 'Details for our team')).toHaveLength(1);
    const box = walk(tree).find(e => e.props['data-team'] !== undefined)!;
    expect(walk(box).some(e => e.props['data-doc'] === 'd1')).toBe(true);
    expect(walk(box).some(e => e.props['data-raw-reason'] !== undefined)).toBe(true);
    expect(walk(box).some(e => e.props['data-raw'] !== undefined)).toBe(true);
  });
});
