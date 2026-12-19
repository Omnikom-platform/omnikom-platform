// Tests for `omnikom tunnels on | off | status` (commands/tunnels.mjs). No real machine, key or tunnel: gcloud and curl are a fake ctx.spawn, ssh is a node script
// that only sleeps (OMNIKOM_TUNNEL_SSH), and the ports are 1181-1185 (OMNIKOM_TUNNEL_PORTS), so off can never touch the real 1081-1085 or an interim keeper.
//   node tools/omnikom-cli/test/tunnels.mjs [--bail]      exit 0 = every check passed; lines start with "ok  " or "FAIL "
import { mkdtempSync, writeFileSync, rmSync, realpathSync, writeSync, readFileSync, readlinkSync, mkdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function tunnelsTests({ check, cli, CLI_ROOT, REPO_ROOT, lib }) {
  void REPO_ROOT;
  const { ownTree, readTable, killPids } = await lib('owntree.mjs'), { seenLines } = await lib('seen.mjs');
  const started = [];   // { pid, at } of every keeper the fake proc keep starts
  const root = mkdtempSync(join(tmpdir(), 'omnikom-tunnels-'));
  const tag = root.split(/[\\/]/).pop();
  const fakeSsh = join(root, 'fake-ssh.mjs');
  writeFileSync(fakeSsh, "import { appendFileSync } from 'node:fs'; appendFileSync(process.argv[1] + '.pids', process.pid + '\\n'); setInterval(() => {}, 1000);\n");   // the fake ssh records its own pid: the tests find it without reading the process table
  const machine = join(root, 'machine.json'), bare = join(root, 'bare.json'), noProc = join(root, 'noproc.json');
  const fakeProc = join(root, 'proc.exe');   // a file only: the fake spawn answers for it (the real proc.exe is laptop-only and is never run here)
  writeFileSync(fakeProc, '');
  writeFileSync(machine, JSON.stringify({ gcloudCmd: process.execPath, procExe: fakeProc }));
  writeFileSync(noProc, JSON.stringify({ gcloudCmd: process.execPath }));
  writeFileSync(bare, '{}');
  const SECRET = 'sa-secret-value-0123456789';
  const env = f => ({ OMNIKOM_MACHINE_FILE: f, OMNIKOM_TUNNEL_PORTS: '1181-1185', OMNIKOM_TUNNEL_SSH: fakeSsh, GCP_UNIVERSAL_SA_JSON: SECRET, ...Object.fromEntries(['OMNIKOM_REPO_ROOT', 'OMNIKOM_CLI_DIR'].filter(k => process.env[k]).map(k => [k, process.env[k]])) });   // the keeper is a child node: a copy of the CLI (mutants) must reach its own files
  const ADDR = { 'us-vantage-101': '10.0.0.1', 'us-vantage-103': '10.0.0.3' };
  const LIST = [
    { name: 'us-vantage-101', status: 'RUNNING', networkInterfaces: [{ accessConfigs: [{ natIP: ADDR['us-vantage-101'] }] }] },
    { name: 'us-vantage-102', status: 'TERMINATED', networkInterfaces: [{ accessConfigs: [{ natIP: '10.0.0.2' }] }] },
    { name: 'us-vantage-103', status: 'RUNNING', networkInterfaces: [{ accessConfigs: [{ natIP: ADDR['us-vantage-103'] }] }] },
  ];
  const calls = [];
  let loc = 'US', regFail = false, keepFail = false, stopFail = false;
  const exits = [];   // one promise per keeper the fake proc keep started, settled by its 'exit': an ended child stays a zombie of this process until the event loop sees it, and a sweep that never yields would count it
  const reap = async (ms = 10000) => { let t; await Promise.race([Promise.all(exits), new Promise(r => { t = setTimeout(r, ms); })]); clearTimeout(t); };   // bounded: a keeper that never exits is still there for the sweep to count
  const keeps = {};   // what the fake proc.exe holds: name -> pid of a real keeper process
  const treeKill = pid => { if (isWin) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 30000 }); else try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } };   // the whole keep, as proc stop ends it: taskkill /T on Windows; on Linux the keeper is its own process group (spawned detached) and its ssh is in it, so no ssh is orphaned, whenever it was started
  const fake = (cmd, args, opts) => {
    calls.push({ cmd, args, opts, shell: Boolean(opts && opts.shell) });
    if (/compute/.test(cmd + ' ' + args.join(' ')) && /gcloud|node/i.test(cmd)) return { status: 0, stdout: JSON.stringify([...LIST].reverse()) };
    if (cmd === fakeProc && args[0] === 'keep') {   // proc keep <name> [--why <text>] -- <cmd...>: start the command for real, outside this process, with the caller's env and cwd
      if (keepFail) return { status: 2, stdout: '', stderr: 'refused: ' + args[1] + ' is already kept' };
      const at = args.indexOf('--'), c = spawn(args[at + 1], args.slice(at + 2), { detached: true, stdio: 'ignore', windowsHide: true, env: opts.env, cwd: opts.cwd });
      c.unref(); exits.push(new Promise(res => c.once('exit', res))); keeps[args[1]] = c.pid; started.push({ pid: c.pid, at: Date.now() });
      return { status: 0, stdout: 'kept ' + args[1] + ' pid ' + c.pid + '\n' };
    }
    if (cmd === fakeProc && args[0] === 'stop' && stopFail) return { status: 5, stdout: '', stderr: 'boom: access denied' };
    if (cmd === fakeProc && args[0] === 'stop') { const pid = keeps[args[1]]; if (!pid) return { status: 1, stdout: '', stderr: 'no live keep named ' + args[1] }; treeKill(pid); delete keeps[args[1]]; return { status: 0, stdout: 'stopped ' + args[1] + '\n' }; }
    if (args[0] === 'keep' || args[0] === 'stop') return { status: 127, stdout: '', stderr: 'refused: only the fake proc.exe may keep or stop here; ' + cmd + ' is not it (a seeded fault must never reach a real process)' };
    if (cmd === 'curl.exe') { const port = Number(/:(\d+)$/.exec(args[args.indexOf('--socks5-hostname') + 1])[1]); const ip = port === 1181 ? ADDR['us-vantage-101'] : ADDR['us-vantage-103']; return { status: 0, stdout: 'fl=1\nip=' + ip + '\nloc=' + loc + '\n' }; }
    if (cmd === 'schtasks') return { status: 0, stdout: 'SUCCESS' };
    if (!isWin && cmd === 'taskkill') { try { process.kill(Number(args[1])); } catch { /* gone */ } return { status: 0, stdout: '' }; }
    if (cmd === 'powershell' && /Register-ScheduledTask/.test(Buffer.from(args[args.length - 1], 'base64').toString('utf16le'))) return regFail ? { status: 1, stdout: '', stderr: 'Access is denied' } : { status: 0, stdout: '' };
    return spawnSync(cmd, args, opts);
  };
  const run = (argv, f = machine) => cli([...argv, '--json'], env(f), { spawn: fake, sleep: () => Promise.resolve() });
  const state = () => { try { return JSON.parse(readFileSync(join(root, 'state', 'us-tunnels.json'), 'utf8')); } catch { return {}; } };
  const wait = async (fn, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 300)); } return false; };
  const isWin = process.platform === 'win32';
  // ends the process trees of the pids this test recorded (every keeper its fake proc keep started; the fake ssh processes are their children): by the pid chain, never by name or command line.
  // Returns how many it ended. The keepers are first in the list, so none restarts its ssh.
  // the fake ssh processes of this test: the descendants of the recorded keepers (the pid chain, no command line)
  // the live fake ssh processes of this test: the pids each one wrote when it started (a process the test's own keepers started), no process table read
  const sshPids = () => { let l = []; try { l = readFileSync(fakeSsh + '.pids', 'utf8').split('\n').filter(Boolean).map(Number); } catch { /* none yet */ } return l.filter(p => { try { process.kill(p, 0); return true; } catch { return false; } }); };
  // waits for every fake ssh this test started to be gone (a killed process is a zombie until its parent or init has reaped it, and a count taken at once would see it): returns the live pids at the end, [] when drained
  const drain = async (ms = 10000) => { await wait(() => sshPids().length === 0, ms); return sshPids(); };
  const sweep = () => { const pids = ownTree(started, readTable(undefined, started.map(s => s.pid)), { deadOk: true }); killPids(pids); return pids.length; };
  const killPid = pid => { if (isWin) spawnSync('taskkill', ['/PID', String(pid), '/F'], { timeout: 30000 }); else try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } };
  const t = async (name, fn) => { let ok = false, d = ''; try { const [g, i] = await fn(); ok = g === true; d = ok ? '' : JSON.stringify(i); } catch (e) { d = 'threw ' + (e && e.message); } check('tunnels: ' + name, ok, d); };
  const fromTag = (ssh) => ssh;
  void fromTag;
  try {
    let r1, ids1 = [], p1 = [];
    await t('a on starts one keeper per RUNNING machine and skips the TERMINATED one by name', async () => {
      r1 = await run(['tunnels', 'on']);
      const L = r1.json && r1.json.data && r1.json.data.lines || [];
      const s = state();
      p1 = await wait(() => { const p = sshPids(); return p.length === 2 && p; });
      ids1 = Object.values(s).map(k => k.pid);
      return [r1.exit === 0 && L.includes('1181 us-vantage-101 ip=10.0.0.1 loc=US') && L.includes('1183 us-vantage-103 ip=10.0.0.3 loc=US') && L.includes('skipped us-vantage-102: TERMINATED') && L.findIndex(l => l.startsWith('1181')) < L.findIndex(l => l.startsWith('1183')) && Object.keys(s).join() === '1181,1183' && ids1.length === 2 && p1.length === 2, { exit: r1.exit, L, s, p1 }];
    });
    await t('b a second on starts nothing new', async () => {
      const r = await run(['tunnels', 'on']);
      const ids2 = Object.values(state()).map(k => k.pid);
      const p = sshPids();
      return [r.exit === 0 && JSON.stringify(ids2) === JSON.stringify(ids1) && JSON.stringify(p.sort()) === JSON.stringify([...p1].sort()), { exit: r.exit, ids1, ids2, p1, p }];
    });
    await t('c a killed ssh is started again by its keeper within 10 s', async () => {
      killPid(p1[0]);
      const back = await wait(() => { const p = sshPids(); return p.length === 2 && !p.includes(p1[0]) && p; }, 10000);
      return [Boolean(back), { back, p1, now: sshPids(), killed: p1[0], keepers: Object.values(state()).map(k => [k.pid, (() => { try { process.kill(k.pid, 0); return 'up'; } catch { return 'down'; } })()]) }];
    });
    await t('status prints one line per port', async () => {
      const r = await run(['tunnels', 'status']);
      const L = r.json && r.json.data && r.json.data.lines || [];
      return [r.exit === 0 && L.length === 2 && /^1181 us-vantage-101 keeper up/.test(L[0]), L];
    });
    await t('d off leaves no keeper and no ssh', async () => {
      const r = await run(['tunnels', 'off']);
      const gone = await wait(() => sshPids().length === 0 && ids1.every(pid => { try { process.kill(pid, 0); return false; } catch { return true; } }), 8000);
      return [r.exit === 0 && gone && Object.keys(state()).length === 0, { exit: r.exit, ssh: sshPids(), ids1 }];
    });
    await t('e the gcloud path comes from the machine file; a missing key is Blocked, exit 3', async () => {
      const r = await run(['tunnels', 'on'], bare);
      const used = calls.filter(c => /compute/.test(c.cmd + ' ' + c.args.join(' '))).map(c => c.cmd.split(' compute')[0]);
      const shellWithArgs = calls.filter(c => c.shell && c.args.length > 0).length;   // node prints DEP0190 on every such call
      await run(['tunnels', 'off']);
      return [r.exit === 3 && r.json.code === 'BLOCKED' && /gcloudCmd/.test(r.json.error) && used.length > 0 && used.every(c => c === '"' + process.execPath + '"') && shellWithArgs === 0, { exit: r.exit, err: r.json && r.json.error, used, shellWithArgs }];
    });
    await t('f no output holds an env value or the ssh key path', async () => {
      const outs = [await run(['tunnels', 'on']), await run(['tunnels', 'status']), await run(['tunnels', 'off'])].map(r => r.all).join('\n');
      return [!outs.includes(SECRET) && !outs.includes('omnikom-us-vantage') && !/PRIVATE KEY/.test(outs), outs.slice(0, 200)];
    });
    await t('g a port that does not exit in the US is closed and FAILED, exit 1', async () => {
      loc = 'DE';
      const r = await run(['tunnels', 'on']);
      loc = 'US';
      const L = r.json && r.json.data && r.json.data.lines || [];
      await run(['tunnels', 'off']);
      return [r.exit === 1 && L.filter(l => l.startsWith('FAILED 118')).length === 2 && L.every(l => !l.startsWith('118')), L];
    });
    await t('i a keeper does not hold the folder it was started from (a worktree can be removed while tunnels are up)', async () => {
      const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), 'omnikom-tunnels-cwd-'));
      process.chdir(dir);
      let r, rm = '', cwds = [];
      const real = realpathSync(dir);
      try { r = await run(['tunnels', 'on']); } finally { process.chdir(home); }
      // Windows: a folder that a keeper holds cannot be removed. Linux can remove it, so read each keeper's own cwd there.
      if (isWin) { try { rmSync(dir, { recursive: true }); } catch (e) { rm = e.code || String(e); } }
      else cwds = Object.values(state()).map(k => { try { return readlinkSync('/proc/' + k.pid + '/cwd'); } catch { return '?'; } });
      await run(['tunnels', 'off']);
      rmSync(dir, { recursive: true, force: true });
      return [r.exit === 0 && rm === '' && cwds.every(c => c !== '?' && c !== real) && (isWin || cwds.length === 2), { exit: r.exit, rm, cwds, dir }];
    });
    await t('j a keeper runs the CLI file it was started from (code\\main when run from code\\main), not another folder', async () => {
      // a decoy: a process of another folder whose command line looks like a keeper (what a second tunnels suite beside this one leaves). It is started and ended here, and must not be counted.
      const decoy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', join(root, 'elsewhere', 'omnikom.mjs'), 'tunnels', 'keep', '1189', '10.9.9.9'], { stdio: 'ignore', windowsHide: true });
      let r, lines = [];
      try {
        r = await run(['tunnels', 'on']);
        const mine = Object.values(keeps);   // the pids of the keepers this run started
        lines = seenLines(/ tunnels keep 118/).filter(p => mine.includes(p.pid)).map(p => p.cmd).filter(x => x.includes('omnikom.mjs'));   // read to compare, never to kill
      } finally { killPid(decoy.pid); }
      await run(['tunnels', 'off']);
      return [r.exit === 0 && lines.length >= 2 && lines.every(l => l.toLowerCase().includes(resolve(CLI_ROOT, 'omnikom.mjs').toLowerCase())), { exit: r.exit, lines, want: resolve(CLI_ROOT, 'omnikom.mjs') }];
    });
    await t('k a keeper is started by proc keep with exactly these arguments, in the home folder, with the caller env', async () => {
      calls.length = 0;
      const r = await run(['tunnels', 'on']);
      const k = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'keep');
      const want = port => ['keep', 'tunnel-' + port, '--why', 'us-vantage SOCKS tunnel us-vantage-' + (port - 1080), '--', process.execPath, resolve(CLI_ROOT, 'omnikom.mjs'), 'tunnels', 'keep', String(port), port === 1181 ? '10.0.0.1' : '10.0.0.3'];
      const detached = calls.filter(c => c.opts && c.opts.detached).length;
      const ok = r.exit === 0 && k.length === 2 && JSON.stringify(k[0].args) === JSON.stringify(want(1181)) && JSON.stringify(k[1].args) === JSON.stringify(want(1183)) && k.every(c => c.opts.cwd === homedir() && c.opts.env.OMNIKOM_TUNNEL_PORTS === '1181-1185' && c.opts.env.GCP_UNIVERSAL_SA_JSON === SECRET) && detached === 0;
      await run(['tunnels', 'off']);
      return [ok, { exit: r.exit, k: k.map(c => c.args), want: want(1181) }];
    });
    await t('l the state pid is the pid that proc keep printed, and the state remembers the keep', async () => {
      await run(['tunnels', 'on']);
      const s = state();
      const ok = Object.keys(s).join() === '1181,1183' && s[1181].pid === keeps['tunnel-1181'] && s[1183].pid === keeps['tunnel-1183'] && Number.isInteger(s[1181].pid) && s[1181].keep === 'tunnel-1181';
      await run(['tunnels', 'off']);
      return [ok, { s, keeps }];
    });
    await t('m a restart (new address) stops the old keep by name, not by pid, and starts a new one', async () => {
      await run(['tunnels', 'on']);
      const old = state()[1181].pid;
      // both fake ssh are really up before the restart (the keeper needs a moment to start its ssh: a stop that came first would leave nothing to orphan, and the outcome would depend on that timing)
      const before = await wait(() => { const p = sshPids(); return p.length === 2 && p; });
      calls.length = 0;
      ADDR['us-vantage-101'] = '10.0.0.9'; LIST[0].networkInterfaces[0].accessConfigs[0].natIP = '10.0.0.9';
      const r = await run(['tunnels', 'on']);
      ADDR['us-vantage-101'] = '10.0.0.1'; LIST[0].networkInterfaces[0].accessConfigs[0].natIP = '10.0.0.1';
      const stops = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'stop').map(c => c.args.join(' '));
      const kills = calls.filter(c => c.cmd === 'taskkill').map(c => c.args[1]);
      const s = state(), gone = await wait(() => { try { process.kill(old, 0); return false; } catch { return true; } }, 8000);
      // the stopped keeper takes its ssh with it (proc stop ends the whole keep): exactly one of the two ssh from before is gone, the other keeper's is untouched, and the new keeper has its own
      const after = await wait(() => { const p = sshPids(); return p.length === 2 && before && before.filter(x => p.includes(x)).length === 1 && p; });
      await run(['tunnels', 'off']);
      return [r.exit === 0 && JSON.stringify(stops) === JSON.stringify(['stop tunnel-1181']) && !kills.includes(String(old)) && gone && Boolean(before) && Boolean(after) && s[1181].addr === '10.0.0.9' && s[1181].pid !== old, { exit: r.exit, stops, kills, old, s, before, after: after || sshPids() }];
    });
    const stranger = () => { const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', windowsHide: true }); c.unref(); return c.pid; };   // a live process of this test that is not a keeper and matches no keeper pattern
    const up = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const putState = o => { mkdirSync(join(root, 'state'), { recursive: true }); writeFileSync(join(root, 'state', 'us-tunnels.json'), JSON.stringify(o)); };
    await t('n a keeper with no keep name (state from before proc keep) is never killed by its pid: on is Blocked naming tunnels off, and the process lives', async () => {
      const old = stranger();
      putState({ 1181: { name: 'us-vantage-101', pid: old, addr: '10.0.0.5' } });
      calls.length = 0;
      const r = await run(['tunnels', 'on']);
      const stops = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'stop').length;
      const kills = calls.filter(c => c.cmd === 'taskkill').map(c => c.args[1]);
      const lived = up(old);
      killPid(old);
      return [r.exit === 3 && /tunnels off/.test(r.json.unblock + r.json.error) && stops === 0 && !kills.includes(String(old)) && lived, { exit: r.exit, err: r.json && r.json.error, unblock: r.json && r.json.unblock, stops, kills, old, lived }];
    });
    await t('r off never kills a stored pid: a state pid that belongs to a stranger (after a reboot) survives, a kept name proc does not know counts as already stopped, and the stop was proc stop <name>', async () => {
      const a = stranger(), b = stranger();
      putState({ 1181: { name: 'us-vantage-101', pid: a, keep: 'tunnel-1181', addr: '10.0.0.1' }, 1183: { name: 'us-vantage-103', pid: b, addr: '10.0.0.3' } });
      calls.length = 0;
      const r = await run(['tunnels', 'off']);
      const stops = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'stop').map(c => c.args.join(' '));
      const kills = calls.filter(c => c.cmd === 'taskkill').map(c => c.args[1]);
      const lived = [up(a), up(b)];
      killPid(a); killPid(b);
      return [r.exit === 0 && lived[0] && lived[1] && JSON.stringify(stops) === JSON.stringify(['stop tunnel-1181']) && !kills.includes(String(a)) && !kills.includes(String(b)) && Object.keys(state()).length === 0, { exit: r.exit, err: r.json && r.json.error, lived, stops, kills, a, b }];
    });
    await t('s off stops every recorded keeper as proc stop tunnel-<port>', async () => {
      await run(['tunnels', 'on']);
      const ids = Object.values(state()).map(k => k.pid);
      calls.length = 0;
      const r = await run(['tunnels', 'off']);
      const stops = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'stop').map(c => c.args.join(' '));
      const gone = await wait(() => ids.every(pid => !up(pid)), 8000);
      return [r.exit === 0 && JSON.stringify(stops) === JSON.stringify(['stop tunnel-1181', 'stop tunnel-1183']) && gone, { exit: r.exit, stops, ids }];
    });
    await t('t a failed check stops the keeper as proc stop tunnel-<port>, with no taskkill', async () => {
      loc = 'DE'; calls.length = 0;
      const r = await run(['tunnels', 'on']);
      loc = 'US';
      const stops = calls.filter(c => c.cmd === fakeProc && c.args[0] === 'stop').map(c => c.args.join(' '));
      const kills = calls.filter(c => c.cmd === 'taskkill').length;
      await run(['tunnels', 'off']);
      return [r.exit === 1 && JSON.stringify(stops) === JSON.stringify(['stop tunnel-1181', 'stop tunnel-1183']) && kills === 0 && Object.keys(state()).length === 0, { exit: r.exit, stops, kills }];
    });
    await t('u a proc stop that fails for another reason than "no live keep named" is Blocked, exit 3, and the state is kept (the keeper may still run)', async () => {
      await run(['tunnels', 'on']);
      const before = Object.keys(state()).join();
      stopFail = true;
      const r = await run(['tunnels', 'off']);
      stopFail = false;
      const after = Object.keys(state()).join();
      await run(['tunnels', 'off']);
      return [r.exit === 3 && r.json.code === 'BLOCKED' && /proc stop tunnel-1181/.test(r.json.error) && /boom/.test(r.json.error) && after === before, { exit: r.exit, err: r.json && r.json.error, before, after }];
    });
    await t('o no procExe in the machine file is Blocked, exit 3, naming the key and build.cmd; no keeper starts and nothing is spawned detached', async () => {
      await reap();
      const left = await drain();   // what an earlier case ended is gone before this one counts
      calls.length = 0;
      const r = await run(['tunnels', 'on'], noProc);
      const started = calls.filter(c => (c.opts && c.opts.detached) || c.args.includes('keep')).length;
      await run(['tunnels', 'off']);
      return [r.exit === 3 && r.json.code === 'BLOCKED' && /procExe/.test(r.json.error) && /build\.cmd/.test(r.json.unblock) && started === 0 && left.length === 0 && sshPids().length === 0 && Object.keys(state()).length === 0, { exit: r.exit, err: r.json && r.json.error, unblock: r.json && r.json.unblock, started, left, ssh: sshPids() }];
    });
    await t('p a proc keep that fails is Blocked, exit 3, with no pid recorded and no fallback keeper', async () => {
      await reap();
      const left = await drain();
      keepFail = true;
      const r = await run(['tunnels', 'on']);
      keepFail = false;
      const ssh = sshPids().length, st = Object.keys(state()).length;
      await run(['tunnels', 'off']);
      return [r.exit === 3 && r.json.code === 'BLOCKED' && /proc keep/.test(r.json.error) && /already kept/.test(r.json.error) && left.length === 0 && ssh === 0 && st === 0, { exit: r.exit, err: r.json && r.json.error, left, ssh, st }];
    });
    await t('h --at-logon registers one task Omnikom\\US tunnels, off --at-logon deletes it; an unknown verb is usage', async () => {
      calls.length = 0;
      const a = await run(['tunnels', 'on', '--at-logon']);
      const reg = calls.find(x => x.cmd === 'powershell' && /Register-ScheduledTask/.test(Buffer.from(x.args[x.args.length - 1], 'base64').toString('utf16le')));
      const script = reg ? Buffer.from(reg.args[reg.args.length - 1], 'base64').toString('utf16le') : '';
      const c = calls.find(x => x.cmd === 'schtasks' && x.args[0] === '/create');   // schtasks /create is Access denied for a non-elevated user: the task is registered with Register-ScheduledTask
      const b = await run(['tunnels', 'off', '--at-logon']);
      const d = calls.find(x => x.cmd === 'schtasks' && x.args[0] === '/delete');
      const u = await run(['tunnels', 'sideways']);
      return [a.exit === 0 && !c && reg && /-AtLogOn/.test(script) && /-Force/.test(script) && /-AllowStartIfOnBatteries/.test(script) && /'US tunnels'/.test(script) && /Omnikom/.test(script) && reg.opts.env.TUNNEL_ARGS.toLowerCase() === ('"' + resolve(CLI_ROOT, 'omnikom.mjs') + '" tunnels on').toLowerCase() && reg.opts.env.TUNNEL_EXE === process.execPath && b.exit === 0 && d && d.args.includes('Omnikom\\US tunnels') && u.exit === 2, { reg: Boolean(reg), args: reg && reg.opts.env.TUNNEL_ARGS, want: resolve(CLI_ROOT, 'omnikom.mjs'), c, d, u: u.exit }];
    });
    await t('o ownTree on a fake process table: descendants found, a same-name stranger not found, a reused pid not found', async () => {
      const T0 = 1e12, table = [{ pid: 10, ppid: 1, created: T0 }, { pid: 11, ppid: 10, created: T0 + 5 }, { pid: 12, ppid: 11, created: T0 + 9 }, { pid: 20, ppid: 1, created: T0 + 3 }, { pid: 13, ppid: 10, created: T0 - 100 }, { pid: 30, ppid: 99, created: T0 + 50 }];
      const a = ownTree([{ pid: 10, at: T0 }], table).sort((x, y) => x - y), b = ownTree([{ pid: 10, at: T0 + 60000 }], table), c = ownTree([{ pid: 99, at: T0 + 40 }], table), d = ownTree([{ pid: 99, at: T0 + 40 }], table, { deadOk: true }), e = ownTree([{ pid: 99, at: T0 + 60000 }], table, { deadOk: true });
      return [JSON.stringify([a, b, c, d, e]) === JSON.stringify([[10, 11, 12], [], [], [30], []]), { a, b, c, d, e }];   // 20 (same name, other tree) and 13 (older than its parent) are never taken
    });
    await t('o2 a fake Linux table where pid 1 is the root of everything: pid 1 is never taken, nor this process or an ancestor of it; a recorded child with its own child is', async () => {
      const T0 = 1e12, me = process.pid, table = [{ pid: 1, ppid: 0, created: T0 - 9e6 }, { pid: 500, ppid: 1, created: T0 }, { pid: 501, ppid: 500, created: T0 + 5 }, { pid: 502, ppid: 501, created: T0 + 9 }, { pid: 700, ppid: 1, created: T0 }, { pid: me, ppid: 700, created: T0 + 20 }, { pid: 701, ppid: me, created: T0 + 30 }];
      const a = ownTree([{ pid: 1, at: T0 - 9e6 }], table), b = ownTree([{ pid: 500, at: T0 }], table).sort((x, y) => x - y), c = ownTree([{ pid: 700, at: T0 }], table), d = ownTree([{ pid: me, at: T0 + 20 }], table), e = ownTree([{ pid: 1, at: T0 - 9e6 }], table, { deadOk: true });
      return [JSON.stringify([a, b, c, d, e]) === JSON.stringify([[], [500, 501, 502], [], [], []]), { a, b, c, d, e }];   // 700 is an ancestor of this process, me is this process: never ours
    });
    await t('o3 a real child and its real child are found by the pid chain of the machine (Windows CIM, Linux /proc), pid 1 and this process are not', async () => {
      const kid = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); console.log(c.pid); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      try {
        const grand = Number(await new Promise(ok => { let s = ''; kid.stdout.on('data', d => { s += d; if (s.includes('\n')) ok(s.trim()); }); setTimeout(() => ok(''), 15000); }));
        const found = ownTree([{ pid: kid.pid, at: Date.now() }], readTable(undefined, [kid.pid]));
        return [Number.isInteger(grand) && grand > 1 && found.includes(kid.pid) && found.includes(grand) && !found.includes(1) && !found.includes(process.pid), { kid: kid.pid, grand, found }];
      } finally { killPids([kid.pid]); }
    });
    await t('u off ends a stored pid whose CreationDate matches, names an unrecorded tunnel process "not ours by record: left running" and never kills it', async () => {
      const own = stranger();
      const decoy = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '-D', '127.0.0.1:1181'], { detached: true, stdio: 'ignore', windowsHide: true }); decoy.unref();   // the same command line as an ssh of port 1181, outside every recorded tree
      try {
        const row = await wait(() => readTable(undefined, [own]).find(r => r.pid === own));
        putState({ 1181: { name: 'us-vantage-101', pid: own, created: row.created, addr: '10.0.0.1' } });
        const r = await run(['tunnels', 'off']);
        const L = (r.json && r.json.data && r.json.data.lines) || [];
        const ownGone = await wait(() => !up(own), 8000), lived = up(decoy.pid);
        return [r.exit === 0 && ownGone && lived && L.includes(`pid ${decoy.pid} not ours by record: left running`) && L.includes('1181 keeper stopped'), { exit: r.exit, ownGone, lived, L, decoy: decoy.pid }];
      } finally { killPid(own); killPid(decoy.pid); }
    });
    await t('w off never ends a stored pid whose CreationDate differs from the record (a reused pid): it lives and is named left running', async () => {
      const own = stranger();
      try {
        const row = await wait(() => readTable(undefined, [own]).find(r => r.pid === own));
        putState({ 1181: { name: 'us-vantage-101', pid: own, created: row.created + 3600000, addr: '10.0.0.1' } });
        const r = await run(['tunnels', 'off']);
        const L = (r.json && r.json.data && r.json.data.lines) || [];
        return [r.exit === 0 && up(own) && L.some(l => l.startsWith(`pid ${own} not ours by record`) && l.endsWith('left running')), { exit: r.exit, L }];
      } finally { killPid(own); }
    });
    await t('h2 a logon task that cannot be registered is FAILED with the reason, exit 1', async () => {
      regFail = true;
      const a = await run(['tunnels', 'on', '--at-logon']);
      regFail = false;
      const L = a.json && a.json.data && a.json.data.lines || [];
      await run(['tunnels', 'off']);
      return [a.exit === 1 && L.some(l => /^FAILED logon task not registered: Access is denied/.test(l)), L];
    });
    await t('q after off, no keeper and no fake ssh of this test is left running (a seeded fault must not leave a keeper that loops on ssh forever)', async () => {
      await run(['tunnels', 'off']);
      await reap();
      const pids = ownTree(started, readTable(undefined, started.map(s => s.pid)), { deadOk: true });
      const kid = new Set(started.map(s => s.pid));
      // measurement for CI (Linux): per swept pid its /proc state letter, ppid, who that parent is, whether the parent lives, and its command line; read before the kill
      const what = pids.map(p => {
        if (isWin) return String(p);
        let st = '?', pp = -1, cmd = '';
        try { const s = readFileSync('/proc/' + p + '/stat', 'latin1'), f = s.slice(s.lastIndexOf(')') + 2).split(' '); st = f[0]; pp = +f[1]; } catch { /* gone */ }
        try { cmd = readFileSync('/proc/' + p + '/cmdline', 'latin1').split('\0').join(' ').trim(); } catch { /* gone */ }
        let alive = false; try { process.kill(pp, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; }
        return { pid: p, state: st, ppid: pp, parent: pp === process.pid ? 'this test process' : kid.has(pp) ? 'a keeper the test started' : pp === 1 ? 'pid 1' : 'other', parentAlive: alive, cmd };
      });
      killPids(pids);
      return [pids.length === 0, { swept: pids.length, what }];
    });
  } finally {
    await run(['tunnels', 'off']).catch(() => {});
    await reap();
    sweep();   // a mutant that breaks off, or a failing check, must not leave a keeper behind: kill every keeper and fake ssh that this test's CLI copy started
    rmSync(root, { recursive: true, force: true });
  }
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (isMain) {
  const cliDir = process.env.OMNIKOM_CLI_DIR ? resolve(process.env.OMNIKOM_CLI_DIR) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  process.env.OMNIKOM_CLI_DIR = cliDir;
  const repoRoot = process.env.OMNIKOM_REPO_ROOT ? resolve(process.env.OMNIKOM_REPO_ROOT) : resolve(cliDir, '..', '..');
  const at = f => import(pathToFileURL(join(cliDir, f)).href);
  const { makeCheck } = await at('test/mutate-run.mjs');
  const { cli } = await at('test/harness.mjs');
  const say = text => { try { writeSync(1, text); } catch { process.stdout.write(text); } };
  const { check, counts } = makeCheck({ bail: process.argv.includes('--bail'), timed: false, out: line => say(line + '\n') });
  await tunnelsTests({ check, cli, CLI_ROOT: cliDir, REPO_ROOT: repoRoot, lib: f => at(join('lib', f)) });
  const c = counts();
  say(c.total - c.failed + ' of ' + c.total + ' checks passed, ' + c.failed + ' FAILED\n');
  process.exit(c.failed ? 1 : 0);
}
