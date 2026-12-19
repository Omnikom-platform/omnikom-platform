// The looks library: reads farm-format facets, flattens a recipe to one :root block, resolves var() chains, computes colours and contrast.
// No dependency, no network. Kit-independent: a kit gives its own bridge (kit token = var(--ds-role)) and its own scale tokens.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOOKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AXES = ['palette', 'depth', 'shape', 'type', 'density'];   // the order of the farm's tokens/index.css: a later facet may override an earlier one

// ---------------------------------------------------------------- css reading
export const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// top-level rules of a sheet: [{ sels: [selector...], body }]; at-rules are skipped (their nested braces are matched)
export function rules(css) {
  const s = stripComments(css), out = [];
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf('{', i);
    if (open < 0) break;
    let depth = 0, j = open;
    for (; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) break; }
    if (depth !== 0) throw new Error('css: unclosed block');
    const prelude = s.slice(i, open).trim();
    if (!prelude.startsWith('@')) out.push({ sels: prelude.split(',').map((x) => x.trim()).filter(Boolean), body: s.slice(open + 1, j) });
    i = j + 1;
  }
  return out;
}

// declarations of a rule body: [[name, value]] (split at ';' outside parentheses and quotes)
export function declarations(body) {
  const out = []; let depth = 0, q = null, from = 0;
  const push = (t) => { const k = t.indexOf(':'); if (t.trim() && k > 0) out.push([t.slice(0, k).trim(), t.slice(k + 1).trim().replace(/\s+/g, ' ')]); };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ';' && !depth) { push(body.slice(from, i)); from = i + 1; }
  }
  push(body.slice(from));
  return out;
}

// ---------------------------------------------------------------- facets, recipes
const dirs = () => [path.join(LOOKS, 'farm', 'facets'), path.join(LOOKS, 'facets')];
export function facetDecls(axis, id) {
  const sel = '[data-' + axis + '="' + id + '"]', found = [];
  for (const base of dirs()) {
    const d = path.join(base, axis);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((n) => n.endsWith('.css')).sort()) {
      const file = path.join(d, f);
      for (const r of rules(fs.readFileSync(file, 'utf8'))) {
        if (!r.sels.includes(sel)) continue;
        const odd = r.sels.filter((x) => x !== sel && x !== ':root');
        if (odd.length) throw new Error('facet ' + axis + '/' + id + ' (' + path.basename(file) + '): selector not supported by the flattener: ' + odd.join(', '));
        found.push(...declarations(r.body));
      }
    }
  }
  if (!found.length) throw new Error('no facet ' + axis + '/' + id + ' in farm/facets or facets');
  return found;
}
export const readRecipes = () => JSON.parse(fs.readFileSync(path.join(LOOKS, 'recipes.json'), 'utf8'));
const rootDecls = (file) => { const r = rules(fs.readFileSync(file, 'utf8')).filter((x) => x.sels.length === 1 && x.sels[0] === ':root'); if (r.length !== 1) throw new Error(file + ': expected exactly one :root block, found ' + r.length); return declarations(r[0].body); };

// one flat declaration map for a recipe: farm base roles, site roles, then the recipe's facets in the farm's order (later wins)
export function flatten(name, recipes = readRecipes()) {
  const rec = recipes.recipes[name];
  if (!rec) throw new Error('unknown recipe "' + name + '" (recipes.json holds: ' + Object.keys(recipes.recipes).join(', ') + ')');
  const m = new Map();
  for (const [k, v] of [...rootDecls(path.join(LOOKS, 'farm', 'base.css')), ...rootDecls(path.join(LOOKS, 'site-roles.css'))]) m.set(k, v);
  for (const axis of AXES) for (const [k, v] of facetDecls(axis, rec[axis])) m.set(k, v);
  return m;
}

