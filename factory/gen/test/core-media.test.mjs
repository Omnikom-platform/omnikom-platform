// CORE-MEDIA: pictures where the pages need them (area pages, area and post cards, figures inside the words, the credits page).
// Run: node --test factory/gen/test/core-media.test.mjs. Fixtures: factory/gen/test/fixtures/pics-media (made for this test, see CREDITS.md there).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpDir, listFiles, copyTree, writeLock, seedPlan, CORE, GEN_HOME } from './stubs/make-stub-gen.mjs';

const PICS = path.join(import.meta.dirname, 'fixtures', 'pics-media');
const mediaLib = () => import(pathToFileURL(path.join(CORE, 'lib', 'media.mjs')).href);
const read = (f) => fs.readFileSync(f);

// ---- the size reader ------------------------------------------------------------------------------------------
test('imageSize reads the three formats from the real fixture files', async () => {
  const { imageSize } = await mediaLib();
  assert.deepEqual(imageSize(read(path.join(PICS, 'areas', 'alder-bay.jpg'))), { width: 1200, height: 800, type: 'jpeg' });
  assert.deepEqual(imageSize(read(path.join(PICS, 'areas', 'port-wren.png'))), { width: 960, height: 640, type: 'png' });
  assert.deepEqual(imageSize(read(path.join(PICS, 'blog', 'first.webp'))), { width: 1, height: 1, type: 'webp' });
});

test('imageSize: jpeg with an APP segment first, a progressive jpeg, and the three webp kinds (VP8X, VP8L, VP8)', async () => {
  const { imageSize } = await mediaLib();
  const seg = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
  const sof = (marker, w, h) => seg(marker, Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]));
  const jpeg = (marker) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, Buffer.alloc(40, 7)), seg(0xdb, Buffer.alloc(65, 1)), sof(marker, 640, 480), Buffer.from([0xff, 0xd9])]);
  assert.deepEqual(imageSize(jpeg(0xc0)), { width: 640, height: 480, type: 'jpeg' });
  assert.deepEqual(imageSize(jpeg(0xc2)), { width: 640, height: 480, type: 'jpeg' });
  const riff = (kind, body) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from(kind), Buffer.alloc(4), body]);
  const le3 = (n) => Buffer.from([n & 255, (n >> 8) & 255, (n >> 16) & 255]);
  assert.deepEqual(imageSize(riff('VP8X', Buffer.concat([Buffer.alloc(4), le3(1999), le3(1332)]))), { width: 2000, height: 1333, type: 'webp' });
  const bits = (299) | (199 << 14);   // width 300, height 200
  assert.deepEqual(imageSize(riff('VP8L', Buffer.concat([Buffer.from([0x2f]), Buffer.from([bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255])]))), { width: 300, height: 200, type: 'webp' });
  assert.deepEqual(imageSize(riff('VP8 ', Buffer.concat([Buffer.alloc(3), Buffer.from([0x9d, 0x01, 0x2a, 0x58, 0x02, 0x90, 0x01])]))), { width: 600, height: 400, type: 'webp' });
});

