import test from 'node:test';
import assert from 'node:assert/strict';
import { pickChannel, NO_BROWSER_LINE } from '../src/browser-channel.mjs';
import { runStage2, swapAttempts, boundedJob, attemptLine, BROWSER_JOB_MS, STAGE2_MS, UNBLOCKS_WALL } from '../src/stage-guard.mjs';

// Offline: no browser, no network, no patchright. A fake browser runs through the injected exists() and the injected workers.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const never = () => new Promise(() => {});
const HAVE = () => true;
function capture(fn) {
  const lines = [], orig = console.error;
  console.error = (...a) => { lines.push(a.join(' ')); };
  return fn().then((v) => { console.error = orig; return { v, lines }; }, (e) => { console.error = orig; throw e; });
}

test('the numbers: a job ends before its stage', () => {
  assert.ok(BROWSER_JOB_MS > 0 && STAGE2_MS > BROWSER_JOB_MS, 'job deadline ' + BROWSER_JOB_MS + ' < stage deadline ' + STAGE2_MS);
  assert.ok(STAGE2_MS < 600000, 'stage 2 ends before a 10-minute caller timeout');
});

test('(a) channel: chrome when installed, else msedge, else none', () => {
  const only = (...hit) => (p) => hit.some((h) => p.toLowerCase().includes(h));
  assert.equal(pickChannel(only('chrome.exe', 'msedge.exe')), 'chrome');
  assert.equal(pickChannel(only('msedge.exe')), 'msedge');
  assert.equal(pickChannel(only()), null);
});

test('(b) neither browser: stage 2 ends at once BLOCKED with the exact line, no worker starts', async () => {
  let started = 0;
  const t0 = Date.now();
  const out = await runStage2({ groups: [{ items: [1, 2], worker: async () => { started++; return {}; }, concurrency: 2 }], exists: () => false });
  assert.ok(Date.now() - t0 < 5000, 'inside 5 s');
  assert.equal(NO_BROWSER_LINE, 'no installed Chrome or Edge | unblocks: install Chrome');
  assert.equal(out.blocked.line, 'no installed Chrome or Edge | unblocks: install Chrome');
  assert.equal(started, 0);
});

test('attempt line is "lane, attempt n, result"', () => {
  assert.equal(attemptLine('serp-x', 2, 'BLOCK'), 'serp-x, attempt 2, BLOCK');
});

test('swapAttempts logs one line per attempt and swaps the profile once', async () => {
  const seen = [], retired = [];
  const { v, lines } = await capture(() => swapAttempts('lane1', true, async (pid) => { seen.push(pid); return seen.length === 1 ? { result: 'BLOCK', status: 200 } : { result: 'PASS', status: 200 }; }, (p, why) => retired.push(p + ':' + why)));
  assert.equal(v.swaps, 1);
  assert.deepEqual(seen, ['lane1', 'lane1-s1']);
  assert.deepEqual(retired, ['lane1:caught:200']);
  assert.deepEqual(lines.filter((l) => l.includes('[browser]')).map((l) => l.replace('[browser] ', '')), ['lane1, attempt 1, BLOCK', 'lane1-s1, attempt 2, PASS']);
});

test('(c) a job that never answers ends at the job deadline as BLOCK, the others finish', async () => {
  const out = await runStage2({ groups: [{ items: ['hang', 'ok'], worker: async (it) => (it === 'hang' ? never() : { result: 'PASS' }), concurrency: 2 }], exists: HAVE, jobMs: 60, stageMs: 5000 });
  assert.equal(out.blocked, null);
  assert.equal(out.results[0][0].result, 'BLOCK');
  assert.match(out.results[0][0].diag.reason, /job deadline/);
  assert.equal(out.results[0][1].result, 'PASS');
});

test('(c) stage deadline: BLOCKED with the last attempt line and what clears the wall, partial rows kept', async () => {
  const worker = async (it) => {
    if (it === 'a') { await swapAttempts('laneA', true, async () => ({ result: 'BLOCK', status: 200 }), () => {}); return { result: 'BLOCK' }; }
    await sleep(400); return { result: 'PASS' };
  };
  const t0 = Date.now();
  const { v: out } = await capture(() => runStage2({ groups: [{ items: ['a', 'b', 'c'], worker, concurrency: 1 }], exists: HAVE, jobMs: 300, stageMs: 150 }));
  assert.ok(Date.now() - t0 < 1000, 'ends at the stage deadline, not after the slow jobs');
  assert.ok(out.blocked, 'blocked');
  assert.match(out.blocked.line, /last attempt: laneA-s1, attempt 2, BLOCK/);
  assert.equal(out.blocked.unblocks, UNBLOCKS_WALL);
  assert.match(UNBLOCKS_WALL, /checkbox/);
  assert.match(UNBLOCKS_WALL, /never solved/);
  assert.doesNotMatch(UNBLOCKS_WALL, /24/);
  assert.equal(out.results[0][0].result, 'BLOCK');
  assert.equal(out.results[0][2].result, 'BLOCK', 'a job that never ran is a BLOCK row, not a hole');
});

test('after the stage deadline no new attempt starts', async () => {
  let calls = 0;
  const worker = async () => { await sleep(120); return swapAttempts('laneZ', true, async () => { calls++; return { result: 'BLOCK', status: 200 }; }, () => {}); };
  await capture(() => runStage2({ groups: [{ items: [1], worker, concurrency: 1 }], exists: HAVE, jobMs: 2000, stageMs: 40 }));
  await sleep(250);
  assert.equal(calls, 0, 'swapAttempts stops once the stage deadline passed');
});

test('a cross-cutting job past its deadline ends with the last attempt line', async () => {
  const { v, lines } = await capture(() => boundedJob(() => swapAttempts('laneX', true, never, () => {}), 40, 'trends'));
  assert.equal(v.status, 'DEADLINE');
  assert.match(v.blocked, /job deadline 0\.04 s \(trends\) \| last attempt: laneX, attempt 1, no result yet/);
  assert.ok(lines.some((l) => /BLOCKED: job deadline/.test(l)), 'the deadline is logged');
});

test('a cross-cutting job inside its deadline returns its own value', async () => {
  assert.deepEqual(await boundedJob(async () => ({ ok: 1 }), 500, 'ads'), { ok: 1 });
});
