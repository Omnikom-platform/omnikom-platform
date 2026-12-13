#!/usr/bin/env node
// feed.mjs: the digest in, a site plan out. One model call behind the seam; one more only when the plan has problems.
// Usage: node feed.mjs --digest digest.json --out plan.json [--model opus]
// Exit: 0 plan written, 1 problems after the second call (never a third), 2 usage.
// Writes plan.json (only on success) and plan.json.log.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MAX_CALLS = 2;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const digits = (s) => { const d = String(s).replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };

// The first JSON object in the text; a code fence is fine.
export function extractJson(text) {
  const s = String(text || '');
  const fence = /```(?:json)?\s*\n([\s\S]*?)\n\s*```/i.exec(s);
  const tries = [];
  if (fence) tries.push(fence[1]);
  tries.push(s);
  const a = s.indexOf('{'), z = s.lastIndexOf('}');
  if (a >= 0 && z > a) tries.push(s.slice(a, z + 1));
  let last = '';
  for (const t of tries) {
    try { const v = JSON.parse(t.trim()); if (v && typeof v === 'object' && !Array.isArray(v)) return { value: v }; last = 'not an object'; } catch (e) { last = e.message; }
  }
  return { problem: { code: 'F-JSON', path: '', msg: 'the answer is not one JSON object: ' + last.slice(0, 120) } };
}

function allStrings(v, acc = []) {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, acc));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => allStrings(x, acc));
  return acc;
}

// A contact or legal fact the plan names must be in the digest. The model may not invent a phone or a licence.
export function inventedFacts(plan, digest) {
  const strings = allStrings(digest).map(norm);
  const dig = strings.map(digits);
  const inText = (v) => strings.some((s) => s.includes(norm(v)));
  const inDigits = (v) => { const d = digits(v); return d.length >= 7 && dig.some((x) => x.includes(d)); };
  const out = [];
  const check = (value, p, kind) => {
    if (value === undefined || value === null || value === '') return;
    if (typeof value === 'object') { for (const [k, v] of Object.entries(value)) check(v, p + '.' + k, kind); return; }
    const ok = kind === 'phone' ? inDigits(value) || inText(value) : inText(value);
    if (!ok) out.push({ code: 'F-INVENTED', path: p, msg: 'the value "' + String(value).slice(0, 80) + '" is not in the digest' });
  };
  // a fact is {value, source}; a plain string or number in its place is checked as it stands (never skipped, never a crash)
  const fact = (f, p, kind) => {
    if (f && typeof f === 'object' && !Array.isArray(f)) { if ('value' in f) check(f.value, p + '.value', kind); }
    else if (typeof f === 'string' || typeof f === 'number') check(f, p, kind);
  };
  const c = (plan && typeof plan.client === 'object' && plan.client) || {};
  const contact = (c.contact && typeof c.contact === 'object' && c.contact) || {};
  for (const k of ['phone', 'email', 'address', 'hours']) fact(contact[k], 'client.contact.' + k, k);
  const lines = c.legal && Array.isArray(c.legal.lines) ? c.legal.lines : [];
  lines.forEach((l, i) => { if (l && typeof l === 'object' && !l.missing) fact(l.text, 'client.legal.lines[' + i + '].text', 'legal'); });
  (Array.isArray(c.people) ? c.people : []).forEach((x, i) => { if (x && typeof x === 'object') fact(x.licence, 'client.people[' + i + '].licence', 'legal'); });
  return out;
}

