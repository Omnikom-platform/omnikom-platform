// R1 proof "the census": the script tools/look-census.mjs counts every colour of the kit's sheet that is not read through a token,
// sorts it into (a) a token's own colour, (b) pure black or white that is translucent (scrims and shadows), (c) other, and counts the
// radius, shadow and font-family literals. These tests run it on small fixtures and on the real sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { censusCss, censusSource, tokensOf, classify } from '../tools/look-census.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHEET = fs.readFileSync(path.join(KIT, 'src/style.css'), 'utf8');

const FIX = ':root { --ink: #0F100E; --paper: #FBFAF7; --line: rgba(15,16,14,.14); --white: #fff; }\n' +
  '.a { color: #fbfaf7; border: 1px solid rgba(15, 16, 14, .5); }\n' +
  '.b { background: linear-gradient(rgba(0,0,0,.4), rgba(255,255,255,.2)); box-shadow: 0 2px 4px rgba(0,0,0,.2); }\n' +
  '.c { color: #E9E7E1; background: url("x.svg#frag"); border-radius: 4px 8px; font-family: "Lato", sans-serif; }\n' +
  '.d { color: var(--ink); background: #fff; }\n';

test('the tokens are read from the first :root block', () => {
  const t = tokensOf(FIX);
  assert.deepEqual([...t.keys()], ['--ink', '--paper', '--line', '--white']);
});
test('a literal is sorted: (a) a token colour in any alpha, (b) translucent black or white, (c) the rest', () => {
  const c = censusCss(FIX);
  const by = (g) => c.literals.filter((l) => l.group === g).map((l) => l.canon).sort();
  assert.deepEqual(by('a'), ['#ffffff', '#fbfaf7', 'rgba(15,16,14,0.5)'].sort());
  assert.deepEqual(by('b'), ['rgba(0,0,0,0.2)', 'rgba(0,0,0,0.4)', 'rgba(255,255,255,0.2)'].sort());
  assert.deepEqual(by('c'), ['#e9e7e1']);
});
test('a literal in the token block itself, in var(), or in a url() fragment is not counted', () => {
  const c = censusCss(FIX);
  assert.equal(c.literals.length, 7);
  assert.ok(!c.literals.some((l) => l.canon === '#0f100e'));
});
test('each literal carries its count and one selector where it sits', () => {
  const c = censusCss(FIX);
  const e = c.literals.find((l) => l.canon === '#e9e7e1');
  assert.equal(e.count, 1); assert.equal(e.sel, '.c');
});
test('radius, shadow and font-family literals are counted, not changed', () => {
  const c = censusCss(FIX);
  assert.deepEqual(c.other, { radius: 1, shadow: 1, fontFamily: 1, fontShorthand: 0 });
});
test('classify: translucent white is a scrim (b); solid white equals the white token (a)', () => {
  const t = tokensOf(FIX);
  assert.equal(classify('rgba(255,255,255,.3)', t).group, 'b');
  assert.equal(classify('#fff', t).group, 'a');
  assert.equal(classify('#000', t).group, 'b');
});
test('source scan: colour literals of a script or template are found with their line', () => {
  const r = censusSource('const a = 1;\nconst h = `<svg fill="#A88450" stroke="rgba(0,0,0,.2)"></svg>`;\nconst anchor = "#faq";\n', 'x.mjs', tokensOf(FIX));
  assert.deepEqual(r.map((x) => [x.line, x.canon]), [[2, '#a88450'], [2, 'rgba(0,0,0,0.2)']]);
});
test('the real sheet: every literal is sorted and the three groups add up', () => {
  const c = censusCss(SHEET);
  assert.ok(c.literals.length > 50, 'only ' + c.literals.length + ' literals');
  assert.equal(c.literals.every((l) => ['a', 'b', 'c'].includes(l.group)), true);
  assert.equal(c.total, c.literals.reduce((s, l) => s + l.count, 0));
  assert.equal(c.tokens.size, 14, 'the 14 colour tokens');
});
