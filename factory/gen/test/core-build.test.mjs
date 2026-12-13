// CORE-MACHINE: the build of a stub generator (stub templates, the seed plan). Run: node --test factory/gen/test/core-build.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { makeStubGen, tmpDir, listFiles, sha, copyTree, seedPlan, writeLock } from './stubs/make-stub-gen.mjs';

const loadBuild = async (gen) => (await import(pathToFileURL(path.join(gen, 'core', 'build.mjs')).href + '?t=' + Math.random())).build;
const readOut = (out) => Object.fromEntries(listFiles(out).map((f) => [f, sha(fs.readFileSync(path.join(out, f)))]));
const html = (out, rel) => fs.readFileSync(path.join(out, rel), 'utf8');

async function draft(gen = makeStubGen(tmpDir()), out = tmpDir('out')) {
  const build = await loadBuild(gen);
  const res = await build({ root: gen, out });
  return { gen, out, res, build };
}

test('a draft build writes every route of the seed plan (11 pages + 3 + 2 = 16) and build.json', async () => {
  const { out, res } = await draft();
  const files = listFiles(out);
  const pages = files.filter((f) => f.endsWith('index.html') || f === '404.html');
  assert.equal(pages.length, 16, pages.join(','));
  assert.equal(res.routes.length, 16);
  for (const f of ['index.html', 'buy/index.html', 'buy/quince-hollow/index.html', 'areas/port-wren/index.html', '404.html', 'sitemap.xml', 'robots.txt', '_headers', '_factory/build.json', 'assets/tokens.css', 'assets/site.css', 'assets/site.js', 'assets/omnikom-logo.png', 'media/hero.jpg']) assert.ok(files.includes(f), 'missing ' + f);
  assert.ok(!files.includes('assets/client.css'), 'no client.css without client/style.css');
  const bj = JSON.parse(html(out, '_factory/build.json'));
  assert.deepEqual(Object.keys(bj).slice(0, 5), ['routes', 'menus', 'tokens', 'pageTypes', 'gaps']);
  assert.equal(bj.routes.length, 16);
  assert.equal(bj.pageTypes['/buy/alder-bay/'], 'service-area');
  assert.equal(bj.pageTypes['/404.html'], 'notfound');
  assert.deepEqual(bj.tokens.colors, ['#0f6b6e', '#1c2a33', '#f6f3ee']);
  assert.deepEqual(bj.tokens.fonts, ['Fraunces', 'Inter']);
  assert.equal(bj.menus.header.items[0].label, 'Buy');
  assert.ok(bj.gaps.includes('/sell/') && bj.gaps.includes('/privacy/') && bj.gaps.includes('/buy/port-wren/'), 'gaps: ' + bj.gaps);
  assert.ok(!bj.gaps.includes('/about/') && !bj.gaps.includes('/buy/alder-bay/'), 'pages with words are not gaps');
  assert.equal(bj.legal.length, 1, 'the missing broker line is listed in a draft');
});

test('a draft is noindex everywhere: meta robots, X-Robots-Tag, robots.txt, and says so', async () => {
  const { out } = await draft();
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) {
    const t = html(out, f);
    assert.match(t, /<meta name="robots" content="noindex, nofollow">/, f);
    assert.match(t, /class="draft-note"/, f);
    assert.ok(!/rel="canonical"/.test(t), f + ': no canonical in a draft');
  }
  assert.match(html(out, '_headers'), /\/\*\n\s+X-Robots-Tag: noindex/);
  assert.match(html(out, 'robots.txt'), /Disallow: \//);
  assert.match(html(out, 'sitemap.xml'), /<loc>[^<]*\/buy\/alder-bay\/<\/loc>/);
});