// A kept text names a plan part: a route or family pattern, a family id, a section kind, a menu, a legal id, or "none planned: <what>".
const SECTION_KINDS = ['hero', 'prose', 'services', 'steps', 'cards', 'stats', 'areas', 'faq', 'reviews', 'posts', 'items', 'team', 'form', 'calculator', 'cta'];
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function namesPlanPart(kept, plan) {
  const t = norm(kept);
  if (/^none planned\W+\w+/.test(t)) return true;
  const p = plan && typeof plan === 'object' ? plan : {};
  const word = (w) => new RegExp('(^|[^\\p{L}\\p{N}_-])' + esc(norm(w)) + '($|[^\\p{L}\\p{N}_-])', 'u').test(t);
  const routes = [...(Array.isArray(p.pages) ? p.pages : []).map((x) => x && x.route), ...(Array.isArray(p.families) ? p.families : []).map((x) => x && x.pattern)].filter((r) => typeof r === 'string' && r);
  if (routes.some((r) => (r.length > 1 ? t.includes(norm(r)) : word(r)))) return true;
  const ids = [...(Array.isArray(p.families) ? p.families : []).map((x) => x && x.id), ...((p.client && p.client.legal && Array.isArray(p.client.legal.lines)) ? p.client.legal.lines : []).map((x) => x && x.id)];
  if (ids.some((id) => typeof id === 'string' && id && word(id))) return true;
  if (SECTION_KINDS.some(word)) return true;
  return /(^|\W)(menus?(\.|\s)(header|footer)|header menu|footer menu)(\W|$)/.test(t);
}

// F-ORDER: every order of the digest needs one row {id, kept} in the plan's provenance.orders; kept names the plan part that keeps it.
export function orderProblems(plan, digest) {
  const orders = Array.isArray(digest && digest.orders) ? digest.orders : [];
  if (!orders.length) return [];
  const rows = plan && plan.provenance && Array.isArray(plan.provenance.orders) ? plan.provenance.orders : [];
  const out = [];
  for (const o of orders) {
    if (!o || o.id === undefined || o.id === null) continue;
    const row = rows.find((r) => r && typeof r === 'object' && String(r.id) === String(o.id));
    if (!row) out.push({ code: 'F-ORDER', path: 'provenance.orders', msg: 'order ' + o.id + ' has no row {"id": "' + o.id + '", "kept": "the plan part that keeps it"}' });
    else if (typeof row.kept !== 'string' || !row.kept.trim()) out.push({ code: 'F-ORDER', path: 'provenance.orders', msg: 'order ' + o.id + ' has an empty "kept": name the plan part that keeps it' });
    else if (!namesPlanPart(row.kept, plan)) out.push({ code: 'F-ORDER', path: 'provenance.orders', msg: 'order ' + o.id + ' has a "kept" that names no plan part ("' + row.kept.slice(0, 60) + '"): name a route, a family id, a section, a menu, a legal id, or write "none planned: <the thing left out>"' });
  }
  return out;
}

