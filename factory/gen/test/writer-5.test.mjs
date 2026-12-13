// WRITER-5: copy defects of the second look-check (writer side): W-HEAD, the new W-PHRASE count and places, W-END, the SECTIONS block
// of the prompt and the playbook. Invented clients only: Marlow Finch Homes, Tessera Dental.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, buildPrompt } from '../writer/write.mjs';
import { checkHead, checkEnd, checkPhrase, checkPage } from '../writer/checks.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const DIGEST = join(FIX, 'writer-marlow', 'digest.json');
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'writer5-' + n + '-'));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const codes = (ps) => ps.map((p) => p.code);
const AREAS = [{ name: 'Alder Bay' }, { name: 'Port Wren' }];
const P = 'homes for sale in Alder Bay';
const ph = (body, extra = {}) => checkPhrase({ body, phrase: P, areas: AREAS, ...extra });

// W-HEAD -------------------------------------------------------------------------------------------------------------
test('W-HEAD: a body h2 that a section of the page already shows is refused (trimmed, any case), with the exact message', () => {
  const headings = ['Buying by town', 'Start your search', 'How it goes'];
  for (const h of ['Buying by town', '  buying BY town  ', 'START YOUR SEARCH', 'How it goes']) {
    const r = checkHead({ body: 'Some words.\n\n## ' + h + '\n\nMore words.', headings });
    assert.deepEqual(codes(r), ['W-HEAD'], h);
    assert.ok(r[0].msg.includes('the page already shows a section named "') && r[0].msg.includes('": do not write that heading in the body'), r[0].msg);
  }
  assert.equal(checkHead({ body: '## Buying by town', headings })[0].msg, 'the page already shows a section named "Buying by town": do not write that heading in the body');
  // two hits: one problem that names both
  const two = checkHead({ body: '## Buying by town\n\nx\n\n## How it goes\n\ny', headings });
  assert.equal(two.length, 1);
  assert.ok(two[0].msg.includes('Buying by town') && two[0].msg.includes('How it goes'), two[0].msg);
});
test('W-HEAD: other headings, h3 and the Questions block pass; no sections known is silent', () => {
  const headings = ['Buying by town', 'Questions'];
  assert.deepEqual(checkHead({ body: '## Buying in the bay\n\nx\n\n### Buying by town\n\ny\n\nBuying by town is a line, not a heading.', headings }), []);
  assert.deepEqual(checkHead({ body: 'x\n\n## Questions\n\n### Is it?\n\nYes it is, and here are the eight words.', headings }), [], 'the Questions block is the core question list');
  assert.deepEqual(checkHead({ body: '## Buying by town', headings: [] }), []);
  assert.deepEqual(checkHead({ body: '## Buying by town' }), []);
});
test('W-HEAD: checkPage reads ctx.headings', () => {
  const entry = { type: 'contact', route: '/x/', area: null };
  const r = checkPage({ entry, fm: {}, body: '## Start your search\n\nWords.', expected: { title: 't', description: 'd', h1: 'h' }, hasForm: true, headings: ['Start your search'], routes: [], factText: '' });
  assert.ok(codes(r).includes('W-HEAD'), codes(r).join());
});

