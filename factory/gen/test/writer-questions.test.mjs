// WRITER-2: the "## Questions" block. Invented clients only (Marlow Finch Homes, Tessera Dental). No real model call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main, questionPhrasesOf } from '../writer/write.mjs';
import { parseWords } from '../core/lib/words.mjs';
import { checkPage, checkLength, checkPhrase, checkSame, checkQuestions, splitQuestions, parseQuestions } from '../writer/checks.mjs';
import { fakeModel, pageFor, filler } from './fixtures/writer-fake/model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FIX = join(HERE, 'fixtures');
const PLAN = { marlow: join(GEN, 'plan', 'fixtures', 'marlow-finch.json'), tessera: join(GEN, 'plan', 'fixtures', 'tessera-dental.json') };
const DIGEST = { marlow: join(FIX, 'writer-marlow', 'digest.json'), tessera: join(FIX, 'writer-tessera', 'digest.json') };
const PLACES = join(FIX, 'writer-marlow', 'places.json');
const tmp = (n) => mkdtempSync(join(tmpdir(), 'wq-' + n + '-'));
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const codes = (ps) => ps.map((p) => p.code);

async function run(client, { fake = fakeModel(), extra = [] } = {}) {
  const dir = tmp(client), log = [], errs = [];
  const args = ['--plan', PLAN[client], '--digest', DIGEST[client], '--out', dir, ...(client === 'marlow' ? ['--places', PLACES] : []), ...extra];
  const code = await main(args, { seam: fake.seam, out: (m) => log.push(m), err: (m) => errs.push(m) });
  return { code, dir, fake, log, errs, rep: readJson(join(dir, '_writer.json')) };
}
const row = (r, route) => r.rep.pages.find((p) => p.route === route);
const specsOf = (call) => JSON.parse(/PAGES TO WRITE \(JSON\):\n(.*)\n/.exec(call.prompt)[1]);
// the core's own reader of the block (core/lib/words.mjs parseWords, job CORE-SEO)
const wordsOf = (dir, file) => parseWords(readFileSync(join(dir, file), 'utf8'), { route: '/' + file.replace(/\.md$/, '').split('__').join('/') + '/', name: file });

// ---- the check, on a page of its own ----------------------------------------------------------------------------------
const PH = ['what streets are in Alder Bay', 'what home types are in Alder Bay', 'how do people get around Alder Bay'];
const ans = (n, seed) => filler(n, seed);
const block = (qs) => '## Questions\n\n' + qs.map(([q, a]) => '### ' + q + '\n' + a).join('\n\n');
const GOOD = [['What streets are in Alder Bay?', ans(12, 1)], ['What home types are in Alder Bay?', ans(12, 2)], ['How do people get around Alder Bay?', ans(12, 3)]];
const spec = { route: '/areas/alder-bay/', type: 'area', title: 'Living in Alder Bay', description: 'Alder Bay homes', h1: 'Alder Bay', phrase: 'living in alder bay', audience: '', form: null, area: { name: 'Alder Bay', region: 'CA', slug: 'alder-bay' }, sections: [], placeFacts: ['Alder Bay has a harbour.'], thin: false, words: { min: 280, max: 700 } };
const proseOf = (words, phrase = 'living in alder bay') => '## Alder Bay\n\nLooking for ' + phrase + '? Alder Bay is a town with a harbour in Alder Bay.\n\n' + filler(words, 9);
function check(body, questions = { required: true, phrases: PH }, over = {}) {
  return checkPage({
    entry: { type: 'area', area: spec.area }, fm: { title: spec.title, description: spec.description, h1: spec.h1 }, body,
    expected: { title: spec.title, description: spec.description, h1: spec.h1 }, phrase: spec.phrase, hasPlaceFacts: true, routes: ['/'],
    factText: 'Alder Bay has a harbour.', questions, ...over,
  });
}
const full = (qs = GOOD, words = 300) => proseOf(words) + '\n\n' + block(qs) + '\n';

test('W-QUESTIONS: a block of 3 questions with answers passes every check', () => {
  assert.deepEqual(check(full()), []);
  assert.deepEqual(check(full([...GOOD, ['What home types are in Alder Bay again?', ans(10, 4)]]), { required: true, phrases: [...PH, 'what home types are in Alder Bay again'] }), []);
});

