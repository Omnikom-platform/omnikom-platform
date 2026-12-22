// One command: a signed page plan, a facts file with a source per fact and a design sheet -> the finished page(s).
//   node factory/plan-to-site.mjs --plan <dir> --facts <file> --sheet <file> --out <dir> --page <path> [--page <path>] [--page-type <file>]
// Steps, in order, stopping at the first break with the reason: entities-from-plan, from-plan, rows-from-plan, scaffold-design, build.
// <out>/site is the built site, <out>/stopped.txt one line "page, section, missing fact" per stopped section, <out>/work what was made.
// The facts file: { workspace: {slug, industry}, site: {preview_host}, client: <the client record's file, next to it>,
// logo: {file, alt, rightsConfirmed}, facts: [{key, town?, value, source, date, url}] }. The client's name, agent, phone, email, address and
// licences come from the client record only (contracts/client-record.mjs), and a page that shows any other one is refused.
// Exit 0 = built; 1 = stopped or refused (no site is written); 2 = usage.
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entitiesFromPlan } from '../contracts/entities-from-plan.mjs';
import { generate } from '../contracts/from-plan.mjs';
import { readClient, strangers } from '../contracts/client-record.mjs';
import { checkFacts, planPages, withPageType, rowsFromPlan } from '../contracts/rows-from-plan.mjs';
import { validateEntities, validateContract, mergeCore, isMain } from '../contracts/validate.mjs';
import { scaffoldDesign } from './lib/scaffold-design.mjs';
import { buildSite, BuildStop } from './lib/site.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const USAGE = 'usage: node factory/plan-to-site.mjs --plan <dir> --facts <file> --sheet <file> --out <dir> --page <path> [--page <path>] [--page-type <file>]';

class Stop extends Error { constructor(lines, code = 1) { super(lines.join('\n')); this.code = code; } }
const stop = (step, lines) => { throw new Stop([].concat(lines).map((l) => `STOPPED at ${step}: ${l}`)); };

function args(a) {
  const o = { page: [] };
  for (let i = 0; i < a.length; i += 2) {
    const k = a[i].replace(/^--/, '');
    if (!['plan', 'facts', 'sheet', 'out', 'page', 'page-type'].includes(k) || a[i + 1] === undefined) throw new Stop([`unknown or empty argument ${a[i]}`, USAGE], 2);
    if (k === 'page') o.page.push(a[i + 1]); else o[k] = a[i + 1];
  }
  const lack = ['plan', 'facts', 'sheet', 'out'].filter((k) => !o[k]).concat(o.page.length ? [] : ['page']);
  if (lack.length) throw new Stop([`missing ${lack.map((k) => `--${k}`).join(', ')}`, USAGE], 2);
  return o;
}

const readJson = (file, what) => {
  try { return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return stop('the inputs', `${what} is not readable JSON (${file}): ${e.code || e.message}`); }
};

