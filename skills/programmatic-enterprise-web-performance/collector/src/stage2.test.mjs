import test from 'node:test';
import assert from 'node:assert/strict';
import { planJobs } from './client-plan.mjs';
import { swapOnCatch } from './transport.mjs';
import { SECONDS_PER_READ, duplicateCounts, expectedSeconds, outcomeOf, runStage2, boundFromEnv, wallKindOf } from './stage2.mjs';
import { readSerp } from './us-browser-fallback.mjs';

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

test('the expected time uses one named constant per job type (google, bing, directory), and changing one changes the printed time', async () => {
  assert.deepEqual(Object.keys(SECONDS_PER_READ).sort(), ['bing', 'directory', 'google']);
  const six = Array.from({ length: 6 }, () => ({ type: 'serp' }));
  assert.equal(expectedSeconds(six, 2), Math.ceil(6 * SECONDS_PER_READ.google / 2));
  assert.equal(expectedSeconds([{ type: 'serp' }, { type: 'bing-serp' }], 1), SECONDS_PER_READ.google + SECONDS_PER_READ.bing);
  const jobs = [1, 2, 3].map((n) => ({ type: 'serp', s: seedOf('q' + n, CITIES[0]), city: 'Aville', egress: 'us' }));
  const lines = [];
  await runStage2({ minGapMs: 0, jobs, concurrency: 2, browserJob: async () => ({ result: 'PASS' }), swap: (fn, e) => fn(e), log: (m) => lines.push(m) });
  const plan = lines.filter((l) => l.startsWith('stage2 plan:'));
  assert.equal(plan.length, 1);
  assert.ok(plan[0].includes('jobs 3, duplicates: 0, concurrency 2, expected about ' + Math.ceil(3 * SECONDS_PER_READ.google / 2) + ' s, bound none'), plan[0]);
  const lines2 = [];
  await runStage2({ minGapMs: 0, jobs, concurrency: 2, secondsPerRead: { google: 100, bing: 10, directory: 20 }, browserJob: async () => ({ result: 'PASS' }), swap: (fn, e) => fn(e), log: (m) => lines2.push(m) });
  assert.match(lines2.find((l) => l.startsWith('stage2 plan:')), /expected about 150 s/);
  // mixed types: Google and Bing jobs share the pool, directories run serial after it
  const mixed = [{ type: 'serp', s: seedOf('a', CITIES[0]), egress: 'us' }, { type: 'bing-serp', s: seedOf('a', CITIES[0]), egress: 'us' }];
  const dirs = [{ type: 'directory', dir: { name: 'd1' }, city: CITIES[0], egress: 'us' }, { type: 'directory', dir: { name: 'd2' }, city: CITIES[0], egress: 'us' }];
  const lines3 = [];
  await runStage2({ minGapMs: 0, jobs: mixed, dirJobs: dirs, concurrency: 2, secondsPerRead: { google: 100, bing: 10, directory: 20 }, browserJob: async () => ({ result: 'PASS' }), swap: (fn, e) => fn(e), log: (m) => lines3.push(m) });
  assert.match(lines3.find((l) => l.startsWith('stage2 plan:')), /expected about 95 s/);   // ceil((100 + 10) / 2) + 2 * 20
});

