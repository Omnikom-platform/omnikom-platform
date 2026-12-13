// CORE-SEO: structured data for every page type, and a family member that carries its own questions.
// Run: node --test factory/gen/test/core-seo.test.mjs   Mutants and the red lines are in the job's build.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeStubGen, tmpDir, seedPlan, STUB_WORDS } from './stubs/make-stub-gen.mjs';
import { parseWords } from '../core/lib/words.mjs';
import { runGates } from '../core/lib/gates.mjs';
import { businessNode, businessType } from '../core/lib/ld.mjs';

const URL0 = 'https://marlow.example';
const clone = (x) => JSON.parse(JSON.stringify(x));

// every JSON-LD node of a built page, the @graph unpacked; also the raw block texts
function blocks(html) { return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]); }
function nodes(html) {
  const out = [];
  for (const b of blocks(html)) { const j = JSON.parse(b); if (j['@graph']) out.push(...j['@graph']); else out.push(j); }
  return out;
}
const ofType = (html, t) => nodes(html).filter((n) => n['@type'] === t);

async function make({ plan = seedPlan(), words = {}, live = false, siteUrl = URL0 } = {}) {
  const p = clone(plan);
  if (siteUrl) p.site = { url: siteUrl };
  const gen = makeStubGen(tmpDir('seo'), { plan: p, words: { ...STUB_WORDS, ...words } });
  const out = tmpDir('seo-out');
  const { build } = await import(pathToFileURL(path.join(gen, 'core', 'build.mjs')).href + '?t=' + Math.random());
  await build({ root: gen, out, live });
  return (route) => fs.readFileSync(path.join(out, route.endsWith('.html') ? route : route + 'index.html'), 'utf8');
}

const GUIDE = { route: '/guides/first-home/', type: 'guide', title: 'First home guide', description: 'What to do before your first offer.', h1: 'First home guide', phrase: { text: 'first home guide', source: 'fixture' }, channel: 'organic-city', form: null };
const ORPHAN = { route: '/notes/deep/page/', type: 'guide', title: 'A deep note', description: 'A page whose parent is not in the plan.', h1: 'A deep note', phrase: { text: 'deep note', source: 'fixture' }, channel: 'organic-city', form: null };
function planWith(...pages) { const p = seedPlan(); p.pages.push(...pages); return p; }

// ---- 1. breadcrumbs ----------------------------------------------------------------------------------------------
test('every page has one BreadcrumbList: home, the parent hub when the plan has it, the page', async () => {
  const get = await make({ plan: planWith(ORPHAN) });
  const crumb = (route) => { const l = ofType(get(route), 'BreadcrumbList'); assert.equal(l.length, 1, route + ': one BreadcrumbList'); return l[0].itemListElement; };
  const names = (route) => crumb(route).map((i) => i.item + ' ' + i.name);
  let c = crumb('/buy/alder-bay/');
  assert.deepEqual(c.map((i) => i.position), [1, 2, 3]);
  assert.deepEqual(c.map((i) => i.item), [URL0 + '/', URL0 + '/buy/', URL0 + '/buy/alder-bay/']);
  assert.equal(c[0].name, 'Home');
  assert.equal(c[2].name, 'Buying a home in Alder Bay', 'the page is named by its h1');
  assert.equal(crumb('/buy/alder-bay/')[1].name, 'Buy', 'a parent is named like the menu names it');
  assert.equal(crumb('/').length, 1, 'home: just home');
  assert.deepEqual(crumb('/about/').map((i) => i.item), [URL0 + '/', URL0 + '/about/']);
  assert.deepEqual(crumb('/blog/').map((i) => i.item), [URL0 + '/', URL0 + '/blog/']);
  assert.deepEqual(crumb('/areas/port-wren/').map((i) => i.item), [URL0 + '/', URL0 + '/areas/', URL0 + '/areas/port-wren/']);
  assert.deepEqual(crumb('/notes/deep/page/').map((i) => i.item), [URL0 + '/', URL0 + '/notes/deep/page/'], 'no parent hub in the plan, no parent crumb: ' + names('/notes/deep/page/'));
  assert.deepEqual(crumb('/404.html').map((i) => i.item), [URL0 + '/', URL0 + '/404.html']);
});

