// train <check-branch>... [--remote <name>] [--stop-at-conflict] [--json]   (LANDING-TRAIN; the head runs it, only the head lands)
// Several green slices reach master with ONE ci run and one fast-forward: land/train-<UTC stamp> is made from the master of the remote,
//   1. the name must be new on the remote (exit 2, nothing pushed: a train in flight is never pushed over; its ci group is its own ref);
//   2. each branch, in the COMMAND-LINE ORDER (never sorted), boards only when the ci run of its own tip is green (else "not green"), is skipped
//      when all its -U0 patch-ids are already in master, and otherwise has every commit cherry-picked in a scratch worktree (author and message
//      kept). A conflict outside icm/ leaves the slice off (cherry-pick --abort, its files printed) and the later slices still board;
//      --stop-at-conflict ends the train there. A conflict only in icm/ is taken from the train side: the regenerate fixes it;
//   3. the -U0 patch-ids outside icm/ of the train commits must equal those of the reviewed commits, else REFUSED and nothing is pushed;
//   4. icm is regenerated once by the generator of the train tip (tools/icm/index.mjs, then --check) as one commit; a failure is REFUSED
//      with the last 40 lines, nothing pushed, the local train branch kept;
//   5. gitleaks (the pinned .tools/bin binary, lib/gitleaks.mjs) scans master..train tip: a secret, an error or a missing or wrong binary is REFUSED, nothing pushed;
//   6. land/train-<stamp> is pushed. Land then needs ITS OWN green ci run (omnikom land land/train-<stamp>); nothing is landed or deleted here.
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { makeGit } from '../lib/git.mjs';
import { ciVerdict, jobNamesAt } from '../lib/ghrun.mjs';
import { pidsOf } from '../lib/trainpid.mjs';
import { detectRange } from '../lib/gitleaks.mjs';
import { repoOfRemote } from './hooks.mjs';
import { withNetworkRetry, DEFAULT_REMOTE } from './land.mjs';
export { landText as trainText } from './land.mjs';

const SLICE = /^check\/[^/]+\/[a-z0-9][a-z0-9._-]*$/;
const IDENT = { GIT_COMMITTER_NAME: 'omnikom', GIT_COMMITTER_EMAIL: 'omnikom@localhost', GIT_AUTHOR_NAME: 'omnikom', GIT_AUTHOR_EMAIL: 'omnikom@localhost' };
const firstLine = s => String(s || '').split('\n')[0].slice(0, 200);
export const trainStamp = secs => new Date(secs * 1000).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

