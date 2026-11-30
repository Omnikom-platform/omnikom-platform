// The build, step by step (03-FRONTEND A3). buildSite() does everything in memory first (validate, place, render, launch layer, gates,
// media), writes into a sibling temp folder only when every gate passed, and moves that folder to --out in one rename: a build that
// stops writes nothing. factory/build.mjs is the command line around it.
import { mkdirSync, writeFileSync, existsSync, readdirSync, rmSync, renameSync, rmdirSync, statSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadExport, validateExport } from './export.mjs';
import { planSite } from './plan.mjs';
import { loadDesign, DesignError } from './design.mjs';
import { html, markup, raw } from './html.mjs';
import { wg1Page } from '../../tools/audit/lib/wg1.mjs';
import { launchFaults } from '../../tools/audit/lib/launch.mjs';
import { checkPage } from './gates.mjs';
import { checkFamilies, familyPages } from './family-gate.mjs';
import { checkSources, napOf, ownOf, listingPage } from './source-gate.mjs';
import { checkPhrases } from './phrase-gate.mjs';
import { baseOf, renderPages } from './render.mjs';
import { originOf, isPreview, headersText, robotsText, sitemapXml, llmsText, assetName, referencedMedia, readMedia, MediaError } from './launch.mjs';
import { mergeCore } from '../../contracts/validate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// lines go to stderr; code 1 = the build stopped, 2 = usage
export class BuildStop extends Error {
  constructor(lines, code = 1) { super(lines[lines.length - 1]); this.lines = lines; this.code = code; }
}

const NOT_FOUND_MAIN = html`<h1>Page not found</h1>
<p>That page is not on this site. <a href="/">Go to the home page</a> to find what you need.</p>`;

