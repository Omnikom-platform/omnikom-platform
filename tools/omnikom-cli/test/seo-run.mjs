// Tests for `omnikom seo run | resume | status | vantage` (work order 41): the manifest validator, the six states, the pre-checks, waiting steps, what "done" means,
// timeouts, the parallel / same-host / heavy rules, resume after a stop, --only/--from/--module/--fresh, the env file, and the vantage pass-through.
// Everything runs real child processes against fake step scripts (test/fixtures/seo/skill/scripts: one tiny script per behaviour) and a fake HTTP server
// that counts the requests open at once; nothing touches a real site, ~/.claude or the real heavy.mjs (a stand-in that takes no lock is used, so the
// serialisation seen here is the runner's own). Each check below has a mutant in test/mutate.mjs tagged [seo-run].
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync, mkdirSync, utimesSync, statSync, symlinkSync, unlinkSync, rmdirSync, readdirSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir, homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import http from 'node:http';
import { pidAlive } from './pid-alive.mjs';

// The skill's files the CLI loads from the repo root, so a copy of the repo that runs the CLI must hold all of them: lib-pipeline.mjs imports lib-lanes.mjs and lib-engines.mjs, so a new import there is added to this one list (run.mjs uses it too).
export const RULE_ENGINE_FILES = ['lib-pipeline.mjs', 'lib-home.mjs', 'lib-lanes.mjs', 'lib-engines.mjs', 'lib-run.mjs', 'lib-stations.mjs', 'lib-position.mjs', 'lib-run-writer.mjs', 'lib-approval-files.mjs', 'lib-family-rows.mjs', 'lib-board.mjs', 'lib-sitting.mjs', 'lib-snapwall.mjs', 'lib-main.mjs', 'lib-phrase-sheet.mjs', 'lib-industry.mjs', 'lib-ai-intents.mjs', 'phrase-templates.json'];

