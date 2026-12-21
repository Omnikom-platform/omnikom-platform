// e2e.mjs: the end-to-end test of the kit in Windows Sandbox, host side (plan sec. 6).
//   node tools/kit/e2e/e2e.mjs run --ref <master|40-hex> --kit <KIT> [--mutate C0,C2,...]
// Exit: 0 SANDBOX PASS and HOST PASS | 1 a FAIL | 2 usage | 3 BLOCKED (a sandbox is open; never killed by name; the VERDICT lists the processes)
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, copyFileSync, existsSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'cli.mjs');
const MAIN_URL = 'https://github.com/Omnikom-platform/omnikom-platform.git';
const KNOWN_IN = ['cortex-os.bundle', 'head-pack.json.gz', 'params.json', 'run-e2e.ps1'];
const MUTABLE = Array.from({ length: 14 }, (_, i) => 'C' + i).filter(c => c !== 'C1');
export const isSandboxProc = n => /^WindowsSandbox/i.test(n);   // detection only, never a kill (S5 sets the names S0 records)
// cmd start with verbatim args: the .wsb path has spaces (E:\Omnikom Platform\...), so it goes quoted
export const sandboxStartArgs = wsb => ['/c', 'start', '""', '"' + wsb + '"'];
const MIN = 60000;

export function renderWsb(template, kit) { return template.split('<KIT>').join(String(kit).replace(/\//g, '\\').replace(/\\+$/, '')); }

// the sandbox verdict from result-<stamp>.log: -> { pass, text }
export function judgeSandbox(log, mutate = []) {
  log = String(log).replace(/^\uFEFF/, ''); // PowerShell writes the log with a BOM: without this C0 (line 1) was never counted
  const rows = log.split(/\r?\n/).map(l => /^(PASS|FAIL) (C\d+)\b/.exec(l)).filter(Boolean);
  // a PASS line with no evidence text tells the owner nothing: it fails, for every check
  const bare = log.split(/\r?\n/).map(l => /^PASS (C\d+)\s*$/.exec(l)).filter(Boolean).map(m => m[1]);
  if (bare.length) return { pass: false, text: 'SANDBOX FAIL no evidence ' + bare.join(',') };
  const failed = rows.filter(r => r[1] === 'FAIL').map(r => r[2]).sort(), passed = rows.length - failed.length;
  if (mutate.length) {
    // a plant that threw ("FAIL Cn plant failed: ...") was never caught by its check
    const crashed = log.split(/\r?\n/).map(l => /^FAIL (C\d+) plant failed:/.exec(l)).filter(Boolean).map(m => m[1]);
    const want = [...mutate].sort(); const ok = rows.length === 14 && !crashed.length && JSON.stringify(failed) === JSON.stringify(want);
    return { pass: ok, text: 'SANDBOX ' + (ok ? 'PASS' : 'FAIL') + ' mutate ' + failed.length + ' of ' + want.length + ' planted checks failed (' + failed.join(',') + ')' + (crashed.length ? '; plant failed: ' + crashed.join(',') : '') };
  }
  const ok = rows.length === 14 && failed.length === 0 && /SANDBOX PASS 14\/14/.test(log);
  return { pass: ok, text: 'SANDBOX ' + (ok ? 'PASS 14/14' : 'FAIL ' + passed + '/14') };
}

// polls until test() or the cap; -> true when test() held
async function waitFor(test, deps, capMs, stepMs) {
  const end = deps.now() + capMs;
  for (;;) { if (test()) return true; if (deps.now() >= end) return false; await deps.sleep(stepMs); }
}

export function realDeps() {
  return {
    exec: (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20 * MIN, maxBuffer: 64 * 1024 * 1024, ...opts }); return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }; },
    listProcs: () => { const r = spawnSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 60000 }); return (r.stdout || '').split(/\r?\n/).map(l => (/^"([^"]+)"/.exec(l) || [])[1]).filter(Boolean); },
    startSandbox: wsb => { const c = spawn('cmd', sandboxStartArgs(wsb), { windowsVerbatimArguments: true, stdio: 'ignore', detached: true }); c.unref(); },
    sleep: ms => new Promise(r => setTimeout(r, ms)), now: () => Date.now(),
    hostSnap: async () => (await import('./host-snap.mjs')).snap(),
  };
}

