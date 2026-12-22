// e2e.mjs: the end-to-end test of the kit in Windows Sandbox, host side (plan sec. 6).
//   node tools/kit/e2e/e2e.mjs run --ref <master|40-hex> --kit <KIT> [--mutate C0,C2,... | --red-run] [--profile-ref <40-hex>] [--workspace <path>]
// --workspace = where the sandbox installs (any drive and folder name, with or without a space), handed over as params.workspace.
// The check ids are check-ids.json (the only place a count comes from). --mutate = run 2 (each planted check fails for its EXPECT),
// --red-run = run 1 on the old code (C0-C13 pass, every newer check fails for its RED1), --profile-ref = the profile at that sha.
// Exit: 0 SANDBOX PASS and HOST PASS | 1 a FAIL | 2 usage | 3 BLOCKED (a sandbox is open; never killed by name; the VERDICT lists the processes)
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, rmdirSync, copyFileSync, existsSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'cli.mjs');
const MAIN_URL = 'https://github.com/Omnikom-platform/omnikom-platform.git';
// what e2e.mjs puts into e2e\in: the made files go again after the run, params.json and run-e2e.ps1 stay
const MADE_IN = ['cortex-os.bundle', 'head-pack.json.gz', 'head-pack-2.json.gz', 'position-fixture.md', 'dupes'];
const KNOWN_IN = [...MADE_IN, 'params.json', 'run-e2e.ps1'];
const DEFAULT_WORKSPACE = 'C:\\Omnikom Platform';
const CHECK_IDS = JSON.parse(readFileSync(join(HERE, 'check-ids.json'), 'utf8'));
const MUTABLE = CHECK_IDS.filter(c => c !== 'C1');
// run 2: the words a planted check fails with. A FAIL for another reason proves nothing about the check.
const EXPECT = {
  C0: /succeeded/, C2: /below/, C3: /dirty line/, C4: /!= (ref|master)/, C5: /D:\/ value/, C6: /sha differs/, C7: /lacks the position last line/,
  C8: /procExe/, C9: /set: GH_TOKEN/, C10: /position-session-start\.mjs exit/, C11: /second bootstrap exit/, C12: /extra-name/, C13: /push url/,
  C14: /BOM|EF BB BF/, C15: /signer/, C16: /transformers|ERR_MODULE_NOT_FOUND|Cannot find/, C17: /@latest/, C18: /rotate failed 4: .*archive length 0/,
  C19: /no warning|rows 0/, C20: /selftest FAIL/, C22: /CONFLICT in mine\.md/, C23: /GCM|exit 3 import/, C24: /CONFLICT|exit 4/, C25: /0 pairs/, C26: /empty pack|no context/,
};
// run 1 (--red-run): the words each check added by slice 2 fails with on the code before it
const RED1 = {
  C14: /BOM/, C15: /drive-install\.ps1/, C16: /transformers|Cannot find/, C17: /@latest/, C18: /unknown verb position/, C19: /memory-guard\.mjs/,
  C20: /unknown verb update/, C21: /kit-lease/, C22: /unknown verb profile-sync/, C23: /secrets\.mjs/, C24: /exit 4/, C25: /unknown verb memory/, C26: /memory-route\.mjs/,
};
export const isSandboxProc = n => /^WindowsSandbox/i.test(n);   // detection only, never a kill (S5 sets the names S0 records)
// cmd start with verbatim args: the .wsb path may have spaces, so it goes quoted
export const sandboxStartArgs = wsb => ['/c', 'start', '""', '"' + wsb + '"'];
const MIN = 60000;

