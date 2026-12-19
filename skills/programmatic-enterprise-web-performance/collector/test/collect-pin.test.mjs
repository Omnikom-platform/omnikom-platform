// COLLECT-FIT PIN: local serp / bing-serp queries are typed with "City, ST"; a row is PASS only when the page is for the typed query.
// Run: node --import <netguard-import.mjs> --test --test-timeout=120000 test/collect-pin.test.mjs   (fakes only: no browser, no network; synthetic rows, place names only)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browserJob } from '../src/sources.mjs';
import { outcomeOf } from '../src/stage2.mjs';
import { recordingJob, splitKept } from '../src/keep-pages.mjs';
import { typedQueryOf, pageFitsQuery } from '../src/pin.mjs';
const noJitter = async () => {};   // browserJob's real 6-14 s desync wait is injected away (seams.jitter)

const seed = (query, city) => ({ query, city, state: 'CA', canonical: city + ',California,United States' });
const row = (type, query, city, titles, boxHeld = true) => ({ type, query, city, state: 'CA', typed: query + ' ' + city + ', CA', result: 'PASS', status: 200, boxHeld, results: titles });
// the 10 bad rows of Cara's run of 13 Dec (titles as HEAD 08:47 gave them) and the one right row
const BAD = [
  ['serp', 'buy a home', 'Union City', ['Union NE Real Estate & Homes For Sale', '68455, NE Homes for Sale & Real Estate']],
  ['serp', 'buy a home', 'Fremont', ['Fremont NE Real Estate & Homes For Sale', 'Fremont, NE Homes for Sale & Real Estate']],
  ['bing-serp', 'homes for sale', 'Hayward', ['Pittsburg, CA Homes for Sale & Real Estate - Homes.com', 'New Listings for Sale in Pittsburg...']],
  ['bing-serp', 'buy a home', 'Fremont', ['Best Buy | Official Online Store | Shop Now & Save', 'BUY Definition & Meaning - Merriam-Webster']],
  ['bing-serp', 'buy a home', 'Newark', ['Best Buy | Official Online Store | Shop Now & Save', 'BUY Definition & Meaning - Merriam-Webster']],
  ['bing-serp', 'homes for sale', 'Fremont', ['Wheatfield, NY Homes for Sale & Real Estate - Homes.com', 'Homes.com: Homes for Sale, Homes...']],
  ['bing-serp', 'homes for sale', 'Union City', ['San Diego, CA Homes for Sale & Real Estate - Homes.com', 'San Diego CA Real Estate & Homes...']],
  ['bing-serp', 'buy a home', 'Hayward', ['Search - Microsoft Bing', 'Bing']],
  ['bing-serp', 'buy a home', 'Union City', ['Search - Microsoft Bing', 'Bing']],
];
const GOOD = row('serp', 'buy a home', 'Hayward', ['Hayward CA Real Estate & Homes For Sale', 'Hayward, CA Homes for Sale & Real Estate']);

test('P1 the typed text is the phrase plus "City, ST"; never twice; no state = an error, never a bare query', () => {
  assert.equal(typedQueryOf(seed('buy a home', 'Fremont')).typed, 'buy a home Fremont, CA');
  assert.equal(typedQueryOf(seed('buy a home Fremont, CA', 'Fremont')).typed, 'buy a home Fremont, CA');
  assert.equal(typedQueryOf(seed('homes in Fremont California', 'Fremont')).typed, 'homes in Fremont California');
  assert.equal(typedQueryOf(seed('buy a home Fremont', 'Fremont')).typed, 'buy a home Fremont, CA');   // the phrase ends with the city: no second city
  assert.equal(typedQueryOf({ query: 'plumber', city: '', state: '' }).typed, 'plumber');   // a national phrase has no place to pin
  const e = typedQueryOf({ query: 'buy a home', city: 'Fremont', state: '' });
  assert.match(e.error, /no state to pin/); assert.equal(e.typed, undefined);
});

test('P2 the 9 wrong rows are ERROR with a reason; the Hayward CA Google row is PASS', () => {
  for (const [type, q, city, titles] of BAD) {
    const rec = row(type, q, city, titles);
    const f = pageFitsQuery(rec);
    assert.equal(f.ok, false, type + ' ' + q + ' ' + city);
    assert.match(f.reason, /off-place|query not run/);
    assert.equal(outcomeOf(rec), 'error', type + ' ' + q + ' ' + city);
  }
  assert.equal(pageFitsQuery(GOOD).ok, true);
  assert.equal(outcomeOf(GOOD), 'ok');
});

