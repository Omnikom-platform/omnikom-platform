// The pack checker: can this pack build? One fault per problem, each naming the file, the key and what is wrong.
// Used by check-pack.mjs (the command) and lib/precheck.mjs (the build runs it first and stops with the same lines).
// What it checks, in order:
//   1 pack.json against pack.schema.json (required keys, types), 2 the files pack.json names (contract, rows, plan, measure),
//   3 contract and rows with the platform's validator (the contract VALID, every row valid as a draft; plus the required fields that a draft lets pass),
//   4 what the build reads out of the rows (settings, the home page, every picture), 5 every @@key@@ / @@file:x@@ / __PK_x__ the kit's templates hold,
//   6 every /assets/... file the templates, pack.json and the rows point to, 7 site-measure.json is fresh for this pack.
// It is a check of the pack's shape, not a build: a pack that passes can still stop the build for a reason it does not model (see PACK.md, "What check-pack does not check").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeFill } from './fill.mjs';
import { measureInputs } from './measure-inputs.mjs';
import { validate } from './schema-lite.mjs';
import { check as checkContent } from './platform.mjs';
import { checkHome } from './sections.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(html|css|js|mjs|json|svg|txt|md)$/i;
const IMG_EXT = 'svg|png|jpe?g|webp|avif|gif|ico|woff2';
const ASSET_RE = new RegExp('/assets/([A-Za-z0-9_.\\-/]+?\\.(?:' + IMG_EXT + '))(?![A-Za-z0-9_.])', 'g');
const at = (o, p) => p.replace(/\[(\d+)\]/g, '.$1').split('.').reduce((x, k) => (x == null ? x : x[k]), o);
const str = (v) => typeof v === 'string' && v.trim() !== '';
const walkFiles = (dir, out = []) => { if (!fs.existsSync(dir)) return out; for (const n of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, n.name); if (n.isDirectory()) walkFiles(p, out); else if (TEXT.test(n.name)) out.push(p); } return out; };

// What the build reads out of the rows and the contract's draft check does not catch: found by removing each field of one row of each kind and building (PACK.md).
export const NEEDS = {
  settings: ['businessName', 'phone', 'homeSearchUrl', 'address.street', 'address.city', 'address.region', 'address.postalCode', 'licences[0].authority', 'licences[0].number', 'licences[1].authority', 'licences[1].number'],
  'page:/': ['sections.hero.image.asset', 'sections.hero.image.alt', 'sections.trust.items[0].label', 'sections.trust.items[0].value.value', 'sections.trust.items[1].label', 'sections.trust.items[1].value.value',
    'sections.three-ways.heading', ...[0, 1, 2].flatMap((i) => ['title', 'text', 'linkLabel', 'linkTo'].map((k) => 'sections.three-ways.cards[' + i + '].' + k)),
    'sections.home-value.heading', 'sections.home-value.lead', ...[0, 1, 2, 3].map((i) => 'sections.home-value.points[' + i + '].text'),
    'sections.how-we-sell.heading', ...[0, 1, 2, 3, 4].flatMap((i) => ['title', 'text'].map((k) => 'sections.how-we-sell.steps[' + i + '].' + k)),
    'sections.about-team.heading', 'sections.about-team.body', 'sections.closing-cta.heading', 'sections.closing-cta.lead'],
};

// Fields every row of a kind must hold for the build to read it (found by removing each field of one row of each kind and building, PACK.md R1).
export const ROW_FIELDS = { areas: ['name', 'slug', 'heroImage.alt'], faqs: ['question'], notices: ['slug', 'text'], redirects: ['from', 'to'], testimonials: ['author'], team: ['name', 'role'], pages: ['seo.title', 'seo.description'] };
export const BODY_TYPES = new Set(['service-page', 'agent-in-area', 'sell-in-area']);   // these page types print sections.body
const SMS_LINE = /Message and data rates may apply; reply STOP to opt out\./;

