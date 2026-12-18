// R5: kit + pack rebuild the same site as the source, byte for byte.
// Set SIGNAL_PACK (the pack folder), SIGNAL_BASELINE_CLIENT and SIGNAL_BASELINE_LAUNCH (the two baseline build folders made from the
// source with --launch-date 2026-12-13). Without them the test reports SKIPPED, never passed.
// SIGNAL_CONTRACTS_DIR is PROOF-ONLY: the baseline was built with the contracts export of before commit ba0e0938 (the allow-list for
// rich text); the repo's current validator refuses this pack's rows (I-RICHTEXT). Set it to that older export for this proof; a normal build never sets it.
// SIGNAL_WORK (optional) is the folder the two rebuilds go to (default: a signal-same-as-source folder in the system temp folder).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { SIGNAL_PACK: PACK, SIGNAL_BASELINE_CLIENT: BC, SIGNAL_BASELINE_LAUNCH: BL } = process.env;
const WORK = process.env.SIGNAL_WORK || path.join(os.tmpdir(), 'signal-same-as-source');
const skip = !(PACK && BC && BL) ? 'SKIPPED: set SIGNAL_PACK, SIGNAL_BASELINE_CLIENT and SIGNAL_BASELINE_LAUNCH' : false;

const listing = (dir) => { const out = []; (function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else out.push(path.relative(dir, p).split(path.sep).join('/')); } })(dir); return out.sort(); };

function same(baseline, built) {
  const a = listing(baseline), b = listing(built), A = new Set(a), B = new Set(b);
  const problems = [];
  for (const f of a) if (!B.has(f)) problems.push('missing from the rebuild: ' + f);
  for (const f of b) if (!A.has(f)) problems.push('extra in the rebuild: ' + f);
  for (const f of a) if (B.has(f) && !fs.readFileSync(path.join(baseline, f)).equals(fs.readFileSync(path.join(built, f)))) problems.push('bytes differ: ' + f);
  return { files: a.length, problems };
}

function build(view, extra) {
  const out = path.join(WORK, view);
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, '--launch-date', '2026-12-13', ...extra], { encoding: 'utf8', env: process.env, maxBuffer: 1 << 26, timeout: 600000 });
  assert.equal(r.status, 0, 'the kit build of the ' + view + ' view stopped:\n' + (r.stdout + r.stderr).slice(-1500));
  return out;
}

for (const [view, base, extra] of [['client', BC, []], ['launch', BL, ['--launch']]]) {
  test('the ' + view + ' view of kit + pack is the baseline, file for file, byte for byte', { skip }, () => {
    const built = build(view, extra);
    const { files, problems } = same(base, built);
    assert.ok(files > 100, 'the baseline holds ' + files + ' files');
    assert.deepEqual(problems, [], problems.length + ' difference(s) of ' + files + ' files:\n' + problems.slice(0, 30).join('\n'));
  });
}
