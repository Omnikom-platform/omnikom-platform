// proven-guard: a function that works and was marked proven (proven/PROVEN.json) is not changed or overwritten without the owner's word
// (owner 2026-12-12 17:08 via HEAD: "when we get something up and running, it gets injected directly into the code as something that was built
// and runs properly, and its functionality doesn't get changed or overwritten").
//   node tools/proven-guard.mjs [--base <ref>] [--root <dir>]        the CI step: exit 0 = ok, 1 = a proven thing changed (FAIL lines), 2 = usage
//        no --base: the base lib/ci-base.mjs finds (OMNIKOM_CI_BASE, then origin/master, then backup-gh/master); none found = FAIL (fail closed)
//   node tools/proven-guard.mjs --relock <id>                         after a PROVEN-CHANGE: the row takes the hashes of the code now, ownerCheck ""
//   node tools/proven-guard.mjs --sync [--date YYYY-MM-DD]           reads a [x] in proven/PROVEN.md into ownerCheck and rewrites PROVEN.md
//   node tools/proven-guard.mjs --land <sha> [--date YYYY-MM-DD]     moves proven/pending/ID.json rows into PROVEN.json with the hashes at <sha>
// A row: { id, words, files: [{ path, functions: [name] }], test, provenDate, commit, hashes: { "path#name": sha256 }, testHash, ownerCheck }.
// ownerCheck is "" until the owner's check mark is read from PROVEN.md (HEAD writes the [x] when the owner says "tick <id>").
// A proven body, its proof test, or a row of PROVEN.json changes only when a commit message of the range carries
//   PROVEN-CHANGE: <id> <owner> <YYYY-MM-DD>
// (omnikom land then checks that id and date against head-of-operations/proven-changes.tsv, which only HEAD writes). Every doubt fails closed.
// The code is tools/omnikom-cli/lib/proven.mjs (omnikom land imports it from there); this file is the command CI runs.
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVEN_JSON, PROVEN_MD, fileReader, parse, runGuard, landPending, relock, syncTicks, writeProven } from './omnikom-cli/lib/proven.mjs';
import { changedSinceBase } from './omnikom-cli/lib/ci-base.mjs';

// ---------------------------------------------------------------------------------------------- the command
function main(argv) {
  const flag = n => { const i = argv.indexOf(n); return i < 0 ? undefined : argv[i + 1]; };
  const known = new Set(['--base', '--root', '--sync', '--land', '--date', '--relock']);
  for (const a of argv) if (a.startsWith('--') && !known.has(a)) { console.error('proven-guard: unknown argument ' + a); return 2; }
  const root = resolve(flag('--root') || process.cwd());
  const date = flag('--date') || new Date().toISOString().slice(0, 10);
  try {
    if (argv.includes('--land')) {
      const sha = flag('--land');
      if (!/^[0-9a-f]{40,64}$/.test(String(sha))) { console.error('proven-guard: --land wants a full commit sha'); return 2; }
      const r = landPending(root, sha, date);
      console.log('proven-guard: added ' + (r.added.join(', ') || 'none') + '; ticked ' + (r.ticked.join(', ') || 'none'));
      return 0;
    }
    if (argv.includes('--relock')) {
      const id = flag('--relock');
      if (!id || id.startsWith('--')) { console.error('proven-guard: --relock wants a row id'); return 2; }
      const r = relock(root, id);
      console.log('proven-guard: ' + id + ' relocked to the code now' + (r.wasChecked ? '; the owner\'s check of ' + r.wasChecked + ' is cleared until he ticks it again' : '') + '; commit ' + PROVEN_JSON + ' and ' + PROVEN_MD + ' in the range of the PROVEN-CHANGE');
      return 0;
    }
    if (argv.includes('--sync')) {
      const read = fileReader(root);
      const doc = parse(read(PROVEN_JSON) || '{"version":1,"rows":[]}', PROVEN_JSON);
      const next = syncTicks(doc, read(PROVEN_MD) || '', date);
      writeProven(root, next);
      console.log('proven-guard: PROVEN.md read, ' + next.rows.filter(r => r.ownerCheck).length + ' row(s) checked by the owner');
      return 0;
    }
    let base = flag('--base');
    if (base === undefined) {
      const cb = changedSinceBase({ repo: root, env: process.env });
      if (!cb.ok) { console.log('FAIL proven-guard: ' + String(cb.reason).replace(/, fail safe$/, '') + ': no range to check, so it fails closed'); return 1; }
      base = cb.base;
    }
    const r = runGuard(root, base);
    for (const l of r.lines) console.log(l);
    for (const f of r.fails) console.log(f);
    if (r.fails.length) { console.log('proven-guard: ' + r.fails.length + ' problem(s)'); return 1; }
    console.log('proven-guard: ok');
    return 0;
  } catch (e) { console.log('FAIL ' + e.message); return 1; }
}
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(main(process.argv.slice(2)));
