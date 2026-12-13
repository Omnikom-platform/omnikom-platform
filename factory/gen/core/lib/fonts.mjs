// Fonts the site carries itself (SEAMS section 8): client/fonts/fonts.json + the .woff2 files it names, the @font-face rules,
// the preload links, G-FONT (a named face with no row) and G-OUTFONT (no outside font or stylesheet host). Node built-ins only.
import fs from 'node:fs';
import path from 'node:path';
import { stop } from './stop.mjs';

export const FONT_DIR = '/assets/fonts/';
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'revert']);
const STYLES = new Set(['normal', 'italic', 'oblique']);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// client/fonts/fonts.json = [{family, weight, style, file, licence, source}] -> rows with weight and style filled in; each file must be there
export function readFonts(clientDir) {
  const dir = path.join(clientDir, 'fonts'), list = path.join(dir, 'fonts.json');
  if (!fs.existsSync(list)) return { rows: [] };
  let raw;
  try { raw = JSON.parse(fs.readFileSync(list, 'utf8')); } catch (e) { throw stop('G-FONT', 'client/fonts/fonts.json cannot be read: ' + e.message); }
  if (!Array.isArray(raw)) throw stop('G-FONT', 'client/fonts/fonts.json must be a list of rows');
  const rows = raw.map((r, i) => {
    const at = 'client/fonts/fonts.json row ' + (i + 1);
    if (!r || typeof r !== 'object') throw stop('G-FONT', at + ' is not an object');
    const family = typeof r.family === 'string' ? r.family.trim() : '';
    if (!family || /["\\\n\r;{}]/.test(family)) throw stop('G-FONT', at + ' has no usable family name');
    const file = typeof r.file === 'string' ? r.file : '';
    if (!/^[A-Za-z0-9._-]+\.woff2$/.test(file) || file.startsWith('.')) throw stop('G-FONT', at + ' (' + family + ') names a file that is not a plain .woff2 file name: ' + file);
    const weight = r.weight === undefined || r.weight === '' ? '400' : String(r.weight).trim();
    if (!/^(\d{1,4}|\d{1,4} \d{1,4})$/.test(weight)) throw stop('G-FONT', at + ' (' + family + ') has a weight that is not a number or a range: ' + weight);
    const style = r.style === undefined || r.style === '' ? 'normal' : String(r.style);
    if (!STYLES.has(style)) throw stop('G-FONT', at + ' (' + family + ') has a style that is not normal, italic or oblique: ' + style);
    if (!fs.existsSync(path.join(dir, file))) throw stop('G-FONT', at + ' (' + family + ') names the file ' + file + ' and it is not in client/fonts/');
    return { family, weight, style, file, abs: path.join(dir, file) };
  });
  return { rows };
}

export function fontFaceCss(rows) {
  return rows.map((r) => '@font-face {\n  font-family: "' + r.family + '";\n  font-style: ' + r.style + ';\n  font-weight: ' + r.weight + ';\n  font-display: swap;\n  src: url("' + FONT_DIR + r.file + '") format("woff2");\n}\n').join('');
}

function firstFace(css, names) {
  const m = new RegExp('--font-(?:' + names + ')\\s*:\\s*([^;}]+)').exec(css);
  if (!m) return null;
  let first = '', q = '';
  for (const ch of m[1]) {
    if (q) { if (ch === q) q = ''; else first += ch; } else if (ch === '"' || ch === "'") q = ch; else if (ch === ',') break; else first += ch;
  }
  return first.trim() || null;
}
// the heading face and the body face the tokens name (the first family of each stack)
export const stackFaces = (tokensCss) => ({ heading: firstFace(tokensCss, 'display|heading'), body: firstFace(tokensCss, 'text|body') });

// named faces with no row; a generic family is never missing
export function missingFonts(tokensCss, rows) {
  const out = [];
  const { heading, body } = stackFaces(tokensCss);
  for (const f of [heading, body]) {
    if (!f || GENERIC.has(f.toLowerCase()) || rows.some((r) => same(r.family, f)) || out.some((o) => same(o, f))) continue;
    out.push(f);
  }
  return out;
}

// hrefs of the first row of the heading face and of the body face, each once
export function preloadHrefs(tokensCss, rows) {
  const { heading, body } = stackFaces(tokensCss);
  const out = [];
  for (const f of [heading, body]) {
    if (!f) continue;
    const mine = rows.filter((r) => same(r.family, f));
    const row = mine.find((r) => r.style === 'normal') || mine[0];
    if (row && !out.includes(FONT_DIR + row.file)) out.push(FONT_DIR + row.file);
  }
  return out;
}

// ---- G-OUTFONT: the site makes no outside request for a font or a stylesheet -------------------------------------------------
const FONT_HOSTS = /fonts\.(?:googleapis|gstatic)\.com|(?:use|p)\.typekit\.net|fonts\.bunny\.net|(?:use|kit)\.fontawesome\.com|cloud\.typography\.com|fast\.fonts\.net|fonts\.adobe\.com/i;
const OUTSIDE = /^\s*(?:https?:)?\/\//i;
const tagAttr = (tag, name) => { const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag); return m ? (m[1] !== undefined ? m[1] : m[2]) : ''; };

function cssReason(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/@import\s+(?:url\(\s*)?["']?\s*(?:https?:)?\/\//i.test(text)) return '@import of an outside stylesheet';
  for (const m of text.matchAll(/@font-face\s*\{[^}]*\}/gi)) if (/url\(\s*["']?\s*(?:https?:)?\/\//i.test(m[0])) return 'an @font-face loads a font file from outside';
  return '';
}
function htmlReason(html) {
  for (const t of html.match(/<link\b[^>]*>/gi) || []) {
    const rel = tagAttr(t, 'rel').toLowerCase().split(/\s+/), href = tagAttr(t, 'href');
    if (!OUTSIDE.test(href)) continue;
    if (rel.includes('stylesheet')) return 'a stylesheet link to an outside host: ' + href.slice(0, 80);
    if (rel.includes('preload') && /^(font|style)$/i.test(tagAttr(t, 'as'))) return 'a preload of an outside ' + tagAttr(t, 'as').toLowerCase() + ': ' + href.slice(0, 80);
  }
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) { const r = cssReason(m[1]); if (r) return r; }
  return '';
}

// files: [{name, text}]; returns [{gate: 'G-OUTFONT', route: name, msg}], one per file
export function findOutsideFonts(files) {
  const out = [];
  for (const f of files) {
    const text = String(f.text);
    let why = '';
    const h = FONT_HOSTS.exec(text);
    if (h) why = 'names the outside font host ' + h[0];
    else if (/\.css$/i.test(f.name)) why = cssReason(text);
    else if (/\.(html|svg)$/i.test(f.name)) why = htmlReason(text);
    if (why) out.push({ gate: 'G-OUTFONT', route: f.name, msg: f.name + ': ' + why + ' (the site makes no outside request for a font; use client/fonts/)' });
  }
  return out;
}
