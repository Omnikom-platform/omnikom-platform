// helper of the build tests: a copy of the pack (without .deps, read from the original through --deps) whose pack.json is changed by a patch
// function, and a build of the kit over that copy. Builds write only inside CINEMA_TEST_WORK (default: the temp folder).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PACK = process.env.CINEMA_PACK;
export const WORK = () => process.env.CINEMA_TEST_WORK || fs.mkdtempSync(path.join(os.tmpdir(), 'cinema-test-'));
export const readPackJson = () => JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8'));
let n = 0;
// copy the pack once per test file; patch(json) changes pack.json in the copy (the copy's other files are the pack's)
export function packCopy(patch, tag = 'pack') {
  const dst = path.join(WORK(), tag + '-' + Date.now() + '-' + (++n));
  fs.cpSync(PACK, dst, { recursive: true, filter: (p) => path.basename(p) !== '.deps' });
  const j = readPackJson(); patch(j);
  fs.writeFileSync(path.join(dst, 'pack.json'), JSON.stringify(j, null, 1));
  return dst;
}
export function buildKit(pack, tag, env = {}) {
  const out = path.join(WORK(), tag + '-' + Date.now() + '-' + (++n));
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', pack, '--out', out, '--deps', path.join(PACK, '.deps')], { env: { ...process.env, CINEMA_MEDIA_READONLY: '1', ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { out, status: r.status, log: String(r.stdout) + String(r.stderr) };
}
export const LAUNCH_ENV = () => ({ SITE_LAUNCH: '1', SITE_INDEX: '1', SITE_ORIGIN: 'https://' + JSON.parse(fs.readFileSync(path.join(PACK, 'launch.json'), 'utf8')).host, SITE_LAUNCH_CONFIG: path.join(PACK, 'launch.json') });
export function walkFiles(root, rel = '', out = []) {
  for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name, p = path.join(root, r);
    if (fs.lstatSync(p).isSymbolicLink() || (e.isDirectory() && fs.realpathSync(p).toLowerCase() !== path.resolve(p).toLowerCase())) continue;   // the media link is never walked
    if (e.isDirectory()) walkFiles(root, r, out); else out.push(r);
  }
  return out;
}
export const TEXTFILE = /\.(html|xml|txt|json|js|css|md)$|^_redirects$|^_headers$/;
export const readAll = (root) => walkFiles(root).filter((f) => TEXTFILE.test(f) || /(^|\/)(_redirects|_headers)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
