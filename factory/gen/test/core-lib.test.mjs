// CORE-MACHINE: the pure parts of the core: routes, types, words, markdown, the view (SEAMS sections 7 and 8).
// Run: node --test factory/gen/test/core-lib.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { expandRoutes, collectionEntries, fillArea } from '../core/lib/routes.mjs';
import { TYPES, defaultSections } from '../core/lib/types.mjs';
import { wordsName, parseWords, markdown } from '../core/lib/words.mjs';
import { siteView, menusFor, pageView, makeIndex } from '../core/lib/view.mjs';
import { seedPlan } from './stubs/make-stub-gen.mjs';

const keys = (o) => Object.keys(o).sort();

test('routes: the pages, then each family over its areas (11 + 3 + 2 = 16), the 404 stays a file', () => {
  const e = expandRoutes(seedPlan());
  assert.equal(e.length, 16);
  assert.deepEqual(e.slice(11).map((x) => x.route), ['/buy/alder-bay/', '/buy/port-wren/', '/buy/quince-hollow/', '/areas/alder-bay/', '/areas/port-wren/']);
  assert.equal(e.find((x) => x.route === '/404.html').type, 'notfound');
  const fam = e.find((x) => x.route === '/buy/port-wren/');
  assert.deepEqual(fam.area, { slug: 'port-wren', name: 'Port Wren', region: 'OR' });
  assert.equal(fam.type, 'service-area');
  assert.equal(fam.page.service, 'buy');
  assert.equal(e[0].area, null);
});

test('routes: a duplicate route and a family that names an unknown area stop with G-ROUTE', () => {
  const p = seedPlan();
  p.families[1].pattern = '/buy/{area}/';
  assert.throws(() => expandRoutes(p), (x) => x.gate === 'G-ROUTE' && /duplicate/.test(x.message));
  const q = seedPlan();
  q.families[1].areas = ['nowhere'];
  assert.throws(() => expandRoutes(q), (x) => x.gate === 'G-ROUTE' && /nowhere/.test(x.message));
});

test('routes: a collection item page per words file named like its pattern, in name order', () => {
  const c = collectionEntries(seedPlan(), ['blog__b-note', 'blog__a-note', 'about', 'buy__alder-bay']);
  assert.deepEqual(c.map((x) => x.route), ['/blog/a-note/', '/blog/b-note/']);
  assert.equal(c[0].type, 'post');
  assert.equal(c[0].page.collection, 'posts');
});

test('fillArea replaces {area} and {region} deeply and leaves other text alone', () => {
  const a = { name: 'Port Wren', region: 'OR' };
  assert.deepEqual(fillArea({ a: 'In {area}, {region}', b: ['{area}', 3, null], c: { d: '{x}' } }, a), { a: 'In Port Wren, OR', b: ['Port Wren', 3, null], c: { d: '{x}' } });
  assert.deepEqual(fillArea('{area}', null), '{area}');
});

test('types: 19 page types, each with a default section list that starts with a hero; unknown type stops', () => {
  assert.equal(TYPES.length, 19);
  for (const t of ['home', 'about', 'service', 'service-area', 'area', 'areas-hub', 'guide', 'posts-hub', 'post', 'items-hub', 'item', 'team', 'profile', 'tool', 'reviews', 'faq', 'contact', 'legal', 'notfound']) {
    assert.ok(TYPES.includes(t), t);
    assert.equal(defaultSections(t)[0].kind, 'hero', t);
  }
  assert.notEqual(defaultSections('home'), defaultSections('home'), 'a copy each time');
  assert.throws(() => defaultSections('nope'), (x) => x.gate === 'G-TYPE');
});

test('words: the file name of a route', () => {
  assert.equal(wordsName('/'), 'index');
  assert.equal(wordsName('/buy/union-city/'), 'buy__union-city');
  assert.equal(wordsName('/about/'), 'about');
  assert.equal(wordsName('/404.html'), '404');
});

