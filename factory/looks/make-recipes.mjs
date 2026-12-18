// Writes factory/looks/recipes.json: the recipe "signal" plus every recipe of the farm's registry.json at the farm commit, and the
// recipes the contrast rule refuses (with the failing pair and its ratio). The farm is read through git show only.
//   node factory/looks/make-recipes.mjs --farm <design-farm repo> [--kit <kit folder>]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as L from './lib/look.mjs';

const arg = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : null; };
const FARM = arg('farm') || process.env.OMNIKOM_DESIGN_FARM;
const KIT = path.resolve(arg('kit') || path.join(L.LOOKS, '..', 'kits', 'signal'));
if (!FARM) { console.error('usage: node make-recipes.mjs --farm <design-farm repo> [--kit <kit folder>]'); process.exit(2); }
const COMMIT = '96113ce';
const registry = JSON.parse(execFileSync('git', ['-C', FARM, 'show', COMMIT + ':registry.json'], { maxBuffer: 1 << 26, timeout: 60000 }).toString());
const recipes = { signal: { palette: 'signal-navy', depth: 'signal-drop', shape: 'signal-round', type: 'jakarta-inter-tight', density: 'comfortable' }, ...registry.recipes,
  // our own recipes (not in the farm's registry): the look of a second source generator, as facets (job CINEMA-LOOK)
  'brass-paper': { palette: 'brass-paper', depth: 'long-shade', shape: 'straight-edge', type: 'belleza-lato', density: 'comfortable' },
  'brass-night': { palette: 'brass-night', depth: 'long-shade', shape: 'straight-edge', type: 'belleza-lato', density: 'comfortable' } };
const bridgeCss = fs.readFileSync(path.join(KIT, 'design/foundations/bridge.css'), 'utf8');
const kitBaseCss = fs.readFileSync(path.join(KIT, 'design/foundations/base.css'), 'utf8');
const scoped = L.scopedRules(bridgeCss);
const doc = { farmCommit: COMMIT, recipes, refused: {} };
for (const name of Object.keys(recipes)) {
  const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss, recipes: doc });
  const r = L.checkLook(decls, scoped);
  if (r.unresolved.length) { console.error(name + ': UNRESOLVED ' + r.unresolved.join(' | ')); process.exitCode = 1; continue; }
  if (r.failures.length) doc.refused[name] = { failures: r.failures.map((f) => ({ pair: f.pair, ratio: f.ratio, min: f.min })) };
}
fs.writeFileSync(path.join(L.LOOKS, 'recipes.json'), JSON.stringify(doc, null, 2) + '\n');
console.log('recipes.json: ' + Object.keys(recipes).length + ' recipes, ' + Object.keys(doc.refused).length + ' refused: ' + Object.keys(doc.refused).join(', '));
for (const [n, v] of Object.entries(doc.refused)) console.log('  REFUSED ' + n + ': ' + v.failures.map((f) => f.pair + ' ' + f.ratio + ' < ' + f.min).join('; '));
