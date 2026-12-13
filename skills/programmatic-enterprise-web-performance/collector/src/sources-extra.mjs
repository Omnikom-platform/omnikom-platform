import fs from 'node:fs';
import path from 'node:path';
import { readPage, GOOGLE_HOME } from './read.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const pexec = promisify(execFile);
import { parseCard, cardToData } from './mapsList.mjs';
import { read as usBrowserRead, parseTrends } from './us-browser-reader.mjs';
import { portForExit } from './exits.mjs';
import os from 'node:os';

const pace = () => new Promise(r => setTimeout(r, 9000 + Math.random() * 6000)); // >=4s human pace per request

// ---------- MAPS GRID (viewport-localized: works from any IP) ----------
// Reads the engine's own captures/local/grid/requests.json, opens each request's mapsUrl, reads back the results feed + viewport.
// In-page: scroll div[role="feed"] to the end (LeadForge method, M370), then read every card.
async function mapsFeedExtract(arg) {
  const max = (arg && arg.max) || 120;
  const bt0 = document.body ? document.body.innerText : '';
  if (/unusual traffic|not a robot|recaptcha|detected unusual traffic|before you continue/i.test(bt0)) return { robot: true };
  const feed = document.querySelector('div[role="feed"]');
  if (!feed) return { robot: false, cards: [], note: location.pathname.indexOf('/maps/place/') >= 0 ? 'single-place' : 'no-feed' };
  const m = location.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+),(\d+(?:\.\d+)?)z/);
  const viewport = m ? { lat: +m[1], lng: +m[2], zoom: Math.round(+m[3]) } : null;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const count = () => document.querySelectorAll('div[role="feed"] a.hfpxzc').length;
  let last = -1, stalls = 0;
  for (let step = 0; step < 60; step++) {
    feed.scrollTo(0, feed.scrollHeight);
    await sleep(700 + Math.random() * 200);
    if (/reached the end of the list/i.test(feed.innerText || '')) break;
    const n = count();
    if (n >= max) break;
    stalls = (n === last) ? stalls + 1 : 0;
    last = n;
    if (stalls >= 8) break;
  }
  const abs = (el) => { const raw = el ? el.getAttribute('href') : null; if (!raw) return null; try { return new URL(raw, 'https://www.google.com/').href; } catch (e) { return raw; } };
  const out = [];
  for (const a of document.querySelectorAll('div[role="feed"] a.hfpxzc')) {
    const card = a.closest('div[jsaction]') || a.parentElement;
    const txt = card ? card.innerText : '';
    const web = card ? card.querySelector('a[data-value="Website"]') : null;
    const lines = txt.split('\n').map(s => s.trim()).filter(Boolean);
    out.push({ name: a.getAttribute('aria-label'), href: abs(a) || '', website: abs(web), lines });
    if (out.length >= max) break;
  }
  return { robot: false, viewport, cards: out };
}
export async function mapsGrid(pewpDir, { egress = 'us', exits = null, max = 200, perSearch = 120 } = {}) {
  const reqFile = path.join(pewpDir, 'captures', 'local', 'grid', 'requests.json');
  let reqs = [];
  try { reqs = (JSON.parse(fs.readFileSync(reqFile, 'utf8')).requests || []).slice(0, max); } catch { return { maps: [], note: 'no requests.json (run local-grid plan first)' }; }
  const lanes = (exits && exits.length) ? exits : [egress];
  const maps = [];
  const groups = lanes.map(() => []);
  reqs.forEach((q, k) => groups[k % lanes.length].push(q));               // split points across lanes; each lane = one exit, one browser
  await Promise.all(groups.map(async (group, li) => {                     // lanes run in parallel; within a lane points stay serial (per-IP pacing)
   const eg = lanes[li];
   for (const q of group) {
    await pace();
    const r = await readPage({ url: q.mapsUrl, selector: 'div[role="feed"] a.hfpxzc, a[href*="/maps/place"]', egress: eg, device: 'desktop', profileId: 'maps-' + q.point.id, extract: 'basic', evaluate: mapsFeedExtract, evaluateArg: { max: perSearch }, waitSelector: 'div[role="feed"]', waitMs: 2500 });
    const ex = r.extracted, page = { title: r.title || null, extractError: r.extractError || r.error || null };
    if (!ex || ex.robot) { maps.push({ id: q.id, query: q.query, city: q.city, egress: eg, ...(ex ? { robotCheck: true, blocked: 'robot check' } : { blocked: 'page not read' }), ...page, at: Date.now() }); continue; }  // image-grid = recorded BLOCKED, never solved; next point continues (owner: no 24h stop)
    const seen = new Set();
    const places = [];
    for (const raw of (ex.cards || [])) {
      const parsed = parseCard(raw);
      if (!parsed) continue;
      if (parsed.cid) { if (seen.has(parsed.cid)) continue; seen.add(parsed.cid); }
      const d = cardToData(parsed, q.city || '', q.country || null);
      d.pos = places.length + 1;
      places.push(d);
    }
    const pack = places.slice(0, 20).map((d, i) => ({ position: i + 1, name: d.name, rating: d.rating ? +d.rating : null, reviews: d.reviewCount ? +String(d.reviewCount).replace(/,/g, '') : null, category: d.category || '', website: d.website || '', sponsored: false }));
    maps.push({ id: q.id, query: q.query, city: q.city, location: q.location, viewport: ex.viewport, device: 'desktop', language: q.language || 'en', point: q.point, count: places.length, places, pack, note: ex.note || null, ...page, at: Date.now() });
   }
  }));
  return { maps };
}

