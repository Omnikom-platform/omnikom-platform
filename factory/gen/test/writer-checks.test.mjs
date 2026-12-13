// WRITER: the page checks of factory/gen/writer/checks.mjs (W-FRONT, W-LENGTH, W-PHRASE, W-INVENTED, W-PLACE, W-SAME, W-FAIR, W-BANNED, W-MD).
// Every check has a case that passes and a case that fails; the page is invented (Marlow Finch Homes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { wordCount, lengthRange, checkFront, checkLength, checkPhrase, checkInvented, checkPlace, checkSame, checkFair, checkBanned, checkMd, checkPage } from '../writer/checks.mjs';

const SYL = ['bar', 'del', 'fon', 'gil', 'hom', 'jan', 'kel', 'lor', 'mis', 'nor', 'pel', 'quin', 'ros', 'sul', 'tev', 'vor', 'wel', 'yor', 'zan', 'cor'];
const word = (i) => SYL[i % 20] + SYL[(i * 7 + 3) % 20] + SYL[Math.floor(i / 20) % 20] + SYL[Math.floor(i / 400) % 20];
// n distinct letter-only words, in sentences of 10; the seed makes two bodies differ
export const filler = (n, seed = 0) => {
  const w = []; for (let i = 0; i < n; i++) w.push(word(i * 3 + seed * 4001 + 1));
  const s = []; for (let i = 0; i < w.length; i += 10) s.push(w.slice(i, i + 10).join(' ') + '.');
  return s.join(' ');
};
const codes = (ps) => ps.map((p) => p.code);

test('wordCount ignores link addresses and markdown marks', () => {
  assert.equal(wordCount('## Heading here\n\n- one two\n- **three** [four five](/buy/)\n'), 7);
  assert.equal(wordCount(filler(300)), 300);
});

test('lengthRange: the ranges of the brief', () => {
  for (const t of ['service', 'service-area', 'area', 'about', 'guide']) assert.deepEqual(lengthRange(t, true), { min: 280, max: 700, thin: false }, t);
  assert.deepEqual(lengthRange('home', true), { min: 120, max: 400, thin: false });
  assert.deepEqual(lengthRange('contact', true), { min: 60, max: 250, thin: false });
  assert.deepEqual(lengthRange('tool', true), { min: 60, max: 250, thin: false });
  assert.deepEqual(lengthRange('area', false), { min: 180, max: 400, thin: true });
  assert.deepEqual(lengthRange('service-area', false), { min: 180, max: 400, thin: true });
  assert.deepEqual(lengthRange('service', false), { min: 280, max: 700, thin: false }, 'only area and service-area go thin');
});

test('W-LENGTH', () => {
  assert.deepEqual(checkLength({ body: filler(300), type: 'service', hasPlaceFacts: true }), []);
  assert.deepEqual(codes(checkLength({ body: filler(279), type: 'service', hasPlaceFacts: true })), ['W-LENGTH']);
  assert.deepEqual(codes(checkLength({ body: filler(701), type: 'service', hasPlaceFacts: true })), ['W-LENGTH']);
  assert.deepEqual(checkLength({ body: filler(280), type: 'about', hasPlaceFacts: true }), []);
  assert.deepEqual(checkLength({ body: filler(700), type: 'about', hasPlaceFacts: true }), []);
  assert.deepEqual(checkLength({ body: filler(119 + 1), type: 'home', hasPlaceFacts: true }), []);
  assert.deepEqual(codes(checkLength({ body: filler(119), type: 'home', hasPlaceFacts: true })), ['W-LENGTH']);
  assert.deepEqual(codes(checkLength({ body: filler(401), type: 'home', hasPlaceFacts: true })), ['W-LENGTH']);
  assert.deepEqual(checkLength({ body: filler(60), type: 'contact', hasPlaceFacts: true }), []);
  assert.deepEqual(codes(checkLength({ body: filler(251), type: 'tool', hasPlaceFacts: true })), ['W-LENGTH']);
  // an area page with no place facts: short is fine, long is not
  assert.deepEqual(checkLength({ body: filler(200), type: 'area', hasPlaceFacts: false }), []);
  assert.deepEqual(codes(checkLength({ body: filler(401), type: 'area', hasPlaceFacts: false })), ['W-LENGTH']);
  assert.deepEqual(codes(checkLength({ body: filler(179), type: 'service-area', hasPlaceFacts: false })), ['W-LENGTH']);
});

