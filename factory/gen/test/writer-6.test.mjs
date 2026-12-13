// WRITER-6: a body that retells the form (W-FORMTELL), a "guides" list that links non-guide pages (W-GUIDES), the form fields given as
// label + type in the prompt, the type and audience of each linkable page, the playbook. Invented clients only: Marlow Finch Homes, Tessera Dental.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../writer/write.mjs';
import { checkFormTell, checkGuides, checkPage } from '../writer/checks.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const DIGEST = join(FIX, 'writer-marlow', 'digest.json');
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'writer6-' + n + '-'));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const codes = (ps) => ps.map((p) => p.code);
const tell = (body) => checkFormTell({ body });
const fmsg = (what) => 'the body describes the form ("' + what + '"): the form stands on the page; do not list or describe its fields';

// W-FORMTELL ---------------------------------------------------------------------------------------------------------
test('W-FORMTELL: a body heading with the word form is refused, with the exact message (any case, h2 to h4)', () => {
  for (const h of ['## What the form asks', '### Your form', '## FORM details', '#### The Contact Form']) {
    const r = tell('Some words.\n\n' + h + '\n\nMore words.');
    assert.deepEqual(codes(r), ['W-FORMTELL'], h);
    assert.equal(r[0].msg, fmsg(h.replace(/^#+\s*/, '')), h);
  }
});
test('W-FORMTELL: a sentence with form or note and an ask, field or box word is refused', () => {
  for (const s of [
    'The form on this page has five fields.',
    'The form asks for your name and your email.',
    'The form asks you to write a few words.',
    'Please fill in the boxes of the form.',
    'The note box asks for a short message.',
    'Use the form and ask for a call back.',
    'A note field is on the form.',
    'The FORM has three Fields.',
  ]) {
    const r = tell('Intro words.\n\n' + s + ' Then more words follow here.');
    assert.deepEqual(codes(r), ['W-FORMTELL'], s);
    assert.ok(r[0].msg.startsWith('the body describes the form ("') && r[0].msg.endsWith('"): the form stands on the page; do not list or describe its fields'), r[0].msg);
  }
  // the quoted part is the sentence, cut to 80 characters
  const long = 'The form on this page has five fields and each of them is named with a very long label that goes on and on and on.';
  const r = tell('Intro.\n\n' + long + '\n\nLast line.');
  assert.equal(r[0].msg, fmsg(long.trim().slice(0, 80)));
  assert.equal(long.trim().slice(0, 80).length, 80);
});
test('W-FORMTELL: a plain pointer to the form passes; so do the words apart, whole words only, and the Questions block', () => {
  for (const s of [
    'Use the form on this page.',
    'Send us the contact form when you are ready.',
    'Send a note with the form below.',
    'Ask about Alder Bay with the form.',
    'Tell us what you need in a note.',
    'We inform you at each step.',
    'It is a formal process with notes along the way.',
    'The boxes are packed on moving day.',
    'We walk the field behind the park.',
  ]) assert.deepEqual(tell('Intro words.\n\n' + s + '\n\nLast line.'), [], s);
  // a sentence end between the two words: two sentences, no hit
  assert.deepEqual(tell('Use the form. The fields are short.'), []);
  assert.deepEqual(tell('Use the form! What does a note hold? Boxes are packed.'), []);
  assert.deepEqual(tell('Use the form; the field is short.'), [], 'a semicolon ends a sentence');
  // the Questions block is not read (the core reads it as the question list)
  assert.deepEqual(tell('Intro words.\n\n## Questions\n\n### What does the form ask for?\n\nThe form asks for your name and your email, in two short fields.\n'), []);
  // the same sentence before the block is refused
  assert.deepEqual(codes(tell('The form asks for your name.\n\n## Questions\n\n### Is it?\n\nYes it is, and here are some eight words.')), ['W-FORMTELL']);
});
test('W-FORMTELL: a sentence wrapped over two lines of one paragraph is still one sentence; list items stay apart (reviewer)', () => {
  assert.deepEqual(codes(tell('Intro words.\n\nThe form on this page\nhas five fields. More words.\n')), ['W-FORMTELL']);
  assert.deepEqual(codes(tell('Intro.\n\nYou can send a note\nand we read each box of it.\n')), ['W-FORMTELL']);
  assert.deepEqual(tell('Intro.\n\n- Send a note\n- Pick a box size\n\nLast line.'), [], 'two list items are two sentences');
  assert.deepEqual(tell('Use the form\n\nThe fields of the park are green.'), [], 'two paragraphs are two sentences');
});
test('W-FORMTELL: one problem for a page, naming every hit; checkPage runs it', () => {
  const r = tell('## About the form\n\nThe form has four fields. The form asks for a note.\n');
  assert.equal(r.length, 1);
  assert.ok(r[0].msg.includes('About the form') && r[0].msg.includes('The form has four fields') && r[0].msg.includes('The form asks for a note'), r[0].msg);
  const entry = { type: 'contact', route: '/x/', area: null };
  const c = checkPage({ entry, fm: {}, body: 'Words.\n\nThe form on this page has five fields.', expected: { title: 't', description: 'd', h1: 'h' }, hasForm: true, routes: [], factText: '' });
  assert.ok(codes(c).includes('W-FORMTELL'), codes(c).join());
});

// W-GUIDES -----------------------------------------------------------------------------------------------------------
const PAGES = [
  { route: '/', type: 'home' }, { route: '/about/', type: 'about' }, { route: '/contact/', type: 'contact' }, { route: '/sell/', type: 'service' },
  { route: '/guides/sell-fast/', type: 'guide' }, { route: '/guides/sell-prep/', type: 'guide' }, { route: '/guides/buy-first/', type: 'guide' }, { route: '/areas/alder-bay/', type: 'area' },
];
const gd = (body) => checkGuides({ body, pages: PAGES });
const gmsg = (h, r) => 'the list under "' + h + '" links ' + r + ', which is not a guide page';
test('W-GUIDES: under a heading with guide or guides every link must go to a guide page; the others are refused, with the exact message', () => {
  const body = 'Intro.\n\n## Guides to read first\n\n- [Buyer guide](/guides/buy-first/)\n- [About the agent](/about/)\n- [Sell prep](/guides/sell-prep/)\n\nLast words.';
  const r = gd(body);
  assert.deepEqual(codes(r), ['W-GUIDES']);
  assert.equal(r[0].msg, gmsg('Guides to read first', '/about/'));
  for (const [h, bad, type] of [['Seller GUIDE', '/contact/', 'contact'], ['A guide', '/sell/', 'service'], ['Guides', '/', 'home'], ['Read these guides', '/areas/alder-bay/', 'area']]) {
    const x = gd('Intro.\n\n### ' + h + '\n\n[x](/guides/sell-fast/) and [y](' + bad + ')\n');
    assert.deepEqual(codes(x), ['W-GUIDES'], h + ' ' + type);
    assert.equal(x[0].msg, gmsg(h, bad));
  }
  // two refused links: one problem naming both
  const two = gd('## Guides\n\n[a](/about/) [b](/contact/)\n');
  assert.equal(two.length, 1);
  assert.ok(two[0].msg.includes(gmsg('Guides', '/about/')) && two[0].msg.includes(gmsg('Guides', '/contact/')), two[0].msg);
});
test('W-GUIDES: guide links, other headings, links after the next heading, unknown routes and outside links pass', () => {
  assert.deepEqual(gd('## Guides\n\n[a](/guides/sell-fast/) [b](/guides/sell-prep/#top)\n'), []);
  assert.deepEqual(gd('## Our work\n\n[a](/about/) [b](/contact/)\n'), [], 'not a guide heading');
  assert.deepEqual(gd('## Guidelines for sellers\n\n[a](/about/)\n'), [], 'whole word only');
  assert.deepEqual(gd('## Guides\n\n[a](/guides/sell-fast/)\n\n## More\n\n[b](/about/)\n'), [], 'the section ends at the next heading');
  assert.deepEqual(gd('## Guides\n\n[a](/guides/sell-fast/)\n\n### Next\n\n[b](/about/)\n'), [], 'a heading of any level ends it');
  assert.deepEqual(gd('## Guides\n\n[a](/no-such-page/) [b](https://example.org/x/)\n'), [], 'a route the plan lacks is not this check');
  assert.deepEqual(gd('## Guides\n\nNo links here.\n'), []);
  assert.deepEqual(checkGuides({ body: '## Guides\n\n[a](/about/)\n' }), [], 'no pages known: silent');
  assert.deepEqual(checkGuides({ body: '## Guides\n\n[a](/about/)\n', pages: [] }), []);
  // the Questions block is not read
  assert.deepEqual(gd('Intro.\n\n## Questions\n\n### Which guides help?\n\nRead [the about page](/about/) for the eight words of this answer.\n'), []);
});
test('W-GUIDES: checkPage reads ctx.pages', () => {
  const entry = { type: 'service', route: '/sell/', area: null };
  const c = checkPage({ entry, fm: {}, body: '## Guides to read first\n\n[About](/about/)\n', expected: { title: 't', description: 'd', h1: 'h' }, hasForm: true, pages: PAGES, routes: ['/about/'], factText: '' });
  assert.ok(codes(c).includes('W-GUIDES'), codes(c).join());
});

// the prompt ---------------------------------------------------------------------------------------------------------
async function prompts() {
  const fake = fakeModel();
  const dir = tmp('prompt');
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', dir], { seam: fake.seam, out: () => {}, err: () => {} });
  assert.equal(code, 0);
  return fake;
}
test('the SECTIONS block gives each form field as label + type, a select as label + (a choice of: ...), and says why', async () => {
  const fake = await prompts();
  const buy = fake.calls.find((c) => c.routes.includes('/buy/')).prompt;
  const block = buy.slice(buy.indexOf('SECTIONS'), buy.indexOf('SPELLING'));
  assert.match(block, /form "Start your search"[^\n]*Your name \(text\), Email \(email\), Phone \(tel\), How can Marlow help\? \(textarea\)/);
  assert.match(block, /The fields are listed only so that you never ask the reader for a detail the form has no field for\./);
  assert.match(block, /Never list, count or describe the fields\./);
  assert.ok(!/ask the reader only for details the form has a field for/.test(block), 'the old WRITER-5 wording is gone');
  const sell = fake.calls.find((c) => c.routes.includes('/sell/')).prompt;
  assert.match(sell, /form "Get a price"[^\n]*Home address \(text\), Your name \(text\), Email \(email\), When do you plan to sell\? \(a choice of: In 3 months, In 6 months, Not sure yet\)/);
  assert.ok(!/When do you plan to sell\? \(select\)/.test(sell));
});
test('the facts list the pages the writer may link with their type and audience (family members too)', async () => {
  const fake = await prompts();
  const buy = fake.calls.find((c) => c.routes.includes('/buy/')).prompt;
  const facts = JSON.parse(buy.slice(buy.indexOf('THE FACTS'), buy.indexOf('\n\n', buy.indexOf('THE FACTS'))).split('):\n')[1]);
  const by = (r) => facts.pages.find((p) => p.route === r);
  assert.deepEqual(by('/buy/'), { route: '/buy/', title: by('/buy/').title, type: 'service', audience: 'First-time and move-up buyers' });
  assert.equal(by('/about/').type, 'about');
  assert.equal(by('/about/').audience, '');
  assert.equal(by('/buy/alder-bay/').type, 'service-area', 'a member page is linkable, so it is listed');
  assert.equal(by('/buy/alder-bay/').audience, 'First-time and move-up buyers');
  for (const p of facts.pages) assert.ok(typeof p.route === 'string' && typeof p.title === 'string' && typeof p.type === 'string' && typeof p.audience === 'string', JSON.stringify(p));
});

// the playbook -------------------------------------------------------------------------------------------------------
test('the playbook: rule (iv) replaced, the guides rule added, W-FORMTELL and W-GUIDES listed', () => {
  const pb = readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8');
  for (const line of [
    "The form's fields are listed so that you never ask for a detail the form lacks. Do not list, count or describe the fields; the reader sees the form.",
    'A list of guides links only guide pages written for the reader of this page (a page for sellers lists the guides for sellers). The about page and the contact page are not guides.',
    "Give the person's role in full, as the facts give it, the first time a page names the person; use the same words on every page.",
    'Never write a section or a sentence that says what the page does not cover or what the facts do not hold. If the facts hold nothing on a topic, leave the topic out.',
    '- W-FORMTELL:', '- W-GUIDES:',
  ]) assert.ok(pb.includes(line), 'missing from playbook.md: ' + line);
  assert.ok(!pb.includes("Ask the reader only for details the page's form has a field for."), 'the WRITER-5 rule (iv) is replaced');
});

// the run, with the stand-in model -----------------------------------------------------------------------------------
async function run(tweak) {
  const dir = tmp('run');
  const fake = fakeModel({ tweak });
  const out = join(dir, 'words'), errs = [];
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', out], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  return { code, out, fake, errs, rep: existsSync(join(out, '_writer.json')) ? readJson(join(out, '_writer.json')) : null };
}
const beforeQ = (text) => (route, n, page) => {
  if (!(n <= 1 && route === text.route)) return page;
  const i = page.body.indexOf('## Questions');
  return { ...page, body: i < 0 ? page.body + '\n\n' + text.add : page.body.slice(0, i) + text.add + '\n\n' + page.body.slice(i) };
};
test('run: a body that retells the form is sent back once with the W-FORMTELL line, then written clean', async () => {
  const r = await run(beforeQ({ route: '/buy/alder-bay/', add: '## What the form asks\n\nThe form on this page has five fields. Write your name and your email.' }));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/buy/alder-bay/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/buy\/alder-bay\/ W-FORMTELL: the body describes the form \("What the form asks"\)/);
  assert.ok(!readFileSync(join(r.out, 'buy__alder-bay.md'), 'utf8').includes('What the form asks'));
});
test('run: a guides list that links a page that is not a guide is sent back once with the W-GUIDES line', async () => {
  const r = await run(beforeQ({ route: '/sell/', add: '## Guides to read first\n\n- [About the agent](/about/)\n- [Contact](/contact/)' }));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/sell/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/sell\/ W-GUIDES: the list under "Guides to read first" links \/about\/, which is not a guide page/);
});
test('run: the stand-in model passes every page of the plan on the first call (no retry)', async () => {
  const r = await run(null);
  assert.equal(r.code, 0, r.errs.join('\n'));
  const per = new Map();
  for (const c of r.fake.calls) for (const x of c.routes) per.set(x, (per.get(x) || 0) + 1);
  assert.ok([...per.values()].every((n) => n === 1), JSON.stringify([...per]));
});
