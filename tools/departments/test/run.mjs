// Tests for the department tools: check.mjs (the wall) and new-department.mjs (the scaffold), on a COPY of docs/departments in
// a temp folder (OMNIKOM_DEPT_DIR), so the real charters are never touched.
//   node tools/departments/test/run.mjs      exit 0 = every check passed. Lines start with "ok  " or "FAIL ".
// OMNIKOM_DEPT_TOOLS points at a copy of the tools (test/mutate.mjs runs one broken copy at a time).
import { mkdtempSync, mkdirSync, cpSync, rmSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeCopy, runRow, verdict, finish, pickRows, CARRIED } from './mutant-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.OMNIKOM_DEPT_TOOLS ? resolve(process.env.OMNIKOM_DEPT_TOOLS) : resolve(HERE, '..');
const REPO = process.env.OMNIKOM_REPO_ROOT ? resolve(process.env.OMNIKOM_REPO_ROOT) : resolve(HERE, '..', '..', '..');
const REAL = join(REPO, 'docs', 'departments');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`); };
const run = (script, args, dir) => { const r = spawnSync(process.execPath, [join(TOOLS, script), ...args], { encoding: 'utf8', timeout: 60000, env: { ...process.env, OMNIKOM_DEPT_DIR: dir, OMNIKOM_REPO_ROOT: REPO } }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'omnikom-depts-')); cpSync(REAL, d, { recursive: true }); return d; };
const edit = (dir, file, from, to) => { const p = join(dir, file); const t = readFileSync(p, 'utf8'); if (!t.includes(from)) throw new Error(`${file}: text not found: ${from.slice(0, 60)}`); writeFileSync(p, t.split(from).join(to), 'utf8'); };

const dirs = [];
try {
  // the real charters pass
  let d = fresh(); dirs.push(d);
  let r = run('check.mjs', [], d);
  check('check: the real charters are valid', r.status === 0 && /^OK: \d+ charter/.test(r.out), r.out);

  // a missing required section is a problem
  d = fresh(); dirs.push(d);
  edit(d, 'cli-and-testing.md', '## Proof', '## Proofs');
  r = run('check.mjs', [], d);
  check('check: a missing required section fails', r.status === 1 && /missing section "## Proof"/.test(r.out), r.out);

  // a path owned by two charters is a problem
  d = fresh(); dirs.push(d);
  edit(d, 'platform-build.md', '- `factory/`', '- `factory/`\n- `tools/omnikom-cli/`');
  r = run('check.mjs', [], d);
  check('check: a path owned by two charters fails', r.status === 1 && /tools\/omnikom-cli\/ is owned by both/.test(r.out), r.out);

  // a child path under another department's parent, without an exception, is a problem
  d = fresh(); dirs.push(d);
  edit(d, 'platform-build.md', '- `docs/blueprint/` except `docs/blueprint/26-PLATFORM-CLI.md`', '- `docs/blueprint/`');
  r = run('check.mjs', [], d);
  check('check: a child path under another department without an "except" fails', r.status === 1 && /lies under docs\/blueprint/.test(r.out), r.out);

  // a charter missing from the README table, and a README row without a charter
  d = fresh(); dirs.push(d);
  edit(d, 'README.md', '| cli-and-testing |', '| cli-and-tests |');
  r = run('check.mjs', [], d);
  check('check: README table and charters must match both ways', r.status === 1 && /no row for cli-and-testing/.test(r.out) && /lists cli-and-tests but/.test(r.out), r.out);

  // an unknown model, an empty position log, an em dash
  d = fresh(); dirs.push(d);
  edit(d, 'platform-build.md', '- Model: opus (DECISIONS 40). A standing head from step 4', '- Model: gpt. A standing head from step 4');
  { const p = join(d, 'cli-and-testing.md'); const t = readFileSync(p, 'utf8'); writeFileSync(p, t.replace(/(## Position log[^\n]*\n)[\s\S]*$/, '$1- department created.\n'), 'utf8'); }   // the whole log, undated
  edit(d, 'head-of-operations.md', 'Never build.', 'Never build ' + String.fromCharCode(0x2014) + ' ever.');
  r = run('check.mjs', [], d);
  check('check: unknown model, undated log, em dash are each a problem', r.status === 1 && /unknown head model gpt/.test(r.out) && /position log has no dated line/.test(r.out) && /contains an em dash/.test(r.out), r.out);

  // a head that names nobody to report to, builders without the finding line
  d = fresh(); dirs.push(d);
  edit(d, 'cli-and-testing.md', 'reports to the head of\n  operations in two lines', 'reports in two lines');
  edit(d, 'platform-build.md', '"anything outside this brief is a finding you send back, not a fix"', '"stay inside the brief"');
  r = run('check.mjs', [], d);
  edit(d, 'seo-and-audits.md', 'haiku', 'hayku');
  check('check: a head with nobody to report to, builders without the finding line, builders without a haiku runner, each fail', r.status === 1 && /does not say whom it reports to/.test(r.out) && /finding you send back/.test(r.out) && (run('check.mjs', [], d).out.includes('does not name haiku')), r.out);

  // new-department: dry run writes nothing
  d = fresh(); dirs.push(d);
  r = run('new-department.mjs', ['--slug', 'design-lab', '--name', 'Design lab', '--mission', 'Audit gates.', '--owns', 'tools/design-lab/', '--dry-run'], d);
  check('new-department: --dry-run prints the row and writes nothing', r.status === 0 && /DRY RUN/.test(r.out) && !existsSync(join(d, 'design-lab.md')), r.out);

  // new-department: a real scaffold passes the check and lands in the README
  r = run('new-department.mjs', ['--slug', 'design-lab', '--name', 'Design lab', '--mission', 'Audit gates.', '--owns', 'tools/design-lab/', '--rules', 'Public data only.', '--open', 'first slice: heading structure gate'], d);
  const written = existsSync(join(d, 'design-lab.md')) ? readFileSync(join(d, 'design-lab.md'), 'utf8') : '';
  check('new-department: writes the charter from the template with every placeholder filled', r.status === 0 && written.includes('# Department: Design lab (`design-lab`)') && !/\{\{[A-Z_]+\}\}/.test(written) && written.includes('- `tools/design-lab/`') && written.includes('- Public data only.') && written.includes('first slice: heading structure gate'), r.out);
  check('new-department: adds the README row and the tree passes the check', /\| seo-and-audits \| SEO and audits \| opus \| sonnet per slice \|/.test(readFileSync(join(d, 'README.md'), 'utf8')) && run('check.mjs', [], d).status === 0);
  // the same slug again is refused; a path owned elsewhere is refused and nothing is written
  r = run('new-department.mjs', ['--slug', 'design-lab', '--name', 'x', '--mission', 'x', '--owns', 'x/'], d);
  check('new-department: an existing slug is refused', r.status === 1 && /exists already/.test(r.out), r.out);
  r = run('new-department.mjs', ['--slug', 'other', '--name', 'x', '--mission', 'x', '--owns', 'tools/omnikom-cli/'], d);
  check('new-department: a path owned by another charter is refused before writing', r.status === 1 && /owned by cli-and-testing/.test(r.out) && !existsSync(join(d, 'other.md')), r.out);
  // a child of another department's path passes the pre-check but fails the full check: the file is removed again
  r = run('new-department.mjs', ['--slug', 'other', '--name', 'x', '--mission', 'x', '--owns', 'supabase/functions/'], d);
  check('new-department: a charter the check refuses is removed again, README restored', r.status === 1 && /check failed, nothing kept/.test(r.out) && !existsSync(join(d, 'other.md')) && !/\| other \|/.test(readFileSync(join(d, 'README.md'), 'utf8')), r.out);
  r = run('new-department.mjs', ['--slug', 'Bad Slug', '--name', 'x', '--mission', 'x', '--owns', 'x/'], d);
  check('new-department: a bad slug is a usage error (exit 2)', r.status === 2);

  // the mutant runners (test/mutant-lib.mjs): a broken copy carries what the code imports from beside it, and a copy that crashes before any check is UNREAD, never SURVIVED
  // (it was: 55 mutants, 0 caught, 55 survived, every row "exit 1, 0 red", because the copy had no omnikom-cli/lib/owntree.mjs)
  {
    const real = makeCopy(TOOLS, 'omnikom-dept-libtest-'); dirs.push(real.root);
    const wanted = [];
    for (const f of readdirSync(HERE).filter(n => n.endsWith('.mjs'))) for (const m of readFileSync(join(HERE, f), 'utf8').matchAll(/resolve\(HERE, '\.\.', '\.\.', ([^)]*)\)/g)) wanted.push(m[1].split(',').map(x => x.trim().replace(/^'|'$/g, '')));
    check('mutant copy: every file a test of this folder imports from beside tools/departments is in the copy (tests found: ' + wanted.length + ')',
      wanted.length > 0 && wanted.every(parts => existsSync(join(real.root, 'tools', ...parts))) && CARRIED.every(f => existsSync(join(real.root, 'tools', f))), JSON.stringify([wanted, CARRIED]));
    const stub = mkdtempSync(join(tmpdir(), 'omnikom-dept-stub-')); dirs.push(stub);
    const sd = join(stub, 'tools', 'departments');
    mkdirSync(join(sd, 'test'), { recursive: true });
    for (const f of CARRIED) { mkdirSync(dirname(join(stub, 'tools', f)), { recursive: true }); writeFileSync(join(stub, 'tools', f), 'export const x = 1;\n', 'utf8'); }
    writeFileSync(join(sd, 'a.mjs'), "export const v = 'GOOD';\n", 'utf8');
    writeFileSync(join(sd, 'test', 't.mjs'), [
      "import { readFileSync } from 'node:fs';",
      'await import(new URL(' + JSON.stringify('../../' + CARRIED[0]) + ', import.meta.url).href);',
      "const a = readFileSync(new URL('../a.mjs', import.meta.url), 'utf8');",
      "if (a.includes('CRASH')) throw new Error('the copy crashed');",
      "if (a.includes('RED')) { console.log('FAIL the stub check'); process.exit(1); }",
      "console.log('ok   the stub check');", ''].join('\n'), 'utf8');
    const row = (repl, extra = {}) => runRow(sd, { name: 'stub ' + repl, file: 'a.mjs', find: 'GOOD', repl, suite: 'test/t.mjs', prefix: 'omnikom-dept-stubmut-', timeout: 60000, ...extra });
    const caught = row('RED'), survived = row('ALSO GOOD'), crashed = row('CRASH'), absent = row('x', { find: 'NOT THERE' });
    check('mutant runner: a copy whose suite goes red on a FAIL line is caught', caught.kind === 'caught' && /^caught /.test(caught.line), JSON.stringify(caught));
    check('mutant runner: a copy whose suite exits 0 SURVIVED', survived.kind === 'survived' && /^SURVIVED /.test(survived.line), JSON.stringify(survived));
    check('mutant runner: a copy that exits 1 with no FAIL line is UNREAD, never SURVIVED', crashed.kind === 'unread' && /^UNREAD /.test(crashed.line) && /no FAIL line/.test(crashed.line), JSON.stringify(crashed));
    check('mutant runner: a target text that is not in the file is MISSING', absent.kind === 'missing', JSON.stringify(absent));
    check('mutant runner: the stub copy imports the carried file (a FAIL line, not a crash, proves the import resolved)', caught.kind === 'caught' && !/Cannot find module/.test(caught.line), JSON.stringify(caught));
    check('mutant runner: a killed copy (exit null) with no FAIL line is UNREAD', verdict({ status: null, stdout: '', stderr: '' }).kind === 'unread' && verdict({ status: 1, stdout: 'FAIL x\n' }).kind === 'caught' && verdict({ status: 0, stdout: 'ok\n' }).kind === 'survived');
    check('mutant runner: with an expected check only a FAIL line naming it is a catch', verdict({ status: 1, stdout: 'FAIL T-b: x\n' }, { expect: 'T-a' }).kind === 'survived' && verdict({ status: 1, stdout: 'FAIL T-a: x\n' }, { expect: 'T-a' }).kind === 'caught'
      && verdict({ status: 1, stdout: 'FAIL account: ' + 'w'.repeat(80) + ' never reaches the output (whitelist): detail\n' }, { expect: 'w'.repeat(80) + ' never reaches the output' }).kind === 'caught');   // the whole FAIL line is matched, not the 65 characters shown
    const L = ['a', 'b', 'c', 'd', 'e'].map(n => [n]);
    const names = (...a) => pickRows(...a).map(m => m[0]).join('');
    check('mutant runner: MUTANT_SHARD i/N takes rows i, i+N, ... (the shards together are every row once); MUTANT_ONLY narrows by name; a bad shard throws',
      names(L, { MUTANT_SHARD: '1/2' }) === 'ace' && names(L, { MUTANT_SHARD: '2/2' }) === 'bd' && names(L, {}) === 'abcde' && names(L, { MUTANT_ONLY: 'c' }) === 'c'
      && (() => { try { pickRows(L, { MUTANT_SHARD: '3/2' }); return false; } catch { return true; } })());
    const said = []; const log = console.log; console.log = l => said.push(l);
    let codes; try { codes = [finish(3, { caught: 3 }), finish(3, { caught: 2, survived: 1 }), finish(3, { caught: 2, unread: 1 }), finish(3, { caught: 2, missing: 1 })]; } finally { console.log = log; }
    check('mutant runner: the run exits 0 only when every row is caught (a survivor, an UNREAD row or a missing text each make it 1)', codes.join() === '0,1,1,1' && /3 of 3 caught/.test(said[0]) && /1 unread/.test(said[2]), JSON.stringify([codes, said]));
  }

  // every mutant list of this folder still finds its target texts (MUTANT_TARGETS=1: no copy, no suite). Not in a mutant copy: there one text is replaced on purpose.
  if (!process.env.OMNIKOM_DEPT_TOOLS) {
    const env = { ...process.env, MUTANT_TARGETS: '1', MUTANT_LISTS: '0' }; delete env.MUTANT_ONLY; delete env.MUTANT_SHARD;
    const lists = readdirSync(HERE).filter(n => n === 'mutate.mjs' || n.endsWith('.mutants.mjs'));
    check('mutant targets: the lists of this folder are read', lists.length >= 5, lists.join());
    for (const f of lists) {
      const c = spawnSync(process.execPath, [join(HERE, f)], { encoding: 'utf8', timeout: 60000, env });
      const out = (c.stdout || '') + (c.stderr || '');
      check('mutant targets: every row of ' + f + ' finds its text exactly once', c.status === 0 && / target texts found once, 0 missing/.test(out), (out.match(/^MISSING .*$/gm) || [out.slice(-200)]).join(' | '));
    }
    const probe = (find) => { const old = process.env.MUTANT_TARGETS; process.env.MUTANT_TARGETS = '1'; try { return runRow(TOOLS, { name: 'probe', file: 'test/mutant-drop.mjs', find, repl: 'x', suite: 'none' }).kind; } finally { if (old === undefined) delete process.env.MUTANT_TARGETS; else process.env.MUTANT_TARGETS = old; } };
    check('mutant targets: a text found once is a target; one found 0 times or many times is MISSING', probe('export const drop = root => r') === 'target' && probe('NOT THERE AT ALL') === 'missing' && probe('e') === 'missing', [probe('export const drop = root => r'), probe('NOT THERE AT ALL'), probe('e')].join());
  }

  // the other suites of this folder run as child processes; each one's own "OK: N of N" / "FAILED: f of N" line is counted here.
  // Not under test/mutate.mjs (OMNIKOM_DEPT_TOOLS set): those mutants break check.mjs / new-department.mjs, which these suites do not
  // touch, and each suite has its own mutants file that mutate.mjs runs after its own list.
  if (!process.env.OMNIKOM_DEPT_TOOLS) {
    for (const suite of ['context-load.test.mjs', 'start-builder.test.mjs', 'start-all.test.mjs', 'remove-worktree.test.mjs']) {
      const c = spawnSync(process.execPath, [join(HERE, suite)], { encoding: 'utf8', timeout: 300000, env: { ...process.env, OMNIKOM_REPO_ROOT: REPO } });
      const out = (c.stdout || '') + (c.stderr || '');
      const sum = /^(OK|FAILED): (\d+)(?: of (\d+))?/m.exec(out);
      const lines = out.split(/\r?\n/);
      for (const l of lines) if (/^(FAIL|SKIP) /.test(l)) console.log(`  [${suite}] ${l}`);
      const n = sum ? Number(sum[1] === 'OK' ? sum[2] : sum[3]) : 0, bad = sum ? (sum[1] === 'OK' ? 0 : Number(sum[2])) : 1;
      total += Math.max(n, 1); failed += bad + (c.status !== 0 && bad === 0 ? 1 : 0);
      console.log(`${c.status === 0 && sum && sum[1] === 'OK' ? 'ok  ' : 'FAIL'} ${suite}: ${sum ? sum[0] : 'no summary line'} (exit ${c.status})`);
    }
  }
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}
console.log(failed ? `FAILED: ${failed} of ${total}` : `OK: ${total} of ${total} checks passed`);
process.exit(failed ? 1 : 0);
