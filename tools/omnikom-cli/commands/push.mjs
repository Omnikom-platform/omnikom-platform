// push [--replace <sha>] [--json]   (PUSH-TOOL, slice 1)
// The reviewer's push of a check/<department>/<slug> branch to backup-gh, in one fixed order; the first red stops it and nothing is pushed:
//   1. the branch is check/<department>/<slug> and its department is one that land accepts (charterOf); nothing is staged (staged changes are refused,
//      unstaged tracked changes are one count line);
//   2. OMNIKOM_TOOLS_DIR set is BLOCKED (exit 3); gitleaks comes only from <repo>/.tools/bin (or the main checkout's, for a worktree) through the .ok check of
//      lib/tools.mjs installState (version, archive sha256, binary sha256); its path and version line are printed, and the version line must be the pinned one;
//      a missing or unusable gitleaks is BLOCKED, never a skip;
//   3. gitleaks protect --staged and 4. gitleaks detect over merge-base(backup-gh/master)..HEAD: each judged by its exit code only;
//   5. the two seeded-fault target checkers (the CLI's checkTargets in process, tools/audit/test/check-mutant-targets.mjs as a child): zero missing, else stop naming
//      them; the lists no checker reads are named on the "target check" line;
//   6. HEAD must contain backup-gh/master (else "rebase first");
//   7. git push backup-gh <branch>; --replace <sha> is --force-with-lease=<branch>:<sha>, never a bare force; a failed push is exit 1 "PUSH FAILED", no CI line;
//   8. the ci run is matched by its head sha (gh run list --commit), a bounded wait (10 s steps); none is "CI: no run yet" with the gh command, exit 0.
// Every child runs through ctx.spawn / ctx.gh by an args array with a timeout, no shell, no pipe. At most 8 lines are printed.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { redact } from '../lib/redact.mjs';
import { loadManifest, toolsDir, platformKey, installState } from '../lib/tools.mjs';
import { charterOf, departmentsOf, DEFAULT_REMOTE } from './land.mjs';
import { checkTargets } from '../test/mutant-targets.mjs';

const BRANCH = /^check\/([^/]+)\/([a-z0-9][a-z0-9._-]*)$/;
const SHA = /^[0-9a-f]{7,40}$/;
export const MAX_LINES = 8, CI_STEP_MS = 10000, CI_STEPS = 9, CHILD_MS = 120000, PUSH_MS = 300000;
const first = t => String(t || '').split('\n').map(s => s.trim()).find(Boolean) || '';
const COVERED = new Set(['tools/omnikom-cli/test/mutate.mjs', 'tools/audit/test/mutants-sec.mjs']);

// the seeded-fault lists (a file that declares MUTANTS or SEC_MUTANTS as an array) anywhere under skills/ and tools/ that neither checker reads
const DECLARES = /^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+(?:SEC_)?MUTANTS[ \t]*=/m;
function unchecked(repo) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let ents = []; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git' && e.name !== '.tools') walk(p, depth + 1); continue; }
      if (!e.isFile() || !e.name.endsWith('.mjs')) continue;
      const rel = relative(repo, p).split('\\').join('/');
      if (COVERED.has(rel)) continue;
      try { if (DECLARES.test(readFileSync(p, 'utf8'))) out.push(rel); } catch { /* unreadable: not a list */ }
    }
  };
  walk(join(repo, 'skills'), 0); walk(join(repo, 'tools'), 0);
  return out.sort();
}

