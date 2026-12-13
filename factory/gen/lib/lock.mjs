// The core lock: sha256 of every file under a core folder, as stored (SEAMS sections 4 and 9).
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function walk(dir, prefix, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix + '/' + e.name;
    if (e.isDirectory()) walk(join(dir, e.name), rel, out);
    else out.push(rel);
  }
}

// hashCore(coreDir) -> {files: {"core/PATH": sha256}} with forward slashes, sorted, bytes as stored.
export function hashCore(coreDir) {
  const rels = [];
  walk(coreDir, 'core', rels);
  rels.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const files = {};
  for (const rel of rels) files[rel] = sha256(readFileSync(join(coreDir, rel.slice('core/'.length))));
  return { files };
}

// The core's version: its VERSION file when it has one, else a short digest of its file hashes.
export function coreVersion(coreDir) {
  const v = join(coreDir, 'VERSION');
  if (existsSync(v)) return readFileSync(v, 'utf8').trim();
  return 'sha-' + sha256(JSON.stringify(hashCore(coreDir).files)).slice(0, 12);
}

// writeLock(genDir, version): writes GEN/CORE.lock.json from the files now under GEN/core.
export function writeLock(genDir, version) {
  const lock = { core: version, files: hashCore(join(genDir, 'core')).files };
  writeFileSync(join(genDir, 'CORE.lock.json'), JSON.stringify(lock, null, 2) + '\n');
  return lock;
}
