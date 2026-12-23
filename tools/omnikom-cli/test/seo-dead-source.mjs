// CHAIN-1: the audit never stops because one reader is barred, late or missing. An invented business, real step ids (so the real schemas/engine-parts.json applies), the fixture
// step scripts, no lock, no browser, no network. D1 the barred readers are SKIPPED with one line and nothing behind them is BLOCKED; D2 a step whose only input came from them says
// "nothing held", and a capture that IS in the folder is used; D3 a SOURCE step that ends BLOCKED is ruled "not gathered" by the written rule and the run goes on; D4 the excepted
// steps and a step that only waits are never ruled; D5 a FAILED source is ruled and named broken; D6 a person's ruling stands, an automatic one goes when the step is gathered;
// D7 a PARTIAL step the real manifest lets settle and a step skipped by its own script leave no station open and stop nothing; D8 a BLOCKED judge and the copy still prints.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { importRepo, repoPath } from '../lib/repo.mjs';

const { buildSheet } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/lib-stations.mjs');   // never a relative path out of tools/omnikom-cli: a mutant copy lives elsewhere

export const BARRED_LINE = 'Not read by a program for now: Google, maps, assistants and directories are read by a person or not at all (HEAD, 23 December 2026).';
export const BARRED_STEPS = ['vantage', 'google-crawl', 'capture-collect', 'collect-demand', 'collect-serp', 'collect-trends', 'collect-social', 'collect-ads', 'collect-index', 'ai-ask', 'capture-maps', 'collect-maps', 'capture-directories', 'collect-reviews'];
const BY = 'rule, HEAD 2026-12-23';
const LANES = { 'capture-collect': ['request'], 'ai-ask': ['work'], 'capture-maps': ['desktop', 'request'], 'capture-directories': ['work'] };   // the validator asks these capture steps for their lane

