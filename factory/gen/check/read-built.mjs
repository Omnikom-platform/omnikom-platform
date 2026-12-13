// node read-built.mjs --site BUILT_DIR --out truth.json
// Reads ANY built static site folder (index.html files) and writes truth.json (SEAMS section 6).
// Plain string and regular-expression reading; no dependency.
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function htmlFiles(dir, prefix, out) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) htmlFiles(join(dir, e.name), prefix + e.name + '/', out);
    else if (e.name.endsWith('.html')) out.push(prefix + e.name);
  }
}

export function routesOf(site) {
  const files = [];
  htmlFiles(site, '', files);
  const routes = files.filter((f) => !f.startsWith('_')).map((f) => {
    if (f === 'index.html') return '/';
    if (f.endsWith('/index.html')) return '/' + f.slice(0, -'index.html'.length);
    return '/' + f;
  });
  return [...new Set(routes)].sort(cmp);
}

// ---- families: 3 or more folder routes under one parent (not the root), or around one changing word at the root
function commonTokens(list, fromEnd) {
  const tok = list.map((s) => (fromEnd ? s.split('-').reverse() : s.split('-')));
  const min = Math.min(...tok.map((t) => t.length));
  let n = 0;
  while (n < min && tok.every((t) => t[n] === tok[0][n])) n++;
  return tok[0].slice(0, n);
}
export function familiesOf(routes) {
  const byParent = new Map();
  for (const r of routes) {
    if (!r.endsWith('/') || r === '/') continue;
    const segs = r.slice(1, -1).split('/');
    const parent = '/' + segs.slice(0, -1).map((s) => s + '/').join('');
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(segs[segs.length - 1]);
  }
  const fams = [];
  for (const [parent, segs] of byParent) {
    if (parent !== '/') {
      if (segs.length >= 3) fams.push({ pattern: parent + '{x}/', count: segs.length, members: [...segs].sort(cmp) });
      continue;
    }
    // root clusters: a shared first and last word (prefix and suffix), a shared first two words (prefix only)
    // or a shared last two words (suffix only); the same pattern found twice is kept once
    const clusters = new Map();
    const add = (key, s) => { if (!clusters.has(key)) clusters.set(key, []); clusters.get(key).push(s); };
    for (const s of segs) {
      const t = s.split('-');
      if (t.length < 3) continue;
      add('B|' + t[0] + '|' + t[t.length - 1], s);
      add('P|' + t[0] + '|' + t[1], s);
      add('S|' + t[t.length - 2] + '|' + t[t.length - 1], s);
    }
    const seen = new Set();
    for (const list of clusters.values()) {
      if (list.length < 3) continue;
      let pre = commonTokens(list, false);
      let suf = commonTokens(list, true);
      const minLen = Math.min(...list.map((s) => s.split('-').length));
      while (pre.length + suf.length >= minLen) { if (suf.length > pre.length) suf.pop(); else pre.pop(); }
      if (pre.length + suf.length < 2) continue;
      const members = list.map((s) => s.split('-').slice(pre.length, s.split('-').length - suf.length).join('-')).sort(cmp);
      const pattern = '/' + [...pre, '{x}', ...[...suf].reverse()].join('-') + '/';
      if (seen.has(pattern)) continue;
      seen.add(pattern);
      fams.push({ pattern, count: list.length, members });
    }
  }
  return fams.sort((a, b) => cmp(a.pattern, b.pattern));
}

