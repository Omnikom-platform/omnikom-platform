// Tests for tools/proven-guard.mjs and the proven gate of omnikom land (PROVEN-LOCK). Every case runs on a tmp git repo the test makes.
//   node tools/proven-guard.test.mjs        (exit 0 = every check ok; each FAIL line is repeated at the end)
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const G = await import(pathToFileURL(join(HERE, 'omnikom-cli', 'lib', 'proven.mjs')).href);
const LAND = await import(pathToFileURL(join(HERE, 'omnikom-cli', 'commands', 'land.mjs')).href);
const { makeGit } = await import(pathToFileURL(join(HERE, 'omnikom-cli', 'lib', 'git.mjs')).href);

let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log('ok   ' + name); } else { failed++; const l = 'FAIL ' + name + (detail ? ': ' + String(detail).slice(0, 600) : ''); fails.push(l); console.log(l); } };

const git = (root, ...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }); if (r.status !== 0) throw new Error('git ' + a.join(' ') + ': ' + r.stderr); return r.stdout.trim(); };
const put = (root, p, text) => { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text); };
const commit = (root, msg) => { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', msg); return git(root, 'rev-parse', 'HEAD'); };

// alpha holds a '}' in a string, a template hole, a regex and comments; the character that tests change sits after them
const SRC = [
  "export function alpha(x) {",
  "  const close = '}';   // a } in a comment",
  "  const t = `@{x}}@{'{'}`;",
  "  /* { */ const re = /}[}]/;",
  "  return close + t + re.source + (x + 1);",
  "}",
  "export const beta = n => { return n * 2; };",
  "export function other() { return 1; }",
  "",
].join('\n').replace(/@\{/g, '$' + '{');
const TESTSRC = "import { alpha } from '../src/a.mjs';\nconsole.log(alpha(1));\n";
const PENDING = { id: 'alpha-works', words: 'alpha joins a string, a template and a regex', files: [{ path: 'src/a.mjs', functions: ['alpha', 'beta'] }], test: 'test/a.test.mjs' };

// a repo with the files, the pending request committed, then landPending run at that commit and the rows committed: tag base
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'proven-guard-'));
  git(root, 'init', '-q', '-b', 'master');
  put(root, 'src/a.mjs', SRC); put(root, 'test/a.test.mjs', TESTSRC);
  put(root, 'proven/pending/alpha-works.json', JSON.stringify(PENDING));
  const sha = commit(root, 'feature');
  const r = G.landPending(root, sha, '2026-12-12');
  commit(root, 'land rows');
  git(root, 'tag', 'base');
  return { root, sha, r };
}
const run = (root, base = 'base') => G.runGuard(root, base);
const cli = (root, ...a) => spawnSync(process.execPath, [join(HERE, 'proven-guard.mjs'), '--root', root, ...a], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
const edit = (root, p, from, to) => { const t = readFileSync(join(root, p), 'utf8'); if (!t.includes(from)) throw new Error('anchor ' + from); put(root, p, t.replace(from, () => to)); };

// ---- p5: land adds an unticked row with hashes taken at the landed commit, and rewrites PROVEN.md
{
  const { root, sha, r } = repo();
  const doc = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8'));
  const row = doc.rows[0] || {};
  check('p5 land adds the pending row', r.added.join() === 'alpha-works' && doc.rows.length === 1 && row.id === 'alpha-works' && row.commit === sha, JSON.stringify(r));
  check('p5 ownerCheck is empty and provenDate is the land date', row.ownerCheck === '' && row.provenDate === '2026-12-12', JSON.stringify(row.ownerCheck));
  check('p5 hashes: one per function and the test, 64 hex', Object.keys(row.hashes || {}).sort().join() === 'src/a.mjs#alpha,src/a.mjs#beta' && /^[0-9a-f]{64}$/.test(row.testHash || ''), JSON.stringify(row.hashes));
  const md = readFileSync(join(root, 'proven/PROVEN.md'), 'utf8');
  check('p5 PROVEN.md has one unticked line for the row', md.split('\n').filter(l => l.startsWith('- [')).length === 1 && md.includes('- [ ] alpha-works | alpha joins'), md);
  check('p5 the pending file is gone', !existsSync(join(root, 'proven/pending/alpha-works.json')));
  check('p5 the schema accepts the row', G.validateRows(doc).length === 0, G.validateRows(doc).join());
  put(root, 'proven/pending/two.json', JSON.stringify({ ...PENDING, id: 'two' }));
  git(root, 'add', '-A');
  let two;
  try { two = G.landPending(root, git(root, 'rev-parse', 'base'), '2026-12-13'); } catch (e) { two = e; }
  check('p5 a pending file that is not in the landed commit is not read', two && two.added && two.added.length === 0, String(two && two.message));
  put(root, 'proven/pending/alpha-works.json', JSON.stringify(PENDING));
  const sha2 = commit(root, 'same id again');
  let dup;
  try { dup = G.landPending(root, sha2, '2026-12-13'); } catch (e) { dup = e; }
  check('p5 an id that is already a row is refused and nothing is written', dup instanceof Error && /already a proven row/.test(dup.message), String(dup && dup.message));
  const empty = JSON.parse(readFileSync(join(HERE, '..', 'proven', 'PROVEN.json'), 'utf8'));
  check('p5 the committed PROVEN.json has the schema and zero rows', empty.version === 1 && empty.rows.length === 0 && G.validateRows(empty).length === 0);
}

// ---- p1: one character changed inside a proven body
{
  const { root } = repo();
  check('p1 an untouched repo passes', run(root).fails.length === 0 && cli(root, '--base', 'base').status === 0);
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'change alpha');
  const r = run(root), c = cli(root, '--base', 'base');
  check('p1 a changed body fails and names the id and the function', r.fails.length === 1 && /alpha-works/.test(r.fails[0]) && /function alpha/.test(r.fails[0]), r.fails.join('\n'));
  check('p1 the command exits 1 with the FAIL line', c.status === 1 && /FAIL alpha-works: function alpha/.test(c.stdout), c.status + ' ' + c.stdout);
}
{
  // a } inside a string, a template, a regex and a comment does not end the body early: a change after them is still seen
  const body = G.functionBody(SRC, 'alpha');
  check('p1 the body of alpha runs to its own closing brace, past the } in a string, template, regex and comment', body.endsWith('(x + 1);\n}') && body.includes("'}'"), body);
  check('p1 the arrow beta is cut at its semicolon', G.functionBody(SRC, 'beta') === "export const beta = n => { return n * 2; };");
}

