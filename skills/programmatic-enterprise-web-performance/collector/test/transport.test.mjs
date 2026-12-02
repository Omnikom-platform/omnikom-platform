import test from 'node:test';
import assert from 'node:assert/strict';
import { request, swapOnCatch, isBotCatch, setLiveExits, liveExits } from '../src/transport.mjs';

// S3 forced-catch proof: the ONE transport, handed a bot-catch on the first exit, must retry ONCE
// on ANOTHER live exit (swap-on-catch) and surface the swap. The network leaf is stubbed so this
// runs with no node_modules / no US tunnel (deterministic). Production uses the real got-over-bridge leaf.

// A stub leaf: catches (429 / robot body / throw) on the FIRST exit, serves 200 on any other exit.
function stubLeaf({ firstExit = 'us', mode = '429' } = {}) {
  return async ({ url, egress }) => {
    if (egress === firstExit) {
      if (mode === '429') return { status: 429, body: '', bytes: 0 };
      if (mode === 'robot') return { status: 200, body: 'Our systems have detected unusual traffic', bytes: 42 };
      if (mode === 'throw') throw new Error('ECONNRESET on ' + egress);
    }
    return { status: 200, body: 'OK:' + egress, bytes: 6 };
  };
}

test('isBotCatch flags 429 / robot / block and passes clean bodies', () => {
  assert.equal(isBotCatch({ status: 429 }), '429');
  assert.equal(isBotCatch({ status: 403 }), '403');
  assert.equal(isBotCatch({ status: 200, body: 'before you continue to Google' }), 'robot');
  assert.equal(isBotCatch({ status: 200, body: 'DataDome blocked' }), 'block');
  assert.equal(isBotCatch({ status: 200, body: '<html>ok</html>' }), null);
});

test('429 on the first exit -> swaps to another live exit and surfaces it', async () => {
  const r = await request({ url: 'https://x/', exits: ['us', 'us2'], send: stubLeaf({ mode: '429' }) });
  assert.equal(r.caught, '429', 'caught reason surfaced');
  assert.equal(r.swapped, true, 'swapped onto another exit');
  assert.equal(r.exit, 'us2', 'served from the alternate exit');
  assert.equal(r.prevExit, 'us', 'records the caught exit');
  assert.equal(r.status, 200, 'alternate exit response surfaced');
});

test('robot wall on the first exit -> swaps', async () => {
  const r = await request({ url: 'https://x/', exits: ['us', 'us2'], send: stubLeaf({ mode: 'robot' }) });
  assert.equal(r.caught, 'robot');
  assert.equal(r.swapped, true);
  assert.equal(r.exit, 'us2');
});

test('a thrown error on the first exit -> swaps (never sinks the call)', async () => {
  const r = await request({ url: 'https://x/', exits: ['us', 'us2'], send: stubLeaf({ mode: 'throw' }) });
  assert.match(r.caught, /^throw:/);
  assert.equal(r.swapped, true);
  assert.equal(r.exit, 'us2');
  assert.equal(r.status, 200);
});

test('single live exit + catch -> no swap, reports the catch honestly (no crash)', async () => {
  const r = await request({ url: 'https://x/', exits: ['us'], send: stubLeaf({ mode: '429' }) });
  assert.equal(r.swapped, false);
  assert.equal(r.caught, '429');
  assert.equal(r.status, 429);
});

test('clean first response -> no swap', async () => {
  const r = await request({ url: 'https://x/', exits: ['us', 'us2'], send: async () => ({ status: 200, body: 'OK', bytes: 2 }) });
  assert.equal(r.swapped, false);
  assert.equal(r.exit, 'us');
  assert.equal(r.caught, null);
});

test('setLiveExits is the default swap target set', async () => {
  setLiveExits(['us', 'us3']);
  assert.deepEqual(liveExits(), ['us', 'us3']);
  const r = await request({ url: 'https://x/', send: stubLeaf({ mode: '429' }) });   // no exits arg -> use registry
  assert.equal(r.swapped, true);
  assert.equal(r.exit, 'us3');
  setLiveExits(['us']);
});

test('swapOnCatch: a browser-style BLOCK record on the first exit swaps to the alt exit', async () => {
  const job = (egress) => Promise.resolve(egress === 'us' ? { result: 'BLOCK', status: 200 } : { result: 'PASS', status: 200, egress });
  const rec = await swapOnCatch(job, 'us', ['us', 'us2'], 'serp');
  assert.equal(rec.result, 'PASS');
  assert.equal(rec.swapped, true);
  assert.equal(rec.swapExit, 'us2');
  assert.equal(rec.swapCaught, 'block');
});

test('swapOnCatch: a thrown browser job swaps, and a clean record passes through untouched', async () => {
  const throwing = (egress) => { if (egress === 'us') throw new Error('nav timeout'); return Promise.resolve({ result: 'PASS', status: 200 }); };
  const rec = await swapOnCatch(throwing, 'us', ['us', 'us2'], 'bing');
  assert.equal(rec.result, 'PASS');
  assert.equal(rec.swapped, true);
  const clean = await swapOnCatch(() => Promise.resolve({ result: 'PASS', status: 200 }), 'us', ['us', 'us2']);
  assert.equal(clean.result, 'PASS');
  assert.equal(clean.swapped, undefined, 'no swap wrapper on a clean pass');
});
