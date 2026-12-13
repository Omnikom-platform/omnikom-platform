// where each city's name stands on the designed still when the cities are many and the panel is small (phones).
// One rule for all of them, no city placed by hand: a name keeps its own side of its light if it is free there; else it takes
// the other side, then above, then below; else light and name move together to the nearest free spot (16 px at most); and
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
// where the page stands a packed pin (app.js place(), phones). p: the name's size { sw, sh }; c: the build's place { a, nx, ny }; X0, Y0: the light's centre;
// k: half the light. box = the pin element's box in the panel (what a focus ring and the name test T5 read), nb = the name's box, lx, ly = the light inside the pin
export const pinBox = (p, c, X0, Y0, k) => { const b = boxAt({ w: 2 * k + 7 + p.sw, h: Math.max(2 * k, p.sh), sw: p.sw, sh: p.sh }, c.a, k), n0 = c.a === 'r' ? [b[2] - p.sw, -p.sh / 2] : c.a === 'l' ? [b[0], -p.sh / 2] : c.a === 'b' ? [-p.sw / 2, b[3] - p.sh] : [-p.sw / 2, b[1]];
  const nb = [X0 + c.nx + n0[0], Y0 + c.ny + n0[1], X0 + c.nx + n0[0] + p.sw, Y0 + c.ny + n0[1] + p.sh];
  return { nb, box: nb, lx: X0 - k - nb[0], ly: Y0 - k - nb[1] }; };   // builder 8: the pin is its name's box and the light stands apart inside it (style.css .is-pack i), so the pin's box is where the name is
const OTHER = { r: ['l', 't', 'b'], l: ['r', 't', 'b'], t: ['b', 'r', 'l'], b: ['t', 'r', 'l'] }, SIDE = [0, .15, .3, .3];
const NUDGE = []; for (let x = -16; x <= 16; x += 2) for (let y = -16; y <= 16; y += 2) if (x * x + y * y <= 256) NUDGE.push([x, y]);
NUDGE.sort((a, b) => a[0] * a[0] + a[1] * a[1] - b[0] * b[0] - b[1] * b[1]);   // nearest first; [0, 0] leads
export function packPins(pins, W, H, k, { gap = 24, air = .5, inset = [1, 1, 1, 1], tries = [[8, 2e6], [4, 6e6]], stats = null } = {}) {
  // a place: the pin's box, its light and its name's text (a line of text is 1.2 times its size tall, taller than its box)
  const at = (p, [ox, oy], a, s) => {
    const x = p.x + ox, y = p.y + oy, b = boxAt(p, a, k), bx = [x + b[0], y + b[1], x + b[2], y + b[3]];
    if (bx[0] < inset[3] || bx[2] > W - inset[1] || bx[1] < inset[0] || bx[3] > H - inset[2]) return null;
    const th = p.sh * .6, cy = a === 'b' ? bx[3] - p.sh / 2 : a === 't' ? bx[1] + p.sh / 2 : y, x0 = a === 'r' ? bx[2] - p.sw : a === 'l' ? bx[0] : x - p.sw / 2;
    return { x, y, a, bx, ox, oy, li: [x - k, y - k, x + k, y + k], tx: [x0, cy - th, x0 + p.sw, cy + th], cost: (ox * ox + oy * oy) / 256 + SIDE[s] };
  };
  const row = (p, q) => Math.max(q[1] - p[3], p[1] - q[3]) >= air || Math.max(q[0] - p[2], p[0] - q[2]) >= gap;
  const free = (A, B) => (Math.max(B.bx[0] - A.bx[2], A.bx[0] - B.bx[2]) >= 1 || Math.max(B.bx[1] - A.bx[3], A.bx[1] - B.bx[3]) >= 1) && row(A.li, B.li) && row(A.li, B.tx) && row(A.tx, B.li) && row(A.tx, B.tx);
  const spots = pins.map((p) => { const out = []; [p.a, ...OTHER[p.a]].forEach((a, s) => { for (const o of NUDGE) { const c = at(p, o, a, s); if (c) out.push(c); } }); return out.sort((a, b) => a.cost - b.cost); });
  const cur = pins.map(() => null);
  const clear = (i, c) => cur.every((q, j) => j === i || !q || free(c, q));
  // 1. by priority, each name takes its best free place
  pins.forEach((p, i) => { cur[i] = spots[i].find((c) => clear(i, c)) || null; });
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
  return cur.map((c) => c && { x: c.x, y: c.y, a: c.a, bx: c.bx });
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
