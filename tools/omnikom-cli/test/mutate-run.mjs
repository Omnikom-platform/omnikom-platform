// The parts of test/mutate.mjs that can be tested without running a mutant: how a mutant's suite is started, how its result is read, and the
// sweep of the tree copies a killed run left behind (briefs/mutate-parallel.md); and the check function of test/run.mjs with its --bail.
import { readdirSync, readFileSync, writeFileSync, writeSync, rmSync, existsSync, mkdtempSync, mkdirSync, cpSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join, basename, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

// A copy is made by proc-guard's guardedTemp (removed on every exit path of the process that made it, and its owner.json names that
// process, read by the sweep below). The name is exactly <prefix><6 characters> with no pid in it: proc-guard counts a folder against a PREFIXES
// entry only in that shape (tools/proc-guard/index.mjs:22), so a future 'omnikom-cli-mut-' entry there matches these copies.
export const COPY_PREFIX = 'omnikom-cli-mut-';

// One copy of the CLI tree for one mutant (or the baseline): the guarded folder, filled. -> { dir, release }
// With { repo } (the repository root) the copy also carries what the part-plan test reads: tools/part-plan and the two rule-engine files its
// glue imports (skills/<pewp>/scripts/lib-position.mjs, schemas/engine-parts.json) and the audit checker test/check-targets.mjs reads
// (tools/audit/test/check-mutant-targets.mjs). The copy is then its own "repository" for repoOf below.
export const PEWP = join('skills', 'programmatic-enterprise-web-performance');
export function makeCopy(guard, from, { repo, ...opts } = {}) {
  const g = guard.guardedTemp(COPY_PREFIX, 'cli-mutant', opts);
  cpSync(from, g.dir, { recursive: true });
  if (repo) {
    cpSync(join(repo, 'tools', 'part-plan'), join(g.dir, 'tools', 'part-plan'), { recursive: true });
    for (const f of [join('scripts', 'lib-position.mjs'), join('schemas', 'engine-parts.json')]) cpSync(join(repo, PEWP, f), join(g.dir, PEWP, f));
    // test/check-targets.mjs reads the real audit checker's text (tools/audit/test/check-mutant-targets.mjs) and puts it into its throwaway fixture repository
    cpSync(join(repo, 'tools', 'audit', 'test', 'check-mutant-targets.mjs'), join(g.dir, 'tools', 'audit', 'test', 'check-mutant-targets.mjs'), { recursive: true });
  }
  return g;
}
// The root that holds tools/part-plan: a copy made with { repo } is its own; the real CLI folder is tools/omnikom-cli, two folders below the repository.
export const repoOf = cliDir => existsSync(join(cliDir, 'tools', 'part-plan')) ? cliDir : dirname(dirname(cliDir));
// The file a mutant row names: a row file starting tools/ is under repoOf (tools/part-plan/plan.mjs), any other is under the CLI folder.
export const targetOf = (cliDir, file) => join(file.startsWith('tools/') ? repoOf(cliDir) : cliDir, file);

// A mutant's suite stops at its first FAIL (--bail): a caught mutant needs one red check, and 259 of the 261 caught unit mutants in run
// 41453440713 failed before the first real-browser check. A suite with no FAIL (a survivor) is not affected by --bail: it runs everything.
// The baseline (the unbroken copy) is started without --bail.
export const suiteArgs = (runPath, suite, { bail = true } = {}) => [runPath, suite === 'unit' ? '--unit' : '--db', ...(bail ? ['--bail'] : [])];

// --only may be given more than once: one run (one baseline, ~20-30 min on the laptop) can pick the mutants of several tags. A mutant is run when
// its name holds any of the texts; with none given, all of them.
export const onlyFilters = argv => argv.flatMap((a, i) => (a === '--only' && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
// Words the runners (test/run.mjs, test/mutate.mjs) do not know: known maps each flag to the count of values it takes; a flag's values are stepped over, never named.
export const unknownArgs = (argv, known) => { const out = []; for (let i = 2; i < argv.length; i++) { const w = argv[i]; if (Object.hasOwn(known, w)) i += known[w]; else out.push(w); } return out; };
export const pickMutants = (list, only) => (only.length ? list.filter(m => only.some(o => m[0].includes(o))) : list);

// --shard i/N (1 <= i <= N): the full.yml entries cli-mutants-1..N each run one share of the list (53 to 78 minutes in one job became N jobs).
// Share i holds every mutant whose index in the FULL list is i-1 modulo N: round-robin, because the slow mutants sit side by side in the list
// (run 42688877100: a contiguous split gave 22.6 minutes for the slowest of 5 shards against 2.0 for the fastest, round-robin 11.2 against 8.7),
// and a mutant added anywhere lands in exactly one share with no table to keep. -> null (no --shard) or { i, n }; a bad value throws.
export function parseShard(argv) {
  const at = argv.indexOf('--shard');
  if (at < 0) return null;
  const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(String(argv[at + 1] ?? ''));
  if (!m || Number(m[1]) > Number(m[2])) throw new Error(`--shard needs i/N with 1 <= i <= N (got '${argv[at + 1] ?? ''}')`);
  return { i: Number(m[1]), n: Number(m[2]) };
}
// --part i/N (1 <= i <= N), only with --changed: the cli job runs the changed-parts mutants as N parts at once (lib/select.mjs CHANGED_PARTS) -> null or { i, n }; a bad value throws.
export function parsePart(argv) {
  const at = argv.indexOf('--part');
  if (at < 0) return null;
  try { return parseShard(['--shard', argv[at + 1]]); } catch { throw new Error(`--part needs i/N with 1 <= i <= N (got '${argv[at + 1] ?? ''}')`); }
}
// splits rows into n parts of about equal seconds: longest first into the lightest part (a row not in the table costs fill seconds); each part keeps the list order.
// Every row lands in exactly one part, so no mutant is dropped or run twice.
export function shardChanged(rows, seconds, n, { fill = 23.4 } = {}) {
  const parts = Array.from({ length: n }, () => ({ load: 0, idx: [] }));
  const cost = r => seconds.get(r[0]) ?? fill;
  rows.map((r, i) => i).sort((x, y) => cost(rows[y]) - cost(rows[x]) || x - y).forEach(i => {
    const p = parts.reduce((a, b) => (b.load < a.load ? b : a));
    p.load += cost(rows[i]); p.idx.push(i);
  });
  return parts.map(p => p.idx.sort((x, y) => x - y).map(i => rows[i]));
}
// the part plan against the limits (lib/select.mjs CHANGED_PARTS and PART_BUDGET_S, passed in as max and budget): more than max parts, or a part whose load (base seconds of baseline plus its rows) is over budget, is { ok: false } with one red line per fault naming the part and its rows
export const PART_BASE_S = 287;
export function planPartBudget(rows, seconds, n, { max, budget, base = PART_BASE_S, fill = 23.4 }) {
  if (n > max) return { ok: false, lines: [`part budget: FAIL: ${n} parts planned, more than the ${max} the ci.yml matrix runs`] };
  const lines = [];
  shardChanged(rows, seconds, n, { fill }).forEach((p, k) => {
    const load = base + p.reduce((s, r) => s + (seconds.get(r[0]) ?? fill), 0);
    if (load > budget) lines.push(`part budget: FAIL: part ${k + 1}/${n} is planned at ${Math.round(load)} s, over the ${budget} s budget; rows: ${p.map(r => r[0]).join('; ')}`);
  });
  return { ok: lines.length === 0, lines };
}
export const shardMutants = (list, shard) => (shard ? list.filter((_, idx) => idx % shard.n === shard.i - 1) : list);

// What each of N shards costs, in minutes, from the seconds one mutant took in CI (test/mutant-seconds.tsv: name, a tab, seconds): the sum of its mutants, a mutant not in the
// table at fill seconds, and shard 1 also runs the baseline (base seconds; the other shards skip it). The slowest must stay well under the job limit of 60 minutes
// (runs 46875354569: 6 shards of 48 to 60+ minutes, 2 cancelled by the clock).
export const readSeconds = text => new Map(text.split('\n').filter(l => l && !l.startsWith('#')).map(l => [l.slice(0, l.lastIndexOf('\t')), Number(l.slice(l.lastIndexOf('\t') + 1))]));
export const shardLoads = (names, seconds, n, { base = 330, fill = 23.4 } = {}) =>
  Array.from({ length: n }, (_, k) => shardMutants(names, { i: k + 1, n }).reduce((sum, name) => sum + (seconds.get(name) ?? fill), k === 0 ? base : 0) / 60);

// The functions mutants (supabase/functions/test/mutate.mjs, the jobs functions-mutants-1..N): [name, file, find, to, scope]. A mutant with no `scope` (index 4)
// runs the whole Deno test folder, about 10 times the cost of one that names its test file (38 of them; work order 18 adds more), so a plain index modulo N could
// hand one shard most of them. The rule: deal the unscoped mutants round-robin on their own (the k-th unscoped one, by list order, goes to shard (k mod N) + 1),
// then the scoped ones round-robin on their own, the same way. Share i keeps the list order; a mutant added anywhere lands in exactly one share with no table.
export function shardBalanced(list, shard, heavy = m => !m[4]) {
  if (!shard) return list;
  let h = 0, l = 0;
  return list.filter(m => (heavy(m) ? h++ : l++) % shard.n === shard.i - 1);
}

// What supabase/functions/test/mutate.mjs does with its arguments, here so that it is tested (and mutated, in test/mutate.mjs [functions-shards]) with the CLI:
// that file lives outside the CLI tree the mutants copy. `only` is its --only text (a|b), or null. -> { list, label, lines, exit }: print `lines`; a non-null `exit` ends the
// process with it (2 a bad --shard, 1 a share with no mutant, 0 for --list, which prints the selected mutants and stops), null means run `list`.
export function planShard(argv, mutants, only) {
  let shard = null;
  try { shard = parseShard(argv); } catch (e) { return { list: [], label: '', lines: [`mutate: ${e.message}`], exit: 2 }; }
  const list = shardBalanced(mutants.filter(([name]) => !only || only.split('|').some(s => name.includes(s))), shard);
  const label = shard ? `shard ${shard.i}/${shard.n}: ` : '';
  const lines = shard ? [`${label}${list.length} of ${mutants.length} mutants${only ? ' (after --only)' : ''}`] : [];
  if (shard && list.length === 0) return { list, label, lines: [...lines, `${label}FAIL: no mutant is assigned to this shard (${mutants.length} mutants, ${shard.n} shards): a job that ran nothing is not a pass`], exit: 1 };
  if (argv.includes('--list')) return { list, label, lines: [...lines, ...list.map(m => `mutant ${mutants.indexOf(m)}\t${m[4] ? 'scoped' : 'whole'}\t${m[0]}`)], exit: 0 };
  return { list, label, lines, exit: null };
}

// r = { status, out, err } of one suite run. Caught = the process did not exit 0 (a hang cut off by the timeout is caught too), or it printed a
// FAIL line whatever it exited with: a run that saw a red check and still exited 0 (a --bail stop that exits 0 was a survivor in the first
// version of this runner's own mutant list) has been caught by that check.
export function classify(r) {
  const fails = String(r.out || '').split('\n').filter(l => l.startsWith('FAIL '));   // a check line; the summary line starts with FAILED
  const caught = r.status !== 0 || fails.length > 0;
  const why = fails[0] ? fails[0].slice(5, 100) : String(r.err || '').split('\n').find(Boolean) || 'non-zero exit, no FAIL line';
  return { caught, fails: fails.length, why };
}

// One child run with a time limit -> { status, signal, seconds, killed, out, err }. killed = the limit stopped it (status is then null): a
// "BASELINE FAILS" with no FAIL line then says "KILLED at the limit of N s" and is never an unproven cause again (laptop, 2026-12-05).
// The env of a child (the baseline and every mutant run the whole suite): the parent's env plus the given one, without OMNIKOM_CI_FULL. ci.yml sets it for the nightly full sweep, and in the child select.mjs
// would take every step as changed, so T2 fails the unbroken copy (full=true dispatch 48563173589). Only the child loses it; the parent keeps it.
export const childEnv = (parent, env) => { const e = { ...parent, ...env }; delete e.OMNIKOM_CI_FULL; return e; };
export const runChild = (args, env, limitMs, start = spawn) => new Promise(res => {
  const t0 = Date.now(); let killed = false, out = '', err = '';
  const c = start(process.execPath, args, { env: childEnv(process.env, env), stdio: ['ignore', 'pipe', 'pipe'] });
  c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { err += d; });
  const timer = setTimeout(() => { killed = true; c.kill(); }, limitMs);
  c.on('close', (code, signal) => { clearTimeout(timer); res({ status: code, signal, seconds: Math.round((Date.now() - t0) / 1000), killed, out, err }); });
});
export const childLine = (r, limitMs) => (r.killed ? `KILLED at the limit of ${Math.round(limitMs / 1000)} s (status ${r.status}, signal ${r.signal}, ${r.seconds} s)` : `status ${r.status}, signal ${r.signal}, ${r.seconds} s`);
// ---- --own-baseline (laptop proof only; CI never passes it: ciPinHits below). A row may carry a 6th slot: its killer modules, the run.mjs --modules names
// whose checks go red for it. With --own-baseline the baseline runs the union of the selected rows' modules and each mutant runs only its own.
export const ownModules = list => [...new Set(list.flatMap(m => (Array.isArray(m[5]) ? m[5] : [])))];
const hasSlot = m => Array.isArray(m[5]) && m[5].length > 0 && m[5].every(x => typeof x === 'string' && x);
// -> { exit, lines, modules }: exit 2 a row with no modules (nothing is run), 1 no row selected, null go.
export function planOwn(list) {
  const lacking = list.filter(m => !hasSlot(m));
  if (lacking.length) return { exit: 2, lines: ['mutate: no own modules named: run without --own-baseline (' + lacking.length + ' row(s) with no 6th slot)', ...lacking.map(m => '  ' + m[0])], modules: [] };
  if (!list.length) return { exit: 1, lines: ['mutate: FAIL: no mutant is selected for --own-baseline: a run that ran nothing is not a pass'], modules: [] };
  return { exit: null, lines: [], modules: ownModules(list) };
}
// ---- --changed PATH (the land run's changed-parts mutants; CI never passes --own-baseline): the rows whose file is a changed path run, a row with a 6th slot on its own
// baseline, the others on the full suite. -> changedFiles: the PATHs, null when the flag is not there.
export const changedFiles = argv => { const l = []; argv.forEach((a, i) => { if (a === '--changed' && argv[i + 1] !== undefined) l.push(argv[i + 1]); }); return l.length ? l : null; };
export const changedRows = (rows, changed) => rows.filter(m => changed.includes('tools/omnikom-cli/' + m[1]));
export const rowOwn = hasSlot;
// -> { exit, lines, rows }: exit 0 and the one line when no row is kept, null go.
export function planChanged(rows) {
  if (!rows.length) return { exit: 0, lines: ['CLI changed-parts mutants: no row for the changed files'], rows };
  return { exit: null, rows, lines: rows.map(m => 'changed: ' + m[0] + ': ' + (rowOwn(m) ? 'own baseline (' + m[5].join(',') + ')' : 'full suite: no killer modules')) };
}
export const countChecks = out => String(out || '').split('\n').filter(l => /^(ok  |FAIL) /.test(l)).length;
// A catch under --own-baseline is a printed "FAIL " check line of the named modules and nothing else: a crash, a usage error (exit 2), a kill at the limit or a run that
// printed no check is BROKEN (classify() above counts those as caught for the full runs, and keeps doing so). -> { state: 'caught' | 'survived' | 'broken', fails, why }
export function classifyOwn(r) {
  const fails = String(r.out || '').split('\n').filter(l => l.startsWith('FAIL '));
  const first = String(r.err || '').split('\n').find(Boolean) || 'no text';
  if (fails.length) return { state: 'caught', fails: fails.length, why: fails[0].slice(5, 100) };
  if (r.killed || r.status === null) return { state: 'broken', fails: 0, why: 'killed at the limit, no FAIL line' };
  if (r.status === 2) return { state: 'broken', fails: 0, why: 'exit 2 (usage error): ' + first };
  if (r.status !== 0) return { state: 'broken', fails: 0, why: 'non-zero exit with no FAIL line: ' + first };
  if (countChecks(r.out) === 0) return { state: 'broken', fails: 0, why: '0 checks ran' };
  return { state: 'survived', fails: 0, why: '' };
}
// The argument lists of run.mjs: the baseline runs the union of the modules under --own-baseline and the whole suite otherwise; a mutant adds its own modules to its suite flag.
// --baseline-only: make the copy, run the unbroken suite once as the baseline runs it, print one line, exit by it; no mutant runs. It stands alone.
export const planBaselineOnly = argv => {
  if (!argv.includes('--baseline-only')) return null;
  const clash = ['--changed', '--shard', '--only', '--part'].filter(f => argv.includes(f));
  return clash.length ? { exit: 2, line: 'mutate: --baseline-only runs alone: not with ' + clash.join(', ') } : { exit: null, line: '' };
};
export function baselineOnlyResult(r, limitMs) {
  const ok = r.status === 0 && !r.killed;
  return { exit: ok ? 0 : 1, line: 'baseline-only: ' + (ok ? 'PASS' : 'BASELINE FAILS') + ' (' + childLine(r, limitMs) + ')' };
}
export const baselineArgs = (runPath, own, modules) => (own ? [runPath, '--modules', modules.join(',')] : [runPath]);
export const mutantArgs = (runPath, suite, own, mods) => (own ? [...suiteArgs(runPath, suite), '--modules', mods.join(',')] : suiteArgs(runPath, suite));
export const ownBaselineOk = b => b.status === 0 && countChecks(b.out) > 0;
// CI shards 2 and up skip the baseline (the cli job runs the same suite on the same tree); an own-baseline run is laptop-only and never skips it.
export const skipsBaseline = (shard, ownBase, env) => !!shard && shard.i > 1 && !ownBase && env.OMNIKOM_MUTANT_BASELINE !== 'each';
export const ownSurvivedLine = (name, modules) => 'SURVIVED (own: ' + modules.join(',') + ') ' + name + ': may be caught only outside them; run without --own-baseline';
export const ownLastLine = ({ total, caught, survived, broken, missing, modules }) => 'own baseline: ' + total + ' mutants, ' + caught + ' caught, ' + survived + ' survived, ' + broken + ' broken, ' + missing + ' target text missing (UNPROVEN outside ' + modules.join(',') + '; CI runs the full baseline)';
export const ownExit = ({ survived, broken, missing }) => (survived || broken || missing ? 1 : 0);
// The pin: these files never hold the two laptop-only flags. -> the relative paths of the files that do (a file that is not there holds nothing).
export const CI_PIN_FILES = ['.github/workflows/ci.yml', '.github/workflows/full.yml', 'tools/omnikom-cli/test/ci-heavy.mjs', 'skills/programmatic-enterprise-web-performance/scripts/ci-tests.json'];
export const ciPinHits = (root, files = CI_PIN_FILES) => files.filter(f => existsSync(join(root, f)) && /--own-baseline|--modules/.test(readFileSync(join(root, f), 'utf8')));

// Remove every copy whose owner process is dead. A copy whose owner is alive is never touched; a folder with the prefix but no readable
// owner.json (a copy of an older run, which had no marker) is not touched either: nothing says whose it is. -> [{ dir, pid, removed, why? }]
export function sweepCopies({ tmp = tmpdir(), alive, remove = dir => rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }), list = dir => readdirSync(dir) } = {}) {
  const done = [];
  let names = [];
  try { names = list(tmp).filter(n => n.startsWith(COPY_PREFIX)); } catch { return done; }
  for (const n of names) {
    const dir = join(tmp, n);
    let pid = null;
    try { pid = Number(JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8')).pid); } catch { /* no marker */ }
    if (!Number.isInteger(pid) || pid <= 0) { done.push({ dir, pid: null, removed: false, why: 'no owner.json: not ours to judge' }); continue; }
    if (alive(pid)) { done.push({ dir, pid, removed: false, why: 'owner alive' }); continue; }
    try { remove(dir); done.push({ dir, pid, removed: !existsSync(dir) }); } catch (e) { done.push({ dir, pid, removed: false, why: `could not remove: ${e.code || e.message}` }); }
  }
  return done;
}

// ---- the check function of test/run.mjs. Pulled out so its stop-at-the-first-FAIL can be tested with a fake exit and a fake output.
// bail: the first FAIL ends the run (exit 1) after a last line with the counts; a run with no FAIL is the same with or without bail.
// stopOut writes synchronously: a piped stdout on Windows is async and process.exit would cut the last lines.
export function makeCheck({ bail = false, timed = false, now = Date.now, out = line => console.log(line), stopOut = text => writeSync(1, text), exit = code => process.exit(code) } = {}) {
  const t0 = now();
  const s = { total: 0, failed: 0 };
  const check = (name, ok, detail = '') => {
    s.total++; if (!ok) s.failed++;
    const line = `${ok ? 'ok  ' : 'FAIL'}${timed ? ` [${((now() - t0) / 1000).toFixed(0)}s]` : ''} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`;
    if (ok || !bail) { out(line); return; }
    stopOut(`${s.failed === 0 ? `FAIL --bail stopped on a check that passed: ${line}` : line}\n\nFAILED: ${s.total - s.failed} of ${s.total} checks passed, ${s.failed} FAILED (--bail: stopped at the first FAIL)\n`);
    exit(1);
  };
  return { check, counts: () => ({ ...s }) };
}

// ---- the checks of this file (run by test/run.mjs, units part)
export async function mutateRunTests({ check, CLI_ROOT, REPO_ROOT }) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // --baseline-only: the unbroken copy's suite runs once, one line, the exit by it; no mutant runs (fake children, no suite)
  const fakeChild = code => () => ({ stdout: { on() {} }, stderr: { on() {} }, kill() {}, on(ev, cb) { if (ev === 'close') setImmediate(() => cb(code, null)); } });
  const boPass = baselineOnlyResult(await runChild(['x'], {}, 5000, fakeChild(0)), 5000);
  const boFail = baselineOnlyResult(await runChild(['x'], {}, 5000, fakeChild(1)), 5000);
  check('baseline-only: a child that exits 0 gives PASS and exit 0', boPass.exit === 0 && /^baseline-only: PASS \(status 0, signal null, \d+ s\)$/.test(boPass.line), JSON.stringify(boPass));
  check('baseline-only: a child that exits 1 gives BASELINE FAILS and exit 1', boFail.exit === 1 && /^baseline-only: BASELINE FAILS \(status 1, signal null, \d+ s\)$/.test(boFail.line), JSON.stringify(boFail));
  check('baseline-only: a child killed at the limit is BASELINE FAILS, exit 1', baselineOnlyResult({ status: null, signal: 'SIGTERM', seconds: 5, killed: true }, 5000).exit === 1, 'killed run');
  check('baseline-only: no flag gives no plan; --changed, --shard, --only or --part with it give exit 2', planBaselineOnly(['--only', 'a']) === null && planBaselineOnly(['--baseline-only']).exit === null &&
    [['--changed', 'x'], ['--shard', '1/2'], ['--only', 'a'], ['--part', '1/2']].every(f => planBaselineOnly(['--baseline-only', ...f]).exit === 2), 'plan');
  const boRun = spawnSync(process.execPath, [join(CLI_ROOT, 'test', 'mutate.mjs'), '--baseline-only', '--shard', '1/2'], { encoding: 'utf8', timeout: 60000 });
  check('baseline-only: mutate.mjs --baseline-only --shard 1/2 exits 2 and runs nothing', boRun.status === 2 && /--baseline-only/.test(boRun.stdout), 'status ' + boRun.status + ' ' + String(boRun.stdout).slice(0, 120));

  // how a mutant's suite is started
  check('mutate run: a mutant\'s suite is started with --bail, the baseline without', same(suiteArgs('r.mjs', 'unit'), ['r.mjs', '--unit', '--bail']) && same(suiteArgs('r.mjs', 'db'), ['r.mjs', '--db', '--bail']) && same(suiteArgs('r.mjs', 'unit', { bail: false }), ['r.mjs', '--unit']),
    JSON.stringify([suiteArgs('r.mjs', 'unit'), suiteArgs('r.mjs', 'db'), suiteArgs('r.mjs', 'unit', { bail: false })]));

  // how its result is read: only a run that exits 0 is a survivor
  const c0 = classify({ status: 0, out: 'ok   a\nok   b\n', err: '' });
  const c1 = classify({ status: 1, out: 'ok   a\nFAIL the rule: detail\n\nFAILED: 1 of 2 checks passed, 1 FAILED (--bail: stopped at the first FAIL)\n', err: '' });
  const c2 = classify({ status: 1, out: '', err: 'boom: could not start\nmore\n' });
  const c3 = classify({ status: null, out: 'ok   a\n', err: '' });   // cut off by the timeout: a hang counts as caught
  const c4 = classify({ status: 0, out: 'ok   a\nFAIL the rule: detail\n\nFAILED: 1 of 2 checks passed, 1 FAILED (--bail: stopped at the first FAIL)\n', err: '' });   // saw a red check, exited 0 anyway
  check('mutate run: a suite that exits 0 with no FAIL line is a survivor; any other exit (a FAIL, a crash, a hang cut off) is caught, and so is an exit 0 that printed a FAIL line',
    c0.caught === false && c0.fails === 0 && c1.caught === true && c1.fails === 1 && c1.why === 'the rule: detail' && c2.caught === true && c2.why === 'boom: could not start' && c3.caught === true && c3.why === 'non-zero exit, no FAIL line' && c4.caught === true && c4.fails === 1, JSON.stringify([c0, c1, c2, c3, c4]));
  // the baseline child: a run stopped by the limit says so, with its status, signal and seconds (two laptop baselines said only "BASELINE FAILS")
  const k = await runChild(['-e', 'setTimeout(() => {}, 20000)'], {}, 1000);
  const e1 = await runChild(['-e', 'process.exit(1)'], {}, 20000);
  check('mutate run: a child past its limit gives "KILLED at the limit of 1 s"; a child that exits 1 gives "status 1"',
    k.killed === true && k.status === null && childLine(k, 1000).startsWith('KILLED at the limit of 1 s') && e1.killed === false && e1.status === 1 && childLine(e1, 20000).startsWith('status 1, signal null, '), JSON.stringify([childLine(k, 1000), childLine(e1, 20000)]));

  // which mutants a run picks
  const list = [['a [x] one'], ['b [y] two'], ['c [z] three']];
  const picked = (argv) => pickMutants(list, onlyFilters(argv)).map(m => m[0][0]).join('');
  check('mutate run: --only may be repeated: a mutant is run when its name holds any of the texts; none given runs all; an --only with no text after it adds nothing',
    picked([]) === 'abc' && picked(['--only', '[x]']) === 'a' && picked(['n', 'm', '--only', '[x]', '--only', '[z]']) === 'ac' && picked(['--only', '[nope]']) === '' && picked(['--only']) === 'abc', JSON.stringify([picked([]), picked(['--only', '[x]']), picked(['--only', '[x]', '--only', '[z]']), picked(['--only', '[nope]']), picked(['--only'])]));

  // --shard i/N: every mutant in exactly one shard, the shards together the whole list, for N = 1..8 and for lists shorter and longer than N
  const items = len => Array.from({ length: len }, (_, k) => [`mutant ${k}`]);
  const coverage = (len, n, shardFn) => {
    const all = items(len), seen = new Map();
    for (let i = 1; i <= n; i++) for (const m of shardFn(all, { i, n })) seen.set(m[0], (seen.get(m[0]) || 0) + 1);
    const once = all.every(m => seen.get(m[0]) === 1);
    return { once, union: seen.size === all.length && [...seen.keys()].every(k => all.some(m => m[0] === k)) };
  };
  const lens = [0, 1, 5, 6, 7, 8, 9, 37, 549];
  const bad = [];
  for (let n = 1; n <= 8; n++) for (const len of lens) { const c = coverage(len, n, shardMutants); if (!c.once || !c.union) bad.push(`${len}/${n}`); }
  check('mutate shard: for N = 1..8 and lists of 0, 1, 5, 6, 7, 8, 9, 37 and 549 mutants every mutant is in exactly one shard and the union of the shards is the whole list', bad.length === 0, bad.join());
  const dropLast = (all, s) => shardMutants(all, s).slice(0, -1);   // the watched red: one mutant dropped from every shard
  const redDrop = []; for (let n = 1; n <= 8; n++) { const c = coverage(37, n, dropLast); if (c.once && c.union) redDrop.push(n); }
  const dupe = (all, s) => [...shardMutants(all, s), ...(s.i === 1 ? shardMutants(all, { i: 2, n: s.n }) : [])];   // shard 1 also runs shard 2's mutants
  const redDupe = []; for (let n = 2; n <= 8; n++) { const c = coverage(37, n, dupe); if (c.once) redDupe.push(n); }
  check('mutate shard: the coverage check goes red when one mutant is dropped from every shard, and when two shards run the same mutant (a check that cannot fail proves nothing)', redDrop.length === 0 && redDupe.length === 0, JSON.stringify({ redDrop, redDupe }));
  const sh37 = shardMutants(items(37), { i: 2, n: 6 }).map(m => m[0].slice(7)).join();
  check('mutate shard: share i holds the indexes i-1, i-1+N, ... of the whole list (shard 2 of 6 of 37 mutants: 1,7,13,19,25,31), the order kept; no --shard is the whole list', sh37 === '1,7,13,19,25,31' && shardMutants(items(5), null).length === 5, sh37);
  const ps = a => { try { return JSON.stringify(parseShard(a)); } catch (e) { return `throws: ${e.message}`; } };
  check('mutate shard: parseShard reads --shard i/N (anywhere in argv), is null with no --shard, and refuses 0/N, i greater than N, N of 0, a word, a missing value, a decimal',
    ps(['a', '--shard', '3/6', '--only', 'x']) === '{"i":3,"n":6}' && ps(['--only', 'x']) === 'null' && ['0/6', '7/6', '1/0', 'two', '1.5/6', '-1/6', '3/6x'].every(v => ps(['--shard', v]).startsWith('throws: --shard needs i/N')) && ps(['--shard']).startsWith('throws: ') && ps(['--shard', '6/6']) === '{"i":6,"n":6}',
    JSON.stringify([ps(['--shard', '3/6']), ps(['--shard', '7/6']), ps(['--shard'])]));

  // the REAL list, through the real mutate.mjs --list (it stops before any cluster or run): the shards of N = 1, 2, 3, 6, 8 are disjoint and add up to every mutant;
  // a shard with nothing to run, and a bad --shard, stop the real script with a non-zero exit
  const listOf = args => {
    const r = spawnSync(process.execPath, [join(CLI_ROOT, 'test', 'mutate.mjs'), '--list', ...args], { encoding: 'utf8', timeout: 90000, env: { ...process.env, OMNIKOM_REPO_ROOT: REPO_ROOT } });
    const out = String(r.stdout || '');
    return { status: r.status, out: out + String(r.stderr || ''), rows: out.split('\n').filter(l => /^mutant \d+\t/.test(l)).map(l => Number(/^mutant (\d+)\t/.exec(l)[1])), names: out.split('\n').filter(l => /^mutant \d+\t/.test(l)).map(l => l.slice(l.indexOf('\t') + 1)) };
  };
  const whole = listOf([]), total = whole.rows.length;
  // FULL-SWEEP-PART: --part i/N alone (the nightly full sweep, OMNIKOM_CI_FULL=1) is part i of EVERY mutant, cut by shardChanged exactly as the parts under --changed; N parts = every mutant once
  {
    const nm = out => out.split('\n').filter(l => /^mutant \d+\t/.test(l)).map(l => Number(/^mutant (\d+)/.exec(l)[1]));   // by index: two rows may share a name
    const secsAll = readSeconds(readFileSync(join(CLI_ROOT, 'test', 'mutant-seconds.tsv'), 'utf8'));
    const allNames = whole.out.split('\n').filter(l => /^mutant \d+\t/.test(l)).map(l => [l.split('\t')[1], Number(/^mutant (\d+)/.exec(l)[1])]);
    const want = shardChanged(allNames, secsAll, 9).map(p => p.map(r => r[1]));
    const got = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => listOf(['--part', i + '/9']));
    check('full sweep: mutate.mjs --part i/9 with no --changed lists part i of every mutant, cut as shardChanged cuts it, exit 0',
      got.every((g, k) => g.status === 0 && JSON.stringify(nm(g.out)) === JSON.stringify(want[k])) && allNames.length > 150, JSON.stringify(got.map(g => [g.status, nm(g.out).length, g.out.slice(0, 80)])));
    const seenAll = got.flatMap(g => nm(g.out));
    check('full sweep: the 9 parts together are every mutant exactly once', seenAll.length === allNames.length && new Set(seenAll).size === allNames.length && allNames.every(n => seenAll.includes(n[1])), seenAll.length + ' of ' + allNames.length);
  }
  const realBad = [];
  let cliOne = -1;   // rows of --shard 1/1
  for (const n of [1, 2, 3, 6, 8, 14, 15, 17, 30]) {
    const seen = new Map();
    for (let i = 1; i <= n; i++) {
      const s = listOf(['--shard', `${i}/${n}`]);
      if (s.status !== 0 || s.rows.length === 0) realBad.push(`${i}/${n}: exit ${s.status}, ${s.rows.length} mutants`);
      for (const x of s.rows) seen.set(x, (seen.get(x) || 0) + 1);
    }
    if (n === 1) cliOne = seen.size;
    if (seen.size !== total || [...seen.values()].some(c => c !== 1)) realBad.push(`N=${n}: ${seen.size} different mutants of ${total}, ${[...seen.values()].filter(c => c !== 1).length} run more than once`);
  }
  check(`mutate shard: the whole --list arrives complete (${total} rows = ${cliOne} rows in --shard 1/1; cut short it read 308 of 611 in CI 42935935825)`, total > 0 && total === cliOne, JSON.stringify({ total, cliOne }));
  check('mutate shard: the real mutant list (mutate.mjs --list) split by --shard i/N for N = 1, 2, 3, 6, 8, 14, 15, 17, 30: every shard has mutants, no mutant is in two shards, the shards add up to the whole list',
    whole.status === 0 && total > 500 && whole.rows.every((x, k) => x === k) && realBad.length === 0, JSON.stringify({ total, status: whole.status, realBad }));
  const empty = listOf(['--shard', `${total + 1}/${total + 1}`]), badShards = [['--shard', '0/3'], ['--shard', '4/3'], ['--shard']].map(a => ({ a: a.join(' '), s: listOf(a) }));
  check('mutate shard: a shard that is assigned no mutant (shard 550/550 of 549) is exit 1 with a FAIL line, never a pass; a bad --shard value is exit 2',
    empty.status === 1 && /shard \d+\/\d+: FAIL: no mutant is assigned/.test(empty.out) && badShards.every(b => b.s.status === 2 && /--shard needs i\/N/.test(b.s.out)), JSON.stringify({ empty: [empty.status, empty.out.slice(0, 160)], badShards: badShards.map(b => [b.a, b.s.status]) }));

  // the shard jobs of the real ci.yml, and the land verdict over them: land reads each job by its own name, so a shard that is red or missing is red
  const ciReal = (() => { try { return readFileSync(join(REPO_ROOT, '.github', 'workflows', 'full.yml'), 'utf8'); } catch { return ''; } })();
  const real = shardJobsProblems(ciReal);
  const numberOf = ciReal.split(/\r?\n/).filter(l => /^ {10}- id: cli-mutants-\d+\s*$/.test(l)).length;
  check('mutate shard: full.yml has the entries cli-mutants-1..N, identical apart from their number, each running ci-heavy.mjs --shard i/N with N the job count; the cli job runs --suite; no ci-heavy.mjs line is bare', real.length === 0 && numberOf >= 2, JSON.stringify({ problems: real, shardJobs: numberOf }));
  // the time of the split [ci-shards]: every share priced from what its mutants took in CI (mutant-seconds.tsv); the slowest of the ci.yml job count stays under the target,
  // the old 6 jobs would not (run 46875354569: 48 to 60+ minutes), and shardLoads itself is exact on a small list (base on shard 1 only, a mutant not in the table at the default)
  const secs = readSeconds(readFileSync(join(CLI_ROOT, 'test', 'mutant-seconds.tsv'), 'utf8'));
  const slowest = n => Math.max(...shardLoads(whole.names, secs, n));
  const tiny = shardLoads(['a', 'b', 'c', 'x'], new Map([['a', 60], ['b', 120], ['c', 60]]), 2, { base: 60, fill: 30 }).join();
  check(`mutate shard: with ${numberOf} shard jobs the slowest share is predicted at most 44 minutes (${slowest(numberOf).toFixed(1)}; the slowest job of full run 50640095582 took 43.5; the 6 jobs of run 46875354569 would be ${slowest(6).toFixed(1)}, over 40)`,
    secs.size > 500 && whole.names.length === total && numberOf >= 12 && slowest(numberOf) <= 44 && slowest(6) > 40, JSON.stringify({ table: secs.size, names: whole.names.length, numberOf, slowest: slowest(numberOf), six: slowest(6) }));
  check('mutate shard: shardLoads prices a share as its mutants plus 30 s for one not in the table, and the baseline on shard 1 only (3 and 2.5 minutes)', tiny === '3,2.5', tiny);
  const jobBlock = n => { const m = new RegExp(`^ {10}- id: cli-mutants-${n}\\n(?:(?: {12,}.*|\\s*)\\n)*`, 'm').exec(ciReal); return m ? m[0] : ''; };
  const wrong = {
    'a shard job is missing (3 of N)': ciReal.replace(jobBlock(3), ''),
    'a shard job is a copy of another (job 4 runs 3/6)': ciReal.replace(jobBlock(4), jobBlock(4).replace(/--shard 4\//, '--shard 3/')),
    'N differs from the job count (every run line says one more)': ciReal.replace(/(ci-heavy\.mjs --shard \d+)\/\d+/g, `$1/${numberOf + 1}`),
    'a shard job has an extra step': ciReal.replace(jobBlock(5), jobBlock(5) + '              node x.mjs\n'),
    'a shard job has another timeout': ciReal.replace(jobBlock(2), jobBlock(2).replace('timeout: 60', 'timeout: 99')),
    'the cli job runs every mutant too (a bare ci-heavy.mjs)': ciReal.replace('ci-heavy.mjs --suite', 'ci-heavy.mjs'),
    'a shard job runs a bare ci-heavy.mjs': ciReal.replace(/ci-heavy\.mjs --shard 1\/\d+/, 'ci-heavy.mjs'),
    'no shard job at all': ciReal.replace(/cli-mutants-\d+/g, 'cli-other'),
  };
  const missed = Object.entries(wrong).filter(([k, t]) => t === ciReal || shardJobsProblems(t).length === 0).map(([k]) => k);
  check('mutate shard: the full.yml check goes red on each broken copy (a missing shard, a duplicated shard number, N that differs from the job count, an extra step, another timeout, a bare ci-heavy line in the cli job or a shard, no shard job)', missed.length === 0, `not caught: ${missed.join('; ')}`);
  // full.yml: pinned runner, sweep flag, an owner per job (FULL-YML-SWEEP)
  const slugs = departmentSlugs(readFileSync(join(REPO_ROOT, 'docs', 'departments', 'README.md'), 'utf8'));
  const fyReal = fullYmlProblems(ciReal, slugs);
  check('full.yml: the department slugs read from docs/departments/README.md include platform-build, cli-and-testing and seo-and-audits', ['platform-build', 'cli-and-testing', 'seo-and-audits', 'clients', 'head-of-operations'].every(s => slugs.includes(s)), slugs.join());
  check('full.yml: every job runs on ubuntu-24.04, the workflow sets OMNIKOM_CI_FULL \'1\', and every entry and the alert job names an owner that is a department slug', fyReal.length === 0, fyReal.slice(0, 3).join(' | '));
  // the Windows job: group G mutants of test-reports.mjs (UNIFY fix-win, HEAD 2026-12-21 6:08 AM: they ran in no CI job, only on the Windows laptop)
  const wjReal = windowsReportsJobProblems(ciReal);
  check('full.yml: the job ' + WINDOWS_REPORTS_JOB + ' exists, runs on windows-2025, checks out the whole history, uses the same Node pin, runs test-reports.mjs --group G with the mutants on, has no if:, and the alert job needs it', wjReal.length === 0, wjReal.join(' | '));
  check('full.yml: the job ' + WINDOWS_REPORTS_JOB + ' has an owner that is a department slug and is the only job not on ubuntu-24.04', fullYmlProblems(ciReal, slugs).length === 0 && [...ciReal.matchAll(/^ {4}runs-on:\s*(\S+)\s*$/gm)].filter(m => m[1] !== 'ubuntu-24.04').length === 1 && /^ {2}reports-g-mutants:\n {4}# owner: (\S+)/m.test(ciReal));
  const wjBroken = {
    'windows-latest': ciReal.replace('runs-on: windows-2025', 'runs-on: windows-latest'),
    'ubuntu': ciReal.replace('runs-on: windows-2025', 'runs-on: ubuntu-24.04'),
    'no mutants': ciReal.replace('test-reports.mjs --group G', 'test-reports.mjs --group G --no-mutants'),
    'another group': ciReal.replace('test-reports.mjs --group G', 'test-reports.mjs --group A'),
    'no group': ciReal.replace('test-reports.mjs --group G', 'test-reports.mjs'),
    'no history': ciReal.replace(/(  reports-g-mutants:\n(?:.*\n)*?) {10}fetch-depth: 0\n/, '$1'),
    'no timeout': ciReal.replace(/(  reports-g-mutants:\n(?:.*\n)*?) {4}timeout-minutes: \d+\n/, '$1'),
    'an if on the step': ciReal.replace('      - name: The group G scenarios', "      - if: always()\n        name: The group G scenarios"),
    'the job missing': ciReal.replace(/  reports-g-mutants:\n(?:.*\n)*?(?=  alert:)/, ''),
    'alert does not wait': ciReal.replace('needs: [checks, mutants, reports-g-mutants]', 'needs: [checks, mutants]'),
  };
  const wjMissed = Object.entries(wjBroken).filter(([k, t]) => t === ciReal || windowsReportsJobProblems(t).length === 0).map(([k]) => k);
  check('full.yml: the Windows job check goes red on each broken copy (windows-latest, ubuntu, --no-mutants, another group, no group, no history, no timeout, an if, the job missing, the alert not waiting)', wjMissed.length === 0, wjMissed.join(' | '));
  check('full.yml: the sweep check refuses windows-latest on that job and windows-2025 on any other job', fullYmlProblems(wjBroken['windows-latest'], slugs).length > 0 && fullYmlProblems(ciReal.replace('runs-on: ubuntu-24.04', 'runs-on: windows-2025'), slugs).length > 0);
  const fyWrong = {
    'a job back on ubuntu-latest': ciReal.replace('runs-on: ubuntu-24.04', 'runs-on: ubuntu-latest'),
    'the sweep flag removed': ciReal.replace(/^env:\n {2}OMNIKOM_CI_FULL: '1'\n/m, ''),
    'the sweep flag set to true': ciReal.replace("OMNIKOM_CI_FULL: '1'", "OMNIKOM_CI_FULL: 'true'"),
    'an owner removed from an entry': ciReal.replace('- id: cli-mutants-1\n            # owner: cli-and-testing\n', '- id: cli-mutants-1\n'),
    'an owner that is no department': ciReal.replace(/^( {12}# owner: )\S+/m, '$1nobody'),
    'the alert job without an owner': ciReal.replace(/^ {4}# owner: \S+\n(?=(?:.*\n){0,6} {4}needs)/m, ''),
  };
  const fyMissed = Object.entries(fyWrong).filter(([k, t]) => t === ciReal || fullYmlProblems(t, slugs).length === 0).map(([k]) => k);
  check('full.yml check goes red on each broken copy (ubuntu-latest, no sweep flag, the flag not 1, an entry or the alert job without an owner, an owner that is no slug)', fyMissed.length === 0, fyMissed.join(' | '));
  check('full.yml check names the job: an entry without an owner is named by its id, an unknown owner by id and owner', /cli-mutants-1\b/.test(fullYmlProblems(fyWrong['an owner removed from an entry'], slugs).join()) && /nobody/.test(fullYmlProblems(fyWrong['an owner that is no department'], slugs).join()));
  // the nightly full sweep (OMNIKOM_CI_FULL=1 in the job env): the baseline and mutant children must not inherit it, the parent keeps it
  const parentEnv = { OMNIKOM_CI_FULL: '1', PATH: 'p', KEEP: 'k' }, kid = childEnv(parentEnv, { OMNIKOM_CLI_DIR: 'd' });
  check('mutate child env: childEnv() drops OMNIKOM_CI_FULL from the child (else T2 fails the baseline), keeps the rest and the given vars, and leaves the parent env as it was', !('OMNIKOM_CI_FULL' in kid) && kid.PATH === 'p' && kid.KEEP === 'k' && kid.OMNIKOM_CLI_DIR === 'd' && parentEnv.OMNIKOM_CI_FULL === '1', JSON.stringify(kid));
  // cli-mutants installs deno at the same pin as gates (the full sweep selects "deno check (changed functions)")
  const ciYml = (() => { try { return readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'); } catch { return ''; } })();
  const denoOf = id => { const b = ciYml.split(/^  (?=[a-z][a-z-]*:\s*$)/m).find(x => x.startsWith(id + ':')) || ''; const m = /name: Set up Deno\s*\n\s*uses: (\S+)[^\n]*\n\s*with:\s*\n\s*deno-version: (\S+)/.exec(b); return m ? m[1] + ' ' + m[2] : ''; };
  check('mutate deno: ci.yml cli-mutants has the Set up Deno step with the same setup-deno sha and deno-version as gates', denoOf('gates') !== '' && denoOf('cli-mutants') === denoOf('gates'), JSON.stringify({ gates: denoOf('gates'), mutants: denoOf('cli-mutants') }));
  const { ciVerdict } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'ghrun.mjs')).href);
  const { parseJobs } = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'graph.mjs')).href);
  const { makeFakeGh, runRow, jobRows } = await import(pathToFileURL(join(CLI_ROOT, 'test', 'fake-gh.mjs')).href);
  const names = [...ciReal.matchAll(/^ {12}name: (.+)$/gm)].map(m => m[1].trim());
  const SHA = 'a'.repeat(40);
  const verdict = async (shown, over = {}) => ciVerdict({ gh: makeFakeGh(() => ({ runs: [runRow(SHA)], jobs: { 1: jobRows(shown, over) } })) }, { repo: 'o/r', sha: SHA, jobNames: names });
  const shardNames = names.filter(n => /^platform CLI mutants, shard \d+ of \d+$/.test(n));
  const vGreen = await verdict(names), vMissing = await verdict(names.filter(n => n !== shardNames[2])), vRed = await verdict(names, { [shardNames[4]]: 'failure' });
  const vSkipped = await verdict(names, { [shardNames[1]]: 'skipped' }), vOld = await verdict(names.filter(n => !shardNames.includes(n)));
  check('land verdict over the full.yml entry names: all jobs green (shards included) is green and counts them; one shard missing, red or skipped, or a run from before the shards existed, is red and names it',
    shardNames.length === numberOf && vGreen.state === 'green' && vGreen.lines[0].endsWith(`${names.length} of ${names.length} jobs success`) &&
    vMissing.state === 'red' && vMissing.lines.some(l => l.includes(`${shardNames[2]}  missing`)) &&
    vRed.state === 'red' && vRed.lines.some(l => l.includes(`${shardNames[4]}  failure`)) &&
    vSkipped.state === 'red' && vSkipped.lines.some(l => l.includes(`${shardNames[1]}  skipped`)) &&
    vOld.state === 'red' && shardNames.every(n => vOld.lines.some(l => l.includes(`${n}  missing`))),
    JSON.stringify({ shardNames, g: vGreen.state, m: vMissing.lines, r: vRed.lines, s: vSkipped.lines, o: vOld.state }));

  // ---- the function mutants' shards [functions-shards]: shardBalanced (the unscoped mutants dealt on their own, then the scoped ones), planShard (the arguments of
  // supabase/functions/test/mutate.mjs), the real list through that script's --list, and the jobs functions-mutants-1..N of ci.yml
  const mixed = (len, every = 3) => Array.from({ length: len }, (_, k) => [`m${k}`, 'f.ts', 'a', 'b', k % every === 0 ? undefined : 'x.test.ts']);   // no scope = the whole folder (the expensive class)
  const idsOf = (all, s, fn = shardBalanced) => fn(all, s).map(m => m[0]);
  const fcov = (all, n, fn) => { const seen = new Map(); for (let i = 1; i <= n; i++) for (const id of idsOf(all, { i, n }, fn)) seen.set(id, (seen.get(id) || 0) + 1); return all.every(m => seen.get(m[0]) === 1) && seen.size === all.length; };
  const badCov = [];
  for (let n = 1; n <= 8; n++) for (const len of [0, 1, 5, 9, 38, 250]) for (const every of [1, 2, 3, 7]) if (!fcov(mixed(len, every), n, shardBalanced)) badCov.push(`${len}/${n}/${every}`);
  check('functions shard: for N = 1..8 and lists of 0, 1, 5, 9, 38 and 250 mutants (all unscoped, half, a third, a seventh) every mutant is in exactly one share and the shares add up to the list', badCov.length === 0, badCov.join());
  // the rule, by hand: list H S S H S H H S S H (H = no scope), N = 3: the H's (indexes 0 3 5 6 9) go to shards 1 2 3 1 2, the S's (1 2 4 7 8) to 1 2 3 1 2, the list order kept
  const rule = ['H', 'S', 'S', 'H', 'S', 'H', 'H', 'S', 'S', 'H'].map((c, k) => [`m${k}`, 'f.ts', 'a', 'b', c === 'S' ? 'x.test.ts' : '']);
  const ruled = [1, 2, 3].map(i => idsOf(rule, { i, n: 3 }).join(' ')).join(' | ');
  check('functions shard: the unscoped mutants are dealt round-robin on their own and then the scoped ones, the list order kept (H S S H S H H S S H over 3: "m0 m1 m6 m7 | m2 m3 m8 m9 | m4 m5"); no shard is the whole list', ruled === 'm0 m1 m6 m7 | m2 m3 m8 m9 | m4 m5' && shardBalanced(rule, null) === rule, ruled);
  // the case a plain index modulo gets wrong: every 4th mutant is unscoped and N = 4, so the index rule gives shard 1 all of them
  const every4 = mixed(80, 4).map((m, k) => (k % 4 === 0 ? [m[0], m[1], m[2], m[3], ''] : m));
  const spread = (fn, n) => { const w = [], s = []; for (let i = 1; i <= n; i++) { const r = fn(every4, { i, n }); w.push(r.filter(m => !m[4]).length); s.push(r.filter(m => m[4]).length); } return { w, s }; };
  const even = ({ w, s }) => Math.max(...w) - Math.min(...w) <= 1 && Math.max(...s) - Math.min(...s) <= 1;
  const balOk = [2, 3, 4, 5, 6, 8].filter(n => !even(spread(shardBalanced, n)));
  const plainIndex = (all, s) => shardMutants(all, s);   // the watched red: one index modulo N over the whole list, the unscoped class not dealt on its own
  check('functions shard: each share gets the same number of unscoped mutants (to within one) and the same number of scoped ones, also when every 4th mutant is unscoped (N = 2, 3, 4, 5, 6, 8)', balOk.length === 0, JSON.stringify({ balOk, w4: spread(shardBalanced, 4) }));
  check('functions shard: the balance check goes red for a plain index modulo N (every unscoped mutant in one share), a dropped mutant and a mutant run in two shares (a check that cannot fail proves nothing)',
    !even(spread(plainIndex, 4)) && !fcov(mixed(37), 4, (all, s) => shardBalanced(all, s).slice(0, -1)) && !fcov(mixed(37), 4, (all, s) => [...shardBalanced(all, s), ...(s.i === 1 ? shardBalanced(all, { i: 2, n: s.n }) : [])]),
    JSON.stringify(spread(plainIndex, 4)));
  // planShard: what the script's arguments do, with a fake list
  const fm = mixed(9), pl = (args, only = null) => planShard(args, fm, only);
  const p1 = pl(['--shard', '2/3']), p2 = pl(['--shard', '4/3']), p3 = pl(['--shard', '0/3']), p4 = pl(['--shard', '1/20']), p5 = pl(['--shard', '2/3', '--list']), p6 = pl([]), p7 = pl(['--shard', '3/3'], 'm1|m2');   // m1 and m2 are scoped: ranks 0 and 1 of the scoped class, so shard 3 of 3 has nothing
  check('functions shard: --shard i/N selects its share and says so (label "shard 2/3: ", first line "shard 2/3: 3 of 9 mutants"); no flag runs the whole list with no label; --only narrows after the split ("(after --only)")',
    p1.exit === null && p1.list.length === 3 && p1.label === 'shard 2/3: ' && p1.lines[0] === 'shard 2/3: 3 of 9 mutants' && p6.exit === null && p6.list.length === 9 && p6.label === '' && p6.lines.length === 0 && p7.exit === 1 && /\(after --only\)/.test(p7.lines[0]), JSON.stringify([p1, p6, p7]));
  check('functions shard: a bad --shard value (4/3, 0/3, a word, no value) is exit 2 and nothing is selected; a share assigned no mutant (shard 1/20 of 9 has mutants, 10/20 has none) is exit 1 with a FAIL line, never a pass',
    p2.exit === 2 && p3.exit === 2 && pl(['--shard', 'two']).exit === 2 && pl(['--shard']).exit === 2 && p2.list.length === 0 && /--shard needs i\/N/.test(p2.lines[0]) && p4.exit === null && pl(['--shard', '10/20']).exit === 1 && /FAIL: no mutant is assigned/.test(pl(['--shard', '10/20']).lines.join('\n')), JSON.stringify([p2.exit, p3.exit, p4.exit, pl(['--shard', '10/20'])]));
  check('functions shard: --list prints one "mutant <index in the whole list><TAB>whole|scoped<TAB><name>" line per selected mutant and ends with exit 0, run nothing',
    p5.exit === 0 && p5.lines.slice(1).join('|') === pl(['--shard', '2/3']).list.map(m => `mutant ${fm.indexOf(m)}\t${m[4] ? 'scoped' : 'whole'}\t${m[0]}`).join('|') && p5.lines.length === 4, JSON.stringify(p5.lines));
  // the REAL function mutant list, through supabase/functions/test/mutate.mjs --list (it stops before any harness or run)
  const fnScript = join(REPO_ROOT, 'supabase', 'functions', 'test', 'mutate.mjs');
  const fnList = args => {
    const r = spawnSync(process.execPath, [fnScript, '--list', ...args], { encoding: 'utf8', timeout: 90000 });
    const out = String(r.stdout || '') + String(r.stderr || '');
    return { status: r.status, out, rows: out.split('\n').filter(l => /^mutant \d+\t/.test(l)).map(l => { const [a, b] = l.split('\t'); return { idx: Number(a.slice(7)), whole: b === 'whole' }; }) };
  };
  const fnWhole = fnList([]), fnTotal = fnWhole.rows.length;
  const fnBad = [];
  let fnOne = -1;   // rows of --shard 1/1: the whole list read a second way
  for (const n of [1, 2, 4, 6]) {
    const seen = new Map(), W = [], S = [];
    for (let i = 1; i <= n; i++) {
      const s = fnList(['--shard', `${i}/${n}`]);
      if (s.status !== 0 || s.rows.length === 0) fnBad.push(`${i}/${n}: exit ${s.status}, ${s.rows.length} mutants`);
      W.push(s.rows.filter(x => x.whole).length); S.push(s.rows.filter(x => !x.whole).length);
      for (const x of s.rows) seen.set(x.idx, (seen.get(x.idx) || 0) + 1);
    }
    if (n === 1) fnOne = seen.size;
    if (seen.size !== fnTotal || [...seen.values()].some(c => c !== 1)) fnBad.push(`N=${n}: ${seen.size} different mutants of ${fnTotal}, ${[...seen.values()].filter(c => c !== 1).length} run more than once`);
    if (Math.max(...W) - Math.min(...W) > 1 || Math.max(...S) - Math.min(...S) > 1) fnBad.push(`N=${n}: unscoped ${W.join('/')}, scoped ${S.join('/')}`);
  }
  check('functions shard: the real mutant list (functions/test/mutate.mjs --list) split by --shard i/N for N = 1, 2, 4, 6: every share has mutants, none is in two shares, the shares add up to the whole list, and the unscoped and the scoped mutants are each spread to within one',
    fnWhole.status === 0 && fnTotal > 150 && fnWhole.rows.every((x, k) => x.idx === k) && fnWhole.rows.some(x => x.whole) && fnBad.length === 0, JSON.stringify({ fnTotal, status: fnWhole.status, fnBad }));
  check(`functions shard: the whole --list arrives complete (${fnTotal} rows = ${fnOne} rows in --shard 1/1; a list cut short by an exit before the flush read 189 of 255 in CI 42950225902)`, fnTotal > 0 && fnTotal === fnOne, JSON.stringify({ fnTotal, fnOne }));
  const fnEmpty = fnList(['--shard', `${fnTotal + 1}/${fnTotal + 1}`]), fnBadArgs = [['--shard', '0/3'], ['--shard', '4/3'], ['--shard']].map(a => ({ a: a.join(' '), s: fnList(a) }));
  check('functions shard: the real script ends with exit 1 and a FAIL line for a share with no mutant, and with exit 2 for a bad --shard value',
    fnEmpty.status === 1 && /shard \d+\/\d+: FAIL: no mutant is assigned/.test(fnEmpty.out) && fnBadArgs.every(b => b.s.status === 2 && /--shard needs i\/N/.test(b.s.out)), JSON.stringify({ empty: [fnEmpty.status, fnEmpty.out.slice(0, 160)], bad: fnBadArgs.map(b => [b.a, b.s.status]) }));
  // the run path cannot be run here (it needs Deno and a cluster), so its two lines are read as text: the plan comes from the real argv and list, and the loop walks the plan's list
  const fnText = (() => { try { return readFileSync(fnScript, 'utf8'); } catch { return ''; } })();
  check('functions shard: the script plans from process.argv and its own MUTANTS, exits with the plan\'s exit code, and its loop walks the planned list (not MUTANTS), so a --shard cannot run every mutant',
    /const plan = planShard\(process\.argv, MUTANTS, only\);/.test(fnText) && /if \(plan\.exit !== null\) process\.exit\(plan\.exit\);/.test(fnText) && /const \{ list, label \} = plan;/.test(fnText) &&
    /for \(const \[name, file, find, to, scope\] of list\) \{/.test(fnText) && !/of MUTANTS\) \{/.test(fnText), 'supabase/functions/test/mutate.mjs');
  // the jobs of the real ci.yml
  const fnReal = functionsShardJobsProblems(ciReal);
  const fnNumber = ciReal.split(/\r?\n/).filter(l => /^ {10}- id: functions-mutants-\d+\s*$/.test(l)).length;
  check('functions shard: full.yml has the entries functions-mutants-1..N, identical apart from their number, each running test/ci-functions.mjs --shard i/N with N the job count (never mutate.mjs itself); the functions job runs the Deno tests and no mutants; no mutate.mjs line is bare', fnReal.length === 0 && fnNumber >= 2, JSON.stringify({ fnReal, fnNumber }));
  const fnBlock = n => { const m = new RegExp(`^ {10}- id: functions-mutants-${n}\\n(?:(?: {12,}.*|\\s*)\\n)*`, 'm').exec(ciReal); return m ? m[0] : ''; };
  const fnWrong = {
    'a shard job is missing (3 of 4)': ciReal.replace(fnBlock(3), ''),
    'a shard job is a copy of another (job 4 runs 3/4)': ciReal.replace(fnBlock(4), fnBlock(4).replace(/--shard 4\//, '--shard 3/')),
    'N differs from the job count (every run line says /5)': ciReal.replace(/(test\/ci-functions\.mjs --shard \d+)\/4/g, '$1/5'),
    'a shard job has an extra step': ciReal.replace(fnBlock(2), fnBlock(2) + '              node x.mjs\n'),
    'a shard job has another timeout': ciReal.replace(fnBlock(2), fnBlock(2).replace('timeout: 45', 'timeout: 99')),
    'a shard job runs ci-functions.mjs with no --shard': ciReal.replace(/test\/ci-functions\.mjs --shard 1\/4/, 'test/ci-functions.mjs'),
    'a shard job calls mutate.mjs itself (no scope check) [ci-runners]': ciReal.replace(/tools\/omnikom-cli\/test\/ci-functions\.mjs --shard 2\/4/, 'supabase/functions/test/mutate.mjs --shard 2/4'),
    'every shard job also calls mutate.mjs itself, the same way (only the direct-call rule sees it) [ci-runners]': [1, 2, 3, 4].reduce((c, n) => c.replace(fnBlock(n), fnBlock(n) + `              node supabase/functions/test/mutate.mjs --shard ${n}/4\n`), ciReal),
    'a shard job calls both (the wrapper and mutate.mjs) [ci-runners]': ciReal.replace(fnBlock(3), fnBlock(3) + '              node supabase/functions/test/mutate.mjs --shard 3/4\n'),
    'the functions job runs the mutants too': ciReal.replace('              node supabase/functions/test/run.mjs\n', '              node supabase/functions/test/run.mjs\n              node supabase/functions/test/mutate.mjs\n'),
    'the functions job no longer runs the Deno tests': ciReal.replace('              node supabase/functions/test/run.mjs\n', '              node supabase/functions/test/other.mjs\n'),
    'no shard job at all': ciReal.replace(/functions-mutants-\d+/g, 'functions-other'),
  };
  const fnMissed = Object.entries(fnWrong).filter(([k, t]) => t === ciReal || functionsShardJobsProblems(t).length === 0).map(([k]) => k);
  check('functions shard: the full.yml check goes red on each broken copy (a missing shard, a duplicated shard number, N that differs from the job count, an extra step, another timeout, a bare mutate.mjs line, the functions job running the mutants or not the tests, no shard job)', fnMissed.length === 0 && !fnWrong['a shard job is missing (3 of 4)'].includes('id: functions-mutants-3'), fnMissed.join());
  const fnNames = names;
  const fnShardNames = fnNames.filter(n => /^functions mutants, shard \d+ of \d+$/.test(n));
  const fvMissing = await verdict(fnNames.filter(n => n !== fnShardNames[1])), fvRed = await verdict(fnNames, { [fnShardNames[3]]: 'failure' }), fvOld = await verdict(fnNames.filter(n => !fnShardNames.includes(n)));
  check('land verdict over the full.yml entry names: a functions mutant shard that is missing or red, or a run from before the shards existed, is red and names it',
    fnShardNames.length === fnNumber && fvMissing.state === 'red' && fvMissing.lines.some(l => l.includes(`${fnShardNames[1]}  missing`)) && fvRed.state === 'red' && fvRed.lines.some(l => l.includes(`${fnShardNames[3]}  failure`)) &&
    fvOld.state === 'red' && fnShardNames.every(n => fvOld.lines.some(l => l.includes(`${n}  missing`))), JSON.stringify({ fnShardNames, m: fvMissing.lines, r: fvRed.lines }));

  // stop at the first FAIL, with a fake exit and a fake output
  const run = (bail, results) => {
    const said = [], stopped = [], exits = []; let ran = 0;
    const m = makeCheck({ bail, out: l => said.push(l), stopOut: t => stopped.push(t), exit: code => { exits.push(code); throw new Error('exit'); } });
    try { for (const ok of results) { ran++; m.check(`c${ran}`, ok, ok ? '' : 'why'); } } catch (e) { if (e.message !== 'exit') throw e; }
    return { said, stopped, exits, ran, counts: m.counts() };
  };
  const b1 = run(true, [true, true, false, true, false]);
  check('mutate run: with --bail the first FAIL ends the run: exit 1 once, the FAIL line and the counts written, the checks after it never run',
    same(b1.exits, [1]) && b1.ran === 3 && b1.said.length === 2 && b1.stopped.length === 1 && b1.stopped[0].startsWith('FAIL c3: why\n') && b1.stopped[0].includes('FAILED: 2 of 3 checks passed, 1 FAILED (--bail: stopped at the first FAIL)'), JSON.stringify(b1));
  const b2 = run(true, [true, true, true, true]);
  check('mutate run: with --bail a run with no FAIL (a survivor) still runs every check and never exits early',
    b2.exits.length === 0 && b2.ran === 4 && b2.said.length === 4 && b2.stopped.length === 0 && b2.counts.total === 4 && b2.counts.failed === 0, JSON.stringify(b2));
  const b3 = run(false, [true, false, true, false]);
  check('mutate run: without --bail every FAIL is printed and the run goes on to the end (the full run and the baseline are unchanged)',
    b3.exits.length === 0 && b3.ran === 4 && b3.said.filter(l => l.startsWith('FAIL')).length === 2 && b3.counts.failed === 2, JSON.stringify(b3));

  // the stop path reached with 0 FAILED counted (the row-656 mutant sends an ok check there): it must write a FAIL line naming the check, or a suite stopped by a runner fault shows no FAIL line at all
  const stopDir = mkdtempSync(join(tmpdir(), 'omnikom-cli-stopfx-'));
  try {
    const srcText = readFileSync(join(CLI_ROOT, 'test', 'mutate-run.mjs'), 'utf8'), okPath = 'if (ok || !bail) ' + '{ out(line); return; }';
    const okHits = srcText.split(okPath).length - 1;   // the patch must apply, or a green run proves nothing
    const mutFile = join(stopDir, 'mutated.mjs');
    writeFileSync(mutFile, srcText.split(okPath).join('if (!bail) ' + '{ out(line); return; }'));
    const mm = okHits === 1 ? await import(pathToFileURL(mutFile).href) : null;
    const said0 = [], stopped0 = [];
    if (mm) { const m0 = mm.makeCheck({ bail: true, out: l => said0.push(l), stopOut: t => stopped0.push(t), exit: () => {} }); m0.check('c1 passes', true); }
    check('mutate run: a --bail stop reached with 0 FAILED counted writes a line that starts "FAIL " and names the passed check, before the counts line',
      okHits === 1 && stopped0.length === 1 && /^FAIL --bail stopped on a check that passed: ok   c1 passes\n/.test(stopped0[0]) && stopped0[0].includes('FAILED: 1 of 1 checks passed, 0 FAILED'), JSON.stringify({ okHits, stopped0 }));
  } finally { rmSync(stopDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }

  // a child process of this runner file with --bail on a small fixture: an ok check does not stop it, the first FAIL does (the marker lines show where it went)
  const fxDir = mkdtempSync(join(tmpdir(), 'omnikom-cli-bailfx-'));
  try {
    const fx = join(fxDir, 'fixture.mjs');
    writeFileSync(fx, "import { makeCheck } from " + JSON.stringify(pathToFileURL(join(CLI_ROOT, 'test', 'mutate-run.mjs').replace(/\\/g, '/')).href) + ";\n" +
      "const { check } = makeCheck({ bail: true });\ncheck('fx first is ok', true);\nconsole.log('MARKER after the ok check');\ncheck('fx second is red', false, 'why');\nconsole.log('MARKER after the FAIL');\ncheck('fx third', true);\n");
    const fr = spawnSync(process.execPath, [fx], { encoding: 'utf8', timeout: 60000 });
    const fo = String(fr.stdout);
    check('mutate run: --bail in a child process on a fixture suite stops at its first FAIL and not at an ok check (the marker after the ok check is printed, the marker after the FAIL is not, exit 1)',
      fr.status === 1 && fo.includes('MARKER after the ok check') && /^FAIL fx second is red: why$/m.test(fo) && !fo.includes('MARKER after the FAIL') && fo.includes('--bail: stopped at the first FAIL'), JSON.stringify({ status: fr.status, out: fo.slice(0, 300), err: String(fr.stderr).slice(0, 120) }));
  } finally { rmSync(fxDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }

  // the real run.mjs on a broken copy: one FAIL line and the stop line, long before the end of the suite. Not in the child itself (it would run this test again).
  // (and only when the fake-exit checks above showed a stop at all: a --bail that never stops would send the child through the whole suite)
  if (!process.env.OMNIKOM_BAIL_TEST_CHILD && same(b1.exits, [1]) && b2.exits.length === 0) {
    const dir = mkdtempSync(join(tmpdir(), 'omnikom-cli-baileval-'));
    try {
      cpSync(CLI_ROOT, dir, { recursive: true });
      const file = join(dir, 'lib', 'redact.mjs'), src = readFileSync(file, 'utf8'), find = 'PASSWD|DB_URL|SIGNING';
      const hits = src.split(find).length - 1;   // the patch must apply, or a green run below would prove nothing
      if (hits === 1) writeFileSync(file, src.split(find).join('PASSWD|SIGNING'));
      const r = hits === 1 ? spawnSync(process.execPath, [join(dir, 'test', 'run.mjs'), '--unit', '--bail', '--modules', 'units,browserLockMsgTests'], { env: { ...process.env, OMNIKOM_CLI_DIR: dir, OMNIKOM_REPO_ROOT: REPO_ROOT, OMNIKOM_BAIL_TEST_CHILD: '1' }, encoding: 'utf8', timeout: 240000 }) : { status: null, stdout: '', stderr: '' };
      const lines = String(r.stdout).split('\n'), fi = lines.findIndex(l => l.startsWith('FAIL '));
      const after = fi < 0 ? [] : lines.slice(fi + 1).filter(Boolean), before = fi < 0 ? [] : lines.slice(0, fi);
      const err = String(r.stderr).slice(0, 120);
      check('mutate run: the real run.mjs --unit --bail --modules units,browserLockMsgTests on a broken copy exits 1 at its first FAIL: no check line after it and the stop line last (the second module never runs)',
        hits === 1 && r.status === 1 && fi >= 0 && after.length === 1 && /--bail: stopped at the first FAIL/.test(after[0]), JSON.stringify({ hits, status: r.status, fi, after, err }));
      check('mutate run: the second module of that child still runs after units (no browser lock line before the first FAIL; a module name --modules does not know is exit 2)',
        r.status === 1 && fi > 0 && !before.some(l => l.includes(' browser lock: ')), JSON.stringify({ hits, status: r.status, fi, before: before.filter(l => l.includes(' browser lock: ')), err }));
    } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
  }

  // the copies themselves, made the way mutate.mjs makes them (makeCopy through the real proc-guard), and the sweep of those a killed run left behind
  const guard = await import(pathToFileURL(join(REPO_ROOT, 'tools', 'proc-guard', 'index.mjs')).href);
  const tmp = mkdtempSync(join(tmpdir(), 'omnikom-cli-sweeptest-'));
  const src = mkdtempSync(join(tmpdir(), 'omnikom-cli-sweepsrc-'));
  const made = [];
  try {
    writeFileSync(join(src, 'tree.txt'), 'a copy of this');
    const copy = () => { const g = makeCopy(guard, src, { tmp }); made.push(g); return g.dir; };
    const owner = dir => JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8')).pid;
    const setOwner = (dir, pid) => writeFileSync(join(dir, 'owner.json'), JSON.stringify({ pid }));
    const dead = copy(), live = copy();
    check('mutate run: a copy is named omnikom-cli-mut- plus exactly 6 characters (no pid: proc-guard counts a folder against a PREFIXES entry only in that shape), carries the tree and names its owner process',
      /^omnikom-cli-mut-.{6}$/.test(basename(dead)) && /^omnikom-cli-mut-.{6}$/.test(basename(live)) && readFileSync(join(dead, 'tree.txt'), 'utf8') === 'a copy of this' && owner(dead) === process.pid,
      JSON.stringify({ name: basename(dead), owner: owner(dead), pid: process.pid }));
    setOwner(dead, 999991); setOwner(live, 999992);   // what a killed run leaves (a dead pid) and a run still going (alive here by the fake)
    const mk = (name, withOwner) => { const d = join(tmp, name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'x.txt'), 'x'); if (withOwner) setOwner(d, 999991); return d; };
    const old = mk(COPY_PREFIX + 'cccccc', false), other = mk('some-other-folder-999991', true);
    const res = sweepCopies({ tmp, alive: pid => pid === 999992 });
    check('mutate run: the sweep removes the copy of a dead owner, never the copy of a live owner, a copy with no owner marker, or a folder with another name',
      !existsSync(dead) && existsSync(live) && existsSync(old) && existsSync(other) && res.filter(s => s.removed).length === 1 && res.find(s => s.dir === live).why === 'owner alive', JSON.stringify(res));
    const again = sweepCopies({ tmp, alive: pid => pid === 999992 });
    check('mutate run: a second sweep finds nothing more to remove (the dead owner\'s copy is gone, the live one still there)', again.every(s => !s.removed) && existsSync(live), JSON.stringify(again));
  } finally {
    for (const g of made) { try { g.release(); } catch { /* removed below */ } }
    rmSync(tmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    rmSync(src, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
  // the copy carries what test/part-plan.mjs reads (tools/part-plan and the two rule-engine files under skills/), so the part-plan test runs in a copy and a mutant of plan.mjs is caught by its own FAIL line
  const ppFrom = mkdtempSync(join(tmpdir(), 'omnikom-cli-ppsrc-')), ppTmp = mkdtempSync(join(tmpdir(), 'omnikom-cli-pptmp-')), ppMade = [];
  try {
    writeFileSync(join(ppFrom, 'tree.txt'), 'x');
    const carried = ['tools/part-plan/plan.mjs', 'tools/part-plan/test/plan.test.mjs', 'tools/part-plan/test/cases.json', 'skills/programmatic-enterprise-web-performance/scripts/lib-position.mjs', 'skills/programmatic-enterprise-web-performance/schemas/engine-parts.json', 'tools/audit/test/check-mutant-targets.mjs'];
    const withRepo = makeCopy(guard, ppFrom, { tmp: ppTmp, repo: REPO_ROOT }), without = makeCopy(guard, ppFrom, { tmp: ppTmp });
    ppMade.push(withRepo, without);
    check('mutate run: a copy made with the repository carries tools/part-plan and the two rule-engine files its test reads; one made without carries none of them',
      carried.every(p => existsSync(join(withRepo.dir, p))) && existsSync(join(withRepo.dir, 'tree.txt')) && carried.every(p => !existsSync(join(without.dir, p))), JSON.stringify(carried.map(p => [p, existsSync(join(withRepo.dir, p)), existsSync(join(without.dir, p))])));
    const fakeRepo = join(ppTmp, 'repo'), fakeCli = join(fakeRepo, 'tools', 'omnikom-cli');
    mkdirSync(fakeCli, { recursive: true });
    check('mutate run: repoOf is the copy itself when it holds tools/part-plan, else two folders above the CLI; targetOf reads a tools/ file there and any other file under the CLI',
      repoOf(withRepo.dir) === withRepo.dir && repoOf(fakeCli) === fakeRepo && targetOf(withRepo.dir, 'tools/part-plan/plan.mjs') === join(withRepo.dir, 'tools', 'part-plan', 'plan.mjs') && targetOf(fakeCli, 'tools/part-plan/plan.mjs') === join(fakeRepo, 'tools', 'part-plan', 'plan.mjs') && targetOf(fakeCli, 'omnikom.mjs') === join(fakeCli, 'omnikom.mjs'),
      JSON.stringify({ a: repoOf(withRepo.dir), b: repoOf(fakeCli), c: targetOf(fakeCli, 'tools/part-plan/plan.mjs'), d: targetOf(fakeCli, 'omnikom.mjs') }));
    const runSrc = readFileSync(join(CLI_ROOT, 'test', 'run.mjs'), 'utf8');
    check('mutate run: run.mjs reaches the part-plan test through test/part-plan.mjs and has no static import of ../../part-plan (a copy has no sibling folder to import from)',
      /from '\.\/part-plan\.mjs'/.test(runSrc) && !/^import .*part-plan\/test/m.test(runSrc), 'static import or module missing');
    if (!process.env.OMNIKOM_BAIL_TEST_CHILD) {
      const child = dir => spawnSync(process.execPath, [join(dir, 'test', 'run.mjs'), '--unit', '--bail', '--modules', 'partPlanTests'], { env: { ...process.env, OMNIKOM_CLI_DIR: dir, OMNIKOM_REPO_ROOT: REPO_ROOT, OMNIKOM_BAIL_TEST_CHILD: '1' }, encoding: 'utf8', timeout: 120000 });
      const good = makeCopy(guard, CLI_ROOT, { tmp: ppTmp, repo: REPO_ROOT }), bad = makeCopy(guard, CLI_ROOT, { tmp: ppTmp, repo: REPO_ROOT });
      ppMade.push(good, bad);
      const pf = join(bad.dir, 'tools', 'part-plan', 'plan.mjs'), ptxt = readFileSync(pf, 'utf8'), pfind = 'return plan(positionOf(answers), switches, undefined, parts);', phits = ptxt.split(pfind).length - 1;   // the patch must apply
      if (phits === 1) writeFileSync(pf, ptxt.split(pfind).join('const r = plan(positionOf(answers), switches, undefined, parts); r.parts.pop(); return r;'));
      const g1 = child(good.dir), b1 = phits === 1 ? child(bad.dir) : { status: null, stdout: '', stderr: '' };
      const gl = String(g1.stdout).split('\n'), bl = String(b1.stdout).split('\n');
      check('mutate run: the unbroken copy passes the part-plan module (exit 0, its ok line); the same copy with plan.mjs broken exits 1 on a FAIL line of its own, never a missing-module throw',
        g1.status === 0 && gl.some(l => /^ok   part-plan: /.test(l)) && b1.status === 1 && bl.some(l => /^FAIL part-plan: /.test(l)) && !/ERR_MODULE_NOT_FOUND/.test(String(b1.stderr)),
        JSON.stringify({ phits, good: [g1.status, gl.slice(-3), String(g1.stderr).slice(0, 150)], bad: [b1.status, bl.slice(-3), String(b1.stderr).slice(0, 150)] }));
    }
  } finally {
    for (const g of ppMade) { try { g.release(); } catch { /* removed below */ } }
    rmSync(ppFrom, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    rmSync(ppTmp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
  // ---- --own-baseline (talk MUTATE-OWN-BASELINE): a laptop-only narrow run; a row names its killer modules in a 6th slot
  const rowA = ['a', 'f', 'x', 'y', 'unit', ['takeTests']], rowB = ['b', 'f', 'x', 'y', 'unit', ['runSinkTests', 'takeTests']], rowC = ['c', 'f', 'x', 'y', 'unit'];
  check('own baseline: the modules of the selected rows are joined without a repeat, in first-seen order', same(ownModules([rowA, rowB]), ['takeTests', 'runSinkTests']), JSON.stringify(ownModules([rowA, rowB])));
  const refused = planOwn([rowA, rowC]);
  check('own baseline: a row with no 6th slot is refused before any run (exit 2, and the message names the row)', refused.exit === 2 && refused.lines.join('\n').includes('no own modules named: run without --own-baseline') && refused.lines.join('\n').includes('c'), JSON.stringify(refused));
  check('own baseline: an empty 6th slot and a non-array 6th slot are refused too', planOwn([['d', 'f', 'x', 'y', 'unit', []]]).exit === 2 && planOwn([['d', 'f', 'x', 'y', 'unit', 'takeTests']]).exit === 2);
  check('own baseline: no selected row is exit 1 (a run that ran nothing is not a pass)', planOwn([]).exit === 1);
  check('own baseline: rows that all name modules are planned (exit null, the union is the baseline)', planOwn([rowA, rowB]).exit === null && same(planOwn([rowA, rowB]).modules, ['takeTests', 'runSinkTests']));
  // ---- --changed (CI-DIET-4 B2a-2): the land run's changed-parts mutants
  const rAudit = ['a', 'commands/audit.mjs', 'x', 'y', 'unit', ['takeTests']], rLib = ['c', 'lib/x.mjs', 'x', 'y', 'unit'];
  check('changed: --changed PATH is read once per flag, and null when the flag is not there', same(changedFiles(['--changed', 'p', '--only', 'z', '--changed', 'q']), ['p', 'q']) && changedFiles(['--only', 'z']) === null, JSON.stringify(changedFiles(['--changed', 'p', '--changed', 'q'])));
  check('changed: only the rows whose file (relative to tools/omnikom-cli/) is a changed path are kept', same(changedRows([rAudit, rLib], ['tools/omnikom-cli/commands/audit.mjs']).map(m => m[0]), ['a']) && changedRows([rAudit, rLib], ['docs/x.md']).length === 0, JSON.stringify(changedRows([rAudit, rLib], ['tools/omnikom-cli/commands/audit.mjs'])));
  check('changed: a row with a 6th slot is planned with its own baseline, a row without one against the full suite (no killer modules)', rowOwn(rAudit) === true && rowOwn(rLib) === false && planChanged([rAudit]).lines[0].includes('own baseline (takeTests)') && planChanged([rLib]).lines[0].includes('full suite: no killer modules'), JSON.stringify([planChanged([rAudit]), planChanged([rLib])]));
  check('changed: no matching row prints the one line and exits 0', planChanged([]).exit === 0 && same(planChanged([]).lines, ['CLI changed-parts mutants: no row for the changed files']) && planChanged([rLib]).exit === null, JSON.stringify(planChanged([])));
  // ---- CI-DIET-3: the changed-parts mutants split into parts that run at once in the one cli job
  const rowsP = Array.from({ length: 23 }, (_, i) => ['m' + i, 'lib/x.mjs', 'a', 'b', 'unit']);
  const secP = new Map(rowsP.slice(0, 10).map((m, i) => [m[0], 100 + i * 37]));
  const partsP = shardChanged(rowsP, secP, 4);
  const seenOnce = partsP.flat().map(m => m[0]).sort().join() === rowsP.map(m => m[0]).sort().join() && partsP.flat().length === rowsP.length;
  check('parts: shardChanged(rows, seconds, N) gives N parts whose union is every row exactly once, each part in list order', partsP.length === 4 && seenOnce && partsP.every(p => p.every((m, i) => i === 0 || rowsP.indexOf(p[i - 1]) < rowsP.indexOf(m))), JSON.stringify(partsP.map(p => p.length)));
  check('parts: --part i/N is read, a bad value throws, no flag is null', same(parsePart(['--part', '2/4']), { i: 2, n: 4 }) && parsePart(['--changed', 'x']) === null && (() => { try { parsePart(['--part', '5/4']); return false; } catch { return true; } })());
  // ---- J3: the part count and the seconds budget live in lib/select.mjs; a plan over either is red before any mutant runs
  const budSec = new Map(rowsP.map((m, i) => [m[0], 100]));
  check('part budget: more parts than CHANGED_PARTS is red, naming the count', (() => { const r = planPartBudget(rowsP, budSec, 10, { max: 9, budget: 99999 }); return r.ok === false && /10 parts planned, more than the 9/.test(r.lines[0]); })() && planPartBudget(rowsP, budSec, 9, { max: 9, budget: 99999 }).ok === true);
  check('part budget: a part planned over the seconds budget is red, naming the part and its rows', (() => { const r = planPartBudget(rowsP, budSec, 4, { max: 9, budget: 800 }); return r.ok === false && r.lines.length >= 1 && /part \d\/4 is planned at \d+ s, over the 800 s budget; rows: m\d+/.test(r.lines[0]); })() && planPartBudget(rowsP, budSec, 4, { max: 9, budget: 5000 }).ok === true);
  const realPick0 = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'select.mjs')).href);
  const mutSrc = readFileSync(join(CLI_ROOT, 'test', 'mutate.mjs'), 'utf8');
  check('part budget: mutate.mjs checks the plan with the limits of lib/select.mjs and exits 1 before the cluster starts', /planPartBudget\(list, secs, part\.n, \{ max: CHANGED_PARTS, budget: PART_BUDGET_S \}\)/.test(mutSrc) && mutSrc.indexOf('planPartBudget(list') < mutSrc.indexOf('startCluster()') && realPick0.PART_BUDGET_S === 1110 && realPick0.CHANGED_PARTS === 21);
  check('row lines: each mutant row writes its caught or SURVIVED line when it ends, inside runMutant before the next row starts, and none is held in a list to the end', (() => { const a = mutSrc.indexOf('async function runMutant('), b = mutSrc.indexOf('\ntry {', a); const body = a >= 0 && b > a ? mutSrc.slice(a, b) : ''; return /console\.log\(`\$\{caught \? 'caught  ' : 'SURVIVED'\}/.test(body) && /console\.log\(o\.state === 'caught'/.test(body) && !/\.push\(`\$\{caught/.test(body) && !/\.push\(o\.state/.test(body) && body.lastIndexOf('done++') > body.indexOf("'SURVIVED'"); })());
  const realPick = await import(pathToFileURL(join(CLI_ROOT, 'lib', 'select.mjs')).href);
  const mutText = readFileSync(join(CLI_ROOT, 'test', 'mutate.mjs'), 'utf8');
  const wanted = ['commands/apply.mjs', 'commands/ci.mjs', 'impact-copies.json', 'lib/args.mjs', 'lib/ci-base.mjs', 'lib/graph.mjs', 'lib/select.mjs', 'omnikom.mjs', 'test/ci-functions.mjs', 'test/ci-heavy.mjs', 'test/ci-team-kit.mjs', 'test/impact-stamp-hooks.mjs', 'test/mutate-run.mjs', 'test/mutate.mjs', 'test/run.mjs'];
  const realRows = mutText.split('\n').flatMap(l => { const x = /^\s*\[\s*(['"`])((?:\\.|(?!\1).)*)\1\s*,\s*(['"`])([^'"`]+)\3/.exec(l); return x && wanted.includes(x[4]) ? [[x[2], x[4]]] : []; });
  const priced = readSeconds(readFileSync(join(CLI_ROOT, 'test', 'mutant-seconds.tsv'), 'utf8'));
  const realParts = shardChanged(realRows, priced, realPick.CHANGED_PARTS);
  const loadsReal = realParts.map(p => p.reduce((s, m) => s + (priced.get(m[0]) ?? 23.4), 240));
  const slowestP = Math.max(...loadsReal);
  const flatReal = realParts.flat().map(m => m[0]), dup = flatReal.length - new Set(flatReal).size;
  check(realRows.length + ' of ' + realRows.length + ' mutants assigned to a shard, ' + dup + ' twice, ' + (realRows.length - new Set(flatReal).size) + ' missing (' + realParts.length + ' shards, loads in seconds ' + loadsReal.map(Math.round).join('/') + ', slowest ' + (slowestP / 60).toFixed(1) + ' min)', realRows.length > 150 && dup === 0 && new Set(flatReal).size === realRows.length && slowestP < 20 * 60, JSON.stringify({ rows: realRows.length, loadsReal }));
  const okOut = 'ok   one\nok   two\n';
  check('own classify: a printed FAIL line is a catch', classifyOwn({ status: 1, out: okOut + 'FAIL take: x\n', err: '' }).state === 'caught');
  check('own classify: a FAIL line with exit 0 is still a catch', classifyOwn({ status: 0, out: 'FAIL take: x\n', err: '' }).state === 'caught');
  check('own classify: a non-zero exit with no FAIL line is BROKEN, not a catch', classifyOwn({ status: 1, out: okOut, err: 'TypeError: x' }).state === 'broken');
  check('own classify: exit 2 (a usage error) is BROKEN', classifyOwn({ status: 2, out: '', err: 'run: unknown module' }).state === 'broken');
  check('own classify: a run killed at the limit (status null) is BROKEN', classifyOwn({ status: null, signal: 'SIGTERM', killed: true, out: okOut, err: '' }).state === 'broken' && classifyOwn({ status: null, out: okOut, err: '' }).state === 'broken');
  check('own classify: exit 0, checks ran, no FAIL line is SURVIVED', classifyOwn({ status: 0, out: okOut, err: '' }).state === 'survived');
  check('own classify: exit 0 with 0 checks is BROKEN (0 checks ran), never a survivor or a pass', classifyOwn({ status: 0, out: '\nOK: 0 of 0 checks passed\n', err: '' }).state === 'broken');
  check('own classify: the full-run classify() is unchanged (a crash is still a catch there)', classify({ status: 1, out: okOut, err: '' }).caught === true);
  check('own baseline: the baseline runs only the union of the modules, a mutant only its own (with its suite flag and --bail); without --own-baseline neither has --modules', same(baselineArgs('r.mjs', true, ['a', 'b']), ['r.mjs', '--modules', 'a,b']) && same(baselineArgs('r.mjs', false, ['a']), ['r.mjs']) && same(mutantArgs('r.mjs', 'unit', true, ['a']), ['r.mjs', '--unit', '--bail', '--modules', 'a']) && same(mutantArgs('r.mjs', 'db', false, ['a']), ['r.mjs', '--db', '--bail']), JSON.stringify([baselineArgs('r.mjs', true, ['a', 'b']), mutantArgs('r.mjs', 'unit', true, ['a'])]));
  check('own baseline: under --own-baseline shard 2 runs its own baseline; a CI shard 2 skips it; shard 1 and no shard never skip', skipsBaseline({ i: 2, n: 6 }, true, {}) === false && skipsBaseline({ i: 2, n: 6 }, false, {}) === true && skipsBaseline({ i: 1, n: 6 }, false, {}) === false && skipsBaseline(null, false, {}) === false && skipsBaseline({ i: 2, n: 6 }, false, { OMNIKOM_MUTANT_BASELINE: 'each' }) === false);
  check('own baseline: a skipped stub with no checks stays a failure in own mode', ownBaselineOk({ status: 0, out: 'skipped in this shard' }) === false);
  check('own baseline: a baseline with 0 checks is a failure', ownBaselineOk({ status: 0, out: '\nOK: 0 of 0 checks passed\n' }) === false && ownBaselineOk({ status: 0, out: okOut + '\nOK: 2 of 2 checks passed\n' }) === true && ownBaselineOk({ status: 1, out: okOut }) === false);
  check('own baseline: the last line says UNPROVEN outside the modules and what CI runs', ownLastLine({ total: 3, caught: 2, survived: 1, broken: 0, missing: 0, modules: ['takeTests'] }) === 'own baseline: 3 mutants, 2 caught, 1 survived, 0 broken, 0 target text missing (UNPROVEN outside takeTests; CI runs the full baseline)', ownLastLine({ total: 3, caught: 2, survived: 1, broken: 0, missing: 0, modules: ['takeTests'] }));
  check('own baseline: a survivor, a broken run or a missing target gives exit 1', ownExit({ survived: 1, broken: 0, missing: 0 }) === 1 && ownExit({ survived: 0, broken: 1, missing: 0 }) === 1 && ownExit({ survived: 0, broken: 0, missing: 1 }) === 1 && ownExit({ survived: 0, broken: 0, missing: 0 }) === 0);
  check('own baseline: a survivor line carries its modules and the way out', ownSurvivedLine('nm', ['takeTests']).includes('SURVIVED (own: takeTests)') && ownSurvivedLine('nm', ['takeTests']).includes('may be caught only outside them; run without --own-baseline'));

  // run.mjs --modules: one spawned run
  const runJs = join(CLI_ROOT, 'test', 'run.mjs');
  // A run started here with --modules must never reach this function again: if the flag were ignored it would run every module, this one too, and start the next run (so --bail, and a FAIL below).
  const spawnRun = args => spawnSync(process.execPath, [runJs, ...args, '--bail'], { encoding: 'utf8', timeout: 120000, env: { ...process.env, OMNIKOM_CLI_DIR: CLI_ROOT, OMNIKOM_MODULES_SPAWN: '1' } });
  if (process.env.OMNIKOM_MODULES_SPAWN) { check('run --modules: a run started by a --modules check reached mutateRunTests (the flag was ignored)', false); return; }
  const badMod = spawnRun(['--modules', 'noSuchModule', '--unit']);
  check('run --modules: an unknown module name is a usage error (exit 2) that lists the known names', badMod.status === 2 && (badMod.stdout + badMod.stderr).includes('known:') && !/^ok /m.test(badMod.stdout), 'status ' + badMod.status + ' ' + (badMod.stdout + badMod.stderr).slice(0, 200));
  const known = ((badMod.stdout + badMod.stderr).match(/known: (.*)/) || [, ''])[1].trim().split(/,\s*/);
  const srcRun = readFileSync(runJs, 'utf8');
  const modBlock = srcRun.slice(srcRun.indexOf('const MODULES = {'), srcRun.indexOf('\n};', srcRun.indexOf('const MODULES = {')));
  const called = [...modBlock.matchAll(/^  (\w+): \(\) => \w+\(/gm)].map(m => m[1]);
  check('run --modules: the known names are the module calls of the units part, in order, plus database', same(known, [...called, 'database']) && called.length >= 23, JSON.stringify({ known, called }));
  const one = spawnRun(['--modules', 'takeTests', '--unit']);
  const oneLines = one.stdout.split('\n').filter(l => /^(ok  |FAIL) /.test(l));
  const sink = oneLines.filter(l => /seo take/i.test(l));
  check('run --modules takeTests --unit: only the take checks run (exit 0, every check line is a take one, the count is the line count)', one.status === 0 && oneLines.length > 0 && sink.length === oneLines.length && new RegExp('OK: ' + oneLines.length + ' of ' + oneLines.length + ' checks').test(one.stdout), 'status ' + one.status + ' lines ' + oneLines.length + ' sink ' + sink.length + ' ' + one.stdout.slice(0, 200));

  // the pin: no CI file passes the laptop-only flags
  const pinRoot = mkdtempSync(join(tmpdir(), 'own-pin-'));
  try {
    for (const f of CI_PIN_FILES) { mkdirSync(join(pinRoot, f, '..'), { recursive: true }); if (existsSync(join(REPO_ROOT, f))) writeFileSync(join(pinRoot, f), readFileSync(join(REPO_ROOT, f), 'utf8')); }
    check('own pin: the four CI files are named and at least three of them exist in the repo', CI_PIN_FILES.length === 4 && CI_PIN_FILES.filter(f => existsSync(join(REPO_ROOT, f))).length >= 3, JSON.stringify(CI_PIN_FILES));
    check('own pin: none of the CI files holds --own-baseline or --modules', same(ciPinHits(REPO_ROOT), []), JSON.stringify(ciPinHits(REPO_ROOT)));
    check('own pin: a scratch copy with the files unchanged has no hit', same(ciPinHits(pinRoot), []), JSON.stringify(ciPinHits(pinRoot)));
    const heavyCopy = join(pinRoot, 'tools/omnikom-cli/test/ci-heavy.mjs');
    writeFileSync(heavyCopy, readFileSync(heavyCopy, 'utf8') + "\n// node mutate.mjs --own-baseline\n");
    check('own pin: --own-baseline added to a scratch copy of ci-heavy.mjs is a hit', same(ciPinHits(pinRoot), ['tools/omnikom-cli/test/ci-heavy.mjs']), JSON.stringify(ciPinHits(pinRoot)));
    writeFileSync(heavyCopy, readFileSync(join(REPO_ROOT, 'tools/omnikom-cli/test/ci-heavy.mjs'), 'utf8') + "\n// run.mjs --modules x\n");
    check('own pin: --modules added to a scratch copy is a hit', ciPinHits(pinRoot).length === 1);
  } finally { rmSync(pinRoot, { recursive: true, force: true }); }

  // ---- unknown words: the runners end with exit 2 on a word they do not know (RUN-FLAGS)
  const ua = (argv, known) => { try { return JSON.stringify(unknownArgs(argv, known)); } catch (e) { return 'throws: ' + e.message; } };
  const KN = { '--unit': 0, '--modules': 1, '--only': 1, '--list': 0 };
  const uaGot = [ua(['n', 'r', '--unit', '--modules', 'a,b', '--only', 'x', '--list'], KN), ua(['n', 'r', '--modlues', 'take'], KN), ua(['n', 'r', '--modules', 'take'], KN), ua(['n', 'r', '--only', '--list'], KN), ua(['n', 'r', '--unit', 'x', '--list'], KN), ua(['n', 'r', '--modules'], KN), ua(['--bad', '--bad'], KN), ua(['n', 'r', 'toString', 'constructor'], KN)];
  check('run words: unknownArgs names each word it does not know and steps over a known word\'s values',
    same(uaGot, ['[]', '["--modlues","take"]', '[]', '[]', '["x"]', '[]', '[]', '["toString","constructor"]']), uaGot.join(' '));
  const wordsChild = (script, args, env = {}) => {
    const r = spawnSync(process.execPath, [join(CLI_ROOT, 'test', script), ...args], { encoding: 'utf8', timeout: 60000, env: { ...process.env, OMNIKOM_REPO_ROOT: REPO_ROOT, ...env } });
    const lines = (String(r.stdout || '') + String(r.stderr || '')).split('\n').filter(Boolean);
    return { status: r.status, gone: !r.error && r.signal === null, lines, checks: lines.filter(l => /^(ok  |FAIL) /.test(l)).length, err: String(r.stderr || '').trim() };
  };
  const runW = wordsChild('run.mjs', ['--modlues', 'take', '--modules', 'no-such-module']);
  check('run words: run.mjs ends with exit 2 and names the unknown word before any check',
    runW.gone && runW.status === 2 && runW.checks === 0 && runW.lines.length === 1 && runW.err === "run: unknown argument '--modlues' (and 1 more) (known: --unit, --db, --bail, --time, --modules NAMES, --only FILE, --list)",
    JSON.stringify({ status: runW.status, gone: runW.gone, checks: runW.checks, line: runW.lines[0] }));
  const mutW = wordsChild('mutate.mjs', ['--shrad', '2/14', '--list']);
  check('mutate words: mutate.mjs ends with exit 2 and names the unknown word before any list, baseline or cluster',
    mutW.gone && mutW.status === 2 && mutW.lines.length === 1 && mutW.err === "mutate: unknown argument '--shrad' (and 1 more) (known: --only TEXT, --shard i/N, --list, --own-baseline, --changed PATH, --baseline-only, --part i/N)",
    JSON.stringify({ status: mutW.status, gone: mutW.gone, lines: mutW.lines.length, mutantLines: mutW.lines.filter(l => /^mutant /.test(l)).length, first: mutW.lines[0] }));
  await killerMapTests({ check, CLI_ROOT });
}

// ---- killer map: every changed-parts mutant row (test/mutate.mjs, 6th slot) names the modules of test/run.mjs that kill it, so a changed run starts only those
// (--own-baseline --modules). KILLER_COVERS is the one table of targets that one module covers: such a row with no slot is a FAIL, a slot naming a module
// that is not in MODULES is a FAIL. A target no single module covers is not in the table and its rows keep no slot (they run the full suite).
export const KILLER_COVERS = {
  'commands/take.mjs': 'takeTests',
  'commands/tunnels.mjs': 'tunnelsTests',
  'commands/usage.mjs': 'usageTests',
  'commands/ci-watch.mjs': 'ciWatchTests',
  'commands/truth.mjs': 'truthTests',
  'lib/truth-env.mjs': 'truthTests',
  'lib/truth-worktrees.mjs': 'truthTests',
  'lib/with-env.mjs': 'withEnvTests',
  'lib/run-sink.mjs': 'runSinkTests',
  'commands/session.mjs': 'sessionTests',
  'commands/skill.mjs': 'skillCheckTests',
  'commands/seo.mjs': 'seoRunTests',
  'commands/improve.mjs': 'improveTests',
  'lib/seo-month.mjs': 'improveTests',
  'lib/seo-run.mjs': 'seoRunTests',
  'commands/journey.mjs': 'journeyTests',
  'sessions/kinds.json': 'sessionCheckTests',
  'sessions/headless-helper.settings.json': 'sessionCheckTests',
  'registry.json': 'registryTests',
  'lib/select.mjs': 'selectTests',
  'lib/wrap.mjs': 'wrapTests',
  'lib/fetch.mjs': 'toolkitTests',
  'lib/machine.mjs': 'toolkitTests',
  'lib/render.mjs': 'toolkitTests',
  'lib/desktop.mjs': 'toolkitTests',
  'test/mutate-run.mjs': 'mutateRunTests',
};
export function killerMapProblems(rows, modules, covers = KILLER_COVERS) {
  const out = [];
  for (const m of rows) {
    const slot = Array.isArray(m[5]) ? m[5] : [];
    const unknown = slot.filter(x => !modules.includes(x));
    if (unknown.length) out.push(m[0] + ': unknown module ' + unknown.join(','));
    if (!slot.length && m[4] === 'unit' && covers[m[1]]) out.push(m[0] + ': ' + m[1] + ' is covered by ' + covers[m[1]] + ', no 6th slot');
  }
  for (const [t, mod] of Object.entries(covers)) if (!modules.includes(mod)) out.push('covers ' + t + ': unknown module ' + mod);
  return out;
}
async function loadMutantRows(text) {
  const s = text.indexOf('const MUTANTS = [');
  const e = text.indexOf('\n];', s);
  if (s < 0 || e < 0) throw new Error('the MUTANTS table is not in test/mutate.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'killer-map-'));
  try {
    const f = join(dir, 'rows.mjs');
    writeFileSync(f, 'const R = String.raw;\nexport const MUTANTS = ' + text.slice(s + 'const MUTANTS = '.length, e + 2) + '\n');
    return (await import(pathToFileURL(f).href)).MUTANTS;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const moduleNames = text => ['database', ...[...String(text).slice(text.indexOf('const MODULES = {')).split('\n};')[0].matchAll(/^ {2}(\w+): \(\) =>/gm)].map(x => x[1])];
export async function killerMapTests({ check, CLI_ROOT }) {
  const modules = ['takeTests', 'mutateRunTests', 'database'];
  const covers = { 'commands/take.mjs': 'takeTests' };
  const row = (slot, target = 'commands/take.mjs', suite = 'unit') => ['n', target, 'a', 'b', suite, ...(slot ? [slot] : [])];
  check('killer map: a row mapped to a module that does not exist is a problem', killerMapProblems([row(['noSuchTests'])], modules, covers).length === 1, 'unknown slot');
  check('killer map: a row with no slot whose target one module covers is a problem', killerMapProblems([row(null)], modules, covers).length === 1, 'covered, no slot');
  check('killer map: a mapped row, an uncovered row with no slot and a db row are clean', killerMapProblems([row(['takeTests']), row(null, 'lib/x.mjs'), row(null, 'commands/take.mjs', 'db')], modules, covers).length === 0, 'clean rows');
  check('killer map: a covers entry naming a module that does not exist is a problem', killerMapProblems([], modules, { 'a.mjs': 'nopeTests' }).length === 1, 'covers unknown');
  const rows = await loadMutantRows(readFileSync(join(CLI_ROOT, 'test/mutate.mjs'), 'utf8'));
  const problems = killerMapProblems(rows, moduleNames(readFileSync(join(CLI_ROOT, 'test/run.mjs'), 'utf8')));
  check('killer map: every row of test/mutate.mjs names real modules and none that one module covers is left without a slot', problems.length === 0, problems.length + ' problems, first: ' + problems.slice(0, 3).join(' | '));
}

// ---- the shard entries of full.yml's mutants matrix (cli-mutants-1..N), read as text. Problems found, [] when the shape is right. The jobs are written out, not a
// matrix: omnikom ci (commands/ci.mjs parseWorkflow) models no `strategy`, and land's verdict (lib/ghrun.mjs) wants every job's own name in the run, so
// each shard is a named job that land reads as success, red or missing. What keeps six copies honest is this check: the numbers are 1..N, N is the job
// count and the one in every run line, and the jobs are identical apart from their number. Every ci-heavy.mjs line carries --suite or --shard (a bare
// one would run every mutant in that job again).
function ciJobBlocks(ciText) {
  // full.yml: the entries of the two matrices (checks, mutants), each `- id: x` with its lines (name, timeout, command) up to the next entry
  const lines = String(ciText).split(/\r?\n/);
  const blocks = [];
  let cur = null;
  for (const l of lines) {
    const m = /^ {10}- id: ([A-Za-z0-9_-]+)\s*$/.exec(l);
    if (m) { cur = { id: m[1], lines: [] }; blocks.push(cur); } else if (cur && /^ {12,}\S/.test(l)) cur.lines.push(l); else if (cur && l.trim() !== '' && !/^\s*#/.test(l)) cur = null;
  }
  return blocks;
}
export function shardJobsProblems(ciText) {
  const blocks = ciJobBlocks(ciText);
  const shards = blocks.filter(b => /^cli-mutants-\d+$/.test(b.id));
  const k = shards.length;
  if (k === 0) return ['full.yml has no cli-mutants-<n> entry'];
  const problems = [];
  const nums = shards.map(b => Number(b.id.slice('cli-mutants-'.length)));
  if (nums.join() !== Array.from({ length: k }, (_, j) => j + 1).join()) problems.push(`the shard jobs are numbered ${nums.join(',')}, not 1..${k}`);
  const norm = (b, n) => b.lines.join('\n').split(`shard ${n} of`).join('shard # of').split(`--shard ${n}/`).join('--shard #/');
  shards.forEach((b, j) => {
    if (norm(b, nums[j]) !== norm(shards[0], nums[0])) problems.push(`${b.id} differs from ${shards[0].id} by more than its number`);
    const r = [...b.lines.join('\n').matchAll(/ci-heavy\.mjs --shard (\d+)\/(\d+)/g)];
    if (r.length !== 1 || Number(r[0][1]) !== nums[j] || Number(r[0][2]) !== k) problems.push(`${b.id} must run ci-heavy.mjs --shard ${nums[j]}/${k} exactly once`);
  });
  for (const b of blocks) for (const l of b.lines) if (/ci-heavy\.mjs/.test(l) && !/ci-heavy\.mjs --(suite|shard \d+\/\d+)\s*$/.test(l)) problems.push(`${b.id}: ci-heavy.mjs without --suite or --shard (it would run every mutant in this job)`);
  const cli = blocks.find(b => b.id === 'cli');
  if (!cli || !cli.lines.some(l => /ci-heavy\.mjs --suite\s*$/.test(l))) problems.push('the cli entry must run ci-heavy.mjs --suite (the mutants belong to the shard entries)');
  return problems;
}

// ---- full.yml, the nightly sweep: the pin, the sweep flag and the owner of every job (FULL-YML-SWEEP)
// the slugs of the table "| Slug | Department |" in docs/departments/README.md (first column)
export function departmentSlugs(readme) {
  const lines = String(readme).split(/\r?\n/);
  const at = lines.findIndex(l => /^\| Slug \| Department \|/.test(l));
  if (at < 0) return [];
  const out = [];
  for (let k = at + 2; k < lines.length && /^\|/.test(lines[k]); k++) { const s = (lines[k].split('|')[1] || '').trim(); if (s) out.push(s); }
  return out;
}
// -> problems named by job (the matrix entry id, or the job key): every job on ubuntu-24.04 (ubuntu-latest moved under the nightly: run 48596654659 had no postgresql
// package), the workflow-level env OMNIKOM_CI_FULL '1' (the deciders then run their whole share), an owner comment "# owner: <slug>" on every matrix entry and on every
// job without a matrix (full-alert.mjs opens one issue per owning department)
export const WINDOWS_REPORTS_JOB = 'reports-g-mutants';
// the one job of full.yml that runs on Windows: the group G mutants of the search skill's test-reports.mjs (node ... test-reports.mjs --group G, mutants on) run in no other job
// (ci-tests.json lists the file --no-mutants). -> problems, [] when right: the job exists, runs on windows-2025 (never windows-latest), has a timeout, checks out the whole
// history, sets up the same Node as the other jobs, runs exactly the G command with no --no-mutants and no if:, and the alert job waits for it.
export function windowsReportsJobProblems(text) {
  const t = String(text), at = t.search(new RegExp('^ {2}' + WINDOWS_REPORTS_JOB + ':\\s*$', 'm'));
  if (at < 0) return ['full.yml has no job ' + WINDOWS_REPORTS_JOB];
  const rest = t.slice(at + 1), nx = rest.search(/^ {2}[A-Za-z0-9_-]+:\s*$/m), job = nx < 0 ? rest : rest.slice(0, nx), problems = [];
  const ro = /^ {4}runs-on:\s*(\S+)\s*$/m.exec(job);
  if (!ro || ro[1] !== 'windows-2025') problems.push('runs-on is ' + (ro ? ro[1] : 'missing') + ', not windows-2025');
  if (!/^ {4}timeout-minutes:\s*\d+\s*$/m.test(job)) problems.push('no timeout-minutes');
  if (!/^ {10}fetch-depth: 0\s*$/m.test(job)) problems.push('the checkout has no fetch-depth: 0 (the whole history)');
  const nodeOf = x => (/^ {10}node-version:\s*(\S+)\s*$/m.exec(x) || [])[1], pin = nodeOf(t.slice(0, at));
  if (!nodeOf(job) || nodeOf(job) !== pin) problems.push('node-version is ' + nodeOf(job) + ', the other jobs use ' + pin);
  const runs = [...job.matchAll(/^ {8}run:\s*(.*)$/gm)].map(m => m[1].trim());
  if (!runs.includes('node skills/programmatic-enterprise-web-performance/scripts/test-reports.mjs --group G')) problems.push('no step runs: node skills/programmatic-enterprise-web-performance/scripts/test-reports.mjs --group G (got ' + JSON.stringify(runs) + ')');
  if (runs.some(r => /--no-mutants/.test(r))) problems.push('the job passes --no-mutants: the mutants would not run');
  if (/^ {4,8}(?:- )?if:/m.test(job)) problems.push('the job or a step has an if: (it could be skipped)');
  const al = /^ {2}alert:\n(?:.*\n)*?^ {4}needs: \[([^\]]*)\]/m.exec(t);
  if (!al || !al[1].split(',').map(x => x.trim()).includes(WINDOWS_REPORTS_JOB)) problems.push('the alert job does not wait for ' + WINDOWS_REPORTS_JOB + ' (a red run would send no mail)');
  return problems;
}
export function fullYmlProblems(text, slugs) {
  const t = String(text), problems = [];
  if (!/^env:\n(?: {2}\S.*\n)*? {2}OMNIKOM_CI_FULL: '1'\s*$/m.test(t)) problems.push("the workflow sets no env OMNIKOM_CI_FULL: '1' at its top level");
  const jobsAt = t.search(/^jobs:\s*$/m);
  const keys = [...t.slice(jobsAt < 0 ? 0 : jobsAt).matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm)];
  const body = t.slice(jobsAt < 0 ? 0 : jobsAt);
  if (!keys.length) problems.push('full.yml has no jobs');
  keys.forEach((m, k) => {
    const text = body.slice(m.index, k + 1 < keys.length ? keys[k + 1].index : body.length);
    const ro = /^ {4}runs-on:\s*(\S+)\s*$/m.exec(text);
    // one job runs on Windows, pinned: the group G mutants of test-reports.mjs need the real job holder seam (windowsReportsJobProblems); every other job is ubuntu-24.04
    if (!ro || ro[1] !== (m[1] === WINDOWS_REPORTS_JOB ? 'windows-2025' : 'ubuntu-24.04')) problems.push(m[1] + ': runs-on is ' + (ro ? ro[1] : 'missing') + ', not ' + (m[1] === WINDOWS_REPORTS_JOB ? 'windows-2025' : 'ubuntu-24.04'));
    if (!/^ {6}matrix:/m.test(text)) {
      const o = /^ {4}# owner: (\S+)\s*$/m.exec(text);
      if (!o) problems.push(m[1] + ': no owner (a "# owner: <slug>" line)');
      else if (!slugs.includes(o[1])) problems.push(m[1] + ': owner ' + o[1] + ' is not a department slug');
    }
  });
  for (const b of ciJobBlocks(t)) {
    const o = /^\s*# owner: (\S+)\s*$/m.exec(b.lines.join('\n'));
    if (!o) problems.push(b.id + ': no owner (a "# owner: <slug>" line)');
    else if (!slugs.includes(o[1])) problems.push(b.id + ': owner ' + o[1] + ' is not a department slug');
  }
  return problems;
}

// ---- the shard jobs of the Deno function mutants (functions-mutants-1..N), the twin of the check above: the same shape (numbers 1..N, N the job count and the one in
// every run line, the jobs identical apart from their number; written out because omnikom ci models no `strategy`) and the two other ways the split goes wrong:
// the functions job still running the mutants (every one twice, 40 minutes again) and a bare mutate.mjs line (every mutant in that job).
export function functionsShardJobsProblems(ciText) {
  const blocks = ciJobBlocks(ciText);
  const shards = blocks.filter(b => /^functions-mutants-\d+$/.test(b.id));
  const k = shards.length;
  if (k === 0) return ['full.yml has no functions-mutants-<n> entry'];
  const problems = [];
  const nums = shards.map(b => Number(b.id.slice('functions-mutants-'.length)));
  if (nums.join() !== Array.from({ length: k }, (_, j) => j + 1).join()) problems.push(`the functions shard jobs are numbered ${nums.join(',')}, not 1..${k}`);
  const norm = (b, n) => b.lines.join('\n').split(`shard ${n} of`).join('shard # of').split(`--shard ${n}/`).join('--shard #/');
  shards.forEach((b, j) => {
    if (norm(b, nums[j]) !== norm(shards[0], nums[0])) problems.push(`${b.id} differs from ${shards[0].id} by more than its number`);
    const r = [...b.lines.join('\n').matchAll(/test\/ci-functions\.mjs --shard (\d+)\/(\d+)\s*$/gm)];
    if (r.length !== 1 || Number(r[0][1]) !== nums[j] || Number(r[0][2]) !== k) problems.push(`${b.id} must run tools/omnikom-cli/test/ci-functions.mjs --shard ${nums[j]}/${k} exactly once`);
    if (b.lines.some(l => /functions\/test\/mutate\.mjs/.test(l))) problems.push(`${b.id} calls functions/test/mutate.mjs itself, past the scope check of ci-functions.mjs`);
  });
  for (const b of blocks) for (const l of b.lines) if (/ci-functions\.mjs/.test(l) && !/ci-functions\.mjs --shard \d+\/\d+\s*$/.test(l)) problems.push(`${b.id}: ci-functions.mjs without --shard (a usage error, exit 2)`);
  for (const b of blocks) for (const l of b.lines) if (/functions\/test\/mutate\.mjs/.test(l) && !/mutate\.mjs --shard \d+\/\d+\s*$/.test(l)) problems.push(`${b.id}: functions/test/mutate.mjs without --shard (it would run every function mutant in this job)`);
  const fn = blocks.find(b => b.id === 'functions');
  if (!fn || !fn.lines.some(l => /functions\/test\/run\.mjs\s*$/.test(l))) problems.push('the functions job must run functions/test/run.mjs (the Deno tests)');
  return problems;
}
