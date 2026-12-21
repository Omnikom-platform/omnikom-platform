// The one sanctioned way to remove a builder worktree (owner M406: removal must not delete client run data).
//   node tools/departments/remove-worktree.mjs <path> [--dry-run] [--delete-branch]
//   node tools/departments/remove-worktree.mjs <path> --archived archive/<name> [--drop-untracked] [--dry-run]
// --delete-branch: after the removal the worktree's branch goes only when its sha is in backup-gh/master, by git branch -d (never -D); else KEPT branch <name>.
// --archived <tag>: the route for a branch that is archived but NOT merged. Allowed only when the tag name starts with archive/, refs/tags/<tag> exists
//   locally AND on backup-gh (git ls-remote --tags backup-gh), and both peel (^{commit}) to exactly the branch tip; else exit 2, nothing removed.
//   The tag holds the commits only: a modified, staged or deleted TRACKED file is refused (exit 2, named; its content is not in the tag), never forced.
//   Other untracked files are not in the tag either: they are listed by name and size and refused (exit 2) unless --drop-untracked is given; then each
//   is deleted by us (never a git force) and the line names how many. Untracked client run data (site-checks, .datapool) is still exit 3.
//   After the removal the branch goes by git branch -D, only in this mode, and the line names the tag: DELETED branch <name> (archived, tag <tag>).
//   --drop-untracked without --archived is a usage error (exit 2). --archived replaces --delete-branch.
//   node tools/departments/remove-worktree.mjs --archived archive/<name> --branch <name> [--repo DIR] [--dry-run]   (no path)
//     A local branch that NO worktree holds: git branch -D, only when the tag passes the same checks as above (archive/ name, local AND on backup-gh,
//     both peel to exactly the branch tip) and the branch is not checked out in any worktree of the repo (git worktree list --porcelain; refused, naming it).
//     Branch missing, tag missing, a tag at another sha or not archive/, or a held branch: exit 2, nothing deleted. The line names the tag:
//     DELETED branch <name> (archived, tag <tag>). A remote branch is never touched. --repo defaults to the current folder. Combines with no path or --drop-untracked.
// Lists every untracked file under a directory named site-checks (grouped by host folder) or .datapool, at any depth, and prints
//   KEEP <path> <size MB> <newest file date>
// Exit codes:
//   0  removed: git worktree remove (never forced) took the folder, or the folder it left behind was cleared; prune ran.
//   1  git refused and the tree is still registered (its text is printed); nothing was changed.
//   2  usage, or the path is not a linked worktree: a .git folder, a .git file with no gitdir line, or the last part is a link.
//   3  REFUSED: untracked client run data found (KEEP lines); nothing removed.
//   --leftover PATH --branch NAME [--dry-run] [--repo DIR] [--limit-ms N] [--wait-ms N]: clears ONE folder a failed removal left behind (exit 4 above).
//     PATH must be departments/NAME/builders/SLUG, not held by git worktree list, and NAME's tip must be an ancestor of backup-gh/master; else REFUSED, exit 2,
//     nothing removed. Client run data: exit 3 as in the normal mode. Removal is retried on EBUSY/EPERM/ENOTEMPTY up to 120 s; never a kill, never a force.
//     Still held: exit 4, "left: PATH ...; holder pid N image (matched by command line)" (a process whose command line names the folder) or "holder unknown".
//   --leftover PATH --orphan [--repo DIR ...] [--dry-run]: deletes ONE builders/ entry no branch owns, file by file; see orphanMain for the refusals.
//   4  git unregistered the tree but the folder is left (a real file, a part we cannot read, or Windows holds it): branch and sha named, nothing deleted by us
//      but links and empty folders. Nothing is deleted in bulk; a link is removed by itself, never its target.
import { readdirSync, statSync, existsSync, lstatSync, readFileSync, rmdirSync, unlinkSync, realpathSync } from 'node:fs';
import { join, resolve, relative, sep, dirname, isAbsolute, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TRIES = 6;
export const WAIT_MS = 2000;
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// rmdir the (empty) folder, up to tries times, waitMs apart (no wait after the last try); one stderr line per failed try
export function removeEmptyFolder(path, { rmdir = rmdirSync, sleep = sleepMs, tries = TRIES, waitMs = WAIT_MS, log = (l) => console.error(l) } = {}) {
  for (let i = 1; i <= tries; i++) {
    try { rmdir(path); return { gone: true, tries: i }; } catch (e) {
      if (e && e.code === 'ENOENT') return { gone: true, tries: i };
      log('busy: ' + path + ' (try ' + i + ' of ' + tries + ': ' + (e && e.code) + ')');
      if (i < tries) sleep(waitMs);
    }
  }
  return { gone: false, tries };
}
export function decideExit({ registered, gone, entries = [], path, branch, sha, text = '', unreadable = null }) {
  if (registered) return { code: 1, line: 'git worktree remove failed (no --force): ' + text };
  if (gone) return { code: 0, line: 'removed ' + path };
  const names = entries.length ? ': ' + entries.slice(0, 3).join(', ') : '';
  const where = branch === 'HEAD' ? 'detached at ' + sha : 'branch ' + branch + ' kept at ' + sha;
  const why = unreadable ? ' (unreadable: ' + unreadable.code + ' at ' + unreadable.path + ')' : '';
  return { code: 4, line: 'unregistered, folder left: ' + path + ' (' + entries.length + ' entries' + names + '); ' + where + why };
}
const git = (cwd, a) => spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 256 * 1024 * 1024 });
const slash = (p) => p.split(sep).join('/');
const MAX_DEPTH = 8;
// read-only: lstat walk of the left folder, never entering a link
export function readLeft(root, { readdir = readdirSync } = {}) {
  const out = { links: [], dirs: [], blockers: [], unreadable: null };
  const go = (dir, depth) => {
    let names; try { names = readdir(dir); } catch (e) { out.unreadable = out.unreadable || { code: (e && e.code) || 'ERR', path: dir }; return; }
    for (const e of names) {
      const p = join(dir, e), rel = slash(relative(root, p));
      let st; try { st = lstatSync(p); } catch { out.blockers.push(rel); continue; }
      if (st.isSymbolicLink()) { out.links.push(p); continue; }
      if (st.isDirectory()) { if (depth + 1 > MAX_DEPTH) { out.blockers.push(rel + ' (deeper than ' + MAX_DEPTH + ')'); continue; } out.dirs.push(p); go(p, depth + 1); continue; }
      out.blockers.push(rel);
    }
  };
  go(root, 0);
  return out;
}
// the final read of the left folder: an unreadable folder is reported, never thrown
export function leftEntries(root, { readdir = readdirSync, exists = existsSync } = {}) {
  if (!exists(root)) return { entries: [], unreadable: null };
  try { return { entries: readdir(root), unreadable: null }; } catch (e) { return { entries: [], unreadable: { code: (e && e.code) || 'ERR', path: root } }; }
}
const rmLink = (p) => {
  if (process.platform === 'win32') { try { rmdirSync(p); } catch (e) { if (e.code === 'ENOTDIR') unlinkSync(p); else throw e; } } else unlinkSync(p);
};

