// WRITER-4: copy defects a fresh look-checker found on the first real draft (the writer side): W-FORM, W-SPELL, the prompt lines and the
// playbook rules. Invented clients only: Marlow Finch Homes, Tessera Dental.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, buildPrompt } from '../writer/write.mjs';
import { checkForm, checkSpell, checkPage, countryOf } from '../writer/checks.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const DIGEST = join(FIX, 'writer-marlow', 'digest.json');
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'writer4-' + n + '-'));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const codes = (ps) => ps.map((p) => p.code);

// W-FORM -------------------------------------------------------------------------------------------------------------
test('W-FORM: a page with no form section may not point to a form on the page', () => {
  const bad = ['Use the form on this page to ask.', 'See the form below.', 'The form above takes a minute.', 'Fill in the form and I will call.', 'Please FILL OUT THE FORM today.', 'Use the form.', 'Send it with the form here.'];
  for (const t of bad) {
    const r = checkForm({ body: t, fm: {}, hasForm: false });
    assert.deepEqual(codes(r), ['W-FORM'], t);
    assert.ok(r[0].msg.includes('this page has no form: send the reader to the contact page instead'), t);
  }
  assert.deepEqual(codes(checkForm({ body: 'ok', fm: { hero_lede: 'Use the form below.' }, hasForm: false })), ['W-FORM'], 'hero_lede');
  assert.deepEqual(codes(checkForm({ body: '## Questions\n\n### How?\n\nFill in the form and wait for a call.\n', fm: {}, hasForm: false })), ['W-FORM'], 'questions are in the body');
  // with a form section, or no word of a form: silent
  for (const t of bad) assert.deepEqual(checkForm({ body: t, fm: {}, hasForm: true }), [], 'a page with a form: ' + t);
  assert.deepEqual(checkForm({ body: 'Write to me on the [contact page](/contact/). The platform is not a form of ads.', fm: {}, hasForm: false }), []);
});

// W-SPELL ------------------------------------------------------------------------------------------------------------
test('W-SPELL: British forms are refused for a US client, each with its US form', () => {
  const pairs = [['licence', 'license'], ['licences', 'licenses'], ['licenced', 'licensed'], ['neighbourhood', 'neighborhood'], ['neighbourhoods', 'neighborhoods'], ['colour', 'color'], ['colours', 'colors'], ['centre', 'center'], ['centres', 'centers'], ['favourite', 'favorite'], ['organise', 'organize'], ['organised', 'organized'], ['realise', 'realize'], ['realised', 'realized'], ['programme', 'program'], ['enquiry', 'inquiry'], ['enquiries', 'inquiries'], ['whilst', 'while'], ['metres', 'meters'], ['kilometres', 'kilometers']];
  for (const [b, us] of pairs) {
    const r = checkSpell({ body: 'We say ' + b.toUpperCase() + ' here and also ' + b + '.', fm: {}, country: 'US' });
    assert.deepEqual(codes(r), ['W-SPELL'], b);
    assert.ok(r[0].msg.includes('"' + b + '"') && r[0].msg.includes('"' + us + '"'), b + ' -> ' + us + ': ' + r[0].msg);
  }
  assert.deepEqual(checkSpell({ body: 'The license and the neighborhood center, a favorite color. A licensee. Licencelike.', fm: {}, country: 'US' }), [], 'the US forms and non-whole words pass');
  assert.deepEqual(codes(checkSpell({ body: 'ok', fm: { hero_lede: 'Your colour pick.' }, country: 'US' })), ['W-SPELL'], 'hero_lede');
  assert.deepEqual(codes(checkSpell({ body: '## Questions\n\n### How?\n\nAsk an enquiry about it now.\n', fm: {}, country: 'US' })), ['W-SPELL'], 'questions are in the body');
});
test('W-SPELL: any other country, or no country, is silent', () => {
  for (const c of ['GB', 'AU', 'CA', '', undefined, null]) assert.deepEqual(checkSpell({ body: 'Our licence and neighbourhood centre.', fm: {}, country: c }), [], String(c));
});
test('W-SPELL: a place name or the business name that holds a British form is not refused', () => {
  const names = ['Harbour Centre Park', 'Centre Street Realty'];
  assert.deepEqual(checkSpell({ body: 'Walk to Harbour Centre Park, then to centre street realty. They are close.', fm: {}, country: 'US', names }), []);
  assert.deepEqual(codes(checkSpell({ body: 'Walk to Harbour Centre Park and find the centre of town.', fm: {}, country: 'US', names })), ['W-SPELL'], 'a bare centre outside the name is still refused');
});
test('W-SPELL: a British form in the plan values is reported as the plan\'s', () => {
  const expected = { title: 'Licence help in Alder Bay', description: 'Fine.', h1: 'Neighbourhood help' };
  const r = checkSpell({ body: 'Plain words.', fm: { ...expected }, expected, country: 'US' });
  assert.deepEqual(codes(r), ['W-SPELL']);
  assert.ok(r[0].msg.includes("the plan's title has") && r[0].msg.includes("the plan's h1 has"), r[0].msg);
  assert.ok(!r[0].msg.includes("the plan's description"), 'a clean value is not named');
  assert.ok(r[0].msg.includes('plan'), 'names the plan so the operator knows the writer cannot fix it');
  // a writer that changed the title to a British form gets the writer message
  const w = checkSpell({ body: 'Plain.', fm: { title: 'Licence', description: 'Fine.', h1: 'H' }, expected: { title: 'License', description: 'Fine.', h1: 'H' }, country: 'US' });
  assert.ok(!w[0].msg.includes("the plan's"), w[0].msg);
});

