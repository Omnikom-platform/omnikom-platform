// Tests for VE-2: the time limit of a heavy step of `omnikom seo run` starts when the machine lock is held, never before (a client run of the audit lost its
// vantage step to a 2-minute limit that counted the wait for another job's lock). A heavy step is run through heavy.mjs by the one runner (lib/seo-run.mjs execute),
// so the clock is the same for every heavy step; the stand-in heavy.mjs (fixtures/seo/fake-heavy.mjs) plays the lock holder, so no real lock, no Chrome, no network.
// C1 the wait never counts toward the limit, C2 a lock that is not free within its own bound is BLOCKED (never FAILED) with the wait in seconds, C3 a step that runs past
// its limit is still stopped, C4 the help line "do not wrap seo run in heavy.mjs". Each check has a mutant in test/mutate.mjs tagged [seo-lock-wait].
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pidAlive } from './harness.mjs';

export const WRAP_LINE = "do not wrap seo run in heavy.mjs: it takes the machine lock itself, once per heavy step";

export async function seoLockWaitTests({ check, cli, CLI_ROOT, REPO_ROOT }) {
  const guard = await import(pathToFileURL(join(REPO_ROOT, 'tools', 'proc-guard', 'index.mjs')).href);
  const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo');
  const heavyScript = join(FIX, 'fake-heavy.mjs');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-lockwait-'));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const until = async (fn, ms = 6000) => { for (let t = 0; t < ms; t += 100) { if (fn()) return true; await sleep(100); } return fn(); };
  const URL_ = 'http://127.0.0.1:9/';   // no step here calls it (hits none)
  const HOST = '127.0.0.1';
  const S = (id, over = {}) => ({ id, module: 'm', what: `step ${id}`, script: 'scripts/ok.mjs', args: ['--id', id, '--out', `{pewp}/${id}.json`], inputs: [], outputs: [`{pewp}/${id}.json`], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: true, hits: 'none', pace: null, timeoutMinutes: 1, evidence: [`{pewp}/${id}.json`], kind: 'derived', maxAgeDays: null, ...over });
  const M = (...steps) => ({ version: 1, name: 't', what: 't', steps });
  let n = 0;
  const site = manifest => {
    const dir = join(root, `s${++n}`), skill = join(dir, 'skill');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify(manifest, null, 1));
    return { dir, skill, record: join(dir, 'record.jsonl'), pewp: join(skill, 'site-checks', HOST, '.pewp'), work: join(skill, 'site-checks', HOST, 'work') };
  };
  const PASS = () => ({ ok: true, problems: [] });
  const DEADLINE_MS = 90000;
  const bounded = p => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(`omnikom seo run did not return in ${DEADLINE_MS / 1000} s`), { lockDeadline: true })), DEADLINE_MS); })]).finally(() => clearTimeout(t)); };
  const run = (s, env = {}, seo = {}) => bounded(cli(['seo', 'run', URL_, '--client', 'demo', '--json'], { SEO_FIXTURE_RECORD: s.record, ...env }, { seo: { skillDir: s.skill, heavyScript, skillCheck: PASS, ...seo } }));
  const row = (r, id) => r.json.data.steps.find(x => x.id === id);

  try {
    // ---- C1: the wait for the lock never counts: limit 6 s, the lock held 8 s, the step itself quick -> it runs and passes
    let s = site(M(S('hv', { timeoutMinutes: 0.1 })));
    let t0 = Date.now();
    let r = await run(s, { SEO_FIXTURE_LOCK_HOLD_MS: '8000' }, { lockWaitMin: 1 });
    check('seo run lock wait: a heavy step that waits 8 s for the lock under a 6 s limit runs and is RUN (the wait is not on its clock) [seo-lock-wait]', row(r, 'hv').state === 'RUN' && r.exit === 0 && existsSync(join(s.pewp, 'hv.json')), JSON.stringify(row(r, 'hv')) + ` ${Date.now() - t0}ms`);

    // ---- C2: a lock that is not free within its own bound: BLOCKED (not FAILED), says it waited for the machine lock and did not run, with the wait in seconds
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    t0 = Date.now();
    r = await run(s, { SEO_FIXTURE_LOCK_HOLD_MS: '20000' }, { lockWaitMin: 0.03 });
    const w = row(r, 'hv');
    check('seo run lock wait: a lock not free within the wait bound leaves the step BLOCKED (not FAILED), the run exit 0, the step not run [seo-lock-wait]', w.state === 'BLOCKED' && r.exit === 0 && !existsSync(join(s.pewp, 'hv.json')) && !existsSync(join(s.work, 'ran')), JSON.stringify(w));
    check('seo run lock wait: the BLOCKED line says it waited N s for the machine lock and was not run [seo-lock-wait]', /waited \d+ s for the machine lock/.test(w.detail) && /not run/.test(w.detail), w.detail);
    // a heavy.mjs that never says anything and never ends is cut off by the runner at the wait bound plus its slack, and that too is BLOCKED
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    t0 = Date.now();
    r = await run(s, { SEO_FIXTURE_HEAVY_SILENT: '1' }, { lockWaitMin: 0.01, lockSlackMs: 500 });
    check('seo run lock wait: a heavy.mjs that stays silent past the wait bound and slack is stopped and the step is BLOCKED, not left to run unbounded [seo-lock-wait]', row(r, 'hv').state === 'BLOCKED' && /waited \d+ s/.test(row(r, 'hv').detail) && /never said it held the machine lock/.test(row(r, 'hv').detail) && Date.now() - t0 < 40000, JSON.stringify(row(r, 'hv')) + ` ${Date.now() - t0}ms`);

    // the RAM refusal of heavy.mjs (exit 75, "refused:") is not a lock wait: its text must not say so
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    r = await run(s, { SEO_FIXTURE_HEAVY_RAM: '1' }, { lockWaitMin: 0.01 });
    check('seo run lock wait: heavy.mjs "refused: ... RAM" (exit 75) is BLOCKED and says RAM, never "the machine lock" [seo-lock-wait]', row(r, 'hv').state === 'BLOCKED' && /RAM/.test(row(r, 'hv').detail) && !/for the machine lock/.test(row(r, 'hv').detail), JSON.stringify(row(r, 'hv')));
    // heavy.mjs holds the lock and RUNS the step but its wording changed (no "running" line): the runner stops it at the bound; the report must not say "was not run"
    s = site(M(S('hang', { script: 'scripts/hang.mjs', args: ['--id', 'hang', '--pidfile', '{work}/pid'], timeoutMinutes: 5 })));
    r = await run(s, { SEO_FIXTURE_HEAVY_MUTE: '1' }, { lockWaitMin: 0.01, lockSlackMs: 500 });
    const mp = Number(existsSync(join(s.work, 'pid')) ? readFileSync(join(s.work, 'pid'), 'utf8') : 0);
    const md = row(r, 'hang').detail;
    check('seo run lock wait: a step that ran under a heavy.mjs that never said "running" is stopped, and the report says heavy.mjs never said it held the lock, not "not run" [seo-lock-wait]', row(r, 'hang').state === 'BLOCKED' && mp > 0 && /never said it held the machine lock/.test(md) && !/was not run/.test(md), md + ' pid ' + mp);
    if (mp > 0 && pidAlive(mp)) guard.killTree(mp);

    // ---- C5: heavy.mjs cannot read its own creation time on a busy laptop (exit 75, nothing ran): wait and try the SAME step again, one log line per try, BLOCKED (never FAILED) only past the wait bound
    const tries = s2 => (existsSync(s2.record + '.noread') ? readFileSync(s2.record + '.noread', 'utf8').length : 0);
    const stepLog = (s2, id) => readFileSync(join(s2.pewp, 'seo-run', id + '.log'), 'utf8');
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    r = await run(s, { SEO_FIXTURE_HEAVY_NOREAD: '2' }, { lockWaitMin: 1, lockReadRetryMs: 50 });
    check('seo run lock wait: a creation time that cannot be read twice is tried again and the step RUNs [seo-lock-wait]', row(r, 'hv').state === 'RUN' && r.exit === 0 && tries(s) === 3, JSON.stringify(row(r, 'hv')) + ' tries ' + tries(s));
    const noread = row(r, 'hv').state === 'RUN' ? stepLog(s, 'hv').split('\n').filter(l => /^try \d+: .*creation time.*again in/.test(l)) : [];
    check('seo run lock wait: each try is one line in the step log, the waits growing (20 s, 40 s, 60 s, here scaled) [seo-lock-wait]', noread.length === 2 && noread[0].includes('again in 0.05 s') && noread[1].includes('again in 0.1 s'), JSON.stringify(noread));
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    r = await run(s, { SEO_FIXTURE_HEAVY_NOREAD: '999' }, { lockWaitMin: 0.3, lockReadRetryMs: 2000 });
    check('seo run lock wait: a creation time that can never be read ends BLOCKED at the wait bound with that reason, not FAILED, after more than one try [seo-lock-wait]', row(r, 'hv').state === 'BLOCKED' && r.exit === 0 && /creation time/.test(row(r, 'hv').detail) && tries(s) > 1 && tries(s) < 20, JSON.stringify(row(r, 'hv')) + ' tries ' + tries(s));
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    r = await run(s, { SEO_FIXTURE_HEAVY_OTHER75: '1' }, { lockWaitMin: 1, lockReadRetryMs: 50 });
    check('seo run lock wait: another exit 75 is not tried again: FAILED as before, one try [seo-lock-wait]', row(r, 'hv').state === 'FAILED' && tries(s) === 1, JSON.stringify(row(r, 'hv')) + ' tries ' + tries(s));

    // ---- C6: two runs share the one lock, so a heavy step waits 120 minutes by default (the hold limit is heavy.mjs's own and stays as it is)
    s = site(M(S('hv', { timeoutMinutes: 5 })));
    r = await run(s);
    const said = readFileSync(s.record, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).find(x => x.id === 'heavy' && x.event === 'start')?.waitMin;
    check('seo run lock wait: with no wait named a heavy step is given 120 minutes for the machine lock [seo-lock-wait]', row(r, 'hv').state === 'RUN' && said === 120, `waitMin ${said} ` + JSON.stringify(row(r, 'hv')));
    // ---- C7: a lock wait that ran out says nothing about the source: a time-sensitive step is not ruled "not gathered" for it, however it gave up
    for (const [name, env, seo] of [['the lock was not free', { SEO_FIXTURE_LOCK_HOLD_MS: '20000' }, { lockWaitMin: 0.03 }], ['heavy.mjs could not read its creation time', { SEO_FIXTURE_HEAVY_NOREAD: '999' }, { lockWaitMin: 0.02, lockReadRetryMs: 2000 }]]) {
      s = site(M(S('hv', { timeoutMinutes: 5, kind: 'time-sensitive', maxAgeDays: 7 })));
      r = await run(s, env, seo);
      const ruled = existsSync(join(s.pewp, 'stations', 'rulings.json')) ? readFileSync(join(s.pewp, 'stations', 'rulings.json'), 'utf8') : '';
      check(`seo run lock wait: ${name}: the source step is BLOCKED and is not ruled a dead source [seo-lock-wait]`, row(r, 'hv').state === 'BLOCKED' && !/"hv"/.test(ruled), JSON.stringify(row(r, 'hv')) + ' rulings ' + ruled);
    }

    // ---- C3: a step that really runs past its limit is still stopped and reported FAILED (timeout), after a wait too
    for (const hold of ['0', '3000']) {
      s = site(M(S('hang', { script: 'scripts/hang.mjs', args: ['--id', 'hang', '--pidfile', '{work}/pid'], timeoutMinutes: 0.08 })));
      t0 = Date.now();
      r = await run(s, { SEO_FIXTURE_LOCK_HOLD_MS: hold }, { lockWaitMin: 1 });
      const gpid = Number(existsSync(join(s.work, 'pid')) ? readFileSync(join(s.work, 'pid'), 'utf8') : 0);
      check(`seo run lock wait: a heavy step past its limit (lock held ${hold} ms before it) is FAILED with the timeout, the tree stopped [seo-lock-wait]`, row(r, 'hang').state === 'FAILED' && row(r, 'hang').detail.startsWith('timeout after 0.08 min') && r.exit === 1 && gpid > 0 && await until(() => !pidAlive(gpid)), JSON.stringify(row(r, 'hang')) + ` ${Date.now() - t0}ms pid ${gpid}`);
      if (gpid > 0 && pidAlive(gpid)) guard.killTree(gpid);
    }

    // ---- C4: the help line (heavy.mjs sets no marker in the child's environment, so the runner cannot see that it was started inside the lock; the line is the guard)
    const { USAGE } = await import(pathToFileURL(join(CLI_ROOT, 'omnikom.mjs')).href);
    const seoRunHelp = USAGE.find(l => l.startsWith('seo run '));
    check('seo run help: the CLI help of seo run says do not wrap it in heavy.mjs, it takes the lock itself per heavy step [seo-lock-wait]', Boolean(seoRunHelp) && seoRunHelp.includes(WRAP_LINE), String(seoRunHelp).slice(0, 200));
    const skillText = readFileSync(join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance', 'SKILL.md'), 'utf8');
    check('seo run help: the skill text where a person is told how to run an audit says the same line [seo-lock-wait]', skillText.includes(WRAP_LINE), 'SKILL.md lacks the line');
  } catch (e) {
    if (!(e && e.lockDeadline)) throw e;
    try { guard.killFolderProcs(root); } catch { /* the list of processes failed; the folder removal below may then fail too */ }
    check(`seo run lock wait: every command returns in time (${e.message})`, false, 'the run did not end; the processes under the test folder were stopped');
  } finally {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* a process of a failed test may still hold a file; the OS temp cleanup takes it */ }
  }
}
