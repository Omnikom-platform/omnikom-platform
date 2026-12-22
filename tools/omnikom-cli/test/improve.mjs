// Tests for `omnikom improve <host>` (job MONTHLY-RUN): the step list, the plan that asks for a yes, the monthly run of an invented client and the baseline at the
// end of a first full run. Fake step scripts and a fake measure, iterate and ai-oneshot in a copy of the seo fixture skill: nothing is asked of anyone.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, cpSync, mkdirSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const HOST = 'invented.test', URL_ = `https://${HOST}/`;
// a fake measure.mjs, iterate.mjs or ai-oneshot.mjs: notes its call; measure also writes one dated run, one day later each time
const FAKE = name => `import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
fs.appendFileSync(process.env.SEO_FIXTURE_RECORD, JSON.stringify({ id: '${name}', event: 'start', t: Date.now(), args: a }) + '\\n');
if ('${name}' === 'measure') {
  const root = path.join(a[a.indexOf('--cwd') + 1], 'site-checks', '${HOST}', '.pewp', 'measure');
  const day = '2026-01-0' + ((fs.existsSync(root) ? fs.readdirSync(root).length : 0) + 1), dir = path.join(root, day);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, v] of [['gsc', {}], ['rankings', {}], ['summary', { parts: { gsc: { status: 'BLOCKED', reason: 'off' } } }], ['diff', { questions: { note: 'Questions changed (TEST note)' } }]]) fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(v));
}
console.log('${name} done');
`;

