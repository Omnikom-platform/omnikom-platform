// google-local.mjs — Google Maps local pack via tbm=map pb endpoint (IP-independent; curl-replayable)
// Proven 2026-12-02: location lives in pb (!2d<lon>!3d<lon>), not the exit IP. Not /sorry-walled.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const pexec = promisify(execFile);

// captured constant pb (display flags). Query/lat/lon/alt/n are substituted.
const PB = "%211sreal+estate+agents+Fremont+CA%214m8%211m3%211d50612.45720940512%212d-121.9886%213d37.5485%213m2%211i1024%212i768%214f13.1%217i20%2110b1%2112m59%211m5%2118b1%2130b1%2131m1%211b1%2134e1%212m4%215m1%216e2%2120e3%2139b1%216m30%2132i1%2149b1%2163m0%2166b1%2185b1%21114b1%21149b1%21206b1%21209b1%21212b1%21215b1%21216b1%21222b1%21223b1%21234b1%21235b1%21246b1%21253b1%21260b1%21262b1%21266b1%21270b1%21271b1%21273b1%21281b1%21294b1%21302i300%21303i100%21317b1%21327m0%2110b1%2112b1%2113b1%2114b1%2116b1%2117m1%213e1%2120m3%215e2%216b1%2114b1%2146m1%211b0%2196b1%2197m1%212b1%2199b1%2119m4%212m3%211i360%212i120%214i8%2120m57%212m2%211i203%212i100%213m2%212i4%215b1%216m6%211m2%211i86%212i86%211m2%211i408%212i240%217m33%211m3%211e1%212b0%213e3%211m3%211e2%212b1%213e2%211m3%211e2%212b0%213e3%211m3%211e8%212b0%213e3%211m3%211e10%212b0%213e3%211m3%211e10%212b1%213e2%211m3%211e10%212b0%213e4%211m3%211e9%212b1%213e2%212b1%219b0%2115m8%211m7%211m2%211m1%211e2%212m2%211i195%212i195%213i20%2122m5%211sp6sPa9XpEIm_0PEPwN_MQA%217e81%2114m1%213sp6sPa9XpEIm_0PEPwN_MQA%2115i9937%2124m108%211m25%2113m9%212b1%213b1%214b1%216i1%218b1%219b1%2114b1%2120b1%2125b1%2118m14%213b1%214b1%215b1%216b1%2113b1%2114b1%2117b1%2121b1%2122b1%2132b1%2133m1%211b1%2134b1%2136e2%2110m1%218e3%2111m1%213e1%2117b1%2120m2%211e3%211e6%2124b1%2125b1%2126b1%2127b1%2129b1%2130m1%212b1%2136b1%2137b1%2139m3%212m2%212i1%213i1%2143b1%2152b1%2154m1%211b1%2155b1%2156m1%211b1%2161m2%211m1%211e1%2165m5%213m4%211m3%211m2%211i224%212i298%2172m22%211m8%212b1%215b1%217b1%2112m4%211b1%212b1%214m1%211e1%214b1%218m10%211m6%214m1%211e1%214m1%211e3%214m1%211e4%213sother_user_google_review_posts__and__hotel_and_vr_partner_review_posts%216m1%211e1%219b1%2189b1%2190m2%211m1%211e2%2198m4%211b1%212b1%213b1%216b0%21103b1%21113b1%21114m3%211b1%212m1%211b1%21117b1%21122m1%211b1%21126b1%21127b1%21128m1%211b1%2126m4%212m3%211i80%212i92%214i8%2130m28%211m6%211m2%211i0%212i0%212m2%211i530%212i768%211m6%211m2%211i974%212i0%212m2%211i1024%212i768%211m6%211m2%211i0%212i0%212m2%211i1024%212i20%211m6%211m2%211i0%212i748%212m2%211i1024%212i768%2134m19%212b1%213b1%214b1%216b1%218m6%211b1%213b1%214b1%215b1%216b1%217b1%219b1%2112b1%2114b1%2120b1%2123b1%2125b1%2126b1%2131b1%2137m1%211e81%2142b1%2149m10%213b1%216m2%211b1%212b1%217m2%211e3%212b1%218b1%219b1%2110e2%2150m3%212e2%213m1%213b1%2161b1%2167m5%217b1%2110b1%2114b1%2115m1%211b0%2169i805%2177b1";
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function buildPb(query, lat, lon, { n = 20, alt = 50612.45 } = {}) {
  let pb = decodeURIComponent(PB);
  pb = pb.replace(/!1s[^!]*/, '!1s' + encodeURIComponent(query).replace(/%20/g, '+'));
  pb = pb.replace(/!1d[-\d.]+/, '!1d' + alt);
  pb = pb.replace(/!2d[-\d.]+/, '!2d' + lon);
  pb = pb.replace(/!3d[-\d.]+/, '!3d' + lat);
  pb = pb.replace(/!7i\d+/, '!7i' + n);
  return pb;
}

