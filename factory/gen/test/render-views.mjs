// Renders the hand-written views the way the build machine will (SEAMS section 7): each section with
// partials['section-KIND'] and the stack [root, section], joined into main, then the layout. Used by the tests and by hand:
//   node factory/gen/test/render-views.mjs --out DIR     writes DIR/a (tokens-a) and DIR/b (tokens-b), pages and assets
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, loadPartials } from '../core/lib/render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CORE_DIR = path.join(here, '..', 'core');
export const VIEWS_DIR = path.join(here, 'views');

export const corePartials = () => loadPartials(path.join(CORE_DIR, 'templates'));

export function loadViews(dir = VIEWS_DIR) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ name: f.slice(0, -5), view: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

export function renderView(view, partials) {
  const root = { site: { preload: [], ...view.site }, page: view.page, menus: view.menus };
  const main = view.sections.map((s) => {
    const name = 'section-' + s.kind;
    if (!(name in partials)) throw new Error('no partial ' + name);
    return render(partials[name], [root, s], partials, name);
  }).join('\n');
  return render(partials.layout, { ...root, main }, partials, 'layout');
}

const copyDir = (from, to) => {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyDir(path.join(from, e.name), path.join(to, e.name));
    else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name));
  }
};

// One site folder: every view as a page, the core assets, the fixture media and one token file as /assets/tokens.css.
export function writeSite({ out, tokens }) {
  const partials = corePartials();
  fs.mkdirSync(out, { recursive: true });
  for (const { view } of loadViews()) {
    const dir = path.join(out, view.page.route.replace(/^\/|\/$/g, ''));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), renderView(view, partials));
  }
  copyDir(path.join(CORE_DIR, 'assets'), path.join(out, 'assets'));
  if (fs.existsSync(path.join(VIEWS_DIR, 'media'))) copyDir(path.join(VIEWS_DIR, 'media'), path.join(out, 'assets', 'media'));
  fs.copyFileSync(path.join(VIEWS_DIR, tokens), path.join(out, 'assets', 'tokens.css'));
  return out;
}

const isMain = (() => {
  try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
})();
if (isMain) {
  const i = process.argv.indexOf('--out');
  if (i < 0 || !process.argv[i + 1]) { console.error('usage: node render-views.mjs --out DIR'); process.exit(2); }
  const out = path.resolve(process.argv[i + 1]);
  writeSite({ out: path.join(out, 'a'), tokens: 'tokens-a.css' });
  writeSite({ out: path.join(out, 'b'), tokens: 'tokens-b.css' });
  console.log('wrote ' + path.join(out, 'a') + ' and ' + path.join(out, 'b'));
}
