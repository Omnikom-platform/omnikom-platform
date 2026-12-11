// Names processes, never ends them: the pids whose command line matches re. tunnels off prints "pid <n> not ours by record: left running" for each one
// that is not in its own tree. Nothing in this file kills; the kill list comes from lib/owntree.mjs, which never reads a command line.
import cp from 'node:child_process';

// [{ pid, cmd }] of the processes whose command line matches re
export function seenLines(re, spawn = cp.spawnSync) {
  const win = process.platform === 'win32';
  const ps = 'Get-CimInstance Win32_Process -Property ProcessId,CommandLine|ForEach-Object{[string]$_.ProcessId+"|"+$_.CommandLine}';
  const r = win ? spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    : spawn('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 60000 });
  return String(r.stdout || '').split(/\r?\n/).map(l => (win ? /^(\d+)\|(.*)$/ : /^\s*(\d+)\s+(.*)$/).exec(l)).filter(m => m && re.test(m[2]) && +m[1] !== process.pid).map(m => ({ pid: +m[1], cmd: m[2] }));
}
export const seenPids = (re, spawn) => seenLines(re, spawn).map(x => x.pid);
