// The taker: the laptop takes queued audit runs with nobody there. A loop around "omnikom seo take --once --target staging", from the tree ONE setting names.
//   node tools/omnikom-cli/taker.mjs --lane <git worktree of the taker> --tree <setting file> --env <key file> [--env <key file>] [--rounds <n>] [--name <word>] [--site <setting file>]
// Setting file (outside the repository): one line, a branch such as check/seo-and-audits/engine-train-3; absent or empty = backup-gh/master. It is read before every round.
// The lane is moved to the newest commit of that branch only between runs. Run folders are git-ignored, so they stay when the lane moves; the lane is never cleaned and never reset.
// The steps left out for now stand in the tree itself (skills/.../schemas/engine-parts.json "betaSteps"): the taker passes on no list of its own.
// One taker per name: a named pipe, which the system frees when this process ends. Two at once = two names, each with its own lane (a second one on the same lane stops too): the name is part of the
// worker, so the database gives each its own run (run_take, skip locked). A resumed run goes on only on the lane that holds its folder. A run left by a taker that was cut is waited for (<setting file>.<name>.run holds its pid).
// --site: a second setting file that names SITES' command; then every run that ended well gets its site before it ends (take-site.mjs). Without it no site is made.
// Exits: 0 the rounds are done, 2 bad usage, 3 another taker is at work.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { hostname, uptime } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PAUSE_MS = 60000, MASTER = 'backup-gh/master';
const RUN_MAX_MS = 7.5 * 3600000;   // seo take stops its own child after 6 hours and the site after one more: an older mark is no run

const git = (lane, ...a) => { const r = spawnSync('git', ['-C', lane, ...a], { encoding: 'utf8', windowsHide: true, timeout: 300000 }); return { ok: r.status === 0, out: String(r.stdout || '').trim(), err: String(r.stderr || (r.error && r.error.message) || '').trim().split(/\r?\n/).pop() }; };

export function treeOf(file) {
  if (!existsSync(file)) return MASTER;
  return readFileSync(file, 'utf8').trim() || MASTER;
}

// the lane at the newest commit of the tree: { ok, sha, note } ; ok false = no run is taken this round
export function moveLane(lane, tree) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(tree)) return { ok: false, note: 'the setting names no branch' };
  let note = '';
  if (tree.startsWith('backup-gh/')) { const f = git(lane, 'fetch', '-q', 'backup-gh', tree.slice(10)); if (!f.ok) note = `could not ask for a newer ${tree} (${f.err}); using the one held`; }
  const want = git(lane, 'rev-parse', '--verify', '-q', tree + '^{commit}');
  if (!want.ok) return { ok: false, note: `the tree ${tree} is not known here` };
  if (git(lane, 'rev-parse', 'HEAD').out !== want.out) { const c = git(lane, 'checkout', '-q', '--detach', want.out); if (!c.ok) return { ok: false, note: `the lane could not move to ${tree}: ${c.err}` }; }
  return { ok: true, sha: want.out, note };
}

