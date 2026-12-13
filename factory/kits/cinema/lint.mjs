import { T } from './pack.mjs';
// Page-wide lints that fail the build (round 2b D11). build.mjs runs lintSite() over every page it wrote and exits 1 on
// any failure. Each check is proven to go red by `node factory/kits/cinema/lint.mjs --selftest`, which plants its defect
// into a copy of a real built page (or into the page rows) and expects that check, and only that check, to fail.
//   steet        no "Steet" anywhere in the output (the MLS typo, D14)
//   junk         no "undefined", "NaN" or "TODO" outside scripts (JSON-LD included)
//   quotes       no straight ' or " inside h1, h2 or a pull quote's text (D14)
//   band         exactly one .cta-band on every page (brief rule 2, D13)
//   pullquote    no pull quote starts with a lowercase letter or a digit (D09)
//   table        every post whose source has a table emits as many <table> elements (D09)
//   callicon     the phone call control (.hdr-call) is an icon only: an <svg> and no visible text (owner 2026-10-18);
//                the desktop control (.hdr-tel) is a button with a visible label
//   credit       the footer credit mark (.ftr-credit) is never loading="lazy": its CSS sizes it, so Edge flags a lazy image
//                with no explicit dimensions (Issues panel, owner 2026-11-27)
//   align        the footer invite heading is centred on phones; seo-page bands stand in the reading column (lintAlign below)
//   length       the title is at most 60 and the meta description at most 160 characters as a reader sees them (entities decoded; )
//   repeat       no hero photo repeats across pages and no page's band repeats its own hero (D07; build guard as well)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { faqText } from './seo-core.mjs';

