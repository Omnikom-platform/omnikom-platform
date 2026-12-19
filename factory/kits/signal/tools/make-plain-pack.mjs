// node tools/make-plain-pack.mjs [--out <dir>]   (default: packs/plain)
// Writes the plain pack of the signal kit: neutral sample values only (no client word, number, photo or logo). It writes pack.json, rows.json, contract.json,
// plan/sitemap.json, fragments/areas-map.html, assets/stock/CREDITS.md and site-measure.json, then the pictures (tools/make-plain-images.mjs, needs ffmpeg),
// then stamps site-measure.json inputs (tools/stamp-measure.mjs).
// Two inputs are structure and measure data, not values: tools/plain-pack-base/contract.base.json (forms and collections of the contract; the pages, site,
// seeds and page texts below replace its own) and the coverage ranges of packs/plain/site-measure.json, which this tool keeps as they are and only restamps
// (the ranges were copied from a measured pack: UNPROVEN for plain data until a Chromium measure is run).
// test/plain-pack.test.mjs proves that the committed packs/plain is what this tool writes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oi = process.argv.indexOf('--out');
const outPack = path.resolve(oi >= 0 ? process.argv[oi + 1] : path.join(KIT, 'packs/plain'));
const BASE = path.join(KIT, 'tools/plain-pack-base');
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const W = (rel, data) => { const f = path.join(outPack, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 1) + '\n'); };
const NAME = 'Sample Realty Group', SHORT = 'Sample', NOGROUP = 'Sample Realty', ORIGIN = 'https://www.example.com', SLUG = 'sample';
const PHONE = (n) => '(555) 555-01' + String(n).padStart(2, '0');
const DATE = '2026-12-13';
const SRC = 'https://www.example.com/source';

// ---------------- cities
const CITIES = [
  { name: 'Sample City 1', slug: 'sample-city-1', region: 'Sample County', img: 'city-1.jpg', sell: true },
  { name: 'Sample City 2', slug: 'sample-city-2', region: 'Sample County', img: 'city-2.jpg', sell: true },
  { name: 'Sample City 3', slug: 'sample-city-3', region: 'Other Sample County', img: 'city-3.jpg', sell: false },
];
const P_REALTOR = (c) => '/realtor-in-' + c.slug + '/', P_HOMES = (c) => '/homes-for-sale-in-' + c.slug + '/', P_SELL = (c) => '/sell-my-house-fast-in-' + c.slug + '/';
const STATIC = [['/areas-we-serve/', 'areas-hub'], ['/buying', 'service-page'], ['/selling', 'service-page'], ['/home_value', 'home-value'], ['/financing', 'service-page'], ['/connect', 'contact'], ['/faq', 'faq'], ['/reviews', 'reviews'], ['/team', 'team'], ['/privacy_policy', 'privacy'], ['/tos', 'terms'], ['/accessibility-statement/', 'accessibility'], ['/blog', 'blog-index']];

// ---------------- contract: the real one's structure, with the pages and seeds written new
const contract = J(path.join(BASE, 'contract.base.json'));
const pages = [{ path: '/', type: 'home' }];
for (const c of CITIES) pages.push({ path: P_REALTOR(c), type: 'agent-in-area', bind: c.slug });
for (const c of CITIES) pages.push({ path: P_HOMES(c), type: 'buyer-guide', bind: c.slug });
for (const c of CITIES.filter((x) => x.sell)) pages.push({ path: P_SELL(c), type: 'sell-in-area', bind: c.slug });
for (const [p, t] of STATIC) pages.push({ path: p, type: t });
contract.pages = pages;
contract.site = { workspace: SLUG, industry: 'real-estate-agent', generatedFrom: { plan: 'plan/sitemap.json', planGeneratedAt: DATE, entities: 'structure only, no client copy: the plain pack of the signal kit' } };
contract.seeds = { areas: CITIES.map((c) => c.slug) };
contract.gateWaivers = [];
contract.forms['home-finder'].fields.financingHelp.help = 'asked to talk to the loan officer about financing';
const TITLE = { '/': NAME, '/areas-we-serve/': 'Areas we serve', '/buying': 'Buying a home', '/selling': 'Selling your home', '/home_value': 'Home value', '/financing': 'Financing', '/connect': 'Contact', '/faq': 'Questions', '/reviews': 'Reviews', '/team': 'Our team', '/privacy_policy': 'Privacy policy', '/tos': 'Terms of use', '/accessibility-statement/': 'Accessibility statement', '/blog': 'Articles' };
const seeds = {};
for (const pg of pages) {
  const c = CITIES.find((x) => x.slug === pg.bind);
  const t = pg.type === 'agent-in-area' ? 'Realtor in ' + c.name : pg.type === 'buyer-guide' ? 'Homes for sale in ' + c.name : pg.type === 'sell-in-area' ? 'Sell fast in ' + c.name : TITLE[pg.path];
  seeds[pg.path] = { title: t, seo: { title: pg.path === '/' ? NAME : t + ' | ' + NAME, description: t + ': sample text for the plain pack of the signal kit.' }, source: 'plain pack' };
}
contract.pageSeeds = seeds;
W('contract.json', contract);