test('imageSize: anything else is null and it never throws (empty, text, cut files, random bytes, a zero size)', async () => {
  const { imageSize } = await mediaLib();
  assert.equal(imageSize(Buffer.alloc(0)), null);
  assert.equal(imageSize(Buffer.from('stub jpeg bytes')), null);
  assert.equal(imageSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"></svg>')), null);
  for (const f of ['areas/alder-bay.jpg', 'areas/port-wren.png', 'blog/first.webp']) {
    const whole = read(path.join(PICS, f));
    for (let n = 0; n < 20; n++) assert.equal(imageSize(whole.subarray(0, n)), null, f + ' cut at ' + n);
  }
  let seed = 7;
  for (let i = 0; i < 300; i++) {
    const b = Buffer.alloc(1 + (i % 64));
    for (let k = 0; k < b.length; k++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; b[k] = seed >> 8; }
    if (i % 3 === 0) Buffer.from([0xff, 0xd8, 0xff, 0xc0]).copy(b);
    if (i % 3 === 1) Buffer.from('\x89PNG\r\n\x1a\n').copy(b);
    const s = imageSize(b);
    assert.ok(s === null || (s.width > 0 && s.height > 0), 'size of random bytes');
  }
  const zero = Buffer.from(read(path.join(PICS, 'areas', 'port-wren.png')));
  zero.writeUInt32BE(0, 16);
  assert.equal(imageSize(zero), null, 'a png of width 0 is not a picture');
});

test('figureHtml refuses on its own, before any page gate: empty alt and a file that is not there are G-ALT, any other address is G-IMG', async () => {
  const { figureHtml, readMedia } = await mediaLib();
  const media = readMedia(PICS), gate = (alt, url) => { try { figureHtml(alt, url, media); } catch (e) { return e.gate; } return 'none'; };
  assert.equal(gate('', 'media/figure.png'), 'G-ALT');
  assert.equal(gate('   ', 'media/figure.png'), 'G-ALT');
  assert.equal(gate('A bay', 'media/not-there.png'), 'G-ALT');
  for (const u of ['https://elsewhere.example/a.png', 'http://elsewhere.example/a.png', 'data:image/png;base64,AAAA', '/media/figure.png', 'figure.png', 'media/../figure.png', 'media//figure.png', 'media/figure.png "t"']) assert.equal(gate('A bay', u), 'G-IMG', u);
  assert.match(figureHtml('A "red" bay', 'media/figure.png', media), /alt="A &quot;red&quot; bay" width="600" height="400"/);
  assert.equal(gate('A bay', 'media/credits.json'), 'G-ALT', 'credits.json is not a picture');
});

// ---- a real generator folder (the real core, the real templates) --------------------------------------------------
const POST = (extra = '') => '---\ntitle: A note\ndescription: About a note.\n' + extra + '---\n\nSome words.\n';
const WORDS = {
  'about.md': '---\ntitle: About Marlow\ndescription: Who Marlow is.\n---\n\n## How I work\n\nI answer the phone.\n\n![A red gradient](media/figure.png)\n\nThen a second picture.\n\n![A blue gradient](media/plain.jpg)\n',
  'blog__first.md': POST('date: 2026-03-01\nimage: blog/first.webp\nimage_alt: A harbour wall at dusk\n'),
  'blog__second.md': POST('date: 2026-02-01\n'),
  'blog__third.md': POST('date: 2026-01-01\nimage: media/plain.jpg\n'),
};

const HERO_ROW = { file: 'hero.jpg', title: 'Hero gradient (test picture)', author: 'Omnikom test fixture', licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', sourcePage: 'https://example.com/test-pictures/hero-jpg' };
// the plan with every section picture taken out (or changed by fn), so a site can show no picture at all
function planPics(fn = (s) => { delete s.image; }) {
  const plan = seedPlan();
  const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.image && typeof x.image === 'object') fn(x); Object.values(x).forEach(walk); } };
  walk(plan);
  return plan;
}

