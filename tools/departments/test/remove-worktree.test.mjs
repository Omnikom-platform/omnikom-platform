// Tests for remove-worktree.mjs. Everything runs on a fixture git repo and a fixture worktree in a temp folder: no real worktree is touched.
//   node tools/departments/test/remove-worktree.test.mjs      exit 0 = every check passed.
// OMNIKOM_DEPT_TOOLS points at a copy of the tools (test/remove-worktree.mutants.mjs runs one broken copy at a time).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, symlinkSync, rmdirSync, unlinkSync, lstatSync, chmodSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.OMNIKOM_DEPT_TOOLS ? resolve(process.env.OMNIKOM_DEPT_TOOLS) : resolve(HERE, '..');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(-500)}`); };
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', timeout: 60000 });
const put = (root, rel, text = 'x') => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const run = (args) => { const r = spawnSync(process.execPath, [join(TOOLS, 'remove-worktree.mjs'), ...args], { encoding: 'utf8', timeout: 60000 }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };

const tmp = mkdtempSync(join(tmpdir(), 'rmwt-fixture-'));
let n = 0;
const links = [], children = [], restore = [];
// one fixture repo with tracked files, and a fresh worktree per case
const main = join(tmp, 'main');
mkdirSync(main);
git(main, 'init', '-q', '-b', 'master');
put(main, 'a.txt'); put(main, 'skills/pewp/site-checks/tracked.com/report.json', '{}');
put(main, '.gitignore', 'node_modules\ncollector/.datapool/\nskills/pewp/site-checks/*/untracked*\n');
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

  // ---- exit 2, the left folder, the real lock (talk Turns 4 and 5)
  const win = process.platform === 'win32';
  const skipped = (name, why) => console.log('skipped: ' + why + ' (' + name + ')');
  const mklink = (target, path) => { symlinkSync(target, path, win ? 'junction' : 'dir'); links.push(path); };
  const treeAt = (p, branch) => { mkdirSync(dirname(p), { recursive: true }); const g = git(main, 'worktree', 'add', '-q', '-b', branch, p); if (g.status !== 0) throw new Error(g.stderr); return p; };
  const modUrl = JSON.stringify(pathToFileURL(join(TOOLS, 'remove-worktree.mjs')).href);
  const child = (name, body, verify) => {
    const c = spawnSync(process.execPath, ['--input-type=module', '-e', 'const m = await import(' + modUrl + ');\n' + body], { encoding: 'utf8', timeout: 30000 });
    let j = null; try { j = JSON.parse(c.stdout); } catch {}
    if (c.status !== 0 || !j) { check(name, false, 'child exit ' + c.status + ': ' + (c.stderr || c.stdout).trim()); return; }
    check(name, verify(j), JSON.stringify(j));
  };
  const busyBody = 'const sl = []; const rmdir = () => { if (n++ < LIMIT) { const e = new Error("busy"); e.code = "EBUSY"; throw e; } };\n' +
    "console.log(JSON.stringify({ r: m.removeEmptyFolder('X', { rmdir, sleep: (ms) => sl.push(ms), log: () => {} }), sl }));";
  child('(1a) fake rmdir: EBUSY twice, then ok = gone after 3 tries, 2 sleeps of 2000', 'let n = 0;\n' + busyBody.replace('LIMIT', '2'), (j) => j.r.gone === true && j.r.tries === 3 && j.sl.join() === '2000,2000');
  child('(1b) fake rmdir: EBUSY always = not gone after 6 tries, 5 sleeps', 'let n = 0;\n' + busyBody.replace('LIMIT', '1000'), (j) => j.r.gone === false && j.r.tries === 6 && j.sl.length === 5);
  child('(1c) decideExit: gone = 0, folder left = 4 with the line, registered = 1, detached HEAD',
    "const b = { path: 'P', branch: 'b', sha: 's' }; console.log(JSON.stringify({ g: m.decideExit({ ...b, registered: false, gone: true, entries: [] }), f: m.decideExit({ ...b, registered: false, gone: false, entries: ['a', 'b', 'c', 'd'] }), r: m.decideExit({ ...b, registered: true, gone: false, entries: [], text: 'T' }), d: m.decideExit({ ...b, branch: 'HEAD', registered: false, gone: false, entries: [] }) }));",
    (j) => j.g.code === 0 && j.g.line === 'removed P' && j.f.code === 4 && j.f.line === 'unregistered, folder left: P (4 entries: a, b, c); branch b kept at s' && j.r.code === 1 && j.d.code === 4 && j.d.line.includes('detached at s'));

  child('(12a) readLeft: a readdir that throws EACCES = nothing thrown, the code and the path recorded, nothing to remove',
    "const { mkdtempSync, rmdirSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const root = mkdtempSync(join(tmpdir(), 'rmwt-rl-')); const readdir = () => { const e = new Error('denied'); e.code = 'EACCES'; throw e; }; const r = m.readLeft(root, { readdir }); rmdirSync(root); console.log(JSON.stringify({ r, root }));",
    (j) => j.r.unreadable && j.r.unreadable.code === 'EACCES' && j.r.unreadable.path === j.root && j.r.blockers.length === 0 && j.r.links.length === 0);
  child('(12c) leftEntries: a readdir that throws EACCES = nothing thrown, entries empty, the code and the path recorded',
    "const { mkdtempSync, rmdirSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path'); const root = mkdtempSync(join(tmpdir(), 'rmwt-le-')); const readdir = () => { const e = new Error('denied'); e.code = 'EACCES'; throw e; }; const r = m.leftEntries(root, { readdir }); rmdirSync(root); console.log(JSON.stringify({ r, root }));",
    (j) => j.r.entries.length === 0 && j.r.unreadable && j.r.unreadable.code === 'EACCES' && j.r.unreadable.path === j.root);
  child('(12b) decideExit: an unreadable folder = 4 with the line ending (unreadable: CODE at PATH)',
    "console.log(JSON.stringify({ u: m.decideExit({ path: 'P', branch: 'b', sha: 's', registered: false, gone: false, entries: [], unreadable: { code: 'EACCES', path: 'P/sub' } }) }));",
    (j) => j.u.code === 4 && j.u.line === 'unregistered, folder left: P (0 entries); branch b kept at s (unreadable: EACCES at P/sub)');

  // (2) refusal while registered, (3) a link in a PARENT part is not refused
  const realDir = join(tmp, 'real'); mkdirSync(realDir);
  const wu = treeAt(join(realDir, 'wt-u'), 'b-u'); put(wu, 'u.txt');
  const adminU = join(main, '.git', 'worktrees', 'wt-u');
  r = run([wu]);
  check('(2) refusal while registered: exit 1 with git text, u.txt and the admin dir stay', r.status === 1 && /contains modified or untracked files/.test(r.out) && existsSync(join(wu, 'u.txt')) && existsSync(adminU), r.out);
  mklink(realDir, join(tmp, 'linkparent'));
  r = run([join(tmp, 'linkparent', 'wt-u')]);
  check('(3) a link in a parent part is not refused: exit 1, same refusal, u.txt and the admin dir stay', r.status === 1 && /contains modified or untracked files/.test(r.out) && r.out.includes('linkparent') && existsSync(join(wu, 'u.txt')) && existsSync(adminU), r.out);

  // (4) the last part is a link
  const wc = treeAt(join(tmp, 'wt-c'), 'b-c'); put(wc, 'a.txt'); const lastlink = join(tmp, 'lastlink'); mklink(wc, lastlink);
  const lst = () => git(main, 'worktree', 'list', '--porcelain').stdout;
  const before = lst(); r = run([lastlink]);
  check('(4) last part is a link: exit 2 "the last part is a link", git never ran, target untouched', r.status === 2 && r.out.includes('not a linked worktree: ' + lastlink) && r.out.includes('the last part is a link') && lst() === before && existsSync(join(wc, 'a.txt')) && lstatSync(lastlink).isSymbolicLink(), r.out);

  // (5) not a linked worktree
  r = run([main]);
  check('(5a) the main checkout: exit 2 ".git is a folder"', r.status === 2 && r.out.includes('.git is a folder') && existsSync(join(main, 'a.txt')), r.out);
  const bad = join(tmp, 'badgit'); put(bad, '.git', 'junk');
  r = run([bad]);
  check('(5b) a .git file with no gitdir line: exit 2 "no gitdir line"', r.status === 2 && r.out.includes('no gitdir line'), r.out);

  // (6) Windows: a real lock. The "busy:" lines prove the hold was real.
  const spawnReady = (cmd, args, cwd) => new Promise((res, rej) => { const c = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }); c.exited = new Promise((x) => c.on('exit', x)); children.push(c); const t = setTimeout(() => rej(new Error('no ready from child')), 20000); c.stdout.once('data', () => { clearTimeout(t); res(c); }); });
  const holder = (ms) => ['-e', 'process.stdout.write("ready");setTimeout(function(){process.exit(0)},' + ms + ')'];
  const busyN = (o) => (o.match(/^busy: .*\(try \d of 6: EBUSY\)/gm) || []).length;
  if (win) {
    const wl = treeAt(join(tmp, 'wt-l'), 'b-l'); const sha = git(main, 'rev-parse', '--short', 'b-l').stdout.trim();
    const c1 = await spawnReady(process.execPath, holder(20000), wl);
    r = run([wl]);
    check('(6a) held past the bound: exit 4 with the line, 6 busy lines, admin dir gone, branch kept', r.status === 4 && busyN(r.out) === 6 && r.out.includes('unregistered, folder left: ' + wl + ' (0 entries); branch b-l kept at ' + sha) && !existsSync(join(main, '.git', 'worktrees', 'wt-l')) && git(main, 'branch', '--list', 'b-l').stdout.includes('b-l'), (busyN(r.out) === 0 ? 'the hold did not hold: ' : '') + r.out);
    c1.kill(); await c1.exited; try { rmdirSync(wl); } catch {}
    const wl2 = treeAt(join(tmp, 'wt-l2'), 'b-l2');
    await spawnReady(process.execPath, holder(3000), wl2);
    r = run([wl2]);
    check('(6b) released after 3 s: exit 0 removed, 1 or 2 busy lines, folder gone, branch kept', r.status === 0 && /removed /.test(r.out) && busyN(r.out) >= 1 && busyN(r.out) <= 2 && !existsSync(wl2) && git(main, 'branch', '--list', 'b-l2').stdout.includes('b-l2'), (busyN(r.out) === 0 ? 'the hold did not hold: ' : '') + r.out);
    skipped('(7a) (7b)', 'Linux only');
  } else {
    skipped('(6a) (6b)', 'Windows only');
    const ro = join(tmp, 'ro'); mkdirSync(ro); restore.push(ro);
    const wr = treeAt(join(ro, 'wt-r'), 'b-r'); chmodSync(ro, 0o555);
    r = run([wr]);
    check('(7a) read-only parent kept: exit 4 with the line, folder left', r.status === 4 && r.out.includes('unregistered, folder left: ' + wr) && existsSync(wr), r.out);
    chmodSync(ro, 0o755);
    const wr2 = treeAt(join(ro, 'wt-r2'), 'b-r2'); chmodSync(ro, 0o555);
    await spawnReady(process.execPath, ['-e', 'process.stdout.write("ready");setTimeout(function(){require("fs").chmodSync(' + JSON.stringify(ro) + ',0o755)},3000)'], tmp);
    r = run([wr2]);
    check('(7b) parent made writable 3 s after the tool starts: exit 0, folder gone, so the tool retried', r.status === 0 && !existsSync(wr2), r.out);
  }

  // (9) (11) the real form: an ignored link at apps/dashboard/node_modules to a folder outside; (10) the same with a real file left
  const linkedTree = (name, branch, outsideRel) => {
    const wt = treeAt(join(tmp, name), branch); const outside = join(tmp, 'outside-' + name);
    for (const f of outsideRel) put(outside, f);
    mkdirSync(join(wt, 'apps', 'dashboard'), { recursive: true }); mklink(outside, join(wt, 'apps', 'dashboard', 'node_modules'));
    return { wt, outside };
  };
  const j9 = linkedTree('wt-j', 'b-j', ['pkg/index.js']);
  r = run([j9.wt]);
  check('(9) ignored link three parts deep: exit 0 removed, folder gone, outside file stays, branch kept', r.status === 0 && /removed /.test(r.out) && !existsSync(j9.wt) && existsSync(join(j9.outside, 'pkg', 'index.js')) && git(main, 'branch', '--list', 'b-j').stdout.includes('b-j'), r.out + (existsSync(j9.wt) ? ' [folder left]' : ''));
  const j11 = linkedTree('wt-k', 'b-k', ['sub/deep/d.txt', 'f.txt']);
  r = run([j11.wt]);
  check('(11) the walk never enters a link: the outside folder, its sub-folder and files all stay', r.status === 0 && existsSync(join(j11.outside, 'sub', 'deep', 'd.txt')) && existsSync(join(j11.outside, 'f.txt')) && !existsSync(j11.wt), r.out);
  // (9b) (11b) the leftover path on Linux: git exits 0, yet a folder is left holding a link (what git does on Windows with an ignored link). A stand-in git runs the real git, then puts the link back.
  //   (on Linux real git removes an ignored link itself, so (9) and (11) never reach the folder check or the walk there)
  if (win) skipped('(9b) (11b)', 'Linux only: the stand-in git is a shell script');
  else {
    const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8', timeout: 10000 }).stdout.trim();
    const fake = join(tmp, 'fakebin'); mkdirSync(fake);
    writeFileSync(join(fake, 'git'), "#!/bin/sh\n'" + realGit + "' \"$@\"\nrc=$?\ncase \" $* \" in *' worktree remove '*) if [ -n \"$RW_FAKE_LEFT\" ]; then mkdir -p \"$RW_FAKE_LEFT/apps/dashboard\" && ln -s \"$RW_FAKE_OUTSIDE\" \"$RW_FAKE_LEFT/apps/dashboard/node_modules\"; fi;; esac\nexit $rc\n");
    chmodSync(join(fake, 'git'), 0o755);
    const standIn = (wt, outside) => { const e = spawnSync(process.execPath, [join(TOOLS, 'remove-worktree.mjs'), wt], { encoding: 'utf8', timeout: 60000, env: { ...process.env, PATH: fake + ':' + process.env.PATH, RW_FAKE_LEFT: wt, RW_FAKE_OUTSIDE: outside } }); return { status: e.status, out: (e.stdout || '') + (e.stderr || '') }; };
    const wb = treeAt(join(tmp, 'wt-q'), 'b-q'); const outQ = join(tmp, 'outside-wt-q'); put(outQ, 'pkg/index.js');
    r = standIn(wb, outQ);
    check('(9b) git exits 0 but the folder is back with an ignored link in it: the folder is read again, the link goes, exit 0 removed, folder gone, outside file stays', r.status === 0 && /removed /.test(r.out) && !existsSync(wb) && existsSync(join(outQ, 'pkg', 'index.js')), r.out + (existsSync(wb) ? ' [folder left]' : ''));
    const wn = treeAt(join(tmp, 'wt-s'), 'b-s'); const outS = join(tmp, 'outside-wt-s'); put(outS, 'sub/deep/d.txt'); put(outS, 'f.txt');
    r = standIn(wn, outS);
    check('(11b) the walk of that folder lists the link, never enters it: exit 0, the outside folder, its sub-folder and files all stay', r.status === 0 && !existsSync(wn) && existsSync(join(outS, 'sub', 'deep', 'd.txt')) && existsSync(join(outS, 'f.txt')), r.out);
  }
  const j10 = linkedTree('wt-m', 'b-m', ['pkg/index.js']);
  const realF = join(j10.wt, 'apps', 'node_modules', 'real.txt'); put(j10.wt, 'apps/node_modules/real.txt');
  if (win) await spawnReady('powershell', ['-NoProfile', '-Command', "$f=[IO.File]::Open('" + realF + "','Open','ReadWrite','None'); [Console]::Out.Write('ready'); Start-Sleep -Seconds 120"], tmp);
  else { chmodSync(join(j10.wt, 'apps', 'node_modules'), 0o555); restore.push(join(j10.wt, 'apps', 'node_modules')); }
  r = run([j10.wt]);
  let linkThere = false; try { linkThere = lstatSync(join(j10.wt, 'apps', 'dashboard', 'node_modules')).isSymbolicLink(); } catch {}
  check('(10) a link and one real file left: exit 4 naming the file, the file and the outside folder stay (on Windows the link stays too: on Linux git itself removes an ignored link before it meets the file)', r.status === 4 && r.out.includes('real.txt') && (linkThere || !win) && existsSync(realF) && existsSync(join(j10.outside, 'pkg', 'index.js')), r.out);

  // ---- --leftover (WORKTREE-LEFTOVER): a folder a failed removal left behind; acts only under departments/NAME/builders/
  const bare = join(tmp, 'remote.git'); git(tmp, 'init', '-q', '--bare', bare);
  git(main, 'remote', 'add', 'backup-gh', bare); git(main, 'push', '-q', 'backup-gh', 'master'); git(main, 'fetch', '-q', 'backup-gh');
  git(main, 'branch', 'lm');
  const ahead = git(main, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'unmerged').stdout.trim(); git(main, 'branch', 'lu', ahead);
  const leftDir = (slug) => { const p = join(tmp, 'departments', 'dx', 'builders', slug); mkdirSync(p, { recursive: true }); return p; };
  const lf = (p, branch, ...more) => { if (branch === 'lm') { branch = 'check/dx/' + basename(p); git(main, 'branch', branch, 'lm'); } return run(['--leftover', p, '--branch', branch, '--repo', main, ...more]); }; // 'lm' = the merged branch under this folder's own name
  const wReg = treeAt(join(tmp, 'departments', 'dx', 'builders', 'reg'), 'check/dx/reg');
  r = lf(wReg, 'check/dx/reg');
  check('(r1) --leftover on a path git worktree list holds is refused, exit 2, nothing removed', r.status === 2 && /REFUSED: .* is a registered worktree/.test(r.out) && existsSync(wReg) && existsSync(join(main, '.git', 'worktrees', 'reg')), r.out);
  let p = leftDir('unmerged'); git(main, 'branch', 'check/dx/unmerged', ahead);
  r = lf(p, 'check/dx/unmerged');
  check('(r2) --leftover with a branch whose tip is not an ancestor of backup-gh/master is refused, exit 2, nothing removed', r.status === 2 && /REFUSED: branch check\/dx\/unmerged is not merged into backup-gh\/master/.test(r.out) && existsSync(p), r.out);
  p = join(tmp, 'elsewhere', 'x'); mkdirSync(p, { recursive: true });
  r = lf(p, 'lm');
  check('(r3) --leftover on a path not under departments/NAME/builders/ is refused, exit 2, nothing removed', r.status === 2 && /REFUSED: .* is not under departments\/NAME\/builders\//.test(r.out) && existsSync(p), r.out);
  p = leftDir('data'); put(p, 'skills/pewp/site-checks/x.com/run1.json', 'data');
  r = lf(p, 'lm');
  check('(r4) a leftover holding untracked client run data is refused, exit 3, KEEP line, file stays', r.status === 3 && /KEEP .*site-checks[\\/]x\.com .*MB/.test(r.out) && existsSync(join(p, 'skills/pewp/site-checks/x.com/run1.json')), r.out);
  p = leftDir('dry');
  r = lf(p, 'lm', '--dry-run');
  check('(r6a) --leftover --dry-run on a merged, unheld folder: exit 0 "DRY RUN", folder stays', r.status === 0 && /DRY RUN/.test(r.out) && existsSync(p), r.out);
  p = leftDir('ok'); const outsideL = join(tmp, 'outside-leftover'); put(outsideL, 'keep.txt'); mklink(outsideL, join(p, 'node_modules')); mkdirSync(join(p, 'empty', 'deeper'), { recursive: true });
  r = lf(p, 'lm');
  check('(r6) a merged, unheld leftover with a link and empty folders is removed, exit 0; the link target stays', r.status === 0 && /removed /.test(r.out) && !existsSync(p) && existsSync(join(outsideL, 'keep.txt')), r.out);
  p = leftDir('gone'); rmdirSync(p);
  r = lf(p, 'lm');
  check('(r6b) a folder that is already gone: exit 0 "already gone"', r.status === 0 && /already gone/.test(r.out), r.out);
  // ---- --leftover --orphan (WORKTREE-ORPHAN): a builders/ entry with no branch (logs, outputs, scratch); deleted file by file only when no repo lists it, it holds no .git, no client run data and no browser profile
  const oc = (p, ...more) => run(['--leftover', p, '--orphan', '--repo', main, ...more]);
  p = leftDir('o1'); const outsideO = join(tmp, 'outside-orphan'); put(outsideO, 'keep.txt'); mklink(outsideO, join(p, 'lnk'));
  put(p, 'log.txt'); put(p, 'a/b/c/d/e/f/g/h/i/j/deep.json', '{}'); put(p, 'run/result.json', '{}');
  r = oc(p);
  check('(o1) an orphan entry with files 10 deep and a link: removed, exit 0; the link target stays', r.status === 0 && /removed /.test(r.out) && !existsSync(p) && existsSync(join(outsideO, 'keep.txt')), r.out);
  p = leftDir('o2'); put(p, 'x/site-checks/x.com/run1.json', 'data');
  r = oc(p);
  check('(o2) an orphan entry holding client run data: exit 3, KEEP line, the file stays', r.status === 3 && /KEEP .*site-checks[\\/]x\.com/.test(r.out) && existsSync(join(p, 'x/site-checks/x.com/run1.json')), r.out);
  p = leftDir('o3'); put(p, 'sub/.git', 'gitdir: nowhere'); put(p, 'sub/f.txt');
  r = oc(p);
  check('(o3) an orphan entry holding a .git at depth: refused, exit 2, nothing removed', r.status === 2 && /REFUSED: .*\.git/.test(r.out) && existsSync(join(p, 'sub/f.txt')), r.out);
  p = leftDir('o4'); const wIn = treeAt(join(p, 'inner'), 'check/dx/inner'); put(p, 'note.txt');
  r = oc(p);
  check('(o4) an orphan entry with a registered worktree inside it: refused, exit 2, nothing removed', r.status === 2 && /REFUSED: .*registered worktree/.test(r.out) && existsSync(join(p, 'note.txt')) && existsSync(wIn), r.out);
  p = join(tmp, 'elsewhere', 'o5'); put(p, 'f.txt');
  r = oc(p);
  check('(o5) --orphan on a path not under departments/NAME/builders/ is refused, exit 2, nothing removed', r.status === 2 && /REFUSED: .* is not under departments\/NAME\/builders\//.test(r.out) && existsSync(join(p, 'f.txt')), r.out);
  p = join(tmp, 'departments', 'dx', 'builders', 'o6.log'); put(join(tmp, 'departments', 'dx', 'builders'), 'o6.log', 'log');
  r = oc(p);
  check('(o6) a lone file under builders/: removed, exit 0', r.status === 0 && /removed /.test(r.out) && !existsSync(p), r.out);
  p = leftDir('o7'); put(p, 'profiles/p1/Local State', '{}'); put(p, 'profiles/p1/Default/Prefs', '{}');
  r = oc(p);
  check('(o7) an orphan entry holding a browser profile (Local State): exit 3, nothing removed', r.status === 3 && /browser profile/.test(r.out) && existsSync(join(p, 'profiles/p1/Local State')), r.out);
  p = leftDir('o8'); put(p, 'f.txt');
  r = oc(p, '--dry-run');
  check('(o8) --orphan --dry-run: exit 0 "DRY RUN", the entry stays', r.status === 0 && /DRY RUN/.test(r.out) && existsSync(join(p, 'f.txt')), r.out);
  p = leftDir('o9'); put(p, 'f.txt'); const notRepo = join(tmp, 'not-a-repo'); mkdirSync(notRepo, { recursive: true });
  r = oc(p, '--repo', notRepo);
  check('(o9) every --repo is read: a second repo whose worktree list cannot be read refuses, exit 2, nothing removed', r.status === 2 && /REFUSED/.test(r.out) && existsSync(join(p, 'f.txt')), r.out);
  // ---- WORKTREE-BRANCH-GUARD: --branch must be check/<dept>/<folder name>, compared as text (split on "/"), never as a pattern
  const guard = (id, slug, branch, wantRefused) => {
    git(main, 'branch', branch, 'lm');
    const q = leftDir(slug); const x = lf(q, branch);
    const refused = x.status === 2 && /REFUSED: branch .* is not this folder's branch; expected check\/<dept>\/.*nothing removed/.test(x.out) && x.out.includes('check/<dept>/' + slug) && existsSync(q);
    if (wantRefused) check(id, refused, x.out);
    else check(id, x.status === 0 && /removed /.test(x.out) && !existsSync(q), x.out);
  };
  guard('(g1) --branch master (merged) on a leftover is refused, exit 2, the line names check/<dept>/<folder>, folder stays', 'g1', 'master', true);
  guard('(g2) check/platform/OTHER for folder g2 is refused', 'g2', 'check/platform/other', true);
  guard('(g3) feature/g3 for folder g3 is refused', 'g3', 'feature/g3', true);
  guard('(g4) check/platform/g4 for folder g4 on a merged branch still removes the empty folder', 'g4', 'check/platform/g4', false);
  guard('(g5) folder a.b with branch check/x/aXb is refused: the compare is literal, not a pattern', 'a.b', 'check/x/aXb', true);
  child('(r5a) default retry limit is 120000 ms', "console.log(JSON.stringify({ l: m.LEFTOVER_LIMIT_MS }));", (j) => j.l === 120000);
  const retryBody = 'let n = 0, t = 0; const rmdir = () => { if (n++ < LIMIT) { const e = new Error("x"); e.code = CODE; throw e; } };\n' +
    "console.log(JSON.stringify({ r: m.removeWithRetry('X', { rmdir, sleep: (ms) => { t += ms; }, now: () => t, limitMs: 10000, waitMs: 2000, log: () => {} }), t }));";
  child('(r5b) removeWithRetry: EBUSY always = not gone, stops at the 10 s limit with the code', retryBody.replace('LIMIT', '1000').replace('CODE', '"EBUSY"'), (j) => j.r.gone === false && j.r.code === 'EBUSY' && j.r.tries >= 5 && j.t <= 10000);
  child('(r5c) removeWithRetry: EPERM twice, then ok = gone', retryBody.replace('LIMIT', '2').replace('CODE', '"EPERM"'), (j) => j.r.gone === true && j.r.tries === 3);
  child('(r5d) removeWithRetry: EACCES is not retried', retryBody.replace('LIMIT', '1000').replace('CODE', '"EACCES"'), (j) => j.r.gone === false && j.r.tries === 1 && j.r.code === 'EACCES');
  if (win) {
    p = leftDir('held'); const hc = await spawnReady(process.execPath, ['-e', 'process.stdout.write("ready");setTimeout(function(){process.exit(0)},60000)', p], p);
    r = lf(p, 'lm', '--limit-ms', '4000', '--wait-ms', '500');
    check('(r5) a folder held open: retried, then exit 4 with a line naming the folder, the holder pid and image, "matched by command line"', r.status === 4 && r.out.includes('left: ' + p) && r.out.includes('holder pid ' + hc.pid + ' node.exe (matched by command line)') && (r.out.match(/^busy: /gm) || []).length >= 2 && existsSync(p), (busyN(r.out) === 0 ? 'the hold did not hold: ' : '') + r.out);
    hc.kill(); await hc.exited; try { rmdirSync(p); } catch {}
    p = leftDir('held2'); const hc2 = await spawnReady(process.execPath, holder(60000), p);
    r = lf(p, 'lm', '--limit-ms', '3000', '--wait-ms', '500');
    check('(r5e) a folder held by a process that cannot be found: exit 4, "holder unknown"', r.status === 4 && r.out.includes('left: ' + p) && r.out.includes('holder unknown'), r.out);
    hc2.kill(); await hc2.exited; try { rmdirSync(p); } catch {}
  } else skipped('(r5) (r5e)', 'Windows only');
  // ---- --archived <tag>: remove a worktree AND delete its branch when the branch tip is archive-tagged (local + backup-gh), merged or not
  const arch = (name, { files = {}, tag = true } = {}) => {
    const wta = tree(); const bn = 'b' + n; put(wta, name + '.txt'); git(wta, 'add', '-A'); git(wta, 'commit', '-q', '-m', name);
    const sha = git(wta, 'rev-parse', 'HEAD').stdout.trim();
    return { wta, bn, sha, tag: 'archive/' + name };
  };
  const tagAt = (c, { local = true, remote = true, at = c.sha, annotated = false, name = c.tag } = {}) => {
    if (local) git(main, ...(annotated ? ['tag', '-a', '-m', 'archived', name, at] : ['tag', name, at]));
    if (remote) git(main, 'push', '-q', 'backup-gh', 'refs/tags/' + name + ':refs/tags/' + name);
  };
  const aRun = (c, ...more) => run([c.wta, '--archived', c.tag, ...more]);
  const kept = (c) => existsSync(c.wta) && branches().includes(c.bn);
  let ac = arch('a1'); tagAt(ac);
  r = aRun(ac);
  check('T-arch-ok: tag local + on backup-gh at the tip, branch NOT merged: worktree removed, branch deleted, the line names the tag', r.status === 0 && !existsSync(ac.wta) && !branches().includes(ac.bn) && r.out.includes('DELETED branch ' + ac.bn + ' (archived, tag archive/a1'), r.out + branches());
  ac = arch('a2'); tagAt(ac, { annotated: true });
  r = run(['--archived', ac.tag, ac.wta]); // the tag before the path: the tag is not taken for the path
  check('T-arch-annotated: an annotated tag is peeled to its commit, local and remote: removed, branch deleted', r.status === 0 && !existsSync(ac.wta) && !branches().includes(ac.bn), r.out);
  ac = arch('a3'); tagAt(ac, { remote: false });
  r = aRun(ac);
  check('T-arch-local-only: a tag that exists only locally is refused, exit 2, worktree and branch stay', r.status === 2 && /REFUSED: tag archive\/a3 is not on backup-gh/.test(r.out) && kept(ac), r.out);
  ac = arch('a4'); tagAt(ac, { local: false });
  r = aRun(ac);
  check('T-arch-remote-only: a tag that exists only on backup-gh is refused, exit 2, worktree and branch stay', r.status === 2 && /REFUSED: tag archive\/a4 does not exist locally/.test(r.out) && kept(ac), r.out);
  ac = arch('a5'); tagAt(ac, { at: git(main, 'rev-parse', 'master').stdout.trim() });
  r = aRun(ac);
  check('T-arch-other-sha: a tag (local and remote) at another commit than the tip is refused, exit 2, worktree and branch stay', r.status === 2 && /REFUSED: tag archive\/a5 is at /.test(r.out) && kept(ac), r.out);
  ac = arch('a6'); tagAt(ac); git(main, 'tag', '-f', ac.tag, git(main, 'rev-parse', 'master').stdout.trim()); // local moved off the tip... the remote keeps the tip
  r = aRun(ac);
  check('T-arch-local-moved: local tag at another commit (remote at the tip) is refused', r.status === 2 && kept(ac), r.out);
  ac = arch('a7'); tagAt(ac); git(main, 'push', '-q', '-f', 'backup-gh', git(main, 'rev-parse', 'master').stdout.trim() + ':refs/tags/' + ac.tag);
  r = aRun(ac);
  check('T-arch-remote-other-sha: the tag on backup-gh at another commit (local at the tip) is refused, exit 2, worktree and branch stay', r.status === 2 && /REFUSED: tag archive\/a7 on backup-gh is at /.test(r.out) && kept(ac), r.out);
  ac = arch('a8'); ac.tag = 'keep/a8'; tagAt(ac);
  r = aRun(ac);
  check('T-arch-name: a tag whose name does not start with archive/ is refused, exit 2, worktree and branch stay', r.status === 2 && /REFUSED: tag keep\/a8 is not an archive\/ tag name/.test(r.out) && kept(ac), r.out);
  ac = arch('a9'); tagAt(ac); put(ac.wta, 'scratch/notes.txt', 'not in the tag');
  r = aRun(ac);
  check('T-arch-untracked: an untracked non-client file without --drop-untracked is refused, exit 2, named with its size, file and branch stay', r.status === 2 && /UNTRACKED scratch\/notes\.txt 14 bytes/.test(r.out) && /REFUSED: 1 untracked file/.test(r.out) && kept(ac) && existsSync(join(ac.wta, 'scratch/notes.txt')), r.out);
  r = aRun(ac, '--drop-untracked', '--dry-run');
  check('T-arch-dry: --drop-untracked --dry-run removes and deletes nothing', r.status === 0 && /DRY RUN/.test(r.out) && kept(ac) && existsSync(join(ac.wta, 'scratch/notes.txt')), r.out);
  r = aRun(ac, '--drop-untracked');
  check('T-arch-drop: with --drop-untracked the untracked file goes, the worktree is removed, the branch deleted, the line names how many were dropped', r.status === 0 && !existsSync(ac.wta) && !branches().includes(ac.bn) && /DELETED branch .*1 untracked file\(s\) dropped/.test(r.out), r.out);
  ac = arch('a10'); tagAt(ac); put(ac.wta, 'skills/pewp/site-checks/x.com/run1.json', 'data');
  r = aRun(ac, '--drop-untracked');
  check('T-arch-client-data: untracked site-checks data is still exit 3 with --drop-untracked, KEEP line, nothing removed', r.status === 3 && /KEEP .*site-checks[\\/]x\.com/.test(r.out) && kept(ac) && existsSync(join(ac.wta, 'skills/pewp/site-checks/x.com/run1.json')), r.out);
  ac = arch('a11'); tagAt(ac); put(ac.wta, 'a.txt', 'changed after the tag');
  r = aRun(ac, '--drop-untracked');
  check('T-arch-modified: a modified tracked file (its content is not in the tag) is refused even with --drop-untracked, exit 2, named, file stays', r.status === 2 && /REFUSED: 1 tracked change\(s\) the tag does not hold: a\.txt/.test(r.out) && kept(ac) && readFileSync(join(ac.wta, 'a.txt'), 'utf8') === 'changed after the tag', r.out);
  ac = arch('a12'); tagAt(ac);
  r = run([ac.wta, '--drop-untracked']);
  check('T-arch-drop-alone: --drop-untracked without --archived is a usage error, exit 2, nothing removed', r.status === 2 && kept(ac), r.out);
  r = run([ac.wta, '--archived']);
  check('T-arch-no-tag: --archived without a tag is a usage error, exit 2, nothing removed', r.status === 2 && kept(ac), r.out);
  // ---- --archived <tag> --branch <name>: a branch no worktree holds is deleted when its tip is archive-tagged (local + backup-gh); no path
  const bRun = (c, ...more) => run(['--archived', c.tag, '--branch', c.bn, '--repo', main, ...more]);
  const freed = (c) => { git(c.wta, 'checkout', '-q', '--detach'); git(main, 'worktree', 'remove', '--force', c.wta); }; // the branch stays, no worktree holds it
  const bKept = (c) => branches().includes(c.bn);
  let bc = arch('c1'); tagAt(bc); freed(bc);
  r = bRun(bc, '--dry-run');
  check('T-archbr-dry: --dry-run names the branch and the tag and deletes nothing', r.status === 0 && /DRY RUN: would delete branch b\d+ \(archived, tag archive\/c1\)/.test(r.out) && bKept(bc), r.out);
  r = bRun(bc);
  check('T-archbr-ok: a branch no worktree holds, tag local + on backup-gh at its tip, NOT merged: branch deleted, the line names the tag', r.status === 0 && !bKept(bc) && r.out.includes('DELETED branch ' + bc.bn + ' (archived, tag archive/c1)'), r.out + branches());
  bc = arch('c2'); tagAt(bc, { remote: false }); freed(bc);
  r = bRun(bc);
  check('T-archbr-local-only: a tag only local is refused, exit 2, branch stays', r.status === 2 && /REFUSED: tag archive\/c2 is not on backup-gh/.test(r.out) && bKept(bc), r.out);
  bc = arch('c3'); tagAt(bc, { at: git(main, 'rev-parse', 'master').stdout.trim() }); freed(bc);
  r = bRun(bc);
  check('T-archbr-other-sha: a tag at another commit than the tip is refused, exit 2, branch stays', r.status === 2 && /REFUSED: tag archive\/c3 is at /.test(r.out) && bKept(bc), r.out);
  bc = arch('c4'); bc.tag = 'keep/c4'; tagAt(bc); freed(bc);
  r = bRun(bc);
  check('T-archbr-name: a tag not starting with archive/ is refused, exit 2, branch stays', r.status === 2 && /REFUSED: tag keep\/c4 is not an archive\/ tag name/.test(r.out) && bKept(bc), r.out);
  bc = arch('c5'); tagAt(bc);
  r = bRun(bc);
  check('T-archbr-held: a branch checked out in a worktree is refused naming the worktree, exit 2, branch and worktree stay', r.status === 2 && /REFUSED: branch b\d+ is checked out in the worktree /.test(r.out) && r.out.includes(basename(bc.wta)) && kept(bc), r.out);
  bc = arch('c6'); tagAt(bc); freed(bc);
  r = run(['--archived', bc.tag, '--branch', 'nosuch-branch', '--repo', main]);
  check('T-archbr-missing: a branch that does not exist is refused, exit 2, other branches stay', r.status === 2 && /REFUSED: branch nosuch-branch has no tip/.test(r.out) && bKept(bc), r.out);
} finally {
  for (const c of children) { try { if (c.exitCode === null) c.kill(); await c.exited; } catch {} }
  for (const p of restore) { try { chmodSync(p, 0o755); } catch {} }
  for (const l of links) { try { if (process.platform === 'win32') rmdirSync(l); else unlinkSync(l); } catch {} }
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  check('the temp folder is gone after the test', !existsSync(tmp), tmp);
}
console.log(failed ? `FAILED: ${failed} of ${total}` : `OK: ${total} of ${total} checks passed`);
process.exit(failed ? 1 : 0);
