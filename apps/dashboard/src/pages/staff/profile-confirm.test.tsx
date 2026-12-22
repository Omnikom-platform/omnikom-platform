import order from 'virtual:run-order';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import { RunView } from './Run';
import { profilePanel, ProfileConfirm } from './ProfileConfirm';
import { PROFILE_DOC as PROFILE_DOC_NAME, LINK, ProfileProblem, profilePlaces, profileReady, saveProfileAnswer, type AnswerRow } from './profile-confirm';
import type { DocRow, RunRow, StepRow } from './run-view';
import { text, walk } from './tree.test.kit';
import { STAFF, STAFF_KEYS, staffWords } from './staff-words';
import { needOf } from './run-view';
import { readdirSync } from 'node:fs';

const REPO = resolve(import.meta.dirname, '../../../../..');
const SK = 'skills/programmatic-enterprise-web-performance/';
const WS = 'aaaaaaaa-0000-4000-8000-000000000001';
const place = (id: string, kind: 'branch' | 'served', city: string, state: string, address?: string): AnswerRow => ({ id: 'a-' + id, question: 'position.place', item: id, value: { kind, city, state, profile: 'unknown', ...(address ? { address } : {}) }, confirmed_at: null });
const said = (id: string, answer: string, confirmed: boolean, link?: string): AnswerRow => ({ id: 'c-' + id, question: 'confirm.profile', item: id, value: { answer, ...(link ? { link } : {}) }, confirmed_at: confirmed ? '2026-12-11T10:00:00Z' : null });
const PLACES = [place('tx-austin', 'branch', 'Austin', 'TX', '1 Main St'), place('tx-dallas', 'served', 'Dallas', 'TX')];
const PROFILE_DOC = (body: unknown): DocRow => ({ id: 'd1', kind: 'evidence', name: PROFILE_DOC_NAME, step: order.profileStep, body, storage_path: null, sha256: 'x' });
const FOUND = PROFILE_DOC({ state: 'read', name: 'Acme Doors', address: '1 Main St, Austin, TX', profileUrl: 'https://www.google.com/maps/place/acme' });
const send = (out: Record<string, unknown> | null = { id: 'ans1' }) => { const calls: [string, Record<string, unknown>][] = []; return { calls, send: async (a: string, args: Record<string, unknown>) => { calls.push([a, args]); return out; } }; };
const run: RunRow = { id: 'r1', state: 'waiting_person', waiting_for: null, error: null, created_at: '2026-12-11T10:00:00Z', started_at: null, finished_at: null };
const wait: StepRow = { step: 'confirm-profile', station: 'local', part: null, state: 'waiting_person', skip_reason: null, detail: 'NEEDS-INPUT confirm-profile: place tx-austin' };
const noop = () => {};
const rv = (answers: AnswerRow[], docs: DocRow[], o: { onProfile?: (p: string, a: string, l: string) => void; onResume?: () => void } = {}) =>
  RunView({ data: { run, steps: [wait], docs, answers }, note: null, busy: false, onRun: noop, onResume: o.onResume ?? noop, onFile: noop, onProfile: o.onProfile });
const panelOf = (rows: ReturnType<typeof profilePlaces>) => profilePanel({ rows, links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop });
const buttons = (t: ReturnType<typeof rv>) => walk(t).filter(e => e.type === 'button').map(b => text(b));

