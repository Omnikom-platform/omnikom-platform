#!/usr/bin/env node
// gather.mjs: a plain program, no model. A finished audit run folder (and an optional folder of client .md notes) in,
// one digest.json out. Every value carries the file it came from. It never invents and never fills a blank.
// Usage: node gather.mjs --run PEWP_DIR [--client DIR] [--exclude TEXT]... [--cap BYTES] [--snapshot DIR | --no-snapshot] [--orders FILE.md] [--facts FILE.json] [--media DIR] --out digest.json
// --orders FILE.md: every line that starts "- " is an order (digest.orders). --facts FILE.json: a list of {key, value, source} given facts; "legal.ID" adds a legal line,
// any other key sets a client fact that wins over the run folder's. Orders and given facts are never cut by the cap.
// --media DIR: the client's pictures. DIR/credits.json (a list of {file, alt, title, author, licence, licenceUrl, sourcePage, role?}) and the jpg, jpeg, png and webp files under DIR give
// digest.media = [{file, src, alt, role, area?}] sorted by file; a picture with no credits row or no alt is not listed and is named in digest.unreadable. The cap never cuts digest.media.
// The client's own site snapshot (a dated folder of an audit run) is read too: --snapshot DIR, else the newest dated folder in PEWP_DIR/../snapshots.
// Exit: 0 written, 1 nothing readable (or a credits.json that is not a list), 2 usage (or a media folder that is not there).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CAP = 60000; // bytes of digest.json
export const NOTE_CHARS = 4000; // most text kept of one client note
const EXPECTED = ['business.json', 'intake-facts.json', 'intake-answers.json', 'targets.json',
  'research/kwp.json', 'research/gsc.json', 'research/serp.json', 'research/clusters.json',
  'research/competitors.json', 'research/social.json', 'research/existing.json', 'research/summary.json'];
const EXTRA_READ = ['research/reviews.json', 'research/brand.json', 'research/competitors-checked.json', 'research/competitors-proposed.json']; // read when present, not expected
const BRAND_KEYS = { colours: 'colours', colors: 'colours', fonts: 'fonts', tone: 'tone', photos: 'photos' };
const FACT_KEYS = ['name', 'domain', 'kind', 'industry', 'offer', 'audience', 'phone', 'email', 'hours', 'goals', 'vocabulary', 'notOffer', 'launchState'];
const LEGAL_FIELD = /licen[cs]e|broker|legal|\bdre\b|fair.?housing|equal.?housing/i;

// A file whose path holds an --exclude text is never opened. Returns the text that matched, or null.
export function excludedBy(file, excludes) {
  const p = String(file).split('\\').join('/').toLowerCase();
  for (const e of excludes) if (e && p.includes(String(e).split('\\').join('/').toLowerCase())) return e;
  return null;
}

const blank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n) + '...' : String(s));

function volumeOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object') {
    if (typeof v.value === 'number') return v.value;
    if (typeof v.rank === 'number') return v.rank;
  }
  return null;
}

function walk(dir, base = dir, acc = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, acc);
    else acc.push({ full, rel: path.relative(base, full).split(path.sep).join('/') });
  }
  return acc;
}

// ---- the client's own site snapshot (an audit run's snapshots/DATE folder): style, menu and pages ----
// A path with "set-aside" in it is never opened, whatever else is true of it.
export function isSetAside(file) { return /set-aside/i.test(String(file).split('\\').join('/')); }
// Only a folder named as a date is a snapshot candidate: YYYY-MM-DD, or YYYY-MM-DD-N for the Nth snapshot of a day.
export function isDateFolder(name) { return /^\d{4}-\d\d-\d\d(?:-\d+)?$/.test(String(name)); }
const snapParts = (name) => { const m = /^(\d{4}-\d\d-\d\d)(?:-(\d+))?$/.exec(name); return m ? { date: m[1], n: m[2] ? Number(m[2]) : 1 } : { date: String(name), n: 1 }; };
const newestFirst = (a, b) => { const x = snapParts(a), y = snapParts(b); return y.date.localeCompare(x.date) || y.n - x.n; };
// A snapshot holds at least one page folder under pages/.
const hasPages = (dir) => { try { return fs.readdirSync(path.join(dir, 'pages'), { withFileTypes: true }).some((e) => e.isDirectory()); } catch { return false; } };

// The lines of an orders file that start "- " become orders O1.. with FILE#Lline as their source. Returns {orders} or {error}.
export function readOrders(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { error: 'gather: --orders file not readable: ' + file + ' (' + e.code + ')' }; }
  const base = path.basename(file);
  const orders = [];
  text.replace(/^\uFEFF/, '').split('\n').forEach((line, i) => {
    const l = line.replace(/\r$/, '');
    if (!l.startsWith('- ') || !l.slice(2).trim()) return;
    orders.push({ id: 'O' + (orders.length + 1), text: l.slice(2).trim(), source: base + '#L' + (i + 1) });
  });
  return { orders };
}

// A facts file is a JSON list of {key, value, source}. A row with no source (or no key or value) is refused. Returns {facts} or {error}.
export function readFacts(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return { error: 'gather: --facts file not readable: ' + file + ' (' + e.code + ')' }; }
  let list;
  try { list = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { return { error: 'gather: --facts file is not JSON: ' + path.basename(file) + ' (' + e.message + ')' }; }
  if (!Array.isArray(list)) return { error: 'gather: --facts file is not a list: ' + path.basename(file) };
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const at = 'gather: --facts row ' + (i + 1) + (row && typeof row.key === 'string' ? ' (' + row.key + ')' : '');
    if (!row || typeof row !== 'object' || Array.isArray(row)) return { error: at + ' is not an object' };
    if (typeof row.key !== 'string' || !row.key.trim()) return { error: at + ' has no key' };
    const noSource = typeof row.source !== 'string' || row.source.trim() === '';
    if (noSource) return { error: at + ' has no source' };
    if (blank(row.value)) return { error: at + ' has no value' };
  }
  return { facts: list.map((r) => ({ key: r.key.trim(), value: r.value, source: r.source.trim() })) };
}

const GENERIC_FACE = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace',
  'ui-rounded', 'inherit', 'initial', 'unset', 'revert', '-apple-system', 'blinkmacsystemfont', 'emoji', 'math', 'fangsong']);
