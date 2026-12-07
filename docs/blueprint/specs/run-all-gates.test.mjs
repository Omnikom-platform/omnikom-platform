// run-all-gates.mjs in parts (CI-DIET-GATES): GATE_PART=walls|guard|rest runs one part of the list; GATE_LIST=1 prints the gates a run would run and runs none.
//   node docs/blueprint/specs/run-all-gates.test.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url)), SCRIPT = process.env.RUN_ALL_GATES_SCRIPT || resolve(HERE, 'run-all-gates.mjs');
let bad = 0;
const check = (name, ok, got = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '   got: ' + String(got).slice(0, 300))); };
const src = readFileSync(SCRIPT, 'utf8');
if (!src.includes('GATE_LIST')) { check('run-all-gates.mjs has a GATE_LIST mode (a list run never runs a gate)', false, 'no GATE_LIST in the file; not spawning it, a run would start every gate'); process.exit(1); }
const list = part => { const e = { ...process.env, GATE_LIST: '1' }; delete e.GATE_PART; delete e.GATE_ONLY; if (part) e.GATE_PART = part; const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: e, timeout: 30000 }); return { status: r.status, out: r.stdout || '', err: r.stderr || '', rows: (r.stdout || '').split('\n').filter(l => l.startsWith('GATE ')).map(l => { const [, part, ...n] = l.split(' '); return { part, name: n.join(' ') }; }) }; };
const wholeAll = list(null), whole = { ...wholeAll, rows: wholeAll.rows.filter(r => r.name !== 'deno check') }, walls = list('walls'), guard = list('guard'), rest = list('rest');
const TAGS = ['walls', 'guard', 'rest', 'all'];
const DENO = 'function tests (Deno)';
const SKIP_DENO = true;   // a part never runs the Deno function tests: the functions job of ci.yml / full.yml runs them once
check('every gate row has exactly one part tag: walls, guard, rest, or all (only the leak check)', whole.status === 0 && whole.rows.length > 30 && whole.rows.every(r => TAGS.includes(r.part)) && whole.rows.filter(r => r.part === 'all').map(r => r.name).join() === 'no leaked browser or cluster', JSON.stringify(whole.rows.map(r => r.part)));
check('the leak check is the last row', whole.rows[whole.rows.length - 1].name === 'no leaked browser or cluster' && whole.rows[whole.rows.length - 1].part === 'all', JSON.stringify(whole.rows.slice(-2)));
const names = p => p.rows.filter(r => r.name !== 'deno check').map(r => r.name);
const own = (p, tag) => whole.rows.filter(r => r.part === tag || r.part === 'all').map(r => r.name).filter(n => !(p && SKIP_DENO && n === DENO));
check('walls = the walls row and the leak check; guard = the two guard rows and the leak check', names(walls).join('|') === own(true, 'walls').join('|') && names(walls).length === 2 && names(guard).join('|') === own(true, 'guard').join('|') && names(guard).length === 3, JSON.stringify({ w: names(walls), g: names(guard) }));
check('rest = every rest row in order, then the leak check, then the deno check', names(rest).join('|') === own(true, 'rest').join('|') && rest.rows[rest.rows.length - 1].name === 'deno check', JSON.stringify(names(rest).slice(-3)));
check('the walls part runs no rest row and no guard row', names(walls).every(n => whole.rows.find(r => r.name === n).part === 'walls' || n === 'no leaked browser or cluster'), JSON.stringify(names(walls)));
const union = new Set([...names(walls), ...names(guard), ...names(rest)]);
check('the union of the parts is the whole list, less the duplicate Deno run; no gate in two parts except the leak check', whole.rows.filter(r => !SKIP_DENO || r.name !== DENO).every(r => union.has(r.name)) && names(walls).concat(names(guard), names(rest)).filter(n => n !== 'no leaked browser or cluster').length === whole.rows.length - 1 - (SKIP_DENO ? 1 : 0) && union.size === whole.rows.length - (SKIP_DENO ? 1 : 0), 'union ' + union.size + ' of ' + whole.rows.length);
check('no GATE_PART = today\'s whole run: every row in file order, the function tests (Deno) gate kept, the deno check last', whole.rows.some(r => r.name === DENO) && wholeAll.rows[wholeAll.rows.length - 1].name === 'deno check' && whole.rows.length > names(rest).length, JSON.stringify(wholeAll.rows.slice(-3)));
if (SKIP_DENO) check('with a part, the function tests (Deno) gate is not run in any part (the functions job runs it)', [walls, guard, rest].every(p => !p.rows.some(r => r.name === DENO)), '');
const wrong = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { ...process.env, GATE_LIST: '1', GATE_PART: 'nope' }, timeout: 30000 });
check('an unknown GATE_PART exits 2 and names the parts', wrong.status === 2 && /walls, guard, rest/.test((wrong.stderr || '') + (wrong.stdout || '')), String(wrong.status) + (wrong.stderr || ''));
check('this test is a gate row of its own (rest)', whole.rows.some(r => r.name === 'gate parts' && r.part === 'rest'), '');
console.log(bad ? bad + ' check(s) failed' : 'all run-all-gates part checks passed');
// --mutants: each fault is made in a copy of run-all-gates.mjs beside it; this test, run on the copy, must go red (exit 1).
if (process.argv.includes('--mutants') && !process.env.RUN_ALL_GATES_SCRIPT) {
  const MUTANTS = [
    ['a gate row is in no part', "['database walls + mutants', 'supabase/tests/run-local.mjs', 'walls']", "['database walls + mutants', 'supabase/tests/run-local.mjs', 'nowhere']"],
    ['the gates parts keep the Deno run', " && !(PART && name === 'function tests (Deno)')", ''],
    ['the walls part also runs rest', "(!PART || part === PART || part === 'all')", "(!PART || part === PART || part === 'all' || (PART === 'walls' && part === 'rest'))"],
  ];
  let missed = 0;
  for (const [name, find, repl] of MUTANTS) {
    const copy = resolve(HERE, 'run-all-gates.mutant.tmp.mjs');
    const n = src.split(find).length - 1;
    if (n !== 1) { console.log('FAIL mutant "' + name + '": the find text is in the file ' + n + ' times, not once'); missed++; continue; }
    writeFileSync(copy, src.replace(find, () => repl));
    try {
      const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { encoding: 'utf8', env: { ...process.env, RUN_ALL_GATES_SCRIPT: copy }, timeout: 120000 });
      if (r.status === 1) console.log('caught  ' + name); else { missed++; console.log('SURVIVED  ' + name + ' (exit ' + r.status + ')'); }
    } finally { unlinkSync(copy); }
  }
  console.log(missed ? missed + ' mutant(s) not caught' : 'all ' + MUTANTS.length + ' run-all-gates mutants caught');
  if (missed) bad++;
}
process.exit(bad ? 1 : 0);
