// T-W1, T-W2, T-H1, T-H2: the sandbox config lint, the "never kill, BLOCKED" wait, the host-snap compare and its one-run-at-a-time lock.
// Nothing here starts Windows Sandbox: T-W1 reads the template text, T-W2 runs e2e.mjs with fake deps, T-H1 touches only its two probes.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const E2E = join(HERE, '..', 'e2e');
const KIT = 'C:\\fixture\\KIT-X';

// the lint of a rendered .wsb: -> list of faults (empty = clean)
export function lintWsb(xml, kit, userprofile) {
  const bad = [];
  const maps = [...xml.matchAll(/<MappedFolder>([\s\S]*?)<\/MappedFolder>/g)].map(m => ({
    host: (/<HostFolder>([\s\S]*?)<\/HostFolder>/.exec(m[1]) || [])[1], ro: (/<ReadOnly>([\s\S]*?)<\/ReadOnly>/.exec(m[1]) || [])[1],
  }));
  if (maps.length !== 2) bad.push('maps: ' + maps.length + ' (want 2)');
  const writable = maps.filter(m => m.ro !== 'true');
  if (writable.length !== 1 || writable[0].ro !== 'false' || writable[0].host !== kit + '\\e2e\\out') bad.push('writable maps: ' + JSON.stringify(writable) + ' (want only ' + kit + '\\e2e\\out)');
  const inMap = maps.find(m => m.host === kit + '\\e2e\\in');
  if (!inMap || inMap.ro !== 'true') bad.push('e2e\\in is not ReadOnly=true');
  const low = h => String(h).replace(/\//g, '\\').toLowerCase();
  const never = [low(userprofile) + '\\.claude', '.secrets', 'creds and accounts login', 'film', '.tools', 'code\\main'];
  for (const m of maps) for (const n of never) if (low(m.host).includes(n)) bad.push('HostFolder ' + m.host + ' names ' + n);
  if (!/<Networking>Enable<\/Networking>/.test(xml)) bad.push('Networking is not Enable');
  if (!/<ClipboardRedirection>Disable<\/ClipboardRedirection>/.test(xml)) bad.push('ClipboardRedirection is not Disable');
  if (xml.includes('<KIT>')) bad.push('unrendered <KIT>');
  return bad;
}

const ref40 = 'a'.repeat(40);

export const tests = [
  { id: 'T-W1', async run(ctx) {
    const { renderWsb } = await import('../e2e/e2e.mjs');
    const tpl = readFileSync(join(E2E, 'kit-e2e.wsb.template'), 'utf8');
    const xml = renderWsb(tpl, KIT);
    const bad = lintWsb(xml, KIT, ctx.real.USERPROFILE);
    ctx.eq(bad, [], 'rendered .wsb lint');
    ctx.ok(xml.includes('C:\\kit-in') && xml.includes('C:\\kit-out') && xml.includes('-File C:\\kit-in\\run-e2e.ps1'), 'sandbox folders and LogonCommand');
    // the lint itself must see a broken file
    ctx.ok(lintWsb(xml.replace('<ReadOnly>true</ReadOnly>', '<ReadOnly>false</ReadOnly>'), KIT, ctx.real.USERPROFILE).length > 0, 'lint missed a writable e2e\\in');
    ctx.ok(lintWsb(xml.replace(KIT + '\\e2e\\in', ctx.real.USERPROFILE + '\\.claude'), KIT, ctx.real.USERPROFILE).length > 0, 'lint missed a host map of ~/.claude');
  } },

  // e2e.mjs step 6: the sandbox is still open after the 10-minute wait -> VERDICT "BLOCKED sandbox still open" + process list, exit 3, nothing killed
  { id: 'T-W2', async run(ctx) {
    const { run } = await import('../e2e/e2e.mjs');
    const kit = join(ctx.dir, 'kit'); mkdirSync(kit, { recursive: true });
    const killed = []; let clock = Date.UTC(2026, 11, 20, 12, 0, 0); let polls = 0;
    const out = join(kit, 'e2e', 'out');
    const deps = {
      exec(cmd, args) {
        const a = args.join(' ');
        if (cmd === 'git' && /bundle create/.test(a)) { writeFileSync(args[args.indexOf('create') + 1], 'bundle'); return { status: 0, stdout: '' }; }
        if (cmd === 'git' && /rev-parse/.test(a)) return { status: 0, stdout: ref40 + '\n' };
        if (cmd === 'node' && /pack/.test(a)) { writeFileSync(args[args.indexOf('--out') + 1], 'pack'); return { status: 0, stdout: JSON.stringify({ sha256: 'b'.repeat(64), positionSha256: 'c'.repeat(64), positionLastLine: 'last line' }) + '\n' }; }
        return { status: 0, stdout: '' };
      },
      listProcs() { polls++; return polls === 1 ? [] : ['WindowsSandboxClient.exe', 'WindowsSandboxRemoteSession.exe']; },
      startSandbox() { writeFileSync(join(out, 'done-' + new Date(clock).toISOString().replace(/[-:T]/g, '').slice(0, 14) + '.txt'), 'SANDBOX PASS 14/14\n'); },
      sleep: async ms => { clock += ms; },
      now: () => clock,
      hostSnap: () => ({ eTop: ['a'] }),
      kill: p => killed.push(p),
    };
    const lines = []; const code = await run(['run', '--ref', ref40, '--kit', kit], deps, { say: l => lines.push(l) });
    ctx.eq(code, 3, 'exit code');
    ctx.eq(killed, [], 'a process was killed');
    const v = readdirSync(out).filter(n => n.startsWith('VERDICT-'));
    ctx.eq(v.length, 1, 'VERDICT files');
    const text = readFileSync(join(out, v[0]), 'utf8');
    ctx.ok(/^BLOCKED sandbox still open/.test(text) && text.includes('WindowsSandboxClient.exe') && text.includes('WindowsSandboxRemoteSession.exe'), 'VERDICT text: ' + text.slice(0, 300));
    ctx.ok(!existsSync(join(kit, 'e2e', 'in', 'cortex-os.bundle')) && !existsSync(join(kit, 'e2e', 'in', 'head-pack.json.gz')), 'step 7 did not remove the bundle and the pack');
    // step 6 starts the .wsb by cmd start: the path has spaces (E:\Omnikom Platform\...), so it goes quoted
    const { sandboxStartArgs } = await import('../e2e/e2e.mjs');
    ctx.eq(sandboxStartArgs('E:\\A B\\kit-e2e.wsb'), ['/c', 'start', '""', '"E:\\A B\\kit-e2e.wsb"'], 'cmd start args for a .wsb path with a space');
    // an open sandbox at the start = exit 3 before anything is made
    const kit2 = join(ctx.dir, 'kit2'); mkdirSync(kit2);
    const c2 = await run(['run', '--ref', ref40, '--kit', kit2], { ...deps, listProcs: () => ['WindowsSandbox.exe'] }, { say: () => {} });
    ctx.ok(c2 === 3 && !existsSync(join(kit2, 'e2e', 'out')), 'start with a sandbox open: exit ' + c2);
  } },

  // T-H1 writes two probes at FIXED names on the real host (E:\ file, HKCU value) and compares two whole-host snaps: a second kit run doing
  // the same at once saw the other run's probe in its snap (red 4 times on 2026-12-21). One lock directory in the real temp dir lets one run
  // through at a time; a lock of a dead pid or older than 10 minutes is taken over.
  { id: 'T-H1', async run(ctx) {
    const lock = await hostLock(join(tmpdir(), HOST_LOCK));
    try { await hostProbe(ctx, lock.tookOver); } finally { lock.release(); }
  } },

  // T-H2: the T-H1 lock alone (any OS): one holder at a time when six runs meet a stale lock at the same instant; an empty stale lock dir is
  // taken over; a live fresh holder is waited for; release leaves no lock dir.
  { id: 'T-H2', async run(ctx) {
    const lock = join(ctx.dir, 'h2.lock'), log = join(ctx.dir, 'h2.log');
    const dead = spawnSync(process.execPath, ['-e', '0'], { timeout: 30000 }).pid;
    const child = join(ctx.dir, 'h2-child.mjs');
    writeFileSync(child, "import { hostLock } from " + JSON.stringify(pathToFileURL(join(HERE, 'e2e.test.mjs')).href) + ";\n" +
      "import { appendFileSync } from 'node:fs';\nconst [lock, log, at] = process.argv.slice(2);\nwhile (Date.now() < Number(at)) { /* meet at one instant */ }\n" +
      "const l = await hostLock(lock, { pollMs: 20, waitMs: 60000 });\nappendFileSync(log, 'in\\n');\nconst t = Date.now() + 100; while (Date.now() < t) { /* hold */ }\n" +
      "appendFileSync(log, 'out\\n');\nl.release();\n");
    for (let round = 0; round < 3; round++) {
      mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(dead)); writeFileSync(log, '');
      const at = String(Date.now() + 2500);
      const errs = [];
      const kids = Array.from({ length: 6 }, () => new Promise(res => { const p = spawn(process.execPath, [child, lock, log, at], { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', d => { e += d; }); p.on('exit', code => { if (code) errs.push(e.slice(0, 300)); res(code); }); }));
      const codes = await Promise.all(kids);
      const seq = readFileSync(log, 'utf8').split('\n').filter(Boolean);
      ctx.ok(codes.every(c => c === 0) && seq.length === 12 && seq.every((s, i) => s === (i % 2 ? 'out' : 'in')), 'round ' + round + ': two holders at once (or a run failed): exits ' + codes.join(',') + ' log ' + seq.join(',') + ' ' + errs.join(' | '));
      ctx.ok(!existsSync(lock) && !existsSync(lock + '.takeover'), 'round ' + round + ': a lock dir was left');
    }
    mkdirSync(lock); utimesSync(lock, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    let got = null; try { got = await hostLock(lock, { pollMs: 20, waitMs: 3000 }); } catch (e) { got = e; }
    ctx.ok(got && got.tookOver === true, 'an empty lock dir 60 s old (a run killed before it wrote its pid) was not taken over: ' + (got && got.message));
    if (got && got.release) got.release();
    mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(process.pid));
    let waited = null; try { await hostLock(lock, { pollMs: 20, waitMs: 300 }); } catch (e) { waited = e.message; }
    ctx.ok(/waited/.test(String(waited)), 'a live fresh holder was taken over: ' + waited);
    rmSync(lock, { recursive: true, force: true });
  } },

  // run-e2e.ps1 (sandbox side, not run in S4): C2 minima = the kit's pins, one version line per tool (gh --version prints a
  // second line with the release URL), the PATH re-read after C1's bootstrap, C8 runs %USERPROFILE%\.omnikom-kit\kit.cmd
  { id: 'T-W3', async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const minLine = lines.find(l => l.startsWith('$min = @{'));
    ctx.ok(minLine, 'run-e2e.ps1 has no $min line');
    const stub = join(ctx.dir, 'stub'); mkdirSync(stub, { recursive: true });
    const cmd = (n, ...out) => writeFileSync(join(stub, n + '.cmd'), '@echo off\r\n' + out.map(o => 'echo ' + o).join('\r\n') + '\r\n');
    cmd('git', 'git version 2.56.1.windows.2'); cmd('gh', 'gh version 2.92.0 (2026-04-28)', 'https://github.com/cli/cli/releases/tag/v2.92.0');
    cmd('gitleaks', '8.30.1'); cmd('claude', '2.1.341 (Claude Code)');
    const sys = process.env.SystemRoot || 'C:\\Windows';
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toUpperCase() === 'PATH') delete env[k];
    env.Path = [stub, join(sys, 'System32'), join(sys, 'System32', 'WindowsPowerShell', 'v1.0')].join(';');
    const versions = nodeOut => {
      cmd('node', nodeOut);
      const script = [fn('Ver'), fn('Get-ToolVersions'), minLine, "Get-ToolVersions | ForEach-Object { $_.n + '|' + $_.v + '|' + [bool]($_.v -and $_.v -ge $min[$_.n]) }"].join('\n');
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
      return (r.stdout || '').split(/\r?\n/).filter(Boolean);
    };
    ctx.eq(versions('v24.22.1'), ['node|24.22.1|True', 'git|2.56.1|True', 'gh|2.92.0|True', 'gitleaks|8.30.1|True', 'claude|2.1.341|True'], 'C2 at the pinned versions');
    ctx.eq(versions('v24.0.0')[0], 'node|24.0.0|False', 'C2 node 24.0.0 (below 24.22.1)');
    const c1 = lines.findIndex(l => l.startsWith("Check 'C1'")), c2 = lines.findIndex(l => l.startsWith("Check 'C2'"));
    ctx.ok(c1 > 0 && c2 > c1 && lines.slice(c1, c2).some(l => l.trim() === 'Update-PathNow'), 'PATH is not re-read from the registry between C1 (bootstrap installs git, node, gh, claude) and C2');
    const c8 = lines.slice(lines.findIndex(l => l.startsWith("Check 'C8'")), lines.findIndex(l => l.startsWith('# C9'))).join('\n');
    ctx.ok(c8.includes("Join-Path $env:USERPROFILE '.omnikom-kit\\kit.cmd'") && !c8.includes('Get-Command'), 'C8 must run %USERPROFILE%\\.omnikom-kit\\kit.cmd only: ' + c8.slice(0, 300));
  } },
  // run-e2e.ps1 C6 (fix3): the plant and undo run on a profile with no MEMORY.md (the sandbox has none before the pack lands):
  // C6 must still write exactly one PASS/FAIL line with the check's own evidence, the undo must not throw, and the file must be
  // as before afterwards. A plant that throws writes "FAIL <id> plant failed: ..." and judgeSandbox never counts that as caught.
  { id: 'T-W4', async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith('$memKey = ')), b = lines.findIndex((l, i) => i > a && l.startsWith('} { '));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C6 block');
    const c6 = lines.slice(a, b + 1).join('\n');
    const sha = createHash('sha256').update('hello').digest('hex');
    // a complete fixture (the pack list names MEMORY.md = "hello", the agents file is there): unplanted, C6 PASSes
    const run = (name, mut, present, block = c6) => {
      const root = join(ctx.dir, name); mkdirSync(root, { recursive: true });
      const claude = join(root, 'home', '.claude'), ws = join(root, 'ws');
      mkdirSync(join(ws, '.claude', 'agents'), { recursive: true }); writeFileSync(join(ws, '.claude', 'agents', 'tools-builder.md'), 'agent');
      const memDir = join(claude, 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory'); mkdirSync(claude, { recursive: true });
      const mem = join(memDir, 'MEMORY.md'), list = join(root, 'list.txt'), log = join(root, 'result.log');
      writeFileSync(list, 'memory|MEMORY.md|' + sha + '\n');
      if (present) { mkdirSync(memDir, { recursive: true }); writeFileSync(mem, 'hello'); }
      const q = s => "'" + s.replace(/'/g, "''") + "'";
      const script = [`$mut = @(${mut}); $log = ${q(log)}; $passed = 0; $claude = ${q(claude)}; $ws = ${q(ws)}; $listFile = ${q(list)}`, fn('Add-Line'), fn('Need'), fn('Check'), block].join('\n');
      // a PSModulePath inherited from a pwsh 7 parent hides Get-FileHash from Windows PowerShell 5.1: let 5.1 use its own
      const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
      const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '') : '';
      const rows = out.split(/\r?\n/).filter(l => /^(PASS|FAIL) C6\b/.test(l));
      return { out, rows, err: String(r.stdout || '') + String(r.stderr || ''), exists: existsSync(mem), text: existsSync(mem) ? readFileSync(mem, 'utf8') : null };
    };
    const base = run('w-base', '', true);
    ctx.ok(base.rows.length === 1 && /^PASS C6 1 entries equal/.test(base.rows[0]), 'unplanted C6 on the complete fixture: ' + base.out + base.err.slice(0, 300));
    const abs = run('w-absent', "'C6'", false);
    ctx.eq(abs.rows, ['FAIL C6 sha differs: memory MEMORY.md'], 'C6 planted, MEMORY.md absent: one FAIL line with the check\'s own evidence (' + abs.err.slice(0, 200) + ')');
    ctx.ok(!/NOTE undo of C6/.test(abs.out), 'C6 undo threw with MEMORY.md absent: ' + abs.out.slice(0, 300));
    ctx.ok(!abs.exists, 'the plant left a MEMORY.md behind');
    const pre = run('w-present', "'C6'", true);
    ctx.eq(pre.rows, ['FAIL C6 sha differs: memory MEMORY.md'], 'C6 planted, MEMORY.md present');
    ctx.ok(!/NOTE undo of C6/.test(pre.out), 'C6 undo threw with MEMORY.md present: ' + pre.out.slice(0, 300));
    ctx.eq(pre.text, 'hello', 'undo did not restore MEMORY.md byte for byte');
    const crash = run('w-crash', "'C6'", true, "Check 'C6' { throw 'boom' } { 'evidence' } $null");
    ctx.ok(crash.rows.length === 1 && /^FAIL C6 plant failed: boom/.test(crash.rows[0]), 'a plant that throws: ' + crash.out.slice(0, 300));
    // the mutate verdict: C6's own FAIL counts as caught, a plant that failed never does
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const mutate = Array.from({ length: 14 }, (_, i) => 'C' + i).filter(c => c !== 'C1');
    const rest = Array.from({ length: 14 }, (_, i) => 'C' + i).filter(c => c !== 'C6').map(c => (c === 'C1' ? 'PASS ' : 'FAIL ') + c + ' x');
    ctx.ok(judgeSandbox([...rest, pre.rows[0]].join('\n'), mutate).pass === true, 'judgeSandbox: C6 with its own evidence must count as caught');
    const j = judgeSandbox([...rest, crash.rows[0] || 'FAIL C6 boom'].join('\n'), mutate);
    ctx.ok(j.pass === false, 'judgeSandbox counted a failed plant as caught: ' + j.text);
  } },
  // T-W5: the real run 2 log (2026-12-21) starts with a BOM; the judge must still count C0 (13 of 13)
  { id: 'T-W5', async run(ctx) {
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const lines = [
  "FAIL C0 write to C:\\kit-out\\w.txt succeeded",
  "PASS C1 bootstrap exit 0",
  "FAIL C2 node 20.0.0 below 24.22.1 (line: v20.0.0)",
  "FAIL C3 1 dirty line(s): M CLAUDE.md",
  "FAIL C4 HEAD 81e6a4b7f44344686cae4e0b13d49c3dcd925c4a != ref d26f5488ace1aed3725d6e02d76b13d336ffee11",
  "FAIL C5 D:/ value in key(s) x",
  "FAIL C6 sha differs: memory MEMORY.md",
  "FAIL C7 brief lacks the position last line: - 2026-12-21T02:12Z KIT CI run 50710478454 on d26f5488: completed success X",
  "FAIL C8 doctor exit 1: FAIL machine-key procExe | doctor: 1 fail, 3 info",
  "FAIL C9 set: GH_TOKEN",
  "FAIL C10 position-session-start.mjs exit 1",
  "FAIL C11 second bootstrap exit 4",
  "FAIL C12 listing cortex-os.bundle,head-pack.json.gz,params.json,run-e2e.ps1 != cortex-os.bundle,head-pack.json.gz,params.json,run-e2e.ps1,extra-name",
  "FAIL C13 push url C:\\kit-in\\cortex-os.bundle"
];
    const mutate = Array.from({ length: 14 }, (_, i) => 'C' + i).filter(c => c !== 'C1');
    const real = '\uFEFF' + lines.join('\r\n') + '\r\nSANDBOX FAIL 1/14\r\n';
    const r = judgeSandbox(real, mutate);
    ctx.ok(r.pass === true && /13 of 13/.test(r.text), 'run 2 log with BOM: ' + r.text);
    const noC0 = judgeSandbox(real.replace('FAIL C0', 'PASS C0'), mutate);
    ctx.ok(noC0.pass === false, 'C0 passing must not count as caught: ' + noC0.text);
  } },
  // T-W6: run-e2e.ps1 reads params.json (node writes it as UTF-8 with no BOM) in Windows PowerShell 5.1, which reads a
  // BOM-less file as ANSI: a POSITION.md last line with a non-ASCII character (an em dash) reached C7 garbled, so C7 failed unplanted.
  { id: 'T-W6', async run(ctx) {
    const line = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/).find(l => l.startsWith('$p = '));
    ctx.ok(line && line.includes('C:\\kit-in\\params.json'), 'run-e2e.ps1 has no $p = ... params.json line');
    const want = '- 2026-12-21 HEAD: run 2 \u2014 C0 \u2192 PASS \u00fc';
    const pj = join(ctx.dir, 'params.json');
    writeFileSync(pj, JSON.stringify({ positionLastLine: want, stamp: 'x', mutate: [] }, null, 2) + '\n');
    const script = line.replace('C:\\kit-in\\params.json', "'" + pj.replace(/'/g, "''") + "'") + "\n($p.positionLastLine.ToCharArray() | ForEach-Object { [int]$_ }) -join ','";
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const got = String(r.stdout || '').trim().split(',').filter(Boolean).map(Number);
    ctx.eq(got, [...want].map(c => c.charCodeAt(0)), 'params.json positionLastLine as PowerShell 5.1 reads it (' + String(r.stderr || '').slice(0, 200) + ')');
  } },
  // T-W7 (row a): the C2 block under Windows PowerShell 5.1 with .cmd stubs on a stub PATH: the PASS line carries each tool and its version
  // (an empty "PASS C2 " told the owner nothing). Update-PathNow would read the registry PATH and drop the stubs: it is a no-op here.
  { id: 'T-W7', windowsOnly: true, async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith("Check 'C2'")), b = lines.findIndex((l, i) => i > a && l.startsWith('} { [Environment]'));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C2 block');
    const minLine = lines.find(l => l.startsWith('$min = @{'));
    const stub = join(ctx.dir, 'stub'); mkdirSync(stub, { recursive: true });
    const cmd = (n, ...out) => writeFileSync(join(stub, n + '.cmd'), '@echo off\r\n' + out.map(o => 'echo ' + o).join('\r\n') + '\r\n');
    cmd('node', 'v24.22.1'); cmd('git', 'git version 2.56.1.windows.2'); cmd('gh', 'gh version 2.92.0 (2026-04-28)', 'https://github.com/cli/cli/releases/tag/v2.92.0');
    cmd('gitleaks', '8.30.1'); cmd('claude', '2.1.400 (Claude Code)');
    const log = join(ctx.dir, 'result.log'), q = s => "'" + s.replace(/'/g, "''") + "'";
    const script = ['$mut = @(); $log = ' + q(log) + "; $passed = 0; $userPathBefore = ''; function Update-PathNow { }", fn('Add-Line'), fn('Need'), fn('Check'), fn('Ver'), fn('Get-ToolVersions'), minLine, lines.slice(a, b + 1).join('\n')].join('\n');
    const sys = process.env.SystemRoot || 'C:\\Windows';
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toUpperCase() === 'PATH') delete env[k];
    env.Path = [stub, join(sys, 'System32'), join(sys, 'System32', 'WindowsPowerShell', 'v1.0')].join(';');
    for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) : [];
    ctx.eq(out, ['PASS C2 node 24.22.1, git 2.56.1, gh 2.92.0, gitleaks 8.30.1, claude 2.1.400'], 'C2 evidence line (' + String(r.stderr || r.stdout || '').slice(0, 200) + ')');
  } },
  // T-W8 (row a): a PASS line with no evidence text fails the sandbox verdict, for every check
  { id: 'T-W8', async run() {
    const { judgeSandbox } = await import('../e2e/e2e.mjs');
    const rows = Array.from({ length: 14 }, (_, i) => 'PASS C' + i + ' ok C' + i);
    const full = rows.join('\r\n') + '\r\nSANDBOX PASS 14/14\r\n';
    const good = judgeSandbox(full, []);
    if (!good.pass) throw new Error('a log with evidence on every line must pass: ' + good.text);
    const bare = judgeSandbox(full.replace('PASS C2 ok C2', 'PASS C2 '), []);
    if (bare.pass || !/no evidence C2/.test(bare.text)) throw new Error('PASS C2 with no evidence must fail "no evidence C2": ' + bare.text);
    const bare7 = judgeSandbox(full.replace('PASS C7 ok C7', 'PASS C7'), []);
    if (bare7.pass || !/no evidence C7/.test(bare7.text)) throw new Error('PASS C7 with no evidence at all must fail "no evidence C7": ' + bare7.text);
    // every check C0..C13, in a plain run and in a mutate run (an unplanted check's bare PASS is no evidence there either)
    for (const id of Array.from({ length: 14 }, (_, i) => 'C' + i)) {
      const bareOf = ls => ls.map(l => (l.startsWith('PASS ' + id + ' ') ? 'PASS ' + id + ' ' : l)).join('\r\n');
      const plain = judgeSandbox(bareOf(rows) + '\r\nSANDBOX PASS 14/14\r\n', []);
      if (plain.pass || !new RegExp('no evidence ' + id + '\\b').test(plain.text)) throw new Error('plain run, PASS ' + id + ' with no evidence must fail "no evidence ' + id + '": ' + plain.text);
      const planted = id === 'C6' ? 'C5' : 'C6', mrows = rows.map(l => (l.startsWith('PASS ' + planted + ' ') ? 'FAIL ' + planted + ' caught' : l));
      const mgood = judgeSandbox(mrows.join('\r\n') + '\r\nSANDBOX FAIL 13/14\r\n', [planted]);
      if (!mgood.pass) throw new Error('mutate ' + planted + ' with evidence on every line must pass: ' + mgood.text);
      const mbare = judgeSandbox(bareOf(mrows) + '\r\nSANDBOX FAIL 13/14\r\n', [planted]);
      if (mbare.pass || !new RegExp('no evidence ' + id + '\\b').test(mbare.text)) throw new Error('mutate ' + planted + ', PASS ' + id + ' with no evidence must fail "no evidence ' + id + '": ' + mbare.text);
    }
  } },
  // T-W9 (row b): the pack list is written by node as UTF-8 with no BOM; Windows PowerShell 5.1 reads such a file as ANSI,
  // so a memory note with a non-ASCII name ("caf" + e acute) was "missing" in C6. The block must read the list as UTF-8.
  { id: 'T-W9', windowsOnly: true, async run(ctx) {
    const lines = readFileSync(join(E2E, 'run-e2e.ps1'), 'utf8').split(/\r?\n/);
    const fn = name => {
      const i = lines.findIndex(l => l.startsWith('function ' + name + ' ') || l.startsWith('function ' + name + '('));
      if (i < 0) throw new Error('run-e2e.ps1 has no function ' + name);
      let depth = 0, j = i;
      for (; j < lines.length; j++) { depth += (lines[j].match(/{/g) || []).length - (lines[j].match(/}/g) || []).length; if (depth === 0) break; }
      return lines.slice(i, j + 1).join('\n');
    };
    const a = lines.findIndex(l => l.startsWith('$memKey = ')), b = lines.findIndex((l, i) => i > a && l.startsWith('} { '));
    ctx.ok(a > 0 && b > a, 'run-e2e.ps1 has no C6 block');
    const note = 'caf' + String.fromCharCode(0xe9) + '-notes.md', sha = createHash('sha256').update('hello').digest('hex');
    const root = join(ctx.dir, 'w9'), claude = join(root, 'home', '.claude'), ws = join(root, 'ws');
    mkdirSync(join(ws, '.claude', 'agents'), { recursive: true }); writeFileSync(join(ws, '.claude', 'agents', 'tools-builder.md'), 'agent');
    const memDir = join(claude, 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory'); mkdirSync(memDir, { recursive: true });
    writeFileSync(join(memDir, 'MEMORY.md'), 'hello'); writeFileSync(join(memDir, note), 'hello');
    const list = join(root, 'list.txt'), log = join(root, 'result.log');
    writeFileSync(list, 'memory|MEMORY.md|' + sha + '\nmemory|' + note + '|' + sha + '\n', 'utf8');
    const q = s => "'" + s.replace(/'/g, "''") + "'";
    const script = ['$mut = @(); $log = ' + q(log) + '; $passed = 0; $claude = ' + q(claude) + '; $ws = ' + q(ws) + '; $listFile = ' + q(list), fn('Add-Line'), fn('Need'), fn('Check'), lines.slice(a, b + 1).join('\n')].join('\n');
    const env = { ...ctx.env }; for (const k of Object.keys(env)) if (k.toLowerCase() === 'psmodulepath') delete env[k];
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env, timeout: 120000 });
    const out = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => /^(PASS|FAIL) C6/.test(l)) : [];
    ctx.eq(out.map(l => l.slice(0, 7)), ['PASS C6'], 'C6 on a pack list with a non-ASCII note name: ' + out.join(' | ') + ' ' + String(r.stderr || '').slice(0, 200));
  } },
];

