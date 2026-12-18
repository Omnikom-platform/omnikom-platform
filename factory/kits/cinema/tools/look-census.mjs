// The look census (job CINEMA-WEARS R1). Reads the kit's sheet and sources, writes nothing.
//   node factory/kits/cinema/tools/look-census.mjs        prints the tables
// Every colour literal (hex, rgb(), rgba()) that is not read through a token, sorted:
//   (a) a token's own colour: the same r, g, b as a solid token (any alpha), or exactly a translucent token (--line, --line-dark)
//   (b) pure black, or pure white with alpha below 1 (scrims, shadows and highlights that stay what they are in every look), or fully transparent
//   (c) other
// (b) wins over (a) for translucent white: a translucent white scrim over a photo must not follow a palette. Solid white is (a): the white token.
// Not counted: the token block (the first :root rule), a colour inside var() fallbacks is counted like any other, a url() and a quoted string are blanked first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../../../looks/lib/look.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HEX = /(?<![\w&%#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![\w-])/gi;
const FUNC = /rgba?\([^)]*\)/gi;
const blank = (v) => v.replace(/url\([^)]*\)/gi, 'url()').replace(/"[^"]*"|'[^']*'/g, '""');

const fmtA = (a) => String(Math.round(a * 10000) / 10000);
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
export function canonOf(text) {
  let c;
  try { c = L.parseColor(text); } catch { return { canon: L.normalise(text), color: null }; }
  const canon = c.a >= 0.99995 ? '#' + hex2(c.r) + hex2(c.g) + hex2(c.b) : 'rgba(' + [c.r, c.g, c.b].map(Math.round).join(',') + ',' + fmtA(c.a) + ')';
  return { canon, color: c };
}

// the colour tokens: the declarations of the first :root rule whose value is a colour
export function tokensOf(css) {
  const r = L.rules(css).find((x) => x.sels.length === 1 && x.sels[0] === ':root');
  const out = new Map();
  for (const [k, v] of L.declarations(r.body)) { if (!k.startsWith('--')) continue; try { out.set(k, L.parseColor(v)); } catch { /* not a colour */ } }
  return out;
}

const same = (x, y) => Math.round(x.r) === Math.round(y.r) && Math.round(x.g) === Math.round(y.g) && Math.round(x.b) === Math.round(y.b);
// { canon, group, token?, replacement? }: replacement is what the recipe path writes in place of a group (a) literal
export function classify(text, tokens) {
  const { canon, color } = canonOf(text);
  if (!color) return { canon, group: 'c' };
  const black = color.r === 0 && color.g === 0 && color.b === 0, white = color.r === 255 && color.g === 255 && color.b === 255;
  if (black || color.a < 0.0005 || (white && color.a < 0.99995)) return { canon, group: 'b' };   // fully transparent: a colour in name only, it paints nothing
  let hit = null;
  for (const [k, t] of tokens) if (same(t, color) && Math.abs(t.a - color.a) < 0.0005) { hit = k; break; }
  if (hit) return { canon, group: 'a', token: hit, replacement: 'var(' + hit + ')' };
  for (const [k, t] of tokens) if (t.a >= 0.99995 && same(t, color)) {
    const pct = Math.round(color.a * 10000) / 100;
    return { canon, group: 'a', token: k, replacement: color.a >= 0.99995 ? 'var(' + k + ')' : 'color-mix(in srgb,var(' + k + ') ' + pct + '%,transparent)' };
  }
  return { canon, group: 'c' };
}

// every rule of a sheet with its selector and body, at-rules entered; the selector is the rule's own prelude
export function* walkRules(css) {
  const s = L.stripComments(css);
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf('{', i);
    if (open < 0) break;
    let depth = 0, j = open;
    for (; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) break; }
    const prelude = s.slice(i, open).trim(), body = s.slice(open + 1, j);
    if (prelude.startsWith('@')) { if (/^@(media|supports|layer|container)\b/.test(prelude)) yield* walkRules(body); }
    else yield { sel: prelude.replace(/\s+/g, ' '), body };
    i = j + 1;
  }
}
export const literalsIn = (value) => { const v = blank(value); return [...(v.match(HEX) || []), ...(v.match(FUNC) || [])]; };

