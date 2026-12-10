// probe: run ONE named node test on GitHub's ubuntu runner from a throwaway probe/LABEL branch (LINUX-PROBE, follow-up of CI-DIET-3).
// Every git, gh and gitleaks call goes through the injected io: { git(args, { input, extraEnv }) -> { ok, out, err, status }, gh(args) -> { ok, out, err },
// gitleaks(args) -> { ok, status, out }, sleep(ms), now() (seconds), remote, repo (owner/name) }. The probe commit is built with a temporary GIT_INDEX_FILE and
// commit-tree: the worktree, the real index and every local branch stay as they are. Exit: the job's (0 or 1); 3 = refused, nothing pushed (Blocked); 4 = timeout,
// no run found or GitHub unreachable. The remote branch is deleted in a finally block.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Blocked } from './errors.mjs';
import { STEPS } from './select.mjs';

export const LABEL = /^[a-z0-9-]{1,40}$/;
export const WAIT_S = 900, POLL_S = 20, LOG_LINES = 60;
const IDENT = { GIT_COMMITTER_NAME: 'omnikom', GIT_COMMITTER_EMAIL: 'omnikom@localhost', GIT_AUTHOR_NAME: 'omnikom', GIT_AUTHOR_EMAIL: 'omnikom@localhost' };
const CI = '.github/workflows/ci.yml';
export const PROBE_YML = '.github/workflows/probe.yml';
const first = t => String(t || '').split('\n')[0].trim().slice(0, 200);
const refuse = (why, unblock = '') => new Blocked('probe refused: ' + why, unblock);

// the one place a branch name is made; anything not under probe/ is refused
export function probeBranch(label, root = 'probe') {
  const b = root + '/' + label;
  if (!/^probe\/[A-Za-z0-9-]+$/.test(b)) throw refuse('the branch ' + b + ' is not under probe/');
  return b;
}

export function checkLabel(label) {
  if (typeof label !== 'string' || !LABEL.test(label)) throw refuse('the label must be 1 to 40 characters of a-z, 0-9 and - (got ' + JSON.stringify(label) + ')');
  return label;
}

// command: ['node', PATH, ...ARGS]; isTracked(path) says whether PATH is a file at GIVEN
export function checkCommand(command, isTracked) {
  if (!Array.isArray(command) || command.length < 2) throw refuse('the command is node PATH [ARGS...]');
  if (command.some(a => typeof a !== 'string')) throw refuse('every argument must be a string');
  if (command.some(a => /[\u0000-\u001f\u007f]/.test(a))) throw refuse('an argument holds a control character');
  if (command[0] !== 'node') throw refuse('the command must be node (got ' + command[0] + ')');
  const path = command[1];
  if (path.startsWith('-') || !/\.(mjs|js)$/.test(path)) throw refuse('the first argument must be a path ending .mjs or .js (got ' + path + ')');
  if (!isTracked(path)) throw refuse(path + ' is not a file at the given commit');
  return command;
}

export const probeYmlInTree = lsFiles => String(lsFiles || '').split(/\r?\n/).some(l => l.trim() === PROBE_YML);

// ci.yml with 'probe/**' in branches-ignore: { text, added }, or null when the file has no branches-ignore list
export function withProbeIgnore(ci) {
  const m = /branches-ignore:\s*\[([^\]]*)\]/.exec(ci);
  if (!m) return null;
  if (/probe\/\*\*/.test(m[1])) return { text: ci, added: false };
  return { text: ci.replace(m[0], () => 'branches-ignore: [' + m[1].trim() + ", 'probe/**']"), added: true };
}

