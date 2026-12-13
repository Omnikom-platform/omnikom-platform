// RUNORDER: the Run page's steps by station in pipeline order, what a pending step waits for, what a person must do. TEST data only.
import { describe, expect, it } from 'vitest';
import order from 'virtual:run-order';
import { groupByStation, personLine, waitsFor, whatOf, type RunOrder } from './run-order';
import { PROFILE_DOC } from './profile-confirm';
import { WORDS, fileWords, APPROVAL_FILE, stepLabel, type StepRow, type StepState } from './run-view';

const row = (step: string, state: StepState, station = 'x', o: Partial<StepRow> = {}): StepRow => ({ step, station, part: null, state, skip_reason: null, detail: null, ...o });
const TEST: RunOrder = {
  profileStep: 'b1',
  stations: [{ id: 'two', what: 'second in the file' }, { id: 'one', what: 'first in the file' }],
  steps: [
    { id: 'b1', station: 'two', what: 'reads the first', dependsOn: [] },
    { id: 'b2', station: 'two', what: 'reads the second', dependsOn: ['b1'] },
    { id: 'a1', station: 'one', what: 'makes the third', dependsOn: ['b2'] },
    { id: 'a2', station: 'one', what: 'makes the fourth', dependsOn: ['b1', 'b2', 'a1'] },
  ],
};
const shuffled = [row('a2', 'pending', 'one'), row('b2', 'pending', 'two'), row('a1', 'pending', 'one'), row('b1', 'pending', 'two')];

describe('(a) grouping by station in pipeline order', () => {
  it('puts shuffled rows under their stations, steps in pipeline order', () => {
    const g = groupByStation(shuffled, TEST);
    expect(g.map(b => b.station)).toEqual(['two', 'one']);
    expect(g.map(b => b.rows.map(r => r.step))).toEqual([['b1', 'b2'], ['a1', 'a2']]);
    expect(g.map(b => b.what)).toEqual(['second in the file', 'first in the file']);
  });
  it('draws all 9 stations of the real pipeline, standing between rivals and report', () => {
    const rows = [...order.steps].reverse().map(s => row(s.id, 'pending', s.station));
    const g = groupByStation(rows, order);
    expect(g.map(b => b.station)).toEqual(['site', 'business', 'demand', 'search', 'assistants', 'local', 'rivals', 'standing', 'report']);
    expect(g.flatMap(b => b.rows.map(r => r.step))).toEqual(order.steps.slice().sort((p, q) => order.stations.findIndex(s => s.id === p.station) - order.stations.findIndex(s => s.id === q.station)).map(s => s.id));
  });
  it('leaves out a station the run has no row for', () => {
    expect(groupByStation([row('b1', 'done', 'two')], TEST).map(b => b.station)).toEqual(['two']);
  });
});

describe('(a2) the station is the pipeline\'s, found by step id (the row holds the step\'s module)', () => {
  it('groups rows whose station field holds a module name by the pipeline station of their step', () => {
    const rows = [row('a1', 'pending', 'setup'), row('b1', 'done', 'visibility'), row('b2', 'done', 'technical'), row('zz-extra', 'done', 'two')];
    const g = groupByStation(rows, TEST);
    expect(g.map(b => [b.station, b.rows.map(r => r.step)])).toEqual([['two', ['b1', 'b2', 'zz-extra']], ['one', ['a1']]]);
  });
});

describe('(b) what a pending step waits for', () => {
  it('names the one unfinished step; with several, the first in run order', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'running', 'two'), row('a1', 'pending', 'one'), row('a2', 'pending', 'one')];
    expect(waitsFor(rows[2]!, rows, TEST)).toBe('b2');
    expect(waitsFor(rows[3]!, rows, TEST)).toBe('b2');
    const none = [row('b1', 'pending', 'two'), row('b2', 'pending', 'two'), row('a1', 'pending', 'one'), row('a2', 'pending', 'one')];
    expect(waitsFor(none[3]!, none, TEST)).toBe('b1');
  });
  it('names nothing when every dependency is done or skipped, or the step is not pending', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'skipped', 'two'), row('a1', 'pending', 'one'), row('a2', 'running', 'one')];
    expect(waitsFor(rows[2]!, rows, TEST)).toBe(null);
    expect(waitsFor(rows[3]!, rows, TEST)).toBe(null);
    expect(waitsFor(row('b1', 'pending', 'two'), [row('b1', 'pending', 'two')], TEST)).toBe(null);
  });
  it('a finished dependency is never named (mutant: the done/skipped filter removed)', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'done', 'two'), row('a1', 'done', 'one'), row('a2', 'pending', 'one')];
    expect(waitsFor(rows[3]!, rows, TEST)).toBe(null);
  });
});

