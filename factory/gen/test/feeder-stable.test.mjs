// feeder-stable: a second plan keeps the first plan's addresses (F-STABLE), never promises a feature the site lacks (F-FEATURE)
// and spells for the client's country (F-SPELL). The model is a stand-in behind the seam; no real call. Invented client: Marlow Finch Homes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gather } from '../feeder/gather.mjs';
import * as F from '../feeder/feed.mjs';
import { validatePlan } from '../plan/validate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const CLIENT = path.join(HERE, 'fixtures', 'run-marlow', 'client');
const SEED = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8'));
const EXAMPLE = fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8');
const PLAYBOOK = fs.readFileSync(path.join(HERE, '..', 'feeder', 'playbook.md'), 'utf8');
const BASE = { ...gather({ run: RUN, client: CLIENT }), orders: [] };
const clone = (o) => JSON.parse(JSON.stringify(o));
const ans = (p) => JSON.stringify(p);
const page = (p, route) => p.pages.find((x) => x.route === route);

// a good plan: the seed, its one legal line quoting an official record is marked verbatim
function goodPlan() {
  const p = clone(SEED);
  p.client.legal.lines.find((l) => l.id === 'licence').verbatim = true;
  const home = page(p, '/');
  home.sections = home.sections.filter((s) => s.kind !== 'stats'); // a thin stats section is F-HOME's business, not this test's
  return p;
}
// a plan as the model writes it: the same plan, so the previous plan and the new one are two copies
const PREV = goodPlan();

function stub(answers) {
  const calls = [];
  const seam = async (req) => { calls.push(req); const a = answers[Math.min(calls.length - 1, answers.length - 1)]; return typeof a === 'function' ? a(req, calls.length) : a; };
  return { seam, calls };
}
async function run(digest, answers, { previous, validate = () => [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-stable-'));
  const dg = path.join(dir, 'digest.json'); const out = path.join(dir, 'plan.json');
  fs.writeFileSync(dg, JSON.stringify(digest, null, 2));
  const argv = ['--digest', dg, '--out', out];
  if (previous !== undefined) { const pf = path.join(dir, 'old-plan.json'); fs.writeFileSync(pf, JSON.stringify(previous, null, 2)); argv.push('--previous', pf); }
  const st = stub(answers); const errs = [];
  const code = await F.main(argv, { seam: st.seam, validate, schemaPath: path.join(dir, 'none.json'), err: (m) => errs.push(m), out: () => {} });
  return { code, calls: st.calls, errs: errs.join('\n'), plan: fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null, log: fs.existsSync(out + '.log') ? fs.readFileSync(out + '.log', 'utf8') : '' };
}
const codes = (ps) => ps.map((p) => p.code);

// ---- the option and the prompt

test('1 the usage line names --previous', async () => {
  const errs = [];
  const code = await F.main([], { err: (m) => errs.push(m), out: () => {} });
  assert.equal(code, 2);
  assert.match(errs.join('\n'), /--previous/);
});

test('2 with --previous the prompt holds THE PREVIOUS PLAN\'S ADDRESSES: every route with its title, every family id with its pattern, and the rule', async () => {
  const r = await run(BASE, [ans(goodPlan())], { previous: PREV });
  assert.equal(r.code, 0, r.errs);
  const pr = r.calls[0].prompt;
  const at = pr.indexOf("THE PREVIOUS PLAN'S ADDRESSES (keep them)");
  assert.ok(at >= 0, 'heading missing');
  const block = pr.slice(at, pr.indexOf('THE DIGEST'));
  assert.ok(at < pr.indexOf('THE DIGEST'), 'the block comes before the digest');
  for (const p of PREV.pages) assert.ok(block.includes(p.route) && block.includes(p.title), 'page missing: ' + p.route);
  for (const f of PREV.families) assert.ok(block.includes(f.id) && block.includes(f.pattern), 'family missing: ' + f.id);
  assert.match(block, /keep every route and (every )?pattern exactly/i);
  assert.match(block, /add a page only when the data or an order asks/i);
  assert.match(block, /drop a page only when the data or an order asks for it and say so/i);
  assert.match(block, /provenance\.dropped/);
});

test('3 without --previous: no block, the prompt is the old prompt byte for byte, no "previous" in the provenance', async () => {
  const r = await run(BASE, [ans(goodPlan())]);
  assert.equal(r.code, 0, r.errs);
  const { orders, media, ...rest } = BASE;
  const expected = ['ONE WORKED EXAMPLE (an invented business; copy the shape, never the words):\n' + EXAMPLE, 'THE DIGEST (the data you plan from):\n' + JSON.stringify(rest, null, 2), 'Write the plan now. Output ONLY the JSON.'].join('\n\n');
  assert.equal(r.calls[0].prompt, expected);
  assert.ok(!('previous' in r.plan.provenance));
  assert.ok(!/F-STABLE/.test(r.log));
});

test('4 the provenance records previous: <the file name>; the real validator accepts the plan', async () => {
  const r = await run(BASE, [ans(goodPlan())], { previous: PREV });
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.plan.provenance.previous, 'old-plan.json');
  assert.deepEqual(await validatePlan(r.plan), []);
});

test('4b a --previous file that is not there or not a plan stops with exit 2', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-stable-'));
  const dg = path.join(dir, 'digest.json'); fs.writeFileSync(dg, JSON.stringify(BASE));
  const errs = [];
  const deps = { seam: async () => '{}', validate: () => [], err: (m) => errs.push(m), out: () => {} };
  assert.equal(await F.main(['--digest', dg, '--out', path.join(dir, 'p.json'), '--previous', path.join(dir, 'nope.json')], deps), 2);
  fs.writeFileSync(path.join(dir, 'bad.json'), '{"pages": 3}');
  assert.equal(await F.main(['--digest', dg, '--out', path.join(dir, 'p.json'), '--previous', path.join(dir, 'bad.json')], deps), 2);
  assert.ok(errs.length >= 2);
});

