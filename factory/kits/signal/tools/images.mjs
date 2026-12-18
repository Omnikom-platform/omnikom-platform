// Responsive images for the build: every JPEG/PNG photo the pages use gets WebP copies (320 to 1600 px wide, never wider than the source)
// and an AVIF copy of every step, made once with ffmpeg (installed by winget; no npm image library) into .img-cache/ and copied to
// dist/assets/img/. html() then wraps each photo in <picture>: an AVIF <source> over the WebP <img srcset>, lazy-loads every image that
// is not the hero, and preloads the hero's AVIF set (a preload with type="image/avif" is skipped by a browser that cannot show it).
// WG-3: `sizes` is never guessed. It comes from src/site-measure.json, where tools/measure-site.mjs stored the rendered width of every
// image slot (the image and its three nearest parents) at many viewport widths; only the full-bleed hero says 100vw.
// The <picture> this file wraps around an image carries no class and is not a parent for the slot key (measure-site.mjs skips it the
// same way); a template's own <picture class="..."> would be a real parent and get only the <source> (none today: the hero box is a
// <div class="hro-photo"> and its CSS uses descendant selectors, so the generated wrapper sits inside it).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let CACHE_READ = null, CACHE = null;   // the pack's cache is only read; new variants are written next to the build notes
export const setCache = (read, write) => { CACHE_READ = read; CACHE = write; };
const FFMPEG = process.env.SIGNAL_FFMPEG || 'ffmpeg';
const WIDTHS = [320, 480, 640, 828, 1024, 1200, 1600];   // 320: card thumbnails; 480-828: phones at DPR 1-2; 1200: the PSI phone (412 px x DPR 2.6 = 1081 px) without jumping to 1600
const AVATAR_WIDTHS = [96, 192, 288];              // round team photos sit in 40-96 px slots: never the 480 px copy
const QUALITY = { 96: 66, 192: 66, 288: 66, 320: 60, 480: 60, 640: 60, 828: 60, 1024: 62, 1200: 62, 1600: 64 };   // WebP quality 60-66 (WG-3)
// AVIF crf per width (libaom, still picture, cpu-used 6). Measured 2026-10-29 on the densest city photo (dense foliage, the hardest photo)
// and two house photos: at 828 px crf 46 is 30-37% of the WebP q60 bytes (dense photo 133,346 -> 49,721 B, under the
// 60 KiB hero LCP budget; RGB SSIM 0.81 vs 0.95 for the WebP on that photo, the foliage goes softer), at 1600 px crf 48 is 23-36%
// (dense photo 586,902 -> 212,404 B). The 45-55% band (crf 42) left that hero at 70 KiB. Faces (avatars) stay finer.
const CRF = { 96: 36, 192: 36, 288: 36, 320: 40, 480: 40, 640: 40, 828: 42, 1024: 44, 1200: 44, 1600: 44 };   // lead 2026-10-29: crf 46/48 read softer (SSIM 0.81 vs 0.95 WebP); 42 keeps the look at about half the WebP bytes
export const AVATAR = /\b(?:at-av|m1-av)\b/;