// F-GIVEN: a fact given by hand (digest.client[key].how "given", or a digest.legal row) may not be marked missing by the plan.
// A key with a field of that name in site-plan/1 (FIELDS) must hold the given value there; any other key passes when its value
// is anywhere in the plan, and is named in the log as "given, not used" when it is not. It is a problem only when the plan marks
// it missing, or the field is left out or holds another value.
export const FIELDS = { phone: ['contact', 'phone'], email: ['contact', 'email'], address: ['contact', 'address'], hours: ['contact', 'hours'], name: ['name'], url: ['url'] };
const flat = (v) => norm(allStrings(v && typeof v === 'object' && !Array.isArray(v) && 'value' in v ? v.value : v).join(' ').replace(/[^\p{L}\p{N}@]+/gu, ' '));
const sameValue = (given, held) => {
  const g = flat(given), h = flat(held);
  if (!g || !h) return false;
  const dg = digits(g), dh = digits(h);
  if (dg.length >= 7 && /^[\d\s]+$/.test(g) && dg === dh) return true;
  return g === h || h.includes(g) || g.includes(h);
};
// is there an object marked missing for this key: {missing: true} under the key, or {id: key, missing: true} anywhere
function markedMissing(v, key, under = '') {
  if (Array.isArray(v)) return v.some((x) => markedMissing(x, key));
  if (!v || typeof v !== 'object') return false;
  if (v.missing === true && (under === key || norm(v.id || '') === norm(key))) return true;
  return Object.entries(v).some(([k, x]) => markedMissing(x, key, k));
}
const givenFacts = (digest) => Object.entries((digest && typeof digest.client === 'object' && digest.client) || {}).filter(([, f]) => f && typeof f === 'object' && f.how === 'given');
export function givenProblems(plan, digest) {
  const out = [];
  const c = (plan && typeof plan.client === 'object' && plan.client) || {};
  for (const [k, f] of givenFacts(digest)) {
    const field = FIELDS[k];
    const where = 'the fact "' + k + '" was given (' + String(f.source || 'by hand') + '); ';
    const slot = field ? field.reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), c) : undefined;
    if (markedMissing(plan, k) || (slot && typeof slot === 'object' && slot.missing === true)) out.push({ code: 'F-GIVEN', path: 'client.' + (field ? field.join('.') : k), msg: where + 'the plan marks it missing; use it as given' });
    else if (field && (slot === undefined || slot === null || slot === '')) out.push({ code: 'F-GIVEN', path: 'client.' + field.join('.'), msg: where + 'the plan leaves it out; use it as given' });
    else if (field && !sameValue(f.value, slot)) out.push({ code: 'F-GIVEN', path: 'client.' + field.join('.'), msg: where + 'the plan holds another value; use the given value' });
  }
  const lines = c.legal && Array.isArray(c.legal.lines) ? c.legal.lines : [];
  const rows = Array.isArray(digest && digest.legal) ? digest.legal : [];
  lines.forEach((l, i) => {
    if (!l || typeof l !== 'object' || l.missing !== true) return;
    const id = norm(l.id || '');
    const hit = rows.find((r) => r && r.id && id && (norm(r.id) === id || norm(r.id).endsWith('.' + id)));
    if (hit) out.push({ code: 'F-GIVEN', path: 'client.legal.lines[' + i + ']', msg: 'the legal line "' + l.id + '" is marked missing, but the digest gives it (' + String(hit.source || 'by hand') + '); use the given text' });
  });
  return out;
}
// The given keys with no field of their name whose value is nowhere in the plan: named in the log, never a problem.
export function givenUnused(plan, digest) {
  const all = flat(allStrings(plan));
  return givenFacts(digest).filter(([k, f]) => !FIELDS[k] && !markedMissing(plan, k) && !(flat(f.value) && all.includes(flat(f.value)))).map(([k]) => k);
}

// F-MEDIA: the pictures of the plan come from digest.media = [{file, src, alt, role, area?}] and from nowhere else.
// Every image {src, alt} in the plan (under a key "image", anywhere) is a row of the media list with its alt copied.
// A "hero" row needs the home hero to carry an image; a "portrait" row needs client.people[0] to carry one.
// With no media (absent or []) the check needs nothing.
export const mediaRows = (digest) => (Array.isArray(digest && digest.media) ? digest.media : []).filter((m) => m && typeof m === 'object' && typeof m.src === 'string' && m.src);
function imagesIn(v, p, acc = []) {
  if (Array.isArray(v)) v.forEach((x, i) => imagesIn(x, p + '[' + i + ']', acc));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    if (k === 'image' && x && typeof x === 'object' && !Array.isArray(x) && typeof x.src === 'string') acc.push({ path: p + '.image', image: x });
    else imagesIn(x, p + '.' + k, acc);
  }
  return acc;
}
export function mediaProblems(plan, digest) {
  const rows = mediaRows(digest);
  if (!rows.length) return [];
  const out = [];
  for (const { path: p, image } of imagesIn(plan, '')) {
    const row = rows.find((r) => r.src === image.src);
    if (!row) out.push({ code: 'F-MEDIA', path: p.replace(/^\./, ''), msg: 'the picture "' + image.src.slice(0, 80) + '" is not in digest.media; use only a src of THE MEDIA list' });
    else if (image.alt !== row.alt) out.push({ code: 'F-MEDIA', path: p.replace(/^\./, ''), msg: 'the alt of "' + image.src.slice(0, 80) + '" is not the alt of its row in digest.media; copy the alt exactly' });
  }
  const pages = Array.isArray(plan && plan.pages) ? plan.pages : [];
  const hi = pages.findIndex((x) => x && x.type === 'home');
  const hero = hi >= 0 && Array.isArray(pages[hi].sections) ? pages[hi].sections.findIndex((s) => s && s.kind === 'hero') : -1;
  if (rows.some((r) => r.role === 'hero') && hero >= 0 && !(pages[hi].sections[hero].image && typeof pages[hi].sections[hero].image.src === 'string'))
    out.push({ code: 'F-MEDIA', path: 'pages[' + hi + '].sections[' + hero + '].image', msg: 'digest.media has a "hero" picture and the home hero has no image; put {src, alt} of that row in the home hero' });
  const people = plan && plan.client && Array.isArray(plan.client.people) ? plan.client.people : [];
  if (rows.some((r) => r.role === 'portrait') && people[0] && typeof people[0] === 'object' && !(people[0].image && typeof people[0].image.src === 'string'))
    out.push({ code: 'F-MEDIA', path: 'client.people[0].image', msg: 'digest.media has a "portrait" picture and client.people[0] has no image; put {src, alt} of that row there, and in the about hero' });
  return out;
}

