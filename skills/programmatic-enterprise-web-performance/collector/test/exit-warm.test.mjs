import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureExits } from '../src/net.mjs';

const US = (name) => ({ name, port: 1081, loc: 'US', ip: '1.2.3.4', us: true });
const BAD = (name) => ({ name, port: 1081, loc: null, ip: null, us: false, error: 'timeout' });

test('a slow first answer from the base us exit is retried and the run goes on', async () => {
  const calls = [];
  const probe = async (name) => { calls.push(name); return calls.length === 1 ? BAD(name) : US(name); };
  const r = await ensureExits(['us'], { probe, pauseMs: 0 });
  assert.equal(r.base.us, true);
  assert.deepEqual(r.live, ['us']);
  assert.equal(calls.length, 2);
});

test('a base us exit that never answers still fails closed after 3 tries', async () => {
  let n = 0;
  const probe = async (name) => { n++; return BAD(name); };
  await assert.rejects(ensureExits(['us'], { probe, pauseMs: 0 }), /FAIL-CLOSED: base us exit not US/);
  assert.equal(n, 3);
});

test('a lane exit that fails all tries is dropped, base stays', async () => {
  const probe = async (name) => (name === 'us' ? US(name) : BAD(name));
  const r = await ensureExits(['us', 'us2'], { probe, pauseMs: 0 });
  assert.deepEqual(r.live, ['us']);
  assert.deepEqual(r.dead.map((d) => d.name), ['us2']);
});
