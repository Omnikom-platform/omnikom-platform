// The core build machine: plan and words in, checked site out (SEAMS sections 4, 5, 7, 8, 9).
//   node build.mjs --out DIR [--live]        exit 0 built, 1 stopped ("BUILD STOPPED: GATE-ID message"), 2 usage
// root = the generator folder: client/site.json (the plan), client/words, client/facts.json, client/tokens.css,
// client/style.css, client/media, core/templates, core/assets, CORE.lock.json. Nothing here imports from outside core/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, loadPartials } from './lib/render.mjs';
import { Stop, stop } from './lib/stop.mjs';
import { verifyLock, lockVersion } from './lib/lock.mjs';
import { expandRoutes, collectionEntries } from './lib/routes.mjs';
import { KINDS } from './lib/types.mjs';
import { wordsName, parseWords } from './lib/words.mjs';
import { siteView, menusFor, pageView, makeIndex, val, markAreaOption, phoneLinker } from './lib/view.mjs';
import { localize } from './lib/spell.mjs';
import { readMedia, relOf, picture, creditsHtml, pictureStops } from './lib/media.mjs';
import { runGates } from './lib/gates.mjs';
import { readFonts, fontFaceCss, missingFonts, preloadHrefs, findOutsideFonts, FONT_DIR } from './lib/fonts.mjs';

const coreDir = path.dirname(fileURLToPath(import.meta.url));
const FIXED = ['layout', 'header', 'footer', 'form'];
const EMPTY_KINDS = new Set(['prose', 'faq', 'steps', 'cards', 'services', 'reviews', 'stats', 'areas', 'posts', 'items']);