test('W-QUESTIONS: 2 questions, 6 questions, a question with no "?", an answer of 7 or 61 words', () => {
  assert.deepEqual(codes(check(full(GOOD.slice(0, 2)))), ['W-QUESTIONS']);
  const six = [0, 1, 2, 3, 4, 5].map((i) => ['What number ' + i + ' is in Alder Bay?', ans(10, i + 5)]);
  assert.deepEqual(codes(check(full(six), { required: true, phrases: six.map((s) => s[0].slice(0, -1)) })), ['W-QUESTIONS']);
  assert.deepEqual(codes(check(full([['What streets are in Alder Bay', ans(12, 1)], GOOD[1], GOOD[2]]))), ['W-QUESTIONS']);
  assert.deepEqual(codes(check(full([[GOOD[0][0], ans(7, 1)], GOOD[1], GOOD[2]]))), ['W-QUESTIONS']);
  assert.deepEqual(codes(check(full([[GOOD[0][0], ans(61, 1).replace(/\./g, ' ')], GOOD[1], GOOD[2]]))), ['W-QUESTIONS']);
  assert.deepEqual(check(full([[GOOD[0][0], ans(8, 1)], [GOOD[1][0], ans(60, 2).replace(/\./g, ' ')], GOOD[2]])), [], '8 and 60 words pass');
});

test('W-QUESTIONS: a question with no answer, text before the first question, a block before another h2', () => {
  const noAnswer = full([GOOD[0], [GOOD[1][0], ''], GOOD[2]]);
  assert.deepEqual(codes(check(noAnswer)), ['W-QUESTIONS']);
  const stray = proseOf(300) + '\n\n## Questions\n\nSome text first.\n\n' + block(GOOD).split('\n\n').slice(1).join('\n\n') + '\n';
  assert.deepEqual(codes(check(stray)), ['W-QUESTIONS']);
  const before = proseOf(300) + '\n\n' + block(GOOD) + '\n\n## Next steps\n\n' + ans(20, 8) + '\n';
  const r = check(before);
  assert.deepEqual(codes(r), ['W-QUESTIONS']);
  assert.match(r[0].msg, /last h2/);
  const two = proseOf(300) + '\n\n' + block(GOOD) + '\n\n' + block(GOOD) + '\n';
  assert.deepEqual(codes(check(two)), ['W-QUESTIONS']);
});

test('W-QUESTIONS: never an invented question: each question holds one of the page\'s question phrases, each phrase once', () => {
  const invented = full([GOOD[0], GOOD[1], ['Why is the sky blue over Alder Bay?', ans(12, 3)]]);
  const r = check(invented);
  assert.deepEqual(codes(r), ['W-QUESTIONS']);
  assert.match(r[0].msg, /sky blue/);
  const twice = full([GOOD[0], GOOD[1], ['What streets are in Alder Bay, please?', ans(12, 3)]]);
  assert.deepEqual(codes(check(twice)), ['W-QUESTIONS']);
});

test('W-QUESTIONS: no question phrase for the page: no block, and a missing block is a fault only when the phrases are there and the plan has no faq items', () => {
  const none = check(full(), { required: false, phrases: [] });
  assert.deepEqual(codes(none), ['W-QUESTIONS']);
  assert.match(none[0].msg, /no question phrase/);
  assert.deepEqual(check(proseOf(300), { required: false, phrases: [] }), []);
  assert.deepEqual(codes(check(proseOf(300), { required: true, phrases: PH })), ['W-QUESTIONS']);
  assert.deepEqual(check(proseOf(300), { required: false, phrases: PH }), [], 'optional: the plan faq has items');
  assert.deepEqual(checkQuestions({ body: proseOf(300) }), [], 'no context: the check has nothing to compare with');
});

