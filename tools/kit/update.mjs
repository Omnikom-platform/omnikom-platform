// kit update [--ref <40-hex>] [--workspace <ws>] [--rollback] | kit selftest | kit hourly [--register]   (PLAN-slice2 3.14, slice 2a)
// The kit runs from a slot: %USERPROFILE%\.omnikom-kit\bin\<sha>, a git-archive copy of the paths in slot-paths.txt; kit.cmd names the slot.
// A new slot is extracted beside (<sha>.part), proved by its own "cli.mjs selftest", and only then renamed in and named by kit.cmd (tmp + rename).
// The working tree of <ws>\code\main is never touched: only "git fetch backup-gh master" and read-only git calls run there.
//   0 ok (also "held" and "kit current") | 1 selftest FAIL or failed | 2 usage | 3 BLOCKED (no workspace, no network)
// 2a hourly = (1) an e2e-hold younger than 2 h: exit 0, nothing written; (2) update. Lease beat, rotate, dupes and hook health are S14's, in 2b.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync, readdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { listPackFiles } from './lib/pack-list.mjs';
import { scriptMain, Usage, Blocked, Failed, parseFlags } from './lib/kit-errors.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const TASK_NAME = 'omnikom-kit-hourly';
export const HOLD_MS = 2 * 60 * 60 * 1000;
export const KEEP_SLOTS = 3;
const HEX40 = /^[0-9a-f]{40}$/;
const kitDirOf = env => join(env.USERPROFILE || env.HOME || homedir(), '.omnikom-kit');
const readText = p => { try { return readFileSync(p, 'utf8').replace(/^\uFEFF/, '').trim(); } catch { return ''; } };
// KIT2-S15b: does backup-gh itself hold <sha>? A fetch in the workspace clone succeeds for a commit it already has, so ask from an empty scratch repo.
function remoteHas(main, sha) {
  const url = git(main, ['remote', 'get-url', 'backup-gh']).stdout.trim(); if (!url) return false;
  const scratch = join(tmpdir(), 'kit-ref-' + process.pid + '-' + Date.now());
  try { mkdirSync(scratch, { recursive: true }); if (spawnSync('git', ['-C', scratch, 'init', '-q', '--bare'], { timeout: 60000 }).status !== 0) return false; return spawnSync('git', ['-C', scratch, 'fetch', '-q', url, sha], { timeout: 120000 }).status === 0; }
  finally { rmSync(scratch, { recursive: true, force: true }); }
}
const git = (cwd, args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
const tarExe = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';

function writeAtomic(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.tmp'; writeFileSync(tmp, text); renameSync(tmp, path);
}
const kitCmdText = slot => '@node "' + join(slot, 'tools', 'kit', 'cli.mjs') + '" %*\r\n';
function setState(kitDir, lastUpdate) {
  const p = join(kitDir, 'state.json'); let s = {}; try { s = JSON.parse(readFileSync(p, 'utf8')); } catch { s = {}; }
  s.lastUpdate = { at: new Date().toISOString(), ...lastUpdate };
  writeAtomic(p, JSON.stringify(s, null, 2) + '\n');
}

// the slot paths of one sha: the committed list (own file when that sha has none), cut down by KIT_UPDATE_SLOT_PATHS (comma list) which may only remove
function slotPathsFor(main, sha, env) {
  const shown = git(main, ['show', sha + ':tools/kit/slot-paths.txt']);
  const text = shown.status === 0 ? shown.stdout : readFileSync(join(HERE, 'slot-paths.txt'), 'utf8');
  const all = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  if (!env.KIT_UPDATE_SLOT_PATHS) return all;
  const want = env.KIT_UPDATE_SLOT_PATHS.split(',').map(s => s.trim()).filter(Boolean);
  const bad = want.filter(p => !all.includes(p));
  if (bad.length) throw new Usage('KIT_UPDATE_SLOT_PATHS names ' + bad.join(', ') + ', which slot-paths.txt does not list; it can only remove paths');
  return all.filter(p => want.includes(p));
}

function workspaceOf(f, env) {
  if (f.workspace) return resolve(f.workspace);
  let ws = ''; try { ws = JSON.parse(readFileSync(machineFilePath(env), 'utf8')).workspaceDir || ''; } catch { ws = ''; }
  if (!ws) throw new Blocked('update: no workspace (no --workspace and no workspaceDir in the machine file)', 'omnikom kit machine-keys --write --workspace <ws>');
  return resolve(ws);
}

export async function runUpdate(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['ref', 'workspace'], ['rollback']);
  const kitDir = kitDirOf(env), bin = join(kitDir, 'bin');
  if (f.rollback) {
    if (f.ref) throw new Usage('--rollback takes no --ref');
    const prev = readText(join(kitDir, 'previous.txt')), cur = readText(join(kitDir, 'current.txt'));
    if (!HEX40.test(prev) || !existsSync(join(bin, prev))) throw new Failed('rollback: no previous slot');
    if (prev === cur) throw new Failed('rollback: already on the previous slot ' + prev + ' (no older slot; the hold stays)');   // a 2nd rollback would hold the good sha and free the bad one
    writeAtomic(join(kitDir, 'hold.txt'), cur + '\n');
    writeAtomic(join(kitDir, 'kit.cmd'), kitCmdText(join(bin, prev)));
    writeAtomic(join(kitDir, 'current.txt'), prev + '\n');
    setState(kitDir, { result: 'ROLLBACK', sha: cur });
    say('kit rolled back to ' + prev + '; held ' + cur);
    return 0;
  }
  if (f.ref !== undefined && !HEX40.test(f.ref)) throw new Usage('--ref needs the 40-hex commit sha (resolve a branch with git rev-parse first)');
  const ws = workspaceOf(f, env), main = join(ws, 'code', 'main');
  if (!existsSync(join(main, '.git'))) throw new Blocked('update: ' + main + ' is not a clone', 'run bootstrap');
  const fe = git(main, ['fetch', 'backup-gh', 'master']);
  if (fe.status !== 0) throw new Blocked('update: git fetch backup-gh master failed: ' + (fe.stderr || '').trim().split(/\r?\n/)[0], 'network; run again');
  let sha = f.ref;
  if (!sha) { const r = git(main, ['rev-parse', 'refs/remotes/backup-gh/master']); sha = r.status === 0 ? r.stdout.trim() : ''; if (!HEX40.test(sha)) throw new Failed('update: backup-gh/master not found'); }
  else if (!remoteHas(main, sha) || (git(main, ['cat-file', '-e', sha + '^{commit}']).status !== 0 && (git(main, ['fetch', 'backup-gh', sha]).status !== 0 || git(main, ['cat-file', '-e', sha + '^{commit}']).status !== 0))) throw new Failed('update: commit ' + sha + ' not on GitHub');
  const slotPaths = slotPathsFor(main, sha, env);   // usage check first: a path outside the list is exit 2 whatever else holds
  const holdFile = join(kitDir, 'hold.txt'), held = readText(holdFile);
  if (held && held === sha) { say('held ' + sha); return 0; }
  if (held && !f.ref) rmSync(holdFile, { force: true });   // master moved past the held sha
  const slot = join(bin, sha), cmdFile = join(kitDir, 'kit.cmd');
  const cur = readText(join(kitDir, 'current.txt'));
  if (existsSync(slot) && cur === sha) {
    if (readText(cmdFile) !== kitCmdText(slot).trim()) writeAtomic(cmdFile, kitCmdText(slot));   // a bootstrap writes kit.cmd to the working tree first
    say('kit current ' + sha); return 0;
  }
  if (!existsSync(slot)) {
    const part = slot + '.part'; rmSync(part, { recursive: true, force: true }); mkdirSync(part, { recursive: true });
    const paths = slotPaths.filter(p => git(main, ['cat-file', '-e', sha + ':' + p]).status === 0);
    const tar = join(tmpdir(), 'kit-slot-' + sha + '-' + process.pid + '.tar');
    const ar = git(main, ['archive', '--format=tar', '-o', tar, sha, '--', ...paths]);
    const ex = ar.status === 0 ? spawnSync(tarExe, ['-x', '-f', tar, '-C', part], { encoding: 'utf8', timeout: 120000 }) : ar;
    rmSync(tar, { force: true });
    if (ex.status !== 0) { rmSync(part, { recursive: true, force: true }); throw new Failed('update: git archive or tar failed: ' + ((ex.stderr || '') + (ex.error ? ex.error.message : '')).trim().split(/\r?\n/)[0]); }
    const st = spawnSync(process.execPath, [join(part, 'tools', 'kit', 'cli.mjs'), 'selftest'], { encoding: 'utf8', timeout: 180000, env });
    const out = (st.stdout || '') + (st.stderr || '');
    if (st.status !== 0 || !/^selftest PASS/m.test(out)) {
      const line = (/^selftest FAIL.*$/m.exec(out) || [])[0] || ('selftest FAIL ' + (out.trim().split(/\r?\n/).find(l => l.trim()) || 'no output (exit ' + st.status + ')'));
      rmSync(part, { recursive: true, force: true });
      setState(kitDir, { result: 'FAIL', sha, line });
      say(line); return 1;
    }
    renameSync(part, slot);
  }
  if (cur && cur !== sha) writeAtomic(join(kitDir, 'previous.txt'), cur + '\n');
  writeAtomic(join(kitDir, 'current.txt'), sha + '\n');
  writeAtomic(cmdFile, kitCmdText(slot));
  setState(kitDir, { result: 'PASS', sha });
  // newest 3 slots stay (and the two the files name)
  const keep = new Set([sha, cur, readText(join(kitDir, 'previous.txt'))]);
  const dirs = readdirSync(bin).filter(n => HEX40.test(n)).map(n => ({ n, t: statSync(join(bin, n)).mtimeMs })).sort((a, b) => b.t - a.t);
  dirs.slice(0, KEEP_SLOTS).forEach(d => keep.add(d.n));
  for (const d of dirs) if (!keep.has(d.n)) rmSync(join(bin, d.n), { recursive: true, force: true });
  say('kit updated ' + (cur || 'none') + ' -> ' + sha);
  return 0;
}

