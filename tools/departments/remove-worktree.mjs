// The one sanctioned way to remove a builder worktree (owner M406: removal must not delete client run data).
//   node tools/departments/remove-worktree.mjs <path> [--dry-run] [--delete-branch]
// --delete-branch: after the removal the worktree's branch goes only when its sha is in backup-gh/master, by git branch -d (never -D); else KEPT branch <name>.
// Lists every untracked file under a directory named site-checks (grouped by host folder) or .datapool, at any depth, and prints
//   KEEP <path> <size MB> <newest file date>
// Any hit: exit 3 REFUSED, nothing removed. No hit: git worktree remove (never --force), then prune, exit 0. Exit 2 = usage.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const delBranch = args.includes('--delete-branch');
const target = args.find((a) => !a.startsWith('--'));
const git = (cwd, a) => spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
if (!target || !existsSync(join(resolve(target), '.git'))) { console.error('usage: remove-worktree.mjs <worktree path> [--dry-run] [--delete-branch]  (the path must be a git worktree)'); process.exit(2); }
const root = resolve(target);
const slash = (p) => p.split(sep).join('/');

const tracked = new Set(git(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean));
const dataDirs = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name === '.git' || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.name === 'site-checks' || e.name === '.datapool') dataDirs.push(p); else walk(p);
  }
};
walk(root);

const files = (dir, out = []) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out); else out.push(p);
  }
  return out;
};
// a group is the directory whose untracked files are one unit: each host folder of site-checks, or the .datapool itself
const groups = new Map();
for (const d of dataDirs) {
  const isChecks = d.endsWith('site-checks');
  for (const f of files(d)) {
    if (tracked.has(slash(relative(root, f)))) continue;
    const key = isChecks ? join(d, slash(relative(d, f)).split('/')[0]) : d;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
}
for (const [key, fs] of groups) {
  let bytes = 0, newest = 0;
  for (const f of fs) { const s = statSync(f); bytes += s.size; newest = Math.max(newest, s.mtimeMs); }
  console.log(`KEEP ${key} ${(bytes / 1048576).toFixed(2)} MB ${new Date(newest).toISOString().slice(0, 10)}`);
}
if (groups.size) { console.log(`REFUSED: ${groups.size} place(s) hold untracked client run data; nothing removed. Copy it out or into the store first.`); process.exit(3); }
if (dry) { console.log('DRY RUN: no client data found; would remove ' + root); process.exit(0); }
const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).stdout.trim();
const branch = delBranch ? git(root, ['symbolic-ref', '--short', '-q', 'HEAD']).stdout.trim() : '';
const rm = git(resolve(common, '..'), ['--git-dir=' + common, 'worktree', 'remove', root]);
if (rm.status !== 0) { console.error('git worktree remove failed (no --force): ' + (rm.stderr || rm.stdout).trim()); process.exit(1); }
git(resolve(common, '..'), ['--git-dir=' + common, 'worktree', 'prune']);
console.log('removed ' + root);
if (delBranch) {
  // the branch goes only when its sha is in backup-gh/master, and then by git branch -d (never -D)
  const g = (a) => git(resolve(common, '..'), ['--git-dir=' + common, ...a]);
  const sha = branch ? g(['rev-parse', '--verify', '-q', 'refs/heads/' + branch]).stdout.trim() : '';
  if (!branch || !sha) console.log('KEPT branch: the worktree was on no branch');
  else if (g(['merge-base', '--is-ancestor', sha, 'backup-gh/master']).status !== 0) console.log('KEPT branch ' + branch + ': not in backup-gh/master');
  else {
    const del = g(['branch', '-d', branch]);
    if (del.status === 0) console.log('DELETED branch ' + branch);
    else console.log('KEPT branch ' + branch + ': git branch -d refused: ' + (del.stderr || del.stdout).trim().split('\n')[0]);
  }
}
