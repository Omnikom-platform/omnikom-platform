import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Children, isValidElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../supabase', () => ({ supabase: {} }));
import fixture from './__fixtures__/client-board.staging.json';
import { ClientListView, type ClientRow } from './ClientList';
import { ADD_QUESTIONS, firstOpenStep } from './AddClient.model';
import { client, need } from './parts.test.kit';
import { text, walk } from './tree.test.kit';

const fromFixture = fixture.clients as unknown as ClientRow[];
const many = (n: number): ClientRow[] => Array.from({ length: n }, (_, i) => ({ ...fromFixture[0]!, id: `id-${i}`, slug: `test-client-${i}`, name: `TEST client ${i}` }));
const rowsOf = (tree: ReturnType<typeof ClientListView>) => walk(tree).filter(e => e.props['data-client'] !== undefined);
const ROW_CSS = readFileSync(resolve(import.meta.dirname, 'Staff.module.css'), 'utf8');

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
  it('the industry is words a person reads: the typed trade as typed, a file by its name in words, "Other trade" for general, default and editorial-media, never the raw word', () => {
    const industries = ['general', 'default', 'editorial-media', 'Chimney sweep', 'insurance-agency'];
    const shown = rowsOf(ClientListView({ rows: many(5).map((c, i) => ({ ...c, industry: industries[i]! })) })).map(text);
    for (const [i, raw] of ['general', 'default', 'editorial-media'].entries()) {
      expect(shown[i]).toContain('Other trade');
      expect(shown[i]).not.toContain(raw);
    }
    expect(shown[3]).toContain('Chimney sweep');
    expect(shown[4]).toContain('Insurance agency');
    expect(shown[4]).not.toContain('insurance-agency');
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
  it('a row holds one box per column of its grid, so no link shares a cell with another at 390 or wraps under the name at 1440 (measured: Finish adding, Parts and Dashboard drawn on one spot at 390)', () => {
    const cols = (/\.row \{[^}]*grid-template-columns: ([^;]+);/.exec(ROW_CSS)?.[1] ?? '').split(/\s+(?![^(]*\))/).length;
    expect(cols).toBe(4);
    const [a] = many(1);
    for (const r of rowsOf(ClientListView({ rows: [{ ...need(a, 'a'), answers: { count: 1 } }] }))) {
      expect(Children.toArray(r.props.children as never).filter(isValidElement)).toHaveLength(cols);
    }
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
  it('the Finish adding link follows the board\'s next_question: shown when it names a question, hidden when null, whatever the count of answers', () => {
    const [a, b, c] = many(3);
    const tree = ClientListView({ rows: [{ ...need(a, 'a'), answers: { count: 32 }, next_question: 'position.reach' }, { ...need(b, 'b'), answers: { count: 1 }, next_question: null }, { ...need(c, 'c'), answers: { count: 12 }, next_question: null }] });
    const links = walk(tree).filter(e => e.props.to === '/staff/add/$ws');
    expect(links.map(l => (l.props.params as { ws: string }).ws)).toEqual(['id-0']);
    expect(text(need(links[0], 'link'))).toBe('Finish adding');
  });
  it('the count rule is gone: no ANSWERS_NEEDED in the model or the list', () => {
    const dir = import.meta.dirname;
    for (const f of ['AddClient.model.ts', 'ClientList.tsx']) expect(readFileSync(resolve(dir, f), 'utf8')).not.toContain('ANSWERS_NEEDED');
  });
  it('the add\'s question list in migration 69 is the wizard\'s: the site, profile, reach, place, then the intake questions', () => {
    const sql = readFileSync(resolve(import.meta.dirname, '../../../../../supabase/migrations/20261209000069_finish_link.sql'), 'utf8');
    const m = /private\.add_questions\(\) returns text\[\][^]*?select array\[([^\]]*)\]/.exec(sql);
    expect(m, 'the list is in migration 69').not.toBeNull();
    expect([...(m![1] ?? '').matchAll(/'([^']+)'/g)].map(x => x[1])).toEqual(ADD_QUESTIONS);
  });
  it('firstOpenStep walks the same list: the step of the first question not answered', () => {
    const stepOf = (q: string) => (q === 'position.site' ? 1 : q === 'position.profile' ? 2 : q === 'position.reach' ? 3 : q === 'position.place' ? 4 : 5);
    ADD_QUESTIONS.forEach((q, i) => expect(firstOpenStep(ADD_QUESTIONS.slice(0, i).map(question => ({ question })))).toBe(stepOf(q)));
    expect(firstOpenStep(ADD_QUESTIONS.map(question => ({ question })))).toBe(6);
  });
});
