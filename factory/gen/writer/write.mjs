#!/usr/bin/env node
// write.mjs: the WRITER. The plan and the digest in, one words file per page out (WORDS_DIR/NAME.md, NAME = wordsName(route)).
// Usage: node write.mjs --plan plan.json --digest digest.json --out WORDS_DIR [--places places.json] [--only ROUTE,ROUTE] [--model NAME] [--force]
// Exit: 0 every page written and passing, 1 a page still fails after its one retry (that page is not written; the others are kept), 2 usage.
// One model call per family (all its members together, chunks of 8) and one per 4 single pages. The model answers JSON
// {pages: [{route, frontMatter, body}]}; this program writes the files. A failing page gets ONE retry with its problem lines.
// Also writes WORDS_DIR/_writer.json: {model, calls, pages: [{route, file, words, thin, rendered, problems}], skipped: []}.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractJson } from '../feeder/feed.mjs';
import { wordsName } from '../core/lib/words.mjs';
import { expandRoutes, fillArea } from '../core/lib/routes.mjs';
import { defaultSections } from '../core/lib/types.mjs';
import { checkPage, checkSame, lengthRange, wordCount, proseOf, questionCount, countryOf } from './checks.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FAMILY_CHUNK = 8;
export const SINGLES_PER_CALL = 4;
export const MAX_CALLS_PER_GROUP = 2; // the first answer and one retry
// page types whose words the core does not read, or whose text is not ours to write (reason shown in _writer.json)
export const SKIP_TYPES = {
  legal: 'legal text comes from the site-legal step, which drafts it from the facts file; the writer never invents it',
  notfound: 'the core does not read a words file for a notfound page',
};

// The words keys a page reads (core/lib/view.mjs): the page reads title, description and h1; the core puts a hero on every
// page and the hero reads hero_lede; the first prose section reads the body. The plan's sections, else the type's defaults.
export function keysRead(entry) {
  const list = Array.isArray(entry.page.sections) && entry.page.sections.length ? entry.page.sections : defaultSections(entry.type);
  const keys = ['title', 'description', 'h1', 'hero_lede'];
  if (list.some((s) => s.kind === 'prose')) keys.push('body');
  return keys;
}
// the section kinds of a page in order: the plan's sections, else the type's defaults
export const sectionKindsOf = (entry) => (Array.isArray(entry.page.sections) && entry.page.sections.length ? entry.page.sections : defaultSections(entry.type)).map((s) => s.kind);
// the spelling line of the prompt, by country (the W-SPELL check covers the US only)
const BRITISH_COUNTRIES = new Set(['GB', 'UK', 'AU', 'NZ', 'IE']);
export function spellingLine(country) {
  if (country === 'US') return 'SPELLING: this client is in the US. Write American English: license, neighborhood, center, color, favorite, organize, program, inquiry, while, meters. Write dates as "December 13, 2026".';
  if (BRITISH_COUNTRIES.has(country)) return 'SPELLING: this client is in the ' + country + '. Write British English: licence, neighbourhood, centre, colour. Write dates as "13 December 2026".';
  return '';
}
// the names a British form may stand inside (a place of the plan, the client's name, its address, its people): W-SPELL leaves them alone
export function namesOf(plan) {
  const c = plan.client || {};
  const a = val((c.contact || {}).address);
  const list = [val(c.name), ...(plan.areas || []).map((x) => x && x.name), ...(c.people || []).map((p) => val(p.name))];
  if (a && typeof a === 'object') list.push(a.street, a.city);
  else if (typeof a === 'string') list.push(a);
  return list.filter((x) => typeof x === 'string' && x.trim());
}
// the sections of a page as the plan holds them (area filled in): the plan's list, else the type's defaults
const sectionsOf = (entry) => (Array.isArray(entry.page.sections) && entry.page.sections.length ? fillArea(entry.page, entry.area).sections : defaultSections(entry.type));
// the heading of each section of the page (W-HEAD): the body may not write one of them again
export const headingsOf = (entry) => sectionsOf(entry).map((s) => (typeof s.heading === 'string' && s.heading.trim() ? s.heading.trim() : typeof s.title === 'string' ? s.title.trim() : '')).filter(Boolean);
// the form or call-to-act section of the page (W-END): {heading, kind}, or null; a form section wins
export function actionOf(entry) {
  const list = sectionsOf(entry);
  const s = list.find((x) => x.kind === 'form') || list.find((x) => x.kind === 'cta');
  return s ? { heading: typeof s.heading === 'string' ? s.heading.trim() : '', kind: s.kind } : null;
}
// the fields of the form a form section shows: label + type, a select as label + "(a choice of: A, B, C)"
const formLabels = (plan, entry, s) => {
  const id = s.form || entry.page.form;
  const f = (plan.forms || []).find((x) => x && x.id === id);
  const opt = (o) => String(o && typeof o === 'object' ? (o.label !== undefined ? o.label : o.value) : o).trim();
  const one = (x) => {
    const label = String(x.label || x.name || '').trim();
    if (!label) return '';
    const opts = Array.isArray(x.options) ? x.options.map(opt).filter(Boolean) : [];
    if (x.type === 'select' && opts.length) return label + ' (a choice of: ' + opts.join(', ') + ')';
    return x.type ? label + ' (' + String(x.type) + ')' : label;
  };
  return f && Array.isArray(f.fields) ? f.fields.map(one).filter(Boolean) : [];
};
export const NOTHING_TO_WRITE = 'no prose section and no section that reads a words key the writer fills: nothing of a words file is shown';

