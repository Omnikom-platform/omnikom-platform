// writer-db: the run writer (skills/.../lib-run-writer.mjs) against the REAL schema (migrations 56 to 60), real psql, a fresh local cluster of its own.
// It sends every step state through a local sink (the same call text and failure kinds as the staging sink, lib/run-sink.mjs) and reads the rows back.
// TEST rows only. No output line prints a database url. The local guard: the sink refuses any url that is not the fresh local cluster (exit 3, before any psql call).
// Run: node tools/omnikom-cli/test/writer-db.mjs  (starts a cluster: go through heavy.mjs)
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startCluster, sweepClusters, freshDb, cli } from './harness.mjs';
import { makeCheck } from './mutate-run.mjs';
import { guardLocal } from './take-db.mjs';
import * as RS from '../lib/run-sink.mjs';
import { makeSql, pgEnv } from '../lib/sql.mjs';
import { importRepo } from '../lib/repo.mjs';

const clean = s => String(s).replace(/postgres(ql)?:\/\/\S+/g, 'local cluster').slice(0, 300);
const safeEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_DB_URL|_KEY$|SECRET/i.test(k)));

// the local sink: the guard first (exit 3 before any psql call), then the same call text and failure kinds as the staging sink
export function makeLocalSink({ url, port, spawn, env = safeEnv() }) {
  if (!guardLocal(url, port)) {
    throw Object.assign(new Error('writer-db: the sink writes to the fresh local cluster only'), { exit: 3 });
  }
  const sql = makeSql({ url, spawn, env, verbose: true });
  const safe = t => String(t).replace(/postgres(ql)?:\/\/\S+/g, 'local cluster').slice(0, 300);
  let run = null;
  return {
    setRun(id) { run = id; },
    async call(fn, args = {}) {
      if (!run) throw new Error('the run id is not bound yet');
      const r = sql.scalar(RS.buildCall(fn, args));
      if (!r.ok) throw RS.callFailure(r, safe);
      return r.value === undefined || r.value === '' ? null : r.value;
    },
    async upload() { throw new Error('writer-db: no upload in this test'); },
  };
}

