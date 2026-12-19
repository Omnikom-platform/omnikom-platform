// GATHER-FILTER (owner M386): capture-collect --only <family> [--target <n>] captures ONE contract family. Offline: the adapter
// and collect.mjs are COPIED into a temp tree beside stub collector entries / stub seams, so nothing here can start a live
// run, needs node_modules, a network or a browser. Watched-fail: every case was seen red on the empty FAMILIES stub; the
// mutants (--mutants) patch a copy of the sources and need the named case to go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, '..');
// GATHER_FILTER_ROOT is how the mutant runner points the same cases at a patched copy
const ROOT = process.env.GATHER_FILTER_ROOT || SKILL;
const SRC = path.join(ROOT, 'collector', 'src');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gather-filter-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });
// Maps is not in the beta (its own lines are MB1-MB10 in test-position.mjs): these cases exercise the maps machinery, so they read a copy of the parts list with the beta keys of part maps taken off
// (the same pattern as K in test-step-contracts.mjs); the adapter and start.mjs below inherit it through PEWP_ENGINE_PARTS.
const MAPS_ON_PARTS = path.join(TMP, 'engine-parts-maps-on.json');
fs.writeFileSync(MAPS_ON_PARTS, JSON.stringify(JSON.parse(fs.readFileSync(path.join(SKILL, 'schemas', 'engine-parts.json'), 'utf8')).map((p) => { if (p.id !== 'maps') return p; const { beta, betaWhy, ...rest } = p; return rest; })));
process.env.PEWP_ENGINE_PARTS = MAPS_ON_PARTS;
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const copyIf = (from, to, f) => { if (fs.existsSync(path.join(from, f))) put(path.join(to, f), fs.readFileSync(path.join(from, f), 'utf8')); };
const LANE_FAMILIES = ['ads', 'demand', 'index', 'maps', 'reviews', 'serp', 'social', 'trends'];
let seq = 0;

// client-plan, the captures writer and the adapter import the engine's place rules: a copy gets the real module beside it
// (EXP stands for the export keyword, as in the stubs below)
const placeRules = (scripts) => put(path.join(scripts, 'research-lib.mjs'), ('EXP * from ' + JSON.stringify(pathToFileURL(path.join(SKILL, 'scripts', 'research-lib.mjs')).href) + ';\n').replace('EXP', 'ex' + 'port'));

// ---- the adapter in a temp tree: the stub entry records its argv and the lane env, writes the rows STUB_ROWS names, exits STUB_EXIT
const ENTRY = `import fs from 'node:fs'; import path from 'node:path';
const argv = process.argv.slice(2), name = path.basename(process.argv[1]);
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ entry: name, argv, only: process.env.OMNIFRAME_COLLECT_ONLY || null }) + '\\n');
for (const r of JSON.parse(process.env.STUB_ROWS || '[]').filter((r) => r.entry === name)) { const f = path.join(argv[0], r.file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(r.row)); }
process.exit(+(process.env.STUB_EXIT || 0));
`;
function tree() {
  const t = path.join(TMP, 'a' + (seq++));
  put(path.join(t, 'scripts', 'capture-collect.mjs'), fs.readFileSync(path.join(ROOT, 'scripts', 'capture-collect.mjs'), 'utf8'));
  // what the adapter imports (lib-halves.mjs, lib-position.mjs) and the parts file lib-position.mjs reads beside scripts/ (a mutant root has no schemas/: the skill's file)
  for (const f of ['lib-halves.mjs', 'lib-position.mjs']) put(path.join(t, 'scripts', f), fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8'));
  put(path.join(t, 'schemas', 'engine-parts.json'), fs.readFileSync([ROOT, SKILL].map((d) => path.join(d, 'schemas', 'engine-parts.json')).find((f) => fs.existsSync(f)), 'utf8'));
  put(path.join(t, 'collector', 'src', 'families.mjs'), fs.readFileSync(path.join(SRC, 'families.mjs'), 'utf8'));
  copyIf(SRC, path.join(t, 'collector', 'src'), 'reading.mjs');
  placeRules(path.join(t, 'scripts'));
  for (const e of ['collect-amrit.mjs', 'collect-maps.mjs', 'collect-directories.mjs']) put(path.join(t, 'collector', 'src', e), ENTRY);
  fs.mkdirSync(path.join(t, 'collector', 'node_modules', 'patchright'), { recursive: true });
  put(path.join(t, 'rules', 'citation-sources.json'), JSON.stringify({ US: ['yelp.com'] }));
  const pewp = path.join(t, 'pewp');
  const biz = { name: 'Fixture Co', domain: 'fixture.test', vocabulary: ['alpha', 'beta', 'gamma'], locations: [{ serviceArea: ['A, CA', 'B, CA', 'C, CA', 'D, CA'] }], existing: { socials: ['https://instagram.com/x', 'https://youtube.com/y', 'https://linkedin.com/company/x', 'https://facebook.com/x'] } };
  put(path.join(pewp, 'business.json'), JSON.stringify(biz));
  put(path.join(pewp, 'approved', 'business.json'), JSON.stringify(biz));
  put(path.join(pewp, 'research', 'capture-requests.json'), JSON.stringify({ items: [] }));
  put(path.join(pewp, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests: [] }));
  return { t, pewp, log: path.join(t, 'calls.jsonl') };
}
function run(args, { rows = [], exit = 0, before = null } = {}) {
  const w = tree();
  if (before) before(w);
  const r = spawnSync(process.execPath, [path.join(w.t, 'scripts', 'capture-collect.mjs'), w.pewp, ...args], { encoding: 'utf8', timeout: 30000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: path.join(w.t, 'not-read'), STUB_LOG: w.log, STUB_ROWS: JSON.stringify(rows), STUB_EXIT: String(exit) } });
  const calls = fs.existsSync(w.log) ? fs.readFileSync(w.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const out = (r.stdout || '') + (r.stderr || '');
  return { ...w, status: r.status, out, last: (r.stdout || '').trim().split('\n').pop() || '', calls };
}
const good = { demand: ['collect-amrit.mjs', 'captures/autocomplete/a.google.json', { suggestions: ['x'] }], maps: ['collect-maps.mjs', 'captures/local/grid/a__b__center.json', { pack: [{ name: 'Rival' }] }], serp: ['collect-amrit.mjs', 'captures/serp/a.google.json', { organic: [{ url: 'https://x.test' }] }] };
const rowsFor = (f) => [{ entry: good[f][0], file: good[f][1], row: good[f][2] }];