// untracked files under a site-checks or .datapool folder at any depth: prints one KEEP line per group, returns the groups
function scanKeep(root, tracked) {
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
return groups;
}

export const LEFTOVER_LIMIT_MS = 120000;
export const LEFTOVER_WAIT_MS = 2000;
const BUSY = new Set(['EBUSY', 'EPERM', 'ENOTEMPTY']);
// rmdir the (empty) folder, retried on EBUSY/EPERM/ENOTEMPTY until limitMs of waiting is used up; any other error stops at once
export function removeWithRetry(path, { rmdir = rmdirSync, sleep = sleepMs, now = Date.now, limitMs = LEFTOVER_LIMIT_MS, waitMs = LEFTOVER_WAIT_MS, log = (l) => console.error(l) } = {}) {
  const t0 = now();
  for (let tries = 1; ; tries++) {
    try { rmdir(path); return { gone: true, tries }; } catch (e) {
      const code = (e && e.code) || 'ERR';
      if (code === 'ENOENT') return { gone: true, tries };
      if (!BUSY.has(code)) return { gone: false, tries, code };
      log('busy: ' + path + ' (try ' + tries + ': ' + code + ')');
      if (now() - t0 + waitMs > limitMs) return { gone: false, tries, code };
      sleep(waitMs);
    }
  }
}
// read-only: processes whose command line names the folder (Windows, no admin); ourselves and our parents are left out
export function findHolders(root, { platform = process.platform, spawn = spawnSync } = {}) {
  if (platform !== 'win32') return [];
  const ps = "$p=$env:OMNI_FIND.Replace('/','\\'); @(Get-CimInstance Win32_Process | ForEach-Object { [pscustomobject]@{ P=[int]$_.ProcessId; Q=[int]$_.ParentProcessId; N=$_.Name; M=[bool]($_.CommandLine -and $_.CommandLine.Replace('/','\\').IndexOf($p,[StringComparison]::OrdinalIgnoreCase) -ge 0) } }) | ConvertTo-Json -Compress";
  const r = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 30000, env: { ...process.env, OMNI_FIND: root } });
  let all; try { all = JSON.parse(r.stdout || '[]'); } catch { return []; }
  if (!Array.isArray(all)) all = [all];
  const parent = new Map(all.map((x) => [x.P, x.Q]));
  const mine = new Set(); for (let p = process.pid; p && !mine.has(p); p = parent.get(p)) mine.add(p);
  return all.filter((x) => x.M && !mine.has(x.P)).map((x) => ({ pid: x.P, image: x.N }));
}
const heldByGit = (repo, root) => {
  const r = git(repo, ['worktree', 'list', '--porcelain']);
  if (r.status !== 0) return true; // cannot read the list: refuse
  const norm = (p) => resolve(p).split(sep).join('/').toLowerCase();
  return r.stdout.split(/\r?\n/).some((l) => l.startsWith('worktree ') && norm(l.slice(9)) === norm(root));
};
const merged = (repo, branch) => git(repo, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch]).status === 0 &&
  git(repo, ['merge-base', '--is-ancestor', 'refs/heads/' + branch, 'refs/remotes/backup-gh/master']).status === 0;