const SAMPLE = '---\ntitle: "Quoted title"\nmeta: A description via the meta key\nh1: Heading one\nsearch: x\nurl: /x/ (new)\ncheck_words: a\nform: askBand\nstatus: written\n---\n\n# Dropped heading\n\nHero lede: The lede line.\nPlacement: nowhere\n\nBody with {{fact:a}} and {area}.\n\n---\nnotes: {{fact:never}}\n';
test('words: front matter (extra keys kept, meta read as description, quotes stripped), body cut at the --- line, fact tokens, area', () => {
  const w = parseWords(SAMPLE, { route: '/x/', facts: { '/x/': { a: 'fifty' } }, name: 'x', area: { name: 'Port Wren', region: 'OR' } });
  assert.equal(w.fm.title, 'Quoted title');
  assert.equal(w.fm.description, 'A description via the meta key');
  assert.equal(w.fm.h1, 'Heading one');
  assert.equal(w.fm.status, 'written');
  assert.equal(w.lede, 'The lede line.');
  assert.match(w.body, /Body with fifty and Port Wren\./);
  assert.ok(!w.body.includes('never'));
  assert.ok(!w.html.includes('Dropped heading') && !w.html.includes('Hero lede') && !w.html.includes('Placement'));
  assert.equal(w.html, '<p>Body with fifty and Port Wren.</p>');
});

