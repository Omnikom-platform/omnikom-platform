import { T } from './pack.mjs';
// the photo of each new city, from the areas photo table only: an open-licence Commons photo with its
// credit, or her own listing photo, or the default (the dark relief the a city and a city pages already use).
// A photo is never any page's hero twice (D07): a listing photo that is a hero elsewhere is skipped. A missing credit is an error.
//   node city-photos.mjs     asks for each missing photo ONE at a time, stops at the first HTTP 429, and writes
//                                   data/city-photos.json (read by media.mjs, lib.mjs, tiles.mjs and the CREDITS.md writer)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { check429, is429Error } from './http429.mjs';   // 
import { PACK_DIR as HERE, SITE_ROOT } from './pack.mjs';
export const PHOTOS_TSV = path.join(HERE, 'data', 'areas-2026-12', ['photos', 'tsv'].join('.'));
export const PHOTOS_JSON = path.join(HERE, 'data', 'city-photos.json');
export const CACHE = '_build/.deps/city-photos';
const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parsePhotos(text) {
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t')).filter((c) => c[0] !== 'city')
    .map(([city, url = '', licence = '', credit = '', why = '', pos = '']) => ({ city: city.trim(), url: url.trim(), licence: licence.trim(), credit: credit.trim(), why: why.trim(), ...(pos.trim() ? { pos: pos.trim() } : {}) }));
}
// the sources that are a hero already: the first photo of each listing (its page hero) and each neighbourhood's own hero
export const heroSources = (D) => new Set([...D.listings.map((l) => l.photos?.[0]), ...D.neighborhoods.map((n) => n.hero?.file)].filter((f) => f && !f.startsWith(`${CACHE}/`)));   // a city's own chosen photo (the cache file its entry names) is not another page's hero

