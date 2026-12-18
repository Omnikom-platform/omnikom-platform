// where each city's name stands on the designed still when the cities are many and the panel is small (phones).
// One rule for all of them, no city placed by hand: a name keeps its own side of its light if it is free there; else it takes
// the other side, then above, then below; else the name alone moves to the nearest free spot and a line ties it to its light (the light never moves); and
// when a name still has no place, all of them look again together. "Free" is the launch gate's rule for links
// (link-gap-check.mjs): two pins never overlap, and a part of one (its light, its name) that shares a row with a part of
// the other stands 24 px from it. So two names may stand one above the other, row on row, or back to back on the outer
// sides of two lights that are not in one row.
//   pins: [{ x, y, a, w, h, sw, sh }] in order of priority: the light's point in the panel, its own side (r, l, t, b), the
//         size of light and name side by side (w, h) and of the name alone (sw, sh)
//   k: half the light. Returns one { x, y, a, bx } for each pin (the light's point, the side of the name, the pin's box),
//   or null where no place was found
const COL = 6;   // between a light and a name above or below it (style.css .v-up, .v-down)
export const boxAt = (p, a, k) => { const col = a === 't' || a === 'b', w = col ? Math.max(p.sw, 2 * k) : p.w, h = col ? 2 * k + COL + p.sh : p.h; return a === 'l' ? [k - w, -h / 2, k, h / 2] : a === 'b' ? [-w / 2, -k, w / 2, h - k] : a === 't' ? [-w / 2, k - h, w / 2, k] : [-k, -h / 2, w - k, h / 2]; };
const OTHER = { r: ['l', 't', 'b'], l: ['r', 't', 'b'], t: ['b', 'r', 'l'], b: ['t', 'r', 'l'] }, SIDE = [0, .15, .3, .3];
export const NEXT = 12, LEAD = 40;   // a name within NEXT px of its light stands next to it; farther (LEAD at most) it has its line
const DIRS = +(globalThis.process?.env.DIRS || 8);
const NUDGE = [[0, 0]]; for (const L of (globalThis.process?.env.LEADS || '8,16,24,32,40').split(',').map(Number)) for (let i = 0; i < DIRS; i++) { const t = i * 2 * Math.PI / DIRS; NUDGE.push([Math.round(L * Math.cos(t)), Math.round(L * Math.sin(t))]); }
NUDGE.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);   // nearest first; [0, 0] leads
export function packPins(pins, W, H, k, { gap = 24, air = .5, inset = [1, 1, 1, 1], tries = [], stats = null, strip = 0, stripW = strip, touch = 10, lights = [], over = false } = {}) { const opt = {};
  // a light never leaves its point (its glow is in the picture). A name that has no place next to its light stands
  // away from it, up to `lead` px, and a leader line runs from the light to the name (app.js draws it, style.css .v-lead). A place is
  // the light (li), the name's box (nb), the name's text (tx: a line of text is 1.2 times its size tall, taller than its box) and the line (sg)
  const at = (p, [ox, oy], a, s, v = 0) => {
    const x = p.x, y = p.y, b = boxAt(p, a, k), li = [x - k, y - k, x + k, y + k];
    const n0 = a === 'r' ? [b[2] - p.sw, -p.sh / 2] : a === 'l' ? [b[0], -p.sh / 2] : a === 'b' ? [-p.sw / 2, b[3] - p.sh] : [-p.sw / 2, b[1]];
    const nb = [x + ox + n0[0], y + oy + n0[1], x + ox + n0[0] + p.sw, y + oy + n0[1] + p.sh];
    if (nb[0] < inset[3] || nb[2] > W - inset[1] || nb[1] < inset[0] || nb[3] > H - inset[2]) return null;   // the name; the light is where its glow is
    const gx = Math.max(nb[0] - li[2], li[0] - nb[2], 0), gy = Math.max(nb[1] - li[3], li[1] - nb[3], 0), far = Math.hypot(gx, gy);
    if ((ox || oy) && far < 4) return null;   // a moved name keeps clear of its own light
    let sg = null;
    if (far > NEXT) { const ex = Math.max(nb[0], Math.min(nb[2], x)), ey = Math.max(nb[1], Math.min(nb[3], y)), d = Math.hypot(ex - x, ey - y), ux = (ex - x) / d, uy = (ey - y) / d; sg = [x + ux * (k + 2), y + uy * (k + 2), ex - ux * 2, ey - uy * 2]; }
    const th = p.sh * .6, cy = (nb[1] + nb[3]) / 2;
    // the name's hit strip (STRIP px tall, at least STRIP wide, style.css) holds the name, stays in the panel and keeps TOUCH px from its own light's centre
    let st = null;
    if (strip) { const sx = Math.max(0, (stripW - p.sw) / 2); st = [nb[0] - sx, cy - strip / 2 + v, nb[2] + sx, cy + strip / 2 + v];
      if (st[1] > nb[1] || st[3] < nb[3] || st[1] < 0 || st[3] > H || st[0] < 0 || st[2] > W || !sep(st, [x - touch, y - touch, x + touch, y + touch])) return null; }
    return { x, y, a, nx: ox, ny: oy, sg, nb, bx: [Math.min(nb[0], li[0]), Math.min(nb[1], li[1]), Math.max(nb[2], li[2]), Math.max(nb[3], li[3])], ox, oy, li, st, hv: v, tx: [nb[0], cy - th, nb[2], cy + th], cost: (ox * ox + oy * oy) / 256 + SIDE[s] + (sg ? .5 : 0) + Math.abs(v) / 1000 };
  };
  const VS = (p) => { if (!strip) return [0]; const m = strip / 2 - p.sh / 2; return m < 2 ? [0] : m < 6 ? [0, -m, m] : [0, -m / 2, m / 2, -m, m]; };
  const row = (p, q) => Math.max(q[1] - p[3], p[1] - q[3]) >= air || Math.max(q[0] - p[2], p[0] - q[2]) >= gap;
  const sep = (p, q) => Math.max(q[0] - p[2], p[0] - q[2]) >= 1 || Math.max(q[1] - p[3], p[1] - q[3]) >= 1;
  // a line crosses no other name and no other light, and no other line
  const hits = (g, q) => { let t0 = 0, t1 = 1; const dx = g[2] - g[0], dy = g[3] - g[1]; for (const [pp, qq] of [[-dx, g[0] - q[0]], [dx, q[2] - g[0]], [-dy, g[1] - q[1]], [dy, q[3] - g[1]]]) { if (!pp) { if (qq < 0) return false; } else { const r = qq / pp; if (pp < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; } } } return true; };
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const cross = (g, h) => { const a = [g[0], g[1]], b = [g[2], g[3]], c = [h[0], h[1]], d = [h[2], h[3]]; return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b); };
  const off = (g, B) => !g || (!hits(g, [B.nb[0] - 2, B.nb[1] - 2, B.nb[2] + 2, B.nb[3] + 2]) && !hits(g, B.li) && !(B.sg && cross(g, B.sg)));
  const free = (A, B) => sep(A.nb, B.nb) && sep(A.nb, B.li) && sep(A.li, B.nb) && (!(A.ox || A.oy || B.ox || B.oy) ? sep(A.bx, B.bx) : true) && (opt.lights !== 'fixed' || true) && row(A.li, B.tx) && row(A.tx, B.li) && row(A.tx, B.tx) && off(A.sg, B) && off(B.sg, A)
    && (!strip || ((over || sep(A.st, B.st))));   // no two strips overlap; a strip keeps TOUCH px from every light's centre (Chrome sends a touch to a link within 10 px)
  const spots = pins.map((p) => { const out = []; [p.a, ...OTHER[p.a]].forEach((a, s) => { for (const o of NUDGE) for (const v of VS(p)) { const c = at(p, o, a, s, v); if (c && !(strip && pins.some((q) => q !== p && !sep(c.st, [q.x - touch, q.y - touch, q.x + touch, q.y + touch]))) && !lights.some((l) => !sep(c.st, [l[0] - touch, l[1] - touch, l[0] + touch, l[1] + touch]))) out.push(c); } }); return out.sort((a, b) => a.cost - b.cost); });
  const cur = pins.map(() => null);
  if (stats) stats.spots = spots.map((l) => l.length);
  const clear = (i, c) => cur.every((q, j) => j === i || !q || free(c, q));
  // 1. by priority, each name takes its best free place
  pins.forEach((p, i) => { cur[i] = spots[i].find((c) => clear(i, c)) || null; });
  if (!cur.every(Boolean)) {
    // 2a. all of them look again together: the name with the fewest places left goes first, and each choice strikes the places it rules out (forward checking)
    const n = pins.length, got = pins.map(() => null); let left = 200000, done = false;
    const dfs = (dom, m) => {
      if (m === n) return true; if (left-- <= 0) return false;
      let v = -1; for (let i = 0; i < n; i++) if (!got[i] && (v < 0 || dom[i].length < dom[v].length)) v = i;
      for (const c of dom[v]) {
        const nd = dom.slice(); let ok = true;
        for (let j = 0; j < n && ok; j++) if (j !== v && !got[j]) { nd[j] = dom[j].filter((q) => free(c, q)); if (!nd[j].length) ok = false; }
        if (!ok) continue; got[v] = c; if (dfs(nd, m + 1)) return true; got[v] = null; if (left <= 0) return false;
      }
      return false;
    };
    done = dfs(spots, 0);
    if (stats) (stats.tries = stats.tries || []).push(['fc', 200000 - left, done, left > 0 ? 'whole search' : 'budget out']);
    if (done) got.forEach((c, i) => { cur[i] = c; });
  }
  if (!cur.every(Boolean)) {
    // 2. some name has no place: all of them look again together, from the top of the panel down. Each takes its best place
    //    that is free of the ones above it; a name with no place sends the search back to the nearest name that stood in
    //    its way, which then takes its next place (backjumping: complete, and the same map always gives the same picture).
    //    It runs on a coarse grid of places first, then on a finer one, each with a budget; past both, the places of
    //    step 1 stay and the names without a place are not shown.
    const ord = pins.map((p, i) => i).sort((a, b) => pins[a].y - pins[b].y || pins[a].x - pins[b].x), n = ord.length;
    for (const [step, budget] of tries) {
      const coarse = spots.map((l) => l.filter((c) => !(c.ox % step || c.oy % step)));
      const pick = ord.map(() => -1), got = ord.map(() => null), conf = ord.map(() => 0);
      let d = 0, left = budget;
      while (d >= 0 && d < n && left > 0) {
        const list = coarse[ord[d]]; let c = null;
        for (let s = pick[d] + 1; s < list.length && !c; s++) {
          let hit = -1; for (let e = 0; e < d && hit < 0; e++) { left--; if (!free(list[s], got[e])) hit = e; }
          if (hit < 0) { c = list[s]; pick[d] = s; } else conf[d] |= 1 << hit;
        }
        if (c) { got[d] = c; d++; if (d < n) { pick[d] = -1; conf[d] = 0; } }
        else { if (!conf[d]) break; const to = 31 - Math.clz32(conf[d]); conf[to] |= conf[d] & ~(1 << to); d = to; }
      }
      if (stats) (stats.tries = stats.tries || []).push([step, budget - left, d === n]);
      if (d === n) { ord.forEach((i, e) => { cur[i] = got[e]; }); break; }
    }
  }
  // 3. settle: no light stays moved, and no name on an unusual side, without need
  for (let pass = 0, moved = true; moved && pass < 6; pass++) { moved = false; pins.forEach((p, i) => { const c = spots[i].find((s) => clear(i, s)); if (c && (!cur[i] || c.cost < cur[i].cost)) { cur[i] = c; moved = true; } }); }
  return cur.map((c) => c && { x: c.x, y: c.y, a: c.a, bx: c.bx, nb: c.nb, li: c.li, nx: c.nx, ny: c.ny, sg: c.sg, st: c.st, hv: c.hv });
}
// The named elements of the map (summits, rivers, the Delta) on the still: a summit's name stands above its mark, or right,
// left or below it; a water's name on its point. A name gives way to every city (its light and its name) and to the names
// placed before it, and never leaves the panel.
//   names: [{ x, y, w, h, peak }], taken: boxes [l, t, r, b] already placed, inset: the panel's margin [top, right, bottom, left];
//   returns one [l, t] or null for each name
export function packNames(names, taken, W, H, inset = [1, 1, 1, 1]) {
  const all = taken.slice();
  return names.map((n) => {
    const { x, y, w, h } = n;
    const b = (n.peak ? [[x - w / 2, y - 10 - h], [x + 12, y - h / 2], [x - 12 - w, y - h / 2], [x - w / 2, y + 10]] : [[x - w / 2, y - h / 2]])
      .find(([l, t]) => x > 0 && x < W && y > 0 && y < H && l > inset[3] && l + w < W - inset[1] && t > inset[0] && t + h < H - inset[2] && !all.some((q) => l < q[2] + 24 && l + w > q[0] - 24 && t < q[3] + 4 && t + h > q[1] - 4));
    if (b) all.push([b[0], b[1], b[0] + w, b[1] + h]);
    return b || null;
  });
}
