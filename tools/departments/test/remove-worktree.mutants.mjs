// Watched-fail for remove-worktree.mjs: a broken COPY of tools/departments with ONE rule removed, test/remove-worktree.test.mjs against it
// (OMNIKOM_DEPT_TOOLS); a mutant is caught only when the check it was written for goes red.
//   node tools/departments/test/remove-worktree.mutants.mjs      exit 0 = every mutant caught (MUTANT_ONLY=<substring> runs just those)
import { resolve, dirname } from 'node:path';
import { runRow, finish, pickRows } from './mutant-lib.mjs';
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
  ["the folder check after git's exit 0 removed", A, "const left = existsSync(root);", "const left = false;", "(9b)"],
  ["the read pass skipped", A, "if (plan.blockers.length || plan.unreadable) {", "if (false) {", "(10)"],
  ["the link test in the walk removed", A, "if (st.isSymbolicLink()) { out.links.push(p); continue; }\n      if (st.isDirectory()) { if (depth + 1", "if (st.isDirectory()) { if (depth + 1", "(11b)"],
  ["(m1) leftover: the worktree-list check removed", A, "if (heldByGit(repo, root)) refuse(", "if (false) refuse(", "(r1)"],
  ["(m2) leftover: the ancestor check removed", A, "if (!merged(repo, branch)) refuse(", "if (false) refuse(", "(r2)"],
  ["(m3) leftover: the builders/ check removed", A, "if (!BUILDERS.test(slash(root))) refuse(root + ' is not under departments/NAME/builders/');\n  let st = null; try { st = lstatSync(root); } catch { /* gone */ }\n  if (!st) { console.log('already gone: ' + root); process.exit(0); }\n  if (st.isSymbolicLink() || !st.isDirectory())", "let st = null; try { st = lstatSync(root); } catch { /* gone */ }\n  if (!st) { console.log('already gone: ' + root); process.exit(0); }\n  if (st.isSymbolicLink() || !st.isDirectory())", "(r3)"],
  ["(m4) leftover: the own-branch check removed", A, "if (bp.length !== 3 || bp[0] !== 'check' || !/^[a-z0-9-]+$/.test(bp[1]) || bp[2] !== basename(root)) refuse(", "if (false) refuse(", "(g1)"],
  ["(m5) orphan: the client-data check removed", A, "if (groups.size) { console.log('REFUSED: ' + groups.size + ' place(s) hold untracked client run data; nothing removed. Copy it out or into the store first.'); process.exit(3); }\n  if (all.profiles.length)", "if (all.profiles.length)", "(o2)"],
  ["(m6) orphan: the .git check removed", A, "if (all.gits.length) refuse(", "if (false) refuse(", "(o3)"],
  ["(m7) orphan: worktrees inside the entry not looked for", A, "(norm(l.slice(9)) === n || norm(l.slice(9)).startsWith(n + '/'))", "norm(l.slice(9)) === n", "(o4)"],
  ["(m8) orphan: the builders/ check removed", A, "if (!BUILDERS.test(slash(root))) refuse(root + ' is not under departments/NAME/builders/');\n  let st = null; try { st = lstatSync(root); } catch { /* gone */ }\n  if (!st) { console.log('already gone: ' + root); process.exit(0); }\n  if (st.isSymbolicLink()) refuse(root + ' is a link');", "let st = null; try { st = lstatSync(root); } catch { /* gone */ }\n  if (!st) { console.log('already gone: ' + root); process.exit(0); }\n  if (st.isSymbolicLink()) refuse(root + ' is a link');", "(o5)"],
  ["(m9) orphan: the profile check removed", A, "if (all.profiles.length) {", "if (false) {", "(o7)"],
  ["(m10) orphan: only the first --repo is read", A, "const repos = args.flatMap((a, i) => (a === '--repo' && args[i + 1] ? [resolve(args[i + 1])] : []));", "const repos = [opt('--repo')].filter(Boolean).map((x) => resolve(x));", "(o9)"],
  ["(m11) orphan: --dry-run ignored", A, "if (args.includes('--dry-run')) { console.log('DRY RUN: no client data, no profile", "if (false) { console.log('DRY RUN: no client data, no profile", "(o8)"],
  ["readLeft: the try around readdir removed", A, "let names; try { names = readdir(dir); } catch (e) { out.unreadable = out.unreadable || { code: (e && e.code) || 'ERR', path: dir }; return; }", "const names = readdir(dir);", "(12a)"],
  ["leftEntries: the try around readdir removed", A, "try { return { entries: readdir(root), unreadable: null }; } catch (e) { return { entries: [], unreadable: { code: (e && e.code) || 'ERR', path: root } }; }", "return { entries: readdir(root), unreadable: null };", "(12c)"],
  ["--delete-branch uses -D, not -d", A, "const del = g(['branch', '-d', branch]);", "const del = g(['branch', '-D', branch]);", "T-remote-only"],
  ["--delete-branch skips the backup-gh/master ancestor check", A, "else if (g(['merge-base', '--is-ancestor', sha, 'backup-gh/master']).status !== 0)", "else if (false)", "T-local-only"],
  ["--delete-branch is always on", A, "const delBranch = args.includes('--delete-branch');", "const delBranch = true;", "T-default"],
  ["--archived: the tag is not required on backup-gh (remote tip taken as the local one)", A, "const remote = refs.get('refs/tags/' + tag + '^{}') || refs.get('refs/tags/' + tag);", "const remote = tip;", "T-arch-local-only"],
  ["--archived: a tag missing locally is not refused", A, "if (!local) return { why: 'tag ' + tag + ' does not exist locally' };", "", "T-arch-remote-only"],
  ["--archived: the local tag may sit at another commit than the tip", A, "if (local !== tip) return", "if (false) return", "T-arch-other-sha"],
  ["--archived: the tag on backup-gh may sit at another commit than the tip", A, "if (remote !== tip) return", "if (false) return", "T-arch-remote-other-sha"],
  ["--archived: the local tag is not peeled to its commit", A, "'refs/tags/' + tag + '^{commit}'", "'refs/tags/' + tag", "T-arch-annotated"],
  ["--archived: the remote tag is not peeled (^{} line ignored)", A, "refs.get('refs/tags/' + tag + '^{}') || refs.get('refs/tags/' + tag);", "refs.get('refs/tags/' + tag);", "T-arch-annotated"],
  ["--archived: the tag name need not start with archive/", A, "if (!TAG_OK.test(tag) || tag.includes('..')) return", "if (false) return", "T-arch-name"],
  ["--archived: the tag value is taken for the worktree path", A, "&& args[i - 1] !== '--archived');", ");", "T-arch-annotated"],
  ["--archived: untracked files are dropped without --drop-untracked", A, "if (!dropUntracked) refuse2(", "if (false) refuse2(", "T-arch-untracked"],
  ["--archived: the untracked files are not deleted by us", A, "for (const u of dropped) unlinkSync(join(root, u.rel));", "", "T-arch-drop"],
  ["--archived: a modified tracked file is not refused", A, "if (ch.tracked.length) refuse2(", "if (false) refuse2(", "T-arch-modified"],
  ["--archived: client run data is not looked for", A, "const groups = scanKeep(root, tracked);", "const groups = archived ? new Map() : scanKeep(root, tracked);", "T-arch-client-data"],
  ["--archived: --drop-untracked alone is accepted", A, "if (dropUntracked && ai < 0) usage();", "", "T-arch-drop-alone"],
  ["--archived: the branch is not deleted", A, "if (archived && d.code === 0) deleteArchivedBranch(", "if (false) deleteArchivedBranch(", "T-arch-ok"],
  ["--archived --branch: the tag is not required on backup-gh (remote tip taken as the local one)", A, "const remote = refs.get('refs/tags/' + tag + '^{}') || refs.get('refs/tags/' + tag);", "const remote = tip;", "T-archbr-local-only"],
  ["--archived --branch: the tag may sit at another commit than the tip", A, "if (local !== tip) return", "if (false) return", "T-archbr-other-sha"],
  ["--archived --branch: the tag name need not start with archive/", A, "if (!TAG_OK.test(tag) || tag.includes('..')) return", "if (false) return", "T-archbr-name"],
  ["--archived --branch: a branch held by a worktree is deleted anyway", A, "else if (l === 'branch refs/heads/' + branch) refuse(", "else if (false) refuse(", "T-archbr-held"],
  ["--archived --branch: a missing branch is not refused", A, "if (!tip) return { why: 'branch ' + branch + ' has no tip' };", "", "T-archbr-missing"],
  ["--archived --branch: --dry-run deletes", A, "if (args.includes('--dry-run')) { console.log('DRY RUN: would delete branch '", "if (false) { console.log('DRY RUN: would delete branch '", "T-archbr-dry"],
  ["--archived --branch: the branch is not deleted", A, "process.exit(deleteArchivedBranch(common, branch, t.sha, tag, 0) ? 0 : 2);", "process.exit(0);", "T-archbr-ok"],
  ["--archived: the branch goes by -d, not -D (an unmerged branch is kept)", A, "const del = g(['branch', '-D', branch]);", "const del = g(['branch', '-d', branch]);", "T-arch-ok"],
];
const RUN = pickRows(MUTANTS);   // MUTANT_ONLY=<substring of a name>, MUTANT_SHARD=i/N
const tally = {};
for (const [name, file, find, repl, expect] of RUN) {
  const v = runRow(TOOLS, { name, file, find, repl, expect, suite: 'test/remove-worktree.test.mjs', prefix: 'omnikom-rw-mut-', timeout: 300000 });
  tally[v.kind] = (tally[v.kind] || 0) + 1;
  console.log(v.line);
}
process.exit(finish(RUN.length, tally));
