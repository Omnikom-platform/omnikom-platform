import { describe, expect, it, vi } from 'vitest';
import { ENGINE_IDS, MODES, need, parts, partOf, withPart } from './parts.test.kit';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { canGather, makeGatherer } from './parts-view';
import { WORDS, applyAll, flipPart, missingPartIds, partView, pillReason, planList, reasonOk } from './parts-view';

const P0 = need(parts[0], 'board part 0');
const FIRST = need(ENGINE_IDS[0], 'engine part 0');
const LOCAL = need(ENGINE_IDS.find(id => id === 'maps'), 'engine part maps');

describe('the fixture is the engine list', () => {
  it('has the part_mode values read from the migration', () => { expect(MODES.length).toBeGreaterThan(0); });
  it('carries every engine part, in the engine order', () => {
    expect(missingPartIds(parts, ENGINE_IDS)).toEqual([]);
    expect(parts.map(p => p.part)).toEqual(ENGINE_IDS);
  });
  it('seeded fault: a part dropped from the board copy is named', () => {
    const dropped = ENGINE_IDS[ENGINE_IDS.length - 1];
    expect(missingPartIds(parts.filter(p => p.part !== dropped), ENGINE_IDS)).toEqual([dropped]);
  });
});

describe('partView', () => {
  it('a part that is on is kind on, with its data word', () => {
    const v = partView(P0);
    expect(v.kind).toBe('on');
    expect(v.label).toBe(WORDS.on);
    expect(v.data).toBe(WORDS.dataMissing);
  });
  it('an on part with a null data word says it is measured by the board', () => {
    expect(partView({ ...P0, data: null }).data).toBe(WORDS.dataBoard);
  });
  it('an on part held by a manager with a null data word says it is measured by the board', () => {
    expect(partView({ ...P0, data: null, held_by_manager: true }).data).toBe(WORDS.dataBoard);
  });
  it('the data words follow the data key; null shows the board word', () => {
    expect(partView({ ...P0, data: 'held' }).data).toBe(WORDS.dataHeld);
    expect(partView({ ...P0, data: 'too_old' }).data).toBe(WORDS.dataTooOld);
    expect(partView({ ...P0, data: null }).data).toBe(WORDS.dataBoard);
  });
  it('off by criteria is a pill, with the criteria word, its reason, and never "missing"', () => {
    const list = withPart(parts, LOCAL, 'off_criteria', 'not-local', false);
    const v = partView(partOf(list, LOCAL));
    expect(v.kind).toBe('pill');
    expect(v.label).toBe(WORDS.offCriteria);
    expect(v.reason).toBe(pillReason('not-local'));
    expect(v.data).toBeNull();
    expect(JSON.stringify(v)).not.toMatch(/missing/i);
  });
  it('a part off by criteria that still has a data key shows no data word', () => {
    const v = partView(partOf(withPart(parts, LOCAL, 'off_criteria', 'not-local', false), LOCAL));
    expect(partOf(parts, LOCAL).data).toBe('missing');
    expect(v.data).toBeNull();
  });
  it('a pill with no reason says so and still never says "missing"', () => {
    const v = partView(partOf(withPart(parts, LOCAL, 'off_criteria', null, false), LOCAL));
    expect(v.reason).toBe(WORDS.noReason);
    expect(JSON.stringify(v)).not.toMatch(/missing/i);
  });
  it('off by a manager is a switch with its own word and the manager reason', () => {
    const v = partView(partOf(withPart(parts, FIRST, 'off_manager', 'held for the owner', true), FIRST));
    expect(v.kind).toBe('switch');
    expect(v.label).toBe(WORDS.offManager);
    expect(v.reason).toBe('held for the owner');
    expect(v.data).toBeNull();
  });
  it('off by criteria and off by a manager are two different words, and no state word is used twice', () => {
    expect(WORDS.offCriteria).not.toBe(WORDS.offManager);
    const states = [WORDS.on, WORDS.offCriteria, WORDS.offManager, WORDS.onByManager];
    expect(new Set(states).size).toBe(states.length);
  });
  it('a part a manager set back on is kind switch with its own word', () => {
    const v = partView(partOf(withPart(parts, FIRST, 'on', 'owner asked', true), FIRST));
    expect(v.kind).toBe('switch');
    expect(v.label).toBe(WORDS.onByManager);
  });
});

describe('pillReason', () => {
  it('turns a rule id into plain words and leaves an unknown id as it is', () => {
    expect(pillReason('not-local')).not.toBe('not-local');
    expect(pillReason('beta')).toBe('Not in the beta');
    expect(pillReason('some-new-rule')).toBe('some-new-rule');
  });
});

describe('reasonOk', () => {
  it('needs 3 or more characters after trim, and no more than the server takes', () => {
    expect(reasonOk('')).toBe(false);
    expect(reasonOk('  ab  ')).toBe(false);
    expect(reasonOk(' abc ')).toBe(true);
    expect(reasonOk('x'.repeat(200))).toBe(true);
    expect(reasonOk('x'.repeat(201))).toBe(false);
  });
});

