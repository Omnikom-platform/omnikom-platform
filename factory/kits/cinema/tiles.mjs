// The sample's own basemap, drawn from her valleys' elevation (round 2b D16/D17), replacing the grey OpenStreetMap street
// tiles. Source: the AWS Terrain Tiles (terrarium, zoom 10; USGS 3DEP / SRTM) that terrain.mjs cached in
// .deps/terrain-tiles/. Nothing is fetched here. Three outputs, all in assets/site-media/ (git-ignored):
//   relief/<z>/<x>/<y>.png        Leaflet tiles for every tile build.mjs lists in tiles.json: paper ground with a faint
//                                  height tint, brass contour lines (every fifth line stronger), the bay in a brass-grey
//                                  tint; no roads, no labels
//   city-stills/<slug>.png        a 780 x 620 crop of the same basemap around each city with its pin (phones, D17)
//   city-stills/<slug>-hero.jpg   a dark 1920 x 1080 relief (night ground, warm contours) for the two cities whose only
//                                  photo is a property's hero (a city, a city; D07), plus a 1280 copy
// A PNG is decoded and encoded with node:zlib (no image library on this machine); the JPEGs go through ffmpeg.
// usage: node factory/kits/cinema/tiles.mjs [--force]      (build.mjs runs it after the pages; it skips current files)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { writeMedia } from './media-io.mjs';
import { fileURLToPath } from 'node:url';
import { CITY } from './places.mjs';
import { reliefCities } from './city-photos.mjs';

import { DEPS_DIR, PFX } from './pack.mjs';
import { SRC, BUILD_DATA } from './out.mjs';
const MEDIA = path.join(SRC, 'assets', 'site-media');   // the input media folder (the build's output links to it)
const CACHE = path.join(DEPS_DIR, 'terrain-tiles');
const VERSION = 'relief-4';   // change to redraw everything
const FORCE = process.argv.includes('--force');

// ---------- PNG in and out ----------
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; if (d[8] !== 8 || d[12]) throw new Error('png: only 8-bit, non-interlaced'); } else if (type === 'IDAT') idat.push(d); p += 12 + len; }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : ct === 0 ? 1 : 0; if (!bpp) throw new Error(`png: colour type ${ct}`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * bpp), stride = w * bpp;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = out.subarray(y * stride, (y + 1) * stride), up = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0, b = up ? up[i] : 0, c = up && i >= bpp ? up[i - bpp] : 0;
      let v = src[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[i] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
function encodePng(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3); }
  const chunk = (type, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- elevation at zoom-10 pixel coordinates (bilinear over the cached terrarium tiles) ----------
const Z = 10, tiles = new Map();
const tileAt = (tx, ty) => { const k = `${tx}-${ty}`; if (!tiles.has(k)) { const f = path.join(CACHE, `${Z}-${tx}-${ty}.png`); let e = null; if (fs.existsSync(f)) { const t = decodePng(fs.readFileSync(f)); e = new Float32Array(256 * 256); for (let i = 0; i < 65536; i++) e[i] = t.data[i * t.bpp] * 256 + t.data[i * t.bpp + 1] + t.data[i * t.bpp + 2] / 256 - 32768; } tiles.set(k, e); } return tiles.get(k); };
const at = (gx, gy) => { const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256), e = tileAt(tx, ty); if (!e) return NaN; return e[(gy - ty * 256) * 256 + (gx - tx * 256)]; };
function elev(x10, y10) { const fx = x10 - .5, fy = y10 - .5, x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0; return at(x0, y0) * (1 - u) * (1 - v) + at(x0 + 1, y0) * u * (1 - v) + at(x0, y0 + 1) * (1 - u) * v + at(x0 + 1, y0 + 1) * u * v; }
const lon2x = (lng, z) => (lng + 180) / 360 * 2 ** z * 256;
const lat2y = (lat, z) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z * 256;
const x2lon = (x, z) => x / (2 ** z * 256) * 360 - 180;