describe('(b2) what a blocked step waits for (RUNORDER-2)', () => {
  it('a blocked step names its one open dependency (a person wait counts as open)', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'waiting_person', 'two'), row('a1', 'blocked', 'one')];
    expect(waitsFor(rows[2]!, rows, TEST)).toBe('b2');
  });
  it('with two open dependencies the first in run order', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'blocked', 'two'), row('a1', 'blocked', 'one'), row('a2', 'blocked', 'one')];
    expect(waitsFor(rows[3]!, rows, TEST)).toBe('b2');
  });
  it('a blocked step whose dependencies are all done or skipped names nothing', () => {
    const rows = [row('b1', 'done', 'two'), row('b2', 'skipped', 'two'), row('a1', 'blocked', 'one')];
    expect(waitsFor(rows[2]!, rows, TEST)).toBe(null);
  });
});

describe('(c) what a person must do', () => {
  it('approve-business: open the file, press Approve', () => {
    const l = personLine(row('approve-business', 'waiting_person'))!;
    expect(l).toContain(fileWords(APPROVAL_FILE.business!));
    expect(l).toContain(WORDS.approve);
    expect(l.indexOf(fileWords(APPROVAL_FILE.business!))).toBeLessThan(l.indexOf(WORDS.approve));
  });
  it('confirm-profile: answer each place, press Resume', () => {
    const l = personLine(row('confirm-profile', 'waiting_person'))!;
    expect(l).toContain('each place');
    expect(l).toContain(WORDS.resume);
  });
  it('says nothing for a step that does not wait for a person, or a person step in another state', () => {
    expect(personLine(row('approve-business', 'pending'))).toBe(null);
  });
  it('any other step waiting for a person says Press Resume (RUNORDER-2)', () => {
    expect(personLine(row('classify', 'waiting_person'))).toBe('Press ' + WORDS.resume);
  });
  it('the wait line uses the label of the step', () => {
    expect(stepLabel('approve-business')).toBe('Business file approval');
  });
});

describe('(f) what a step reads or makes, in the pipeline\'s own words', () => {
  it('gives the step\'s what line; none for an unknown step', () => {
    expect(whatOf(row('a1', 'pending', 'one'), TEST)).toBe('makes the third');
    expect(whatOf(row('zz', 'pending', 'one'), TEST)).toBe(null);
  });
  it('a collect-maps row has its what line from the real pipeline, naming the network read', () => {
    const w = whatOf(row('collect-maps', 'running', 'local'), order)!;
    expect(w).toMatch(/Google Maps grid/);
  });
  it('the profile document is derived from the one step that writes it', () => {
    expect(PROFILE_DOC).toBe(order.profileStep + '/captures/local/profile.json');
    expect(order.profileStep).toBe('capture-maps');
  });
});

describe('(d) a row the pipeline does not know', () => {
  it('stays, at the end of its own station', () => {
    const g = groupByStation([...shuffled, row('zz-extra', 'done', 'two'), row('zz-lost', 'done', 'nowhere')], TEST);
    expect(g.map(b => b.station)).toEqual(['two', 'one', 'nowhere']);
    expect(g[0]!.rows.map(r => r.step)).toEqual(['b1', 'b2', 'zz-extra']);
    expect(g[2]!.rows.map(r => r.step)).toEqual(['zz-lost']);
  });
});

describe('(e) the order comes from the data', () => {
  it('follows the pipeline it is given, not a fixed list', () => {
    const swapped: RunOrder = { ...TEST, stations: [TEST.stations[1]!, TEST.stations[0]!] };
    expect(groupByStation(shuffled, swapped).map(b => b.station)).toEqual(['one', 'two']);
    expect(groupByStation(shuffled, TEST).map(b => b.station)).toEqual(['two', 'one']);
  });
});
