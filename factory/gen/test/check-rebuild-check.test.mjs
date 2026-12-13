// rebuild-check.mjs: a built folder against truth.json (routes, families, header menu, footer links).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const READ = join(HERE, '..', 'check', 'read-built.mjs');
const CHECK = join(HERE, '..', 'check', 'rebuild-check.mjs');

const tmp = (n) => mkdtempSync(join(tmpdir(), 'rc-' + n + '-'));
function writeSite(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  return root;
}
const page = (title, body = '') => '<!doctype html><html><head><title>' + title + '</title></head><body>' + body + '</body></html>';
function home(headerLabel = 'Buy') {
  return page('Home',
    '<header><nav><ul><li><a href="/buy/">' + headerLabel + '</a></li><li><a href="/about/">About</a></li></ul></nav></header>' +
    '<footer><a href="/privacy/">Privacy</a> <a href="/terms/">Terms</a></footer>');
}
function files({ omit = [], label = 'Buy', extra = [], blogPosts = 0 } = {}) {
  const f = { 'index.html': home(label), 'about/index.html': page('About'), 'buy/index.html': page('Buy'), 'privacy/index.html': page('P'), 'terms/index.html': page('T') };
  for (const c of ['dublin', 'salem', 'bend', 'reno']) f['buy/' + c + '/index.html'] = page(c);
  for (let i = 0; i < blogPosts; i++) f['blog/post-' + i + '/index.html'] = page('post');
  for (const e of extra) f[e] = page('extra');
  for (const o of omit) delete f[o];
  return f;
}
const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 30000 });
function truthOf(site) {
  const out = join(tmp('t'), 'truth.json');
  const r = run(READ, ['--site', site, '--out', out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return out;
}
const check = (truth, built, extra = []) => run(CHECK, ['--truth', truth, '--built', built, ...extra]);

const base = writeSite(join(tmp('base'), 'site'), files());
const truth = truthOf(base);

test('a match: exit 0 and REBUILD MATCH n of m routes', () => {
  const built = writeSite(join(tmp('m'), 'out'), files());
  const r = check(truth, built);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /REBUILD MATCH 9 of 9 routes/);
});

test('a missing route is listed and fails', () => {
  const built = writeSite(join(tmp('x'), 'out'), files({ omit: ['about/index.html'] }));
  const r = check(truth, built);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /MISSING route \/about\//);
  assert.match(r.stdout, /REBUILD MATCH 8 of 9 routes/);
});

test('an extra route is listed and fails', () => {
  const built = writeSite(join(tmp('y'), 'out'), files({ extra: ['sell/index.html'] }));
  const r = check(truth, built);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /EXTRA route \/sell\//);
});

test('a family with a member gone is reported by its member', () => {
  const built = writeSite(join(tmp('z'), 'out'), files({ omit: ['buy/bend/index.html'] }));
  const r = check(truth, built);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAMILY \/buy\/\{x\}\/.*bend/);
});

test('a changed header menu label is reported and fails', () => {
  const built = writeSite(join(tmp('l'), 'out'), files({ label: 'Purchase' }));
  const r = check(truth, built);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /HEADER.*Buy.*Purchase/);
});

test('footer links compare as a set (order is free), a changed href fails', () => {
  const f = files();
  f['index.html'] = home().replace('<a href="/privacy/">Privacy</a> <a href="/terms/">Terms</a>', '<a href="/terms/">Terms</a> <a href="/privacy/">Privacy</a>');
  const reordered = writeSite(join(tmp('fo'), 'out'), f);
  assert.equal(check(truth, reordered).status, 0);
  const g = files();
  g['index.html'] = home().replace('href="/terms/"', 'href="/tos/"');
  const changed = writeSite(join(tmp('fc'), 'out'), g);
  const r = check(truth, changed);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FOOTER/);
});

test('a footer link that is gone fails', () => {
  const g = files();
  g['index.html'] = home().replace(' <a href="/terms/">Terms</a>', '');
  const r = check(truth, writeSite(join(tmp('fg'), 'out'), g));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FOOTER link missing: Terms/);
});

