// The build writes /privacy and /terms as real pages: a copy of the built shell (dist/index.html, same script and stylesheet) with the draft's text inside #root,
// so the page reads without a script, the audit's launch checks (PRV-045, PRV-046) can read it, and the app still takes over in the browser (src/pages/Legal.tsx).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { legalHtml } from '../src/lib/legalMarkdown.ts';

const LEGAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'legal');
const PAGES = [['privacy', 'privacy-policy.md'], ['terms', 'terms-of-use.md']];

export function writeLegalPages(dist, legal = LEGAL) {
  const shell = readFileSync(join(dist, 'index.html'), 'utf8');
  if (!shell.includes('<div id="root"></div>') || !shell.includes('<title></title>')) throw new Error('legal pages: dist/index.html has no empty #root or title to fill');
  for (const [route, file] of PAGES) {
    const html = legalHtml(readFileSync(join(legal, file), 'utf8'));
    const title = /<h1>(.*?)<\/h1>/.exec(html)?.[1] ?? route;
    mkdirSync(join(dist, route), { recursive: true });
    writeFileSync(join(dist, route, 'index.html'), shell.replace('<title></title>', () => '<title>' + title + '</title>').replace('<div id="root"></div>', () => '<div id="root"><main class="legal">' + html + '</main></div>'));
  }
}

export const legalPages = () => {
  let out = 'dist';
  return { name: 'legal-pages', apply: 'build', configResolved: (c) => { out = resolve(c.root, c.build.outDir); }, closeBundle: () => writeLegalPages(out) };
};
