import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';

vi.mock('../../supabase', () => ({ supabase: {} }));
// the router's Link as a plain anchor: href = the route with its params filled in
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, params, children }: { to: string; params?: Record<string, string>; children?: ReactNode }) =>
    <a href={to.replace(/\$(\w+)/g, (_m, k: string) => params?.[k] ?? '')}>{children}</a>,
  useParams: () => ({}),
}));

import { StepReview } from './steps/StepReview';
import { PartsHead } from './Parts';

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(m => m[1]);

describe('RUN-LINKS: the run links carry the client', () => {
  it('the Review step of the add form links to the run of the client it just made', () => {
    const html = renderToStaticMarkup(<StepReview api={{} as never} ws="ws-made-1" name="TEST Co" industry="plumber" answers={[]} onAnswer={() => {}} />);
    expect(hrefs(html)).toContain('/staff/run/ws-made-1');
    expect(hrefs(html)).not.toContain('/staff/run/');
    expect(hrefs(html)).not.toContain('/staff/run');
  });
  it('the parts screen links to the run of the board client', () => {
    const html = renderToStaticMarkup(<PartsHead ws="ws-board-2" name="TEST Co" />);
    expect(hrefs(html)).toContain('/staff/run/ws-board-2');
    expect(html).toContain('Go to the run');
  });
});
