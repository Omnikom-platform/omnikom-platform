import { describe, expect, it, vi } from 'vitest';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fixture from './__fixtures__/client-board.staging.json';
import { PartsBoard, PartsBoardView } from './PartsBoard';
import { ENGINE_IDS, client, need, parts, withPart } from './parts.test.kit';
import { entriesView, WORDS as EW } from './entries-view';
import type { ClientEntries } from '../../data';
import { WORDS, type BoardPart, type ClientBoard } from './parts-view';

type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
/** Every host element of a tree, depth first (the view is a plain function: it is called, not mounted). */
function walk(node: ReactNode, out: El[] = []): El[] {
  if (Array.isArray(node)) node.forEach(n => walk(n, out));
  else if (isValidElement(node)) { out.push(node as El); walk((node.props as { children?: ReactNode }).children, out); }
  return out;
}
const text = (node: ReactNode): string => (Array.isArray(node) ? node.map(text).join('') : isValidElement(node) ? text((node.props as { children?: ReactNode }).children) : node == null || typeof node === 'boolean' ? '' : String(node));

const board = fixture as unknown as ClientBoard;
const LOCAL = need(ENGINE_IDS.find(id => id === 'maps'), 'engine part maps');
const SITE = need(ENGINE_IDS.find(id => id === 'index'), 'engine part index');
const MANAGED = need(ENGINE_IDS[0], 'engine part 0');
const HELD_ON = need(ENGINE_IDS[1], 'engine part 1');
const THIRD = need(ENGINE_IDS[2], 'engine part 2');
let cases = withPart(parts, LOCAL, 'off_criteria', 'not-local', false);
cases = withPart(cases, SITE, 'off_criteria', 'site-none', false);
cases = withPart(cases, MANAGED, 'off_manager', 'held for the owner', true);
cases = withPart(cases, HELD_ON, 'on', 'owner asked', true);

const noop = () => {};
const gatherButtons = (tree: ReactNode) => walk(tree).filter(e => e.type === 'button' && text(e.props.children) === WORDS.gather);
const view = (list: BoardPart[], over: Partial<Parameters<typeof PartsBoardView>[0]> = {}) =>
  PartsBoardView({ parts: list, drafts: {}, notices: {}, note: null, onDraft: noop, onFlip: noop, onApply: noop, ...over });
const lines = (tree: ReactNode) => walk(tree).filter(e => e.props['data-part']);
const pills = (tree: ReactNode) => walk(tree).filter(e => e.props['data-pill'] !== undefined);

