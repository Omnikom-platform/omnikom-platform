// test-keep-pages.mjs -- PAGE-KEEP: keep each Google page in its own folder, off by default (collector/src/keep-pages.mjs).
// Offline: stub reads, invented pages, a temp keep folder; no network, no browser, no real collect. K1-K5 were seen red on a no-op stub.
// Mutants (--mutants) patch a copy of collector/src and the named case must go red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, '..');
const ROOT = process.env.KEEP_PAGES_ROOT || SKILL;
const SRC = path.join(ROOT, 'collector', 'src');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-pages-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });
const kp = await import(pathToFileURL(path.join(SRC, 'keep-pages.mjs')).href);
const REPO = path.resolve(here, '..', '..', '..');
const PAGE = '<html><title>invented page</title></html>';
const fresh = () => fs.mkdtempSync(path.join(TMP, 'k'));
const listAll = (d) => fs.readdirSync(d, { recursive: true }).map(String).sort();
let reads = 0;
// a stub job reader that behaves like the reader's parse(): it writes the page into the job's dump folder
const stub = (over = {}) => async (job) => { reads++; if (over.throws) throw new Error('read failed'); if (job.keepDir && !over.wall) kp.writeKept(job.keepDir, 'google-serp-us.html', PAGE + job.s.query); return over.wall ? { type: 'serp', result: 'BLOCK', wall: 'robot', wallText: 'invented wall text', query: job.s.query } : { type: 'serp', result: 'PASS' }; };
const jobsOf = (n) => Array.from({ length: n }, (_, i) => ({ type: 'serp', keepIndex: i, egress: 'us' + (i % 2), s: { query: 'Plumber in Town ' + i } }));

test('1 two reads give two files in two folders', async () => {
  const keep = fresh(), job = kp.keepingJob(stub(), kp.keepRootFrom({ keepPagesDir: keep, env: {}, repoRoot: REPO }));
  for (const j of jobsOf(2)) await job(j);
  const files = listAll(keep).filter((f) => f.endsWith('google-serp-us.html'));
  assert.equal(files.length, 2, listAll(keep).join(' '));
  assert.notEqual(path.dirname(files[0]), path.dirname(files[1]));
  assert.match(files[0], /^serp-0-plumber-in-town-0-us0[\\/]/);
});
test('2 the switch off makes no folder', async () => {
  const keep = path.join(fresh(), 'never'), n = reads;
  assert.equal(kp.keepRootFrom({ keepPagesDir: null, env: { OMNIFRAME_KEEP_PAGES: '' }, repoRoot: REPO }), null);
  const root = kp.keepRootFrom({ keepPagesDir: null, env: {}, repoRoot: REPO });
  const job = kp.keepingJob(stub(), root);
  await job(jobsOf(1)[0]);
  assert.equal(reads, n + 1);
  assert.equal(fs.existsSync(keep), false);
  assert.equal(root, null);
  const on = kp.keepRootFrom({ keepPagesDir: null, env: { OMNIFRAME_KEEP_PAGES: keep }, repoRoot: REPO });
  assert.equal(on, path.resolve(keep));
});
test('3 a held wall writes wall.json and no page file, with one read', async () => {
  const keep = fresh(), job = kp.keepingJob(stub({ wall: true }), kp.keepRootFrom({ keepPagesDir: keep, env: {}, repoRoot: REPO })), n = reads;
  await job(jobsOf(1)[0]);
  assert.equal(reads, n + 1);
  const files = listAll(keep), w = files.find((f) => f.endsWith('wall.json'));
  assert.ok(w, files.join(' '));
  const o = JSON.parse(fs.readFileSync(path.join(keep, w), 'utf8'));
  assert.deepEqual([o.wallKind, o.wallText, o.exit, typeof o.url], ['robot', 'invented wall text', 'us0', 'string']);
  assert.equal(files.filter((f) => f.endsWith('.html')).length, 0);
});
test('4 a keep folder inside the repo is refused', () => {
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: path.join(REPO, 'captures', 'x'), env: {}, repoRoot: REPO }), /repo/);
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: null, env: { OMNIFRAME_KEEP_PAGES: REPO }, repoRoot: REPO }), /repo/);
  assert.ok(kp.keepRootFrom({ keepPagesDir: fresh(), env: {}, repoRoot: REPO }));
  // a relative path is read from the working folder; the env path and the option get the same check
  const rel = path.relative(process.cwd(), path.join(REPO, 'captures', 'x'));
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: rel, env: {}, repoRoot: REPO }), /repo/);
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: null, env: { OMNIFRAME_KEEP_PAGES: rel }, repoRoot: REPO }), /repo/);
  // Windows paths ignore letter case: the repo root in other case is still the repo
  if (process.platform === 'win32') assert.throws(() => kp.keepRootFrom({ keepPagesDir: path.join(REPO.toUpperCase(), 'captures'), env: {}, repoRoot: REPO }), /repo/);
  // a junction (a symlink off Windows) that points into the repo is still the repo, for a folder not made yet as well
  const link = path.join(fresh(), 'repo-link');
  fs.symlinkSync(REPO, link, 'junction');
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: path.join(link, 'captures', 'not-made-yet'), env: {}, repoRoot: REPO }), /repo/);
  assert.throws(() => kp.keepRootFrom({ keepPagesDir: null, env: { OMNIFRAME_KEEP_PAGES: link }, repoRoot: REPO }), /repo/);
});
test('5 a run that ends early leaves finished folders whole and writes nothing outside the keep folder', async () => {
  const base = fresh(), keep = path.join(base, 'keep'), root = kp.keepRootFrom({ keepPagesDir: keep, env: {}, repoRoot: REPO });
  await kp.keepingJob(stub(), root)(jobsOf(1)[0]);
  await assert.rejects(kp.keepingJob(stub({ throws: true }), root)(jobsOf(2)[1]), /read failed/);
  await kp.keepingJob(stub({ wall: true }), root)(jobsOf(3)[2]);
  assert.deepEqual(fs.readdirSync(base), ['keep']);
  const all = listAll(keep);
  assert.equal(all.filter((f) => /\.tmp|\.part/.test(f)).length, 0, all.join(' '));
  assert.equal(fs.readFileSync(path.join(keep, all.find((f) => f.endsWith('.html'))), 'utf8'), PAGE + 'Plumber in Town 0');
  JSON.parse(fs.readFileSync(path.join(keep, all.find((f) => f.endsWith('wall.json'))), 'utf8'));
});
test('6 collect, sources and the reader hand the folder through', async () => {
  const t = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
  assert.match(t('collect.mjs'), /keepingJob\(src\.browserJob/);
  // sources: behaviour through its read seam (imported here, not at the top: a mutant copy holds collector/src only)
  const { serpViaUsBrowser } = await import(pathToFileURL(path.join(SKILL, 'collector', 'src', 'sources.mjs')).href);
  const seen = [];
  await serpViaUsBrowser({ type: 'serp', egress: 'us', keepDir: path.join(TMP, 'job-dir'), s: { query: 'q', city: 'c' } }, async (o) => { seen.push(o); return { robot: true }; });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].dumpDir, path.join(TMP, 'job-dir'));
  assert.match(t('us-browser-reader.mjs'), /writeKept\(dumpDir, 'google-serp-us\.html'/);
});
test('7 a write that fails leaves no temp file in the job folder', () => {
  const dir = fresh();
  fs.mkdirSync(path.join(dir, 'google-serp-us.html'));   // the rename target is a folder, so the rename throws
  assert.throws(() => kp.writeKept(dir, 'google-serp-us.html', PAGE));
  assert.deepEqual(fs.readdirSync(dir), ['google-serp-us.html']);
});

