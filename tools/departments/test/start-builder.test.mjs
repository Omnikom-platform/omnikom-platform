// Tests for start-builder.mjs and stop-builder.mjs. Nothing real is started or stopped here: the launcher goes to a temp folder,
// the session registry is a temp folder, claude.exe is a dummy file, and the process list and the kill are fakes. The one real
// launch-and-stop is test/start-builder.live.mjs (run once by hand, it costs a Haiku session).
//   node tools/departments/test/start-builder.test.mjs      exit 0 = every check passed. Lines start with "ok  " or "FAIL ".
// OMNIKOM_DEPT_TOOLS points at a copy of the tools (test/start-builder.mutants.mjs runs one broken copy at a time).
import { mkdtempSync, mkdirSync, cpSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.OMNIKOM_DEPT_TOOLS ? resolve(process.env.OMNIKOM_DEPT_TOOLS) : resolve(HERE, '..');
const REPO = process.env.OMNIKOM_REPO_ROOT ? resolve(process.env.OMNIKOM_REPO_ROOT) : resolve(HERE, '..', '..', '..');
const { recordSpawns, sweepOwn, startDecoy, isUp } = await import(pathToFileURL(resolve(HERE, '..', '..', 'omnikom-cli', 'lib', 'owntree.mjs')).href);
const rec = recordSpawns();   // every process this test starts (also a seeded fault that ignores the fake spawn) is recorded: the sweep ends only those trees
let failed = 0, total = 0, skipped = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`); };
// Off the owner's machine (CI on ubuntu-latest) two things are missing: Windows (processes.ps1, cmd launch) and the clean-launch guard
// (~/.claude/hooks/clean-launch-guard.mjs is not in the repo; builder-lib fails closed without it, so everything that reaches the launcher
// check needs it). Those checks print one SKIP line by name; the refusals, the launcher text and the fake-process-table stop checks still run.
const WIN = process.platform === 'win32';
const NEED_WIN = 'needs Windows', NEED_GUARD = 'needs the real clean-launch guard (~/.claude/hooks, not in the repo)';
const gate = (cond, why, name) => { if (cond) return true; skipped++; console.log(`SKIP ${name}: ${why}`); return false; };

// The guard builder-lib loads (OMNIKOM_GUARD_PATH, read at its import): the real one when this machine has it, else the stand-in beside this file,
// so the launcher checks run on CI too. OMNIKOM_TEST_GUARD=fixture forces the stand-in here (what CI sees).
const REALGUARD = join(homedir(), '.claude', 'hooks', 'clean-launch-guard.mjs');
const FORCE_FIXTURE = process.env.OMNIKOM_TEST_GUARD === 'fixture' || !existsSync(REALGUARD);
if (FORCE_FIXTURE) process.env.OMNIKOM_GUARD_PATH = join(HERE, 'clean-launch-guard.fixture.mjs');
const root = mkdtempSync(join(tmpdir(), 'omnikom-sb-'));
const DEPTS = join(root, 'depts'), LAUNCH = join(root, 'launch'), SESSIONS = join(root, 'sessions');
cpSync(join(REPO, 'docs', 'departments'), DEPTS, { recursive: true });
writeFileSync(join(root, 'claude-dummy.exe'), '', 'utf8');
const EXE = join(root, 'claude-dummy.exe');
const FAKEPROC = join(root, 'proc-dummy.exe');   // what the machine file's procExe names here: an empty file, never run (the fake spawn answers for it)
writeFileSync(FAKEPROC, '', 'utf8');
const MACHINE = join(root, 'machine.json');
writeFileSync(MACHINE, JSON.stringify({ procExe: FAKEPROC }), 'utf8');
const NOPROC = join(root, 'machine-noproc.json');
writeFileSync(NOPROC, '{}', 'utf8');
// A seeded fault (the old `cmd /c start`) ignores the fake spawn and really opens a window: cmd.exe /K "<this test's folder>\launch\<name>.cmd".
// sweepWindows() ends every window of this test's folder and returns how many it found: the finally ends them, one check says there were none.
const sweepWindows = () => process.platform === 'win32' ? sweepOwn(rec) : 0;   // ends the process trees of the pids recorded above, never a Name or CommandLine select
const WS = join(root, 'ws');   // the workspace whose departments\<dept>\builders\<slice> folders the builders' worktrees go to (work order 04)
const wtOf = (dept, slice) => join(WS, 'departments', dept, 'builders', slice);
Object.assign(process.env, { OMNIKOM_REPO_ROOT: REPO, OMNIKOM_DEPT_DIR: DEPTS, OMNIKOM_LAUNCH_DIR: LAUNCH, OMNIKOM_SESSIONS_DIR: SESSIONS, OMNIKOM_CLAUDE_EXE: EXE, OMNIKOM_WORKSPACE: WS });
delete process.env.OMNIKOM_BUILDER_BASE;
mkdirSync(SESSIONS);

const cli = (script, args, env = {}) => { const r = spawnSync(process.execPath, [join(TOOLS, script), ...args], { encoding: 'utf8', timeout: 60000, env: { ...process.env, ...env } }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const lib = await import(pathToFileURL(join(TOOLS, 'builder-lib.mjs')).href);   // reads OMNIKOM_GUARD_PATH once, at this import
const start = await import(pathToFileURL(join(TOOLS, 'start-builder.mjs')).href);
const stop = await import(pathToFileURL(join(TOOLS, 'stop-builder.mjs')).href);
const guard = await import(pathToFileURL(REALGUARD).href).catch(() => null);
const GUARD = guard !== null && !FORCE_FIXTURE;   // the REAL guard: only the two checks that call it directly need it; every other launcher check runs on the real guard or the fixture
const filetime = (ms) => String((BigInt(ms) + 11644473600000n) * 10000n);
const putSession = (s) => writeFileSync(join(SESSIONS, `${s.pid}.json`), JSON.stringify(s), 'utf8');
const clearSessions = () => { for (const f of readdirSync(SESSIONS)) rmSync(join(SESSIONS, f), { force: true }); };
const MARKERS = ['CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_ENABLE_CFC', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_PID', 'CLAUDECODE'];

try {
  // --- dry run: the launcher is printed, nothing is written or started
  let r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'slice-1', '--dry-run']);
  check('start: --dry-run prints the launcher and the JSON, exit 0', r.status === 0 && /DRY RUN/.test(r.out) && r.out.includes('--name BUILDER_cli-and-testing_slice-1') && r.out.includes('"name":"BUILDER_cli-and-testing_slice-1"'), r.out);
  check('start: --dry-run writes no launcher and creates no folder', !existsSync(LAUNCH), readdirSync(root).join(','));
  check('start: the model defaults to the charter builder model (cli-and-testing = sonnet)', r.out.includes('--model claude-sonnet-5-5') && r.out.includes('--permission-mode bypassPermissions'), r.out);
  check('start: --dry-run names the worktree under <workspace>\\departments\\<dept>\\builders\\<slice>, the launcher cds there, nothing is made',
    r.out.includes(`worktree would be ${wtOf('cli-and-testing', 'slice-1')} (git worktree add --detach, from backup-gh/master`) && r.out.includes(`cd /d "${wtOf('cli-and-testing', 'slice-1')}"`) && !existsSync(WS), r.out);
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'slice-1', '--model', 'haiku', '--effort', 'high', '--dry-run']);
  check('start: --model and --effort reach the claude command line', r.status === 0 && r.out.includes('--model claude-haiku-5-5 --effort high --permission-mode'), r.out);

  // --- the launcher text, judged by the real guard (not by builder-lib)
  const p = lib.plan({ dept: 'seo-and-audits', slice: 'audit-4c' });
  const text = lib.launcherText(p, EXE);
  if (gate(GUARD, NEED_GUARD, 'launcher: the real clean-launch guard finds no problem')) check('launcher: the real clean-launch guard finds no problem', JSON.stringify(guard.launcherProblems(text)) === '[]', JSON.stringify(guard.launcherProblems(text)));
  if (gate(GUARD, NEED_GUARD, 'launcher: the guard lets Start-Process start it')) check('launcher: the guard lets Start-Process start it', guard.verdict(`Start-Process "${join(LAUNCH, 'x.cmd')}"`, () => text) === null);
  const missing = MARKERS.filter(n => !new RegExp(`^set ${n}=\\r?$`, 'm').test(text));
  check('launcher: every one of the 10 markers is cleared', missing.length === 0, missing.join(','));
  check('launcher: CRLF lines, a title, a cd, the claude line with a name and no prompt', /\r\n/.test(text) && text.includes('title BUILDER_seo-and-audits_audit-4c') && /cd \/d "/.test(text) && / --name BUILDER_seo-and-audits_audit-4c --model claude-sonnet-5-5 --permission-mode bypassPermissions\r\n$/.test(text), JSON.stringify(text.slice(-200)));
  const stripped = text.replace(/^set CLAUDE_PID=\r?$/m, '');   // a marker the guard does not look at: only our own check can catch it
  check('launcher: a launcher that keeps one marker is a problem (the check itself works)', stripped !== text && lib.launcherProblems(stripped).some(x => /CLAUDE_PID/.test(x)), JSON.stringify(lib.launcherProblems(stripped)));
  check('launcher: a launcher that carries a prompt is a problem', lib.launcherProblems(text.replace('--permission-mode', '"do the task now please" --permission-mode')).length > 0);

  // --- refusals
  r = cli('start-builder.mjs', ['--dept', 'no-such-dept', '--slice', 'a', '--dry-run']);
  check('start: a department with no charter is refused (exit 1)', r.status === 1 && /no charter for department "no-such-dept"/.test(r.out), r.out);
  r = cli('start-builder.mjs', ['--dept', 'README', '--slice', 'a', '--dry-run']);
  check('start: README is not a department', r.status === 1 && /no charter/.test(r.out), r.out);
  for (const bad of ['bad slice', 'a&b', 'a"b', 'x_y', '..\\x', '-lead', 'a'.repeat(41), 'a|b', 'a%b']) {
    r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', bad, '--dry-run']);
    check(`start: the slice ${JSON.stringify(bad.length > 20 ? bad.slice(0, 8) + '...' : bad)} is refused`, r.status === 1 && /window title cannot hold/.test(r.out), r.out);
  }
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'a', '--model', 'gpt', '--dry-run']);
  check('start: an unknown model is refused', r.status === 1 && /model "gpt"/.test(r.out), r.out);
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'a', '--effort', 'turbo', '--dry-run']);
  check('start: an unknown effort is refused', r.status === 1 && /effort "turbo"/.test(r.out), r.out);
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'a', '--dry-run'], { OMNIKOM_LAUNCH_DIR: join(root, 'claude-launch') });
  check('start: a launcher folder with "claude" in its path is refused', r.status === 1 && /has "claude" in its path/.test(r.out), r.out);
  mkdirSync(join(root, 'cwd%x'));
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'a', '--cwd', join(root, 'cwd%x'), '--dry-run']);
  check('start: a cwd holding a % is refused (cmd would expand it)', r.status === 1 && /cannot carry/.test(r.out), r.out);
  r = cli('start-builder.mjs', ['--dept', 'cli-and-testing', '--slice', 'a', '--cwd', join(root, 'nowhere'), '--dry-run']);
  check('start: a cwd that does not exist is refused', r.status === 1 && /does not exist/.test(r.out), r.out);
  r = cli('start-builder.mjs', ['--slice', 'a']);
  check('start: no --dept is a refusal', r.status === 1 && /--dept is required/.test(r.out), r.out);

  // --- the builder's worktree (work order 04): where it goes, how the workspace is found, how it is made
  const planOf = (o) => { try { return lib.plan(o); } catch (e) { return { error: e.message }; } };   // a seeded fault that refuses the plan must end as a red check, not as a crash with no FAIL line
  let pw = planOf({ dept: 'platform-build', slice: 'crm-io' });
  check('worktree: without --cwd the builder\'s cwd is <workspace>\\departments\\<dept>\\builders\\<slice> and it is a worktree (it need not exist yet)', pw.cwd === wtOf('platform-build', 'crm-io') && pw.worktree === true, JSON.stringify(pw));
  pw = planOf({ dept: 'platform-build', slice: 'crm-io', cwd: root });
  check('worktree: with --cwd the builder starts there and no worktree is made', pw.cwd === resolve(root) && pw.worktree === false, JSON.stringify(pw));
  {
    const ws2 = join(root, 'ws2');
    mkdirSync(join(ws2, 'code', 'main', '.git'), { recursive: true });
    delete process.env.OMNIKOM_WORKSPACE;
    const found = [lib.findWorkspace(join(ws2, 'code', 'main')), lib.findWorkspace(join(ws2, 'departments', 'platform-build', 'builders', 'x')), lib.findWorkspace(join(root, 'elsewhere'))];
    process.env.OMNIKOM_WORKSPACE = WS;
    check('worktree: the workspace is found by walking up to the folder whose code\\main is a checkout, from code\\main and from a builder\'s worktree; none above a plain folder', found[0] === ws2 && found[1] === ws2 && found[2] === null, JSON.stringify(found));
  }
  const fakeGit = (listed, { fetchOk = true } = {}) => { const calls = []; return { calls, git: (args) => { calls.push(args.join(' ')); if (args[0] === 'worktree' && args[1] === 'list') return { ok: true, out: listed.map(p => `worktree ${p.replace(/\\/g, '/')}\nHEAD abc`).join('\n\n'), err: '' }; if (args[0] === 'fetch') return { ok: fetchOk, out: '', err: fetchOk ? '' : 'fatal: unable to access' }; return { ok: true, out: '', err: '' }; } }; };
  const nd = wtOf('platform-build', 'new-one');
  let fg = fakeGit([REPO]);
  let wr = lib.ensureWorktree(nd, fg.git);
  check('worktree: a new one is made from backup-gh/master after a fetch of master, detached (the builder names its own branch)', wr.made === true && fg.calls.join(' | ') === `worktree list --porcelain | fetch backup-gh master | worktree add --detach ${nd} backup-gh/master`, fg.calls.join(' | '));
  fg = fakeGit([REPO, nd]);
  wr = lib.ensureWorktree(nd, fg.git);
  check('worktree: one that is already a worktree of the repository is kept (a restarted slice): nothing fetched or added', wr.made === false && fg.calls.length === 1, fg.calls.join(' | '));
  mkdirSync(join(root, 'squatter'));
  fg = fakeGit([REPO]);
  let werr = null; try { lib.ensureWorktree(join(root, 'squatter'), fg.git); } catch (e) { werr = e; }
  check('worktree: a folder that exists and is not a worktree is refused, nothing added', werr && /exists and is not a worktree/.test(werr.message) && !fg.calls.some(c => c.startsWith('worktree add')), werr && werr.message);
  fg = fakeGit([REPO], { fetchOk: false });
  werr = null; try { lib.ensureWorktree(nd, fg.git); } catch (e) { werr = e; }
  check('worktree: a failed fetch is BLOCKED and nothing is added (never a worktree of a stale master)', werr && /^BLOCKED: git fetch backup-gh master failed/.test(werr.message) && !fg.calls.some(c => c.startsWith('worktree add')), werr && werr.message);
  r = cli('start-builder.mjs', ['--bogus']);
  check('start: an unknown flag is a usage error (exit 2)', r.status === 2, r.out);
  r = cli('stop-builder.mjs', []);
  check('stop: no --pid is a usage error (exit 2)', r.status === 2, r.out);

  // --- start with a fake window: the session is registered a moment after the launcher is opened
  let opened = null;
  const fakeOpen = (name, path) => { opened = { name, path }; putSession({ pid: process.pid, name, cwd: REPO, startedAt: Date.now(), procStart: filetime(Date.now()), status: 'idle' }); };
  let err = null;
  const N = { ret: 'start: returns {name, pid, model, cwd} once the session is registered', file: 'start: the launcher file was written, opened by that path, and is CRLF',
    twin: 'start: a second session with a live name is refused', dry: 'start: a dry run never opens a window', never: 'start: a session that never registers is BLOCKED and its launcher is removed' };
  const made = [];
  const fakeWt = (dir) => { made.push(dir); return { dir, made: true }; };
  {
    const res = await start.startBuilder({ dept: 'platform-build', slice: 'step-7' }, { open: fakeOpen, wait: async () => {}, worktree: fakeWt });
    check(N.ret, res.name === 'BUILDER_platform-build_step-7' && res.pid === process.pid && res.model === 'claude-sonnet-5-5' && res.cwd === wtOf('platform-build', 'step-7'), JSON.stringify(res));
    check('start: the worktree is made (once, at the builder\'s folder) before the window opens, and the launcher cds into it', made.length === 1 && made[0] === wtOf('platform-build', 'step-7') && opened && readFileSync(opened.path, 'utf8').includes(`cd /d "${wtOf('platform-build', 'step-7')}"`), JSON.stringify(made));
    check(N.file, opened && opened.path === join(LAUNCH, 'BUILDER_platform-build_step-7.cmd') && existsSync(opened.path) && /\r\n/.test(readFileSync(opened.path, 'utf8')), JSON.stringify(opened));
    try { await start.startBuilder({ dept: 'platform-build', slice: 'step-7' }, { open: () => { throw new Error('must not open'); }, wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
    check(N.twin, err && /already running/.test(err.message), err && err.message);
    clearSessions();
    err = null;
    try { await start.startBuilder({ dept: 'platform-build', slice: 'dry', dryRun: true }, { open: () => { throw new Error('must not open'); } }); } catch (e) { err = e; }
    check(N.dry, err === null && !existsSync(join(LAUNCH, 'BUILDER_platform-build_dry.cmd')), err && err.message);
    // the window is a proc keep (the keeper outlives the Claude session that ran this), not `cmd /c start`: the machine file's procExe, through deps.spawn
    const seen = [];
    const spawnOf = (answer) => (cmd, args, opts) => {
      seen.push({ cmd, args, opts });
      if (answer.status === 0 && cmd === FAKEPROC && args[0] === 'keep') { const name = basename(args[args.length - 1], '.cmd'); putSession({ pid: process.pid, name, cwd: REPO, startedAt: Date.now(), procStart: filetime(Date.now()), status: 'idle' }); }
      return answer;
    };
    const KEPT = { status: 0, stdout: 'kept builder pid 1\n', stderr: '' };
    const prevMachine = process.env.OMNIKOM_MACHINE_FILE;
    process.env.OMNIKOM_MACHINE_FILE = MACHINE;
    try {
      clearSessions(); seen.length = 0;
      let kres = {}; err = null;   // a seeded fault must end as a red check, not as a crash: the error is kept and named in the check
      try { kres = await start.startBuilder({ dept: 'platform-build', slice: 'step-8' }, { spawn: spawnOf(KEPT), wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
      const kfile = join(LAUNCH, 'BUILDER_platform-build_step-8.cmd');
      check('start: the window is one proc keep: <procExe> keep builder-<dept>-<slice> --window -- cmd.exe /k <launcher>, and nothing else is spawned (no cmd start)',
        seen.length === 1 && seen[0].cmd === FAKEPROC && JSON.stringify(seen[0].args) === JSON.stringify(['keep', 'builder-platform-build-step-8', '--window', '--', 'cmd.exe', '/k', kfile]) && kres.name === 'BUILDER_platform-build_step-8', JSON.stringify(seen.map(x => [x.cmd, x.args])) + (err ? ' | ' + err.message : ''));
      check('start: the launcher kept titles the window with the builder name (its title line), CRLF', existsSync(kfile) && readFileSync(kfile, 'utf8').split('\r\n').includes('title BUILDER_platform-build_step-8'), existsSync(kfile) ? readFileSync(kfile, 'utf8').slice(0, 300) : 'no launcher');
      clearSessions(); seen.length = 0; err = null;
      try { await start.startBuilder({ dept: 'platform-build', slice: 'step-9' }, { spawn: spawnOf({ status: 2, stdout: '', stderr: 'refused: builder-platform-build-step-9 is already kept' }), wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
      check('start: proc keep exit 2 (already kept) is reported as already running <name>, and the launcher is removed', err && /already running BUILDER_platform-build_step-9/.test(err.message) && !existsSync(join(LAUNCH, 'BUILDER_platform-build_step-9.cmd')), err && err.message);
      clearSessions(); err = null;
      try { await start.startBuilder({ dept: 'platform-build', slice: 'step-11' }, { spawn: spawnOf({ status: 1, stdout: '', stderr: 'boom from proc' }), wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
      check('start: any other failure of proc keep is BLOCKED with proc\'s own line (not already running), and the launcher is removed', err && /^BLOCKED: .*boom from proc/.test(err.message) && !/already running/.test(err.message) && !existsSync(join(LAUNCH, 'BUILDER_platform-build_step-11.cmd')), err && err.message);
      const GONE = join(root, 'machine-gone.json');
      writeFileSync(GONE, JSON.stringify({ procExe: join(root, 'no-such-proc.exe') }), 'utf8');
      process.env.OMNIKOM_MACHINE_FILE = GONE; seen.length = 0; err = null;
      try { await start.startBuilder({ dept: 'platform-build', slice: 'step-12' }, { spawn: spawnOf(KEPT), wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
      check('start: a procExe naming a file that does not exist is BLOCKED (build.cmd named); nothing spawned', err && /^BLOCKED:/.test(err.message) && /build\.cmd/.test(err.message) && seen.length === 0, err ? err.message : 'no error');
      process.env.OMNIKOM_MACHINE_FILE = NOPROC; seen.length = 0; err = null;
      try { await start.startBuilder({ dept: 'platform-build', slice: 'step-10' }, { spawn: spawnOf(KEPT), wait: async () => {}, worktree: fakeWt }); } catch (e) { err = e; }
      check('start: no procExe in the machine file is BLOCKED naming procExe and proc\'s build.cmd; nothing spawned and no launcher written', err && /^BLOCKED:/.test(err.message) && /procExe/.test(err.message) && /build\.cmd/.test(err.message) && seen.length === 0 && !existsSync(join(LAUNCH, 'BUILDER_platform-build_step-10.cmd')), err && err.message);
      check('start: after the starts above no window of this test is open (every start went through the fake spawn; a seeded fault must never open a real window)', sweepWindows() === 0);
    } finally { if (prevMachine === undefined) delete process.env.OMNIKOM_MACHINE_FILE; else process.env.OMNIKOM_MACHINE_FILE = prevMachine; }
  }
  {   // the cleanup after a timeout lists and kills through the deps.list / deps.kill seam (a fake table here: nothing real is listed or killed, on any machine)
    const C0 = Date.UTC(2026, 10, 1, 6, 0, 0), NM = 'BUILDER_platform-build_never';
    const tbl = [
      { pid: 7001, ppid: 1, created: C0, name: 'claude.exe', cmd: `claude.exe --name ${NM} --model claude-sonnet-5-5` },
      { pid: 7002, ppid: 7001, created: C0 + 100, name: 'node.exe', cmd: 'node mcp.mjs' },
      { pid: 7003, ppid: 1, created: C0, name: 'cmd.exe', cmd: `cmd.exe /k ${join(LAUNCH, NM + '.cmd')}` },
      { pid: 7004, ppid: 1, created: C0, name: 'claude.exe', cmd: 'claude.exe --name BUILDER_other_slice' },
    ];
    const killedNever = [];
    err = null;
    try { await start.startBuilder({ dept: 'platform-build', slice: 'never' }, { open: () => {}, wait: async () => {}, waitMs: 2000, worktree: fakeWt, list: () => tbl.map(x => ({ ...x })), kill: (pid) => killedNever.push(pid) }); } catch (e) { err = e; }
    check(N.never, err && /BLOCKED: no session named BUILDER_platform-build_never/.test(err.message) && !existsSync(join(LAUNCH, 'BUILDER_platform-build_never.cmd')), err && err.message);
    check('start: the cleanup after a timeout ends that session\'s tree and its window, and no other session', JSON.stringify([...killedNever].sort()) === '[7001,7002,7003]', JSON.stringify(killedNever));
  }

  // --- the worktree door: --no-session, --base, --branch and the path rule
  {
    const wcalls = [];
    const recWt = (dir, o) => { wcalls.push({ dir, o }); return { dir, made: true }; };
    const boom = () => { throw new Error('must not be called'); };
    let e1 = null, res2 = null;
    try { res2 = await start.startBuilder({ dept: 'platform-build', slice: 'door-1', noSession: true, base: 'abc1234', branch: 'check/platform-build/door-1' }, { open: boom, spawn: boom, wait: boom, worktree: recWt }); } catch (e) { e1 = e; }
    check('door: --no-session makes the worktree and never opens a window (open, spawn and wait are not called)', !e1 && res2 && res2.noSession === true && wcalls.length === 1 && wcalls[0].dir === wtOf('platform-build', 'door-1') && !existsSync(join(LAUNCH, 'BUILDER_platform-build_door-1.cmd')), e1 ? e1.message : JSON.stringify({ res2, wcalls }));
    check('door: --base and --branch reach the worktree call', wcalls.length === 1 && wcalls[0].o && wcalls[0].o.base === 'abc1234' && wcalls[0].o.branch === 'check/platform-build/door-1', JSON.stringify(wcalls));
    const dd = wtOf('platform-build', 'door-3');
    const doorGit = (catOk = true) => { const calls = []; return { calls, git: (args) => { calls.push(args.join(' ')); if (args[0] === 'worktree' && args[1] === 'list') return { ok: true, out: 'worktree ' + REPO.replace(/\\/g, '/') + '\nHEAD abc', err: '' }; if (args[0] === 'cat-file') return { ok: catOk, out: '', err: catOk ? '' : 'fatal: Not a valid object name' }; return { ok: true, out: '', err: '' }; } }; };
    let dg = doorGit();
    lib.ensureWorktree(dd, dg.git, { base: 'abc1234', branch: 'check/platform-build/door-3' });
    check('door: --base gives worktree add with that sha and no fetch runs', dg.calls.some(c => c === `worktree add -b check/platform-build/door-3 ${dd} abc1234`) && !dg.calls.some(c => c.startsWith('fetch')), dg.calls.join(' | '));
    check('door: --branch gives worktree add -b <branch> and no --detach', !dg.calls.some(c => c.includes('--detach')) && dg.calls.some(c => c.startsWith('worktree add -b ')), dg.calls.join(' | '));
    dg = doorGit(false); let ue = null;
    try { lib.ensureWorktree(dd, dg.git, { base: 'deadbeef' }); } catch (e) { ue = e; }
    check('door: an unknown sha is refused and nothing is added', ue && /deadbeef/.test(ue.message) && !dg.calls.some(c => c.startsWith('worktree add')), ue ? ue.message : dg.calls.join(' | '));
    let pe = null; const outside = join(root, 'elsewhere', 'wt');
    try { await start.startBuilder({ dept: 'platform-build', slice: 'door-2', noSession: true, cwd: outside }, { open: boom, worktree: recWt }); } catch (e) { pe = e; }
    check('door: a path outside departments\\<dept>\\builders is refused (exit 2) and nothing is made', pe && pe.exit === 2 && wcalls.length === 1, pe ? pe.message : 'no error');
    r = cli('start-builder.mjs', ['--dept', 'platform-build', '--slice', 'door-2', '--no-session', '--cwd', outside]);
    check('door: the same refusal from the command line is exit 2 and the folder is not made', r.status === 2 && !existsSync(outside), r.out);
    pe = null;
    try { await start.startBuilder({ dept: 'platform-build', slice: 'door-4', noSession: true, branch: 'check/other/x' }, { open: boom, worktree: recWt }); } catch (e) { pe = e; }
    check('door: a branch that is not check/<dept>/<slice> is refused (exit 2)', pe && pe.exit === 2 && wcalls.length === 1, pe ? pe.message : 'no error');
  }

  // --- the worktree door with the REAL ensureWorktree and REAL git, in a throwaway repository (a child process whose repository root is that repository)
  {
    const tr = join(root, 'real-repo');
    const g = (cwd, ...a) => { const x = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', timeout: 60000 }); return { status: x.status, stdout: String(x.stdout || '') }; };
    mkdirSync(tr); g(tr, 'init', '-q'); writeFileSync(join(tr, 'a.txt'), 'a');
    mkdirSync(join(tr, 'tools', 'icm'), { recursive: true }); writeFileSync(join(tr, '.gitignore'), '/icm/\n');
    writeFileSync(join(tr, 'tools', 'icm', 'index.mjs'), "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync('icm', { recursive: true }); writeFileSync('icm/index.json', process.argv.slice(2).join(' '));\n");
    g(tr, 'add', '-A'); g(tr, 'commit', '-q', '-m', 'one');
    const sha = g(tr, 'rev-parse', 'HEAD').stdout.trim();
    const realEnv = { OMNIKOM_REPO_ROOT: tr };
    const rd = wtOf('platform-build', 'real-1');
    r = cli('start-builder.mjs', ['--dept', 'platform-build', '--slice', 'real-1', '--no-session', '--base', sha, '--branch', 'check/platform-build/real-1'], realEnv);
    const onBranch = g(rd, 'symbolic-ref', '--short', 'HEAD').stdout.trim(), at = g(rd, 'rev-parse', 'HEAD').stdout.trim();
    check('door real git: --no-session --base <sha> --branch makes the worktree at departments\\<dept>\\builders\\<slice> on that branch at that sha, exit 0', r.status === 0 && existsSync(rd) && onBranch === 'check/platform-build/real-1' && at === sha, r.out + onBranch + at);
    const idx = join(rd, 'icm', 'index.json');
    check('door real git: the new worktree has its icm/ index (not committed: the worktree makes its own), nothing to commit, stdout stays one JSON line', existsSync(idx) && readFileSync(idx, 'utf8') === '--quiet' && g(rd, 'status', '--porcelain').stdout === '' && r.out.trim().split('\n').length === 1, r.out + existsSync(idx) + g(rd, 'status', '--porcelain').stdout);
    writeFileSync(join(tr, 'tools', 'icm', 'index.mjs'), 'process.exit(1);\n'); g(tr, 'commit', '-q', '-am', 'two');
    r = cli('start-builder.mjs', ['--dept', 'platform-build', '--slice', 'real-3', '--no-session', '--base', g(tr, 'rev-parse', 'HEAD').stdout.trim(), '--branch', 'check/platform-build/real-3'], realEnv);
    check('door real git: a generator that fails keeps the worktree and names the command to run', r.status === 0 && existsSync(wtOf('platform-build', 'real-3')) && /icm\/ index was not made .*node tools\/icm\/index\.mjs/.test(r.out), r.out);
    const rd2 = wtOf('platform-build', 'real-2');
    {
      const child = join(root, 'real-old-call.mjs');
      writeFileSync(child, `import { startBuilder } from ${JSON.stringify(pathToFileURL(join(TOOLS, 'start-builder.mjs')).href)};
try { await startBuilder({ dept: 'platform-build', slice: 'real-2' }, { open: () => { throw new Error('STOPPED AFTER THE WORKTREE'); }, wait: async () => {}, waitMs: 1 }); } catch (e) { console.log(String(e && e.stack || e).split('\\n').slice(0, 2).join(' | ')); }`, 'utf8');
      const c = spawnSync(process.execPath, [child], { encoding: 'utf8', timeout: 60000, env: { ...process.env, ...realEnv, OMNIKOM_BUILDER_BASE: sha } });
      check('door real git: the call without a door flag still reaches git (no "is not a function") and makes the worktree', !/is not a function/.test(c.stdout + c.stderr) && existsSync(rd2) && g(rd2, 'rev-parse', 'HEAD').stdout.trim() === sha, (c.stdout || '') + (c.stderr || ''));
    }
  }

  // --- the real process list parses and holds this process
  if (gate(WIN, NEED_WIN, 'processes: the real listing parses and holds this process with a creation time')) {
    const procs = lib.listProcesses();
    const me = procs.find(x => x.pid === process.pid);
    check('processes: the real listing parses and holds this process with a creation time', Array.isArray(procs) && me && me.name.toLowerCase() === 'node.exe' && Math.abs(me.created - (Date.now() - process.uptime() * 1000)) < 5000, JSON.stringify(me));
  }

  // --- stop, on a fake process table (nothing real is killed)
  const T0 = Date.UTC(2026, 10, 1, 5, 0, 0);
  const table = () => [
    { pid: 900, ppid: 1, created: T0 - 5000, name: 'explorer.exe', cmd: '' },
    { pid: 1000, ppid: 900, created: T0, name: 'claude.exe', cmd: 'claude.exe --name BUILDER_x_y' },
    { pid: 1001, ppid: 1000, created: T0 + 100, name: 'node.exe', cmd: 'node mcp.mjs' },
    { pid: 1002, ppid: 1001, created: T0 + 200, name: 'conhost.exe', cmd: '' },
    { pid: 1003, ppid: 1000, created: T0 - 50, name: 'old.exe', cmd: 'a pid that is older than its parent' },
    { pid: 2000, ppid: 1, created: T0, name: 'other.exe', cmd: 'unrelated' },
  ];
  const fake = (procsNow, { keep = [] } = {}) => { const killed = []; return { killed, deps: { list: () => procsNow.map(x => ({ ...x })), kill: (pid) => { killed.push(pid); if (!keep.includes(pid)) { const i = procsNow.findIndex(x => x.pid === pid); if (i >= 0) procsNow.splice(i, 1); } }, wait: async () => {} } }; };
  clearSessions();
  err = null;
  try { await stop.stopBuilder({ pid: 1000 }, fake(table()).deps); } catch (e) { err = e; }
  check('stop: a pid with no registry file is refused', err && /not a registered Claude session/.test(err.message), err && err.message);
  putSession({ pid: 1000, name: 'HEAD_Platform-build_2026-11-01', procStart: filetime(T0) });
  let f = fake(table());
  err = null;
  try { await stop.stopBuilder({ pid: 1000 }, f.deps); } catch (e) { err = e; }
  check('stop: a session that is not a BUILDER_ is refused and nothing is killed', err && /does not start with BUILDER_/.test(err.message) && f.killed.length === 0, err && err.message);
  putSession({ pid: 1000, name: 'BUILDER_x_y', procStart: filetime(T0 + 60000) });
  f = fake(table());
  err = null;
  try { await stop.stopBuilder({ pid: 1000 }, f.deps); } catch (e) { err = e; }
  check('stop: a pid whose creation time is not the session start (reused) is refused, nothing killed', err && /reused/.test(err.message) && f.killed.length === 0, err && err.message);
  putSession({ pid: 1000, name: 'BUILDER_x_y', procStart: filetime(T0) });
  f = fake(table());
  let out = await stop.stopBuilder({ pid: 1000 }, f.deps);
  check('stop: kills the tree innermost first and nothing else', JSON.stringify(f.killed) === '[1002,1001,1000]' && out.left.length === 0, JSON.stringify({ killed: f.killed, out }));
  check('stop: a child older than its parent and an unrelated process are left alone', !f.killed.includes(1003) && !f.killed.includes(2000) && !f.killed.includes(900));
  f = fake(table(), { keep: [1001] });
  out = await stop.stopBuilder({ pid: 1000 }, f.deps);
  check('stop: a process that survives the kill is reported in "left"', out.left.some(x => x.pid === 1001), JSON.stringify(out.left));
  // the listing taken just before the kills shows a different creation time for the pid: skipped, not killed
  let calls = 0;
  const base = table();
  const reused = { killed: [], deps: { list: () => (++calls <= 1 ? base.map(x => ({ ...x })) : base.map(x => ({ ...x, created: x.pid === 1000 ? T0 + 99999 : x.created }))), kill: (pid) => reused.killed.push(pid), wait: async () => {} } };
  out = await stop.stopBuilder({ pid: 1000 }, reused.deps);
  check('stop: a pid whose creation time changed since the first listing is skipped, not killed', !reused.killed.includes(1000) && out.skipped.some(x => x.pid === 1000 && /reused/.test(x.why)), JSON.stringify({ killed: reused.killed, skipped: out.skipped }));
  const gone = fake(table().filter(x => x.pid !== 1000));
  out = await stop.stopBuilder({ pid: 1000 }, gone.deps).catch(e => ({ note: `threw: ${e.message}`, left: [], skipped: [] }));
  check('stop: a session whose process is already gone is reported as such, exit-clean', out.note === 'already gone' && out.left.length === 0 && gone.killed.length === 0, JSON.stringify(out));
  err = null;
  try { await stop.stopBuilder({ pid: -3 }, f.deps); } catch (e) { err = e; }
  check('stop: a non-positive pid is refused', err && /positive whole number/.test(err.message), err && err.message);
  {   // a decoy: cmd.exe with this test's folder in its command line, started outside the code under test; the sweep must leave it alive (SKIP off Windows)
    const name = 'start: a decoy cmd.exe with this test\'s folder in its command line survives the sweep';
    if (gate(WIN, NEED_WIN, 'start: a decoy cmd.exe with this test\'s folder in its command line survives the sweep')) {
      const pid = startDecoy(root, rec);
      try { sweepWindows(); check(name, isUp(pid)); } finally { spawnSync('taskkill', ['/PID', String(pid), '/F'], { timeout: 30000 }); }   // ended by its own pid
    }
  }
} finally {
  sweepWindows();
  rec.stop();
  rmSync(root, { recursive: true, force: true });
}
if (skipped) console.log(`SKIPPED: ${skipped} (not counted below; need Windows or the clean-launch guard)`);
console.log(failed ? `FAILED: ${failed} of ${total}` : `OK: ${total} of ${total} checks passed`);
process.exit(failed ? 1 : 0);