// ---- F-STABLE

test('5 F-STABLE: a previous route left out goes back once; the second answer keeps it and the run is green', async () => {
  const lost = goodPlan(); lost.pages = lost.pages.filter((p) => p.route !== '/sell/');
  const r = await run(BASE, [ans(lost), ans(goodPlan())], { previous: PREV });
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-STABLE/);
  assert.match(r.calls[1].prompt, /\/sell\//);
  assert.match(r.log, /call 1 problems:[\s\S]*F-STABLE/);
});

test('5b F-STABLE twice: exit 1, no plan written, the problem is named', async () => {
  const lost = goodPlan(); lost.pages = lost.pages.filter((p) => p.route !== '/sell/');
  const r = await run(BASE, [ans(lost)], { previous: PREV });
  assert.equal(r.code, 1);
  assert.equal(r.calls.length, 2);
  assert.equal(r.plan, null);
  assert.match(r.errs, /F-STABLE[\s\S]*\/sell\//);
});

test('6 F-STABLE: a route that differs only by letter case is a problem that names both', () => {
  const prev = goodPlan(); page(prev, '/areas/').route = '/Areas/';
  const next = goodPlan();
  const ps = F.stableProblems(next, prev);
  assert.deepEqual(codes(ps), ['F-STABLE']);
  assert.ok(ps[0].msg.includes('/Areas/') && ps[0].msg.includes('/areas/'), ps[0].msg);
  assert.match(ps[0].msg, /letter case/i);
});

test('6b F-STABLE: a route moved into a folder (or out of one) is a problem that names both', () => {
  const prev = goodPlan(); page(prev, '/home-value/').route = '/guides/home-value/';
  const ps = F.stableProblems(goodPlan(), prev);
  assert.deepEqual(codes(ps), ['F-STABLE']);
  assert.ok(ps[0].msg.includes('/guides/home-value/') && ps[0].msg.includes('/home-value/'), ps[0].msg);
  assert.match(ps[0].msg, /folder/i);
});

test('7 F-STABLE: a family keeps its id and its pattern; a changed pattern, a changed id or a lost family is a problem', () => {
  const a = goodPlan(); a.families.find((f) => f.id === 'buy-area').pattern = '/homes/{area}/';
  assert.deepEqual(codes(F.stableProblems(a, PREV)), ['F-STABLE']);
  assert.ok(F.stableProblems(a, PREV)[0].msg.includes('/buy/{area}/') && F.stableProblems(a, PREV)[0].msg.includes('/homes/{area}/'));
  const b = goodPlan(); b.families.find((f) => f.id === 'buy-area').id = 'buy-town';
  assert.deepEqual(codes(F.stableProblems(b, PREV)), ['F-STABLE']);
  const c = goodPlan(); c.families = c.families.filter((f) => f.id !== 'area');
  const ps = F.stableProblems(c, PREV);
  assert.deepEqual(codes(ps), ['F-STABLE']);
  assert.ok(ps[0].msg.includes('area') && ps[0].msg.includes('/areas/{area}/'));
});

test('7b F-STABLE: a new page or a new family is allowed; an identical plan has no problem', () => {
  assert.deepEqual(F.stableProblems(goodPlan(), PREV), []);
  const n = goodPlan();
  n.pages.push({ ...clone(page(n, '/sell/')), route: '/relocation/' });
  n.families.push({ ...clone(n.families[0]), id: 'extra', pattern: '/extra/{area}/' });
  assert.deepEqual(F.stableProblems(n, PREV), []);
});

test('8 F-STABLE: provenance.dropped waives a lost route or family only with a why of 10 or more characters', () => {
  const n = goodPlan(); n.pages = n.pages.filter((p) => p.route !== '/sell/'); n.families = n.families.filter((f) => f.id !== 'area');
  assert.equal(F.stableProblems(n, PREV).length, 2);
  n.provenance.dropped = [{ route: '/sell/', why: 'the owner stopped selling' }, { family: 'area', why: 'order O3 removes area pages' }];
  assert.deepEqual(F.stableProblems(n, PREV), []);
  n.provenance.dropped = [{ route: '/sell/', why: 'order' }, { family: '/areas/{area}/', why: 'order O3 removes area pages' }];
  const ps = F.stableProblems(n, PREV);
  assert.equal(ps.length, 1);
  assert.ok(ps[0].msg.includes('/sell/'));
  n.provenance.dropped = [{ route: '/sell/' }, { route: '/other/', why: 'a long enough reason here' }];
  assert.equal(F.stableProblems(n, PREV).length, 2);
});

test('8b the model\'s provenance.dropped rows survive into the written plan, and the case-moved route is waived by a row too', async () => {
  const n = goodPlan(); n.pages = n.pages.filter((p) => p.route !== '/sell/');
  const unlink = (v) => { if (Array.isArray(v)) return v.filter((x) => !(x && x.href === '/sell/')).map(unlink); if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unlink(x)])); return v; };
  n.menus = unlink(n.menus); n.rhythm = unlink(n.rhythm);
  n.provenance = { dropped: [{ route: '/sell/', why: 'the data no longer shows selling' }] };
  const r = await run(BASE, [ans(n)], { previous: PREV });
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
  assert.deepEqual(r.plan.provenance.dropped, [{ route: '/sell/', why: 'the data no longer shows selling' }]);
  assert.deepEqual(await validatePlan(r.plan), []);
});