// ---------- one raster: a grid of global pixels at zoom z, from (X0, Y0), w x h ----------
const PAL = {
  paper: { ground: [244, 240, 232], high: [233, 226, 212], water: [214, 208, 194], line: [168, 132, 80], a: .42, ai: .78, none: [244, 240, 232] },
  night: { ground: [14, 21, 18], high: [27, 37, 32], water: [9, 14, 12], line: [217, 188, 136], a: .22, ai: .48, none: [14, 21, 18] },
};
function raster(z, X0, Y0, w, h, { interval, pal = PAL.paper, blur = 1 }) {
  const k = 2 ** (Z - z), W = w + 2, H = h + 2, E = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const gx = X0 + i - 1 + .5, gy = Y0 + j - 1 + .5;
    let s = 0, n = 0;   // at zooms below 10, average the source pixels under this one
    const st = k > 1 ? Math.min(4, Math.ceil(k)) : 1;
    for (let a = 0; a < st; a++) for (let b = 0; b < st; b++) { const v = elev((gx + (a + .5) / st - .5) * k, (gy + (b + .5) / st - .5) * k); if (!Number.isNaN(v)) { s += v; n++; } }
    E[j * W + i] = n ? s / n : NaN;
  }
  if (blur) for (let pass = 0; pass < blur; pass++) { const T = E.slice(); for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { let s = 0, n = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = T[(j + b) * W + i + a]; if (!Number.isNaN(v)) { s += v; n++; } } if (n) E[j * W + i] = s / n; } }
  const out = Buffer.alloc(w * h * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const e = E[(j + 1) * W + i + 1], o = (j * w + i) * 3;
    let c;
    if (Number.isNaN(e)) c = pal.none;
    else {
      const lng = x2lon(X0 + i + .5, z), water = e < .6 && lng < -121.85;
      if (water) c = pal.water;
      else {
        const t = Math.min(1, Math.max(0, e) / 900); c = pal.ground.map((g, q) => g + (pal.high[q] - g) * t);
        const L = Math.floor(e / interval);
        const nb = [E[(j + 1) * W + i + 2], E[(j + 2) * W + i + 1], E[(j + 1) * W + i], E[j * W + i + 1]].filter((v) => !Number.isNaN(v));
        const cross = nb.some((v) => Math.floor(v / interval) !== L);
        if (cross && e > interval * .5) { const idx = nb.some((v) => Math.floor(v / (interval * 5)) !== Math.floor(e / (interval * 5))); const al = idx ? pal.ai : pal.a; c = c.map((g, q) => g + (pal.line[q] - g) * al); }
      }
    }
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
  return out;
}
function pin(buf, w, h, cx, cy, { r = 9, fill = [168, 132, 80], ring = [15, 16, 14], halo = null }) {
  for (let y = Math.floor(cy - r - 8); y <= cy + r + 8; y++) for (let x = Math.floor(cx - r - 8); x <= cx + r + 8; x++) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue; const d = Math.hypot(x + .5 - cx, y + .5 - cy), o = (y * w + x) * 3;
    const mix = (c, a) => { for (let q = 0; q < 3; q++) buf[o + q] = Math.round(buf[o + q] + (c[q] - buf[o + q]) * a); };
    if (halo && d < r + 8) mix(halo, Math.max(0, .35 * (1 - (d - r) / 8)) * (d > r ? 1 : 0));
    if (d < r + 2.5) mix(ring, Math.min(1, r + 2.5 - d));
    if (d < r) mix(fill, Math.min(1, r - d));
  }
}
const INTERVAL = { 9: 100, 10: 60, 11: 25, 12: 10, 13: 5 };
// a still picks its own interval from the land in view (about 18 steps over its 5th-95th percentile height), so the flat
// a valley still shows its gentle rises instead of a blank sheet
const NICE = [2, 3, 4, 5, 8, 10, 15, 20, 25, 40, 50, 60, 80, 100];
function autoInterval(z, X0, Y0, w, h) { const k = 2 ** (Z - z), v = []; for (let j = 0; j < h; j += 8) for (let i = 0; i < w; i += 8) { const e = elev((X0 + i) * k, (Y0 + j) * k); if (!Number.isNaN(e)) v.push(e); } v.sort((a, b) => a - b); const r = (v[Math.floor(v.length * .95)] || 0) - (v[Math.floor(v.length * .05)] || 0); return NICE.find((n) => n >= r / 18) || 100; }

