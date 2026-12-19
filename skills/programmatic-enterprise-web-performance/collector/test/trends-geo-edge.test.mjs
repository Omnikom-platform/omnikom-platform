// trends-geo-edge.test.mjs -- BROWSE-LIKE-A-PERSON TRENDSGEO (owner 2026-12-12 restore): Trends is read only by the US Edge reader,
// at an explore address holding geo= and q=, with the widgetdata response kept. Fakes only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/trends-geo-edge.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { read as usRead } from '../src/us-browser-reader.mjs';
import { trends } from '../src/sources-extra.mjs';

process.env.PEWP_NO_REAL_EDGE = '1';
const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const payload = fs.readFileSync(path.join(fx, 'google-trends-payload-1.json'), 'utf8');
const noPace = async () => {};
const seam = (conn) => async (_o, work) => work(conn, { runId: 'r1', port: 1, pid: 7 });

// a fake Edge: a navigation to the explore address fires the widgetdata request, which the reader keeps
function fakeEdge() {
  const navs = []; const typed = []; let handler = null;
  return { navs, typed, on: (h) => { handler = h; return () => { handler = null; }; }, async send(m, p = {}) {
    if (m === 'Page.navigate') {
      navs.push(p.url);
      if (handler && /trends\.google\.com\/trends\/explore/.test(p.url)) {
        await handler({ method: 'Network.requestWillBeSent', params: { requestId: 'w1', request: { url: 'https://trends.google.com/trends/api/widgetdata/comparedgeo?hl=en-US&req=x' } } });
        await handler({ method: 'Network.loadingFinished', params: { requestId: 'w1' } });
      }
      return {};
    }
    if (m === 'Network.getResponseBody') return { body: payload, base64Encoded: false };
    if (m === 'Input.dispatchKeyEvent') { typed.push(p.text || p.key); return {}; }
    if (m === 'Runtime.evaluate') return { result: { value: '<html></html>' } };
    return {};
  } };
}
const load = { settleMs: 0, waitNetMs: 0 };

test('T1 trends() never calls the datacenter read: only the US Edge reader is asked', async () => {
  const usCalls = [];
  let readCalled = false;
  const read = async () => { readCalled = true; return { extracted: { robot: false, regions: [{ name: 'Dc', value: 1 }] } }; };
  const us = async (a) => { usCalls.push(a); return { robot: false, regions: [{ name: 'Alpha', value: 90 }] }; };
  const r = await trends('water heater repair', 'US-OR', { net: async () => null, read, usRead: us, pace: noPace });
  assert.equal(readCalled, false, 'the datacenter read was called');
  assert.equal(usCalls.length, 1);
  assert.deepEqual(usCalls[0], { which: 'trends', query: 'water heater repair', geo: 'US-OR' });
  assert.equal(r.source, 'us-browser-reader');
  assert.equal(r.geo, 'US-OR');
  assert.match(r.address, /explore\?geo=US-OR&q=water%20heater%20repair/);
});

test('T1b a wall in the Edge reader gives no row, never a fake number', async () => {
  const r = await trends('x', 'US-OR', { net: async () => null, read: async () => { throw new Error('no'); }, usRead: async () => ({ robot: true, regions: [] }), pace: noPace });
  assert.equal(r, null);
});

test('T2 the Edge reader navigates to an address holding geo= with the geo code and q= with the term, and types nothing', async () => {
  const f = fakeEdge();
  await usRead({ which: 'trends', query: 'water heater repair', geo: 'US-OR', withEdge: seam(f), trendsLoad: load });
  assert.equal(f.navs.length, 1, 'one navigation, no start page');
  assert.match(f.navs[0], /^https:\/\/trends\.google\.com\/trends\/explore\?geo=US-OR&q=water%20heater%20repair$/);
  assert.equal(f.typed.length, 0, 'the term is never typed bare');
});

test('T2b no geo given: the address carries US', async () => {
  const f = fakeEdge();
  await usRead({ which: 'trends', query: 'x', withEdge: seam(f), trendsLoad: load });
  assert.match(f.navs[0], /explore\?geo=US&q=x$/);
});

test('T3 the widgetdata response kept from the fixture becomes regions', async () => {
  const f = fakeEdge();
  const r = await usRead({ which: 'trends', query: 'water heater repair', geo: 'US', withEdge: seam(f), trendsLoad: load });
  assert.equal(r.payloads, 1);
  assert.ok(r.regions.length > 3, 'regions read: ' + r.regions.length);
  assert.ok(r.regions.some((g) => g.name === 'Wyoming' && g.value === 100));
  assert.match(r.url, /trends\.google\.com\/trends\/explore\?geo=US&q=/);
  assert.equal(r.geo, 'US');
});
