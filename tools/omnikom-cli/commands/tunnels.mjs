// tunnels on | off | status [--at-logon]   the SOCKS tunnels (127.0.0.1:1081-1085) to our US machines, kept up by one hidden keeper per port
// No target. The machines come from gcloud (machine file key gcloudCmd); a machine that is not RUNNING is skipped, never started. A keeper is
// this file's own "tunnels keep <port> <address>": it runs ssh and reopens it 5 s after it ends. It is started by `proc keep tunnel-<port>` (machine file key procExe:
// proc.exe starts it outside every job object, so it outlives a Claude session; a detached node spawn does not) and, when its address changed, stopped by `proc stop tunnel-<port>`; no fallback. `off`, a failed check and a restart end it only by that name (a stored pid may belong to a stranger after a reboot; proc checks each process's creation time); a keeper from before proc keep (no keep name) or with no creation time on record is never killed: `off` names it "left running". `off` also ends the process tree (ParentProcessId chain) of each stored keeper pid whose CreationDate matches the record, and names every other tunnel process it sees (by command line, to name it only) as "pid <n> not ours by record: left running"; nothing is killed by name or command line. proc drops the dead keep by itself. Keepers are recorded in <machine file folder>/state/us-tunnels.json.
// Prints nothing: returns lines (exit 0 ok, 1 FAILED), or throws Usage (2) or Blocked (3). Test seams: ctx.spawn (gcloud, curl, taskkill for a recorded tree, powershell, ps, schtasks),
// OMNIKOM_TUNNEL_PORTS (default 1081-1085, the only ports off may close), OMNIKOM_TUNNEL_SSH (a script node runs in place of ssh).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { ownTree, readTable, readRows, killPids } from '../lib/owntree.mjs';
import { seenPids } from '../lib/seen.mjs';
import { machinePath, machineFilePath, procExe, BUILD_PROC } from '../lib/machine.mjs';

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const ports = env => { const [lo, hi] = (env.OMNIKOM_TUNNEL_PORTS || '1081-1085').split('-').map(Number); return { lo, hi, legacy: !env.OMNIKOM_TUNNEL_PORTS }; };
const stateFile = env => join(dirname(machineFilePath(env)), 'state', 'us-tunnels.json');
const readState = env => { try { return JSON.parse(readFileSync(stateFile(env), 'utf8')); } catch { return {}; } };
const saveState = (env, s) => { mkdirSync(dirname(stateFile(env)), { recursive: true }); writeFileSync(stateFile(env), JSON.stringify(s, null, 2)); };
const sp = (ctx, cmd, args, o = {}) => ctx.spawn(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 60000, ...o });
// A keeper is stopped only by name: proc stop checks each process's creation time before it kills, a stored pid may belong to a stranger after a reboot.
// "no live keep named X" (exit 1) is already stopped; any other failure is Blocked, because the keeper may still run.
const stop = (ctx, proc, keep) => {
  const r = sp(ctx, proc, ['stop', keep]), said = String(r.stderr || r.stdout || r.error || '').trim().split('\n')[0] || 'no answer';
  if (r.status !== 0 && !/no live keep named/.test(said)) throw new Blocked(`proc stop ${keep} failed: ${said}`, 'check with: proc kept');
};
const keepName = port => `tunnel-${port}`;
const listening = port => new Promise(ok => { const c = connect(port, '127.0.0.1'); c.setTimeout(1000); c.on('connect', () => { c.destroy(); ok(true); }); c.on('error', () => ok(false)); c.on('timeout', () => { c.destroy(); ok(false); }); });
const sshArgs = (port, addr) => ['-N', '-D', `127.0.0.1:${port}`, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-i', join(homedir(), '.ssh', 'omnikom-us-vantage'), `vantage@${addr}`];

export async function tunnelsGroup(ctx) {
  const [, verb, ...rest] = ctx.positionals;
  const env = ctx.env, { lo, hi, legacy } = ports(env), atLogon = ctx.flags['at-logon'] === true;
  if (verb === 'keep') {   // the keeper itself: never returns
    const [port, addr] = rest, [cmd, ...pre] = env.OMNIKOM_TUNNEL_SSH ? [process.execPath, env.OMNIKOM_TUNNEL_SSH] : ['ssh'];
    for (;;) {
      await new Promise(done => spawn(cmd, [...pre, ...sshArgs(port, addr)], { stdio: 'ignore', windowsHide: true }).on('exit', done).on('error', done));
      await ctx.sleep(5000);
    }
  }
  if (!['on', 'off', 'status'].includes(verb)) throw new Usage('tunnels on | off | status [--at-logon]');
  for (const f of Object.keys(ctx.flags)) if (!['at-logon', 'json'].includes(f) || (f === 'at-logon' && verb === 'status')) throw new Usage(`tunnels ${verb} takes no --${f}`);
  const task = ['/tn', 'Omnikom\\US tunnels'];
  const state = readState(env), lines = [];
  if (verb === 'off') {
    const proc = Object.values(state).some(k => k.keep) ? procExe(env) : null;
    const table = Object.values(state).some(k => Number.isFinite(k.created)) ? readTable((cmd, args, o) => sp(ctx, cmd, args, o), Object.values(state).map(k => k.pid)) : [], killed = new Set();
    for (const [port, k] of Object.entries(state)) {
      if (k.keep) stop(ctx, proc, k.keep);
      // the keeper's tree by the pid chain, from the stored pid and its stored CreationDate (a reused pid has another creation time and is not taken)
      const tree = Number.isFinite(k.created) ? ownTree([{ pid: k.pid, at: k.created, tol: 2000 }], table) : [];
      killPids(tree, (cmd, args) => sp(ctx, cmd, args));
      for (const p of tree) killed.add(p);
      if (k.keep || tree.length) lines.push(`${port} keeper stopped`);
      else lines.push(`pid ${k.pid} not ours by record (no matching creation time on record): left running`);
    }
    saveState(env, {});
    // then name (never kill) every tunnel process still visible that is not in a recorded tree
    const ps = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).join('|');
    const P = new RegExp(`-D 127\\.0\\.0\\.1:(${ps})( |$)|tunnels keep (${ps}) ` + (legacy ? '|keeper\\.ps1' : ''));
    const stored = new Set(Object.values(state).map(k => k.pid));
    for (const pid of seenPids(P, (cmd, args, o) => sp(ctx, cmd, args, o))) if (!killed.has(pid) && !stored.has(pid) && pid !== process.pid) lines.push(`pid ${pid} not ours by record: left running`);
    if (atLogon) { sp(ctx, 'schtasks', ['/delete', ...task, '/f']); lines.push('logon task removed'); }
    return result(true, 'ok', { lines });
  }
  if (verb === 'status') {
    for (const [port, k] of Object.entries(state)) lines.push(`${port} ${k.name} keeper ${alive(k.pid) ? "up" : "down"} port ${await listening(+port) ? "listening" : "closed"}`);
    return result(true, 'ok', { lines: lines.length ? lines : ['no tunnels recorded'] });
  }
  const gcloud = machinePath('gcloudCmd', 'file', env);
  const g = sp(ctx, `"${gcloud}" compute instances list --project omnikom-seo --format=json`, [], { shell: true });   // one string: node warns (DEP0190) when shell:true has an args array
  let machines = [];
  try { machines = JSON.parse(g.stdout); } catch { throw new Blocked('gcloud did not list the machines', 'sign gcloud in as the omnikom-universal service account'); }
  let ok = true;
  for (const m of machines.sort((a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true }))) {   // port order, whatever order gcloud lists
    const n = /^us-vantage-(\d+)$/.exec(m.name || ''), port = n && 1080 + +n[1];
    if (!n || port < lo || port > hi) continue;
    const addr = (((m.networkInterfaces || [])[0] || {}).accessConfigs || [])[0]?.natIP;
    if (m.status !== 'RUNNING' || !addr) { lines.push(`skipped ${m.name}: ${m.status}`); continue; }
    const k = state[port];
    if (!(k && k.addr === addr && alive(k.pid))) {
      const proc = procExe(env);
      if (k && k.keep) stop(ctx, proc, k.keep);
      else if (k && alive(k.pid)) throw new Blocked(`the keeper on port ${port} is from before proc keep (no keep name)`, 'run: omnikom tunnels off, then tunnels on');
      const why = `us-vantage SOCKS tunnel ${m.name}`;
      const kr = sp(ctx, proc, ['keep', keepName(port), '--why', why, '--', process.execPath, fileURLToPath(new URL('../omnikom.mjs', import.meta.url)), 'tunnels', 'keep', String(port), addr], { env, cwd: homedir() });
      const kept = /^kept \S+ pid (\d+)/m.exec(String(kr.stdout || ''));
      if (kr.status !== 0 || !kept) throw new Blocked(`proc keep did not start the keeper for port ${port}: ${String(kr.stderr || kr.stdout || kr.error || '').trim().split('\n')[0] || 'no answer'}`, `${BUILD_PROC}; if the name is already kept, run: proc stop ${keepName(port)}`);
      const row = process.platform === 'win32' ? readRows([Number(kept[1])], (cmd, args, o) => sp(ctx, cmd, args, o))[0] : readTable((cmd, args, o) => sp(ctx, cmd, args, o)).find(r => r.pid === Number(kept[1]));
      state[port] = { name: m.name, pid: Number(kept[1]), keep: keepName(port), addr, ...(row ? { created: row.created } : {}) };
      saveState(env, state);
    }
    let ip = '', loc = '';
    for (let i = 0; i < 10 && !(ip && loc); i++) {   // the keeper needs a moment to open the port
      if (i) await ctx.sleep(2000);
      const t = String(sp(ctx, 'curl.exe', ['-s', '-m', '10', '--socks5-hostname', `127.0.0.1:${port}`, 'https://www.cloudflare.com/cdn-cgi/trace']).stdout || '');
      ip = (/^ip=(.*)$/m.exec(t) || [])[1] || ''; loc = (/^loc=(.*)$/m.exec(t) || [])[1] || '';
    }
    if (ip === addr && loc === 'US') lines.push(`${port} ${m.name} ip=${ip} loc=${loc}`);
    else { ok = false; stop(ctx, procExe(env), state[port].keep); delete state[port]; saveState(env, state); lines.push(`FAILED ${port} ${ip ? "exits at " + ip + " loc=" + loc : "no answer through the tunnel"}`); }
  }
  if (atLogon) {
    // Register-ScheduledTask, not schtasks /create: that is "Access is denied" for a user who is not elevated. -Force replaces the one task. On battery it still runs and is never stopped.
    const reg = "$a=New-ScheduledTaskAction -Execute $env:TUNNEL_EXE -Argument $env:TUNNEL_ARGS;$t=New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME;$s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero);Register-ScheduledTask -TaskPath '\\Omnikom\\' -TaskName 'US tunnels' -Action $a -Trigger $t -Settings $s -Force|Out-Null";
    const r = sp(ctx, 'powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(reg, 'utf16le').toString('base64')], { env: { ...env, TUNNEL_EXE: process.execPath, TUNNEL_ARGS: `"${fileURLToPath(new URL('../omnikom.mjs', import.meta.url))}" tunnels on` } });
    if (r.status !== 0) { ok = false; lines.push('FAILED logon task not registered: ' + String(r.stderr || r.stdout || '').trim().split('\n')[0]); } else lines.push('logon task registered: Omnikom\\US tunnels');
  }
  return result(ok, ok ? 'ok' : 'FAILED', { lines });
}

export const tunnelsText = obj => obj.data ? obj.data.lines.join('\n') + '\n' : `ERROR ${obj.error || obj.code}\n` + (obj.unblock ? `  to unblock: ${obj.unblock}\n` : '');
