// CORE-MACHINE: the gates (core/lib/gates.mjs). Each gate: a page that passes, a page that fails it. Mutants are in build.md.
// Run: node --test factory/gen/test/core-gates.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runGates, checkMotion } from '../core/lib/gates.mjs';
import { makeStubGen, tmpDir, seedPlan } from './stubs/make-stub-gen.mjs';

const GOOD = '<!doctype html><html lang="en"><head><title>A fine title</title><meta name="description" content="A fine description."><meta name="robots" content="noindex, nofollow"></head>' +
  '<body><main><h1>Hello</h1><img src="/media/a.jpg" alt="A bay"><a href="/x/">x</a><a href="https://elsewhere.example/">out</a><a href="tel:+15550100142">call</a>' +
  '<form method="post" action="/api/lead"><input name="a"></form></main>' +
  '<footer><p>Legal line</p><p class="powered"><a href="https://omnikom.io/" target="_blank" rel="noopener">Powered by <img src="/assets/omnikom-logo.png" alt="Omnikom"></a></p></footer></body></html>';
const base = (html, o = {}) => ({
  pages: [{ route: '/x/', type: 'guide', html }], routes: new Set(['/x/']), files: new Set(['/media/a.jpg', '/assets/omnikom-logo.png']),
  css: [], live: false, siteUrl: '', claims: [], legalMissing: [], gaps: [], lockProblems: [], ...o,
});
const ids = (r) => r.stops.map((s) => s.gate);
const sw = (s, a, b) => { assert.ok(s.includes(a), 'the sample holds ' + a); return s.split(a).join(b); };

test('the good page passes every gate and lists nothing', () => {
  const r = runGates(base(GOOD));
  assert.deepEqual(r.stops, []);
  assert.deepEqual(r.listed, { legal: [], gaps: [] });
});

test('G-H1: no h1, two h1 stop', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<h1>Hello</h1>', '<h2>Hello</h2>')))), ['G-H1']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<h1>Hello</h1>', '<h1>Hello</h1><h1>Again</h1>')))), ['G-H1']);
});

test('G-TITLE: a missing title, an empty one and one over 60 characters stop; 60 passes', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<title>A fine title</title>', '')))), ['G-TITLE']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<title>A fine title</title>', '<title></title>')))), ['G-TITLE']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine title', 'x'.repeat(61))))), ['G-TITLE']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine title', 'x'.repeat(60))))), []);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine title', 'a &amp; b')))), [], 'entities count as one character');
});

test('G-DESC: a missing, empty or over-160 description stops', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<meta name="description" content="A fine description.">', '')))), ['G-DESC']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine description.', '')))), ['G-DESC']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine description.', 'd'.repeat(161))))), ['G-DESC']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'A fine description.', 'd'.repeat(160))))), []);
});

test('G-CANON: only live; the canonical must be url + route; the 404 is exempt', () => {
  const withCanon = (u) => sw(GOOD, '<meta name="robots" content="noindex, nofollow">', '<link rel="canonical" href="' + u + '">');
  const live = (html, type = 'guide') => base(html, { live: true, siteUrl: 'https://s.example', pages: [{ route: '/x/', type, html }] });
  assert.deepEqual(ids(runGates(live(withCanon('https://s.example/x/')))), []);
  assert.deepEqual(ids(runGates(live(withCanon('https://s.example/y/')))), ['G-CANON']);
  assert.deepEqual(ids(runGates(live(sw(GOOD, '<meta name="robots" content="noindex, nofollow">', '')))), ['G-CANON']);
  assert.deepEqual(ids(runGates(live(sw(GOOD, '<meta name="robots" content="noindex, nofollow">', ''), 'notfound'))), []);
  assert.deepEqual(ids(runGates(base(GOOD, { live: true, siteUrl: '' }))), ['G-CANON'], 'a live build needs a url');
  assert.deepEqual(ids(runGates(base(GOOD))), [], 'a draft does not need one');
});

