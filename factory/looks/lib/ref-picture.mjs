// Measures one long page picture (PNG) from its pixels: section bands by ground colour, columns, alignment, photos, letter heights and
// colours. What pixels cannot tell (font family, motion, hover, corner radius, shadow) is left null; lib/ref-sheet.mjs writes the reason.
// PNG decoding and the hue test come from palette-fills.mjs (the design farm's measure, MIT, the owner's own code).
import fs from 'node:fs';
import { decodePng, toHls } from './palette-fills.mjs';

const CAP = 0.72; // letter height (top of the tall letters to the baseline) as a share of the font size, for common web faces

const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const channels = (c) => [c >> 16, (c >> 8) & 255, c & 255];
const same = (a, b, tol = 6) => Math.abs((a >> 16) - (b >> 16)) <= tol && Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) <= tol && Math.abs((a & 255) - (b & 255)) <= tol;
export const luminance = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
export const chromatic = (h) => { const [, l, s] = toHls(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))); return s >= 0.45 && l > 0.08 && l < 0.9; };
export const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
export const add = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
export const top = (map) => { let best = null, n = -Infinity; for (const [k, v] of map) if (v > n || (v === n && String(k) < String(best))) { n = v; best = k; } return best; };

// consecutive true entries of [from, to), joined over gaps shorter than `gap`
function runs(from, to, on, gap) {
  const out = [];
  for (let i = from; i < to; i++) {
    if (!on(i)) continue;
    const last = out[out.length - 1];
    if (last && i - last[1] <= gap) last[1] = i + 1; else out.push([i, i + 1]);
  }
  return out;
}