test('W-FRONT: title, description and h1 are the plan values; only hero_lede may be added', () => {
  const expected = { title: 'Buy a home in Alder Bay, OR', description: 'Buying in Alder Bay.', h1: 'Buying a home in Alder Bay' };
  assert.deepEqual(checkFront({ fm: { ...expected }, expected }), []);
  assert.deepEqual(checkFront({ fm: { ...expected, hero_lede: 'A short lede.' }, expected }), []);
  assert.deepEqual(codes(checkFront({ fm: { ...expected, title: 'Buy in Alder Bay' }, expected })), ['W-FRONT']);
  assert.deepEqual(codes(checkFront({ fm: { ...expected, description: 'Another.' }, expected })), ['W-FRONT']);
  assert.deepEqual(codes(checkFront({ fm: { ...expected, h1: 'Other' }, expected })), ['W-FRONT']);
  assert.deepEqual(codes(checkFront({ fm: { title: expected.title, description: expected.description }, expected })), ['W-FRONT'], 'a missing key');
  assert.deepEqual(codes(checkFront({ fm: { ...expected, search: 'x' }, expected })), ['W-FRONT'], 'a key no section reads');
  assert.deepEqual(codes(checkFront({ fm: { ...expected, hero_lede: 'two\nlines' }, expected })), ['W-FRONT'], 'a value on one line only');
});

test('W-PHRASE: the phrase is in the body once, any case (WRITER-5: was once to four times)', () => {
  const p = 'homes for sale in Alder Bay';
  assert.deepEqual(checkPhrase({ body: 'Intro. Homes for sale in alder bay start here.', phrase: p }), []);
  assert.deepEqual(codes(checkPhrase({ body: 'Intro with no phrase.', phrase: p })), ['W-PHRASE']);
  const two = (p + '. ').repeat(2), four = (p + '. ').repeat(4);
  assert.deepEqual(codes(checkPhrase({ body: two, phrase: p })), ['W-PHRASE']);
  assert.deepEqual(codes(checkPhrase({ body: four, phrase: p })), ['W-PHRASE']);
  assert.deepEqual(checkPhrase({ body: 'anything', phrase: null }), [], 'a page with no phrase');
});

test('W-INVENTED: a number, percent, money, year, rank word or quoted review must be in the facts', () => {
  const factText = 'Marlow Finch Homes 12 years selling homes on the bay. Phone +1-555-010-0142. Open Mon-Sat 9:00-18:00. Award: Harbor Prize 2019. The price guide says $450,000.';
  const ok = (body, fm = {}) => checkInvented({ body, fm, factText });
  assert.deepEqual(ok('We have sold homes for 12 years. Call 555-010-0142. A 2019 prize.'), []);
  assert.deepEqual(ok('A home has 3 bedrooms and 2 baths.'), [], 'one digit is free');
  assert.deepEqual(codes(ok('We have sold homes for 25 years.')), ['W-INVENTED']);
  assert.deepEqual(codes(ok('Prices rose 8% last year.')), ['W-INVENTED']);
  assert.deepEqual(codes(ok('Prices rose by five percent last year.')), ['W-INVENTED'], 'a percent in words');
  assert.deepEqual(codes(ok('Prices start at $300,000.')), ['W-INVENTED']);
  assert.deepEqual(ok('Prices start at $450,000.'), []);
  assert.deepEqual(codes(ok('We sold it in 2021.')), ['W-INVENTED']);
  for (const w of ['the best agent', 'a top agent', 'the number one team', 'a leading firm', 'an award winning team']) assert.deepEqual(codes(checkInvented({ body: 'We are ' + w + ' here.', fm: {}, factText: 'Marlow Finch Homes sells homes on the bay.' })), ['W-INVENTED'], w);
  assert.deepEqual(ok('Award: Harbor Prize 2019 is on the wall.'), [], 'a rank word that the facts hold');
  assert.deepEqual(codes(ok('A client said "they found us a home in a week and it was easy".')), ['W-INVENTED'], 'a quoted review');
  assert.deepEqual(codes(ok('Body is fine.', { description: 'Over 40 homes sold.' })), ['W-INVENTED'], 'the front matter too');
});

