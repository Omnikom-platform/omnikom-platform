// Can this generator's pack build? node check.mjs [--css-full]   Exit 0 and one line, or exit 1 and one line per fault (the kit's check-pack).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const stamp = JSON.parse(fs.readFileSync(path.join(HERE, 'generator.json'), 'utf8'));
const r = spawnSync(process.execPath, [path.join(HERE, 'factory', 'kits', stamp.kit, 'check-pack.mjs'), '--pack', path.join(HERE, 'pack'), ...process.argv.slice(2)], { stdio: 'inherit', timeout: 300000 });
process.exit(r.status === null ? 1 : r.status);
