// land <branch> [--remote <name>] [--wait-minutes <n>] [--lock-wait-minutes <n>] [--json]   (DECISIONS 45)
// Moves master to the commit of a check branch, and only when GitHub's ci run of that exact commit had every ci.yml job green:
//   1. <branch> is check/<department>/<slug> (the department is a charter in docs/departments/, read at run time, or a prefix of one that
//      ends at a '-' and names only that charter: cli -> cli-and-testing; the output says which charter it resolved to); its commit is what the
//      REMOTE holds (git ls-remote), fetched when it is not local;
//   2. wait for the ci run WITHOUT the lock (work order 23: a land used to hold the lock for a whole 40-70 minute CI run and every other
//      department timed out behind it): every 30 s; no run at all for more than 5 minutes is Blocked: was it pushed?; still running after
//      --wait-minutes, default 60, is Blocked naming the run. Before the wait master is read once: a commit already in it finishes there,
//      and a master that is not an ancestor of the commit is refused there (no hour of waiting for a land that cannot go). Neither the
//      early read nor a Blocked takes or leaves a lock;
//   3. any red job: refused (exit 1, LAND-REFUSED), nothing is pushed, no lock was taken;
//   4. green: only now the LAND LOCK (the landing queue): refs/heads/land-lock on the remote. Two heads must never both move master. The lock is
//      a ROOT commit (no parent) pushed with a plain `git push`: a root commit is never a fast-forward of another root, so git itself refuses a
//      second creator. A lock held by another is waited for in line (every POLL_MS, for --lock-wait-minutes, default 30; the holder is printed
//      once and again when it changes), then LAND-LOCKED (exit 1) naming who and since when; one whose committer date is more than 90 minutes
//      old is broken (deleted with a lease on that exact sha) and taken. It is held for seconds: master is read again under it, and it is
//      released after the fast-forward and on EVERY refusal or Blocked after it was taken, with a lease on OUR lock's sha, so a lock broken
//      and taken by someone else is never deleted by us;
//   5. under the lock, master must fast-forward to the commit (land never rebases, merges or forces): master an ancestor of the commit, decided
//      by git. Master moved on since the ci verdict is "master moved to <sha>: rebase onto it and push again" (LAND-REFUSED, lock released at
//      once); otherwise `git push <remote> <sha>:refs/heads/master`, no --force and no --no-verify (the installed pre-push hook checks the run
//      again, on purpose). --force-with-lease is used ONLY for the lock delete.
//   6. the local master of THIS checkout is a courtesy, never part of the verdict: after master holds the commit, land brings the local
//      refs/heads/master to it only when that loses nothing (the local master is an ancestor of the commit), touches no path that is staged,
//      modified or untracked here (git diff --name-only <local master> <commit> against git status). Checked out here: `git merge --ff-only`
//      (git's own refusal is reported, never forced). Checked out in another worktree (the main checkout code\main of the workspace, when
//      land runs from a builder's worktree, work order 04): the same, in that worktree (`git -C <it>`, its own status decides); otherwise
//      `git update-ref` with the old value as a lease. Anything else: one line saying why it was not moved. The working tree outside the
//      diff, the index of other paths and every other ref are never touched; a failed or skipped local move leaves the land at exit 0.
// A held lock is waited for (--lock-wait-minutes, default 30, 0 = refuse at once); the ci verdict stays valid while it is waited for.
// A read that fails on the NETWORK (looksLikeNetworkFailure on git's or gh's words) is asked again after 10, 30 and 60 s (withNetworkRetry, through
// ctx.sleep, one line per retry): the git reads before the lock, the lock read, the lock push when its read failed on the network too, and
// master. A failure that is not the network is Blocked at once. In the ci wait a network failure of gh is "ci unknown": it is printed once per
// run of failures, polling goes on every POLL_MS, and only 5 minutes of consecutive failures end the land (Blocked, naming the last error); the
// time spent unknown counts toward --wait-minutes, and unknown is never green. A lock held for this same branch AND this same commit is ours
// from an earlier run of this land: it is taken over (and released with the lease on its sha); the same branch at another commit is waited for.
// All dates come from ctx.now.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { makeGit } from '../lib/git.mjs';
import { redact } from '../lib/redact.mjs';
import { ciVerdict, jobNamesAt } from '../lib/ghrun.mjs';
import { trainTail, TRAIN_BRANCH } from '../lib/trainpid.mjs';
import { repoOfRemote } from './hooks.mjs';
import { LOCK_BRANCH, LOCK_REF, STALE_LOCK_MINUTES } from '../lib/landlock.mjs';
import { provenChanges, landPending } from '../lib/proven.mjs';

