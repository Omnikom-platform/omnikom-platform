// net-restore-r2.test.mjs -- BROWSE-LIKE-A-PERSON NETR2: master's three proven network requests are back (owner 2026-12-12 16:52): the Bing Maps page
// with cp=lat~lon (its own overlaybfpr call captured and replayed), the hand-built overlaybfpr request of the request lane, and the Bing site: request
// that measures the indexed count. Fakes only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/net-restore-r2.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('R1 bingLocal opens the Bing Maps page with the query and cp=lat~lon (the located view), grants the location to bing.com only', async () => {
  const { bingLocal } = await import('../src/bing-local.mjs');
  const gotos = []; const grants = [];
  const page = { on() {}, goto: async (u) => { gotos.push(u); }, mouse: { wheel: async () => {} }, waitForTimeout: async () => {} };
  const ctx = { grantPermissions: async (p, o) => { grants.push(o); }, setGeolocation: async () => {}, newPage: async () => page, cookies: async () => [], close: async () => {} };
  const r = await bingLocal('emergency plumber Austin', 30.2, -97.7, { launchFn: async () => ({ ctx }), ensureUsExit: async () => {} });
  assert.equal(r.status, 'NO_OVERLAY');
  assert.equal(gotos.length, 1);
  assert.match(gotos[0], /^https:\/\/www\.bing\.com\/maps\?q=emergency%20plumber%20Austin&cp=30\.2~-97\.7&lvl=13$/);
  assert.deepEqual(grants, [{ origin: 'https://www.bing.com' }]);
});

test('R2 the request lane builds the overlaybfpr request by hand (bbox of the point, cp) and writes the businesses of a list that names the city', async () => {
  const R = await import('../../scripts/request-lane.mjs');
  assert.equal(typeof R.BINGMAPS, 'function');
  const u = R.BINGMAPS('plumber Fremont', { lat: 37.5, lng: -121.9 });
  assert.match(u, /^https:\/\/www\.bing\.com\/maps\/overlaybfpr\?q=plumber%20Fremont&localMapView=37\.53000~-121\.93000~37\.47000~-121\.87000&/);
  assert.match(u, /&cp=37\.5~-121\.9&/);
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), 'netr2-'));
  const ent = (o) => 'data-entity="' + JSON.stringify(o).replace(/"/g, '&quot;') + '"';
  const html = '<div ' + ent({ title: 'Sample Pipes', address: '1 Main St, Fremont, CA 94536', phone: '5105550100', website: 'https://a.example' }) + '></div>';
  const asked = [];
  const host = { get: async (url) => { asked.push(url); return { ok: true, status: 200, text: html }; } };
  const out = await R.bingMapsPart({ pewp, points: [{ city: 'Fremont', query: 'plumber Fremont', lat: 37.5, lng: -121.9 }], host });
  assert.equal(asked.length, 1);
  assert.equal(out.wrote, 1);
  const f = path.join(pewp, 'captures', 'maps'); assert.equal(fs.readdirSync(f).length, 1);
});

test('R3 indexCoverage asks Bing for site:<domain> by request and reads the indexed count from sb_count', async () => {
  const { indexCoverage } = await import('../src/sources-extra.mjs');
  const asked = [];
  const html = '<span class="sb_count">1,230 results</span><ol><li class="b_algo"><h2><a href="https://pine-street.example/a">Pine Street Plumbing</a></h2><p>x</p></li></ol>';
  const r = await indexCoverage('pine-street.example', { name: 'Pine Street Plumbing', indexFetch: async (q) => { asked.push(q); return html; }, sitemap: async () => null });
  assert.deepEqual(asked, ['site:pine-street.example']);
  assert.equal(r.serp.resultStats, '1,230 results');
  assert.equal(r.indexedCount, undefined);
});


const REASON = 'datacenter exit, Bing site: count is degraded';

test('R4 the Bing site: row from a fake sb_count carries degraded true with the reason', async () => {
  const { indexCoverage } = await import('../src/sources-extra.mjs');
  const html = '<span class="sb_count">1,230 results</span><ol><li class="b_algo"><h2><a href="https://pine-street.example/a">Pine Street Plumbing</a></h2><p>x</p></li></ol>';
  const r = await indexCoverage('pine-street.example', { indexFetch: async () => html, sitemap: async () => ({ declaredUrls: 48, sitemapsFetched: 1 }) });
  assert.equal(r.degraded, true);
  assert.equal(r.degradedReason, REASON);
  assert.equal(r.declaredUrls, 48);
});

test('R5 the report prints the sitemap figure as the number and the Bing figure only with the word degraded', async () => {
  const { indexLines } = await import('../../scripts/lib-index-lines.mjs');
  const nTxt = (v) => (v == null ? 'not shown' : typeof v === 'number' ? v.toLocaleString('en-US') : String(v));
  const L = indexLines({ summary: { google: { indexedCount: null, declaredUrls: null }, bing: { indexedCount: 1230, declaredUrls: 48, degraded: true }, servicesChecked: 2, servicesListed: 1, servicesMissing: ['drain repair'] } }, nTxt);
  const text = L.join('\n');
  assert.match(L[0], /sitemap declares 48 pages/);
  const bing = L.filter((l) => /Bing/.test(l));
  assert.equal(bing.length, 1);
  assert.match(bing[0], /degraded/);
  assert.match(text, /1 of 2 services/);
  const none = indexLines({ summary: { google: null, bing: { indexedCount: null, declaredUrls: null }, servicesChecked: 0, servicesListed: 0, servicesMissing: [] } }, nTxt).join('\n');
  assert.match(none, /sitemap was not read/);
  assert.doesNotMatch(none, /\b0 pages/);
  const clean = indexLines({ summary: { bing: { indexedCount: 99, declaredUrls: 5 } } }, nTxt).filter((l) => /Bing/.test(l)).join('');
  assert.match(clean, /degraded/);
});

test('R6 the index importer keeps the degraded flag and the declared figure for Bing', async () => {
  const { def } = await import('../../scripts/import-index.mjs');
  const j = { engine: 'bing', query: 'pine street plumbing', matchedHost: 'pine-street.example', listedUrls: [], declaredUrls: 48, degraded: true, degradedReason: REASON };
  const c = def.check(j);
  assert.deepEqual(c.errors, []);
  assert.equal(c.row.degraded, true);
  const s = def.summarize([{ ...c.row, capturedAt: '2026-12-01T00:00:00Z', serviceChecks: [] }]);
  assert.equal(s.bing.degraded, true);
  assert.equal(s.bing.declaredUrls, 48);
});

test('R7 writeIndexCaptures copies degraded onto the Bing capture that has a count', async () => {
  const { writeIndexCaptures } = await import('../src/collect-to-captures.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netr2b-'));
  const snap = { at: '2026-12-01T00:00:00Z', egress: '', data: { browser: [{ type: 'index', engine: 'bing', domain: 'pine-street.example', at: Date.parse('2026-12-01T00:00:00Z'), degraded: true, degradedReason: REASON, declaredUrls: 48, serp: { resultStats: '1,230 results', footer: '', organic: [], declaredUrls: 48 } }] } };
  const w = writeIndexCaptures(snap, dir);
  const cap = JSON.parse(fs.readFileSync(w.files[0], 'utf8'));
  assert.equal(cap.degraded, true);
  assert.equal(cap.degradedReason, REASON);
});