export function googleLocalUrl(query, lat, lon, opts = {}) {
  const pb = buildPb(query, lat, lon, opts);
  const q = encodeURIComponent(query).replace(/%20/g, '+');
  return 'https://www.google.com/search?tbm=map&authuser=0&hl=en&gl=us&q=' + q + '&pb=' + encodeURIComponent(pb);
}

const g = (o, p) => { try { return p.reduce((a, k) => a?.[k], o); } catch { return undefined; } };

export function placeReviews(B) {
  // review count: B[4][8]; also the "38 reviews" text + placeid live at B[4][3]
  const n = g(B, [4, 8]);
  const txt = g(B, [4, 3, 1]);
  const pid = (JSON.stringify(g(B, [4, 3, 0]) || '').match(/placeid=([\w-]+)/) || [])[1] || null;
  return { reviews: typeof n === 'number' ? n : (txt ? parseInt(String(txt).replace(/\D/g, ''), 10) : null), placeId: pid };
}

export function normalizeBusiness(B) {
  const { reviews, placeId } = placeReviews(B);
  return {
    name: B[11],
    rating: g(B, [4, 7]) ?? null,
    reviews,
    placeId,
    address: (Array.isArray(B[2]) ? B[2].join(', ') : B[18]) || null,
    categories: Array.isArray(B[13]) ? B[13] : (B[13] ? [B[13]] : []),
    phone: g(B, [178, 0, 0]) || g(B, [178, 0, 3]) || null,
    website: g(B, [7, 0]) || null,
    lat: g(B, [9, 2]) ?? null, lon: g(B, [9, 3]) ?? null,
    cid: B[10] || null,
  };
}

// General finder: every business array in the tree (handles the list AND a single-place panel).
export function findBusinessArrays(root) {
  const found = [];
  const walk = (n, d) => {
    if (d > 16 || !Array.isArray(n)) return;
    if (typeof n[11] === 'string' && (typeof g(n, [4, 7]) === 'number' || typeof g(n, [7, 0]) === 'string')) {
      found.push(n); return; // a business array; don't descend into it
    }
    for (const c of n) walk(c, d + 1);
  };
  walk(root, 0);
  return found;
}

export function normalizeLocal(raw) {
  raw = raw.replace(/^\)\]\}'/, '').trim();
  const data = JSON.parse(raw);
  const arrays = findBusinessArrays(data);
  const seen = new Set();
  const rows = [];
  for (const B of arrays) {
    const b = normalizeBusiness(B);
    const key = b.cid || (b.name + '|' + (b.address || ''));
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ rank: rows.length + 1, ...b });
  }
  return rows;
}
export async function googleLocal(query, lat, lon, { socksPort = 1081, n = 20, alt } = {}) {
  const url = googleLocalUrl(query, lat, lon, { n, ...(alt ? { alt } : {}) });
  const { stdout } = await pexec('curl.exe', ['-s', '-m', '30', '--socks5-hostname', '127.0.0.1:' + socksPort,
    '--compressed', '-A', UA, '-H', 'Accept-Language: en-US,en;q=0.9', url], { maxBuffer: 64 * 1024 * 1024 });
  if (/\/sorry\/|unusual traffic/i.test(stdout)) throw new Error('google-local: walled');
  return normalizeLocal(stdout);
}