const WHERE_ORDER = ['background', 'color', 'border', 'other'];
const SAMPLE_OTHERS = 12; // pages sampled for style besides the home page
// The pictures of a media folder (--media): DIR/credits.json and the picture files under DIR. Returns {media, unreadable, input} or {error}.
// role: "area" for areas/<slug>.<ext> (with area: <slug>); else the credits row's role when it is hero or portrait; else "other".
export function readMedia(dir) {
  const credits = path.join(dir, 'credits.json');
  let rows = [];
  let input = null;
  if (fs.existsSync(credits)) {
    let list;
    try { list = JSON.parse(fs.readFileSync(credits, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { error: 'gather: media credits.json is not JSON or not readable: ' + credits }; }
    if (!Array.isArray(list)) return { error: 'gather: media credits.json is not a list: ' + credits };
    rows = list;
    const st = fs.statSync(credits);
    input = { path: 'media/credits.json', size: st.size, mtime: st.mtime.toISOString() };
  }
  const byFile = new Map();
  for (const row of rows) if (row && typeof row === 'object' && typeof row.file === 'string') { const k = row.file.split('\\').join('/'); if (!byFile.has(k)) byFile.set(k, row); }
  const files = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name), rel + e.name + '/');
      else if (e.isFile() && /\.(jpe?g|png|webp)$/i.test(e.name)) files.push(rel + e.name);
    }
  };
  walk(dir, '');
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const media = [];
  const unreadable = [];
  for (const file of files) {
    const row = byFile.get(file);
    if (!row) { unreadable.push({ path: 'media/' + file, error: 'picture has no credits row' }); continue; }
    const alt = typeof row.alt === 'string' ? row.alt.trim() : '';
    if (!alt) { unreadable.push({ path: 'media/' + file, error: 'picture has no alt' }); continue; }
    const areaM = /^areas\/([^/]+)\.(jpe?g|png|webp)$/i.exec(file);
    const out = { file, src: '/media/' + file, alt, role: areaM ? 'area' : (row.role === 'hero' || row.role === 'portrait') ? row.role : 'other' };
    if (areaM) out.area = areaM[1];
    media.push(out);
  }
  return { media, unreadable, input };
}