// ---- collect.mjs in a temp tree: the real DAG (and the real profile / pool / discover / index-tier), every seam a recording stub
// (EXP stands for the export keyword, so the code map does not read the stubs as this file's exports)
const STUBS = {
  'net.mjs': `EXP const ensureExits = async (e) => ({ live: e, dead: [], base: { loc: 'US', ip: '0.0.0.0' } }); EXP const ensureBridge = async () => {}; EXP const stopBridge = () => {};`,
  'transport.mjs': `EXP const setLiveExits = () => {}; EXP const swapOnCatch = (fn, egress) => fn(egress);`,
  'snapshot.mjs': `EXP const writeSnapshot = (p, snap) => { globalThis.__snap = snap; return { file: 'x', hadPrevious: false }; };`,
  'sources.mjs': `const c = (...x) => (globalThis.__calls ||= []).push(x.join(':'));
EXP const autocomplete = async (s) => { c('autocomplete', s.service, s.city); return { suggestions: [] }; };
EXP const bingAutocomplete = async () => { c('bing-autocomplete'); return { suggestions: [] }; };
EXP const wikiEntity = async () => { c('entities'); return {}; };
EXP const competitorHtml = async () => { c('competitors'); return {}; };
EXP const browserJob = async (j) => { c('browser', j.type, j.s ? j.s.service : ''); return { type: j.type, serp: { organic: [{ url: 'https://rival.test/' }] } }; };`,
  'sources-extra.mjs': `const c = (...x) => (globalThis.__calls ||= []).push(x.join(':'));
EXP const mapsGrid = async (d, o) => { c('maps', o.max); return { maps: [] }; };
EXP const trends = async (s) => { c('trends', s); return null; };
EXP const social = async (p) => { c('social', p.platform); return {}; };
EXP const reputation = async (s, site) => { c('reputation', site); return {}; };
EXP const ads = async (s, lib) => { c('ads', lib); return {}; };
EXP const indexCoverage = async () => { c('index'); return { type: 'index' }; };`,
};
const PROFILE = { id: 'f', name: 'Fixture Co', domain: 'fixture.test', business: { name: 'Fixture Co' }, services: ['alpha', 'beta', 'gamma'], serviceAreas: [{ city: 'A', state: 'CA', lat: 1, lng: 2 }, { city: 'B', state: 'CA', lat: 1, lng: 3 }], competitors: ['rival.test'], social: [{ platform: 'instagram' }, { platform: 'youtube' }], directories: [{ name: 'dir', url: 'https://dir.test/{city}' }] };
async function collected(opts, env = null, profile = PROFILE) {
  const top = path.join(TMP, 'c' + (seq++)), t = path.join(top, 'collector', 'src');
  for (const f of ['stage-guard.mjs', 'browser-channel.mjs']) copyIf(SRC, t, f);   // UNIFY G1 (B6, leaf b866fdf4): collect.mjs imports stage-guard.mjs, which imports browser-channel.mjs
  for (const f of ['collect.mjs', 'families.mjs', 'profile.mjs', 'pool.mjs', 'stage2.mjs', 'discover.mjs', 'index-tier.mjs', 'rival-reads.mjs']) put(path.join(t, f), fs.readFileSync(path.join(SRC, f), 'utf8'));
  copyIf(SRC, t, 'client-plan.mjs');
  for (const f of ['exits.mjs', 'errors.mjs', 'keep-pages.mjs', 'pin.mjs']) copyIf(SRC, t, f);   // collect.mjs imports laneCap (ENGINE-F21) and the page keeper (PAGE-KEEP); the keeper and stage 2 import the pinned-query check (COLLECT-PIN)
  put(path.join(top, 'scripts', 'lib-pace.mjs'), fs.readFileSync(path.join(SRC, '..', '..', 'scripts', 'lib-pace.mjs'), 'utf8'));   // stage 2's exit rest (ENGINE-F4-REST), imported by collect.mjs
  put(path.join(top, 'scripts', 'lib-reach-engine.mjs'), fs.readFileSync(path.join(SRC, '..', '..', 'scripts', 'lib-reach-engine.mjs'), 'utf8'));   // mapsList.mjs (B2B) imports the reach engine
  placeRules(path.join(top, 'scripts'));
  copyIf(SRC, t, 'reading.mjs');
  for (const [f, text] of Object.entries(STUBS)) put(path.join(t, f), text.replace(/\bEXP /g, 'export '));
  const { collect } = await import(pathToFileURL(path.join(t, 'collect.mjs')).href);
  globalThis.__calls = [];
  const was = process.env.OMNIFRAME_COLLECT_ONLY;
  if (env) process.env.OMNIFRAME_COLLECT_ONLY = env; else delete process.env.OMNIFRAME_COLLECT_ONLY;
  const seedsOverride = profile.services.flatMap((svc) => profile['service' + 'Areas'].map((c) => ({ query: svc + ' ' + c.city + ' ' + c.state, service: svc, city: c.city, state: c.state, lat: c.lat, lng: c.lng, canonical: c.city + ',' + (c.stateName || c.state) + ',United States' })));   // PB2F: the seeds a services x places walk gave before the phrase sheet; no run folder here
  try { await collect(profile, { pewpDir: 'unused', mapsMax: 21, minGapMs: 0, seedsOverride, ...opts }); }
  finally { if (was === undefined) delete process.env.OMNIFRAME_COLLECT_ONLY; else process.env.OMNIFRAME_COLLECT_ONLY = was; }
  return globalThis.__calls;
}
const kinds = (calls) => [...new Set(calls.map((x) => { const p = x.split(':'); return p[0] === 'browser' ? 'browser:' + p[1] : p[0]; }))].sort();


