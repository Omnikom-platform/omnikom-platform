// Unit test of supabase/tests/lib/red-lines.mjs: which lines of a caught database mutant's output name the red check. Plain node, no database.
//   node supabase/tests/red-lines.test.mjs        exit 0 = every check passes
// The mutants of run-local.mjs ('red-lines' kind) run this file against a broken copy of the module (RED_LINES_MODULE) and require it to fail.
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = process.env.RED_LINES_MODULE ? resolve(process.env.RED_LINES_MODULE) : join(HERE, 'lib', 'red-lines.mjs');
const { redLines } = await import(pathToFileURL(MODULE).href);

let total = 0, failed = 0;
const check = (name, ok, detail = '') => { total++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': ' + detail}`); if (!ok) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const P = 'psql:/tmp/tests.sql:5713: ';
const run = (lines, opt) => redLines(lines.join('\n') + '\n', opt);

// the pasted forms of a real run (TEST rows only; the path part is replaced)
const F1 = P + 'WARNING:  ERROR: T61d RED EXPECTED I-ANSWER entries: state is not on its list. GOT: I-ANSWER entries: A key is not on the list f';
const F2 = P + 'WARNING:  ERROR: T61g RED EXPECTED I-ANSWER answers: golive.day is a YYYY-MM-DD date, not after today. GOT: (no error)';
const F3 = P + 'ERROR:  T61: 2 of 13 lines are red';
const F4 = P + 'ERROR:  T61d a request sent with no state is open';
const F5 = P + 'ERROR:  relation "public.client_entries" does not exist';
const N1 = P + 'WARNING:  ERROR: T61a PASS';
const N2 = P + 'WARNING:  ERROR: T61 rows: 33 entries, 0 of 13 lines red';
const N3 = 'NOTICE:  T25 skipped: no cron table here';
const N4 = 'WARNING:  T22 timing: lead_list sort budget 50 ms';
const N5 = ['CONTEXT:  PL/pgSQL function inline_code_block line 4 at RAISE', 'LINE 3: raise exception \'EXPECTED % BUT IT SUCCEEDED: %\'', 'DETAIL:  ERROR: held in a detail', 'HINT:  ERROR: held in a hint'];

// (1) two planted reds, in order
{ const r = run(['x', F4, 'y', F5]); check('(1) two reds, both, in order', same(r.lines, [F4, F5]) && r.named === true && r.more === 0, JSON.stringify(r)); }
// (2) a PASS line then a real red
{ const r = run([N1, F4]); check('(2) the PASS line is not a red, the real red is', same(r.lines, [F4]), JSON.stringify(r)); }
// (3) none
{ const r = run(['plain', 'output']); check('(3) no red gives no lines', same(r.lines, []) && r.named === false && r.more === 0 && r.timedOut === false, JSON.stringify(r)); }
// (4) the cap
const many = n => Array.from({ length: n }, (_, i) => 'ERROR:  T' + (100 + i) + ' red number ' + i);
{ const l = many(20), r = run(l); check('(4) 20 reds give 12 lines, first first, 12th last, more 8', r.lines.length === 12 && r.lines[0] === l[0] && r.lines[11] === l[11] && r.more === 8, JSON.stringify(r)); }
{ const r = run(many(13)); check('(4b) 13 reds: more 1', r.lines.length === 12 && r.more === 1, JSON.stringify(r)); }
{ const r = run(many(12)); check('(4c) 12 reds: more 0', r.lines.length === 12 && r.more === 0, JSON.stringify(r)); }
{ const l = many(12); const r = run([l[0], ...l]); check('(4d) a red twice plus 11 others: 12 lines, more 0', r.lines.length === 12 && r.more === 0, JSON.stringify(r)); }
// (5) PASS inside a word is not a PASS verdict
{ const a = 'ERROR:  T14 bypass of the wall is open', b = 'ERROR:  T9 the password check is off', c = 'ERROR:  ALL TENANCY TESTS PASSED here';
  const r = run([a, b, c, 'WARNING:  ERROR: T61a PASS']); check('(5) bypass, password and PASSED are kept, the PASS verdict is not', same(r.lines, [a, b, c]), JSON.stringify(r)); }
// (6) the five red forms
[F1, F2, F3, F4, F5].forEach((f, i) => { const r = run(['before', f, 'after']); check('(6) red form ' + (i + 1) + ' is taken', same(r.lines, [f]), JSON.stringify(r)); });
// (7) the non-forms
[['i', N1], ['ii', N2], ['iii', N3], ['iv', N4], ['v', N5.join('\n')]].forEach(([k, v]) => { const r = run([v]); check('(7) non-form (' + k + ') is not taken', same(r.lines, []) && r.named === false, JSON.stringify(r)); });
// (7b) "10 of 13" is not "0 of 13"
{ const f = 'psql:/tmp/tests.sql:5743: WARNING:  ERROR: T61 rows: 33 entries, 10 of 13 lines red'; const r = run([f]); check('(7b) 10 of 13 lines red is taken', same(r.lines, [f]), JSON.stringify(r)); }
// (8) the timeout form
{ const r = redLines('(ETIMEDOUT)'); check('(8) a timeout is flagged, not a line', same(r.lines, []) && r.timedOut === true && r.named === false, JSON.stringify(r)); }
// (9) the last summary line counts a caught port mutant too (a run of only port rows said "0 caught")
{ const src = readFileSync(join(HERE, 'run-local.mjs'), 'utf8'); const at = src.indexOf('of portSel)'); const loop = at < 0 ? '' : src.slice(at, src.indexOf('\n    }\n', at));
  check('(9) a caught port mutant is counted in the summary', loop.includes('caughtN++'), at < 0 ? 'port loop not found' : 'no caughtN++ in the port loop'); }

console.log(`${total - failed} of ${total} checks passed`);
process.exit(failed ? 1 : 0);