test('an extra footer link fails', () => {
  const g = files();
  g['index.html'] = home().replace('</footer>', ' <a href="/sitemap/">Sitemap</a></footer>');
  const r = check(truth, writeSite(join(tmp('fe'), 'out'), g));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FOOTER link extra: Sitemap/);
});

test('--ignore-collections: blog posts that differ do not fail the check', () => {
  const t = truthOf(writeSite(join(tmp('cb'), 'site'), files({ blogPosts: 4 })));
  const built = writeSite(join(tmp('cb2'), 'out'), files({ blogPosts: 1 }));
  assert.equal(check(t, built).status, 1);
  const r = check(t, built, ['--ignore-collections']);
  assert.equal(r.status, 0, r.stdout);
});

test('usage: missing args exit 2; an unreadable truth exits 1', () => {
  assert.equal(run(CHECK, []).status, 2);
  assert.equal(check(join(tmp('u'), 'no.json'), base).status, 1);
});

// ---- CHECK-FIX: one link is one link; header and footer are told apart
const hp = (header, footer, head = '') => '<!doctype html><html><head><title>Home</title>' + head + '</head><body><header><nav><ul>' + header + '</ul></nav></header><footer>' + footer + '</footer></body></html>';
const li = (href, label) => '<li><a href="' + href + '">' + label + '</a></li>';
const CANON = '<link rel="canonical" href="https://marlow-finch.example/">';
function pair(tHome, bHome, tCanon = CANON) {
  const base = { 'buy/index.html': page('Buy'), 'about/index.html': page('About') };
  const tr = truthOf(writeSite(join(tmp('lt'), 'site'), { ...base, 'index.html': tHome.split('@C@').join(tCanon) }));
  const built = writeSite(join(tmp('lb'), 'out'), { ...base, 'index.html': bHome.split('@C@').join(CANON) });
  return check(tr, built);
}

test('one link is one link: buy/, /buy/, /buy/index.html and the same on the site\'s own host are equal', () => {
  for (const form of ['buy/', '/buy/', '/buy/index.html', './buy/', 'https://marlow-finch.example/buy/', 'https://www.marlow-finch.example/buy/index.html', 'buy']) {
    const r = pair(hp(li('buy/', 'Buy'), '<a href="buy/">Buy</a>', '@C@'), hp(li(form, 'Buy'), '<a href="' + form + '">Buy</a>', '@C@'));
    assert.equal(r.status, 0, form + '\n' + r.stdout);
  }
});

test('a link to another host or another page is still a difference', () => {
  const r1 = pair(hp(li('buy/', 'Buy'), '', '@C@'), hp(li('https://elsewhere.example/buy/', 'Buy'), '', '@C@'));
  assert.equal(r1.status, 1);
  assert.match(r1.stdout, /HEADER item 1/);
  const r2 = pair(hp(li('buy/', 'Buy'), '', '@C@'), hp(li('about/', 'Buy'), '', '@C@'));
  assert.equal(r2.status, 1);
});

test('in-page anchors and Back to top are left out on both sides', () => {
  const a = hp(li('buy/', 'Buy'), '<a href="#main">Skip to content</a> <a href="buy/">Buy</a> <a href="#top">Back to top</a> <a href="/#top">Back to top</a>');
  const b = hp(li('buy/', 'Buy'), '<a href="buy/">Buy</a>');
  assert.equal(pair(a, b).status, 0);
  assert.equal(pair(b, a).status, 0);
  const c = hp(li('buy/', 'Buy') + li('#main', 'Main'), '<a href="buy/">Buy</a>');
  assert.equal(pair(c, b).status, 0);
});

