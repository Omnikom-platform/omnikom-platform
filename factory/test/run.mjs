// Tests of the website factory core (slice 4.1). Plain script: one line per check, ends "OK: N of N checks passed" (exit 0)
// or "FAILED: k of N" (exit 1). Fixtures are synthetic (workspace test-demo-a, "Demo A"); no client content.
// FACTORY_DIR points the tests at another copy of the factory (test/mutate.mjs runs broken copies); the sites/ and contracts/ folders
// next to that copy are the ones used, the audit engine and the seed command are always the real ones (read only).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve, dirname, join, relative, sep } from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FACTORY = process.env.FACTORY_DIR ? resolve(process.env.FACTORY_DIR) : join(REPO, 'factory');
const UNDER = resolve(FACTORY, '..');                      // the folder that holds factory/, contracts/, sites/
const SITE = join(UNDER, 'sites', 'test-demo-a');
const FIXTURE = join(FACTORY, 'test', 'fixtures', 'export-test-demo-a.json');
const load = (base, rel) => import(pathToFileURL(resolve(base, rel)).href);

let passed = 0, failed = 0;
async function check(name, fn) {
  let ok = false, detail = '';
  try { const r = await fn(); ok = r === true || r === undefined; if (!ok) detail = String(r); } catch (e) { detail = `threw: ${String(e && e.message || e).slice(0, 200)}`; }
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '  ' + detail}`);
}

let H, FL, T, X, G, FG, SG, PG, L, V, PL, AUDIT, SEED, MAKE_CONTRACT, MAKE_EXPORT;
try {
  H = await load(FACTORY, 'lib/html.mjs');
  FL = await load(FACTORY, 'lib/fields.mjs');
  T = await load(FACTORY, 'lib/template.mjs');
  X = await load(FACTORY, 'lib/export.mjs');
  G = await load(FACTORY, 'lib/gates.mjs');
  FG = await load(FACTORY, 'lib/family-gate.mjs');
  SG = await load(FACTORY, 'lib/source-gate.mjs');
  PG = await load(FACTORY, 'lib/phrase-gate.mjs');
  PL = await load(FACTORY, 'lib/plan.mjs');
  L = await load(FACTORY, 'lib/launch.mjs');
  MAKE_CONTRACT = await load(SITE, 'make-contract.mjs');
  MAKE_EXPORT = await load(FACTORY, 'test/make-export.mjs');
  V = await load(UNDER, 'contracts/validate.mjs');
  AUDIT = await load(REPO, 'tools/audit/index.mjs');
  SEED = await load(REPO, 'tools/omnikom-cli/commands/seed.mjs');
} catch (e) { console.log(`FAIL import: ${String(e && e.message || e).split('\n')[0]}`); console.log('FAILED: the modules under test could not be loaded'); process.exit(1); }
void L;

// ---------- helpers ----------
const clone = (o) => JSON.parse(JSON.stringify(o));
const made = [];
const tmp = (tag) => { const d = mkdtempSync(join(tmpdir(), `omnikom-factory-${tag}-`)); made.push(d); return d; };
const walk = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(dir, e.name), base) : [relative(base, join(dir, e.name)).split(sep).join('/')]).sort();
const read = (dir, f) => readFileSync(join(dir, f), 'utf8');
const BUILT_AT = '2026-10-31T00:30:00Z';
const ORIGIN = 'https://preview.test-site-demo-a.pages.dev';
const baseExport = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const writeExport = (exp) => { const f = join(tmp('export'), 'export.json'); writeFileSync(f, JSON.stringify(exp)); return f; };
const rowOf = (exp, coll, pred = () => true) => exp.rows.find((r) => r.collection === coll && pred(r.data));
function build({ exp = baseExport, out, media = join(SITE, 'media'), design, extra = [], env } = {}) {
  const o = out || join(tmp('out'), 'dist');
  const args = [join(FACTORY, 'build.mjs'), '--export', writeExport(exp), '--out', o, '--built-at', BUILT_AT];
  if (media) args.push('--media', media);
  if (design) args.push('--design', design);
  const r = spawnSync(process.execPath, [...args, ...extra], { encoding: 'utf8', timeout: 120000, ...(env ? { env: { ...process.env, ...env } } : {}) });
  return { ...r, out: o };
}
const emptyOrMissing = (d) => !existsSync(d) || readdirSync(d).length === 0;
const fails = (r) => r.findings.filter((f) => f.status === 'FAIL');
const htmlFile = (p) => p === '/' ? 'index.html' : p === '/404.html' ? '404.html' : `${p.slice(1)}index.html`;

// a design variant has to live next to the real one, because a design module imports ../../../factory/lib/html.mjs
const variants = [];
function variant(edit) {
  const d = join(SITE, `design-variant-${variants.length}-${process.pid}`);
  cpSync(join(SITE, 'design'), d, { recursive: true });
  variants.push(d);
  edit(d);
  return d;
}
const patch = (file, from, to) => { const t = readFileSync(file, 'utf8'); if (!t.includes(from)) throw new Error(`patch target missing in ${file}: ${from}`); writeFileSync(file, t.replace(from, to)); };
for (const d of readdirSync(SITE)) if (/^design-variant-/.test(d)) rmSync(join(SITE, d), { recursive: true, force: true });

// ---------- 1. the template renderer (ported from the ELEV8 build) ----------
const R = (src, ctx, partials) => T.render(src, ctx, partials);
await check('template: {{a.b}} prints a value, escaped', () => R('<p>{{a.b}}</p>', { a: { b: '<i>"x" & y</i>' } }) === '<p>&lt;i&gt;&quot;x&quot; &amp; y&lt;/i&gt;</p>');
await check('template: {{{a.b}}} prints a value raw', () => R('{{{a.b}}}', { a: { b: '<i>x</i>' } }) === '<i>x</i>');
await check('template: {{.}} is the current list item', () => R('{{#xs}}[{{.}}]{{/xs}}', { xs: ['a', 'b'] }) === '[a][b]');
await check('template: {{#a}} repeats a list, runs once for an object, skips empty and false', () =>
  R('{{#xs}}<{{n}}>{{/xs}}', { xs: [{ n: 1 }, { n: 2 }] }) === '<1><2>' && R('{{#o}}{{n}}{{/o}}', { o: { n: 'x' } }) === 'x'
  && R('{{#xs}}no{{/xs}}', { xs: [] }) === '' && R('{{#f}}no{{/f}}', { f: false }) === '');
await check('template: {{^a}} runs only when a is empty or false', () => R('{{^a}}none{{/a}}', { a: [] }) === 'none' && R('{{^a}}none{{/a}}', { a: ['x'] }) === '' && R('{{^a}}none{{/a}}', { a: false }) === 'none');
await check('template: {{?a}} runs once when a is not empty (a guard around a list)', () => R('{{?xs}}<ul>{{#xs}}<li>{{.}}</li>{{/xs}}</ul>{{/xs}}', { xs: ['a', 'b'] }) === '<ul><li>a</li><li>b</li></ul>' && R('{{?xs}}<ul></ul>{{/xs}}', { xs: [] }) === '');
await check('template: {{>name}} renders another partial with the same context', () => R('a{{>p}}c', { x: 'b' }, { p: '{{x}}' }) === 'abc');
await check('template: a missing value throws (a typo must fail the build)', () => { try { R('{{nope}}', { a: 1 }); return 'did not throw'; } catch (e) { return /no value for \{\{nope\}\}/.test(e.message) ? true : e.message; } });
await check('template: a value that is an object or null throws', () => { for (const c of [{ a: { b: 1 } }, { a: null }]) { try { R('{{a}}', c); return 'did not throw'; } catch { /* expected */ } } return true; });
await check('template: a missing partial throws', () => { try { R('{{>zz}}', {}, {}); return 'did not throw'; } catch (e) { return /no partial zz/.test(e.message) ? true : e.message; } });

// ---------- 2. the html tag ----------
const { html, raw } = H;
await check('html: an interpolated value is escaped', () => String(html`<p>${'<script>"a" & \'b\'</script>'}</p>`) === '<p>&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;</p>');
await check('html: raw() passes markup through', () => String(html`<p>${raw('<b>x</b>')}</p>`) === '<p><b>x</b></p>');
await check('html: an array is joined, each element escaped', () => String(html`<ul>${['<a>', raw('<b>')].map((x) => html`<li>${x}</li>`)}</ul>`) === '<ul><li>&lt;a&gt;</li><li><b></li></ul>' && String(html`${['<', '>']}`) === '&lt;&gt;');
await check('html: html inside html is not escaped twice; null, undefined and false print nothing', () => String(html`${html`<i>${'&'}</i>`}|${null}|${undefined}|${false}|`) === '<i>&amp;</i>||||');

// ---------- 3. the export and publish-mode validation ----------
await check('export: the fixture loads with schema omnikom-export/1', () => { const e = X.loadExport(FIXTURE); return e.schema === 'omnikom-export/1' && e.rows.length > 10 && e.workspace.slug === 'test-demo-a'; });
await check('export: another schema is refused', () => { const f = writeExport({ ...clone(baseExport), schema: 'omnikom-export/2' }); try { X.loadExport(f); return 'did not throw'; } catch (e) { return /omnikom-export\/1/.test(e.message) ? true : e.message; } });
await check('export: the good fixture validates for publish with no problem', () => { const p = X.validateExport(baseExport); return p.length === 0 || JSON.stringify(p); });
await check('export: a required field removed is a problem named by row id, code and path', () => {
  const e = clone(baseExport); const s = rowOf(e, 'settings'); delete s.data.phone;
  const p = X.validateExport(e); return p.some((x) => x.id === s.id && x.code === 'I-REQUIRED' && x.path === 'phone') || JSON.stringify(p);
});
await check('export: validation runs in publish mode (a draft would let an incomplete page through)', () => {
  const e = clone(baseExport); const pg = rowOf(e, 'pages', (d) => d.path === '/'); delete pg.data.seo.description;
  return X.validateExport(e).some((x) => x.id === pg.id && x.code === 'I-REQUIRED') || 'no I-REQUIRED';
});
await check('export: a file the media list does not know is I-MEDIA-UNKNOWN', () => {
  const e = clone(baseExport); e.media = []; return X.validateExport(e).some((x) => x.code === 'I-MEDIA-UNKNOWN') || 'no I-MEDIA-UNKNOWN';
});
await check('export: a media row not processed is refused (I-EXIF)', () => {
  const e = clone(baseExport); e.media[0].processed = false; return X.validateExport(e).some((x) => x.code === 'I-EXIF') || 'no I-EXIF';
});
await check('export: media facts come from the media list, not the row (width 100 there = I-MEDIA-SIZE)', () => {
  const e = clone(baseExport); e.media[0].width = 100; return X.validateExport(e).some((x) => x.code === 'I-MEDIA-SIZE') || 'no I-MEDIA-SIZE';
});
await check('export: a reference to a row that is not in the export is I-REF', () => {
  const e = clone(baseExport); const l = rowOf(e, 'listings'); l.data.agent = '00000000-0000-0000-0000-00000000dead';
  return X.validateExport(e).some((x) => x.id === l.id && x.code === 'I-REF') || 'no I-REF';
});
await check('export: an export with no site object is refused', () => { const e = clone(baseExport); delete e.site; try { X.loadExport(writeExport(e)); return 'did not throw'; } catch (e2) { return /no "site" object/.test(e2.message) ? true : e2.message; } });
await check('export: a contract that is not well formed is a problem too', () => {
  const e = clone(baseExport); delete e.contract.placements; return X.validateExport(e).some((x) => x.id === 'contract' && x.code === 'C-SHAPE') || 'no C-SHAPE';
});

// ---------- 4. the feed carries public data only ----------
await check('plan: a feed entry is publicData plus _id and _path; internal fields never reach a template', () => {
  const rows = baseExport.rows.map((r) => ({ id: r.id, collection: r.collection, data: r.data }));
  const l = rows.find((r) => r.collection === 'listings');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const [one] = PL.resolveFeed(baseExport.contract, byId, [l.id]);
  return (one._id === l.id && one._path === `/listings/${l.data.slug}/` && one.street === l.data.street && !('sample' in one) && ('sample' in l.data)) || JSON.stringify(one);
});

await check('plan (B12-E): goneAddresses lists the address of each removed item once, sorted, never one this build serves again, never one of a collection with no route or no longer in the contract, and reads a missing or odd list as none', () => {
  const row = (collection, data) => ({ id: 'r', collection, version: 1, data, left_at: '2026-11-10T00:00:00Z' }), at = (removed) => PL.goneAddresses({ ...baseExport, removed });
  const live = rowOf(baseExport, 'listings').data, team = rowOf(baseExport, 'team').data;   // the fixture serves /listings/12-alpha-lane/ and routes /blog/{slug}/ and /listings/{slug}/
  const got = at([row('listings', { ...live, slug: 'old-house' }), row('posts', { slug: 'old-post' }), row('listings', { ...live, slug: 'old-house' }), row('listings', live), row('team', team), row('nope', { slug: 'x' }), null, { collection: 'listings' }, { collection: 'listings', data: 'x' }]);
  return JSON.stringify(got) === '["/blog/old-post/","/listings/old-house/"]' && [undefined, 'x', []].every((v) => PL.goneAddresses({ ...baseExport, removed: v }).length === 0) || JSON.stringify(got);
});
await check('plan (B12-E): goneAddresses gives no address to a removed item that has no value for a field its route is made of (never one with "undefined" in it), and still lists the others', () => {
  const row = (data) => ({ id: 'r', collection: 'listings', version: 1, data, left_at: '2026-11-10T00:00:00Z' }), live = rowOf(baseExport, 'listings').data;
  const got = PL.goneAddresses({ ...baseExport, removed: [row({ street: 'no slug yet' }), row({ ...live, slug: '' }), row({ ...live, slug: 'old-house' })] });
  return JSON.stringify(got) === '["/listings/old-house/"]' || JSON.stringify(got);
});

// ---------- 5. the build ----------
const good = build();
const GOOD = good.out;
const listingSlugs = baseExport.rows.filter((r) => r.collection === 'listings').map((r) => r.data.slug);
await check('build: the good fixture builds, exit 0, "BUILT 6 pages (4 contract pages + 2 item pages)" and "preview: true"', () =>
  (good.status === 0 && good.stdout.includes('BUILT 6 pages (4 contract pages + 2 item pages) -> ') && /^preview: true$/m.test(good.stdout)) || `exit ${good.status}\n${good.stdout}\n${good.stderr}`);
const expectedFiles = ['404.html', '_headers', 'contact/index.html', 'homes-in-alpha/index.html', 'homes-in-beta/index.html', 'index.html', ...listingSlugs.map((s) => `listings/${s}/index.html`), 'llms.txt', 'media/logo.png', 'robots.txt', 'sitemap.xml'];
await check('build: writes the four pages, two item pages, 404, sitemap, robots, _headers, llms.txt and the logo, nothing else (the CSS is inline, no style file)', () => {
  const files = walk(GOOD);
  return JSON.stringify(files) === JSON.stringify([...expectedFiles].sort()) || JSON.stringify(files);
});
await check('build: only the media a built row references is copied (a media row nothing references stays out, its file too)', () => {
  const m = tmp('media'); cpSync(join(SITE, 'media'), m, { recursive: true }); writeFileSync(join(m, 'unused.png'), 'x');
  const e = clone(baseExport); e.media.push({ ...e.media[0], id: 'ffffffff-0000-4000-8000-000000000001', path: 'unused.png' });
  const r = build({ exp: e, media: m }); return (r.status === 0 && walk(r.out).filter((f) => f.startsWith('media/')).join() === 'media/logo.png') || `${r.status} ${walk(r.out).join()}`;
});
await check('build: WG-1 every page has its CSS inline and no stylesheet link, and the CSP style-src carries the sha256 of that exact text (never unsafe-inline)', () => {
  const csp = read(GOOD, '_headers').match(/style-src ([^;]*);/)[1];
  const bad = walk(GOOD).filter((f) => f.endsWith('.html')).filter((f) => {
    const h = read(GOOD, f); const m = h.match(/<style>([\s\S]*?)<\/style>/);
    return /<link[^>]*rel="stylesheet"/.test(h) || !m || !csp.includes(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  });
  return (bad.length === 0 && !csp.includes('unsafe-inline')) || `${bad.join()} | ${csp}`;
});
await check('build: a shell that writes a plain <link rel="stylesheet"> in <head> stops the build (WG-1)', () => {
  const d = variant((v) => patch(join(v, 'shell.mjs'), '${assets.style}', '<link rel="stylesheet" href="/x.css">'));
  const r = build({ design: d });
  return (r.status !== 0 && /WG-1: .*blocks the first paint/.test(r.stdout + r.stderr)) || `${r.status} ${r.stdout}${r.stderr}`;
});
await check('build: a shell that loads a font from fonts.gstatic.com stops the build (PRV-043)', () => {
  const d = variant((v) => patch(join(v, 'shell.mjs'), '${assets.style}', '${assets.style}<style>@font-face{font-family:X;src:url(https://fonts.gstatic.com/s/x.woff2)}</style>'));
  const r = build({ design: d });
  return (r.status !== 0 && /PRV-043: .*fonts\.gstatic\.com/.test(r.stdout + r.stderr)) || `${r.status} ${r.stdout}${r.stderr}`;
});
await check('build: a shell that starts a session-replay script before consent stops the build (PRV-044)', () => {
  const d = variant((v) => patch(join(v, 'shell.mjs'), '${assets.style}', '${assets.style}<script src="https://static.hotjar.com/c/hotjar-1.js"></script>'));
  const r = build({ design: d });
  return (r.status !== 0 && /PRV-044: .*Hotjar session replay loads before consent/.test(r.stdout + r.stderr)) || `${r.status} ${r.stdout}${r.stderr}`;
});
const sitemapLocs = (dir) => [...read(dir, 'sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const pagePaths = (dir) => walk(dir).filter((f) => f.endsWith('.html') && f !== '404.html').map((f) => f === 'index.html' ? '/' : '/' + f.replace(/index\.html$/, ''));
await check('build: the sitemap lists exactly the built pages (404 excluded), each with lastmod = the build clock', () => {
  const locs = sitemapLocs(GOOD).sort(); const want = pagePaths(GOOD).map((p) => ORIGIN + p).sort();
  const lastmods = [...read(GOOD, 'sitemap.xml').matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  return (JSON.stringify(locs) === JSON.stringify(want) && lastmods.length === want.length && lastmods.every((x) => x === BUILT_AT)) || JSON.stringify({ locs, want, lastmods });
});
await check('build: llms.txt lists the pages of the sitemap with their titles and descriptions', () => {
  const t = read(GOOD, 'llms.txt'); const home = read(GOOD, 'index.html');
  const title = home.match(/<title>([^<]*)<\/title>/)[1];
  return (t.startsWith('# Demo A\n') && sitemapLocs(GOOD).every((u) => t.includes(`](${u})`)) && t.includes(`[${title}](${ORIGIN}/)`) && t.includes(`](${ORIGIN}/sitemap.xml)`)) || t;
});
await check('build: a preview _headers has the noindex line and every security line', () => {
  const h = read(GOOD, '_headers');
  return ['Strict-Transport-Security: max-age=', 'X-Content-Type-Options: nosniff', 'Referrer-Policy:', 'Permissions-Policy:', 'X-Frame-Options: DENY', 'Cross-Origin-Opener-Policy: same-origin', 'Content-Security-Policy:', 'X-Robots-Tag: noindex, nofollow', '/assets/*', 'Cache-Control: public, max-age=31536000, immutable'].every((l) => h.includes(l)) || h;
});
await check('build: robots.txt is always Allow with the Sitemap line (the preview is kept out by the header, not by robots.txt)', () =>
  read(GOOD, 'robots.txt') === `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n` || read(GOOD, 'robots.txt'));
await check('build: every page has canonical = origin + path, og:url, hreflang and one JSON-LD @graph (Organization, WebSite, WebPage)', () => {
  for (const p of pagePaths(GOOD)) {
    const h = read(GOOD, htmlFile(p));
    const ld = JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    const types = ld['@graph'].map((n) => n['@type']);
    if (!h.includes(`<link rel="canonical" href="${ORIGIN}${p}">`) || !h.includes(`<meta property="og:url" content="${ORIGIN}${p}">`) || !h.includes(`hreflang="en" href="${ORIGIN}${p}"`)) return `head of ${p}`;
    if (!['Organization', 'WebSite', 'WebPage'].every((t) => types.includes(t))) return `graph of ${p}: ${types}`;
  }
  return true;
});
// VE-P3 (VE-PL row P3): the factory adds one RealEstateAgent node to every page's @graph of a real-estate site, from the business details
const graphOf = (h) => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const agentsOf = (h) => graphOf(h).filter((n) => n['@type'] === 'RealEstateAgent');
await check('build (VE-P3): every page of a real-estate site has one RealEstateAgent: name, telephone, PostalAddress, areaServed of the bound pages, linked to the Organization', () => {
  for (const p of pagePaths(GOOD)) {
    const g = graphOf(read(GOOD, htmlFile(p))), a = g.filter((n) => n['@type'] === 'RealEstateAgent');
    const org = g.find((n) => n['@type'] === 'Organization');
    if (a.length !== 1) return `${p}: ${a.length} RealEstateAgent nodes`;
    const want = { '@type': 'RealEstateAgent', '@id': `${ORIGIN}/#realestateagent`, name: 'Demo A', url: `${ORIGIN}/`, telephone: '(555) 555-0100',
      address: { '@type': 'PostalAddress', streetAddress: '1 Demo Way', addressLocality: 'Alpha', addressRegion: 'ST', postalCode: '00000' },
      areaServed: ['Alpha', 'Beta'], parentOrganization: { '@id': org['@id'] } };
    if (JSON.stringify(a[0]) !== JSON.stringify(want)) return `${p}: ${JSON.stringify(a[0])}`;
  }
  return true;
});
await check('build (VE-P3): no profile links = no sameAs key (never invented); the client\'s profile links become sameAs', () => {
  if (agentsOf(read(GOOD, 'index.html'))[0] && 'sameAs' in agentsOf(read(GOOD, 'index.html'))[0]) return 'sameAs present with no socials';
  const e = clone(baseExport);
  rowOf(e, 'settings').data.socials = [{ network: 'zillow', url: 'https://www.zillow.com/profile/demo-a' }, { network: 'instagram', url: 'https://www.instagram.com/demo-a' }];
  const r = build({ exp: e }); if (r.status !== 0) return `exit ${r.status} ${r.stderr.slice(0, 200)}`;
  const a = agentsOf(read(r.out, 'index.html'))[0] || {};
  return JSON.stringify(a.sameAs) === JSON.stringify(['https://www.zillow.com/profile/demo-a', 'https://www.instagram.com/demo-a']) || `sameAs: ${JSON.stringify(a.sameAs)}`;
});
await check('build (VE-P3): a site of another industry gets no RealEstateAgent node and keeps its Organization, WebSite, WebPage', () => {
  const e = clone(baseExport); e.workspace.industry = 'dentist';
  const r = build({ exp: e }); if (r.status !== 0) return `exit ${r.status} ${r.stderr.slice(0, 200)}`;
  for (const p of pagePaths(r.out)) {
    const types = graphOf(read(r.out, htmlFile(p))).map((n) => n['@type']);
    if (types.includes('RealEstateAgent') || types.join() !== 'Organization,WebSite,WebPage') return `${p}: ${types}`;
  }
  return true;
});
await check('build: the footer carries the "powered by Omnikom" line on every page', () => [...pagePaths(GOOD), '/404.html'].every((p) => /[Pp]owered by <a [^>]*>Omnikom<\/a>/.test(read(GOOD, htmlFile(p)))));
await check('build: every page links the logo as its icon (no /favicon.ico 404), and the logo file ships', () =>
  [...pagePaths(GOOD), '/404.html'].every((p) => read(GOOD, htmlFile(p)).includes('<link rel="icon" href="/media/logo.png">')) && existsSync(join(GOOD, 'media', 'logo.png')) || 'icon link or logo file missing');
