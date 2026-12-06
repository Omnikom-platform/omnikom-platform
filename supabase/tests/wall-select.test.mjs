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
process.exit(failed ? 1 : 0);
