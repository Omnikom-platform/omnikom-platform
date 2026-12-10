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

// Live-definition rule: text that sits only in a function body which a later migration replaces ("create or replace") changes
// a dead definition; the real run then keeps the live checks and the mutant survives. A MUTANTS row needs one from text that is
// outside the functions, or in the last definition of its function.
const FN = /create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(([^)]*)\)/gi;
const key = (name, args) => name.replace(/"/g, '').toLowerCase() + '/' + (args.trim() ? args.split(',').length : 0);
export const definitions = parts => {
  const defs = [];
  parts.forEach(([f, t], i) => {
    FN.lastIndex = 0;
    for (let m; (m = FN.exec(t));) {
      const open = /\$[A-Za-z_]*\$/.exec(t.slice(m.index + m[0].length));
      if (!open) continue;
      const tag = open[0], from = m.index + m[0].length + open.index + tag.length;
      const close = t.indexOf(tag, from);
      if (close < 0) continue;
      defs.push({ key: key(m[1], m[2]), file: i, from: m.index, to: close + tag.length });
    }
  });
  return defs;
};
// a from text is dead when every place it sits in is a function definition that a later migration replaces
export const deadOnly = (xs, parts, defs) => {
  let found = 0;
  for (const x of xs) for (let i = 0; i < parts.length; i++) {
    const t = parts[i][1];
    for (let at = t.indexOf(x); at >= 0; at = t.indexOf(x, at + 1)) {
      found++;
      // a place that overlaps a definition's span counts as inside it (a target may start at a comment above the create line)
      const hit = defs.filter(e => e.file === i && at < e.to && at + x.length > e.from);
      if (!hit.length || !hit.every(d => defs.some(e => e.key === d.key && e.file > d.file))) return false;
    }
  }
  return found > 0;
};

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
  const defs = definitions(parts);
  const misses = []; let total = 0;
  for (const [name, a] of literal(text, 'MUTANTS')) {
    total++;
    const pairs = Array.isArray(a) ? a : [[a]];
    const miss = pairs.find(([x]) => !src.includes(x) && !src.includes(qualify(x)));
    if (miss) { misses.push(['MUTANTS', name, miss[0]]); continue; }
    if (pairs.every(([x]) => deadOnly([x, qualify(x)], parts, defs))) misses.push(['MUTANTS (dead definition: a later migration replaces the function)', name, pairs[0][0]]);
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
