// THE CORE CHECK (owner's test 3): update-core replaces core/ and CORE.lock.json only; client/ stays byte-equal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hashCore, writeLock } from '../lib/lock.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const MAKE = join(GEN, 'make-generator.mjs');
const UPDATE = join(GEN, 'update-core.mjs');
const FIXTURE = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');

const tmp = (n) => mkdtempSync(join(tmpdir(), 'mkcore-' + n + '-'));
function fakeCore(dir, tag) {
  mkdirSync(join(dir, 'lib'), { recursive: true });
  mkdirSync(join(dir, 'templates'), { recursive: true });
  writeFileSync(join(dir, 'build.mjs'), "export function run() { console.log('core " + tag + "'); }\n");
  writeFileSync(join(dir, 'lib', 'util.mjs'), 'export const u = 1;\r\n');
  writeFileSync(join(dir, 'templates', 'layout.html'), '<html>' + tag + '</html>\n');
  return dir;
}
function listFiles(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else out.push(p.slice(base.length + 1).split('\\').join('/'));
  }
  return out.sort();
}
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const hashDir = (dir) => Object.fromEntries(listFiles(dir).map((f) => [f, sha(join(dir, f))]));
const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 30000 });

const work = tmp('main');
const okValidator = join(work, 'ok.mjs');
writeFileSync(okValidator, 'export function validatePlan() { return []; }\n');

// two different plans: the seed and a changed copy
const planA = FIXTURE;
const planB = join(work, 'plan-b.json');
{
  const p = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  p.client.slug = 'tessera-dental';
  p.style.palette.accent.value = '#aa2244';
  p.style.shape.radius.value = 12;
  p.pages = p.pages.slice(0, 4);
  writeFileSync(planB, JSON.stringify(p, null, 2) + '\n');
}

