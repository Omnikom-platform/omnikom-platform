import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as real from './client-tabs';

// STAFF-SCREENS-BOARD-LAYOUT, hand-over A: the tabs of the client page. The contract for the code (hand-over B): client-tabs.ts exports
//   clientTabs(ws)       -> [{ id, label, to, params: { ws } }] for Data, Parts, Run, in that order
//   activeTab(pathname)  -> 'data' | 'parts' | 'run' | null
// The old routes stay as they are; the only new route is the client page (client/$ws). router.tsx is read as text, as parts-view.test.ts reads its sources.
const router = readFileSync(resolve(__dirname, '../../router.tsx'), 'utf8');

describe('clientTabs', () => {
  it('are Data, Parts and Run, in that order, each aimed at its own route with the client', () => {
    const t = real.clientTabs('w1');
    expect(t.map(x => x.label)).toEqual(['Data', 'Parts', 'Run']);
    expect(t.map(x => x.to)).toEqual(['/staff/client/$ws', '/staff/parts/$ws', '/staff/run/$ws']);
    expect(t.every(x => x.params.ws === 'w1')).toBe(true);
  });
  it('the labels are sentence case and have no full stop', () => {
    for (const x of real.clientTabs('w1')) { expect(x.label).toMatch(/^[A-Z][a-z]+$/); }
  });
  it('the active tab follows the path', () => {
    expect(real.activeTab('/staff/client/w1')).toBe('data');
    expect(real.activeTab('/staff/parts/w1')).toBe('parts');
    expect(real.activeTab('/staff/run/w1')).toBe('run');
    expect(real.activeTab('/staff')).toBeNull();
    expect(real.activeTab('/staff/add')).toBeNull();
  });
});

describe('the staff routes', () => {
  it('the client page is a route of the staff tool', () => {
    expect(router).toMatch(/path: 'client\/\$ws'/);
  });
  it('the old routes still answer', () => {
    for (const p of ["path: 'add'", "path: 'run/$ws'", "path: 'parts/$ws'"]) expect(router).toContain(p);
    expect(router).toMatch(/staffIndexRoute = createRoute\(\{ getParentRoute: \(\) => staffRoute, path: '\/'/);
  });
  it('the staff tool has six children: the list, add, add for a client that exists, the run, the client page and the parts', () => {
    expect((router.match(/getParentRoute: \(\) => staffRoute\b/g) ?? []).length).toBe(6);
  });
});