test('countryOf reads client.country, then client.market, then a US privacy standard of the legal block', () => {
  assert.equal(countryOf({ client: { country: 'US' } }), 'US');
  assert.equal(countryOf({ client: { country: { value: 'us', source: 'x' } } }), 'US');
  assert.equal(countryOf({ client: { market: 'GB' } }), 'GB');
  assert.equal(countryOf({ client: { legal: { privacy: 'standard-us' } } }), 'US');
  assert.equal(countryOf({ client: { country: 'GB', legal: { privacy: 'standard-us' } } }), 'GB');
  assert.equal(countryOf({ client: {} }), '');
  assert.equal(countryOf({}), '');
});

test('checkPage carries both checks', () => {
  const entry = { type: 'about', route: '/about/' };
  const body = 'Use the form on this page. Our licence.';
  const r = checkPage({ entry, fm: {}, body, expected: { title: 't', description: 'd', h1: 'h' }, hasForm: false, country: 'US', routes: [], factText: '' });
  assert.ok(codes(r).includes('W-FORM') && codes(r).includes('W-SPELL'), codes(r).join());
});

// the prompt ---------------------------------------------------------------------------------------------------------
test('the prompt names the section kinds in order, with the form, steps and faq facts, and the spelling of the country', async () => {
  const fake = fakeModel();
  const dir = tmp('prompt');
  const code = await main(['--plan', PLAN, '--digest', DIGEST, '--places', PLACES, '--out', dir], { seam: fake.seam, out: () => {}, err: () => {} });
  assert.equal(code, 0);
  const about = fake.calls.find((c) => c.routes.includes('/about/')).prompt;
  assert.match(about, /\n- \/about\/: hero, prose, team, cta \(no form; no steps section; no faq\)/);
  const hv = fake.calls.find((c) => c.routes.includes('/sell/')).prompt;
  assert.match(hv, /\n- \/sell\/: hero, prose, form \(a form; no steps section; no faq\)/);
  const buy = fake.calls.find((c) => c.routes.includes('/buy/')).prompt;
  assert.match(buy, /\n- \/buy\/: hero, steps, areas, form \(a form; a steps section; no faq\)/);
  const fam = fake.calls.find((c) => c.routes.includes('/buy/alder-bay/')).prompt;
  assert.match(fam, /\n- \/buy\/alder-bay\/: hero, prose, faq, form \(a form; no steps section; a faq\)/);
  assert.match(about, /SPELLING: .*American English.*license.*neighborhood.*center.*December 13, 2026/);
});
test('the prompt carries no SPELLING line when the plan has no country', () => {
  const plan = readJson(PLAN);
  plan.client.legal.privacy = 'standard'; plan.client.legal.terms = 'standard';
  const entries = [{ route: '/about/', type: 'about', page: plan.pages.find((p) => p.route === '/about/'), area: null }];
  const specs = [{ route: '/about/', title: 't', description: 'd', h1: 'h', phrase: null, audience: '', area: null, sections: [], placeFacts: [], questions: { phrases: [] } }];
  const { prompt } = buildPrompt({ plan, digest: readJson(DIGEST), specs, entries, routes: ['/about/'] });
  assert.ok(!prompt.includes('SPELLING'));
  assert.ok(prompt.includes('/about/: hero, prose, team, cta'));
});

