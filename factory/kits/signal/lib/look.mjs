// The look of a build. Default (pack.json has no "look", or {"v": 4}): the kit's own tokens in design/foundations/base.css, nothing here runs.
// A recipe ("look": {"recipe": "<name>"} or --recipe <name>): the page reads its tokens through design/foundations/bridge.css from the
// design-farm roles, and the style sheet gets ONE :root block = the kit's scale tokens + the farm's base roles + the site roles + the
// recipe's facet values + the bridge. The recipe files live in factory/looks (two folders up from this kit).
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../../../looks/lib/look.mjs';

const TOKEN_UNIT = /^:root(\[data-v="\d"\])?$/;

export function lookSpec(packLook, recipeArg) {
  if (recipeArg) return { recipe: recipeArg };
  const look = packLook == null ? { v: 4 } : packLook;
  if (look.recipe != null) { if (typeof look.recipe !== 'string' || !look.recipe) throw new Error('pack.json look.recipe must be a recipe name'); return { recipe: look.recipe }; }
  if (look.v === 4) return null;
  throw new Error('pack.json look must be {"v": 4} or {"recipe": "<name>"}, got ' + JSON.stringify(look));
}

// returns { name, css, dropUnits } for the recipe: css is the :root block, dropUnits the indexes (in the parsed kit sheet) of the
// token units the block replaces (the kit's :root token block and its three [data-v] blocks)
export function forRecipe(name, ROOT, UNITS) {
  const recipes = L.readRecipes();
  if (!recipes.recipes[name]) throw new Error('unknown recipe "' + name + '"; known: ' + Object.keys(recipes.recipes).join(', '));
  if (recipes.refused[name]) throw new Error('recipe "' + name + '" is refused: ' + recipes.refused[name].failures.map((f) => f.pair + ' is ' + f.ratio + ':1, needs ' + f.min + ':1').join('; '));
  const read = (f) => fs.readFileSync(path.join(ROOT, 'design/foundations', f), 'utf8');
  const { decls } = L.kitLook(name, { bridgeCss: read('bridge.css'), kitBaseCss: read('base.css'), recipes });
  const dropUnits = new Set(UNITS.filter((u) => u.kind === 'rule' && u.wrap.length === 0 && TOKEN_UNIT.test(u.sel)).map((u) => u.i));
  if (dropUnits.size !== 4) throw new Error('expected 4 token units (:root and the three [data-v] blocks) in the kit sheet, found ' + dropUnits.size);
  return { name, css: L.rootCss(decls), dropUnits };
}
// the data-v attribute stays (the kit's own structure variant, e.g. the home-value card); the look is named beside it
export const markHtml = (html, name) => { if (!html.includes('data-v="4"')) throw new Error('layout has no data-v="4"'); return html.replace('data-v="4"', 'data-v="4" data-look="' + name + '"'); };