// ---------------------------------------------------------------- mutants: each seeded fault is applied to a copy of the sources and must turn its case red
const MUTANTS = [
  [1, 'an unknown family is not refused', 'scripts/capture-collect.mjs', 'if (!Object.hasOwn(FAMILIES, only)) usage(', 'if (false) usage('],
  [2, 'a no-lane row gets a lane', 'collector/src/families.mjs', "  index: { row: 'index',", "  bing: { row: 'bing', lanes: ['index'], entries: [AMRIT], captures: ['captures/index'], unit: 'x', floor: () => 1, target: seedCap },\n  index: { row: 'index',"],
  [3, 'maps runs the full collect', 'collector/src/families.mjs', "entries: ['collect-maps.mjs']", 'entries: [AMRIT]'],
  [3, 'the lane is not handed to the child', 'scripts/capture-collect.mjs', 'OMNIFRAME_COLLECT_ONLY: fam.row', "OMNIFRAME_COLLECT_ONLY: ''"],
  [4, 'demand runs trends', 'collector/src/families.mjs', "lanes: ['autocomplete', 'serp']", "lanes: ['autocomplete', 'serp', 'trends']"],
  [5, 'the maps floor drops the grid', 'collector/src/families.mjs', 'count(p.cities) + 3 * 3', 'count(p.cities)'],
  [6, 'a cap takes the first seeds only', 'collector/src/collect.mjs', 'if (only) seeds = spreadByService(seeds);', ''],
  [7, 'the reputation lane leaks into every family', 'collector/src/rival-reads.mjs', "if (on('reputation'))", 'if (true)'],
  [7, 'the index lane leaks into every family', 'collector/src/collect.mjs', "const idx = on('index') ?", 'const idx = true ?'],
  [8, 'a family drifts from its contract row', 'collector/src/families.mjs', "  trends: { row: 'trends',", "  trend: { row: 'trends',"],
  [8, 'a floor drifts from the contract threshold', 'collector/src/families.mjs', 'floor: () => 6, target: seedCap, gap: \'the floor is 6 subjects', 'floor: () => 5, target: seedCap, gap: \'the floor is 6 subjects'],
  [8, 'a browser family is left off the machine lock', 'pipeline.json', /(?<="id": "collect-trends",[\s\S]{0,900}?)"heavy": true/, '"heavy": false'],
  [9, 'a run that read nothing is green', 'scripts/capture-collect.mjs', 'if (!read) return blockedLine(', 'if (false) return blockedLine('],
  [9, 'a crashed collector is called blocked', 'scripts/capture-collect.mjs', 'if (failed) return failed;', ''],
  [10, 'a missing input is left for the collector to die on', 'scripts/capture-collect.mjs', 'if (gone.length) return blockedLine(', 'if (false) return blockedLine('],
  [11, 'a full audit-live starts the on-demand steps', 'scripts/start.mjs', '!s.manifest?.onDemand || s.name', 'true || s.name'],
  [12, '--stage cannot reach an on-demand step', 'scripts/start.mjs', '!s.manifest?.onDemand || s.name === val("--stage")', '!s.manifest?.onDemand'],
  [13, 'a full step may wait for an on-demand one', 'scripts/lib-pipeline.mjs', 'else if (s.onDemand !== true && ', 'else if (false && '],
  [13, 'a station owes an on-demand step', 'scripts/lib-stations.mjs', ' && !x.onDemand)', ')'],
  [13, 'the board count owes an on-demand step', 'scripts/lib-board.mjs', '.filter((s) => !s.onDemand), N', ', N'],
  [7, 'the directories lane leaks into every family', 'collector/src/collect.mjs', "(on('directories') ? plan.directory : [])", 'plan.directory'],
  [21, 'the collector gives a business with no city a maps grid', 'collector/src/collect.mjs', 'pewpDir && plan.maps && on', 'pewpDir && on'],
  [21, 'the family filter is lost on the national search plan', 'collector/src/collect.mjs', 'plan.search.filter(j => on(j.type))', 'plan.search'],
  [21, 'the adapter runs the maps grid for a national business', 'scripts/capture-collect.mjs', "if (noCity && fam.row === 'maps')", 'if (false)'],
  [21, 'the city directory read runs for a national business', 'scripts/capture-collect.mjs', "fam.entries.filter((e) => !((noCity || dirOff) && e === 'collect-directories.mjs'))", 'fam.entries.filter((e) => true)'],
  [9, 'a part read is a plain success', 'scripts/capture-collect.mjs', "if (why.length) console.log('PARTIAL: ", "if (false) console.log('PARTIAL: "],
  [14, 'a blocked try replaces a good reading', 'collector/src/reading.mjs', 'if (!old || unread(old) || !un(row))', 'if (true)'],
  [14, 'the kept reading counts as read now', 'scripts/capture-collect.mjs', 'tried?.triedAt >= started ?', 'false ?'],
  [14, 'a hand-read directory row is dropped', 'collector/src/reading.mjs', ', ...old.filter((o) => !rows.some((r) => r.directory === o.directory))', ''],
  [15, 'a walled trends read leaves no row', 'collector/src/collect.mjs', " ?? { service: t.service, blocked: 'no region rows read (walled)' }", ''],
  [15, 'a walled search leaves no row', 'collector/src/collect-to-captures.mjs', "filter(b => b.type === 'serp').forEach", "filter(b => b.type === 'serp' && b.serp).forEach"],
  [15, 'the gate cannot see a not-read row', 'collector/src/reading.mjs', '? { ...row, blocked: why } : row', '? row : row'],
  [15, 'the importer reads a blocked search as a result', 'scripts/research-serp-import.mjs', 'if (cap.robotCheck || cap.blocked)', 'if (cap.robotCheck)'],
  [16, 'an empty maps list is a reading', 'collector/src/reading.mjs', ", ['pack', 'no place read in the results list']", ''],
  [16, 'the writer saves an empty list as a reading', 'collector/src/collect-to-captures.mjs', "(m.pack || []).length ? null : 'no place read in the results list'", 'null'],
  [16, 'an old empty pack counts as not in the pack', 'scripts/local-grid.mjs', 'if (!c.pack.length) {', 'if (false) {'],
  [17, '--target is silently ignored', 'scripts/capture-collect.mjs', 'if (rest.length && FAMILIES[only].fixed)', 'if (false)'],
  [17, 'a fixed set is announced as a number', 'scripts/capture-collect.mjs', 'asking \' + (fam.fixed || ', 'asking \' + ('],
  [18, '--adopt reaches an on-demand step without --stage', 'scripts/start.mjs', 'const byName = new Map(SEQ.map(', 'const byName = new Map(ALL.map('],
  [19, 'a failed evaluate is called a robot check', 'collector/src/sources-extra.mjs', "...(ex ? { robotCheck: true, blocked: 'robot check' } : { blocked: 'page not read' })", "robotCheck: true, blocked: 'robot check'"],
  [19, 'the page title is not recorded', 'collector/src/collect-to-captures.mjs', 'title: m.title ?? null, ', ''],
  [20, 'an old file counts as this run', 'scripts/capture-collect.mjs', 'if (before.get(f) === at) continue;', ''],
  [20, 'a child that stopped blocked is green', 'scripts/capture-collect.mjs', 'if (blockedChild) return blockedLine(', 'if (false) return blockedLine('],
  [20, 'a not-listed row is a reading', 'collector/src/reading.mjs', "if (row.listed === false) return", 'if (false) return'],
  [20, 'a BLOCKED directory row is a reading', 'collector/src/reading.mjs', "if (row.status === 'BLOCKED') return", 'if (false) return'],
  [20, 'an empty results page is a reading', 'collector/src/reading.mjs', "['organic', 'an empty results page'], ", ''],
  [20, 'linkedin and facebook are sized', 'scripts/capture-collect.mjs', ".filter((u) => !/linkedin|facebook/i.test(u))", ''],
  [20, 'the social lane is uncapped', 'collector/src/collect.mjs', "(on('social') ? capped(socialList) : [])", "(on('social') ? socialList : [])"],
  [22,"the collect skip is not applied", "collector/src/collect.mjs", " && !skipped.has(lane);", ";"],
  [22,"the skip env is not handed to the child", "scripts/capture-collect.mjs", "OMNIFRAME_COLLECT_SKIP: skipLane }", "OMNIFRAME_COLLECT_SKIP: '' }"],
  [22,"the index half asks the maps part", "scripts/capture-collect.mjs", "halvesOf(path.resolve(pewp), ['index', 'maps', 'listing'])", "halvesOf(path.resolve(pewp), ['maps', 'maps', 'listing'])"],
  [22,"the index statement is not recorded", "scripts/capture-collect.mjs", "  recordHalves(path.resolve(pewp), hi);\n", "\n"],
  [22,"a blocked index half never ends the run", "scripts/capture-collect.mjs", "if (hi.halves.index.blocked || hi.halves.listing.blocked) halfBlocked", "if (hi.halves.listing.blocked) halfBlocked"],
  [22,"the skip is handed when the index is on", "scripts/capture-collect.mjs", "else if (!hi.halves.index.on) skipLane = 'index';", "else skipLane = 'index';"],
  [22,"an unknown lane in the skip env does not throw", "collector/src/collect.mjs", "throw new Error('not a collector lane: ' + k)", "void k"],
  [23, 'the collector gets no data pool of the run', 'scripts/capture-collect.mjs', "DATA_POOL: path.join(path.dirname(path.resolve(pewp)), 'datapool'), ", ''],
  [23, 'the family child gets no pool', 'scripts/capture-collect.mjs', 'collectorEnv({ OMNIFRAME_COLLECT_ONLY: fam.row })', '{ ...process.env, OMNIFRAME_COLLECT_ONLY: fam.row }'],
  [24, 'profiles stay in the collector folder', 'collector/src/profiles.mjs', 'const ROOT = process.env.OMNIKOM_COLLECTOR_PROFILES || ', "const ROOT = path.join(process.env.READER_HOME || process.cwd(), '.profiles') || "],
  [24, 'profiles are not seeded', 'collector/src/profiles.mjs', '  seedProfile(dir);', '  void dir;'],
  [25, 'READER_HOME is not read for the profile root', 'collector/src/profiles.mjs', "(process.env.READER_HOME ? path.join(process.env.READER_HOME, '.profiles') : ", '(false ? 0 : '],
  [25, 'the profile root falls back to the working folder', 'collector/src/profiles.mjs', "path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'omnikom-collector-profiles'));", "path.join(process.cwd(), '.profiles'));"],
];
function runMutants() {
  let caught = 0;
  const at = process.argv.indexOf('--only'), list = at > 0 ? MUTANTS.filter((m) => m[1] === process.argv[at + 1]) : MUTANTS;
  for (const [n, name, file, from, to] of list) {
    const root = path.join(TMP, 'm' + (seq++));
    for (const d of ['collector/src']) for (const f of fs.readdirSync(path.join(SKILL, d))) if (f.endsWith('.mjs')) put(path.join(root, d, f), fs.readFileSync(path.join(SKILL, d, f), 'utf8'));
    fs.cpSync(path.join(SKILL, 'scripts'), path.join(root, 'scripts'), { recursive: true });
    put(path.join(root, 'pipeline.json'), fs.readFileSync(path.join(SKILL, 'pipeline.json'), 'utf8'));
    const src = fs.readFileSync(path.join(root, file), 'utf8');
    if (src.split(from).length !== 2) { console.log('FAIL mutant "' + name + '": the patch target is not there exactly once in ' + file); continue; }
    fs.writeFileSync(path.join(root, file), src.replace(from, () => to));
    const env = { ...process.env, GATHER_FILTER_ROOT: root }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test-reporter=tap', '--test-name-pattern=^' + n + ' ', fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 120000 });
    const red = r.status !== 0 && new RegExp('^not ok \\d+ - ' + n + ' ', 'm').test(r.stdout || '');
    if (red) caught++;
    console.log((red ? 'PASS' : 'FAIL') + ' mutant "' + name + '" turns case ' + n + (red ? ' red' : ' : NOT RED'));
  }
  console.log('mutants: ' + caught + '/' + list.length + ' red for the named case');
  process.exitCode = list.length && caught === list.length ? 0 : 1;
}

// --targets-only (mutant-targets.mjs, the landing-time check, 2026-12-10): count each row's "from" in its file, as runMutants does; starts no case and no mutant
function targetsOnly() {
  let missing = 0;
  for (const [, name, file, from] of MUTANTS) {
    let src = ''; try { src = fs.readFileSync(path.join(SKILL, file), 'utf8'); } catch { /* counted as 0 times */ }
    const n = from instanceof RegExp ? (src.match(new RegExp(from.source, from.flags.replace('g', '') + 'g')) || []).length : src.split(from).length - 1;
    if (n !== 1) { missing++; console.log('MUTANT TARGET MISSING: ' + name + ' (' + path.basename(process.argv[1]) + '): ' + file + ' found ' + n + ' times'); }
  }
  console.log('TARGETS-ONLY ' + path.basename(process.argv[1]) + ': ' + MUTANTS.length + ' mutants, ' + missing + ' missing');
  process.exitCode = missing ? 1 : 0;
}

function cases() {
// B-WIRE guard of the same adapter (capture-collect.test.mjs): its name does not fit ci-tests.json (test-<name>.mjs), so CI runs it from here
if (!process.env.GATHER_FILTER_ROOT) import('./capture-collect.test.mjs');

test('1 only-unknown-exit2: --only <not-a-row> is usage, nothing starts', () => {
  const r = run(['--only', 'nonsense']);
  assert.equal(r.status, 2, r.out);
  assert.match(r.out, /not a collector family: nonsense/);
  assert.equal(r.calls.length, 0);
  assert.equal(run(['--only']).status, 2);
  assert.equal(run(['--only', 'maps', '--target', 'lots']).status, 2);
});

test('2 only-no-lane-row-exit2: a contract row with no collector lane is refused by name', () => {
  for (const id of ['bing', 'ai', 'competitors', 'speed', 'authority', 'site-phrases']) {
    const r = run(['--only', id]);
    assert.equal(r.status, 2, id + ': ' + r.out);
    assert.match(r.out, new RegExp('not a collector family: ' + id));
    assert.equal(r.calls.length, 0, id);
  }
});

test('3 only-maps-dispatch: --only maps runs the maps entry alone; the positional and flag forms still work', () => {
  const r = run(['--only', 'maps'], { rows: rowsFor('maps') });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.calls.map((c) => [c.entry, c.only]), [['collect-maps.mjs', 'maps']]);
  const rev = run(['--only', 'reviews'], { rows: [{ entry: 'collect-directories.mjs', file: 'captures/local/citations.json', row: [{ status: 'listed' }] }] });
  assert.deepEqual(rev.calls.map((c) => [c.entry, c.only]), [['collect-amrit.mjs', 'reviews'], ['collect-directories.mjs', 'reviews']], rev.out);
  assert.equal(rev.status, 0, rev.out);
  // the old forms read OMNIFRAME_COLLECTOR_HOME as before, so run them against the temp tree's own collector
  for (const [args, entry, rest] of [[['A,B', '0', '200', 'us'], 'collect-amrit.mjs', ['A,B', '0', '200', 'us']], [['--maps-only', '7', 'us'], 'collect-maps.mjs', ['7', 'us']], [['--directories-only'], 'collect-directories.mjs', null]]) {
    const w = tree();
    const o = spawnSync(process.execPath, [path.join(w.t, 'scripts', 'capture-collect.mjs'), w.pewp, ...args], { encoding: 'utf8', timeout: 30000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: path.join(w.t, 'collector'), STUB_LOG: w.log, STUB_ROWS: '[]', STUB_EXIT: '0' } });
    assert.equal(o.status, 0, o.stderr);
    const c = JSON.parse(fs.readFileSync(w.log, 'utf8').trim());
    assert.equal(c.entry, entry); assert.equal(c.only, null);
    if (rest) assert.deepEqual(c.argv.slice(1), rest);
  }
});

