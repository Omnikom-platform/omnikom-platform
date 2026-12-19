// R5 proof "same as source": the kit + the pack build a site that is the baseline, file for file and byte for byte.
// CINEMA_PACK = the pack folder; CINEMA_BASELINE = a folder the SOURCE generator built (default view); CINEMA_BASELINE_LAUNCH = the same for the
// launch view (SITE_LAUNCH=1 SITE_INDEX=1 SITE_ORIGIN=https://<launch.json host>). CINEMA_TEST_WORK = where the test builds (default: the temp folder).
// Without CINEMA_PACK and CINEMA_BASELINE every test here is SKIPPED, never passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = process.env.CINEMA_PACK, BASE = process.env.CINEMA_BASELINE, BASE_LAUNCH = process.env.CINEMA_BASELINE_LAUNCH;
const SKIP = PACK && BASE ? false : 'SKIPPED: set CINEMA_PACK and CINEMA_BASELINE (a folder the source generator built) to run the proof';

// the media link of the output is compared as a link target (resolved), never walked
export function listTree(root) {
  const out = new Map();
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name, p = path.join(root, r), st = fs.lstatSync(p);
      if (st.isSymbolicLink() || (e.isDirectory() && fs.realpathSync(p).toLowerCase() !== path.resolve(p).toLowerCase())) out.set(r, { link: fs.realpathSync(p).toLowerCase().replace(/^\\\\\?\\/, '') });
      else if (e.isDirectory()) walk(r);
      else out.set(r, { size: st.size });
    }
  };
  walk('');
  return out;
}
export function compare(a, b) {
  const A = listTree(a), B = listTree(b), diff = [];
  for (const k of [...new Set([...A.keys(), ...B.keys()])].sort()) {
    const x = A.get(k), y = B.get(k);
    if (!x || !y) { diff.push((x ? 'only in baseline: ' : 'only in kit build: ') + k); continue; }
    if (x.link || y.link) { if (x.link !== y.link) diff.push('link differs: ' + k + ' ' + x.link + ' | ' + y.link); continue; }
    if (x.size !== y.size) { diff.push('size differs: ' + k + ' ' + x.size + ' vs ' + y.size); continue; }
    if (!fs.readFileSync(path.join(a, k)).equals(fs.readFileSync(path.join(b, k)))) diff.push('bytes differ: ' + k);
  }
  return { files: A.size, diff };
}
function buildKit(tag, env) {
  const work = process.env.CINEMA_TEST_WORK || fs.mkdtempSync(path.join(os.tmpdir(), 'cinema-same-'));
  const out = path.join(work, tag + '-' + Date.now());
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out], { env: { ...process.env, CINEMA_MEDIA_READONLY: '1', ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, 'the kit build exited ' + r.status + '\n' + String(r.stdout).slice(-1500) + String(r.stderr).slice(-1500));
  return out;
}
function same(out, base) {
  const r = compare(base, out);
  assert.ok(r.files > 100, 'the baseline holds only ' + r.files + ' files');
  assert.deepEqual(r.diff.slice(0, 25), [], r.diff.length + ' file(s) differ from the baseline (of ' + r.files + '); first: ' + r.diff.slice(0, 10).join(' | '));
}
test('kit + pack build the same site as the source (default view)', { skip: SKIP }, () => { same(buildKit('default', {}), BASE); });
test('kit + pack build the same site as the source (launch view)', { skip: SKIP || (BASE_LAUNCH ? false : 'SKIPPED: set CINEMA_BASELINE_LAUNCH') }, () => {
  const host = JSON.parse(fs.readFileSync(path.join(PACK, 'launch.json'), 'utf8')).host;
  same(buildKit('launch', { SITE_LAUNCH: '1', SITE_INDEX: '1', SITE_ORIGIN: 'https://' + host, SITE_LAUNCH_CONFIG: path.join(PACK, 'launch.json') }), BASE_LAUNCH);
});
