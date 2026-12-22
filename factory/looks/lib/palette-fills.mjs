// Source of the method: design-farm tools/palette.py at 96113ce (fills(), and the dominant colour of suggest_roles), the owner's own code.
// Why Node and not a copy of the Python: Pillow is not on this machine (python 3.10, 3.11 and 3.14 all answer "No module named PIL"), and
// nothing is installed for this job. So the PNG is decoded here with node:zlib (8-bit, not interlaced: what a browser screenshot or a logo export is),
// and the same measure runs on its pixels: per 30 degree hue family, the most frequent exact colour (snapped to 4 per channel, as the Python does),
// because a solid UI fill beats the blur of anti-aliasing. Greys, near-black and near-white are skipped (saturation under 0.45, lightness outside 0.08-0.9).
// One difference from the Python, on purpose: a pixel with alpha under 128 is skipped (a logo's transparent surround is not a colour; Pillow's convert("RGB") would read its hidden RGB).
import fs from 'node:fs';
import zlib from 'node:zlib';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

// PNG bytes -> { width, height, at(i) -> [r, g, b, a] } (8-bit, not interlaced; colour types 0, 2, 3, 4, 6)
export function decodePng(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG file');
  let o = 8, w = 0, h = 0, depth = 0, ctype = -1, interlace = 0, plte = null, trns = null;
  const idat = [];
  while (o + 8 <= buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), body = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); depth = body[8]; ctype = body[9]; interlace = body[12]; }
    else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (!w || !h || !idat.length) throw new Error('PNG without header or pixels');
  if (depth !== 8 || !(ctype in CHANNELS)) throw new Error('PNG not read: only 8-bit colour types 0, 2, 3, 4, 6 (this one: depth ' + depth + ', type ' + ctype + ')');
  if (interlace) throw new Error('PNG not read: interlaced');
  if (ctype === 3 && !plte) throw new Error('PNG without palette');
  const bpp = CHANNELS[ctype], stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat));
  if (raw.length < h * (stride + 1)) throw new Error('PNG pixels are cut short');
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0, b = y ? px[dst - stride + x] : 0, c = x >= bpp && y ? px[dst - stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f !== 0) throw new Error('PNG filter ' + f + ' unknown');
      px[dst + x] = v & 255;
    }
  }
  const at = (i) => {
    const k = i * bpp;
    if (ctype === 2) return [px[k], px[k + 1], px[k + 2], 255];
    if (ctype === 6) return [px[k], px[k + 1], px[k + 2], px[k + 3]];
    if (ctype === 0) return [px[k], px[k], px[k], 255];
    if (ctype === 4) return [px[k], px[k], px[k], px[k + 1]];
    const n = px[k];
    return [plte[n * 3], plte[n * 3 + 1], plte[n * 3 + 2], trns && n < trns.length ? trns[n] : 255];
  };
  return { width: w, height: h, at };
}

// Python's round(): halves go to the even number
const pyRound = (x) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };
const snap = (c) => Math.min(255, pyRound(c / 4) * 4);
// colorsys.rgb_to_hls on 0-255 channels: [h 0-1, l, s]
export function toHls(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mn + mx) / 2;
  if (mn === mx) return [0, l, 0];
  const d = mx - mn, s = l <= 0.5 ? d / (mx + mn) : d / (2 - mx - mn), rc = (mx - r) / d, gc = (mx - g) / d, bc = (mx - b) / d;
  const h = r === mx ? bc - gc : g === mx ? 2 + rc - bc : 4 + gc - rc;
  return [(((h / 6) % 1) + 1) % 1, l, s];
}
const hexOf = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

// the accent fills of a picture, by share: [{ hex, share }], one per hue family; and the dominant colour (the ground of the picture)
export function readImage(file) {
  const img = decodePng(fs.readFileSync(file)), total = img.width * img.height, buckets = new Map(), all = new Map();
  for (let i = 0; i < total; i++) {
    const [r, g, b, a] = img.at(i);
    if (a < 128) continue;
    const key0 = r * 65536 + g * 256 + b;
    all.set(key0, (all.get(key0) || 0) + 1);
    const [h, l, s] = toHls(r, g, b);
    if (s < 0.45 || !(l > 0.08 && l < 0.9)) continue;
    const key = Math.trunc(h * 12) % 12, sr = snap(r), sg = snap(g), sb = snap(b);
    let bk = buckets.get(key);
    if (!bk) buckets.set(key, bk = { n: 0, c: new Map() });
    bk.n++;
    const ck = sr * 65536 + sg * 256 + sb;
    bk.c.set(ck, (bk.c.get(ck) || 0) + 1);
  }
  const fills = [];
  for (const bk of buckets.values()) {
    let best = -1, n = 0;
    for (const [k, c] of bk.c) if (c > n) { n = c; best = k; }
    const share = bk.n / total;
    if (share >= 0.001) fills.push({ hex: hexOf(best >> 16, (best >> 8) & 255, best & 255), share: Math.round(share * 10000) / 10000 });
  }
  fills.sort((a, b) => b.share - a.share);
  let dom = -1, dn = 0;
  for (const [k, c] of all) if (c > dn || (c === dn && k < dom)) { dn = c; dom = k; }
  return { fills, dominant: dom < 0 ? null : hexOf(dom >> 16, (dom >> 8) & 255, dom & 255), width: img.width, height: img.height };
}