// W-PHRASE -----------------------------------------------------------------------------------------------------------
const GOOD = 'Intro words here.\n\nWe sell homes for sale in Alder Bay all year.\n\nMore words follow, then a last line.';
test('W-PHRASE: with the phrase not in the h1 or title the body holds it exactly once', () => {
  assert.deepEqual(ph(GOOD), []);
  assert.deepEqual(codes(ph('Intro.\n\nPlain words only.\n\nLast line.')), ['W-PHRASE'], 'none');
  for (const n of [2, 3, 4, 5]) {
    const body = 'Intro.\n\n' + ('We sell homes for sale in Alder Bay. ').repeat(n) + '\n\nLast line.';
    const r = ph(body);
    assert.deepEqual(codes(r), ['W-PHRASE'], n + ' times');
    assert.match(r[0].msg, /once only/, r[0].msg);
    assert.match(r[0].msg, new RegExp(n + ' times'));
  }
});
test('W-PHRASE: with the phrase already in the h1 or the title the body holds it 0 or 1 times', () => {
  for (const expected of [{ h1: 'Homes for sale in Alder Bay', title: 'T' }, { h1: 'H', title: 'Marlow | Homes for sale in Alder Bay' }]) {
    assert.deepEqual(ph('Intro.\n\nPlain words only.\n\nLast line.', { expected }), [], 'zero is allowed');
    assert.deepEqual(ph(GOOD, { expected }), [], 'one is allowed');
    const two = ph('Intro.\n\nWe sell homes for sale in Alder Bay. Also homes for sale in Alder Bay.\n\nLast line.', { expected });
    assert.deepEqual(codes(two), ['W-PHRASE']);
    assert.match(two[0].msg, /once only/);
  }
  // no expected given: the copied h1 or title of fm counts
  assert.deepEqual(ph('Intro.\n\nPlain words only.\n\nLast line.', { fm: { h1: 'Homes for sale in Alder Bay' } }), []);
  // a phrase in the description or the lede is not the h1 or title
  assert.deepEqual(codes(ph('Intro.\n\nPlain words only.\n\nLast line.', { fm: { description: 'Homes for sale in Alder Bay.' } })), ['W-PHRASE']);
});
test('W-PHRASE: never in a body heading outside the Questions block', () => {
  for (const h of ['## Working with homes for sale in Alder Bay', '### Homes for sale in Alder Bay']) {
    const r = ph('Intro.\n\n' + h + '\n\nWe sell homes for sale in Alder Bay here.\n\nLast line.', { expected: { h1: 'x' } });
    assert.deepEqual(codes(r), ['W-PHRASE', 'W-PHRASE'].slice(0, r.length), h);
    assert.ok(r.some((p) => /heading/.test(p.msg)), h + ': ' + JSON.stringify(r));
  }
  // the heading is the only hit of the phrase: the count is also off, the heading is still named
  const only = ph('Intro.\n\n## Homes for sale in Alder Bay\n\nPlain words.\n\nLast line.');
  assert.ok(only.some((p) => /heading/.test(p.msg)), JSON.stringify(only));
  // a "###" question of the Questions block may hold it
  const q = GOOD + '\n\n## Questions\n\n### What are homes for sale in Alder Bay like?\n\nThey are houses and flats near the water, with small gardens and shops.\n';
  assert.deepEqual(ph(q), []);
});
test('W-PHRASE: never in the last paragraph before the Questions block (the call to act)', () => {
  const bad = 'Intro.\n\nMiddle words here.\n\nCall me about homes for sale in Alder Bay today.';
  const r = ph(bad);
  assert.ok(r.some((p) => /last paragraph|call to act/.test(p.msg)), JSON.stringify(r));
  const withQ = bad + '\n\n## Questions\n\n### What are homes for sale in Alder Bay like?\n\nThey are houses and flats near the water, with small gardens.\n';
  assert.ok(ph(withQ).some((p) => /last paragraph|call to act/.test(p.msg)), 'the last paragraph before the block');
  // the same phrase in the middle, a clean last line: fine
  assert.deepEqual(ph(GOOD + '\n\n## Questions\n\n### What are homes for sale in Alder Bay like?\n\nThey are houses and flats near the water, with small gardens.\n'), []);
  // a body of one paragraph has no call to act apart from it
  assert.deepEqual(ph('Homes for sale in Alder Bay start here.'), []);
});
test('W-PHRASE: never in a sentence that ends with "?" outside the Questions block', () => {
  const bad = 'Intro.\n\nLooking for homes for sale in Alder Bay? We can help you today.\n\nLast line.';
  const r = ph(bad);
  assert.ok(r.some((p) => /question/.test(p.msg)), JSON.stringify(r));
  assert.ok(ph('Intro.\n\nReady? We sell homes for sale in Alder Bay.\n\nLast line.').length === 0, 'a question that has no phrase, then a statement');
  assert.ok(ph('Intro.\n\nWe sell homes for sale in Alder Bay. Who buys? Many people do.\n\nLast line.').length === 0, 'a question after the statement');
});
test('W-PHRASE: the phrase is not counted across a sentence end', () => {
  const p = 'buy a home alder bay';
  const body = 'Intro.\n\nWe help you buy a home. Alder Bay has three ways in. You can buy a home in Alder Bay.\n\nLast line.';
  assert.deepEqual(checkPhrase({ body, phrase: p, areas: AREAS }), [], 'one hit, not two');
});
test('W-PHRASE: the glued refusal stays', () => {
  const r = checkPhrase({ body: 'Intro.\n\nWe are a real estate agent Alder Bay for you.\n\nLast line.', phrase: 'real estate agent alder bay', areas: AREAS });
  assert.ok(r.some((p) => /way a person says it/.test(p.msg)), JSON.stringify(r));
});

