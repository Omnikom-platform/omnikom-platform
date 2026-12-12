import test from 'node:test';
import assert from 'node:assert/strict';
import { trends } from '../src/sources-extra.mjs';

// NETR1 (owner 2026-12-12 16:52): master's Trends read is back: the geo is a request parameter and the row records it.
const noPace = async () => {};
const rows = [{ name: 'Alpha', value: 90 }];
const readOk = async () => ({ extracted: { robot: false, regions: rows } });

test('F3a the row records the geo the request carried', async () => {
  const r = await trends('water heater repair', 'US-NV', { read: readOk, usRead: async () => null, pace: noPace });
  assert.equal(r.geo, 'US-NV');
  assert.equal(r.note, undefined);
});
test('F3b no geo given: US, as master', async () => {
  const r = await trends('water heater repair', null, { read: readOk, usRead: async () => null, pace: noPace });
  assert.equal(r.geo, 'US');
});
test('F3c the walled fallback row records the same geo', async () => {
  const usRead = async () => ({ robot: false, regions: rows });
  const a = await trends('x', 'US-NV', { read: async () => { throw new Error('wall'); }, usRead, pace: noPace });
  assert.equal(a.geo, 'US-NV'); assert.equal(a.source, 'us-browser-reader');
});
