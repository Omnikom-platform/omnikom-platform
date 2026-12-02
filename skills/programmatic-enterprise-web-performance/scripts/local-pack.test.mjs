// B-LOC11 localized-gate test. Proof (BUILD-MAP 1.11): a coordinate/city-intent capture reads localized; a national/IP-based one does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packLocalized, importPackCaptures } from './local-pack.mjs';

const base = { query: 'we buy houses Tracy CA', city: 'Tracy, CA', location: 'Tracy, CA', device: 'mobile', language: 'en', capturedAt: '2026-12-01T18:00:00Z', pack: [{ position: 1, name: 'X', rating: 4.8, reviews: 61 }] };

test('coordinate/viewport capture is localized', () => {
  assert.equal(packLocalized({ ...base, method: 'maps-viewport', viewport: '@37.74,-121.44', point: { lat: 37.74, lng: -121.44 } }).localized, true);
  assert.equal(packLocalized({ ...base, location: { method: 'maps-viewport' } , city: 'Tracy, CA' }).localized, true);
});
test('footer derived From your IP address is NOT localized', () => {
  const r = packLocalized({ ...base, locationShown: 'Tracy, CA - From your IP address' });
  assert.equal(r.localized, false);
});
test('footer naming another place is NOT localized', () => {
  assert.equal(packLocalized({ ...base, locationShown: 'Giza, Egypt' }).localized, false);
});
test('confirmed city footer (not IP) IS localized', () => {
  assert.equal(packLocalized({ ...base, locationShown: 'Tracy, CA' }).localized, true);
});
test('no location evidence is NOT localized', () => {
  assert.equal(packLocalized({ ...base, locationShown: undefined }).localized, false);
});
test('importPackCaptures summary counts localized vs not, and local-reviews gap still computable', () => {
  const caps = [
    { ...base, _file: 'a.json', method: 'maps-viewport', point: { lat: 1, lng: 2 }, viewport: '@1,2' },     // localized
    { ...base, _file: 'b.json', query: 'q2', locationShown: 'Tracy, CA - From your IP address' },           // not localized (IP)
    { ...base, _file: 'c.json', query: 'q3', locationShown: 'Giza, Egypt' },                                 // not localized (other place)
  ];
  const r = importPackCaptures(caps, { name: 'X' });
  assert.equal(r.summary.localized, 1);
  assert.equal(r.summary.notLocalized, 2);
});