// natural width of a JPEG or PNG from its header
function widthOf(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89) return b.readUInt32BE(16);
  for (let i = 2; i < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return b.readUInt16BE(i + 7); i += 2 + b.readUInt16BE(i + 2); }
  return 0;
}
const keyOf = (src) => src.replace(/^\/assets\//, '').replace(/[\/]/g, '__').replace(/\.(jpe?g|png)$/i, '');

function encode(file, dst, w, args) {
  try { execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', file, '-vf', `scale=${w}:-2:flags=lanczos`, ...args, dst], { stdio: 'pipe', timeout: 120000 }); }
  catch (e) { throw new Error(`ffmpeg failed on ${path.basename(file)} at ${w} px (${path.extname(dst)}): ${String(e.stderr || e.message).trim().slice(0, 300)}`); }
}

// src (/assets/stock/x.jpg) -> [{ url, w, file, avif: { url, file } }] of the WebP + AVIF copies (made if missing), or [] when the source is small or unknown
export function variants(distAssetsSrcDir, src, avatar = false) {
  const file = path.join(distAssetsSrcDir, src.replace(/^\/assets\//, ''));
  if (!fs.existsSync(file)) return [];
  const w0 = widthOf(file);
  if (!w0 || w0 < (avatar ? 288 : 700)) return [];
  fs.mkdirSync(CACHE, { recursive: true });
  const st = fs.statSync(file), out = [];
  const stale = (dst) => !fs.existsSync(dst) || fs.statSync(dst).mtimeMs < st.mtimeMs;
  for (const w of (avatar ? AVATAR_WIDTHS : WIDTHS).filter((x) => x < w0).concat(!avatar && w0 <= 1600 ? [w0] : [])) {
    const q = QUALITY[w] || 68, crf = CRF[w] || 48, key = `${keyOf(src)}-${w}`;
    const pick = (name) => { const r = CACHE_READ && path.join(CACHE_READ, name); return r && fs.existsSync(r) && !stale(r) ? r : path.join(CACHE, name); };
    const webp = pick(`${key}-q${q}.webp`), avif = pick(`${key}-c${crf}.avif`);
    if (stale(webp)) encode(file, webp, w, ['-c:v', 'libwebp', '-quality', String(q), '-compression_level', '6']);
    if (stale(avif)) encode(file, avif, w, ['-c:v', 'libaom-av1', '-still-picture', '1', '-crf', String(crf), '-cpu-used', '6', '-row-mt', '1']);
    out.push({ url: `/assets/img/${path.basename(webp)}`, w, file: webp, avif: { url: `/assets/img/${path.basename(avif)}`, file: avif } });
  }
  return [...new Map(out.map((o) => [o.w, o])).values()].sort((a, b) => a.w - b.w);
}

// The slot of an <img> = the class attributes of the image and its three nearest parents (state classes left out).
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'col', 'base', 'embed', 'track', 'param']);
export const slotClass = (c) => (c || '').split(/\s+/).filter((x) => x && !/^(is-|has-|wz-js$)/.test(x)).join(' ') || '-';
export const slotKey = (...classes) => classes.slice(0, 4).map(slotClass).join(' < ');

// rewrite one page: <picture> with an AVIF source + WebP srcset/sizes on photos, lazy below the hero, a preload for the hero's AVIF set.
// slots = { key: sizes } from the measured manifest (null: the measuring build, every image gets 100vw); missing[] collects slots with no entry.
export function html(page, distAssetsSrcDir, used, slots = null, missing = []) {
  let hero = null;
  const stack = [];
  const out = page.replace(/<(\/?)([a-zA-Z][\w-]*)\b([^>]*)>/g, (m, close, tag0, attrs) => {
    const tag = tag0.toLowerCase();
    if (close) { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tag === tag) { stack.length = k; break; } return m; }
    const cls = (attrs.match(/\bclass="([^"]*)"/) || [, ''])[1];
    if (tag !== 'img') { if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, cls }); return m; }
    const mm = m.match(/^<img\b([^>]*?)\bsrc="(\/assets\/(?:stock|code|team)\/[^"]+\.(?:jpe?g|png))"([^>]*)>$/i);
    if (!mm) return m;
    const [, pre, src, post] = mm, attrs2 = pre + post;
    const isHero = /fetchpriority="high"/.test(attrs2);
    let add = '', source = '';
    if (!/\bloading=/.test(attrs2) && !isHero) add += ' loading="lazy" decoding="async"';
    const v = /srcset=/.test(attrs2) ? [] : variants(distAssetsSrcDir, src, AVATAR.test(cls));
    if (v.length) {
      v.forEach((x) => { used.add(x.file); used.add(x.avif.file); });
      const key = slotKey(cls, ...stack.slice().reverse().map((x) => x.cls));
      let sizes = '100vw';
      if (!isHero && slots) { if (slots[key]) sizes = slots[key]; else missing.push(key); }
      const srcset = v.map((x) => `${x.url} ${x.w}w`).join(', '), avifset = v.map((x) => `${x.avif.url} ${x.w}w`).join(', ');
      add += ` srcset="${srcset}" sizes="${sizes}"`;
      source = `<source type="image/avif" srcset="${avifset}" sizes="${sizes}">`;
      if (isHero && !hero) hero = { avifset, sizes };
    }
    const img = `<img${pre}src="${src}"${post}${add}>`;
    if (!source) return img;
    const inPicture = stack.length && stack[stack.length - 1].tag === 'picture';   // the hero partial has its own <picture class="hro-photo">: no second wrapper
    return inPicture ? source + img : `<picture>${source}${img}</picture>`;
  });
  return hero ? out.replace('</title>', `</title><link rel="preload" as="image" type="image/avif" imagesrcset="${hero.avifset}" imagesizes="${hero.sizes}" fetchpriority="high">`) : out;
}
