// Tests for `omnikom probe` (LINUX-PROBE): a real git work repository and a bare remote named backup-gh in one temp folder; a fake gh, a fake gitleaks, a fake clock; no network.
// Called from run.mjs as probeTests. Each check name starts with "probe:".
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { STEPS } from '../lib/select.mjs';
import { probeBranch, checkLabel, checkCommand, probeYmlInTree, LAUNCHER, setupSteps } from '../lib/probe.mjs';
import { REPO_ROOT } from './harness.mjs';

const ENV = (() => {
  const e = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' };
  for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR|NAMESPACE)$/.test(k)) delete e[k];
  return e;
})();
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 60000, env: ENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const SCRIPT = STEPS.find(s => s.group === 'cli').script;
const PINS = ['uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1', 'uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0'];
const PGNAME = 'PostgreSQL 16 binaries on PATH';
const ciText = (ignore, noPg) => [
  'name: ci', '', 'on:', '  push:', '    branches-ignore: [' + ignore + ']', '  pull_request:', '', 'jobs:',
  '  cli:', '    name: cli', '    runs-on: ubuntu-latest', '    steps:',
  '      - name: Check out', '        ' + PINS[0], '        with:', '          fetch-depth: 0',
  '      - name: Set up Node', '        ' + PINS[1], '        with:', '          node-version: 24.22.1',
  ...(noPg ? [] : ['      - name: ' + PGNAME, '        run: echo /usr/lib/postgresql/16/bin >> "$GITHUB_PATH"']),
  '      - name: Test what this push touches', '        run: node tools/omnikom-cli/omnikom.mjs test --changed --group cli', ''].join('\n');

function rig(ignore = 'land-lock, master', noPg = false) {
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-probe-test-')), bare = join(dir, 'remote.git'), work = join(dir, 'work');
  mkdirSync(bare); mkdirSync(work);
  git(bare, 'init', '--bare', '-b', 'master'); git(work, 'init', '-b', 'master');
  for (const [p, c] of [['.github/workflows/ci.yml', ciText(ignore, noPg)], [SCRIPT, '// t\n'], ['tools/x/t.mjs', '// t\n'], ['README.md', 'hi\n']]) { mkdirSync(dirname(join(work, p)), { recursive: true }); writeFileSync(join(work, p), c); }
  git(work, 'add', '-A'); git(work, 'commit', '-m', 'base'); git(work, 'remote', 'add', 'backup-gh', bare); git(work, 'push', '-q', 'backup-gh', 'master');
  const base = git(work, 'rev-parse', 'HEAD');
  writeFileSync(join(work, 'tools/x/t.mjs'), '// t2\n'); git(work, 'commit', '-qam', 'given, not pushed');
  const given = git(work, 'rev-parse', 'HEAD');
  return { dir, bare, work, base, given, heads: () => git(bare, 'for-each-ref', '--format=%(refname)', 'refs/heads/probe/') };
}
function fakes(r, mode = 'green', glExit = 0) {
  let t = 0; const calls = [], gl = [];
  const gh = async args => {
    calls.push(args);
    if (mode === 'throw') throw new Error('gh exploded');
    if (args[1] === 'list') {
      if (mode === 'none') return { ok: true, out: '[]', err: '' };
      const sha = git(r.bare, 'rev-parse', 'refs/heads/' + args[args.indexOf('--branch') + 1]);
      return { ok: true, err: '', out: JSON.stringify([{ databaseId: 77, headSha: sha, status: 'completed', conclusion: mode === 'red' ? 'failure' : 'success', url: 'https://github.com/o/r/actions/runs/77' }]) };
    }
    return { ok: true, err: '', out: 'line one\nPROBE-EXIT=' + (mode === 'red' ? 1 : 0) + '\n' };
  };
  const deps = { repo: r.work, ghRepo: 'o/r', gh, sleep: async ms => { t += ms / 1000; }, now: () => t, gitleaks: a => { gl.push(a); return { ok: glExit === 0, status: glExit, out: '12 commits scanned.' }; } };
  return { deps, calls, gl };
}
const go = async (cli, r, f, args, extra = []) => cli(['probe', '--from', r.given, '--label', 'lbl', ...extra, '--', ...args], {}, f.deps);

