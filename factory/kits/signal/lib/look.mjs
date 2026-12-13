// The look of a build. Default (pack.json has no "look", or {"v": 4}): the kit's own tokens in design/foundations/base.css, nothing here runs.
// A recipe ("look": {"recipe": "<name>"} or --recipe <name>): the page reads its tokens through design/foundations/bridge.css from the
// design-farm roles, and the style sheet gets ONE :root block = the kit's scale tokens + the farm's base roles + the site roles + the
// recipe's facet values + the bridge. The recipe files live in factory/looks (two folders up from this kit).
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../../../looks/lib/look.mjs';
import { ownLook } from '../../../looks/lib/derive.mjs';

const TOKEN_UNIT = /^:root(\[data-v="\d"\])?$/;

// A client's own look ("look": {"own": {name, palette: {brand, second, ground}, type, shape, depth, density}}, or --look <file.json> holding that
// object, with or without its "own" key): the palette is derived from the client's colour (factory/looks/lib/derive.mjs). The file wins over the pack.
function ownSpec(o, where) {
  const bad = (k, what) => new Error(where + ': ' + k + ' ' + what);
  if (o == null || typeof o !== 'object' || Array.isArray(o)) throw new Error(where + ' must be {"name", "palette": {"brand", "second"?, "ground"}, "type", "shape", "depth", "density"}');
  if (typeof o.name !== 'string' || !o.name) throw bad('name', 'must be a slug');
  if (o.palette == null || typeof o.palette !== 'object' || Array.isArray(o.palette)) throw bad('palette', 'must be {"brand": "#rrggbb", "second"?: "#rrggbb", "ground": "paper" or "night"}');
  for (const k of ['type', 'shape', 'depth', 'density']) if (typeof o[k] !== 'string' || !o[k]) throw bad(k, 'must be a facet id');
  return o;
}
export function lookSpec(packLook, recipeArg, lookFile) {
  if (lookFile != null) {
    if (recipeArg) throw new Error('give --recipe or --look, not both');
    return { own: ownSpec(lookFile.own !== undefined ? lookFile.own : lookFile, '--look file') };
  }
  if (recipeArg) return { recipe: recipeArg };
  const look = packLook == null ? { v: 4 } : packLook;
  if (look.own != null) {
    if (look.recipe != null) throw new Error('pack.json look takes own or recipe, not both');
    return { own: ownSpec(look.own, 'look.own') };
  }
  if (look.recipe != null) { if (typeof look.recipe !== 'string' || !look.recipe) throw new Error('pack.json look.recipe must be a recipe name'); return { recipe: look.recipe }; }
  if (look.v === 4) return null;
  throw new Error('pack.json look must be {"v": 4}, {"recipe": "<name>"} or {"own": {...}}, got ' + JSON.stringify(look));
}

// the font families a recipe's flat map names: the first family of each font stack that is not a generic or system name
const GENERIC = new Set(['ui-sans-serif', 'system-ui', 'ui-monospace', '-apple-system', 'sans-serif', 'serif', 'monospace', 'ui-serif']);
export function recipeFamilies(decls) {
  const out = new Set();
  for (const k of ['--ds-font-sans', '--ds-font-display', '--ds-font-mono']) { const f = L.resolve(decls, k).split(',')[0].trim().replace(/^['"]|['"]$/g, ''); if (!GENERIC.has(f)) out.add(f); }
  return [...out];
}
export const familySlug = (f) => f.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// the families the kit ships itself: those its design/assets/fonts/fonts.css names with the woff2 file present
export function kitFontFamilies(ROOT) {
  const dir = path.join(ROOT, 'design/assets/fonts'), out = new Set();
  for (const b of fs.readFileSync(path.join(dir, 'fonts.css'), 'utf8').split('@font-face').slice(1)) {
    const fam = /font-family:\s*'([^']+)'/.exec(b), file = /url\(([^)]+)\)/.exec(b);
    if (fam && file && fs.existsSync(path.join(dir, file[1]))) out.add(fam[1]);
  }
  return out;
}
// The fonts a recipe needs beyond the kit's own (factory/looks/fonts/<family>/: the woff2 files, a fonts.css of @font-face rules for them,
// and OFL.txt). The page loads them the way the kit loads its own: @font-face in its CSS, the files under /assets/fonts/.
// A family with no open licence file refuses the recipe: the error names the family and the reason.
// returns { css, files: [{ from, to }], licences: [{ family, text }] }
export function fontsFor(families, { fontsDir = path.join(L.LOOKS, 'fonts'), kitFamilies }) {
  const css = [], files = [], licences = [];
  for (const family of families) {
    if (kitFamilies.has(family)) continue;
    const dir = path.join(fontsDir, familySlug(family)), lic = path.join(dir, 'OFL.txt');
    if (!fs.existsSync(lic) || !/SIL OPEN FONT LICENSE/i.test(fs.readFileSync(lic, 'utf8'))) throw new Error('font family "' + family + '" has no open licence file (' + path.relative(path.join(L.LOOKS, '..', '..'), lic).split(path.sep).join('/') + ' with the SIL Open Font License); the kit ships no other font');
    const faces = fs.readFileSync(path.join(dir, 'fonts.css'), 'utf8').split('@font-face').slice(1);
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.woff2')).sort()) files.push({ from: path.join(dir, f), to: f });
    css.push(...faces.map((b) => '@font-face' + b.replace(/url\((?!\/)([^)]+)\)/g, 'url(/assets/fonts/$1)')));
    licences.push({ family, text: fs.readFileSync(lic, 'utf8') });
  }
  const min = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,])\s*/g, '$1').replace(/;}/g, '}').trim();
  return { css: min(css.join('\n')), files, licences };
}

