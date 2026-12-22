// The second source for the freshness gate (S25c F2): --check compares the generator with itself, so a file the generator forgets is
// invisible to it. git says which documents and source files exist; each one must have a row in the WRITTEN index.json or code-map.json.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const WANTED = /\.(md|mjs|js|ts|tsx|sql)$/i;
// left out on purpose. This list is the gate's own, never the generator's skip list: any archive/ folder, minified code, the generator's own two tables
const LEFT_OUT = [/(^|\/)archive\//, /\.min\.js$/i, /^icm\/(INDEX|CODE-MAP)\.md$/];

// docs and files = the path column of index.json and code-map.json; a row that ends in "/" stands for every file under that folder
export function checkTracked(root, docs, files) {
  if (!existsSync(join(root, '.git'))) return [];   // not a checkout: there is no second source
  const env = { ...process.env }; delete env.GIT_DIR; delete env.GIT_WORK_TREE;   // a hook's environment must not point git at another tree
  const r = spawnSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', env, timeout: 60000, windowsHide: true, maxBuffer: 1 << 26 });
  if (r.error || r.status !== 0) return [`UNINDEXED: git ls-files failed, what must be indexed is unknown: ${String(r.error ? r.error.message : r.stderr).split('\n')[0].slice(0, 200)}`];
  const rows = { true: docs, false: files };
  const has = p => rows[/\.md$/i.test(p)].some(row => row === p || (row.endsWith('/') && p.startsWith(row)));
  return r.stdout.split('\0').filter(p => WANTED.test(p) && !LEFT_OUT.some(re => re.test(p)) && !has(p) && existsSync(join(root, p)))
    .map(p => `UNINDEXED: git tracks ${p}, the written index has no row for it`);
}
