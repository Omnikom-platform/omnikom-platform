import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import fixture from './__fixtures__/client-board.staging.json';
import { partsCalls } from './parts-calls';
import { client } from './parts.test.kit';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORDS as EW } from './entries-view';

/** what the mocked useClientData answers (the page reads the client record through it) */
const entriesNow = vi.hoisted(() => ({ v: { data: undefined, isLoading: true, isError: false } as { data: undefined; isLoading: boolean; isError: boolean } }));

const DATA_TS = readFileSync(resolve(import.meta.dirname, '..', '..', 'data.ts'), 'utf8');
/** The keys of a type literal in data.ts: the top level of the braces, nested literals read by their own name. */
function typeKeys(name: string): { top: string[]; part: string[] } {
  const m = new RegExp(`export type ${name} = \\{([\\s\\S]*?)\\n\\};`).exec(DATA_TS);
  if (!m) throw new Error(`type ${name} not found in data.ts`);
  const body = m[1]!;
  const partMatch = /parts: \{([^}]*)\}\[\]/.exec(body);
  let flat = body;
  while (/\{[^{}]*\}/.test(flat)) flat = flat.replace(/\{[^{}]*\}/g, '');
  return { top: [...flat.matchAll(/(\w+)\??:/g)].map(k => k[1]!), part: [...(partMatch?.[1] ?? '').matchAll(/(\w+)\??:/g)].map(k => k[1]!) };
}

describe('the staff board types match the real answer', () => {
  it('the keys of a client in the staging answer equal the keys of ClientBoardRow in data.ts', () => {
    expect(Object.keys(client).sort()).toEqual(typeKeys('ClientBoardRow').top.sort());
  });
  it('the keys of a part in the staging answer equal the keys of a ClientBoardRow part', () => {
    const first = client.parts[0];
    expect(Object.keys(first ?? {}).sort()).toEqual(typeKeys('ClientBoardRow').part.sort());
  });
});

describe('partsCalls', () => {
  it('set_part goes to staff-beta with the workspace, the part, the mode and the reason', async () => {
    const send = vi.fn(async () => null);
    await partsCalls('ws-1', send).setPart('speed', 'off', 'TEST reason here');
    expect(send).toHaveBeenCalledWith('set_part', { workspace: 'ws-1', part: 'speed', mode: 'off', reason: 'TEST reason here' });
  });
  it('apply_plan goes once, with the workspace and the whole list', async () => {
    const send = vi.fn(async () => null);
    const list = [{ part: 'speed', mode: 'on' as const }];
    await partsCalls('ws-1', send).applyPlan(list);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('apply_plan', { workspace: 'ws-1', parts: list });
  });
  it('Apply sends replan with no list', async () => {
    const send = vi.fn(async (_action: string, _args: Record<string, unknown>) => null);
    await partsCalls('ws-1', send).replan();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('replan', { workspace: 'ws-1' });
    expect(Object.keys(send.mock.calls[0]![1] as object)).not.toContain('parts');
  });
  it('a refused call is the caller\'s error, never swallowed', async () => {
    const send = vi.fn(async () => { throw new Error('404'); });
    await expect(partsCalls('ws-1', send).setPart('speed', 'on', 'TEST reason here')).rejects.toThrow('404');
    expect(fixture.clients.length).toBeGreaterThan(0);
  });
});

describe('partsCalls queueRun', () => {
  it('queue_run goes once with the workspace and the kind', async () => {
    const send = vi.fn(async () => null);
    await partsCalls('ws-1', send).queueRun('missing');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('queue_run', { workspace: 'ws-1', kind: 'missing' });
    expect(Object.keys((send.mock.calls[0] as unknown[])[1] as object)).not.toContain('family');
  });
  it('queue_run with a family sends the family beside the kind (GATHER-PER-FAMILY)', async () => {
    const send = vi.fn(async () => null);
    await (partsCalls('ws-1', send).queueRun as (k: 'missing', f?: string) => Promise<unknown>)('missing', 'speed');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('queue_run', { workspace: 'ws-1', kind: 'missing', family: 'speed' });
  });
});

import { Parts } from './Parts';
import { titleOf } from './effects.test.kit';
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('../../supabase', () => ({ supabase: {} }));
vi.mock('../../data', async orig => ({ ...(await orig<object>()), useClientBoard: () => ({ data: [{ ...client, name: 'TEST title client' }], isLoading: false, error: null }), useClientData: () => entriesNow.v }));
vi.mock('@tanstack/react-router', () => ({ Link: () => null, useParams: () => ({ ws: 'ws-1' }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries() {} }) }));
describe('the client record lives on the client page, not on the parts page (STAFF-SCREENS-BOARD-LAYOUT)', () => {
  it('the parts page does not read the client record: a failed read shows nothing of it', () => {
    entriesNow.v = { data: undefined, isLoading: false, isError: true };
    expect(renderToStaticMarkup(createElement(Parts, {}))).not.toContain(EW.unreadable);
    entriesNow.v = { data: { client: null, rows: [], golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] } as never, isLoading: false, isError: false };
    expect(renderToStaticMarkup(createElement(Parts, {}))).not.toContain(EW.heading);
  });
});
describe('the tab title (STAFF-WORDS)', () => {
  it('the parts screen is titled with the client name from the board, then parts', () => { expect(titleOf(Parts, {})).toBe('TEST title client: parts'); });
});
