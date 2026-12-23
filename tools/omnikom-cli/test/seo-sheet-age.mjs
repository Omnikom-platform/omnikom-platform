// Tests for VE-3a: the run writes the stations sheet itself, and the table shows what was adopted and how old it is.
// A1 a step that lists {pewp}/stations/sheet.json as an input is not BLOCKED "no step of the manifest writes it": the runner writes the sheet with the one function "seo station" uses,
//    after the step's RUNNING entry is saved and before its process starts (so the sheet is never older than the run log); A2 an OPEN station is the step's own matter;
// A3 every input of the REAL manifest has a writer (a step's output, or the short table WRITTEN_OUTSIDE of lib/seo-run.mjs); B1 seo status and the table of a run say "adopted, N days old (limit L)"
// for a step whose evidence was adopted and not run now; B2 no maxAgeDays value of the real manifest changed.
// This file reads both trees (the CLI and the skill) because it is the CLI's test and REPO_ROOT holds both; the skill's own tests may not read tools/. Each check has a planted fault in test/mutate.mjs tagged [seo-sheet-age].
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

export async function seoSheetAgeTests({ check, cli, CLI_ROOT, REPO_ROOT, lib }) {
  const run_ = await lib('seo-run.mjs');
  const { loadManifest } = await lib('seo-manifest.mjs');
  const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-sheetage-'));
  const URL_ = 'http://127.0.0.1:9/';   // no step here calls it (hits none)
  const HOST = '127.0.0.1';
  const D = 86400000;
  const SHEET = '{pewp}/stations/sheet.json';
  const S = (id, over = {}) => ({ id, module: 'm', what: 'step ' + id, script: 'scripts/ok.mjs', args: ['--id', id, '--out', '{pewp}/' + id + '.json'], inputs: [], outputs: ['{pewp}/' + id + '.json'], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: 'none', pace: null, timeoutMinutes: 1, evidence: ['{pewp}/' + id + '.json'], kind: 'derived', maxAgeDays: null, ...over });
  const readsSheet = (id, over = {}) => S(id, { inputs: [SHEET], args: ['--id', id, '--read', '{pewp}/stations/sheet.json', '--out', '{pewp}/' + id + '.json'], ...over });
  const M = (stations, ...steps) => ({ version: 1, name: 't', what: 't', stations: stations.map(id => ({ id, what: 'station ' + id })), steps });
  let n = 0;
  const site = manifest => {
    const dir = join(root, 's' + (++n)), skill = join(dir, 'skill');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify(manifest, null, 1));
    return { dir, skill, record: join(dir, 'record.jsonl'), pewp: join(skill, 'site-checks', HOST, '.pewp') };
  };
  const PASS = () => ({ ok: true, problems: [] });
  const go = (s, argv) => cli(['seo', ...argv], { SEO_FIXTURE_RECORD: s.record }, { seo: { skillDir: s.skill, skillCheck: PASS } });
  const run = (s, extra = []) => go(s, ['run', URL_, '--client', 'demo', '--json', ...extra]);
  const resume = (s, extra = []) => go(s, ['resume', URL_, '--json', ...extra]);
  const status = s => go(s, ['status', URL_, '--json']);
  const row = (r, id) => (r.json && r.json.data && r.json.data.steps.find(x => x.id === id)) || { state: 'no row', detail: 'no row (' + String(r.all).slice(0, 200) + ')' };
  const starts = (s, id) => (existsSync(s.record) ? readFileSync(s.record, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []).filter(x => x.id === id && x.event === 'start').length;
  const sheetOf = s => (existsSync(join(s.pewp, 'stations', 'sheet.json')) ? JSON.parse(readFileSync(join(s.pewp, 'stations', 'sheet.json'), 'utf8')) : null);
  const station = (sh, id) => (sh && sh.stations.find(x => x.id === id)) || null;
  const put = (s, rel, body, msFromNow) => { const f = join(s.pewp, rel); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, body); const t = new Date(Date.now() + msFromNow); utimesSync(f, t, t); };

  try {
    // ---- A1: the runner writes the sheet; the step that reads it runs
    let s = site(M(['one', 'two'], S('fx-ok', { station: 'one' }), readsSheet('fx-sheet', { station: 'two' })));
    let r = await run(s);
    let w = row(r, 'fx-sheet');
    check('seo run sheet: a step that lists stations/sheet.json as an input is not BLOCKED "no step of the manifest writes it": the runner writes the sheet, the step starts and is RUN [seo-sheet-age]', w.state === 'RUN' && starts(s, 'fx-sheet') === 1 && existsSync(join(s.pewp, 'stations', 'sheet.json')) && existsSync(join(s.pewp, 'stations', 'sheet.md')) && r.exit === 0, JSON.stringify(w));
    const sh = sheetOf(s);
    check('seo run sheet: the sheet lists the stations of the manifest, and sheet.md is the text of the same sheet [seo-sheet-age]', Boolean(sh) && sh.stations.map(x => x.id).join() === 'one,two' && existsSync(join(s.pewp, 'stations', 'sheet.md')) && /^STATION one: /m.test(readFileSync(join(s.pewp, 'stations', 'sheet.md'), 'utf8')), JSON.stringify(sh).slice(0, 300));
    const two = station(sh, 'two');
    check('seo run sheet: the sheet is written AFTER the step\'s RUNNING entry is saved (its row says interrupted: the run log was already newer than any earlier sheet) [seo-sheet-age]', Boolean(two) && two.counts.FAILED === 1 && two.counts['NOT RUN'] === 0 && /interrupted: started/.test(JSON.stringify(two.open)), JSON.stringify(two));

    // the sheet is made again by EVERY save of the log while a step that reads it runs, and after the log is written. Proved by ORDER and by what the sheet says, with no clock and no count of time:
    // the writes of the log and of the sheet are recorded as they happen (L = seo-run.json, J = sheet.json, M = sheet.md). The reader ("rd") starts first and writes a mark; the NS other steps end only after the mark
    // (gate.mjs --await-file), so their saves of the log all fall while the reader runs; the reader ends only when the sheet itself shows NS RUN steps (gate.mjs --sheet), so the sheet was made again after each of those saves.
    // Nothing here depends on how fast the machine is: the order is the same on a slow one and on a fast one.
    const NS = 6;
    const s2 = site(M(['one', 'two'], S('rd', { station: 'two', script: 'scripts/gate.mjs', inputs: [SHEET], args: ['--id', 'rd', '--mark', '{pewp}/gate/mark', '--sheet', '{pewp}/stations/sheet.json', '--station', 'one', '--run', String(NS), '--out', '{pewp}/rd.json'] }), ...Array.from({ length: NS }, (_, i) => S('sb' + i, { station: 'one', script: 'scripts/gate.mjs', args: ['--id', 'sb' + i, '--await-file', '{pewp}/gate/mark', '--out', '{pewp}/sb' + i + '.json'] }))));
    const fsMod = await import('node:fs'), { syncBuiltinESMExports } = await import('node:module');
    const kinds = [], realRename = fsMod.default.renameSync, realWrite = fsMod.default.writeFileSync;
    const kindOf = p => { const d = String(p).replace(/\\/g, '/'); return /\/seo-run\.json$/.test(d) ? 'L' : /\/stations\/sheet\.json$/.test(d) ? 'J' : /\/stations\/sheet\.md$/.test(d) ? 'M' : ''; };
    fsMod.default.renameSync = (a, b) => { const x = realRename(a, b); kinds.push(kindOf(b)); return x; };   // the temp file renamed over its target: the write of the target
    fsMod.default.writeFileSync = (p, ...rest) => { const x = realWrite(p, ...rest); kinds.push(kindOf(p)); return x; };   // the in-place write (the Windows fallback of putFile); a .tmp name has no kind
    syncBuiltinESMExports();
    let r2;
    try { r2 = await run(s2); } finally { fsMod.default.renameSync = realRename; fsMod.default.writeFileSync = realWrite; syncBuiltinESMExports(); }
    const seq = kinds.join(''), win = seq.slice(Math.max(0, seq.indexOf('J')), seq.lastIndexOf('M') + 1), logsIn = (win.match(/L/g) || []).length;
    check('seo run sheet: every save of the run log while a step that reads the sheet runs is followed by a new sheet (json, then md), and the reader sees every step that ended meanwhile [seo-sheet-age]',
      row(r2, 'rd').state === 'RUN' && Array.from({ length: NS }, (_, i) => row(r2, 'sb' + i).state).every(x => x === 'RUN') && /^JM(LJM)+$/.test(win) && logsIn >= NS, 'writes in order: ' + seq + '; ' + JSON.stringify(row(r2, 'rd')));
    // the fixture's own guard (sheet-fresh.mjs) mirrors client-profile.mjs:62-63 with the same 50 ms skew. Linux stamps a file with a coarse clock, so the sheet can come out 1 ms older than the log although it was written after it
    // (CI run 46188534067); here the file times are set by the TEST to exact offsets (nothing in the runner does), in both modes of the fixture: the log's updatedAt, and the file times of the polling mode
    const freshScript = join(FIX, 'skill', 'scripts', 'sheet-fresh.mjs');
    const fresh = (offsetMs, poll) => new Promise(resolve => {
      const d = join(root, 'f' + (++n)), T = Date.parse('2026-11-22T09:00:00.000Z'), logF = join(d, 'seo-run.json'), sh = join(d, 'stations', 'sheet.json'), cnt = join(d, 'cnt'), seenF = join(d, 'seen.txt');
      mkdirSync(join(d, 'stations'), { recursive: true }); mkdirSync(cnt);
      writeFileSync(logF, JSON.stringify({ updatedAt: new Date(T).toISOString() })); writeFileSync(sh, '{}');
      utimesSync(logF, new Date(T), new Date(T)); utimesSync(sh, new Date(T + offsetMs), new Date(T + offsetMs));
      const args = [freshScript, '--id', 'f', '--out', join(d, 'out.json'), '--sheet', sh, '--log', logF, ...(poll ? ['--count-in', cnt, '--count', '1', '--seen-file', seenF] : [])];
      const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      c.stdout.on('data', x => { out += x; }); c.stderr.on('data', x => { out += x; });
      // the polling mode gets its output file when the fixture says it has looked once (its seen-file): no guessed time. Both timers are cleared when the child closes, before anything removes the folder.
      const kill = setTimeout(() => c.kill(), 60000);
      const watch = poll ? setInterval(() => { if (existsSync(seenF)) { clearInterval(watch); writeFileSync(join(cnt, 'one.json'), '{}'); } }, 20) : null;
      c.on('close', code => { clearTimeout(kill); if (watch) clearInterval(watch); resolve({ code, out: out.trim() }); });
    });
    for (const poll of [false, true]) {
      const [near, edge, over, far] = [await fresh(-1, poll), await fresh(-50, poll), await fresh(-51, poll), await fresh(-60000, poll)];
      check('seo run sheet: the fixture guard (' + (poll ? 'file times, polling' : "the log's updatedAt") + ') accepts a sheet 1 ms and 50 ms older than the log, and refuses one 51 ms and one clearly older [seo-sheet-age]', near.code === 0 && edge.code === 0 && over.code === 1 && far.code === 1 && /older than the run log/.test(over.out + far.out), [near, edge, over, far].map(x => x.code + ' ' + x.out).join(' | '));
    }
    const skewOf = f => (/const SHEET_SKEW_MS = (\d+);/.exec(readFileSync(f, 'utf8')) || [])[1];
    check('seo run sheet: the fixture guard and the real guard (client-profile.mjs) hold the same skew [seo-sheet-age]', skewOf(freshScript) === '50' && skewOf(join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'client-profile.mjs')) === '50', skewOf(freshScript) + ' / ' + skewOf(join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'client-profile.mjs')));
    check('seo run sheet: no file time is set by hand anywhere in the runner or in seo station [seo-sheet-age]', !/utimes|futimes/.test(readFileSync(join(CLI_ROOT, 'lib', 'seo-run.mjs'), 'utf8') + readFileSync(join(CLI_ROOT, 'commands', 'seo.mjs'), 'utf8')), 'utimes found');
    check('seo sheet: writeSheet writes through a temp file and a rename (a reader never sees half a sheet) [seo-sheet-age]', /renameSync/.test(readFileSync(join(CLI_ROOT, 'lib', 'seo-run.mjs'), 'utf8').split('export function writeSheet')[1].split('// ---- VE-3a (A3)')[0]), 'no renameSync in writeSheet');

    // seo resume: a sheet made by hand earlier (older than the log after the next save) is made again by the run, the same way
    let g = await go(s, ['station', URL_, '--json']);
    check('seo station: still exit 0 when every station is CLOSED, and it writes the same two files [seo-sheet-age]', g.exit === 0 && station(sheetOf(s), 'two').verdict === 'CLOSED' && existsSync(join(s.pewp, 'stations', 'sheet.md')), g.all.slice(0, 300));
    r = await resume(s, ['--from', 'fx-sheet']);
    w = row(r, 'fx-sheet');
    check('seo resume sheet: a step run again by resume gets a new sheet written after its RUNNING save (the CLOSED sheet of "seo station" is replaced) [seo-sheet-age]', w.state === 'RUN' && starts(s, 'fx-sheet') === 2 && station(sheetOf(s), 'two').verdict === 'OPEN' && station(sheetOf(s), 'two').counts.FAILED === 1, JSON.stringify(station(sheetOf(s), 'two')));

    // ---- A2: an OPEN station stays the step's own matter
    s = site(M(['one', 'two'], S('bad', { script: 'scripts/blocked.mjs', args: ['--id', 'bad'], station: 'two' }), readsSheet('fx-blk', { script: 'scripts/blocked.mjs', args: ['--id', 'fx-blk'], station: 'one' })));
    r = await run(s);
    w = row(r, 'fx-blk');
    check('seo run sheet: with a station OPEN the runner still starts the step, and the row is the step\'s own BLOCKED line word for word (not a runner reason) [seo-sheet-age]', starts(s, 'fx-blk') === 1 && w.state === 'BLOCKED' && w.detail === 'BLOCKED: the key is not set | unblocks: set the key' && station(sheetOf(s), 'two') && station(sheetOf(s), 'two').verdict === 'OPEN', JSON.stringify(w));
    g = await go(s, ['station', URL_]);
    check('seo station: an OPEN station is still exit 1 with the text of the sheet [seo-sheet-age]', g.exit === 1 && g.stdout.includes('STATION two: OPEN'), g.all.slice(0, 300));
    const seoSrc = readFileSync(join(CLI_ROOT, 'commands', 'seo.mjs'), 'utf8');
    check('seo station: one function writes the sheet, in lib/seo-run.mjs: commands/seo.mjs calls it and holds no second copy of the writing [seo-sheet-age]', typeof run_.writeSheet === 'function' && /writeSheet\(/.test(seoSrc) && !/sheet\.json/.test(seoSrc.replace(/^\/\/.*$/gm, '')), 'writeSheet is ' + typeof run_.writeSheet);

    // ---- A3: every input of the real manifest has a writer
    const real = loadManifest(join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance', 'pipeline.json'));
    const table = run_.WRITTEN_OUTSIDE;
    const tableOk = Array.isArray(table) && table.length === 2 && table.map(e => e.input).sort().join() === ['{pewp}/phrases.tsv', SHEET].sort().join();
    check('seo manifest writers: the table "written outside the manifest" has exactly two entries: stations/sheet.json and phrases.tsv (research/competitors-proposed.json is written by the step rivals-check, so a table entry would be a second writer) [seo-sheet-age]', tableOk, JSON.stringify(table));
    const lone = typeof run_.inputsWithoutWriter === 'function' ? run_.inputsWithoutWriter(real.manifest) : null;
    check('seo manifest writers: every input of the real manifest is a step\'s output or is in the table [seo-sheet-age]', Array.isArray(lone) && lone.length === 0, JSON.stringify(lone));
    const bare = typeof run_.inputsWithoutWriter === 'function' ? run_.inputsWithoutWriter(real.manifest, []) : null;
    check('seo manifest writers: with an empty table exactly two inputs have no writer, stations/sheet.json and phrases.tsv; research/competitors-proposed.json is written by the step rivals-check since 8b, captures/local/rank/ by capture-collect [seo-sheet-age]', Array.isArray(bare) && bare.map(x => x.input).sort().join() === [SHEET, '{pewp}/phrases.tsv'].sort().join(), JSON.stringify(bare));
    const ghost = typeof run_.inputsWithoutWriter === 'function' ? run_.inputsWithoutWriter(M([], S('a'), S('b', { inputs: ['{pewp}/ghost.json'] }))) : null;
    check('seo manifest writers: a step with an input that no step writes and no table entry covers is reported with the step and the input [seo-sheet-age]', Array.isArray(ghost) && ghost.length === 1 && ghost[0].step === 'b' && ghost[0].input === '{pewp}/ghost.json', JSON.stringify(ghost));
    const own = typeof run_.inputsWithoutWriter === 'function' ? run_.inputsWithoutWriter(M([], S('a', { inputs: ['{pewp}/a.json'] }))) : null;
    check('seo manifest writers: a step\'s own output does not count as the writer of its own input [seo-sheet-age]', Array.isArray(own) && own.length === 1, JSON.stringify(own));
    for (const e of Array.isArray(table) ? table : []) {
      const file = join(REPO_ROOT, e.writer);
      const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
      check('seo manifest writers: the writer of ' + e.input + ' (' + e.writer + ') exists, names the path it is said to write, and the table says why [seo-sheet-age]', existsSync(file) && typeof e.names === 'string' && e.names.length > 3 && text.includes(e.names) && typeof e.why === 'string' && e.why.length > 20, e.writer + ' names=' + e.names);
    }

    // ---- B1: "adopted" and the age, in the table of a run and in seo status
    s = site(M(['one'], S('snap', { kind: 'time-sensitive', maxAgeDays: 7, station: 'one' }), S('crux', { kind: 'time-sensitive', maxAgeDays: 28, station: 'one' }), S('free', { station: 'one' }), S('ran', { station: 'one' })));
    put(s, 'snap.json', '{"x":1}', -3 * D); put(s, 'crux.json', '{"x":1}', -3 * D); put(s, 'free.json', '{"x":1}', -10 * D);
    r = await run(s);
    check('seo adopt age: the row of an adopted step says "adopted, 3.0 days old (limit 7)" and nothing was started for it [seo-sheet-age]', starts(s, 'snap') === 0 && /adopted, 3\.0 days old \(limit 7\)/.test(row(r, 'snap').detail) && /adopted, 3\.0 days old \(limit 28\)/.test(row(r, 'crux').detail), JSON.stringify([row(r, 'snap').detail, row(r, 'crux').detail]));
    check('seo adopt age: a step with no limit says so: "adopted, 10.0 days old (no limit)" [seo-sheet-age]', /adopted, 10\.0 days old \(no limit\)/.test(row(r, 'free').detail), row(r, 'free').detail);
    check('seo adopt age: a step that ran now shows nothing about adoption [seo-sheet-age]', starts(s, 'ran') === 1 && row(r, 'ran').state === 'RUN' && !/adopted|days old/.test(row(r, 'ran').detail), row(r, 'ran').detail);
    let st = await status(s);
    check('seo status: the row of an adopted step says "adopted, 3.0 days old (limit 7)" too, and a step that ran says nothing of the kind [seo-sheet-age]', /adopted, 3\.0 days old \(limit 7\)/.test(row(st, 'snap').detail) && /adopted, 10\.0 days old \(no limit\)/.test(row(st, 'free').detail) && !/adopted|days old/.test(row(st, 'ran').detail), JSON.stringify([row(st, 'snap').detail, row(st, 'ran').detail]));
    g = await go(s, ['status', URL_]);
    check('seo status: the text table prints the age words [seo-sheet-age]', /snap .*adopted, 3\.0 days old \(limit 7\)/.test(g.stdout), g.stdout.slice(0, 600));
    r = await run(s);
    check('seo adopt age: on the next run the step is "already done" and the row still says it was adopted and how old its evidence is [seo-sheet-age]', row(r, 'snap').how === 'already done' && /adopted, 3\.0 days old \(limit 7\)/.test(row(r, 'snap').detail) && starts(s, 'snap') === 0, JSON.stringify(row(r, 'snap')));

    // ---- B2: no maxAgeDays value of the real manifest changed
    const age = id => { const x = real.manifest.steps.find(t => t.id === id); return x ? x.maxAgeDays : 'no such step'; };
    check('seo manifest ages: doctor 1, vantage 1, snapshot 7, psi 7, crux 28 (no limit was changed) [seo-sheet-age]', [age('doctor'), age('vantage'), age('snapshot'), age('psi'), age('crux')].join() === '1,1,7,7,28', [age('doctor'), age('vantage'), age('snapshot'), age('psi'), age('crux')].join());

    // ---- C1: a newer analysis, position or profile makes page-plan run again (the manifest key staleOn: read by the stale check only, never by the missing-input check)
    const pp = real.manifest.steps.find(t => t.id === 'page-plan') || {};
    const writers = (pp.inputs || []).map((i, k) => S('pp-w' + k, { station: 'one', outputs: [i], evidence: [i], args: ['--id', 'pp-w' + k, '--out', i] }));   // the manifest check wants a writer for every input
    s = site(M(['one'], ...writers, S('page-plan', { station: 'one', inputs: pp.inputs || [], staleOn: pp.staleOn, dependsOn: writers.map(x => x.id) })));
    r = await run(s);
    const ranOnce = starts(s, 'page-plan') === 1 && row(r, 'page-plan').state === 'RUN';
    r = await run(s);
    const quiet = starts(s, 'page-plan') === 1;
    put(s, 'analysis.json', '{"x":2}', 60000);
    r = await run(s);
    check('seo run stale: page-plan is run again when analysis.json is newer than its evidence, and not run again when nothing changed [seo-sheet-age]', ranOnce && quiet && starts(s, 'page-plan') === 2, JSON.stringify({ ranOnce, quiet, starts: starts(s, 'page-plan'), row: row(r, 'page-plan') }));

    // ---- C2: staleOn is read by the stale check only: a missing input still BLOCKS, a missing staleOn file is no error, and no staleOn path needs a writer
    const staleKeys = (pp.staleOn || []).map(x => x.replace('{pewp}/', '')).join();
    check('seo manifest staleOn: page-plan lists the business read, its evidence, analysis.json, position.json, profile.json, the research the plan reads, the three lists, their marks the owner\'s answers and the worth check in staleOn, none of them in its inputs, and A3 (every input has a writer) still holds [seo-sheet-age]', staleKeys === 'business-read.json,business-read/evidence.json,analysis.json,position.json,profile.json,research/serp.json,research/autocomplete.json,research/phrases-checked.json,research/phrases-dropped.json,research/competitors.json,research/gsc.json,research/seeds.json,approved/seeds.json,research/competitors-proposed.json,approved/competitors.json,research/ai-oneshot-prompt.json,list-audience-marks.json,answers/plan-answers.json,research/phrase-worth.json' && (pp.inputs || []).every(i => !pp.staleOn.includes(i)) && Array.isArray(lone) && lone.length === 0, staleKeys + ' ' + JSON.stringify(lone));
    s = site(M(['one'], S('so-miss', { station: 'one', inputs: ['{pewp}/not-there.json'], staleOn: ['{pewp}/also-not-there.json'] })));
    r = await run(s);
    check('seo run staleOn: a step whose "inputs" file is missing is still BLOCKED "missing input" and is not started [seo-sheet-age]', row(r, 'so-miss').state === 'BLOCKED' && /missing input/.test(row(r, 'so-miss').detail) && starts(s, 'so-miss') === 0, JSON.stringify(row(r, 'so-miss')));
    s = site(M(['one'], S('so-ok', { station: 'one', staleOn: ['{pewp}/not-there.json'] })));
    r = await run(s);
    check('seo run staleOn: a staleOn file that is missing is no error: the step runs and is RUN [seo-sheet-age]', row(r, 'so-ok').state === 'RUN' && starts(s, 'so-ok') === 1 && r.exit === 0, JSON.stringify(row(r, 'so-ok')));
  } finally {
    try { rmSync(root, { recursive: true, force: true }); } catch { /* a process of a failed test may still hold a file; the OS temp cleanup takes it */ }
  }
}