test('W-PLACE: a family member names its own area at least twice', () => {
  assert.deepEqual(checkPlace({ body: 'Alder Bay has docks. Walk to the docks in alder bay.', areaName: 'Alder Bay' }), []);
  assert.deepEqual(codes(checkPlace({ body: 'Alder Bay has docks. Nothing else.', areaName: 'Alder Bay' })), ['W-PLACE']);
  assert.deepEqual(checkPlace({ body: 'no area here', areaName: null }), [], 'a page with no area');
});

test('W-SAME: sentences across the members of one family', () => {
  const long = 'This one long sentence has exactly nine words in it ok.';
  const mk = (route, extra) => ({ route, body: extra });
  const a = mk('/a/', filler(120, 1) + ' ' + long), b = mk('/b/', filler(120, 2) + ' ' + long), c = mk('/c/', filler(120, 3) + ' ' + long);
  assert.deepEqual(checkSame([a, b]), [], 'a long sentence on two pages is allowed');
  const r = checkSame([a, b, c]);
  assert.deepEqual(r.map((x) => x.route), ['/c/'], 'on three pages the later page carries the problem');
  assert.equal(r[0].code, 'W-SAME');
  // a page that shares 30 percent or more of its sentences with one other member
  const base = filler(100, 4); // 10 sentences
  const half = base.split('. ').slice(0, 5).join('. ') + '. ' + filler(50, 5);
  const r2 = checkSame([{ route: '/x/', body: base }, { route: '/y/', body: half }]);
  assert.deepEqual(r2.map((x) => x.route), ['/y/']);
  const apart = checkSame([{ route: '/x/', body: filler(100, 6) }, { route: '/y/', body: filler(100, 7) }]);
  assert.deepEqual(apart, []);
});

test('W-FAIR: nothing about who lives in a place or who it is for', () => {
  for (const w of ['family-friendly', 'Family friendly', 'safe', 'safest', 'low crime', 'good schools', 'best schools', 'exclusive', 'desirable neighbors', 'desirable neighbours', 'young professionals', 'retirees', 'race', 'religion', 'national origin', 'disability', 'families', 'family status', 'seniors', 'singles']) {
    assert.deepEqual(codes(checkFair('The streets are ' + w + ' and quiet.')), ['W-FAIR'], w);
  }
  assert.deepEqual(checkFair('Homes here are two-storey houses near a park, a bus stop and the harbour, 900 metres apart.'), []);
  assert.deepEqual(checkFair('The safeguard is a survey.'), [], 'a longer word is not a hit');
});

test('W-BANNED', () => {
  for (const w of ['nestled', 'vibrant', 'boasts', 'bustling', 'dream home', 'unparalleled', 'world-class', 'look no further', "in today's market", 'top dollar', 'guarantee', 'hassle-free', 'lorem', 'TBC', 'TODO', 'as an AI']) {
    assert.deepEqual(codes(checkBanned('A line with ' + w + ' in it.')), ['W-BANNED'], w);
  }
  assert.deepEqual(codes(checkBanned('We GUARANTEE nothing.')), ['W-BANNED'], 'case-blind');
  assert.deepEqual(checkBanned('A plain line about a house and a street.'), []);
});

test('W-MD: only h2 to h4, paragraphs, lists, bold, italic and links; links go to the plan; no stray phone or email', () => {
  const routes = ['/', '/buy/', '/contact/'];
  const factText = 'Phone +1-555-010-0142 Email hello@marlowfinch.example';
  const md = (body) => checkMd({ body, fm: {}, routes, factText });
  assert.deepEqual(md('## A heading\n\nText with **bold**, *italic* and a [link](/buy/).\n\n- one\n- two\n\n1. first\n2. second\n\n### Smaller\n\n#### Smallest\n\nCall 555-010-0142 or write hello@marlowfinch.example.'), []);
  assert.deepEqual(codes(md('# A first level heading\n\ntext')), ['W-MD']);
  assert.deepEqual(codes(md('##### five\n\ntext')), ['W-MD']);
  assert.deepEqual(codes(md('Text with <b>a tag</b> here.')), ['W-MD']);
  assert.deepEqual(codes(md('Text ![an image](/a.jpg) here.')), ['W-MD']);
  assert.deepEqual(codes(md('Text with [a link](/nowhere/) here.')), ['W-MD']);
  assert.deepEqual(md('Text with [a link](/buy/#top) and [other](/contact/?x=y).'), [], 'a hash or query is not a route');
  assert.deepEqual(codes(md('Text with [outside](https://example.org/x) link.')), ['W-MD']);
  assert.deepEqual(codes(md('Call 555-010-9999 now.')), ['W-MD']);
  assert.deepEqual(codes(md('Write to nobody@elsewhere.example now.')), ['W-MD']);
  assert.deepEqual(codes(md('| a | b |\n|---|---|\n| 1 | 2 |')), ['W-MD'], 'no table');
  assert.deepEqual(codes(md('> a quote')), ['W-MD']);
  assert.deepEqual(codes(md('text\n\n---\n\nmore')), ['W-MD'], 'a rule line would cut the words file');
  assert.deepEqual(codes(md('Hero lede: nope\n\ntext')), ['W-MD']);
  assert.deepEqual(codes(md('A token {{fact:years}} here.')), ['W-MD']);
});