test('P3 a start-page row and a row whose box did not hold the query are ERROR, also when the titles name the place', () => {
  assert.equal(pageFitsQuery(row('bing-serp', 'buy a home', 'Hayward', ['Search - Microsoft Bing', 'Bing'])).reason, 'query not run');
  const fine = ['Hayward CA Real Estate & Homes For Sale'];
  assert.equal(pageFitsQuery({ ...row('serp', 'buy a home', 'Hayward', fine), boxHeld: false }).reason, 'query not run');
  assert.equal(outcomeOf({ ...row('serp', 'buy a home', 'Hayward', fine), boxHeld: false }), 'error');
  assert.equal(pageFitsQuery({ ...row('serp', 'buy a home', 'Hayward', fine), boxHeld: undefined }).ok, false);
});

test('P4 browserJob types "<phrase> City, ST" into both engines (no url, no uule), keeps query = the phrase, and fails an off-place page', { timeout: 120000 }, async () => {
  const seen = {};
  const read = async (o) => { seen.google = o.query; return { rows: [{ title: 'Hayward CA Real Estate & Homes For Sale', url: 'https://x.example/hayward-ca' }], footer: '', footerCity: '', boxHeld: true }; };
  const readPage = async (a) => { seen.bing = a; return { result: 'PASS', status: 200, names: ['Pittsburg, CA Homes for Sale'], serp: { organic: [] }, typed: { matched: true, boxValue: a.reach.query } }; };
  const g = await browserJob({ type: 'serp', s: seed('buy a home', 'Hayward'), city: 'Hayward', egress: 'us' }, true, { read, readPage, jitter: noJitter });
  assert.equal(seen.google, 'buy a home Hayward, CA');
  assert.equal(g.query, 'buy a home'); assert.equal(g.typed, 'buy a home Hayward, CA'); assert.equal(g.result, 'PASS');
  const b = await browserJob({ type: 'bing-serp', s: seed('homes for sale', 'Hayward'), city: 'Hayward', egress: 'us' }, true, { read, readPage, jitter: noJitter });
  assert.equal(seen.bing.reach.query, 'homes for sale Hayward, CA'); assert.equal(seen.bing.url, null);
  assert.doesNotMatch(JSON.stringify(seen), /uule|https?:/);
  assert.equal(b.query, 'homes for sale'); assert.equal(b.result, 'ERROR'); assert.equal(b.error, 'off-place'); assert.equal(outcomeOf(b), 'error');
});

test('P5 a city with no state is ERROR "no state to pin" and nothing is read', async () => {
  let called = 0;
  const read = async () => { called++; return {}; }; const readPage = async () => { called++; return {}; };
  for (const type of ['serp', 'bing-serp']) {
    const r = await browserJob({ type, s: { query: 'buy a home', city: 'Fremont' }, city: 'Fremont', egress: 'us' }, true, { read, readPage, jitter: noJitter });
    assert.equal(r.result, 'ERROR'); assert.match(r.error, /no state to pin/); assert.equal(outcomeOf(r), 'error');
  }
  assert.equal(called, 0);
});

test('P6 a kept PASS record that fails the judge is read again; one that fits is not; the key is the phrase, not the typed text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cpin-'));
  try {
    const okJob = { type: 'serp', s: seed('buy a home', 'Hayward'), city: 'Hayward' };
    const badJob = { type: 'serp', s: seed('buy a home', 'Fremont'), city: 'Fremont' };
    const oldJob = { type: 'bing-serp', s: seed('buy a home', 'Newark'), city: 'Newark' };
    const fake = async (j) => (j === okJob ? GOOD : j === badJob ? row('serp', 'buy a home', 'Fremont', BAD[1][3]) : { type: 'bing-serp', result: 'PASS', results: ['Newark, CA Homes'] });   // the old record: no boxHeld
    return Promise.all([okJob, badJob, oldJob].map((j) => recordingJob(fake, dir)(j))).then(() => {
      const { todo, kept } = splitKept(dir, [okJob, badJob, oldJob]);
      assert.deepEqual(todo.map((j) => j.s.city), ['Fremont', 'Newark']);
      assert.deepEqual([...kept.keys()].map((j) => j.s.city), ['Hayward']);
    });
  } finally { process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true })); }
});

test('PIN-J browserJob waits through its jitter seam once per job, and the real desync wait stays the default', async () => {
  let n = 0;
  const read = async () => ({ robot: false, rows: [], serp: { organic: [], footer: '' }, footerCity: '' });
  await browserJob({ type: 'serp', s: seed('buy a home', 'Hayward'), city: 'Hayward', egress: 'us' }, true, { read, readPage: async () => ({ result: 'ERROR' }), jitter: async () => { n++; } });
  assert.equal(n, 1);
  assert.match(fs.readFileSync(new URL('../src/sources.mjs', import.meta.url), 'utf8'), /const jitter = \(\) => new Promise\(r => setTimeout\(r, 6000 \+ Math\.random\(\) \* 8000\)\);/);
});
