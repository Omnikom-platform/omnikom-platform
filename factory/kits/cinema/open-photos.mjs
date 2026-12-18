import { T } from './pack.mjs';
// every picture that used to be copied from her old the old site site is an open-licence Wikimedia Commons photo
// named in data/open-photos.tsv (key, url, licence, credit, source_page, licence_url, why). The table is the only source:
//   node open-photos.mjs   fetches each missing file ONE at a time into .deps/open-photos/, stops at the first HTTP 429
// media.mjs takes OPEN_PHOTO[key].file in place of the lp-cdn file; lib.mjs prints the credit (creditText, city-photos.mjs).
// City n/ keys do not come here: they go through data/areas-2026-12/photos.tsv (city-photos.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchPhotos, widthOf } from './city-photos.mjs';
import { licenceUrl } from './licence.mjs';

import { PACK_DIR as HERE, SITE_ROOT } from './pack.mjs';
export const OPEN_TSV = path.join(HERE, 'data', ['open-photos', 'tsv'].join('.'));
export const OPEN_CACHE = '_build/.deps/open-photos';
export const COMMONS_DIR = path.join(HERE, 'data', 'open-photos-commons');   // the saved Commons API answers (imageinfo extmetadata + categories), one json per file
export const LICENCES = /^(Public domain|CC0|CC BY(-SA)? [0-9]\.[0-9])$/;
export const KEY = /^(b|g|m|l)\/[A-Za-z0-9-]+$/;   // n/ (cities) goes through photos.tsv
// a Commons answer that carries any of these is refused: a personality-rights or trademark warning, a non-free file, an AI picture
export const REFUSE = /Personality[ _]rights|Trademarked|Non-free|AI[- ]generated|Generated[ _]by[ _]AI|Artificial[ _]intelligence[ _]art/i;

export function parseOpen(text) {
  // the header line names the columns (the table has them as key, url, licence, licence_url, credit, source_page, why); without one, the order of the test fixtures
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));
  const cols = lines.find((c) => c[0] === 'key') || ['key', 'url', 'licence', 'credit', 'source_page', 'licence_url', 'why'];
  return lines.filter((c) => c[0] !== 'key').map((c) => Object.fromEntries(['key', 'url', 'licence', 'credit', 'source_page', 'licence_url', 'why'].map((n) => [n, (c[cols.indexOf(n)] ?? '').trim()])));
}
// the same licence written http or https, with or without /deed.en and a closing slash
const normLu = (u) => String(u).replace(/^http:/, 'https:').replace(/\/deed\.[a-z-]+$/i, '').replace(/\/$/, '');
export const titleOf = (url) => { try { return decodeURIComponent(new URL(url).pathname.split('/').pop()); } catch { return ''; } };
// the saved answer of a file: the json in dir that names the file title (underscores or spaces)
export function findSaved(dir, url) {
  const t = titleOf(url); if (!t || !fs.existsSync(dir)) return null;
  const want = [t, t.replace(/_/g, ' '), t.replace(/ /g, '_')];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) { const s = fs.readFileSync(path.join(dir, f), 'utf8'); if (want.some((w) => s.includes(w))) return s; }
  return null;
}
// every error of one row, as text; saved = the text of its saved Commons answer (null = none saved)
export function checkRow(r, saved) {
  const e = [], at = (m) => e.push(`${r.key || '(no key)'}: ${m}`);
  if (!KEY.test(r.key)) at(`key "${r.key}" is not b/<slug>, g/<name>, m/<name> or l/<slug>`);
  if (!/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\//.test(r.url)) at(`${T("open_photos.e.s01", r.url)}`);
  if (!LICENCES.test(r.licence)) at(`licence "${r.licence}" is not Public domain, CC0, CC BY x.x or CC BY-SA x.x`);
  if (!r.credit) at('no credit');
  if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(r.source_page)) at(`source_page is not a commons.wikimedia.org/wiki/File: page: "${r.source_page}"`);
  const lu = licenceUrl(r.licence);
  if (lu && normLu(r.licence_url) !== normLu(lu)) at(`licence_url "${r.licence_url}" is not ${lu}`);
  if (!r.why) at('no why (what the picture shows and why it fits)');
  if (saved == null) at('no saved Commons API answer for this file');
  else {
    const m = REFUSE.exec(saved); if (m) at(`the saved Commons answer carries "${m[0]}"`);
    if (/^CC /.test(r.licence) && !saved.includes(r.licence)) at(`the saved Commons answer does not name the licence "${r.licence}"`);
  }
  return e;
}
export function checkTable(rows, savedOf) {
  const e = [], keys = new Set(), urls = new Set();
  for (const r of rows) {
    e.push(...checkRow(r, savedOf(r)));
    if (keys.has(r.key)) e.push(`${r.key}: two rows for one key`); keys.add(r.key);
    if (urls.has(r.url)) e.push(`${r.key}: the same photo is used for another key`); urls.add(r.url);
  }
  return e;
}
const fileOf = (r) => `${OPEN_CACHE}/${r.key.replace(/\//g, '-')}.${(/\.([A-Za-z0-9]+)$/.exec(new URL(r.url).pathname) || [, 'jpg'])[1].toLowerCase()}`;
// the table may name a post by the first words of its slug ("b/the-same-few-names"): the key is that post's whole manifest key when exactly one slug starts so
const BLOG_SLUGS = (() => { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'data.json'), 'utf8')).blog.map((b) => b.slug); } catch { return []; } })();
export const fullKey = (k, slugs = BLOG_SLUGS) => { if (!k.startsWith('b/') || slugs.includes(k.slice(2))) return k; const c = slugs.filter((s) => s.startsWith(k.slice(2))); return c.length === 1 ? 'b/' + c[0] : k; };
export const chooseOpen = (rows) => Object.fromEntries(rows.map((r) => [fullKey(r.key), { file: fileOf(r), url: r.url, licence: r.licence, credit: r.credit, source_page: r.source_page, licence_url: r.licence_url, ...(widthOf(r.why) ? { width: widthOf(r.why) } : {}), alt: r.why.split(';')[0].trim() }]));
const OPEN_ALL = fs.existsSync(OPEN_TSV) ? chooseOpen(parseOpen(fs.readFileSync(OPEN_TSV, 'utf8'))) : {};
// HEAD 01:28 (a 429 stops the fetch): CINEMA_OPEN_PARTIAL=1 releases with the photos fetched so far; a row with no file is DROPPED, listed here, never a quiet lp-cdn picture
export const OPEN_PHOTO = process.env.CINEMA_OPEN_PARTIAL !== '1' ? OPEN_ALL : (() => {
  const keep = {}, gone = [];
  for (const [k, e] of Object.entries(OPEN_ALL)) { if (fs.existsSync(path.join(SITE_ROOT, e.file))) keep[k] = e; else gone.push(k); }
  if (gone.length) console.error(`open-photos: PARTIAL release: ${gone.length} table rows have no file and are DROPPED: ${gone.join(', ')}`);
  return keep;
})();
// a chosen photo whose file is not on disk is a failing media step, never a quiet lp-cdn picture
export const missingOpenLines = (chosen = OPEN_PHOTO, exists = (p) => fs.existsSync(path.join(SITE_ROOT, p))) => Object.entries(chosen).filter(([, e]) => !exists(e.file)).map(([k, e]) => `${k}: ${e.file} missing (run node open-photos.mjs)`);

