// Tests for 'omnikom push' (commands/push.mjs): the checks before a push of a check/* branch, then the push and the CI line. Fakes only through the in-process
// deps of cli(argv, env, deps): spawn (every git, gitleaks and node child), gh, repo, manifest, platform, sleep, now, checkTargets. No git push ever leaves this process.
//   node tools/omnikom-cli/test/push.mjs [--bail]      exit 0 = every check passed
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SHA = 'a'.repeat(40), BASE = 'b'.repeat(40), VER = '9.9.9', ARCH_SHA = 'c'.repeat(64);
const MANIFEST = { tools: { gitleaks: { version: VER, bin: { 'linux-amd64': 'gitleaks' }, platforms: { 'linux-amd64': { sha256: ARCH_SHA } } } } };

export async function pushTests({ check, cli }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-push-'));
  let n = 0;
  const said = (name, ok, d = '') => check('push: ' + name, ok === true, d);
  // a throwaway repository folder: one charter, gitleaks installed under .tools with a matching .ok (unless told otherwise)
  const mkRepo = (o = {}) => {
    const repo = join(root, 'r' + (++n)); mkdirSync(join(repo, 'docs', 'departments'), { recursive: true });
    for (const c of o.charters || ['cli-and-testing']) writeFileSync(join(repo, 'docs', 'departments', c + '.md'), '# charter\n');
    const tools = o.toolsAt || repo;
    if (o.tools !== false || o.toolsAt) {
      const bytes = 'fake gitleaks ' + n;
      mkdirSync(join(tools, '.tools', 'bin'), { recursive: true }); mkdirSync(join(tools, '.tools', 'gitleaks-' + VER), { recursive: true });
      writeFileSync(join(tools, '.tools', 'bin', 'gitleaks'), o.binBytes || bytes);
      writeFileSync(join(tools, '.tools', 'gitleaks-' + VER, '.ok'), JSON.stringify({ version: VER, sha256: ARCH_SHA, binSha256: createHash('sha256').update(bytes).digest('hex') }));
    }
    for (const [f, t] of Object.entries(o.files || {})) { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), t); }
    return repo;
  };
  // the world the fake children answer from
  const world = (o = {}) => ({ branch: 'check/cli/push-tool', staged: '', unstaged: '', behind: false, protect: 0, protectText: '', detect: 0, audit: 0, pushExit: 0, pushErr: '', version: VER, ...o });
  const fakes = (repo, w, runs = []) => {
    const calls = [];
    const spawn = (cmd, args, opts = {}) => {
      calls.push({ cmd: String(cmd), args: args.map(String), opts });
      const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' }), bad = (status, stderr = '', stdout = '') => ({ status, stdout, stderr });
      const a = args.map(String);
      if (/gitleaks(\.exe)?$/.test(String(cmd))) {
        if (a[0] === 'version') return ok(w.version + '\n');
        if (a[0] === 'protect') return w.protect ? bad(w.protect, 'leaks found: 1', w.protectText) : ok(w.protectText || 'no leaks found');
        if (a[0] === 'detect') return w.detect ? bad(w.detect, 'leaks found: 2') : ok('no leaks found');
      }
      if (cmd === process.execPath) return w.audit ? bad(w.audit, '', 'FAILED: 1 of 5 mutants have a bad target') : ok('OK: 5 mutants');
      if (cmd === 'git') {
        if (a[0] === 'rev-parse' && a.includes('--abbrev-ref')) return ok(w.branch + '\n');
        if (a[0] === 'rev-parse' && a.includes('--git-common-dir')) return ok(join(w.commonRoot || repo, '.git') + '\n');
        if (a[0] === 'rev-parse' && a[1] === 'HEAD') return ok(SHA + '\n');
        if (a[0] === 'diff' && a.includes('--cached')) return ok(w.staged);
        if (a[0] === 'diff') return ok(w.unstaged);
        if (a[0] === 'fetch') return ok();
        if (a[0] === 'merge-base' && a.includes('--is-ancestor')) return w.behind ? bad(1) : ok();
        if (a[0] === 'merge-base') return ok(BASE + '\n');
        if (a[0] === 'remote') return ok('https://github.com/acme/widgets.git\n');
        if (a[0] === 'push') return w.pushExit ? bad(w.pushExit, w.pushErr) : ok();
      }
      return bad(127, 'unexpected child: ' + cmd + ' ' + a.join(' '));
    };
    let t = 0; const sleeps = [];
    const gh = args => { calls.push({ cmd: 'gh', args: args.map(String), opts: {} }); return { ok: true, out: JSON.stringify(typeof runs === 'function' ? runs(sleeps.length) : runs), err: '' }; };
    return { calls, sleeps, deps: { spawn, gh, repo, manifest: MANIFEST, platform: 'linux-amd64', now: () => 1800000000 + t, sleep: async ms => { sleeps.push(ms); t += ms / 1000; }, checkTargets: () => ({ count: 7, missing: w.missingTargets || [] }) } };
  };
  const pushes = calls => calls.filter(c => c.cmd === 'git' && c.args[0] === 'push');
  const run = async (argv = [], o = {}, w = world(o.world), env = {}) => {
    const repo = mkRepo(o.repo), f = fakes(repo, w, o.runs === undefined ? [{ databaseId: 55, headSha: SHA, status: 'in_progress', conclusion: null, url: 'https://github.com/acme/widgets/actions/runs/55' }] : o.runs);
    const r = await cli(['push', ...argv], env, f.deps);
    return { ...r, f, repo, lines: r.stdout.split('\n').filter(Boolean), pushed: pushes(f.calls) };
  };

  // happy path
  { const r = await run();
    said('a clean check branch is pushed once: exit 0, git push of the scanned sha as SHA:refs/heads/branch to backup-gh', r.exit === 0 && r.pushed.length === 1 && JSON.stringify(r.pushed[0].args) === JSON.stringify(['push', 'backup-gh', SHA + ':refs/heads/check/cli/push-tool']), r.all.slice(0, 300) + ' ' + JSON.stringify(r.pushed));
    said('the output is at most 8 lines and names the gitleaks path, its version, the merge base and the run', r.lines.length <= 8 && r.stdout.includes(join('.tools', 'bin', 'gitleaks')) && r.stdout.includes(VER) && r.stdout.includes(BASE.slice(0, 8)) && /CI: run 55/.test(r.stdout), r.stdout);
    said('every child is started by an args array with a timeout and no shell', r.f.calls.filter(c => c.cmd !== 'gh').every(c => Array.isArray(c.args) && Number(c.opts.timeout) > 0 && !c.opts.shell), JSON.stringify(r.f.calls.filter(c => c.cmd !== 'gh' && !(Number(c.opts.timeout) > 0)).map(c => c.args.slice(0, 2))));
    const gh = r.f.calls.find(c => c.cmd === 'gh');
    said('the run is asked by commit sha', Boolean(gh) && gh.args.includes('--commit') && gh.args[gh.args.indexOf('--commit') + 1] === SHA, JSON.stringify(gh));
    said('step order: protect, then detect over base..HEAD, then the target checks, then the push', (() => { const i = k => r.f.calls.findIndex(k); const p = i(c => c.args[0] === 'protect'), d = i(c => c.args[0] === 'detect'), t = i(c => c.cmd === process.execPath), u = i(c => c.args[0] === 'push'); return p >= 0 && p < d && d < t && t < u && r.f.calls[d].args.join(' ').includes(BASE + '..' + SHA) && !r.f.calls[d].args.join(' ').includes('..HEAD'); })(), r.f.calls.map(c => c.args[0]).join(','));
  }
  // gitleaks
  { const r = await run([], { world: { protect: 1 } });
    said('a red gitleaks protect --staged stops: exit 1, no detect, no push', r.exit === 1 && r.pushed.length === 0 && !r.f.calls.some(c => c.args[0] === 'detect'), r.all.slice(0, 200)); }
  { const r = await run([], { world: { detect: 1 } });
    said('a red gitleaks detect stops: exit 1, no push', r.exit === 1 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], { world: { protect: 1, protectText: 'no leaks found' } });
    said('gitleaks is judged by its exit code, never its words: exit 1 with clean words is red', r.exit === 1 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], { repo: { tools: false } });
    said('a missing gitleaks is red (exit 3, nothing run), never a skip', r.exit === 3 && r.pushed.length === 0 && !r.f.calls.some(c => /gitleaks/.test(c.cmd)) && !/skip/i.test(r.all), r.all.slice(0, 200));
    said('its BLOCKED line is the one push printed before lib/gitleaks.mjs, and the ensure hint is said once', r.all.includes('BLOCKED: gitleaks from .tools/bin is not usable: not installed\n') && (r.all.match(/omnikom tools ensure --only gitleaks/g) || []).length === 1, r.all.slice(0, 300)); }
  { const r = await run([], {}, world(), { OMNIKOM_TOOLS_DIR: join(root, 'elsewhere') });
    said('OMNIKOM_TOOLS_DIR set is refused with exit 3 before any child runs', r.exit === 3 && r.pushed.length === 0 && r.f.calls.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], { repo: { binBytes: 'not the extracted file' } });
    said('a gitleaks unlike the hash in its .ok is not run (exit 3, no push)', r.exit === 3 && r.pushed.length === 0 && !r.f.calls.some(c => /gitleaks/.test(c.cmd)), r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ version: '1.2.3' }));
    said('a gitleaks whose version line is not the pinned one is refused (exit 1, not the blocked exit 3), nothing pushed', r.exit === 1 && /gitleaks says 1\.2\.3, tools\.json pins 9\.9\.9/.test(r.stdout) && r.pushed.length === 0 && !r.f.calls.some(c => c.args[0] === 'protect'), r.all.slice(0, 200)); }
  { const other = join(root, 'main-checkout'); mkdirSync(other, { recursive: true });
    const r = await run([], { repo: { tools: false, toolsAt: other } }, world({ commonRoot: other }));
    said('a worktree without .tools uses the gitleaks of the main checkout (same .ok check)', r.exit === 0 && r.pushed.length === 1, r.all.slice(0, 200)); }
  { const other = join(root, 'main-checkout-bad'); mkdirSync(other, { recursive: true });
    const r = await run([], { repo: { tools: false, toolsAt: other, binBytes: 'not the extracted file' } }, world({ commonRoot: other }));
    said("the main checkout's gitleaks is held to the same .ok check: a file unlike its .ok is not run (exit 3, no push)", r.exit === 3 && r.pushed.length === 0 && !r.f.calls.some(c => /gitleaks/.test(c.cmd)), r.all.slice(0, 200)); }
  { const other = join(root, 'main-checkout-env'); mkdirSync(other, { recursive: true });
    const r = await run([], { repo: { tools: false, toolsAt: other } }, world({ commonRoot: other }), { OMNIKOM_TOOLS_DIR: other });
    said('in a worktree OMNIKOM_TOOLS_DIR still refuses with exit 3 before any child runs', r.exit === 3 && r.pushed.length === 0 && r.f.calls.length === 0, r.all.slice(0, 200)); }
  // target checks
  { const r = await run([], {}, world({ missingTargets: ['[x] a seeded fault (target text found 0 times in a.mjs)'] }));
    said('a missing CLI seeded-fault target stops the push and is named', r.exit === 1 && r.pushed.length === 0 && r.stdout.includes('[x] a seeded fault'), r.all.slice(0, 300)); }
  { const r = await run([], {}, world({ audit: 1 }));
    said('a red audit target checker stops the push', r.exit === 1 && r.pushed.length === 0, r.all.slice(0, 300)); }
  { const r = await run([], { repo: { files: { 'skills/a/scripts/test-one.mjs': 'const MUTANTS = [\n];\n', 'skills/a/scripts/mutants-x.mjs': 'export const MUTANTS = [\n];\n', 'tools/b/test-y.mjs': 'export const SEC_MUTANTS = [\n];\n', 'tools/c/test/note.mjs': "// the list is the text from 'const MUTANTS = [' to its end\n" } } });
    const tl = r.lines.find(l => l.startsWith('target check:')) || '';
    said('the target check line counts the lists the two checkers read (2), not the mutants of one (the fake says 7)', r.exit === 0 && /^target check: 2 lists checked; NOT CHECKED: /.test(tl), tl);
    said('every seeded-fault list no checker reads is named, wherever it lives (skills scripts, tools test or tool folder)', ['skills/a/scripts/test-one.mjs', 'skills/a/scripts/mutants-x.mjs', 'tools/b/test-y.mjs'].every(n => tl.includes(n)), tl);
    said('a file that only mentions MUTANTS in a comment is not named', !tl.includes('tools/c/test/note.mjs'), tl); }
  { const r = await run([]);
    said('with no unchecked list the line names none', r.exit === 0 && r.lines.some(l => l === 'target check: 2 lists checked'), r.stdout); }
  // branch and base
  { const r = await run([], {}, world({ branch: 'master' }));
    said('a branch outside check/* is refused, nothing pushed', r.exit === 1 && r.pushed.length === 0 && !r.f.calls.some(c => /gitleaks/.test(c.cmd)), r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ branch: 'check/nodept/x' }));
    said('a department that land refuses (no charter) is refused', r.exit !== 0 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], { repo: { charters: ['cli-and-testing', 'cli-more'] } }, world({ branch: 'check/cli/x' }));
    said('a prefix that names two charters is refused as land refuses it', r.exit !== 0 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ branch: 'check/cli-and-testing/x' }));
    said('the full charter name is accepted', r.exit === 0 && r.pushed.length === 1, r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ behind: true }));
    said('a HEAD behind backup-gh/master is refused: rebase first', r.exit === 1 && r.pushed.length === 0 && /rebase first/.test(r.stdout), r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ staged: 'a.txt\nb.txt\n' }));
    said('staged changes are refused, nothing pushed', r.exit === 1 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ unstaged: 'a.txt\nb.txt\nc.txt\n' }));
    said('unstaged tracked changes are one count line, the push goes on', r.exit === 0 && r.pushed.length === 1 && r.lines.filter(l => /3 tracked file/.test(l)).length === 1, r.stdout); }
  // push
  { const r = await run(['--replace', 'd'.repeat(40)]);
    const a = r.pushed[0] && r.pushed[0].args;
    said('--replace <sha> pushes with --force-with-lease=<branch>:<sha>, never a bare force', r.exit === 0 && Boolean(a) && a.includes('--force-with-lease=check/cli/push-tool:' + 'd'.repeat(40)) && a.includes(SHA + ':refs/heads/check/cli/push-tool') && !a.includes('check/cli/push-tool') && !a.includes('--force') && !a.includes('-f'), JSON.stringify(a)); }
  { const r = await run(['--replace', 'not-a-sha']);
    said('--replace needs a sha: exit 2, nothing pushed', r.exit === 2 && r.pushed.length === 0, r.all.slice(0, 200)); }
  { const r = await run([], {}, world({ pushExit: 1, pushErr: 'rejected: stale info\nhint' }));
    said('a failed push is exit 1, PUSH FAILED with git exit and its first line, no CI line, gh not asked', r.exit === 1 && /PUSH FAILED: git push exit 1: rejected: stale info/.test(r.stdout) && !/CI:/.test(r.stdout) && !r.f.calls.some(c => c.cmd === 'gh'), r.all.slice(0, 300)); }
  // CI
  { const r = await run([], { runs: [{ databaseId: 9, headSha: 'f'.repeat(40), headBranch: 'check/cli/push-tool', status: 'completed', conclusion: 'success', url: 'u9' }, { databaseId: 56, headSha: SHA, status: 'queued', conclusion: null, url: 'u56' }] });
    said('the run is matched by head sha: a run of another commit on the same branch is not taken', r.exit === 0 && /CI: run 56/.test(r.stdout) && !/run 9\b/.test(r.stdout), r.stdout); }
  { const r = await run([], { runs: [{ databaseId: 9, headSha: 'f'.repeat(40), headBranch: 'check/cli/push-tool', status: 'completed', conclusion: 'success', url: 'u9' }] });
    said('no run of that sha: exit 0, "CI: no run yet" with the exact gh command', r.exit === 0 && /CI: no run yet/.test(r.stdout) && r.stdout.includes('gh run list --commit ' + SHA), r.stdout);
    said('the wait for a run is bounded, with an interval of 10 s or more', r.f.sleeps.length > 0 && r.f.sleeps.length <= 20 && r.f.sleeps.every(ms => ms >= 10000), JSON.stringify(r.f.sleeps)); }
  // P-EXACT: real git, a local bare remote; the fake gitleaks makes a late commit (with a random fake token) at detect, as another session would
  { const AL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const fakeToken = () => 'gh' + 'p_' + [...randomBytes(36)].map(b => AL[b % AL.length]).join('');
    const GENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' };
    for (const k of Object.keys(GENV)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR|NAMESPACE)$/.test(k)) delete GENV[k];
    const realPushes = [];   // every git push that the code under test really ran (through the passthrough spawn below): the url it went to
    const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 60000, env: GENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
    const put = (dir, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); } };
    const exact = async (o) => {
      const repo = join(root, 'x' + (++n)), bare = join(root, 'x' + n + '.git');
      git(root, 'init', '-q', '--bare', '-b', 'master', bare);
      mkdirSync(repo); git(repo, 'init', '-q', '-b', 'master'); git(repo, 'config', 'core.autocrlf', 'false');
      put(repo, { 'docs/departments/cli-and-testing.md': '# charter\n', 'a.txt': 'a\n' });
      git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'base');
      git(repo, 'remote', 'add', 'backup-gh', bare);
      const url = git(repo, 'remote', 'get-url', 'backup-gh');
      if (!resolve(url).toLowerCase().startsWith(resolve(tmpdir()).toLowerCase()) || /:\/\//.test(url)) throw new Error('remote is not a local temp folder: refused');
      git(repo, 'push', '-q', 'backup-gh', 'master');
      git(repo, 'checkout', '-q', '-b', 'check/cli/push-tool');
      put(repo, { 'b.txt': 'clean\n' }); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'clean change');
      let old = '';
      if (o.replace) { git(repo, 'push', '-q', 'backup-gh', 'check/cli/push-tool'); old = git(repo, 'rev-parse', 'HEAD'); git(repo, 'commit', '-q', '--amend', '-m', 'clean change, amended'); }
      const bytes = 'stand-in';
      put(repo, { '.tools/bin/gitleaks': bytes, ['.tools/gitleaks-' + VER + '/.ok']: JSON.stringify({ version: VER, sha256: ARCH_SHA, binSha256: createHash('sha256').update(bytes).digest('hex') }) });
      writeFileSync(join(repo, '.git', 'info', 'exclude'), '.tools/\n');
      let scanned = '', range = '';
      const spawn = (cmd, args, opts = {}) => {
        const a = args.map(String);
        if (/gitleaks(\.exe)?$/.test(String(cmd))) {
          if (a[0] === 'version') return { status: 0, stdout: VER + '\n', stderr: '' };
          if (a[0] === 'detect') {
            range = a[a.indexOf('--log-opts') + 1]; scanned = git(repo, 'rev-parse', 'HEAD');
            if (!o.control) { put(repo, { 'c.txt': 'token = "' + fakeToken() + '"\n' }); git(repo, 'add', 'c.txt'); git(repo, 'commit', '-q', '-m', 'late commit'); }
          }
          return { status: 0, stdout: 'no leaks found', stderr: '' };
        }
        if (cmd === process.execPath) return { status: 0, stdout: 'OK: 5 mutants', stderr: '' };
        if (cmd === 'git' && a[0] === 'push') realPushes.push(git(repo, 'remote', 'get-url', a.slice(1).find(x => !x.startsWith('-'))));
        return spawnSync(cmd, args, { timeout: 120000, ...opts, env: GENV });
      };
      const deps = { spawn, gh: () => ({ ok: true, out: '[]', err: '' }), repo, manifest: MANIFEST, platform: 'linux-amd64', now: () => 1800000000, sleep: async () => {}, checkTargets: () => ({ count: 7, missing: [] }) };
      const r = await cli(['push', ...(o.replace ? ['--replace', old] : [])], {}, deps);
      const tryGit = (...a) => { try { return git(bare, ...a); } catch { return ''; } };
      return { r, scanned, range, tip: tryGit('rev-parse', 'refs/heads/check/cli/push-tool'), head: git(repo, 'rev-parse', 'HEAD') };
    };
    { const e = await exact({ control: true });
      said('P-EXACT control: no commit after the scan, the remote tip is the scanned sha', e.r.exit === 0 && e.scanned !== '' && e.tip === e.scanned, 'exit ' + e.r.exit + '; scanned ' + e.scanned.slice(0, 8) + '; remote tip ' + (e.tip.slice(0, 8) || 'none') + '\n' + e.r.all.slice(0, 300)); }
    { const e = await exact({});
      said('P-EXACT: a commit made after the scan does not reach the remote; the tip is the scanned sha', e.head !== e.scanned && e.tip === e.scanned, 'scanned ' + e.scanned.slice(0, 8) + '; local HEAD ' + e.head.slice(0, 8) + '; remote tip ' + (e.tip.slice(0, 8) || 'none') + '; exit ' + e.r.exit);
      said('P-EXACT: the detect range ends at the sha read once, not at HEAD', /\.\.[0-9a-f]{40}$/.test(e.range) && e.range.endsWith('..' + e.scanned), 'range ' + e.range); }
    { const e = await exact({ replace: true });
      said('P-EXACT x2: --replace with a commit after the scan pushes the scanned sha, not the late commit', e.head !== e.scanned && e.tip === e.scanned, 'scanned ' + e.scanned.slice(0, 8) + '; local HEAD ' + e.head.slice(0, 8) + '; remote tip ' + (e.tip.slice(0, 8) || 'none') + '; exit ' + e.r.exit + '\n' + e.r.all.slice(0, 300)); }
    // the deps seam: nothing here may leave the process. The three P-EXACT runs push once each, for real, to a bare repository in the temp folder; any other real push,
    // or one to a url outside the temp folder, is red.
    said('no test child was a real git push except the three P-EXACT pushes, each to a bare repository in the temp folder', realPushes.length === 3 && realPushes.every(u => !/:\/\//.test(u) && resolve(u).toLowerCase().startsWith(resolve(tmpdir()).toLowerCase())), JSON.stringify(realPushes));
  }
  // push.mjs finds gitleaks only through lib/gitleaks.mjs, and its three review nits are closed
  { const src = readFileSync(join(process.env.OMNIKOM_CLI_DIR || resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'commands', 'push.mjs'), 'utf8');
    said("push.mjs imports pinnedGitleaks from ../lib/gitleaks.mjs and has no installState call of its own", /import \{[^}]*\bpinnedGitleaks\b[^}]*\} from '\.\.\/lib\/gitleaks\.mjs'/.test(src) && !/\binstallState\b/.test(src), 'installState in push.mjs: ' + /\binstallState\b/.test(src));
    said('push.mjs ends with a newline', src.endsWith('\n'), JSON.stringify(src.slice(-20)));
    said('the header comment of push.mjs says the detect range is merge-base..the sha read once, not ..HEAD', !/merge-base\(backup-gh\/master\)\.\.HEAD/.test(src), src.split('\n')[7]); }
  rmSync(root, { recursive: true, force: true });
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const cliDir = process.env.OMNIKOM_CLI_DIR ? resolve(process.env.OMNIKOM_CLI_DIR) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  process.env.OMNIKOM_CLI_DIR = cliDir;
  const at = f => import(pathToFileURL(join(cliDir, f)).href);
  const { cli } = await at('test/harness.mjs');
  const { makeCheck } = await at('test/mutate-run.mjs');
  const { check, counts } = makeCheck({ bail: process.argv.includes('--bail') });
  await pushTests({ check, cli });
  const c = counts();
  console.log(c.total - c.failed + ' of ' + c.total + ' checks passed, ' + c.failed + ' FAILED');
  process.exit(c.failed ? 1 : 0);
}