// a kit's own look: the recipe's roles plus the kit's scale tokens plus the kit's bridge (kit token = var(--ds-role)); the bridge goes last
export function kitLook(name, { bridgeCss, kitBaseCss, recipes = readRecipes() }) {
  const m = flatten(name, recipes);
  const root = rules(kitBaseCss).find((r) => r.sels.length === 1 && r.sels[0] === ':root');
  for (const [k, v] of declarations(root.body)) if (/^--(fs|sp)-\d+$/.test(k)) m.set(k, v);
  const br = rules(bridgeCss).filter((r) => r.sels.length === 1 && r.sels[0] === ':root');
  if (br.length !== 1) throw new Error('bridge.css: expected exactly one :root block, found ' + br.length);
  const bridged = new Map(declarations(br[0].body));
  for (const [k, v] of bridged) m.set(k, v);
  return { decls: m, bridged };
}
// the kit's own look as it is today: its :root block with its [data-v="<v>"] block on top
export function kitStandard(kitBaseCss, v = 4) {
  const m = new Map();
  for (const r of rules(kitBaseCss)) if (r.sels.length === 1 && (r.sels[0] === ':root' || r.sels[0] === ':root[data-v="' + v + '"]')) for (const [k, val] of declarations(r.body)) m.set(k, val);
  return m;
}
export const rootCss = (m) => ':root{' + [...m].map(([k, v]) => k + ':' + v.replace(/\s*,\s*/g, ',')).join(';') + '}';

// ---------------------------------------------------------------- var() resolution
function scanVar(text, from) {
  const i = text.indexOf('var(', from);
  if (i < 0) return null;
  let depth = 0, j = i + 3;
  for (; j < text.length; j++) { if (text[j] === '(') depth++; else if (text[j] === ')' && --depth === 0) break; }
  if (depth !== 0) throw new Error('unclosed var( in: ' + text);
  const inner = text.slice(i + 4, j); let d = 0, comma = -1;
  for (let k = 0; k < inner.length; k++) { if (inner[k] === '(') d++; else if (inner[k] === ')') d--; else if (inner[k] === ',' && !d) { comma = k; break; } }
  return { start: i, end: j + 1, name: (comma < 0 ? inner : inner.slice(0, comma)).trim(), fallback: comma < 0 ? null : inner.slice(comma + 1).trim() };
}
export class Unresolved extends Error {}
export function resolveText(m, text, stack = []) {
  let out = '', at = 0, hit;
  while ((hit = scanVar(text, at))) {
    out += text.slice(at, hit.start);
    if (m.has(hit.name)) {
      if (stack.includes(hit.name)) throw new Unresolved('cycle: ' + [...stack, hit.name].join(' > '));
      out += resolveText(m, m.get(hit.name), [...stack, hit.name]);
    } else if (hit.fallback != null) out += resolveText(m, hit.fallback, stack);
    else throw new Unresolved((stack.length ? stack.join(' > ') + ' > ' : '') + hit.name + ' has no value');
    at = hit.end;
  }
  return out + text.slice(at);
}
export const resolve = (m, name) => { if (!m.has(name)) throw new Unresolved(name + ' has no value'); return resolveText(m, m.get(name), [name]); };
export const normalise = (t) => t.toLowerCase().replace(/\s+/g, ' ').replace(/\s*([,()\/])\s*/g, '$1').trim();

