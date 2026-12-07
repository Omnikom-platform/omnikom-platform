// Dashboard unit mutants: one fault = one row of unit-mutants.json {name, file, from, to, expect, test}. The runner patches the real
// file in place, runs "vitest run <test>" once, and wants it RED on every expected test name; a green run is a survivor.
// The three walls (head 2026-12-07 22:24): (1) it refuses to start when a row's file is dirty (git status); (2) the restore runs in finally
// (and on exit/SIGINT/SIGTERM); (3) it ends by checking the tree again and exits 1 naming the file.
//   node apps/dashboard/tests/unit-mutants.mjs [--list] [--only <name>] [--shard i/n] [--files <repo path>...] [--targets]
//        [--timeout <s>] [--root <repo>] [--rows <json>] [--runner <script>]
//   exit 0 = every selected row killed (or SKIP: no row for the files); 1 = a survivor, a wrong kill, no verdict, a dirty tree after, a bad target; 2 = usage, or a dirty file at the start
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const die = (code, msg) => { console.log(msg); process.exit(code); };
const argv = process.argv.slice(2);
const opt = {}, files = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (['--list', '--targets'].includes(a)) opt[a.slice(2)] = true;
  else if (['--only', '--shard', '--timeout', '--root', '--rows', '--runner'].includes(a)) { if (i + 1 >= argv.length) die(2, 'usage: ' + a + ' needs a value'); opt[a.slice(2)] = argv[++i]; }
  else if (a === '--files') { while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) files.push(argv[++i].replace(/\\/g, '/')); opt.files = true; }
  else die(2, 'usage: unknown argument ' + a);
}
const root = resolve(opt.root || join(HERE, '..', '..', '..'));
const app = join(root, 'apps', 'dashboard');
let rows;
try { rows = JSON.parse(readFileSync(opt.rows || join(HERE, 'unit-mutants.json'), 'utf8')); } catch (e) { die(2, 'usage: cannot read the rows: ' + e.message); }
const seen = new Set();
for (const r of rows) {
  for (const k of ['name', 'file', 'from', 'to', 'test']) if (typeof r[k] !== 'string' || !r[k]) die(2, 'usage: row ' + (r.name || '?') + ' has no ' + k);
  if (!Array.isArray(r.expect) || !r.expect.length) die(2, 'usage: row ' + r.name + ' has no expect list');
  if (seen.has(r.name)) die(2, 'usage: two rows named ' + r.name);
  seen.add(r.name);
}
let sel = rows;
if (opt.only) { sel = rows.filter(r => r.name === opt.only); if (!sel.length) die(2, 'usage: no row named ' + opt.only); }
if (opt.files) sel = sel.filter(r => files.includes(r.file) || files.includes(r.test));
if (opt.shard) {
  const m = /^(\d+)\/(\d+)$/.exec(opt.shard);
  if (!m || +m[1] < 1 || +m[1] > +m[2]) die(2, 'usage: --shard i/n');
  sel = sel.filter((r, i) => i % +m[2] === +m[1] - 1);
}
if (opt.list) die(0, sel.map(r => r.name).join('\n'));
if (!sel.length) die(0, 'SKIP no row for ' + (opt.files ? files.join(' ') : 'this selection'));

const count = (text, from) => text.split(from).length - 1;
if (opt.targets) {
  const bad = [];
  for (const r of sel) {
    const p = join(root, r.file);
    if (!existsSync(p)) { bad.push('MISSING ' + r.name + ': ' + r.file + ' is not on the tree'); continue; }
    if (!existsSync(join(root, r.test))) { bad.push('MISSING ' + r.name + ': the test ' + r.test + ' is not on the tree'); continue; }
    if (r.from === r.to) { bad.push('NOOP ' + r.name + ': from equals to'); continue; }
    const n = count(readFileSync(p, 'utf8'), r.from);
    if (n === 0) bad.push('MISSING ' + r.name + ': the text ' + JSON.stringify(r.from) + ' is not in ' + r.file);
    else if (n > 1) bad.push('AMBIGUOUS ' + r.name + ': the text ' + JSON.stringify(r.from) + ' is ' + n + ' times in ' + r.file);
  }
  die(bad.length ? 1 : 0, bad.length ? bad.join('\n') : 'OK ' + sel.length + ' mutant targets found once');
}

const rowFiles = [...new Set(sel.map(r => r.file))];
const dirtyFiles = () => {
  const r = spawnSync('git', ['-C', root, 'status', '--porcelain', '--', ...rowFiles], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) die(2, 'usage: git status failed in ' + root + ': ' + (r.stderr || '').trim());
  return r.stdout.split(/\r?\n/).filter(Boolean).map(l => l.slice(3));
};
const dirty = dirtyFiles();
if (dirty.length) die(2, 'REFUSED: not started, these row files have uncommitted changes: ' + dirty.join(' '));

const originals = new Map();
const restoreAll = () => { for (const [p, buf] of originals) { try { writeFileSync(p, buf); } catch { /* the final check names it */ } } };
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { restoreAll(); process.exit(1); });
process.on('exit', restoreAll);

const timeoutMs = (+opt.timeout || 180) * 1000;
const bin = join(app, 'node_modules', 'vitest', 'vitest.mjs');
const runTest = (testRel) => new Promise(done => {
  const args = opt.runner ? [resolve(opt.runner), testRel] : [bin, 'run', testRel];
  const child = spawn(process.execPath, args, { cwd: app, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
  let out = '', timedOut = false;
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  const timer = setTimeout(() => {
    timedOut = true;
    if (process.platform === 'win32') spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { timeout: 30000 });
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { try { process.kill(child.pid, 'SIGKILL'); } catch { /* gone */ } } }
  }, timeoutMs);
  child.on('close', (code, signal) => { clearTimeout(timer); done({ code, signal, out, timedOut }); });
  child.on('error', e => { clearTimeout(timer); done({ code: null, signal: null, out: String(e), timedOut }); });
});

let bad = 0;
for (const r of sel) {
  const p = join(root, r.file);
  const buf = readFileSync(p);
  const text = buf.toString('utf8');
  const t0 = Date.now();
  if (count(text, r.from) !== 1) { console.log('BADTARGET ' + r.name + ': the text is ' + count(text, r.from) + ' times in ' + r.file); bad++; continue; }
  originals.set(p, buf);
  let res;
  try {
    writeFileSync(p, text.replace(r.from, () => r.to));
    res = await runTest(r.test.replace(/^apps\/dashboard\//, ''));
  } finally {
    writeFileSync(p, buf);
    originals.delete(p);
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  let verdict;
  if (res.timedOut || res.code === null || res.signal) verdict = 'NOVERDICT';
  else if (res.code === 0) verdict = 'SURVIVED';
  else verdict = r.expect.every(n => res.out.includes(n)) ? 'KILLED' : 'WRONGKILL';
  if (verdict !== 'KILLED') bad++;
  console.log(verdict + ' ' + r.name + ' (' + secs + ' s)');
  if (verdict === 'WRONGKILL' || verdict === 'NOVERDICT') console.log(res.out.trim().split(/\r?\n/).slice(-6).map(l => '  ' + l).join('\n'));
}
const left = dirtyFiles();
if (left.length) die(1, 'DIRTY after the run: ' + left.join(' '));
die(bad ? 1 : 0, bad ? bad + ' of ' + sel.length + ' rows not killed' : 'OK ' + sel.length + ' rows killed');
