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

// ---- one link is one link
// A menu is read from the home page, so every href is resolved against it. A link compares by where it goes:
// tel: and sms: by their digits (a call is not a text), mailto: by the address, a page by its path (/buy/, buy/, /buy/index.html and
// the same on the site's own host are one link), another host by host and path. An in-page anchor and "Back to top" go nowhere new.
const BASE = 'http://base.invalid';
const digits = (s) => { const d = s.replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };
export function linkKey(href, hosts = []) {
  const h = String(href || '').trim();
  if (h === '' || h[0] === '#') return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(h);
  if (scheme) {
    const s = scheme[1].toLowerCase();
    const rest = h.slice(scheme[0].length).split('?')[0];
    if (s === 'tel' || s === 'sms' || s === 'smsto') return (s === 'tel' ? 'tel:' : 'sms:') + digits(rest);
    if (s === 'mailto') { let a = rest; try { a = decodeURIComponent(rest); } catch { /* a broken %-escape is compared as written */ } return 'mailto:' + a.trim().toLowerCase(); }
  }
  let u;
  try { u = new URL(h, BASE + '/'); } catch { return h; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return h;
  let p = u.pathname.replace(/\/index\.html?$/i, '/');
  if (!/\.[a-z0-9]+$/i.test(p) && !p.endsWith('/')) p += '/';
  const host = u.host.replace(/^www\./i, '').toLowerCase();
  const own = u.origin === BASE || hosts.includes(host);
  return (own ? '' : '//' + host) + p + u.search + u.hash;
}
const BACK_TO_TOP = /^back to top$/i;
const keep = (x, hosts) => !BACK_TO_TOP.test(x.label) && linkKey(x.href, hosts) !== null;

// the menu as a flat list of {depth, label, key, shown}
function tree(items, hosts, depth = 0, out = []) {
  for (const i of items) {
    if (!keep(i, hosts)) continue;
    out.push({ depth, label: i.label, key: linkKey(i.href, hosts), shown: i.href });
    tree(i.children || [], hosts, depth + 1, out);
  }
  return out;
}
const same = (a, b) => a.depth === b.depth && a.label === b.label && a.key === b.key;
// which items of the two lists are the same item in the same order (longest common run, so one gap does not shift every later item)
function align(a, b) {
  const n = a.length, m = b.length;
  const t = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = same(a[i], b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) { pairs.push([i, j]); i++; j++; }
    else if (t[i + 1][j] >= t[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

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

  const hosts = [...new Set([truth.host, built.host].filter(Boolean))];
  const th = tree(truth.menus.header, hosts);
  const bh = tree(built.menus.header, hosts);
  const show = (x) => (x ? "'" + x.label + "' -> " + x.shown + (x.depth ? ' (level ' + (x.depth + 1) + ')' : '') : 'nothing');
  const pairs = align(th, bh);
  let ti = 0, bi = 0;
  for (const [pi, pj] of [...pairs, [th.length, bh.length]]) {
    // the items between two shared items: pair them off in order, the rest is missing or extra
    for (let k = 0; ti + k < pi || bi + k < pj; k++) {
      const a = ti + k < pi ? th[ti + k] : undefined;
      const b = bi + k < pj ? bh[bi + k] : undefined;
      lines.push('HEADER item ' + ((a ? ti + k : bi + k) + 1) + ': truth ' + show(a) + ' but built ' + show(b));
    }
    ti = pi + 1; bi = pj + 1;
  }
  // our own "Powered by" link (R10) is on every built footer and on no old site: it is never a difference (dropped on both sides,
  // so a truth read from one of our own built sites matches too). A footer is a set of places to go: each is compared by its link.
  const ours = (x) => x.key !== '//omnikom.io/';
  const foot = (menu) => { const m = new Map(); for (const x of tree(menu, hosts).filter(ours)) if (!m.has(x.key)) m.set(x.key, x); return m; };
  const tf = foot(truth.menus.footer);
  const bf = foot(built.menus.footer);
  const lbl = (x) => (x.label || '(no label)') + ' | ' + x.shown;
  for (const [k, x] of tf) if (!bf.has(k)) lines.push('FOOTER link missing: ' + lbl(x));
  for (const [k, x] of bf) if (!tf.has(k)) lines.push('FOOTER link extra: ' + lbl(x));
  const footerHit = [...tf.keys()].filter((k) => bf.has(k)).length;

  const present = tRoutes.filter((r) => bSet.has(r)).length;
  return { lines, present, total: tRoutes.length, header: { n: pairs.length, m: th.length }, footer: { n: footerHit, m: tf.size } };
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
  console.log('HEADER MATCH ' + r.header.n + ' of ' + r.header.m + ' items');
  console.log('FOOTER MATCH ' + r.footer.n + ' of ' + r.footer.m + ' links');
  console.log('REBUILD MATCH ' + r.present + ' of ' + r.total + ' routes');
  if (r.lines.length) { console.log('REBUILD FAILED: ' + r.lines.length + ' difference' + (r.lines.length === 1 ? '' : 's')); return 1; }
  return 0;
}
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(main(process.argv.slice(2)));
