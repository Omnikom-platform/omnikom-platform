// STAFF-LANDING: a staff login always lands on /staff; the landing waits for both reads (members, staff). Not staff: today's rule.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Workspaces, landingOf } from './Workspaces';

type MemRead = Parameters<typeof landingOf>[0];
type AalRead = Parameters<typeof landingOf>[1];
const h = vi.hoisted(() => ({ mem: {} as unknown, aal: {} as unknown, effects: [] as Array<() => void>, nav: [] as unknown[] }));

vi.mock('react', async orig => ({ ...(await orig<typeof import('react')>()), useEffect: (f: () => void) => { h.effects.push(f); } }));
vi.mock('../data', () => ({ useMemberships: () => h.mem, useStaffAal: () => h.aal }));
vi.mock('../supabase', () => ({ supabase: { auth: { signOut: async () => ({}) } } }));
vi.mock('./SignOutButton', () => ({ SignOutButton: () => null }));
vi.mock('../auth', () => ({ useSession: () => ({ session: { user: { id: 'u-1' } } }) }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children?: ReactNode }) => <a>{children}</a>,
  useNavigate: () => (o: unknown) => { h.nav.push(o); },
}));

const biz = (n: number) => ({ role: 'owner', workspace: { id: 'w' + n, slug: 'b' + n, name: 'Business ' + n } });
const memOf = (n: number): MemRead => ({ data: Array.from({ length: n }, (_, i) => biz(i + 1)), error: null, isLoading: false });
const memLoading: MemRead = { isLoading: true };
const memError: MemRead = { error: new Error('x'), isLoading: false };
const aalOf = (isStaff: boolean, level: string | null): AalRead => ({ data: { isStaff, level }, error: null, isLoading: false });
const aalLoading: AalRead = { isLoading: true };
const aalError: AalRead = { error: new Error('x'), isLoading: false };

// Render, then run the effects of that render (renderToStaticMarkup runs none).
const show = (mem: MemRead, aal: AalRead) => {
  h.mem = mem; h.aal = aal; h.effects.length = 0;
  const html = renderToStaticMarkup(<Workspaces />);
  for (const f of [...h.effects]) f();
  return html;
};
const targets = () => h.nav.map(o => (o as { to: string }).to);
beforeEach(() => { h.nav.length = 0; vi.stubGlobal('document', { title: '' }); });

describe('landingOf', () => {
  it('waits while either read is loading', () => {
    expect(landingOf(memOf(1), aalLoading)).toBe('wait');
    expect(landingOf(memLoading, aalOf(true, 'aal1'))).toBe('wait');
  });
  it('a staff login always gets /staff, at any level and any business count', () => {
    expect(landingOf(memOf(1), aalOf(true, 'aal1'))).toBe('/staff');
    expect(landingOf(memOf(1), aalOf(true, 'aal2'))).toBe('/staff');
    expect(landingOf(memOf(0), aalOf(true, 'aal2'))).toBe('/staff');
    expect(landingOf(memOf(2), aalOf(true, 'aal2'))).toBe('/staff');
  });
  it('a login that is not staff keeps today: one business = its slug, none or two = null', () => {
    expect(landingOf(memOf(1), aalOf(false, 'aal1'))).toEqual({ ws: 'b1' });
    expect(landingOf(memOf(0), aalOf(false, 'aal1'))).toBeNull();
    expect(landingOf(memOf(2), aalOf(false, 'aal1'))).toBeNull();
  });
  it('fails closed: a failed read never gives a slug', () => {
    expect(landingOf(memOf(1), aalError)).not.toEqual({ ws: 'b1' });
    expect(landingOf(memError, aalOf(false, null))).not.toEqual({ ws: 'b1' });
  });
});

describe('the landing page', () => {
  it('members back first with one business, staff read later: ends on /staff, never on leads', () => {
    show(memOf(1), aalLoading);
    expect(targets()).not.toContain('/w/$ws/leads');
    show(memOf(1), aalOf(true, 'aal1'));
    expect(targets()).toContain('/staff');
    expect(targets()).not.toContain('/w/$ws/leads');
  });
  it('a login that is not staff, with none or two businesses, sees no staff word and no staff route', () => {
    for (const n of [0, 2]) {
      const html = show(memOf(n), aalOf(false, 'aal1'));
      expect(html).not.toMatch(/staff/i);
    }
    expect(targets()).not.toContain('/staff');
  });
});