const BUILDERS = /\/departments\/[^/]+\/builders\/[^/]+$/;

// --leftover PATH --orphan [--repo DIR ...] [--dry-run]: a builders/ entry that no branch owns (logs, outputs, scratch), a folder or one file.
// Deleted file by file (never a bulk delete, never through a link) only when: it is under departments/NAME/builders/; no --repo's worktree list
// holds it or a folder inside it (an unreadable list refuses); no .git at any depth; no untracked client run data (exit 3, KEEP lines); no browser
// profile ("Local State", exit 3). Refusals: exit 2, nothing removed. A part still held at the end: exit 4.
const heldUnder = (repo, root) => {
  const r = git(repo, ['worktree', 'list', '--porcelain']);
  if (r.status !== 0) return true; // cannot read the list: refuse
  const norm = (p) => resolve(p).split(sep).join('/').toLowerCase();
  const n = norm(root);
  return r.stdout.split(/\r?\n/).some((l) => l.startsWith('worktree ') && (norm(l.slice(9)) === n || norm(l.slice(9)).startsWith(n + '/')));
};
// read-only: every file, link and folder under root at any depth, never entering a link
export function readAll(root) {
  const out = { files: [], links: [], dirs: [], gits: [], profiles: [], unreadable: null };
  const go = (dir) => {
    let names; try { names = readdirSync(dir); } catch (e) { out.unreadable = out.unreadable || { code: (e && e.code) || 'ERR', path: dir }; return; }
    for (const e of names) {
      const p = join(dir, e);
      let st; try { st = lstatSync(p); } catch (x) { out.unreadable = out.unreadable || { code: (x && x.code) || 'ERR', path: p }; continue; }
      if (e === '.git') out.gits.push(p);
      if (st.isSymbolicLink()) { out.links.push(p); continue; }
      if (st.isDirectory()) { out.dirs.push(p); go(p); continue; }
      if (e === 'Local State') out.profiles.push(p);
      out.files.push(p);
    }
  };
  go(root);
  return out;
}
function orphanMain(args) {
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const num = (n, d) => { const v = opt(n); return v === undefined ? d : Number(v); };
  const path = opt('--leftover');
  if (!path || path.startsWith('--')) { console.error('usage: remove-worktree.mjs --leftover <entry> --orphan [--repo DIR ...] [--dry-run]'); process.exit(2); }
  const repos = args.flatMap((a, i) => (a === '--repo' && args[i + 1] ? [resolve(args[i + 1])] : []));
  if (!repos.length) repos.push(resolve(process.cwd()));
  const root = resolve(path);
  const refuse = (why) => { console.error('REFUSED: ' + why + '; nothing removed.'); process.exit(2); };
  if (!BUILDERS.test(slash(root))) refuse(root + ' is not under departments/NAME/builders/');
  let st = null; try { st = lstatSync(root); } catch { /* gone */ }
  if (!st) { console.log('already gone: ' + root); process.exit(0); }
  if (st.isSymbolicLink()) refuse(root + ' is a link');
  for (const repo of repos) if (heldUnder(repo, root)) refuse(root + ' is or holds a registered worktree of ' + repo + ', or that list cannot be read');
  if (!st.isDirectory()) {
    if (args.includes('--dry-run')) { console.log('DRY RUN: would remove the file ' + root); process.exit(0); }
    unlinkSync(root); console.log('removed ' + root); process.exit(0);
  }
  const all = readAll(root);
  if (all.unreadable) refuse('cannot read ' + all.unreadable.path + ' (' + all.unreadable.code + ')');
  if (all.gits.length) refuse(root + ' holds a .git at ' + slash(relative(root, all.gits[0])));
  const groups = scanKeep(root, new Set());
  if (groups.size) { console.log('REFUSED: ' + groups.size + ' place(s) hold untracked client run data; nothing removed. Copy it out or into the store first.'); process.exit(3); }
  if (all.profiles.length) { console.log('REFUSED: a browser profile (Local State) at ' + slash(relative(root, dirname(all.profiles[0]))) + '; nothing removed. Move it whole to the archive.'); process.exit(3); }
  if (args.includes('--dry-run')) { console.log('DRY RUN: no client data, no profile, no .git; would remove ' + root + ' (' + all.files.length + ' files)'); process.exit(0); }
  const opts = { limitMs: num('--limit-ms', LEFTOVER_LIMIT_MS), waitMs: num('--wait-ms', LEFTOVER_WAIT_MS) };
  const left = (what) => { console.error('left: ' + root + ' (' + what + '); nothing forced, nothing killed'); process.exit(4); };
  for (const l of all.links) { try { rmLink(l); } catch { left('a link is held: ' + slash(relative(root, l))); } }
  for (const f of all.files) { try { unlinkSync(f); } catch (e) { left('a file is held: ' + slash(relative(root, f)) + ' ' + ((e && e.code) || 'ERR')); } }
  for (const d of all.dirs.slice().reverse()) { const x = removeWithRetry(d, opts); if (!x.gone) left('a sub-folder is held: ' + slash(relative(root, d))); }
  const x = removeWithRetry(root, opts);
  if (!x.gone) left('still held after ' + x.tries + ' tries: ' + x.code);
  console.log('removed ' + root + ' (' + all.files.length + ' files)');
  process.exit(0);
}

