#!/usr/bin/env node
// gather.mjs: a plain program, no model. A finished audit run folder (and an optional folder of client .md notes) in,
// one digest.json out. Every value carries the file it came from. It never invents and never fills a blank.
// Usage: node gather.mjs --run PEWP_DIR [--client DIR] [--exclude TEXT]... [--cap BYTES] --out digest.json
// Exit: 0 written, 1 nothing readable, 2 usage.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CAP = 60000; // bytes of digest.json
export const NOTE_CHARS = 4000; // most text kept of one client note
const EXPECTED = ['business.json', 'intake-facts.json', 'intake-answers.json', 'targets.json',
  'research/kwp.json', 'research/gsc.json', 'research/serp.json', 'research/clusters.json',
  'research/competitors.json', 'research/social.json', 'research/existing.json', 'research/summary.json'];
const EXTRA_READ = ['research/reviews.json', 'research/brand.json']; // read when present, not expected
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

export function gather({ run, client = null, excludes = [], cap = DEFAULT_CAP }) {
  const d = {
    schema: 'feeder-digest/1',
    client: {}, areas: [], services: [], phrases: [], rivals: [], existingPages: [],
    brand: { colours: [], fonts: [], tone: [], photos: [] },
    reviews: [], legal: [], notes: [],
    inputs: [], excluded: [], absent: [], ignored: [], unreadable: [], cut: {},
  };
  const open = (full, label) => {
    const m = excludedBy(full, excludes);
    if (m !== null) { d.excluded.push({ path: label, match: m }); return null; }
    let st;
    try { st = fs.statSync(full); } catch { return null; }
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch (e) { d.unreadable.push({ path: label, error: e.message }); return null; }
    d.inputs.push({ path: label, size: st.size, mtime: st.mtime.toISOString() });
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
  const addPhrase = (text, volume, source, place) => {
    const t = String(text || '').trim();
    if (!t) return;
    const k = t.toLowerCase();
    const have = phraseIdx.get(k);
    if (have) { if (volume !== null && (have.volume === null || volume > have.volume)) have.volume = volume; return; }
    const p = { text: t, volume, source };
    if (place) p.place = place;
    phraseIdx.set(k, p);
    d.phrases.push(p);
  };
  const note = (text, source) => { if (!blank(text)) d.notes.push({ text: cut(text, NOTE_CHARS), source }); };
  const blocked = (rel, data) => { if (data && /block|fail|error/i.test(String(data.status || '')) && data.blocked) note(rel.replace(/^research\//, '') + ' (' + rel + ') is blocked: ' + cut(data.blocked, 200), rel + '#blocked'); };

  // business.json
  const b = json('business.json').data;
  if (b && typeof b === 'object') {
    const prov = b.provenance && typeof b.provenance === 'object' ? b.provenance : {};
    for (const k of FACT_KEYS) setFact(k, b[k], 'business.json#' + k, typeof prov[k] === 'string' ? { how: prov[k] } : {});
    if (b.market && typeof b.market === 'object') setFact('market', b.market, 'business.json#market');
    const loc0 = Array.isArray(b.locations) ? b.locations[0] : null;
    if (loc0 && loc0.address && typeof loc0.address === 'object') setFact('address', loc0.address, 'business.json#locations[0].address');
    (Array.isArray(b.locations) ? b.locations : []).forEach((l, i) => (Array.isArray(l && l.serviceArea) ? l.serviceArea : []).forEach((a, j) => addArea(a, 'business.json#locations[' + i + '].serviceArea[' + j + ']')));
    (Array.isArray(b.services) ? b.services : []).forEach((s, i) => {
      const o = typeof s === 'string' ? { name: s } : s;
      if (o && !blank(o.name)) d.services.push({ ...o, source: 'business.json#services[' + i + ']' });
    });
    (Array.isArray(b.competitors) ? b.competitors : []).forEach((c, i) => {
      const o = typeof c === 'string' ? { domain: c } : c;
      if (o && (o.domain || o.name)) d.rivals.push({ name: o.name || '', domain: o.domain || '', title: '', source: 'business.json#competitors[' + i + ']' });
    });
    const ex = b.existing && typeof b.existing === 'object' ? b.existing : {};
    setFact('existingSite', ex.site, 'business.json#existing.site');
    if (!blank(ex.businessProfile)) note('Business profile: ' + ex.businessProfile, 'business.json#existing.businessProfile');
    (Array.isArray(ex.socials) ? ex.socials : []).forEach((s, i) => { (d.client.socials ||= []).push({ label: '', value: s, source: 'business.json#existing.socials[' + i + ']' }); });
    const br = b.brand && typeof b.brand === 'object' ? b.brand : {};
    (Array.isArray(br.constraints) ? br.constraints : []).forEach((c, i) => note('Brand constraint: ' + c, 'business.json#brand.constraints[' + i + ']'));
    for (const [k, to] of Object.entries(BRAND_KEYS)) (Array.isArray(br[k]) ? br[k] : []).forEach((v, i) => addAll(d.brand[to], v, 'business.json#brand.' + k + '[' + i + ']'));
    const lg = b.legal;
    if (Array.isArray(lg)) lg.forEach((l, i) => { const v = typeof l === 'string' ? l : l && (l.text || l.value); if (!blank(v)) d.legal.push({ id: (l && l.id) || '', value: v, source: 'business.json#legal[' + i + ']' }); });
    else if (lg && typeof lg === 'object') for (const [k, v] of Object.entries(lg)) if (typeof v === 'string' && !blank(v)) d.legal.push({ id: k, value: v, source: 'business.json#legal.' + k });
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
    addPhrase(c.primaryQuery, volumeOf(c.volume), 'targets.json#clusters[' + i + '].primaryQuery', c.location || '');
    if (!blank(c.location) && /,\s*[A-Za-z]{2}$/.test(c.location)) addArea(c.location, 'targets.json#clusters[' + i + '].location');
  });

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

  // order and cap
  d.phrases.sort((p, q) => (q.volume ?? -1) - (p.volume ?? -1) || p.text.localeCompare(q.text));
  const size = () => Buffer.byteLength(JSON.stringify(d, null, 2));
  const trim = (key, list) => {
    let n = 0;
    while (size() > cap && list.length) { const k = Math.max(1, Math.floor(list.length * 0.1)); list.splice(list.length - k, k); n += k; }
    if (n) d.cut[key] = n;
  };
  if (size() > cap) {
    trim('phrases', d.phrases);
    trim('notes', d.notes);
    trim('existingPages', d.existingPages);
    trim('rivals', d.rivals);
    trim('reviews', d.reviews);
  }
  if (Object.keys(d.cut).length) d.cut.capBytes = cap;
  return d;
}

export function main(argv) {
  const o = { exclude: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--exclude') o.exclude.push(argv[++i]);
    else if (['--run', '--client', '--out', '--cap'].includes(k)) o[k.slice(2)] = argv[++i];
    else { console.error('gather: unknown argument ' + k); return 2; }
  }
  if (!o.run || !o.out || o.exclude.some((e) => !e)) { console.error('usage: node gather.mjs --run PEWP_DIR [--client DIR] [--exclude TEXT]... [--cap BYTES] --out digest.json'); return 2; }
  if (!fs.existsSync(o.run) || !fs.statSync(o.run).isDirectory()) { console.error('gather: run folder not found: ' + o.run); return 2; }
  if (o.client && (!fs.existsSync(o.client) || !fs.statSync(o.client).isDirectory())) { console.error('gather: client folder not found: ' + o.client); return 2; }
  const cap = o.cap === undefined ? DEFAULT_CAP : Number(o.cap);
  if (!Number.isFinite(cap) || cap < 500) { console.error('gather: --cap is a number of bytes, 500 or more'); return 2; }
  const d = gather({ run: path.resolve(o.run), client: o.client ? path.resolve(o.client) : null, excludes: o.exclude, cap });
  if (!d.inputs.length) { console.error('gather: no input file could be read in ' + o.run); return 1; }
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out, JSON.stringify(d, null, 2) + '\n');
  console.log('digest ' + o.out + ': ' + d.inputs.length + ' files read, ' + d.excluded.length + ' excluded, ' + d.absent.length + ' absent, ' + d.phrases.length + ' phrases' + (Object.keys(d.cut).length ? ', cut ' + JSON.stringify(d.cut) : ''));
  return 0;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = main(process.argv.slice(2));
