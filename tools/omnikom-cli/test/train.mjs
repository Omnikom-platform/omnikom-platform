// Tests for `omnikom train` and the train branch of `omnikom land` (LANDING-TRAIN): a real bare git remote and a work repository in one temp folder, the fake gh
// (test/fake-gh.mjs) for the ci verdicts, no network. The repository carries a small fake icm generator (tools/icm/index.mjs) so the regenerate step runs for real.
// Called from run.mjs. Each check name starts with the test name of the talk (T-order ... T-land-print).
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { makeFakeGh, runRow, jobRows } from './fake-gh.mjs';

const ENV = (() => {
  const e = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' };
  for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR|NAMESPACE)$/.test(k)) delete e[k];
  delete e.OMNIKOM_REPO_ROOT;
  return e;
})();
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 60000, env: ENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const gitTry = (cwd, ...a) => { try { return git(cwd, ...a); } catch { return ''; } };

// the fake generator: icm/INDEX.md = "gen <tools/icm/GEN>" and the names in slices/; --check compares; FAIL makes it exit 1, CHECKFAIL makes --check exit 1
const GEN = [
  "import { readdirSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';",
  "const gen = existsSync('tools/icm/GEN') ? readFileSync('tools/icm/GEN', 'utf8').trim() : '1';",
  "if (existsSync('tools/icm/FAIL')) { console.error('generator exploded'); process.exit(1); }",
  "const body = 'gen ' + gen + '\\n' + (existsSync('slices') ? readdirSync('slices').sort().join('\\n') : '') + '\\n';",
  "const oi = process.argv.indexOf('--out'), od = oi >= 0 ? process.argv[oi + 1] : null;",
  "if (od && !process.argv.includes('--check')) { mkdirSync(od, { recursive: true }); writeFileSync(od + '/INDEX.md', body); process.exit(0); }",
  "if (od && process.argv.includes('--check')) { if (existsSync('tools/icm/OUTFAIL') || existsSync('tools/icm/CHECKFAIL') || !existsSync(od + '/INDEX.md') || readFileSync(od + '/INDEX.md', 'utf8') !== body) { console.error('out index is stale'); process.exit(1); } process.exit(0); }",
  "if (process.argv.includes('--check')) {",
  "  if (existsSync('tools/icm/CHECKFAIL') || readFileSync('icm/INDEX.md', 'utf8').replace(/\\r\\n/g, '\\n') !== body) { console.error('index is stale'); process.exit(1); }",
  "  process.exit(0);",
  "}",
  "mkdirSync('icm', { recursive: true }); writeFileSync('icm/INDEX.md', body);",
  "",
].join('\n');
const WF = j => '  ' + j + ':\n    name: job ' + j + '\n    runs-on: ubuntu-latest\n    timeout-minutes: 5\n    steps:\n      - name: Check out the repository\n        uses: actions/checkout@abc\n      - name: departments: node clients/check.mjs\n        run: node ok.mjs\n';
const NAMES = ['job one', 'job two'];
const fText = (n, text) => Array.from({ length: 10 }, (_, i) => (i + 1 === n && text ? text : 'line' + (i + 1))).join('\n') + '\n';
const FILES = {
  'docs/departments/platform-build.md': '# Platform build\n', '.github/workflows/ci.yml': 'name: ci\non: [push]\njobs:\n' + WF('one') + WF('two'),
  'ok.mjs': "console.log('ok');\n", 'f.txt': fText(0), 'tools/icm/index.mjs': GEN, 'icm/INDEX.md': 'gen 1\n\n',
};
const T0 = 1800000000;                                     // every date comes through ctx.now: no test waits
const STAMP = '20270115-080000';                           // the stamp of T0
const TB = 'land/train-' + STAMP;
const put = (dir, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); } };
const regen = dir => { const r = spawnSync(process.execPath, ['tools/icm/index.mjs'], { cwd: dir, encoding: 'utf8', timeout: 60000 }); if (r.status !== 0) throw new Error('regen: ' + r.stderr); };

