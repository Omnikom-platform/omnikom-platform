// CORE.lock.json (SEAMS sections 4 and 9): {"core": "<version>", "files": {"core/build.mjs": "<sha256>", ...}}.
// verifyLock(genRoot) -> [{file, problem}] (empty = the core on disk is the core that was locked).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function walk(dir, base, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

export function verifyLock(genRoot) {
  const lockFile = path.join(genRoot, 'CORE.lock.json');
  if (!fs.existsSync(lockFile)) return [{ file: 'CORE.lock.json', problem: 'missing' }];
  let lock;
  try { lock = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch { return [{ file: 'CORE.lock.json', problem: 'unreadable' }]; }
  if (!lock || typeof lock.files !== 'object' || lock.files === null) return [{ file: 'CORE.lock.json', problem: 'no files list' }];
  const problems = [];
  for (const [f, want] of Object.entries(lock.files)) {
    const p = path.join(genRoot, f);
    if (!fs.existsSync(p)) problems.push({ file: f, problem: 'missing' });
    else if (sha(fs.readFileSync(p)) !== want) problems.push({ file: f, problem: 'changed' });
  }
  for (const f of walk(path.join(genRoot, 'core'), genRoot)) if (!Object.prototype.hasOwnProperty.call(lock.files, f)) problems.push({ file: f, problem: 'not in the lock' });
  return problems;
}

export const lockVersion = (genRoot) => {
  try { return String(JSON.parse(fs.readFileSync(path.join(genRoot, 'CORE.lock.json'), 'utf8')).core || ''); } catch { return ''; }
};