test('4 only-demand-excludes-trends: demand runs its own seams and never the trends lane', async () => {
  const r = run(['--only', 'demand'], { rows: rowsFor('demand') });
  assert.deepEqual(r.calls.map((c) => [c.entry, c.only]), [['collect-amrit.mjs', 'demand']], r.out);
  const k = kinds(await collected({ only: 'demand' }));
  assert.deepEqual(k, ['autocomplete', 'bing-autocomplete', 'browser:serp']);
});

test('5 floor-sizing-no-target: the cap comes from the contract floor', async () => {
  const r = run(['--only', 'maps'], { rows: rowsFor('maps') });
  assert.equal(r.calls[0]?.argv[1], String(3 * 4 + 9), r.out);        // services x cities + the 3x3 grid
  const d = run(['--only', 'demand'], { rows: rowsFor('demand') });
  assert.equal(d.calls[0]?.argv[2], '15', d.out);                     // 150 distinct at 10 suggestions a seed
  const s = run(['--only', 'serp'], { rows: rowsFor('serp') });
  assert.equal(s.calls[0]?.argv[2], '12', s.out);                     // 3 services x 4 cities, under the 20 per run
  const { FAMILIES } = await import(pathToFileURL(path.join(SRC, 'families.mjs')).href);
  assert.equal(FAMILIES.serp?.floor({ services: Array(9).fill('s'), cities: Array(9).fill('c') }), 20);
  assert.equal(FAMILIES.demand?.floor({ services: Array(22).fill('s'), cities: [] }), 22);   // at least one seed per service
});

test('6 target-override-unit: --target n reaches the child as the cap of the family unit', async () => {
  const m = run(['--only', 'maps', '--target', '7'], { rows: rowsFor('maps') });
  assert.equal(m.calls[0]?.argv[1], '7', m.out);
  const s = run(['--only', 'serp', '--target', '5'], { rows: rowsFor('serp') });
  assert.deepEqual(s.calls[0]?.argv.slice(1, 4), ['A,B', '5', '200'], s.out);   // seedLimit, not mapsMax
  // ... and the cap is spread over the services, so a small cap still asks for every one
  const c = await collected({ only: 'serp', seedLimit: 3 });
  assert.deepEqual(c.map((x) => x.split(':')[2]).sort(), ['alpha', 'beta', 'gamma']);
  assert.deepEqual((await collected({ only: 'trends', seedLimit: 0 })).sort(), ['trends:alpha', 'trends:beta', 'trends:gamma']);   // every approved service, not the batch's first two
});

test('7 stub-lane-isolation: only the family lanes start; every other lane stub records 0 calls', async () => {
  const all = ['ads', 'autocomplete', 'bing-autocomplete', 'browser:bing-serp', 'browser:directory', 'browser:serp', 'competitors', 'entities', 'index', 'maps', 'reputation', 'social', 'trends'];
  assert.deepEqual(kinds(await collected({})), all, 'control: the full batch reaches every stub');
  const want = { maps: ['maps'], demand: ['autocomplete', 'bing-autocomplete', 'browser:serp'], serp: ['browser:serp'], reviews: ['browser:directory', 'reputation'], trends: ['trends'], social: ['social'], ads: ['ads'], index: ['index'] };
  for (const [f, k] of Object.entries(want)) assert.deepEqual(kinds(await collected({ only: f })), k, f);
  assert.deepEqual(await collected({}, 'maps'), ['maps:21'], 'the adapter selects the lane through OMNIFRAME_COLLECT_ONLY');
  await assert.rejects(() => collected({ only: 'bing' }), /not a collector family: bing/);
});

test('8 cross-check-one-list: the family map, the contract and the pipeline steps are one list', async () => {
  const { FAMILIES } = await import(pathToFileURL(path.join(SRC, 'families.mjs')).href);
  const rows = json(path.join(ROOT, 'scripts', 'client-board-contract.json')).rows;
  const steps = json(path.join(ROOT, 'pipeline.json')).steps;
  const collector = new Set(steps.filter((s) => s.script === 'scripts/capture-collect.mjs').map((s) => s.id));
  const ids = new Set(rows.map((r) => r.id));
  for (const [k, f] of Object.entries(FAMILIES)) { assert.ok(ids.has(k), k + ' is not a contract row'); assert.equal(f.row, k); }
  for (const r of rows) if (r.fixedBy.some((s) => collector.has(s))) assert.ok(FAMILIES[r.id], 'contract row ' + r.id + ' is fixed by a collector step and has no family');
  assert.deepEqual(Object.keys(FAMILIES).sort(), LANE_FAMILIES);
  assert.equal(rows.length, 14);
  assert.deepEqual(steps.filter((s) => s.onDemand).map((s) => s.id).sort(), LANE_FAMILIES.map((k) => 'collect-' + k), 'only the family steps are on demand');
  // the amounts are the contract's own thresholds: a floor changed there and not here goes red
  const th = (id) => rows.find((r) => r.id === id).thresholds;
  assert.equal(FAMILIES.demand.floor({ services: [] }), Math.ceil(th('demand').distinct / th('demand').perService));
  assert.equal(FAMILIES.reviews.floor({}), th('reviews').subjects);
  assert.equal(FAMILIES.ads.floor({}), th('ads').others + 1);
  for (const k of LANE_FAMILIES) {
    const s = steps.find((x) => x.id === 'collect-' + k);
    assert.ok(s, 'no pipeline step collect-' + k);
    assert.deepEqual([s.script, s.args, s.partialSettles, s.timeoutMinutes, s.kind], ['scripts/capture-collect.mjs', ['{pewp}', '--only', k], true, 30, 'time-sensitive'], k);
    // every family but index starts a headless browser, so only index stays off the machine lock
    assert.equal(s.heavy, k !== 'index', k + ' heavy');
    assert.equal(s.onDemand, true, k + ' onDemand');
    // every capture-collect.mjs step is declared headless (test-capture-collector-contract.mjs holds that rule), index too
    assert.equal(s.needsBrowser, 'headless', k + ' needsBrowser');
  }
});

