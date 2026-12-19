// Watched-fail for remove-worktree.mjs: a broken COPY of tools/departments with ONE rule removed, test/remove-worktree.test.mjs against it
// (OMNIKOM_DEPT_TOOLS); a mutant is caught only when the check it was written for goes red.
//   node tools/departments/test/remove-worktree.mutants.mjs      exit 0 = every mutant caught (MUTANT_ONLY=<substring> runs just those)
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const A = 'remove-worktree.mjs';
// [name, file, exact text, replacement, the check that must go red]
const MUTANTS = [
  ["a site-checks or .datapool below the top level is not found", A, "if (e.name === 'site-checks' || e.name === '.datapool') dataDirs.push(p); else walk(p);", "if (e.name === 'site-checks' || e.name === '.datapool') dataDirs.push(p);", "T-keep: an untracked site-checks"],
  ["a hit exits 0, so the caller goes on to delete", A, "Copy it out or into the store first.`); process.exit(3); }", "Copy it out or into the store first.`); process.exit(0); }", "T-keep: an untracked site-checks"],
  ["tracked files count as client data", A, "if (tracked.has(slash(relative(root, f)))) continue;", "", "T-tracked: tracked site-checks files only"],
  ["one try only on the empty folder", A, "export const TRIES = 6;", "export const TRIES = 1;", "(1a)"],
  ["decideExit gives 0 with the folder left", A, "return { code: 4,", "return { code: 0,", "(1c)"],
  ["still registered is never true", A, "const registered = existsSync(admin);", "const registered = false;", "(2) refusal"],
  ["the last-part link test removed", A, "lstatSync(root).isSymbolicLink()", "false", "(4) last part"],
  ["the link test also read on the parent", A, "lstatSync(root).isSymbolicLink()", "(lstatSync(root).isSymbolicLink() || lstatSync(resolve(root, '..')).isSymbolicLink())", "(3) a link in a parent"],
  ["the folder check after git's exit 0 removed", A, "const left = existsSync(root);", "const left = false;", "(9)"],
  ["the read pass skipped", A, "if (plan.blockers.length || plan.unreadable) {", "if (false) {", "(10)"],
  ["the link test in the walk removed", A, "if (st.isSymbolicLink()) { out.links.push(p); continue; }", "", "(11)"],
  ["(m1) leftover: the worktree-list check removed", A, "if (heldByGit(repo, root)) refuse(", "if (false) refuse(", "(r1)"],
  ["(m2) leftover: the ancestor check removed", A, "if (!merged(repo, branch)) refuse(", "if (false) refuse(", "(r2)"],
  ["(m3) leftover: the builders/ check removed", A, "if (!BUILDERS.test(slash(root))) refuse(", "if (false) refuse(", "(r3)"],
  ["(m4) leftover: the own-branch check removed", A, "if (bp.length !== 3 || bp[0] !== 'check' || !/^[a-z0-9-]+$/.test(bp[1]) || bp[2] !== basename(root)) refuse(", "if (false) refuse(", "(g1)"],
  ["readLeft: the try around readdir removed", A, "let names; try { names = readdir(dir); } catch (e) { out.unreadable = out.unreadable || { code: (e && e.code) || 'ERR', path: dir }; return; }", "const names = readdir(dir);", "(12a)"],
  ["leftEntries: the try around readdir removed", A, "try { return { entries: readdir(root), unreadable: null }; } catch (e) { return { entries: [], unreadable: { code: (e && e.code) || 'ERR', path: root } }; }", "return { entries: readdir(root), unreadable: null };", "(12c)"],
  ["--delete-branch uses -D, not -d", A, "const del = g(['branch', '-d', branch]);", "const del = g(['branch', '-D', branch]);", "T-remote-only"],
  ["--delete-branch skips the backup-gh/master ancestor check", A, "else if (g(['merge-base', '--is-ancestor', sha, 'backup-gh/master']).status !== 0)", "else if (false)", "T-local-only"],
  ["--delete-branch is always on", A, "const delBranch = args.includes('--delete-branch');", "const delBranch = true;", "T-default"],
];
let survived = 0, missing = 0;
const only = process.env.MUTANT_ONLY;
const RUN = MUTANTS.filter(m => !only || m[0].includes(only));
for (const [name, file, find, repl, expect] of RUN) {
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-rw-mut-'));
  try {
    cpSync(TOOLS, dir, { recursive: true });
    const p = join(dir, file);
    const t = readFileSync(p, 'utf8');
    const n = t.split(find).length - 1;
    if (n !== 1) { missing++; console.log(`MISSING  ${name} (target text found ${n} times in ${file})`); continue; }
    writeFileSync(p, t.split(find).join(repl), 'utf8');
    const r = spawnSync(process.execPath, [join(dir, 'test', 'remove-worktree.test.mjs')], { encoding: 'utf8', timeout: 300000, env: { ...process.env, OMNIKOM_DEPT_TOOLS: dir, OMNIKOM_REPO_ROOT: resolve(TOOLS, '..', '..') } });
    const red = ((r.stdout || '').match(/^FAIL .*$/gm) || []);
    const caught = r.status !== 0 && red.some(l => l.includes(expect));
    if (!caught) survived++;
    console.log(`${caught ? 'caught  ' : 'SURVIVED'} ${name.padEnd(52)} ${caught ? `(${red.length} red, incl. "${expect}")` : `(exit ${r.status}, ${red.length} red, "${expect}" not among them)`}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log(`\n${RUN.length} mutants, ${RUN.length - survived - missing} caught, ${survived} survived, ${missing} target text missing`);
process.exit(survived || missing ? 1 : 0);
