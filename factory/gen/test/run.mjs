// Runs every factory/gen/test/*.test.mjs (the website factory's generator tests) with node --test. One CI step runs this file, so a
// test file another builder adds under factory/gen/test is picked up with no further wiring. Exit 0 all pass, 1 a test failed,
// 2 no test file found. Node built-ins only.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(HERE).filter((f) => f.endsWith('.test.mjs')).sort();
if (files.length === 0) { console.error('no *.test.mjs under ' + HERE); process.exit(2); }
console.log('factory/gen tests: ' + files.join(' '));
const r = spawnSync(process.execPath, ['--test', ...files.map((f) => join(HERE, f))], { stdio: 'inherit', timeout: 900000 });
process.exit(r.status === null ? 1 : r.status);
