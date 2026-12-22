// kit profile-sync --enable | --status   Two-machine profile sync: the inverse of bootstrap.ps1 B7 pull-only.
// --enable: push URL of ~/.claude origin = its fetch URL; User env CLAUDE_SYNC_SKIP cleared; ~/.claude/bootstrap/tasks.ps1 registers cortex-os-sync-push. Run at S24 on the new machine only.
//   When git has no identity for it, the missing user.name or user.email is set in that clone only (never --global), naming the machine: without one the sync cannot commit or rebase.
// --status: "profile push on|off; conflict none|<paths>" (paths from ~/.claude/state/sync-conflict.txt, written by the sync); no identity = off, and says so.
// The User env write and the tasks.ps1 run are injected deps (tests pass recording stubs).
import { readFileSync, existsSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { scriptMain, Usage, Blocked, parseFlags } from './lib/kit-errors.mjs';
import { dropMadeUpIdentity } from './lib/git-identity.mjs';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';

const git = (prof, args, env) => spawnSync('git', ['-C', prof, ...args], { encoding: 'utf8', timeout: 30000, env });

// the shell's env as the hourly task will have it: no GIT_DIR of another clone, and an identity variable only when Windows stores it (User or Machine)
const REPO_VARS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE'];
const IDENTITY_VARS = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'];
function taskEnv(env, storedVars) {
  const e = { ...env };
  const inShell = IDENTITY_VARS.filter(k => e[k]);
  const stored = inShell.length ? storedVars(inShell) : [];
  for (const k of [...REPO_VARS, ...IDENTITY_VARS]) if (!stored.includes(k)) delete e[k];
  return e;
}

// git's own answer, the one commit and rebase get: config, include files, author.* / committer.* and variables
const hasIdentity = (prof, env) => ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].every(v => git(prof, ['var', v], env).status === 0);

// sets only what is missing, so an identity a person set stays; .invalid can receive no mail (RFC 2606)
function setIdentity(prof, env) {
  dropMadeUpIdentity(prof, env); // a real identity came after an earlier --enable
  if (hasIdentity(prof, env)) return;
  let device;
  try { device = JSON.parse(readFileSync(machineFilePath(env), 'utf8')).kitDevice; } catch { /* no machine file: the computer name */ }
  device = String(device || '').trim() || env.COMPUTERNAME || hostname();
  const label = device.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device';
  const value = { 'user.name': 'kit ' + device, 'user.email': 'kit@' + label + '.invalid' };
  for (const k of Object.keys(value)) {
    if (git(prof, ['config', '--get', k], env).stdout.trim()) continue;
    if (git(prof, ['config', '--local', k, value[k]], env).status !== 0) throw new Blocked('profile-sync: git config ' + k + ' failed', 'check ' + prof);
  }
  if (!hasIdentity(prof, env)) throw new Blocked('profile-sync: git refuses the user.name or user.email that is set', 'correct it with git config --global');
}

// the real writers: User env var (null clears) and the task registration
const realDeps = home => ({
  home,
  setUserEnv: (name, value) => {
    const v = value === null ? '$null' : "'" + String(value).replace(/'/g, "''") + "'";
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Environment]::SetEnvironmentVariable('" + name + "', " + v + ", 'User')"], { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) throw new Blocked('profile-sync: could not clear ' + name, 'run again from a normal PowerShell');
  },
  // the names that hold a value in the stored User or Machine env
  storedVars: names => spawnSync('powershell.exe', ['-NoProfile', '-Command', names.map(k => "if ([Environment]::GetEnvironmentVariable('" + k + "', 'User') -or [Environment]::GetEnvironmentVariable('" + k + "', 'Machine')) { '" + k + "' }").join('; ')], { encoding: 'utf8', timeout: 30000 }).stdout?.split(/\s+/).filter(Boolean) ?? [],
  runTasks: () => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(home, '.claude', 'bootstrap', 'tasks.ps1')], { encoding: 'utf8', timeout: 120000 }).status,
});

export function conflictPaths(home) {
  const p = join(home, '.claude', 'state', 'sync-conflict.txt');
  if (!existsSync(p)) return [];
  // sync-push.mjs writes one line: <ISO time> <path> <path> ...; the time is not a path, and a time alone is still a conflict
  const paths = readFileSync(p, 'utf8').split(/\s+/).filter(w => w && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(w));
  return paths.length ? paths : ['(paths unknown)'];
}

export async function runProfileSync(argv, shellEnv = process.env, say = l => process.stdout.write(l + '\n'), deps = null) {
  const f = parseFlags(argv, [], ['enable', 'status']);
  if (!f.enable && !f.status) throw new Usage('profile-sync --enable | --status');
  const d = deps || realDeps(homedir());
  const prof = join(d.home, '.claude');
  const env = taskEnv(shellEnv, d.storedVars);
  if (!existsSync(join(prof, '.git'))) throw new Blocked('profile-sync: ' + prof + ' is not a clone', 'run bootstrap first');
  if (f.enable) {
    const fetchUrl = git(prof, ['remote', 'get-url', 'origin'], env).stdout.trim();
    if (!fetchUrl) throw new Blocked('profile-sync: origin has no url', 'run bootstrap first');
    if (git(prof, ['remote', 'set-url', '--push', 'origin', fetchUrl], env).status !== 0) throw new Blocked('profile-sync: git remote set-url failed', 'check ' + prof);
    setIdentity(prof, env); // before the task is registered: it may run at once
    d.setUserEnv('CLAUDE_SYNC_SKIP', null);
    if (d.runTasks() !== 0) throw new Blocked('profile-sync: tasks.ps1 failed', 'run ~/.claude/bootstrap/tasks.ps1 and read its lines');
    say('profile push on');
  }
  if (f.status) {
    const on = git(prof, ['remote', 'get-url', '--push', 'origin'], env).stdout.trim() === git(prof, ['remote', 'get-url', 'origin'], env).stdout.trim();
    const noIdentity = !hasIdentity(prof, env);
    const c = conflictPaths(d.home);
    say('profile push ' + (on && !noIdentity ? 'on' : 'off') + '; conflict ' + (c.length ? c.join(', ') : 'none') + (noIdentity ? '; no git identity (run kit profile-sync --enable)' : ''));
  }
  return 0;
}
await scriptMain(import.meta.url, 'profile-sync', runProfileSync);
