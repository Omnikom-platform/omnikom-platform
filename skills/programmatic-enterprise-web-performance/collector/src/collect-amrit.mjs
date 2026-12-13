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
// SNAPSHOT-CAPTURES (plan B): OMNIFRAME_SNAPSHOT_FROM=<snapshot.json> replays one finished snapshot into the capture files: no collect(), no network, no browser, collect.mjs never imported.
const replayFrom = process.env.OMNIFRAME_SNAPSHOT_FROM;
if (replayFrom) {
  const blocked = (what, unblocks) => { console.log('BLOCKED: ' + what + ' | unblocks: ' + unblocks); process.exit(3); };   // nothing is written before every check passes
  let snap;
  try { snap = JSON.parse(fs.readFileSync(replayFrom, 'utf8')); }
  catch (e) { blocked('snapshot file not readable as JSON (' + String(e.message).slice(0, 80) + ')', 'name an existing snapshot .json written by collect()'); }
  if (!snap || typeof snap !== 'object' || !snap.data || typeof snap.data !== 'object') blocked('snapshot has no data object', 'name a snapshot written by collect()');
  if (!Array.isArray(snap.data.browser)) blocked('snapshot data.browser is not an array', 'name a full snapshot written by collect()');
  const snapId = snap.client || (snap.profile && snap.profile.id);
  if (snapId !== profile.id) blocked('snapshot is for "' + snapId + '", this run folder is "' + profile.id + '"', 'name the snapshot of this client');
  const { outcomeOf } = await import('./stage2.mjs');   // the live run's own judge (it calls pageFitsQuery for serp and bing-serp rows)
  let errorRows = 0;
  snap.data.browser = snap.data.browser.map((b) => {
    if (b && outcomeOf(b) === 'ok') return b;
    errorRows++;
    const { serp, results, ...rest } = b || {};   // the page of a row that fails the judge is not kept: its capture says blocked, never PASS
    return { ...rest, result: 'ERROR', error: (b && b.error) || 'replayed row failed the live judge (' + ((b && b.result) || 'no result') + ')' };
  });
  const written = snapshotToCaptures(snap, pewpDir);
  console.log(JSON.stringify({ snapshot: replayFrom, replayed: true, errorRows, dataCounts: Object.fromEntries(Object.entries(snap.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : (v ? 1 : 0)])), written }, null, 2));
  process.exit(0);
}
const { collect } = await import('./collect.mjs');   // after the profile: a BLOCKED client never loads the browser
console.error('profile:', JSON.stringify({ id: profile.id, name: profile.name, services: profile.services, seeds: profile.seeds.length, cities: profile.serviceAreas.length, competitors: profile.competitors.length, social: profile.social.map(s=>s.platform), gbp: profile.gbp }));
const res = await collect(profile, { tiers, pewpDir, seedsOverride: profile._seedsOverride, seedLimit, mapsMax, exits });
console.error('exits:', exits.join(','));
console.error('collect timing:', JSON.stringify(res.timing), 'counts:', JSON.stringify(res.counts));
const snap = JSON.parse(fs.readFileSync(res.snapshot, 'utf8'));
const written = snapshotToCaptures(snap, pewpDir);
console.log(JSON.stringify({ snapshot: res.snapshot, timing: res.timing, dataCounts: Object.fromEntries(Object.entries(snap.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : (v ? 1 : 0)])), written }, null, 2));