export async function trainTests({ check, cli, CLI_ROOT }) {
  const work = mkdtempSync(join(tmpdir(), 'omnikom-train-test-'));
  let n = 0;
  const scenario = () => {
    const bare = join(work, 'b' + (++n) + '.git');
    git(work, 'init', '-q', '--bare', '-b', 'master', bare);
    const Pu = join(work, 'p' + n);
    mkdirSync(Pu);
    git(Pu, 'init', '-q', '-b', 'master');
    git(Pu, 'config', 'core.autocrlf', 'false');
    put(Pu, FILES);
    git(Pu, 'add', '-A'); git(Pu, 'commit', '-q', '-m', 'base');
    git(Pu, 'remote', 'add', 'backup-gh', bare);
    git(Pu, 'push', '-q', 'backup-gh', 'master');
    const L = join(work, 'l' + n);
    git(work, '-c', 'core.autocrlf=false', 'clone', '-q', '-o', 'backup-gh', bare, L);
    git(L, 'config', 'core.autocrlf', 'false');
    return { bare, Pu, L, base: git(Pu, 'rev-parse', 'HEAD') };
  };
  // a check branch of commits [{ files, msg, regen }] on top of from; -> its tip
  const slice = (sc, name, from, commits) => {
    git(sc.Pu, 'checkout', '-q', '-B', 'topic', from);
    for (const c of commits) {
      put(sc.Pu, c.files);
      if (c.regen !== false) regen(sc.Pu);
      git(sc.Pu, 'add', '-A'); git(sc.Pu, 'commit', '-q', '-m', c.msg);
    }
    git(sc.Pu, 'push', '-q', 'backup-gh', 'topic:refs/heads/check/platform/' + name);
    return git(sc.Pu, 'rev-parse', 'HEAD');
  };
  const one = (sc, name, text = name) => slice(sc, name, sc.base, [{ files: { ['slices/' + name + '.txt']: text + '\n' }, msg: 'slice ' + name }]);
  const moveMaster = (sc, files, msg) => { git(sc.Pu, 'checkout', '-q', 'master'); put(sc.Pu, files); git(sc.Pu, 'add', '-A'); git(sc.Pu, 'commit', '-q', '-m', msg); git(sc.Pu, 'push', '-q', 'backup-gh', 'master'); return git(sc.Pu, 'rev-parse', 'HEAD'); };
  const B = name => 'check/platform/' + name;
  // the fake gh: states maps a commit to 'green' | 'red' | 'pending'; a commit not in it has no run
  const ghFor = states => makeFakeGh(() => {
    const shas = Object.keys(states);
    return { runs: shas.map((s, i) => runRow(s, { id: i + 1, ...(states[s] === 'pending' ? { status: 'in_progress', conclusion: null } : states[s] === 'red' ? { conclusion: 'failure' } : {}) })), jobs: Object.fromEntries(shas.map((s, i) => [i + 1, jobRows(NAMES, states[s] === 'red' ? { 'job two': 'failure' } : {})])) };
  });
  // every train scans with gitleaks: the older checks hand the whole-scan seam (ok); the gitleaks checks below hand spawn+manifest instead and so reach the pinned helper
  const GL_OK = () => ({ ok: true, status: 0, out: '' });
  const run = async (sc, argv, states, deps = { gitleaks: GL_OK }) => {
    const sleeps = [];
    const gh = ghFor(states);
    const r = await cli([...argv, '--json'], {}, { repo: sc.L, ghRepo: 'o/r', gh, now: () => T0, sleep: async ms => { sleeps.push(ms); }, ...deps });
    const d = r.json && r.json.data;
    return { ...r, d, gh, sleeps, text: d && d.lines ? d.lines.join('\n') : r.all };
  };
  const trun = (sc, names, states, extra = [], deps) => run(sc, ['train', ...names.map(B), ...extra], states, deps);
  const refs = sc => git(sc.bare, 'for-each-ref', '--format=%(refname) %(objectname)');
  const subjects = sc => gitTry(sc.bare, 'log', '--reverse', '--format=%s', 'master..' + TB).split('\n').filter(Boolean);
  const slices = sc => subjects(sc).filter(s => s.startsWith('slice '));
  const allGreen = (...tips) => Object.fromEntries(tips.map(t => [t, 'green']));
  // gitleaks: the pinned binary of .tools/bin of the repository, found and run by lib/gitleaks.mjs; a fake binary file and a fake spawn stand in for it
  const VER = '9.9.9', ASHA = 'c'.repeat(64), MANIFEST = { tools: { gitleaks: { version: VER, bin: { 'linux-amd64': 'gitleaks' }, platforms: { 'linux-amd64': { sha256: ASHA } } } } };
  const fakeToken = () => 'gh' + 'p_' + [...randomBytes(36)].map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('');
  const installGl = (sc, o = {}) => {
    const bytes = 'fake gitleaks ' + sc.L, d = join(sc.L, '.tools');
    mkdirSync(join(d, 'bin'), { recursive: true }); mkdirSync(join(d, 'gitleaks-' + VER), { recursive: true });
    writeFileSync(join(d, 'bin', 'gitleaks'), bytes);
    writeFileSync(join(d, 'gitleaks-' + VER, '.ok'), JSON.stringify({ version: VER, sha256: ASHA, binSha256: createHash('sha256').update(bytes).digest('hex') }));
  };
  const glDeps = (o = {}) => {
    const calls = [];
    const spawn = (cmd, args, opts) => {
      calls.push({ cmd: String(cmd), args: args.map(String) });
      if (!/gitleaks$/.test(String(cmd))) return { status: 127, stdout: '', stderr: 'unexpected ' + cmd };
      if (args[0] === 'version') return { status: 0, stdout: (o.version || VER) + '\n', stderr: '' };
      return { status: o.detect === undefined ? 0 : o.detect, stdout: '', stderr: o.detect ? 'leaks found: 1' : '' };
    };
    return { calls, deps: { spawn, manifest: MANIFEST, platform: 'linux-amd64' } };
  };
  const trainRefs = sc => gitTry(sc.bare, 'for-each-ref', '--format=%(refname)', 'refs/heads/land/');
  try {
    // T-gl: no train leaves without gitleaks over master..the sha it sends
    {
      const sc = scenario(), tip = one(sc, 'leak', 'token = "' + fakeToken() + '"');
      const gl = []; const gitleaks = a => { gl.push(a); return { ok: false, status: 1, out: 'leaks found: 1' }; };
      const r = await trun(sc, ['leak'], allGreen(tip), [], { gitleaks });
      check('train T-gl1: a train whose range holds a secret is refused (exit 1) and nothing is pushed; gitleaks was asked', r.exit !== 0 && trainRefs(sc) === '' && gl.length === 1 && /gitleaks detect exit 1/.test(r.text), 'exit ' + r.exit + '; train refs: ' + (trainRefs(sc) || 'none') + '; gitleaks calls: ' + gl.length + '\n' + r.text.split('\n').filter(l => !/gh.p_/.test(l)).slice(0, 6).join('\n'));
    }
    for (const [name, setup, o, word] of [
      ['gitleaks missing from .tools/bin', false, {}, /not installed/],
      ['a wrong version', true, { version: '1.2.3' }, /says 1\.2\.3, tools\.json pins 9\.9\.9/],
      ['a gitleaks error exit', true, { detect: 2 }, /gitleaks detect exit 2/],
    ]) {
      const sc = scenario(), tip = one(sc, 'x'), g = glDeps(o);
      if (setup) installGl(sc);
      const r = await trun(sc, ['x'], allGreen(tip), [], g.deps);
      check('train T-gl2: ' + name + ' refuses the train, nothing reaches the remote', r.exit !== 0 && trainRefs(sc) === '' && word.test(r.text), 'exit ' + r.exit + '; train refs: ' + (trainRefs(sc) || 'none') + '\n' + r.text);
    }
    {
      const sc = scenario(), tip = one(sc, 'x'), g = glDeps();
      installGl(sc);
      const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, OMNIKOM_TOOLS_DIR: join(sc.L, '.tools') };
      const r = await trun(sc, ['x'], allGreen(tip), [], { ...g.deps, env });
      check('train T-gl2: OMNIKOM_TOOLS_DIR set (even to a good install) refuses the train, nothing reaches the remote', r.exit !== 0 && trainRefs(sc) === '' && /OMNIKOM_TOOLS_DIR is set/.test(r.text) && !g.calls.some(c => c.args[0] === 'detect'), 'exit ' + r.exit + '; train refs: ' + (trainRefs(sc) || 'none') + '\n' + r.text);
    }
    {
      const sc = scenario(), tip = one(sc, 'x'), g = glDeps();
      installGl(sc);
      const r = await trun(sc, ['x'], allGreen(tip), [], g.deps), det = g.calls.find(c => c.args[0] === 'detect');
      const mine = git(sc.bare, 'rev-parse', 'refs/heads/' + TB);
      check('train T-gl3: with the pinned binary found and clean, the train is pushed; detect ran once over master..the pushed sha', r.exit === 0 && g.calls.filter(c => c.args[0] === 'detect').length === 1 && det && det.args.includes('--log-opts=' + sc.base + '..' + mine), 'exit ' + r.exit + ' ' + JSON.stringify(g.calls).slice(0, 400) + '\n' + r.text);
    }

    // T-order: the boarding order is the command-line order
    {
      const sc = scenario();
      const [a, b, c] = ['a', 'b', 'c'].map(x => one(sc, x));
      const r = await trun(sc, ['c', 'a', 'b'], allGreen(a, b, c));
      check('train T-order: three green slices board in the command-line order (c, a, b), never sorted', r.exit === 0 && slices(sc).join() === 'slice c,slice a,slice b', r.exit + ' ' + slices(sc).join() + '\n' + r.text);
    }

    // T-conflict
    {
      const mk = () => {
        const sc = scenario();
        const s1 = slice(sc, 's1', sc.base, [{ files: { 'f.txt': fText(5, 'one') }, msg: 'slice 1' }]);
        const s2 = slice(sc, 's2', sc.base, [{ files: { 'f.txt': fText(5, 'two') }, msg: 'slice 2' }]);
        const s3 = one(sc, 's3');
        return { sc, st: allGreen(s1, s2, s3) };
      };
      const x = mk();
      const r = await trun(x.sc, ['s1', 's2', 's3'], x.st);
      const y = mk();
      const r2 = await trun(y.sc, ['s1', 's2', 's3'], y.st, ['--stop-at-conflict']);
      check('train T-conflict: the conflicting middle slice is left off with its file printed, slices 1 and 3 board; with --stop-at-conflict only slice 1 boards',
        r.exit === 0 && /LEFT OFF check\/platform\/s2.*f\.txt/.test(r.text) && slices(x.sc).join() === 'slice 1,slice s3' && r2.exit === 0 && slices(y.sc).join() === 'slice 1', r.text + '\n' + slices(x.sc).join() + '\n' + r2.text + '\n' + slices(y.sc).join());
    }

    // T-green
    {
      const sc = scenario();
      const [g, nn, rd, p] = ['g', 'n', 'r', 'p'].map(x => one(sc, x));
      const r = await trun(sc, ['g', 'n', 'r', 'p'], { [g]: 'green', [rd]: 'red', [p]: 'pending' });
      check('train T-green: a slice with no run, a red run or a run still going is left off as "not green"; only the green one boards',
        r.exit === 0 && (r.text.match(/not green/g) || []).length === 3 && slices(sc).join() === 'slice g', r.text + '\n' + slices(sc).join());
    }

    // T-in-master
    {
      const sc = scenario();
      const s1 = one(sc, 'x'), s2 = one(sc, 'y');
      moveMaster(sc, { 'g.txt': 'g\n' }, 'master moves');
      git(sc.Pu, 'cherry-pick', s1);
      git(sc.Pu, 'push', '-q', 'backup-gh', 'master');
      const r = await trun(sc, ['x', 'y'], allGreen(s1, s2));
      check('train T-in-master: a slice whose changes are already in master (a copy with another sha) is skipped as "already in master"; the next slice boards',
        r.exit === 0 && /already in master/.test(r.text) && slices(sc).join() === 'slice y', r.text + '\n' + slices(sc).join());
    }

    // T-multi
    {
      const sc = scenario();
      const m = slice(sc, 'm', sc.base, [{ files: { 'slices/m1.txt': '1\n' }, msg: 'slice m1' }, { files: { 'slices/m2.txt': '2\n' }, msg: 'slice m2' }]);
      const r = await trun(sc, ['m'], allGreen(m));
      check('train T-multi: a slice with two commits boards both, in order', r.exit === 0 && slices(sc).join() === 'slice m1,slice m2', r.text + '\n' + slices(sc).join());
    }

    // T-name
    {
      const sc = scenario();
      const a = one(sc, 'a');
      git(sc.bare, 'update-ref', 'refs/heads/' + TB, sc.base);
      const before = refs(sc);
      const r = await trun(sc, ['a'], allGreen(a));
      check('train T-name: a train name the remote already holds gives exit 2, says so, and pushes nothing', r.exit === 2 && /already exists/.test(r.all) && refs(sc) === before, r.exit + ' ' + r.all);
    }

    // T-pid-equal: master changed line 2 next to the slice's line 4, the pick is clean, the -U0 ids are equal
    {
      const sc = scenario();
      const p = slice(sc, 'p', sc.base, [{ files: { 'f.txt': fText(4, 'slice') }, msg: 'slice p' }]);
      moveMaster(sc, { 'f.txt': fText(2, 'master') }, 'master line 2');
      const r = await trun(sc, ['p'], allGreen(p));
      const f = gitTry(sc.bare, 'show', TB + ':f.txt');
      check('train T-pid-equal: a change next to the slice hunk in master still boards; the line names both shas and "patch-id <id> equal"',
        r.exit === 0 && /BOARDED check\/platform\/p [0-9a-f]{40} -> [0-9a-f]{40} patch-id [0-9a-f]{40} equal/.test(r.text) && f.includes('master') && f.includes('slice'), r.text + '\n' + f);
    }

    // T-pid-differ: a merge driver that makes the pick come out wrong
    {
      const sc = scenario();
      const p = slice(sc, 'p', sc.base, [{ files: { 'f.txt': fText(4, 'slice') }, msg: 'slice p' }]);
      moveMaster(sc, { 'f.txt': fText(2, 'master') }, 'master line 2');
      git(sc.L, 'config', 'merge.bad.driver', 'printf WRONG > %A');
      mkdirSync(join(sc.L, '.git', 'info'), { recursive: true });
      writeFileSync(join(sc.L, '.git', 'info', 'attributes'), 'f.txt merge=bad\n');
      const before = refs(sc);
      const r = await trun(sc, ['p'], allGreen(p));
      check('train T-pid-differ: a train commit whose change is not the reviewed one gives exit 1, REFUSED, both patch-ids printed, nothing pushed',
        r.exit === 1 && /REFUSED/.test(r.text) && /check [0-9a-f]{40}.* train [0-9a-f]{40}/.test(r.text) && refs(sc) === before, r.exit + ' ' + r.text);
    }

    // T-pid-icm and T-icm-only: two slices that both rewrite icm/INDEX.md
    {
      const sc = scenario();
      const a = one(sc, 'a'), b = one(sc, 'b');
      const r = await trun(sc, ['a', 'b'], allGreen(a, b));
      check('train T-pid-icm: two slices that both rewrite icm/INDEX.md board, each with an equal patch-id (icm/ is out of the compare)',
        r.exit === 0 && (r.text.match(/BOARDED .* patch-id [0-9a-f]{40} equal/g) || []).length === 2, r.exit + ' ' + r.text);
      check('train T-icm-only: the slice whose only conflict is in icm/ boards and is never left off', !/LEFT OFF/.test(r.text) && slices(sc).join() === 'slice a,slice b', r.text + '\n' + slices(sc).join());
    }

    // T-icm-untrack: a slice that stops tracking icm/ and a slice that still rewrites it, in both orders: icm/ is not tracked on the train
    for (const order of [['old', 'untrack'], ['untrack', 'old']]) {
      const sc = scenario();
      const old = one(sc, 'old');
      git(sc.Pu, 'checkout', '-q', '-B', 'topic', sc.base);
      git(sc.Pu, 'rm', '-q', '-r', '--cached', 'icm');
      put(sc.Pu, { '.gitignore': '/icm/\n', 'slices/untrack.txt': 'untrack\n' });
      git(sc.Pu, 'add', '-A'); git(sc.Pu, 'commit', '-q', '-m', 'slice untrack');
      git(sc.Pu, 'push', '-q', 'backup-gh', 'topic:refs/heads/check/platform/untrack');
      const r = await trun(sc, order, allGreen(old, git(sc.Pu, 'rev-parse', 'HEAD')));
      const tracked = gitTry(sc.bare, 'ls-tree', '-r', '--name-only', TB, '--', 'icm');
      check('train T-icm-untrack ' + order.join(' then ') + ': both slices board and icm/ is not tracked on the train', r.exit === 0 && !/LEFT OFF/.test(r.text) && slices(sc).length === 2 && tracked === '', r.exit + ' tracked: ' + tracked + '\n' + r.text);
    }

    // T-icm: N slice commits and NO icm commit: icm/ is not tracked, the generator of the train tip is checked in a temp dir
    {
      const sc = scenario();
      const a = one(sc, 'a'), b = one(sc, 'b');
      const c = slice(sc, 'c', sc.base, [{ files: { 'tools/icm/GEN': '2\n' }, msg: 'slice c' }]);
      const r = await trun(sc, ['a', 'b', 'c'], allGreen(a, b, c));
      const subj = subjects(sc);
      check('train T-icm: three slices and NO icm commit; "icm --out check OK" printed and no "icm regenerated"',
        r.exit === 0 && subj.length === 3 && !subj.some(x => /^icm: regenerate/.test(x)) && /icm --out check OK/.test(r.text) && !/icm regenerated/.test(r.text), r.text + '\n' + subj.join('|'));
    }

    // T-icm-fail: the generator exits 1, or --check --out fails
    {
      const sc = scenario();
      const x = slice(sc, 'x', sc.base, [{ files: { 'tools/icm/FAIL': 'x\n' }, msg: 'slice x', regen: false }]);
      const r = await trun(sc, ['x'], allGreen(x));
      const sd = scenario();
      const y = slice(sd, 'y', sd.base, [{ files: { 'tools/icm/CHECKFAIL': 'y\n' }, msg: 'slice y', regen: false }]);
      const r2 = await trun(sd, ['y'], allGreen(y));
      check('train T-icm-fail: a generator that exits 1 gives exit 1, "REFUSED train: icm --out check failed (exit 1)", its words pasted, the suspect slice named, nothing pushed, the local train kept',
        r.exit === 1 && /REFUSED train: icm --out check failed \(exit 1\)/.test(r.text) && /generator exploded/.test(r.text) && /suspect: check\/platform\/x changed tools\/icm\//.test(r.text) && !refs(sc).includes(TB) && gitTry(sc.L, 'branch', '--list', TB) !== '', r.exit + ' ' + r.text);
      check('train T-icm-fail: an index --check --out that fails after the generate is refused the same way and nothing is pushed', r2.exit === 1 && /icm --out check failed/.test(r2.text) && /out index is stale/.test(r2.text) && !refs(sd).includes(TB), r2.exit + ' ' + r2.text);
    }

    // T-icm-out-fail: the replacement gate (--out then --check --out) refuses a train alone
    {
      const sc = scenario();
      const z = slice(sc, 'z', sc.base, [{ files: { 'tools/icm/OUTFAIL': 'z\n' }, msg: 'slice z' }]);
      const r = await trun(sc, ['z'], allGreen(z));
      check('train T-icm-out-fail: an --out index that fails --check refuses the train with "icm --out check failed (exit 1)" and pushes nothing', r.exit === 1 && /REFUSED train: icm --out check failed \(exit 1\)/.test(r.text) && /out index is stale/.test(r.text) && !refs(sc).includes(TB), r.exit + ' ' + r.text);
    }

    // a built train, for the land tests
    const built = async names => {
      const sc = scenario();
      const tips = names.map(x => one(sc, x));
      const r = await trun(sc, names, allGreen(...tips));
      return { sc, tips, r, train: gitTry(sc.bare, 'rev-parse', 'refs/heads/' + TB) };
    };

    // T-own-ci: land reads only the run of the train's own commit
    {
      const { sc, tips, train, r } = await built(['a', 'b']);
      const none = await run(sc, ['land', TB], allGreen(...tips));
      const red = await run(sc, ['land', TB], { ...allGreen(...tips), [train]: 'red' });
      check('train T-own-ci: land of a train whose slices are green but whose own commit has no run is BLOCKED "no ci run" (exit 3); a red train run is LAND-REFUSED (exit 1); master is not moved',
        r.exit === 0 && /^[0-9a-f]{40}$/.test(train) && none.exit === 3 && /no ci run/.test(none.all) && red.exit === 1 && red.json.code === 'LAND-REFUSED' && git(sc.bare, 'rev-parse', 'master') === sc.base, none.exit + ' ' + none.all + '\n' + red.exit + ' ' + red.text);
    }

    // T-land-branch
    {
      const { sc, tips, train } = await built(['a']);
      const other = await run(sc, ['land', 'land/other'], allGreen(...tips));
      const bad = await run(sc, ['land', 'land/train-x'], allGreen(...tips));
      const ok = await run(sc, ['land', TB], { ...allGreen(...tips), [train]: 'green' });
      const sd = scenario();
      const c = one(sd, 'c');
      const chk = await run(sd, ['land', 'check/platform/c'], allGreen(c));
      check('train T-land-branch: land accepts land/train-<stamp> and lands it, refuses land/other and land/train-x (exit 2, no gh call), and check/<dept>/<slug> still resolves its charter',
        other.exit === 2 && bad.exit === 2 && other.gh.calls.length === 0 && bad.gh.calls.length === 0 && ok.exit === 0 && git(sc.bare, 'rev-parse', 'master') === train
        && chk.exit === 0 && /is the charter platform-build/.test(chk.text), other.all + bad.all + ok.exit + ok.text + chk.exit + chk.text);
    }

    // T-land-print
    {
      const { sc, tips, train } = await built(['one', 'two']);
      const trainOf = name => git(sc.bare, 'rev-list', '-n1', '--grep', '^slice ' + name + '$', 'refs/heads/' + TB);
      const before = refs(sc).split('\n').filter(l => !l.startsWith('refs/heads/master ')).join('\n');
      const r = await run(sc, ['land', TB], { ...allGreen(...tips), [train]: 'green' });
      const after = refs(sc).split('\n').filter(l => !l.startsWith('refs/heads/master ')).join('\n');
      const del = b => new RegExp('land: delete \\(not run\\): git push backup-gh --delete ' + b.replace(/\//g, '\\/'));
      check('train T-land-print: after a train land, one "IN MASTER <branch> (<check sha>) as <train sha>" line per slice and the delete lines (not run: every remote ref but master is unchanged)',
        r.exit === 0 && r.text.includes('land: IN MASTER ' + B('one') + ' (' + tips[0] + ') as ' + trainOf('one')) && r.text.includes('land: IN MASTER ' + B('two') + ' (' + tips[1] + ') as ' + trainOf('two'))
        && del(B('one')).test(r.text) && del(B('two')).test(r.text) && del(TB).test(r.text) && before === after, r.exit + ' ' + r.text);
    }
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}