test('a plan that cannot fit the bound stops before any browser job, and says so', async () => {
  let calls = 0; const lines = [];
  const jobs = Array.from({ length: 36 }, (_, i) => ({ type: 'serp', s: seedOf('q' + i, CITIES[0]), city: 'Aville', egress: 'us' }));
  await assert.rejects(runStage2({ minGapMs: 0, jobs, concurrency: 1, boundS: 1500, browserJob: async () => { calls++; return { result: 'PASS' }; }, swap: (fn, e) => fn(e), log: (m) => lines.push(m) }), /cannot fit/);
  assert.equal(calls, 0);
  assert.ok(lines.some((l) => /^stage2 plan: jobs 36, .*bound 1500 s/.test(l)), 'the plan line is printed before the stop: ' + lines.join(' | '));
  assert.ok(lines.some((l) => /cannot fit/.test(l)));
  // a plan that fits starts
  const ok = await runStage2({ minGapMs: 0, jobs: jobs.slice(0, 3), concurrency: 1, boundS: 1500, browserJob: async () => { calls++; return { result: 'PASS' }; }, swap: (fn, e) => fn(e), log: quiet });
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
  const out = await runStage2({ minGapMs: 0, jobs: [job('fine'), job('wall'), job('boom')], concurrency: 1, browserJob, swap, log: (m) => lines.push(m), now: () => t * 1000 });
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

test('a transport error shows as a second read line and swapped=true on the one outcome line', async () => {
  const lines = []; const seen = [];
  const browserJob = async (j) => { seen.push(j.egress); return j.egress === 'us' ? { result: 'ERROR', error: 'ECONNRESET' } : { result: 'PASS', status: 200 }; };
  const swap = (fn, e, ctx, opts) => swapOnCatch(fn, e, ['us', 'us2'], ctx, opts);
  await runStage2({ minGapMs: 0, jobs: [{ type: 'serp', s: seedOf('q', CITIES[0]), city: 'Aville', egress: 'us' }], concurrency: 1, browserJob, swap, log: (m) => lines.push(m) });
  assert.deepEqual(seen, ['us', 'us2']);
  const reads = lines.filter((l) => l.startsWith('read '));
  assert.equal(reads.length, 2); assert.match(reads[1], /egress=us2/);
  const done = lines.filter((l) => l.startsWith('job '));
  assert.equal(done.length, 1); assert.match(done[0], /exit=us2 outcome=ok .*swapped=true/);
});
test('a wall gets no second exit: one read on the same exit, then outcome=wall; a thrown transport error still swaps', async () => {
  const walls = [{ result: 'BLOCK', status: 200 }, { result: 'BLOCK', status: 429 }, { status: 403 }];
  for (const wallRec of walls) {
    const lines = []; const seen = [];
    const browserJob = async (j) => { seen.push(j.egress); return wallRec; };
    const swap = (fn, e, ctx, opts) => swapOnCatch(fn, e, ['us', 'us2', 'us3'], ctx, opts);
    await runStage2({ minGapMs: 0, jobs: [{ type: 'serp', s: seedOf('q', CITIES[0]), city: 'Aville', egress: 'us' }], concurrency: 1, browserJob, swap, log: (m) => lines.push(m) });
    assert.deepEqual(seen, ['us'], 'a wall is read once, on its own exit: ' + JSON.stringify(wallRec));
    const done = lines.filter((l) => l.startsWith('job '));
    assert.equal(done.length, 1); assert.match(done[0], /exit=us outcome=wall .*swapped=false/);
  }
  const seen = [];
  const thrower = async (j) => { seen.push(j.egress); if (j.egress === 'us') throw new Error('socks failure'); return { result: 'PASS', status: 200 }; };
  await runStage2({ minGapMs: 0, jobs: [{ type: 'serp', s: seedOf('q', CITIES[0]), city: 'Aville', egress: 'us' }], concurrency: 1, browserJob: thrower, swap: (fn, e, ctx, opts) => swapOnCatch(fn, e, ['us', 'us2'], ctx, opts), log: quiet });
  assert.deepEqual(seen, ['us', 'us2'], 'a thrown transport error still moves to the next exit');
});

test('a wall outcome line carries wall=<kind> and the first 160 characters of the page text on one line; an ok line carries neither', async () => {
  const lines = [];
  const text = 'Our systems have detected\nunusual   traffic from your computer network. ' + 'x'.repeat(300);
  const browserJob = async (j) => (j.s.query === 'sorry' ? { result: 'BLOCK', status: 200, wall: 'sorry', wallText: text } : { result: 'PASS', status: 200 });
  const job = (q) => ({ type: 'serp', s: seedOf(q, CITIES[0]), city: 'Aville', egress: 'us' });
  await runStage2({ minGapMs: 0, jobs: [job('sorry'), job('fine')], concurrency: 1, browserJob, swap: (fn, e) => fn(e), log: (m) => lines.push(m) });
  const [wall, ok] = lines.filter((l) => l.startsWith('job '));
  const want = 'Our systems have detected unusual traffic from your computer network. ' + 'x'.repeat(300);
  assert.ok(wall.endsWith(' wall=sorry text="' + want.slice(0, 160) + '" capture=none'), wall);   // WALL-CAPTURE: no dumpDir = capture=none
  assert.ok(!/\n/.test(wall));
  assert.ok(!/ wall=| text=/.test(ok), ok);
});

test('wallKindOf names the wall: checkbox, image-grid, sorry, status', () => {
  assert.equal(wallKindOf({ wall: 'image-challenge', text: '' }), 'image-grid');
  assert.equal(wallKindOf({ wall: 'image-challenge', status: 429, text: '' }), 'image-grid');
  assert.equal(wallKindOf({ wall: 'robot-check', text: 'Verify you are human' }), 'checkbox');
  assert.equal(wallKindOf({ wall: 'throttled', text: '' }), 'status');
  assert.equal(wallKindOf({ status: 429, text: '' }), 'status');
  assert.equal(wallKindOf({ wall: 'no-checkbox', text: 'Our systems have detected unusual traffic' }), 'sorry');
  assert.equal(wallKindOf({ text: 'something else' }), 'unknown');
});

test('a Google serp job reads through the US real-Edge reader first; the headless read is not run before it, and not after a wall', async () => {
  const order = [];
  const rows = { serp: { organic: [{ position: 1, url: 'https://a.example', title: 'A' }], footer: '' } };
  const headless = async () => { order.push('headless'); return { r: { result: 'PASS', status: 200, names: ['H'] }, swaps: 0 }; };
  const ok = await readSerp({ reader: async () => { order.push('reader'); return rows; }, headless });
  assert.deepEqual(order, ['reader']); assert.equal(ok.r.result, 'PASS'); assert.equal(ok.via, 'us-browser-reader');
  order.length = 0;
  const wall = await readSerp({ reader: async () => { order.push('reader'); return { blocked: true, wall: 'throttled', wallKind: 'status', wallText: 'Error 429' }; }, headless });
  assert.deepEqual(order, ['reader'], 'a wall on the real Edge ends the job: no headless read heats the exit');
  assert.equal(wall.r.result, 'BLOCK'); assert.equal(wall.r.wall, 'status'); assert.equal(wall.r.wallText, 'Error 429');
  order.length = 0;
  const err = await readSerp({ reader: async () => { order.push('reader'); throw new Error('edge did not start'); }, headless });
  assert.deepEqual(order, ['reader', 'headless'], 'only a reader that could not run falls to the headless read');
  assert.equal(err.r.result, 'PASS');
});

test('an error outcome line carries the error text (or the diag reason) on one line, 120 characters at most; an ok line carries none', async () => {
  const jobs = [
    { type: 'bing-serp', s: seedOf('a', CITIES[0]), city: 'Aville', egress: 'us' },
    { type: 'bing-serp', s: seedOf('b', CITIES[0]), city: 'Aville', egress: 'us' },
    { type: 'bing-serp', s: seedOf('c', CITIES[0]), city: 'Aville', egress: 'us' },
  ];
  const recs = { a: { result: 'ERROR', error: 'engine-not-reached: no-box' + ' x'.repeat(100) }, b: { result: 'ERROR', status: 'ERROR', diag: { reason: 'query-mismatch\nline two' } }, c: { result: 'PASS' } };
  const lines = [];
  await runStage2({ minGapMs: 0, jobs, concurrency: 1, browserJob: async (j) => recs[j.s.query], swap: (fn, e) => fn(e), log: (m) => lines.push(m) });
  const out = lines.filter((l) => l.startsWith('job '));
  assert.match(out[0], / error="engine-not-reached: no-box/);
  assert.ok(out[0].match(/error="([^"]*)"/)[1].length <= 120);
  assert.match(out[1], / error="query-mismatch line two"/);
  assert.doesNotMatch(out[2], /error=/);
});