if ((() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const errs = checkTable(parseOpen(fs.readFileSync(OPEN_TSV, 'utf8')), (r) => findSaved(COMMONS_DIR, r.url));
  if (errs.length) { console.error(errs.join('\n')); console.error(`open-photos: ${errs.length} table error(s); nothing is fetched`); process.exit(1); }
  const res = await fetchPhotos(OPEN_PHOTO, { gapMs: 30000 });   // HEAD 03:16: thumb when wider than 1920, original when 1920 or narrower (HEAD 04:10); one request per 30 s
  console.log(`open-photos: fetched ${res.got.length}: ${res.got.join(', ') || '(none)'}`);
  if (res.retry.length) console.log(`open-photos: retry next run (timeout or network): ${res.retry.join(', ')}`);
  if (res.stopped) { if (res.left) console.log(`open-photos: keys left without a file: ${res.left.join(', ')}`); console.log(res.stopped.site ? `STOP 429: ${res.stopped.site} answered HTTP 429 at ${res.stopped.slug}; nothing more is asked or written` : `open-photos: STOPPED at ${res.stopped.slug}: HTTP ${res.stopped.status}`); process.exit(1); }
}

// HEAD 01:28: the lp-cdn keys that stay (her own pictures and her brand marks), each with its reason; every other used lp-cdn key needs a table row or is dropped from the release
export const KEEP_WHY = {
  'm/headshot': 'her own photo',
  'm/portraitBrick': 'her own photo, like the headshot',
  'm/portraitPinkStand': 'her own photo, like the headshot',
  'm/portraitDress': 'her own photo, like the headshot',
  'm/portraitPinkSeated': 'her own photo, like the headshot',
  'm/portraitTeal': 'her own photo, like the headshot',
  'm/agentBg': T("open_photos.KEEP_WHY.str"),
  'm/logoDark': 'her brand mark',
  'm/logoLight': 'her brand mark',
};
export const KEEP_LP = Object.keys(KEEP_WHY);
