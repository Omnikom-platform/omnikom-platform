// wire-local-requests.test.mjs -- NETR3: the audit run reaches the local pack and the map grid by OmniFrame's two network requests
// (googleLocal: tbm=map&pb= with the point in the pb; bingLocal) and writes the capture files the importers read. Fakes only.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/wire-local-requests.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapsGrid } from '../src/sources-extra.mjs';
import { writeMapsCaptures } from '../src/collect-to-captures.mjs';
import { importGrid } from '../../scripts/local-grid.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => fs.readFileSync(path.join(here, '..', 'src', f), 'utf8');
const noPace = async () => {};
const GROW = [
  { rank: 1, name: 'Pine Street Plumbing', rating: 4.8, reviews: 120, placeId: 'p1', address: '1 Pine St, Austin, TX', categories: ['Plumber'], phone: '+1 512 555 0101', website: 'https://pine.example/', lat: 30.1, lon: -97.1, cid: 'c1' },
  { rank: 2, name: 'Oak Pipes', rating: 4.1, reviews: 33, placeId: 'p2', address: '2 Oak St, Austin, TX', categories: ['Plumber', 'Water heater'], phone: null, website: null, lat: 30.2, lon: -97.2, cid: 'c2' },
];
function plan(points) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wlr-'));
  fs.mkdirSync(path.join(dir, 'captures', 'local', 'grid'), { recursive: true });
  const requests = points.map((p, i) => ({ id: 'austin__plumber__' + p.id, query: 'plumber Austin', city: 'Austin, TX', point: p, device: 'x', language: 'en', location: p.lat + ',' + p.lng + ' (Austin, TX)' }));
  fs.writeFileSync(path.join(dir, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests }));
  return dir;
}
const P1 = { id: 'center', row: null, col: null, lat: 30.2672, lng: -97.7431, isCenter: true };
const noRead = (calls) => async (a) => { calls.push(a); throw new Error('the browser must not be used'); };

test('W1 a grid point is read by googleLocal at the point; the browser read is not used; the written capture is accepted by importGrid', async () => {
  const dir = plan([P1]); const gcalls = []; const rcalls = [];
  try {
    const r = await mapsGrid(dir, { egress: 'us', read: noRead(rcalls), pace: noPace,
      localRequests: { google: async (q, lat, lng, o) => { gcalls.push([q, lat, lng, o && o.socksPort]); return GROW; } } });
    assert.deepEqual(rcalls, []);
    assert.equal(gcalls.length, 1);
    assert.deepEqual(gcalls[0].slice(0, 3), ['plumber Austin', P1.lat, P1.lng]);
    assert.equal(r.maps.length, 1);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: r.maps } }, dir);
    const f = path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json');
    const cap = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.equal(cap.method, 'maps-viewport');
    assert.deepEqual(cap.viewport, { lat: P1.lat, lng: P1.lng, zoom: 14 });
    assert.deepEqual(cap.pack.map((p) => [p.position, p.name, p.rating, p.reviews, p.category, p.address, p.phone, p.website, p.sponsored]),
      [[1, 'Pine Street Plumbing', 4.8, 120, 'Plumber', '1 Pine St, Austin, TX', '+1 512 555 0101', 'https://pine.example/', false], [2, 'Oak Pipes', 4.1, 33, 'Plumber', '2 Oak St, Austin, TX', '', '', false]]);
    const imp = importGrid([{ ...cap, _file: f }], { name: 'Pine Street Plumbing', cities: ['Austin, TX'] });
    assert.deepEqual(imp.rejected, []);
    assert.equal(imp.points.length, 1);
    assert.equal(imp.points[0].pack.length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W2 a failed googleLocal is recorded BLOCKED with its reason and is never replaced by the browser', async () => {
  const dir = plan([P1]); const rcalls = [];
  try {
    const r = await mapsGrid(dir, { egress: 'us', read: noRead(rcalls), pace: noPace,
      localRequests: { google: async () => { throw new Error('google-local: walled'); } } });
    assert.deepEqual(rcalls, []);
    assert.match(r.maps[0].blocked, /google local request: google-local: walled/);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: r.maps } }, dir);
    const cap = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json'), 'utf8'));
    assert.match(cap.blocked, /walled/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W3 bingLocal is called with the same point and its rows go into the capture as bingPack; a Bing failure keeps the Google rows', async () => {
  const dir = plan([P1]); const bcalls = [];
  try {
    const ok = await mapsGrid(dir, { egress: 'us', read: noRead([]), pace: noPace, localRequests: { google: async () => GROW,
      bing: async (q, lat, lng, o) => { bcalls.push([q, lat, lng, o && o.egress]); return { status: 'ok', businesses: [{ name: 'Pine Street Plumbing', ypid: 'ypid:1', address: '1 Pine St' }, { name: 'Oak Pipes', ypid: 'ypid:2', address: '2 Oak St' }] }; } } });
    assert.deepEqual(bcalls, [['plumber Austin', P1.lat, P1.lng, 'us']]);
    writeMapsCaptures({ at: new Date().toISOString(), data: { maps: ok.maps } }, dir);
    const f = path.join(dir, 'captures', 'local', 'grid', 'austin__plumber__center.json');
    const cap = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepEqual(cap.bingPack, [{ position: 1, name: 'Pine Street Plumbing', address: '1 Pine St' }, { position: 2, name: 'Oak Pipes', address: '2 Oak St' }]);
    const bad = await mapsGrid(dir, { egress: 'us', read: noRead([]), pace: noPace, localRequests: { google: async () => GROW, bing: async () => { throw new Error('bing wall'); } } });
    assert.equal(bad.maps[0].pack.length, 2);
    assert.match(bad.maps[0].bingBlocked, /bing local request: bing wall/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W4 without localRequests (a caller that passes none) the grid still reads in the browser as before', async () => {
  const dir = plan([P1]); const rcalls = [];
  try {
    await mapsGrid(dir, { egress: 'us', read: async (a) => { rcalls.push(a); return { extracted: { robot: true } }; }, pace: noPace });
    assert.equal(rcalls.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
});

test('W5 both callers of the grid ask for the two requests (localRequests: true)', () => {
  assert.match(src('collect.mjs'), /mapsGrid\(pewpDir, \{[^}]*localRequests: true/);
  assert.match(src('collect-maps.mjs'), /mapsGrid\(pewpDir, \{[^}]*localRequests: true/);
});

test('W6 localRequests loads google-local and bing-local only when called (no engine import at load)', async () => {
  const { localRequests } = await import('../src/local-requests.mjs');
  assert.equal(typeof localRequests.google, 'function');
  assert.equal(typeof localRequests.bing, 'function');
  assert.ok(!/^import .*(google-local|bing-local|engine)/m.test(src('local-requests.mjs')));
});
