// Pictures (CORE-MEDIA): a small header reader for png, jpeg and webp, the files and credits under client/media, the picture of an
// area, and the figure a words file writes. No dependency; a size that cannot be read is null, never a throw.
import fs from 'node:fs';
import path from 'node:path';
import { stop } from './stop.mjs';
import { esc } from './render.mjs';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ok = (width, height, type) => (width > 0 && height > 0 ? { width, height, type } : null);

function jpegSize(b) {
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    while (p < b.length && b[p] === 0xff) p++;   // fill bytes
    const marker = b[p++];
    if (marker === 0xd9 || marker === 0xda) return null;   // end of image or start of scan before any frame header
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;   // markers with no length
    if (p + 2 > b.length) return null;
    const len = b.readUInt16BE(p);
    if (len < 2) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (sof) return p + 7 <= b.length ? ok(b.readUInt16BE(p + 5), b.readUInt16BE(p + 3), 'jpeg') : null;
    p += len;
  }
  return null;
}

function webpSize(b) {
  if (b.length < 25 || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return b.length >= 30 ? ok(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1, 'webp') : null;
  if (kind === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b.readUInt32LE(21);
    return ok((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, 'webp');
  }
  if (kind === 'VP8 ') return b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a ? ok(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff, 'webp') : null;
  return null;
}

// {width, height, type} for a png, jpeg or webp file's bytes; null for anything else or a file cut before its size
export function imageSize(buf) {
  try {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    if (b.length >= 24 && b.subarray(0, 8).equals(PNG_SIG) && b.toString('latin1', 12, 16) === 'IHDR') return ok(b.readUInt32BE(16), b.readUInt32BE(20), 'png');
    if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
    if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF') return webpSize(b);
    return null;
  } catch { return null; }
}

// a picture reference ("/media/a/b.jpg", "media/a/b.jpg", "a/b.jpg") as the path under client/media
export const relOf = (s) => String(s || '').replace(/^\/+/, '').replace(/^media\//, '');
// a credits row of the client's own picture ("own": true): it keeps its row (G-CREDIT) and its alt (G-ALT), but has no caption and is not on the credits page
export const isOwn = (row) => !!row && row.own === true;
export const creditLine = (row) => {
  if (isOwn(row)) return '';
  const t = row ? [row.author, row.licence].map((x) => String(x || '').trim()).filter(Boolean).join(', ') : '';
  return t ? 'Photo: ' + t : '';
};

function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

export function emptyMedia() { return makeMedia(new Map(), []); }
function makeMedia(sizes, rows, hasCredits = false) {
  const credits = new Map(rows.map((r) => [r.rel, r]));
  return {
    rows, sizes, hasCredits,
    publicRows: rows.filter((r) => !isOwn(r)),   // the rows the credits page lists: a client's own picture is not one
    has: (rel) => sizes.has(rel),
    size: (rel) => sizes.get(rel) || null,
    credit: (rel) => credits.get(rel) || null,
  };
}

// client/media: every file with its size (null when it cannot be read), and credits.json (rows [{file, alt, title, author, licence,
// licenceUrl, sourcePage}]; a bad file or a row that names a file that is not there stops the build, G-CREDIT)
export function readMedia(dir) {
  const sizes = new Map();
  for (const rel of walk(dir)) {
    if (rel === 'credits.json') continue;
    const s = /\.(jpe?g|png|webp)$/i.test(rel) ? imageSize(fs.readFileSync(path.join(dir, rel))) : null;
    sizes.set(rel, s ? { width: s.width, height: s.height } : null);
  }
  const rows = [], f = path.join(dir, 'credits.json');
  if (fs.existsSync(f)) {
    let list;
    try { list = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw stop('G-CREDIT', 'client/media/credits.json cannot be read: ' + e.message); }
    if (!Array.isArray(list)) throw stop('G-CREDIT', 'client/media/credits.json must be a list of rows');
    list.forEach((row, n) => {
      if (!row || typeof row !== 'object' || typeof row.file !== 'string' || !row.file.trim()) throw stop('G-CREDIT', 'client/media/credits.json row ' + (n + 1) + ' has no file');
      const rel = relOf(row.file);
      if (!sizes.has(rel)) throw stop('G-CREDIT', 'client/media/credits.json row ' + (n + 1) + ' names ' + row.file + ', which is not a file under client/media');
      rows.push({ ...row, rel });
    });
  }
  return makeMedia(sizes, rows, fs.existsSync(f));
}

// the picture of an area: client/media/areas/<slug>.jpg, .webp or .png (the first that exists), as the path under client/media
export function areaPicture(media, slug) {
  for (const ext of ['jpg', 'webp', 'png']) { const rel = 'areas/' + slug + '.' + ext; if (media.has(rel)) return rel; }
  return null;
}

// the shape every template picture has: src, alt, width, height ('' when the size cannot be read), and credit when asked for
export function picture(media, src, alt, credit) {
  const s = media.size(relOf(src));
  const p = { src: String(src), alt: String(alt), width: s ? s.width : '', height: s ? s.height : '' };
  if (credit !== undefined) p.credit = credit;
  return p;
}

// ![alt](media/NAME) on a line of its own in a words file
export function figureHtml(alt, url, media) {
  const m = /^media\/(.+)$/.exec(url);
  if (!m || /(^|\/)\.{0,2}(\/|$)/.test(m[1]) || /[\s\\:]/.test(m[1])) throw stop('G-IMG', 'a picture in the words must be ![alt](media/NAME) with a file under client/media, not "' + url + '"');
  const rel = m[1];
  if (!String(alt).trim()) throw stop('G-ALT', 'the picture ' + url + ' in the words has an empty alt');
  if (!media.has(rel)) throw stop('G-ALT', 'the picture ' + url + ' in the words is not a file under client/media');
  const s = media.size(rel);
  if (!s) throw stop('G-IMG', 'the size of the picture ' + url + ' cannot be read (png, jpeg and webp only)');
  const credit = creditLine(media.credit(rel));
  return '<figure class="prose-fig"><img src="/media/' + esc(rel) + '" alt="' + esc(String(alt).trim()) + '" width="' + s.width + '" height="' + s.height + '" loading="lazy" decoding="async">' +
    (credit ? '<figcaption class="credit">' + esc(credit) + '</figcaption>' : '') + '</figure>';
}

// the body of the credits page: one line per row
export function creditsHtml(rows, label = 'Licence') {
  const link = (u, text) => (/^https?:\/\//i.test(String(u || '')) ? '<a href="' + esc(u) + '">' + esc(text) + '</a>' : esc(text));
  return '<ul class="credit-list">\n' + rows.filter((r) => !isOwn(r)).map((r) => '<li><strong>' + esc(r.title || r.rel) + '</strong>' +
    (r.author ? ', by ' + esc(r.author) : '') +
    (r.licence ? '. ' + label + ': ' + link(r.licenceUrl, r.licence) : '') +
    (r.sourcePage ? '. ' + link(r.sourcePage, 'Source') : '') + '</li>').join('\n') + '\n</ul>';
}

// the pictures every built page shows (pages: [{name, text}] of html): each img is a file of this site (no hotlink: no other site, no
// "//" or data: address), carries a width, a height and an alt that is not empty, and a picture from client/media has its row in
// credits.json (it is listed on the credits page). With no credits.json at all the picture is only listed (noCredit, build.json);
// that case stops too once the FACTORY head says so (it adds /photo-credits/ to every example build). Files under /assets/ are the core's own (credited in factory/gen/CREDITS.md).
export function pictureStops(pages, media, noCredit = []) {
  const stops = [], seen = new Set();
  const add = (gate, route, msg) => { if (!seen.has(gate + msg)) { seen.add(gate + msg); stops.push({ gate, route, msg }); } };
  for (const { name, text } of pages) {
    const route = '/' + String(name).replace(/^\/+/, '').replace(/index\.html$/, '');
    for (const m of String(text).matchAll(/<img\b[^>]*>/gi)) {
      const at = (k) => { const a = new RegExp('\\s' + k + '="([^"]*)"', 'i').exec(m[0]); return a ? a[1] : null; };
      const src = at('src') || '';
      if (!/^\/(?!\/)/.test(src)) { add('G-IMG', route, route + ': the picture ' + (src || '(no src)') + ' is not a file of this site (a picture is served from client/media, never linked from elsewhere)'); continue; }
      if (!String(at('alt') || '').trim()) add('G-ALT', route, route + ': the picture ' + src + ' has an empty alt');
      if (!/^\d+$/.test(at('width') || '') || !/^\d+$/.test(at('height') || '')) add('G-IMG', route, route + ': the picture ' + src + ' has no width and height (its size cannot be read: png, jpeg and webp only)');
      if (src.startsWith('/media/')) {
        if (media.credit(relOf(src))) continue;
        if (media.hasCredits) add('G-CREDIT', route, route + ': the picture ' + src + ' has no row in client/media/credits.json (every picture a site shows is on its credits page)');
        else if (!noCredit.includes(src)) noCredit.push(src);
      }
      else if (!src.startsWith('/assets/')) add('G-IMG', route, route + ': the picture ' + src + ' is not under /media/ or /assets/');
    }
  }
  return stops;
}
