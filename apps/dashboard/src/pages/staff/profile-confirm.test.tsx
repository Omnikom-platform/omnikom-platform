import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView } from './Run';
import { profilePanel, ProfileConfirm } from './ProfileConfirm';
import { PROFILE_TEXT, LINK, ProfileProblem, profilePlaces, profileReady, saveProfileAnswer, type AnswerRow } from './profile-confirm';
import type { DocRow, RunRow, StepRow } from './run-view';
import { text, walk } from './tree.test.kit';

const REPO = resolve(import.meta.dirname, '../../../../..');
const SK = 'skills/programmatic-enterprise-web-performance/';
const WS = 'aaaaaaaa-0000-4000-8000-000000000001';
const place = (id: string, kind: 'branch' | 'served', city: string, state: string, address?: string): AnswerRow => ({ id: 'a-' + id, question: 'position.place', item: id, value: { kind, city, state, profile: 'unknown', ...(address ? { address } : {}) }, confirmed_at: null });
const said = (id: string, answer: string, confirmed: boolean, link?: string): AnswerRow => ({ id: 'c-' + id, question: 'confirm.profile', item: id, value: { answer, ...(link ? { link } : {}) }, confirmed_at: confirmed ? '2026-12-11T10:00:00Z' : null });
const PLACES = [place('tx-austin', 'branch', 'Austin', 'TX', '1 Main St'), place('tx-dallas', 'served', 'Dallas', 'TX')];
const PROFILE_DOC = (body: unknown): DocRow => ({ id: 'd1', kind: 'evidence', name: 'capture-maps/captures/local/profile.json', step: 'capture-maps', body, storage_path: null, sha256: 'x' });
const FOUND = PROFILE_DOC({ state: 'read', name: 'Acme Doors', address: '1 Main St, Austin, TX', profileUrl: 'https://www.google.com/maps/place/acme' });
const send = (out: Record<string, unknown> | null = { id: 'ans1' }) => { const calls: [string, Record<string, unknown>][] = []; return { calls, send: async (a: string, args: Record<string, unknown>) => { calls.push([a, args]); return out; } }; };
const run: RunRow = { id: 'r1', state: 'waiting_person', waiting_for: null, error: null, created_at: '2026-12-11T10:00:00Z', started_at: null, finished_at: null };
const wait: StepRow = { step: 'confirm-profile', station: 'local', part: null, state: 'waiting_person', skip_reason: null, detail: 'NEEDS-INPUT confirm-profile: place tx-austin' };
const noop = () => {};
const rv = (answers: AnswerRow[], docs: DocRow[], o: { onProfile?: (p: string, a: string, l: string) => void; onResume?: () => void } = {}) =>
  RunView({ data: { run, steps: [wait], docs, answers }, note: null, busy: false, onRun: noop, onResume: o.onResume ?? noop, onFile: noop, onProfile: o.onProfile });
const buttons = (t: ReturnType<typeof rv>) => walk(t).filter(e => e.type === 'button').map(b => text(b));

