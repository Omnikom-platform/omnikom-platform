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
process.exit(failed ? 1 : 0);
