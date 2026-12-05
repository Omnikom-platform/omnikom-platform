// B-AUTO: run() parses a captures/autocomplete dir — a well-formed suggestion capture yields rows, a malformed one is
// REJECTED with its reason. Fixture dir + minimal ctx; no IO beyond a temp dir, no US tunnel (the tunnel only gathers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from './research-autocomplete.mjs';

function fixtureCtx(files) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bauto-'));
  const dir = path.join(base, 'captures', 'autocomplete');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(base, 'research'), { recursive: true });
  for (const [name, obj] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(obj));
  const ctx = { pewp: base, rdir: path.join(base, 'research'), business: { market: { country: 'US', language: 'en' } }, market: { country: 'US', language: 'en' } };
  return { ctx, dir };
}
const validCap = { seed: 'realtor in tracy', engine: 'google', capturedAt: '2026-12-01T18:00:00Z', language: 'en', location: { requested: 'Tracy, CA', footer: 'Tracy, CA' }, suggestions: ['realtor in tracy ca', 'realtor in tracy ca reviews'] };

test('B-AUTO: well-formed capture yields rows', async () => {
  const { ctx, dir } = fixtureCtx({ 'good.google.json': validCap });
  const r = await run(ctx, { dir });
  assert.ok(r.rows.length >= 1, 'expected rows from a valid capture, got ' + r.rows.length);
  assert.deepEqual(r.rejected, []);
});
test('B-AUTO: a capture with no seed is rejected with the reason', async () => {
  const { seed, ...noSeed } = validCap;
  const { ctx, dir } = fixtureCtx({ 'bad.google.json': noSeed });
  const r = await run(ctx, { dir });
  assert.equal(r.rejected.length, 1, 'expected 1 rejected, got ' + r.rejected.length);
  assert.match(r.rejected[0].reason, /no seed/);
});