test('G-ALT: an image with no alt or an empty alt stops; a decorative image (aria-hidden) may have an empty one', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<img src="/media/a.jpg" alt="A bay">', '<img src="/media/a.jpg">')))), ['G-ALT']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<img src="/media/a.jpg" alt="A bay">', '<img src="/media/a.jpg" alt="">')))), ['G-ALT']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<img src="/media/a.jpg" alt="A bay">', '<img src="/media/a.jpg" alt="" aria-hidden="true">')))), []);
});

test('G-FORM: every form posts to /api/lead', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'action="/api/lead"', 'action="/other"')))), ['G-FORM']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'method="post"', 'method="get"')))), ['G-FORM']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<form method="post" action="/api/lead">', '<form>')))), ['G-FORM']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'method="post" action="/api/lead"', 'action="/api/lead" method="POST"')))), []);
});

test('G-POWERED: the last element of the footer is the powered link (omnikom.io, _blank, noopener, an img)', () => {
  const foot = (inner) => GOOD.replace(/<footer>[\s\S]*<\/footer>/, '<footer>' + inner + '</footer>');
  const link = '<a href="https://omnikom.io/" target="_blank" rel="noopener">Powered by <img src="/assets/omnikom-logo.png" alt="Omnikom"></a>';
  assert.deepEqual(ids(runGates(base(foot('<p>Legal</p>' + link)))), [], 'a bare link as last element');
  assert.deepEqual(ids(runGates(base(foot('<p>Legal</p><small>' + link + '</small>')))), [], 'wrapped');
  assert.deepEqual(ids(runGates(base(foot('<p>Legal</p>')))), ['G-POWERED'], 'no link');
  assert.deepEqual(ids(runGates(base(foot(link + '<p>Legal after it</p>')))), ['G-POWERED'], 'not last');
  assert.deepEqual(ids(runGates(base(foot(sw(link, 'https://omnikom.io/', 'https://omnikom.example/'))))), ['G-POWERED'], 'wrong href');
  assert.deepEqual(ids(runGates(base(foot(sw(link, ' target="_blank"', ''))))), ['G-POWERED'], 'no new tab');
  assert.deepEqual(ids(runGates(base(foot(sw(link, 'noopener', 'nofollow'))))), ['G-POWERED'], 'no noopener');
  assert.deepEqual(ids(runGates(base(foot(sw(link, '<img src="/assets/omnikom-logo.png" alt="Omnikom">', 'Omnikom'))))), ['G-POWERED'], 'no img');
  assert.deepEqual(ids(runGates(base(sw(GOOD, '<footer>', '<div>')))), ['G-POWERED'], 'no footer at all');
});

test('reviewer: G-POWERED: the logo is served from the site\'s own assets (SEAMS 5, R10), never from another host', () => {
  const foot = (inner) => GOOD.replace(/<footer>[\s\S]*<\/footer>/, '<footer>' + inner + '</footer>');
  const link = '<a href="https://omnikom.io/" target="_blank" rel="noopener">Powered by <img src="/assets/omnikom-logo.png" alt="Omnikom"></a>';
  assert.deepEqual(ids(runGates(base(foot(link)))), []);
  for (const src of ['https://omnikom.io/logo.png', '//cdn.example/logo.png'])
    assert.deepEqual(ids(runGates(base(foot(sw(link, '/assets/omnikom-logo.png', src))))), ['G-POWERED'], src);
});

