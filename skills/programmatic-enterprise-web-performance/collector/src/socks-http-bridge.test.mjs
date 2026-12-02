import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startBridge } from './socks-http-bridge.mjs';

// A high port unlikely to collide with a real bridge (1080) during the test.
const PORT = 19080;

test('startBridge resolves a listening http server on a free port', async () => {
  const s = await startBridge({ listen: PORT, socksPort: 65000 });
  try {
    assert.ok(s && typeof s.close === 'function', 'resolves the http server object');
    assert.equal(s.listening, true, 'the server is listening');
  } finally { s.close(); }
});

test('startBridge reuses the port instead of dying when it is already held (EADDRINUSE)', async () => {
  // Hold the port first, the way a bridge from an earlier run would.
  const holder = net.createServer();
  await new Promise((res, rej) => { holder.once('error', rej); holder.listen(PORT, '127.0.0.1', res); });
  try {
    // Without the fix, server.listen on a held port emits an unhandled 'error' (EADDRINUSE):
    // the promise never resolves and the process crashes. With the fix it resolves { reused: true, port }.
    const r = await Promise.race([
      startBridge({ listen: PORT, socksPort: 65000 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('startBridge did not resolve on a held port: no EADDRINUSE handling')), 2500)),
    ]);
    assert.equal(r.reused, true, 'the held-port path returns the reused handle');
    assert.equal(r.port, PORT, 'reusing the same port');
  } finally { holder.close(); }
});

test('the reused handle has a no-op close() so cleanup never throws', async () => {
  const holder = net.createServer();
  await new Promise((res, rej) => { holder.once('error', rej); holder.listen(PORT, '127.0.0.1', res); });
  try {
    const r = await Promise.race([
      startBridge({ listen: PORT, socksPort: 65000 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('startBridge did not resolve on a held port')), 2500)),
    ]);
    assert.equal(r.reused, true, 'the held-port path returns the reused handle');
    assert.doesNotThrow(() => r.close(), 'closing the reused handle must not throw (net.mjs stopBridge calls close())');
  } finally { holder.close(); }
});
