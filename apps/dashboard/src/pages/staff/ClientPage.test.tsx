import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { client } from './parts.test.kit';
import { text, walk } from './tree.test.kit';
import { HERO_WORDS, GATHER_ALL_LABEL } from './client-page-view';

// STAFF-SCREENS-BOARD-LAYOUT review 2: the client page as a screen. A loading or a failed read never shows the hero's "No score yet" or "No audit run yet" (they would be untrue);
// the one Gather button goes through pressGatherAll and sends queue_run kind 'missing' once. Invented sample, nothing is a real client.
const now = vi.hoisted(() => ({
  data: { data: undefined, isLoading: false, isError: false } as { data: unknown; isLoading: boolean; isError: boolean },
  run: { data: undefined, isLoading: false, isError: false } as { data: unknown; isLoading: boolean; isError: boolean },
  send: undefined as unknown,
  facts: { data: [], isLoading: false, isError: false } as { data: unknown; isLoading: boolean; isError: boolean },
  docs: { data: [], isLoading: false, isError: false } as { data: unknown; isLoading: boolean; isError: boolean },
}));
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: () => {}, useState: (i: unknown) => [i, () => {}], useRef: (i: unknown) => ({ current: i }) }));
vi.mock('../../supabase', () => ({ supabase: {} }));
vi.mock('../../api', () => ({ staffBeta: vi.fn(async () => null) }));
vi.mock('./client-page-view', async orig => { const real = await orig<typeof import('./client-page-view')>(); return { ...real, pressGatherAll: vi.fn(real.pressGatherAll) }; });
vi.mock('../../data', async orig => ({ ...(await orig<object>()), useClientBoard: () => ({ data: [board], isLoading: false, error: null }), useClientData: () => now.data }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children?: unknown }) => createElement('a', {}, children as never), useParams: () => ({ ws: 'ws-1' }), useNavigate: () => () => {} }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries() {} }), useQuery: (o: { queryKey: string[] }) => (o.queryKey[0] === 'client-signals' ? now.facts : o.queryKey[0] === 'client-signal-docs' ? now.docs : now.run) }));
import { ClientPage } from './ClientPage';
import { staffBeta } from '../../api';
import * as view from './client-page-view';
import { FAMILY_IDS } from './engine-names.test.kit';