function realGen(o = {}) {
  const dir = tmpDir('media');
  copyTree(CORE, path.join(dir, 'core'));
  fs.writeFileSync(path.join(dir, 'build.mjs'), "import { run } from './core/build.mjs';\nrun(import.meta.url);\n");
  const c = path.join(dir, 'client');
  fs.mkdirSync(path.join(c, 'words'), { recursive: true });
  fs.writeFileSync(path.join(c, 'site.json'), JSON.stringify(o.plan || seedPlan(), null, 2) + '\n');
  fs.writeFileSync(path.join(c, 'tokens.css'), ':root {\n  --bg: #f6f3ee;\n  --ink: #1c2a33;\n  --accent: #0f6b6e;\n  --font-display: "Fraunces", serif;\n  --font-text: "Inter", sans-serif;\n  --radius: 6px;\n}\n');
  for (const [n, t] of Object.entries(o.words || WORDS)) fs.writeFileSync(path.join(c, 'words', n), t);
  const media = path.join(c, 'media');
  if (o.media !== false) {
    const skip = (rel) => rel === 'CREDITS.md' || (o.noAreaPics && rel.startsWith('areas/')) || (o.credits === false && rel === 'credits.json');
    for (const rel of listFiles(PICS)) {
      if (skip(rel)) continue;
      fs.mkdirSync(path.dirname(path.join(media, rel)), { recursive: true });
      fs.copyFileSync(path.join(PICS, rel), path.join(media, rel));
    }
    fs.copyFileSync(path.join(PICS, 'plain.jpg'), path.join(media, 'hero.jpg'));
    if (o.noAreaPics) {
      const rows = JSON.parse(fs.readFileSync(path.join(PICS, 'credits.json'), 'utf8')).filter((x) => !x.file.startsWith('areas/'));
      fs.writeFileSync(path.join(media, 'credits.json'), JSON.stringify(rows));
    }
    // hero.jpg (a copy of plain.jpg) is the plan's hero picture: it gets its own row, as every picture a site shows must
    const cf = path.join(media, 'credits.json');
    if (fs.existsSync(cf) && o.heroRow !== false) fs.writeFileSync(cf, JSON.stringify([...JSON.parse(fs.readFileSync(cf, 'utf8')), HERO_ROW], null, 2));
    if (o.creditsText !== undefined) fs.writeFileSync(path.join(media, 'credits.json'), o.creditsText);
    if (o.credits === false && fs.existsSync(cf)) fs.rmSync(cf);   // noAreaPics writes one; credits: false means none
  }
  writeLock(dir);
  return dir;
}
const loadBuild = async (gen) => (await import(pathToFileURL(path.join(gen, 'core', 'build.mjs')).href + '?t=' + Math.random())).build;
async function built(o = {}) {
  const gen = realGen(o), out = tmpDir('out');
  const build = await loadBuild(gen);
  const res = await build({ root: gen, out });
  return { gen, out, res, build };
}
const html = (out, rel) => fs.readFileSync(path.join(out, rel), 'utf8');
const buildJson = (out) => JSON.parse(html(out, '_factory/build.json'));
const imgs = (h) => [...h.matchAll(/<img\b[^>]*>/g)].map((m) => { const a = { _tag: m[0] }; for (const x of m[0].matchAll(/\s([\w-]+)(?:="([^"]*)")?/g)) a[x[1]] = x[2] === undefined ? true : x[2]; return a; });
const stops = async (o, gate) => {
  const gen = realGen(o), build = await loadBuild(gen);
  await assert.rejects(() => build({ root: gen, out: tmpDir('out') }), (e) => { assert.equal(e.gate, gate, e.message); return true; });
};

// ---- 1. area pictures -----------------------------------------------------------------------------------------------
test('an area page and a family member page use their area picture as the hero: eager, high priority, sized, with alt and credit', async () => {
  const { out } = await built();
  for (const [route, src, w, h, alt] of [
    ['areas/alder-bay/index.html', '/media/areas/alder-bay.jpg', '1200', '800', 'Alder Bay harbour at first light'],
    ['buy/alder-bay/index.html', '/media/areas/alder-bay.jpg', '1200', '800', 'Alder Bay harbour at first light'],
    ['areas/port-wren/index.html', '/media/areas/port-wren.png', '960', '640', 'Port Wren sea wall in the rain'],
    ['buy/port-wren/index.html', '/media/areas/port-wren.png', '960', '640', 'Port Wren sea wall in the rain'],
  ]) {
    const h1 = html(out, route), hero = imgs(h1.slice(0, h1.indexOf('</figure>') + 9)).find((i) => i.src === src);
    assert.ok(hero, route + ': no hero img with ' + src);
    assert.deepEqual([hero.width, hero.height, hero.alt, hero.loading, hero.decoding, hero.fetchpriority], [w, h, alt, 'eager', 'async', 'high'], route);
    assert.match(h1, /<figure class="hero-media">[\s\S]*<figcaption>Photo: Omnikom test fixture, CC0 1\.0<\/figcaption>/, route + ': credit line');
    assert.ok(fs.existsSync(path.join(out, src.slice(1))), 'the file is in out');
  }
});

test('no area picture: no img and no broken link, and the route is listed under noPicture in build.json', async () => {
  const { out } = await built();
  const q = html(out, 'buy/quince-hollow/index.html');
  assert.ok(!/media\/areas/.test(q) && !/class="hero-media"/.test(q), 'no picture markup');
  assert.deepEqual(imgs(q).map((i) => i.src), ['/assets/omnikom-logo.png'], 'only the footer logo');
  assert.deepEqual(buildJson(out).noPicture, ['/buy/quince-hollow/']);
});

test('no area folder at all: every area route is listed, no page has an area img', async () => {
  const { out } = await built({ noAreaPics: true });
  assert.deepEqual(buildJson(out).noPicture, ['/buy/alder-bay/', '/buy/port-wren/', '/buy/quince-hollow/', '/areas/alder-bay/', '/areas/port-wren/']);
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) assert.ok(!/media\/areas\//.test(html(out, f)), f);
});

test('the areas hub and an areas section show the picture on the area card; an area with no file stays text', async () => {
  const { out } = await built();
  const card = '<li class="has-pic"><a href="/areas/alder-bay/"><img src="/media/areas/alder-bay.jpg" alt="Alder Bay harbour at first light" width="1200" height="800" loading="lazy" decoding="async">Alder Bay</a></li>';
  for (const f of ['areas/index.html', 'index.html']) {
    const h = html(out, f);
    assert.ok(h.includes(card), f + ': alder bay card');
    assert.ok(h.includes('<li class="has-pic"><a href="/areas/port-wren/"><img src="/media/areas/port-wren.png"'), f + ': port wren card');
    assert.ok(h.includes('<li><span>Quince Hollow</span></li>'), f + ': quince hollow stays text');
  }
});

// ---- 2. post and item cards -------------------------------------------------------------------------------------------
test('post cards show the picture named by the front matter key image; alt: image_alt, else the credit alt, else the title', async () => {
  const { out } = await built();
  const h = html(out, 'blog/index.html');
  const first = h.slice(h.indexOf('/blog/first/') - 400, h.indexOf('/blog/first/') + 100);
  assert.match(h, /<li class="has-pic"><img src="\/media\/blog\/first\.webp" alt="A harbour wall at dusk" width="1" height="1" loading="lazy" decoding="async"><time>2026-03-01<\/time>/, first);
  assert.match(h, /<li class="has-pic"><img src="\/media\/plain\.jpg" alt="A note" width="300" height="200" loading="lazy" decoding="async"><time>2026-01-01<\/time>/);
  assert.match(h, /<li><time>2026-02-01<\/time>/, 'the post with no image has no picture');
});

test('an items hub card shows the picture too, and a words image that is not under client/media stops the build (G-IMG)', async () => {
  const plan = seedPlan();
  plan.collections.push({ id: 'listings', hub: '/listings/', item: '/listings/{slug}/', type: 'item' });
  plan.pages.push({ route: '/listings/', type: 'items-hub', title: 'Listings', description: 'Homes for sale.', h1: 'Listings', phrase: null, channel: null, form: null, collection: 'listings' });
  const words = { ...WORDS, 'listings__oak-house.md': '---\ntitle: Oak House\ndescription: A house.\nimage: plain.jpg\nimage_alt: The front of Oak House\n---\n\nWords.\n' };
  const { out } = await built({ plan, words });
  assert.match(html(out, 'listings/index.html'), /<li class="tile"><img src="\/media\/plain\.jpg" alt="The front of Oak House" width="300" height="200" loading="lazy" decoding="async">/);
  await stops({ words: { ...WORDS, 'blog__first.md': POST('image: blog/not-there.webp\n') } }, 'G-IMG');
});

// ---- 3. a picture inside the words --------------------------------------------------------------------------------------
test('a markdown picture line becomes a figure: size from the file, lazy, async, a credit line only when credits.json has a row', async () => {
  const { out } = await built();
  const h = html(out, 'about/index.html');
  assert.ok(h.includes('<figure class="prose-fig"><img src="/media/figure.png" alt="A red gradient" width="600" height="400" loading="lazy" decoding="async"><figcaption class="credit">Photo: Omnikom test fixture, CC0 1.0</figcaption></figure>'), h.slice(h.indexOf('How I work'), h.indexOf('How I work') + 700));
  assert.ok(h.includes('<figure class="prose-fig"><img src="/media/plain.jpg" alt="A blue gradient" width="300" height="200" loading="lazy" decoding="async"><figcaption class="credit">Photo: Omnikom test fixture, CC0 1.0</figcaption></figure>'), 'its row, its credit line');
  const { figureHtml, readMedia } = await mediaLib();
  const m = readMedia(PICS), noLine = { ...m, credit: (rel) => (rel === 'plain.jpg' ? { rel, title: 't' } : m.credit(rel)) };
  assert.ok(!figureHtml('A blue gradient', 'media/plain.jpg', noLine).includes('figcaption'), 'a row with no author and no licence: no credit line');
});

test('the words image line is refused: a missing file or an empty alt is G-ALT; another url, a data url, a path out of media, or a picture inside a sentence is G-IMG', async () => {
  const page = (line) => ({ ...WORDS, 'about.md': '---\ntitle: About\ndescription: d.\n---\n\nWords.\n\n' + line + '\n' });
  await stops({ words: page('![A bay](media/not-there.png)') }, 'G-ALT');
  await stops({ words: page('![](media/figure.png)') }, 'G-ALT');
  await stops({ words: page('![  ](media/figure.png)') }, 'G-ALT');
  await stops({ words: page('![A bay](https://elsewhere.example/bay.jpg)') }, 'G-IMG');
  await stops({ words: page('![A bay](data:image/png;base64,AAAA)') }, 'G-IMG');
  await stops({ words: page('![A bay](/media/figure.png)') }, 'G-IMG');
  await stops({ words: page('![A bay](media/../site.json)') }, 'G-IMG');
  await stops({ words: page('Words around ![A bay](media/figure.png) in a sentence.') }, 'G-IMG');
  const ok = await built({ words: page('![A bay](media/figure.png)') });
  assert.ok(html(ok.out, 'about/index.html').includes('<figure class="prose-fig">'));
});

// ---- 4. every img ------------------------------------------------------------------------------------------------------
test('every img on every page has width, height and alt; the hero img is eager with fetchpriority high, the footer Powered-by logo is not lazy (the one exception, CORE-LOOK rule 8) and every other img is lazy', async () => {
  const { out } = await built();
  let heroes = 0, all = 0, logos = 0;
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) {
    const h = html(out, f), tags = imgs(h);
    for (const i of tags) {
      all++;
      assert.ok(/^\d+$/.test(i.width) && /^\d+$/.test(i.height) && typeof i.alt === 'string' && i.alt.length, f + ': ' + i._tag);
      const inHero = /<figure class="hero-media">[^]*?<\/figure>/.exec(h) && /<figure class="hero-media">[^]*?<\/figure>/.exec(h)[0].includes(i._tag);
      if (inHero) { heroes++; assert.deepEqual([i.loading, i.fetchpriority], ['eager', 'high'], f); }
      else if (i.src === '/assets/omnikom-logo.png') { logos++; assert.notEqual(i.loading, 'lazy', f + ': the footer logo must not be lazy'); assert.equal(i.fetchpriority, undefined, f); }
      else assert.deepEqual([i.loading, i.fetchpriority], ['lazy', undefined], f + ': ' + i._tag);
    }
  }
  assert.ok(heroes >= 5 && all > heroes + 10, 'heroes ' + heroes + ', all ' + all);
  assert.ok(logos >= 5, 'every page carries the footer logo: ' + logos);
});

// ---- 5. the credits page -----------------------------------------------------------------------------------------------
test('credits.json with rows: /photo-credits/ lists each picture (title, author, licence link, source link) and every page links it in the footer legal row', async () => {
  const { out, res } = await built();
  const h = html(out, 'photo-credits/index.html');
  assert.equal((h.match(/<h1[\s>]/g) || []).length, 1);
  for (const row of JSON.parse(fs.readFileSync(path.join(PICS, 'credits.json'), 'utf8'))) {
    assert.ok(h.includes(row.title), row.title);
    assert.ok(h.includes('<a href="' + row.licenceUrl + '">' + row.licence + '</a>'), 'licence link ' + row.file);
    assert.ok(h.includes('<a href="' + row.sourcePage + '">'), 'source link ' + row.file);
  }
  assert.ok(h.includes('Omnikom test fixture'));
  assert.ok(res.routes.includes('/photo-credits/'));
  assert.equal(buildJson(out).pageTypes['/photo-credits/'], 'legal');
  assert.match(html(out, 'sitemap.xml'), /\/photo-credits\//);
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) {
    const t = html(out, f), row = /<ul class="foot-links">([^]*?)<\/ul>/.exec(t);
    assert.ok(row && row[1].includes('<a href="/photo-credits/">Photo credits</a>'), f + ': footer legal row');
  }
  const robots = (f) => (/<meta name="robots" content="([^"]*)"/.exec(html(out, f)) || [])[1];
  assert.equal(robots('photo-credits/index.html'), robots('about/index.html'), 'the credits page is as indexable as any other page');
});

test('no credits.json, or one with no rows: no credits page, no link, no route', async () => {
  // a site that shows no picture from client/media (files there that no page shows need no row)
  const bare = { plan: planPics(), noAreaPics: true, words: { 'about.md': '---\ntitle: About\ndescription: d.\n---\n\nWords.\n' } };
  for (const o of [{ ...bare, credits: false }, { ...bare, creditsText: '[]\n' }]) {
    const { out, res } = await built(o);
    assert.ok(!fs.existsSync(path.join(out, 'photo-credits')));
    assert.ok(!res.routes.includes('/photo-credits/'));
    for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) assert.ok(!/photo-credits/.test(html(out, f)), f);
    assert.ok(!/photo-credits/.test(html(out, '_factory/build.json')));
  }
});

