// The look of a build of the cinema kit (job CINEMA-WEARS). Default (pack.json has no "look", or {"v": 4}): the sheet's own :root block, nothing
// here runs. A recipe ("look": {"recipe": "<name>"} or --recipe <name>): the sheet's colour and font tokens are taken out of its :root block and
// ONE :root block takes their place = the recipe's flat roles + bridge.css (kit token = var(--ds-role)). The recipe files live in factory/looks.
// The guard (PAIRS and PHOTO) refuses a recipe whose colours would make the kit's own text unreadable, by name, before a page is built.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../looks/lib/look.mjs';
import * as S from '../signal/lib/look.mjs';
import { canonOf } from './tools/look-census.mjs';

export const KIT = path.dirname(fileURLToPath(import.meta.url));
export const lookSpec = S.lookSpec;
export const COLOUR_TOKENS = ['--ink', '--night', '--night-2', '--paper', '--stone', '--white', '--text', '--mute', '--mute-dark', '--line', '--line-dark', '--brass', '--brass-hi', '--brass-deep'];
export const FONT_TOKENS = ['--serif', '--sans'];
export const BRIDGED = [...COLOUR_TOKENS, ...FONT_TOKENS];
export const sheetCss = () => fs.readFileSync(path.join(KIT, 'src/style.css'), 'utf8');
export const bridgeCss = () => fs.readFileSync(path.join(KIT, 'bridge.css'), 'utf8');
export const TABLE = JSON.parse(fs.readFileSync(path.join(KIT, 'look-literals.json'), 'utf8'));   // canonical colour literal -> what the recipe path writes

// the bridge: one plain :root block, kit token -> var(--ds-role)
export function bridged(css = bridgeCss()) {
  const br = L.rules(css).filter((r) => r.sels.length === 1 && r.sels[0] === ':root');
  if (br.length !== 1) throw new Error('bridge.css: expected exactly one :root block, found ' + br.length);
  return new Map(L.declarations(br[0].body));
}
// the recipe's roles with the bridge on top: every kit token resolves through it
export function kitMap(name, recipes = L.readRecipes()) {
  const m = L.flatten(name, recipes);
  for (const [k, v] of bridged()) m.set(k, v);
  return m;
}

// ---------------------------------------------------------------- the guard (job CINEMA-WEARS R4)
// [foreground, background, minimum]: a token name, or a colour the sheet writes itself. Each pair is a place the sheet puts text.
export const KEPT_TEXT = '#e9e7e1';   // the sheet's own text colour on the dark band (.band-night, .side-box, .glance), not a token: stays as written
export const PAIRS = [
  ['--text', '--paper', 4.5], ['--text', '--stone', 4.5],
  ['--ink', '--paper', 4.5], ['--ink', '--stone', 4.5],
  ['--mute', '--paper', 4.5], ['--mute', '--stone', 4.5],
  ['--brass-deep', '--paper', 4.5], ['--brass-deep', '--stone', 4.5],
  ['--white', '--night', 4.5], ['--white', '--night-2', 4.5],
  [KEPT_TEXT, '--night', 4.5], [KEPT_TEXT, '--night-2', 4.5],
  ['--mute-dark', '--night', 4.5], ['--mute-dark', '--night-2', 4.5],
  ['--brass-hi', '--night', 4.5], ['--brass-hi', '--night-2', 4.5],
  ['--ink', '--brass', 4.5], ['--ink', '--brass-hi', 4.5], ['--white', '--brass-deep', 4.5],
];
// Text over a photo: the sheet darkens a photo under its text with a scrim of rgba(10, 11, 10, A). The scrim is the sheet's own and does not
// move with a look; the text tokens that do move are the ones checked. A: .5 is the lighter text scrim over a photo (.phero's side, .hero-shade
// on a phone); .86 the heavy end under the text of a page hero (.phero::after, at the foot). The photo is mid-grey or white.
export const SCRIM = [10, 11, 10];
export const PHOTO = [
  { name: 'a mid-grey photo under the scrim at .5', photo: [128, 128, 128], a: 0.5 },
  { name: 'a white photo under the scrim at .86', photo: [255, 255, 255], a: 0.86 },
];
export const PHOTO_TEXT = ['--white', '--brass-hi'];
const rgb = (c) => 'rgb(' + c.map((x) => Math.round(x * 100) / 100).join(',') + ')';
export const underScrim = ({ photo, a }) => rgb(photo.map((p, i) => SCRIM[i] * a + p * (1 - a)));

