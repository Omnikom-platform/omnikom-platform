import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mapsGrid } from '../src/sources-extra.mjs';

// GRID-URL: a request whose address has no @lat,lng is never read bare; mapsGrid reads the point at its own place.
test('G2 mapsGrid: a request with a bare mapsUrl is read at searchUrl(query, lat, lng, 14)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridurl-'));
  fs.mkdirSync(path.join(dir, 'captures', 'local', 'grid'), { recursive: true });
  const reqs = [{ id: 'r1', query: 'plumber Fakeville', city: 'Fakeville', mapsUrl: 'https://www.google.com/maps/search/plumber+Fakeville?hl=en&gl=us', point: { id: 'p1', lat: 44.12345, lng: -121.5 } }];
  fs.writeFileSync(path.join(dir, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests: reqs }));
  const calls = [];
  const read = async (a) => { calls.push(a); return { extracted: { robot: true } }; };
  try { await mapsGrid(dir, { egress: 'us', read, pace: async () => {} }); }
  finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://www.google.com/maps/search/plumber+Fakeville/@44.12345,-121.50000,14z?hl=en&gl=us');
});
