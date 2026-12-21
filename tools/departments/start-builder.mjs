// Starts one builder session for a department head: a clean launcher .cmd in a temp folder, its own window kept by proc.exe (proc keep builder-<dept>-<slice>; no procExe in the machine file is BLOCKED), then waits until the
// session is registered and prints one JSON line {name, pid, model, cwd, launcher}. The head sends the task with SendMessage.
//   node tools/departments/start-builder.mjs --dept <slug> --slice <name> [--model fable|opus|sonnet|haiku] [--effort low|medium|high|xhigh|max]
//        [--cwd <dir>] [--dry-run] [--no-session] [--base <sha>] [--branch check/<dept>/<slice>]
// --no-session makes the worktree and opens no window; --base <sha> makes it from that commit (no fetch; the sha must exist); --branch makes it on that
// branch (git worktree add -b) instead of detached. All three keep the path at departments\<dept>\builders\<slice> (exit 2 otherwise).
// The model defaults to the department charter's builder model. Without --cwd the builder starts in its own git worktree,
// <workspace>\departments\<dept>\builders\<slice> (work order 04), made from backup-gh/master when it is not there yet.
// Exit 0 = started (or dry run), 1 = refused or not listed in 90 s, 2 = usage.
import { mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BuilderError, procExe, plan, launcherText, launcherProblems, launchDir, claudeExe, readSessions, listProcesses, treeOf, killProcs, pidAlive, ensureWorktree, BUILDER_BASE } from './builder-lib.mjs';

