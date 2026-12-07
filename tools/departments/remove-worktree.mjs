// The one sanctioned way to remove a builder worktree (owner M406: removal must not delete client run data).
//   node tools/departments/remove-worktree.mjs <path> [--dry-run]
// Lists every untracked file under a directory named site-checks (grouped by host folder) or .datapool, at any depth, and prints
//   KEEP <path> <size MB> <newest file date>
// Exit codes:
//   0  removed: git worktree remove (never forced) took the folder, or the folder it left behind was cleared; prune ran.
//   1  git refused and the tree is still registered (its text is printed); nothing was changed.
//   2  usage, or the path is not a linked worktree: a .git folder, a .git file with no gitdir line, or the last part is a link.
//   3  REFUSED: untracked client run data found (KEEP lines); nothing removed.
//   4  git unregistered the tree but the folder is left (a real file, a part we cannot read, or Windows holds it): branch and sha named, nothing deleted by us
//      but links and empty folders. Nothing is deleted in bulk; a link is removed by itself, never its target.
import { readdirSync, statSync, existsSync, lstatSync, readFileSync, rmdirSync, unlinkSync, realpathSync } from 'node:fs';
import { join, resolve, relative, sep, dirname, isAbsolute } from 'node:path';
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

function main() {
const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const target = args.find((a) => !a.startsWith('--'));
const usage = () => { console.error('usage: remove-worktree.mjs <worktree path> [--dry-run]  (the path must be a git worktree)'); process.exit(2); };
if (!target) usage();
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
const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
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
process.exit(d.code);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();