await check('build: the 404 page is at the root with root-absolute paths and is not indexable', () => {
  const h = read(GOOD, '404.html'); return (/<meta name="robots" content="noindex/.test(h) && !/(href|src)="(?!\/|https?:|mailto:|tel:|#)/.test(h) && /href="\/"/.test(h)) || h.slice(0, 600);
});
await check('build: two builds of the same export give byte-identical output', () => {
  const a = build(), b = build(); const fa = walk(a.out), fb = walk(b.out);
  return (JSON.stringify(fa) === JSON.stringify(fb) && fa.every((f) => readFileSync(join(a.out, f)).equals(readFileSync(join(b.out, f))))) || 'differs';
});
await check('build: markup in a text field is escaped in the page (the html tag is what the design uses)', () => {
  const e = clone(baseExport); rowOf(e, 'pages', (d) => d.path === '/').data.sections.hero.heading = 'Fish & <b>Chips</b>';
  const r = build({ exp: e }); const h = r.status === 0 ? read(r.out, 'index.html') : '';
  return (h.includes('Fish &amp; &lt;b&gt;Chips&lt;/b&gt;') && !h.includes('<b>Chips')) || `exit ${r.status} ${r.stderr.slice(0, 200)}`;
});
await check('build: a design with motion.js gets it as /assets/motion.<hash>.js and a script tag on every page', () => {
  const d = variant((dir) => writeFileSync(join(dir, 'motion.js'), '// transform and opacity only\n'));
  const r = build({ design: d }); const js = r.status === 0 ? walk(r.out).filter((f) => /^assets\/motion\.[0-9a-f]{10}\.js$/.test(f)) : [];
  return (js.length === 1 && js[0].split('.')[1] === createHash('sha256').update(readFileSync(join(r.out, js[0]))).digest('hex').slice(0, 10) && pagePaths(r.out).every((p) => read(r.out, htmlFile(p)).includes(`src="/${js[0]}"`))) || `exit ${r.status} ${r.stderr.slice(0, 200)}`;
});

// the live build: state live and a domain
const liveExp = clone(baseExport); liveExp.site.state = 'live'; liveExp.site.domain = 'demo-a.example.com';
const live = build({ exp: liveExp });
await check('build: a live build has no noindex header, its origin is the domain (canonical, sitemap, robots) and it says "preview: false"', () => {
  if (live.status !== 0) return `exit ${live.status} ${live.stderr}`;
  const o = 'https://demo-a.example.com';
  return (!read(live.out, '_headers').includes('X-Robots-Tag') && /^preview: false$/m.test(live.stdout) && read(live.out, 'index.html').includes(`<link rel="canonical" href="${o}/">`)
    && sitemapLocs(live.out).every((u) => u.startsWith(o + '/')) && read(live.out, 'robots.txt').includes(`Sitemap: ${o}/sitemap.xml`)) || 'live build wrong';
});
await check('build: state live with no domain falls back to the preview address, and a paused site is a preview', () => {
  const a = clone(baseExport); a.site.state = 'live'; a.site.domain = null;
  const b = clone(baseExport); b.site.state = 'paused'; b.site.domain = 'demo-a.example.com';
  const ra = build({ exp: a }), rb = build({ exp: b });
  return (ra.status === 0 && rb.status === 0 && read(ra.out, 'index.html').includes(`href="${ORIGIN}/"`) && read(rb.out, '_headers').includes('X-Robots-Tag: noindex') && /^preview: true$/m.test(rb.stdout)) || 'wrong';
});
await check('build (B15): a preview build of a live site is noindex, says "preview: true", and its origin is the draft branch address', () => {
  const e = clone(liveExp); e.job.preview = true; const r = build({ exp: e }), o = 'https://draft.test-site-demo-a.pages.dev';
  return (r.status === 0 && read(r.out, '_headers').includes('X-Robots-Tag: noindex') && /^preview: true$/m.test(r.stdout) && read(r.out, 'index.html').includes(`<link rel="canonical" href="${o}/">`)) || `exit ${r.status} ${r.stderr.slice(0, 200)}`;
});

// every build here but the live one is a preview (site state not live); ENV-001 judges indexing against the target the build was made for
const PREVIEW = { target: 'preview' }, PRODUCTION = { target: 'production' };
// the page-row rule
const noContact = clone(baseExport); noContact.rows = noContact.rows.filter((r) => !(r.collection === 'pages' && r.data.path === '/contact/'));
const skip = build({ exp: noContact });
await check('build: a contract page with no published row is SKIP, not built, not in the sitemap, not linked', () => {
  if (skip.status !== 0) return `exit ${skip.status} ${skip.stderr}`;
  return (skip.stdout.includes('SKIP page /contact/: no published row') && !existsSync(join(skip.out, 'contact')) && !sitemapLocs(skip.out).some((u) => u.endsWith('/contact/'))
    && !walk(skip.out).some((f) => f.endsWith('.html') && read(skip.out, f).includes('href="/contact/"')) && skip.stdout.includes('BUILT 5 pages (3 contract pages + 2 item pages)')) || skip.stdout;
});
await check('build: the audit engine reports 0 FAIL on a site with an unpublished page', () => fails(AUDIT.audit(skip.out, PREVIEW)).length === 0 || JSON.stringify(fails(AUDIT.audit(skip.out, PREVIEW))));
await check('build: a page row with seo.noindex is left out of the sitemap and carries a robots noindex meta', () => {
  const e = clone(baseExport); rowOf(e, 'pages', (d) => d.path === '/contact/').data.seo.noindex = true;
  const r = build({ exp: e }); if (r.status !== 0) return `exit ${r.status} ${r.stderr}`;
  return (!sitemapLocs(r.out).some((u) => u.endsWith('/contact/')) && /<meta name="robots" content="noindex/.test(read(r.out, 'contact/index.html')) && fails(AUDIT.audit(r.out, PREVIEW)).length === 0) || 'noindex wrong';
});

// validation stops the build, nothing is written
const bad = clone(baseExport); const badSettings = rowOf(bad, 'settings'); delete badSettings.data.phone;
const stopped = build({ exp: bad });
await check('build: a row that does not validate for publish = exit 1, "BUILD STOPPED: content does not validate for publish", the row id line, an empty out dir', () =>
  (stopped.status === 1 && stopped.stderr.includes('BUILD STOPPED: content does not validate for publish') && stopped.stderr.includes(`${badSettings.id} I-REQUIRED phone required`) && emptyOrMissing(stopped.out)) || `exit ${stopped.status} ${stopped.stderr}`);
await check('build: nothing is written beside the out dir on a stop either', () => !readdirSync(dirname(stopped.out)).some((f) => f !== 'dist') || readdirSync(dirname(stopped.out)).join());
await check('build: a schema other than omnikom-export/1 = exit 1 and nothing written', () => {
  const r = build({ exp: { ...clone(baseExport), schema: 'x/9' } }); return (r.status === 1 && r.stderr.includes('BUILD STOPPED') && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr}`;
});
await check('build: a media path that climbs out of the media folder (slash or backslash) is refused, nothing written', () => {
  const parent = tmp('media-parent'); const m = join(parent, 'media'); cpSync(join(SITE, 'media'), m, { recursive: true });
  writeFileSync(join(parent, 'outside.png'), 'secret');   // a real file one level above the media folder: a build that follows the path would ship it
  for (const p of ['../outside.png', '..\\outside.png']) {
    const e = clone(baseExport); e.media[0].path = p;
    // The refusal must be the path check itself ("unsafe path"): on Linux a backslash is an ordinary filename character, so without the check
    // "..\outside.png" is just a missing file and the build stops for the wrong reason (a mutant survived on GitHub's runner, 2026-10-31).
    const r = build({ exp: e, media: m }); if (!(r.status === 1 && /BUILD STOPPED: media/.test(r.stderr) && /unsafe path/.test(r.stderr) && emptyOrMissing(r.out))) return `${p}: exit ${r.status} ${r.stderr}`;
  }
  return true;
});
await check('build: media referenced but no --media folder given = exit 1, nothing written', () => { const r = build({ media: null }); return (r.status === 1 && /BUILD STOPPED: media/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr}`; });
await check('build: an export with no settings row stops with a plain line, nothing written', () => {
  const e = clone(baseExport); e.rows = e.rows.filter((r) => r.collection !== 'settings'); const r = build({ exp: e });
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: the export has no settings row') && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 200)}`;
});
// VE-P5a (VE-PL row P5): a real-estate site publishes with one phone and one office address. A live site whose missing fact is an open client
// question recorded in the repo (sites/<slug>/open-requests.json next to its look-folder, naming the request row) builds with a WARN that names
// the row; a new site (not live) never gets that pass. Each marker row holds "row", "written" and "until" (at most 30 days later); past "until",
// or with a date missing or too far out, the build stops naming the row (head 23:53). FACTORY_TODAY stands in for the date in these tests.
const napDir = join(UNDER, 'sites', `nap-check-${process.pid}`); variants.push(napDir);
cpSync(join(SITE, 'design'), join(napDir, 'design'), { recursive: true });
const napMarker = (o) => { const f = join(napDir, 'open-requests.json'); if (o) writeFileSync(f, JSON.stringify(o)); else rmSync(f, { force: true }); };
const napExp = ({ live = false, edit = (s) => { delete s.address; } } = {}) => { const e = clone(baseExport); edit(rowOf(e, 'settings').data); if (live) { e.site.state = 'live'; e.site.domain = 'demo-a.example.com'; } return e; };
const napBuild = (exp, today = '2026-11-28') => build({ exp, design: join(napDir, 'design'), env: { FACTORY_TODAY: today } });
const R4 = (o = {}) => ({ open: { address: { row: 'R4', written: '2026-11-28', until: '2026-12-10', ...o } } });
const NO_ADDRESS = 'BUILD STOPPED: business details: no office address';
const WARN_R4 = /^WARN business details: no office address; open client question R4\b/m;
await check('nap (VE-P5a): a new real-estate site with no office address stops, even with an open-request marker; nothing written', () => {
  napMarker(R4()); const r = napBuild(napExp());
  return (r.status === 1 && r.stderr.includes(NO_ADDRESS) && !/WARN/.test(r.stdout) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stdout.slice(0, 200)} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a live real-estate site with no office address and a marker naming R4, inside its dates, builds with a WARN naming R4', () => {
  napMarker(R4()); const r = napBuild(napExp({ live: true }), '2026-12-01');
  return (r.status === 0 && WARN_R4.test(r.stdout)) || `exit ${r.status} ${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): the same live site with no marker stops; nothing written', () => {
  napMarker(null); const r = napBuild(napExp({ live: true }));
  return (r.status === 1 && r.stderr.includes(NO_ADDRESS) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a marker past its "until" date stops the live site, naming the row; nothing written', () => {
  napMarker(R4()); const r = napBuild(napExp({ live: true }), '2026-12-11');
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: open-requests.json address R4: it ran out on 2026-12-10') && !WARN_R4.test(r.stdout) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a marker with no "until" date stops the live site, naming the row', () => {
  napMarker(R4({ until: undefined })); const r = napBuild(napExp({ live: true }));
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: open-requests.json address R4: no "until" date')) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a marker whose "until" is 31 days after "written" stops the live site, naming the row', () => {
  napMarker(R4({ until: '2026-12-29' })); const r = napBuild(napExp({ live: true }));
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: open-requests.json address R4: "until" is more than 30 days after "written"')) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a marker of exactly 30 days builds the live site with the WARN on its last day', () => {
  napMarker(R4({ until: '2026-12-28' })); const r = napBuild(napExp({ live: true }), '2026-12-28');
  return (r.status === 0 && WARN_R4.test(r.stdout)) || `exit ${r.status} ${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): two numbers in the business phone field stop a new real-estate site', () => {
  napMarker(null); const r = napBuild(napExp({ edit: (s) => { s.phone = '20951333239257447653'; } }));
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: business details: the phone field holds more than one number') && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('nap (VE-P5a): a site that is not real estate builds with no office address', () => {
  napMarker(null); const e = napExp(); e.workspace.industry = 'dental'; const r = napBuild(e);
  return (r.status === 0 && !/WARN/.test(r.stdout)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check("nap (VE-P5a): VTV's exact case (her contract's business details, live, no address, the repo's sites/vtv marker, until 2026-12-28) builds with a WARN naming R4", () => {
  const vtv = JSON.parse(readFileSync(join(REPO, 'contracts', 'examples', 'vtv', 'contract.json'), 'utf8'));
  const marker = JSON.parse(readFileSync(join(REPO, 'sites', 'vtv', 'open-requests.json'), 'utf8'));
  if (vtv.collections.settings !== undefined || vtv.site.industry !== 'real-estate-agent') return 'the VTV contract no longer has the core business details or its industry changed: redo this case';
  napMarker(marker); const e = napExp({ live: true }); e.workspace.slug = vtv.site.workspace; e.workspace.industry = vtv.site.industry;
  const r = napBuild(e, '2026-11-28'); napMarker(null);
  const a = marker.open.address, p = marker.open.phone;
  return (a.row === 'R4' && a.until === '2026-12-28' && p.row === 'R3' && p.until === '2026-12-28' && r.status === 0 && WARN_R4.test(r.stdout)) || `exit ${r.status} ${r.stdout.slice(0, 300)} ${r.stderr.slice(0, 300)}`;
});
await check('build: a design folder that does not exist stops with a plain line, nothing written', () => { const r = build({ design: join(tmp('nodesign'), 'nope') }); return (r.status === 1 && /BUILD STOPPED: design:/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 200)}`; });
await check('build: --built-at that is not an ISO datetime with seconds and a timezone is a usage error (exit 2)', () => build({ extra: ['--built-at', 'yesterday'] }).status === 2 || 'not 2');
await check('build: a referenced media file that is not in --media = exit 1, nothing written', () => {
  const m = tmp('media-empty'); const r = build({ media: m }); return (r.status === 1 && /BUILD STOPPED: media/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr}`;
});
await check('build: an out dir that already holds files is refused (exit 2), never emptied', () => {
  const o = tmp('full'); writeFileSync(join(o, 'keep.txt'), 'k'); const r = build({ out: o }); return (r.status === 2 && read(o, 'keep.txt') === 'k') || `exit ${r.status}`;
});
await check('build: a missing --export is a usage error (exit 2)', () => spawnSync(process.execPath, [join(FACTORY, 'build.mjs'), '--out', join(tmp('u'), 'd')], { encoding: 'utf8', timeout: 60000 }).status === 2);

// ---------- 6. the factory gates, each red on a mutated page ----------
const contactHtml = read(GOOD, 'contact/index.html');

// ---------- 6a. the lead form's typed fields (D5): select, choice and number with no script ----------
const formOf = (h) => (h.match(/<form\b[\s\S]*?<\/form>/) || [''])[0];
const contactForm = formOf(contactHtml);
await check('form fields: timing is a <select name="timing"> of the contract\'s 4 options', () => {
  const s = (contactForm.match(/<select name="timing"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  const vals = [...s.matchAll(/<option value="([^"]*)">/g)].map((m) => m[1]);
  return vals.join('|') === '|0-3 months|3-6 months|6-12 months|just looking' || vals.join('|');
});
await check('form fields: buying or selling is two radio buttons named "side"', () => {
  const v = [...contactForm.matchAll(/<input type="radio" name="side" value="([^"]*)"/g)].map((m) => m[1]);
  return v.join('|') === 'Buying|Selling' || v.join('|');
});
await check('form fields: budget and beds are number inputs with the contract\'s min and max', () =>
  (/<input type="number" name="budget" inputmode="decimal" step="any" min="10000" max="50000000">/.test(contactForm)
    && /<input type="number" name="beds" inputmode="decimal" step="any" min="0" max="10">/.test(contactForm)) || contactForm.slice(0, 1500));
await check('form fields: area is a <select> of the site\'s areas (slug values from the rows)', () => {
  const s = (contactForm.match(/<select name="area"[^>]*>([\s\S]*?)<\/select>/) || [])[1] || '';
  return /<option value="alpha">Alpha<\/option><option value="beta">Beta<\/option>/.test(s) || s;
});
await check('form fields: the form holds no script and no on...= handler (it works with script off)', () =>
  (contactForm.length > 0 && !/<script\b/i.test(contactForm) && !/\son[a-z]+=/i.test(contactForm)) || 'script inside the form');
await check('form fields: a multi choice is tick boxes, a boolean is one tick "yes", a required select is required, values escaped', () => {
  const m = String(FL.renderField('wants', { type: 'choice', options: ['Pool', 'A "view"'], multi: true }));
  const b = String(FL.renderField('pre', { type: 'boolean', label: 'Pre-approved' }));
  const e = String(FL.renderField('t', { type: 'enum', options: ['x'], required: true }));
  return (/<input type="checkbox" name="wants" value="Pool">/.test(m) && m.includes('value="A &quot;view&quot;"') && !/type="radio"/.test(m)
    && /<input type="checkbox" name="pre" value="yes">/.test(b) && /<select name="t" required>/.test(e)) || [m, b, e].join('\n');
});
const gateIds = (h, o = {}) => G.checkPage({ html: h, path: o.path || '/contact/', origin: ORIGIN, kind: o.kind || 'page' }).map((x) => x.gate);
await check('gates: every built page and the 404 pass all gates', () => {
  for (const f of walk(GOOD).filter((x) => x.endsWith('.html'))) {
    const p = f === 'index.html' ? '/' : f === '404.html' ? '/404.html' : '/' + f.replace(/index\.html$/, '');
    const g = G.checkPage({ html: read(GOOD, f), path: p, origin: ORIGIN, kind: f === '404.html' ? '404' : 'page' });
    if (g.length) return `${f}: ${JSON.stringify(g)}`;
  }
  return true;
});
const mutatePage = [
  ['h1', 'a second <h1>', (h) => h.replace('</main>', '<h1>Second</h1></main>')],
  ['h1', 'no <h1>', (h) => h.replace(/<h1\b/, '<h2').replace('</h1>', '</h2>')],
  ['main', 'no <main>', (h) => h.replace(/<main\b/, '<div').replace('</main>', '</div>')],
  ['main', 'a second <main>', (h) => h.replace('</main>', '</main><main></main>')],
  ['title', 'a title of 61 characters', (h) => h.replace(/<title>[^<]*<\/title>/, `<title>${'x'.repeat(61)}</title>`)],
  ['title', 'an empty title', (h) => h.replace(/<title>[^<]*<\/title>/, '<title></title>')],
  ['title', 'a second <title>', (h) => h.replace('</head>', '<title>Another</title></head>')],
  ['description', 'an empty meta description', (h) => h.replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="">')],
  ['canonical', 'a second canonical', (h) => h.replace('</head>', `<link rel="canonical" href="${ORIGIN}/contact/"></head>`)],
  ['description', 'no meta description', (h) => h.replace(/<meta name="description"[^>]*>/, '')],
  ['canonical', 'a canonical that is not origin + path', (h) => h.replace(`<link rel="canonical" href="${ORIGIN}/contact/">`, `<link rel="canonical" href="${ORIGIN}/other/">`)],
  ['placeholder', 'a "{{" left in the page', (h) => h.replace('</main>', '{{left}}</main>')],
  ['placeholder', 'a "[client to" left in the page', (h) => h.replace('</main>', '<p>[client to confirm]</p></main>')],
  ['form', 'a form with no action', (h) => h.replace(' action="/api/lead"', '')],
  ['form', 'a form that is not post', (h) => h.replace('method="post"', 'method="get"')],
  ['img-alt', 'an <img> with no alt', (h) => h.replace('</main>', '<img src="/x.png" width="1" height="1"></main>')],
  ['heading-order', 'a skipped heading level', (h) => h.replace(/<\/h2>/, '</h2><h4>Skipped</h4>')],
];
for (const [gate, what, fn] of mutatePage) {
  await check(`gates: ${gate} is red on ${what}`, () => {
    const m = fn(contactHtml); if (m === contactHtml) throw new Error('the mutation changed nothing');
    const got = gateIds(m); return got.includes(gate) || `got [${got}]`;
  });
}
await check('gates: an <img alt=""> is not flagged (a decorative image is allowed)', () => gateIds(contactHtml.replace('</main>', '<img src="/x.png" alt="" width="1" height="1"></main>')).length === 0);
await check('gates: the build runs them: a design whose hero adds a second <h1> = exit 1, "BUILD STOPPED: gate", the page named, nothing written', () => {
  const d = variant((dir) => patch(join(dir, 'sections', 'hero.mjs'), '</section>', '<h1>Second</h1></section>'));
  const r = build({ design: d }); return (r.status === 1 && /BUILD STOPPED: gate h1 \/: /.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});

// ---------- 6b. the doorway gate: pages of one bound family must not be the same text with the place swapped (VE-P1) ----------
const fam = (path, bound, text, family = 'area-guide') => ({ path, family, bound, text });
const famGates = (ps) => FG.checkFamilies(ps);
const filler = (seed) => Array.from({ length: 40 }, (_, i) => `${seed}${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(' ');   // letters only: digits are masked
const frameOf = (place) => `Buying a home in ${place} starts with knowing the local market. Our team has helped many families settle in ${place} over the years. Schools, parks and quiet streets make ${place} a popular choice for buyers. Call us today to book a free consultation about homes in ${place}.`;
await check('doorway gate: the limits are a frame share of 0.20 and a sentence on 3 pages', () => (FG.FRAME_LIMIT === 0.20 && FG.SENTENCE_PAGES === 3) || `${FG.FRAME_LIMIT} ${FG.SENTENCE_PAGES}`);
await check('doorway gate: (a) three city pages on one shared frame fail, each pair named with its share to 3 decimals', () => {
  const ps = [['lakemoor', 'Lakemoor'], ['pine-crest', 'Pine Crest'], ['riverbend', 'Riverbend']].map(([s, n]) => fam(`/homes-in-${s}/`, [s, n], `${frameOf(n)} ${n} has its own story too.`));
  const g = famGates(ps).filter((x) => x.gate === 'family-frame');
  const named = (a, b) => g.some((x) => x.msg.startsWith(`/homes-in-${a}/ /homes-in-${b}/: frame share `) && /frame share (0|1)\.\d{3} /.test(x.msg));
  return (g.length === 3 && named('lakemoor', 'pine-crest') && named('lakemoor', 'riverbend') && named('pine-crest', 'riverbend')) || JSON.stringify(g);
});
await check('doorway gate: (b) three pages with their own text pass', () => {
  const g = famGates([fam('/a/', 'lakemoor', `Lakemoor sits on a cold glacial lake. ${filler('ka')}`), fam('/b/', 'pine-crest', `Pine Crest is a ridge of old timber homes. ${filler('kb')}`), fam('/c/', 'riverbend', `Riverbend grew up around a grain mill. ${filler('kc')}`)]);
  return g.length === 0 || JSON.stringify(g);
});
const shared = 'Every offer we write is checked by a licensed broker first.';
await check('doorway gate: (c) one sentence on 3 of 3 pages fails with its page count; on 2 of 3 it passes', () => {
  const three = famGates([fam('/a/', 'lakemoor', `${filler('ka')}. ${shared}`), fam('/b/', 'pine-crest', `${filler('kb')}. ${shared}`), fam('/c/', 'riverbend', `${filler('kc')}. ${shared}`)]);
  const two = famGates([fam('/a/', 'lakemoor', `${filler('ka')}. ${shared}`), fam('/b/', 'pine-crest', `${filler('kb')}. ${shared}`), fam('/c/', 'riverbend', filler('kc'))]);
  const ok3 = three.length === 1 && three[0].gate === 'family-sentence' && three[0].msg.startsWith('/a/ /b/ /c/: one sentence is on 3 of 3 pages of family area-guide') && three[0].msg.includes('licensed broker');
  return (ok3 && two.length === 0) || JSON.stringify({ three, two });
});
await check('doorway gate: (d) pages that differ only by the place name (and its slug form) are not distinct: masked, they fail', () => {
  const t = (n) => `${n} homes near ${n} parks. ${n} schools for ${n} kids. ${n} shops and ${n} cafes. Ask about ${n} today.`;
  const g = famGates([fam('/homes-in-lakemoor/', ['lakemoor', 'Lakemoor'], t('Lakemoor')), fam('/homes-in-pine-crest/', ['pine-crest', 'pine crest', 'Pine Crest'], t('Pine Crest'))]);
  return g.some((x) => x.gate === 'family-frame' && x.msg.startsWith('/homes-in-lakemoor/ /homes-in-pine-crest/: frame share 1.000 ')) || JSON.stringify(g);
});
await check('doorway gate: a pair at exactly 0.200 fails (the limit is inclusive)', () => {
  const g = famGates([fam('/a/', 'qqq', 'one two three four five alpha beta gamma delta'), fam('/b/', 'www', 'one two three four five kappa lambda sigma omega')]);
  return (g.length === 1 && g[0].msg.includes('frame share 0.200 ')) || JSON.stringify(g);
});
await check('doorway gate: (e) a family of one passes, and pages with no bound value are in no family', () => {
  const page = frameOf('Lakemoor');
  const g = famGates([fam('/a/', 'lakemoor', page), fam('/b/', null, page), fam('/c/', [], page), fam('/d/', 'riverbend', page, 'other-family')]);
  return g.length === 0 || JSON.stringify(g);
});
await check('doorway gate: the build\'s pages give the gate a bound page type as the family, masked by its slug, the slug with spaces and the bound row\'s name; forms and unbound pages left out', () => {
  const contract = { pageTypes: { 'area-guide': { bind: 'areas' } } };
  const cols = { areas: { titleField: 'name' } };
  const main = (n) => `<header>Site menu</header><main><h1>Homes in ${n}</h1><p>A guide.</p><form method="post"><label>Your name for the form</label></form></main>`;
  const ps = FG.familyPages([
    { kind: 'page', path: '/homes-in-st-clair/', type: 'area-guide', bind: 'st-clair', bound: { name: 'Saint Clair' }, html: main('Saint Clair') },
    { kind: 'page', path: '/contact/', type: 'contact', html: main('us') },
    { kind: 'item', path: '/listings/1-a-road/', type: 'listings', html: main('a road') },
  ], contract, cols);
  const p = ps[0] || {};
  return (ps.length === 1 && p.family === 'area-guide' && JSON.stringify(p.bound) === JSON.stringify(['st-clair', 'st clair', 'Saint Clair']) && p.text.includes('Homes in Saint Clair') && !/form|menu/.test(p.text)) || JSON.stringify(ps);
});
await check('doorway gate: (f) the build runs it: an export whose two area guides share one frame = exit 1, "BUILD STOPPED: gate family-frame" with both pages, nothing written', () => {
  const exp = clone(baseExport);
  for (const [s, n] of [['alpha', 'Alpha'], ['beta', 'Beta']]) rowOf(exp, 'pages', (d) => d.path === `/homes-in-${s}/`).data.sections.intro.body = frameOf(n);
  const r = build({ exp });
  return (r.status === 1 && /BUILD STOPPED: gate family-frame \/homes-in-alpha\/ \/homes-in-beta\/: frame share \d\.\d{3} /.test(r.stderr) && /gate failure\(s\); nothing was written/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 400)}`;
});
const RW = 'Equal housing opportunity: we follow every federal fair housing law.';
const RW_ENTRY = { text: RW, reason: 'Fair Housing: the brokerage requires this line word for word on every page' };
await check('doorway gate: required wording: a line on its allowlist passes on 3 of 3 pages; the same line without its entry fails family-sentence', () => {
  const ps = [fam('/a/', 'lakemoor', `${filler('ka')}. ${RW}`), fam('/b/', 'pine-crest', `${filler('kb')}. ${RW}`), fam('/c/', 'riverbend', `${filler('kc')}. ${RW}`)];
  const listed = FG.checkFamilies(ps, { allow: [RW_ENTRY] }), bare = FG.checkFamilies(ps);
  return (listed.length === 0 && bare.length === 1 && bare[0].gate === 'family-sentence' && bare[0].msg.includes('fair housing law')) || JSON.stringify({ listed, bare });
});
// three area guides (alpha, beta and a new gamma) with their own long text and the same required line
const longText = (seed) => Array.from({ length: 80 }, (_, i) => `${seed}${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(' ');
function threeGuides() {
  const exp = clone(baseExport);
  const alpha = rowOf(exp, 'pages', (d) => d.path === '/homes-in-alpha/');
  const gamma = clone(alpha); gamma.id = MAKE_EXPORT.uuidOf('page-gamma');
  Object.assign(gamma.data, { path: '/homes-in-gamma/', title: 'Homes in Gamma', seo: { title: 'Homes in Gamma: Demo A test listings', description: 'The Demo A guide to the town of Gamma, with no synthetic home listed yet. Used only to test the factory.' } });
  gamma.data.sections.intro.heading = 'Homes in Gamma';
  exp.rows.push(gamma);
  const area = clone(rowOf(exp, 'areas', (d) => d.slug === 'alpha')); area.id = MAKE_EXPORT.uuidOf('area-gamma');
  Object.assign(area.data, { name: 'Gamma', slug: 'gamma', intro: 'A third invented town.' });
  exp.rows.push(area);
  exp.contract.pages.push({ path: '/homes-in-gamma/', type: 'buyer-guide', bind: 'gamma' });
  for (const s of ['alpha', 'beta', 'gamma']) rowOf(exp, 'pages', (d) => d.path === `/homes-in-${s}/`).data.sections.intro.body = `${longText(s.slice(0, 2))}. ${RW}`;
  return exp;
}
const withWording = (list) => variant((d) => writeFileSync(join(d, 'required-wording.json'), JSON.stringify(list)));
await check('doorway gate: required wording through the build: the design lists the line = built; the same design without the list = exit 1, "BUILD STOPPED: gate family-sentence", nothing written', () => {
  const exp = threeGuides();
  const ok = build({ exp, design: withWording([RW_ENTRY]) });
  const bare = build({ exp, design: variant(() => {}) });
  return (ok.status === 0 && bare.status === 1 && /BUILD STOPPED: gate family-sentence \/homes-in-alpha\/ \/homes-in-beta\/ \/homes-in-gamma\/: one sentence is on 3 of 3 pages/.test(bare.stderr) && emptyOrMissing(bare.out))
    || `listed: exit ${ok.status} ${String(ok.stderr).slice(0, 300)} | bare: exit ${bare.status} ${String(bare.stderr).slice(0, 300)}`;
});
await check('doorway gate: a required-wording entry with no reason, or an empty one, stops the build ("BUILD STOPPED: design: ... has no reason", nothing written)', () => {
  const r1 = build({ design: withWording([{ text: RW }]) }), r2 = build({ design: withWording([{ text: RW, reason: ' ' }]) });
  const good = (r) => r.status === 1 && /BUILD STOPPED: design: required-wording\.json entry 1 has no reason/.test(r.stderr) && emptyOrMissing(r.out);
  return (good(r1) && good(r2)) || `exit ${r1.status} ${String(r1.stderr).slice(0, 200)} | exit ${r2.status} ${String(r2.stderr).slice(0, 200)}`;
});

// ---------- 6b2. the source gate: every figure carries an outbound source link in its own section (VE-P2, VE-PL row P2) ----------
// the audit (row A8) found 31 of 33 blog posts with numbers and no outbound link; a section is a <section> element, else the run from one <h2> to the next
const SRC_ORIGIN = 'https://preview.test-site-demo-a.pages.dev';
const FIG = 'Prices rose 12% in Tracy last year according to the county.';
const srcPage = (body) => `<header><a href="https://elsewhere.example.org/">a link outside main</a></header><main><h1>Market notes</h1>${body}</main>`;
const srcGates = (body, nap = []) => SG.checkSources({ html: srcPage(body), path: '/blog/market/', origin: SRC_ORIGIN, nap });
await check('source gate: its gate name is source-link', () => JSON.stringify(SG.SOURCE_GATES) === '["source-link"]' || JSON.stringify(SG.SOURCE_GATES));
await check('source gate: (a) a section with a figure and no outbound link fails; the message names the path, the heading, the count and the sentence', () => {
  const g = srcGates(`<h2>Tracy prices</h2><p>${FIG}</p>`);
  return (g.length === 1 && g[0].gate === 'source-link' && g[0].msg === `/blog/market/: section "Tracy prices" has 1 figure(s) and no source link (an outbound link in the same section): "${FIG}"`) || JSON.stringify(g);
});
await check('source gate: (a) a <section> element with no <h2> is named "(top)" and the sentence is cut to 80 characters', () => {
  const long = 'Prices rose 12% in Tracy last year according to the county, and the rise held through every single month of it.';
  const g = srcGates(`<section class="hero"><p>${long}</p></section>`);
  return (g.length === 1 && g[0].msg.includes('section "(top)" has 1 figure(s)') && g[0].msg.endsWith(`"${long.slice(0, 80)}"`)) || JSON.stringify(g);
});
await check('source gate: (b) the same section with an outbound link in it passes', () => {
  const g = srcGates(`<h2>Tracy prices</h2><p>${FIG} <a href="https://county.example.gov/report">County report</a></p>`);
  return g.length === 0 || JSON.stringify(g);
});
await check('source gate: (b2) a figure sentence wrapped across a source newline is one sentence: refused with no link, passes with one', () => {
  const wrapped = 'Prices rose 12%\nin Tracy last year according to the county.';
  const bad = srcGates(`<h2>Tracy prices</h2><p>${wrapped}</p>`);
  const one = srcGates(`<h2>Tracy prices</h2><p>${wrapped.replace('\n', ' ')}</p>`);
  const ok = srcGates(`<h2>Tracy prices</h2><p>${wrapped} <a href="https://county.example.gov/report">County report</a></p>`);
  return (bad.length === 1 && bad[0].gate === 'source-link' && one.length === 1 && ok.length === 0) || JSON.stringify({ bad, one, ok });
});
await check('source gate: (c) an outbound link in another section (or outside <main>) does not count', () => {
  const byH2 = srcGates(`<h2>Tracy prices</h2><p>${FIG}</p><h2>Sources</h2><p><a href="https://county.example.gov/report">County report</a></p>`);
  const bySection = srcGates(`<section><h2>Tracy prices</h2><p>${FIG}</p></section><section><h2>Sources</h2><p><a href="https://county.example.gov/report">County report</a></p></section>`);
  return (byH2.length === 1 && byH2[0].msg.includes('section "Tracy prices"') && bySection.length === 1 && bySection[0].msg.includes('section "Tracy prices"')) || JSON.stringify({ byH2, bySection });
});
await check('source gate: (d) a phone, the site\'s address, an <address>, a year alone, a date, a time and a list ordinal are not figures', () => {
  const nap = SG.napOf({ phone: '(555) 555-0100', address: { street: '1 Demo Way', city: 'Alpha', region: 'ST', postalCode: '00000' } });
  const napLine = '<p>Visit our office at 1 Demo Way, Alpha, ST 00000 on any weekday.</p>';
  const g = srcGates(`<h2>About us</h2><p>Call us any day at (555) 555-0100 to book a showing.</p>${napLine}<address>12 Elm Street, Tracy, CA 95376 is where we meet each client</address>
<p>We opened our first office in this town in 2009 with a few agents.</p><p>The open house is on March 3, 2025 at the old mill.</p><p>The next open house starts at 10:30 am on the square.</p>
<ol><li>1. Walk the street at night before you make any offer.</li><li>2) Ask the neighbours about the noise on the weekend.</li></ol>`, nap);
  const noNap = srcGates(`<h2>About us</h2>${napLine}`);
  return (g.length === 0 && noNap.length === 1) || JSON.stringify({ g, noNap });
});
await check('source gate: (e) a link to the site\'s own pages (relative or absolute), tel: and mailto: are not sources', () => {
  const g = srcGates(`<h2>Tracy prices</h2><p>${FIG} <a href="/market-report/">our report</a> <a href="${SRC_ORIGIN}/blog/">our blog</a> <a href="tel:5555550100">call</a> <a href="mailto:info@example.com">mail</a></p>`);
  return (g.length === 1 && g[0].msg.includes('section "Tracy prices"')) || JSON.stringify(g);
});
// review of VE-P2: a time needs a word end ("40 amazing deals" is a claim, not "40 am"); a phone with a country code is a phone
await check('source gate: (d2) a number before a word that starts with am or pm is still a figure', () => {
  const g = srcGates('<h2>Our year</h2><p>Our team closed 40 amazing deals in the county last spring.</p><h2>Plans</h2><p>We plan 12 pmi free loans for buyers in the county.</p>');
  return (g.length === 2 && g[0].msg.includes('section "Our year"') && g[1].msg.includes('section "Plans"')) || JSON.stringify(g);
});
await check('source gate: (d3) a phone written with the country code (+1 (555) 555-0100, 1-555-555-0100, +1 555 555 0100) is not a figure', () => {
  const g = srcGates('<h2>Call us</h2><p>Call our office at +1 (555) 555-0100 for a free valuation.</p><p>Or call the desk at 1-555-555-0100 on any weekday.</p><p>Our team line is +1 555 555 0100 for any buyer.</p>');
  return g.length === 0 || JSON.stringify(g);
});
await check('source gate: (f) the build runs it: a home page intro with one uncited figure = exit 1, "BUILD STOPPED: gate source-link /: section ...", nothing written', () => {
  const exp = clone(baseExport);
  rowOf(exp, 'pages', (d) => d.path === '/').data.sections.intro.body = FIG;
  const r = build({ exp });
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: gate source-link /: section "About Demo A" has 1 figure(s) and no source link') && /gate failure\(s\); nothing was written/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${String(r.stderr).slice(0, 400)}`;
});
// fix 1 of VE-P2 (head ruling on review FOUND 4 and 5): listing records are out of scope; a year, a date, hours and a short phone are read narrowly; own links never source
const LCOLS = { listings: { schemaType: 'RealEstateListing' }, areas: { schemaType: 'Place' }, posts: { schemaType: 'BlogPosting' }, testimonials: { schemaType: 'Review' } };
const HEAD90 = { heading: { type: 'text', required: true, max: 90 } };
const LCONTRACT = { pageTypes: { 'listings-index': { sections: [{ id: 'intro', kind: 'fields', fields: HEAD90 }, { id: 'for-sale', kind: 'feed', accepts: 'listings' }, { id: 'sold', kind: 'feed', accepts: 'listings' }] },
  'home-a': { sections: [{ id: 'hero', kind: 'fields', fields: { ...HEAD90, lead: { type: 'text', max: 300 } } }, { id: 'feed', kind: 'feed', accepts: 'listings' }] },
  home: { sections: [{ id: 'intro', kind: 'fields' }, { id: 'l', kind: 'feed', accepts: 'listings' }, { id: 'a', kind: 'feed', accepts: 'areas' }] },
  neighborhood: { bind: 'areas', sections: [{ id: 'intro', kind: 'fields' }, { id: 'l', kind: 'feed', accepts: 'listings' }] }, about: { sections: [{ id: 'bio', kind: 'fields' }] } } };
const LISTED = 'This 3 bed, 2 bath home is listed at $450,000.';
await check('source gate: (g) LISTING_TYPES names the records of a thing for sale or rent', () => JSON.stringify(SG.LISTING_TYPES) === JSON.stringify(['RealEstateListing', 'Product', 'Offer', 'Vehicle', 'Car', 'Accommodation', 'Residence', 'House', 'SingleFamilyResidence', 'Apartment']) || JSON.stringify(SG.LISTING_TYPES));
await check('source gate: (g) a listing item page and a listing list page are skipped; an areas (Place) item page, a post, the home (also one whose only feed is listings) and a bound area page stay gated', () => {
  const gated = (p) => (SG.listingPage(p, LCONTRACT, LCOLS) ? [] : srcGates('<h2>About this home</h2><p>' + LISTED + '</p>'));
  const r = { listing: gated({ kind: 'item', collection: 'listings' }), list: gated({ kind: 'page', type: 'listings-index' }), area: gated({ kind: 'item', collection: 'areas' }),
    post: gated({ kind: 'item', collection: 'posts' }), home: gated({ kind: 'page', type: 'home' }), homeA: gated({ kind: 'page', type: 'home-a' }), hood: gated({ kind: 'page', type: 'neighborhood' }), about: gated({ kind: 'page', type: 'about' }) };
  return (r.listing.length === 0 && r.list.length === 0 && r.area.length === 1 && r.post.length === 1 && r.home.length === 1 && r.homeA.length === 1 && r.hood.length === 1 && r.about.length === 1) || JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.length])));
});
await check('source gate: (g) through the build: a listing description with "3 bed, 2 bath ... $450,000" builds (exit 0)', () => {
  const exp = clone(baseExport);
  rowOf(exp, 'listings', (d) => d.slug === '12-alpha-lane').data.description = LISTED;
  const r = build({ exp });
  return r.status === 0 || 'exit ' + r.status + ' ' + String(r.stderr).slice(0, 400);
});
await check('source gate: (h) a 19xx/20xx number is a year only after in, since, by, from, until, of, a month or the copyright sign, or as 2019-2024 or (2024)', () => {
  const figs = ['We have sold 2000 homes across the county since we opened.', 'The average home here is 1950 square feet in size.'];
  const years = ['We opened our first office in 2009 with a few agents.', 'Our team has served buyers here since 1998 without a break.', 'Every page on this site is © 2024 by the agency.',
    'The team topped the county sales list 2019-2024 in a row.', 'The county housing report (2024) is the latest one out.', 'Our second office opened in March 2021 near the mill.', 'The new rules apply from 2025 to every agent here.'];
  const bad = [...figs.filter((s) => !SG.isFigure(s)), ...years.filter((s) => SG.isFigure(s))];
  return bad.length === 0 || JSON.stringify(bad);
});
await check('source gate: (i) month + number is a date only for 1-31 not followed by a plural word or a unit', () => {
  const figs = ['In March 25 homes sold in Tracy, a record for the county.', 'By June 40 agents had joined the county board this year.', 'In May 12 sq ft of storage was added to each unit here.'];
  const dates = ['On March 25 we opened our second office in Tracy.', 'The open house is on May 3 at the old mill.', 'Our office closed on June 30 was a quiet day for us.'];
  const bad = [...figs.filter((s) => !SG.isFigure(s)), ...dates.filter((s) => SG.isFigure(s))];
  return bad.length === 0 || JSON.stringify(bad);
});
await check('source gate: (j) a link to the own domain under any subdomain (www included) or to the business\'s own profiles is not a source; a county or government link is', () => {
  const one = (origin, href, extra = {}) => SG.checkSources({ html: srcPage('<h2>Tracy prices</h2><p>' + FIG + ' <a href="' + href + '">link</a></p>'), path: '/blog/market/', origin, ...extra }).length;
  const r = { www: one('https://demo-a.example', 'https://www.demo-a.example/blog/'), apex: one('https://www.demo-a.example', 'https://demo-a.example/about/'),
    sub: one('https://demo-a.example', 'https://blog.demo-a.example/'), domain: one(SRC_ORIGIN, 'https://www.demo-a.example/', { domains: ['demo-a.example'] }),
    profile: one(SRC_ORIGIN, 'https://www.zillow.com/profile/demo-a/reviews', { profiles: ['https://www.zillow.com/profile/demo-a'] }),
    otherProfile: one(SRC_ORIGIN, 'https://www.zillow.com/research/data/', { profiles: ['https://www.zillow.com/profile/demo-a'] }),
    county: one('https://demo-a.example', 'https://www.sjgov.org/assessor'), gov: one('https://demo-a.example', 'https://www.census.gov/quickfacts/tracycitycalifornia'),
    lookalike: one('https://demo-a.example', 'https://notdemo-a.example/') };
  return (r.www === 1 && r.apex === 1 && r.sub === 1 && r.domain === 1 && r.profile === 1 && r.otherProfile === 0 && r.county === 0 && r.gov === 0 && r.lookalike === 0) || JSON.stringify(r);
});
await check('source gate: (j) through the build: a link to the client\'s own profile (settings socials) is not a source', () => {
  const exp = clone(baseExport);
  rowOf(exp, 'pages', (d) => d.path === '/').data.sections.intro.body = '<p>' + FIG + ' <a href="https://www.zillow.com/profile/demo-a">our reviews</a></p>';
  rowOf(exp, 'settings').data.socials = [{ network: 'zillow', url: 'https://www.zillow.com/profile/demo-a' }];
  const r = build({ exp });
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: gate source-link /: section "About Demo A" has 1 figure(s)')) || 'exit ' + r.status + ' ' + String(r.stderr).slice(0, 400);
});
await check('source gate: (k) opening hours (9 to 5, 9am-5pm, Mon-Fri 9-5) and a 7-digit local phone are not figures; a range of a quantity still is', () => {
  const not = ['Our office is open 9 to 5 on every weekday.', 'The front desk is staffed 9am-5pm for walk in visits.', 'Showings run Mon-Fri 9-5 at the Tracy office.',
    'The open house runs from 10 to 2 on Saturday at the mill.', 'Call our office at 555-0100 for a free valuation today.'];
  const figs = ['Prices rose 3 to 5 percent in Tracy this spring.', 'Homes here run 400-1200 square feet in size.', 'We sold 400-1200 homes in the county over time.'];
  const bad = [...figs.filter((s) => !SG.isFigure(s)), ...not.filter((s) => SG.isFigure(s))];
  return bad.length === 0 || JSON.stringify(bad);
});

// ---------- 6b3. the phrase gate: a machine phrase on a page stops the build (VE-P6, VE-PL row P6) ----------
// the audit (row A7) found 19 of 33 blog posts opening with "Let's dive in."; the list is lib/machine-phrases.json (phrase and source)
const phr = (body, allow) => PG.checkPhrases({ html: `<header><p>Let's dive in</p></header><main>${body}</main>`, path: '/blog/post/', allow });
await check('phrase gate: its gate name is machine-phrase', () => JSON.stringify(PG.PHRASE_GATES) === '["machine-phrase"]' || JSON.stringify(PG.PHRASE_GATES));
await check('phrase gate: the list file holds only phrases of 2+ words, each with a source', () => {
  const list = JSON.parse(readFileSync(join(FACTORY, 'lib', 'machine-phrases.json'), 'utf8'));
  const bad = list.filter((e) => !(typeof e.phrase === 'string' && e.phrase.trim().split(/\s+/).length >= 2 && e.phrase === e.phrase.toLowerCase() && typeof e.source === 'string' && e.source.length > 8));
  return (list.length >= 5 && list.some((e) => e.phrase === "let's dive in") && bad.length === 0) || JSON.stringify(bad);
});
await check('phrase gate: (a) a post with "Let\'s dive in." fails; the message names the path, the phrase, the count and the sentence cut to 80', () => {
  const s = "Let's dive in and look at what a mortgage broker does for the buyers in Tracy every single week of the year.";
  const g = phr(`<h1>Post</h1><p>${s}</p>`);
  return (g.length === 1 && g[0].gate === 'machine-phrase' && g[0].msg === `/blog/post/: machine phrase "let's dive in" x1: "${s.slice(0, 80)}"`) || JSON.stringify(g);
});
await check('phrase gate: (a2) the count is the count on the page, case aside', () => {
  const g = phr('<p>Let\'s dive in. Later on: LET\'S DIVE IN again.</p>');
  return (g.length === 1 && g[0].msg.includes('x2:')) || JSON.stringify(g);
});
await check('phrase gate: (b) a curly apostrophe (Let\u2019s dive in, &rsquo;) fails the same', () => {
  const a = phr('<p>Let\u2019s dive in.</p>'), b = phr('<p>Let&rsquo;s dive in.</p>'), c = phr('<p>Let&#39;s  dive\n in.</p>');
  return (a.length === 1 && b.length === 1 && c.length === 1) || JSON.stringify({ a, b, c });
});
await check('phrase gate: (c) "let\'s dive into the numbers" passes: a phrase matches whole words only', () => {
  const g = phr("<p>Let's dive into the numbers. Outlets dive in value. Let's dive inward.</p>");
  return g.length === 0 || JSON.stringify(g);
});
await check('phrase gate: (d) a phrase split by <b> or <a> inside one <p> fails; across two <p>, <li> or <br> it passes', () => {
  const inline = phr("<p>Let's <b>dive</b> <a href=\"/x/\">in</a> now.</p>"), p2 = phr("<p>Let's dive</p><p>in the pool.</p>"), li = phr("<ul><li>Let's dive</li><li>in</li></ul>"), br = phr("<p>Let's dive<br>in</p>");
  return (inline.length === 1 && p2.length === 0 && li.length === 0 && br.length === 0) || JSON.stringify({ inline, p2, li, br });
});
await check('phrase gate: only <main> is read, and a form in it is not', () => {
  const g = PG.checkPhrases({ html: "<header><p>Let's dive in</p></header><main><p>Plain text.</p><form><label>Let's dive in</label></form></main><footer>Let's dive in</footer>", path: '/x/' });
  return g.length === 0 || JSON.stringify(g);
});
await check('phrase gate: (e) a phrase inside a design.requiredWording text is not counted; the same phrase elsewhere on the page still is', () => {
  const W = [{ text: "Let's dive in to our free guide.", reason: 'the brand line' }];
  const ok = phr("<p>Let's dive in to our free guide.</p>", W), both = phr("<p>Let\u2019s dive in to our free guide.</p><p>Now let's dive in again.</p>", W), bare = phr("<p>Let's dive in to our free guide.</p>");
  return (ok.length === 0 && both.length === 1 && both[0].msg.includes('x1:') && bare.length === 1) || JSON.stringify({ ok, both, bare });
});
await check('phrase gate: (e3) a curly apostrophe in the allowed text matches the straight one on the page', () => {
  const g = phr("<p>Let's dive in to our free guide.</p>", [{ text: 'Let\u2019s dive in to our free guide.', reason: 'the brand line' }]);
  return g.length === 0 || JSON.stringify(g);
});
await check('phrase gate: a stock phrase from the Wikipedia list (it is important to note) fails', () => {
  const g = phr('<p>It is important to note that rates move.</p>');
  return (g.length === 1 && g[0].msg.includes('"important to note"')) || JSON.stringify(g);
});
await check('phrase gate: (f) the build runs it: a home page intro holding "Let\'s dive in" = exit 1, "BUILD STOPPED: gate machine-phrase /: ...", nothing written', () => {
  const exp = clone(baseExport);
  rowOf(exp, 'pages', (d) => d.path === '/').data.sections.intro.body = "<p>Let's dive in to the market for homes in Alpha.</p>";
  const r = build({ exp });
  return (r.status === 1 && r.stderr.includes('BUILD STOPPED: gate machine-phrase /: machine phrase "let\'s dive in" x1: ') && /gate failure\(s\); nothing was written/.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${String(r.stderr).slice(0, 400)}`;
});
await check('phrase gate: (e2) through the build: the design lists the wording = built', () => {
  const exp = clone(baseExport);
  const line = "Let's dive in to the market for homes in Alpha.";
  rowOf(exp, 'pages', (d) => d.path === '/').data.sections.intro.body = '<p>' + line + '</p>';
  const r = build({ exp, design: withWording([{ text: line, reason: 'test: wording the design requires' }]) });
  return r.status === 0 || `exit ${r.status} ${String(r.stderr).slice(0, 300)}`;
});

// ---------- 6c. tenant rich text and the design gate (E18, audit H2-13) ----------
// the home row's sections.intro.body carries each input; the strings are copied from contracts/test/run.mjs
const RICH_OK = '<h2>A</h2><p>Plain &amp; <strong>bold</strong>, <em>stress</em>, 3 > 2: <a href="https://example.com/a?b=1&amp;c=2">web</a> <a href="http://example.com/">old</a> <a href="mailto:x@example.com">mail</a> <a href="tel:+1 (555) 010-0000">call</a> <a href="/contact/">here</a> <a class="ul" href="../one-two/">up</a> <a class="ul" href="../../one/two-three/">up two</a>. <span class="ph">blank to fill</span> <span class="prov">from the old site</span></p><h3>B</h3><ul><li>one</li></ul><ol><li>two</li></ol>';
const ENCODED = ['&lt;script&gt;alert(1)&lt;/script&gt;', '&#60;script&#62;alert(1)&#60;/script&#62;', '&lt;p onclick=&quot;alert(1)&quot;&gt;x&lt;/p&gt;',
  '&lt;a href=&quot;javascript:alert(1)&quot;&gt;x&lt;/a&gt;', '&lt;p style=&quot;background:url(x)&quot;&gt;x&lt;/p&gt;', '&lt;img src=&quot;x&quot; onerror=&quot;alert(1)&quot;', '\uFF1Cscript\uFF1Ealert(1)\uFF1C/script\uFF1E'];
const homeBody = (body) => { const e = clone(baseExport); rowOf(e, 'pages', (d) => d.path === '/').data.sections.intro.body = body; return e; };
await check('rich text: a script, an event attribute, a javascript: link, a style with url( or an unclosed tag in the home intro stops the build (I-RICHTEXT, the row named, nothing written)', () => {
  const home = rowOf(baseExport, 'pages', (d) => d.path === '/');
  for (const a of ['<script>alert(1)</script>', '<p onclick="alert(1)">x</p>', '<p &#111;nclick="alert(1)">x</p>', '<a href="javascript:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>',
    '<p style="background:url(https://x.test/a.png)">x</p>', '<p style="background:url&#40;https://x.test/a.png&#41;">x</p>', '<img src="x" onerror="alert(1)"']) {
    const r = build({ exp: homeBody(`Text ${a} more`) });
    if (!(r.status === 1 && r.stderr.includes(`${home.id} I-RICHTEXT sections.intro.body `) && emptyOrMissing(r.out))) return `${a}: exit ${r.status} ${r.stderr.slice(0, 200)}`;
  }
  return true;
});
await check('rich text: the entity-encoded forms and a look-alike of < print as text in one paragraph; no tag in <main> is theirs', () => {
  // VE-P2: the strings hold a digit (alert(1)), so the source gate wants an outbound link in the same section: the body carries one after the paragraph
  const r = build({ exp: homeBody(`<p>${ENCODED.join(' ')}</p><p><a href="https://example.com/">Source</a></p>`) }); const h = r.status === 0 ? read(r.out, 'index.html') : '';
  const main = (h.match(/<main\b[^>]*>([\s\S]*)<\/main>/) || [])[1] || '';
  return (main.includes(`<p>${ENCODED.join(' ')}</p>`) && !(main.match(/<[^>]*>/g) || []).some((t) => /^<(script|img|style)\b|\son[a-z]+=|javascript:|style=/i.test(t))) || `exit ${r.status} ${r.stderr.slice(0, 200)} ${main.slice(0, 300)}`;
});
await check('rich text: both launches\' tag, class and link shapes print byte for byte', () => {
  const r = build({ exp: homeBody(RICH_OK) }); return (r.status === 0 && read(r.out, 'index.html').includes(RICH_OK)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('rich text: plain text through rich() is the page it was (the design printing <p>${...}</p> escaped builds the same files, byte for byte)', () => {
  const d = variant((dir) => { patch(join(dir, 'sections', 'intro.mjs'), '${rich(data.body)}', '<p>${data.body}</p>'); patch(join(dir, 'item', 'listings.mjs'), '${rich(row.description)}', '<p>${row.description}</p>'); });
  const r = build({ design: d }); const fa = walk(GOOD), fb = r.status === 0 ? walk(r.out) : [];
  return (JSON.stringify(fa) === JSON.stringify(fb) && fa.every((f) => readFileSync(join(GOOD, f)).equals(readFileSync(join(r.out, f))))) || `exit ${r.status} ${r.stderr.slice(0, 200)}`;
});
await check('rich text: a value rich() refuses stops the build ("BUILD STOPPED: render: rich text refused", nothing written)', () => {
  const d = variant((dir) => { const f = join(dir, 'sections', 'hero.mjs'); patch(f, 'import { html }', 'import { html, rich }'); patch(f, '<h1>${data.heading}</h1>', '<h1>${rich(data.heading)}</h1>'); });
  const e = clone(baseExport); rowOf(e, 'pages', (x) => x.path === '/').data.sections.hero.heading = 'Hi <script>alert(1)</script>';
  const r = build({ exp: e, design: d }); return (r.status === 1 && /BUILD STOPPED: render: rich text refused: /.test(r.stderr) && emptyOrMissing(r.out)) || `exit ${r.status} ${r.stderr.slice(0, 300)}`;
});
await check('design gate: a value passed to raw(), a renamed raw or {{{...}}} in a design .html file stops the build ("BUILD STOPPED: design: ... prints a value raw", nothing written)', () => {
  const edits = [
    (dir) => { const f = join(dir, 'sections', 'intro.mjs'); patch(f, 'import { html, rich }', 'import { html, raw }'); patch(f, '${rich(data.body)}', '${raw(data.body)}'); },
    (dir) => { const f = join(dir, 'sections', 'hero.mjs'); patch(f, 'import { html }', 'import { html, raw }'); patch(f, '<h1>${data.heading}</h1>', '<h1>${raw(`<b>${data.heading}</b>`)}</h1>'); },
    (dir) => { const f = join(dir, 'sections', 'hero.mjs'); patch(f, 'import { html }', 'import { html, raw as r }'); patch(f, '<h1>${data.heading}</h1>', '<h1>${r(data.heading)}</h1>'); },
    (dir) => writeFileSync(join(dir, 'sections', 'intro.html'), '<p>{{{body}}}</p>\n'),
  ];
  for (const [i, edit] of edits.entries()) {
    const r = build({ design: variant(edit) });
    if (!(r.status === 1 && /BUILD STOPPED: design: .*prints a value raw/.test(r.stderr) && emptyOrMissing(r.out))) return `variant ${i + 1}: exit ${r.status} ${r.stderr.slice(0, 300)}`;
  }
  return true;
});
await check('jsonScript: a value can never close its <script> block ("<" is written \\u003c) and JSON.parse gives it back', () => {
  const v = '</script><script>alert(1)</script>'; const s = String(H.jsonScript({ a: v }));
  return (!s.includes('<') && JSON.parse(s).a === v) || s;
});
await check('rich text: no value (undefined, null) is an empty paragraph, never "undefined"', () => (String(H.rich(undefined)) === '<p></p>' && String(H.rich(null)) === '<p></p>') || `${H.rich(undefined)} ${H.rich(null)}`);
await check('design gate: a section, item or shell module that returns a plain string stops the build ("BUILD STOPPED: render: ... returned a plain string", nothing written)', () => {
  for (const f of [['sections', 'hero.mjs'], ['item', 'listings.mjs'], ['shell.mjs']]) {
    const r = build({ design: variant((dir) => patch(join(dir, ...f), 'return html`', 'return `')) });
    if (!(r.status === 1 && /BUILD STOPPED: render: .*returned a plain string/.test(r.stderr) && emptyOrMissing(r.out))) return `${f.join('/')}: exit ${r.status} ${r.stderr.slice(0, 300)}`;
  }
  return true;
});

// ---------- 7. the audit engine judges the output ----------
const auditGood = AUDIT.audit(GOOD, PREVIEW);
await check('audit: the good build has 0 FAIL on the whole dist (every line PASS or WARN, ENV-001 PASS: the preview build carries noindex, plus the one SKIP PMP-001 no --prompt-coverage)', () => (auditGood.exit === 0 && fails(auditGood).length === 0 && auditGood.lines.every((l) => /^(PASS|WARN) /.test(l) || l.startsWith('SKIP PMP-001 / no --prompt-coverage')) && auditGood.lines.filter((l) => /ENV-001/.test(l)).length > 0 && auditGood.lines.filter((l) => /ENV-001/.test(l)).every((l) => /^PASS ENV-001 /.test(l)) && auditGood.lines.filter((l) => /PMP-001/.test(l)).length === 1) || auditGood.lines.filter((l) => !l.startsWith('PASS')).join('\n'));
await check('audit: the live build has 0 FAIL too', () => { const r = AUDIT.audit(live.out, PRODUCTION); return (r.exit === 0 && fails(r).length === 0) || r.lines.filter((l) => !l.startsWith('PASS')).join('\n'); });
const forced = build({ extra: ['--force-fail', 'heading'] });
await check('force-fail heading: the build says FORCED FAILURE: heading and succeeds (the factory skipped its own heading check)', () => (forced.status === 0 && /^FORCED FAILURE: heading$/m.test(forced.stdout)) || `exit ${forced.status} ${forced.stdout} ${forced.stderr}`);
await check('force-fail heading: the audit engine reports a MET-003 FAIL on /contact/ with a line number', () => {
  const r = AUDIT.audit(forced.out, PREVIEW); const f = r.findings.find((x) => x.rule === 'MET-003' && x.status === 'FAIL');
  return (r.exit === 1 && f && f.page === '/contact/' && Number.isInteger(f.line) && r.lines.some((l) => /^FAIL MET-003 \/contact\/:\d+ /.test(l))) || r.lines.filter((l) => !l.startsWith('PASS')).join('\n');
});
await check('force-fail heading: only the contact page differs from the normal build', () => {
  const a = walk(GOOD), b = walk(forced.out); if (JSON.stringify(a) !== JSON.stringify(b)) return 'file lists differ';
  return a.filter((f) => !readFileSync(join(GOOD, f)).equals(readFileSync(join(forced.out, f)))).join() === 'contact/index.html' || 'more than the contact page differs';
});
await check('force-fail: any other value is a usage error (exit 2)', () => build({ extra: ['--force-fail', 'title'] }).status === 2);
await check('force-fail heading: the factory heading check itself is red on that page (the gate is the one skipped)', () => gateIds(read(forced.out, 'contact/index.html')).includes('heading-order') || 'heading-order not red');
// the audit keeps its own copy of the search card's minimums (tools/audit has no import out of itself, so contracts/seo-limits.json cannot be shared):
// this is the tie. SE-202 must start to fail at exactly the numbers the contract file holds, for en and for each of zh, ja and ko.
await check('seo limits: SE-202 flips exactly at the numbers contracts/seo-limits.json holds', async () => {
  const lim = JSON.parse(readFileSync(join(UNDER, 'contracts', 'seo-limits.json'), 'utf8'));
  const se = await load(REPO, 'tools/audit/checks/se-202.mjs');
  const found = (lang, title, description) => se.run({ pageList: [{ path: '/', lang, titles: [{ inHead: true, text: title, line: 1 }], descriptions: [{ inHead: true, text: description, line: 1 }] }] });
  for (const [lang, key] of [['en', 'min'], ['zh', 'minCjk'], ['ja-JP', 'minCjk'], ['ko', 'minCjk']]) {
    for (const kind of ['title', 'description']) {
      const min = lim[kind][key];
      // each field gets its own text, the other one long enough, or one call would return two findings
      const at = (n) => (kind === 'title' ? found(lang, 'x'.repeat(n), 'x'.repeat(100)) : found(lang, 'x'.repeat(40), 'x'.repeat(n)));
      const under = at(min - 1), enough = at(min);
      if (!(under.length === 1 && under[0].what.includes(`at least ${min}`))) return `${lang} ${kind}: ${min - 1} characters gave ${JSON.stringify(under.map((f) => f.what))}, wanted one finding with "at least ${min}"`;
      if (enough.length !== 0) return `${lang} ${kind}: ${min} characters gave ${JSON.stringify(enough.map((f) => f.what))}, wanted none`;
    }
  }
  return true;
});

// ---------- 8. the test site is what the brief says ----------
await check('site: the four collections the seed command uses keep its keys in the resolved contract (kind, member access, ownerField)', () => {
  const cols = V.mergeCore(JSON.parse(readFileSync(join(SITE, 'contract.json'), 'utf8')));
  const want = SEED.TEST_CONTRACT.collections;
  const literal = { team: ['collection', 'own', 'self'], listings: ['collection', 'own', 'agent'], settings: ['singleton', 'none', undefined], leads: ['inbox', 'own', 'owner'] };
  for (const k of ['team', 'listings', 'settings', 'leads']) {
    const c = cols[k], w = want[k]; const [kind, member, owner] = literal[k];
    if (!(c.kind === w.kind && c.access.member === w.access.member && c.ownerField === w.ownerField)) return `${k} differs from the seed's TEST_CONTRACT`;
    if (!(c.kind === kind && c.access.member === member && c.ownerField === owner)) return `${k} differs from the brief`;
  }
  return true;
});
await check('site: contract.json equals what make-contract.mjs generates from plan/', () => JSON.stringify(MAKE_CONTRACT.makeContract()) === JSON.stringify(JSON.parse(readFileSync(join(SITE, 'contract.json'), 'utf8'))) || 'contract.json is stale: run node sites/test-demo-a/make-contract.mjs');
await check('site: the contract is valid and the team row is "Agent One" (as the seed writes it)', () => {
  const rows = JSON.parse(readFileSync(join(SITE, 'rows.json'), 'utf8'));
  return (V.validateContract(JSON.parse(readFileSync(join(SITE, 'contract.json'), 'utf8'))).length === 0 && rows.some((r) => r.collection === 'team' && r.data.name === 'Agent One')) || 'wrong';
});
await check('site: the committed export fixture equals what make-export.mjs generates from contract.json + rows.json', () => JSON.stringify(MAKE_EXPORT.makeExport(), null, 1) === readFileSync(FIXTURE, 'utf8').trimEnd() || 'the fixture is stale: run node factory/test/make-export.mjs');
await check('site: the export names the seeded site A and workspace A', () => {
  const e = baseExport; return (e.site.id === 'aaaaaaaa-0000-0000-0000-00000000517e' && e.site.deploy_target === 'test-site-demo-a' && e.site.preview_host === 'demo-a.preview.test' && e.site.state === 'preview'
    && e.workspace.id === 'aaaaaaaa-0000-0000-0000-000000000000' && e.workspace.slug === 'test-demo-a' && e.contract.collections.team.kind === 'collection') || JSON.stringify(e.site);
});
await check('render (B15): lib/render.mjs and what it imports use no node: module but contracts/validate.mjs (its command line; the dashboard worker stubs it)', () => {
  const seen = new Set(), bad = [], walk = (file) => { if (seen.has(file)) return; seen.add(file);
    for (const [, to] of readFileSync(file, 'utf8').matchAll(/^import [^'"]*['"]([^'"]+)['"]/gm)) if (to.startsWith('node:')) { if (file !== join(UNDER, 'contracts', 'validate.mjs')) bad.push(`${relative(UNDER, file)}: ${to}`); } else if (to.startsWith('.')) walk(resolve(dirname(file), to)); };
  walk(join(FACTORY, 'lib', 'render.mjs'));
  return (bad.length === 0 && seen.size >= 6) || `node imports: ${bad.join(', ')} (${seen.size} files)`;
});

// ---------- done ----------
for (const d of variants) rmSync(d, { recursive: true, force: true });
for (const d of made) rmSync(d, { recursive: true, force: true });
if (failed) { console.log(`FAILED: ${failed} of ${passed + failed} checks failed`); process.exit(1); }
console.log(`OK: ${passed} of ${passed + failed} checks passed`);