test('9 exit-contract-blocked: a blocked lane exits 3, says why on the last line, and keeps its blocked rows', () => {
  const blocked = [{ entry: 'collect-amrit.mjs', file: 'captures/social/instagram-x.json', row: { platform: 'instagram', blocked: 'login wall' } }];
  const r = run(['--only', 'social'], { rows: blocked });
  assert.equal(r.status, 3, r.out);
  assert.match(r.last, /^BLOCKED: .*social.*login wall.* \| unblocks: .+/, r.out);
  assert.equal(json(path.join(r.pewp, 'captures', 'social', 'instagram-x.json')).blocked, 'login wall');
  const walled = run(['--only', 'maps'], { rows: [{ entry: 'collect-maps.mjs', file: 'captures/local/grid/a__b__center.json', row: { robotCheck: true } }] });
  assert.equal(walled.status, 3, walled.out);
  assert.match(walled.last, /^BLOCKED: .+ \| unblocks: .+/);
  const nothing = run(['--only', 'trends']);
  assert.equal(nothing.status, 3, 'no row written is never a green: ' + nothing.out);
  const child3 = run(['--only', 'maps'], { exit: 3 });
  assert.equal(child3.status, 3, child3.out);
  assert.match(child3.last, /^BLOCKED: .+ \| unblocks: .+/);
  assert.equal(run(['--only', 'maps'], { exit: 1, rows: rowsFor('maps') }).status, 1, 'a crashed collector is a failure, not a block');
  const part = run(['--only', 'social'], { rows: [...blocked, { entry: 'collect-amrit.mjs', file: 'captures/social/youtube-y.json', row: { platform: 'youtube', followers: 4 } }] });
  assert.equal(part.status, 0, part.out);
  assert.match(part.out, /1 read, 1 blocked/);
  assert.match(part.last, /^PARTIAL: social: 1 read, 1 .*login wall/, part.out);
  assert.doesNotMatch(run(['--only', 'maps'], { rows: rowsFor('maps') }).out, /PARTIAL/, 'a whole read is not partial');
});
// the REAL collector entries with their seams stubbed: what they do on a missing input is theirs, not a stub's
test('10 missing-input-blocked: with the collector deps installed a missing input exits 3 with the BLOCKED line; usage stays 2', () => {
  const real = (w) => {
    for (const e of ['collect-amrit.mjs', 'collect-maps.mjs']) put(path.join(w.t, 'collector', 'src', e), fs.readFileSync(path.join(SRC, e), 'utf8'));
    for (const [f, text] of Object.entries({ 'collect.mjs': 'EXP const collect = async () => ({});', 'collect-to-captures.mjs': 'EXP const snapshotToCaptures = () => []; EXP const writeMapsCaptures = () => [];', 'profile.mjs': 'EXP const stateFull = (s) => s;',
      'sources-extra.mjs': "EXP const mapsGrid = async () => ({ note: 'no grid plan', maps: [] });", 'net.mjs': 'EXP const ensureExits = async (e) => ({ live: e, dead: [] }); EXP const ensureBridge = async () => {}; EXP const stopBridge = () => {};' })) put(path.join(w.t, 'collector', 'src', f), text.replace(/\bEXP /g, 'export '));
  };
  for (const [family, gone, drop] of [['demand', 'research/capture-requests.json', ['research/capture-requests.json']], ['serp', 'business.json', ['business.json']], ['maps', 'captures/local/grid/requests.json', ['captures/local/grid/requests.json']], ['reviews', 'business.json', ['business.json', 'approved/business.json']]]) {
    const r = run(['--only', family], { before: (w) => { real(w); for (const f of drop) fs.rmSync(path.join(w.pewp, f)); } });
    assert.equal(r.status, 3, family + ': ' + r.out);
    assert.match(r.last, new RegExp('^BLOCKED: .*missing input.*' + gone.replace(/[./]/g, '.') + '.* \\| unblocks: .+'), family + ': ' + r.out);
  }
  assert.equal(run(['--only', 'demand', '--target', 'many'], { before: (w) => fs.rmSync(path.join(w.pewp, 'business.json')) }).status, 2, 'a usage error stays 2');
});

// the real start.mjs (and the engine beside it) on a two-step manifest, its steps stubbed
function audit() {
  const t = path.join(TMP, 's' + (seq++)), scripts = path.join(t, 'skill', 'scripts'), stubs = path.join(t, 'stubs'), cwd = path.join(t, 'cwd'), log = path.join(t, 'calls.log');
  fs.cpSync(path.join(SKILL, 'scripts'), scripts, { recursive: true });
  for (const f of ['start.mjs', 'lib-pipeline.mjs']) fs.copyFileSync(path.join(ROOT, 'scripts', f), path.join(scripts, f));
  put(path.join(t, 'skill', 'schemas', 'engine-parts.json'), fs.readFileSync([ROOT, SKILL].map((d) => path.join(d, 'schemas', 'engine-parts.json')).find((f) => fs.existsSync(f)), 'utf8'));   // lib-position.mjs reads schemas/ beside scripts/
  const stub = "import fs from 'node:fs'; import path from 'node:path';\nfs.appendFileSync(process.env.STUB_LOG, path.basename(process.argv[1]) + '\\n'); fs.mkdirSync(path.dirname(process.argv[2]), { recursive: true }); fs.writeFileSync(process.argv[2], '{\"ok\":1}');\n";
  for (const f of ['doctor.mjs', 'capture-collect.mjs']) put(path.join(stubs, f), stub);
  fs.mkdirSync(cwd, { recursive: true });
  const pl = path.join(t, 'pipeline.json');
  put(pl, JSON.stringify({ version: 1, name: 'f', what: 'f', conventions: {}, vars: {}, steps: [step('base', 'scripts/doctor.mjs'), step('collect-maps', 'scripts/capture-collect.mjs', { dependsOn: ['base'], onDemand: true })] }));
  const go = (extra = []) => {
    fs.rmSync(log, { force: true });
    const r = spawnSync(process.execPath, [path.join(scripts, 'start.mjs'), 'audit-live', 'https://fixture.test', '--stage-scripts', stubs, '--pipeline', pl, '--today', '2026-10-23', ...extra], { cwd, encoding: 'utf8', timeout: 60000, env: { ...process.env, STUB_LOG: log } });
    return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [] };
  };
  return { go };
}
const step = (id, script, over = {}) => ({ id, module: 'm', what: id, script, args: ['{pewp}/' + id + '.json'], inputs: [], outputs: ['{pewp}/' + id + '.json'], dependsOn: [], needsBrowser: 'none', needsAi: false, needsPerson: false, needsKeys: [], heavy: false, hits: 'none', pace: null, timeoutMinutes: 1, evidence: ['{pewp}/' + id + '.json'], kind: 'derived', maxAgeDays: null, ...over });

test('11 full-audit-live-never-starts-on-demand: not run, not listed, not waited for, and the run reaches all done', () => {
  const a = audit();
  const plan = a.go();
  assert.ok(!/ collect-maps /.test(plan.out), 'the plan of a full run lists it: ' + plan.out);
  const full = a.go(['--go', '--yes']);
  assert.equal(full.status, 0, full.out);
  assert.deepEqual(full.calls, ['doctor.mjs'], full.out);
  assert.match(full.out, /ALL STAGES DONE/);
});

test('12 stage-starts-on-demand: --stage collect-maps runs it, and a later full run still does not', () => {
  const a = audit();
  a.go(['--go', '--yes']);
  assert.match(a.go(['--stage', 'collect-maps']).out, / collect-maps /, 'a named step is in the plan of its own run');
  const named = a.go(['--go', '--stage', 'collect-maps']);
  assert.equal(named.status, 0, named.out);
  assert.deepEqual(named.calls, ['capture-collect.mjs'], named.out);
  const again = a.go(['--go', '--fresh']);
  assert.deepEqual(again.calls, ['doctor.mjs'], again.out);
});

test('13 on-demand-is-never-owed: the manifest rules, the stations and the board count leave it out', async () => {
  const lib = (f) => import(pathToFileURL(path.join(ROOT, 'scripts', f)).href);
  const { validateManifest } = await lib('lib-pipeline.mjs');
  const says = (steps) => validateManifest({ version: 1, name: 'f', what: 'f', conventions: {}, vars: {}, steps }, { scriptExists: () => true }).problems.map((p) => p.rule + ' ' + p.step);
  const base = step('base', 'scripts/doctor.mjs'), lazy = step('lazy', 'scripts/doctor.mjs', { onDemand: true, dependsOn: ['base'] });
  assert.deepEqual(says([base, lazy]), []);
  assert.deepEqual(says([base, { ...lazy, onDemand: 'yes' }]), ['type lazy']);
  assert.deepEqual(says([base, lazy, step('after', 'scripts/doctor.mjs', { dependsOn: ['lazy'] })]), ['on-demand after']);
  const { stationsOf } = await lib('lib-stations.mjs');
  assert.deepEqual(stationsOf({ stations: [{ id: 'x', what: 'x' }], steps: [{ ...base, station: 'x' }, { ...lazy, station: 'x' }] })[0].steps, ['base']);
  const { stepsRun } = await lib('lib-board.mjs');
  const pewp = path.join(TMP, 'b' + (seq++));
  put(path.join(pewp, 'seo-run.json'), JSON.stringify({ version: 1, steps: [{ id: 'base', state: 'RUN' }, { id: 'lazy', state: 'RUN' }] }));
  assert.equal(stepsRun(pewp, { steps: [base, lazy] }).text, 'steps run: 1 of 1');
});

// ---- fix 2: one rule per case
// the real writers and entries, copied from ROOT into a temp tree; stub seams only where a page would be read
function writers(stubs = {}) {
  const t = path.join(TMP, 'w' + (seq++)), src = path.join(t, 'collector', 'src');
  placeRules(path.join(t, 'scripts'));
  for (const f of ['lib-reach-engine.mjs', 'lib-google-typed.mjs']) put(path.join(t, 'scripts', f), fs.readFileSync(path.join(SRC, '..', '..', 'scripts', f), 'utf8'));   // mapsList.mjs (B2B) imports the reach engine
  for (const f of ['reading.mjs', 'collect-to-captures.mjs', 'collect-directories.mjs', 'sources-extra.mjs', 'mapsList.mjs', 'rival-reads.mjs', 'sitemap-read.mjs']) copyIf(SRC, src, f);
  for (const [f, text] of Object.entries(stubs)) put(path.join(src, f), text.replace(/\bEXP /g, 'export '));
  return { t, src, load: (f) => import(pathToFileURL(path.join(src, f)).href) };
}
const AT = Date.parse('2026-12-03T10:00:00Z');
const mapsRow = (over = {}) => ({ id: 'a__b__center', query: 'a', city: 'b', location: 'b', viewport: { lat: 1, lng: 2, zoom: 14 }, device: 'desktop', language: 'en', point: { id: 'center', lat: 1, lng: 2 }, pack: [{ position: 1, name: 'Rival' }], at: AT, ...over });
const snapMaps = (...maps) => ({ at: new Date(AT).toISOString(), data: { maps } });
const GRID = 'captures/local/grid/a__b__center.json';