test('breadcrumbs of a plan with no site url use the routes', async () => {
  const get = await make({ siteUrl: '' });
  assert.deepEqual(ofType(get('/buy/alder-bay/'), 'BreadcrumbList')[0].itemListElement.map((i) => i.item), ['/', '/buy/', '/buy/alder-bay/']);
});

// ---- 2. the business node ----------------------------------------------------------------------------------------
test('home, about and contact carry one business node from the plan; no other page does', async () => {
  const get = await make();
  for (const r of ['/', '/about/', '/contact/']) {
    const b = ofType(get(r), 'RealEstateAgent');
    assert.equal(b.length, 1, r + ': one RealEstateAgent');
    assert.equal(b[0].name, 'Marlow Finch Homes');
    assert.equal(b[0].url, URL0 + '/');
    assert.match(b[0].telephone, /555.*010.*0142/);
    assert.deepEqual(b[0].address, { '@type': 'PostalAddress', streetAddress: '18 Tern Street, Suite 2', addressLocality: 'Alder Bay', addressRegion: 'OR', postalCode: '97000' });
    assert.deepEqual(b[0].areaServed.map((a) => a.name), ['Alder Bay', 'Port Wren', 'Quince Hollow']);
    assert.deepEqual(b[0].sameAs, ['https://instagram.example/marlowfinch']);
  }
  for (const r of ['/buy/', '/sell/', '/blog/', '/privacy/', '/areas/', '/buy/alder-bay/', '/home-value/']) {
    assert.equal(nodes(get(r)).filter((n) => n['@type'] !== 'BreadcrumbList' && n['@type'] !== 'FAQPage').length, 0, r + ' has no business node');
  }
});

test('the @type comes from the client kind; an unknown kind is LocalBusiness', async () => {
  const dental = clone(seedPlan()); dental.client.kind = 'dental-practice';
  assert.equal(ofType((await make({ plan: dental }))('/'), 'Dentist').length, 1);
  const odd = clone(seedPlan()); odd.client.kind = 'kite-shop';
  assert.equal(ofType((await make({ plan: odd }))('/'), 'LocalBusiness').length, 1);
});

test('R17: no rating, review, price or opening hours is ever written, and a missing fact is a missing key', async () => {
  const get = await make();
  const b = ofType(get('/'), 'RealEstateAgent')[0];
  for (const k of ['aggregateRating', 'review', 'reviews', 'priceRange', 'openingHours', 'openingHoursSpecification']) assert.ok(!(k in b), k + ' must not be written');
  assert.ok(!/aggregateRating|"review"|priceRange|openingHours/.test(blocks(get('/')).join('')), 'not anywhere in the home blocks (the plan has a review and hours)');
  const bare = clone(seedPlan());
  const c = bare.client; delete c.contact.phone; delete c.contact.address; delete c.contact.hours; c.social = [];
  const g2 = await make({ plan: bare, siteUrl: '' });
  const n = ofType(g2('/contact/'), 'RealEstateAgent')[0];
  assert.deepEqual(Object.keys(n).sort(), ['@type', 'areaServed', 'name'], 'only what the plan holds');
  assert.deepEqual(Object.keys(businessNode({ kind: 'x', name: 'N', base: '', phone: '', address: null, areas: [], social: [] })).sort(), ['@type', 'name']);
});