test('G-MOTION: transitions and animations name only transform and opacity; keyframes change only those', () => {
  const css = (text) => checkMotion([{ name: 'a.css', text }]).map((x) => x.gate);
  assert.deepEqual(css('.a { transition: transform .2s ease, opacity .2s cubic-bezier(.2,.8,.2,1); }'), []);
  assert.deepEqual(css('.a { transition: none; animation: none; }'), []);
  assert.deepEqual(css('.a { transition-property: opacity; }'), []);
  assert.deepEqual(css('.a { transition: all .2s; }'), ['G-MOTION']);
  assert.deepEqual(css('.a { transition: color .2s; }'), ['G-MOTION']);
  assert.deepEqual(css('.a { transition: transform .2s, width .2s; }'), ['G-MOTION']);
  assert.deepEqual(css('.a { transition-property: height; }'), ['G-MOTION']);
  assert.deepEqual(css('.a { transition: var(--t); }'), ['G-MOTION']);
  const ok = '@keyframes up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }';
  assert.deepEqual(css(ok + '.a { animation: up .4s ease both; }'), []);
  assert.deepEqual(css(ok + '.a { animation-name: up; }'), []);
  assert.deepEqual(css('@keyframes slide { 0% { left: 0; } 100% { left: 10px; } }'), ['G-MOTION'], 'keyframes that move left');
  assert.deepEqual(css('@keyframes pop { 50% { opacity: 1; background: red; } }'), ['G-MOTION']);
  assert.deepEqual(css('.a { animation: ghost 1s; }'), ['G-MOTION'], 'an animation with no keyframes');
  assert.deepEqual(css('/* transition: all 1s; */ .a { opacity: 1; }'), [], 'comments are not read');
  assert.deepEqual(checkMotion([{ name: 'a.css', text: ok }, { name: 'b.css', text: '.a { animation: up 1s; }' }]), [], 'keyframes may come from another file');
});

test('G-LEGAL: a MISSING marker is listed in a draft and stops a live build', () => {
  const missing = [{ id: 'broker', question: 'Who is the broker?' }];
  const d = runGates(base(GOOD, { legalMissing: missing }));
  assert.deepEqual(d.stops, []);
  assert.deepEqual(d.listed.legal, [{ id: 'broker', question: 'Who is the broker?' }]);
  assert.deepEqual(ids(runGates(base(GOOD, { legalMissing: missing, live: true, siteUrl: 'https://s.example', pages: [{ route: '/x/', type: 'notfound', html: GOOD }] }))), ['G-LEGAL']);
  const inHtml = sw(GOOD, 'Legal line', 'MISSING: a question');
  assert.deepEqual(ids(runGates(base(inHtml))), []);
  assert.equal(runGates(base(inHtml)).listed.legal.length, 1, 'a marker found in a page is listed too');
  assert.deepEqual(ids(runGates(base(inHtml, { live: true, siteUrl: 'https://s.example', pages: [{ route: '/x/', type: 'notfound', html: inHtml }] }))), ['G-LEGAL']);
});

test('G-GAP: a page with no words that wants prose is listed in a draft and stops a live build', () => {
  const d = runGates(base(GOOD, { gaps: ['/sell/'] }));
  assert.deepEqual(d.stops, []);
  assert.deepEqual(d.listed.gaps, ['/sell/']);
  assert.deepEqual(ids(runGates(base(GOOD, { gaps: ['/sell/'], live: true, siteUrl: 'https://s.example', pages: [{ route: '/x/', type: 'notfound', html: GOOD }] }))), ['G-GAP']);
});

test('G-CLAIM: the text of a claim with no source on a page stops the build; a sourced claim passes', () => {
  const page = sw(GOOD, 'Legal line', '12 years selling homes on the bay');
  assert.deepEqual(ids(runGates(base(page, { claims: [{ id: 'years', text: '12 years selling homes on the bay', source: '' }] }))), ['G-CLAIM']);
  assert.deepEqual(ids(runGates(base(page, { claims: [{ id: 'years', text: '12 years selling homes on the bay' }] }))), ['G-CLAIM']);
  assert.deepEqual(ids(runGates(base(page, { claims: [{ id: 'years', text: '12 years selling homes on the bay', source: 'brand sheet' }] }))), []);
  assert.deepEqual(ids(runGates(base(GOOD, { claims: [{ id: 'years', text: '12 years selling homes on the bay' }] }))), [], 'not on any page');
});