test('words: an unknown fact key stops with G-FACT naming the route and the key; no front matter stops with G-WORDS', () => {
  assert.throws(() => parseWords(SAMPLE, { route: '/x/', facts: {}, name: 'x' }), (e) => e.gate === 'G-FACT' && /\/x\//.test(e.message) && /\ba\b/.test(e.message));
  assert.throws(() => parseWords('no front matter', { route: '/x/', facts: {}, name: 'x' }), (e) => e.gate === 'G-WORDS');
});

test('markdown: h2-h4 with unique ids, lists, tables, quotes, bold, italic, links, bare addresses, escaping', () => {
  const h = markdown('## One\n\ntext\n\n## One\n\n### Sub *part*\n\n#### Deep\n\n1. a\n2. b\n\n- x\n- y\n\n> quoted\n> line\n\n| A | B |\n| - | - |\n| 1 | **2** |\n\nA [link](/buy/) and https://example.org/a, and <script>x</script> & _it_.');
  assert.match(h, /<h2 id="one">One<\/h2>/);
  assert.match(h, /<h2 id="one-2">One<\/h2>/);
  assert.match(h, /<h3 id="sub-part">Sub <em>part<\/em><\/h3>/);
  assert.match(h, /<h4 id="deep">Deep<\/h4>/);
  assert.match(h, /<ol><li>a<\/li><li>b<\/li><\/ol>/);
  assert.match(h, /<ul><li>x<\/li><li>y<\/li><\/ul>/);
  assert.match(h, /<blockquote><p>quoted line<\/p><\/blockquote>/);
  assert.match(h, /<table>.*<th scope="col">A<\/th>.*<td>1<\/td><td><strong>2<\/strong><\/td>/s);
  assert.match(h, /<a href="\/buy\/">link<\/a>/);
  assert.match(h, /<a href="https:\/\/example\.org\/a">example\.org<\/a>,/);
  assert.match(h, /&lt;script&gt;x&lt;\/script&gt; &amp; <em>it<\/em>/);
  assert.ok(!/<script/.test(h));
});

test('markdown: a javascript: link is not a link; a table without its head line stops', () => {
  assert.ok(!/href="javascript/i.test(markdown('[x](javascript:alert(1))')));
  assert.throws(() => markdown('| A | B |\n| 1 | 2 |'), (e) => e.gate === 'G-WORDS');
});

// ---- the view -------------------------------------------------------------------------------------------------
function view(plan, route, { words = null, live = false, collections = new Map() } = {}) {
  const entries = expandRoutes(plan);
  const index = makeIndex(plan, entries);
  const entry = entries.find((x) => x.route === route);
  return pageView({ plan, entry, words, live, siteUrl: plan.site && plan.site.url || '', index, collections });
}

test('view: site has every key of SEAMS section 7, defaults filled, phone and address shaped, MISSING line text', () => {
  const s = siteView(seedPlan(), { live: false });
  assert.deepEqual(keys(s), ['address', 'badges', 'css', 'draft', 'email', 'hours', 'js', 'lang', 'legalLines', 'name', 'phone', 'powered', 'social', 'year']);
  assert.equal(s.name, 'Marlow Finch Homes');
  assert.equal(s.draft, true);
  assert.equal(s.year, '2026');
  assert.deepEqual(s.phone, { display: '(555) 010-0142', href: 'tel:+15550100142' });
  assert.deepEqual(s.email, { display: 'hello@marlowfinch.example', href: 'mailto:hello@marlowfinch.example' });
  assert.deepEqual(s.address, { street: '18 Tern Street, Suite 2', city: 'Alder Bay', region: 'OR', postal: '97000', line: '18 Tern Street, Suite 2, Alder Bay, OR 97000' });
  assert.equal(s.hours, 'Mon-Sat 9:00-18:00');
  assert.deepEqual(s.social, [{ label: 'Instagram', href: 'https://instagram.example/marlowfinch' }]);
  assert.deepEqual(s.legalLines[0], { id: 'licence', text: 'Marlow Finch, OR licence 000000001', missing: false, question: '' });
  assert.deepEqual(s.legalLines[1], { id: 'broker', text: 'MISSING: What is the licensed name and number of the supervising broker?', missing: true, question: 'What is the licensed name and number of the supervising broker?' });
  assert.deepEqual(s.badges, [{ id: 'equal-housing', label: 'Equal Housing Opportunity' }]);
  assert.deepEqual(s.css, ['/assets/tokens.css', '/assets/site.css']);
  assert.equal(s.js, '/assets/site.js');
  assert.deepEqual(s.powered, { href: 'https://omnikom.io/', logo: '/assets/omnikom-logo.png', label: 'Powered by' });
  assert.deepEqual(siteView(seedPlan(), { live: true, clientCss: true }).css, ['/assets/tokens.css', '/assets/site.css', '/assets/client.css']);
});

test('view: a site with no phone, email, address gives false, never a missing key', () => {
  const p = seedPlan();
  delete p.client.contact;
  const s = siteView(p, { live: true });
  assert.equal(s.phone, false); assert.equal(s.email, false); assert.equal(s.address, false); assert.equal(s.hours, '');
  assert.equal(s.draft, false);
});

test('view: menus per page, current flag, hasChildren, cta false when absent', () => {
  const m = menusFor(seedPlan(), '/buy/alder-bay/');
  assert.deepEqual(keys(m), ['footer', 'header']);
  assert.deepEqual(keys(m.header), ['cta', 'items', 'mega']);
  assert.equal(m.header.mega, true);
  assert.deepEqual(keys(m.header.items[0]), ['children', 'current', 'hasChildren', 'href', 'label']);
  assert.equal(m.header.items[0].current, true, '/buy/ is current on /buy/alder-bay/');
  assert.equal(m.header.items[1].current, false);
  assert.equal(m.header.items[0].hasChildren, true);
  assert.equal(m.header.items[1].hasChildren, false);
  assert.deepEqual(m.header.cta, { label: 'Contact', href: '/contact/' });
  assert.deepEqual(keys(m.footer), ['columns', 'legal']);
  const p = seedPlan(); delete p.menus.header.cta;
  assert.equal(menusFor(p, '/').header.cta, false);
  assert.equal(menusFor(p, '/').header.items.every((i) => (i.href === '/' ? i.current : !i.current)), true);
});

test('view: page has every key; area pages replace {area} and {region}; draft note; canonical only when live', () => {
  const p = view(seedPlan(), '/buy/port-wren/').page;
  assert.deepEqual(keys(p), ['area', 'bodyClass', 'canonical', 'description', 'draftNote', 'h1', 'jsonld', 'noindex', 'route', 'title', 'type']);
  assert.equal(p.title, 'Buy a home in Port Wren, OR | Marlow Finch Homes');
  assert.equal(p.h1, 'Buying a home in Port Wren');
  assert.equal(p.bodyClass, 'page-service-area');
  assert.deepEqual(p.area, { slug: 'port-wren', name: 'Port Wren', region: 'OR' });
  assert.equal(p.noindex, true);
  assert.equal(p.canonical, '');
  assert.equal(p.draftNote, 'This is a draft. Forms on it do not send.');
  const plan = seedPlan(); plan.site = { url: 'https://marlow.example/' };
  const l = view(plan, '/buy/port-wren/', { live: true }).page;
  assert.equal(l.canonical, 'https://marlow.example/buy/port-wren/');
  assert.equal(l.noindex, false);
  assert.equal(l.draftNote, '');
  assert.equal(view(plan, '/', { live: true }).page.canonical, 'https://marlow.example/');
  assert.equal(view(plan, '/404.html', { live: true }).page.noindex, true);
  assert.equal(view(plan, '/404.html', { live: true }).page.canonical, '');
  assert.equal(view(seedPlan(), '/').page.area, false);
});

test('view: words override title, description, h1 and the hero sub; the words html fills the first prose section', () => {
  const w = parseWords('---\ntitle: Own title\ndescription: Own description\nh1: Own h1\n---\n\nHero lede: Own lede.\n\nBody.\n', { route: '/about/', facts: {}, name: 'about' });
  const v = view(seedPlan(), '/about/', { words: w });
  assert.equal(v.page.title, 'Own title'); assert.equal(v.page.description, 'Own description'); assert.equal(v.page.h1, 'Own h1');
  assert.equal(v.sections[0].heading, 'Own h1');
  assert.equal(v.sections[0].sub, 'Own lede.');
  assert.equal(v.sections[1].kind, 'prose');
  assert.equal(v.sections[1].html, '<p>Body.</p>');
  assert.equal(v.gap, false);
});

test('view: a page with no words and a prose section is a gap, and the empty prose is dropped', () => {
  const v = view(seedPlan(), '/sell/');
  assert.equal(v.gap, true);
  assert.deepEqual(v.sections.map((s) => s.kind), ['hero', 'form']);
  assert.deepEqual(v.dropped.map((d) => d.section), ['prose']);
  assert.equal(view(seedPlan(), '/contact/').gap, false);
});

test('view: a page with no hero gets one, so every page has its one h1; ids and first follow the final list', () => {
  const v = view(seedPlan(), '/404.html');
  assert.deepEqual(v.sections.map((s) => [s.kind, s.id, s.first]), [['hero', 'hero-0', true], ['cta', 'cta-1', false]]);
  assert.equal(v.sections[0].heading, 'Page not found');
});

const ALL = [
  { kind: 'hero', eyebrow: 'e', sub: 's', image: { src: '/media/hero.jpg', alt: 'a', credit: 'c' }, cta: { label: 'l', href: '/contact/' }, cta2: { label: 'l2', href: '/about/' } },
  { kind: 'prose' }, { kind: 'services' }, { kind: 'steps', items: [{ title: 't', text: 'x' }, { title: 't2', text: 'x2' }] },
  { kind: 'cards', items: [{ title: 't', text: 'x', href: '/about/', image: { src: '/media/hero.jpg', alt: 'a' } }, { title: 't2', text: 'x2' }] },
  { kind: 'stats', items: [{ value: '12', label: 'years', source: 's' }, { value: '99', label: 'no source' }] },
  { kind: 'areas' }, { kind: 'faq', items: [{ q: 'q', a: 'a' }] },
  { kind: 'reviews', items: [{ text: 't', name: 'n', source: 's' }, { text: 'no source', name: 'n2' }] },
  { kind: 'posts' }, { kind: 'items', empty: 'None yet' }, { kind: 'team' },
  { kind: 'form', form: 'valuation' }, { kind: 'calculator' }, { kind: 'cta', heading: 'h', text: 't', cta: { label: 'l', href: '/contact/' } },
];
function allView(extra = {}) {
  const plan = seedPlan();
  plan.pages.push({ route: '/all/', type: 'guide', title: 'All', description: 'd', h1: 'All', phrase: null, channel: null, form: null, collection: 'posts', sections: ALL, ...extra });
  const coll = new Map([['posts', [{ route: '/blog/a/', title: 'A', description: 'About a', date: '2026-01-02', image: false }]]]);
  return view(plan, '/all/', { collections: coll });
}

test('view: every section kind carries exactly the keys of SEAMS section 7 (all present), plus kind, id, first', () => {
  const v = allView();
  const by = Object.fromEntries(v.sections.map((s) => [s.kind, s]));
  const base = ['first', 'id', 'kind'];
  const want = {
    hero: ['cta', 'cta2', 'eyebrow', 'heading', 'image', 'sub'], prose: ['heading', 'html'], services: ['heading', 'items'], steps: ['heading', 'items'],
    cards: ['heading', 'items'], stats: ['heading', 'items'], areas: ['heading', 'items'], faq: ['heading', 'items'], reviews: ['heading', 'items'],
    posts: ['heading', 'items'], items: ['empty', 'heading', 'items'], team: ['heading', 'items'], form: ['form', 'heading'], calculator: ['calc', 'heading'], cta: ['cta', 'heading', 'phone', 'text'],
  };
  for (const k of Object.keys(want)) if (by[k]) assert.deepEqual(keys(by[k]), [...base, ...want[k]].sort(), k);
  for (const k of ['hero', 'prose'].concat(['services', 'steps', 'cards', 'stats', 'areas', 'faq', 'reviews', 'posts', 'items', 'team', 'form', 'calculator', 'cta'])) {
    if (k === 'prose') continue;   // no words: dropped
    assert.ok(by[k], 'section ' + k + ' is present');
  }
  assert.deepEqual(keys(by.hero.image), ['alt', 'credit', 'height', 'src', 'width']);
  assert.deepEqual(keys(by.hero.cta), ['href', 'label']);
  assert.deepEqual(keys(by.services.items[0]), ['cta', 'href', 'name', 'text']);
  assert.deepEqual(keys(by.steps.items[0]), ['n', 'text', 'title']);
  assert.deepEqual(by.steps.items.map((i) => i.n), [1, 2]);
  assert.deepEqual(keys(by.cards.items[0]), ['href', 'image', 'text', 'title']);
  assert.deepEqual(keys(by.cards.items[0].image), ['alt', 'height', 'src', 'width']);
  assert.equal(by.cards.items[1].image, false);
  assert.deepEqual(keys(by.areas.items[0]), ['href', 'image', 'name']);
  assert.deepEqual(keys(by.faq.items[0]), ['a', 'q']);
  assert.deepEqual(keys(by.posts.items[0]), ['date', 'excerpt', 'href', 'image', 'title']);
  assert.deepEqual(keys(by.items.items[0]), ['href', 'image', 'meta', 'title']);
  assert.deepEqual(keys(by.team.items[0]), ['href', 'image', 'licence', 'name', 'role']);
  assert.deepEqual(keys(by.form.form), ['action', 'consent', 'draftNote', 'fields', 'hidden', 'id', 'submit']);
  assert.deepEqual(keys(by.form.form.fields[0]), ['isInput', 'isSelect', 'isTextarea', 'label', 'name', 'options', 'required', 'type']);
  assert.deepEqual(keys(by.form.form.hidden[0]), ['name', 'value']);
  assert.deepEqual(keys(by.cta.phone), ['display', 'href']);
  v.sections.forEach((s, i) => { assert.equal(s.id, s.kind + '-' + i); assert.equal(s.first, i === 0); });
});

test('view: defaults and drops: services from rhythm, areas hrefs, unsourced stats and reviews dropped and reported, team from people', () => {
  const v = allView();
  const by = Object.fromEntries(v.sections.map((s) => [s.kind, s]));
  assert.deepEqual(by.services.items.map((i) => [i.name, i.text, i.href, i.cta]), [['Buying a home', 'A call, a short list of homes, tours, an offer.', '/buy/', 'Start your search'], ['Selling a home', 'A walk-through, a price, preparation, listing, offers.', '/sell/', 'Get a price']]);
  assert.deepEqual(by.areas.items, [{ name: 'Alder Bay', href: '/areas/alder-bay/', image: false }, { name: 'Port Wren', href: '/areas/port-wren/', image: false }, { name: 'Quince Hollow', href: '', image: false }]);
  assert.deepEqual(by.stats.items, [{ value: '12', label: 'years' }]);
  assert.deepEqual(by.reviews.items, [{ text: 't', name: 'n' }]);
  assert.deepEqual(v.dropped.map((d) => d.section + ':' + d.item).sort(), ['prose:', 'reviews:no source', 'stats:no source']);
  assert.deepEqual(by.team.items, [{ name: 'Marlow Finch', role: 'Principal agent', licence: 'OR 000000001', image: false, href: '' }]);
  assert.deepEqual(by.posts.items, [{ title: 'A', href: '/blog/a/', date: '2026-01-02', excerpt: 'About a', image: false }]);
  assert.equal(by.items.items[0].meta[0], '2026-01-02');
  assert.equal(by.calculator.calc, 'mortgage');
  assert.equal(by.hero.heading, 'All');
  assert.equal(by.cta.phone.href, 'tel:+15550100142');
  const buy = view(seedPlan(), '/buy/').sections.find((s) => s.kind === 'areas');
  assert.deepEqual(buy.items.map((i) => i.href), ['/buy/alder-bay/', '/buy/port-wren/', '/buy/quince-hollow/']);
});

test('view: the form section: fields typed, consent text, hidden fields, draft note only in a draft, FAQ JSON-LD', () => {
  const v = allView();
  const f = v.sections.find((s) => s.kind === 'form').form;
  assert.equal(f.id, 'valuation'); assert.equal(f.action, '/api/lead'); assert.equal(f.submit, 'Ask for a price range');
  assert.deepEqual(f.fields.map((x) => [x.name, x.isInput, x.isSelect, x.isTextarea, x.required]), [['address', true, false, false, true], ['name', true, false, false, true], ['email', true, false, false, true], ['timing', false, true, false, false]]);
  assert.deepEqual(f.fields[3].options, ['In 3 months', 'In 6 months', 'Not sure yet']);
  assert.deepEqual(f.fields[0].options, []);
  assert.match(f.consent, /^By sending this form you agree/);
  assert.deepEqual(f.hidden, [{ name: 'form', value: 'valuation' }, { name: 'page', value: '/all/' }, { name: 'channel', value: '' }]);
  assert.equal(f.draftNote, 'This draft does not send your message.');
  assert.match(v.page.jsonld, /^<script type="application\/ld\+json">.*"FAQPage".*<\/script>$/s);
  assert.ok(!v.page.jsonld.slice(40, -9).includes('<'), 'no raw < inside the JSON');
  const contact = view(seedPlan(), '/contact/').sections.find((s) => s.kind === 'form').form;
  assert.equal(contact.id, 'contact');
  assert.equal(contact.fields[3].isTextarea, true);
  assert.equal(contact.fields[3].isInput, false);
  assert.equal(view(seedPlan(), '/').page.jsonld.includes('FAQPage'), true);
  const cj = view(seedPlan(), '/contact/').page.jsonld;   // CORE-SEO: every page has its breadcrumb; contact also the business; no questions, no FAQPage
  assert.ok(cj.includes('BreadcrumbList') && cj.includes('RealEstateAgent') && !cj.includes('FAQPage'));
});