// F-HOME: a stats section needs 3 or more items, anywhere in the plan.
function statsIn(v, p, acc = []) {
  if (Array.isArray(v)) v.forEach((x, i) => statsIn(x, p + '[' + i + ']', acc));
  else if (v && typeof v === 'object') {
    if (v.kind === 'stats') acc.push({ path: p, n: Array.isArray(v.items) ? v.items.length : 0 });
    for (const [k, x] of Object.entries(v)) statsIn(x, p + '.' + k, acc);
  }
  return acc;
}
export function homeProblems(plan) {
  return statsIn(plan, '').filter((s) => s.n < 3).map((s) => ({ code: 'F-HOME', path: s.path.replace(/^\./, ''), msg: 'a stats section has ' + s.n + ' item(s) and needs 3 or more; put the figure in the hero or the person\'s line' }));
}

// The digest part of the prompt never prints the orders key or the media key (empty or not): orders show only under THE ORDERS,
// media only under THE MEDIA, so a digest with no key, with [] and the old digest give the same prompt byte for byte.
export const digestShown = (digest) => { const { orders, media, ...rest } = digest; return rest; };

const fmtProblems = (ps) => ps.map((p) => '- ' + p.code + ' ' + (p.path || '(plan)') + ': ' + p.msg).join('\n');

export async function feed({ digest, seam, validate, model = 'opus', playbook, schemaText = '', exampleText = '', now = () => new Date() }) {
  const system = playbook;
  const orders = Array.isArray(digest.orders) ? digest.orders.filter((o) => o && o.id) : [];
  const media = mediaRows(digest);
  const basePrompt = [
    schemaText ? 'THE SCHEMA (JSON Schema of site-plan/1):\n' + schemaText : '',
    'ONE WORKED EXAMPLE (an invented business; copy the shape, never the words):\n' + exampleText,
    orders.length ? 'THE ORDERS (they bind above every rule of the playbook; answer each one in provenance.orders as {"id": "O1", "kept": "the plan part that keeps it"}):\n' + orders.map((o) => '- ' + o.id + ': ' + o.text + (o.source ? ' (' + o.source + ')' : '')).join('\n') : '',
    media.length ? 'THE MEDIA (the only pictures you may place; copy the src and the alt exactly, as the playbook says):\n' + media.map((m) => '- ' + (m.role || 'other') + (m.area ? ' (' + m.area + ')' : '') + ': src ' + m.src + ' | alt ' + JSON.stringify(m.alt === undefined ? '' : m.alt)).join('\n') : '',
    'THE DIGEST (the data you plan from):\n' + JSON.stringify(digestShown(digest), null, 2),
    'Write the plan now. Output ONLY the JSON.',
  ].filter(Boolean).join('\n\n');
  const rounds = [];
  let prompt = basePrompt;
  let answer = '';
  let plan = null;
  for (let call = 1; call <= MAX_CALLS; call++) {
    answer = await seam({ system, prompt, model });
    const ex = extractJson(answer);
    let problems = [];
    plan = null;
    if (ex.problem) problems = [ex.problem];
    else {
      plan = ex.value;
      const rows = plan.provenance && Array.isArray(plan.provenance.orders) ? plan.provenance.orders : undefined; // the model's answers to the orders
      plan.provenance = { inputs: (digest.inputs || []).map((i) => i.path), model, writtenAt: now().toISOString() };
      if (orders.length && rows) plan.provenance.orders = rows; // the plan validator takes extra provenance keys
      else if (orders.length) plan.provenance.orders = [];
      if (validate) { const v = await validate(plan); if (Array.isArray(v)) problems.push(...v); }
      problems.push(...inventedFacts(plan, digest), ...givenProblems(plan, digest), ...orderProblems(plan, digest), ...mediaProblems(plan, digest), ...homeProblems(plan));
    }
    rounds.push({ call, promptChars: system.length + prompt.length, problems });
    if (!problems.length) return { ok: true, plan, calls: call, rounds, answer, unused: givenUnused(plan, digest) };
    prompt = basePrompt + '\n\nYOUR PREVIOUS ANSWER:\n' + String(answer).slice(0, 60000) + '\n\nTHIS ANSWER HAS PROBLEMS. Fix every one of them and write the whole plan again. Output ONLY the JSON.\n' + fmtProblems(problems);
  }
  return { ok: false, plan, calls: MAX_CALLS, rounds, answer, problems: rounds[rounds.length - 1].problems };
}

