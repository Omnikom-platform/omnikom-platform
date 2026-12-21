// kit profile-sync --enable | --status   Two-machine profile sync: the inverse of bootstrap.ps1 B7 pull-only.
// --enable: push URL of ~/.claude origin = its fetch URL; User env CLAUDE_SYNC_SKIP cleared; ~/.claude/bootstrap/tasks.ps1 registers cortex-os-sync-push. Run at S24 on the new machine only.
// --status: "profile push on|off; conflict none|<paths>" (paths from ~/.claude/state/sync-conflict.txt, written by the sync).
// The User env write and the tasks.ps1 run are injected deps (tests pass recording stubs).
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { scriptMain, Usage, Blocked, parseFlags } from './lib/kit-errors.mjs';

const git = (prof, args) => spawnSync('git', ['-C', prof, ...args], { encoding: 'utf8', timeout: 30000 });

// the real writers: User env var (null clears) and the task registration
const realDeps = home => ({
  home,
  setUserEnv: (name, value) => {
    const v = value === null ? '$null' : "'" + String(value).replace(/'/g, "''") + "'";
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "[Environment]::SetEnvironmentVariable('" + name + "', " + v + ", 'User')"], { encoding: 'utf8', timeout: 30000 });
    if (r.status !== 0) throw new Blocked('profile-sync: could not clear ' + name, 'run again from a normal PowerShell');
  },
  runTasks: () => spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(home, '.claude', 'bootstrap', 'tasks.ps1')], { encoding: 'utf8', timeout: 120000 }).status,
});

export function conflictPaths(home) {
  const p = join(home, '.claude', 'state', 'sync-conflict.txt');
  if (!existsSync(p)) return [];
  // sync-push.mjs writes one line: <ISO time> <path> <path> ...; the time is not a path, and a time alone is still a conflict
  const paths = readFileSync(p, 'utf8').split(/\s+/).filter(w => w && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(w));
  return paths.length ? paths : ['(paths unknown)'];
}

export async function runProfileSync(argv, env = process.env, say = l => process.stdout.write(l + '\n'), deps = null) {
  const f = parseFlags(argv, [], ['enable', 'status']);
  if (!f.enable && !f.status) throw new Usage('profile-sync --enable | --status');
  const d = deps || realDeps(homedir());
  const prof = join(d.home, '.claude');
  if (!existsSync(join(prof, '.git'))) throw new Blocked('profile-sync: ' + prof + ' is not a clone', 'run bootstrap first');
  if (f.enable) {
    const fetchUrl = git(prof, ['remote', 'get-url', 'origin']).stdout.trim();
    if (!fetchUrl) throw new Blocked('profile-sync: origin has no url', 'run bootstrap first');
    if (git(prof, ['remote', 'set-url', '--push', 'origin', fetchUrl]).status !== 0) throw new Blocked('profile-sync: git remote set-url failed', 'check ' + prof);
    d.setUserEnv('CLAUDE_SYNC_SKIP', null);
    if (d.runTasks() !== 0) throw new Blocked('profile-sync: tasks.ps1 failed', 'run ~/.claude/bootstrap/tasks.ps1 and read its lines');
    say('profile push on');
  }
  if (f.status) {
    const on = git(prof, ['remote', 'get-url', '--push', 'origin']).stdout.trim() === git(prof, ['remote', 'get-url', 'origin']).stdout.trim();
    const c = conflictPaths(d.home);
    say('profile push ' + (on ? 'on' : 'off') + '; conflict ' + (c.length ? c.join(', ') : 'none'));
  }
  return 0;
}
await scriptMain(import.meta.url, 'profile-sync', runProfileSync);
