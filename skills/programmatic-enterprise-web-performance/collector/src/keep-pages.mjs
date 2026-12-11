// keep-pages.mjs -- PAGE-KEEP: with the switch on, each Google read keeps its page (and a held wall its text) in its own job folder.
// Off by default: no folder, no write. Pure helpers (fs and path only); collect.mjs wires them, the reader writes through writeKept.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
// the real path of p: the deepest folder that exists, read through junctions and symlinks, plus the part not made yet
const realOf = (p) => { let cur = p; const rest = []; while (!fs.existsSync(cur)) { const up = path.dirname(cur); if (up === cur) return p; rest.unshift(path.basename(cur)); cur = up; } return path.join(fs.realpathSync.native(cur), ...rest); };
const inside = (root, p) => { const rel = path.relative(root, p); return !rel.startsWith('..') && !path.isAbsolute(rel); };
const slug = (q) => String(q || 'query').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'query';

// The keep folder: the option, else OMNIFRAME_KEEP_PAGES, else null (off). A folder inside the repo is refused: kept pages hold client search results.
export function keepRootFrom({ keepPagesDir = null, env = process.env, repoRoot = REPO } = {}) {
  let dir = keepPagesDir || env.OMNIFRAME_KEEP_PAGES || null;
  if (!dir) return null;
  dir = path.resolve(dir);
  const root = path.resolve(repoRoot);
  if (inside(root, dir) || inside(realOf(root), realOf(dir))) throw new Error('keep folder is inside the repo (' + dir + '): pages stay outside it');
  return dir;
}
// KEEP/serp-<job index>-<query slug>-<exit>/ : one folder per read, so no read overwrites another
export function keepJobDir(root, job) {
  return path.join(root, 'serp-' + job.keepIndex + '-' + slug(job.s && job.s.query) + '-' + (job.egress || 'x'));
}
// one file at a time: write a temp name, then rename, so no reader sees half a file
export function writeKept(dir, name, text) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.' + name + '.' + process.pid + '.tmp');
  try { fs.writeFileSync(tmp, text, 'utf8'); fs.renameSync(tmp, path.join(dir, name)); }
  catch (e) { fs.rmSync(tmp, { force: true }); throw e; }   // a failed write leaves no temp file behind
}
// browserJob wrapper: a Google serp job gets its own dump folder (job.keepDir -> sources.mjs dumpDir); a held wall writes wall.json from the result already in hand
export function keepingJob(browserJob, root) {
  if (!root) return browserJob;
  return async (job) => {
    if (job.type !== 'serp') return browserJob(job);
    const dir = keepJobDir(root, job);
    const rec = await browserJob({ ...job, keepDir: dir });
    if (rec && (rec.result === 'BLOCK' || rec.wall || rec.wallText)) {
      writeKept(dir, 'wall.json', JSON.stringify({ wallKind: rec.wall || null, wallText: rec.wallText || '', url: 'https://www.google.com/search?q=' + encodeURIComponent(job.s.query), exit: job.egress || null }));
    }
    return rec;
  };
}
