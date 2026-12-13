// The height grid of terrain-data.js, read back (). Written by terrain.mjs, which imports ABC from here,
// so the writer and the reader share one alphabet. One character a cell: character 0 of ABC = the bay, 1..89 = the cell's
// code minus what its neighbours predict (left + up - up-left) plus 45, 90 = the code itself in the next two characters.
// A code c is a height: h = sign(c - zc) * maxh * (|c - zc| / (254 - zc)) ^ pow (metres; fine steps on the low land).
export const ABC = Array.from({ length: 92 }, (_, i) => String.fromCharCode(35 + i)).filter((c) => c !== '\\').join('');
export const heightOf = (T, c) => Math.sign(c - T.zc) * T.maxh * Math.pow(Math.abs(c - T.zc) / (254 - T.zc), T.pow);
export function decodeHeights(T, txt) {
  const n = T.gw * T.gh, h = new Float32Array(n), water = new Uint8Array(n), st = new Int16Array(n), at = new Int8Array(128).fill(-1);
  for (let i = 0; i < ABC.length; i++) at[ABC.charCodeAt(i)] = i;
  const lut = Float32Array.from({ length: 255 }, (_, c) => heightOf(T, c));
  let o = 0;
  for (let j = 0; j < T.gh; j++) for (let i = 0; i < T.gw; i++) {
    const k = j * T.gw + i, s = at[txt.charCodeAt(o++)];
    if (s < 0) throw new Error('terrain: a character outside the alphabet at ' + (o - 1));
    if (s === 0) { st[k] = T.zc; water[k] = 1; continue; }
    const l = i ? st[k - 1] : T.zc, u = j ? st[k - T.gw] : T.zc, ul = i && j ? st[k - T.gw - 1] : T.zc;
    const c = s === 90 ? at[txt.charCodeAt(o++)] * 91 + at[txt.charCodeAt(o++)] : Math.max(0, Math.min(254, l + u - ul)) + s - 45;
    st[k] = c; h[k] = lut[c];
  }
  if (o !== txt.length) throw new Error('terrain: the grid text is ' + txt.length + ' characters, read ' + o);
  return { h, water };
}