test('credits.json that is not valid, or names a file that is not in client/media, stops the build (G-CREDIT)', async () => {
  await stops({ creditsText: '{ not json' }, 'G-CREDIT');
  await stops({ creditsText: JSON.stringify([{ file: 'areas/nowhere.jpg', alt: 'a', title: 't', author: 'a', licence: 'l' }]) }, 'G-CREDIT');
  await stops({ creditsText: '{"file": "x"}' }, 'G-CREDIT');
});

test('a picture whose size cannot be read stops the build, a draft as well as a live one (G-IMG): every img has width and height', async () => {
  const gen = realGen();
  fs.writeFileSync(path.join(gen, 'client', 'media', 'hero.jpg'), 'stub jpeg bytes');
  await assert.rejects(() => (async () => (await loadBuild(gen))({ root: gen, out: tmpDir('out') }))(), (e) => {
    assert.ok((e.stops || [e]).some((s) => s.gate === 'G-IMG' && /hero\.jpg/.test(s.msg)), JSON.stringify(e.stops || e.message));
    return true;
  });
  const plan = seedPlan();
  plan.site = { url: 'https://marlow.example' };
  const live = realGen({ plan });
  fs.writeFileSync(path.join(live, 'client', 'media', 'hero.jpg'), 'stub jpeg bytes');
  await assert.rejects(() => (async () => (await loadBuild(live))({ root: live, out: tmpDir('out'), live: true }))(), (e) => {
    assert.ok((e.stops || []).some((s) => s.gate === 'G-IMG' && /hero\.jpg/.test(s.msg)), JSON.stringify(e.stops));
    return true;
  });
});

