// Reads a client's brand colours from their own site, with no AI: offline over a folder of .html/.css/.svg files (readBrand),
// or live over one page and its sheets (fetchSite, then readBrand over the saved folder). Colours are weighed by where they sit
// (a button, a link, a header, a logo count more than a border), near-greys are dropped, near-equal colours merge.
// Output is the input to derivePalette({ brand }) in derive.mjs.
import fs from 'node:fs';
import path from 'node:path';
import * as L from './look.mjs';
import { hexToOklch } from './derive.mjs';
import { readImage } from './palette-fills.mjs';

// ---------------------------------------------------------------- the rules (every number is a choice, written once)
const MIN_CHROMA = 0.04;          // under this a colour is a grey
const MAX_LIGHT = 0.96, MIN_LIGHT = 0.14;   // above: near-white, below: near-black
const MERGE_DIST = 0.03;          // OKLab distance under which two colours are one
const MIN_ALPHA = 0.3;            // a fainter colour is an overlay, not a colour of the brand
const TOP = 5;
// a chromatic colour of a picture must cover this share of it to be a candidate. A photo (a plant at 0.10%, a portrait's backdrop at 1.20%) is not the brand; a button, a band or a logo fill is more.
// The design farm's floors (tools/palette.py fills() 0.1%, extract() 0.2%) let both photo colours through, so this one is measured: the signal baseline home
// screen gives #101844 at 4.98% and #f0b43c at 3.52%; 2% is the geometric middle of 1.20% and 3.52%.
export const IMAGE_MIN_SHARE = 0.02;
const NO_IMAGE_COLOUR = 'no brand colour found in the picture: only greys, white, black and colours under ' + IMAGE_MIN_SHARE * 100 + '% of it';
const W_BIG = 3, W_TEXT = 2, W_PLAIN = 1;
const NIGHT_BELOW = 0.45;         // OKLab lightness of the body background under which the ground is night
const MAX_FILE = 5 * 1024 * 1024; // a file bigger than this is not read

// ---------------------------------------------------------------- colours
const NAMED = {
  red: '#ff0000', orange: '#ffa500', yellow: '#ffff00', green: '#008000', blue: '#0000ff', purple: '#800080', pink: '#ffc0cb', teal: '#008080',
  navy: '#000080', maroon: '#800000', gold: '#ffd700', crimson: '#dc143c', coral: '#ff7f50', tomato: '#ff6347', olive: '#808000', lime: '#00ff00',
  cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', indigo: '#4b0082', violet: '#ee82ee', brown: '#a52a2a', salmon: '#fa8072',
  turquoise: '#40e0d0', skyblue: '#87ceeb', royalblue: '#4169e1', steelblue: '#4682b4', firebrick: '#b22222', darkred: '#8b0000', darkgreen: '#006400',
  darkblue: '#00008b', forestgreen: '#228b22', seagreen: '#2e8b57', orangered: '#ff4500', darkorange: '#ff8c00', hotpink: '#ff69b4', deeppink: '#ff1493',
  slateblue: '#6a5acd', dodgerblue: '#1e90ff', cornflowerblue: '#6495ed', goldenrod: '#daa520', chocolate: '#d2691e', orchid: '#da70d6', plum: '#dda0dd',
  khaki: '#f0e68c', sienna: '#a0522d', tan: '#d2b48c', limegreen: '#32cd32', springgreen: '#00ff7f', mediumseagreen: '#3cb371', darkcyan: '#008b8b',
  darkviolet: '#9400d3', blueviolet: '#8a2be2', mediumpurple: '#9370db', rebeccapurple: '#663399', midnightblue: '#191970', cadetblue: '#5f9ea0',
};
const hex2 = (n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
const toHex = (c) => '#' + hex2(c.r) + hex2(c.g) + hex2(c.b);
function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: 255 * f(0), g: 255 * f(8), b: 255 * f(4) };
}
const num = (t, pct) => { const x = parseFloat(t); return /%$/.test(t) ? x * pct / 100 : x; };
// every colour literal of a value: [{ r, g, b, a }]. url(...) and quoted text are not read.
export function colourLiterals(value) {
  const v = value.replace(/url\([^)]*\)/gi, ' ').replace(/"[^"]*"|'[^']*'/g, ' ').toLowerCase(), out = [];
  const re = /#[0-9a-f]{3,8}(?![0-9a-z_-])|\b(rgba?|hsla?)\(([^()]*)\)|(?<![\w#.-])[a-z]+(?![\w(-])/g;
  let m;
  while ((m = re.exec(v))) {
    const t = m[0];
    if (t[0] === '#') { if ([3, 4, 6, 8].includes(t.length - 1)) { try { out.push(L.parseColor(t)); } catch { /* not a colour */ } } continue; }
    if (m[1]) {
      const p = m[2].split(/[\s,/]+/).filter(Boolean);
      if (p.length < 3 || p.length > 4) continue;
      const a = p.length === 4 ? Math.min(1, num(p[3], 1)) : 1;
      if (m[1].startsWith('rgb')) { const c = [num(p[0], 255), num(p[1], 255), num(p[2], 255)]; if (c.some(Number.isNaN)) continue; out.push({ r: c[0], g: c[1], b: c[2], a }); }
      else { const hh = parseFloat(p[0]), s = num(p[1], 1), l = num(p[2], 1); if ([hh, s, l].some(Number.isNaN)) continue; out.push({ ...hsl(hh, /%$/.test(p[1]) ? s : s * 100 > 1 ? s / 100 : s, /%$/.test(p[2]) ? l : l * 100 > 1 ? l / 100 : l), a }); }
      continue;
    }
    if (NAMED[t]) out.push({ ...L.parseColor(NAMED[t]) });
    else if (t === 'white' || t === 'black') out.push(L.parseColor(t));
  }
  return out;
}
const dist = (a, b) => { const x = hexToOklabCached(a), y = hexToOklabCached(b); return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b); };
const labCache = new Map();
function hexToOklabCached(hex) {
  let v = labCache.get(hex);
  if (!v) { const c = hexToOklch(hex); v = { L: c.L, a: c.C * Math.cos(c.h * Math.PI / 180), b: c.C * Math.sin(c.h * Math.PI / 180) }; labCache.set(hex, v); }
  return v;
}