// ---------- TRENDS (google — high wall risk from datacenter IP) ----------
function extractTrends() {
  const bt = document.body ? document.body.innerText : '';
  if (/unusual traffic|not a robot|recaptcha/i.test(bt)) return { robot: true };
  const rows = (sel) => Array.from(document.querySelectorAll(sel)).map(el => { const t = (el.innerText || '').replace(/\s+/g, ' ').trim(); const m = t.match(/^(.*?)(\d{1,3})$/); return m ? { name: m[1].trim(), value: +m[2] } : null; }).filter(Boolean);
  const regions = rows('[aria-label*="region" i] li, .geo-widget-wrapper li, [data-id] .label-text');
  return { robot: false, regions };
}
// Network read (no browser): the Trends API's two plain keyed requests through the US exit, over the transport google-local.mjs uses
// (curl.exe via SOCKS): explore -> the GEO_MAP widget's token + request -> widgetdata/comparedgeo -> parseTrends (the proven parser).
// UNPROVEN live: it runs clean on a US exit only on a real run. A wall, a missing widget or an empty table is null: never a fake number.
const TRENDS_HOST = 'https://trends.google.com';
const curlTransport = async (args) => (await pexec('curl.exe', args, { maxBuffer: 16 * 1024 * 1024 })).stdout;
const trendsWalled = (s) => !/^\s*(?:\)\]\}'|\{)/.test(s) && /\/sorry\/|unusual traffic|error 429|too many requests/i.test(s);   // a wall is an HTML page; a JSON body is data
export async function trendsNet(service, { geo = 'US', socksPort = 1081, exec = curlTransport } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trends-'));
  const jar = path.join(dir, 'cookies.txt');
  const get = (url, jarFlag) => exec(['-s', '-m', '30', '--socks5-hostname', '127.0.0.1:' + socksPort, '--compressed', '-A', DIR_UA, '-H', 'Accept-Language: en-US,en;q=0.9', jarFlag, jar, url]).then(String);
  try {
    const req1 = JSON.stringify({ comparisonItem: [{ keyword: service, geo, time: 'today 12-m' }], category: 0, property: '' });
    const body1 = await get(TRENDS_HOST + '/trends/api/explore?hl=en-US&tz=0&req=' + encodeURIComponent(req1), '-c');
    if (trendsWalled(body1)) return null;
    let widget;
    try { widget = (JSON.parse(body1.replace(/^\)\]\}'?,?\s*/, '')).widgets || []).find((w) => w && /GEO_MAP/.test(w.id)); } catch { return null; }
    if (!widget || !widget.token || !widget.request) return null;
    const body2 = await get(TRENDS_HOST + '/trends/api/widgetdata/comparedgeo?hl=en-US&tz=0&req=' + encodeURIComponent(JSON.stringify(widget.request)) + '&token=' + encodeURIComponent(widget.token) + '&geo=' + encodeURIComponent(geo), '-b');
    if (trendsWalled(body2)) return null;
    const parsed = parseTrends(body2);
    if (!parsed || !(parsed.regions || []).length) return null;
    return { service, period: 'past 12 months', geo, address: TRENDS_HOST + '/trends/explore?geo=' + encodeURIComponent(geo) + '&q=' + encodeURIComponent(service), regions: parsed.regions, source: 'google-trends-net', at: Date.now() };
  } catch { return null; }   // curl failed or the tunnel is down: no read, no number
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const paceDefault = pace, readPageDefault = readPage, usBrowserReadDefault = usBrowserRead;
// deps = test seams (the real functions by default)
export async function trends(service, geo, { egress = 'us', clientState = null, deps = {} } = {}) {
  const { net = trendsNet, pace = paceDefault, readPage = readPageDefault, usBrowserRead = usBrowserReadDefault } = deps;   // shadows the module's own names inside this function only
  await pace();
  const viaNet = await net(service, { geo: 'US', socksPort: portForExit(egress) ?? 1081 });   // the regions table is by US state; the exit's own SOCKS port
  if (viaNet) return { ...viaNet, client: { state: clientState } };
  const url = 'https://trends.google.com/trends/explore?geo=' + encodeURIComponent(geo || 'US') + '&q=' + encodeURIComponent(service);
  let ex = null;
  try {
    const r = await readPage({ url, selector: 'widget, .widget, trends-widget', egress, device: 'desktop', profileId: 'trends-' + service.replace(/\W/g, '').slice(0, 16), extract: 'basic', evaluate: extractTrends, waitMs: 5000 });
    ex = r.extracted;
  } catch { ex = null; }  // the datacenter path is IP-walled for Trends; fall through to the US real-Edge reader
  if (ex && !ex.robot && (ex.regions || []).length) return { service, period: 'past 12 months', geo: geo || 'US', address: url, regions: ex.regions, client: { state: clientState }, source: 'google-trends', at: Date.now() };
  // Walled fallback: read the interest-by-region series through the US real, non-headless Edge (us-browser-reader).
  const fb = await usBrowserRead({ which: 'trends', query: service, geo: geo || 'US' }).catch(() => null);
  if (fb && !fb.robot && (fb.regions || []).length) return { service, period: 'past 12 months', geo: geo || 'US', address: url, regions: fb.regions, client: { state: clientState }, source: 'us-browser-reader', at: Date.now() };
  return null; // no fake number: skip -> no capture, importer sees fewer rows
}

// ---------- SOCIAL (public profiles; login walls -> blocked) ----------
function extractSocial() {
  const bt = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ');
  const walled = /log in|sign up to see|create an account|you must log in/i.test(bt.slice(0, 400));
  const toN = (s) => { if (!s) return null; const mult = /K/i.test(s) ? 1e3 : /M/i.test(s) ? 1e6 : 1; const f = parseFloat(s.replace(/,/g, '')); return Number.isFinite(f) ? Math.round(f * mult) : null; };
  const pick = (txt, re) => { const m = txt && txt.match(re); return m ? toN(m[1]) : null; };
  // B-SOCIAL: a public profile's counts live in og:description even behind a soft login banner ("1,234 Followers, 567 Following, 89 Posts ...").
  const meta = document.querySelector('meta[property="og:description"]') || document.querySelector('meta[name="description"]');
  const md = meta ? (meta.getAttribute('content') || '') : '';
  let followers = pick(md, /([\d.,]+[KM]?)\s*(?:followers|subscribers)/i);
  let posts = pick(md, /([\d.,]+[KM]?)\s*posts/i);
  if (followers == null) followers = pick(bt, /([\d.,]+[KM]?)\s*(?:followers|subscribers)/i);
  if (posts == null) posts = pick(bt, /([\d.,]+[KM]?)\s*posts/i);
  // a soft wall with the count still read is NOT blocked; block only when no count came through at all
  return { wall: walled && followers == null, followers, posts, title: document.title.slice(0, 80) };
}
export async function social(p, { egress = 'us' } = {}) {
  await pace();
  const r = await readPage({ url: p.profileUrl, selector: 'body', egress, device: 'desktop', profileId: 'soc-' + (p.platform || 'x'), extract: 'basic', evaluate: extractSocial, waitMs: 3000 });
  const ex = r.extracted;
  if (!ex || ex.wall || ex.followers == null) return { platform: p.platform, kind: p.kind, handle: p.handle, profileUrl: p.profileUrl, blocked: ex && ex.wall ? 'login wall' : 'count not shown', at: Date.now() };
  return { platform: p.platform, kind: p.kind, handle: p.handle, profileUrl: p.profileUrl, followers: ex.followers, posts: ex.posts ?? null, at: Date.now() };
}

// ---------- REPUTATION (rating + count ONLY; never a reviewer name or text) ----------
function extractReputation() {
  const bt = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ');
  if (/datadome|access denied|press & hold|unusual traffic/i.test(bt.slice(0, 500))) return { blocked: 'bot wall' };
  // B-REP: the aggregate rating is the star widget's aria-label ("Rated 4.9 out of 5"), never a per-star histogram row.
  let rating = null, reviewCount = null;
  for (const e of Array.from(document.querySelectorAll('[aria-label]'))) {
    const L = e.getAttribute('aria-label') || '';
    const m = /rated\s+([0-5](?:\.\d)?)\s+out of\s+5/i.exec(L) || /\b([0-5]\.\d)\s+stars?\b/i.exec(L);
    if (m) { rating = +m[1]; break; }
  }
  const cm = bt.match(/\(?\s*([\d,]{1,9})\s*\)?\s*(?:google\s+)?(reviews|ratings)\b/i);
  if (cm) reviewCount = +cm[1].replace(/,/g, '');
  // Fallback: only a DECIMAL aggregate ("4.9 (123) reviews"); a bare integer is a histogram star label, not the score.
  if (rating == null) {
    const rm = bt.match(/\b([0-5]\.\d)\s*(?:out of 5|stars?|\u2605)?\s*(?:\u00b7|\|)?\s*\(?([\d,]+)\)?\s*(reviews|ratings)/i);
    if (rm) { rating = +rm[1]; if (reviewCount == null) reviewCount = +rm[2].replace(/,/g, ''); }
  }
  return { rating, reviewCount };
}
const REP_URL = { google: () => GOOGLE_HOME, bbb: (q) => 'https://www.bbb.org/search?find_text=' + encodeURIComponent(q), trustpilot: (q) => 'https://www.trustpilot.com/search?query=' + encodeURIComponent(q), yelp: (q) => 'https://www.yelp.com/search?find_desc=' + encodeURIComponent(q) };
export async function reputation(subject, site, query, { egress = 'us', read = readPage } = {}) {   // read = test seam
  const mk = REP_URL[site]; if (!mk) return null;
  await pace();
  const typed = site === 'google' ? { query: query + ' reviews' } : null;   // Google: typed into the box, never a built URL
  const r = await read({ url: mk(query), typed, selector: 'body', egress, device: 'desktop', profileId: 'rep-' + site, extract: 'basic', evaluate: extractReputation, waitMs: 3000 });
  const ex = r.extracted;
  if (!ex || ex.blocked) return { subject, site, listed: false, url: mk(query), at: Date.now() };
  if (ex.rating == null || ex.reviewCount == null) return { subject, site, listed: false, url: mk(query), at: Date.now() };
  return { subject, site, listed: true, rating: ex.rating, reviewCount: ex.reviewCount, ratingScale: 5, url: mk(query), at: Date.now() };
}

// ---------- ADS (transparency libraries; JS SPAs -> blocked likely) ----------
function extractAds() {
  const bt = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ');
  if (/datadome|access denied|press & hold|unusual traffic|detected unusual/i.test(bt.slice(0, 500))) return { blocked: 'bot wall' };
  const noneRe = /\bno ads\b|not running (?:any )?ads|is ?n'?t running|\bno results\b|\b0 results\b/i;
  // B-ADS: Meta Ad Library shows a total ("~1,200 results"); Google Ads Transparency shows a card grid with NO total -> count the cards.
  const tm = bt.match(/~?\s*(\d[\d,]*)\s*(?:results|ads)\b/i);
  const textCount = tm ? +tm[1].replace(/,/g, '') : null;
  const CARD_SELECTORS = ['creative-preview', 'creative-grid creative-preview', 'priority-creative-grid creative-preview', '.creative-container'];
  let cardCount = 0;
  for (const sel of CARD_SELECTORS) { try { const n = document.querySelectorAll(sel).length; if (n > cardCount) cardCount = n; } catch (e) {} }
  const adCount = textCount != null ? textCount : (cardCount > 0 ? cardCount : null);
  const none = adCount == null ? noneRe.test(bt) : false;
  return { none, adCount, textCount, cardCount };
}
// B-ADS (live-proven mechanism 2026-12-01): Google Ads Transparency has NO results page for a free-text query —
// typing shows an autocomplete dropdown of matching ADVERTISERS (material-list-item, with a "# of ads" column).
// A matching advertiser row = they run Google ads (+ the count); no advertiser row = not running. Cards exist only
// after clicking into one advertiser, so we read the suggestion rows, not creative-preview cards.
export function extractGoogleAds(q) {
  const bt = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ');
  if (/datadome|access denied|press & hold|unusual traffic|detected unusual/i.test(bt.slice(0, 500))) return { blocked: 'bot wall' };
  const panel = /\bAdvertisers\b/.test(bt) && /(#\s*of\s*ads|See more results|Based in)/i.test(bt);
  if (!panel) return { blocked: 'suggestions not rendered' };
  // the advertiser rows sit in body text between the "# of ads" header and the "Websites"/"See more results" block
  const afterHdr = bt.split(/#\s*of\s*ads/i)[1] || '';
  const adv = afterHdr.split(/\bWebsites\b|See more results/i)[0].trim();   // empty => no matching advertiser
  const cm = adv.match(/([~<]?\s*\d[\d.,]*)\s*([KMB])?\s*ads?\b/i);
  let adCount = null;
  if (cm) { let n = parseFloat(cm[1].replace(/[~<,\s]/g, '')); const u = (cm[2] || '').toUpperCase(); if (u === 'K') n *= 1e3; else if (u === 'M') n *= 1e6; else if (u === 'B') n *= 1e9; adCount = Math.round(n); }
  const none = !cm;                 // no "N ads" in the advertiser section = not running Google ads
  const match = none ? null : adv.slice(0, 120);
  return { none, adCount, match };
}

export async function ads(advertiser, library, query, { egress = 'us' } = {}) {
  const url = library === 'google-transparency'
    ? 'https://adstransparency.google.com/?region=US'
    : 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&q=' + encodeURIComponent(query) + '&media_type=all';
  await pace();
  const isG = library === 'google-transparency';
  const r = await readPage({ url, selector: 'body', egress, device: 'desktop', profileId: 'ads-' + library, extract: 'basic',
    evaluate: isG ? extractGoogleAds : extractAds, evaluateArg: isG ? query : null,
    actions: isG ? [{ click: 'search-input input' }, { type: ['search-input input', query] }, { press: 'Enter' }, { waitMs: 4000 }] : null,
    waitMs: isG ? 3000 : 5000, waitSelector: null });
  const ex = r.extracted;
  if (!ex) return { advertiser, library, region: 'US', blocked: 'page not read', url, at: Date.now() };
  if (ex.none) return { advertiser, library, region: 'US', running: false, url, at: Date.now() };
  if (ex.adCount == null) return { advertiser, library, region: 'US', blocked: 'count not shown', url, at: Date.now() };
  return { advertiser, library, region: 'US', running: true, adCount: ex.adCount, url, at: Date.now() };
}

// B-DIR (2026-12-01): replaces the last owner-browser capture (capture-directories). Detects the client's
// presence on each citation directory from ONE Bing web fetch (curl through the SOCKS exit). NOTE 2026-12-02:
// the Bing WEB SERP (/search) IP-localizes and degrades on this datacenter exit via EVERY method (curl, got-scraping
// AND a full browser with a location cookie) — the relevance guard below turns a degraded/irrelevant SERP into an
// honest BLOCKED. For the LOCAL-RANKING signal use bing-local.mjs (maps/overlaybfpr + bbox), viewport-localized not
// IP-localized, proven 2026-12-02. Bing's
// site: operator is soft, so we map the organic result hosts of a "name" + city search to the directory list.
// 'listed' + url + NAP-from-snippet is the MSR-010 presence signal; honest 'not listed' / 'BLOCKED'.
const DIR_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function bingFetch(query, socksPort = 1081) {
  const url = 'https://www.bing.com/search?q=' + encodeURIComponent(query) + '&cc=us&setlang=en';
  const { stdout } = await pexec('curl.exe', ['-s', '-m', '25', '--socks5-hostname', '127.0.0.1:' + socksPort, '-A', DIR_UA, url], { maxBuffer: 16 * 1024 * 1024 });
  return stdout || '';
}

function unwrapBing(href) {
  try { const u = new URL(href); if (/bing\.com\/ck\/a/.test(href)) { const p = u.searchParams.get('u'); if (p && p.startsWith('a1')) return atob(p.slice(2).replace(/-/g, '+').replace(/_/g, '/')); } } catch (e) {}
  return href;
}

function bingResults(html) {
  const out = [];
  for (const m of html.matchAll(/<li class="b_algo"[\s\S]*?(?=<li class="b_algo"|<\/ol>)/g)) {
    const seg = m[0];
    let hm = seg.match(/<h2>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!hm || !/^https?:/.test(hm[1])) continue;
    const realUrl = unwrapBing(hm[1].replace(/&amp;/g, '&'));
    let host = '';
    try { host = new URL(realUrl).hostname.replace(/^www\.|^m\./, ''); } catch (e) { continue; }
    hm = [hm[0], realUrl, hm[2]];
    const pm = seg.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    out.push({ url: hm[1], host, title: hm[2].replace(/<[^>]+>/g, '').trim().slice(0, 90), snippet: (pm ? pm[1] : '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240) });
  }
  return out;
}

function napFromSnippet(s) {
  const phone = (s.match(/\(?\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}/) || [])[0] || null;
  const address = (s.match(/\d{2,6}\s+[\w.\s]+?(?:Rd|Road|St|Street|Ave|Avenue|Blvd|Dr|Drive|Way|Ln|Lane|Ct|Pkwy|Hwy|Suite|Ste)\b[^,]*,?[^,]*,?\s*[A-Z]{2}\s*\d{5}/i) || [])[0] || null;
  return { phone, address };
}

export async function bingDebug(query, socksPort = 1081) { return bingResults(await bingFetch(query, socksPort)).map(r => ({ host: r.host, url: r.url.slice(0, 80), title: r.title })); }

export async function directories(name, city, domains, { socksPort = 1081 } = {}) {
  const queries = [name + ' ' + city, name + ' ' + city.split(',')[0]];
  const results = [];
  let fetched = false;
  for (const q of queries) {
    try { const r = bingResults(await bingFetch(q, socksPort)); if (r.length) { fetched = true; results.push(...r); } } catch (e) { /* try next query */ }
  }
  if (!fetched) return domains.map(d => ({ directory: d, status: 'BLOCKED', url: null, reason: 'Bing returned no organic results through the US exit (fetch failed or walled)', unblock: 'check the SOCKS tunnel on port ' + socksPort + ' then retry', via: 'bing-web-fetch', at: Date.now() }));
  // Relevance guard (never emit a false 'not listed'): a flagged datacenter exit gets a degraded SERP that collapses the
  // query to the dominant first-token entity and never references THIS business. If no distinctive token (surname / city /
  // phone digits) appears in any result, the SERP is off-target -> BLOCKED, not 'not listed'. Proven needed 2026-12-01.
  const corpus = results.map(r => (r.host + ' ' + r.title + ' ' + r.snippet)).join(' | ').toLowerCase();
  const nameToks = name.toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const distinctive = [...nameToks.slice(1), (city || '').split(',')[0].toLowerCase().trim()].filter(Boolean);
  const hit = distinctive.some(t => t && corpus.includes(t));
  if (!hit) return domains.map(d => ({ directory: d, status: 'BLOCKED', url: null, reason: 'the US exit returned a datacenter-degraded SERP that does not reference the business (the query collapses to the dominant first-token entity); directory presence cannot be read from this exit', unblock: 'run through a paid residential US exit at the client location (the same gate as Google organic SERP and Trends)', via: 'bing-web-fetch', at: Date.now() }));
  return domains.map(domain => {
    const hit = results.find(r => { if (!r.host.endsWith(domain)) return false; try { return new URL(r.url).pathname.replace(/\/$/, '').length > 1; } catch (e) { return false; } });
    if (hit) { const nap = napFromSnippet(hit.snippet); return { directory: domain, status: 'listed', url: hit.url, title: hit.title, name: null, address: nap.address, phone: nap.phone, via: 'bing-web-fetch', at: Date.now() }; }
    return { directory: domain, status: 'not listed', url: null, reason: 'not in the US-located Bing web results for the exact name + city (a listing ranked lower is not ruled out from this exit)', via: 'bing-web-fetch', at: Date.now() };
  });
}

// B-IDX (2026-12-01): index-coverage source — was ORPHANED (writeIndexCaptures dispatched, but collect.mjs never created an
// 'index' job). Curl-Bing site:<domain> (Bing is the engine's primary proxy when Google is walled, collect.mjs:51). Relevance
// guard: a real site: SERP has organic results ON the domain; a flagged datacenter exit returns off-domain junk + a bogus count
// (proven: site:amritre.com -> hiking-trail sites, "87,100 results"). No on-domain result -> BLOCKED, never a false count.
// B-IDX2 (2026-12-01): free, LOCATION-INDEPENDENT index floor — the client's own sitemap.xml + robots.txt.
// Rule 1: the INDEXED count (Bing site:) is datacenter-degraded, but the DECLARED-pages count needs NO residential exit —
// the proper location for it is the client's own site. curl -L --compressed over the US tunnel (consistent with bingFetch).
export { sitemapIndex } from './sitemap-read.mjs';
import { sitemapIndex } from './sitemap-read.mjs';
export async function indexCoverage(domain, { socksPort = 1081 } = {}) {
  const d = String(domain || '').replace(/^www\./, '').toLowerCase().trim();
  if (!d) return { type: 'index', engine: 'bing', domain: d, at: Date.now(), blocked: 'no domain given' };
  const sm = await sitemapIndex(d, { socksPort }).catch(() => null);          // free floor first (Rule 1: no exit needed)
  const declared = sm && typeof sm.declaredUrls === 'number' ? sm.declaredUrls : null;
  let html = '';
  try { html = await bingFetch('site:' + d, socksPort); } catch (e) { html = ''; }
  const results = bingResults(html);
  const onDomain = results.filter(r => { try { return new URL(r.url).hostname.replace(/^www\.|^m\./, '').endsWith(d); } catch (e) { return false; } });
  if (!onDomain.length) {
    return { type: 'index', engine: 'bing', domain: d, at: Date.now(), declaredUrls: declared, sitemap: sm,
      serp: declared != null ? { resultStats: declared + ' URLs declared in sitemap (free floor)', footer: '', organic: [], declaredUrls: declared, sitemapOnly: true } : undefined,
      blocked: 'the Bing site: INDEXED count is datacenter-degraded from this flagged exit' + (declared != null ? ' — declaredUrls is the free sitemap floor (location-independent)' : ' and the site has no readable sitemap'),
      unblock: 'paid residential US exit at the client location for the true INDEXED count (shared gate with organic SERP, Trends, directories); the sitemap DECLARED count needs no exit' };
  }
  const cm = html.match(/<span class="sb_count"[^>]*>([^<]+)<\/span>/i);
  const resultStats = cm ? cm[1].replace(/<[^>]+>/g, '').trim() : (onDomain.length + '+ results');
  return { type: 'index', engine: 'bing', domain: d, at: Date.now(), declaredUrls: declared, sitemap: sm,
    serp: { resultStats, footer: '', organic: onDomain.map(r => ({ url: r.url })), declaredUrls: declared } };
}