export async function push(ctx) {
  const repo = ctx.repo, lines = [], remote = DEFAULT_REMOTE;
  const replace = ctx.flags.replace;
  if (ctx.positionals.length > 1) throw new Usage('push takes no argument: push [--replace <sha>]');
  if (replace !== undefined && (replace === true || !SHA.test(replace))) throw new Usage('--replace needs the sha the remote branch is expected to hold (7 to 40 hex characters)');
  const refuse = (code, line) => { lines.push(line); return result(false, code, { lines, pushed: false }); };
  const child = (cmd, args, ms = CHILD_MS) => {
    const r = ctx.spawn(cmd, args, { cwd: repo, encoding: 'utf8', timeout: ms, windowsHide: true, maxBuffer: 1 << 26 });
    return { ok: !r.error && r.status === 0, status: r.error ? -1 : r.status, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() };
  };
  const git = (args, ms) => child('git', args, ms);

  if (ctx.env.OMNIKOM_TOOLS_DIR) throw new Blocked('OMNIKOM_TOOLS_DIR is set: gitleaks is taken only from .tools/bin of the repository', 'unset OMNIKOM_TOOLS_DIR');

  // 1
  const b = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!b.ok) return refuse('PUSH-REFUSED', 'REFUSED: the branch is not readable: ' + first(b.err));
  const branch = b.out, m = BRANCH.exec(branch);
  if (!m) return refuse('PUSH-REFUSED', 'REFUSED: ' + branch + ' is not check/<department>/<slug>');
  try { charterOf(m[1], departmentsOf(repo)); } catch (e) { return refuse('PUSH-REFUSED', 'REFUSED: ' + first(e.message)); }
  const staged = git(['diff', '--cached', '--name-only']);
  if (!staged.ok) return refuse('PUSH-REFUSED', 'REFUSED: the index is not readable: ' + first(staged.err));
  if (staged.out) return refuse('PUSH-REFUSED', 'REFUSED: ' + staged.out.split('\n').filter(Boolean).length + ' staged file(s): commit or unstage them first');
  lines.push('branch: ' + branch);
  const unstaged = git(['diff', '--name-only']);
  const nUn = unstaged.ok ? unstaged.out.split('\n').filter(Boolean).length : 0;
  if (nUn) lines.push('unstaged: ' + nUn + ' tracked file(s) changed (not pushed)');

  // 2
  const manifest = loadManifest(ctx), entry = manifest.tools && manifest.tools.gitleaks, platKey = ctx.platform || platformKey();
  if (!entry || !entry.bin || !entry.bin[platKey] || !entry.platforms || !entry.platforms[platKey]) throw new Blocked('tools.json has no gitleaks for this platform', 'omnikom tools ensure --only gitleaks');
  const dirs = [toolsDir(ctx)];
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (common.ok && common.out) dirs.push(join(dirname(common.out), '.tools'));
  let bin = null, why = '';
  for (const d of dirs) {
    const st = installState(d, 'gitleaks', entry, platKey);
    if (st.state === 'present') { bin = st.binPath; break; }
    if (!why || st.state === 'stale') why = st.state === 'stale' ? st.why : 'not installed';
  }
  if (!bin) throw new Blocked('gitleaks from .tools/bin is not usable: ' + why, 'omnikom tools ensure --only gitleaks');
  const ver = child(bin, ['version'], 30000);
  if (!ver.ok) throw new Blocked('gitleaks does not run: ' + (first(ver.err) || 'exit ' + ver.status), 'omnikom tools ensure --only gitleaks');
  if (first(ver.out).replace(/^v/, '') !== entry.version) return refuse('PUSH-REFUSED', 'REFUSED: gitleaks says ' + first(ver.out) + ', tools.json pins ' + entry.version);
  lines.push('gitleaks: ' + bin + ' ' + entry.version);

  const headRead = git(['rev-parse', 'HEAD']);
  if (!headRead.ok || !/^[0-9a-f]{40}$/.test(headRead.out)) return refuse('PUSH-REFUSED', 'REFUSED: HEAD is not readable');
  const sha = headRead.out;

  // 3
  const prot = child(bin, ['protect', '--staged', '--no-banner', '--redact']);
  if (prot.status !== 0) return refuse('PUSH-REFUSED', 'RED: gitleaks protect --staged exit ' + prot.status + ': ' + first(prot.err || prot.out));
  lines.push('gitleaks protect --staged: exit 0');
  // 4
  const fetch = git(['fetch', remote, 'master'], PUSH_MS);
  if (!fetch.ok) return refuse('PUSH-REFUSED', 'REFUSED: git fetch ' + remote + ' master exit ' + fetch.status + ': ' + first(fetch.err));
  const mb = git(['merge-base', remote + '/master', sha]);
  if (!mb.ok || !/^[0-9a-f]{40}/.test(mb.out)) return refuse('PUSH-REFUSED', 'REFUSED: no merge base with ' + remote + '/master');
  const det = child(bin, ['detect', '--no-banner', '--redact', '--log-opts', mb.out + '..' + sha], PUSH_MS);
  if (det.status !== 0) return refuse('PUSH-REFUSED', 'RED: gitleaks detect exit ' + det.status + ' over base ' + mb.out.slice(0, 8) + '..' + sha.slice(0, 8) + ': ' + first(det.err || det.out));
  lines.push('gitleaks detect: exit 0, base ' + mb.out.slice(0, 8) + '..' + sha.slice(0, 8));

  // 5
  const cliSide = (ctx.checkTargets || checkTargets)(join(repo, 'tools', 'omnikom-cli'));
  const audit = child(process.execPath, [join(repo, 'tools', 'audit', 'test', 'check-mutant-targets.mjs')], PUSH_MS);
  if (cliSide.missing.length || audit.status !== 0) {
    const named = [...cliSide.missing.slice(0, 3), ...(audit.status !== 0 ? ['audit: ' + first(audit.out || audit.err)] : [])];
    return refuse('PUSH-REFUSED', 'RED: seeded-fault targets missing (' + cliSide.missing.length + ' CLI' + (audit.status !== 0 ? ', audit checker exit ' + audit.status : '') + '): ' + named.join('; '));
  }
  const loose = unchecked(repo);
  lines.push('target check: ' + COVERED.size + ' lists checked' + (loose.length ? '; NOT CHECKED: ' + loose.join(', ') : ''));

  // 6
  const anc = git(['merge-base', '--is-ancestor', remote + '/master', sha]);
  if (!anc.ok) return refuse('PUSH-REFUSED', 'REFUSED: HEAD is behind ' + remote + '/master: rebase first');
  const head = { out: sha };

  // 7
  const p = git(replace ? ['push', '--force-with-lease=' + branch + ':' + replace, remote, sha + ':refs/heads/' + branch] : ['push', remote, sha + ':refs/heads/' + branch], PUSH_MS);
  if (!p.ok) return refuse('PUSH-FAILED', 'PUSH FAILED: git push exit ' + p.status + ': ' + first(p.err || p.out));
  lines.push('pushed: ' + branch + ' ' + head.out.slice(0, 8) + ' to ' + remote + (replace ? ' (replaced ' + replace.slice(0, 8) + ')' : ''));

  // 8
  const ghArgs = ['run', 'list', '--commit', head.out, '--json', 'databaseId,headSha,status,conclusion,url', '--limit', '20'];
  let hit = null;
  for (let i = 0; i < CI_STEPS && !hit; i++) {
    if (i > 0) await ctx.sleep(CI_STEP_MS);
    const g = await ctx.gh(ghArgs);
    if (!g || !g.ok) continue;
    let rows = []; try { rows = JSON.parse(g.out || '[]'); } catch { rows = []; }
    hit = rows.find(r => r && r.headSha === head.out) || null;
  }
  lines.push(hit ? ('CI: run ' + hit.databaseId + ' ' + hit.status + (hit.conclusion ? ' ' + hit.conclusion : '') + ' ' + (hit.url || '')).trim() : 'CI: no run yet; ask: gh ' + ghArgs.join(' '));
  return result(true, 'ok', { lines, pushed: true, branch, sha: head.out });
}

export const pushText = (o, env) => {
  const d = o.data;
  if (o.code === 'BLOCKED') return redact('BLOCKED: ' + o.error + '\n' + (o.unblock ? '  to unblock: ' + o.unblock + '\n' : ''), env);
  if (!d) return redact('ERROR ' + (o.error || o.code), env) + '\n';
  return d.lines.slice(-MAX_LINES).map(l => redact(l, env)).join('\n') + '\n';
};