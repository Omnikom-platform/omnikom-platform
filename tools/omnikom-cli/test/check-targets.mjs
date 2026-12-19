// Tests for 'omnikom check-targets' (commands/check-targets.mjs): both seeded-fault target checkers in one call, missing named per file, exit 1 on any missing.
//   node tools/omnikom-cli/test/check-targets.mjs [--bail]      exit 0 = every check passed
// A throwaway repository holds one small CLI mutant list, one small audit mutant list, their target files and a copy of the real audit checker.
// The audit checker is the real script run by the real node (no fake child); the CLI side reads the fixture's own mutate.mjs.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { repoOf } from './mutate-run.mjs';
import { checkAll, targetLine } from '../commands/check-targets.mjs';

export async function checkTargetsTests({ check, cli }) {
  const HERE = dirname(fileURLToPath(import.meta.url));
  const REAL_AUDIT_CHECKER = readFileSync(join(repoOf(join(HERE, '..')), 'tools', 'audit', 'test', 'check-mutant-targets.mjs'), 'utf8');
  const root = mkdtempSync(join(tmpdir(), 'omnikom-check-targets-'));
  const put = (repo, rel, text) => { const p = join(repo, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
  // the fixture: one CLI mutant (target text "alpha-one" in commands/a.mjs) and one audit mutant (target text "beta-one" in b.mjs)
  const make = (name, o = {}) => {
    const repo = join(root, name);
    put(repo, 'tools/omnikom-cli/commands/a.mjs', o.cliTarget === false ? 'export const a = 1;\n' : 'export const a = "alpha-one";\n');
    put(repo, 'tools/omnikom-cli/test/mutate.mjs', 'const MUTANTS = [\n  ["[a] alpha is changed", "commands/a.mjs", "alpha-one", "alpha-two", \'unit\'],\n];\n');
    put(repo, 'tools/audit/b.mjs', o.auditTarget === false ? 'export const b = 1;\n' : 'export const b = "beta-one";\n');
    put(repo, 'tools/audit/test/mutants-sec.mjs', 'export const SEC_MUTANTS = [\n  ["[b] beta is changed", "b.mjs", "beta-one", "beta-two"],\n];\n');
    put(repo, 'tools/audit/test/check-mutant-targets.mjs', REAL_AUDIT_CHECKER);
    for (let i = 1; i <= (o.loose === true ? 1 : o.loose || 0); i++) put(repo, 'tools/x/lists' + (o.loose === true ? '' : i) + '.mjs', 'export const MUTANTS = [\n];\n');
    return repo;
  };
  const run = async (repo, args = []) => { const r = await cli(['check-targets', ...args], {}, { repo }); return { ...r, lines: r.stdout.split('\n').filter(Boolean) }; };

  { const r = await run(make('clean'));
    check('check-targets: both lists whole is exit 0 and says 0 missing', r.exit === 0 && /0 missing/.test(r.lines[r.lines.length - 1]), r.stdout.slice(0, 300));
    check('check-targets: the clean run names the two lists it read', r.stdout.includes('2 lists'), r.stdout.slice(0, 300)); }
  { const r = await run(make('cli-gone', { cliTarget: false }));
    check('check-targets: one CLI target gone is exit 1', r.exit === 1, r.stdout.slice(0, 300));
    check('check-targets: the missing mutant is printed under its file, with its name', r.lines.some(l => l.startsWith('tools/omnikom-cli/test/mutate.mjs: 1 missing')) && r.stdout.includes('[a] alpha is changed'), r.stdout.slice(0, 400));
    check('check-targets: the last line counts the missing', /1 missing/.test(r.lines[r.lines.length - 1]) && !/ 0 missing/.test(r.lines[r.lines.length - 1]), r.stdout.slice(0, 400)); }
  { const r = await run(make('audit-gone', { auditTarget: false }));
    check('check-targets: one audit target gone is exit 1 and is printed under the audit list', r.exit === 1 && r.lines.some(l => l.startsWith('tools/audit/test/mutants-sec.mjs: 1 missing')) && r.stdout.includes('[b] beta is changed'), r.stdout.slice(0, 400)); }
  { const r = await run(make('both-gone', { cliTarget: false, auditTarget: false }));
    check('check-targets: a gone target in each list prints both files and counts 2', r.exit === 1 && /2 missing/.test(r.lines[r.lines.length - 1]) && r.stdout.includes('mutate.mjs') && r.stdout.includes('mutants-sec.mjs'), r.stdout.slice(0, 500)); }
  { const r = await run(make('loose', { loose: true }));
    check('check-targets: a seeded-fault list that no checker reads is named, and is not a failure', r.exit === 0 && r.stdout.includes('NOT CHECKED: 1 lists, first 3: tools/x/lists.mjs; --list names all'), r.stdout.slice(0, 300)); }
  { // the target line push prints comes from the same checkAll: an unread list is counted on it (the CLI side is a seam; the audit side is the real checker)
    const t = checkAll(make('loose-line', { loose: 2 }), { cliSide: () => ({ count: 1, missing: [] }) }), tl = targetLine(t);
    check('check-targets: the target line counts the seeded-fault lists no checker reads', tl === 'target check: 2 lists checked; NOT CHECKED: 2 lists', tl);
    const c = targetLine(checkAll(make('clean-line'), { cliSide: () => ({ count: 1, missing: [] }) }));
    check('check-targets: with no unread list the target line names none', c === 'target check: 2 lists checked', c); }
  { const r = await run(make('loose5', { loose: 5 })), l = r.lines.find(x => x.startsWith('NOT CHECKED:')) || '';
    check('check-targets: the unread lists are counted and only the first 3 are named', /^NOT CHECKED: 5 lists, first 3: tools\/x\/lists1\.mjs, tools\/x\/lists2\.mjs, tools\/x\/lists3\.mjs; --list names all$/.test(l), l);
    const a = await run(make('loose5b', { loose: 5 }), ['--list']);
    check('check-targets --list names every unread list, one per line', a.exit === 0 && [1, 2, 3, 4, 5].every(i => a.lines.includes('  tools/x/lists' + i + '.mjs')), a.stdout.slice(0, 400)); }
  { const r = await run(make('arg'), ['extra']);
    check('check-targets: an argument is a usage error (exit 2)', r.exit === 2, r.stdout.slice(0, 200)); }
  { // the real repository tip
    const r = await cli(['check-targets'], {}, {});
    check('check-targets: the repository itself has 0 missing', r.exit === 0 && /0 missing/.test(r.stdout), r.stdout.slice(0, 400)); }
  rmSync(root, { recursive: true, force: true });
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const cliDir = process.env.OMNIKOM_CLI_DIR ? resolve(process.env.OMNIKOM_CLI_DIR) : resolve(HERE_DIR(), '..');
  process.env.OMNIKOM_CLI_DIR = cliDir;
  const at = f => import(pathToFileURL(join(cliDir, f)).href);
  const { cli } = await at('test/harness.mjs');
  const { makeCheck } = await at('test/mutate-run.mjs');
  const { check, counts } = makeCheck({ bail: process.argv.includes('--bail') });
  await checkTargetsTests({ check, cli });
  const c = counts();
  console.log(c.total - c.failed + ' of ' + c.total + ' checks passed, ' + c.failed + ' FAILED');
  process.exit(c.failed ? 1 : 0);
}
function HERE_DIR() { return dirname(fileURLToPath(import.meta.url)); }