test('the words file and the plan meet in the page: lede, markdown, facts, area names, h1 once', async () => {
  const { out } = await draft();
  const home = html(out, 'index.html');
  assert.match(home, /<title>Marlow Finch Homes \| Alder Bay agent<\/title>/, 'words title wins');
  assert.match(home, /Buying or selling, start with a short call\./);
  const about = html(out, 'about/index.html');
  assert.match(about, /<h1>About Marlow<\/h1>/);
  assert.match(about, /<h2 id="how-i-work">How I work<\/h2>/);
  assert.match(about, /<strong>Every<\/strong>/);
  assert.match(about, /<ul><li>Listen first<\/li><li>Then a list of homes<\/li><\/ul>/);
  assert.match(about, /<a href="\/buy\/">the buy page<\/a>/);
  assert.ok(!about.includes('writer notes'), 'notes after the --- line never ship');
  const ba = html(out, 'buy/alder-bay/index.html');
  assert.match(ba, /A typical purchase in Alder Bay takes about six weeks from offer to keys\./);
  assert.match(ba, /<title>Buy a home in Alder Bay, OR<\/title>/);
  assert.match(ba, /body class="page-service-area"/);
  assert.match(html(out, 'buy/port-wren/index.html'), /<title>Buy a home in Port Wren, OR \| Marlow Finch Homes<\/title>/);
  assert.match(html(out, 'index.html'), /<a href="\/areas\/alder-bay\/">Alder Bay<\/a>/, 'home areas link to the area page');
  assert.match(html(out, 'buy/index.html'), /<a href="\/buy\/quince-hollow\/">Quince Hollow<\/a>/, 'a service page links to its own family');
});

test('a second build is byte-identical (no date, no random)', async () => {
  const gen = makeStubGen(tmpDir());
  const a = await draft(gen), b = await draft(gen);
  assert.deepEqual(readOut(a.out), readOut(b.out));
});

test('enclosed: the generator folder, copied alone to a fresh folder outside the repo, builds the same bytes (R4)', async () => {
  const gen = makeStubGen(tmpDir());
  const a = await draft(gen);
  const copy = tmpDir('copy');
  copyTree(gen, copy);
  assert.ok(!path.resolve(copy).startsWith(path.resolve(import.meta.dirname, '..', '..', '..')), 'the copy is outside the repo');
  const out = tmpDir('out');
  const r = spawnSync(process.execPath, [path.join(copy, 'build.mjs'), '--out', out], { timeout: 60000, encoding: 'utf8', cwd: tmpDir('cwd') });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(readOut(out), readOut(a.out));
});

