// Tests for remove-worktree.mjs. Everything runs on a fixture git repo and a fixture worktree in a temp folder: no real worktree is touched.
//   node tools/departments/test/remove-worktree.test.mjs      exit 0 = every check passed.
// OMNIKOM_DEPT_TOOLS points at a copy of the tools (test/remove-worktree.mutants.mjs runs one broken copy at a time).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.OMNIKOM_DEPT_TOOLS ? resolve(process.env.OMNIKOM_DEPT_TOOLS) : resolve(HERE, '..');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(-500)}`); };
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', timeout: 60000 });
const put = (root, rel, text = 'x') => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const run = (args) => { const r = spawnSync(process.execPath, [join(TOOLS, 'remove-worktree.mjs'), ...args], { encoding: 'utf8', timeout: 60000 }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };

const tmp = mkdtempSync(join(tmpdir(), 'rmwt-fixture-'));
let n = 0;
// one fixture repo with tracked files, and a fresh worktree per case
const main = join(tmp, 'main');
mkdirSync(main);
git(main, 'init', '-q', '-b', 'master');
put(main, 'a.txt'); put(main, 'skills/pewp/site-checks/tracked.com/report.json', '{}');
put(main, '.gitignore', 'node_modules/\ncollector/.datapool/\nskills/pewp/site-checks/*/untracked*\n');
git(main, 'add', '-A'); git(main, 'commit', '-q', '-m', 'init');
const tree = () => { const p = join(tmp, 'wt' + (++n)); const r = git(main, 'worktree', 'add', '-q', '-b', 'b' + n, p); if (r.status !== 0) throw new Error(r.stderr); return p; };
try {
  let w = tree();
  put(w, 'skills/pewp/site-checks/x.com/run1.json', 'data');
  let r = run([w]);
  check('T-keep: an untracked site-checks host folder is refused, exit 3, printed with size and date, folder still there', r.status === 3 && /KEEP .*site-checks[\\/]x\.com .*MB/.test(r.out) && /\d{4}-\d\d-\d\d/.test(r.out) && existsSync(join(w, 'skills/pewp/site-checks/x.com/run1.json')) && existsSync(w), r.out);

  w = tree();
  put(w, 'collector/src/.datapool/pool.bin', 'data');
  r = run([w]);
  check('T-pool: a .datapool at depth is refused, exit 3', r.status === 3 && /KEEP .*\.datapool/.test(r.out) && existsSync(join(w, 'collector/src/.datapool/pool.bin')), r.out);

  w = tree();
  put(w, 'skills/pewp/site-checks/tracked.com/report.json', '{"changed":1}');
  r = run([w]);
  check('T-tracked: tracked site-checks files only are not a hit', !/KEEP/.test(r.out) && r.status !== 3, r.out);
  git(w, 'checkout', '-q', '--', '.');
  r = run([w]);
  check('T-tracked: a worktree with only tracked site-checks files is removed, exit 0', r.status === 0 && !existsSync(w), r.out);

  w = tree();
  put(w, 'node_modules/p/index.js');
  r = run([w]);
  check('T-clean: no data: removed and pruned, exit 0', r.status === 0 && !existsSync(w) && !git(main, 'worktree', 'list').stdout.includes(w.replace(/\\/g, '/')), r.out);

  // --delete-branch: the branch goes only when its sha is in backup-gh/master, and only by git branch -d
  const remote = (sha) => git(main, 'update-ref', 'refs/remotes/backup-gh/master', sha);
  const branches = () => git(main, 'branch', '--list').stdout;
  const withCommit = () => { const wt = tree(); const bn = 'b' + n; put(wt, 'f' + n + '.txt'); git(wt, 'add', '-A'); git(wt, 'commit', '-q', '-m', 'c' + n); return { wt, bn, sha: git(wt, 'rev-parse', 'HEAD').stdout.trim() }; };
  let c = withCommit();
  git(main, 'merge', '-q', '--ff-only', c.bn); remote(c.sha);
  r = run([c.wt, '--delete-branch']);
  check('T-merged: a branch whose sha is in backup-gh/master is deleted, DELETED branch printed', r.status === 0 && /DELETED branch b\d+/.test(r.out) && !branches().includes(c.bn) && !existsSync(c.wt), r.out + branches());
  c = withCommit();
  r = run([c.wt, '--delete-branch']);
  check('T-unmerged: a commit not in backup-gh/master keeps the branch, KEPT branch <name>: not in backup-gh/master', r.status === 0 && r.out.includes('KEPT branch ' + c.bn + ': not in backup-gh/master') && branches().includes(c.bn) && !existsSync(c.wt), r.out);
  c = withCommit();
  git(main, 'merge', '-q', '--ff-only', c.bn);
  r = run([c.wt, '--delete-branch']);
  check('T-local-only: merged in local master but not in backup-gh/master is kept', r.status === 0 && r.out.includes('KEPT branch ' + c.bn + ': not in backup-gh/master') && branches().includes(c.bn), r.out);
  c = withCommit(); remote(c.sha);
  r = run([c.wt, '--delete-branch']);
  check('T-remote-only: in backup-gh/master but not merged into local master: git branch -d refuses, the branch is kept (never -D)', r.status === 0 && r.out.includes('KEPT branch ' + c.bn) && branches().includes(c.bn), r.out);
  c = withCommit();
  git(main, 'merge', '-q', '--ff-only', c.bn); remote(c.sha);
  r = run([c.wt]);
  check('T-default: no flag keeps the branch, as before', r.status === 0 && !/DELETED|KEPT/.test(r.out) && branches().includes(c.bn) && !existsSync(c.wt), r.out);

  w = tree();
  r = run([w, '--dry-run']);
  check('T-dry: --dry-run on a clean worktree removes nothing', r.status === 0 && existsSync(w) && /DRY RUN/.test(r.out), r.out);
  put(w, 'collector/.datapool/p.bin', 'data');
  r = run([w, '--dry-run']);
  check('T-dry: --dry-run still lists a hit and exits 3', r.status === 3 && /KEEP/.test(r.out) && existsSync(w), r.out);

  r = run([join(tmp, 'nowhere')]);
  check('a path that is no worktree is a usage error (exit 2)', r.status === 2, r.out);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `FAILED: ${failed} of ${total}` : `OK: ${total} of ${total} checks passed`);
process.exit(failed ? 1 : 0);
