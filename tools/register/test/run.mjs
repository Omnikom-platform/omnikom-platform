// Tests for tools/register/check.mjs and page.mjs, on small git trees made in the temp folder.
//   node tools/register/test/run.mjs      exit 0 = every check passed. Lines start with "ok  " or "FAIL ".
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = process.env.OMNIKOM_REGISTER_TOOLS || resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (name, ok, got = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL '}${name}${ok ? '' : ' :: ' + String(got).slice(0, 300)}`); };
const made = [];
const put = (d, rel, text) => { mkdirSync(dirname(join(d, rel)), { recursive: true }); writeFileSync(join(d, rel), text); };
const git = (d, ...a) => { const r = spawnSync('git', ['-C', d, ...a], { encoding: 'utf8', timeout: 60000, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test', GIT_COMMITTER_DATE: '2026-01-02T12:00:00Z' } }); if (r.status !== 0) throw new Error(r.stderr); };

const part = (id, over = {}) => ({ id, name: 'Name of ' + id, aka: ['other-' + id], what: 'Does ' + id + '.', stage: 'gather', owner: 'seo', state: 'runs', verdict: 'keep', why: 'Needed.', run: 'run <x> | y ' + id, code: [], tests: [], reads: [], writes: [], calledBy: [], features: [], ...over });
const good = () => [
  part('one', { code: ['src/one.mjs', 'src/dir/', 'work/map/'], tests: ['test/*.test.mjs'], features: ['AA.1'], reads: [{ what: 'a page', path: 'https://example.test/home/x' }] }),
  part('two', { code: ['lib/**/*.{mjs,json}'], stage: 'build', state: 'broken', verdict: 'merge', mergeInto: 'one' }),
];
const FILES = ['src/one.mjs', 'src/dir/a.txt', 'test/a.test.mjs', 'lib/x.mjs', 'lib/deep/y.json'];
// a committed tree with these parts; edit(parts) changes them, extra = more tracked files
function tree(edit = () => {}, extra = []) {
  const d = mkdtempSync(join(tmpdir(), 'omnikom-register-'));
  made.push(d);
  for (const f of [...FILES, ...extra]) put(d, f, 'x\n');
  put(d, 'work/map/parts.tsv', 'id\tpart\nAA.1\tfirst\n');
  const parts = good();
  edit(parts);
  put(d, 'work/map/register.json', JSON.stringify({ note: 'n', parts }));
  git(d, 'init', '-q');
  git(d, 'add', '-A');
  git(d, 'commit', '-qm', 'tree');
  return d;
}
const node = (script, ...a) => spawnSync(process.execPath, [join(TOOLS, script), ...a], { encoding: 'utf8', timeout: 60000 });
const run = d => node('check.mjs', '--root', d);
// one seeded fault: exit 1, exactly these fault lines
function fault(name, edit, ...want) {
  const r = run(tree(edit));
  const got = r.stdout.split('\n').filter(l => l.startsWith('REGISTER '));
  check(name, r.status === 1 && got.join('\n') === want.join('\n'), r.status + ' ' + r.stdout + r.stderr);
}

try {
  const clean = run(tree());
  check('a clean tree passes: exit 0, no note', clean.status === 0 && clean.stdout === 'register: OK, 2 parts\n', clean.stdout + clean.stderr);
  const loose = run(tree(() => {}, Array.from({ length: 12 }, (_, i) => `loose/f${String(i).padStart(2, '0')}`)));
  check('a file no part holds is a NOTE with a count and the first ten names, exit 0', loose.status === 0 && loose.stdout.startsWith('NOTE: 12 tracked files are in no part, the first ten: loose/f00, ') && loose.stdout.includes('loose/f09') && !loose.stdout.includes('loose/f10'), loose.stdout);

  fault('a listed code path that is not tracked', p => p[0].code.push('src/gone.mjs'), 'REGISTER one: src/gone.mjs is not tracked');
  fault('a listed tests folder that holds nothing', p => p[0].tests.push('nowhere/'), 'REGISTER one: nowhere/ is not tracked');
  fault('a * stays inside one folder', p => p[0].code.push('li*.mjs'), 'REGISTER one: li*.mjs is not tracked');
  fault('a file in two parts', p => p[1].code.push('src/one.mjs'), 'REGISTER two: src/one.mjs is already in the part one');
  fault('a repeated id', p => p.push(part('one')), 'REGISTER one: the id is used twice');
  fault('a badly formed id', p => p.push(part('Bad Id')), 'REGISTER Bad Id: the id is not small letters, digits and hyphens');
  fault('an unknown stage', p => { p[0].stage = 'later'; }, 'REGISTER one: unknown stage "later"');
  fault('an unknown state', p => { p[0].state = 'fine'; }, 'REGISTER one: unknown state "fine"');
  fault('an unknown verdict', p => { p[0].verdict = 'maybe'; }, 'REGISTER one: unknown verdict "maybe"');
  fault('merge without a mergeInto that exists', p => { p[1].mergeInto = 'nine'; }, 'REGISTER two: verdict merge needs a mergeInto that is another part, not "nine"');
  fault('merge into itself', p => { p[1].mergeInto = 'two'; }, 'REGISTER two: verdict merge needs a mergeInto that is another part, not "two"');
  fault('a feature id that is not in parts.tsv', p => p[0].features.push('ZZ.9'), 'REGISTER one: the feature ZZ.9 is not in work/map/parts.tsv');
  fault('a missing text field', p => { delete p[0].why; }, 'REGISTER one: the field why is missing');
  fault('a missing run field', p => { delete p[0].run; }, 'REGISTER one: the field run is missing');
  fault('a missing list field', p => { delete p[0].writes; }, 'REGISTER one: the field writes is missing or not a list');
  const PRIV = f => `REGISTER one: ${f} holds a laptop path or the head of operations' folder (this repository is public)`;
  fault('a drive path with backslashes', p => { p[0].why = 'see C:\\x\\y'; }, PRIV('why'));
  fault('a drive path with slashes, deep in a field', p => { p[0].reads[0].path = 'E:/x'; }, PRIV('reads.0.path'));
  fault('a home folder path', p => { p[0].run = 'node /Users/x/a.mjs'; }, PRIV('run'));
  fault('the head of operations folder', p => { p[0].what = 'in head-of-operations/drafts'; }, PRIV('what'));
  const none = tree();
  rmSync(join(none, 'work/map/register.json'));
  const gone = run(none);
  check('a missing register is a fault', gone.status === 1 && gone.stdout.includes('REGISTER: work/map/register.json cannot be read'), gone.stdout + gone.stderr);

  const d = tree(p => {
    p.push(part('three', { state: 'never-ran', verdict: 'retire', stage: 'kit', run: null }));
  });
  const out = join(d, 'page.md');
  const r = node('page.mjs', '--root', d, '--out', out);
  const text = r.status === 0 && existsSync(out) ? readFileSync(out, 'utf8') : '';
  const rows = text.split('\n').filter(l => l.startsWith('| Name of '));
  check('the page holds every part once', r.status === 0 && rows.map(l => l.split('<br>')[0]).join() === '| Name of one,| Name of two,| Name of three', r.stderr + rows.join());
  check('the page goes by stage in the fixed order', ['## Stage: gather (1)', '## Stage: build (1)', '## Stage: kit (1)'].map(h => text.indexOf(h)).every((v, i, a) => v > 0 && (i === 0 || v > a[i - 1])), text);
  check('the page counts by state and verdict, then lists broken, never ran, merges, retires', text.includes('State: runs 1, by-hand 0, broken 1, never-ran 1, tests-only 0.') && text.includes('Verdict: keep 1, merge 1, retire 1.') && text.includes('## Broken (1)\n\n- Name of two') && text.includes('## Never ran (1)\n\n- Name of three') && text.includes('## Merges (1)\n\n- Name of two into Name of one') && text.includes('## Retires (1)\n\n- Name of three'), text);
  check('a row: small other names, what, state, verdict, how it starts escaped, owner, last change from git', rows[0] === '| Name of one<br><sub>other-one</sub> | Does one. | runs | keep | run &lt;x> \\| y one | seo | 2026-01-02 |', rows[0]);
  check('without --work not a word about work or runs', !/work|proven run/i.test(text), text);
  put(d, 'private.json', JSON.stringify({ parts: [{ id: 'one', work: [{ what: 'fix it', status: 'open' }, { what: 'moving', status: 'running' }, { what: 'old', status: 'done' }, { what: 'left', status: 'dropped' }], lastRun: { what: 'full run', date: '2026-01-01' } }] }));
  const w = node('page.mjs', '--root', d, '--work', join(d, 'private.json'));
  check('--work adds the open and running work and the last proven run', w.status === 0 && w.stdout.includes('| 2026-01-02 | open: fix it; running: moving | 2026-01-01: full run |') && !w.stdout.includes('old') && !w.stdout.includes('left'), w.stdout + w.stderr);
  const bad = node('page.mjs', '--nope', 'x');
  check('an unknown flag is exit 2', bad.status === 2 && node('check.mjs', '--nope').status === 2, bad.stdout);
} finally {
  for (const d of made) rmSync(d, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nregister tests: all passed');
process.exitCode = failed ? 1 : 0;
