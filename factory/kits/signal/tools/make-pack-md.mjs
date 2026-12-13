// node tools/make-pack-md.mjs [--check]: writes PACK.md (the written shape of a pack) from pack.schema.json, the row rules of lib/pack-check.mjs and the file table below.
// With --check it writes nothing and exits 1 when PACK.md is not what this would write (test/pack-md.test.mjs runs it), so the text cannot drift from the code.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEEDS, ROW_FIELDS, BODY_TYPES } from '../lib/pack-check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const S = JSON.parse(fs.readFileSync(path.join(KIT, 'pack.schema.json'), 'utf8'));

// where a key shows when the removal pass could not see it (it saw pages; these are in scripts, headers and files)
const SHOWS = {
  'phone.display': 'every page with a form: the line "Not sent: please call <phone>." (src/pages/wizard.js); in running text the build links it to tel:',
  'demo.phone': 'home page closing band: the phone the demo button fills in (src/v4/site.js)',
  homeSearchHost: 'no page: the build stops when a link to this host is left in the client view',
  't.reviewsSource': 'reviews page: the source line of a review that has no givenOn date',
  route: 'home page, areas hub and the finder forms: the city list and the map, in this order',
  contentDate: 'sitemap.xml: lastmod of every page',
  securityExpires: '/.well-known/security.txt: the Expires line',
  ogImage: 'every page: the share-picture meta tags',
  orgLogo: 'every page: the logo of the business in the page data (JSON-LD)',
  origin: 'every page: canonical link, sitemap, JSON-LD, security.txt',
  slug: 'the brand file names /assets/brand/<slug>-*.svg (header, footer, closing band, wizard)',
  'files.contract': 'no page: where the pack keeps this file', 'files.rows': 'no page: where the pack keeps this file', 'files.plan': 'no page: where the pack keeps this file', 'files.measure': 'no page: where the pack keeps this file', 'files.fxRows': 'no page', 'files.factsCities': 'city pages: the source link of a Census sentence',
  clientWords: 'no page: test/no-client-words.test.mjs reads it',
  look: 'every page: colours and type',
  home: 'the home page: the order of its sections and their variants',
  photoLicenceUrls: 'photo credits: a credit that matches a key becomes a link to that licence (UNPROVEN: the plain pack has none)',
  'sourceLinks.agentProfile': 'running text that says Homes.com: becomes a link', 'sourceLinks.licenceLookup': 'running text that says DRE public lookup: becomes a link', 'sourceLinks.censusDefault': 'running text that cites the Census when the city has no facts file: becomes a link',
  widePattern: 'UNPROVEN: the city view flag "wide" (a slug that matches); where a template reads it was not traced',
  brokerOf: 'agent profile pages: the broker of record', brokerName: 'agent profile pages: the broker company name',
  'files': 'no page',
};

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const need = (n) => (n === 'stops' ? 'yes (the build stops)' : n === 'changes' ? 'yes (the output changes)' : n === 'optional' ? 'no (optional)' : n === 'none' ? 'no' : 'no');
const typ = (s) => [].concat(s.type || '').join(' or ') + (s.minItems ? ' (at least ' + s.minItems + ')' : '');
const rows = [];
function walk(s, key, req) {
  if (key) {
    const shows = SHOWS[key] || s['x-shows'] || '';
    rows.push('| ' + esc('`' + key + '`') + ' | ' + esc(typ(s)) + ' | ' + esc(need(req && s['x-needed'] === undefined ? 'stops' : s['x-needed'])) + ' | ' + esc(shows || '-') + ' | ' + esc(s['x-absent'] || '-') + ' | ' + esc(s.description || '') + ' |');
  }
  if (s.properties && !(key === 'heroPhotos')) for (const [k, v] of Object.entries(s.properties)) walk(v, key ? key + '.' + k : k, (s.required || []).includes(k));
  if (s.items && s.items.properties) walk({ ...s.items, description: s.items.description }, key + '[]', true);
}
function walkHero() {
  const h = S.properties.heroPhotos; const out = [];
  for (const k of ['default', 'team']) walk(h.properties[k], 'heroPhotos.' + k, true);
  const ex = h.properties['/buying'];
  const fields = Object.entries(ex.properties).map(([k, v]) => ['heroPhotos.<page path>.' + k, v]);
  for (const [k, v] of fields) walk({ ...v, description: (v.description || '') + 'one entry for each page that has its own picture (this pack: ' + Object.keys(h.properties).filter((x) => x.startsWith('/')).join(', ') + ')' }, k, false);
  return out;
}
for (const [k, v] of Object.entries(S.properties)) { walk(v, k, S.required.includes(k)); if (k === 'heroPhotos') walkHero(); }
// walk() has no index of the array items key for a plain array: add items rows with their own props
const keyTable = rows.join('\n');

