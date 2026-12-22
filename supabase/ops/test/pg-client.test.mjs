// One way to install the database client, the same everywhere a production dump is taken (PROD-PG17). Run: node supabase/ops/test/pg-client.test.mjs
// pg_dump refuses a server newer than itself: promote.yml installed client 16 while the backups installed 17, so the first promote would have
// stopped at its own backup point. The reference is the install step of .github/production/backup.yml. Text only, plus promote.yml's version step
// run by bash against a fake psql and a fake pg_dump: no database, no network, no secret. Exit 0 = every check passed.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REF = '.github/production/backup.yml', PROMOTE = '.github/production/promote.yml';

let failed = 0, passed = 0;
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log(`PASS ${name}`); } else { failed++; console.log(`FAIL ${name}${detail ? ': ' + detail : ''}`); } };

// the run: scripts of a workflow file, in order: [{ name, run }]
function steps(text) {
  const lines = text.split(/\r?\n/), out = [];
  let name = '';
  for (let i = 0; i < lines.length; i++) {
    const n = /^\s*- name:\s*(.*)$/.exec(lines[i]);
    if (n) name = n[1];
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (!/^[|>]/.test(m[2])) { out.push({ name, run: m[2] }); continue; }
    const body = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === '' || lines[i + 1].search(/\S/) > m[1].length)) body.push(lines[++i]);
    const cut = Math.min(...body.filter(l => l.trim()).map(l => l.search(/\S/)));
    out.push({ name, run: body.map(l => l.slice(cut)).join('\n').trim() });
  }
  return out;
}

