import { pool } from './pool.mjs';
import { pickChannel, NO_BROWSER_LINE } from './browser-channel.mjs';

// One deadline per browser job and one for stage 2, one log line per attempt, and a stage 2 that ends BLOCKED with the
// last attempt line (JOB7 part 3: stage 2 ran to the caller's 10-minute timeout with no line). Pure: no browser, no network.
export const BROWSER_JOB_MS = 180000;   // 3 min: a job is 2 attempts of one page (3 to 9 s each in the probe), a 6 to 14 s jitter and, walled, one US real-Edge read
export const STAGE2_MS = 540000;        // 9 min: ends before a 10-minute caller timeout, so the caller reads this line and not a kill
// What clears a robot wall here: the US real-Edge reader (us-browser-reader.mjs:12, scripts/lib-wall-io.mjs:2-4).
export const UNBLOCKS_WALL = 'a US exit the robot check lets through (the real-Edge reader already ticks the checkbox, hard-refreshes and restarts the tab; an image-grid or no-checkbox wall is never solved, CLAUDE.md rule 4)';

let last = null, pending = null, stopped = false, ccRunning = 0;   // ccRunning: a cross-cutting job is live, so the finished stage 2's stop no longer holds
export const attemptLine = (lane, n, result) => lane + ', attempt ' + n + ', ' + result;
export const stage2Stopped = () => stopped;

// Same swap rule withSwap had: BLOCK, or an ERROR with status 403, retires the profile and tries once more on a fresh one.
export async function swapAttempts(pidBase, headless, fn, retire) {
  let pid = pidBase, attempt = 0, r, swaps = 0;
  while (attempt < 2) {
    if (stopped && !ccRunning) return { r: r || { result: 'BLOCK', diag: { reason: 'stage 2 deadline passed before this attempt' } }, swaps };
    pending = attemptLine(pid, attempt + 1, 'no result yet');
    r = await fn(pid, headless); attempt++;
    last = attemptLine(pid, attempt, (r && r.result) || 'ERROR'); pending = null;
    console.error('[browser] ' + last);
    const swappable = r.result === 'BLOCK' || (r.result === 'ERROR' && r.status === 403);
    if (!swappable) break;
    if (attempt < 2) { retire(pid, 'caught:' + (r.status || (r.diag && r.diag.reason) || 'block')); pid = pidBase + '-s' + attempt; swaps++; }
  }
  return { r, swaps };
}

const blockRow = (reason) => ({ result: 'BLOCK', status: 'DEADLINE', diag: { reason } });

// One deadline for one cross-cutting browser task (collect.mjs, after stage 3): past jobMs it resolves a blocked row that
// names the last attempt, so capture-collect cannot hang there either.
export async function boundedJob(fn, jobMs = BROWSER_JOB_MS, label = '') {
  let timer; ccRunning++;
  const late = new Promise((res) => { timer = setTimeout(() => res({ deadline: true }), jobMs); });
  try {
    const v = await Promise.race([Promise.resolve().then(fn), late]);
    if (!(v && v.deadline === true && Object.keys(v).length === 1)) return v;
    const line = 'job deadline ' + jobMs / 1000 + ' s (' + label + ') | last attempt: ' + (last || pending || 'none started');
    console.error('[browser] BLOCKED: ' + line);
    return { blocked: line, status: 'DEADLINE' };
  } finally { clearTimeout(timer); ccRunning--; }
}

// groups: [{ items, worker(item, i), concurrency }], run one after the other. Resolves { results, blocked }.
export async function runStage2({ groups, exists, stageMs = STAGE2_MS, jobMs = BROWSER_JOB_MS }) {
  if (!pickChannel(exists)) { console.error('[browser] BLOCKED: ' + NO_BROWSER_LINE); return { results: groups.map(() => []), blocked: { line: NO_BROWSER_LINE } }; }
  stopped = false; last = null; pending = null;
  const results = groups.map((g) => new Array(g.items.length));
  const timers = [];
  const after = (ms, v) => new Promise((res) => timers.push(setTimeout(() => res(v), ms)));
  const work = (async () => {
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      await pool(g.items, async (it, i) => {
        const v = await Promise.race([Promise.resolve().then(() => g.worker(it, i)), after(jobMs, blockRow('job deadline ' + jobMs / 1000 + ' s' + (it && it.type ? ' (' + it.type + ')' : ''))) ]);
        results[gi][i] = v; return v;
      }, g.concurrency);
    }
    return 'done';
  })();
  work.catch(() => {});
  const won = await Promise.race([work, after(stageMs, 'deadline')]);
  timers.forEach(clearTimeout);
  if (won === 'done') return { results, blocked: null };
  stopped = true;
  results.forEach((arr) => { for (let i = 0; i < arr.length; i++) if (arr[i] === undefined) arr[i] = blockRow('stage 2 deadline ' + stageMs / 1000 + ' s'); });
  const line = 'stage 2 deadline ' + stageMs / 1000 + ' s | last attempt: ' + (last || pending || 'none started');
  console.error('[browser] BLOCKED: ' + line + ' | unblocks: ' + UNBLOCKS_WALL);
  return { results, blocked: { line, unblocks: UNBLOCKS_WALL } };
}
