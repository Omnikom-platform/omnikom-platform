// take-db: the approve chain of "omnikom seo take" on the REAL schema (migrations 43, 56, 57, 58), real psql, fake approve.mjs.
// It proves: a confirmed approval whose sha matches signs (approve.mjs called once); a changed file or approved:false does not sign and the run waits;
// and the url guard: the url given to take must be the fresh local cluster, or the test exits 3 before any psql call.
// TEST rows only. No output line prints a database url.
// Run: node tools/omnikom-cli/test/take-db.mjs  (starts a cluster: go through heavy.mjs)
import { mkdtempSync, mkdirSync, writeFileSync, writeFileSync as wf, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { startCluster, sweepClusters, freshDb, cli } from './harness.mjs';
import { makeCheck } from './mutate-run.mjs';
import { importRepo } from '../lib/repo.mjs';
import { readyCollector, collectorSpawn } from './take-collector.mjs';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// the guard: only the fresh local cluster (host 127.0.0.1 or localhost AND the port startCluster gave)
export function guardLocal(url, port) {
  try { const u = new URL(url); return (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && String(u.port) === String(port); } catch { return false; }
}

const clean = s => String(s).replace(/postgres(ql)?:\/\/\S+/g, 'local cluster').slice(0, 300);
const sha = s => createHash('sha256').update(s).digest('hex');

export async function takeDbTests({ check, cli, db, port }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-take-db-'));
  const q = sql => { const r = spawnSync('psql', [db.url, '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-c', sql], { encoding: 'utf8', timeout: 60000 }); if (r.status !== 0) throw new Error('psql: ' + clean(r.stderr)); return String(r.stdout).trim(); };
  const STAFF = randomUUID(), FACTOR = randomUUID(), SID = randomUUID();   // migration 59: is_staff needs staff.factor_id = the factor of the session named by session_id
  const CLAIMS = `'{"sub":"${STAFF}","session_id":"${SID}","aal":"aal2","role":"authenticated","email":"staff@example.test"}'::jsonb`;
  const SEEDS = '{"seeds":["test approve one","test approve two"]}';
  const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
  q(`insert into auth.users (id, email) values ('${STAFF}', 'staff@example.test'); insert into public.staff (user_id, factor_id) values ('${STAFF}', '${FACTOR}'); insert into auth.sessions (id, user_id, factor_id, aal) values ('${SID}', '${STAFF}', '${FACTOR}', 'aal2');`);
  const wss = [];
  try {
  const POS = JSON.stringify({ answers: [{ question: 'test.name', item: '', value: 'TEST approve', source: 'told' }], parts: [{ part: 'serp', mode: 'on', reason: null }] });
  let n = 0;
  // one case: its own workspace and run; returns { ws, run, slug }
  const seed = (tag, pos = POS, steps = true) => {
    const slug = 'test-approve-db-' + tag, ws = randomUUID(), run = randomUUID();
    q(`insert into public.workspaces (id, slug, name, industry) values ('${ws}', ${lit(slug)}, 'TEST approve ${tag}', 'test');`);
    q(`insert into public.audit_runs (id, workspace_id, position, requested_by) values ('${run}', '${ws}', ${lit(pos)}::jsonb, '${STAFF}');
      ${steps ? `insert into public.audit_run_steps (run_id, workspace_id, step, station, state) values ('${run}', '${ws}', 'seeds', 'research', 'done');
      insert into public.audit_run_steps (run_id, workspace_id, step, station, state, detail) values ('${run}', '${ws}', 'approve-seeds', 'research', 'pending', 'a person signs the seeds');` : ''}`);
    wss.push(ws);
    return { ws, slug, run };
  };
  const answer = (c, value, confirm = true, kind = 'seeds') => {
    q(`select service.staff_open(${CLAIMS}, 'TEST approve chain window', 5); select service.set_answer(${CLAIMS}, '${c.ws}', 'approval.${kind}', '', ${lit(JSON.stringify(value))}::jsonb, 'told');`);
    if (!confirm) return;
    const id = q(`select id from public.business_answers where workspace_id = '${c.ws}' and question = 'approval.${kind}'`);
    q(`select service.staff_open(${CLAIMS}, 'TEST approve chain window', 5); select service.confirm_answer(${CLAIMS}, '${id}');`);
  };
  const folder = (c, skillDir, seeds = SEEDS) => {
    const pewp = join(skillDir, 'site-checks', c.slug, '.pewp');
    mkdirSync(join(pewp, 'research'), { recursive: true });
    writeFileSync(join(pewp, 'research', 'seeds.json'), seeds);
    writeFileSync(join(pewp, 'db-outbox.jsonl'), JSON.stringify({ seq: 1, run: c.run, fn: 'run_step', step: 'seeds', state: 'done', args: {} }) + '\n');
    return pewp;
  };
  // take: psql is real (unless fakePsql), every other command (approve.mjs) is recorded and faked
  const take = async (url, { fakePsql = false } = {}) => {
    const skillDir = join(root, 's' + (++n));
    const calls = { approve: [], psql: 0 };
    const spawn = (cmd, args, o) => {
      if (cmd === 'psql') { calls.psql++; return fakePsql ? { status: 1, stdout: '', stderr: 'no database here' } : spawnSync(cmd, args, { ...o, timeout: 60000 }); }
      calls.approve.push({ cmd, args }); return { status: 0, stdout: 'approved', stderr: '' };
    };
    const run = async () => ({ status: 0, stdout: '', stderr: '' });
    const env = { STAGING_DB_URL: url, OMNIKOM_TAKE_BEAT_MS: '30', OMNIFRAME_COLLECTOR_HOME: readyCollector(root) };   // built from scratch: process.env is never read; take checks the collector packages first (COLLECTOR-DEPS)
    return { skillDir, calls, go: () => cli(['seo', 'take', '--json', '--once', '--target', 'staging', '--worker', 'w1'], env, { spawn: collectorSpawn(spawn), run, seo: { skillDir } }) };
  };
  const state = c => q(`select state || '|' || coalesce(waiting_for, '') from public.audit_runs where id = '${c.run}'`);
  const kinds = calls => calls.approve.map(a => a.args[2]);
  const ok = (name, v, d = '') => check('take-db: ' + name, v === true, clean(d));

  // a. right sha, approved, confirmed -> signed once
  let aKeys = null;   // the keys of the run-key.json that case a's take wrote (a profile key), for e3's planted file
  { const c = seed('a'); answer(c, { sha256: sha(SEEDS), approved: true });
    const t = await take(db.url); folder(c, t.skillDir); const r = await t.go();
    ok('a: a confirmed approval with the right sha calls approve.mjs once for seeds', t.calls.approve.length === 1 && kinds(t.calls)[0] === 'seeds', JSON.stringify(kinds(t.calls)) + ' ' + r.all);
    ok('a: the run is not waiting for a person', !state(c).startsWith('waiting_person'), state(c));
    try { aKeys = Object.keys(JSON.parse(readFileSync(join(t.skillDir, 'site-checks', c.slug, '.pewp', 'run-key.json'), 'utf8'))).sort(); } catch {} }
  // a2. the targets file: the same chain, its own file name
  { const c = seed('a2'); answer(c, { sha256: sha(SEEDS), approved: true }, true, 'targets');
    const t = await take(db.url); const pewp = folder(c, t.skillDir); writeFileSync(join(pewp, 'targets.json'), SEEDS); const r = await t.go();
    ok('a2: a confirmed approval with the right sha calls approve.mjs once for targets', t.calls.approve.length === 1 && kinds(t.calls)[0] === 'targets', JSON.stringify(kinds(t.calls)) + ' ' + r.all); }
  // b. the file changed after the confirm
  { const c = seed('b'); answer(c, { sha256: sha(SEEDS), approved: true });
    const t = await take(db.url); const pewp = folder(c, t.skillDir, SEEDS + ' ');
    const r = await t.go();
    ok('b: a seeds file changed after the confirm is not signed', t.calls.approve.length === 0, r.all);
    ok('b: the note says the file changed since it was read', r.all.includes('NOT SIGNED: seeds: the file changed since it was read'), r.all);
    ok('b: the run row waits for the approval of seeds', state(c).startsWith('waiting_person|approval of seeds'), state(c)); }
  // c. approved false
  { const c = seed('c'); answer(c, { sha256: sha(SEEDS), approved: false });
    const t = await take(db.url); folder(c, t.skillDir); const r = await t.go();
    ok('c: approved false is not signed', t.calls.approve.length === 0, r.all);
    ok('c: the reason is that the person did not approve it', r.all.includes('the person did not approve it'), r.all);
    ok('c: the run waits for a person', state(c).startsWith('waiting_person|approval of seeds'), state(c)); }
  // d. the guard: a url that is not the fresh local cluster is refused before any psql call
  { const url = 'postgres://u@db.staging.test:5432/x'; const t = await take(url, { fakePsql: true });
    let exit = 0;
    if (guardLocal(url, port)) { await t.go(); } else exit = 3;
    ok('d: the guard refuses a url that is not the local cluster, exit 3, 0 psql calls', exit === 3 && t.calls.psql === 0, 'exit ' + exit + ' psql ' + t.calls.psql);
    ok('d: the guard accepts the local cluster url', guardLocal(db.url, port) === true && guardLocal('postgres://u@localhost:' + port + '/x', port) && !guardLocal('postgres://u@127.0.0.1:1/x', port)); }
  // e. take-shape (PLAN-WRITER slice 1): position.json is {position, answers}; switches.json holds the manager's rows; the plan of seo reads both
  { const LP = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs');
    const ans = (question, item, value) => ({ question, item, value, source: 'told' });
    const POS2 = { answers: [ans('position.industry', '', 'test'), ans('position.type', '', 'test'), ans('position.site', '', 'https://site.example.test'), ans('position.reach', '', 'online'), ans('position.place', 'p1', { kind: 'served', city: 'Testville', state: 'TS', profile: 'none' })],
      parts: LP.loadParts().map(p => p.id === 'ai' ? { part: 'ai', mode: 'off_manager', reason: 'TEST manager off' } : p.id === 'serp' ? { part: 'serp', mode: 'on', reason: 'TEST manager hold' } : p.id === 'speed' ? { part: 'speed', mode: 'off_criteria', reason: 'site-none' } : { part: p.id, mode: 'on', reason: null }) };
    const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;   // jsonb reorders keys in the frozen snapshot
    const readJ = (pewp, name) => JSON.parse(readFileSync(join(pewp, name), 'utf8'));
    const RK = slug => ({ key: 'profile:' + slug, client: slug });   // e3 plants its own run-key.json: the folder is this run's, so the stale files are written over
    // the site key's folder, named from the fixture's own url as plain text (POS2 position.site https://site.example.test)
    const go = async (tag, pos, stale = false) => { const c = seed(tag, JSON.stringify(pos), false); const t = await take(db.url); const pewp = folder(c, t.skillDir), site = join(t.skillDir, 'site-checks', 'site.example.test', '.pewp');
      if (stale) { writeFileSync(join(pewp, 'run-key.json'), JSON.stringify(RK(c.slug), null, 1) + '\n'); writeFileSync(join(pewp, 'position.json'), '{"old":1}'); writeFileSync(join(pewp, 'switches.json'), '[{"part":"ai","mode":"off","reason":"OLD row"}]'); }
      const r = await t.go(); return { pewp, site, r, c }; };
    const e1 = await go('e1', POS2);
    const pj = existsSync(join(e1.site, 'position.json')) ? readJ(e1.site, 'position.json') : null;
    const want = LP.positionOf(POS2.answers);
    ok('take-shape: position.json is {position, answers} and seo\'s plan fires not-local for reach online', !!pj && JSON.stringify(canon(pj.position)) === JSON.stringify(canon(want)) && JSON.stringify(canon(pj.answers)) === JSON.stringify(canon(POS2.answers)), JSON.stringify(pj).slice(0, 200));
    let pl = null; try { const f2 = LP.readPositionFiles(e1.site); pl = LP.plan(f2.position, f2.switches, null, LP.loadParts()); } catch (e) { pl = { parts: [], err: String(e.message) }; }
    const pt = id => (pl.parts.find(x => x.id === id) || {});
    ok('take-shape: the plan has maps OFF and directories OFF by not-local, listing OFF', pl.fired && pl.fired.includes('not-local') && pt('maps').mode === 'OFF' && pt('maps').rule === 'not-local' && pt('directories').rule === 'not-local' && pt('listing').mode === 'OFF', JSON.stringify(pl.fired) + (pl.err || ''));
    const sw = existsSync(join(e1.site, 'switches.json')) ? readJ(e1.site, 'switches.json') : null;
    ok('take-shape: switches.json holds the off_manager and held rows only', JSON.stringify(sw) === JSON.stringify([{ part: 'ai', mode: 'off', reason: 'TEST manager off' }, { part: 'serp', mode: 'on', reason: 'TEST manager hold' }]), JSON.stringify(sw));
    let accepted = false; try { LP.validateSwitches(sw, LP.loadParts()); accepted = Array.isArray(sw); } catch {}
    ok('take-shape: validateSwitches accepts the switches', accepted);
    ok('take-shape: a site key writes nothing into the profile:<slug> folder (no position.json, no switches.json)', !existsSync(join(e1.pewp, 'position.json')) && !existsSync(join(e1.pewp, 'switches.json')), 'profile folder: position.json ' + existsSync(join(e1.pewp, 'position.json')) + ', switches.json ' + existsSync(join(e1.pewp, 'switches.json')));
    ok('take-shape: the plan keeps the manager off and the held on', pt('ai').mode === 'OFF' && pt('ai').by === 'manager' && pt('serp').mode === 'ON' && pt('serp').by === 'manager', JSON.stringify([pt('ai'), pt('serp')]));
    ok('take-shape: no output line prints an answer value', ['https://site.example.test', 'TEST manager off', 'TEST manager hold', 'Testville'].every(v => !e1.r.all.includes(v)), e1.r.all);
    ok('take-shape: the run-key.json e3 plants has the keys of the one case a\'s take wrote', JSON.stringify(Object.keys(RK('x')).sort()) === JSON.stringify(aKeys), JSON.stringify(aKeys));
    const e3 = await go('e3', JSON.parse(POS), true);
    const f3 = LP.readPositionFiles(e3.pewp), p3 = LP.plan(f3.position, f3.switches, null, LP.loadParts());
    const pj3 = readJ(e3.pewp, 'position.json');
    ok('take-shape: a frozen position with no position.* answer gives position not given', pj3.position === null && Array.isArray(pj3.answers) && p3.position === 'not given' && JSON.stringify(readJ(e3.pewp, 'switches.json')) === '[]', JSON.stringify(pj3).slice(0, 200));
    const half = { answers: POS2.answers.filter(a => a.question !== 'position.place'), parts: POS2.parts };
    const e4 = await go('e4', half);
    let p4 = { fired: ['x'] }; try { const f4 = LP.readPositionFiles(e4.site); p4 = LP.plan(f4.position, f4.switches, null, LP.loadParts()); } catch {}
    ok('take-shape: a half-filled position (site and reach, no position.place answer) does NOT fire profile-none in seo\'s plan', p4.fired.includes('not-local') && !p4.fired.includes('profile-none'), JSON.stringify(p4.fired)); }
  } finally {
    // leave the shared local cluster as it was found: the TEST clients go through the product's own remove path; the append-only audit_log rows of the test stay
    const step = (table, sql) => { try { q(sql); } catch { check('take-db: clean-up', false, table); } };
    for (const ws of wss) step('public.workspaces', `select service.staff_open(${CLAIMS}, 'TEST approve chain window', 5); select service.remove_test_client(${CLAIMS}, '${ws}');`);
    step('public.staff', `delete from public.staff where user_id = '${STAFF}'`);
    step('auth.sessions', `delete from auth.sessions where id = '${SID}'`);
    step('auth.users', `delete from auth.users where id = '${STAFF}'`);
    try { rmSync(root, { recursive: true, force: true }); } catch { check('take-db: clean-up', false, 'temp folder'); }
  }
  return { staff: STAFF };
}

if ((() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const { check, counts } = makeCheck({});
  let cluster;
  const timer = setTimeout(() => { try { sweepClusters(); } catch {} console.log('FAIL take-db: 10-minute deadline'); process.exit(1); }, 600000);
  try {
    cluster = await startCluster();
    const db = freshDb(cluster);
    const work = mkdtempSync(join(tmpdir(), 'omnikom-take-db-env-')); const envFile = join(work, 'master.env'); wf(envFile, '# test env file\n');
    const r = await cli(['apply', '--target', 'local'], { LOCAL_DB_URL: db.url, OMNIKOM_ENV_FILE: envFile });
    check('take-db: every migration applies on the local cluster', r.exit === 0, clean(r.all));
    if (r.exit === 0) await takeDbTests({ check, cli, db, port: cluster.port });
  } catch (e) { check('take-db: no crash', false, clean(e && e.stack || e)); }
  finally { clearTimeout(timer); try { sweepClusters(); } catch {} }
  const { total, failed } = counts();
  console.log(failed ? `FAILED: ${total - failed} of ${total} checks passed, ${failed} FAILED` : `OK: ${total} checks passed`);
  process.exit(failed ? 1 : 0);
}
