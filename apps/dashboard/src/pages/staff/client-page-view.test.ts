import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as real from './client-page-view';
import { FAMILY_IDS, STEP_IDS } from './engine-names.test.kit';

// STAFF-SCREENS-BOARD-LAYOUT, hand-over A: the client page (hero and the 14 tiles). Invented sample, nothing is a real client.
// The contract for the code (hand-over B): client-page-view.ts exports
//   heroView(tiles, steps | null)         tiles = signalsView's tiles ({ signal, words }), steps = { done, skipped, of } | null
//                                          -> { pct: string | null, bar: number | null, firstBreak: string | null, steps: string }
//   tilesView(rows, open = [])             rows = service.client_data 'rows'; -> tiles in n order
//                                          tile = { family, n, state, barLabel, bar: { have, of, pct }, fixedBy: { text, wrap: 2 }, short: null | { text, href }, open, spanRow }
//   toggleTile(open, family)               a new array with the family added or taken out
//   GATHER_ALL_LABEL, GATHER_ALL_ID        the page's one button: its words and the id a short tile links to
//   gatherAllView(parts, activeRun)        { id, label, disabled, reason } from canGather of parts-view.ts
//   pressGatherAll(queueRun, parts, activeRun)  one press: queue_run with kind 'missing' through makeGatherer
// GATHER-PER-FAMILY, hand-over A: a short tile carries its own Gather (hand-over B writes it):
//   tile.gather                            null when the tile has no short; else { family, label } with label 'Gather <the family's words>' (a hyphen is a space)
//   pressGatherTile(queueRun, family, parts, activeRun, flight?)  one press: queueRun('missing', family) once, through makeGatherer(queueRun, flight, family)
//   the page button keeps queueRun('missing') with NO second argument
type Fam = { family: string; n: number; state: string; have: number | null; of: number | null; fixedBy: string[] | null; short: string | null; detail: string | null };
const fam = (n: number, family: string, state: string, have: number | null, of: number | null, fixedBy: string[] | null, short: string | null = null): Fam =>
  ({ family, n, state, have, of, fixedBy, short, detail: null });

const rows: Fam[] = [
  fam(3, 'serp', 'GAP', 0, 15, ['capture-collect']),
  fam(1, 'demand', 'OK', 73, 150, ['autocomplete-import', 'demand-bing', 'search-console', 'capture-collect', 'index-import', 'trends-import', 'local-grid-plan'], 'Short of 77 seeds'),
  fam(2, 'trends', 'NOT COLLECTED', 1, 6, ['trends-import']),
  fam(4, 'bing', 'NOT BUILT', null, null, null),
  fam(5, 'maps', 'CANNOT CHECK', 0, 0, ['local-grid-plan', 'collect-maps']),
  fam(6, 'competitors', 'NOT APPLICABLE', null, null, ['competitors']),
  fam(7, 'reviews', 'UNKNOWN', 2, 5, ['collect-reviews']),
];

describe('the sample rows use names the engine and the database have', () => {
  it('every family is one of the 14 of migration 60, every fixedBy step is a step of pipeline.json', () => {
    for (const r of rows) {
      expect(FAMILY_IDS, r.family).toContain(r.family);
      for (const s of r.fixedBy ?? []) expect(STEP_IDS, r.family + ' ' + s).toContain(s);
    }
  });
});

describe('heroView', () => {
  const tile = (signal: real.Signal, words: string) => ({ signal, words });
  const tiles = [tile('gathered', 'What people search'), tile('left-out', 'How searches change over the year'), tile('missing', 'Competitors'), tile('walled', 'Reviews'), tile('not-needed', 'Places on the map'), tile('gathered', 'Site speed')];
  it('the score and the first thing missing come from the tiles, so the two agree with them', () => {
    const h = real.heroView(tiles, { done: 27, skipped: 3, of: 47 });
    expect(h.pct).toBe('50%');
    expect(h.bar).toBe(50);
    expect(h.firstBreak).toBe('First thing missing: competitors');
    expect(h.steps).toBe('Steps of the last run: 27 done, 3 skipped of 47');
  });
  it('counts done and skipped apart, of every step of the run (HEAD 06:03, 4b-2)', () => {
    expect(real.stepCounts([{ state: 'done' }, { state: 'skipped' }, { state: 'skipped' }, { state: 'failed' }, { state: 'pending' }])).toEqual({ done: 1, skipped: 2, of: 5 });
    expect(real.stepCounts([])).toBeNull();
  });
  it('nothing gathered and no run is no score, never 0%', () => {
    const h = real.heroView([tile('missing', 'Competitors')], null);
    expect(h.pct).toBeNull();
    expect(h.bar).toBeNull();
    expect(h.firstBreak).toBeNull();
    expect(JSON.stringify(h)).not.toMatch(/0%/);
  });
  it('after a run that gathered nothing it is 0% and names the first tile that says missing', () => {
    const h = real.heroView([tile('left-out', 'Reviews'), tile('missing', 'Competitors')], { done: 2, skipped: 0, of: 3 });
    expect(h.pct).toBe('0%');
    expect(h.firstBreak).toBe('First thing missing: competitors');
  });
  it('with every counted tile gathered there is no break, and no run says so', () => {
    const h = real.heroView([tile('gathered', 'Site speed'), tile('left-out', 'Reviews')], null);
    expect(h.pct).toBe('100%');
    expect(h.firstBreak).toBe('Nothing is missing from what we can read today.');
    expect(h.steps).toBe('No audit run yet');
  });
});

