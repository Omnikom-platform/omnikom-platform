// kit doctor --workspace <ws>: FAIL kinds (exit 1) and INFO kinds. Last line "doctor: <f> fail, <i> info".
// KIT_DOCTOR_FAKE = a JSON file {versions, ghSignedIn, claudeSignedIn} replaces the tool probes (tests).
import { readFileSync, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { conflictPaths } from './profile-sync.mjs';
import { scriptMain, Usage, parseFlags } from './lib/kit-errors.mjs';
import { machineIdentity } from './lib/git-identity.mjs';

export const MIN = { node: '24.22.1', git: '2.56.1', gh: '2.92.0', gitleaks: '8.30.1', claude: '2.1.341' };
const cmp = (a, b) => { for (let i = 0; i < 3; i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
const ver = s => { const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(s || '')); return m ? [+m[1], +m[2], +m[3]] : null; };
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 30000, ...opts });
const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = p => { try { return statSync(p).isDirectory(); } catch { return false; } };

export async function runDoctor(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['workspace'], []);
  if (!f.workspace) throw new Usage('doctor --workspace <ws>');
  const ws = resolve(f.workspace), home = homedir(), prof = join(home, '.claude');
  const fails = [], infos = [];
  const fail = (k, d) => fails.push(k + (d ? ' ' + d : '')), info = (k, d) => infos.push(k + (d ? ' ' + d : ''));
  let fake = null; if (env.KIT_DOCTOR_FAKE) fake = JSON.parse(readFileSync(env.KIT_DOCTOR_FAKE, 'utf8'));
  let mk = {}; try { mk = JSON.parse(readFileSync(machineFilePath(env), 'utf8')); } catch { mk = {}; }
  // tools
  const probe = { node: () => process.versions.node, git: () => run('git', ['--version']).stdout, gh: () => run('gh', ['--version']).stdout, gitleaks: () => run('gitleaks', ['version']).stdout,
    claude: () => (typeof mk.claudeExe === 'string' && isFile(mk.claudeExe) ? run(mk.claudeExe, ['--version']).stdout : run('claude', ['--version']).stdout) };
  for (const [name, min] of Object.entries(MIN)) {
    const got = ver(fake ? fake.versions[name] : probe[name]());
    if (!got) fail('tool-old', name + ' (absent; needs ' + min + ')');
    else if (cmp(got, ver(min)) < 0) fail('tool-old', name + ' ' + got.join('.') + ' (needs ' + min + ')');
  }
  // profile
  if (!existsSync(join(prof, '.git'))) fail('profile-not-clone', prof);
  else if (run('git', ['-C', prof, 'status', '--porcelain']).stdout.trim() !== '') fail('profile-dirty', prof);
  // memory-lint-drift: the cortex-os hook copy must be a byte copy of this repo's schema (absent copy = no line; S11 adds it)
  const lintCopy = join(prof, 'hooks', 'lib', 'memory-lint.mjs'), lintHome = join(dirname(fileURLToPath(import.meta.url)), 'lib', 'memory-lint.mjs');
  if (isFile(lintCopy) && !readFileSync(lintCopy).equals(readFileSync(lintHome))) fail('memory-lint-drift', lintCopy);
  { const c = conflictPaths(home); if (c.length) fail('profile-conflict', c.join(', ')); }
  if (!existsSync(join(ws, 'code', 'main', '.git'))) fail('main-missing', join(ws, 'code', 'main'));
  for (const key of ['workspaceDir', 'claudeExe', 'procExe', 'kitDevice']) {
    const v = mk[key];
    const ok = typeof v === 'string' && v !== '' && (key === 'kitDevice' || (key === 'workspaceDir' ? isDir(v) : isFile(v)));
    if (!ok) fail('machine-key', key);
  }
  let state = {}; try { state = JSON.parse(readFileSync(join(home, '.omnikom-kit', 'state.json'), 'utf8')); } catch { state = {}; }
  if (!state.packSha256) fail('pack-not-applied');
  // kit self-update (S15): the last update's selftest failed = this machine runs older code than master; a rolled-back sha is held
  if (state.lastUpdate && state.lastUpdate.result === 'FAIL') fail('code-pinned-behind', String(state.lastUpdate.sha || ''));
  if (!existsSync(join(ws, 'head-of-operations', '.claude', 'POSITION.md'))) fail('position-missing');
  // INFO
  try {
    const s = readFileSync(join(prof, 'settings.json'), 'utf8');
    const seen = new Set();
    for (const m of s.matchAll(/[A-Za-z]:[\\/][^"'\s]+?\.(?:mjs|cjs|js|cmd|ps1|sh|py)\b/g)) {
      const p = m[0].replace(/\\\\/g, '\\');
      if (!seen.has(p)) { seen.add(p); if (!existsSync(p)) info('hook-path-missing', p); }
    }
  } catch { /* no settings.json */ }
  try { const h = readFileSync(join(home, '.omnikom-kit', 'hold.txt'), 'utf8').trim(); if (h) info('kit-held', h); } catch { /* no hold */ }
  const ghIn = fake ? fake.ghSignedIn : run('gh', ['auth', 'status'], { env }).status === 0;
  if (!ghIn) info('gh-signed-out');
  const clIn = fake ? fake.claudeSignedIn : (typeof mk.claudeExe === 'string' && isFile(mk.claudeExe) && run(mk.claudeExe, ['auth', 'status'], { env }).status === 0);
  if (!clIn) info('claude-signed-out');
  if (!isDir(join(ws, 'code', 'main', 'apps', 'dashboard', 'node_modules'))) info('node-modules-absent', join(ws, 'code', 'main', 'apps', 'dashboard'));
  // drive-absent: the work Drive folder (KIT_DRIVE_DIR, else the first G:-Z: letter holding "My Drive"; G: when none) is not there
  { const dirs = env.KIT_DRIVE_DIR ? [env.KIT_DRIVE_DIR] : 'GHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\My Drive');
    if (!dirs.some(isDir)) info('drive-absent', dirs[0]); }
  // WARN: not counted and never the exit code. apply-pack sets the head's name and address; without one a commit here fails
  const warns = [];
  let id = null;
  try { id = machineIdentity(env); } catch { warns.push('git-identity-unread (git could not read its config: run git config --global --get user.name and read its error)'); }
  if (id && (!id.name || !id.email)) warns.push('git-identity-missing (set it: git config --global user.name "<name>"; git config --global user.email "<address>")');
  for (const l of fails) say('FAIL ' + l);
  for (const l of warns) say('WARN ' + l);
  for (const l of infos) say('INFO ' + l);
  say('doctor: ' + fails.length + ' fail, ' + infos.length + ' info');
  return fails.length ? 1 : 0;
}
await scriptMain(import.meta.url, 'doctor', runDoctor);