// REVIEW (WRITER-5): a last paragraph that starts with its own heading line (no blank line between) is still the call to act.
test('W-PHRASE: the call to act is found when its heading line has no blank line after it', () => {
  const bad = 'Intro words.\n\nMiddle words here.\n\n## Start today\nCall me about homes for sale in Alder Bay today.';
  assert.ok(ph(bad).some((p) => /last paragraph|call to act/.test(p.msg)), JSON.stringify(ph(bad)));
  assert.deepEqual(ph('Intro words.\n\n## Our work\nWe sell homes for sale in Alder Bay.\n\n## Start today\nCall me today.'), []);
});
// REVIEW (WRITER-5): the dot of a short form (St., Mt., Ft.) in a place name is not a sentence end, so the phrase still counts once.
test('W-PHRASE: a place written with a short form and a dot (St. Helena) still counts', () => {
  const p = 'real estate agent st helena';
  assert.deepEqual(checkPhrase({ body: 'Intro.\n\nI am a real estate agent in St. Helena for you.\n\nLast line.', phrase: p, areas: [{ name: 'St Helena' }] }), []);
  assert.deepEqual(codes(checkPhrase({ body: 'Intro.\n\nI am a real estate agent. St. Helena has a river.\n\nLast line.', phrase: p, areas: [{ name: 'St Helena' }] })), ['W-PHRASE'], 'a real sentence end still breaks');
});

// W-END --------------------------------------------------------------------------------------------------------------
const action = { heading: 'Start your search', kind: 'form' };
const endMsg = 'the page ends with its own "Start your search" section: do not close the body with a contact section';
test('W-END: a page with a form or a cta section may not end its body with a contact section', () => {
  for (const h of ['Get in touch', 'Contact Marlow', 'Say hello', 'Reach her', 'reach out', 'Reach us', 'Call us today', 'Call him now', 'Call today', 'Talk to Marlow', 'Ask her', 'Ask a question', 'Ask about Alder Bay', 'Start with a call', 'Next steps', 'GET IN TOUCH today']) {
    const r = checkEnd({ body: 'Words.\n\n## Why it works\n\nx\n\n## ' + h + '\n\nCall me.', action });
    assert.deepEqual(codes(r), ['W-END'], h);
    assert.equal(r[0].msg, endMsg, h);
  }
});
test('W-END: the Questions block is not counted; another last heading, no action section or an earlier contact heading passes', () => {
  assert.deepEqual(codes(checkEnd({ body: 'x\n\n## Get in touch\n\ny\n\n## Questions\n\n### Is it?\n\nYes it is, and here are some eight words.', action })), ['W-END']);
  assert.deepEqual(checkEnd({ body: 'x\n\n## Why it works\n\ny\n\n## Questions\n\n### Is it?\n\nYes it is, and here are some eight words.', action }), []);
  assert.deepEqual(checkEnd({ body: '## Get in touch\n\ny\n\n## The homes\n\nz', action }), [], 'earlier');
  assert.deepEqual(checkEnd({ body: '## Get in touch\n\ny', action: null }), [], 'no form or cta section');
  assert.deepEqual(checkEnd({ body: '## Get in touch\n\ny' }), []);
  assert.deepEqual(checkEnd({ body: '## Contacting the office\n\ny\n\n## Callbacks\n\nz', action }), [], 'whole words only');
  assert.deepEqual(checkEnd({ body: 'No heading at all.', action }), []);
  assert.equal(checkEnd({ body: '## Contact\n\ny', action: { heading: '', kind: 'cta' } })[0].msg, 'the page ends with its own "cta" section: do not close the body with a contact section');
});
test('W-END: checkPage reads ctx.action', () => {
  const entry = { type: 'contact', route: '/x/', area: null };
  const r = checkPage({ entry, fm: {}, body: '## Get in touch\n\nWords.', expected: { title: 't', description: 'd', h1: 'h' }, hasForm: true, action, routes: [], factText: '' });
  assert.ok(codes(r).includes('W-END'), codes(r).join());
});