// ---- menus
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) ? String.fromCodePoint(c) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
const clean = (s) => decode(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const blockOf = (html, tag) => { const m = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(html); return m ? m[1] : null; };

// links in a fragment as [{label, href, children}]; a nested list after a link becomes that link's children
export function linksOf(fragment) {
  const root = [];
  const lists = [root];
  let last = null;
  const re = /<(\/?)(ul|ol)\b[^>]*>|<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(fragment))) {
    if (m[2]) {
      if (m[1]) { if (lists.length > 1) lists.pop(); last = null; }
      else if (last) lists.push(last.children);
      else lists.push(lists[lists.length - 1]);
    } else {
      const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[3]);
      if (!href) continue;
      last = { label: clean(m[4]), href: decode(href[2] ?? href[3] ?? href[4] ?? ''), children: [] };
      lists[lists.length - 1].push(last);
    }
  }
  return root;
}
function menusOf(homeHtml) {
  const header = blockOf(homeHtml, 'header');
  const nav = header ? blockOf(header, 'nav') : null;
  const footer = blockOf(homeHtml, 'footer');
  return { header: nav ? linksOf(nav) : [], footer: footer ? linksOf(footer) : [] };
}

// ---- tokens
const COLOR = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3,4}\b|(?:rgba?|hsla?)\([^)]*\)/gi;
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'inherit', 'initial', 'unset', 'emoji', 'math']);
const firstFamily = (v) => { const f = v.split(',')[0].trim().replace(/^["']|["']$/g, ''); return f && !GENERIC.has(f.toLowerCase()) && !f.startsWith('var(') ? f : null; };
const norm = (c) => c.toLowerCase().replace(/\s+/g, '');
function rootProps(css) {
  const props = [];
  for (const b of css.matchAll(/:root\s*\{([^}]*)\}/gi)) for (const p of b[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) props.push([p[1], p[2].trim()]);
  return props;
}
function topValues(list, n) {
  const count = new Map();
  for (const v of list) count.set(v, (count.get(v) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, n).map((e) => e[0]);
}
function tokensOf(site, homeHtml) {
  const sheets = [];
  for (const m of homeHtml.matchAll(/<link\b[^>]*>/gi)) {
    if (!/rel\s*=\s*["']?stylesheet/i.test(m[0])) continue;
    const h = /href\s*=\s*["']([^"']+)["']/i.exec(m[0]);
    if (!h || /^[a-z]+:\/\//i.test(h[1])) continue;
    const p = join(site, h[1].split(/[?#]/)[0].replace(/^\/+/, ''));
    if (existsSync(p) && statSync(p).isFile()) sheets.push(readFileSync(p, 'utf8'));
  }
  const inline = [...homeHtml.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  const first = sheets[0] ?? inline[0] ?? '';
  const colors = [];
  const fonts = [];
  for (const css of [...sheets, ...inline]) {
    for (const [k, v] of rootProps(css)) {
      if (/font/i.test(k)) { const f = firstFamily(v); if (f) fonts.push(f); }
      else for (const c of v.match(COLOR) || []) colors.push(norm(c));
    }
  }
  const body = first.replace(/:root\s*\{[^}]*\}/gi, '');
  const used = topValues((body.match(COLOR) || []).map(norm), 5);
  const usedFonts = topValues([...body.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((m) => firstFamily(m[1])).filter(Boolean), 3);
  return { colors: [...new Set([...colors, ...used])], fonts: [...new Set([...fonts, ...usedFonts])] };
}

export function readBuilt(site) {
  if (!existsSync(site) || !statSync(site).isDirectory()) throw new Error('not a folder: ' + site);
  const routes = routesOf(site);
  const homePath = join(site, 'index.html');
  const home = existsSync(homePath) ? readFileSync(homePath, 'utf8') : '';
  return { routes, families: familiesOf(routes), menus: menusOf(home), tokens: tokensOf(site, home), pageCount: routes.length };
}

function main(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) { o.bad = true; break; }
    o[argv[i].slice(2)] = argv[i + 1];
  }
  if (o.bad || !o.site || !o.out) { console.error('usage: node read-built.mjs --site BUILT_DIR --out truth.json'); return 2; }
  try {
    const truth = readBuilt(resolve(o.site));
    writeFileSync(resolve(o.out), JSON.stringify(truth, null, 2) + '\n');
    console.log('truth written: ' + truth.pageCount + ' pages, ' + truth.families.length + ' families');
    return 0;
  } catch (e) { console.error('read-built: ' + String(e.message).replace(/\s+/g, ' ')); return 1; }
}
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(main(process.argv.slice(2)));