// ---------------------------------------------------------------- css
// every rule of a sheet, the bodies of @media/@supports/@layer/@container included: [{ sels, decls, dark }]. A rule inside prefers-color-scheme: dark is marked.
export function cssRules(css, dark = false, out = []) {
  const s = L.stripComments(css);
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf('{', i);
    if (open < 0) break;
    let depth = 0, j = open;
    for (; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) break; }
    const close = depth === 0 ? j : s.length;
    const prelude = s.slice(i, open).replace(/^[\s\S]*[;}]/, '').trim();
    if (prelude.startsWith('@')) {
      const name = (prelude.match(/^@([\w-]+)/) || [])[1];
      if (['media', 'supports', 'layer', 'container', 'document'].includes(name)) cssRules(s.slice(open + 1, close), dark || /prefers-color-scheme\s*:\s*dark/i.test(prelude), out);
    } else {
      out.push({ sels: splitTop(prelude).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean), decls: L.declarations(s.slice(open + 1, close)), dark });
    }
    i = close + 1;
  }
  return out;
}
function splitTop(s) { const out = []; let d = 0, from = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (c === ',' && !d) { out.push(s.slice(from, i)); from = i + 1; } } out.push(s.slice(from)); return out; }

// var(--x, fallback) replaced by what --x is declared as (chains followed, 10 deep at most)
function resolveVars(value, vars, depth = 0) {
  let out = '', i = 0;
  for (;;) {
    const at = value.indexOf('var(', i);
    if (at < 0) return out + value.slice(i);
    let d = 0, j = at + 3;
    for (; j < value.length; j++) { if (value[j] === '(') d++; else if (value[j] === ')' && --d === 0) break; }
    const inner = value.slice(at + 4, j), parts = splitTop(inner), name = parts[0].trim(), fb = parts.slice(1).join(',').trim();
    let rep = '';
    if (depth < 10) { const got = vars.get(name); rep = resolveVars(got != null ? got : fb, vars, depth + 1); }
    out += value.slice(i, at) + rep;
    i = j + 1;
  }
}