// selftest: runs in a slot (or the working tree): every kit module imports; the pack of the live workspace lists (nothing written)
export async function runSelftest(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  parseFlags(argv, [], []);
  const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };
  const mods = [...readdirSync(HERE).filter(n => n.endsWith('.mjs') && n !== 'cli.mjs' && isFile(join(HERE, n))),
    ...readdirSync(join(HERE, 'lib')).filter(n => n.endsWith('.mjs')).map(n => 'lib/' + n)];   // cli.mjs is the module running this
  for (const m of mods) {
    try { await import(pathToFileURL(join(HERE, m)).href); }
    catch (e) { say('selftest FAIL import ' + m + ': ' + String(e && e.message || e).split(/\r?\n/)[0]); return 1; }
  }
  let ws = ''; try { ws = JSON.parse(readFileSync(machineFilePath(env), 'utf8')).workspaceDir || ''; } catch { ws = ''; }
  if (ws && existsSync(ws)) {
    try { listPackFiles(ws, env.USERPROFILE || env.HOME || homedir()); }
    catch (e) { say('selftest FAIL pack list: ' + String(e && e.message || e).split(/\r?\n/)[0]); return 1; }
  }
  say('selftest PASS');
  return 0;
}

// the task: user task, hourly at :20, no admin. schtasks is the real writer; tests inject deps.task = { query(name) -> action|null, create(name, action) }
export const schtasksCreateArgs = (name, action) => ['/Create', '/TN', name, '/SC', 'HOURLY', '/MO', '1', '/ST', '00:20', '/TR', action, '/F'];
const realTask = {
  query(name) { const r = spawnSync('schtasks', ['/Query', '/TN', name, '/V', '/FO', 'LIST'], { encoding: 'utf8', timeout: 60000 }); if (r.status !== 0) return null; const m = /^Task To Run:\s*(.*)$/mi.exec(r.stdout || ''); return m ? m[1].trim() : ''; },
  create(name, action) { const r = spawnSync('schtasks', schtasksCreateArgs(name, action), { encoding: 'utf8', timeout: 60000 }); if (r.status !== 0) throw new Failed('schtasks /Create failed: ' + ((r.stderr || r.stdout || '').trim().split(/\r?\n/)[0])); },
};