test('9 without --previous there is no F-STABLE check at all', async () => {
  const lost = goodPlan(); lost.pages = lost.pages.filter((p) => p.route !== '/sell/'); lost.families = [];
  const r = await run(BASE, [ans(lost)]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 1);
});

// ---- F-FEATURE

const WORDS_ALWAYS = ['home search', 'search homes', 'search for homes', 'property search', 'browse listings', 'view listings', 'see listings', 'map search', 'interactive map'];
const WORDS_MARKET = ['market report', 'market data', 'market update'];
function withoutHub(p) { p.pages = p.pages.filter((x) => x.type !== 'posts-hub'); return p; }

test('10 F-FEATURE: each home-search and map word is a problem anywhere a link or card is named, with the words, the place and the advice', () => {
  for (const w of WORDS_ALWAYS) {
    const p = goodPlan();
    page(p, '/').sections.find((s) => s.kind === 'hero').cta = { label: 'Start your ' + w.toUpperCase() + ' today', href: '/contact/' };
    const ps = F.featureProblems(p);
    assert.deepEqual(codes(ps), ['F-FEATURE'], w);
    assert.ok(ps[0].msg.toLowerCase().includes(w), w + ': ' + ps[0].msg);
    assert.match(ps[0].msg, /name what the link really does/);
    assert.match(ps[0].path, /pages\[0\]\.sections\[\d+\]\.cta\.label/, ps[0].path);
  }
});

test('10b F-FEATURE: it reads a menu label, a section heading, a card title, a form title and a form cta', () => {
  const spots = [
    (p) => { p.menus.header.items[0].label = 'Home search'; },
    (p) => { page(p, '/').sections.find((s) => s.kind === 'services').heading = 'Browse listings'; },
    (p) => { page(p, '/').sections.push({ kind: 'cards', heading: 'Next', items: [{ title: 'View listings', text: 'x', href: '/buy/' }] }); },
    (p) => { p.forms[0].title = 'Search homes'; },
    (p) => { p.rhythm.services[0].cta.label = 'Map search'; },
  ];
  for (const [i, f] of spots.entries()) { const p = goodPlan(); f(p); assert.deepEqual(codes(F.featureProblems(p)), ['F-FEATURE'], 'spot ' + i); }
});