test('tel:, sms: and mailto: compare by their digits or address, and tel is not sms', () => {
  const t = hp(li('buy/', 'Buy'), '<a href="tel:+1 (555) 010-0199">Call</a> <a href="sms:+15550100199">Text</a> <a href="mailto:Hello@Marlow-Finch.example?subject=Hi">Email</a>');
  const same = hp(li('buy/', 'Buy'), '<a href="mailto:hello@marlow-finch.example">Mail us</a> <a href="sms:555-010-0199">Text us</a> <a href="tel:5550100199">Call us</a>');
  const r = pair(t, same);
  assert.equal(r.status, 0, r.stdout);
  const swapped = hp(li('buy/', 'Buy'), '<a href="tel:5550100199">Call</a> <a href="tel:5550100199">Text</a> <a href="mailto:hello@marlow-finch.example">Email</a>');
  const r2 = pair(t, swapped);
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /FOOTER link (missing|extra): .*sms:/);
  const other = hp(li('buy/', 'Buy'), '<a href="tel:5550100199">Call</a> <a href="sms:5550100199">Text</a> <a href="mailto:other@marlow-finch.example">Email</a>');
  const r3 = pair(t, other);
  assert.equal(r3.status, 1);
  assert.match(r3.stdout, /FOOTER link missing: Email \| mailto:Hello@Marlow-Finch\.example/);
});

test('a mega menu is compared by label and link; the description (note) is not compared', () => {
  const mega = (note, child = 'Guide') => '<li><a href="buy/">Buy</a><div><a class="cta" href="about/">Talk</a><ul><li><a href="buy/guide/"><span>' + child + '</span><span>' + note + '</span></a></li></ul></div></li>';
  const T = hp(mega('Ten steps'), '');
  assert.equal(pair(T, hp(mega('Totally other words'), '')).status, 0);
  const r = pair(T, hp(mega('Ten steps', 'Handbook'), ''));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /HEADER item 2.*Guide.*Handbook/);
});

test('header and footer results are printed apart: HEADER MATCH n of m items, FOOTER MATCH n of m links', () => {
  const T = hp(li('buy/', 'Buy') + li('about/', 'About'), '<a href="buy/">Buy</a> <a href="about/">About</a>');
  const ok = pair(T, T);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /^HEADER MATCH 2 of 2 items$/m);
  assert.match(ok.stdout, /^FOOTER MATCH 2 of 2 links$/m);
  const B = hp(li('buy/', 'Buy'), '<a href="buy/">Buy</a> <a href="/privacy/">Privacy</a>');
  const r = pair(T, B);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^HEADER MATCH 1 of 2 items$/m);
  assert.match(r.stdout, /^FOOTER MATCH 1 of 2 links$/m);
  assert.match(r.stdout, /FOOTER link missing: About \| about\/$/m);
  assert.match(r.stdout, /FOOTER link extra: Privacy \| \/privacy\/$/m);
});

test('one missing header item early does not make every later item a difference', () => {
  const items = ['A', 'B', 'C', 'D', 'E', 'F'].map((x) => li('/' + x.toLowerCase() + '/', x)).join('');
  const T = hp(items, '');
  const B = hp(items.replace(li('/b/', 'B'), ''), '');
  const r = pair(T, B);
  assert.equal(r.status, 1);
  assert.equal(r.stdout.split('\n').filter((l) => l.startsWith('HEADER item')).length, 1, r.stdout);
  assert.match(r.stdout, /^HEADER MATCH 5 of 6 items$/m);
});

// ---- CHECK-FIX review: a footer item that holds two links keeps both; a broken %-escape in a mailto does not stop the check
test('a footer list item with two links keeps both: dropping the second one is a difference', () => {
  const t = hp(li('buy/', 'Buy'), '<ul><li><a href="tel:5550100199">Call</a> or <a href="sms:5550100199">Text</a></li></ul>');
  const b = hp(li('buy/', 'Buy'), '<ul><li><a href="tel:5550100199">Call</a></li></ul>');
  const r = pair(t, b);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^FOOTER link missing: Text \| sms:5550100199$/m);
  assert.match(r.stdout, /^FOOTER MATCH 1 of 2 links$/m);
});

test('a mailto with a broken %-escape is compared as written and never stops the check', () => {
  const t = hp(li('buy/', 'Buy'), '<a href="mailto:hello%zz@marlow-finch.example">Email</a>');
  const r = pair(t, t);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const r2 = pair(t, hp(li('buy/', 'Buy'), ''));
  assert.equal(r2.status, 1);
  assert.match(r2.stdout, /^FOOTER link missing: Email \| mailto:hello%zz@marlow-finch\.example$/m);
});
