import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { UNREACHABLE } from '../../lib/problems';

// The wrapper of /staff/add/$ws: the board row of that client and its answers decide what the screen shows (the error, the skeleton or the wizard at its first unanswered step).
type Q = { data?: unknown; error?: unknown; isSuccess?: boolean; isLoading?: boolean };
const now = vi.hoisted(() => ({ board: {} as Q, answers: {} as Q, boardWs: [] as unknown[], queries: [] as { queryKey: unknown[]; queryFn: () => unknown }[], read: [] as unknown[] }));
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('../../supabase', () => ({ supabase: {} }));
vi.mock('@tanstack/react-router', () => ({ Link: () => null, useParams: () => ({ ws: 'ws-1' }) }));
vi.mock('../../data', () => ({ useClientBoard: (ws: unknown) => { now.boardWs.push(ws); return now.board; } }));
vi.mock('@tanstack/react-query', () => ({ useQuery: (o: { queryKey: unknown[]; queryFn: () => unknown }) => { now.queries.push(o); return now.answers; } }));
vi.mock('./add-client-answers', () => ({ readAnswers: (ws: unknown) => { now.read.push(ws); return Promise.resolve([]); } }));
import { AddClientResume } from './AddClientResume';
import { titleOf } from './effects.test.kit';

const CLIENT = { id: 'ws-1', name: 'TEST resume client', slug: 'test-resume-client', industry: 'real-estate-agent', site: null };
const given = (question: string) => ({ id: 'a-' + question, question, item: '', value: 'none', source: 'told', step: 'site', confirmed: false });
const html = (board: Q, answers: Q) => { now.board = board; now.answers = answers; return renderToStaticMarkup(createElement(AddClientResume)); };

describe('AddClientResume (/staff/add/$ws)', () => {
  it('reads the board row and the answers of the client in the address, nobody else\'s', () => {
    now.boardWs.length = 0; now.queries.length = 0; now.read.length = 0;
    html({ isLoading: true }, { isLoading: true });
    expect(now.boardWs).toEqual(['ws-1']);
    expect(now.queries[0]!.queryKey).toContain('ws-1');
    void now.queries[0]!.queryFn();
    expect(now.read).toEqual(['ws-1']);
  });
  it('a failed board read, a failed answers read, or a client the board does not have: the unreachable line, no wizard', () => {
    for (const [board, answers] of [[{ error: new Error('x') }, { data: [] }], [{ data: [CLIENT], isSuccess: true }, { error: new Error('x') }], [{ data: [], isSuccess: true }, { data: [] }]] as [Q, Q][]) {
      const out = html(board, answers);
      expect(out).toContain(UNREACHABLE);
      expect(out).not.toContain('Step ');
    }
  });
  it('while either read is going: the skeleton, no wizard and no error', () => {
    for (const [board, answers] of [[{ isLoading: true }, { data: [] }], [{ data: [CLIENT], isSuccess: true }, { isLoading: true }]] as [Q, Q][]) {
      const out = html(board, answers);
      expect(out).not.toContain(UNREACHABLE);
      expect(out).not.toContain('Step ');
    }
  });
  it('a client with its website answered opens at step 3 with the answer under Already given', () => {
    const out = html({ data: [CLIENT], isSuccess: true }, { data: [given('position.site')] });
    expect(out).toContain('Step 3 of 7: Google business profile');
    expect(out).toContain('Already given');
    expect(out).toContain('Has no site');
    expect(out).not.toContain(UNREACHABLE);
  });
  it('a client with no answer opens at the website step, never at the business step that made it', () => {
    expect(html({ data: [CLIENT], isSuccess: true }, { data: [] })).toContain('Step 2 of 7: Website');
  });
  it('the heading shows the name of the client being resumed', () => {
    const out = html({ data: [CLIENT], isSuccess: true }, { data: [] });
    expect(out).toContain('<h1 data-plan="DP-1.7-13">Add a client: TEST resume client</h1>');
  });
  it('the tab title is Add a client', () => {
    now.board = { data: [CLIENT], isSuccess: true }; now.answers = { data: [] };
    expect(titleOf(AddClientResume, {})).toBe('Add a client');
  });
});
