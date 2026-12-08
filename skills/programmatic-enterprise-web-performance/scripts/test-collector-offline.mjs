// Runs the collector's OFFLINE unit tests through ci-tests.mjs so a fault in them is caught by CI.
// The collector's *.test.mjs live in collector/src and collector/test, but ci-tests.mjs only runs
// scripts/test-<kebab>.mjs; this wrapper bridges that gap. CI-safe, offline: no network, no browser.
//
// SKIP_BROWSER — these collector tests transitively import engine.mjs -> patchright (the browser
// dependency is NOT installed in the light search-skill test job), so they run in the heavy lane,
// never here. Grep SKIP_BROWSER (or bing-local) to find this exclusion.
//
// Watched-fail: break any assertion in a listed offline test and this goes red, and the child's own
// node --test report (printed below) names the failing *.test.mjs. The drift guard below goes red if
// a new collector *.test.mjs appears unclassified, so the skip list can never silently rot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const COL = path.join(here, '..', 'collector');

const OFFLINE = [
  'src/socks-http-bridge.test.mjs',
  'src/mapsList.test.mjs',
  'src/collect-to-captures.test.mjs',
  'test/transport.test.mjs',
  'test/stage-guard.test.mjs',        // fakes only: stage-guard.mjs imports pool.mjs and browser-channel.mjs (node builtins)
  'test/us-browser-reader.test.mjs',   // parsers on saved fixtures; imports node builtins and repo files only
];
const SKIP_BROWSER = [
  'src/bing-local.test.mjs',          // -> bing-local.mjs -> engine.mjs (patchright)
  'test/collect-import-closure.test.mjs', // imports collect.mjs's full closure (patchright)
];

function allCollectorTests() {
  const out = [];
  for (const dir of ['src', 'test']) {
    for (const f of fs.readdirSync(path.join(COL, dir))) {
      if (f.endsWith('.test.mjs')) out.push(dir + '/' + f);
    }
  }
  return out.sort();
}

test('every collector test is classified offline or browser (no drift)', () => {
  const classified = new Set([...OFFLINE, ...SKIP_BROWSER]);
  const unclassified = allCollectorTests().filter((f) => !classified.has(f));
  assert.deepEqual(unclassified, [], 'new collector test(s) not in OFFLINE or SKIP_BROWSER: ' + unclassified.join(', '));
});

test('collector offline units pass under node --test', () => {
  const r = spawnSync(process.execPath, ['--test', ...OFFLINE], { cwd: COL, encoding: 'utf8', timeout: 120000 });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  assert.equal(r.status, 0, 'a collector offline unit test is red (see the node --test report above)');
});