// ---------------------------------------------------------------- colour
const clamp = (x) => Math.min(255, Math.max(0, x));
function splitTop(s) { const out = []; let d = 0, from = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')') d--; else if (s[i] === ',' && !d) { out.push(s.slice(from, i).trim()); from = i + 1; } } out.push(s.slice(from).trim()); return out; }
export function parseColor(text) {
  const s = text.trim().toLowerCase();
  let m;
  if (s === 'white') return { r: 255, g: 255, b: 255, a: 1 };
  if (s === 'black') return { r: 0, g: 0, b: 0, a: 1 };
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if ((m = s.match(/^#([0-9a-f]{3,8})$/))) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) throw new Error('colour ' + text);
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  if ((m = s.match(/^rgba?\((.*)\)$/))) {
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.length > 4 || p.some(Number.isNaN)) throw new Error('colour ' + text);
    return { r: p[0], g: p[1], b: p[2], a: p.length === 4 ? p[3] : 1 };
  }
  if ((m = s.match(/^color-mix\((.*)\)$/))) {
    const parts = splitTop(m[1]);
    if (parts.length !== 3 || !/^in\s+srgb$/.test(parts[0])) throw new Error('only color-mix(in srgb, a, b) is computed: ' + text);
    const side = (x) => { const k = x.match(/^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/s); return { c: parseColor(k[1]), p: k[2] == null ? null : Number(k[2]) }; };
    let A = side(parts[1]), B = side(parts[2]);
    if (A.p == null && B.p == null) A.p = B.p = 50; else if (A.p == null) A.p = 100 - B.p; else if (B.p == null) B.p = 100 - A.p;
    const sum = A.p + B.p, k = Math.min(sum, 100) / 100;
    const wa = (A.p / sum) * A.c.a, wb = (B.p / sum) * B.c.a, al = wa + wb;
    const ch = (n) => (al === 0 ? 0 : (A.c[n] * wa + B.c[n] * wb) / al);
    return { r: ch('r'), g: ch('g'), b: ch('b'), a: al * k };
  }
  throw new Error('cannot compute colour: ' + text);
}
const lin = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
export const luminance = (c) => 0.2126 * lin(clamp(c.r)) + 0.7152 * lin(clamp(c.g)) + 0.0722 * lin(clamp(c.b));
const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
export function contrast(fgText, bgText) {
  const bg = parseColor(bgText), fg0 = parseColor(fgText);
  const bgo = over(bg, { r: 255, g: 255, b: 255, a: 1 }), fg = over(fg0, bgo);
  const a = luminance(fg), b = luminance(bgo);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// the text-contrast rules of the Signal kit's tokens (job KIT-ROLES R7). [foreground token, background token, minimum ratio]
export const PAIRS = [
  ['--ink', '--surface', 4.5], ['--ink', '--surface-2', 4.5],
  ['--ink-2', '--surface', 4.5], ['--ink-2', '--surface-2', 4.5],
  ['--muted', '--surface', 4.5], ['--muted', '--surface-2', 4.5],
  ['--on-deep', '--deep', 4.5], ['--on-deep-2', '--deep', 4.5],
  ['--acc-ink', '--acc', 4.5], ['--acc-text', '--surface', 4.5],
  ['--acc-on-deep', '--deep', 3],
];
// ---------------------------------------------------------------- scoped rules of a bridge (job LOOKS-FIX)
// A bridge may hold, besides its one plain :root block, rules scoped under :root[data-look]: they give a place of the page its own roles
// (text over a photo, the logo tile) or switch a piece of the page by look. scopedRules() returns them as { sels, decls } with the
// ":root[data-look]" prefix of each selector removed; scopedCss() returns them for the page's CSS, minified.
const SCOPE = ':root[data-look]';
export function scopedRules(bridgeCss) {
  return rules(bridgeCss).filter((r) => r.sels.every((s) => s.startsWith(SCOPE)))
    .map((r) => ({ sels: r.sels.map((s) => s.slice(SCOPE.length).trim()), decls: declarations(r.body) }));
}
export function scopedCss(bridgeCss) {
  return rules(bridgeCss).filter((r) => r.sels.every((s) => s.startsWith(SCOPE)))
    .map((r) => r.sels.map((s) => s.replace(/\s+/g, ' ')).join(',') + '{' + declarations(r.body).map(([k, v]) => k + ':' + v.replace(/\s*,\s*/g, ',')).join(';') + '}').join('');
}
// the flat map as it stands inside a place of the page: the plain map with the scoped rules of each selector in the chain on top, outermost first
export function placeMap(m, scoped, chain) {
  const out = new Map(m);
  for (const sel of chain) for (const r of scoped) if (r.sels.includes(sel)) for (const [k, v] of r.decls) out.set(k, v);
  return out;
}

// text over a photo (job LOOKS-FIX R1). Places of the kit that paint text straight over a photo, in the page's own CSS: the header over
// the hero photo, the hero and page hero, three-ways, the closing-cta photo, the partner strip. Under such text the page paints the photo
// darkened by a scrim whose darkest colour is SCRIM (site.css's own rgba(12, 14, 16)) or the place's --deep. The text tokens must hold
// 4.5:1 on both. The logo is the pack's light wordmark file (white, LOGO_INK) on its tile (--deep of ".hd .hd-mark"): 3:1.
export const PHOTO_PLACES = ['.hd', '#hero.hb', '#three-ways', '.cc-ph', '.pt'];
export const SCRIM = '#0c0e10';
export const LOGO_INK = '#ffffff';
export const PHOTO_TEXT = [['--on-deep', 4.5], ['--on-deep-2', 4.5], ['--acc-on-deep', 4.5]];
export const LOGO_MARK = ['.hd', '.hd .hd-mark'];
// the map of the areas section: an image on a light ground (site.css #areas.ar background #dfe0dc, pin labels haloed #fffdf8); its --ink is 4.5:1 on both
export const MAP_PLACE = '#areas.ar .ar-stage';
export const MAP_GROUNDS = ['#dfe0dc', '#fffdf8'];

// check one flat map (kit look): every declared property resolves, and every pair holds. scoped = scopedRules() of the kit's bridge
// (none: the places read the plain map). Returns { unresolved: [msg], failures: [{pair, ratio, min}], ratios: [...] }
export function checkLook(m, scoped = []) {
  const unresolved = [], failures = [], ratios = [];
  for (const k of m.keys()) { try { resolve(m, k); } catch (e) { if (e instanceof Unresolved) unresolved.push(k + ': ' + e.message); else throw e; } }
  for (const [fg, bg, min] of PAIRS) {
    let ratio;
    try { ratio = contrast(resolve(m, fg), resolve(m, bg)); } catch (e) { unresolved.push(fg + ' on ' + bg + ': ' + e.message); continue; }
    const rec = { pair: fg + ' on ' + bg, ratio: Math.round(ratio * 100) / 100, min };
    ratios.push(rec);
    if (ratio < min) failures.push(rec);
  }
  const seen = new Set();
  const add = (pair, ratio, min) => {
    const rec = { pair, ratio: Math.round(ratio * 100) / 100, min };
    ratios.push(rec);
    if (ratio < min && !seen.has(pair + '|' + rec.ratio)) { seen.add(pair + '|' + rec.ratio); failures.push(rec); }
  };
  for (const sel of PHOTO_PLACES) {
    const p = placeMap(m, scoped, [sel]);
    for (const [fg, min] of PHOTO_TEXT) for (const [label, bg] of [['the photo scrim', () => SCRIM], ['--deep of a place over a photo', () => resolve(p, '--deep')]]) {
      try { add(fg + ' on ' + label, contrast(resolve(p, fg), bg()), min); } catch (e) { if (e instanceof Unresolved) unresolved.push(fg + ' in ' + sel + ': ' + e.message); else throw e; }
    }
  }
  try { const mp = placeMap(m, scoped, [MAP_PLACE]); for (const g of MAP_GROUNDS) add('--ink on the map photo ' + g + ' (pin labels)', contrast(resolve(mp, '--ink'), g), 4.5); } catch (e) { if (e instanceof Unresolved) unresolved.push('map ink: ' + e.message); else throw e; }
  try { const tile = placeMap(m, scoped, LOGO_MARK); add('the logo on its tile', contrast(LOGO_INK, resolve(tile, '--deep')), 3); } catch (e) { if (e instanceof Unresolved) unresolved.push('logo tile: ' + e.message); else throw e; }
  return { unresolved, failures, ratios };
}
