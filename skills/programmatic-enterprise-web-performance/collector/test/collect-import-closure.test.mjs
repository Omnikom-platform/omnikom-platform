import test from 'node:test';
import assert from 'node:assert/strict';

// CI-safe guard for the S1 regression: the collector's dependency closure must be complete.
// S1 broke because moving collect.mjs dropped 6 transitive modules. A single import of
// collect.mjs pulls the whole closure; a missing module throws at import time -> red.
// No network, no browser: importing does not run collect().

test('collect.mjs imports with its full module closure', async () => {
  const m = await import('../src/collect.mjs');
  assert.equal(typeof m.collect, 'function', 'collect export is a function');
});

test('every collector source module resolves', async () => {
  for (const mod of ['profile','net','pool','sources','snapshot','sources-extra','discover','fetchDirect','uule']) {
    const m = await import('../src/' + mod + '.mjs');
    assert.ok(m && typeof m === 'object', mod + '.mjs resolves');
  }
});
