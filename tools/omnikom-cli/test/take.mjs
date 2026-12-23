// Tests for `omnikom seo take` (commands/take.mjs): a fake psql (deps.spawn answers by the function name in the script), a fake seo run (deps.run), a temp skill folder. No database, no network, no real run.
import { mkdtempSync, readFileSync, existsSync, rmSync, mkdirSync, writeFileSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { collectorSpawn } from './take-collector.mjs';
import { importRepo } from '../lib/repo.mjs';

export async function takeTests({ check, cli }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-take-'));
  const ID = '11111111-1111-4111-8111-111111111111';
  const POS = { answers: [{ question: 'test.name', item: '', value: 'TEST take', source: 'told' }], parts: [{ part: 'serp', mode: 'on', reason: null }] };
  const RUN = { id: ID, workspace_id: '22222222-2222-4222-8222-222222222222', slug: 'test-take', position: POS };
  const env = { STAGING_DB_URL: 'postgres://u:secret@db.staging.test:5432/postgres', OMNIKOM_TAKE_BEAT_MS: '30', OMNIFRAME_COLLECTOR_HOME: join(root, 'collector-good') };
  const world = (queue, { failTake = false, failEnd = false, endAnswer = null, wsName = null, dropEnd = 0 } = {}) => {
    const sql = [];
    const spawn = (cmd, args, o) => {
      const input = String((o && o.input) || '');
      sql.push(input);
      if (/service\.run_take\(/.test(input)) {
        if (failTake) return { status: 1, stdout: '', stderr: 'psql: error: connection to server failed: boom', error: undefined };
        return { status: 0, stdout: JSON.stringify([{ v: queue.length ? queue.shift() : null }]) + '\n', stderr: '' };
      }
      if (wsName && /from public\.workspaces/.test(input)) return { status: 0, stdout: JSON.stringify([{ name: wsName }]) + '\n', stderr: '' };
      if (dropEnd > 0 && /service\.run_end\(/.test(input)) { dropEnd--; return { status: 2, stdout: '', stderr: 'psql: error: connection to server was lost', error: undefined }; }
      if (failEnd && /service\.run_end\(/.test(input)) return { status: 1, stdout: '', stderr: 'psql: error: could not end the run', error: undefined };
      if (endAnswer && /service\.run_end\(/.test(input)) return { status: 0, stdout: JSON.stringify([{ v: endAnswer }]) + '\n', stderr: '' };
      return { status: 0, stdout: '', stderr: '' };
    };
    return { sql, spawn };
  };
  const runner = (code, err = '', ms = 0) => { const calls = []; const run = async (cmd, args, o) => { calls.push({ cmd, args, o }); if (ms) await new Promise(r => setTimeout(r, ms)); return { status: code, stdout: '', stderr: err }; }; return { calls, run }; };
  // COLLECTOR-DEPS: a made-up collector folder (TEST versions), a fake git (hash-object against ls-files -s) and a fake npm; every take below runs behind this
  const DEPS = { patchright: '9.1.0', 'got-scraping': '9.2.0', 'ghost-cursor': '9.3.0', 'header-generator': '9.4.0' };
  const BLOB = 'a'.repeat(40);
  const fx = { npm: [], order: [], indexBlob: BLOB, hashBlob: BLOB, headBlob: BLOB, onNpm: null, reset(o = {}) { Object.assign(fx, { npm: [], order: [], indexBlob: BLOB, hashBlob: BLOB, headBlob: BLOB, onNpm: null }, o); } };
  const mk = (name, versions) => {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'test-collector', dependencies: DEPS }));
    writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: Object.fromEntries(Object.entries(DEPS).map(([k, v]) => ['node_modules/' + k, { version: v }])) }));
    for (const [k, v] of Object.entries(versions || {})) { mkdirSync(join(dir, 'node_modules', k), { recursive: true }); writeFileSync(join(dir, 'node_modules', k, 'package.json'), JSON.stringify({ name: k, version: v })); }
    return dir;
  };
  const fakeSpawn = inner => (cmd, args, o) => {
    if (cmd === 'git') {
      if (args[0] === 'hash-object') return { status: 0, stdout: fx.hashBlob + '\n', stderr: '' };
      if (args[0] === 'rev-parse' && args[1] === 'HEAD:./package-lock.json') return { status: 0, stdout: fx.headBlob + '\n', stderr: '' };
      if (args[0] === 'rev-parse' && args[1] === ':./package-lock.json') return { status: 0, stdout: fx.indexBlob + '\n', stderr: '' };
    }
    if (cmd === 'npm') { fx.order.push('npm'); fx.npm.push({ args, cwd: o && o.cwd, timeout: o && o.timeout }); if (fx.onNpm) fx.onNpm(o.cwd); return { status: fx.onNpm ? 0 : 1, stdout: '', stderr: '' }; }
    if (/service\.run_take\(/.test(String((o && o.input) || ''))) fx.order.push('run_take');
    return inner(cmd, args, o);
  };
  mk('collector-good', DEPS);
  const installAll = cwd => { for (const [k, v] of Object.entries(DEPS)) { mkdirSync(join(cwd, 'node_modules', k), { recursive: true }); writeFileSync(join(cwd, 'node_modules', k, 'package.json'), JSON.stringify({ name: k, version: v })); } };
  let n = 0;
  const go = (argv, w, rn, extra = {}) => { const skillDir = join(root, 's' + (++n)); return cli(['seo', 'take', '--json', ...argv], env, { spawn: fakeSpawn(w.spawn), run: rn.run, seo: { skillDir, familySteps: extra.fam }, ...extra }).then(r => ({ ...r, skillDir })); };
  const said = (name, ok, d = '') => check('seo take: ' + name, ok === true, d);

  // the wall: staging only (the beta uses the staging owner URL); any other target, or none, is refused before a database is asked
  for (const t of [['--target', 'local'], ['--target', 'production'], []]) {
    const w = world([RUN]), rn = runner(0), r = await go(['--once', ...t], w, rn);
    said('target ' + (t[1] || '(none)') + ' is refused (BLOCKED, exit 3), no database call, no run', r.exit === 3 && r.json && r.json.code === 'BLOCKED' && w.sql.length === 0 && rn.calls.length === 0, r.all.slice(0, 200));
  }
  // one run: taken, its position written, seo run started for its slug, ended done
  { const w = world([RUN]), rn = runner(0), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    const file = join(r.skillDir, 'site-checks', 'test-take', '.pewp', 'position.json');
    said('a queued run is taken, its position written, seo run started, ended done', r.exit === 0 && r.json.data.took.length === 1 && r.json.data.took[0].state === 'done'
      && /service\.run_take\('w1'\)/.test(w.sql[0]) && w.sql.filter(s => /service\.run_end\(/.test(s)).length === 1 && /service\.run_end\('11111111-1111-4111-8111-111111111111'::uuid, 'w1', 'done', null\)/.test(w.sql.join('\n'))
      && existsSync(file) && JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) === JSON.stringify({ position: null, answers: POS.answers })
      && rn.calls.length === 1 && rn.calls[0].args.slice(1).join(' ') === 'seo run profile:test-take --client test-take --fresh', r.all.slice(0, 300)); }
  // STAFFANSWERS: the client row's name is written as the top-level "name" of position.json (intake reads it); no row = no name key
  { const w = world([RUN], { wsName: 'TEST Take Client' }), rn = runner(0), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    const file = join(r.skillDir, 'site-checks', 'test-take', '.pewp', 'position.json'), j = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    said('position.json carries the workspace name from the client row as "name"', r.exit === 0 && j.name === 'TEST Take Client' && j.position === null && JSON.stringify(j.answers) === JSON.stringify(POS.answers) && w.sql.some(s => /from public\.workspaces/.test(s) && s.includes(RUN.workspace_id)), JSON.stringify(j)); }
  // a child that fails: the run ends failed with the exit and the last line; the command exits 1
  { const w = world([RUN]), rn = runner(1, 'noise\nstep serp FAILED'), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a failed seo run ends the run failed with its error line (exit 1)', r.exit === 1 && r.json.code === 'TAKE-FAILED' && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'failed', 'seo run exit 1: step serp FAILED'\)/.test(w.sql.join('\n')), r.all.slice(0, 300)); }
  // a runner that throws, an error line longer than 300 characters, and a run_end that the database refuses
  { const w = world([RUN]), rn = { calls: [], run: async () => { throw new Error('spawn blew up'); } }, r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a seo run that throws ends the run failed with the message (exit 1)', r.exit === 1 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'failed', 'seo run did not finish: spawn blew up'\)/.test(w.sql.join('\n')), r.all.slice(0, 300)); }
  { const w = world([RUN]), rn = runner(1, 'x'.repeat(400)), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn), m = /'failed', '([^']*)'\)/.exec(w.sql.join('\n'));
    said('the error line of a failed run is cut at 300 characters', r.exit === 1 && m && m[1].length === 300, m ? String(m[1].length) : r.all.slice(0, 200)); }
  { const w = world([RUN], { failEnd: true }), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, runner(0));
    said('a run_end the database refuses is BLOCKED (exit 3), not a quiet success', r.exit === 3 && r.json && r.json.code === 'BLOCKED', r.all.slice(0, 200)); }
  // HEAD, 2026-12-23 3:36 AM: the line to the database breaks at the end of a run: run_end is tried again after 10, 20, 40, 60 s
  { const w = world([RUN], { dropEnd: 2 }), waits = []; const r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, runner(0), { sleep: async ms => { waits.push(ms); } });
    said('a run_end the line drops is tried again and the run ends done', r.exit === 0 && waits.join() === '10000,20000' && w.sql.filter(s => /service\.run_end\(/.test(s)).length === 3, JSON.stringify([r.exit, waits, r.all.slice(0, 200)])); }
  // HEAD, 2026-12-23 4:02 AM: the typed trade and phone reach intake; a confirmed kind stands over the typed trade
  { const { intakeAnswersOf } = await import('../commands/take.mjs');
    const a = (question, value) => ({ question, value, confirmed_at: '2026-12-23T01:00:00Z', confirmed_by_name: 'Test Staff' });
    const got = intakeAnswersOf([a('position.type', 'chimney sweep'), a('business.phone', '555-0100')], 'Harbour Bakery'), kept = intakeAnswersOf([a('kind', 'bakery'), a('position.type', 'chimney sweep')], 'Harbour Bakery');
    said('the typed trade and phone reach intake (kind, phone); a given kind stands', got.kind?.value === 'chimney sweep' && got.phone?.value === '555-0100' && kept.kind?.value === 'bakery', JSON.stringify([got, kept])); }
  // a run that waits for a person: the database answers waiting_person to the end, and that is the state reported (never done)
  { const w = world([RUN], { endAnswer: 'waiting_person' }), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, runner(0));
    said('a run that waits for a person is reported waiting_person, not done (exit 0)', r.exit === 0 && r.json.data.took.length === 1 && r.json.data.took[0].state === 'waiting_person' && /waiting_person/.test(r.json.data.text) && !/: done/.test(r.json.data.text), r.all.slice(0, 300)); }
  // the child gets the run id and the worker (job 5a-2): the writer is on only when OMNIKOM_RUN_ID is set
  { const w = world([RUN]), rn = runner(0), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn), ce = (rn.calls[0] && rn.calls[0].o && rn.calls[0].o.env) || {};
    said('the child gets OMNIKOM_RUN_ID and OMNIKOM_RUN_WORKER', r.exit === 0 && ce.OMNIKOM_RUN_ID === ID && ce.OMNIKOM_RUN_WORKER === 'w1', JSON.stringify([ce.OMNIKOM_RUN_ID, ce.OMNIKOM_RUN_WORKER])); }
  // nothing queued: no start, no end, exit 0
  { const w = world([]), rn = runner(0), r = await go(['--once', '--target', 'staging'], w, rn);
    said('nothing queued: nothing runs and nothing is ended (exit 0)', r.exit === 0 && rn.calls.length === 0 && w.sql.length === 1 && r.json.data.took.length === 0, r.all.slice(0, 200)); }
  // the heartbeat while the child runs
  { const w = world([RUN]), rn = runner(0, '', 200), r = await go(['--once', '--target', 'staging', '--worker', 'w1'], w, rn);
    said('a heartbeat is sent while seo run runs', r.exit === 0 && w.sql.filter(s => /service\.run_beat\('11111111[^']*'::uuid, 'w1'\)/.test(s)).length >= 2, w.sql.length + ' calls'); }
  // a database that cannot be reached is BLOCKED; a bad worker name or flag is usage; the secret is never printed
  { const w = world([RUN], { failTake: true }), r = await go(['--once', '--target', 'staging'], w, runner(0));
    said('a take that fails is BLOCKED (exit 3) and prints no password', r.exit === 3 && !/secret/.test(r.all), r.all.slice(0, 200)); }
  { const r1 = await go(['--once', '--target', 'staging', '--worker', 'bad worker'], world([]), runner(0)), r2 = await go(['--once', '--target', 'staging', '--nope', 'x'], world([]), runner(0));
    said('a bad --worker or an unknown flag is usage (exit 2)', r1.exit === 2 && r2.exit === 2, r1.all.slice(0, 100) + r2.all.slice(0, 100)); }
  // ---- TAKE-WRITES-INTAKE: take writes <pewp>/intake-answers.json from the frozen snapshot (fakes only; made-up TEST words)
  const AT1 = '2026-12-08T09:00:00.000Z', AT2 = '2026-12-08T09:30:00.000Z';
  const conf = (question, value, at = AT1, item = '') => ({ question, item, value, source: 'told', confirmed_by_name: 'TEST Sam', confirmed_at: at });
  const stampOf = at => ({ by: 'staff:TEST Sam', delegatedBy: 'owner', at });
  const intakeOf = async (answers, extra = {}, before = null) => {
    const w = world([{ ...RUN, ...extra, position: { answers, parts: [] } }]), rn = runner(0), skillDir = join(root, 'ia' + (++n)), dir = join(skillDir, 'site-checks', 'test-take', '.pewp');
    if (before) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'intake-answers.json'), JSON.stringify(before)); writeFileSync(join(dir, 'run-key.json'), JSON.stringify({ key: 'profile:test-take', client: 'test-take' })); }
    const r = await cli(['seo', 'take', '--json', '--once', '--target', 'staging', '--worker', 'w1'], env, { spawn: fakeSpawn(w.spawn), run: rn.run, seo: { skillDir } });
    const f = join(dir, 'intake-answers.json');
    return { r, got: existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null };
  };
  const J = JSON.stringify;
  const BR = { kind: 'branch', city: 'TESTville', state: 'CA', address: '1 TEST Street', profile: 'unknown' }, SV = (city, state = 'CA') => ({ kind: 'served', city, state, profile: 'unknown' });
  // what intake itself makes of the written file: its own reader (unwrapAnswers, normaliseAnswers) and its own assemble, then its own missing list
  const intakeMod = await import(pathToFileURL(join(process.env.OMNIKOM_REPO_ROOT || fileURLToPath(new URL('../../..', import.meta.url)), 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'intake.mjs')).href);
  const readBy = got => { const u = intakeMod.unwrapAnswers(got), ans = intakeMod.normaliseAnswers(u.answers); return { u, ...intakeMod.assemble({ ...ans, market: { ...ans.market } }) }; };
  { const { r, got } = await intakeOf([conf('position.site', 'none'), conf('position.type', 'plumber'), conf('position.place', BR, AT2, 'p1'),
      { question: 'offer', item: '', value: 'TEST unconfirmed offer', source: 'told', confirmed_by_name: null, confirmed_at: null }]);
    said('intake-answers.json: site none, one place, each stamped with the delegation; an unconfirmed answer is absent', r.exit === 0 && got !== null
      && J(got.domain) === J({ value: 'not decided yet', answeredBy: stampOf(AT1) }) && J(got['existing.site']) === J({ value: null, answeredBy: stampOf(AT1) })
      && J(got.locations) === J({ value: [{ name: 'TESTville, CA', address: '1 TEST Street', serviceArea: [] }], answeredBy: stampOf(AT2) }) && !('offer' in got) && !J(got).includes('"owner"}'), got ? J(got).slice(0, 300) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.site', 'none'), conf('position.place', BR, AT1, 'p1'), conf('position.place', SV('Servedburg'), AT1, 'p2'), conf('position.place', SV('Otherton'), AT2, 'p3'), conf('position.profile', 'none')]);
    const b = got ? readBy(got) : null;
    said('intake-answers.json: branch and served places pass intake own locations check; served places ride on the first location', b !== null && !b.missing.includes('locations') && b.business.locations.length === 1
      && J(b.business.locations[0]) === J({ name: 'TESTville, CA', address: '1 TEST Street', serviceArea: ['Servedburg, CA', 'Otherton, CA'] }), b ? J(b.business.locations) + J(b.missing) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.place', SV('Servedburg'), AT1, 'p1'), conf('position.place', SV('Otherton'), AT1, 'p2')]);
    const b = got ? readBy(got) : null;
    said('intake-answers.json: served places only, the first is the location and serviceArea lists every served place', b !== null && !b.missing.includes('locations')
      && J(b.business.locations) === J([{ name: 'Servedburg, CA', address: null, serviceArea: ['Servedburg, CA', 'Otherton, CA'] }]), b ? J(b.business.locations) + J(b.missing) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.site', 'none'), conf('position.profile', 'none')]), { got: g2 } = await intakeOf([conf('position.profile', 'https://maps.example.test/p/TEST')]);
    said('intake-answers.json: position.profile none is written as null, a link is kept', got !== null && g2 !== null && J(got['existing.businessProfile']) === J({ value: null, answeredBy: stampOf(AT1) }) && g2['existing.businessProfile'].value === 'https://maps.example.test/p/TEST', got ? J(got['existing.businessProfile']) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.site', 'none'), conf('position.place', BR, AT1, 'p1')]);
    const b = got ? readBy(got) : null;
    said('intake-answers.json: intake own reader reads the delegation stamp as delegated, by the staff name, on domain and locations', b !== null && b.u.prov.domain === 'delegated' && b.u.prov.locations === 'delegated' && b.u.deleg.domain.by === 'staff:TEST Sam' && b.u.deleg.domain.delegatedBy === 'owner', b ? J(b.u.prov) + J(b.u.deleg.domain) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.site', 'none')]);
    said('intake-answers.json: no position.country or language = US and en stamped default', got !== null && J(got['market.country']) === J({ value: 'US', answeredBy: 'default' }) && J(got['market.language']) === J({ value: 'en', answeredBy: 'default' })
      && got.domain.value === 'not decided yet' && got['existing.site'].value === null, got ? J(got).slice(0, 300) : 'file absent'); }
  { const keys = { kind: 'local-service', offer: 'TEST drain repair', audience: 'TEST homeowners', goals: ['leads', 'calls'], competitors: [], 'brand.constraints': ['TEST no emoji'], 'existing.searchConsole': false, launchState: 'planned' };
    const { got } = await intakeOf([...Object.entries(keys).map(([k, v]) => conf(k, v)), conf('position.country', 'CA'), conf('position.language', 'fr')], { name: 'TEST Plumbing Co' });
    said('intake-answers.json: the new keys, name from run.name, country and language are each written under their own name with the delegation', got !== null && Object.entries(keys).every(([k, v]) => J(got[k]) === J({ value: v, answeredBy: stampOf(AT1) }))
      && J(got.name) === J({ value: 'TEST Plumbing Co', answeredBy: stampOf(AT1) }) && J(got['market.country']) === J({ value: 'CA', answeredBy: stampOf(AT1) }) && J(got['market.language']) === J({ value: 'fr', answeredBy: stampOf(AT1) }), got ? J(got).slice(0, 400) : 'file absent'); }
  { const { got } = await intakeOf([conf('position.site', 'none')], {}, { vocabulary: ['TEST word'], domain: 'old.example' });
    said('intake-answers.json: a key the snapshot does not hold is kept, a key it holds is replaced', got !== null && J(got.vocabulary) === J(['TEST word']) && got.domain.value === 'not decided yet', got ? J(got).slice(0, 300) : 'file absent'); }
  { const { got } = await intakeOf([{ question: 'position.site', item: '', value: 'none', source: 'told', confirmed_by: '55555555-5555-4555-8555-555555555555', confirmed_by_name: null, confirmed_at: AT1 }, { question: 'position.profile', item: '', value: 'none', source: 'told', confirmed_by: null, confirmed_by_name: null, confirmed_at: AT1 }]);
    said('intake-answers.json: no staff name, a confirmed_by uuid = by "staff:<uuid>"; neither name nor uuid = not written (never "staff:null")', got !== null && J(got.domain) === J({ value: 'not decided yet', answeredBy: { by: 'staff:55555555-5555-4555-8555-555555555555', delegatedBy: 'owner', at: AT1 } }) && !('existing.businessProfile' in got) && !J(got).includes('staff:null') && !J(got).includes('"staff:"'), got ? J(got).slice(0, 300) : 'file absent'); }
  { const { got } = await intakeOf([{ question: 'position.site', item: '', value: 'none', source: 'told', confirmed_by_name: 'TEST Sam', confirmed_at: null }]);
    said('intake-answers.json: a confirmation with no confirmed_at is not written', got !== null && !('domain' in got) && !('existing.site' in got), got ? J(got).slice(0, 300) : 'file absent'); }
  // ---- job 7c: a resumed run starts seo resume, and a confirmed approval is signed into the run folder before it (invented fixture business; no database, no network)
  const WS = RUN.workspace_id, OTHER_WS = '33333333-3333-4333-8333-333333333333', PERSON = '44444444-4444-4444-8444-444444444444';
  const sha = s => createHash('sha256').update(s).digest('hex');
  const SEEDS = JSON.stringify({ queries: [{ query: 'test plumber near me', from: 'owner' }] });
  // a world for a run that has steps: psql answers by the table in the script; any other command is the approve script (recorded, or run for real with real: true)
  const rworld = ({ steps, answers = [], approve = { status: 0, stdout: 'approved' }, real = false, run = RUN, refuseDoc = null }) => {
    const sql = [], approves = [];
    const spawn = (cmd, args, o) => {
      if (cmd !== 'psql') { approves.push({ cmd, args, o }); return real ? spawnSync(cmd, args, o) : { status: approve.status, stdout: approve.stdout, stderr: approve.stderr || '' }; }
      const input = String((o && o.input) || ''); sql.push(input);
      if (/service\.run_take\(/.test(input)) return { status: 0, stdout: JSON.stringify([{ v: run }]) + '\n', stderr: '' };
      if (/from public\.audit_run_steps/.test(input)) return { status: 0, stdout: JSON.stringify(steps) + '\n', stderr: '' };
      if (/from public\.business_answers/.test(input)) {
        const mine = answers.filter(a => input.includes(a.workspace_id) && (a.confirmed || !/confirmed_at is not null/.test(input)));
        return { status: 0, stdout: JSON.stringify(mine.map(a => ({ question: a.question, value: a.value, confirmed_by: a.confirmed_by, name: a.name || null }))) + '\n', stderr: '' };
      }
      if (refuseDoc && /service\.run_document\(/.test(input)) return { status: 1, stdout: '', stderr: 'ERROR:  ' + refuseDoc };
      return { status: 0, stdout: '', stderr: '' };
    };
    return { sql, spawn, approves };
  };
  const SEEDS_STEPS = [{ step: 'seeds', state: 'done', detail: null }, { step: 'approve-seeds', state: 'pending', detail: 'a person signs the seeds' }];
  const ans = (o = {}) => ({ workspace_id: WS, question: 'approval.seeds', value: { sha256: sha(SEEDS), approved: true }, confirmed: true, confirmed_by: PERSON, name: null, ...o });
  // a run folder for the next go(): the seeds file, and the outbox of this run unless noOutbox
  const folder = ({ noOutbox = false, seeds = SEEDS } = {}) => {
    const pewp = join(root, 's' + (n + 1), 'site-checks', 'test-take', '.pewp');
    mkdirSync(join(pewp, 'research'), { recursive: true });
    writeFileSync(join(pewp, 'research', 'seeds.json'), seeds);
    if (!noOutbox) writeFileSync(join(pewp, 'db-outbox.jsonl'), JSON.stringify({ seq: 1, run: ID, fn: 'run_step', step: 'seeds', state: 'done', args: {} }) + '\n');
    return pewp;
  };
  const ARGS = ['--once', '--target', 'staging', '--worker', 'w1'];
  const sqlAll = w => w.sql.join('\n');
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a resumed run starts seo resume (not seo run)', r.exit === 0 && rn.calls.length === 1 && rn.calls[0].args.slice(1).join(' ') === 'seo resume profile:test-take --client test-take', JSON.stringify(rn.calls.map(c => c.args)) + r.all.slice(0, 200)); }
  { const w = world([RUN]), rn = runner(0); await go(ARGS, w, rn);
    said('a run with no step rows still starts seo run', rn.calls.length === 1 && rn.calls[0].args[1] === 'seo' && rn.calls[0].args[2] === 'run', JSON.stringify(rn.calls.map(c => c.args))); }
  { folder({ noOutbox: true }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('RESUME-NO-FOLDER: no outbox of this run starts no child and ends the run blocked with the line', r.exit === 0 && rn.calls.length === 0 && w.approves.length === 0 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'RESUME-NO-FOLDER: run 11111111-1111-4111-8111-111111111111 was taken on another laptop or its folder is gone \(looked under profile:test-take\), or the site changed since the first take; queue a new run'\)/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300)); }
  { const pewp = folder(); writeFileSync(join(pewp, 'db-outbox.jsonl'), JSON.stringify({ seq: 1, run: OTHER_WS, fn: 'run_step' }) + '\n'); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0);
    await go(ARGS, w, rn);
    said('an outbox that holds another run is no folder of this run', rn.calls.length === 0 && /'blocked', 'RESUME-NO-FOLDER/.test(sqlAll(w))); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), r = await go(ARGS, w, rn), a = w.approves[0];
    said('a confirmed approval of the file that was read is signed by approve.mjs with --by from the row (staff:<uuid>, never an email)', w.approves.length === 1 && a && /approve\.mjs$/.test(a.args[0]) && a.args.slice(1).join('|') === 'profile:test-take|seeds|--cwd|' + join(root, 's' + n) + '|--by|staff:' + PERSON && rn.calls.length === 1 && /signed: seeds by staff:/.test(r.json.data.text), JSON.stringify(a && a.args) + r.all.slice(0, 200)); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ name: 'Test Staff Person' })] }), rn = runner(0); await go(ARGS, w, rn);
    said('the --by is the staff name when public.staff holds one', w.approves.length === 1 && w.approves[0].args.slice(-2).join('|') === '--by|Test Staff Person', JSON.stringify(w.approves.map(a => a.args))); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ name: 'test.person@example.invalid' })] }), rn = runner(0); await go(ARGS, w, rn);
    said('a name that is an email is never the --by (staff:<uuid> instead)', w.approves.length === 1 && w.approves[0].args.slice(-2).join('|') === '--by|staff:' + PERSON, JSON.stringify(w.approves.map(a => a.args))); }
  { folder({ noOutbox: true }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), r = await go(ARGS, w, runner(0));
    const sent = sqlAll(w).split('\n').filter(l => /service\.run_(end|wait)\(/.test(l)).join('\n'), shown = r.json.data.text + String(r.json.data.took[0].error);
    said('the RESUME-NO-FOLDER line names no laptop path (no drive path, no backslash) in run_end or in the printed line', /RESUME-NO-FOLDER/.test(sent) && /RESUME-NO-FOLDER/.test(shown) && !/[A-Za-z]:[\\/]|\\/.test(sent + shown), (sent + shown).slice(0, 300)); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ value: { sha256: sha(SEEDS), approved: false } })] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('an answer with approved: false signs nothing (NOT SIGNED with a reason, no approve.mjs call, the run waits)', w.approves.length === 0 && rn.calls.length === 0 && /NOT SIGNED: seeds: \S/.test(r.json.data.text) && /service\.run_wait\(/.test(sqlAll(w)), r.all.slice(0, 300)); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ value: { sha256: sha(SEEDS) } })] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('an answer with no approved key signs nothing (NOT SIGNED with a reason, no approve.mjs call)', w.approves.length === 0 && rn.calls.length === 0 && /NOT SIGNED: seeds: \S/.test(r.json.data.text), r.all.slice(0, 300)); }
  { folder({ seeds: SEEDS.replace('plumber', 'roofer') }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a file that changed since it was read is not signed: the run waits with the reason, no child, no run_end', w.approves.length === 0 && rn.calls.length === 0 && /service\.run_wait\('11111111[^']*'::uuid, 'w1', 'approve-seeds', '[^']*the file changed since it was read[^']*'\)/.test(sqlAll(w)) && !/service\.run_end\(/.test(sqlAll(w)) && r.json.data.took[0].state === 'waiting_person' && /NOT SIGNED: seeds: the file changed since it was read/.test(r.json.data.text), r.all.slice(0, 400)); }
  // approval-docs R2: take re-waits an unsigned approval itself; the file may have changed since the writer sent it, so the document goes again, before the wait, with the NEW sha256
  { const NEW = SEEDS.replace('plumber', 'roofer'); folder({ seeds: NEW }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0); await go(ARGS, w, rn);
    const all = sqlAll(w), di = all.indexOf('service.run_document('), wi = all.indexOf('service.run_wait(');
    said('a re-wait of an unsigned approval sends the file again as approval-seeds with the NEW sha256, before the wait', di >= 0 && wi > di && /'approval-seeds', 'research\/seeds\.json'/.test(all) && all.includes(sha(NEW)) && !all.includes(sha(SEEDS)) && !all.includes('roofer') === false, all.slice(0, 600)); }
  // approval-docs R3 (JOIN-3 fix): a file over the body limit is uploaded again on the re-wait: storage_path + the NEW sha256, no body, the upload before the wait (a kept old row would make the sign compare refuse a correct press)
  { const BIG = JSON.stringify({ queries: [{ query: 'test plumber near me', from: 'owner' }], pad: 'x'.repeat(210000) });
    const pewp = folder({ seeds: BIG }), w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), fetches = [];
    const fetch = async (url, init) => { fetches.push({ url, at: sqlAll(w) }); return { ok: true, status: 200, text: async () => '{}' }; };
    const skillDir = join(root, 's' + (++n)), env2 = { ...env, STAGING_SUPABASE_REF: 'testref', STAGING_SUPABASE_SECRET_KEY: 'test-secret-key-value' };
    const r = await cli(['seo', 'take', '--json', ...ARGS], env2, { spawn: fakeSpawn(w.spawn), run: rn.run, fetch, seo: { skillDir } });
    const all = sqlAll(w), di = all.indexOf('service.run_document('), wi = all.indexOf('service.run_wait(');
    const path = RUN.workspace_id + '/' + ID + '/research/seeds.json';
    said('a re-wait of an approval file over the body limit uploads it and sends storage_path + the NEW sha256 (no body), the upload and the document before the wait', fetches.length === 1 && fetches[0].url.endsWith('/audit/' + path) && !/service\.run_wait\(/.test(fetches[0].at) && di >= 0 && wi > di && all.includes("'approval-seeds', 'research/seeds.json', null, '" + path + "', '" + sha(BIG) + "'") && !all.includes('xxxxxxxx') && !r.all.includes('xxxxxxxx'), JSON.stringify({ f: fetches.length, di, wi, e: r.all.slice(0, 300) }) + all.slice(0, 500)); }
  // approval-not-sent: a resume that cannot send the approval file again ends blocked with the reason (no run_wait, no silent catch)
  const notSent = (r, w, why) => { const all = sqlAll(w), ends = all.split('\n').filter(l => /service\.run_end\(/.test(l)).join('\n'), shown = r.json.data.text + String(r.json.data.took[0].error);
    return ends.includes("'blocked', 'APPROVAL-NOT-SENT: the seeds file could not be sent to be checked again: " + why + "'") && !/service\.run_wait\(/.test(all) && r.json.data.took[0].state === 'blocked' && !/[A-Za-z]:[\\/]|\\/.test(ends + shown); };
  { const BIG = JSON.stringify({ queries: [{ query: 'test plumber near me', from: 'owner' }], pad: 'x'.repeat(210000) });
    folder({ seeds: BIG }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), fetch = async () => { throw new Error('network is down'); };
    const skillDir = join(root, 's' + (++n)), env2 = { ...env, STAGING_SUPABASE_REF: 'testref', STAGING_SUPABASE_SECRET_KEY: 'test-secret-key-value' };
    const r = await cli(['seo', 'take', '--json', ...ARGS], env2, { spawn: fakeSpawn(w.spawn), run: rn.run, fetch, seo: { skillDir } });
    said('APPROVAL-NOT-SENT (1): an upload that throws ends the run blocked with the error, no run_wait', notSent(r, w, 'network is down'), sqlAll(w).slice(0, 300) + r.all.slice(0, 300)); }
  { const pewp = folder(); rmSync(join(pewp, 'research', 'seeds.json')); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0), r = await go(ARGS, w, rn);
    said('APPROVAL-NOT-SENT (2): a file that is not in the run folder ends the run blocked, no run_wait', notSent(r, w, 'the file is not in the run folder'), sqlAll(w).slice(0, 300) + r.all.slice(0, 300)); }
  // PLAN-APPROVAL-FILE: approve-plan is signed only when plan/digest.json is the file the person read (its sha256)
  const SITEMAP = JSON.stringify({ pages: ['home', 'menu'] }), PLAN_STEPS = [{ step: 'plan', state: 'done', detail: null }, { step: 'approve-plan', state: 'pending', detail: 'a person signs the page plan' }];
  const planAns = (text) => [ans({ question: 'approval.plan', value: { sha256: sha(text), approved: true } })];
  { const pewp = folder(); mkdirSync(join(pewp, 'plan'), { recursive: true }); writeFileSync(join(pewp, 'plan', 'digest.json'), SITEMAP.replace('menu', 'about'));
    const w = rworld({ steps: PLAN_STEPS, answers: planAns(SITEMAP) }), rn = runner(0), r = await go(ARGS, w, rn);
    said('plan: an approval of a plan/digest.json that changed since it was read is NOT SIGNED (the file changed since it was read), no approve.mjs call, no child', w.approves.length === 0 && rn.calls.length === 0 && /NOT SIGNED: plan: the file changed since it was read/.test(r.json.data.text), r.all.slice(0, 300)); }
  { const pewp = folder(); mkdirSync(join(pewp, 'plan'), { recursive: true }); writeFileSync(join(pewp, 'plan', 'digest.json'), SITEMAP);
    const w = rworld({ steps: PLAN_STEPS, answers: planAns(SITEMAP) }), rn = runner(0), r = await go(ARGS, w, rn), a = w.approves[0];
    said('plan: an approval with the sha256 of plan/digest.json is signed by approve.mjs plan', w.approves.length === 1 && a && a.args[2] === 'plan' && /signed: plan by /.test(r.json.data.text), JSON.stringify(a && a.args) + r.all.slice(0, 300)); }
  { folder({ seeds: SEEDS.replace('plumber', 'roofer') }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()], refuseDoc: 'S-NOT-FOUND: no such run' }), rn = runner(0), r = await go(ARGS, w, rn);
    said('APPROVAL-NOT-SENT (3): a refused run_document ends the run blocked with the database message, no run_wait', notSent(r, w, 'S-NOT-FOUND: no such run'), sqlAll(w).slice(0, 300) + r.all.slice(0, 300)); }
  { const BIG = JSON.stringify({ queries: [{ query: 'test plumber near me', from: 'owner' }], pad: 'x'.repeat(210000) });
    const pewp = folder({ seeds: BIG }); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()] }), rn = runner(0);
    const msg = "ENOENT: no such file or directory, open '" + pewp + "/research/seeds.json' (also C:\\other\\x.json) and '" + "D:\\Invented Zorbel Folder\\deep dir\\y.json" + "'", fetch = async () => { throw new Error(msg); };
    const skillDir = join(root, 's' + (++n)), env2 = { ...env, STAGING_SUPABASE_REF: 'testref', STAGING_SUPABASE_SECRET_KEY: 'test-secret-key-value' };
    const r = await cli(['seo', 'take', '--json', ...ARGS], env2, { spawn: fakeSpawn(w.spawn), run: rn.run, fetch, seo: { skillDir } });
    const all = sqlAll(w), ends = all.split('\n').filter(l => /service\.run_end\(/.test(l)).join('\n'), shown = ends + r.json.data.text + String(r.json.data.took[0].error);
    said('APPROVAL-NOT-SENT (4): a thrown message with laptop paths stores no absolute path', !ends.includes(pewp) && !ends.includes(pewp.replace(/\\/g, '/')) && !shown.includes('other') && !shown.includes('Zorbel') && !shown.includes('deep dir') && ends.includes('research/seeds.json') && ends.includes('<path>') && /'blocked'/.test(ends) && !/service\.run_wait\(/.test(all) && r.json.data.took[0].state === 'blocked', ends.slice(0, 400)); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ confirmed: false, confirmed_by: null })] }), rn = runner(0);
    await go(ARGS, w, rn);
    said('a told (unconfirmed) answer signs nothing and the run waits', w.approves.length === 0 && rn.calls.length === 0 && /service\.run_wait\(/.test(sqlAll(w))); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ workspace_id: OTHER_WS })] }), rn = runner(0);
    await go(ARGS, w, rn);
    said("another workspace's answer signs nothing and the run waits", w.approves.length === 0 && rn.calls.length === 0 && /service\.run_wait\(/.test(sqlAll(w))); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()], approve: { status: 1, stdout: 'seeds.json has no queries\nREFUSED: 1 of 1 queries have no from' } }), rn = runner(0), r = await go(ARGS, w, rn);
    said("approve.mjs's refusal (its last line) is the reason of the wait", rn.calls.length === 0 && /service\.run_wait\('11111111[^']*'::uuid, 'w1', 'approve-seeds', '[^']*REFUSED: 1 of 1 queries have no from'\)/.test(sqlAll(w)) && r.json.data.took[0].state === 'waiting_person', r.all.slice(0, 400)); }
  { folder(); const w = rworld({ steps: [{ step: 'approve-seeds', state: 'pending', detail: null }, { step: 'approve-business', state: 'done', detail: null }], answers: [] }), rn = runner(0);
    await go(ARGS, w, rn);
    said('a pending approval step with no need written is not waited on (the child resumes)', rn.calls.length === 1 && !/service\.run_wait\(/.test(sqlAll(w))); }
  // THE SEAM: the real approve.mjs signs an invented fixture run folder, and the real sign-by-rule.mjs then passes that step
  { const skill = join(root, 's' + (n + 1)), here = join(process.env.OMNIKOM_REPO_ROOT || fileURLToPath(new URL('../../..', import.meta.url)), 'skills', 'programmatic-enterprise-web-performance', 'scripts');
    mkdirSync(skill, { recursive: true }); cpSync(here, join(skill, 'scripts'), { recursive: true }); mkdirSync(join(skill, 'schemas'), { recursive: true }); cpSync(join(here, '..', 'schemas', 'engine-parts.json'), join(skill, 'schemas', 'engine-parts.json'));   // lib-position.mjs imports ../schemas/engine-parts.json: the copy carries it
    const pewp = folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans({ name: 'Test Staff Person' })], real: true }), rn = runner(0), r = await go(ARGS, w, rn);
    const lock = (() => { try { return JSON.parse(readFileSync(join(pewp, 'approved', 'lock.json'), 'utf8')); } catch { return {}; } })();
    const sb = spawnSync(process.execPath, [join(skill, 'scripts', 'sign-by-rule.mjs'), 'profile:test-take', 'seeds', '--cwd', skill], { encoding: 'utf8', timeout: 60000 });
    said('the real approve.mjs signs the fixture folder (lock names the person) and the real sign-by-rule.mjs passes the step after it (exit 0, ALREADY SIGNED)',
      rn.calls.length === 1 && lock.seeds && lock.seeds.approvedBy === 'Test Staff Person' && sb.status === 0 && /ALREADY SIGNED: seeds/.test(sb.stdout), JSON.stringify(lock).slice(0, 200) + ' | ' + sb.status + ' ' + String(sb.stdout).slice(-200) + String(sb.stderr).slice(-200) + r.all.slice(0, 200)); }
  // ---- job 7g: --fresh for a full run (or no kind key), none for a missing run or a resume; any other kind on a new run is blocked, never guessed
  { const kinds = [['missing', false], ['full', true], [undefined, true]];
    for (const [k, fresh] of kinds) {
      const run = k === undefined ? RUN : { ...RUN, kind: k }, w = world([run]), rn = runner(0), r = await go(ARGS, w, rn);
      const args = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : [];
      said('a new run of kind ' + (k || '(no kind key)') + ' starts seo run ' + (fresh ? 'with' : 'without') + ' --fresh', args[1] === 'run' && args.includes('--fresh') === fresh, JSON.stringify(args));
      if (k !== undefined) said('the take line names the kind ' + k, r.json && new RegExp('\\(test-take, ' + k + '\\)').test(r.json.data.text), r.all.slice(0, 200));
    } }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()], run: { ...RUN, kind: 'full' } }), rn = runner(0); await go(ARGS, w, rn);
    const args = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : [];
    said('a resumed run of kind full starts seo resume without --fresh', args[1] === 'resume' && !args.includes('--fresh'), JSON.stringify(args)); }
  // reviewer 7g: a resume never gets --fresh whatever its kind (missing, import, full), and an unknown kind on a resume is not blocked
  for (const k of ['missing', 'import', 'weird']) { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()], run: { ...RUN, kind: k } }), rn = runner(0); await go(ARGS, w, rn);
    const args = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : [];
    said('a resumed run of kind ' + k + ' starts seo resume without --fresh', args[1] === 'resume' && !args.includes('--fresh'), JSON.stringify(args)); }
  // reviewer 7g: the blocked end is ONE run_end blocked, no heartbeat, no position.json, no other write
  { const w = world([{ ...RUN, kind: 'import' }]), rn = runner(0), r = await go(ARGS, w, rn);
    const writes = w.sql.filter(s => /service\.run_(end|beat|wait|step)/.test(s));
    said('an unknown kind makes exactly one run_end blocked, no run_beat, no position.json', rn.calls.length === 0 && writes.length === 1 && /service\.run_end\([^)]*'blocked'/.test(writes[0]) && !w.sql.some(s => /run_beat/.test(s)) && !existsSync(join(r.skillDir, 'site-checks', 'test-take', '.pewp', 'position.json')), JSON.stringify(w.sql.map(s => s.slice(0, 60)))); }
  for (const k of ['import', 'weird']) {
    const w = world([{ ...RUN, kind: k }]), rn = runner(0), r = await go(ARGS, w, rn);
    said('a new run of kind ' + k + ' starts no child and ends blocked with a line naming the kind', rn.calls.length === 0 && new RegExp("service\\.run_end\\('11111111[^']*'::uuid, 'w1', 'blocked', 'UNKNOWN-KIND[^\\n]*" + k).test(sqlAll(w)) && r.json && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300)); }
  // SEAM: the argv take builds, minus the node path and omnikom.mjs, is read by the REAL flag parser of the cli (lib/args.mjs, which seo run reads fresh from)
  { const { parseArgs } = await import(pathToFileURL(join(process.env.OMNIKOM_CLI_DIR ? resolve(process.env.OMNIKOM_CLI_DIR) : fileURLToPath(new URL('..', import.meta.url)), 'lib', 'args.mjs')).href);
    const got = {};
    for (const k of ['missing', 'full']) { const rn = runner(0); await go(ARGS, world([{ ...RUN, kind: k }]), rn); const argv = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : ['--none']; const p = parseArgs(argv); got[k] = { fresh: Boolean(p.flags.fresh), client: p.flags.client, pos: p.positionals.join(' ') }; }
    said('the real flag parser reads fresh false for missing and true for full from the argv take builds', got.missing && got.missing.fresh === false && got.full && got.full.fresh === true && got.full.client === 'test-take' && got.full.pos === 'seo run profile:test-take', JSON.stringify(got)); }
  // ---- GATHER-AGAIN part 2: one family = one run of kind missing with run.family; the map comes from familySteps (a fake here: no contract is read)
  const FAKE = { speed: { steps: ['psi', 'crux', 'capture'], own: ['psi', 'crux'] }, trends: { blocked: 'trends has no collector yet' } };
  const famOf = f => async name => { if (!FAKE[name]) throw new Error('not a family of the contract: ' + name); return FAKE[name]; };
  const FRUN = { ...RUN, kind: 'missing', family: 'speed' };
  { const w = world([FRUN]), rn = runner(0); await go(ARGS, w, rn, { fam: famOf() });
    const args = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : [];
    said('T1 a family run spawns seo run with --only STEPS --again OWN and no --fresh', args.join(' ') === 'seo run profile:test-take --client test-take --only psi,crux,capture --again psi,crux', JSON.stringify(args)); }
  { const w = world([{ ...FRUN, family: 'trends' }]), rn = runner(0), r = await go(ARGS, w, rn, { fam: famOf() });
    said('T2 a not-live family ends blocked with the contract reason and no child', rn.calls.length === 0 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'trends has no collector yet'/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300) + sqlAll(w).slice(-200)); }
  { const w = world([{ ...FRUN, kind: 'full' }]), rn = runner(0), r = await go(ARGS, w, rn, { fam: famOf() });
    said('T3 a family on kind full ends blocked UNKNOWN-KIND and no child', rn.calls.length === 0 && /'blocked', 'UNKNOWN-KIND/.test(sqlAll(w)), r.all.slice(0, 300) + sqlAll(w).slice(-200)); }
  { const w = world([{ ...FRUN, family: 'nowhere' }]), rn = runner(0);  await go(ARGS, w, rn, { fam: famOf() });
    said('an unknown family ends blocked with the error text and no child', rn.calls.length === 0 && /'blocked', '[^']*not a family of the contract: nowhere/.test(sqlAll(w)), sqlAll(w).slice(-200)); }
  { folder(); const w = rworld({ steps: SEEDS_STEPS, answers: [ans()], run: FRUN }), rn = runner(0); await go(ARGS, w, rn, { fam: famOf() });
    const args = rn.calls.length === 1 ? rn.calls[0].args.slice(1) : [];
    said('T4 a resumed family run spawns seo resume with --only STEPS and no --again', args.join(' ') === 'seo resume profile:test-take --client test-take --only psi,crux,capture', JSON.stringify(args)); }
  // ---- PROFILE-CONFIRM-SCREEN slice B: confirmed 'confirm.profile' answers of the run position are signed by confirm-profile.mjs before a resume
  const pa = (item, answer, o = {}) => ({ question: 'confirm.profile', item, value: { answer, ...(o.link ? { link: o.link } : {}) }, confirmed_at: '2026-12-11T10:00:00Z', confirmed_by_name: 'Test Staff Person', ...o.row });
  const prun = as => ({ ...RUN, position: { ...POS, answers: [...POS.answers, ...as] } });
  const PSTEPS = [{ step: 'seeds', state: 'done', detail: null }];
  const pcalls = w => w.approves.filter(a => /confirm-profile\.mjs$/.test(a.args[0]));
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes'), pa('p2', 'no', { link: 'https://maps.app.goo.gl/test' })]) }), rn = runner(0); await go(ARGS, w, rn);
    const c = pcalls(w).map(a => a.args.slice(2).join(' '));
    said('confirmed profile answers run confirm-profile.mjs per place with --answer, --link only when given, --by the staff name', c.length === 2 && c[0] === '--place p1 --answer yes --by Test Staff Person' && c[1] === '--place p2 --answer no --link https://maps.app.goo.gl/test --by Test Staff Person' && rn.calls.length === 1, JSON.stringify(c)); }
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes'), pa('p2', 'yes', { row: { confirmed_at: null } })]) }), rn = runner(0); await go(ARGS, w, rn);
    said('an unconfirmed profile answer is never signed (only p1 is)', pcalls(w).length === 1 && pcalls(w)[0].args[3] === 'p1', JSON.stringify(pcalls(w).map(a => a.args))); }
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes', { row: { confirmed_by_name: null } })]) }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a confirmed profile answer with no staff name ends the run blocked with a named reason, no confirm-profile call, no child', pcalls(w).length === 0 && rn.calls.length === 0 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'PROFILE-NOT-SIGNED: place p1 has a confirmed answer but no staff name/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300)); }
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes', { row: { confirmed_by_name: 'test.staff@example.test' } })]) }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a confirmed profile answer whose staff name is an email ends the run blocked, no confirm-profile call, no child', pcalls(w).length === 0 && rn.calls.length === 0 && /'blocked', 'PROFILE-NOT-SIGNED: place p1 has a confirmed answer but no staff name/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300)); }
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes')]), approve: { status: 2, stdout: 'REFUSED: no profile with a link was found for place p1' } }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a REFUSED (exit 2) of confirm-profile ends the run blocked with the REFUSED line, no child', rn.calls.length === 0 && /'blocked', 'PROFILE-NOT-SIGNED: place p1: REFUSED: no profile with a link was found for place p1'/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300)); }
  { const w = world([prun([pa('p1', 'yes')])]), rn = runner(0), calls = []; const sp = w.spawn; w.spawn = (c, a, o) => { if (c !== 'psql') calls.push(a); return sp(c, a, o); };
    await go(ARGS, w, rn); said('a new run (no step rows) signs no profile answer', calls.length === 0 && rn.calls.length === 1, JSON.stringify(calls)); }
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', undefined)]) }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a confirmed profile answer with no answer text ends the run blocked, no confirm-profile call (never --answer undefined), no child', pcalls(w).length === 0 && rn.calls.length === 0 && /'blocked', 'PROFILE-NOT-SIGNED: place p1 has a confirmed answer but no answer/.test(sqlAll(w)) && r.json.data.took[0].state === 'blocked', r.all.slice(0, 300) + JSON.stringify(pcalls(w).map(a => a.args.slice(2)))); }
  // HEAD 05:51: a run that ends blocked is not a failed take: exit 0, ok, and the run row carries 'blocked' with its reason (three kinds of block)
  { folder(); const w = rworld({ steps: PSTEPS, run: prun([pa('p1', 'yes', { row: { confirmed_by_name: null } })]) }), rn = runner(0), r = await go(ARGS, w, rn);
    said('a run blocked by PROFILE-NOT-SIGNED keeps exit 0 and ok, and run_end carries blocked with its reason', r.exit === 0 && r.json.ok === true && r.json.code === 'ok' && r.json.data.took[0].state === 'blocked' && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'PROFILE-NOT-SIGNED: [^']+'\)/.test(sqlAll(w)), r.all.slice(0, 300)); }
  { const w = world([{ ...RUN, kind: 'bogus' }]), rn = runner(0), r = await go(ARGS, w, rn);
    said('a run blocked by UNKNOWN-KIND keeps exit 0 and ok, and run_end carries blocked with its reason', r.exit === 0 && r.json.ok === true && rn.calls.length === 0 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'UNKNOWN-KIND: (?:[^']|'')+'\)/.test(w.sql.join('\n')), r.all.slice(0, 300)); }
  // THE SEAM: the real confirm-profile.mjs writes approved/profile.json from a confirmed yes
  { const skill = join(root, 's' + (n + 1)), here = join(process.env.OMNIKOM_REPO_ROOT || fileURLToPath(new URL('../../..', import.meta.url)), 'skills', 'programmatic-enterprise-web-performance', 'scripts');
    mkdirSync(skill, { recursive: true }); cpSync(here, join(skill, 'scripts'), { recursive: true }); mkdirSync(join(skill, 'schemas'), { recursive: true }); cpSync(join(here, '..', 'schemas', 'engine-parts.json'), join(skill, 'schemas', 'engine-parts.json'));   // lib-position.mjs imports ../schemas/engine-parts.json: the copy carries it
    const pewp = folder(); mkdirSync(join(pewp, 'captures', 'local'), { recursive: true });
    writeFileSync(join(pewp, 'captures', 'local', 'profile.json'), JSON.stringify({ state: 'read', name: 'TEST Plumbing', address: '1 Test St', profileUrl: 'https://www.google.com/maps/place/test' }));
    const place = { question: 'position.place', item: 'p1', value: { kind: 'branch', city: 'Testville', state: 'TS', address: '1 Test St' }, source: 'told' };
    const w = rworld({ steps: PSTEPS, run: prun([place, pa('p1', 'yes')]), real: true }), rn = runner(0), r = await go(ARGS, w, rn);
    const ap = (() => { try { return JSON.parse(readFileSync(join(pewp, 'approved', 'profile.json'), 'utf8')); } catch { return {}; } })();
    said('the real confirm-profile.mjs records the confirmed yes (approved/profile.json: answer yes, by the staff name) and the child starts', rn.calls.length === 1 && ap.answers && ap.answers.p1 && ap.answers.p1.answer === 'yes' && ap.answers.p1.by === 'Test Staff Person', JSON.stringify(ap).slice(0, 200) + r.all.slice(0, 300)); }
  // ---- PHRASESHEET: a run that waits on the phrase sheet (the seeds step) is resumed with "sheet ok": take marks it (the sheet's hash) before the child starts; invented business, real files, no database
  { const REPOROOT = process.env.OMNIKOM_REPO_ROOT || fileURLToPath(new URL('../../..', import.meta.url));
    const lib = await import(pathToFileURL(join(REPOROOT, 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'lib-phrase-sheet.mjs')).href);
    const WAIT_DETAIL = 'NEEDS-INPUT: phrase sheet ready: read it in the run documents, then press Resume';
    const SHEET_BIZ = { name: 'TEST Candle Studio', kind: 'candle-studio', vocabulary: ['soy candles'], competitors: [], locations: [{ name: 'Main', ['service' + 'Area']: ['Pinecrest'] }], credentials: { brokerage: 'TEST Candle Collective' }, audience: 'buyers and sellers' };
    const sheetFolder = () => { const pewp = folder(), tpl = lib.loadTemplates(); lib.writeSheet(pewp, lib.buildSheet(lib.intakeFromBusiness(SHEET_BIZ), tpl, [])); return pewp; };
    const okOf = pewp => { try { lib.requireSheetOk(pewp); return true; } catch { return false; } };
    { const pewp = sheetFolder(), w = rworld({ steps: [{ step: 'seeds', state: 'pending', detail: WAIT_DETAIL }], answers: [] }), rn = runner(0), before = okOf(pewp), r = await go(ARGS, w, rn);
      said('a resume of a run waiting on the phrase sheet marks "sheet ok" (the sheet is ok for the readers) and then starts seo resume', before === false && okOf(pewp) && rn.calls.length === 1 && rn.calls[0].args.slice(1).join(' ') === 'seo resume profile:test-take --client test-take' && !/service\.run_end\([^)]*'blocked'/.test(sqlAll(w)), r.all.slice(0, 300));
      writeFileSync(join(pewp, 'phrases.tsv'), readFileSync(join(pewp, 'phrases.tsv'), 'utf8').replace(/^(google\t[^\t]*\t[^\t]*\t[^\t]*\t[^\t]*\t)[^\t]*/m, '$1changed after the ok'));
      said('a sheet changed after the ok is not ok again (the hash rule holds)', okOf(pewp) === false); }
    { const pewp = sheetFolder(), w = rworld({ steps: [{ step: 'seeds', state: 'pending', detail: 'a person signs the seeds' }], answers: [] }), rn = runner(0); await go(ARGS, w, rn);
      said('a resume that does not wait on the phrase sheet marks no "sheet ok"', okOf(pewp) === false && rn.calls.length === 1); }
    { const pewp = folder(), w = rworld({ steps: [{ step: 'seeds', state: 'pending', detail: WAIT_DETAIL }], answers: [] }), rn = runner(0), r = await go(ARGS, w, rn);
      said('a resume on the phrase sheet with no sheet in the folder ends the run blocked, no child', rn.calls.length === 0 && /service\.run_end\('11111111[^']*'::uuid, 'w1', 'blocked', 'PHRASE-SHEET-NOT-OK:/.test(sqlAll(w)) && !existsSync(join(pewp, 'sheet-ok.json')), r.all.slice(0, 300)); } }
  // ---- COLLECTOR-DEPS: the locked collector packages are checked before the first run_take
  const NPM_ARGS = JSON.stringify(['ci', '--ignore-scripts', '--no-audit', '--no-fund']);
  const takeIn = async (home, over = {}) => { fx.reset(over); const w = world([RUN]), rn = runner(0); const r = await go(ARGS, w, rn).catch(e => ({ exit: -1, all: String(e) })); return { r, w, rn }; };
  const withHome = async (home, over, fn) => { const keep = env.OMNIFRAME_COLLECTOR_HOME; env.OMNIFRAME_COLLECTOR_HOME = home; try { return await fn(await takeIn(home, over)); } finally { env.OMNIFRAME_COLLECTOR_HOME = keep; } };
  { const home = mk('c-r1');
    await withHome(home, { onNpm: installAll }, ({ r, w, rn }) => said('R1 no node_modules: npm ci runs once with the four flags in the collector folder, then run_take, then the child', fx.npm.length === 1 && JSON.stringify(fx.npm[0].args) === NPM_ARGS && resolve(fx.npm[0].cwd) === resolve(home) && fx.order[0] === 'npm' && fx.order[1] === 'run_take' && r.exit === 0 && rn.calls.length === 1, JSON.stringify([fx.npm, fx.order, r.exit]))); }
  { const home = mk('c-r2a');
    await withHome(home, {}, ({ r, rn }) => said('R2 a failed npm ci ends BLOCKED with the one line, no run_take, no child', r.exit === 3 && r.json.code === 'BLOCKED' && r.json.error === 'collector dependencies not installed at ' + resolve(home) + ' (patchright missing or not 9.1.0): run npm ci in ' + resolve(home) && !fx.order.includes('run_take') && rn.calls.length === 0, r.all.slice(0, 300))); }
  { const home = mk('c-r2b');
    await withHome(home, { onNpm: cwd => { installAll(cwd); writeFileSync(join(cwd, 'node_modules', 'ghost-cursor', 'package.json'), JSON.stringify({ version: '0.0.1' })); } }, ({ r, rn }) => said('R2 an install that leaves a version off the lock ends BLOCKED naming that package, no run_take', r.exit === 3 && /\(ghost-cursor missing or not 9\.3\.0\)/.test(r.json.error || '') && !fx.order.includes('run_take') && rn.calls.length === 0, r.all.slice(0, 300))); }
  { const home = mk('c-r3', DEPS);
    await withHome(home, {}, ({ r, rn }) => said('R3 all four at the locked versions: no npm, run_take as before', fx.npm.length === 0 && fx.order[0] === 'run_take' && r.exit === 0 && r.json.data.took[0].state === 'done' && rn.calls.length === 1, JSON.stringify([fx.npm, fx.order, r.exit]))); }
  { const home = mk('c-r5');
    await withHome(home, { hashBlob: 'b'.repeat(40) }, ({ r, rn }) => said('R5 an edited lock is refused: no npm, no run_take, no child', r.exit === 3 && r.json.error === 'collector lock at ' + resolve(home) + ' differs from the committed lock: no install from an edited lock' && fx.npm.length === 0 && !fx.order.includes('run_take') && rn.calls.length === 0, r.all.slice(0, 300))); }
  { const home = mk('c-f1');   // F1: a lock edit that is staged but not committed has its blob in the index, so only the blob at HEAD tells
    await withHome(home, { hashBlob: 'd'.repeat(40), indexBlob: 'd'.repeat(40) }, ({ r, rn }) => said('F1 a staged but uncommitted lock edit is refused: no npm, no run_take, no child', r.exit === 3 && r.json.error === 'collector lock at ' + resolve(home) + ' differs from the committed lock: no install from an edited lock' && fx.npm.length === 0 && !fx.order.includes('run_take') && rn.calls.length === 0, r.all.slice(0, 300))); }
  { const home = mk('c-f2');   // F2: npm ci is given 600000 ms; a stop at the limit leaves a package missing and the second check blocks
    await withHome(home, { onNpm: installAll }, () => said('F2 npm ci is spawned with a 600000 ms timeout', fx.npm.length === 1 && fx.npm[0].timeout === 600000, JSON.stringify(fx.npm))); }
  { const home = mk('c-r4a', DEPS), home2 = mk('c-r4b');
    for (const [h, over, label] of [[home, {}, 'a good folder spawns nothing and says OK'], [home2, { onNpm: installAll }, 'a missing install runs the same npm ci once']]) {
      fx.reset(over); const r = await cli(['setup', 'collector', '--json'], { OMNIFRAME_COLLECTOR_HOME: h }, { spawn: fakeSpawn(() => ({ status: 0, stdout: '', stderr: '' })) });
      const j = JSON.parse(r.stdout);
      said('R4 setup collector: ' + label, r.exit === 0 && j.ok === true && /^OK: /.test(j.data.text) && (h === home ? fx.npm.length === 0 : fx.npm.length === 1 && JSON.stringify(fx.npm[0].args) === NPM_ARGS), r.stdout.slice(0, 300)); }
    fx.reset({ hashBlob: 'c'.repeat(40) }); const r5 = await cli(['setup', 'collector', '--json'], { OMNIFRAME_COLLECTOR_HOME: home2 }, { spawn: fakeSpawn(() => ({ status: 0, stdout: '', stderr: '' })) });
    said('R5 setup collector refuses an edited lock too', r5.exit === 3 && fx.npm.length === 0, r5.stdout.slice(0, 300)); }
  rmSync(root, { recursive: true, force: true });
}