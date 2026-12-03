import fs from 'node:fs';
import { buildProfile, ProfileBlocked } from './client-plan.mjs';
import { snapshotToCaptures } from './collect-to-captures.mjs';

// The collector's main entry: the profile comes from the engine's own research artifacts (capture-requests.json + intake), so the run matches the client's real plan.
//   node src/collect-amrit.mjs <pewpDir> [tiers=A,B] [seedLimit=0] [mapsMax=200] [exits=us,us2,us3,us4,us5]
// exit 0 ok · 2 bad usage · 3 BLOCKED (a required client fact is missing; the line names it and what unblocks it)
const pewpDir = process.argv[2];
if (!pewpDir) { console.error('usage: node collect-amrit.mjs <pewpDir>'); process.exit(2); }
const tiers = (process.argv[3] || 'A,B').split(',');
const seedLimit = +(process.argv[4] || 0);
const mapsMax = +(process.argv[5] || 200);
const exits = (process.argv[6] || 'us,us2,us3,us4,us5').split(',');
let profile;
try { profile = buildProfile(pewpDir); }
catch (e) { if (!(e instanceof ProfileBlocked)) throw e; console.error(e.message); process.exit(3); }
const { collect } = await import('./collect.mjs');   // after the profile: a BLOCKED client never loads the browser
console.error('profile:', JSON.stringify({ id: profile.id, name: profile.name, services: profile.services, seeds: profile.seeds.length, cities: profile.serviceAreas.length, competitors: profile.competitors.length, social: profile.social.map(s=>s.platform), gbp: profile.gbp }));
const res = await collect(profile, { tiers, pewpDir, seedsOverride: profile._seedsOverride, seedLimit, mapsMax, exits });
console.error('exits:', exits.join(','));
console.error('collect timing:', JSON.stringify(res.timing), 'counts:', JSON.stringify(res.counts));
const snap = JSON.parse(fs.readFileSync(res.snapshot, 'utf8'));
const written = snapshotToCaptures(snap, pewpDir);
console.log(JSON.stringify({ snapshot: res.snapshot, timing: res.timing, dataCounts: Object.fromEntries(Object.entries(snap.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : (v ? 1 : 0)])), written }, null, 2));