describe('the score says what it counts: what is held, what is left out and why (AUDIT-7AM look 5)', () => {
  const t = (signal: 'gathered' | 'left-out' | 'not-needed', extra: { word?: string; lacks?: string | null } = {}) => ({ signal, words: 'Site speed', ...extra });
  const many = <T,>(n: number, x: T): T[] => Array.from({ length: n }, () => x);
  const omnikom = [...many(6, t('gathered')), ...many(2, t('gathered', { word: 'Gathered in part' })), ...many(8, t('left-out')), t('not-needed')];
  it('100% is of what can be read today, with the kinds not read counted from the tiles, and never "No break"', () => {
    const h = real.heroView(omnikom, null);
    expect([h.pct, h.of, h.notRead, h.why, h.held, h.firstBreak]).toEqual(['100%', 'of what we can read today', '8 kinds are not read yet', 'Each tile below says why', '8 kinds are held, 2 of them in part', 'Nothing is missing from what we can read today.']);
    expect(JSON.stringify(h)).not.toContain('No break');
  });
  it('one is one, and with nothing left out there is no line about it', () => {
    expect(real.heroView([t('gathered'), t('left-out')], null)).toMatchObject({ notRead: '1 kind is not read yet', held: '1 kind is held' });
    expect(real.heroView([t('gathered'), t('not-needed')], null)).toMatchObject({ notRead: null, why: null });
  });
  it('a tile that says a part is short is never covered by "nothing is missing"', () => {
    expect(real.heroView([t('gathered', { lacks: 'Some services have too few search phrases' })], null).firstBreak).toBe('No whole kind is missing from what we can read today. 1 has a gap, named on its tile.');
    expect(real.heroView([t('gathered', { lacks: 'x' }), t('gathered', { lacks: 'y' })], null).firstBreak).toBe('No whole kind is missing from what we can read today. 2 have a gap, named on their tiles.');
  });
  it('with no score it claims nothing', () => {
    expect(real.heroView([t('left-out')], null)).toMatchObject({ pct: null, of: null, held: null, notRead: null, why: null });
  });
});

