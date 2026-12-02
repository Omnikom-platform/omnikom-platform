// S1 B-MOVE: the antidetect collector lives in the repo at skills/programmatic-enterprise-web-performance/collector/ and is
// the copy that runs. It carries exactly the vetted deps and commits no node_modules. Pure read (no network, no browser): CI-safe.
// Watched-fail: delete a run-path entry or add an unvetted dep and the matching assertion goes red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const COL = path.join(here, '..', 'collector');
const SRC = path.join(COL, 'src');
const REPO = path.join(here, '..', '..', '..');
const ENTRIES = ['collect-amrit.mjs', 'collect-maps.mjs', 'collect-directories.mjs']; // the entries capture-collect.mjs resolves
const VETTED = ['ghost-cursor', 'got-scraping', 'header-generator', 'patchright'];

test('B-MOVE: the three run-path entries exist in the repo collector', () => {
  for (const e of ENTRIES) assert.ok(fs.existsSync(path.join(SRC, e)), 'missing collector/src/' + e);
});

test('B-MOVE: package.json declares exactly the vetted deps', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(COL, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies || {}).sort(), VETTED, 'collector deps drifted from the vetted set');
});

test('B-MOVE: lockfile is present and pins every vetted dep', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(COL, 'package-lock.json'), 'utf8'));
  for (const d of VETTED) {
    const pinned = (lock.packages && lock.packages['node_modules/' + d]) || (lock.dependencies && lock.dependencies[d]);
    assert.ok(pinned, 'lockfile does not pin ' + d);
  }
});

test('B-MOVE: node_modules is not committed', () => {
  const out = execFileSync('git', ['ls-files', '--', 'skills/programmatic-enterprise-web-performance/collector/node_modules'], { cwd: REPO, encoding: 'utf8', timeout: 15000 });
  assert.equal(out.trim(), '', 'collector/node_modules is tracked in git');
});