// ---------------------------------------------------------------- where a colour sits
const BTN_TOKEN = /^(btn|button|cta)/, BIG_TAGS = new Set(['a', 'button', 'header', 'nav']), BIG_WORDS = new Set(['header', 'nav', 'navbar', 'navigation', 'topbar']);
const nameTokens = (name) => name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[-_]+/).filter(Boolean);
const compounds = (sel) => sel.split(/[\s>+~]+/).filter(Boolean);
function classTokens(comp) {
  const t = [];
  for (const m of comp.matchAll(/[.#]([\w-]+)/g)) t.push(...nameTokens(m[1]));
  for (const m of comp.matchAll(/\[(?:class|id)[*^$~|]?=["']?([^"'\]]*)/g)) t.push(...nameTokens(m[1].replace(/\s+/g, '-')));
  return t;
}
const tagOf = (comp) => (comp.match(/^[a-zA-Z][a-zA-Z0-9]*/) || [''])[0].toLowerCase();
const isBig = (sel) => compounds(sel).some((c) => BIG_TAGS.has(tagOf(c)) || /\[type=["']?(submit|button)/i.test(c) || classTokens(c).some((t) => BTN_TOKEN.test(t) || BIG_WORDS.has(t)));
const isTextual = (sel) => compounds(sel).some((c) => /^(a|h[1-6])$/.test(tagOf(c)) || classTokens(c).some((t) => ['link', 'heading', 'headline'].includes(t)));
const isLogoSel = (sel) => /logo/i.test(sel);
const COLOUR_PROP = /^(color|background|background-color|background-image|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|fill|stroke|stop-color|box-shadow|text-shadow|text-decoration(-color)?|accent-color|caret-color|column-rule-color)$/;
function weigh(prop, sel, logo) {
  if (/^(fill|stroke|stop-color)$/.test(prop) && (logo || isLogoSel(sel))) return W_BIG;
  if (/^background/.test(prop) && isBig(sel)) return W_BIG;
  if (prop === 'color' && isTextual(sel)) return W_TEXT;
  return W_PLAIN;
}

// ---------------------------------------------------------------- reading a folder
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (e.name === 'node_modules' || e.name === '.git') continue;   // a Dirent is the link itself, not its target: a link (a media folder) is neither a file nor a directory here, so it is never followed
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile() && /\.(html?|css|svg)$/i.test(e.name) && fs.statSync(p).size <= MAX_FILE) yield p;
  }
}
const ATTR = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const attrsOf = (s) => { const o = {}; for (const m of s.matchAll(ATTR)) o[m[1].toLowerCase()] = m[2] ?? m[3]; return o; };
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'path', 'circle', 'rect', 'line', 'polygon', 'polyline', 'ellipse', 'stop', 'use', 'source']);

// the facts of one file: decls [{ prop, value, sel, logo, dark }] (customs only fill vars), vars [name, value, root, dark]
function readFile(file) {
  const text = fs.readFileSync(file, 'utf8'), ext = path.extname(file).toLowerCase(), base = path.basename(file);
  const decls = [], vars = [], rootAttrs = { html: {}, body: {} };
  const addRule = (r) => {
    for (const [prop, value] of r.decls) {
      const p = prop.toLowerCase();
      if (p.startsWith('--')) vars.push({ name: prop, value, sels: r.sels, dark: r.dark });
      else decls.push({ prop: p, value, sels: r.sels, logo: false, dark: r.dark });
    }
  };
  if (ext === '.css') { for (const r of cssRules(text)) addRule(r); return { decls, vars, rootAttrs }; }
  let html = text.replace(/<!--[\s\S]*?-->/g, ' ');
  html = html.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_, css) => { for (const r of cssRules(css)) addRule(r); return ' '; });
  html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  const recent = [], stack = []; let inSvg = 0;
  const fileLogo = ext === '.svg' && /logo/i.test(file.replace(/\\/g, '/'));
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w:-]*)\b([^>]*)>/g)) {
    const closing = m[1] === '/', name = m[2].toLowerCase(), raw = m[3], selfClose = /\/\s*$/.test(raw) || VOID.has(name);
    if (closing) { if (inSvg) { while (stack.length && stack[stack.length - 1].name !== name) stack.pop(); stack.pop(); if (name === 'svg') inSvg--; } continue; }
    const at = attrsOf(raw);
    if (name === 'html' || name === 'body') rootAttrs[name] = at;
    const id = at.id ? '#' + at.id : '', cls = at.class ? '.' + at.class.trim().split(/\s+/).join('.') : '';
    let logo = fileLogo || (stack.length ? stack[stack.length - 1].logo : false);
    if (name === 'svg' && !inSvg) logo = logo || /logo/i.test(raw) || /logo/i.test(recent.slice(-2).join(' '));
    else if (/logo/i.test(id + cls)) logo = true;
    if (inSvg || name === 'svg') {
      for (const k of ['fill', 'stroke', 'stop-color']) if (at[k] != null) decls.push({ prop: k, value: at[k], sels: [(ext === '.svg' ? base : 'svg') + ' ' + name + '[' + k + ']'], logo, dark: false });
    }
    if (at.style != null) for (const [prop, value] of L.declarations(at.style)) {
      if (prop.startsWith('--')) vars.push({ name: prop, value, sels: [], dark: false });
      else decls.push({ prop: prop.toLowerCase(), value, sels: [name + id + cls + '[style]'], logo, dark: false });
    }
    recent.push(name + ' ' + id + ' ' + cls + ' ' + (at['aria-label'] || '')); if (recent.length > 3) recent.shift();
    if (!selfClose && (inSvg || name === 'svg')) { stack.push({ name, logo }); if (name === 'svg') inSvg++; }
  }
  return { decls, vars, rootAttrs };
}