test('W-LENGTH and W-PHRASE count the body without the block; W-MD accepts the block', () => {
  const qs = [[GOOD[0][0], ans(60, 1).replace(/\./g, ' ')], [GOOD[1][0], ans(60, 2).replace(/\./g, ' ')], [GOOD[2][0], ans(60, 3).replace(/\./g, ' ')]];
  assert.deepEqual(codes(check(proseOf(650) + '\n\n' + block(qs))), [], 'a prose of 650 words and 180 words of answers is not over 700');
  const short = check(proseOf(240) + '\n\n' + block(qs));
  assert.ok(codes(short).includes('W-LENGTH'), 'prose of 240 words and 180 of answers is still short');
  assert.deepEqual(codes(checkLength({ body: proseOf(240) + '\n\n' + block(qs), type: 'area' })), ['W-LENGTH']);
  const phraseOnlyInQ = proseOf(300, 'something else') + '\n\n' + block([['What is living in Alder Bay like?', ans(12, 1)], GOOD[1], GOOD[2]]);
  assert.deepEqual(codes(checkPhrase({ body: phraseOnlyInQ, phrase: 'living in alder bay' })), ['W-PHRASE']);
  const four = proseOf(300, 'living in alder bay, living in alder bay, living in alder bay, living in alder bay');
  assert.deepEqual(checkPhrase({ body: four + '\n\n' + block([['What is living in Alder Bay like?', ans(12, 1)], GOOD[1], GOOD[2]]), phrase: 'living in alder bay' }), []);
});

test('W-INVENTED, W-FAIR and W-BANNED read the questions and the answers', () => {
  const inv = full([[GOOD[0][0], 'The town has 4800 streets and every one of them is a long road to walk.'], GOOD[1], GOOD[2]]);
  assert.ok(codes(check(inv)).includes('W-INVENTED'));
  const fairQ = full([['Is Alder Bay safe at night?', ans(12, 1)], GOOD[1], GOOD[2]]);
  assert.ok(codes(check(fairQ, { required: true, phrases: ['is alder bay safe at night', PH[1], PH[2]] })).includes('W-FAIR'));
  const banned = full([[GOOD[0][0], 'This is a vibrant harbour town with a long main street and a small quay.'], GOOD[1], GOOD[2]]);
  assert.ok(codes(check(banned)).includes('W-BANNED'));
});

test('W-SAME reads the answers: two members may not share an answer sentence of 8 words or more; the same question with another area is allowed', () => {
  const same = 'The ferry runs from the quay to the island every hour in the day.';
  const mk = (area, a, k = 0) => ('## ' + area + '\n\n' + filler(120, 100 + k)) + '\n\n' + block([['What streets are in ' + area + '?', a], ['What home types are in ' + area + '?', ans(12, 200 + k)], ['How do people get around ' + area + '?', ans(12, 300 + k)]]);
  const items = [{ route: '/a/', body: mk('Alder Bay', same) }, { route: '/b/', body: mk('Port Wren', same, 1) }];
  const r = checkSame(items);
  assert.deepEqual(r.map((x) => x.route), ['/b/']);
  assert.match(r[0].msg, /answer/);
  const ok = [{ route: '/a/', body: mk('Alder Bay', ans(12, 71), 0) }, { route: '/b/', body: mk('Port Wren', ans(12, 72), 1) }, { route: '/c/', body: mk('Quince Hollow', ans(12, 73), 2) }];
  assert.deepEqual(checkSame(ok), [], 'the question lines are not counted as shared sentences');
  const longQ = 'How long does it take to buy a house?';
  const sameQ = ['Alder Bay', 'Port Wren', 'Quince Hollow'].map((a, k) => ({ route: '/' + k + '/', body: mk(a, ans(12, 81 + k), k).replace('What streets are in ' + a + '?', longQ) }));
  assert.deepEqual(checkSame(sameQ), [], 'the same question on 3 member pages is allowed; only the answers must differ');
});

