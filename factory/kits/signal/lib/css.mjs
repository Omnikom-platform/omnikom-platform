// In-house CSS splitter for the build (no PurgeCSS, no dependency). The site stylesheet is parsed into flat "units" (one style rule,
// one @font-face, one @keyframes; rules inside @media / @container / @supports keep their wrapper chain), so a page can be given
// exactly the units it needs, in the original source order (the cascade is unchanged).
//   parse(css)                 -> units [{ i, start, end, kind, wrap: ['@media ...'], text, sel }]
//   emit(units, set)           -> css text of the units whose index is in `set`, wrappers re-opened and shared between neighbours
//   relax(selectorList, safe)  -> selectors with dynamic parts removed (hover, focus, JS-toggled classes and attributes, pseudo-elements),
//                                 to ask "is there an element this rule could ever apply to?"
//   ranges(set) / unranges(s)  -> "0-12,15,19-44" strings for the committed usage manifest
import crypto from 'node:crypto';

const WRAPPERS = new Set(['media', 'supports', 'container', 'layer', 'scope', 'document']);
const WHOLE = new Set(['font-face', 'keyframes', '-webkit-keyframes', 'property', 'page', 'counter-style', 'font-feature-values']);

export const hash = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 10);

// index of the character that ends the prelude (a `{` or `;` or `}` outside strings and parentheses), starting at i
function endOfPrelude(s, i) {
  let paren = 0, q = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') paren++;
    else if (c === ')' || c === ']') paren--;
    else if (!paren && (c === '{' || c === ';' || c === '}')) return i;
  }
  return s.length;
}
// index just after the `}` that closes the block opened at s[i] === '{'
function endOfBlock(s, i) {
  let depth = 0, q = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  throw new Error('css: unclosed block');
}

export function parse(css) {
  const units = [];
  (function block(from, to, wrap) {
    let i = from;
    while (i < to) {
      while (i < to && /\s/.test(css[i])) i++;
      if (i >= to) break;
      const start = i, p = endOfPrelude(css, i);
      if (p >= to || css[p] === '}') { if (p > i && css[p] !== '}') throw new Error(`css: stray text at ${i}`); break; }
      const prelude = css.slice(i, p).trim();
      if (css[p] === ';') { units.push({ i: units.length, start, end: p + 1, kind: 'other', wrap, text: css.slice(start, p + 1), sel: '' }); i = p + 1; continue; }
      const end = endOfBlock(css, p);
      if (prelude.startsWith('@')) {
        const name = prelude.slice(1).match(/^[\w-]+/)[0].toLowerCase();
        if (WRAPPERS.has(name)) { block(p + 1, end - 1, [...wrap, prelude]); i = end; continue; }
        units.push({ i: units.length, start, end, kind: WHOLE.has(name) ? name.replace('-webkit-', '') : 'other', wrap, text: css.slice(start, end), sel: '' });
      } else units.push({ i: units.length, start, end, kind: 'rule', wrap, text: css.slice(start, end), sel: prelude });
      i = end;
    }
  })(0, css.length, []);
  return units;
}

export function emit(units, set) {
  let out = '', open = [];
  for (const u of units) {
    if (!set.has(u.i)) continue;
    let k = 0;
    while (k < open.length && k < u.wrap.length && open[k] === u.wrap[k]) k++;
    out += '}'.repeat(open.length - k);
    for (let j = k; j < u.wrap.length; j++) out += `${u.wrap[j]}{`;
    open = u.wrap;
    out += u.text;
  }
  return out + '}'.repeat(open.length);
}

