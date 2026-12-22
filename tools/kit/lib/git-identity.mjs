// The name and address git commits under on this machine, as pack, apply-pack and doctor see it: the GLOBAL config only.
// Never a repo's .git/config: worktrees share one, and a value set there ends up in commits of all of them. The values are never printed.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Blocked } from './kit-errors.mjs';

const KEYS = { name: 'user.name', email: 'user.email' };
const config = (env, args) => spawnSync('git', ['config', ...args], { cwd: tmpdir(), env, encoding: 'utf8', timeout: 30000 });
// git exits 1 for a key that is not set; a broken file or a timeout is not "not set", or a person's identity would be written over
function read(env, key, ...scope) {
  const r = config(env, [...scope, '--includes', '--get', key]);
  if (r.status !== 0 && r.status !== 1) throw new Blocked('git config ' + scope[0] + ' could not be read (' + key + ')', 'run git config ' + scope[0] + ' --get ' + key + ' and read its error');
  return (r.stdout || '').trim();
}

// { name, email }, '' where none is set
export const globalIdentity = env => ({ name: read(env, KEYS.name, '--global'), email: read(env, KEYS.email, '--global') });
// the same, with what is set for the whole machine (--system) where the global config has none
export function machineIdentity(env) {
  const id = globalIdentity(env);
  for (const k of Object.keys(KEYS)) id[k] = id[k] || read(env, KEYS[k], '--system');
  return id;
}

// writes the pack's identity on a machine that has none; true when something was written. Half an identity is a person's and stays as it is
// (this laptop's other half would make a person who does not exist), unless that half is the pack's own: an apply that was cut off
export function setMissingIdentity(identity, env) {
  const want = Object.keys(KEYS).filter(k => identity && typeof identity[k] === 'string' && identity[k] !== '');
  if (want.length === 0) return false;
  const have = machineIdentity(env);
  if (Object.keys(KEYS).some(k => have[k] && have[k] !== identity[k])) return false;
  const missing = want.filter(k => !have[k]);
  for (const k of missing) if (config(env, ['--global', KEYS[k], identity[k]]).status !== 0) throw new Blocked('git config --global ' + KEYS[k] + ' failed', 'set it by hand, then run again');
  return missing.length > 0;
}

// profile-sync --enable gives a clone a made-up "kit <device>" identity when git has none. Once the machine has a real one, the made-up one goes
// (it would outrank it there). kit@<label>.invalid is the mark: no person has that address
export function dropMadeUpIdentity(clone, env) {
  const file = join(clone, '.git', 'config');
  if (!existsSync(file)) return;
  const name = read(env, KEYS.name, '--file', file), email = read(env, KEYS.email, '--file', file);
  if (!/^kit@[a-z0-9-]+\.invalid$/.test(email)) return;
  const real = machineIdentity(env);
  if (!real.name || !real.email) return;
  for (const key of [/^kit \S/.test(name) && KEYS.name, KEYS.email]) {
    if (key && config(env, ['--file', file, '--unset-all', key]).status !== 0) throw new Blocked('git config --unset-all ' + key + ' failed in ' + clone, 'run it by hand there');
  }
}