test('14 a-blocked-try-never-replaces-a-reading: the earlier reading stays, dated, with the try beside it', async () => {
  const w = writers(), pewp = path.join(w.t, 'pewp'), f = path.join(pewp, GRID);
  const { writeMapsCaptures } = await w.load('collect-to-captures.mjs');
  writeMapsCaptures(snapMaps(mapsRow()), pewp);
  const first = json(f);
  writeMapsCaptures(snapMaps(mapsRow({ pack: undefined, robotCheck: true, at: AT + 1000 })), pewp);
  writeMapsCaptures(snapMaps(mapsRow({ pack: [], at: AT + 2000 })), pewp);
  const kept = json(f);
  assert.deepEqual([kept.pack, kept.capturedAt, kept.robotCheck, kept.blocked], [first.pack, first.capturedAt, undefined, undefined]);
  assert.deepEqual(kept.blockedTries?.map((x) => [!!x.blocked, x.capturedAt]), [[true, new Date(AT + 1000).toISOString()], [true, new Date(AT + 2000).toISOString()]]);
  writeMapsCaptures(snapMaps(mapsRow({ pack: [{ position: 1, name: 'New' }], at: AT + 3000 })), pewp);
  assert.deepEqual([json(f).pack[0].name, json(f).blockedTries], ['New', undefined], 'a new reading replaces');
  // citations: one row per directory, a hand-read row of a directory not asked stays
  const c = writers({ 'sources-extra.mjs': "EXP const directories = async () => [{ directory: 'yelp.com', status: 'BLOCKED', reason: 'walled' }, { directory: 'bbb.org', status: 'BLOCKED', reason: 'walled' }];" });
  const cp = path.join(c.t, 'pewp'), cf = path.join(cp, 'captures', 'local', 'citations.json');
  put(cf, JSON.stringify([{ directory: 'yelp.com', status: 'listed', url: 'https://yelp.com/x' }, { directory: 'hand.test', name: 'Fixture Co' }]));
  const r = spawnSync(process.execPath, [path.join(c.src, 'collect-directories.mjs'), cp, 'Fixture Co', 'A', '["yelp.com","bbb.org"]'], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const rows = Object.fromEntries(json(cf).map((x) => [x.directory, x]));
  assert.deepEqual([rows['yelp.com'].status, rows['yelp.com'].blockedTries?.[0].blocked], ['listed', 'walled']);
  assert.deepEqual([rows['bbb.org'].status, rows['bbb.org'].blocked], ['BLOCKED', 'walled'], 'the gate counts blocked, not the upper-case status');
  assert.equal(rows['hand.test']?.name, 'Fixture Co');
  // ... and the adapter calls such a run blocked or partial, never read
  const kids = (...maps) => (w) => {
    for (const e of ['collect-maps.mjs', 'collect-to-captures.mjs', 'rival-reads.mjs']) copyIf(SRC, path.join(w.t, 'collector', 'src'), e);
    put(path.join(w.t, 'collector', 'src', 'sources-extra.mjs'), 'export const mapsGrid = async () => (' + JSON.stringify({ maps }) + ');');
    put(path.join(w.t, 'collector', 'src', 'business-profile.mjs'), 'export const captureOwnProfile = async () => null;');   // the own-profile read is test-gbp-profile.mjs
    put(path.join(w.t, 'collector', 'src', 'net.mjs'), 'export const ensureExits = async (e) => ({ live: e, dead: [] }); export const ensureBridge = async () => {}; export const stopBridge = () => {};');
    put(path.join(w.pewp, GRID), JSON.stringify(first));
  };
  const walled = mapsRow({ pack: undefined, robotCheck: true, at: AT + 1000 });
  const all = run(['--only', 'maps'], { before: kids(walled) });
  assert.equal(all.status, 3, all.out);
  assert.match(all.last, /^BLOCKED: .*robot check.* \| unblocks: /, all.out);
  assert.deepEqual(json(path.join(all.pewp, GRID)).pack, first.pack);
  const some = run(['--only', 'maps'], { before: kids(walled, mapsRow({ id: 'c__d__center' })) });
  assert.equal(some.status, 0, some.out);
  assert.match(some.last, /^PARTIAL: maps: 1 read, 1 .*robot check/, some.out);
});

test('15 the-gate-sees-lost-and-blocked-rows: a walled read leaves a row that says blocked', async () => {
  await collected({ only: 'trends' });
  const lost = globalThis.__snap.data.trends;
  assert.deepEqual(lost.map((x) => [x.service, !!x.blocked]).sort(), [['alpha', true], ['beta', true], ['gamma', true]]);
  const w = writers(), pewp = path.join(w.t, 'pewp');
  const m = await w.load('collect-to-captures.mjs');
  m.writeTrendsCaptures({ at: new Date(AT).toISOString(), data: { trends: [{ service: 'alpha', blocked: 'no region rows read' }] } }, pewp);
  const serp = { at: new Date(AT).toISOString(), profile: { serviceAreas: [{ city: 'A', state: 'CA' }] }, data: { browser: [{ type: 'serp', query: 'alpha A', result: 'BLOCK', at: AT }] } };
  m.writeSerpCaptures(serp, pewp);
  m.writeMapsCaptures(snapMaps(mapsRow({ pack: undefined, robotCheck: true })), pewp);
  m.writeAutocompleteCaptures({ at: new Date(AT).toISOString(), seeds: [], profile: { serviceAreas: [{ city: 'A', state: 'CA' }] }, data: { autocomplete: [{ seed: 'alpha A CA', suggestions: [] }] } }, pewp);
  assert.equal(json(path.join(pewp, 'captures', 'trends', 'alpha.json')).blocked, 'no region rows read');
  assert.match(json(path.join(pewp, 'captures', 'serp', 'alpha-a.google.json')).blocked, /BLOCK/);
  const { blockedCount } = await import(pathToFileURL(path.join(SKILL, 'scripts', 'gather-gate.mjs')).href);
  assert.equal(blockedCount(pewp, ['captures/trends/', 'captures/serp/', 'captures/local/grid/', 'captures/autocomplete/']), 4);
  const imp = path.join(TMP, 'i' + (seq++));
  put(path.join(imp, 'site-checks', 'fixture.test', '.pewp', 'business.json'), JSON.stringify({ name: 'Fixture Co', domain: 'fixture.test', market: { country: 'US', language: 'en' } }));
  fs.cpSync(path.join(pewp, 'captures', 'serp'), path.join(imp, 'in'), { recursive: true });
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'research-serp-import.mjs'), 'https://fixture.test', '--dir', path.join(imp, 'in'), '--cwd', imp], { encoding: 'utf8', timeout: 30000 });
  assert.match((r.stdout || '') + (r.stderr || ''), /1 blocked|"blocked": ?1/, r.stdout + r.stderr);
});

test('16 an-empty-pack-is-not-a-reading: not read, never "not in the pack"', async () => {
  const w = writers(), pewp = path.join(w.t, 'pewp');
  const { writeMapsCaptures } = await w.load('collect-to-captures.mjs');
  writeMapsCaptures(snapMaps(mapsRow({ pack: [] })), pewp);
  assert.ok(json(path.join(pewp, GRID)).blocked, 'the writer');
  assert.equal(json(path.join(pewp, GRID)).pack, undefined, 'the writer: the not-read form carries no list at all');
  const { importGrid } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'local-grid.mjs')).href);
  const old = { _file: 'old.json', query: 'a', city: 'b', point: { id: 'center', lat: 1, lng: 2 }, method: 'maps-viewport', viewport: { lat: 1, lng: 2, zoom: 14 }, device: 'desktop', language: 'en', capturedAt: '2026-12-03T10:00:00Z', pack: [] };
  const g = importGrid([old, { ...json(path.join(pewp, GRID)), _file: 'new.json' }], { name: 'Fixture Co' });
  assert.equal(g.points.length, 0);
  assert.deepEqual(g.rejected.map((x) => [x.file, /^not read: /.test(x.reason)]), [['old.json', true], ['new.json', true]]);
  const r = run(['--only', 'maps'], { rows: [{ entry: 'collect-maps.mjs', file: GRID, row: { pack: [] } }] });
  assert.equal(r.status, 3, r.out);
});