// does a :root / html / body selector with attribute tests select this page? -1: not such a selector; -2: it does not apply; otherwise the number of attribute tests (its specificity)
function rootSelector(sel, rootAttrs) {
  const m = sel.match(/^(:root|html|body)((?:\[[^\]]+\])*)$/);
  if (!m) return -1;
  const at = rootAttrs[m[1] === 'body' ? 'body' : 'html'];
  let n = 0;
  for (const t of m[2].matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)) { if (!(t[1] in at) || (t[2] != null && at[t[1]] !== t[2])) return -2; n++; }
  return n;
}

export function readBrand(dir) {
  const files = [...walk(dir)], read = files.map(readFile);
  // variables: a :root/html/body block that the page's own <html> and <body> attributes select wins (the more attribute tests, then the later one); any other
  // declaration counts only where no such block names the variable, the first one winning; the dark scheme is left out
  const rootAttrs = { html: {}, body: {} };
  for (const f of read) for (const k of ['html', 'body']) for (const [a, b] of Object.entries(f.rootAttrs[k])) if (!(a in rootAttrs[k])) rootAttrs[k][a] = b;
  const rootBest = new Map(), otherVars = new Map();
  for (const f of read) for (const v of f.vars) {
    if (v.dark) continue;
    const kinds = v.sels.map((s) => rootSelector(s, rootAttrs)), spec = Math.max(-1, ...kinds);
    if (spec >= 0) { const b = rootBest.get(v.name); if (!b || spec >= b.spec) rootBest.set(v.name, { spec, value: v.value }); }
    else if (!v.sels.length || kinds.includes(-1)) { if (!otherVars.has(v.name)) otherVars.set(v.name, v.value); }
  }
  const vars = new Map([...otherVars, ...[...rootBest].map(([k, b]) => [k, b.value])]);
  const cands = new Map(), fonts = new Map();
  let groundHex = null;
  const add = (hex, w, sel) => {
    let c = cands.get(hex);
    if (!c) cands.set(hex, c = { hex, weight: 0, uses: 0, sels: new Map() });
    c.weight += w; c.uses += 1; c.sels.set(sel, (c.sels.get(sel) || 0) + w);
  };
  for (const f of read) for (const d of f.decls) {
    if (d.dark) continue;
    const value = resolveVars(d.value, vars).replace(/\s*!important\s*$/i, '');
    if (d.prop === 'font-family') {
      const seen = new Set();
      for (let n of splitTop(value)) {
        n = n.trim().replace(/^["']|["']$/g, '').trim();
        if (!n || /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|math|emoji|fangsong|inherit|initial|unset|-apple-system|blinkmacsystemfont)$/i.test(n) || /emoji/i.test(n) || seen.has(n.toLowerCase())) continue;
        seen.add(n.toLowerCase()); fonts.set(n, (fonts.get(n) || 0) + 1);
      }
      continue;
    }
    if (/^background(-color)?$/.test(d.prop) && d.sels.some((s) => /^(html|body|html body|html, body)$/.test(s))) {
      const first = colourLiterals(value)[0];
      if (first && first.a >= 0.5) groundHex = toHex(first);
    }
    if (!COLOUR_PROP.test(d.prop)) continue;
    const seen = new Set();
    for (const c of colourLiterals(value)) {
      if (c.a < MIN_ALPHA) continue;
      const hex = toHex(c);
      if (seen.has(hex)) continue;
      const o = hexToOklch(hex);
      if (o.C < MIN_CHROMA || o.L > MAX_LIGHT || o.L < MIN_LIGHT) continue;
      seen.add(hex);
      let best = -1, sel = d.sels[0];
      for (const s of d.sels) { const w = weigh(d.prop, s, d.logo); if (w > best) { best = w; sel = s; } }
      add(hex, best, sel);
    }
  }
  // merge near-equal colours: heaviest first, each joins the first group whose head is within MERGE_DIST
  const order = [...cands.values()].sort((a, b) => b.weight - a.weight || b.uses - a.uses || (a.hex < b.hex ? -1 : 1));
  const groups = [];
  for (const c of order) {
    const g = groups.find((x) => dist(x.hex, c.hex) < MERGE_DIST);
    if (!g) { groups.push({ hex: c.hex, weight: c.weight, uses: c.uses, sels: new Map(c.sels) }); continue; }
    g.weight += c.weight; g.uses += c.uses;
    for (const [s, w] of c.sels) g.sels.set(s, (g.sels.get(s) || 0) + w);
  }
  groups.sort((a, b) => b.weight - a.weight || b.uses - a.uses || (a.hex < b.hex ? -1 : 1));
  const all = groups.map((g) => ({ hex: g.hex, weight: g.weight, uses: g.uses, where: [...g.sels].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s) })), top = all.slice(0, TOP);
  const ground = groundHex && hexToOklch(groundHex).L < NIGHT_BELOW ? 'night' : 'paper';
  const fontList = [...fonts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([n]) => n);
  return { top, all, ground, fonts: fontList, files: files.length, note: top.length ? '' : 'no brand colour found: only greys, white and black (or nothing) in ' + files.length + ' file(s)' };
}