export function censusCss(css) {
  const tokens = tokensOf(css), map = new Map(), other = { radius: 0, shadow: 0, fontFamily: 0, fontShorthand: 0 }, otherValues = { radius: {}, shadow: {}, fontFamily: {} };
  let first = true;
  for (const r of walkRules(css)) {
    if (first && r.sel === ':root') { first = false; continue; }
    for (const [k, v] of L.declarations(r.body)) {
      if (/^border(-[a-z]+){0,2}-radius$/.test(k)) { other.radius++; otherValues.radius[v] = (otherValues.radius[v] || 0) + 1; }
      else if (k === 'box-shadow') { other.shadow++; otherValues.shadow[v] = (otherValues.shadow[v] || 0) + 1; }
      else if (k === 'font-family') { other.fontFamily++; otherValues.fontFamily[v] = (otherValues.fontFamily[v] || 0) + 1; }
      else if (k === 'font') other.fontShorthand++;
      for (const lit of literalsIn(v)) {
        const c = classify(lit, tokens), e = map.get(c.canon) || { ...c, count: 0, sel: r.sel, prop: k, written: new Set() };
        e.count++; e.written.add(lit); map.set(c.canon, e);
      }
    }
  }
  const literals = [...map.values()].map((e) => ({ ...e, written: [...e.written] })).sort((x, y) => x.group.localeCompare(y.group) || y.count - x.count || x.canon.localeCompare(y.canon));
  return { tokens, literals, total: literals.reduce((s, l) => s + l.count, 0), other, otherValues };
}

// colour literals in a script or in the markup a script writes: one row per literal with its line (a template line is read as text)
export function censusSource(text, file, tokens) {
  const out = [];
  text.split('\n').forEach((ln, i) => {
    for (const lit of [...(ln.match(HEX) || []), ...(ln.match(FUNC) || [])]) { const c = classify(lit, tokens); out.push({ file, line: i + 1, lit, ...c, text: ln.trim().slice(0, 110) }); }
  });
  return out;
}

export const SOURCE_FILES = ['build.mjs', 'lib.mjs', 'seo-pages.mjs', 'src/app.js'];

// the rewrite table: canonical literal -> what the recipe path writes, for every group (a) literal of the sheet and of the sources (look-literals.json)
export function buildTable() {
  const c = censusCss(fs.readFileSync(path.join(KIT, 'src/style.css'), 'utf8')), t = {};
  for (const l of c.literals) if (l.group === 'a') t[l.canon] = l.replacement;
  for (const f of SOURCE_FILES) for (const r of censusSource(fs.readFileSync(path.join(KIT, f), 'utf8'), f, c.tokens)) if (r.group === 'a') t[r.canon] = r.replacement;
  return Object.fromEntries(Object.entries(t).sort(([a], [b]) => a.localeCompare(b)));
}

function main() {
  if (process.argv.includes('--table')) { console.log(JSON.stringify(buildTable(), null, 2)); return; }
  const css = fs.readFileSync(path.join(KIT, 'src/style.css'), 'utf8'), c = censusCss(css);
  const g = (x) => c.literals.filter((l) => l.group === x);
  const sum = (a) => a.reduce((s, l) => s + l.count, 0);
  const row = (l) => '| ' + l.canon + ' | ' + l.count + ' | ' + l.sel.slice(0, 60) + ' | ' + (l.token ? l.token : '') + ' |';
  const out = ['# look census of src/style.css', '', 'colour tokens: ' + [...c.tokens.keys()].join(' '), 'literals: ' + c.total + ' uses, ' + c.literals.length + ' distinct; (a) ' + sum(g('a')) + ' uses / ' + g('a').length + ' distinct; (b) ' + sum(g('b')) + ' / ' + g('b').length + '; (c) ' + sum(g('c')) + ' / ' + g('c').length, ''];
  for (const [id, name] of [['a', "(a) a token's own colour"], ['b', '(b) pure black / translucent white'], ['c', '(c) other']]) { out.push('## ' + name, '| literal | uses | one selector | token |', '|---|---|---|---|', ...g(id).map(row), ''); }
  out.push('## not changed: radius ' + c.other.radius + ', box-shadow ' + c.other.shadow + ', font-family ' + c.other.fontFamily + ', font shorthand ' + c.other.fontShorthand, '');
  for (const k of ['radius', 'shadow', 'fontFamily']) out.push('### ' + k + ' values', ...Object.entries(c.otherValues[k]).sort((a, b) => b[1] - a[1]).map(([v, n]) => '- ' + n + ' x ' + v.slice(0, 100)), '');
  out.push('# colour literals in the markup the kit writes and in app.js');
  for (const f of SOURCE_FILES) {
    const rows = censusSource(fs.readFileSync(path.join(KIT, f), 'utf8'), f, c.tokens);
    out.push('## ' + f + ': ' + rows.length + ' literal(s)', ...rows.map((r) => '- ' + r.line + ' ' + r.lit + ' [' + r.group + (r.token ? ' ' + r.token : '') + '] ' + r.text));
    out.push('');
  }
  console.log(out.join('\n'));
}
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) main();