describe('the places and what was found', () => {
  it('one row per place, with its label, the found profile for a branch only, and its answer', () => {
    const rows = profilePlaces([...PLACES, said('tx-austin', 'yes', true)], [FOUND]);
    expect(rows.map(r => r.id)).toEqual(['tx-austin', 'tx-dallas']);
    expect(rows[0]).toMatchObject({ label: 'Austin, TX, 1 Main St', found: { name: 'Acme Doors', address: '1 Main St, Austin, TX', link: 'https://www.google.com/maps/place/acme' }, answer: 'yes', confirmed: true });
    expect(rows[1]).toMatchObject({ label: 'Dallas, TX', found: null, answer: null, confirmed: false });
  });
  it('guard: a profile that was not read, or has no name, is none found; an answer not yet confirmed is not confirmed', () => {
    expect(profilePlaces(PLACES, [PROFILE_DOC({ state: 'blocked', name: 'X' })])[0]!.found).toBeNull();
    expect(profilePlaces(PLACES, [PROFILE_DOC({ state: 'read' })])[0]!.found).toBeNull();
    expect(profilePlaces(PLACES, [])[0]!.found).toBeNull();
    expect(profilePlaces([...PLACES, said('tx-austin', 'no', false)], [])[0]).toMatchObject({ answer: 'no', confirmed: false });
  });
  it('no place answers: no rows', () => { expect(profilePlaces([], [FOUND])).toEqual([]); });
  it('resume is ready only when EVERY place has a confirmed answer', () => {
    expect(profileReady(profilePlaces([...PLACES, said('tx-austin', 'yes', true)], [FOUND]))).toBe(false);
    expect(profileReady(profilePlaces([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', false)], [FOUND]))).toBe(false);
    expect(profileReady(profilePlaces([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', true)], [FOUND]))).toBe(true);
  });
});

describe('the contract', () => {
  it('the question text is the profileText of profile-inputs.json', () => {
    const rows = readFileSync(resolve(REPO, SK + 'schemas/profile-inputs.json'), 'utf8').split('\n').filter(l => l.startsWith('{"id"')).map(l => JSON.parse(l.replace(/,$/, '')) as { id: string; question?: { profileText?: string } });
    expect(PROFILE_TEXT).toBe(rows.find(r => r.id === 'position.place')!.question!.profileText);
    expect(text(profilePanel({ rows: profilePlaces(PLACES, [FOUND]), links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop }))).toContain(PROFILE_TEXT);
  });
  it('the link rule is the LINK of confirm-profile.mjs', () => {
    const m = /export const LINK = (\/.*\/);/.exec(readFileSync(resolve(REPO, SK + 'scripts/confirm-profile.mjs'), 'utf8'));
    expect(m, 'LINK is in confirm-profile.mjs').not.toBeNull();
    expect(LINK.toString()).toBe(m![1]);
  });
});

describe('saveProfileAnswer: the calls', () => {
  it('Yes is set_answer with the shared shape, then confirm_answer, and nothing else', async () => {
    const s = send(); await saveProfileAnswer(s.send, WS, 'tx-austin', 'yes', '');
    expect(s.calls).toEqual([
      ['set_answer', { workspace: WS, question: 'confirm.profile', item: 'tx-austin', value: { answer: 'yes' }, source: 'told' }],
      ['confirm_answer', { answer: 'ans1' }],
    ]);
  });
  it('No with a Maps link carries the link; Has none carries no link even when one is typed', async () => {
    const a = send(); await saveProfileAnswer(a.send, WS, 'tx-austin', 'no', ' https://maps.app.goo.gl/abc ');
    expect(a.calls[0]![1].value).toEqual({ answer: 'no', link: 'https://maps.app.goo.gl/abc' });
    const b = send(); await saveProfileAnswer(b.send, WS, 'tx-austin', 'none', 'https://maps.app.goo.gl/abc');
    expect(b.calls[0]![1].value).toEqual({ answer: 'none' });
    const c = send(); await saveProfileAnswer(c.send, WS, 'tx-austin', 'no', '');
    expect(c.calls[0]![1].value).toEqual({ answer: 'no' });
  });
  it('seeded fault: a link that is not a Maps or profile link is refused with no call', async () => {
    for (const bad of ['https://example.com/acme', 'http://www.google.com/maps/x', 'maps.google.com', 'https://www.google.com.evil.test/maps']) {
      const s = send();
      await expect(saveProfileAnswer(s.send, WS, 'tx-austin', 'no', bad)).rejects.toBeInstanceOf(ProfileProblem);
      expect(s.calls).toEqual([]);
    }
  });
  it('a fourth answer is refused with no call, and a set_answer with no id stops before confirm_answer', async () => {
    const s = send();
    await expect(saveProfileAnswer(s.send, WS, 'tx-austin', 'maybe' as never, '')).rejects.toThrow();
    expect(s.calls).toEqual([]);
    const n = send({}); await expect(saveProfileAnswer(n.send, WS, 'tx-austin', 'yes', '')).rejects.toThrow();
    expect(n.calls.map(c => c[0])).toEqual(['set_answer']);
  });
});

describe('the Run screen', () => {
  it('a confirm-profile wait shows each place with its found profile; Yes only where one was found', () => {
    const tree = profilePanel({ rows: profilePlaces(PLACES, [FOUND]), links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop });
    expect(walk(rv(PLACES, [FOUND])).some(e => e.type === ProfileConfirm)).toBe(true);
    const t = text(tree);
    expect(t).toContain('Austin, TX, 1 Main St'); expect(t).toContain('Dallas, TX'); expect(t).toContain('Acme Doors'); expect(t).toContain('None found');
    const austin = walk(tree).find(e => e.props['data-place'] === 'tx-austin')!;
    expect(walk(austin).filter(e => e.type === 'button').map(b => text(b))).toEqual(['Yes', 'No', 'Has none']);
    const dallas = walk(tree).find(e => e.props['data-place'] === 'tx-dallas')!;
    expect(walk(dallas).filter(e => e.type === 'button').map(b => text(b))).toEqual(['No', 'Has none']);
  });
  it('a found profile with no link offers no Yes (confirm-profile.mjs refuses yes without a found link, so the run would end blocked)', () => {
    const noLink = PROFILE_DOC({ state: 'read', name: 'Acme Doors', address: '1 Main St, Austin, TX' });
    const tree = profilePanel({ rows: profilePlaces(PLACES, [noLink]), links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop });
    expect(text(tree)).toContain('Acme Doors');
    const austin = walk(tree).find(e => e.props['data-place'] === 'tx-austin')!;
    expect(walk(austin).filter(e => e.type === 'button').map(b => text(b))).toEqual(['No', 'Has none']);
  });
  it('seeded fault: Resume on any one place is red: none, one of two, then both confirmed', () => {
    expect(buttons(rv(PLACES, [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true)], [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', false)], [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', true)], [FOUND]))).toContain('Resume');
  });
  it('a wait with no place answers keeps the plain Resume', () => { expect(buttons(rv([], []))).toContain('Resume'); });
  it('a step other than confirm-profile shows no places', () => {
    const tree = RunView({ data: { run, steps: [{ ...wait, step: 'site-scan' }], docs: [FOUND], answers: PLACES }, note: null, busy: false, onRun: noop, onResume: noop, onFile: noop });
    expect(text(tree)).not.toContain(PROFILE_TEXT); expect(buttons(tree)).toContain('Resume');
  });
});

describe('the panel presses', () => {
  const rows = profilePlaces(PLACES, [FOUND]);
  const panel = (o: Partial<Parameters<typeof profilePanel>[0]> = {}) => profilePanel({ rows, links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop, ...o });
  const press = (tree: ReturnType<typeof panel>, id: string, label: string) => (walk(walk(tree).find(e => e.props['data-place'] === id)!).find(e => e.type === 'button' && text(e) === label)!.props.onClick as () => void)();
  it('Yes and Has none save at once, with no link', () => {
    const onSave = vi.fn(); const tree = panel({ onSave, links: { 'tx-austin': 'https://maps.app.goo.gl/abc' } });
    press(tree, 'tx-austin', 'Yes'); press(tree, 'tx-dallas', 'Has none');
    expect(onSave.mock.calls).toEqual([['tx-austin', 'yes', ''], ['tx-dallas', 'none', '']]);
  });
  it('No with a typed Maps link saves the link', () => {
    const onSave = vi.fn(); press(panel({ onSave, links: { 'tx-dallas': 'https://maps.app.goo.gl/abc' } }), 'tx-dallas', 'No');
    expect(onSave.mock.calls).toEqual([['tx-dallas', 'no', 'https://maps.app.goo.gl/abc']]);
  });
  it('seeded fault: No with a non-Maps link shows the problem on the place and makes no save', () => {
    const onSave = vi.fn(), onProblem = vi.fn(); press(panel({ onSave, onProblem, links: { 'tx-dallas': 'https://example.com/x' } }), 'tx-dallas', 'No');
    expect(onSave).not.toHaveBeenCalled(); expect(onProblem).toHaveBeenCalledWith('tx-dallas', expect.stringContaining('link'));
    const shown = panel({ problems: { 'tx-dallas': 'Paste a Google Maps link' } });
    expect(text(walk(shown).find(e => e.props['data-place'] === 'tx-dallas'))).toContain('Paste a Google Maps link');
  });
  it('the answers are plain buttons with the chosen one pressed; Resume is the one accent on the screen', () => {
    const accent = (b: { props: Record<string, unknown> }) => /primary/.test(String(b.props.className ?? ''));
    const tree = panel({ rows: profilePlaces([...PLACES, said('tx-austin', 'yes', true)], [FOUND]) });
    const answers = walk(tree).filter(e => e.type === 'button');
    expect(answers).toHaveLength(5);
    expect(answers.filter(accent)).toEqual([]);
    const pressed = (id: string) => walk(walk(tree).find(e => e.props['data-place'] === id)!).filter(e => e.type === 'button' && e.props['aria-pressed'] === true).map(b => text(b));
    expect(pressed('tx-austin')).toEqual(['Yes']);
    expect(pressed('tx-dallas')).toEqual([]);
    const all = RunView({ data: { run, steps: [wait], docs: [FOUND], answers: [...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', true)] }, note: null, busy: false, onRun: noop, onResume: noop, onFile: noop });
    const everyButton = walk(all).filter(e => e.type === 'button' || e.type === 'button');
    const profile = walk(all).find(e => e.type === ProfileConfirm)!;
    const rows = (profile.props as { rows: Parameters<typeof profilePanel>[0]['rows'] }).rows;
    const inner = walk(profilePanel({ rows, links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop })).filter(e => e.type === 'button');
    expect(inner.filter(accent)).toEqual([]);
    const outside = everyButton.filter(accent).map(b => text(b));
    expect(outside).toContain('Resume');
    expect(outside.filter(x => x !== 'Resume' && x !== 'Run')).toEqual([]);
  });
  it('a busy panel disables every button', () => {
    expect(walk(panel({ busy: true })).filter(e => e.type === 'button').every(b => b.props.disabled === true)).toBe(true);
  });
});
