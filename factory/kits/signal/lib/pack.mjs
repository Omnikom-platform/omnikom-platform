// The one loader of a client pack. A pack is a folder with pack.json (every client value), the content (rows.json, contract.json),
// the plan, the facts, the measured sizes and the client's own assets. The kit holds no client word: templates carry @@dotted.key@@
// (a value of pack.json) and @@file:name@@ (a file of the pack's fragments/ folder); code reads P directly.
import fs from 'node:fs';
import path from 'node:path';

const i = process.argv.indexOf('--pack');
const DIR = process.env.SIGNAL_PACK_DIR || (i >= 0 ? process.argv[i + 1] : null);
if (!DIR) { console.error('usage: node build.mjs --pack <dir> --out <dir> [--meta <dir>] [--launch] [--internal] [--css-full] [--launch-date <date>]'); process.exit(2); }
export const DIR_ABS = path.resolve(DIR);
export const at = (rel) => path.join(DIR_ABS, rel);
export const P = JSON.parse(fs.readFileSync(at('pack.json'), 'utf8'));

const pick = (key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), P);
export function fill(text) {
  return text
    .replace(/@@file:([\w.-]+)@@/g, (m, f) => fs.readFileSync(at(path.join('fragments', f)), 'utf8'))
    .replace(/@@([\w.]+)@@/g, (m, k) => { const v = pick(k); if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`pack.json has no value for ${k}`); return String(v); })
    .replace(/__PK_(\w+)__/g, (m, k) => { const v = pick(k); if (typeof v !== 'string') throw new Error(`pack.json has no value for ${k}`); return v; });
}
export const read = (file) => fill(fs.readFileSync(file, 'utf8'));
// fs with every text read filled: the freshness hash of the markup is taken over the filled text, as it was over the source's own text
export const fillFs = (real) => ({ ...real, readFileSync: (f, enc) => (enc ? fill(real.readFileSync(f, enc)) : real.readFileSync(f)) });
