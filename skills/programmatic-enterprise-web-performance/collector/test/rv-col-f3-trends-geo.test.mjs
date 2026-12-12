import test from 'node:test';
import assert from 'node:assert/strict';
import { trends } from '../src/sources-extra.mjs';

// rv-col-f3: a Trends row records the region the read really had. The typed read cannot set a region: the exit decides.
const noPace = async () => {};
const rows = [{ name: 'Alpha', value: 90 }];
const readOk = async () => ({ extracted: { robot: false, regions: rows } });

test('F3a no exit region known: geo is null and the row says the region follows the exit', async () => {
  const r = await trends('water heater repair', 'US', { read: readOk, usRead: async () => null, pace: noPace });
  assert.equal(r.geo, null);
  assert.equal(r.note, 'region follows the exit');
});
test('F3b the run knows the exit region: the row records it, no note', async () => {
  const r = await trends('water heater repair', 'US', { read: readOk, usRead: async () => null, pace: noPace, exitRegion: 'US-NV' });
  assert.equal(r.geo, 'US-NV');
  assert.equal(r.note, undefined);
});
test('F3c the walled fallback row follows the same rule', async () => {
  const usRead = async () => ({ robot: false, regions: rows });
  const a = await trends('x', 'US', { read: async () => { throw new Error('wall'); }, usRead, pace: noPace });
  assert.equal(a.geo, null); assert.equal(a.note, 'region follows the exit'); assert.equal(a.source, 'us-browser-reader');
  const b = await trends('x', 'US', { read: async () => { throw new Error('wall'); }, usRead, pace: noPace, exitRegion: 'US-NV' });
  assert.equal(b.geo, 'US-NV');
});