// the playbook -------------------------------------------------------------------------------------------------------
test('the playbook holds the four new rules, word for word', () => {
  const pb = readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8');
  for (const line of [
    'Spell for the client\'s country (US: license, neighborhood, center; dates as "December 13, 2026").',
    'The person\'s years and licence history are told in full on the about page only. On any other page: at most one short clause, never a paragraph of its own.',
    'A place page is for someone who may live there: homes, streets, parks, transit, schools as things. At most two history or number facts on the page; no incorporation dates, areas in square miles, census counts or route numbers beyond those two.',
    'When the page has a steps section, the body does not tell the same steps again; it adds what the steps do not say.',
    'W-FORM:', 'W-SPELL:',
  ]) assert.ok(pb.includes(line), 'missing from playbook.md: ' + line);
});

// the run, with the stand-in model -----------------------------------------------------------------------------------
async function run(tweak, planEdit) {
  const plan = readJson(PLAN);
  if (planEdit) planEdit(plan);
  const dir = tmp('run'), pf = join(dir, 'plan.json');
  writeFileSync(pf, JSON.stringify(plan));
  const fake = fakeModel({ tweak });
  const out = join(dir, 'words'), errs = [];
  const code = await main(['--plan', pf, '--digest', DIGEST, '--places', PLACES, '--out', out], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  return { code, out, fake, errs, rep: existsSync(join(out, '_writer.json')) ? readJson(join(out, '_writer.json')) : null };
}
const addTo = (route, text, upto = 1) => (r, n, page) => (r === route && n <= upto ? { ...page, body: page.body + '\n\n' + text } : page);

test('run: a page with no form that says "use the form on this page" is sent back once, then written clean', async () => {
  const r = await run(addTo('/about/', 'Use the form on this page to write to me.'));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/about/'));
  assert.equal(calls.length, 2, 'asked once more');
  assert.match(calls[1].prompt, /\/about\/ W-FORM: .*this page has no form: send the reader to the contact page instead/);
  assert.ok(!readFileSync(join(r.out, 'about.md'), 'utf8').includes('form on this page'));
});
test('run: a page WITH a form section may point to it', async () => {
  const r = await run(addTo('/sell/', 'Use the form on this page to write to me.', 9));
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.fake.calls.filter((c) => c.routes.includes('/sell/')).length, 1);
  assert.ok(readFileSync(join(r.out, 'sell.md'), 'utf8').includes('form on this page'));
});
test('run: British spelling on a US page is refused, then fixed on the retry', async () => {
  const r = await run(addTo('/about/', 'My licence and the neighbourhood centre.'));
  assert.equal(r.code, 0, r.errs.join('\n'));
  const calls = r.fake.calls.filter((c) => c.routes.includes('/about/'));
  assert.equal(calls.length, 2);
  assert.match(calls[1].prompt, /\/about\/ W-SPELL: .*"licence".*"license"/);
});
test('run: the same words pass for a client of another country', async () => {
  const r = await run(addTo('/about/', 'My licence and the neighbourhood centre.', 9), (p) => { p.client.country = 'GB'; });
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.fake.calls.filter((c) => c.routes.includes('/about/')).length, 1);
  assert.match(r.fake.calls[0].prompt, /SPELLING: .*British English/);
  assert.ok(!r.fake.calls[0].prompt.includes('American English'), 'no US spelling line for GB');
});
test('run: a British form in the plan title fails the page and the problem names the plan', async () => {
  const r = await run(null, (p) => { p.pages.find((x) => x.route === '/about/').title = 'About our licence work'; });
  assert.equal(r.code, 1);
  const row = r.rep.pages.find((x) => x.route === '/about/');
  assert.equal(row.written, false);
  assert.ok(row.problems.some((m) => m.startsWith('W-SPELL') && m.includes("the plan's title has")), row.problems.join(' | '));
});

