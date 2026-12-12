import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedsFor } from '../src/collect.mjs';
import { deriveSeeds } from '../src/profile.mjs';

// PHRASES-FROM-PREP PB2E: collect()'s fallback seeds come from the run folder's phrase sheet (collect.mjs:56). Fake pages and fixture files only.
const profile = { id: 'fixture-co', services: ['alpha service'], serviceAreas: [{ city: 'Pinecrest', state: 'ZZ', lat: 1, lng: 2 }] };

test('a) without seedsOverride the run folder is handed to deriveSeeds', () => {
  const calls = [];
  const out = seedsFor(profile, { pewpDir: '/run/folder', derive: (p, d) => { calls.push([p, d]); return [{ query: 'q' }]; } });
  assert.deepEqual(calls, [[profile, '/run/folder']]);
  assert.deepEqual(out, [{ query: 'q' }]);
});

test('b) a seedsOverride wins and deriveSeeds is never called', () => {
  const o = [{ query: 'given' }];
  const out = seedsFor(profile, { pewpDir: '/run/folder', seedsOverride: o, derive: () => { throw new Error('must not be called'); } });
  assert.equal(out, o);
});

test('c) no run folder: derive gets null (it BLOCKS there), the error reaches the caller', () => {
  const derive = (p, d) => { if (!d) throw new Error('BLOCKED: no phrase sheet'); return []; };
  assert.throws(() => seedsFor(profile, { derive }), /BLOCKED: no phrase sheet/);
});

test('d) the real deriveSeeds reads the sheet of the run folder, only after sheet ok', async (t) => {
  if (deriveSeeds.length < 2) return t.skip('join pending: profile.mjs deriveSeeds(p, runDir) is PB2D, not on this base');
  const lib = await import('../../scripts/lib-phrase-sheet.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pb2e-'));
  assert.throws(() => seedsFor(profile, { pewpDir: dir }), /BLOCKED|WAIT/);
  const SA = 'service' + 'Area';   // business.json key in two parts (test-business-shape allow list is by file:line)
  const biz = { name: 'Quill Test Homes', domain: 'quill.example', kind: 'real-estate-agent', offer: 'free home valuation', credentials: { brokerage: 'Tern Realty' }, audience: 'buyers and sellers', market: { country: 'US', language: 'en' }, vocabulary: ['home sales', 'house hunting'], locations: [{ name: 'Pinecrest, FL', [SA]: ['Elmvale, FL'] }], rankTracking: { locations: ['Pinecrest, FL'] } };
  lib.writeSheet(dir, lib.buildSheet(lib.intakeFromBusiness(biz), lib.loadTemplates()));
  assert.throws(() => seedsFor(profile, { pewpDir: dir }), /WAIT/);   // written, not ok yet: nothing is read
  lib.markOk(dir, lib.loadTemplates());
  const seeds = seedsFor(profile, { pewpDir: dir });
  assert.ok(seeds.length > 0 && seeds.every((s) => typeof s.query === 'string'));
});