export const DEFAULT_REMOTE = 'backup-gh';               // DECISIONS 24
export const POLL_MS = 30000;
export const NONE_LIMIT_MS = 5 * 60000;
export const CI_UNKNOWN_LIMIT_MS = 5 * 60000;
export const DEFAULT_WAIT_MINUTES = 60;
export const DEFAULT_LOCK_WAIT_MINUTES = 30;
export const MAX_LOCK_WAIT_MINUTES = 180;
export { LOCK_BRANCH, LOCK_REF, STALE_LOCK_MINUTES };

const TRAIN = TRAIN_BRANCH;   // a landing train (commands/train.mjs): the only land/ branch land takes
const BRANCH = /^check\/([^/]+)\/([a-z0-9][a-z0-9._-]*)$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const IDENT = { GIT_AUTHOR_NAME: 'omnikom', GIT_AUTHOR_EMAIL: 'omnikom@localhost', GIT_COMMITTER_NAME: 'omnikom', GIT_COMMITTER_EMAIL: 'omnikom@localhost' };

// The charter a <department> names: the basename itself, or a prefix of one that ends at a '-' boundary (platform -> platform-build,
// cli -> cli-and-testing). An exact basename wins over longer names it prefixes. No match, or two or more prefix matches, is Usage.
export function charterOf(dept, departments) {
  if (departments.includes(dept)) return dept;
  const hits = departments.filter(d => d.startsWith(`${dept}-`));
  if (hits.length === 1) return hits[0];
  if (hits.length === 0) throw new Usage(`'${dept}' is not a department (charters in docs/departments/: ${departments.join(', ') || 'none found'})`);
  throw new Usage(`'${dept}' matches more than one charter (${hits.join(', ')}); use a longer name`);
}

// the basenames of the charters in docs/departments/, except README and TEMPLATE
export function departmentsOf(repo) {
  const dir = join(repo, 'docs', 'departments');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.md') && !['README.md', 'TEMPLATE.md'].includes(f)).map(f => f.slice(0, -3)).sort();
}

// the sha git ls-remote printed for exactly that ref ('' when it printed none)
const refOf = (out, ref) => { for (const l of String(out).split('\n')) { const [sha, name] = l.trim().split(/\s+/); if (name === ref) return sha; } return ''; };
const firstLine = s => String(s || '').split('\n')[0].slice(0, 200);
const iso = secs => new Date(secs * 1000).toISOString();

// ------------------------------------------------------------------------------------------------ the land lock
const leaseDelete = (git, remote, lockSha) => git.run(['push', `--force-with-lease=${LOCK_REF}:${lockSha}`, remote, `:${LOCK_REF}`], { timeout: 180000 });

// who holds the lock the remote has now: { sha, holder, branch, landSha, since, minutes } (sha '' when there is none; landSha is the commit its land is for)
function readLock(ctx, git, remote) {
  const ls = git.run(['ls-remote', remote, LOCK_REF], { timeout: 180000 });
  if (!ls.ok) throw new Blocked(`could not read the land lock on ${remote}: ${firstLine(ls.err || `exit ${ls.status}`)}`, 'check the network and the remote');
  const sha = refOf(ls.out, LOCK_REF);
  if (!SHA.test(sha || '')) return { sha: '' };
  const fe = git.run(['fetch', remote, LOCK_REF], { timeout: 180000 });
  const info = fe.ok ? git.run(['log', '-1', '--format=%ct%n%B', sha]) : { ok: false };
  if (!info.ok) throw new Blocked(`the land lock ${sha} on ${remote} could not be read (${firstLine(fe.err)})`, 'check the network and the remote');
  const [ct, ...msg] = info.out.split('\n');
  const m = /^land-lock: (\S+) (\S+) by (.+) at (\S+)\s*$/.exec(msg.join('\n').trim());
  const since = Number(ct);
  return { sha, holder: m ? m[3] : 'an unknown holder', branch: m ? m[1] : 'an unknown branch', landSha: m ? m[2] : '', since, seconds: ctx.now() - since, minutes: Math.floor((ctx.now() - since) / 60) };
}

