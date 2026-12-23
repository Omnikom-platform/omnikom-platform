// GH-RETRY (HEAD 2026-12-23 12:44 AM): a landing outlives a dropped connection to api.github.com.
// A stand-in for gh that drops (the spawn seam of lib/ghrun.mjs defaultGh), a real bare git remote in a temp folder, no network.
// Called from run.mjs.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { makeFakeGh, runRow, jobRows } from './fake-gh.mjs';
import * as G from '../lib/ghrun.mjs';
import { looksLikeNetworkFailure } from '../commands/land.mjs';

const ENV = (() => {
  const e = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' };
  for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR|NAMESPACE)$/.test(k)) delete e[k];
  delete e.OMNIKOM_REPO_ROOT;
  return e;
})();
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 120000, env: ENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };

const WF = j => '  ' + j + ':\n    name: job ' + j + '\n    runs-on: ubuntu-latest\n    steps:\n      - run: node ok.mjs\n';
const FILES = { 'docs/departments/platform-build.md': '# Platform build\n', '.github/workflows/ci.yml': 'name: ci\non: [push]\njobs:\n' + WF('one'), 'f.txt': 'base\n' };
const T0 = 1800000000;
// gh's own words when the connection is lost, and when GitHub really answered
const LOST = 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com';
const LOSSES = [LOST, 'Get "https://api.github.com/repos/o/r/actions/runs": dial tcp 140.82.121.6:443: connectex: A connection attempt failed',
  'read tcp 192.168.1.2:50000->140.82.121.6:443: wsarecv: An existing connection was forcibly closed by the remote host.', 'spawnSync gh ETIMEDOUT', 'net/http: TLS handshake timeout'];
const ANSWERS = ['HTTP 404: Not Found (https://api.github.com/repos/o/r/actions/runs/1)', "GraphQL: Could not resolve to a Repository with the name 'o/r'. (repository)",
  'To get started with GitHub CLI, please run:  gh auth login', 'HTTP 401: Bad credentials (https://api.github.com/graphql)', 'HTTP 403: API rate limit exceeded for user ID 1.',
  'API rate limit already exceeded for user ID 1.', 'failed to get run: run 7 not found'];
const READS = [['run', 'list', '--repo', 'o/r'], ['run', 'view', '1', '--json', 'jobs'], ['api', 'repos/o/r/check-runs/1/annotations'], ['issue', 'list', '--repo', 'o/r']];
const CHANGES = [['issue', 'create', '--title', 't'], ['issue', 'comment', '1', '--body', 'b'], ['label', 'create', 'l', '--force'], ['run', 'rerun', '1'], ['api', '-X', 'POST', 'repos/o/r/issues'], ['api', 'repos/o/r/issues', '-f', 'title=t']];

