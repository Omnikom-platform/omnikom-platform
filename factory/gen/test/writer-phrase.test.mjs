// WRITER-3: the page's phrase is written the way a person says it (W-PHRASE accepts the joining words; the glued form is refused).
// The clients are invented (Marlow Finch Homes, Tessera Dental).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../writer/write.mjs';
import { fakeModel } from './fixtures/writer-fake/model.mjs';
import { checkPhrase, checkPage } from '../writer/checks.mjs';

const codes = (ps) => ps.map((p) => p.code);
const AREAS = [{ name: 'Alder Bay' }, { name: 'Fenwick Cross' }];
const ph = (body, phrase, extra = {}) => checkPhrase({ body, phrase, areas: AREAS, ...extra });

test('R1: the joining words between the words of the phrase count', () => {
  assert.deepEqual(ph('Marlow Finch Homes is a real estate agent in Alder Bay.', 'real estate agent alder bay'), []);
  assert.deepEqual(ph('We help you sell your home in Alder Bay.', 'sell my home alder bay'), [], 'my may be written your');
  assert.deepEqual(ph('We help you sell my home in Alder Bay.', 'sell my home alder bay'), [], 'my stays allowed');
  assert.deepEqual(ph('Tessera Dental is a dentist near the Alder Bay clinic.', 'dentist alder bay'), [], 'two joining words (near the)');
  assert.deepEqual(ph('A real estate agent, Alder Bay born and raised.', 'real estate agent alder bay'), [], 'a comma joins');
  assert.deepEqual(ph('REAL ESTATE AGENT IN ALDER BAY. Call us.', 'real estate agent alder bay'), [], 'case does not matter');
  assert.deepEqual(ph('We are the real estate agent for the people of Alder Bay.', 'real estate agent alder bay').map((p) => p.code), ['W-PHRASE'], 'for the people of: a word outside the list');
  assert.deepEqual(codes(ph('A real estate agent in the for Alder Bay.', 'real estate agent alder bay')), ['W-PHRASE'], 'more than two joining words');
  assert.deepEqual(codes(ph('A real estate agent works near Alder Bay.', 'real estate agent alder bay')), ['W-PHRASE'], 'a word outside the list (works)');
});

test('R1: the count rule is once only (WRITER-5: was 1 to 4), the old exact form still counts', () => {
  const one = 'a real estate agent in Alder Bay. ';
  assert.deepEqual(ph(one, 'real estate agent alder bay'), []);
  assert.match(ph(one.repeat(5), 'real estate agent alder bay')[0].msg, /5 times/);
  assert.deepEqual(codes(ph('nothing here', 'real estate agent alder bay')), ['W-PHRASE']);
  assert.deepEqual(ph('Homes for sale in alder bay start here.', 'homes for sale in alder bay'), [], 'exact form of a phrase that holds joining words');
  assert.deepEqual(ph('Rentals-by-owner are listed.', 'rentals-by-owner', {}), [], 'exact form with a hyphen');
  assert.deepEqual(ph('Intro. The real estate agent Alder Bay line.', 'real estate agent alder bay', { areas: [] }), [], 'the exact old form with no plan area: counted');
});

test('R2: the glued form is refused with the natural form in the message', () => {
  const glued = ph('Someone searching for a real estate agent Alder Bay can call her. She works in Alder Bay.', 'real estate agent alder bay');
  assert.deepEqual(codes(glued), ['W-PHRASE']);
  assert.match(glued[0].msg, /real estate agent in Alder Bay/);
  assert.match(glued[0].msg, /way a person says it/);
  const buy = ph('We show you a home. To buy a home Alder Bay buyers use three steps. Then we sell in Alder Bay.', 'buy a home alder bay');
  assert.deepEqual(codes(buy), ['W-PHRASE'], 'buy a home Alder Bay');
  assert.match(buy[0].msg, /buy a home in Alder Bay/);
  assert.deepEqual(codes(ph('It answers one search: join a real estate brokerage Alder Bay. We also join in Alder Bay.', 'join a real estate brokerage alder bay')), ['W-PHRASE'], 'brokerage Alder Bay');
});

test('R2: a place name before a noun, or the natural form, is fine', () => {
  assert.deepEqual(ph('A real estate agent in Alder Bay serves Alder Bay buyers from the Alder Bay office.', 'real estate agent alder bay'), []);
});

test('R2: the glued form in the lede or the description is refused too; other text is not read', () => {
  const body = 'A real estate agent in Alder Bay helps you. She is a good listener.'; // WRITER-5: the phrase once (was twice)
  assert.deepEqual(ph(body, 'real estate agent alder bay', { fm: { hero_lede: 'Your real estate agent Alder Bay.' } }).map((p) => p.code), ['W-PHRASE']);
  assert.deepEqual(codes(ph(body, 'real estate agent alder bay', { fm: { description: 'A real estate agent Alder Bay for you.' } })), ['W-PHRASE']);
  assert.deepEqual(ph(body, 'real estate agent alder bay', { fm: { title: 'Real estate agent Alder Bay', h1: 'Real estate agent Alder Bay' } }), [], 'title and h1 are copied as given: not read');
});

