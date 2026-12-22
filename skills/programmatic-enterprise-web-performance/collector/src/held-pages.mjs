// held-pages.mjs -- GATHER-SLICE-1 (HEAD 2026-12-22): never ask for a results page that is held and fresh. splitKept (keep-pages.mjs) knows only the run's own
// finished rows; this reads {pewp}/captures/serp, whoever wrote it (the collector, a saved browser page, a person), with the importer's own parsers and rejection rules
// (research-serp-import.mjs). Held = same query, engine, device and place, inside the importer's age limit, and a page the importer keeps for the analysis. Anything less is asked again.
import fs from 'node:fs';
import path from 'node:path';
import { MAX_AGE_DAYS, jsonCapture, parseMarkdownCapture, finish, nationalReading } from '../../scripts/research-serp-import.mjs';
import { J, ageDays, normQuery, isLocalBusiness, isNationalPlace, footerOutsideUS } from '../../scripts/research-lib.mjs';
import { typedQueryOf, STATES } from './pin.mjs';

const lower = (s) => String(s || '').trim().toLowerCase();
const stateOf = (s) => lower(Object.keys(STATES).find((k) => lower(STATES[k]) === lower(s)) || s);

// one saved file as the importer reads it -> { page } or { why } (no date, no place, a robot page, nothing on it)
function readPage(file, { language, national }) {
  let page;
  try {
    const legacy = !/\.json$/i.test(file);
    const raw = legacy ? parseMarkdownCapture(fs.readFileSync(file, 'utf8'), file) : jsonCapture(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')), file);
    const r = finish(raw, { defaultDevice: legacy ? 'desktop' : null, defaultLanguage: language, file, nationalReading: national });
    if (r.rejected) return { why: r.rejected.reason };
    page = r.capture;
  } catch (e) { return { why: 'unreadable: ' + String(e.message).replace(/\s+/g, ' ').slice(0, 80) }; }
  if (page.status === 'BLOCKED') return { why: 'a robot check or blocked page' };
  if (!page.organic.length) return { why: 'no results on the page' };
  return { page };
}

// is the page from the place this job asks, and does the importer keep it? For a city, Google or Bing: the page itself shows the city (the importer's "localized"); a local
// business takes nothing from any other page (the importer sets it aside), so such a page is asked again.
function samePlace(page, job, local) {
  const { requested, footer, localized } = page.location;
  if (!job.s.city || isNationalPlace(job.s.city)) return !local && isNationalPlace(requested) && !footerOutsideUS(footer);
  const [city, state] = String(requested || '').split(',');
  return localized && lower(city) === lower(job.s.city) && stateOf(state) === stateOf(job.s.state);
}

// jobs -> { todo (still to ask), held (Set of the jobs left out), records (their pages, for competitor discovery) }. log gets what was left out, and why, and each page not held.
// all = every job of the run, the ones kept from an earlier run too: their files are written again.
export function splitHeld(pewp, jobs, log = () => {}, all = jobs) {
  const dir = path.join(pewp, 'captures', 'serp'), hits = new Map(), notHeld = new Map();
  const asks = jobs.filter((j) => j.type === 'serp' || j.type === 'bing-serp');
  if (!asks.length) return { todo: jobs, held: new Set(), records: [] };
  const biz = J(path.join(pewp, 'business.json')), local = isLocalBusiness(biz);
  const maxAge = J(path.join(pewp, 'research', 'serp.json'))?.maxAgeDays ?? MAX_AGE_DAYS;   // the importer's last run says its --max-age-days
  const ctx = { language: biz?.market?.language || null, national: nationalReading(pewp) };
  const pages = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!/\.json$|\.(google|bing)\.md$/i.test(name) || name === 'bing-read.json') continue;
    const { page, why } = readPage(path.join(dir, name), ctx);
    if (page) pages.push({ name, page }); else notHeld.set(name, why);
  }
  for (const job of asks) {
    const engine = job.type === 'serp' ? 'google' : 'bing', device = job.type === 'serp' ? job.s.device || 'desktop' : 'desktop';   // what browserJob would read (sources.mjs)
    const pin = typedQueryOf(job.s), typed = pin.typed || job.s.query;
    let hit = null;
    for (const { name, page } of pages) {
      if (page.engine !== engine || page.device !== device || ![normQuery(job.s.query), normQuery(typed)].includes(normQuery(page.query))) continue;
      const age = ageDays(page.capturedAt);
      if (!samePlace(page, job, local)) notHeld.set(name, 'not the place asked for (' + job.s.requested + '): ' + page.locationLabel);
      else if (!(age <= maxAge && age > -1)) notHeld.set(name, 'older than ' + maxAge + ' days, or dated in the future');
      else if (!hit || Date.parse(page.capturedAt) > Date.parse(hit.page.capturedAt)) hit = { name, page };
    }
    if (hit) hits.set(job, hit);
  }
  // collect-to-captures.mjs names a Google file by its phrase alone: a held page that another job of this run would write over is asked again too
  const writes = new Set(all.filter((j) => j.type === 'serp' && !hits.has(j)).map((j) => j.s.query.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 48) + '.google.json'));
  const over = new Set([...hits.values()].map((h) => h.name).filter((n) => writes.has(n)));
  for (const [job, { name }] of hits) if (over.has(name)) hits.delete(job);
  const held = new Set(hits.keys()), files = [...hits.values()].map((h) => h.name);
  for (const name of files) notHeld.delete(name);   // another place's job may have passed over a page that is held for its own
  for (const name of over) notHeld.set(name, 'its file is written over by the same phrase in another place');
  if (held.size) log('left out ' + held.size + ' results page(s) held and fresh, not asked again (same query, engine, device and place, not older than ' + maxAge + ' days): ' + files.join(', '));
  for (const [name, why] of notHeld) log('not held: ' + name + ' (' + why + ')');
  // capture-collect.mjs counts these as read: a run that asked nothing for them is not an empty run
  fs.mkdirSync(path.join(pewp, 'seo-run'), { recursive: true });
  fs.writeFileSync(path.join(pewp, 'seo-run', 'held-pages.json'), JSON.stringify({ at: new Date().toISOString(), files }) + '\n');
  const records = [...hits].map(([job, { name, page }]) => ({ type: job.type, query: job.s.query, city: job.s.city, serp: { organic: page.organic }, held: name }));
  return { todo: jobs.filter((j) => !held.has(j)), held, records };
}