const code = text => text.split(/\r?\n/).filter(l => !/^\s*#/.test(l)).join('\n');   // a comment may name an older version
const DUMPS = /\bbackup\.mjs\b|\bpg_dump(?:all)?\b/;   // the name alone: the options can be short or on the next line
const INSTALLS = /apt-get install\b.*\bpostgresql-client\b/;

// files: { repo path: text } -> the list of what is wrong
function problems(files) {
  const ref = steps(files[REF] || '').find(s => INSTALLS.test(s.run));
  const want = ref && /postgresql-client-(\d+)/.exec(ref.run)?.[1];
  if (!want) return [`${REF}: no step installs a versioned postgresql-client`];
  const bad = [];
  for (const [path, text] of Object.entries(files)) {
    const production = path.startsWith('.github/production/'), dumps = DUMPS.test(code(text));
    if (!production && !dumps) continue;
    for (const m of code(text).matchAll(/postgresql-client(?:-(\d+))?|postgresql[-/](\d+)/g)) {
      const got = m[1] || m[2];
      if (got !== want) bad.push(`${path}: "${m[0]}" where ${REF} has version ${want}`);
    }
    const installs = steps(text).filter(s => INSTALLS.test(s.run));
    if (dumps && !installs.length) bad.push(`${path}: takes a dump and installs no client`);
    // the production files and the backup workflows: the same script, not only the same number (the restore drill also installs a server)
    if (production || /\/backup[^/]*\.yml$/.test(path)) for (const s of installs) if (s.run !== ref.run) bad.push(`${path}: step "${s.name}" installs the client another way than ${REF}`);
  }
  return bad;
}

const real = {};
for (const dir of ['.github/production', '.github/workflows']) {
  for (const f of readdirSync(join(ROOT, dir)).filter(n => /\.ya?ml$/.test(n))) real[`${dir}/${f}`] = readFileSync(join(ROOT, dir, f), 'utf8');
}

check('one client version and one way to install it, in the production files and the backup workflows', problems(real).length === 0, problems(real).join(' | '));
{
  // planted faults: each must be named. They start from the reference itself, so they hold whatever the other files say today
  const good = { [REF]: real[REF] };
  const red = (name, extra, re) => { const p = problems({ ...good, ...extra }); check(name, p.some(x => re.test(x)), p.join(' | ') || 'nothing reported'); };
  check('planted: the reference alone is clean', problems(good).length === 0, problems(good).join(' | '));
  red('planted: a 16 in the production backup is named', { [REF]: real[REF].replace(/client-17/g, 'client-16').replace('postgresql/17/', 'postgresql/16/'), [PROMOTE]: real[REF] }, /promote\.yml: "postgresql-client-17"/);
  red('planted: a 16 in promote.yml is named', { [PROMOTE]: real[REF].replace(/client-17/g, 'client-16').replace('postgresql/17/', 'postgresql/16/') }, /promote\.yml: "postgresql-client-16"/);
  red('planted: a 16 in the staging backup workflow is named', { '.github/workflows/backup.yml': real[REF].replace(/client-17/g, 'client-16') }, /workflows\/backup\.yml: "postgresql-client-16"/);
  red('planted: a third file that dumps and installs 16 is named', { '.github/workflows/third.yml': real[REF].replace(/client-17/g, 'client-16') }, /third\.yml: "postgresql-client-16"/);
  red('planted: a third production file that dumps with no client install is named', { '.github/production/third.yml': '    steps:\n      - run: node supabase/ops/backup.mjs --db PROD_DB_URL\n' }, /third\.yml: takes a dump and installs no client/);
  red('planted: a third workflow that dumps with short options and installs 16 is named', { '.github/workflows/third.yml': '    steps:\n      - run: sudo apt-get install -y postgresql-client-16\n      - run: pg_dump "$DB" -Fc -f out.dump\n' }, /third\.yml: "postgresql-client-16"/);
  red('planted: a third workflow that dumps with pg_dumpall and no client install is named', { '.github/workflows/third.yml': '    steps:\n      - run: pg_dumpall -d "$DB" > out.sql\n' }, /third\.yml: takes a dump and installs no client/);
  red('planted: a third workflow whose backup command is cut over two lines is named', { '.github/workflows/third.yml': '    steps:\n      - run: |\n          node supabase/ops/backup.mjs \\\n            --db STAGING_DB_URL\n' }, /third\.yml: takes a dump and installs no client/);
  red('planted: the same version installed another way is named', { [PROMOTE]: '    steps:\n      - name: other\n        run: sudo apt-get install -y postgresql-client-17\n' }, /promote\.yml: step "other" installs the client another way/);
  red('planted: a client with no version is named', { [PROMOTE]: '    steps:\n      - run: sudo apt-get install -y postgresql-client\n' }, /promote\.yml: "postgresql-client"/);
}

// ---- promote.yml asks production which version it runs, before anything is changed
const all = steps(real[PROMOTE]);
const install = all.findIndex(s => INSTALLS.test(s.run));
const ask = all.findIndex(s => /show server_version/.test(s.run));
const change = all.findIndex(s => /backup\.mjs --db|--i-mean-production|deploy-functions\.mjs/.test(s.run));
check('promote: a step asks the server version, after the client install and before the first step that changes or dumps anything',
  install >= 0 && ask > install && change > ask, `install step ${install}, version step ${ask}, first change step ${change}`);
check('promote: that step is given PROD_DB_URL', ask >= 0 && new RegExp(`- name: ${all[ask].name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n\\s*env:\\r?\\n\\s*PROD_DB_URL: \\$\\{\\{ secrets\\.PROD_DB_URL \\}\\}`).test(real[PROMOTE]));

if (ask >= 0) {
  // Git's bash on Windows (a bare "bash" from node is WSL there); the two tools are shell functions, so nothing real can be reached
  const gitBash = () => join(execFileSync('git', ['--exec-path'], { encoding: 'utf8', timeout: 60000 }).trim(), '..', '..', '..', 'bin', 'bash.exe');
  const bash = process.platform === 'win32' && existsSync(gitBash()) ? gitBash() : 'bash';
  const dir = mkdtempSync(join(tmpdir(), 'omnikom-pg-client-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  const URL_VALUE = 'postgresql://owner:not-a-real-pw@db.invalid:5432/postgres';
  const run = (server, client, psqlFails = false) => {
    const script = join(dir, 'step.sh'), log = join(dir, 'psql.log').replace(/\\/g, '/');
    writeFileSync(log, '');
    writeFileSync(script, [
      `psql() { printf '%s\\n' "$*" >> '${log}'; echo "$PGCONNECT_TIMEOUT" > '${log}.limit'; if [ -n "$FAKE_FAIL" ]; then echo "psql: error: $1 refused" >&2; return 2; fi; printf '%s\\n' "$FAKE_SERVER"; }`,
      'pg_dump() { echo "pg_dump (PostgreSQL) $FAKE_CLIENT"; }',
      all[ask].run, 'echo STEP-PASSED', '',
    ].join('\n'));
    const r = spawnSync(bash, ['--noprofile', '--norc', '-eo', 'pipefail', script], { encoding: 'utf8', windowsHide: true, timeout: 120000,
      env: { ...process.env, PROD_DB_URL: URL_VALUE, FAKE_SERVER: server, FAKE_CLIENT: client, FAKE_FAIL: psqlFails ? '1' : '' } });
    return { exit: r.status, out: `${r.stdout}${r.stderr}`, asked: readFileSync(log, 'utf8').trim() };
  };
  const show = r => `exit ${r.exit}: ${r.out.trim()}`;
  const passes = r => r.exit === 0 && r.out.includes('STEP-PASSED');
  const stops = (r, re) => r.exit === 1 && !r.out.includes('STEP-PASSED') && re.test(r.out) && /nothing was changed/.test(r.out) && !r.out.includes('not-a-real-pw');

  const same = run('17.11', '17.6 (Ubuntu 17.6-1.pgdg24.04+1)');
  check('promote version step: client 17 and server 17 pass, and the server version is said', passes(same) && same.out.includes('PostgreSQL 17.11'), show(same));
  check('promote version step: it asks production once and only reads (show server_version)', same.asked.split('\n').length === 1 && same.asked.startsWith(URL_VALUE) && / -c show server_version$/.test(same.asked), same.asked.replace('not-a-real-pw', '***'));
  const limit = Number(readFileSync(join(dir, 'psql.log.limit'), 'utf8').trim());
  check('promote version step: the wait for a server that never answers has a limit (1 to 60 seconds)', limit >= 1 && limit <= 60, `PGCONNECT_TIMEOUT is ${limit || 'not set'}`);
  const newer = run('16.9 (Debian 16.9-1)', '17.6');
  check('promote version step: a client newer than the server passes', passes(newer), show(newer));
  const older = run('17.11', '16.10 (Ubuntu 16.10-0ubuntu0.24.04.1)');
  check('promote version step: a client older than the server stops with plain words', stops(older, /older than/) && older.out.includes('17.11') && older.out.includes('16.10'), show(older));
  const two = run('100.1', '17.6');
  check('promote version step: the versions are compared as numbers', stops(two, /older than/), show(two));
  const silent = run('', '17.6', true);
  check('promote version step: a server that does not answer stops, and psql\'s own message is not printed', stops(silent, /could not ask production/), show(silent));
  const junk = run('unknown', '17.6');
  check('promote version step: an answer that is no version stops', stops(junk, /could not ask production/), show(junk));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