// Take the lock, or say who has it. -> { sha } (ours), or { held: { sha, holder, branch, since (iso), minutes } } (somebody else's, not stale)
async function takeLock(ctx, git, remote, { branch, sha, department }, lines) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const empty = git.run(['hash-object', '-t', 'tree', '-w', '--stdin'], { input: '' });
    if (!empty.ok) throw new Blocked(`could not build the land lock: ${firstLine(empty.err)}`, 'check the repository');
    const user = git.run(['config', 'user.name']);
    const message = `land-lock: ${branch} ${sha} by ${department} (${(user.ok && user.out) || 'unknown'}@${(ctx.hostname || hostname)()}) at ${iso(ctx.now())}`;
    const date = `${ctx.now()} +0000`;
    const made = git.run(['commit-tree', empty.out, '-m', message], { extraEnv: { ...IDENT, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
    if (!made.ok) throw new Blocked(`could not build the land lock: ${firstLine(made.err)}`, 'check the repository');
    // a push that failed is followed by a read of the lock; a read that fails on the network throws, and then the push is tried again
    const { push, held } = await withNetworkRetry(ctx, () => {
      const p = git.run(['push', remote, `${made.out}:${LOCK_REF}`], { timeout: 180000 });
      return p.ok ? { push: p } : { push: p, held: readLock(ctx, git, remote) };
    }, READ_WAITS_MS, lines);
    if (push.ok) { lines.push(`land: took the land lock ${made.out}`); return { sha: made.out }; }
    if (!held.sha) throw new Blocked(`could not take the land lock on ${remote}: ${firstLine(push.err || `exit ${push.status}`)}`, 'check the network and the remote');
    const since = iso(held.since);
    if (held.seconds > STALE_LOCK_MINUTES * 60 && attempt === 0) {
      lines.push(`land: breaking a stale land lock held by ${held.holder} since ${since} (${held.minutes} min)`);
      const del = leaseDelete(git, remote, held.sha);
      if (!del.ok) lines.push(`land: the stale lock could not be deleted (${firstLine(del.err)}); somebody else may have broken it first`);
      continue;
    }
    // the lock names this branch AND this commit: an earlier run of this same land took it and died; it is ours
    if (held.branch === branch && held.landSha === sha) {
      lines.push(`land: the land lock is held for this same branch and commit (${held.holder} since ${since}); taking it over`);
      return { sha: held.sha };
    }
    return { held: { sha: held.sha, holder: held.holder, branch: held.branch, since, minutes: held.minutes } };
  }
  throw new Blocked(`could not take the land lock on ${remote} after breaking a stale one`, 'run land again');
}

// A failed delete is tried again (RELEASE_WAITS_MS between the tries, through ctx.sleep) only when git's words say the NETWORK failed
// (seen 2026-11-01 19:14: "Failed to connect to github.com:443 after 21179 ms" left a lock held after a green land). A lease refusal
// (stale info: the ref is not our lock any more) is never tried again: it cannot become true by waiting.
export const RELEASE_WAITS_MS = [10000, 30000];
const LEASE_REFUSED = /stale info|\[rejected\]/i;
const AUTH_FAILED = /authentication|\b40[13]\b|not logged in/i;   // a refused login never becomes true by waiting, even when git adds "unable to access"
const NETWORK_FAILED = /failed to connect|could not resolve|unable to access|connection (timed out|reset|refused|closed)|timed out|timeout|\btls\b|\bssl|\b443\b|\b408\b|network is unreachable|early eof|remote end hung up|dial tcp|i\/o timeout|no such host|\beof\s*$|\b50[234]\b|bad gateway|service unavailable/im;
export const looksLikeNetworkFailure = text => !LEASE_REFUSED.test(String(text)) && !AUTH_FAILED.test(String(text)) && NETWORK_FAILED.test(String(text));

// A read that fails on the network is asked again after each wait of `waits` (through ctx.sleep), one line per retry in `lines`. Only a Blocked
// whose words looksLikeNetworkFailure is tried again; any other failure, and the failure after the last wait, goes up as it is.
export const READ_WAITS_MS = [10000, 30000, 60000];
export async function withNetworkRetry(ctx, fn, waits = READ_WAITS_MS, lines = []) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (!(e instanceof Blocked) || i >= waits.length || !looksLikeNetworkFailure(e.message)) throw e;
      lines.push(`land: network error (${firstLine(e.message)}); trying again in ${waits[i] / 1000} s`);
      await ctx.sleep(waits[i]);
    }
  }
}