// ---- 3. Article ----------------------------------------------------------------------------------------------------
test('guide and post pages carry an Article: headline is the h1, author the client, dates only when the words give them', async () => {
  const get = await make({
    plan: planWith(GUIDE),
    words: {
      'guides__first-home.md': '---\ntitle: First home guide\ndescription: What to do before your first offer.\nh1: Your first home, step by step\ndate: 2026-03-02\nmodified: 2026-04-10\n---\n\nStart with a budget.\n',
      'blog__first-note.md': '---\ntitle: First note\ndescription: A short note.\nh1: A first note\n---\n\nHello.\n',
      'blog__dated-note.md': '---\ntitle: Dated note\ndescription: A dated note.\ndate: 2026-05-06\n---\n\nHello again.\n',
    },
  });
  const a = ofType(get('/guides/first-home/'), 'Article');
  assert.equal(a.length, 1);
  assert.equal(a[0].headline, 'Your first home, step by step');
  assert.equal(a[0].description, 'What to do before your first offer.');
  assert.deepEqual(a[0].author, { '@type': 'Organization', name: 'Marlow Finch Homes' });
  assert.equal(a[0].datePublished, '2026-03-02');
  assert.equal(a[0].dateModified, '2026-04-10');
  assert.equal(a[0].mainEntityOfPage, URL0 + '/guides/first-home/');
  const p = ofType(get('/blog/first-note/'), 'Article')[0];
  assert.equal(p.headline, 'A first note');
  assert.ok(!('datePublished' in p) && !('dateModified' in p), 'no date in the words, no date in the data');
  const d = ofType(get('/blog/dated-note/'), 'Article')[0];
  assert.equal(d.datePublished, '2026-05-06');
  assert.ok(!('dateModified' in d));
  for (const r of ['/', '/about/', '/buy/', '/blog/', '/buy/alder-bay/']) assert.equal(ofType(get(r), 'Article').length, 0, r + ' is not an article');
  for (const r of ['/guides/first-home/', '/blog/first-note/']) assert.equal(nodes(get(r)).filter((n) => n['@type'] === 'RealEstateAgent').length, 0, r + ' has no business node');
});

// ---- 4. a page carries its own questions ----------------------------------------------------------------------------
const BLOCK = '\n## Questions\n\n### Is {area} a good place to start?\nYes. It has small homes near the water.\nSecond line of the same answer, with a [link](/contact/) and **bold**.\n\n### How long does a purchase take in {area}?\n{{fact:weeks}} from offer to keys.\n';

test('words: the Questions block is taken out of the prose and returned as questions', () => {
  const t = '---\ntitle: T\ndescription: D\n---\n\nIntro text.\n\n## What it takes\n\nProse stays.\n' + BLOCK + '\n## After the block\n\nMore prose.\n';
  const w = parseWords(t, { route: '/x/', facts: { '/x/': { weeks: 'About six weeks' } }, name: 'x', area: { name: 'Port Wren', region: 'OR' } });
  assert.deepEqual(w.questions, [
    { q: 'Is Port Wren a good place to start?', a: 'Yes. It has small homes near the water. Second line of the same answer, with a link and bold.' },
    { q: 'How long does a purchase take in Port Wren?', a: 'About six weeks from offer to keys.' },
  ]);
  assert.ok(!/Questions|good place to start|keys/.test(w.html), 'the block is not in the prose: ' + w.html);
  assert.match(w.html, /Prose stays/); assert.match(w.html, /After the block/); assert.match(w.html, /More prose/);
  assert.deepEqual(parseWords('---\ntitle: T\n---\n\nJust prose.\n', { route: '/x/', name: 'x' }).questions, []);
});

test('words: a question with no answer, or text before the first question, stops the build (G-WORDS)', () => {
  const stopOn = (body, re) => assert.throws(() => parseWords('---\ntitle: T\n---\n' + body, { route: '/x/', name: 'x.md' }), (e) => e.gate === 'G-WORDS' && re.test(e.message));
  stopOn('\n## Questions\n\n### Lonely question?\n\n### Next?\nAn answer.\n', /Lonely question/);
  stopOn('\n## Questions\n\nA stray line.\n\n### Q?\nA.\n', /before the first question/);
});