const board = { ...client, name: 'TEST sample client', pct: 37, first_break: 'serp', last_run: null, parts: [{ part: 'speed', mode: 'on' as const, reason: null, held_by_manager: false, data: 'missing' as const }] };
const fam = (n: number) => ({ family: FAMILY_IDS[n - 1] ?? 'not-a-family-' + n, n, state: 'OK', have: n, of: 20, fixedBy: null, short: null, detail: null });
const rows14 = Array.from({ length: 14 }, (_, i) => fam(14 - i));
const HERO = 'aria-label="' + HERO_WORDS.score + '"';
const page = () => renderToStaticMarkup(createElement(ClientPage, {}));
const TILE_IDS = [...FAMILY_IDS, 'site', 'forums', 'town-facts'];
const reset = () => { now.docs = { data: [], isLoading: false, isError: false }; now.facts = { data: [], isLoading: false, isError: false }; now.data = { data: { client: { pct: 37, firstBreak: 'serp' }, rows: rows14, golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false }; now.run = { data: { run: { id: 'r1' }, steps: [{ state: 'done' }, { state: 'done' }, { state: 'pending' }] }, isLoading: false, isError: false }; };

describe('the hero of the client page tells the truth (DP-1.7-25)', () => {
  it('the rail names the clients with no score and no sentence: it holds no tile states of the others', () => {
    reset();
    const nav = /<nav[^>]*aria-label="Clients".*?<\/nav>/s.exec(page())![0];
    expect(nav).toContain('TEST sample client');
    expect(nav).not.toMatch(/%|First thing missing|No score yet|No break/);
  });
  it('a failed read of the tiles shows no score', () => {
    reset(); now.docs = { data: undefined, isLoading: false, isError: true };
    const html = page();
    expect(html).not.toContain(HERO);
    expect(html).toContain('The score could not be read.');
  });
  it('full: the score, the first break, the steps run, one gather button and the 14 tiles in n order', () => {
    reset();
    const html = page();
    expect(html).toContain(HERO);
    // the score and the sentence are read off the tiles (14 rows with something held; the three axes with no row say missing), never off the database's own score
    expect(html).toContain('82%');
    expect(html).toContain('of what we can read today');
    expect(html).not.toContain('37%');
    expect(html).toContain(HERO_WORDS.firstBreak + ': the pages of the site');
    expect(html).toContain('2 done, 0 skipped of 3');
    expect(html).not.toContain('Audit steps run');
    expect(html.split(GATHER_ALL_LABEL).length - 1).toBe(1);
    expect([...html.matchAll(/data-family="([^"]+)"/g)].map(m => m[1])).toEqual(TILE_IDS);
    expect(FAMILY_IDS).toHaveLength(14);
    expect(rows14.map(r => r.family).sort()).toEqual([...FAMILY_IDS].sort());
  });
  it('the page hands the editor the competitors the last run approved', () => {
    reset(); now.run = { data: { run: { id: 'r1' }, steps: [{ state: 'done' }], docs: [], held: [{ id: 'd1', kind: 'evidence', name: 'approve-competitors/approved/competitors.json', step: 'approve-competitors', body: { rows: [{ name: 'Quay Loaves', domain: 'quayloaves.example' }] }, storage_path: null, sha256: null }] }, isLoading: false, isError: false };
    const editor = walk(ClientPage()).find(e => typeof e.type === 'function' && (e.type as { name: string }).name === 'CompetitorsEditor')!;
    expect((editor.props as { approved: string[] }).approved).toEqual(['quayloaves.example']);
  });
  it('the competitors editor sits on the page, with its box (HEAD 05:46, F)', () => {
    reset();
    expect(page()).toContain('name="competitors"');
  });
  it('a skipped step is counted as skipped, not left out (HEAD 06:03, 4b-2)', () => {
    reset(); now.run = { data: { run: { id: 'r1' }, steps: [{ state: 'done' }, { state: 'skipped' }, { state: 'pending' }] }, isLoading: false, isError: false };
    expect(page()).toContain('1 done, 1 skipped of 3');
  });
  it('while the answers are read the competitors box is not drawn empty (a tick of None known then would overwrite the list)', () => {
    reset(); now.run = { data: undefined, isLoading: true, isError: false };
    expect(page()).not.toContain('name="competitors"');
  });
  it('while the client record is loading: no hero, so no "No score yet" and no "No audit run yet"', () => {
    reset(); now.data = { data: undefined, isLoading: true, isError: false };
    const html = page();
    expect(html).not.toContain(HERO);
    expect(html).not.toContain(HERO_WORDS.noRun);
    expect(html).toContain('Loading');
  });
  it('while the run is loading: no hero', () => {
    reset(); now.run = { data: undefined, isLoading: true, isError: false };
    const html = page();
    expect(html).not.toContain(HERO);
    expect(html).not.toContain(HERO_WORDS.noRun);
  });
  it('a failed client record read says the score could not be read, never "No score yet"', () => {
    reset(); now.data = { data: undefined, isLoading: false, isError: true };
    const html = page();
    expect(html).not.toContain(HERO);
    expect(html).not.toContain(HERO_WORDS.noRun);
    expect(html).toContain('The score could not be read.');
  });
  it('a failed run read says the score could not be read, never "No audit run yet"', () => {
    reset(); now.run = { data: undefined, isLoading: false, isError: true };
    const html = page();
    expect(html).not.toContain(HERO);
    expect(html).not.toContain(HERO_WORDS.noRun);
    expect(html).toContain('The score could not be read.');
  });
  it('a read that answered with no score shows "No score yet" in the hero', () => {
    reset(); now.data = { data: { client: null, rows: [], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false }; now.run = { data: { run: null, steps: [] }, isLoading: false, isError: false };
    const html = page();
    expect(html).toContain(HERO);
    expect(html.slice(html.indexOf(HERO))).toContain(HERO_WORDS.noScore);
    expect(html).toContain(HERO_WORDS.noRun);
  });
});

describe('the one gather button of the client page goes through pressGatherAll', () => {
  it('a press calls pressGatherAll once and sends queue_run with kind missing once, a second press while it flies sends nothing', async () => {
    reset();
    const tree = ClientPage();
    const btn = walk(tree).find(e => e.type === 'button' && text(e) === GATHER_ALL_LABEL);
    expect(btn).toBeDefined();
    const onClick = (btn!.props as { onClick: () => void }).onClick;
    onClick(); onClick();
    await new Promise(r => setTimeout(r, 0));
    expect(view.pressGatherAll).toHaveBeenCalled();
    const calls = (staffBeta as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(c => c[0] === 'queue_run');
    expect(calls).toEqual([['queue_run', { workspace: 'ws-1', kind: 'missing' }]]);
  });
});

describe('the gather button is off while the score loads or fails (SSBL gather fix)', () => {
  const find = () => walk(ClientPage()).find(e => e.type === 'button' && text(e) === GATHER_ALL_LABEL);
  const sent = () => (staffBeta as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(c => c[0] === 'queue_run').length;
  const cases: [string, () => void, string][] = [
    ['the client record is loading', () => { now.data = { data: undefined, isLoading: true, isError: false }; }, view.GATHER_WORDS.loading],
    ['the run is loading', () => { now.run = { data: undefined, isLoading: true, isError: false }; }, view.GATHER_WORDS.loading],
    ['the client record failed', () => { now.data = { data: undefined, isLoading: false, isError: true }; }, view.GATHER_WORDS.failed],
    ['the run failed', () => { now.run = { data: undefined, isLoading: false, isError: true }; }, view.GATHER_WORDS.failed],
  ];
  for (const [name, set, reason] of cases) {
    it('while ' + name + ': the button is disabled, a reason is beside it and a press sends nothing', async () => {
      reset(); set(); vi.mocked(staffBeta).mockClear();
      const btn = find();
      expect(btn).toBeDefined();
      expect((btn!.props as { disabled: boolean }).disabled).toBe(true);
      expect(page()).toContain(reason);
      (btn!.props as { onClick: () => void }).onClick();
      await new Promise(r => setTimeout(r, 0));
      expect(sent()).toBe(0);
    });
  }
  it('once both reads answered the button is on again with no reason', () => {
    reset();
    expect((find()!.props as { disabled: boolean }).disabled).toBe(false);
    expect(page()).not.toContain(view.GATHER_WORDS.loading);
    expect(page()).not.toContain(view.GATHER_WORDS.failed);
  });
});

describe('the Gather button of a short tile goes through pressGatherTile (GATHER-PER-FAMILY)', () => {
  it('a press sends queue_run with kind missing and the family of that tile once, a second press while it flies sends nothing', async () => {
    reset();
    const short = { ...fam(4), state: 'GAP', short: 'Short of 7 seeds' };   // no rule knows these words, so the general line stands
    now.data = { data: { client: { pct: 37, firstBreak: 'serp' }, rows: [...rows14.filter(r => r.n !== 4), short], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false };
    (staffBeta as unknown as { mockClear: () => void }).mockClear();
    const tree = ClientPage();
    const btns = walk(tree).filter(e => e.type === 'button' && text(e) === 'Gather');
    expect(btns).toHaveLength(1);
    const onClick = (btns[0]!.props as { onClick: () => void }).onClick;
    onClick(); onClick();
    await new Promise(r => setTimeout(r, 0));
    const calls = (staffBeta as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter(c => c[0] === 'queue_run');
    expect(calls).toEqual([['queue_run', { workspace: 'ws-1', kind: 'missing', family: FAMILY_IDS[3] }]]);
  });
});
describe('the signals on the client page (AUDIT-7AM)', () => {
  const gathers = () => walk(ClientPage()).filter(e => e.type === 'button' && text(e) === 'Gather');
  it('the database\'s own line about what is short is never shown on a closed tile', () => {
    reset();
    const raw = 'no phrase file holds a phrase; research/serp.json: the main session captures it';
    now.data = { data: { client: { pct: 37, firstBreak: 'serp' }, rows: [{ ...fam(4), state: 'GAP', short: raw }], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false };
    const html = page();
    expect(html).not.toContain('serp.json');
    expect(html).toContain('Part of this is still missing');
  });
  it('a new client with nothing still shows every axis, each with its words and why it is missing', () => {
    reset(); now.data = { data: { client: null, rows: [], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false };
    const html = page();
    expect([...html.matchAll(/data-family="([^"]+)"/g)].map(m => m[1])).toEqual(TILE_IDS);
    for (const a of view.AXES) expect(html).toContain(a.words.replace(/'/g, '&#x27;'));
    expect(html).toContain('No run has looked for it yet.');
    expect(gathers()).toHaveLength(5);
  });
  it("the run's signals document fills the tiles, and a failed read of it says so", () => {
    reset(); now.docs = { data: [{ at: '2026-12-22T00:00:00Z', axes: [{ axis: 'town facts', state: 'gathered', count: 3, date: '2026-12-22', reason: null }] }], isLoading: false, isError: false };
    expect(page()).toContain('3 found, Dec 22, 2026');
    now.docs = { data: undefined, isLoading: false, isError: true };
    expect(page()).toContain('The data families could not be read.');
  });
  it('a walled axis says by whom', () => {
    reset(); now.data = { data: { client: null, rows: [], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false };
    now.facts = { data: [{ step: 'capture-maps', state: 'blocked', skip_reason: null, detail: 'BLOCKED: a captcha stopped the read' }], isLoading: false, isError: false };
    expect(page()).toContain('Walled by Google Maps');
  });
  it('while a run goes every Gather is off and the section says why', () => {
    reset(); board.last_run = { id: 'r9', state: 'running', created_at: '' } as never;
    now.data = { data: { client: null, rows: [], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] }, isLoading: false, isError: false };
    const html = page();
    expect(gathers().every(b => (b.props as { disabled: boolean }).disabled)).toBe(true);
    expect(html).toContain('A run is active, so the Gather buttons are off.');
    board.last_run = null;
  });
  it('a failed read of the run history is said, not shown as missing', () => {
    reset(); now.facts = { data: undefined, isLoading: false, isError: true };
    const html = page();
    expect(html).toContain('The data families could not be read.');
    expect(html).not.toContain('data-family=');
  });
});

describe('the town facts tile reads the places the business named (AUDIT-7AM look 5)', () => {
  const none = 'No town is named for this business, so there are no town facts to read.';
  const at = (answers: unknown[]) => { reset(); now.run = { data: { run: { id: 'r1' }, steps: [], docs: [], answers }, isLoading: false, isError: false } as never; return page(); };
  it('no place answer: the tile says the business names no town', () => { expect(at([])).toContain(none); });
  it('a place answer: it does not', () => { expect(at([{ id: 'a', question: 'position.place', item: 'tn-chattanooga', value: { kind: 'served', city: 'Chattanooga', state: 'TN' }, confirmed_at: null }])).not.toContain(none); });
});
describe('the PDF and the site stand on the client page itself (AUDIT-7AM look 4)', () => {
  const file = (id: string, name: string, kind: string, body: unknown = null, storage_path: string | null = 'ws/' + id) => ({ id, kind, name, step: null, body, storage_path, sha256: null, created_at: '2026-12-23T03:00:00Z' });
  const held = [
    file('b', 'classify/business.json', 'evidence', { kind: 'chimney service', locations: [{ name: 'Chattanooga, TN' }], offer: 'chimney cleaning' }, null),
    file('p', 'client-copy-pdf/audit.pdf', 'client-copy-pdf'),
    file('h', '/', 'site-picture'), file('z', 'site.zip', 'site-zip'),
    file('s', 'site-preview', 'site-preview', { url: null, pages: 9, note: 'no logo: plan/site.json names no file that is there' }, null),
  ];
  const run = (state: string, id = 'r1') => ({ id, state, waiting_for: null, error: null, created_at: '2026-12-23T02:00:00Z', started_at: null, finished_at: '2026-12-23T03:00:00Z' });
  const set = (extra: object) => { reset(); now.run = { data: { run: run('done'), steps: [{ state: 'done' }], docs: held, held, ...extra }, isLoading: false, isError: false }; };
  const top = () => { const h = page(); return h.slice(h.indexOf('data-results'), h.indexOf('Data families')); };

  it('under the score and before the tiles: the PDF, the site, who the business is and the link to the whole run', () => {
    set({});
    const h = page(), t = top();
    expect(h.indexOf(HERO)).toBeLessThan(h.indexOf('data-results'));
    expect(h.indexOf('data-results')).toBeLessThan(h.indexOf('Data families'));
    for (const want of ['The PDF', 'Get the file', 'The site', '9 pages', 'Get the site files', 'Who this business is', 'Chimney service. Chattanooga, TN. Chimney cleaning', 'Open the whole run']) expect(t).toContain(want);
    expect(t).not.toContain('Open the site');
    expect(t).not.toContain('plan/site.json');
    expect(t).not.toContain('did not finish');
  });
  it('a later run that failed is said in one line and hides nothing', () => {
    set({ run: run('failed', 'r2'), steps: [{ step: 'client-copy-pdf', state: 'failed' }], results: { run: run('done'), steps: [] } });
    const t = top();
    expect(t).toContain('A newer run did not finish. These are the results of Dec 2');
    expect(t).toContain('Get the file');
  });
  it('a client with no run draws no results', () => {
    reset(); now.run = { data: { run: null, steps: [], docs: [] }, isLoading: false, isError: false };
    expect(page()).not.toContain('data-results');
  });
});