test('run: the client\'s name, the office address and the plan\'s place names that hold a British form are left alone', async () => {
  const r = await run(null, (p) => {
    p.client.name.value = 'Marlow Centre Homes';
    p.client.contact.address.value.street = '18 Harbour Centre Road';
    p.areas.find((a) => a.slug === 'alder-bay').name = 'Alder Centre';
    p.pages.find((x) => x.route === '/about/').title = 'About Marlow Centre Homes';
  });
  assert.equal(r.code, 0, r.errs.join('\n'));
  const spell = r.rep.pages.flatMap((x) => x.problems || []).filter((m) => m.startsWith('W-SPELL'));
  assert.deepEqual(spell, [], 'names are not refused: ' + spell.join(' | '));
  assert.ok(r.rep.pages.find((x) => x.route === '/buy/alder-bay/').written !== false, 'the family page of the renamed area is written');
});
test('namesOf: the client, its people, its office street and city, and the plan\'s areas', async () => {
  const { namesOf } = await import('../writer/write.mjs');
  const n = namesOf(readJson(PLAN));
  for (const x of ['Marlow Finch Homes', 'Marlow Finch', '18 Tern Street, Suite 2', 'Alder Bay', 'Port Wren', 'Quince Hollow']) assert.ok(n.includes(x), x);
});

test('W-FORM: a pointer to the form of ANOTHER page passes; a pointer to this page is still refused', () => {
  const routes = ['/', '/about/', '/sell/', '/contact/'];
  const titles = ['Marlow Finch Homes | Alder Bay real estate agent', 'Selling a home | Marlow Finch Homes', 'Contact | Marlow Finch Homes'];
  const ok = ['Use the form on the contact page.', 'Write to me with the contact form.', 'Send it with the form on our contact page.',
    'Fill in the form on the [contact page](/contact/) and I will call.', 'Use the form at [this link](/sell/) to ask for a price.',
    'Fill out the form on the Selling a home page.', 'USE THE FORM ON THE CONTACT PAGE.'];
  for (const t of ok) assert.deepEqual(checkForm({ body: t, fm: {}, hasForm: false, routes, titles }), [], t);
  // "contact page" / "contact form" pass on their own, with no route or title known
  for (const t of ['Use the form on the contact page.', 'Fill in the form under Contact Form on the site.']) assert.deepEqual(checkForm({ body: t, fm: {}, hasForm: false }), [], 'alone: ' + t);
  const bad = ['Use the form on this page to ask.', 'See the form below on the contact page.', 'The form above links to the contact page.', 'Use the form.',
    'Fill in the form and I will call you back about it.', 'Please FILL OUT THE FORM today.', 'Use the form to contact me.',
    'Use the form and then, after a short wait, read the contact page.', 'Use the form; the home page has more.'];
  for (const t of bad) assert.deepEqual(codes(checkForm({ body: t, fm: {}, hasForm: false, routes, titles })), ['W-FORM'], t);
});
test('run: "use the form on the contact page" on a page with no form is written at once', async () => {
  const r = await run(addTo('/about/', 'Use the form on the contact page to write to me.', 9));
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.fake.calls.filter((c) => c.routes.includes('/about/')).length, 1, 'no retry');
  assert.ok(readFileSync(join(r.out, 'about.md'), 'utf8').includes('form on the contact page'));
});
test('run: a plan page title passed to W-FORM lets "fill out the form on the <title> page" through', async () => {
  const r = await run(addTo('/about/', 'Fill out the form on the Selling a home page.', 9));
  assert.equal(r.code, 0, r.errs.join('\n'));
  assert.equal(r.fake.calls.filter((c) => c.routes.includes('/about/')).length, 1, 'no retry');
});
