// The tracked lockfiles of a repository, found by name in git ls-files, never from a list of folders (LOCK-AGE, HEAD 2026-12-22):
// tools/test/dep-scan.mjs (known vulnerabilities), tools/test/lock-age.mjs (versions younger than 7 days) and lib/select.mjs (when the age check runs) share it.
import { spawnSync } from 'node:child_process';

export const isLockfile = p => /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|deno\.lock|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/.test(p);

export function findLockfiles(root) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (r.status !== 0) return { ok: false, reason: `git ls-files failed in ${root}: ${String(r.error?.message || r.stderr).split('\n')[0].slice(0, 100)}` };
  return { ok: true, files: r.stdout.split('\0').filter(isLockfile) };
}
