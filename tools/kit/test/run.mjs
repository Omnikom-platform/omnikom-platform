// Tests of the kit (new-machine kit, slice 1).   node tools/kit/test/run.mjs [--only T-P1,T-P4]
// Exit 0 = every selected test passed; 1 = a test failed (or a guarded real path); 3 = BLOCKED (a tool the test needs is absent).
// Every test runs in a fresh dir D under os.tmpdir() with USERPROFILE, HOME, LOCALAPPDATA, TEMP, TMP, OMNIKOM_MACHINE_FILE,
// KIT_DRIVE_DIR, KIT_BOOTSTRAP_TEST_PATH pointed into D and CLAUDE_SYNC_SKIP=1. A value equal to the real one stops the run.
// --override NAME=VALUE is the guard test's seam (T-G1).
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { delimiter } from 'node:path';
import { isolation, realPaths, GUARDED, norm } from './lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'cli.mjs');
const REAL = realPaths(process.env);
// T-W3 runs powershell.exe with .cmd stubs, T-W4 runs the C6 block under powershell.exe; T-D1's doctor reads hook paths of the drive-letter form only (CI's Linux runner: T-W3 got [], T-D1 no hook-path-missing line)
const WINDOWS_ONLY = new Set(['T-G1', 'T-A0', 'T-H1', 'T-W3', 'T-W4', 'T-W6', 'T-D1']);
// a test may also carry windowsOnly: true itself (a later step never edits this set)
const winOnly = t => WINDOWS_ONLY.has(t.id) || t.windowsOnly === true;

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const overrides = {};
args.forEach((a, i) => { if (a === '--override') { const [k, ...v] = args[i + 1].split('='); overrides[k] = v.join('='); } });

// every test/*.test.mjs in name order: a slice adds its own file and never edits this list
const all = [];
for (const f of readdirSync(HERE).filter(n => n.endsWith('.test.mjs')).sort()) all.push(...(await import('./' + f)).tests);
const picked = all.filter(t => !only || only.includes(t.id));
if (only) for (const id of only) if (!all.some(t => t.id === id)) { console.error('usage: unknown test ' + id); process.exit(2); }

// the guard: no value a test will use may equal the real one (checked once, before any test)
const guard = env => { for (const name of GUARDED) if (norm(env[name]) !== null && norm(env[name]) === norm(REAL[name])) { console.error('FAIL real path ' + name + ': ' + env[name]); process.exit(1); } };
guard(isolation(join(tmpdir(), 'kit-guard-probe'), overrides));

const has = tool => { const r = spawnSync(tool, ['--version'], { encoding: 'utf8', timeout: 20000 }); return !r.error; };
// gitleaks: never a second download step in the workflows (tools.json pins the one copy, the guards count 4). Missing on PATH -> the repo's own pinned,
// sha256-checked `tools ensure --only gitleaks` puts it in <repo>/.tools/bin, which then leads PATH for this run and every child (pack, guard).
const BIN = join(HERE, '..', '..', '..', '.tools', 'bin');
const needsGitleaks = picked.some(t => !(winOnly(t) && process.platform !== 'win32') && (t.needs || []).includes('gitleaks'));
if (needsGitleaks && spawnSync('gitleaks', ['--version'], { encoding: 'utf8', timeout: 20000 }).error) {
  const r = spawnSync(process.execPath, [join(HERE, '..', '..', 'omnikom-cli', 'omnikom.mjs'), 'tools', 'ensure', '--only', 'gitleaks'], { encoding: 'utf8', timeout: 300000, cwd: join(HERE, '..', '..', '..') });
  if (r.status !== 0) console.error('tools ensure gitleaks, exit ' + r.status + ': ' + String(r.stdout || r.stderr || r.error || '').slice(0, 900));   // the reason was lost in CI 51174604997
  process.env.PATH = BIN + delimiter + (process.env.PATH || '');
}
for (const need of ['git', 'gitleaks']) {
  if (picked.some(t => !(winOnly(t) && process.platform !== 'win32') && (t.needs || []).includes(need)) && !has(need)) {
    console.error('BLOCKED ' + need + ' not on PATH; unblocks: install ' + need + (need === 'gitleaks' ? ' 8.30.1' : '') + ' and put it on PATH');
    process.exit(3);
  }
}

let pass = 0, fail = 0, skip = 0;
class Skip extends Error {}   // ctx.skip(why): the test could not run here; counted as skipped, never as passed
for (const t of picked) {
  if (winOnly(t) && process.platform !== 'win32') { skip++; console.log('SKIP windows-only ' + t.id); continue; }
  const D = mkdtempSync(join(tmpdir(), 'kit-test-'));
  const env = { ...process.env, ...isolation(D, overrides) };
  const ctx = {
    dir: D, env, real: REAL, runner: join(HERE, 'run.mjs'),
    ok(cond, msg) { if (!cond) throw new Error(msg); },
    skip(why) { throw new Skip(why); },
    eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + ': got ' + JSON.stringify(a).slice(0, 400) + ' want ' + JSON.stringify(b).slice(0, 400)); },
    // kit <args> as a child, HOME = opts.home (inside D), PATH = opts.path first
    kit(a, opts = {}) {
      const home = opts.home || D;
      const e = { ...env, USERPROFILE: home, HOME: home, OMNIKOM_MACHINE_FILE: join(home, '.claude', 'machine.local.json'), GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), ...(opts.env || {}) };
      if (opts.path) e.PATH = opts.path + delimiter + env.PATH;
      const r = spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', env: e, timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
      return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '' };
    },
  };
  try { await t.run(ctx); pass++; console.log('ok   ' + t.id); }
  catch (e) {
    if (e instanceof Skip) { skip++; console.log('SKIP ' + t.id + ': ' + e.message); }
    else { fail++; console.log('FAIL ' + t.id + ': ' + String(e.message).slice(0, 600)); }
  }
  finally { rmSync(D, { recursive: true, force: true, maxRetries: 3 }); }
}
console.log(pass + ' passed, ' + fail + ' failed, ' + skip + ' skipped');
process.exit(fail ? 1 : 0);
