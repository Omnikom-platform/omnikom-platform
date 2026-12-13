// RUNORDER guard: every step id and station id written as a literal in the staff pages (source and tests) and in the run-screen fixture exists in pipeline.json.
// Skipped on purpose: client-page-view.test.ts (its families come from service.client_data, not step names), the AddClient tests and StepPlaces.test.tsx (their steps are form steps, not pipeline steps), and this file and run-order.test.ts (each holds its own small TEST pipeline).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import order from 'virtual:run-order';

const APP = resolve(import.meta.dirname, '..', '..', '..');
const SKIP = ['client-page-view.test.ts', 'run-ids.test.ts', 'run-order.test.ts', 'AddClient.resume.test.ts', 'AddClient.test.tsx', 'AddClientResume.test.tsx', 'StepPlaces.test.tsx'];
/** the approval steps the site-build stage makes after the audit pipeline (start.mjs), read from the one file the worker and take read: not in pipeline.json, still real (HEAD 2026-12-13 05:36) */
const APPROVALS = readFileSync(join(APP, '..', '..', 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'lib-approval-files.mjs'), 'utf8');
const NOT_IN_PIPELINE = Object.keys((new Function('return ' + /export const APPROVAL_STEP = (\{[^}]*\});/.exec(APPROVALS)![1]!))() as Record<string, string>);
const STEP_CONTEXT = [/\bstep\(\s*'([\w-]+)'/g, /\bwaitApprove\(\s*'([\w-]+)'/g, /\bstep:\s*'([\w-]+)'/g, /\b[A-Z_]*STEP\s*=\s*'([\w-]+)'/g, /\.step\s*===\s*'([\w-]+)'/g];
const STATION_CONTEXT = [/\bstation:\s*'([\w-]+)'/g];

/** a line that ends with this comment names an unknown id on purpose (a test of the fall-back) */
const ON_PURPOSE = '// unknown id on purpose';
const without = (code: string): string => code.split('\n').filter(l => !l.trimEnd().endsWith(ON_PURPOSE)).join('\n');
export const unknownIds = (code0: string, steps: Set<string>, stations: Set<string>): string[] => ((code: string) => [
  ...STEP_CONTEXT.flatMap(re => [...code.matchAll(re)].map(m => m[1]!)).filter(id => !steps.has(id)).map(id => 'step ' + id),
  ...STATION_CONTEXT.flatMap(re => [...code.matchAll(re)].map(m => m[1]!)).filter(id => !stations.has(id)).map(id => 'station ' + id),
])(without(code0));
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !SKIP.includes(e.name) ? [join(dir, e.name)] : []);
const STEPS = new Set([...order.steps.map(s => s.id), ...NOT_IN_PIPELINE]), STATIONS = new Set(order.stations.map(s => s.id));

describe('ids written in the staff pages exist in pipeline.json', () => {
  it('finds a made-up step and a made-up station', () => {
    expect(unknownIds("step('site-scan', 'done'); { station: 'collect' }; step('doctor', 'done')", STEPS, STATIONS)).toEqual(['step site-scan', 'station collect']);
  });
  it('reads the approval steps from lib-approval-files.mjs', () => {
    expect(NOT_IN_PIPELINE).toContain('approve-plan');
    expect(NOT_IN_PIPELINE).toContain('approve-business');
  });
  it('every literal in the pages and the run-screen fixture is a real id', () => {
    const all = [...files(join(APP, 'src', 'pages', 'staff')), join(APP, 'tests', 'fixtures', 'run-screen.tsx')];
    expect(all.length).toBeGreaterThan(20);
    const bad = all.flatMap(f => unknownIds(readFileSync(f, 'utf8'), STEPS, STATIONS).map(u => f.slice(APP.length + 1).replace(/\\/g, '/') + ': ' + u));
    expect(bad).toEqual([]);
  });
});
