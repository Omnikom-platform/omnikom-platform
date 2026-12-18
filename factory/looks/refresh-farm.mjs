// Refreshes factory/looks/farm/ from the design farm, byte for byte, through git (never the farm's working tree).
//   node factory/looks/refresh-farm.mjs --farm <path of the design-farm repo> [--commit 96113ce] [--check]
// Copies exactly: tokens/base.css, tokens/index.css, tokens/facets/** at the commit. No other farm file.
// --check writes nothing: it exits 1 if a file under farm/ differs from the commit, is missing, or is extra.
// The farm repo is READ ONLY here: the only git verbs used are rev-parse, ls-tree and show.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEST = path.join(HERE, 'farm');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : null; };
const FARM = arg('farm') || process.env.OMNIKOM_DESIGN_FARM;
const COMMIT = arg('commit') || '96113ce';
const CHECK = process.argv.includes('--check');
if (!FARM) { console.error('usage: node refresh-farm.mjs --farm <design-farm repo> [--commit 96113ce] [--check]'); process.exit(2); }

const git = (args) => execFileSync('git', ['-C', FARM, ...args], { maxBuffer: 1 << 26, timeout: 60000 });
const sha = git(['rev-parse', COMMIT + '^{commit}']).toString().trim();
const names = git(['ls-tree', '-r', sha, '--name-only']).toString().split('\n').filter(Boolean);
const wanted = names.filter((n) => n === 'tokens/base.css' || n === 'tokens/index.css' || n.startsWith('tokens/facets/'));
if (!wanted.includes('tokens/base.css') || !wanted.includes('tokens/index.css')) { console.error('commit ' + sha + ' has no tokens/base.css or tokens/index.css'); process.exit(1); }

const problems = [];
const have = new Set();
(function walk(d, rel) { if (!fs.existsSync(d)) return; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else have.add(r); } })(DEST, '');
for (const n of wanted) {
  const rel = n.replace(/^tokens\//, '');
  const bytes = git(['show', sha + ':' + n]);
  const target = path.join(DEST, rel);
  have.delete(rel);
  if (CHECK) { if (!fs.existsSync(target)) problems.push('missing: ' + rel); else if (!fs.readFileSync(target).equals(bytes)) problems.push('bytes differ: ' + rel); continue; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
}
for (const x of have) if (x !== 'SOURCE.md') problems.push('extra file under farm/: ' + x);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log((CHECK ? 'farm/ matches ' : 'farm/ written from ') + sha + ' (' + wanted.length + ' files)');