// returns { name, css, dropUnits, fontFiles, fontLicences } for the recipe: css is the :root block, the scoped rules of the bridge (places
// over a photo, the logo tile, the home-value card) and the @font-face rules of the families the kit does not ship; dropUnits are the
// indexes (in the parsed kit sheet) of the token units the block replaces (the kit's :root token block and its three [data-v] blocks)
export function forRecipe(name, ROOT, UNITS) {
  const recipes = L.readRecipes();
  if (!recipes.recipes[name]) throw new Error('unknown recipe "' + name + '"; known: ' + Object.keys(recipes.recipes).join(', '));
  if (recipes.refused[name]) throw new Error('recipe "' + name + '" is refused: ' + recipes.refused[name].failures.map((f) => f.pair + ' is ' + f.ratio + ':1, needs ' + f.min + ':1').join('; '));
  const read = (f) => fs.readFileSync(path.join(ROOT, 'design/foundations', f), 'utf8');
  const bridgeCss = read('bridge.css');
  const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss: read('base.css'), recipes });
  return wear(name, decls, bridgeCss, ROOT, UNITS, 'recipe "' + name + '" is refused: ');
}
// the part a recipe and an own look share: the families they need, the token units they replace, the page's CSS
function wear(name, decls, bridgeCss, ROOT, UNITS, refusal) {
  let fonts;
  try { fonts = fontsFor(recipeFamilies(decls), { kitFamilies: kitFontFamilies(ROOT) }); } catch (e) { throw new Error(refusal + e.message); }
  const dropUnits = new Set(UNITS.filter((u) => u.kind === 'rule' && u.wrap.length === 0 && TOKEN_UNIT.test(u.sel)).map((u) => u.i));
  if (dropUnits.size !== 4) throw new Error('expected 4 token units (:root and the three [data-v] blocks) in the kit sheet, found ' + dropUnits.size);
  return { name, css: L.rootCss(decls) + L.scopedCss(bridgeCss) + fonts.css, dropUnits, fontFiles: fonts.files, fontLicences: fonts.licences };
}
// a client's own look, derived and checked (factory/looks/lib/derive.mjs); the same shape as forRecipe, plus what was moved and warned
export function forOwn(own, ROOT, UNITS) {
  const read = (f) => fs.readFileSync(path.join(ROOT, 'design/foundations', f), 'utf8');
  const bridgeCss = read('bridge.css');
  const { decls, moved, warnings } = ownLook(own, { bridgeCss, kitBaseCss: read('base.css') });
  return { ...wear(own.name, decls, bridgeCss, ROOT, UNITS, 'look ' + own.name + ' is refused: '), moved, warnings };
}
// the data-v attribute stays (the kit's own structure variant, e.g. the home-value card); the look is named beside it
export const markHtml = (html, name) => { if (!html.includes('data-v="4"')) throw new Error('layout has no data-v="4"'); return html.replace('data-v="4"', 'data-v="4" data-look="' + name + '"'); };