export async function ghRetryTests({ check, cli }) {
  // defaultGh with a stand-in for the gh process: says(k) -> '' for an answer, else the words of the k-th failure
  const ask = (args, says) => {
    let calls = 0; const waits = [];
    const spawn = () => { const err = says(++calls); return err ? { status: 1, stdout: '', stderr: err } : { status: 0, stdout: '[]', stderr: '' }; };
    const r = G.defaultGh(args, { spawn, wait: ms => waits.push(ms) });
    return { r, calls, waits };
  };
  {
    const a = ask(READS[0], k => (k <= 5 ? LOST : ''));
    check('gh retry T-drops-5: a read that drops 5 times then answers is green: 6 calls, a short wait (10 s at most) before each further one', a.r.ok && a.calls === 6 && a.waits.length === 5 && a.waits.every(ms => ms > 0 && ms <= 10000), JSON.stringify(a));
    const b = ask(READS[0], () => LOST);
    check('gh retry T-drops-always: a read that always drops ends after 6 tries, its words name the network first', !b.r.ok && b.calls === 6 && b.waits.reduce((x, y) => x + y, 0) <= 60000 && /^network failure after 6 tries: error connecting to api\.github\.com/.test(b.r.err), JSON.stringify(b));
    const c = LOSSES.map(w => [w, ask(READS[1], k => (k === 1 ? w : ''))]).filter(([w, x]) => !(x.r.ok && x.calls === 2 && looksLikeNetworkFailure(w)));
    check('gh retry T-loss-words: every way gh words a lost connection is asked again', c.length === 0, c.map(([w, x]) => x.calls + ' ' + w).join(' | '));
    const d = ANSWERS.map(w => [w, ask(READS[0], () => w)]).filter(([w, x]) => !(x.calls === 1 && x.waits.length === 0 && x.r.err === w && !looksLikeNetworkFailure(w)));
    check('gh retry T-answers: not found, not logged in and rate limit are asked once and said as they are', d.length === 0, d.map(([w, x]) => x.calls + ' ' + w).join(' | '));
    const e = ask(READS[0], () => '');
    check('gh retry T-red: an answer (a red run is one) is asked once', e.r.ok && e.calls === 1, JSON.stringify(e));
    const f = READS.filter(x => ask(x, () => LOST).calls !== 6), h = CHANGES.filter(x => ask(x, () => LOST).calls !== 1);
    check('gh retry T-changes: the reads are asked again, a call that changes something on GitHub is asked once', f.length === 0 && h.length === 0, 'reads not retried: ' + JSON.stringify(f) + '; changes retried: ' + JSON.stringify(h));
  }

  const work = mkdtempSync(join(tmpdir(), 'omnikom-ghretry-test-'));
  const trainDirs = new Set();
  let n = 0;
  const scenario = () => {
    const bare = join(work, 'b' + (++n) + '.git'), L = join(work, 'l' + n);
    git(work, 'init', '-q', '--bare', '-b', 'master', bare);
    git(work, 'init', '-q', '-b', 'master', L);
    git(L, 'config', 'core.autocrlf', 'false');
    for (const [p, t] of Object.entries(FILES)) { mkdirSync(dirname(join(L, p)), { recursive: true }); writeFileSync(join(L, p), t); }
    git(L, 'add', '-A'); git(L, 'commit', '-q', '-m', 'base');
    git(L, 'remote', 'add', 'backup-gh', bare);
    git(L, 'push', '-q', 'backup-gh', 'master');
    git(L, 'checkout', '-q', '-b', 'topic');
    writeFileSync(join(L, 'slice.txt'), 'one\n');
    git(L, 'add', '-A'); git(L, 'commit', '-q', '-m', 'slice one');
    git(L, 'push', '-q', 'backup-gh', 'topic:refs/heads/check/platform/one');
    const tip = git(L, 'rev-parse', 'HEAD');
    git(L, 'checkout', '-q', 'master');
    return { bare, L, tip };
  };
  const green = sc => makeFakeGh(() => ({ runs: [runRow(sc.tip, { id: 1 })], jobs: { 1: jobRows(['job one'], {}) } }));
  // the whole gh road of the CLI: defaultGh over a stand-in process; drop(k) loses the k-th call
  const road = (fake, drop, tick = () => {}) => {
    const count = { calls: 0, lost: 0, waits: 0 };
    const spawn = (cmd, args) => { tick(); if (drop(++count.calls)) { count.lost++; return { status: 1, stdout: '', stderr: LOST }; } const r = fake(args); return { status: r.ok ? 0 : 1, stdout: r.out, stderr: r.err }; };
    return { count, gh: args => G.defaultGh(args, { spawn, wait: () => count.waits++ }) };
  };
  const run = async (sc, argv, deps) => {
    const sleeps = [];
    const gitSpy = a => { if (a[0] === 'worktree' && a[1] === 'add') trainDirs.add(dirname(a[a.length - 2])); };
    const r = await cli([...argv, '--json'], {}, { repo: sc.L, ghRepo: 'o/r', now: () => T0, gitSpy, gitleaks: () => ({ ok: true, status: 0, out: '' }), sleep: async ms => { sleeps.push(ms); }, ...deps });
    const d = r.json && r.json.data;
    return { ...r, sleeps, text: d && d.lines ? d.lines.join('\n') : r.all, error: String((r.json && r.json.error) || '') };
  };
  const B = 'check/platform/one';
  const landBranches = sc => git(sc.L, 'branch', '--list', 'land/*', '--format=%(refname:short)');
  const worktrees = sc => git(sc.L, 'worktree', 'list', '--porcelain').split('\n').filter(l => l.startsWith('worktree ')).length;

  try {
    {
      const sc = scenario(), w = road(green(sc), k => k % 3 === 1);
      const t = await run(sc, ['train', B], { gh: w.gh });
      check('gh retry T-train: with a gh that drops one call in three, train ends green and its branch is on the remote', t.exit === 0 && w.count.lost > 0 && /refs\/heads\/land\/train-/.test(git(sc.bare, 'for-each-ref', '--format=%(refname)')), t.exit + ' lost ' + w.count.lost + ' ' + (t.error || t.text));
      const s2 = scenario(), w2 = road(green(s2), k => k % 3 === 1);
      const l = await run(s2, ['land', B], { gh: w2.gh });
      check('gh retry T-land: with a gh that drops one call in three, land ends green and master moves', l.exit === 0 && w2.count.lost > 0 && git(s2.bare, 'rev-parse', 'master') === s2.tip, l.exit + ' lost ' + w2.count.lost + ' ' + (l.error || l.text));
    }
    {
      const sc = scenario(); let clock = T0;
      const w = road(green(sc), () => true, () => { clock += 25; });
      const r = await run(sc, ['land', B], { gh: w.gh, now: () => clock });
      check('gh retry T-bounded: when gh always drops, land ends Blocked (exit 3) naming the network, and the time the tries took counts toward its 5 minutes (2 polls at most, not 10)', r.exit === 3 && /could not be reached/.test(r.error) && /network failure after 6 tries/.test(r.error) && r.sleeps.length <= 2 && git(sc.bare, 'rev-parse', 'master') !== sc.tip, r.exit + ' sleeps ' + r.sleeps.length + ' ' + r.error);
    }
  } finally {
    for (const d of [...trainDirs, work]) { try { rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { console.error('gh-retry: a temp folder stayed: ' + e.message); } }
  }
}