test('R2: only a phrase that ends with (or holds) a place of the plan and has words before it', () => {
  assert.deepEqual(ph('Alder Bay homes are listed. A home Alder Bay.', 'alder bay homes'), [], 'phrase does not hold a place after other words: the place comes first');
  assert.deepEqual(ph('A real estate agent Alder Bay. Another.', 'real estate agent'), [], 'a phrase with no place has no glued rule');
  assert.deepEqual(ph('See a real estate agent Alder Bay today.', 'real estate agent alder bay', { areas: [{ name: 'Elsewhere' }] }), [], 'the phrase holds no place of the plan: no glued rule');
});

test('checkPage hands the plan areas, the lede and the description to the phrase check', () => {
  const fm = { title: 'T', description: 'A real estate agent Alder Bay.', h1: 'H' };
  const body = 'a real estate agent in Alder Bay. '; // WRITER-5: once (was twice)
  const ctx = { entry: { type: 'contact', area: null }, fm, body, expected: { title: 'T', description: 'A real estate agent Alder Bay.', h1: 'H' }, phrase: 'real estate agent alder bay', areas: AREAS, hasPlaceFacts: true, routes: ['/'], factText: '' };
  const w = checkPage(ctx).filter((p) => p.code === 'W-PHRASE');
  assert.equal(w.length, 1);
  assert.match(w[0].msg, /in Alder Bay/);
});

test('R3: W-QUESTIONS keeps its own rule (it does not call the phrase helper)', () => {
  const src = fs.readFileSync(new URL('../writer/checks.mjs', import.meta.url), 'utf8');
  const q = src.slice(src.indexOf('export function checkQuestions'), src.indexOf('export function checkLength'));
  assert.ok(q.length > 200 && !/phraseCount|phraseFound/.test(q));
});

test('R4: the playbook asks for the natural form', () => {
  const pb = fs.readFileSync(new URL('../writer/playbook.md', import.meta.url), 'utf8');
  assert.match(pb, /the way a person says it/);
  assert.match(pb, /joining words/);
  assert.match(pb, /first 100 words/);
  assert.match(pb, /once at most/); // WRITER-5: was "at most 4 times"
});

// REVIEW (WRITER-3): the glued refusal reads the phrase's words before the place, not only the last one, and stops at a sentence end.
test('R2 limit: the business or office name straight before a place is not the glued phrase', () => {
  const T = [{ name: 'Harrow Fen' }, { name: 'Saltmarsh' }];
  const body = 'Tessera Dental is a family dentist in Harrow Fen. Visit the Tessera Dentist Harrow Fen office at 4 Mosaic Row.';
  assert.deepEqual(checkPhrase({ body, phrase: 'family dentist harrow fen', areas: T }), [], 'office name + place is not the page phrase');
  assert.deepEqual(checkPhrase({ body: '## Tessera Dentist Harrow Fen\n\nA family dentist in Harrow Fen.', phrase: 'family dentist harrow fen', areas: T, fm: { hero_lede: 'Tessera Dentist Harrow Fen, 4 Mosaic Row.' } }), [], 'name + place in a heading and the lede');
  assert.deepEqual(codes(checkPhrase({ body, phrase: 'family dentist harrow fen', areas: T, fm: { hero_lede: 'Your family dentist Harrow Fen.' } })), ['W-PHRASE'], 'the page phrase glued is still refused');
});
test('R2 limit: a sentence end between the words and the place is not glued', () => {
  assert.deepEqual(ph('Marlow helps you buy a home. Alder Bay has three ways in. You can buy a home in Alder Bay.', 'buy a home alder bay'), []);
  assert.deepEqual(ph('We help you buy a home: Alder Bay first. You can buy a home in Alder Bay.', 'buy a home alder bay'), []);
});
test('a real fixture page with the natural form once in the first 100 words and no glued form is written', async () => {
  const GEN = join(dirname(fileURLToPath(import.meta.url)), '..');
  const FIX = join(GEN, 'test', 'fixtures');
  const dir = mkdtempSync(join(tmpdir(), 'writer-phrase-'));
  const err = [];
  const code = await main(['--plan', join(GEN, 'plan', 'fixtures', 'marlow-finch.json'), '--digest', join(FIX, 'writer-marlow', 'digest.json'), '--out', dir, '--places', join(FIX, 'writer-marlow', 'places.json'), '--only', '/buy/'], { seam: fakeModel().seam, out: () => {}, err: (m) => err.push(m) });
  assert.equal(code, 0, err.join('\n'));
  const md = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  assert.equal(md.length, 1);
  const text = fs.readFileSync(join(dir, md[0]), 'utf8');
  const body = text.slice(text.indexOf('---', 3) + 3);
  const first100 = body.split(/\s+/).filter(Boolean).slice(0, 100).join(' ').toLowerCase();
  assert.ok(first100.includes('buy a home in alder bay'), 'natural form in the first 100 words');
  assert.equal(body.toLowerCase().split('buy a home in alder bay').length - 1, 1, 'once');
  assert.ok(!/buy a home alder bay/i.test(body), 'no glued form');
  assert.deepEqual(checkPhrase({ body, phrase: 'buy a home alder bay', areas: [{ name: 'Alder Bay' }, { name: 'Port Wren' }, { name: 'Quince Hollow' }] }), []);
});
