// Tests of unit-mutants.mjs on a throwaway git repo with a fake test runner (no vitest). Plain: node apps/dashboard/tests/unit-mutants.test.mjs
// --mutants: the runner's own faults (a survivor counted as killed, a dirty file not refused, no restore, no final check, a missing target passing) must turn this test red.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = process.env.UNIT_MUTANTS_RUNNER || join(HERE, 'unit-mutants.mjs');
const SELF = fileURLToPath(import.meta.url);

if (process.argv.includes('--mutants')) {
  const src = readFileSync(join(HERE, 'unit-mutants.mjs'), 'utf8');
  const MUT = [
    ['a survivor counted as killed', "else if (res.code === 0) verdict = 'SURVIVED';", "else if (res.code === 0) verdict = 'KILLED';"],
    ['a dirty file not refused', 'if (dirty.length) die(2', 'if (false) die(2'],
    ['no restore in finally', 'writeFileSync(p, buf);\n    originals.delete(p);', 'originals.delete(p);'],
    ['no final clean-tree check', 'if (left.length) die(1', 'if (false) die(1'],
    ['a missing target passes', "if (n === 0) bad.push(", "if (false) bad.push("],
    ['an ambiguous target passes', "else if (n > 1) bad.push(", "else if (false) bad.push("],
    ['a wrong kill counted as killed', "r.expect.every(n => res.out.includes(n)) ? 'KILLED' : 'WRONGKILL'", "'KILLED'"],
  ];
  const tmp = mkdtempSync(join(tmpdir(), 'um-mut-'));
  let alive = 0;
  for (const [name, from, to] of MUT) {
    const hits = src.split(from).length - 1;
    if (hits !== 1) { console.log('BADTARGET ' + name + ': ' + hits + ' hits'); alive++; continue; }
    const copy = join(tmp, 'unit-mutants.mjs');
    writeFileSync(copy, src.replace(from, () => to));
    const r = spawnSync(process.execPath, [SELF], { env: { ...process.env, UNIT_MUTANTS_RUNNER: copy }, encoding: 'utf8', timeout: 240000 });
    console.log((r.status === 0 ? 'SURVIVED ' : 'KILLED ') + name);
    if (r.status === 0) alive++;
  }
  rmSync(tmp, { recursive: true, force: true });
  console.log(alive ? alive + ' test mutants survived' : 'OK all test mutants killed');
  process.exit(alive ? 1 : 0);
}

