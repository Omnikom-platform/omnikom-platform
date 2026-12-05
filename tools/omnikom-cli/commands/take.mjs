// seo take [--once] --target staging [--worker <name>] [--json]   the laptop takes queued audit runs (job 5b of the internal client dashboard)
// Beta only: take connects with the staging owner URL (STAGING_DB_URL by name); the production port replaces it with a signed machine call. Any other --target is refused (BLOCKED, exit 3).
// One round: service.run_take(worker) (migration 58) answers the oldest queued run (its id, workspace, slug and frozen position) or null. A run is worked in this order:
// its position goes to {pewp}/position.json, `seo run profile:<slug> --client <slug>` runs as a child, service.run_beat(run, worker) is called every minute while it runs, then
// service.run_end(run, worker, done | failed, error). Exit 0 of the child is done; any other exit is failed with its last stderr line. The steps, documents and waits of the run are
// written by AUDIT's writer (service.run_step, run_document, run_wait), never here. --once takes at most one run and returns; without it the loop polls every 30 seconds until it is stopped.
// UNPROVEN until AUDIT's writer lands: the shape of position.json that the engine reads, and a resumed run (the next take gets it like a queued run; it still runs seo run, not seo resume).
import { mkdirSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Usage, Blocked } from '../lib/errors.mjs';
import { resolveTarget } from '../lib/target.mjs';
import { makeSql, lit, uuidLit } from '../lib/sql.mjs';
import { importRepo } from '../lib/repo.mjs';
import { redact } from '../lib/redact.mjs';
import { result } from '../lib/ctx.mjs';

const OMNIKOM = fileURLToPath(new URL('../omnikom.mjs', import.meta.url));
export const BEAT_MS = 60000, IDLE_MS = 30000, SEO_MINUTES = 360;
const WORKER = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$/;

// pewpOf(slug): the run folder's .pewp (seo.mjs hands it over: the skill folder is its to know)
export async function takeVerb(ctx, pewpOf) {
  const f = ctx.flags;
  if (ctx.positionals.length > 2) throw new Usage(`seo take: unexpected argument '${ctx.positionals[2]}'`);
  for (const k of Object.keys(f)) if (!['once', 'target', 'worker', 'json'].includes(k)) throw new Usage(`seo take takes no --${k}`);
  if (f.target !== 'staging') throw new Blocked('take connects with the staging owner URL (beta only): it runs for --target staging and for no other target', 'run it with --target staging');
  const worker = f.worker === undefined ? `take-${hostname()}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80) : f.worker;
  if (typeof worker !== 'string' || !WORKER.test(worker)) throw new Usage('--worker is 1 to 80 letters, digits and . _ : @ -');
  const sql = makeSql({ url: resolveTarget('staging', ctx.env).dbUrl, spawn: ctx.spawn, env: ctx.env });
  const rounds = f.once ? 1 : Infinity;
  const took = [];
  for (let i = 0; i < rounds; i++) {
    const r = sql.scalar(`service.run_take(${lit(worker)})`);
    if (!r.ok) throw new Blocked(`could not take a run: ${r.message}`, 'check STAGING_DB_URL and that migration 58 is applied on staging');
    if (r.value) took.push(await work(ctx, sql, worker, r.value, pewpOf));
    else if (!f.once) await ctx.sleep(IDLE_MS);
  }
  const text = took.length ? took.map(t => `run ${t.run} (${t.slug}): ${t.state}${t.error ? ` (${t.error})` : ''}`).join('\n') : 'no run is queued';
  return result(!took.some(t => t.state === 'failed'), took.some(t => t.state === 'failed') ? 'TAKE-FAILED' : 'ok', { text, worker, took });
}

async function work(ctx, sql, worker, run, pewpOf) {
  const pewp = pewpOf(run.slug);
  mkdirSync(pewp, { recursive: true });
  writeFileSync(join(pewp, 'position.json'), JSON.stringify(run.position, null, 1) + '\n');
  const beat = () => sql.exec(`select service.run_beat(${uuidLit(run.id)}, ${lit(worker)});`);
  const timer = setInterval(beat, Number(ctx.env.OMNIKOM_TAKE_BEAT_MS) || BEAT_MS);
  timer.unref();
  let code = null, said = '';
  try {
    const runner = ctx.run || (await importRepo('tools/proc-guard/index.mjs')).runLimited;
    const r = await runner(process.execPath, [OMNIKOM, 'seo', 'run', `profile:${run.slug}`, '--client', run.slug], { cwd: ctx.repo, env: { ...ctx.env, OMNIKOM_RUN_ID: run.id, OMNIKOM_RUN_WORKER: worker }, timeout: SEO_MINUTES * 60000 });
    code = typeof r.status === 'number' ? r.status : null;
    said = String(r.stderr || '').split(/\r?\n/).filter(Boolean).pop() || '';
  } catch (e) {
    said = String((e && e.message) || e);
  } finally { clearInterval(timer); }
  const state = code === 0 ? 'done' : 'failed';
  const error = state === 'done' ? null : redact(`seo run ${code === null ? 'did not finish' : `exit ${code}`}${said ? `: ${said}` : ''}`, ctx.env).slice(0, 300);
  const e = sql.scalar(`service.run_end(${uuidLit(run.id)}, ${lit(worker)}, ${lit(state)}, ${lit(error)})`);
  if (!e.ok) throw new Blocked(`could not end run ${run.id}: ${e.message}`, 'the run was failed as stale or is held by another worker');
  const ended = e.value || state;   // the state the database says the run is in: a run that waits for a person is not done
  return { run: run.id, slug: run.slug, state: ended, error: ended === state ? error : null };
}