// ---------------------------------------------------------------- the picture read (a screenshot of the site, or a logo)
// the same candidate list from a PNG, by the design farm's method (palette-fills.mjs), merged with the folder read: a colour both reads found ranks first,
// then the colours only the css read found, then those only the picture found (by share). Every entry says which read found it: found = ['css'], ['image'] or both.
export function readImageBrand(file) {
  const r = readImage(file);
  const fills = r.fills.filter((f) => { const o = hexToOklch(f.hex); return f.share >= IMAGE_MIN_SHARE && o.C >= MIN_CHROMA && o.L <= MAX_LIGHT && o.L >= MIN_LIGHT; }).slice(0, TOP);
  return { fills, note: fills.length ? '' : NO_IMAGE_COLOUR, ground: r.dominant && hexToOklch(r.dominant).L < NIGHT_BELOW ? 'night' : 'paper' };
}
export function combineReads(css, image) {
  const out = (css ? css.top : []).map((c) => ({ ...c, found: ['css'] }));
  for (const f of image ? image.fills : []) {
    let hit = out.find((c) => c.found.includes('css') && dist(c.hex, f.hex) < MERGE_DIST);
    if (!hit && css) { const lower = css.all.find((c) => dist(c.hex, f.hex) < MERGE_DIST); if (lower) out.push(hit = { ...lower, found: ['css'] }); }   // a css colour below the top 5 that the picture found too
    if (hit) { hit.found = ['css', 'image']; hit.share = f.share; }
    else out.push({ hex: f.hex, weight: 0, uses: 0, where: ['image'], share: f.share, found: ['image'] });
  }
  const rank = (c) => (c.found.length === 2 ? 0 : c.found[0] === 'css' ? 1 : 2);
  out.sort((a, b) => rank(a) - rank(b) || b.weight - a.weight || (b.share || 0) - (a.share || 0) || (a.hex < b.hex ? -1 : 1));
  const top = out.slice(0, TOP);
  return { top, ground: css ? css.ground : image ? image.ground : 'paper', fonts: css ? css.fonts : [], note: top.length ? '' : css && css.note ? css.note : image && image.note ? image.note : '' };
}