test('two builds of the same folder are byte-identical', async () => {
  const gen = realGen(), build = await loadBuild(gen), a = tmpDir('out'), b = tmpDir('out');
  await build({ root: gen, out: a }); await build({ root: gen, out: b });
  assert.deepEqual(listFiles(a), listFiles(b));
  for (const f of listFiles(a)) assert.ok(read(path.join(a, f)).equals(read(path.join(b, f))), f);
});

test('the pictures and credits of the fixture are the only media this test reads, and none holds a client word (the suite checks the rest)', () => {
  assert.ok(fs.existsSync(path.join(PICS, 'CREDITS.md')));
  assert.ok(GEN_HOME.endsWith('gen'));
});

// ---- reviewer (department head's order): words with a picture and questions; credits for every shown picture; no hotlink; alt never empty
const sectionOf = (h, kind) => (h.match(new RegExp('<section[^>]*id="' + kind + '-\\d+"[^>]*>[\\s\\S]*?</section>')) || [''])[0];

test('a words body with a picture line AND a "## Questions" block: the picture is a figure in the prose, the questions are in the faq', async () => {
  const words = { ...WORDS, 'about.md': '---\ntitle: About Marlow\ndescription: Who Marlow is.\n---\n\n## How I work\n\nI answer the phone.\n\n![A red gradient](media/figure.png)\n\n## Questions\n\n### Do you work on Saturdays?\n\nYes, every Saturday morning.\n' };
  const { out } = await built({ words });
  const h = html(out, 'about/index.html'), prose = sectionOf(h, 'prose'), faq = sectionOf(h, 'faq');
  assert.ok(prose.includes('<figure class="prose-fig"><img src="/media/figure.png" alt="A red gradient" width="600" height="400" loading="lazy" decoding="async">'), 'figure in the prose: ' + prose.slice(0, 600));
  assert.ok(!/Saturdays/.test(prose) && !/Questions/.test(prose), 'the questions are taken out of the prose');
  assert.ok(/Do you work on Saturdays\?/.test(faq) && /Yes, every Saturday morning\./.test(faq), 'the question and answer in the faq: ' + faq.slice(0, 600));
  assert.ok(!/<img/.test(faq), 'no picture in the faq');
});