// the jobs of a ci.yml: [{ id, steps: [string[]] }], comments dropped
export function jobsOf(ci) {
  const lines = String(ci).replace(/\r/g, '').split('\n'), jobs = [];
  let at = lines.findIndex(l => /^jobs:\s*$/.test(l)), job = null, step = null, inSteps = false;
  if (at < 0) return jobs;
  for (const l of lines.slice(at + 1)) {
    if (/^\S/.test(l)) break;
    const h = /^  ([A-Za-z0-9_-]+):\s*$/.exec(l);
    if (h) { job = { id: h[1], steps: [] }; jobs.push(job); step = null; inSteps = false; continue; }
    if (!job) continue;
    if (/^    steps:\s*$/.test(l)) { inSteps = true; continue; }
    if (!inSteps) continue;
    if (/^      - /.test(l)) { step = [l]; job.steps.push(step); continue; }
    if (step && l.trim() && !/^\s*#/.test(l)) step.push(l);
  }
  return jobs;
}

// the steps of probe.yml's job: GIVEN's checkout, setup-node and the setup of the ci.yml job whose group runs the file; nodeOnly: the first job's checkout and setup-node, and with 'node-pg' also GIVEN's PostgreSQL 16 step
export function setupSteps(ci, file, nodeOnly) {
  const jobs = jobsOf(ci), isTest = s => s.join('\n').includes('omnikom.mjs test --changed');
  if (nodeOnly) {
    const j = jobs[0], pick = j && j.steps.filter(s => /uses: actions\/(checkout|setup-node)@/.test(s.join('\n')));
    if (!pick || pick.length < 2) throw refuse('ci.yml at the given commit has no checkout and setup-node step to copy');
    if (nodeOnly === 'node-pg') {
      const pg = jobs.flatMap(j => j.steps).find(s => /^\s*- name: PostgreSQL 16 binaries on PATH/.test(s[0]));
      if (!pg) throw refuse('ci.yml at the given commit has no "PostgreSQL 16 binaries on PATH" step to copy', 'give --setup node-only');
      return [...pick, pg];
    }
    return pick;
  }
  // an older ci.yml runs the file itself ("run: node FILE ..."): that job's setup, without its node steps
  const esc = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), runsFile = s => new RegExp('run:\\s*node ' + esc + '(\\s|$)').test(s.join('\n'));
  const direct = jobs.find(j => j.steps.some(runsFile));
  if (direct) return direct.steps.filter(s => !/run:\s*node /.test(s.join('\n')));
  const step = STEPS.find(s => s.script === file);
  if (!step || !step.group) throw refuse(file + ' is run by no step of lib/select.mjs, so its setup is unknown', 'give --setup node-only');
  const job = jobs.find(j => j.steps.some(s => s.join('\n').includes('--group ' + step.group + '\n') || s.join('\n').endsWith('--group ' + step.group)));
  if (!job) throw refuse('no job of ci.yml at the given commit runs the group ' + step.group, 'give --setup node-only');
  return job.steps.filter(s => !isTest(s));
}

export const LAUNCHER = [
  '// the probe launcher: starts node with the argument list of args.json; no shell, no argument is ever in a command line of the workflow',
  "import { readFileSync } from 'node:fs';",
  "import { spawnSync } from 'node:child_process';",
  "const args = JSON.parse(readFileSync(new URL('./args.json', import.meta.url), 'utf8'));",
  "const r = spawnSync(process.execPath, args, { stdio: 'inherit' });",
  'const code = r.status === null ? 1 : r.status;',
  "console.log('PROBE-EXIT=' + code);",
  'process.exit(code);', ''].join('\n');

export const RUNS_ON = /^ubuntu-[0-9]{2}\.[0-9]{2}$|^ubuntu-latest$/;
export function checkRunsOn(v = 'ubuntu-latest') {
  if (typeof v !== 'string' || !RUNS_ON.test(v)) throw refuse('--runs-on must be ubuntu-latest or ubuntu-NN.NN (got ' + JSON.stringify(v) + ')');
  return v;
}