test('10c F-FEATURE: the market words are fine with a posts hub in the plan and a problem without one', () => {
  for (const w of WORDS_MARKET) {
    const ok = goodPlan(); page(ok, '/').sections.find((s) => s.kind === 'hero').cta = { label: 'Read the ' + w, href: '/blog/' };
    assert.deepEqual(F.featureProblems(ok), [], w + ' with a hub');
    const bad = withoutHub(ok);
    const ps = F.featureProblems(bad);
    assert.deepEqual(codes(ps), ['F-FEATURE'], w + ' without a hub');
    assert.ok(ps[0].msg.toLowerCase().includes(w));
  }
});

test('10d F-FEATURE: the good plan and a link that says what it does have no problem', () => {
  assert.deepEqual(F.featureProblems(goodPlan()), []);
  const p = goodPlan(); page(p, '/').sections.find((s) => s.kind === 'hero').cta = { label: 'Ask about homes in Alder Bay', href: '/contact/' };
  assert.deepEqual(F.featureProblems(p), []);
});

test('11 F-FEATURE through the run: the first answer is sent back with the problem, the second passes', async () => {
  const bad = goodPlan(); page(bad, '/').sections.find((s) => s.kind === 'hero').cta = { label: 'Start your home search', href: '/contact/' };
  const r = await run(BASE, [ans(bad), ans(goodPlan())]);
  assert.equal(r.code, 0, r.errs);
  assert.equal(r.calls.length, 2);
  assert.match(r.calls[1].prompt, /F-FEATURE[^\n]*home search/i);
});

// ---- F-SPELL

const BRITISH = ['licence', 'licences', 'licenced', 'neighbourhood', 'neighbourhoods', 'colour', 'colours', 'favourite', 'organise', 'organised', 'realise', 'realised', 'programme', 'enquiry', 'enquiries', 'whilst'];
const withCountry = (digest, c) => { const d = clone(digest); d.client.market = { value: { country: c, language: 'en' }, source: 'fixture' }; return d; };

test('12 F-SPELL: each British form is a problem in a title, description, h1, heading, label, sub, form field label and consent text of a US plan', () => {
  const spots = [
    (p, w) => { page(p, '/buy/').title = 'The ' + w + ' guide'; },
    (p, w) => { page(p, '/buy/').description = 'About the ' + w + '.'; },
    (p, w) => { page(p, '/buy/').h1 = 'Our ' + w; },
    (p, w) => { page(p, '/').sections.find((s) => s.kind === 'services').heading = 'Our ' + w; },
    (p, w) => { p.menus.header.items[0].label = 'The ' + w; },
    (p, w) => { page(p, '/').sections.find((s) => s.kind === 'hero').sub = 'Every ' + w + ' counts.'; },
    (p, w) => { p.forms[0].fields[0].label = 'Your ' + w; },
    (p, w) => { p.forms[0].consent.text.value = 'We use your ' + w + ' to reply.'; },
  ];
  for (const w of BRITISH) for (const [i, f] of spots.entries()) {
    const p = goodPlan(); f(p, w.toUpperCase().slice(0, 1) + w.slice(1));
    const ps = F.spellProblems(p, 'US');
    assert.deepEqual(codes(ps), ['F-SPELL'], w + ' spot ' + i);
    assert.ok(ps[0].msg.toLowerCase().includes(w), ps[0].msg);
  }
});

test('12b F-SPELL: other countries are silent, a word inside another word is not a hit, keys and ids are not text', () => {
  const p = goodPlan(); page(p, '/buy/').title = 'Our licence and colour guide';
  const sp = F.spellProblems(p, 'US');
  assert.deepEqual(codes(sp), ['F-SPELL']);
  assert.ok(/licence/.test(sp[0].msg) && /colour/.test(sp[0].msg) && /license/.test(sp[0].msg) && /color/.test(sp[0].msg), sp[0].msg);
  assert.deepEqual(F.spellProblems(p, 'GB'), []);
  assert.deepEqual(F.spellProblems(p, 'CA'), []);
  assert.deepEqual(F.spellProblems(p, undefined), []);
  const q = goodPlan(); page(q, '/buy/').title = 'A colourful whilstle guide';
  assert.deepEqual(F.spellProblems(q, 'US'), []);
  const k = goodPlan(); k.forms[0].id = 'enquiry'; k.rhythm.services[0].id = 'licence'; page(k, '/sell/').route = '/sell/'; k.forms[0].fields[0].name = 'colour';
  assert.deepEqual(F.spellProblems(k, 'US'), []);
});

