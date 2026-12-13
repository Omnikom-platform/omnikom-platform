// Builds this client's site from this folder alone: node build.mjs --out <dir> [--meta <dir>] [--launch] [--internal] [--launch-date YYYY-MM-DD]
// It points the kit at ./pack, ignores any SIGNAL_* variable of the machine, and dates the legal pages with the date of generator.json unless --launch-date is given,
// so the same generator builds the same bytes on any day. The kit itself is not edited: this file only sets the inputs and runs it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
for (const k of Object.keys(process.env)) if (k.startsWith('SIGNAL_') && k !== 'SIGNAL_FFMPEG') delete process.env[k];   // SIGNAL_FFMPEG names a program, not a file of ours
process.env.SIGNAL_PACK_DIR = path.join(HERE, 'pack');
const stamp = JSON.parse(fs.readFileSync(path.join(HERE, 'generator.json'), 'utf8'));
const kit = path.join(HERE, 'factory', 'kits', stamp.kit);
const at = process.argv.indexOf('--pack'); if (at >= 0) process.argv.splice(at, 2);   // the pack is ./pack, always
if (!process.argv.includes('--launch-date')) process.argv.push('--launch-date', stamp.date);
await import(pathToFileURL(path.join(kit, 'build.mjs')).href);
