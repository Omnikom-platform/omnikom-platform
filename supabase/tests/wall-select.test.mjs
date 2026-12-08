// Unit test of lib/wall-select.mjs: which wall mutants a changed migration reaches, and a pool that never runs more than N at once.
//   node supabase/tests/wall-select.test.mjs
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wallsForChanged, pool } from './lib/wall-select.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, ok, seen = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  (seen: ${String(seen).slice(0, 200)})`}`); };

const files = { 'm/1.sql': 'create table a(); -- wall one here', 'm/2.sql': 'create table b(); -- wall two here; second text' };
const read = p => files[p] ?? '';
const M = [['one', 'wall one here', 'x'], ['two', 'wall two here', 'y'], ['layered', [['nowhere text', ''], ['second text', 'z']]], ['none', 'in no file', 'w']];
const names = l => l.map(m => m[0]).join(',');

check('a mutant whose text is in the changed file is picked, one whose text is elsewhere is not', names(wallsForChanged(M, ['m/1.sql'], read)) === 'one', names(wallsForChanged(M, ['m/1.sql'], read)));
check('a layered mutant is picked by any one of its texts', names(wallsForChanged(M, ['m/2.sql'], read)) === 'two,layered', names(wallsForChanged(M, ['m/2.sql'], read)));
check('two changed files pick the union, in list order', names(wallsForChanged(M, ['m/2.sql', 'm/1.sql'], read)) === 'one,two,layered', names(wallsForChanged(M, ['m/2.sql', 'm/1.sql'], read)));
check('a file with no wall text picks none', wallsForChanged(M, ['m/9.sql'], read).length === 0);

const sleep = ms => new Promise(r => setTimeout(r, ms));
let live = 0, peak = 0;
const out = await pool([30, 5, 20, 1, 10], 2, async (ms, i) => { live++; peak = Math.max(peak, live); await sleep(ms); live--; return i; });
check('pool with jobs 2 never runs more than 2 at once and does use 2', peak === 2, peak);
check('pool returns results in input order', out.join(',') === '0,1,2,3,4', out.join(','));
let live1 = 0, peak1 = 0;
await pool([1, 2, 3], 1, async () => { live1++; peak1 = Math.max(peak1, live1); await sleep(3); live1--; });
check('pool with jobs 1 runs one at a time', peak1 === 1, peak1);

const rl = readFileSync(join(HERE, 'run-local.mjs'), 'utf8');
check('run-local.mjs takes --changed-migration and --jobs and runs its mutants through pool and wallsForChanged', /--changed-migration/.test(rl) && /--jobs/.test(rl) && /pool\(/.test(rl) && /wallsForChanged\(/.test(rl));
check('run-local.mjs says the one quiet pass in words', rl.includes('database walls: no wall mutant for the changed migrations'));
const fa = rl.slice(rl.indexOf('const freshA'), rl.indexOf('\n};', rl.indexOf('const freshA')));
check('freshA does not write cron-stub.sql (the real run writes it once, before the pool)', fa.length > 50 && !/writeFileSync\([^)]*cron-stub/.test(fa), fa.slice(0, 120));
check('the none-ran check is skipped only under the quiet pass and --no-mutants', /const none = \(QUIET_PASS \|\| NO_MUTANTS\) \? null : noneRanProblem\(ran, ONLY\)/.test(rl) && /const QUIET_PASS = CHANGED\.length && !NO_MUTANTS && !wallSel\.length && !upSel\.length/.test(rl));
check('the port mutants do not run under --changed-migration', /const portSel = \(NO_MUTANTS \|\| CHANGED\.length\) \? \[\]/.test(rl));
const tn = readFileSync(join(HERE, 'tenancy.test.sql'), 'utf8'), sh = readFileSync(join(HERE, 'local-shim.sql'), 'utf8');
check('tenancy.test.sql still creates t32_writer and t33_purger itself (it also runs with no shim: staging, restore drill, omnikom apply)', ['t32_writer', 't33_purger'].every(r => new RegExp("execute 'create role " + r + "'").test(tn)));
// TRAIN-1 fix 8: run-local never ends with a bare process.exit (Node drops output still queued on a pipe, and CI lost the summary of the database walls twice)
check('run-local.mjs has no bare process.exit (it ends through exitAfterFlush, which lets stdout and stderr drain first)', !/process\.exit\(/.test(rl) && /import \{ exitAfterFlush \} from '\.\/lib\/flush-exit\.mjs'/.test(rl) && /exitAfterFlush\(failed \? 1 : 0\)/.test(rl), (rl.match(/process\.exit\([^)]*\)/g) || []).join(' '));
check('run-local.mjs counts a failure in ONE place (fail), which prints a RED line on stderr at once', (rl.match(/failed\+\+/g) || []).length === 1 && /console\.error\(`RED \$\{msg\}`\)/.test(rl), String((rl.match(/failed\+\+/g) || []).length));
check('run-local.mjs prints a RED line when a pool worker dies, then lets the crash through', /pool worker died/.test(rl) && /catch \(e\) \{ red\(/.test(rl));
{
  const { spawn } = await import('node:child_process');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const d = mkdtempSync(join(tmpdir(), 'omk-flush-'));
  const script = join(d, 'child.mjs');
  writeFileSync(script, `import { exitAfterFlush } from ${JSON.stringify(pathToFileURL(join(HERE, 'lib', 'flush-exit.mjs')).href)};
process.stdout.write('o'.repeat(4000000) + '\\nEND-OUT\\n');
process.stderr.write('e'.repeat(1000000) + '\\nEND-ERR\\n');
await exitAfterFlush(3);
`);
  const got = await new Promise(res => {
    const c = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'pipe'] });
    let o = 0, e = 0, ot = '', et = '';
    c.stdout.pause(); c.stderr.pause();   // a slow reader: the child's writes queue, as on a CI runner
    c.stdout.on('data', b => { o += b.length; ot = (ot + b.toString('latin1')).slice(-12); });
    c.stderr.on('data', b => { e += b.length; et = (et + b.toString('latin1')).slice(-12); });
    c.on('close', code => res({ code, o, e, ot, et }));
    setTimeout(() => { c.stdout.resume(); c.stderr.resume(); }, 500);
  });
  rmSync(d, { recursive: true, force: true });
  check('exitAfterFlush: 4 MB on stdout and 1 MB on stderr, then exit 3: every byte arrives and the code is kept', got.code === 3 && got.o === 4000009 && got.e === 1000009 && got.ot.endsWith('END-OUT\n') && got.et.endsWith('END-ERR\n'), JSON.stringify(got));
}

process.exitCode = failed ? 1 : 0;