export async function train(ctx) {
  const names = ctx.positionals.slice(1);
  if (!names.length) throw new Usage('train takes one or more check branches: train check/<department>/<slug>... [--remote <name>] [--stop-at-conflict]');
  for (const b of names) if (b.startsWith('probe/')) throw new Usage(`'${b}' is a probe branch; probe branches are never landed or trained`);
  for (const b of names) if (!SLICE.test(b) || b.includes('..') || b.endsWith('.') || b.endsWith('.lock')) throw new Usage(`'${b}' is not check/<department>/<slug>`);
  if (new Set(names).size !== names.length) throw new Usage('a branch is named twice');
  const remote = ctx.flags.remote === undefined ? DEFAULT_REMOTE : String(ctx.flags.remote);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote)) throw new Usage(`--remote '${remote}' is not a remote name`);
  const git = makeGit(ctx.repo, ctx.gitSpy);
  if (!git.run(['remote', 'get-url', remote]).ok) throw new Usage(`no remote named '${remote}' in ${ctx.repo}`);
  const stamp = trainStamp(ctx.now()), name = `land/train-${stamp}`, lines = [];
  const refs = await withNetworkRetry(ctx, () => {
    const ls = git.run(['ls-remote', remote], { timeout: 180000 });
    if (!ls.ok) throw new Blocked(`could not read ${remote}: ${firstLine(ls.err || `exit ${ls.status}`)}`, 'check the network and the remote');
    const map = new Map(ls.out.split('\n').map(l => l.trim().split(/\s+/).reverse()));
    if (map.has(`refs/heads/${name}`)) return map;
    const fe = git.run(['fetch', remote, 'master', ...names], { timeout: 600000 });
    if (!fe.ok) throw new Blocked(`could not fetch from ${remote}: ${firstLine(fe.err || `exit ${fe.status}`)}`, 'check the network and the remote');
    return map;
  }, undefined, lines);
  if (refs.has(`refs/heads/${name}`)) throw new Usage(`${name} already exists on ${remote}: a train in flight is never pushed over; run train again`);
  for (const b of names) if (!refs.has(`refs/heads/${b}`)) throw new Usage(`no branch ${b} on ${remote}; push it first`);
  const master = refs.get('refs/heads/master');
  if (!master) throw new Blocked(`${remote} has no master`, 'check the remote');
  const repo = repoOfRemote(ctx, git, remote);

  const dir = mkdtempSync(join(tmpdir(), 'omnikom-train-')), tree = join(dir, 'tree');
  const add = git.run(['worktree', 'add', '-q', '-b', name, tree, master]);
  if (!add.ok) { rmSync(dir, { recursive: true, force: true }); throw new Blocked(`could not make the train worktree: ${firstLine(add.err)}`, 'check the repository'); }
  let keep = false;
  try {
    const wt = makeGit(tree, ctx.gitSpy), E = { extraEnv: IDENT };
    const data = { name, remote, master, boarded: [], left: [], lines };
    const boarded = [];
    const refuse = (code, ...more) => { keep = true; lines.push(...more, `local train kept: ${name} ${wt.run(['rev-parse', 'HEAD']).out}`); return result(false, code, data); };
    // one commit onto the train; '' when it boarded, else why not (a conflict only in icm/ is taken from the train side and boards)
    const pick = c => {
      const r = wt.run(['cherry-pick', c], E);
      if (r.ok) return '';
      const un = wt.run(['diff', '--name-only', '--diff-filter=U']).out.split('\n').filter(Boolean), bad = un.filter(f => !f.startsWith('icm/'));
      if (un.length && !bad.length) {
        for (const f of un) if (!wt.run(['checkout', '--ours', '--', f]).ok) wt.run(['rm', '-q', '--', f]);
        wt.run(['add', '-A', 'icm']);
        if (wt.run(['-c', 'core.editor=true', 'cherry-pick', '--continue'], E).ok) return '';
      }
      wt.run(['cherry-pick', '--abort']);
      return bad.length ? bad.join(', ') : firstLine(r.err || r.out);
    };
    for (const b of names) {
      const tip = refs.get(`refs/heads/${b}`);
      const v = await ciVerdict(ctx, { repo, sha: tip, jobNames: jobNamesAt(git, tip) });
      if (v.state !== 'green') { lines.push(`LEFT OFF ${b}: not green (ci ${v.state})`); data.left.push(b); continue; }
      const base = git.out(['merge-base', master, tip]);
      const mine = pidsOf(git, base, tip), inMaster = new Set(pidsOf(git, base, master).map(c => c.id));
      if (mine.length && mine.every(c => inMaster.has(c.id))) { lines.push(`LEFT OFF ${b}: already in master`); data.left.push(b); continue; }
      const start = wt.out(['rev-parse', 'HEAD']);
      let why = '';
      for (const c of mine) if ((why = pick(c.sha))) break;
      if (why) {
        wt.run(['reset', '-q', '--hard', start]);
        lines.push(`LEFT OFF ${b}: conflict in ${why}`); data.left.push(b);
        if (ctx.flags['stop-at-conflict']) { lines.push(`train stopped at ${b} (--stop-at-conflict)`); break; }
        continue;
      }
      const got = pidsOf(wt, start, 'HEAD'), want = mine.map(c => c.id).join(), have = got.map(c => c.id).join();
      if (want !== have) { lines.push(`REFUSED train: ${b} boarded with a different change: check ${want} train ${have}`); return refuse('TRAIN-REFUSED'); }
      lines.push(`BOARDED ${b} ${tip} -> ${wt.out(['rev-parse', 'HEAD'])} patch-id ${want} equal`);
      boarded.push({ branch: b, base, tip });
      data.boarded.push(b);
    }
    if (!boarded.length) { lines.push('train is empty: no slice boarded; nothing pushed'); return result(false, 'TRAIN-EMPTY', data); }
    // icm: the tip's own generator, then its --check, then one commit
    if (existsSync(join(tree, 'tools', 'icm', 'index.mjs'))) {
      const gen = a => { const r = spawnSync(process.execPath, ['--max-old-space-size=256', 'tools/icm/index.mjs', ...a], { cwd: tree, encoding: 'utf8', timeout: 600000, windowsHide: true }); return { status: r.status === null ? 1 : r.status, text: `${r.stdout || ''}${r.stderr || ''}` }; };
      const bad = gen([]).status ? gen([]) : gen(['--check']);
      if (bad.status) {
        const suspects = boarded.filter(s => git.run(['diff', '--name-only', `${s.base}..${s.tip}`, '--', 'tools/icm']).out).map(s => `suspect: ${s.branch} changed tools/icm/`);
        return refuse('TRAIN-REFUSED', `REFUSED train: icm regenerate failed (exit ${bad.status})`, ...bad.text.trim().split('\n').slice(-40), ...suspects);
      }
      // the replacement gate (S25c part 1): the same generator writes into a temp dir and --check reads it there; the tracked-index steps above stay until this one has run green on a train
      const outDir = join(dir, 'icm-out');
      const bad2 = gen(['--out', outDir]).status ? gen(['--out', outDir]) : gen(['--check', '--out', outDir]);
      if (bad2.status) return refuse('TRAIN-REFUSED', `REFUSED train: icm --out check failed (exit ${bad2.status})`, ...bad2.text.trim().split('\n').slice(-40));
      lines.push('icm --out check OK');
      wt.run(['add', '-A', 'icm']);
      if (wt.run(['diff', '--cached', '--quiet']).ok) lines.push('icm unchanged');
      else {
        const c = wt.run(['commit', '-q', '-m', `icm: regenerate for train ${stamp}`], E);
        if (!c.ok) throw new Blocked(`could not commit the icm index: ${firstLine(c.err)}`, 'check the repository');
        lines.push(`icm regenerated ${wt.out(['rev-parse', 'HEAD'])}`);
      }
    }
    const sha = wt.out(['rev-parse', 'HEAD']);
    // gitleaks over everything the train adds to master (the pinned binary; a secret, an error or no usable binary refuses and nothing is pushed)
    const scan = detectRange(ctx, ctx.repo, tree, `${master}..${sha}`);
    lines.push(scan.line);
    if (!scan.ok) return refuse('TRAIN-REFUSED');
    const push = git.run(['push', remote, `${sha}:refs/heads/${name}`], { timeout: 600000 });
    if (!push.ok) { lines.push(`the push of ${name} to ${remote} failed (exit ${push.status}): ${firstLine(push.err)}`); return refuse('TRAIN-PUSH-FAILED'); }
    data.sha = sha;
    lines.push(`train ${name} is ${sha} on ${remote}`, `boarded: ${data.boarded.join(', ')}`);
    return result(true, 'ok', data);
  } finally {
    git.run(['worktree', 'remove', '--force', tree]);
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    if (!keep) git.run(['branch', '-D', name]);
  }
}