export function renderWsb(template, kit) { return template.split('<KIT>').join(String(kit).replace(/\//g, '\\').replace(/\\+$/, '')); }

// the sandbox verdict from result-<stamp>.log: -> { pass, text }. ids = the checks the log must hold, each exactly once.
export function judgeSandbox(log, mutate = [], { redRun = false, ids = CHECK_IDS } = {}) {
  const lines = String(log).replace(/^\uFEFF/, '').split(/\r?\n/); // PowerShell writes the log with a BOM: without this C0 (line 1) was never counted
  const fail = why => ({ pass: false, text: 'SANDBOX FAIL ' + why });
  // a failed undo or a script error: the checks after it ran on a state nobody knows
  const note = lines.find(l => /^NOTE (undo|script error)\b/.test(l));
  if (note) return fail(note.slice(0, 300));
  const rows = lines.map(l => /^(PASS|FAIL) (C\d+)\b(.*)$/.exec(l)).filter(Boolean).map(m => ({ ok: m[1] === 'PASS', id: m[2], ev: m[3].trim() }));
  // a PASS line with no evidence text tells the owner nothing: it fails, for every check
  const bare = rows.filter(r => r.ok && !r.ev).map(r => r.id);
  if (bare.length) return fail('no evidence ' + bare.join(','));
  const got = rows.map(r => r.id), missing = ids.filter(i => !got.includes(i)), extra = got.filter(i => !ids.includes(i)), twice = [...new Set(got.filter((i, n) => got.indexOf(i) !== n))];
  if (missing.length || extra.length || twice.length) return fail('check set: ' + [['missing', missing], ['not in the list', extra], ['twice', twice]].filter(x => x[1].length).map(x => x[0] + ' ' + x[1].join(',')).join('; '));
  const failed = rows.filter(r => !r.ok), passed = rows.length - failed.length, names = failed.map(r => r.id).sort();
  if (redRun) {
    const want = ids.filter(i => RED1[i]);
    const green = want.filter(i => !names.includes(i)), old = names.filter(i => !want.includes(i)), wrong = failed.filter(r => RED1[r.id] && !RED1[r.id].test(r.ev)).map(r => r.id);
    const ok = !green.length && !old.length && !wrong.length;
    return { pass: ok, text: 'SANDBOX ' + (ok ? 'PASS' : 'FAIL') + ' red run: ' + (want.length - green.length - wrong.length) + ' of ' + want.length + ' new checks failed for their reason' + (green.length ? '; passed: ' + green.join(',') : '') + (wrong.length ? '; wrong reason: ' + wrong.join(',') : '') + (old.length ? '; old checks failed: ' + old.join(',') : '') };
  }
  if (mutate.length) {
    // a plant that threw ("FAIL Cn plant failed: ...") was never caught by its check
    const crashed = failed.filter(r => r.ev.startsWith('plant failed:')).map(r => r.id);
    const wrong = failed.filter(r => mutate.includes(r.id) && !crashed.includes(r.id) && !(EXPECT[r.id] && EXPECT[r.id].test(r.ev))).map(r => r.id);
    const ok = !crashed.length && !wrong.length && JSON.stringify(names) === JSON.stringify([...mutate].sort());
    return { pass: ok, text: 'SANDBOX ' + (ok ? 'PASS' : 'FAIL') + ' mutate ' + failed.length + ' of ' + mutate.length + ' planted checks failed (' + names.join(',') + ')' + (crashed.length ? '; plant failed: ' + crashed.join(',') : '') + (wrong.length ? '; wrong reason: ' + wrong.join(',') : '') };
  }
  const n = ids.length + '/' + ids.length, ok = failed.length === 0 && lines.includes('SANDBOX PASS ' + n);
  return { pass: ok, text: 'SANDBOX ' + (ok ? 'PASS ' + n : 'FAIL ' + passed + '/' + ids.length + (names.length ? ' (' + names.join(',') + ')' : '')) };
}

// C18's POSITION.md: 34,907 lines, about 4 MB, a "## " block every 200 lines, the last one 215 lines from the end. No client text.
export function positionFixture() {
  const total = 34907, lastHead = total - 215, lines = ['# position (made by e2e.mjs for C18)', ''];
  for (let i = 2; i < total; i++) lines.push(i <= lastHead && (lastHead - i) % 200 === 0 ? '## 2026-01-01 block at line ' + (i + 1) : '- line ' + String(i + 1).padStart(5, '0') + ' of a made position file for the rotate check, no client text, nothing in it to keep or to read, only there to fill it');
  return lines.join('\n') + '\n';
}

// C25's notes: a and b say the same thing in other words, c is about something else
export function dupesFixture() {
  const note = (name, description, body) => '---\nname: ' + name + '\ndescription: ' + description + '\nmetadata:\n  type: feedback\n---\n\n' + body + '\n';
  return {
    'a.md': note('test-before-commit', 'run the tests before every commit', 'Run the test suite before every commit. A commit with a failing test is not allowed.'),
    'b.md': note('tests-before-commit', 'run the tests before each commit', 'Run the test suite before each commit. A commit with a failing test is not allowed.'),
    'c.md': note('office-coffee', 'where the coffee beans are kept', 'The coffee beans are in the blue tin on the top shelf of the kitchen cupboard.'),
  };
}

// C24's second pack: one memory note of the head pack changed; C24 changes another one on the machine. -> { gz, c24 }
function secondPack(gz, mark) {
  const pack = JSON.parse(gunzipSync(gz).toString('utf8'));
  const notes = pack.files.filter(f => f.area === 'memory' && f.rel !== 'MEMORY.md').sort((a, b) => (a.rel < b.rel ? -1 : 1));
  if (notes.length < 2) throw new Error('the head pack needs 2 memory notes besides MEMORY.md (C24), it has ' + notes.length);
  const [changed, local] = notes;
  const buf = Buffer.concat([Buffer.from(changed.b64, 'base64'), Buffer.from('\n' + mark + '\n')]);
  Object.assign(changed, { sha256: createHash('sha256').update(buf).digest('hex'), size: buf.length, b64: buf.toString('base64') });
  return { gz: gzipSync(JSON.stringify(pack)), c24: { packNote: changed.rel, localNote: local.rel, mark } };
}

// e2e\in\cortex-os.bundle = main of ~/.claude, or of a throwaway bare clone set to --profile-ref (never a ref written in ~/.claude) -> the sha
function makeBundle(deps, claude, bundle, profileRef, temps) {
  const git = (dir, ...a) => deps.exec('git', ['-C', dir, ...a]);
  const need = (r, what) => { if (r.status !== 0) throw new Error(what + ' exit ' + r.status + ' ' + String(r.stderr || '').slice(0, 150)); return r; };
  let from = claude;
  if (profileRef) {
    from = mkdtempSync(join(deps.env.TEMP || tmpdir(), 'kit-profile-')); temps.push(from);
    need(deps.exec('git', ['clone', '--quiet', '--bare', claude, from]), 'git clone of ~/.claude');
    // the laptop's ~/.claude can lag the pushes until sync-pull runs: take the sha from the cortex-os origin
    if (git(from, 'cat-file', '-e', profileRef + '^{commit}').status !== 0) {
      const url = need(git(claude, 'remote', 'get-url', 'origin'), 'git remote get-url').stdout.trim();
      need(git(from, 'fetch', '--quiet', url, profileRef), 'git fetch of --profile-ref');
    }
    need(git(from, 'update-ref', 'refs/heads/main', profileRef), 'git update-ref of --profile-ref');
  }
  need(git(from, 'bundle', 'create', bundle, 'main'), 'git bundle create');
  need(deps.exec('git', ['bundle', 'verify', bundle]), 'git bundle verify');
  return profileRef || git(claude, 'rev-parse', 'main').stdout.trim();
}

// a "kit hourly" command line, as the task (kit.cmd) or the slot (cli.mjs) starts it
const HOURLY = /(kit\.cmd"?|cli\.mjs"?)\s+hourly\b/;

// the hold of plan 3.6a: kit hourly on this machine does nothing while the hold's stamp is younger than 2 h -> release().
// A run can take longer (30 min boot + 90 min + 10 min to close, after the setup), so the stamp lies 2 h ahead: 4 h in all. It is
// written once: host-snap.mjs compares this file's size and time before and after.
const HOLD_AHEAD_MS = 120 * 60000;
function holdHourly(env, now) {
  const dir = join(env.USERPROFILE || env.HOME || homedir(), '.omnikom-kit'), file = join(dir, 'e2e-hold'), made = !existsSync(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, new Date(now + HOLD_AHEAD_MS).toISOString());
  return () => { rmSync(file, { force: true }); if (made) { try { rmdirSync(dir); } catch { /* something else is in it now */ } } };
}

// polls until test() or the cap; -> true when test() held
async function waitFor(test, deps, capMs, stepMs) {
  const end = deps.now() + capMs;
  for (;;) { if (test()) return true; if (deps.now() >= end) return false; await deps.sleep(stepMs); }
}

export function realDeps() {
  // a git that asks for a password would hang the run
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  return {
    env,
    cmdLines: () => {
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'], { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
      if (r.status !== 0 || !r.stdout) throw new Error('process command lines unreadable (exit ' + r.status + ')');
      return r.stdout.split(/\r?\n/).filter(Boolean);
    },
    exec: (cmd, args, opts = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20 * MIN, maxBuffer: 64 * 1024 * 1024, env, ...opts }); return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }; },
    listProcs: () => { const r = spawnSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 60000 }); return (r.stdout || '').split(/\r?\n/).map(l => (/^"([^"]+)"/.exec(l) || [])[1]).filter(Boolean); },
    startSandbox: wsb => { const c = spawn('cmd', sandboxStartArgs(wsb), { windowsVerbatimArguments: true, stdio: 'ignore', detached: true }); c.unref(); },
    sleep: ms => new Promise(r => setTimeout(r, ms)), now: () => Date.now(),
    hostSnap: async () => (await import('./host-snap.mjs')).snap(),
  };
}