export async function run(argv, deps = realDeps(), io = { say: l => process.stdout.write(l + '\n') }) {
  const say = io.say, hs = deps.hostSnap;
  const flags = {}; const [verb, ...rest] = argv;
  for (let i = 0; i < rest.length; i += 2) flags[(rest[i] || '').replace(/^--/, '')] = rest[i + 1];
  const mutate = flags.mutate ? flags.mutate.split(',') : [];
  if (verb !== 'run' || !flags.kit || !(flags.ref === 'master' || /^[0-9a-f]{40}$/.test(flags.ref || '')) || mutate.some(c => !MUTABLE.includes(c))) {
    say('usage: e2e.mjs run --ref <master|40-hex> --kit <KIT> [--mutate ' + MUTABLE.join(',') + ']'); return 2;
  }
  const kit = flags.kit, inDir = join(kit, 'e2e', 'in'), outDir = join(kit, 'e2e', 'out');
  const sandboxOpen = () => deps.listProcs().filter(isSandboxProc);
  // 1. a sandbox process running = exit 3; make in and out; remove only the 4 known names
  const open = sandboxOpen();
  if (open.length) { say('BLOCKED a sandbox is open: ' + open.join(', ')); return 3; }
  mkdirSync(inDir, { recursive: true }); mkdirSync(outDir, { recursive: true });
  for (const n of KNOWN_IN) rmSync(join(inDir, n), { force: true });
  const stamp = new Date(deps.now()).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let before = null, sandbox = { pass: false, text: 'SANDBOX FAIL not run' }, blocked = null;
  try {
    // 2. host before
    before = await hs(); writeFileSync(join(outDir, 'host-before-' + stamp + '.json'), JSON.stringify(before) + '\n');
    // 3. bundle of ~/.claude main, verified
    const home = process.env.USERPROFILE || process.env.HOME, claude = join(home, '.claude');
    const bundle = join(inDir, 'cortex-os.bundle');
    let r = deps.exec('git', ['-C', claude, 'bundle', 'create', bundle, 'main']); if (r.status !== 0) throw new Error('git bundle create exit ' + r.status);
    r = deps.exec('git', ['bundle', 'verify', bundle]); if (r.status !== 0) throw new Error('git bundle verify exit ' + r.status);
    const profileSha = deps.exec('git', ['-C', claude, 'rev-parse', 'main']).stdout.trim();
    // 4. the pack
    const packFile = join(inDir, 'head-pack.json.gz');
    r = deps.exec('node', [CLI, 'pack', '--out', packFile, '--json']); if (r.status !== 0) throw new Error('kit pack exit ' + r.status);
    const info = JSON.parse(r.stdout.trim().split('\n').pop());
    // 5. params.json, run-e2e.ps1, the .wsb
    let mainSha = flags.ref;
    if (flags.ref === 'master') { r = deps.exec('git', ['ls-remote', MAIN_URL, 'refs/heads/master']); mainSha = r.stdout.split(/\s+/)[0]; if (!/^[0-9a-f]{40}$/.test(mainSha)) throw new Error('ls-remote master gave no sha'); }
    const packSha256 = createHash('sha256').update(readFileSync(packFile)).digest('hex');
    writeFileSync(join(inDir, 'params.json'), JSON.stringify({ ref: flags.ref, mainSha, profileSha, packSha256, positionSha256: info.positionSha256, positionLastLine: info.positionLastLine, stamp, mutate }, null, 2) + '\n');
    copyFileSync(join(HERE, 'run-e2e.ps1'), join(inDir, 'run-e2e.ps1'));
    const wsb = join(kit, 'e2e', 'kit-e2e.wsb'); writeFileSync(wsb, renderWsb(readFileSync(join(HERE, 'kit-e2e.wsb.template'), 'utf8'), kit));
    // 6. start, wait for done (90 min cap), then for no sandbox process (10 min cap); never kill by name
    deps.startSandbox(wsb);
    const done = join(outDir, 'done-' + stamp + '.txt');
    const got = await waitFor(() => existsSync(done), deps, 90 * MIN, 10000);
    if (got) sandbox = judgeSandbox(readFileSync(done, 'utf8'), mutate); else sandbox = { pass: false, text: 'SANDBOX FAIL timeout' };
    if (!(await waitFor(() => sandboxOpen().length === 0, deps, 10 * MIN, 10000))) blocked = sandboxOpen();
  } catch (e) { sandbox = { pass: false, text: 'SANDBOX FAIL setup: ' + String(e.message).slice(0, 300) }; }
  finally {
    // 7. always: remove the bundle and the pack, host after, compare, VERDICT
    for (const n of ['cortex-os.bundle', 'head-pack.json.gz']) { try { rmSync(join(inDir, n), { force: true }); } catch { /* verdict says */ } }
    let host = { pass: false, diffs: ['no host snapshot before'] };
    try { const after = await hs(); writeFileSync(join(outDir, 'host-after-' + stamp + '.json'), JSON.stringify(after) + '\n'); if (before) host = (await import('./host-snap.mjs')).compare(before, after); } catch (e) { host = { pass: false, diffs: ['host snapshot failed: ' + e.message] }; }
    const lines = [];
    if (blocked) lines.push('BLOCKED sandbox still open', 'processes: ' + blocked.join(', '));
    lines.push(sandbox.text + '; HOST ' + (host.pass ? 'PASS' : 'FAIL'), ...host.diffs.map(d => '  host diff ' + d));
    writeFileSync(join(outDir, 'VERDICT-' + stamp + '.txt'), lines.join('\n') + '\n');
    for (const l of lines) say(l);
    sandbox.exit = blocked ? 3 : (sandbox.pass && host.pass ? 0 : 1);
  }
  return sandbox.exit;
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(await run(process.argv.slice(2)));