// ---------------------------------------------------------------- live read
export class Blocked extends Error {
  constructor(status, host) { super('brand-read: BLOCKED ' + status + ' ' + host); this.status = status; this.host = host; }
}
export const USER_AGENT = 'brand-reader/1.0';
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com', 'use.typekit.net', 'p.typekit.net', 'use.fontawesome.com', 'kit.fontawesome.com']);
const MAX_FILES = 8, MAX_BYTES = 2 * 1024 * 1024, MAX_HOPS = 3;

// one page, its linked stylesheets and its svg logo (8 files at most, 2 MB each), saved under saveDir. GET only, no cookies, a gap between requests,
// a 429 or 403 throws Blocked and nothing is retried. Hosts: the page's own, and those of the stylesheets and logo the page itself links.
export async function fetchSite(url, saveDir, { gapMs = 1000, fetchImpl = fetch } = {}) {
  const start = new URL(url);
  if (!/^https?:$/.test(start.protocol)) throw new Error('brand-read: only http(s) addresses are read');
  const allowed = new Set([start.host]);
  let last = 0;
  const get = async (u0, hops = 0) => {
    const u = new URL(u0);
    if (!allowed.has(u.host)) throw new Error('brand-read: redirect or link to a host the page does not link: ' + u.host);
    const wait = last + gapMs - Date.now();
    if (last && wait > 0) await new Promise((r) => setTimeout(r, wait));
    const res = await fetchImpl(u.href, { method: 'GET', redirect: 'manual', headers: { 'user-agent': USER_AGENT, accept: 'text/html,text/css,image/svg+xml,*/*;q=0.5' } });
    last = Date.now();
    if (res.status === 429 || res.status === 403) { try { await res.body?.cancel(); } catch { /* closed */ } throw new Blocked(res.status, u.hostname); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      try { await res.body?.cancel(); } catch { /* closed */ }
      if (hops >= MAX_HOPS) throw new Error('brand-read: too many redirects');
      return get(new URL(res.headers.get('location'), u).href, hops + 1);   // the host check at the top of get() holds for a redirect too
    }
    if (res.status >= 400) { try { await res.body?.cancel(); } catch { /* closed */ } return { status: res.status, text: null }; }
    const chunks = []; let n = 0;
    for await (const ch of res.body) { chunks.push(ch); n += ch.length; if (n >= MAX_BYTES) { try { await res.body.cancel(); } catch { /* closed */ } break; } }
    return { status: res.status, text: Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8'), truncated: n > MAX_BYTES };
  };
  const page = await get(start.href);
  if (page.text == null) throw new Error('brand-read: the page answered ' + page.status);
  fs.mkdirSync(saveDir, { recursive: true });
  const files = [], skipped = [];
  fs.writeFileSync(path.join(saveDir, 'index.html'), page.text); files.push('index.html');
  const html = page.text.replace(/<!--[\s\S]*?-->/g, ' ');
  const abs = (h) => { try { const u = new URL(h, start); return /^https?:$/.test(u.protocol) && !FONT_HOSTS.has(u.hostname) ? u : null; } catch { return null; } };
  const sheets = [], seen = new Set();
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const a = attrsOf(m[0]);
    if (!/\bstylesheet\b/i.test(a.rel || '') || !a.href) continue;
    const u = abs(a.href);
    if (u && !seen.has(u.href)) { seen.add(u.href); sheets.push(u); }
  }
  let logo = null;
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const a = attrsOf(m[0]), src = a.src || '';
    if (/\.svg(\?|#|$)/i.test(src) && /logo/i.test(m[0])) { logo = abs(src); if (logo) break; }
  }
  const room = MAX_FILES - 1, picked = sheets.slice(0, logo ? room - 1 : room);
  for (const u of sheets.slice(picked.length)) skipped.push(u.href);
  for (const u of [...picked, ...(logo ? [logo] : [])]) allowed.add(u.host);
  let n = 0;
  for (const u of [...picked, ...(logo ? [logo] : [])]) {
    const r = await get(u.href);
    if (r.text == null) { skipped.push(u.href + ' (' + r.status + ')'); continue; }
    const name = (u === logo ? 'logo-' : 'sheet-') + (++n) + (u === logo ? '.svg' : '.css');
    fs.writeFileSync(path.join(saveDir, name), r.text); files.push(name);
  }
  return { files, skipped };
}