const lc = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
const val = (f) => (f && typeof f === 'object' && !Array.isArray(f) && 'value' in f ? f.value : f);
const addressLine = (a) => {
  const v = val(a);
  if (!v) return '';
  if (typeof v === 'string') return v;
  return [v.street, v.city, [v.region, v.postal].filter(Boolean).join(' ')].filter(Boolean).join(', ');
};

// ---- the facts of the client, as one plain object (no sources: a source holds dates and numbers that are not facts of the page) ----
export function clientFacts(plan) {
  const c = plan.client || {};
  const contact = c.contact || {};
  return {
    name: String(val(c.name) || ''), kind: c.kind || '', industry: c.industry || '',
    contact: { phone: val(contact.phone) || '', email: val(contact.email) || '', address: addressLine(contact.address), hours: val(contact.hours) || '' },
    legal: ((c.legal && c.legal.lines) || []).filter((l) => l && !l.missing).map((l) => String(val(l.text))),
    people: (c.people || []).map((p) => ({ name: String(val(p.name) || ''), role: String(val(p.role) || ''), licence: String(val(p.licence) || '') })),
    social: (c.social || []).map((s) => ({ label: s.label, href: String(val(s.href) || '') })),
    claims: (c.claims || []).map((x) => ({ id: x.id, text: x.text })),
  };
}

const allStrings = (v, acc = []) => {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, acc));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => allStrings(x, acc));
  return acc;
};
const ordersOf = (digest) => (Array.isArray(digest.orders) ? digest.orders : digest.orders ? [digest.orders] : []).map((o) => (typeof o === 'string' ? o : o && (o.text || o.order) ? String(o.text || o.order) : JSON.stringify(o)));

// W-ROLE: every role the facts give: the plan's people, a given facts row with key "role" (gather.mjs makes it digest.client.role =
// {value, source, how}), and a plain digest.facts row {key: "role", value}.
export function rolesOf(plan, digest = {}) {
  const d = digest || {};
  const rows = Array.isArray(d.facts) ? d.facts.filter((f) => f && f.key === 'role').map((f) => f.value) : [];
  const list = [...clientFacts(plan).people.map((x) => x.role), val(plan.client && plan.client.role), val(d.client && d.client.role), ...rows];
  return [...new Set(list.filter((x) => typeof x === 'string' && x.trim()))];
}

// every page the writer may link, family members too: {route, title, type, audience, ...}
export function pagesOf(plan) {
  const seen = new Set(), out = [];
  for (const e of expandRoutes(plan)) {
    if (seen.has(e.route)) continue;
    seen.add(e.route);
    const f = fillArea(e.page, e.area);
    out.push({ route: e.route, title: f.title || '', h1: f.h1 || '', type: e.type, audience: audienceOf(e, plan) });
  }
  return out;
}
// the audience a page serves: its own, else its service's, else the service named by the first part of its route
function audienceOf(entry, plan) {
  const pg = entry.page;
  if (pg.audience) return String(pg.audience);
  const services = (plan.rhythm && plan.rhythm.services) || [];
  const first = entry.route.split('/').filter(Boolean)[0] || '';
  const s = services.find((x) => x.id === pg.service) || services.find((x) => x.id === first);
  return s ? String(s.audience || '') : '';
}

