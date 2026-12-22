// The one place the mutant runners of this folder (mutate.mjs, context-load / start-builder / start-all / remove-worktree .mutants.mjs)
// make their broken copy and read its verdict. Pattern of tools/omnikom-cli/test/mutate-run.mjs (makeCopy carries what the code reads from
// outside its own folder; classify keeps "the suite went red" apart from "the copy crashed") and tools/audit/test/mutate.mjs (exit not 0
// with no FAIL line is UNREAD, never SURVIVED).
//   makeCopy(TOOLS)   a temp root holding tools/departments (the copy to break) and what its tests import from beside it (CARRIED), so the
//                     path ../../omnikom-cli/lib/owntree.mjs of a test file resolves in the copy as it does in the repository
//   runRow(TOOLS, row) one broken copy, one child process: { kind: caught | survived | unread | missing, line }
//   MUTANT_TARGETS=1  counts each row's target text in the real file and starts no copy and no suite (test/run.mjs runs every list this way, so an edit that
//                     moves a target is red at the push, not in the nightly sweep: full run 50805559840)
//   finish(n, tally)  prints the summary line and returns the exit code: anything but "every row caught" is 1
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, cpSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { drop } from './mutant-drop.mjs';

// paths under tools/ that a file of tools/departments imports from outside the folder (test/start-builder.test.mjs and test/start-all.test.mjs: owntree.mjs)
export const CARRIED = ['omnikom-cli/lib/owntree.mjs'];

export function makeCopy(TOOLS, prefix = 'omnikom-dept-mut-') {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const dir = join(root, 'tools', 'departments');
  cpSync(TOOLS, dir, { recursive: true });
  const tools = resolve(TOOLS, '..');   // tools/: the folder that holds departments/ and what it imports from outside
  for (const f of CARRIED) {
    const to = join(root, 'tools', f);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(tools, f), to);
  }
  return { root, dir };
}

// exit not 0 with no FAIL line: the copy crashed or was killed before any check could judge it. That is neither a catch nor a survivor.
export function verdict(r, { expect } = {}) {
  const out = String(r.stdout || ''), err = String(r.stderr || '');
  const full = out.match(/^FAIL .*$/gm) || [];
  const red = full.map(l => l.slice(5, 70));   // what a row line shows; a row's expected check is matched against the whole FAIL line
  const last = String(err || out).trim().split(/\r?\n/).pop().slice(0, 100);
  if (r.status !== 0 && red.length === 0) return { kind: 'unread', red, last };
  const caught = r.status !== 0 && (expect ? full.some(l => l.includes(expect)) : true);
  return { kind: caught ? 'caught' : 'survived', red, last };
}

// row = { name, file, find, repl, suite, prefix, timeout, expect, repoRoot }; find / repl may be lists (a layered rule: every text once, all replaced)
export function runRow(TOOLS, row) {
  const { name, file, find, repl, suite, prefix, timeout = 240000, expect, repoRoot = resolve(TOOLS, '..', '..') } = row;
  if (process.env.MUTANT_TARGETS === '1') {
    const src = readFileSync(join(TOOLS, file), 'utf8');
    const n = [].concat(find).map(f => src.split(f).length - 1);
    return n.every(x => x === 1) ? { kind: 'target', line: `target   ${name}` } : { kind: 'missing', line: `MISSING  ${name} (target text found ${n.join('/')} times in ${file})` };
  }
  const { root, dir } = makeCopy(TOOLS, prefix);
  try {
    const p = join(dir, file);
    const t = readFileSync(p, 'utf8');
    const finds = [].concat(find), repls = [].concat(repl);
    const counts = finds.map(f => t.split(f).length - 1);
    if (counts.some(n => n !== 1)) return { kind: 'missing', line: `MISSING  ${name} (target text found ${counts.join('/')} times in ${file})` };
    writeFileSync(p, finds.reduce((acc, f, i) => acc.split(f).join(repls[i]), t), 'utf8');
    const r = spawnSync(process.execPath, [join(dir, suite)], { encoding: 'utf8', timeout, env: { ...process.env, OMNIKOM_DEPT_TOOLS: dir, OMNIKOM_REPO_ROOT: repoRoot } });
    const v = verdict(r, { expect });
    const nm = name.padEnd(60);
    if (v.kind === 'unread') return { kind: 'unread', line: `UNREAD   ${nm} (exit ${r.status}, no FAIL line; last: ${v.last})` };
    if (v.kind === 'caught') return { kind: 'caught', line: `caught   ${nm} (${v.red.length} red${expect ? `, incl. "${expect}"` : ': ' + v.red[0]})` };
    return { kind: 'survived', line: `SURVIVED ${nm} (exit ${r.status}, ${v.red.length} red${expect ? `, "${expect}" not among them` : ''})` };
  } finally { drop(root); }
}

// MUTANT_ONLY=<substring of a row name> runs just those rows; MUTANT_SHARD=i/N runs rows i, i+N, i+2N ... (1-based i): the table in N parts, each short enough for one heavy.mjs hold
export function pickRows(list, env = process.env) {
  const only = env.MUTANT_ONLY, sh = env.MUTANT_SHARD;
  let out = list.filter(m => !only || m[0].includes(only));
  if (sh) {
    const m = /^(\d+)\/(\d+)$/.exec(sh);
    if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) throw new Error('MUTANT_SHARD must be i/N with 1 <= i <= N, got ' + sh);
    out = out.filter((_, k) => k % Number(m[2]) === Number(m[1]) - 1);
  }
  return out;
}

export function finish(n, tally) {
  const t = { caught: 0, survived: 0, unread: 0, missing: 0, ...tally };
  if (process.env.MUTANT_TARGETS === '1') { console.log(`\n${t.target || 0} of ${n} target texts found once, ${t.missing} missing (no mutant run)`); return n > 0 && (t.target || 0) === n ? 0 : 1; }
  const ok = t.caught === n;   // a survivor, an UNREAD row and a missing text each leave one row uncaught
  console.log(`\n${t.caught} of ${n} caught (${n} mutants, ${t.caught} caught, ${t.survived} survived, ${t.unread} unread, ${t.missing} target text missing)`);
  return ok ? 0 : 1;
}