export function probeWorkflow(ci, file, command, nodeOnly, runsOn = 'ubuntu-latest') {
  const runLine = 'node .github/probe/run.mjs';
  const steps = setupSteps(ci, file, nodeOnly).map(s => s.join('\n'));
  return [
    '# generated by omnikom probe; lives only on a probe/* branch that is deleted after the run',
    'name: probe', '', 'on:', '  push:', "    branches: ['probe/**']", '',
    'permissions:', '  contents: read', '',
    'jobs:', '  probe:', '    name: probe', '    runs-on: ' + checkRunsOn(runsOn), '    timeout-minutes: 15', '    steps:',
    ...steps, '      - name: Run the command', '        run: ' + runLine, ''].join('\n');
}

function need(r, what) {
  if (!r.ok) throw new Error(what + ': ' + (first(r.err) || 'exit ' + r.status));
  return r.out;
}

// the probe commit: GIVEN's tree plus the files, parent GIVEN; nothing of the worktree, the index or a branch is touched
export function buildCommit(io, given, files, label) {
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-probe-')), env = { ...IDENT, GIT_INDEX_FILE: join(dir, 'index') };
  try {
    need(io.git(['read-tree', given], { extraEnv: env }), 'git read-tree');
    for (const f of files) {
      const blob = need(io.git(['hash-object', '-w', '--stdin'], { input: f.content, extraEnv: env }), 'git hash-object');
      need(io.git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + f.path], { extraEnv: env }), 'git update-index');
    }
    const tree = need(io.git(['write-tree'], { extraEnv: env }), 'git write-tree');
    return need(io.git(['commit-tree', tree, '-p', given, '-m', 'probe ' + label], { extraEnv: env }), 'git commit-tree');
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
}

export function deleteBranch(io, branch) {
  const r = io.git(['push', io.remote, '--delete', 'refs/heads/' + branch], { timeout: 120000 });
  return { ok: r.ok, status: r.status === null || r.status === undefined ? 1 : r.status, err: first(r.err) };
}

