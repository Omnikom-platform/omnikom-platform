// bing-no-patchright.test.mjs -- BINGNODEP: with patchright missing every Bing local row is BLOCKED with a plain reason (internal side only);
// the Google local rows still come back; the client copy data never carries the reason. Fakes only: the loader throws the real ERR_MODULE_NOT_FOUND.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/bing-no-patchright.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectLocal, collectLocalBing } from '../src/stream-collect.mjs';
import { writeLocalCaptures } from '../src/collect-to-captures.mjs';
import { chooseLocalRank } from '../../scripts/client-copy-data.mjs';

const REASON = 'patchright is not installed on this machine';
const BIZ = { names: ['Pine Street Plumbing'], domain: 'pine.example' };
const lks = [
  { query: 'plumber Austin', location: 'Austin, TX', lat: 30.2672, lng: -97.7431 },
  { query: 'water heater Austin', location: 'Austin, TX', lat: 30.27, lng: -97.74 },
];
const missing = async () => { // the real error text of a machine with no patchright
  const e = new Error("Cannot find package 'patchright' imported from C:\\work\\collector\\src\\engine.mjs");
  e.code = 'ERR_MODULE_NOT_FOUND'; throw e;
};
const GROW = [{ rank: 1, name: 'Pine Street Plumbing', rating: 4.8, website: 'https://pine.example/' }];

test('B1 a missing patchright gives one BLOCKED Bing row per lookup with the reason, and does not throw', async () => {
  const rows = await collectLocalBing(lks, BIZ, { gapMs: 0, bingFn: missing });
  assert.equal(rows.length, 2);
  for (const r of rows) {
    assert.equal(r.blocked, true);
    assert.equal(r.err, REASON);
    assert.equal(r.count, 0); assert.equal(r.myRank, null); assert.deepEqual(r.top5, []);
  }
  assert.deepEqual(rows.map((r) => r.query), lks.map((l) => l.query));
});

test('B1b another error is not turned into BLOCKED (error text kept as before)', async () => {
  const rows = await collectLocalBing(lks.slice(0, 1), BIZ, { gapMs: 0, bingFn: async () => { throw new Error('robot check'); } });
  assert.equal(rows[0].err, 'robot check'); assert.notEqual(rows[0].blocked, true);
});

test('B2 the Google local half of the step still returns its rows when Bing is blocked', async () => {
  const bing = await collectLocalBing(lks, BIZ, { gapMs: 0, bingFn: missing });
  const google = await collectLocal(lks, BIZ, { gapMs: 0, googleFn: async () => GROW });
  assert.equal(bing.every((r) => r.blocked), true);
  assert.equal(google.length, 2);
  for (const g of google) { assert.equal(g.count, 1); assert.equal(g.myRank, 1); assert.equal(g.err, null); assert.notEqual(g.blocked, true); }
});

test('B3 the reason is in the internal capture and never in the client copy data', async () => {
  const pewp = fs.mkdtempSync(path.join(os.tmpdir(), 'bnp-'));
  try {
    const bing = await collectLocalBing(lks, BIZ, { gapMs: 0, bingFn: missing });
    const google = await collectLocal(lks, BIZ, { gapMs: 0, googleFn: async () => GROW });
    const w = writeLocalCaptures({ at: new Date().toISOString(), data: { local: google, bingLocal: bing } }, pewp);
    const bf = w.files.find((f) => /bing-/.test(path.basename(f)));
    assert.match(fs.readFileSync(bf, 'utf8'), /patchright is not installed on this machine/);   // internal side
    // the importer's result (research/local-rank.json) as the data layer reads it
    const seeds = lks.map((l) => ({ query: l.query, city: l.location, google: { position: 1, status: 'ranked' }, bing: { position: null, status: 'blocked', reason: REASON } }));
    fs.mkdirSync(path.join(pewp, 'research'), { recursive: true });
    fs.writeFileSync(path.join(pewp, 'research', 'local-rank.json'), JSON.stringify({ step: 'local-rank', status: 'ok', summary: { seeds } }));
    const c = chooseLocalRank(pewp, false);
    assert.equal(c.source, 'import-local-rank');
    assert.doesNotMatch(JSON.stringify(c), /patchright|not installed/);
    assert.equal(c.seeds.every((s) => s.bing.status === 'blocked' && s.google.status === 'ranked'), true);
  } finally { fs.rmSync(pewp, { recursive: true, force: true, maxRetries: 0 }); }
});