test('a family member renders its own faq section and FAQPage; a member with none renders neither', async () => {
  const get = await make({ words: { 'buy__alder-bay.md': STUB_WORDS['buy__alder-bay.md'] + BLOCK } });
  const own = get('/buy/alder-bay/');
  assert.equal((own.match(/<details>/g) || []).length, 2);
  assert.match(own, /Is Alder Bay a good place to start\?/);
  assert.equal(ofType(own, 'FAQPage').length, 1);
  assert.deepEqual(ofType(own, 'FAQPage')[0].mainEntity.map((q) => q.name), ['Is Alder Bay a good place to start?', 'How long does a purchase take in Alder Bay?']);
  assert.ok(!/<h[2-4] id="(questions|is-alder-bay)/.test(own), 'the questions are not also in the prose');
  const none = get('/buy/port-wren/');
  assert.ok(!/<details>/.test(none) && !/faq-sec/.test(none), 'no faq section');
  assert.equal(ofType(none, 'FAQPage').length, 0);
});

test('the same block works on a page whose plan has no faq section, and adds to a plan faq that has items', async () => {
  const get = await make({ words: { 'sell.md': '---\ntitle: Sell your home\ndescription: Selling with a local agent.\n---\n\nSell with a plan.\n' + BLOCK.replace('{{fact:weeks}}', 'Six weeks'), 'index.md': STUB_WORDS['index.md'] + '\n## Questions\n\n### Does it cost to call?\nNo.\n' }, plan: (() => { const p = seedPlan(); return p; })() });
  const sell = get('/sell/');
  assert.equal((sell.match(/<details>/g) || []).length, 2, 'a faq section is added');
  assert.equal(ofType(sell, 'FAQPage').length, 1);
  const home = get('/');
  assert.deepEqual(ofType(home, 'FAQPage')[0].mainEntity.map((q) => q.name), ['What does a first call cover?', 'Does it cost to call?'], 'the plan items first, the words after');
  assert.equal((home.match(/<details>/g) || []).length, 2);
});

// ---- 5. valid, escaped JSON-LD and the gate G-LD ------------------------------------------------------------------------
test('every block parses; a </script> in a value cannot close the tag', async () => {
  const evil = 'Do not </script><script>alert(1)</script> or & <b> ' + String.fromCharCode(0x2028);
  const get = await make({
    plan: planWith(GUIDE),
    words: {
      'guides__first-home.md': '---\ntitle: First home guide\ndescription: What to do.\nh1: ' + evil.replace(String.fromCharCode(0x2028), '') + '\n---\n\nBody.\n',
      'buy__alder-bay.md': STUB_WORDS['buy__alder-bay.md'] + '\n## Questions\n\n### Q with </script> inside?\nAnswer with </script><img src=x> inside.\n',
    },
  });
  for (const r of ['/guides/first-home/', '/buy/alder-bay/', '/', '/contact/']) {
    const html = get(r);
    const bs = blocks(html);
    assert.ok(bs.length >= 1, r + ' has a block');
    for (const b of bs) { assert.doesNotThrow(() => JSON.parse(b), r); assert.ok(!/[<>&]/.test(b), r + ': no raw < > & in a block'); }
    assert.equal((html.match(/<script type="application\/ld\+json">/g) || []).length, bs.length);
    assert.ok(!/<script>alert/.test(html), r + ': the injected script is not live');
  }
  assert.equal(ofType(get('/guides/first-home/'), 'Article')[0].headline, 'Do not </script><script>alert(1)</script> or & <b>', 'the value comes back exactly');
  assert.equal(ofType(get('/buy/alder-bay/'), 'FAQPage')[0].mainEntity[0].acceptedAnswer.text, 'Answer with </script><img src=x> inside.');
});

test('G-LD: a block that does not parse stops the build; good blocks and pages with none pass', () => {
  const page = (inner) => '<!doctype html><html><head><title>t</title><meta name="description" content="d"><meta name="robots" content="noindex, nofollow">' + inner + '</head><body><h1>x</h1><footer><p class="powered"><a href="https://omnikom.io/" target="_blank" rel="noopener">Powered by <img src="/assets/omnikom-logo.png" alt="Omnikom"></a></p></footer></body></html>';
  const run = (html) => runGates({ pages: [{ route: '/x/', type: 'guide', html }], routes: new Set(['/x/']), files: new Set(['/assets/omnikom-logo.png']), css: [], live: false, siteUrl: '', claims: [], legalMissing: [], gaps: [], lockProblems: [] });
  const LD = (t) => '<script type="application/ld+json">' + t + '</script>';
  assert.deepEqual(run(page(LD('{"@context":"https://schema.org","@type":"Thing"}'))).stops, []);
  assert.deepEqual(run(page('')).stops, []);
  for (const bad of ['{"@context":', '{not json}', '', '{"@context":"https://schema.org","@type":"Thing"} trailing', '{"a":"</scr' ]) {
    const r = run(page(LD(bad)));
    assert.deepEqual(r.stops.map((s) => s.gate), ['G-LD'], JSON.stringify(bad));
    assert.equal(r.stops[0].route, '/x/');
  }
  assert.deepEqual(run(page(LD('{"a":"ok"}') + LD('{"b":'))).stops.map((s) => s.gate), ['G-LD'], 'the second block is checked too');
});

// ---- reviewer: R17 through odd plan keys, and the @type table ------------------------------------------------------------
test('R17: no plan key can put a rating, review count, price, award or hours on the business node', async () => {
  const odd = clone(seedPlan()), c = odd.client;
  Object.assign(c, { aggregateRating: { ratingValue: 5, reviewCount: 99 }, rating: 4.9, reviewCount: 120, review: [{ text: 'great' }], reviews: 3,
    priceRange: '$$$', price: '1%', award: 'Best agent', awards: ['Top 1%'], openingHours: 'Mo-Fr 09:00-17:00', jsonld: { aggregateRating: { ratingValue: 5 } }, schema: { award: 'x' } });
  c.contact.address = Object.assign({}, c.contact.address, { aggregateRating: { ratingValue: 5 }, award: 'x' });
  c.social = (c.social || []).map((s) => Object.assign({}, s, { rating: 5 }));
  odd.areas = odd.areas.map((a) => Object.assign({}, a, { award: 'x', reviewCount: 9 }));
  const get = await make({ plan: odd });
  const keys = (x, out = []) => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { out.push(k); keys(v, out); } return out; };
  for (const r of ['/', '/about/', '/contact/']) {
    const b = ofType(get(r), 'RealEstateAgent');
    assert.equal(b.length, 1, r);
    assert.deepEqual(Object.keys(b[0]).filter((k) => !['@type', 'name', 'url', 'telephone', 'address', 'areaServed', 'sameAs'].includes(k)), [], r + ': only the listed keys');
    const bad = keys(nodes(get(r))).filter((k) => /rating|review|price|award|offer|opening/i.test(k));
    assert.deepEqual(bad, [], r + ': no rating, review, price, award or hours key anywhere in its JSON-LD');
  }
});

