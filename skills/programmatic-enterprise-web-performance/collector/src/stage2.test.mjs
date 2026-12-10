import test from 'node:test';
import assert from 'node:assert/strict';
import { planJobs } from './client-plan.mjs';
import { swapOnCatch } from './transport.mjs';
import { SECONDS_PER_READ, duplicateCounts, expectedSeconds, outcomeOf, runStage2, boundFromEnv } from './stage2.mjs';

// Stage 2 says what it will do before any browser starts: job count, duplicate Google queries, concurrency, expected time; it stops at
// 0 s when that cannot fit the bound; every browser job prints one outcome line. No browser, no network: browserJob is a stub.
const CITIES = [{ city: 'Aville', state: 'CA' }, { city: 'Bville', state: 'CA' }, { city: 'Cville', state: 'CA' }];
const QUERIES = Array.from({ length: 12 }, (_, i) => 'service ' + i);
const seedOf = (q, c) => ({ query: q, service: q, city: c.city, state: c.state, canonical: c.city + ',California,United States', device: 'mobile' });
const seeds = QUERIES.flatMap((q) => CITIES.map((c) => seedOf(q, c)));   // the rehearsal shape: 36 seeds, 3 cities
const quiet = () => {};

test('planJobs: duplicate Google queries are counted from the plan before any browser starts', () => {
  const clean = planJobs({ serviceAreas: CITIES, directories: [] }, seeds);
  assert.deepEqual(duplicateCounts(clean.search), { serp: 36, duplicates: 0, repeatedQueries: 24 });   // 12 query texts read in 3 cities: not exact duplicates
  const dup = planJobs({ serviceAreas: CITIES, directories: [] }, [...seeds, seedOf('service 0', CITIES[0])]);
  assert.deepEqual(duplicateCounts(dup.search), { serp: 37, duplicates: 1, repeatedQueries: 25 });
});

test('the expected time uses the one named constant, and changing it changes the printed time', async () => {
  assert.equal(expectedSeconds(6, 2), Math.ceil(6 * SECONDS_PER_READ / 2));
  const jobs = [1, 2, 3].map((n) => ({ type: 'serp', s: seedOf('q' + n, CITIES[0]), city: 'Aville', egress: 'us' }));
  const lines = [];
  await runStage2({ jobs, concurrency: 2, browserJob: async () => ({ result: 'PASS' }), swap: (fn, e) => fn(e), log: (m) => lines.push(m) });
  const plan = lines.filter((l) => l.startsWith('stage2 plan:'));
  assert.equal(plan.length, 1);
  assert.ok(plan[0].includes('jobs 3, duplicates: 0, concurrency 2, expected about ' + Math.ceil(3 * SECONDS_PER_READ / 2) + ' s, bound none'), plan[0]);
  const lines2 = [];
  await runStage2({ jobs, concurrency: 2, secondsPerRead: 100, browserJob: async () => ({ result: 'PASS' }), swap: (fn, e) => fn(e), log: (m) => lines2.push(m) });
  assert.match(lines2.find((l) => l.startsWith('stage2 plan:')), /expected about 150 s/);
});

test('a plan that cannot fit the bound stops before any browser job, and says so', async () => {
  let calls = 0; const lines = [];
  const jobs = Array.from({ length: 36 }, (_, i) => ({ type: 'serp', s: seedOf('q' + i, CITIES[0]), city: 'Aville', egress: 'us' }));
  await assert.rejects(runStage2({ jobs, concurrency: 1, boundS: 1500, browserJob: async () => { calls++; return { result: 'PASS' }; }, swap: (fn, e) => fn(e), log: (m) => lines.push(m) }), /cannot fit/);
  assert.equal(calls, 0);
  assert.ok(lines.some((l) => /^stage2 plan: jobs 36, .*bound 1500 s/.test(l)), 'the plan line is printed before the stop: ' + lines.join(' | '));
  assert.ok(lines.some((l) => /cannot fit/.test(l)));
  // a plan that fits starts
  const ok = await runStage2({ jobs: jobs.slice(0, 3), concurrency: 1, boundS: 1500, browserJob: async () => { calls++; return { result: 'PASS' }; }, swap: (fn, e) => fn(e), log: quiet });
  assert.equal(calls, 3); assert.equal(ok.gpool.length, 3);
});

test('the bound comes from HEAVY_MAX_HOLD_MS when set', () => {
  assert.equal(boundFromEnv({ HEAVY_MAX_HOLD_MS: '1500000' }), 1500);
  assert.equal(boundFromEnv({}), null);
  assert.equal(boundFromEnv({ HEAVY_MAX_HOLD_MS: 'x' }), null);
});

test('one outcome line per browser job: ok, wall, error (a throw) with query, exit, seconds; one start line per read', async () => {
  const lines = []; let t = 0;
  const job = (q) => ({ type: 'serp', s: seedOf(q, CITIES[0]), city: 'Aville', egress: 'us' });
  const browserJob = async (j) => {
    t += 10;
    if (j.s.query === 'wall') return { result: 'BLOCK', status: 429 };
    if (j.s.query === 'boom') throw new Error('stub crash');
    return { result: 'PASS', status: 200 };
  };
  const swap = (fn, e) => fn(e);
  const out = await runStage2({ jobs: [job('fine'), job('wall'), job('boom')], concurrency: 1, browserJob, swap, log: (m) => lines.push(m), now: () => t * 1000 });
  const done = lines.filter((l) => l.startsWith('job '));
  assert.equal(done.length, 3);
  assert.match(done[0], /^job serp "fine" city=Aville exit=us outcome=ok seconds=10\.0/);
  assert.match(done[1], /^job serp "wall" city=Aville exit=us outcome=wall seconds=10\.0/);
  assert.match(done[2], /^job serp "boom" city=Aville exit=us outcome=error seconds=10\.0/);
  assert.equal(lines.filter((l) => l.startsWith('read ')).length, 3);
  assert.equal(out.gpool.length, 3);
  assert.equal(outcomeOf({ result: 'PASS' }), 'ok');
  assert.equal(outcomeOf({ error: 'x', status: 'ERROR' }), 'error');
  assert.equal(outcomeOf({ result: 'BLOCK', status: 200 }), 'wall');   // a robot wall read with HTTP 200 (the live Google reads), not only 429/403
  assert.equal(outcomeOf({ status: 429 }), 'wall'); assert.equal(outcomeOf({ result: 'FAIL', status: 200 }), 'error');
});

test('a swap retry shows as a second read line and swapped=true on the one outcome line', async () => {
  const lines = []; const seen = [];
  const browserJob = async (j) => { seen.push(j.egress); return j.egress === 'us' ? { result: 'BLOCK', status: 200 } : { result: 'PASS', status: 200 }; };
  const swap = (fn, e, ctx) => swapOnCatch(fn, e, ['us', 'us2'], ctx);
  await runStage2({ jobs: [{ type: 'serp', s: seedOf('q', CITIES[0]), city: 'Aville', egress: 'us' }], concurrency: 1, browserJob, swap, log: (m) => lines.push(m) });
  assert.deepEqual(seen, ['us', 'us2']);
  const reads = lines.filter((l) => l.startsWith('read '));
  assert.equal(reads.length, 2); assert.match(reads[1], /egress=us2/);
  const done = lines.filter((l) => l.startsWith('job '));
  assert.equal(done.length, 1); assert.match(done[0], /exit=us2 outcome=ok .*swapped=true/);
});