describe('flipPart', () => {
  it('without a reason: no call, and the I-ANSWER words', async () => {
    const setPart = vi.fn(async () => {});
    const r = await flipPart(P0, '  a ', setPart);
    expect(setPart).not.toHaveBeenCalled();
    expect(r).toEqual({ ok: false, notice: WORDS.reasonAnswer });
  });
  it('switching an on part off sends the part, off and the trimmed reason (the mode the set_part function takes)', async () => {
    const setPart = vi.fn(async () => {});
    const r = await flipPart(P0, ' owner asked ', setPart);
    expect(setPart).toHaveBeenCalledTimes(1);
    expect(setPart).toHaveBeenCalledWith(P0.part, 'off', 'owner asked');
    expect(r).toEqual({ ok: true });
  });
  it('switching a manager-off part on sends on, with a reason too', async () => {
    const setPart = vi.fn(async () => {});
    const off = partOf(withPart(parts, FIRST, 'off_manager', 'held', true), FIRST);
    await flipPart(off, 'owner agreed', setPart);
    expect(setPart).toHaveBeenCalledWith(FIRST, 'on', 'owner agreed');
  });
  it('a refused call comes back as the notice, not a throw', async () => {
    const r = await flipPart(P0, 'owner asked', async () => { throw new Error('x'); });
    expect(r).toEqual({ ok: false, notice: WORDS.failed });
  });
});

describe('applyAll', () => {
  it('sends the whole list once and says the plan was applied', async () => {
    const applyPlan = vi.fn(async () => 3);
    const r = await applyAll(parts, applyPlan);
    expect(applyPlan).toHaveBeenCalledTimes(1);
    expect(applyPlan).toHaveBeenCalledWith(planList(parts));
    expect(r).toEqual({ ok: true, notice: WORDS.applied });
  });
  it('a refused call is the failed notice, not a throw', async () => {
    expect(await applyAll(parts, async () => { throw new Error('x'); })).toEqual({ ok: false, notice: WORDS.failed });
  });
});

describe('planList', () => {
  it('is the whole board: one entry per part, off with its rule id for a criteria part, on for the rest', () => {
    let list = withPart(parts, LOCAL, 'off_criteria', 'not-local', false);
    list = withPart(list, FIRST, 'off_manager', 'held', true);
    const plan = planList(list);
    expect(plan.map(e => e.part)).toEqual(list.map(p => p.part));
    expect(plan.find(e => e.part === LOCAL)).toEqual({ part: LOCAL, mode: 'off', reason: 'not-local' });
    expect(plan.find(e => e.part === FIRST)).toEqual({ part: FIRST, mode: 'on' });
    expect(plan.filter(e => e.mode === 'off')).toHaveLength(list.filter(p => p.mode === 'off_criteria').length);
  });
});

const allHeld = parts.map(p => ({ ...p, data: 'held' as const }));
const withData = (list: typeof parts, id: string, data: 'missing' | 'too_old' | 'held' | null) => list.map(p => (p.part === id ? { ...p, data } : p));

describe('canGather', () => {
  it('a client with no parts says so, and never says nothing is missing', () => {
    const r = canGather([], null);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe(WORDS.gatherNoParts);
    expect(r.reason).not.toBe(WORDS.gatherNothing);
  });
  it('nothing missing: disabled, with the nothing-missing reason', () => {
    const gatherable = allHeld.filter(p => p.mode === 'on' && (p.data as string) !== 'held').length;
    expect(gatherable).toBe(0);
    expect(canGather(allHeld, null)).toEqual({ ok: false, reason: WORDS.gatherNothing });
  });
  it('a run is active: disabled with the run-active reason, even with data missing', () => {
    for (const state of ['queued', 'running', 'waiting_person', 'waiting_claude']) {
      expect(canGather(withData(allHeld, FIRST, 'missing'), { state })).toEqual({ ok: false, reason: WORDS.gatherActive });
    }
    expect(canGather(withData(allHeld, FIRST, 'missing'), { state: 'done' }).ok).toBe(true);
  });
  it('one part missing is gatherable', () => { expect(canGather(withData(allHeld, FIRST, 'missing'), null)).toEqual({ ok: true, reason: null }); });
  it('one part too old is gatherable', () => { expect(canGather(withData(allHeld, FIRST, 'too_old'), null)).toEqual({ ok: true, reason: null }); });
  it('a part off by criteria with data missing is not gatherable (owner 19:40)', () => {
    const off = withPart(withData(allHeld, LOCAL, 'missing'), LOCAL, 'off_criteria', 'not-local', false);
    expect(canGather(off, null)).toEqual({ ok: false, reason: WORDS.gatherNothing });
  });
  it('a part off by a manager, or with no data word, is not gatherable', () => {
    const off = withPart(withData(allHeld, FIRST, 'missing'), FIRST, 'off_manager', 'held', true);
    expect(canGather(off, null).ok).toBe(false);
    expect(canGather(withData(allHeld, FIRST, null), null).ok).toBe(false);
  });
  it('parts-view.ts reads no clock', () => {
    const src = readFileSync(resolve(import.meta.dirname, 'parts-view.ts'), 'utf8');
    expect(src.match(/Date|now\(/g) ?? []).toHaveLength(0);
  });
});

describe('makeGatherer', () => {
  const one = withData(allHeld, FIRST, 'missing');
  it('sends kind missing exactly once, also on a double press', async () => {
    let release = () => {};
    const queue = vi.fn(() => new Promise<void>(r => { release = r; }));
    const gather = makeGatherer(queue);
    const a = gather(one, null); const b = gather(one, null);
    release();
    await Promise.all([a, b]);
    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue).toHaveBeenCalledWith('missing');
  });
  it('sends nothing when canGather is not ok', async () => {
    const queue = vi.fn(async () => {});
    expect((await makeGatherer(queue)(allHeld, null)).ok).toBe(false);
    expect((await makeGatherer(queue)(one, { state: 'running' })).ok).toBe(false);
    expect(queue).not.toHaveBeenCalled();
  });
  it('a refused call is the failed notice', async () => {
    expect(await makeGatherer(async () => { throw new Error('409'); })(one, null)).toEqual({ ok: false, notice: WORDS.failed });
  });
});