// the prompt ---------------------------------------------------------------------------------------------------------
test('the prompt SECTIONS block gives the heading of each section and the field labels of a form (area filled in)', async () => {
  const fake = fakeModel();
  const dir = tmp('prompt');
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', dir], { seam: fake.seam, out: () => {}, err: () => {} });
  assert.equal(code, 0);
  const buy = fake.calls.find((c) => c.routes.includes('/buy/')).prompt;
  const block = buy.slice(buy.indexOf('SECTIONS'), buy.indexOf('SPELLING'));
  assert.match(block, /\/buy\/: hero, steps, areas, form \(a form; a steps section; no faq\)/, 'the old line stays');
  assert.match(block, /areas "Buying by town"/);
  assert.match(block, /steps "How it goes"/);
  assert.match(block, /form "Start your search"[^\n]*Your name \(text\), Email \(email\), Phone \(tel\), How can Marlow help\? \(textarea\)/); // WRITER-6: label + type
  const fam = fake.calls.find((c) => c.routes.includes('/buy/alder-bay/')).prompt;
  assert.match(fam, /faq "Questions about Alder Bay"/);
  assert.match(fam, /form "Ask about Alder Bay"[^\n]*Your name \(text\), Email \(email\), Phone \(tel\), How can Marlow help\? \(textarea\)/);
  const sell = fake.calls.find((c) => c.routes.includes('/sell/')).prompt;
  assert.match(sell, /form "Get a price"[^\n]*(?!Your name)/);
  assert.match(buy, /already on the page/i, 'the block says a listed heading is not written again');
});
test('buildPrompt: a section with no heading is listed by kind only; a form with no known fields says so', () => {
  const plan = readJson(PLAN);
  const entries = [{ route: '/about/', type: 'about', page: plan.pages.find((p) => p.route === '/about/'), area: null }];
  const specs = [{ route: '/about/', title: 't', description: 'd', h1: 'h', phrase: null, audience: '', area: null, sections: [], placeFacts: [], questions: { phrases: [] } }];
  const { prompt } = buildPrompt({ plan, digest: readJson(DIGEST), specs, entries, routes: ['/about/'] });
  assert.match(prompt, /team "Who you work with"/);
  assert.match(prompt, /cta "Say hello"/);
  assert.ok(!/hero ""/.test(prompt) && !/prose ""/.test(prompt));
});

// the playbook -------------------------------------------------------------------------------------------------------
test('the playbook: the new phrase rule and four rules, W-PHRASE changed, W-HEAD and W-END listed; the old count line is gone', () => {
  const pb = readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8');
  for (const line of [
    "Say the page's topic in your own words. The exact phrase stands once at most (not at all when the h1 or title already has it), in a plain statement in the first 100 words, never in a heading, a question or the call to act.",
    'Never use the phrase to say what the person is: use the title from the facts ("broker", never "agent" for a broker).',
    'The first body sentence names the person or the office; "she", "he" or "they" come only after that.',
    'Do not write a heading that a section of the page already shows, and do not close the body with a contact section when the page has a form or a call-to-act section.',
    "The form's fields are listed so that you never ask for a detail the form lacks. Do not list, count or describe the fields; the reader sees the form.", // WRITER-6 replaced rule (iv)
    '- W-HEAD:', '- W-END:',
  ]) assert.ok(pb.includes(line), 'missing from playbook.md: ' + line);
  assert.ok(!/once at least, four times at most|at most 4 times in all|at least once and at most four times/.test(pb), 'the old 1-to-4 count is gone');
  assert.match(pb, /- W-PHRASE: [^\n]*once only/);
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
test('run: a body heading that a plan section already shows is sent back once (area filled in), then written clean', async () => {
  const r = await run(beforeQ({ route: '/buy/alder-bay/', add: '## Questions about Alder Bay\n\nPlain words about the town.' }));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/buy/alder-bay/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/buy\/alder-bay\/ W-HEAD: the page already shows a section named "Questions about Alder Bay"/);
  assert.ok(!readFileSync(join(r.out, 'buy__alder-bay.md'), 'utf8').includes('## Questions about Alder Bay'));
});
test('run: a contact closing on a page with a form is sent back once', async () => {
  const r = await run(beforeQ({ route: '/buy/alder-bay/', add: '## Get in touch\n\nPlain words about the call.' }));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/buy/alder-bay/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/buy\/alder-bay\/ W-END: the page ends with its own "Ask about Alder Bay" section/);
});
test('run: the phrase in a heading or the call to act is sent back once', async () => {
  const r = await run((route, n, page) => (route === '/sell/' && n <= 1 ? { ...page, body: page.body + '\n\nCall me about ' + 'sell my house in alder bay' + '.' } : page));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/sell/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/sell\/ W-PHRASE: /);
});
test('run: the stand-in model passes every page of the plan on the first call (no retry)', async () => {
  const r = await run(null);
  assert.equal(r.code, 0, r.errs.join('\n'));
  const per = new Map();
  for (const c of r.fake.calls) for (const x of c.routes) per.set(x, (per.get(x) || 0) + 1);
  assert.ok([...per.values()].every((n) => n === 1), JSON.stringify([...per]));
  void writeFileSync;
});
