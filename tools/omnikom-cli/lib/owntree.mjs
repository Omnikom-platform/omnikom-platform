// The pid chain: which processes are ours to end. A process is ours only when we recorded its pid (we started it, or a state file holds it) or when it descends
// from such a pid by the ParentProcessId chain. This reads ProcessId, ParentProcessId and CreationDate and nothing else: never a Name or a CommandLine, so a
// stranger with the same name or command line is never selected. Used by commands/tunnels.mjs and by the tests that end the windows and keepers they caused.
//   ownTree(roots, table, { deadOk })  the pids of the roots that are still the recorded process, and of every descendant
//   readTable(spawn)                   [{ pid, ppid, created }] of the machine (created = ms since 1970)
//   recordSpawns()                     records the pid of every process this node process starts (a seeded fault that ignores a fake spawn is recorded too)
//   sweepOwn(rec)                      ends the process tree of every recorded pid; returns how many it ended
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const REAL_SPAWN_SYNC = cp.spawnSync;   // taken before recordSpawns patches it: the table read and the kills of the sweep are not recorded as ours
export const PID_REUSE_MS = 10000;   // a live pid is the recorded process only when it was created within this of the time recorded (a reused pid is not)

// roots: [{ pid, at, tol? }] (at = ms the process was created or recorded). A root is taken only when a live process with that pid was created within tol of at.
// With deadOk a root that has exited still brings its children: a process whose parent exited (cmd /c start) keeps the dead parent's pid. A child counts only
// when it was created no earlier than its parent (the pid of the parent may have been reused by a process that is older than the child).
export function ownTree(roots, table, { deadOk = false } = {}) {
  const byPid = new Map(table.map(r => [r.pid, r]));
  const kids = new Map();
  for (const r of table) { if (!kids.has(r.ppid)) kids.set(r.ppid, []); kids.get(r.ppid).push(r); }
  const out = new Map();
  const walk = parent => {
    for (const c of kids.get(parent.pid) || []) {
      if (out.has(c.pid) || c.pid === process.pid || c.created < parent.created) continue;
      out.set(c.pid, c);
      walk(c);
    }
  };
  for (const { pid, at, tol = PID_REUSE_MS } of roots) {
    const row = byPid.get(pid);
    if (row) { if (Math.abs(row.created - at) > tol) continue; if (pid !== process.pid && !out.has(pid)) out.set(pid, row); walk(row); }
    else if (deadOk) walk({ pid, created: at - tol });
  }
  return [...out.keys()];
}

export function readTable(spawn = REAL_SPAWN_SYNC) {
  if (process.platform === 'win32') {
    const ps = 'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate|ForEach-Object{if($_.CreationDate){[string]$_.ProcessId+"|"+$_.ParentProcessId+"|"+([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}}';
    const r = spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    return String(r.stdout || '').split(/\r?\n/).map(l => /^(\d+)\|(\d+)\|(\d+)$/.exec(l.trim())).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], created: +m[3] }));
  }
  const r = spawn('ps', ['-A', '-o', 'pid=,ppid=,lstart='], { encoding: 'utf8', timeout: 60000, env: { ...process.env, LC_ALL: 'C' } });
  return String(r.stdout || '').split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], created: Date.parse(m[3]) })).filter(r => Number.isFinite(r.created));
}

// ends the given pids one by one (the list already holds every descendant): through spawn('taskkill', ...) when a spawn is given, else taskkill on Windows and SIGKILL elsewhere
export function killPids(pids, spawn) {
  for (const pid of pids) {
    if (spawn) spawn('taskkill', ['/PID', String(pid), '/F']);
    else if (process.platform === 'win32') REAL_SPAWN_SYNC('taskkill', ['/PID', String(pid), '/F'], { timeout: 30000, windowsHide: true });
    else { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  }
}

const SPAWNERS = ['spawn', 'spawnSync', 'execFile', 'exec', 'fork'];
export function recordSpawns() {
  const recs = [], orig = {};
  for (const k of SPAWNERS) {
    orig[k] = cp[k];
    cp[k] = function (...a) { const r = orig[k].apply(this, a); if (r && r.pid) recs.push({ pid: r.pid, at: Date.now() }); return r; };
  }
  syncBuiltinESMExports();
  return {
    recs,
    forget(pid) { for (let i = recs.length - 1; i >= 0; i--) if (recs[i].pid === pid) recs.splice(i, 1); },   // a process the test starts on purpose outside the tree (a decoy)
    stop() { for (const k of SPAWNERS) cp[k] = orig[k]; syncBuiltinESMExports(); },
  };
}

export function sweepOwn(rec) {
  const pids = ownTree(rec.recs, readTable(), { deadOk: true });
  killPids(pids);
  return pids.length;
}

export const isUp = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// a decoy for the tests: cmd.exe that waits about two minutes and holds the text in its command line; started outside every recorded tree (the caller forgets its pid)
export function startDecoy(text, rec) {
  const c = cp.spawn('cmd.exe', ['/d', '/c', 'ping', '-n', '120', '127.0.0.1', '>nul', '&', 'rem', text], { stdio: 'ignore', windowsHide: true });
  if (rec) rec.forget(c.pid);
  return c.pid;
}