export async function run(argv, deps = realDeps(), io = { say: l => process.stdout.write(l + '\n') }) {
  const say = io.say, hs = deps.hostSnap;
  const flags = {}; const [verb, ...rest] = argv; let bad = verb !== 'run';
  for (let i = 0; i < rest.length; i++) {
    const name = (/^--(ref|kit|mutate|profile-ref|red-run|workspace)$/.exec(rest[i]) || [])[1];
    if (!name) { bad = true; break; }
    flags[name] = name === 'red-run' ? true : rest[++i] || '';
  }
  const mutate = flags.mutate ? flags.mutate.split(',') : [], redRun = !!flags['red-run'], profileRef = flags['profile-ref'];
  // a folder on a drive letter: the sandbox gets it with backslashes and no trailing one
  const workspace = (flags.workspace ?? DEFAULT_WORKSPACE).replace(/\//g, '\\').replace(/\\+$/, '');
  if (!/^[A-Za-z]:\\[^<>:"|?*]+$/.test(workspace)) bad = true;
  if (bad || !flags.kit || !(flags.ref === 'master' || /^[0-9a-f]{40}$/.test(flags.ref || '')) || mutate.some(c => !MUTABLE.includes(c)) || (redRun && mutate.length) || (profileRef !== undefined && !/^[0-9a-f]{40}$/.test(profileRef))) {
    say('usage: e2e.mjs run --ref <master|40-hex> --kit <KIT> [--mutate ' + MUTABLE.join(',') + ' | --red-run] [--profile-ref <40-hex>] [--workspace <drive:\\folder>]'); return 2;
  }
  const kit = flags.kit, inDir = join(kit, 'e2e', 'in'), outDir = join(kit, 'e2e', 'out'), syncOrigin = join(outDir, 'sync-origin.git');
  const sandboxOpen = () => deps.listProcs().filter(isSandboxProc);
  // 1. a sandbox process running = exit 3; make in and out; remove only the known names
  const open = sandboxOpen();
  if (open.length) { say('BLOCKED a sandbox is open: ' + open.join(', ')); return 3; }
  mkdirSync(inDir, { recursive: true }); mkdirSync(outDir, { recursive: true });
  const rmTree = p => rmSync(p, { recursive: true, force: true, maxRetries: 3 });
  for (const n of KNOWN_IN) rmTree(join(inDir, n));
  rmTree(syncOrigin);
  const stamp = new Date(deps.now()).toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const verdict = lines => { writeFileSync(join(outDir, 'VERDICT-' + stamp + '.txt'), lines.join('\n') + '\n'); for (const l of lines) say(l); };
  // 2. this machine's own kit hourly must not write between the two host snapshots: hold it, then wait for a running one to end
  const release = holdHourly(deps.env, deps.now());
  const temps = [];
  try {
    const hourly = () => deps.cmdLines().some(l => HOURLY.test(l));
    if (!(await waitFor(() => !hourly(), deps, 10 * MIN, 5000))) { verdict(['BLOCKED e2e: kit hourly still running after 10 min']); return 3; }
    let before = null, sandbox = { pass: false, text: 'SANDBOX FAIL not run' }, blocked = null;
    try {
      // 3. host before
      before = await hs(); writeFileSync(join(outDir, 'host-before-' + stamp + '.json'), JSON.stringify(before) + '\n');
      // 4. the profile bundle, verified, and a bare origin of it the sandbox may push to
      const home = deps.env.USERPROFILE || deps.env.HOME || homedir(), claude = join(home, '.claude');
      const bundle = join(inDir, 'cortex-os.bundle');
      const profileSha = makeBundle(deps, claude, bundle, profileRef, temps);
      let r = deps.exec('git', ['clone', '--quiet', '--bare', '-b', 'main', bundle, syncOrigin]); if (r.status !== 0) throw new Error('git clone of the sync origin exit ' + r.status);
      // 5. the pack, the second pack and the two fixtures
      const packFile = join(inDir, 'head-pack.json.gz');
      r = deps.exec('node', [CLI, 'pack', '--out', packFile, '--json']); if (r.status !== 0) throw new Error('kit pack exit ' + r.status);
      const info = JSON.parse(r.stdout.trim().split('\n').pop());
      const second = secondPack(readFileSync(packFile), 'KIT-E2E-C24 ' + stamp);
      writeFileSync(join(inDir, 'head-pack-2.json.gz'), second.gz);
      writeFileSync(join(inDir, 'position-fixture.md'), positionFixture());
      mkdirSync(join(inDir, 'dupes'));
      for (const [n, t] of Object.entries(dupesFixture())) writeFileSync(join(inDir, 'dupes', n), t);
      // 6. params.json, run-e2e.ps1, the .wsb
      let mainSha = flags.ref;
      if (flags.ref === 'master') { r = deps.exec('git', ['ls-remote', MAIN_URL, 'refs/heads/master']); mainSha = r.stdout.split(/\s+/)[0]; if (!/^[0-9a-f]{40}$/.test(mainSha)) throw new Error('ls-remote master gave no sha'); }
      const packSha256 = createHash('sha256').update(readFileSync(packFile)).digest('hex');
      writeFileSync(join(inDir, 'params.json'), JSON.stringify({ workspace, ref: flags.ref, mainSha, profileSha, packSha256, positionSha256: info.positionSha256, positionLastLine: info.positionLastLine, stamp, mutate, checkIds: CHECK_IDS, c24: second.c24 }, null, 2) + '\n');
      copyFileSync(join(HERE, 'run-e2e.ps1'), join(inDir, 'run-e2e.ps1'));
      const wsb = join(kit, 'e2e', 'kit-e2e.wsb'); writeFileSync(wsb, renderWsb(readFileSync(join(HERE, 'kit-e2e.wsb.template'), 'utf8'), kit));
      // 7. start, wait for the sandbox's first file (30 min cap: a boot under load takes minutes), then for done (90 min cap,
      // counted from that file, never from the start here), then for no sandbox process (10 min cap); never kill by name
      deps.startSandbox(wsb);
      const done = join(outDir, 'done-' + stamp + '.txt');
      const firstFiles = [done, join(outDir, 'transcript-' + stamp + '.txt'), join(outDir, 'result-' + stamp + '.log')];
      const up = await waitFor(() => firstFiles.some(f => existsSync(f)), deps, 30 * MIN, 10000);
      const got = up && await waitFor(() => existsSync(done), deps, 90 * MIN, 10000);
      if (got) sandbox = judgeSandbox(readFileSync(done, 'utf8'), mutate, { redRun });
      else {
        let last = null; try { last = readFileSync(join(outDir, 'result-' + stamp + '.log'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => /^(PASS|FAIL) C\d+\b/.test(l)).pop(); } catch { /* none written */ }
        sandbox = { pass: false, text: 'SANDBOX FAIL timeout, ' + (last ? 'last: ' + last.slice(0, 200) : 'no PASS or FAIL line in the result log') + (up ? '' : ' (the sandbox wrote nothing in 30 min)') };
      }
      if (!(await waitFor(() => sandboxOpen().length === 0, deps, 10 * MIN, 10000))) blocked = sandboxOpen();
    } catch (e) { sandbox = { pass: false, text: 'SANDBOX FAIL setup: ' + String(e.message).slice(0, 300) }; }
    // 8. always: remove what was made for the sandbox, host after, compare, VERDICT
    for (const p of [...MADE_IN.map(n => join(inDir, n)), syncOrigin, ...temps]) { try { rmTree(p); } catch (e) { say('NOTE left behind ' + p + ': ' + e.message); } }
    let host = { pass: false, diffs: ['no host snapshot before'] };
    try { const after = await hs(); writeFileSync(join(outDir, 'host-after-' + stamp + '.json'), JSON.stringify(after) + '\n'); if (before) host = (await import('./host-snap.mjs')).compare(before, after); } catch (e) { host = { pass: false, diffs: ['host snapshot failed: ' + e.message] }; }
    const lines = [];
    if (blocked) lines.push('BLOCKED sandbox still open', 'processes: ' + blocked.join(', '));
    lines.push(sandbox.text + '; HOST ' + (host.pass ? 'PASS' : 'FAIL'), ...host.diffs.map(d => '  host diff ' + d));
    verdict(lines);
    return blocked ? 3 : (sandbox.pass && host.pass ? 0 : 1);
  } finally {
    release();   // after the "after" snapshot, so the hold is in both
  }
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(await run(process.argv.slice(2)));