export async function runHourly(argv, env = process.env, say = l => process.stdout.write(l + '\n'), deps = {}) {
  const f = parseFlags(argv, ['workspace'], ['register']);
  const kitDir = kitDirOf(env);
  if (f.register) {
    const task = deps.task || realTask, action = join(kitDir, 'kit.cmd') + ' hourly';
    const have = task.query(TASK_NAME);
    if (have !== null && have !== undefined && have.replace(/"/g, '').trim() === action) { say('task ' + TASK_NAME + ' present'); return 0; }
    task.create(TASK_NAME, '"' + join(kitDir, 'kit.cmd') + '" hourly');
    say('task ' + TASK_NAME + (have === null || have === undefined ? ' installed' : ' replaced'));
    return 0;
  }
  // (1) an e2e-hold younger than 2 h (the sandbox run, 3.6a): exit 0, nothing written under the kit dir
  const holdPath = join(kitDir, 'e2e-hold');
  if (existsSync(holdPath)) {
    // the newer of the written stamp and the file's mtime counts: a fresh file whose text reads as an old date (V8 parses 'run 3' as 2001) still holds
    const stamp = Date.parse(readText(holdPath)), mtime = statSync(holdPath).mtimeMs, at = Number.isNaN(stamp) ? mtime : Math.max(stamp, mtime);
    if (Date.now() - at < HOLD_MS) { say('hourly: e2e-hold, nothing done'); return 0; }
  }
  return runUpdate(f.workspace ? ['--workspace', f.workspace] : [], env, say);   // (2) update
}

await scriptMain(import.meta.url, 'update', runUpdate);