export async function writerDbTests({ check, cli: _cli, cluster }) {
  const { createWriter } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-run-writer.mjs');
  const port = cluster.port;
  const db = freshDb(cluster);
  const work = mkdtempSync(join(tmpdir(), 'omnikom-writer-db-'));
  const envFile = join(work, 'master.env'); writeFileSync(envFile, '# test env file\n');
  const ap = await _cli(['apply', '--target', 'local'], { LOCAL_DB_URL: db.url, OMNIKOM_ENV_FILE: envFile });
  check('writer-db: every migration applies on its own local database', ap.exit === 0, clean(ap.all));
  if (ap.exit !== 0) return;

  // the connection goes by PG* variables, never argv; verbose puts \set VERBOSITY verbose in front of the statement on stdin
  const psql = (url, sql, verbose = false) => spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-f', '-'], { input: (verbose ? '\\set VERBOSITY verbose\n' : '') + sql, encoding: 'utf8', timeout: 60000, env: { ...process.env, ...pgEnv(url) } });
  const world = url => {
    const q = sql => { const r = psql(url, sql); if (r.status !== 0) throw new Error('psql: ' + clean(r.stderr)); return String(r.stdout).trim(); };
    let n = 0;
    const newRun = tag => {
      const ws = randomUUID();
      q("insert into public.workspaces (id, slug, name, industry) values ('" + ws + "', 'test-writer-db-" + tag + "', 'TEST writer-db " + tag + "', 'test')");
      const run = q("select service.run_import('" + ws + "', '{}'::jsonb, now() + interval '" + (++n) + " seconds', 'w1')");
      return { ws, run };
    };
    const sinkFor = (run) => { const s = makeLocalSink({ url, port, spawn: spawnSync }); s.setRun(run); return s; };
    const writerFor = ({ run, pewp, worker = 'w1', sink = sinkFor(run) }) => {
      const lines = [];
      const w = createWriter({ sink, pewp, run, worker, env: {}, log: l => lines.push(l) });
      return { w, lines };
    };
    const steps = run => q("select coalesce(string_agg(step || '|' || state || '|' || coalesce(skip_reason, '-') || '|' || coalesce(detail, '-'), ';' order by step), '') from public.audit_run_steps where run_id = '" + run + "'");
    const runRow = run => q("select state || '|' || coalesce(waiting_for, '-') || '|' || coalesce(worker, '-') from public.audit_runs where id = '" + run + "'");
    const snap = run => q("select md5(concat_ws('~', (select state::text || coalesce(waiting_for, '') || coalesce(worker, '') from public.audit_runs where id = '" + run + "'), (select string_agg(step || state || coalesce(skip_reason, '') || coalesce(detail, ''), ',' order by step) from public.audit_run_steps where run_id = '" + run + "'), (select string_agg(kind || name || coalesce(body::text, ''), ',' order by kind, name) from public.audit_documents where run_id = '" + run + "'), (select string_agg(family || state, ',' order by family) from public.client_family where run_id = '" + run + "')))");
    const folder = () => mkdtempSync(join(tmpdir(), 'omnikom-writer-db-pewp-'));
    return { q, newRun, sinkFor, writerFor, steps, runRow, snap, folder };
  };
  const W = world(db.url);
  const row = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, clean(e && e.stack || e)); } };
  const STEP = id => ({ id, module: 'test', part: null });
  const person = (brief) => ({ state: 'WAITING', waiting: { who: ['person'], brief } });

  // 1 every state once; the person step before the Claude step; the run ends waiting for the person
  await row('writer-db 1: every state is written once and the run waits for the person', async () => {
    const r = W.newRun('s1'), { w, lines } = W.writerFor({ run: r.run, pewp: W.folder() });
    await w.settle(STEP('a-run'), { state: 'RUN' });
    await w.settle(STEP('b-partial'), { state: 'PARTIAL', line: 'TEST partial line' });
    await w.settle(STEP('c-skip'), { state: 'SKIPPED', rule: 'not-local', line: 'TEST skipped line' });
    await w.settle(STEP('d-block'), { state: 'BLOCKED', reason: 'TEST blocked reason' });
    await w.settle(STEP('e-fail'), { state: 'FAILED', reason: 'TEST failed reason' });
    await w.settle(STEP('g-person'), person('TEST needs a person to sign'));
    await w.settle(STEP('f-claude'), { state: 'WAITING', waiting: { who: ['claude'], brief: 'TEST claude brief' } });
    const f = await w.finish();
    check('writer-db 1: the seven steps hold their states, reasons and details',
      W.steps(r.run) === 'a-run|done|-|-;b-partial|done|-|PARTIAL: TEST partial line;c-skip|skipped|not-local|TEST skipped line;d-block|blocked|-|TEST blocked reason;e-fail|failed|-|TEST failed reason;f-claude|waiting_claude|-|TEST claude brief;g-person|waiting_person|-|TEST needs a person to sign', W.steps(r.run));
    check('writer-db 1: the run waits for the person with the need, the worker released', W.runRow(r.run) === 'waiting_person|TEST needs a person to sign|-', W.runRow(r.run));
    check('writer-db 1: finish answers exit 0 and no line', f.exit === 0 && f.line === null && lines.length === 0, JSON.stringify({ f, lines }));
  });

  // 2 a long detail is cut to 500 characters with the tail
  await row('writer-db 2: a 2000-character line is cut to 500 with " [cut]"', async () => {
    const r = W.newRun('s2'), { w } = W.writerFor({ run: r.run, pewp: W.folder() });
    await w.settle(STEP('long'), { state: 'PARTIAL', line: 'a'.repeat(2000) });
    await w.finish();
    const got = W.q("select length(detail) || '|' || (right(detail, 6) = ' [cut]') from public.audit_run_steps where run_id = '" + r.run + "' and step = 'long'");
    check('writer-db 2: the stored detail is 500 characters and ends with the cut tail', got === '500|true', got);
  });

  // 3 a script's own skip is stored with the reason 'script'
  await row('writer-db 3: script skips get the reason script', async () => {
    const r = W.newRun('s3'), { w, lines } = W.writerFor({ run: r.run, pewp: W.folder() });
    await w.settle(STEP('s1'), { state: 'SKIPPED', skippedBy: 'script', line: 'TEST s1' });
    await w.settle(STEP('s2'), { state: 'SKIPPED', exit: 4, line: 'TEST s2' });
    await w.settle(STEP('s3'), { state: 'SKIPPED', rule: 'not-local', line: 'TEST s3' });
    const f = await w.finish();
    check('writer-db 3: skippedBy script and exit 4 store script, a rule stores its id', W.steps(r.run) === 's1|skipped|script|TEST s1;s2|skipped|script|TEST s2;s3|skipped|not-local|TEST s3', W.steps(r.run));
    check('writer-db 3: nothing refused, exit 0', f.exit === 0 && lines.length === 0, JSON.stringify({ f, lines }));
  });

  // 4 a forced refusal (rule x breaks the skip check) and a stop (wrong worker)
  await row('writer-db 4: a refused step and a stopped step', async () => {
    const r = W.newRun('s4'), pewp = W.folder(), { w, lines } = W.writerFor({ run: r.run, pewp });
    await w.settle(STEP('a-ok'), { state: 'RUN' });
    await w.settle(STEP('c-bad'), { state: 'SKIPPED', rule: 'x', line: 'TESTMARKER detail' });
    const f = await w.finish();
    check('writer-db 4: the good step is stored and the bad one is not', W.steps(r.run) === 'a-ok|done|-|-', W.steps(r.run));
    check('writer-db 4: the log names the refusal and the count', JSON.stringify(lines) === JSON.stringify(['DB: step c-bad refused (SQL)', 'DB REFUSED: 1 calls (c-bad); the run is not complete on the board']) && f.exit === 1, JSON.stringify({ f, lines }));
    const ref = readFileSync(join(pewp, 'db-outbox.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.refused !== undefined);
    check('writer-db 4: the refused line holds the first error line and not the failing row', ref.length === 1 && ref[0].error === 'new row for relation "audit_run_steps" violates check constraint "audit_run_steps_skip"' && !JSON.stringify(ref[0]).includes('TESTMARKER'), JSON.stringify(ref));
    const raw = psql(db.url, "select service.run_step(p_run => '" + r.run + "', p_worker => 'w1', p_step => 'raw', p_station => null, p_part => null, p_state => 'skipped', p_skip_reason => 'x', p_started => null, p_ended => now(), p_detail => 'TESTMARKER detail')", true);
    check('writer-db 4: raw psql shows the failing row in DETAIL (so the cut to the first line matters)', raw.status !== 0 && String(raw.stderr).includes('TESTMARKER'), clean(raw.stderr).slice(0, 150));
    const r2 = W.newRun('s4b'), pewp2 = W.folder(), g = W.writerFor({ run: r2.run, pewp: pewp2, worker: 'w9' });
    await g.w.settle(STEP('a-ok'), { state: 'RUN' });
    const f2 = await g.w.finish();
    check('writer-db 4: a wrong worker stops the flush: not stored, the call stays in the outbox', W.steps(r2.run) === '' && f2.exit === 1 && /^DB OUTBOX: 1 calls not sent/.test(f2.line || '') && g.lines.some(l => l.startsWith('DB: step a-ok not sent: S-RUN-STATE')), JSON.stringify({ f2, lines: g.lines }));
    const stp = readFileSync(join(pewp2, 'db-outbox.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.stopped !== undefined);
    check('writer-db 4: the stopped line holds the first error line and no DETAIL line', stp.length >= 1 && stp.every(x => typeof x.error === 'string' && /^S-RUN-STATE/.test(x.error) && !/\n|DETAIL|TESTMARKER/.test(x.error)), JSON.stringify(stp));
  });

  // 5 the failure kinds, by direct sink calls
  await row('writer-db 5: the failure kinds', async () => {
    const r = W.newRun('s5'), sink = W.sinkFor(r.run);
    const kind = async (fn, args) => { try { await sink.call(fn, args); return 'none'; } catch (e) { return e.kind + ':' + e.code + ':' + e.state; } };
    const base = { p_run: r.run, p_worker: 'w1' };
    const stepArgs = x => ({ ...base, p_step: 'k', p_station: 'test', p_part: null, p_state: 'skipped', p_skip_reason: 'script', p_started: null, p_ended: '2026-12-07T10:00:00Z', p_detail: null, ...x });
    check('writer-db 5: a skip reason of one character is refused (23514)', await kind('run_step', stepArgs({ p_skip_reason: 'x' })) === 'refused:SQL:23514', await kind('run_step', stepArgs({ p_skip_reason: 'x' })));
    check('writer-db 5: a state that is not a state is refused (22P02)', await kind('run_step', stepArgs({ p_state: 'bogus' })) === 'refused:SQL:22P02');
    check('writer-db 5: a need of one character is refused with I-ANSWER', await kind('run_wait', { ...base, p_step: 'k', p_need: 'x' }) === 'refused:I-ANSWER:P0001');
    check('writer-db 5: a wrong worker is a stop (S-RUN-STATE)', await kind('run_step', stepArgs({ p_worker: 'w9' })) === 'stop:S-RUN-STATE:P0001');
    check('writer-db 5: a function that does not exist is a stop (42883)', await kind('run_nothing', base) === 'stop:SQL:42883');
  });

  // 6 every call sent twice leaves the same rows
  await row('writer-db 6: five calls sent twice leave the rows as after the first', async () => {
    const r = W.newRun('s6'), sink = W.sinkFor(r.run), base = { p_run: r.run, p_worker: 'w1' };
    const twice = async (name, fn, args, moves = true) => {
      const before = W.snap(r.run); await sink.call(fn, args); const one = W.snap(r.run); await sink.call(fn, args); const two = W.snap(r.run);
      check('writer-db 6: ' + name + ' sent twice leaves the same rows', one === two, one + ' ' + two);
      if (moves) check('writer-db 6: ' + name + ' changed the rows the first time', before !== one, before);
    };
    await twice('run_step', 'run_step', { ...base, p_step: 'r1', p_station: 'test', p_part: null, p_state: 'done', p_skip_reason: null, p_started: null, p_ended: '2026-12-07T10:00:00Z', p_detail: 'TEST one', p_fresh_until: null, p_documents: [] });
    await twice('run_document', 'run_document', { ...base, p_kind: 'log', p_name: 'run/x', p_body: { a: 1 }, p_storage_path: null, p_sha256: null });
    await twice('run_families', 'run_families', { ...base, p_rows: [{ family: 'demand', n: 1, state: 'OK', score: 1, have: 1, of: 1 }], p_client: null });
    await twice('run_wait', 'run_wait', { ...base, p_step: 'r1', p_need: 'TEST need again' });
    const e1 = await sink.call('run_end', { ...base, p_state: 'done', p_error: null }), s1 = W.snap(r.run), e2 = await sink.call('run_end', { ...base, p_state: 'done', p_error: null });
    check('writer-db 6: run_end after the wait keeps the wait, twice', e1 === 'waiting_person' && e2 === 'waiting_person' && s1 === W.snap(r.run) && W.runRow(r.run) === 'waiting_person|TEST need again|-', e1 + ' ' + e2 + ' ' + W.runRow(r.run));
  });

  // 7 (a) a resumed run is never put back to waiting; (b) a lost connection on run_wait
  await row('writer-db 7a: a resumed run is not put back to waiting', async () => {
    const r = W.newRun('s7a'), pewp = W.folder(), real = W.sinkFor(r.run);
    const flaky = { ...real, async call(fn, args) { const v = await real.call(fn, args); if (fn === 'run_wait') throw new Error('TEST connection lost after the wait'); return v; } };
    const a = W.writerFor({ run: r.run, pewp, sink: flaky });
    await a.w.settle(STEP('g-person'), person('TEST resume need'));
    const fa = await a.w.finish();
    check('writer-db 7a: the first take left one call unsent and the run waits', fa.exit === 1 && /^DB OUTBOX: 1 calls not sent/.test(fa.line || '') && W.runRow(r.run) === 'waiting_person|TEST resume need|-', JSON.stringify(fa) + W.runRow(r.run));
    const STAFF = randomUUID(), FACTOR = randomUUID(), SID = randomUUID();
    const CLAIMS = "'{\"sub\":\"" + STAFF + "\",\"session_id\":\"" + SID + "\",\"aal\":\"aal2\",\"role\":\"authenticated\",\"email\":\"staff@example.test\"}'::jsonb";
    W.q("insert into auth.users (id, email) values ('" + STAFF + "', 'staff@example.test'); insert into public.staff (user_id, factor_id) values ('" + STAFF + "', '" + FACTOR + "'); insert into auth.sessions (id, user_id, factor_id, aal) values ('" + SID + "', '" + STAFF + "', '" + FACTOR + "', 'aal2');");
    W.q("select service.staff_open(" + CLAIMS + ", 'TEST writer-db window', 5); select service.run_resume(" + CLAIMS + ", '" + r.run + "');");
    W.q("update public.audit_runs set state = 'running', worker = 'w1' where id = '" + r.run + "'");
    const b = W.writerFor({ run: r.run, pewp });
    const fb = await b.w.finish();
    const closed = readFileSync(join(pewp, 'db-outbox.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.closed !== undefined);
    check('writer-db 7a: the second take closes the old wait unsent and the run stays running', fb.exit === 0 && closed.length === 1 && W.runRow(r.run) === 'running|-|w1', JSON.stringify({ fb, closed }) + W.runRow(r.run));
  });
  await row('writer-db 7b: a lost connection on the wait, then a new run of the same folder', async () => {
    const a = W.newRun('s7b'), pewp = W.folder(), real = W.sinkFor(a.run);
    const down = { ...real, async call(fn, args) { if (fn === 'run_wait') throw Object.assign(new Error('could not connect to the database'), { code: 'CONNECT', kind: 'stop' }); return real.call(fn, args); } };
    const x = W.writerFor({ run: a.run, pewp, sink: down });
    await x.w.settle(STEP('g-person'), person('TEST same need'));
    const fx = await x.w.finish();
    check('writer-db 7b: the wait is not sent: exit 1 and the outbox count', fx.exit === 1 && fx.line === 'DB OUTBOX: 1 calls not sent (db-outbox.jsonl); the run is not complete on the board' && W.runRow(a.run).startsWith('running|'), JSON.stringify(fx) + W.runRow(a.run));
    const b = W.newRun('s7b2'), y = W.writerFor({ run: b.run, pewp });
    await y.w.settle(STEP('g-person'), person('TEST same need'));
    const fy = await y.w.finish();
    check('writer-db 7b: a new run of the same folder ends waiting for the same need', fy.exit === 0 && W.runRow(b.run) === 'waiting_person|TEST same need|-', JSON.stringify(fy) + W.runRow(b.run));
  });

  // 8 R3: run_families missing in the database: one line, acked, exit 0
  await row('writer-db 8: run_families missing writes one line and the writer goes on', async () => {
    const admin = db.url.replace(/\/[^/?]+(\?|$)/, '/postgres$1'), name = 'omk_wdb_r3', url3 = db.url.replace(/\/[^/?]+(\?|$)/, '/' + name + '$1');
    const mk = psql(admin, 'create database ' + name + ' template ' + db.name);
    if (mk.status !== 0) throw new Error('create database: ' + clean(mk.stderr));
    try {
    const W3 = world(url3);
    W3.q('drop function service.run_families(uuid, text, jsonb, jsonb)');
    const r = W3.newRun('s8'), pewp = W3.folder();
    writeFileSync(join(pewp, 'db-outbox.jsonl'), JSON.stringify({ seq: 1, run: r.run, take: 'old', fn: 'run_families', step: 'families', state: null, args: { p_run: r.run, p_worker: 'w1', p_rows: [{ family: 'demand', n: 1, state: 'OK', score: 1, have: 1, of: 1 }], p_client: null } }) + '\n');
    const { w, lines } = W3.writerFor({ run: r.run, pewp });
    const f = await w.finish();
    const out = readFileSync(join(pewp, 'db-outbox.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    check('writer-db 8: one DB FAMILIES line, the call acked, exit 0', JSON.stringify(lines) === JSON.stringify(['DB FAMILIES: not written (function)']) && out.some(x => x.ack === 1) && f.exit === 0 && f.line === null, JSON.stringify({ lines, f }));
    // a stop whose raw message has more lines (verbose psql): the outbox keeps the first line only
    W3.q("do $$ declare p regprocedure; begin for p in select oid::regprocedure from pg_proc where proname = 'run_step' and pronamespace = 'service'::regnamespace loop execute 'drop function ' || p; end loop; end $$");
    const r3b = W3.newRun('s8b'), pewp3 = W3.folder(), g3 = W3.writerFor({ run: r3b.run, pewp: pewp3 });
    await g3.w.settle(STEP('a-ok'), { state: 'RUN' });
    const f3 = await g3.w.finish();
    const stp3 = readFileSync(join(pewp3, 'db-outbox.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => x.stopped !== undefined);
    check('writer-db 8: a stop with a long database message keeps its first line only in {stopped}.error', f3.exit === 1 && stp3.length >= 1 && stp3.every(x => typeof x.error === 'string' && x.error.length > 0 && !/\n|DETAIL|HINT|LINE 1/.test(x.error)), JSON.stringify({ f3, stp3 }).slice(0, 400));
    } finally {
      const dr = psql(admin, 'drop database if exists ' + name);
      const left = psql(admin, "select count(*) from pg_database where datname = '" + name + "'");
      check('writer-db 8: the database ' + name + ' is dropped at the end of the row', dr.status === 0 && String(left.stdout).trim() === '0', clean(dr.stderr) + ' left=' + String(left.stdout).trim());
    }
  });

  // 9 the local guard
  await row('writer-db 9: the guard refuses a url that is not the fresh local cluster', async () => {
    let count = 0; const spy = () => { count++; return { status: 1, stdout: '', stderr: 'ERROR:  x' }; };
    const tryUrl = async url => { try { const s = makeLocalSink({ url, port, spawn: spy }); s.setRun(randomUUID()); await s.call('run_end', { p_run: randomUUID(), p_worker: 'w1', p_state: 'done' }); return 'no throw'; } catch (e) { return 'exit ' + e.exit; } };
    check('writer-db 9: a remote host exits 3 before any psql call', await tryUrl('postgres://u:p@db.example.test:' + port + '/x') === 'exit 3' && count === 0, 'psql calls ' + count);
    check('writer-db 9: the right host and a wrong port exits 3 before any psql call', await tryUrl('postgres://u:p@127.0.0.1:' + (Number(port) + 1) + '/x') === 'exit 3' && count === 0, 'psql calls ' + count);
    check('writer-db 9: the fresh local url is let through to psql', await tryUrl(db.url) === 'exit undefined' && count === 1, 'psql calls ' + count);
  });
}

if ((() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const { check, counts } = makeCheck({});
  const timer = setTimeout(() => { try { sweepClusters(); } catch {} console.log('FAIL writer-db: 15-minute deadline'); process.exit(1); }, 900000);
  try {
    const cluster = await startCluster();
    await writerDbTests({ check, cli, cluster });
  } catch (e) { check('writer-db: no crash', false, clean(e && e.stack || e)); }
  finally { clearTimeout(timer); try { sweepClusters(); } catch {} }
  const { total, failed } = counts();
  console.log(failed ? 'FAILED: ' + (total - failed) + ' of ' + total + ' checks passed, ' + failed + ' FAILED' : 'OK: ' + total + ' checks passed');
  process.exit(failed ? 1 : 0);
}