// ---------- 1. Leaflet tiles ----------
const ver = (dir) => { const f = path.join(dir, '.version'); return fs.existsSync(f) && fs.readFileSync(f, 'utf8') === VERSION; };
const RELIEF = path.join(MEDIA, 'relief'), list = JSON.parse(fs.readFileSync(path.join(BUILD_DATA, 'tiles.json'), 'utf8'));   // written by build.mjs into <out>/.build
const redraw = FORCE || !ver(RELIEF); let drawn = 0;
for (const t of list) {
  const [z, x, y] = t.split('/').map(Number), f = path.join(RELIEF, `${t}.png`);
  if (!redraw && fs.existsSync(f)) continue;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const png = encodePng(256, 256, raster(z, x * 256, y * 256, 256, 256, { interval: INTERVAL[z] || 40, blur: z >= 12 ? 2 : 1 }));
  writeMedia(f, (tmp) => fs.writeFileSync(tmp, png));
  drawn++;
}
// .version is written only when its bytes differ (a run on current files writes nothing), and then through a temp name
const stamp = (dir) => { const f = path.join(dir, '.version'); if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === VERSION) return; writeMedia(f, (tmp) => fs.writeFileSync(tmp, VERSION)); };
fs.mkdirSync(RELIEF, { recursive: true }); stamp(RELIEF);

// ---------- 2. phone city stills and 3. dark relief heroes ----------
// one list of cities (places.mjs); a city added there gets its still here, no list of its own
const CITY_POINT = Object.fromEntries(Object.entries(CITY).map(([s, c]) => [s, c.ll]));
const STILLS = path.join(MEDIA, 'city-stills'); fs.mkdirSync(STILLS, { recursive: true });
const redrawS = FORCE || !ver(STILLS); let stills = 0;
for (const [s, [lat, lng]] of Object.entries(CITY_POINT)) {
  const f = path.join(STILLS, `${s}.png`);
  if (redrawS || !fs.existsSync(f)) {
    const z = 11, w = 780, h = 620, cx = lon2x(lng, z), cy = lat2y(lat, z);
    const X0 = Math.round(cx - w / 2), Y0 = Math.round(cy - h / 2);
    const buf = raster(z, X0, Y0, w, h, { interval: autoInterval(z, X0, Y0, w, h), blur: 2 });
    pin(buf, w, h, w / 2, h / 2, { r: 10, halo: [168, 132, 80] });
    const png = encodePng(w, h, buf);
    writeMedia(f, (tmp) => fs.writeFileSync(tmp, png)); stills++;
  }
  if (reliefCities().includes(s)) {
    const j = path.join(STILLS, `${s}-hero.jpg`);
    if (redrawS || !fs.existsSync(j)) {
      const z = 10, w = 1920, h = 1080, cx = lon2x(lng, z), cy = lat2y(lat, z);
      // the city sits right of centre, so the hero's title column (left) lies over open land
      const buf = raster(z, Math.round(cx - w * .62), Math.round(cy - h * .45), w, h, { interval: 40, pal: PAL.night, blur: 2 });
      pin(buf, w, h, w * .62, h * .45, { r: 12, fill: [217, 188, 136], ring: [14, 21, 18], halo: [217, 188, 136] });
      // the intermediate PNG lives in the OS temp folder; each JPEG is made at a temp name beside its name and renamed over it
      // (a time limit; a timed-out or failed ffmpeg leaves the old file and no half-written one)
      const work = fs.mkdtempSync(path.join(os.tmpdir(), PFX + '-tiles-')), pngTmp = path.join(work, 'hero.png');
      try {
        fs.writeFileSync(pngTmp, encodePng(w, h, buf));
        const ff = (args, tmp) => { try { execFileSync('ffmpeg', [...args, tmp], { timeout: 120000 }); } catch (e) { throw new Error(`ffmpeg ${e.code === 'ETIMEDOUT' ? 'stopped at its 120 s time limit' : e.code === 'ENOENT' ? 'is not on PATH' : `failed (exit ${e.status})`} making ${j}`, { cause: e }); } };
        writeMedia(j, (tmp) => { ff(['-v', 'error', '-y', '-i', pngTmp, '-q:v', '3'], tmp); });
        writeMedia(path.join(STILLS, `${s}-hero-1280.jpg`), (tmp) => { ff(['-v', 'error', '-y', '-i', pngTmp, '-vf', 'scale=1280:-2:flags=lanczos', '-q:v', '3'], tmp); });
      } finally { fs.rmSync(work, { recursive: true, force: true }); }
      stills++;
    }
  }
}
stamp(STILLS);
console.log(`relief: ${drawn} map tiles drawn (${list.length} needed), ${stills} city stills drawn`);
