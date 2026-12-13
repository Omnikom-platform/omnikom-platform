// After a change to a template or a style of the kit: node stamp.mjs   writes the two freshness hashes of the kit and the pack into pack/site-measure.json.
// It measures nothing: a change big enough to move which CSS a page needs wants a real measure instead (see GENERATOR.md).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const stamp = JSON.parse(fs.readFileSync(path.join(HERE, 'generator.json'), 'utf8'));
const r = spawnSync(process.execPath, [path.join(HERE, 'factory', 'kits', stamp.kit, 'tools', 'stamp-measure.mjs'), '--pack', path.join(HERE, 'pack')], { stdio: 'inherit', timeout: 300000 });
process.exit(r.status === null ? 1 : r.status);
