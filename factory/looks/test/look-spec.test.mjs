// The look switch of the kit's build: pack.json "look" (absent = {"v": 4}), or --recipe. Runs anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lookSpec, markHtml } from '../../kits/signal/lib/look.mjs';

test('no look key, or {"v": 4}, is today\'s path (null)', () => { assert.equal(lookSpec(undefined, null), null); assert.equal(lookSpec(null, null), null); assert.equal(lookSpec({ v: 4 }, null), null); });
test('a recipe by pack.json or by --recipe; the command line wins', () => {
  assert.deepEqual(lookSpec({ recipe: 'forest-lime' }, null), { recipe: 'forest-lime' });
  assert.deepEqual(lookSpec({ v: 4 }, 'ember-poster'), { recipe: 'ember-poster' });
  assert.deepEqual(lookSpec({ recipe: 'a' }, 'b'), { recipe: 'b' });
});
test('anything else is refused', () => { assert.throws(() => lookSpec({ v: 3 }, null), /look must be/); assert.throws(() => lookSpec({ recipe: '' }, null), /recipe name/); assert.throws(() => lookSpec({}, null), /look must be/); });
test('the page names its look beside data-v and keeps data-v', () => {
  assert.equal(markHtml('<html lang="en" data-v="4"><head>', 'forest-lime'), '<html lang="en" data-v="4" data-look="forest-lime"><head>');
  assert.throws(() => markHtml('<html lang="en">', 'x'), /no data-v/);
});