// delete OUR lock (a lease on its sha: a lock broken and taken by somebody else is never deleted by us)
async function releaseLock(ctx, git, remote, lockSha) {
  let del, tries = 0;
  for (;;) {
    del = leaseDelete(git, remote, lockSha);
    tries++;
    if (del.ok || tries > RELEASE_WAITS_MS.length || !looksLikeNetworkFailure(del.err || del.out)) break;
    await ctx.sleep(RELEASE_WAITS_MS[tries - 1]);
  }
  if (del.ok) return { line: tries === 1 ? 'land: lock released' : `land: lock released (after ${tries} tries)` };
  return { line: `land: WARNING the land lock was not released${tries === 1 ? '' : ` after ${tries} tries`} (${firstLine(del.err || `exit ${del.status}`)}); if it is still yours, release it by hand: git push --force-with-lease=${LOCK_REF}:${lockSha} ${remote} :${LOCK_REF}` };
}

// ------------------------------------------------------------------------------------------------ the command
export async function land(ctx) {
  const f = ctx.flags;
  if (ctx.positionals.length !== 2) throw new Usage('land takes exactly one branch: land check/<department>/<slug> [--remote <name>] [--wait-minutes <n>] [--lock-wait-minutes <n>]');
  if (f.target !== undefined || f.expect !== undefined) throw new Usage('land takes no --target and no --expect: a verdict that can be told to match a failure is not a gate');
  const branch = ctx.positionals[1];
  if (branch.startsWith('probe/')) throw new Usage(`'${branch}' is a probe branch; probe branches are never landed`);
  const train = TRAIN.test(branch), m = BRANCH.exec(branch);
  if (!train && (!m || m[2].includes('..') || m[2].endsWith('.') || m[2].endsWith('.lock'))) throw new Usage(`'${branch}' is not check/<department>/<slug> or land/train-<stamp> (the slug is lower-case letters, digits, '.', '_' and '-', starting with a letter or digit)`);
  const departments = departmentsOf(ctx.repo);
  const charter = train ? 'train' : charterOf(m[1], departments);
  const remote = f.remote === undefined ? DEFAULT_REMOTE : String(f.remote);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote)) throw new Usage(`--remote '${remote}' is not a remote name`);
  let waitMinutes = DEFAULT_WAIT_MINUTES;
  if (f['wait-minutes'] !== undefined) {
    waitMinutes = Number(f['wait-minutes']);
    if (!(waitMinutes > 0) || waitMinutes > 600) throw new Usage('--wait-minutes must be a number between 0 and 600');
  }
  let lockWaitMinutes = DEFAULT_LOCK_WAIT_MINUTES;
  if (f['lock-wait-minutes'] !== undefined) {
    lockWaitMinutes = String(f['lock-wait-minutes']).trim() === '' ? NaN : Number(f['lock-wait-minutes']);   // Number('') is 0: an empty value is not "refuse at once"
    if (!(lockWaitMinutes >= 0) || lockWaitMinutes > MAX_LOCK_WAIT_MINUTES) throw new Usage(`--lock-wait-minutes must be a number between 0 and ${MAX_LOCK_WAIT_MINUTES} (0 refuses at once when the lock is held)`);
  }
  const git = makeGit(ctx.repo, ctx.gitSpy);
  if (!git.run(['rev-parse', '--git-dir']).ok) throw new Usage(`${ctx.repo} is not a git repository`);
  const url = git.run(['remote', 'get-url', remote]);
  if (!url.ok) throw new Usage(`no remote named '${remote}' in ${ctx.repo}`);

  // the commit the REMOTE holds for the branch
  const lines = [train ? `land: ${branch} is a landing train; only the ci run of its own commit counts` : `land: department ${m[1]} is the charter ${charter}`];
  const ls = await withNetworkRetry(ctx, () => {
    const r = git.run(['ls-remote', remote, `refs/heads/${branch}`], { timeout: 180000 });
    if (!r.ok) throw new Blocked(`could not read ${remote}: ${firstLine(r.err || `exit ${r.status}`)}`, 'check the network and the remote');
    return r;
  }, READ_WAITS_MS, lines);
  const sha = refOf(ls.out, `refs/heads/${branch}`);
  if (!SHA.test(sha || '')) throw new Usage(`no branch ${branch} on ${remote}; push the commit there first: git push ${remote} <sha>:refs/heads/${branch}`);
  if (!git.run(['cat-file', '-e', `${sha}^{commit}`]).ok) {
    await withNetworkRetry(ctx, () => {
      const fe = git.run(['fetch', remote, branch], { timeout: 600000 });
      if (!fe.ok) throw new Blocked(`could not fetch ${branch} from ${remote}: ${firstLine(fe.err || `exit ${fe.status}`)}`, 'check the network and the remote');
    }, READ_WAITS_MS, lines);
    if (!git.run(['cat-file', '-e', `${sha}^{commit}`]).ok) throw new Blocked(`could not fetch ${branch} from ${remote}: the commit is still missing`, 'check the network and the remote');
  }

  lines.push(`land: ${branch} is ${sha} on ${remote}`);
  // the ci verdict first, WITHOUT the lock: a red, an unknown, a Blocked and an early finish all end here with no lock taken
  const ci = await waitForCi(ctx, git, { branch, department: train ? 'train' : m[1], charter, sha, remote, url: url.out, waitMinutes, lines });
  if (ci.done) return ci.done;
  // the queue: green, so the lock now. A held lock is waited for in line: re-read every POLL_MS (ctx.sleep), the holder printed once and again only when it changes
  const lockWaitMs = lockWaitMinutes * 60000;
  let lock, waitedMs = 0, shown = '';
  for (;;) {
    lock = await takeLock(ctx, git, remote, { branch, sha, department: charter }, lines);
    if (!lock.held) break;
    const h = lock.held;
    if (h.sha !== shown) { shown = h.sha; lines.push(`land: ${h.holder} holds the land lock since ${h.since} (${h.minutes} min) for ${h.branch}`); }
    if (waitedMs >= lockWaitMs) {
      if (waitedMs > 0) lines.push(`land: waited ${Math.round(waitedMs / 6000) / 10} minutes for the land lock; it is still held`);
      return result(false, 'LAND-LOCKED', { branch, department: charter, sha, remote, state: 'locked', pushed: false, lines, holder: h.holder, lockSince: h.since, lockMinutes: h.minutes });
    }
    await ctx.sleep(POLL_MS);
    waitedMs += POLL_MS;
  }
  let res;
  try {
    res = await landLocked(ctx, git, { branch, sha, remote, data: ci.data, lines });
    if (waitedMs > 0) res.data.lockWaitedMinutes = waitedMs / 60000;
  } catch (e) {
    // every Blocked (or crash) after the lock was taken releases it
    const rel = await releaseLock(ctx, git, remote, lock.sha);
    if (e && typeof e.message === 'string' && rel.line.includes('WARNING')) e.message += ` (${rel.line})`;
    throw e;
  }
  // after the fast-forward and after every refusal: release; a failed release never turns a successful land into a failure
  const rel = await releaseLock(ctx, git, remote, lock.sha);
  res.data.lines.push(rel.line);
  res.data.lockReleased = !rel.line.includes('WARNING');
  if (train && res.ok && res.data.pushed) res.data.lines.push(...trainTail(git, remote, sha, branch));
  return res;
}

