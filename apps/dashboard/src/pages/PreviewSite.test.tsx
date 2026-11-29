// LOOK3: the Preview site button is a direct item of the site header row; its note sits in its own block below and never sets the button's height.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PreviewSite } from './PreviewSite';

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('../api', () => ({ startPreview: async () => ({ dispatched: true }) }));
vi.mock('../data', () => ({ usePreviewJob: () => ({ data: null }) }));
vi.mock('../workspace-context', () => ({ useWorkspaceValue: () => ({ workspace: { id: 'w1' } }) }));
vi.mock('../site-context', () => ({ useSiteValue: () => ({ contract: { collections: {} }, rows: [] }) }));

const html = renderToStaticMarkup(<PreviewSite site={{ id: 's1', preview_host: 'p.example', domain: null, state: 'live', deploy_target: 'x' }} />);

describe('Preview site in the site header (LOOK3)', () => {
  it('the button is not in one column with its note', () => {
    const noteAt = html.indexOf('data-part="preview-note"');
    expect(noteAt).toBeGreaterThan(-1);
    expect(html.indexOf('</button>')).toBeLessThan(noteAt);
    expect(html).toMatch(/<\/button><div[^>]*data-part="preview-note"[^>]*><p role="status"/);
  });
});
