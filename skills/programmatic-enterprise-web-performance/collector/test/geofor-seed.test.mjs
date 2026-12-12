// geofor-seed.test.mjs -- D2/D3: collectLocal and collectLocalBing build every request from the SEED's own lat/lon; no seed point = BLOCKED row, never a constant.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/geofor-seed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectLocal, collectLocalBing } from '../src/stream-collect.mjs';
import { buildPb } from '../src/google-local.mjs';

const BIZ = { nameKey: 'Pine' };
const LAT = 30.2672, LON = -97.7431;
const lk = [{ query: 'plumber Austin', location: 'Austin, TX', lat: LAT, lng: LON }];

test('D2 google local: the built pb holds the seed lon and lat', async () => {
  const pbs = [];
  const googleFn = async (q, lat, lon) => { pbs.push(buildPb(q, lat, lon)); return []; };
  await collectLocal(lk, BIZ, { gapMs: 0, googleFn });
  assert.equal(pbs.length, 1);
  assert.ok(pbs[0].includes('!2d-97.7431'), pbs[0].match(/!2d[-\d.]+/)?.[0]);
  assert.ok(pbs[0].includes('!3d30.2672'), pbs[0].match(/!3d[-\d.]+/)?.[0]);
});

test('D2 bing local: the request point equals the seed (lat~lon)', async () => {
  const cps = [];
  const bingFn = async (q, lat, lon) => { cps.push('cp=' + lat + '~' + lon); return { businesses: [] }; };
  await collectLocalBing(lk, BIZ, { gapMs: 0, bingFn });
  assert.deepEqual(cps, ['cp=30.2672~-97.7431']);
});

test('D3 a seed with no coordinates is BLOCKED and no request is made', async () => {
  const calls = [];
  const googleFn = async () => { calls.push('g'); return []; }, bingFn = async () => { calls.push('b'); return { businesses: [] }; };
  const bare = [{ query: 'plumber Fremont', location: 'Fremont, CA' }];
  const g = await collectLocal(bare, BIZ, { gapMs: 0, googleFn });
  const b = await collectLocalBing(bare, BIZ, { gapMs: 0, bingFn });
  assert.deepEqual(calls, []);
  assert.match(g[0].err, /seed has no coordinates/); assert.equal(g[0].blocked, true);
  assert.match(b[0].err, /seed has no coordinates/); assert.equal(b[0].blocked, true);
});