function pickPhrases(digest, specs, areas) {
  const list = Array.isArray(digest.phrases) ? digest.phrases : [];
  const aud = specs.map((s) => lc(s.audience));
  const anyOpen = aud.some((a) => !a);
  const own = new Set(specs.map((s) => lc(s.phrase)).filter(Boolean));
  const places = areas.flatMap((a) => [lc(a.name), lc(a.slug)]);
  const ok = (p) => {
    if (!p || typeof p.text !== 'string') return false;
    if (own.has(lc(p.text))) return true;
    const pl = lc(p.place);
    if (pl && !places.some((x) => x && (pl === x || pl.startsWith(x + ',') || pl.startsWith(x + ' ')))) return false;
    const au = lc(p.audience);
    return !au || anyOpen || aud.includes(au);
  };
  const rank = (p) => (own.has(lc(p.text)) ? 0 : p.kind === 'question' ? 1 : 2);
  return list.filter(ok).sort((a, b) => rank(a) - rank(b)).slice(0, 40).map((p) => ({ text: p.text, kind: p.kind || '', audience: p.audience || '', place: p.place || '' }));
}

// The question phrases of one page (W-QUESTIONS): the digest's question-kind phrases that fit the page's place and audience, the
// area and region filled in, own place first. A page with no audience takes the phrases of any audience (audience-free first). A page type with no Questions block, or fewer than 3 phrases: none (no block, never an invented question).
export const QUESTION_TYPES = new Set(['service', 'service-area', 'area', 'guide']);
export const MAX_QUESTIONS = 5;
export function questionPhrasesOf(entry, audience, digest) {
  if (!QUESTION_TYPES.has(entry.type)) return [];
  const list = Array.isArray(digest.phrases) ? digest.phrases : [];
  const area = entry.area || null;
  const places = area ? [lc(area.name), lc(area.slug)] : [];
  const aud = lc(audience);
  const fill = (t) => String(t).replace(/\{area\}/gi, area ? area.name : '\u0000').replace(/\{region\}/gi, area && area.region ? area.region : '\u0000');
  const out = [];
  for (const p of list) {
    if (!p || p.kind !== 'question' || typeof p.text !== 'string' || !p.text.trim()) continue;
    const pl = lc(p.place);
    if (pl && !places.some((x) => x && (pl === x || pl.startsWith(x + ',') || pl.startsWith(x + ' ')))) continue;
    const au = lc(p.audience);
    if (au && aud && au !== aud) continue; // a phrase made for an audience goes only to a page of that audience; a page with no audience takes any
    const text = fill(p.text).trim();
    if (text.includes('\u0000') || out.some((o) => o.text.toLowerCase() === text.toLowerCase())) continue;
    out.push({ text, rank: pl ? 0 : (aud ? au : !au) ? 1 : 2 }); // own place, then own audience (no audience: the audience-free phrases), then the rest
  }
  const phrases = out.map((o, i) => ({ ...o, i })).sort((a, b) => a.rank - b.rank || a.i - b.i).slice(0, MAX_QUESTIONS).map((o) => o.text);
  return phrases.length >= 3 ? phrases : [];
}
const planFaqHasItems = (pg) => (Array.isArray(pg.sections) ? pg.sections : []).some((s) => s.kind === 'faq' && Array.isArray(s.items) && s.items.length);

