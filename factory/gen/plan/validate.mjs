// The plan file validator (site-plan/1). Pure functions, no dependency, nothing outside factory/gen.
//   validatePlan(plan) -> [{code, path, msg}]   an empty list is a valid plan
//   expandRoutes(plan) -> [{route, type, family, area}]   the pages plus every family over its areas
//   CLI: node validate.mjs PLAN.json   exit 0 valid, 1 invalid (one line per problem: CODE path message), 2 usage
// The shape also lives in schemas/site-plan.json; test/plan-validate.test.mjs proves the two agree on the fixtures and on every bad case.
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_ID = 'site-plan/1';
export const TOP_LEVEL = ['schema', 'client', 'rhythm', 'style', 'areas', 'pages', 'families', 'collections', 'menus', 'forms', 'rivals', 'provenance'];
export const PAGE_TYPES = ['home', 'about', 'service', 'service-area', 'area', 'areas-hub', 'guide', 'posts-hub', 'post', 'items-hub', 'item', 'team', 'profile', 'tool', 'reviews', 'faq', 'contact', 'legal', 'notfound'];
export const SECTION_KINDS = ['hero', 'prose', 'services', 'steps', 'cards', 'stats', 'areas', 'faq', 'reviews', 'posts', 'items', 'team', 'form', 'calculator', 'cta'];
export const UTILITY_TYPES = ['contact', 'legal', 'notfound'];
const GOALS = ['leads', 'calls', 'bookings'];
const MENU_KINDS = ['bar', 'mega'];
const OBJECTS = ['client', 'rhythm', 'style', 'menus', 'provenance'];
const ARRAYS = ['areas', 'pages', 'families', 'collections', 'forms', 'rivals'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || v.trim() === '';
const list = (v) => (Array.isArray(v) ? v : []);
const SKIP_HREF = /^(https?:|mailto:|tel:|sms:|#)/i;
const esc = (s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const fill = (s, a) => String(s).split('{area}').join(a.slug).split('{region}').join(typeof a.region === 'string' ? a.region : '');
// any JSON value as message text: JSON can hold {"toString": 1} (string joining throws on it) and nesting too deep to stringify
const show = (v) => { if (typeof v === 'string') return v; try { return String(JSON.stringify(v)); } catch { return '(' + (Array.isArray(v) ? 'array' : typeof v) + ')'; } };
const blankValue = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

// the areas a family covers: all, or the listed slugs that exist
function familyAreas(plan, fam) {
  const all = list(plan && plan.areas).filter((a) => isObj(a) && typeof a.slug === 'string');
  if (fam.areas === 'all') return all;
  if (!Array.isArray(fam.areas)) return [];
  return fam.areas.map((s) => all.find((a) => a.slug === s)).filter(Boolean);
}

export function expandRoutes(plan) {
  const out = [];
  if (!isObj(plan)) return out;
  for (const p of list(plan.pages)) if (isObj(p) && typeof p.route === 'string') out.push({ route: p.route, type: p.type, family: null, area: null });
  for (const f of list(plan.families)) {
    if (!isObj(f) || typeof f.pattern !== 'string') continue;
    for (const a of familyAreas(plan, f)) out.push({ route: f.pattern.split('{area}').join(a.slug), type: f.type, family: f.id, area: a.slug });
  }
  return out;
}

export function validatePlan(plan) {
  const out = [];
  const add = (code, path, msg) => out.push({ code, path, msg });
  if (!isObj(plan)) { add('P-SCHEMA', '', 'the plan is not a JSON object'); return out; }

  // ---- the schema value and the top-level parts
  if (plan.schema !== SCHEMA_ID) add('P-SCHEMA', 'schema', 'schema must be "' + SCHEMA_ID + '"');
  for (const k of TOP_LEVEL) if (k !== 'schema' && plan[k] === undefined) add('P-SCHEMA', k, 'the top-level part "' + k + '" is missing');
  for (const k of OBJECTS) if (plan[k] !== undefined && !isObj(plan[k])) add('P-SCHEMA', k, k + ' must be an object');
  for (const k of ARRAYS) if (plan[k] !== undefined && !Array.isArray(plan[k])) add('P-SCHEMA', k, k + ' must be a list');
  const client = isObj(plan.client) ? plan.client : {}, rhythm = isObj(plan.rhythm) ? plan.rhythm : {};
  const style = isObj(plan.style) ? plan.style : {}, menus = isObj(plan.menus) ? plan.menus : {};

  // ---- facts
  const fact = (v, path, what) => {
    if (!isObj(v)) return add('P-FACT', path, what + ' is not a fact {value, source}');
    if (blankValue(v.value)) add('P-FACT', path + '.value', what + ' has no value');
    if (blank(v.source)) add('P-FACT', path + '.source', what + ' has no source');
  };
  const sourced = (v, path, what) => { if (!isObj(v) || blank(v.source)) add('P-FACT', path + '.source', what + ' has no source'); };
  const needText = (v, path, what) => { if (blank(v)) add('P-SCHEMA', path, what + ' is missing or blank'); };
  if (plan.client !== undefined && isObj(plan.client)) {
    needText(client.slug, 'client.slug', 'client slug'); needText(client.kind, 'client.kind', 'client kind'); needText(client.industry, 'client.industry', 'client industry');
    fact(client.name, 'client.name', 'the client name');
    if (!isObj(client.contact)) add('P-SCHEMA', 'client.contact', 'client.contact must be an object');
    else for (const k of ['phone', 'email', 'address', 'hours']) if (client.contact[k] !== undefined) fact(client.contact[k], 'client.contact.' + k, 'contact ' + k);
    list(client.people).forEach((p, i) => { for (const k of ['name', 'role']) fact(isObj(p) ? p[k] : undefined, 'client.people[' + i + '].' + k, 'person ' + k); if (isObj(p) && p.licence !== undefined) fact(p.licence, 'client.people[' + i + '].licence', 'person licence'); });
    if (client.url !== undefined) {
      const u = isObj(client.url) ? (fact(client.url, 'client.url', 'the client url'), client.url.value) : client.url;
      if (!(typeof u === 'string' && /^https:\/\/\S+$/.test(u)) && !(isObj(client.url) && blankValue(client.url.value))) add('P-SCHEMA', 'client.url', 'client.url must be an https URL');
    }
    list(client.social).forEach((s, i) => fact(isObj(s) ? s.href : undefined, 'client.social[' + i + '].href', 'social link'));
    // ---- legal
    if (!isObj(client.legal) || !Array.isArray(client.legal.lines)) add('P-SCHEMA', 'client.legal.lines', 'client.legal.lines must be a list');
    else client.legal.lines.forEach((l, i) => {
      const path = 'client.legal.lines[' + i + ']';
      if (!isObj(l) || blank(l.id)) return add('P-SCHEMA', path + '.id', 'a legal line needs an id');
      if (l.missing === true && !blank(l.question)) return;
      if (l.text !== undefined && isObj(l.text) && !blankValue(l.text.value)) return fact(l.text, path + '.text', 'legal line ' + l.id);
      add('P-LEGAL', path, 'legal line ' + l.id + ' has neither text nor missing:true with a question');
    });
    // ---- claims
    if (client.claims !== undefined && !Array.isArray(client.claims)) add('P-SCHEMA', 'client.claims', 'client.claims must be a list');
    list(client.claims).forEach((c, i) => {
      const path = 'client.claims[' + i + ']';
      if (!isObj(c) || blank(c.id) || blank(c.text)) add('P-SCHEMA', path, 'a claim needs an id and a text');
      if (!isObj(c) || blank(c.source)) add('P-CLAIM', path + '.source', 'a claim with no source');
    });
  }
  if (isObj(plan.rhythm)) {
    needText(rhythm.summary, 'rhythm.summary', 'rhythm summary');
    if (!GOALS.includes(rhythm.goal)) add('P-SCHEMA', 'rhythm.goal', 'goal must be one of ' + GOALS.join(', '));
    if (!Array.isArray(rhythm.services)) add('P-SCHEMA', 'rhythm.services', 'rhythm.services must be a list');
    if (!Array.isArray(rhythm.channels)) add('P-SCHEMA', 'rhythm.channels', 'rhythm.channels must be a list');
    list(rhythm.services).forEach((s, i) => { if (!isObj(s) || blank(s.id) || blank(s.name)) add('P-SCHEMA', 'rhythm.services[' + i + ']', 'a service needs an id and a name'); sourced(s, 'rhythm.services[' + i + ']', 'service'); });
  }
  list(plan.areas).forEach((a, i) => { if (!isObj(a) || blank(a.slug) || blank(a.name) || blank(a.region)) add('P-SCHEMA', 'areas[' + i + ']', 'an area needs slug, name and region'); sourced(a, 'areas[' + i + ']', 'area'); });
  list(plan.rivals).forEach((r, i) => { if (!isObj(r) || blank(r.name) || blank(r.domain)) add('P-SCHEMA', 'rivals[' + i + ']', 'a rival needs a name and a domain'); sourced(r, 'rivals[' + i + ']', 'rival'); });
  if (isObj(plan.provenance)) {
    if (!Array.isArray(plan.provenance.inputs)) add('P-SCHEMA', 'provenance.inputs', 'provenance.inputs must be a list');
    needText(plan.provenance.model, 'provenance.model', 'provenance model'); needText(plan.provenance.writtenAt, 'provenance.writtenAt', 'provenance writtenAt');
  }

  // ---- style
  const styleVal = (v, path) => {
    if (!isObj(v)) return add('P-STYLE', path, 'style value is missing');
    const value = v.value;
    if (!(typeof value === 'number' && Number.isFinite(value)) && blank(value)) add('P-STYLE', path + '.value', 'style value is blank');
    if (!(!blank(v.from) || (v.default === true && !blank(v.why)))) add('P-STYLE', path, 'style value has neither "from" nor default:true with "why"');
  };
  if (isObj(plan.style)) {
    const d = style.direction;
    for (const k of ['product', 'character', 'world', 'moments', 'signature']) if (blank(isObj(d) ? d[k] : undefined)) add('P-STYLE', 'style.direction.' + k, 'direction line is missing or blank');
    for (const k of ['bg', 'ink', 'accent', 'surface', 'muted']) styleVal(isObj(style.palette) ? style.palette[k] : undefined, 'style.palette.' + k);
    for (const k of ['display', 'text']) styleVal(isObj(style.type) ? style.type[k] : undefined, 'style.type.' + k);
    for (const k of ['tone', 'motion', 'photo']) styleVal(style[k], 'style.' + k);
    styleVal(isObj(style.shape) ? style.shape.radius : undefined, 'style.shape.radius');
  }

  // ---- ids that links and pages point at
  const formIds = Array.isArray(plan.forms) ? new Set(plan.forms.filter(isObj).map((f) => f.id)) : null;
  const serviceIds = Array.isArray(rhythm.services) ? new Set(rhythm.services.filter(isObj).map((s) => s.id)) : null;
  const areaSlugs = Array.isArray(plan.areas) ? new Set(plan.areas.filter(isObj).map((a) => a.slug)) : null;
  list(plan.forms).forEach((f, i) => {
    const path = 'forms[' + i + ']';
    if (!isObj(f) || blank(f.id)) return add('P-SCHEMA', path + '.id', 'a form needs an id');
    if (!Array.isArray(f.fields) || f.fields.length === 0) add('P-SCHEMA', path + '.fields', 'a form needs fields');
    else f.fields.forEach((x, j) => { if (!isObj(x) || blank(x.name) || blank(x.type) || blank(x.label)) add('P-SCHEMA', path + '.fields[' + j + ']', 'a field needs name, type and label'); });
    fact(isObj(f.consent) ? f.consent.text : undefined, path + '.consent.text', 'form ' + f.id + ' consent');
  });
  const formRef = (id, path) => { if (id === undefined || id === null) return; if (typeof id !== 'string' || (formIds && !formIds.has(id))) add('P-FORM', path, 'form ' + show(id) + ' is not in forms'); };
  const serviceRef = (id, path) => { if (serviceIds && id !== undefined && id !== null && !serviceIds.has(id)) add('P-SERVICE', path, 'service ' + show(id) + ' is not in rhythm.services'); };
  list(rhythm.services).forEach((s, i) => { if (isObj(s) && isObj(s.cta)) formRef(s.cta.form, 'rhythm.services[' + i + '].cta.form'); });

  // ---- routes
  const routes = expandRoutes(plan);
  const routeSet = new Set(routes.map((r) => r.route));
  const seen = new Set(), dupDone = new Set();
  for (const r of routes) { if (seen.has(r.route) && !dupDone.has(r.route)) { dupDone.add(r.route); add('P-DUP', r.route, 'two pages have the route ' + r.route); } seen.add(r.route); }
  const itemPatterns = list(plan.collections).filter((c) => isObj(c) && typeof c.item === 'string').map((c) => new RegExp('^' + esc(c.item).split(esc('{slug}')).join('[^/]+') + '$'));
  const hrefOk = (href, path) => {
    if (typeof href !== 'string' || href === '') return add('P-ROUTE', path, 'the link has no address');
    if (SKIP_HREF.test(href)) return;
    const h = href.split('#')[0].split('?')[0];
    if (h.startsWith('/') && (routeSet.has(h) || itemPatterns.some((re) => re.test(h)))) return;
    add('P-ROUTE', path, 'the link ' + href + ' names no page of the plan');
  };
  if (isObj(plan.menus)) {
    const hd = menus.header;
    if (!isObj(hd) || !MENU_KINDS.includes(hd.kind)) add('P-SCHEMA', 'menus.header.kind', 'header kind must be one of ' + MENU_KINDS.join(', '));
    if (!isObj(hd) || !Array.isArray(hd.items)) add('P-SCHEMA', 'menus.header.items', 'menus.header.items must be a list');
    if (!isObj(menus.footer) || !Array.isArray(menus.footer.columns) || !Array.isArray(menus.footer.legal)) add('P-SCHEMA', 'menus.footer', 'menus.footer needs columns and legal lists');
    if (isObj(hd)) {
      list(hd.items).forEach((it, i) => {
        const p = 'menus.header.items[' + i + ']';
        hrefOk(isObj(it) ? it.href : undefined, p + '.href');
        if (isObj(it)) list(it.children).forEach((c, j) => hrefOk(isObj(c) ? c.href : undefined, p + '.children[' + j + '].href'));
      });
      if (hd.cta !== undefined) hrefOk(isObj(hd.cta) ? hd.cta.href : undefined, 'menus.header.cta.href');
    }
    if (isObj(menus.footer)) {
      list(menus.footer.columns).forEach((col, i) => list(isObj(col) ? col.items : []).forEach((it, j) => hrefOk(isObj(it) ? it.href : undefined, 'menus.footer.columns[' + i + '].items[' + j + '].href')));
      list(menus.footer.legal).forEach((it, i) => hrefOk(isObj(it) ? it.href : undefined, 'menus.footer.legal[' + i + '].href'));
    }
  }

  // ---- pages, families, sections
  const phraseOk = (x, type, path) => {
    const ph = x.phrase;
    if (ph === undefined || ph === null) { if (!UTILITY_TYPES.includes(type)) add('P-PHRASE', path + '.phrase', 'a ' + show(type) + ' page has no phrase (only contact, legal and notfound may have null)'); return; }
    if (!isObj(ph) || blank(ph.text) || blank(ph.source)) add('P-PHRASE', path + '.phrase', 'a phrase needs text and a source');
  };
  const sections = (x, path, areasOfPage) => {
    if (!Array.isArray(x.sections)) return add('P-SCHEMA', path + '.sections', 'sections must be a list');
    x.sections.forEach((s, i) => {
      const sp = path + '.sections[' + i + ']';
      if (!isObj(s)) return add('P-SCHEMA', sp, 'a section must be an object');
      if (!SECTION_KINDS.includes(s.kind)) add('P-TYPE', sp + '.kind', 'unknown section kind ' + show(s.kind));
      formRef(s.form, sp + '.form');
      if ((s.kind === 'stats' || s.kind === 'reviews') && Array.isArray(s.items)) s.items.forEach((it, j) => { if (!isObj(it) || blank(it.source)) add('P-CLAIM', sp + '.items[' + j + '].source', 'a ' + s.kind + ' item with no source'); });
      const refs = [];
      for (const k of ['cta', 'cta2']) if (isObj(s[k])) refs.push([s[k].href, '.' + k + '.href']);
      if (s.href !== undefined) refs.push([s.href, '.href']);
      if (Array.isArray(s.items)) s.items.forEach((it, j) => {
        if (!isObj(it)) return;
        if (it.href !== undefined) refs.push([it.href, '.items[' + j + '].href']);
        if (isObj(it.cta) && it.cta.href !== undefined) refs.push([it.cta.href, '.items[' + j + '].cta.href']);
      });
      for (const [h, suffix] of refs) {
        if (areasOfPage.length && typeof h === 'string' && (h.includes('{area}') || h.includes('{region}'))) for (const a of areasOfPage) hrefOk(fill(h, a), sp + suffix);
        else hrefOk(h, sp + suffix);
      }
    });
  };
  list(plan.pages).forEach((p, i) => {
    const path = 'pages[' + i + ']';
    if (!isObj(p)) return add('P-SCHEMA', path, 'a page must be an object');
    if (typeof p.route !== 'string' || !p.route.startsWith('/')) add('P-SCHEMA', path + '.route', 'a page route must start with /');
    for (const k of ['title', 'description', 'h1']) if (typeof p[k] !== 'string') add('P-SCHEMA', path + '.' + k, 'a page needs ' + k);
    if (!PAGE_TYPES.includes(p.type)) add('P-TYPE', path + '.type', 'unknown page type ' + show(p.type));
    phraseOk(p, p.type, path);
    formRef(p.form, path + '.form');
    serviceRef(p.service, path + '.service');
    sections(p, path, []);
  });
  list(plan.families).forEach((f, i) => {
    const path = 'families[' + i + ']';
    if (!isObj(f)) return add('P-SCHEMA', path, 'a family must be an object');
    if (blank(f.id)) add('P-SCHEMA', path + '.id', 'a family needs an id');
    if (typeof f.pattern !== 'string' || !f.pattern.startsWith('/') || !f.pattern.includes('{area}')) add('P-SCHEMA', path + '.pattern', 'a family pattern must start with / and hold {area}');
    for (const k of ['title', 'h1']) if (typeof f[k] !== 'string') add('P-SCHEMA', path + '.' + k, 'a family needs ' + k);
    if (!PAGE_TYPES.includes(f.type)) add('P-TYPE', path + '.type', 'unknown page type ' + show(f.type));
    if (f.areas === 'all') { /* every area */ }
    else if (!Array.isArray(f.areas)) add('P-AREA', path + '.areas', 'areas must be "all" or a list of area slugs');
    else if (areaSlugs) f.areas.forEach((s, j) => { if (!areaSlugs.has(s)) add('P-AREA', path + '.areas[' + j + ']', 'area ' + show(s) + ' is not in areas'); });
    phraseOk(f, f.type, path);
    formRef(f.form, path + '.form');
    serviceRef(f.service, path + '.service');
    sections(f, path, familyAreas(plan, f));
  });
  list(plan.collections).forEach((c, i) => {
    const path = 'collections[' + i + ']';
    if (!isObj(c) || blank(c.id) || blank(c.hub) || blank(c.item)) return add('P-SCHEMA', path, 'a collection needs id, hub and item');
    if (!PAGE_TYPES.includes(c.type)) add('P-TYPE', path + '.type', 'unknown page type ' + show(c.type));
  });
  return out;
}

// ---- CLI
const isMain = (() => {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); }
})();
if (isMain) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || args[0].startsWith('-')) { console.error('usage: node validate.mjs PLAN.json'); process.exit(2); }
  let text;
  try { text = readFileSync(args[0], 'utf8'); } catch (e) { console.error('cannot read ' + args[0] + ': ' + e.message); process.exit(2); }
  let plan;
  try { plan = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); } catch (e) { console.log('P-SCHEMA  the file is not JSON: ' + String(e.message).split('\n')[0]); process.exit(1); }
  const problems = validatePlan(plan);
  for (const p of problems) console.log(p.code + ' ' + (p.path || '-') + ' ' + p.msg);
  if (problems.length === 0) console.log('OK ' + expandRoutes(plan).length + ' routes');
  process.exit(problems.length ? 1 : 0);
}