// ---------------- helpers for rows
const img = (asset, w, h, alt, extra = {}) => ({ asset: '/assets/' + asset, alt, width: w, height: h, credit: 'Placeholder image', ...extra });
const srcVal = (value) => ({ value, source: SRC, date: DATE });
const rows = [];
const row = (id, collection, data) => rows.push({ id, collection, data });
const seoOf = (title, description) => ({ title, description });
const pageRow = (pth, type, title, seo, sections) => row('page:' + pth, 'pages', { path: pth, type, title, seo, sections });

row('settings', 'settings', {
  businessName: NAME,
  logo: { asset: '/assets/brand/sample-wordmark.svg', alt: NAME, width: 280, height: 98 },
  logoOnDark: { asset: '/assets/brand/sample-wordmark-light.svg', alt: NAME, width: 280, height: 98 },
  phone: PHONE(0), email: 'hello@example.com',
  address: { street: '100 Sample Street', city: 'Sample City 1', region: 'CA', postalCode: '00000', source: 'plain pack' },
  socials: [{ network: 'instagram', url: 'https://www.example.com/sample-instagram' }],
  licences: [
    { authority: 'Sample State Real Estate Commission, salesperson: Sample Agent One, Partner', number: '0000001', source: SRC + '/licence-1' },
    { authority: 'Sample State broker: Sample Brokerage, Inc.', number: '0000100', source: SRC + '/licence-100' },
    { authority: 'NMLS loan originator: Sample Agent Two (Sample Lending, Inc., NMLS 0000200)', number: '0000010', source: SRC + '/licence-10' },
  ],
  footerNotice: 'Never wire money based on instructions sent by email. Call us at a number you know to confirm.',
  homeSearchUrl: 'https://search.example.com/search',
});

CITIES.forEach((c, i) => row('area-' + c.slug, 'areas', {
  name: c.name, slug: c.slug, region: c.region,
  heroImage: img('stock/' + c.img, 1200, 800, 'A flat grey placeholder picture for ' + c.name),
  intro: '<p>Sample text about living in ' + c.name + '.</p>',
  localFacts: [{ label: 'Households (sample)', value: srcVal('1,000') }, { label: 'Average commute to work (sample)', value: srcVal('20 minutes') }],
}));

const ALL_AREAS = CITIES.map((c) => 'area-' + c.slug);
const TEAM = [
  { n: 'Sample Agent One', slug: 'sample-agent-one', role: 'Partner | Realtor', group: 'leadership', lic: [['DRE', '0000001']], photo: 'agent-1.jpg', areas: ALL_AREAS, lang: ['English'] },
  { n: 'Sample Agent Two', slug: 'sample-agent-two', role: 'Partner | Realtor', group: 'leadership', lic: [['DRE', '0000002'], ['NMLS', '0000010']], photo: 'agent-2.jpg', areas: [], lang: ['English', 'Spanish'] },
  { n: 'Sample Agent Three', slug: 'sample-agent-three', role: 'Team Leader | Realtor', group: 'leadership', lic: [['DRE', '0000003']], photo: 'agent-3.jpg', areas: [ALL_AREAS[0], ALL_AREAS[1]], lang: ['English'] },
  { n: 'Sample Agent Four', slug: 'sample-agent-four', role: 'Realtor', group: 'agents', lic: [['DRE', '0000004']], photo: null, areas: [ALL_AREAS[1], ALL_AREAS[2]], lang: ['English'] },
  { n: 'Sample Agent Five', slug: 'sample-agent-five', role: 'Realtor', group: 'agents', lic: [['DRE', '0000005']], photo: null, areas: [ALL_AREAS[2]], lang: ['English'] },
  { n: 'Sample Agent Six', slug: 'sample-agent-six', role: 'Realtor', group: 'agents', lic: [], photo: null, areas: [ALL_AREAS[0]], lang: ['English'] },
];
TEAM.forEach((t, i) => row('team-' + t.slug, 'team', {
  name: t.n, slug: t.slug, role: t.role,
  bio: '<p>' + t.n + ' is part of the ' + NAME + ' team. This is sample text for the plain pack: a few plain words about how the person works with buyers and sellers.</p>',
  order: i + 1, group: t.group,
  licences: t.lic.map(([type, number]) => ({ type, number, status: 'active', source: SRC + '/licence-' + number, readOn: DATE })),
  phone: PHONE(i + 1), email: 'agent' + (i + 1) + '@example.com',
  languages: t.lang.map((name) => ({ name })),
  ...(t.photo ? { photo: { asset: '/assets/team/' + t.photo, alt: t.n + ', ' + t.role } } : {}),
  areas: t.areas,
}));