export const ranges = (set) => {
  const a = [...set].sort((x, y) => x - y), out = [];
  for (let i = 0; i < a.length;) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}-${a[j]}` : `${a[i]}`); i = j + 1; }
  return out.join(',');
};
export const unranges = (s) => new Set(s ? s.split(',').flatMap((r) => { const [a, b = a] = r.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, k) => a + k); }) : []);

// split a selector list at top-level commas
export function splitList(sel) {
  const out = []; let depth = 0, q = null, from = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && !depth) { out.push(sel.slice(from, i).trim()); from = i + 1; }
  }
  out.push(sel.slice(from).trim());
  return out.filter(Boolean);
}

// Pseudo-classes that depend on user state (they cannot be matched by a static look at the page) and pseudo-elements.
const STATE_PSEUDO = /:(?:hover|focus|focus-visible|focus-within|active|target|target-within|visited|link|any-link|checked|disabled|enabled|invalid|valid|user-invalid|user-valid|placeholder-shown|read-only|read-write|required|optional|indeterminate|default|in-range|out-of-range|fullscreen|open|popover-open|autofill|-webkit-autofill|empty)(?![\w-])/gi;
const PSEUDO_EL = /::?(?:before|after|first-line|first-letter)(?![\w-])|::[\w-]+(?:\([^)]*\))?/gi;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

// `safe` = { classes:Set, prefixes:[...], attrs:Set } collected from our scripts (what they add, remove, toggle, set).
// the parts of one complex selector split at top-level combinators: ['.a', ' ', '.b', '>', '.c']
function partsOf(s) {
  const out = []; let cur = '', depth = 0, q = null, comb = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\') cur += s[++i]; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (!depth && /[\s>+~]/.test(c)) {
      if (cur) { out.push(cur); cur = ''; comb = ''; }
      if (c === '>' || c === '+' || c === '~') comb = c; else if (!comb) comb = ' ';
      continue;
    }
    if (comb && !cur) { out.push(comb); comb = ''; }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

export function relax(sel, safe) {
  const clsRe = (name) => safe.classes.has(name) || safe.prefixes.some((p) => name.startsWith(p));
  const out = [];
  for (const alt of splitList(sel)) {
    const parts = partsOf(alt).map((c) => {
      if (/^[>+~ ]$/.test(c)) return c;
      let s = c.replace(PSEUDO_EL, '').replace(STATE_PSEUDO, '');
      s = s.replace(/\.((?:\\.|[\w-])+)/g, (m, n) => (clsRe(n.replace(/\\/g, '')) ? '' : m));
      s = s.replace(/\[\s*([\w-]+)\s*(?:[~|^$*]?=\s*(?:"[^"]*"|'[^']*'|[^\]\s]+)\s*(?:[is])?)?\s*\]/g, (m, a) => (safe.attrs.has(a.toLowerCase()) ? '' : m));
      for (let n = 0; n < 4; n++) s = s.replace(/:(?:not|is|where|has)\(\s*\)/g, '');
      return s || '*';
    });
    out.push(parts.map((p) => (p === ' ' ? ' ' : p)).join('').trim() || '*');
  }
  return out;
}

// selector with pseudo-elements removed only (user-state pseudo-classes stay): "does this rule style an element as it stands now?"
export const plainSelectors = (sel) => splitList(sel).map((s) => s.replace(PSEUDO_EL, '').trim() || '*');

// What our scripts WRITE (so a rule that needs it cannot be judged by the page as served): classes added / removed / toggled / assigned
// or written inside markup strings, and attributes set or removed. Reading a class (querySelector('.x')) does not count.
export function safelistFrom(...sources) {
  const classes = new Set(), prefixes = ['is-', 'has-'], attrs = new Set(['hidden', 'inert', 'open', 'disabled', 'checked', 'selected', 'tabindex', 'readonly', 'required']);
  const addTokens = (str) => { for (const t of str.match(/[A-Za-z][\w-]*-?/g) || []) { if (t.endsWith('-')) prefixes.push(t); else classes.add(t); } };
  const strings = /(['"`])((?:\\.|(?!\1).)*)\1/g;
  for (const src of sources) {
    for (const m of src.matchAll(/classList\.(?:add|remove|toggle|replace)\(([^)]*)\)/g)) for (const s of m[1].matchAll(strings)) addTokens(s[2]);
    for (const m of src.matchAll(/className\s*=\s*([^;\n]+)/g)) for (const s of m[1].matchAll(strings)) addTokens(s[2]);
    for (const m of src.matchAll(/class=\\?"([^"\\]*)\\?"/g)) addTokens(m[1]);
    for (const m of src.matchAll(/(?:setAttribute|removeAttribute)\(\s*'([\w-]+)'/g)) attrs.add(m[1].toLowerCase());
    for (const m of src.matchAll(/\.dataset\.(\w+)/g)) attrs.add('data-' + m[1].replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));
    for (const m of src.matchAll(/\.(hidden|inert|open|disabled|checked|tabIndex)\s*=[^=]/g)) attrs.add(m[1].toLowerCase());
  }
  return { classes, prefixes: [...new Set(prefixes)], attrs };
}

// hash of the markup sources a usage manifest was measured on (partials, inner-page templates, wizard markup)
export function markupHash(fs, path, root) {
  const parts = [];
  for (const d of ['src/v4/partials', 'src/pages']) for (const f of fs.readdirSync(path.join(root, d)).sort()) if (f.endsWith('.html')) parts.push(f, fs.readFileSync(path.join(root, d, f), 'utf8'));
  parts.push(fs.readFileSync(path.join(root, 'lib/wizards.mjs'), 'utf8'));
  return hash(parts.join('\u0000'));
}
