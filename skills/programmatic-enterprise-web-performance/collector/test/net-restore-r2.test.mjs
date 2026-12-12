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
