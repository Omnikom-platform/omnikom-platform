// Tests for CI-DIET (lib/select.mjs, `omnikom test --changed`, the one-job ci.yml, full.yml, the full.yml alert). Called from run.mjs (units).
// Each check name starts with its talk number (turn 4): T1 select ... T8 the real tree.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeFakeGh, runRow, jobRows } from './fake-gh.mjs';

const ENV = (() => { const e = { ...process.env, GIT_AUTHOR_NAME: 'zed', GIT_AUTHOR_EMAIL: 'z@example.invalid', GIT_COMMITTER_NAME: 'zed', GIT_COMMITTER_EMAIL: 'z@example.invalid' }; for (const k of Object.keys(e)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k)) delete e[k]; delete e.OMNIKOM_CI_BASE; return e; })();
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8', timeout: 60000, env: ENV }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const put = (root, files) => { for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), t); } };
const memSource = files => ({ files: Object.keys(files), read: p => (p in files ? files[p] : null), readMany: ps => new Map(ps.map(p => [p, p in files ? files[p] : null])) });
const tryImport = async p => { try { return await import(pathToFileURL(p).href); } catch (e) { return { __error: String(e.message).slice(0, 160) }; } };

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
    'tools/listed.mjs': 'export {};\n',
    'docs/a.md': '# a\n',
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
    const fastHere = sel.STEPS.filter(s => !s.postgres && !s.changedOnly && !s.skillMutants && (s.kind === 'deno' || tree[s.script] !== undefined)).map(s => s.name).sort().join(',');
    const allOf = ['.github/workflows/ci.yml', FULL, 'tools/omnikom-cli/lib/select.mjs', 'tools/omnikom-cli/lib/graph.mjs', 'tools/omnikom-cli/no-test.tsv'].map(f => sel.select({ changed: [f], graph: G.buildGraph(memSource({ ...tree, [f]: tree[f] || 'x\n' })), source: memSource({ ...tree, [f]: tree[f] || 'x\n' }), noTest }));
    check('T1 select: land.mjs -> the CLI unit step (+ the ICM check), no mutant, no wall', names(land) === 'CLI unit tests,ICM index is fresh' && !land.postgres && land.unmapped.length === 0, JSON.stringify(land.steps.map(s => s.cmd)));
    check('T1 select: a *.md -> only the always-on ICM check, nothing unmapped', names(md) === 'ICM index is fresh' && md.unmapped.length === 0, names(md));
    check('T1 select: a fixture under test/fixtures/ -> its test folder\'s tests', names(fx) === 'ICM index is fresh,Migration lint tests' && fx.unmapped.length === 0, names(fx));
    check('T1 select: a migration -> the walls it reaches, with the postgres flag', names(mig) === 'ICM index is fresh,database walls' && mig.postgres === true && mig.unmapped.length === 0, names(mig));
    check('T1 select: a lib file the walls do not own never starts Postgres', !lib.postgres && names(lib) === 'CLI unit tests,ICM index is fresh', names(lib));
    check('T1 select: ci.yml, full.yml, select.mjs, graph.mjs or no-test.tsv -> every FAST step, no wall', allOf.every(r => names(r) === fastHere && !r.postgres && r.all), JSON.stringify(allOf.map(names)));
    // CI-DIET-3: a rule for each file a runner finds by name or by list, or reaches only inside database()
    const dashR = pick(['apps/dashboard/src/pages/staff/run-view.ts']), skillR = pick(['skills/programmatic-enterprise-web-performance/scripts/test-run-writer.mjs']), dbR = pick(['tools/omnikom-cli/test/take-db.mjs']);
    const dbStep = dbR.steps.find(s => s.name === 'CLI database tests'), dbDef = sel.STEPS.find(s => s.name === 'CLI database tests');
    check('T1 select: a dashboard source file -> Dashboard tests (vitest finds its files by name, not by import)', dashR.steps.some(s => s.name === 'Dashboard tests') && dashR.unmapped.length === 0, names(dashR));
    check('T1 select: a test file ci-tests.json lists -> Search skill tests (the graph does not follow the JSON list)', skillR.steps.some(s => s.name === 'Search skill tests') && skillR.unmapped.length === 0, names(skillR));
    check('T1 select: a file only database() reaches -> CLI database tests (run.mjs --db, postgres, group gates); a change to run.mjs alone does not start Postgres', !!dbStep && dbStep.postgres === true && dbStep.cmd.join(' ') === 'node tools/omnikom-cli/test/run.mjs --db' && !!dbDef && dbDef.group === 'gates' && !land.steps.some(s => s.name === 'CLI database tests') && !pick(['tools/omnikom-cli/test/run.mjs']).postgres, JSON.stringify(dbStep || names(dbR)));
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
    check('T1 select: a change to ci.yml alone (ALL) does not pick the skill changed-parts mutants; the step is in the audit group', !kStep(kAll) && (sel.STEPS.find(s => s.name === kName) || {}).group === 'audit', names(kAll));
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
    check('T1 select: in --no-mutants mode a broken real migration or upgrade still counts as failed', /if \(!\(real\.setup && real\.ok\)\) \{ failed\+\+/.test(rl) && /if \(!\(u\.setup && u\.ok\)\) \{ failed\+\+/.test(rl) && /process\.exit\(failed \? 1 : 0\)/.test(rl), 'failure counters changed');
    // CI-DIET-2 item 8: a failing step keeps every FAIL line, not only the last 40
    const noisy = 'FAIL x: first wall broke\n' + Array.from({ length: 50 }, (_, i) => 'PASS t' + i).join('\n') + '\nnot ok 7 - second\n' + Array.from({ length: 50 }, (_, i) => 'PASS u' + i).join('\n') + '\n';
    const ranRed = sel.runSteps({ steps: [{ name: 'noisy', cmd: ['node', 'x.mjs'], postgres: false, npm: null }] }, { repo: tmpdir(), env: {}, spawn: () => ({ status: 1, stdout: noisy, stderr: '' }), now: () => 0 });
    const tl = ranRed[0].tail;
    check('T1 select: a failing step shows its FAIL and not ok lines (in order) plus the last 40, no duplicates', tl.includes('FAIL x: first wall broke') && tl.includes('not ok 7 - second') && tl.indexOf('FAIL x: first wall broke') < tl.indexOf('not ok 7 - second') && tl.includes('PASS u49') && new Set(tl).size === tl.length, JSON.stringify(tl.slice(0, 3)) + ' n=' + tl.length);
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
    check('T2 test --changed: one line per step PASS|FAIL|SKIP <step> <seconds>, then a total; exit 0 when all pass', green.exit === 0 && /^PASS CLI unit tests \d+\.\d$/m.test(green.stdout) && /^SKIP .+ 0\.0$/m.test(green.stdout) && /^total: 2 ran, 2 PASS, 0 FAIL/m.test(green.stdout), green.all.slice(0, 400));
    check('T2 test --changed: exit 1 when one step fails, its output shown', red.exit === 1 && /^FAIL CLI unit tests \d+\.\d$/m.test(red.stdout) && /broken on purpose/.test(red.stdout), red.all.slice(0, 400));
    check('T2 test --changed: exit 2 on a usage error (a stray word, --base with no ref)', usage.exit === 2 && usage2.exit === 2 && usage3.exit === 2, JSON.stringify([usage.exit, usage2.exit]));
  } finally { rmSync(repo, { recursive: true, force: true }); }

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

  // ---- T3: entryPoints reads full.yml, matrix include commands included
  const fakeEntries = G.entryPoints(G.buildGraph(memSource(tree)), memSource(tree));
  const crm = fakeEntries.find(e => e.label === 'job crm');
  check('T3 entryPoints: a full.yml matrix include entry (id crm, command: node tools/crm-map/lib.mjs) is a job root', !!crm && crm.reach.has('tools/crm-map/lib.mjs'), fakeEntries.map(e => e.label).join());
  const shard1 = entries.find(e => e.label === 'job cli-mutants-1'), fn1 = entries.find(e => e.label === 'job functions-mutants-1');
  check('T3 entryPoints: full.yml matrix entries are job roots; impact of land.mjs still names the CLI mutant shards', !!shard1 && shard1.reach.has('tools/omnikom-cli/commands/land.mjs') && !!fn1 && entries.filter(e => /^job cli-mutants-\d+$/.test(e.label)).length === 14, entries.map(e => e.label).join(',').slice(0, 300));

  // ---- T4: ci.yml shape (9 jobs named as the ruleset requires); omnikom ci runs a job
  const ciText = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  const CI = await import(pathToFileURL(join(CLI_ROOT, 'commands', 'ci.mjs')).href);
  const wf = CI.parseWorkflow(ciText);
  const lastRun = j => String((j.steps[j.steps.length - 1] || {}).run || '').trim();
  check('T4 ci.yml: 9 jobs, every step in ci.mjs ROWS, no if:, Deno only in gates, each job ends with omnikom test --changed --group <its id>',
    wf.jobs.length === 9 && wf.jobs.every(j => j.steps.every(s => CI.rowOf && CI.rowOf(s.name) && !s.if) && lastRun(j) === 'node tools/omnikom-cli/omnikom.mjs test --changed --group ' + j.id && j.steps.some(s => s.name === 'Set up Deno') === (j.id === 'gates')) && /concurrency:\n  group: ci-\$\{\{ github\.ref \}\}\n  cancel-in-progress: true/.test(ciText),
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
  const { ciVerdict } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'ghrun.mjs')).href);
  const names = G.parseJobs(ciText).map(j => j.name);
  const SHA = 'b'.repeat(40);
  const gh = makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names) } }));
  const v = await ciVerdict({ gh }, { repo: 'o/r', sha: SHA, jobNames: names });
  const vRed = await ciVerdict({ gh: makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(names, { [names[0]]: 'failure' }) } })) }, { repo: 'o/r', sha: SHA, jobNames: names });
  check('T5 verdict: a commit whose ci.yml has 9 jobs is green on those 9, red when one fails; gh is asked for ci.yml only, never full.yml',
    names.length === 9 && v.state === 'green' && /9 of 9 jobs success/.test(v.lines[0]) && vRed.state === 'red' && gh.calls.every(a => !a.includes('full.yml')) && gh.calls.some(a => a.includes('ci.yml')), JSON.stringify({ names: names.length, v: v.lines }));

  // ---- T9: the ruleset's 9 required names (required-checks.txt) are exactly the jobs of ci.yml
  const reqText = (() => { try { return readFileSync(join(CLI_ROOT, 'required-checks.txt'), 'utf8'); } catch { return ''; } })();
  const reqLines = reqText.split(/\r?\n/).filter(Boolean);
  const req = reqLines.filter(l => !l.startsWith('#'));
  const ruleset = JSON.stringify(JSON.parse(readFileSync(join(REPO_ROOT, '.github', 'master-ruleset.json'), 'utf8')));
  check('T9 required-checks.txt: header names ruleset 27752725; 9 names; each is a ci.yml job name and ci.yml has no other job; each is in master-ruleset.json',
    /^# .*27752725/.test(reqLines[0] || '') && req.length === 9 && new Set(req).size === 9 && req.every(n => names.includes(n)) && names.length === req.length && req.every(n => ruleset.includes(JSON.stringify(n))), JSON.stringify({ req: req.length, names }).slice(0, 400));

  // ---- T10: every FAST step is in exactly one group; the groups are the ci.yml job ids
  if (!sel.__error) {
    const ids = wf.jobs.map(j => j.id);
    const bad = sel.STEPS.filter(s => !sel.GROUPS.includes(s.group)).map(s => s.name);
    check('T10 groups: every FAST step has exactly one group, the groups are exactly the ci.yml job ids', bad.length === 0 && JSON.stringify([...sel.GROUPS].sort()) === JSON.stringify([...ids].sort()), JSON.stringify({ bad, groups: sel.GROUPS, ids }));
  } else check('T10 groups: lib/select.mjs loads', false, sel.__error);

  // ---- T6: full.yml shape
  const fullText = (() => { try { return readFileSync(join(REPO_ROOT, FULL), 'utf8'); } catch { return ''; } })();
  const fj = G.parseJobs(fullText);
  const inMatrix = m => fj.filter(j => j.matrix === m);
  const shardsOk = (re, n) => { const got = inMatrix('mutants').map(j => (re.exec(j.run) || [])[1]).filter(Boolean); return got.length === n && new Set(got).size === n && got.every(x => x.endsWith('/' + n)); };
  const mp = id => Number((new RegExp(`^  ${id}:\\n(?:(?: {3,}.*|\\s*)\\n)*?\\s+max-parallel: (\\d+)`, 'm').exec(fullText) || [])[1]);
  check('T6 full.yml: checks (max-parallel 4) and mutants (14 CLI + 4 function + 3 search shards, max-parallel 7): 11 slots, 9 stay free for a land run; gitleaks and actionlint are ci.yml jobs only',
    inMatrix('mutants').length === 21 && mp('checks') === 4 && mp('mutants') === 7 && !/actionlint|gitleaks detect/.test(fullText), JSON.stringify({ checks: inMatrix('checks').length, mutants: inMatrix('mutants').length, p: [mp('checks'), mp('mutants')] }));
  check('T6 full.yml: every CLI shard i/14, function shard i/4 and search shard i/3 once', shardsOk(/ci-heavy\.mjs --shard (\d+\/\d+)/, 14) && shardsOk(/ci-functions\.mjs --shard (\d+\/\d+)/, 4) && shardsOk(/ci-tests\.mjs --mutants --shard (\d+\/\d+)/, 3), inMatrix('mutants').map(j => j.id).join());
  check('T6 full.yml: the CLI entry runs ci-heavy.mjs --suite (units and database()) with postgres: true',
    /^ {10}- id: cli\n(?: {12}.*\n)*? {12}postgres: true\n(?: {12}.*\n)*? {14}node tools\/omnikom-cli\/test\/ci-heavy\.mjs --suite\n/m.test(fullText), 'full.yml');
  check('T6 full.yml: triggers (master, 02:17 nightly, dispatch, *-fullproof), concurrency group full without cancel, alert needs both on failure()',
    /concurrency:\n  group: full\n  cancel-in-progress: false/.test(fullText) && /cron: '17 2 \* \* \*'/.test(fullText) && /workflow_dispatch:/.test(fullText) && /check\/\*\/\*-fullproof/.test(fullText) && /branches: \[master, 'check\/\*\/\*-fullproof'\]/.test(fullText) &&
    /\n  alert:\n(?:.*\n)*?    needs: \[checks, mutants\]\n    if: failure\(\)/.test(fullText), 'full.yml');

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
    const runs = [{ databaseId: 9, headSha: 'c'.repeat(40), conclusion: 'success', url: 'u9' }];
    const agh = makeFakeGh(() => ({ runs }));
    const range = await A.alertRange({ gh: agh, repo: 'o/r', sha: 'd'.repeat(40) });
    const none = await A.alertRange({ gh: makeFakeGh(() => ({ runs: [] })), repo: 'o/r', sha: 'd'.repeat(40) });
    const mail = A.alertMail({ runUrl: 'https://github.com/o/r/actions/runs/5', red: ['platform CLI mutants, shard 3 of 14'], range });
    const sent = [];
    const dry = await A.sendAlert(mail, { env: { ALERTS_TO: 'a@example.invalid', RESEND_API_KEY: 'k', LEAD_ALERT_FROM: 'f@example.invalid' }, dryRun: true, fetchImpl: async (...x) => { sent.push(x); return { ok: true, status: 200 }; } });
    check('T7 alert: the range starts at the last green full.yml run (gh run list --workflow full.yml --status success), none when there is none',
      range.from === 'c'.repeat(40) && range.to === 'd'.repeat(40) && range.text === `${'c'.repeat(12)}..${'d'.repeat(12)}` && none.from === null && /no green full\.yml run/.test(none.text) &&
      agh.calls.some(a => a.join(' ').includes('--workflow full.yml') && a.join(' ').includes('--status success')), JSON.stringify({ range, none, calls: agh.calls }));
    check('T7 alert: the mail names the run link, the red entries and the range, its subject is marked; a dry run sends nothing',
      /^\[full\.yml red\]/.test(mail.subject) && mail.text.includes('https://github.com/o/r/actions/runs/5') && mail.text.includes('platform CLI mutants, shard 3 of 14') && mail.text.includes(range.text) && sent.length === 0 && dry.sent === false, JSON.stringify({ mail, dry }));
  }

  // ---- T8: the real tree: 0 unmapped code files outside no-test.tsv
  if (!sel.__error) {
    const noTest = sel.parseNoTest(realSrc.read(sel.NO_TEST) || '');
    const code = realGraph.files.filter(sel.isCode);
    const r = sel.select({ changed: code, graph: realGraph, source: realSrc, noTest, entries });
    const stale = [...noTest.keys()].filter(p => !realGraph.fileSet.has(p));
    check(`T8 the real tree: 0 of ${code.length} code files unmapped outside no-test.tsv (${noTest.size} rows), no row names a missing file`, r.unmapped.length === 0 && stale.length === 0, `${r.unmapped.length} unmapped: ${r.unmapped.slice(0, 15).join(' ')}; stale rows: ${stale.slice(0, 5).join(' ')}`);
  } else check('T8 the real tree: lib/select.mjs loads', false, sel.__error);
}
