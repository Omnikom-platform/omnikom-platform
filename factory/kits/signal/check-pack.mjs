// node check-pack.mjs --pack <dir>: can this pack build?
// Exit 0 and one line when it can. Exit 1 and one line per fault (the file, the key, what is wrong) when it cannot. Exit 2: usage.
// The build runs the same check first (lib/precheck.mjs). What the check models and what it does not: PACK.md.
import { checkPack, faultLine } from './lib/pack-check.mjs';

const i = process.argv.indexOf('--pack');
const dir = i >= 0 ? process.argv[i + 1] : null;
if (!dir) { console.error('usage: node check-pack.mjs --pack <dir> [--css-full]'); process.exit(2); }
const faults = checkPack(dir, { cssFull: process.argv.includes('--css-full') });
if (!faults.length) { console.log('check-pack: OK ' + dir + ': the pack can build'); process.exit(0); }
for (const x of faults) console.log('check-pack: ' + faultLine(x));
process.exit(1);