['A', 'B', 'C'].forEach((x, i) => row('review-' + (i + 1), 'testimonials', {
  author: 'Sample Client ' + x, source: 'direct', sourceUrl: ORIGIN + '/reviews', givenOn: '2026-0' + (i + 1) + '-15', permission: true,
  text: '<p><strong>“Sample review title ' + (i + 1) + '”</strong></p><p>“Sample review text. The agent was available and made each step easy to understand.”</p>',
}));

const FAQ = [
  ['faq', 'Which cities do you work in?', '<p>Three sample cities: ' + CITIES.map((c) => c.name).join(', ') + '. Each one has its own pages: see the <a href="/areas-we-serve/">areas we serve</a>.</p>'],
  ['faq', 'How do I start?', '<p>Use the home finder or the contact form. A local agent gets back to you.</p>'],
  ['faq', 'What does it cost to ask for a home value?', '<p>Nothing. The home value report is free and has no obligation.</p>'],
  ['all', 'Can I use more than one service?', '<p>Yes. You can buy and sell at the same time; the agent plans both steps with you.</p>'],
  ['all', 'Who answers my questions?', '<p>A local agent. You can call, text or send a message from the contact page.</p>'],
  ['agent-in-area', 'How do I choose an agent in my city?', '<p>Look at the agents listed on the page, read each profile, then send a message to the one you like.</p>'],
  ['buyer-guide', 'How do I see homes that match?', '<p>Fill in the home finder with a city, a budget, the bedrooms you need and your timing.</p>'],
  ['sell-in-area', 'How is a sale price set?', '<p>From comparable homes nearby. The agent shows you the comparable homes behind the number.</p>'],
  ['service-page', 'Do you lend money?', '<p>No. This team helps you buy and sell homes. For a loan, talk to a licensed loan officer: see the financing page.</p>'],
];
FAQ.forEach(([topic, question, answer], i) => row('faq-' + (i + 1), 'faqs', { topic, question, answer, order: i + 1 }));

row('notice-marketing-consent', 'notices', { title: 'Marketing consent', slug: 'marketing-consent', appliesTo: 'every form (optional box)', text: 'Also send me occasional market updates by email or text. Optional; unsubscribe any time.' });
row('notice-form-consent', 'notices', { title: 'Form consent', slug: 'form-consent', appliesTo: 'every form (box, needed to send)', text: 'I agree that ' + NAME + ' may contact me about this request by phone, text or email. Message and data rates may apply; reply STOP to opt out. Consent is not a condition of buying or selling a home.' });
const LEGAL = (h) => '<h2>' + h[0] + '</h2><p>' + h[1] + '</p><h2>' + h[2] + '</h2><p>' + h[3] + '</p><p>Effective {{effectiveDate}}.</p>';
row('notice-privacy-policy', 'notices', { title: 'Privacy policy', slug: 'privacy-policy', appliesTo: '/privacy_policy', text: LEGAL(['What we collect', 'When you send a form on this website we receive what you type: your name, phone number, email address and the details of your request. This is sample text for the plain pack.', 'How we use it', 'Only to answer your request. We do not sell what you send.']) });
row('notice-accessibility-statement', 'notices', { title: 'Accessibility statement', slug: 'accessibility-statement', appliesTo: '/accessibility-statement/', text: LEGAL(['Our goal', 'We want everyone to be able to use this website, including people who use a screen reader, a keyboard only, zoom or voice control. This is sample text for the plain pack.', 'Tell us', 'If something is hard to use, send a message from the contact page and we will help another way.']) });
row('notice-terms-of-use', 'notices', { title: 'Terms of use', slug: 'terms-of-use', appliesTo: '/tos', text: LEGAL(['This website', 'This website is run by ' + NAME + '. The information on it is for general guidance and may change. This is sample text for the plain pack.', 'Homes and prices', 'Prices and availability are confirmed only by the listing agent.']) });

