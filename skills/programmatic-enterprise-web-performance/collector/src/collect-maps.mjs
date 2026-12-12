import fs from 'node:fs';
import path from 'node:path';
import { mapsGrid } from './sources-extra.mjs';import { writeMapsCaptures } from './collect-to-captures.mjs';
import { captureOwnProfile } from './business-profile.mjs';
import { ensureExits, ensureBridge, stopBridge } from './net.mjs';

// Maps-only capture: the local grid through the US exits at the client's viewport. Reads {pewp}/captures/local/grid/requests.json
// (the local-grid-plan output) and writes the grid captures. Separate from the main collect because maps depends on that plan,
// which the pipeline produces at the 'local' station, after the main collector has already run at 'demand'.
//   node src/collect-maps.mjs <pewpDir> [max=200] [exits=us,us2,us3,us4,us5]
// exit 0 ok · 2 bad usage · 3 no grid plan (BLOCKED)
const pewpDir = process.argv[2];
if (!pewpDir) { console.error('usage: node collect-maps.mjs <pewpDir> [max] [exits]'); process.exit(2); }
const max = +(process.argv[3] || 200);
const exits = (process.argv[4] || 'us,us2,us3,us4,us5').split(',');

const chk = await ensureExits(exits);          // fail-closed per lane: base us mandatory, dead lanes dropped, never the real IP
await ensureBridge();
let r;
try {
  // the client's own Business Profile first, written at once: a missing grid plan or a killed grid never loses it
  writeMapsCaptures({ at: new Date().toISOString(), data: { mapsProfile: await captureOwnProfile(pewpDir) } }, pewpDir);
  r = await mapsGrid(pewpDir, { exits: chk.live, max, localRequests: true });
}
finally { stopBridge(); }

if (r.note && (!r.maps || !r.maps.length)) { console.error('maps BLOCKED:', r.note); process.exit(3); }
const snap = { at: new Date().toISOString(), data: { maps: r.maps || [] } };
const written = writeMapsCaptures(snap, pewpDir);
const n = Array.isArray(written) ? written.length : (written && written.files ? written.files.length : 0);
console.log(JSON.stringify({ points: (r.maps || []).length, written: n, deadExits: chk.dead.map(d => d.name) }));
