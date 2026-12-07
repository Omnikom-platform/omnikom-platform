// Tests for clients/check.mjs on a COPY of clients/ in a temp folder (CLIENTS_DIR), so the real records are never touched.
//   node clients/test/run.mjs    exit 0 = every check passed. Lines start with "ok  " or "FAIL ".
// Each case after the first is a mutant: it breaks one thing and expects the check red for that reason.
import { mkdtempSync, cpSync, rmSync, readFileSync, writeFileSync, unlinkSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REAL = resolve(HERE, '..');
const CHECK = join(REAL, 'check.mjs');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 300)}`); };
const run = (dir) => { const r = spawnSync(process.execPath, [CHECK], { encoding: 'utf8', timeout: 60000, env: { ...process.env, CLIENTS_DIR: dir } }); return { status: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'omnikom-clients-')); cpSync(REAL, d, { recursive: true, filter: (s) => !s.includes(`${REAL}${process.platform === 'win32' ? '\\' : '/'}test`) }); return d; };
const edit = (dir, file, from, to) => { const p = join(dir, file); const t = readFileSync(p, 'utf8'); if (!t.includes(from)) throw new Error(`${file}: text not found: ${from.slice(0, 60)}`); writeFileSync(p, t.split(from).join(to), 'utf8'); };

const dirs = [];
try {
  let d = fresh(); dirs.push(d);
  let r = run(d);
  check('the real records pass', r.status === 0 && /^OK: \d+ client record/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  unlinkSync(join(d, 'elev8', 'sites.md'));
  r = run(d);
  check('mutant: a missing record file fails', r.status === 1 && /elev8: missing sites\.md/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  mkdirSync(join(d, 'ghost'));
  for (const f of ['profile.md', 'decisions.md', 'sites.md', 'facts.md', 'status.md']) writeFileSync(join(d, 'ghost', f), '| Fact | Value | Source | Verified on |\n|---|---|---|---|\n| x | y | z | w |\n');
  r = run(d);
  check('mutant: a client folder not listed in README fails', r.status === 1 && /ghost: not listed in README\.md/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  edit(d, 'README.md', '| elev8 | ELEV8 Real Estate Group', '| elev8 | ELEV8 Real Estate Group (x) | real estate |  |\n| zzz-unused | ELEV8 Real Estate Group');
  r = run(d);
  check('mutant: an empty README status line fails', r.status === 1 && /elev8: README\.md row has an empty status line/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  edit(d, join('elev8', 'facts.md'), '| `facts\\PROFILE.md` "Licence"; https://www2.dre.ca.gov/PublicASP/pplinfo.asp?License_id=02248556 |', '|  |');
  r = run(d);
  check('mutant: a facts row without a source fails', r.status === 1 && /elev8: facts\.md ledger row 1 .* has no source/.test(r.out), r.out);

  // REC1 (OMNIKOM-IO-PROFILE, M392): omnikom.io is a client record that passes the check; one facts source blanked goes red
  d = fresh(); dirs.push(d);
  r = run(d);
  check('REC1: the real clients/omnikom-io record is complete and passes the check', existsSync(join(REAL, 'omnikom-io', 'facts.md')) && r.status === 0 && /omnikom-io/.test(r.out), r.out);
  const ff = join(d, 'omnikom-io', 'facts.md');
  if (existsSync(ff)) {
    const t = readFileSync(ff, 'utf8').split('\n').map((l) => { if (!/^\|\s*F-AREA/.test(l)) return l; const c = l.split('|'); c[3] = ' '; return c.join('|'); }).join('\n');
    writeFileSync(ff, t, 'utf8');
  }
  r = run(d);
  check('REC1b: mutant: the omnikom-io F-AREA row without a source fails', existsSync(ff) && r.status === 1 && /omnikom-io: facts\.md ledger row \d+ .* has no source/.test(r.out), r.out);

  // REC2 (review, head 2026-12-03 15:11): F-GBP states what one Maps search returned, never "not found" as if no profile exists
  const gbp = existsSync(ff) ? (readFileSync(join(REAL, 'omnikom-io', 'facts.md'), 'utf8').split('\n').find((l) => /^\|\s*F-GBP/.test(l)) ?? '') : '';
  check('REC2: the omnikom-io F-GBP row records the search result ("returned ...; no Omnikom profile seen"), not "not found"', /one Maps search on 2026-12-03 for "Omnikom" returned [^;]+; no Omnikom profile seen/.test(gbp) && !/not found/i.test(gbp), gbp.slice(0, 200));

  d = fresh(); dirs.push(d);
  edit(d, join('elev8', 'status.md'), '# ELEV8 Real Estate Group: status', '# ELEV8 Real Estate Group — status');
  r = run(d);
  check('mutant: an em dash fails', r.status === 1 && /status\.md: contains an em dash/.test(r.out), r.out);

  // private individuals (head of operations ruling 2026-11-11): the ignore rule, and a listed name leaking into a record file
  d = fresh(); dirs.push(d);
  writeFileSync(join(d, '.gitignore'), '# the rule removed\n');
  r = run(d);
  check('mutant: clients/.gitignore without */private/ fails', r.status === 1 && /\.gitignore: must hold the line \*\/private\//.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  mkdirSync(join(d, 'elev8', 'private'), { recursive: true });
  writeFileSync(join(d, 'elev8', 'private', 'people.md'), '# test\n\n## Names\n- Testperson Zyx\n\n## Facts\n| Person | Role |\n|---|---|\n| Testperson Zyx | test |\n');
  r = run(d);
  check('a name kept only in private/people.md passes', r.status === 0, r.out);
  edit(d, join('elev8', 'status.md'), '# ELEV8 Real Estate Group: status', '# ELEV8 Real Estate Group: status (testperson zyx)');
  r = run(d);
  check('mutant: a private name in a record file fails (any case)', r.status === 1 && /elev8[\\/]status\.md: names a person listed in elev8\/private\/people\.md/.test(r.out), r.out);

  // people rows outside the dated legacy list (head of operations ruling 2026-11-11 02:11)
  d = fresh(); dirs.push(d);
  edit(d, join('paragon', 'profile.md'), '| Contact used for the work (person, email, phone) | none (no person named);', '| Contact used for the work (person, email, phone) | Jane Testperson, owner;');
  r = run(d);
  check('mutant: a name in a new folder\'s contact row fails', r.status === 1 && /paragon\/profile\.md: the "Contact used for the work/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  edit(d, join('paragon', 'facts.md'), '| Registered agent | an individual (the name', '| Registered agent | Jane Testperson (the name');
  r = run(d);
  check('mutant: a name in a new folder\'s person-type facts row fails', r.status === 1 && /paragon\/facts\.md: the row "Registered agent" names a kind of person/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  edit(d, 'README.md', '| paragon | Paragon Alternative Capital ("PAC Funding"), Sacramento CA |', '| paragon | Paragon Alternative Capital (Jane Testperson), Sacramento CA |');
  r = run(d);
  check('mutant: a person in a new folder\'s README row fails', r.status === 1 && /README\.md: the paragon row names a person in parentheses/.test(r.out), r.out);

  d = fresh(); dirs.push(d);
  edit(d, 'legacy-people.json', '"folders": ["elev8", "rainmaker", "vtv", "eli"]', '"folders": ["rainmaker", "vtv", "eli"]');
  r = run(d);
  check('mutant: a legacy folder taken off the list fails on its named contact', r.status === 1 && /elev8\/profile\.md: the "Contact used for the work/.test(r.out), r.out);
  check('the legacy folders pass with their names (the real records run above)', /^OK: \d+ client record/m.test(run(fresh()).out));

  // profile passes (owner 2026-11-11)
  d = fresh(); dirs.push(d);
  edit(d, join('vtv', 'status.md'), '## Profile passes', '## Profile notes');
  r = run(d);
  check('mutant: a status file without its profile passes fails', r.status === 1 && /vtv\/status\.md: no "## Profile passes" section/.test(r.out), r.out);
  d = fresh(); dirs.push(d);
  edit(d, join('paragon', 'status.md'), '| 2026-11-11 | RESUME |', '| 2026-11-11 | second |');
  r = run(d);
  check('mutant: a profile pass without its mode fails', r.status === 1 && /paragon\/status\.md: a profile pass without its mode/.test(r.out), r.out);
} finally {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
}

// The department's other tested tools: tools/client-infra (provision, work order 35; onboard, work order 36; offboard, work order 37). Their tests and mutants
// run here so CI's "Client record tests" step covers them (ci.yml is not this department's file).
for (const f of ['test/run.mjs', 'test/mutate.mjs', 'test/onboard-run.mjs', 'test/onboard-mutate.mjs', 'test/offboard-run.mjs', 'test/offboard-mutate.mjs', 'test/psql-env.mjs']) {
  const p = join(REAL, '..', 'tools', 'client-infra', f);
  const r = spawnSync(process.execPath, [p], { encoding: 'utf8', timeout: 300000 });
  const last = (r.stdout || '').trim().split('\n').pop();
  check(`tools/client-infra/${f}: ${last}`, r.status === 0, (r.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).join(' | ') + (r.stderr || ''));
}
console.log(`${failed ? 'FAIL' : 'PASS'} clients tests: ${total - failed} of ${total}`);
process.exit(failed ? 1 : 0);
