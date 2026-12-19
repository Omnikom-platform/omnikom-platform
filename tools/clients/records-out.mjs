// Copies the client records out of the repo to the workspace, and proves every sha256 before anything is removed.
//   node tools/clients/records-out.mjs <repo> <workspace> --map <map file> [--dry-run] [--proof <laptop file>]
// Map file: lines "<repo path prefix>\t<client folder>"; the client folder "@shared" sends a path to clients/from-code-main-shared/.
// Targets: clients/<slug>/** -> <ws>/clients/<folder>/record/<slug>/**; S/runs/** -> <ws>/clients/<folder>/from-code-main/runs/**;
// archive/** -> <ws>/archive/from-code-main-<date>/**. A target that exists or a path with no map row = exit 1, nothing written.
// It never removes anything from git. Output: counts and sha256 only, never a file line. RECORDS_OUT_DATE sets the date; RECORDS_OUT_FAULT=flip is a test hook.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const RUNS = 'skills/programmatic-enterprise-web-performance/runs/';
const KEPT = ['clients/README.md', 'clients/check.mjs', 'clients/.gitignore', 'clients/TEMPLATE/', 'clients/test/'];
const args = process.argv.slice(2);
const flag = (n) => args.indexOf(n);
const val = (n) => (flag(n) >= 0 ? args[flag(n) + 1] : undefined);
const pos = args.filter((a, i) => !a.startsWith('--') && !['--map', '--proof'].includes(args[i - 1]));
const [repo, ws] = pos.map((p) => resolve(p));
const dry = flag('--dry-run') >= 0;
const fail = (m) => { console.log('RECORDS-OUT: ' + m); process.exit(1); };
if (!repo || !ws || !val('--map') || !existsSync(val('--map'))) fail('usage: records-out.mjs <repo> <workspace> --map <map file> [--dry-run] [--proof <file>]');

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const map = readFileSync(val('--map'), 'utf8').split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean).map((l) => l.split('\t'));
const folderOf = (rel) => map.filter(([p]) => rel === p || rel.startsWith(p.endsWith('/') ? p : p + '/')).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
const git = spawnSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28 });
if (git.status !== 0) fail('git ls-files failed');
const date = process.env.RECORDS_OUT_DATE || new Date().toISOString().slice(0, 10);
const jobs = []; let unmapped = 0;
for (const rel of git.stdout.split('\0').filter(Boolean)) {
  let target;
  if (rel.startsWith('archive/')) target = join(ws, 'archive', 'from-code-main-' + date, rel.slice(8));
  else if (rel.startsWith('clients/') && !KEPT.some((k) => rel === k || rel.startsWith(k))) {
    const f = folderOf(rel), inner = rel.slice(8);
    if (!f) { unmapped++; continue; }
    target = f === '@shared' ? join(ws, 'clients', 'from-code-main-shared', inner) : join(ws, 'clients', f, 'record', inner);
  } else if (rel.startsWith(RUNS)) {
    const f = folderOf(rel), inner = rel.slice(RUNS.length);
    if (!f) { unmapped++; continue; }
    target = f === '@shared' ? join(ws, 'clients', 'from-code-main-shared', inner) : join(ws, 'clients', f, 'from-code-main', 'runs', inner);
  } else continue;
  jobs.push({ src: join(repo, rel), target });
}
if (unmapped) fail(unmapped + ' files have no map row, nothing copied');
if (!jobs.length) fail('no files to copy');
const taken = jobs.filter((j) => existsSync(j.target)).length;
if (taken) fail(taken + ' targets exist, nothing copied');
for (const j of jobs) j.sha = sha(j.src);
if (dry) {
  const all = createHash('sha256').update(jobs.map((j) => j.sha).sort().join('\n')).digest('hex');
  console.log('RECORDS-OUT dry run: ' + jobs.length + ' files, sha256 of the list ' + all);
  process.exit(0);
}
for (const j of jobs) {
  mkdirSync(dirname(j.target), { recursive: true });
  cpSync(j.src, j.target, { errorOnExist: true, force: false });
  if (process.env.RECORDS_OUT_FAULT === 'flip') writeFileSync(j.target, Buffer.concat([readFileSync(j.target), Buffer.from('x')]));
}
const equal = jobs.filter((j) => sha(j.target) === j.sha).length;
if (val('--proof')) writeFileSync(val('--proof'), jobs.map((j) => j.sha + '  ' + (sha(j.target) === j.sha ? 'equal' : 'DIFFERENT') + '  ' + j.target).join('\n') + '\n');
if (equal !== jobs.length) fail('sha differs on ' + (jobs.length - equal) + ' of ' + jobs.length + ' files');
console.log('RECORDS-OUT: copied ' + jobs.length + ' files, sha equal ' + equal + ' of ' + jobs.length);
