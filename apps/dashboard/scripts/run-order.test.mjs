// RUNORDER: the build module holds the station order, each step's station, what and dependsOn, and the one step that writes the profile file; nothing else of pipeline.json.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOrder, runOrderPlugin } from './run-order.mjs';

const PROFILE = '{pewp}/captures/local/profile.json';
const fixture = (steps) => {
  const f = join(mkdtempSync(join(tmpdir(), 'run-order-')), 'pipeline.json');
  writeFileSync(f, JSON.stringify({ stations: [{ id: 'a', what: 'first', extra: 'X1' }], steps }));
  return f;
};
const step = (id, o = {}) => ({ id, station: 'a', what: 'does ' + id, script: 'scripts/SECRET.mjs', args: ['--KEYNAME'], needsKeys: ['SECRET_KEY'], inputs: ['{pewp}/IN.json'], outputs: ['{pewp}/OUT.json'], dependsOn: [], ...o });

describe('the run order module', () => {
  it('holds exactly {stations: [id, what], steps: [id, station, what, dependsOn], profileStep}; every step stands in a known station and has words', () => {
    const o = runOrder();
    expect(Object.keys(o)).toEqual(['stations', 'steps', 'profileStep']);
    expect(o.steps.length).toBeGreaterThan(0);   // no fixed number and no comparison with pipeline.json: the list is made from that file, so a new step is no fault
    expect(o.stations.map((s) => s.id)).toEqual(['site', 'business', 'demand', 'search', 'assistants', 'local', 'rivals', 'standing', 'report']);
    for (const s of o.stations) expect(Object.keys(s)).toEqual(['id', 'what']);
    for (const s of o.steps) { expect(Object.keys(s)).toEqual(['id', 'station', 'what', 'dependsOn']); expect(o.stations.map((x) => x.id), s.id).toContain(s.station); expect((s.what ?? '').trim(), s.id).not.toBe(''); }
    expect(o.profileStep).toBe('capture-maps');
  });
  it('carries no script, args, key, input or output names into the source it makes', () => {
    const p = runOrderPlugin(fixture([step('s1', { outputs: [PROFILE] }), step('s2', { dependsOn: ['s1'] })]));
    const src = p.load(p.resolveId('virtual:run-order'));
    expect(src).toContain('"s2"');
    expect(src).toContain('does s2');
    for (const bad of ['SECRET', 'KEYNAME', 'X1', 'script', 'IN.json', 'OUT.json', 'profile.json']) expect(src).not.toContain(bad);
    expect(p.resolveId('./other')).toBe(null);
  });
  it('gives the one step that writes the profile file', () => {
    expect(runOrder(fixture([step('s1'), step('s2', { outputs: ['{pewp}/captures/local/grid/', PROFILE] })])).profileStep).toBe('s2');
  });
  it('throws when two steps, or none, write the profile file', () => {
    expect(() => runOrder(fixture([step('s1', { outputs: [PROFILE] }), step('s2', { outputs: [PROFILE] })]))).toThrow(/s1.*s2/);
    expect(() => runOrder(fixture([step('s1')]))).toThrow(/no step/);
  });
  it('an on-demand or replacing writer of the profile file is not the default one; two default writers still throw (AUDIT 06:03)', () => {
    const both = (o) => [step('capture-maps', { outputs: ['{pewp}/captures/local/grid/', PROFILE] }), step('collect-maps', { outputs: ['{pewp}/captures/local/grid/', PROFILE], ...o })];
    expect(runOrder(fixture(both({ onDemand: true }))).profileStep).toBe('capture-maps');
    expect(runOrder(fixture(both({ replaces: 'capture-maps' }))).profileStep).toBe('capture-maps');
    expect(() => runOrder(fixture(both({})))).toThrow(/capture-maps.*collect-maps/);
  });
});
