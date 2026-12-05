// B-SERP: validateCapture() accepts a well-formed organic-SERP capture from the collector and REJECTS a malformed one,
// with the SAME rules run() applies to a .json capture. Pure — no IO, no US tunnel (the tunnel only gathers the live page).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateCapture } from './research-serp-import.mjs';

const valid = {
  engine: 'google', query: 'hard money loans sacramento', capturedAt: '2026-12-01T18:00:00Z',
  device: 'mobile', language: 'en',
  location: { requested: 'Sacramento, CA', footer: 'Sacramento, CA' },
  organic: [{ position: 1, url: 'https://kiavi.com/', title: 'Kiavi' }],
  localPack: [], paa: [], aiOverview: { present: false, text: null, sources: [] },
};
const has = (r, re) => assert.ok(r.problems.some((p) => re.test(p)), 'expected a problem matching ' + re + ' but got: ' + JSON.stringify(r.problems));

test('B-SERP accepts a well-formed capture', () => {
  const r = validateCapture(valid);
  assert.deepEqual(r.problems, [], 'unexpected problems: ' + r.problems.join('; '));
  assert.equal(r.ok, true);
});
test('B-SERP rejects: no query', () => { const { query, ...o } = valid; const r = validateCapture(o); assert.equal(r.ok, false); has(r, /no query/); });
test('B-SERP rejects: engine not google|bing', () => { const r = validateCapture({ ...valid, engine: 'yahoo' }); assert.equal(r.ok, false); has(r, /not google\|bing/); });
test('B-SERP rejects: no device and no default', () => { const { device, ...o } = valid; const r = validateCapture(o); assert.equal(r.ok, false); has(r, /no device/); });
test('B-SERP rejects: organic is not a list', () => { const r = validateCapture({ ...valid, organic: 'nope' }); assert.equal(r.ok, false); has(r, /organic is not a list/); });