export async function seoDeadSourceTests({ check, cli, CLI_ROOT }) {
  const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo');
  const heavyScript = join(FIX, 'fake-heavy.mjs');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-deadsrc-'));
  const URL_ = 'http://127.0.0.1:9/';
  const S = (id, over = {}) => ({ id, module: 'm', what: 'step ' + id, script: 'scripts/ok.mjs', args: ['--id', id, '--out', '{pewp}/' + id + '.json'], inputs: [], outputs: ['{pewp}/' + id + '.json'], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: 'none', pace: null, timeoutMinutes: 1, evidence: ['{pewp}/' + id + '.json'], kind: 'derived', maxAgeDays: null, ...over });
  const BLOCKS = over => ({ script: 'scripts/blocked.mjs', ...over });
  const SRC = (id, over = {}) => S(id, { kind: 'time-sensitive', maxAgeDays: 30, ...over });
  let n = 0;
  const site = (steps, stations = null) => {
    const dir = join(root, 's' + (++n)), skill = join(dir, 'skill');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify({ version: 1, name: 't', what: 't', ...(stations ? { stations } : {}), steps }, null, 1));
    return { skill, record: join(dir, 'record.jsonl'), pewp: join(skill, 'site-checks', '127.0.0.1', '.pewp') };
  };
  const PASS = () => ({ ok: true, problems: [] });
  const go = (s, verb, extra = ['--json']) => cli(['seo', verb, URL_, ...(verb === 'run' ? ['--client', 'demo'] : []), ...extra], { SEO_FIXTURE_RECORD: s.record, OMNIKOM_MACHINE_FILE: join(root, 'no-machine.json') }, { seo: { skillDir: s.skill, heavyScript, skillCheck: PASS, defaultEnvFile: join(root, 'no-env') } });
  const rowsOf = r => { if (!r.json || !r.json.data) throw new Error('no rows: ' + String(r.all || r.stdout).slice(0, 600)); return r.json.data.steps; };
  const row = (r, id) => rowsOf(r).find(x => x.id === id) || {};
  const states = r => Object.fromEntries(rowsOf(r).map(x => [x.id, x.state]));
  const rulings = s => (existsSync(join(s.pewp, 'stations', 'rulings.json')) ? JSON.parse(readFileSync(join(s.pewp, 'stations', 'rulings.json'), 'utf8')) : {});

  try {
    // ---- D1 and D2: the barred readers and what stands behind them
    const barred = () => [S('research-plan'), ...BARRED_STEPS.map(id => SRC(id, { dependsOn: ['research-plan'], ...(LANES[id] ? { lane: LANES[id] } : {}), ...(id === 'capture-collect' || id === 'collect-trends' ? { outputs: ['{pewp}/captures/trends/'], evidence: ['{pewp}/captures/trends/'], args: ['--id', id, '--out', '{pewp}/captures/trends/' + id + '.json'] } : {}) })),
      S('trends-import', { dependsOn: ['capture-collect'], inputs: ['{pewp}/captures/trends/'] }),
      S('x-reader', { dependsOn: ['trends-import'], inputs: ['{pewp}/trends-import.json'] }),
      S('x-end', { dependsOn: ['x-reader', ...BARRED_STEPS] })];
    let s = site(barred());
    let r = await go(s, 'run');
    const notSkipped = BARRED_STEPS.filter(id => !(row(r, id).state === 'SKIPPED' && String(row(r, id).detail).includes(BARRED_LINE)));
    check('seo dead source D1: each of the 14 barred readers is SKIPPED with the one line [seo-dead-source]', notSkipped.length === 0, notSkipped.map(id => id + ' ' + row(r, id).state + ' ' + row(r, id).detail).join(' ; '));
    check('seo dead source D1: no step is BLOCKED by a barred reader, the run exits 0 and reaches the end [seo-dead-source]', r.exit === 0 && !Object.values(states(r)).includes('BLOCKED') && states(r)['x-end'] === 'RUN', JSON.stringify(states(r)));
    check('seo dead source D2: a step whose only input came from a barred reader is SKIPPED "nothing held", and so is the one that reads only that step [seo-dead-source]', states(r)['trends-import'] === 'SKIPPED' && /nothing held/.test(row(r, 'trends-import').detail) && states(r)['x-reader'] === 'SKIPPED' && /nothing held/.test(row(r, 'x-reader').detail), JSON.stringify([row(r, 'trends-import'), row(r, 'x-reader')]));
    s = site(barred());
    mkdirSync(join(s.pewp, 'captures', 'trends'), { recursive: true });
    writeFileSync(join(s.pewp, 'captures', 'trends', 'by-a-person.json'), '{"by":"a person"}');
    r = await go(s, 'run');
    check('seo dead source D2: a capture that is in the folder is still imported and used [seo-dead-source]', states(r)['trends-import'] === 'RUN' && states(r)['x-reader'] === 'RUN', JSON.stringify(states(r)));

    // ---- D3: every source ends BLOCKED: the run reaches client-copy
    const dead = () => [S('research-plan'), SRC('psi', BLOCKS({ dependsOn: ['research-plan'] })), S('social-import', BLOCKS({ dependsOn: ['research-plan'] })),
      S('analysis-judge', { dependsOn: ['psi', 'social-import'], inputs: ['{pewp}/psi.json', '{pewp}/social-import.json', '{pewp}/research-plan.json'] }),
      S('client-copy', { dependsOn: ['analysis-judge'] })];
    s = site(dead());
    r = await go(s, 'run');
    let ru = rulings(s);
    check('seo dead source D3: every source BLOCKED, the run still reaches client-copy [seo-dead-source]', states(r)['client-copy'] === 'RUN' && states(r).psi === 'BLOCKED' && states(r)['social-import'] === 'BLOCKED', JSON.stringify(states(r)));
    check('seo dead source D3: each dead source is ruled "not gathered" by the written rule, its own last line as the reason, in stations/rulings.json [seo-dead-source]', ['psi', 'social-import'].every(id => ru[id] && ru[id].ruling === 'not gathered' && ru[id].by === BY && /the key is not set/.test(ru[id].why)) && !ru['analysis-judge'] && row(r, 'psi').ruling === 'not gathered', JSON.stringify(ru));

    // ---- D4: an excepted step is never ruled, and a step that only waits is not a dead source
    s = site([S('research-plan'), SRC('snapshot', BLOCKS({ dependsOn: ['research-plan'] })), SRC('psi', { dependsOn: ['snapshot'] }), S('client-copy', { dependsOn: ['psi'] })]);
    r = await go(s, 'run');
    check('seo dead source D4: snapshot BLOCKED stops the run there as before, nothing is ruled [seo-dead-source]', states(r).snapshot === 'BLOCKED' && states(r).psi === 'BLOCKED' && states(r)['client-copy'] === 'BLOCKED' && Object.keys(rulings(s)).length === 0, JSON.stringify([states(r), rulings(s)]));

    // ---- D5: a FAILED source is ruled too and named broken
    s = site([S('research-plan'), SRC('psi', { script: 'scripts/fail.mjs', dependsOn: ['research-plan'] }), S('client-copy', { dependsOn: ['research-plan', 'psi'] })]);
    r = await go(s, 'run');
    ru = rulings(s);
    check('seo dead source D5: a FAILED source step is ruled "broken", and the run goes on to client-copy [seo-dead-source]', states(r)['client-copy'] === 'RUN' && states(r).psi === 'FAILED' && ru.psi && /^broken: /.test(ru.psi.why), JSON.stringify([states(r), ru]));
    check('seo dead source D5: a broken source ruled by the written rule leaves the run done, exit 0; the step stays FAILED (HEAD, 2026-12-23 3:36 AM) [seo-dead-source]', r.exit === 0 && r.json.data.failed === 0 && states(r).psi === 'FAILED', JSON.stringify([r.exit, r.json.data.failed, states(r)]));
    const t = await go(s, 'status', []);
    check('seo dead source D5: the last lines name it as broken, not as missing data [seo-dead-source]', /^broken \(a program failed, this is not missing data\): psi$/m.test(t.stdout), t.stdout.slice(-700));

    // ---- D6: a person's ruling stands; an automatic ruling goes when the step is gathered
    s = site(dead());
    await go(s, 'run');
    const mine = rulings(s);
    mine.psi = { ...mine.psi, by: 'a person', why: 'my own words' };
    writeFileSync(join(s.pewp, 'stations', 'rulings.json'), JSON.stringify(mine));
    r = await go(s, 'resume');
    check('seo dead source D6: a ruling a person wrote that still counts is not replaced [seo-dead-source]', rulings(s).psi && rulings(s).psi.by === 'a person' && rulings(s).psi.why === 'my own words', JSON.stringify(rulings(s).psi));
    writeFileSync(join(s.skill, 'pipeline.json'), JSON.stringify({ version: 1, name: 't', what: 't', steps: dead().map(x => (x.id === 'social-import' ? S('social-import', { dependsOn: ['research-plan'] }) : x)) }));
    r = await go(s, 'resume');
    check('seo dead source D6: a later run that gathers the step takes its automatic ruling away [seo-dead-source]', states(r)['social-import'] === 'RUN' && !rulings(s)['social-import'] && Boolean(rulings(s).psi), JSON.stringify([states(r), rulings(s)]));

    // ---- D9: a step that skipped itself asks nobody: it is ruled with its own words, also on the next pass, where its line is kept
    s = site([S('research-plan'), S('competitors', { script: 'scripts/skipped.mjs', dependsOn: ['research-plan'] }), S('client-copy', { dependsOn: ['research-plan'] })]);
    r = await go(s, 'run');
    ru = rulings(s);
    check('seo dead source D9: a step that skipped itself is ruled "not gathered" in its own words, whatever its kind [seo-dead-source]', states(r).competitors === 'SKIPPED' && ru.competitors && ru.competitors.ruling === 'not gathered' && ru.competitors.state === 'SKIPPED' && ru.competitors.why === row(r, 'competitors').detail, JSON.stringify([states(r), ru]));
    writeFileSync(join(s.pewp, 'stations', 'rulings.json'), '{}');
    r = await go(s, 'resume');
    check('seo dead source D9: on the next pass the kept line is ruled too [seo-dead-source]', Boolean(rulings(s).competitors), JSON.stringify([states(r), rulings(s)]));

    // ---- D7 and D8 (HEAD 2026-12-23 4:02 AM). The keys partialSettles, skipPassesOn, dependsOn and after come from the REAL pipeline.json, so a change there is seen here
    const real = JSON.parse(readFileSync(repoPath('skills', 'programmatic-enterprise-web-performance', 'pipeline.json'), 'utf8')).steps;
    const R = (id, ids, over = {}) => { const d = real.find(x => x.id === id), keep = l => (l || []).filter(x => ids.includes(x)), after = keep(d.after); return S(id, { station: d.station, kind: d.kind, maxAgeDays: d.maxAgeDays, dependsOn: keep(d.dependsOn), ...(after.length ? { after } : {}), ...(d.partialSettles ? { partialSettles: true } : {}), ...(d.skipPassesOn ? { skipPassesOn: true } : {}), ...over }); };
    const world = (ids, over = {}) => { const st = [...new Set(ids.map(id => real.find(x => x.id === id).station))]; return site(ids.map(id => R(id, ids, over[id])), st.map(id => ({ id, what: 'station ' + id }))); };
    const openOf = (s, r) => buildSheet(JSON.parse(readFileSync(join(s.skill, 'pipeline.json'), 'utf8')), rowsOf(r), rulings(s)).stations.filter(x => x.verdict !== 'CLOSED').map(x => x.id + ': ' + x.open.map(o => o.id + ' ' + o.state + ' ' + o.ruling).join(', '));
    const PART = { script: 'scripts/partial.mjs' }, SKIP = { script: 'scripts/skipped.mjs' };
    const GATHER = ['rivals-check', 'approve-competitors', 'research', 'authority', 'authority-anchors', 'authority-classify', 'authority-vet', 'local', 'client-profile', 'report-live', 'analysis-judge', 'verify', 'audit-writer', 'client-copy', 'targets-validate', 'page-plan'];
    s = world(GATHER, { 'rivals-check': PART, research: PART, 'authority-anchors': PART, 'authority-classify': PART, 'authority-vet': PART, local: PART, 'approve-competitors': { needsPerson: false } });
    r = await go(s, 'run');
    check('seo dead source D7: approve-competitors RUNs after a PARTIAL rivals-check: a PARTIAL step is never ruled away [seo-dead-source]', states(r)['rivals-check'] === 'PARTIAL' && states(r)['approve-competitors'] === 'RUN' && !Object.keys(rulings(s)).length, JSON.stringify([states(r), rulings(s)]));
    check('seo dead source D7: with every settling step PARTIAL no station is open and the run reaches client-copy and page-plan [seo-dead-source]', openOf(s, r).length === 0 && ['authority-vet', 'local', 'research'].every(id => states(r)[id] === 'PARTIAL') && ['client-profile', 'verify', 'client-copy', 'page-plan'].every(id => states(r)[id] === 'RUN'), JSON.stringify([openOf(s, r), states(r)]));
    s = world(GATHER, { authority: SKIP, local: SKIP, 'approve-competitors': { needsPerson: false } });
    r = await go(s, 'run');
    ru = rulings(s);
    check('seo dead source D7: a step SKIPPED by its own script is ruled in its own words, and so is one that had nothing to read because of it: no station is open [seo-dead-source]', states(r).authority === 'SKIPPED' && states(r).local === 'SKIPPED' && states(r)['authority-vet'] === 'SKIPPED' && openOf(s, r).length === 0 && ['authority', 'local'].every(id => ru[id]?.by === BY && ru[id].why === row(r, id).detail), JSON.stringify([openOf(s, r), ru]));
    check('seo dead source D7: that ruling only closes the station: a step that depends on the skipped one goes on as before [seo-dead-source]', ['client-profile', 'verify', 'client-copy'].every(id => states(r)[id] === 'RUN'), JSON.stringify(states(r)));
    const only = site([SRC('psi', SKIP), S('client-copy', { dependsOn: ['psi'] })]), ro = await go(only, 'run');
    check('seo dead source D7: a step whose one source was skipped by its own script still runs [seo-dead-source]', states(ro).psi === 'SKIPPED' && states(ro)['client-copy'] === 'RUN' && rulings(only).psi?.by === BY, JSON.stringify([states(ro), rulings(only)]));
    s = world(GATHER, { 'analysis-judge': { script: 'scripts/blocked.mjs' }, 'approve-competitors': { needsPerson: false } });
    r = await go(s, 'run');
    check('seo dead source D8: a BLOCKED judge and the copy still prints: verify, client-copy and page-plan RUN, the judge is not ruled away [seo-dead-source]', states(r)['analysis-judge'] === 'BLOCKED' && ['verify', 'client-copy', 'page-plan'].every(id => states(r)[id] === 'RUN') && !rulings(s)['analysis-judge'], JSON.stringify([states(r), rulings(s)]));
  } finally {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* the OS temp cleanup takes it */ }
  }
}
