import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapsGrid, trends } from '../src/sources-extra.mjs';
import * as ml from '../src/mapsList.mjs';

// NETR1 (owner 2026-12-12 16:52): master's request code is back. Every grid point is read at its own place; Trends carries its geo.
const noPace = async () => {};
const reqs = [
  { id: 'r1', query: 'plumber Fakeville', city: 'Fakeville', point: { id: 'p1', lat: 44.12345, lng: -121.5 } },
  { id: 'r2', query: 'plumber Fakeville', city: 'Fakeville', point: { id: 'p2', lat: 44.2, lng: -121.65432 } },
];

test('N1 mapsGrid: two grid points make two reads, each at its own @lat,lng, no typed reach', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netr1-'));
  fs.mkdirSync(path.join(dir, 'captures', 'local', 'grid'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests: reqs }));
  const calls = [];
  const read = async (a) => { calls.push(a); return { extracted: { robot: true } }; };
  try { await mapsGrid(dir, { egress: 'us', read, pace: noPace }); }
  finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/maps\/search\/plumber\+Fakeville\/@44\.12345,-121\.50000,\d+z/);
  assert.match(calls[1].url, /\/maps\/search\/plumber\+Fakeville\/@44\.20000,-121\.65432,\d+z/);
  assert.notEqual(calls[0].url, calls[1].url);
  assert.ok(calls.every((c) => !c.reach), 'no typed reach for a grid point');
});

test('N2 mapsList.searchUrl is master\'s: the place in the address, the typed searchMaps stays for a plain search', () => {
  assert.equal(ml.searchUrl('a b', 1.5, 2.5, 14), 'https://www.google.com/maps/search/a+b/@1.5,2.5,14z?hl=en&gl=us');
  assert.equal(typeof ml.searchMaps, 'function');
});

test('N3 trends: the US Edge reader is asked with the geo and the term; the row address carries both', async () => {
  const calls = [];
  const usRead = async (a) => { calls.push(a); return { robot: false, regions: [{ name: 'A', value: 9 }] }; };
  const r = await trends('water heater repair', 'US-OR', { net: async () => null, usRead, pace: noPace });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { which: 'trends', query: 'water heater repair', geo: 'US-OR' });
  assert.match(r.address, /trends\.google\.com\/trends\/explore\?geo=US-OR&q=water%20heater%20repair/);
  assert.equal(r.geo, 'US-OR');
});