test('17 target-not-honoured-is-refused: reviews, ads and index say so and never claim a number', () => {
  for (const f of ['reviews', 'ads', 'index']) {
    const r = run(['--only', f, '--target', '1']);
    assert.equal(r.status, 2, f + ': ' + r.out);
    assert.match(r.out, new RegExp(f + ': --target is not honoured'));
    assert.equal(r.calls.length, 0, f);
    const plain = run(['--only', f]);
    assert.ok(plain.calls.length, f + ': ' + plain.out);
    assert.match(plain.out, new RegExp('collect ' + f + ': asking every '), plain.out);
    assert.doesNotMatch(plain.out, /asking \d/, plain.out);
  }
});

test('18 adopt-and-fresh-need-stage: an on-demand step named without --stage is refused', () => {
  const a = audit();
  for (const flagName of ['--adopt', '--fresh']) for (const go of [['--go', '--yes'], []]) {
    const r = a.go([...go, flagName, 'collect-maps']);
    assert.equal(r.status, 2, flagName + ' ' + go + ': ' + r.out);
    assert.match(r.out, /collect-maps: an on-demand step takes --adopt or --fresh only with --stage/);
    assert.deepEqual(r.calls, []);
  }
  assert.equal(a.go(['--go', '--yes']).status, 0);
  const named = a.go(['--go', '--stage', 'collect-maps', '--fresh', 'collect-maps']);
  assert.equal(named.status, 0, named.out);
});

test('19 a-blocked-maps-row-says-what-was-on-the-page: title and extractError; a failed evaluate is no robot check', async () => {
  const w = writers({ 'read.mjs': 'EXP const readPage = async () => globalThis.__page;\nEXP const GOOGLE_HOME = \'https://www.google.com/\';', 'us-browser-reader.mjs': 'EXP const read = async () => null;\nEXP const parseTrends = () => null;\nEXP const phraseOfDomain = (d) => d;' });   // UNIFY G1 (B6, merge 1f633134 trends-widgetdata): sources-extra.mjs now imports parseTrends
  const { mapsGrid } = await w.load('sources-extra.mjs');
  const { writeMapsCaptures } = await w.load('collect-to-captures.mjs');
  const pewp = path.join(w.t, 'pewp');
  put(path.join(pewp, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests: [{ id: 'a__b__center', query: 'a', city: 'b', mapsUrl: 'https://maps.test', point: { id: 'center', lat: 1, lng: 2 } }] }));
  const real = globalThis.setTimeout;
  const read = async (page) => {
    globalThis.__page = page;
    globalThis.setTimeout = (fn) => real(fn, 0);   // the lane's pacing
    try { fs.rmSync(path.join(pewp, GRID), { force: true }); writeMapsCaptures({ at: new Date(AT).toISOString(), data: { maps: (await mapsGrid(pewp)).maps } }, pewp); }
    finally { globalThis.setTimeout = real; }
    const x = json(path.join(pewp, GRID));
    return [x.robotCheck, x.blocked, x.title, x.extractError];
  };
  assert.deepEqual(await read({ extracted: null, title: 'Maps', extractError: 'context destroyed' }), [undefined, 'page not read', 'Maps', 'context destroyed']);
  assert.deepEqual(await read({ extracted: { robot: true }, title: 'Sorry' }), [true, 'robot check', 'Sorry', null]);
  assert.deepEqual(await read({ extracted: { cards: [], note: 'no-feed' }, title: 'Odd page' }), [undefined, 'no place read in the results list', 'Odd page', null]);
});

test('20 the-adapter-guards: each one measured', async () => {
  const old = run(['--only', 'maps'], { before: (w) => put(path.join(w.pewp, GRID), JSON.stringify({ pack: [{ name: 'Rival' }] })) });
  assert.equal(old.status, 3, 'a file this run did not write is not its reading: ' + old.out);
  assert.match(old.last, /wrote no row/);
  const stopped = run(['--only', 'maps'], { exit: 3, rows: rowsFor('maps') });
  assert.equal(stopped.status, 3, 'a child that stopped blocked is not green: ' + stopped.out);
  assert.match(stopped.last, /stopped blocked/);
  for (const [family, entry, file, row, why] of [
    ['reviews', 'collect-amrit.mjs', 'captures/reputation/client-google.json', { listed: false }, /no rating read/],
    ['reviews', 'collect-directories.mjs', 'captures/local/citations.json', [{ status: 'BLOCKED', reason: 'walled exit' }], /walled exit/],
    ['serp', 'collect-amrit.mjs', 'captures/serp/a.google.json', { organic: [] }, /an empty results page/],
  ]) {
    const r = run(['--only', family], { rows: [{ entry, file, row }] });
    assert.equal(r.status, 3, family + ': ' + r.out);
    assert.match(r.last, why);
  }
  const s = run(['--only', 'social']);
  assert.equal(s.calls[0]?.argv[2], '2', 'linkedin and facebook are never sized: ' + s.out);
  assert.equal((await collected({ only: 'social', seedLimit: 1 })).length, 1, 'the social cap');
});

// ---- rebase on NATIONAL-MODE: both rules at once
test('21 a-national-business-and-only: the national plan holds inside a family run, and the family filter holds on the national plan', async () => {
  const biz = { name: 'Fixture Co', domain: 'fixture.test', vocabulary: ['alpha', 'beta', 'gamma'], locations: [{ name: 'United States (nationwide)' }], market: { country: 'US', language: 'en' } };
  const national = (w) => { for (const f of ['business.json', 'approved/business.json']) put(path.join(w.pewp, f), JSON.stringify(biz)); };
  const maps = run(['--only', 'maps'], { before: national, rows: rowsFor('maps') });
  assert.equal(maps.status, 3, maps.out);
  assert.equal(maps.calls.length, 0, 'no maps grid for a business with no city: ' + maps.out);
  assert.match(maps.last, /^BLOCKED: national business .*maps grid does not apply \| unblocks: .+/);
  const rev = run(['--only', 'reviews'], { before: national, rows: [{ entry: 'collect-amrit.mjs', file: 'captures/reputation/client-google.json', row: { listed: true, rating: 4.8 } }] });
  assert.deepEqual(rev.calls.map((c) => [c.entry, c.only]), [['collect-amrit.mjs', 'reviews']], 'no city directory read: ' + rev.out);
  assert.equal(rev.status, 0, rev.out);
  assert.match(rev.out, /NOTE reviews: national business .*city directory read does not apply/);
  const serp = run(['--only', 'serp'], { before: national, rows: rowsFor('serp') });
  assert.deepEqual(serp.calls.map((c) => [c.entry, c.only]), [['collect-amrit.mjs', 'serp']], serp.out);
  // collect() on a profile with no city: no entity, directory or map job, and a family still starts only its own lanes
  const nowhere = { ...PROFILE, serviceAreas: [], national: true, directories: ['yelp'] };
  const seedsOverride = PROFILE.services.map((s) => ({ query: s, service: s, city: '', state: '', requested: 'United States', canonical: 'United States' }));
  const of = async (only, profile = nowhere) => kinds(await collected({ only, seedsOverride }, null, profile));
  assert.deepEqual(await of(null), ['ads', 'autocomplete', 'bing-autocomplete', 'browser:bing-serp', 'browser:serp', 'competitors', 'index', 'reputation', 'social', 'trends']);
  assert.deepEqual(await of('serp'), ['browser:serp']);
  assert.deepEqual(await of('maps'), []);
  assert.deepEqual(await of('reviews'), ['reputation']);
  // a business with a city: its directory jobs run in the reviews family and in no other
  const local = { ...PROFILE, directories: ['yelp'] };
  assert.deepEqual(await of('reviews', local), ['browser:directory', 'reputation']);
  assert.deepEqual(await of('serp', local), ['browser:serp']);
});