// the sha master has on the remote now ('' when it has none): fetched, so the ancestor checks can run here
function readMaster(ctx, git, remote, lines) {
  return withNetworkRetry(ctx, () => {
    const fm = git.run(['fetch', remote, 'master'], { timeout: 600000 });
    if (!fm.ok) throw new Blocked(`could not fetch master from ${remote}: ${firstLine(fm.err || `exit ${fm.status}`)}`, 'check the network and the remote');
    const lm = git.run(['ls-remote', remote, 'refs/heads/master'], { timeout: 180000 });
    if (!lm.ok) throw new Blocked(`could not read master of ${remote}: ${firstLine(lm.err || `exit ${lm.status}`)}`, 'check the network and the remote');
    const master = refOf(lm.out, 'refs/heads/master');
    return SHA.test(master || '') ? master : '';
  }, READ_WAITS_MS, lines);
}

// ------------------------------------------------------------------------------------------------ the local master of this checkout
// the path of the worktree that has the branch checked out, or ''
function worktreeWith(git, ref) {
  const r = git.run(['worktree', 'list', '--porcelain']);
  if (!r.ok) return '';
  let path = '';
  for (const l of r.out.split('\n')) {
    if (l.startsWith('worktree ')) path = l.slice(9).trim();
    else if (l.trim() === `branch ${ref}`) return path;
  }
  return '';
}

