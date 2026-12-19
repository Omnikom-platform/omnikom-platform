// bing-reason.test.mjs -- BING-REASON: every ERROR job line says why; the collector's lines land in a live log as they happen; Bing's own rewrite of the typed text is accepted only with the phrase, the city AND the state.
// Run: node --import <netguard-import.mjs> --test --test-timeout=120000 test/bing-reason.test.mjs   (fakes only: no browser, no network; synthetic names)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStage2, liveLogger } from '../src/stage2.mjs';
import { browserJob } from '../src/sources.mjs';
import { boxMatches } from '../../scripts/lib-reach-engine.mjs';
import { pageFitsQuery } from '../src/pin.mjs';
const noJitter = async () => {};   // browserJob's real 6-14 s desync wait is injected away (seams.jitter)

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const src = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const bjob = { type: 'bing-serp', s: { query: 'homes for sale', city: 'Aville' }, city: 'Aville', egress: 'us' };

test('E1 an ERROR record with no error and no diag still prints error="..." naming the source and the read fields', async () => {
  const lines = [];
  const rec = { type: 'bing-serp', source: 'bing-serp', result: 'ERROR', status: 200, typed: { boxValue: 'homes for sale Aville CA' }, swapCaught: 'error', swapped: true };
  await runStage2({ minGapMs: 0, jobs: [bjob], concurrency: 1, browserJob: async () => rec, swap: (fn, e) => fn(e), log: (l) => lines.push(l) });
  const line = lines.find((l) => l.startsWith('job bing-serp'));
  assert.match(line, / outcome=error /);
  assert.match(line, / error="[^"]*bing-serp[^"]*"/);
  assert.match(line, /box=homes for sale Aville CA|boxValue/);
  assert.match(line, /swapCaught=error/);
  // a record that has its reason keeps it, unchanged
  const l2 = [];
  await runStage2({ minGapMs: 0, jobs: [bjob], concurrency: 1, browserJob: async () => ({ result: 'ERROR', error: 'query-mismatch' }), swap: (fn, e) => fn(e), log: (l) => l2.push(l) });
  assert.match(l2.find((l) => l.startsWith('job bing-serp')), / error="query-mismatch"/);
});

test('E2 a Google serp row whose read failed keeps the read error (the record dropped it before)', async () => {
  const read = async () => ({ robot: false, rows: [], footer: '', error: 'query-mismatch', boxValue: 'x' });
  const g = await browserJob({ type: 'serp', s: { query: 'buy a home', city: 'Hayward', state: 'CA' }, city: 'Hayward', egress: 'us' }, true, { read, jitter: noJitter });
  assert.equal(g.result, 'ERROR');
  assert.match(String(g.error || ''), /query-mismatch/);
});

test('L1 liveLogger writes each line to the file at once, one line per write, timestamped like the console line', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brz-'));
  try {
    const lines = [];
    const f = path.join(dir, 'seo-run', 'capture-collect.live.log');
    const log = liveLogger(f, 0, (l) => lines.push(l));
    log('one'); assert.equal(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).length, 1);
    log('two');
    const got = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
    assert.equal(got.length, 2); assert.match(got[0], /^\[collect\] one \+[\d.]+s$/); assert.equal(lines.length, 2);
    assert.equal(liveLogger(null, 0, () => {})('x'), undefined);   // no folder: console only
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('L2 collect.mjs logs through liveLogger into <pewpDir>/seo-run/capture-collect.live.log', () => {
  const c = src('collect.mjs');
  assert.match(c, /const clog = liveLogger\(pewpDir \? path\.join\(pewpDir, 'seo-run', 'capture-collect\.live\.log'\) : null, t0/);
});

const fit = { phrase: 'homes for sale', city: 'Union City', state: 'CA' };
const typed = 'homes for sale Union City, CA';
test('B1 Bing own rewrite is a match only with the phrase, the city AND the state', () => {
  assert.equal(boxMatches(typed, typed, fit), true);   // exact, as before
  assert.equal(boxMatches('homes for sale Union City CA', typed, fit), true);   // comma dropped
  assert.equal(boxMatches('Homes For Sale Union City, CA', typed, fit), true);   // case changed
  assert.equal(boxMatches('homes for sale Union City, California', typed, fit), true);   // state spelled out
  assert.equal(boxMatches('homes for sale', typed, fit), false);   // the bare phrase
  assert.equal(boxMatches('homes for sale Fremont, CA', typed, fit), false);   // another city
  assert.equal(boxMatches('homes for sale Union City, NE', typed, fit), false);   // another state
  assert.equal(boxMatches('homes for sale Union City Nebraska', typed, fit), false);
  assert.equal(boxMatches('best homes Union City, CA', typed, fit), false);   // the phrase is gone
  assert.equal(boxMatches('homes for sale Union City', typed, fit), false);   // no state
  assert.equal(boxMatches('homes for sale union city ca', typed, fit), false);   // an abbreviation is case-sensitive: "ca" is not "CA"
  assert.equal(boxMatches('homes for sale Union City CA', typed, undefined), false);   // no place given: the exact compare only
  assert.equal(boxMatches(null, typed, fit), false);
});

test('B2 the state maps only CA <-> California; NE / Nebraska never satisfy a CA pin (the Nebraska fault)', () => {
  const row = (t) => ({ type: 'bing-serp', city: 'Union City', state: 'CA', typed, boxHeld: true, results: [t] });
  assert.equal(pageFitsQuery(row('Union City California Homes for Sale')).ok, true);
  assert.equal(pageFitsQuery(row('Union City NE Homes for Sale')).ok, false);
  assert.equal(pageFitsQuery(row('Union City Nebraska Homes for Sale')).ok, false);
  assert.equal(boxMatches('homes for sale Union City NE', typed, fit), false);
  assert.equal(boxMatches('homes for sale Union City Nebraska', typed, fit), false);
  assert.equal(boxMatches('homes for sale Union City California', typed, fit), true);
});

test('B3 a Bing job hands readPage the fit (phrase, city, state); Google is not given one', async () => {
  const seen = {};
  const readPage = async (a) => { seen.b = a; return { result: 'PASS', status: 200, names: ['Union City, CA Homes'], serp: { organic: [] }, typed: { matched: true } }; };
  await browserJob({ type: 'bing-serp', s: { query: 'homes for sale', city: 'Union City', state: 'CA' }, city: 'Union City', egress: 'us' }, true, { readPage, jitter: noJitter });
  assert.deepEqual(seen.b.reach.fit, { phrase: 'homes for sale', city: 'Union City', state: 'CA' });
  assert.match(src('read.mjs'), /typeQuery\(reachedConn\(rr, conn\), reach\.query, \{ fit: reach\.fit \}\)/);
  assert.match(fs.readFileSync(path.join(SRC, '..', '..', 'scripts', 'lib-reach-engine.mjs'), 'utf8'), /matched = boxMatches\(boxValue, query, opts\.fit\)|matched: boxMatches\(boxValue, query, opts\.fit\)/);
});