export async function buildSite({ exportFile, out, designDir, mediaDir, builtAt, forceFail, today }) {
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length)) throw new BuildStop([`the out folder ${out} is not empty: the factory never empties a folder it was not given empty`], 2);

  // 1. load and re-validate every row in publish mode
  let exp;
  try { exp = loadExport(exportFile); } catch (e) { throw new BuildStop([`BUILD STOPPED: ${e.message}`]); }
  const problems = validateExport(exp);
  if (problems.length) throw new BuildStop([...problems.map((p) => `${p.id} ${p.code} ${p.path} ${p.msg}`), 'BUILD STOPPED: content does not validate for publish']);

  // 2. place
  const contract = exp.contract;
  const cols = mergeCore(contract);
  const rows = exp.rows.map((r) => ({ id: r.id, collection: r.collection, data: r.data }));
  const plan = planSite(contract, rows);
  const skipLines = plan.skipped.map((p) => `SKIP page ${p}: no published row`);
  const settingsRow = rows.find((r) => r.collection === 'settings');
  if (!settingsRow) throw new BuildStop(['BUILD STOPPED: the export has no settings row (business details)']);

  // 2b. VE-P5a (VE-PL row P5): a real-estate site publishes with one phone and one office address (VTV shipped with two of each). A live site
  // whose missing fact is an open client question recorded in the repo next to its look-folder (open-requests.json,
  // { "open": { "<fact>": { "row": "R<n>", "written": "YYYY-MM-DD", "until": "YYYY-MM-DD" } } }) builds with a WARN naming the request row; a site
  // that is not live never gets that pass. A marker row holds at most MARKER_DAYS days; past "until", or with a date missing or too far out, the
  // build stops naming the row (head 23:53: the request ledger is outside the repo, so the date is what CI can check).
  const warnLines = [];
  if (/^real-estate/.test(String(exp.workspace.industry))) {
    const s = settingsRow.data || {}, nap = [], stops = [];
    if (!s.address) nap.push(['address', 'no office address']);
    if (String(s.phone || '').replace(/\D/g, '').length > 15) nap.push(['phone', 'the phone field holds more than one number']);
    let open = {};
    try { open = JSON.parse(readFileSync(join(dirname(resolve(designDir || join(ROOT, 'sites', exp.workspace.slug, 'design'))), 'open-requests.json'), 'utf8')).open || {}; } catch { open = {}; }
    const MARKER_DAYS = 30, isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(Date.parse(v));
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(today)) ? today : new Date().toISOString().slice(0, 10);
    for (const [fact, m] of Object.entries(open)) {
      const o = m && typeof m === 'object' ? m : {}, row = /^R\d+$/.test(String(o.row)) ? o.row : '(no request row)';
      const why = !/^R\d+$/.test(String(o.row)) ? 'no request row "row" (R<n>)' : !isDay(o.written) ? 'no "written" date (YYYY-MM-DD)' : !isDay(o.until) ? 'no "until" date (YYYY-MM-DD)'
        : (Date.parse(o.until) - Date.parse(o.written)) / 864e5 > MARKER_DAYS ? `"until" is more than ${MARKER_DAYS} days after "written"` : o.until < o.written ? '"until" is before "written"'
        : day > o.until ? `it ran out on ${o.until}` : '';
      if (why) stops.push(`BUILD STOPPED: open-requests.json ${fact} ${row}: ${why} (a marker holds at most ${MARKER_DAYS} days; ask again or remove it)`);
    }
    for (const [fact, msg] of nap) {
      const row = exp.site.state === 'live' && open[fact] && /^R\d+$/.test(String(open[fact].row)) ? open[fact].row : null;
      if (row) warnLines.push(`WARN business details: ${msg}; open client question ${row}, the live site publishes until it is answered`);
      else stops.push(`BUILD STOPPED: business details: ${msg} (a real-estate site shows one phone and one office address)`);
    }
    if (stops.length) throw new BuildStop(stops);
  }

  // 3. origin
  const origin = originOf(exp.site, exp.job.preview === true);
  const preview = isPreview(exp.site, exp.job.preview === true);

  // 4. render
  let design;
  try { design = await loadDesign(designDir || join(ROOT, 'sites', exp.workspace.slug, 'design')); } catch (e) { throw new BuildStop([`BUILD STOPPED: design: ${e.message}`]); }
  const used = new Set([settingsRow.id]);
  const files = new Map();
  const pages = [];

  // WG-1: the look's CSS is inlined in <head> by the engine (no stylesheet link, nothing blocks the first paint); the CSP names its hash.
  const cssText = design.css.map((c) => c.text).join('\n');
  const js = design.motion ? [{ href: assetName('motion', 'js', design.motion), text: design.motion }] : [];
  for (const a of js) files.set(a.href.slice(1), a.text);

  const mediaCtx = (asset) => {
    const m = exp.media.find((x) => x.id === asset);
    if (!m) throw new Error(`no media row "${asset}"`);
    return { url: `/media/${m.path}`, width: m.width, height: m.height };
  };
  const base = baseOf({ contract, rows, plan, settingsRow, used, site: exp.site, workspace: exp.workspace, origin, builtAt, preview, media: mediaCtx, assets: { style: raw(`<style>${cssText}</style>`), js: js.map((j) => j.href) } });
  const wrap = (page, main) => {
    const out = markup(design.shell({ page, main, ctx: { ...base, page, path: page.path } }), 'shell.mjs');
    const bad = wg1Page(out).bad;
    if (bad.length) throw new DesignError(`WG-1: ${bad[0]}`);
    return out;
  };

  try {
    pages.push(...(await renderPages({ contract, rows, plan, design, base, used })));
    const nf = { kind: '404', path: '/404.html', file: '404.html', type: '404', title: 'Page not found', noindex: true, bound: null,
      seo: { title: `Page not found: ${base.settings.businessName} website`, description: `The page you asked for is not on the ${base.settings.businessName} website. Go to the home page to find what you need.` } };
    nf.description = nf.seo.description;
    nf.html = wrap(nf, NOT_FOUND_MAIN);
    pages.push(nf);
  } catch (e) {
    if (e instanceof DesignError) throw new BuildStop([`BUILD STOPPED: design: ${e.message}`]);
    throw new BuildStop([`BUILD STOPPED: render: ${e.message}`]);
  }

  // 6a. --force-fail heading: skip the factory's own heading check and write a skipped level into the contact page
  if (forceFail === 'heading') {
    const c = pages.find((p) => p.kind === 'page' && p.type === 'contact');
    if (!c || !c.html.includes('</h2>')) throw new BuildStop(['BUILD STOPPED: --force-fail heading needs a built contact page with an <h2>']);
    c.html = c.html.replace('</h2>', '</h2><h4>Forced skipped heading level</h4>');
  }

  // 5. launch layer
  const sitemap = plan.sitemap;
  const byPath = new Map(pages.map((p) => [p.path, p]));
  const home = byPath.get('/') || pages[0];
  const entries = sitemap.map((p) => { const pg = byPath.get(p); return { path: p, title: pg.seo.title || pg.title, description: pg.description, section: pg.kind === 'page' ? 'Pages' : (cols[pg.collection].label || pg.collection) }; });
  files.set('_headers', headersText({ preview, css: cssText }));
  files.set('robots.txt', robotsText(origin));
  files.set('sitemap.xml', sitemapXml(origin, sitemap, builtAt));
  files.set('llms.txt', llmsText({ name: base.settings.businessName, blurb: home.description, origin, entries }));
  for (const p of pages) files.set(p.file, p.html);
  try { for (const m of readMedia(referencedMedia(exp, rows.filter((r) => used.has(r.id))), mediaDir)) files.set(m.file, m.content); } catch (e) {
    if (e instanceof MediaError) throw new BuildStop([`BUILD STOPPED: media: ${e.message}`]);
    throw e;
  }

  // 6b. the factory gates, every page; one failure and nothing is written
  const failures = [];
  for (const p of pages) for (const g of checkPage({ html: p.html, path: p.path, origin, kind: p.kind === '404' ? '404' : 'page', skip: forceFail === 'heading' ? ['heading-order'] : [] })) failures.push(`BUILD STOPPED: gate ${g.gate} ${p.path}: ${g.msg}`);
  // 6b2. the source gate (lib/source-gate.mjs, VE-P2): a figure in a section of a page (not the 404) needs an outbound link in that section; msg starts with the path
  // listing records out (listingPage); own links never source: the live domain (exp.site.domain) and the settings socials (ownOf)
  const nap = napOf(settingsRow.data || {}), mine = ownOf({ settings: settingsRow.data || {}, site: exp.site });
  for (const p of pages) if (p.kind !== '404' && !listingPage(p, contract, cols)) for (const g of checkSources({ html: p.html, path: p.path, origin, nap, ...mine })) failures.push(`BUILD STOPPED: gate ${g.gate} ${g.msg}`);
  // 6b3. the phrase gate (lib/phrase-gate.mjs, VE-P6): a machine phrase (lib/machine-phrases.json) on any page but the 404 stops the build; msg starts with the path
  for (const p of pages) if (p.kind !== '404') for (const g of checkPhrases({ html: p.html, path: p.path, allow: design.requiredWording })) failures.push(`BUILD STOPPED: gate ${g.gate} ${g.msg}`);
  // 6b4. the launch traps (tools/audit/lib/launch.mjs, PRV-043 to PRV-046): outside font hosts, a replay script before consent, no age line, no DMCA agent
  const launchPages = pages.map((p) => ({ path: p.path, raw: p.html }));
  for (const p of launchPages) for (const w of launchFaults(p, launchPages)) failures.push(`BUILD STOPPED: ${w.rule}: ${p.path} ${w.what}`);
  // 6c. the doorway gate: all pages of one bound family at once (lib/family-gate.mjs); its msg starts with the page paths
  for (const g of checkFamilies(familyPages(pages, contract, cols), { allow: design.requiredWording })) failures.push(`BUILD STOPPED: gate ${g.gate} ${g.msg}`);
  if (failures.length) throw new BuildStop([...failures.slice(0, 30), `(${failures.length} gate failure(s); nothing was written)`]);

  // write to a sibling temp folder, then move it into place
  const tmp = `${out}.building-${process.pid}`;
  try {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    rmSync(tmp, { recursive: true, force: true });
    for (const [f, content] of files) { const dest = join(tmp, f); mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, content); }
    if (existsSync(out)) rmdirSync(out);
    renameSync(tmp, out);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw new BuildStop([`BUILD STOPPED: could not write ${out}: ${e.message}`]);
  }
  const contractPages = pages.filter((p) => p.kind === 'page').length, itemPages = pages.filter((p) => p.kind === 'item').length;
  return { skipLines, warnLines, contractPages, itemPages, total: contractPages + itemPages, preview, origin, out };
}