function leftoverMain(args) {
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const num = (n, d) => { const v = opt(n); return v === undefined ? d : Number(v); };
  const path = opt('--leftover'), branch = opt('--branch');
  if (!path || !branch || path.startsWith('--') || branch.startsWith('--')) { console.error('usage: remove-worktree.mjs --leftover <folder> --branch <name> [--dry-run]'); process.exit(2); }
  const repo = resolve(opt('--repo') || process.cwd());
  const root = resolve(path);
  const refuse = (why) => { console.error('REFUSED: ' + why + '; nothing removed.'); process.exit(2); };
  if (!BUILDERS.test(slash(root))) refuse(root + ' is not under departments/NAME/builders/');
  let st = null; try { st = lstatSync(root); } catch { /* gone */ }
  if (!st) { console.log('already gone: ' + root); process.exit(0); }
  if (st.isSymbolicLink() || !st.isDirectory()) refuse(root + ' is a link or not a folder');
  if (heldByGit(repo, root)) refuse(root + ' is a registered worktree (git worktree list holds it), or the list cannot be read');
  const bp = branch.split('/'); // text compare, never a pattern built from the folder name
  if (bp.length !== 3 || bp[0] !== 'check' || !/^[a-z0-9-]+$/.test(bp[1]) || bp[2] !== basename(root)) refuse("branch " + branch + " is not this folder's branch; expected check/<dept>/" + basename(root));
  if (!merged(repo, branch)) refuse('branch ' + branch + ' is not merged into backup-gh/master (or does not exist)');
  const groups = scanKeep(root, new Set());
  if (groups.size) { console.log('REFUSED: ' + groups.size + ' place(s) hold untracked client run data; nothing removed. Copy it out or into the store first.'); process.exit(3); }
  if (args.includes('--dry-run')) { console.log('DRY RUN: no client data found; would remove ' + root); process.exit(0); }
  const plan = readLeft(root);
  const left = (what) => {
    const h = findHolders(root);
    const who = h.length ? h.map((x) => 'holder pid ' + x.pid + ' ' + x.image + ' (matched by command line)').join(', ') : 'holder unknown';
    console.error('left: ' + root + (what ? ' (' + what + ')' : '') + '; ' + who + '; branch ' + branch + ' is merged, nothing forced, nothing killed');
    process.exit(4);
  };
  if (plan.blockers.length || plan.unreadable) left(plan.unreadable ? 'unreadable: ' + plan.unreadable.code + ' at ' + plan.unreadable.path : plan.blockers.length + ' entries: ' + plan.blockers.slice(0, 3).join(', '));
  const opts = { limitMs: num('--limit-ms', LEFTOVER_LIMIT_MS), waitMs: num('--wait-ms', LEFTOVER_WAIT_MS) };
  for (const l of plan.links) { try { rmLink(l); } catch { /* the folder retry reports it */ } }
  for (const d of plan.dirs.slice().reverse()) { const x = removeWithRetry(d, opts); if (!x.gone) left('a sub-folder is held: ' + slash(relative(root, d))); }
  const x = removeWithRetry(root, opts);
  if (!x.gone) left('still held after ' + x.tries + ' tries: ' + x.code);
  console.log('removed ' + root);
  process.exit(0);
}

