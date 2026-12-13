import { PACK_DIR } from './pack.mjs';
import { MOD, goneHref } from './modules.mjs';
// the text of the 25 search pages, as the head's seo-pages folder wrote it (copied verbatim
// into seo-pages/ here). A file is its front matter (between two "---" lines), then the page, then a line "---" and the
// writer's notes (sources, captures, facts), which never ship. md() turns the page's few kinds of block into HTML:
// "## " heads, paragraphs, "- " and "1. " lists, "|" tables, "> " quotes, **bold**, [links](...) and bare https:// sources.
// Lines that tell the builder where a part goes ("# ", "Hero lede:", "Placement:", "Then:") are read here, never shown.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc, curly, FIX_BORROW, licenceLine } from './lib.mjs';
import { PHONE, PHONE_INTL, TEL, SMS } from './phone.mjs';
import { numWord, Cap, nCities, nValleys, CITY } from './places.mjs';
import { expandShared } from './shared-words.mjs';

const DIR = path.join(PACK_DIR, 'seo-pages');
// seoFile(name, { optional }): an absent optional file gives null (no page). Fact tokens are drawn here, for the file's
// own city (the file name, as sell/a city.md, or { city }); f.used is the set of data sources the file's figures came from.
export function seoFile(name, { optional = false, city } = {}) {
  let file = path.join(DIR, name);
  // a fixture city (CINEMA_AREAS_FIXTURE) has no page files: it reads the city it borrows from, with that city's facts
  const fxm = /^(sell|buy|home-value|realtor)\/([a-z-]+)\.md$/.exec(name);
  if (fxm && FIX_BORROW[fxm[2]] && !fs.existsSync(file)) { city = city || FIX_BORROW[fxm[2]]; name = `${fxm[1]}/${FIX_BORROW[fxm[2]]}.md`; file = path.join(DIR, name); }
  if (optional && !fs.existsSync(file)) return null;
  const t = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n/.exec(t);
  if (!m) throw new Error(`seo-pages/${name}: no front matter`);
  const own = city || (/^city:\s*([a-z-]+)\s*$/m.exec(m[1]) || [])[1] || (/^(?:sell|buy|home-value|realtor)\/([a-z-]+)\.md$/.exec(name) || [])[1], used = new Set(), where = `seo-pages/${name}`;
  const fm = Object.fromEntries(m[1].split('\n').map((l) => /^([a-z_]+):\s*(.*)$/.exec(l)).filter(Boolean).map(([, k, v]) => [k, tokens(v.trim(), own, where, used, true)]));
  const rest = t.slice(m[0].length), end = rest.search(/^---$/m), body = tokens(end < 0 ? rest : rest.slice(0, end), own, where, used, false);
  const lede = (/^Hero lede: (.+)$/m.exec(body) || [])[1] || fm.hero_lede || '';
  const h1 = (/^# (?!Opening section)(.+)$/m.exec(body) || [])[1] || '';
  for (const k of ['title', 'meta']) if (!fm[k]) throw new Error(`seo-pages/${name}: no ${k}`);
  return { fm, body, lede, h1, used };
}
// one line of text: links and bare addresses kept aside, the rest escaped, then **bold**; a site link /x/ is made relative
const href = (u, r) => (u.startsWith('/') ? r + u.slice(1) : u);
export function inline(s, r) {
  const keep = [], hold = (h) => `\u0000${keep.push(h) - 1}\u0000`;
  let t = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, a, u) => hold(goneHref(u) ? bold(esc(a)) : `<a href="${esc(href(u, r))}">${bold(esc(a))}</a>`));
  t = t.replace(/https?:\/\/[^\s<>()]+/g, (u) => { const tail = (u.match(/[.,;:]+$/) || [''])[0], v = u.slice(0, u.length - tail.length); return hold(`<a href="${esc(v)}">${esc(v.replace(/^https?:\/\/(?:www\.)?([^/]+).*$/, '$1'))}</a>`) + tail; });   // B (P2-Q1#10): a bare address shows its site, not the whole address
  return unhold(bold(esc(t)).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]));
}
const bold = (h) => h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
const START = /^(#{1,3} |- |\d+\. |\||> )/;
const SKIP = /^(# |Hero lede:|Placement:|Then:)/;
export function md(body, r) {
  const L = body.split('\n'), out = [], used = new Set();
  // B: every head has an id (the "On this page" list links them), unique in its block
  const idOf = (t) => { const s = t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'part'; let id = s, k = 2; while (used.has(id)) id = `${s}-${k++}`; used.add(id); return id; };
  // B (P2-Q1#10): a source line "Name: <address> (read <date>)" links the name, never the bare address
  const named = (x) => x.replace(/^(.+?):\s+(https?:\/\/[^\s<>()]+?)([.,;]?)(?=\s|$)/, (m, a, u, t) => `[${a.replace(/[[\]]/g, '')}](${u})${t}`);
  for (let i = 0; i < L.length;) {
    const l = L[i];
    if (!l.trim() || SKIP.test(l)) { i++; continue; }
    if (/^#{2,3} /.test(l)) { const n = l.startsWith('### ') ? 3 : 2; out.push(`<h${n} id="${idOf(l.slice(n + 1))}">${inline(l.slice(n + 1), r)}</h${n}>`); i++; continue; }
    const run = (re) => { const a = []; while (i < L.length && re.test(L[i])) a.push(L[i++]); return a; };
    if (/^- /.test(l)) { out.push(`<ul>${run(/^- /).map((x) => `<li>${inline(named(x.slice(2)), r)}</li>`).join('')}</ul>`); continue; }
    if (/^\d+\. /.test(l)) { out.push(`<ol>${run(/^\d+\. /).map((x) => `<li>${inline(x.replace(/^\d+\. /, ''), r)}</li>`).join('')}</ol>`); continue; }
    if (l.startsWith('|')) {
      const rows = run(/^\|/).map((x) => x.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      if (!rows[1] || !rows[1].every((c) => /^:?-+:?$/.test(c))) throw new Error(`seo-pages: a table without its head line: ${l}`);
      const head = rows[0];
      out.push(`<div class="art-table cols-${head.length}"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c, r)}</th>`).join('')}</tr></thead><tbody>${rows.slice(2).map((rw) => `<tr>${rw.map((c, k) => `<td data-l="${esc(head[k] || '')}"><span>${inline(c, r)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (l.startsWith('>')) { out.push(`<blockquote><p>${inline(run(/^>/).map((x) => x.replace(/^> ?/, '')).join(' '), r)}</p></blockquote>`); continue; }
    const p = [l]; i++;
    while (i < L.length && L[i].trim() && !START.test(L[i]) && !SKIP.test(L[i])) p.push(L[i++]);
    const t = p.join(' ');
    out.push(t.startsWith('Sources:') ? `<p class="src-note">${srcNw(inline(t, r))}</p>` : `<p>${inline(t, r)}</p>`);
  }
  return curly(out.join('\n'));
}
// the page cut at its "## " heads: [{ h, body }] (the part before the first head has h '')
export function sections(body) {
  const parts = body.split(/^(?=## )/m);
  return parts.map((p) => ({ h: (/^## (.+)$/m.exec(p) || [])[1] || '', body: p }));
}
// VE-W8 (reviewer, 2026-11-30): the city page's own sections (see build.mjs, "own"), one function so a test can reach it
export const CITY_PARA_MAX = 70;
// A figure paragraph (one holding a data-src fact) is followed at once by the source line of its own figures, never one line at the
// section's foot. A city prose paragraph over CITY_PARA_MAX words (about 11 lines on a 390 phone) is cut by the template, at the last
// sentence end before the limit; the .md stays as written. Only ONE sentence over the limit stops the build (the backstop), the error
// naming file, section, count and first words. A hand-written Sources line right after another source line is dropped when it only
// repeats that line's links (Q5-1, VE-W8 rebuilt); one that names another source stays.
// A {{src:<sources.json id>}} token marks a paragraph whose figures are typed by hand (the ACS tables): its source line comes from
// sources.json like a fact's, so no city .md types a census.gov link (Q4-3).
// A date in a source line holds no breakable space, so it never leaves "2026." alone on a line.
const NOT_END = /^(?:[A-Z]|Mr|Mrs|Ms|Dr|St|Mt|Ft|Jr|Sr|No|vs|Blvd|Ave|Rd|Hwy|Inc|Co|Ltd|U\.S)\.$/;
// the cut points of one paragraph's inner html: after a sentence end, outside tags, before a capital, digit, quote or tag
function sentenceCuts(inner) {
  const cuts = []; let vis = '', inTag = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '<') inTag = true;
    if (inTag) { if (ch === '>') inTag = false; continue; }
    if (/\s/.test(ch) && /[.!?][)"\u201d\u2019]?$/.test(vis) && !NOT_END.test(vis.split(/\s+/).pop().replace(/^[("\u201c\u2018]+/, '').replace(/[)"\u201d\u2019]+$/, ''))) {
      let j = i; while (j < inner.length && /\s/.test(inner[j])) j++;
      if (j < inner.length && /[A-Z0-9"\u201c\u2018<]/.test(inner[j])) cuts.push(i);
    }
    vis += ch;
  }
  return cuts;
}
const SENT_MAX_MSG = (where, h, n, l) => `${where}: section "${h}": one sentence of ${n} words (max ${CITY_PARA_MAX}), starts "${l.replace(/<[^>]+>/g, '').slice(0, 50)}"`;
// one <p> over the limit -> pieces of CITY_PARA_MAX words or fewer; [] pieces flagged when a single sentence is over
export function splitPara(l) {
  if (words(l) <= CITY_PARA_MAX) return { pieces: [l], over: null };
  const inner = l.slice(3, -4), cuts = sentenceCuts(inner);
  const sents = []; let from = 0;
  for (const c of cuts) { sents.push(inner.slice(from, c)); from = c; }
  sents.push(inner.slice(from));
  const pieces = []; let cur = '';
  for (const s of sents) {
    const n = words('<p>' + s.trim() + '</p>');
    if (n > CITY_PARA_MAX) return { pieces: [l], over: n };
    if (cur && words('<p>' + (cur + s).trim() + '</p>') > CITY_PARA_MAX) { pieces.push(cur.trim()); cur = s; } else cur += s;
  }
  if (cur.trim()) pieces.push(cur.trim());
  return { pieces: pieces.map((p) => '<p>' + p + '</p>'), over: null };
}
const MO = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?';
const DATE_RE = new RegExp(`\\b(${MO}) (\\d{1,2})(?:, (\\d{4}))?(?![\\d])|\\b(${MO}) (\\d{4})\\b`, 'g');
// the spaces inside a date become no-break spaces (text only, never inside a tag)
export function noBreakDates(l) {
  return l.split(/(<[^>]+>)/).map((t) => (t.startsWith('<') ? t : t.replace(DATE_RE, (m) => m.replace(/ /g, '\u00a0')))).join('');
}
const hrefs = (l) => [...l.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
export function citySections(body, r, shown = new Set(), where = 'city page') {
  const long = [];
  const html = sections(body).filter((x) => x.h).map((x, i) => {
    let prevNote = null;   // the hrefs of the source line just written, null after any other line
    const h = md(x.body, r).split('\n').flatMap((l) => {
      if (l.startsWith('<p class="src-note"')) {
        const hs = hrefs(l);
        if (prevNote && hs.length && hs.every((u) => prevNote.includes(u))) return [];
        prevNote = hs;
        return [noBreakDates(l)];
      }
      prevNote = null;
      const marks = [...l.matchAll(MARK)].map((m) => m[1]);
      l = l.replace(MARK, '');
      let parts = [l];
      if (l.startsWith('<p>') && words(l) > CITY_PARA_MAX) {
        const sp = splitPara(l);
        if (sp.over) long.push(SENT_MAX_MSG(where, x.h, sp.over, l));
        else parts = sp.pieces;
      }
      return parts.flatMap((pl) => {
        const used = new Set([...pl.matchAll(/data-src="([^"]+)"/g)].map((m) => m[1]));
        if (pl === parts[parts.length - 1]) for (const id of marks) used.add(id);
        if (!used.size) return [pl];
        const note = noBreakDates(sourceLine(used, r, { short: true, shown }));
        prevNote = hrefs(note);   // the template's own line follows this paragraph
        return [pl, note];
      });
    }).join('\n');
    return `<section class="sec city-open${i ? ' city-more' : ''}"><div class="wrap"><div class="prose" data-seal="cityProse${i ? i + 1 : ''}">${h}
</div></div></section>`;
  }).join('\n');
  if (long.length) throw new Error(`${long.length} city sentence(s) over ${CITY_PARA_MAX} words:\n${long.join('\n')}`);
  return html;
}
// the home-value pages' shared frame (seo-pages/home-value/_shared.md), cut down in CP2 (plan-B 4) to one link to
// /home-valuation/: siblings must not share a block of text. The page's source line is sourceLine() below.
export function hvShared(city, r) {
  return curly(`<p class="hv-more"><a class="tlink" href="${r}home-valuation/">How a home valuation works, and what citywide numbers can and cannot say about one home</a></p>`);
}

// ---------- data facts ----------
// A figure in a seo-pages file is written {{fact:<path>}}: <path> is a dotted path inside cities.<slug> of data/market.json
// (the city is the file's own city), or extra.<field> inside cities.<slug> of data/market-extra.json. It renders as
// <span data-fact data-value data-src data-date>formatted</span>. An unknown path, a missing extra file or a value that is
// not a figure stops the build. A leaf may be a plain value (today's market-numbers.json shape) or the data lane's
// {value, unit, period, src, url, readAt}.
const DATA = path.join(PACK_DIR, 'data');
const CENSUS_NOTICE = 'This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.';
// a fixture city (CINEMA_AREAS_FIXTURE) has no market figures of its own: it carries the borrowed city's, under its own name
const fixCities = (d) => { if (d?.cities) for (const [s, from] of Object.entries(FIX_BORROW)) if (d.cities[from] && !d.cities[s]) d.cities[s] = { ...structuredClone(d.cities[from]), ...(d.cities[from].name ? { name: CITY[s].name } : {}) }; return d; };
const readData = (f) => { const p = path.join(DATA, f); return fs.existsSync(p) ? fixCities(JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))) : null; };
let MK, MX, SRCS;
const mk = () => { if (MK === undefined) { MK = readData('market.json'); if (!MK) throw new Error('_build/data/market.json is missing: the fact tokens cannot be drawn'); } return MK; };
// a monthly market post draws its figures from its own month's kept snapshot (data/market-months/<ym>.json)
export function withMarket(snap, fn) { const prev = MK; MK = snap; try { return fn(); } finally { MK = prev; } }
const mx = (where) => { if (MX === undefined) MX = readData('market-extra.json'); if (!MX) throw new Error(`${where}: uses an extra fact, but _build/data/market-extra.json is missing`); return MX; };
const sources = () => (SRCS === undefined ? (SRCS = readData('sources.json')) : SRCS);
const ISO = (s) => String(s).replace(/^(\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)$/, '$1/$2');
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthOf = (d) => { const m = /^(\d{4})-(\d\d)/.exec(d); return m ? `${MON[+m[2] - 1]} ${m[1]}` : d; };
const dig = (o, keys) => keys.reduce((v, k) => (v != null && typeof v === 'object' && Object.hasOwn(v, k) ? v[k] : undefined), o);
// the source of a market.json figure: a top-level block (zillow, redfin, ...) named by the path's first key, else zillow
// data-src is the source's id in data/sources.json (the data lane's ids): zillow-zhvi, redfin-city
const SRC_ID = { zillow: 'zillow-zhvi', redfin: 'redfin-city' }, BLOCK = { 'zillow-zhvi': 'zillow', 'redfin-city': 'redfin' };
function srcOf(rel) { const m = mk(); const top = rel[0] in m && rel[0] !== 'cities' && rel.length > 1 ? rel[0] : 'zillow'; const s = m[top]; if (!s) throw new Error(`market.json: no source block "${top}"`); return { src: SRC_ID[top] || top, date: ISO(s.month || s.period || s.read), read: s.read }; }
const srcEntry = (id) => { const s = sources(); if (!s) return null; const list = Array.isArray(s) ? s : Array.isArray(s.sources) ? s.sources : null; return list ? list.find((x) => x.id === id) || null : s[id] || null; };
const longDay = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? `${MON[+m[2] - 1].slice(0, 3)} ${+m[3]}, ${m[1]}` : ''; };
// one figure: { path, value, src, date, read, unit }
export function factOf(city, p, where = 'fact') {
  const keys = p.split('.');
  let leaf, meta;
  if (keys[0] === 'extra') {
    const x = mx(where); const c = x.cities?.[city];
    if (!c) throw new Error(`${where}: market-extra.json has no city "${city}"`);
    leaf = dig(c, keys.slice(1));
    if (leaf === undefined) throw new Error(`${where}: unknown fact path "${p}" (market-extra.json, ${city})`);
    const f = keys[1], sm = x.sources?.[f] || x.meta?.[f] || {};
    meta = { src: sm.src || sm.id, date: ISO(sm.period || ''), read: sm.readAt || sm.read };
  } else {
    const c = mk().cities?.[city];
    if (!c) throw new Error(`${where}: market.json has no city "${city}"`);
    leaf = dig(c, keys);
    if (leaf === undefined) throw new Error(`${where}: unknown fact path "${p}" (market.json, ${city})`);
    meta = srcOf(keys);
  }
  let value = leaf, unit = '';
  if (leaf && typeof leaf === 'object') {
    if (!('value' in leaf) || !['src', 'unit', 'period'].some((k) => k in leaf)) throw new Error(`${where}: "${p}" is a group, not a figure`);
    value = leaf.value; unit = leaf.unit || '';
    const src = leaf.src || meta.src;
    meta = { src, date: ISO(leaf.period || meta.date || ''), read: leaf.readAt || leaf.read || meta.read || (keys[0] === 'extra' ? MX?.read?.[src] : '') };
  }
  if (!(typeof value === 'number' && Number.isFinite(value)) && !(typeof value === 'string' && /^\d{4}-\d\d(-\d\d)?$/.test(value))) throw new Error(`${where}: "${p}" is not a figure (${JSON.stringify(value)})`);
  if (!meta.src || !meta.date) throw new Error(`${where}: "${p}" has no source or period`);
  return { path: p, value, unit, src: meta.src, date: meta.date, read: meta.read || '' };
}
// the format fixed (11:32): money "$1,206,587"; changes signed, one decimal, "%" ("-5.3%", "+8.3%"); shares one
// decimal "%"; counts plain integers; days change signed integer ("+7"); months of supply one decimal; a month "June 2022"
const one = (v) => Number(v).toFixed(1);
const sign = (v, t) => `${v > 0 ? '+' : v < 0 ? '-' : ''}${t}`;
export function fmtFact(f) {
  const v = f.value, k = f.path.split('.').pop(), u = String(f.unit).toLowerCase();
  if (typeof v === 'string') return monthOf(v);
  if (u === 'year') return String(Math.round(v));   // VE-W1: a year ("1995"), never "1,995"
  if (/usd|\$|dollar/.test(u) || (!u && /^zhvi(?!Change)|[vV]alue$|medianSale$|Ago$/.test(k))) return '$' + Math.round(v).toLocaleString('en-US');
  if (/change|yoy/.test(u) || (!u && /YoYpct$|Change\d+y$|^belowPeakPct$/.test(k))) return sign(v, one(Math.abs(v)) + '%');
  if (/pct|%|percent/.test(u) || (!u && /Pct$/.test(k))) return one(v) + '%';
  if (!u && /YoYdays$/.test(k)) return sign(v, String(Math.round(Math.abs(v))));
  if (!u && /^monthsOfSupply$/.test(k)) return one(v);
  if (!u && /^(homesSold|medianDaysOnMarket)$/.test(k)) return Math.round(v).toLocaleString('en-US');
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
}
// VE-W1: one figure of a city as its fact span (the market table), its source added to used; '' when the city has no such figure
export function factHtml(city, p, used) { if (!MOD('marketData')) return ''; try { const f = factOf(city, p, `market table ${city}`); used.add(f.src); return factSpan(f); } catch { return ''; } }
// {{fact:<path>|abs}} shows the size without its sign ("fell by 5.0%": the verb gives the direction);
// data-value stays the signed figure of the data
export const factSpan = (f, abs, city) => `<span data-fact="${esc(f.path)}" data-value="${esc(f.value)}" data-src="${esc(f.src)}" data-date="${esc(f.date)}"${city ? ` data-city="${esc(city)}"` : ''}>${esc(abs ? fmtFact(f).replace(/^[+-]/, '') : fmtFact(f))}</span>`;
// the facts a file used are held aside as \uE000n\uE001 while md() escapes the text, then put back by inline()
const HELD = [];
// {{fact:<city>@<path>}} names its own city (a post on all eleven cities); the span then carries data-city
const TOKEN = /\{\{fact:(?:([a-z][a-z-]*)@)?([A-Za-z0-9_.]+)(\|abs)?\}\}/g, SRC_TOKEN = /\s*\{\{src:([a-z0-9-]+)\}\}/g;
// VE-W8 rebuilt (Q4-3): {{src:<id>}} names a sources.json entry for a paragraph's hand-typed figures; it renders as an empty marker
// span that citySections() takes out again, adding the id to that paragraph's source line
const MARK = /<span data-src-mark="([a-z0-9-]+)"><\/span>/g;
// {{phone}}, {{phone-intl}}, {{tel}} and {{sms}} put her number in page text from its one source (phone.mjs)
const PHONE_TOKEN = /\{\{(phone|phone-intl|tel|sms|licence)\}\}/g, PHONE_FORM = { phone: PHONE, 'phone-intl': PHONE_INTL, tel: TEL, sms: SMS };
// count tags. {{cities}} and {{valleys}} print the count word from the one list (places.mjs),
// {{Cities}} / {{Valleys}} start a sentence, {{cities:n}} prints the digits. A claim the build cannot work out from the data
// carries the size of the city list it was true for: {{cities@11}}. {{set}} prints nothing: it marks a superlative with no
// count word for the check ({{set@11}} when the check cannot work it out). CLAIMS keeps every tagged sentence; claims.mjs checks them after the pages are written.
const COUNT_TOKEN = /\{\{(cities|Cities|valleys|Valleys|set)(:n)?(?:@(\d+))?\}\}/g;
export const CLAIMS = [];
const claimSeen = new Set();
function countTags(s, city, where) {
  for (const line of s.split('\n')) {
    if (!line.includes('{{')) continue;
    for (const sen of line.split(/(?<=[.?!])\s+(?=[A-Z{*_[])/)) {
      const tags = [...sen.matchAll(COUNT_TOKEN)];
      if (!tags.length) continue;
      const key = `${where}|${sen}`;
      if (claimSeen.has(key)) continue;
      claimSeen.add(key);
      const sizes = tags.map((t) => t[3]).filter(Boolean).map(Number);
      CLAIMS.push({ where, city, text: sen, line, size: sizes.length ? Math.min(...sizes) : null });
    }
  }
  return s.replace(COUNT_TOKEN, (_, k, num) => {
    if (k === 'set') return '';
    const n = /^c/i.test(k) ? nCities() : nValleys(), w = num ? String(n) : numWord(n);
    return /^[A-Z]/.test(k) ? Cap(w) : w;
  });
}
// {{census:<TABLE>:<a>[-<b>][/<d>][|n|0]}} draws a census figure from
// data/census-cities.json (cities.<slug>.<TABLE>.<TABLE>_<cell>[0]): cells a..b summed, as a share of cell d (default 1, the table
// total) with one decimal ("43.3%"), |0 with none ("43%"), or |n the sum itself as a count ("24,806"; a median such as 5.2 rooms
// keeps its decimal). It renders as a fact span with data-src census-acs5-<table>, so no census figure is typed by hand
// (census-tokens.mjs made the tokens; proof/census-typed.test.mjs is red on a figure it could still place).
// LINK GAP (areasV 10:43): a short source link that wraps leaves a one-word piece beside the next link inside the 24 px circle
// (/buy/a city/ "Bond Measure G" / "Bond Measure O" at 390); a source link of 32 characters or fewer never wraps.
const srcNw = (h) => h.replace(/<a href="([^"]*)">([^<]{1,32})<\/a>/g, (_, u, a) => `<a class="nw" href="${u}">${a}</a>`);
const CENSUS_TOKEN = /\{\{census:(?:([a-z][a-z-]*)@)?(B\d{5}):(\d+)(?:-(\d+))?(?:\/(\d+))?(?:\|(n|0))?\}\}/g;
let CCD;
export function censusOf(city, t, a, b, d, mode, where = 'census') {
  if (CCD === undefined) CCD = readData('census-cities.json');
  const row = CCD?.cities?.[city]?.[t];
  if (!row) throw new Error(`${where}: census-cities.json has no ${t} for "${city}"`);
  const cell = (k) => { const v = row[t + '_' + String(k).padStart(3, '0')]?.[0]; if (typeof v !== 'number') throw new Error(`${where}: ${t}_${String(k).padStart(3, '0')} missing for "${city}"`); return v; };
  let s = 0; for (let k = +a; k <= +(b || a); k++) s += cell(k);
  const value = mode === 'n' ? s : Math.round((s / cell(+(d || 1))) * 1000) / 10;
  const text = mode === 'n' ? (Number.isInteger(value) ? value.toLocaleString('en-US') : String(value)) : mode === '0' ? Math.round(value) + '%' : value.toFixed(1) + '%';
  const m = /^(\d{4})-(\d{4})$/.exec(CCD.vintage || '');
  return { path: `census.${t}.${a}${b ? '-' + b : ''}${d ? '/' + d : ''}`, value, text, src: 'census-acs5-' + t.toLowerCase(), date: m ? `${m[1]}-01-01/${m[2]}-12-31` : String(CCD.vintage || '') };
}
// marketData off: a line that holds a market figure ({{fact:}}) or a hand-typed sourced figure ({{src:}}) is not written, and a head left with no text goes with it
const MARKET_LINE = /\{\{(?:fact|src):/;
function dropMarketLines(s) {
  if (MOD('marketData') || !MARKET_LINE.test(s)) return s;
  const L = s.split('\n'), out = [];
  for (let i = 0; i < L.length;) {
    if (!/^#{2,3} /.test(L[i])) { if (!MARKET_LINE.test(L[i])) out.push(L[i]); i++; continue; }
    let j = i + 1; while (j < L.length && !/^#{1,3} /.test(L[j])) j++;
    const body = L.slice(i + 1, j), kept = body.filter((x) => !MARKET_LINE.test(x));
    if (kept.length !== body.length && !kept.some((x) => x.trim() && !/^Sources:/.test(x))) { i = j; continue; }
    out.push(L[i], ...kept); i = j;
  }
  return out.join('\n');
}
function tokens(s, city, where, used, plain) {
  s = expandShared(s, city, where);   // J3: a sentence the city pages share is written once (shared-words.mjs), first, so every later token reads it
  s = dropMarketLines(s);
  s = countTags(s, city, where);
  s = s.replace(PHONE_TOKEN, (_, k) => (k === 'licence' ? licenceLine() : PHONE_FORM[k]));
  s = s.replace(SRC_TOKEN, (_, id) => { if (!srcEntry(id)) throw new Error(`${where}: {{src:${id}}} is not in sources.json`); used.add(id); return plain ? '' : `\uE000${HELD.push(`<span data-src-mark="${id}"></span>`) - 1}\uE001`; });
  s = s.replace(CENSUS_TOKEN, (_, own, t, a, b, d, mode) => { const cy = own || city; if (!cy) throw new Error(`${where}: a census token, but the file names no city`); const f = censusOf(cy, t, a, b, d, mode, where); if (!srcEntry(f.src)) throw new Error(`${where}: ${f.src} is not in sources.json`); used.add(f.src); return plain ? f.text : `\uE000${HELD.push(`<span data-fact="${esc(f.path)}" data-value="${esc(f.value)}" data-src="${esc(f.src)}" data-date="${esc(f.date)}"${own ? ` data-city="${esc(own)}"` : ''}>${esc(f.text)}</span>`) - 1}\uE001`; });
  return s.replace(TOKEN, (_, own, p, abs) => { const cy = own || city; if (!cy) throw new Error(`${where}: a fact token, but the file names no city`); const f = factOf(cy, p, where); used.add(f.src); return plain ? (abs ? fmtFact(f).replace(/^[+-]/, '') : fmtFact(f)) : `\uE000${HELD.push(factSpan(f, abs, own)) - 1}\uE001`; });
}
const unhold = (h) => h.replace(/\uE000(\d+)\uE001/g, (_, i) => HELD[+i]);
// the source line of a page's figures: Zillow's citation ("Data Provided by Zillow Group", its terms), Redfin's, and the
// Census Bureau's notice whenever a census figure is shown (its terms; the words from data/sources.json when it has them)
export // VE-W1 2026-11-28: the short form for city pages: one link per source, the ACS tables in one group, so the citation
// lines do not make up most of the text two city pages share (frame share, analyze.mjs)
function shortSourceLine(ids, r, x, m, shown) {
  const parts = [], acs = [], notices = new Set(), reads = new Set(); let zillow = false;
  for (const s of ids) {
    const e = srcEntry(s), rd = longDay(x?.read?.[s] || e?.read);
    if (e?.notice) notices.add(e.notice); else if (/^census/.test(s)) notices.add(CENSUS_NOTICE);
    if (/^census-acs5-/.test(s)) { acs.push({ s, e }); if (rd) reads.add(rd); continue; }
    if (s === 'zillow-zhvi' && m.zillow) { zillow = true; parts.push(`[Zillow](${m.zillow.url}) ${monthOf(m.zillow.month)}`); reads.add(longDay(m.zillow.read)); }
    else if (s === 'redfin-city' && m.redfin) { parts.push(`[Redfin](${m.redfin.url}) ${m.redfin.period.replace(/^(\d{4}-\d\d)-\d\d to (\d{4}-\d\d)-\d\d$/, (y, a, b) => `${monthOf(a).replace(/ \d{4}$/, '')} to ${monthOf(b)}`)}`); reads.add(longDay(m.redfin.read)); }
    else { if (/^zillow/.test(s)) zillow = true; const t = SHORT_NAME[s] || (e?.name || s).replace(/[,(].*$/, '').trim(); parts.push(e?.url ? `[${t}](${e.url})` : t); if (rd) reads.add(rd); }
  }
  if (acs.length) parts.unshift(`Census ACS 2020-2024 ${acs.map((a) => a.e?.url ? `[${a.s.replace(/^census-acs5-/, '').toUpperCase()}](${a.e.url})` : a.s).join(', ')}`);
  if (!parts.length) return '';
  const rd = [...reads].filter(Boolean);
  // VE-W1 draft a: "Nov 28 and Nov 25, 2026", not "Nov 28, 2026 and Nov 25, 2026" (the last date keeps its year)
  const joinDays = (a) => a.length > 1 && a.every((d) => d.slice(-4) === a[0].slice(-4) && /, \d{4}$/.test(d)) ? a.map((d, i) => i < a.length - 1 ? d.replace(/, \d{4}$/, '') : d).join(' and ') : a.join(' and ');
  // VE-W1 round 2 (c): a source's notice stands once per page, at its first use (shown: the page's notices so far)
  const fresh = [...notices].filter((n) => !shown?.has(n)); for (const n of fresh) shown?.add(n);
  return curly(`<p class="src-note">${srcNw(inline('Sources: ' + parts.join('; ') + (rd.length ? ', read ' + joinDays(rd) : '') + '.' + (zillow ? ' Data provided by Zillow Group.' : ''), r))}${fresh.map((n) => ' ' + esc(n)).join('')}</p>`);
}
const SHORT_NAME = { 'ca-dof-e5': 'California DOF E-5', 'census-bps': 'Census building permits', 'zillow-zori': 'Zillow rents' };
export function sourceLine(used, r = '', opt = {}) {
  const m = mk(), parts = [], notices = new Set(), x = readData('market-extra.json');
  if (opt.short) return shortSourceLine([...used].map((u) => SRC_ID[u] || u).filter((u, i, a) => a.indexOf(u) === i).sort(), r, x, m, opt.shown);
  for (const s of [...used].map((u) => SRC_ID[u] || u).filter((u, i, a) => a.indexOf(u) === i).sort()) {
    const e = srcEntry(s);
    if (e?.notice) notices.add(e.notice); else if (/^census/.test(s)) notices.add(CENSUS_NOTICE);
    if (s === 'zillow-zhvi' && m.zillow) parts.push(`[Zillow Home Value Index](${m.zillow.url}), ${monthOf(m.zillow.month)}, read ${longDay(m.zillow.read)}. Data Provided by Zillow Group`);
    else if (s === 'redfin-city' && m.redfin) parts.push(`[Redfin Data Center](${m.redfin.url}), homes sold ${m.redfin.period.replace(/^(\d{4}-\d\d)-\d\d to (\d{4}-\d\d)-\d\d$/, (y, a, b) => `${monthOf(a).replace(/ \d{4}$/, '')} to ${monthOf(b)}`)}, read ${longDay(m.redfin.read)}`);
    else { const rd = longDay(x?.read?.[s]); const t = (e?.citation || e?.name || s).replace(/^Source:\s*/, ''); parts.push(e?.url ? `[${t.replace(/[[\]]/g, '')}](${e.url})${rd ? ', read ' + rd : ''}` : `${t}${rd ? ', read ' + rd : ''}`); }
  }
  if (!parts.length) return '';
  return curly(`<p class="src-note">${srcNw(inline('Sources: ' + parts.join('; ') + '.', r))}${[...notices].map((n) => ' ' + esc(n)).join('')}</p>`);
}
// the fact grid of one city for one intent ('sell', 'buy', 'value', 'city'): figures that exist in the data, grouped by source
const GRID = {
  sell: ['zhvi', 'zhviChange1y', 'belowPeakPct', 'redfin.medianSale', 'redfin.medianSaleYoYpct', 'redfin.homesSold', 'redfin.homesSoldYoYpct', 'redfin.medianDaysOnMarket', 'redfin.saleToListPct', 'redfin.shareSoldAboveListPct', 'redfin.monthsOfSupply'],
  buy: ['zhvi', 'zhviChange1y', 'zhviChange5y', 'redfin.medianSale', 'redfin.medianDaysOnMarket', 'redfin.saleToListPct', 'redfin.shareSoldAboveListPct', 'redfin.monthsOfSupply'],
  city: ['zhvi', 'zhviChange1y', 'redfin.medianSale', 'redfin.homesSold', 'redfin.medianDaysOnMarket', 'redfin.monthsOfSupply'],
  value: ['zhvi', 'zhviYearAgo', 'zhviChange1y', 'zhviChange5y', 'peak.value', 'belowPeakPct', 'redfin.medianSale', 'redfin.medianSaleYoYpct', 'redfin.homesSold', 'redfin.medianDaysOnMarket', 'redfin.saleToListPct'],   // merge: the rewritten home-value pages
};
GRID.value = GRID.sell;
const LABEL = { zhvi: 'Typical home value', zhviChange1y: 'Change in one year', zhviChange5y: 'Change in five years', belowPeakPct: 'Compared with the peak', 'redfin.medianSale': 'Median sale price', 'redfin.medianSaleYoYpct': 'Median sale, change in a year', 'redfin.homesSold': 'Homes sold', 'redfin.homesSoldYoYpct': 'Homes sold, change in a year', 'redfin.medianDaysOnMarket': 'Median days on the market', 'redfin.saleToListPct': 'Sale price to list price', 'redfin.shareSoldAboveListPct': 'Homes sold above list price', 'redfin.monthsOfSupply': 'Months of supply' };
export function facts(city, intent, seal = '') {
  if (!MOD('marketData')) return { html: '', used: new Set(), count: 0 };
  const list = GRID[intent]; if (!list) throw new Error(`facts(): no grid for intent "${intent}"`);
  const c = mk().cities?.[city]; if (!c) throw new Error(`facts(): market.json has no city "${city}"`);
  const used = new Set(), by = {};
  for (const p of list) { if (dig(c, p.split('.')) === undefined) continue; const f = factOf(city, p, `facts(${city}, ${intent})`); used.add(f.src); (by[f.src] ||= []).push(f); }
  const x = readData('market-extra.json')?.cities?.[city] || {};   // extras that carry their own label join the grid
  for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object' && v.label && (!v.intents || v.intents.includes(intent))) { const f = { ...factOf(city, `extra.${k}`, `facts(${city}, ${intent})`), label: v.label }; used.add(f.src); (by[f.src] ||= []).push(f); }
  const head = { 'zillow-zhvi': `Zillow: every home, ${monthOf(mk().zillow?.month || '')}`, 'redfin-city': 'Redfin: the homes that sold' };
  const html = `<div class="hv-stats" data-facts="${esc(intent)}"${seal ? ` data-seal="${seal}"` : ''}>${Object.entries(by).map(([s, fs]) => `<div class="hv-group"><p class="eyebrow">${esc(head[s] || s)}</p><div class="hv-grid">${fs.map((f) => `<div class="hv-stat"><p class="hv-k">${esc(f.label || LABEL[f.path] || f.path)}</p><p class="hv-v">${factSpan(f)}</p></div>`).join('')}</div></div>`).join('')}</div>`;
  return { html, used, count: Object.values(by).flat().length };
}

// a sentence-count-free word count of the text a visitor reads
const words = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').split(/\s+/).filter((w) => /[\w$]/.test(w)).length;
// L5: a city page's answer block: one question and a 40-60 word direct answer that holds the figures as data facts
export function cityAnswer(city, name) {
  if (!MOD('marketData')) return { html: '', used: new Set(), words: 0 };
  const used = new Set(), F = (p) => { const f = factOf(city, p, `city answer ${city}`); used.add(f.src); return factSpan(f); };
  const m = mk(), z = monthOf(m.zillow.month), [a, b] = String(m.redfin.period).split(' to ').map(monthOf);
  // J3 (a): a city Zillow publishes no index for (market.json noSource.zillow) gets the Redfin-only answer; no question asks for a figure the city lacks
  const noZ = !!m.cities?.[city]?.noSource?.zillow;
  const html = noZ
    ? `From ${a.replace(/ \d{4}$/, '')} to ${b}, ${F('redfin.homesSold')} homes sold in ${esc(name)} at a median price of ${F('redfin.medianSale')}, a change of ${F('redfin.medianSaleYoYpct')} on the year before. The median home went under contract in ${F('redfin.medianDaysOnMarket')} days, with ${F('redfin.monthsOfSupply')} months of supply, by Redfin’s count. Zillow publishes no home value index for ${esc(name)}.`
    : `${esc(name)}’s typical home value was ${F('zhvi')} in ${z}, a change of ${F('zhviChange1y')} in one year, by Zillow’s index. From ${a.replace(/ \d{4}$/, '')} to ${b}, ${F('redfin.homesSold')} homes sold in ${esc(name)} at a median price of ${F('redfin.medianSale')}. The median home went under contract in ${F('redfin.medianDaysOnMarket')} days, with ${F('redfin.monthsOfSupply')} months of supply, by Redfin’s count.`;
  const n = words(html);
  if (n < 40 || n > 60) throw new Error(`city answer ${city}: ${n} words, not 40 to 60`);
  return { html, used, words: n };
}
// a city page's answer block. Each city answers ONE question, the one on which its own data
// stands furthest from the other cities' (rank distance from the middle); no two cities get the same question, so no two
// blocks share a sentence frame (the template answer above, one frame with names and numbers swapped, broke the G1 ratchet).
// Every figure is a data fact of data/market.json or market-extra.json, whose sources are in data/sources.json.
// head 15:50: a change is put into words (rose, fell, below, more, fewer), the figure shown without its sign (w.A); the
// span keeps the signed data-value. w.D(p, up, down, level) picks the words by the figure's sign; w.V(p) is its value.
const L5 = [
  ['above', 'redfin.shareSoldAboveListPct', (N, F, t) => [`Do homes in ${N} sell for more than the asking price?`, `${F('redfin.shareSoldAboveListPct')} of the ${N} homes that sold from ${t.a} to ${t.b} closed above their list price, Redfin reports. Taken across every sale, the median buyer paid ${F('redfin.saleToListPct')} of the asking price, and the median listing went under contract after ${F('redfin.medianDaysOnMarket')} days.`]],
  ['speed', 'redfin.medianDaysOnMarket', (N, F, t, w) => [`How long does it take to sell a home in ${N}?`, `Half of the ${N} homes that sold between ${t.a} and ${t.b} went under contract within ${F('redfin.medianDaysOnMarket')} days of listing, by Redfin’s count; the other half took longer. ${w.D('redfin.medianDaysOnMarketYoYdays', (x, n) => `That median was ${x} ${n === 1 ? 'day' : 'days'} longer than`, (x, n) => `That median was ${x} ${n === 1 ? 'day' : 'days'} shorter than`, 'That median matched')} in the same months of the previous year, measured over ${F('redfin.homesSold')} sales.`]],
  ['peak', 'belowPeakPct', (N, F, t, w) => [`How far is ${N} below its peak home value?`, `Zillow’s home value index for ${N} reached its high point of ${F('peak.value')} in ${F('peak.month')}. The ${t.z} reading of ${F('zhvi')} ${w.D('belowPeakPct', (x) => `is ${x} above`, (x) => `is ${x} below`, 'matches')} that top, and the index ${w.D('zhviChange1y', (x) => `rose ${x}`, (x) => `fell ${x}`, 'held level')} over the most recent twelve months.`]],
  ['five', 'zhviChange5y', (N, F, t, w) => [`How have ${N} home values changed over five years?`, `Five years before ${t.z}, Zillow put the typical ${N} home at ${F('zhvi5yAgo')}. Its latest estimate is ${F('zhvi')}, so the typical value ${w.D('zhviChange5y', (x) => `rose ${x}`, (x) => `fell ${x}`, 'held level')} over the five years. Measured over one year instead, the same index ${w.D('zhviChange1y', (x) => `rose ${x}`, (x) => `fell ${x}`, 'held level')}, starting from ${F('zhviYearAgo')}.`]],
  ['types', (c, x) => x.condoValue?.value / x.houseValue?.value, (N, F, t) => [`What does a house cost next to a condo in ${N}?`, `Zillow keeps separate indexes for houses and for condos. For ${t.z}, a typical single-family house in ${N} was valued at ${F('extra.houseValue')}, and a typical condo or co-op at ${F('extra.condoValue')}. Its index that blends every home type stood at ${F('zhvi')}.`]],
  ['rent', (c, x) => x.typicalRent?.value / c.zhvi, (N, F, t) => [`What does it cost to rent a home in ${N}?`, `Zillow’s observed rent index puts the typical asking rent in ${N} at ${F('extra.typicalRent')} a month for ${t.month('typicalRent')}. Set beside it, the city’s typical home value is ${F('zhvi')}, and Freddie Mac’s survey for the week of ${t.day('rate30y')} had the 30-year fixed mortgage rate at ${F('extra.rate30y')}.`]],
  ['supply', 'redfin.monthsOfSupply', (N, F, t, w) => [`How much inventory is there in ${N}?`, `Redfin measures inventory as months of supply: how long the homes listed would last at the recent pace of sales. For ${N} the figure was ${F('redfin.monthsOfSupply')} months over ${t.a} to ${t.b}, a stretch in which ${F('redfin.homesSold')} homes sold, ${w.D('redfin.homesSoldYoYpct', (x) => `${x} more than`, (x) => `${x} fewer than`, 'as many as')} a year earlier.`]],
  ['volume', 'redfin.homesSoldYoYpct', (N, F, t, w) => [`Are more or fewer homes selling in ${N} than last year?`, `Sales volume in ${N} ${w.D('redfin.homesSoldYoYpct', (x) => `rose ${x}`, (x) => `fell ${x}`, 'held level')} year over year, with ${F('redfin.homesSold')} closings from ${t.a} through ${t.b} in Redfin’s data. Over those months the median sale price was ${F('redfin.medianSale')}, ${w.D('redfin.medianSaleYoYpct', (x) => `${x} higher than`, (x) => `${x} lower than`, 'the same as')} in the matching months of the year before.`]],
  ['stock', 'extra.singleDetachedPct', (N, F, t, w) => [`What kind of homes make up ${N}?`, `The California Department of Finance counted ${F('extra.housingUnits')} housing units in ${N} as of ${t.day('housingUnits')}. Single detached houses made up ${F('extra.singleDetachedPct')} of them, ${F('extra.vacancyRatePct')} stood vacant on that date, and the count ${w.D('extra.housingUnitsChange1y', (x) => `grew by ${x} units`, (x) => `shrank by ${x} units`, 'held level')} over the prior year. The estimated population was ${F('extra.population')}.`]],
  ['commute', 'extra.commute60minPlusPct', (N, F, t) => [`How long is the commute from ${N}?`, `Of the ${N} workers who do not work from home, ${F('extra.commuteUnder30minPct')} reach their job in under 30 minutes and ${F('extra.commute60minPlusPct')} spend an hour or more getting there, according to the Census Bureau’s American Community Survey five-year estimates for ${t.raw('commuteUnder30minPct')}.`]],
  ['permits', (c, x) => x.unitsPermitted?.value / x.housingUnits?.value, (N, F, t, w) => [`How much new housing is being approved in ${N}?`, `Building permits issued in ${N} during ${t.raw('unitsPermitted')} covered ${F('extra.unitsPermitted')} new housing units, ${w.V('extra.unitsPermitted1Unit') === w.V('extra.unitsPermitted') ? 'all' : w.V('extra.unitsPermitted1Unit') === 0 ? 'none' : F('extra.unitsPermitted1Unit')} of them single-family homes, by the Census Bureau’s Building Permits Survey. For scale, the state counted ${F('extra.housingUnits')} housing units in the city on ${t.day('housingUnits')}.`]],
  ['price', 'redfin.medianSaleYoYpct', (N, F, t, w) => [`What is the median sale price in ${N}?`, `The middle sale among ${F('redfin.homesSold')} ${N} closings from ${t.a} to ${t.b} came in at ${F('redfin.medianSale')}, ${w.D('redfin.medianSaleYoYpct', (x) => `${x} higher than`, (x) => `${x} lower than`, 'the same as')} a year before. Zillow’s estimate for the typical home, which also counts the houses that did not sell, was ${F('zhvi')} in ${t.z}.`]],
];
// the words helper of one city: F renders a fact span; A the same span with the figure's sign dropped from its text
function l5Words(city, F, where) {
  const V = (p) => factOf(city, p, where).value;
  const A = (p) => F(p).replace(/>([^<]*)<\/span>$/, (m, s) => '>' + s.replace(/^[-+\u2212]/, '') + '</span>');
  const D = (p, up, down, level) => { const v = V(p), x = A(p), n = Math.abs(v); return v > 0 ? up(x, n) : v < 0 ? down(x, n) : level; };
  return { V, A, D };
}
let L5_PICK;
// city -> lens: every (city, lens) pair whose figures exist, scored by how far the city's key figure ranks from the middle of
// the eleven, taken greedily from the highest score (ties: lens order, then slug), each city and each lens once
function l5Pick() {
  if (L5_PICK) return L5_PICK;
  const cs = mk().cities, X = mx('city answer').cities || {}, slugs = Object.keys(cs).sort(), pairs = [];
  L5.forEach(([id, key], li) => {
    const val = (s) => { const v = typeof key === 'function' ? key(cs[s], Object.fromEntries(Object.entries(X[s] || {}).map(([k, o]) => [k, o]))) : key.startsWith('extra.') ? X[s]?.[key.slice(6)]?.value : dig(cs[s], key.split('.')); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
    const has = slugs.filter((s) => val(s) !== null), n = has.length, sorted = [...has].sort((a, b) => val(a) - val(b));
    for (const s of has) { let ok = true; try { const P = (p) => { factOf(s, p, 'city answer'); return '<span>0</span>'; }; L5[li][2]('X', P, l5Time(s), l5Words(s, P, 'city answer')); } catch { ok = false; } if (ok) pairs.push({ s, li, score: n > 1 ? Math.abs(sorted.indexOf(s) - (n - 1) / 2) / ((n - 1) / 2) : 0 }); }
  });
  pairs.sort((p, q) => q.score - p.score || p.li - q.li || (p.s < q.s ? -1 : 1));
  return (L5_PICK = assignQuestions(slugs, (s) => CITY[s].v, pairs));
}
// J3 (a): pairs = every { s, li, score } whose figures exist, best score first. Pass 1 gives each city its best question not yet used by any
// city (as before, so the first 11 keep their picks where they can). Pass 2: a city left over takes a question no city of its OWN valley has;
// when none is free, a same-valley city is moved to another of its questions (augmenting path). No question is ever picked without its figures.
export function assignQuestions(slugs, valleyOf, pairs) {
  const pick = {}, taken = new Set(), ok = new Map();
  for (const p of pairs) { if (!ok.has(p.s)) ok.set(p.s, []); ok.get(p.s).push(p.li); }
  for (const p of pairs) if (pick[p.s] === undefined && !taken.has(p.li)) { pick[p.s] = p.li; taken.add(p.li); }
  const holder = (s, li) => slugs.find((o) => o !== s && valleyOf(o) === valleyOf(s) && pick[o] === li);
  const place = (s, seen) => {
    for (const li of ok.get(s) || []) {
      const h = holder(s, li);
      if (!h) { pick[s] = li; return true; }
      if (seen.has(h)) continue;
      seen.add(h); const was = pick[h]; pick[h] = undefined;
      pick[s] = li;
      if (place(h, seen)) return true;
      pick[h] = was; pick[s] = undefined;
    }
    return false;
  };
  for (const s of slugs) if (pick[s] === undefined && !place(s, new Set())) throw new Error(`city answer: no question left for ${s}`);
  return pick;
}
function l5Time(city) {
  const m = mk(), [a, b] = String(m.redfin.period).split(' to ').map(monthOf), x = (k) => mx('city answer').cities?.[city]?.[k]?.period || '';
  return { a: a.replace(/ \d{4}$/, ''), b, z: monthOf(m.zillow.month), month: (k) => monthOf(x(k)), day: (k) => { const d = /^(\d{4})-(\d\d)-(\d\d)/.exec(x(k)); return d ? `${MON[+d[2] - 1]} ${+d[3]}, ${d[1]}` : x(k); }, raw: (k) => x(k) };
}
export function cityQA(city, name) {
  const used = new Set(), F = (p) => { const f = factOf(city, p, `city answer ${city}`); used.add(f.src); return factSpan(f); };
  const [id, , fn] = L5[l5Pick()[city]], [q, html] = fn(esc(name), F, l5Time(city), l5Words(city, F, `city answer ${city}`));
  const text = html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { id, q, html, text, used, words: words(html) };
}
// the data stamp of a written page, for its sitemap <lastmod>: the sources and periods of its figures, and the newest read
// date among them (null when the page shows no figure)
export function dataStamp(html) {
  const pairs = [...new Set([...html.matchAll(/<span data-fact="[^"]*" data-value="[^"]*" data-src="([^"]+)" data-date="([^"]+)"/g)].map((x) => `${x[1]}:${x[2]}`))].sort();
  if (!pairs.length) return null;
  const m = mk(), x = readData('market-extra.json');
  const reads = pairs.map((p) => { const s = p.split(':')[0]; return m[BLOCK[s]]?.read || x?.read?.[s] || ''; }).filter((d) => /^\d{4}-\d\d-\d\d/.test(d)).sort();
  return { period: pairs.join('|'), date: reads.length ? reads[reads.length - 1].slice(0, 10) : '' };
}
