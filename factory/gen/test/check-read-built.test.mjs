// read-built.mjs reads ANY built static site folder and writes truth.json (SEAMS section 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const READ = join(HERE, '..', 'check', 'read-built.mjs');

export function writeSite(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  return root;
}
const page = (title, body = '', head = '') => '<!doctype html><html><head><title>' + title + '</title>' + head + '</head><body>' + body + '</body></html>';
const CSS = ':root { --bg: #f6f3ee; --ink: #1c2a33; --accent: #0f6b6e; --font-display: "Fraunces", serif; --font-text: Inter, sans-serif; --radius: 6px; }\n' +
  'body { color: #1c2a33; background: #f6f3ee; font-family: Inter, sans-serif; }\n.a { color: #0f6b6e; } .b { color: #0f6b6e; } h1 { font-family: "Fraunces", serif; color: #1c2a33; }\n';
const HOME = page('Home',
  '<header><a class="logo" href="/">Logo</a><nav><ul>' +
  '<li><a href="/buy/">Buy</a><ul><li><a href="/buy/dublin/">Dublin</a></li><li><a href="/buy/salem/">Salem &amp; Co</a></li></ul></li>' +
  '<li><a href="/sell/">Sell</a></li><li><a href="/about/">About</a></li></ul></nav></header>' +
  '<main><h1>Hi</h1></main>' +
  '<footer><ul><li><a href="/privacy/">Privacy</a></li><li><a href="/terms/">Terms</a></li></ul><p>Powered by <a href="https://omnikom.io/">Omnikom</a></p></footer>',
  '<link rel="stylesheet" href="/assets/site.css">');

function siteBuy(root) {
  const files = { 'index.html': HOME, 'assets/site.css': CSS, '404.html': page('404'), 'about/index.html': page('About'), 'sell/index.html': page('Sell'),
    'buy/index.html': page('Buy'), 'privacy/index.html': page('P'), 'terms/index.html': page('T') };
  for (const c of ['dublin', 'salem', 'port-wren', 'alder-bay']) files['buy/' + c + '/index.html'] = page(c);
  return writeSite(root, files);
}
function siteSuffix(root) {
  const files = { 'index.html': HOME, 'assets/site.css': CSS, 'about/index.html': page('About'), 'contact/index.html': page('C'), 'buy/index.html': page('Buy') };
  for (const c of ['portland', 'salem', 'bend', 'lake-oswego']) files['homes-for-sale-in-' + c + '-or/index.html'] = page(c);
  return writeSite(root, files);
}
const read = (site, out) => spawnSync(process.execPath, [READ, '--site', site, '--out', out], { encoding: 'utf8', timeout: 30000 });
const tmp = (n) => mkdtempSync(join(tmpdir(), 'rb-' + n + '-'));

test('routes: folder paths with a trailing slash, other .html files as they are', () => {
  const site = siteBuy(join(tmp('a'), 'site'));
  const out = join(tmp('a2'), 'truth.json');
  const r = read(site, out);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.ok(t.routes.includes('/') && t.routes.includes('/buy/') && t.routes.includes('/buy/port-wren/') && t.routes.includes('/404.html'));
  assert.ok(!t.routes.some((x) => x.includes('index.html') || x.includes('assets')));
  assert.equal(t.pageCount, 11);
  assert.equal(t.routes.length, 11);
});

test('families: /buy/{x}/ with 4 siblings; the single top-level pages are not a family', () => {
  const out = join(tmp('b'), 'truth.json');
  read(siteBuy(join(tmp('b0'), 'site')), out);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.families, [{ pattern: '/buy/{x}/', count: 4, members: ['alder-bay', 'dublin', 'port-wren', 'salem'] }]);
});

test('families: a shared prefix and suffix around one changing word (/homes-for-sale-in-{x}-or/)', () => {
  const out = join(tmp('c'), 'truth.json');
  read(siteSuffix(join(tmp('c0'), 'site')), out);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.families, [{ pattern: '/homes-for-sale-in-{x}-or/', count: 4, members: ['bend', 'lake-oswego', 'portland', 'salem'] }]);
});

