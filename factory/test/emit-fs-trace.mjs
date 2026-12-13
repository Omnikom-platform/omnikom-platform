// Preload for the traced build of test/emit.test.mjs (node --import): records every path the build hands to fs (and every argument of a child process)
// into the file named by EMIT_FS_TRACE, one "call<TAB>absolute path" per line. The test then checks each path is inside the generator, --out or --meta.
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const LOG = process.env.EMIT_FS_TRACE, lines = [], rawAppend = fs.appendFileSync, rawMkdir = fs.mkdirSync;   // the originals: writing the log is not a build access
const toPath = (p) => (typeof p === 'string' ? p : p instanceof URL ? (p.protocol === 'file:' ? new URL(p).pathname.replace(/^\/([A-Za-z]:)/, '$1') : null) : Buffer.isBuffer(p) ? p.toString() : null);
const note = (call, p) => { const s = toPath(p); if (s && !s.startsWith('node:') && s !== '') lines.push(call + '\t' + path.resolve(s)); };
const ONE = ['readFileSync', 'readdirSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'realpathSync', 'accessSync', 'createReadStream', 'createWriteStream', 'writeFileSync', 'appendFileSync', 'mkdirSync', 'mkdtempSync', 'rmSync', 'unlinkSync', 'readlinkSync', 'opendirSync'];
const TWO = ['copyFileSync', 'cpSync', 'renameSync', 'symlinkSync'];
for (const n of ONE) { const f = fs[n]; if (typeof f === 'function') fs[n] = function (p, ...r) { note(n, p); return f.call(this, p, ...r); }; }
for (const n of TWO) { const f = fs[n]; if (typeof f === 'function') fs[n] = function (a, b, ...r) { note(n, a); note(n, b); return f.call(this, a, b, ...r); }; }
for (const n of ['execFileSync', 'spawnSync', 'execFile', 'spawn']) { const f = cp[n]; if (typeof f === 'function') cp[n] = function (cmd, args, ...r) { if (Array.isArray(args)) for (const x of args) if (/^[A-Za-z]:[\\/]|^\//.test(String(x))) note('child ' + path.basename(String(cmd)), String(x)); return f.call(this, cmd, args, ...r); }; }
syncBuiltinESMExports();
process.on('exit', () => { if (LOG) { rawMkdir(path.dirname(LOG), { recursive: true }); rawAppend(LOG, lines.join('\n') + '\n'); } });