// a run started by a taker that was cut is still going
export function runLeft(mark, now = Date.now()) {
  let m; try { m = JSON.parse(readFileSync(mark, 'utf8')); } catch { return false; }
  if (!Number.isInteger(m.pid) || !(now - m.at < RUN_MAX_MS) || m.at < now - uptime() * 1000) return false;
  try { process.kill(m.pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// no name = one taker, the worker name seo take gives itself
export const workerOf = name => (name ? ['--worker', `take-${name}-${hostname()}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80)] : []);
export const markOf = (setting, name) => `${setting}${name ? '.' + name : ''}.run`;
const TAKE_SITE = fileURLToPath(new URL('./take-site.mjs', import.meta.url));
export const takeArgs = (lane, envs, name, site) => [...envs.flatMap(e => [join(lane, 'tools', 'with-env.mjs'), e, '--', process.execPath]), ...(site ? [TAKE_SITE, lane, site] : [join(lane, 'tools', 'omnikom-cli', 'omnikom.mjs')]), 'seo', 'take', '--once', '--target', 'staging', ...workerOf(name)];

const runTake = ({ lane, envs, mark, name, site }) => new Promise(done => {
  const c = spawn(process.execPath, takeArgs(lane, envs, name, site), { cwd: lane, stdio: 'inherit', windowsHide: true, env: { ...process.env, WITH_ENV_TIMEOUT_MIN: '0' } });
  if (c.pid) writeFileSync(mark, JSON.stringify({ pid: c.pid, at: Date.now() }));
  c.on('error', e => done(e.message)); c.on('exit', code => done(code));
});

export async function loop({ lane, setting, envs, name = '', site, rounds = Infinity, take = runTake, pause = ms => new Promise(r => setTimeout(r, ms)), say = console.log }) {
  const mark = markOf(setting, name);
  let last = '';
  const tell = line => { if (line !== last) say(`${new Date().toISOString()} ${line}`); last = line; };
  for (let i = 0; i < rounds; i++) {
    if (i) await pause(PAUSE_MS);
    if (runLeft(mark)) { tell('waiting: a run of an earlier taker is still going'); continue; }
    let m, tree;
    try { tree = treeOf(setting); m = moveLane(lane, tree); } catch (e) { m = { ok: false, note: e.message }; }
    if (!m.ok) { tell('no run taken: ' + m.note); continue; }
    tell(`taking from ${tree} ${m.sha.slice(0, 8)}${m.note ? `; ${m.note}` : ''}`);
    const code = await take({ lane, envs, mark, name, site });
    rmSync(mark, { force: true });
    if (code !== 0) tell(`seo take ended with ${code}`);
  }
}

export const holdOne = name => new Promise((ok, no) => {
  const s = createServer(c => c.destroy());
  s.once('error', e => (e.code === 'EADDRINUSE' ? ok(null) : no(e)));
  s.listen(process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '\0' + name, () => ok(s));
});

const isMain = (() => { try { return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const o = { env: [] }, a = process.argv.slice(2);
  let bad = a.length % 2 === 1;
  for (let i = 0; i + 1 < a.length; i += 2) { if (a[i] === '--env') o.env.push(resolve(a[i + 1])); else if (['--lane', '--tree', '--rounds', '--name', '--site'].includes(a[i])) o[a[i].slice(2)] = a[i + 1]; else bad = true; }
  const missing = [o.lane && join(o.lane, '.git'), ...o.env].filter(p => p && !existsSync(p));
  if (bad || !o.lane || !o.tree || !o.env.length || missing.length || (o.rounds !== undefined && !/^[1-9]\d*$/.test(o.rounds)) || (o.name !== undefined && !/^[a-z0-9]{1,20}$/.test(o.name))) {
    console.error(missing.length ? `not there: ${missing.join(', ')}` : 'usage: node tools/omnikom-cli/taker.mjs --lane <worktree> --tree <setting file> --env <key file> [--env <key file>] [--rounds <n>] [--name <word>] [--site <setting file>]');
    process.exitCode = 2;
  } else {
    const name = o.name || '', lane = resolve(o.lane), pipe = process.env.OMNIKOM_TAKER_NAME || 'omnikom-taker';
    const held = await holdOne(pipe + (name && '-' + name)), own = held && await holdOne(`${pipe}-lane-${createHash('sha256').update(realpathSync(lane).toLowerCase()).digest('hex').slice(0, 16)}`);
    if (!own) { console.error(held ? 'another taker works from this lane: this one stops' : 'another taker is at work on this laptop: this one stops'); if (held) held.close(); process.exitCode = 3; }
    else { await loop({ lane, setting: resolve(o.tree), envs: o.env, name, site: o.site && resolve(o.site), rounds: o.rounds ? Number(o.rounds) : Infinity }); held.close(); own.close(); }
  }
}
