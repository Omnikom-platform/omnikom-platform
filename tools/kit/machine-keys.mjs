// kit machine-keys --write --workspace <ws>: adds ONLY the missing keys to machine.local.json (workspaceDir, claudeExe, procExe, kitDevice). tmp + rename.
// Runs before setup.ps1, so setup.ps1 never writes its D:/ template. KIT_PROC_BUILD replaces build.cmd (tests).
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { machineFilePath } from '../omnikom-cli/lib/machine.mjs';
import { scriptMain, Usage, Blocked, parseFlags } from './lib/kit-errors.mjs';

const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };

// the first claude.exe on PATH (what "where claude" lists, .exe only), else HOME/.local/bin/claude.exe
function findClaude(env, home) {
  for (const dir of String(env.PATH || env.Path || '').split(delimiter).filter(Boolean)) {
    const p = join(dir, 'claude.exe'); if (isFile(p)) return p;
  }
  const p = join(home, '.local', 'bin', 'claude.exe');
  return isFile(p) ? p : null;
}

function buildProc(env, home, procPath) {
  const custom = env.KIT_PROC_BUILD;
  const cmd = join(home, '.claude', 'tools', 'proc', 'build.cmd');
  let r;
  if (custom) r = spawnSync(/\.m?js$/.test(custom) ? process.execPath : custom, /\.m?js$/.test(custom) ? [custom] : [], { encoding: 'utf8', timeout: 300000, env });
  else {
    if (!isFile(cmd)) throw new Blocked('machine-keys: proc.exe absent and ' + cmd + ' is not there', 'clone the profile (bootstrap step) so ~/.claude/tools/proc exists');
    r = spawnSync('cmd', ['/c', cmd], { encoding: 'utf8', timeout: 300000, env });
  }
  if (r.error || r.status !== 0 || !isFile(procPath)) throw new Blocked('machine-keys: building proc.exe failed (' + (r.error ? r.error.message : 'exit ' + r.status) + ')', 'run ' + cmd + ' by hand and read its output');
}

export async function runMachineKeys(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['workspace'], ['write']);
  if (!f.write || !f.workspace) throw new Usage('machine-keys --write --workspace <ws>');
  const home = homedir(), file = machineFilePath(env);
  let cur = {};
  if (existsSync(file)) {
    try { cur = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Blocked('machine-keys: ' + file + ' is not JSON', 'fix or remove the file'); }
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) throw new Blocked('machine-keys: ' + file + ' is not a JSON object', 'fix or remove the file');
  }
  const add = {};
  if (!cur.workspaceDir) add.workspaceDir = resolve(f.workspace).replace(/\\/g, '/');
  if (!cur.claudeExe) {
    const exe = findClaude(env, home);
    if (!exe) throw new Blocked('machine-keys: no claude.exe on PATH or in ' + join(home, '.local', 'bin'), 'install Claude Code, then run this again');
    add.claudeExe = exe;
  }
  if (!cur.procExe) {
    const p = join(home, '.claude', 'tools', 'proc', 'proc.exe');
    if (!isFile(p)) buildProc(env, home, p);
    add.procExe = p;
  }
  if (!cur.kitDevice) add.kitDevice = (env.COMPUTERNAME || hostname()) + '-' + randomBytes(3).toString('hex');
  const names = Object.keys(add);
  if (names.length === 0) { say('nothing to add'); return 0; }
  mkdirSync(dirname(file), { recursive: true });
  const tmp = file + '.kit-tmp';
  writeFileSync(tmp, JSON.stringify({ ...cur, ...add }, null, 2) + '\n'); renameSync(tmp, file);
  say('added: ' + names.join(', '));
  return 0;
}
await scriptMain(import.meta.url, 'machine-keys', runMachineKeys);
