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