let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL ' + msg); } else console.log('ok   ' + msg); };
const tmp = mkdtempSync(join(tmpdir(), 'um-'));
const git = (...a) => { const r = spawnSync('git', ['-C', tmp, ...a], { encoding: 'utf8', timeout: 30000 }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout; };
const put = (rel, text) => { const p = join(tmp, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const get = rel => readFileSync(join(tmp, rel), 'utf8');
// the fake vitest: red with the expected name when a.js holds "v = 2"; green on "v = 3" (a survivor); hangs on "v = 4"; red with another name on "v = 6"; "v = 5" is red and also edits b.js
put('fake.mjs', [
  "import { readFileSync, writeFileSync } from 'node:fs';",
  "const a = readFileSync('src/a.js', 'utf8');",
  "if (a.includes('v = 2')) { console.log('FAIL a.test.js > expectsOne'); process.exit(1); }",
  "if (a.includes('v = 3')) process.exit(0);",
  "if (a.includes('v = 4')) setTimeout(() => {}, 600000);",
  "else if (a.includes('v = 6')) { console.log('FAIL a.test.js > somethingElse'); process.exit(1); }",
  "else if (a.includes('v = 5')) { writeFileSync('src/b.js', 'leaked\\n'); console.log('FAIL a.test.js > expectsOne'); process.exit(1); }",
  "else process.exit(0);",
].join('\n') + '\n');
put('apps/dashboard/fake.mjs', readFileSync(join(tmp, 'fake.mjs'), 'utf8'));
put('apps/dashboard/src/a.js', 'export const v = 1;\nexport const w = 1;\n');
put('apps/dashboard/src/b.js', 'export const b = 1;\n');
put('apps/dashboard/src/a.test.js', '// test\n');
const row = (name, to, extra = {}) => ({ name, file: 'apps/dashboard/src/a.js', from: 'v = 1', to, expect: ['expectsOne'], test: 'apps/dashboard/src/a.test.js', ...extra });
const rowsPath = join(tmp, 'rows.json');
const setRows = rows => writeFileSync(rowsPath, JSON.stringify(rows));
const run = (...a) => { const r = spawnSync(process.execPath, [RUNNER, '--root', tmp, '--rows', rowsPath, '--runner', join(tmp, 'apps/dashboard/fake.mjs'), ...a], { encoding: 'utf8', timeout: 120000 }); return { code: r.status, out: r.stdout + r.stderr }; };
git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'core.autocrlf', 'false');
git('add', '-A'); git('commit', '-qm', 'base');
const A0 = get('apps/dashboard/src/a.js'), B0 = get('apps/dashboard/src/b.js');

setRows([row('r1', 'v = 2')]);
let r = run();
ok(r.code === 0 && /KILLED r1/.test(r.out), 'a killed row exits 0: ' + r.out.trim().split('\n')[0]);
ok(get('apps/dashboard/src/a.js') === A0, 'the file is restored after a killed row');

setRows([row('r1', 'v = 2'), row('r2', 'v = 3')]);
r = run();
ok(r.code === 1 && /SURVIVED r2/.test(r.out) && /KILLED r1/.test(r.out), 'a survivor prints SURVIVED and its name, exit 1');
ok(get('apps/dashboard/src/a.js') === A0, 'the file is restored after a survivor');

setRows([row('r6', 'v = 6')]);
r = run();
ok(r.code === 1 && /WRONGKILL r6/.test(r.out), 'a red run on another test name is a wrong kill, exit 1');

// the kill row: vitest hangs and is killed by the runner; the file must come back
setRows([row('r4', 'v = 4')]);
r = run('--timeout', '2');
ok(r.code === 1 && /NOVERDICT r4/.test(r.out), 'a killed (timed out) vitest gives NOVERDICT, exit 1');
ok(get('apps/dashboard/src/a.js') === A0, 'the file is restored after a killed vitest');
ok(git('status', '--porcelain', '--', 'apps/dashboard/src').trim() === '', 'the tree is clean after a killed vitest');

// wall 1: a dirty row file is refused before any row runs
setRows([row('r1', 'v = 2')]);
writeFileSync(join(tmp, 'apps/dashboard/src/a.js'), A0 + '// my edit\n');
r = run();
ok(r.code === 2 && /REFUSED/.test(r.out) && !/KILLED/.test(r.out), 'a dirty row file is refused, exit 2, no row runs');
ok(get('apps/dashboard/src/a.js') === A0 + '// my edit\n', 'the refused file keeps the owner edit');
writeFileSync(join(tmp, 'apps/dashboard/src/a.js'), A0);

// wall 3: the tree is checked at the end and the leaked file is named
setRows([{ name: 'rb', file: 'apps/dashboard/src/b.js', from: 'b = 1', to: 'b = 2', expect: ['expectsOne'], test: 'apps/dashboard/src/a.test.js' }, row('r5', 'v = 5')]);
r = run();
ok(r.code === 1 && /DIRTY after the run: .*src\/b\.js/.test(r.out), 'a file left dirty is named, exit 1: ' + r.out.trim().split('\n').pop());
git('checkout', '--', 'apps/dashboard/src/b.js');

// options
setRows([row('r1', 'v = 2'), row('r2', 'v = 3'), row('r3', 'v = 2')]);
r = run('--list');
ok(r.code === 0 && r.out.trim() === 'r1\nr2\nr3', '--list prints the names');
r = run('--only', 'r1');
ok(r.code === 0 && /OK 1 rows/.test(r.out), '--only runs one row');
r = run('--only', 'nope');
ok(r.code === 2, '--only with an unknown name exits 2');
r = run('--shard', '1/2', '--list');
ok(r.out.trim() === 'r1\nr3', '--shard 1/2 takes rows 1 and 3');
r = run('--files', 'apps/dashboard/src/other.js');
ok(r.code === 0 && /^SKIP/.test(r.out), '--files with no row for it prints SKIP, exit 0');
r = run('--files', 'apps/dashboard/src/a.js', '--only', 'r1');
ok(r.code === 0 && /KILLED r1/.test(r.out), '--files with the row file runs the row');

// the target gate
setRows([row('t1', 'v = 2')]);
r = run('--targets');
ok(r.code === 0 && /OK 1/.test(r.out), '--targets passes when the text is found once');
setRows([row('t2', 'v = 2', { from: 'not there' })]);
r = run('--targets');
ok(r.code === 1 && /MISSING t2/.test(r.out), '--targets fails on a missing text');
setRows([row('t3', 'v = 2', { from: 'const' })]);
r = run('--targets');
ok(r.code === 1 && /AMBIGUOUS t3/.test(r.out), '--targets fails on a text found twice');
ok(get('apps/dashboard/src/a.js') === A0 && git('status', '--porcelain', '--', 'apps/dashboard/src').trim() === '', 'the target gate leaves the tree clean');

// an empty rows list is a valid state (the runner, the target gate and the full.yml entry must stay green on it)
setRows([]);
r = run();
ok(r.code === 0 && /^SKIP/.test(r.out), 'no rows: a run prints SKIP, exit 0: ' + r.out.trim());
r = run('--targets');
ok(r.code === 0 && /^SKIP/.test(r.out), 'no rows: the target gate prints SKIP, exit 0: ' + r.out.trim());
r = run('--list');
ok(r.code === 0 && r.out.trim() === '', 'no rows: --list prints nothing, exit 0');

// the shipped rows: AUDIT's m7 undoes the PARTS-LISTS-TRUTH fix (parts-view.ts line 66 holding WORDS.dataBoard); that fix is on no branch yet,
// so a shipped row named m7 would carry a guessed mutation and its "from" would vanish when the fix lands
const shipped = JSON.parse(readFileSync(join(HERE, 'unit-mutants.json'), 'utf8'));
ok(Array.isArray(shipped), 'the shipped rows file is a list');
ok(shipped.length >= 2, 'the shipped rows hold at least 2 real rows (' + shipped.length + ')');
ok(!shipped.some(x => /^m7\b/.test(x.name) && !x.from.includes('WORDS.dataBoard')), 'no shipped m7 row until its text holds WORDS.dataBoard (the fix is not on the tree)');

rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + ' checks failed' : 'all checks passed');
process.exit(fails ? 1 : 0);