test('G-LOCK: any lock problem stops, naming the file', () => {
  const r = runGates(base(GOOD, { lockProblems: [{ file: 'core/build.mjs', problem: 'changed' }] }));
  assert.deepEqual(ids(r), ['G-LOCK']);
  assert.match(r.stops[0].msg, /core\/build\.mjs/);
});

test('G-PLACEHOLDER: lorem, TBC, TBD, TODO, an unfilled token and an empty heading stop', () => {
  for (const bad of ['Lorem ipsum dolor', 'Price TBC', 'to be TBD', 'TODO write this', '{{leftover}}', '<h2></h2>', '<h3> </h3>']) {
    assert.deepEqual(ids(runGates(base(sw(GOOD, 'Legal line', bad)))), ['G-PLACEHOLDER'], bad);
  }
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'Legal line', 'A todo list is fine in words, and a placeholder attribute too')))), []);
});

test('G-LINK: every internal href and src resolves to a built route or file', () => {
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="/nope/"')))), ['G-LINK']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'src="/media/a.jpg"', 'src="/media/missing.jpg"')))), ['G-LINK']);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="/x"')))), ['G-LINK'], 'no trailing slash is not a route');
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="/x/#top"')))), [], 'a fragment resolves');
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="/x/?a=1"')))), [], 'a query resolves');
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="#top"')))), []);
  assert.deepEqual(ids(runGates(base(sw(GOOD, 'href="/x/"', 'href="/404.html"')))), ['G-LINK'], 'a file that is not built');
  const ok = runGates({ ...base(sw(GOOD, 'href="/x/"', 'href="/404.html"')), files: new Set(['/media/a.jpg', '/assets/omnikom-logo.png', '/404.html']) });
  assert.deepEqual(ids(ok), []);
});

test('every stop names its page: GATE-ID, route and a message', () => {
  const r = runGates(base(sw(GOOD, '<h1>Hello</h1>', '')));
  assert.equal(r.stops[0].gate, 'G-H1');
  assert.equal(r.stops[0].route, '/x/');
  assert.ok(r.stops[0].msg.length > 5);
});

// ---- through the whole build ---------------------------------------------------------------------------------
const buildOf = async (gen) => (await import(pathToFileURL(path.join(gen, 'core', 'build.mjs')).href + '?t=' + Math.random())).build;
const out = () => path.join(tmpDir('o'), 'site');

test('build: client css that animates width stops the build at G-MOTION and leaves nothing in out', async () => {
  const gen = makeStubGen(tmpDir(), { style: '.a { transition: width .2s; }\n' });
  const o = out();
  await assert.rejects((await buildOf(gen))({ root: gen, out: o }), (e) => e.gate === 'G-MOTION' && /client\.css/.test(e.message));
  assert.ok(!fs.existsSync(o));
});

test('build: a claim with no source whose text is on a page stops at G-CLAIM', async () => {
  const plan = seedPlan();
  plan.client.claims[0] = { id: 'years', text: '12 years selling homes on the bay' };
  plan.pages[1].sections[0].sub = '12 years selling homes on the bay';
  const gen = makeStubGen(tmpDir(), { plan });
  await assert.rejects((await buildOf(gen))({ root: gen, out: out() }), (e) => e.gate === 'G-CLAIM');
});

test('build: a words file with "lorem ipsum" stops at G-PLACEHOLDER; a missing asset at G-LINK', async () => {
  const gen = makeStubGen(tmpDir(), { words: { 'about.md': '---\ntitle: T\ndescription: D\n---\n\nLorem ipsum dolor sit.\n' } });
  await assert.rejects((await buildOf(gen))({ root: gen, out: out() }), (e) => e.gate === 'G-PLACEHOLDER' && /\/about\//.test(e.message));
  const plan = seedPlan();
  plan.pages[0].sections[0].image.src = '/media/not-there.jpg';
  const gen2 = makeStubGen(tmpDir(), { plan });
  await assert.rejects((await buildOf(gen2))({ root: gen2, out: out() }), (e) => e.gate === 'G-LINK' && /not-there/.test(e.message));
});
