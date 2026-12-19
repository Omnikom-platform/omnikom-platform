// Speed fix 7 (2026-10-19, PERF-A11Y-AUDIT fix 9): lighter images, made from the files the pages already use.
//   1. a WebP copy beside every JPG in the media manifest (after the grade.mjs swap) and beside the hero posters
//      (ffmpeg libwebp, quality 78); lib.mjs pic() offers them in a <picture> with the JPG as the fallback
//   2. small copies of the logo (200 and 320 px wide) and of the credential badges (80 to 240 px wide), PNG with their
//      transparency, so no logo or badge is sent at more than 1.5x the size it is shown (it was 1.9x to 4x)
//   3. a 1600 px copy of the map still (static/assets/v4/map-still-wide-1600.jpg) for phones
// Nothing is changed in media.json or in the source files; outputs go next to their source in assets/site-media
// (git-ignored) and are made only when missing or older than their source. Needs ffmpeg (as grade.mjs and film.mjs).
// usage: called by lib.mjs at import; `node factory/kits/cinema/slim.mjs --stats` prints the JPG vs WebP bytes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaFile, writeMedia } from './media-io.mjs';

import { PACK_DIR as HERE, SITE_ROOT as SITE } from './pack.mjs';
export const LOGO_W = [200, 320];
export const BADGE_W = [80, 120, 160, 240];
// the phone copy of a city hero: width over height. A phone's hero box is 0.53 to 0.62 as wide as it is high, so 0.66 covers it
const TALL_ASPECT = 0.66;
const fresh = (out, src) => fs.existsSync(out) && fs.statSync(out).size > 0 && fs.statSync(out).mtimeMs >= fs.statSync(src).mtimeMs;
// ffmpeg with a time limit; on a timeout or a failure the half-written file is removed (it would be newer than its source,
// so fresh() would keep it for good)
// a copy under site-media is made only in a media-gen run (temp file renamed over the name, true); a build only
// checks that it exists (false). raw = true: a build input outside site-media (static), made by the build as before
const ff = (args, ms = 120000, raw = false) => { const out = args[args.length - 1]; const make = (tmp) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args.slice(0, -1), tmp], { stdio: 'inherit', timeout: ms }); try { if (raw) { writeMedia(out, make); return true; } return mediaFile(out, make); } catch (e) { throw new Error(`ffmpeg ${e.code === 'ETIMEDOUT' ? `stopped at its ${ms / 1000} s time limit` : e.code === 'ENOENT' ? 'is not on PATH' : `failed (exit ${e.status})`} making ${out}`, { cause: e }); } };
export const webpOf = (p) => p.replace(/\.jpe?g$/i, '.webp');
function toWebp(rel) {
  const a = path.join(SITE, rel), b = path.join(SITE, webpOf(rel));
  if (!fs.existsSync(a)) return false;
  let r = true;
  if (!fresh(b, a) && ff(['-i', a, '-c:v', 'libwebp', '-quality', '78', '-compression_level', '5', b])) r = 'made';
  if (!fs.existsSync(b)) return false;
  // a WebP that came out larger than its JPG is not offered (that photo keeps its JPG at every width)
  return fs.statSync(b).size < fs.statSync(a).size ? r : false;
}
function smaller(rel, w) {
  const a = path.join(SITE, rel), outRel = rel.replace(/-(\d+)\.png$/i, `-${w}.png`), b = path.join(SITE, outRel);
  if (outRel === rel || !fs.existsSync(a)) return null;
  if (!fresh(b, a)) ff(['-i', a, '-vf', `scale=${w}:-2:flags=lanczos`, '-pix_fmt', 'rgba', b]);
  return outRel;
}
// M: the media manifest after the grade swap (lib.mjs). Sets m.webp = { width: path } when every JPG width has a WebP
// copy, and m.small = { width: path } for the logo and the badges. Returns how many files it made.
// LCP on phones (head 17:30, 2026-11-25; PSI mobile, median of 3, 2706 to 3397 ms against a bar of 2500): the first image
// a phone loads. A photo hero goes to a phone held upright as its own copy (pic() option phone): cut from the photo's
// smallest JPG at least 1000 px high (else its largest), at the hero's own horizontal object-position, as wide as
// `aspect` times its height (0.66 covers a full hero box on a phone, 0.53 to 0.62 as wide as high; 1 covers a short one),
// no wider than 760 px (a phone 412 css px wide at 1.75x is 721), WebP quality PHONE_Q (lower for a detailed photo, below). It replaces the 2026-11-14 city
// copies (graded/n/*-tall, quality 78, up to 128 KB), and covers the film stills (/buy/ sent a phone its 1280 px landscape
// frame, 118 KB) and the relief heroes (220 to 236 KB JPG). Made when missing or older than the photo; under
// assets/site-media/phone/ so no other step's clean-up touches it.
// the first image a phone loads must stay under launch-check's PHONE_FIRST_MAX (110 KB): the map still copy aims at 108 KB
const STILL_BYTES = 108 * 1024;
export const HOME_PHONE = 'assets/site-media/phone/hero/hero-tall.webp';
export const PHONE_Q = 70, PHONE_Q_MIN = 40, PHONE_BYTES = 60 * 1024;   // launch-check's gate is PHONE_HERO_MAX, 64 KB (head 21:02: a hero at most about 60 KB)
export function phoneCopy(m, key, x = 50, aspect = TALL_ASPECT) {
  const jp = Object.keys(m.src).map(Number).filter((w) => /\.jpe?g$/i.test(m.src[w])).sort((a, b) => a - b);
  if (!jp.length) return null;
  const w = jp.find((v) => Math.round(m.h * v / m.w) >= 1000) || jp[jp.length - 1], a = path.join(SITE, m.src[w]);
  if (!fs.existsSync(a)) return null;
  const base = `assets/site-media/phone/${key.replace(/[^a-z0-9/-]/gi, '-')}-${Math.round(x)}-${Math.round(aspect * 100)}`, jpg = `${base}.jpg`, webp = `${base}.webp`;
  const cw = `min(iw\\,trunc(ih*${aspect}/2)*2)`, vf = `crop=${cw}:ih:(iw-${cw})*${x / 100}:0,scale=min(iw\\,760):-2:flags=lanczos`;
  if (!fresh(path.join(SITE, jpg), a)) ff(['-i', a, '-vf', vf, '-q:v', '4', path.join(SITE, jpg)]);
  // a detailed photo (a city, the /sell/ pool) comes out past PHONE_BYTES at PHONE_Q: it steps down 6 at a time, to PHONE_Q_MIN
  const wp = path.join(SITE, webp);
  // a detailed photo still over PHONE_BYTES at the lowest quality is cut narrower (640, 560, then 480 px wide: the a city
  // NAIP aerial is 79 KB at 560 px quality 40 and 58 KB at 480, release 2026-12-10 21:22)
  if (!fresh(wp, a) || fs.statSync(wp).size > PHONE_BYTES) out: for (const pw of [760, 640, 560, 480]) { const v = vf.replace('min(iw\\,760)', `min(iw\\,${pw})`); for (let q = PHONE_Q; q >= PHONE_Q_MIN; q -= 6) { if (!ff(['-i', a, '-vf', v, '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '5', wp])) break out; if (fs.statSync(wp).size <= PHONE_BYTES) break out; } }
  return { jpg, webp };
}
// LCP on phones: the logo as lossless WebP beside each PNG width (the two header PNGs were 71 KB of a phone's first 330)
// LCP (head 21:02, 2026-11-25): a photo whose smallest width is 1280 px or more also gets 800 and 640 px copies (JPG and WebP,
// under assets/site-media/phone/w/), so a phone or a narrow window that is not held upright never loads the 1280 px file
const SMALL_W = [640, 800];
function narrow(key, m) {
  const jp = Object.keys(m.src).map(Number).filter((w) => /\.jpe?g$/i.test(m.src[w])).sort((a, b) => a - b);
  if (!jp.length || jp[0] < 1280 || jp.length !== Object.keys(m.src).length) return 0;
  let made = 0;
  for (const w of SMALL_W) {
    const a = path.join(SITE, m.src[jp[0]]), jpg = `assets/site-media/phone/w/${key.replace(/[^a-z0-9/-]/gi, '-')}-${w}.jpg`, b = path.join(SITE, jpg);
    if (!fs.existsSync(a)) return made;
    if (!fresh(b, a) && ff(['-i', a, '-vf', `scale=${w}:-2:flags=lanczos`, '-q:v', '4', b])) made++;
    m.src[w] = jpg;
  }
  return made;
}
function logoWebp(rel) {
  const a = path.join(SITE, rel), out = rel.replace(/\.png$/i, '.webp'), b = path.join(SITE, out);
  if (out === rel || !fs.existsSync(a)) return null;
  if (!fresh(b, a)) ff(['-i', a, '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', b]);
  if (!fs.existsSync(b)) return null;
  return fs.statSync(b).size < fs.statSync(a).size ? out : null;
}
export function slim(M) {
  let made = 0;
  for (const [k, m] of Object.entries(M)) {
    if (!m || !m.src) continue;
    made += narrow(k, m);
    const jpgs = Object.entries(m.src).filter(([, p]) => /\.jpe?g$/i.test(p));
    if (jpgs.length && jpgs.length === Object.keys(m.src).length) {
      const ok = jpgs.map(([, p]) => { const r = toWebp(p); if (r === 'made') made++; return r; });
      if (ok.every(Boolean)) m.webp = Object.fromEntries(jpgs.map(([w, p]) => [w, webpOf(p)]));
    }
    const widths = /^m\/logo/.test(k) ? LOGO_W : /^a\/\d+$/.test(k) ? BADGE_W : null;
    if (widths) {
      const top = Math.max(...Object.keys(m.src).map(Number)), rel = m.src[top];
      m.small = {};
      for (const w of widths) if (w < top) { const o = smaller(rel, w); if (o) m.small[w] = o; }
      if (/^m\/logo/.test(k)) { m.webpSet = {}; for (const [w, p] of [...Object.entries(m.small), [String(top), rel]]) { const o = logoWebp(p); if (o) m.webpSet[w] = o; } }
    }
  }
  for (const f of ['hero-tall.jpg', 'hero-wide.jpg', 'hero-band.jpg']) if (toWebp(`assets/site-media/hero/${f}`) === 'made') made++;
  // the home hero for a phone held upright (hero-tall.webp is 85 KB, past the 64 KB gate): at most 760 px wide, WebP at most PHONE_BYTES
  { const a = path.join(SITE, 'assets/site-media/hero/hero-tall.jpg'), wp = path.join(SITE, HOME_PHONE);
    if (fs.existsSync(a) && (!fresh(wp, a) || fs.statSync(wp).size > PHONE_BYTES)) { for (let q = PHONE_Q; q >= PHONE_Q_MIN; q -= 6) { if (!ff(['-i', a, '-vf', 'scale=min(iw\\,760):-2:flags=lanczos', '-c:v', 'libwebp', '-quality', String(q), '-compression_level', '5', wp])) break; if (fs.statSync(wp).size <= PHONE_BYTES) break; } made++; } }
  // the map still (stills.mjs, 2400 px): a 1600 px copy for phones, where it is shown about 760 css px wide (it was 1.6x)
  // the still and its copy are inputs in static
  { const src = path.join(HERE, 'static/assets/v4/map-still-wide.jpg'), out = path.join(HERE, 'static/assets/v4/map-still-wide-1600.jpg'); if (fs.existsSync(src) && (!fresh(out, src) || fs.statSync(out).size > STILL_BYTES)) { for (let q = 7; q <= 14; q++) { ff(['-i', src, '-vf', 'scale=1600:-2:flags=lanczos', '-q:v', String(q), out], 120000, true); if (fs.statSync(out).size <= STILL_BYTES) break; } made++; } }
  return made;
}

if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })() && process.argv.includes('--stats')) {
  let j = 0, w = 0, n = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.jpe?g$/i.test(e.name) && fs.existsSync(webpOf(p))) { j += fs.statSync(p).size; w += fs.statSync(webpOf(p)).size; n++; } } };
  walk(path.join(SITE, 'assets', 'site-media'));
  console.log(`slim: ${n} JPGs with a WebP copy; JPG ${(j / 1048576).toFixed(1)} MB, WebP ${(w / 1048576).toFixed(1)} MB (${Math.round(100 - 100 * w / j)} % smaller)`);
}