// the paths `git status --porcelain -z` calls staged, modified, deleted or untracked; a rename or copy entry is followed by the path it came from
export function dirtyPaths(out) {
  const parts = String(out).split('\0');
  const set = new Set();
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    set.add(e.slice(3));
    if (/[RC]/.test(e.slice(0, 2))) { i++; if (parts[i]) set.add(parts[i]); }
  }
  return set;
}

const notMoved = why => ({ state: 'not-moved', line: `land: the local master of this checkout was not moved: ${why}` });

function tryMoveLocal(git, sha) {
  const lo = git.run(['rev-parse', '--verify', '--quiet', 'refs/heads/master']);
  if (!lo.ok) return { state: 'none', line: 'land: this checkout has no local master; it was not touched' };
  const old = lo.out;
  if (git.run(['merge-base', '--is-ancestor', sha, old]).ok) return { state: 'contains', line: `land: the local master of this checkout contains ${sha}` };
  if (!git.run(['merge-base', '--is-ancestor', old, sha]).ok) return notMoved(`it has commits that ${sha} does not contain`);
  const head = git.run(['symbolic-ref', '-q', 'HEAD']);
  const checkedOutHere = head.ok && head.out === 'refs/heads/master';
  // master checked out in another worktree: that worktree is moved the same way, by git -C <it>, and ITS status decides
  const elsewhere = checkedOutHere ? '' : worktreeWith(git, 'refs/heads/master');
  const at = elsewhere ? ['-C', elsewhere] : [];
  const where = elsewhere ? `in ${elsewhere}` : 'here';
  const diff = git.run(['diff', '--name-only', '-z', '--no-renames', old, sha]);
  const st = git.run([...at, 'status', '--porcelain', '-z', '-uall']);
  if (!diff.ok || !st.ok) return notMoved(`git could not list the changed paths (${firstLine((!diff.ok ? diff.err : st.err) || 'no answer')})`);
  const dirty = dirtyPaths(st.out);
  const blocking = diff.out.split('\0').filter(Boolean).filter(p => dirty.has(p));
  if (blocking.length) return notMoved(`${blocking.length} path${blocking.length === 1 ? '' : 's'} that differ${blocking.length === 1 ? 's' : ''} between it and ${sha} ${blocking.length === 1 ? 'is' : 'are'} staged, modified or untracked ${where}: ${blocking.slice(0, 10).join(', ')}${blocking.length > 10 ? ` (+${blocking.length - 10} more)` : ''}`);
  if (checkedOutHere || elsewhere) {
    const mg = git.run([...at, 'merge', '--ff-only', sha], { timeout: 180000 });
    if (!mg.ok) return notMoved(`git merge --ff-only refused${elsewhere ? ` ${where}` : ''}: ${firstLine(mg.err || mg.out || `exit ${mg.status}`)}`);
  } else {
    const ur = git.run(['update-ref', 'refs/heads/master', sha, old]);
    if (!ur.ok) return notMoved(`git update-ref refused: ${firstLine(ur.err || `exit ${ur.status}`)}`);
  }
  return { state: 'moved', line: elsewhere ? `land: the local master moved ${old}..${sha} in ${elsewhere}, where it is checked out` : `land: the local master of this checkout moved ${old}..${sha}` };
}

// never throws: a local move that cannot be done is a line, not a failure
function moveLocal(git, sha) {
  try { return tryMoveLocal(git, sha); } catch (e) { return notMoved(firstLine(e && e.message)); }
}

// master holds the commit: the local master of this checkout is a courtesy, and it never changes the verdict of a land that landed
function settleLocal(git, sha, data, lines) {
  const lm = moveLocal(git, sha);
  lines.push(lm.line);
  data.localMaster = lm.state;
  return result(true, 'ok', data);
}

