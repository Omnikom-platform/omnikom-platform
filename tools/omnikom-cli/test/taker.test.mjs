// Tests for tools/omnikom-cli/taker.mjs, on a tmp git repository and a made-up take; no database, no keys.
//   node --test tools/omnikom-cli/test/taker.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { holdOne, loop, moveLane, runLeft, takeArgs, treeOf } from '../taker.mjs';

const TAKER = fileURLToPath(new URL('../taker.mjs', import.meta.url));
const git = (dir, ...a) => { const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', windowsHide: true, timeout: 60000 }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
// a repository with a remote "backup-gh", a branch "night" one commit ahead, and the taker's lane at master
function world(t) {
  const root = mkdtempSync(join(tmpdir(), 'taker-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const far = join(root, 'far'), repo = join(root, 'repo'), lane = join(root, 'lane'), setting = join(root, 'tree.txt');
  mkdirSync(far); git(far, 'init', '-q', '-b', 'master');
  const save = (dir, text) => { writeFileSync(join(dir, 'engine.txt'), text); writeFileSync(join(dir, '.gitignore'), 'site-checks/\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', text); return git(dir, 'rev-parse', 'HEAD'); };
  save(far, 'm1'); git(root, 'clone', '-q', '-o', 'backup-gh', far, repo);
  git(repo, 'worktree', 'add', '-q', '--detach', lane, 'backup-gh/master');
  git(repo, 'checkout', '-q', '-b', 'night'); save(repo, 'n1');
  const engine = () => readFileSync(join(lane, 'engine.txt'), 'utf8');
  return { far, repo, lane, setting, save, engine };
}
const quiet = { pause: async () => {}, envs: ['k.env'] };

test('the setting names the tree; absent or empty is master', t => {
  const w = world(t);
  assert.equal(treeOf(w.setting), 'backup-gh/master'); writeFileSync(w.setting, '\n'); assert.equal(treeOf(w.setting), 'backup-gh/master');
  writeFileSync(w.setting, 'night\r\n'); assert.equal(treeOf(w.setting), 'night');
});

test('each round takes from the newest commit of the tree, and the run folder stays when the lane moves', async t => {
  const w = world(t), seen = []; writeFileSync(w.setting, 'night');
  const take = async () => {
    seen.push(w.engine());
    if (seen.length === 1) { mkdirSync(join(w.lane, 'site-checks')); writeFileSync(join(w.lane, 'site-checks', 'run.json'), 'kept'); w.save(w.repo, 'n2'); assert.equal(w.engine(), 'n1', 'the lane moved during a run'); }
    if (seen.length === 2) { rmSync(w.setting); w.save(w.far, 'm2'); }
    return 0;
  };
  await loop({ ...quiet, lane: w.lane, setting: w.setting, rounds: 3, take, say() {} });
  assert.deepEqual(seen, ['n1', 'n2', 'm2']);
  assert.equal(readFileSync(join(w.lane, 'site-checks', 'run.json'), 'utf8'), 'kept');
});

test('a tree that is not known takes no run, says so, and the loop goes on', async t => {
  const w = world(t), said = []; let took = 0; writeFileSync(w.setting, 'gone');
  await loop({ ...quiet, lane: w.lane, setting: w.setting, rounds: 2, take: async () => { took++; return 0; }, pause: async () => { writeFileSync(w.setting, 'night'); }, say: l => said.push(l) });
  assert.equal(took, 1); assert.match(said[0], /no run taken: the tree gone is not known here/); assert.match(said[1], /taking from night [0-9a-f]{8}/);
});

test('a failed take is said and the next round still comes', async t => {
  const w = world(t), said = []; let took = 0;
  await loop({ ...quiet, lane: w.lane, setting: w.setting, rounds: 2, take: async () => { took++; return 1; }, say: l => said.push(l) });
  assert.equal(took, 2); assert.ok(said.some(l => /seo take ended with 1/.test(l)));
});

test('an edited lane is never overwritten: no run, with the reason', t => {
  const w = world(t); writeFileSync(join(w.lane, 'engine.txt'), 'by hand');
  const m = moveLane(w.lane, 'night'); assert.equal(m.ok, false); assert.match(m.note, /could not move to night/); assert.equal(w.engine(), 'by hand');
});

test('a run left by a cut taker is waited for; a mark of a dead or an old run is not', async t => {
  const w = world(t), mark = w.setting + '.run'; let took = 0; const take = async () => { took++; return 0; };
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); t.after(() => child.kill());
  writeFileSync(mark, JSON.stringify({ pid: child.pid, at: Date.now() }));
  await loop({ ...quiet, lane: w.lane, setting: w.setting, rounds: 1, take, say() {} }); assert.equal(took, 0); assert.ok(existsSync(mark));
  assert.equal(runLeft(mark, Date.now() + 8 * 3600000), false);
  const gone = new Promise(r => child.once('exit', r)); child.kill(); await gone;
  await loop({ ...quiet, lane: w.lane, setting: w.setting, rounds: 1, take, say() {} }); assert.equal(took, 1); assert.ok(!existsSync(mark));
});

test('take is called once for staging, through every key file, from the lane', () => {
  const a = takeArgs('L', ['a.env', 'b.env']).map(x => x.replaceAll('\\', '/'));
  assert.deepEqual(a.slice(-5), ['seo', 'take', '--once', '--target', 'staging']);
  assert.equal(a.filter(x => x === 'L/tools/with-env.mjs').length, 2); assert.ok(a.includes('L/tools/omnikom-cli/omnikom.mjs'));
});

test('a second taker stops with exit 3 while one is at work', async t => {
  const w = world(t), name = 'taker-test-' + process.pid, env = join(w.repo, 'k.env'); writeFileSync(env, '');
  const held = await holdOne(name); t.after(() => held.close());
  const r = await new Promise(done => { let err = ''; const c = spawn(process.execPath, [TAKER, '--lane', w.lane, '--tree', w.setting, '--env', env, '--rounds', '1'], { env: { ...process.env, OMNIKOM_TAKER_NAME: name } }); c.stderr.on('data', d => { err += d; }); c.on('exit', code => done({ code, err })); });
  assert.equal(r.code, 3); assert.match(r.err, /another taker is at work/);
});