// T-H1's lock: one holder at a time across processes (mkdir is atomic). A lock whose pid is dead or older than staleMs, or that has no pid
// 30 s after it was made (a run killed between mkdir and its pid write), is stale; a stale lock is taken over only under a second mkdir
// (lock + '.takeover') that re-reads the same pid, so two waiters never both remove a lock and both go through.
// T-A0 holds the same lock: it compares all of HKCU\Environment, where T-H1 adds then removes its probe value
export const HOST_LOCK = 'kit-th1.lock';
export async function hostLock(lock, { staleMs = 600000, waitMs = 540000, pollMs = 500 } = {}) {
    const alive = p => { try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
    const pidOf = () => { try { return Number(readFileSync(join(lock, 'pid'), 'utf8')) || 0; } catch { return 0; } };
    const stale = () => { let age; try { age = Date.now() - statSync(lock).mtimeMs; } catch { return null; } const pid = pidOf(); return (pid ? !alive(pid) || age > staleMs : age > 30000) ? { pid } : null; };
    const busy = e => ['EEXIST', 'EPERM', 'EACCES', 'EBUSY'].includes(e.code);   // Windows: a dir being deleted refuses mkdir with EPERM for a moment
    const guard = lock + '.takeover', t0 = Date.now(); let tookOver = false;
    for (;;) {
      try { mkdirSync(lock); writeFileSync(join(lock, 'pid'), String(process.pid)); break; } catch (e) { if (!busy(e)) throw e; }
      const s = stale();
      if (s) {
        let mine = false;
        try { mkdirSync(guard); mine = true; } catch (e) { if (!busy(e)) throw e; try { if (Date.now() - statSync(guard).mtimeMs > 30000) rmSync(guard, { recursive: true, force: true }); } catch { /* gone */ } }
        if (mine) { try { const s2 = stale(); if (s2 && s2.pid === s.pid) { rmSync(lock, { recursive: true, force: true }); tookOver = true; } } finally { rmSync(guard, { recursive: true, force: true }); } continue; }
      }
      if (Date.now() - t0 > waitMs) throw new Error('T-H1 waited ' + Math.round(waitMs / 60000) + ' minutes for the host-probe lock ' + lock + ' (pid ' + pidOf() + ')');
      await new Promise(r => setTimeout(r, pollMs));
    }
    return { tookOver, release: () => { try { if (pidOf() === process.pid) rmSync(lock, { recursive: true, force: true }); } catch { /* a stale lock is taken over */ } } };
}

// T-H1 body: the probes and the two snaps; the wrapper above holds the lock
async function hostProbe(ctx, stale) {
    const { snap, compare, PROBE_FILE, PROBE_REG } = await import('../e2e/host-snap.mjs');
    if (!existsSync('E:\\')) throw new Error('T-H1 needs the E:\\ drive');
    const reg = (...a) => spawnSync('reg', a, { encoding: 'utf8', timeout: 30000 });
    const regHas = () => reg('query', 'HKCU\\Environment', '/v', PROBE_REG).status === 0;
    // stale = this run took the lock over from a dead holder: probes still there are that run's (killed mid-probe), so they go first
    if (stale) { rmSync(PROBE_FILE, { force: true }); reg('delete', 'HKCU\\Environment', '/v', PROBE_REG, '/f'); }
    if (existsSync(PROBE_FILE) || regHas()) throw new Error('a probe from an older run is still there: ' + PROBE_FILE + ' / HKCU ' + PROBE_REG);
    // no laptop path in host-snap: without a machine file the WS files are not guessed (isolated env, no workspaceDir)
    const bare = snap(ctx.env);
    ctx.ok(!Object.keys(bare.hashes).some(k => /Omnikom Platform/i.test(k)), 'host-snap guessed a workspace path: ' + Object.keys(bare.hashes).join(', '));
    let err = null;
    const before = snap();
    try {
      writeFileSync(PROBE_FILE, 'probe');
      const add = reg('add', 'HKCU\\Environment', '/v', PROBE_REG, '/t', 'REG_SZ', '/d', '1', '/f');
      ctx.ok(add.status === 0, 'reg add exit ' + add.status);
      const changed = compare(before, snap());
      const text = changed.diffs.join('\n');
      ctx.ok(changed.pass === false && text.includes('kit-hostcheck-probe.txt') && text.includes(PROBE_REG), 'compare did not name both probes: ' + text.slice(0, 400));
    } catch (e) { err = e; }
    finally {
      try { rmSync(PROBE_FILE, { force: true }); } catch { /* checked below */ }
      reg('delete', 'HKCU\\Environment', '/v', PROBE_REG, '/f');
    }
    const left = [existsSync(PROBE_FILE) ? PROBE_FILE : null, regHas() ? 'HKCU ' + PROBE_REG : null].filter(Boolean);
    if (left.length) throw new Error('PROBES LEFT ON THE HOST: ' + left.join(', ') + (err ? '; first failure: ' + err.message : ''));
    if (err) throw err;
    const after = compare(before, snap());
    ctx.ok(after.pass, 'host differs after the probes were removed: ' + after.diffs.join('; ').slice(0, 400));
}
