// The site backup's exclude guard: which hosts have pages that are never captured, and which paths.
// It holds no host and no path: both come from the owner's own secret (docs/product/4-backend.md "Secrets"):
//   env SITE_BACKUP_GUARD, else the git-ignored file .secrets/site-backup-guard.txt of the main checkout
//   (env SITE_BACKUP_GUARD_FILE names another file: used by the tests).
// Format: one "<host regex>|<exclude path regex>" per line (split at the first "|" outside parentheses). In the env value ";" also ends a line.
// This module imports no browser package, so backup.mjs can refuse before anything else loads.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const BLOCKED_LINE = 'BLOCKED: site-backup guard missing | unblocks: .secrets/site-backup-guard.txt or env SITE_BACKUP_GUARD';

// index of the first "|" outside parentheses and brackets (a host regex may hold its own "(a|b)"), else -1
function splitAt(row) {
  let depth = 0, cls = false;
  for (let k = 0; k < row.length; k++) {
    const c = row[k];
    if (c === '\\') { k++; continue; }
    if (cls) { if (c === ']') cls = false; continue; }
    if (c === '[') cls = true; else if (c === '(') depth++; else if (c === ')') depth--; else if (c === '|' && depth === 0) return k;
  }
  return -1;
}

// text -> [{ host: RegExp, exclude: string }], or null when there is no usable entry (empty, no "|", a regex that does not compile)
export function parseGuard(text, sep = /\r?\n/) {
  const rows = String(text ?? '').split(sep).map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return null;
  const out = [];
  for (const row of rows) {
    const i = splitAt(row);
    if (i < 1 || i === row.length - 1) return null;
    try { out.push({ host: new RegExp(row.slice(0, i), 'i'), exclude: row.slice(i + 1) }); new RegExp(row.slice(i + 1)); } catch { return null; }
  }
  return out;
}

// the main checkout's .secrets folder (a worktree finds it through git's common dir); null when git does not answer
function secretsDir() {
  const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', timeout: 15000, cwd: path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')) });
  if (r.status !== 0 || !r.stdout.trim()) return null;
  return path.join(path.dirname(r.stdout.trim()), '.secrets');
}

export function loadGuard(env = process.env) {
  if (String(env.SITE_BACKUP_GUARD ?? '').trim()) return parseGuard(env.SITE_BACKUP_GUARD, /;|\r?\n/);
  let file = env.SITE_BACKUP_GUARD_FILE;
  if (!file) { const d = secretsDir(); file = d && path.join(d, 'site-backup-guard.txt'); }
  if (!file || !fs.existsSync(file)) return null;
  return parseGuard(fs.readFileSync(file, 'utf8'));
}

// the exclude path regex (a string) of the first entry whose host regex matches this hostname, else null
export function excludeFor(entries, hostname) {
  const hit = (entries || []).find((e) => e.host.test(hostname));
  return hit ? hit.exclude : null;
}