async function loadValidator(validatorPath) {
  if (!fs.existsSync(validatorPath)) return { fn: null, note: 'absent' };
  const mod = await import(pathToFileURL(validatorPath).href);
  const fn = mod.validatePlan || mod.default;
  if (typeof fn !== 'function') return { fn: null, note: 'absent (no validatePlan export in ' + validatorPath + ')' };
  return { fn, note: validatorPath };
}

export async function main(argv, deps = {}) {
  const err = deps.err || ((m) => console.error(m));
  const out = deps.out || ((m) => console.log(m));
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (['--digest', '--out', '--model'].includes(argv[i])) o[argv[i].slice(2)] = argv[++i];
    else { err('feed: unknown argument ' + argv[i]); return 2; }
  }
  if (!o.digest || !o.out) { err('usage: node feed.mjs --digest digest.json --out plan.json [--model opus]'); return 2; }
  if (!fs.existsSync(o.digest)) { err('feed: digest not found: ' + o.digest); return 2; }
  let digest;
  try { digest = JSON.parse(fs.readFileSync(o.digest, 'utf8')); } catch (e) { err('feed: digest is not JSON: ' + e.message); return 2; }
  const model = o.model || 'opus';
  const playbook = fs.readFileSync(path.join(HERE, 'playbook.md'), 'utf8');
  const schemaPath = deps.schemaPath || path.resolve(HERE, '..', '..', '..', 'schemas', 'site-plan.json');
  const schemaText = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, 'utf8') : '';
  const exampleText = fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8');
  let validate = deps.validate;
  let vnote = deps.validate ? 'injected' : '';
  if (deps.validate === undefined) { const v = await loadValidator(deps.validatorPath || path.resolve(HERE, '..', 'plan', 'validate.mjs')); validate = v.fn; vnote = v.note; }
  else if (deps.validate === null) vnote = 'none';
  const seam = deps.seam || (await import('./seam.mjs')).askModel;
  let r;
  try { r = await feed({ digest, seam, validate, model, playbook, schemaText, exampleText }); }
  catch (e) { err('feed: the model call failed: ' + e.message); fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true }); fs.writeFileSync(o.out + '.log', 'model: ' + model + '\nerror: ' + e.message + '\n'); return 1; }
  const log = ['model: ' + model, 'calls: ' + r.calls, 'prompt chars: ' + r.rounds.map((x) => x.promptChars).join(', '), 'validator: ' + vnote, 'schema text: ' + (schemaText ? 'in the prompt' : 'absent')];
  for (const x of r.rounds) log.push('call ' + x.call + ' problems: ' + (x.problems.length ? '\n' + fmtProblems(x.problems) : 'none'));
  for (const k of r.unused || []) log.push('given, not used: ' + k);
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out + '.log', log.join('\n') + '\n');
  if (!r.ok) {
    err('feed: the plan still has ' + r.problems.length + ' problem(s) after ' + r.calls + ' calls; no plan written:\n' + fmtProblems(r.problems));
    return 1;
  }
  fs.writeFileSync(o.out, JSON.stringify(r.plan, null, 2) + '\n');
  out('plan ' + o.out + ': ' + r.plan.pages.length + ' pages, ' + (r.plan.families || []).length + ' families, ' + r.calls + ' call(s)');
  return 0;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