// ---- p2: PROVEN-CHANGE
{
  // a PROVEN-CHANGE also renews the stored hash (--relock) in its range; else master keeps the old hash after the land and every later branch fails
  const { root } = repo();
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'change alpha\n\nPROVEN-CHANGE: alpha-works abdo 2026-12-12');
  const r = run(root);
  check('p2 a PROVEN-CHANGE that leaves the old hash in PROVEN.json fails and names --relock', r.fails.length === 1 && /function alpha/.test(r.fails[0]) && /--relock alpha-works/.test(r.fails[0]), r.fails.join('\n'));
  const c = cli(root, '--relock', 'alpha-works');
  const doc = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8'));
  check('p2 --relock writes the new hash of the row, ownerCheck stays empty, provenDate is kept', c.status === 0 && doc.rows[0].ownerCheck === '' && doc.rows[0].provenDate === '2026-12-12' && doc.rows[0].hashes['src/a.mjs#alpha'] === G.sha256(G.functionBody(readFileSync(join(root, 'src/a.mjs'), 'utf8'), 'alpha')), c.status + ' ' + c.stdout + c.stderr);
  if (git(root, 'status', '--porcelain')) commit(root, 'relock');
  check('p2 the same change with PROVEN-CHANGE for its id and --relock in the range passes', run(root).fails.length === 0, run(root).fails.join('\n'));
  git(root, 'tag', 'landed');
  edit(root, 'src/a.mjs', 'return 1;', 'return 3;'); commit(root, 'a later branch changes another function');
  check('p2 after that change lands, a later branch that does not touch alpha passes', run(root, 'landed').fails.length === 0, run(root, 'landed').fails.join('\n'));
  check('p2 --relock of an id that is not a row exits 1', cli(root, '--relock', 'nope').status === 1);
}
{
  const { root } = repo();
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'change alpha');
  cli(root, '--relock', 'alpha-works'); if (git(root, 'status', '--porcelain')) commit(root, 'relock without the owner');
  const r = run(root);
  check('p2 --relock without PROVEN-CHANGE fails (the row was edited)', r.fails.length === 1 && /alpha-works: the row was edited/.test(r.fails[0]), r.fails.join('\n'));
}
{
  const { root } = repo();
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'change alpha\n\nPROVEN-CHANGE: other-id abdo 2026-12-12');
  check('p2 a PROVEN-CHANGE for another id still fails', run(root).fails.length === 1);
  edit(root, 'src/a.mjs', 'x + 2', 'x + 3'); commit(root, 'again\n\nPROVEN-CHANGE: alpha-works abdo 2026-02-30');
  check('p2 a PROVEN-CHANGE with an impossible date does not count', run(root).fails.length === 1);
  check('p2 provenChanges reads id, owner and date only from a line of its own', JSON.stringify(G.provenChanges(['x PROVEN-CHANGE: a b 2026-01-01', 'PROVEN-CHANGE: a-1 abdo 2026-01-01\nmore'])) === JSON.stringify([{ id: 'a-1', owner: 'abdo', date: '2026-01-01' }]));
}

