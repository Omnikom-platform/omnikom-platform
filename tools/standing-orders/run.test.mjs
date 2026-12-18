// n4: run.mjs runs every *.test.mjs of a folder and fails when one fails, when one prints no "OK:" line (an empty file), or when the folder holds none.
//   node tools/standing-orders/run.test.mjs     ends "OK: ..." (exit 0) or "FAILED: ..." (exit 1)
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RUN = join(dirname(fileURLToPath(import.meta.url)), 'run.mjs');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NODE_TEST')));
const go = d => spawnSync(process.execPath, [RUN, d], { encoding: 'utf8', env, timeout: 60000 });
const bad = [];
const base = mkdtempSync(join(tmpdir(), 'omnikom-standing-orders-run-'));   // a new folder each run: a stale or parallel run's file cannot reach this one (the test deletes nothing)
const dir = join(base, 'ok'), dir2 = join(base, 'fail'), empty = join(base, 'empty'), blank = join(base, 'blank');
for (const d of [dir, dir2, empty, blank]) mkdirSync(d, { recursive: true });
try {
  writeFileSync(join(dir, 'a.test.mjs'), "console.log('OK: A ran');\n");
  writeFileSync(join(dir, 'notatest.mjs'), "process.exit(1);\n");
  writeFileSync(join(dir, 'n.test.mjs'), "import { test } from 'node:test';\ntest('one', () => {});\n");   // a node:test file proves itself by its pass count
  let r = go(dir);
  if (r.status !== 0 || !/A ran/.test(r.stdout)) bad.push('passing folder (an OK: file and a node:test file): exit ' + r.status + ' ' + r.stdout + r.stderr);
  writeFileSync(join(dir2, 'a.test.mjs'), "console.log('OK: A ran');\n");
  writeFileSync(join(dir2, 'b.test.mjs'), "console.log('OK: B printed first'); console.error('B broke'); process.exit(1);\n");
  r = go(dir2);
  if (r.status !== 1) bad.push('failing file must give exit 1, got ' + r.status);
  if (!/b\.test\.mjs/.test(r.stdout + r.stderr)) bad.push('the failing file is not named: ' + r.stdout + r.stderr);
  if (!/A ran/.test(r.stdout)) bad.push('a failing file must not stop the others');
  r = go(empty);   // never written to
  if (r.status !== 1) bad.push('a folder with no test must fail, got ' + r.status);
  writeFileSync(join(blank, 'a.test.mjs'), "console.log('OK: A ran');\n");
  writeFileSync(join(blank, 'e.test.mjs'), '');   // an empty test file exits 0 and checks nothing
  writeFileSync(join(blank, 'z.test.mjs'), "import { test } from 'node:test';\n");   // a node:test file with no test passes nothing
  r = go(blank);
  if (r.status !== 1 || !/e\.test\.mjs/.test(r.stderr) || !/z\.test\.mjs/.test(r.stderr) || /FAILED: .*a\.test\.mjs/.test(r.stderr)) bad.push('an empty test file and a node:test file with no test must fail and be named, got exit ' + r.status + ' ' + r.stderr);
} catch (e) { bad.push('threw: ' + e.message); }
if (bad.length) { console.error('FAILED: standing-orders run\n  ' + bad.join('\n  ')); process.exit(1); }
console.log('OK: run.mjs runs every test file, names a failing or empty one, fails on none');