export const WAIT_MS = 90000;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** The window is kept by proc.exe so it outlives the Claude session that ran this: `proc keep <keep> --window -- cmd.exe /k <launcher>` (the launcher's title line names the window).
 *  proc's exit 2 with "already kept" is a session of that keep name still running; any other failure is BLOCKED. Returns a function (name, path) that opens one window. */
const keepOpener = (keep, spawn, proc) => (name, path) => {
  const r = spawn(proc, ['keep', keep, '--window', '--', 'cmd.exe', '/k', path], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  if (r.status === 0) return;
  const said = String(r.stderr || r.stdout || r.error || '').trim().split('\n')[0] || 'no answer';
  if (r.status === 2 && /already kept/.test(said)) throw new BuilderError(`already running ${name} (proc keep ${keep} refused it); stop it first: proc stop ${keep}`);
  throw new BuilderError(`BLOCKED: proc keep ${keep} did not open the window of ${name}: ${said}`);
};

/** The worktree call: the test seam takes (dir, options); the real ensureWorktree takes (dir, git, options), git left to its default. */
const makeWorktree = (p, deps) => { const o = { base: p.base, branch: p.branch }; return deps.worktree ? deps.worktree(p.cwd, o) : ensureWorktree(p.cwd, undefined, o); };

/** deps: { open(name, path), spawn(cmd, args, opts), wait(ms), now(), waitMs, worktree(dir) } so tests start nothing and make no worktree; without deps.open the window is opened by proc keep through deps.spawn. */
export async function startBuilder(opts, deps = {}) {
  const p = plan(opts);
  if (p.noSession && !opts.dryRun) {   // the worktree door: make the worktree on its branch, start no claude and open no window
    const wt = makeWorktree(p, deps);
    return { noSession: true, name: p.name, cwd: p.cwd, branch: p.branch, base: p.base, made: wt.made };
  }
  const exe = claudeExe();
  const text = launcherText(p, exe);
  const path = join(launchDir(), `${p.name}.cmd`);
  const problems = launcherProblems(text, path);
  if (problems.length) throw new BuilderError(`the launcher is not clean: ${problems.join('; ')}`);
  if (opts.dryRun) return { dryRun: true, name: p.name, model: p.modelId, effort: p.effort, cwd: p.cwd, worktree: p.worktree, launcher: path, text };
  if (p.worktree) makeWorktree(p, deps);
  const s = await launchSession({ name: p.name, path, text, twinHint: ' or pick another slice name', keep: `builder-${p.dept}-${p.slice}` }, deps);
  return { name: p.name, pid: s.pid, model: p.modelId, cwd: p.cwd, launcher: path };
}

/** Writes the launcher, opens it, waits until a session with that name registers; returns its registry entry. Shared with start-all.mjs.
 *  keep: the proc keep name of the window (default session-<name>). deps: { open(name, path), spawn(cmd, args, opts), wait(ms), now(), waitMs, list(), kill(pid) } (list and kill: the cleanup after a timeout). */
export async function launchSession({ name, path, text, twinHint = '', keep = `session-${name}` }, deps = {}) {
  const twin = readSessions().find(s => s.name === name && pidAlive(s.pid));
  if (twin) throw new BuilderError(`a session named ${name} is already running (pid ${twin.pid}); stop it with stop-builder.mjs --pid ${twin.pid}${twinHint}`);
  const open = deps.open || keepOpener(keep, deps.spawn || spawnSync, procExe());   // no proc.exe is BLOCKED before anything is written
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
  const t0 = (deps.now || Date.now)();
  try { open(name, path); } catch (e) { rmSync(path, { force: true }); throw e; }
  const waitMs = deps.waitMs ?? WAIT_MS;
  const wait = deps.wait || sleep;
  for (let waited = 0; waited <= waitMs; waited += 1000) {
    const s = readSessions().find(x => x.name === name && x.startedAt >= t0 - 5000 && pidAlive(x.pid));
    if (s) return s;
    await wait(1000);
  }
  // Not listed in time: do not leave a half-started window behind.
  let note = 'no process found';
  try {
    const procs = (deps.list || listProcesses)();
    const mine = procs.filter(x => x.name.toLowerCase() === 'claude.exe' && x.cmd.includes(`--name ${name}`));
    const victims = mine.flatMap(m => treeOf(m.pid, procs));
    const wrapper = procs.filter(x => x.name.toLowerCase() === 'cmd.exe' && x.cmd.includes(`${name}.cmd`));
    if (victims.length || wrapper.length) { const r = killProcs([...victims, ...wrapper], { list: deps.list, kill: deps.kill }); note = `stopped ${r.stopped.length} process(es)`; }
  } catch (e) { note = `cleanup failed: ${e.message}`; }
  rmSync(path, { force: true });
  throw new BuilderError(`BLOCKED: no session named ${name} was registered within ${waitMs / 1000} s (${note}); the launcher was ${path}`);
}

function parse(argv) {
  const known = new Set(['dept', 'slice', 'model', 'effort', 'cwd', 'dry-run', 'no-session', 'base', 'branch']);
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)$/.exec(argv[i]);
    if (!m || !known.has(m[1])) return { usage: `unknown argument ${argv[i]}` };
    if (m[1] === 'dry-run') { o.dryRun = true; continue; }
    if (m[1] === 'no-session') { o.noSession = true; continue; }
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) return { usage: `--${m[1]} needs a value` };
    o[m[1]] = argv[++i];
  }
  return { opts: o };
}

const isMain = process.argv[1] && (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return process.argv[1].toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (isMain) {
  const { opts, usage } = parse(process.argv.slice(2));
  if (usage) { console.error(`${usage}\nusage: node tools/departments/start-builder.mjs --dept <slug> --slice <name> [--model fable|opus|sonnet|haiku] [--effort low|medium|high|xhigh|max] [--cwd <dir>] [--dry-run] [--no-session] [--base <sha>] [--branch check/<dept>/<slice>]`); process.exitCode = 2; }
  else {
    try {
      const r = await startBuilder(opts);
      if (r.dryRun) console.log(`DRY RUN: nothing written, nothing started\n${r.worktree ? `worktree would be ${r.cwd} (git worktree add --detach, from ${BUILDER_BASE()}, unless it is one already)\n` : ''}launcher would be ${r.launcher}\n${r.text}\n${JSON.stringify({ name: r.name, model: r.model, cwd: r.cwd })}`);
      else console.log(JSON.stringify(r));
    } catch (e) {
      if (!(e instanceof BuilderError)) throw e;
      console.error(`refusing: ${e.message}`);
      process.exitCode = e.exit || 1;
    }
  }
}
