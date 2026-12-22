// The run-e2e.ps1 blocks of slice 2a (C14-C20, C22-C26), each cut out of the script, its C:\ paths pointed into a temp dir,
// and run under Windows PowerShell 5.1 plain and planted. No task, user variable or real profile file is ever touched.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash, randomBytes } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const PS1 = join(HERE, '..', 'e2e', 'run-e2e.ps1');
const read = () => readFileSync(PS1, 'utf8').replace(/\r\n/g, '\n');
const IDS = [...Array.from({ length: 21 }, (_, i) => 'C' + i), 'C22', 'C23', 'C24', 'C25', 'C26'];
const sha = b => createHash('sha256').update(b).digest('hex');
const put = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); return p; };

function between(src, from, to) {
  const a = src.indexOf(from), b = src.indexOf(to, a + 1);
  if (a < 0 || b < 0) throw new Error('run-e2e.ps1 lacks the marked section ' + from);
  return src.slice(a, b);
}
function block(src, id) {
  const m = new RegExp('^# ' + id + ':', 'm').exec(src);
  if (!m) throw new Error('run-e2e.ps1 has no block "# ' + id + ':"');
  const rest = src.slice(m.index + 3), n = /^# (C\d+:|--- )/m.exec(rest);
  return src.slice(m.index, n ? m.index + 3 + n.index : src.length);
}
// every C:\ path of a block goes into D; "C:\Program Files" alone may stay (C15 reads it)
const moved = (text, D) => [['C:\\kit-in', 'kit-in'], ['C:\\kit-out', 'kit-out'], ['C:/kit-out', 'kit-out'], ['C:\\rot-ws', 'rot-ws'], ['C:\\sec-', 'sec-'],
  ['C:\\dupes-work', 'dupes-work'], ['C:\\other', 'other'], ['C:/Other', 'other-ws']].reduce((s, [from, to]) => s.split(from).join(join(D, to)), text);

function ps(ctx, script, env = {}) {
  const f = put(join(ctx.dir, 'run-' + randomBytes(4).toString('hex') + '.ps1'), '\uFEFF' + script);
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { encoding: 'utf8', env: { ...ctx.env, ...env }, timeout: 240000 });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), error: r.error };
}
const NO_TASKS = `function Get-ScheduledTask { param($TaskName) if ($TaskName -eq 'omnikom-kit-hourly') { $TaskName } }
function Stop-ScheduledTask { param($TaskName) Add-Content (Join-Path $env:TEMP 'tasks.log') "stop $TaskName" }
function Disable-ScheduledTask { param($TaskName) Add-Content (Join-Path $env:TEMP 'tasks.log') "disable $TaskName" }
`;
const home = ctx => ctx.dir, claudeOf = ctx => join(ctx.dir, '.claude'), wsOf = ctx => join(ctx.dir, 'Omnikom Platform');
const machine = (ctx, extra = {}) => put(join(claudeOf(ctx), 'machine.local.json'), JSON.stringify({ workspaceDir: wsOf(ctx).replace(/\\/g, '/'), kitDevice: 'e2e-device', ...extra }));

// runs the blocks of ids (cut from the real script) with mutate = mut; -> { C14: { ok, text }, notes, out }
function runBlocks(ctx, ids, { mut = [], params = {}, before = '', env = {} } = {}) {
  const src = read(), D = ctx.dir, log = join(D, 'result-' + randomBytes(4).toString('hex') + '.log');
  put(join(D, 'params.json'), JSON.stringify({ stamp: 'T1', mutate: mut, ...params }));
  mkdirSync(join(D, 'kit-out'), { recursive: true });
  const script = `$ErrorActionPreference = 'Continue'
$env:PSModulePath = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
$p = Get-Content -Raw -Encoding UTF8 '${join(D, 'params.json')}' | ConvertFrom-Json
$stamp = $p.stamp; $mut = @($p.mutate); $log = '${log}'; $passed = 0
$ws = '${wsOf(ctx)}'; $claude = Join-Path $env:USERPROFILE '.claude'; $node = 'node'
${NO_TASKS}${between(src, '# --- helpers', '# --- end helpers')}
${/^\$git = .*$/m.exec(src)[0]}
${moved(between(src, '# --- paths', '# --- end paths'), D)}
${before}
${ids.map(id => moved(block(src, id), D)).join('\n')}
`;
  const left = script.match(/(?<![A-Za-z])[A-Za-z]:[\\/](?!Program Files)[^'" \r\n]*/g) || [];   // "https://" is no drive
  const bad = left.filter(p => !p.toLowerCase().startsWith(tmpRoot(D)));
  if (bad.length) throw new Error('a path outside the temp dir: ' + bad[0]);
  const r = ps(ctx, script, env);
  const lines = existsSync(log) ? readFileSync(log, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean) : [];
  const res = { out: r.out, notes: lines.filter(l => l.startsWith('NOTE')), lines };
  for (const l of lines) { const m = /^(PASS|FAIL) (C\d+) ?(.*)$/.exec(l); if (m) res[m[2]] = { ok: m[1] === 'PASS', text: m[3] }; }
  return res;
}
const tmpRoot = D => dirname(D).toLowerCase();

// plain: PASS. planted: FAIL whose text matches the check's EXPECT (plan sec. 7). No NOTE line in either.
function passes(ctx, r, id) { ctx.ok(r[id] && r[id].ok, id + ' plain: ' + (r[id] ? r[id].text : 'no line; ' + r.out.slice(-500))); ctx.eq(r.notes, [], id + ' notes'); ctx.ok(r[id].text, id + ' has no evidence'); }
function fails(ctx, r, id, expect) { ctx.ok(r[id] && !r[id].ok, id + ' should fail: ' + (r[id] ? r[id].text : 'no line; ' + r.out.slice(-500))); ctx.ok(expect.test(r[id].text), id + ' text lacks ' + expect + ': ' + r[id].text); ctx.eq(r.notes, [], id + ' notes'); }

const win = (id, needs, run) => ({ id, needs, windowsOnly: true, run });
const stubKit = (ctx, mjs) => { const s = put(join(ctx.dir, 'kit-stub.mjs'), mjs); put(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), '@node "' + s + '" %*\r\n'); };
const realKit = ctx => put(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), '@node "' + join(REPO, 'tools', 'kit', 'cli.mjs') + '" %*\r\n');
// a copy of a cortex-os file of this laptop into the fixture profile (read only); absent (CI) -> false
function profileFile(ctx, rel) {
  const from = join(ctx.real.USERPROFILE, '.claude', rel);
  if (!existsSync(from)) return false;
  put(join(claudeOf(ctx), rel), readFileSync(from)); return true;
}