export function measurePicture(file, width) {
  const img = decodePng(fs.readFileSync(file)), W = img.width, H = img.height, scale = W / width;
  const px = new Uint32Array(W * H);
  for (let i = 0; i < px.length; i++) { const [r, g, b] = img.at(i); px[i] = (r << 16) | (g << 8) | b; }
  const css = (n) => Math.round(n / scale), dev = (n) => Math.max(1, Math.round(n * scale));

  // ---- bands: rows grouped by the colour at the two edges of the page
  const edge = Math.max(2, Math.round(W * 0.02)), rows = [];
  for (let y = 0; y < H; y++) {
    const seen = new Map();
    for (let x = 0; x < edge; x++) { add(seen, px[y * W + x]); add(seen, px[y * W + W - 1 - x]); }
    const c = top(seen);
    let n = 0; for (const [k, v] of seen) if (same(k, c)) n += v;
    rows.push(n >= edge * 2 * 0.9 ? c : null);
  }
  const raw = [];
  for (let y = 0; y < H; y++) {
    const last = raw[raw.length - 1], c = rows[y];
    if (last && (c === null ? last.bg === null : last.bg !== null && same(c, last.bg))) last.y1 = y + 1; else raw.push({ bg: c, y0: y, y1: y + 1 });
  }
  const lineColours = new Map(), bands = [];
  let cut = true;
  for (const [i, b] of raw.entries()) {
    const h = (b.y1 - b.y0) / scale;
    if (b.bg !== null && h <= 3 && raw[i - 1]?.bg != null && raw[i + 1]?.bg != null) { add(lineColours, hex(b.bg), b.y1 - b.y0); cut = true; continue; } // a rule between two sections (a thin even row inside a photo is not one)
    const last = bands[bands.length - 1];
    if (last && h < 24) last.y1 = b.y1;
    else if (last && !cut && (last.bg === b.bg)) last.y1 = b.y1;
    else bands.push({ ...b });
    cut = false;
  }

  // ---- inside a band: boxes (solid areas of another colour), then lines of text on each ground
  const lines = [], boxColours = new Map(), accents = new Map();
  function read(x0, x1, y0, y1, bg, band, depth) {
    const ink = (x, y) => !same(px[y * W + x], bg);
    const rowInk = (y) => { for (let x = x0; x < x1; x++) if (ink(x, y)) return true; return false; };
    for (const [by0, by1] of runs(y0, y1, rowInk, dev(8))) {
      const colInk = (x) => { for (let y = by0; y < by1; y++) if (ink(x, y)) return true; return false; };
      for (const [cx0, cx1] of runs(x0, x1, colInk, dev(16))) {
        const seen = new Map();
        for (let y = by0; y < by1; y++) for (let x = cx0; x < cx1; x++) add(seen, px[y * W + x]);
        const c = top(seen), share = seen.get(c) / ((cx1 - cx0) * (by1 - by0));
        if (depth < 3 && share > 0.5 && !same(c, bg) && cx1 - cx0 >= dev(40) && by1 - by0 >= dev(24)) {
          add(boxColours, hex(c), (cx1 - cx0) * (by1 - by0));
          if (chromatic(hex(c))) add(accents, hex(c), seen.get(c));
          read(cx0, cx1, by0, by1, c, band, depth + 1);
          continue;
        }
        const count = (y) => { let n = 0; for (let x = cx0; x < cx1; x++) if (ink(x, y)) n++; return n; };
        for (const [ly0, ly1] of runs(by0, by1, (y) => count(y) > 0, dev(2))) {
          if ((ly1 - ly0) / scale < 6 || (ly1 - ly0) / scale > 140) continue;
          const per = []; let most = 0, total = 0;
          for (let y = ly0; y < ly1; y++) { const n = count(y); per.push(n); total += n; if (n > most) most = n; }
          let lx0 = cx1, lx1 = cx0; const colours = new Map();
          for (let y = ly0; y < ly1; y++) for (let x = cx0; x < cx1; x++) if (ink(x, y)) { if (x < lx0) lx0 = x; if (x >= lx1) lx1 = x + 1; add(colours, px[y * W + x]); }
          if (total / ((lx1 - lx0) * (ly1 - ly0)) > 0.9 || lx1 - lx0 < dev(12)) continue; // a solid shape, not text
          let base = per.length - 1; while (base > 0 && per[base] < most * 0.4) base--;
          if ((base + 1) / scale < 6) continue; // no letter is under 6 px high: a shape, not text
          const colour = hex(top(colours));
          if (chromatic(colour)) add(accents, colour, colours.get(top(colours)));
          lines.push({ band, size: Math.round((base + 1) / scale / CAP), x0: lx0, x1: lx1, y0: ly0, wide: (lx1 - lx0) / scale, colour, on: hex(bg), pixels: colours.get(top(colours)) });
        }
      }
    }
  }

  // ---- photos: 16 px tiles that are fully covered and hold many colours, joined into areas of at least 100 x 100
  function photos(y0, y1, bg) {
    const t = dev(16), cols = Math.floor(W / t), rowsN = Math.floor((y1 - y0) / t), on = new Uint8Array(cols * rowsN);
    for (let j = 0; j < rowsN; j++) for (let i = 0; i < cols; i++) {
      const seen = new Set(); let n = 0;
      for (let y = y0 + j * t; y < y0 + (j + 1) * t; y++) for (let x = i * t; x < (i + 1) * t; x++) { const c = px[y * W + x]; if (bg === null || !same(c, bg)) n++; seen.add(c & 0xf0f0f0); }
      if (n > t * t * 0.85 && seen.size >= 8) on[j * cols + i] = 1;
    }
    const areas = [];
    for (let s = 0; s < on.length; s++) {
      if (!on[s]) continue;
      let i0 = cols, i1 = 0, j0 = rowsN, j1 = 0; const todo = [s]; on[s] = 0;
      while (todo.length) {
        const k = todo.pop(), i = k % cols, j = (k - i) / cols;
        i0 = Math.min(i0, i); i1 = Math.max(i1, i + 1); j0 = Math.min(j0, j); j1 = Math.max(j1, j + 1);
        for (const n of [i > 0 ? k - 1 : -1, i < cols - 1 ? k + 1 : -1, k - cols, k + cols]) if (n >= 0 && n < on.length && on[n]) { on[n] = 0; todo.push(n); }
      }
      if ((i1 - i0) * 16 >= 96 && (j1 - j0) * 16 >= 96) areas.push({ x0: i0 * t, x1: i1 * t, y0: y0 + j0 * t, y1: y0 + j1 * t });
    }
    return areas;
  }

  const sections = bands.map((b, index) => {
    const media = photos(b.y0, b.y1, b.bg);
    let columns = 1, first = null, last = null;
    if (b.bg !== null) {
      const ink = (x, y) => !same(px[y * W + x], b.bg);
      const rowInk = (y) => { for (let x = 0; x < W; x++) if (ink(x, y)) return true; return false; };
      for (const [by0, by1] of runs(b.y0, b.y1, rowInk, dev(40))) {
        first = first ?? by0; last = by1;
        if ((by1 - by0) / scale < 80) continue;
        const colInk = (x) => { for (let y = by0; y < by1; y++) if (ink(x, y)) return true; return false; };
        columns = Math.max(columns, runs(0, W, colInk, dev(16)).filter(([a, z]) => z - a >= W * 0.1).length);
      }
      read(0, W, b.y0, b.y1, b.bg, index, 0);
    }
    const here = lines.filter((l) => l.band === index && !media.some((m) => l.x0 >= m.x0 && l.x0 < m.x1 && l.y0 >= m.y0 && l.y0 < m.y1)).sort((a, z) => a.y0 - z.y0 || a.x0 - z.x0);
    const head = here[0];
    const align = !head ? null : Math.abs(head.x0 - (W - head.x1)) <= W * 0.015 + dev(2) ? 'center' : head.x0 < W - head.x1 ? 'left' : 'right';
    const height = css(b.y1 - b.y0);
    return { key: b.bg === null ? 'photo' : hex(b.bg), role: index === 0 && height < 120 && bands.length > 1 ? 'nav' : null, bg: b.bg === null ? null : hex(b.bg),
      columns, align, height, media: media.length, pad: first === null ? null : Math.min(css(first - b.y0), css(b.y1 - last)) };
  });
  if (sections.length > 2) sections[sections.length - 1].role = 'footer';

  // ---- colours, by role
  const grounds = new Map(), darks = new Map();
  for (const s of sections) if (s.bg) { add(grounds, s.bg, s.height); if (luminance(s.bg) < 0.18) add(darks, s.bg, s.height); }
  const page = top(grounds), dark = top(darks), accent = top(accents);
  const textColours = new Map();
  for (const l of lines) if (page && contrast(l.colour, page) >= 3 && !chromatic(l.colour)) add(textColours, l.colour, l.pixels);
  const all = [...textColours.values()].reduce((a, b) => a + b, 0);
  const frequent = [...textColours].filter(([, n]) => n >= all * 0.05).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const ink = [...frequent].sort((a, b) => luminance(a) - luminance(b))[0] ?? null;
  const softInk = frequent.find((c) => ink && !same(parseInt(c.slice(1), 16), parseInt(ink.slice(1), 16), 20)) ?? null;
  for (const c of [page, dark, accent, ink, softInk]) boxColours.delete(c);
  for (const c of [...boxColours.keys()]) if (!page || luminance(c) < 0.5) boxColours.delete(c);
  const card = top(boxColours) ?? [...grounds].filter(([c]) => c !== page && luminance(c) > 0.5).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // ---- type: font sizes from letter heights, grouped within 1 px
  const groups = [];
  for (const l of [...lines].sort((a, b) => a.size - b.size)) {
    const g = groups[groups.length - 1];
    if (g && l.size - g.max <= 1) { g.lines.push(l); g.max = l.size; } else groups.push({ max: l.size, lines: [l] });
  }
  for (const g of groups) { g.size = median(g.lines.map((l) => l.size)); g.wide = g.lines.reduce((a, l) => a + l.wide, 0); }
  const best = (list) => [...list].sort((a, b) => b.wide - a.wide)[0]?.size ?? null;
  const body = best(groups);
  const opening = sections.map((s, i) => (s.role === 'nav' ? -1 : i)).filter((i) => i >= 0).slice(0, 2);
  const hero = Math.max(0, ...lines.filter((l) => opening.includes(l.band)).map((l) => l.size)) || null;
  const above = groups.filter((g) => body && g.size > body * 1.15 && (!hero || g.size < hero * 0.93));
  const title = above.length ? above[above.length - 1].size : null;
  const sizes = { hero, title, card: best(above.filter((g) => g.size < title * 0.9)), body, small: best(groups.filter((g) => body && g.size < body * 0.92)) };

  const middle = sections.filter((s) => !s.role && s.pad !== null);
  return {
    color: { page, card, ink, softInk, accent, dark, line: top(lineColours) },
    face: { display: null, text: null }, sizes, weights: { text: null, label: null, title: null }, space: null,
    section: middle.length ? Math.round(median(middle.map((s) => s.pad)) / 4) * 4 : null,
    radius: { control: null, card: null, frame: null }, shadow: null, motion: { hover: null, enter: null, shift: null },
    sections,
  };
}
