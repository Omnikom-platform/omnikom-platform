// Watched-fail for the department tools: a broken COPY of tools/departments with ONE rule removed, test/run.mjs against it
// (OMNIKOM_DEPT_TOOLS), the suite must go red. Pattern of tools/omnikom-cli/test/mutate.mjs: [name, file, exactText, replacement],
// applied with split/join, one child process per mutant with a timeout.
//   node tools/departments/test/mutate.mjs      exit 0 = every mutant caught
import { join, resolve, dirname } from 'node:path';
import { runRow, finish, pickRows } from './mutant-lib.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MUTANTS = [
  ['a required section is not required', 'check.mjs', 'for (const s of REQUIRED_SECTIONS) if (!c.sections.has(s)) problems.push(', 'for (const s of []) if (!c.sections.has(s)) problems.push('],
  ['two charters may own one path', 'check.mjs', 'if (ownersByPath.has(n) && ownersByPath.get(n) !== c.slug) problems.push(', 'if (false) problems.push('],
  ['a child path under another department is fine', 'check.mjs', "if (a !== b && ownerA !== ownerB && b.startsWith(a + '/')", "if (false"],
  ['the README table is not checked', 'check.mjs', 'for (const c of charters) if (!rows.includes(c.slug)) problems.push(', 'for (const c of []) if (!rows.includes(c.slug)) problems.push('],
  ['an unknown model passes', 'check.mjs', 'else if (!MODELS.includes(c.headModel)) problems.push(', 'else if (false) problems.push('],
  ['a head need not say whom it reports to', 'check.mjs', "if (!/reports? to (the owner|the head of operations)/i.test((c.sections.get('Head session') || '').replace(/\\s+/g, ' '))) problems.push(", 'if (false) problems.push('],
  ['builders need no haiku runner line', 'check.mjs', "if (!/haiku/i.test(c.sections.get('Builders') || '')) problems.push(", 'if (false) problems.push('],
  ['builders need no finding line', 'check.mjs', "if (!/finding/i.test(c.sections.get('Builders') || '')) problems.push(", 'if (false) problems.push('],
  ['an em dash passes', 'check.mjs', 'if (c.text.includes(String.fromCharCode(0x2014))) problems.push(', 'if (false) problems.push('],
  ['new-department does not refuse a path owned elsewhere', 'new-department.mjs', 'if (owner) { console.error(`refusing: ${p} is owned by ${owner.slug}`); process.exit(1); }', ''],
  ['new-department keeps a charter the check refused', 'new-department.mjs', '  unlinkSync(file);\n  writeFileSync(readmePath, readme, \'utf8\');\n', ''],
  ['new-department writes on --dry-run', 'new-department.mjs', "if (flags['dry-run']) { console.log(", "if (false) { console.log("],
];
const RUN = pickRows(MUTANTS);   // MUTANT_ONLY=<substring of a name>, MUTANT_SHARD=i/N
const tally = {};
for (const [name, file, find, repl] of RUN) {
  const v = runRow(TOOLS, { name, file, find, repl, suite: 'test/run.mjs', prefix: 'omnikom-dept-mut-', timeout: 180000 });
  tally[v.kind] = (tally[v.kind] || 0) + 1;
  console.log(v.line);
}
const own = finish(RUN.length, tally);
// the other mutant lists of this folder, each its own child process; one that does not exit 0 fails this run
let childFailed = 0;
// MUTANT_LISTS=0 skips them (the rows above alone); MUTANT_ONLY and MUTANT_SHARD reach them through the environment
for (const f of process.env.MUTANT_LISTS === '0' ? [] : ['context-load.mutants.mjs', 'start-builder.mutants.mjs', 'start-all.mutants.mjs', 'remove-worktree.mutants.mjs']) {
  const c = spawnSync(process.execPath, [join(TOOLS, 'test', f)], { encoding: 'utf8', timeout: 1800000, maxBuffer: 16 * 1024 * 1024, env: process.env });
  const lines = ((c.stdout || '') + (c.stderr || '')).trim().split(/\r?\n/);
  for (const l of lines) if (/^(SURVIVED|MISSING)/.test(l)) console.log(`  [${f}] ${l}`);
  console.log(`${f}: exit ${c.status}: ${lines[lines.length - 1]}`);
  if (c.status !== 0) childFailed++;
}
process.exit(own || childFailed ? 1 : 0);
