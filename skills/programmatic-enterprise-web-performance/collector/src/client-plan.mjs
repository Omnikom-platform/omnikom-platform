// What the collector knows about a client and what it plans to read, from the engine's own files only. Pure (no browser, no network).
// NATIONAL-MODE: no client fact is invented here. A required fact that is missing is a ProfileBlocked (collect-amrit prints it and exits 3).
// One rule says what a business is (research-lib): a city (isLocalBusiness) = local; only whole states = each search asks its state; no place at all = national, searched as
// "United States". Only a local business has city jobs.
import fs from 'node:fs';
import path from 'node:path';
import { barePlace, isCityPlace, isLocalBusiness, isNationalPlace, knownPlaces } from '../../scripts/research-lib.mjs';
import { stateFull } from './profile.mjs';
import { createRequire } from 'node:module';
const loadSheet = () => createRequire(import.meta.url)('../../scripts/lib-phrase-sheet.mjs');   // lazy: planJobs (used by collect) never loads it

export class ProfileBlocked extends Error {
  constructor(field, unblock) { super('BLOCKED: ' + field + ' is missing or unusable | unblocks: ' + unblock); }
}
const need = (ok, field, unblock) => { if (!ok) throw new ProfileBlocked(field, unblock); };
function readJson(file, field, unblock) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new ProfileBlocked(field + ' (' + (e.code || 'not JSON') + ')', unblock); }
}
const NATIONAL = { city: '', state: '', requested: 'United States', canonical: 'United States' };
const platform = (u) => /instagram/.test(u) ? 'instagram' : /linkedin/.test(u) ? 'linkedin' : /youtube/.test(u) ? 'youtube' : /facebook/.test(u) ? 'facebook' : /tiktok/.test(u) ? 'tiktok' : /(^|\.)x\.com|twitter/.test(u) ? 'x' : 'other';

