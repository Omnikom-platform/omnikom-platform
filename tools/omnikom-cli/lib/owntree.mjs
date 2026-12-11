// The pid chain: which processes are ours to end. A process is ours only when we recorded its pid (we started it, or a state file holds it) or when it descends
// from such a pid by the ParentProcessId chain. This reads ProcessId, ParentProcessId and CreationDate and nothing else: never a Name or a CommandLine, so a
// stranger with the same name or command line is never selected. Used by commands/tunnels.mjs and by the tests that end the windows and keepers they caused.
//   ownTree(roots, table, { deadOk })  the pids of the roots that are still the recorded process, and of every descendant
//   readTable(spawn)                   [{ pid, ppid, created }] of the machine (created = ms since 1970)
//   recordSpawns()                     records the pid of every process this node process starts (a seeded fault that ignores a fake spawn is recorded too)
//   sweepOwn(rec)                      ends the process tree of every recorded pid; returns how many it ended
import cp from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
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
  // never ours, whatever a record says: pid 0 and 1 (every process descends from pid 1 on Linux), this process and every ancestor of it
  const safe = new Set([0, 1, process.pid]);
  for (let cur = process.pid, row; (row = byPid.get(cur)) && !safe.has(row.ppid); cur = row.ppid) safe.add(row.ppid);
  const out = new Map();
  const walk = parent => {
    for (const c of kids.get(parent.pid) || []) {
      if (out.has(c.pid) || safe.has(c.pid) || c.created < parent.created) continue;
      out.set(c.pid, c);
      walk(c);
    }
  };
  for (const { pid, at, tol = PID_REUSE_MS } of roots) {
    if (safe.has(pid)) continue;
    const row = byPid.get(pid);
    if (row) { if (Math.abs(row.created - at) > tol) continue; if (!out.has(pid)) out.set(pid, row); walk(row); }
    else if (deadOk) walk({ pid, created: at - tol });
  }
  return [...out.keys()];
}

const psRun = (spawn, ps) => String(spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60000 }).stdout || '');
const FILETIME_EPOCH_MS = 11644473600000;
// Windows: ProcessId, ParentProcessId and CreationDate of the given pids only (a filtered query: converting the CreationDate of every process on the machine takes seconds)
export function readRows(pids, spawn = REAL_SPAWN_SYNC) {
  const rows = [], list = [...new Set(pids)].filter(Number.isInteger);
  for (let i = 0; i < list.length; i += 40) {
    const flt = list.slice(i, i + 40).map(p => 'ProcessId=' + p).join(' OR ');
    const out = psRun(spawn, 'Get-CimInstance Win32_Process -Filter "' + flt + '" -Property ProcessId,ParentProcessId,CreationDate|ForEach-Object{if($_.CreationDate){[string]$_.ProcessId+"|"+$_.ParentProcessId+"|"+$_.CreationDate.ToFileTimeUtc()}}');
    for (const l of out.split(/\r?\n/)) { const m = /^(\d+)\|(\d+)\|(\d+)$/.exec(l.trim()); if (m) rows.push({ pid: +m[1], ppid: +m[2], created: Math.round(+m[3] / 10000 - FILETIME_EPOCH_MS) }); }
  }
  return rows;
}

// Linux: ProcessId (the directory), ParentProcessId and start time (clock ticks since boot, 100 a second) from /proc/<pid>/stat and boot time from /proc/stat; null when /proc is not there (ps then answers)
function readProc() {
  try {
    const btime = +/^btime (\d+)/m.exec(readFileSync('/proc/stat', 'utf8'))[1], rows = [];
    for (const d of readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      try {
        const s = readFileSync('/proc/' + d + '/stat', 'latin1'), f = s.slice(s.lastIndexOf(')') + 2).split(' ');   // the name in () may hold spaces: fields count from the last )
        rows.push({ pid: +d, ppid: +f[1], created: btime * 1000 + +f[19] * 10 });
      } catch { /* the process ended */ }
    }
    return rows.length ? rows : null;
  } catch { return null; }
}

// -> [{ pid, ppid, created }]. With rootPids on Windows only the roots and their descendants are returned (two cheap queries: every pid with its parent, then the CreationDate of those pids);
// without rootPids, or off Windows, every process.
export function readTable(spawn = REAL_SPAWN_SYNC, rootPids) {
  if (process.platform === 'win32') {
    if (!rootPids) { const all = psRun(spawn, 'Get-CimInstance Win32_Process -Property ProcessId|ForEach-Object{[string]$_.ProcessId}'); return readRows([...all.matchAll(/^(\d+)/gm)].map(m => +m[1]), spawn); }
    // one PowerShell: every pid with its parent (no dates), the roots and their descendants picked out, then the CreationDate of those pids only
    const ps = '$all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId);$w=New-Object System.Collections.Generic.HashSet[int];foreach($r in @(' + rootPids.filter(Number.isInteger).join(',') + ')){[void]$w.Add($r)};do{$n=0;foreach($p in $all){if($w.Contains([int]$p.ParentProcessId) -and $w.Add([int]$p.ProcessId)){$n++}}}while($n);$f=(@($all|Where-Object{$w.Contains([int]$_.ProcessId)}|ForEach-Object{"ProcessId="+$_.ProcessId}) -join " OR ");if($f){Get-CimInstance Win32_Process -Filter $f -Property ProcessId,ParentProcessId,CreationDate|ForEach-Object{if($_.CreationDate){[string]$_.ProcessId+"|"+$_.ParentProcessId+"|"+$_.CreationDate.ToFileTimeUtc()}}}';
    const out = psRun(spawn, ps), rows = [];
    for (const l of out.split(/\r?\n/)) { const m = /^(\d+)\|(\d+)\|(\d+)$/.exec(l.trim()); if (m) rows.push({ pid: +m[1], ppid: +m[2], created: Math.round(+m[3] / 10000 - FILETIME_EPOCH_MS) }); }
    return rows;
  }
  const proc = readProc();
  if (proc) return proc;
  const r = spawn('ps', ['-A', '-o', 'pid=,ppid=,lstart='], { encoding: 'utf8', timeout: 60000, env: { ...process.env, LC_ALL: 'C' } });
  return String(r.stdout || '').split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], created: Date.parse(m[3]) })).filter(r => Number.isFinite(r.created));
}

// ends the given pids one by one (the list already holds every descendant): through spawn('taskkill', ...) when a spawn is given, else taskkill on Windows and SIGKILL elsewhere
export function killPids(pids, spawn) {
  for (const pid of pids) {
    if (!(pid > 1) || pid === process.pid) continue;   // never pid 0 or 1, never this process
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
  const pids = ownTree(rec.recs, readTable(undefined, rec.recs.map(r => r.pid)), { deadOk: true });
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