// ---- the writer, with the stand-in model ------------------------------------------------------------------------------
test('Marlow: each member gets its own question phrases (the area filled in); a page with no phrases for it gets none', async () => {
  const r = await run('marlow');
  assert.equal(r.code, 0, r.log.join('\n') + r.errs.join('\n'));
  const specs = r.fake.calls.flatMap(specsOf);
  const sp = (route) => specs.find((s) => s.route === route);
  assert.deepEqual(sp('/areas/alder-bay/').questions, { required: true, phrases: ['what streets are in Alder Bay', 'what home types are in Alder Bay', 'how do people get around Alder Bay', 'how long does it take to buy a house', 'what does a listing agent do'] }, 'an area page has no audience: the audience-free phrases first, then those of any audience');
  assert.equal(sp('/areas/port-wren/').questions.phrases.length, 5, 'a place phrase only for its own place; 5 at most');
  assert.ok(sp('/areas/port-wren/').questions.phrases.includes('is there a ferry from port wren'));
  assert.ok(!sp('/areas/alder-bay/').questions.phrases.some((p) => /ferry/.test(p)));
  assert.equal(sp('/buy/quince-hollow/').questions.phrases.length, 4, 'two buyer phrases and the two of any audience that fit a page with an area... three of any audience');
  assert.equal(sp('/buy/alder-bay/').questions.required, true, 'the plan faq of the buy family has no items');
  assert.equal(sp('/buy/alder-bay/').questions.phrases.length, 4);
  assert.deepEqual(sp('/sell/').questions, { required: false, phrases: [] }, 'one question phrase is not enough for a block');
  assert.deepEqual(sp('/').questions, { required: false, phrases: [] }, 'a home page has no block');
});

