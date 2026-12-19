// node tools/stamp-measure.mjs --pack <dir>: writes the two freshness hashes (css, markup) of this kit and this pack into the pack's site-measure.json "inputs".
// Use it for a pack whose coverage ranges you accept as they are (the plain pack copies them from a measured pack). A pack whose pictures, text or
// styles changed enough to move the coverage needs a real measure (a Chromium run) instead: stamping does not measure anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeFill } from '../lib/fill.mjs';
import { measureInputs } from '../lib/measure-inputs.mjs';

const i = process.argv.indexOf('--pack');
if (i < 0 || !process.argv[i + 1]) { console.error('usage: node tools/stamp-measure.mjs --pack <dir>'); process.exit(2); }
const dir = path.resolve(process.argv[i + 1]);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
const file = path.join(dir, P.files.measure);
const M = JSON.parse(fs.readFileSync(file, 'utf8'));
const now = measureInputs(makeFill(dir, P), root);
const was = JSON.stringify(M.inputs);
M.inputs = now;
fs.writeFileSync(file, JSON.stringify(M));
console.log('stamp-measure: ' + P.files.measure + ' inputs ' + was + ' -> ' + JSON.stringify(now));
