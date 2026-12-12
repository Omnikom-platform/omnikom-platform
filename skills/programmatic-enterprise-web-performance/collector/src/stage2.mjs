import { pool } from './pool.mjs';

// Stage 2 of the collector, the part that needs no browser package: the plan line, the stop, and one outcome line per browser job.
// SECONDS_PER_READ: seconds of one browser read per job type; the plan line sums them. Sources:
//   google: COLLECTOR-STAGE2-C run.log, 8 serp jobs 262-484 s each, every one two reads (first exit, then the swap exit): half = 131-242 s, midpoint 187 s, so 180.
//           STAGE2-D reads Google once on the real Edge with one recovery (no swap); its outcome lines' seconds= measure this constant on each run.
//   bing: COLLECTOR-STAGE2-C run.log, 8 of 8 ok, 23-42 s each, midpoint 33 s.
//   directory: COLLECTOR-STAGE2-B run.log, 21 lane lines in about 25 min (lane timestamps 60 to 180 s apart), about 70 s.
export const SECONDS_PER_READ = { google: 180, bing: 33, directory: 70 };
// A read that never settles ends as a timeout record after this long (the BEFORE run of ENGINE-STEP0 hung forever on one). 900 s = twice the longest measured read (484 s).
export const JOB_TIMEOUT_MS = 900000;
export const ABORT_GRACE_MS = 15000;   // after the cut: how long the aborted read has to close its Edge and profile before the job line prints
export const secondsFor = (job, per = SECONDS_PER_READ) => (job.type === 'bing-serp' ? per.bing : job.type === 'directory' ? per.directory : per.google);

// wallKindOf: which wall held after the recovery ladder. wall = clearWall's word (image-challenge | robot-check | no-checkbox | throttled);
// text = the page text; status = the HTTP status when known. Kinds: image-grid, checkbox (ticked and did not clear), status (429/403/503), sorry, unknown.
export function wallKindOf({ wall = '', text = '', status = null } = {}) {
  if (wall === 'image-challenge') return 'image-grid';
  if (wall === 'throttled' || [429, 403, 503].includes(Number(status))) return 'status';
  if (wall === 'robot-check') return 'checkbox';
  if (/unusual traffic|\/sorry|our systems have detected|not a robot|are you a robot/i.test(String(text))) return 'sorry';
  return 'unknown';
}
// oneLine: page text for a log line: whitespace collapsed, no double quotes, at most n characters.
export const oneLine = (t, n = 160) => String(t == null ? '' : t).replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, n);


export const boundFromEnv = (env = process.env) => { const ms = Number(env.HEAVY_MAX_HOLD_MS); return Number.isFinite(ms) && ms > 0 ? ms / 1000 : null; };
export const expectedSeconds = (jobs, concurrency, per = SECONDS_PER_READ) => Math.ceil(jobs.reduce((n, j) => n + secondsFor(j, per), 0) / Math.max(1, concurrency));

// From the plan alone: serp = Google jobs; duplicates = the same query in the same place read again (exact repeats);
// repeatedQueries = Google jobs minus distinct query texts (one query asked in several cities, which one place-less reader URL reads again).
export function duplicateCounts(search) {
  const g = (search || []).filter((j) => j.type === 'serp');
  const keys = new Set(g.map((j) => [j.s.query, j.s.canonical || j.city || '', j.s.device || ''].join('|')));
  return { serp: g.length, duplicates: g.length - keys.size, repeatedQueries: g.length - new Set(g.map((j) => j.s.query)).size };
}

export function outcomeOf(rec) {
  if (rec && rec.timeout) return 'timeout';
  if (!rec || rec.error || rec.status === 'ERROR') return 'error';
  if (rec.result === 'PASS') return 'ok';
  if (rec.result === 'BLOCK' || rec.status === 429 || rec.status === 403) return 'wall';
  return 'error';
}
const label = (j) => (j.s && j.s.query) || (j.dir && j.dir.name) || j.domain || '';
const cityOf = (j) => (typeof j.city === 'string' ? j.city : (j.city && j.city.city) || '');

// a wall line names its kind and the first 160 characters of the page text (one line): why the wall held
const wallPart = (r) => (outcomeOf(r) !== 'wall' ? '' : ' wall=' + (r.wall || wallKindOf({ text: r.wallText, status: r.status })) + ' text="' + oneLine(r.wallText) + '"' + ' capture=' + (r.wallCapture || 'none'));
// the wall ladder's work on a Google read and the Edge that ran it: cleared=yes|no|- (- = no wall met), clicks, reloads, restarts, edgePid; no part when the read had no Edge
// a wall ladder that threw left no counts, and a read that threw left no result: they print as err, never as undefined (- stays "no wall met")
const seen = (v) => (v === undefined || v === null ? 'err' : v);
const ladderPart = (r) => { if (!r || r.edgePid == null) return ''; const rc = r.recovered; return ' cleared=' + (rc ? (rc.cleared ? 'yes' : 'no') : '-') + ' clicks=' + (rc ? seen(rc.clicks) : '-') + ' reloads=' + (rc ? seen(rc.reloads) : '-') + ' restarts=' + (rc ? seen(rc.restarts) : '-') + ' edgePid=' + r.edgePid; };