test('12c F-SPELL: a legal line with "verbatim": true keeps its words; another legal line is checked like the rest', () => {
  assert.deepEqual(F.spellProblems(goodPlan(), 'US'), []);
  const p = clone(SEED); // the seed legal line quotes a licence and is not marked verbatim
  const ps = F.spellProblems(p, 'US');
  assert.deepEqual(codes(ps), ['F-SPELL']);
  assert.match(ps[0].path, /client\.legal\.lines\[0\]/);
  const q = goodPlan(); q.client.legal.lines[1].question = 'What is the licenced name of the supervising broker?';
  assert.deepEqual(codes(F.spellProblems(q, 'US')), ['F-SPELL']);
});

test('13 F-SPELL through the run: a US digest sends the British plan back; a GB digest lets it pass; the country is read from the digest market', async () => {
  const bad = goodPlan(); page(bad, '/buy/').title = 'Colour of the neighbourhood';
  const us = await run(withCountry(BASE, 'US'), [ans(bad), ans(goodPlan())]);
  assert.equal(us.code, 0, us.errs);
  assert.equal(us.calls.length, 2);
  assert.match(us.calls[1].prompt, /F-SPELL/);
  const gb = await run(withCountry(BASE, 'GB'), [ans(bad)]);
  assert.equal(gb.code, 0, gb.errs);
  assert.equal(gb.calls.length, 1);
});

test('13b the country comes from the plan, then the digest country fact, then the digest market, then a US state in the address', () => {
  assert.equal(F.clientCountry(goodPlan(), BASE), 'US');
  const d = clone(BASE); delete d.client.market;
  assert.equal(F.clientCountry(goodPlan(), d), 'US'); // the address region OR
  const p = goodPlan(); p.client.contact.address.value.region = 'ON'; p.client.legal.privacy = 'standard-gb'; p.client.legal.terms = 'standard-gb';
  assert.equal(F.clientCountry(p, d), undefined);
  d.client.country = { value: 'GB', source: 'x' };
  assert.equal(F.clientCountry(goodPlan(), d), 'GB');
  const q = goodPlan(); q.client.country = 'CA';
  assert.equal(F.clientCountry(q, d), 'CA');
});

test('13c the country: a plan whose privacy or terms ends in "-us" is a US plan (the writer reads the same); "-usa" or "campus" is not', () => {
  const d = clone(BASE); delete d.client.market; delete d.client.country;
  const p = goodPlan(); p.client.contact.address.value.region = 'ON';
  p.client.legal.privacy = 'standard-us'; p.client.legal.terms = 'standard-gb';
  assert.equal(F.clientCountry(p, d), 'US');
  p.client.legal.privacy = 'standard-gb'; p.client.legal.terms = 'Standard-US';
  assert.equal(F.clientCountry(p, d), 'US');
  p.client.legal.privacy = 'standard-usa'; p.client.legal.terms = 'campus';
  assert.equal(F.clientCountry(p, d), undefined);
  delete p.client.legal.privacy; delete p.client.legal.terms;
  assert.equal(F.clientCountry(p, d), undefined);
});

test('12d F-SPELL: a legal line with the id "licence" passes when its text is US spelling; the id is not text', () => {
  const p = clone(SEED);
  p.client.legal.lines.find((l) => l.id === 'licence').text.value = 'Marlow Finch, OR license 000000001';
  assert.deepEqual(F.spellProblems(p, 'US'), []);
});

test('10e F-FEATURE: a form submit label is a cta label too', () => {
  const p = goodPlan(); p.forms[0].submit = 'Search homes';
  const ps = F.featureProblems(p);
  assert.deepEqual(codes(ps), ['F-FEATURE']);
  assert.match(ps[0].path, /^forms\[0\]\.submit$/);
});

// ---- the playbook

test('14 the playbook states the four rules', () => {
  for (const need of [/keep (the )?previous (addresses|routes)/i, /--previous|previous plan/i, /never names a feature the site (lacks|does not have)/i, /spell for the client's country/i, /full sentence/i, /F-STABLE/, /F-FEATURE/, /F-SPELL/])
    assert.match(PLAYBOOK, need);
});