const PHOTO_CAP = 12;
const PHOTO_FLOOR = 6; // the cap cuts photos down to this many before any phrase
const PHRASE_FLOOR = 120; // the cap never leaves fewer phrases than this
const POWERED = /powered by|website (?:by|design)|designed (?:and \w+ )?by|built (?:by|with|on)|brokerage|franchise|independently owned|©|&copy;|copyright/i;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'" };
const decode = (s) => String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k in ENTITIES) return ENTITIES[k];
  if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
  return m;
});
const textOf = (html) => decode(String(html).replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const attrOf = (tag, name) => {
  const m = new RegExp('(?:^|[\\s"\'/])' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : undefined;
};
const tagsOf = (html, name) => [...String(html).matchAll(new RegExp('<' + name + '\\b[^>]*>', 'gi'))].map((m) => ({ tag: m[0], index: m.index }));
const rangesOf = (html, name) => [...String(html).matchAll(new RegExp('<' + name + '\\b[\\s\\S]*?<\\/' + name + '>', 'gi'))].map((m) => [m.index, m.index + m[0].length]);
const inRange = (rs, i) => rs.some(([a, b]) => i >= a && i < b);
const hostOf = (u) => { try { return new URL(u).host.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const absUrl = (u, base) => { try { return new URL(u, base || undefined).href; } catch { return u; } };
const splitTop = (s, ch) => {
  const out = []; let depth = 0; let q = ''; let cur = '';
  for (const c of String(s)) {
    if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
    if (c === ch && !depth && !q) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
};
// css text -> { rules: [{sel, decls: [[prop, value]]}], vars }
function parseCss(css, vars) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, ' ');
  const rules = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = [];
    for (const part of splitTop(m[2], ';')) {
      const i = part.indexOf(':');
      if (i < 1) continue;
      const prop = part.slice(0, i).trim().toLowerCase();
      const value = part.slice(i + 1).trim();
      if (!prop || !value) continue;
      decls.push([prop, value]);
      if (prop.startsWith('--') && !vars.has(prop)) vars.set(prop, value.replace(/!important/i, '').trim());
    }
    rules.push({ sel: m[1].trim(), decls });
  }
  return rules;
}
const declsOfAttr = (value) => splitTop(decode(value), ';').map((p) => { const i = p.indexOf(':'); return i < 1 ? null : [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()]; }).filter(Boolean);
const cleanFace = (s) => String(s).replace(/!important/i, '').trim().replace(/^["']|["']$/g, '').trim();
function faceOf(value, vars) {
  let v = String(value);
  for (let i = 0; i < 3 && /var\(/i.test(v); i++) v = v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/gi, (m, n, fb) => (vars.has(n.toLowerCase()) ? vars.get(n.toLowerCase()) : fb || ''));
  for (const part of splitTop(v, ',')) {
    const f = cleanFace(part);
    if (f && !GENERIC_FACE.has(f.toLowerCase()) && !/var\(|^--/i.test(f)) return f;
  }
  return null;
}
const hex2 = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
function coloursOf(value) {
  const v = String(value);
  if (/url\(/i.test(v)) return [];
  const out = [];
  for (const m of v.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})(?!\w)/gi)) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    out.push('#' + h);
  }
  for (const m of v.matchAll(/rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)/gi)) {
    let a = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
    if (!Number.isFinite(a)) a = 1;
    out.push('#' + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]) + (a >= 1 ? '' : hex2(Math.round(a * 255))));
  }
  return out;
}
const whereOf = (prop) => (prop.startsWith('background') ? 'background' : prop === 'color' ? 'color' : /^(border|outline)/.test(prop) ? 'border' : 'other');
const googleFamilies = (href) => [...String(href).matchAll(/[?&]family=([^&"']+)/gi)].flatMap((m) => decode(m[1]).split('|')).map((f) => decodeURIComponent(f.split(':')[0].split('+').join(' ')).trim()).filter(Boolean);
const slugRoute = (slug) => (slug === 'home' ? '/' : '/' + slug.split('__').join('/') + '/');

// the first nav: ul/li nesting into {label, href, children}
export function parseMenu(navHtml, source) {
  const root = []; const st = [];
  let a = null;
  const topLi = () => { for (let i = st.length - 1; i >= 0; i--) if (st[i].t === 'li') return st[i].item; return null; };
  for (const m of String(navHtml).matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g)) {
    if (m[4] !== undefined) { if (a) a.text += m[4]; continue; }
    if (!m[2]) continue;
    const name = m[2].toLowerCase(); const close = m[1] === '/';
    if (name === 'ul' || name === 'ol') {
      if (close) { while (st.length) { if (st.pop().t === 'ul') break; } continue; }
      const top = st[st.length - 1];
      const arr = top && top.t === 'li' ? (top.item.children ||= []) : top && top.t === 'ul' ? top.arr : root;
      st.push({ t: 'ul', arr });
    } else if (name === 'li') {
      if (close) { for (let i = st.length - 1; i >= 0 && st[i].t !== 'ul'; i--) { if (st[i].t === 'li') { st.length = i; break; } } continue; }
      while (st.length && st[st.length - 1].t === 'li') st.pop();
      const arr = st.length ? st[st.length - 1].arr : root;
      const item = { label: '', href: '' };
      arr.push(item);
      st.push({ t: 'li', item });
    } else if (name === 'a') {
      if (!close) a = { href: attrOf(m[3], 'href') ?? '', text: '', alt: attrOf(m[3], 'aria-label') ?? attrOf(m[3], 'title') ?? '' };
      else if (a) {
        const label = decode(a.text).replace(/\s+/g, ' ').trim() || a.alt.trim();
        const li = topLi();
        if (label) {
          if (li && !li.label) { li.label = label; li.href = a.href; }
          else if (li) (li.children ||= []).push({ label, href: a.href });
          else root.push({ label, href: a.href });
        }
        a = null;
      }
    }
  }
  const tidy = (list) => list.flatMap((it) => {
    const kids = it.children ? tidy(it.children) : [];
    if (!it.label) return kids;
    const o = { label: it.label, href: it.href };
    if (kids.length) o.children = kids;
    o.source = source;
    return [o];
  });
  return tidy(root);
}

export function gather({ run, client = null, excludes = [], cap = DEFAULT_CAP, snapshot = null, orders = [], facts = [], media = null }) {
  const d = {
    schema: 'feeder-digest/1',
    client: {}, areas: [], services: [], phrases: [], rivals: [], existingPages: [], menu: [], audiences: [], marketplaces: [],
    snapshot: null, // {path, pagesRead, pagesFound} of the snapshot folder read, null when none
    brand: { colours: [], fonts: [], tone: [], photos: [], logo: [], voice: [], platform: [] }, // logo, voice, platform: empty when no snapshot
    reviews: [], legal: [], notes: [],
    orders, // the head's orders, {id, text, source}: never cut by the cap
    media: media ? media.media : [], // the client's pictures, {file, src, alt, role, area?}: never cut by the cap
    inputs: [], excluded: [], absent: [], ignored: [], unreadable: [], cut: {},
  };
  const open = (full, label, record = true) => {
    if (isSetAside(full)) { d.excluded.push({ path: label, match: 'set-aside' }); return null; }
    const m = excludedBy(full, excludes);
    if (m !== null) { d.excluded.push({ path: label, match: m }); return null; }
    let st;
    try { st = fs.statSync(full); } catch { return null; }
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch (e) { d.unreadable.push({ path: label, error: e.message }); return null; }
    if (record) d.inputs.push({ path: label, size: st.size, mtime: st.mtime.toISOString() });
    return text;
  };
  const json = (rel) => {
    const full = path.join(run, rel);
    if (!fs.existsSync(full)) return { absent: true };
    const text = open(full, rel);
    if (text === null) return { excluded: true };
    try { return { data: JSON.parse(text.replace(/^\uFEFF/, '')) }; } catch (e) { d.inputs.pop(); d.unreadable.push({ path: rel, error: 'not JSON: ' + e.message }); return { bad: true }; }
  };
  const setFact = (key, value, source, extra = {}) => {
    if (blank(value) || d.client[key]) return;
    d.client[key] = { value, source, ...extra };
  };
  const addAll = (list, v, source) => { if (!blank(v) && !list.some((x) => x.value === v)) list.push({ value: v, source }); };
  const addArea = (name, source) => {
    const m = /^(.*?),\s*([A-Za-z]{2})$/.exec(String(name).trim());
    const nm = m ? m[1].trim() : String(name).trim();
    if (!nm || d.areas.some((a) => a.slug === slug(nm))) return;
    d.areas.push({ slug: slug(nm), name: nm, region: m ? m[2].toUpperCase() : '', source });
  };
  const phraseIdx = new Map();
  const addPhrase = (text, volume, source, place, extra = {}) => {
    const t = String(text || '').trim();
    if (!t) return;
    const k = t.toLowerCase();
    const have = phraseIdx.get(k);
    const put = (p) => {
      if (place && !p.place) p.place = place;
      for (const [x, v] of Object.entries(extra)) {
        if (blank(v)) continue;
        if (x === 'engines') p.engines = [...new Set([...(p.engines || []), ...v])];
        else if (p[x] === undefined) p[x] = v;
      }
    };
    if (have) { if (volume !== null && (have.volume === null || volume > have.volume)) have.volume = volume; put(have); return; }
    const p = { text: t, volume, source };
    put(p);
    phraseIdx.set(k, p);
    d.phrases.push(p);
  };
  const note = (text, source) => { if (!blank(text)) d.notes.push({ text: cut(text, NOTE_CHARS), source }); };
  const blocked = (rel, data) => { if (data && /block|fail|error/i.test(String(data.status || '')) && data.blocked) note(rel.replace(/^research\//, '') + ' (' + rel + ') is blocked: ' + cut(data.blocked, 200), rel + '#blocked'); };

  const addAudience = (v, source) => {
    const o = v && typeof v === 'object' ? v : null;
    const value = o ? (o.name || o.audience || o.label || o.segment || o.title || Object.values(o).find((x) => typeof x === 'string' && x.trim())) : v;
    if (blank(value) || typeof value !== 'string' || d.audiences.some((a) => a.value.toLowerCase() === value.toLowerCase())) return;
    d.audiences.push(o ? { value, detail: o, source } : { value, source });
  };
  // the position block of business.json and of position.json: type, reach, site, states and so on become facts; cities and places become areas
  const readPosition = (pos, SRC) => {
    for (const [k, to] of [['type', 'positionType'], ['reach', 'reach'], ['site', 'existingSite'], ['states', 'states'], ['serves', 'serves'], ['licenceStates', 'licenceStates'], ['country', 'country'], ['language', 'language']]) setFact(to, pos[k], SRC + '.' + k);
    (Array.isArray(pos.cities) ? pos.cities : []).forEach((c, i) => { if (typeof c === 'string') addArea(c, SRC + '.cities[' + i + ']'); });
    (Array.isArray(pos.places) ? pos.places : []).forEach((p, i) => {
      const o = typeof p === 'string' ? { name: p } : p;
      const nm = o && (o.name || o.city || o.place || o.label); const rg = o && (o.region || o.state);
      if (typeof nm === 'string' && nm.trim()) addArea(rg && !/,\s*[A-Za-z]{2}$/.test(nm) ? nm + ', ' + rg : nm, SRC + '.places[' + i + ']');
    });
  };
  // everything a draft read adds is marked draft: true (a draft fact may shape pages, it is never printed as a claim)
  const stateOf = () => ({ lens: [d.services, d.areas, d.rivals, d.audiences, d.notes, d.legal, d.phrases, d.reviews].map((a) => a.length), keys: Object.keys(d.client), soc: (d.client.socials || []).length, brand: Object.values(d.brand).map((a) => a.length) });
  const tagDraft = (before) => {
    [d.services, d.areas, d.rivals, d.audiences, d.notes, d.legal, d.phrases, d.reviews].forEach((a, i) => a.slice(before.lens[i]).forEach((x) => { x.draft = true; }));
    for (const k of Object.keys(d.client)) if (!before.keys.includes(k)) { const v = d.client[k]; if (Array.isArray(v)) v.forEach((x) => { x.draft = true; }); else v.draft = true; }
    (d.client.socials || []).slice(before.soc).forEach((x) => { x.draft = true; });
    Object.values(d.brand).forEach((a, i) => a.slice(before.brand[i]).forEach((x) => { x.draft = true; }));
  };

  const readBusiness = (b, BF) => {
    const prov = b.provenance && typeof b.provenance === 'object' ? b.provenance : {};
    for (const k of FACT_KEYS) setFact(k, b[k], BF + '#' + k, typeof prov[k] === 'string' ? { how: prov[k] } : {});
    if (b.market && typeof b.market === 'object') setFact('market', b.market, BF + '#market');
    const loc0 = Array.isArray(b.locations) ? b.locations[0] : null;
    if (loc0 && loc0.address && typeof loc0.address === 'object') setFact('address', loc0.address, BF + '#locations[0].address');
    (Array.isArray(b.locations) ? b.locations : []).forEach((l, i) => (Array.isArray(l && l.serviceArea) ? l.serviceArea : []).forEach((a, j) => addArea(a, BF + '#locations[' + i + '].serviceArea[' + j + ']')));
    (Array.isArray(b.services) ? b.services : []).forEach((s, i) => {
      const o = typeof s === 'string' ? { name: s } : s;
      if (o && !blank(o.name)) d.services.push({ ...o, source: BF + '#services[' + i + ']' });
    });
    (Array.isArray(b.competitors) ? b.competitors : []).forEach((c, i) => {
      const o = typeof c === 'string' ? { domain: c } : c;
      if (o && (o.domain || o.name)) d.rivals.push({ name: o.name || '', domain: o.domain || '', title: '', source: BF + '#competitors[' + i + ']' });
    });
    const ex = b.existing && typeof b.existing === 'object' ? b.existing : {};
    setFact('existingSite', ex.site, BF + '#existing.site');
    if (!blank(ex.businessProfile)) note('Business profile: ' + ex.businessProfile, BF + '#existing.businessProfile');
    (Array.isArray(ex.socials) ? ex.socials : []).forEach((s, i) => { (d.client.socials ||= []).push({ label: '', value: s, source: BF + '#existing.socials[' + i + ']' }); });
    const br = b.brand && typeof b.brand === 'object' ? b.brand : {};
    (Array.isArray(br.constraints) ? br.constraints : []).forEach((c, i) => note('Brand constraint: ' + c, BF + '#brand.constraints[' + i + ']'));
    for (const [k, to] of Object.entries(BRAND_KEYS)) (Array.isArray(br[k]) ? br[k] : []).forEach((v, i) => addAll(d.brand[to], v, BF + '#brand.' + k + '[' + i + ']'));
    const lg = b.legal;
    if (Array.isArray(lg)) lg.forEach((l, i) => { const v = typeof l === 'string' ? l : l && (l.text || l.value); if (!blank(v)) d.legal.push({ id: (l && l.id) || '', value: v, source: BF + '#legal[' + i + ']' }); });
    else if (lg && typeof lg === 'object') for (const [k, v] of Object.entries(lg)) if (typeof v === 'string' && !blank(v)) d.legal.push({ id: k, value: v, source: BF + '#legal.' + k });
    if (b.position && typeof b.position === 'object') readPosition(b.position, BF + '#position');
    else if (typeof b.position === 'string') setFact('position', b.position, BF + '#position');
    if (b.contact && typeof b.contact === 'object') for (const [k, v] of Object.entries(b.contact)) {
      if (v && typeof v === 'object' && 'value' in v) setFact(k === 'name' ? 'contactName' : k, v.value, BF + '#contact.' + k, typeof v.source === 'string' && v.source.trim() ? { how: cut(v.source, 200) } : {});
    }
    (Array.isArray(b.locations) ? b.locations : []).forEach((l, i) => { if (l && typeof l.name === 'string') addArea(l.name, BF + '#locations[' + i + '].name'); });
    const prep = b.prep && typeof b.prep === 'object' ? b.prep : {};
    setFact('company', prep.company, BF + '#prep.company');
    // prep.audiences rows are the proper audiences; the flat list (a sentence split on commas) is read only when prep has no rows
    const prepRows = Array.isArray(prep.audiences) ? prep.audiences : [];
    if (prepRows.length) prepRows.forEach((v, i) => addAudience(v, BF + '#prep.audiences[' + i + ']'));
    else (Array.isArray(b.audiences) ? b.audiences : []).forEach((v, i) => addAudience(v, BF + '#audiences[' + i + ']'));
    (Array.isArray(prep.services) ? prep.services : []).forEach((s, i) => {
      const o = typeof s === 'string' ? { name: s } : s;
      if (o && !blank(o.name) && !d.services.some((x) => x.name === o.name)) d.services.push({ ...o, source: BF + '#prep.services[' + i + ']' });
    });
  };


  let bres = json('business.json');
  if (bres.absent) {
    const before = stateOf();
    bres = json('business.draft.json');
    if (bres.data && typeof bres.data === 'object') { readBusiness(bres.data, 'business.draft.json'); tagDraft(before); }
  } else if (bres.data && typeof bres.data === 'object') readBusiness(bres.data, 'business.json');

  // position.json: the owner's own answers about the position of the business
  const pj = json('position.json').data;
  if (pj && typeof pj === 'object') {
    setFact('name', pj.name, 'position.json#name');
    if (pj.position && typeof pj.position === 'object') readPosition(pj.position, 'position.json#position');
    (Array.isArray(pj.answers) ? pj.answers : []).forEach((x, i) => {
      if (!x || blank(x.item) || blank(x.value)) return;
      const src = 'position.json#answers[' + i + ']';
      const extra = {};
      if (typeof x.source === 'string' && x.source.trim()) extra.how = cut(x.source, 200);
      if (x.confirmed_at) extra.confirmed = true;
      if (LEGAL_FIELD.test(String(x.item))) { if (!d.legal.some((l) => l.value === x.value)) d.legal.push({ id: String(x.item), value: x.value, source: src, ...extra }); return; }
      setFact(String(x.item), x.value, src, extra);
    });
  }

  // intake-facts.json and intake-answers.json
  const f = json('intake-facts.json').data;
  if (f && typeof f === 'object') {
    for (const list of ['facts', 'accepted']) (Array.isArray(f[list]) ? f[list] : []).forEach((x, i) => {
      if (!x || blank(x.value) || !x.field) return;
      const src = 'intake-facts.json#' + x.field;
      if (x.confidence === 'suggest') { note('Suggestion, not a fact: ' + x.field + ' = ' + cut(JSON.stringify(x.value), 300), src); return; }
      if (LEGAL_FIELD.test(x.field)) { if (!d.legal.some((l) => l.value === x.value)) d.legal.push({ id: x.field, value: x.value, source: src }); return; }
      setFact(x.field, x.value, src, x.source ? { how: cut(x.source, 200) } : {});
    });
  }
  const a = json('intake-answers.json').data;
  if (a && typeof a === 'object') for (const [k, v] of Object.entries(a)) if (v && typeof v === 'object' && 'value' in v) {
    if (k === 'locations') continue;
    if (LEGAL_FIELD.test(k)) { if (!blank(v.value) && !d.legal.some((l) => l.value === v.value)) d.legal.push({ id: k, value: v.value, source: 'intake-answers.json#' + k }); continue; }
    setFact(k, v.value, 'intake-answers.json#' + k);
  }

  // targets.json: the demand clusters
  const t = json('targets.json').data;
  if (t && Array.isArray(t.clusters)) t.clusters.forEach((c, i) => {
    if (!c) return;
    addPhrase(c.primaryQuery, volumeOf(c.volume), 'targets.json#clusters[' + i + '].primaryQuery', c.location || '', { intent: c.intent, winningPageType: c.winningPageType, targetPage: c.targetPage });
    if (!blank(c.location) && /,\s*[A-Za-z]{2}$/.test(c.location)) addArea(c.location, 'targets.json#clusters[' + i + '].location');
  });

  // phrases.json: the phrase lines of today's engine; the same text from several engines is one phrase. Volume stays unknown.
  const pl = json('phrases.json').data;
  if (pl && Array.isArray(pl.lines)) pl.lines.forEach((l, i) => {
    if (!l || blank(l.phrase)) return;
    addPhrase(l.phrase, null, 'phrases.json#lines[' + i + ']', typeof l.place === 'string' ? l.place : '', { audience: l.audience, kind: l.kind, engines: blank(l.engine) ? [] : [String(l.engine)] });
  });

  // business-definition.md: its bullet lines are notes
  const bdFile = path.join(run, 'business-definition.md');
  if (fs.existsSync(bdFile)) {
    const text = open(bdFile, 'business-definition.md');
    if (text !== null) text.replace(/^﻿/, '').split(/\r?\n/).forEach((line, n) => { const m = /^\s*[-*]\s+(\S.*?)\s*$/.exec(line); if (m) note(m[1], 'business-definition.md#L' + (n + 1)); });
  }

  // research/*
  const kwp = json('research/kwp.json').data;
  if (kwp) { blocked('research/kwp.json', kwp); for (const key of ['rows', 'keywords', 'ideas']) (Array.isArray(kwp[key]) ? kwp[key] : []).forEach((r, i) => addPhrase(r && (r.query || r.keyword || r.text), volumeOf(r && (r.volume ?? r.avgMonthlySearches)), 'research/kwp.json#' + key + '[' + i + ']', r && r.location)); }
  const gsc = json('research/gsc.json').data;
  if (gsc) { blocked('research/gsc.json', gsc); for (const key of ['rows', 'queries']) (Array.isArray(gsc[key]) ? gsc[key] : []).forEach((r, i) => addPhrase(r && (r.query || r.keys && r.keys[0]), volumeOf(r && (r.impressions ?? r.volume)), 'research/gsc.json#' + key + '[' + i + ']')); }
  const serp = json('research/serp.json').data;
  if (serp) { blocked('research/serp.json', serp); if (Array.isArray(serp.captures)) note(serp.captures.length + ' search result captures were read; the plan does not copy them', 'research/serp.json#captures'); }
  const cl = json('research/clusters.json').data;
  if (cl) { blocked('research/clusters.json', cl); (Array.isArray(cl.clusters) ? cl.clusters : []).forEach((c, i) => addPhrase(c && c.head, volumeOf(c && c.volume), 'research/clusters.json#clusters[' + i + '].head', c && c.place)); }
  const co = json('research/competitors.json').data;
  if (co) { blocked('research/competitors.json', co); (Array.isArray(co.sites) ? co.sites : []).forEach((s, i) => { if (s && s.domain && !d.rivals.some((r) => r.domain === s.domain)) d.rivals.push({ name: '', domain: s.domain, title: (s.page && s.page.title) || '', source: 'research/competitors.json#sites[' + i + ']' }); else if (s && s.domain) { const r = d.rivals.find((x) => x.domain === s.domain); if (r && !r.title && s.page && s.page.title) r.title = s.page.title; } }); }
  // rivals the engine checked or proposed, with kind, closeness and state; marketplaces are listed apart, they are not rivals
  const addRival = (row, source) => {
    if (!row || typeof row !== 'object' || (blank(row.domain) && blank(row.name))) return;
    const dom = String(row.domain || '').toLowerCase();
    let r = d.rivals.find((x) => (dom && String(x.domain).toLowerCase() === dom) || (!dom && x.name && x.name === row.name));
    if (!r) { r = { name: row.name || '', domain: row.domain || '', title: '', source }; d.rivals.push(r); }
    for (const k of ['name', 'kind', 'closeness', 'platform', 'evidenceUrl', 'note', 'state', 'stateReason']) if (!blank(row[k]) && blank(r[k])) r[k] = row[k];
  };
  for (const f of ['competitors-checked', 'competitors-proposed']) {
    const cj = json('research/' + f + '.json').data;
    if (!cj) continue;
    blocked('research/' + f + '.json', cj);
    (Array.isArray(cj.rows) ? cj.rows : []).forEach((r, i) => addRival(r, 'research/' + f + '.json#rows[' + i + ']'));
    (Array.isArray(cj.marketplaces) ? cj.marketplaces : []).forEach((m, i) => {
      const o = typeof m === 'string' ? { value: m } : m && typeof m === 'object' ? { ...m, value: m.domain || m.name || m.url } : null;
      if (o && !blank(o.value)) { const { domain, url, ...rest } = o; d.marketplaces.push({ ...rest, source: 'research/' + f + '.json#marketplaces[' + i + ']' }); }
    });
  }
  const so = json('research/social.json').data;
  if (so) { blocked('research/social.json', so); (Array.isArray(so.rows) ? so.rows : []).forEach((r, i) => { if (r && r.profileUrl && !(d.client.socials || []).some((x) => x.value === r.profileUrl)) (d.client.socials ||= []).push({ label: r.platform || '', value: r.profileUrl, source: 'research/social.json#rows[' + i + '].profileUrl' }); }); }
  const ex = json('research/existing.json').data;
  if (ex) {
    blocked('research/existing.json', ex);
    (Array.isArray(ex.pages) ? ex.pages : []).forEach((p, i) => { if (p && p.url) d.existingPages.push({ url: p.url, title: p.title || '', source: 'research/existing.json#pages[' + i + ']' }); });
    (Array.isArray(ex.keywords) ? ex.keywords : []).forEach((k, i) => addPhrase(k && k.query, volumeOf(k && k.volume), 'research/existing.json#keywords[' + i + ']', k && k.location));
  }
  json('research/summary.json');
  const rv = json('research/reviews.json').data;
  if (rv && Array.isArray(rv.reviews)) rv.reviews.forEach((r, i) => { if (r && !blank(r.text)) d.reviews.push({ text: r.text, name: r.name || '', source: 'research/reviews.json#reviews[' + i + ']' }); });
  const bj = json('research/brand.json').data;
  if (bj) for (const [k, to] of Object.entries(BRAND_KEYS)) (Array.isArray(bj[k]) ? bj[k] : []).forEach((v, i) => addAll(d.brand[to], v, 'research/brand.json#' + k + '[' + i + ']'));

  // files the run folder holds that no reader knows: named, never opened
  const known = new Set([...EXPECTED, ...EXTRA_READ]);
  for (const x of walk(run)) {
    if (x.rel.startsWith('research/') && x.rel.endsWith('.json') && !known.has(x.rel)) d.ignored.push(x.rel);
  }
  for (const rel of EXPECTED) if (!fs.existsSync(path.join(run, rel))) d.absent.push(rel);

  // client notes (.md)
  if (client) for (const x of walk(client)) {
    if (!x.rel.toLowerCase().endsWith('.md')) continue;
    const text = open(x.full, 'client/' + x.rel);
    if (text === null) continue;
    const label = 'client/' + x.rel;
    note(text.replace(/\r\n/g, '\n'), label);
    text.replace(/\r\n/g, '\n').split('\n').forEach((line, n) => {
      const m = /^\s*[-*]?\s*(?:brand\s+)?(colou?rs?|fonts?|typefaces?|tone|photos?|licen[cs]e|legal|broker)\s*:\s*(.+?)\s*$/i.exec(line);
      if (!m) return;
      const key = m[1].toLowerCase();
      const src = label + '#L' + (n + 1);
      if (/^(licen|legal|broker)/.test(key)) { d.legal.push({ id: key, value: m[2], source: src }); return; }
      const to = /^colo/.test(key) ? 'colours' : /^(font|typeface)/.test(key) ? 'fonts' : /^tone/.test(key) ? 'tone' : 'photos';
      for (const part of m[2].split(/[,;]/).map((s) => s.trim()).filter(Boolean)) addAll(d.brand[to], part, src);
    });
  }


  // The snapshot reader: one dated folder in, style, menu, pages and platform marks out. Every value names its file.
  const readSnapshot = (dir, label) => {
    const files = { n: 0, size: 0, mtime: 0 };
    const read = (rel) => {
      const full = path.join(dir, rel);
      if (!fs.existsSync(full)) return null;
      const text = open(full, label + '/' + rel, false);
      if (text === null) return null;
      try { const st = fs.statSync(full); files.n++; files.size += st.size; files.mtime = Math.max(files.mtime, st.mtimeMs); } catch { /* counted anyway */ }
      return text;
    };
    let slugs = [];
    try { slugs = fs.readdirSync(path.join(dir, 'pages'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort(); } catch { /* no pages folder */ }
    let pagesRead = 0;
    const pages = slugs.map((slug) => {
      const before = files.n;
      const head = read('pages/' + slug + '/head.html') || '';
      const body = read('pages/' + slug + '/body.html') || '';
      let resp = {};
      const rt = read('pages/' + slug + '/response.json');
      if (rt !== null) { try { resp = JSON.parse(rt.replace(/^﻿/, '')) || {}; } catch (e) { d.unreadable.push({ path: label + '/pages/' + slug + '/response.json', error: 'not JSON: ' + e.message }); } }
      const url = String(resp.finalUrl || resp.url || '');
      if (files.n > before) pagesRead++;
      return { slug, head, body, resp, url, src: label + '/pages/' + slug };
    });
    d.snapshot = { path: path.resolve(dir).split('\\').join('/'), pagesRead, pagesFound: slugs.length };
    if (files.n) d.inputs.push({ path: label, files: files.n, size: files.size, mtime: new Date(files.mtime).toISOString() });
    if (!pages.length) return;
    const rootPath = (u) => { try { return new URL(u).pathname === '/'; } catch { return false; } };
    const home = pages.find((p) => p.slug === 'home') || pages.find((p) => p.url && rootPath(p.url)) || null;
    const others = pages.filter((p) => p !== home).slice(0, SAMPLE_OTHERS);
    const sample = home ? [home, ...others] : pages.slice(0, SAMPLE_OTHERS + 1);
    const ownHost = hostOf((home || sample[0]).url);

    // existing pages: every folder
    for (const p of [...(home ? [home] : []), ...pages.filter((q) => q !== home)]) {
      const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(p.body);
      const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(p.head);
      const meta = tagsOf(p.head, 'meta').find((t) => (attrOf(t.tag, 'name') || '').toLowerCase() === 'description');
      d.existingPages.push({ url: p.url, route: slugRoute(p.slug), slug: p.slug, title: title ? textOf(title[1]) : '', h1: h1 ? textOf(h1[1]) : '', description: meta ? attrOf(meta.tag, 'content') || '' : '', source: p.src });
    }

    // style: custom properties first, then every block once (a block every sampled page holds is the template's)
    const vars = new Map();
    const blocksOf = (p) => ['head', 'body'].flatMap((f) => [...p[f].matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => ({ css: m[1], file: f })));
    const keyOf = (css) => css.replace(/\s+/g, ' ').trim();
    const holders = new Map();
    for (const p of sample) for (const k of new Set(blocksOf(p).map((b) => keyOf(b.css)))) holders.set(k, (holders.get(k) || 0) + 1);
    const shared = new Set([...holders].filter(([, n]) => n === sample.length).map(([k]) => k));
    for (const p of sample) for (const b of blocksOf(p)) parseCss(b.css, vars);
    const faces = new Map(); const cols = new Map(); const seenShared = new Set(); const seenLinks = new Set();
    const addFace = (name, origin, source, display) => {
      const k = name + '|' + origin;
      const f = faces.get(k) || { value: name, count: 0, origin, source, display: false };
      f.count++; if (display) f.display = true;
      faces.set(k, f);
    };
    const addCol = (value, where, origin, source) => {
      const k = value + '|' + origin;
      const c = cols.get(k) || { value, count: 0, tally: {}, origin, source };
      c.count++; c.tally[where] = (c.tally[where] || 0) + 1;
      cols.set(k, c);
    };
    const useDecls = (decls, origin, source, display) => {
      for (const [prop, value] of decls) {
        if (prop === 'font-family') { const f = faceOf(value, vars); if (f) addFace(f, origin, source, display); continue; }
        for (const c of coloursOf(value)) addCol(c, whereOf(prop), origin, source);
      }
    };
    for (const p of sample) {
      for (const f of ['head', 'body']) {
        const html = p[f]; const source = p.src + '/' + f + '.html';
        for (const t of tagsOf(html, 'link')) {
          const rel = (attrOf(t.tag, 'rel') || '').toLowerCase(); const href = attrOf(t.tag, 'href') || '';
          if (!rel.includes('stylesheet') || !/fonts\.googleapis\./i.test(href) || seenLinks.has(href)) continue;
          seenLinks.add(href);
          for (const fam of googleFamilies(href)) addFace(fam, 'template-stylesheet', source, false);
        }
        for (const b of blocksOf({ head: f === 'head' ? html : '', body: f === 'body' ? html : '' })) {
          const k = keyOf(b.css);
          const origin = shared.has(k) ? 'template-stylesheet' : 'inline';
          if (shared.has(k)) { if (seenShared.has(k)) continue; seenShared.add(k); }
          for (const r of parseCss(b.css, new Map())) {
            const heading = r.sel.split(',').some((s) => /(^|[\s>+~])h[12](?![\w-])/i.test(s));
            const decls = r.decls;
            for (const [prop, value] of decls) {
              if (prop === 'font-family') { const fc = faceOf(value, vars); if (fc) addFace(fc, origin, source, heading); }
              else for (const c of coloursOf(value)) addCol(c, whereOf(prop), origin, source);
            }
          }
        }
        const bare = html.replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
        for (const m of bare.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) useDecls(declsOfAttr(m[1] ?? m[2] ?? ''), 'inline', source, false);
        if (f === 'body') for (const m of bare.matchAll(/\s(?:fill|stroke|stop-color|bgcolor|color)\s*=\s*"(#[0-9a-f]{3,8})"/gi)) for (const c of coloursOf(m[1])) addCol(c, 'other', 'inline', source);
      }
    }
    const rank = (a, b) => b.count - a.count || a.value.localeCompare(b.value) || a.origin.localeCompare(b.origin);
    let displayDone = false;
    const fontList = [...faces.values()].sort((a, b) => (b.display - a.display) || rank(a, b));
    for (const f of fontList) {
      const o = { value: f.value, count: f.count };
      if (f.display && !displayDone) { o.role = 'display'; displayDone = true; }
      d.brand.fonts.push({ ...o, origin: f.origin, source: f.source });
    }
    for (const c of [...cols.values()].sort(rank)) {
      const where = WHERE_ORDER.reduce((best, w) => ((c.tally[w] || 0) > (c.tally[best] || 0) ? w : best), 'other');
      const o = { value: c.value, count: c.count, where, origin: c.origin, source: c.source };
      if (c.value === '#ffffff') o.flag = 'white'; else if (c.value === '#000000') o.flag = 'black';
      d.brand.colours.push(o);
    }

    // photos, logo
    const photos = []; const seenPhoto = new Set(); let logo = null;
    for (const p of sample) {
      const source = p.src + '/head.html';
      for (const t of tagsOf(p.head, 'meta')) {
        if ((attrOf(t.tag, 'property') || '').toLowerCase() !== 'og:image') continue;
        const v = absUrl(attrOf(t.tag, 'content') || '', p.url);
        if (!v || seenPhoto.has(v)) continue;
        seenPhoto.add(v);
        d.brand.photos.push({ value: v, kind: 'og', file: decodeURIComponent((v.split('?')[0].split('/').pop()) || ''), ownHost: hostOf(v) === ownHost, source });
      }
      const chrome = [...rangesOf(p.body, 'header'), ...rangesOf(p.body, 'nav')]; const foot = rangesOf(p.body, 'footer');
      for (const t of tagsOf(p.body, 'img')) {
        const raw = attrOf(t.tag, 'src') && !/^data:/i.test(attrOf(t.tag, 'src')) ? attrOf(t.tag, 'src') : attrOf(t.tag, 'data-src');
        if (!raw || /^data:/i.test(raw)) continue;
        const v = absUrl(raw, p.url);
        const place = inRange(foot, t.index) ? 'footer' : inRange(chrome, t.index) ? 'header' : 'main';
        if (place === 'header' && !logo) logo = { value: v, alt: attrOf(t.tag, 'alt') || '', kind: 'img', source: p.src + '/body.html' };
        if (seenPhoto.has(v)) continue;
        seenPhoto.add(v);
        const o = { value: v, kind: 'img', alt: attrOf(t.tag, 'alt') || '' };
        const w = attrOf(t.tag, 'width'); if (w) o.width = w;
        let file = ''; try { file = decodeURIComponent(new URL(v).pathname.split('/').pop() || ''); } catch { /* keep blank */ }
        photos.push({ ...o, file, place, ownHost: hostOf(v) === ownHost, source: p.src + '/body.html' });
      }
      if (!logo) {
        const ic = tagsOf(p.head, 'link').find((t) => /(^|\s)(shortcut icon|icon|apple-touch-icon)(\s|$)/i.test(attrOf(t.tag, 'rel') || ''));
        if (ic && attrOf(ic.tag, 'href')) logo = { value: absUrl(attrOf(ic.tag, 'href'), p.url), alt: '', kind: 'icon', source };
      }
    }
    const placeRank = { main: 0, header: 1, footer: 2 };
    photos.sort((a, b) => placeRank[a.place] - placeRank[b.place]);
    d.brand.photos.push(...photos.slice(0, PHOTO_CAP));
    if (logo) d.brand.logo.push(logo);

    // menu and voice come from the home page
    const lead = home || sample[0];
    const nav = /<nav\b[\s\S]*?<\/nav>/i.exec(lead.body);
    if (nav) d.menu.push(...parseMenu(nav[0], lead.src + '/body.html'));
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(lead.body);
    if (h1 && textOf(h1[1])) d.brand.voice.push({ kind: 'h1', value: textOf(h1[1]), source: lead.src + '/body.html' });
    for (const m of [...lead.body.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].slice(0, 3)) if (textOf(m[1])) d.brand.voice.push({ kind: 'h2', value: textOf(m[1]), source: lead.src + '/body.html' });
    const desc = tagsOf(lead.head, 'meta').find((t) => (attrOf(t.tag, 'name') || '').toLowerCase() === 'description');
    if (desc && attrOf(desc.tag, 'content')) d.brand.voice.push({ kind: 'description', value: attrOf(desc.tag, 'content'), source: lead.src + '/head.html' });

    // platform marks: what tells a brokerage or platform template from the client's own marks (recorded, never judged)
    const mark = (kind, value, source) => { if (value && !d.brand.platform.some((x) => x.kind === kind && x.value === value)) d.brand.platform.push({ kind, value, source }); };
    for (const p of sample) {
      for (const t of tagsOf(p.head, 'meta')) if ((attrOf(t.tag, 'name') || '').toLowerCase() === 'generator') mark('generator', attrOf(t.tag, 'content'), p.src + '/head.html#meta-generator');
      for (const f of ['head', 'body']) {
        const source = p.src + '/' + f + '.html';
        for (const t of tagsOf(p[f], 'link')) if ((attrOf(t.tag, 'rel') || '').toLowerCase().includes('stylesheet')) { const h = hostOf(absUrl(attrOf(t.tag, 'href') || '', p.url)); if (h && h !== ownHost) mark('stylesheet-host', h, source); }
        for (const t of tagsOf(p[f], 'script')) { const s = attrOf(t.tag, 'src'); if (s) { const h = hostOf(absUrl(s, p.url)); if (h && h !== ownHost) mark('script-host', h, source); } }
      }
      for (const r of rangesOf(p.body, 'footer')) for (const line of decode(p.body.slice(r[0], r[1]).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?(?:p|div|li|ul|ol|br|section|footer|h[1-6]|tr|td|table|nav|address)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')).split('\n')) {
        const t = line.replace(/\s+/g, ' ').trim();
        if (t && t.length <= 200 && POWERED.test(t) && d.brand.platform.filter((x) => x.kind === 'powered-by').length < 8) mark('powered-by', t, p.src + '/body.html');
      }
    }
    const hdr = home && home.resp && home.resp.headers && home.resp.headers['x-powered-by'];
    if (hdr) mark('header', String(hdr), home.src + '/response.json#headers.x-powered-by');
  };

  // which snapshot: --snapshot DIR, else the newest dated folder beside the run folder. A set-aside path is never opened.
  if (snapshot) {
    let candidates = [];
    if (snapshot === 'auto') {
      const base = path.join(run, '..', 'snapshots');
      try { candidates = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory() && isDateFolder(e.name)).map((e) => e.name).sort(newestFirst).map((n) => path.join(base, n)); } catch { candidates = []; }
    } else candidates = [path.resolve(snapshot)];
    let read = false;
    for (const dir of candidates) {
      const label = 'snapshots/' + path.basename(dir);
      if (isSetAside(dir)) { d.excluded.push({ path: label, match: 'set-aside' }); continue; }
      if (!isDateFolder(path.basename(dir))) { d.unreadable.push({ path: label, error: 'not a dated folder (YYYY-MM-DD): never read' }); continue; }
      const m = excludedBy(dir, excludes);
      if (m !== null) { d.excluded.push({ path: label, match: m }); continue; }
      let ok = false; try { ok = fs.statSync(dir).isDirectory(); } catch { ok = false; }
      if (!ok) continue;
      if (!hasPages(dir)) { d.unreadable.push({ path: label, error: 'snapshot holds no pages' }); continue; }
      try { readSnapshot(dir, label); read = true; } catch (e) { d.unreadable.push({ path: label, error: 'snapshot could not be read: ' + e.message }); }
      break;
    }
    if (!read) d.absent.push('snapshots');
  }

  // a flat-list audience that is an area name (case-blind, with or without its region) is not an audience: dropped and named in ignored
  const areaNames = new Set(d.areas.flatMap((a) => [a.name, a.region ? a.name + ', ' + a.region : '', a.value].filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().toLowerCase())));
  d.audiences = d.audiences.filter((a) => {
    if (!/#audiences\[\d+\]$/.test(a.source) || !areaNames.has(a.value.trim().toLowerCase())) return true;
    d.ignored.push(a.source + ': "' + a.value + '" is an area name, not an audience');
    return false;
  });

  // the media folder (--media): credits.json is an input like any other file read; a picture left out is named in unreadable
  if (media) { if (media.input) d.inputs.push(media.input); d.unreadable.push(...media.unreadable); }

  // given facts (--facts): the given fact wins over the run folder's; the old value is named in ignored. Never cut by the cap.
  for (const f of facts) {
    const legal = /^legal\.(.+)$/.exec(f.key);
    if (legal) {
      // a run row of the same id (named "ID" or "legal.ID") gives way: one row per id, the old one named in ignored
      const bare = (id) => String(id).replace(/^legal\./, '');
      d.legal = d.legal.filter((l) => {
        if (l.how === 'given' || bare(l.id) !== legal[1]) return true;
        if (JSON.stringify(l.value) !== JSON.stringify(f.value)) d.ignored.push('legal.' + legal[1] + ' (' + l.source + '): ' + JSON.stringify(l.value) + ' replaced by a given fact (' + f.source + ')');
        return false;
      });
      d.legal.push({ id: legal[1], text: f.value, value: f.value, source: f.source, how: 'given' });
      continue;
    }
    const old = d.client[f.key];
    // the run folder gives some keys as a list (socials): name each old value and source
    const was = Array.isArray(old) ? { value: old.map((x) => (x && typeof x === 'object' && 'value' in x ? x.value : x)), source: old.map((x) => x && x.source).filter(Boolean).join(', ') } : old;
    if (was && JSON.stringify(was.value) !== JSON.stringify(f.value)) d.ignored.push('client.' + f.key + ' (' + was.source + '): ' + JSON.stringify(was.value) + ' replaced by a given fact (' + f.source + ')');
    d.client[f.key] = { value: f.value, source: f.source, how: 'given' };
  }

  // order and cap
  d.phrases.sort((p, q) => (q.volume ?? -1) - (p.volume ?? -1) || p.text.localeCompare(q.text));
  const size = () => Buffer.byteLength(JSON.stringify(d, null, 2));
  const trim = (key, list, floor = 0) => {
    let n = 0;
    while (size() > cap && list.length > floor) { const k = Math.min(list.length - floor, Math.max(1, Math.floor(list.length * 0.1))); list.splice(list.length - k, k); n += k; }
    if (n) d.cut[key] = (d.cut[key] || 0) + n;
  };
  // phrases are cut from the end (lowest volume first), but the first phrase of every audience and place pair stays, and so do at least PHRASE_FLOOR
  const trimPhrases = () => {
    const first = new Set(); const kept = new Set();
    for (const p of d.phrases) { const k = (p.audience || '') + '|' + (p.place || ''); if (!first.has(k)) { first.add(k); kept.add(p); } }
    let n = 0;
    while (size() > cap) {
      const cutable = d.phrases.filter((p) => !kept.has(p));
      const room = Math.min(cutable.length, d.phrases.length - PHRASE_FLOOR);
      if (room <= 0) break;
      const drop = new Set(cutable.slice(-Math.min(room, Math.max(1, Math.floor(cutable.length * 0.1)))));
      d.phrases = d.phrases.filter((p) => !drop.has(p));
      n += drop.size;
    }
    if (n) d.cut.phrases = n;
  };
  // The cut order (department head, 2026-12-13): the existing pages and the menu are what the page list is built from, so they go last.
  // Never cut: menu, client facts, areas, audiences, rivals.
  if (size() > cap) {
    trim('photos', d.brand.photos, PHOTO_FLOOR);
    trimPhrases();
    trim('photos', d.brand.photos);
    trim('notes', d.notes);
    trim('reviews', d.reviews);
    trim('existingPages', d.existingPages);
  }
  if (Object.keys(d.cut).length) d.cut.capBytes = cap;
  return d;
}

export function main(argv) {
  const o = { exclude: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--exclude') o.exclude.push(argv[++i]);
    else if (k === '--no-snapshot') o.noSnapshot = true;
    else if (['--run', '--client', '--out', '--cap', '--snapshot', '--orders', '--facts', '--media'].includes(k)) o[k.slice(2)] = argv[++i];
    else { console.error('gather: unknown argument ' + k); return 2; }
  }
  if (!o.run || !o.out || o.exclude.some((e) => !e)) { console.error('usage: node gather.mjs --run PEWP_DIR [--client DIR] [--exclude TEXT]... [--cap BYTES] [--snapshot DIR | --no-snapshot] [--orders FILE.md] [--facts FILE.json] [--media DIR] --out digest.json'); return 2; }
  if (!fs.existsSync(o.run) || !fs.statSync(o.run).isDirectory()) { console.error('gather: run folder not found: ' + o.run); return 2; }
  if (o.client && (!fs.existsSync(o.client) || !fs.statSync(o.client).isDirectory())) { console.error('gather: client folder not found: ' + o.client); return 2; }
  let mediaRead = null;
  if (o.media !== undefined) {
    if (!fs.existsSync(o.media) || !fs.statSync(o.media).isDirectory()) { console.error('gather: media folder not found: ' + o.media); return 2; }
    mediaRead = readMedia(path.resolve(o.media));
    if (mediaRead.error) { console.error(mediaRead.error); return 1; }
  }
  const cap = o.cap === undefined ? DEFAULT_CAP : Number(o.cap);
  if (!Number.isFinite(cap) || cap < 500) { console.error('gather: --cap is a number of bytes, 500 or more'); return 2; }
  let orders = [], facts = [];
  if (o.orders !== undefined) { const r = readOrders(o.orders); if (r.error) { console.error(r.error); return 1; } orders = r.orders; }
  if (o.facts !== undefined) { const r = readFacts(o.facts); if (r.error) { console.error(r.error); return 1; } facts = r.facts; }
  const d = gather({ run: path.resolve(o.run), client: o.client ? path.resolve(o.client) : null, excludes: o.exclude, cap, snapshot: o.noSnapshot ? null : o.snapshot || 'auto', orders, facts, media: mediaRead });
  if (d.inputs.length - (mediaRead && mediaRead.input ? 1 : 0) < 1) { console.error('gather: no input file could be read in ' + o.run); return 1; }
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out, JSON.stringify(d, null, 2) + '\n');
  console.log('digest ' + o.out + ': ' + d.inputs.length + ' files read, ' + d.excluded.length + ' excluded, ' + d.absent.length + ' absent, ' + d.phrases.length + ' phrases' + (Object.keys(d.cut).length ? ', cut ' + JSON.stringify(d.cut) : ''));
  return 0;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = main(process.argv.slice(2));