// ------------------------------------------------------------------------------------------------ the ci verdict, without the lock
// -> { done: <the result> } when the land ends here (a commit already in master, a master that is not a fast-forward, a red verdict), or
// { data } on green, for landLocked. A Blocked goes up as it is. No lock exists yet, so nothing is released.
async function waitForCi(ctx, git, { branch, department, charter, sha, remote, url, waitMinutes, lines }) {
  // master as it is now, BEFORE the ci wait (someone may just have moved it): a commit already in it is finished here, and a
  // master that is not an ancestor of the commit is refused here instead of after up to an hour of waiting. The check under the lock stays.
  const early = await readMaster(ctx, git, remote, lines);
  const queued = { branch, department, charter, sha, remote, state: 'queued', pushed: false, lines, master: early || null };
  if (early && git.run(['merge-base', '--is-ancestor', sha, early]).ok) {
    lines.push(`land: ${sha} is already in master`);
    return { done: settleLocal(git, sha, { ...queued, state: 'in-master' }, lines) };
  }
  if (early && !git.run(['merge-base', '--is-ancestor', early, sha]).ok) {
    lines.push(`land: REFUSED ${branch}: not a fast-forward: rebase onto master ${early.slice(0, 7)} and push it again`);
    return { done: result(false, 'LAND-REFUSED', queued) };
  }
  const repo = repoOfRemote(ctx, git, remote, url);
  const jobNames = jobNamesAt(git, sha);

  // wait for the ci run
  const waitMs = waitMinutes * 60000;
  let elapsed = 0, noneMs = 0, unknownMs = 0, unknownShown = false, last = '', v;
  for (;;) {
    try {
      v = await ciVerdict(ctx, { repo, sha, jobNames });
      unknownMs = 0; unknownShown = false;
    } catch (e) {
      // gh could not reach GitHub: the verdict is unknown, which is never green. Polling goes on; a Blocked that is not the network ends the land at once.
      if (!(e instanceof Blocked) || !looksLikeNetworkFailure(e.message)) throw e;
      if (!unknownShown) { unknownShown = true; lines.push(`land: ci unknown: ${firstLine(e.message)}`); }
      if (unknownMs >= CI_UNKNOWN_LIMIT_MS) throw new Blocked(`ci for ${sha} stayed unknown for ${unknownMs / 60000} minutes because GitHub could not be reached; the last error: ${firstLine(e.message)}`, 'check the network, then run land again');
      if (elapsed >= waitMs) throw new Blocked(`ci for ${sha} is still unknown after ${waitMinutes} minutes because GitHub could not be reached; the last error: ${firstLine(e.message)}`, 'check the network, then run land again');
      await ctx.sleep(POLL_MS);
      elapsed += POLL_MS;
      unknownMs += POLL_MS;
      continue;
    }
    if (v.state !== last) { last = v.state; lines.push(`land: ci ${v.state}${v.state === 'green' ? '' : `: ${v.lines[0]}`}`); }
    if (v.state === 'green' || v.state === 'red') break;
    if (v.state === 'none' && noneMs > NONE_LIMIT_MS) throw new Blocked(`no ci run for ${sha}; was it pushed?`, `git push ${remote} ${sha}:refs/heads/${branch}, then run land again`);
    if (elapsed >= waitMs) throw new Blocked(`ci for ${sha} is still ${v.state} after ${waitMinutes} minutes: ${v.lines[0]}`, 'run land again when the run has finished');
    await ctx.sleep(POLL_MS);
    elapsed += POLL_MS;
    noneMs = v.state === 'none' ? noneMs + POLL_MS : 0;
  }
  const data = { branch, department, charter, sha, remote, state: v.state, pushed: false, lines };

  // red: refused, nothing pushed
  if (v.state === 'red') {
    lines.push(...v.lines);
    lines.push(`land: REFUSED ${branch}: ci is red on ${sha}; master is not touched`);
    return { done: result(false, 'LAND-REFUSED', data) };
  }
  lines.push(v.lines[0]);
  return { data };
}