export async function probeTests({ check, cli }) {
  const dirs = [];
  const mk = (...a) => { const r = rig(...a); dirs.push(r.dir); return r; };
  try {
    // the pure rules
    let thrown = f => { try { f(); return false; } catch { return true; } };
    check('probe: the branch builder refuses a name not under probe/', thrown(() => probeBranch('x', 'master')) && !thrown(() => probeBranch('x')));
    check('probe: a label outside a-z 0-9 - (1 to 40) is refused', thrown(() => checkLabel('Bad')) && thrown(() => checkLabel('a'.repeat(41))) && thrown(() => checkLabel('')) && !thrown(() => checkLabel('first-probe')));
    check('probe: an argument that is not a string, or holds a control character, is refused', thrown(() => checkCommand(['node', 'a.mjs', 5], () => true)) && thrown(() => checkCommand(['node', 'a.mjs', 'a\u0001b'], () => true)) && !thrown(() => checkCommand(['node', 'a.mjs', "forums: it's 429"], () => true)));
    check('probe: a tree that holds .github/workflows/probe.yml is seen', probeYmlInTree('a\n.github/workflows/probe.yml\nb') && !probeYmlInTree('a\n.github/workflows/ci.yml\n'));
    { const OLD = 'jobs:\n  cli:\n    name: cli\n    steps:\n      - name: Check out\n        uses: actions/checkout@abc\n      - name: Set up Node\n        uses: actions/setup-node@def\n      - name: Install\n        run: npm ci --prefix runner\n      - name: Unit\n        run: node tools/omnikom-cli/test/run.mjs --unit\n  other:\n    steps:\n      - uses: actions/checkout@abc\n';
      let st = null; try { st = setupSteps(OLD, 'tools/omnikom-cli/test/run.mjs', false).map(s => s.join('\n')); } catch (e) { st = [String(e.message)]; }
      check('probe: an older ci.yml whose job runs the file as "node FILE" gives that job\'s setup (checkout, setup-node, npm ci) without its node test steps', st.length === 3 && st.some(s => s.includes('npm ci')) && !st.some(s => s.includes('run.mjs --unit')), JSON.stringify(st)); }
    const real = spawnSync('git', ['ls-files'], { cwd: REPO_ROOT, encoding: 'utf8', env: ENV, timeout: 60000 });
    check('probe: this tree holds no .github/workflows/probe.yml (a train that carries it is red)', real.status === 0 && !probeYmlInTree(real.stdout), real.stderr);

    // the refusals through the verb: exit 3, nothing pushed, gh never asked
    const cases = [
      ['a command that is not node (the path is a tracked file a step runs: only the allow-list refuses it)', ['bash', SCRIPT], []],
      ['a path not tracked at GIVEN', ['node', 'tools/x/none.mjs'], []],
      ['a path that does not end .mjs or .js', ['node', 'README.md'], []],
      ['an option in place of the path', ['node', '-e', '1'], []],
      ['a control character in an argument', ['node', 'tools/x/t.mjs', 'a\u0001b'], []],
      ['a path no step of select.mjs runs (without --setup node-only)', ['node', 'tools/x/t.mjs'], []],
    ];
    for (const [name, args, extra] of cases) {
      const r = mk(), f = fakes(r), o = await go(cli, r, f, args, extra);
      check('probe: refused (exit 3), nothing pushed: ' + name, o.exit === 3 && r.heads() === '' && f.calls.length === 0 && f.gl.length === 0, o.exit + ' ' + o.all.slice(0, 200));
    }
    { const r = mk(), f = fakes(r), o = await cli(['probe', '--from', r.given, '--label', 'Bad', '--', 'node', SCRIPT], {}, f.deps);
      check('probe: refused (exit 3): an upper-case label', o.exit === 3 && r.heads() === '' && f.calls.length === 0, o.exit + ' ' + o.all.slice(0, 160)); }
    { const r = mk(), f = fakes(r, 'green', 1), o = await go(cli, r, f, ['node', SCRIPT]);
      check('probe: a red gitleaks exit means exit 3 and no push', o.exit === 3 && r.heads() === '' && f.calls.length === 0 && /gitleaks exit 1/.test(o.all), o.exit + ' ' + o.all.slice(0, 200)); }
    { const r = mk(), f = fakes(r), o = await go(cli, r, f, ['node', 'tools/x/t.mjs'], ['--setup', 'node-only']);
      check('probe: --setup node-only lets a file no step runs through', o.exit === 0, o.exit + ' ' + o.all.slice(0, 200)); }

    // --setup node-pg: checkout, setup-node, then GIVEN's PostgreSQL step; node-only has none
    for (const [setup, want] of [['node-pg', true], ['node-only', false]]) {
      const q = mk(), g = fakes(q), s = await go(cli, q, g, ['node', 'tools/x/t.mjs'], ['--setup', setup]);
      const pr = (/probe: commit ([0-9a-f]{40})/.exec(s.all) || [])[1] || 'none';
      const y = pr === 'none' ? '' : git(q.work, 'show', pr + ':.github/workflows/probe.yml'), at = k => y.indexOf(k);
      const ordered = at(PINS[0]) >= 0 && at(PINS[0]) < at(PINS[1]) && at(PINS[1]) < at(PGNAME) && y.split(PGNAME).length === 2;
      check('probe: --setup ' + setup + (want ? ' gives checkout, setup-node, the PostgreSQL step, in that order' : ' has no PostgreSQL step'), s.exit === 0 && (want ? ordered : !y.includes('PostgreSQL') && at(PINS[0]) >= 0 && at(PINS[1]) >= 0), s.exit + ' ' + s.all.slice(0, 200) + y.slice(-300));
    }
    { const q = mk('land-lock, master', true), g = fakes(q), s = await go(cli, q, g, ['node', 'tools/x/t.mjs'], ['--setup', 'node-pg']);
      check('probe: --setup node-pg on a ci.yml without the PostgreSQL step is refused (exit 3), nothing pushed', s.exit === 3 && /PostgreSQL/.test(s.all) && q.heads() === '' && g.calls.length === 0 && g.gl.length === 0, s.exit + ' ' + s.all.slice(0, 200)); }

    // the whole run, green
    const r = mk(), f = fakes(r), args = ['node', SCRIPT, '--only', "forums: keeps going after a 429", "it's"];
    const before = { status: git(r.work, 'status', '--porcelain'), idx: git(r.work, 'ls-files', '-s'), br: git(r.work, 'branch', '-a'), head: git(r.work, 'rev-parse', 'HEAD') };
    const o = await go(cli, r, f, args);
    const probe = (/probe: commit ([0-9a-f]{40})/.exec(o.all) || [])[1] || 'none';
    check('probe: a green run exits 0, prints the exit, the log tail and the run URL', o.exit === 0 && /probe: exit 0/.test(o.all) && /line one/.test(o.all) && /actions\/runs\/77/.test(o.all), o.exit + ' ' + o.all.slice(0, 300));
    check('probe: the remote branch is deleted at the end, with its exit printed', r.heads() === '' && /deleted probe\/lbl on backup-gh, exit 0/.test(o.all), o.all.slice(-200));
    const after = { status: git(r.work, 'status', '--porcelain'), idx: git(r.work, 'ls-files', '-s'), br: git(r.work, 'branch', '-a'), head: git(r.work, 'rev-parse', 'HEAD') };
    check('probe: the worktree, the index, the branches and HEAD are the same after', JSON.stringify(before) === JSON.stringify(after), JSON.stringify(after).slice(0, 200));
    check('probe: the probe commit has GIVEN as its parent', probe !== 'none' && git(r.work, 'rev-parse', probe + '^') === r.given);
    check('probe: GIVEN had no probe/** ignore line: the commit adds it and prints the NOTE', /NOTE: ci.yml in the probe tree differs from GIVEN by the probe\/\*\* ignore line/.test(o.all) && /probe\/\*\*/.test(git(r.work, 'show', probe + ':.github/workflows/ci.yml')));
    check('probe: gitleaks ran once, over every commit the remote lacks (merge base ..PROBE), before the push', f.gl.length === 1 && f.gl[0].some(a => a === '--log-opts=' + r.base + '..' + probe), JSON.stringify(f.gl).slice(0, 300));
    const yml = git(r.work, 'show', probe + ':.github/workflows/probe.yml');
    check('probe: probe.yml triggers on push to probe/** only, reads contents only, times out at 15', /on:\n {2}push:\n {4}branches: \['probe\/\*\*'\]\n/.test(yml) && /permissions:\n {2}contents: read\n/.test(yml) && /timeout-minutes: 15/.test(yml) && !/pull_request|schedule|workflow_dispatch/.test(yml), yml.slice(0, 200));
    check('probe: probe.yml has no secrets text, no env block and no deploy step', !/secrets\.|env:|deploy|write/i.test(yml), yml);
    check("probe: probe.yml uses GIVEN's pinned checkout and setup-node and the job's own setup", yml.includes(PINS[0]) && yml.includes(PINS[1]) && yml.includes('/usr/lib/postgresql/16/bin') && !yml.includes('omnikom.mjs test --changed'));
    check('probe: no argument is in any run: line of probe.yml', !/forums|429|it's|--only/.test(yml) && /run: node \.github\/probe\/run\.mjs/.test(yml));
    const list = JSON.parse(git(r.work, 'show', probe + ':.github/probe/args.json'));
    check('probe: an argument with spaces, a colon, a number or an apostrophe is one argument of the JSON list', JSON.stringify(list) === JSON.stringify(args.slice(1)), JSON.stringify(list));
    { const d = mkdtempSync(join(tmpdir(), 'omnikom-probe-launch-')); dirs.push(d);
      writeFileSync(join(d, 'run.mjs'), LAUNCHER); writeFileSync(join(d, 'args.json'), JSON.stringify(['-e', 'process.stdout.write(process.argv.slice(1).join("|"))', "forums: keeps going", "it's"]));
      const l = spawnSync(process.execPath, [join(d, 'run.mjs')], { encoding: 'utf8', timeout: 30000 });
      check('probe: the launcher hands each argument to node as one argument and reports PROBE-EXIT', l.status === 0 && l.stdout.startsWith("forums: keeps going|it's") && /PROBE-EXIT=0/.test(l.stdout), l.stdout + l.stderr); }

    check('probe: probe.yml runs on ubuntu-latest by default', /\n    runs-on: ubuntu-latest\n/.test(yml), yml);
    { const q = mk(), g = fakes(q), s = await go(cli, q, g, ['node', SCRIPT], ['--runs-on', 'ubuntu-24.04']);
      const pr = (/probe: commit ([0-9a-f]{40})/.exec(s.all) || [])[1] || 'none', y = pr === 'none' ? '' : git(q.work, 'show', pr + ':.github/workflows/probe.yml');
      check('probe: --runs-on ubuntu-24.04 puts that label in probe.yml and nowhere ubuntu-latest', s.exit === 0 && /\n    runs-on: ubuntu-24.04\n/.test(y) && !y.includes('ubuntu-latest'), s.exit + ' ' + s.all.slice(0, 200) + y.slice(0, 300));
      const q2 = mk(), g2 = fakes(q2), s2 = await go(cli, q2, g2, ['node', SCRIPT], ['--runs-on', 'ubuntu-24.04\n  x: 1']);
      check('probe: a --runs-on that is not a plain runner label is refused (exit 3), nothing pushed', s2.exit === 3 && q2.heads() === '' && g2.calls.length === 0, s2.exit + ' ' + s2.all.slice(0, 200)); }

    // GIVEN already carries the ignore line: ci.yml is left as it is, no NOTE
    { const q = mk('land-lock, master, ' + "'probe/**'"), g = fakes(q), s = await go(cli, q, g, ['node', SCRIPT]);
      const pr = (/probe: commit ([0-9a-f]{40})/.exec(s.all) || [])[1] || 'none';
      check('probe: the ci.yml line is added only when missing (no NOTE, only the three probe files differ)', s.exit === 0 && !/NOTE:/.test(s.all) && git(q.work, 'diff', '--name-only', q.given, pr).split('\n').sort().join(',') === '.github/probe/args.json,.github/probe/run.mjs,.github/workflows/probe.yml', s.all.slice(0, 200)); }

    // the delete runs after a red job, a timeout and a throw past the push
    for (const [name, mode, exit, word] of [['a red job', 'red', 1, 'probe: exit 1'], ['a timeout', 'none', 4, 'timeout after 15 minutes'], ['a throw past the push', 'throw', 4, 'gh exploded']]) {
      const q = mk(), g = fakes(q, mode), s = await go(cli, q, g, ['node', SCRIPT]);
      check('probe: after ' + name + ' the exit is ' + exit + ', the reason is printed and the remote branch is deleted', s.exit === exit && s.all.includes(word) && /deleted probe\/lbl on backup-gh, exit 0/.test(s.all) && q.heads() === '', s.exit + ' ' + s.all.slice(-300));
    }

    // gitleaks: the default is the pinned .tools/bin binary, never the one PATH finds (a decoy that says "clean" is what PATH would give)
    { const q = mk(), g = fakes(q), VER = '9.9.9', ASHA = 'c'.repeat(64), bytes = 'fake gitleaks probe';
      mkdirSync(join(q.work, '.tools', 'bin'), { recursive: true }); mkdirSync(join(q.work, '.tools', 'gitleaks-' + VER), { recursive: true });
      writeFileSync(join(q.work, '.tools', 'bin', 'gitleaks'), bytes);
      writeFileSync(join(q.work, '.tools', 'gitleaks-' + VER, '.ok'), JSON.stringify({ version: VER, sha256: ASHA, binSha256: createHash('sha256').update(bytes).digest('hex') }));
      const seen = [];
      const spawn = (cmd, a, o) => { seen.push({ cmd: String(cmd), args: a.map(String) }); if (!/[\\/]gitleaks$/.test(String(cmd))) return { status: 0, stdout: 'decoy: no leaks found', stderr: '' }; return a[0] === 'version' ? { status: 0, stdout: VER + '\n', stderr: '' } : { status: 1, stdout: '', stderr: 'leaks found: 1' }; };
      const deps = { ...g.deps, gitleaks: undefined, spawn, manifest: { tools: { gitleaks: { version: VER, bin: { 'linux-amd64': 'gitleaks' }, platforms: { 'linux-amd64': { sha256: ASHA } } } } }, platform: 'linux-amd64' };
      const s = await cli(['probe', '--from', q.given, '--label', 'lbl', '--', 'node', SCRIPT], {}, deps);
      check('probe: gitleaks is the pinned .tools/bin binary, not PATH: a decoy that says clean is never asked, the pinned one finds the secret (exit 3, nothing pushed)',
        s.exit === 3 && /gitleaks exit 1/.test(s.all) && q.heads() === '' && seen.some(c => /[\\/]\.tools[\\/]bin[\\/]gitleaks$/.test(c.cmd) && c.args[0] === 'detect') && !seen.some(c => c.cmd === 'gitleaks'), s.exit + ' ' + JSON.stringify(seen).slice(0, 300) + ' ' + s.all.slice(0, 300)); }

    // land and train never take a probe ref
    for (const c of ['land', 'train']) { const o2 = await cli([c, 'probe/x'], {}, {}); check('probe: omnikom ' + c + ' refuses a ref under probe/', o2.exit === 2 && /probe\//.test(o2.all) && /never land/.test(o2.all), o2.exit + ' ' + o2.all.slice(0, 200)); }
  } finally { for (const d of dirs) try { rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* temp */ } }
}