function specOf(entry, plan, placeFacts, digest = {}) {
  const pg = fillArea(entry.page, entry.area);
  const facts = entry.area ? placeFacts.get(entry.area.slug) || [] : [];
  const r = lengthRange(entry.type, !(entry.area && !facts.length));
  return {
    route: entry.route, type: entry.type, title: pg.title || '', description: pg.description || '', h1: pg.h1 || pg.title || '',
    phrase: pg.phrase && pg.phrase.text ? String(pg.phrase.text) : null,
    audience: audienceOf(entry, plan), form: pg.form || null,
    area: entry.area ? { name: entry.area.name, region: entry.area.region || '', slug: entry.area.slug } : null,
    sections: (Array.isArray(pg.sections) ? pg.sections : []).map((s) => ({ kind: s.kind, ...(s.heading ? { heading: s.heading } : {}), ...(s.sub ? { sub: s.sub } : {}) })),
    placeFacts: facts, thin: r.thin, words: { min: r.min, max: r.max },
    questions: (() => { const phrases = questionPhrasesOf(entry, audienceOf(entry, plan), digest); return { required: phrases.length > 0 && !planFaqHasItems(pg), phrases }; })(),
  };
}

// one indented line for each section of a page that has a heading, and for a form the labels of its fields
function sectionLines(plan, e) {
  return sectionsOf(e).filter((s) => typeof s.heading === 'string' && s.heading.trim()).map((s) => {
    const fields = s.kind === 'form' ? '; its fields: ' + (formLabels(plan, e, s).join(', ') || 'none known') : '';
    return '\n  - ' + s.kind + ' "' + s.heading.trim() + '"' + fields;
  }).join('');
}

// the prompt of one call; also returns factText, the text every number and claim of the answer is checked against
export function buildPrompt({ plan, digest, specs, entries, routes, relatedBodies = [], retry = null }) {
  const areas = entries.filter((e) => e.area).map((e) => e.area);
  const services = ((plan.rhythm && plan.rhythm.services) || []).map((s) => ({ id: s.id, name: s.name, how: s.how, audience: s.audience }));
  const pageList = pagesOf(plan).map((p) => ({ route: p.route, title: p.title, type: p.type, audience: p.audience }));
  const facts = { client: clientFacts(plan), services, phrases: pickPhrases(digest, specs, areas), pages: pageList };
  const orders = ordersOf(digest);
  const factText = [...allStrings(facts), ...orders, ...specs.flatMap((s) => [s.title, s.description, s.h1, s.phrase || '', ...s.placeFacts, ...((s.questions && s.questions.phrases) || [])])].join('\n');
  const parts = [
    'THE FACTS (the only facts you may use; the phrases are what people search; the pages are the routes you may link to, each with its type and the audience it is written for):\n' + JSON.stringify(facts),
    orders.length ? 'ORDERS (these bind above every other rule):\n' + orders.map((o) => '- ' + o).join('\n') : '',
    'PAGES TO WRITE (JSON):\n' + JSON.stringify(specs),
    relatedBodies.length ? 'OTHER PAGES OF THIS FAMILY, ALREADY WRITTEN (do not repeat their sentences):\n' + relatedBodies.map((b) => '## ' + b.route + '\n' + b.body.slice(0, 1800)).join('\n\n') : '',
    'SECTIONS (the section kinds of each page, in order; a page with no form section has no form to point to: send the reader to the contact page instead; a page with a steps section does not tell the same steps again in its body; a section heading listed under a page is already on the page: never write it as a heading in the body. The fields are listed only so that you never ask the reader for a detail the form has no field for. Never list, count or describe the fields. The reader sees the form):\n' + entries.map((e) => { const k = sectionKindsOf(e); return '- ' + e.route + ': ' + k.join(', ') + ' (' + (k.includes('form') ? 'a form' : 'no form') + '; ' + (k.includes('steps') ? 'a steps section' : 'no steps section') + '; ' + (k.includes('faq') ? 'a faq' : 'no faq') + ')' + sectionLines(plan, e); }).join('\n'),
    spellingLine(countryOf(plan)),
    "LINKS AND ROLES: A link's text is a few plain words that name the page inside the sentence. Never use a page's title or heading as the link text or as the subject of a sentence. Never put 'the' in front of a role the facts give without it.",
    'QUESTIONS: a page whose "questions.phrases" list is not empty ends its body with one "## Questions" block (the last h2): one "### question?" line for each phrase as people ask it, the area filled in, and under it an answer of 1 to 3 short sentences from THE FACTS only. "required": true means the block must be there. A page whose list is empty gets no block and no question.',
    'Answer with ONLY one JSON object: {"pages": [{"route": "...", "frontMatter": {"title": "...", "description": "...", "h1": "...", "hero_lede": "..."}, "body": "markdown"}]}. One entry for each page above, with the same route. Copy title, description and h1 exactly as given. hero_lede is one short line (optional).',
  ].filter(Boolean);
  if (retry) parts.push('YOUR PREVIOUS ANSWER FOR THE PAGES THAT FAILED:\n' + retry.previous.slice(0, 40000) + '\n\nTHESE PAGES HAVE PROBLEMS. Fix every one of them and write ONLY these pages again, as the same JSON.\n' + retry.lines.join('\n'));
  return { prompt: parts.join('\n\n'), factText };
}