export function checkPack(dir, opts = {}) {
  const kit = opts.kit || KIT;
  const faults = [];
  const seen = new Set();
  const add = (file, key, msg) => { const k = file + '|' + key + '|' + msg; if (!seen.has(k)) { seen.add(k); faults.push({ file, key, msg }); } };
  const root = path.resolve(dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) { add(String(dir), '', 'the pack folder does not exist'); return faults; }
  const readJson = (rel, what) => {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) { add(rel, '', 'is missing' + (what ? ' (' + what + ')' : '')); return undefined; }
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { add(rel, '', 'is not valid JSON: ' + e.message.slice(0, 120)); return undefined; }
  };

  // 1 pack.json
  const P = readJson('pack.json', 'every client value');
  if (P === undefined) return faults;
  const schema = JSON.parse(fs.readFileSync(path.join(kit, 'pack.schema.json'), 'utf8'));
  for (const x of validate(P, schema)) add('pack.json', x.key, x.msg);
  for (const x of checkHome(P.home)) add('pack.json', x.key, x.msg);   // the home page's order and variants (names: sections.json)
  const packKeysBad = new Set(faults.filter((x) => x.file === 'pack.json').map((x) => x.key));

  // 2 the files pack.json names
  const FILES = (P.files && typeof P.files === 'object') ? P.files : {};
  const json = {};
  for (const k of ['contract', 'rows', 'plan', 'measure']) if (str(FILES[k])) json[k] = readJson(FILES[k], 'files.' + k);
  if (json.plan !== undefined && !Array.isArray(json.plan?.links)) add(FILES.plan, 'links', 'must be an array of { from, to, anchor, type }');
  if (json.measure !== undefined && !(json.measure?.inputs && json.measure?.css?.templates && json.measure?.slots)) add(FILES.measure, '', 'must hold inputs, css.templates and slots (made by tools/measure-site.mjs)');
  if (!fs.existsSync(path.join(root, 'fragments'))) add('fragments', '', 'the folder is missing (it holds areas-map.html)');
  for (const d of ['assets/team', 'assets/stock']) if (!fs.existsSync(path.join(root, d))) add(d, '', 'the folder is missing');
  if (!fs.existsSync(path.join(root, 'assets/stock/CREDITS.md'))) add('assets/stock/CREDITS.md', '', 'is missing (the photo credit table; the file may hold only its header)');

  // 3 contract and rows
  const rows = json.rows, contract = json.contract;
  let rowsOk = Array.isArray(rows);
  if (rows !== undefined && !rowsOk) add(FILES.rows, '', 'must be an array of { id, collection, data }');
  if (rowsOk) rows.forEach((r, i) => { if (!(r && str(r.id) && str(r.collection) && r.data && typeof r.data === 'object' && !Array.isArray(r.data))) { rowsOk = false; add(FILES.rows, '[' + i + ']', 'is not { id, collection, data }'); } });
  if (rowsOk && contract && typeof contract === 'object') {
    let res;
    try { res = checkContent({ contract, rows }); } catch (e) { add(FILES.rows, '', 'the platform validator stopped on this content: ' + e.message.slice(0, 160)); }
    if (res) {
      for (const x of res.contract) add(FILES.contract, x.path, x.code + ' ' + x.msg);
      for (const x of res.draft) add(FILES.rows, (x.id + ' ' + (x.path || '')).trim(), x.code + ' ' + x.msg);
    }
    // 4 what the build reads out of the rows
    const byId = new Map(rows.map((r) => [r.id, r.data]));
    for (const [id, paths] of Object.entries(NEEDS)) {
      const d = byId.get(id);
      if (!d) { add(FILES.rows, id, 'the row is missing (the build reads it)'); continue; }
      for (const p of paths) if (!str(at(d, p))) add(FILES.rows, id + ' ' + p, 'is missing or empty (the build reads it)');
    }
    for (const r of rows) {
      for (const p of ROW_FIELDS[r.collection] || []) if (!str(at(r.data, p))) add(FILES.rows, r.id + ' ' + p, 'is missing or empty (the build reads it)');
      if (r.collection === 'pages' && BODY_TYPES.has(r.data.type) && !(r.data.sections?.body && typeof r.data.sections.body === 'object')) add(FILES.rows, r.id + ' sections.body', 'is missing (a ' + r.data.type + ' page prints that section)');
      if (r.collection === 'pages' && r.data.type === 'service-page' && !str(r.data.title)) add(FILES.rows, r.id + ' title', 'is missing or empty (a service-page prints it)');
      if (r.collection === 'team') (Array.isArray(r.data.licences) ? r.data.licences : []).forEach((l, i) => { if (!str(l?.source)) add(FILES.rows, r.id + ' licences[' + i + '].source', 'is missing or empty (the build reads it)'); });
    }
    if (byId.get('notice-form-consent') && !SMS_LINE.test(byId.get('notice-form-consent').text || '')) add(FILES.rows, 'notice-form-consent text', 'must hold the sentence "Message and data rates may apply; reply STOP to opt out." (the forms print it)');
    const S = byId.get('settings');
    if (S) {
      const lic = Array.isArray(S.licences) ? S.licences : [];
      const nmls = lic.find((l) => /^NMLS/.test(l.authority || ''));
      if (!nmls || !str(nmls.number)) add(FILES.rows, 'settings licences', 'needs one licence whose authority starts with "NMLS" and has a number (the partners band and the financing line read it)');
      if (!(S.socials || []).some((s) => s.network === 'instagram' && str(s.url))) add(FILES.rows, 'settings socials', 'needs an entry { network: "instagram", url } (the footer reads it)');
      try { new URL(S.homeSearchUrl); } catch { if (str(S.homeSearchUrl)) add(FILES.rows, 'settings homeSearchUrl', 'is not a full URL'); }
      for (const [dre, broker] of Object.entries(P.brokerOf || {})) {
        if (!lic.some((l) => l.number === broker)) add('pack.json', 'brokerOf.' + dre, 'broker licence ' + broker + ' is not in settings.licences (the build stops: broker not in settings.licences)');
        if (!(P.brokerName && str(P.brokerName[broker]))) add('pack.json', 'brokerName.' + broker, 'is missing (the broker named in brokerOf)');
      }
    }
    // every picture of a row: width, height, alt and credit are read by the build
    const pics = [];
    const walk = (v, p) => { if (Array.isArray(v)) v.forEach((x, i) => walk(x, p + '[' + i + ']')); else if (v && typeof v === 'object') { if (typeof v.asset === 'string') pics.push([p, v]); for (const [k, x] of Object.entries(v)) walk(x, p ? p + '.' + k : k); } };
    for (const r of rows) walk(r.data, r.id);
    for (const [p, im] of pics) {
      const id = p.split(/[.[]/)[0] === p ? p : p.slice(0, p.indexOf(p.slice(p.search(/[.[]/))));
      const rowId = rows.find((r) => p === r.id || p.startsWith(r.id + '.') || p.startsWith(r.id + '['))?.id || p;
      const where = p.slice(rowId.length).replace(/^\./, '');
      const isTeam = /^team/.test(rowId);
      if (!isTeam) for (const k of ['width', 'height']) if (typeof im[k] !== 'number') add(FILES.rows, (rowId + ' ' + where + '.' + k).trim(), 'is missing (a picture needs its width and height as numbers)');
      if (!isTeam && !str(im.credit) && im.alt !== undefined && /^(area|page:)/.test(rowId)) add(FILES.rows, (rowId + ' ' + where + '.credit').trim(), 'is missing (the build reads a picture\'s credit)');
      void id;
    }
  }

  // 5 tokens of the kit's templates, 6 the files they point to
  const F = makeFill(root, P);
  const tplFiles = [...walkFiles(path.join(kit, 'src')), ...walkFiles(path.join(kit, 'design/foundations')), ...walkFiles(path.join(kit, 'design/assets/fonts'))];
  const assetsSeen = new Map();   // asset path -> first place that uses it
  const noteAsset = (text, place) => { for (const m of text.matchAll(ASSET_RE)) if (!assetsSeen.has(m[1])) assetsSeen.set(m[1], place); };
  for (const f of tplFiles) {
    const rel = path.relative(kit, f).split(path.sep).join('/');
    const raw = fs.readFileSync(f, 'utf8');
    for (const m of raw.matchAll(/@@file:([\w.-]+)@@/g)) if (!fs.existsSync(path.join(root, 'fragments', m[1]))) add('fragments/' + m[1], '', 'is missing (the kit\'s ' + rel + ' includes it)');
    for (const m of raw.matchAll(/@@(?!file:)([\w.]+)@@|__PK_(\w+)__/g)) {
      const k = m[1] || m[2], v = F.pick(k);
      if (m[1] ? (typeof v !== 'string' && typeof v !== 'number') : typeof v !== 'string') { if (!packKeysBad.has(k)) add('pack.json', k, 'is missing (the kit\'s ' + rel + ' uses it)'); packKeysBad.add(k); }
    }
    let text = null; try { text = F.fill(raw); } catch { /* the missing token is reported above */ }
    if (text !== null) noteAsset(text, rel);
  }
  const fragDir = path.join(root, 'fragments');
  if (fs.existsSync(fragDir)) for (const f of walkFiles(fragDir)) noteAsset(fs.readFileSync(f, 'utf8'), 'fragments/' + path.basename(f));
  noteAsset(JSON.stringify(P).replace(/\\"/g, '"'), 'pack.json');
  for (const k of ['hills', 'lake']) if (str(P.photos?.[k]?.file)) assetsSeen.set('stock/' + P.photos[k].file, 'pack.json photos.' + k + '.file');
  for (const [k, v] of Object.entries(P.heroPhotos || {})) if (str(v?.file)) assetsSeen.set('stock/' + v.file, 'pack.json heroPhotos.' + k + '.file');
  if (rowsOk) for (const r of rows) noteAsset(JSON.stringify(r.data), r.id);
  for (const [a, place] of assetsSeen) if (!fs.existsSync(path.join(root, 'assets', a)) && !fs.existsSync(path.join(kit, 'design/assets', a))) add('assets/' + a, '', 'is missing (' + place + ' uses it)');
  if (rowsOk) for (const r of rows) if (r.collection === 'team' && str(r.data?.photo?.asset) && !/\.jpg$/.test(r.data.photo.asset)) add(FILES.rows, r.id + ' photo.asset', 'must end in .jpg (the build copies only .jpg files of assets/team)');

  // 7 site-measure.json is fresh
  if (!opts.cssFull && json.measure?.inputs) {
    try {
      const now = measureInputs(F, kit);
      for (const k of ['css', 'markup']) if (json.measure.inputs[k] !== now[k]) add(FILES.measure, 'inputs.' + k, 'is stale: it holds ' + json.measure.inputs[k] + ', this pack and the kit give ' + now[k] + ' (' + (k === 'css' ? 'the stylesheet' : 'a template, a partial or a value filled into one') + ' changed): run node tools/measure-site.mjs, or for a pack whose coverage you accept as is, node tools/stamp-measure.mjs --pack <dir>');
    } catch { /* an unfilled token is reported above */ }
  }
  return faults;
}

export const faultLine = (x) => (x.file + ': ' + (x.key ? x.key + ': ' : '') + x.msg);