const FILES = [
  ['pack.json', 'JSON object', 'yes', 'every page', 'check-pack names the first fault; a raw build stops with a stack trace', 'every client value; the next table'],
  ['rows.json', 'JSON array of { id, collection, data }', 'yes', 'every page: all text, the team, the areas, reviews, FAQs, notices, redirects', 'raw build: ENOENT stack trace', 'the rows the platform validates; fields the build reads beyond the validator are listed below'],
  ['contract.json', 'JSON: the site contract (pages, page types, collections)', 'yes', 'the page list and every rule the rows are checked against', 'raw build: ENOENT stack trace', 'its path comes from pack.json files.contract'],
  ['site-measure.json', 'JSON: inputs { css, markup }, css.templates, slots', 'yes', 'no page: which CSS each page loads and the picture sizes', 'raw build: "BUILD STOPPED: WG-2 src/site-measure.json is missing"; a stale one: "...is stale". Make it with tools/measure-site.mjs (not in this kit: UNPROVEN where it is); for a pack whose coverage you accept, tools/stamp-measure.mjs --pack <dir>', 'the hashes depend on the kit styles and on every pack value a template fills in'],
  ['plan/sitemap.json', 'JSON: { links: [{ from, to, anchor, type }] }', 'yes', 'every page: the related-links list (build.mjs: PLAN.links filtered by page)', 'raw build: ENOENT stack trace', 'its path comes from pack.json files.plan'],
  ['fragments/areas-map.html', 'HTML: the map of the cities', 'yes', 'home page and areas hub: the map in the areas band', 'raw build: ENOENT stack trace', 'a template says @@file:areas-map.html@@; the map base picture is /assets/code/corridor-base.jpg'],
  ['assets/brand/<slug>-wordmark.svg, -wordmark-light.svg, -mark.svg, -mark-light.svg', 'SVG', 'yes', 'header (wordmark), footer (wordmark-light), page layout and closing band (mark, mark-light)', 'raw build: runs; the page shows a broken picture. check-pack stops', 'the file names are fixed in the kit templates; <slug> is pack.json slug'],
  ['assets/brand/partners/*.svg', 'SVG', 'only the ones pack.json partners.items[].mark names', 'home page: the partners band', 'raw build: runs; broken picture. check-pack stops', ''],
  ['assets/stock/home-hero.jpg (the file rows.json page:/ hero.image.asset names)', 'JPEG, at least 1600 px wide', 'yes', 'home page: hero picture', 'raw build: runs; no sized copies are made and the picture is broken. check-pack stops', 'width 1600 or more is a platform rule (I-MEDIA-SIZE); pictures of 700 px or more get WebP and AVIF copies made with ffmpeg'],
  ['assets/stock/<area photo> (rows.json area heroImage.asset)', 'JPEG, at least 1200 px wide', 'one per area row', 'the city pages: hero picture', 'raw build: runs; no sized copies, broken picture. check-pack stops', ''],
  ['assets/stock/<file> for pack.json heroPhotos.*.file, photos.hills/lake .file, og image, partners.bg', 'JPEG', 'yes, each named one', 'the page the key names (see the key table)', 'raw build: runs; broken picture. check-pack stops', ''],
  ['assets/stock/home-stone-trees-crop.jpg', 'JPEG', 'yes (the name is fixed in src/v4/partials/closing-cta.html)', 'closing band', 'raw build: runs; broken picture. check-pack stops', 'a fixed name in the kit: see "What the kit fixes"'],
  ['assets/stock/CREDITS.md', 'Markdown', 'yes, may hold only a header', 'no page: the credit table (the build deletes it from the output)', 'raw build: crash (readFileSync)', ''],
  ['assets/team/<name>.jpg', 'JPEG, 160 x 160 or larger', 'one per team row that has photo.asset', 'team page and agent profile pages', 'raw build: runs; broken picture. check-pack stops. Only names that end .jpg are copied', 'the assets/team folder must exist'],
  ['assets/code/home-value-value-card-v4.png', 'PNG', 'yes (fixed name in src/v4/partials/home-value.html)', 'home page home-value section: the card', 'raw build: runs; broken picture. check-pack stops', ''],
  ['assets/code/corridor-base.jpg', 'JPEG', 'yes (named by fragments/areas-map.html and src/v4/partials/areas.html)', 'the map base', 'raw build: runs; broken picture. check-pack stops', ''],
  ['assets/apple-touch-icon.png', 'PNG', 'yes', 'every page: the home-screen icon', 'raw build: crash (copyFile). check-pack stops', ''],
  ['assets/listings/<slug>/<file>', 'JPEG', 'no', 'listing pages', 'the build skips the folder', 'the plain pack has none: the listing pages are UNPROVEN with plain data'],
  ['assets/img-cache/', 'cache folder', 'no', 'no page', 'the build makes its own cache under --meta', ''],
  ['facts/cities/<city slug>.json', 'JSON: { facts: [{ source }] }', 'no', 'city pages: the source link of a Census sentence', 'the link is pack.json sourceLinks.censusDefault', 'path from pack.json files.factsCities'],
  ['fx-rows.json', 'JSON array', 'no', 'no page: read only with --css-full --fx', 'no effect on a normal build', 'path from pack.json files.fxRows'],
];
const fileTable = FILES.map((f) => '| ' + f.map((c) => esc(c)).join(' | ') + ' |').join('\n');
const needList = Object.entries(NEEDS).map(([id, ps]) => '- `' + id + '`: ' + ps.map((p) => '`' + p + '`').join(', ')).join('\n');
const fieldList = Object.entries(ROW_FIELDS).map(([c, ps]) => '- `' + c + '`: ' + ps.map((p) => '`' + p + '`').join(', ')).join('\n');

const md = fs.readFileSync(path.join(KIT, 'tools/pack-md-template.md'), 'utf8')
  .replace('<<FILES>>', fileTable).replace('<<KEYS>>', keyTable).replace('<<NEEDS>>', needList).replace('<<FIELDS>>', fieldList).replace('<<BODYTYPES>>', [...BODY_TYPES].join(', '));
const target = path.join(KIT, 'PACK.md');
if (process.argv.includes('--check')) {
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== md) { console.error('PACK.md is not current: run node tools/make-pack-md.mjs'); process.exit(1); }
  console.log('PACK.md is current'); process.exit(0);
}
fs.writeFileSync(target, md);
console.log('wrote PACK.md: ' + md.split('\n').length + ' lines');
