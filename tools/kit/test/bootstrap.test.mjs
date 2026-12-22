// T-A0: bootstrap.ps1 offline, on stub tools under the test's own dir (no download, no HKCU write, no task change).
import { existsSync, readFileSync, mkdirSync, cpSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { put } from './lib.mjs';
import { hostLock, HOST_LOCK } from './e2e.test.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'bootstrap.ps1');
const PS = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const OUT = { node: 'v24.22.1', git: 'git version 2.56.1.windows.2', gh: 'gh version 2.92.0 (2026-11-01)', gitleaks: '8.30.1', claude: '2.1.352 (Claude Code)' };

// one stub .cmd per tool that prints its version; git forwards every other call to the real git
function stubs(D, which, over = {}) {
  const dir = join(D, 'stub'); mkdirSync(dir, { recursive: true });
  const wherever = spawnSync('where', ['git'], { encoding: 'utf8', timeout: 20000 }).stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const realGit = wherever.find(p => existsSync(join(dirname(p), 'git-upload-pack.exe'))) || wherever[0];
  for (const n of which) {
    const v = over[n] || OUT[n];
    if (n === 'git') put(join(D, 'stub', 'git.cmd'), '@echo off\r\nif "%1"=="--version" (echo ' + v + ' & exit /b 0)\r\n"' + realGit + '" %*\r\n');
    else put(join(D, 'stub', n + '.cmd'), '@echo off\r\necho ' + v + '\r\n');
  }
  // the real git's own sh and friends: a local fetch forks sh
  let root = dirname(realGit);
  while (root !== dirname(root) && !existsSync(join(root, 'usr', 'bin', 'sh.exe'))) root = dirname(root);
  if (!which.includes('git')) return dir;   // git absent stays absent
  const up = wherever.map(p => dirname(p)).find(d => existsSync(join(d, 'git-upload-pack.exe')));   // a local fetch runs it
  return dir + ';' + join(root, 'usr', 'bin') + ';' + up;
}
const ps = (ctx, extra, dir) => {
  const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Workspace', join(ctx.dir, 'ws'), '-NoSignIn', '-ToolsRoot', join(ctx.dir, 'tools'), ...extra],
    { encoding: 'utf8', timeout: 180000, env: { ...ctx.env, KIT_BOOTSTRAP_OFFLINE: '1', KIT_BOOTSTRAP_TEST_PATH: dir } });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
};
const hkcu = () => spawnSync('reg', ['query', 'HKCU\\Environment'], { encoding: 'utf8', timeout: 30000 }).stdout;
const gitq = (cwd, a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd, encoding: 'utf8', timeout: 60000 });

export const tests = [
  // T-A0 compares all of HKCU\Environment before and after: a T-H1 of another kit run adds then removes its probe value there, so T-A0
  // holds T-H1's host-probe lock (red 5 of 7 times with T-H1 started 3-7 s apart, 2026-12-21)
  { id: 'T-A0', needs: ['git'], async run(ctx) {
    const lock = await hostLock(join(tmpdir(), HOST_LOCK));
    try { await a0(ctx); } finally { lock.release(); }
  } },
  // T-A0b runs Assert-Exit under powershell.exe (CI's Linux runner: exit null), so it is Windows only
  { id: 'T-A0b', needs: [], windowsOnly: true, async run(ctx) { await a0b(ctx); } },
];