export async function seoRunTests({ check, cli, CLI_ROOT, REPO_ROOT, lib }) {
  const { validateManifest, covers, describe } = await lib('seo-manifest.mjs');
  const { skillDirOf, SKILL } = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'seo.mjs')).href);
  const guard = await import(pathToFileURL(join(REPO_ROOT, 'tools', 'proc-guard', 'index.mjs')).href);
  const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo');
  const heavyScript = join(FIX, 'fake-heavy.mjs');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-seo-'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (fn()) return true; await sleep(100); } return fn(); };
  const norm = p => String(p).replace(/\\/g, '/');

  // the fake client site: every request waits 250 ms and the server remembers how many were open at once
  let open = 0, max = 0;
  const server = http.createServer((req, res) => { open++; max = Math.max(max, open); setTimeout(() => { res.end('ok'); open--; }, 250); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const URL_ = `http://127.0.0.1:${server.address().port}/`;
  const HOST = '127.0.0.1';

  // manifest builders: a runnable step (S), a waiting step (W), a manifest (M); kind and maxAgeDays are required on every step (P3.4 R2)
  const S = (id, over = {}) => ({ id, module: 'm', what: `step ${id}`, script: 'scripts/ok.mjs', args: ['--id', id, '--out', `{pewp}/${id}.json`], inputs: [], outputs: [`{pewp}/${id}.json`], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: 'none', pace: null, timeoutMinutes: 1, evidence: [`{pewp}/${id}.json`], kind: 'derived', maxAgeDays: null, ...over });
  const W = (id, over = {}) => S(id, { script: null, args: [], needsBrowser: 'owner', brief: 'do it for {host}', timeoutMinutes: 0, outputs: [`{pewp}/captures/${id}.json`], evidence: [`{pewp}/captures/${id}.json`], ...over });
  const M = (...steps) => ({ version: 1, name: 't', what: 't', steps });
  const base = JSON.parse(readFileSync(join(FIX, 'skill', 'pipeline.json'), 'utf8'));

  // a fresh skill folder (a copy of the fixture one) with this manifest
  let n = 0;
  function site(manifest) {
    const dir = join(root, `s${++n}`), skill = join(dir, 'skill');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    if (manifest) writeFileSync(join(skill, 'pipeline.json'), JSON.stringify(manifest, null, 1));
    return { dir, skill, record: join(dir, 'record.jsonl'), pewp: join(skill, 'site-checks', HOST, '.pewp'), work: join(skill, 'site-checks', HOST, 'work') };
  }
  // No command may hang the file: one that does not return within the deadline ends the file with a FAIL line naming it (see the catch at the bottom)
  const DEADLINE_MS = 150000;
  const bounded = (what, p) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(`${what} did not return in ${DEADLINE_MS / 1000} s`), { seoDeadline: true })), DEADLINE_MS); })]).finally(() => clearTimeout(t)); };
  // seo run and seo resume run the skill check first (P3.4 R1): a test never reads the real skills folder, it hands a check that passes (a case may hand its own in `seo`)
  const PASS = () => ({ ok: true, problems: [] });
  const NO_MACHINE = join(root, 'no-machine.json');   // A12b2d: a run with no workspace of its own reads a machine file that is not there, never the laptop's
  const go = (s, argv, env = {}, seo = {}) => bounded(`omnikom seo ${argv.join(' ')}`, cli(['seo', ...argv], { OMNIKOM_MACHINE_FILE: NO_MACHINE, SEO_FIXTURE_RECORD: s.record, ...env }, { seo: { skillDir: s.skill, heavyScript, skillCheck: PASS, defaultEnvFile: join(root, 'no-secrets', 'api-keys.env'), ...seo } }));
  const run = (s, extra = [], env, seo) => go(s, ['run', URL_, '--client', 'demo', '--json', ...extra], env, seo);
  const resume = (s, extra = [], env, seo) => go(s, ['resume', URL_, '--json', ...extra], env, seo);
  const status = (s, extra = []) => go(s, ['status', URL_, '--json', ...extra]);
  const rec = s => (existsSync(s.record) ? readFileSync(s.record, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const starts = (s, id) => rec(s).filter(r => r.id === id && r.event === 'start').length;
  const row = (r, id) => r.json.data.steps.find(x => x.id === id);
  const states = r => Object.fromEntries(r.json.data.steps.map(x => [x.id, x.state]));
  const span = (s, id) => { const x = rec(s).filter(r => r.id === id); return { a: x.find(r => r.event === 'start').t, b: x.find(r => r.event === 'end').t }; };
  const overlap = (x, y) => x.a < y.b && y.a < x.b;
  const touch = (file, msFromNow) => { const t = new Date(Date.now() + msFromNow); utimesSync(file, t, t); };
  const has = (problems, text) => problems.some(p => p.includes(text));

  const REAL_SC = join(REPO_ROOT, ...SKILL, 'site-checks'), scList = () => (existsSync(REAL_SC) ? readdirSync(REAL_SC).sort().join('|') : '');
  const scBefore = scList();
  try {
    // ================================================================ the business position: position.json, switches.json, run-key.json as the old fallback, the POSITION line [beta-position]
    {
      const NOLINE = 'POSITION: not given (site from the url; profile and reach unknown; every part ON; write it with position.mjs)';
      const EP = JSON.parse(readFileSync(join(REPO_ROOT, ...SKILL, 'schemas', 'engine-parts.json'), 'utf8'));
      // these cases are about the position rules: they run on a copy of the parts list with the beta keys of part maps taken off (Maps is not in the beta: its lines are MB in test-position.mjs, and with the key on the grid steps are never ON)
      const EPF = join(tmpdir(), 'pewp-seo-run-parts-' + randomBytes(4).toString('hex') + '.json'), EPF_BEFORE = process.env.PEWP_ENGINE_PARTS;
      writeFileSync(EPF, JSON.stringify(EP.map(p => { if (p.id !== 'maps') return p; const { beta, betaWhy, ...rest } = p; return rest; }))); process.env.PEWP_ENGINE_PARTS = EPF;
      const jf = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
      const dat = r => (r.json && r.json.data) || {}, err = r => (r.json && r.json.error) || '';
      const st = r => (dat(r).steps ? states(r) : {});
      const put = (x, name, body) => { mkdirSync(x.pewp, { recursive: true }); writeFileSync(join(x.pewp, name), JSON.stringify(body, null, 1)); };
      const PL = profile => ({ id: 'p1', kind: 'branch', city: 'Testville', state: 'TX', address: '1 Test St', profile });
      const FULL = { site: URL_, reach: 'local', places: [PL('https://maps.example/test')] };
      const FAR = { ...FULL, reach: 'online', places: [{ ...PL('https://maps.example/test'), kind: 'served', address: null }] };   // MAPS-PLACE: a branch makes a business local, so a not-local position holds a served city only
      const wrap = position => ({ position, answers: [] });
      const SN = ['site-none'], NL = ['not-local'];
      const MA = () => M(S('snapshot', { skipWhen: SN }), S('checker', { skipWhen: SN, dependsOn: ['snapshot'] }), S('city-centres', { skipWhen: NL }), S('local-grid-plan', { skipWhen: NL, dependsOn: ['city-centres'] }),
        S('maps-read', { dependsOn: ['local-grid-plan'], inputs: ['{pewp}/local-grid-plan.json'], unlessSkipped: { '{pewp}/local-grid-plan.json': 'local-grid-plan' } }), S('local-read', { dependsOn: ['maps-read'] }), S('ai-prompt'));
      const SW = (part, mode, reason = 'staff decided this part') => ({ part, mode, reason, by_staff: 'staff-1', at: '2026-12-04T10:00:00Z' });
      const ALL_RUN = { snapshot: 'RUN', checker: 'RUN', 'city-centres': 'RUN', 'local-grid-plan': 'RUN', 'maps-read': 'RUN', 'local-read': 'RUN', 'ai-prompt': 'RUN' };
      const rowx = (r, id) => (dat(r).steps ? row(r, id) : {}), ln = r => String((dat(r).position || {}).line || ''), SJ = (x, id) => jf(join(x.pewp, 'skipped', id + '.json'));
      let x = site(MA()), r = await run(x);
      const lg0 = jf(join(x.pewp, 'seo-run.json')) || {}, tx0 = await go(site(MA()), ['run', URL_, '--client', 'demo']);
      check('seo position: a url run with no position.json and no run-key says "' + NOLINE.slice(0, 40) + '..." as its first line, in the JSON, in the run log, and every step runs (nothing is guessed) [beta-position]', r.exit === 0 && JSON.stringify(st(r)) === JSON.stringify(ALL_RUN) && ln(r) === NOLINE && (dat(r).position || {}).state === 'not given' && lg0.position === NOLINE && tx0.stdout.split('\n')[0] === NOLINE, JSON.stringify([dat(r).position, tx0.stdout.split('\n')[0]]));
      x = site(MA()); put(x, 'position.json', wrap({ ...FULL, places: [PL('none')] })); r = await run(x);
      check('seo position: profile-none turns off no whole step (the own-listing half is the step\'s to say), the line says it was read from position.json and names the finding [beta-position]', r.exit === 0 && JSON.stringify(st(r)) === JSON.stringify(ALL_RUN) && ln(r).startsWith('POSITION: given from position.json') && ln(r).includes('profile-none') && JSON.stringify((dat(r).position || {}).findings) === JSON.stringify([{ rule: 'profile-none', text: 'has no Google business profile' }]), JSON.stringify(dat(r).position));
      x = site(MA()); put(x, 'position.json', wrap(FAR)); r = await run(x);
      check('seo position: not-local skips the steps whose skipWhen names it, never starts them, and the step that read their output runs (unlessSkipped holds for every rule) [beta-position]', r.exit === 0 && JSON.stringify(st(r)) === JSON.stringify({ ...ALL_RUN, 'city-centres': 'SKIPPED', 'local-grid-plan': 'SKIPPED' }) && starts(x, 'city-centres') === 0 && starts(x, 'local-grid-plan') === 0 && starts(x, 'maps-read') === 1 && rowx(r, 'city-centres').rule === 'not-local' && rowx(r, 'city-centres').detail === 'SKIPPED: the business is not local (position.reach is not local and it has no branch) (position.json)', JSON.stringify(st(r)) + ' ' + rowx(r, 'city-centres').detail);
      check('seo position: the skipped file of a rule names the rule, the reason and where the position came from [beta-position]', JSON.stringify(SJ(x, 'city-centres')) === JSON.stringify({ id: 'city-centres', rule: 'not-local', reason: 'the business is not local (position.reach is not local and it has no branch)', key: URL_, source: 'position.json' }) && !SJ(x, 'snapshot'), JSON.stringify(SJ(x, 'city-centres')));
      x = site(M(S('capture-maps', { skipWhen: NL, heavy: true, lane: ['desktop', 'request'] }))); put(x, 'position.json', wrap(FAR)); r = await run(x);
      check('seo position: not-local skips a heavy capture-maps by rule: SKIPPED, never started, no heavy.mjs call, the rule and the detail named [maps-not-local]', r.exit === 0 && st(r)['capture-maps'] === 'SKIPPED' && starts(x, 'capture-maps') === 0 && rec(x).filter(q => q.id === 'heavy').length === 0 && rowx(r, 'capture-maps').rule === 'not-local' && rowx(r, 'capture-maps').detail === 'SKIPPED: the business is not local (position.reach is not local and it has no branch) (position.json)', JSON.stringify(rowx(r, 'capture-maps')));
      x = site(MA()); put(x, 'position.json', wrap({ ...FULL, site: 'none' })); r = await run(x);
      check('seo position: site-none from position.json skips the site steps with the old sentence and its source [beta-position]', r.exit === 0 && JSON.stringify(st(r)) === JSON.stringify({ ...ALL_RUN, snapshot: 'SKIPPED', checker: 'SKIPPED' }) && rowx(r, 'snapshot').detail === 'SKIPPED: the client has no site (position.json)' && starts(x, 'snapshot') === 0, JSON.stringify(st(r)) + ' ' + rowx(r, 'snapshot').detail);
      x = site(MA()); put(x, 'run-key.json', { key: URL_, client: 'demo', site: 'none' }); r = await run(x);
      const lgOld = jf(join(x.pewp, 'seo-run.json')) || {};
      check('seo position: a folder with a run-key site none and no position.json (an old run) still fires site-none, and the first line says where it was read from [beta-position]', r.exit === 0 && st(r).snapshot === 'SKIPPED' && st(r).checker === 'SKIPPED' && ln(r).startsWith('POSITION: site: none, read from run-key.json (old run folder)') && lgOld.position === ln(r) && rowx(r, 'snapshot').detail === 'SKIPPED: the client has no site (run-key.json)', JSON.stringify([dat(r).position, rowx(r, 'snapshot').detail]));
      x = site(MA()); put(x, 'run-key.json', { key: URL_, client: 'demo', site: 'none' }); put(x, 'position.json', wrap({ ...FULL, site: 'none' })); r = await run(x);
      check('seo position: run-key and position.json that agree (both site none) run, and position.json is the source named [beta-position]', r.exit === 0 && st(r).snapshot === 'SKIPPED' && ln(r).startsWith('POSITION: given from position.json') && rowx(r, 'snapshot').detail === 'SKIPPED: the client has no site (position.json)', JSON.stringify(dat(r).position));
      x = site(MA()); put(x, 'run-key.json', { key: URL_, client: 'demo', site: 'none' }); put(x, 'position.json', wrap({ ...FULL, site: 'https://other.example/' })); r = await run(x);
      check('seo position: run-key says site none and position.json says a url: exit 2 naming both files and both values, nothing started, no run log (neither wins silently) [beta-position]', r.exit === 2 && err(r).includes('position.json') && err(r).includes('run-key.json') && err(r).includes('https://other.example/') && err(r).includes('"none"') && rec(x).length === 0 && !existsSync(join(x.pewp, 'seo-run.json')), r.all.slice(0, 400));
      const x2 = site(MA()); put(x2, 'run-key.json', { key: 'http://another.example/', client: 'demo', site: 'none' }); put(x2, 'position.json', wrap(FULL)); const r2 = await run(x2);
      check('seo position: a run-key of another key is not a fact about this run, so it never conflicts with position.json [beta-position]', r2.exit === 0 && JSON.stringify(st(r2)) === JSON.stringify(ALL_RUN), r2.all.slice(0, 300));
      // the manager's switches
      x = site(MA()); put(x, 'position.json', wrap({ ...FULL, site: 'none' })); put(x, 'switches.json', [SW('site-checks', 'on', 'the site went live last week')]); r = await run(x);
      check('seo position: a part ON by the manager over site-none, with no url given, makes its steps BLOCKED naming the question; they never start and the other site steps are not asked for [beta-position]', r.exit === 0 && st(r).snapshot === 'BLOCKED' && st(r).checker === 'BLOCKED' && rowx(r, 'snapshot').detail.includes('needs position.site: give the live url') && starts(x, 'snapshot') === 0 && starts(x, 'checker') === 0, JSON.stringify(st(r)) + ' ' + rowx(r, 'snapshot').detail);
      check('seo run: a BLOCKED row whose reason is plain words gets the BLOCKED: prefix once in its quoted line, and the line is the one the status table prints [seo-run]', rowx(r, 'snapshot').line === 'BLOCKED: ' + rowx(r, 'snapshot').reason && /^BLOCKED: needs position\.site/.test(rowx(r, 'snapshot').line) && !/^BLOCKED: BLOCKED:/.test(rowx(r, 'snapshot').line), JSON.stringify(rowx(r, 'snapshot')));
      const AI = EP.find(p => p.id === 'ai').steps[0];
      x = site(MA()); put(x, 'position.json', wrap(FULL)); put(x, 'switches.json', [SW('ai', 'off', 'the owner asked us not to ask the assistants')]); r = await run(x);
      check('seo position: a part OFF by the manager skips the steps only that part serves, the row says OFF BY MANAGER with the reason, and the file says rule manager [beta-position]', AI === 'ai-prompt' && r.exit === 0 && st(r)['ai-prompt'] === 'SKIPPED' && rowx(r, 'ai-prompt').detail === 'SKIPPED: OFF BY MANAGER: the owner asked us not to ask the assistants' && (SJ(x, 'ai-prompt') || {}).rule === 'manager' && st(r).snapshot === 'RUN' && starts(x, 'ai-prompt') === 0, JSON.stringify(st(r)) + ' ' + rowx(r, 'ai-prompt').detail);
      x = site(M(S('forums'), S('ai-prompt'))); put(x, 'position.json', wrap(FULL)); r = await run(x);
      check('seo beta: forums is SKIPPED by the beta key (Reddit is not in the beta), never started, no key pre-check; the file says rule beta and source engine-parts.json; ai-prompt runs [beta-position]', r.exit === 0 && st(r).forums === 'SKIPPED' && st(r)['ai-prompt'] === 'RUN' && starts(x, 'forums') === 0 && rowx(r, 'forums').detail.startsWith('SKIPPED: Reddit is not in the beta') && rowx(r, 'forums').detail.endsWith('(engine-parts.json)') && (SJ(x, 'forums') || {}).rule === 'beta' && (SJ(x, 'forums') || {}).source === 'engine-parts.json', JSON.stringify(st(r)) + ' ' + rowx(r, 'forums').detail);
      x = site(MA()); put(x, 'position.json', wrap(FULL)); put(x, 'switches.json', [{ part: 'ai', mode: 'auto', reason: 'never stored' }]); r = await run(x);
      check('seo position: a switches.json that the engine refuses (a row with mode auto) is exit 2 naming the file, nothing started [beta-position]', r.exit === 2 && err(r).includes('switches') && err(r).includes('auto') && rec(x).length === 0, r.all.slice(0, 300));
      // RL-BETA-SKIP: an input whose every writer is OFF in this run's plan does not block its reader; a writer that is ON and wrote nothing still does
      x = site(M(S('forums', { outputs: ['{pewp}/made.json'], evidence: ['{pewp}/made.json'] }), S('consumer', { inputs: ['{pewp}/made.json', '{pewp}/held.json'], dependsOn: ['forums'] }))); put(x, 'position.json', wrap(FULL)); put(x, 'held.json', { rows: [1] }); r = await run(x);
      check('seo beta: a reader whose only writer is OFF by the beta key (forums) runs with the input missing [RL-BETA-SKIP]', r.exit === 0 && st(r).forums === 'SKIPPED' && st(r).consumer === 'RUN' && starts(x, 'forums') === 0 && starts(x, 'consumer') === 1, JSON.stringify(st(r)) + ' ' + JSON.stringify(rowx(r, 'consumer')));
      x = site(M(S('forums', { outputs: ['{pewp}/made.json'], evidence: ['{pewp}/made.json'] }), S('consumer', { inputs: ['{pewp}/made.json'], dependsOn: ['forums'] }))); put(x, 'position.json', wrap(FULL)); r = await run(x);
      check('seo beta: a reader whose every input only a barred reader could have written is SKIPPED "nothing held", never BLOCKED, never started [CHAIN-1]', r.exit === 0 && st(r).consumer === 'SKIPPED' && rowx(r, 'consumer').detail.startsWith('SKIPPED: nothing held') && starts(x, 'consumer') === 0, JSON.stringify(st(r)) + ' ' + JSON.stringify(rowx(r, 'consumer')));
      x = site(M(S('ai-prompt', { script: 'scripts/skipped.mjs', outputs: ['{pewp}/made.json'], evidence: ['{pewp}/made.json'] }), S('consumer', { inputs: ['{pewp}/made.json'], dependsOn: ['ai-prompt'] }))); put(x, 'position.json', wrap(FULL)); r = await run(x);
      check('seo beta: a reader whose writer is ON but wrote nothing is still BLOCKED naming the file and the writer, and never starts [RL-BETA-SKIP]', st(r).consumer === 'BLOCKED' && rowx(r, 'consumer').detail.includes('made.json (written by ai-prompt)') && starts(x, 'consumer') === 0, JSON.stringify(st(r)) + ' ' + JSON.stringify(rowx(r, 'consumer')));
      // a new slug run
      const SLUGX = site(MA()), pkr = await go(SLUGX, ['run', 'profile:demo', '--client', 'demo', '--json']), pdir = join(SLUGX.skill, 'site-checks', 'demo', '.pewp');
      const pj = jf(join(pdir, 'position.json')), rk = jf(join(pdir, 'run-key.json'));
      check('seo position: a new slug run with no site writes position.json {site none} through the position and writes no "site" into run-key.json [beta-position]', pkr.exit === 0 && JSON.stringify(pj) === JSON.stringify({ position: { site: 'none' }, answers: [] }) && rk && rk.key === 'profile:demo' && !('site' in rk) && String((jf(join(pdir, 'seo-run.json')) || {}).position).startsWith('POSITION: given from position.json'), JSON.stringify([pj, rk]));
      const own = { position: { site: 'none', reach: 'online', places: [] }, answers: [{ question: 'position.reach', value: 'online' }] };
      writeFileSync(join(pdir, 'position.json'), JSON.stringify(own)); await go(SLUGX, ['run', 'profile:demo', '--client', 'demo', '--json']);
      check('seo position: a second slug run leaves a position.json that staff wrote as it is [beta-position]', JSON.stringify(jf(join(pdir, 'position.json'))) === JSON.stringify(own), JSON.stringify(jf(join(pdir, 'position.json'))));
      const SLUGY = site(MA()), pdirY = join(SLUGY.skill, 'site-checks', 'demo', '.pewp'); mkdirSync(pdirY, { recursive: true }); writeFileSync(join(pdirY, 'position.json'), JSON.stringify(wrap(FULL))); writeFileSync(join(pdirY, 'run-key.json'), JSON.stringify({ key: 'profile:demo', client: 'demo' }));
      const ky = await go(SLUGY, ['run', 'profile:demo', '--client', 'demo', '--json']);
      check('seo position: a slug run (the key says no site) over a position.json that names a url is exit 2 naming both, nothing started [beta-position-last]', ky.exit === 2 && (ky.json && ky.json.error || '').includes('profile:demo') && (ky.json && ky.json.error || '').includes(URL_) && (ky.json && ky.json.error || '').includes('position.json') && rec(SLUGY).length === 0, ky.all.slice(0, 300));
      if (EPF_BEFORE === undefined) delete process.env.PEWP_ENGINE_PARTS; else process.env.PEWP_ENGINE_PARTS = EPF_BEFORE; rmSync(EPF, { force: true });
    }
    // JOB-13 A12b2d: with no workspace the data falls back to the engine folder; a test hands its own skill folder, so the run lands there and never in the repository's skill
    {
      const x = site(M(S('a'))), r = await run(x), lf = String((r.json && r.json.data && r.json.data.logFile) || '');
      check('A12b2d: a seo run with a test skillDir and no workspace writes under that skillDir and nothing under the worktree skill', r.exit === 0 && norm(lf).startsWith(norm(x.skill) + '/') && existsSync(join(x.skill, 'site-checks', HOST, '.pewp', 'seo-run.json')) && scList() === scBefore, `exit ${r.exit} log ${lf} before [${scBefore}] after [${scList()}]`);
    }
    // ENGINE-F9: the REAL manifest's verify, verify-ai and client-copy (the kind of each step and the links among them) on a fixture skill: verify is a program step the
    // runner runs (never WAITING for AI), and client-copy runs after verify while verify-ai waits for AI (no session here: the hardest case of ai off)
    {
      const RM = JSON.parse(readFileSync(join(REPO_ROOT, ...SKILL, 'pipeline.json'), 'utf8')), ids = ['verify', 'verify-ai', 'client-copy'];
      const like = id => { const r = RM.steps.find(s => s.id === id) || {}, dependsOn = (r.dependsOn || []).filter(d => ids.includes(d)); return r.script ? S(id, { dependsOn, needsAi: r.needsAi }) : W(id, { dependsOn, needsBrowser: 'none', needsAi: r.needsAi ?? true }); };
      const vx = site(M(...ids.map(like))), r = await run(vx), st = r.json && r.json.data ? states(r) : {};
      check('ENGINE-F9: with the real manifest links, verify is RUN (a program step, not WAITING for AI) and client-copy is RUN after it while verify-ai is WAITING', st.verify === 'RUN' && st['client-copy'] === 'RUN' && st['verify-ai'] === 'WAITING', JSON.stringify(st) + ' exit ' + r.exit);
    }
    // GRID-HOME: the CLI runner builds a step's command from the REAL pipeline.json with {data} = the client's run home; the real script, run with that command, must read and write that home and never the engine folder
    {
      const { makeVars, substitute } = await lib('seo-manifest.mjs'), { dataOf } = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'seo.mjs')).href);
      const SK = join(REPO_ROOT, ...SKILL), manifest = JSON.parse(readFileSync(join(SK, 'pipeline.json'), 'utf8')), GK = 'profile:acme';
      const gridStep = id => {
        const ws = join(root, 'grid-' + id), engine = join(ws, 'engine'), home = join(ws, 'clients', 'c1', 'site-checks', 'acme'), pewp = join(home, '.pewp');
        mkdirSync(engine, { recursive: true }); mkdirSync(pewp, { recursive: true });
        const env = { ...process.env, PEWP_WORKSPACE_DIR: ws, PEWP_ENGINE_DIR: engine }, st = manifest.steps.find(s => s.id === id);
        const data = dataOf(GK, env, engine), args = st ? substitute(st.args, makeVars({ url: GK, client: 'c1', skillDir: SK, data })) : [];
        const run = () => { const r = spawnSync(process.execPath, [join(SK, st.script), ...args], { env, encoding: 'utf8', timeout: 60000 }); return { out: String(r.stdout || '') + String(r.stderr || ''), exit: r.status, args }; };
        return { ws, engine, home, pewp, run, data };
      };
      const put2 = (file, o) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, JSON.stringify(o)); };
      const noEngineSc = g => !existsSync(join(g.engine, 'site-checks'));
      let g = gridStep('local-grid-import');
      put2(join(g.pewp, 'business.json'), { kind: 'plumber', name: 'Acme Plumbing', domain: 'acme.example', market: { country: 'US', language: 'en' }, locations: [{ name: 'Austin, TX' }] });
      put2(join(g.pewp, 'captures', 'local', 'grid', 'c1.json'), { query: 'plumber austin', point: { lat: 30.27, lng: -97.74 }, results: [] });
      let r = g.run();
      check('GRID-HOME G1: local-grid-import, built the CLI way from the real manifest, finds the grid capture in the client home (no "no grid captures" line)', !/no grid captures/.test(r.out) && noEngineSc(g), JSON.stringify(r.args) + ' ' + r.out.slice(0, 300));
      g = gridStep('ai-prompt');
      put2(join(g.pewp, 'business.json'), { kind: 'plumber', name: 'Acme Plumbing', domain: 'acme.example', market: { country: 'US', language: 'en' }, locations: [{ name: 'Austin, TX' }], services: ['drain cleaning'], prep: { company: 'Acme Plumbing', audiences: [{ label: 'homeowners', buy: 'hire a plumber', sell: 'sell a house' }], services: ['drain cleaning'] } });
      r = g.run();
      check('GRID-HOME G2: ai-prompt, built the CLI way, writes research/ai-oneshot-prompt.json in the client home and creates no site-checks folder under the engine', existsSync(join(g.pewp, 'research', 'ai-oneshot-prompt.json')) && noEngineSc(g), JSON.stringify(r.args) + ' ' + r.out.slice(0, 300));
      g = gridStep('index-import');
      put2(join(g.pewp, 'captures', 'index', 'google.json'), { engine: 'google', query: 'site:acme.example', capturedAt: new Date().toISOString(), browser: "owner's Edge", resultCountText: 'About 12 results', resultCount: 12, listedUrls: ['https://acme.example/'] });
      r = g.run();
      check('GRID-HOME G5: index-import, built the CLI way, writes research/index.json in the client home from captures/index/google.json', existsSync(join(g.pewp, 'research', 'index.json')) && noEngineSc(g), JSON.stringify(r.args) + ' ' + r.out.slice(0, 300));
    }
    // GRID-HOME G4b: a key held by a client folder AND an engine folder is refused (Blocked, exit 3), the line names both paths, no step starts, nothing is written
    {
      const x = site(M(S('a'))), ws = join(root, 'g4b-ws'), cdir = join(ws, 'clients', 'acme', 'site-checks', HOST), edir = join(x.skill, 'site-checks', HOST);
      mkdirSync(cdir, { recursive: true }); mkdirSync(edir, { recursive: true });
      const before = scList(), r = await run(x, [], { PEWP_WORKSPACE_DIR: ws }), txt = String(r.all).replace(/\\+/g, '/').toLowerCase();
      const tree = d => readdirSync(d, { recursive: true }).length;
      check('GRID-HOME G4b: omnikom seo on a key with two run homes is BLOCKED (the line names both paths), exit 3, no step started, nothing written', r.exit === 3 && txt.includes(norm(cdir).slice(-24).toLowerCase()) && txt.includes(norm(edir).slice(-24).toLowerCase()) && rec(x).length === 0 && tree(cdir) === 0 && tree(edir) === 0 && scList() === before, r.exit + ' ' + r.all.slice(0, 400));
    }
    // ================================================================ the validator (the skill's engine: seo-manifest.mjs only re-exports it)
    const vopts = { skillDir: join(FIX, 'skill'), repoRoot: REPO_ROOT };
    const vsentences = (m, o = vopts) => { try { return validateManifest(m, o).problems.map(describe); } catch (e) { return [`threw: ${e.message}`]; } };   // a throw is a red check, not a crash
    check('seo validator: the fixture manifest is valid', vsentences(base).length === 0, vsentences(base).join(' | '));
    const broke = fn => { const m = structuredClone(base); fn(m); return vsentences(m); };
    const step = (m, id) => m.steps.find(x => x.id === id);
    let p;
    p = broke(m => { m.extra = 1; });
    check('seo validator: an unknown key at the top is refused', has(p, "unknown key 'extra'"), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').colour = 'red'; });
    check('seo validator: an unknown key in a step is refused', has(p, "unknown key 'colour'"), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').args.push('{nope}'); });
    check('seo validator: an unknown placeholder is refused', has(p, '{nope}'), p.join(' | '));
    p = broke(m => { step(m, 'fx-wait').brief = 'go to {where}'; });
    check('seo validator: an unknown placeholder in a brief is refused', has(p, '{where}'), p.join(' | '));
    p = broke(m => { step(m, 'fx-read').dependsOn = ['ghost']; });
    check('seo validator: a dependsOn id that is no step is refused', has(p, "dependsOn 'ghost' is not a step"), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').engines = ['google', 'bing', 'commoncrawl']; });
    check('seo validator: engines naming known engines (google, bing, commoncrawl) are accepted [stops]', p.length === 0, p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').engines = ['yahoo']; });
    check('seo validator: an unknown engine is refused and named [stops]', has(p, "engines holds 'yahoo'"), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').engines = 'google'; });
    check('seo validator: engines must be a list [stops]', has(p, 'engines must be a list of strings'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').dependsOn = ['fx-read']; });
    check('seo validator: a dependency cycle is refused and named', has(p, 'dependency cycle: fx-ok -> fx-read -> fx-ok') || has(p, 'dependency cycle: fx-read -> fx-ok -> fx-read'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').dependsOn = ['fx-ok']; });
    check('seo validator: a step that depends on itself is a cycle', has(p, 'dependency cycle: fx-ok -> fx-ok'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').script = 'scripts/nope.mjs'; });
    check('seo validator: a script that does not exist is refused', has(p, "script 'scripts/nope.mjs' does not exist"), p.join(' | '));
    p = broke(m => { step(m, 'fx-wait').script = 'scripts/ok.mjs'; });
    check('seo validator: a script on a waiting step is refused', has(p, 'waiting step') && has(p, 'script null'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').script = null; });
    check('seo validator: a runnable step with no script is refused', has(p, 'needs a script'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').needsBrowser = 'robot'; });
    check('seo validator: a bad needsBrowser is refused', has(p, 'needsBrowser must be one of'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').hits = 'everyone'; });
    check('seo validator: a bad hits value is refused', has(p, 'hits must be client, none or third-party:<name>'), p.join(' | '));
    p = broke(m => { delete step(m, 'fx-ok').timeoutMinutes; });
    check('seo validator: a missing timeout is refused', has(p, 'timeoutMinutes is missing'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').timeoutMinutes = 0; });
    check('seo validator: a timeout of 0 on a step a script runs is refused', has(p, 'timeout above 0'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').evidence = ['{pewp}/elsewhere.json']; });
    check('seo validator: evidence that is neither inside an output nor an input is refused', has(p, 'neither inside an output nor an input'), p.join(' | '));
    p = broke(m => { m.steps.push({ ...step(m, 'fx-ok') }); });
    check('seo validator: a step id used twice is refused', has(p, "step id 'fx-ok' is used twice"), p.join(' | '));
    p = broke(m => { step(m, 'fx-partial').exit = { 4: 'maybe' }; });
    check('seo validator: an exit override that names no state is refused', has(p, 'exit 4 must start with'), p.join(' | '));
    p = broke(m => { m.steps.push(S('vant', { script: 'scripts/vantage.mjs', args: ['start'], outputs: ['{pewp}/vantage.json'], evidence: ['{pewp}/vantage.json'] })); });
    check('seo validator: a step that calls vantage start is refused (a run only reads its status)', has(p, 'never call vantage start'), p.join(' | '));
    p = broke(m => { step(m, 'fx-wait').brief = ''; });
    check('seo validator: a waiting step needs a brief', has(p, 'needs a brief'), p.join(' | '));
    p = broke(m => { step(m, 'fx-ok').colour = 1; step(m, 'fx-read').dependsOn = ['ghost']; delete step(m, 'fx-fail').timeoutMinutes; });
    check('seo validator: three faults are three problems, all listed', p.length === 3 && has(p, 'colour') && has(p, 'ghost') && has(p, 'timeoutMinutes'), p.join(' | '));
    check('seo covers: a folder covers what is inside it, a glob names its files, and a sibling is not covered', covers('{pewp}/a/', '{pewp}/a/*.json') && covers('{pewp}/*/x.json', '{pewp}/a/x.json') && !covers('{pewp}/a/', '{pewp}/b/x.json'));

    // ---- the command refuses a bad or missing manifest before it starts anything
    let s = site(); let r;
    writeFileSync(join(s.skill, 'pipeline.json'), JSON.stringify((() => { const m = structuredClone(base); m.steps[0].colour = 1; m.steps[1].dependsOn = ['ghost']; delete m.steps[5].timeoutMinutes; return m; })()));
    r = await go(s, ['run', URL_, '--client', 'demo']);
    check('seo run: an invalid manifest exits 2 and lists every problem, and no step starts', r.exit === 2 && r.stdout.startsWith('ERROR the manifest ') && r.stdout.includes('invalid (3 problems)') && r.stdout.includes('colour') && r.stdout.includes('ghost') && r.stdout.includes('timeoutMinutes') && rec(s).length === 0 && !existsSync(s.pewp), r.all.slice(0, 500));
    r = await go(s, ['status', URL_]);
    check('seo status: an invalid manifest exits 2 as well', r.exit === 2 && r.stdout.includes('invalid'), r.all.slice(0, 300));
    s = site(); rmSync(join(s.skill, 'pipeline.json'));
    r = await go(s, ['status', URL_]);
    check('seo status: no manifest exits 2 and names where it looked', r.exit === 2 && r.stdout.includes('the manifest is not at') && r.stdout.includes('pipeline.json') && r.stdout.includes(norm(s.skill)), r.all.slice(0, 300));

    // ---- the manifest is the repository's copy: the default skill folder is <repo>/skills/programmatic-enterprise-web-performance, never ~/.claude
    const def = norm(skillDirOf({}));
    check('seo: the default skill folder is the repository\'s, not under ~/.claude', def === norm(join(REPO_ROOT, ...SKILL)) && !def.includes('/.claude/') && !def.toLowerCase().startsWith(norm(homedir()).toLowerCase() + '/.claude'), def);
    const fakeRepo = join(root, 'repo');
    mkdirSync(join(fakeRepo, 'skills', SKILL[1], 'scripts'), { recursive: true });
    writeFileSync(join(fakeRepo, 'skills', SKILL[1], 'scripts', 'ok.mjs'), '// x\n');
    const withLeadEndpoint = dir => { mkdirSync(join(dir, 'factory', 'worker'), { recursive: true }); cpSync(join(REPO_ROOT, 'factory', 'worker', 'lead-endpoint.mjs'), join(dir, 'factory', 'worker', 'lead-endpoint.mjs')); };   // lib/sign.mjs imports it from the repository at load
    withLeadEndpoint(fakeRepo);
    for (const f of RULE_ENGINE_FILES) cpSync(join(REPO_ROOT, ...SKILL, 'scripts', f), join(fakeRepo, 'skills', SKILL[1], 'scripts', f));   // the CLI takes the rule engine from the repository at load
    mkdirSync(join(fakeRepo, 'skills', SKILL[1], 'schemas'), { recursive: true }); cpSync(join(REPO_ROOT, ...SKILL, 'schemas', 'engine-parts.json'), join(fakeRepo, 'skills', SKILL[1], 'schemas', 'engine-parts.json'));   // lib-position.mjs imports ../schemas/engine-parts.json
    writeFileSync(join(fakeRepo, 'skills', SKILL[1], 'pipeline.json'), JSON.stringify(M(S('only-in-repo-copy'))));
    const sub = await new Promise(res => {
      const c = spawn(process.execPath, [join(CLI_ROOT, 'omnikom.mjs'), 'seo', 'status', URL_, '--json'], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, OMNIKOM_REPO_ROOT: fakeRepo }, windowsHide: true });
      let out = ''; c.stdout.on('data', d => { out += d; }); c.on('close', code => res({ code, out }));
      setTimeout(() => c.kill(), 30000);
    });
    let subJson = null; try { subJson = JSON.parse(sub.out); } catch { /* reported below */ }
    check('seo status: with OMNIKOM_REPO_ROOT the manifest is that repository\'s copy (its only step, none of the ~/.claude draft)', subJson && subJson.data && subJson.data.steps.map(x => x.id).join() === 'only-in-repo-copy' && !subJson.data.steps.some(x => x.id === 'doctor'), sub.out.slice(0, 300));

    // ================================================================ the six states, quoting and the log
    s = site();
    r = await run(s);
    const st = states(r);
    check('seo run: each of the six states appears (RUN, SKIPPED, BLOCKED, WAITING, PARTIAL, FAILED) and dependents of a stopped step are BLOCKED', JSON.stringify(st) === JSON.stringify({ 'fx-ok': 'RUN', 'fx-read': 'RUN', 'fx-blocked': 'BLOCKED', 'fx-skipped': 'SKIPPED', 'fx-partial': 'PARTIAL', 'fx-fail': 'FAILED', 'fx-wait': 'WAITING', 'fx-after': 'BLOCKED', 'fx-after-fail': 'BLOCKED' }), JSON.stringify(st));
    check('seo run: exit 1 when a step FAILED, code SEO-FAILED, failed 1', r.exit === 1 && r.json.code === 'SEO-FAILED' && r.json.data.failed === 1, r.all.slice(0, 300));
    check('seo run: a BLOCKED exit 3 quotes the script\'s last line verbatim', row(r, 'fx-blocked').line === 'BLOCKED: the key is not set | unblocks: set the key' && row(r, 'fx-blocked').detail === row(r, 'fx-blocked').line && row(r, 'fx-blocked').exit === 3, JSON.stringify(row(r, 'fx-blocked')));
    check('seo run: a SKIPPED exit 4 quotes the script\'s last line verbatim', row(r, 'fx-skipped').line === 'SKIPPED: nothing to compare against yet' && row(r, 'fx-skipped').detail === row(r, 'fx-skipped').line, JSON.stringify(row(r, 'fx-skipped')));
    check('seo run: a step that exits 0 with a PARTIAL: last line is PARTIAL (no exit map: the manifest\'s exit is not read), with the script\'s own last line', row(r, 'fx-partial').exit === 0 && row(r, 'fx-partial').line === 'PARTIAL: read 10 of 25' && row(r, 'fx-partial').detail.includes('read 10 of 25'), JSON.stringify(row(r, 'fx-partial')));
    check('seo run: FAILED says the exit and the last line', row(r, 'fx-fail').exit === 1 && row(r, 'fx-fail').detail === 'exit 1: boom: the page did not load', JSON.stringify(row(r, 'fx-fail')));
    check('seo run: a step whose dependency FAILED is BLOCKED by it and its script never starts', row(r, 'fx-after-fail').detail.startsWith('BLOCKED: waits for fx-fail (FAILED)') && starts(s, 'fx-after-fail') === 0, JSON.stringify(row(r, 'fx-after-fail')));
    check('seo run: the evidence of a RUN step is its file, relative to the skill folder', row(r, 'fx-ok').detail === `site-checks/${HOST}/.pewp/fx-ok.json` && row(r, 'fx-ok').exit === 0, JSON.stringify(row(r, 'fx-ok')));
    check('seo run: a BLOCKED reason that already starts with BLOCKED: is quoted as it is, never prefixed twice [seo-run]', row(r, 'fx-after-fail').line === row(r, 'fx-after-fail').reason && row(r, 'fx-after-fail').line.startsWith('BLOCKED: waits for fx-fail (FAILED)') && !row(r, 'fx-after-fail').line.includes('BLOCKED: BLOCKED:'), JSON.stringify(row(r, 'fx-after-fail')));
    check('seo run: counts per state and per module', r.json.data.counts.RUN === 2 && r.json.data.counts.BLOCKED === 3 && r.json.data.counts.SKIPPED === 1 && r.json.data.counts.PARTIAL === 1 && r.json.data.counts.FAILED === 1 && r.json.data.counts.WAITING === 1 && r.json.data.modules.alpha.RUN === 2 && r.json.data.modules.beta.total === 3 && r.json.data.modules.gamma.WAITING === 1, JSON.stringify(r.json.data.counts));
    const logFile = join(s.pewp, 'seo-run.json');
    const log = JSON.parse(readFileSync(logFile, 'utf8'));
    const lb = log.steps.find(x => x.id === 'fx-blocked');
    check('seo run: the run log {pewp}/seo-run.json holds start, end, exit, state, the quoted line and the evidence paths', log.client === 'demo' && lb.state === 'BLOCKED' && lb.exit === 3 && lb.startedAt && lb.endedAt && lb.line.startsWith('BLOCKED:') && log.steps.find(x => x.id === 'fx-ok').evidence[0].endsWith('/fx-ok.json'), JSON.stringify(lb));
    r = await go(s, ['status', URL_]);
    check('seo status: text table with the brief, the inputs and the outputs under a WAITING row, and the counts line', r.exit === 1 && /^WAITING +fx-wait +gamma +needs the owner's browser$/m.test(r.stdout) && r.stdout.includes(`do: Open ${URL_} in the owner's browser`) && r.stdout.includes('write: site-checks/127.0.0.1/.pewp/captures/fx-wait.json') && r.stdout.includes('counts: RUN 2, SKIPPED 1, BLOCKED 3, WAITING 1, PARTIAL 1, FAILED 1, NOT RUN 0 (of 9 steps)'), r.stdout);
    check('seo status: a module line per module', r.stdout.includes('module alpha: 2 RUN (of 2)') && r.stdout.includes('module beta: 1 SKIPPED, 1 BLOCKED, 1 PARTIAL (of 3)'), r.stdout);

    // ================================================================ partialSettles: a PARTIAL step lets its dependents run, only where its own manifest step says so [partial]
    const PART = { script: 'scripts/partial.mjs' };   // exit 0, writes its file, last line 'PARTIAL: read 10 of 25'
    s = site(M(S('p-off', PART), S('q-off', { dependsOn: ['p-off'] })));
    r = await run(s);
    check('seo run: a PARTIAL step without partialSettles blocks its dependent as before, and the exit is 0 (PARTIAL is not a failure)', r.exit === 0 && JSON.stringify(states(r)) === JSON.stringify({ 'p-off': 'PARTIAL', 'q-off': 'BLOCKED' }) && row(r, 'q-off').detail.startsWith('BLOCKED: waits for p-off (PARTIAL) |') && starts(s, 'q-off') === 0, JSON.stringify(states(r)));
    s = site(M(S('p1', { ...PART, partialSettles: true }), S('p2', PART), S('q1', { dependsOn: ['p1'] }), S('q2', { dependsOn: ['p2'] }), S('q12', { dependsOn: ['p1', 'p2'] })));
    r = await run(s);
    check('seo run: partialSettles is per step: the dependent of the step that has it runs, one that depends on a PARTIAL step without it is BLOCKED by that step alone', r.exit === 0 && JSON.stringify(states(r)) === JSON.stringify({ p1: 'PARTIAL', p2: 'PARTIAL', q1: 'RUN', q2: 'BLOCKED', q12: 'BLOCKED' }) && row(r, 'q12').detail.startsWith('BLOCKED: waits for p2 (PARTIAL) |') && starts(s, 'q1') === 1 && starts(s, 'q2') === 0 && starts(s, 'q12') === 0, JSON.stringify(states(r)) + ' ' + row(r, 'q12').detail);
    s = site(M(S('p', { ...PART, partialSettles: true }), S('q', { dependsOn: ['p'] })));
    r = await run(s);
    const plog = JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8'));
    check('seo run: partialSettles on: the dependent runs, the step stays PARTIAL in the table, the log and the counts, and the exit is 0 with failed 0', r.exit === 0 && r.json.data.failed === 0 && JSON.stringify(states(r)) === JSON.stringify({ p: 'PARTIAL', q: 'RUN' }) && row(r, 'p').line === 'PARTIAL: read 10 of 25' && r.json.data.counts.PARTIAL === 1 && r.json.data.counts.RUN === 1 && plog.steps.find(x => x.id === 'p').state === 'PARTIAL' && starts(s, 'q') === 1, JSON.stringify(states(r)));
    r = await go(s, ['status', URL_]);
    check('seo status: a PARTIAL step lets its dependents run: its row and the counts line still say PARTIAL, exit 0', r.exit === 0 && /^PARTIAL +p +m /m.test(r.stdout) && r.stdout.includes('counts: RUN 1, SKIPPED 0, BLOCKED 0, WAITING 0, PARTIAL 1, FAILED 0, NOT RUN 0 (of 2 steps)'), r.stdout);
    s = site(M(S('f', { script: 'scripts/fail.mjs', partialSettles: true }), S('after-f', { dependsOn: ['f'] }), S('b', { script: 'scripts/blocked.mjs', partialSettles: true }), S('after-b', { dependsOn: ['b'] })));
    r = await run(s);
    check('seo run: with partialSettles on, a FAILED or BLOCKED step still blocks its dependent (the key is about PARTIAL only)', JSON.stringify(states(r)) === JSON.stringify({ f: 'FAILED', 'after-f': 'BLOCKED', b: 'BLOCKED', 'after-b': 'BLOCKED' }) && starts(s, 'after-f') === 0 && starts(s, 'after-b') === 0, JSON.stringify(states(r)));
    s = site(M(S('p', { ...PART, partialSettles: true }), S('q', { dependsOn: ['p'], script: 'scripts/fail.mjs' })));
    r = await run(s);
    check('seo run: the exit code follows FAILED only: a failing dependent of a PARTIAL step is exit 1, SEO-FAILED, failed 1; the PARTIAL step itself is neither', r.exit === 1 && r.json.code === 'SEO-FAILED' && r.json.data.failed === 1 && states(r).p === 'PARTIAL' && states(r).q === 'FAILED', r.all.slice(0, 300));
    s = site(M(S('p', { ...PART, partialSettles: true }), S('q', { dependsOn: ['p'] })));
    await run(s);
    writeFileSync(join(s.skill, 'pipeline.json'), JSON.stringify(M(S('p', { partialSettles: true }), S('q', { dependsOn: ['p'] }))));   // the missing part is now read: same step, a script that completes
    r = await resume(s);
    check('seo resume: a PARTIAL step runs again and ends RUN (never adopted from its partial file); the dependent that already ran is not run again', r.exit === 0 && JSON.stringify(states(r)) === JSON.stringify({ p: 'RUN', q: 'RUN' }) && starts(s, 'p') === 2 && starts(s, 'q') === 1 && row(r, 'q').how === 'already done' && !row(r, 'p').how, JSON.stringify(states(r)) + ' ' + row(r, 'q').how);

    // ---- a missing BLOCKED line is said, never invented; a stray exit 2 is FAILED (usage)
    s = site(M(S('nl', { script: 'scripts/blocked-noline.mjs' }), S('snl', { script: 'scripts/skipped-noline.mjs' }), S('sk', { script: 'scripts/skipped.mjs' }), S('after-sk', { dependsOn: ['sk'] }), S('after-nl', { dependsOn: ['nl'] })));
    r = await run(s);
    check('seo run: exit 3 without its BLOCKED line is FAILED (a contract break) naming the missing line, and quotes nothing', row(r, 'nl').state === 'FAILED' && row(r, 'nl').line === null && row(r, 'nl').detail === "exit 3 [contract break: exit 3 (BLOCKED) without a 'BLOCKED: <what> | unblocks: <what>' line]" && r.exit === 1, JSON.stringify(row(r, 'nl')));
    check('seo run: exit 4 without its SKIPPED line is FAILED (a contract break) naming the missing line', row(r, 'snl').state === 'FAILED' && row(r, 'snl').detail === "exit 4 [contract break: exit 4 (SKIPPED) without a 'SKIPPED: <reason>' line]", JSON.stringify(row(r, 'snl')));
    check('seo run: a SKIPPED step is settled, so its dependent runs', row(r, 'sk').state === 'SKIPPED' && row(r, 'after-sk').state === 'RUN' && starts(s, 'after-sk') === 1, JSON.stringify([row(r, 'sk').state, row(r, 'after-sk')]));
    { const ms = site(M(S('sk', { script: 'scripts/skipped.mjs' }), S('pt', { ...PART }), S('bl', { script: 'scripts/blocked.mjs' })));
      await run(ms);
      const lg = JSON.parse(readFileSync(join(ms.pewp, 'seo-run.json'), 'utf8')).steps, e = id => lg.find(x => x.id === id) || {};
      check('seo run: the log entry of a step whose own script exited 4 has skippedBy script; a PARTIAL and a BLOCKED entry have none', e('sk').state === 'SKIPPED' && e('sk').skippedBy === 'script' && e('pt').state === 'PARTIAL' && e('pt').skippedBy === undefined && e('bl').state === 'BLOCKED' && e('bl').skippedBy === undefined, JSON.stringify(lg.map(x => [x.id, x.state, x.skippedBy]))); }
    check('seo run: the dependent of a contract-break step is BLOCKED by it, and its independent steps went on', row(r, 'after-nl').state === 'BLOCKED' && row(r, 'after-nl').detail.includes('waits for nl (FAILED)') && row(r, 'sk').state === 'SKIPPED', JSON.stringify(row(r, 'after-nl')));
    s = site(M(S('u', { script: 'scripts/fail.mjs', args: ['--id', 'u', '--code', '2'] }), S('seven', { script: 'scripts/fail.mjs', args: ['--id', 'seven', '--code', '7'] })));
    r = await run(s);
    check('seo run: exit 2 is FAILED (usage) and any other exit is FAILED', row(r, 'u').state === 'FAILED' && row(r, 'u').detail.endsWith('[usage]') && row(r, 'seven').state === 'FAILED' && row(r, 'seven').exit === 7, JSON.stringify(r.json.data.steps));
    s = site(M(S('b1', { script: 'scripts/blocked.mjs' }), S('s1', { script: 'scripts/skipped.mjs' }), W('w1'), S('ni', { script: 'scripts/needs-input.mjs' })));
    r = await run(s);
    check('seo run: only BLOCKED, SKIPPED and WAITING steps exit 0 (they are states, not failures); a script that asks for input (NEEDS-INPUT, exit 3) is WAITING, with the owner\'s answers named', r.exit === 0 && r.json.ok === true && r.json.data.failed === 0 && row(r, 'ni').state === 'WAITING' && row(r, 'ni').detail === 'needs the owner\'s answers' && row(r, 'ni').exit === 3 && row(r, 'ni').line === 'BLOCKED: answers | unblocks: y', r.all.slice(0, 300) + JSON.stringify(row(r, 'ni')));

    // AREA1-RUNORDER (HEAD 06:06 safety proof): a step that depends on a BLOCKED (exit 3), a SKIPPED (exit 4; a position rule gives the same state) and a HELD step
    s = site(M(S('b2', { script: 'scripts/blocked.mjs' }), S('s2', { script: 'scripts/skipped.mjs' }), S('h2', { hold: 'on hold' }), S('last2', { dependsOn: ['b2', 's2', 'h2'] })));
    r = await run(s);
    check('seo run: a BLOCKED or HELD dependency stops the step after it (BLOCKED, never started); a SKIPPED one settles [seo-run-order]', row(r, 'last2').state === 'BLOCKED' && row(r, 'last2').detail.startsWith('BLOCKED: waits for b2 (BLOCKED), h2 (HELD)') && starts(s, 'last2') === 0, JSON.stringify(states(r)) + ' ' + JSON.stringify(row(r, 'last2')).slice(0, 300));

    // AREA1-RUNORDER round 4: "after" = wait until each selected listed step has ENDED in any state; never blocks because one stopped
    s = site(M(S('b3', { script: 'scripts/blocked.mjs' }), S('s3', { script: 'scripts/skipped.mjs' }), S('h3', { hold: 'on hold' }), S('slow3', { args: ['--id', 'slow3', '--out', '{pewp}/slow3.json', '--ms', '1200'] }), S('last3', { after: ['b3', 's3', 'h3', 'slow3'] })));
    r = await run(s);
    { const lg = JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8')), at = id => lg.steps.find(x => x.id === id) || {}, lastEnd = Math.max(...['b3', 's3', 'h3', 'slow3'].map(id => Date.parse(at(id).endedAt) || 0));
      check('seo run: a step with "after" on a BLOCKED, a SKIPPED, a HELD and a slow step RUNS, and starts only after all four have ended [seo-run-order]', states(r).last3 === 'RUN' && states(r).b3 === 'BLOCKED' && states(r).h3 === 'HELD' && Date.parse(at('last3').startedAt) >= lastEnd, JSON.stringify(states(r)) + ' last start ' + at('last3').startedAt + ' last end ' + new Date(lastEnd).toISOString()); }
    s = site(M(S('x4'), S('y4', { after: ['x4'] })));
    r = await run(s, ['--only', 'y4']);
    check('seo run: "after" never waits for a step this run does not select: --only y4 runs y4 and never starts x4 [seo-run-order]', states(r).y4 === 'RUN' && starts(s, 'x4') === 0, JSON.stringify(states(r)));

    // ================================================================ pre-checks never start the script
    const KEY = randomBytes(12).toString('hex');
    s = site(M(S('needs-key', { script: 'scripts/keys.mjs', needsKeys: ['FIXTURE_KEY', 'FIXTURE_OTHER'] })));
    r = await run(s);
    check('seo run: a missing key is BLOCKED by name (all missing names), the script never starts', row(r, 'needs-key').state === 'BLOCKED' && row(r, 'needs-key').detail.startsWith('BLOCKED: keys FIXTURE_KEY, FIXTURE_OTHER not set |') && starts(s, 'needs-key') === 0, JSON.stringify(row(r, 'needs-key')));
    r = await run(s, [], { FIXTURE_KEY: KEY, FIXTURE_OTHER: KEY + 'x' });
    check('seo run: with the keys in the environment the step runs, and no key value is printed', row(r, 'needs-key').state === 'RUN' && !r.all.includes(KEY), r.all.slice(0, 300));
    s = site(M(S('maker', { script: 'scripts/skipped.mjs', outputs: ['{pewp}/made.json'], evidence: ['{pewp}/made.json'] }), S('consumer', { inputs: ['{pewp}/made.json'], dependsOn: ['maker'] }), S('lonely', { inputs: ['{pewp}/ghost.json'] })));   // the validator's input-order rule: a reader of another step's output depends on it; a SKIPPED maker is settled, so the reader's own input check is what says the file is missing
    r = await run(s);
    check('seo run: a missing input file is BLOCKED naming the file and the step that writes it; the script never starts', row(r, 'consumer').state === 'BLOCKED' && row(r, 'consumer').detail.includes(`site-checks/${HOST}/.pewp/made.json (written by maker)`) && starts(s, 'consumer') === 0, JSON.stringify(row(r, 'consumer')));
    check('seo run: a pre-check BLOCKED row also carries its sentence as its line (SOCIAL-REASON: never an empty line next to BLOCKED)', /^BLOCKED: missing input .+ \| unblocks: .+/.test(String(row(r, 'consumer').line)), JSON.stringify(row(r, 'consumer')));
    check('seo run: an input no step writes says so', row(r, 'lonely').detail.includes('ghost.json (no step of the manifest writes it)') && starts(s, 'lonely') === 0, JSON.stringify(row(r, 'lonely')));
    s = site(M(S('hv', { heavy: true })));
    r = await run(s, [], {}, { heavyScript: join(root, 'no-such-heavy.mjs') });
    check('seo run: a heavy step with no heavy.mjs is BLOCKED naming it, and never starts', row(r, 'hv').state === 'BLOCKED' && row(r, 'hv').detail.includes('heavy.mjs') && starts(s, 'hv') === 0, JSON.stringify(row(r, 'hv')));

    // ================================================================ waiting steps
    s = site();
    await run(s);
    mkdirSync(join(s.pewp, 'captures'), { recursive: true });
    writeFileSync(join(s.pewp, 'captures', 'fx-wait.json'), '{"page":"seen"}\n');
    r = await resume(s);
    check('seo resume: a waiting step whose outputs now exist (written after the run began) is RUN with that evidence, and its dependent goes on', row(r, 'fx-wait').state === 'RUN' && row(r, 'fx-wait').evidence[0].endsWith('captures/fx-wait.json') && row(r, 'fx-after').state === 'RUN' && starts(s, 'fx-after') === 1, JSON.stringify([row(r, 'fx-wait'), row(r, 'fx-after')]));
    check('seo resume: what was RUN is not run again (fx-ok, fx-read started once)', starts(s, 'fx-ok') === 1 && starts(s, 'fx-read') === 1 && row(r, 'fx-ok').how === 'already done', JSON.stringify(row(r, 'fx-ok')));
    s = site();
    mkdirSync(join(s.pewp, 'captures'), { recursive: true });
    writeFileSync(join(s.pewp, 'captures', 'fx-wait.json'), '{"page":"from an older run"}\n');
    touch(join(s.pewp, 'captures', 'fx-wait.json'), -3600 * 1000);
    r = await run(s);
    check('seo run: outputs written BEFORE the run began do not count: still WAITING', row(r, 'fx-wait').state === 'WAITING' && row(r, 'fx-after').state === 'BLOCKED', JSON.stringify(row(r, 'fx-wait')));
    s = site(M(W('cap-google', { outputs: ['{pewp}/captures/serp/'], evidence: ['{pewp}/captures/serp/*.google.json'] }), W('cap-bing', { outputs: ['{pewp}/captures/serp/'], evidence: ['{pewp}/captures/serp/*.bing.json'] })));
    await run(s);
    mkdirSync(join(s.pewp, 'captures', 'serp'), { recursive: true });
    writeFileSync(join(s.pewp, 'captures', 'serp', 'a.google.json'), '{}\n');
    r = await resume(s);
    check('seo resume: two waiting steps sharing an output folder are told apart by their evidence globs', row(r, 'cap-google').state === 'RUN' && row(r, 'cap-bing').state === 'WAITING', JSON.stringify(states(r)));
    const hourAgo = new Date(Date.now() - 3600 * 1000);
    utimesSync(join(s.pewp, 'captures', 'serp', 'a.google.json'), hourAgo, hourAgo);
    writeFileSync(join(s.pewp, 'captures', 'serp', 'b.bing.json'), '{}\n');
    r = await resume(s);
    check('seo resume: a waiting step whose OWN evidence is older than the run stays WAITING although its output folder holds a fresh file (the other step\'s)', row(r, 'cap-google').state === 'WAITING' && row(r, 'cap-bing').state === 'RUN', JSON.stringify(states(r)));
    s = site(M(W('wt', { needsAi: true, needsBrowser: 'none', needsPerson: true })));
    r = await run(s);
    check('seo run: a WAITING row says who is needed (AI agent and a person) and what to write', row(r, 'wt').detail === 'needs an AI agent and a person' && row(r, 'wt').waiting.outputs[0].endsWith('captures/wt.json') && row(r, 'wt').waiting.brief === `do it for ${HOST}`, JSON.stringify(row(r, 'wt')));

    s = site(M(S('pp', { args: ['--id', 'pp', '--out', '{pewp}/plan/digest.json'], outputs: ['{pewp}/plan/digest.json'], evidence: ['{pewp}/plan/digest.json'] }), W('approve-plan', { needsBrowser: 'none', needsPerson: true, inputs: ['{pewp}/plan/digest.json'], outputs: ['{pewp}/approved/plan/digest.json'], evidence: ['{pewp}/approved/plan/digest.json'], dependsOn: ['pp'] })));
    r = await run(s);
    const ap = r.json && r.json.data ? row(r, 'approve-plan') : undefined;
    check('seo run: an approve-plan step after the step that writes plan/digest.json is WAITING for a person, its inputs end with plan/digest.json, and nothing else stops', !!ap && row(r, 'pp').state === 'RUN' && ap.state === 'WAITING' && ap.detail === 'needs a person' && ap.waiting.inputs.some((i) => i.endsWith('plan/digest.json')) && r.json.data.counts.WAITING === 1 && r.json.data.failed === 0 && r.json.data.counts.BLOCKED === 0, JSON.stringify(ap || r.all.slice(0, 300)));

    // ================================================================ what "done" means
    s = site(M(S('ne', { script: 'scripts/noevidence.mjs' }), S('old', { script: 'scripts/stale.mjs', args: ['--id', 'old', '--out', '{pewp}/old.json'] })));
    r = await run(s);
    check('seo run: exit 0 with no evidence file is FAILED, not RUN', row(r, 'ne').state === 'FAILED' && row(r, 'ne').detail.includes('exit 0 but evidence missing') && row(r, 'ne').detail.includes('no non-empty file'), JSON.stringify(row(r, 'ne')));
    check('seo run: exit 0 whose evidence was written before the step started is FAILED', row(r, 'old').state === 'FAILED' && row(r, 'old').detail.includes('only files older than the step started'), JSON.stringify(row(r, 'old')));
    // evidence globs: every match non-empty, the NEWEST match newer than the step's start (an older sibling from an earlier run does not matter)
    s = site(M(S('ns', { args: ['--id', 'ns', '--out', '{pewp}/ns/new.json'], outputs: ['{pewp}/ns/'], evidence: ['{pewp}/ns/*.json'] }), S('em', { args: ['--id', 'em', '--out', '{pewp}/em/a.json'], outputs: ['{pewp}/em/'], evidence: ['{pewp}/em/*.json'] })));
    mkdirSync(join(s.pewp, 'ns'), { recursive: true }); mkdirSync(join(s.pewp, 'em'), { recursive: true });
    writeFileSync(join(s.pewp, 'ns', 'old.json'), '{"from":"an earlier run"}\n'); utimesSync(join(s.pewp, 'ns', 'old.json'), hourAgo, hourAgo);
    writeFileSync(join(s.pewp, 'em', 'empty.json'), '');
    r = await run(s, ['--fresh']);   // --fresh: a plain run would adopt the old file (the RESUME default) instead of running the step
    check('seo run: the NEWEST match of an evidence glob decides: a step whose glob also matches an older file from an earlier run is RUN', row(r, 'ns').state === 'RUN' && row(r, 'ns').evidenceCount === 2, JSON.stringify(row(r, 'ns')));
    check('seo run: every match of an evidence glob must be non-empty: one empty file among the matches is FAILED', row(r, 'em').state === 'FAILED' && row(r, 'em').detail.includes('1 empty file: ') && row(r, 'em').detail.includes('empty.json'), JSON.stringify(row(r, 'em')));
    s = site(M(S('p'), S('q', { inputs: ['{pewp}/p.json'], dependsOn: ['p'], args: ['--id', 'q', '--read', '{pewp}/p.json', '--out', '{pewp}/q.json'] })));
    await run(s);
    r = await run(s);
    check('seo run: run again skips what is done (each started once)', starts(s, 'p') === 1 && starts(s, 'q') === 1 && row(r, 'q').how === 'already done' && r.exit === 0, JSON.stringify(row(r, 'q')));
    { const errs = [], ow = process.stderr.write; process.stderr.write = (c) => { errs.push(String(c)); return true; };   // the line goes to stderr of this process
      try { await run(s); } finally { process.stderr.write = ow; }
      check('seo run: the would-run line of the real isHeld counts a kept (already done) step as held, not as run', errs.some(l => /^would run: 0 steps; held: 2\b/m.test(l)), errs.join('').slice(0, 300)); }   // job 9 R2, job 10b
    touch(join(s.pewp, 'p.json'), 3600 * 1000);
    r = await run(s);
    check('seo run: an input newer than the evidence makes the step stale, so it runs again (and p, with no newer input, does not)', starts(s, 'q') === 2 && starts(s, 'p') === 1 && row(r, 'q').state === 'RUN', JSON.stringify([starts(s, 'p'), starts(s, 'q')]));
    const began = JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8')).runStartedAt;
    await sleep(30);
    r = await run(s, ['--fresh']);
    check('seo run --fresh redoes everything and starts a new run (every step started twice, run start moved)', starts(s, 'p') === 2 && starts(s, 'q') === 3 && r.json.data.runStartedAt !== began, JSON.stringify([starts(s, 'p'), starts(s, 'q'), began, r.json.data.runStartedAt]));

    // ================================================================ timeouts stop the whole tree
    s = site(M(S('hang', { script: 'scripts/hang.mjs', args: ['--id', 'hang', '--pidfile', '{work}/pid'], timeoutMinutes: 0.08 })));
    const t0 = Date.now();
    r = await run(s);
    const gpid = Number(existsSync(join(s.work, 'pid')) ? readFileSync(join(s.work, 'pid'), 'utf8') : 0);
    check('seo run: a step past its timeout is FAILED (timeout) and the run goes on within seconds', row(r, 'hang').state === 'FAILED' && row(r, 'hang').detail.startsWith('timeout after 0.08 min') && Date.now() - t0 < 20000, JSON.stringify(row(r, 'hang')) + ` ${Date.now() - t0}ms`);
    check('seo run: the timeout kills the whole child tree (the grandchild is gone)', gpid > 0 && await until(() => !pidAlive(gpid), 6000), `grandchild pid ${gpid}`);
    if (gpid > 0 && pidAlive(gpid)) guard.killTree(gpid);
    // the runner itself is held up past the limit (a busy laptop), and the step ended meanwhile: it is judged by its own end
    s = site(M(S('held-up', { args: ['--id', 'held-up', '--out', '{pewp}/held-up.json', '--ms', '2500'], timeoutMinutes: 0.1 })));
    const heldUp = run(s);
    await until(() => starts(s, 'held-up') === 1, 20000);
    await new Promise(res => setImmediate(() => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 7500); res(); }));   // this process answers nothing for 7.5 s; the limit is 6 s
    r = await heldUp;
    check('seo run: a step that ended while the runner itself was held up past the limit is RUN: judged by its own end, not by the late clock [seo-run]', row(r, 'held-up').state === 'RUN' && !row(r, 'held-up').timedOut, JSON.stringify(row(r, 'held-up')));
    // a process that survives the kill (a killer that does nothing stands for it: a real process cannot ignore taskkill /F): after the grace the step settles
    // as FAILED naming the pids that did not exit, the log records them, and the independent step goes on
    s = site(M(S('stuck', { script: 'scripts/hang.mjs', args: ['--id', 'stuck', '--pidfile', '{work}/pid'], timeoutMinutes: 0.05 }), S('goes-on')));
    const tStuck = Date.now();
    // the process list is a fake that names the grandchild (the pidfile) under the step's own pid: the real list is a PowerShell call that the netguard preload refuses
    const listedFor = [];
    const grandOf = root => (listedFor.push(root), [{ pid: Number(existsSync(join(s.work, 'pid')) ? readFileSync(join(s.work, 'pid'), 'utf8') : 0), ppid: root, name: 'node', cmd: '' }]);
    r = await run(s, [], {}, { killTree: () => false, graceMs: 3000, listProcs: grandOf });
    const stuckMs = Date.now() - tStuck;
    const stuckPid = Number(existsSync(join(s.work, 'pid')) ? readFileSync(join(s.work, 'pid'), 'utf8') : 0);
    const stuckLog = JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8')).steps.find(x => x.id === 'stuck');
    check('seo run: a process that survives the kill settles the step as FAILED within timeout + grace (not at the 90 s the process lives), naming its pids; the independent step goes on', row(r, 'stuck').state === 'FAILED' && row(r, 'stuck').detail.startsWith('timeout after 0.05 min; the process tree did not exit after the kill (pids ') && stuckMs < 45000 && stuckPid > 0 && row(r, 'stuck').leftover.includes(stuckPid) && row(r, 'goes-on').state === 'RUN' && r.exit === 1, JSON.stringify([row(r, 'stuck'), stuckMs, stuckPid]));
    check('seo run: the run log records the pids that did not exit', stuckLog && JSON.stringify(stuckLog.leftover) === JSON.stringify(row(r, 'stuck').leftover) && stuckLog.state === 'FAILED', JSON.stringify(stuckLog));
    check('seo run: the step\'s descendants are looked for in the process list the test hands, with the step\'s own pid [seo-run]', listedFor.length >= 1 && listedFor.every(p => Number.isInteger(p) && p > 0), JSON.stringify(listedFor));
    for (const p of row(r, 'stuck').leftover || []) if (pidAlive(p)) guard.killTree(p);

    // ================================================================ order, parallel, one step per host, heavy one at a time
    // The first step of a pair marks its start and PEEKS (up to 2.5 s) for its partner's mark: a runner that serialises never lets it see one; the pairs of the
    // control RENDEZVOUS (each waits for the other's mark, up to 20 s). Neither depends on how long node takes to start.
    const A = (id, ...more) => ['--id', id, '--hit', `{url}${id}`, '--out', `{pewp}/${id}.json`, ...more];
    const mk = id => ['--mark', `{work}/${id}.s`];
    const peeked = (st, id) => (rec(st).find(x => x.id === id && x.event === 'peek') || {}).sawOther;
    s = site(M(S('c1', { hits: 'client', args: A('c1', ...mk('c1'), '--peek', '{work}/c2.s') }), S('c2', { hits: 'client', args: A('c2', ...mk('c2')) }), S('c3', { hits: 'client', args: A('c3') })));
    max = 0;
    r = await run(s);
    check('seo run: three steps that hit the client never overlap (c1 never saw c2 start while it ran, the site never saw two requests at once, the spans are disjoint)', r.exit === 0 && peeked(s, 'c1') === false && max === 1 && !overlap(span(s, 'c1'), span(s, 'c2')) && !overlap(span(s, 'c1'), span(s, 'c3')) && !overlap(span(s, 'c2'), span(s, 'c3')), `peeked ${peeked(s, 'c1')}, max open ${max}`);
    s = site(M(S('t1', { hits: 'third-party:same.example', args: A('t1', ...mk('t1'), '--peek', '{work}/t2.s') }), S('t2', { hits: 'third-party:same.example', args: A('t2', ...mk('t2')) })));
    r = await run(s);
    check('seo run: two steps that hit the same third-party host never overlap either (t1 never saw t2 start while it ran)', r.exit === 0 && peeked(s, 't1') === false && !overlap(span(s, 't1'), span(s, 't2')), JSON.stringify([peeked(s, 't1'), span(s, 't1'), span(s, 't2')]));
    s = site(M(S('d1', { hits: 'third-party:one.example', args: A('d1', ...mk('d1'), '--rendezvous', '{work}/d2.s') }), S('d2', { hits: 'third-party:two.example', args: A('d2', ...mk('d2'), '--rendezvous', '{work}/d1.s') }), S('n1', { args: A('n1', ...mk('n1'), '--rendezvous', '{work}/n2.s') }), S('n2', { args: A('n2', ...mk('n2'), '--rendezvous', '{work}/n1.s') })));
    r = await run(s);
    check('seo run: steps that hit different hosts, or none, run in parallel (each pair waited for the other to start, so both were running at once: the control that makes the checks above able to fail)', r.exit === 0 && ['d1', 'd2', 'n1', 'n2'].every(id => row(r, id).state === 'RUN'), JSON.stringify(r.json.data.steps.map(x => [x.id, x.state, x.detail])));   // a barrier that never opened says so in its step's detail
    s = site(M(S('h1', { heavy: true, args: ['--id', 'h1', ...mk('h1'), '--peek', '{work}/h2.s', '--out', '{pewp}/h1.json'] }), S('h2', { heavy: true, args: ['--id', 'h2', ...mk('h2'), '--out', '{pewp}/h2.json'] }), S('o1', { args: ['--id', 'o1', '--out', '{pewp}/o1.json'] })));
    r = await run(s);
    const hv = rec(s).filter(x => x.id === 'heavy');
    const hs = ['h1', 'h2'].map(id => span(s, id));
    check('seo run: heavy steps run one at a time (h1 never saw h2 start while it ran, the spans are disjoint)', r.exit === 0 && peeked(s, 'h1') === false && !overlap(hs[0], hs[1]), JSON.stringify([peeked(s, 'h1'), hs]));
    check('seo run: every heavy step goes through heavy.mjs with the label "SEO run <client>: <id>"', hv.filter(x => x.event === 'start').map(x => x.label).sort().join('|') === 'SEO run demo: h1|SEO run demo: h2', JSON.stringify(hv));
    check('seo run: a step that is not heavy does not go through heavy.mjs (o1 ran, and no heavy.mjs call carries its label)', starts(s, 'o1') === 1 && !hv.some(x => String(x.label).includes('o1')), JSON.stringify(hv));

    // ================================================================ resume after a stop (the CLI process is killed in the middle of a step)
    for (const order of ['cli', 'step']) {   // both kill orders are forced: the CLI killed first, then the step; and the step killed first (a person who stops a run kills the tree in no fixed order)
    const stopRepo = join(root, `stop-repo-${order}`);
    const stopSkill = join(stopRepo, ...SKILL);
    cpSync(join(FIX, 'skill'), stopSkill, { recursive: true });
    for (const f of RULE_ENGINE_FILES) cpSync(join(REPO_ROOT, ...SKILL, 'scripts', f), join(stopSkill, 'scripts', f));   // this child is a whole CLI process: it takes the rule engine from its repository at load
    mkdirSync(join(stopSkill, 'schemas'), { recursive: true }); cpSync(join(REPO_ROOT, ...SKILL, 'schemas', 'engine-parts.json'), join(stopSkill, 'schemas', 'engine-parts.json'));   // a run reads the engine parts (lib-position.mjs loadParts) from the same repository
    withLeadEndpoint(stopRepo);
    cpSync(join(REPO_ROOT, 'tools', 'proc-guard'), join(stopRepo, 'tools', 'proc-guard'), { recursive: true, filter: f => !/[\\/]test([\\/]|$)/.test(f) });
    const stopManifest = slow => M(S('first'), S('slow', slow ? { script: 'scripts/hang.mjs', args: ['--id', 'slow', '--pidfile', '{work}/pid'], timeoutMinutes: 5, dependsOn: ['first'] } : { dependsOn: ['first'] }));
    writeFileSync(join(stopSkill, 'pipeline.json'), JSON.stringify(stopManifest(true)));
    const stopS = { skill: stopSkill, record: join(root, `stop-record-${order}.jsonl`), pewp: join(stopSkill, 'site-checks', HOST, '.pewp'), work: join(stopSkill, 'site-checks', HOST, 'work') };
    // this child is a whole CLI process, so it runs the real skill check (P3.4 R1, no seam): stop-repo is a git checkout with its skill committed, at backup-gh/master,
    // and a skills folder of this test holds a junction to its copy of the skill
    const stopSkills = join(root, `stop-skills-${order}`);
    mkdirSync(stopSkills, { recursive: true });
    const stopGit = (...a) => { const x = spawnSync('git', ['-c', 'user.name=seotest', '-c', 'user.email=seotest@example.invalid', '-c', 'commit.gpgsign=false', '-c', `core.hooksPath=${join(root, 'no-hooks')}`, ...a], { cwd: stopRepo, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|COMMON_DIR|NAMESPACE)$/.test(k))), encoding: 'utf8', timeout: 60000, windowsHide: true }); if (x.status !== 0) throw new Error(`git ${a.join(' ')}: ${x.error ? x.error.message : String(x.stderr).trim().split('\n')[0]}`); };
    stopGit('init', '-q'); stopGit('config', 'core.autocrlf', 'false'); stopGit('add', 'skills'); stopGit('commit', '-q', '-m', 'the skill'); stopGit('update-ref', 'refs/remotes/backup-gh/master', 'HEAD');
    symlinkSync(stopSkill, join(stopSkills, SKILL[1]), 'junction');
    const child = spawn(process.execPath, [join(CLI_ROOT, 'omnikom.mjs'), 'seo', 'run', URL_, '--client', 'demo', '--json'], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, OMNIKOM_REPO_ROOT: stopRepo, OMNIKOM_SKILLS_DIR: stopSkills, SEO_FIXTURE_RECORD: stopS.record }, windowsHide: true, stdio: 'ignore' });
    const reached = await until(() => starts(stopS, 'slow') === 1 && existsSync(join(stopS.work, 'pid')), 30000);
    const stopPid = Number(existsSync(join(stopS.work, 'pid')) ? readFileSync(join(stopS.work, 'pid'), 'utf8') : 0);
    // stopPid is the grandchild (hang.mjs writes its child's pid); its parent is the step, hang.mjs
    let stepPid = 0;
    const WIN = process.platform === 'win32';   // CI is Linux: the parent lookup and the single-process kill are each the platform's own (powershell and taskkill exist only on Windows)
    const parentOf = pid => WIN ? spawnSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").ParentProcessId`], { encoding: 'utf8', timeout: 20000, windowsHide: true }) : spawnSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 20000 });
    for (let k = 0; k < 3 && !(stepPid > 0); k++) stepPid = Number(String(parentOf(stopPid).stdout).trim()) || 0;   // one lookup can come back empty under load: up to 3 tries
    const killOne = pid => WIN ? spawnSync('taskkill', ['/PID', String(pid), '/F'], { timeout: 20000, windowsHide: true }) : (() => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } })();   // that process alone, never its tree
    let forced = false;
    if (order === 'cli') { killOne(child.pid); forced = await until(() => !pidAlive(child.pid), 6000); }   // the runner is killed alone and waited for before anything touches the step (the step may die with it: either way the runner cannot record an end)
    else { if (stepPid > 0) killOne(stepPid); forced = stepPid > 0 && await until(() => !pidAlive(child.pid), 60000); if (!forced) guard.killTree(child.pid); }   // the step is gone and the runner ends by itself
    if (stepPid > 0 && pidAlive(stepPid)) guard.killTree(stepPid);
    try { unlinkSync(join(stopSkills, SKILL[1])); } catch { rmdirSync(join(stopSkills, SKILL[1])); }   // the junction goes as a link, never through its target
    if (stopPid > 0) { await until(() => !pidAlive(stopPid), 6000); if (pidAlive(stopPid)) guard.killTree(stopPid); }
    check(`seo resume: the run reached the slow step before it was stopped${order === 'cli' ? '' : ' (step killed first)'}`, reached, `slow started ${starts(stopS, 'slow')} times`);
    r = await go(stopS, ['status', URL_, '--json']);
    if (order === 'cli') {
      check('seo status after a stop (CLI killed first): no end recorded: the finished step is RUN, the one that was running is FAILED (interrupted, no end recorded), nothing is started', forced && row(r, 'first').state === 'RUN' && row(r, 'slow').state === 'FAILED' && row(r, 'slow').detail.includes('interrupted') && starts(stopS, 'slow') === 1, `forced ${forced} stepPid ${stepPid} ${JSON.stringify(row(r, 'slow'))}`);
    }
    const startsBefore = starts(stopS, 'slow'), slowRow = row(r, 'slow');
    writeFileSync(join(stopSkill, 'pipeline.json'), JSON.stringify(stopManifest(false)));
    r = await resume(stopS);
    if (order === 'cli') {
      check('seo resume after a stop: the finished step is not run again, the interrupted one runs and the run ends clean', r.exit === 0 && starts(stopS, 'first') === 1 && starts(stopS, 'slow') === 2 && row(r, 'slow').state === 'RUN' && row(r, 'first').how === 'already done', JSON.stringify(states(r)));
    } else {
      check('seo status after a stop (step killed first): the end is the step\'s failure and the next run takes the step again', forced && slowRow.state === 'FAILED' && slowRow.exit === (WIN ? 1 : -1) && !!slowRow.endedAt && !slowRow.detail.includes('interrupted') && startsBefore === 1 && r.exit === 0 && starts(stopS, 'slow') === 2 && row(r, 'slow').state === 'RUN', `forced ${forced} stepPid ${stepPid} ${JSON.stringify(slowRow)} next ${JSON.stringify(states(r))}`);
    }
    }

    // ================================================================ --only, --from, --module, --fresh
    const chain = () => site(M(S('a'), S('b', { dependsOn: ['a'], inputs: ['{pewp}/a.json'] }), S('c', { dependsOn: ['b'], inputs: ['{pewp}/b.json'] }), S('d', { module: 'other' })));
    s = chain();
    r = await run(s);
    check('seo run: steps run in dependency order (b after a ended, c after b ended)', r.exit === 0 && span(s, 'a').b <= span(s, 'b').a && span(s, 'b').b <= span(s, 'c').a, JSON.stringify(rec(s)));
    const topo = site(M(S('late', { dependsOn: ['early'], inputs: ['{pewp}/early.json'], args: ['--id', 'late', '--read', '{pewp}/early.json', '--out', '{pewp}/late.json'] }), S('free'), S('early')));
    r = await run(topo);
    check('seo run: a manifest whose file order is not topological runs in a stable topological order (the first step in file order whose dependencies are placed), in the table too', r.exit === 0 && r.json.data.order.join() === 'free,early,late' && r.json.data.steps.map(x => x.id).join() === 'free,early,late' && span(topo, 'early').b <= span(topo, 'late').a && row(r, 'late').state === 'RUN', JSON.stringify([r.json.data.order, states(r)]));
    r = await run(s, ['--only', 'b', '--fresh']);
    check('seo run --only b --fresh: only b is redone', starts(s, 'a') === 1 && starts(s, 'b') === 2 && starts(s, 'c') === 1 && starts(s, 'd') === 1 && row(r, 'a').state === 'RUN', JSON.stringify([starts(s, 'a'), starts(s, 'b'), starts(s, 'c'), starts(s, 'd')]));
    r = await run(s, ['--only', 'b']);
    check('seo run --only b with b done does nothing (done is skipped) and still lists every step', starts(s, 'b') === 2 && r.json.data.steps.length === 4, JSON.stringify(starts(s, 'b')));
    r = await run(s, ['--from', 'b']);   // the same site: counts carry on (a 1, b 2, c 1, d 1 so far)
    check('seo run --from b: b and what depends on it run again, a and d do not', starts(s, 'a') === 1 && starts(s, 'b') === 3 && starts(s, 'c') === 2 && starts(s, 'd') === 1, JSON.stringify([starts(s, 'a'), starts(s, 'b'), starts(s, 'c'), starts(s, 'd')]));
    r = await run(s, ['--module', 'other', '--fresh']);
    check('seo run --module other --fresh: only the steps of that module are redone', starts(s, 'd') === 2 && starts(s, 'a') === 1 && starts(s, 'b') === 3 && starts(s, 'c') === 2, JSON.stringify([starts(s, 'a'), starts(s, 'b'), starts(s, 'c'), starts(s, 'd')]));
    s = chain();
    r = await run(s, ['--only', 'c']);
    check('seo run --only c on a new site: a and b are not selected, show NOT RUN, and c is BLOCKED by b (NOT RUN)', row(r, 'a').state === 'NOT RUN' && row(r, 'b').state === 'NOT RUN' && row(r, 'c').state === 'BLOCKED' && row(r, 'c').detail.includes('waits for b (NOT RUN)') && starts(s, 'a') === 0 && starts(s, 'd') === 0, JSON.stringify(states(r)));
    s = chain();
    r = await run(s, ['--only', 'a,d', '--module', 'other']);
    check('seo run: --only and --module together keep only the steps that satisfy both', starts(s, 'd') === 1 && starts(s, 'a') === 0, JSON.stringify([starts(s, 'a'), starts(s, 'd')]));
    r = await run(s, ['--only', 'zz']);
    check('seo run --only with an unknown id exits 2 and lists the steps', r.exit === 2 && r.json.error.includes("no step 'zz'") && r.json.error.includes('a, b, c, d'), r.all.slice(0, 300));
    r = await run(s, ['--from', 'zz']);
    check('seo run --from with an unknown id exits 2', r.exit === 2 && r.json.error.includes("no step 'zz'"), r.all.slice(0, 300));
    r = await run(s, ['--module', 'zz']);
    check('seo run --module with an unknown module exits 2 and lists the modules', r.exit === 2 && r.json.error.includes("no module 'zz'") && r.json.error.includes('m, other'), r.all.slice(0, 300));
    r = await run(s, ['--only', 'a', '--module', 'other']);
    check('seo run: filters that select no step exit 2', r.exit === 2 && r.json.error.includes('select no step'), r.all.slice(0, 300));
    // ---- --again <ids>: the named steps are redone, the rest of the selection keeps what is done [again]
    s = chain();
    r = await run(s);
    r = await run(s, ['--only', 'a,b', '--again', 'b']);
    check('seo run --only a,b --again b: b runs again, a stays already done [again]', r.exit === 0 && starts(s, 'a') === 1 && starts(s, 'b') === 2 && starts(s, 'c') === 1, JSON.stringify([r.exit, starts(s, 'a'), starts(s, 'b'), starts(s, 'c')]));
    r = await run(s, ['--only', 'a', '--again', 'b']);
    check('seo run --again with an id outside --only exits 2 and names the id [again]', r.exit === 2 && r.json.error.includes("--again") && r.json.error.includes("'b'") && starts(s, 'a') === 1 && starts(s, 'b') === 2, r.all.slice(0, 300));
    r = await resume(s, ['--again', 'b']);
    check('seo resume takes no --again [again]', r.exit === 2 && r.json.error.includes('takes no --again') && starts(s, 'b') === 2, r.all.slice(0, 300));


    // ================================================================ resume --only after gather steps ended BLOCKED (the lanes a run left BLOCKED are redone alone, nothing already RUN is gathered again) [resumegather]
    {
      const gb = id => S(id, { script: 'scripts/blocked.mjs' });
      const mf = blocked => M(blocked ? gb('g1') : S('g1'), blocked ? gb('g2') : S('g2'), S('n'), S('k'), S('x1', { dependsOn: ['g1'], inputs: ['{pewp}/g1.json'] }), S('x2', { dependsOn: ['g2'], inputs: ['{pewp}/g2.json'] }), S('c', { dependsOn: ['x1', 'x2'], inputs: ['{pewp}/x1.json', '{pewp}/x2.json'] }), S('z', { dependsOn: ['c'], inputs: ['{pewp}/c.json'] }));
      const gs = site(mf(true));
      let gr = await run(gs);
      const cnt = () => ['g1', 'g2', 'n', 'k', 'x1', 'x2', 'c', 'z'].map(i => starts(gs, i)).join();
      check('seo resume --only [resumegather]: the first run leaves the two gather steps BLOCKED, the ones after them BLOCKED by them and never started, the free ones RUN', row(gr, 'g1').state === 'BLOCKED' && row(gr, 'g2').state === 'BLOCKED' && row(gr, 'x1').state === 'BLOCKED' && row(gr, 'n').state === 'RUN' && row(gr, 'k').state === 'RUN' && cnt() === '1,1,1,1,0,0,0,0', cnt() + JSON.stringify(states(gr)));
      writeFileSync(join(gs.skill, 'pipeline.json'), JSON.stringify(mf(false), null, 1));   // the lane is open now (the reader works)
      gr = await run(gs, ['--only', 'g1,g2,x1,x2']);
      check('seo run --only <blocked lanes + the steps after them> [resumegather]: those four start once, no other gather step starts, the steps after the named ones (c, z) stay unstarted', cnt() === '2,2,1,1,1,1,0,0', cnt());
      check('seo run --only [resumegather]: the blocked steps and the ones after them are RUN now, the finished ones are still RUN (kept), c and z are not run', ['g1', 'g2', 'x1', 'x2', 'n', 'k'].every(i => row(gr, i).state === 'RUN') && row(gr, 'c').state !== 'RUN' && row(gr, 'z').state !== 'RUN', JSON.stringify(states(gr)));
      gr = await run(gs, ['--only', 'n,k,g1,x1,c']);
      check('seo run --only naming a step that is RUN redoes nothing without --fresh, and starts only the one step not yet run (c) [resumegather]', cnt() === '2,2,1,1,1,1,1,0' && row(gr, 'n').how === 'already done' && row(gr, 'c').state === 'RUN', cnt() + JSON.stringify(states(gr)));
      gr = await run(gs, ['--only', 'n', '--fresh']);
      check('seo run --only n --fresh redoes n alone (the control: the checks above can fail) [resumegather]', cnt() === '2,2,2,1,1,1,1,0', cnt());
    }

    // ================================================================ --only: a step it did not select is neither run nor printed as done; the table says what the run log says [notsel]
    {
      let ns = site(M(W('wa'), S('b')));
      await run(ns);   // wa is WAITING, b is RUN, both in the log
      mkdirSync(join(ns.pewp, 'captures'), { recursive: true });
      writeFileSync(join(ns.pewp, 'captures', 'wa.json'), '{"done":true}\n');   // the person's output arrives; the log still says WAITING
      let nr = await run(ns, ['--only', 'b']);
      let nst = await status(ns);
      check('seo run --only: a waiting step not selected is printed as the log has it (WAITING), never RUN, and status agrees on every step', row(nr, 'wa').state === 'WAITING' && JSON.stringify(states(nr)) === JSON.stringify(states(nst)), JSON.stringify(states(nr)) + ' ' + JSON.stringify(states(nst)));
      ns = site(M(W('wn'), S('b')));
      mkdirSync(join(ns.pewp, 'captures'), { recursive: true });
      writeFileSync(join(ns.pewp, 'captures', 'wn.json'), '{"done":true}\n');
      touch(join(ns.pewp, 'captures', 'wn.json'), 60000);   // newer than the run that is about to begin
      nr = await run(ns, ['--only', 'b']);
      nst = await status(ns);
      const nlog = JSON.parse(readFileSync(join(ns.pewp, 'seo-run.json'), 'utf8'));
      check('seo run --only: a waiting step the log does not know is NOT RUN in the table and in status, and the run log has no entry for it', row(nr, 'wn').state === 'NOT RUN' && row(nst, 'wn').state === 'NOT RUN' && !nlog.steps.some(x => x.id === 'wn') && JSON.stringify(states(nr)) === JSON.stringify(states(nst)), JSON.stringify(states(nr)) + ' ' + JSON.stringify(nlog.steps.map(x => x.id)));
      ns = site(M(W('wd'), S('after-wd', { dependsOn: ['wd'] })));
      mkdirSync(join(ns.pewp, 'captures'), { recursive: true });
      writeFileSync(join(ns.pewp, 'captures', 'wd.json'), '{"done":true}\n');
      touch(join(ns.pewp, 'captures', 'wd.json'), 60000);
      nr = await run(ns, ['--only', 'after-wd']);
      check('seo run --only: a dependent of a waiting step the log does not know is BLOCKED by it (NOT RUN) and never starts', row(nr, 'wd').state === 'NOT RUN' && row(nr, 'after-wd').state === 'BLOCKED' && row(nr, 'after-wd').detail.includes('waits for wd (NOT RUN)') && starts(ns, 'after-wd') === 0, JSON.stringify(states(nr)));
      ns = site(M(S('a'), S('f', { script: 'scripts/fail.mjs' }), S('b')));
      await run(ns);   // a RUN, f FAILED, b RUN
      const nbefore = JSON.parse(readFileSync(join(ns.pewp, 'seo-run.json'), 'utf8')).steps;
      nr = await run(ns, ['--only', 'b']);
      nst = await status(ns);
      const nafter = JSON.parse(readFileSync(join(ns.pewp, 'seo-run.json'), 'utf8')).steps;
      check('seo run --only: after a run with a FAILED step the table and status agree on every step, and the steps of the run log are unchanged', row(nr, 'f').state === 'FAILED' && JSON.stringify(states(nr)) === JSON.stringify(states(nst)) && JSON.stringify(nafter) === JSON.stringify(nbefore) && starts(ns, 'f') === 1, JSON.stringify(states(nr)) + ' ' + JSON.stringify(states(nst)));
    }

    // ================================================================ status runs nothing; usage rules
    s = site();
    r = await status(s);
    check('seo status with no run log: every step is NOT RUN, exit 0, and nothing is created or started', r.exit === 0 && r.json.data.hasLog === false && r.json.data.counts['NOT RUN'] === 9 && !existsSync(s.pewp) && rec(s).length === 0, r.all.slice(0, 300));
    r = await go(s, ['status', URL_]);
    check('seo status: text says there is no run log yet', r.stdout.includes('no run log yet') && /^NOT RUN +fx-ok /m.test(r.stdout), r.stdout.slice(0, 400));
    await run(s);
    const before = statSync(join(s.pewp, 'seo-run.json')).mtimeMs, recBefore = rec(s).length;
    await sleep(30);
    await status(s);
    check('seo status after a run starts nothing and does not write the log', rec(s).length === recBefore && statSync(join(s.pewp, 'seo-run.json')).mtimeMs === before, `${recBefore} -> ${rec(s).length}`);
    s = site(M(S('x')));
    r = await resume(s);
    check('seo resume with no run log exits 2 and says how to start one', r.exit === 2 && r.json.error.includes('no run log') && r.json.error.includes('omnikom seo run'), r.all.slice(0, 300));
    await run(s);
    r = await go(s, ['run', URL_, '--client', 'other', '--json']);
    check('seo run for another client than the log\'s exits 2 (a new run needs --fresh)', r.exit === 2 && r.json.error.includes("belongs to client 'demo'"), r.all.slice(0, 300));
    r = await go(s, ['resume', URL_, '--client', 'other', '--json']);
    check('seo resume --client that is not the run\'s exits 2', r.exit === 2 && r.json.error.includes('is not the client of this run'), r.all.slice(0, 300));
    r = await resume(s, ['--fresh']);
    check('seo resume --fresh exits 2 (a resume redoes nothing)', r.exit === 2 && r.json.error.includes('--fresh'), r.all.slice(0, 300));
    r = await go(s, ['run', URL_, '--json']);
    check('seo run without --client exits 2', r.exit === 2 && r.json.error.includes('--client'), r.all.slice(0, 300));
    r = await go(s, ['run', URL_, '--client', 'Bad Slug', '--json']);
    check('seo run with a client that is not a slug exits 2', r.exit === 2, r.all.slice(0, 300));
    r = await go(s, ['run', 'not a url', '--client', 'demo', '--json']);
    check('seo run with something that is not a url exits 2', r.exit === 2 && r.json.error.includes('not a url'), r.all.slice(0, 300));
    r = await go(s, ['run', '--client', 'demo', '--json']);
    check('seo run with no url exits 2', r.exit === 2 && r.json.error.includes('needs the site'), r.all.slice(0, 300));
    r = await go(s, ['run', URL_, '--client', 'demo', '--expect', 'ok', '--json']);
    check('seo run takes no --expect', r.exit === 2, r.all.slice(0, 300));
    r = await go(s, ['status', URL_, '--only', 'x', '--json']);
    check('seo status takes no --only (it runs and filters nothing)', r.exit === 2, r.all.slice(0, 300));
    r = await go(s, ['dance', URL_]);
    check('seo with an unknown verb exits 2', r.exit === 2 && r.stdout.includes('seo takes run | resume | status | vantage'), r.all.slice(0, 300));
    r = await go(s, ['run', URL_, '--client', 'demo', '--env-file', join(root, 'no-such.env'), '--json']);
    check('seo run with an --env-file that cannot be read exits 2', r.exit === 2 && r.json.error.includes('--env-file is not readable'), r.all.slice(0, 300));
    r = await go(s, ['run', URL_, '--client', 'demo']);
    check('seo run text mode: a header line, the table and the counts', r.exit === 0 && r.stdout.startsWith('POSITION: ') && r.stdout.split('\n')[1].startsWith('mode RESUME: ') && r.stdout.split('\n')[2].startsWith(`seo run: ${URL_}  client demo  host ${HOST}`) && r.stdout.includes('STATE    STEP MODULE DETAIL') && r.stdout.includes('counts: RUN 1,'), r.stdout.slice(0, 400));

    // ================================================================ keys: only through with-env, only to the steps that name them, never printed
    const envFile = join(root, 'fixture.env');
    writeFileSync(envFile, `FIXTURE_KEY=${KEY}\nFIXTURE_OTHER=${KEY}2\n`);
    s = site(M(S('with-key', { script: 'scripts/keys.mjs', needsKeys: ['FIXTURE_KEY'] }), S('no-key', { script: 'scripts/keys.mjs' }), S('leaky', { script: 'scripts/leak.mjs', needsKeys: ['FIXTURE_KEY'] })));
    r = await run(s, ['--env-file', envFile]);
    const seen = id => JSON.parse(readFileSync(join(s.pewp, `${id}.json`), 'utf8'));
    check('seo run --env-file: a step that names a key gets the file\'s variables (through with-env), the key check passes', row(r, 'with-key').state === 'RUN' && seen('with-key').FIXTURE_KEY === true && seen('with-key').OMNIKOM_ENV_FILE === true, JSON.stringify(row(r, 'with-key')));
    check('seo run --env-file: a step that names no key does not get them', row(r, 'no-key').state === 'RUN' && seen('no-key').FIXTURE_KEY === false && seen('no-key').OMNIKOM_ENV_FILE === false, JSON.stringify(seen('no-key')));
    const seenSafe = id => { try { return seen(id); } catch { return {}; } };
    s = site(M(S('opt-key', { script: 'scripts/keys.mjs', optionalKeys: ['FIXTURE_KEY'] }), S('opt-none', { script: 'scripts/keys.mjs' })));
    r = await run(s, ['--env-file', envFile]);
    check('seo run --env-file: a step that names the key in optionalKeys gets it (through with-env); the same step without optionalKeys does not', seenSafe('opt-key').FIXTURE_KEY === true && seenSafe('opt-key').OMNIKOM_ENV_FILE === true && seenSafe('opt-none').FIXTURE_KEY === false && seenSafe('opt-none').OMNIKOM_ENV_FILE === false, JSON.stringify([seenSafe('opt-key'), seenSafe('opt-none')]));
    s = site(M(S('opt-absent', { script: 'scripts/keys.mjs', optionalKeys: ['FIXTURE_ABSENT_KEY'] })));
    r = await run(s, ['--env-file', envFile]);
    check('seo run --env-file: a step whose optional keys are all absent is not BLOCKED, it runs and its row is its script\'s own state', row(r, 'opt-absent')?.state === 'RUN' && seenSafe('opt-absent').FIXTURE_KEY === true, JSON.stringify(row(r, 'opt-absent')));
    s = site(M(S('with-key', { script: 'scripts/keys.mjs', needsKeys: ['FIXTURE_KEY'] }), S('no-key', { script: 'scripts/keys.mjs' }), S('leaky', { script: 'scripts/leak.mjs', needsKeys: ['FIXTURE_KEY'] })));
    r = await run(s, ['--env-file', envFile]);
    const everything = r.all + readFileSync(join(s.pewp, 'seo-run.json'), 'utf8') + readFileSync(join(s.pewp, 'seo-run', 'leaky.log'), 'utf8');
    check('seo run: a key a script prints is masked in the quoted line, the log and the step log', row(r, 'leaky').state === 'BLOCKED' && row(r, 'leaky').line.includes('<redacted:FIXTURE_KEY>') && !everything.includes(KEY), row(r, 'leaky').line);
    r = await go(s, ['status', URL_]);
    check('seo status text never shows a key either', !r.all.includes(KEY), r.all.slice(0, 200));


    // ================================================================ research on what it has [research-on-what-it-has]: the repo's .secrets/api-keys.env is the default env file; a missing optional-source key SKIPS the step
    {
      const INV = 'inv-' + randomBytes(6).toString('hex'), INV2 = 'inv2-' + randomBytes(6).toString('hex');
      const fakeRepo = name => { const d = join(root, name); mkdirSync(join(d, '.secrets'), { recursive: true }); return d; };   // an invented repo folder: the test never reads the real .secrets
      const kdir = fakeRepo('repo-with-keys'), kfile = join(kdir, '.secrets', 'api-keys.env');
      writeFileSync(kfile, `FIXTURE_KEY=${INV}\n`);
      const emptyDir = fakeRepo('repo-without-keys');
      const mk = () => site(M(S('with-key', { script: 'scripts/keys.mjs', needsKeys: ['FIXTURE_KEY'] })));
      const dflt = dir => ({ defaultEnvFile: join(dir, '.secrets', 'api-keys.env') });
      let x = mk(), r = await run(x, [], {}, dflt(kdir));
      const all1 = r.all + readFileSync(join(x.pewp, 'seo-run.json'), 'utf8');
      check('seo run: with no --env-file and a .secrets/api-keys.env in the repo, a step that names its key is not BLOCKED on it and gets it [research-on-what-it-has]', row(r, 'with-key').state === 'RUN' && JSON.parse(readFileSync(join(x.pewp, 'with-key.json'), 'utf8')).FIXTURE_KEY === true, JSON.stringify(row(r, 'with-key')));
      check('seo run: the invented key value is in no output and not in seo-run.json [research-on-what-it-has]', !all1.includes(INV), all1.slice(0, 200));
      x = mk(); r = await run(x, [], {}, dflt(emptyDir));
      check('seo run: with no --env-file and no such file, the step is BLOCKED on its key as before [research-on-what-it-has]', row(r, 'with-key').state === 'BLOCKED' && row(r, 'with-key').reason.includes('key FIXTURE_KEY not set'), JSON.stringify(row(r, 'with-key')));
      const given = join(root, 'given.env'); writeFileSync(given, `FIXTURE_OTHER=${INV2}\n`);
      x = mk(); r = await run(x, ['--env-file', given], {}, dflt(kdir));
      check('seo run: --env-file given wins over the default file (the default file is not read) [research-on-what-it-has]', row(r, 'with-key').state === 'BLOCKED', JSON.stringify(row(r, 'with-key')));
      // the flag: a missing key SKIPS the step with the line, and the step that reads its output runs
      const BM = () => M(S('demand-bing', { script: 'scripts/keys.mjs', needsKeys: ['BING_WEBMASTER_KEY'], skipWithoutKey: 'research runs without Bing demand', outputs: ['{pewp}/research/bing.json'], evidence: ['{pewp}/research/bing.json'] }),
        S('research', { dependsOn: ['demand-bing'], inputs: ['{pewp}/research/bing.json'], optionalKeys: ['BING_WEBMASTER_KEY'] }));
      x = site(BM()); r = await run(x, [], {}, dflt(emptyDir));
      const LINE = 'SKIPPED: key BING_WEBMASTER_KEY not set; research runs without Bing demand';
      check('seo run: a step with skipWithoutKey and no key is SKIPPED with the exact line, never started [research-on-what-it-has]', r.exit === 0 && row(r, 'demand-bing').state === 'SKIPPED' && row(r, 'demand-bing').line === LINE && starts(x, 'demand-bing') === 0, JSON.stringify(row(r, 'demand-bing')));
      check('seo run: research launches after the skipped demand-bing (not BLOCKED, runs) [research-on-what-it-has]', row(r, 'research').state === 'RUN' && starts(x, 'research') === 1, JSON.stringify(row(r, 'research')));
      x = site(M(S('demand-bing', { script: 'scripts/keys.mjs', needsKeys: ['BING_WEBMASTER_KEY'], outputs: ['{pewp}/research/bing.json'], evidence: ['{pewp}/research/bing.json'] }))); r = await run(x, [], {}, dflt(emptyDir));
      check('seo run: the same step without the flag is BLOCKED on the key as today [research-on-what-it-has]', row(r, 'demand-bing').state === 'BLOCKED', JSON.stringify(row(r, 'demand-bing')));
      const vm = m => { try { return validateManifest(m).problems.map(describe); } catch (e) { return [`threw: ${e.message}`]; } };
      const bad = BM(); bad.steps[0].skipWithoutKey = 3; const bad2 = M(S('a', { skipWithoutKey: 'x' }));
      check('seo validator: skipWithoutKey as a string on a step that names a key raises no skipWithoutKey problem [research-on-what-it-has]', !vm(BM()).some(p => p.includes('skipWithoutKey')), vm(BM()).join(' | '));
      check('seo validator: skipWithoutKey 3 (not a string) and skipWithoutKey on a step with no needsKeys are refused [research-on-what-it-has]', has(vm(bad), 'skipWithoutKey') && has(vm(bad2), 'skipWithoutKey'), vm(bad).concat(vm(bad2)).join(' | '));
    }

    // ================================================================ vantage: a pass-through
    s = site();
    r = await go(s, ['vantage', 'status', '--json', '--pewp', 'some/dir']);
    check('seo vantage status: the script\'s own stdout and stderr, unchanged (not wrapped), exit 0', r.exit === 0 && r.stdout === 'vantage-args ["status","--json","--pewp","some/dir"]\n' && r.stderr === 'vantage-stderr line\n', JSON.stringify([r.stdout, r.stderr, r.exit]));
    r = await go(s, ['vantage', 'start']);
    check('seo vantage start is refused (status only)', r.exit === 2 && r.stdout.includes('seo vantage takes status'), r.all.slice(0, 200));
    r = await go(s, ['vantage', 'stop']);
    check('seo vantage stop is refused (status only)', r.exit === 2 && r.stdout.includes('seo vantage takes status'), r.all.slice(0, 200));
    r = await go(s, ['vantage', 'status'], { FIXTURE_VANTAGE_EXIT: '3' });
    check('seo vantage: exit 3 comes back as 3 with the script\'s BLOCKED line unchanged', r.exit === 3 && r.stdout.endsWith('BLOCKED: the owner browser is not open | unblocks: omnikom seo vantage start\n'), JSON.stringify([r.stdout, r.exit]));
    r = await go(s, ['vantage', 'status'], { FIXTURE_VANTAGE_EXIT: '2' });
    check('seo vantage: exit 2 comes back as 2', r.exit === 2, JSON.stringify([r.stdout, r.exit]));
    // S1: seo run and seo resume run the skill check first; a failing one is exit 2 and no step starts
    {
      const sk = site();
      const failing = { skillCheck: () => ({ ok: false, problems: ['p1'] }) };
      const ra = await run(sk, [], {}, failing);
      const rb = await resume(sk, [], {}, failing);
      check('seo run and seo resume: a failing skill check is exit 2, "skill check pewp failed: p1", and no step started (S1)', ra.exit === 2 && ra.json.error === 'skill check pewp failed: p1' && rb.exit === 2 && rb.json.error === 'skill check pewp failed: p1' && rec(sk).length === 0, JSON.stringify([ra.exit, ra.json && ra.json.error, rb.exit, rb.json && rb.json.error, rec(sk).length]));
    }
    // S2: the script's exit 4 (SKIPPED: no allowed US egress) comes back as 3, with the script's own lines
    r = await go(s, ['vantage', 'status'], { FIXTURE_VANTAGE_EXIT: '4' });
    check('seo vantage: exit 4 (SKIPPED: no allowed US egress) comes back as 3, the script\'s SKIPPED line is the last line (S2)', r.exit === 3 && r.stdout.endsWith('SKIPPED: no allowed US egress\n'), JSON.stringify([r.stdout, r.exit]));
    rmSync(join(s.skill, 'scripts', 'vantage.mjs'));
    r = await go(s, ['vantage', 'status']);
    check('seo vantage: a missing script is BLOCKED (exit 3) and names it', r.exit === 3 && r.stdout.startsWith('ERROR vantage.mjs is not at ') && r.stdout.includes('scripts/vantage.mjs') && r.stdout.includes('unblocks:'), r.all.slice(0, 300));
    r = await go(s, ['vantage', 'dance']);
    check('seo vantage with an unknown verb exits 2', r.exit === 2 && r.stdout.includes('seo vantage takes status'), r.all.slice(0, 200));
    r = await go(s, ['vantage', 'status', '--fresh']);
    check('seo vantage takes only --json and --pewp', r.exit === 2 && r.stdout.includes('only --json and --pewp'), r.all.slice(0, 200));
    s = site(M(S('vantage-status', { script: 'scripts/vantage.mjs', args: ['status', '--pewp', '{pewp}'], outputs: ['{pewp}/vantage.json'], evidence: ['{pewp}/vantage.json'] }), S('after-vantage', { dependsOn: ['vantage-status'] })));
    writeFileSync(join(s.skill, 'scripts', 'vantage.mjs'), readFileSync(join(FIX, 'skill', 'scripts', 'vantage.mjs'), 'utf8').replace("console.log(`vantage-args", "(await import('node:fs')).mkdirSync(process.argv[4], { recursive: true }); (await import('node:fs')).writeFileSync(process.argv[4] + '/vantage.json', '{\"checks\":[]}'); console.log(`vantage-args"));
    r = await run(s);
    check('seo run: a vantage step is an ordinary step (its status is read, its dependents go on) and the run never calls start', row(r, 'vantage-status').state === 'RUN' && row(r, 'after-vantage').state === 'RUN' && rec(s).filter(x => x.id === 'vantage').every(x => x.args[0] === 'status') && rec(s).filter(x => x.id === 'vantage').length === 1, JSON.stringify(rec(s)));
    // ================================================================ ledger and proof-gates: the skill's merge.mjs and proof-gates.mjs, a pass-through
    {
      const { TOOL_MINUTES } = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'seo.mjs')).href);
      const A = p => resolve(p), J = x => JSON.stringify(x);
      const tools = [
        { verb: 'ledger', script: 'merge', tag: 'ledger', exitVar: 'FIXTURE_LEDGER_EXIT', codes: [2, 3, 4],
          argv: ['--proof', 'some/root', '--with', 'other/root-b', '--checklist', 'a/check'],
          want: [A('some/root'), '--proof', '--with', A('other/root-b'), '--checklist', A('a/check')],
          bad: { none: [[], [''], ['--proof']], extra: [['r', 'second']], flag: [['r', '--json'], ['r', '--fresh'], ['r', '--verify'], ['r', '--gates', 'G1'], ['r', '--shipgate', 'd'], ['r', '--expect', 'ok']], value: [['r', '--with'], ['r', '--with='], ['r', '--checklist'], ['r', '--checklist=']] } },
        { verb: 'proof-gates', script: 'proof-gates', tag: 'gates', exitVar: 'FIXTURE_GATES_EXIT', codes: [1, 2],
          argv: ['some/proof/cycle-1', '--verify', '--gates', 'G1,G7', '--checklist', 'a/check', '--shipgate', 'a/gate'],
          want: [A('some/proof/cycle-1'), '--verify', '--gates', 'G1,G7', '--checklist', A('a/check'), '--shipgate', A('a/gate')],
          bad: { none: [[], [''], ['--verify']], extra: [['c', 'second']], flag: [['c', '--json'], ['c', '--proof'], ['c', '--with', 'd'], ['c', '--expect', 'ok']], value: [['c', '--gates'], ['c', '--gates='], ['c', '--shipgate'], ['c', '--shipgate='], ['c', '--checklist=']] } },
        { verb: 'google-crawl', script: 'google-crawl', tag: 'crawl', exitVar: 'FIXTURE_CRAWL_EXIT', codes: [2, 3, 4],
          argv: ['some/run/.pewp', '--urls', 'https://a.test/,https://a.test/b', '--port', '9333'],
          want: [A('some/run/.pewp'), '--urls', 'https://a.test/,https://a.test/b', '--port', '9333'],
          bad: { none: [[], [''], ['--port', '9333']], extra: [['c', 'second']], flag: [['c', '--json'], ['c', '--verify'], ['c', '--place', 'p']], value: [['c', '--urls'], ['c', '--urls='], ['c', '--port'], ['c', '--port=']] } },
        { verb: 'gsc-inspect', script: 'gsc-inspect', tag: 'inspect', exitVar: 'FIXTURE_INSPECT_EXIT', codes: [2, 3, 4],
          argv: ['some/run/.pewp', '--urls', 'https://a.test/'],
          want: [A('some/run/.pewp'), '--urls', 'https://a.test/'],
          bad: { none: [[], [''], ['--urls', 'https://a.test/']], extra: [['c', 'second']], flag: [['c', '--json'], ['c', '--port', '9333'], ['c', '--verify']], value: [['c', '--urls'], ['c', '--urls=']] } },
      ];
      for (const t of tools) {
        const name = `seo ${t.verb}`, x = site();
        // the command puts the folder first, then the flags in the order given
        let r = await go(x, [t.verb, ...t.argv]);
        const call = rec(x)[0] || { args: [], cwd: '' };
        check(`${name}: the script gets the folder first, then the flags in the order given, every path absolute against the caller's folder`, J(call.args) === J(t.want), J([call.args, t.want, r.all.slice(0, 200)]));
        check(`${name}: the script runs in the skill folder`, norm(call.cwd).toLowerCase().endsWith(norm(x.skill).toLowerCase().split('/').slice(-2).join('/')), J([call.cwd, x.skill]));
        check(`${name}: the script's own stdout and stderr, unchanged (not wrapped), exit 0`, r.exit === 0 && r.stdout === `${t.tag}-args ${J(call.args)}\n` && r.stderr === `${t.tag}-stderr line\n`, J([r.stdout, r.stderr, r.exit]));
        for (const code of t.codes) {
          r = await go(site(), [t.verb, 'd'], { [t.exitVar]: String(code) });
          check(`${name}: exit ${code} comes back as ${code}`, r.exit === code && r.stdout.startsWith(`${t.tag}-args `), J([r.stdout, r.exit]));
        }
        r = await go(site(), [t.verb, 'd'], { FIXTURE_KEY: KEY });
        check(`${name}: a key the script prints comes back redacted on both streams`, !r.all.includes(KEY) && r.stdout.includes(`${t.tag}-key <redacted:FIXTURE_KEY>`) && r.stderr.includes(`${t.tag}-key-err <redacted:FIXTURE_KEY>`), J([r.stdout, r.stderr]).split(KEY).join('(the key)'));
        for (const [why, label] of [['none', 'no folder'], ['extra', 'an extra argument'], ['flag', 'a flag it does not take (also --json)'], ['value', 'a flag with no value']]) {
          const y = site(), got = [];
          for (const argv of t.bad[why]) { const q = await go(y, [t.verb, ...argv]); got.push([argv.join(' '), q.exit, !q.stdout.includes('seo takes')]); }
          check(`${name}: ${label} is exit 2 and nothing is started`, got.every(g => g[1] === 2 && g[2]) && rec(y).length === 0, J([got, rec(y).length]));
        }
        r = await go(site(), [t.verb, 'd'], { FIXTURE_HANG_MS: '60000' }, { toolMinutes: 0.05 });
        check(`${name}: a run past the limit is exit 1 with one stderr line saying so`, r.exit === 1 && r.stderr.endsWith(`${name}: stopped after 0.05 minutes\n`), J([r.stderr, r.exit]));
        const gone = site();
        rmSync(join(gone.skill, 'scripts', `${t.script}.mjs`), { force: true });
        r = await go(gone, [t.verb, 'd']);
        check(`${name}: a missing script is BLOCKED (exit 3) and names it`, r.exit === 3 && r.stdout.startsWith(`ERROR ${t.script}.mjs is not at `) && r.stdout.includes(`scripts/${t.script}.mjs`) && r.stdout.includes('unblocks:'), r.all.slice(0, 300));
      }
      check('seo ledger and proof-gates: the limits are 120 and 360 minutes', Boolean(TOOL_MINUTES) && TOOL_MINUTES.ledger === 120 && TOOL_MINUTES['proof-gates'] === 360, J(TOOL_MINUTES || null));
      check('seo google-crawl and gsc-inspect: the limits are 60 and 10 minutes', Boolean(TOOL_MINUTES) && TOOL_MINUTES['google-crawl'] === 60 && TOOL_MINUTES['gsc-inspect'] === 10, J(TOOL_MINUTES || null));
    }
    // ================================================================ modes: RESUME (default, adopts) and FRESH (owner 2026-11-11) [modes]
    {
      p = broke(m => { step(m, 'fx-ok').kind = 'stable'; step(m, 'fx-ok').maxAgeDays = 90; step(m, 'fx-read').kind = 'derived'; step(m, 'fx-read').maxAgeDays = null; step(m, 'fx-wait').kind = 'time-sensitive'; step(m, 'fx-wait').maxAgeDays = 0; });
      check('seo validator: kind (stable | time-sensitive | derived) and maxAgeDays (a number of 0 or more, or null) are accepted [modes]', p.length === 0, p.join(' | '));
      p = broke(m => { step(m, 'fx-ok').kind = 'sometimes'; step(m, 'fx-read').maxAgeDays = -1; });
      check('seo validator: another kind and a maxAgeDays below 0 are refused [modes]', has(p, 'kind must be stable, time-sensitive or derived') && has(p, 'maxAgeDays must be null or a number of 0 or more'), p.join(' | '));
      // evidence already on disk from an earlier run that left no log (a manual run, an older tool): a plain run adopts it and never starts the step
      const sa = site(M(S('a1'), S('a2', { dependsOn: ['a1'] }), S('a3')));
      mkdirSync(sa.pewp, { recursive: true });
      writeFileSync(join(sa.pewp, 'a1.json'), '{"done":true}');
      writeFileSync(join(sa.pewp, 'a3.json'), '');   // empty: not valid evidence, so a3 runs
      let ra = await run(sa);
      check('seo run: with valid evidence already there and no log, a plain run ADOPTS the step (RUN, adopted) and never starts it; its dependent runs; an empty file is not adopted [modes]',
        row(ra, 'a1').state === 'RUN' && starts(sa, 'a1') === 0 && ra.json.data.steps.find(x => x.id === 'a1') && row(ra, 'a2').state === 'RUN' && starts(sa, 'a2') === 1 && starts(sa, 'a3') === 1, JSON.stringify({ states: states(ra), a1: starts(sa, 'a1'), a3: starts(sa, 'a3') }));
      check('seo run: the mode is RESUME by default and is the first line of the text output [modes]', ra.json.data.mode === 'RESUME', JSON.stringify(ra.json.data.mode));
      const text = await go(sa, ['run', URL_, '--client', 'demo']);
      check('seo run (text): the first line names the mode RESUME [modes]', /^POSITION: /.test(text.stdout) && /^mode RESUME: finishing the existing run/.test(text.stdout.split('\n')[1]), text.stdout.split('\n').slice(0, 2).join(' | '));
      ra = await run(sa);
      check('seo run: a second plain run re-runs nothing (adopted and done steps stay done) [modes]', starts(sa, 'a1') === 0 && starts(sa, 'a2') === 1 && starts(sa, 'a3') === 1, JSON.stringify(rec(sa).filter(x => x.event === 'start').map(x => x.id)));
      const rf = await run(sa, ['--fresh']);
      check('seo run --fresh: the mode is FRESH, it names what it discards, and every step runs again [modes]',
        rf.json.data.mode === 'FRESH' && ['a1', 'a2', 'a3'].every(id => rf.json.data.discarded.includes(id)) && starts(sa, 'a1') === 1 && starts(sa, 'a2') === 2, JSON.stringify({ mode: rf.json.data.mode, discarded: rf.json.data.discarded }));
      const tf = await go(sa, ['run', URL_, '--client', 'demo', '--fresh']);
      check('seo run --fresh (text): the first line says FRESH and lists the discarded steps [modes]', /^POSITION: /.test(tf.stdout) && /^mode FRESH: starting over \(--fresh\); discarded 3 step\(s\) done before: a1, a2, a3/.test(tf.stdout.split('\n')[1]), tf.stdout.split('\n').slice(0, 2).join(' | '));
      // a failure the log knows is not adopted away, even when a file is there
      const sb = site(M(S('b1', { script: 'scripts/fail.mjs' })));
      await run(sb);
      mkdirSync(sb.pewp, { recursive: true }); writeFileSync(join(sb.pewp, 'b1.json'), '{"x":1}');
      const rb = await run(sb);
      check('seo run: a step the log records as FAILED is not adopted from a file that appeared later; it runs again [modes]', starts(sb, 'b1') === 2 && !(rb.json.data.steps.find(x => x.id === 'b1') || {}).adopted, JSON.stringify(states(rb)));
    }
    // ================================================================ one engine (P3.4 R2) [engine]
    // The skill's lib-pipeline.mjs is the ONE rule engine; seo-manifest.mjs only re-exports it. L(m) is the engine's problems for a manifest, C(m) is `seo status <URL_> --json` on site(m):
    // a refused manifest has its rule in L and is exit 2 with that problem's describe in C; an accepted one is ok in L and exit 0 in C.
    {
      const LIB = await import(pathToFileURL(join(REPO_ROOT, ...SKILL, 'scripts', 'lib-pipeline.mjs')).href);
      const L = m => { try { return LIB.validateManifest(m, vopts).problems; } catch (e) { return [{ rule: 'threw', step: null, detail: e.message }]; } };
      const C = m => go(site(m), ['status', URL_, '--json']);
      const BASE = () => M(S('a'), S('b', { dependsOn: ['a'] }), W('w'));
      const hit = (m, id) => m.steps.find(x => x.id === id);
      const TABLE = [
        [1, "a's exit {4: partial}", m => { hit(m, 'a').exit = { 4: 'partial: r' }; }, 'exit'],
        [2, "a's exit {5: failed}", m => { hit(m, 'a').exit = { 5: 'failed: x' }; }, 'exit'],
        [3, "a's exit {3: blocked, 4: skipped}", m => { hit(m, 'a').exit = { 3: 'blocked: x', 4: 'skipped: n' }; }, 'ok'],
        [4, 'a without kind', m => { delete hit(m, 'a').kind; }, 'required-key'],
        [5, 'a maxAgeDays of 0', m => { hit(m, 'a').maxAgeDays = 0; }, 'ok'],
        [6, 'a maxAgeDays of -1', m => { hit(m, 'a').maxAgeDays = -1; }, 'type'],
        [7, "a's script repo:tools/nope.mjs", m => { hit(m, 'a').script = 'repo:tools/nope.mjs'; }, 'script-missing'],
        [8, "a's script repo:tools/with-env.mjs", m => { hit(m, 'a').script = 'repo:tools/with-env.mjs'; }, 'ok'],
        [9, "b's id b--x", m => { hit(m, 'b').id = 'b--x'; }, 'id'],
        [10, "a's module Alpha", m => { hit(m, 'a').module = 'Alpha'; }, 'module'],
        [11, 'a without pace', m => { delete hit(m, 'a').pace; }, 'required-key'],
        [12, 'no top name', m => { delete m.name; }, 'top-level'],
        [13, 'vars with a name that is no placeholder', m => { m.vars = { nope: 'x' }; }, 'vars'],
        [14, 'a top key extra', m => { m.extra = 1; }, 'top-level'],
        [15, 'a top key coverage', m => { m.coverage = {}; }, 'ok'],
        [16, "a's hits third-party:A B", m => { hit(m, 'a').hits = 'third-party:A B'; }, 'hits'],
        [17, "a's engines []", m => { hit(m, 'a').engines = []; }, 'engines'],
        [18, "a's engines [yahoo]", m => { hit(m, 'a').engines = ['yahoo']; }, 'engines'],
        [19, "a's engines [trustpilot]", m => { hit(m, 'a').engines = ['trustpilot']; }, 'ok'],
        [20, "a's evidence []", m => { hit(m, 'a').evidence = []; }, 'evidence'],
        [21, "a's evidence with **", m => { hit(m, 'a').evidence = ['{pewp}/**/a.json']; }, 'evidence'],
        [22, "a's evidence outside every output and input", m => { hit(m, 'a').evidence = ['{pewp}/z/a.json']; }, 'evidence'],
        [23, "a's evidence a glob inside its output folder", m => { hit(m, 'a').outputs = ['{pewp}/d/']; hit(m, 'a').evidence = ['{pewp}/d/*.json']; }, 'ok'],
        [24, "a's script scripts/x.py", m => { hit(m, 'a').script = 'scripts/x.py'; }, 'script'],
        [25, "a's script ../x.mjs", m => { hit(m, 'a').script = '../x.mjs'; }, 'script'],
        [26, "a's script with a placeholder", m => { hit(m, 'a').script = 'scripts/{host}.mjs'; }, 'placeholder'],
        [27, 'w with args', m => { hit(m, 'w').args = ['x']; }, 'waiting'],
        [28, 'w with no outputs', m => { hit(m, 'w').outputs = []; }, 'waiting'],
        [29, 'a with a timeout of 0', m => { hit(m, 'a').timeoutMinutes = 0; }, 'timeout'],
      ];
      for (const [n, what, change, verdict] of TABLE) {
        const m = BASE(); change(m);
        const problems = L(m), r = await C(m);
        const want = verdict === 'ok' ? null : problems.find(p => p.rule === verdict);
        const ok = verdict === 'ok' ? problems.length === 0 && r.exit === 0 : Boolean(want) && r.exit === 2 && Boolean(r.json) && String(r.json.error).includes(LIB.describe(want));
        check(`seo one engine: case ${n}, ${what}: ${verdict === 'ok' ? 'accepted' : `refused, rule ${verdict}`} [engine]`, ok, JSON.stringify({ rules: problems.map(p => p.rule), exit: r.exit, error: r.json && r.json.error }).slice(0, 600));
      }
      // 30: the variables of a run (the golden), and a script path resolved against the repository or the skill
      let vars30 = null, script30 = null;
      try {
        const E = await lib('seo-manifest.mjs');
        const data = '/m/clients/demo/private/pewp/example.com/2026-01-01-1';
        vars30 = E.makeVars({ url: 'https://www.example.com/x', client: 'demo', skillDir: '/s', data });
        script30 = E.resolveScript('repo:tools/site-backup/backup.mjs', { skillDir: '/s', repoRoot: '/r' });
      } catch (e) { vars30 = { threw: e.message }; }
      const data30 = '/m/clients/demo/private/pewp/example.com/2026-01-01-1';
      const golden30 = { url: 'https://www.example.com/x', client: 'demo', host: 'example.com', skill: '/s', data: data30, runDir: `${data30}/site-checks/example.com`, pewp: `${data30}/site-checks/example.com/.pewp`, work: `${data30}/site-checks/example.com/work` };
      check('seo one engine: case 30, makeVars gives the golden variables ({data} is the run, work under its site folder) and resolveScript puts a repo: script under the repository [engine]', JSON.stringify(Object.entries(vars30 || {}).sort()) === JSON.stringify(Object.entries(golden30).sort()) && script30 === join('/r', 'tools/site-backup/backup.mjs'), JSON.stringify([vars30, script30]));
      // 31: the options of seo run are the engine's list; an option outside it is refused
      const runOptions = ['client', 'only', 'from', 'module', 'fresh', 'env-file', 'json'];
      const stage = await go(site(), ['run', URL_, '--client', 'demo', '--stage', 'x', '--json']);
      check('seo one engine: case 31, RUN_OPTIONS is client, only, from, module, fresh, env-file, json and seo run takes no other (--stage is exit 2) [engine]', JSON.stringify(LIB.RUN_OPTIONS) === JSON.stringify(runOptions) && stage.exit === 2 && Boolean(stage.json) && stage.json.error === 'seo run takes no --stage', JSON.stringify([LIB.RUN_OPTIONS, stage.exit, stage.json && stage.json.error]));
      // 32: T3, the CLI holds no copy of a rule: seo-manifest.mjs is the engine's names (the same objects), and no other CLI lib file (the stop code apart) defines a key list or a word table
      const reexport = await lib('seo-manifest.mjs');
      const names = Object.keys(reexport);
      const notSame = names.filter(k => reexport[k] !== LIB[k]);
      const libDir = join(CLI_ROOT, 'lib');
      const copies = readdirSync(libDir).filter(f => f.endsWith('.mjs') && f !== 'stops.mjs').filter(f => /\b(STEP_KEYS|TOP_KEYS|EXIT_WORDS|KNOWN_ENGINES)\s*=/.test(readFileSync(join(libDir, f), 'utf8')));
      check('seo one engine: case 32, every export of seo-manifest.mjs is the engine\'s own object and no CLI lib file (stops.mjs apart) defines STEP_KEYS, TOP_KEYS, EXIT_WORDS or KNOWN_ENGINES [engine]', names.length > 0 && notSame.length === 0 && copies.length === 0, JSON.stringify({ names: names.length, notSame, copies }));
    }
    // ================================================================ a client with no site: the run key profile:<slug> (NOSITE-1-KEY) [nosite-key]
    {
      const PK = 'profile:demo', pewpOf = x => join(x.skill, 'site-checks', 'demo', '.pewp'), prun = (x, extra = []) => go(x, ['run', PK, '--client', 'demo', '--json', ...extra]);
      const KA = id => ['--id', id, '--key', '{key}', '--out', `{pewp}/${id}.json`], jf = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
      const ls = d => { try { return readdirSync(d).join(); } catch { return ''; } }, keyArg = f => { const j = jf(f); return j ? j.args[j.args.indexOf('--key') + 1] : null; };
      const dat = r => (r.json && r.json.data) || {}, st = r => (dat(r).steps ? states(r) : {}), err = r => (r.json && r.json.error) || '', KEY_FILE = JSON.stringify({ key: PK, client: 'demo' });   // the key only: that the client has no site is position.json's, never a "site" in run-key.json
      let k = site(M(S('k1', { args: KA('k1') }), S('k2', { dependsOn: ['k1'], inputs: ['{pewp}/k1.json'], args: [...KA('k2'), '--read', '{pewp}/k1.json'] })));
      let kr = await prun(k);
      check('seo key: seo run profile:demo --client demo runs the manifest in site-checks/demo (the only folder), hands every step the key, writes run-key.json and the log [nosite-key]', kr.exit === 0 && dat(kr).url === PK && dat(kr).host === 'demo' && st(kr).k1 === 'RUN' && st(kr).k2 === 'RUN' && ls(join(k.skill, 'site-checks')) === 'demo' && JSON.stringify(jf(join(pewpOf(k), 'run-key.json'))) === KEY_FILE && (jf(join(pewpOf(k), 'seo-run.json')) || {}).client === 'demo' && keyArg(join(pewpOf(k), 'k1.json')) === PK, kr.all.slice(0, 300));
      k = site(M(S('k1', { args: KA('k1') }))); kr = await run(k);
      check('seo key: a url run is as before: {key} is the url, no run-key.json is written, only the host folder exists [nosite-key]', kr.exit === 0 && keyArg(join(k.pewp, 'k1.json')) === URL_ && !existsSync(join(k.pewp, 'run-key.json')) && ls(join(k.skill, 'site-checks')) === HOST, kr.all.slice(0, 300));
      k = site(M(S('k1'))); kr = await go(k, ['run', PK, '--client', 'other', '--json']);
      check('seo key: a key and a --client that disagree are refused, exit 2, and nothing is written [nosite-key]', kr.exit === 2 && err(kr).includes("belongs to client 'demo'") && !existsSync(join(k.skill, 'site-checks')) && rec(k).length === 0, kr.all.slice(0, 300));
      k = site(M(S('k1'))); await prun(k);
      kr = await go(k, ['resume', PK, '--json']); const ks = await go(k, ['status', PK, '--json']);
      check('seo key: resume and status take the key; a resume redoes nothing and leaves run-key.json as the run wrote it [nosite-key]', kr.exit === 0 && starts(k, 'k1') === 1 && JSON.stringify(jf(join(pewpOf(k), 'run-key.json'))) === KEY_FILE && ks.exit === 0 && dat(ks).hasLog === true && dat(ks).host === 'demo' && dat(ks).counts.RUN === 1, kr.all.slice(0, 200) + ks.all.slice(0, 200));
      const bad = [], badSites = [];
      for (const b of ['profile:Bad Slug', 'profile:', 'profile:a--b']) { const x = site(M(S('k1'))); badSites.push(x); bad.push(await go(x, ['run', b, '--client', 'demo', '--json'])); }
      check('seo key: a malformed profile key is exit 2 naming the form, and nothing is written [nosite-key]', bad.every(x => x.exit === 2 && err(x).includes('a profile key is profile:<slug>')) && badSites.every(x => !existsSync(join(x.skill, 'site-checks')) && rec(x).length === 0), bad.map(x => err(x)).join(' | '));
      k = site(M(S('k1'))); kr = await go(k, ['run', 'profile:localhost', '--client', 'localhost', '--json']);
      check('seo key: the slug localhost is refused as a host name, exit 2, and nothing is written [nosite-key]', kr.exit === 2 && err(kr).includes('localhost is a host name') && !existsSync(join(k.skill, 'site-checks')) && rec(k).length === 0, kr.all.slice(0, 300));
      k = site(M(S('k1'))); mkdirSync(pewpOf(k), { recursive: true });   // a site's run already holds site-checks/demo: its log, and no run-key.json
      writeFileSync(join(pewpOf(k), 'seo-run.json'), JSON.stringify({ version: 1, url: 'http://demo/', client: 'demo', host: 'demo', runStartedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), steps: [] }));
      kr = await prun(k);
      check('seo key: a slug whose folder already holds a site run (no run-key.json) is refused, exit 2, the folder named, nothing started or written [nosite-key]', kr.exit === 2 && err(kr).includes('site-checks/demo') && err(kr).includes('already exists') && err(kr).includes('choose another slug, or put the folder') && ls(pewpOf(k)) === 'seo-run.json' && rec(k).length === 0, kr.all.slice(0, 300));
      k = site(M(S('u1', { args: ['--id', 'u1', '--url', '{url}', '--out', '{pewp}/u1.json'] }))); kr = await prun(k);
      check('seo key: a step that asks for {url} on a profile key is not run with the key as its url: exit 2, the run refused before any step, nothing started or written [nosite-key]', kr.exit === 2 && err(kr).includes('the placeholder {url} has no value for this run') && rec(k).length === 0 && !existsSync(join(k.skill, 'site-checks')), kr.all.slice(0, 300));
      k = site(M(S('loc', { script: 'scripts/state.mjs', args: ['{key}', '--cwd', '{data}', '--init', 'x'], outputs: ['{pewp}/state.json'], evidence: ['{pewp}/state.json'] })));
      for (const f of ['state.mjs', 'lib-main.mjs']) cpSync(join(REPO_ROOT, ...SKILL, 'scripts', f), join(k.skill, 'scripts', f));   // the real locate, run by the runner as a step
      kr = await prun(k);
      check('seo key: the folder the runner makes for the key is the folder state.mjs locates for it (the step wrote its state file where the runner looked) [nosite-key]', kr.exit === 0 && st(kr).loc === 'RUN' && (jf(join(pewpOf(k), 'state.json')) || {}).kind === 'profile', kr.all.slice(0, 300));
      const gi = join(pewpOf(k), '.gitignore');
      check('seo key: the state file state.mjs wrote for the key sits in a .pewp whose .gitignore is * (the profile kind is not committed like a repo) [nosite-key]', existsSync(gi) && readFileSync(gi, 'utf8') === '*\n', kr.all.slice(0, 200));
    }
    // ================================================================ a step the run's rule skips is never started; what "finished" says (NOSITE-2-SKIP) [nosite-skip]
    {
      const PK = 'profile:demo', pewpOf = x => join(x.skill, 'site-checks', 'demo', '.pewp'), canary = x => join(x.skill, 'site-checks', 'demo', 'work', 'canary.s');
      const prun = (x, extra = [], env, seo) => go(x, ['run', PK, '--client', 'demo', '--json', ...extra], env, seo), jf = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
      const ls = d => { try { return readdirSync(d).join(); } catch { return ''; } }, last = t => String(t).trimEnd().split('\n').at(-1);
      const dat = r => (r.json && r.json.data) || {}, st = r => (dat(r).steps ? states(r) : {}), rw = (r, id) => (dat(r).steps ? row(r, id) : {});
      const fin = async (x, key = URL_) => last((await go(x, ['status', key])).stdout), put = (x, name, body) => writeFileSync(join(x.skill, 'scripts', name), body);
      const SK = { skipWhen: ['site-none'], args: ['--id', 'sk', '--mark', '{work}/canary.s', '--out', '{pewp}/sk.json'] }, WV = { '{pewp}/sk.json': 'sk' };
      const M1 = (...more) => M(S('a'), S('sk', SK), S('dep', { dependsOn: ['a', 'sk'], inputs: ['{pewp}/sk.json'], unlessSkipped: WV }), ...more);
      let k = site(M1()), kr = await prun(k);
      check('seo skip: on a no-site key a step with skipWhen is never started: SKIPPED with the rule\'s sentence, its canary file absent, its dependent runs, exit 0 [nosite-skip]', kr.exit === 0 && JSON.stringify(st(kr)) === JSON.stringify({ a: 'RUN', sk: 'SKIPPED', dep: 'RUN' }) && rw(kr, 'sk').detail === 'SKIPPED: the client has no site (position.json)' && !existsSync(canary(k)) && starts(k, 'sk') === 0 && starts(k, 'dep') === 1, kr.all.slice(0, 400));
      check('seo skip: {pewp}/skipped/<id>.json says which step, which rule and which key, and only a skipped step has one [nosite-skip]', JSON.stringify(jf(join(pewpOf(k), 'skipped', 'sk.json'))) === JSON.stringify({ id: 'sk', rule: 'site-none', reason: 'the client has no site', key: PK, source: 'position.json' }) && ls(join(pewpOf(k), 'skipped')) === 'sk.json', ls(join(pewpOf(k), 'skipped')));
      const ku = site(M1()), ur = await run(ku);
      check('seo skip: the same manifest on a url runs the step: no run-key.json, no skipped folder, none skipped by rule [nosite-skip]', ur.exit === 0 && JSON.stringify(st(ur)) === JSON.stringify({ a: 'RUN', sk: 'RUN', dep: 'RUN' }) && existsSync(join(ku.work, 'canary.s')) && !existsSync(join(ku.pewp, 'skipped')) && !existsSync(join(ku.pewp, 'run-key.json')) && (dat(ur).skippedBy || {}).rule === 0, ur.all.slice(0, 400));
      const k4 = site(M1()), r4 = await prun(k4, ['--only', 'a']), r4b = await prun(k4, ['--only', 'sk']);
      check('seo skip: the rule beats --only: a step the filter did not select is SKIPPED, never NOT RUN (an unselected step that is not skipped is), and --only naming it starts nothing [nosite-skip]', r4.exit === 0 && rw(r4, 'sk').state === 'SKIPPED' && rw(r4, 'dep').state === 'NOT RUN' && r4b.exit === 0 && rw(r4b, 'sk').state === 'SKIPPED' && !existsSync(canary(k4)) && starts(k4, 'sk') === 0, JSON.stringify([st(r4), st(r4b)]));
      const k5 = site(M1()), r5 = await prun(k5, ['--from', 'sk']);
      check('seo skip: the rule beats --from: the step it names is SKIPPED, its canary file absent [nosite-skip]', r5.exit === 0 && rw(r5, 'sk').state === 'SKIPPED' && !existsSync(canary(k5)) && starts(k5, 'sk') === 0, JSON.stringify(st(r5)));
      const k6 = site(M1()); await prun(k6); const r6 = await prun(k6, ['--fresh']);
      check('seo skip: the rule beats --fresh: everything else is redone (a started twice), the skipped step is never started [nosite-skip]', r6.exit === 0 && rw(r6, 'sk').state === 'SKIPPED' && starts(k6, 'a') === 2 && starts(k6, 'sk') === 0 && !existsSync(canary(k6)), JSON.stringify(st(r6)) + starts(k6, 'a'));
      const k7 = site(M1()); await prun(k7); mkdirSync(pewpOf(k7), { recursive: true });   // the log forgets sk and valid old evidence of it is on disk: adoption would take it
      const lg = jf(join(pewpOf(k7), 'seo-run.json')) || { version: 1, steps: [] }; lg.steps = lg.steps.filter(x => x.id !== 'sk');
      writeFileSync(join(pewpOf(k7), 'seo-run.json'), JSON.stringify(lg)); writeFileSync(join(pewpOf(k7), 'sk.json'), '{"old":"evidence"}\n');
      const r7 = await prun(k7);
      check('seo skip: the rule beats adoption: a skipped step with valid old evidence on disk and no log entry is SKIPPED, not adopted as RUN [nosite-skip]', r7.exit === 0 && rw(r7, 'sk').state === 'SKIPPED' && !rw(r7, 'sk').how && starts(k7, 'sk') === 0, JSON.stringify(st(r7)));
      const k8 = site(M1()); mkdirSync(k8.pewp, { recursive: true }); writeFileSync(join(k8.pewp, 'run-key.json'), JSON.stringify({ key: PK, client: 'demo', site: 'none' }));   // another key's run-key.json sits in this url run's folder
      const r8 = await run(k8);
      check('seo skip: a run-key.json of another key does not skip the steps of a url run (the rule holds only when its key equals the run\'s key) [nosite-skip]', r8.exit === 0 && JSON.stringify(st(r8)) === JSON.stringify({ a: 'RUN', sk: 'RUN', dep: 'RUN' }) && existsSync(join(k8.work, 'canary.s')) && !existsSync(join(k8.pewp, 'skipped')), JSON.stringify(st(r8)));
      const k9 = site(M1(S('dep2', { dependsOn: ['sk'], inputs: ['{pewp}/sk.json'] }))), r9 = await prun(k9);
      check('seo skip: an input waived by unlessSkipped lets its reader run; the same input unwaived BLOCKS the other reader, naming the file and its writer [nosite-skip]', st(r9).dep === 'RUN' && st(r9).dep2 === 'BLOCKED' && rw(r9, 'dep2').detail.includes('sk.json (written by sk)') && starts(k9, 'dep') === 1 && starts(k9, 'dep2') === 0, r9.all.slice(0, 400));
      const k10 = site(M(S('sk', { skipWhen: ['site-none'], script: 'scripts/skipped.mjs', args: ['--id', 'sk'] }), S('dep', { dependsOn: ['sk'], inputs: ['{pewp}/sk.json'], unlessSkipped: WV }))), r10 = await run(k10);
      check('seo skip: a step SKIPPED by its own script is not skipped by rule: on a url the waiver does not apply (the reader is BLOCKED) and the split counts it by script [nosite-skip]', st(r10).sk === 'SKIPPED' && st(r10).dep === 'BLOCKED' && rw(r10, 'dep').detail.includes('sk.json (written by sk)') && starts(k10, 'dep') === 0 && JSON.stringify(dat(r10).skippedBy) === JSON.stringify({ rule: 0, script: 1 }), r10.all.slice(0, 400));
      const k11 = site(M(S('a'), S('sk', { skipPassesOn: true, script: 'scripts/skipped.mjs', args: ['--id', 'sk'] }), S('only', { dependsOn: ['sk'], inputs: ['{pewp}/sk.json'] }), S('next', { dependsOn: ['only'], inputs: ['{pewp}/only.json'] }), S('both', { dependsOn: ['a', 'sk'], inputs: ['{pewp}/a.json', '{pewp}/sk.json'] }))), r11 = await run(k11);
      check('seo skip: a script-skipped step with skipPassesOn blocks nothing: a reader of it alone is SKIPPED (and so on down), a reader with other sources runs [nosite-skip]', r11.exit === 0 && JSON.stringify(st(r11)) === JSON.stringify({ a: 'RUN', sk: 'SKIPPED', only: 'SKIPPED', next: 'SKIPPED', both: 'RUN' }) && rw(r11, 'only').detail === 'SKIPPED: nothing to work on, sk was skipped' && starts(k11, 'only') === 0 && starts(k11, 'both') === 1, r11.all.slice(0, 600));
      const t11 = await go(k, ['status', PK]), L = t11.stdout.trimEnd().split('\n'), ci = L.findIndex(l => l.startsWith('counts: '));
      check('seo status: the line "SKIPPED by rule 1, SKIPPED by script 0" follows the counts line and the last line is "finished: yes" [nosite-skip]', t11.exit === 0 && ci > 0 && L[ci + 1] === 'SKIPPED by rule 1, SKIPPED by script 0' && L.at(-1) === 'finished: yes', t11.stdout.slice(-400));
      // finished (ruling 3): the engine's own causes, each with its case
      const k12 = site(M(S('kb', { script: 'scripts/keys.mjs', needsKeys: ['FIXTURE_KEY'] }), S('kd', { dependsOn: ['kb'] }), S('ok1'))), r12 = await run(k12), f12 = await fin(k12);
      check('seo status: a missing key and the step that waits only on it are blocked from outside: "finished: yes, 2 blocked from outside", exit 0 [nosite-skip]', r12.exit === 0 && st(r12).kb === 'BLOCKED' && st(r12).kd === 'BLOCKED' && JSON.stringify(dat(r12).finished) === JSON.stringify({ done: true, blockedOutside: 2, open: [] }) && f12 === 'finished: yes, 2 blocked from outside', f12);
      // the marker at the end of a script's own BLOCKED line (ruling 8): the fixture blocked-line.mjs prints the line it is handed and exits 3
      const mline = (id, tail) => `BLOCKED: ${id} cannot go on | unblocks: do it${tail}`, BL = (id, line) => S(id, { script: 'scripts/blocked-line.mjs', args: ['--id', id, '--line', line] });
      const LK = mline('mk', ' | outside: key'), LS = mline('ms', ' | outside: stop'), LO = mline('mo', ' | outside: source'), LU = mline('mu', ' | outside: owner'), LM = 'BLOCKED: mm says | outside: key | inside its reason | unblocks: do it';
      const outRow = (r, id, line) => { const x = rw(r, id); return x.state === 'BLOCKED' && x.exit === 3 && x.line === line && x.outside === true; }, inRow = (r, id, line) => { const x = rw(r, id); return x.state === 'BLOCKED' && x.exit === 3 && x.line === line && !x.outside; };
      const kA = site(M(BL('mk', LK), BL('ms', LS), BL('mo', LO), S('ok1'))), rA = await run(kA), fA = await fin(kA);
      const kB = site(M(S('mn', { script: 'scripts/blocked.mjs' }), BL('mu', LU), BL('mm', LM), S('ok1'))), rB = await run(kB), fB = await fin(kB);
      check('seo status: a script\'s BLOCKED line that ends with " | outside: key" is blocked from outside, and a marked line is no contract break (state BLOCKED, exit 3, the line quoted whole) [nosite-skip]', outRow(rA, 'mk', LK), JSON.stringify(rw(rA, 'mk')));
      check('seo status: a script\'s BLOCKED line that ends with " | outside: stop" is blocked from outside [nosite-skip]', outRow(rA, 'ms', LS), JSON.stringify(rw(rA, 'ms')));
      check('seo status: a script\'s BLOCKED line that ends with " | outside: source" is blocked from outside, and the three together read "finished: yes, 3 blocked from outside" [nosite-skip]', outRow(rA, 'mo', LO) && fA === 'finished: yes, 3 blocked from outside', fA + ' ' + JSON.stringify(rw(rA, 'mo')));
      check('seo status: a script\'s BLOCKED line with no marker is inside, even when its prose names a key (a claim is never read from prose) [nosite-skip]', inRow(rB, 'mn', 'BLOCKED: the key is not set | unblocks: set the key'), JSON.stringify(rw(rB, 'mn')));
      check('seo status: a marker with another word after "outside:" is inside [nosite-skip]', inRow(rB, 'mu', LU), JSON.stringify(rw(rB, 'mu')));
      check('seo status: " | outside: key" standing mid-line, inside the reason, is inside, and the three inside lines read "finished: no (3 BLOCKED)" [nosite-skip]', inRow(rB, 'mm', LM) && fB === 'finished: no (3 BLOCKED)', fB + ' ' + JSON.stringify(rw(rB, 'mm')));
      const k20 = site(M(S('lonely', { inputs: ['{pewp}/ghost.json'] }), S('hv', { heavy: true }), S('ok1'))), r20 = await run(k20, [], {}, { heavyScript: join(root, 'no-such-heavy.mjs') }), f20 = await fin(k20);
      check('seo status: a missing input file and a missing heavy.mjs are blocked from INSIDE: "finished: no (2 BLOCKED)" [nosite-skip]', r20.exit === 0 && st(r20).lonely === 'BLOCKED' && st(r20).hv === 'BLOCKED' && f20 === 'finished: no (2 BLOCKED)', f20);
      const k21 = site(M(S('f', { script: 'scripts/fail.mjs' }), S('fd', { dependsOn: ['f'] }), S('ok1'))), r21 = await run(k21), f21 = await fin(k21);
      check('seo status: a FAILED step and the step that waits on it are not finished: "finished: no (1 BLOCKED, 1 FAILED)" [nosite-skip]', r21.exit === 1 && f21 === 'finished: no (1 BLOCKED, 1 FAILED)', f21);
      const f22 = await fin(site(M(S('x1'), S('x2'))));
      check('seo status: with no run log every step is NOT RUN and the last line is "finished: no (2 NOT RUN)" [nosite-skip]', f22 === 'finished: no (2 NOT RUN)', f22);
      const k23 = site(M(W('w1'), S('p1', { script: 'scripts/partial.mjs' }))), r23 = await run(k23), f23 = await fin(k23);
      check('seo status: a WAITING step and a PARTIAL step are open: "finished: no (1 WAITING, 1 PARTIAL)" [nosite-skip]', r23.exit === 0 && f23 === 'finished: no (1 WAITING, 1 PARTIAL)', f23);
      const t24 = await go(site(M(S('x1'))), ['run', URL_, '--client', 'demo']);
      check('seo run (text) prints no finished line: its last line is the module line; only seo status ends with finished: [nosite-skip]', t24.exit === 0 && !t24.stdout.includes('finished:') && last(t24.stdout).startsWith('module '), last(t24.stdout));
    }

    // ================================================================ what a resume takes over (SKILL-ADOPT-1) [adopt]
    {
      const D = 86400000, H = 3600000, REC = '{"step":"x","status":"blocked","blocked":"set FIXTURE_KEY"}', how = (r, id) => String((row(r, id) || {}).how || '');
      const put = (s, rel, body, ms) => { const f = join(s.pewp, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, body); if (ms) touch(f, ms); return f; };
      const sg = site(M(S('old', { kind: 'time-sensitive', maxAgeDays: 1 }), S('young', { kind: 'time-sensitive', maxAgeDays: 1 }), S('free'), S('v0', { kind: 'time-sensitive', maxAgeDays: 0 })));
      put(sg, 'old.json', '{"x":1}', -2 * D - H); put(sg, 'young.json', '{"x":1}', -H); put(sg, 'free.json', '{"x":1}', -10 * D); put(sg, 'v0.json', '{"x":1}', -H);
      let r = await run(sg);
      check('seo adopt: C1 evidence older than its maxAgeDays is not adopted: the step runs, its row says "over age: 2.0 days, limit 1" [adopt]', starts(sg, 'old') === 1 && row(r, 'old').state === 'RUN' && how(r, 'old') === 'over age: 2.0 days, limit 1', JSON.stringify(row(r, 'old')));
      check('seo adopt: C2 within the limit (1 hour of 1 day) or with no limit (null, 10 days) the step is adopted, not run [adopt]', starts(sg, 'young') === 0 && starts(sg, 'free') === 0 && how(r, 'young') === 'adopted' && how(r, 'free') === 'adopted', JSON.stringify(states(r)));
      check('seo adopt: C3 maxAgeDays 0 adopts nothing from before the run: the step runs [adopt]', starts(sg, 'v0') === 1, JSON.stringify(row(r, 'v0')));
      touch(join(sg.pewp, 'young.json'), -2 * D - H); r = await run(sg);
      check('seo adopt: C4 a step the log holds as adopted runs again once its evidence is over age [adopt]', starts(sg, 'young') === 1 && how(r, 'young') === 'over age: 2.0 days, limit 1', JSON.stringify(row(r, 'young')));
      // an evidence file that carries its own date (datedBy): the age and the refusal read it [adopt-dated]
      const ASK = (ms, body = {}) => JSON.stringify({ askedAt: new Date(Date.now() + ms).toISOString(), ...body });
      const sd = site(M(S('dated', { kind: 'time-sensitive', maxAgeDays: 30, datedBy: 'askedAt' }), S('after', { kind: 'time-sensitive', maxAgeDays: 30, datedBy: 'askedAt' }), S('nodate', { kind: 'time-sensitive', maxAgeDays: 30 })));
      put(sd, 'dated.json', ASK(-12 * D), -0); put(sd, 'after.json', ASK(0), -2 * D); put(sd, 'nodate.json', '{"x":1}', -2 * D);
      r = await run(sd);
      check('seo adopt: D1 a step whose file says it was asked 12 days ago (written now) is adopted and says "adopted, 12.0 days old (limit 30)" [adopt-dated]', starts(sd, 'dated') === 0 && /adopted, 12\.0 days old \(limit 30\)/.test(row(r, 'dated').detail), JSON.stringify(row(r, 'dated')));
      check('seo adopt: D2 a step whose date is later than its file is refused ("is later than the file") and runs again; a step with no datedBy says what it said before [adopt-dated]', starts(sd, 'after') === 1 && how(r, 'after').includes('is later than the file') && starts(sd, 'nodate') === 0 && /adopted, 2\.0 days old \(limit 30\)/.test(row(r, 'nodate').detail), how(r, 'after') + ' | ' + JSON.stringify(row(r, 'nodate')));
      const AP = (id, over = {}) => W(id, { needsBrowser: 'none', needsPerson: true, inputs: [`{pewp}/${id}-src.json`], outputs: [`{pewp}/approved/${id}.json`], evidence: [`{pewp}/approved/${id}.json`], ...over });
      const sp = site(M(AP('same'), AP('diff'), AP('cap', { needsPerson: false, needsBrowser: 'owner' })));
      for (const id of ['same', 'diff', 'cap']) { put(sp, `approved/${id}.json`, '{"q":1}', -2 * H); put(sp, `${id}-src.json`, id === 'diff' ? '{"q":2}' : '{"q":1}', -H); }
      r = await run(sp);
      check('seo adopt: C5 an approval whose newer input has the approved copy\'s own bytes is adopted [adopt]', row(r, 'same').state === 'RUN' && how(r, 'same') === 'adopted', JSON.stringify(row(r, 'same')));
      check('seo adopt: C6 an approval whose newer input has other bytes is WAITING [adopt]', row(r, 'diff').state === 'WAITING', JSON.stringify(row(r, 'diff')));
      check('seo adopt: C7 an owner capture with a newer input of the same bytes is WAITING (only an approval compares bytes) [adopt]', row(r, 'cap').state === 'WAITING', JSON.stringify(row(r, 'cap')));
      r = await run(sp);
      check('seo adopt: C8 on the next run the adopted approval stays RUN (already done), not WAITING [adopt]', row(r, 'same').state === 'RUN' && how(r, 'same') === 'already done', JSON.stringify(row(r, 'same')));
      const sk = site(M(S('bl', { needsKeys: ['FIXTURE_KEY'] }), S('bl2'), W('caps', { outputs: ['{pewp}/captures/caps/'], evidence: ['{pewp}/captures/caps/*.json'] }), S('was')));
      put(sk, 'bl.json', REC); put(sk, 'bl2.json', REC); put(sk, 'captures/caps/a.json', REC, -H); put(sk, 'captures/caps/b.json', '{"rows":1}', -H);
      r = await run(sk);
      check('seo adopt: C9 a BLOCKED record is not adopted: BLOCKED by its key, nothing started, the row quotes the record\'s unblock text [adopt]', row(r, 'bl').state === 'BLOCKED' && starts(sk, 'bl') === 0 && row(r, 'bl').detail.includes('holds only BLOCKED records: set FIXTURE_KEY'), JSON.stringify(row(r, 'bl')));
      check('seo adopt: C10 a step whose evidence is a BLOCKED record runs [adopt]', starts(sk, 'bl2') === 1 && row(r, 'bl2').state === 'RUN', JSON.stringify(row(r, 'bl2')));
      check('seo adopt: C11 one BLOCKED record among real files is still a result: the capture is adopted [adopt]', row(r, 'caps').state === 'RUN' && how(r, 'caps') === 'adopted', JSON.stringify(row(r, 'caps')));
      writeFileSync(join(sk.pewp, 'was.json'), REC); r = await run(sk);
      check('seo adopt: C12 a step the log holds as RUN whose evidence became a BLOCKED record runs again [adopt]', starts(sk, 'was') === 2 && how(r, 'was').includes('holds only BLOCKED records'), JSON.stringify(row(r, 'was')));
    }

    // ---- stations (AB-1): `seo station` writes the sheet and exits 0 / 1, `seo rule` records "not gathered" for one step [stations]
    {
      const SM = () => ({ ...M(S('ok-a', {}), S('blk', { script: 'scripts/blocked.mjs', args: ['--id', 'blk'] }), S('ok-b', {})), stations: [{ id: 'one', what: 'the first block' }, { id: 'two', what: 'the second block' }] });
      const withStation = m => { const to = { 'ok-a': 'one', blk: 'two', 'ok-b': 'two' }; for (const x of m.steps) x.station = to[x.id]; return m; };
      const sheetJson = s => join(s.pewp, 'stations', 'sheet.json'), sheetMd = s => join(s.pewp, 'stations', 'sheet.md'), rulingsFile = s => join(s.pewp, 'stations', 'rulings.json');
      const sx = site(withStation(SM()));
      await run(sx);
      let r = await go(sx, ['station', URL_]);
      const mdText = existsSync(sheetMd(sx)) ? readFileSync(sheetMd(sx), 'utf8') : '', js = existsSync(sheetJson(sx)) ? JSON.parse(readFileSync(sheetJson(sx), 'utf8')) : null;
      check('seo station: one BLOCKED step: exit 1, both sheet files written, the text names the open station and carries the script\'s line word for word [stations]',
        r.exit === 1 && /^STATION one: CLOSED$/m.test(r.stdout) && r.stdout.includes('STATION two: OPEN (1 to judge, 0 not run)') && r.stdout.includes('blk | BLOCKED | BLOCKED: the key is not set | unblocks: set the key | no ruling') && mdText === r.stdout.replace(/\n$/, '') + '\n' && js && js.stations.find(x => x.id === 'two').verdict === 'OPEN', r.all.slice(0, 500));
      r = await go(sx, ['rule', URL_, 'blk', '--why', 'the key is not ours to get', '--by', 'agent', '--json']);
      const rl = existsSync(rulingsFile(sx)) ? JSON.parse(readFileSync(rulingsFile(sx), 'utf8')) : {};
      check('seo rule: a ruling on the BLOCKED step exits 0 and writes rulings.json (not gathered, the why, who, and the row\'s state and detail) [stations]', r.exit === 0 && rl.blk && rl.blk.ruling === 'not gathered' && rl.blk.why === 'the key is not ours to get' && rl.blk.by === 'agent' && rl.blk.state === 'BLOCKED' && rl.blk.detail === 'BLOCKED: the key is not set | unblocks: set the key', r.all.slice(0, 400) + JSON.stringify(rl));
      r = await go(sx, ['station', URL_]);
      check('seo station: after the ruling every station is CLOSED, exit 0, and the ruled step\'s line carries the why [stations]', r.exit === 0 && r.stdout.includes('STATION two: CLOSED') && r.stdout.includes('| not gathered: the key is not ours to get'), r.all.slice(0, 500));
      r = await go(sx, ['station', URL_, '--station', 'one', '--json']);
      check('seo station: --station picks one station [stations]', r.exit === 0 && r.json && r.json.data.stations.length === 1 && r.json.data.stations[0].id === 'one', r.all.slice(0, 300));
      r = await go(sx, ['station', URL_, '--station', 'nowhere']);
      check('seo station: an unknown --station is exit 2 and lists the ids [stations]', r.exit === 2 && r.stdout.includes('nowhere') && r.stdout.includes('one') && r.stdout.includes('two'), r.all.slice(0, 300));
      r = await go(sx, ['rule', URL_, 'no-such-step', '--why', 'x', '--by', 'agent']);
      check('seo rule: an unknown step id is exit 2 and names the step [stations]', r.exit === 2 && r.stdout.includes("no step 'no-such-step'") && !r.stdout.includes('seo takes'), r.all.slice(0, 300));
      const sy = site(withStation(SM()));
      await run(sy);
      r = await go(sy, ['rule', URL_, 'ok-a', '--why', 'x', '--by', 'agent']);
      check('seo rule: a ruling on a RUN step is exit 1 with REFUSED and writes nothing [stations]', r.exit === 1 && r.stdout.includes('REFUSED') && !existsSync(rulingsFile(sy)) && !existsSync(sheetJson(sy)), r.all.slice(0, 300));
      r = await go(sy, ['rule', URL_, 'blk', '--why', '  ', '--by', 'agent']);
      check('seo rule: a blank why is exit 1 with REFUSED and writes nothing [stations]', r.exit === 1 && r.stdout.includes('REFUSED') && !existsSync(rulingsFile(sy)), r.all.slice(0, 300));
      const sz = site(M(S('ok-a', {})));
      await run(sz);
      r = await go(sz, ['station', URL_]);
      check('seo station: a manifest that declares no stations is exit 2 [stations]', r.exit === 2 && r.stdout.includes('no stations'), r.all.slice(0, 300));
    }

    // ================================================================ AB-11: the run goes on past a source that was ruled "not gathered" [rulings]
    // Every ruling is made by the REAL command `seo rule`; the runner reads rulings.json and only `seo rule` writes it.
    {
      const RM = (...steps) => { const m = { ...M(...steps), stations: [{ id: 'all', what: 'every step' }] }; for (const x of m.steps) x.station = 'all'; return m; };
      const rulingsPath = s => join(s.pewp, 'stations', 'rulings.json');
      const ruleIt = (s, id) => go(s, ['rule', URL_, id, '--why', 'the page cannot be had', '--by', 'agent', '--json']);
      const sheet = s => go(s, ['station', URL_, '--json']);
      const lastOf = r => r.stdout.trim().split('\n').at(-1);
      const logOf = s => { try { return JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8')); } catch { return {}; } };
      const rd = (r, id) => (r.json && r.json.data ? row(r, id) : undefined) || { state: '(no table)', detail: '', ruling: undefined };
      const flows = (extra = []) => RM(S('fx-run'), W('fx-cap'), S('fx-imp', { dependsOn: ['fx-cap'] }), S('fx-mix', { dependsOn: ['fx-cap', 'fx-run'] }), S('fx-after', { dependsOn: ['fx-imp'] }), ...extra);
      const WAITS = 'BLOCKED: waits for fx-cap (WAITING) | unblocks: fx-cap reaching RUN';
      const SKIP_LINE = 'SKIPPED: its source fx-cap was ruled not gathered';

      // R1: no ruling: today's behaviour
      const sa = site(flows());
      let r = await run(sa);
      check('seo rulings R1: no ruling: fx-imp and fx-mix are BLOCKED with today\'s line, nothing started, no rulingsProblem in the log [rulings]',
        rd(r, 'fx-imp').state === 'BLOCKED' && rd(r, 'fx-imp').detail === WAITS && rd(r, 'fx-mix').state === 'BLOCKED' && rd(r, 'fx-mix').detail === WAITS && starts(sa, 'fx-imp') === 0 && starts(sa, 'fx-mix') === 0 && logOf(sa).rulingsProblem === undefined, JSON.stringify(r.json && r.json.data.steps.map(x => [x.id, x.state, x.detail])));

      // R2: fx-cap ruled, then seo resume
      let q = await ruleIt(sa, 'fx-cap');
      check('seo rulings R2: seo rule on the waiting capture is accepted (exit 0)', q.exit === 0, q.all.slice(0, 300));
      r = await resume(sa);
      const rowCap = rd(r, 'fx-cap'), rowImp = rd(r, 'fx-imp');
      check('seo rulings R2: fx-cap keeps its state WAITING and its row says ruling "not gathered"', rowCap.state === 'WAITING' && rowCap.ruling === 'not gathered', JSON.stringify(rowCap));
      check('seo rulings R2: fx-imp (its only dependency ruled) is SKIPPED by rule with the line of D, its script never started and left no trace',
        rowImp.state === 'SKIPPED' && rowImp.detail === SKIP_LINE && rowImp.rule === 'source-ruled' && starts(sa, 'fx-imp') === 0 && !existsSync(join(sa.pewp, 'fx-imp.json')), JSON.stringify(rowImp) + ' starts ' + starts(sa, 'fx-imp'));
      check('seo rulings R2: fx-mix (one dependency gathered) RAN, and fx-after ran as after any SKIPPED step', rd(r, 'fx-mix').state === 'RUN' && starts(sa, 'fx-mix') === 1 && rd(r, 'fx-after').state === 'RUN' && starts(sa, 'fx-after') === 1, JSON.stringify(states(r)));
      q = await sheet(sa);
      check('seo rulings R2: seo station exits 0 with no further ruling, and the run\'s exit code is 0', q.exit === 0 && r.exit === 0 && q.json && q.json.data.ok === true, `station ${q.exit} run ${r.exit} ${q.all.slice(0, 300)}`);
      const t = await go(sa, ['resume', URL_]);
      check('seo rulings R2: the text row of the ruled step ends with " (ruled not gathered)" and the run prints the counts line "not gathered by ruling 2" (fx-cap ruled, fx-imp skipped)',
        t.exit === 0 && /^WAITING\s+fx-cap\s+m\s+needs the owner's browser \(ruled not gathered\)$/m.test(t.stdout) && /^not gathered by ruling 2$/m.test(t.stdout), t.all.slice(0, 1500));

      // R6: the last line of seo status
      let s6 = await go(sa, ['status', URL_]);
      check('seo rulings R6: seo status after R2 ends with "finished: yes, 2 not gathered by ruling"', lastOf(s6) === 'finished: yes, 2 not gathered by ruling', lastOf(s6));
      const sb = site(flows([W('fx-cap2')]));
      await run(sb);
      await ruleIt(sb, 'fx-cap');
      await resume(sb);
      s6 = await go(sb, ['status', URL_]);
      check('seo rulings R6: with one unruled waiting step left the last line is "finished: no (1 WAITING)", the ruled one is not counted', lastOf(s6) === 'finished: no (1 WAITING)', lastOf(s6));
      const sb2 = site(flows());
      await run(sb2);
      s6 = await go(sb2, ['status', URL_]);
      check('seo rulings R6: without a ruling the last line is the old one: finished: no (and no counts line, no "not gathered" word)', /^finished: no \(/.test(lastOf(s6)) && !s6.stdout.includes('not gathered'), lastOf(s6));

      // R3: the ruling no longer counts when the BLOCKED line changes between two runs
      const sc = site(RM(S('fx-ctl', { script: 'scripts/blocked-ctl.mjs', args: ['--id', 'fx-ctl', '--line-file', '{work}/line.txt'] }), S('fx-behind', { dependsOn: ['fx-ctl'] })));
      mkdirSync(sc.work, { recursive: true });
      const lineFile = join(sc.work, 'line.txt');
      writeFileSync(lineFile, 'the key is missing');
      await run(sc);
      await ruleIt(sc, 'fx-ctl');
      r = await resume(sc);
      q = await sheet(sc);
      check('seo rulings R3: the BLOCKED step ruled: its dependent is SKIPPED (never started) and the sheet is CLOSED (exit 0)', rd(r, 'fx-ctl').state === 'BLOCKED' && rd(r, 'fx-ctl').ruling === 'not gathered' && rd(r, 'fx-behind').state === 'SKIPPED' && starts(sc, 'fx-behind') === 0 && q.exit === 0, `${JSON.stringify(rd(r, 'fx-behind'))} station ${q.exit}`);
      writeFileSync(lineFile, 'the key is wrong');
      r = await resume(sc);
      q = await go(sc, ['station', URL_]);
      check('seo rulings R3: the BLOCKED line changed between two runs: the ruling no longer counts, the dependent is BLOCKED again (never started), the sheet is OPEN again and says "ruling out of date"',
        rd(r, 'fx-ctl').detail.includes('the key is wrong') && rd(r, 'fx-ctl').ruling === undefined && rd(r, 'fx-behind').state === 'BLOCKED' && rd(r, 'fx-behind').detail.includes('waits for fx-ctl (BLOCKED)') && starts(sc, 'fx-behind') === 0 && q.exit === 1 && q.stdout.includes('ruling out of date'), `${JSON.stringify(rd(r, 'fx-behind'))} station ${q.exit} ${q.stdout.slice(0, 300)}`);

      // R4: a ruling written by hand for an approval never counts
      const sd = site(RM(W('fx-appr', { needsBrowser: 'none', needsPerson: true }), S('fx-dep', { dependsOn: ['fx-appr'] })));
      r = await run(sd);
      const apprDetail = rd(r, 'fx-appr').detail;
      mkdirSync(join(sd.pewp, 'stations'), { recursive: true });
      writeFileSync(rulingsPath(sd), JSON.stringify({ 'fx-appr': { ruling: 'not gathered', why: 'by hand', by: 'agent', at: new Date().toISOString(), state: 'WAITING', detail: apprDetail } }, null, 1));
      r = await resume(sd);
      q = await sheet(sd);
      check('seo rulings R4: a hand-written ruling for an approval does not count: it is WAITING with no ruling on its row, its dependent waits (BLOCKED, never started), the sheet stays OPEN',
        rd(r, 'fx-appr').state === 'WAITING' && rd(r, 'fx-appr').ruling === undefined && rd(r, 'fx-dep').state === 'BLOCKED' && rd(r, 'fx-dep').detail.includes('waits for fx-appr (WAITING)') && starts(sd, 'fx-dep') === 0 && q.exit === 1, `${apprDetail} | ${JSON.stringify(rd(r, 'fx-dep'))} station ${q.exit}`);

      // R5: a FAILED step ruled
      const se = site(RM(S('fx-ok2'), S('fx-f', { script: 'scripts/fail.mjs', args: ['--id', 'fx-f'] }), S('fx-sole', { dependsOn: ['fx-f'] }), S('fx-two', { dependsOn: ['fx-f', 'fx-ok2'] })));
      r = await run(se);
      check('seo rulings R5: before the ruling the failed step holds its dependents back and the run exits 1', rd(r, 'fx-f').state === 'FAILED' && rd(r, 'fx-two').state === 'BLOCKED' && r.exit === 1, `${r.exit} ${JSON.stringify(states(r))}`);
      await ruleIt(se, 'fx-f');
      r = await resume(se);
      // HEAD, 2026-12-23 3:36 AM: only the written rule's ruling leaves the exit at 0 (seo-dead-source D5); this one is by hand, so the run still exits 1
      check('seo rulings R5: fx-f ruled: it is still FAILED (ruling on its row), its dependent with another gathered source RUNS, the run\'s exit code is still 1',
        rd(r, 'fx-f').state === 'FAILED' && rd(r, 'fx-f').ruling === 'not gathered' && rd(r, 'fx-two').state === 'RUN' && starts(se, 'fx-two') === 1 && r.exit === 1, `${r.exit} ${JSON.stringify(states(r))}`);
      check('seo rulings R5: the dependent whose only source is the ruled FAILED step is SKIPPED by D, never started', rd(r, 'fx-sole').state === 'SKIPPED' && rd(r, 'fx-sole').detail === 'SKIPPED: its source fx-f was ruled not gathered' && starts(se, 'fx-sole') === 0, JSON.stringify(rd(r, 'fx-sole')));
      s6 = await go(se, ['status', URL_]);
      check('seo rulings R5: seo status: the ruled FAILED step is not open: "finished: yes, 2 not gathered by ruling"', lastOf(s6) === 'finished: yes, 2 not gathered by ruling', lastOf(s6));

      // R7: a rulings.json that is not the shape seo rule writes: no ruling, rulingsProblem in the log, nothing throws
      const sf = site(flows());
      await run(sf);
      mkdirSync(join(sf.pewp, 'stations'), { recursive: true });
      for (const [what, text] of [['text that is not JSON', 'this is not json {'], ['an array', '[]'], ['null', 'null']]) {
        writeFileSync(rulingsPath(sf), text);
        r = await resume(sf);
        const prob = logOf(sf).rulingsProblem;
        check(`seo rulings R7: rulings.json holds ${what}: the run goes on as with no ruling (exit 0, fx-imp BLOCKED, never started) and the log holds a one-line rulingsProblem`,
          r.exit === 0 && rd(r, 'fx-imp').state === 'BLOCKED' && rd(r, 'fx-imp').detail === WAITS && starts(sf, 'fx-imp') === 0 && typeof prob === 'string' && prob.length > 0 && !prob.includes('\n'), `${r.exit} ${JSON.stringify(prob)} ${r.all.slice(0, 200)}`);
      }
      s6 = await go(sf, ['status', URL_, '--json']);
      check('seo rulings R7: seo status with such a file does not throw either (exit 0)', s6.exit === 0 && s6.json && s6.json.data.steps.length === 5, s6.all.slice(0, 200));
      writeFileSync(rulingsPath(sf), JSON.stringify({ 'fx-cap': 'not an object' }));
      r = await resume(sf);
      check('seo rulings R7: an entry that is not a ruling counts for nothing and is no problem of the file', rd(r, 'fx-imp').state === 'BLOCKED' && logOf(sf).rulingsProblem === undefined, JSON.stringify(logOf(sf).rulingsProblem));

      // R8 to R10: an input that only a ruled source could have written does not hold a step back (and one a step that ran owed still does)
      const CAPDIR = '{pewp}/captures/fx-cap/';
      const capW = (over = {}) => W('fx-cap', { outputs: [CAPDIR], evidence: [CAPDIR + '*.json'], ...over });
      const WITHOUT = ' (without 1 input(s) of a ruled source)';
      const s8 = site(RM(S('fx-run'), capW(), S('fx-use', { dependsOn: ['fx-cap', 'fx-run'], inputs: [CAPDIR] }), S('fx-imp', { dependsOn: ['fx-cap'] }), S('fx-use2', { dependsOn: ['fx-imp', 'fx-run'], inputs: ['{pewp}/fx-imp.json'] })));
      r = await run(s8);
      check('seo rulings R8: no ruling: the step with the capture folder among its inputs is BLOCKED with today\'s line, never started, and has no withoutInputs', rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail === 'BLOCKED: waits for fx-cap (WAITING) | unblocks: fx-cap reaching RUN' && starts(s8, 'fx-use') === 0 && rd(r, 'fx-use').withoutInputs === undefined, JSON.stringify(rd(r, 'fx-use')));
      await ruleIt(s8, 'fx-cap');
      r = await resume(s8);
      check('seo rulings R8: fx-cap ruled: the step RUNS although its input folder is empty, and its row holds withoutInputs with the path as the manifest writes it', rd(r, 'fx-use').state === 'RUN' && starts(s8, 'fx-use') === 1 && JSON.stringify(rd(r, 'fx-use').withoutInputs) === JSON.stringify([CAPDIR]), JSON.stringify(rd(r, 'fx-use')));
      check('seo rulings R8: an input that only a step skipped by D could have written is waved through too (fx-use2 RUNS, withoutInputs names the path)', rd(r, 'fx-imp').state === 'SKIPPED' && rd(r, 'fx-use2').state === 'RUN' && JSON.stringify(rd(r, 'fx-use2').withoutInputs) === JSON.stringify(['{pewp}/fx-imp.json']), JSON.stringify(rd(r, 'fx-use2')));
      let t8 = await go(s8, ['resume', URL_]);
      check('seo rulings R8: the text row says " (without 1 input(s) of a ruled source)", on the next resume too (the step is done, the row keeps it)', t8.exit === 0 && new RegExp('^RUN\\s+fx-use\\s+m\\s+.*' + WITHOUT.replace(/[()]/g, '\\$&') + '$', 'm').test(t8.stdout), t8.stdout.slice(0, 1500));
      const s9 = site(RM(S('fx-run'), capW(), S('fx-use', { dependsOn: ['fx-cap', 'fx-run'], inputs: [CAPDIR, '{pewp}/fx-nothing.json'] })));
      await run(s9);
      await ruleIt(s9, 'fx-cap');
      r = await resume(s9);
      check('seo rulings R9: a second missing input that no ruled step writes blocks with today\'s missing-input line, naming THAT path only, the step never started', rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail.startsWith('BLOCKED: missing input ') && rd(r, 'fx-use').detail.includes('fx-nothing.json (no step of the manifest writes it)') && !rd(r, 'fx-use').detail.includes('fx-cap') && starts(s9, 'fx-use') === 0 && rd(r, 'fx-use').withoutInputs === undefined, JSON.stringify(rd(r, 'fx-use')));
      const s10 = site(RM(capW({ outputs: [CAPDIR, '{pewp}/shared.json'] }), S('fx-w', { outputs: ['{pewp}/fx-w.json', '{pewp}/shared.json'], evidence: ['{pewp}/fx-w.json'] }), S('fx-use', { dependsOn: ['fx-cap', 'fx-w'], inputs: ['{pewp}/shared.json'] })));
      await run(s10);
      await ruleIt(s10, 'fx-cap');
      r = await resume(s10);
      check('seo rulings R10: an input that a ruled step AND a step that ran both list as output, missing: it blocks (the step that ran should have written it), never started', rd(r, 'fx-w').state === 'RUN' && rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail.startsWith('BLOCKED: missing input ') && rd(r, 'fx-use').detail.includes('shared.json') && starts(s10, 'fx-use') === 0, JSON.stringify(rd(r, 'fx-use')));
      const s10b = site(RM(capW({ outputs: [CAPDIR, '{pewp}/shared/x.json'] }), S('fx-w', { outputs: ['{pewp}/fx-w.json', '{pewp}/shared/'], evidence: ['{pewp}/fx-w.json'] }), S('fx-use', { dependsOn: ['fx-cap', 'fx-w'], inputs: ['{pewp}/shared/x.json'] })));
      await run(s10b);
      await ruleIt(s10b, 'fx-cap');
      r = await resume(s10b);
      check('seo rulings R10b: an input that a ruled step lists and that lies inside a folder a step that RAN lists as output, missing: it blocks (the step that ran should have written it), never started, no withoutInputs', rd(r, 'fx-w').state === 'RUN' && rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail.startsWith('BLOCKED: missing input ') && rd(r, 'fx-use').detail.includes('shared/x.json') && starts(s10b, 'fx-use') === 0 && rd(r, 'fx-use').withoutInputs === undefined, JSON.stringify(rd(r, 'fx-use')));

      // R11 to R13: an input that is a PARENT folder of the outputs of ruled sources: nothing but ruled sources could have put anything there
      const CAPS = '{pewp}/caps/';
      const capA = () => W('fx-capa', { outputs: ['{pewp}/caps/a.json'], evidence: ['{pewp}/caps/a.json'] });
      const capB = () => W('fx-capb', { outputs: ['{pewp}/caps/b/'], evidence: ['{pewp}/caps/b/*.json'] });
      const useCaps = (deps = ['fx-capa', 'fx-capb', 'fx-run']) => S('fx-use', { dependsOn: deps, inputs: [CAPS] });
      const s11 = site(RM(S('fx-run'), capA(), capB(), useCaps()));
      r = await run(s11);
      check('seo rulings R11: no ruling: the step whose input is the parent folder waits for both captures with today\'s line, never started', rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail === 'BLOCKED: waits for fx-capa (WAITING), fx-capb (WAITING) | unblocks: fx-capa, fx-capb reaching RUN' && starts(s11, 'fx-use') === 0, JSON.stringify(rd(r, 'fx-use')));
      await ruleIt(s11, 'fx-capa');
      await ruleIt(s11, 'fx-capb');
      r = await resume(s11);
      check('seo rulings R11: both captures ruled (one writes a file, one a folder inside the empty parent folder): the step RUNS and withoutInputs names the folder', rd(r, 'fx-use').state === 'RUN' && starts(s11, 'fx-use') === 1 && JSON.stringify(rd(r, 'fx-use').withoutInputs) === JSON.stringify([CAPS]), JSON.stringify(rd(r, 'fx-use')));
      const s12 = site(RM(S('fx-run'), capA(), capB(), S('fx-w', { outputs: ['{pewp}/fx-w.json', '{pewp}/caps/w.json'], evidence: ['{pewp}/fx-w.json'] }), useCaps(['fx-capa', 'fx-capb', 'fx-w'])));
      await run(s12);
      await ruleIt(s12, 'fx-capa');
      await ruleIt(s12, 'fx-capb');
      r = await resume(s12);
      check('seo rulings R12: a step that RAN also lists an output inside the missing folder: it blocks with today\'s missing-input line (that step should have made it), never started', rd(r, 'fx-w').state === 'RUN' && rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail.startsWith('BLOCKED: missing input ') && rd(r, 'fx-use').detail.includes('caps') && starts(s12, 'fx-use') === 0 && rd(r, 'fx-use').withoutInputs === undefined, JSON.stringify(rd(r, 'fx-use')));
      const s13 = site(RM(S('fx-run'), capA(), capB(), useCaps()));
      await run(s13);
      await ruleIt(s13, 'fx-capa');
      r = await resume(s13);
      check('seo rulings R13: only one of the two captures is ruled, the other still WAITING: the dependency rule comes first, the line is "BLOCKED: waits for fx-capb (WAITING) | unblocks: fx-capb reaching RUN" (the ruled one is not named), never started', rd(r, 'fx-use').state === 'BLOCKED' && rd(r, 'fx-use').detail === 'BLOCKED: waits for fx-capb (WAITING) | unblocks: fx-capb reaching RUN' && starts(s13, 'fx-use') === 0, JSON.stringify(rd(r, 'fx-use')));
    }

    // ================================================================ on demand: a step with onDemand runs only when --only (or --from) names it, and no run owes it [seo-run]
    {
      const s = site(M(S('base'), S('lazy', { onDemand: true, dependsOn: ['base'] })));
      const seen = x => (x.json?.data ? x.json.data : { steps: [], finished: {} });
      const listed = x => seen(x).steps.map(y => y.id).join();
      let r = await run(s);
      check('seo on demand: a full run never starts it, does not list it and is done without it', starts(s, 'lazy') === 0 && listed(r) === 'base' && seen(r).finished.done === true, `${starts(s, 'lazy')} ${listed(r)} ${JSON.stringify(seen(r).finished)}`);
      r = await status(s);
      check('seo on demand: status does not owe it', listed(r) === 'base' && seen(r).finished.done === true, `${listed(r)} ${JSON.stringify(seen(r).finished)}`);
      r = await run(s, ['--only', 'lazy']);
      check('seo on demand: --only naming it starts it', starts(s, 'lazy') === 1 && states(r).lazy === 'RUN', `${starts(s, 'lazy')} ${r.stdout}`);
      await run(s);
      const logged = JSON.parse(readFileSync(join(s.pewp, 'seo-run.json'), 'utf8')).steps.map(y => y.id).join();
      check('seo on demand: a later full run does not start it again and keeps its record in the run log', starts(s, 'lazy') === 1 && logged === 'base,lazy', `${starts(s, 'lazy')} ${logged}`);
    }

    // ================================================================ the work browser: the run opens it once, closes it only when it opened it [workbrowser]
    {
      const WK = (id, over = {}) => S(id, { args: ['--id', id, '--out', `{pewp}/${id}.json`, '--ms', '700'], needsBrowser: 'work', hits: `third-party:${id}`, ...over });   // two work steps hit two hosts, so only the work rule can keep them apart
      const wmode = (sx, m) => writeFileSync(join(sx.dir, 'wb-mode.txt'), m);
      const wst = r => (r.json?.data ? states(r) : {});   // a run the CLI refused has no table: the checks go red, the file does not crash
      const wrow = (r, id) => (r.json?.data ? row(r, id) : undefined) ?? { detail: '' };
      const wcalls = sx => rec(sx).filter(x => x.id === 'work-browser');
      const wseq = sx => wcalls(sx).map(x => x.cmd).join(',');
      const wspan = (sx, id) => { try { return span(sx, id); } catch { return { a: NaN, b: NaN }; } };   // a step that never started is a red check, not a crash
      const wlog = sx => { try { return JSON.parse(readFileSync(join(sx.pewp, 'seo-run.json'), 'utf8')).workBrowser; } catch { return undefined; } };
      const lastEnd = sx => Math.max(...rec(sx).filter(x => x.event === 'end' && x.id !== 'heavy').map(x => x.t));
      const NOT_OPENED = 'BLOCKED: the work browser could not be opened (BLOCKED: no tunnel to the US machine | unblocks: start the tunnel) | unblocks: node work-browser.mjs open';

      let sw = site(M(WK('wk1'), WK('wk2'), S('plain')));
      wmode(sw, 'closed');
      r = await run(sw);
      let w1 = wspan(sw, 'wk1'), w2 = wspan(sw, 'wk2'), wl = wlog(sw) || {};
      const tOpen = (wcalls(sw).find(x => x.cmd === 'open') || {}).t, tClose = (wcalls(sw).find(x => x.cmd === 'close') || {}).t;
      check('seo run: work steps, browser closed: the calls are status, open, close (in that order), open before the first work step starts and close after the last step of the run ended [workbrowser]',
        wseq(sw) === 'status,open,close' && tOpen <= Math.min(w1.a, w2.a) && tClose >= lastEnd(sw), `${wseq(sw)} ${JSON.stringify({ tOpen, tClose, w1, w2 })}`);
      check('seo run: two work steps run one after the other, never together, and both RUN [workbrowser]', wst(r).wk1 === 'RUN' && wst(r).wk2 === 'RUN' && !overlap(w1, w2), `${JSON.stringify(wst(r))} ${JSON.stringify({ w1, w2 })}`);
      check('seo run: the run log says workBrowser: openedByRun true, opened and closed times, no blocked line [workbrowser]',
        wl.openedByRun === true && Number.isFinite(Date.parse(wl.opened)) && Number.isFinite(Date.parse(wl.closed)) && wl.blocked === null, JSON.stringify(wl));

      sw = site(M(WK('wk1'), WK('wk2')));
      wmode(sw, 'open');
      r = await run(sw);
      wl = wlog(sw) || {};
      check('seo run: work steps, browser already open: only status is called (no open, no close), the steps run, openedByRun false [workbrowser]',
        wseq(sw) === 'status' && wst(r).wk1 === 'RUN' && wst(r).wk2 === 'RUN' && wl.openedByRun === false && wl.opened === null && wl.closed === null && wl.blocked === null, `${wseq(sw)} ${JSON.stringify(wl)} ${JSON.stringify(wst(r))}`);

      sw = site(M(WK('wk1'), WK('wk2'), S('after', { dependsOn: ['wk1'] }), S('free')));
      wmode(sw, 'cannot');
      r = await run(sw);
      wl = wlog(sw) || {};
      check('seo run: the browser cannot be opened: status, open (once, no retry), no close; both work steps BLOCKED with the line, their scripts never started [workbrowser]',
        wseq(sw) === 'status,open' && wst(r).wk1 === 'BLOCKED' && wst(r).wk2 === 'BLOCKED' && wrow(r, 'wk1').detail === NOT_OPENED && wrow(r, 'wk2').detail === NOT_OPENED && starts(sw, 'wk1') === 0 && starts(sw, 'wk2') === 0 && !existsSync(join(sw.pewp, 'wk1.json')), `${wseq(sw)} ${JSON.stringify((r.json?.data?.steps ?? []).map(x => [x.id, x.state, x.detail]))}`);
      check('seo run: the browser cannot be opened: a step that depends on a work step is BLOCKED by it, a step that depends on neither RUNS, the exit is 0, the log names the line [workbrowser]',
        wst(r).after === 'BLOCKED' && wrow(r, 'after').detail.includes('waits for wk1 (BLOCKED)') && starts(sw, 'after') === 0 && wst(r).free === 'RUN' && r.exit === 0 && wl.openedByRun === false && wl.opened === null && wl.closed === null && wl.blocked === NOT_OPENED, `${r.exit} ${JSON.stringify(wl)} ${JSON.stringify(wst(r))}`);

      sw = site(M(WK('wk1'), WK('wk2')));
      wmode(sw, 'broken');
      r = await run(sw);
      check('seo run: a status that fails by itself (not the "not open" line) blocks the work steps and the run opens and closes nothing (the browser may be someone else\'s) [workbrowser]',
        wseq(sw) === 'status' && wst(r).wk1 === 'BLOCKED' && wst(r).wk2 === 'BLOCKED' && starts(sw, 'wk1') === 0 && wrow(r, 'wk1').detail.startsWith('BLOCKED: the work browser could not be opened (boom: the status check crashed)'), `${wseq(sw)} ${JSON.stringify((r.json?.data?.steps ?? []).map(x => [x.id, x.state, x.detail]))}`);

      sw = site(M(S('a'), S('b', { dependsOn: ['a'] })));
      wmode(sw, 'closed');
      r = await run(sw);
      check('seo run: a manifest with no work step never calls work-browser.mjs and the log has no workBrowser record [workbrowser]', wcalls(sw).length === 0 && wst(r).a === 'RUN' && wst(r).b === 'RUN' && wlog(sw) === undefined, `${wseq(sw)}`);

      sw = site(M(WK('wk1', { script: 'scripts/fail.mjs' }), WK('wk2', { dependsOn: ['wk1'] })));
      wmode(sw, 'closed');
      r = await run(sw);
      wl = wlog(sw) || {};
      check('seo run: a work step FAILED: the browser this run opened is still closed at the end [workbrowser]', wst(r).wk1 === 'FAILED' && wseq(sw) === 'status,open,close' && wl.openedByRun === true && Number.isFinite(Date.parse(wl.closed)), `${wseq(sw)} ${JSON.stringify(wl)} ${JSON.stringify(wst(r))}`);

      // the validator: "work" is a value of needsBrowser; such a step has a script, is not heavy and names what it hits
      p = broke(m => { Object.assign(step(m, 'fx-ok'), { needsBrowser: 'work', hits: 'third-party:wa' }); });
      check('seo validator: needsBrowser "work" is accepted on a step with a script, heavy false and a hits that is not none [workbrowser]', p.length === 0, p.join(' | '));
      p = broke(m => { Object.assign(step(m, 'fx-ok'), { needsBrowser: 'work', hits: 'third-party:wa', script: null }); });
      check('seo validator: a work step with script null is refused [workbrowser]', has(p, 'needs a script'), p.join(' | '));
      p = broke(m => { Object.assign(step(m, 'fx-ok'), { needsBrowser: 'work', hits: 'third-party:wa', heavy: true }); });
      check('seo validator: a work step with heavy true is refused (the work browser never goes through the machine lock) [workbrowser]', has(p, 'work browser') && has(p, 'heavy'), p.join(' | '));
      p = broke(m => { Object.assign(step(m, 'fx-ok'), { needsBrowser: 'work', hits: 'none' }); });
      check('seo validator: a work step with hits none is refused [workbrowser]', has(p, 'work browser') && has(p, 'hits'), p.join(' | '));
      p = broke(m => { step(m, 'fx-ok').needsBrowser = 'robot'; });
      check('seo validator: the refusal of a bad needsBrowser lists work among the values [workbrowser]', has(p, 'none, headless, owner, work'), p.join(' | '));
    }
    // ================================================================ job 5a-2: the run writer is built at the entry of seo run, only when OMNIKOM_RUN_ID is set [run-writer]
    {
      const RID = '55555555-5555-4555-8555-555555555555';
      const fake = (fail = false) => { const f = { made: [], calls: [] }; f.make = o => { f.made.push(o); return { call: async (fn, args) => { f.calls.push({ fn, args }); if (fail) throw new Error('refused: run is not running'); return null; }, upload: async () => { throw new Error('no upload here'); } }; }; return f; };
      let x = site(M(S('a'), S('b', { dependsOn: ['a'] }))), f = fake(), r = await run(x, [], { OMNIKOM_RUN_ID: RID, OMNIKOM_RUN_WORKER: 'w1' }, { makeSink: f.make });
      check('seo run: with OMNIKOM_RUN_ID the writer goes to runSeo with the run-sink: one run_step per settled step, worker and run from the environment [run-writer]', r.exit === 0 && f.made.length === 1 && f.made[0].runId === RID && f.made[0].worker === 'w1'
        && f.calls.filter(c => c.fn === 'run_step').map(c => c.args.p_step).join() === 'a,b' && f.calls.every(c => c.args.p_run === RID && c.args.p_worker === 'w1'), JSON.stringify([r.exit, f.made.length, f.calls.map(c => c.fn + ':' + (c.args.p_step || ''))]));
      x = site(M(S('a'))); f = fake(); r = await run(x, [], {}, { makeSink: f.make });
      check('seo run: no OMNIKOM_RUN_ID = no writer, no sink, no outbox file [run-writer]', r.exit === 0 && f.made.length === 0 && f.calls.length === 0 && !existsSync(join(x.pewp, 'db-outbox.jsonl')), JSON.stringify([r.exit, f.made.length, f.calls.length, existsSync(join(x.pewp, 'db-outbox.jsonl'))]));
      x = site(M(S('a'))); f = fake(true); r = await run(x, [], { OMNIKOM_RUN_ID: RID, OMNIKOM_RUN_WORKER: 'w1' }, { makeSink: f.make });
      check('seo run: a sink that throws leaves calls in the outbox: exit 1 and the DB OUTBOX line in the data [run-writer]', r.exit === 1 && /^DB OUTBOX: \d+ calls not sent/.test(String(r.json && r.json.data && r.json.data.dbOutbox)) && existsSync(join(x.pewp, 'db-outbox.jsonl')), JSON.stringify([r.exit, r.json && r.json.data && r.json.data.dbOutbox]));
    }
    // ================================================================ RESUME-TAKE: seo resume by command claims its run for its own worker first; a refused claim stops it before any step [resume-claim]
    {
      const RID = '77777777-7777-4777-8777-777777777777';
      const mk = (claimAnswer, refuse, db = {}) => { const f = { made: [], calls: [], reads: [] }; f.make = o => { f.made.push(o); return { rows: async q => { f.reads.push(q); return /audit_run_steps/.test(q) ? (db.steps || []) : (db.answers || []); }, call: async (fn, args) => { f.calls.push({ fn, args }); if (fn === 'run_claim' && refuse) throw new Error('S-RUN-STATE: this run cannot be claimed: it is done'); return fn === 'run_claim' ? claimAnswer : null; }, upload: async () => { throw new Error('no upload here'); } }; }; return f; };
      const env = { OMNIKOM_RUN_ID: RID, OMNIKOM_RUN_WORKER: 'take-w1' };
      let x = site(M(S('a'), S('b', { dependsOn: ['a'] }))), f = mk('claimed');
      await run(x);
      const before = rec(x).length;
      let r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: the first sink call is run_claim for this run and the worker from the environment, then the steps write [resume-claim]', r.exit === 0 && f.calls.length > 1 && f.calls[0].fn === 'run_claim' && f.calls[0].args.p_run === RID && f.calls[0].args.p_worker === 'take-w1' && f.calls.slice(1).every(c => c.fn !== 'run_claim'), JSON.stringify([r.exit, f.calls.map(c => c.fn)]));
      check('seo resume by command: a claim this command made ends the run by itself (run_end done, the same worker), after the steps [resume-claim]', f.calls.at(-1).fn === 'run_end' && f.calls.at(-1).args.p_state === 'done' && f.calls.at(-1).args.p_worker === 'take-w1' && f.calls.at(-1).args.p_run === RID, JSON.stringify(f.calls.map(c => c.fn)));
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('held');
      await run(x);
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume under the taker (the claim answers held): no run_end from the command, the taker ends the run [resume-claim]', r.exit === 0 && f.calls[0].fn === 'run_claim' && !f.calls.some(c => c.fn === 'run_end'), JSON.stringify([r.exit, f.calls.map(c => c.fn)]));
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', true);
      await run(x);
      const n0 = rec(x).length;
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: a refused claim = exit 3, one BLOCKED line with the database words, no step started, no step row sent, no outbox file [resume-claim]', r.exit === 3 && r.json && r.json.code === 'BLOCKED' && !/\n/.test(String(r.json.error)) && /S-RUN-STATE/.test(String(r.json.error)) && f.calls.length === 1 && f.calls[0].fn === 'run_claim' && rec(x).length === n0 && !existsSync(join(x.pewp, 'db-outbox.jsonl')), JSON.stringify([r.exit, r.json, f.calls.map(c => c.fn), rec(x).length, n0]));
      x = site(M(S('a'))); f = mk('claimed');
      await run(x);
      r = await resume(x, [], {}, { makeSink: f.make });
      check('seo resume with no OMNIKOM_RUN_ID: no sink and no claim [resume-claim]', r.exit === 0 && f.made.length === 0 && f.calls.length === 0, JSON.stringify([r.exit, f.calls.length]));
      // an approval open in the database (an approve-* step pending with its detail, no confirmed approval answer): one line names it and says to confirm it first; nothing is claimed, no step runs
      const open = { steps: [{ step: 'approve-cost', state: 'pending', detail: 'the cost of the research' }] };
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', false, open);
      await run(x);
      const n2 = rec(x).length;
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: an approval open in the database = exit 3, one BLOCKED line that names it and says to confirm it first, no claim, no step, no outbox file [resume-claim]', r.exit === 3 && r.json && r.json.code === 'BLOCKED' && !/\n/.test(String(r.json.error)) && /approval research-cost/.test(String(r.json.error)) && /confirm it first/.test(String(r.json.error)) && f.calls.length === 0 && rec(x).length === n2 && !existsSync(join(x.pewp, 'db-outbox.jsonl')), JSON.stringify([r.exit, r.json, f.calls.map(c => c.fn), rec(x).length, n2]));
      // the approved file: the answer's sha256 must be the sha256 of the file in the run folder (take.mjs's own check); equal = the replay's path, the check only reads
      const AF = '{"cost":1}', shaAF = createHash('sha256').update(AF).digest('hex');
      const putAF = (x, body) => { mkdirSync(join(x.pewp, 'research'), { recursive: true }); writeFileSync(join(x.pewp, 'research', 'research-cost.json'), body); };
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', false, { ...open, answers: [{ question: 'approval.research-cost', value: { approved: true, sha256: shaAF } }] });
      await run(x); putAF(x, AF);
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: the same approval confirmed in the database, its file with the approved sha256, does not stop the resume [resume-claim]', r.exit === 0 && f.calls[0].fn === 'run_claim', JSON.stringify([r.exit, f.calls.map(c => c.fn)]));
      check('seo resume by command: the file check only reads (the approved file is as it was) [resume-claim]', readFileSync(join(x.pewp, 'research', 'research-cost.json'), 'utf8') === AF && readdirSync(join(x.pewp, 'research')).join() === 'research-cost.json', readdirSync(join(x.pewp, 'research')).join());
      const aq = f.reads.find(q => /business_answers/.test(q)) || '';
      check('seo resume by command: the answers query is the shared one (approval answers of this run, confirmed, no item) [resume-claim]', /from public\.business_answers a/.test(aq) && aq.includes(RID) && /a\.item = ''/.test(aq) && /a\.question like 'approval\.%'/.test(aq) && /a\.confirmed_at is not null/.test(aq) && /a\.value/.test(aq) && /a\.confirmed_by/.test(aq), aq);
      // the file changed since it was approved (or is gone): one BLOCKED line names the approval, exit 3, nothing claimed, no step, no outbox file
      for (const [why, body] of [['changed', '{"cost":2}'], ['gone', null]]) {
        x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', false, { ...open, answers: [{ question: 'approval.research-cost', value: { approved: true, sha256: shaAF } }] });
        await run(x); if (body !== null) putAF(x, body);
        const n3 = rec(x).length;
        r = await resume(x, [], env, { makeSink: f.make });
        check(`seo resume by command: an approved file ${why} since the approval = exit 3, one BLOCKED line naming the approval and the changed file, no claim, no step, no outbox file [resume-claim]`, r.exit === 3 && r.json && r.json.code === 'BLOCKED' && !/\n/.test(String(r.json.error)) && /approval research-cost/.test(String(r.json.error)) && /file changed since it was approved/.test(String(r.json.error)) && f.calls.length === 0 && rec(x).length === n3 && !existsSync(join(x.pewp, 'db-outbox.jsonl')), JSON.stringify([r.exit, r.json && r.json.error, f.calls.map(c => c.fn), rec(x).length, n3]));
      }
      // a run that waits for a person: run_wait (migration 58) leaves its approve-* step in state waiting_person until the claim; that approval is open too
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', false, { steps: [{ step: 'approve-cost', state: 'waiting_person', detail: 'the cost of the research' }] });
      await run(x);
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: an approval step waiting for a person (run_wait) is open: exit 3, the line names it, no claim [resume-claim]', r.exit === 3 && r.json && /approval research-cost/.test(String(r.json.error)) && /confirm it first/.test(String(r.json.error)) && f.calls.length === 0, JSON.stringify([r.exit, r.json && r.json.error, f.calls.map(c => c.fn)]));
      // a confirmed answer that did not approve is no signature, even with its file at the read sha256: the approval stays open
      x = site(M(S('a'), S('b', { dependsOn: ['a'] }))); f = mk('claimed', false, { ...open, answers: [{ question: 'approval.research-cost', value: { approved: false, sha256: shaAF } }] });
      await run(x); putAF(x, AF);
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: a confirmed answer that did not approve (its file unchanged) leaves the approval open: exit 3, confirm it first, no claim [resume-claim]', r.exit === 3 && /approval research-cost/.test(String(r.json && r.json.error)) && /confirm it first/.test(String(r.json && r.json.error)) && f.calls.length === 0, JSON.stringify([r.exit, r.json && r.json.error, f.calls.map(c => c.fn)]));
      // a claimed run is beaten while its steps run and ended on every path: a failed step = run_end failed with its line; a throw after the claim (here a bad --only) = run_end failed, then the error
      x = site(M(S('a'), S('b', { script: 'scripts/fail.mjs', dependsOn: ['a'] }))); f = mk('claimed');
      await run(x);
      writeFileSync(join(x.skill, 'pipeline.json'), JSON.stringify(M(S('a'), S('b', { dependsOn: ['a'] })), null, 1));   // b failed in the first run and runs again on resume
      r = await resume(x, [], { ...env, OMNIKOM_TAKE_BEAT_MS: '5' }, { makeSink: f.make });
      const fns = f.calls.map(c => c.fn), lastBeat = fns.lastIndexOf('run_beat');
      check('seo resume by command: a claimed run is beaten (run_beat, this run and worker) while its steps run, and no beat comes after its run_end [resume-claim]', r.exit === 0 && lastBeat > 0 && lastBeat < fns.indexOf('run_end') && f.calls.filter(c => c.fn === 'run_beat').every(c => c.args.p_run === RID && c.args.p_worker === 'take-w1'), JSON.stringify([r.exit, fns]));
      x = site(M(S('a'), S('b', { script: 'scripts/fail.mjs', dependsOn: ['a'] }))); f = mk('claimed');
      await run(x);
      r = await resume(x, [], env, { makeSink: f.make });
      check('seo resume by command: a step FAILED under a claimed run = run_end failed with its line, not done [resume-claim]', f.calls.at(-1).fn === 'run_end' && f.calls.at(-1).args.p_state === 'failed' && /seo resume: \d+ steps failed/.test(String(f.calls.at(-1).args.p_error)), JSON.stringify([r.exit, f.calls.at(-1)]));
      x = site(M(S('a'))); f = mk('claimed');
      await run(x);
      r = await resume(x, ['--only', 'nosuch'], env, { makeSink: f.make });
      check('seo resume by command: a throw after the claim (a bad --only) still ends the claimed run failed, then the command exits with the error [resume-claim]', r.exit === 2 && f.calls[0].fn === 'run_claim' && f.calls.at(-1).fn === 'run_end' && f.calls.at(-1).args.p_state === 'failed' && /--only/.test(String(f.calls.at(-1).args.p_error)), JSON.stringify([r.exit, f.calls.map(c => [c.fn, c.args.p_state, c.args.p_error])]));
      // a resume by hand with no OMNIKOM_RUN_WORKER never claims in the taker's default name (take-<host>): a run this laptop's taker holds is refused, not 'held' and written beside the taker's child
      const TAKER = `take-${hostname()}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
      x = site(M(S('a'))); f = { made: [], calls: [] };
      f.make = o => { f.made.push(o); return { rows: async () => [], call: async (fn, args) => { f.calls.push({ fn, args }); if (fn === 'run_claim' && args.p_worker !== TAKER) throw new Error('S-RUN-STATE: this run cannot be claimed: it is running'); return fn === 'run_claim' ? 'held' : null; }, upload: async () => { throw new Error('no upload here'); } }; };
      await run(x);
      const n1 = rec(x).length;
      r = await resume(x, [], { OMNIKOM_RUN_ID: RID }, { makeSink: f.make });
      check('seo resume by hand with no OMNIKOM_RUN_WORKER: the claim is not made in the taker\'s name, so a run the local taker holds is refused (exit 3, no step) [resume-claim]', r.exit === 3 && f.calls.length === 1 && f.calls[0].args.p_worker !== TAKER && /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,79}$/.test(String(f.calls[0].args.p_worker)) && rec(x).length === n1, JSON.stringify([r.exit, f.calls.map(c => [c.fn, c.args.p_worker]), rec(x).length, n1]));
    }
    // ================================================================ HOLDCOPY: a step with a "hold" is never started: it ends HELD with the reason, a run ends finished, and once the hold is taken off only the held steps run on the gathered data [holdcopy]
    {
      const HOLD = 'held: the client copy is written by the AUDIT-WRITER step; owner 19:19';
      const hm = hold => M(S('gather'), S('gather2', { dependsOn: ['gather'] }), S('client-copy', { dependsOn: ['gather2'], ...(hold ? { hold: HOLD } : {}), args: ['--id', 'client-copy', '--out', '{pewp}/client-copy/copy.html'], outputs: ['{pewp}/client-copy/copy.html'], evidence: ['{pewp}/client-copy/copy.html'] }),
        S('client-copy-pdf', { dependsOn: ['client-copy'], ...(hold ? { hold: HOLD } : {}), args: ['--id', 'client-copy-pdf', '--out', '{pewp}/client-copy/copy.pdf'], outputs: ['{pewp}/client-copy/copy.pdf'], evidence: ['{pewp}/client-copy/copy.pdf'] }));
      let p = validateManifest(hm(true), {}), pf = (p && p.problems) || p || [];
      check('seo validator: a step may carry "hold" (a sentence) [holdcopy]', Array.isArray(pf) ? pf.length === 0 : false, JSON.stringify(pf).slice(0, 300));
      let bad = hm(true); bad.steps[2].hold = 5; pf = validateManifest(bad, {}); pf = (pf && pf.problems) || pf;
      check('seo validator: a "hold" that is not text is refused [holdcopy]', Array.isArray(pf) && pf.some(x => JSON.stringify(x).includes('hold')), JSON.stringify(pf).slice(0, 300));
      // H1: a full run: the gather steps run, the two copy steps are HELD with the reason, nothing of them started, no PDF, the run is finished and exits 0
      const hs = site(hm(true));
      let r = await run(hs);
      const pdfs = () => existsSync(join(hs.pewp, 'client-copy')) ? readdirSync(join(hs.pewp, 'client-copy')) : [];
      check('seo run H1: the gather steps RUN, client-copy and client-copy-pdf are HELD (not FAILED, not RUN), neither started, no file written, exit 0 [holdcopy]', r.exit === 0 && states(r).gather === 'RUN' && states(r).gather2 === 'RUN' && states(r)['client-copy'] === 'HELD' && states(r)['client-copy-pdf'] === 'HELD' && starts(hs, 'client-copy') === 0 && starts(hs, 'client-copy-pdf') === 0 && pdfs().length === 0, JSON.stringify(states(r)) + ' ' + r.all.slice(0, 200));
      check('seo run H1: the HELD row carries the reason [holdcopy]', row(r, 'client-copy').detail === HOLD && row(r, 'client-copy-pdf').detail === HOLD, JSON.stringify(row(r, 'client-copy')));
      check('seo run H1: the counts line names HELD 2 and the run is finished [holdcopy]', r.json.data.counts.HELD === 2 && r.json.data.finished.done === true && r.json.data.failed === 0, JSON.stringify(r.json.data.counts) + JSON.stringify(r.json.data.finished));
      let st = await go(hs, ['status', URL_]);
      check('seo status: shows HELD with the reason and ends "finished: yes" [holdcopy]', /^HELD +client-copy /m.test(st.stdout) && st.stdout.includes(HOLD) && st.stdout.includes('HELD 2') && st.stdout.trimEnd().split('\n').at(-1) === 'finished: yes', st.stdout.slice(-600));
      // --only does not lift it
      r = await run(hs, ['--only', 'client-copy,client-copy-pdf']);
      check('seo run --only on held steps: still HELD, still not started [holdcopy]', states(r)['client-copy'] === 'HELD' && starts(hs, 'client-copy') === 0 && starts(hs, 'client-copy-pdf') === 0, JSON.stringify(states(r)));
      // the sink (the beta take path: OMNIKOM_RUN_ID): a held step is one run_step "skipped" with reason held, and the end documents are not "not made"
      const sf = (() => { const f = { calls: [] }; f.make = () => ({ call: async (fn, args) => { f.calls.push({ fn, args }); return null; }, upload: async () => { throw new Error('no upload here'); } }); return f; })();
      const ss = site(hm(true));
      r = await run(ss, [], { OMNIKOM_RUN_ID: '66666666-6666-4666-8666-666666666666', OMNIKOM_RUN_WORKER: 'w1' }, { makeSink: sf.make });
      const held = sf.calls.filter(c => c.fn === 'run_step' && c.args.p_step.startsWith('client-copy'));
      check('seo run H2: through the run writer a HELD step is one run_step skipped with reason held, the run exits 0 and says no END DOCUMENTS [holdcopy]', r.exit === 0 && held.length === 2 && held.every(c => c.args.p_state === 'skipped' && c.args.p_skip_reason === 'held') && !String(r.json.data.dbOutbox || '').includes('END DOCUMENTS') && !r.all.includes('END DOCUMENTS'), JSON.stringify(held.map(c => [c.args.p_step, c.args.p_state, c.args.p_skip_reason])) + ' ' + r.all.slice(-300));
      const takeSrc = readFileSync(join(CLI_ROOT, 'commands', 'take.mjs'), 'utf8');
      check('seo take H2: the child of seo take is the same runner: ' + "'seo', resumed ? 'resume' : 'run'" + ' [holdcopy]', takeSrc.includes("'seo', resumed ? 'resume' : 'run'"), 'take.mjs child call changed');
      // H3: the hold removed in a copy of the pipeline: resume --only the two steps runs exactly those, no gather step again
      writeFileSync(join(hs.skill, 'pipeline.json'), JSON.stringify(hm(false), null, 1));
      r = await resume(hs, ['--only', 'client-copy,client-copy-pdf']);
      check('seo resume H3: with the hold off, only client-copy and client-copy-pdf start (once each), gather and gather2 stay at one start, all RUN [holdcopy]', r.exit === 0 && starts(hs, 'client-copy') === 1 && starts(hs, 'client-copy-pdf') === 1 && starts(hs, 'gather') === 1 && starts(hs, 'gather2') === 1 && states(r)['client-copy'] === 'RUN' && states(r)['client-copy-pdf'] === 'RUN', JSON.stringify(states(r)) + JSON.stringify([starts(hs, 'gather'), starts(hs, 'gather2')]));
    }
  } catch (e) {
    if (!(e && e.seoDeadline)) throw e;
    try { guard.killFolderProcs(root); } catch { /* the list of processes failed; the folder removal below may then fail too */ }   // whatever the command left running under the test folder
    check(`seo: every command returns in time (${e.message})`, false, 'the step or barrier it was waiting for never finished; the processes under the test folder were stopped and the file ends here');
  } finally {
    server.close();
    try { rmSync(root, { recursive: true, force: true }); } catch { /* a process of a failed test may still hold a file; the OS temp cleanup takes it */ }
  }
}