const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim();
export const CHECKS = ['steet', 'junk', 'quotes', 'band', 'pullquote', 'table', 'callicon', 'credit', 'length'];
export const TITLE_MAX = 60, DESC_MAX = 160;
export function lintPage(html, file, { tables = {} } = {}) {
  const f = [];
  if (/Steet/.test(html)) f.push(`steet: ${file} contains "Steet"`);
  const noScript = html.replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/g, '');
  const junk = noScript.match(/\b(undefined|NaN|TODO)\b/);
  if (junk) f.push(`junk: ${file} contains "${junk[0]}"`);
  for (const m of html.matchAll(/<(h1|h2)\b[^>]*>([\s\S]*?)<\/\1>|<blockquote class="[^"]*\bpullquote\b[^"]*">([\s\S]*?)<\/blockquote>/g)) {
    const t = strip(m[2] ?? m[3]); if (/['"]/.test(t)) f.push(`quotes: ${file} has a straight quote in "${t.slice(0, 70)}"`);
  }
  const bands = (html.match(/class="cta-band\b/g) || []).length;
  if (bands !== 1) f.push(`band: ${file} has ${bands} .cta-band`);
  for (const m of html.matchAll(/<blockquote class="[^"]*\bpullquote\b[^"]*">([\s\S]*?)<\/blockquote>/g)) { const t = strip(m[1]).replace(/^["“‘]/, ''); if (/^[a-z0-9]/.test(t)) f.push(`pullquote: ${file} starts on a fragment: "${t.slice(0, 50)}"`); }
  const slug = (file.match(/^blog\/([^/]+)\/index\.html$/) || [])[1];
  if (slug && tables[slug]) { const n = (html.match(/<table\b/g) || []).length; if (n !== tables[slug].length) f.push(`table: ${file} has ${n} <table>, its source has ${tables[slug].length}`); }
  const call = html.match(/<a class="hdr-call"[^>]*>([\s\S]*?)<\/a>/);
  if (!call || !/<svg\b/.test(call[1]) || strip(call[1].replace(/<span class="sr-only">[\s\S]*?<\/span>/g, ''))) f.push(`callicon: ${file} phone call control is not an icon-only link`);
  const tel = html.match(/<a class="hdr-tel"[^>]*>([\s\S]*?)<\/a>/);
  if (!tel || !strip(tel[1])) f.push(`callicon: ${file} desktop call control has no visible label`);
  const credit = html.match(/<p class="[^"]*\bftr-credit\b[^"]*"[\s\S]*?<\/p>/);
  if (credit && /<img\b[^>]*\bloading="lazy"/.test(credit[0])) f.push(`credit: ${file} the footer credit mark is loading="lazy"`);
  const shown = (re) => faqText((re.exec(html) || [])[1] || '');
  const ti = shown(/<title>([^<]*)<\/title>/), de = shown(/<meta name="description" content="([^"]*)"/);
  if (ti.length > TITLE_MAX) f.push(`length: ${file} title is ${ti.length} characters (max ${TITLE_MAX}): "${ti}"`);
  if (de.length > DESC_MAX) f.push(`length: ${file} description is ${de.length} characters (max ${DESC_MAX}): "${de.slice(0, 50)}..."`);
  return f;
}
export function lintRows(rows) {
  const f = [], seen = new Map();
  for (const r of rows) {
    if (r.hero && r.hero !== '(typographic)') { if (seen.has(r.hero)) f.push(`repeat: hero ${r.hero} on ${r.file} and ${seen.get(r.hero)}`); else seen.set(r.hero, r.file); }
    if (r.band && r.band === r.hero) f.push(`repeat: ${r.file} closes on its own hero ${r.hero}`);
  }
  return f;
}
// align (, 2026-11-30: owner phone rule "centre headers, body left"; owner 06:37 "fix the template, never
// pages"). Two alignment rules of the shared template, read from the built stylesheet and the built pages:
//   fi-h   the footer invite heading (.fi-h, lib.mjs footer()) is centred at phone width: the last text-align that a rule for
//          .fi-h sets, in stylesheet order (top level and @media blocks up to max-width 599px), is center
//   band   on a seo-page city or service page (body.seo-page without the .seo-split side column) every band of <main> with an
//          <h2> stands in the reading column: its wrap holds .prose or an .hv-h head, or a .seo-page rule that sets the column
//          width (calc(65ch + 2 * var(--m))) names one of its classes. Not measured: the closing .cta-band (its own centred
//          band) and a band that holds a <form> (the two-column ask and value-request bands). One failure per band class.
const cssRules = (css) => {
  const out = []; const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const walk = (s, media) => {
    let i = 0;
    while (i < s.length) {
      const o = s.indexOf('{', i); if (o < 0) break;
      const pre = s.slice(i, o).trim(); let d = 1, j = o + 1;
      while (j < s.length && d) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
      const body = s.slice(o + 1, j - 1);
      if (/^@media/.test(pre)) walk(body, pre); else if (/^@supports/.test(pre)) walk(body, media);
      else if (!/^@/.test(pre)) out.push({ sel: pre.replace(/^[;}\s]+/, ''), body, media });
      i = j;
    }
  };
  walk(src, ''); return out;
};
const phoneMedia = (m) => { if (!m) return true; const mx = m.match(/max-width:\s*(\d+)px/); return !!mx && +mx[1] <= 599 && !/min-width/.test(m); };
const SQUASH = (s) => s.replace(/\s+/g, '');
const GENERIC = new Set(['sec', 'sec-tight', 'band-stone', 'band-night']);
export function lintAlign(css, pages) {
  const f = [], rules = cssRules(css);
  let ta = '';
  for (const r of rules) if (phoneMedia(r.media) && r.sel.split(',').some((x) => x.trim() === '.fi-h')) { const m = r.body.match(/text-align:\s*([a-z-]+)/); if (m) ta = m[1]; }
  if (pages.some((p) => /class="fi-h"/.test(p.html)) && ta !== 'center') f.push(`align: the footer invite heading (.fi-h, lib.mjs footer()) is not centred at phone width (its last phone text-align is ${ta || 'not set: start'})`);
  const col = rules.filter((r) => !r.media && SQUASH(r.body).includes(SQUASH('max-width:calc(65ch + 2 * var(--m))')));
  const named = (cls) => col.some((r) => r.sel.split(',').some((x) => x.includes('.seo-page') && new RegExp('\\.' + cls + '(?![\\w-])').test(x)));
  const off = new Map();
  for (const p of pages) {
    const body = (p.html.match(/<body\b[^>]*>/) || [''])[0];
    if (!/\bseo-page\b/.test(body) || /class="[^"]*\bseo-split\b/.test(p.html)) continue;
    const main = (p.html.match(/<main\b[\s\S]*<\/main>/) || [''])[0];
    for (const m of main.matchAll(/<section class="([^"]*)"[^>]*>([\s\S]*?)<\/section>/g)) {
      const cls = m[1].split(/\s+/).filter(Boolean), inner = m[2];
      if (cls.includes('cta-band') || !/<h2\b/.test(inner) || /<form\b/.test(inner) || /class="(?:prose|hv-h)\b/.test(inner)) continue;
      if (cls.filter((c) => !GENERIC.has(c)).some(named)) continue;
      const key = cls.join('.'), h = (inner.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/) || [, ''])[1].replace(/<[^>]+>/g, '').trim();
      if (!off.has(key)) off.set(key, { h, files: [] }); off.get(key).files.push(p.file);
    }
  }
  for (const [k, v] of off) f.push(`align: seo-page band .${k} ("${v.h.slice(0, 50)}") is off the reading column on ${v.files.length} page(s), e.g. ${v.files.slice(0, 3).join(', ')}`);
  return f;
}
const siteCss = (site) => { const d = path.join(site, 'assets', 'v4'); const n = fs.existsSync(d) ? fs.readdirSync(d).filter((x) => /^site\.[0-9a-f]+\.css$/.test(x)) : []; return n.length ? fs.readFileSync(path.join(d, n.sort().at(-1)), 'utf8') : ''; };
export function lintSite(site, files, { tables = {}, rows = [] } = {}) {
  const failures = [];
  for (const file of files) failures.push(...lintPage(fs.readFileSync(path.join(site, file), 'utf8'), file, { tables }));
  failures.push(...lintRows(rows));
  failures.push(...lintAlign(siteCss(site), files.map((file) => ({ file, html: fs.readFileSync(path.join(site, file), 'utf8') }))));
  for (const slug of Object.keys(tables)) if (!files.includes(`blog/${slug}/index.html`)) failures.push(`table: blog/${slug}/ was not built`);
  return { checks: CHECKS.length + 2, failures };
}

// ---------- watched-fail: each check goes red on its planted defect ----------
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })() && process.argv.includes('--selftest')) {
  const { PACK_DIR: HERE } = await import('./pack.mjs'), { OUT_DIR: SITE, BUILD_DATA } = await import('./out.mjs');   // the built page and keys.json from the output folder
  const tables = JSON.parse(fs.readFileSync(path.join(HERE, 'tables.json'), 'utf8'));
  const slug = Object.keys(tables)[0], file = `blog/${slug}/index.html`, base = fs.readFileSync(path.join(SITE, file), 'utf8');
  const rows = JSON.parse(fs.readFileSync(path.join(BUILD_DATA, 'keys.json'), 'utf8'));
  const clean = lintPage(base, file, { tables });
  console.log(`clean page ${file}: ${clean.length ? 'FAIL ' + clean.join(' | ') : 'PASS'}`);
  const plant = {
    steet: (h) => h.replace('</main>', '<p>3350 M Steet</p></main>'),
    junk: (h) => h.replace('</main>', '<p>undefined</p></main>'),
    quotes: (h) => h.replace(/(<h1\b[^>]*>)/, `$1Ruby Hill's `),
    band: (h) => h.replace('</main>', '<section class="cta-band"></section></main>'),
    pullquote: (h) => h.replace('</main>', '<blockquote class="art-quote pullquote"><p>10 and a fragment.</p></blockquote></main>'),
    table: (h) => h.replace(/<table\b[\s\S]*?<\/table>/, ''),
    callicon: (h) => h.replace(/(<a class="hdr-call"[^>]*>)/, '$1<span>Call now</span>'),
    length: (h) => h.replace(/<title>[^<]*<\/title>/, '<title>' + 'T'.repeat(61) + '</title>'),
    credit: (h) => h.replace(/(<p class="[^"]*\bftr-credit\b[^"]*"[\s\S]*?<img\b)(?![^>]*loading=)/, '$1 loading="lazy"'),
  };
  let ok = !clean.length;
  for (const c of CHECKS) {
    const got = lintPage(plant[c](base), file, { tables });
    const red = got.some((x) => x.startsWith(c + ':')), only = got.every((x) => x.startsWith(c + ':'));
    console.log(`${c.padEnd(10)} planted -> ${red ? 'RED' : 'STILL GREEN'}${only ? '' : ` (also: ${got.filter((x) => !x.startsWith(c + ':')).join(' | ')})`}`);
    ok = ok && red && only;
  }
  const rowsClean = lintRows(rows); console.log(`rows clean: ${rowsClean.length ? 'FAIL ' + rowsClean.join(' | ') : 'PASS'} (${rows.length} pages)`);
  const dup = rows.map((r) => ({ ...r })); const a = dup.find((r) => r.hero !== '(typographic)'), b = dup.filter((r) => r.hero !== '(typographic)')[1]; b.hero = a.hero;
  const red = lintRows(dup).some((x) => x.startsWith('repeat:')); console.log(`repeat     planted -> ${red ? 'RED' : 'STILL GREEN'}`);
  ok = ok && !rowsClean.length && red;
  // align: both rules go red on their planted defect (a left .fi-h at phone width; a seo-page band outside the column)
  const css = siteCss(SITE), seoFile = T("lint.css.s01"), seo = fs.existsSync(path.join(SITE, seoFile)) ? fs.readFileSync(path.join(SITE, seoFile), 'utf8') : '';
  const aFi = lintAlign(css + '@media (max-width: 599px){.fi-h{text-align:left}}', [{ file, html: base }]).some((x) => x.includes('.fi-h'));
  const aBand = !!seo && lintAlign(css, [{ file: seoFile, html: seo.replace('</main>', '<section class="sec-tight planted-band"><div class="wrap"><h2>Planted</h2></div></section></main>') }]).some((x) => x.includes('planted-band'));
  console.log(`align      planted -> fi-h ${aFi ? 'RED' : 'STILL GREEN'}, band ${aBand ? 'RED' : 'STILL GREEN'}`);
  ok = ok && aFi && aBand;
  console.log(ok ? 'LINT SELFTEST: ALL CHECKS GO RED ON THEIR DEFECT' : 'LINT SELFTEST: FAILED');
  process.exitCode = ok ? 0 : 1;
}

// node lint.mjs --align <built folder>: the align rules alone on a built or launch folder (red/green proof without a build)
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })() && process.argv.includes('--align')) {
  const dir = process.argv[process.argv.indexOf('--align') + 1];
  const walk = (rel) => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => e.isDirectory() && !['assets', '_build', 'node_modules'].includes(e.name) ? walk(rel + e.name + '/') : []).concat(fs.existsSync(path.join(dir, rel, 'index.html')) ? [rel + 'index.html'] : []);
  const files = walk(''), got = lintAlign(siteCss(dir), files.map((file) => ({ file, html: fs.readFileSync(path.join(dir, file), 'utf8') })));
  for (const x of got) console.log('LINT FAIL ' + x);
  console.log(`ALIGN ${got.length ? 'FAIL' : 'PASS'}: ${got.length} failure(s) over ${files.length} pages`);
  process.exitCode = got.length ? 1 : 0;
}
