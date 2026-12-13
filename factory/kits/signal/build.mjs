// Builds a preview site from a client pack (--pack <dir>) with this kit's templates and code. The kit holds no client word: every client value is read from the pack through lib/pack.mjs.
// pages in src/pages). The same three inputs are what the platform pipeline will build from: rows are validated with the
// platform's validate.mjs (draft mode), placed with its place.mjs, then rendered here. Nothing is hand-written per page.
// Usage: node build.mjs --pack <dir> --out <dir> [--meta <dir>]   preview: every page noindex, robots.txt disallows all (owner rule); the build notes (.build-meta, questions.json) go to --meta (default <out>-meta)
//        add --launch   the same pages without noindex, for the skill's launch gate only (never deployed)
//        add --css-full   the old single blocking stylesheet: the baseline writing-check compares; with --fx also the filled-listings fixtures (tools/measure-site.mjs)
//        add --rows <rows.json>   a scratch build from another rows file
// Writing gate (PSI-FINDINGS.md): every build also runs WG-1 (no blocking stylesheet, inline CSS budget), WG-2 (usage manifest fresh),
// WG-3 (every image slot has a measured sizes), WG-5 (ARIA roles allowed), WG-6 (llms.txt), WG-7 (security headers); the measured ones
// (coverage, image fit, reflow trace) run in tools/writing-check.mjs.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import './lib/precheck.mjs';   // first: the pack checker (check-pack.mjs) runs before anything reads the pack, and stops the build with its lines
import { load, check, place } from './lib/content.mjs';
import { siteCss, minCss } from './lib/measure-inputs.mjs';
import { render, loadPartials, esc } from './lib/render.mjs';
import * as IMG from './tools/images.mjs';
import { wizardsHtml } from './lib/wizards.mjs';
import * as CSS from './lib/css.mjs';
import * as WG from './lib/wg.mjs';
import zlib from 'node:zlib';
import * as PK from './lib/pack.mjs';
import * as LK from './lib/look.mjs';
import * as SEC from './lib/sections.mjs';
const P = PK.P;

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DESIGN = path.join(ROOT, 'design');
const LAUNCH = process.argv.includes('--launch');
// client view (default; always for launch): no review markers and no home-search (Brivity) links; samples and placeholders stay,
// marked as such, except in a launch build (the contract never publishes samples or unsourced reviews)
const INTERNAL = process.argv.includes('--internal') && !LAUNCH;
const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : null; };
const EFFECTIVE = new Date(`${arg('launch-date') || new Date().toISOString().slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const CSSFULL = process.argv.includes('--css-full') && !LAUNCH;
if (!arg('out')) { console.error('usage: node build.mjs --pack <dir> --out <dir> [--meta <dir>] [--launch] [--internal] [--css-full] [--launch-date <date>]'); process.exit(2); }
const DIST = path.resolve(arg('out'));
const META = path.resolve(arg('meta') || `${DIST}-meta`);
IMG.setCache(PK.at('assets/img-cache'), path.join(META, 'img-cache'));
const stop = (wg, msg) => { console.error(`BUILD STOPPED: ${wg} ${msg}`); process.exit(1); };
for (const x of SEC.checkHome(P.home)) stop('HOME', `${x.key}: ${x.msg}`);   // check-pack says the same first; this holds when the build is called without it
const ORIGIN = P.origin;
const PLAN = JSON.parse(fs.readFileSync(PK.at(P.files.plan), 'utf8'));
// look: pack.json "look" ({"v": 4} is today's path; no key means {"v": 4}) or {"recipe": "<name>"}, or --recipe <name> (factory/looks, lib/look.mjs)
let LOOKSPEC = null, LOOK = null;
let LOOKFILE = null;   // --look <file.json>: a client's own look, wins over pack.json's
try { if (arg('look')) { try { LOOKFILE = JSON.parse(fs.readFileSync(path.resolve(arg('look')), 'utf8')); } catch (e) { throw new Error('--look file: ' + e.message); } } LOOKSPEC = LK.lookSpec(P.look, arg('recipe'), LOOKFILE); } catch (e) { stop('LOOK', e.message); }
if (LOOKSPEC && CSSFULL) stop('LOOK', 'a recipe or an own look is built with the per-template sheets, not --css-full');

// ------------------------------------------------------------------ 1. content: validate, then place
const data = load();
if (arg('rows')) data.rows = JSON.parse(fs.readFileSync(path.resolve(arg('rows')), 'utf8'));   // scratch rows file (see the usage line)
const res = check(data);
if (res.contract.length || res.draft.length) {
  for (const x of [...res.contract, ...res.draft]) console.error(`${x.id || 'contract'} ${x.code} ${x.path} ${x.msg}`);
  console.error('BUILD STOPPED: content does not validate against the contract'); process.exit(1);
}
const { contract } = data;
const rows = !LAUNCH ? data.rows : data.rows.filter((r) => !(r.collection === 'listings' && r.data.sample === true) && !(r.collection === 'testimonials' && !r.data.givenOn));
const placed = place(contract, rows);
// Sample listings are retired from the data (owner 2026-11-09): content/local/samples-retired-2026-11-09.json. Only the measuring build
// (node build.mjs --css-full --fx, made by tools/measure-site.mjs, never deployed) reads them back, as FIXTURES, so that tools/measure-site.mjs keeps the CSS and image sizes of listing cards and of
// the listing page: the day a real listing is added by hand its styles are already in the per-template sheets and no re-measure is needed.
const FX = (CSSFULL && process.argv.includes('--fx')) ? JSON.parse(fs.readFileSync(PK.at(P.files.fxRows), 'utf8')) : [];
const placedAll = FX.length ? place(contract, rows.concat(FX)) : placed;
const byId = new Map(rows.concat(FX).map((r) => [r.id, r]));
const of = (coll) => rows.filter((r) => r.collection === coll);
const S = byId.get('settings').data;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 10);
const ASSET_SRC = {
  css: ['app', 'css', siteCss(PK.read, ROOT)],
  site: ['site', 'js', PK.read(path.join(ROOT, 'src/v4/site.js')).split('var q = new URLSearchParams(location.search);').join("var q = new URLSearchParams('');").split("new URLSearchParams(location.search).get('rise')").join('null').split("new URLSearchParams(location.search).get('state')").join('null').split("\n  };\n  function check(id, show) {").join("\n  };\n  Object.keys(rules).forEach(function (id) { if (!document.getElementById(id)) delete rules[id]; });   // fields moved to the wizard\n  function check(id, show) {")],
  pages: ['pages', 'js', PK.read(path.join(ROOT, 'src/pages/pages.js'))],
  wizard: ['wizard', 'js', PK.read(path.join(ROOT, 'src/pages/wizard.js'))],
};
if (!ASSET_SRC.site[2].includes('// fields moved to the wizard')) throw new Error('site.js closing-cta guard not applied');
const ASSET = Object.fromEntries(Object.entries(ASSET_SRC).map(([k, [n, ext, t]]) => [k, `/assets/${n}.${sha(t)}.${ext}`]));
const partials = loadPartials(path.join(ROOT, 'src/v4/partials'), path.join(ROOT, 'src/pages'));
// home variants (sections.json, pack.json home.variants): each is one partial and one sheet in src/variants (outside the measured partials, so site-measure.json stays fresh);
// the sheet goes only into a page that wears the variant, after the page's own sheet
const HOMEVAR = SEC.homeVariants(P.home);
const variantsUsed = new Set();
function homeSection(sec, ctx) {
  const v = HOMEVAR[sec];
  if (v === 'default') return render(partials[sec], ctx, partials, sec);
  const def = SEC.variantOf(sec, v);
  variantsUsed.add(def.css);
  return render(PK.read(path.join(ROOT, def.partial)), ctx, partials, sec + '/' + v);
}
const variantCss = () => [...variantsUsed].map((f) => minCss(PK.read(path.join(ROOT, f)))).join('');

// ------------------------------------------------------------------ 1b. WG-1 / WG-2: critical CSS inline, one purged sheet per template, deferred
// src/site-measure.json is written by tools/measure-site.mjs (Chromium coverage of every page of the unsplit build): per template the
// style units a page can ever use (keep) and the ones the first screen needs at 390-1536 px (critical). The units are cut out of the
// one site stylesheet in their source order, so the cascade is the same as before.
const MEASURE_FILE = PK.at(P.files.measure);
const FULLCSS = ASSET_SRC.css[2];
let MEASURE = null, UNITS = null;
const TPLCSS = {};
if (!CSSFULL) {
  if (!fs.existsSync(MEASURE_FILE)) stop('WG-2', 'src/site-measure.json is missing: run node tools/measure-site.mjs');
  MEASURE = JSON.parse(fs.readFileSync(MEASURE_FILE, 'utf8'));
  if (MEASURE.inputs.css !== CSS.hash(FULLCSS)) stop('WG-2', 'src/site-measure.json is stale (the stylesheet changed): run node tools/measure-site.mjs');
  if (MEASURE.inputs.markup !== CSS.markupHash(PK.fillFs(fs), path, ROOT)) stop('WG-2', 'src/site-measure.json is stale (a template or partial changed): run node tools/measure-site.mjs');
  UNITS = CSS.parse(FULLCSS);
  if (LOOKSPEC) { try { LOOK = LOOKSPEC.own ? LK.forOwn(LOOKSPEC.own, ROOT, UNITS) : LK.forRecipe(LOOKSPEC.recipe, ROOT, UNITS); if (LOOK.moved) console.log('own look ' + LOOK.name + ': ' + LOOK.moved.length + ' role(s) moved from the brand colour' + LOOK.moved.map((m) => '\n  ' + m.role + ' ' + m.from + ' -> ' + m.to).join('') + LOOK.warnings.map((w) => '\n  WARNING ' + w).join('')); } catch (e) { stop('LOOK', e.message); } }   // the recipe's :root block replaces the kit's token units
  const dropTok = (set) => (LOOK ? new Set([...set].filter((i) => !LOOK.dropUnits.has(i))) : set);
  for (const [name, t] of Object.entries(MEASURE.css.templates)) {
    const keep = dropTok(CSS.unranges(t.keep)), crit = dropTok(CSS.unranges(t.critical));
    const critical = (LOOK ? LOOK.css : '') + CSS.emit(UNITS, crit), rest = CSS.emit(UNITS, new Set([...keep].filter((i) => !crit.has(i) || UNITS[i].kind !== 'font-face')));
    const href = `/assets/${name}.${sha(rest)}.css`;
    TPLCSS[name] = { href, rest, critical, head: `<style>${critical}</style><link rel="stylesheet" href="${href}" media="print" data-defer><noscript><link rel="stylesheet" href="${href}"></noscript>` };
  }
}
const SLOTS = MEASURE ? MEASURE.slots : null;
function templateOf(pth) {
  if (pth === '/404') return 'notfound';
  const cp = contract.pages.find((p) => p.path === pth);
  if (cp) return ['privacy', 'terms', 'accessibility'].includes(cp.type) ? 'legal' : cp.type;
  if (pth === '/listings/') return 'listings-index';
  const ip = placedAll.itemPages.find((x) => x.path === pth);
  return ip.collection === 'team' ? 'team-profile' : 'listing';
}

// ------------------------------------------------------------------ 2. text -> HTML helpers
const tbcWrap = (h) => h.replace(/(?<!<span class="(?:tbc|ls-tbc|cc-tbc)">)\[client to [^\]]*\]/g, (m) => `<span class="tbc">${m}</span>`);
const inline = (t) => tbcWrap(esc(t).replace(/\*([^*]+)\*/g, '<em>$1</em>'));
// display headings: the V4 optical kerning for end punctuation (.kp) and apostrophes (.ka)
const heading = (t) => inline(t).replace(/([A-Za-z])&#39;|([A-Za-z])’|([A-Za-z])'/g, (m, a, b, c) => `${a || b || c}<span class="ka">&rsquo;</span>`)
  .replace(/([A-Za-z\u00a0)])([.,?!])(?=(<\/em>)?(\s|$|<))/g, '$1<span class="kp">$2</span>');
const rich = (h) => tbcWrap(h || '');
const CRED = Object.fromEntries(fs.readFileSync(PK.at('assets/stock/CREDITS.md'), 'utf8').split('\n').filter((l) => /^\| [a-z0-9-]+\.jpg \|/.test(l)).map((l) => { const c = l.split('|').map((x) => x.trim()); return [c[1], { licence: c[4], source: c[5] }]; }));
const LICURL = P.photoLicenceUrls;
const creditHtml = (im) => { const c = CRED[path.basename(im.asset)]; const [who, rest] = [im.credit.split(', ')[0], im.credit.split(', ').slice(1).join(', ')];
  if (!c || !/^https?:/.test(c.source)) return esc(`Photo: ${im.credit}`);
  const lic = Object.keys(LICURL).find((k) => rest.startsWith(k) || c.licence.startsWith(k));
  return `Photo: <a href="${esc(c.source)}" rel="noopener">${esc(who)}</a>, ${lic ? `<a href="${LICURL[lic]}" rel="noopener license">${lic}</a>` : esc(rest)}`; };
const photo = (im) => ({ src: im.asset, width: im.width, height: im.height, alt: im.alt, creditLine: `Photo: ${im.credit}`, creditHtml: creditHtml(im) });
const sub = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => v[k]);
const digits = (ph) => '+1' + ph.replace(/\D/g, '');
const sectionsOf = (pth) => (placed.pages[pth] || { sections: {} }).sections;
const feed = (pth, sec) => (sectionsOf(pth)[sec] || []).map((id) => byId.get(id));

// ------------------------------------------------------------------ 3. site-wide context (Business details + cities)
const lic0 = S.licences[0], broker = S.licences[1];
const holder = lic0.authority.split(': ').pop();
const site = {
  name: S.businessName, phone: S.phone, tel: `tel:${digits(S.phone)}`, sms: `sms:${digits(S.phone)}`,
  licenceNumber: lic0.number, licenceHolder: holder, licenceLine: `${holder} · CA DRE ${lic0.number}`,
  brokerLineHtml: sub(P.site.brokerLineHtml, { brokerNumber: broker.number }),
  financingLineHtml: (() => { const n = S.licences.find((l) => /^NMLS/.test(l.authority)); return n ? sub(P.site.financingLineHtml, { nmls: n.number, lender: esc(n.authority.replace(/^.*\(([^)]*)\).*$/, '$1')) }) : 'Financing by a licensed loan officer.'; })(),
  homeSearchUrl: INTERNAL ? S.homeSearchUrl : '/connect', addressLine: `${S.address.street}, ${S.address.city}, ${S.address.region} ${S.address.postalCode}`, instagram: S.socials.find((x) => x.network === 'instagram').url,
  footerNoticeHtml: inline(S.footerNotice), year: '2026',
};
const pageOf = (type, slug) => (contract.pages.find((p) => p.type === type && p.bind === slug) || {}).path || null;
const areaRows = of('areas');
const cityView = (a) => ({ name: a.data.name, slug: a.data.slug, county: a.data.region, homes: pageOf('buyer-guide', a.data.slug), realtor: pageOf('agent-in-area', a.data.slug), sell: pageOf('sell-in-area', a.data.slug), wide: new RegExp(P.widePattern).test(a.data.slug) });
const cities = areaRows.map(cityView);
const ROUTE = P.route;
const routeCities = ROUTE.map((s) => cities.find((c) => c.slug === s));
const cityBySlug = Object.fromEntries(cities.map((c) => [c.slug, c]));
const consentRow = of('notices').find((r) => r.data.slug === 'form-consent');
const marketingRow = of('notices').find((r) => r.data.slug === 'marketing-consent');
// two unticked boxes: the contact request (needed to send) and optional marketing; each sends its exact wording with the lead
const boxes = (f) => `<span class="pg-consent"><label><input type="checkbox" name="consent_contact" value="yes" required> <span>${esc(consentRow.data.text)}</span></label><label><input type="checkbox" name="consent_marketing" value="yes"> <span>${esc(marketingRow.data.text)}</span></label><input type="hidden" name="consent_contact_text" value="${esc(consentRow.data.text)}"><input type="hidden" name="consent_marketing_text" value="${esc(marketingRow.data.text)}"><input type="hidden" name="form" value="${f}"></span>`;
const WIZARDS = wizardsHtml(contract, cities, { contactText: consentRow.data.text, marketingText: marketingRow.data.text });
// consent is asked on the wizard's last step; entry forms say so, with the SMS sentence taken from the locked form-consent notice
const SMS_LINE = ((rows.find((r) => r.id === 'notice-form-consent') || {}).data?.text || '').match(/Message and data rates may apply; reply STOP to opt out\./)?.[0];
if (!SMS_LINE) throw new Error('notice-form-consent has no STOP / data-rates sentence');
const consentHtml = `You add your contact details and tick the consent box on the last step. ${SMS_LINE} <a href="/privacy_policy">Privacy policy</a> <a href="/tos">Terms</a>`;
const F = contract.forms;
const LABEL = { 'under-500k': 'Under $500k', '500k-750k': '$500k to $750k', '750k-1m': '$750k to $1M', 'over-1m': '$1M and up', now: 'Now', '3-months': 'In the next 3 months', '6-months-plus': 'In 6 months or more', 'just-looking': 'Just looking', buy: 'Buy', sell: 'Sell', 'home-value': 'Home value', financing: 'Financing', 'cash-offer': 'Cash offer', other: 'Other' };
const finder = (slug) => ({
  cities: routeCities.map((c) => ({ ...c, selected: c.slug === slug })),
  budget: F['home-finder'].fields.budget.options.map((v) => ({ value: v, label: LABEL[v] })),
  beds: F['home-finder'].fields.beds.options.map((v) => ({ value: v, label: v })),
  timing: F['home-finder'].fields.timing.options.map((v) => ({ value: v, label: LABEL[v], selected: v === 'just-looking' })),
});
const contactTopics = F.contact.fields.topic.options.map((v) => ({ value: v, label: LABEL[v], checked: v === 'sell' }));

// the home page's section rows feed the shared V4 blocks (home value, how we sell, closing form) wherever they appear
const HOME = byId.get('page:/').data.sections;
const hv = { headingHtml: heading(HOME['home-value'].heading), lead: HOME['home-value'].lead,
  points: HOME['home-value'].points.map((pt) => { const [t, ...b] = pt.text.split(': '); return { title: t, bodyHtml: inline(b.join(': ')) }; }) };
// partners: licence lines from settings.licences (DRE public lookup 2026-10-28; NMLS Consumer Access 2026-10-26)
const partnersHtml = () => {
  const nmls = S.licences.find((l) => /^NMLS/.test(l.authority));
  const PT = P.partners.items.map((p) => ({ ...p, line: sub(p.line, { brokerNumber: broker.number, nmlsNumber: nmls.number }) }));
  const items = () => PT.map((p) => `<li class="pt-i">${p.mark}<span class="pt-line">${esc(p.line)}</span></li>`).join('');   // the loop copy is added by pages.js
  return `<section id="partners" class="pt" aria-labelledby="pt-eb"><img class="pt-bg" src="${P.partners.bg}" width="1700" height="1200" alt="" loading="lazy" decoding="async">
  <div class="wrap pt-in"><p class="eyebrow pt-eb" id="pt-eb">${P.partners.eyebrow}</p>
  <div class="pt-view" role="region" tabindex="0" aria-label="Partners (pauses on hover or focus)"><ul class="pt-track">${items(false)}</ul></div>
  <p class="pt-credit">${P.partners.credit}</p></div></section>`;
};
const cc = { headingHtml: heading(HOME['closing-cta'].heading), lead: HOME['closing-cta'].lead };

const team = of('team').sort((a, b) => a.data.order - b.data.order);
const teamHref = (r) => `/agent-profile/${r.data.slug}`;
const initials = (n) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
// the team page groups by each person's own title on the client's site (owner 2026-10-29)
const groupOf = (r) => (P.teamGroups.find((g) => g.match && new RegExp(g.match).test(r.data.role)) || P.teamGroups[P.teamGroups.length - 1]).key;
const dreOf = (d) => (d.licences || []).find((l) => l.type === 'DRE');
// each agent's broker of record by DRE licence number (DRE public lookup, read 2026-10-28: facts/team-licences-2026-10-28.md). The
// contract's team collection has no broker field yet (asked of the blueprint session); the brokers themselves are rows (settings.licences).
const BROKER_OF = P.brokerOf;
const BROKER_NAME = P.brokerName;
const brokerOf = (d) => { const n = dreOf(d) && BROKER_OF[dreOf(d).number]; if (!n) return null; const l = S.licences.find((x) => x.number === n); if (!l) throw new Error(`broker ${n} not in settings.licences`); return { number: n, name: BROKER_NAME[n], source: l.source }; };
const GROUPS = P.teamGroups.map((g) => [g.key, g.label, g.title]);
// a team member's round photo (the monogram when no photo is on file); alt is empty: the name sits next to it
const avHtml = (d, cls = 'at-av') => d.photo ? `<img class="${cls} at-ph" src="${d.photo.asset}" width="160" height="160" alt="" loading="lazy" decoding="async">` : `<span class="${cls}" aria-hidden="true">${esc(initials(d.name))}</span>`;
const memberView = (r) => ({ name: r.data.name, href: teamHref(r), initials: initials(r.data.name), avHtml: avHtml(r.data),
  roleHtml: (r.data.licences || []).some((l) => l.type === 'NMLS')
    ? `<span>${esc(r.data.role)}</span>${dreOf(r.data) ? `<span class="at-nw">CA DRE ${esc(dreOf(r.data).number)}</span>` : ''}${(r.data.licences || []).filter((l) => l.type === 'NMLS').map((l) => `<span class="at-nw">NMLS ${esc(l.number)}</span>`).join('')}<a href="/financing"><span class="at-fl">Financing</span><span class="i i-sm" style="--i:url(/assets/code/icon-arrow.svg)" aria-hidden="true"></span></a>`
    : dreOf(r.data) ? `<span>${esc(r.data.role)}</span><span class="at-nw">CA DRE ${esc(dreOf(r.data).number)}</span>${brokerOf(r.data) ? `<span class="at-bk">Broker: ${esc(brokerOf(r.data).name)}</span>` : ''}` : esc(r.data.role) });
const isSample = (l) => l.data.sample === true || /^Sample listing/.test(l.data.street);
const STATUS = { 'coming-soon': 'Coming soon', active: 'For sale', pending: 'Pending', sold: 'Sold' };
const money = (m) => m ? `$${m.amount.toLocaleString('en-US')}` : null;
const listingHref = (l) => `/listings/${l.data.slug}/`;
const cardView = (l) => isSample(l)
  ? { photo: photo(l.data.photos[0]), statusLabel: 'Sample', kicker: 'Sample listing', href: listingHref(l), title: `${l.data.street}: details from your team` }
  : { photo: photo(l.data.photos[0]), statusLabel: STATUS[l.data.status], kicker: money(l.data.status === 'sold' && l.data.showSoldPrice ? l.data.soldPrice : l.data.price) || STATUS[l.data.status], href: listingHref(l), title: `${l.data.street}, ${l.data.address.city}` };

// ------------------------------------------------------------------ 4. per-page context and sections
const STOCK = (f, w, h, credit, alt) => ({ asset: `/assets/stock/${f}`, width: w, height: h, credit, alt });
const HERO_PHOTO = Object.fromEntries(Object.entries(P.heroPhotos).map(([k, v]) => [k, STOCK(v.file, v.w, v.h, v.credit, v.alt)]));
const LABEL_OF = (pth) => {
  const pg = contract.pages.find((p) => p.path === pth);
  if (!pg) return pth;
  const c = pg.bind && cityBySlug[pg.bind];
  return { 'agent-in-area': `Realtor in ${c && c.name}`, 'buyer-guide': `Homes for sale in ${c && c.name}`, 'sell-in-area': `Sell fast in ${c && c.name}`, 'areas-hub': 'Areas we serve', home: `${P.name.full} home` }[pg.type] || byId.get(`page:${pth}`).data.title;
};
function related(pth, bind) {
  const out = PLAN.links.filter((l) => l.from === pth).map((l) => l.to);
  if (bind) for (const t of ['agent-in-area', 'buyer-guide', 'sell-in-area']) { const q = pageOf(t, bind); if (q && q !== pth) out.unshift(q); }
  return [...new Set(out)].filter((x) => x !== '/').slice(0, 9).map((to) => ({ href: to, label: LABEL_OF(to) }));
}
const crumbs = (...xs) => [{ name: 'Home', href: '/' }, ...xs];
const faqView = (r) => ({ question: r.data.question, answerHtml: rich(r.data.answer) });

// the main nav: real links to pages that exist (owner 2026-10-28); no sample listing pages. Each item's panel is the mega menu V1
// "editorial columns" (owner pick 2026-10-29): intro (eyebrow, title, one line, gold CTA) + link columns. Copy kept to facts on file.
const MM_AR = '<span class="mm-ar" aria-hidden="true">→</span>';
const mmA = (href, inner, cls, flow = '') => `<a class="${cls}" href="${href}"${flow ? ` data-wz-flow="${flow}"` : ''}>${inner}</a>`;
const mmP = ([label, href, sub, flow]) => mmA(href, `<span class="m1-n">${esc(label)}</span><span class="m1-s">${esc(sub)}</span>`, 'm1-l m1-p', flow);
const mmCity = (href, name) => mmA(href, esc(name) + MM_AR, 'm1-l');
const COUNTIES = [...new Set(cities.map((c) => c.county))];
const MEGA = P.mega;
MEGA.buy.cities = [MEGA.buy.citiesTitle, cities.map((c) => [c.homes, c.name])];
MEGA.sell.cities = [MEGA.sell.citiesTitle, cities.filter((c) => c.sell).map((c) => [c.sell, c.name])];
const megaPanel = (key) => {
  const m = MEGA[key];
  const intro = `<div class="m1-intro"><p class="mm-ey">${m.eyebrow}</p><p class="m1-t">${esc(m.title)}</p><p class="m1-x">${esc(m.text)}</p>${mmA(m.cta[1], esc(m.cta[0]) + ' ' + MM_AR, 'mm-btn', m.cta[2])}</div>`;
  let cols;
  if (key === 'areas') cols = COUNTIES.map((co) => `<div class="m1-col"><p class="mm-h">${esc(co)}</p>${cities.filter((c) => c.county === co).map((c) => mmCity(c.realtor, c.name)).join('')}</div>`).join('');
  else if (key === 'team') { const people = team.map((r) => [r.data.name, teamHref(r), (r.data.licences || []).some((l) => l.type === 'NMLS') ? `${r.data.role} · Loan officer, NMLS ${(r.data.licences.find((l) => l.type === 'NMLS') || {}).number}` : r.data.role]); const photoOf = Object.fromEntries(team.map((r) => [teamHref(r), r.data])); const half = Math.ceil(people.length / 2); cols = [people.slice(0, half), people.slice(half)].map((g) => `<div class="m1-col">${g.map(([n, h, sub]) => mmA(h, `${avHtml(photoOf[h], 'm1-av')}<span class="m1-pt"><span class="m1-n">${esc(n)}</span><span class="m1-s">${esc(sub)}</span></span>`, 'm1-l m1-p m1-pp')).join('')}</div>`).join(''); }
  else cols = `<div class="m1-col"><p class="mm-h">Start here</p>${m.primary.map(mmP).join('')}</div>` + (m.cities ? `<div class="m1-col m1-wide"><p class="mm-h">${m.cities[0]}</p><div class="m1-grid">${m.cities[1].map(([h, n]) => mmCity(h, n)).join('')}</div></div>` : '');
  return `<div class="m1-in">${intro}<div class="m1-cols">${cols}</div></div>`;
};
const NAV_HTML = render(partials.nav, { navItems: [
  { id: 'buy', label: 'Buy', href: '/buying' }, { id: 'sell', label: 'Sell', href: '/selling' }, { id: 'areas', label: 'Areas', href: '/areas-we-serve/' },
  { id: 'team', label: 'Team', href: '/team' }, { id: 'about', label: 'About', href: '' },
].map((it) => ({ ...it, panelHtml: megaPanel(it.id) })) }, partials, 'nav');
function chrome(pth, extra = {}) {
  const cpg = contract.pages.find((p) => p.path === pth), hvCity = cpg && cpg.bind ? cityBySlug[cpg.bind].name : P.hvCityDefault;
  const ctx = { site, cities, asset: ASSET, ogImage: `${ORIGIN}${P.ogImage}`, areasHref: pth === '/' ? '#areas' : '/areas-we-serve/', home: pth === '/' ? '' : '/', consent: { finderHtml: consentHtml, contactHtml: consentHtml, valueHtml: ' <a href="/tos">Terms</a>' }, contactTopics, hv: { ...hv, city: hvCity }, cc, ...extra };
  ctx.nav = NAV_HTML;
  ctx.header = render(partials.header, ctx, partials, 'header');
  return ctx;
}
const block = (name, ctx) => render(partials[name], ctx, partials, name);

function pageHero(ctx, { photo: im, crumbs: cr, headingText, lead, ctas = [] }) {
  return block('page-hero', { ...ctx, hero: { photo: photo(im), crumbs: cr, headingHtml: heading(headingText), leadHtml: lead ? inline(lead) : '', ctas } });
}
// No real listings yet (owner 2026-11-09: the 4 samples never go live): every listings block shows this one line and two calls to action.
// "Use the home finder" opens the wizard (wizard.js maps the label); "Contact us" is the contact page.
const EMPTY_LINE = P.emptyLine;
const EMPTY_CTAS = [{ cls: 'btn-pri', href: '/connect', label: 'Use the home finder' }, { cls: 'btn-sec', href: '/connect', label: 'Contact us' }];
function listingsEmpty(ctx, c) {
  return block('listings-empty', { ...ctx, ls: { eyebrow: c ? `Our listings in ${c.name}` : 'Our listings', headingHtml: c ? heading(`Our listings *in ${c.name}*`) : heading('Our *listings*'),
    lead: c ? EMPTY_LINE.replace('next homes', `next homes in ${c.name}`) : EMPTY_LINE, ctas: EMPTY_CTAS } });
}
// fx: the measuring build only (see FX): the same block with the retired sample cards, so its CSS and image sizes are measured
function listingsBlock(ctx, pth, slug, sec, fx = false) {
  const c = slug && cityBySlug[slug];
  const cards = (fx ? FX : feed(pth, sec)).map(cardView);
  if (!cards.length) return listingsEmpty(ctx, c);
  const html = listingsFull(ctx, c, cards, slug);
  if (INTERNAL) return html;
  const start = html.indexOf('<form class="hf" id="home-finder"'), end = html.indexOf('</form>', start) + 7;
  const entry = `<form class="hf hf-entry" id="find" action="/connect" method="post" aria-labelledby="hf-h"><div class="hf-top"><p class="eyebrow">Home finder</p><h3 class="sub" id="hf-h">Homes that match, <em>sent to you</em></h3><p>Pick a city to start. A few quick questions, then a local agent sends you homes that match.</p></div>
    <div class="field"><label for="find-city">City</label><div class="hf-sel"><select class="input" id="find-city" name="city"><option value="">Any of the ten cities</option>${routeCities.map((x) => `<option${c && x.slug === c.slug ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><i class="i i-sm" style="--i:url(/assets/code/icon-chevron.svg)" aria-hidden="true"></i></div></div>
    <button class="btn btn-pri" type="submit">Get matching homes<i class="i i-sm" style="--i:url(/assets/code/icon-arrow.svg)" aria-hidden="true"></i></button>
    <small class="note hf-consent">${consentHtml}</small></form>`;
  return (html.slice(0, start) + entry + html.slice(end)).replace(/<a class="ls-all"[\s\S]*?<\/a>/, '');
}
function listingsFull(ctx, c, cards, slug) {
  return block('listings', { ...ctx, finder: finder(slug), ls: {
    eyebrow: c ? `Our listings in ${c.name}` : 'Our listings', headingHtml: c ? heading(`Homes we're selling *in ${c.name}*`) : heading("Homes we're *selling*"),
    lead: c ? `Our own listings in ${c.name}, and a home finder: tell us what you want and an agent sends you matching homes.` : 'Our own listings, and a home finder: tell us what you want and an agent sends you matching homes.',
    searchHref: c ? `${site.homeSearchUrl}?q=${encodeURIComponent(c.name)}` : site.homeSearchUrl, searchLabel: c ? `Search all homes in ${c.name}` : 'Search all homes',
    cards, cardsLabel: cards.some((x) => x.statusLabel === 'Sample') ? 'Our listings (samples)' : 'Our listings', hasSamples: cards.some((x) => x.statusLabel === 'Sample') } });
}
function cardsFrom(ctx, cards, { id, eyebrow, headingText, slug }) {
  const c = slug && cityBySlug[slug];
  return block('cards-section', { ...ctx, cardsSec: { id, eyebrow, headingHtml: heading(headingText), label: eyebrow, cards, hasSamples: cards.some((x) => x.statusLabel === 'Sample'),
    searchHref: c ? `${site.homeSearchUrl}?q=${encodeURIComponent(c.name)}` : site.homeSearchUrl, searchLabel: c ? `Search all homes in ${c.name}` : 'Search all homes' } });
}
// sold blocks (empty: nothing is shown) and the live "area-listings" block of a realtor page (empty: the empty state, naming the city)
function cardsBlock(ctx, pth, sec, o) {
  const cards = (o.fx ? FX : feed(pth, sec)).map(cardView);
  if (!cards.length) return o.empty ? listingsEmpty(ctx, o.slug && cityBySlug[o.slug]) : '';
  return cardsFrom(ctx, cards, o);
}
// the measuring build adds one filled block per template, below the fold (see FX); nothing in any other build
const FXDONE = new Set();
const fxOnce = (tpl, fn) => (FX.length && !FXDONE.has(tpl) && FXDONE.add(tpl)) ? fn() : '';
function faqBlock(ctx, pth, sec = 'questions') {
  const items = feed(pth, sec).map(faqView);
  return items.length ? { html: block('faq', { ...ctx, faqSec: { headingHtml: heading('Frequently *asked\u00a0questions*'), items } }), items } : { html: '', items: [] };
}
const NUMBERS = ['Population (estimate, July 1, 2025)', 'Median value of owner-occupied homes', 'Homes lived in by their owners', 'Median gross rent', 'Average commute to work'];
const valueEntry = (c) => `<section class="tint pg-value" id="value" aria-labelledby="value-h"><div class="wrap"><p class="eyebrow">Home value</p><h2 class="title" id="value-h">${heading(`What is your ${c.name} home *worth*?`)}</h2>
  <form class="hv-form pg-value-form" id="hv-form" action="/home_value" method="post"><label for="hv-addr">Your home address</label><div class="pg-value-row"><input class="input" id="hv-addr" name="address" type="text" autocomplete="street-address" placeholder="e.g. 123 Main St, ${esc(c.name)}"><button class="btn btn-pri" id="hv-btn" type="submit">Get my home value</button></div>
  <small class="note">Free, no obligation. An estimate from recent sales, not an appraisal. <a href="/privacy_policy">Privacy policy</a> <a href="/tos">Terms</a></small></form></div></section>`;
const cityFacts = (area) => false && area ? { facts: NUMBERS.map((l) => area.data.localFacts.find((f) => f.label === l)).filter(Boolean), factsTitle: `${area.data.name} in numbers`, factsQ: rich(area.data.intro || ''), factsSource: 'U.S. Census Bureau QuickFacts (ACS 2020-2024; population: 2025 estimate), read 2026-10-28' } : { facts: [], factsTitle: '', factsSource: '', factsQ: '' };
const prose = (ctx, html, { label, related: rel = [], relatedTitle = 'Nearby', ctaHref = '/connect', ctaLabel = 'Send us a message', area = null }) =>
  block('prose', { ...ctx, prose: { html: rich(html), label, related: rel, relatedTitle, ctaHref, ctaLabel, ...cityFacts(area) } });

// ------------------------------------------------------------------ 5. JSON-LD
const ORG = { '@type': 'RealEstateAgent', '@id': `${ORIGIN}/#organization`, name: site.name, url: `${ORIGIN}/`, telephone: digits(S.phone), image: `${ORIGIN}${P.orgLogo}`, logo: `${ORIGIN}${P.orgLogo}`,
  address: { '@type': 'PostalAddress', streetAddress: S.address.street, addressLocality: S.address.city, addressRegion: S.address.region, postalCode: S.address.postalCode, addressCountry: 'US' },
  areaServed: cities.map((c) => ({ '@type': 'City', name: `${c.name}, CA` })), sameAs: [site.instagram],
  hasCredential: S.licences.filter((l) => !/^NMLS/.test(l.authority) && !/broker of record \(/.test(l.authority)).map((l) => ({ '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: `${l.authority} ${l.number}`, url: l.source, recognizedBy: /^NMLS/.test(l.authority) ? { '@type': 'Organization', name: 'Nationwide Multistate Licensing System (NMLS)' } : { '@type': 'GovernmentOrganization', name: 'California Department of Real Estate' } })) };
// the date the content was written (rows have no per-page date yet): a content date, so two builds give the same sitemap (GT-013)
const CONTENT_DATE = P.contentDate;
function trailOf(pth) {
  const cp = contract.pages.find((p) => p.path === pth);
  if (pth === '/') return [['Home', '/']];
  if (pth === '/404') return [['Home', '/']];
  if (pth === '/listings/') return [['Home', '/'], ['Our listings', '/listings/']];
  if (cp && cp.bind) return [['Home', '/'], ['Areas we serve', '/areas-we-serve/'], [LABEL_OF(pth), pth]];
  if (cp) return [['Home', '/'], [byId.get(`page:${pth}`).data.title, pth]];
  const r = rows.concat(FX).find((x) => (x.collection === 'team' && teamHref(x) === pth) || (x.collection === 'listings' && listingHref(x) === pth));
  if (r && r.collection === 'team') return [['Home', '/'], ['Team', '/team'], [r.data.name, pth]];
  const c = r && cityBySlug[byId.get(r.data.area).data.slug];
  return [['Home', '/'], [`Homes for sale in ${c.name}`, c.homes], [r.data.street, pth]];
}
const breadcrumbLd = (pth) => ({ '@type': 'BreadcrumbList', itemListElement: trailOf(pth).map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: ORIGIN + u })) });
const ld = (...objs) => objs.filter(Boolean).map((o) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...o }).replace(/</g, '\\u003c')}</script>`).join('');
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const faqLd = (items) => items.length ? { '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: strip(f.answerHtml) } })) } : null;
const webPage = (pth, name, description) => ({ '@type': 'WebPage', name, url: ORIGIN + pth, ...(description ? { description } : {}), isPartOf: { '@id': `${ORIGIN}/#website` } });
const AVAIL = { 'coming-soon': 'https://schema.org/PreOrder', active: 'https://schema.org/InStock', pending: 'https://schema.org/LimitedAvailability', sold: 'https://schema.org/SoldOut' };
const listingLd = (d, pth, c, agent) => ({ '@type': 'RealEstateListing', name: d.street, url: ORIGIN + pth, description: strip(rich(d.description)).slice(0, 300), ...(d.listedOn ? { datePosted: d.listedOn } : {}),
  image: d.photos.map((im) => ORIGIN + im.asset), isPartOf: { '@id': `${ORIGIN}/#website` },
  about: { '@type': 'Accommodation', name: d.street, address: { '@type': 'PostalAddress', streetAddress: d.street, addressLocality: d.address.city, addressRegion: d.address.region, ...(d.address.postalCode ? { postalCode: d.address.postalCode } : {}), addressCountry: 'US' },
    ...(d.beds != null ? { numberOfBedrooms: d.beds } : {}), ...(d.baths != null ? { numberOfBathroomsTotal: d.baths } : {}), ...(d.livingSqft ? { floorSize: { '@type': 'QuantitativeValue', value: d.livingSqft, unitCode: 'FTK' } } : {}) },
  ...(d.price ? { offers: { '@type': 'Offer', price: d.price.amount, priceCurrency: d.price.currency || 'USD', availability: AVAIL[d.status] } } : {}),
  provider: { '@id': `${ORIGIN}/#organization` } });
const service = (pth, name, c, serviceType) => ({ '@type': 'Service', name, serviceType, url: ORIGIN + pth, provider: { '@id': `${ORIGIN}/#organization` }, areaServed: { '@type': 'City', name: `${c.name}, CA` } });

// ------------------------------------------------------------------ 6. pages
const out = [];
let LISTINGS_EMPTY = true;
function graph(pth, jsonld, description) {
  const type = (contract.pages.find((p) => p.path === pth) || {}).type;
  const ID = { WebPage: '#webpage', RealEstateListing: '#webpage', BreadcrumbList: '#breadcrumb', FAQPage: '#faq', Service: '#service', Person: '#person', WebSite: '#website' };
  const nodes = [...jsonld.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => { const o = JSON.parse(m[1]); delete o['@context']; return o; })
    .filter((o) => !(o['@type'] === 'FAQPage' && ['buyer-guide', 'sell-in-area'].includes(type)))
    .map((o) => ({ ...(ID[o['@type']] && !o['@id'] ? { '@id': o['@type'] === 'WebSite' ? `${ORIGIN}/#website` : `${ORIGIN}${pth}${ID[o['@type']]}` } : {}), ...o }));
  // every page carries the site-wide nodes its references point at, and one WebPage (so no @id dangles)
  const has = (id) => nodes.some((o) => o['@id'] === id);
  if (!has(`${ORIGIN}/#organization`)) nodes.push(ORG);
  if (!has(`${ORIGIN}/#website`)) nodes.push({ '@type': 'WebSite', '@id': `${ORIGIN}/#website`, name: site.name, url: `${ORIGIN}/`, publisher: { '@id': `${ORIGIN}/#organization` } });
  else for (const o of nodes) if (o['@type'] === 'WebSite') { o['@id'] = `${ORIGIN}/#website`; o.publisher = { '@id': `${ORIGIN}/#organization` }; }
  const isPage = (o) => o['@type'] === 'WebPage' || o['@type'] === 'RealEstateListing';
  if (!nodes.some(isPage)) nodes.push({ '@type': 'WebPage', '@id': `${ORIGIN}${pth}#webpage`, name: site.name, url: ORIGIN + pth, isPartOf: { '@id': `${ORIGIN}/#website` }, about: { '@id': `${ORIGIN}/#organization` } });
  for (const o of nodes) if (isPage(o)) { if (!o.description && description) o.description = description; if (nodes.some((x) => x['@type'] === 'BreadcrumbList')) o.breadcrumb = { '@id': `${ORIGIN}${pth}#breadcrumb` }; }
  const clean = (v) => typeof v === 'string' ? v.replace(/\s*\[(?:Q-\d+ · )?client to (?:confirm|send)[^\]]*\]/g, '').trim() : Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v;
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': clean(nodes) }).replace(/</g, '\\u003c')}</script>`;
}
function emit(pth, { seo, main, jsonld = '', bodyClass = '', ctx, noindex = false, variantCss = '' }) {
  jsonld = graph(pth, jsonld + (trailOf(pth).length > 1 ? ld(breadcrumbLd(pth)) : ''), seo.description);
  const template = templateOf(pth);
  if (!CSSFULL && !TPLCSS[template]) stop('WG-2', `src/site-measure.json has no CSS for the template "${template}" (${pth}): run node tools/measure-site.mjs`);
  const css = (CSSFULL ? `<link rel="stylesheet" href="${ASSET.css}">` : TPLCSS[template].head) + (variantCss ? `<style data-variant>${variantCss}</style>` : '');   // a variant's rules come after the page's sheet, so they win
  const html0 = render(partials.layout, { ...ctx, css, wizards: pth === '/connect' ? WIZARDS : `<template id="wz-tpl">${WIZARDS}</template>`, seo, main, jsonld, bodyClass, noindex: !LAUNCH || pth === '/404' || noindex, canonical: pth === '/404' ? '' : ORIGIN + pth }, partials, 'layout');
  const html = LOOK ? LK.markHtml(html0, LOOK.name) : html0;   // a recipe build names its look beside data-v
  const file = pth === '/' ? 'index.html' : pth.endsWith('/') ? `${pth.slice(1)}index.html` : `${pth.slice(1)}.html`;
  out.push({ pth, file, html, seo, template });
}

for (const r of of('pages')) {
  const pg = r.data, pth = pg.path, s = pg.sections || {};
  const cpg = contract.pages.find((p) => p.path === pth);
  const c = cpg.bind && cityBySlug[cpg.bind], area = c && areaRows.find((a) => a.data.slug === c.slug);
  const ctx = chrome(pth);
  const intro = s.intro || {};
  let main = '', jsonld = '';
  const hero = (o) => pageHero(ctx, { photo: (area && area.data.heroImage) || HERO_PHOTO[pth] || HERO_PHOTO.default, headingText: intro.heading || pg.title, lead: intro.lead, ...o });
  const desc = pg.seo.description;
  switch (pg.type) {
    case 'home': {
      const H = s;
      const hctx = { ...ctx, hero: { headingHtml: heading(H.hero.heading), image: { ...photo(H.hero.image) } },
        trust: H.trust, tw: { headingHtml: heading(H['three-ways'].heading), cards: H['three-ways'].cards.map((k) => ({ ...k, textHtml: tbcWrap(esc(k.text)).replace('<span class="tbc">', '<small class="tw-tbc">').replace(/(<small class="tw-tbc">[^<]*)<\/span>/, '$1</small>') })) },
        hs: { headingHtml: heading(H['how-we-sell'].heading), steps: H['how-we-sell'].steps },
        ar: { eyebrow: P.areasHome.eyebrow, headingHtml: heading(P.areasHome.heading), lead: P.areasHome.lead },
        at: { headingHtml: heading(H['about-team'].heading), bodyHtml: H['about-team'].body }, team: feed('/', 'team-grid').map(memberView) };
      const sold = cardsBlock(hctx, '/', 'recently-sold', { id: 'recently-sold', eyebrow: 'Recently sold', headingText: 'Recently *sold*' });
      const fxHome = fxOnce('home', () => listingsBlock(hctx, '/', null, 'our-listings', true) + cardsFrom(hctx, FX.map(cardView), { id: 'recently-sold', eyebrow: 'Recently sold', headingText: 'Recently *sold*' }));
      // the sections in the order of sections.json (home.order moves the movable ones; the hero stays first, the closing call last); a section prints its variant when home.variants names one
      const homeBlocks = {
        hero: () => homeSection('hero', hctx),
        trust: () => block('trust', hctx),
        'three-ways': () => homeSection('three-ways', hctx),
        'home-value': () => block('home-value', hctx),
        'how-we-sell': () => block('how-we-sell', hctx),
        areas: () => block('areas', { ...hctx, cities: routeCities }),
        'our-listings': () => listingsBlock(hctx, '/', null, 'our-listings'),
        'recently-sold': () => sold,
        'about-team': () => block('about-team', hctx),
        partners: () => partnersHtml(),
        'closing-cta': () => block('closing-cta', hctx),
      };
      for (const n of SEC.NAMES) if (!homeBlocks[n]) stop('HOME', 'sections.json names "' + n + '", build.mjs does not build it');
      main = SEC.homeOrder(P.home).map((n) => homeBlocks[n]()).join('') + fxHome;
      jsonld = ld(ORG, { '@type': 'WebSite', name: site.name, url: `${ORIGIN}/` });
      emit(pth, { seo: pg.seo, main, jsonld, bodyClass: 'pg-home', ctx: hctx, variantCss: variantCss() });
      continue;
    }
    case 'agent-in-area': {
      const members = feed(pth, 'area-agents').map(memberView);
      const qa = faqBlock(ctx, pth);
      main = hero({ crumbs: crumbs({ name: 'Areas we serve', href: '/areas-we-serve/' }, { name: `Realtor in ${c.name}`, href: null }),
        ctas: [{ cls: 'btn-pri', href: '#cc-form', label: 'Talk to a local agent' }, { cls: 'btn-sec', href: c.homes, label: `Homes for sale in ${c.name}` }] })
        + prose(ctx, s.body.body, { label: `Realtor in ${c.name}`, related: related(pth, c.slug), ctaHref: '#cc-form', ctaLabel: 'Talk to a local agent', area })
        + block('team-section', { ...ctx, teamSec: { tint: true, eyebrow: 'Your agents', headingHtml: heading(`Agents for *${c.name}*`), allHref: '/team', members,
          emptyHtml: inline(`Every agent on the team can help you in ${c.name}.`), note: inline(sub(P.agentsNote.text, { city: c.name, primary: P.agentsNote.primary, extra: P.agentsNote.extraCities.includes(c.slug) ? P.agentsNote.extra : '' })) } })
        + cardsBlock(ctx, pth, 'area-listings', { id: 'area-listings', eyebrow: `Our listings in ${c.name}`, headingText: `Homes we're selling *in ${c.name}*`, slug: c.slug, empty: true })
        + qa.html + block('closing-cta', ctx)
        + fxOnce('agent-in-area', () => cardsBlock(ctx, pth, 'area-listings', { id: 'area-listings', eyebrow: `Our listings in ${c.name}`, headingText: `Homes we're selling *in ${c.name}*`, slug: c.slug, fx: true }));
      jsonld = ld(service(pth, `Realtor in ${c.name}, CA`, c, 'Real estate agent'), faqLd(qa.items), webPage(pth, pg.title, desc));
      break;
    }
    case 'buyer-guide': {
      const qa = faqBlock(ctx, pth);
      main = hero({ crumbs: crumbs({ name: 'Areas we serve', href: '/areas-we-serve/' }, { name: `Homes for sale in ${c.name}`, href: null }),
        ctas: INTERNAL ? [{ cls: 'btn-pri', href: `${site.homeSearchUrl}?q=${encodeURIComponent(c.name)}`, label: `Search homes in ${c.name}` }, { cls: 'btn-sec', href: '#find', label: 'Tell us what you want' }] : [{ cls: 'btn-pri', href: '#find', label: `Get homes in ${c.name} sent to you` }, { cls: 'btn-sec', href: c.realtor, label: `Realtor in ${c.name}` }] })
        + prose(ctx, s.guide.body, { label: `Homes for sale in ${c.name}`, related: related(pth, c.slug), ctaHref: '#find', ctaLabel: 'Use the home finder', area })
        + listingsBlock(ctx, pth, c.slug, 'area-listings')
        + cardsBlock(ctx, pth, 'area-sold', { id: 'area-sold', eyebrow: `Recently sold in ${c.name}`, headingText: `Recently sold *in ${c.name}*`, slug: c.slug })
        + qa.html
        + fxOnce('buyer-guide', () => listingsBlock(ctx, pth, c.slug, 'area-listings', true));
      jsonld = ld(service(pth, `Homes for sale in ${c.name}, CA`, c, 'Home buying'), webPage(pth, pg.title, desc), faqLd(qa.items));
      break;
    }
    case 'sell-in-area': {
      const qa = faqBlock(ctx, pth);
      main = hero({ crumbs: crumbs({ name: 'Areas we serve', href: '/areas-we-serve/' }, { name: `Sell fast in ${c.name}`, href: null }),
        ctas: [{ cls: 'btn-pri', href: '#hv-form', label: 'Get my home value' }, { cls: 'btn-sec', href: site.tel, label: `Call ${site.phone}` }] })
        + prose(ctx, s.body.body, { label: `Sell your house in ${c.name}`, related: related(pth, c.slug), ctaHref: '#hv-form', ctaLabel: 'Get my home value', area })
        + valueEntry(c)
        + cardsBlock(ctx, pth, 'area-sold', { id: 'area-sold', eyebrow: `Recently sold in ${c.name}`, headingText: `Recently sold *in ${c.name}*`, slug: c.slug })
        + qa.html;
      jsonld = ld(service(pth, `Sell your house in ${c.name}, CA`, c, 'Home selling'), webPage(pth, pg.title, desc), faqLd(qa.items));
      break;
    }
    case 'areas-hub':
      main = hero({ crumbs: crumbs({ name: 'Areas we serve', href: null }) })
        + block('areas', { ...ctx, cities: routeCities, ar: { eyebrow: P.areasHub.eyebrow, headingHtml: heading(P.areasHub.heading), lead: P.areasHub.lead } })
        + (intro.body ? prose(ctx, intro.body, { label: 'How we choose what to cover', related: [{ href: '/buying', label: 'Buying a home' }, { href: '/selling', label: 'Selling your home' }, { href: '/team', label: 'Meet the team' }], relatedTitle: 'Also' }) : '');
      jsonld = ld(webPage(pth, pg.title, desc), ORG);
      break;
    case 'service-page': {
      const qa = faqBlock(ctx, pth);
      const ctas = { '/buying': [INTERNAL ? { cls: 'btn-pri', href: site.homeSearchUrl, label: 'Search homes' } : { cls: 'btn-pri', href: '/areas-we-serve/', label: 'Find your city' }, { cls: 'btn-sec', href: '#cc-form', label: 'Talk to an agent' }],
        '/selling': [{ cls: 'btn-pri', href: '/home_value', label: 'Get my home value' }, { cls: 'btn-sec', href: '#cc-form', label: 'Talk to an agent' }],
        '/financing': [{ cls: 'btn-pri', href: site.tel, label: `Call ${site.phone}` }, { cls: 'btn-sec', href: '/buying', label: 'How buying works' }] }[pth];
      main = hero({ crumbs: crumbs({ name: pg.title, href: null }), ctas })
        + prose(ctx, s.body.body, { label: pg.title, related: pth === '/financing' ? [{ href: '/team', label: 'Meet the team' }, { href: '/buying', label: 'Buying a home' }] : routeCities.map((x) => ({ href: pth === '/selling' ? (x.sell || '/connect') : x.homes, label: pth === '/selling' ? (x.sell ? `Sell fast in ${x.name}` : `Talk to us about ${x.name}`) : `Homes for sale in ${x.name}` })), relatedTitle: pth === '/financing' ? 'Related' : 'Your city', ctaHref: '#cc-form', ctaLabel: 'Talk to an agent' })
        + qa.html + block('closing-cta', ctx);
      jsonld = ld(webPage(pth, pg.title, desc), faqLd(qa.items));
      break;
    }
    case 'home-value':
      main = hero({ crumbs: crumbs({ name: 'Home value', href: null }), ctas: [{ cls: 'btn-pri', href: '#hv-form', label: 'Get my home value' }] }) + block('home-value', ctx);
      jsonld = ld(webPage(pth, pg.title, desc));
      break;
    case 'contact':
      main = hero({ crumbs: crumbs({ name: 'Contact', href: null }), ctas: [{ cls: 'btn-pri', href: site.tel, label: `Call ${site.phone}` }, { cls: 'btn-sec', href: site.sms, label: 'Send a text' }] }) + block('closing-cta', ctx);
      jsonld = ld(webPage(pth, pg.title, desc), ORG);
      break;
    case 'faq': {
      const qa = faqBlock(ctx, pth);
      main = hero({ crumbs: crumbs({ name: 'Questions', href: null }) }) + qa.html + block('closing-cta', ctx);
      jsonld = ld(webPage(pth, pg.title, desc), faqLd(qa.items));
      break;
    }
    case 'reviews': {
      const items = feed(pth, 'reviews').map((x) => ({ author: x.data.author, textHtml: rich(x.data.text), sourceLine: x.data.givenOn ? `${x.data.source}, ${x.data.givenOn}` : P.t.reviewsSource }));
      main = hero({ crumbs: crumbs({ name: 'Reviews', href: null }) })
        // empty (the launch build drops undated reviews, line 46): an honest finished state with a next step, from classes the reviews
        // template's measured CSS already has (.pg-card, .sub, .btn); go-live prep 2026-11-12: the old line named a Google Business
        // Profile the client does not have (facts.md: none found) and gave no next step
        + (items.length ? '' : `<section class="pg-reviews" aria-label="Reviews"><div class="wrap"><div class="pg-card"><p class="sub">No reviews on this page yet</p><p>We have not added client reviews to this page yet. Questions about buying or selling? A local agent gets back to you.</p><p><a class="btn btn-sec" href="/connect">Talk to a local agent</a></p></div></div></section>`)
        + (!items.length ? '' : block('reviews', { ...ctx, reviewsSec: { items, noteHtml: inline('Placeholder: these four reviews come from your current website, with no date or agent named. Your Google reviews will replace them. [client to confirm: are these your clients\' words, when was each given, and may we show them? — draft: shown as on your live site; no dates on file]') } }))
        + block('closing-cta', ctx);
      jsonld = ld(webPage(pth, pg.title, desc));
      break;
    }
    case 'team':
      main = hero({ photo: HERO_PHOTO.team, crumbs: crumbs({ name: 'Team', href: null }) })
        + GROUPS.map(([g, label, title], gi) => { const members = feed(pth, 'team-grid').filter((r) => groupOf(r) === g).map(memberView); return members.length ? block('team-section', { ...ctx, teamSec: { tint: gi % 2 === 1, eyebrow: label, headingHtml: heading(title), allHref: '', members, emptyHtml: '',
          note: g === 'realtors' ? inline(P.t.teamNote) : '' } }).replace(/id="(team-grid|tg-h)"/g, `id="$1-${g}"`).replace('aria-labelledby="tg-h"', `aria-labelledby="tg-h-${g}"`) : ''; }).join('')
        + block('closing-cta', ctx);
      jsonld = ld(webPage(pth, pg.title, desc), ORG);
      break;
    case 'privacy': case 'terms': case 'accessibility': {
      const n = of('notices').find((x) => x.data.slug === cpg && contract.pageTypes[pg.type].sections[0].notice) || of('notices').find((x) => x.data.slug === contract.pageTypes[pg.type].sections[0].notice);
      main = pageHero(ctx, { photo: HERO_PHOTO.default, crumbs: crumbs({ name: pg.title, href: null }), headingText: pg.title, lead: '' })
        + prose(ctx, n.data.text, { label: pg.title, related: [{ href: '/privacy_policy', label: 'Privacy policy' }, { href: '/tos', label: 'Terms of use' }, { href: '/accessibility-statement/', label: 'Accessibility statement' }].filter((x) => x.href !== pth), relatedTitle: 'Also' });
      jsonld = ld(webPage(pth, pg.title, desc));
      break;
    }
    case 'blog-index':
      main = hero({ crumbs: crumbs({ name: 'Articles', href: null }) })
        + block('posts', { ...ctx, postsSec: { items: feed(pth, 'posts').map((x) => ({ href: `/blog/${x.data.slug}/`, title: x.data.title })), emptyHtml: inline(P.t.postsNote) } });
      jsonld = ld(webPage(pth, pg.title, desc));
      break;
    default: throw new Error(`no template for page type ${pg.type}`);
  }
  emit(pth, { seo: pg.seo, main, jsonld, ctx });
}

// item pages: team profiles and own listings (routes from the contract, via place.mjs)
for (const ip of placedAll.itemPages) {
  const r = byId.get(ip.id), ctx = chrome(ip.path);
  if (ip.collection === 'team') {
    const d = r.data, first = d.name.split(' ')[0];
    const cityList = (d.areas || []).map((id) => cityBySlug[byId.get(id).data.slug]);
    const main = pageHero(ctx, { photo: HERO_PHOTO.team, crumbs: crumbs({ name: 'Team', href: '/team' }, { name: d.name, href: null }), headingText: d.name, lead: `${d.role}, ${P.name.full}${(d.licences || []).map((l) => ` · ${l.type === 'DRE' ? 'CA DRE' : 'NMLS'} ${l.number}`).join('')}${brokerOf(d) ? ` · Broker of record: ${brokerOf(d).name}, CA DRE ${brokerOf(d).number}` : ''}` })
      + block('profile', { ...ctx, profile: { name: d.name, first, role: d.role, initials: initials(d.name), avHtml: avHtml(d, 'at-av pg-av'), bioHtml: rich(d.bio), cities: cityList, noCitiesHtml: inline(`[client to confirm: which cities does ${first} work in? — draft: none on file; ${first}'s live profile names none]`),
        phone: d.phone || '', tel: d.phone ? `tel:${digits(d.phone)}` : '', email: d.email || '', licence: (d.licences || []).length ? { authority: d.licences.map((l) => `${l.type === 'DRE' ? 'CA DRE' : 'NMLS'} ${l.number} (${l.status}, read ${l.readOn})`).join(' · '), number: '', source: d.licences[0].source } : null, noLicenceHtml: inline(`Licence number to come.`), languages: (d.languages || []).map((x) => x.name).join(', ') } })
      + block('closing-cta', ctx);
    const creds = (d.licences || []).map((l) => l.type === 'DRE' ? { name: `California DRE real estate salesperson licence ${l.number}`, url: l.source, by: 'California Department of Real Estate' } : { name: `NMLS mortgage loan originator ${l.number}`, url: l.source, by: 'Nationwide Multistate Licensing System (NMLS)' });
    const bk = brokerOf(d);
    const person = { '@type': 'Person', name: d.name, jobTitle: d.role, url: ORIGIN + ip.path, memberOf: { '@id': `${ORIGIN}/#organization` }, ...(bk ? { worksFor: { '@type': 'RealEstateAgent', name: bk.name, identifier: `CA DRE ${bk.number}`, url: bk.source } } : {}), ...(d.phone ? { telephone: digits(d.phone) } : {}), ...(d.email ? { email: d.email } : {}), ...(d.photo ? { image: ORIGIN + d.photo.asset } : {}),
      ...(creds.length ? { hasCredential: creds.map((x) => ({ '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: x.name, url: x.url, recognizedBy: { '@type': 'Organization', name: x.by } })) } : {}) };
    emit(ip.path, { seo: { title: `${d.name} | ${P.name.full}`.slice(0, 60)   /* the title "Realtor" stays out of <title>: it would compete with the "realtor in <city>" pages (GT-003) */, description: `${d.name}, ${d.role} at ${P.name.full}${dreOf(d) ? `, CA DRE ${dreOf(d).number}` : ''}. Contact ${first} about buying or selling a home.` }, main, jsonld: ld(person), ctx });
  } else if (ip.collection === 'listings') {
    const d = r.data, c = cityBySlug[byId.get(d.area).data.slug], agent = byId.get(d.agent);
    const facts = [['Status', isSample(r) ? 'Sample' : STATUS[d.status]], ['Price', money(d.price) || '<span class="tbc">[client to send]</span>'], ['City', `${c.name}, CA`],
      ['Beds', d.beds ?? '<span class="tbc">[client to send]</span>'], ['Baths', d.baths ?? '<span class="tbc">[client to send]</span>'], ['Living area', d.livingSqft ? `${d.livingSqft.toLocaleString('en-US')} sq ft` : '<span class="tbc">[client to send]</span>']].map(([k, v]) => ({ k, v: String(v) }));
    const main = pageHero(ctx, { photo: d.photos[0], crumbs: crumbs({ name: `Homes for sale in ${c.name}`, href: c.homes }, { name: d.street, href: null }), headingText: d.street, lead: `${c.name}, CA. ${isSample(r) ? 'A sample of how your own listings will look.' : ''}` })
      + block('listing', { ...ctx, listing: { photo: photo(d.photos[0]), facts, descriptionHtml: rich(d.description), agent: { name: agent.data.name, href: teamHref(agent) }, cityHref: c.homes, city: c.name } })
      + block('closing-cta', ctx);
    // a sample is not a real home: no RealEstateListing structured data for it; a real listing (a row someone entered) gets one
    emit(ip.path, { seo: { title: `${d.street}, ${c.name} | ${P.name.short}`, description: `${d.street} in ${c.name}, CA: ${isSample(r) ? `a sample of how ${P.name.short} own listings will look on this site.` : `listing details from ${P.name.full}.`}` }, main, jsonld: isSample(r) ? ld(webPage(ip.path, d.street, '')) : ld(listingLd(d, ip.path, c, agent)), ctx });
  }
}

{ // /listings/: our own listings. With none yet: the empty state (the line and the two calls to action), noindex and not in the sitemap
  const pth = '/listings/', ctx = chrome(pth);
  const mine = of('listings'), byDesc = (k) => (a, b) => String(b.data[k] || '').localeCompare(String(a.data[k] || ''));
  const live = mine.filter((l) => l.data.status !== 'sold').sort(byDesc('listedOn')), soldL = mine.filter((l) => l.data.status === 'sold').sort(byDesc('soldOn'));
  LISTINGS_EMPTY = !live.length && !soldL.length;
  const main = pageHero(ctx, { photo: HERO_PHOTO.default, crumbs: crumbs({ name: 'Our listings', href: null }), headingText: 'Our *own listings*', ctas: EMPTY_CTAS,
      lead: live.length ? 'Our own listings, and a home finder: tell us what you want and an agent sends you matching homes.' : EMPTY_LINE })
    + (live.length ? cardsFrom(ctx, live.map(cardView), { id: 'our-listings', eyebrow: 'Our listings', headingText: 'Homes we\'re *selling*' }) : '')
    + (soldL.length ? cardsFrom(ctx, soldL.map(cardView), { id: 'recently-sold', eyebrow: 'Recently sold', headingText: 'Recently *sold*' }) : '')
    + block('closing-cta', ctx)
    + fxOnce('listings-index', () => cardsFrom(ctx, FX.map(cardView), { id: 'our-listings', eyebrow: 'Our listings', headingText: 'Homes we\'re *selling*' }));
  emit(pth, { seo: { title: `Our listings | ${P.name.full}`, description: P.t.listingsDesc },
    main, jsonld: ld(webPage(pth, 'Our listings', `Homes listed by ${P.name.full}.`)), ctx, noindex: LISTINGS_EMPTY });
}

{ const ctx = chrome('/404');
  emit('/404', { seo: { title: `Page Not Found | ${P.name.full}`, description: `This page does not exist. Find homes, a local realtor or a home value from the ${P.name.full} home page.` },
    main: pageHero(ctx, { photo: HERO_PHOTO.default, crumbs: crumbs({ name: 'Page not found', href: null }), headingText: 'Page *not found*', lead: 'The page you asked for is not here.', ctas: [{ cls: 'btn-pri', href: '/', label: 'Go to the home page' }, { cls: 'btn-sec', href: '/areas-we-serve/', label: 'Areas we serve' }] }), ctx }); }

// ------------------------------------------------------------------ 6b. question ids (owner rule 2026-10-28)
const ORDER = ['/', ...contract.pages.map((p) => p.path).filter((x) => x !== '/')];
out.sort((a, b) => (ORDER.indexOf(a.pth) < 0 ? 999 : ORDER.indexOf(a.pth)) - (ORDER.indexOf(b.pth) < 0 ? 999 : ORDER.indexOf(b.pth)) || a.pth.localeCompare(b.pth));
const QUESTIONS = new Map();
for (const o of out) o.html = o.html.replace(/\[client to (confirm|send)(?::\s*([^\]]*))?\]/g, (m, kind, body = '') => {
  if (!QUESTIONS.has(m)) { const [q, ...d] = body.split(' — draft: '); QUESTIONS.set(m, { id: `Q-${String(QUESTIONS.size + 1).padStart(3, '0')}`, kind, question: q.trim(), draft: d.join(' — draft: ').trim(), pages: [] }); }
  const q = QUESTIONS.get(m); if (!q.pages.includes(o.pth)) q.pages.push(o.pth);
  return `[${q.id} · client to ${kind}${body ? ': ' + body : ''}]`;
});
const bare = [...QUESTIONS.values()].filter((q) => q.kind === 'confirm' && (!q.question || !q.draft));
if (bare.length) { console.error(`BUILD STOPPED: ${bare.length} marker(s) without a specific question and draft: ${bare.map((q) => q.pages[0]).join(', ')}`); process.exit(1); }

if (!INTERNAL) {
  for (const o of out) {
    o.html = o.html.replace(/\s*<span class="(?:tbc|ls-tbc|cc-tbc)">\s*\[Q-\d+ · client to (?:confirm|send)[^\]]*\]\s*<\/span>/g, '').replace(/\s*<small class="tw-tbc">\s*\[Q-\d+[^\]]*\]\s*<\/small>/g, '').replace(/\s*\[Q-\d+ · client to (?:confirm|send)[^\]]*\]/g, '')
      .split('<label class="hro-label" for="hro-q">City or ZIP</label>').join('<label class="hro-label" for="hro-q">Where do you want to live?</label>').split('<span data-for="buy" class="on">Search homes</span>').join('<span data-for="buy" class="on">Get matching homes</span>')
      .replace(/<p( class="[^"]*")?>\s*<\/p>/g, '').replace(/<small class="note[^"]*">\s*<\/small>/g, '').replace(/<div class="note">\s*<\/div>/g, '').replace(/\{\{effectiveDate\}\}/g, EFFECTIVE);
    if (/client to (confirm|send)|\[Q-\d/.test(o.html)) { console.error(`BUILD STOPPED: a review marker is left in the client view of ${o.pth}`); process.exit(1); }
    if (new RegExp(P.homeSearchHost.replace(/\./g, '\\.')).test(o.html)) { console.error(`BUILD STOPPED: a home-search link is left in the client view of ${o.pth}`); process.exit(1); }
  }
} else for (const o of out) o.html = o.html.replace(/\{\{effectiveDate\}\}/g, EFFECTIVE);

// ------------------------------------------------------------------ 7. write
fs.rmSync(DIST, { recursive: true, force: true });
const cp = (from, to) => fs.cpSync(from, path.join(DIST, to), { recursive: true });
for (const d of ['brand', 'code', 'fonts', 'stock']) for (const base of [path.join(DESIGN, 'assets', d), PK.at(`assets/${d}`)]) if (fs.existsSync(base)) cp(base, `assets/${d}`);   // the kit's generic assets, then the pack's own over them
// team headshots (client's own photos, tools/team-photos.mjs); the originals in _from-old-site are not shipped
fs.mkdirSync(path.join(DIST, 'assets/team'), { recursive: true });
for (const f of fs.readdirSync(PK.at('assets/team')).filter((n) => n.endsWith('.jpg'))) fs.copyFileSync(path.join(PK.at('assets/team'), f), path.join(DIST, 'assets/team', f));
// own listings' photos (the client's, entered by hand; see draft-site/ADD-A-LISTING.md): assets/listings/<slug>/<file> -> /assets/listings/<slug>/<file>
{ const LP = PK.at('assets/listings'); if (fs.existsSync(LP)) fs.cpSync(LP, path.join(DIST, 'assets/listings'), { recursive: true, filter: (s) => !/_from-old-site|\.md$/i.test(s) }); }
// client view: the hero Buy tab sends people to our own lead form, not the outside home search
if (!INTERNAL) ASSET_SRC.site[2] = ASSET_SRC.site[2].split(S.homeSearchUrl).join('/connect').split('"label":"City or ZIP"').join('"label":"Where do you want to live?"').split('"btn":"Search homes"').join('"btn":"Get matching homes"');
for (const [k, [, , t]] of Object.entries(ASSET_SRC)) if (k !== 'css' || CSSFULL) fs.writeFileSync(path.join(DIST, ASSET[k]), t);
for (const t of Object.values(TPLCSS)) fs.writeFileSync(path.join(DIST, t.href), t.rest);
fs.rmSync(path.join(DIST, 'assets/brand/partners/_src'), { recursive: true, force: true });
for (const dead of ['assets/stock/CREDITS.md', 'assets/code/corridor-cities.json', 'assets/brand/partners/SOURCES.md']) fs.rmSync(path.join(DIST, dead), { force: true });
fs.copyFileSync(PK.at('assets/apple-touch-icon.png'), path.join(DIST, 'assets/apple-touch-icon.png'));
// SIL OFL 1.1 texts of the three families the site uses (google/fonts repo), appended to the public licence file; unused families not shipped
for (const f of fs.readdirSync(path.join(DIST, 'assets/fonts'))) if (/^(fraunces|instrument-sans|manrope)-/.test(f)) fs.rmSync(path.join(DIST, 'assets/fonts', f));
fs.appendFileSync(path.join(DIST, 'assets/fonts/LICENSES.md'), '\n\n## Licence texts of the fonts in use (SIL Open Font License 1.1)\n\n' + fs.readdirSync(path.join(ROOT, 'src/font-licenses')).map((f) => '### ' + f.replace('-OFL.txt', '') + '\n\n' + fs.readFileSync(path.join(ROOT, 'src/font-licenses', f), 'utf8').replace(/^Copyright (\d{4})/m, 'Copyright (c) $1')).join('\n\n'));
fs.rmSync(path.join(DIST, 'assets/fonts/fonts.css'), { force: true });   // the @font-face rules ship inside the hashed app.css
// a recipe's own families (factory/looks/fonts): their woff2 files and licence texts (the @font-face rules are in the recipe's inline CSS)
if (LOOK && LOOK.fontFiles.length) {
  for (const f of LOOK.fontFiles) fs.copyFileSync(f.from, path.join(DIST, 'assets/fonts', f.to));
  fs.appendFileSync(path.join(DIST, 'assets/fonts/LICENSES.md'), '\n\n' + LOOK.fontLicences.map((l) => '### ' + l.family + '\n\n' + l.text.trim()).join('\n\n') + '\n');
}
fs.mkdirSync(path.join(DIST, '.well-known'), { recursive: true });
fs.writeFileSync(path.join(DIST, '.well-known/security.txt'), `Contact: ${ORIGIN}/connect\nExpires: ${P.securityExpires}\nPreferred-Languages: en\nCanonical: ${ORIGIN}/.well-known/security.txt\n`);
const QF = (pth) => { const c = (contract.pages.find((p) => p.path === pth) || {}).bind; try { return c ? JSON.parse(fs.readFileSync(path.join(PK.at(P.files.factsCities), `${c}.json`), 'utf8')).facts[0].source : P.sourceLinks.censusDefault; } catch { return P.sourceLinks.censusDefault; } };
const SRC = [[/U\.S\. Census Bureau|Census Bureau|Census estimate|American Community Survey|ACS 2020-2024|ACS 5-year/, (pth) => QF(pth)], [/Homes\.com/, () => P.sourceLinks.agentProfile], [/DRE public lookup|DRE public record/, () => P.sourceLinks.licenceLookup]];
const US = [[/\bneighbourhoods\b/g, 'neighborhoods'], [/\bneighbourhood\b/g, 'neighborhood'], [/\bNeighbourhood\b/g, 'Neighborhood'], [/\bNeighbourhoods\b/g, 'Neighborhoods'], [/\blicences\b/g, 'licenses'], [/\blicence\b/g, 'license'], [/\bLicence\b/g, 'License'], [/\bcentre\b/g, 'center']];
function textPass(html, pth) {
  const head = html.indexOf('<body'); let out = html.slice(0, head), inA = 0, inH = 0, done = new Set(), block = 0;
  for (const part of html.slice(head).split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>)/)) {
    if (part.startsWith('<')) { if (/^<a\b/i.test(part)) inA++; else if (/^<\/a>/i.test(part)) inA--; if (/^<h[1-6]\b/i.test(part)) inH++; else if (/^<\/h[1-6]>/i.test(part)) inH--; if (/^<(p|li|dd|h[1-6]|small|figcaption)\b/i.test(part)) { block++; done = new Set(); } out += part; continue; }
    let t = part; if (!inH) for (const [re, to] of US) t = t.replace(re, to);   // headings keep the approved brief's wording (GT-005)
    if (!inA) {
      t = t.split(P.phone.display).join(`<a href="tel:${P.phone.tel}">${P.phone.display}</a>`);
      for (const [re, url] of SRC) { const k = String(re); if (done.has(k)) continue; const m = t.match(re); if (m) { t = t.replace(re, (x) => `<a href="${url(pth)}" rel="noopener">${x}</a>`); done.add(k); } }
    }
    out += t;
  }
  return out;
}
for (const o of out) o.html = textPass(o.html, o.pth);
const usedImg = new Set();
const missingSlots = new Set();
for (const o of out) o.html = IMG.html(o.html, path.join(DIST, 'assets'), usedImg, SLOTS, { push: (k) => missingSlots.add(k) });
if (missingSlots.size) stop('WG-3', `${missingSlots.size} image slot(s) have no measured sizes in src/site-measure.json (run node tools/measure-site.mjs): ${[...missingSlots].slice(0, 4).join(' || ')}`);
fs.mkdirSync(path.join(DIST, 'assets/img'), { recursive: true });
for (const f of usedImg) fs.copyFileSync(f, path.join(DIST, 'assets/img', path.basename(f)));
for (const o of out) { const f = path.join(DIST, o.file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, o.html); }
const urls = [...new Set([...placed.sitemap, ...(LISTINGS_EMPTY ? [] : ['/listings/'])])].sort();
fs.mkdirSync(META, { recursive: true });
if (INTERNAL) fs.writeFileSync(path.join(META, 'questions.json'), JSON.stringify([...QUESTIONS.values()], null, 1) + '\n');
fs.writeFileSync(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${ORIGIN}${u}</loc><lastmod>${CONTENT_DATE}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// _redirects (Cloudflare Pages): one row of the "redirects" collection per old URL of the client's site (content/rows.json; the core collection has from, to, code).
// Static rules first, then the splat rules (Cloudflare runs the file top to bottom, first match wins; limits 2000 static, 100 dynamic). Every target must be a page this build wrote.
{
  const RED = of('redirects'), built = new Set(out.map((o) => o.pth)), seen = new Set(), problems = [];
  for (const r of RED) {
    const { from, to, code } = r.data;
    if (!from.startsWith('/') || !to.startsWith('/')) problems.push(`${r.id}: from and to must start with /`);
    if (from === to) problems.push(`${r.id}: ${from} redirects to itself`);
    if (seen.has(from)) problems.push(`${r.id}: duplicate source ${from}`); seen.add(from);
    if (/[?#\s]/.test(from)) problems.push(`${r.id}: Cloudflare ignores query strings and fragments in a source: ${from}`);
    if (!to.includes('*') && !to.includes(':') && !built.has(to) && !built.has(to.replace(/\/$/, '')) && !built.has(to + '/')) problems.push(`${r.id}: target ${to} is not a built page`);
  }
  const isDyn = (r) => r.data.from.includes('*') || r.data.from.includes(':');
  if (RED.filter((r) => !isDyn(r)).length > 2000) problems.push('more than 2000 static redirects');
  if (RED.filter(isDyn).length > 100) problems.push('more than 100 dynamic redirects');
  if (problems.length) { for (const p of problems) console.error(`BUILD STOPPED: redirects ${p}`); process.exit(1); }
  const sorted = [...RED.filter((r) => !isDyn(r)), ...RED.filter(isDyn)];
  if (sorted.length) fs.writeFileSync(path.join(DIST, '_redirects'), sorted.map((r) => `${r.data.from} ${r.data.to} ${r.data.code}`).join('\n') + '\n');
}
fs.writeFileSync(path.join(DIST, 'robots.txt'), LAUNCH ? `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
fs.writeFileSync(path.join(DIST, '_headers'), ['/*', '  Strict-Transport-Security: max-age=31536000; includeSubDomains', '  X-Content-Type-Options: nosniff', '  Referrer-Policy: strict-origin-when-cross-origin',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()', '  X-Frame-Options: DENY', '  Cross-Origin-Opener-Policy: same-origin',
  `  Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self' ${new URL(S.homeSearchUrl).origin}; frame-ancestors 'none'; base-uri 'self'; object-src 'none'`,
  ...(LAUNCH ? [] : ['  X-Robots-Tag: noindex, nofollow']), '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', ''].join('\n'));
// ------------------------------------------------------------------ 8. WG-6 llms.txt, then the static writing-gate checks on what was written
const LLMS_SECTION = { home: 'Pages', 'service-page': 'Pages', 'home-value': 'Pages', contact: 'Pages', faq: 'Pages', reviews: 'Pages', 'blog-index': 'Pages', 'areas-hub': 'Areas', 'agent-in-area': 'Areas', 'buyer-guide': 'Areas', 'sell-in-area': 'Areas', team: 'Team', 'team-profile': 'Team', legal: 'Policies' };
const llmsPages = out.filter((o) => LLMS_SECTION[o.template]).map((o) => ({ pth: o.pth, title: o.seo.title, description: o.seo.description, section: LLMS_SECTION[o.template] }));
fs.writeFileSync(path.join(DIST, 'llms.txt'), WG.llmsText({ name: site.name, blurb: out.find((o) => o.pth === '/').seo.description, origin: ORIGIN, pages: llmsPages }));
if (!CSSFULL) {
  const builtPaths = new Set(out.map((o) => o.pth));
  const bad = [];
  for (const o of out) {
    const html = fs.readFileSync(path.join(DIST, o.file), 'utf8');
    for (const h of WG.blockingStylesheets(html)) bad.push(`WG-1 ${o.pth}: render-blocking <link rel=stylesheet href="${h}"> in the head`);
    const inl = zlib.gzipSync(html.slice(0, html.indexOf('</head>')).match(/<style\b[^>]*>[\s\S]*?<\/style>/g)?.join('') || '').length;
    if (inl > WG.WG1_INLINE_MAX) bad.push(`WG-1 ${o.pth}: inline CSS is ${(inl / 1024).toFixed(1)} KiB gzip, over ${WG.WG1_INLINE_MAX / 1024} KiB`);
    for (const v of WG.ariaViolations(html)) bad.push(`WG-5 ${o.pth}: ${v}`);
  }
  for (const v of WG.llmsViolations(fs.readFileSync(path.join(DIST, 'llms.txt'), 'utf8'), site.name, ORIGIN, builtPaths)) bad.push(`WG-6 ${v}`);
  for (const v of WG.headerViolations(fs.readFileSync(path.join(DIST, '_headers'), 'utf8'))) bad.push(`WG-7 ${v}`);
  if (bad.length) { for (const b of bad.slice(0, 12)) console.error(`BUILD STOPPED: ${b}`); console.error(`(${bad.length} writing-gate problem(s))`); process.exit(1); }
}
fs.mkdirSync(path.join(META, '.build-meta'), { recursive: true });
fs.writeFileSync(path.join(META, '.build-meta', `${path.basename(DIST)}.json`), JSON.stringify({ css: CSSFULL ? ASSET.css : null, pages: out.map((o) => ({ pth: o.pth, file: o.file, template: o.template })) }, null, 1));
const contractPages = contract.pages.length, items = placed.itemPages.length;
console.log(`${INTERNAL ? 'INTERNAL view (review markers + home search on)' : LAUNCH ? 'LAUNCH view (no markers, no home search, no samples)' : 'CLIENT view (no markers, no home search; samples marked)'}`);
console.log(`BUILT ${out.length} pages (${contractPages} contract pages + ${items} item pages + the /listings/ page + 404) -> ${path.relative(process.cwd(), DIST)}${LAUNCH ? ' (launch build: indexable, for the gate only)' : ' (preview: noindex)'}`);
console.log(`content: contract VALID, ${rows.length} rows, draft problems 0; not yet publishable: ${res.publishRows} rows ${JSON.stringify(res.publish)}`);