// ------------------------------------------------------------------------------------------------ the proven lock (PROVEN-LOCK, owner 2026-12-12 17:08)
// Any agent can write a commit message, so a "PROVEN-CHANGE: <id> <owner> <date>" line in the commits this land brings counts only when
// head-of-operations/proven-changes.tsv (only HEAD writes it, from the owner's word; read here, never written) has a row with that id and date.
// The columns are read from the header line of the file. No PROVEN-CHANGE line: the file is not read. A file that is missing or has no id/date
// column refuses the land (fail closed). -> { ok, lines }
export const PROVEN_CHANGES_FILE = 'E:/Omnikom Platform/head-of-operations/proven-changes.tsv';
export function provenGate(git, { sha, master, tsv, readText }) {
  const lg = git.run(['log', '--format=%B%x00', master ? `${master}..${sha}` : sha], { timeout: 180000 });
  if (!lg.ok) return { ok: false, lines: [`land: REFUSED: the commit messages could not be read for PROVEN-CHANGE lines (${firstLine(lg.err)})`] };
  const changes = provenChanges(lg.out.split('\0'));
  if (!changes.length) return { ok: true, lines: [] };
  let text;
  try { text = (readText || (p => readFileSync(p, 'utf8')))(tsv); } catch (e) { return { ok: false, lines: [`land: REFUSED: the commits carry PROVEN-CHANGE for ${changes.map(c => c.id).join(', ')} and ${tsv} could not be read (${firstLine(e && e.message)})`] }; }
  const rows = String(text).split(/\r?\n/).filter(l => l.trim()).map(l => l.split('\t'));
  const head = rows.shift() || [];
  const ci = head.indexOf('id'), cd = head.indexOf('date');
  if (ci < 0 || cd < 0) return { ok: false, lines: [`land: REFUSED: ${tsv} has no id and date columns in its header line`] };
  const lines = [];
  for (const c of changes) {
    if (!rows.some(r => r[ci] === c.id && r[cd] === c.date)) lines.push(`land: REFUSED: PROVEN-CHANGE ${c.id} ${c.date} has no row in ${tsv}; only HEAD writes that file, from the owner's word`);
  }
  return { ok: lines.length === 0, lines };
}

// the rows of proven/pending/ become rows of PROVEN.json when the commit is the one HEAD of this checkout holds; written, staged, never committed
function provenAfterLand(ctx, git, sha, lines) {
  try {
    const head = git.run(['rev-parse', 'HEAD']);
    if (!head.ok || head.out !== sha) { lines.push('land: proven rows (if any) not written here: this checkout is not at the landed commit; run: node tools/proven-guard.mjs --land ' + sha); return; }
    const r = landPending(ctx.repo, sha, new Date(ctx.now() * 1000).toISOString().slice(0, 10));
    if (r.added.length || r.ticked.length) lines.push(`land: proven rows added ${r.added.join(', ') || 'none'}, ticked ${r.ticked.join(', ') || 'none'}; proven/PROVEN.json and PROVEN.md are staged here: commit them`);
  } catch (e) { lines.push(`land: proven rows NOT written: ${firstLine(e && e.message)}; fix the pending file and run: node tools/proven-guard.mjs --land ${sha}`); }
}

// ------------------------------------------------------------------------------------------------ everything under the lock
// green is known and the lock is ours: master is read again, and it either fast-forwards to the commit or the land is refused, at once.
// The lock is held for these few git calls, never for a ci run.
async function landLocked(ctx, git, { branch, sha, remote, data, lines }) {
  const master = await readMaster(ctx, git, remote, lines);
  const hasMaster = master !== '';
  data.master = hasMaster ? master : null;
  if (hasMaster && git.run(['merge-base', '--is-ancestor', sha, master]).ok) {
    lines.push(`land: ${sha} is already in master`);
    return settleLocal(git, sha, data, lines);
  }
  if (hasMaster && !git.run(['merge-base', '--is-ancestor', master, sha]).ok) {
    lines.push(`land: REFUSED ${branch}: master moved to ${master}: rebase onto it and push again`);
    return result(false, 'LAND-REFUSED', data);
  }
  const pg = provenGate(git, { sha, master, tsv: ctx.env?.OMNIKOM_PROVEN_CHANGES || process.env.OMNIKOM_PROVEN_CHANGES || PROVEN_CHANGES_FILE });
  if (!pg.ok) { lines.push(...pg.lines); return result(false, 'LAND-REFUSED', data); }
  const push = git.run(['push', remote, `${sha}:refs/heads/master`], { timeout: 600000 });
  const said = `${push.err}\n${push.out}`.split('\n').map(l => l.trim()).filter(Boolean).slice(-40);
  lines.push(...said.map(l => `git: ${l}`));
  if (!push.ok) {
    lines.push(`land: the push of ${sha} to master of ${remote} failed (exit ${push.status}); master is not moved`);
    return result(false, 'LAND-PUSH-FAILED', data);
  }
  data.pushed = true;
  lines.push(`land: master is ${sha}`);
  const out = settleLocal(git, sha, data, lines);
  provenAfterLand(ctx, git, sha, lines);
  return out;
}

export function landText(obj, env) {
  const d = obj.data;
  if (obj.error || !d) return redact(`ERROR ${obj.error || obj.code}`, env) + '\n' + (obj.unblock ? redact(`  to unblock: ${obj.unblock}`, env) + '\n' : '');
  return d.lines.map(l => redact(l, env)).join('\n') + '\n';
}