export async function improveTests({ check, cli, CLI_ROOT, REPO_ROOT, lib }) {
  const M = await lib('seo-month.mjs');
  const skillReal = join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance');
  const manifest = JSON.parse(readFileSync(join(skillReal, 'pipeline.json'), 'utf8'));

  // ---- the list
  const listed = [...M.MONTHLY, ...Object.values(M.NOT_MONTHLY).flat()], ids = manifest.steps.map(s => s.id);
  const lost = ids.filter(id => !listed.includes(id)), extra = listed.filter(id => !ids.includes(id)), twice = listed.filter((id, i) => listed.indexOf(id) !== i);
  check('improve: every step of the manifest has its place, monthly or not, once [improve]', !lost.length && !extra.length && !twice.length, JSON.stringify({ lost, extra, twice }));
  const reads = f => { const src = readFileSync(f, 'utf8'); return [src, ...[...src.matchAll(/from "\.\/(lib-[a-z-]+\.mjs)"|import\("\.\/(lib-[a-z-]+\.mjs)"\)/g)].map(m => readFileSync(join(dirname(f), m[1] || m[2]), 'utf8'))].join('\n'); };
  const bad = manifest.steps.filter(s => M.MONTHLY.includes(s.id)).filter(s => (s.needsBrowser !== 'none' && s.hits !== 'client') || /(^|:)(www\.)?(google|bing|duckduckgo)\.com/.test(String(s.hits)) || /["']\.\/lib-(reach-engine|google-typed)\.mjs["']/.test(reads(join(skillReal, s.script)))).map(s => s.id);
  check('improve: no monthly step opens a results page (no browser outside the client site, no reach or typed-search module) [improve]', bad.length === 0, bad.join(', '));

  // ---- the command, on an invented client
  const root = mkdtempSync(join(tmpdir(), 'omnikom-improve-'));
  try {
    const FIX = join(CLI_ROOT, 'test', 'fixtures', 'seo'), skill = join(root, 'skill'), record = join(root, 'record.jsonl');
    cpSync(join(FIX, 'skill'), skill, { recursive: true });
    const S = id => ({ id, module: 'm', what: `step ${id}`, script: 'scripts/ok.mjs', args: ['--id', id, '--out', `{pewp}/${id}.json`], inputs: [], outputs: [`{pewp}/${id}.json`], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: 'none', pace: null, timeoutMinutes: 1, evidence: [`{pewp}/${id}.json`], kind: 'derived', maxAgeDays: null });
    const ai = { ...S('assistant-ask'), hits: 'third-party:ai-engines' };
    const read = { ...S('business-read'), inputs: ['{pewp}/demand-bing.json'], staleOn: ['{pewp}/snapshot.json'], dependsOn: ['snapshot', 'demand-bing'] };
    writeFileSync(join(skill, 'pipeline.json'), JSON.stringify({ version: 1, name: 't', what: 't', steps: [...['intake', ...M.MONTHLY].map(S), ai, read] }));
    for (const n of ['measure', 'iterate', 'ai-oneshot']) writeFileSync(join(skill, 'scripts', `${n}.mjs`), FAKE(n));
    const folder = join(root, 'ws', 'clients', 'demo', 'site-checks', HOST), pewp = join(folder, '.pewp');
    mkdirSync(folder, { recursive: true });
    const go = argv => cli(argv, { OMNIKOM_MACHINE_FILE: join(root, 'no-machine.json'), PEWP_WORKSPACE_DIR: join(root, 'ws'), SEO_FIXTURE_RECORD: record }, { seo: { skillDir: skill, heavyScript: join(FIX, 'fake-heavy.mjs'), skillCheck: () => ({ ok: true, problems: [] }), defaultEnvFile: join(root, 'no-env') } });
    const rec = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
    const started = () => rec().filter(r => r.event === 'start').map(r => r.id);
    const put = (rel, v) => { mkdirSync(dirname(join(pewp, rel)), { recursive: true }); writeFileSync(join(pewp, rel), JSON.stringify(v)); };

    let r = await go(['improve', HOST, '--json']);
    check('improve: a client with no full run is BLOCKED and nothing starts [improve]', r.exit === 3 && !started().length, r.all);

    const runs = () => (existsSync(join(pewp, 'measure')) ? readdirSync(join(pewp, 'measure')).length : 0);
    r = await go(['seo', 'run', URL_, '--client', 'demo', '--only', 'intake', '--json']);
    check('improve baseline: a run of some steps measures nothing [improve]', r.exit === 0 && runs() === 0, r.all.slice(0, 400));
    r = await go(['seo', 'run', URL_, '--client', 'demo', '--json']);
    check('improve baseline: the end of the first full run measures once [improve]', r.exit === 0 && runs() === 1 && started().filter(x => x === 'measure').length === 1 && r.json?.data?.baseline?.exit === 0, r.all.slice(0, 600));
    r = await go(['seo', 'run', URL_, '--client', 'demo', '--json']);
    check('improve baseline: a later full run does not measure again [improve]', r.exit === 0 && runs() === 1, r.all.slice(0, 400));

    put('captures/serp/a.json', { query: 'porch repair elmford' });
    put('captures/ai-oneshot/prompt-lock.json', { promptHash: 'x' });
    // the full run is an hour old: whatever the monthly run makes is newer than what the full run's steps were made from
    const old = new Date(Date.now() - 3600000), logFile = join(pewp, 'seo-run.json');
    for (const x of readdirSync(folder, { recursive: true })) if (statSync(join(folder, x)).isFile()) utimesSync(join(folder, x), old, old);
    const log0 = JSON.parse(readFileSync(logFile, 'utf8'));
    for (const e of log0.steps) if (e.startedAt) e.startedAt = old.toISOString();
    writeFileSync(logFile, JSON.stringify(log0));
    rmSync(record, { force: true });
    r = await go(['improve', HOST]);
    check('improve: without --yes it says the steps, the requests, the minutes and what waits for a person [improve]', r.exit === 0 && /PLAN improve/.test(r.stdout) && /at most \d+ requests/.test(r.stdout) && /minutes/.test(r.stdout) && r.stdout.includes('porch repair elmford') && /--yes/.test(r.stdout), r.all);
    check('improve: without --yes nothing starts and nothing is written [improve]', !started().length && runs() === 1, started().join());

    r = await go(['improve', HOST, '--yes', '--json']);
    const order = started(), first = rec()[0] || {};
    check('improve: with --yes the new sitting is opened first, the monthly steps are redone, then measure, then iterate [improve]', r.exit === 0 && first.id === 'ai-oneshot' && (first.args || []).includes('--new-sitting') && M.MONTHLY.every(id => order.includes(id)) && order.indexOf('measure') > order.indexOf(M.MONTHLY.at(-1)) && order.at(-1) === 'iterate', JSON.stringify([r.exit, order]) + r.all.slice(0, 500));
    check('improve: no step that decides the client, its questions, rivals or plan is run [improve]', !order.includes('intake'), order.join());
    const open = (r.json?.data?.open || []).join('\n');
    check('improve: what is still open is said: the measure parts, the AI messages, the searches, and the note on the questions [improve]', /measure gsc: BLOCKED/.test(open) && /chatgpt message 1 and 2/.test(open) && /gemini/.test(open) && /Searches: 1 /.test(open) && r.json.data.questions === 'Questions changed (TEST note)', open);
    const snapArgs = JSON.parse(readFileSync(join(pewp, 'snapshot.json'), 'utf8')).args.join(' ');
    check("improve: the site's snapshot is taken with --never-browser [improve]", /-- --never-browser$/.test(snapArgs), snapArgs);

    // ---- what a later resume does after a monthly run
    rmSync(join(pewp, 'assistant-ask.json'));
    const resume = async (...a) => { rmSync(record, { force: true }); const x = await go(['seo', 'resume', URL_, ...a, '--json']); return { ...x, ran: started(), ai: x.json?.data?.steps?.find(s => s.id === 'assistant-ask')?.state }; };
    r = await resume();
    check('improve: a later resume asks no AI assistant, the step of the full run stays done [improve]', !r.ran.includes('assistant-ask') && r.ai === 'RUN', JSON.stringify([r.ran, r.ai]) + r.all.slice(0, 400));
    check('improve: what the monthly run made does not make a later resume redo the plan [improve]', !r.ran.includes('business-read'), r.ran.join());
    writeFileSync(join(pewp, 'demand-bing.json'), '{"by":"hand"}');
    utimesSync(join(pewp, 'demand-bing.json'), new Date(), new Date(Date.now() + 20000));
    r = await resume();
    check('improve: a file changed after the monthly run counts again [improve]', r.ran.includes('business-read'), r.ran.join());
    const log1 = JSON.parse(readFileSync(logFile, 'utf8'));
    log1.steps = log1.steps.filter(s => s.id !== 'assistant-ask');
    writeFileSync(logFile, JSON.stringify(log1));
    r = await resume();
    check('improve: with no AI answer on file a resume waits for a person, it asks nothing [improve]', !r.ran.includes('assistant-ask') && r.ai === 'WAITING', JSON.stringify([r.ran, r.ai]));
    r = await resume('--only', 'assistant-ask');
    check('improve: --only naming the AI step still runs it [improve]', r.ran.includes('assistant-ask'), r.all.slice(0, 400));

    // ---- a full run ends the monthly hold: it reads the lab speed the monthly snapshot lacks and asks the assistants again, however old month.json is
    const shot = join(folder, 'snapshots', '2026-01-01'), month = join(pewp, 'month.json');
    mkdirSync(shot, { recursive: true });
    writeFileSync(join(shot, '_site.json'), JSON.stringify({ neverBrowser: true }));
    writeFileSync(join(folder, 'snapshots', 'latest.json'), JSON.stringify({ dir: shot }));
    const forget = () => { const l = JSON.parse(readFileSync(logFile, 'utf8')); l.steps = l.steps.filter(s => s.id !== 'assistant-ask'); writeFileSync(logFile, JSON.stringify(l)); rmSync(join(pewp, 'assistant-ask.json'), { force: true }); };
    forget();
    r = await resume();
    check('improve: a resume in the month leaves the monthly snapshot as it is [improve]', !r.ran.includes('snapshot') && existsSync(month), r.ran.join());
    rmSync(record, { force: true });
    r = await go(['seo', 'run', URL_, '--client', 'demo', '--json']);
    check('improve: a full run takes the snapshot again when its lab speed is missing [improve]', started().includes('snapshot'), started().join());
    check('improve: a full run asks the AI assistants again and ends the monthly hold [improve]', started().includes('assistant-ask') && !existsSync(month), started().join());
    forget();
    r = await resume();
    check('improve: an interrupted full run is finished by a resume, lab speed and assistants too [improve]', r.ran.includes('assistant-ask') && r.ran.includes('snapshot'), r.ran.join());
    rmSync(join(folder, 'snapshots'), { recursive: true });

    // ---- the end: three plain lines
    const words = M.plainEnd({ ran: [{ id: 'psi', state: 'RUN' }, { id: 'demand-bing', state: 'SKIPPED' }], parts: { gsc: { status: 'partial' }, crux: { status: 'BLOCKED' } }, sitting: false, searches: 0, measured: true, iterated: true });
    check('improve: a skipped step is not called measured, a part read in part is said so [improve]', words[0] === "Measured: page speed, Google Search Console (in part). Not read this month: Bing's search numbers, real visitors' speed", words[0]);
    r = await go(['improve', HOST, '--yes']);
    const end = r.stdout.trim().split(/\r?\n/).slice(-3);
    check('improve: the end says in plain words what was measured, what waits for a person and what to do first [improve]', /^Measured: /.test(end[0]) && /^Waits for a person: .*ChatGPT/.test(end[1]) && /^Do first: /.test(end[2]) && !/\.mjs|demand-bing|search-console|ai-oneshot|crux|psi\b/.test(end.join(' ')), r.all);

    r = await go(['improve', HOST, '--fresh']);
    check('improve: an unknown flag is usage [improve]', r.exit === 2, r.all);

    // ---- the host: only a client's own folder, and only the site its run was made for
    const log2 = JSON.parse(readFileSync(logFile, 'utf8'));
    writeFileSync(logFile, JSON.stringify({ ...log2, url: 'https://other.test/' }));
    rmSync(record, { force: true });
    r = await go(['improve', HOST, '--yes']);
    check('improve: a run made for another host is BLOCKED and nothing starts [improve]', r.exit === 3 && !started().length, r.all);
    const own = join(skill, 'site-checks', 'engine-only.test', '.pewp');
    mkdirSync(own, { recursive: true });
    writeFileSync(join(own, 'seo-run.json'), JSON.stringify({ ...log2, url: 'https://engine-only.test/' }));
    r = await go(['improve', 'engine-only.test', '--yes']);
    check("improve: a host with no client folder is BLOCKED, the engine's own folder is not used [improve]", r.exit === 3 && !started().length, r.all);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
