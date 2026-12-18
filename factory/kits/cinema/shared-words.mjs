// a sentence that many city pages of one kind share is written ONCE, here, and a city's .md holds only its
// own words. A .md puts {{shared:<id>}} where the sentence stands; seo-pages.mjs tokens() writes it back from seo-pages/_shared-words.json
// ({ id: { kind, text } }, "{City}" = the city's name). One sentence = one id in one page kind (buy, sell, home-value, realtor).
// The same functions find the repeats (repeatedSentences: the build and the test fail on one that comes back) and move them (planMove /
// applyMove, run by shared-words-move.mjs: a dry run first, then --apply).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITY } from './places.mjs';

import { PACK_DIR as HERE } from './pack.mjs';
export const SEO_DIR = path.join(HERE, 'seo-pages');
export const SHARED_FILE = path.join(SEO_DIR, '_shared-words.json');
export const KINDS = ['buy', 'sell', 'home-value', 'realtor'];
export const MIN_REPEAT = 4;                  // the same sentence in this many pages of one kind is a shared sentence
const MIN_LEN = 30;
const SKIP = /^(#|\s*$|Hero lede:|Then:|Placement:|\||- |\d+\. |> |Sources:)/;
const SRC_ONLY = /^(\{\{src:[a-z0-9-]+\}\}\s*)+$/;
const TOKEN = /\{\{shared:([a-z0-9-]+)\}\}/g;

export const loadShared = (file = SHARED_FILE) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
const cityName = (slug) => CITY[slug]?.name || slug.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
// two sentences that differ only in punctuation or case are one sentence (a comma must not hide a copy)
const keyOf = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

// {{shared:id}} -> the sentence, for the city of this page; an unknown id, or an id of another page kind, stops the build
export function expandShared(s, slug, where, table = loadShared()) {
  if (!s.includes('{{shared:')) return s;
  const kind = (/seo-pages\/([a-z-]+)\//.exec(where) || [])[1];
  return s.replace(TOKEN, (_, id) => {
    const e = table[id];
    if (!e) throw new Error(`${where}: {{shared:${id}}} is not in seo-pages/_shared-words.json`);
    if (e.kind !== kind) throw new Error(`${where}: {{shared:${id}}} belongs to the "${e.kind}" pages, not "${kind}"`);
    if (!slug) throw new Error(`${where}: {{shared:${id}}} needs a city page`);
    return e.text.split('{City}').join(cityName(slug));
  });
}

// the body of a page file as lines (front matter and the writer's notes after the last "---" line left out), with each prose line's index
function proseLines(raw) {
  const t = raw.replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(t);
  const head = m ? m[0].length : 0;
  const off = t.slice(0, head).split('\n').length - 1;   // lines of front matter: i counts from the first line of the file
  let rest = t.slice(head); const end = rest.search(/^---$/m); if (end >= 0) rest = rest.slice(0, end);
  return rest.split('\n').map((line, i) => ({ i: i + off, line })).filter((x) => !SKIP.test(x.line));
}
// [from, to) of each sentence of one line; the gaps between them stay as they are
export function sentenceSpans(line) {
  const out = []; let from = 0; const re = /(?<=[.?!])(\s+)(?=[A-Z"{])/g; let m;
  while ((m = re.exec(line))) { out.push([from, m.index]); from = m.index + m[1].length; }
  out.push([from, line.length]);
  return out;
}
const countable = (s) => s.length >= MIN_LEN && !SRC_ONLY.test(s) && !s.includes('{{shared:');

// every sentence of the pages of each kind, grouped: [{ kind, key, forms: Map(text -> slugs), slugs }]
function groups(dir) {
  const map = new Map();
  for (const kind of KINDS) {
    const d = path.join(dir, kind);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => f.endsWith('.md') && !f.startsWith('_'))) {
      const slug = f.slice(0, -3), name = cityName(slug);
      for (const { line } of proseLines(fs.readFileSync(path.join(d, f), 'utf8')))
        for (const [a, b] of sentenceSpans(line)) {
          const s = line.slice(a, b).trim(); if (!countable(s)) continue;
          const text = s.split(name).join('{City}'), k = kind + '|' + keyOf(text);
          if (!map.has(k)) map.set(k, { kind, key: k, forms: new Map(), slugs: new Set() });
          const g = map.get(k); g.slugs.add(slug);
          if (!g.forms.has(text)) g.forms.set(text, new Set()); g.forms.get(text).add(slug);
        }
    }
  }
  return [...map.values()];
}
// the sentences that stand in MIN or more pages of one kind: [{ kind, text (most used form), slugs }]
export function repeatedSentences(dir = SEO_DIR, min = MIN_REPEAT) {
  return groups(dir).filter((g) => g.slugs.size >= min).map((g) => {
    const text = [...g.forms].sort((x, y) => y[1].size - x[1].size || x[0].length - y[0].length)[0][0];
    return { kind: g.kind, text, slugs: [...g.slugs].sort(), variants: [...g.forms.keys()].filter((t) => t !== text) };
  }).sort((a, b) => b.slugs.length - a.slugs.length || a.text.localeCompare(b.text));
}
// does this text (a starter) hold a sentence the table already writes? (a new city's starter must carry the token instead)
export function sharedInText(kind, text, name, table = loadShared()) {
  const keys = new Set(Object.values(table).filter((e) => e.kind === kind).map((e) => keyOf(e.text)));
  const hits = [];
  for (const { line } of proseLines('---\n---\n' + text)) for (const [a, b] of sentenceSpans(line)) { const s = line.slice(a, b).trim(); if (countable(s) && keys.has(keyOf(s.split(name).join('{City}')))) hits.push(s); }
  return hits;
}
// the starter text with each sentence the table holds put as its token (new-city.mjs)
export function tokeniseText(kind, text, name, table = loadShared()) {
  const ids = new Map(Object.entries(table).filter(([, e]) => e.kind === kind).map(([id, e]) => [keyOf(e.text), id]));
  const m = /^---\n[\s\S]*?\n---\n/.exec(text), head = m ? m[0] : '';
  return head + text.slice(head.length).split('\n').map((line) => {
    if (SKIP.test(line)) return line;
    let out = '', at = 0;
    for (const [a, b] of sentenceSpans(line)) {
      const s = line.slice(a, b), id = countable(s.trim()) ? ids.get(keyOf(s.trim().split(name).join('{City}'))) : null;
      out += line.slice(at, a) + (id ? `{{shared:${id}}}` : s); at = b;
    }
    return out + line.slice(at);
  }).join('\n');
}
const idOf = (kind, text, taken) => {
  const w = text.replace(/\{\{[^}]*\}\}|\{City\}/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 6).join('-') || 'sentence';
  let id = `${kind}-${w}`, n = 2; while (taken.has(id)) id = `${kind}-${w}-${n++}`;
  return id;
}
// the move: { table (old + new), shared: [{ id, kind, text, slugs, variants }], files: Map(path -> new text), changed: [{ file, from, to }] }
export function planMove(dir = SEO_DIR, { min = MIN_REPEAT, table = loadShared(path.join(dir, '_shared-words.json')) } = {}) {
  const next = { ...table }, taken = new Set(Object.keys(next)), shared = [];
  const ids = new Map(Object.entries(next).map(([id, e]) => [e.kind + '|' + keyOf(e.text), id]));
  for (const r of repeatedSentences(dir, min)) {
    const k = r.kind + '|' + keyOf(r.text);
    if (ids.has(k)) continue;
    const id = idOf(r.kind, r.text, taken); taken.add(id); ids.set(k, id);
    next[id] = { kind: r.kind, text: r.text }; shared.push({ id, ...r });
  }
  const files = new Map(), changed = [];
  for (const kind of KINDS) {
    const d = path.join(dir, kind);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => f.endsWith('.md') && !f.startsWith('_'))) {
      const p = path.join(d, f), raw = fs.readFileSync(p, 'utf8'), crlf = raw.includes('\r\n'), name = cityName(f.slice(0, -3));
      const norm = raw.replace(/\r\n/g, '\n'), lines = norm.split('\n');
      for (const { i, line } of proseLines(raw)) {
        let out = '', at = 0;
        for (const [a, b] of sentenceSpans(line)) {
          const s = line.slice(a, b), t = s.trim(), id = countable(t) ? ids.get(kind + '|' + keyOf(t.split(name).join('{City}'))) : null;
          if (id) {
            const was = t.split(name).join('{City}'), now = next[id].text;
            if (was !== now) changed.push({ file: `${kind}/${f}`, from: was, to: now });
            out += line.slice(at, a) + `{{shared:${id}}}`;
          } else out += line.slice(at, a) + s;
          at = b;
        }
        lines[i] = out + line.slice(at);
      }
      const text = lines.join('\n');
      if (text !== norm) files.set(p, crlf ? text.replace(/\n/g, '\r\n') : text);
    }
  }
  return { table: next, shared, files, changed };
}

// the sentences a table sentence stands in a page file as typed words: [{ kind, slug, text }]
export function heldShared(dir = SEO_DIR, table = loadShared(path.join(dir, '_shared-words.json'))) {
  const keys = new Map(Object.entries(table).map(([id, e]) => [e.kind + '|' + keyOf(e.text), id])), out = [];
  for (const g of groups(dir)) if (keys.has(g.key)) for (const s of g.slugs) out.push({ kind: g.kind, slug: s, id: keys.get(g.key), text: [...g.forms.keys()][0] });
  return out;
}
// the build check (and the test): one line per problem, [] when no page holds a shared sentence in its own file
export function sharedProblems(dir = SEO_DIR, min = MIN_REPEAT) {
  return [
    ...repeatedSentences(dir, min).map((r) => `seo-pages/${r.kind}: "${r.text}" stands in ${r.slugs.length} pages (${r.slugs.slice(0, 4).join(', ')}...): write it once in the generator (shared-words-move.mjs)`),
    ...heldShared(dir).map((h) => `seo-pages/${h.kind}/${h.slug}.md: holds the shared sentence ${h.id} as typed words: put {{shared:${h.id}}}`),
  ];
}