describe('PartsBoardView', () => {
  it('draws one line per engine part, in the engine order', () => {
    expect(lines(view(parts)).map(l => l.props['data-part'])).toEqual(ENGINE_IDS);
  });
  it('seeded fault: a part dropped from the board copy is the line that is missing', () => {
    const dropped = ENGINE_IDS[ENGINE_IDS.length - 1];
    const shown = lines(view(parts.filter(p => p.part !== dropped))).map(l => l.props['data-part']);
    expect(ENGINE_IDS.filter(id => !shown.includes(id))).toEqual([dropped]);
  });
  it('draws as many pills as the board has parts off by criteria, and the case has some', () => {
    const expected = cases.filter(p => p.mode === 'off_criteria').length;
    expect(expected).toBeGreaterThan(0);
    expect(pills(view(cases))).toHaveLength(expected);
    expect(pills(view(parts))).toHaveLength(0);
  });
  it('a pill says off by criteria with its rule, never "missing", and has no switch and no field', () => {
    for (const pill of pills(view(cases))) {
      expect(text(pill.props.children)).toContain(WORDS.offCriteria);
      expect(text(pill.props.children)).not.toMatch(/missing/i);
    }
    for (const line of lines(view(cases)).filter(l => l.props['data-kind'] === 'pill')) {
      expect(walk(line).filter(e => e.type === 'button' || e.type === 'input')).toHaveLength(0);
    }
  });
  it('the criteria part carries no data word, so nothing reads missing for it', () => {
    const line = lines(view(cases)).find(l => l.props['data-part'] === LOCAL)!;
    expect(text(line)).not.toMatch(/missing/i);
  });
  it('an on part draws its data word; a part off by criteria carries the same data key and draws none', () => {
    const on = need(lines(view(cases)).find(l => l.props['data-part'] === THIRD), 'line of an on part');
    expect(text(on)).toContain(WORDS.dataMissing);
    expect(need(parts.find(p => p.part === LOCAL), 'part maps').data).toBe('missing');
    const off = need(lines(view(cases)).find(l => l.props['data-part'] === LOCAL), 'line of the criteria part');
    expect(text(off)).not.toContain(WORDS.dataMissing);
  });
  it('a part held by a manager shows its switch on its side, with its own word and reason', () => {
    const off = lines(view(cases)).find(l => l.props['data-part'] === MANAGED)!;
    const sw = walk(off).find(e => e.type === 'button')!;
    expect(sw.props['data-held']).toBe(true);
    expect(sw.props['aria-pressed']).toBe(false);
    expect(text(off)).toContain(WORDS.offManager);
    expect(text(off)).toContain('held for the owner');
    expect(text(sw.props.children)).toBe(WORDS.turnOn);
    const on = lines(view(cases)).find(l => l.props['data-part'] === HELD_ON)!;
    expect(walk(on).find(e => e.type === 'button')!.props['data-held']).toBe(true);
    expect(text(on)).toContain(WORDS.onByManager);
  });
  it('a part that is on and not held shows its switch in place', () => {
    const line = lines(view(parts)).find(l => l.props['data-part'] === THIRD)!;
    const sw = walk(line).find(e => e.type === 'button')!;
    expect(sw.props['data-held']).toBe(false);
    expect(sw.props['aria-pressed']).toBe(true);
    expect(text(sw.props.children)).toBe(WORDS.turnOff);
  });
  it('the switch and the field report to the board by part', () => {
    const onFlip = vi.fn(); const onDraft = vi.fn();
    const line = lines(view(parts, { onFlip, onDraft })).find(l => l.props['data-part'] === THIRD)!;
    (walk(line).find(e => e.type === 'button')!.props.onClick as () => void)();
    (walk(line).find(e => e.type === 'input')!.props.onChange as (e: { target: { value: string } }) => void)({ target: { value: 'owner asked' } });
    expect(onFlip).toHaveBeenCalledWith(THIRD);
    expect(onDraft).toHaveBeenCalledWith(THIRD, 'owner asked');
  });
  it('shows the notice of a part where it belongs', () => {
    const line = lines(view(parts, { notices: { [THIRD]: WORDS.reasonAnswer } })).find(l => l.props['data-part'] === THIRD)!;
    expect(text(line)).toContain(WORDS.reasonAnswer);
  });
  it('every Reason field has a visible label with the word Reason (DP-1.7-05), the label wrapping its field', () => {
    const fields = lines(view(parts)).filter(l => l.props['data-kind'] !== 'pill').map(l => need(walk(l).find(e => e.type === 'label'), `a label in the line of ${String(l.props['data-part'])}`));
    expect(fields.length).toBeGreaterThan(0);
    for (const label of fields) {
      expect(walk(label).filter(e => e.type === 'input')).toHaveLength(1);
      expect(text(label.props.children)).toBe(WORDS.reason);
    }
    expect(renderToStaticMarkup(view(parts))).toContain(`>${WORDS.reason}</span>`);
  });
  it('has one Apply the plan button, and it calls once per click', () => {
    const onApply = vi.fn();
    const apply = walk(view(parts, { onApply })).filter(e => e.type === 'button' && text(e.props.children) === WORDS.apply);
    expect(apply).toHaveLength(1);
    (need(apply[0], 'the Apply the plan button').props.onClick as () => void)();
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe('PartsBoard', () => {
  it('draws the parts of the first client, the pills of its criteria parts, and the heading', () => {
    const withPills: ClientBoard = { clients: [{ ...client, parts: cases }] };
    const html = renderToStaticMarkup(createElement(PartsBoard, { board: withPills, setPart: async () => {}, applyPlan: async () => {}, queueRun: async () => {} }));
    expect(html).toContain(WORDS.heading);
    expect(html.match(/data-pill/g)).toHaveLength(cases.filter(p => p.mode === 'off_criteria').length);
    expect(html.match(/data-part="/g)).toHaveLength(ENGINE_IDS.length);
  });
});

describe('a client with no parts (STAFF-WORDS)', () => {
  it('says it has none and what to do, and never says nothing is missing', () => {
    const t1 = text(view([]));
    expect(t1).toContain('This client has no parts set yet. Add the client\'s position to set them.');
    expect(t1).not.toContain('Nothing is missing.');
  });
});

describe('the Gather missing data button', () => {
  it('is the secondary button: Apply is the one primary (the accent class), Gather is not', () => {
    const tree = view(parts.map(p => ({ ...p, data: 'held' as const })));
    const apply = walk(tree).find(e => e.type === 'button' && text(e.props.children) === WORDS.apply)!;
    expect(String(apply.props.className)).toMatch(/applyButton/);
    expect(String(gatherButtons(tree)[0]!.props.className)).toMatch(/gatherButton/);
    expect(String(gatherButtons(tree)[0]!.props.className)).not.toMatch(/applyButton/);
  });
  const held = parts.map(p => ({ ...p, data: 'held' as const }));
  const one = held.map((p, i) => (i === 0 ? { ...p, data: 'missing' as const } : p));
  it('is one button, disabled with the nothing-missing reason when nothing is missing', () => {
    const b = gatherButtons(view(held));
    expect(b).toHaveLength(1);
    expect(b[0]!.props.disabled).toBe(true);
    expect(text(view(held))).toContain(WORDS.gatherNothing);
  });
  it('is disabled with the run-active reason while a run is active', () => {
    const tree = view(one, { activeRun: { state: 'running' } });
    expect(gatherButtons(tree)[0]!.props.disabled).toBe(true);
    expect(text(tree)).toContain(WORDS.gatherActive);
  });
  it('is enabled with a part missing, and a press reports once', () => {
    const onGather = vi.fn();
    const b = gatherButtons(view(one, { onGather }))[0]!;
    expect(b.props.disabled).toBe(false);
    (b.props.onClick as () => void)();
    expect(onGather).toHaveBeenCalledTimes(1);
  });
  it('draws on the live component too, one button', () => {
    const html = renderToStaticMarkup(createElement(PartsBoard, { board: { clients: [{ ...client, parts: one }] }, setPart: async () => {}, applyPlan: async () => {}, queueRun: async () => {} }));
    expect(html.match(new RegExp(WORDS.gather, 'g'))).toHaveLength(1);
  });
});

describe('the client record section (ONE-HOME-SCREENS)', () => {
  const sample: ClientEntries = {
    golive: { day: '2026-03-02', source: 'told', evidence: null, by: 'staff', confirmed: true },
    deploys: [{ on: '2026-05-09', at: null, stage: 'live', deploy_id: null, project: 'site-a', deployment: null, files: null, clean_sha256: null, signed_sha256: null }], deploys_total: 1,
    requests: [{ id: 'r', on: '2026-05-01', ask: 'Add a page', why: null, asked_again: null, state: 'open', answer: null, answered_on: null }], requests_total: 1,
    measures: [{ source: 'search-console', method: 'api', family: null, start: { on: '2026-03-01', numbers: { clicks: 5 } }, newest: { on: '2026-06-01', numbers: { clicks: 9 } } }],
  };
  const section = (over: Parameters<typeof view>[1]) => walk(view(parts, over)).find(e => e.props['data-plan'] === 'DP-1.7-19' && e.type === 'section');
  it('shows on the client page with the sample client_data: heading, go-live line, one row per kind', () => {
    const s = section({ entries: { data: sample } });
    expect(s).toBeDefined();
    const all = text(s!.props.children);
    expect(all).toContain(EW.heading); expect(all).toContain(entriesView(sample).golive.text);
    expect(all).toContain('2026-05-09 live site-a'); expect(all).toContain('Open 2026-05-01 Add a page'); expect(all).toContain('clicks 9');
  });
  it('a client with no entries shows one sentence per kind, no list', () => {
    const none: ClientEntries = { golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] };
    const s = section({ entries: { data: none } });
    const all = text(s!.props.children);
    for (const w of [EW.noGolive, EW.noDeploys, EW.noRequests, EW.noMeasures]) expect(all).toContain(w);
    expect(walk(s).filter(e => e.type === 'li')).toHaveLength(0);
  });
  it('a failed read says so and the parts board still draws', () => {
    const tree = view(parts, { entries: { error: true } });
    expect(text(walk(tree).find(e => e.props['data-plan'] === 'DP-1.7-19' && e.type === 'section')!.props.children)).toContain(EW.unreadable);
    expect(lines(tree)).toHaveLength(ENGINE_IDS.length);
  });
});