// --delete-branch: the branch goes only when its sha is in backup-gh/master, and then by git branch -d (never -D)
function deleteBranch(common, branch) {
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

// --archived: the tag must be an archive/ tag at exactly the branch tip, locally and on backup-gh (annotated tags are peeled). -> { sha } or { why }
const TAG_OK = /^archive\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
export function archivedTag(root, tag, branch) {
  if (!TAG_OK.test(tag) || tag.includes('..')) return { why: 'tag ' + tag + ' is not an archive/ tag name' };
  if (!branch || branch === 'HEAD') return { why: 'the worktree is on no branch' };
  const tip = git(root, ['rev-parse', '--verify', '-q', 'refs/heads/' + branch + '^{commit}']).stdout.trim();
  if (!tip) return { why: 'branch ' + branch + ' has no tip' };
  const local = git(root, ['rev-parse', '--verify', '-q', 'refs/tags/' + tag + '^{commit}']).stdout.trim();
  if (!local) return { why: 'tag ' + tag + ' does not exist locally' };
  if (local !== tip) return { why: 'tag ' + tag + ' is at ' + local.slice(0, 8) + ', the tip of ' + branch + ' is ' + tip.slice(0, 8) };
  const ls = git(root, ['ls-remote', '--tags', 'backup-gh', 'refs/tags/' + tag, 'refs/tags/' + tag + '^{}']);
  if (ls.status !== 0) return { why: 'cannot read the tags of backup-gh: ' + (ls.stderr || '').trim().split('\n')[0] };
  const refs = new Map(ls.stdout.split('\n').map((l) => l.trim().split(/\s+/)).filter((x) => x.length === 2).map(([s, r]) => [r, s]));
  const remote = refs.get('refs/tags/' + tag + '^{}') || refs.get('refs/tags/' + tag);
  if (!remote) return { why: 'tag ' + tag + ' is not on backup-gh' };
  if (remote !== tip) return { why: 'tag ' + tag + ' on backup-gh is at ' + remote.slice(0, 8) + ', the tip of ' + branch + ' is ' + tip.slice(0, 8) };
  return { sha: tip };
}
// read-only: what git status shows that the tag does not hold -> { tracked: [rel], untracked: [{ rel, size }] }. Ignored files are not listed (git removes them itself).
export function worktreeChanges(root) {
  const parts = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']).stdout.split('\0').filter(Boolean);
  const out = { tracked: [], untracked: [] };
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i].slice(0, 2), rel = parts[i].slice(3);
    if (code[0] === 'R' || code[0] === 'C') i++; // the old name of a rename follows as its own entry
    if (code === '??') {
      if (rel.endsWith('/')) { out.tracked.push(rel + ' (a nested repository)'); continue; }
      let size = 0; try { size = lstatSync(join(root, rel)).size; } catch { /* gone */ }
      out.untracked.push({ rel, size });
    } else out.tracked.push(rel);
  }
  return out;
}

