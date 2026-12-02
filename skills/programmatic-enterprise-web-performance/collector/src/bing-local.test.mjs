import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBingLocal, bboxFromPoint } from './bing-local.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.join(here, '__fixtures__', 'overlay-fremont.html'), 'utf8');

test('parseBingLocal extracts the client-location businesses with names + addresses', () => {
  const biz = parseBingLocal(fixture);
  assert.ok(biz.length >= 10, 'expected >=10 businesses, got ' + biz.length);
  for (const b of biz) {
    assert.ok(b.name && b.name.length > 1, 'name missing: ' + JSON.stringify(b));
    assert.ok(b.address && b.address.length > 5, 'address missing: ' + JSON.stringify(b));
    assert.ok(b.ypid.startsWith('ypid:'), 'ypid: ' + b.ypid);
  }
  // located to the client (Fremont CA), NOT the exit IP region
  const fremont = biz.filter(b => /Fremont,\s*CA/i.test(b.address));
  assert.ok(fremont.length >= 10, 'expected >=10 Fremont CA addresses, got ' + fremont.length);
  assert.ok(biz.some(b => /Schembri|Sethi|Keller Williams/i.test(b.name)), 'a known Fremont agent present');
});

test('bboxFromPoint brackets the center as N~W~S~E', () => {
  const p = bboxFromPoint(37.5485, -121.9886, 6).split('~').map(Number);
  assert.ok(p[0] > 37.5485 && p[2] < 37.5485, 'lat bracketed');
  assert.ok(p[1] < -121.9886 && p[3] > -121.9886, 'lon bracketed');
});
