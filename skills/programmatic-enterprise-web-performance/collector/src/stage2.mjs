import { pool } from './pool.mjs';

// Stage 2 of the collector, the part that needs no browser package: the plan line, the stop, and one outcome line per browser job.
// SECONDS_PER_READ: the measured time of one browser read, about 70 s. Source: COLLECTOR-STAGE2-B run.log, 21 lane lines in about 25 min
// (jobs/COLLECTOR-STAGE2-B/run.log, lane timestamps 60 to 180 s apart). The outcome lines' seconds= measure it on each run.
export const SECONDS_PER_READ = 70;

export const boundFromEnv = (env = process.env) => { const ms = Number(env.HEAVY_MAX_HOLD_MS); return Number.isFinite(ms) && ms > 0 ? ms / 1000 : null; };
export const expectedSeconds = (jobs, concurrency, perRead = SECONDS_PER_READ) => Math.ceil(jobs * perRead / Math.max(1, concurrency));

// From the plan alone: serp = Google jobs; duplicates = the same query in the same place read again (exact repeats);
// repeatedQueries = Google jobs minus distinct query texts (one query asked in several cities, which one place-less reader URL reads again).
export function duplicateCounts(search) {
  const g = (search || []).filter((j) => j.type === 'serp');
  const keys = new Set(g.map((j) => [j.s.query, j.s.canonical || j.city || '', j.s.device || ''].join('|')));
  return { serp: g.length, duplicates: g.length - keys.size, repeatedQueries: g.length - new Set(g.map((j) => j.s.query)).size };
}

export function outcomeOf(rec) {
  if (!rec || rec.error || rec.status === 'ERROR') return 'error';
  if (rec.result === 'PASS') return 'ok';
  if (rec.result === 'BLOCK' || rec.status === 429 || rec.status === 403) return 'wall';
  return 'error';
}
const label = (j) => (j.s && j.s.query) || (j.dir && j.dir.name) || j.domain || '';
const cityOf = (j) => (typeof j.city === 'string' ? j.city : (j.city && j.city.city) || '');

// jobs = Google/Bing jobs (pool, concurrency); dirJobs = directories (serial). swap(fn, egress, ctx) is collect.mjs's swap-on-catch.
// log(line) gets lines without the "[collect] " prefix. boundS = seconds left, null = no bound.
export async function runStage2({ jobs, dirJobs = [], concurrency, browserJob, swap, log, boundS = null, secondsPerRead = SECONDS_PER_READ, now = Date.now }) {
  const dup = duplicateCounts(jobs);
  const total = jobs.length + dirJobs.length;
  const T = expectedSeconds(jobs.length, concurrency, secondsPerRead) + dirJobs.length * secondsPerRead;
  log('stage2 plan: jobs ' + total + ', duplicates: ' + dup.duplicates + ', concurrency ' + concurrency + ', expected about ' + T + ' s, bound ' + (boundS == null ? 'none' : Math.round(boundS) + ' s') + ' (repeated queries: ' + dup.repeatedQueries + ')');
  if (boundS != null && T > boundS) {
    const m = 'stage2 cannot fit: expected about ' + T + ' s, bound ' + Math.round(boundS) + ' s';
    log(m);
    throw new Error(m);
  }
  const run = async (j, call) => {
    const t = now();
    let rec, thrown = null;
    try { rec = await call(); } catch (e) { thrown = e; }
    const r = thrown ? { error: String(thrown.message || thrown).slice(0, 120), status: 'ERROR' } : rec;
    log('job ' + j.type + ' "' + label(j) + '" city=' + cityOf(j) + ' exit=' + ((r && r.swapExit) || j.egress) + ' outcome=' + outcomeOf(r) + ' seconds=' + ((now() - t) / 1000).toFixed(1) + ' result=' + (r && r.result) + ' swapped=' + Boolean(r && r.swapped));
    if (thrown) throw thrown;
    return rec;
  };
  const read = (j, e) => { log('read ' + j.type + ' "' + label(j) + '" city=' + cityOf(j) + ' egress=' + e); return browserJob({ ...j, egress: e }); };
  const gpool = await pool(jobs, (j) => run(j, () => swap((e) => read(j, e), j.egress, j.type)), concurrency);
  const dpool = await pool(dirJobs, (j) => run(j, () => read(j, j.egress)), 1);   // directories serial: DataDome/Cloudflare are heat-sensitive
  return { gpool, dpool };
}