// jobs = Google/Bing jobs (pool, concurrency); dirJobs = directories (serial). swap(fn, egress, ctx) is collect.mjs's swap-on-catch.
// log(line) gets lines without the "[collect] " prefix. boundS = seconds left, null = no bound.
export async function runStage2({ jobs, dirJobs = [], concurrency, browserJob, swap, log, boundS = null, secondsPerRead = SECONDS_PER_READ, now = Date.now, jobTimeoutMs = JOB_TIMEOUT_MS, abortGraceMs = ABORT_GRACE_MS, rest = null, exits = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const dup = duplicateCounts(jobs);
  const total = jobs.length + dirJobs.length;
  const T = expectedSeconds(jobs, concurrency, secondsPerRead) + dirJobs.reduce((n, j) => n + secondsFor(j, secondsPerRead), 0);
  log('stage2 plan: jobs ' + total + ', duplicates: ' + dup.duplicates + ', concurrency ' + concurrency + ', expected about ' + T + ' s, bound ' + (boundS == null ? 'none' : Math.round(boundS) + ' s') + ' (repeated queries: ' + dup.repeatedQueries + ')');
  if (boundS != null && T > boundS) {
    const m = 'stage2 cannot fit: expected about ' + T + ' s, bound ' + Math.round(boundS) + ' s';
    log(m);
    throw new Error(m);
  }
  // the exit rest (lib-pace.mjs makeExitRest, in memory): a resting exit gets no read; its job goes to the resting-free exit with the fewest reads, or waits for the first wake
  const lane = [...new Set([...exits, ...jobs.map((j) => j.egress), ...dirJobs.map((j) => j.egress)])];
  const busy = new Map();
  const pick = async (pref) => {
    if (!rest) return pref;
    for (;;) {
      if (!rest.resting(pref)) return pref;
      const free = lane.filter((x) => !rest.resting(x)).sort((a, b) => (busy.get(a) || 0) - (busy.get(b) || 0));
      if (free.length) return free[0];
      const wake = rest.nextWake(lane);
      await sleep(Math.max(0, (wake == null ? 0 : wake - now())));
    }
  };
  const run = async (j, call) => {
    const t = now();
    let rec, thrown = null;
    try { rec = await call(); } catch (e) { thrown = e; }
    const r = thrown ? { error: String(thrown.message || thrown).slice(0, 120), status: 'ERROR' } : rec;
    const used = (r && (r.swapExit || r.usedExit)) || j.egress;
    let held = '';
    if (rest) {
      if (outcomeOf(r) === 'wall') held = ' BLOCKED: WALL_HELD ' + used + ' rest=' + rest.hold(used) + 'm';
      else if (outcomeOf(r) === 'ok') rest.clean(used);
    }
    log('job ' + j.type + ' "' + label(j) + '" city=' + cityOf(j) + ' exit=' + used + ' outcome=' + outcomeOf(r) + ' seconds=' + ((now() - t) / 1000).toFixed(1) + ' result=' + seen(r && r.result) + ' swapped=' + Boolean(r && r.swapped) + wallPart(r) + ladderPart(r) + held);
    if (thrown) throw thrown;
    return rec;
  };
  // one Google read per exit at a time: a second read on the same exit waits for the first to end (different exits run side by side)
  const tails = new Map();
  const onExit = (e, fn) => { const next = (tails.get(e) || Promise.resolve()).then(() => fn()); tails.set(e, next.catch(() => {})); return next; };
  const read = (j, e) => {
    const go = (e) => {
      busy.set(e, (busy.get(e) || 0) + 1);
      log('read ' + j.type + ' "' + label(j) + '" city=' + cityOf(j) + ' egress=' + e);
      // the timeout sits here, inside the exit's queue, so a hung read frees its exit for the next job; result TIMEOUT is not ERROR, so the swap does not read it again on another exit
      // the timer also tells the read to stop (an abort signal down to withEdge): its Edge and profile are closed before the job line prints, within abortGraceMs
      let timer, graceTimer, cutting = false;
      const ac = new AbortController();
      const jobP = Promise.resolve().then(() => browserJob({ ...j, egress: e, signal: ac.signal })).then((rec) => ({ rec }), (err) => ({ err }));
      const cut = new Promise((res) => {
        timer = setTimeout(async () => {
          cutting = true; ac.abort();
          await Promise.race([jobP, new Promise((g) => { graceTimer = setTimeout(g, abortGraceMs); })]);
          res({ result: 'TIMEOUT', timeout: true, error: 'timed out after ' + Math.round(jobTimeoutMs / 1000) + ' s' });
        }, jobTimeoutMs);
      });
      const job = jobP.then((o) => (cutting ? new Promise(() => {}) : o.err ? Promise.reject(o.err) : o.rec));   // after the cut the read's own end (the abort) is not its result
      return Promise.race([job, cut])
        .then((rec) => (rec && typeof rec === 'object' ? { ...rec, usedExit: e } : rec))
        .finally(() => { clearTimeout(timer); clearTimeout(graceTimer); busy.set(e, busy.get(e) - 1); });
    };
    if (secondsFor(j) !== SECONDS_PER_READ.google) return go(e);
    // the exit may have started to rest while this read waited its turn in the queue: ask again at the turn; a re-handed read runs on its new exit at once
    return onExit(e, async () => { const e2 = await pick(e); return go(e2); });
  };
  const gpool = await pool(jobs, (j) => run(j, () => swap((e) => read(j, e), j.egress, j.type, { swapOnWall: false })), concurrency);
  const dpool = await pool(dirJobs, (j) => run(j, () => read(j, j.egress)), 1);   // directories serial: DataDome/Cloudflare are heat-sensitive
  return { gpool, dpool };
}