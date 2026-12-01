import privacy from '../../legal/privacy-policy.md?raw';
import terms from '../../legal/terms-of-use.md?raw';
import { legalHtml } from '../lib/legalMarkdown';

const PAGES = { privacy, terms };

/** The public privacy and terms pages: the site-legal drafts as they are, markers and draft label included. The build writes the same markup into dist/<page>/index.html. */
export function Legal({ page }: { page: keyof typeof PAGES }) {
  return <main className="legal" dangerouslySetInnerHTML={{ __html: legalHtml(PAGES[page]) }} />;
}