export function chooseCityPhotos(rows, { cities, heroSources: heroes }) {
  const bySlug = new Map(Object.entries(cities).map(([s, c]) => [slugOf(c.name), s]));
  const out = {}, byCity = {};
  for (const r of rows) { const s = bySlug.get(slugOf(r.city)); if (!s) throw new Error(`photo table: no city "${r.city}" in the city list`); (byCity[s] ||= []).push(r); }
  for (const [s, rs] of Object.entries(byCity)) {
    const name = cities[s].name, alt0 = (r) => r.why.split(';')[0].trim();
    let pick = null;
    for (const r of rs) {
      if (/^https:\/\//.test(r.url)) {
        if (!r.licence) throw new Error(`photo table: ${r.city} has no licence`);
        if (!r.credit) throw new Error(`photo table: ${r.city} has no credit`);
        const ext = (/\.([A-Za-z0-9]+)$/.exec(new URL(r.url).pathname) || [, 'jpg'])[1].toLowerCase();
        pick = { file: `${CACHE}/${s}.${ext}`, url: r.url, ...(widthOf(r.why) ? { width: widthOf(r.why) } : {}), licence: r.licence, credit: r.credit, alt: `${name}, California: ${alt0(r)}`, ...(r.pos ? { pos: r.pos } : {}) }; break;   // pos: the hero's object-position (J6, a city aerial)
      }
    }
    if (!pick) for (const r of rs) {
      if (r.url === 'default' || !r.url) continue;
      const file = r.url.replace(/\s+\(.*$/, '');
      if (heroes.has(file)) continue;
      pick = { file, licence: r.licence, credit: r.credit, alt: `${T("city_photos.file.s01", name)}` }; break;
    }
    const dr = rs.find((r) => r.url === 'default') || rs[0];
    // PHOTO-RETRY (head 2026-12-11 15:35): a passing failure (a timeout, HTTP 429 or 5xx, a network error) is never a final default;
    // a city sat on the relief for a single timed-out try. Only a real answer ("no usable photo: ...") is final. proof/photo-retry.test.mjs
    if (!pick && PASSING.test(dr.why)) throw new Error(`photo table: ${name} is "default" for a passing failure ("${dr.why.slice(0, 80)}"); that is retried, never final: put the photo URL back, or write "no usable photo: <why>"`);
    out[s] = pick || { default: true, reason: dr.why.split(':')[0] };
  }
  return out;
}
// a Commons photo whose file is not on disk (the download was refused) is the default hero, never a failing media step
export function resolvePhotos(chosen, exists = (p) => fs.existsSync(path.join(SITE_ROOT, p))) {
  return Object.fromEntries(Object.entries(chosen).map(([s, e]) => [s, !e.default && e.url && !exists(e.file) ? { default: true, reason: 'photo file not on disk' } : e]));
}
// every chosen photo (not default) whose file is not on disk, as one line each. The media step prints them all and exits 1,
// so a release in a checkout without the cache never ships the relief still in place of the chosen photo. Needs the RAW choice, not CITY_PHOTO.
export const missingPhotoLines = (chosen, exists = (p) => fs.existsSync(path.join(SITE_ROOT, p))) => process.env.CINEMA_OPEN_PARTIAL === '1' ? [] :   // a partial release (a 429 stopped the fetch): a city without its file is the relief still
  Object.entries(chosen).filter(([, e]) => !e.default && e.file && !exists(e.file)).map(([s, e]) => `${s}: ${e.file} missing (run node city-photos.mjs)`);
export const RAW_CITY_PHOTO = fs.existsSync(PHOTOS_JSON) ? JSON.parse(fs.readFileSync(PHOTOS_JSON, 'utf8')) : {};
export const CITY_PHOTO = fs.existsSync(PHOTOS_JSON) ? resolvePhotos(JSON.parse(fs.readFileSync(PHOTOS_JSON, 'utf8'))) : {};
// a city whose own hero is a the old site picture and that has no open photo row is DROPPED: it takes the relief still, like a default city, so no page shows an lp-cdn picture or an empty box
export function markLpDropped(chosen, neighborhoods) {
  for (const n of neighborhoods) if (/lp-cdn\.com/.test(n.hero?.file || '') && !(chosen[n.slug] && !chosen[n.slug].default)) chosen[n.slug] = { default: true, reason: 'lp-cdn picture dropped: no open photo' };
  return chosen;
}
markLpDropped(CITY_PHOTO, JSON.parse(fs.readFileSync(path.join(HERE, 'data.json'), 'utf8')).neighborhoods);
// the file media.mjs resizes into n/<slug> for a city that is in data.json neighborhoods: a chosen photo replaces a missing or relief-still hero (J2 item 6)
export const neighborhoodJobSource = (n, cp) => (cp && !cp.default && cp.file && (!n.hero?.file || /(^|\/)city-stills\//.test(n.hero.file) || /lp-cdn\.com/.test(n.hero.file))) ? cp.file : n.hero?.file;
// the alt of a city's open photo (what the picture shows); '' when the city's hero is not that photo, so the old alt of an old picture is never used
export const cityAlt = (s, neighborhoods, chosen = CITY_PHOTO) => { const cp = chosen[s]; if (!cp || cp.default || !cp.file || !cp.alt) return ''; const n = neighborhoods.find((x) => x.slug === s); return !n || neighborhoodJobSource(n, cp) === cp.file ? cp.alt : ''; };
export const reliefCities = (chosen = CITY_PHOTO) => [T("city_photos.reliefCities.s01"), T("city_photos.reliefCities.s02"), ...Object.entries(chosen).filter(([, e]) => e.default).map(([s]) => s)];

// one request at a time; stops at the first HTTP 429 (or any refusal) and says where
// PHOTO-RETRY: each download waits up to PHOTO_TIMEOUT_MS (90 s; the a city try that failed had the default wait). A timeout or a
// network error is not a refusal: the city is named "retry next run", no file is written (the build shows the relief this once,
// chosenOnDisk), the run goes on to the next city, and the next run asks again because the table keeps the URL.
export const PHOTO_TIMEOUT_MS = 90000;
// HEAD 04:10: thumb when the original is wider than 1920, the original itself when 1920 or narrower (it is already the right size; Commons refuses a thumb that is not smaller). Unknown width: the 1920 thumb.
// The thumb of a Commons original: .../commons/thumb/<a>/<ab>/<name>/1920px-<name>; no query string.
export const thumbUrl = (url, width) => {
  const m = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?!thumb\/)([0-9a-f]\/[0-9a-f]{2})\/([^/?#]+)/.exec(url);
  if (!m) return url;
  if (Number(width) > 0 && Number(width) <= 1920) return `${T("city_photos.m.s01", m[1], m[2])}`;
  return `${T("city_photos.m.s02", m[1], m[2], m[2])}`;
};
// the pixel width a table row writes in its why text ("2430x1664")
export const widthOf = (why) => { const m = /(\d{3,5})x\d{3,5}/.exec(String(why || '')); return m ? Number(m[1]) : undefined; };
const PASSING = /tim(ed|e)[ -]?out|HTTP (429|5\d\d)|network error|ECONN|stopped at HTTP/i;
const passingErr = (e) => e?.name === 'TimeoutError' || e?.name === 'AbortError' || /fetch failed|ECONN|ETIMEDOUT|socket/i.test(String(e?.message || e) + String(e?.cause?.code || ''));
export async function fetchPhotos(entries, { fetch: f = fetch, exists = (p) => fs.existsSync(path.join(SITE_ROOT, p)), write, gapMs = 1500 } = {}) {
  const wr = write || ((p, buf) => { const to = path.join(SITE_ROOT, p); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, buf); });
  const leftFrom = (slug) => Object.entries(entries).filter(([, x]) => !x.default && x.url).map(([k]) => k).filter((k) => !got.includes(k) && !exists(entries[k].file) || k === slug).filter((k, i, a) => a.indexOf(k) === i);   // the keys with no file after a stop (the stopped one first asked and refused)
  const got = [], retry = [], why = {};   // why: the passing failure of each retried city, printed so it is never a guess
  const wErr = (e) => [e?.name, e?.message, e?.cause?.code].filter(Boolean).join(' ').slice(0, 120);
  for (const [slug, e] of Object.entries(entries)) {
    if (e.default || !e.url || exists(e.file)) continue;
    let res, buf;
    try {
      res = await f(thumbUrl(e.url, e.width), { headers: { 'User-Agent': 'OmnikomSiteBuilder/1.0' }, signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) });
    } catch (err) { if (!passingErr(err)) throw err; retry.push(slug); why[slug] = wErr(err); if (gapMs) await new Promise((r) => setTimeout(r, gapMs)); continue; }
    try { await check429(res, e.url); } catch (err) { if (!is429Error(err)) throw err; return { got, retry, stopped: { slug, status: 429, site: err.site }, left: leftFrom(slug) }; }
    if (!res.ok) return { got, retry, stopped: { slug, status: res.status }, left: leftFrom(slug) };
    try { buf = Buffer.from(await res.arrayBuffer()); } catch (err) { if (!passingErr(err)) throw err; retry.push(slug); why[slug] = wErr(err); continue; }
    wr(e.file, buf); got.push(slug);
    if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
  }
  return { got, retry, why, stopped: null };
}

if ((() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const D = JSON.parse(fs.readFileSync(path.join(HERE, 'data.json'), 'utf8'));
  const { CITY } = await import('./places.mjs');
  const chosen = chooseCityPhotos(parsePhotos(fs.readFileSync(PHOTOS_TSV, 'utf8')), { cities: CITY, heroSources: heroSources(D) });
  // the choice is the rule applied to the table, so it is written first; the files follow, and a 429 leaves the rest for the next run
  fs.writeFileSync(PHOTOS_JSON, JSON.stringify(chosen, null, 2) + '\n');
  console.log(`city-photos: wrote data/city-photos.json (${Object.keys(chosen).length} cities, ${Object.values(chosen).filter((e) => e.default).length} default)`);
  const res = await fetchPhotos(chosen, { gapMs: 30000 });   // HEAD 03:16: one request per 30 s
  console.log(`city-photos: fetched ${res.got.length}: ${res.got.join(', ') || '(none)'}`);
  if (res.retry.length) console.log(`city-photos: retry next run (timeout or network, no file written; the relief shows this once): ${res.retry.map((s) => s + ' (' + (res.why?.[s] || '?') + ')').join(', ')}`);
  if (res.stopped) { if (res.left) console.log(`city-photos: keys left without a file: ${res.left.join(', ')}`); console.log(res.stopped.site ? `STOP 429: ${res.stopped.site} answered HTTP 429 at ${res.stopped.slug}; nothing more is asked or written` : `city-photos: STOPPED at ${res.stopped.slug}: HTTP ${res.stopped.status}`); process.exit(1); }
}

// the visible credit of every chosen photo, whatever its licence (CC BY, CC BY-SA, CC0, public domain); only the default relief prints none
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
import { licenceUrl, needsModified } from './licence.mjs';
// grading is a change, so a CC BY or CC BY-SA credit says "modified" and links the licence; every credit links the source.
// The source link is the file's Commons page when the entry has one (open-photos.tsv), else the file itself (photos.tsv).
export const creditText = (e) => {
  if (!e || e.default || !e.url || !e.credit) return '';
  const lu0 = (e.licence_url || licenceUrl(e.licence) || '').replace(/^http:\/\/creativecommons\.org/, 'https://creativecommons.org'), lu = /^https:\/\/creativecommons\.org\/licenses\/[^/]+\/[0-9.]+$/.test(lu0 || '') ? lu0 + '/' : lu0 || '';   // table urls come without the closing slash
  return `${escHtml(e.credit)}${needsModified(e.licence) && !/modified/i.test(e.credit) ? ', modified' : ''}${lu ? `, <a href="${escHtml(lu)}" rel="license noopener">licence</a>` : ''}, <a href="${escHtml(e.source_page || e.url)}" rel="noopener">source</a>`;
};
export const creditLine = (e) => { const t = creditText(e); return t ? `<p class="src-note phero-src">Photo: ${t}</p>` : ''; };