const MUTANTS = [
  [1, 'one fixed folder for every read', 'collector/src/keep-pages.mjs', "return path.join(root, 'serp-' + job.keepIndex + '-' + slug(job.s && job.s.query) + '-' + (job.egress || 'x'));", "return path.join(root, 'serp-0');"],
  [2, 'the switch is ignored when off', 'collector/src/keep-pages.mjs', 'if (!dir) return null;', "if (!dir) dir = path.join(os.tmpdir(), 'keep-pages-default');"],
  [3, 'wall.json is skipped', 'collector/src/keep-pages.mjs', "writeKept(dir, 'wall.json'", "void (dir, 'wall.json'"],
  [4, 'a junction into the repo passes', 'collector/src/keep-pages.mjs', 'inside(root, dir) || inside(realOf(root), realOf(dir))', 'inside(root, dir)'],
  [7, 'a failed write leaves its temp file', 'collector/src/keep-pages.mjs', 'fs.rmSync(tmp, { force: true }); throw e;', 'throw e;'],
];
function runMutants() {
  let caught = 0;
  const at = process.argv.indexOf('--only'), list = at > 0 ? MUTANTS.filter((m) => m[1] === process.argv[at + 1]) : MUTANTS;
  for (const [n, name, file, from, to] of list) {
    const root = path.join(TMP, 'm' + n);
    fs.cpSync(path.join(SKILL, 'collector', 'src'), path.join(root, 'collector', 'src'), { recursive: true });
    const f = path.join(root, file), src = fs.readFileSync(f, 'utf8');
    if (src.split(from).length !== 2) { console.log('FAIL mutant "' + name + '": the patch target is not there exactly once in ' + file); continue; }
    fs.writeFileSync(f, src.replace(from, () => to));
    const env = { ...process.env, KEEP_PAGES_ROOT: root }; delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test-reporter=tap', '--test-name-pattern=^' + n + ' ', fileURLToPath(import.meta.url)], { env, encoding: 'utf8', timeout: 120000 });
    const red = r.status !== 0 && new RegExp('^not ok \\d+ - ' + n + ' ', 'm').test(r.stdout || '');
    if (red) caught++;
    console.log((red ? 'PASS' : 'FAIL') + ' mutant "' + name + '" turns case ' + n + (red ? ' red' : ' : NOT RED'));
  }
  console.log('mutants: ' + caught + '/' + list.length + ' red for the named case');
  process.exitCode = list.length && caught === list.length ? 0 : 1;
}
function targetsOnly() {
  let missing = 0;
  for (const [, name, file, from] of MUTANTS) {
    let src = ''; try { src = fs.readFileSync(path.join(SKILL, file), 'utf8'); } catch { /* counted as 0 times */ }
    const n = src.split(from).length - 1;
    if (n !== 1) { missing++; console.log('MUTANT TARGET MISSING: ' + name + ' (' + path.basename(process.argv[1]) + '): ' + file + ' found ' + n + ' times'); }
  }
  console.log('TARGETS-ONLY ' + path.basename(process.argv[1]) + ': ' + MUTANTS.length + ' mutants, ' + missing + ' missing');
  process.exitCode = missing ? 1 : 0;
}
if (process.argv.includes('--targets-only')) targetsOnly(); else if (process.argv.includes('--mutants')) runMutants();