test('checkPage runs every check and names the problem codes', () => {
  const expected = { title: 'Buy in Alder Bay, OR', description: 'Buying.', h1: 'Buying in Alder Bay' };
  const ctx = {
    entry: { route: '/buy/alder-bay/', type: 'service-area', area: { slug: 'alder-bay', name: 'Alder Bay', region: 'OR' } },
    expected, phrase: 'homes for sale in Alder Bay', hasPlaceFacts: true, routes: ['/', '/buy/alder-bay/'], factText: 'Alder Bay',
  };
  const body = 'Homes for sale in Alder Bay begin with a call. ' + filler(300) + ' Alder Bay is on the bay.';
  assert.deepEqual(checkPage({ ...ctx, fm: { ...expected }, body }), []);
  const bad = checkPage({ ...ctx, fm: { ...expected, title: 'x' }, body: 'This is nestled in 2020.' });
  for (const c of ['W-FRONT', 'W-LENGTH', 'W-PHRASE', 'W-INVENTED', 'W-PLACE', 'W-BANNED']) assert.ok(codes(bad).includes(c), c + ' in ' + codes(bad));
});

// reviewer 2026-12-13: a proper name the facts hold, and a plain place word, are not refusals
const PLACE_FACTS = "Safe Harbor Park sits at the end of Tern Street.\nThe Children's Library is on Quay Road.\nSeniors Hall hosts a market on Saturdays.";
test('W-FAIR: a proper name that the facts hold is a thing, not a word about who lives there', () => {
  assert.deepEqual(checkFair('Safe Harbor Park is a short walk from the cottages.', PLACE_FACTS), []);
  assert.deepEqual(checkFair("The Children's Library is two streets from the bay.", PLACE_FACTS), []);
  assert.deepEqual(checkFair('Seniors Hall is on the main street.', PLACE_FACTS), []);
  assert.deepEqual(codes(checkFair('Safe Harbor Park is near and the street is safe.', PLACE_FACTS)), ['W-FAIR'], 'the plain word still fails');
  assert.deepEqual(codes(checkFair('Safe Harbor Park is a short walk away.', '')), ['W-FAIR'], 'a name the facts do not hold still fails');
  assert.deepEqual(codes(checkFair('Great For Families Park is close.', 'Great for families: a park.')), ['W-FAIR'], 'only a name written the same way in the facts');
  const body = filler(100) + ' Safe Harbor Park is at the end of the street.';
  const page = checkPage({ entry: { type: 'contact' }, fm: { title: 'T', description: 'D', h1: 'H' }, body, expected: { title: 'T', description: 'D', h1: 'H' }, phrase: null, hasPlaceFacts: true, routes: ['/'], factText: PLACE_FACTS });
  assert.ok(!codes(page).includes('W-FAIR'), 'checkPage hands the facts to W-FAIR: ' + JSON.stringify(page));
});
test('W-INVENTED: top, best and leading in a plain place sense are not rank words', () => {
  for (const b of ['The flats have a roof terrace on the top floor.', 'A path runs to the top of the hill.', 'The deck sits on top of the boathouse.', 'Tern Street is the road leading to the ferry dock.', 'Marlow shows you which street suits you best.'])
    assert.deepEqual(checkInvented({ body: b, fm: {}, factText: 'Marlow Finch Homes sells homes on the bay.' }), [], b);
  for (const b of ['We are the best.', 'Marlow is the best in town.', 'We are the top team on the bay.', 'Marlow is the best agent here.', 'A leading firm.', 'Marlow is the top-rated agent.'])
    assert.deepEqual(codes(checkInvented({ body: b, fm: {}, factText: 'Marlow Finch Homes sells homes on the bay.' })), ['W-INVENTED'], b);
});
