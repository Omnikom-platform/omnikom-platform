// kit archive-drafts --list <file> --to <dir> --drafts <dir>: moves each entry of the HEAD-signed list from the drafts folder to <dir> (rename, never delete),
// keeping its relative path, writes <dir>/ARCHIVED.txt and counts again. Refused with exit 2: p4/order.tsv, p5/HAND-OVER.md, anything in or above them,
// anything under hive, any path leaving the drafts folder. A missing entry or an unequal count is exit 1 (before any move for a missing entry). Different volumes for the drafts and the archive folder: BLOCKED, exit 3, before any move (no copy-then-delete).
import { readFileSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname, parse } from 'node:path';
import { scriptMain, Usage, Failed, Blocked, parseFlags } from './lib/kit-errors.mjs';
import { listEntries } from './icm-clutter.mjs';

const PROTECTED = ['p4/order.tsv', 'p5/HAND-OVER.md'];

export function refusal(entry) {
  const parts = entry.split('/').filter(p => p && p !== '.');
  if (parts.includes('..') || /^[A-Za-z]:/.test(entry) || entry.startsWith('/')) return 'path leaves the drafts folder';
  const e = parts.join('/').toLowerCase();
  if (e === 'hive' || e.startsWith('hive/')) return 'drafts/hive is never archived';
  for (const p of PROTECTED) { const q = p.toLowerCase(); if (e === q || e.startsWith(q + '/') || q.startsWith(e + '/')) return 'protected path ' + p; }
  return null;
}

// the volume of a path (its nearest existing folder): the drive root and the device id
export function volumeOf(p) {
  let q = resolve(p);
  while (!existsSync(q) && dirname(q) !== q) q = dirname(q);
  return parse(q).root.toLowerCase() + '#' + statSync(q).dev;
}

// KIT2-MIG1 (HEAD 2026-12-22 10:24): a landed migration is never moved or edited by a tool. True when the path is supabase/migrations, is inside it, or holds it.
export function touchesMigrations(p) {
  const s = resolve(p);
  return /[\\/]supabase[\\/]migrations([\\/]|$)/i.test(s) || existsSync(join(s, 'supabase', 'migrations')) || (/[\\/]supabase$/i.test(s) && existsSync(join(s, 'migrations')));
}

// rename only: a cross-volume move would be copy-then-delete, and nothing is ever deleted
function move(src, dst, rename) {
  mkdirSync(dirname(dst), { recursive: true });
  try { rename(src, dst); }
  catch (e) { if (e.code === 'EXDEV') throw new Blocked('archive-drafts: the rename crossed a volume (' + src + ')', 'put the archive folder on the same volume as the drafts folder'); throw e; }
}

// deps: { volumeOf, rename } are test seams (injected, never an environment switch)
export async function runArchiveDrafts(argv, env = process.env, say = l => process.stdout.write(l + '\n'), deps = {}) {
  const vol = deps.volumeOf || volumeOf, rename = deps.rename || renameSync;
  const f = parseFlags(argv, ['list', 'to', 'drafts'], []);
  if (!f.list || !f.to || !f.drafts) throw new Usage('archive-drafts --list <file> --to <dir> --drafts <dir>');
  const D = resolve(f.drafts), T = resolve(f.to);
  const entries = [...new Set(listEntries(readFileSync(f.list, 'utf8')).map(e => e.split('/').filter(p => p && p !== '.').join('/')))];
  if (entries.length === 0) throw new Usage('the list holds no entry');
  for (const e of entries) { const why = refusal(e); if (why) throw new Usage('refused ' + e + ': ' + why); }
  for (const e of entries) if (touchesMigrations(join(D, e)) || touchesMigrations(join(T, e))) throw new Usage('refused ' + e + ': supabase/migrations is never moved or written (a landed migration is never changed)');
  const missing = entries.filter(e => !existsSync(join(D, e)));
  if (missing.length) throw new Failed('not under the drafts folder: ' + missing.join(', '));
  const taken = entries.filter(e => existsSync(join(T, e)));
  if (taken.length) throw new Failed('already in the archive: ' + taken.join(', '));
  if (vol(D) !== vol(T)) throw new Blocked('archive-drafts: the drafts folder and the archive folder are on different volumes (nothing moved)', 'put the archive folder on the same volume as the drafts folder');
  for (const e of entries) move(join(D, e), join(T, e), rename);
  const done = entries.filter(e => !existsSync(join(D, e)) && existsSync(join(T, e)));
  writeFileSync(join(T, 'ARCHIVED.txt'), 'archived ' + done.length + ' of ' + entries.length + ' entries from ' + D + '\n' + done.join('\n') + '\n', { flag: 'a' });
  say('moved ' + done.length + ' of ' + entries.length);
  if (done.length !== entries.length) throw new Failed('count unequal: moved ' + done.length + ' of ' + entries.length);
  return 0;
}
await scriptMain(import.meta.url, 'archive-drafts', runArchiveDrafts);