test('Marlow: the files hold the block, the core reads it back, _writer.json counts it', async () => {
  const r = await run('marlow');
  const w = wordsOf(r.dir, 'areas__port-wren.md');
  assert.equal(w.questions.length, 5);
  assert.ok(w.questions.every((x) => x.q.endsWith('?') && x.a.split(/\s+/).length >= 8));
  assert.ok(!/Questions/.test(w.body), 'the core takes the block out of the prose');
  assert.equal(row(r, '/areas/port-wren/').questions, 5);
  assert.equal(row(r, '/areas/alder-bay/').questions, 5);
  assert.equal(row(r, '/buy/alder-bay/').questions, 4, 'the buyers audience: its two phrases and the three of any audience');
  assert.equal(row(r, '/sell/').questions, 0);
  assert.equal(row(r, '/').questions, 0);
  assert.ok(!/## Questions/.test(readFileSync(join(r.dir, 'sell.md'), 'utf8')));
  for (const p of r.rep.pages) assert.equal(typeof p.questions, 'number', p.route);
  assert.deepEqual(r.rep.pages.flatMap((p) => p.problems), []);
});

test('Tessera: a service-area page with no plan faq gets a block; a page with plan faq items may have one', async () => {
  const r = await run('tessera');
  assert.equal(r.code, 0, r.log.join('\n') + r.errs.join('\n'));
  const impl = r.rep.pages.filter((p) => p.route.startsWith('/dental-implants-'));
  assert.equal(impl.length, 2);
  for (const p of impl) assert.equal(p.questions, 4, p.route + ': its own three and the one of any audience');
  const txt = readFileSync(join(r.dir, impl[0].file), 'utf8');
  assert.ok(/Can i get an implant in Harrow Fen\?/.test(txt), 'the area is filled in');
  assert.ok(!/\{area\}/.test(txt));
  for (const p of r.rep.pages.filter((x) => x.route.startsWith('/dentist-in-'))) assert.equal(p.questions, 4, 'a page with no audience takes the question phrases of any audience: ' + p.route);
});

test('a plan faq that has items makes the block optional: the page may end without it', async () => {
  const plan = readJson(PLAN.marlow);
  plan.families[0].sections.find((s) => s.kind === 'faq').items = [{ q: 'What does a first call cover?', a: 'Your town, budget and timing.' }];
  const planFile = join(tmp('plan'), 'plan.json');
  writeFileSync(planFile, JSON.stringify(plan));
  const fake = fakeModel({ tweak: (route, n, page) => (route === '/buy/alder-bay/' ? { ...page, body: page.body.split('\n## Questions')[0] } : page) });
  const dir = tmp('opt'), errs = [];
  const code = await main(['--plan', planFile, '--digest', DIGEST.marlow, '--out', dir, '--places', PLACES], { seam: fake.seam, out: () => {}, err: (m) => errs.push(m) });
  assert.equal(code, 0, errs.join('\n'));
  const specs = fake.calls.flatMap(specsOf);
  assert.equal(specs.find((s) => s.route === '/buy/alder-bay/').questions.required, false);
  assert.equal(readJson(join(dir, '_writer.json')).pages.find((p) => p.route === '/buy/alder-bay/').questions, 0);
  assert.equal(fake.calls.length, 4, 'no retry: the missing block is not a fault');
});

test('a required block that the model leaves out is sent back once with the W-QUESTIONS line; the retry passes', async () => {
  const fake = fakeModel({ tweak: (route, n, page) => (route === '/areas/alder-bay/' && n === 1 ? { ...page, body: page.body.split('\n## Questions')[0] } : page) });
  const r = await run('marlow', { fake });
  assert.equal(r.code, 0, r.log.join('\n') + r.errs.join('\n'));
  const retry = fake.calls.find((c) => /W-QUESTIONS/.test(c.prompt));
  assert.ok(retry, 'the retry prompt names W-QUESTIONS');
  assert.equal(row(r, '/areas/alder-bay/').questions, 5);
});

test('an invented question, a block of 2, a block that is not last: the page is not written when the retry repeats it', async () => {
  const bads = {
    invented: (b) => b.replace('### What streets are in Alder Bay?', '### Why is the sky blue?'),
    two: (b) => b.split('\n### How do people get around')[0],
    notLast: (b) => b + '\n\n## Next steps\n\n' + filler(20, 3) + '\n',
  };
  for (const [name, f] of Object.entries(bads)) {
    const fake = fakeModel({ tweak: (route, n, page) => (route === '/areas/alder-bay/' ? { ...page, body: f(page.body) } : page) });
    const r = await run('marlow', { fake });
    assert.equal(r.code, 1, name);
    const p = row(r, '/areas/alder-bay/');
    assert.equal(p.written, false, name);
    assert.ok(p.problems.some((x) => x.startsWith('W-QUESTIONS')), name + ': ' + p.problems.join('|'));
    assert.ok(!readdirSync(r.dir).includes('areas__alder-bay.md'), name);
  }
});

test('a block on a page that has no question phrase is refused: the writer never invents a question', async () => {
  const fake = fakeModel({ tweak: (route, n, page) => (route === '/sell/' ? { ...page, body: page.body + '\n\n' + block([['What is a listing?', ans(12, 1)], ['What is a sale?', ans(12, 2)], ['What is a fee?', ans(12, 3)]]) } : page) });
  const r = await run('marlow', { fake });
  assert.equal(r.code, 1);
  assert.ok(row(r, '/sell/').problems.some((x) => x.startsWith('W-QUESTIONS')));
});

test('the prompt tells the model about the block, and the playbook names W-QUESTIONS', async () => {
  const r = await run('marlow');
  assert.ok(/## Questions/.test(r.fake.calls[0].prompt), 'prompt');
  assert.ok(/W-QUESTIONS/.test(readFileSync(join(GEN, 'writer', 'playbook.md'), 'utf8')));
});

test('a page with no audience takes any question phrase of its place, also when every phrase carries an audience; a page with an audience never takes another audience\'s', () => {
  const q = (text, audience = 'Buyers', place = '') => ({ text, kind: 'question', audience, place, source: 'fixture' });
  const digest = { phrases: [q('what streets are in {area}'), q('what home types are in {area}'), q('how do people get around {area}'), q('is there a ferry from port wren', 'Buyers', 'Port Wren'), q('what does a seller pay', 'Sellers')] };
  const area = { type: 'area', area: { name: 'Alder Bay', slug: 'alder-bay', region: 'CA' } };
  assert.deepEqual(questionPhrasesOf(area, '', digest), ['what streets are in Alder Bay', 'what home types are in Alder Bay', 'how do people get around Alder Bay', 'what does a seller pay'], 'no audience: every audience, own place only');
  assert.deepEqual(questionPhrasesOf(area, 'Buyers', digest), ['what streets are in Alder Bay', 'what home types are in Alder Bay', 'how do people get around Alder Bay']);
  assert.deepEqual(questionPhrasesOf(area, 'Sellers', digest), [], 'one phrase of its audience is not enough for a block');
  const mixed = { phrases: [q('what does a seller pay', 'Sellers'), q('one free question', ''), q('two free question', ''), q('three free question', '')] };
  assert.deepEqual(questionPhrasesOf(area, '', mixed), ['one free question', 'two free question', 'three free question', 'what does a seller pay'], 'no audience: the audience-free phrases first');
});
