// v5.2 (the brief): one framing rule for both renderers of the three-valleys map. Framing by data, not by
// centring: given the active cities (each a point in the picture's own units plus its label's box around the point, in
// screen px that do not scale), find the scale s and the offset d (screen = s * point + d) that put every city and its
// label inside the panel with a margin. With `cover` (the still: the picture's own size), the picture also keeps covering
// the panel, so its edge never shows; the cities win only if both cannot hold.
//   pts:  [{ x, y, l, t, r, b }]   l/t/r/b: the label box relative to the point (l, t negative), in px
//   box:  { w, h, pad: [top, right, bottom, left] }
//   opts: { sMin, sMax, cover: { w, h } | null }
// returns { s, dx, dy }
export function fit(pts, box, { sMin = 0, sMax = Infinity, cover = null } = {}) {
  const [pt, pr, pb, pl] = box.pad, aw = box.w - pl - pr, ah = box.h - pt - pb;
  const ext = (s) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of pts) { x0 = Math.min(x0, s * p.x + p.l); x1 = Math.max(x1, s * p.x + p.r); y0 = Math.min(y0, s * p.y + p.t); y1 = Math.max(y1, s * p.y + p.b); } return [x0, x1, y0, y1]; };
  const lo = Math.max(sMin, cover ? Math.max(box.w / cover.w, box.h / cover.h) : 0);
  // the largest scale at which the cities and their labels still fit (the box grows with s; bisection)
  const fits = (s) => { const [x0, x1, y0, y1] = ext(s); return x1 - x0 <= aw && y1 - y0 <= ah; };
  let s;
  if (!pts.length || fits(sMax)) s = Math.max(lo, Math.min(sMax, pts.length ? sMax : lo));
  else if (!fits(lo)) s = lo;
  else { let a = lo, z = sMax; for (let i = 0; i < 40; i++) { const m = (a + z) / 2; if (fits(m)) a = m; else z = m; } s = a; }
  const [x0, x1, y0, y1] = pts.length ? ext(s) : [0, 0, 0, 0];
  // centre the cities in the open area, then keep the picture covering the panel without pushing a city out
  let dx = pl + (aw - (x1 - x0)) / 2 - x0, dy = pt + (ah - (y1 - y0)) / 2 - y0;
  if (cover) {
    const cx = [box.w - s * cover.w, 0], cy = [box.h - s * cover.h, 0];          // offsets that keep the picture covering
    const kx = [pl - x0, box.w - pr - x1], ky = [pt - y0, box.h - pb - y1];      // offsets that keep the cities inside
    const pick = (v, c, k) => { const a = Math.max(c[0], k[0]), z = Math.min(c[1], k[1]); return a <= z ? Math.max(a, Math.min(z, v)) : Math.max(k[0], Math.min(k[1], v)); };
    dx = pick(dx, cx, kx); dy = pick(dy, cy, ky);
  }
  return { s, dx, dy };
}

// the scroll story of the map, from the number of chapters (one per VALLEYS row). Stops are [progress, chapter]
// with chapter -1 = the overview: overview, then each chapter held between its two stops, then the overview again. For three
// chapters the stops are the ones the story always had (.23-.4, .48-.65, .73-.9); more chapters share the same span.
export function chapterKeys(n) {
  const a = .23, z = .9, step = (z - a) / (Math.max(1, n - 1) + .68), hold = .68 * step, keys = [[0, -1], [.12, -1]];
  for (let i = 0; i < n; i++) { const s = a + i * step; keys.push([s, i], [i === n - 1 ? z : s + hold, i]); }
  keys.push([1, -1]);
  return keys;
}
// the chapter on show at progress p (-1 = the overview): a chapter owns the span up to the middle of the gap before the next one
export function chapterOf(p, n) {
  const K = chapterKeys(n); if (p < (K[1][0] + K[2][0]) / 2) return -1;
  for (let i = 0; i < n; i++) { const next = i < n - 1 ? K[2 + 2 * (i + 1)][0] : 1; if (p < (K[3 + 2 * i][0] + next) / 2) return i; }
  return -1;
}
