// JOIN-FIX: G-MOTION reads var() right, and G-PHONE (SEAMS section 5, owner rules R18) as CSS facts on the built stylesheets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gates from '../core/lib/gates.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE_CSS = readFileSync(join(HERE, '..', 'core', 'assets', 'site.css'), 'utf8');
const motion = (text) => gates.checkMotion([{ name: 'a.css', text }]);
const phone = (text) => gates.checkPhone([{ name: 'a.css', text }]);
const swap = (text, from, to) => { assert.ok(text.includes(from), 'the mutant target is in site.css: ' + from); return text.split(from).join(to); };

test('G-MOTION: the real core stylesheet passes (var(--ease) is a timing value, never a property)', () => {
  assert.deepEqual(motion(SITE_CSS), []);
});
test('G-MOTION: a var() token in a transition or animation value is a timing or time value', () => {
  assert.deepEqual(motion('.a { transition: transform var(--dur) var(--ease), opacity var(--dur); }'), []);
  assert.deepEqual(motion('@keyframes up { from { opacity: 0; } to { opacity: 1; } } .a { animation: up var(--dur) var(--ease) both; }'), []);
});
test('G-MOTION mutant: a transition of width with var() still stops', () => {
  const p = motion('.a { transition: width 0.3s var(--ease); }');
  assert.equal(p.length, 1);
  assert.match(p[0].msg, /"width"/);
});
test('G-MOTION mutant: an animation with var() and no keyframes still stops', () => {
  assert.equal(motion('.a { animation: nope 1s var(--ease); }').length, 1);
});

test('G-PHONE: the real core stylesheet passes', () => {
  assert.deepEqual(phone(SITE_CSS), []);
});
test('G-PHONE mutant: h1 no longer centred in a phone media rule', () => {
  const p = phone(swap(SITE_CSS, '  h1, h2, h3, .eyebrow,', '  h2, h3, .eyebrow,'));
  assert.ok(p.some((x) => x.gate === 'G-PHONE' && /h1/.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: h3 centred only outside the phone media rule', () => {
  const p = phone(swap(SITE_CSS, '  h1, h2, h3, .eyebrow,', '  h1, h2, .eyebrow,') + '\nh3 { text-align: center; }\n');
  assert.ok(p.some((x) => /h3/.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: a phone rule centres p', () => {
  const p = phone(SITE_CSS + '\n@media (max-width: 599px) { .prose p { text-align: center; } }\n');
  assert.ok(p.some((x) => /\bp\b/.test(x.msg) && /centre/i.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: a phone rule centres li', () => {
  const p = phone(SITE_CSS + '\n@media (max-width: 480px) { li { text-align: center; } }\n');
  assert.ok(p.some((x) => /\bli\b/.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: .btn is no longer full width under 600px', () => {
  const p = phone(swap(SITE_CSS, '  .btn { width: 100%; }', '  .btn { width: 50%; }'));
  assert.ok(p.some((x) => /\.btn/.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: the footer list gap drops under 24px', () => {
  const p = phone(swap(SITE_CSS, '.foot-col ul, .foot-contact, .foot-social { display: grid; gap: 1.5rem;', '.foot-col ul, .foot-contact, .foot-social { display: grid; gap: 1rem;'));
  assert.ok(p.some((x) => /footer/i.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: the nav sub-list spacing drops under 24px', () => {
  const p = phone(swap(SITE_CSS, '.sub li + li { margin-top: 1.5rem; }', '.sub li + li { margin-top: 0.5rem; }'));
  assert.ok(p.some((x) => /nav/i.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: the mobile menu links sit closer than 24px', () => {
  const p = phone(swap(SITE_CSS, '.m-list > li > a { display: block; padding: 0.75rem 0;', '.m-list > li > a { display: block; padding: 0.25rem 0;'));
  assert.ok(p.some((x) => /nav/i.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE mutant: a fixed width over 320px outside a min-width media rule', () => {
  const p = phone(SITE_CSS + '\n.box { width: 400px; }\n');
  assert.ok(p.some((x) => /320/.test(x.msg) && /\.box/.test(x.msg)), JSON.stringify(p));
  assert.ok(phone(SITE_CSS + '\n.box { width: 21rem; }\n').length === 1, 'rem counts at 16px');
});
test('G-PHONE mutant: a fixed min-width over 320px outside a min-width media rule', () => {
  const p = phone(SITE_CSS + '\n.box { min-width: 400px; }\n');
  assert.ok(p.some((x) => /320/.test(x.msg) && /\.box/.test(x.msg)), JSON.stringify(p));
});
test('G-PHONE: a fixed width over 320px inside a min-width media rule is allowed; max-width and 100% are not widths', () => {
  assert.deepEqual(phone(SITE_CSS + '\n@media (min-width: 900px) { .box { width: 500px; } }\n.wide { max-width: 900px; width: 100%; }\n'), []);
});
test('G-PHONE: runGates reports the phone problems as G-PHONE stops', () => {
  const css = [{ name: 'a.css', text: SITE_CSS.split('.btn { width: 100%; }').join('.btn { width: 50%; }') }];
  const r = gates.runGates({ pages: [], routes: new Set(), files: new Set(), css, live: false, siteUrl: '', claims: [], legalMissing: [], gaps: [], lockProblems: [] });
  assert.ok(r.stops.some((s) => s.gate === 'G-PHONE'), JSON.stringify(r.stops));
});