// ---- HEAD 19:28: a relock sets the row back to unticked (the changed code is no longer what the owner proved)
const tickedRepo = () => {
  const { root } = repo();
  put(root, 'proven/PROVEN.md', readFileSync(join(root, 'proven/PROVEN.md'), 'utf8').replace('- [ ] alpha-works', '- [x] alpha-works'));
  cli(root, '--sync', '--date', '2026-12-14'); commit(root, 'tick'); git(root, 'tag', 'ticked');
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'change alpha\n\nPROVEN-CHANGE: alpha-works abdo 2026-12-15');
  return root;
};
{
  const root = tickedRepo();
  const before = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8')).rows[0];
  const c = cli(root, '--relock', 'alpha-works');
  const row = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8')).rows[0];
  const md = readFileSync(join(root, 'proven/PROVEN.md'), 'utf8');
  check('relock: the row was ticked before the relock', before.ownerCheck === '2026-12-14', JSON.stringify(before.ownerCheck));
  check('relock: --relock clears the owner\'s tick in PROVEN.json and PROVEN.md', c.status === 0 && row.ownerCheck === '' && md.includes('- [ ] alpha-works') && !md.includes('- [x] alpha-works'), c.status + ' ' + JSON.stringify(row.ownerCheck) + ' ' + c.stdout + c.stderr);
  if (git(root, 'status', '--porcelain')) commit(root, 'relock');
  check('relock: PROVEN-CHANGE and the relock in one range pass', run(root, 'ticked').fails.length === 0, run(root, 'ticked').fails.join('\n'));
}
{
  // a relock written by hand that keeps the old tick fails: the owner never checked the new code
  const root = tickedRepo();
  const doc = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8'));
  doc.rows[0].hashes['src/a.mjs#alpha'] = G.sha256(G.functionBody(readFileSync(join(root, 'src/a.mjs'), 'utf8'), 'alpha'));
  put(root, 'proven/PROVEN.json', JSON.stringify(doc, null, 2) + '\n'); commit(root, 'hand relock that keeps the tick');
  const r = run(root, 'ticked');
  check('relock: a new hash that keeps the old tick fails and names the id', r.fails.length === 1 && /alpha-works: .*keeps the owner's check/.test(r.fails[0]), r.fails.join('\n'));
}

// ---- p3: the proof test file
{
  const { root } = repo();
  edit(root, 'test/a.test.mjs', 'alpha(1)', 'alpha(2)'); commit(root, 'edit the test');
  const r = run(root);
  check('p3 a changed proof test fails and names the test', r.fails.length === 1 && /proof test test\/a\.test\.mjs changed/.test(r.fails[0]), r.fails.join('\n'));
  edit(root, 'test/a.test.mjs', 'alpha(2)', 'alpha(1)'); commit(root, 'restore');
  check('p3 restoring the test passes again', run(root).fails.length === 0);
}

// ---- p4: only the body is hashed; missing and doubled functions fail closed
{
  const { root } = repo();
  edit(root, 'src/a.mjs', 'return 1;', 'return 2;'); put(root, 'src/a.mjs', '// a new header\n' + readFileSync(join(root, 'src/a.mjs'), 'utf8') + 'const extra = 5;\n'); commit(root, 'change elsewhere');
  check('p4 a change elsewhere in the same file passes', run(root).fails.length === 0, run(root).fails.join('\n'));
  edit(root, 'src/a.mjs', 'export function other() { return 2; }', 'export function other() { return 2; }\nfunction beta() { return 0; }'); commit(root, 'double');
  const d = run(root);
  check('p4 a function found twice fails closed with the reason', d.fails.length === 1 && /function beta.*found 2 times/.test(d.fails[0]), d.fails.join('\n'));
}
{
  const { root } = repo();
  edit(root, 'src/a.mjs', 'export function alpha(x)', 'export function alphaX(x)'); commit(root, 'rename');
  const d = run(root);
  check('p4 a function not found fails closed with the reason', d.fails.length === 1 && /function alpha.*not found/.test(d.fails[0]), d.fails.join('\n'));
  check('p4 a name inside a string or a comment is not a declaration', (() => { try { G.functionBody("const s = 'function zz() {}';\n// function zz() {}\n", 'zz'); return false; } catch (e) { return /not found/.test(e.message); } })());
  check('p4 a source that cannot be scanned fails closed', (() => { try { G.functionBody("function zz() { const s = 'abc;\n}", 'zz'); return false; } catch (e) { return /cannot scan/.test(e.message); } })());
}

// ---- p6: the tick, and PROVEN.json itself
{
  const { root } = repo();
  const md = readFileSync(join(root, 'proven/PROVEN.md'), 'utf8').replace('- [ ] alpha-works', '- [x] alpha-works');
  put(root, 'proven/PROVEN.md', md);
  const c = cli(root, '--sync', '--date', '2026-12-14');
  const doc = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8'));
  check('p6 a [x] in PROVEN.md is read into ownerCheck with the date', c.status === 0 && doc.rows[0].ownerCheck === '2026-12-14' && /- \[x\] alpha-works .*checked 2026-12-14/.test(readFileSync(join(root, 'proven/PROVEN.md'), 'utf8')), c.stdout + c.stderr);
  commit(root, 'tick');
  check('p6 ticking the owner check is allowed', run(root).fails.length === 0, run(root).fails.join('\n'));
  git(root, 'tag', 'ticked');
  doc.rows[0].ownerCheck = ''; put(root, 'proven/PROVEN.json', JSON.stringify(doc, null, 2) + '\n'); commit(root, 'clear the tick');
  check('p6 clearing a tick fails', run(root, 'ticked').fails.some(f => /owner's check was changed or cleared/.test(f)), run(root, 'ticked').fails.join('\n'));
}
{
  const { root } = repo();
  put(root, 'proven/PROVEN.json', JSON.stringify({ version: 1, rows: [] }, null, 2) + '\n'); commit(root, 'remove the row');
  const r = run(root);
  check('p6 a row removed from PROVEN.json without PROVEN-CHANGE fails and names the id', r.fails.length === 1 && /alpha-works: the row was removed/.test(r.fails[0]), r.fails.join('\n'));
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); commit(root, 'x\n\nPROVEN-CHANGE: alpha-works abdo 2026-12-12');
  check('p6 with PROVEN-CHANGE for the id the removal passes', run(root).fails.length === 0, run(root).fails.join('\n'));
}
{
  const { root } = repo();
  const doc = JSON.parse(readFileSync(join(root, 'proven/PROVEN.json'), 'utf8'));
  doc.rows[0].hashes['src/a.mjs#alpha'] = 'a'.repeat(64); put(root, 'proven/PROVEN.json', JSON.stringify(doc, null, 2) + '\n'); commit(root, 'edit the hash');
  const r = run(root);
  check('p6 an edited hash fails (the body no longer matches it, and the row was edited)', r.fails.length === 2 && r.fails.some(f => /the row was edited/.test(f)), r.fails.join('\n'));
}

// ---- p7: land refuses a PROVEN-CHANGE that proven-changes.tsv does not hold
{
  const { root } = repo();
  const g = makeGit(root);
  const tsv = join(mkdtempSync(join(tmpdir(), 'proven-tsv-')), 'proven-changes.tsv');
  const head = 'id\tdate\towner_words\n';
  edit(root, 'src/a.mjs', 'x + 1', 'x + 2'); const sha = commit(root, 'change alpha\n\nPROVEN-CHANGE: alpha-works abdo 2026-12-12');
  const gate = () => LAND.provenGate(g, { sha, master: git(root, 'rev-parse', 'base'), tsv });
  check('p7 a PROVEN-CHANGE with no tsv file is refused', !gate().ok && /could not be read/.test(gate().lines[0]), gate().lines.join('\n'));
  writeFileSync(tsv, head + 'other\t2026-12-12\twords\n');
  check('p7 a PROVEN-CHANGE whose id has no row is refused and says which', !gate().ok && /PROVEN-CHANGE alpha-works 2026-12-12 has no row/.test(gate().lines[0]), gate().lines.join('\n'));
  writeFileSync(tsv, head + 'alpha-works\t2026-12-11\twords\n');
  check('p7 a PROVEN-CHANGE whose date has no row is refused', !gate().ok);
  writeFileSync(tsv, 'date\towner_words\tid\n2026-12-12\twords\talpha-works\n');
  check('p7 the columns are read from the header line (any order)', gate().ok, gate().lines.join('\n'));
  writeFileSync(tsv, 'x\ty\nalpha-works\t2026-12-12\n');
  check('p7 a header without id and date refuses', !gate().ok && /no id and date columns/.test(gate().lines[0]));
  const plain = LAND.provenGate(g, { sha: git(root, 'rev-parse', 'base'), master: '', tsv: join(tmpdir(), 'no-such.tsv') });
  check('p7 no PROVEN-CHANGE in the commits: the file is not needed', plain.ok && plain.lines.length === 0);
  const src = readFileSync(join(HERE, 'omnikom-cli', 'commands', 'land.mjs'), 'utf8');
  const locked = src.slice(src.indexOf('async function landLocked'));
  const pushAt = locked.indexOf("git.run(['push', remote, " + String.fromCharCode(96) + '$' + "{sha}:refs/heads/master");
  check('p7 landLocked calls provenGate before the push to master and refuses with LAND-REFUSED', pushAt > 0 && locked.indexOf('provenGate(') > 0 && locked.indexOf('provenGate(') < pushAt && /pg\.ok\) \{[^}]*LAND-REFUSED/.test(locked));
  check('p7 land never writes the tsv file', !/writeFileSync\([^)]*(tsv|PROVEN_CHANGES)/.test(src));
}

// ---- the CI step itself (lib/select.mjs 'proven lock'), run the way CI and the laptop run it: the base is the one lib/ci-base.mjs finds
// (OMNIKOM_CI_BASE, then origin/master, then backup-gh/master); no base fails closed
{
  const { STEPS } = await import(pathToFileURL(join(HERE, 'omnikom-cli', 'lib', 'select.mjs')).href);
  const step = STEPS.find(s => s.name === 'proven lock') || { args: [] };
  const stepRun = (root, env = {}) => spawnSync(process.execPath, [join(HERE, '..', step.script || 'tools/proven-guard.mjs'), ...step.args], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, OMNIKOM_CI_BASE: '', ...env } });
  check('step: proven lock is an always step of the cli group', step.always === true && step.group === 'cli');
  const { root } = repo();
  git(root, 'update-ref', 'refs/remotes/backup-gh/master', 'base');
  const ok = stepRun(root);
  check('step: a repo whose only remote is backup-gh (the laptop) passes untouched', ok.status === 0, ok.status + ' ' + ok.stdout);
  put(root, 'proven/PROVEN.json', JSON.stringify({ version: 1, rows: [] }, null, 2) + '\n'); commit(root, 'remove the row');
  const bg = stepRun(root);
  check('step: with backup-gh/master as the base a removed row fails', bg.status === 1 && /alpha-works: the row was removed/.test(bg.stdout), bg.status + ' ' + bg.stdout);
  git(root, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
  const or = stepRun(root);
  check('step: origin/master (CI) comes before backup-gh/master', or.status === 0, or.status + ' ' + or.stdout);
  const ev = stepRun(root, { OMNIKOM_CI_BASE: 'base' });
  check('step: OMNIKOM_CI_BASE comes first', ev.status === 1 && /the row was removed/.test(ev.stdout), ev.status + ' ' + ev.stdout);
  git(root, 'update-ref', '-d', 'refs/remotes/origin/master'); git(root, 'update-ref', '-d', 'refs/remotes/backup-gh/master');
  const none = stepRun(root);
  check('step: no base at all fails closed and says so', none.status === 1 && /no base commit found/.test(none.stdout), none.status + ' ' + none.stdout);
}

console.log('proven-guard tests: ' + passed + ' ok, ' + failed + ' failed');
if (failed) { console.log(fails.join('\n')); process.exit(1); }
