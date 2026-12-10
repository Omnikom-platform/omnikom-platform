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
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const COL = path.join(here, '..', 'collector');

const OFFLINE = [
  'src/socks-http-bridge.test.mjs',
  'src/mapsList.test.mjs',
  'src/collect-to-captures.test.mjs',
  'test/transport.test.mjs',
  'test/us-browser-reader.test.mjs',   // parsers on saved fixtures; imports node builtins and repo files only
  'test/us-browser-reader-lanes.test.mjs',   // two parallel lanes, stub launcher: each connects to its own DevTools port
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

// ---- seeded mutants (CI: ci-tests.json runs this file with its mutant words; --no-mutants skips them; --mutant <name part> runs one row).
// Each row patches a temp copy of us-browser-reader.mjs (the copy holds only collector/src, collector/test and the scripts/ files it imports);
// the lanes test must go RED on it. A patch that does not apply exactly once fails the row.
const UBR = 'src/us-browser-reader.mjs';
const MUTANTS = [
  { name: 'fixed debug port', patches: [
    { file: UBR, from: "'--remote-debugging-port=0',", to: "'--remote-debugging-port=39335'," },
    { file: UBR, from: 'port = await waitFor(async () => { try { const m', to: 'port = 39335; await waitFor(async () => { try { const m' },
  ], expect: /use different ports/ },
];
function copyWithImports(rootFrom, rootTo, rel, seen = new Set()) {
  const abs = path.join(rootFrom, rel); if (seen.has(abs)) return; seen.add(abs);
  fs.mkdirSync(path.dirname(path.join(rootTo, rel)), { recursive: true });
  fs.copyFileSync(abs, path.join(rootTo, rel));
  if (!rel.endsWith('.mjs')) return;
  for (const m of fs.readFileSync(abs, 'utf8').matchAll(/from\s+['"](\.[^'"]+)['"]/g)) copyWithImports(rootFrom, rootTo, path.join(path.dirname(rel), m[1]), seen);
}
const ARGV = process.argv.slice(2);
if (!ARGV.includes('--no-mutants')) {
  const only = ARGV.includes('--mutant') ? ARGV[ARGV.indexOf('--mutant') + 1] : null;
  for (const mu of MUTANTS.filter((m) => !only || m.name.includes(only))) {
    test('mutant "' + mu.name + '" turns the lanes test red', () => {
      const skill = path.join(here, '..');
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-mutant-'));
      try {
        copyWithImports(skill, tmp, 'collector/src/us-browser-reader.mjs');
        copyWithImports(skill, tmp, 'collector/test/us-browser-reader-lanes.test.mjs');
        for (const p of mu.patches) {
          const target = path.join(tmp, 'collector', p.file), s = fs.readFileSync(target, 'utf8'), n = s.split(p.from).length - 1;
          assert.equal(n, 1, 'patch target found ' + n + ' times in ' + p.file + ' (the patch did not apply)');
          fs.writeFileSync(target, s.replace(p.from, () => p.to));
        }
        const r = spawnSync(process.execPath, ['--test', 'test/us-browser-reader-lanes.test.mjs'], { cwd: path.join(tmp, 'collector'), encoding: 'utf8', timeout: 90000 });
        const out = (r.stdout || '') + (r.stderr || '');
        assert.notEqual(r.status, 0, 'SURVIVED: the lanes test stayed green on mutant ' + mu.name);
        assert.match(out, mu.expect, 'red, but not for the expected reason');
        console.log('RED (caught) ' + mu.name + ': ' + (out.match(/AssertionError[^\n]*/) || [''])[0]);
      } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }
    });
  }
}
