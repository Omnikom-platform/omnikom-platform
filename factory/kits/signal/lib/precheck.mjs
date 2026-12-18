// Imported first by build.mjs: the build runs the pack checker before it reads anything, and stops with its lines.
// Silent when the pack passes. With no --pack it does nothing (lib/pack.mjs prints the usage).
import path from 'node:path';
import { checkPack, faultLine } from './pack-check.mjs';

const i = process.argv.indexOf('--pack');
const dir = process.env.SIGNAL_PACK_DIR || (i >= 0 ? process.argv[i + 1] : null);
if (dir) {
  const faults = checkPack(path.resolve(dir), { cssFull: process.argv.includes('--css-full') });
  if (faults.length) {
    for (const x of faults) console.error('check-pack: ' + faultLine(x));
    console.error('BUILD STOPPED: the pack does not pass check-pack (' + faults.length + ' fault' + (faults.length === 1 ? '' : 's') + ')');
    process.exit(1);
  }
}