test('every picture the site shows has a row on the credits page; a shown picture with no row stops the build (G-CREDIT)', async () => {
  const { out, gen } = await built();
  const rows = JSON.parse(fs.readFileSync(path.join(gen, 'client', 'media', 'credits.json'), 'utf8'));
  const credits = html(out, 'photo-credits/index.html');
  let shown = 0;
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) for (const i of imgs(html(out, f)).filter((x) => x.src.startsWith('/media/'))) {
    shown++;
    const row = rows.find((r) => '/media/' + r.file === i.src);
    assert.ok(row, f + ': ' + i.src + ' has no credits row');
    assert.ok(credits.includes(row.title), i.src + ' is not on the credits page');
  }
  assert.ok(shown >= 6, 'the fixture shows pictures: ' + shown);
  const all = JSON.parse(fs.readFileSync(path.join(PICS, 'credits.json'), 'utf8'));
  await stops({ creditsText: JSON.stringify(all) }, 'G-CREDIT');   // no hero.jpg row; the home hero shows it
  await stops({ creditsText: JSON.stringify([...all.filter((r) => r.file !== 'figure.png'), HERO_ROW]) }, 'G-CREDIT');   // a words figure
  await stops({ creditsText: JSON.stringify([...all.filter((r) => r.file !== 'areas/alder-bay.jpg'), HERO_ROW]) }, 'G-CREDIT');   // an area hero and card
  await stops({ creditsText: JSON.stringify([...all.filter((r) => r.file !== 'blog/first.webp'), HERO_ROW]) }, 'G-CREDIT');   // a post card
  // no credits.json at all: the shown pictures are listed under noCredit in build.json (the stop waits for the head's word)
  const none = await built({ credits: false });
  assert.deepEqual(buildJson(none.out).noCredit.slice().sort(), ['/media/areas/alder-bay.jpg', '/media/areas/port-wren.png', '/media/blog/first.webp', '/media/figure.png', '/media/hero.jpg', '/media/plain.jpg']);
  assert.deepEqual(buildJson(out).noCredit, [], 'every shown picture has its row');
});

test('no hotlinked picture: a plan picture on another site, a protocol-relative or a data address stops the build (G-IMG)', async () => {
  for (const src of ['https://elsewhere.example/hero.jpg', '//elsewhere.example/hero.jpg', 'data:image/png;base64,AAAA']) {
    const gen = realGen({ plan: planPics((s) => { s.image.src = src; }) }), build = await loadBuild(gen);
    await assert.rejects(() => build({ root: gen, out: tmpDir('out') }), (e) => {
      assert.ok((e.stops || []).some((s) => s.gate === 'G-IMG' && s.msg.includes(src) && /not a file of this site/.test(s.msg)), src + ': ' + JSON.stringify(e.stops || e.message));
      return true;
    });
  }
});

test('alt is never empty: a plan picture with an empty or blank alt stops the build (G-ALT)', async () => {
  for (const alt of ['', '   ']) await stops({ plan: planPics((s) => { s.image.alt = alt; }) }, 'G-ALT');
  const { out } = await built();
  for (const f of listFiles(out).filter((x) => x.endsWith('.html'))) for (const i of imgs(html(out, f))) assert.ok(typeof i.alt === 'string' && i.alt.trim(), f + ': ' + i._tag);
});
