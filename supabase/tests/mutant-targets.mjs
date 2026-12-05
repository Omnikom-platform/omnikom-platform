// Light gate: every mutant target of supabase/tests/run-local.mjs must be found as text in the tree, with no Postgres.
// Rules are the real run's (run-local.mjs, MUTANT TARGET MISSING): MUTANTS rows: every "from" of a row must be in the joined
// migrations, as written or schema-qualified (:1280); UPGRADE_MUTANTS: in migration UP_FILE only, as written (:1269);
// PORT_MUTANTS: 'lib' in lib/cluster-port.mjs, else in run-local.mjs itself (:1303-1304).
// Usage: node supabase/tests/mutant-targets.mjs [--root <repo dir>]   exit 0 = all found, 1 = a miss, 2 = cannot read.
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const literal = (text, name) => {
  const m = new RegExp('^(?:const|let) ' + name + ' = \\[', 'm').exec(text);
  if (!m) throw new Error('no list named ' + name);
  const from = m.index + m[0].length - 1;
  const end = text.indexOf('\n];', from);
  if (end < 0) throw new Error('list ' + name + ' has no closing line');
  return new Function('return ' + text.slice(from, end + 2))();
};
const scalar = (text, name) => { const m = new RegExp("^const " + name + " = '([^']*)';", 'm').exec(text); if (!m) throw new Error('no constant ' + name); return m[1]; };

export async function checkTargets(root) {
  const tests = join(root, 'supabase', 'tests');
  const text = readFileSync(join(tests, 'run-local.mjs'), 'utf8');
  const dir = join(root, 'supabase', 'migrations');
  const parts = readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => [f, readFileSync(join(dir, f), 'utf8')]);
  const src = parts.map(([f, t]) => '-- >>> ' + f + '\n' + t).join('\n');
  const { qualify } = await import(pathToFileURL(join(tests, 'qualify.mjs')).href);
  const lib = readFileSync(join(tests, 'lib', 'cluster-port.mjs'), 'utf8');
  const upFile = scalar(text, 'UP_FILE');
  const up = (parts.find(([f]) => f === upFile) || [])[1];
  const misses = []; let total = 0;
  for (const [name, a] of literal(text, 'MUTANTS')) {
    total++;
    const pairs = Array.isArray(a) ? a : [[a]];
    const miss = pairs.find(([x]) => !src.includes(x) && !src.includes(qualify(x)));
    if (miss) misses.push(['MUTANTS', name, miss[0]]);
  }
  for (const [name, a] of literal(text, 'UPGRADE_MUTANTS')) {
    total++;
    if (!up || !up.includes(a)) misses.push(['UPGRADE_MUTANTS', name, a]);
  }
  for (const [name, kind, x] of literal(text, 'PORT_MUTANTS')) {
    total++;
    if (!(kind === 'lib' ? lib : text).includes(x)) misses.push(['PORT_MUTANTS', name, x]);
  }
  return { total, misses };
}

if (process.argv[1] && (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })()) {
  const i = process.argv.indexOf('--root');
  const root = i > 0 ? resolve(process.argv[i + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let r;
  try { r = await checkTargets(root); } catch (e) { console.log('cannot read the lists in ' + root + ': ' + e.message); process.exit(2); }
  for (const [list, name, x] of r.misses) console.log('MUTANT TARGET MISSING: ' + name + ' (' + list + '): ' + x.slice(0, 60));
  console.log(r.misses.length ? r.misses.length + ' of ' + r.total + ' mutant targets missing' : 'all ' + r.total + ' mutant targets found');
  process.exit(r.misses.length ? 1 : 0);
}
