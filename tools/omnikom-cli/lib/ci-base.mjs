// ci-base.mjs: the files a change touches, for the CI scripts that decide inside the job whether to run (test/ci-heavy.mjs, test/ci-team-kit.mjs).
// `omnikom ci` models no `paths:` or `if:`, so each such job always starts and its script decides.
//   base      $OMNIKOM_CI_BASE when set; else the merge base of HEAD with refs/remotes/origin/master, then refs/remotes/backup-gh/master.
//             No base found (or an unusable one) is { ok: false }: the caller runs its work (fail safe).
//   changed   git diff --name-only base..HEAD, NUL-separated, no rename detection.
// -> { ok: true, changed, base } | { ok: false, reason }   (never throws; base: the commit found, for tools that read the range base..HEAD)
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { makeGit } from './git.mjs';

// the full sweep (full.yml sets OMNIKOM_CI_FULL: '1' for the whole workflow): the deciders run their whole share whatever the diff says.
// Only the exact string '1' counts; unset, 'true' or anything else keeps the change rule.
export const fullSweep = (env = process.env) => !!env && env.OMNIKOM_CI_FULL === '1';
export const FULL_REASON = 'OMNIKOM_CI_FULL=1, the full sweep';

const splitZ = s => String(s || '').split('\0').filter(Boolean);

// worktree: diff the base against the working tree (staged and unstaged) plus untracked files: what the laptop's `omnikom test --changed` sees
export function changedSinceBase({ repo, env = process.env, worktree = false }) {
  const git = makeGit(repo);
  if (!git.run(['rev-parse', '--git-dir']).ok) return { ok: false, reason: `${repo} is not a git repository, fail safe` };
  let base = '';
  if (env.OMNIKOM_CI_BASE) {
    const r = git.run(['rev-parse', '--verify', '--quiet', `${env.OMNIKOM_CI_BASE}^{commit}`]);
    if (!r.ok) return { ok: false, reason: `OMNIKOM_CI_BASE ${env.OMNIKOM_CI_BASE} is not a commit here, fail safe` };
    base = r.out;
  } else {
    for (const ref of ['refs/remotes/origin/master', 'refs/remotes/backup-gh/master']) {
      const r = git.run(['merge-base', 'HEAD', ref]);
      if (r.ok && r.out) { base = r.out; break; }
    }
  }
  if (!base) return { ok: false, reason: 'no base commit found (no OMNIKOM_CI_BASE, no origin/master or backup-gh/master), fail safe' };
  const d = git.run(['diff', '--name-only', '-z', '--no-renames', base, ...(worktree ? [] : ['HEAD'])]);
  if (!d.ok) return { ok: false, reason: `git diff ${base} HEAD failed (${(d.err || '').split('\n')[0].slice(0, 100)}), fail safe` };
  const extra = worktree ? splitZ(git.run(['ls-files', '--others', '--exclude-standard', '-z']).out) : [];
  return { ok: true, changed: [...new Set([...splitZ(d.out), ...extra])], base };
}

// ---- the runner guard: ci-heavy, ci-team-kit and ci-functions start the whole suite, so they run only on GitHub Actions or under heavy.mjs.
//   allowed   env.GITHUB_ACTIONS === 'true'; else the heavy lock (env.HEAVY_LOCK, else ~/.claude/state/heavy.lock) holds a live pid that is an ancestor of this process.
//   refused   no lock, bad JSON, an unreadable lock, a dead pid, a live stranger pid, a process read that fails: every throw is a refusal (fails closed).
// the parent table: Map pid -> ppid, read from the OS (powershell on win32, ps elsewhere)
export function readProcTable() {
  const m = new Map();
  const r = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'], { encoding: 'utf8', windowsHide: true, timeout: 120000 })
    : spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 120000 });
  if (r.error || r.status !== 0) throw new Error(`process table unreadable: ${r.error ? r.error.code || r.error.message : `exit ${r.status}${r.signal ? ' ' + r.signal : ''}`}`);
  for (const l of String(r.stdout).split(/\r?\n/)) { const p = /^\s*(\d+)\s+(\d+)\s*$/.exec(l); if (p) m.set(Number(p[1]), Number(p[2])); }
  if (!m.size) throw new Error('process table empty');
  return m;
}
// the pids above `pid` (its parent, grandparent, ...) in a table; stops at a loop or a missing parent
export function ancestorsOf(pid, table) {
  const out = new Set(); let cur = table.get(pid);
  while (cur && !out.has(cur)) { out.add(cur); cur = table.get(cur); }
  return out;
}
// -> { ok, why }   deps: { readFile(path) -> text, procTable() -> Map, pid, home }  (a test hands fakes)
export function runnerAllowed(env = process.env, deps = {}) {
  if (env && env.GITHUB_ACTIONS === 'true') return { ok: true, why: 'GitHub Actions' };
  try {
    const readFile = deps.readFile || (p => readFileSync(p, 'utf8'));
    const lockPath = (env && env.HEAVY_LOCK) || join(deps.home || homedir(), '.claude', 'state', 'heavy.lock');
    const lock = JSON.parse(readFile(lockPath));
    const pid = Number(lock && lock.pid);
    if (!Number.isInteger(pid) || pid <= 0) return { ok: false, why: 'the heavy lock has no pid' };
    const table = (deps.procTable || readProcTable)();
    if (!table.has(pid)) return { ok: false, why: 'the heavy lock holder is gone' };
    // The root of the tree is an ancestor of every process, so it can never prove "heavy.mjs holds me"; each bound has a reason:
    //   pid <= 4  4 is the Windows System process (pid 0 is the idle process); 1 is init/systemd on Linux (CI runner: every process descends from it)
    //   parent 0  a process whose parent row is 0 is the top of its tree (init on Linux)
    // heavy.mjs is neither: its parent is the shell that started it. An orphaned heavy (its parent exited) has a parent row above 0 and still counts.
    if (pid <= 4 || table.get(pid) === 0) return { ok: false, why: 'the heavy lock names the root of the process tree' };
    if (!ancestorsOf(deps.pid ?? process.pid, table).has(pid)) return { ok: false, why: 'the heavy lock is held by another process' };
    return { ok: true, why: 'heavy.mjs' };
  } catch (e) { return { ok: false, why: `the heavy lock cannot be read (${String(e && e.message).slice(0, 80)})` }; }
}
// the entry check of a runner script: null when it may run, else 2 after one line on stderr
export function refuseUnlessAllowed(script, { env = process.env, deps = {}, err = l => console.error(l) } = {}) {
  const v = runnerAllowed(env, deps);
  if (v.ok) return null;
  err(`${script}: refused: a CI runner runs only on GitHub Actions or under heavy.mjs (node ~/.claude/scripts/heavy.mjs -- node tools/omnikom-cli/test/${script} ...) (${String(v.why).replace(/\s+/g, ' ')})`);
  return 2;
}
