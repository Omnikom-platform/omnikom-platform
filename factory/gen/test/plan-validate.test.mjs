// PLAN-SHAPE: the plan file shape (site-plan/1). Both invented fixtures are valid; each bad plan is a fixture with ONE change and
// must give exactly its code; the JSON Schema and the hand-written validator agree on the fixtures and on every bad case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validatePlan, expandRoutes, PAGE_TYPES, SECTION_KINDS, TOP_LEVEL } from '../plan/validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const REPO = join(GEN, '..', '..');
const VALIDATE = join(GEN, 'plan', 'validate.mjs');
const FIXTURES = ['marlow-finch', 'tessera-dental'];
const load = (name) => JSON.parse(readFileSync(join(GEN, 'plan', 'fixtures', name + '.json'), 'utf8'));
const SCHEMA = JSON.parse(readFileSync(join(REPO, 'schemas', 'site-plan.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- a small checker for the keywords schemas/site-plan.json uses; it throws on any keyword it does not know, so the schema cannot lean on one it does not run
const KNOWN = new Set(['$schema', '$id', 'title', 'description', '$defs', '$ref', 'type', 'const', 'enum', 'pattern', 'minLength', 'minItems', 'required', 'properties', 'items', 'anyOf', 'oneOf', 'allOf', 'if', 'then', 'else', 'not']);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
function ok(s, v) {
  for (const k of Object.keys(s)) if (!KNOWN.has(k)) throw new Error('schema keyword not run by the test: ' + k);
  if (s.$ref) { const name = s.$ref.replace('#/$defs/', ''); if (!SCHEMA.$defs[name]) throw new Error('no def ' + name); if (!ok(SCHEMA.$defs[name], v)) return false; }
  if (s.type) { const t = typeOf(v); const list = [].concat(s.type); if (!(list.includes(t) || (t === 'number' && list.includes('integer') && Number.isInteger(v)))) return false; }
  if ('const' in s && JSON.stringify(s.const) !== JSON.stringify(v)) return false;
  if (s.enum && !s.enum.includes(v)) return false;
  if (s.pattern && !(typeof v === 'string' && new RegExp(s.pattern).test(v))) return false;
  if (s.minLength !== undefined && !(typeof v === 'string' && v.length >= s.minLength)) return false;
  if (s.minItems !== undefined && !(Array.isArray(v) && v.length >= s.minItems)) return false;
  const obj = typeOf(v) === 'object';
  if (s.required && obj && !s.required.every((k) => k in v)) return false;
  if (s.properties && obj) for (const [k, sub] of Object.entries(s.properties)) if (k in v && !ok(sub, v[k])) return false;
  if (s.items && Array.isArray(v) && !v.every((x) => ok(s.items, x))) return false;
  if (s.anyOf && !s.anyOf.some((x) => ok(x, v))) return false;
  if (s.oneOf && s.oneOf.filter((x) => ok(x, v)).length !== 1) return false;
  if (s.allOf && !s.allOf.every((x) => ok(x, v))) return false;
  if (s.not && ok(s.not, v)) return false;
  if (s.if) { if (ok(s.if, v)) { if (s.then && !ok(s.then, v)) return false; } else if (s.else && !ok(s.else, v)) return false; }
  return true;
}
const schemaAccepts = (plan) => ok(SCHEMA, plan);
const codes = (plan) => [...new Set(validatePlan(plan).map((p) => p.code))];

// ---- the schema and the validator name the same things
test('the schema file is draft 2020-12 site-plan/1 and lists the validator\'s top-level parts, page types and section kinds', () => {
  assert.equal(SCHEMA.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(SCHEMA.properties.schema.const, 'site-plan/1');
  assert.deepEqual([...SCHEMA.required].sort(), [...TOP_LEVEL].sort());
  assert.deepEqual(SCHEMA.$defs.pageType.enum, PAGE_TYPES);
  assert.deepEqual(SCHEMA.$defs.sectionKind.enum, SECTION_KINDS);
  assert.equal(PAGE_TYPES.length, 19);
  assert.equal(SECTION_KINDS.length, 15);
});

for (const name of FIXTURES) {
  test('fixture ' + name + ' is valid for the validator and for the schema', () => {
    const plan = load(name);
    assert.deepEqual(validatePlan(plan), []);
    assert.equal(schemaAccepts(plan), true);
  });
}

test('the two fixtures have different routes, menus, forms and goals', () => {
  const [a, b] = FIXTURES.map(load);
  assert.notEqual(a.menus.header.kind, b.menus.header.kind);
  assert.equal(b.menus.header.kind, 'bar');
  assert.equal(b.rhythm.goal, 'bookings');
  assert.ok(b.forms.some((f) => f.id === 'booking'));
  const ra = new Set(expandRoutes(a).map((r) => r.route)), rb = new Set(expandRoutes(b).map((r) => r.route));
  assert.ok(rb.has('/treatments/'));
  assert.ok([...rb].some((r) => r.startsWith('/dentist-in-')));
  assert.equal([...rb].filter((r) => ra.has(r)).filter((r) => !['/', '/about/', '/areas/', '/privacy/', '/terms/', '/404.html', '/team/'].includes(r)).length, 0);
});

// ---- expandRoutes
test('expandRoutes lists pages and every family over its areas', () => {
  const m = expandRoutes(load('marlow-finch'));
  assert.equal(m.length, 11 + 3 + 2);
  assert.ok(m.every((r) => !r.route.includes('{area}')));
  const w = m.find((r) => r.route === '/buy/port-wren/');
  assert.deepEqual(w, { route: '/buy/port-wren/', type: 'service-area', family: 'buy-area', area: 'port-wren' });
  assert.deepEqual(m.find((r) => r.route === '/about/'), { route: '/about/', type: 'about', family: null, area: null });
  assert.deepEqual(m.filter((r) => r.family === 'area').map((r) => r.route), ['/areas/alder-bay/', '/areas/port-wren/']);
  const t = expandRoutes(load('tessera-dental'));
  assert.equal(t.length, 14 + 3 + 2);
  assert.ok(t.some((r) => r.route === '/dentist-in-lower-eddy/' && r.type === 'area' && r.area === 'lower-eddy'));
  assert.ok(!t.some((r) => r.route === '/dental-implants-lower-eddy/'));
});

// ---- one bad plan per code
const firstWith = (arr, pred) => arr.find(pred);
const CASES = [
  ['P-SCHEMA', 'wrong schema value', (p) => { p.schema = 'site-plan/2'; }],
  ['P-SCHEMA', 'missing top-level part (rivals)', (p) => { delete p.rivals; }],
  ['P-SCHEMA', 'goal outside leads, calls, bookings', (p) => { p.rhythm.goal = 'fame'; }],
  ['P-SCHEMA', 'header menu kind outside bar, mega', (p) => { p.menus.header.kind = 'wide'; }],
  ['P-FACT', 'phone with no source', (p) => { delete p.client.contact.phone.source; }],
  ['P-FACT', 'person role with a blank source', (p) => { p.client.people[0].role.source = '  '; }],
  ['P-FACT', 'form consent with no source', (p) => { delete p.forms[0].consent.text.source; }],
  ['P-FACT', 'area with no source', (p) => { delete p.areas[0].source; }],
  ['P-STYLE', 'blank palette value', (p) => { p.style.palette.accent.value = '  '; }],
  ['P-STYLE', 'style value with neither from nor default', (p) => { delete p.style.palette.ink.from; }],
  ['P-STYLE', 'default with no why', (p) => { delete p.style.palette.surface.why; }],
  ['P-STYLE', 'blank direction line', (p) => { p.style.direction.signature = ''; }],
  ['P-LEGAL', 'legal line with neither text nor missing', (p) => { p.client.legal.lines[1] = { id: 'broker' }; }],
  ['P-LEGAL', 'missing line with no question', (p) => { p.client.legal.lines[1] = { id: 'broker', missing: true }; }],
  ['P-CLAIM', 'claim with no source', (p) => { delete p.client.claims[0].source; }],
  ['P-CLAIM', 'stats item with no source', (p) => { const s = p.pages[0].sections.find((x) => x.kind === 'stats'); delete s.items[0].source; }],
  ['P-CLAIM', 'review with no source', (p) => { const s = p.pages[0].sections.find((x) => x.kind === 'reviews'); delete s.items[0].source; }],
  ['P-ROUTE', 'header menu href to no page', (p) => { p.menus.header.items[0].href = '/nowhere/'; }],
  ['P-ROUTE', 'header cta href to no page', (p) => { p.menus.header.cta.href = '/nowhere/'; }],
  ['P-ROUTE', 'footer legal href to no page', (p) => { p.menus.footer.legal[0].href = '/nowhere/'; }],
  ['P-ROUTE', 'section cta href to no page', (p) => { const s = p.pages[0].sections.find((x) => x.kind === 'cta'); s.cta.href = '/nowhere/'; }],
  ['P-ROUTE', 'family section href to no page', (p) => { p.families[0].sections[0].cta = { label: 'Go', href: '/nowhere/{area}/' }; }],
  ['P-FORM', 'page names a form not in forms', (p) => { firstWith(p.pages, (x) => typeof x.form === 'string').form = 'nope'; }],
  ['P-FORM', 'section names a form not in forms', (p) => { const pg = firstWith(p.pages, (x) => x.sections.some((s) => s.kind === 'form')); pg.sections.find((s) => s.kind === 'form').form = 'nope'; }],
  ['P-FORM', 'family names a form not in forms', (p) => { p.families[0].form = 'nope'; }],
  ['P-PHRASE', 'home page with phrase null', (p) => { p.pages[0].phrase = null; }],
  ['P-PHRASE', 'phrase with a blank source', (p) => { p.pages[0].phrase.source = ''; }],
  ['P-PHRASE', 'family with phrase null', (p) => { p.families[0].phrase = null; }],
  ['P-DUP', 'two pages with one route', (p) => { p.pages.push({ ...clone(p.pages[1]) }); }],
  ['P-DUP', 'a family member on a page route', (p) => { const f = p.families[0]; const a = p.areas[0].slug; p.pages.push({ ...clone(p.pages[1]), route: f.pattern.split('{area}').join(a) }); }],
  ['P-TYPE', 'unknown page type', (p) => { p.pages[1].type = 'banana'; }],
  ['P-TYPE', 'unknown section kind', (p) => { p.pages[1].sections[0].kind = 'banner'; }],
  ['P-AREA', 'family names an area not in areas', (p) => { p.families[0].areas = p.areas.map((a) => a.slug).concat('atlantis'); }],
  ['P-SERVICE', 'page names a service not in rhythm', (p) => { firstWith(p.pages, (x) => x.service).service = 'nope'; }],
  ['P-SERVICE', 'family names a service not in rhythm', (p) => { firstWith(p.families, (x) => x.service).service = 'nope'; }],
  // reviewer: blank values, legal ids and non-string form ids
  ['P-FACT', 'phone value only spaces', (p) => { p.client.contact.phone.value = '   '; }],
  ['P-FACT', 'form consent value empty', (p) => { p.forms[0].consent.text.value = ''; }],
  ['P-LEGAL', 'legal line text value only spaces', (p) => { p.client.legal.lines[0].text.value = '  '; }],
  ['P-LEGAL', 'legal line text not a fact', (p) => { p.client.legal.lines[0].text = 'see office'; }],
  ['P-SCHEMA', 'legal line id blank', (p) => { p.client.legal.lines[0].id = ' '; }],
  ['P-FORM', 'page form that is not a form id', (p) => { firstWith(p.pages, (x) => typeof x.form === 'string').form = 5; }, true], // the schema's type catches this one
  ['P-CLAIM', 'stats item that is not an object', (p) => { const s = p.pages[0].sections.find((x) => x.kind === 'stats'); s.items[0] = null; }],  // CHECK-FIX: client.url is an https URL (a plain string or a fact), optional in a draft
  ['P-SCHEMA', 'client url that is http, not https', (p) => { p.client.url = 'http://marlow-finch.example/'; }],
  ['P-SCHEMA', 'client url that is not a string', (p) => { p.client.url = 5; }],
  ['P-SCHEMA', 'client url fact whose value is not an https URL', (p) => { p.client.url = { value: 'marlow-finch.example', source: 'intake 2026-12-13' }; }],
  ['P-FACT', 'client url fact with no source', (p) => { p.client.url = { value: 'https://marlow-finch.example/' }; }],
];
// what a JSON Schema can say: shape and sources. It cannot say that a link names a page, a form id exists or a route is used once.
const SCHEMA_CATCHES = new Set(['P-SCHEMA', 'P-FACT', 'P-STYLE', 'P-LEGAL', 'P-CLAIM', 'P-PHRASE', 'P-TYPE']);

for (const name of FIXTURES) {
  for (const [code, what, change, schemaRejects] of CASES) {
    test(name + ': ' + code + ' ' + what, () => {
      const plan = clone(load(name));
      change(plan);
      assert.deepEqual(codes(plan), [code], JSON.stringify(validatePlan(plan)));
      for (const p of validatePlan(plan)) { assert.equal(typeof p.path, 'string'); assert.ok(p.msg.length > 0); }
      assert.equal(schemaAccepts(plan), !(schemaRejects ?? SCHEMA_CATCHES.has(code)), 'schema and validator disagree on ' + code);
    });
  }
}

test('a plan that is not an object is P-SCHEMA and does not throw', () => {
  for (const bad of [null, 5, 'x', []]) assert.deepEqual(codes(bad), ['P-SCHEMA']);
});

// reviewer: JSON can hold an object with a "toString" key (string joining throws on it) and very deep nesting; neither may throw
test('validatePlan never throws on any JSON value and always returns {code, path, msg} strings', () => {
  const EVIL = JSON.parse('{"toString":1,"valueOf":2}');
  let deep = 1; for (let i = 0; i < 200000; i++) deep = [deep];
  const at = (name, change) => { const p = clone(load(name)); change(p); return p; };
  const plans = [EVIL, deep, { schema: EVIL, pages: [EVIL], families: [EVIL], menus: EVIL }];
  for (const name of FIXTURES) for (const v of [EVIL, [EVIL], deep]) {
    plans.push(at(name, (p) => { p.pages[1].type = v; }));
    plans.push(at(name, (p) => { p.pages[1].service = v; }));
    plans.push(at(name, (p) => { p.pages[1].form = v; }));
    plans.push(at(name, (p) => { p.families[0].type = v; p.families[0].phrase = null; }));
    plans.push(at(name, (p) => { p.families[0].service = v; }));
    plans.push(at(name, (p) => { p.families[0].areas = [v]; }));
    plans.push(at(name, (p) => { p.areas[0].region = v; p.families[0].sections[0].cta = { label: 'Go', href: '/x/{region}/' }; }));
    plans.push(at(name, (p) => { p.client.legal.lines[0].id = v; p.forms[0].id = v; }));
    plans.push(at(name, (p) => { p.sections = v; p.pages[0].sections[0].kind = v; }));
  }
  for (const plan of plans) {
    let out;
    assert.doesNotThrow(() => { out = validatePlan(plan); expandRoutes(plan); });
    assert.ok(Array.isArray(out) && out.length > 0);
    for (const p of out) for (const k of ['code', 'path', 'msg']) assert.equal(typeof p[k], 'string', JSON.stringify(Object.keys(p)));
  }
});

test('absolute links, mail, phone and fragment links are not routes', () => {
  const plan = clone(load('marlow-finch'));
  plan.menus.header.items[0].href = 'https://elsewhere.example/';
  plan.menus.header.items[1].href = 'mailto:a@b.example';
  plan.menus.header.items[3].href = 'tel:+15550100';
  plan.menus.header.items[4].href = '#top';
  plan.menus.footer.legal[0].href = '/privacy/#section';
  assert.deepEqual(validatePlan(plan), []);
});

test('a collection item link is a route', () => {
  const plan = clone(load('marlow-finch'));
  plan.menus.header.items[3].href = '/blog/a-post/';
  assert.deepEqual(validatePlan(plan), []);
});

// ---- the CLI (the two bad files are static: factory/gen/test/bad-plans/)
function cli(...args) { return spawnSync(process.execPath, [VALIDATE, ...args], { encoding: 'utf8', timeout: 30000 }); }
test('CLI: exit 0 on a valid plan, 1 with one line per problem, 2 on usage', () => {
  for (const n of FIXTURES) { const r = cli(join(GEN, 'plan', 'fixtures', n + '.json')); assert.equal(r.status, 0, r.stdout); }
  const bad = join(HERE, 'bad-plans', 'wrong-schema.json');
  const r = cli(bad);
  assert.equal(r.status, 1);
  const lines = r.stdout.trim().split('\n');
  const want = validatePlan(JSON.parse(readFileSync(bad, 'utf8')));
  assert.equal(lines.length, want.length);
  assert.ok(want.length >= 2);
  assert.ok(lines.every((l) => l.startsWith('P-SCHEMA ')));
  const j = cli(join(HERE, 'bad-plans', 'not-json.txt'));
  assert.equal(j.status, 1);
  assert.ok(j.stdout.startsWith('P-SCHEMA '));
  assert.equal(cli().status, 2);
  assert.equal(cli(join(HERE, 'bad-plans', 'missing.json')).status, 2);
  assert.equal(cli('a', 'b').status, 2);
});

test('CHECK-FIX: sms: links pass where tel: and mailto: pass', () => {
  const plan = clone(load('marlow-finch'));
  plan.menus.header.items[1].href = 'sms:+15550100';
  plan.menus.footer.legal[0].href = 'SMS:+15550100';
  assert.deepEqual(validatePlan(plan), []);
  assert.equal(schemaAccepts(plan), true);
});

test('CHECK-FIX: client.url is optional (a draft) and, when given, an https URL as a string or as a fact', () => {
  for (const name of FIXTURES) {
    const none = clone(load(name));
    delete none.client.url;
    assert.deepEqual(validatePlan(none), []);
    assert.equal(schemaAccepts(none), true);
    for (const url of ['https://marlow-finch.example/', { value: 'https://marlow-finch.example', source: 'intake 2026-12-13' }]) {
      const plan = clone(load(name));
      plan.client.url = url;
      assert.deepEqual(validatePlan(plan), [], JSON.stringify(url));
      assert.equal(schemaAccepts(plan), true, JSON.stringify(url));
    }
  }
});
