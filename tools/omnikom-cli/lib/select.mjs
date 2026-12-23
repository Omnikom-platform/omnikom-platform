// select.mjs: what a change runs before it lands (CI-DIET, owner M424 "I want a test to take a few seconds"). One selector for CI (ci.yml's one job)
// and the laptop (`omnikom test --changed`). The changed files (lib/ci-base.mjs) are mapped through the one graph (lib/graph.mjs) to the FAST
// steps below; mutants, the CLI full suite, the industry run and order proof never run here: they run in .github/workflows/full.yml (master, nightly).
//   STEPS      a step runs when its script's reach (import closure + the files those read) holds a changed file; always: on every change.
//   lockfiles  the lockfile age check runs for a changed lockfile, and for a change to the check itself.
//   postgres   a database wall runs only for a change under supabase/migrations/ or in the wall's own folder (head 19:25 (f)).
//   fixtures   a file under <dir>/test/fixture(s)/ runs the steps whose script is under <dir>/test/.
//   ALL        a change to ci.yml, full.yml, this file, graph.mjs or no-test.tsv runs every FAST step (no wall).
//   UNMAPPED   a file that no step, no full.yml job and no gate reaches, that is no document, and that no-test.tsv does not list, fails the selection (code, config, data).
//   documents  .md, .txt, .mmd diagrams, pictures and the records under work/, archive/, film/ pass when no test reaches them, and the selection names them (NO TEST REACHES).
//              A step that runs on every change counts as reaching a file only when it imports it or declares it in reads.
//   deleted    a deleted file is printed; a TEST file or step script that is deleted or left empty is red unless the code it tested goes in the same change or no-test.tsv gives the reason.
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, delimiter } from 'node:path';
import { buildGraph, entryPoints, closureOf, workingTreeSource, tokenize } from './graph.mjs';
import { changedSinceBase } from './ci-base.mjs';
import { isLockfile } from './lockfiles.mjs';
import { FN_LIST, functionRows, ownRow } from '../test/ci-functions.mjs';
import { makeGit } from './git.mjs';
import { result } from './ctx.mjs';
import { Usage } from './errors.mjs';