// ---------------- pages
const em = (t, e) => t + ' *' + e + '*';
const AREA_BODY = (c) => '<p>Sample text about ' + c.name + '. A short opening paragraph says who the page is for and what it covers, in plain words.</p><h2>How it works</h2><p>The plain pack holds neutral words, so a site built from it shows how every block looks with ordinary data.</p><ul><li><strong>Say which side you are on.</strong> Buyers use the home finder; sellers ask for the home value report.</li><li><strong>Look at the evidence together.</strong> The agent shows the comparable homes behind each number.</li><li><strong>Agree a plan.</strong> Price, presentation and timing are talked through.</li></ul><h2>What to expect in ' + c.name + '</h2><p>Sample text about the city. Replace it with facts that carry a source and a date.</p><h3>Next step</h3><p>Send a message or call ' + PHONE(0) + '.</p>';
const GUIDE_BODY = (c) => '<p>Sample text for buyers in ' + c.name + '. Start with the home finder, then ask an agent to narrow the list.</p><h2>How it works</h2><h3>Move 1: look at what is for sale</h3><p>Sample text. Save the places you keep going back to.</p><h3>Move 2: give us your brief</h3><p>The home finder asks for four things: the city, your budget, the bedrooms and your timing.</p><h3>Move 3: check the money</h3><p>Before you write an offer, find out what a lender would approve. See the financing page.</p><h3>Move 4: tour, compare, offer</h3><p>Walk only the homes that passed your screen test.</p><ul><li>The monthly payment you are comfortable with</li><li>The bedrooms you need</li><li>The day you want to move</li></ul>';
const SELL_BODY = (c) => '<p>Sample text for sellers in ' + c.name + '. Ask for the free home value report, then choose a plan.</p><h2>How it works</h2><h3>Step one: see the reasoning behind a price</h3><p>The report uses comparable homes nearby. You can ask for the home value report before you decide anything else.</p><h3>Step two: choose a plan</h3><ul><li><strong>A listing built around a timetable.</strong> Photos, marketing and updates to you.</li><li><strong>A cash offer.</strong> Sample text: terms are agreed with the client.</li></ul><h3>Step three: build the calendar backward</h3><p>Start from the day you need the keys handed over and count back.</p>';
for (const c of CITIES) {
  pageRow(P_REALTOR(c), 'agent-in-area', 'Realtor in ' + c.name, seoOf('Realtor in ' + c.name + ' | ' + NAME, 'Realtor in ' + c.name + ': ' + NAME + ' helps you buy or sell with a local agent and a written plan.'), { intro: { heading: 'Realtor in *' + c.name + '*', lead: 'Looking for a realtor in ' + c.name + '? ' + NAME + ' is a local team that helps you buy or sell, with a written plan and updates at every step.' }, body: { body: AREA_BODY(c) } });
  pageRow(P_HOMES(c), 'buyer-guide', 'Homes for sale in ' + c.name, seoOf('Homes for Sale in ' + c.name + ' | ' + NAME, 'Homes for sale in ' + c.name + ': see our own listings, or tell the home finder what you want and a local agent sends matching homes.'), { intro: { heading: 'Homes for sale in *' + c.name + '*', lead: 'Homes for sale in ' + c.name + ': tell the home finder what you want and a local agent sends you homes that match.' }, guide: { body: GUIDE_BODY(c) } });
  if (c.sell) pageRow(P_SELL(c), 'sell-in-area', 'Sell your house fast in ' + c.name, seoOf('Sell My House Fast in ' + c.name + ' | ' + NAME, 'Sell your house fast in ' + c.name + ': a free home value report, a written selling plan and the option of a cash offer.'), { intro: { heading: 'Sell my house fast in *' + c.name + '*', lead: 'Need to sell your house fast in ' + c.name + '? Get a free home value report and a written selling plan.' }, body: { body: SELL_BODY(c) } });
}
pageRow('/', 'home', NAME, seoOf(NAME + ': sample homepage', NAME + ': find a home, sell yours or take a cash offer in three sample cities.'), {
  hero: { heading: 'Find a home. Sell yours. *Or take a cash offer.*', image: img('stock/home-hero.jpg', 1600, 900, 'A flat grey placeholder picture'), searchTabs: [{ label: 'Buy', mode: 'buy' }, { label: 'Sell', mode: 'sell' }, { label: 'Home value', mode: 'value' }, { label: 'Cash offer', mode: 'cash-offer' }] },
  trust: { items: [{ value: srcVal('3'), label: 'cities, one team' }, { value: srcVal('6'), label: 'people on the team' }] },
  'three-ways': { heading: 'Pick the path *that fits your move*', cards: [
    { title: 'Buy', text: 'Sample text: whether you are buying a first home or a tenth, who you work with matters.', linkLabel: 'How buying works', linkTo: '/buying' },
    { title: 'Sell', text: 'Sample text: a free marketing plan that shows how the team sells your home for a fair price.', linkLabel: 'See the selling plan', linkTo: '/selling' },
    { title: 'Sell fast for cash', text: 'Sample text: the team can also make a cash offer for your house.', linkLabel: 'Cash offer in your city', linkTo: '#areas' } ] },
  'home-value': { heading: 'What is your home *worth*?', lead: 'Find out how much your home is worth. It might be more than you think.', points: [{ text: 'Your report: an estimated value for your address, with the comparables behind it.' }, { text: 'How fast: sent to your email.' }, { text: 'Local review: a local agent reviews it.' }, { text: 'Your options: list your home or take a cash offer.' }] },
  'how-we-sell': { heading: 'The plan, *step by step*', steps: [{ title: 'Your goals', text: 'A clear understanding of your goals and of the selling process.' }, { title: 'The right price', text: 'Your home compared to similar homes nearby.' }, { title: 'The presentation', text: 'Photography, virtual tours and video.' }, { title: 'The exposure', text: 'Marketed where buyers are looking.' }, { title: 'The updates', text: 'Real-time updates throughout the sale.' }] },
  'about-team': { heading: 'A team that *shows its work*', body: '<p>Sample text about the team: local expertise, clear marketing and plain guidance. It is neutral text for the plain pack.</p><p>Replace it with the words of the client.</p>' },
  'closing-cta': { heading: 'Ready when *you* are.', lead: 'Buying, selling or need a cash offer: talk to a local agent.' },
});
pageRow('/areas-we-serve/', 'areas-hub', 'Areas we serve', seoOf('Areas We Serve | ' + NAME, 'Areas we serve: three sample cities, each with homes for sale, a local realtor and a cash offer page.'), { intro: { heading: 'Areas *we serve*', lead: 'Areas we serve: three sample cities. Pick a city for homes for sale, a local realtor or a cash offer.', body: '<h2>How we choose what to cover</h2><p>We cover the cities our team works in. Each city gets pages for buying, for choosing an agent and for selling quickly.</p>' } });
const SERVICE = (h) => '<h2>' + h + '</h2><p>Sample text. We start with what you want: the city, your budget, the bedrooms and when you want to move.</p><h2>What you get</h2><ul><li>A local agent in your city</li><li>Homes sent to you that match</li><li>What similar homes sold for, before you offer</li></ul><h2>Find your city</h2><ul>' + CITIES.map((c) => '<li><a href="' + P_HOMES(c) + '">Homes for sale in ' + c.name + '</a></li>').join('') + '<li><a href="/areas-we-serve/">All areas we serve</a></li></ul>';
pageRow('/buying', 'service-page', 'Buying a home', seoOf('Buying a Home | ' + NAME, 'Buying a home with ' + NAME + ': a local agent, homes sent to you, and help from the first showing to closing.'), { intro: { heading: 'Buying a home, *step by step*', lead: 'Whether you are buying a first home or a tenth, who you choose to work with is important.' }, body: { body: SERVICE('How buying works') } });
pageRow('/selling', 'service-page', 'Selling your home', seoOf('Selling Your Home | ' + NAME, 'Selling your home with ' + NAME + ': a fair price, a plan, marketing and updates at every step.'), { intro: { heading: 'The selling plan, *step by step*', lead: 'A plan that shows how the team sells your home for a fair price.' }, body: { body: SERVICE('How selling works') } });
pageRow('/financing', 'service-page', 'Financing', seoOf('Financing | ' + NAME, 'Talk to a licensed loan officer about financing a home. ' + NAME + ' does not lend.'), { intro: { heading: 'Financing, *explained*', lead: 'Talk to a licensed loan officer before you start looking.' }, body: { body: SERVICE('How financing fits in') } });
pageRow('/home_value', 'home-value', 'Home value', seoOf('What Is My Home Worth? | ' + SHORT, 'What is my home worth? Get a free home value report for your address. No cost, no obligation.'), { intro: { heading: 'What is my home *worth?*', lead: 'Get a free home value report for your address: an estimated value with the comparable homes behind it.' } });
pageRow('/connect', 'contact', 'Contact', seoOf('Talk to a Local Agent | ' + NAME, 'Contact ' + NAME + ': call or text ' + PHONE(0) + ', or send a few details and a local agent gets back to you.'), { intro: { heading: 'Talk to *a local agent*', lead: 'Call or text ' + PHONE(0) + ', or share a few details below and a local agent gets back to you.' } });
pageRow('/faq', 'faq', 'Questions', seoOf('Questions and Answers | ' + NAME, 'Answers to common questions about buying, selling and home values with ' + NAME + '.'), { intro: { heading: 'Questions *and answers*' } });
pageRow('/reviews', 'reviews', 'Reviews', seoOf('Client Reviews | ' + NAME, 'What clients say about ' + NAME + ', with where and when each review was given.'), { intro: { heading: 'Reviews from *our clients*' } });
pageRow('/team', 'team', 'Our team', seoOf('Our Team | ' + NAME, 'Meet the ' + NAME + ' team: partners, a team leader and realtors.'), { intro: { heading: 'Who you will *work with*', lead: 'A local team. Each profile shows the role, the licence and how to reach the person.' } });
pageRow('/privacy_policy', 'privacy', 'Privacy policy', seoOf('Privacy Policy | ' + NAME, 'How ' + NAME + ' collects and uses the details you send through this website.'), {});
pageRow('/tos', 'terms', 'Terms of use', seoOf('Terms of Use | ' + NAME, 'The terms for using the ' + NAME + ' website.'), {});
pageRow('/accessibility-statement/', 'accessibility', 'Accessibility statement', seoOf('Accessibility Statement | ' + NAME, 'How ' + NAME + ' makes this website usable for everyone.'), {});
pageRow('/blog', 'blog-index', 'Articles', seoOf('Articles | ' + NAME, 'Articles from ' + NAME + ' on buying and selling homes.'), { intro: { heading: 'Articles', lead: 'Guides on buying and selling in the cities we serve.' } });
row('redirect-001', 'redirects', { from: '/index', to: '/', code: '301' });
row('redirect-002', 'redirects', { from: '/agents', to: '/team', code: '301' });
W('rows.json', rows);

