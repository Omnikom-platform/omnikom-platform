import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Legal } from './Legal';

describe('Legal (OMNI-LEGAL-PAGES)', () => {
  it('renders the privacy draft with its age line and the terms draft with its DMCA section', () => {
    const p = renderToStaticMarkup(<Legal page="privacy" />);
    expect(p).toContain('<h1>Privacy policy</h1>');
    expect(p).toMatch(/under 13[\s\S]*knowingly|knowingly[\s\S]*under 13/);
    expect(renderToStaticMarkup(<Legal page="terms" />)).toContain('Copyright complaints (DMCA)');
  });
});
