// Content rows from an approved plan page plus a facts file (PLAN-TO-SITE). Pure: no file, network or process use.
// The page type file (page-types/<id>.json) names the sections, the facts each one needs and the words, with {slots}.
// A fact row is { key, town?, value, source, date, url }: a row with no source or date is refused by name, and a figure needs a url.
// A section with a missing fact is left out and listed; when the hero, or more than half of the sections, stops, the page is refused.
// Nothing is invented: a word on the page comes from the words file, the plan page, the client record or a fact row.
import { slugify } from './from-plan.mjs';
import { CLIENT_KEYS } from './client-record.mjs';

const SLOT = /\{([A-Za-z][A-Za-z0-9_]*)(?:\|([a-z]+))?\}/g;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';

export function checkFacts(facts) {
  const out = [];
  for (const [i, f] of (facts || []).entries()) {
    const name = `fact "${(f && f.key) || '#' + (i + 1)}"${f && f.town ? ` (${f.town})` : ''}`;
    if (!f || !filled(f.key)) { out.push(`${name}: no key`); continue; }
    if (CLIENT_KEYS.has(f.key)) { out.push(`${name}: comes from the client record, never from a fact row`); continue; }
    if (!filled(f.value)) out.push(`${name}: no value`);
    if (!filled(f.source)) out.push(`${name}: no source`);
    if (!DAY.test(String(f.date))) out.push(`${name}: no date (YYYY-MM-DD)`);
    if (/\d/.test(String(f.value)) && !/^https?:\/\/\S+$/.test(String(f.url))) out.push(`${name}: a figure needs the url of its source`);
  }
  return out;
}

const FORMATS = {
  money: (v) => (typeof v === 'number' ? `$${v.toLocaleString('en-US')}` : String(v)),
  number: (v) => (typeof v === 'number' ? v.toLocaleString('en-US') : String(v)),
};

const slotsIn = (v, out = new Set()) => {
  if (typeof v === 'string') for (const m of v.matchAll(SLOT)) out.add(m[1]);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) slotsIn(x, out);
  return out;
};
const fill = (v, values) => (typeof v === 'string' ? v.replace(SLOT, (_, key, fmt) => (FORMATS[fmt] || String)(values[key]))
  : Array.isArray(v) ? v.map((x) => fill(x, values))
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, values)])) : v);

// One page: the fields of each section that has all its facts, what stopped, and why the page is refused (or null).
function pageOf(p, spec, facts, business, agent) {
  const [town = '', state = ''] = String(p.location || '').split(',').map((s) => s.trim());
  const mine = new Map();
  for (const f of facts) if (!f.town) mine.set(f.key, f);
  for (const f of facts) if (f.town && f.town === p.location) mine.set(f.key, f);
  const values = Object.fromEntries([...mine].map(([k, f]) => [k, f.value]));
  Object.assign(values, { town, state, businessName: business.businessName, agentName: agent });
  const data = {}, stopped = [], gone = new Set();
  for (const s of spec.sections) {
    const need = new Set([...(s.needs || []), ...slotsIn(s.words)]);
    const missing = [...need].filter((k) => !filled(values[k]));
    if (missing.length) { gone.add(s.id); for (const m of missing) stopped.push({ path: p.path, section: s.id, missing: m }); continue; }
    if (s.form) continue;   // the form section's words sit in the contract: it has no editable fields
    const out = fill(s.words || {}, values);
    if (s.id === 'hero') out.heading = p.h1;
    const seen = new Map();
    for (const k of need) { const f = mine.get(k); if (f && f.url) seen.set(f.url, { name: f.source, url: f.url, date: f.date }); }
    if (seen.size) out.sources = [...seen.values()];
    data[s.id] = out;
  }
  const refused = gone.has(spec.sections[0].id) ? 'the hero has to stop'
    : gone.size * 2 > spec.sections.length ? `${gone.size} of ${spec.sections.length} sections have to stop` : null;
  return { path: p.path, data, stopped, refused };
}

// The plan pages asked for, checked: a page needs path, kind, location, title and h1.
export function planPages(sitemap, paths) {
  const problems = [], pages = [];
  for (const path of paths) {
    const p = ((sitemap && sitemap.pages) || []).find((x) => x.path === path);
    if (!p) { problems.push(`${path} is not a page of the plan`); continue; }
    const lack = ['kind', 'location', 'title', 'h1'].filter((k) => !filled(p[k]));
    if (lack.length) problems.push(`${path}: the plan page has no ${lack.join(', no ')}`);
    else pages.push(p);
  }
  return { pages, problems };
}

// The seller page's own type, added to the entity declaration before from-plan.mjs makes the contract (the entities step is not changed).
export function withPageType(entities, spec, paths) {
  const type = `${spec.id}-in-area`;
  const E = { ...entities, pageTypeOf: { ...entities.pageTypeOf }, forms: { ...entities.forms, [spec.formId]: spec.form } };
  for (const path of paths) E.pageTypeOf[path] = type;
  E.pageTypes = {
    ...entities.pageTypes,
    [type]: {
      label: spec.label, sectionsFrom: `page-types/${spec.id}.json`,
      sections: spec.sections.map((s) => (s.form ? { id: s.id, kind: 'form', form: spec.formId, ...s.words } : { id: s.id, kind: 'fields', fields: s.fields })),
    },
  };
  return E;
}

export function rowsFromPlan({ contract, pages, spec, facts, business, agent, logo }) {
  const built = pages.map((p) => pageOf(p, spec, facts, business, agent));
  const rows = [{ id: 'settings', collection: 'settings', data: { ...business, ...(logo ? { logo } : {}) } }];
  const consent = fill(spec.consent, { businessName: business.businessName });
  rows.push({ id: 'form-consent', collection: 'notices', data: { title: consent.title, slug: spec.form.consent.notice, text: consent.text } });
  const places = new Set();
  for (const [i, p] of pages.entries()) {
    const town = p.location.split(',')[0].trim(), slug = slugify(town);
    if (!places.has(slug)) { places.add(slug); rows.push({ id: `area-${slug}`, collection: 'areas', data: { name: town, slug } }); }
    rows.push({ id: `page-${i + 1}`, collection: 'pages', data: {
      path: p.path, type: contract.pages.find((x) => x.path === p.path).type, title: p.h1,
      seo: { title: p.title, description: p.metaDescription }, sections: built[i].data,
    } });
  }
  return { rows, stopped: built.flatMap((b) => b.stopped), refused: built.filter((b) => b.refused).map((b) => ({ path: b.path, reason: b.refused })) };
}
