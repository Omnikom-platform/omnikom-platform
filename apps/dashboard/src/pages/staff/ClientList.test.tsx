import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import fixture from './__fixtures__/client-board.staging.json';
import { ClientListView, type ClientRow } from './ClientList';
import { client, need } from './parts.test.kit';
import { text, walk } from './tree.test.kit';

const fromFixture = fixture.clients as unknown as ClientRow[];
const many = (n: number): ClientRow[] => Array.from({ length: n }, (_, i) => ({ ...fromFixture[0]!, id: `id-${i}`, slug: `test-client-${i}`, name: `TEST client ${i}` }));
const rowsOf = (tree: ReturnType<typeof ClientListView>) => walk(tree).filter(e => e.props['data-client'] !== undefined);

describe('ClientListView', () => {
  it('draws one row per client of the board answer, and the count is the answer\'s own', () => {
    const tree = ClientListView({ rows: fromFixture });
    expect(rowsOf(tree).map(r => r.props['data-client'])).toEqual(fromFixture.map(c => c.id));
    expect(text(tree)).toContain(`${fromFixture.length} ${fromFixture.length === 1 ? 'client' : 'clients'}`);
    expect(text(tree)).toContain(client.name);
  });
  it('seeded fault: the client list hides a client (three clients in, three rows out, none dropped)', () => {
    const list = many(3);
    const tree = ClientListView({ rows: list });
    expect(rowsOf(tree)).toHaveLength(3);
    expect(text(tree)).toContain('3 clients');
    for (const c of list) expect(text(tree)).toContain(c.name);
  });
  it('a client with no site says so; a client with a site shows the site state', () => {
    const [a, b] = many(2);
    const tree = ClientListView({ rows: [{ ...need(a, 'a'), site: null }, { ...need(b, 'b'), site: { domain: null, state: 'preview' } }] });
    const [ra, rb] = rowsOf(tree);
    expect(text(need(ra, 'row a'))).toContain('No site yet');
    expect(text(need(rb, 'row b'))).toContain('preview');
  });
  it('each row links to its parts screen with the client id; the page links to Add a client', () => {
    const tree = ClientListView({ rows: many(2) });
    const links = walk(tree).filter(e => typeof e.props.to === 'string');
    expect(links.filter(l => l.props.to === '/staff/parts/$ws').map(l => (l.props.params as { ws: string }).ws)).toEqual(['id-0', 'id-1']);
    expect(links.some(l => l.props.to === '/staff/add' && text(l) === 'Add a client')).toBe(true);
  });
  it('each row links to the client\'s dashboard at /w/<slug>/leads, named for the client, beside Parts', () => {
    const list = many(2);
    const tree = ClientListView({ rows: list });
    const rows = rowsOf(tree);
    list.forEach((c, i) => {
      const links = walk(need(rows[i], 'row')).filter(e => typeof e.props.to === 'string');
      const dash = links.filter(l => l.props.to === '/w/$ws/leads');
      expect(dash).toHaveLength(1);
      expect((dash[0]!.props.params as { ws: string }).ws).toBe(c.slug);
      expect(dash[0]!.props['aria-label']).toBe(`Open ${c.name}'s dashboard`);
      expect(text(dash[0]!)).toBe('Dashboard');
      expect(links.some(l => l.props.to === '/staff/parts/$ws')).toBe(true);
    });
  });
  it('seeded fault: a row links by id or to another client\'s slug (the link must carry its own slug, never the id)', () => {
    const list = many(3);
    const rows = rowsOf(ClientListView({ rows: list }));
    const wsOf = (r: ReturnType<typeof rowsOf>[number]) => walk(r).filter(e => e.props.to === '/w/$ws/leads').map(e => (e.props.params as { ws: string }).ws);
    expect(rows.map(wsOf)).toEqual(list.map(c => [c.slug]));
    for (const c of list) expect(c.slug).not.toBe(c.id);
    for (const r of rows) expect(wsOf(r)[0]).not.toMatch(/^id-/);
  });
  it('with no client: the empty words, and still the way to add one', () => {
    const tree = ClientListView({ rows: [] });
    expect(rowsOf(tree)).toHaveLength(0);
    expect(text(tree)).toContain('No clients yet.');
    expect(text(tree)).toContain('Add a client');
  });
});

import { ClientList } from './ClientList';
import { titleOf } from './effects.test.kit';
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('../../data', () => ({ useClientBoard: () => ({ data: [], isLoading: false, error: null }) }));
vi.mock('@tanstack/react-router', () => ({ Link: () => null }));
describe('the tab title (STAFF-WORDS)', () => {
  it('the clients screen is titled Clients', () => { expect(titleOf(ClientList, {})).toBe('Clients'); });
});