const problemLine = (route, p) => '- ' + route + ' ' + p.code + ': ' + p.msg;

export function fileText(fm, body) {
  const keys = ['title', 'description', 'h1', 'hero_lede'].filter((k) => fm[k] !== undefined && fm[k] !== '');
  return '---\n' + keys.map((k) => k + ': ' + String(fm[k]).trim()).join('\n') + '\n---\n\n' + String(body).replace(/\r\n/g, '\n').trim() + '\n';
}
const bodyOfFile = (text) => { const m = /^---\n[\s\S]*?\n---\n?/.exec(String(text).replace(/\r\n/g, '\n').replace(/^﻿/, '')); return (m ? String(text).replace(/\r\n/g, '\n').replace(/^﻿/, '').slice(m[0].length) : '').trim(); };

// ---- the run -----------------------------------------------------------------------------------------------------------
export async function writeAll({ plan, digest, places = {}, outDir, only = null, model = 'opus', force = false, seam, playbook, say = () => {} }) {
  const placeFacts = new Map((Array.isArray(places.places) ? places.places : []).map((p) => [String(p.slug), (p.facts || []).map((f) => String(typeof f === 'string' ? f : f.text)).filter(Boolean)]));
  const all = expandRoutes(plan);
  const routes = [...new Set([...all.map((e) => e.route), ...(plan.collections || []).map((c) => c.hub).filter(Boolean)])];
  const report = { model, calls: 0, pages: [], skipped: [] };
  const skippedTypes = new Set(Object.keys(SKIP_TYPES));
  const wanted = only ? all.filter((e) => only.includes(e.route)) : all;
  const todo = [];
  for (const e of wanted) {
    if (skippedTypes.has(e.type)) { report.skipped.push({ route: e.route, type: e.type, reason: SKIP_TYPES[e.type] }); say('skipped ' + e.route + ' (' + e.type + '): ' + SKIP_TYPES[e.type]); continue; }
    const keys = keysRead(e);
    // never true while the core puts a hero (it reads hero_lede) on every page; kept so a page with nothing to show costs no call
    if (!keys.includes('body') && !keys.includes('hero_lede')) { report.skipped.push({ route: e.route, type: e.type, reason: NOTHING_TO_WRITE }); say('skipped ' + e.route + ': ' + NOTHING_TO_WRITE); continue; }
    todo.push(e);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const fileOf = (e) => wordsName(e.route) + '.md';
  const hasProse = (e) => keysRead(e).includes('body');
  const rows = new Map(); // route -> report row
  const accepted = new Map(); // route -> body (kept or written), for the family check
  const rowOf = (e, extra) => ({ route: e.route, file: fileOf(e), words: 0, questions: 0, thin: false, rendered: hasProse(e), problems: [], ...extra });
  const pending = [];
  for (const e of todo) {
    const f = path.join(outDir, fileOf(e));
    const thin = lengthRange(e.type, !(e.area && !(placeFacts.get(e.area.slug) || []).length)).thin;
    if (!force && fs.existsSync(f)) {
      const body = bodyOfFile(fs.readFileSync(f, 'utf8'));
      if (body) { accepted.set(e.route, body); rows.set(e.route, rowOf(e, { words: wordCount(proseOf(body)), questions: questionCount(body), thin, kept: true })); say('kept ' + fileOf(e)); continue; }
    }
    pending.push(e);
  }
  // groups: one per family (chunks of 8), then the single pages (4 to a call)
  const groups = [];
  const byFam = new Map();
  for (const e of pending) if (e.familyId) { if (!byFam.has(e.familyId)) byFam.set(e.familyId, []); byFam.get(e.familyId).push(e); }
  for (const list of byFam.values()) for (let i = 0; i < list.length; i += FAMILY_CHUNK) groups.push(list.slice(i, i + FAMILY_CHUNK));
  const singles = pending.filter((e) => !e.familyId);
  for (let i = 0; i < singles.length; i += SINGLES_PER_CALL) groups.push(singles.slice(i, i + SINGLES_PER_CALL));

  for (const group of groups) {
    const fam = group[0].familyId;
    const specsAll = new Map(group.map((e) => [e.route, specOf(e, plan, placeFacts, digest)]));
    const result = new Map(); // route -> {fm, body}
    let live = group.slice(); // the pages still to answer
    let probs = new Map(); // route -> [problem]
    let previous = '';
    let factTextAll = '';
    for (let call = 1; call <= MAX_CALLS_PER_GROUP && live.length; call++) {
      const members = fam ? all.filter((x) => x.familyId === fam) : [];
      const related = fam ? members.filter((m) => accepted.has(m.route) && !live.some((l) => l.route === m.route)).map((m) => ({ route: m.route, body: accepted.get(m.route) })) : [];
      const specs = live.map((e) => specsAll.get(e.route));
      const { prompt, factText } = buildPrompt({
        plan, digest, specs, entries: live, routes, relatedBodies: related,
        retry: call > 1 ? { previous, lines: [...probs].flatMap(([r, ps]) => ps.map((p) => problemLine(r, p))) } : null,
      });
      factTextAll = factText;
      report.calls++;
      let answer = '';
      let askError = null;
      try { answer = await seam({ system: playbook, prompt, model }); } catch (err) { askError = err; }
      probs = new Map();
      let got = new Map();
      if (askError) for (const e of live) probs.set(e.route, [{ code: 'W-ANSWER', msg: 'the model call failed: ' + String(askError.message).slice(0, 200) }]);
      else {
        const ex = extractJson(answer);
        previous = String(answer);
        if (ex.problem || !Array.isArray(ex.value.pages)) for (const e of live) probs.set(e.route, [{ code: 'W-ANSWER', msg: 'the answer is not one JSON object with a "pages" list' }]);
        else for (const p of ex.value.pages) if (p && typeof p.route === 'string') got.set(p.route, p);
      }
      const passed = [];
      for (const e of live) {
        if (probs.has(e.route)) continue;
        const p = got.get(e.route);
        if (!p || typeof p.body !== 'string' || !p.frontMatter || typeof p.frontMatter !== 'object') { probs.set(e.route, [{ code: 'W-ANSWER', msg: 'no page with this route and a body and a frontMatter in the answer' }]); continue; }
        const spec = specsAll.get(e.route);
        const fm = Object.fromEntries(Object.entries(p.frontMatter));
        const problems = checkPage({
          entry: e, fm, body: p.body, expected: { title: spec.title, description: spec.description, h1: spec.h1 },
          phrase: spec.phrase, areas: Array.isArray(plan.areas) ? plan.areas : [], hasPlaceFacts: !(e.area && !spec.placeFacts.length), routes, factText, questions: spec.questions,
          hasForm: sectionKindsOf(e).includes('form'), pages: pagesOf(plan).map((x) => ({ route: x.route, type: x.type, title: x.title, h1: x.h1 })), roles: rolesOf(plan, digest), headings: headingsOf(e), action: actionOf(e), titles: [...(plan.pages || []).map((x) => x && x.title), ...[...specsAll.values()].map((s) => s.title)], country: countryOf(plan), names: [...namesOf(plan), ...(e.area ? [e.area.name] : [])],
        });
        if (problems.length) probs.set(e.route, problems); else { result.set(e.route, { fm, body: p.body }); passed.push(e); }
      }
      // the family check: the later page carries the problem (earlier written and kept pages come first)
      if (fam) {
        const order = [...all.filter((x) => x.familyId === fam && accepted.has(x.route) && !result.has(x.route)).map((x) => ({ route: x.route, body: accepted.get(x.route) })),
          ...passed.map((e) => ({ route: e.route, body: result.get(e.route).body }))];
        for (const s of checkSame(order)) {
          if (!result.has(s.route)) continue;
          result.delete(s.route);
          probs.set(s.route, [{ code: s.code, msg: s.msg }]);
        }
      }
      live = live.filter((e) => probs.has(e.route));
      for (const e of group) if (result.has(e.route)) accepted.set(e.route, result.get(e.route).body);
    }
    for (const e of group) {
      const spec = specsAll.get(e.route);
      if (result.has(e.route)) {
        const { fm, body } = result.get(e.route);
        fs.writeFileSync(path.join(outDir, fileOf(e)), fileText(fm, body));
        rows.set(e.route, rowOf(e, { words: wordCount(proseOf(body)), questions: questionCount(body), thin: spec.thin, written: true }));
        say('wrote ' + fileOf(e));
      } else {
        accepted.delete(e.route);
        rows.set(e.route, rowOf(e, { thin: spec.thin, written: false, problems: (probs.get(e.route) || []).map((p) => p.code + ' ' + p.msg) }));
        say('FAILED ' + e.route + ': ' + (probs.get(e.route) || []).map((p) => p.code).join(','));
      }
    }
    void factTextAll;
  }
  report.pages = todo.map((e) => rows.get(e.route)).filter(Boolean);
  report.notRendered = report.pages.filter((p) => p.rendered === false).map((p) => p.route);
  if (report.notRendered.length) say('body not shown (no prose section; the page shows only title, description, h1 and hero_lede): ' + report.notRendered.join(' '));
  fs.writeFileSync(path.join(outDir, '_writer.json'), JSON.stringify(report, null, 2) + '\n');
  return { report, failed: report.pages.filter((p) => p.written === false).length };
}

export async function main(argv, deps = {}) {
  const err = deps.err || ((m) => console.error(m));
  const out = deps.out || ((m) => console.log(m));
  const o = { force: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') o.force = true;
    else if (['--plan', '--digest', '--out', '--places', '--only', '--model'].includes(a) && i + 1 < argv.length) o[a.slice(2)] = argv[++i];
    else { err('write: unknown argument ' + a); return 2; }
  }
  if (!o.plan || !o.digest || !o.out) { err('usage: node write.mjs --plan plan.json --digest digest.json --out WORDS_DIR [--places places.json] [--only ROUTE,ROUTE] [--model NAME] [--force]'); return 2; }
  const readJson = (f, what) => {
    if (!fs.existsSync(f)) { err('write: ' + what + ' not found: ' + f); return undefined; }
    try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { err('write: ' + what + ' is not JSON: ' + e.message); return undefined; }
  };
  const plan = readJson(o.plan, 'plan'), digest = readJson(o.digest, 'digest');
  const places = o.places ? readJson(o.places, 'places') : {};
  if (plan === undefined || digest === undefined || places === undefined) return 2;
  if (!plan || !Array.isArray(plan.pages)) { err('write: the plan has no pages list'); return 2; }
  let only = null;
  if (o.only) {
    only = o.only.split(',').map((s) => s.trim()).filter(Boolean);
    const known = new Set(expandRoutes(plan).map((e) => e.route));
    const bad = only.filter((r) => !known.has(r));
    if (bad.length) { err('write: --only names routes the plan does not have: ' + bad.join(', ')); return 2; }
  }
  const playbook = fs.readFileSync(path.join(HERE, 'playbook.md'), 'utf8');
  const seam = deps.seam || (await import('../feeder/seam.mjs')).askModel;
  const r = await writeAll({ plan, digest, places, outDir: path.resolve(o.out), only, model: o.model || 'opus', force: o.force, seam, playbook, say: out });
  const n = r.report.pages;
  out('writer: ' + n.filter((p) => p.written).length + ' written, ' + n.filter((p) => p.kept).length + ' kept, ' + r.report.skipped.length + ' skipped (' + r.report.skipped.map((s) => s.route).join(' ') + '), ' + r.failed + ' failed, ' + r.report.calls + ' call(s)');
  for (const p of n.filter((x) => x.written === false)) err('write: ' + p.route + ' is not written: ' + p.problems.join(' | '));
  return r.failed ? 1 : 0;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
