// R7 of job KIT-ROLES: any farm look builds a whole, readable site.
// For every recipe in recipes.json: (a) every role and kit token resolves (no var() without a value, no cycle) and
// (b) text contrast holds, computed from the resolved colours (color-mix in srgb computed by lib/look.mjs):
//   --ink, --ink-2, --muted on --surface and on --surface-2 at 4.5:1; --on-deep and --on-deep-2 on --deep at 4.5:1;
//   --acc-ink on --acc at 4.5:1; --acc-text on --surface at 4.5:1; --acc-on-deep on --deep at 3:1;
//   and (LOOKS-FIX) in every place that paints text over a photo, --on-deep, --on-deep-2 and --acc-on-deep at 4.5:1 on the photo scrim and on that place's --deep,
//   and the white wordmark on the logo tile at 3:1 (lib/look.mjs PHOTO_PLACES).
// A recipe that fails is listed under "refused" in recipes.json with the failing pair and its ratio, and the kit's build refuses it by name.
// The test never loosens: a recipe not in "refused" must pass, a recipe in "refused" must fail with exactly the listed pairs and ratios. Runs anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../lib/look.mjs';
import * as CSS from '../../kits/signal/lib/css.mjs';
import * as LK from '../../kits/signal/lib/look.mjs';

const KIT = path.join(L.LOOKS, '..', 'kits', 'signal');
const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8');
const recipes = L.readRecipes();
const bridgeCss = read('design/foundations/bridge.css'), kitBaseCss = read('design/foundations/base.css');
const scoped = L.scopedRules(bridgeCss);
const names = Object.keys(recipes.recipes);

test('recipes.json holds signal and every recipe of the farm registry at the farm commit', () => {
  assert.equal(recipes.farmCommit, '96113ce');
  for (const n of ['signal', 'planify-light', 'planify-dark', 'soft-cobalt', 'ember-poster', 'signal-sheet', 'omnikom-night', 'omnikom-paper', 'forest-lime', 'omnikom-io-draft']) assert.ok(names.includes(n), 'recipe ' + n + ' missing');
  for (const n of Object.keys(recipes.refused)) assert.ok(names.includes(n), 'refused recipe ' + n + ' is not a recipe');
});

for (const name of names) {
  const refused = recipes.refused[name];
  test('recipe ' + name + (refused ? ' (refused)' : ''), () => {
    const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss, recipes });
    const r = L.checkLook(decls, scoped);
    assert.deepEqual(r.unresolved, [], 'unresolved in ' + name + ':\n' + r.unresolved.join('\n'));      // (a) holds for every recipe, refused or not
    const text = r.failures.map((f) => f.pair + ' ' + f.ratio + ' < ' + f.min).join('; ');
    if (!refused) {
      assert.deepEqual(r.failures, [], name + ' fails the contrast rule and is not listed under "refused": ' + text);
      const built = LK.forRecipe(name, KIT, CSS.parse(L.stripComments(kitBaseCss)));
      assert.ok(built.css.startsWith(':root{') && built.css.endsWith('}') && built.dropUnits.size === 4);
    } else {
      assert.deepEqual(r.failures.map((f) => ({ pair: f.pair, ratio: f.ratio, min: f.min })), refused.failures, name + ': the failures changed; refused says ' + JSON.stringify(refused.failures) + ', measured ' + text);
      assert.throws(() => LK.forRecipe(name, KIT, CSS.parse(L.stripComments(kitBaseCss))), new RegExp('recipe "' + name + '" is refused'));
    }
  });
}

test('at least two recipes besides signal pass', () => {
  const passing = names.filter((n) => n !== 'signal' && !recipes.refused[n]);
  assert.ok(passing.length >= 2, 'passing: ' + passing.join(', '));
});