// one folder per checkout: two worktrees running at once must not read each other's index
const ICM_OUT = join(tmpdir(), 'omnikom-icm-select-' + createHash('sha256').update(import.meta.url).digest('hex').slice(0, 12));
const S = (name, script, o = {}) => ({ name, script, args: [], ...o });
const SKILL = 'skills/programmatic-enterprise-web-performance/scripts/';
const SKILL_COPIED = [SKILL, 'skills/programmatic-enterprise-web-performance/schemas/'];   // the seo-run tests copy these into a fake skill by a listing
const ADV = (name, f) => S(name, 'factory/advisor/' + f, { npm: 'factory/advisor' });
// what the dashboard's tests and build read outside apps/dashboard; a last '/' = the folder, a file deleted from it too. test/select.mjs lists the reads from the code and is red
// when one is not here (CI 51159027351: a step added to pipeline.json turned the dashboard red, and no job of that change had run its tests)
const DASHBOARD_READS = [
  'skills/programmatic-enterprise-web-performance/client-copy/fixes.json', 'skills/programmatic-enterprise-web-performance/scripts/client-board-contract.json', 'tools/omnikom-cli/commands/take.mjs',
  ...['pipeline.json', 'rules/industries/', 'schemas/engine-parts.json', 'schemas/profile-inputs.json', 'scripts/confirm-profile.mjs', 'scripts/lib-approval-files.mjs'].map(f => 'skills/programmatic-enterprise-web-performance/' + f),
  'contracts/seo-limits.json', 'docs/blueprint/16-DESIGN-PARTS.md', 'factory/lib/render.mjs', 'factory/test/fixtures/export-test-demo-a.json', 'sites/', 'tools/audit/index.mjs', 'tools/audit/names.json',
  'supabase/tests/tenancy.test.sql', 'supabase/auth-emails/', 'supabase/check-auth-settings.mjs', 'supabase/set-auth-settings.mjs', 'supabase/set-data-api.mjs', 'docs/blueprint/04-DASHBOARD.md',
  ...['20261204000056_beta_tables', '20261204000057_beta_writes', '20261206000060_client_families', '20261206000061_client_entries', '20261208000068_intake_questions', '20261209000069_finish_link'].map(f => `supabase/migrations/${f}.sql`),
];
export const STEPS = [
  // icm/ is not tracked (S25c part 2): the index is generated into a temp dir, then checked there
  S('ICM index is generated', 'tools/icm/index.mjs', { args: ['--out', ICM_OUT], always: true }),
  S('ICM index is fresh', 'tools/icm/index.mjs', { args: ['--check', '--out', ICM_OUT], always: true }),
  S('ICM mutant targets', 'tools/icm/test/mutate.mjs', { args: ['--targets'], always: true }),
  S('One owner per path', 'tools/departments/check.mjs', { always: true }),
  // NO-PAID-DATA: one standing order = one test file in tools/standing-orders/; group set here so the GROUP_STEPS line stays apart from other jobs' edits
  S('standing orders checks', 'tools/standing-orders/run.mjs', { always: true, reads: ['tools/standing-orders/'], group: 'cli' }),
  S('contract tests', 'contracts/test/run.mjs'),
  S('test cluster ports', 'supabase/tests/cluster-port.test.mjs'),
  S('mutant lists', 'supabase/tests/mutant-lists.test.mjs'),
  S('wall select', 'supabase/tests/wall-select.test.mjs'),
  S('real migration failure named', 'supabase/tests/real-failure.test.mjs'),
  S('test cluster port probe', 'supabase/tests/port-probe.mjs'),
  S('head land-script gate (gate-lib)', 'factory/briefs/gate-lib.test.mjs'),
  S('test alert tests', 'supabase/ops/test/alerts-test-alert.test.mjs'),
  S('bring-up tests', 'supabase/ops/test/bring-up.test.mjs'),
  // reads: it lists .github/production and .github/workflows at run time (the graph cannot see them); group set here, like standing orders
  S('database client version', 'supabase/ops/test/pg-client.test.mjs', { group: 'gates', reads: ['.github/production/', '.github/workflows/'] }),
  S('alert sender tools', 'tools/test/test-alert-sender.mjs'),
  S('function deploy tool', 'tools/test/test-deploy-functions.mjs'),
  S('pages deploy argv', 'tools/test/test-pages-project.mjs'),
  // reads: the gate lists the tracked tools/*.mjs by git ls-files at run time (the graph cannot see them), its allow list names take-db.mjs:29 and harness.mjs:134 by line, and staging.mjs and mutate.mjs hold the psql spawns and the mutant text it scans; a change to one of these four runs it (a full run caught a red that ci.yml missed)
  S('psql argv gate', 'tools/test/test-psql-argv.mjs', { always: true, group: 'departments', reads: ['tools/omnikom-cli/commands/staging.mjs', 'tools/omnikom-cli/test/mutate.mjs', 'tools/omnikom-cli/test/harness.mjs', 'tools/omnikom-cli/test/take-db.mjs'] }),
  S('e2e cleanup', 'supabase/tests/e2e-cleanup.test.mjs'),
  S('dashboard preview port', 'apps/dashboard/tests/preview-port.test.mjs'),
  S('gate parts', 'docs/blueprint/specs/run-all-gates.test.mjs'),
  S('specs + traceability', 'docs/blueprint/specs/check-specs.mjs'),
  S('specs: deployed-function rule', 'docs/blueprint/specs/check-specs.test.mjs'),
  S('machine-call signature', 'supabase/functions/_shared/signature.test.mjs'),
  S('no model in runtime (D38)', 'docs/blueprint/specs/check-no-model.test.mjs'),
  S('site manifest tests', 'tools/golive/site-manifest.test.mjs'),
  // reads: the fake repo it builds copies lib-*.mjs and fixtures by a path made at run time, which the graph cannot see (84eee7ff: lib-sitting.mjs was new and the step was skipped)
  S('search gate tests', 'tools/golive/search-gate.test.mjs', { reads: [SKILL, 'skills/programmatic-enterprise-web-performance/fixtures/'] }),
  S('site sign tests', 'tools/site-sign/sign-site.test.mjs'),
  S('site seal tests', 'tools/site-sign/seal-site.test.mjs'),
  S('site deploy tests', 'tools/site-sign/deploy-signed.test.mjs'),
  S('site project tests', 'tools/site-sign/project-api.test.mjs'),
  S('process guard tests', 'tools/proc-guard/test/run.mjs'),
  // PROVEN-LOCK: a proven function, its proof test or a row of proven/PROVEN.json changes only with a PROVEN-CHANGE line in a commit message of the range (always: a change anywhere can hit a proven function)
  S('proven lock', 'tools/proven-guard.mjs', { always: true }),   // its base is lib/ci-base.mjs's: origin/master in CI, backup-gh/master on the laptop, none = FAIL
  S('proven guard tests', 'tools/proven-guard.test.mjs'),
  // GATE1 (HEAD 2026-12-22 11:50, KIT2-MIG1 review): the other tests that read the whole tree, so any file can turn them red; the seventh is 'psql argv gate' below.
  // Seconds on the loaded laptop, without mutants: client names 24, typed guard 5, warm guard 7, business shape 26, browse like a person 13, open plain 8, psql argv 7.
  S('Whole-tree client names', SKILL + 'test-client-names.mjs', { always: true }),
  S('Whole-tree typed Google guard', SKILL + 'test-google-typed-guard.mjs', { args: ['--no-mutants'], always: true }),
  S('Whole-tree warm Google guard', SKILL + 'test-google-warm-guard.mjs', { args: ['--no-mutants'], always: true }),
  S('Whole-tree business shape', SKILL + 'test-business-shape.mjs', { args: ['--no-mutants'], always: true }),
  S('Whole-tree browse like a person', SKILL + 'test-browse-like-person.mjs', { args: ['--no-mutants'], always: true }),
  S('Whole-tree open plain', SKILL + 'test-open-plain.mjs', { args: ['--no-mutants'], always: true }),
  S('deno check (changed functions)', null, { kind: 'deno', deno: true }),
  // LAND-RUNS-DENO: the Deno tests of the functions (a change to a function's code runs them before it lands; today's revert of SET-ANSWER-500 would land green without it)
  S('Deno tests (changed functions)', 'supabase/functions/test/run.mjs', { kind: 'denotest', deno: true, postgres: true }),
  S('Factory tests', 'factory/test/run.mjs'),
  // reads: the runner lists factory/gen/test/*.test.mjs at run time (the graph cannot see them); a change anywhere under factory/gen runs it, and a test file a builder adds there needs no further wiring
  S('Factory generator tests', 'factory/gen/test/run.mjs', { reads: ['factory/gen/'] }),
  // reads: the runner lists the *.test.mjs of factory/test, factory/looks/test and each factory/kits/<kit>/test at run time (the graph cannot see them); the kit and look folders, the emit generator and its trace preload are run through them
  S('Factory kit, look and emit tests', 'factory/test/run-kits.mjs', { group: 'factory', reads: ['factory/kits/', 'factory/looks/', 'factory/emit.mjs', 'factory/emit/', 'factory/test/emit.test.mjs', 'factory/test/emit-fs-trace.mjs', 'factory/test/plan-to-site.test.mjs', 'factory/plan-to-site.mjs', 'factory/lib/scaffold/', 'contracts/page-types/'] }),
  S('Runner tests', 'factory/runner/test/run.mjs', { npm: 'factory/runner' }),
  S('Audit tests', 'tools/audit/test/run.mjs'),
  S('Search skill tests', SKILL + 'ci-tests.mjs', { owns: 'skill' }),
  S('Collector tests', 'skills/programmatic-enterprise-web-performance/collector/test/run-offline.mjs'),
  S('Collector tests (installed packages)', 'skills/programmatic-enterprise-web-performance/collector/test/run-with-deps.mjs', { npm: 'skills/programmatic-enterprise-web-performance/collector' }),
  S('CLI unit tests', 'tools/omnikom-cli/test/run.mjs', { args: ['--unit'], reads: [...SKILL_COPIED, '.github/workflows/restore-drill.yml', '.github/workflows/keepalive.yml'] }),   // reads: the two workflows job-alarm.mjs checks
  S('CLI changed-parts mutants', 'tools/omnikom-cli/test/mutate.mjs', { changedOnly: true }),
  S('Function changed-parts mutants', 'tools/omnikom-cli/test/ci-functions.mjs', { args: ['--changed-parts'], fnParts: true, postgres: true, deno: true }),
  S('Search skill changed-parts mutants', SKILL + 'ci-tests.mjs', { skillMutants: true }),
  S('Team kit hook tests', 'tools/omnikom-cli/test/ci-team-kit.mjs'),
  // reads: the runner lists the *.test.mjs of tools/kit/test at run time and the tests run the .ps1 files; a change anywhere under tools/kit runs it
  S('New-machine kit tests', 'tools/kit/test/run.mjs', { reads: ['tools/kit/'], group: 'departments', needs: ['gitleaks'] }),   // needs: programs of tools.json the runner image lacks; runSteps fetches the pinned copy first
  // always: these two tests git-grep the whole tree, so a change to any file can turn them red (bddd615e, one migration, was green in CI while T-I3 was red); a new test of that kind is added here
  S('Whole-tree path tests (kit T-I3, T-I5)', 'tools/kit/test/run.mjs', { args: ['--only', 'T-I3,T-I5'], always: true, group: 'departments' }),
  // reads: the files above bring what they import (owns takes the files themselves)
  S('Dashboard tests', 'apps/dashboard/scripts/ci.mjs', { owns: 'dashboard', reads: DASHBOARD_READS }),
  // rows: the rows of apps/dashboard/tests/unit-mutants.json whose file or test a change touches (--files); every row under full=true and in full.yml; no all-trigger runs them
  S('Dashboard unit mutants', 'apps/dashboard/tests/unit-mutants.mjs', { owns: 'dashmut', rows: true }),
  S('Dashboard mutant runner tests', 'apps/dashboard/tests/unit-mutants.test.mjs'),
  S('Department tool tests', 'tools/departments/test/run.mjs'),
  S('Client record tests', 'clients/test/run.mjs'),
  S('ICM tests', 'tools/icm/test/run.mjs'),
  S('ICM target tests', 'tools/icm/test/targets.mjs'),
  // the map of the engine (work/map/register.json): always, because a change anywhere can remove or double a listed file
  S('Engine register check', 'tools/register/check.mjs', { always: true, group: 'departments' }),
  S('Engine register mutant targets', 'tools/register/test/mutate.mjs', { args: ['--targets'], always: true, group: 'departments' }),
  // reads: the tests spawn check.mjs and page.mjs by a path made at run time
  S('Engine register tests', 'tools/register/test/run.mjs', { reads: ['tools/register/'], group: 'departments' }),
  S('Lead endpoint tests', 'factory/worker/test/run.mjs'),
  S('Secret receiver tests', 'tools/test/test-secret-receiver.mjs'),
  S('Site backup URL tests', 'tools/site-backup/test-urls.mjs'),
  S('Client files', 'clients/check.mjs'),
  // owns: the lint also holds every migration to the record of landed bytes (KIT2-MIG1); a deleted migration is in no graph, so the path picks it
  S('Migration lint (the real folder)', 'tools/migration-lint/lint.mjs', { owns: 'migrations' }),
  S('Migration lint tests', 'tools/migration-lint/test/run.mjs'),
  S('Dependency scan tests', 'tools/test/test-dep-scan.mjs'),
  // reads: the test imports the script by a path made at run time (LOCK_AGE_UNDER_TEST or dirname), which the graph cannot see
  S('Lockfile age tests', 'tools/test/test-lock-age.mjs', { reads: ['tools/test/lock-age.mjs', 'tools/test/lock-age-allow.json', 'tools/omnikom-cli/lib/lockfiles.mjs'] }),
  // lockfiles: the step runs when a lockfile, or the check itself (its script, its imports, the list of yeses), changed (LOCK-AGE: every version new against master is 7 days old; it asks the registry)
  S('lockfile age (new versions are 7 days old)', 'tools/test/lock-age.mjs', { lockfiles: true, reads: ['tools/test/lock-age-allow.json'] }),
  ADV('Advisor flow tests', 'test/test-flows.mjs'), ADV('Advisor budget test', 'test/test-budget.mjs'), ADV('Advisor pack validator tests', 'test/test-validate.mjs'),
  ADV('Advisor no-meaning tests', 'test/test-no-meaning.mjs'), ADV('Advisor intent-miss tests', 'test/test-intent-misses.mjs'),
  ADV('Advisor pattern rewrite tests', 'test/test-rewrites.mjs'), ADV('Advisor 5.1 compiler tests', 'test/test-compile-51.mjs'), ADV('Advisor engine names no client text', 'test/no-client-text.mjs'),
  ADV('Advisor golden turns', 'test/golden-turns.mjs'), ADV('Advisor session report tests', 'test/test-report.mjs'), ADV('Advisor provision script tests', 'test/test-provision.mjs'),
  // the database walls: Postgres starts only for these (postgres: true)
  // noMutants: a change under supabase/migrations/ alone runs the walls with --changed-migration <file> each (the real migration, the upgrade case and only the mutants whose wall text is in those files); --jobs 4 pools the mutants (CI-DIET-4); the walls' own folder runs them with mutants
  S('database walls', 'supabase/tests/run-local.mjs', { args: ['--jobs', '4'], postgres: true, noMutants: true }),
  S('publish-ready parity (SQL vs JS)', 'supabase/tests/publish-parity.mjs', { postgres: true }),
  S('Migration applier proof', 'tools/migration-lint/test/apply-proof.mjs', { postgres: true }),
  S('inbox-state tests', 'supabase/ops/test/inbox-state.test.mjs', { postgres: true }),
  S('alerts tests', 'supabase/ops/test/alerts.test.mjs', { postgres: true }),
  S('promote-check tests', 'supabase/ops/test/promote-check.test.mjs', { postgres: true }),
  S('backup tests', 'supabase/ops/test/backup.test.mjs', { postgres: true }),
  S('restore drill tests', 'supabase/ops/test/6b-drill.test.mjs', { postgres: true }),
  // run.mjs --db: only the database() part of the CLI suite; picked for a file database() reaches (databaseReach), never for a change to run.mjs or lib alone
  S('CLI database tests', 'tools/omnikom-cli/test/run.mjs', { args: ['--db'], postgres: true, owns: 'db', reads: SKILL_COPIED }),
];
// every step under apps/dashboard installs the dashboard's packages first, whatever job or change picks it (CI 51160299246); only scripts/ci.mjs does not need it: npm ci is its own first step
for (const s of STEPS) if (/^apps\/dashboard\//.test(s.script || '') && s.script !== 'apps/dashboard/scripts/ci.mjs') s.npm = 'apps/dashboard';
// CI-DIET turn 6: the ruleset 27752725 requires 9 check names, so ci.yml has 9 jobs and each runs one group (`test --changed --group <id>`).
// One more group, audit-mutants, is its own ci.yml job (not a required check; land waits for every job of ci.yml): the search skill changed-parts mutants
// left the audit job when 13.6 min of its tests plus 16.2 min of test-ci-tests.mjs's 48 seeded faults hit its 30-min limit (CI 50558934514).
// Every FAST step is in exactly one group; a group no change reaches prints SKIP and passes. secrets and workflows hold no step: their jobs scan with gitleaks / actionlint.
export const GROUPS = ['gates', 'factory', 'functions', 'audit', 'audit-mutants', 'cli', 'dashboard', 'departments', 'secrets', 'workflows'];
const GROUP_STEPS = { "gates": [ "CLI database tests", "ICM mutant targets", "contract tests", "test cluster ports", "mutant lists", "wall select", "real migration failure named", "test cluster port probe", "deno check (changed functions)", "Deno tests (changed functions)", "gate parts", "specs + traceability", "specs: deployed-function rule", "machine-call signature", "no model in runtime (D38)", "Migration lint (the real folder)", "Migration lint tests", "e2e cleanup", "dashboard preview port", "database walls", "publish-ready parity (SQL vs JS)", "Migration applier proof", "inbox-state tests", "alerts tests", "promote-check tests", "backup tests", "restore drill tests", "Function changed-parts mutants" ], "factory": [ "head land-script gate (gate-lib)", "Factory tests", "Factory generator tests", "Runner tests", "Lead endpoint tests", "Advisor flow tests", "Advisor budget test", "Advisor pack validator tests", "Advisor no-meaning tests", "Advisor intent-miss tests", "Advisor pattern rewrite tests", "Advisor 5.1 compiler tests", "Advisor engine names no client text", "Advisor golden turns", "Advisor session report tests", "Advisor provision script tests" ], "functions": [ "function deploy tool" ], "audit": [ "Whole-tree client names", "Whole-tree typed Google guard", "Whole-tree warm Google guard", "Whole-tree business shape", "Whole-tree browse like a person", "Whole-tree open plain", "Audit tests", "Search skill tests", "Collector tests", "Collector tests (installed packages)", "search gate tests" ], "audit-mutants": [ "Search skill changed-parts mutants" ], "cli": [ "CLI unit tests", "CLI changed-parts mutants", "Team kit hook tests", "process guard tests", "proven guard tests", "proven lock" ], "dashboard": [ "Dashboard tests", "Dashboard unit mutants", "Dashboard mutant runner tests" ], "departments": [ "ICM index is fresh", "ICM index is generated", "One owner per path", "Department tool tests", "Client record tests", "Records-out tests", "ICM tests", "ICM target tests", "Client files", "site manifest tests", "site sign tests", "site seal tests", "site deploy tests", "site project tests", "Secret receiver tests", "Site backup URL tests", "Dependency scan tests", "Lockfile age tests", "lockfile age (new versions are 7 days old)", "test alert tests", "bring-up tests", "alert sender tools", "pages deploy argv" ] };
for (const [g, names] of Object.entries(GROUP_STEPS)) for (const n of names) { const s = STEPS.find(x => x.name === n); if (s) s.group = g; }
export const ALL_TRIGGERS = ['.github/workflows/ci.yml', '.github/workflows/full.yml', 'tools/omnikom-cli/lib/select.mjs', 'tools/omnikom-cli/lib/graph.mjs', 'tools/omnikom-cli/no-test.tsv'];
export const NO_TEST = 'tools/omnikom-cli/no-test.tsv';
const CODE = new Set(['.mjs', '.js', '.cjs', '.ts', '.tsx', '.sql', '.sh', '.ps1']);
export const isCode = p => CODE.has(extname(p).toLowerCase()) && !/^(work|archive|film)\//.test(p);
const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
export const isDoc = p => /\.(md|txt|mmd|png|jpe?g|gif|svg|webp|avif|ico)$/i.test(p) || /^(work|archive|film)\//.test(p);
export const isTestFile = p => isCode(p) && !/(^|\/)fixtures?\//.test(p) && (/\.(test|spec)\.\w+$/.test(p) || /(^|\/)test[-_][^/]*$/.test(p) || /(^|\/)tests?\/[^/]+$/.test(p));
// nothing but blank lines and comments: a test file left like this tests nothing
const isBlank = text => !String(text ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|#|--).*$/gm, '').trim();
const stem = p => p.slice(p.lastIndexOf('/') + 1).replace(/\.\w+$/, '').replace(/\.(test|spec)$|[-_]test$|^test[-_]/, '');
// the deleted (or emptied) test files whose tested code is still here; the script of a step is a test whatever its name. The code a test tested: a deleted code
// file of its name (run, index, main and all name no code), or every code file it imports or reads
// (in the graph with the deleted files put back as they were at the base). `moved` is old path -> new path.
function deletedTests(gone, { source, before, noTest, moved, steps }) {
  const scripts = new Set(steps.map(s => s.script)), isTest = f => isTestFile(f) || scripts.has(f);
  const tests = gone.filter(f => isTest(f) && !noTest.has(f) && !isTest(moved.get(f) || ''));
  if (!tests.length) return [];
  const back = new Set(gone);
  const read = p => (back.has(p) ? before(p) : source.read(p));
  const was = buildGraph({ ...source, files: [...new Set([...source.files, ...gone])], read, readMany: ps => new Map(ps.map(p => [p, read(p)])) });
  const goneCode = gone.filter(f => isCode(f) && !isTest(f) && !/^(run|index|main|all)$/.test(stem(f)));
  return tests.filter(t => {
    if (goneCode.some(f => stem(f) === stem(t))) return false;
    const tested = [...(was.imports.get(t) || []), ...(was.reads.get(t) || [])].filter(f => isCode(f) && !isTest(f));
    return !(tested.length && tested.every(f => back.has(f)));
  });
}

// no-test.tsv: path <TAB> owner <TAB> why; '#' lines and the header row are skipped -> Map(path -> { owner, why })
export function parseNoTest(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [path, owner = '', why = ''] = line.split('\t');
    if (path === 'path') continue;
    out.set(path.trim(), { owner: owner.trim(), why: why.trim() });
  }
  return out;
}

// the files run.mjs imports and database() calls into: `import { a } from './x.mjs'` where a is named inside the body of async function database()
export function databaseReach(text, dir = 'tools/omnikom-cli/test/') {
  const t = String(text || ''), at = t.indexOf('async function database()');
  if (at < 0) return [];
  const body = t.slice(at, (t.indexOf('\n}\n', at) + 1 || t.length));
  const out = [];
  for (const m of t.matchAll(/^import \{([^}]*)\} from '\.\/([\w.-]+\.mjs)';/gm)) if (m[1].split(',').some(n => new RegExp('\\b' + n.trim().split(/\s+as\s+/).pop() + '\\b').test(body))) out.push(dir + m[2]);
  return out;
}
const OWNS = {
  dashboard: f => /^apps\/dashboard\//.test(f) || DASHBOARD_READS.some(d => (d.endsWith('/') ? f.startsWith(d) : f === d)),
  dashmut: f => /^apps\/dashboard\/src\//.test(f),
  skill: (f, c) => c.skillFiles.has(f),
  db: (f, c) => c.dbFiles.has(f),
  migrations: f => f.startsWith('supabase/migrations/') || f === 'tools/migration-lint/landed.tsv',
};

