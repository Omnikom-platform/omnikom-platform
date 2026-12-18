// The one loader of a client pack. A pack is a folder with pack.json (every client value), the content (rows.json, contract.json),
// the plan, the facts, the measured sizes and the client's own assets. The kit holds no client word: templates carry @@dotted.key@@
// (a value of pack.json) and @@file:name@@ (a file of the pack's fragments/ folder); code reads P directly.
import fs from 'node:fs';
import path from 'node:path';
import { makeFill } from './fill.mjs';

const i = process.argv.indexOf('--pack');
const DIR = process.env.SIGNAL_PACK_DIR || (i >= 0 ? process.argv[i + 1] : null);
if (!DIR) { console.error('usage: node build.mjs --pack <dir> --out <dir> [--meta <dir>] [--launch] [--internal] [--css-full] [--launch-date <date>]'); process.exit(2); }
export const DIR_ABS = path.resolve(DIR);
export const at = (rel) => path.join(DIR_ABS, rel);
export const P = JSON.parse(fs.readFileSync(at('pack.json'), 'utf8'));

const F = makeFill(DIR_ABS, P);
export const fill = F.fill, read = F.read, fillFs = F.fillFs;
