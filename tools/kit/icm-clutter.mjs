// kit icm-clutter [--root <repo>] [--list <archive-list.txt>] [--drafts <dir>]: prints "work-folders <n>" (work/NN-* folders still under work/) and "drafts <n>"
// (entries of the signed list still under the drafts folder). Exit 1 while either is above 0, 0 when both are 0, 2 on a wrong command line.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scriptMain, Usage, parseFlags } from './lib/kit-errors.mjs';

// the entries of a list file: one relative path per line, blank lines and # lines skipped, backslashes as slashes
export function listEntries(text) {
  return String(text).split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.replace(/\\/g, '/'));
}

export function workFolders(root) {
  const dir = join(root, 'work');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(n => /^\d\d-/.test(n) && statSync(join(dir, n)).isDirectory());
}

export function draftsLeft(entries, draftsDir) {
  return entries.filter(e => existsSync(join(draftsDir, e)));
}

export async function runIcmClutter(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const f = parseFlags(argv, ['root', 'list', 'drafts'], []);
  const root = resolve(f.root || process.cwd());
  const wf = workFolders(root);
  let dr = [];
  if (f.list) {
    if (!f.drafts) throw new Usage('icm-clutter --list needs --drafts <dir>');
    dr = draftsLeft(listEntries(readFileSync(f.list, 'utf8')), resolve(f.drafts));
  }
  say('work-folders ' + wf.length);
  say('drafts ' + dr.length);
  return wf.length > 0 || dr.length > 0 ? 1 : 0;
}
await scriptMain(import.meta.url, 'icm-clutter', runIcmClutter);
