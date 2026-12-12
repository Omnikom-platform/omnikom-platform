// Runs every *.test.mjs of tools/standing-orders/ (or of the folder given as the first argument); one standing order = one test file.
// A file passes only when it exits 0 AND prints a line that starts "OK:" or a node:test "pass N" with N > 0 (an empty or silent file fails closed).
// A failing file does not stop the others; the exit is 1 when any failed or when the folder holds no test.
//   node tools/standing-orders/run.mjs
import { readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = resolve(process.argv[2] || dirname(fileURLToPath(import.meta.url)));
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('NODE_TEST')));
const tests = readdirSync(dir).filter(f => /\.test\.mjs$/.test(f)).sort();
if (!tests.length) { console.error('FAILED: no *.test.mjs in ' + dir); process.exit(1); }
const failed = [];
for (const t of tests) {
  const r = spawnSync(process.execPath, [join(dir, t)], { encoding: 'utf8', env, timeout: 600000, maxBuffer: 1 << 26 });
  process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '');
  if (r.status !== 0) failed.push(t);
  else if (!/^OK:/m.test(r.stdout || '') && !/^(?:# |ℹ )pass [1-9]/m.test(r.stdout || '')) failed.push(t + ' (exit 0 but no "OK:" line and no node:test pass)');
}
if (failed.length) { console.error('FAILED: ' + failed.join(', ')); process.exit(1); }
console.log('OK: ' + tests.length + ' standing-orders check(s) passed');