// --archived: the tip is read again, and only when it is still the sha the tag was checked against does git branch -D (this mode only) delete the branch
function deleteArchivedBranch(common, branch, sha, tag, dropped) {
  const g = (a) => git(resolve(common, '..'), ['--git-dir=' + common, ...a]);
  const now = g(['rev-parse', '--verify', '-q', 'refs/heads/' + branch]).stdout.trim();
  if (now !== sha) { console.log('KEPT branch ' + branch + ': its tip is no longer the archived commit'); return false; }
  const del = g(['branch', '-D', branch]);
  const extra = dropped ? '; ' + dropped + ' untracked file(s) dropped' : '';
  if (del.status === 0) { console.log('DELETED branch ' + branch + ' (archived, tag ' + tag + extra + ')'); return true; }
  console.log('KEPT branch ' + branch + ': git branch -D refused: ' + (del.stderr || del.stdout).trim().split('\n')[0]);
  return false;
}

// --archived <tag> --branch <name>: a branch no worktree holds. Same tag checks as the worktree mode (archivedTag), then git branch -D.
function archivedBranchMain(args) {
  const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const tag = opt('--archived'), branch = opt('--branch');
  const usage = () => { console.error('usage: remove-worktree.mjs --archived archive/<name> --branch <name> [--repo DIR] [--dry-run]  (no path)'); process.exit(2); };
  const flagged = new Set(['--archived', '--branch', '--repo', '--dry-run']);
  if (!tag || !branch || tag.startsWith('--') || branch.startsWith('--') || args.some((a, i) => !flagged.has(a) && !flagged.has(args[i - 1]))) usage();
  const repo = resolve(opt('--repo') || process.cwd());
  const refuse = (why) => { console.error('REFUSED: ' + why + '; nothing deleted.'); process.exit(2); };
  const t = archivedTag(repo, tag, branch);
  if (t.why) refuse(t.why);
  const wl = git(repo, ['worktree', 'list', '--porcelain']);
  if (wl.status !== 0) refuse('cannot read git worktree list: ' + (wl.stderr || '').trim().split('\n')[0]);
  let at = '';
  for (const l of wl.stdout.split(/\r?\n/)) {
    if (l.startsWith('worktree ')) at = l.slice(9);
    else if (l === 'branch refs/heads/' + branch) refuse('branch ' + branch + ' is checked out in the worktree ' + at);
  }
  if (args.includes('--dry-run')) { console.log('DRY RUN: would delete branch ' + branch + ' (archived, tag ' + tag + ')'); process.exit(0); }
  const common = git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']).stdout.trim();
  process.exit(deleteArchivedBranch(common, branch, t.sha, tag, 0) ? 0 : 2);
}

function main() {
const args = process.argv.slice(2);
if (args.includes('--branch') && args.includes('--archived') && !args.includes('--leftover')) archivedBranchMain(args);
if (args.includes('--branch') && !args.includes('--leftover')) { console.error('usage: --branch goes with --archived <tag> and no path'); process.exit(2); }
if (args.includes('--leftover') && args.includes('--orphan')) orphanMain(args);
if (args.includes('--leftover')) leftoverMain(args);
const dry = args.includes('--dry-run');
const delBranch = args.includes('--delete-branch');
const ai = args.indexOf('--archived');
const archived = ai >= 0 ? args[ai + 1] : undefined;
const dropUntracked = args.includes('--drop-untracked');
const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--archived');
const usage = () => { console.error('usage: remove-worktree.mjs <worktree path> [--dry-run] [--delete-branch | --archived archive/<name> [--drop-untracked]]  (the path must be a git worktree)'); process.exit(2); };
if (!target) usage();
if (ai >= 0 && (!archived || archived.startsWith('--'))) usage();
if (dropUntracked && ai < 0) usage();
const root = resolve(target);
let gitEntry = null;
try { gitEntry = lstatSync(join(root, '.git')); } catch { usage(); }
const notLinked = (why) => { console.error('not a linked worktree: ' + root + ' (' + why + ')'); process.exit(2); };
if (lstatSync(root).isSymbolicLink()) notLinked('the last part is a link');
if (gitEntry.isDirectory()) notLinked('.git is a folder');
const gd = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(root, '.git'), 'utf8'));
if (!gd) notLinked('no gitdir line');
const admin = isAbsolute(gd[1]) ? gd[1] : resolve(root, gd[1]);
const slash = (p) => p.split(sep).join('/');