describe('tilesView', () => {
  it('the 14 tiles come in n order, whatever order the rows arrive in', () => {
    expect(real.tilesView(rows).map(t => t.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(real.tilesView(rows).map(t => t.family)).toEqual(['demand', 'trends', 'serp', 'bing', 'maps', 'competitors', 'reviews']);
  });
  it('does not change the rows it is given', () => {
    const copy = JSON.stringify(rows);
    real.tilesView(rows);
    expect(JSON.stringify(rows)).toBe(copy);
  });
  it('the state is sentence case, never capitals', () => {
    expect(real.tilesView(rows).map(t => t.state)).toEqual(['Ok', 'Not collected', 'Gap', 'Not built', 'Cannot check', 'Not applicable', 'Unknown']);
  });
  it('the bar is have against "of": the label says it and the fill is the share', () => {
    const t = real.tilesView(rows);
    expect(t[0]!.barLabel).toBe('73 of 150');
    expect(t[0]!.bar).toEqual({ have: 73, of: 150, pct: 49 });
    expect(t[1]!.bar).toEqual({ have: 1, of: 6, pct: 17 });
    expect(t[2]!.bar.pct).toBe(0);
  });
  it('a family with nothing to count has an empty bar and plain words, never a divide by zero', () => {
    const t = real.tilesView(rows);
    expect(t[3]!.bar.pct).toBe(0);
    expect(t[3]!.barLabel).toBe('No count');
    expect(t[4]!.bar.pct).toBe(0);
    expect(t[4]!.barLabel).toBe('No count');
  });
  it('Fixed by keeps every name and wraps at 2 lines by a class, it is not cut', () => {
    const f = real.tilesView(rows)[0]!.fixedBy;
    expect(f.text).toBe('Fixed by: autocomplete-import, demand-bing, search-console, capture-collect, index-import, trends-import, local-grid-plan');
    expect(f.text).not.toMatch(/[.…]{1,3}$/);
    expect(f.wrap).toBe(2);
  });
  it('a family with no fixer says none', () => { expect(real.tilesView(rows)[3]!.fixedBy.text).toBe('Fixed by: none'); });
  it('a short tile says it is short and links to the page button, a tile that is not short has no link', () => {
    const t = real.tilesView(rows);
    expect(t[0]!.short).toEqual({ text: 'Short of 77 seeds', href: '#' + real.GATHER_ALL_ID });
    expect(t[1]!.short).toBeNull();
  });
  it('a tile opens in place: the open tile spans the row, the others do not', () => {
    const t = real.tilesView(rows, ['trends']);
    expect(t.map(x => x.open)).toEqual([false, true, false, false, false, false, false]);
    expect(t.map(x => x.spanRow)).toEqual([false, true, false, false, false, false, false]);
    expect(real.tilesView(rows).every(x => !x.open && !x.spanRow)).toBe(true);
  });
  it('toggleTile adds a family and takes it out again, without changing its input', () => {
    const a: string[] = [];
    const b = real.toggleTile(a, 'serp');
    expect(b).toEqual(['serp']);
    expect(a).toEqual([]);
    expect(real.toggleTile(b, 'maps')).toEqual(['serp', 'maps']);
    expect(real.toggleTile(['serp', 'maps'], 'serp')).toEqual(['maps']);
  });
});

describe('review 2: the 14 tiles and the press that is already in flight', () => {
  it('14 rows arriving in reverse order come out as n 1 to 14', () => {
    const many = Array.from({ length: 14 }, (_, i) => fam(14 - i, FAMILY_IDS[13 - i]!, 'OK', 1, 2, null));
    const out = real.tilesView(many);
    expect(out).toHaveLength(14);
    expect(out.map(x => x.n)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });
  it('pressGatherAll passes the in-flight flag on: a press while one flies sends nothing', async () => {
    const queueRun = vi.fn(async () => null);
    const parts = [{ part: 'speed', mode: 'on' as const, reason: null, held_by_manager: false, data: 'missing' as const }];
    const r = await real.pressGatherAll(queueRun, parts, null, { current: true });
    expect(queueRun).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
  });
});

describe('the one Gather button of the page', () => {
  const on = (data: 'held' | 'missing' | 'too_old' | null) => [{ part: 'maps', mode: 'on' as const, reason: null, held_by_manager: false, data }];
  it('its words are "Gather all missing data" and the id is the one a short tile links to', () => {
    expect(real.GATHER_ALL_LABEL).toBe('Gather all missing data');
    const v = real.gatherAllView(on('missing'), null);
    expect(v.label).toBe('Gather all missing data');
    expect(v.id).toBe(real.GATHER_ALL_ID);
    expect(v.disabled).toBe(false);
  });
  it('it is disabled, with the reason, when nothing is missing or a run is active', () => {
    const none = real.gatherAllView(on('held'), null);
    expect(none.disabled).toBe(true);
    expect(none.reason).toBeTruthy();
    const busy = real.gatherAllView(on('missing'), { state: 'running' });
    expect(busy.disabled).toBe(true);
    expect(busy.reason).toBeTruthy();
  });
  it('only a short tile carries a Gather of its own: it names the family, no handler or button key', () => {
    for (const t of real.tilesView(rows)) {
      expect(Object.keys(t)).not.toContain('onGather');
      expect(Object.keys(t)).not.toContain('button');
      if (t.short === null) { expect(t.gather).toBeNull(); continue; }
      expect(t.gather).toEqual({ family: t.family, label: 'Gather ' + t.family });
    }
  });
  it('a tile Gather label never equals the page button words, and a hyphen in a family id is a space', () => {
    const all = [...rows, fam(14, 'site-phrases', 'GAP', 1, 4, null, 'Short of 3 phrases'), fam(8, 'speed', 'GAP', 0, 1, null, 'Not measured')];
    const gathers = real.tilesView(all).map(x => x.gather).filter(g => g !== null);
    expect(gathers.length).toBeGreaterThan(1);
    for (const g of gathers) {
      expect(g!.label).not.toBe(real.GATHER_ALL_LABEL);
      expect(g!.label).not.toBe('Gather all missing data');
      expect(g!.label.startsWith('Gather ')).toBe(true);
    }
    expect(gathers.find(g => g!.family === 'site-phrases')!.label).toBe('Gather site phrases');
  });
  it('a short tile press calls queueRun(missing, its family) once, also on a double press', async () => {
    let release = () => {};
    const queueRun = vi.fn((_k: 'missing', _f?: string) => new Promise<void>(r => { release = r; }));
    const flight = { current: false };
    const a = real.pressGatherTile(queueRun, 'speed', on('missing'), null, flight);
    const b = real.pressGatherTile(queueRun, 'speed', on('missing'), null, flight);
    release();
    await Promise.all([a, b]);
    expect(queueRun).toHaveBeenCalledTimes(1);
    expect(queueRun).toHaveBeenCalledWith('missing', 'speed');
  });
  it('the page button calls queueRun(missing) with no family at all', async () => {
    const queueRun = vi.fn(async (..._a: unknown[]) => ({}));
    await real.pressGatherAll(queueRun as never, on('missing'), null);
    expect(queueRun.mock.calls[0]).toEqual(['missing']);
    expect(queueRun.mock.calls[0]!.length).toBe(1);
  });
  it('a tile press sends nothing while a run is active; the parts board saying nothing is missing does not stop it (the tile itself says what is missing)', async () => {
    const queueRun = vi.fn(async (..._a: unknown[]) => ({}));
    expect((await real.pressGatherTile(queueRun as never, 'speed', on('missing'), { state: 'queued' })).ok).toBe(false);
    expect(queueRun).not.toHaveBeenCalled();
    expect((await real.pressGatherTile(queueRun as never, 'speed', on('held'), null)).ok).toBe(true);
    expect((await real.pressGatherTile(queueRun as never, 'speed', [], null)).ok).toBe(true);
  });
  it('one press asks queue_run for kind missing, once', async () => {
    const queueRun = vi.fn(async (_k: 'missing') => ({}));
    const r = await real.pressGatherAll(queueRun, on('missing'), null);
    expect(r.ok).toBe(true);
    expect(queueRun).toHaveBeenCalledTimes(1);
    expect(queueRun).toHaveBeenCalledWith('missing');
  });
  it('a press while the button is disabled sends nothing', async () => {
    const queueRun = vi.fn(async (_k: 'missing') => ({}));
    const r = await real.pressGatherAll(queueRun, on('held'), null);
    expect(r.ok).toBe(false);
    expect(queueRun).not.toHaveBeenCalled();
  });
});

// AUDIT-7AM, the signals (owner 2026-12-23 1:35 AM): every axis is gathered (count, date), walled (by whom), missing (why) or left out, from the newest fact of every run; Gather beside a missing one that can be gathered alone.
type Fact = { step: string; state: string; skip_reason: string | null; detail: string | null };
const fact = (step: string, state: string, detail: string | null = null, skip_reason: string | null = null): Fact => ({ step, state, skip_reason, detail });
const counted = (family: string, extra: object = {}) => ({ ...fam(1, family, 'GAP', 12, 40, null), n: FAMILY_IDS.indexOf(family) + 1, read_on: '2026-12-20', ...extra });
const one = (family: string, r: object[] = [], facts: Fact[] = []) => real.signalsView(r as never, facts).find(x => x.family === family)!;

describe('the one table of the axes matches the engine contract', () => {
  it('the 14 families in order, with the steps and the live switch of client-board-contract.json', () => {
    const contract = JSON.parse(readFileSync(new URL('../../../../../skills/programmatic-enterprise-web-performance/scripts/client-board-contract.json', import.meta.url), 'utf8')) as { rows: { id: string; fixedBy: string[]; gather?: { live?: boolean } }[] };
    const families = real.AXES.filter(a => FAMILY_IDS.includes(a.family));
    expect(families.map(a => a.family)).toEqual(FAMILY_IDS);
    expect(families.map(a => [a.family, a.steps, a.alone])).toEqual(contract.rows.map(r => [r.id, r.fixedBy, r.gather?.live === true]));
  });
  it('every axis has words a stranger reads, never the family id or a step id', () => {
    for (const a of real.AXES) { expect(a.words, a.family).toMatch(/^[A-Z]/); expect(a.words).not.toMatch(/-[a-z]+$|serp|demand/); }
  });
});

describe('signalsView', () => {
  it('a new client with nothing: 17 tiles, all missing and saying why; Gather only where one axis can be gathered alone', () => {
    const out = real.signalsView([], []);
    expect(out.map(x => x.family)).toEqual([...FAMILY_IDS, 'site', 'forums', 'town-facts']);
    expect(new Set(out.map(x => x.signal))).toEqual(new Set(['missing']));
    expect(out.every(x => x.line === 'No run has looked for it yet.')).toBe(true);
    expect(out.filter(x => x.button).map(x => x.family)).toEqual(['bing', 'maps', 'reviews', 'ai', 'speed']);
    expect(out.filter(x => !x.button).every(x => x.noButton === 'It cannot be gathered on its own yet.')).toBe(true);
    expect(one('maps').button).toEqual({ family: 'maps', label: 'Gather', name: 'Gather: ' + one('maps').words });
  });
  it('gathered shows the count and the date, and no Gather unless it is short', () => {
    const x = one('maps', [counted('maps')]);
    expect([x.signal, x.word, x.line, x.button]).toEqual(['gathered', 'Gathered', '12 of 40, Dec 20, 2026', null]);
    const s = one('speed', [counted('speed', { short: 'Short of 28 places' })]);
    expect(s.short?.text).toBe('Short of 28 places');
    expect(s.button?.family).toBe('speed');
  });
  it('a later run that was walled or empty never hides the earlier count', () => {
    const x = one('maps', [counted('maps')], [fact('capture-maps', 'blocked', 'BLOCKED: Google showed a robot check')]);
    expect(x.signal).toBe('gathered');
    expect(x.line).toBe('12 of 40, Dec 20, 2026');
    expect(x.more).toBe('The last try was walled by Google.');
  });
  it('walled says by whom, from the name in the reason or the place the axis is read at, and has no Gather', () => {
    const x = one('maps', [], [fact('capture-maps', 'blocked', 'BLOCKED: a captcha stopped the read')]);
    expect([x.signal, x.word, x.line, x.button]).toEqual(['walled', 'Walled', 'Walled by Google Maps', null]);
    expect(x.raw).toBe('a captcha stopped the read');
    expect(one('reviews', [], [fact('capture-directories', 'skipped', 'Yelp refused us (403)', 'script')]).line).toBe('Walled by Yelp');
  });
  it('a barred reader is left out, not missing, and has no Gather', () => {
    const x = one('maps', [], [fact('collect-maps', 'skipped', null, 'x'), fact('capture-maps', 'skipped', 'left out: this reader is not allowed', 'script')]);
    expect([x.signal, x.word, x.line, x.button, x.noButton]).toEqual(['left-out', 'Left out', 'Left out by our own rule.', null, null]);
  });
  it('missing says why from the newest fact of a step; an older run never outranks it and a kept (held) step hides nothing', () => {
    const facts = [fact('psi', 'skipped', 'evidence is current', 'held'), fact('psi', 'blocked', 'BLOCKED: no address to measure'), fact('psi', 'blocked', 'BLOCKED: an older reason')];
    expect(one('speed', [], facts).signal).toBe('gathered');
    expect([one('speed', [], facts.slice(1)).signal, one('speed', [], facts.slice(1)).line, one('speed', [], facts.slice(1)).raw]).toEqual(['missing', 'This part did not finish.', 'no address to measure']);
    expect(one('speed', [], [fact('psi', 'done')]).line).toBe('Read');
  });
  it('a family the business does not need says so, with no Gather', () => {
    const x = one('maps', [{ ...counted('maps'), state: 'NOT APPLICABLE', have: null, of: null }]);
    expect([x.signal, x.word, x.button]).toEqual(['not-needed', 'Not needed', null]);
  });
});

// AUDIT-7AM: the runner's signals.json reaches the page as one document of kind "signals" per run (lib-run-writer.mjs); 17 axes, each on one tile.
const SIGNAL_AXES = ['site', 'speed', 'search console', 'demand', 'suggestions', 'trends', 'results', 'map results', 'reviews and listing', 'directories', 'links', 'ai answers', 'forums', 'social', 'ads', 'town facts', "competitors' pages"];
const ax = (axis: string, state: 'gathered' | 'walled' | 'missing', count: number, date: string | null = null, reason: string | null = null) => ({ axis, state, count, date, reason });
const doc = (at: string, ...axes: ReturnType<typeof ax>[]) => ({ at, axes });
const sig = (family: string, docs: ReturnType<typeof doc>[], r: object[] = [], facts: Fact[] = []) => real.signalsView(r as never, facts, [], docs).find(x => x.family === family)!;

describe("signalsView with the runner's signals documents", () => {
  it('the one table holds the 17 axes of the file, each once; the three axes with no family have a tile of their own', () => {
    expect(real.AXES.flatMap(a => a.signals).sort()).toEqual(SIGNAL_AXES.map(n => n.toLowerCase().replace(/[^a-z]+/g, '-')).sort());
    expect(real.AXES.filter(a => !FAMILY_IDS.includes(a.family)).map(a => [a.family, a.signals, a.alone])).toEqual([['site', ['site'], false], ['forums', ['forums'], false], ['town-facts', ['town-facts'], false]]);
  });
  it('a tile reads the file\'s own names, spaces and marks included', () => {
    const docs = [doc('2026-12-22T00:00:00Z', ax("competitors' pages", 'gathered', 2), ax('map results', 'gathered', 3), ax('town facts', 'gathered', 4))];
    expect(['competitors', 'maps', 'town-facts'].map(f => sig(f, docs).line)).toEqual(['2 found', '3 found', '4 found']);
  });
  it("gathered: the count and date of the tile's first axis that holds one (unlike things are never added), a part that was walled said under it", () => {
    const t = sig('demand', [doc('2026-12-23T02:00:00Z', ax('demand', 'gathered', 10, '2026-12-20T01:00:00Z'), ax('suggestions', 'gathered', 5, '2026-12-22', 'partly walled by google: consent wall (1 not read)'), ax('search console', 'missing', 0, null, 'not run'))]);
    expect([t.signal, t.line, t.more]).toEqual(['gathered', '10 found, Dec 20, 2026', 'The last try was walled by Google.']);
  });
  it('a count is never overwritten by a later empty document, whatever order they come in; the later wall is said under it', () => {
    const old = doc('2026-12-01T00:00:00Z', ax('reviews and listing', 'gathered', 4, '2026-12-01'));
    const late = doc('2026-12-22T00:00:00Z', ax('reviews and listing', 'walled', 0, null, 'walled by Yelp: robot check'));
    for (const docs of [[old, late], [late, old]]) {
      const t = sig('reviews', docs);
      expect([t.signal, t.line, t.more, t.button]).toEqual(['gathered', '4 found, Dec 1, 2026', 'The last try was walled by Yelp.', null]);
    }
  });
  it('walled, missing and left out take the reason of the newest document; only a missing axis that goes alone has Gather', () => {
    const docs = [doc('2026-12-01T00:00:00Z', ax('forums', 'missing', 0, null, 'not run')), doc('2026-12-22T00:00:00Z',
      ax('social', 'walled', 0, null, 'walled by instagram: login wall'), ax('forums', 'missing', 0, null, 'ran and holds nothing'),
      ax('ads', 'missing', 0, null, 'SKIPPED (collect-ads): Not read by a program for now: a person reads it'), ax('speed', 'missing', 0, null, 'FAILED (psi): timed out'))];
    const [social, forums, ads, speed] = ['social', 'forums', 'ads', 'speed'].map(f => sig(f, docs));
    expect([social!.signal, social!.line, social!.button, social!.noButton]).toEqual(['walled', 'Walled by Instagram', null, null]);
    expect([forums!.signal, forums!.line, forums!.noButton]).toEqual(['missing', 'Nothing was found.', 'It cannot be gathered on its own yet.']);
    expect([ads!.signal, ads!.line, ads!.button, ads!.noButton]).toEqual(['left-out', 'Not read yet: ads are found on Google, which stops programs.', null, null]);
    expect([speed!.line, speed!.button?.family]).toEqual(['This part went wrong on our side.', 'speed']);
  });
  it("a count from a document never stands beside the bar of the database's count", () => {
    const t = sig('competitors', [doc('2026-12-22T00:00:00Z', ax("competitors' pages", 'gathered', 23))], [counted('competitors')]);
    expect([t.line, t.bar.of]).toEqual(['23 found', 0]);
  });
  it('a count the database keeps is not lost to an empty document, and a tile the documents say nothing of stays on the steps', () => {
    const docs = [doc('2026-12-22T00:00:00Z', ax('speed', 'missing', 0, null, 'not run'))];
    expect([sig('speed', docs, [counted('speed')]).signal, sig('speed', docs, [counted('speed')]).line]).toEqual(['gathered', '12 of 40, Dec 20, 2026']);
    expect(sig('maps', docs, [], [fact('capture-maps', 'blocked', 'BLOCKED: a captcha stopped the read')]).line).toBe('Walled by Google Maps');
  });
});

describe('a business with no town has no town facts to miss (AUDIT-7AM look 5)', () => {
  const town = (noTown: boolean, docs: ReturnType<typeof doc>[] = []) => real.signalsView([], [], [], docs, noTown);
  const why = doc('2026-12-23T00:00:00Z', ax('site', 'gathered', 14), ax('town facts', 'missing', 0, null, 'no step of pipeline.json gathers town facts'));
  it('with no town the tile says so, offers no gather and is not the first thing missing', () => {
    const tiles = town(true, [why]);
    const t1 = tiles.find(x => x.family === 'town-facts')!;
    expect([t1.signal, t1.word, t1.line, t1.noButton, t1.button, t1.raw]).toEqual(['not-needed', 'Not needed', 'No town is named for this business, so there are no town facts to read.', null, null, null]);
    const only = tiles.filter(x => x.family === 'site' || x.family === 'town-facts');
    expect(real.heroView(only, null)).toMatchObject({ pct: '100%', firstBreak: 'Nothing is missing from what we can read today.' });
  });
  it('with a town and no step that reads town facts, the tile says that, never that a part did not finish', () => {
    const t = town(false, [why]).find(x => x.family === 'town-facts')!;
    expect([t.signal, t.word, t.line, t.noButton, t.button]).toEqual(['left-out', 'Left out', 'Not read yet: no step of a run gathers town facts.', null, null]);
    expect(t.raw).toContain('no step of pipeline.json gathers town facts');
  });
  it('a town-facts read that failed stays missing, and facts that are held stay shown', () => {
    const failed = doc('2026-12-23T00:00:00Z', ax('town facts', 'missing', 0, null, 'the census did not answer'));
    expect(town(false, [failed]).find(x => x.family === 'town-facts')!.signal).toBe('missing');
    expect(town(true, [doc('2026-12-23T00:00:00Z', ax('town facts', 'gathered', 3))]).find(x => x.family === 'town-facts')!.signal).toBe('gathered');
  });
});
describe('a tile without a signals document reads the steps of every run', () => {
  const tileOf = (facts: unknown[]) => real.signalsView([], facts as never).find(t => t.family === 'speed')!;
  const f = (state: string, skip_reason: string | null, detail: string | null = null, finished_at: string | null = null) => ({ step: 'psi', state, skip_reason, detail, finished_at });
  it('a step held or done is gathered, with its date, never none found', () => {
    for (const x of [f('done', null, null, '2026-12-22T10:00:00Z'), f('skipped', 'held', null, '2026-12-22T10:00:00Z')]) {
      const t = tileOf([x]);
      expect([t.signal, t.line]).toEqual(['gathered', 'Read Dec 22, 2026']);
    }
  });
  it('a raw reason stays behind the details, without the paths of a laptop', () => {
    const t = tileOf([f('blocked', null, 'BLOCKED: ENOENT E:/Some Place/.pewp/psi.json')]);
    expect(t.line).toBe('This part went wrong on our side.');
    expect(t.raw).toContain('psi.json');
    expect(t.raw).not.toContain('E:');
  });
});

// AUDIT-7AM look 4: a tile says what was really read, a left out source says why, and only a real gap is called one.
const RULE = 'SKIPPED (capture-collect): SKIPPED: Not read by a program for now: Google, maps, assistants and directories are read by a person or not at all (HEAD, 23 December 2026). (engine-parts.json)';
const BETA = 'SKIPPED (forums): SKIPPED: Reddit is not in the beta (owner 2026-12-06); it comes back when the beta key is removed from engine-parts.json';
const ok = (family: string, extra: object = {}) => counted(family, { state: 'OK', have: null, of: 20, ...extra });

describe('a web search is never called Google, and Bing numbers are not what Bing shows', () => {
  const web = [fact('web-read', 'done', null), fact('capture-collect', 'skipped', 'Not read by a program for now', 'script')];
  it('the results tile is named for a web search and says where it was read, in part', () => {
    const t = one('serp', [ok('serp')], web);
    expect([t.words, t.word, t.line]).toEqual(['Who shows up in a web search', 'Gathered in part', 'Read from a web search, not from Google, Dec 20, 2026']);
    expect(t.bar.of).toBe(0);
  });
  it('with Google left unread and no web-read step on record, what the database holds is still not Google', () => {
    expect(one('serp', [ok('serp')], [web[1]!]).line).toBe('Read from a web search, not from Google, Dec 20, 2026');
    expect(one('serp', [], [web[1]!]).signal).toBe('left-out');
  });
  it('a web search stands even when the database has no row for it', () => {
    expect(one('serp', [], web).line).toBe('Read from a web search, not from Google');
  });
  it('a page Google itself answered is plain Gathered', () => {
    expect(one('serp', [ok('serp')], [fact('capture-collect', 'done', null)]).word).toBe('Gathered');
  });
  it('Bing: only its search numbers were read, so the tile says so', () => {
    const t = one('bing', [ok('bing')], [fact('demand-bing', 'done', null), fact('index-import', 'skipped', 'not read by a program', 'script')]);
    expect([t.word, t.line, t.bar.of]).toEqual(['Gathered in part', "Bing's search numbers only, not what its results show, Dec 20, 2026", 0]);
    expect(one('bing', [ok('bing')], [fact('demand-bing', 'done', null), fact('index-import', 'done', null)]).word).toBe('Gathered');
  });
  it('a gathered tile with no count draws no empty bar', () => {
    expect(one('site-phrases', [ok('site-phrases')]).bar.of).toBe(0);
  });
});

describe('a source left out by rule is one state with its true reason', () => {
  it('forums: left out, never missing, and never the first thing missing', () => {
    const tiles = real.signalsView([], [], [], [doc('2026-12-23T00:00:00Z', ax('forums', 'missing', 0, null, BETA), ax('site', 'gathered', 14))]);
    const t = tiles.find(x => x.family === 'forums')!;
    expect([t.signal, t.word, t.line, t.noButton]).toEqual(['left-out', 'Left out', 'Not read yet: Reddit is not part of the beta.', null]);
    expect(real.heroView(tiles.filter(x => x.family === 'forums' || x.family === 'site'), null).firstBreak).toBe('Nothing is missing from what we can read today.');
  });
  it('each tile the rule leaves out says why in its own words', () => {
    const by = Object.fromEntries(['serp', 'trends', 'maps', 'reviews', 'ai', 'ads', 'index', 'social'].map(f => {
      const step = real.AXES.find(a => a.family === f)!.steps[0]!;
      return [f, one(f, [], [fact(step, 'skipped', RULE, 'script')]).line];
    }));
    const hand = 'Not read yet: Google and maps stop programs. We read this by hand.';
    expect(by).toEqual({
      serp: hand, maps: hand, reviews: hand,
      trends: 'Not read yet: the seasons come from Google, which stops programs.',
      ai: 'Not read yet: assistants are asked by a person, not by a program.',
      ads: 'Not read yet: ads are found on Google, which stops programs.',
      index: 'Not read yet: it comes from the search engines, which stop programs.',
      social: 'Not read yet: the profiles are found through Google, which stops programs.',
    });
  });
  it('the tiles the screen calls left out are still left out in the engine table', () => {
    const parts = JSON.parse(readFileSync(new URL('../../../../../skills/programmatic-enterprise-web-performance/schemas/engine-parts.json', import.meta.url), 'utf8')) as { parts?: unknown[] } | unknown[];
    const list = (Array.isArray(parts) ? parts : parts.parts) as { id: string; beta?: string; betaSteps?: object }[];
    for (const f of Object.keys(real.LEFT_WHY)) { const p = list.find(x => x.id === f)!; expect(p.beta === 'off' || Object.keys(p.betaSteps ?? {}).length > 0, f).toBe(true); }
  });
});

describe('what is still missing is said in a few words, or not at all', () => {
  const lacks = (family: string, short: string, state = 'GAP') => one(family, [counted(family, { short, state })]).lacks;
  it('names the gap', () => {
    expect(lacks('demand', '1 of 3 services have under 20 searcher phrases (a 2)')).toBe('Some services have too few search phrases');
    expect(lacks('bing', '4 keywords with a volume; 3 seeds skipped by the call budget; site: count not read')).toBe('Some search words were not looked up');
    expect(lacks('competitors', '4 named competitors with a site or a profile')).toBe('Fewer competitors than we need');
    expect(lacks('speed', '2 PageSpeed pages (mobile, desktop); CrUX 0 rows')).toBe('No speed numbers from real visitors');
    expect(lacks('speed', '2 PageSpeed pages (mobile); CrUX 4 rows')).toBe('Not enough speed tests yet');
    expect(lacks('authority', '5 of 7 domains found in the link data')).toBe('Not every site is in the link data');
    expect(lacks('site-phrases', 'roofing: 1 of 5')).toBe('The site does not hold every top search yet');
  });
  it('says nothing when only a left out source is behind it, or nothing is short', () => {
    expect(lacks('demand', '10 phrases from 1 source kinds')).toBeNull();
    expect(lacks('bing', '10 keywords with a volume; 0 seeds skipped by the call budget; site: count not read')).toBeNull();
    for (const f of ['serp', 'trends', 'maps', 'reviews', 'ai', 'ads', 'index', 'social']) expect(lacks(f, 'anything'), f).toBeNull();
    expect(lacks('speed', '4 PageSpeed pages; CrUX 2 rows', 'OK')).toBeNull();
    expect(one('competitors', [counted('competitors', { state: 'OK', short: '6 named competitors with a site or a profile' })]).lacks).toBeNull();
    expect(one('bing', [counted('bing', { short: '10 keywords with a volume; 0 seeds skipped by the call budget; site: count not read' })]).button).toBeNull();
  });
});
