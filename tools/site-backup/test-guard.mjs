// Proves the site backup's exclude guard (guard.mjs + the refusal at the top of backup.mjs), without network and without a browser.
// Usage: node test-guard.mjs               the checks, on this folder
//        node test-guard.mjs --mutants     each seeded fault on a scratch copy outside the repo: the checks must go red
//        node test-guard.mjs --dir <folder> the checks on another copy of this folder (used by --mutants)
// The hosts here are invented (example.test); no real host or path appears in this file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? path.resolve(argv[argv.indexOf('--dir') + 1]) : HERE;
const BLOCKED = 'BLOCKED: site-backup guard missing | unblocks: .secrets/site-backup-guard.txt or env SITE_BACKUP_GUARD';

// seeded faults: [name, file, from (must occur exactly once), to]
const MUTANTS = [
  ['guard ignored: the env value is never read', 'guard.mjs', "if (String(env.SITE_BACKUP_GUARD ?? '').trim()) return", "if (false) return"],
  ['exclude dropped: no host gets its exclude', 'guard.mjs', 'return hit ? hit.exclude : null;', 'return null;'],
  ['exit code changed: the refusal exits 1', 'backup.mjs', 'process.exit(3);', 'process.exit(1);'],
  ['BLOCKED line dropped from the last stdout line', 'backup.mjs', 'fs.writeSync(1, BLOCKED_LINE + ', 'fs.writeSync(1, "" + '],
];

if (argv.includes('--mutants')) {
  let bad = 0;
  for (const [name, file, from, to] of MUTANTS) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-mutant-'));
    for (const d of ['site-backup', 'proc-guard']) fs.cpSync(path.join(HERE, '..', d), path.join(root, d), { recursive: true, filter: (s) => !s.includes('node_modules') });
    fs.copyFileSync(path.join(HERE, 'test-guard.mjs'), path.join(root, 'site-backup', 'test-guard.mjs'));
    const f = path.join(root, 'site-backup', file);
    const src = fs.readFileSync(f, 'utf8');
    const n = src.split(from).length - 1;
    if (n !== 1) { console.log(`FAIL  mutant "${name}": its from text occurs ${n} times (must be 1)`); bad++; continue; }
    fs.writeFileSync(f, src.replace(from, () => to));
    const r = spawnSync(process.execPath, [path.join(root, 'site-backup', 'test-guard.mjs'), '--dir', path.join(root, 'site-backup')], { encoding: 'utf8', timeout: 120000 });
    const red = r.status === 1;
    console.log(`${red ? 'PASS' : 'FAIL'}  mutant "${name}" turns the checks red (exit ${r.status})`);
    if (!red) bad++;
  }
  console.log(bad ? `RESULT: ${bad} MUTANTS NOT CAUGHT` : `RESULT: ALL ${MUTANTS.length} MUTANTS CAUGHT`);
  process.exit(bad ? 1 : 0);
}

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  <- ' + String(detail).slice(0, 200)}`); };
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-test-'));
const baseEnv = { ...process.env }; delete baseEnv.SITE_BACKUP_GUARD;
const run = (extra, a) => spawnSync(process.execPath, [path.join(DIR, 'backup.mjs'), ...a], { encoding: 'utf8', timeout: 60000, env: { ...baseEnv, SITE_BACKUP_GUARD_FILE: path.join(scratch, 'none.txt'), ...extra } });
const lastLine = (s) => String(s).trim().split(/\r?\n/).pop();
const guard = await import(pathToFileURL(path.join(DIR, 'guard.mjs')).href);

// (a) no guard: exit 3, the contract line last on stdout, nothing fetched, no folder written
for (const [label, extra] of [['neither present', {}], ['env empty', { SITE_BACKUP_GUARD: '  ' }], ['file empty', { SITE_BACKUP_GUARD_FILE: path.join(scratch, 'empty.txt') }], ['file unparsable', { SITE_BACKUP_GUARD_FILE: path.join(scratch, 'bad.txt') }]]) {
  fs.writeFileSync(path.join(scratch, 'empty.txt'), '\n');
  fs.writeFileSync(path.join(scratch, 'bad.txt'), 'no pipe here\n');
  const out = path.join(scratch, 'out-' + label.replace(/ /g, '-'));
  const r = run(extra, ['--site', 'https://example.test', '--out', out]);
  check(`a: ${label} -> exit 3`, r.status === 3, `exit ${r.status} ${r.stderr}`);
  check(`a: ${label} -> BLOCKED is the last stdout line`, lastLine(r.stdout) === BLOCKED, r.stdout);
  check(`a: ${label} -> one line on stderr, no folder written`, r.stderr.trim().split(/\r?\n/).length === 1 && r.stderr.trim() !== '' && !fs.existsSync(out), r.stderr);
}
// (b) a guard present: the matched host gets its exclude (the function backup.mjs calls), another host gets none
const entries = guard.parseGuard('(^|\\.)example\\.test$|^/private-search\nother\\.test|^/x|y\n');
check('b: two entries parse, split at the first |', entries?.length === 2 && entries[1].exclude === '^/x|y', JSON.stringify(entries));
check('b: env guard on a matching host gives its exclude', guard.excludeFor(guard.loadGuard({ SITE_BACKUP_GUARD: '(^|\\.)example\\.test$|^/private-search' }), 'www.example.test') === '^/private-search');
check('b: another host gets none', guard.excludeFor(guard.loadGuard({ SITE_BACKUP_GUARD: '(^|\\.)example\\.test$|^/private-search' }), 'www.other.test') === null);
fs.writeFileSync(path.join(scratch, 'g.txt'), '(^|\\.)example\\.test$|^/private-search\n');
check('b: the guard file gives the same exclude', guard.excludeFor(guard.loadGuard({ SITE_BACKUP_GUARD_FILE: path.join(scratch, 'g.txt') }), 'example.test') === '^/private-search');
check('b: a line without a path, or with a bad regex, is unusable', guard.parseGuard('example.test') === null && guard.parseGuard('(|^/x') === null && guard.parseGuard('') === null);
// (c) usage errors keep exit 2 (before the guard is asked)
const u = run({}, ['--out', path.join(scratch, 'o')]);
check('c: no --site -> exit 2', u.status === 2, u.status);
const u2 = run({}, ['--site', 'https://example.test']);
check('c: no --out -> exit 2', u2.status === 2, u2.status);

const failed = results.filter((x) => !x).length;
console.log(failed ? `RESULT: ${failed} FAILED` : `RESULT: ALL PASS (${results.length} checks)`);
process.exit(failed ? 1 : 0);