const round2 = (x) => Math.round(x * 100) / 100;
// { unresolved: [msg], failures: [{pair, ratio, min}], ratios: [...] } for a flat kit map
export function guard(m) {
  const unresolved = [], failures = [], ratios = [];
  const val = (t) => (t.startsWith('--') ? L.resolve(m, t) : t);
  const add = (pair, ratio, min) => { const rec = { pair, ratio: round2(ratio), min }; ratios.push(rec); if (ratio < min) failures.push(rec); };
  for (const [fg, bg, min] of PAIRS) {
    try { add(fg + ' on ' + bg, L.contrast(val(fg), val(bg)), min); } catch (e) { if (e instanceof L.Unresolved) unresolved.push(fg + ' on ' + bg + ': ' + e.message); else throw e; }
  }
  for (const c of PHOTO) for (const fg of PHOTO_TEXT) {
    try { add(fg + ' on ' + c.name, L.contrast(val(fg), underScrim(c)), 4.5); } catch (e) { if (e instanceof L.Unresolved) unresolved.push(fg + ' on ' + c.name + ': ' + e.message); else throw e; }
  }
  return { unresolved, failures, ratios };
}
// null when the recipe holds, else the sentence the build stops with
export function refusal(name, recipes = L.readRecipes()) {
  if (!recipes.recipes[name]) return 'unknown recipe "' + name + '"; known: ' + Object.keys(recipes.recipes).join(', ');
  const g = guard(kitMap(name, recipes));
  if (g.unresolved.length) return 'recipe "' + name + '" is refused: ' + g.unresolved.join('; ');
  if (g.failures.length) return 'recipe "' + name + '" is refused: ' + g.failures.map((f) => f.pair + ' is ' + f.ratio + ':1, needs ' + f.min + ':1').join('; ');
  return null;
}

// ---------------------------------------------------------------- the sheet
// every declaration body of a sheet, rule by rule, rewritten by fn(body); at-rules that hold rules are entered, the rest is kept as written
const NESTED = /^@(?:-webkit-)?(media|supports|layer|container|keyframes)\b/;
function mapBodies(css, fn, state = { first: true }) {
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) { out += css.slice(i); break; }
    let depth = 0, j = open;
    for (; j < css.length; j++) { if (css[j] === '{') depth++; else if (css[j] === '}' && --depth === 0) break; }
    if (depth !== 0) throw new Error('css: unclosed block');
    const prelude = css.slice(i, open), body = css.slice(open + 1, j);
    out += prelude + '{' + (NESTED.test(prelude.trim()) ? mapBodies(body, fn, state) : fn(body, prelude.trim(), state)) + '}';
    i = j + 1;
  }
  return out;
}
const LIT = /url\([^)]*\)|"[^"]*"|'[^']*'|(?<![\w&%#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])|rgba?\([^)]*\)/gi;
// a group (a) literal read through its token: only what the table lists is written; the rest (groups b and c) stays as written
export const rewriteLiterals = (value, table = TABLE) => value.replace(LIT, (m) => { if (/^(url|"|')/i.test(m)) return m; const hit = table[canonOf(m).canon]; return hit || m; });
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');

// The sheet on the recipe path: the 16 token declarations leave the first :root block (each found once or the build stops), the table's
// group (a) literals read their token, and the recipe's one token block comes first. Returns the css text.
export function wearSheet(css, name, recipes = L.readRecipes()) {
  const m = kitMap(name, recipes);
  let removed = [];
  const body = mapBodies(L.stripComments(css), (b, sel, st) => {
    if (st.first && sel === ':root') {
      st.first = false;
      const keep = [];
      for (const [k, v] of L.declarations(b)) { if (BRIDGED.includes(k)) removed.push(k); else keep.push(k + ':' + v); }
      return keep.join(';');
    }
    return rewriteLiterals(b);
  });
  const want = [...BRIDGED].sort().join(), got = [...removed].sort().join();
  if (want !== got) throw new Error('the kit sheet\'s first :root block holds ' + got + ', expected exactly ' + want);
  return L.rootCss(m) + '\n' + body;
}

// the colour of a token as a plain hex, for what cannot read a variable (the page's theme-color)
export function colourOf(name, token, recipes = L.readRecipes()) {
  const c = L.parseColor(L.resolve(kitMap(name, recipes), token));
  return '#' + [c.r, c.g, c.b].map(hex2).join('');
}

// null, or why the recipe's fonts cannot be shipped: a family neither in the pack's own fonts.css nor in factory/looks/fonts (with its open licence) refuses the recipe by name
export function fontRefusal(name, packFontsCss, recipes = L.readRecipes()) {
  try { fontsOf(name, packFontsCss, recipes); return null; } catch (e) { return 'recipe "' + name + '" is refused: ' + e.message; }
}

// { css: the recipe's @font-face rules (the urls are /assets/fonts/<file>), files, licences } for the families the pack's own fonts.css does not hold
export function fontsOf(name, packFontsCss, recipes = L.readRecipes()) {
  const kitFamilies = new Set([...packFontsCss.matchAll(/font-family:\s*['"]?([^;'"]+?)['"]?\s*;/g)].map((x) => x[1].trim()));
  const decls = L.flatten(name, recipes);
  for (const [k, v] of bridged()) decls.set(k, v);
  return S.fontsFor(S.recipeFamilies(decls), { kitFamilies });
}
