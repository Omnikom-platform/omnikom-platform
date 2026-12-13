// node update-core.mjs --gen GEN_DIR [--core DIR]
// Replaces GEN_DIR/core and GEN_DIR/CORE.lock.json only. It never opens, reads or writes anything under GEN_DIR/client.
import { existsSync, cpSync, rmSync, renameSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeLock, coreVersion } from './lib/lock.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) return null;
    o[argv[i].slice(2)] = argv[i + 1];
  }
  return o;
}
function refuse(msg) { console.error('update-core: ' + msg); process.exit(1); }

const a = args(process.argv.slice(2));
if (!a || !a.gen) { console.error('usage: node update-core.mjs --gen GEN_DIR [--core DIR]'); process.exit(2); }
const gen = resolve(a.gen);
const core = resolve(a.core || join(HERE, 'core'));
if (!existsSync(join(gen, 'build.mjs')) || !existsSync(join(gen, 'CORE.lock.json'))) refuse(gen + ' is not a generator folder (build.mjs or CORE.lock.json missing)');
if (!existsSync(core)) refuse('core folder not found: ' + core);

const next = join(gen, 'core.new');
rmSync(next, { recursive: true, force: true });
cpSync(core, next, { recursive: true });
rmSync(join(gen, 'core'), { recursive: true, force: true });
renameSync(next, join(gen, 'core'));
const lock = writeLock(gen, coreVersion(core));
console.log('core ' + lock.core + ': ' + Object.keys(lock.files).length + ' files');