test('22 full-run-index-lane: a full run with the index part off or blocked skips the index lane and says why', async () => {
  const place = { id: 'p1', kind: 'branch', city: 'Fakeville', state: 'CA', address: '1 Test Way', profile: 'https://maps.test/p1' };
  const pos = (site) => ({ position: { site, reach: 'local', places: [place] }, answers: [] });
  const sw = (mode) => [{ part: 'index', mode, reason: 'the manager said so', by_staff: '11111111-1111-4111-8111-111111111111', at: '2026-12-04T10:00:00Z' }];
  const SEE = ENTRY.replace('only: process.env.OMNIFRAME_COLLECT_ONLY || null', 'only: process.env.OMNIFRAME_COLLECT_ONLY || null, skip: process.env.OMNIFRAME_COLLECT_SKIP || null');
  assert.notEqual(SEE, ENTRY);
  const go = (position, switches) => {
    const w = tree();
    put(path.join(w.t, 'collector', 'src', 'collect-amrit.mjs'), SEE);
    if (position) put(path.join(w.pewp, 'position.json'), JSON.stringify(position));
    if (switches) put(path.join(w.pewp, 'switches.json'), JSON.stringify(switches));
    const r = spawnSync(process.execPath, [path.join(w.t, 'scripts', 'capture-collect.mjs'), w.pewp], { encoding: 'utf8', timeout: 30000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: path.join(w.t, 'collector'), OMNIFRAME_COLLECT_SKIP: '', STUB_LOG: w.log, STUB_ROWS: '[]', STUB_EXIT: '0' } });
    const calls = fs.existsSync(w.log) ? fs.readFileSync(w.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    const rec = path.join(w.pewp, 'captures', 'local', 'halves.json');
    return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), last: (r.stdout || '').trim().split('\n').pop() || '', calls, halves: fs.existsSync(rec) ? json(rec).halves : null };
  };
  // control: a full position and no position.json hand no skip
  for (const c of [go(pos('https://fake-cafe.test/')), go(null)]) {
    assert.equal(c.status, 0, c.out); assert.equal(c.calls.length, 1, c.out); assert.equal(c.calls[0].skip, null, c.out); assert.doesNotMatch(c.out, /not applicable/);
  }
  const off = go(pos('https://fake-cafe.test/'), sw('off'));
  assert.equal(off.status, 0, off.out); assert.equal(off.calls[0].skip, 'index', off.out);
  assert.match(off.out, /NOTE index: not applicable: OFF BY MANAGER: the manager said so/);
  assert.deepEqual(off.halves, { index: 'not applicable: OFF BY MANAGER: the manager said so' });
  const none = go(pos('none'));
  assert.equal(none.status, 0, none.out); assert.equal(none.calls[0].skip, 'index', none.out);
  assert.match(none.out, /NOTE index: not applicable: site-none/);
  assert.deepEqual(none.halves, { index: 'not applicable: site-none' });
  const on = go(pos('none'), sw('on'));
  assert.equal(on.status, 3, on.out); assert.equal(on.calls.length, 1, 'the collector still ran: ' + on.out); assert.equal(on.calls[0].skip, null, on.out);
  assert.match(on.last, /^BLOCKED: needs position\.site: give the live url \| unblocks: .+/);
  // collect(): the skip env drops the index lane alone; a typo lane throws
  const withSkip = async (v, fn) => { const was = process.env.OMNIFRAME_COLLECT_SKIP; process.env.OMNIFRAME_COLLECT_SKIP = v; try { return await fn(); } finally { if (was === undefined) delete process.env.OMNIFRAME_COLLECT_SKIP; else process.env.OMNIFRAME_COLLECT_SKIP = was; } };
  const seedsOverride = PROFILE.services.map((s) => ({ query: s, service: s, city: '', state: '', requested: 'United States', canonical: 'United States' }));
  const nat = { ...PROFILE, serviceAreas: [], national: true, directories: ['yelp'] };
  const all = kinds(await collected({ seedsOverride }, null, nat));
  const skipped = await withSkip('index', async () => kinds(await collected({ seedsOverride }, null, nat)));
  assert.ok(all.includes('index'), 'the full batch starts the index lane: ' + all);
  assert.deepEqual(skipped, all.filter((k) => k !== 'index'));
  await withSkip('nope', async () => assert.rejects(collected({ seedsOverride }, null, nat), /not a collector lane: nope/));
});
test('23 the-collector-pool-is-the-runs: every collector child is handed DATA_POOL = <the folder that holds the run>/datapool, whatever the caller had set', () => {
  const POOL = ENTRY.replace('only: process.env.OMNIFRAME_COLLECT_ONLY || null', 'only: process.env.OMNIFRAME_COLLECT_ONLY || null, pool: process.env.DATA_POOL || null');
  assert.notEqual(POOL, ENTRY);
  const go = (args) => {
    const w = tree();
    for (const e of ['collect-amrit.mjs', 'collect-maps.mjs', 'collect-directories.mjs']) put(path.join(w.t, 'collector', 'src', e), POOL);
    const r = spawnSync(process.execPath, [path.join(w.t, 'scripts', 'capture-collect.mjs'), w.pewp, ...args], { encoding: 'utf8', timeout: 30000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: path.join(w.t, 'collector'), DATA_POOL: path.join(w.t, 'stray'), STUB_LOG: w.log, STUB_ROWS: '[]', STUB_EXIT: '0' } });
    const calls = fs.existsSync(w.log) ? fs.readFileSync(w.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
    return { w, calls, out: (r.stdout || '') + (r.stderr || '') };
  };
  for (const args of [[], ['--only', 'maps']]) {
    const c = go(args);
    assert.ok(c.calls.length >= 1, 'the collector ran: ' + c.out);
    for (const call of c.calls) assert.equal(path.resolve(call.pool), path.resolve(path.join(c.w.t, 'datapool')), args.join(' ') + ': ' + c.out);
  }
});

test('24 the-collector-profiles-live-outside-the-checkout: OMNIKOM_COLLECTOR_PROFILES, else LOCALAPPDATA/omnikom-collector-profiles; seeded before any launch; an old .profiles folder is left alone', () => {
  const base = fs.mkdtempSync(path.join(TMP, 'prof-')), cwd = path.join(base, 'cwd'), profiles = path.join(base, 'profiles'), local = path.join(base, 'local-app-data');
  put(path.join(cwd, '.profiles', 'keep.txt'), 'x');
  const get = (id, env) => {
    const e = { ...process.env, READER_HOME: cwd }; delete e.OMNIKOM_COLLECTOR_PROFILES; delete e.NODE_TEST_CONTEXT; Object.assign(e, env); for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    const code = 'import(' + JSON.stringify(pathToFileURL(path.join(SRC, 'profiles.mjs')).href) + ').then((P) => console.log("PROFILE " + JSON.stringify(P.getProfile(' + JSON.stringify(id) + ', "us"))))';
    const r = spawnSync(process.execPath, ['-e', code], { cwd, env: e, encoding: 'utf8', timeout: 30000 });
    const line = (r.stdout || '').split('\n').find((l) => l.startsWith('PROFILE '));
    return { out: (r.stdout || '') + (r.stderr || ''), p: line ? JSON.parse(line.slice(8)) : {} };
  };
  const a = get('p1', { OMNIKOM_COLLECTOR_PROFILES: profiles });
  assert.equal(path.resolve(a.p.dir || ''), path.resolve(path.join(profiles, 'p1')), a.out);
  assert.equal(json(path.join(profiles, 'p1', 'Local State')).password_manager.os_password_blank, false, 'seeded before any launch');
  const b = get('p2', { LOCALAPPDATA: local, READER_HOME: undefined });
  assert.equal(path.resolve(b.p.dir || ''), path.resolve(path.join(local, 'omnikom-collector-profiles', 'p2')), b.out);
  assert.deepEqual(fs.readdirSync(path.join(cwd, '.profiles')), ['keep.txt']);
});

test('25 the-profile-root-precedence: OMNIKOM_COLLECTOR_PROFILES, then READER_HOME/.profiles, then LOCALAPPDATA/omnikom-collector-profiles; never the working folder', () => {
  const base = fs.mkdtempSync(path.join(TMP, 'prec-')), cwd = path.join(base, 'cwd'), over = path.join(base, 'over'), reader = path.join(base, 'reader'), local = path.join(base, 'local-app-data');
  fs.mkdirSync(cwd, { recursive: true });
  const get = (id, env) => {
    const e = { ...process.env, LOCALAPPDATA: local, OMNIKOM_COLLECTOR_PROFILES: undefined, READER_HOME: undefined, ...env }; delete e.NODE_TEST_CONTEXT;
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    const code = 'import(' + JSON.stringify(pathToFileURL(path.join(SRC, 'profiles.mjs')).href) + ').then((P) => console.log("PROFILE " + JSON.stringify(P.getProfile(' + JSON.stringify(id) + ', "us"))))';
    const r = spawnSync(process.execPath, ['-e', code], { cwd, env: e, encoding: 'utf8', timeout: 30000 });
    const line = (r.stdout || '').split('\n').find((l) => l.startsWith('PROFILE '));
    return { out: (r.stdout || '') + (r.stderr || ''), dir: path.resolve(line ? JSON.parse(line.slice(8)).dir : '') };
  };
  const a = get('a1', { OMNIKOM_COLLECTOR_PROFILES: over, READER_HOME: reader });
  assert.equal(a.dir, path.resolve(path.join(over, 'a1')), 'the override wins over READER_HOME: ' + a.out);
  const b = get('b1', { READER_HOME: reader });
  assert.equal(b.dir, path.resolve(path.join(reader, '.profiles', 'b1')), 'READER_HOME alone gives READER_HOME/.profiles: ' + b.out);
  const c = get('c1', {});
  assert.equal(c.dir, path.resolve(path.join(local, 'omnikom-collector-profiles', 'c1')), 'neither set gives LOCALAPPDATA: ' + c.out);
  assert.deepEqual(fs.readdirSync(cwd), [], 'nothing is written in the working folder');
  assert.deepEqual(fs.readdirSync(local), ['omnikom-collector-profiles'], 'only the third case wrote under LOCALAPPDATA');
});
}

if (process.argv.includes('--targets-only')) targetsOnly(); else if (process.argv.includes('--mutants')) runMutants(); else cases();
