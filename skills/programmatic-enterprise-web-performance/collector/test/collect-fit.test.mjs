// COLLECT-FIT: capture-collect keeps what it gathered, fits its queue, runs the plain Maps/local reads beside Google; Google never reads one exit twice inside the gap.
// Run: node --import <netguard-import.mjs> --test test/collect-fit.test.mjs   (fakes only: no browser, no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStage2, runBeside, queueSeconds, queueTimeoutMs, MIN_GAP_MS } from '../src/stage2.mjs';
import { jobKey, splitKept, recordingJob, mergeKept } from '../src/keep-pages.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const gjob = (q, egress) => ({ type: 'serp', s: { query: q, city: 'Aville' }, city: 'Aville', egress });
const bjob = (q, egress) => ({ type: 'bing-serp', s: { query: q, city: 'Aville' }, city: 'Aville', egress });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cfit-'));
const swapNone = (fn, e) => fn(e);

test('K1 jobKey is stable, and differs by type, query and city', () => {
  assert.equal(jobKey(gjob('a', 'us')), jobKey(gjob('a', 'us2')));   // the exit is not part of the key
  assert.notEqual(jobKey(gjob('a', 'us')), jobKey(gjob('b', 'us')));
  assert.notEqual(jobKey(gjob('a', 'us')), jobKey(bjob('a', 'us')));
  assert.match(jobKey(gjob('a', 'us')), /^[0-9a-f]{16,}$/);
});

test('K2 a first run writes PASS records as each job ends; a second run asks the browser only for the jobs without a PASS record', async () => {
  const dir = tmp();
  try {
    const jobs = [gjob('a', 'us'), gjob('b', 'us'), bjob('c', 'us')];
    const calls = [];
    const fake1 = async (j) => { calls.push(j.s.query); return j.s.query === 'b' ? { result: 'BLOCK', wall: 'checkbox' } : { result: 'PASS', results: [j.s.query] }; };
    const out1 = await runStage2({ minGapMs: 0, jobs, concurrency: 1, browserJob: recordingJob(fake1, dir), swap: swapNone, log: () => {} });
    assert.deepEqual(calls, ['a', 'b', 'c']);
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).length, 2, 'only the PASS rows are kept');
    const { todo, kept } = splitKept(dir, jobs);
    assert.deepEqual(todo.map((j) => j.s.query), ['b']);
    calls.length = 0;
    const fake2 = async (j) => { calls.push(j.s.query); return { result: 'PASS', results: [j.s.query] }; };
    const out2 = await runStage2({ minGapMs: 0, jobs: todo, concurrency: 1, browserJob: recordingJob(fake2, dir), swap: swapNone, log: () => {} });
    assert.deepEqual(calls, ['b']);
    const merged = mergeKept(jobs, kept, out2.gpool);
    assert.deepEqual(merged.map((r) => r.result), ['PASS', 'PASS', 'PASS']);
    assert.deepEqual(merged.map((r) => r.results[0]), ['a', 'b', 'c']);
    assert.equal(splitKept(dir, jobs).todo.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('M1 runBeside starts the side reads before the main read ends, and returns both results', async () => {
  const ev = [];
  const main = async () => { ev.push('main-start'); await new Promise((r) => setTimeout(r, 30)); ev.push('main-end'); return 'G'; };
  const maps = async () => { ev.push('maps-start'); await new Promise((r) => setTimeout(r, 5)); ev.push('maps-end'); return 'M'; };
  const ai = async () => { ev.push('ai-start'); return 'A'; };
  const [m, sides] = await runBeside(main, [maps, ai]);
  assert.equal(m, 'G'); assert.deepEqual(sides, ['M', 'A']);
  assert.ok(ev.indexOf('maps-start') < ev.indexOf('main-end') && ev.indexOf('ai-start') < ev.indexOf('main-end'), ev.join(','));
  const [m2, s2] = await runBeside(async () => 'G', [async () => { throw new Error('boom'); }]);   // a side read that throws never sinks the main read
  assert.equal(m2, 'G'); assert.equal(s2[0].status, 'ERROR');
});

function clockOf() { let t = 1000000; return { now: () => t, sleep: async (ms) => { t += ms; await Promise.resolve(); }, tick: (ms) => { t += ms; } }; }

test('G1 two Google jobs on two different exits run at the same time', async () => {
  let active = 0, peak = 0;
  const browserJob = async () => { active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 20)); active--; return { result: 'PASS' }; };
  await runStage2({ minGapMs: 0, jobs: [gjob('a', 'us'), gjob('b', 'us2')], concurrency: 2, browserJob, swap: swapNone, log: () => {} });
  assert.equal(peak, 2);
});

