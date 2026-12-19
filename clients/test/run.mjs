// Tests for clients/check.mjs on a COPY of its own fixture tree clients/test/fixture/ in a temp folder (CLIENTS_DIR); no real client record is read.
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
const FIX = join(HERE, 'fixture');
const fresh = () => { const d = mkdtempSync(join(tmpdir(), 'omnikom-clients-')); cpSync(FIX, d, { recursive: true }); return d; };
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 30000, windowsHide: true });
const edit = (dir, file, from, to) => { const p = join(dir, file); const t = readFileSync(p, 'utf8'); if (!t.includes(from)) throw new Error(`${file}: text not found: ${from.slice(0, 60)}`); writeFileSync(p, t.split(from).join(to), 'utf8'); };

const dirs = [];
const mk = () => { const d = fresh(); dirs.push(d); return d; };
const FILES5 = ['profile.md', 'decisions.md', 'sites.md', 'facts.md', 'status.md'];
try {
  let d = mk();
  let r = run(d);
  check('the fixture records pass', r.status === 0 && /^OK: 2 client record/.test(r.out), r.out);

  d = mk();
  unlinkSync(join(d, 'alder-quill', 'sites.md'));
  r = run(d);
  check('mutant: a missing record file fails', r.status === 1 && /alder-quill: missing sites\.md/.test(r.out), r.out);

  d = mk();
  mkdirSync(join(d, 'ghost'));
  for (const f of FILES5) writeFileSync(join(d, 'ghost', f), '| Fact | Value | Source | Verified on |\n|---|---|---|---|\n| x | y | z | w |\n');
  r = run(d);
  check('mutant: a client folder not listed in README fails', r.status === 1 && /ghost: not listed in README\.md/.test(r.out), r.out);

  d = mk();
  edit(d, 'README.md', '| alder-quill | Alder Quill Studio', '| alder-quill | Alder Quill Studio (x) | design studio |  |\n| zzz-unused | Alder Quill Studio');
  r = run(d);
  check('mutant: an empty README status line fails', r.status === 1 && /alder-quill: README\.md row has an empty status line/.test(r.out), r.out);

  d = mk();
  edit(d, join('alder-quill', 'facts.md'), '| Business name | Alder Quill Studio | `profile.md` |', '| Business name | Alder Quill Studio |  |');
  r = run(d);
  check('mutant: a facts row without a source fails', r.status === 1 && /alder-quill: facts\.md ledger row 1 .* has no source/.test(r.out), r.out);

  // REC1 (was OMNIKOM-IO-PROFILE, M392; now on the invented alder-quill record): a complete record passes the check; one facts source blanked goes red
  d = mk();
  r = run(d);
  check('REC1: the fixture alder-quill record is complete and passes the check', existsSync(join(FIX, 'alder-quill', 'facts.md')) && r.status === 0 && /alder-quill/.test(r.out), r.out);
  const ff = join(d, 'alder-quill', 'facts.md');
  if (existsSync(ff)) {
    const t = readFileSync(ff, 'utf8').split('\n').map((l) => { if (!/^\|\s*F-AREA/.test(l)) return l; const c = l.split('|'); c[3] = ' '; return c.join('|'); }).join('\n');
    writeFileSync(ff, t, 'utf8');
  }
  r = run(d);
  check('REC1b: mutant: the alder-quill F-AREA row without a source fails', existsSync(ff) && r.status === 1 && /alder-quill: facts\.md ledger row \d+ .* has no source/.test(r.out), r.out);

  // REC2 (was review, head 2026-12-03 15:11): F-GBP states what one Maps search returned, never "not found" as if no profile exists
  const gbp = existsSync(ff) ? (readFileSync(join(FIX, 'alder-quill', 'facts.md'), 'utf8').split('\n').find((l) => /^\|\s*F-GBP/.test(l)) ?? '') : '';
  check('REC2: the alder-quill F-GBP row records the search result ("returned ...; no Alder Quill profile seen"), not "not found"', /one Maps search on 2026-12-03 for "Alder Quill" returned [^;]+; no Alder Quill profile seen/.test(gbp) && !/not found/i.test(gbp), gbp.slice(0, 200));

  d = mk();
  edit(d, join('alder-quill', 'status.md'), '**One line:** invented', '**One line:** invented —');
  r = run(d);
  check('mutant: an em dash fails', r.status === 1 && /status\.md: contains an em dash/.test(r.out), r.out);

  // private individuals (head of operations ruling 2026-11-11): the ignore rule, and a listed name leaking into a record file
  d = mk();
  writeFileSync(join(d, '.gitignore'), '# the rule removed\n');
  r = run(d);
  check('mutant: clients/.gitignore without */private/ fails', r.status === 1 && /\.gitignore: must hold the line \*\/private\//.test(r.out), r.out);

  d = mk();
  mkdirSync(join(d, 'alder-quill', 'private'), { recursive: true });
  writeFileSync(join(d, 'alder-quill', 'private', 'people.md'), '# test\n\n## Names\n- Testperson Zyx\n\n## Facts\n| Person | Role |\n|---|---|\n| Testperson Zyx | test |\n');
  r = run(d);
  check('a name kept only in private/people.md passes', r.status === 0, r.out);
  edit(d, join('alder-quill', 'sites.md'), '# Alder Quill Studio: sites', '# Alder Quill Studio: sites (testperson zyx)');
  r = run(d);
  check('mutant: a private name in a record file fails (any case)', r.status === 1 && /alder-quill[\\/]sites\.md: names a person listed in alder-quill\/private\/people\.md/.test(r.out), r.out);

  // people rows outside the dated legacy list (head of operations ruling 2026-11-11 02:11)
  d = mk();
  edit(d, join('harbor-pine', 'profile.md'), '| Contact used for the work (person, email, phone) | none (no person named);', '| Contact used for the work (person, email, phone) | Jane Testperson, owner;');
  r = run(d);
  check('mutant: a name in a new folder\'s contact row fails', r.status === 1 && /harbor-pine\/profile\.md: the "Contact used for the work/.test(r.out), r.out);

  d = mk();
  edit(d, join('harbor-pine', 'facts.md'), '| Registered agent | an individual (the name', '| Registered agent | Jane Testperson (the name');
  r = run(d);
  check('mutant: a name in a new folder\'s person-type facts row fails', r.status === 1 && /harbor-pine\/facts\.md: the row "Registered agent" names a kind of person/.test(r.out), r.out);

  d = mk();
  edit(d, 'README.md', '| harbor-pine | Harbor and Pine Supply ("H and P"), Reno NV |', '| harbor-pine | Harbor and Pine Supply (Jane Testperson), Reno NV |');
  r = run(d);
  check('mutant: a person in a new folder\'s README row fails', r.status === 1 && /README\.md: the harbor-pine row names a person in parentheses/.test(r.out), r.out);

  d = mk();
  edit(d, 'legacy-people.json', '"folders": ["alder-quill"]', '"folders": []');
  r = run(d);
  check('mutant: a legacy folder taken off the list fails on its named contact', r.status === 1 && /alder-quill\/profile\.md: the "Contact used for the work/.test(r.out), r.out);
  check('the legacy folder passes with its name (the fixture run above)', /^OK: 2 client record/m.test(run(mk()).out));

  // profile passes (owner 2026-11-11)
  d = mk();
  edit(d, join('alder-quill', 'status.md'), '## Profile passes', '## Profile notes');
  r = run(d);
  check('mutant: a status file without its profile passes fails', r.status === 1 && /alder-quill\/status\.md: no "## Profile passes" section/.test(r.out), r.out);
  d = mk();
  edit(d, join('harbor-pine', 'status.md'), '| 2026-12-01 | RESUME |', '| 2026-12-01 | second |');
  r = run(d);
  check('mutant: a profile pass without its mode fails', r.status === 1 && /harbor-pine\/status\.md: a profile pass without its mode/.test(r.out), r.out);

  // CLIENT-RECORDS-OUT: client records live in <workspace>/clients/<client folder>/record/, never in this repository
  const emptyTree = () => {
    const e = mk();
    for (const n of ['alder-quill', 'harbor-pine']) rmSync(join(e, n), { recursive: true, force: true });
    writeFileSync(join(e, 'README.md'), '# Clients\n\n## Clients\n| Slug | Client | Industry | Status |\n|---|---|---|---|\n');
    mkdirSync(join(e, 'test'), { recursive: true });
    writeFileSync(join(e, 'test', 'x.md'), 'x\n');
    return e;
  };
  d = emptyTree();
  r = run(d);
  check('an empty clients/ (README with no rows, TEMPLATE, test, .gitignore) passes', r.status === 0 && /^OK: 0 client record\(s\)\s*$/m.test(r.out), r.out);

  const repoWith = (rel, base = emptyTree) => {
    const repo = mkdtempSync(join(tmpdir(), 'omnikom-clients-git-')); dirs.push(repo);
    const c = join(repo, 'clients');
    cpSync(base(), c, { recursive: true });
    mkdirSync(join(c, ...rel.slice(0, -1)), { recursive: true });
    writeFileSync(join(c, ...rel), 'x\n');
    git(repo, 'init', '-q'); git(repo, 'add', '-A');
    return c;
  };
  const tracked = repoWith(['alder-quill', 'profile.md'], mk);
  r = run(tracked);
  check('a tracked file under clients/<any folder but TEMPLATE, test> fails', r.status === 1 && /^FAIL clients\/alder-quill\/profile\.md: a tracked client record/m.test(r.out), r.out);
  const okTree = repoWith(['test', 'y.md']);
  r = run(okTree);
  check('tracked files under TEMPLATE and test only pass', r.status === 0 && /^OK: 0 client record/m.test(r.out), r.out);

  // mutant: the same tracked tree with the tracked-folder rule switched off passes (so the case above can go red)
  const src = readFileSync(CHECK, 'utf8'); const from = '!ALLOWED_TOP.has(top)';
  const mutable = src.split(from).length === 2;
  const mcheck = join(dirname(tracked), 'check-mutant.mjs');
  writeFileSync(mcheck, mutable ? src.split(from).join('false && ' + from) : src, 'utf8');
  const mr = spawnSync(process.execPath, [mcheck], { encoding: 'utf8', timeout: 60000, env: { ...process.env, CLIENTS_DIR: tracked } });
  check('mutant: a tracked client folder passes when the rule is off', mutable && mr.status === 0, mutable ? (mr.stdout || '') + (mr.stderr || '') : 'mutant text not found once in check.mjs');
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
