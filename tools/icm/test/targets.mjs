// Tests for tools/icm/test/mutate.mjs --targets (every mutant target text still found once; no mutation) and its unknown-flag exit.
//   node tools/icm/test/targets.mjs      exit 0 = every check passed. Lines start with "ok  " or "FAIL ".
// OMNIKOM_ICM_TOOLS points at a copy of tools/icm (a broken copy of mutate.mjs is run against these checks by hand).
// Every check that spawns mutate.mjs first reads its text: a mutate.mjs without the mode is never spawned (it would start the whole mutant run).
import { mkdtempSync, cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.OMNIKOM_ICM_TOOLS ? resolve(process.env.OMNIKOM_ICM_TOOLS) : resolve(HERE, '..');
const MUTATE = join(TOOLS, 'test', 'mutate.mjs');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log((ok ? 'ok  ' : 'FAIL') + ' ' + name + (ok || !detail ? '' : ': ' + String(detail).slice(0, 400))); };
const run = (script, args, ms) => { const t0 = Date.now(); const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: ms }); return { status: r.status, out: (r.stdout || '') + (r.stderr || ''), ms: Date.now() - t0 }; };
const text = readFileSync(MUTATE, 'utf8');
const hasTargets = text.includes('--targets');
const hasUnknown = text.includes('unknown flag');
const dirs = [];
try {
  // t1: a copy of tools/icm whose index.mjs lacks one target text: --targets exits 1 and names it in a MISSING line
  if (!hasTargets) check('t1 --targets names a stale target', false, 'no --targets mode in test/mutate.mjs (not spawned)');
  else {
    const d = mkdtempSync(join(tmpdir(), 'omnikom-icm-tgt-')); dirs.push(d);
    cpSync(TOOLS, d, { recursive: true });
    const p = join(d, 'index.mjs'), src = readFileSync(p, 'utf8'), find = 'o.path.length > best.path.length';
    if (src.split(find).length !== 2) check('t1 --targets names a stale target', false, 'fixture setup: target not found once in index.mjs');
    else {
      writeFileSync(p, src.split(find).join('o.path.length >= best.path.length'), 'utf8');
      const r = run(join(d, 'test', 'mutate.mjs'), ['--targets'], 20000);
      check('t1 --targets names a stale target', r.status === 1 && /^MISSING  the shortest prefix wins, not the longest/m.test(r.out), 'exit ' + r.status + ' ' + r.out.trim().split(/\r?\n/).slice(-2).join(' | '));
    }
  }
  // t2 and t3: the real tree
  if (!hasTargets) {
    check('t2 every target of the real tree is found once', false, 'no --targets mode in test/mutate.mjs (not spawned)');
    check('t3 --targets mutates nothing and ends fast', false, 'no --targets mode in test/mutate.mjs (not spawned)');
  } else {
    const r = run(MUTATE, ['--targets'], 10000);
    const missingLines = r.out.split(/\r?\n/).filter(l => l.startsWith('MISSING'));
    check('t2 every target of the real tree is found once', r.status === 0 && /\b0 target text missing\b/.test(r.out), 'exit ' + r.status + ' ' + (missingLines.join(' | ') || r.out.trim().split(/\r?\n/).pop()));
    check('t3 --targets mutates nothing and ends fast', r.status !== null && r.ms < 10000 && !/^(caught|SURVIVED) /m.test(r.out), 'exit ' + r.status + ', ' + r.ms + ' ms, ' + (r.out.match(/^(caught|SURVIVED) .*$/m) || [''])[0]);
  }
  // t4: an unknown flag is exit 2 and named, before any mutant
  if (!hasUnknown) check('t4 an unknown flag exits 2 and is named', false, 'no unknown-flag check in test/mutate.mjs (not spawned)');
  else {
    const r = run(MUTATE, ['--no-such-flag'], 10000);
    check('t4 an unknown flag exits 2 and is named', r.status === 2 && /unknown flag --no-such-flag/.test(r.out) && !/^(caught|SURVIVED|MISSING) /m.test(r.out), 'exit ' + r.status + ' ' + r.out.trim().split(/\r?\n/).slice(-2).join(' | '));
  }
} finally {
  for (const x of dirs) rmSync(x, { recursive: true, force: true });
}
console.log('\nicm target tests: ' + (total - failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