describe('the places and what was found', () => {
  it('a place with no city or no state never shows the word null in its label', () => {
    const rows = profilePlaces([{ id: 'a1', question: 'position.place', item: 'p1', value: { kind: 'served', state: 'TX' }, confirmed_at: null }, { id: 'a2', question: 'position.place', item: 'p2', value: { kind: 'served' }, confirmed_at: null }, { id: 'a3', question: 'position.place', item: 'p3', value: { kind: 'served', city: 'Dallas', address: '2 Elm St' }, confirmed_at: null }], []);
    expect(rows.map(r => r.label)).toEqual(['TX', 'p2', 'Dallas, 2 Elm St']);
  });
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
  const CONTRACT = readFileSync(resolve(REPO, SK + 'schemas/profile-inputs.json'), 'utf8');
  it('the question is the staff question of profile-inputs.json, and the contract holds all 7 keys', () => {
    expect(staffWords(JSON.parse(CONTRACT))).toEqual(STAFF);
    expect(Object.keys(STAFF).sort()).toEqual([...STAFF_KEYS].sort());
    expect(text(panelOf(profilePlaces(PLACES, [FOUND])))).toContain(STAFF.question);
  });
  it('seeded fault: a contract without the staff object, or without one key, or a waitingMany without {count}, fails with no fallback', () => {
    const row = (staff: Record<string, unknown>) => ({ rows: [{ id: 'position.place', question: { staff } }] });
    expect(() => staffWords({ rows: [{ id: 'position.place', question: {} }] })).toThrow(/no staff object/);
    expect(() => staffWords({})).toThrow(/no staff object/);
    const ok = { ...STAFF };
    expect(staffWords(row(ok))).toEqual(ok);
    for (const k of STAFF_KEYS) expect(() => staffWords(row({ ...ok, [k]: '' })), k).toThrow(k);
    expect(() => staffWords(row({ ...ok, waitingMany: 'Waiting on places' }))).toThrow(/count/);
  });
  it('the contract is read as JSON, not by its line layout: the same contract pretty-printed gives the same words', () => {
    expect(staffWords(JSON.parse(JSON.stringify(JSON.parse(CONTRACT), null, 2)))).toEqual(STAFF);
  });
  it('no own text: no staff key text is written in the dashboard source (only the contract holds it)', () => {
    const dir = resolve(import.meta.dirname, '..');
    const files = ['staff', '.'].flatMap(d => readdirSync(resolve(dir, d), { withFileTypes: true }).filter(e => e.isFile() && /\.tsx?$/.test(e.name) && !/\.test\.|\.kit\./.test(e.name)).map(e => resolve(dir, d, e.name)));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const k of STAFF_KEYS) for (const part of STAFF[k].split('{count}').map(x => x.trim()).filter(x => x.length >= 12)) expect(src.includes(part), k + ' copied in ' + f).toBe(false);
    }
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

describe('the database test sends what the screen sends (tenancy.test.sql T73)', () => {
  const sql = readFileSync(resolve(REPO, 'supabase/tests/tenancy.test.sql'), 'utf8');
  it.each([['tx-austin', 'yes', ''], ['fl-tampa', 'no', 'https://maps.app.goo.gl/abc']] as const)('the set_answer line of %s is built from saveProfileAnswer', async (place, answer, link) => {
    const s = send(); await saveProfileAnswer(s.send, WS, place, answer, link);
    const a = s.calls[0]![1];
    expect(sql).toContain(`service.set_answer(s, w, '${a.question}', '${a.item}', '${JSON.stringify(a.value)}'::jsonb, '${a.source}')`);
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
    expect(walk(dallas).filter(e => e.type === 'button').map(b => text(b))).toEqual([STAFF.noneFoundAnswer, 'Has none']);
  });
  it('none found: exactly two answers, noneFoundAnswer (saves "no" with the link) and Has none, no Yes', () => {
    const onSave = vi.fn();
    const tree = profilePanel({ rows: profilePlaces(PLACES, []), links: { 'tx-austin': 'https://maps.app.goo.gl/abc' }, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave });
    for (const id of ['tx-austin', 'tx-dallas']) {
      const bs = walk(walk(tree).find(e => e.props['data-place'] === id)!).filter(e => e.type === 'button');
      expect(bs.map(b => text(b))).toEqual([STAFF.noneFoundAnswer, 'Has none']);
    }
    (walk(walk(tree).find(e => e.props['data-place'] === 'tx-austin')!).find(e => e.type === 'button')!.props.onClick as () => void)();
    expect(onSave.mock.calls).toEqual([['tx-austin', 'no', 'https://maps.app.goo.gl/abc']]);
  });
  it('Found: has no trailing comma when a part is empty; the name is the link, the raw URL is never shown', () => {
    const t1 = text(panelOf(profilePlaces(PLACES, [PROFILE_DOC({ state: 'read', name: 'Acme Doors', profileUrl: 'https://www.google.com/maps/place/acme' })])));
    expect(t1).toContain('Found: Acme Doors'); expect(t1).not.toMatch(/Acme Doors,/); expect(t1).not.toContain('https://www.google.com/maps/place/acme');
    const tree = panelOf(profilePlaces(PLACES, [FOUND]));
    const a = walk(tree).find(e => e.type === 'a')!;
    expect(a.props.href).toBe('https://www.google.com/maps/place/acme'); expect(text(a)).toBe('Acme Doors');
    expect(text(tree)).not.toContain('https://www.google.com/maps/place/acme');
    expect(text(tree)).toContain('Acme Doors, 1 Main St, Austin, TX');
  });
  it('a found place with no link shows noLinkReason; one with a link does not; an unconfirmed answer shows notConfirmed, a confirmed one does not', () => {
    const noLink = PROFILE_DOC({ state: 'read', name: 'Acme Doors' });
    expect(text(panelOf(profilePlaces(PLACES, [noLink])))).toContain(STAFF.noLinkReason);
    expect(text(panelOf(profilePlaces(PLACES, [FOUND])))).not.toContain(STAFF.noLinkReason);
    expect(text(panelOf(profilePlaces([...PLACES, said('tx-austin', 'yes', false)], [FOUND])))).toContain(STAFF.notConfirmed);
    expect(text(panelOf(profilePlaces([...PLACES, said('tx-austin', 'yes', true)], [FOUND])))).not.toContain(STAFF.notConfirmed);
  });
  it('the waiting line is the staff words: one place, many (with the count), unreadable; the raw line never shows', () => {
    const line = (detail: string | null, open?: number) => needOf(run, [{ ...wait, detail }], open);
    expect(line('NEEDS-INPUT confirm-profile: place tx-austin (branch, Austin, TX)')).toBe(STAFF.waitingOne);
    expect(line('NEEDS-INPUT confirm-profile: place tx-austin (branch)', 2)).toBe(STAFF.waitingMany.replace('{count}', '2'));
    expect(line('NEEDS-INPUT confirm-profile: place tx-austin, place tx-dallas')).toBe(STAFF.waitingMany.replace('{count}', '2'));
    for (const bad of ['NEEDS-INPUT', 'NEEDS-INPUT ???', 'NEEDS-INPUT confirm-profile: nothing named', 'NEEDS-INPUT sign-by-rule: place x']) expect(line(bad), bad).toBe(STAFF.waitingGeneral);
    const shown = text(rv(PLACES, [FOUND]));
    expect(shown).not.toContain('NEEDS-INPUT'); expect(shown).not.toContain('tx-austin (');
    expect(shown).toContain(STAFF.waitingMany.replace('{count}', '2'));
  });
  it('a found profile with no link offers no Yes (confirm-profile.mjs refuses yes without a found link, so the run would end blocked)', () => {
    const noLink = PROFILE_DOC({ state: 'read', name: 'Acme Doors', address: '1 Main St, Austin, TX' });
    const tree = profilePanel({ rows: profilePlaces(PLACES, [noLink]), links: {}, problems: {}, busy: false, onLink: noop, onProblem: noop, onSave: noop });
    expect(text(tree)).toContain('Acme Doors');
    const austin = walk(tree).find(e => e.props['data-place'] === 'tx-austin')!;
    expect(walk(austin).filter(e => e.type === 'button').map(b => text(b))).toEqual(['No', 'Has none']);
    expect(text(tree)).toContain(STAFF.noLinkReason);
  });
  it('seeded fault: Resume on any one place is red: none, one of two, then both confirmed', () => {
    expect(buttons(rv(PLACES, [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true)], [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', false)], [FOUND]))).not.toContain('Resume');
    expect(buttons(rv([...PLACES, said('tx-austin', 'yes', true), said('tx-dallas', 'none', true)], [FOUND]))).toContain('Resume');
  });
  it('a wait with no place answers keeps the plain Resume', () => { expect(buttons(rv([], []))).toContain('Resume'); });
  it('a step other than confirm-profile shows no places', () => {
    const tree = RunView({ data: { run, steps: [{ ...wait, step: 'snapshot' }], docs: [FOUND], answers: PLACES }, note: null, busy: false, onRun: noop, onResume: noop, onFile: noop });
    expect(text(tree)).not.toContain(STAFF.question); expect(buttons(tree)).toContain('Resume');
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
    const onSave = vi.fn(); press(panel({ onSave, links: { 'tx-dallas': 'https://maps.app.goo.gl/abc' } }), 'tx-dallas', STAFF.noneFoundAnswer);
    expect(onSave.mock.calls).toEqual([['tx-dallas', 'no', 'https://maps.app.goo.gl/abc']]);
  });
  it('the link box is hidden until No (or the none-found button) is pressed; that first press opens it and saves nothing', () => {
    const box = (tree: ReturnType<typeof panel>, id: string) => walk(walk(tree).find(e => e.props['data-place'] === id)!).filter(e => e.type === 'input');
    expect(box(panel(), 'tx-dallas')).toHaveLength(0);
    expect(box(panel(), 'tx-austin')).toHaveLength(0);
    for (const [id, label] of [['tx-dallas', STAFF.noneFoundAnswer], ['tx-austin', 'No']] as const) {
      const onSave = vi.fn(), onOpen = vi.fn(); press(panel({ onSave, onOpen }), id, label);
      expect(onSave).not.toHaveBeenCalled(); expect(onOpen).toHaveBeenCalledWith(id);
      expect(box(panel({ open: { [id]: true } }), id)).toHaveLength(1);
    }
    const onSave = vi.fn(); press(panel({ onSave, open: { 'tx-dallas': true } }), 'tx-dallas', STAFF.noneFoundAnswer);
    expect(onSave.mock.calls).toEqual([['tx-dallas', 'no', '']]);
  });
  it('seeded fault: No with a non-Maps link shows the problem on the place and makes no save', () => {
    const onSave = vi.fn(), onProblem = vi.fn(); press(panel({ onSave, onProblem, links: { 'tx-dallas': 'https://example.com/x' } }), 'tx-dallas', STAFF.noneFoundAnswer);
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
