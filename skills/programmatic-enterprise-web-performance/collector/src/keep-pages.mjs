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
// COLLECT-FIT: a finished PASS job is written as {pewp}/captures/collect/jobs/<key>.json the moment it ends; a re-run reads only the jobs without one.
import crypto from 'node:crypto';
import { pageFitsQuery } from './pin.mjs';
const cityText = (j) => (typeof j.city === 'string' ? j.city : (j.city && j.city.city) || (j.s && j.s.city) || '');
export const jobKey = (j) => crypto.createHash('sha1').update([j.type, (j.s && j.s.query) || '', cityText(j), (j.dir && j.dir.name) || '', (j.s && j.s.device) || ''].join('|')).digest('hex').slice(0, 20);
const keptFile = (dir, j) => path.join(dir, jobKey(j) + '.json');
export function splitKept(dir, jobs) {
  const todo = [], kept = new Map();
  for (const j of jobs) {
    let rec = null;
    if (dir) { try { const o = JSON.parse(fs.readFileSync(keptFile(dir, j), 'utf8')); if (o && o.record && o.record.result === 'PASS' && ((o.record.type !== 'serp' && o.record.type !== 'bing-serp') || pageFitsQuery(o.record).ok)) rec = o.record; /* COLLECT-FIT PIN: a kept serp row is judged again; one that does not fit is read again */ } catch { /* no usable record: the job is read again */ } }
    if (rec) kept.set(j, rec); else todo.push(j);
  }
  return { todo, kept };
}
// the results in the order of the plan: the kept record, else the next result of the read jobs
export function mergeKept(jobs, kept, results) { let i = 0; return jobs.map((j) => (kept.has(j) ? kept.get(j) : results[i++])); }
export function recordingJob(browserJob, dir) {
  if (!dir) return browserJob;
  return async (job) => {
    const rec = await browserJob(job);
    if (rec && rec.result === 'PASS') writeKept(dir, jobKey(job) + '.json', JSON.stringify({ key: jobKey(job), type: job.type, query: (job.s && job.s.query) || null, city: cityText(job), record: rec }));
    return rec;
  };
}
// browserJob wrapper: a Google serp job gets its own dump folder (job.keepDir -> sources.mjs dumpDir); a held wall writes wall.json from the result already in hand
export function keepingJob(browserJob, root) {
  if (!root) return browserJob;
  return async (job) => {
    if (job.type !== 'serp') return browserJob(job);
    const dir = keepJobDir(root, job);
    const rec = await browserJob({ ...job, keepDir: dir });
    if (rec && (rec.result === 'BLOCK' || rec.wall || rec.wallText)) {
      writeKept(dir, 'wall.json', JSON.stringify({ wallKind: rec.wall || null, wallText: rec.wallText || '', url: rec.finalUrl || rec.url || '', exit: job.egress || null }));
    }
    return rec;
  };
}
