import { writeMapsCaptures } from './collect-to-captures.mjs';
import { captureOwnProfile } from './business-profile.mjs';
import { ensureExits, ensureBridge, stopBridge } from './net.mjs';

// The client's own Business Profile, read alone: for a business that is not local (no maps grid) that has a profile.
//   node src/collect-profile.mjs <pewpDir>
// exit 0 written · 2 bad usage
const pewpDir = process.argv[2];
if (!pewpDir) { console.error('usage: node collect-profile.mjs <pewpDir>'); process.exit(2); }
await ensureExits(['us', 'us2', 'us3', 'us4', 'us5']);
await ensureBridge();
try {
  writeMapsCaptures({ at: new Date().toISOString(), data: { mapsProfile: await captureOwnProfile(pewpDir) } }, pewpDir);
} finally { stopBridge(); }
