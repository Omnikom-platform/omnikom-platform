// test-us-fallback.mjs -- the datacenter -> US real-Edge reader fallback decision (collector/src/us-browser-fallback.mjs).
// Imports the REAL functions (no re-implementation, no browser). The key check: a surviving HTTP 503 -- a status wall the
// recovery ladder ran on and could not clear -- writes the US reader's OWN wall reason into the SERP row, so the AUDIT Gather
// tile reads the real wall and not a datacenter-only BLOCK (CLAUDE.md rule 4; head of operations 2026-12-03).
import test from 'node:test';
import assert from 'node:assert/strict';
import { usReaderToFb, usSerpFallback } from '../collector/src/us-browser-fallback.mjs';

test('organic rows -> PASS via us-browser-reader', () => {
  const fb = usReaderToFb({ robot: false, blocked: false, rows: [{ url: 'https://a.example', title: 'A' }], footer: 'f', footerCity: 'Austin' });
  assert.equal(fb.serp.organic.length, 1);
  const dec = usSerpFallback(fb, { result: 'BLOCK', diag: { reason: 'datacenter sorry page' } });
  assert.equal(dec.r.result, 'PASS');
  assert.equal(dec.via, 'us-browser-reader');
});

test('robot wall on both paths -> BLOCK naming both paths', () => {
  const fb = usReaderToFb({ robot: true });
  assert.deepEqual(fb, { robot: true });
  const dec = usSerpFallback(fb, { result: 'BLOCK', diag: { reason: 'datacenter sorry page' } });
  assert.equal(dec.r.result, 'BLOCK');
  assert.match(dec.r.diag.reason, /robot wall on both/);
});

test('surviving 503 -> the US-reader wall reason is written into the row, NOT the datacenter reason', () => {
  // readWithRecovery on a status wall it could not clear: robot:false, blocked:true, recovered.wall 'throttled'
  const reader = { robot: false, blocked: true, recovered: { cleared: false, wall: 'throttled' }, rows: [] };
  const fb = usReaderToFb(reader);
  assert.deepEqual(fb, { blocked: true, wall: 'throttled' });
  const datacenter = { result: 'BLOCK', diag: { reason: 'datacenter exit was walled (sorry page)' } };
  const dec = usSerpFallback(fb, datacenter);
  assert.equal(dec.r.result, 'BLOCK');
  assert.equal(dec.via, 'us-browser-reader');
  assert.match(dec.r.diag.reason, /US real-Edge reader was walled too/);
  assert.match(dec.r.diag.reason, /throttled/);
  assert.notEqual(dec.r.diag.reason, datacenter.diag.reason);   // the tile must not show the datacenter-only reason
});

test('status wall with no recovered.wall -> reason falls back to "status"', () => {
  const fb = usReaderToFb({ robot: false, blocked: true, rows: [] });
  assert.deepEqual(fb, { blocked: true, wall: 'status' });
  const dec = usSerpFallback(fb, {});
  assert.equal(dec.r.result, 'BLOCK');
  assert.match(dec.r.diag.reason, /status/);
});

test('reader cleared but found no organic -> null, keep the datacenter result unchanged', () => {
  const fb = usReaderToFb({ robot: false, blocked: false, rows: [] });
  const dec = usSerpFallback(fb, { result: 'BLOCK', diag: { reason: 'datacenter sorry page' } });
  assert.equal(dec, null);
});