// the import closure of the roots; plus every file they read or declare (a folder = every file under it); plus the import closure of those (a copied module brings its imports)
const reachOf = (graph, roots, declared = []) => {
  const closure = closureOf(graph.imports, roots);
  const out = new Set(closure);
  const via = new Set();
  for (const f of closure) for (const to of graph.reads.get(f) || []) via.add(to);
  for (const d of declared) for (const to of graph.resolvePath(d)) via.add(to);
  for (const f of closureOf(graph.imports, [...via])) out.add(f);
  return out;
};

// the guard for the class: a step script (or a file it imports) that copies with join(<base>, 'lit', <variable>) (a listing or a glob) gives the graph no read edge; a fixed-name copy is out of this guard; the step must declare reads
// that hold that folder, or its script must have a no-test.tsv row. -> ['<step>: <file> copies "<lit/path>" ...']
export function copyGaps({ graph, source, steps = STEPS, noTest = new Map() }) {
  const out = [];
  for (const s of steps) {
    if (!s.script || !graph.fileSet.has(s.script) || noTest.has(s.script)) continue;
    const declared = [...new Set((s.reads || []).flatMap(d => graph.resolvePath(d)))];
    for (const f of closureOf(graph.imports, [s.script])) {
      if (!/\.(mjs|js|cjs|ts)$/.test(f)) continue;
      const toks = tokenize(source.read(f) || '');
      for (let k = 0; k + 1 < toks.length; k++) {
        if (!(toks[k].t === 'id' && /^(copyFileSync|cpSync)$/.test(toks[k].v) && toks[k + 1].t === 'p' && toks[k + 1].v === '(')) continue;
        const arg = []; let depth = 0;
        for (let j = k + 2; j < toks.length; j++) { const t = toks[j]; if (t.t === 'p' && '([{'.includes(t.v)) depth++; if (t.t === 'p' && ')]}'.includes(t.v)) { if (depth === 0) break; depth--; } if (depth === 0 && t.t === 'p' && t.v === ',') break; arg.push(t); }
        if (!arg.some(t => t.t === 'id' && /^(join|resolve)$/.test(t.v))) continue;
        const jAt = arg.findIndex(t => t.t === 'id' && /^(join|resolve)$/.test(t.v));
        const parts = [[]]; { let d = 0; for (const t of arg.slice(jAt + 2)) { if (t.t === 'p' && '([{'.includes(t.v)) d++; if (t.t === 'p' && ')]}'.includes(t.v)) { if (d === 0) break; d--; } if (d === 0 && t.t === 'p' && t.v === ',') { parts.push([]); continue; } parts[parts.length - 1].push(t); } }
        if (!parts.slice(1).some(a => !(a.length === 1 && (a[0].t === 'str' || (a[0].t === 'tpl' && !a[0].interp))))) continue;   // every piece after the base is a literal: a fixed name, not a listing or a glob
        const rel = arg.filter(t => t.t === 'str' || (t.t === 'tpl' && !t.interp)).map(t => t.v).join('/');
        if (!rel) continue;
        const named = p => p === rel || p.startsWith(rel + '/') || p.endsWith('/' + rel) || p.includes('/' + rel + '/');
        if ((graph.reads.get(f) || new Set()).size && [...graph.reads.get(f)].some(named)) continue;   // the graph resolved it
        if (declared.some(named)) continue;
        out.push(`${s.name}: ${f} copies '${rel}' by a path the graph cannot resolve; declare reads: [...] on the step, or list the script in no-test.tsv`);
      }
    }
  }
  return out;
}
const fixtureTestDir = f => { const m = /^(.*\/test)\/fixtures?\//.exec(f) || /^(test)\/fixtures?\//.exec(f); return m ? m[1] + '/' : null; };

// changed: repo paths; graph: buildGraph(source); source: { read }; noTest: parseNoTest(...); all: a reason to run every FAST step (fail safe)
// -> { steps: [{ name, cmd, files, postgres, deno, npm }], skipped: [name], unmapped, fullOnly, listed, postgres, deno, all }
// the rows of tools/omnikom-cli/test/mutate.mjs, read from its text: { file, db }. A row that goes on past its line counts as db (Postgres is the safe side).
const mutRows = source => String(source.read('tools/omnikom-cli/test/mutate.mjs') || '').split('\n').flatMap(l => {
  const x = /^\s*\[\s*(['"`])(?:\\.|(?!\1).)*\1\s*,\s*(['"`])([^'"`]+)\2/.exec(l);
  return x ? [{ file: x[3], db: /,\s*['"]db['"]\s*(,\s*\[[^\]]*\]\s*)?\]\s*,?\s*(\/\/.*)?$/.test(l) || !/\]\s*,?\s*(\/\/.*)?$/.test(l) }] : [];
});
const mutDb = (source, files) => mutRows(source).some(r => r.db && files.includes('tools/omnikom-cli/' + r.file));
export function select({ changed, graph, source, noTest = new Map(), steps = STEPS, entries = null, all = null, full = false, before = () => null, moved = new Map() }) {
  entries = entries || entryPoints(graph, source);
  const present = steps.filter(s => s.kind === 'deno' || graph.fileSet.has(s.script));
  const reach = new Map(present.filter(s => s.script).map(s => [s, reachOf(graph, [s.script], s.reads || [])]));
  const skillList = (() => { try { return JSON.parse(source.read(SKILL + 'ci-tests.json') || '[]'); } catch { return []; } })();
  const skillFiles = new Set(skillList.length ? [SKILL + 'ci-tests.json', ...skillList.flatMap(e => [...reachOf(graph, [SKILL + e.file])].concat(SKILL + e.file))] : []);
  // the entries with seeded faults, each with its reach (its test file and what it imports): a change to one of them picks the skill mutants of that entry
  const skillMut = skillList.filter(e => Array.isArray(e.mutants) && e.mutants.length).map(e => ({ file: e.file, set: new Set([SKILL + e.file, ...reachOf(graph, [SKILL + e.file])]) }));
  const dbFiles = new Set(databaseReach(source.read('tools/omnikom-cli/test/run.mjs')));
  const ctx = { skillFiles, dbFiles };
  const trigger = changed.find(f => ALL_TRIGGERS.includes(f));
  const allWhy = full ? 'OMNIKOM_CI_FULL=1' : all || (trigger ? `${trigger} changed` : null);
  const picked = new Map();
  const pick = (s, f) => (picked.get(s) || picked.set(s, []).get(s)).push(f);
  const unmapped = [], fullOnly = [], listed = [], unreached = [], deleted = [], emptied = [];
  const always = new Map(present.filter(s => s.always).map(s => [s, new Set([...closureOf(graph.imports, [s.script]), ...(s.reads || []).flatMap(d => graph.resolvePath(d))])]));
  for (const f of changed) {
    const gone = !graph.fileSet.has(f) || source.read(f) === null;
    if (gone) deleted.push(f);
    else if ((isTestFile(f) || steps.some(s => s.script === f)) && isBlank(source.read(f))) emptied.push(f);
    let hit = ALL_TRIGGERS.includes(f);
    const fx = fixtureTestDir(f);
    for (const s of present) {
      if (s.skillMutants) { if (skillMut.some(e => e.set.has(f))) pick(s, f); continue; }
      if (s.fnParts) { if (f === FN_LIST || f === s.script || functionRows(source.read(FN_LIST)).some(r => ownRow(r) && r.file === f)) pick(s, f); continue; }
      if (s.changedOnly) { if (mutRows(source).some(r => 'tools/omnikom-cli/' + r.file === f)) pick(s, f); continue; }
      if (s.lockfiles) { if (isLockfile(f) || reach.get(s).has(f)) { pick(s, f); hit = true; } continue; }
      if (s.always) { pick(s, f); if (always.get(s).has(f)) hit = true; continue; }
      if (s.kind === 'denotest') { if (/^supabase\/functions\/.+\.(tsx?|mjs)$/.test(f) && graph.fileSet.has(f)) { pick(s, f); hit = true; } continue; }
      if (s.kind === 'deno') { if (/^supabase\/functions\/.+\.tsx?$/.test(f) && graph.fileSet.has(f)) { pick(s, f); hit = true; } continue; }
      if (s.owns && OWNS[s.owns](f, ctx)) { hit = true; pick(s, f); continue; }
      if (s.owns === 'db') continue;
      if (!(reach.get(s).has(f) || (fx && s.script.startsWith(fx)))) continue;
      hit = true;
      if (s.postgres && !(f.startsWith('supabase/migrations/') || f.startsWith(dirOf(s.script) + '/'))) continue;
      pick(s, f);
    }
    if (hit || gone) continue;
    if (entries.some(e => e.reach.has(f))) { fullOnly.push(f); continue; }
    if (isDoc(f)) { unreached.push(f); continue; }
    if (noTest.has(f)) { listed.push(f); continue; }
    unmapped.push(f);
  }
  if (allWhy) for (const s of present) if ((full || (!s.postgres && !s.changedOnly && !s.rows && !s.skillMutants && !s.fnParts)) && !picked.has(s)) pick(s, allWhy);   // full: also the postgres steps and every mutant row
  const chosen = present.filter(s => picked.has(s));
  // the Deno tests a change reaches: each changed test file itself, or the tests whose import closure holds the changed file; one changed file that no test reaches (a harness file, a function nothing tests) = the whole folder, never nothing
  const denoTestFiles = files => {
    const tests = (source.files || []).filter(p => /^supabase\/functions\/test\/[^/]+\.test\.ts$/.test(p)), out = new Set();
    for (const f of files) {
      const hits = tests.filter(t => t === f || closureOf(graph.imports, [t]).has(f));
      if (!hits.length) return [];
      hits.forEach(t => out.add(t));
    }
    return [...out].sort();
  };
  const cmdOf = s => {
    if (s.skillMutants) return ['node', s.script, '--mutants', ...skillMut.filter(e => picked.get(s).some(f => e.set.has(f))).flatMap(e => ['--file', e.file])];
    if (s.changedOnly) return ['node', s.script, ...(full ? [] : picked.get(s)).flatMap(f => ['--changed', f])];
    if (s.rows) return ['node', s.script, ...(!full && picked.get(s).every(f => /^apps\/dashboard\/src\//.test(f)) ? ['--files', ...picked.get(s)] : [])];   // a changed runner or row list runs every row
    if (s.kind === 'denotest') return ['node', s.script, ...(full ? [] : denoTestFiles(picked.get(s)))];
    if (s.kind !== 'deno') return ['node', s.script, ...s.args, ...(s.noMutants && !full && picked.get(s).length && picked.get(s).every(f => f.startsWith('supabase/migrations/')) ? picked.get(s).flatMap(f => ['--changed-migration', f]) : [])];
    const ts = picked.get(s).filter(f => /\.tsx?$/.test(f));
    return ts.length ? ['deno', 'check', ...ts] : ['deno', 'task', 'check'];
  };
  return {
    steps: chosen.map(s => ({ name: s.name, cmd: cmdOf(s), files: picked.get(s), changedOnly: !!s.changedOnly, postgres: !!s.postgres || (!!s.changedOnly && (full || mutDb(source, picked.get(s)))), deno: !!s.deno, npm: s.npm || null, needs: s.needs || [] })),
    skipped: present.filter(s => !picked.has(s)).map(s => s.name),
    unmapped, fullOnly, listed, unreached, deleted,
    deletedTests: deletedTests([...deleted, ...emptied], { source, before, noTest, moved, steps }),
    docsOnly: unreached.length > 0 && changed.every(f => unreached.includes(f) || (deleted.includes(f) && isDoc(f))),
    postgres: chosen.some(s => s.postgres || (s.changedOnly && (full || mutDb(source, picked.get(s))))), deno: chosen.some(s => s.deno), all: allWhy,
  };
}

// CI-DIET (rule 25 of docs/product/11-rules.md): the book, ci.yml and full.yml must agree on what a landing proves and what the nightly proves.
// B2 adds the land run's changed-parts mutants to ci.yml; until then the rule names them as the target and this asserts only what exists.
export function landRunProblems({ rules, ci, full }) {
  const bad = [];
  const r25 = ((/^25\. [\s\S]*?(?=\n26\. )/m.exec(rules) || [''])[0]).replace(/\s+/g, ' ');
  if (!r25.includes('A landing runs every normal test the change reaches plus the mutants of the files it changes')) bad.push('rule 25 does not say what a landing runs');
  if (!r25.includes('target 15 minutes')) bad.push('rule 25 names no 15 minute target');
  if (!r25.includes('full mutant sweep runs on master once a night')) bad.push('rule 25 does not say the full mutant sweep runs once a night');
  if (r25.includes('runs every job on every push')) bad.push('rule 25 still says ci.yml runs every job on every push');
  if (!ci.includes('CLI changed-parts mutants')) bad.push('ci.yml does not name the step "CLI changed-parts mutants"');
  if (!ci.includes('Function changed-parts mutants')) bad.push('ci.yml does not name the step "Function changed-parts mutants"');
  if (!ci.includes('Search skill changed-parts mutants')) bad.push('ci.yml does not name the step "Search skill changed-parts mutants"');
  if (!/^  schedule:\n\s+- cron:/m.test(full)) bad.push('full.yml has no schedule');
  if (!/^  mutants:$/m.test(full)) bad.push('full.yml has no mutants job');
  if (/^  mutants:$/m.test(ci)) bad.push('ci.yml has a full mutant job');
  return bad;
}
export const unmappedLine = f => `UNMAPPED ${f}: no test reaches it; add it to the graph or to no-test.tsv`;
export const deletedTestLine = f => `DELETED-TEST ${f}: deleted or left empty, and the code it tested is still here; delete that code in the same change or give the reason in no-test.tsv`;

// the working tree plus untracked files (a new file the laptop has not added yet)
export function laptopSource(git, root) {
  const s = workingTreeSource(git, root);
  const others = git.run(['ls-files', '--others', '--exclude-standard', '-z']);
  if (others.ok) s.files = [...new Set([...s.files, ...String(others.out).split('\0').filter(Boolean)])];
  return s;
}

const PG_BINS = ['/usr/lib/postgresql/16/bin'];
// a failing step shows every line that starts with FAIL or holds 'not ok', in order, then the last 40 lines; no line twice
export function failTail(text, last = 40) {
  const lines = String(text).trim().split(/\r?\n/);
  const keep = new Set();
  lines.forEach((l, i) => { if (/^FAIL\b|not ok/.test(l) || i >= lines.length - last) keep.add(i); });
  return [...keep].sort((a, b) => a - b).map(i => lines[i]);
}

// the changed-parts mutants step runs as this many parts, one per runner: the matrix job 'platform CLI mutants part k of 24' of ci.yml (its part list must equal 1..CHANGED_PARTS, test T9)
export const CHANGED_PARTS = 24;   // 21 until 2026-12-23: GitHub run 51252459429 planned 1223 s a part against PART_BUDGET_S
// the seconds one part may be planned at: the job limit of 1200 s less 90 s of setup (the setup is UNPROVEN until the proof push); test/mutate.mjs prints a red line and exits 1 over it
export const PART_BUDGET_S = 1110;

// the search skill changed-parts mutants (ci.yml job 'audit engine mutants part k of 22', group audit-mutants) run as SKILL_PARTS parts, one per runner.
// CI 50566871148: one job running every reached file hit its 30-min limit (test-ci-tests.mjs alone 22.8 min, 16.2 min in CI 50558934514: 1.41x between runs).
// The unit is one reached file, or one slice j/s of its mutants when skill-mutant-seconds.tsv gives it s > 1 slices (the test takes --mutant-slice j/s: the
// mutants at index x with x mod s = j - 1). Units go heaviest first to the least loaded part (ties: the lower part), so every reached mutant runs in exactly one part.
// K = 18: the plan of EVERY mutant file of ci-tests.json (a change to lib-test-kit.mjs reaches most of them) is at most 1054 s a part; 16 parts would be 1172 s.
// Budget 1200 s (20 min): at the 1.41x seen between two runs a part of 1200 s planned ends near 28.5 min, under the 30-min limit with the ~10 s setup.
export const SKILL_PARTS = 22;   // 18 until 2026-12-23: GitHub run 51252459429 planned up to 1354 s a part with the night's new test files
export const SKILL_PART_BUDGET_S = 1200;
export const SKILL_UNIT_MAX_S = 600;     // a file over this needs slices (test T14)
export const SKILL_DEFAULT_S = 300;      // a mutant file with no row in the seconds table (not measured yet) is planned at this
export const SKILL_SECONDS = 'tools/omnikom-cli/test/skill-mutant-seconds.tsv';
// file <TAB> seconds <TAB> slices; '#' lines and the header skipped -> Map(file -> { seconds, slices })
export function readSkillSeconds(text) {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [file, s, n = '1'] = line.split('\t');
    if (file === 'file') continue;
    out.set(file.trim(), { seconds: Number(s), slices: Math.max(1, Number(n) || 1) });
  }
  return out;
}
// the reached files (list order) cut into n parts -> [{ units: [{ file, slice: 'j/s' | null, seconds }], load }]
export function planSkillParts(files, secs, n) {
  const units = files.flatMap((file, x) => {
    const r = secs.get(file) || { seconds: SKILL_DEFAULT_S, slices: 1 };
    return Array.from({ length: r.slices }, (_, k) => ({ file, slice: r.slices > 1 ? `${k + 1}/${r.slices}` : null, seconds: r.seconds / r.slices, x, k }));
  });
  const parts = Array.from({ length: n }, () => ({ units: [], load: 0 }));
  [...units].sort((a, b) => b.seconds - a.seconds || a.x - b.x || a.k - b.k).forEach(u => { const p = parts.reduce((m, q) => (q.load < m.load ? q : m)); p.units.push(u); p.load += u.seconds; });
  for (const p of parts) p.units.sort((a, b) => a.x - b.x || a.k - b.k);
  return parts;
}
// the ci-tests.mjs command of one part: each file once by --file (list order), each slice by --slice FILE j/s
export const skillPartCmd = (script, units) => ['node', script, '--mutants', ...[...new Set(units.map(u => u.file))].flatMap(f => ['--file', f]), ...units.filter(u => u.slice).flatMap(u => ['--slice', u.file, u.slice])];

// one child, streamed: every chunk goes to onData as it comes; resolves { ok, text } at close (spawn is node's spawn, or a fake with the same events)
function runChild(spawn, exe, args, opts, onData) {
  return new Promise(done => {
    let text = '', ended = false;
    const end = (ok, extra = '') => { if (!ended) { ended = true; done({ ok, text: text + extra }); } };
    let c;
    try { c = spawn(exe, args, opts); } catch (e) { return end(false, '\n' + e.message); }
    const take = ch => { const t = String(ch); text += t; onData(t); };
    c.stdout?.on('data', take); c.stderr?.on('data', take);
    c.on('error', e => end(false, '\n' + e.message));
    // a child that ends by a signal (the runner's kill) or a non-zero code leaves no summary of its own: say how it ended, in the log and in the tail
    c.on('close', (code, sig) => { const how = code === 0 ? '' : `child ended: ${sig ? 'signal ' + sig : 'exit ' + code}\n`; if (how) onData(how); end(code === 0, how); });
  });
}

// runs the selected steps one after the other, printing a start line, the child's output as it comes and an end line -> [{ name, status, seconds, tail }]
// one child per step; the changed-parts mutants run as the parts of the ci.yml matrix job (test --changed --group cli --part k/N), one part per runner
export async function runSteps(sel, { repo, env = process.env, spawn = nodeSpawn, now = Date.now, out = t => process.stdout.write(t) } = {}) {
  const res = [];
  const pgBin = PG_BINS.find(p => existsSync(join(p, 'initdb')));
  for (const s of sel.steps) {
    const t0 = now();
    out(`step start: ${s.name}\n`);
    let childEnv = s.postgres && pgBin ? { ...env, PATH: pgBin + delimiter + (env.PATH || '') } : env;
    const run = (exe, args, e = childEnv, onData = out) => {
      const node = exe === 'node';
      return runChild(spawn, node ? process.execPath : exe, args, { cwd: repo, env: e, timeout: 30 * 60000, windowsHide: true, shell: !node && process.platform === 'win32' }, onData);
    };
    let r = { ok: true, text: '' };
    if (s.npm && !existsSync(join(repo, s.npm, 'node_modules'))) r = await run('npm', ['ci', '--prefix', s.npm, '--ignore-scripts', '--no-fund']);
    const pathKey = Object.keys(childEnv).find(k => k.toUpperCase() === 'PATH') || 'PATH';   // Windows names it Path
    for (const tool of s.needs || []) {   // not on PATH: the copy tools.json pins (sha256 checked), its refusal printed as the step's own red
      if (!r.ok || String(childEnv[pathKey] || '').split(delimiter).some(d => d && [tool, tool + '.exe'].some(n => existsSync(join(d, n))))) continue;
      r = await run('node', ['tools/omnikom-cli/omnikom.mjs', 'tools', 'ensure', '--only', tool]);
      childEnv = { ...childEnv, [pathKey]: join(repo, '.tools', 'bin') + delimiter + (childEnv[pathKey] || '') };
    }
    if (r.ok) r = await run(s.cmd[0], s.cmd.slice(1), childEnv);
    const row = { name: s.name, status: r.ok ? 'PASS' : 'FAIL', seconds: (now() - t0) / 1000, tail: r.ok ? [] : failTail(r.text) };
    out(`step end: ${row.name} ${row.status} ${row.seconds.toFixed(1)} s\n`);
    res.push(row);
  }
  return res;
}

// omnikom test --changed [--base <ref>] [--group <id>] [--list] [--json]
export async function testChanged(ctx) {
  const f = ctx.flags;
  if (ctx.positionals.length > 1) throw new Usage(`test --changed takes no word after it (got '${ctx.positionals[1]}')`);
  if (f.base === true || f.base === '') throw new Usage('--base needs a ref');
  if (f.group === true || (f.group !== undefined && !GROUPS.includes(String(f.group)))) throw new Usage(`--group takes one of: ${GROUPS.join(', ')}`);
  const repo = ctx.repo;
  const git = makeGit(repo);
  const env = f.base !== undefined ? { ...ctx.env, OMNIKOM_CI_BASE: String(f.base) } : ctx.env;
  const c = changedSinceBase({ repo, env, worktree: true });
  const source = laptopSource(git, repo);
  const graph = buildGraph(source);
  const noTest = parseNoTest(source.read(NO_TEST) || '');
  const moved = new Map();   // renamed since the base: a renamed test is not a deleted one (changed holds both names, --no-renames)
  if (c.ok) {
    const r = git.run(['diff', '--name-status', '-z', '--find-renames', '--diff-filter=R', c.base]), w = r.ok ? String(r.out).split('\0') : [];
    for (let i = 0; i + 2 < w.length; i += 3) moved.set(w[i + 1], w[i + 2]);
  }
  const before = p => { const r = git.run(['show', `${c.base}:${p}`]); return r.ok ? String(r.out) : null; };
  const sel = select({ changed: c.ok ? c.changed : [], graph, source, noTest, all: c.ok ? null : c.reason, full: ctx.env.OMNIKOM_CI_FULL === '1', before, moved });   // the ci.yml workflow_dispatch input full sets it
  if (f.group !== undefined) {   // one ci.yml job: only its group's steps; unmapped files are told by the gates job
    const mine = st => (STEPS.find(x => x.name === st.name || x.name === st) || {}).group === f.group;
    sel.steps = sel.steps.filter(mine); sel.skipped = sel.skipped.filter(mine);
    if (f.group !== 'gates') { sel.unmapped = []; sel.deletedTests = []; sel.unreached = []; sel.deleted = []; sel.fullOnly = []; sel.listed = []; sel.docsOnly = false; }
  }
  // nothing changed = nothing tested, never a pass (the gates job says it)
  const empty = c.ok && !c.changed.length && ctx.env.OMNIKOM_CI_FULL !== '1' && (f.group === undefined || f.group === 'gates');
  const partLines = [], partOver = [];
  if (f.part !== undefined) {   // one part of the changed-parts mutants (the matrix job of ci.yml): only that step, with --part k/N handed to it
    const pm = /^([1-9]\d*)\/([1-9]\d*)$/.exec(String(f.part));
    if (!pm || Number(pm[1]) > Number(pm[2]) || !['cli', 'audit-mutants'].includes(f.group)) throw new Usage('--part takes i/N (1 <= i <= N) and goes with --group cli or --group audit-mutants');
    if (f.group === 'cli') sel.steps = sel.steps.filter(st => st.changedOnly).map(st => ({ ...st, cmd: [...st.cmd, '--part', String(f.part)] }));
    else {   // audit-mutants: part i of the reached files and slices (planSkillParts); the part names every unit it runs, and a part planned over the budget is red
      const secs = readSkillSeconds(source.read(SKILL_SECONDS) || '');
      let all = [];   // OMNIKOM_CI_FULL=1 (or a step with no --file): every entry with mutants, in list order
      try { all = JSON.parse(source.read(`${SKILL}ci-tests.json`) || '[]').filter(e => Array.isArray(e.mutants) && e.mutants.length).map(e => e.file); } catch { all = []; }
      sel.steps = sel.steps.flatMap(st => {
        const files = ctx.env.OMNIKOM_CI_FULL === '1' || !st.cmd.includes('--file') ? all : st.cmd.flatMap((a, k) => (st.cmd[k - 1] === '--file' ? [a] : []));
        const p = planSkillParts(files, secs, Number(pm[2]))[Number(pm[1]) - 1];
        if (p.load > SKILL_PART_BUDGET_S) partOver.push(`PART-BUDGET part ${f.part}: planned ${Math.round(p.load)} s is over the budget of ${SKILL_PART_BUDGET_S} s (${SKILL_SECONDS}); add parts or slices, never a longer limit`);
        if (p.units.length) partLines.push(`part ${f.part}: ${p.units.length} of ${files.length} reached files' units, planned ${Math.round(p.load)} s of ${SKILL_PART_BUDGET_S} s: ${p.units.map(u => u.file + (u.slice ? ' ' + u.slice : '')).join(', ')}`);
        return p.units.length ? [{ ...st, cmd: skillPartCmd(st.cmd[1], p.units) }] : [];
      });
    }
    sel.skipped = [];
  } else if (f.group === 'cli') sel.steps = sel.steps.filter(st => !st.changedOnly);   // the cli job leaves the mutants to the parts job
  const lines = [`changed: ${c.ok ? c.changed.length + ' files' : 'unknown (' + c.reason + ')'}${sel.all ? '; every fast step: ' + sel.all : ''}`];
  lines.push(...sel.unmapped.map(unmappedLine), ...sel.deletedTests.map(deletedTestLine), ...partLines, ...partOver);
  if (sel.deleted.length) lines.push(`DELETED: ${sel.deleted.join(', ')}`);
  if (sel.fullOnly.length) lines.push(`TESTED ONLY BY full.yml: ${sel.fullOnly.join(', ')}`);
  if (sel.listed.length) lines.push(`NOT TESTED, reason in no-test.tsv: ${sel.listed.join(', ')}`);
  if (sel.unreached.length) lines.push(`NO TEST REACHES: ${sel.unreached.join(', ')}`);
  if (empty) lines.push(`NOTHING CHANGED: the diff against ${c.base.slice(0, 12)} is empty, so nothing was tested`);
  const red = sel.unmapped.length + sel.deletedTests.length;
  const redCode = sel.unmapped.length ? 'UNMAPPED' : sel.deletedTests.length ? 'DELETED-TEST' : empty ? 'NOTHING-CHANGED' : null;
  if (f.group !== undefined && !sel.steps.length) lines.push(f.part !== undefined ? `SKIP part ${f.part}: ${f.group === 'cli' ? 'no changed file reaches the mutants' : 'no reached mutant is planned in this part'}` : `SKIP ${f.group}: no change reaches this group`);
  if (f.list === true) {
    lines.push(...sel.steps.map(s => `RUN  ${s.name}  ${s.cmd.join(' ')}${s.postgres ? '  [postgres]' : ''}`), ...sel.skipped.map(n => `SKIP ${n}: not reached`));
    lines.push(`selection: ${sel.steps.length} to run, ${sel.skipped.length} skipped, ${sel.unmapped.length} unmapped, ${sel.fullOnly.length} reached only by full.yml, ${sel.listed.length} on no-test.tsv`);
    return result(!redCode && !partOver.length, redCode || (partOver.length ? 'PART-BUDGET' : 'ok'), { lines, selection: sel });
  }
  const t0 = Date.now();
  if (partOver.length) return result(false, 'PART-BUDGET', { lines, selection: sel });
  const ran = red ? [] : await runSteps(sel, { repo, env: ctx.env, spawn: ctx.spawnChild || nodeSpawn });
  for (const r of ran) { lines.push(`${r.status} ${r.name} ${r.seconds.toFixed(1)}`); if (r.status === 'FAIL') lines.push(...r.tail.map(l => '  ' + l)); }
  lines.push(...sel.skipped.map(n => `SKIP ${n} 0.0`));
  const failed = ran.filter(r => r.status === 'FAIL').length + red + (empty ? 1 : 0);
  // `omnikom ci` shows only the last line of a passing job, so wsl-ci reads these marks from the total line
  const marks = (empty ? ', NOTHING CHANGED' : '') + (sel.docsOnly ? ', ONLY DOCUMENTS' : '') + (sel.unreached.length ? `, NO TEST REACHES: ${sel.unreached.join(', ')}` : '');
  lines.push(`total: ${ran.length} ran, ${ran.length - ran.filter(r => r.status === 'FAIL').length} PASS, ${ran.filter(r => r.status === 'FAIL').length} FAIL, ${sel.skipped.length} SKIP, ${sel.unmapped.length} UNMAPPED, ${((Date.now() - t0) / 1000).toFixed(1)} s${marks}`);
  return result(failed === 0, failed ? redCode || 'TEST-FAILED' : 'ok', { lines, selection: sel, ran });
}
