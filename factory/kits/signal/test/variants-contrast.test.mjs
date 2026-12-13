// R3 of job SECTION-MIX: every text-on-ground pair the two cinema variants create holds, in every passing recipe of factory/looks/recipes.json and
// in three own looks (#9c1c2b on paper, #0b5fa5 on night, #e8b730 on paper). Same maths as factory/looks/lib/look.mjs checkLook (contrast, placeMap).
// 4.5:1 for text; 3:1 for the large display heading over the photo scrim. Runs anywhere (no build).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../../looks/lib/look.mjs';
import * as D from '../../../looks/lib/derive.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const recipes = L.readRecipes();
const bridgeCss = read('design/foundations/bridge.css'), kitBaseCss = read('design/foundations/base.css');
const scoped = L.scopedRules(bridgeCss);

// [variant, where it is, text token, ground token or 'scrim', minimum, what it is]. A ground of 'scrim' is the photo scrim (L.SCRIM): the variant paints the
// photo under a scrim of the place's --deep and its text must also hold on the scrim's darkest colour. "place" is the selector the kit scopes the roles by.
const HERO = '#hero.hb', TW = '#three-ways';
export const PAIRS = [
  // hero, cinema composition: text straight over the photo
  ['hero/cinema', HERO, '--on-deep', 'scrim', 3, 'the capital heading (large display type)'],
  ['hero/cinema', HERO, '--on-deep', '--deep', 3, 'the capital heading on the place ground'],
  ['hero/cinema', HERO, '--on-deep', 'scrim', 4.5, 'the eyebrow, its rules, the foot row, the scroll cue'],
  ['hero/cinema', HERO, '--on-deep', '--deep', 4.5, 'the eyebrow, the foot row, the city links'],
  ['hero/cinema', HERO, '--on-deep-2', 'scrim', 4.5, 'the foot row credit'],
  ['hero/cinema', HERO, '--on-deep-2', '--deep', 4.5, 'the foot row credit'],
  ['hero/cinema', HERO, '--acc-on-deep', 'scrim', 3, 'the accent line of the heading (large display type)'],
  ['hero/cinema', HERO, '--acc-on-deep', 'scrim', 4.5, 'the "tell us what you want" link'],
  ['hero/cinema', HERO, '--acc-on-deep', '--deep', 4.5, 'the "tell us what you want" link'],
  // hero search card (a light card in the middle of the photo)
  ['hero/cinema', null, '--ink', '--surface', 4.5, 'the search field text'],
  ['hero/cinema', null, '--ink-2', '--surface', 4.5, 'the search field label'],
  ['hero/cinema', null, '--ink-2', '--surface-2', 4.5, 'the unselected tabs'],
  ['hero/cinema', null, '--surface', '--ink', 4.5, 'the selected tab'],
  ['hero/cinema', null, '--muted', '--surface', 4.5, 'the placeholder'],
  ['hero/cinema', null, '--acc-ink', '--acc', 4.5, 'the search button'],
  // three-ways, cinema composition: a photo tile, a surface tile, an accent tile on the place ground
  ['three-ways/cinema', TW, '--on-deep', '--deep', 4.5, 'the statement heading on the place ground'],
  ['three-ways/cinema', TW, '--acc-on-deep', '--deep', 4.5, 'the section eyebrow on the place ground'],
  ['three-ways/cinema', TW, '--on-deep', 'scrim', 4.5, 'the photo tile title (the tile ends in a scrim of the place --deep)'],
  ['three-ways/cinema', TW, '--on-deep-2', '--deep', 4.5, 'the photo tile text'],
  ['three-ways/cinema', TW, '--on-deep-2', 'scrim', 4.5, 'the photo tile text on the scrim'],
  ['three-ways/cinema', TW, '--acc-on-deep', '--deep', 4.5, 'the photo tile number'],
  ['three-ways/cinema', TW, '--acc-on-deep', 'scrim', 4.5, 'the photo tile number on the scrim'],
  ['three-ways/cinema', null, '--acc-ink', '--acc', 4.5, 'the accent tile (title, text, number, outlined link) and the photo tile button'],
  ['three-ways/cinema', null, '--ink', '--surface', 4.5, 'the surface tile title'],
  ['three-ways/cinema', null, '--ink-2', '--surface', 4.5, 'the surface tile text'],
  ['three-ways/cinema', null, '--acc-text', '--surface', 4.5, 'the surface tile number'],
  ['three-ways/cinema', null, '--surface', '--ink', 4.5, 'the surface tile button'],
];

export function check(m, pairs = PAIRS) {
  const bad = [];
  for (const [variant, place, fg, bg, min, what] of pairs) {
    const p = place ? L.placeMap(m, scoped, [place]) : m;
    const ratio = L.contrast(L.resolve(p, fg), bg === 'scrim' ? L.SCRIM : L.resolve(p, bg));
    if (ratio < min) bad.push(variant + ' ' + what + ': ' + fg + ' on ' + bg + ' ' + (Math.round(ratio * 100) / 100) + ' < ' + min);
  }
  return bad;
}

const names = Object.keys(recipes.recipes).filter((n) => !recipes.refused[n]);
test('there are passing recipes to test (refused recipes are not built, so not tested)', () => assert.ok(names.length >= 8, names.join()));
for (const n of names) test('recipe ' + n + ': every text pair of both variants holds', () => {
  const { decls } = L.kitLook(n, { bridgeCss, kitBaseCss, recipes });
  assert.deepEqual(check(decls), []);
});

const OWN = { type: 'belleza-lato', shape: 'straight-edge', depth: 'long-shade', density: 'comfortable' };
for (const [brand, ground] of [['#9c1c2b', 'paper'], ['#0b5fa5', 'night'], ['#e8b730', 'paper']]) {
  test('own look ' + brand + ' on ' + ground + ': every text pair of both variants holds', () => {
    const { decls } = D.ownLook({ name: 'own-' + brand.slice(1), palette: { brand, ground }, ...OWN }, { bridgeCss, kitBaseCss });
    assert.deepEqual(check(decls), []);
  });
}

test('the guard bites: a look whose accent ink is its accent fails the accent-tile pair, and a dim text over the photo fails the scrim pair', () => {
  const { decls } = L.kitLook('signal', { bridgeCss, kitBaseCss, recipes });
  assert.deepEqual(check(decls), [], 'the baseline passes');
  const m1 = new Map(decls); m1.set('--acc-ink', m1.get('--acc'));
  assert.ok(check(m1).some((x) => /--acc-ink on --acc/.test(x)), 'accent ink = accent');
  const m2 = new Map(decls); m2.set('--ds-text-on-photo', '#303030'); m2.set('--on-deep', '#303030');
  assert.ok(check(m2).some((x) => /--on-deep on scrim/.test(x)), 'dim text on the scrim');
});

test('every colour token the two variant sheets read is covered by a pair above (or is a focus ring or a hairline)', () => {
  const covered = new Set(PAIRS.flatMap((p) => [p[2], p[3]]).filter((t) => t !== 'scrim'));
  const free = new Set(['--focus', '--focus-on-deep', '--focus-on-photo', '--line', '--line-strong']);
  for (const f of ['src/variants/hero-cinema.css', 'src/variants/three-ways-cinema.css']) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/(?<![-\w])(?:color|background|background-color|border-color|outline-color|border|text-decoration-color)\s*:([^;}]*)/g))
      for (const t of m[1].matchAll(/var\((--[a-z0-9-]+)/g)) assert.ok(covered.has(t[1]) || free.has(t[1]), f + ': ' + t[1] + ' is read in "' + m[0].slice(0, 70) + '" but is in no pair');
  }
});