// ---------------- plan: the page list and the internal links the "related pages" blocks read
const links = [];
const L = (from, to, anchor, type) => links.push({ from, to, anchor, type });
for (const c of CITIES) { L('/', P_REALTOR(c), 'realtor in ' + c.name.toLowerCase(), 'home'); L(P_REALTOR(c), P_HOMES(c), 'homes for sale in ' + c.name.toLowerCase(), 'agent-in-area'); L(P_HOMES(c), P_REALTOR(c), 'realtor in ' + c.name.toLowerCase(), 'buyer-guide'); if (c.sell) L(P_SELL(c), P_HOMES(c), 'homes for sale in ' + c.name.toLowerCase(), 'sell-in-area'); }
L('/', '/buying', 'buying a home', 'home'); L('/', '/selling', 'selling your home', 'home'); L('/buying', '/financing', 'financing', 'service-page'); L('/selling', '/home_value', 'home value', 'service-page');
W('plan/sitemap.json', { version: 1, business: NAME, generatedAt: DATE, source: 'plain pack', summary: { pages: pages.length, links: links.length }, pages: pages.map((p) => ({ path: p.path, type: p.type })), links });

// ---------------- the map fragment: three pins on a plain route
const PIN = [[150, 380], [300, 250], [470, 140]];
const mapHtml = '\n    <img src="/assets/code/corridor-base.jpg" width="640" height="560" alt="Plain map of the three sample cities along the sample road">\n    <svg viewBox="0 0 640 560" role="group" aria-label="City pins on the route">\n     <defs><filter id="ar-blur" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="4"/></filter></defs>\n     <path class="route glow" filter="url(#ar-blur)" d="M150,380 C220,330 240,290 300,250 C360,210 410,180 470,140"/>\n     <path class="route case" d="M150,380 C220,330 240,290 300,250 C360,210 410,180 470,140"/><path class="route line" d="M150,380 C220,330 240,290 300,250 C360,210 410,180 470,140"/>\n     <g class="dots" aria-hidden="true">\n' + CITIES.map((c, i) => '      <g class="dot" data-city="' + c.slug + '"><circle class="ring" cx="' + PIN[i][0] + '" cy="' + PIN[i][1] + '"/><circle class="core" cx="' + PIN[i][0] + '" cy="' + PIN[i][1] + '" r="4"/><text class="dl' + (i === 0 ? ' anchor' : '') + '" x="' + (PIN[i][0] + 18) + '" y="' + (PIN[i][1] + 6) + '" text-anchor="start">' + c.name + '</text></g>').join('\n') + '\n     </g>\n' + CITIES.map((c, i) => '     <a class="pin' + (i === 1 ? ' hub' : '') + '" href="' + P_HOMES(c) + '" data-city="' + c.slug + '" aria-label="' + c.name + ': homes, realtor, cash offer"><circle class="hit" cx="' + PIN[i][0] + '" cy="' + PIN[i][1] + '" r="22"/><circle class="ring" cx="' + PIN[i][0] + '" cy="' + PIN[i][1] + '"/><circle class="core" cx="' + PIN[i][0] + '" cy="' + PIN[i][1] + '" r="4"/><text class="lbl" x="' + (PIN[i][0] + 16) + '" y="' + (PIN[i][1] + 5) + '" text-anchor="start">' + c.name + '</text></a>').join('\n') + '\n    </svg>\n   </div>\n';
W('fragments/areas-map.html', mapHtml);
W('assets/stock/CREDITS.md', '# Picture credits of the plain pack\n\nEvery picture of this pack is a flat placeholder made by tools/make-plain-images.mjs; none has a source or a licence to name.\n\n| file | what | licence | source |\n| --- | --- | --- | --- |\n');

