// Test of mutant-targets.mjs on temp trees. Run: node supabase/tests/mutant-targets.test.mjs
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkTargets } from './mutant-targets.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) failed++; };
const UP = '20261109000023_lead_type_status.sql';
const tree = (mutants, upgrade, port, mig, up, libText) => {
  const root = mkdtempSync(join(tmpdir(), 'omk-mt-'));
  const t = join(root, 'supabase', 'tests'); mkdirSync(join(t, 'lib'), { recursive: true }); mkdirSync(join(root, 'supabase', 'migrations'));
  copyFileSync(join(HERE, 'qualify.mjs'), join(t, 'qualify.mjs'));
  writeFileSync(join(t, 'lib', 'cluster-port.mjs'), libText);
  writeFileSync(join(t, 'run-local.mjs'), "const UP_FILE = '" + UP + "';\nconst MUTANTS = [\n" + mutants + "\n];\nconst UPGRADE_MUTANTS = [\n" + upgrade + "\n];\nconst PORT_MUTANTS = [\n" + port + "\n];\n// harness text HARNESSWORD\n");
  writeFileSync(join(root, 'supabase', 'migrations', '001_a.sql'), mig);
  writeFileSync(join(root, 'supabase', 'migrations', UP), up);
  return root;
};
const run = async (...a) => { const r = tree(...a); try { return await checkTargets(r); } finally { rmSync(r, { recursive: true, force: true }); } };

let r = await run("['a', 'wall one', 'x'],", "['u', 'upone', 'y'],", "['p', 'lib', 'libword', 'z'],\n['h', 'harness', 'HARNESSWORD', 'z'],", 'create wall one;', 'upone here', 'libword');
ok(r.total === 4 && r.misses.length === 0, 'every present target is found (' + r.total + ' rows)');
r = await run("['stale one', 'wall gone', 'x'],", '', '', 'create wall one;', 'x', '');
ok(r.misses.length === 1 && r.misses[0][1] === 'stale one', 'a stale migration target is named');
r = await run("['two', [['wall one', 'a'], ['wall two', 'b']], null],", '', '', 'create wall one;', 'x', '');
ok(r.misses.length === 1 && r.misses[0][2] === 'wall two', 'a row with two from texts misses on the second');
r = await run("['two', [['wall one', 'a'], ['wall two', 'b']], null],", '', '', 'create wall one; wall two', 'x', '');
ok(r.misses.length === 0, 'a row with two from texts passes when both are present');
r = await run('', "['u', 'upone', 'y'],", "['p', 'lib', 'libword', 'z'],\n['h', 'harness', 'NOPE', 'z'],", 'upone', 'x', '');
ok(r.misses.map(m => m[0]).join() === 'UPGRADE_MUTANTS,PORT_MUTANTS', 'the upgrade list reads only its own migration; a lib row reads the lib (a harness row always finds itself, as in the real run)');
// a mutant whose text sits in a function that a later migration replaces must reach the live definition (j2fam client_data, CI 47996021618)
const OLD = 'create function s.f(a int) returns int as $$\nbegin\n  check_one;\n  return 1;\nend $$;', NEW = 'create or replace function s.f(a int) returns int as $$\nbegin\n  check_one;\n  site := 1;\n  return 1;\nend $$;';
r = await run("['dead only', 'check_one;\\n  return 1;', 'x'],", '', '', OLD, NEW, '');
ok(r.misses.length === 1 && r.misses[0][1] === 'dead only' && /dead definition/.test(r.misses[0][0]), 'a text only in the replaced definition is a miss, named dead definition');
r = await run("['both', [['check_one;\\n  return 1;', 'x'], ['check_one;\\n  site := 1;', 'y']], null],", '', '', OLD, NEW, '');
ok(r.misses.length === 0, 'a row with one text in the dead and one in the live definition passes');
r = await run("['same text', 'check_one;', 'x'],", '', '', OLD, NEW, '');
ok(r.misses.length === 0, 'a text that sits in the old and the live definition passes');
r = await run("['no replace', 'check_one;\\n  return 1;', 'x'],", '', '', OLD, 'create function s.g(a int) returns int as $$ begin return 2; end $$;', '');
ok(r.misses.length === 0, 'a function no later migration replaces is live');
// a target that starts at a comment above a replaced definition and runs into its body is dead too (beta58 board, CI 48552860520)
const CMT = '-- two comment lines\n-- above the create line\n';
r = await run("['comment start', '-- above the create line\\ncreate function s.f(a int) returns int as $$\\nbegin\\n  check_one;', 'x'],", '', '', CMT + OLD, NEW, '');
ok(r.misses.length === 1 && r.misses[0][1] === 'comment start' && /dead definition/.test(r.misses[0][0]), 'A: a target from a comment into a replaced definition is named dead definition');
r = await run("['only comment', '-- above the create line', 'x'],", '', '', CMT + OLD, NEW, '');
ok(r.misses.length === 0, 'B1: a target wholly in comments stays live');
r = await run("['live def', '-- above the create line\\ncreate or replace function s.f(a int) returns int as $$\\nbegin\\n  check_one;', 'x'],", '', '', OLD, '-- above the create line\n' + NEW, '');
ok(r.misses.length === 0, 'B2: a target reaching into the live (last) definition stays live');
process.exit(failed ? 1 : 0);
