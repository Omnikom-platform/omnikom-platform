// node rebuild-check.mjs --truth truth.json --built OUT_DIR [--ignore-collections]
// Reads OUT_DIR with read-built and compares it with truth.json: routes, family member sets, header menu (in order),
// footer links (as a set). One line per difference, then "REBUILD MATCH n of m routes". Exit 0 only on a full match.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBuilt, familiesOf } from './read-built.mjs';

// A collection hub (blog, news ...) holds items written over time; --ignore-collections drops routes under one from both sides.
// KNOWN LIMIT (accepted by the FACTORY head 2026-12-13): the hubs are a fixed word list, not read from the plan's collections.
const COLLECTION = /^\/(blog|news|posts|articles|insights|journal|resources|stories)\//i;

const flat = (items, out = []) => { for (const i of items) { out.push(i.label + ' | ' + i.href); flat(i.children || [], out); } return out; };
const tree = (items, depth = 0, out = []) => { for (const i of items) { out.push({ depth, label: i.label, href: i.href }); tree(i.children || [], depth + 1, out); } return out; };

export function compare(truth, built, { ignoreCollections = false } = {}) {
  const lines = [];
  const keep = (r) => !(ignoreCollections && COLLECTION.test(r));
  const tRoutes = truth.routes.filter(keep);
  const bRoutes = built.routes.filter(keep);
  const bSet = new Set(bRoutes);
  const tSet = new Set(tRoutes);
  for (const r of tRoutes) if (!bSet.has(r)) lines.push('MISSING route ' + r);
  for (const r of bRoutes) if (!tSet.has(r)) lines.push('EXTRA route ' + r);

  const tFam = ignoreCollections ? familiesOf(tRoutes) : truth.families;
  const bFam = ignoreCollections ? familiesOf(bRoutes) : built.families;
  const bByPattern = new Map(bFam.map((f) => [f.pattern, f]));
  const tPatterns = new Set(tFam.map((f) => f.pattern));
  for (const f of tFam) {
    const b = bByPattern.get(f.pattern);
    if (!b) { lines.push('FAMILY ' + f.pattern + ' missing: built has no such family (truth members: ' + f.members.join(', ') + ')'); continue; }
    const bm = new Set(b.members);
    const tm = new Set(f.members);
    const gone = f.members.filter((m) => !bm.has(m));
    const added = b.members.filter((m) => !tm.has(m));
    if (gone.length || added.length) lines.push('FAMILY ' + f.pattern + ' members differ: missing ' + (gone.join(', ') || '-') + '; extra ' + (added.join(', ') || '-'));
  }
  for (const f of bFam) if (!tPatterns.has(f.pattern)) lines.push('FAMILY ' + f.pattern + ' extra: truth has no such family');

  const th = tree(truth.menus.header);
  const bh = tree(built.menus.header);
  for (let i = 0; i < Math.max(th.length, bh.length); i++) {
    const a = th[i];
    const b = bh[i];
    if (a && b && a.label === b.label && a.href === b.href && a.depth === b.depth) continue;
    const show = (x) => (x ? "'" + x.label + "' -> " + x.href + (x.depth ? ' (level ' + (x.depth + 1) + ')' : '') : 'nothing');
    lines.push('HEADER item ' + (i + 1) + ': truth ' + show(a) + ' but built ' + show(b));
  }
  // our own "Powered by" link (R10) is on every built footer and on no old site: it is never a difference (dropped on both sides,
  // so a truth read from one of our own built sites matches too)
  const ours = (x) => !x.endsWith(' | https://omnikom.io/');
  const tf = new Set(flat(truth.menus.footer).filter(ours));
  const bf = new Set(flat(built.menus.footer).filter(ours));
  for (const x of tf) if (!bf.has(x)) lines.push('FOOTER link missing: ' + x);
  for (const x of bf) if (!tf.has(x)) lines.push('FOOTER link extra: ' + x);

  const present = tRoutes.filter((r) => bSet.has(r)).length;
  return { lines, present, total: tRoutes.length };
}

function main(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ignore-collections') o.ignoreCollections = true;
    else if (argv[i].startsWith('--') && argv[i + 1] !== undefined) o[argv[i].slice(2)] = argv[++i];
    else { o.bad = true; break; }
  }
  if (o.bad || !o.truth || !o.built) { console.error('usage: node rebuild-check.mjs --truth truth.json --built OUT_DIR [--ignore-collections]'); return 2; }
  let truth, built;
  try {
    truth = JSON.parse(readFileSync(resolve(o.truth), 'utf8'));
    built = readBuilt(resolve(o.built));
  } catch (e) { console.error('rebuild-check: ' + String(e.message).replace(/\s+/g, ' ')); return 1; }
  const r = compare(truth, built, { ignoreCollections: !!o.ignoreCollections });
  for (const l of r.lines) console.log(l);
  console.log('REBUILD MATCH ' + r.present + ' of ' + r.total + ' routes');
  if (r.lines.length) { console.log('REBUILD FAILED: ' + r.lines.length + ' difference' + (r.lines.length === 1 ? '' : 's')); return 1; }
  return 0;
}
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(main(process.argv.slice(2)));