test('the @type table: real-estate-agent is RealEstateAgent; unknown, empty and Object.prototype names are LocalBusiness', async () => {
  assert.equal(businessType('real-estate-agent'), 'RealEstateAgent');
  for (const k of ['kite-shop', '', undefined, null, 'constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(businessType(k), 'LocalBusiness', String(k));
  const p = clone(seedPlan()); p.client.kind = 'constructor';
  assert.equal(ofType((await make({ plan: p }))('/'), 'LocalBusiness').length, 1, 'a kind named like an Object.prototype key still writes a LocalBusiness');
});

test('the block fills a plan faq section that has no items; without the block that section is dropped', async () => {
  const PG = { ...GUIDE, route: '/guides/empty-faq/', title: 'Empty faq guide', h1: 'Empty faq guide', sections: [{ kind: 'hero' }, { kind: 'prose' }, { kind: 'faq', heading: 'Ask us' }] };
  const PG2 = { ...PG, route: '/guides/no-block/', title: 'No block guide', h1: 'No block guide' };
  const get = await make({ plan: planWith(PG, PG2), words: {
    'guides__empty-faq.md': '---\ntitle: Empty faq guide\ndescription: A guide.\n---\n\nBefore.\n\n## Questions\n\n### Is it free?\nYes.\n\n## After\n\nAfter text.\n',
    'guides__no-block.md': '---\ntitle: No block guide\ndescription: A guide.\n---\n\nOnly prose.\n',
  } });
  const a = get('/guides/empty-faq/');
  assert.equal((a.match(/<details>/g) || []).length, 1);
  assert.match(a, /Ask us/);
  assert.deepEqual(ofType(a, 'FAQPage')[0].mainEntity.map((q) => q.name), ['Is it free?']);
  assert.match(a, /Before\./); assert.match(a, /After text\./);
  const b = get('/guides/no-block/');
  assert.ok(!/<details>/.test(b)); assert.equal(ofType(b, 'FAQPage').length, 0);
});
