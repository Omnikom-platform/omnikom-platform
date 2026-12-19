// Runs the node:test files of the factory's emit, kit and look work with node --test: factory/test/*.test.mjs (emit), every
// factory/kits/<kit>/test/*.test.mjs and factory/looks/test/*.test.mjs. One CI step runs this file ('Factory kit, look and emit tests'
// in tools/omnikom-cli/lib/select.mjs), so a test file added under those folders needs no further wiring. A test that needs a client
// pack (SIGNAL_PACK, CINEMA_PACK) reports SKIPPED without it, never passed. Exit 0 all pass, 1 a test failed, 2 no test file found.
// Node built-ins only.
import { readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FACTORY = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirs = [join(FACTORY, 'test'), join(FACTORY, 'looks', 'test')];
for (const k of readdirSync(join(FACTORY, 'kits'), { withFileTypes: true })) if (k.isDirectory() && existsSync(join(FACTORY, 'kits', k.name, 'test'))) dirs.push(join(FACTORY, 'kits', k.name, 'test'));
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(d, f)));
if (files.length === 0) { console.error('no *.test.mjs under ' + dirs.join(', ')); process.exit(2); }
console.log('factory kit, look and emit tests: ' + files.length + ' files');
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit', timeout: 1500000 });
process.exit(r.status === null ? 1 : r.status);
