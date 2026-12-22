// Tests for CI-DIET (lib/select.mjs, `omnikom test --changed`, the one-job ci.yml, full.yml, the full.yml alert). Called from run.mjs (units).
// Each check name starts with its talk number (turn 4): T1 select ... T8 the real tree.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, readdirSync, existsSync, cpSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeFakeGh, runRow, jobRows } from './fake-gh.mjs';

const ENV = (() => { const e = { ...process.env, GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' }; for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k)) delete e[k]; delete e.OMNIKOM_CI_BASE; delete e.OMNIKOM_CI_FULL; return e; })();
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 60000, env: ENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const put = (root, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t); } };
const memSource = files => ({ files: Object.keys(files), read: p => (p in files ? files[p] : null), readMany: ps => new Map(ps.map(p => [p, p in files ? files[p] : null])) });
const tryImport = async p => { try { return await import(pathToFileURL(p).href); } catch (e) { return { __error: String(e.message).slice(0, 160) }; } };

// every file outside apps/dashboard that the dashboard's own tests or build read: the graph's edges, plus the quoted paths the graph cannot see (it scans no .tsx, and a folder
// that is listed is no edge to a file). What vitest runs: src, scripts, the plan gate and vite.config.ts (the browser flows run by hand). -> [path]
export function dashboardReads(graph, source) {
  const SK = 'skills/programmatic-enterprise-web-performance/', out = new Set(), exists = p => graph.fileSet.has(p) || graph.files.some(f => f.startsWith(p + '/'));
  for (const f of graph.files.filter(p => /^apps\/dashboard\/(src\/|scripts\/|tests\/plan-gate|vite\.config)/.test(p) && /\.(tsx?|mjs)$/.test(p))) {
    for (const m of [graph.imports, graph.reads]) for (const to of m.get(f) || []) out.add(to);
    for (const [, v] of (source.read(f) || '').matchAll(/['"`]([\w.@-]+(?:\/[\w.@-]+)+)['"`]/g)) {
      const cands = v.startsWith('.') ? [join(dirname(f), v).replace(/\\/g, '/')] : [v, SK + v];
      for (const c of cands) if (c.split('/').length > 2 && exists(c)) out.add(c);   // two names at least below the top: '../../sites' of vite.config.ts is a serve list, not a read
    }
  }
  return [...out].filter(p => !p.startsWith('apps/')).sort();
}
export function dashboardReadMisses(sel, graph, source, entries) {
  const noTest = sel.parseNoTest(source.read(sel.NO_TEST) || ''), read = dashboardReads(graph, source);
  const under = p => (graph.fileSet.has(p) ? p : graph.files.find(f => f.startsWith(p + '/')));
  // plus what no edge shows: the design files the instant frame globs, a file an imported module imports, a deleted industry pack, and what the sign-in email checks of scripts/ci.mjs read
  const more = [graph.files.find(f => /^sites\/[^/]+\/design\/[^/]+\.css$/.test(f)), ['tools', 'audit', 'lib', 'context.mjs'].join('/'), 'skills/programmatic-enterprise-web-performance/rules/industries/none-x.json',
    ...['auth-emails/emails.json', 'auth-emails/invite.html', 'check-auth-settings.mjs', 'set-auth-settings.mjs', 'set-data-api.mjs'].map(f => 'supabase/' + f), ['docs', 'blueprint', '04-DASHBOARD.md'].join('/')];
  const picks = f => { const r = sel.select({ changed: [f], graph, source, noTest, entries }); return r.steps.some(s => s.name === 'Dashboard tests') && r.unmapped.length === 0; };
  return { read, miss: [...read.map(under), ...more].filter(f => !picks(f)) };
}

// each step whose script is under apps/dashboard, selected and run alone in a folder with no node_modules (a fake spawn): its first command must be the dashboard's npm ci.
// scripts/ci.mjs is the one exception: npm ci is its own first step. -> [step name: first command]
export async function dashboardInstallMisses(sel, G, ciText) {
  const mine = sel.STEPS.filter(s => /^apps\/dashboard\//.test(s.script || '')), src = memSource(Object.fromEntries(mine.map(s => [s.script, 'export {};\n']))), graph = G.buildGraph(src);
  const repo = mkdtempSync(join(tmpdir(), 'omnikom-select-npm-')), miss = [];
  try {
    for (const s of mine) {
      const ran = [], spawn = (exe, args) => { ran.push([exe === process.execPath ? 'node' : exe, ...args].join(' ')); const c = new EventEmitter(); setImmediate(() => c.emit('close', 0)); return c; };
      const steps = sel.select({ changed: [s.script], graph, source: src, entries: [] }).steps.filter(x => x.name === s.name);
      await sel.runSteps({ steps }, { repo, env: {}, spawn, now: () => 0, out: () => {} });
      const self = s.script.endsWith('/scripts/ci.mjs') && /const steps = \[\s*\['install', [^\n]*\['ci', /.test(ciText);
      if (!(ran.length && (self || /^npm ci --prefix apps\/dashboard /.test(ran[0])))) miss.push(s.name + ': ' + (ran[0] || 'nothing ran'));
    }
  } finally { rmSync(repo, { recursive: true, force: true }); }
  return { count: mine.length, miss };
}

// a program the runner of ci.yml does not bring (gitleaks): the step says so in needs, and runSteps fetches the pinned copy before the step. A step whose own script or test files
// (needs: [...]) ask for it and that does not declare it is a miss. -> [what is wrong]
export async function programNeedMisses(sel, graph, source) {
  const NAME = 'New-machine kit tests', ONLY = 'Whole-tree path tests (kit T-I3, T-I5)', miss = [];   // ONLY runs two tests that need no program
  const asks = f => /needs: \[[^\]]*'gitleaks'|spawnSync\('gitleaks'/.test(source.read(f) || '');
  for (const s of sel.STEPS) {
    const files = s.script ? [s.script, ...(s.reads || []).flatMap(d => graph.resolvePath(d)).filter(f => /\/test\/[^/]+\.mjs$/.test(f) && !f.endsWith('/mutate.mjs'))] : [];   // a mutant list holds the word as text
    if (!s.script?.endsWith('/mutate.mjs') && files.some(asks) && !(s.needs || []).includes('gitleaks') && s.name !== ONLY) miss.push(s.name + ' does not declare gitleaks');
  }
  const steps = sel.select({ changed: ['tools/kit/test/run.mjs'], graph, source, entries: [] }).steps.filter(x => x.name === NAME);
  const repo = mkdtempSync(join(tmpdir(), 'omnikom-select-need-'));
  const go = async (code, env) => {
    const ran = [], out = [];
    const spawn = (exe, args, o) => { ran.push({ cmd: args.join(' '), path: o.env.PATH || '' }); const c = new EventEmitter(); c.stdout = new EventEmitter(); setImmediate(() => { if (code) c.stdout.emit('data', 'the download answered HTTP 403\n'); c.emit('close', code); }); return c; };
    const rows = await sel.runSteps({ steps }, { repo, env, spawn, now: () => 0, out: t => out.push(t) });
    return { ran, rows, out: out.join('') };
  };
  try {
    const bin = join(repo, '.tools', 'bin'), ensure = /omnikom\.mjs tools ensure --only gitleaks$/;
    const a = await go(0, { PATH: '' });
    if (!(a.ran.length === 2 && ensure.test(a.ran[0].cmd) && a.ran[1].cmd.startsWith('tools/kit/test/run.mjs') && a.ran[1].path.startsWith(bin))) miss.push('no gitleaks on PATH: ran ' + JSON.stringify(a.ran));
    const b = await go(1, { PATH: '' });
    if (!(b.ran.length === 1 && b.rows[0].status === 'FAIL' && b.rows[0].tail.join(' ').includes('HTTP 403'))) miss.push('a refused download: ' + JSON.stringify([b.ran, b.rows]));
    put(repo, { 'have/gitleaks': '', 'have/gitleaks.exe': '' });
    const c = await go(0, { PATH: join(repo, 'have') });
    if (!(c.ran.length === 1 && c.ran[0].cmd.startsWith('tools/kit/test/run.mjs'))) miss.push('gitleaks on PATH: ran ' + JSON.stringify(c.ran));
  } finally { rmSync(repo, { recursive: true, force: true }); }
  return miss;
}

export async function selectTests({ check, cli, CLI_ROOT, REPO_ROOT }) {
  const sel = await tryImport(join(CLI_ROOT, 'lib', 'select.mjs'));
  const G = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'graph.mjs')).href);
  const FULL = '.github/workflows/full.yml';

  // ---- T1: select on fake change lists
  const tree = {
    'tools/omnikom-cli/commands/land.mjs': "import '../lib/x.mjs';\n",
    'tools/omnikom-cli/lib/x.mjs': 'export const x = 1;\n',
    'tools/omnikom-cli/test/run.mjs': "import { takeDbTests } from './take-db.mjs';\nimport '../commands/land.mjs';\nasync function database() {\n  await takeDbTests();\n}\n",
    'tools/omnikom-cli/test/take-db.mjs': 'export const takeDbTests = async () => {};\n',
    'apps/dashboard/scripts/ci.mjs': 'export {};\n',
    'apps/dashboard/src/pages/staff/run-view.ts': 'export const v = 1;\n',
    'apps/dashboard/tests/unit-mutants.mjs': 'export {};\n',
    'apps/dashboard/tests/unit-mutants.test.mjs': 'export {};\n',
    'skills/programmatic-enterprise-web-performance/scripts/ci-tests.mjs': 'export {};\n',
    'skills/programmatic-enterprise-web-performance/scripts/ci-tests.json': '[{"file":"test-run-writer.mjs","plain":[],"mutants":[]}]',
    'skills/programmatic-enterprise-web-performance/scripts/test-run-writer.mjs': 'export {};\n',
    'tools/omnikom-cli/test/mutate.mjs': 'export {};\n',
    'tools/icm/index.mjs': 'export {};\n',
    'tools/migration-lint/test/run.mjs': 'export {};\n',
    'tools/migration-lint/test/fixtures/bad.sql': 'select 1;\n',
    'supabase/tests/run-local.mjs': "const d = 'supabase/migrations';\n",
    'supabase/migrations/0001_a.sql': 'create table a();\n',
    'tools/crm-map/lib.mjs': 'export {};\n',
    'tools/new-thing.mjs': 'export {};\n',
    'tools/test/test-psql-argv.mjs': 'export {};\n',
    'supabase/ops/test/pg-client.test.mjs': 'export {};\n',
    '.github/production/promote.yml': 'name: promote\n',
    '.github/workflows/backup.yml': 'name: backup\n',
    '.github/production/third.yml': 'name: third\n',
    '.github/workflows/third.yml': 'name: third\n',
    'tools/omnikom-cli/commands/staging.mjs': 'export {};\n',
    'tools/omnikom-cli/test/harness.mjs': 'export {};\n',
    'tools/listed.mjs': 'export {};\n',
    'tools/test/lock-age.mjs': "import { isLockfile } from '../omnikom-cli/lib/lockfiles.mjs';\nexport const l = isLockfile;\n",
    'tools/omnikom-cli/lib/lockfiles.mjs': 'export const isLockfile = () => false;\n',
    'tools/test/lock-age-allow.json': '[]\n',
    'docs/a.md': '# a\n',
    'supabase/functions/staff-beta/plan.ts': 'export const p = 1;\n',
    'supabase/functions/staff-beta/index.ts': "import { p } from './plan.ts';\nexport const i = p;\n",
    'supabase/functions/lonely/index.ts': 'export const l = 1;\n',
    'supabase/functions/_shared/http.ts': 'export const h = 1;\n',
    'supabase/functions/test/staff-beta-plan.test.ts': "import { i } from '../staff-beta/index.ts';\nexport const t = i;\n",
    'supabase/functions/test/other.test.ts': 'export const o = 1;\n',
    'supabase/functions/test/run.mjs': 'export {};\n',
    '.github/workflows/ci.yml': 'name: ci\n',
    [FULL]: 'name: full\njobs:\n  mutants:\n    name: ${{ matrix.name }}\n    strategy:\n      max-parallel: 10\n      matrix:\n        include:\n          - id: crm\n            name: crm-map tests and mutants\n            command: node tools/crm-map/lib.mjs\n    steps:\n      - run: ${{ matrix.command }}\n',
  };
  if (sel.__error) check('T1 select: lib/select.mjs loads', false, sel.__error);
  else {
    const src = memSource(tree), graph = G.buildGraph(src);
    const noTest = sel.parseNoTest('path\towner\twhy\ntools/listed.mjs\tPLATFORM\toperator script\n');
    const pick = changed => sel.select({ changed, graph, source: src, noTest });
    const names = r => r.steps.map(s => s.name).sort().join(',');
    const land = pick(['tools/omnikom-cli/commands/land.mjs']), md = pick(['docs/a.md']), fx = pick(['tools/migration-lint/test/fixtures/bad.sql']);
    const mig = pick(['supabase/migrations/0001_a.sql']), lib = pick(['tools/omnikom-cli/lib/x.mjs']);
    const fresh = pick(['tools/new-thing.mjs']), listed = pick(['tools/listed.mjs']), full = pick(['tools/crm-map/lib.mjs']);
    const fastHere = sel.STEPS.filter(s => !s.postgres && !s.changedOnly && !s.skillMutants && (s.kind === 'deno' || tree[s.script] !== undefined) && !s.rows).map(s => s.name).sort().join(',');
    const allOf = ['.github/workflows/ci.yml', FULL, 'tools/omnikom-cli/lib/select.mjs', 'tools/omnikom-cli/lib/graph.mjs', 'tools/omnikom-cli/no-test.tsv'].map(f => sel.select({ changed: [f], graph: G.buildGraph(memSource({ ...tree, [f]: tree[f] || 'x\n' })), source: memSource({ ...tree, [f]: tree[f] || 'x\n' }), noTest }));
    check('T1 select: land.mjs -> the CLI unit step (+ the ICM check), no mutant, no wall', names(land) === 'CLI unit tests,ICM index is fresh,ICM index is generated,psql argv gate' && !land.postgres && land.unmapped.length === 0, JSON.stringify(land.steps.map(s => s.cmd)));
    check('T1 select: the ICM index is generated into a temp dir before it is checked there (icm/ is not tracked)', (() => { const i = md.steps.findIndex(s => s.name === 'ICM index is generated'), j = md.steps.findIndex(s => s.name === 'ICM index is fresh'); return i >= 0 && j > i && md.steps[i].cmd.includes('--out') && md.steps[j].cmd.includes('--check') && md.steps[j].cmd.includes('--out') && md.steps[i].cmd[md.steps[i].cmd.indexOf('--out') + 1] === md.steps[j].cmd[md.steps[j].cmd.indexOf('--out') + 1]; })(), JSON.stringify(md.steps.map(s => s.cmd)));
    // two worktrees run "test --changed" at once: each checkout's own select.mjs names its own temp folder
  const folders = [];
  for (const k of ['one', 'two']) {
    const copy = mkdtempSync(join(tmpdir(), 'omnikom-select-' + k + '-'));
    cpSync(CLI_ROOT, join(copy, 'tools', 'omnikom-cli'), { recursive: true });
    const other = await tryImport(join(copy, 'tools', 'omnikom-cli', 'lib', 'select.mjs'));
    folders.push(other.__error || other.STEPS.find(s => s.name === 'ICM index is fresh').args.at(-1));
    rmSync(copy, { recursive: true, force: true });
  }
  check('T1 select: two checkouts never share the temp ICM folder (parallel runs in two worktrees)', folders[0] !== folders[1] && folders.every(f => /omnikom-icm-select-[0-9a-f]+$/.test(f)), folders.join(' | '));
    const lockA = pick(['factory/new/deps/package-lock.json']), lockB = pick(['deno.lock']);
    check('T1 select: a changed lockfile, at any depth, runs the lockfile age check (LOCK-AGE)', [lockA, lockB].every(r => names(r) === 'ICM index is fresh,ICM index is generated,lockfile age (new versions are 7 days old),psql argv gate' && r.unmapped.length === 0), `${names(lockA)} | ${names(lockB)}`);
    const lockC = pick(['tools/omnikom-cli/lib/lockfiles.mjs']), lockD = pick(['tools/test/lock-age-allow.json']);
    check('T1 select: a change to the lockfile finder or to the list of the owner\'s yeses runs the lockfile age check', [lockC, lockD].every(r => r.steps.some(s => s.name === 'lockfile age (new versions are 7 days old)') && r.unmapped.length === 0), `${names(lockC)} | ${names(lockD)}`);
  check('T1 select: a *.md -> only the always-on ICM check, nothing unmapped', names(md) === 'ICM index is fresh,ICM index is generated,psql argv gate' && md.unmapped.length === 0, names(md));
    check('T1 select: a fixture under test/fixtures/ -> its test folder\'s tests', names(fx) === 'ICM index is fresh,ICM index is generated,Migration lint tests,psql argv gate' && fx.unmapped.length === 0, names(fx));
    check('T1 select: a migration -> the walls it reaches, with the postgres flag', names(mig) === 'ICM index is fresh,ICM index is generated,database walls,psql argv gate' && mig.postgres === true && mig.unmapped.length === 0, names(mig));
    check('T1 select: a lib file the walls do not own never starts Postgres', !lib.postgres && names(lib) === 'CLI unit tests,ICM index is fresh,ICM index is generated,psql argv gate', names(lib));
    check('T1 select: ci.yml, full.yml, select.mjs, graph.mjs or no-test.tsv -> every FAST step, no wall', allOf.every(r => names(r) === fastHere && !r.postgres && r.all), JSON.stringify(allOf.map(names)));
    // the psql argv gate reads every tracked tools/*.mjs by git ls-files at run time (the graph cannot see it), and its allow list names take-db.mjs:29 and harness.mjs:134 by line: a change to one of the four files that hold or mutate a psql spawn must run it (a full run caught a red that ci.yml missed)
    const psqlStep = r => r.steps.find(s => s.name === 'psql argv gate'), psqlDef = sel.STEPS.find(s => s.name === 'psql argv gate');
    const psqlFiles = ['tools/omnikom-cli/commands/staging.mjs', 'tools/omnikom-cli/test/mutate.mjs', 'tools/omnikom-cli/test/harness.mjs', 'tools/omnikom-cli/test/take-db.mjs'];
    const psqlMiss = psqlFiles.filter(f => { const r = pick([f]); return !psqlStep(r) || psqlStep(r).cmd.join(' ') !== 'node tools/test/test-psql-argv.mjs' || r.unmapped.length !== 0; });
    check('T1 select: a change to staging.mjs, mutate.mjs, harness.mjs or take-db.mjs (each alone) picks the "psql argv gate" step (node tools/test/test-psql-argv.mjs, no wall); so does a docs change and land.mjs (GATE1: it reads every tools/*.mjs, so it runs on every change)', !!psqlDef && psqlDef.always === true && psqlMiss.length === 0 && !!psqlStep(md) && !!psqlStep(land), 'not picked: ' + psqlMiss.join(', ') + ' | def ' + !!psqlDef);
    // the client version check lists the two workflow folders at run time: a change to one yml, also one added later, must run it
    const clientMiss = ['.github/production/promote.yml', '.github/workflows/backup.yml', '.github/production/third.yml', '.github/workflows/third.yml'].filter(f => { const r = pick([f]); return !r.steps.some(s => s.name === 'database client version') || r.unmapped.length !== 0; });
    check('T1 select: a yml of .github/production or .github/workflows alone picks the "database client version" step; a docs change does not', clientMiss.length === 0 && !md.steps.some(s => s.name === 'database client version'), 'not picked: ' + clientMiss.join(', '));
    // CI-DIET-3: a rule for each file a runner finds by name or by list, or reaches only inside database()
    const dashR = pick(['apps/dashboard/src/pages/staff/run-view.ts']), skillR = pick(['skills/programmatic-enterprise-web-performance/scripts/test-run-writer.mjs']), dbR = pick(['tools/omnikom-cli/test/take-db.mjs', 'tools/omnikom-cli/test/writer-db.mjs']);
    const dbStep = dbR.steps.find(s => s.name === 'CLI database tests'), dbDef = sel.STEPS.find(s => s.name === 'CLI database tests');
    check('T1 select: a dashboard source file -> Dashboard tests (vitest finds its files by name, not by import)', dashR.steps.some(s => s.name === 'Dashboard tests') && dashR.unmapped.length === 0, names(dashR));
    const umR = pick(['apps/dashboard/src/pages/staff/run-view.ts']), umStep = r => r.steps.find(s => s.name === 'Dashboard unit mutants'), umRun = pick(['apps/dashboard/tests/unit-mutants.mjs']), umFull = sel.select({ changed: ['apps/dashboard/src/pages/staff/run-view.ts'], graph, source: src, noTest, full: true });
    check('T1 select: a dashboard source file -> Dashboard unit mutants with --files for that file; a change to the runner or a full run -> every row (no --files); ci.yml alone never runs them', !!umStep(umR) && umStep(umR).cmd.join(' ') === 'node apps/dashboard/tests/unit-mutants.mjs --files apps/dashboard/src/pages/staff/run-view.ts' && !!umStep(umRun) && umStep(umRun).cmd.join(' ') === 'node apps/dashboard/tests/unit-mutants.mjs' && umStep(umFull).cmd.join(' ') === 'node apps/dashboard/tests/unit-mutants.mjs' && allOf.every(r => !umStep(r)) && (sel.STEPS.find(s => s.name === 'Dashboard unit mutants') || {}).group === 'dashboard', JSON.stringify([umStep(umR), umStep(umRun)]));
    check('T1 select: a test file ci-tests.json lists -> Search skill tests (the graph does not follow the JSON list)', skillR.steps.some(s => s.name === 'Search skill tests') && skillR.unmapped.length === 0, names(skillR));
    check('T1 select: a file only database() reaches -> CLI database tests (run.mjs --db, postgres, group gates); a change to run.mjs alone does not start Postgres', !!dbStep && dbStep.postgres === true && dbStep.cmd.join(' ') === 'node tools/omnikom-cli/test/run.mjs --db' && !!dbDef && dbDef.group === 'gates' && !land.steps.some(s => s.name === 'CLI database tests') && !pick(['tools/omnikom-cli/test/run.mjs']).postgres, JSON.stringify(dbStep || names(dbR)));
    // LAND-RUNS-DENO: a changed function file runs the Deno tests it reaches (narrowed to the tests whose imports reach it; the whole folder when none does, never nothing)
    const dtStep = r => r.steps.find(s => s.name === 'Deno tests (changed functions)'), dtDef = sel.STEPS.find(s => s.name === 'Deno tests (changed functions)');
    const dtPlan = pick(['supabase/functions/staff-beta/plan.ts']), dtLone = pick(['supabase/functions/lonely/index.ts']), dtTest = pick(['supabase/functions/test/other.test.ts']), dtShared = pick(['supabase/functions/_shared/http.ts']);
    check('T1 select: a change to supabase/functions/staff-beta/plan.ts -> the Deno tests step (postgres, group gates) with the one test that imports it, no unmapped', !!dtStep(dtPlan) && dtStep(dtPlan).cmd.join(' ') === 'node supabase/functions/test/run.mjs supabase/functions/test/staff-beta-plan.test.ts' && dtStep(dtPlan).postgres === true && !!dtDef && dtDef.group === 'gates' && dtPlan.unmapped.length === 0, JSON.stringify(dtStep(dtPlan)));
    check('T1 select: a function file no test reaches -> the whole test folder (no file named), never nothing', !!dtStep(dtLone) && dtStep(dtLone).cmd.join(' ') === 'node supabase/functions/test/run.mjs' && !!dtStep(dtShared) && dtStep(dtShared).cmd.join(' ') === 'node supabase/functions/test/run.mjs', JSON.stringify([dtStep(dtLone), dtStep(dtShared)]));
    const dtMixed = pick(['supabase/functions/staff-beta/plan.ts', 'supabase/functions/lonely/index.ts']);
    check('T1 select: a change with one function file a test reaches and one no test reaches -> the whole test folder (a narrowed list would leave the second untested)', !!dtStep(dtMixed) && dtStep(dtMixed).cmd.join(' ') === 'node supabase/functions/test/run.mjs', JSON.stringify(dtStep(dtMixed)));
    check('T1 select: a changed Deno test file runs itself; a change outside supabase/functions/ never picks the step', !!dtStep(dtTest) && dtStep(dtTest).cmd.join(' ') === 'node supabase/functions/test/run.mjs supabase/functions/test/other.test.ts' && !dtStep(land) && !dtStep(md), JSON.stringify(dtStep(dtTest)));
    // CI-DIET-4 B2a-2: the land run runs the CLI mutants of the files a change touches
    const mTree = { ...tree, 'tools/omnikom-cli/commands/audit.mjs': 'export const a = 1;\n', 'tools/omnikom-cli/commands/dbthing.mjs': 'export const d = 1;\n', 'tools/omnikom-cli/test/mutate.mjs': "const MUTANTS = [\n  ['audit: x', 'commands/audit.mjs', 'a', 'b', 'unit'],\n  ['it\\'s a db row', 'commands/dbthing.mjs', [['a', 'b']], null, 'db'],\n];\n" };
    const mSrc = memSource(mTree), mGraph = G.buildGraph(mSrc);
    const mPick = changed => sel.select({ changed, graph: mGraph, source: mSrc, noTest });
    const mStep = r => r.steps.find(s => s.name === 'CLI changed-parts mutants');
    const mAudit = mPick(['tools/omnikom-cli/commands/audit.mjs']), mDocs = mPick(['docs/a.md']), mDb = mPick(['tools/omnikom-cli/commands/dbthing.mjs']), mLib = mPick(['tools/omnikom-cli/lib/x.mjs']);
    check('T1 select: a change to commands/audit.mjs picks "CLI changed-parts mutants" with --changed for that file, no Postgres, no --own-baseline', !!mStep(mAudit) && mStep(mAudit).cmd.join(' ') === 'node tools/omnikom-cli/test/mutate.mjs --changed tools/omnikom-cli/commands/audit.mjs' && !mStep(mAudit).postgres && !mAudit.postgres, JSON.stringify(mStep(mAudit)));
    check('T1 select: a docs-only change and a file with no mutant row do not pick the changed-parts mutants', !mStep(mDocs) && !mStep(mLib), names(mDocs) + ' | ' + names(mLib));
    check('T1 select: Postgres starts for the changed-parts mutants only when a picked row\'s suite is db', !!mStep(mDb) && mStep(mDb).postgres === true && mDb.postgres === true, JSON.stringify(mStep(mDb)));
    check('T1 select: the changed-parts mutants step is in the cli group and no all-trigger runs it (it has no changed file then)', (sel.STEPS.find(s => s.name === 'CLI changed-parts mutants') || {}).group === 'cli' && allOf.every(r => !mStep(r)), 'group/all');

    // CI-DIET-3 B2b-2: the land run runs the function mutants of what a change edits (the gates group; Deno and PostgreSQL only there)
    const FP = 'Function changed-parts mutants', FS = 'supabase/functions/', FL = FS + 'test/mutate.mjs', FC = 'tools/omnikom-cli/test/ci-functions.mjs';
    const fpRows = "const F = 'supabase/functions/';\nconst MUTANTS = [\n  ['alpha: a', F + 'alpha/index.ts', 'a', 'b'],\n  ['shared: s', F + '_shared/lib.ts', 's', 't'],\n];\n";
    const fpTree = { ...tree, [FL]: fpRows, [FC]: 'export {};\n', [FS + 'alpha/index.ts']: 'export const a = 1;\n', [FS + 'gamma/index.ts']: 'export const g = 1;\n', [FS + '_shared/lib.ts']: 'export const s = 1;\n' };
    const fpSrc = memSource(fpTree), fpGraph = G.buildGraph(fpSrc);
    const fpPick = changed => sel.select({ changed, graph: fpGraph, source: fpSrc, noTest }), fpStep = r => r.steps.find(s => s.name === FP);
    const fpA = fpPick([FS + 'alpha/index.ts']), fpL = fpPick([FL]), fpC = fpPick([FC]), fpG = fpPick([FS + 'gamma/index.ts']), fpS = fpPick([FS + '_shared/lib.ts']), fpD = fpPick(['docs/a.md']), fpAll = fpPick(['.github/workflows/ci.yml']);
    check('T1 select: a change to a function file a row names, to the list file alone and to ci-functions.mjs alone each pick "Function changed-parts mutants" with --changed-parts, postgres and deno true',
      [fpA, fpL, fpC].every(r => !!fpStep(r) && fpStep(r).cmd.slice(2).join(' ') === '--changed-parts' && fpStep(r).postgres === true && fpStep(r).deno === true && r.postgres === true && r.deno === true), [fpA, fpL, fpC].map(names).join(' | '));
    check('T1 select: a function file no row names, a _shared lib, docs and ALL alone do not pick it; the step is in the gates group', !fpStep(fpG) && !fpStep(fpS) && !fpStep(fpD) && !fpStep(fpAll) && (sel.STEPS.find(s => s.name === FP) || {}).group === 'gates', [fpG, fpS, fpD, fpAll].map(names).join(' | '));
    // CI-DIET-3 B2b-1: the land run runs the seeded faults of the search skill tests the change reaches
    const SKD = 'skills/programmatic-enterprise-web-performance/scripts/';
    const kTree = { ...tree, [SKD + 'ci-tests.json']: JSON.stringify([{ file: 'test-a.mjs', plain: [], mutants: ['--mutants'] }, { file: 'test-b.mjs', plain: [], mutants: [] }, { file: 'test-c.mjs', plain: [], mutants: ['--mutants'] }]), [SKD + 'test-a.mjs']: "import './lib-a.mjs';\n", [SKD + 'lib-a.mjs']: 'export const a = 1;\n', [SKD + 'test-b.mjs']: "import './lib-b.mjs';\n", [SKD + 'lib-b.mjs']: 'export const b = 1;\n', [SKD + 'test-c.mjs']: 'export {};\n' };
    const kSrc = memSource(kTree), kGraph = G.buildGraph(kSrc);
    const kPick = changed => sel.select({ changed, graph: kGraph, source: kSrc, noTest });
    const kName = 'Search skill changed-parts mutants', kStep = r => r.steps.find(s => s.name === kName);
    const kTest = kPick([SKD + 'test-a.mjs']), kLib = kPick([SKD + 'lib-a.mjs']), kTwo = kPick([SKD + 'test-c.mjs', SKD + 'test-a.mjs']), kEmpty = kPick([SKD + 'lib-b.mjs']), kNone = kPick(['tools/omnikom-cli/lib/x.mjs']), kAll = kPick(['.github/workflows/ci.yml']);
    check('T1 select: a changed skill test file picks "Search skill changed-parts mutants" with --mutants --file <that entry>', !!kStep(kTest) && kStep(kTest).cmd.join(' ') === 'node ' + SKD + 'ci-tests.mjs --mutants --file test-a.mjs' && !kStep(kTest).postgres, JSON.stringify(kStep(kTest)));
    check('T1 select: a changed lib that a skill test reaches picks the same step for that entry (the reach of skillFiles)', !!kStep(kLib) && kStep(kLib).cmd.join(' ') === 'node ' + SKD + 'ci-tests.mjs --mutants --file test-a.mjs', JSON.stringify(kStep(kLib)));
    check('T1 select: two reached entries give one --file each, in list order', !!kStep(kTwo) && kStep(kTwo).cmd.join(' ') === 'node ' + SKD + 'ci-tests.mjs --mutants --file test-a.mjs --file test-c.mjs', JSON.stringify(kStep(kTwo)));
    check('T1 select: a change reached only by an entry with no mutants, and a change no entry reaches, do not pick it', !kStep(kEmpty) && !kStep(kNone), names(kEmpty) + ' | ' + names(kNone));
    check('T1 select: a change to ci.yml alone (ALL) does not pick the skill changed-parts mutants; the step is in the audit-mutants group (its own job since CI 50558934514)', !kStep(kAll) && (sel.STEPS.find(s => s.name === kName) || {}).group === 'audit-mutants', names(kAll));
    // CI-DIET-2 item 1: a migration-only reach runs the walls without mutants; the walls' own folder keeps them
    const wallsCmd = r => (r.steps.find(s => s.name === 'database walls') || { cmd: [] }).cmd;
    const own = pick(['supabase/tests/run-local.mjs']), both = pick(['supabase/migrations/0001_a.sql', 'supabase/tests/run-local.mjs']);
    check('T1 select: a migration-only change runs the database walls with --changed-migration <that file> and no --no-mutants (CI-DIET-4)', wallsCmd(mig).join(' ').includes('--changed-migration supabase/migrations/0001_a.sql') && !wallsCmd(mig).includes('--no-mutants'), JSON.stringify(wallsCmd(mig)));
    check('T1 select: a change to the walls\' own folder runs them with --jobs 4 and no --changed-migration (CI-DIET-4)', wallsCmd(own).join(' ').includes('--jobs 4') && !wallsCmd(own).includes('--changed-migration'), JSON.stringify(wallsCmd(own)));
    check('T1 select: the walls step runs wall-select.test.mjs in the mutant lists step group (CI-DIET-4)', sel.STEPS.some(s => s.script === 'supabase/tests/wall-select.test.mjs'), 'no step');
    check('T1 select: a change in the walls\' own folder runs them WITH mutants (no --no-mutants), also next to a migration', wallsCmd(own).length > 0 && !wallsCmd(own).includes('--no-mutants') && wallsCmd(both).length > 0 && !wallsCmd(both).includes('--no-mutants'), JSON.stringify({ own: wallsCmd(own), both: wallsCmd(both) }));
    // run-local.mjs: the flag stops the mutant loops, the real migration and the upgrade case still run and still fail the run (UNPROVEN live: no Postgres here)
    const rl = readFileSync(join(REPO_ROOT, 'supabase/tests/run-local.mjs'), 'utf8');
    const iReal = rl.indexOf("real = fresh('real', src);"), iUp = rl.indexOf("const u = upgradeRun('upreal'"), iFlag = rl.indexOf("process.argv.includes('--no-mutants')");
    check('T1 select: run-local --no-mutants skips the three mutant loops, never the real migration or the upgrade case', iFlag > 0 && iReal > 0 && iUp > 0 && /if \(NO_MUTANTS\) break;[^\n]*\n[^\n]*\n[^\n]*UPGRADE|for \(const \[name, a, b\] of upSel\) \{\s*\n\s*if \(NO_MUTANTS\) break;/.test(rl) && /const wallSel = NO_MUTANTS \? \[\]/.test(rl) && /const portSel = \(NO_MUTANTS \|\| CHANGED\.length\) \? \[\]/.test(rl) && !/if \(NO_MUTANTS\)[^\n]*(real|upgradeRun)/.test(rl), 'no-mutants guards not found');
    check('T1 select: in --no-mutants mode a broken real migration or upgrade still counts as failed', /const fail = \(msg, say = true\) => \{ failed\+\+;/.test(rl) && /if \(!\(real\.setup && real\.ok\)\) \{ fail\(/.test(rl) && /if \(!\(u\.setup && u\.ok\)\) \{ fail\(/.test(rl) && /await exitAfterFlush\(failed \? 1 : 0\)/.test(rl), 'failure counters changed');
    // CI-DIET-2 item 8: a failing step keeps every FAIL line, not only the last 40
    const noisy = 'FAIL x: first wall broke\n' + Array.from({ length: 50 }, (_, i) => 'PASS t' + i).join('\n') + '\nnot ok 7 - second\n' + Array.from({ length: 50 }, (_, i) => 'PASS u' + i).join('\n') + '\n';
    const fakeChild = (chunks, code, seen = []) => (exe, args, o) => { seen.push({ args, env: o.env }); const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); setImmediate(async () => { for (const ch of chunks) { c.stdout.emit('data', ch); await new Promise(r => setImmediate(r)); } c.emit('close', code); }); return c; };
    const ranRed = await sel.runSteps({ steps: [{ name: 'noisy', cmd: ['node', 'x.mjs'], postgres: false, npm: null }] }, { repo: tmpdir(), env: {}, spawn: fakeChild([noisy], 1), now: () => 0, out: () => {} });
    const tl = ranRed[0].tail;
    check('T1 select: a failing step shows its FAIL and not ok lines (in order) plus the last 40, no duplicates', tl.includes('FAIL x: first wall broke') && tl.includes('not ok 7 - second') && tl.indexOf('FAIL x: first wall broke') < tl.indexOf('not ok 7 - second') && tl.includes('PASS u49') && new Set(tl).size === tl.length, JSON.stringify(tl.slice(0, 3)) + ' n=' + tl.length);
    // CI-DIET-3: the job log shows a step's output as it comes, with a start line and an end line; the returned rows keep their shape
    const logged = [];
    const ranGreen = await sel.runSteps({ steps: [{ name: 's1', cmd: ['node', 'x.mjs'], postgres: false, npm: null }] }, { repo: tmpdir(), env: {}, spawn: fakeChild(['one\n', 'two\n'], 0), now: () => 0, out: s => logged.push(s) });
    check('T1 select: runSteps prints a start line, the child output chunk by chunk, then an end line (name, PASS, seconds) and returns the same row', JSON.stringify(logged) === JSON.stringify(['step start: s1\n', 'one\n', 'two\n', 'step end: s1 PASS 0.0 s\n']) && JSON.stringify(ranGreen) === JSON.stringify([{ name: 's1', status: 'PASS', seconds: 0, tail: [] }]), JSON.stringify(logged));
    const seenP = [], loggedP = [];
    // TRAIN-1 fix 8: a child killed by a signal (the runner's OOM kill, a timeout) leaves no summary: the step says how the child ended, in the log and in the tail
    const fakeKilled = (exe, args, o) => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); setImmediate(() => { c.stdout.emit('data', 'caught  a\n'); c.emit('close', null, 'SIGKILL'); }); return c; };
    const killedLog = [];
    const ranKilled = await sel.runSteps({ steps: [{ name: 'k', cmd: ['node', 'x.mjs'], postgres: false, npm: null }] }, { repo: tmpdir(), env: {}, spawn: fakeKilled, now: () => 0, out: s => killedLog.push(s) });
    check('T1 select: a child that ends by a signal or a non-zero exit code is named in the log and in the tail (child ended: signal SIGKILL / exit 1)', killedLog.includes('child ended: signal SIGKILL\n') && ranKilled[0].status === 'FAIL' && ranKilled[0].tail.includes('child ended: signal SIGKILL') && logged.join('').indexOf('child ended') === -1 && ranRed[0].tail.includes('child ended: exit 1'), JSON.stringify({ killedLog, tail: ranKilled[0].tail, red: ranRed[0].tail.slice(-2) }));
    const ranParts = await sel.runSteps({ steps: [{ name: 'p', cmd: ['node', 'm.mjs', '--changed', 'a', '--part', '2/9'], changedOnly: true, postgres: false, npm: null }] }, { repo: tmpdir(), env: { KEEP: 'y' }, spawn: fakeChild(['FAIL x\n'], 1, seenP), now: () => 0, out: () => {} });
    check('T1 select: a step runs as ONE child (the parts are the jobs of the ci.yml matrix, not children of one job); a red child makes the step FAIL', seenP.length === 1 && seenP[0].args.join(' ').endsWith('--changed a --part 2/9') && ranParts[0].status === 'FAIL' && ranParts[0].tail.includes('FAIL x'), JSON.stringify({ n: seenP.length }));
    check('T1 select: a new code file with no test and no no-test.tsv row -> UNMAPPED <file>', fresh.unmapped.join() === 'tools/new-thing.mjs' && sel.unmappedLine('tools/new-thing.mjs') === 'UNMAPPED tools/new-thing.mjs: no test reaches it; add it to the graph or to no-test.tsv', JSON.stringify(fresh));
    check('T1 select: a listed file passes; a file only full.yml reaches passes and runs nothing fast', listed.unmapped.length === 0 && listed.listed.join() === 'tools/listed.mjs' && full.unmapped.length === 0 && full.fullOnly.join() === 'tools/crm-map/lib.mjs', JSON.stringify({ listed, full }));
  }

  // ---- T2: omnikom test --changed on a fixture repository
  const repo = mkdtempSync(join(tmpdir(), 'omnikom-select-'));
  try {
    put(repo, { 'tools/icm/index.mjs': "process.exit(0);\n", 'tools/omnikom-cli/test/run.mjs': "import '../lib/a.mjs';\nimport { writeFileSync } from 'node:fs'; writeFileSync('RAN', '1');\n", 'tools/omnikom-cli/lib/a.mjs': 'export const a = 1;\n', 'docs/x.md': '# x\n' });
    git(repo, 'init', '-q', '-b', 'master'); git(repo, 'add', '-A'); git(repo, 'commit', '-qm', 'base');
    git(repo, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
    put(repo, { 'tools/omnikom-cli/lib/a.mjs': 'export const a = 2;\n' }); git(repo, 'commit', '-qam', 'change');
    const list = await cli(['test', '--changed', '--list'], ENV, { repo });
    const ranByList = existsSync(join(repo, 'RAN'));
    const green = await cli(['test', '--changed'], ENV, { repo });
    rmSync(join(repo, 'RAN'), { force: true });
    put(repo, { 'tools/omnikom-cli/test/run.mjs': "import '../lib/a.mjs';\nconsole.log('broken on purpose'); process.exit(1);\n" }); git(repo, 'commit', '-qam', 'break');
    const red = await cli(['test', '--changed'], ENV, { repo });
    const usage = await cli(['test', '--changed', 'extra'], ENV, { repo });
    const usage2 = await cli(['test', '--changed', '--base'], ENV, { repo });
    const usage3 = await cli(['test', '--changed', '--group', 'nope'], ENV, { repo });
    const gCli = await cli(['test', '--changed', '--group', 'cli', '--list'], ENV, { repo });
    const gDep = await cli(['test', '--changed', '--group', 'secrets'], ENV, { repo });
    check('T2 --group: an unknown group exits 2; a group lists only its own steps; a group nothing reaches prints SKIP and exits 0', usage3.exit === 2 && gCli.exit === 0 && /RUN  CLI unit tests/.test(gCli.stdout) && !/RUN  ICM/.test(gCli.stdout) && gDep.exit === 0 && /SKIP secrets/.test(gDep.stdout), usage3.all.slice(0, 200) + gCli.all.slice(0, 200) + gDep.all.slice(0, 200));
    check('T2 test --changed --list: prints the selection and runs nothing', list.exit === 0 && /RUN  CLI unit tests/.test(list.stdout) && /RUN  ICM index is fresh/.test(list.stdout) && !ranByList, list.all.slice(0, 400));
    check('T2 test --changed: one line per step PASS|FAIL|SKIP <step> <seconds>, then a total; exit 0 when all pass', green.exit === 0 && /^PASS CLI unit tests \d+\.\d$/m.test(green.stdout) && /^SKIP .+ 0\.0$/m.test(green.stdout) && /^total: 3 ran, 3 PASS, 0 FAIL/m.test(green.stdout), green.all.slice(0, 400));
    check('T2 test --changed: exit 1 when one step fails, its output shown', red.exit === 1 && /^FAIL CLI unit tests \d+\.\d$/m.test(red.stdout) && /broken on purpose/.test(red.stdout), red.all.slice(0, 400));
    check('T2 test --changed: exit 2 on a usage error (a stray word, --base with no ref)', usage.exit === 2 && usage2.exit === 2 && usage3.exit === 2, JSON.stringify([usage.exit, usage2.exit]));
  } finally { rmSync(repo, { recursive: true, force: true }); }

  // ---- GATE1 (HEAD 2026-12-22): a changed file no test reaches is said aloud; a data or config file is red; documents pass with NO TEST REACHES
  if (!sel.__error) {
    const g = { ...tree, '.gitleaks.toml': 'x\n', 'data/untested.json': '{}', 'data/read.json': '{}', 'data/listed.toml': 'x', 'docs/p.png': 'x', 'docs/d.mmd': 'graph TD\n', 'docs/page.html': '<p>', 'docs/read.md': '# r\n', 'tools/t/lib.mjs': 'export {};\n', 'tools/t/util.mjs': 'export {};\n',
      'tools/migration-lint/test/run.mjs': "import { readFileSync } from 'node:fs';\nreadFileSync('data/read.json');\nreadFileSync('docs/read.md');\n" };
    const gs = memSource(g), gg = G.buildGraph(gs);
    const gNo = sel.parseNoTest('path\towner\twhy\ndata/listed.toml\tPLATFORM\tby hand\ntools/t/why.test.mjs\tPLATFORM\tits code moved\n');
    const old = { 'tools/t/lib.test.mjs': "import './lib.mjs';\n", 'tools/t/why.test.mjs': "import './lib.mjs';\n", 'tools/t/gone.test.mjs': "import './gone.mjs';\nimport './util.mjs';\n", 'tools/t/test/all.test.mjs': "import '../old.mjs';\n" };
    const pk = (changed, o = {}) => sel.select({ changed, graph: gg, source: gs, noTest: gNo, before: p => old[p] ?? null, ...o });
    const j = v => JSON.stringify(v), um = r => r.unmapped.join(), dt = r => (r.deletedTests || []).join(), un = r => (r.unreached || []).join();
    const toml = pk(['.gitleaks.toml']), js = pk(['data/untested.json']), mix = pk(['data/untested.json', 'tools/omnikom-cli/lib/x.mjs']);
    check('GATE1 data: .gitleaks.toml alone, an untested .json alone and one beside a tested code file are each UNMAPPED', um(toml) === '.gitleaks.toml' && um(js) === 'data/untested.json' && um(mix) === 'data/untested.json' && mix.steps.some(s => s.name === 'CLI unit tests'), j([um(toml), um(js), um(mix)]));
    const read = pk(['data/read.json']), lst = pk(['data/listed.toml']), html = pk(['docs/page.html']);
    check('GATE1 data: a data file a test reads is tested; one on no-test.tsv passes; an .html page is no document and is UNMAPPED', um(read) === '' && read.steps.some(s => s.name === 'Migration lint tests') && um(lst) === '' && lst.listed.join() === 'data/listed.toml' && um(html) === 'docs/page.html', j([um(read), um(lst), um(html)]));
    const docs = pk(['docs/a.md', 'docs/p.png']), tmd = pk(['docs/read.md']), dmix = pk(['docs/a.md', 'tools/omnikom-cli/lib/x.mjs']);
    check('GATE1 documents: untested .md and pictures are listed, pass, and are marked documents-only', um(docs) === '' && un(docs) === 'docs/a.md,docs/p.png' && docs.docsOnly === true, j([um(docs), un(docs), docs.docsOnly]));
    check('GATE1 documents: a tested .md runs its tests and is not listed; beside tested code an untested .md is listed but the diff is not documents-only', un(tmd) === '' && tmd.docsOnly === false && tmd.steps.some(s => s.name === 'Migration lint tests') && un(dmix) === 'docs/a.md' && dmix.docsOnly === false, j([un(tmd), tmd.docsOnly, un(dmix), dmix.docsOnly]));
    const mmd = pk(['docs/d.mmd']);
    check('GATE1 documents: a .mmd diagram is a document: it passes and is named', um(mmd) === '' && un(mmd) === 'docs/d.mmd' && mmd.docsOnly === true, j([um(mmd), un(mmd), mmd.docsOnly]));
    const lone = pk(['tools/t/lib.test.mjs']);
    check('GATE1 deleted: a deleted test file whose code is still here is red', dt(lone) === 'tools/t/lib.test.mjs', j(lone.deletedTests));
    const withCode = pk(['tools/t/gone.test.mjs', 'tools/t/gone.mjs']), dirT = pk(['tools/t/test/all.test.mjs', 'tools/t/old.mjs']), why = pk(['tools/t/why.test.mjs']);
    check('GATE1 deleted: not red when the code it tested goes in the same change (by its name, or every file it imports) or no-test.tsv gives the reason', dt(withCode) === '' && dt(dirT) === '' && dt(why) === '', j([dt(withCode), dt(dirT), dt(why)]));
    const moved = pk(['tools/t/lib.test.mjs', 'tools/new-thing.mjs'], { moved: new Map([['tools/t/lib.test.mjs', 'tools/t/test/lib.test.mjs']]) });
    const mod = pk(['tools/t/gone.mjs']);
    // review: ways to lose a test and stay green
    const cut = text => { const s2 = memSource({ ...g, 'tools/t/lib.test.mjs': text }); return dt(pk(['tools/t/lib.test.mjs'], { graph: G.buildGraph(s2), source: s2 })); };
    check('GATE1 deleted: a test file left empty, or with only comments in it, is a deleted test; one that still holds code is not', cut('') === 'tools/t/lib.test.mjs' && cut('// later\n/* a\n b */\n') === 'tools/t/lib.test.mjs' && cut("import './lib.mjs';\n") === '', j([cut(''), cut('// later\n/* a\n b */\n'), cut("import './lib.mjs';\n")]));
    old['tools/t/test/run.mjs'] = "import '../lib.mjs';\n"; old['tools/proven-guard.mjs'] = 'export {};\n';
    const runName = pk(['tools/t/test/run.mjs', 'tools/other/run.mjs']);
    check('GATE1 deleted: a deleted test/run.mjs is not excused by a deleted run.mjs of another tool', dt(runName) === 'tools/t/test/run.mjs', dt(runName));
    const gateGone = pk(['tools/proven-guard.mjs']);
    check('GATE1 deleted: the script of a step is a test whatever its name: deleted while its STEPS row stays, it is red', dt(gateGone) === 'tools/proven-guard.mjs', dt(gateGone));
    check('GATE1 deleted: a moved test is not a deleted one; a deleted module is printed, not red', dt(moved) === '' && dt(mod) === '' && um(mod) === '' && (mod.deleted || []).join() === 'tools/t/gone.mjs' && mod.docsOnly === false, j([dt(moved), dt(mod), mod.deleted]));
  }

  // ---- GATE1: omnikom test --changed says it and exits by it
  if (!sel.__error) {
    const r1 = mkdtempSync(join(tmpdir(), 'omnikom-gate1-'));
    try {
      put(r1, { 'tools/icm/index.mjs': 'process.exit(0);\n', '.gitleaks.toml': 'a\n', 'docs/n.md': '# n\n', 'tools/t/lib.mjs': 'export {};\n', 'tools/t/lib.test.mjs': "import './lib.mjs';\n// one\n// two\n// three\n", 'tools/t/two.test.mjs': "import './lib.mjs';\n" });
      git(r1, 'init', '-q', '-b', 'master'); git(r1, 'add', '-A'); git(r1, 'commit', '-qm', 'base');
      const base = () => git(r1, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
      const step = async (files, args = []) => { base(); if (files) { put(r1, files); git(r1, 'add', '-A'); git(r1, 'commit', '-qm', 'c'); } return cli(['test', '--changed', ...args], ENV, { repo: r1 }); };
      const show = r => r.exit + ' ' + r.all.slice(-500);
      const none = await step(null);
      check('GATE1 cli: an empty diff is red and says NOTHING CHANGED', none.exit === 1 && /NOTHING CHANGED/.test(none.stdout), show(none));
      const cfg = await step({ '.gitleaks.toml': 'b\n' });
      check('GATE1 cli: a config file no test reaches exits 1 with its UNMAPPED line', cfg.exit === 1 && /^UNMAPPED \.gitleaks\.toml:/m.test(cfg.stdout), show(cfg));
      const doc = await step({ 'docs/n.md': '# n2\n' });
      check('GATE1 cli: a document-only diff exits 0 and says NO TEST REACHES on its own line and on the total line', doc.exit === 0 && /^NO TEST REACHES: docs\/n\.md$/m.test(doc.stdout) && /^total: .*ONLY DOCUMENTS, NO TEST REACHES: docs\/n\.md$/m.test(doc.stdout), show(doc));
      const row = await step({ 'data/by-hand.toml': 'x\n', 'tools/omnikom-cli/no-test.tsv': 'path\towner\twhy\ndata/by-hand.toml\tPLATFORM\tby hand\n', '.github/workflows/full.yml': 'jobs:\n  night:\n    steps:\n      - run: node tools/night/run.mjs\n', 'tools/night/run.mjs': 'process.exit(0);\n' });
      const night = await step({ 'data/by-hand.toml': 'y\n', 'tools/night/run.mjs': 'process.exit(0); // 2\n' });
      check('GATE1 cli: a file only full.yml tests and a file excused by no-test.tsv pass, and each is named', night.exit === 0 && /^TESTED ONLY BY full\.yml: tools\/night\/run\.mjs$/m.test(night.stdout) && /^NOT TESTED, reason in no-test\.tsv: data\/by-hand\.toml$/m.test(night.stdout), row.exit + ' / ' + show(night));
      await step({ 'docs/n.md': '# n2b\n' });
      const other = await cli(['test', '--changed', '--group', 'cli'], ENV, { repo: r1 }), gates = await cli(['test', '--changed', '--group', 'gates'], ENV, { repo: r1 });
      check('GATE1 cli: only the gates job (and a run with no group) says NO TEST REACHES', other.exit === 0 && !/NO TEST REACHES/.test(other.stdout) && /NO TEST REACHES: docs\/n\.md/.test(gates.stdout), show(other) + ' / ' + show(gates));
      base(); git(r1, 'mv', 'tools/t/lib.test.mjs', 'tools/t/moved.test.mjs'); git(r1, 'commit', '-qm', 'mv');
      const mv = await cli(['test', '--changed'], ENV, { repo: r1 });
      check('GATE1 cli: a renamed test file is not a deleted one', !/DELETED-TEST/.test(mv.stdout), show(mv));
      base(); git(r1, 'rm', '-q', 'tools/t/two.test.mjs'); git(r1, 'commit', '-qm', 'rm');
      const rm = await cli(['test', '--changed'], ENV, { repo: r1 });
      check('GATE1 cli: a deleted test whose code stays exits 1 with DELETED-TEST', rm.exit === 1 && /^DELETED-TEST tools\/t\/two\.test\.mjs:/m.test(rm.stdout), show(rm));
      const bad = await step({ 'tools/icm/index.mjs': 'process.exit(1);\n' });
      const badDoc = await step({ 'docs/n.md': '# n3\n' });
      check('GATE1 cli: a document-only diff with a failing cheap gate is red', badDoc.exit === 1 && /NO TEST REACHES: docs\/n\.md/.test(badDoc.stdout) && /^FAIL ICM index/m.test(badDoc.stdout), show(badDoc) + bad.exit);
    } finally { rmSync(r1, { recursive: true, force: true }); }
  }

  // the real tree (T3, T8): the working tree's graph, built once
  const git0 = { cwd: REPO_ROOT };
  const { makeGit } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'git.mjs')).href);
  const rg = makeGit(REPO_ROOT);
  const realSrc = sel.laptopSource ? sel.laptopSource(rg, REPO_ROOT) : G.workingTreeSource(rg, REPO_ROOT);
  const realGraph = G.buildGraph(realSrc);
  const entries = G.entryPoints(realGraph, realSrc);

  // ---- T11 (permanent): every test file a job of ci.yml or full.yml runs by list, by name or by its own discovery, alone, picks the step that runs it
  if (!sel.__error) {
    const SK = 'skills/programmatic-enterprise-web-performance/scripts/';
    const noTest11 = sel.parseNoTest(realSrc.read(sel.NO_TEST) || '');
    const pickReal = f => sel.select({ changed: [f], graph: realGraph, source: realSrc, noTest: noTest11, entries });
    const want = [];
    try { for (const e of JSON.parse(realSrc.read(SK + 'ci-tests.json') || '[]')) want.push([SK + e.file, 'Search skill tests']); } catch { /* a bad list is its own failure below */ }
    for (const f of realGraph.files) if (/^apps\/dashboard\/.+\.test\.tsx?$/.test(f)) want.push([f, 'Dashboard tests']);
    for (const f of (sel.databaseReach ? sel.databaseReach(realSrc.read('tools/omnikom-cli/test/run.mjs') || '') : [])) want.push([f, 'CLI database tests']);
    for (const s of sel.STEPS) if (s.script && s.owns !== 'db' && realGraph.fileSet.has(s.script)) want.push([s.script, s.name]);
    const miss = want.filter(([f, n]) => !pickReal(f).steps.some(s => s.name === n)).map(([f, n]) => `MISS ${f} -> ${n}`);
    check(`T11 every test file a job runs: a change to it alone picks its step (${want.length} files, ${miss.length} miss)`, want.length > 20 && miss.length === 0, miss.slice(0, 8).join(' | '));
  } else check('T11 every test file a job runs: lib/select.mjs loads', false, sel.__error);

  // ---- MIG1 (HEAD 2026-12-22 10:24): the real folder's lint, which holds the landed record, is picked for any migration, the record and the check
  if (!sel.__error) {
    const noTestM = sel.parseNoTest(realSrc.read(sel.NO_TEST) || '');
    const LINT = 'Migration lint (the real folder)';
    const picks = changed => sel.select({ changed, graph: realGraph, source: realSrc, noTest: noTestM, entries }).steps.some(s => s.name === LINT);
    const M26 = 'supabase/migrations/20990101000001_changed_one.sql';   // made-up names: a real one would add a read edge from this test to it
    const one = [M26, 'supabase/migrations/20990101000000_deleted_one.sql', 'tools/migration-lint/landed.tsv', 'tools/migration-lint/lib/landed.mjs', 'tools/migration-lint/lint.mjs', 'tools/omnikom-cli/lib/ci-base.mjs'];
    const missed = one.filter(f => !picks([f]));
    check('MIG1 select: a change to a migration (deleted too), to the record or to the check itself picks the migration lint', missed.length === 0, missed.join(' '));
    check('MIG1 select: a train-shaped diff with one migration among many files picks the migration lint; one without does not', picks(['docs/none-x.md', 'work/none-x.md', 'archive/none-x.md', M26, 'tools/none-x/x.mjs']) && !picks(['docs/none-x.md', 'work/none-x.md', 'tools/none-x/x.mjs']), 'picks wrong');
    // HEAD 2026-12-22 11:01: his restore of migration 26 (bddd615e, one .sql file) was green in CI with T-I3 red: T-I3 and T-I5 git-grep the whole tree, so any file can break them
    const scanStep = changed => sel.select({ changed, graph: realGraph, source: realSrc, noTest: noTestM, entries }).steps.find(s => s.cmd.join(' ').startsWith('node tools/kit/test/run.mjs --only '));
    const anyFile = [[M26], ['docs/none-x.md'], ['work/none-x.md'], ['factory/none-x.json'], ['tools/none-x/x.mjs']].filter(c => !scanStep(c));
    check('MIG1 select: every change picks the kit tests that scan the whole tree, a one-migration change like bddd615e too', anyFile.length === 0, anyFile.join(' '));
    const kitText = realSrc.read('tools/kit/test/icm-work.test.mjs') || '', ids = kitText.split(/\{ id: '/).slice(1).filter(b => /\['-C', REPO, 'grep'/.test(b)).map(b => b.slice(0, b.indexOf("'")));
    const ran = ((scanStep(['docs/none-x.md']) || { cmd: [] }).cmd.at(-1) || '').split(',');
    check(`MIG1 select: that step runs each test of icm-work.test.mjs that greps the repository (${ids.join(' ')})`, ids.length >= 2 && ids.every(i => ran.includes(i)), 'step runs ' + ran.join(' '));
  } else check('MIG1 select: lib/select.mjs loads', false, sel.__error);

  // ---- GATE1 (HEAD 2026-12-22 11:50): the seven tests that read the whole tree run on every change
  if (!sel.__error) {
    const got = sel.select({ changed: ['docs/none-x.md'], graph: realGraph, source: realSrc, entries }).steps.map(s => s.cmd[1].split('/').pop());
    const miss = ['client-names', 'google-typed-guard', 'google-warm-guard', 'business-shape', 'browse-like-person', 'open-plain', 'psql-argv'].filter(n => !got.includes(`test-${n}.mjs`));
    check('GATE1 select: every change picks the seven tests that read the whole tree', miss.length === 0, miss.join(' '));
  }

  // ---- GATE1 (CI 51159027351): a step added to the engine's pipeline.json turned the dashboard's run-order test red, and no job of that change had run it
  if (!sel.__error) {
    const { read, miss } = dashboardReadMisses(sel, realGraph, realSrc, entries);
    check(`GATE1 select: a change to a file outside apps/dashboard that the dashboard's tests or build read picks the Dashboard tests (${read.length} read, ${miss.length} miss)`, read.some(f => f.endsWith('/pipeline.json')) && read.length > 15 && miss.length === 0, miss.join(' '));
  }

  // ---- GATE1 (CI 51160299246): the unit mutants were picked without the Dashboard tests, whose script installs the packages, and died in 0.0 s with MODULE_NOT_FOUND
  if (!sel.__error) {
    const { count, miss } = await dashboardInstallMisses(sel, G, realSrc.read('apps/dashboard/scripts/ci.mjs') || '');
    check(`GATE1 select: every dashboard step installs the dashboard's packages before it runs (${count} steps)`, count >= 4 && miss.length === 0, miss.join(' | '));
    const need = await programNeedMisses(sel, realGraph, realSrc);
    check('GATE1 select: a step that needs gitleaks declares it, and the pinned copy is fetched before the step; a refused download is the step\'s red with its reason (CI 51174604997)', need.length === 0, need.join(' | '));
  }

  // ---- T3: entryPoints reads full.yml, matrix include commands included
  const fakeEntries = G.entryPoints(G.buildGraph(memSource(tree)), memSource(tree));
  const crm = fakeEntries.find(e => e.label === 'job crm');
  check('T3 entryPoints: a full.yml matrix include entry (id crm, command: node tools/crm-map/lib.mjs) is a job root', !!crm && crm.reach.has('tools/crm-map/lib.mjs'), fakeEntries.map(e => e.label).join());
  const shard1 = entries.find(e => e.label === 'job cli-mutants-1'), fn1 = entries.find(e => e.label === 'job functions-mutants-1');
  check('T3 entryPoints: full.yml matrix entries are job roots; impact of land.mjs still names the CLI mutant shards', !!shard1 && shard1.reach.has('tools/omnikom-cli/commands/land.mjs') && !!fn1 && entries.filter(e => /^job cli-mutants-\d+$/.test(e.label)).length === 30, entries.map(e => e.label).join(',').slice(0, 300));

  // ---- T12 (CI-DIET-GATES): OMNIKOM_CI_FULL=1 treats every group, every mutant part and every row as changed
  {
    const fx = { 'a/one.mjs': 'export {};\n', 'a/two.mjs': 'export {};\n', 'a/mut.mjs': 'export {};\n' };
    const fsrc = memSource(fx), fg = G.buildGraph(fsrc);
    const fsteps = [{ name: 'one', script: 'a/one.mjs', args: [] }, { name: 'pg', script: 'a/two.mjs', args: [], postgres: true }, { name: 'mut', script: 'a/mut.mjs', args: [], changedOnly: true }];
    const quiet = sel.select({ changed: [], graph: fg, source: fsrc, steps: fsteps });
    const fullSel = sel.select({ changed: [], graph: fg, source: fsrc, steps: fsteps, full: true });
    check('T12 select: full = true picks every step, the postgres step and the mutants (all rows, no --changed); no flag picks none',
      quiet.steps.length === 0 && fullSel.steps.map(s => s.name).join() === 'one,pg,mut' && fullSel.steps[2].cmd.join(' ') === 'node a/mut.mjs' && fullSel.all === 'OMNIKOM_CI_FULL=1', JSON.stringify([quiet.steps.length, fullSel.steps.map(s => s.cmd.join(' ')), fullSel.all]));
    const fenv = { ...ENV, OMNIKOM_CI_FULL: '1' };
    const lp = await cli(['test', '--changed', '--list', '--group', 'cli', '--part', '2/9'], fenv, { repo: REPO_ROOT });
    const lg = await cli(['test', '--changed', '--list', '--group', 'factory'], fenv, { repo: REPO_ROOT });
    check('T12 OMNIKOM_CI_FULL=1 lists every group, every mutant part and every row',
      /every fast step: OMNIKOM_CI_FULL=1/.test(lp.all) && /RUN  CLI changed-parts mutants  node tools\/omnikom-cli\/test\/mutate\.mjs --part 2\/9 /.test(lp.all) && !/--changed /.test(lp.all) && /RUN  Factory tests/.test(lg.all) && !/SKIP factory/.test(lg.all), (lp.all + lg.all).slice(0, 500));
    // CI 50558934514: the audit job ran 13.6 min of tests, then 16.2 min of test-ci-tests.mjs's 48 seeded faults (a ci-tests.json change) and was cut at its 30-min limit.
    // The search skill changed-parts mutants run in their own job, audit-mutants (as the CLI ones run in cli-mutants); every mutant kept, no limit raised.
    const la = await cli(['test', '--changed', '--list', '--group', 'audit'], fenv, { repo: REPO_ROOT });
    const lm = await cli(['test', '--changed', '--list', '--group', 'audit-mutants'], fenv, { repo: REPO_ROOT });
    check('T13 groups: the audit job leaves "Search skill changed-parts mutants" to its own job audit-mutants, which runs that step and no other',
      la.exit === 0 && /RUN  Search skill tests/.test(la.all) && !/Search skill changed-parts mutants/.test(la.all)
      && lm.exit === 0 && /RUN  Search skill changed-parts mutants  node \S*ci-tests\.mjs --mutants/.test(lm.all) && (lm.all.match(/^RUN  /gm) || []).length === 1, (la.all.slice(0, 300) + ' || ' + lm.all.slice(0, 300)));
  }

  // ---- T14 speed (UNIFY fix-t14): buildGraph scans each distinct text once per process; the memo must key on the text and the extension, never on the path alone
  {
    const gt = { 'd/b.mjs': 'export {};\n', 'd/c.mjs': 'export {};\n' };
    const imp = (path, text) => { const g = G.buildGraph(memSource({ ...gt, [path]: text })); return [...(g.imports.get(path) || [])].join(); };
    const t1 = "import './b.mjs';\n", t2 = "import './c.mjs';\n";
    const r = [imp('d/a.mjs', t1), imp('d/a.mjs', t2), imp('d/a.mjs', t1), imp('d/a.json', t1)];
    check('T14 speed: the graph scan memo keys on text and extension: one path with two texts gives each its own imports, the same text again the same, a .json holds none', r.join('|') === 'd/b.mjs|d/c.mjs|d/b.mjs|', JSON.stringify(r));
  }

  // ---- T14 (UNIFY fix-auditmutants2; CI 50566871148: the one audit-mutants job ran every reached file and hit its 30-min limit, test-ci-tests.mjs alone 22.8 min):
  // the search skill changed-parts mutants run as SKILL_PARTS parts; the parts together run every reached mutant exactly once and no part is planned over its budget
  if (!sel.planSkillParts || !sel.readSkillSeconds || !(sel.SKILL_PARTS > 0)) check('T14 skill parts: lib/select.mjs exports SKILL_PARTS, readSkillSeconds and planSkillParts', false, sel.__error || 'not exported');
  else {
    const SKD = join(REPO_ROOT, 'skills', 'programmatic-enterprise-web-performance', 'scripts');
    const mfiles = JSON.parse(readFileSync(join(SKD, 'ci-tests.json'), 'utf8')).filter(e => e.mutants.length).map(e => e.file);
    const secs = sel.readSkillSeconds(readFileSync(join(REPO_ROOT, sel.SKILL_SECONDS), 'utf8'));
    const want = mfiles.flatMap(f => { const s = (secs.get(f) || { slices: 1 }).slices; return s > 1 ? Array.from({ length: s }, (_, k) => f + ' ' + (k + 1) + '/' + s) : [f]; });
    const onceOf = keys => { const n = new Map(); for (const k of keys) n.set(k, (n.get(k) || 0) + 1); return want.length === n.size && want.every(k => n.get(k) === 1); };
    const plan = sel.planSkillParts(mfiles, secs, sel.SKILL_PARTS);
    const loads = plan.map(p => Math.round(p.load));
    check('T14 skill parts: the plan of every mutant file of ci-tests.json (' + mfiles.length + ' files) puts each file, or each slice j/s of a sliced file, in exactly one of the ' + sel.SKILL_PARTS + ' parts',
      plan.length === sel.SKILL_PARTS && onceOf(plan.flatMap(p => p.units.map(u => u.file + (u.slice ? ' ' + u.slice : '')))), JSON.stringify(plan.map(p => p.units.length)));
    check('T14 skill parts: no part of that plan is over SKILL_PART_BUDGET_S (' + sel.SKILL_PART_BUDGET_S + ' s) and no unit over SKILL_UNIT_MAX_S (a slow file is sliced)',
      Math.max(...loads) <= sel.SKILL_PART_BUDGET_S && plan.every(p => p.units.every(u => u.seconds <= sel.SKILL_UNIT_MAX_S)), JSON.stringify(loads));
    // the real commands: under OMNIKOM_CI_FULL=1 (every mutant file reached) part k of SKILL_PARTS names its units and runs them by --file / --slice; together every unit once
    const fe = { ...ENV, OMNIKOM_CI_FULL: '1' }, got = [], bad = [];
    for (let k = 1; k <= sel.SKILL_PARTS; k++) {
      const lp = await cli(['test', '--changed', '--list', '--group', 'audit-mutants', '--part', k + '/' + sel.SKILL_PARTS], fe, { repo: REPO_ROOT });
      const run = (lp.all.split('\n').find(l => /^RUN  Search skill changed-parts mutants  /.test(l)) || '').replace(/\s+\[postgres\]\s*$/, '').trim().split(/\s+/);
      const named = new RegExp('^part ' + k + '/' + sel.SKILL_PARTS + ': \\d+ of ' + mfiles.length + " reached files' units, planned \\d+ s of " + sel.SKILL_PART_BUDGET_S + ' s: ', 'm').test(lp.all);
      if (lp.exit !== 0 || !named) { bad.push(k + ': exit ' + lp.exit + ' ' + lp.all.slice(0, 160)); continue; }
      const files = run.flatMap((a, x) => (run[x - 1] === '--file' ? [a] : [])), sl = run.flatMap((a, x) => (run[x - 2] === '--slice' ? [run[x - 1] + ' ' + a] : []));
      got.push(...files.filter(f => !sl.some(s => s.startsWith(f + ' '))), ...sl);
    }
    check('T14 skill parts: test --changed --group audit-mutants --part k/' + sel.SKILL_PARTS + ' (k = 1..' + sel.SKILL_PARTS + ', every file reached) names its units, and the RUN lines together start every file or slice exactly once', bad.length === 0 && onceOf(got), bad.join(' | ').slice(0, 400) || JSON.stringify(got.length));
    const one = await cli(['test', '--changed', '--list', '--group', 'audit-mutants', '--part', '1/1'], fe, { repo: REPO_ROOT });
    check('T14 skill parts: a part planned over the budget (every file in 1 part) is red with a PART-BUDGET line', one.exit !== 0 && /^PART-BUDGET part 1\/1: planned \d+ s is over the budget of /m.test(one.all), one.all.slice(0, 300));
    // a sliced file: its slices' --list-mutants names together are its whole mutant list, each once (the real test file, no mutant run)
    const sliceBad = [];
    for (const [f, r] of secs) {
      if (r.slices < 2) continue;
      const ids = a => { const o = spawnSync(process.execPath, [join(SKD, f), '--mutants', ...a, '--list-mutants'], { encoding: 'utf8', timeout: 60000 }); const m = /^mutant slice \S+ of \S+: \d+ of (\d+) mutants: (.*)$/m.exec(o.stdout || ''); return o.status === 0 && m ? { n: Number(m[1]), ids: m[2].trim().split(' ').filter(Boolean) } : null; };
      const whole = ids([]), cut = Array.from({ length: r.slices }, (_, k) => ids(['--mutant-slice', (k + 1) + '/' + r.slices]));
      const flat = cut.flatMap(c => (c ? c.ids : []));
      if (!whole || whole.ids.length !== whole.n || cut.some(c => !c) || flat.length !== whole.n || new Set(flat).size !== whole.n || !whole.ids.every(i => flat.includes(i))) sliceBad.push(f + ': ' + JSON.stringify([whole && whole.n, cut.map(c => c && c.ids.length)]));
    }
    check('T14 skill parts: each sliced file of the seconds table runs, over its slices 1..s, every one of its mutants exactly once (--mutant-slice j/s --list-mutants)', [...secs.values()].some(r => r.slices > 1) && sliceBad.length === 0, sliceBad.join(' | '));
  }

  // ---- FULL-SWEEP-PART: every mutate.mjs command select emits under OMNIKOM_CI_FULL=1 is one mutate.mjs's own argument check accepts (run 48540434225: 'mutate: --part needs --changed')
  {
    const fe = { ...ENV, OMNIKOM_CI_FULL: '1' };
    const bad = [];
    let n = 0;
    for (let i = 1; i <= 9; i++) {
      const lp = await cli(['test', '--changed', '--list', '--group', 'cli', '--part', i + '/9'], fe, { repo: REPO_ROOT });
      const m = /node tools\/omnikom-cli\/test\/mutate\.mjs( [^\r\n]*?)?(?:\s+\[postgres\])?\s*$/m.exec(lp.all.split('\n').find(l => /RUN  CLI changed-parts mutants/.test(l)) || '');
      if (!m) { bad.push(i + ': no mutate command in ' + lp.all.slice(0, 120)); continue; }
      n++;
      const args = (m[1] || '').trim().split(/\s+/).filter(Boolean);
      const r = spawnSync(process.execPath, [join(CLI_ROOT, 'test', 'mutate.mjs'), '--list', ...args], { encoding: 'utf8', timeout: 90000, env: { ...process.env, OMNIKOM_REPO_ROOT: REPO_ROOT } });
      if (r.status !== 0 || /needs --changed/.test(String(r.stdout) + String(r.stderr))) bad.push(i + ': exit ' + r.status + ' ' + String(r.stdout).slice(0, 80));
    }
    check('full sweep contract: each mutate.mjs command select emits under OMNIKOM_CI_FULL=1 (parts 1 to 9) is accepted by mutate.mjs', n === 9 && bad.length === 0, bad.join(' | '));
  }

  // ---- T4: ci.yml shape (9 jobs named as the ruleset requires); omnikom ci runs a job
  const ciText = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const CI = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'ci.mjs')).href);
  const wfAll = CI.parseWorkflow(ciText);
  check('T12 ci.yml: the workflow_dispatch input full (boolean, default false) is read by ci.mjs and sets OMNIKOM_CI_FULL for every job',
    !!wfAll.dispatchInputs && JSON.stringify(wfAll.dispatchInputs.full) === '{"type":"boolean","default":"false"}' && wfAll.topKeys.includes('env') && /\nenv:\n  OMNIKOM_CI_FULL: \$\{\{ inputs\.full && '1' \|\| '' \}\}\n/.test(ciText), JSON.stringify(wfAll.dispatchInputs));
  const wf = { ...wfAll, jobs: wfAll.jobs.filter(j => !j.matrix) };   // the 9 required jobs; the two parts matrices (cli-mutants, audit-mutants) have their own checks (T9)
  const lastRun = j => String((j.steps[j.steps.length - 1] || {}).run || '').trim();
  check('T4 ci.yml: 9 required jobs, every step in ci.mjs ROWS, no if:, Deno only in gates, each job ends with omnikom test --changed --group <its id>; audit-mutants is a parts matrix',
    wf.jobs.length === 9 && wfAll.jobs.some(j => j.id === 'audit-mutants' && j.matrix) && wf.jobs.every(j => j.steps.every(s => CI.rowOf && CI.rowOf(s.name) && !s.if) && lastRun(j) === 'node tools/omnikom-cli/omnikom.mjs test --changed --group ' + j.id && j.steps.some(s => s.name === 'Set up Deno') === (j.id === 'gates')) && /concurrency:\n  group: ci-\$\{\{ github\.ref \}\}\n  cancel-in-progress: true/.test(ciText),
    JSON.stringify(wf.jobs.map(j => [j.id, j.steps.length, lastRun(j).slice(-30)])).slice(0, 400));
  const ciRoot = mkdtempSync(join(tmpdir(), 'omnikom-ciroot-'));
  try {
    // Deno and the pinned tool downloads need the machine: the copy keeps the gates job and leaves out Set up Deno; every other step runs as written
    const gatesOnly = ciText.replace(/      - name: Set up Deno\n(?:        .*\n)+?(?=      - name)/, '');
    put(ciRoot, { '.github/workflows/ci.yml': gatesOnly, 'tools/omnikom-cli/omnikom.mjs': "console.log('stub test --changed: ' + process.argv.slice(2).join(' '));\n" });
    const r = await cli(['ci', '--root', ciRoot, '--json', '--job', 'departments'], ENV, {});
    const job = r.json && r.json.data && r.json.data.jobs && r.json.data.jobs[0];
    const last = job && job.steps[job.steps.length - 1];
    check('T4 omnikom ci: runs one job locally; its test step is mapped and PASSes', !!last && last.name === 'Test what this push touches' && last.status === 'PASS', JSON.stringify(job ? job.steps.filter(s => s.status !== 'PASS').map(s => [s.name, s.status, s.lines.slice(-2)]) : r.all.slice(0, 300)).slice(0, 500));
  } finally { rmSync(ciRoot, { recursive: true, force: true }); }

  // ---- T5: land / pre-push verdict on the 9-job ci.yml; full.yml never read
  const { ciVerdict, matrixNames } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'ghrun.mjs')).href);
  const sel0 = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'select.mjs')).href);
  const names = matrixNames(ciText);   // the 9 required names plus one name per part of the matrix
  const SHA = 'b'.repeat(40);
  const gh = makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names) } }));
  const v = await ciVerdict({ gh }, { repo: 'o/r', sha: SHA, jobNames: names });
  const vRed = await ciVerdict({ gh: makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names, { [names[0]]: 'failure' }) } })) }, { repo: 'o/r', sha: SHA, jobNames: names });
  check('T5 verdict: a commit whose ci.yml has 9 required jobs and the two parts matrices is green on all of them, red when one fails; gh is asked for ci.yml only, never full.yml',
    names.length === 9 + sel0.CHANGED_PARTS + sel0.SKILL_PARTS && v.state === 'green' && new RegExp(names.length + ' of ' + names.length + ' jobs success').test(v.lines[0]) && vRed.state === 'red' && gh.calls.every(a => !a.includes('full.yml')) && gh.calls.some(a => a.includes('ci.yml')), JSON.stringify({ names: names.length, v: v.lines }));
  const NP = sel0.CHANGED_PARTS, part3 = names.find(n => n.endsWith(' part 3 of ' + NP));
  const vCut = await ciVerdict({ gh: makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names, { [part3]: 'cancelled' }) } })) }, { repo: 'o/r', sha: SHA, jobNames: names });
  check('T5 verdict: a cut or cancelled part of the matrix is red and the line names the part', vCut.state === 'red' && vCut.lines.some(l => l.includes(part3 + '  cancelled')), JSON.stringify(vCut.lines));
  const vMiss = await ciVerdict({ gh: makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names.filter(n => !n.endsWith(' part ' + (NP - 1) + ' of ' + NP) && !n.endsWith(' part ' + NP + ' of ' + NP))) } })) }, { repo: 'o/r', sha: SHA, jobNames: names });
  check('T5 verdict: a part missing from the run (the last two parts absent) is red, each missing part named', vMiss.state === 'red' && vMiss.lines.filter(l => l.endsWith('  missing')).length === 2, JSON.stringify(vMiss.lines));

  // ---- T9: the ruleset's 9 required names (required-checks.txt) are exactly the jobs of ci.yml
  const reqText = (() => { try { return readFileSync(join(CLI_ROOT, 'required-checks.txt'), 'utf8'); } catch { return ''; } })();
  const reqLines = reqText.split(/\r?\n/).filter(Boolean);
  const req = reqLines.filter(l => !l.startsWith('#'));
  const ruleset = JSON.stringify(JSON.parse(readFileSync(join(REPO_ROOT, '.github', 'master-ruleset.json'), 'utf8')));
  const partNames = names.filter(n => n.includes(' part '));
  const matrixJobs = G.parseJobs(ciText).filter(j => j.name.includes('${{ matrix.part }}'));
  const jobBlock = id => (ciText.split(/^(?=  [A-Za-z0-9_-]+:\s*$)/m).find(b => b.startsWith('  ' + id + ':')) || '');
  const partListOf = id => ((/^ {8}part:\s*\[([^\]]*)\]/m.exec(jobBlock(id)) || [])[1] || '').split(',').map(x => Number(x.trim()));
  const partList = partListOf('cli-mutants'), skillPartList = partListOf('audit-mutants');
  const SKN = sel0.SKILL_PARTS, amName = 'audit engine mutants part ${{ matrix.part }} of ' + SKN;
  check('T9 ci.yml audit-mutants: a matrix of SKILL_PARTS parts (1..SKILL_PARTS, max-parallel SKILL_PARTS, fail-fast false, timeout 30), named "' + amName + '", its step runs --group audit-mutants --part ${{ matrix.part }}/SKILL_PARTS with CLIENT_NAMES_GUARD_KEY; not a required check',
    SKN > 0 && JSON.stringify(skillPartList) === JSON.stringify(Array.from({ length: SKN }, (_, k) => k + 1)) && jobBlock('audit-mutants').includes('    name: ' + amName + '\n') && new RegExp('max-parallel: ' + SKN + '\\b').test(jobBlock('audit-mutants')) && /fail-fast: false/.test(jobBlock('audit-mutants')) && /timeout-minutes: 30\n/.test(jobBlock('audit-mutants'))
    && jobBlock('audit-mutants').includes('          CLIENT_NAMES_GUARD_KEY: ${{ secrets.CLIENT_NAMES_GUARD_KEY }}\n        run: node tools/omnikom-cli/omnikom.mjs test --changed --group audit-mutants --part ${{ matrix.part }}/' + SKN + '\n') && partNames.filter(n => n.startsWith('audit engine mutants part ')).length === SKN && !req.some(n => n.startsWith('audit engine mutants')),
    JSON.stringify({ SKN, skillPartList }).slice(0, 300));
  check('T9 required-checks.txt: header names ruleset 27752725; the 9 required names are ci.yml jobs; the only other jobs are the two parts matrices (cli-mutants: its part list equals CHANGED_PARTS; audit-mutants); each required name is in master-ruleset.json',
    /^# .*27752725/.test(reqLines[0] || '') && req.length === 9 && new Set(req).size === 9 && req.every(n => names.includes(n)) && matrixJobs.length === 2 && G.parseJobs(ciText).length === req.length + 2 && G.parseJobs(ciText).some(j => j.name === amName) && partNames.length === sel0.CHANGED_PARTS + sel0.SKILL_PARTS && JSON.stringify(partList) === JSON.stringify(Array.from({ length: sel0.CHANGED_PARTS }, (_, k) => k + 1)) && new RegExp('max-parallel: ' + sel0.CHANGED_PARTS + '\\b').test(ciText) && /fail-fast: false/.test(ciText) && req.every(n => ruleset.includes(JSON.stringify(n))), JSON.stringify({ req: req.length, parts: partNames.length, partList }).slice(0, 400));

  // ---- T10: every FAST step is in exactly one group; the groups are the ci.yml job ids
  if (!sel.__error) {
    const ids = [...wf.jobs.map(j => j.id), 'audit-mutants'];   // the required jobs and the audit-mutants matrix (cli-mutants runs group cli by --part)
    const bad = sel.STEPS.filter(s => !sel.GROUPS.includes(s.group)).map(s => s.name);
    check('T10 groups: every FAST step has exactly one group, the groups are exactly the ci.yml job ids', bad.length === 0 && JSON.stringify([...sel.GROUPS].sort()) === JSON.stringify([...ids].sort()), JSON.stringify({ bad, groups: sel.GROUPS, ids }));
  } else check('T10 groups: lib/select.mjs loads', false, sel.__error);

  // ---- T6: full.yml shape
  const fullText = (() => { try { return readFileSync(join(REPO_ROOT, FULL), 'utf8'); } catch { return ''; } })();
  const fj = G.parseJobs(fullText);
  const inMatrix = m => fj.filter(j => j.matrix === m);
  const shardsOk = (re, n) => { const got = inMatrix('mutants').map(j => (re.exec(j.run) || [])[1]).filter(Boolean); return got.length === n && new Set(got).size === n && got.every(x => x.endsWith('/' + n)); };
  const mp = id => Number((new RegExp(`^  ${id}:\\n(?:(?: {3,}.*|\\s*)\\n)*?\\s+max-parallel: (\\d+)`, 'm').exec(fullText) || [])[1]);
  check('T6 full.yml: checks (max-parallel 4) and mutants (30 CLI + 4 function + 6 search shards + 1 dashboard unit mutants + 1 long-test entry + 8 department mutant entries, max-parallel 7): 11 slots, 9 stay free for a land run; gitleaks and actionlint are ci.yml jobs only',
    inMatrix('mutants').length === 50 && inMatrix('mutants').some(j => j.id === 'dashboard-unit-mutants' && /apps\/dashboard\/tests\/unit-mutants\.mjs/.test(j.run)) && mp('checks') === 4 && mp('mutants') === 7 && !/actionlint|gitleaks detect/.test(fullText), JSON.stringify({ checks: inMatrix('checks').length, mutants: inMatrix('mutants').length, p: [mp('checks'), mp('mutants')] }));
  // the department mutant runners (tools/departments/test/*.mutants.mjs and mutate.mjs) are matrix entries of the mutants job, never lines of the 40-minute departments entry of checks:
  // the own rows alone (MUTANT_LISTS=0), then each list whole or as MUTANT_SHARD i/N once; every list file of the folder has its entries; each entry has its own timeout
  const deptDir = join(REPO_ROOT, 'tools', 'departments', 'test');
  const deptLists = (() => { try { return readdirSync(deptDir).filter(f => /\.mutants\.mjs$/.test(f)).sort(); } catch { return []; } })();
  const deptEntries = inMatrix('mutants').filter(j => /tools\/departments\/test\/[\w.-]+\.mjs/.test(j.run));
  const deptOf = f => deptEntries.filter(j => j.run.includes('tools/departments/test/' + f));
  const shardsOnce = es => { const sh = es.map(j => (/MUTANT_SHARD=(\d+)\/(\d+)\b/.exec(j.run) || [])[0]).filter(Boolean); if (sh.length === 0) return es.length === 1; const n = Number(/\/(\d+)$/.exec(sh[0])[1]); return sh.length === n && es.length === n && new Set(sh).size === n && sh.every(x => x.endsWith('/' + n)) && Array.from({ length: n }, (_, k) => 'MUTANT_SHARD=' + (k + 1) + '/' + n).every(x => sh.includes(x)); };
  const deptMain = deptOf('mutate.mjs');
  const deptJob = inMatrix('checks').find(j => j.id === 'departments') || {};
  check('T6 full.yml: every department mutant list of tools/departments/test runs in the mutants job (each whole or as MUTANT_SHARD i/N once), the own rows alone with MUTANT_LISTS=0, each entry with its own timeout of 20 to 60 minutes; the departments entry of checks (40) no longer runs mutate.mjs',
    deptLists.length === 4 && deptLists.every(f => deptOf(f).length > 0 && shardsOnce(deptOf(f))) && deptMain.length === 1 && /MUTANT_LISTS=0 node tools\/departments\/test\/mutate\.mjs/.test(deptMain[0].run) &&
    deptEntries.length === 8 && deptEntries.every(j => j.timeoutMinutes >= 20 && j.timeoutMinutes <= 60) && deptJob.timeoutMinutes === 40 && !/departments\/test\/mutate\.mjs|\.mutants\.mjs/.test(deptJob.run || ''),
    JSON.stringify({ lists: deptLists, entries: deptEntries.map(j => [j.id, j.timeoutMinutes]), job: deptJob.timeoutMinutes }));
  const sb = fj.find(j => j.id === 'search_skill_browser' && j.matrix === 'checks') || {};
  const sbText = (/^ {10}- id: search_skill_browser\n((?: {12}.*\n)+)/m.exec(fullText) || [])[0] || '';
  check('T6 full.yml: checks has the entry search_skill_browser (timeout 20 as the parser reads it, no deno, no postgres) that sets CHROME_PATH from the runner Chrome and runs test-read-bing-browser.mjs by node with no laptop path',
    inMatrix('checks').length === 15 && sb.timeoutMinutes === 20 && /deno: false\n/.test(sbText) && /postgres: false\n/.test(sbText) && /CHROME_PATH="?\$\(command -v google-chrome\)/.test(sb.run || '') &&
    (sb.run || '').includes('node skills/programmatic-enterprise-web-performance/scripts/test-read-bing-browser.mjs') && !/test-launch|test-writing-gate/.test(sb.run || '') && !/[A-Za-z]:[\\/]|\/Users\//.test(sb.run || ''), JSON.stringify({ checks: inMatrix('checks').length, found: !!sb.id, timeout: sb.timeoutMinutes }));
  check('T6 full.yml: every CLI shard i/30, function shard i/4 and search shard i/6 once', shardsOk(/ci-heavy\.mjs --shard (\d+\/\d+)/, 30) && shardsOk(/ci-functions\.mjs --shard (\d+\/\d+)/, 4) && shardsOk(/ci-tests\.mjs --mutants --shard (\d+\/\d+)/, 6), inMatrix('mutants').map(j => j.id).join());
  check('T6 full.yml: the CLI entry runs ci-heavy.mjs --suite (units and database()) with postgres: true',
    /^ {10}- id: cli\n(?: {12}.*\n)*? {12}postgres: true\n(?: {12}.*\n)*? {14}node tools\/omnikom-cli\/test\/ci-heavy\.mjs --suite\n/m.test(fullText), 'full.yml');
  check('T6 full.yml: triggers (master, 02:17 nightly, dispatch, *-fullproof), concurrency group full without cancel, alert needs all three jobs (checks, mutants, reports-g-mutants) and runs when one failed or was cancelled (a job past its time limit is "cancelled", and failure() is then false)',
    /concurrency:\n  group: full\n  cancel-in-progress: false/.test(fullText) && /cron: '17 2 \* \* \*'/.test(fullText) && /workflow_dispatch:/.test(fullText) && /check\/\*\/\*-fullproof/.test(fullText) && /branches: \['check\/\*\/\*-fullproof'\]/.test(fullText) &&
    /\n  alert:\n(?:.*\n)*?    needs: \[checks, mutants, reports-g-mutants\]\n/.test(fullText) && fullText.includes("\n    if: always() && (contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled'))\n") && !/if: failure\(\)/.test(fullText), 'full.yml');

  // GitHub matches a required check by the job NAME on the commit, whichever workflow it came from: a full run on the commit of a land held 4 of the 9 required checks
  // (2026-12-22, run 51035794234), and a green full job could stand in for a red ci.yml one
  const jobNames = t => [...t.matchAll(/^ {4}name: (.+)$/gm)].map(m => m[1]);
  check('T6 full.yml: every job name GitHub shows starts with "full: " and no ci.yml job name does, so a full run can neither hold nor satisfy a required check',
    jobNames(fullText).length === 4 && jobNames(fullText).every(n => /^"full: .+"$/.test(n)) && jobNames(ciText).length >= 11 && !jobNames(ciText).some(n => /^"?full: /.test(n)), JSON.stringify({ full: jobNames(fullText), ci: jobNames(ciText) }));

  // ---- T12: the book says what the land run proves and what the nightly proves (rule 25), and the workflows agree
  const rulesText = (() => { try { return readFileSync(join(REPO_ROOT, 'docs', 'product', '11-rules.md'), 'utf8'); } catch { return ''; } })();
  if (sel.__error || !sel.landRunProblems) check('T12 land rule: lib/select.mjs exports landRunProblems', false, sel.__error || 'no landRunProblems');
  else {
    const real = sel.landRunProblems({ rules: rulesText, ci: ciText, full: fullText });
    const stale = sel.landRunProblems({ rules: rulesText.replace('A landing run', 'Checks run').replace('once a night', 'now and then') + '\n`ci.yml` runs every job on every push', ci: ciText, full: fullText });
    const noNight = sel.landRunProblems({ rules: rulesText, ci: ciText, full: fullText.replace(/  schedule:\n.*\n.*\n/, '') });
    const noStep = sel.landRunProblems({ rules: rulesText, ci: ciText.replace(/CLI changed-parts mutants/g, 'x'), full: fullText });
    const noSkill = sel.landRunProblems({ rules: rulesText, ci: ciText.replace(/Search skill changed-parts mutants/g, 'x'), full: fullText });
    check('T12 land rule: a ci.yml that does not name "Search skill changed-parts mutants" is one problem', noSkill.length === 1 && /Search skill changed-parts mutants/.test(noSkill[0]), JSON.stringify(noSkill));
    const fpNoStep = sel.landRunProblems({ rules: rulesText, ci: ciText.replace(/Function changed-parts mutants/g, 'x'), full: fullText });
    check('T12 land rule: a ci.yml that does not name "Function changed-parts mutants" is one problem', fpNoStep.length === 1 && /Function changed-parts mutants/.test(fpNoStep[0]), JSON.stringify(fpNoStep));
    const ciMut = sel.landRunProblems({ rules: rulesText, ci: ciText + '\n  mutants:\n    runs-on: x\n', full: fullText });
    check('T12 land rule: rule 25 says a landing runs the reached tests plus the changed files\' mutants, target 15 minutes, and the full sweep runs on master once a night; full.yml has the schedule and the mutants job; ci.yml has no mutants job',
      real.length === 0 && stale.length >= 2 && noNight.length === 1 && ciMut.length === 1 && noStep.length === 1 && /CLI changed-parts mutants/.test(noStep[0]), JSON.stringify({ real, stale, noNight, ciMut, noStep }));
  }

  // ---- T7: the alert: commit range since the last green full.yml run (fake gh), the mail text, dry run only
  const A = await tryImport(join(CLI_ROOT, 'lib', 'full-alert.mjs'));
  if (A.__error) check('T7 alert: lib/full-alert.mjs loads', false, A.__error);
  else {
    // ---- T7c (RESTORE-DRILL): the same alarm for restore-drill.yml and keepalive.yml (job-alarm.mjs)
    await (await import('./job-alarm.mjs')).jobAlarmTests({ check, A, repo: REPO_ROOT });
    const runs = [{ databaseId: 9, headSha: 'c'.repeat(40), conclusion: 'success', url: 'u9' }];
    const agh = makeFakeGh(() => ({ runs }));
    const range = await A.alertRange({ gh: agh, repo: 'o/r', sha: 'd'.repeat(40) });
    const none = await A.alertRange({ gh: makeFakeGh(() => ({ runs: [] })), repo: 'o/r', sha: 'd'.repeat(40) });
    const mail = A.alertMail({ runUrl: 'https://github.com/o/r/actions/runs/5', red: ['platform CLI mutants, shard 3 of 14'], range });
    // the commit list: gh api repos/<repo>/compare/<from>...<to>, shown as plain text; a failed compare keeps the range line and says so; at most 30 lines
    const FROM = 'c'.repeat(40), TO = 'd'.repeat(40);
    const withCompare = (commits, fail) => { const g = makeFakeGh(() => ({ runs })); const base = g; const w = args => { if (args[0] === 'api' && /\/compare\//.test(args[1] || '')) { w.calls.push(args); return fail ? { ok: false, out: '', err: 'boom' } : { ok: true, out: JSON.stringify(commits), err: '' }; } return base(args); }; w.calls = []; return w; };
    const two = [{ sha: 'a1'.repeat(20), subject: 'first <b>&amp;</b> change' }, { sha: 'b2'.repeat(20), subject: 'second change' }];
    const rTwo = await A.alertRange({ gh: withCompare(two), repo: 'o/r', sha: TO });
    const mTwo = A.alertMail({ runUrl: 'u', red: ['x'], range: rTwo });
    const rFail = await A.alertRange({ gh: withCompare([], true), repo: 'o/r', sha: TO });
    const mFail = A.alertMail({ runUrl: 'u', red: ['x'], range: rFail });
    const many = Array.from({ length: 31 }, (_, i) => ({ sha: String(i).padStart(2, '0').repeat(20), subject: 'change ' + i }));
    const mMany = A.alertMail({ runUrl: 'u', red: ['x'], range: await A.alertRange({ gh: withCompare(many), repo: 'o/r', sha: TO }) });
    const listLines = t => t.split('\n').filter(l => /^- [0-9a-f]{12} /.test(l) && !l.includes(' (') );
    const gc = withCompare(two); await A.alertRange({ gh: gc, repo: 'o/r', sha: TO });
    check('T7 alert: the mail lists each commit since the last green run as "- <sha12> <subject>", plain text (markup in a subject is shown as typed), read through gh api compare <from>...<to>',
      mTwo.text.includes('- ' + 'a1'.repeat(6) + ' first <b>&amp;</b> change') && mTwo.text.includes('- ' + 'b2'.repeat(6) + ' second change') && gc.calls.some(a => a[1] === 'repos/o/r/compare/' + FROM + '...' + TO), JSON.stringify({ text: mTwo.text, calls: gc.calls }));
    check('T7 alert: a failed compare still gives the mail with the range line and "commit list not read"',
      /commit list not read/.test(mFail.text) && mFail.text.includes(rFail.text) && !/commit list not read/.test(mTwo.text), mFail.text);
    check('T7 alert: 31 commits give 30 list lines and "and 1 more"',
      listLines(mMany.text).length === 30 && mMany.text.includes('and 1 more') && !mMany.text.includes('change 30'), mMany.text);
    const sent = [];
    const dry = await A.sendAlert(mail, { env: { ALERTS_TO: 'a@example.invalid', RESEND_API_KEY: 'k', LEAD_ALERT_FROM: 'f@example.invalid' }, dryRun: true, fetchImpl: async (...x) => { sent.push(x); return { ok: true, status: 200 }; } });
    check('T7 alert: the range starts at the last green full.yml run (gh run list --workflow full.yml --status success), none when there is none',
      range.from === 'c'.repeat(40) && range.to === 'd'.repeat(40) && range.text === `${'c'.repeat(12)}..${'d'.repeat(12)}` && none.from === null && /no green full\.yml run/.test(none.text) &&
      agh.calls.some(a => a.join(' ').includes('--workflow full.yml') && a.join(' ').includes('--status success')), JSON.stringify({ range, none, calls: agh.calls }));
    check('T7 alert: the mail names the run link, the red entries and the range, its subject is marked; a dry run sends nothing',
      /^\[full\.yml red\]/.test(mail.subject) && mail.text.includes('https://github.com/o/r/actions/runs/5') && mail.text.includes('platform CLI mutants, shard 3 of 14') && mail.text.includes(range.text) && sent.length === 0 && dry.sent === false, JSON.stringify({ mail, dry }));
    // ---- T7b (FULL-YML-SWEEP): a red full run reaches the owning department as one issue each (label nightly-red + dept:<slug>), a second red comments, the repo is public
    {
      const YML = ['jobs:', '  checks:', '    runs-on: ubuntu-24.04', '    strategy:', '      matrix:', '        include:',
        '          - id: audit', '            # owner: seo-and-audits', '            name: audit engine (tests and mutants)', '            timeout: 60',
        '          - id: cli-mutants-1', '            # owner: cli-and-testing', '            name: platform CLI mutants, shard 1 of 15',
        '          - id: cli-mutants-2', '            # owner: cli-and-testing', '            name: platform CLI mutants, shard 2 of 15',
        '          - id: functions-mutants-2', '            # owner: platform-build', '            name: functions mutants, shard 2 of 4',
        '  alert:', '    # owner: head-of-operations', '    name: "full: alert (mail ALERTS_TO when the full run is red)"', ''].join('\n');
      const own = A.ownersByName ? A.ownersByName(YML) : null;
      check('T7b alert: ownersByName reads the owner comment of each entry and of the alert job, by the job name GitHub shows',
        own && own.get('platform CLI mutants, shard 2 of 15') === 'cli-and-testing' && own.get('audit engine (tests and mutants)') === 'seo-and-audits' && own.get('functions mutants, shard 2 of 4') === 'platform-build' && own.get('alert (mail ALERTS_TO when the full run is red)') === 'head-of-operations' && own.size === 5, own && JSON.stringify([...own]));
      const ts = n => '2026-12-10T02:3' + n + ':00.0000000Z ';
      const LOGS = { 11: [ts(0) + 'start', ts(1) + 'the failing check text', ts(2) + '##[error]Process completed with exit code 1.'].join('\n'),
        12: [ts(0) + 'start', ts(1) + 'secretco failed here', ts(2) + '##[error]Process completed with exit code 1.'].join('\n'),
        13: [ts(1) + 'audit step broke', ts(2) + '##[error]exit 2'].join('\n') };
      const JOBS = [{ name: 'full: platform CLI mutants, shard 1 of 15', conclusion: 'failure', databaseId: 11, url: 'https://github.com/o/r/actions/runs/5/job/11' },
        { name: 'full: functions mutants, shard 2 of 4', conclusion: 'failure', databaseId: 12, url: 'https://github.com/o/r/actions/runs/5/job/12' },
        { name: 'full: platform CLI mutants, shard 2 of 15', conclusion: 'failure', databaseId: 14, url: 'https://github.com/o/r/actions/runs/5/job/14' },
        { name: 'full: audit engine (tests and mutants)', conclusion: 'failure', databaseId: 13, url: 'https://github.com/o/r/actions/runs/5/job/13' },
        { name: 'gates part walls (database walls and mutants)', conclusion: 'success', databaseId: 15, url: 'u' }];
      const SECRETS = { RESEND_API_KEY: 'k', LEAD_ALERT_FROM: 'f@example.invalid', ALERTS_TO: 'a@example.invalid' };
      const NOKEY = n => async line => ({ ok: !/secretco/.test(line) });
      const runAlert = async ({ open = {}, failCreate = false, env = SECRETS, ref = 'master', extra = [], namesCheck = NOKEY(), logs = LOGS } = {}) => {
        const ev = [], logsOut = [];
        const gh = async a => { const s = a.join(' '); ev.push(s);
          if (a[0] === 'run' && a[1] === 'view') return { ok: true, out: JSON.stringify({ jobs: JOBS }) };
          if (a[0] === 'run' && a[1] === 'list') return { ok: true, out: '[]' };
          if (a[0] === 'api') { const id = (/jobs\/(\d+)\/logs/.exec(s) || [])[1]; return id in logs ? { ok: true, out: logs[id] } : { ok: false, out: '', err: 'HTTP 404' }; }
          if (a[0] === 'label') return { ok: true, out: '' };
          if (a[0] === 'issue' && a[1] === 'list') { const slug = a.find(x => /^dept:/.test(x)).slice(5); return { ok: true, out: JSON.stringify(open[slug] ? [{ number: open[slug] }] : []) }; }
          if (a[0] === 'issue' && a[1] === 'create') return failCreate ? { ok: false, out: '', err: 'boom' } : { ok: true, out: 'https://github.com/o/r/issues/99' };
          if (a[0] === 'issue' && a[1] === 'comment') return { ok: true, out: '' };
          return { ok: false, out: '', err: 'unexpected ' + s }; };
        const fetchImpl = async () => { ev.push('MAIL'); return { ok: true, status: 200 }; };
        const code = await A.main(['--repo', 'o/r', '--run', '5', '--sha', 'd'.repeat(40), '--ref', ref, ...extra], { gh, env, log: l => logsOut.push(l), ymlText: YML, namesCheck, fetchImpl });
        return { code, ev, logs: logsOut, creates: ev.filter(s => /^issue create/.test(s)), comments: ev.filter(s => /^issue comment/.test(s)) };
      };
      let r1 = null, r2 = null, r3 = null, r4 = null, r5 = null, r6 = null, r7 = null;
      try {
        r1 = await runAlert(); r2 = await runAlert({ open: { 'cli-and-testing': 7 } }); r3 = await runAlert({ namesCheck: null, env: SECRETS });
        r4 = await runAlert({ logs: {} }); r5 = await runAlert({ failCreate: true }); r6 = await runAlert({ ref: 'check/platform/t1-fullproof' }); r7 = await runAlert({ extra: ['--dry-run'], open: { 'cli-and-testing': 7 } });
      } catch (e) { check('T7b alert: the issue run does not throw', false, String(e && e.stack || e).slice(0, 400)); }
      if (r1) {
        const dept = s => (/--label dept:([a-z-]+)/.exec(s) || [])[1];
        check('T7b alert: a red run opens one issue per owning department (3 for 4 red jobs), each with the labels nightly-red and dept:<slug>',
          r1.creates.length === 3 && [...r1.creates.map(dept)].sort().join() === 'cli-and-testing,platform-build,seo-and-audits' && r1.creates.every(s => /--label nightly-red/.test(s)), JSON.stringify(r1.creates));
        const cli = r1.creates.find(s => dept(s) === 'cli-and-testing') || '';
        check('T7b alert: the issue of a department names each of its red jobs with the run link, and the clean failing line (the last ##[error] line and the line before it)',
          cli.includes('platform CLI mutants, shard 1 of 15') && cli.includes('platform CLI mutants, shard 2 of 15') && cli.includes('https://github.com/o/r/actions/runs/5') && cli.includes('the failing check text') && cli.includes('##[error]Process completed with exit code 1.') && !cli.includes('audit engine') && !/02:3\d:00/.test(cli), cli);
        check('T7b alert: a failing line the client-names check refuses is never written: the issue holds the job name and the link only (the repo is public)',
          r1.creates.every(s => !s.includes('secretco')) && (r1.creates.find(s => dept(s) === 'platform-build') || '').includes('functions mutants, shard 2 of 4'), JSON.stringify(r1.creates));
        const iMail = r1.ev.indexOf('MAIL'), iLast = r1.ev.map(s => /^issue (create|comment)/.test(s)).lastIndexOf(true);
        check('T7b alert: the mail is sent once, after the issue writes', r1.ev.filter(s => s === 'MAIL').length === 1 && iMail > iLast && iLast > 0, JSON.stringify(r1.ev));
      }
      if (r2) check('T7b alert: a second red with an open issue of that department comments on it (issue comment 7), and opens issues only for the other two departments',
        r2.comments.length === 1 && /issue comment 7 /.test(r2.comments[0]) && r2.creates.length === 2 && r2.creates.every(s => !/dept:cli-and-testing/.test(s)), JSON.stringify([r2.comments, r2.creates]));
      if (r3) check('T7b alert: with no names key (the alert job has none) the body is job name and link only, no failing line (fail closed)',
        r3.creates.length === 3 && r3.creates.every(s => !s.includes('the failing check text') && !s.includes('audit step broke')) && r3.creates.some(s => s.includes('platform CLI mutants, shard 1 of 15') && s.includes('actions/runs/5/job/11')), JSON.stringify(r3.creates));
      if (r4) check('T7b alert: a log that cannot be read is written "log not read", the job is not dropped', r4.creates.length === 3 && r4.creates.every(s => s.includes('log not read')), JSON.stringify(r4.creates));
      if (r5) check('T7b alert: a failed issue write prints one line and the mail still goes',
        r5.logs.filter(l => /issue write FAILED/.test(l)).length >= 1 && r5.ev.filter(s => s === 'MAIL').length === 1 && r5.logs.some(l => /alert sent/.test(l)), JSON.stringify([r5.logs.slice(-6), r5.ev.filter(s => s === 'MAIL')]));
      if (r6) check('T7b alert: on a check/*/*-fullproof ref no issue is written ("test run, no issue") and the test mail still goes',
        r6.creates.length === 0 && r6.comments.length === 0 && r6.logs.some(l => l === 'test run, no issue') && r6.ev.filter(s => s === 'MAIL').length === 1, JSON.stringify(r6.logs.slice(-5)));
      if (r7) check('T7b alert: --dry-run prints one issue per department with its label, and a comment for a department with an open issue; it writes nothing',
        r7.creates.length === 0 && r7.comments.length === 0 && !r7.ev.includes('MAIL') && r7.logs.filter(l => /^issue \(dry run\): /.test(l)).length === 2 && r7.logs.filter(l => /^comment \(dry run\) on #7: /.test(l)).length === 1 && r7.logs.some(l => /dept:platform-build/.test(l) && /nightly-red/.test(l)), JSON.stringify(r7.logs));
    }
  }

  // ---- T8: the real tree: 0 unmapped code files outside no-test.tsv
  if (!sel.__error) {
    const noTest = sel.parseNoTest(realSrc.read(sel.NO_TEST) || '');
    const code = realGraph.files.filter(sel.isCode);
    const r = sel.select({ changed: code, graph: realGraph, source: realSrc, noTest, entries });
    const stale = [...noTest.keys()].filter(p => !realGraph.fileSet.has(p) && !sel.isTestFile?.(p));   // a row may give the reason for a deleted test file (GATE1)
    check(`T8 the real tree: 0 of ${code.length} code files unmapped outside no-test.tsv (${noTest.size} rows), no row names a missing file`, r.unmapped.length === 0 && stale.length === 0, `${r.unmapped.length} unmapped: ${r.unmapped.slice(0, 15).join(' ')}; stale rows: ${stale.slice(0, 5).join(' ')}`);
    const tracked = spawnSync('git', ['ls-files', '--', 'icm'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60000 }), ign = existsSync(join(REPO_ROOT, '.gitignore')) ? readFileSync(join(REPO_ROOT, '.gitignore'), 'utf8').split(/\r?\n/) : [];
    check('T8 the real tree: icm/ is generated, not tracked: no file of it is in git and .gitignore holds /icm/', tracked.status === 0 && tracked.stdout.trim() === '' && ign.includes('/icm/'), `tracked: ${String(tracked.stdout).trim().split('\n').slice(0, 4).join(' ')}; ignored: ${ign.includes('/icm/')}`);
  } else check('T8 the real tree: lib/select.mjs loads', false, sel.__error);

  // ---- T9 (OMNIKOM-CI-READS-FULL cut A): omnikom ci's reader also reads full.yml's shape; the guard names ROWS keys that match no ci.yml step and no full.yml command
  {
    const CIM = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'ci.mjs')).href);
    const fx = ['name: full', 'jobs:', '  checks:', '    name: x', '    strategy:', '      matrix:', '        include:',
      '          - id: alpha', '            name: Alpha tests', '            timeout: 20', '            deno: false', '            postgres: true', '            command: |',
      '              node a/one.mjs', '              GATE_PART=x node a/two.mjs --flag', '          - id: beta', '            name: Beta', '            timeout: 5', '            deno: true', '            postgres: false', '            command: |', '              node b/run.mjs',
      '    steps:', '      - name: Set up Node', '        uses: a/b@1', '  mutants:', '    strategy:', '      matrix:', '        include:',
      '          - id: mut-1', '            name: m', '            timeout: 9', '            deno: false', '            postgres: false', '            command: |', '              node m/mutate.mjs --part 1/2',
      '  alert:', '    runs-on: x', '    steps:', '      - run: echo hi', ''].join('\n');
    let pf = null, pfErr = '';
    try { pf = CIM.parseFullWorkflow(fx); } catch (e) { pfErr = String(e.message).slice(0, 200); }
    check('T9 full.yml reader: each command line of a checks or mutants entry is one step "ENTRY_ID: COMMAND", in order; the job and the entry fields are read',
      !!pf && JSON.stringify(pf.steps.map(s => s.name)) === JSON.stringify(['alpha: node a/one.mjs', 'alpha: GATE_PART=x node a/two.mjs --flag', 'beta: node b/run.mjs', 'mut-1: node m/mutate.mjs --part 1/2'])
        && pf.steps[3].job === 'mutants' && pf.entries.length === 3 && pf.entries[0].timeout === 20 && pf.entries[0].postgres === true && pf.entries[1].deno === true && pf.entries[0].name === 'Alpha tests', pfErr || JSON.stringify(pf && pf.steps));
    let bad = '';
    try { CIM.parseFullWorkflow(fx.replace('            postgres: true\n', '            postgres: true\n            retries: 2\n')); } catch (e) { bad = String(e.message); }
    check('T9 full.yml reader: an entry key it does not model fails loudly, naming the key and the line', /retries/.test(bad) && /line 13\b/.test(bad), bad);
    let bad2 = '';
    try { CIM.parseFullWorkflow(fx.replace('            command: |\n              node b/run.mjs', '            command: node b/run.mjs')); } catch (e) { bad2 = String(e.message); }
    check('T9 full.yml reader: a command that is not a block scalar fails loudly', /command/.test(bad2) && /line 2\d\b/.test(bad2), bad2);
    const ciFx = ['name: ci', 'jobs:', '  one:', '    runs-on: x', '    steps:', '      - name: Set up Node', '        uses: a/b@1', ''].join('\n');
    const rows = [{ name: 'Set up Node' }, { name: /^Factory/ }, { name: 'alpha: node a/one.mjs' }, { name: 'Never run step' }, { name: 'mut-1: node m/mutate.mjs --part 1/2' }];
    let gd = null, gdErr = '';
    try { gd = CIM.unmappedRowKeys(ciFx, fx, rows); } catch (e) { gdErr = String(e.message).slice(0, 200); }
    check('T9 guard: a ROWS key that matches no ci.yml step and no full.yml command is named; a key that matches a full.yml command or a ci.yml step is not',
      !!gd && JSON.stringify(gd) === JSON.stringify(['/^Factory/', 'Never run step']), gdErr || JSON.stringify(gd));
    const real = CIM.unmappedRowKeys && CIM.unmappedRowKeys(readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'), readFileSync(join(REPO_ROOT, '.github', 'workflows', FULL.replace('.github/workflows/', '')), 'utf8'));
    // cut B: every ROWS key is mapped to a ci.yml step or a full.yml command (the dead disk row was removed: CI-DIET d07716f8 took the df step out of ci.yml)
    check('T9 guard on the real tree: every ROWS key matches a ci.yml step or a full.yml command (none left over)',
      Array.isArray(real) && real.length === 0, real ? real.length + ' keys: ' + real.join(' | ') : 'guard missing');
  }

  // ---- T10: a step whose fixture copies files by a path built at run time (SELECT-NEW-FILE; the hole of 84eee7ff: "SKIP search gate tests")
  if (sel.select) {
    const COPY = "import fs from 'node:fs';\nimport path from 'node:path';\nconst SK = process.env.SK;\nfor (const f of ['a.mjs']) fs.copyFileSync(path.join(SK, 'scripts', f), 'x');\n";
    const fxFiles = { 'tools/x/step.test.mjs': COPY, 'skills/s/scripts/a.mjs': "import './b.mjs';\n", 'skills/s/scripts/b.mjs': 'export const b = 1;\n', 'skills/s/other/c.mjs': 'export {};\n' };
    check('T10 fixture shape: the step copies join(SK, scripts, f) and a.mjs imports b.mjs', /copyFileSync\(path\.join\(SK, 'scripts', f\)/.test(fxFiles['tools/x/step.test.mjs']) && /import '\.\/b\.mjs'/.test(fxFiles['skills/s/scripts/a.mjs']));
    const fxSrc = memSource(fxFiles), fxGraph = G.buildGraph(fxSrc);
    const stepOf = reads => [{ name: 'fx step', script: 'tools/x/step.test.mjs', args: [], ...(reads ? { reads } : {}) }];
    const picks = (reads, changed) => sel.select({ changed, graph: fxGraph, source: fxSrc, steps: stepOf(reads), entries: [] }).steps.map(s => s.name);
    check('T10 a new file that a copied file imports selects the step that declares reads on the folder', picks(['skills/s/scripts/'], ['skills/s/scripts/b.mjs']).includes('fx step'), JSON.stringify(picks(['skills/s/scripts/'], ['skills/s/scripts/b.mjs'])));
    check('T10 a declared read of ONE file brings its imports: b.mjs, imported by the declared a.mjs, selects the step', picks(['skills/s/scripts/a.mjs'], ['skills/s/scripts/b.mjs']).includes('fx step'), JSON.stringify(picks(['skills/s/scripts/a.mjs'], ['skills/s/scripts/b.mjs'])));
    check('T10 without declared reads the step is not selected (the hole, kept as the baseline)', !picks(undefined, ['skills/s/scripts/b.mjs']).includes('fx step'));
    check('T10 a file outside the declared folder does not select the step', !picks(['skills/s/scripts/'], ['skills/s/other/c.mjs']).includes('fx step'));
    const gapOf = (reads, noTest = new Map()) => (sel.copyGaps ? sel.copyGaps({ graph: fxGraph, source: fxSrc, steps: stepOf(reads), noTest }) : null);
    const g0 = gapOf(undefined), g1 = gapOf(['skills/s/scripts/']), g2 = gapOf(['skills/s/other/']), g3 = gapOf(undefined, new Map([['tools/x/step.test.mjs', { owner: 'P', why: 'x' }]]));
    check('T10 guard: a copy by a path the graph cannot resolve, with no declared reads, is named with its step and file', !!g0 && g0.length === 1 && /fx step/.test(g0[0]) && /tools\/x\/step\.test\.mjs/.test(g0[0]), JSON.stringify(g0));
    check('T10 guard: declared reads that hold the copied folder, or a no-test.tsv row, satisfy it; reads on another folder do not', !!g1 && g1.length === 0 && !!g3 && g3.length === 0 && !!g2 && g2.length === 1, JSON.stringify([g1, g2, g3]));
    // the real tree: 84eee7ff (lib-pipeline.mjs changed, lib-sitting.mjs new) must select "search gate tests"; the list is the commit's file list (git show --name-status 84eee7ff)
    const C84 = ['skills/programmatic-enterprise-web-performance/pipeline.json', 'skills/programmatic-enterprise-web-performance/scripts/ai-ask-engine.mjs', 'skills/programmatic-enterprise-web-performance/scripts/ai-oneshot.mjs', 'skills/programmatic-enterprise-web-performance/scripts/import-ai.mjs', 'skills/programmatic-enterprise-web-performance/scripts/lib-pipeline.mjs', 'skills/programmatic-enterprise-web-performance/scripts/lib-sitting.mjs', 'skills/programmatic-enterprise-web-performance/scripts/test-ai-ask-engine.mjs', 'skills/programmatic-enterprise-web-performance/scripts/test-ai-oneshot.mjs', 'skills/programmatic-enterprise-web-performance/scripts/test-pipeline.mjs', 'tools/omnikom-cli/test/seo-run.mjs'];
    const missing = C84.filter(f => !realSrc.files.includes(f));
    check('T10 the real tree holds every file of 84eee7ff (a missing file stops the check by name)', missing.length === 0, 'missing: ' + missing.join(' '));
    const rNoTest = sel.parseNoTest(realSrc.read(sel.NO_TEST) || '');
    const r84 = missing.length ? null : sel.select({ changed: C84, graph: realGraph, source: realSrc, noTest: rNoTest, steps: sel.STEPS });
    check('T10 the real tree: 84eee7ff selects "search gate tests"', !!r84 && r84.steps.some(s => s.name === 'search gate tests'), r84 ? 'SKIP search gate tests' : 'not run');
    const gReal = sel.copyGaps ? sel.copyGaps({ graph: realGraph, source: realSrc, steps: sel.STEPS, noTest: rNoTest }) : null;
    const gStrip = sel.copyGaps ? sel.copyGaps({ graph: realGraph, source: realSrc, steps: sel.STEPS.map(s => ({ ...s, reads: undefined })), noTest: rNoTest }) : null;
    check('T10 guard on the real tree: no step copies by a path the graph cannot resolve without a declaration; with the declarations removed it names search gate tests', !!gReal && gReal.length === 0 && !!gStrip && gStrip.some(x => /search gate tests/.test(x) && /search-gate\.test\.mjs/.test(x)), JSON.stringify([gReal, gStrip && gStrip.slice(0, 4)]));
  }
}