// The logo as the platform's media: PNG only, every non-essential chunk (text, EXIF) taken out, width and height from its header.
const KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'IDAT', 'IEND']);
export function cleanPng(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  const parts = [buf.subarray(0, 8)];
  for (let i = 8; i + 12 <= buf.length;) {
    const end = i + 12 + buf.readUInt32BE(i);
    if (KEEP.has(buf.toString('latin1', i + 4, i + 8))) parts.push(buf.subarray(i, end));
    i = end;
  }
  return { bytes: Buffer.concat(parts), width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export async function planToSite(o) {
  const out = resolve(o.out);
  if (existsSync(out) && readdirSync(out).length) stop('the inputs', `--out ${out} is not empty`);
  const planDir = existsSync(join(o.plan, 'plan', 'sitemap.json')) ? join(o.plan, 'plan') : o.plan;
  const sitemap = readJson(join(planDir, 'sitemap.json'), 'the plan sitemap.json');
  const input = readJson(o.facts, 'the facts file');
  const sheet = readJson(o.sheet, 'the design sheet');
  const spec = readJson(o['page-type'] || join(HERE, '..', 'contracts', 'page-types', 'seller-town.json'), 'the page type');
  const { workspace = {}, facts = [] } = input;
  if (typeof input.client !== 'string') stop('the facts', 'the facts file names no client record ("client": its file)');
  if (input.business) stop('the facts', 'a "business" block is not read: name, phone, email, address and licences come from the client record');
  const client = readClient(readJson(resolve(dirname(o.facts), input.client), 'the client record'));
  if (client.problems.length) stop('the client record', client.problems);
  const { business, agent } = client;

  const { pages, problems } = planPages(sitemap, o.page);
  if (problems.length) stop('the plan', problems);
  const bad = checkFacts(facts);
  if (!workspace.slug || !workspace.industry) bad.push('the workspace block needs slug and industry');
  if (bad.length) stop('the facts', bad);

  let declared;
  try { declared = entitiesFromPlan({ sitemap, pack: workspace.industry, workspace: workspace.slug }).entities; } catch (e) { stop('entities-from-plan', e.message); }
  const entities = withPageType(declared, spec, o.page);
  const wrong = validateEntities(entities, sitemap);
  if (wrong.length) stop('entities-from-plan', wrong.map((p) => `${p.code} ${p.path} ${p.msg}`));

  const contract = generate({ sitemap, business: { industry: workspace.industry }, existing: null, entities, planDir: 'plan' });
  const invalid = validateContract(contract);
  if (invalid.length) stop('from-plan', invalid.map((p) => `${p.code} ${p.path} ${p.msg}`));

  let logo = null, png = null;
  if (input.logo) {
    const file = resolve(dirname(o.facts), input.logo.file || '');
    png = existsSync(file) ? cleanPng(readFileSync(file)) : null;
    if (!png) stop('the facts', `the logo is not a PNG file (${file})`);
    logo = { asset: 'media-logo', alt: input.logo.alt || business.businessName };
  }
  const made = rowsFromPlan({ contract, pages, spec, facts, business, agent, logo });
  mkdirSync(join(out, 'work'), { recursive: true });
  const listed = made.stopped.map((s) => `${s.path}, ${s.section}, ${s.missing}`);
  writeFileSync(join(out, 'stopped.txt'), listed.map((l) => `${l}\n`).join(''));
  console.log(listed.length ? `stopped sections (page, section, missing fact):\n${listed.join('\n')}` : 'stopped sections: none');
  if (made.refused.length) throw new Stop(made.refused.map((r) => `REFUSED ${r.path}: ${r.reason}; no site was written`));

  const at = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const exp = {
    schema: 'omnikom-export/1',
    job: { id: 'plan-to-site', created_at: at },
    site: { id: workspace.slug, preview_host: input.site && input.site.preview_host, domain: null, state: 'preview' },
    workspace: { id: workspace.slug, slug: workspace.slug, name: business.businessName, industry: workspace.industry },
    contract: { ...contract, collections: mergeCore(contract) },
    rows: made.rows.map((r) => ({ ...r, version: 1, at })),
    media: png ? [{ id: 'media-logo', path: 'logo.png', width: png.width, height: png.height, processed: true, exif_stripped: true, rights_confirmed: input.logo.rightsConfirmed === true }] : [],
  };
  if (!exp.site.preview_host) stop('the facts', 'site.preview_host is missing');
  if (png) { mkdirSync(join(out, 'work', 'media'), { recursive: true }); writeFileSync(join(out, 'work', 'media', 'logo.png'), png.bytes); }
  writeFileSync(join(out, 'work', 'entities.json'), JSON.stringify(entities, null, 2) + '\n');
  writeFileSync(join(out, 'work', 'export.json'), JSON.stringify(exp, null, 2) + '\n');

  try { scaffoldDesign({ sheet, contract, dir: join(out, 'work', 'design') }); } catch (e) { stop('scaffold-design', e.message); }
  try {
    const built = join(out, 'work', 'built');
    const r = await buildSite({ exportFile: join(out, 'work', 'export.json'), out: built, designDir: join(out, 'work', 'design'), mediaDir: join(out, 'work', 'media'), builtAt: at });
    for (const l of r.warnLines) console.log(l);
    const foreign = readdirSync(built, { recursive: true }).filter((f) => /\.(?:html|txt)$/.test(f))
      .flatMap((f) => strangers(readFileSync(join(built, f), 'utf8'), business).map((s) => `REFUSED ${f.replace(/\\/g, '/')}: ${s}; no site was written`));
    if (foreign.length) throw new Stop(foreign);
    renameSync(built, join(out, 'site'));
    console.log(`BUILT ${pages.map((p) => p.path).join(' ')} -> ${join(out, 'site')}`);
  } catch (e) {
    if (e instanceof BuildStop) stop('build', e.lines);
    throw e;
  }
}

if (isMain(import.meta.url)) {
  try { await planToSite(args(process.argv.slice(2))); } catch (e) {
    if (!(e instanceof Stop)) throw e;
    console.error(e.message);
    process.exit(e.code);
  }
}
