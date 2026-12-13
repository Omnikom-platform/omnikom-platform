// JOIN-FIX: the checkers read what the real core builds. rebuild-check compares a rebuilt site with the truth of an OLD site,
// which has no "Powered by" link: our own powered link (R10) is never a difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../check/rebuild-check.mjs';

const menus = (extra) => ({ header: [{ label: 'Home', href: '/', children: [] }], footer: [{ label: 'Privacy', href: '/privacy/', children: [] }, ...extra] });
const truth = { routes: ['/', '/privacy/'], families: [], menus: menus([]), tokens: { colors: [], fonts: [] }, pageCount: 2 };
const built = (extra) => ({ routes: ['/', '/privacy/'], families: [], menus: menus(extra), tokens: { colors: [], fonts: [] }, pageCount: 2 });

test('the powered link in the built footer is not a difference from an old site truth', () => {
  const r = compare(truth, built([{ label: 'Powered by', href: 'https://omnikom.io/', children: [] }]));
  assert.deepEqual(r.lines, []);
});
test('mutant: any other extra footer link is still reported', () => {
  const r = compare(truth, built([{ label: 'Powered by', href: 'https://elsewhere.example/', children: [] }]));
  assert.deepEqual(r.lines, ['FOOTER link extra: Powered by | https://elsewhere.example/']);
});
test('a truth read from one of our own built sites (it holds the powered link) matches the same build', () => {
  const pw = [{ label: 'Powered by', href: 'https://omnikom.io/', children: [] }];
  assert.deepEqual(compare({ ...truth, menus: menus(pw) }, built(pw)).lines, []);
});
test('mutant: another link to our own domain is still a difference', () => {
  const r = compare(truth, built([{ label: 'Powered by', href: 'https://omnikom.io/', children: [] }, { label: 'Blog', href: 'https://omnikom.io/blog/', children: [] }]));
  assert.deepEqual(r.lines, ['FOOTER link extra: Blog | https://omnikom.io/blog/']);
});
test('mutant: a footer link missing from the built site is still reported', () => {
  const r = compare({ ...truth, menus: menus([{ label: 'Terms', href: '/terms/', children: [] }]) }, built([{ label: 'Powered by', href: 'https://omnikom.io/', children: [] }]));
  assert.deepEqual(r.lines, ['FOOTER link missing: Terms | /terms/']);
});
