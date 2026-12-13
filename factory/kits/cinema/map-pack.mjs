// the build-time packer of the phone map's names, one layout per width step. The page only reads the result.
// Rule (HEAD 22:16): a name's hit strip is at least 44 px wide and 24 px tall, no two strips overlap, each keeps 10 px from every
// light's centre, 8 px edge air. A light whose name has no place under that rule leaves the square map and goes into that width's band.
// No clock and no random number in the search (a budget of search steps instead), so two builds give the same layout.
import { packPins } from './map-pack-pins.mjs'; import { fit } from './src/fit.js'; import { CITY } from './places.mjs';
export const BH = 196, CAP = 28;   // a band's height and its caption's (style.css .v-inset)
export const SW = 44, SH = 24, EDGE = 8, K = 5.5, STEPS = [320, 360, 390];
const ctx = (r) => { const pt = (c) => [r.pose.dx + r.pose.s * c.u / 100 * r.iw, r.pose.dy + r.pose.s * c.v / 100 * r.ih];
  const lightOf = (c) => { const m = r.marks.find((m) => m[4] === c.city); return m ? [(m[0] + m[2]) / 2, (m[1] + m[3]) / 2] : null; };
  return { pt, lightOf, onMap: (c) => { const l = lightOf(c), p = pt(c); return !!l && Math.hypot(l[0] - p[0], l[1] - p[1]) < 40; } }; };
const mk = (c, xy) => ({ x: xy[0], y: xy[1], a: /^[lrtb]$/.test(c.a) ? c.a : 'r', w: 2 * K + 7 + c.sw, h: Math.max(2 * K, c.sh), sw: c.sw, sh: c.sh });
const r1 = (n) => Math.round(n * 10) / 10;
// one width step: r = { w, fade, pose, iw, ih, marks, cities }, valley = the cities that stand in a valley band at this width
export function packStep(r, valley) {
  const C = ctx(r), by = (a, b) => a.pri - b.pri || (a.city < b.city ? -1 : 1);
  const run = (list) => packPins(list.map((c) => mk(c, C.pt(c))), r.w, r.w, K, { inset: [r.fade[0] + 3, EDGE, 19, EDGE], strip: SH, stripW: SW });
  let list = r.cities.filter((c) => !valley.has(c.city)).sort(by), at = run(list); const band = [];
  // HEAD 23:02: a name with no place leaves the square with its light (the band names it). First every name without a place goes;
  // then each comes back alone, by priority, and stays if the whole map still packs. Same input, same steps: the same layout.
  const full = (a) => a.every(Boolean);
  if (!full(at)) { const out = list.filter((c, i) => !at[i]); let keep = list.filter((c, i) => at[i]); at = run(keep);
    for (let n = 0; !full(at) && n < 30; n++) { out.push(...keep.filter((c, i) => !at[i])); keep = keep.filter((c, i) => at[i]); at = run(keep); }
    for (const c of out.sort(by)) { const tryList = [...keep, c].sort(by), a2 = run(tryList); if (full(a2)) { keep = tryList; at = a2; } else band.push(c.city); }
    list = keep; }
  const map = {}; list.forEach((c, i) => { const p = at[i]; if (p) map[c.city] = slim(p); });
  return { w: r.w, map, band: band.sort(), valley: [...valley].sort(), bands: bandsOf(r, [...valley, ...band]) };
}
const slim = (p) => ({ a: p.a, nx: p.nx, ny: p.ny, hv: r1(p.hv), sg: p.sg ? p.sg.map(r1) : null, st: p.st.map(r1), li: p.li.map(r1) });
// HEAD 23:20: every city off the square map stands in the band of its own valley (places.mjs), the bands in her order of valleys. A band's pose and
// names (px from the band's own corner): its lights framed under the caption, then packed by the map's rule. The lights stand in the middle when
// every name finds its place so; else they give the long names more room on one side. The pose that names the most cities stays.
export function bandsOf(r, off) {
  const order = [...new Set(Object.values(CITY).map((c) => c.v))], by = (a, b) => a.pri - b.pri || (a.city < b.city ? -1 : 1);
  const vs = order.filter((v) => off.some((c) => CITY[c].v === v));
  return vs.map((v, n) => { const list = r.cities.filter((c) => off.includes(c.city) && CITY[c.city].v === v).sort(by), fb = n === vs.length - 1 ? r.fade[1] : 0, e = K + 1;
    const pts = list.map((c) => ({ x: c.u / 100 * r.iw, y: c.v / 100 * r.ih, l: -e, t: -e, r: e, b: e })), wide = Math.max(...list.map((c) => c.sw)) + 2 * K + 7 + 12; let best = null;
    for (const [pl, pr] of [[32, 32], [wide, 32], [32, wide]]) {
      const f = fit(pts, { w: r.w, h: BH, pad: [CAP + 8, pr, fb + 12, pl] }, { cover: { w: r.iw, h: r.ih }, sMax: 1 });
      const at = packPins(list.map((c) => mk(c, [f.dx + f.s * c.u / 100 * r.iw, f.dy + f.s * c.v / 100 * r.ih])), r.w, BH, K, { inset: [CAP, EDGE, fb + 3, EDGE], strip: SH, stripW: SW });
      const k = at.filter(Boolean).length; if (!best || k > best.k) best = { k, at, f }; if (k === list.length) break; }
    const at = {}; list.forEach((c, i) => { if (best.at[i]) at[c.city] = slim(best.at[i]); });
    return { v, cities: list.map((c) => c.city), pose: { s: +best.f.s.toFixed(5), dx: r1(best.f.dx), dy: r1(best.f.dy) }, at }; });
}
// every width step: 320 and 360 keep their valley bands; 390 takes the bands of 360 (HEAD 23:02: 390 uses the band)
export function packAll(d) { const C0 = ctx(d[360]), v360 = new Set(d[360].cities.filter((c) => !C0.onMap(c)).map((c) => c.city)), out = {};
  for (const w of STEPS) { const C = ctx(d[w]); out[w] = packStep(d[w], w === 390 ? v360 : new Set(d[w].cities.filter((c) => !C.onMap(c)).map((c) => c.city))); }
  return out; }
