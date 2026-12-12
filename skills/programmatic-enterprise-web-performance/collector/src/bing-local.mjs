// src/bing-local.mjs
// Bing LOCAL businesses as a NETWORK REQUEST (maps/overlaybfpr), located by an explicit bounding box — NOT the exit IP.
// PROVEN 2026-12-02: the web SERP (bing.com/search) IP-localizes and returns a datacenter-degraded SERP from our
// GCP us-central exit (results localize to the IP's region, generic queries collapse to the first token). This
// endpoint localizes by the localMapView bbox, so it returns the client's TRUE local results from any US exit.
// Data pulls are curl (network request); a short headless cookie-mint runs rarely (the maps page sets JS session
// state a raw curl can't reproduce — fully-browserless prime is UNPROVEN, see POSITION 2026-12-02).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { reachEngine, typeQuery } from '../../scripts/lib-reach-engine.mjs';
import fs from 'node:fs';
import path from 'node:path';
const pexec = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// Bing localMapView = N~W~S~E (lat~lon~lat~lon). radiusKm -> degree deltas around a center point.
export function bboxFromPoint(lat, lon, radiusKm = 6) {
  const dLat = radiusKm / 111.32;
  const dLon = radiusKm / (111.32 * Math.cos(lat * Math.PI / 180));
  const N = (lat + dLat).toFixed(6), S = (lat - dLat).toFixed(6);
  const W = (lon - dLon).toFixed(6), E = (lon + dLon).toFixed(6);
  return N + '~' + W + '~' + S + '~' + E;
}

// Pure parser: local businesses from an overlaybfpr body. Dedupe by ypid. No network, no browser.
export function parseBingLocal(body) {
  const u = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  const t = u(body);
  const re = /"([^"]{2,80})"\s*,\s*"id"\s*:\s*"(ypid:[^"]+)"\s*,\s*"address"\s*:\s*"([^"]{3,100})"/g;
  const seen = new Set(), out = [];
  for (const m of t.matchAll(re)) {
    const ypid = m[2];
    if (seen.has(ypid)) continue;
    seen.add(ypid);
    out.push({ name: m[1].trim(), ypid, address: m[3].trim() });
  }
  return out;
}

// Pull local businesses for a query at a point. The /maps page JS builds the real overlaybfpr request (with params a
// hand-built URL lacks) and loads results on scroll; we capture THAT request and replay it via curl through the US exit
// with the session cookies as a header. Proven 2026-12-02 (matches _bing-overlay-parse.mjs: 150 KB, real Fremont agents).
// BROWSE-LIKE-A-PERSON: Bing Maps is reached like a person (start page, 'bing maps' typed, its own result picked) and the query is typed in its own box;
// the located view comes from the context's geolocation, set below. launchFn, ensureUsExit and reachOpts are test seams.
export async function bingLocal(query, lat, lon, { egress = 'us', socksPort = 1081, launchFn = null, ensureUsExit = null, reachOpts = {} } = {}) {
  try { const ensure = ensureUsExit || (await import('./net.mjs')).ensureUsExit; await ensure(); } catch (e) {}
  const launch = launchFn || (await import('./engine.mjs')).launch;
  const { ctx } = await launch({ profileId: 'bing-local', egress, headless: true, device: 'desktop' });
  let overlay = null;
  try {
    await ctx.grantPermissions(['geolocation']);
    await ctx.setGeolocation({ latitude: lat, longitude: lon });
    const page = await ctx.newPage();
    page.on('request', (req) => { const u = req.url(); if (/\/maps\/overlaybfpr/.test(u) && !overlay) overlay = { url: u, headers: req.headers() }; });
    const conn = await ctx.newCDPSession(page);
    const reached = await reachEngine(conn, 'bingmaps', reachOpts);
    if (!reached.ok) return { query, lat, lon, status: 'NOT_REACHED', businesses: [], note: 'Bing Maps was not reached: ' + reached.blocked, at: Date.now() };
    const typed = await typeQuery(conn, query, reachOpts);
    if (!typed.ok) return { query, lat, lon, status: 'NOT_REACHED', businesses: [], note: 'the Bing Maps box was not found', at: Date.now() };
    if (!typed.matched) return { query, lat, lon, status: 'NOT_REACHED', businesses: [], note: 'BLOCKED: the Bing Maps box does not hold the query after typing: ' + JSON.stringify(typed.boxValue), at: Date.now() };
    await page.waitForTimeout(9000);
    await page.mouse.wheel(0, 600).catch(() => {});
    await page.waitForTimeout(5000);
    if (!overlay) return { query, lat, lon, status: 'NO_OVERLAY', businesses: [], note: 'the maps page did not fire overlaybfpr (robot wall or slow load); retry', at: Date.now() };
    const cookies = (await ctx.cookies()).filter((c) => /(^|\.)bing\.com$/.test(String(c.domain || '')));
    const ck = cookies.map((c) => c.name + '=' + c.value).join('; ');
    const h = overlay.headers;
    const args = ['-s', '-m', '30', '--socks5-hostname', '127.0.0.1:' + socksPort, '--compressed',
      '-A', h['user-agent'] || UA,
      '-H', 'Referer: ' + (h['referer'] || 'https://' + reached.host + '/maps'),
      '-H', 'Accept: ' + (h['accept'] || '*/*'),
      '-H', 'Accept-Language: en-US,en;q=0.9',
      '-H', 'X-Requested-With: XMLHttpRequest',
      '-H', 'Cookie: ' + ck,
      overlay.url];
    const { stdout } = await pexec('curl.exe', args, { maxBuffer: 32 * 1024 * 1024 });
    const businesses = parseBingLocal(stdout);
    if (!businesses.length) return { query, lat, lon, status: 'EMPTY', businesses: [], bytes: stdout.length, overlayUrl: overlay.url, note: 'replay returned no parseable businesses', at: Date.now() };
    return { query, lat, lon, status: 'ok', count: businesses.length, businesses, via: 'bing-maps-overlaybfpr-replay', overlayUrl: overlay.url, at: Date.now() };
  } finally { await ctx.close().catch(() => {}); }
}