test('families: a shared prefix only (/homes-for-sale-in-{x}/) and a shared suffix only (/{x}-real-estate/)', () => {
  const files = { 'index.html': HOME, 'about/index.html': page('About') };
  for (const c of ['portland', 'salem', 'lake-oswego']) files['homes-for-sale-in-' + c + '/index.html'] = page(c);
  for (const c of ['bend', 'hood-river', 'astoria']) files[c + '-real-estate/index.html'] = page(c);
  const out = join(tmp('p'), 'truth.json');
  read(writeSite(join(tmp('p0'), 'site'), files), out);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.families, [
    { pattern: '/homes-for-sale-in-{x}/', count: 3, members: ['lake-oswego', 'portland', 'salem'] },
    { pattern: '/{x}-real-estate/', count: 3, members: ['astoria', 'bend', 'hood-river'] },
  ]);
});

test('two siblings are not a family', () => {
  const site = writeSite(join(tmp('d'), 'site'), { 'index.html': HOME, 'x/a/index.html': page('a'), 'x/b/index.html': page('b') });
  const out = join(tmp('d2'), 'truth.json');
  read(site, out);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')).families, []);
});

test('menus: header is the first nav inside header, nested lists become children; footer links read too', () => {
  const out = join(tmp('e'), 'truth.json');
  read(siteBuy(join(tmp('e0'), 'site')), out);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.menus.header, [
    { label: 'Buy', href: '/buy/', children: [{ label: 'Dublin', href: '/buy/dublin/', children: [] }, { label: 'Salem & Co', href: '/buy/salem/', children: [] }] },
    { label: 'Sell', href: '/sell/', children: [] },
    { label: 'About', href: '/about/', children: [] },
  ]);
  const foot = t.menus.footer.map((x) => x.label + '|' + x.href);
  assert.deepEqual(foot, ['Privacy|/privacy/', 'Terms|/terms/', 'Omnikom|https://omnikom.io/']);
});

test('tokens: :root colours and font families, most used values of the first stylesheet', () => {
  const out = join(tmp('f'), 'truth.json');
  read(siteBuy(join(tmp('f0'), 'site')), out);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  for (const c of ['#f6f3ee', '#1c2a33', '#0f6b6e']) assert.ok(t.tokens.colors.includes(c), c);
  assert.ok(t.tokens.fonts.includes('Fraunces') && t.tokens.fonts.includes('Inter'), JSON.stringify(t.tokens.fonts));
  assert.ok(!t.tokens.fonts.includes('serif'));
});

test('a site with no header or footer gives empty menus and still reads', () => {
  const site = writeSite(join(tmp('g'), 'site'), { 'index.html': page('bare'), 'a/index.html': page('a') });
  const out = join(tmp('g2'), 'truth.json');
  const r = read(site, out);
  assert.equal(r.status, 0, r.stderr);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.menus, { header: [], footer: [] });
  assert.deepEqual(t.tokens, { colors: [], fonts: [] });
  assert.deepEqual(t.routes, ['/', '/a/']);
});

test('usage: missing args exit 2; a missing folder exits 1 with one line', () => {
  assert.equal(spawnSync(process.execPath, [READ], { encoding: 'utf8', timeout: 30000 }).status, 2);
  const r = read(join(tmp('h'), 'nope'), join(tmp('h2'), 't.json'));
  assert.equal(r.status, 1);
  assert.equal((r.stdout + r.stderr).trim().split('\n').length, 1);
});

// ---- CHECK-FIX: a mega menu reads right
const MEGA = join(HERE, 'fixtures', 'check-mega');
test('mega menu: the panel links are the top item\'s children; label first, description kept apart as note; the panel CTA is not a menu item', () => {
  const out = join(tmp('mega'), 'truth.json');
  const r = read(MEGA, out);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const t = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(t.menus.header, [
    { label: 'Buy', href: 'buy/', children: [
      { label: 'Buyer guide', href: 'buy/guide/', children: [], note: 'Ten steps, search to keys' },
      { label: 'First-time buyers', href: 'buy/first-time/', children: [], note: 'Help with the first costs' },
      { label: 'Payment calculator', href: 'buy/calculator/', children: [], note: 'Estimate a monthly payment' },
    ] },
    { label: 'Sell', href: 'sell/', children: [] },
  ]);
});

test('truth.json names the site\'s own host from the home page canonical link (no www); a page without one has no host key', () => {
  const out = join(tmp('host'), 'truth.json');
  read(MEGA, out);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).host, 'marlow-finch.example');
  const out2 = join(tmp('host2'), 'truth.json');
  read(writeSite(join(tmp('host3'), 'site'), { 'index.html': page('bare') }), out2);
  assert.ok(!('host' in JSON.parse(readFileSync(out2, 'utf8'))));
});