// ---------------- pack.json
const mega = {
  buy: { eyebrow: 'Buy', title: 'Find the right home, without the guesswork.', text: 'A local agent, a clear plan and matching homes sent to you.', cta: ['Get matching homes', '/connect', 'home-finder'],
    primary: [['Buying a home, step by step', '/buying', 'How the process works with us'], ['Home finder', '/connect', 'Tell us what you want; we send matches', 'home-finder'], ['Our listings', '/listings/', 'Homes we are selling'], ['Financing', '/financing', 'Talk to a licensed loan officer']], citiesTitle: 'Homes for sale in your city' },
  sell: { eyebrow: 'Sell', title: 'Sell with a plan and a fair price.', text: 'Comparable homes behind every price we suggest.', cta: ['Get my home value', '/home_value', 'home-value'],
    primary: [['The selling plan', '/selling', 'Pricing, preparation, marketing'], ['What is my home worth?', '/home_value', 'Free, no obligation'], ['Cash offer', '/selling', 'Sell as is, on your timeline', 'cash-offer']], citiesTitle: 'Sell fast in your city' },
  areas: { eyebrow: 'Areas', title: 'Three cities, one local team.', text: 'Local pages for every city.', cta: ['See all areas', '/areas-we-serve/'] },
  team: { eyebrow: 'Team', title: 'Six people, one local team.', text: 'Each profile shows the person role and licence.', cta: ['Meet the team', '/team'] },
  about: { eyebrow: 'About', title: 'Straight answers, on the record.', text: 'Reviews, questions and plain-language guides.', cta: ['Contact us', '/connect'],
    primary: [['Reviews', '/reviews', 'What clients say'], ['Questions', '/faq', 'Fees, timing, cash offers'], ['Articles', '/blog', 'Guides for buyers and sellers'], ['Contact', '/connect', 'Call, text or send a message'], ['Accessibility', '/accessibility-statement/', 'How to reach us any way you need']] },
};
const mark = (file, cls, w, h, alt) => '<img class="pt-logo' + cls + '" src="/assets/brand/' + file + '" width="' + w + '" height="' + h + '" alt="' + alt + '" loading="lazy" decoding="async">';
const pack = {
  areas: { roads: 'Main Road · Ring Road' },
  hero: { eyebrowFull: 'Sample Region · Sample County', cityExample: 'Sample City 1 or 00000', eyebrowShort: 'Sample Region' },
  trust: { reach: 'Three sample cities' },
  homeSearchUrl: 'https://search.example.com/search',
  phone: { display: PHONE(0), tel: '+1555555' + '0100' },
  demo: { phone: PHONE(42) },
  instagram: { handle: '@samplerealty' },
  photos: { hills: { file: 'hero-financing.jpg', alt: 'A flat grey placeholder picture', credit: 'Placeholder image' }, lake: { file: 'band-lake.jpg' }, stone: { credit: 'Placeholder image' } },
  name: { full: NAME, short: SHORT, noGroup: NOGROUP },
  slug: SLUG,
  files: { plan: 'plan/sitemap.json', measure: 'site-measure.json', fxRows: 'fx-rows.json', rows: 'rows.json', contract: 'contract.json', factsCities: 'facts/cities' },
  origin: ORIGIN,
  photoLicenceUrls: {},
  site: { brokerLineHtml: NAME + ' is a team of independent agents. Each agent is licensed under their own broker of record, shown on their profile. Sample Brokerage, Inc., licence {brokerNumber}.', financingLineHtml: 'Financing by Sample Agent Two, licensed loan officer, NMLS {nmls}, {lender}. ' + NOGROUP + ' does not lend.' },
  route: CITIES.map((c) => c.slug),
  partners: { items: [
    { mark: mark('sample-wordmark-light.svg', '', 91, 32, NAME), line: 'Your local team' },
    { mark: mark('partners/sample-partner-1.svg', ' pt-mono', 160, 32, 'Partner One'), line: 'Licensed broker of record · Sample Brokerage, Inc., licence {brokerNumber}' },
    { mark: mark('partners/sample-partner-2.svg', ' pt-mono', 160, 32, 'Partner Two'), line: 'Licensed lender, Sample Agent Two, NMLS {nmlsNumber}' } ],
    bg: '/assets/stock/band-patio.jpg', eyebrow: 'Our brokerage &amp;amp; lending partners', credit: 'Placeholder image' },
  heroPhotos: Object.fromEntries([['/buying', 'hero-buying.jpg', 640, 427], ['/selling', 'hero-selling.jpg', 640, 427], ['/financing', 'hero-financing.jpg', 640, 427], ['/home_value', 'hero-value.jpg', 606, 500], ['/connect', 'hero-connect.jpg', 640, 427], ['/areas-we-serve/', 'hero-areas.jpg', 640, 427], ['default', 'hero-default.jpg', 640, 427], ['team', 'hero-team.jpg', 640, 427]].map(([k, f, w, h]) => [k, { file: f, w, h, credit: 'Placeholder image', alt: 'A flat grey placeholder picture' }])),
  mega,
  hvCityDefault: 'Sample City 1',
  ogImage: '/assets/stock/og-image.jpg',
  emptyLine: 'We are getting our next homes ready. Tell the home finder what you want and an agent sends you matching homes.',
  areasHome: { eyebrow: 'Areas we serve', heading: 'Three cities, *one team*', lead: 'Homes for sale, a local realtor and a cash offer, city by city.' },
  areasHub: { eyebrow: 'Where we work', heading: 'Three cities, *one team*', lead: 'Pick a city: homes for sale, a local realtor and a cash offer, city by city.' },
  orgLogo: '/assets/brand/sample-wordmark.svg',
  contentDate: '2026-12-13T12:00:00-08:00',
  teamGroups: [{ key: 'partners', label: 'Partners', title: 'Our *partners*', match: '^Partner' }, { key: 'leaders', label: 'Team Leaders', title: 'Our *team leaders*', match: 'Team Leader' }, { key: 'realtors', label: 'Realtors', title: 'Our *realtors*', match: null }],
  brokerOf: { '0000001': '0000100', '0000002': '0000100', '0000003': '0000100', '0000004': '0000100', '0000005': '0000100' },
  brokerName: { '0000100': 'Sample Brokerage, Inc.' },
  t: { reviewsSource: 'From the sample website (date not shown there)', teamNote: 'Licence numbers are sample numbers.', postsNote: 'Articles are on their way.', listingsDesc: 'Homes listed by ' + NAME + '. Tell the home finder what you want and an agent sends you matching homes.' },
  agentsNote: { text: 'Agents who serve {city}: {primary} (all cities){extra}.', primary: 'Sample Agent One', extraCities: ['sample-city-2'], extra: ' and Sample Agent Three' },
  homeSearchHost: 'search.example.com',
  sourceLinks: { agentProfile: 'https://www.example.com/agent-profile', licenceLookup: 'https://www.example.com/licence-lookup', censusDefault: 'https://www.example.com/census' },
  securityExpires: '2027-12-13T00:00:00.000Z',
  wizard: { financingConsent: 'Talk to Sample Agent Two, a licensed loan officer (NMLS 0000010), about financing' },
  clientWords: [],
  widePattern: '^$',
};
W('pack.json', pack);
console.log('wrote', rows.length, 'rows,', pages.length, 'pages');

// the coverage ranges stay as committed, then the freshness hashes of this kit and these values are stamped
const MEASURE = path.join(KIT, 'packs/plain/site-measure.json');
if (path.resolve(MEASURE) !== path.resolve(outPack, 'site-measure.json')) fs.copyFileSync(MEASURE, path.join(outPack, 'site-measure.json'));
const run = (script, args) => execFileSync(process.execPath, [path.join(KIT, 'tools', script), ...args], { stdio: 'pipe', timeout: 120000, encoding: 'utf8' });
console.log(run('make-plain-images.mjs', ['--pack', outPack]).trim());
console.log(run('stamp-measure.mjs', ['--pack', outPack]).trim());
