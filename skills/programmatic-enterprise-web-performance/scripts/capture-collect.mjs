#!/usr/bin/env node
// OmniFrame capture-collect: fills {pewp}/captures/* with the antidetect collector, from the US exit at the client's
// proper location (Maps viewport + Bing, US-exit IP). Thin in-repo adapter: the collector itself lives at
// OMNIFRAME_COLLECTOR_HOME, else the in-repo collector/ beside scripts/ (S1 move). Public data only; never
// solves a CAPTCHA; routes fail-closed through the US tunnels.
//
//   node scripts/capture-collect.mjs <pewpDir> [tiers=A,B] [seedLimit=0] [mapsMax=200] [exits=us,us2,us3,us4,us5]
//   node scripts/capture-collect.mjs <pewpDir> --maps-only [mapsMax] [exits]   (the local-grid step: just the Maps grid)
//   node scripts/capture-collect.mjs <pewpDir> --directories-only              (the citations step: directories, curl-only)
//
// Exit codes: 0 ok · 2 bad usage · 3 collector home/entry missing (pipeline marks BLOCKED) · else child's code.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLocalBusiness, knownPlaces } from './research-lib.mjs';

const a = process.argv.slice(2);
const pewp = a[0];
if (!pewp) { console.error('usage: capture-collect <pewpDir> [tiers] [seedLimit] [mapsMax] [exits]'); process.exit(2); }
const tiers = a[1] || 'A,B', seedLimit = a[2] || '0', mapsMax = a[3] || '200', exits = a[4] || 'us,us2,us3,us4,us5';

const mapsOnly = a[1] === '--maps-only';   // the 'local'-station step: run just the grid after local-grid-plan
const dirOnly = a[1] === '--directories-only';   // the 'local'-station citations step after approve-business (curl-only, no patchright)
const bizPath = [path.join(path.resolve(pewp), 'approved', 'business.json'), path.join(path.resolve(pewp), 'business.json')].find(p => fs.existsSync(p));
const biz = (mapsOnly || dirOnly) && bizPath ? JSON.parse(fs.readFileSync(bizPath, 'utf8')) : null;   // the full run's facts are collect-amrit's to check
if (biz) {
  if (!isLocalBusiness(biz)) {
    console.error('BLOCKED: national business (no city in business.json): ' + (mapsOnly ? 'the maps grid' : 'the city directory read') + ' does not apply | unblocks: a real city in business.json locations, if the business has one');
    process.exit(3);
  }
}
const HOME = process.env.OMNIFRAME_COLLECTOR_HOME || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'collector');
const entry = path.join(HOME, 'src', mapsOnly ? 'collect-maps.mjs' : dirOnly ? 'collect-directories.mjs' : 'collect-amrit.mjs');
if (!fs.existsSync(entry)) { console.error('OmniFrame collector entry not found: ' + entry + ' (set OMNIFRAME_COLLECTOR_HOME)'); process.exit(3); }
if (!dirOnly && !fs.existsSync(path.join(HOME, 'node_modules', 'patchright'))) { console.error('collector deps not installed at ' + HOME + ' (run: npm install there via the heavy lock)'); process.exit(3); }

const timeoutMs = +(process.env.OMNIFRAME_COLLECT_TIMEOUT_MS || 1500000); // 25 min default; a full collect is minutes
let childArgs;
if (dirOnly) {
  // resolve the directory list from the repo ruleset + the client's industry (single source of truth)
  if (!biz) { console.error('business.json not found under ' + pewp + ' (approved/ or root)'); process.exit(2); }
  const name = biz.name;
  // the business's own first city: its first location when that names one, else any city it serves
  const places = knownPlaces(biz), first = String(biz.locations?.[0]?.name || '').split(',')[0].trim().toLowerCase();
  const city = (places.find(p => p.city.toLowerCase() === first) || places.find(p => isLocalBusiness({ rankTracking: { locations: [p.city] } }))).label;
  const industry = String(biz.industry || '').toLowerCase();
  const rulesFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'rules', 'citation-sources.json');
  const cs = JSON.parse(fs.readFileSync(rulesFile, 'utf8'));
  const subKey = Object.keys(cs).filter(k => k.startsWith('US:') && k !== 'US:aggregators')
    .find(k => { const s = k.slice(3); return industry.includes(s) || s.includes(industry); });
  const raw = [...(cs['US'] || []), ...(subKey ? cs[subKey] : [])];
  const domains = raw.map(d => String(d).split(' ')[0]);   // "google.com (Google Business Profile)" -> "google.com"
  if (!name) { console.error('business.json has no name; cannot read citations'); process.exit(2); }
  childArgs = [entry, path.resolve(pewp), name, city, JSON.stringify(domains)];
} else {
  childArgs = mapsOnly ? [entry, path.resolve(pewp), a[2] || '200', a[3] || 'us,us2,us3,us4,us5'] : [entry, path.resolve(pewp), tiers, seedLimit, mapsMax, exits];
}
const r = spawnSync(process.execPath, childArgs, { cwd: HOME, stdio: 'inherit', timeout: timeoutMs });
process.exit(typeof r.status === 'number' ? r.status : 1);