const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
const refuse2 = (why) => { console.error('REFUSED: ' + why + '; nothing removed.'); process.exit(2); };
let archivedSha = '';
if (archived) { const t = archivedTag(root, archived, branch); if (t.why) refuse2(t.why); archivedSha = t.sha; }
const tracked = new Set(git(root, ['ls-files', '-z']).stdout.split('\0').filter(Boolean));
const groups = scanKeep(root, tracked);
if (groups.size) { console.log(`REFUSED: ${groups.size} place(s) hold untracked client run data; nothing removed. Copy it out or into the store first.`); process.exit(3); }
let dropped = [];
if (archived) {
  const ch = worktreeChanges(root);
  if (ch.tracked.length) refuse2(ch.tracked.length + ' tracked change(s) the tag does not hold: ' + ch.tracked.slice(0, 5).join(', '));
  if (ch.untracked.length) {
    for (const u of ch.untracked) console.log((dropUntracked ? 'DROP ' : 'UNTRACKED ') + u.rel + ' ' + u.size + ' bytes');
    if (!dropUntracked) refuse2(ch.untracked.length + ' untracked file(s) the tag does not hold (listed above); give --drop-untracked to delete them');
    dropped = ch.untracked;
  }
}
if (dry) { console.log('DRY RUN: no client data found; would remove ' + root + (archived ? ' and delete branch ' + branch + ' (archived, tag ' + archived + ')' + (dropped.length ? ', dropping ' + dropped.length + ' untracked file(s)' : '') : '')); process.exit(0); }
for (const u of dropped) unlinkSync(join(root, u.rel)); // each by itself, never a link followed, never a force: git worktree remove below stays plain
const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).stdout.trim();
const sha = git(root, ['rev-parse', '--short', 'HEAD']).stdout.trim();
const rm = git(resolve(common, '..'), ['--git-dir=' + common, 'worktree', 'remove', root]);
const registered = existsSync(admin);
if (registered) { const d = decideExit({ registered, text: (rm.stderr || rm.stdout || '').trim() }); console.error(d.line); process.exit(d.code); }
const left = existsSync(root);
let entries = [];
let unreadable = null;
if (left) {
  const plan = readLeft(root);
  if (plan.blockers.length || plan.unreadable) {
    const d = decideExit({ registered: false, gone: false, entries: plan.blockers, path: root, branch, sha, unreadable: plan.unreadable });
    git(resolve(common, '..'), ['--git-dir=' + common, 'worktree', 'prune']);
    console.error(d.line); process.exit(d.code);
  }
  const failed = [];
  for (const l of plan.links) { try { rmLink(l); } catch (e) { failed.push(slash(relative(root, l))); } }
  for (const d of plan.dirs.slice().reverse()) { try { rmdirSync(d); } catch { /* not empty or busy: the root retry reports it */ } }
  removeEmptyFolder(root);
  ({ entries, unreadable } = leftEntries(root));
  if (existsSync(root) && !entries.length && failed.length) entries = failed;
}
git(resolve(common, '..'), ['--git-dir=' + common, 'worktree', 'prune']);
const d = decideExit({ registered: false, gone: !existsSync(root), entries, path: root, branch, sha, unreadable });
(d.code === 0 ? console.log : console.error)(d.line);
if (archived && d.code === 0) deleteArchivedBranch(common, branch, archivedSha, archived, dropped.length);
else if (delBranch && d.code === 0) deleteBranch(common, branch === 'HEAD' ? '' : branch);
process.exit(d.code);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