test('core imports only node built-ins and files inside core (no contracts, no factory/lib, no package)', () => {
  const core = path.resolve(import.meta.dirname, '..', 'core');
  const bad = [];
  for (const f of listFiles(core).filter((x) => /\.(mjs|js)$/.test(x))) {
    const src = fs.readFileSync(path.join(core, f), 'utf8');
    for (const m of src.matchAll(/(?:^|\n)\s*(?:import\s[^'"\n]*?from\s*|import\s*\(?\s*|export\s[^'"\n]*?from\s*)['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      if (spec.startsWith('node:')) continue;
      const target = path.resolve(path.dirname(path.join(core, f)), spec);
      if (!spec.startsWith('.') || path.relative(core, target).startsWith('..')) bad.push(f + ' -> ' + spec);
    }
  }
  assert.deepEqual(bad, []);
});

test('the CLI: exit 0 built, 1 stopped with the BUILD STOPPED line and nothing left in out, 2 usage', () => {
  const gen = makeStubGen(tmpDir());
  const out = path.join(tmpDir('o'), 'site');
  const ok = spawnSync(process.execPath, [path.join(gen, 'build.mjs'), '--out', out], { timeout: 60000, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const usage = spawnSync(process.execPath, [path.join(gen, 'build.mjs')], { timeout: 60000, encoding: 'utf8' });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr + usage.stdout, /usage/i);
  assert.equal(spawnSync(process.execPath, [path.join(gen, 'build.mjs'), '--out', out, '--nope'], { timeout: 60000, encoding: 'utf8' }).status, 2);
  // stopped: a live build of a plan with no site url
  const out2 = path.join(tmpDir('o'), 'site');
  const stop = spawnSync(process.execPath, [path.join(gen, 'build.mjs'), '--out', out2, '--live'], { timeout: 60000, encoding: 'utf8' });
  assert.equal(stop.status, 1, stop.stdout + stop.stderr);
  assert.match(stop.stdout + stop.stderr, /^BUILD STOPPED: G-[A-Z0-9]+ .+/m);
  assert.ok(!fs.existsSync(out2) || fs.readdirSync(out2).length === 0, 'a stopped build leaves nothing in out');
});

test('a stopped build leaves nothing in out: a core file changed after the lock stops at G-LOCK', async () => {
  const gen = makeStubGen(tmpDir());
  fs.appendFileSync(path.join(gen, 'core', 'lib', 'types.mjs'), '\n// edited by hand\n');
  const build = await loadBuild(gen);
  const out = path.join(tmpDir('o'), 'site');
  await assert.rejects(build({ root: gen, out }), (e) => e.gate === 'G-LOCK' && /types\.mjs/.test(e.message));
  assert.ok(!fs.existsSync(out) || fs.readdirSync(out).length === 0);
});

test('reviewer: out holds only this build: a stop over an earlier build leaves nothing, a rebuild leaves no stale file, a foreign folder is refused untouched', async () => {
  const gen = makeStubGen(tmpDir());
  const build = await loadBuild(gen);
  const out = path.join(tmpDir('o'), 'site');
  await build({ root: gen, out });
  fs.mkdirSync(path.join(out, 'old-page'), { recursive: true });
  fs.writeFileSync(path.join(out, 'old-page', 'index.html'), 'a page from an earlier plan');
  await build({ root: gen, out });
  assert.equal(fs.existsSync(path.join(out, 'old-page')), false, 'a rebuild leaves no stale page');
  await assert.rejects(build({ root: gen, out, live: true }), (e) => e.gate === 'G-CANON');
  assert.ok(!fs.existsSync(out) || fs.readdirSync(out).length === 0, 'a stopped build over an earlier build leaves nothing in out');
  const foreign = tmpDir('foreign');
  fs.writeFileSync(path.join(foreign, 'keep.txt'), 'not a build');
  await assert.rejects(build({ root: gen, out: foreign }), (e) => e.gate === 'G-OUT');
  assert.deepEqual(fs.readdirSync(foreign), ['keep.txt'], 'a folder that is not an earlier build is never emptied');
  await assert.rejects(build({ root: gen, out: gen }), (e) => e.gate === 'G-OUT', 'out may not be the generator folder');
});

test('G-LOCK also stops a missing lock file', async () => {
  const gen = makeStubGen(tmpDir(), { lock: false });
  const build = await loadBuild(gen);
  await assert.rejects(build({ root: gen, out: path.join(tmpDir('o'), 'x') }), (e) => e.gate === 'G-LOCK');
});

test('a unknown fact key stops the build at G-FACT', async () => {
  const gen = makeStubGen(tmpDir(), { facts: { '/buy/alder-bay/': { other: 'x' } } });
  const build = await loadBuild(gen);
  const out = path.join(tmpDir('o'), 'x');
  await assert.rejects(build({ root: gen, out }), (e) => e.gate === 'G-FACT' && /weeks/.test(e.message));
  assert.ok(!fs.existsSync(out));
});

test('a draft with a client stylesheet carries it as /assets/client.css', async () => {
  const gen = makeStubGen(tmpDir(), { style: '.x { opacity: 1; }\n' });
  const { out } = await draft(gen);
  assert.ok(fs.existsSync(path.join(out, 'assets', 'client.css')));
  assert.match(html(out, 'index.html'), /href="\/assets\/client\.css"/);
});

async function liveGen(mutate = () => {}, skip = []) {
  const plan = seedPlan();
  plan.site = { url: 'https://marlow.example' };
  plan.client.legal.lines[1] = { id: 'broker', text: { value: 'Supervising broker: invented, OR 000000002', source: 'fixture' } };
  mutate(plan);
  const gen = makeStubGen(tmpDir(), { plan });
  // a live build needs a font file for every face the tokens name (G-FONT)
  fs.mkdirSync(path.join(gen, 'client', 'fonts'));
  fs.writeFileSync(path.join(gen, 'client', 'fonts', 'fonts.json'), JSON.stringify(['Fraunces', 'Inter'].map((family) => ({ family, weight: '400', style: 'normal', file: family.toLowerCase() + '.woff2', licence: 'test', source: 'test' }))));
  for (const f of ['fraunces', 'inter']) fs.writeFileSync(path.join(gen, 'client', 'fonts', f + '.woff2'), 'wOF2 stand-in');
  // first a draft, to learn which pages have no words yet; then give each of them a words file
  const d = await draft(gen);
  const gaps = JSON.parse(html(d.out, '_factory/build.json')).gaps;
  for (const g of gaps) {
    if (skip.includes(g)) continue;
    const name = g === '/' ? 'index' : g.replace(/^\/+|\/+$/g, '').split('/').join('__');
    fs.writeFileSync(path.join(gen, 'client', 'words', name + '.md'), '---\ntitle: T ' + name + '\ndescription: D ' + name + '\n---\n\nText for ' + name + '.\n');
  }
  return gen;
}

test('a live build: canonical = url + route, no noindex, robots allows, sitemap absolute, no gaps', async () => {
  const gen = await liveGen();
  const build = await loadBuild(gen);
  const out = tmpDir('out');
  const res = await build({ root: gen, out, live: true });
  assert.equal(res.routes.length, 16);
  const t = html(out, 'buy/alder-bay/index.html');
  assert.match(t, /<link rel="canonical" href="https:\/\/marlow\.example\/buy\/alder-bay\/">/);
  assert.ok(!/noindex/.test(t));
  assert.ok(!/class="draft-note"/.test(t));
  assert.ok(!/X-Robots-Tag/.test(html(out, '_headers')));
  assert.ok(!/Disallow: \/\n/.test(html(out, 'robots.txt')));
  assert.match(html(out, 'robots.txt'), /Sitemap: https:\/\/marlow\.example\/sitemap\.xml/);
  assert.match(html(out, 'sitemap.xml'), /<loc>https:\/\/marlow\.example\/buy\/<\/loc>/);
  assert.match(html(out, '404.html'), /noindex/, 'the 404 stays noindex when live');
  assert.deepEqual(JSON.parse(html(out, '_factory/build.json')).gaps, []);
});

test('a live build needs a site url (G-CANON)', async () => {
  const gen = await liveGen((p) => { delete p.site; });
  const build = await loadBuild(gen);
  await assert.rejects(build({ root: gen, out: path.join(tmpDir('o'), 'x'), live: true }), (e) => e.gate === 'G-CANON');
});

test('a live build stops on a MISSING legal line (G-LEGAL), a draft only lists it', async () => {
  const gen = await liveGen((p) => { p.client.legal.lines[1] = { id: 'broker', missing: true, question: 'Who is the broker?' }; });
  const build = await loadBuild(gen);
  const out = path.join(tmpDir('o'), 'x');
  await assert.rejects(build({ root: gen, out, live: true }), (e) => e.gate === 'G-LEGAL');
  assert.ok(!fs.existsSync(out));
  const d = await build({ root: gen, out: tmpDir('out') });
  assert.ok(d.routes.length === 16);
});

test('a live build stops on a page with no words that wants prose (G-GAP)', async () => {
  const gen = await liveGen(() => {}, ['/sell/']);
  const build = await loadBuild(gen);
  await assert.rejects(build({ root: gen, out: path.join(tmpDir('o'), 'x'), live: true }), (e) => e.gate === 'G-GAP' && /\/sell\//.test(e.message));
});

test('a collection item page is built from its words file (blog__SLUG.md) and listed on the hub', async () => {
  const words = { 'blog__first-note.md': '---\ntitle: First note\ndescription: A short note.\ndate: 2026-01-02\n---\n\nHello bay.\n' };
  const gen = makeStubGen(tmpDir(), { words: { ...await import('./stubs/make-stub-gen.mjs').then((m) => m.STUB_WORDS), ...words } });
  const { out, res } = await draft(gen);
  assert.equal(res.routes.length, 17);
  assert.match(html(out, 'blog/first-note/index.html'), /Hello bay\./);
  assert.match(html(out, 'blog/index.html'), /<a href="\/blog\/first-note\/">First note<\/a>/);
});

test('a form that names no form of the plan stops the build (G-FORM)', async () => {
  const plan = seedPlan();
  plan.pages[2].sections[3].form = 'nope';
  const gen = makeStubGen(tmpDir(), { plan });
  const build = await loadBuild(gen);
  await assert.rejects(build({ root: gen, out: path.join(tmpDir('o'), 'x') }), (e) => e.gate === 'G-FORM');
});

test('the lock file is read on its own bytes: re-locking after an edit lets the build pass', async () => {
  const gen = makeStubGen(tmpDir());
  fs.appendFileSync(path.join(gen, 'core', 'lib', 'types.mjs'), '\n// edited\n');
  writeLock(gen);
  const { res } = await draft(gen);
  assert.equal(res.routes.length, 16);
});