export const tests = [
  win('T-RB1', [], ctx => {
    const r = ps(ctx, `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${PS1}', [ref]$null, [ref]$e); $e | ForEach-Object { "$($_.Extent.StartLineNumber): $($_.Message)" }; "errors=$(@($e).Count)"`);
    ctx.ok(/errors=0/.test(r.out), 'run-e2e.ps1 does not parse: ' + r.out.slice(0, 500));
  }),

  { id: 'T-RB2', needs: [], run(ctx) {
    const s = read(), calls = [...s.matchAll(/^\s*Check '(C\d+)'/gm)];
    ctx.eq(calls.map(m => m[1]), IDS, 'Check calls in order');
    const first = s.indexOf("Check 'C1'"), last = calls[calls.length - 1].index;
    const hold = s.indexOf('e2e-hold\'),'), gone = s.lastIndexOf("\\e2e-hold') -Force");
    ctx.ok(hold > 0 && hold < first, 'the e2e-hold write is not before Check C1');
    ctx.ok(gone > last, 'the e2e-hold removal is not after the last Check');
    const cfg = s.indexOf('.gitconfig');
    ctx.ok(cfg > 0 && cfg < first && s.includes('directory = C:/kit-out/sync-origin.git'), 'the .gitconfig safe.directory lines are not before C1');
    ctx.ok(s.includes("'-ProfileBundle', 'C:\\kit-out\\sync-origin.git'"), 'bootArgs -ProfileBundle is not C:\\kit-out\\sync-origin.git');
    ctx.ok(s.includes('$n = if ($p.checkIds) { @($p.checkIds).Count } else { 0 }'), 'the summary does not count params checkIds');
    const tail = s.slice(s.indexOf('# --- summary'));
    ctx.ok(!/\$passed -eq \d|PASS \d+\/\d+|\/\d+['"]/.test(tail), 'a literal count is left in the summary');
    const c20 = block(s, 'C20'), body = c20.slice(c20.indexOf("Check 'C20'"));
    ctx.ok(!c20.includes('$p.ref'), 'C20 uses $p.ref');
    ctx.eq((body.match(/"--ref \$c20Sha"/g) || []).length, 2, 'both update calls of C20 use $c20Sha');
    ctx.ok(c20.slice(0, c20.indexOf("Check 'C20'")).includes('rev-parse HEAD'), '$c20Sha is not set before Check C20');
    ctx.ok(/GIT_TERMINAL_PROMPT = '0'/.test(s) && /GCM_INTERACTIVE = 'never'/.test(s), 'git may open a prompt window');
    ctx.ok(/^trap \{[^\n]*NOTE script error/m.test(s), 'no script-level trap');
    ctx.ok(block(s, 'C11').includes('WriteAllBytes($statef'), 'C11 does not put state.json back');
    ctx.eq(s.split('\n').filter(l => /Omnikom[ -]Platform(?!\.git)|C--Omnikom/i.test(l) && !/github/i.test(l)).map(l => l.trim()), ["$ws = if ($p.workspace) { ([string]$p.workspace).TrimEnd('\\') } else { 'C:\\Omnikom Platform' }"], 'the only literal workspace is the default');
    const stop = s.search(/^if \(\$wsError\) \{.*NOTE script error.*Copy-Item \$log.*shutdown.*exit 1/m);
    ctx.ok(stop > 0 && stop < s.indexOf('# --- before C1'), 'a workspace that cannot be made does not end the run before C1');
  } },

  win('T-RB3', [], ctx => {
    const probe = put(join(ctx.dir, 'in.mjs'), "import { readFileSync } from 'node:fs'; const b = readFileSync(0); JSON.parse(b.toString('utf8')); console.log('hex ' + b.subarray(0, 3).toString('hex'));");
    // the grandchild inherits both pipes; its pid goes to a file too, so it is killed even when the text is lost
    const holder = put(join(ctx.dir, 'holder.mjs'), "import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs'; const c = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 45000)'], { stdio: 'inherit', detached: true }); c.unref(); writeFileSync(process.argv[2], String(c.pid)); console.log('held ' + c.pid); console.error('held-err');");
    const slow = put(join(ctx.dir, 'slow.mjs'), "console.log('before the hang'); setTimeout(() => {}, 60000);");
    const big = put(join(ctx.dir, 'big.mjs'), "process.stdout.write('o'.repeat(300000)); process.stderr.write('e'.repeat(300000));");
    const helpers = between(read(), '# --- helpers', '# --- end helpers');
    const r = ps(ctx, `${helpers}
try { [Console]::InputEncoding = [Text.Encoding]::UTF8 } catch { }
$r = Run-Capped 'node' '"${probe}"' '{"a":1}' 30; "stdin code=$($r.code) $($r.out)"
$t = Get-Date; $r = Run-Capped 'node' '"${holder}" "${join(ctx.dir, 'holder.pid')}"' '' 30; "holder code=$($r.code) secs=$([int]((Get-Date) - $t).TotalSeconds) $($r.out)"
$r = Run-Capped 'node' '"${big}"' '' 30; "big code=$($r.code) o=$(($r.out.ToCharArray() | Where-Object { $_ -eq 'o' }).Count) e=$(($r.out.ToCharArray() | Where-Object { $_ -eq 'e' }).Count)"
$t = Get-Date; $r = Run-Capped 'node' '"${slow}"' '' 2; "slow code=$($r.code) secs=$([int]((Get-Date) - $t).TotalSeconds) $($r.out)"
`);
    if (existsSync(join(ctx.dir, 'holder.pid'))) { try { process.kill(Number(readFileSync(join(ctx.dir, 'holder.pid'), 'utf8'))); } catch { /* gone */ } }
    ctx.ok(/stdin code=0 hex 7b2261/.test(r.out), 'stdin is not the bytes given: ' + r.out);
    ctx.ok(/holder code=0 secs=(\d|1\d|2\d) /.test(r.out), 'a grandchild on the pipe blocks Run-Capped: ' + r.out);
    ctx.ok(/holder code=0 [^\n]*held \d+/.test(r.out) && r.out.includes('held-err'), 'the text of a child whose grandchild holds the pipes is lost: ' + r.out);
    ctx.ok(/big code=0 o=300000 e=300000/.test(r.out), 'a large output on both streams is not whole: ' + r.out.slice(0, 600));
    ctx.ok(/slow code=-1 secs=\d /.test(r.out) && /timeout/.test(r.out) && r.out.includes('before the hang'), 'the cap does not hold, or drops what was written: ' + r.out);
  }),

  win('T-RB4', [], ctx => {
    const src = read(), helpers = between(src, '# --- helpers', '# --- end helpers');
    const tail = between(src, '# --- summary', 'Copy-Item $log');
    const go = (params, passed) => {
      const log = join(ctx.dir, 'sum-' + randomBytes(3).toString('hex') + '.log');
      ps(ctx, `$ErrorActionPreference = 'Continue'
$log = '${log}'; $p = '${JSON.stringify(params)}' | ConvertFrom-Json; $mut = @(); $passed = ${passed}; $ws = 'x'; $kitDir = '${ctx.dir}'
${helpers}
${/^trap \{.*$/m.exec(src)?.[0] || ''}
throw 'boom at script level'
${moved(tail, ctx.dir)}`);
      return readFileSync(log, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    };
    ctx.eq(go({}, 0), ['NOTE script error: boom at script level', 'SANDBOX FAIL 0/0'], 'params without checkIds');
    ctx.eq(go({ checkIds: ['C0', 'C1'] }, 2)[1], 'SANDBOX PASS 2/2', 'all ids passed');
    ctx.eq(go({ checkIds: ['C0', 'C1'] }, 1)[1], 'SANDBOX FAIL 1/2', 'one id failed');
  }),

  win('T-RB5', [], ctx => {
    const src = read(), top = src.slice(src.indexOf('# --- before C1'), src.indexOf('# --- end before C1'));
    ps(ctx, "$ErrorActionPreference = 'Stop'\n" + top);
    for (const f of [join(ctx.dir, '.gitconfig'), join(ctx.dir, '.omnikom-kit', 'e2e-hold')]) {
      const b = readFileSync(f);
      ctx.ok(b.length > 0 && b[0] !== 0xef && b[0] !== 0xff && !b.includes(0), f + ' has a BOM or is UTF-16');
    }
    const r = spawnSync('git', ['config', '--file', join(ctx.dir, '.gitconfig'), '--get', 'safe.directory'], { encoding: 'utf8', timeout: 20000 });
    ctx.eq(r.stdout.trim(), 'C:/kit-out/sync-origin.git', 'safe.directory');
    ctx.ok(Date.now() - Date.parse(readFileSync(join(ctx.dir, '.omnikom-kit', 'e2e-hold'), 'utf8')) < 60000, 'e2e-hold holds no fresh stamp');
  }),

  win('T-RB6', [], ctx => {
    const src = read(), helpers = between(src, '# --- helpers', '# --- end helpers'), section = between(src, '# --- workspace', '# --- end workspace');
    // Run-Capped and Test-Path are stubbed after the helpers: no disk is ever made here
    const go = (params, stub = '') => ps(ctx, `$ErrorActionPreference = 'Continue'
$p = '${JSON.stringify(params)}' | ConvertFrom-Json
${helpers}
function Run-Capped([string]$exe, [string]$argLine, [string]$stdin, [int]$sec) { "ran $exe cap $sec" | Set-Content (Join-Path $env:TEMP 'ran.txt'); return @{ code = 5; out = 'Virtual Disk Service error: stub' } }
${stub}
${section}
"ws=$ws"; "error=$wsError"`).out;
    let out = go({});
    ctx.ok(/ws=C:\\Omnikom Platform\r?\nerror=\r?\n/.test(out) && !existsSync(join(ctx.dir, 'ran.txt')), 'default workspace: ' + out);
    const gone = "function Test-Path { param($LiteralPath) $false }";
    const made = "function Test-Path { param($LiteralPath) [IO.File]::Exists((Join-Path $env:TEMP 'ran.txt')) }";
    // diskpart ends well but the letter is seen only at the third look after it
    const late = "function Run-Capped { @{ code = 0; out = 'ok' } }\n$script:looks = 0; function Test-Path { param($LiteralPath) $script:looks++; $script:looks -ge 4 }";
    let slow = go({ workspace: 'Q:\\Acme' }, late);
    ctx.ok(/error=\r?\n/.test(slow), 'a letter that comes late is not waited for: ' + slow);
    // diskpart ends well and the letter never comes: the wait ends (the clock is faked, 10 s a look)
    const never = "function Run-Capped { @{ code = 0; out = 'ok' } }\nfunction Test-Path { param($LiteralPath) $false }\nfunction Start-Sleep { }\n$script:t = [datetime]'2026-01-01'; function Get-Date { $script:t = $script:t.AddSeconds(10); $script:t }";
    slow = go({ workspace: 'Q:\\Acme' }, never);
    ctx.ok(/error=workspace drive Q: could not be made \(diskpart exit 0/.test(slow), 'a letter that never comes does not end the wait: ' + slow);
    out = go({ workspace: 'Q:\\My Sites\\Acme\\' }, made);
    ctx.ok(/ws=Q:\\My Sites\\Acme\r?\nerror=\r?\n/.test(out), 'a missing drive that gets made: ' + out);
    ctx.ok(/ran diskpart\.exe cap 300\b/.test(readFileSync(join(ctx.dir, 'ran.txt'), 'utf8')), 'diskpart is not capped at 300 s: ' + readFileSync(join(ctx.dir, 'ran.txt'), 'utf8'));
    const dp = readFileSync(join(ctx.dir, 'kit-ws.diskpart.txt'), 'utf8');
    ctx.ok(/create vdisk file=".*kit-ws\.vhdx"[\s\S]*attach vdisk[\s\S]*format fs=ntfs[\s\S]*assign letter=Q/.test(dp), 'diskpart script: ' + dp);
    out = go({ workspace: 'Q:\\Acme' }, gone);
    ctx.ok(/error=workspace drive Q: could not be made .*diskpart exit 5: Virtual Disk Service error/.test(out), 'no clear line: ' + out);
    out = go({ workspace: '\\\\host\\share' });
    ctx.ok(/error=workspace .* is not a folder on a drive letter/.test(out), 'a path with no drive letter: ' + out);
  }),

  // C1 and C11 run bootstrap.ps1; here it is a stub the fake Invoke-WebRequest drops into %TEMP%, under short caps
  win('T-RB7', [], ctx => {
    const posf = put(join(ctx.dir, 'pos.md'), 'HEAD: fresh start on x\n');
    const boot = (body, cap) => {
      const stub = put(join(ctx.dir, 'boot-stub.ps1'), "param([string]$Workspace, [string]$Ref, [string]$ProfileBundle, [string]$HeadPack, [switch]$NoSignIn)\n\"ws=[$Workspace] ref=$Ref nosignin=$NoSignIn\"\n'pack already applied'\n" + body);
      const before = `function Invoke-WebRequest { Copy-Item '${stub}' (Join-Path $env:TEMP 'kit-bootstrap.ps1') -Force }
$posf = '${posf}'
${moved(between(read(), '# --- boot', '# --- end boot'), ctx.dir)}
Copy-Item '${stub}' (Join-Path $env:TEMP 'kit-bootstrap.ps1') -Force
$bootSec = ${cap}; $boot2Sec = ${cap}`;
      const t = Date.now(), r = runBlocks(ctx, ['C1', 'C11'], { before, params: { ref: 'abc123' } });
      return { ...r, secs: (Date.now() - t) / 1000 };
    };
    const hung = boot('Start-Sleep -Seconds 40\n', 4);
    for (const id of ['C1', 'C11']) fails(ctx, hung, id, /timeout after 4 s/);
    const held = boot("$c = Start-Process powershell.exe -ArgumentList '-NoProfile', '-Command', 'Start-Sleep -Seconds 50' -NoNewWindow -PassThru; Add-Content (Join-Path $env:TEMP 'held.pid') $c.Id\nexit 0\n", 30);   // a loaded machine needs seconds only to start powershell
    const pids = join(ctx.env.TEMP, 'held.pid');
    if (existsSync(pids)) for (const pid of readFileSync(pids, 'utf8').split(/\s+/).filter(Boolean)) { try { process.kill(Number(pid)); } catch { /* gone */ } }
    passes(ctx, held, 'C1'); passes(ctx, held, 'C11');
    ctx.ok(held.secs < 80, 'a process left on the pipe holds the bootstraps: ' + held.secs + ' s');
    for (const n of [1, 2]) {
      const out = readFileSync(join(ctx.dir, 'kit-out', 'bootstrap-' + n + '-T1.txt'), 'utf8');
      ctx.ok(out.includes('ws=[' + wsOf(ctx) + '] ref=abc123 nosignin=True'), 'bootstrap ' + n + ' did not get its arguments whole: ' + out.slice(0, 300));
    }
  }),

  // a test that cannot run (no ~/.claude, as on CI) is counted as skipped, never as passed
  win('T-RB8', [], ctx => {
    const r = spawnSync(process.execPath, [ctx.runner, '--only', 'T-RB14'], { encoding: 'utf8', env: ctx.env, timeout: 120000 });   // ctx.env: a profile without .claude
    const out = (r.stdout || '') + (r.stderr || '');
    ctx.ok(/^SKIP T-RB14: .*setup\.ps1/m.test(out) && /^0 passed, 0 failed, 1 skipped$/m.test(out), 'a test that did not run is not reported as skipped: ' + out.slice(0, 300));
  }),

  // no call of a check can hold the run: git, kit doctor, gh and claude all end at a cap, and the git checks still work through it
  win('T-RB9', ['git'], ctx => {
    const caps = '$gitSec = 3; $kitSec = 3; $toolSec = 3\n';
    let t = Date.now(), r = runBlocks(ctx, [], { before: caps + "& $git -c 'alias.hang=!sleep 40' hang; \"git code=$LASTEXITCODE\"" });
    ctx.ok(/timeout after 3 s/.test(r.out) && /git code=-1/.test(r.out) && Date.now() - t < 35000, 'a git that hangs: ' + (Date.now() - t) + ' ms ' + r.out.slice(-300));
    const proc = put(join(ctx.dir, 'proc.exe'), 'x'); machine(ctx, { procExe: proc });
    stubKit(ctx, "setTimeout(() => process.exit(0), 40000);");
    fails(ctx, runBlocks(ctx, ['C8'], { before: caps }), 'C8', /doctor exit -1: .*timeout after 3 s/);
    stubKit(ctx, "import { existsSync } from 'node:fs'; if (process.argv[2] !== 'doctor' || process.argv[4] !== " + JSON.stringify(wsOf(ctx)) + ") process.exit(2); if (!existsSync(" + JSON.stringify(proc) + ")) { console.log('FAIL machine-key procExe'); process.exit(1); }");
    passes(ctx, runBlocks(ctx, ['C8']), 'C8');
    fails(ctx, runBlocks(ctx, ['C8'], { mut: ['C8'] }), 'C8', /doctor exit 1: FAIL machine-key procExe/);
    // gh and claude: a hang is no proof that nobody is signed in
    const tool = (n, js) => put(join(ctx.dir, 'bin', n + '.cmd'), '@node "' + put(join(ctx.dir, 'bin', n + '.mjs'), js) + '"\r\n');
    const env = { PATH: join(ctx.dir, 'bin') + ';' + ctx.env.PATH, GH_TOKEN: '', GITHUB_TOKEN: '', CLAUDE_CODE_OAUTH_TOKEN: '', ANTHROPIC_API_KEY: '' };
    tool('gh', 'process.exit(1);'); tool('claude', 'process.exit(1);');
    passes(ctx, runBlocks(ctx, ['C9'], { env }), 'C9');
    fails(ctx, runBlocks(ctx, ['C9'], { env, mut: ['C9'] }), 'C9', /set: GH_TOKEN/);
    tool('gh', 'setTimeout(() => process.exit(1), 40000);');
    fails(ctx, runBlocks(ctx, ['C9'], { env, before: caps }), 'C9', /gh auth status.*timeout after 3 s/);
    // C3, C4 and C13 with real repos: plain, planted, put back
    const git = (cwd, ...a) => { const g = spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', env: ctx.env, timeout: 30000 }); ctx.ok(g.status === 0, 'git ' + a.join(' ') + ': ' + g.stderr); return g.stdout.trim(); };
    const main = join(wsOf(ctx), 'code', 'main'), claude = join(ctx.dir, 'p', '.claude');
    for (const d of [main, claude]) { mkdirSync(d, { recursive: true }); git(d, 'init', '-q'); for (const n of ['one', 'two']) { put(join(d, 'CLAUDE.md'), n + '\n'); git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', n); } }
    git(claude, 'remote', 'add', 'origin', 'x'); git(claude, 'remote', 'set-url', '--push', 'origin', 'no-push-kit-slice1');
    const params = { profileSha: git(claude, 'rev-parse', 'HEAD'), ref: git(main, 'rev-parse', 'HEAD') }, before = "$claude = '" + claude + "'\n";
    r = runBlocks(ctx, ['C3', 'C4'], { params, before }); passes(ctx, r, 'C3'); passes(ctx, r, 'C4');
    r = runBlocks(ctx, ['C3', 'C4', 'C13'], { params, before, mut: ['C3', 'C4', 'C13'] });
    fails(ctx, r, 'C3', /1 dirty line/); fails(ctx, r, 'C4', /!= ref/); fails(ctx, r, 'C13', /push url .*cortex-os\.bundle/);
    ctx.eq([git(claude, 'status', '--porcelain'), git(main, 'rev-parse', 'HEAD'), git(claude, 'remote', 'get-url', '--push', 'origin')], ['', params.ref, 'no-push-kit-slice1'], 'the undos of C3, C4 and C13');
    const src = read(), after = src.slice(src.indexOf('# --- end helpers'));
    const bare = after.split('\n').filter(l => !/^\s*#/.test(l) && /(^|[\s({=])&\s+(?!\$git\b)["'$\w]/.test(l)).map(l => l.trim().slice(0, 100));
    ctx.eq(bare, [], 'calls with no time cap');
    ctx.ok(/Invoke-WebRequest [^\n]*-TimeoutSec \d+/.test(after), 'the download of C1 has no time cap');
  }),

  win('T-RB14', [], ctx => {
    if (!profileFile(ctx, 'bootstrap/setup.ps1')) return ctx.skip('~/.claude/bootstrap/setup.ps1 is absent');
    const mf = machine(ctx), was = readFileSync(mf, 'utf8');
    passes(ctx, runBlocks(ctx, ['C14']), 'C14');
    fails(ctx, runBlocks(ctx, ['C14'], { mut: ['C14'] }), 'C14', /BOM|EF BB BF/);
    ctx.eq(readFileSync(mf, 'utf8'), was, 'the kit\'s machine file is back');
  }),

  win('T-RB15', [], ctx => {
    // only the failing paths: a pass needs Google's signed installer
    put(join(wsOf(ctx), 'code/main/tools/kit/bootstrap.ps1'), "@{n='git'; a='--version'; url='https://example.invalid/PortableGit.exe'; sha='x'}\n");
    const drv = join(wsOf(ctx), 'code/main/tools/kit/drive-install.ps1');
    put(drv, "param([switch]$NoWait)\nif ($env:KIT_DRIVE_URL) { Write-Host \"BLOCKED drive: signer CN=other from $env:KIT_DRIVE_URL\"; exit 3 }\nWrite-Host 'BLOCKED drive: network'; exit 3\n");
    fails(ctx, runBlocks(ctx, ['C15'], { mut: ['C15'] }), 'C15', /signer.*example\.invalid\/PortableGit/);
    fails(ctx, runBlocks(ctx, ['C15']), 'C15', /exit 3.*network/);
  }),

  win('T-RB16', [], ctx => {
    put(join(claudeOf(ctx), 'node_modules', 'dep', 'index.js'), 'module.exports = 1;\n');
    put(join(claudeOf(ctx), 'scripts', 'cortex-index.mjs'), "import { createRequire } from 'node:module'; createRequire(import.meta.url)('dep'); console.log(process.argv[2] === 'find' ? JSON.stringify([{ id: 'a', score: 1 }], null, 2) : JSON.stringify({ total: 1 }));\n");
    passes(ctx, runBlocks(ctx, ['C16']), 'C16');
    fails(ctx, runBlocks(ctx, ['C16'], { mut: ['C16'] }), 'C16', /transformers|ERR_MODULE_NOT_FOUND|Cannot find/);
    ctx.ok(existsSync(join(claudeOf(ctx), 'node_modules', 'dep')), 'node_modules is back');
  }),

  win('T-RB17', [], ctx => {
    const cfg = put(join(ctx.dir, '.claude.json'), JSON.stringify({ mcpServers: { a: { args: ['/c', 'npx', '-y', 'a@1.2.3'] } } }));
    const mcp = put(join(claudeOf(ctx), 'bootstrap', 'mcp.ps1'), '# npx -y "old@latest"\nclaude mcp add --scope user magic -- cmd /c npx -y "@21st-dev/magic@0.2.3"\n');
    const stub = put(join(ctx.dir, 'bin', 'claude.mjs'), `import { readFileSync, writeFileSync } from 'node:fs'; const f = ${JSON.stringify(cfg)}; const j = JSON.parse(readFileSync(f, 'utf8')); const a = process.argv.slice(2);
if (a[1] === 'add') j.mcpServers[a[4]] = { args: a.slice(a.indexOf('--') + 2) }; if (a[1] === 'remove') delete j.mcpServers[a[4]]; writeFileSync(f, JSON.stringify(j));\n`);
    put(join(ctx.dir, 'bin', 'claude.cmd'), '@node "' + stub + '" %*\r\n');
    const env = { PATH: join(ctx.dir, 'bin') + ';' + ctx.env.PATH };
    const r = runBlocks(ctx, ['C17'], { env }); passes(ctx, r, 'C17'); ctx.ok(r.C17.text.includes('@21st-dev/magic@0.2.3'), 'the evidence lists no spec');
    fails(ctx, runBlocks(ctx, ['C17'], { mut: ['C17'], env }), 'C17', /@latest/);
    ctx.ok(!readFileSync(cfg, 'utf8').includes('plantx'), 'plantx is removed');
    put(mcp, 'cmd /c npx -y @playwright/mcp@latest\n');
    fails(ctx, runBlocks(ctx, ['C17'], { env }), 'C17', /@latest/);
    put(mcp, 'Write-Host none\n');
    fails(ctx, runBlocks(ctx, ['C17'], { env }), 'C17', /no npx spec/);
  }),

  win('T-RB18', [], ctx => {
    realKit(ctx);
    const lines = ['# head position', 'second line']; for (let i = 0; i < 34905; i++) lines.push(i === 34905 - 215 ? '## the last heading' : 'filler line ' + i + ' ' + 'y'.repeat(100));
    put(join(ctx.dir, 'kit-in', 'position-fixture.md'), lines.join('\n') + '\n');
    passes(ctx, runBlocks(ctx, ['C18']), 'C18');
    fails(ctx, runBlocks(ctx, ['C18'], { mut: ['C18'] }), 'C18', /rotate failed 4: .*archive length 0/);
    ctx.ok(!existsSync(join(ctx.dir, 'rot-ws')), 'rot-ws is removed');
    stubKit(ctx, "console.log('kit <pack> [flags]; unknown verb position'); process.exit(2);");
    fails(ctx, runBlocks(ctx, ['C18']), 'C18', /unknown verb position/);
  }),

  win('T-RB19', [], ctx => {
    fails(ctx, runBlocks(ctx, ['C19']), 'C19', /memory-guard\.mjs/);
    if (!profileFile(ctx, 'hooks/memory-guard.mjs') || !profileFile(ctx, 'hooks/lib/memory-lint.mjs')) return ctx.skip('~/.claude/hooks/memory-guard.mjs is absent; only the absent-hook case ran');
    const mf = machine(ctx), ws = wsOf(ctx);
    const mem = put(join(claudeOf(ctx), 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory', 'MEMORY.md'), '# memory\n- one\n');
    const list = put(join(ws, 'head-of-operations', 'memory-cleanup-list.md'), 'keep me\n');
    const files = () => [mem, list, mf].map(f => readFileSync(f, 'utf8'));
    const was = files();
    const before = "$memMd = '" + mem + "'";
    passes(ctx, runBlocks(ctx, ['C19'], { before }), 'C19');
    ctx.eq(files(), was, 'memory, list and machine file are back');
    fails(ctx, runBlocks(ctx, ['C19'], { mut: ['C19'], before }), 'C19', /no warning|rows 0/);
    ctx.eq(files()[0], was[0], 'memory is back after the plant');
    ctx.eq(JSON.parse(files()[2]), JSON.parse(was[2]), 'machine file is back after the plant');
  }),

  win('T-RB20', ['git'], ctx => {
    const main = join(wsOf(ctx), 'code', 'main');
    const cli = put(join(main, 'tools/kit/cli.mjs'), `import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const kit = join(process.env.USERPROFILE, '.omnikom-kit'), a = process.argv.slice(2);
if (a[0] === 'update') { const s = a[2]; if (process.env.KIT_UPDATE_SLOT_PATHS) { if (process.env.KIT_UPDATE_SLOT_PATHS !== 'tools/kit,tools/omnikom-cli/sessions') { console.log('selftest PASS wrong list'); process.exit(9); } console.log('selftest FAIL import pack'); process.exit(1); }
  const slot = join(kit, 'bin', s, 'tools', 'kit'); mkdirSync(slot, { recursive: true }); writeFileSync(join(slot, 'cli.mjs'), readFileSync(process.argv[1]));
  writeFileSync(join(kit, 'kit.cmd'), '@node "' + join(slot, 'cli.mjs') + '" %*\\r\\n'); writeFileSync(join(kit, 'current.txt'), s + '\\n'); console.log('kit updated none -> ' + s); }
else if (a[0] === 'selftest') console.log('selftest PASS');\n`);
    put(join(main, 'tools/kit/slot-paths.txt'), 'tools/kit\ntools/omnikom-cli/lib\ntools/omnikom-cli/sessions\n');
    const git = a => spawnSync('git', ['-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', env: ctx.env, timeout: 30000 });
    git(['init', '-q']); git(['add', '-A']); git(['commit', '-q', '-m', 'x']);
    const head = git(['rev-parse', 'HEAD']).stdout.trim();
    put(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), '@node "' + cli + '" %*\r\n');
    const r = runBlocks(ctx, ['C20']); passes(ctx, r, 'C20'); ctx.eq(r.C20.text, 'slot ' + head, 'C20 evidence');
    fails(ctx, runBlocks(ctx, ['C20'], { mut: ['C20'] }), 'C20', /selftest FAIL/);
    ctx.ok(readFileSync(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), 'utf8').includes(head), 'the undo made the slot again');
  }),

  win('T-RB22', ['git'], ctx => {
    const claude = claudeOf(ctx), origin = join(ctx.dir, 'kit-out', 'sync-origin.git'), seed = join(ctx.dir, 'seed');
    const git = (cwd, a) => { const r = spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8', env: ctx.env, timeout: 30000 }); ctx.ok(r.status === 0, 'git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
    // the identity a new machine gets from KIT2-S13c
    put(join(ctx.dir, '.gitconfig'), '[user]\n\tname = sandbox\n\temail = sandbox@kit\n[core]\n\tautocrlf = false\n');
    for (const rel of ['hooks/sync-push.mjs', 'hooks/lib/keep-files.mjs']) {
      const from = join(ctx.real.USERPROFILE, '.claude', rel); if (!existsSync(from)) return ctx.skip('~/.claude/' + rel + ' is absent'); put(join(seed, rel), readFileSync(from));
    }
    put(join(seed, '.gitignore'), '/*\n!/.gitignore\n!/hooks/\n');
    mkdirSync(dirname(origin), { recursive: true });
    git(ctx.dir, ['init', '-q', '-b', 'main', seed]); git(seed, ['add', '-A']); git(seed, ['commit', '-q', '-m', 'seed']);
    git(ctx.dir, ['clone', '-q', '--bare', '-b', 'main', seed, origin]);
    git(ctx.dir, ['clone', '-q', origin, claude]); git(claude, ['remote', 'set-url', '--push', 'origin', 'no-push-kit-slice1']);
    stubKit(ctx, `import { spawnSync } from 'node:child_process'; if (process.argv[3] !== '--enable') process.exit(2);
spawnSync('git', ['-C', ${JSON.stringify(claude)}, 'remote', 'set-url', '--push', 'origin', ${JSON.stringify(origin)}], { timeout: 20000 }); console.log('profile push on');\n`);
    const r = runBlocks(ctx, ['C22']); passes(ctx, r, 'C22');
    ctx.eq(git(origin, ['ls-tree', '--name-only', 'main']).split('\n').filter(f => /^(mine|other)\.md$/.test(f)), ['mine.md', 'other.md'], 'origin main files');
    ctx.ok(/disable cortex-os-sync-push/.test(readFileSync(join(ctx.dir, 'tasks.log'), 'utf8')), 'the hourly sync task is not disabled');
    git(join(ctx.dir, 'other'), ['fetch', '-q']); git(join(ctx.dir, 'other'), ['reset', '-q', '--hard', 'origin/main']);
    // a second round needs new file contents
    git(claude, ['rm', '-q', 'mine.md', 'other.md']); git(claude, ['commit', '-q', '-m', 'clear']); git(claude, ['push', '-q', 'origin', 'HEAD']);
    const p = runBlocks(ctx, ['C22'], { mut: ['C22'] }); fails(ctx, p, 'C22', /CONFLICT in mine\.md/);
    const left = join(claude, 'state', 'sync-conflict.txt');
    ctx.ok(!existsSync(left), 'sync-conflict.txt is not removed: ' + (existsSync(left) ? readFileSync(left, 'utf8') : '') + ' | ' + p.lines.join(' | ') + ' | ' + p.out.slice(-200));
    ctx.eq(git(claude, ['rev-parse', 'HEAD']), git(claude, ['rev-parse', 'origin/main']), 'the profile is back on origin/main');
  }),

  win('T-RB23', [], ctx => {
    machine(ctx);
    const cur = 'a'.repeat(40), slot = join(ctx.dir, '.omnikom-kit', 'bin', cur, 'tools');
    for (const d of ['kit', 'omnikom-cli/lib']) cpSync(join(REPO, 'tools', d), join(slot, d), { recursive: true });
    put(join(ctx.dir, '.omnikom-kit', 'current.txt'), cur + '\n');
    put(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), '@node "' + join(slot, 'kit', 'cli.mjs') + '" %*\r\n');
    const r = runBlocks(ctx, ['C23']); passes(ctx, r, 'C23'); ctx.ok(!/KIT_E2E_FAKE/.test(r.out + r.lines.join()), 'a fake value was printed');
    fails(ctx, runBlocks(ctx, ['C23'], { mut: ['C23'] }), 'C23', /GCM|exit 3 import/);
    ctx.eq(readdirSync(ctx.dir).filter(n => n.startsWith('sec-')), [], 'the sec- dirs are removed');
  }),

  win('T-RB24', ['git'], ctx => {
    realKit(ctx);
    // apply-pack with the 3-way merge (S18, 725129bb) until it is on this branch
    let apply = readFileSync(join(REPO, 'tools/kit/apply-pack.mjs'), 'utf8');
    if (!apply.includes('state.base')) {
      const g = spawnSync('git', ['-C', REPO, 'show', '725129bb:tools/kit/apply-pack.mjs'], { encoding: 'utf8', timeout: 30000 });
      if (g.status !== 0) return ctx.skip('commit 725129bb (the 3-way apply-pack) is not in this clone');
      for (const d of ['kit', 'omnikom-cli/lib']) cpSync(join(REPO, 'tools', d), join(ctx.dir, 'slot', 'tools', d), { recursive: true });
      put(join(ctx.dir, 'slot/tools/kit/apply-pack.mjs'), g.stdout);
      put(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), '@node "' + join(ctx.dir, 'slot/tools/kit/cli.mjs') + '" %*\r\n');
    }
    const pack = a => gzipSync(JSON.stringify({ schema: 1, files: Object.entries({ 'topics/a.md': a, 'topics/b.md': 'b note\n' }).map(([rel, t]) => ({ area: 'memory', rel, sha256: sha(t), b64: Buffer.from(t).toString('base64') })) }));
    const ws = wsOf(ctx); mkdirSync(ws, { recursive: true });
    const first = put(join(ctx.dir, 'kit-in', 'head-pack.json.gz'), pack('a note\n'));
    put(join(ctx.dir, 'kit-in', 'head-pack-2.json.gz'), pack('a note\nMARK-2 from the pack\n'));
    const a0 = spawnSync(join(ctx.dir, '.omnikom-kit', 'kit.cmd'), ['apply-pack', '--file', '"' + first + '"', '--workspace', '"' + ws + '"'], { encoding: 'utf8', env: ctx.env, shell: true, timeout: 60000 });
    ctx.ok(a0.status === 0, 'first apply: ' + a0.stdout + a0.stderr);
    const mem = join(claudeOf(ctx), 'projects', ws.replace(/[^A-Za-z0-9]/g, '-'), 'memory', 'topics');
    const state = join(ctx.dir, '.omnikom-kit', 'state.json'), files = () => [join(mem, 'a.md'), join(mem, 'b.md'), state].map(f => readFileSync(f, 'utf8'));
    const was = files(), params = { c24: { packNote: 'topics/a.md', localNote: 'topics/b.md', mark: 'MARK-2' } };
    fails(ctx, runBlocks(ctx, ['C24'], { mut: ['C24'], params }), 'C24', /CONFLICT|exit 4/);
    ctx.eq(files(), was, 'notes and state.json are back');
    passes(ctx, runBlocks(ctx, ['C24'], { params }), 'C24');
    fails(ctx, runBlocks(ctx, ['C24']), 'C24', /c24/);
  }),

  win('T-RB25', [], ctx => {
    for (const n of ['a', 'b']) put(join(ctx.dir, 'kit-in', 'dupes', n + '.md'), 'same text\n');
    put(join(ctx.dir, 'kit-in', 'dupes', 'c.md'), 'another subject\n');
    stubKit(ctx, `import { readFileSync } from 'node:fs'; const d = process.argv[5]; const same = readFileSync(d + '/a.md', 'utf8') === readFileSync(d + '/b.md', 'utf8');
if (process.argv[7] !== '0.9') process.exit(2); if (same) console.log('a.md ~ b.md 0.99'); console.log('memory dupes: ' + (same ? 1 : 0) + ' pair(s) at 0.9, 0 new row(s)');\n`);
    passes(ctx, runBlocks(ctx, ['C25']), 'C25');
    fails(ctx, runBlocks(ctx, ['C25'], { mut: ['C25'] }), 'C25', /0 pairs/);
    stubKit(ctx, "console.log('kit <pack> [flags]; unknown verb memory'); process.exit(2);");
    fails(ctx, runBlocks(ctx, ['C25']), 'C25', /unknown verb memory/);
  }),

  win('T-RB26', [], ctx => {
    fails(ctx, runBlocks(ctx, ['C26']), 'C26', /memory-route\.mjs/);
    if (!profileFile(ctx, 'hooks/memory-route.mjs')) return ctx.skip('~/.claude/hooks/memory-route.mjs is absent');
    machine(ctx);
    const topic = put(join(claudeOf(ctx), 'projects', wsOf(ctx).replace(/[^A-Za-z0-9]/g, '-'), 'memory', 'topics', 'builder.md'), 'the real pack\n');
    passes(ctx, runBlocks(ctx, ['C26']), 'C26');
    fails(ctx, runBlocks(ctx, ['C26'], { mut: ['C26'] }), 'C26', /empty pack|no context/);
    ctx.eq(readFileSync(topic, 'utf8'), 'the real pack\n', 'builder.md is back');
  }),
];
