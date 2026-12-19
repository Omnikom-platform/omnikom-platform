// Test of tools/clients/records-out.mjs on temp folders only (fake repo, fake workspace, fake map). Run: node tools/clients/test/records-out.mjs [--mutants]
// RECORDS_OUT_SCRIPT overrides the script path. Mutant rows (own table, run with --mutants): a sha mismatch still reports equal; an existing target is overwritten.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REAL = process.env.RECORDS_OUT_SCRIPT || join(dirname(fileURLToPath(import.meta.url)), '..', 'records-out.mjs');
const RUNS = 'skills/programmatic-enterprise-web-performance/runs/';
const root = mkdtempSync(join(tmpdir(), 'records-out-'));
let failed = 0, n = 0;
const ok = (cond, name) => { n++; if (!cond) { failed++; console.log('FAIL ' + name); } else console.log('ok   ' + name); };
const sh = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 60000 });
const put = (base, rel, text) => { const p = join(base, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);

function fixture(tag) {
  const base = join(root, tag), repo = join(base, 'repo'), ws = join(base, 'ws');
  mkdirSync(ws, { recursive: true });
  const files = { 'clients/alpha-co/profile.md': 'a1', 'clients/alpha-co/sub/x.md': 'a2', 'clients/beta-co/profile.md': 'b1', 'clients/legacy-people.json': '{}',
    'clients/README.md': 'kept', 'clients/check.mjs': 'kept', 'clients/TEMPLATE/t.md': 'kept', [RUNS + 'r1.log']: 'run1', [RUNS + 'r2.log']: 'run2',
    'archive/d1/a.md': 'arch1', 'archive/d1/deep/c.md': 'arch2', 'docs/other.md': 'other' };
  for (const [k, v] of Object.entries(files)) put(repo, k, v);
  sh('git', ['init', '-q'], repo); sh('git', ['add', '-A'], repo);
  const map = join(base, 'map.tsv');
  writeFileSync(map, ['clients/alpha-co\tAlphaF', 'clients/beta-co\tBetaF', 'clients/legacy-people.json\t@shared', RUNS + 'r1.log\tAlphaF', RUNS + 'r2.log\t@shared'].join('\n') + '\n');
  return { base, repo, ws, map };
}
const run = (script, f, extra = [], env = {}) => spawnSync(process.execPath, [script, f.repo, f.ws, '--map', f.map, ...extra], { encoding: 'utf8', timeout: 120000, env: { ...process.env, RECORDS_OUT_DATE: '2026-12-07', ...env } });
const T = {
  'dry run prints counts and sha256 only and copies nothing': (script) => {
    const f = fixture('dry'), r = run(script, f, ['--dry-run']);
    ok(r.status === 0 && /dry run: 8 files, sha256 of the list [0-9a-f]{64}/.test(r.stdout) && !/alpha|beta|profile/i.test(r.stdout), 'dry run exit 0, counts and sha only');
    ok(walk(f.ws).length === 0, 'dry run copies nothing');
  },
  'real run copies each file to its place, sha equal': (script) => {
    const f = fixture('real'), proof = join(f.base, 'proof.txt'), r = run(script, f, ['--proof', proof]);
    ok(r.status === 0 && r.stdout.trim() === 'RECORDS-OUT: copied 8 files, sha equal 8 of 8', 'real run exit 0 and the sha line');
    const cmp = (src, dst) => existsSync(dst) && sha(src) === sha(dst);
    ok(cmp(join(f.repo, 'clients/alpha-co/profile.md'), join(f.ws, 'clients/AlphaF/record/alpha-co/profile.md')), 'record file to <client folder>/record/<slug>');
    ok(cmp(join(f.repo, 'clients/alpha-co/sub/x.md'), join(f.ws, 'clients/AlphaF/record/alpha-co/sub/x.md')), 'nested record file kept its path');
    ok(cmp(join(f.repo, 'clients/beta-co/profile.md'), join(f.ws, 'clients/BetaF/record/beta-co/profile.md')), 'second client to its folder');
    ok(cmp(join(f.repo, RUNS + 'r1.log'), join(f.ws, 'clients/AlphaF/from-code-main/runs/r1.log')), 'runs file to from-code-main/runs');
    ok(cmp(join(f.repo, RUNS + 'r2.log'), join(f.ws, 'clients/from-code-main-shared/r2.log')), 'shared runs file to from-code-main-shared');
    ok(cmp(join(f.repo, 'clients/legacy-people.json'), join(f.ws, 'clients/from-code-main-shared/legacy-people.json')), 'shared record file to from-code-main-shared');
    ok(cmp(join(f.repo, 'archive/d1/deep/c.md'), join(f.ws, 'archive/from-code-main-2026-12-07/d1/deep/c.md')), 'archive whole to archive/from-code-main-<date>');
    ok(!existsSync(join(f.ws, 'clients/AlphaF/record/README.md')) && walk(f.ws).length === 8, 'kept files and other paths are not copied');
    ok(existsSync(proof) && readFileSync(proof, 'utf8').trim().split('\n').length === 8, 'proof file has 8 lines');
    ok(sh('git', ['ls-files'], f.repo).stdout.split('\n').filter(Boolean).length === 12, 'nothing removed from git');
  },
  'a sha mismatch exits 1 and says so': (script) => {
    const f = fixture('flip'), r = run(script, f, [], { RECORDS_OUT_FAULT: 'flip' });
    ok(r.status === 1 && /sha differs on 8 of 8/.test(r.stdout) && !/sha equal/.test(r.stdout), 'mismatch: exit 1, no "sha equal"');
  },
  'an existing target exits 1 and writes nothing, no overwrite': (script) => {
    const f = fixture('exist'); put(f.ws, 'clients/BetaF/record/beta-co/profile.md', 'OLD');
    const r = run(script, f);
    ok(r.status === 1 && /1 targets exist/.test(r.stdout), 'existing target: exit 1');
    ok(readFileSync(join(f.ws, 'clients/BetaF/record/beta-co/profile.md'), 'utf8') === 'OLD', 'existing target not overwritten');
    ok(walk(f.ws).length === 1, 'nothing else written');
  },
  'an unmapped file exits 1 and writes nothing': (script) => {
    const f = fixture('unmapped'); put(f.repo, 'clients/gamma-co/profile.md', 'g'); sh('git', ['add', '-A'], f.repo);
    const r = run(script, f);
    ok(r.status === 1 && /1 files have no map row/.test(r.stdout) && !/gamma/.test(r.stdout), 'unmapped: exit 1, no name printed');
    ok(walk(f.ws).length === 0, 'unmapped: nothing written');
  },
};
function all(script) { for (const [name, fn] of Object.entries(T)) { console.log('# ' + name); try { fn(script); } catch (e) { ok(false, name + ' threw ' + String(e.message).slice(0, 80)); } } }
all(REAL);
if (process.argv.includes('--mutants')) {
  const src = readFileSync(REAL, 'utf8');
  const MUTANTS = [
    { name: 'a sha mismatch still reports equal', edits: [['const equal = jobs.filter((j) => sha(j.target) === j.sha).length;', 'const equal = jobs.length;']], case: 'a sha mismatch exits 1 and says so' },
    { name: 'an existing target is overwritten', edits: [['if (taken) fail(', 'if (false) fail('], ['{ errorOnExist: true, force: false }', '{ force: true }']], case: 'an existing target exits 1 and writes nothing, no overwrite' },
  ];
  for (const m of MUTANTS) {
    let s = src;
    for (const [from, to] of m.edits) { ok(s.split(from).length === 2, 'mutant "' + m.name + '": from string occurs once'); s = s.replace(from, () => to); }
    const p = join(root, 'mutant.mjs'); writeFileSync(p, s);
    const before = failed; console.log('# mutant: ' + m.name);
    try { T[m.case](p); } catch { failed++; }
    const killed = failed > before; failed = before; n++;
    console.log(killed ? 'ok   mutant killed: ' + m.name : 'FAIL mutant survived: ' + m.name); if (!killed) failed++;
  }
}
console.log(failed ? 'RECORDS-OUT TEST: ' + failed + ' FAILED of ' + n : 'RECORDS-OUT TEST: all ' + n + ' passed');
process.exit(failed ? 1 : 0);