test('G2 two Google jobs never read one exit inside the gap, and never at the same time (also with two exits running)', async () => {
  const clk = clockOf();
  const starts = new Map(), live = new Map(); let sameExitOverlap = false;
  const browserJob = async (j) => {
    const e = j.egress; live.set(e, (live.get(e) || 0) + 1); if (live.get(e) > 1) sameExitOverlap = true;
    (starts.get(e) || starts.set(e, []).get(e)).push({ s: clk.now() });
    await new Promise((r) => setTimeout(r, 5)); clk.tick(40000);   // a read takes 40 s on the fake clock
    starts.get(e)[starts.get(e).length - 1].e = clk.now(); live.set(e, live.get(e) - 1); return { result: 'PASS' };
  };
  const jobs = [gjob('a', 'us'), gjob('b', 'us'), gjob('c', 'us2'), gjob('d', 'us2'), gjob('e', 'us'), gjob('f', 'us2')];
  await runStage2({ jobs, concurrency: 2, browserJob, swap: swapNone, log: () => {}, now: clk.now, sleep: clk.sleep, jitterMs: () => 0 });
  assert.equal(sameExitOverlap, false);
  for (const [e, list] of starts) { assert.equal(list.length, 3, e); for (let i = 1; i < list.length; i++) assert.ok(list[i].s - list[i - 1].e >= MIN_GAP_MS, e + ' gap ' + (list[i].s - list[i - 1].e)); }
});

test('G3 stage2.mjs still holds one Google read per exit at a time (a version that shares one exit is red)', () => {
  const src = fs.readFileSync(new URL('../src/stage2.mjs', import.meta.url), 'utf8');
  assert.match(src, /if \(!held\.has\(e\)\) \{ held\.add\(e\); return e; \}/);
  assert.match(src, /export const MIN_GAP_MS = 120000;/);
});

test('T1 capture-collect default timeout is at least the queue estimate of 37 Google phrases at MIN_GAP_MS, and the pipeline step allows it', () => {
  const est37 = queueSeconds(37);
  assert.ok(est37 >= 37 * MIN_GAP_MS / 1000, 'estimate ' + est37);
  assert.ok(queueTimeoutMs(37) >= est37 * 1000);
  const cc = fs.readFileSync(path.join(SKILL, 'scripts', 'capture-collect.mjs'), 'utf8');
  assert.equal(Number(cc.match(/OMNIFRAME_COLLECT_TIMEOUT_MS \|\| (\d+)\)/)[1]), queueTimeoutMs());   // the script holds the number, the module the formula
  assert.doesNotMatch(cc, /\|\| 1500000\)/);
  const step = JSON.parse(fs.readFileSync(path.join(SKILL, 'pipeline.json'), 'utf8')).steps.find((s) => s.id === 'capture-collect');
  assert.ok(step.timeoutMinutes * 60 >= est37, 'pipeline timeoutMinutes ' + step.timeoutMinutes);
});

test('P1 collect.mjs starts the plain Maps/local reads beside Google and keeps PASS rows; ai-ask does not wait for capture-collect', () => {
  const c = fs.readFileSync(new URL('../src/collect.mjs', import.meta.url), 'utf8');
  assert.match(c, /runBeside\(/); assert.match(c, /splitKept\(/); assert.match(c, /recordingJob\(/);
  const steps = JSON.parse(fs.readFileSync(path.join(SKILL, 'pipeline.json'), 'utf8')).steps;
  assert.ok(!steps.find((s) => s.id === 'ai-ask').dependsOn.includes('capture-collect'));
});

test('L1 a new profile folder holds a seeded Local State before any browser (msedge too) is launched on it', async () => {
  const home = tmp(); const prev = process.env.READER_HOME; process.env.READER_HOME = home;
  try {
    const { openProfile } = await import('../src/profiles.mjs?l1');
    let seen = null;
    await openProfile('newfolder-' + process.pid, 'us', async (dir) => { try { seen = JSON.parse(fs.readFileSync(path.join(dir, 'Local State'), 'utf8')); } catch { seen = 'missing'; } return { on() {} }; });
    assert.notEqual(seen, 'missing');
    assert.equal(seen.password_manager.os_password_blank, false);
  } finally { if (prev === undefined) delete process.env.READER_HOME; else process.env.READER_HOME = prev; fs.rmSync(home, { recursive: true, force: true }); }
});
test('L2 launch (engine.mjs) opens every browser through openProfile, the seeding path', () => {
  const eng = fs.readFileSync(new URL('../src/engine.mjs', import.meta.url), 'utf8');
  assert.match(eng, /openProfile\(profileId, egress, \(dir\) => chromium\.launchPersistentContext\(dir,/);
});
