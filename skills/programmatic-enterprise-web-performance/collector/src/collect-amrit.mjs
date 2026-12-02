import fs from 'node:fs';
import path from 'node:path';
import { collect } from './collect.mjs';
import { snapshotToCaptures } from './collect-to-captures.mjs';
import { stateFull } from './profile.mjs';

// Build a collector profile from the engine's own research artifacts (capture-requests.json + intake) so the run matches Amrit's real plan.
function buildProfile(pewpDir) {
  const research = path.join(pewpDir, 'research');
  const biz = JSON.parse(fs.readFileSync(path.join(pewpDir, 'business.json'), 'utf8'));
  const cr = JSON.parse(fs.readFileSync(path.join(research, 'capture-requests.json'), 'utf8'));
  const items = cr.items || [];
  const dev = (biz.rankTracking && biz.rankTracking.devices && biz.rankTracking.devices[0]) || 'mobile';
  const lang = (biz.market && biz.market.language) || 'en';
  // search sentences = the engine's exact google plan (query + location + device), deduped by query+location
  const seen = new Set(); const seedsOverride = [];
  for (const it of items) {
    if ((it.engine || 'google') !== 'google') continue;
    const key = it.query + '|' + (it.location || '');
    if (seen.has(key)) continue; seen.add(key);
    const [city, state] = (it.location || '').split(',');
    seedsOverride.push({ query: it.query, service: it.query, city: (city || '').trim(), state: (state || '').trim(), device: it.device || dev, language: it.language || lang, canonical: (city || '').trim() + ',' + stateFull((state || '').trim()) + ',United States' });
  }
  // serviceAreas with real coords from the grid plan (validateProfile requires numeric lat/lng); seeds already cover all 9 cities
  const coord = {};
  try { for (const g of (JSON.parse(fs.readFileSync(path.join(pewpDir, 'captures', 'local', 'grid', 'requests.json'), 'utf8')).requests || [])) if (!coord[g.city] && g.point) coord[g.city] = { lat: g.point.lat, lng: g.point.lng }; } catch {}
  const serviceAreas = Object.keys(coord).map(c => { const [city, state] = c.split(','); return { city: (city || '').trim(), state: (state || 'CA').trim(), lat: coord[c].lat, lng: coord[c].lng }; });
  if (!serviceAreas.length) serviceAreas.push({ city: 'Union City', state: 'CA', lat: 37.6233, lng: -122.0823 });
  // competitors from the engine's audited list
  let competitors = [];
  try { const comp = JSON.parse(fs.readFileSync(path.join(research, 'competitors.json'), 'utf8')); const sites = comp.sites || comp.audited || comp.approvedRows || []; competitors = sites.map(s => s.domain || s.host || s.url || (typeof s === 'string' ? s : '')).filter(Boolean).map(d => String(d).replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter((v, i, a) => a.indexOf(v) === i).slice(0, 10); } catch {}
  // social from existing.socials (platform inferred from the URL)
  const plat = (u) => /instagram/.test(u) ? 'instagram' : /linkedin/.test(u) ? 'linkedin' : /youtube/.test(u) ? 'youtube' : /facebook/.test(u) ? 'facebook' : /tiktok/.test(u) ? 'tiktok' : /(^|\.)x\.com|twitter/.test(u) ? 'x' : 'other';
  const social = ((biz.existing && biz.existing.socials) || []).map(u => ({ platform: plat(u), profileUrl: u, handle: (String(u).replace(/\/$/, '').split('/').pop() || '') }));
  const services = (Array.isArray(biz.vocabulary) && biz.vocabulary.length) ? biz.vocabulary : ['real estate agent'];
  return {
    id: biz.domain || 'amritre.com',
    business: { name: biz.name, domain: biz.domain, phone: biz.phone || '', categories: [biz.industry || 'Real estate agent'] },
    name: biz.name, domain: biz.domain,
    gbp: (biz.existing && biz.existing.businessProfile) || null,
    services, serviceAreas, competitors, directories: [], social,
    seeds: seedsOverride.map(s => s.query), _seedsOverride: seedsOverride,
  };
}

const pewpDir = process.argv[2];
if (!pewpDir) { console.error('usage: node collect-amrit.mjs <pewpDir>'); process.exit(2); }
const tiers = (process.argv[3] || 'A,B').split(',');
const seedLimit = +(process.argv[4] || 0);
const mapsMax = +(process.argv[5] || 200);
const exits = (process.argv[6] || 'us,us2,us3,us4,us5').split(',');
const profile = buildProfile(pewpDir);
console.error('profile:', JSON.stringify({ id: profile.id, name: profile.name, services: profile.services, seeds: profile.seeds.length, cities: profile.serviceAreas.length, competitors: profile.competitors.length, social: profile.social.map(s=>s.platform), gbp: profile.gbp }));
const res = await collect(profile, { tiers, pewpDir, seedsOverride: profile._seedsOverride, seedLimit, mapsMax, exits });
console.error('exits:', exits.join(','));
console.error('collect timing:', JSON.stringify(res.timing), 'counts:', JSON.stringify(res.counts));
const snap = JSON.parse(fs.readFileSync(res.snapshot, 'utf8'));
const written = snapshotToCaptures(snap, pewpDir);
console.log(JSON.stringify({ snapshot: res.snapshot, timing: res.timing, dataCounts: Object.fromEntries(Object.entries(snap.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : (v ? 1 : 0)])), written }, null, 2));