export function buildProfile(pewpDir) {
  // the phrase sheet first: nothing else is read until the word "sheet ok" (PHRASES-FROM-PREP PB2D)
  let sheetGoogle, sheetMaps;
  try { const { sheetPhrases } = loadSheet(); sheetGoogle = sheetPhrases(pewpDir, 'google'); sheetMaps = sheetPhrases(pewpDir, 'maps'); }
  catch (e) { throw new ProfileBlocked('the phrase sheet (' + e.message + ')', 'read phrases.tsv in the run folder, then: omnikom phrases ok <run folder>'); }
  need(sheetGoogle.length, 'the phrase sheet has no google line', 'add a google phrase to phrases.tsv, then: omnikom phrases ok <run folder>');
  const biz = readJson(path.join(pewpDir, 'business.json'), 'business.json', 'run intake for this client');
  need(biz.name, 'business.json name', 'answer "name" at intake');
  const services = (Array.isArray(biz.vocabulary) ? biz.vocabulary : []).map((s) => String(s || '').trim()).filter(Boolean);
  if (!services.length) throw new ProfileBlocked('business.json vocabulary', 'answer "vocabulary" at intake: the words the business and its readers use');
  const language = biz.market && biz.market.language;
  need(language, 'business.json market.language', 'answer "market.language" at intake');
  const places = knownPlaces(biz), local = isLocalBusiness(biz), national = !places.length;
  need(local || String((biz.market && biz.market.country) || '').toUpperCase() === 'US', 'business.json market.country (a national run needs "US": the collector reads only through US exits)', 'set market.country to US at intake, or build an exit in that country');
  const device = (biz.rankTracking && biz.rankTracking.devices && biz.rankTracking.devices[0]) || 'mobile';

  const known = (city) => places.find((p) => p.city.toLowerCase() === city.toLowerCase());
  const split = (text) => barePlace(text || '').split(',').map((s) => s.trim());
  // "City, ST" | a whole state | a national word -> what a search asks Google for
  const placeOf = (text) => {
    const [city, given] = split(text);
    if (!city || isNationalPlace(city)) return NATIONAL;
    const state = given || (known(city) && known(city).state) || '';
    if (!isCityPlace({ city, state })) return { city, state: '', requested: city, canonical: city + ',United States' };   // a whole state
    need(state, 'the state of "' + city + '" (business.json locations / rankTracking.locations)', 'write the place as "City, ST" and run the research plan again');
    return { city, state, requested: city + ', ' + state, canonical: city + ',' + stateFull(state) + ',United States' };
  };
  // the business's own places in the order it wrote them: its tracked places, then its locations and service areas
  const own = [...((biz.rankTracking && biz.rankTracking.locations) || []), ...(biz.locations || []).flatMap((l) => [l.name, ...(l.serviceArea || [])])]
    .map((x) => known(split(x)[0])).filter((p) => p && (!local || isCityPlace(p)));

  // search sentences = the google lines of the phrase sheet, deduped by query+location; a line with no place takes the business's own first place
  const seeds = new Map();
  for (const l of sheetGoogle) {
    const loc = national ? NATIONAL : placeOf(l.place || own[0].label);
    seeds.set(l.phrase + '|' + loc.canonical, { query: l.phrase, service: l.phrase, ...loc, device, language });
  }
  const seedsOverride = [...seeds.values()];

  // service areas = the cities of its own searches and places; coordinates only where the grid plan has them (it does not exist on a first run)
  const areas = new Map();
  if (local) {
    for (const p of [...seedsOverride, ...own]) if (p.city && p.state) areas.set((p.city + ',' + p.state).toLowerCase(), { city: p.city, state: p.state });
    let grid = [];
    try { grid = JSON.parse(fs.readFileSync(path.join(pewpDir, 'captures', 'local', 'grid', 'requests.json'), 'utf8')).requests || []; } catch { /* no grid plan yet: no coordinates */ }
    for (const g of grid) {
      const [city, state] = split(g.city);
      const a = [...areas.values()].find((x) => x.city.toLowerCase() === city.toLowerCase() && (!state || x.state === state));
      if (a && g.point && !('lat' in a)) Object.assign(a, { lat: g.point.lat, lng: g.point.lng });
    }
    need(areas.size, 'the state of every city in business.json locations', 'write each place as "City, ST"');
  }
  const serviceAreas = [...areas.values()];

  let competitors = [];
  try { const comp = JSON.parse(fs.readFileSync(path.join(pewpDir, 'research', 'competitors.json'), 'utf8')); const sites = comp.sites || comp.audited || comp.approvedRows || []; competitors = sites.map((s) => s.domain || s.host || s.url || (typeof s === 'string' ? s : '')).filter(Boolean).map((d) => String(d).replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter((v, i, a) => a.indexOf(v) === i).slice(0, 10); } catch { /* none audited yet */ }
  const social = ((biz.existing && biz.existing.socials) || []).map((u) => ({ platform: platform(u), profileUrl: u, handle: String(u).replace(/\/$/, '').split('/').pop() || '' }));
  const domain = biz.domain || '';
  return {
    id: domain || String(biz.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    business: { name: biz.name, domain, phone: biz.phone || '', categories: biz.industry ? [biz.industry] : [] },
    name: biz.name, domain, national, statewide: !national && !local,
    gbp: (biz.existing && biz.existing.businessProfile) || null,
    services, serviceAreas, competitors, directories: [], social,
    seeds: seedsOverride.map((s) => s.query), _seedsOverride: seedsOverride, mapsPhrases: sheetMaps.map((l) => l.phrase),
  };
}

// The jobs that depend on where the business is. A business with no city (national, whole states only) has no city entity, directory or map job.
export function planJobs(profile, seeds) {
  const cities = profile.serviceAreas;
  return {
    search: seeds.flatMap((s) => [
      { type: 'serp', s, city: s.city },       // Google organic -- best-effort (datacenter IP often walled)
      { type: 'bing-serp', s, city: s.city },  // Bing organic (national/organic only): the web SERP IP-localizes + degrades on our datacenter exit -- NOT the local-ranking source (that is bing-local.mjs + mapsGrid)
    ]),
    entities: cities,
    directory: (profile.directories || []).flatMap((dir) => cities.map((city) => ({ type: 'directory', dir, city }))),
    maps: cities.length > 0,
  };
}