// opts: { from, label, command: [node, PATH, ...ARGS], nodeOnly }; state: an object the caller may read (state.branch once pushed, for a Ctrl-C)
export async function runProbe(io, opts, state = {}) {
  const lines = [], say = l => lines.push(l);
  const label = checkLabel(opts.label), branch = probeBranch(label);
  if (!/^[0-9a-f]{7,40}$/i.test(String(opts.from || ''))) throw refuse('--from must be a commit sha');
  const given = first(io.git(['rev-parse', '--verify', opts.from + '^{commit}']).out);
  if (!/^[0-9a-f]{40}$/.test(given)) throw refuse('the commit ' + opts.from + ' is not in this repository');
  const runsOn = checkRunsOn(opts.runsOn);
  checkCommand(opts.command, p => io.git(['cat-file', '-t', given + ':' + p]).out === 'blob');
  const ci0 = io.git(['show', given + ':' + CI]);
  if (!ci0.ok) throw refuse('no ' + CI + ' at the given commit');
  const ci = ci0.out.replace(/\r/g, '');
  const ign = withProbeIgnore(ci);
  if (!ign) throw refuse('ci.yml at the given commit has no branches-ignore list to add probe/** to');
  const files = [
    { path: PROBE_YML, content: probeWorkflow(ci, opts.command[1], opts.command, opts.nodeOnly || false, runsOn) },
    { path: '.github/probe/run.mjs', content: LAUNCHER },
    { path: '.github/probe/args.json', content: JSON.stringify(opts.command.slice(1)) + '\n' },
  ];
  if (ign.added) { files.push({ path: CI, content: ign.text }); say('NOTE: ci.yml in the probe tree differs from GIVEN by the probe/** ignore line'); }
  const probe = buildCommit(io, given, files, label);
  say('probe: commit ' + probe + ' (parent ' + given + ')');
  // gitleaks, its own step, over every commit the remote does not have
  io.git(['fetch', '--quiet', io.remote, '+refs/heads/master:refs/remotes/' + io.remote + '/master']);
  const rm = io.git(['merge-base', probe, 'refs/remotes/' + io.remote + '/master']);
  const range = rm.ok && rm.out ? rm.out.trim() + '..' + probe : null;
  const gl = io.gitleaks(['detect', '--source', '.', '--redact', '--no-banner', ...(range ? ['--log-opts=' + range] : [])]);
  const scanned = /(\d+) commits? scanned/.exec(gl.out || '');
  say('probe: gitleaks exit ' + gl.status + (scanned ? ', ' + scanned[0] : '') + (range ? ' (' + range + ')' : ' (the whole history)'));
  if (!gl.ok) throw Object.assign(refuse('gitleaks exit ' + gl.status + ', nothing pushed'), { lines });
  if (first(io.git(['ls-remote', '--heads', io.remote, 'refs/heads/' + branch]).out)) throw refuse(branch + ' already exists on ' + io.remote + ', nothing pushed');
  let pushed = false, exit = null;
  const stop = msg => { lines.push(msg); return { exit: 4, lines, probe, branch }; };
  try {
    state.branch = branch;
    pushed = true;
    const p = io.git(['push', io.remote, probe + ':refs/heads/' + branch]);
    if (!p.ok) return stop('probe: the push failed: ' + first(p.err));
    say('probe: pushed ' + probe + ' as ' + branch + ' on ' + io.remote);
    const deadline = io.now() + WAIT_S;
    let run = null, fails = 0, why = '';
    for (;;) {
      const r = await io.gh(['run', 'list', '--repo', io.repo, '--branch', branch, '--json', 'databaseId,headSha,status,conclusion,url', '--limit', '20']);
      if (r && r.ok) {
        fails = 0;
        let rows = [];
        try { rows = JSON.parse(r.out || '[]'); } catch { rows = []; }
        run = rows.find(x => x.headSha === probe) || null;
        if (run && run.status === 'completed') break;
      } else { fails++; why = first(r && (r.err || r.out)) || 'gh gave no answer'; if (fails >= 3) return stop('probe: GitHub is unreachable: ' + why); }
      if (io.now() >= deadline) return stop(run ? 'probe: timeout after ' + WAIT_S / 60 + ' minutes, the run is ' + run.status + ' ' + run.url : 'probe: timeout after ' + WAIT_S / 60 + ' minutes, no run found for ' + probe);
      await io.sleep(POLL_S * 1000);
    }
    const lg = await io.gh(['run', 'view', String(run.databaseId), '--repo', io.repo, '--log']);
    const tail = String((lg && lg.out) || '').split('\n').filter(Boolean);
    const seen = /PROBE-EXIT=(\d+)/.exec(tail.join('\n'));
    exit = run.conclusion === 'success' ? 0 : 1;
    say('probe: conclusion ' + run.conclusion);
    say('probe: exit ' + exit + (seen ? ' (the command exited ' + seen[1] + ')' : ''));
    say('--- the last ' + LOG_LINES + ' log lines' + (lg && lg.ok ? '' : ' (not read: ' + first(lg && lg.err) + ')'));
    // the command's own step first: every FAIL line of it (a long run's tail can miss them), then its last lines
    const body0 = tail.filter(l => l.split('\t')[1] === 'Run the command'), body = body0.length ? body0 : tail;
    const text = l => l.split('\t').slice(2).join('\t').replace(/^\uFEFF?\S+Z /, '');
    for (const l of body.filter(l => /^(FAIL|✖)\s/.test(text(l))).slice(0, 40)) say('FAIL line: ' + text(l));
    for (const l of body.slice(-LOG_LINES)) say(l);
    say('probe: run ' + run.url);
    return { exit, lines, probe, branch };
  } catch (e) {
    return stop('probe: stopped: ' + first(e && e.message || e));
  } finally {
    if (pushed) { const d = deleteBranch(io, branch); lines.push('probe: deleted ' + branch + ' on ' + io.remote + ', exit ' + d.status + (d.ok ? '' : ' (' + d.err + ')')); }
  }
}
