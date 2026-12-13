// The routes of a plan: the pages, then each family over its areas, then the collection items found as words files.
// The core keeps its own copy of this (it is enclosed); the plan validator has another with the same result.
import { stop } from './stop.mjs';

// {area} and {region} replaced in every string of a value (deep); with no area the value is returned as it is
export function fillArea(v, area) {
  if (!area) return v;
  if (typeof v === 'string') return v.split('{area}').join(area.name).split('{region}').join(area.region || '');
  if (Array.isArray(v)) return v.map((x) => fillArea(x, area));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillArea(x, area)]));
  return v;
}

export function expandRoutes(plan) {
  const out = [], seen = new Set();
  const add = (e) => {
    if (seen.has(e.route)) throw stop('G-ROUTE', 'duplicate route ' + e.route);
    seen.add(e.route); out.push(e);
  };
  for (const p of plan.pages || []) add({ route: p.route, type: p.type, page: p, area: null, familyId: null });
  const areas = plan.areas || [];
  for (const f of plan.families || []) {
    let list = areas;
    if (Array.isArray(f.areas)) {
      for (const s of f.areas) if (!areas.some((a) => a.slug === s)) throw stop('G-ROUTE', 'family ' + f.id + ' names the area "' + s + '", which the plan does not have');
      list = areas.filter((a) => f.areas.includes(a.slug));
    }
    for (const a of list) {
      let route = f.pattern.split('{area}').join(a.slug);
      if (f.service) route = route.split('{service}').join(f.service);
      const page = { ...f, route };
      delete page.pattern; delete page.areas; delete page.id;
      add({ route, type: f.type, page, area: { slug: a.slug, name: a.name, region: a.region || '' }, familyId: f.id });
    }
  }
  return out;
}

// the route of a words file name ("blog__first-note" -> "/blog/first-note/")
const routeOfName = (n) => '/' + n.split('__').join('/') + '/';

export function collectionEntries(plan, wordNames) {
  const out = [];
  for (const c of plan.collections || []) {
    const re = new RegExp('^' + c.item.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&').split('\\{slug\\}').join('([a-z0-9][a-z0-9-]*)') + '$');
    for (const n of [...wordNames].sort()) {
      const m = re.exec(routeOfName(n));
      if (!m) continue;
      const route = routeOfName(n);
      out.push({ route, type: c.type || 'post', page: { route, type: c.type || 'post', collection: c.id, channel: null, form: null, phrase: null }, area: null, familyId: null, slug: m[1] });
    }
  }
  return out;
}