function makeBoth(core) {
  const a = join(work, 'genA-' + Math.random().toString(36).slice(2, 8));
  const b = join(work, 'genB-' + Math.random().toString(36).slice(2, 8));
  for (const [plan, out] of [[planA, a], [planB, b]]) {
    const r = run(MAKE, ['--plan', plan, '--out', out, '--core', core, '--validator', okValidator]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  return [a, b];
}

test('hashCore: forward-slash sorted paths, sha256 of the bytes as stored (CRLF kept)', () => {
  const c = fakeCore(join(work, 'hc'), 'x');
  const h = hashCore(c);
  assert.deepEqual(Object.keys(h.files), ['core/build.mjs', 'core/lib/util.mjs', 'core/templates/layout.html']);
  assert.equal(h.files['core/lib/util.mjs'], sha(join(c, 'lib', 'util.mjs')));
  assert.equal(h.files['core/build.mjs'], sha(join(c, 'build.mjs')));
});

test('writeLock writes CORE.lock.json from GEN/core', () => {
  const g = join(work, 'wl');
  fakeCore(join(g, 'core'), 'x');
  writeLock(g, 'v-test');
  const lock = JSON.parse(readFileSync(join(g, 'CORE.lock.json'), 'utf8'));
  assert.equal(lock.core, 'v-test');
  assert.deepEqual(lock.files, hashCore(join(g, 'core')).files);
});

test('THE CORE CHECK: core v1 -> v2 on two generators; client/ byte-equal; core and lock are v2', () => {
  const v1 = fakeCore(join(work, 'v1'), 'v1');
  const [a, b] = makeBoth(v1);
  const beforeA = hashDir(join(a, 'client'));
  const beforeB = hashDir(join(b, 'client'));
  assert.ok(Object.keys(beforeA).length >= 5);
  assert.notDeepEqual(beforeA, beforeB, 'two different plans must give different client/ folders');

  // v2: one core file changed, one added
  const v2 = join(work, 'v2');
  cpSync(v1, v2, { recursive: true });
  writeFileSync(join(v2, 'templates', 'layout.html'), '<html>v2 changed</html>\n');
  writeFileSync(join(v2, 'lib', 'new.mjs'), 'export const n = 2;\n');

  for (const g of [a, b]) {
    const r = run(UPDATE, ['--gen', g, '--core', v2]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readFileSync(join(g, 'core', 'templates', 'layout.html'), 'utf8'), '<html>v2 changed</html>\n');
    assert.deepEqual(listFiles(join(g, 'core')), listFiles(v2));
    const lock = JSON.parse(readFileSync(join(g, 'CORE.lock.json'), 'utf8'));
    assert.deepEqual(lock.files, hashCore(v2).files);
    assert.deepEqual(hashCore(join(g, 'core')).files, lock.files);
  }
  assert.deepEqual(hashDir(join(a, 'client')), beforeA);
  assert.deepEqual(hashDir(join(b, 'client')), beforeB);
});

test('update-core leaves the other generator files alone and drops core files that left v2', () => {
  const v1 = fakeCore(join(work, 'w1'), 'v1');
  const [a] = makeBoth(v1);
  const buildBefore = sha(join(a, 'build.mjs'));
  const v2 = join(work, 'w2');
  cpSync(v1, v2, { recursive: true });
  rmSync(join(v2, 'lib', 'util.mjs'));
  const r = run(UPDATE, ['--gen', a, '--core', v2]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(sha(join(a, 'build.mjs')), buildBefore);
  assert.deepEqual(listFiles(join(a, 'core')), ['build.mjs', 'templates/layout.html']);
});

test('a hand edit of a core file makes hashCore differ from the lock (G-LOCK reads this)', () => {
  const v1 = fakeCore(join(work, 'h1'), 'v1');
  const [a] = makeBoth(v1);
  const lock = JSON.parse(readFileSync(join(a, 'CORE.lock.json'), 'utf8'));
  assert.deepEqual(hashCore(join(a, 'core')).files, lock.files);
  writeFileSync(join(a, 'core', 'build.mjs'), "export function run() { console.log('hand edit'); }\n");
  assert.notDeepEqual(hashCore(join(a, 'core')).files, lock.files);
});

test('update-core refuses a folder that is not a generator: exit 1, one line', () => {
  const r = run(UPDATE, ['--gen', join(work, 'no-such-gen'), '--core', fakeCore(join(work, 'c9'), 'v9')]);
  assert.equal(r.status, 1);
  assert.equal((r.stdout + r.stderr).trim().split('\n').length, 1);
  assert.equal(run(UPDATE, []).status, 2);
});

// ---- mutants: the checks above must catch a bad update-core ----
function mutantUpdate(name, transform) {
  const src = readFileSync(UPDATE, 'utf8');
  const mutated = transform(src);
  assert.notEqual(mutated, src, 'mutant ' + name + ' did not change the file (patch did not apply)');
  const p = join(GEN, 'update-core.mutant-' + name + '.mjs');
  writeFileSync(p, mutated);
  return p;
}
function coreCheck(updateScript) {
  const v1 = fakeCore(join(tmp('m'), 'v1'), 'v1');
  const out = [];
  const gens = [];
  for (const plan of [planA, planB]) {
    const g = join(tmp('mg'), 'g');
    const r = run(MAKE, ['--plan', plan, '--out', g, '--core', v1, '--validator', okValidator]);
    assert.equal(r.status, 0, r.stderr);
    gens.push(g);
  }
  const before = gens.map((g) => hashDir(join(g, 'client')));
  const v2 = join(tmp('m2'), 'v2');
  cpSync(v1, v2, { recursive: true });
  writeFileSync(join(v2, 'templates', 'layout.html'), '<html>v2 changed</html>\n');
  gens.forEach((g, i) => {
    run(updateScript, ['--gen', g, '--core', v2]);
    const lock = JSON.parse(readFileSync(join(g, 'CORE.lock.json'), 'utf8'));
    const lockOk = JSON.stringify(lock.files) === JSON.stringify(hashCore(v2).files);
    const clientOk = JSON.stringify(hashDir(join(g, 'client'))) === JSON.stringify(before[i]);
    out.push({ lockOk, clientOk });
  });
  return out;
}

test('MUTANT: an update-core that touches client/tokens.css is caught', () => {
  const p = mutantUpdate('tokens', (s) => s.split('/* END */').join('') + "\nimport { appendFileSync as __a } from 'node:fs';\nimport { join as __j } from 'node:path';\n__a(__j(process.argv[process.argv.indexOf('--gen') + 1], 'client', 'tokens.css'), '/* touched */');\n");
  try {
    const res = coreCheck(p);
    assert.ok(res.some((x) => !x.clientOk), 'the core check did not catch a client/ change');
  } finally { rmSync(p, { force: true }); }
});

test('MUTANT: an update-core that skips the lock is caught', () => {
  const p = mutantUpdate('nolock', (s) => s.split('writeLock(').join('(() => {})('));
  try {
    const res = coreCheck(p);
    assert.ok(res.some((x) => !x.lockOk), 'the core check did not catch a missing lock update');
  } finally { rmSync(p, { force: true }); }
});

test('the real update-core passes the same check', () => {
  const res = coreCheck(UPDATE);
  assert.ok(res.every((x) => x.lockOk && x.clientOk), JSON.stringify(res));
});
