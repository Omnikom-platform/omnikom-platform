// Entity declaration from an engine plan (PLAN-TO-SITE L5): plan/sitemap.json + an industry table -> plan/entities.json
// (what from-plan.mjs reads) and plan/entities-open.json (the decisions a person still owes, keys and reasons only).
// Pure: it takes a pack slug (or a manager's table id), never free text; the CLI verb of tools/omnikom-cli does the pick.
//   node entities-from-plan.mjs --plan <dir> (--pack <slug> | --table <id>) --workspace <slug>
// Exit 0 = both files written, 2 = usage. Nothing is invented: locked and sourced fields carry no value and are listed open.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { INDUSTRIES, T, req } from './industries.mjs';
import { isMain } from './validate.mjs';

const IND = Object.fromEntries(INDUSTRIES.map(i => [i.id, i]));
// The 6 packs that fit exactly one table. A pack that fits several (or none) gets the default table and an open row.
const PACK_TABLE = { 'real-estate-agent': 'real-estate', 'cash-home-buyer': 'cash-home-buyer', 'home-services': 'home-services', legal: 'legal', 'saas-b2b': 'b2b', 'local-generic': 'default' };
const PACK_CANDIDATES = { 'medical-dental': ['dental', 'chiropractic', 'med-spa'] };

const bare = f => { const { value, default: _d, ...rest } = f; return rest; };
const held = f => (f.locked || f.sourced) ? bare(f) : f;

export function entitiesFromPlan({ sitemap, pack, table, workspace }) {
  if (!sitemap || !Array.isArray(sitemap.pages)) throw new Error('sitemap.pages missing');
  if (!workspace) throw new Error('workspace missing');
  if (!pack && !table) throw new Error('a pack or a table is needed');
  const open = [];
  let id, how;
  if (table) {
    if (!IND[table]) throw new Error('unknown table ' + table);
    id = table; how = 'named by a manager';
  } else {
    id = PACK_TABLE[pack] || 'default'; how = 'from pack ' + pack;
    if (!PACK_TABLE[pack]) {
      const cand = PACK_CANDIDATES[pack] || [];
      open.push({ key: 'table', why: 'pack ' + pack + ' fits ' + (cand.length ? cand.join(', ') : 'none') + '; a manager picks with --table' });
    }
  }
  const ind = IND[id];
  const entities = { workspace, source: 'entities-from-plan; table ' + id + ' ' + how + '; sitemap ' + sitemap.generatedAt };

  const collections = {};
  for (const [cid, c] of Object.entries(ind.collections)) {
    const col = { ...c };
    if (c.fields) {
      col.fields = {};
      for (const [fid, f] of Object.entries(c.fields)) {
        col.fields[fid] = held(f);
        if (f.locked || f.sourced) open.push({ key: 'collections.' + cid + '.fields.' + fid, why: (f.locked ? 'locked: ' + f.locked.reason : 'sourced: needs a source and a date') });
      }
    }
    collections[cid] = col;
  }
  entities.collections = collections;
  if (ind.extend) {
    entities.extend = {};
    for (const [cid, fields] of Object.entries(ind.extend)) {
      entities.extend[cid] = {};
      for (const [fid, f] of Object.entries(fields)) {
        entities.extend[cid][fid] = held(f);
        if (f.locked || f.sourced) open.push({ key: 'extend.' + cid + '.' + fid, why: (f.locked ? 'locked: ' + f.locked.reason : 'sourced: needs a source and a date') });
      }
    }
  }
  entities.forms = { lead: ind.form };
  entities.defaultForm = 'lead';
  if (ind.collections.areas) entities.locations = { collection: 'areas' };

  // every sitemap path is named by its kind, so no page falls back to the cluster strip of from-plan.mjs;
  // a page with a location is typed <kind>-in-area (from-plan binds that whole type to areas), one without keeps the bare kind
  const typeOfPage = p => (p.location ? p.kind + '-in-area' : p.kind);
  const pageTypeOf = {};
  for (const p of sitemap.pages) pageTypeOf[p.path] = typeOfPage(p);
  entities.pageTypeOf = pageTypeOf;

  const main = Object.keys(ind.collections).filter(c => c !== 'areas');
  const homeSections = [
    { id: 'hero', kind: 'fields', fields: { heading: req(T('text', 70)), lead: T('text', 240), image: { type: 'image', media: { minWidth: 1600, rightsConfirm: true } } } },
    ...main.map(c => ({ id: 'feed-' + c, kind: 'feed', accepts: c })),
    { id: 'reviews', kind: 'feed', accepts: 'testimonials' },
    { id: 'contact', kind: 'form', form: 'lead' },
  ];
  const pageTypes = { home: { sections: homeSections } };
  entities.pageTypes = pageTypes;
  entities.placements = [
    ...main.map(c => ({ id: c + '>home', collection: c, to: { page: '/', section: 'feed-' + c }, limit: 6 })),
    { id: 'reviews>home', collection: 'testimonials', to: { page: '/', section: 'reviews' }, limit: 6 },
  ];
  open.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return { entities, open };
}

export const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys(o[k])])) : o;

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i += 2) o[a[i].replace(/^--/, '')] = a[i + 1];
  if (!o.plan || !o.workspace || (!o.pack && !o.table)) { console.error('usage: node entities-from-plan.mjs --plan <dir> (--pack <slug> | --table <id>) --workspace <slug>'); process.exit(2); }
  const dir = existsSync(join(o.plan, 'plan', 'sitemap.json')) ? join(o.plan, 'plan') : o.plan;
  let r;
  try { r = entitiesFromPlan({ sitemap: JSON.parse(readFileSync(join(dir, 'sitemap.json'), 'utf8')), pack: o.pack, table: o.table, workspace: o.workspace }); }
  catch (e) { console.error(e.message); process.exit(2); }
  writeFileSync(join(dir, 'entities.json'), JSON.stringify(sortKeys(r.entities), null, 2) + '\n');
  writeFileSync(join(dir, 'entities-open.json'), JSON.stringify(r.open, null, 2) + '\n');
  console.log('wrote ' + join(dir, 'entities.json') + ' and entities-open.json (' + r.open.length + ' open)');
  for (const x of r.open) console.log('open ' + x.key + ': ' + x.why);
}