function readJson(file, gate, what) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw stop(gate, what + ' cannot be read: ' + e.message); }
}
function walk(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fileOfRoute = (route) => (route.endsWith('.html') ? route : route + 'index.html');

function tokenFacts(css) {
  const colors = new Set(), fonts = new Set();
  for (const m of css.matchAll(/--([\w-]+)\s*:\s*([^;}]+)/g)) {
    const name = m[1], value = m[2].trim();
    for (const c of value.match(/#[0-9a-fA-F]{3,8}\b|(?:rgb|hsl)a?\([^)]*\)/g) || []) colors.add(c.toLowerCase());
    if (/font/i.test(name) && !/size|weight|height|spacing|style|stretch/i.test(name)) fonts.add(value.split(',')[0].trim().replace(/^["']|["']$/g, ''));
  }
  return { colors: [...colors].sort(), fonts: [...fonts].sort() };
}

// out holds only this build: it must be new, empty, or an earlier build (it has _factory/build.json). An earlier build is
// emptied before the new files are written and also when the build stops, so a stopped build leaves nothing in out.
function outState(root, out) {
  if (root === out || root.startsWith(out + path.sep)) throw stop('G-OUT', 'out may not be the generator folder or hold it: ' + out);
  if (!fs.existsSync(out)) return 'new';
  if (!fs.statSync(out).isDirectory()) throw stop('G-OUT', 'out is not a folder: ' + out);
  if (!fs.readdirSync(out).length) return 'empty';
  if (fs.existsSync(path.join(out, '_factory', 'build.json'))) return 'earlier';
  throw stop('G-OUT', 'out is not empty and holds no earlier build (_factory/build.json), so it is left as it is: ' + out);
}
function emptyOut(out) {
  if (!fs.existsSync(out)) return;
  for (const n of fs.readdirSync(out)) fs.rmSync(path.join(out, n), { recursive: true, force: true });
}

export async function build({ root, out, live = false, templates } = {}) {
  if (!root || !out) throw stop('G-USAGE', 'build needs root and out');
  root = path.resolve(root); out = path.resolve(out);
  const state = outState(root, out);
  try {
    return await buildInto({ root, out, live, templates });
  } catch (e) {
    if (state === 'earlier' && e instanceof Stop) emptyOut(out);
    throw e;
  }
}

async function buildInto({ root, out, live, templates }) {
  const client = path.join(root, 'client');

  const lockProblems = verifyLock(root);
  if (lockProblems.length) throw stop('G-LOCK', 'the core is not the locked core: ' + lockProblems.map((x) => x.file + ' (' + x.problem + ')').join(', '));

  const planFile = path.join(client, 'site.json');
  if (!fs.existsSync(planFile)) throw stop('G-PLAN', 'client/site.json is missing');
  const plan = readJson(planFile, 'G-PLAN', 'client/site.json');
  const factsFile = path.join(client, 'facts.json');
  const facts = fs.existsSync(factsFile) ? readJson(factsFile, 'G-FACT', 'client/facts.json') : {};
  const siteUrl = String(val((plan.site && plan.site.url) || (plan.client && plan.client.url)) || '').replace(/\/+$/, '');

  // routes: the plan's, then one page per collection words file
  const wordsDir = path.join(client, 'words');
  const wordFiles = fs.existsSync(wordsDir) ? fs.readdirSync(wordsDir).filter((f) => f.endsWith('.md')).sort() : [];
  const entries = expandRoutes(plan);
  const seen = new Set(entries.map((e) => e.route));
  for (const c of collectionEntries(plan, wordFiles.map((f) => f.slice(0, -3)))) {
    if (seen.has(c.route)) throw stop('G-ROUTE', 'duplicate route ' + c.route);
    seen.add(c.route); entries.push(c);
  }
  const media = readMedia(path.join(client, 'media'));
  // credits.json with rows: one page lists every picture, linked in the footer's legal row (the plan's own /photo-credits/ page wins)
  const CREDITS = '/photo-credits/', creditsPage = media.publicRows.length > 0 && !seen.has(CREDITS);
  if (creditsPage) entries.push({ route: CREDITS, type: 'legal', page: { route: CREDITS, type: 'legal', title: 'Photo credits', description: localize(plan, 'Who made each picture on this site and the licence it is used under.'), h1: 'Photo credits', phrase: null, channel: null, form: null, sections: [{ kind: 'hero' }, { kind: 'prose' }] }, area: null, familyId: null });
  const index = makeIndex(plan, entries);

  const words = new Map();
  for (const e of entries) {
    const f = path.join(wordsDir, wordsName(e.route) + '.md');
    if (fs.existsSync(f)) words.set(e.route, parseWords(fs.readFileSync(f, 'utf8'), { route: e.route, facts, name: 'client/words/' + wordsName(e.route) + '.md', area: e.area, media }));
  }
  if (creditsPage && !words.has(CREDITS)) words.set(CREDITS, { fm: {}, body: '', lede: '', html: creditsHtml(media.rows, localize(plan, 'Licence')) });
  const collections = new Map();
  for (const e of entries.filter((x) => x.page.collection && x.slug)) {
    const w = words.get(e.route), fm = w ? w.fm : {};
    if (!collections.has(e.page.collection)) collections.set(e.page.collection, []);
    const title = fm.h1 || fm.title || e.slug;
    let image = false;
    if (fm.image) {   // front matter image: a path under client/media; its alt: image_alt, else the credits row's alt, else the title
      const rel = relOf(fm.image);
      if (!media.has(rel)) throw stop('G-IMG', e.route + ': the words image "' + fm.image + '" is not a file under client/media');
      const row = media.credit(rel);
      image = picture(media, '/media/' + rel, String(fm.image_alt || '').trim() || (row && String(row.alt || '').trim()) || title);
    }
    collections.get(e.page.collection).push({ route: e.route, title, description: fm.description || '', date: fm.date || '', image });
  }

  // templates
  const partials = loadPartials(templates ? path.resolve(templates) : path.join(root, 'core', 'templates'));
  const need = FIXED.concat(KINDS.map((k) => 'section-' + k));
  const lack = need.filter((n) => !(n in partials));
  if (lack.length) throw stop('G-TEMPLATE', 'missing templates: ' + lack.join(', '));

  const clientCss = fs.existsSync(path.join(client, 'style.css'));
  const tokensFile = path.join(client, 'tokens.css');
  const tokensCss = fs.existsSync(tokensFile) ? fs.readFileSync(tokensFile, 'utf8') : '';
  const fonts = readFonts(client).rows;   // the faces the site carries itself
  const fontsMissing = missingFonts(tokensCss, fonts);
  const site = siteView(plan, { live, clientCss });
  site.preload = preloadHrefs(tokensCss, fonts);
  const pages = [], gaps = [], dropped = [], longLede = [], noPicture = [], noSize = [], noCredit = [];
  for (const e of entries) {
    const v = pageView({ plan, entry: e, words: words.get(e.route) || null, live, siteUrl, index, collections, media });
    if (v.gap) gaps.push(e.route);
    if (v.noPicture) noPicture.push(e.route);
    dropped.push(...v.dropped);
    if (v.longLede) longLede.push(e.route);
    noSize.push(...v.noSize);
    const linkPhones = phoneLinker(plan);   // CORE-TEL
    const rootCtx = { site, page: v.page, menus: menusFor(plan, e.route, { credits: media.publicRows.length > 0 }) };
    let html;
    try {
      const place = e.familyId && e.area ? e.area.name : '';   // a family member page: its forms' place select starts on this place
      const main = linkPhones(v.sections.map((s) => { const h = render(partials['section-' + s.kind], [rootCtx, s], partials, 'section-' + s.kind); return s.kind === 'form' ? markAreaOption(h, s.form, place) : h; }).join('\n'));
      html = render(partials.layout, [{ ...rootCtx, main }], partials, 'layout');
    } catch (err) { throw stop('G-TEMPLATE', e.route + ': ' + err.message); }
    pages.push({ route: e.route, type: e.type, html });
  }

  // every file, in memory first: nothing reaches out until every gate has passed
  const files = new Map();
  for (const p of pages) files.set(fileOfRoute(p.route), p.html);
  const assets = path.join(root, 'core', 'assets');
  for (const f of walk(assets)) files.set('/assets/' + f, fs.readFileSync(path.join(assets, f)));
  for (const r of fonts) files.set(FONT_DIR + r.file, fs.readFileSync(r.abs));
  if (fonts.length || tokensCss) files.set('/assets/tokens.css', fontFaceCss(fonts) + tokensCss);   // the @font-face rules come before any rule that uses a face
  if (clientCss) files.set('/assets/client.css', fs.readFileSync(path.join(client, 'style.css'), 'utf8'));
  const mediaDir = path.join(client, 'media');
  for (const f of walk(mediaDir)) files.set('/media/' + f, fs.readFileSync(path.join(mediaDir, f)));

  const base = siteUrl;
  const indexable = entries.filter((e) => e.type !== 'notfound');
  files.set('/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + indexable.map((e) => '<url><loc>' + xml(base + e.route) + '</loc></url>').join('\n') + '\n</urlset>\n');
  files.set('/robots.txt', live ? 'User-agent: *\nAllow: /\n\nSitemap: ' + base + '/sitemap.xml\n' : 'User-agent: *\nDisallow: /\n');
  files.set('/_headers', '/*\n' + (live ? '' : '  X-Robots-Tag: noindex\n') + '  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n');

  const css = [...files].filter(([p]) => p.endsWith('.css')).map(([p, t]) => ({ name: p.slice(1), text: String(t) }));
  const result = runGates({
    pages, routes: new Set(entries.map((e) => e.route)), files: new Set(files.keys()), css, live, siteUrl,
    claims: ((plan.client && plan.client.claims) || []).map((c) => ({ id: c.id, text: c.text, source: c.source })),
    legalMissing: site.legalLines.filter((l) => l.missing).map((l) => ({ id: l.id, question: l.question })),
    gaps, lockProblems,
  });
  // every picture a page shows: a file of this site, sized, with an alt, and (from client/media) a credits row; a draft stops too
  result.stops.push(...pictureStops([...files].filter(([p]) => p.endsWith('.html')).map(([p, t]) => ({ name: p, text: String(t) })), media, noCredit));
  result.stops.push(...findOutsideFonts([...files].filter(([p]) => /\.(html|css|js|svg)$/.test(p)).map(([p, t]) => ({ name: p.slice(1), text: String(t) }))));
  if (live && fontsMissing.length) result.stops.push({ gate: 'G-FONT', route: '', msg: 'the tokens name a face with no row in client/fonts/fonts.json: ' + fontsMissing.join(', ') + ' (a live build needs a font file for every named face)' });
  if (result.stops.length) {
    const first = result.stops[0];
    const err = stop(first.gate, first.msg);   // line 1 of the CLI is the first problem; run() prints every problem after it
    err.stops = result.stops;
    throw err;
  }

  const pageTypes = {};
  for (const e of entries) pageTypes[e.route] = e.type;
  files.set('/_factory/build.json', JSON.stringify({
    routes: entries.map((e) => e.route), menus: plan.menus || {}, tokens: tokenFacts(tokensCss), pageTypes, gaps: result.listed.gaps,
    legal: result.listed.legal, dropped, noPicture, noSize, noCredit, live, core: lockVersion(root), fontsMissing,
    emptySections: dropped.filter((d) => !d.item && EMPTY_KINDS.has(d.section)).map((d) => ({ route: d.route, section: d.section })), longLede,
  }, null, 2) + '\n');

  emptyOut(out);
  for (const [p, content] of files) {
    const dest = path.join(out, p.slice(1));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
  }
  return { routes: entries.map((e) => e.route), gates: { stops: [], listed: result.listed } };
}

export function run(metaUrl) {
  const root = path.dirname(fileURLToPath(metaUrl));
  const argv = process.argv.slice(2);
  let outDir = '', live = false, bad = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--live') live = true;
    else if (a === '--out') outDir = argv[++i] || '';
    else if (a.startsWith('--out=')) outDir = a.slice(6);
    else bad = true;
  }
  if (bad || !outDir) {
    console.error('usage: node build.mjs --out DIR [--live]');
    process.exitCode = 2;
    return Promise.resolve();
  }
  return build({ root, out: outDir, live }).then((r) => {
    console.log('BUILT: ' + r.routes.length + ' routes (' + (live ? 'live' : 'draft') + '), ' + r.gates.listed.gaps.length + ' gaps, ' + r.gates.listed.legal.length + ' legal lines to answer');
  }, (e) => {
    const gate = e instanceof Stop ? e.gate : 'G-BUILD';
    const one = (s) => String(s).replace(/\s*\n\s*/g, ' ');
    console.error('BUILD STOPPED: ' + gate + ' ' + one(e.message));
    for (const s of (e && e.stops) || []) console.error('  ' + s.gate + ' ' + one(s.msg));   // every problem, one per line, so one run shows them all
    process.exitCode = 1;
  });
}