async function a0(ctx) {
    const before = hkcu();
    const text = readFileSync(SCRIPT, 'utf8');
    // B7b: the task is removed only when the test path is empty, like the HKCU writes
    ctx.ok(/if \(-not \$env:KIT_BOOTSTRAP_TEST_PATH -and [^\r\n]*\{ Unregister-ScheduledTask/.test(text), 'B7b Unregister-ScheduledTask is not guarded by -not $env:KIT_BOOTSTRAP_TEST_PATH on its line');
    // B12 (S15): update and hourly --register run only behind the test-path guard (the real second-run lines are T-U5's); the guard is the block's first line
    { const b = /^# B12[^\r\n]*\r?\n(?:#[^\r\n]*\r?\n)*(if \(-not \$env:KIT_BOOTSTRAP_TEST_PATH\) \{[\s\S]*?)\r?\n\r?\n# B11/m.exec(text);
      ctx.ok(b && /\$kit update/.test(b[1]) && /hourly --register/.test(b[1]), 'B12 block (guard line, update, hourly --register) not found');
      const n = (s, re) => (s.match(re) || []).length;
      ctx.eq(n(text, /\$kit update\b/g), n(b[1], /\$kit update\b/g), 'a node $kit update line lies outside the B12 guard');
      ctx.eq(n(text, /hourly --register/g), n(b[1], /hourly --register/g), 'hourly --register lies outside the B12 guard'); }
    // B2 installs claude with Anthropic's official installer on the latest channel (owner 2026-12-20 10:55 PM, HEAD 10:56 PM)
    ctx.ok(text.includes("Invoke-WebRequest 'https://claude.ai/install.ps1'"), 'B2 does not fetch https://claude.ai/install.ps1');
    ctx.ok(/-File \$inst latest;/.test(text), 'B2 install.ps1 argument is not latest');
    // node v20 -> blocked at B1-node, whatever else is on the path
    let r = ps(ctx, [], stubs(ctx.dir, ['node'], { node: 'v20.0.0' }));
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B1-node/.test(r.out), 'v20 node: exit ' + r.status + ' ' + r.out.slice(0, 300));
    // node current, git absent -> B1-git
    r = ps(ctx, [], stubs(ctx.dir, ['node']));
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B1-git/.test(r.out), 'git absent: exit ' + r.status + ' ' + r.out.slice(0, 300));
    // usage
    r = ps(ctx, ['-Ref', 'abc'], stubs(ctx.dir, ['node']));
    ctx.ok(r.status === 2 && /usage/.test(r.out), '-Ref abc: exit ' + r.status + ' ' + r.out.slice(0, 300));
    // every tool current + a fixture profile and a fixture main without tools/kit -> B5-kit
    const dir = stubs(ctx.dir, ['node', 'git', 'gh', 'gitleaks', 'claude']);
    const prof = join(ctx.dir, 'prof'), pbare = join(ctx.dir, 'prof.git');
    put(join(prof, 'README.md'), 'profile\n');
    gitq(ctx.dir, ['init', '-q', '-b', 'main', prof]); gitq(prof, ['add', '.']); gitq(prof, ['commit', '-q', '-m', 'p']);
    gitq(ctx.dir, ['clone', '-q', '--bare', prof, pbare]);
    const main = join(ctx.dir, 'ws', 'code', 'main'), mbare = join(ctx.dir, 'main.git');
    put(join(main, 'README.md'), 'main\n');
    gitq(ctx.dir, ['init', '-q', '-b', 'master', main]); gitq(main, ['add', '.']); gitq(main, ['commit', '-q', '-m', 'm']);
    gitq(ctx.dir, ['clone', '-q', '--bare', main, mbare]);
    gitq(main, ['remote', 'add', 'backup-gh', mbare]); gitq(main, ['fetch', '-q', 'backup-gh', 'master']);
    gitq(main, ['branch', '-u', 'backup-gh/master', 'master']);
    r = ps(ctx, ['-ProfileBundle', pbare], dir);
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B5-kit/.test(r.out), 'no tools/kit: exit ' + r.status + ' ' + r.out.slice(-500));
    // B7c: the fixture main gets the worktree's tools/kit (and the lib it imports), the profile a stub setup.ps1 + a lock; npm is a recording stub
    const toolsDir = join(dirname(SCRIPT), '..');
    cpSync(join(toolsDir, 'kit'), join(main, 'tools', 'kit'), { recursive: true, filter: s => !/[\\/]kit[\\/]test([\\/]|$)/.test(s) });
    cpSync(join(toolsDir, 'omnikom-cli', 'lib'), join(main, 'tools', 'omnikom-cli', 'lib'), { recursive: true });
    put(join(main, 'tools', 'icm', 'index.mjs'), '// stub: node is a recording stub here\n');
    gitq(main, ['add', '.']); gitq(main, ['commit', '-q', '-m', 'kit']); gitq(main, ['push', '-q', 'backup-gh', 'master']);
    const LOCKED = '3.7.5';
    const ran = join(ctx.dir, 'setup-ran.txt');   // B7 runs the profile's setup.ps1: the stub leaves a mark
    put(join(prof, 'bootstrap', 'setup.ps1'), "Set-Content -Path '" + ran + "' -Value ran\r\nexit 0\r\n");
    put(join(prof, 'package.json'), '{"name":"fx","version":"1.0.0"}\n');
    put(join(prof, 'package-lock.json'), '{"name":"fx","lockfileVersion":3,"packages":{"":{"name":"fx"},"node_modules/@huggingface/transformers":{"version":"' + LOCKED + '"}}}\n');
    gitq(prof, ['add', '.']); gitq(prof, ['commit', '-q', '-m', 'deps']); gitq(prof, ['push', '-q', pbare, 'main']);
    put(join(ctx.dir, 'stub', 'powershell.cmd'), '@"' + PS + '" %*\r\n');   // the stub PATH has no System32: B7's powershell is the real one
    const rec = join(ctx.dir, 'npm-calls.txt');
    put(join(ctx.dir, 'stub', 'npm.cmd'), '@echo off\r\necho %*>> "' + rec + '"\r\nexit /b 0\r\n');
    const calls = () => (existsSync(rec) ? readFileSync(rec, 'utf8') : '').split(/\r?\n/).map(s => s.replace(/"/g, '').trim()).filter(Boolean);
    // B5-icm: icm/ is not committed (S25c), so the fresh code/main gets its index from its own generator; the node stub records its arguments
    const nodeRec = join(ctx.dir, 'node-calls.txt');
    put(join(ctx.dir, 'stub', 'node.cmd'), '@echo off\r\necho %*>> "' + nodeRec + '"\r\necho ' + OUT.node + '\r\n');
    r = ps(ctx, ['-ProfileBundle', pbare], dir);
    ctx.eq((readFileSync(nodeRec, 'utf8').match(/tools\\icm\\index\.mjs"? --quiet/g) || []).length, 1, 'the fresh code/main never made its icm index: ' + readFileSync(nodeRec, 'utf8'));
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B8-pack/.test(r.out), 'B7c run: exit ' + r.status + ' ' + r.out.slice(-600));
    ctx.ok(existsSync(ran), 'B7 never ran the profile setup.ps1: ' + r.out.slice(-600));
    ctx.eq(calls().map(s => s.toLowerCase()), [('ci --prefix ' + join(ctx.dir, '.claude') + ' --ignore-scripts --no-audit --no-fund').toLowerCase()], 'npm calls on the first run');
    // second run, the locked version already in node_modules: no npm call, no "installed" (C11, Y8)
    put(join(ctx.dir, '.claude', 'node_modules', '@huggingface', 'transformers', 'package.json'), '{"version":"' + LOCKED + '"}\n');
    r = ps(ctx, ['-ProfileBundle', pbare], dir);
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B8-pack/.test(r.out), 'second run: exit ' + r.status + ' ' + r.out.slice(-600));
    ctx.ok(/npm deps present/.test(r.out), 'second run lacks "npm deps present": ' + r.out.slice(-600));
    ctx.ok(!/installed/.test(r.out), 'second run prints "installed": ' + r.out.slice(-600));
    ctx.eq(calls().length, 1, 'npm was called again on the second run');
    // third run: the lock bumps another package (S12a: sharp, protobufjs, semver) and keeps transformers: npm ci runs again; a lock entry
    // for another OS ("optional": true) that npm never installs does not count as missing
    const lock2 = { name: 'fx', lockfileVersion: 3, packages: { '': { name: 'fx' }, 'node_modules/@huggingface/transformers': { version: LOCKED },
      'node_modules/@img/sharp-linux-x64': { version: '0.35.6', optional: true, os: ['linux'] }, 'node_modules/sharp': { version: '0.35.6' } } };
    put(join(prof, 'package-lock.json'), JSON.stringify(lock2, null, 2) + '\n');
    gitq(prof, ['add', '.']); gitq(prof, ['commit', '-q', '-m', 'bump sharp']); gitq(prof, ['push', '-q', pbare, 'main']);
    put(join(ctx.dir, '.claude', 'node_modules', 'sharp', 'package.json'), '{"name":"sharp","version":"0.34.5"}\n');
    r = ps(ctx, ['-ProfileBundle', pbare], dir);
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B8-pack/.test(r.out), 'third run: exit ' + r.status + ' ' + r.out.slice(-600));
    ctx.eq(calls().length, 2, 'npm ci not run again when the lock bumped sharp but kept transformers');
    // fourth run, every locked package present at its version: skipped again
    put(join(ctx.dir, '.claude', 'node_modules', 'sharp', 'package.json'), '{"name":"sharp","version":"0.35.6"}\n');
    r = ps(ctx, ['-ProfileBundle', pbare], dir);
    ctx.ok(r.status === 3 && /npm deps present/.test(r.out), 'fourth run lacks "npm deps present": exit ' + r.status + ' ' + r.out.slice(-600));
    ctx.eq(calls().length, 2, 'npm called on the fourth run (all locked versions present)');
    // B8a (S16): without -HeadPack the offline run skips the Drive install and starts nothing; with -HeadPack there is no B8a line at all
    ctx.ok(/SKIP B8a-drive \(offline test\)/.test(r.out), 'fourth run lacks "SKIP B8a-drive (offline test)": ' + r.out.slice(-600));
    ctx.ok(!/ONE CLICK: sign in to Google|GoogleDriveSetup|drive present/.test(r.out), 'offline run reached the Drive installer: ' + r.out.slice(-600));
    r = ps(ctx, ['-ProfileBundle', pbare, '-HeadPack', join(ctx.dir, 'none.json.gz')], dir);
    ctx.ok(!/B8a/.test(r.out), 'a B8a line with -HeadPack set: ' + r.out.slice(-600));
    // S16b: B7's program missing (no powershell on the stub PATH, B6 left exit 0): B7 blocks and names it, never passes on the stale code
    renameSync(join(ctx.dir, 'stub', 'powershell.cmd'), join(ctx.dir, 'stub', 'powershell.cmd.off'));
    r = ps(ctx, ['-ProfileBundle', pbare, '-HeadPack', join(ctx.dir, 'none.json.gz')], dir);
    renameSync(join(ctx.dir, 'stub', 'powershell.cmd.off'), join(ctx.dir, 'stub', 'powershell.cmd'));
    ctx.ok(r.status === 3 && /BLOCKED kit bootstrap B7-setup : powershell not found/.test(r.out) && !/B8-pack/.test(r.out), 'B7 with powershell missing: exit ' + r.status + ' ' + r.out.slice(-600));
    ctx.eq(hkcu(), before, 'HKCU\\Environment changed');
}

// T-A0b (S16b): Assert-Exit blocks when the command never ran (not found); a stale $LASTEXITCODE never counts
async function a0b(ctx) {
  const text = readFileSync(SCRIPT, 'utf8');
  const sb = text.split(/\r?\n/).find(l => l.startsWith('function Stop-Blocked'));
  const all = text.split(/\r?\n/), a0 = all.findIndex(l => l.startsWith('function Assert-Exit')), a1 = all.findIndex(l => l.startsWith('function Update-PathNow'));
  const ae = a0 >= 0 && a1 > a0 ? all.slice(a0, a1).join('\r\n') : '';   // the whole function, up to the next one
  ctx.ok(sb && ae, 'bootstrap.ps1 lost Stop-Blocked or Assert-Exit');
  // every step that uses Assert-Exit goes through the one function (the callers are listed here)
  const steps = ['B2-claude', 'B3-gh', 'B4-profile', 'B5-main', 'B6-keys', 'B7-setup', 'B7b-pull-only', 'B7c-npm', 'B8a-drive', 'B9-claude', 'B10-doctor'];
  for (const s of steps) ctx.ok(new RegExp("Assert-Exit '" + s + "'").test(text), 'no Assert-Exit caller for ' + s);
  ctx.eq(text.split(/\r?\n/).filter(l => /^function Assert-Exit/.test(l)).length, 1, 'Assert-Exit defined more than once');
  const run = (name, body) => {
    const f = join(ctx.dir, 'ae-' + name + '.ps1');
    put(f, "$ErrorActionPreference = 'Continue'\r\n" + sb + '\r\n' + ae + '\r\n' + body + '\r\n');
    const r = spawnSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { encoding: 'utf8', timeout: 60000, env: ctx.env });
    return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
  };
  // a missing command after a clean exit 0 (stale $LASTEXITCODE = 0): blocked, never passed
  let r = run('missing', "cmd /c exit 0\r\nkit-no-such-program-s16b --x\r\nAssert-Exit 'S1' 'install it'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 3 && /BLOCKED kit bootstrap S1 : kit-no-such-program-s16b not found/.test(r.out) && !/PASSED/.test(r.out), 'missing command after exit 0: exit ' + r.status + ' ' + r.out.slice(0, 400));
  // the call operator form (B2, B7, B8a)
  r = run('amp', "cmd /c exit 0\r\n& kit-no-such-program-s16b -File x; Assert-Exit 'S2' 'u'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 3 && /BLOCKED kit bootstrap S2 : kit-no-such-program-s16b not found/.test(r.out) && !/PASSED/.test(r.out), 'call operator, missing: exit ' + r.status + ' ' + r.out.slice(0, 400));
  // a stale non-zero code from an earlier command: the block names the missing command, not "exit 7"
  r = run('stale', "cmd /c exit 7\r\nkit-no-such-program-s16b\r\nAssert-Exit 'S3' 'u'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 3 && /S3 : kit-no-such-program-s16b not found/.test(r.out), 'stale exit 7 then missing: exit ' + r.status + ' ' + r.out.slice(0, 400));
  // an earlier missing command that already blocked or was handled never blocks a later real success
  r = run('old', "kit-no-such-program-s16b 2>$null\r\n$null = $Error.Clear()\r\ncmd /c exit 0\r\nAssert-Exit 'S4' 'u'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 0 && /PASSED/.test(r.out), 'control, command ran, exit 0: exit ' + r.status + ' ' + r.out.slice(0, 400));
  // control: a real non-zero exit still blocks with its code
  r = run('exit7', "cmd /c exit 7\r\nAssert-Exit 'S5' 'u'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 3 && /S5 : exit 7/.test(r.out) && !/PASSED/.test(r.out), 'control exit 7: exit ' + r.status + ' ' + r.out.slice(0, 400));
  // a missing command seen at one step is cleared once checked: the next step that ran passes
  r = run('twice', "cmd /c exit 0\r\nGet-Command kit-no-such-program-s16b -ErrorAction SilentlyContinue | Out-Null\r\nAssert-Exit 'S6' 'u'\r\nWrite-Host 'PASSED'");
  ctx.ok(r.status === 0 && /PASSED/.test(r.out), 'Get-Command probe with SilentlyContinue must not block: exit ' + r.status + ' ' + r.out.slice(0, 400));
}
