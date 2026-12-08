// Gate: no psql spawn in tools/ puts a database URL, a password or a -v value in argv (a process list shows argv). The connection goes by
// PG* environment variables (tools/omnikom-cli/lib/sql.mjs pgEnv), each value by PSQLVAR_<name> read with \getenv.
// It reads every spawn of psql (spawnSync('psql', spawn('psql', ctx.spawn('psql') in the tracked .mjs files of tools/, takes the argv array
// and refuses: an element that names a URL, password, key or secret variable, a template with a value in it, a URL, or a -v whose value is
// not ON_ERROR_STOP=1. ALLOW names the local-only spawns by file:line with a reason. Mutants run in this file on copies of real text.
//   node tools/test/test-psql-argv.mjs     exit 0 = every case passed.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SELF = 'tools/test/test-psql-argv.mjs';
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + String(detail).slice(0, 400)}`); };

// file:line of the spawn (line of the spawn call) -> why its argv may hold a connection or a value. Local throwaway databases only.
export const ALLOW = [
  { at: 'tools/omnikom-cli/test/take-db.mjs:28', reason: 'a local throwaway cluster started by the test itself (db.url is 127.0.0.1, a generated password); never a real database' },
  { at: 'tools/migration-lint/test/pg-facts.mjs:11', reason: 'a local throwaway cluster: argv is -h 127.0.0.1 -p <port> -U postgres (no password) plus the caller\'s own flags (args is a parameter, not a const array)' },
  { at: 'tools/omnikom-cli/test/harness.mjs:136', reason: 'a local throwaway cluster: argv is -h 127.0.0.1 -p <port> -U postgres (no password) plus the caller\'s own flags (args is a parameter, not a const array)' },
];

// a call whose first argument is 'psql' (spawnSync, spawn, ctx.spawn, a sh() wrapper, any callee): the argv that follows must be readable
const SPAWN = /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\(\s*'psql'\s*,\s*/g;
// the text of the array that starts at the "[" before index i, split at its top-level commas (strings and template literals kept whole)
function elements(text, i) {
  const out = []; let depth = 0, cur = '', q = null;
  for (let p = i; p < text.length; p++) {
    const ch = text[p];
    if (q) { cur += ch; if (ch === '\\') cur += text[++p]; else if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if (ch === '[' || ch === '(' || ch === '{') { depth++; if (depth > 1) cur += ch; continue; }
    if (ch === ']' || ch === ')' || ch === '}') { depth--; if (depth === 0) { if (cur.trim()) out.push(cur.trim()); return out; } cur += ch; continue; }
    if (ch === ',' && depth === 1) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  return out;
}
const bare = el => el.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''");   // the element without its plain string literals: what is left names variables
// the arrays a plain name is given in this file: "const|let|var name = [" (every one, so that a second definition cannot hide)
function arrayDefs(text, name) {
  const re = new RegExp('\\b(?:const|let|var)\\s+' + name.replace(/\$/g, '\\$') + '\\s*=\\s*\\[', 'g');
  return [...text.matchAll(re)].map(m => elements(text, m.index + m[0].length - 1));
}
const NAME = /^[A-Za-z_$][\w$]*$/;
// the faults of one argv (a list of elements); a spread or a named argv is resolved from its const line in the same file, or refused
function judge(els, text, why, depth = 0) {
  els.forEach((el, k) => {
    if (el.startsWith('...')) {
      const nm = el.slice(3).trim();
      if (!NAME.test(nm)) { why.push('a spread that is not a plain name: ' + el); return; }
      const defs = depth < 3 ? arrayDefs(text, nm) : [];
      if (!defs.length) why.push('a spread of ' + nm + ' that no const array in this file defines');
      else defs.forEach(d => judge(d, text, why, depth + 1));
      return;
    }
    if (el === "'-v'" && els[k + 1] !== "'ON_ERROR_STOP=1'") why.push('-v with a value: ' + (els[k + 1] || '?'));
    else if (/^'-v.+'$/.test(el) && el !== "'-v'") why.push('-v value joined: ' + el);
    if (/:\/\/|postgres(ql)?:/i.test(el)) why.push('a URL: ' + el);
    if (/\b\w*(url|pass|pw|secret|key|token)\w*\b/i.test(bare(el))) why.push('a connection or secret variable: ' + el);
    if (/^`.*\$\{/.test(el)) why.push('a value in a template: ' + el);
  });
}
// every spawn of psql in one file's text -> { at, why[] } for the ones that break the rule
export function scan(text, file) {
  const found = [];
  for (const m of text.matchAll(SPAWN)) {
    const end = m.index + m[0].length, why = [];
    if (text[end] === '[') judge(elements(text, end), text, why);
    else {
      const nm = (text.slice(end).match(/^([A-Za-z_$][\w$]*)\s*[,)]/) || [])[1], defs = nm ? arrayDefs(text, nm) : [];
      if (!defs.length) why.push('an argv that is not an array literal and no const array names it: ' + text.slice(end, end + 40).split('\n')[0]);
      else defs.forEach(d => judge(d, text, why));
    }
    if (why.length) found.push({ at: file + ':' + (text.slice(0, m.index).split('\n').length), why });
  }
  return found;
}
// an allow list entry needs file:line and a reason; returns the refusals
export function checkAllow(list) {
  const bad = [];
  for (const e of list) {
    if (!/^[^:\s]+:\d+$/.test(e.at || '')) bad.push('entry without file:line: ' + JSON.stringify(e));
    else if (typeof e.reason !== 'string' || e.reason.trim().length < 15) bad.push(e.at + ' has no reason');
  }
  return bad;
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('test-psql-argv.mjs')) {
  const ls = spawnSync('git', ['ls-files', '--', 'tools/*.mjs'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
  const files = String(ls.stdout).split('\n').map(s => s.trim()).filter(Boolean).filter(f => /\.mjs$/.test(f));
  check('git lists the .mjs files of tools/', ls.status === 0 && files.length > 100, ls.stderr);
  const all = [], spawns = [];
  for (const f of files) {
    if (f === SELF) continue;   // this file holds spawn text in its mutants
    const text = readFileSync(join(ROOT, f), 'utf8');
    for (const m of text.matchAll(SPAWN)) spawns.push(f);
    all.push(...scan(text, f));
  }
  check('the scan sees the psql spawns (at least 20)', spawns.length >= 20, spawns.length);
  check('the allow list is complete: every entry has file:line and a reason', checkAllow(ALLOW).length === 0, checkAllow(ALLOW).join('; '));
  const allowed = new Set(ALLOW.map(e => e.at));
  for (const v of all) if (!allowed.has(v.at)) check('psql argv is clean at ' + v.at, false, v.why.join(' | '));
  check('no psql spawn in tools/ passes a URL, password or -v value in argv', all.every(v => allowed.has(v.at)));
  for (const e of ALLOW) check('allow entry still matches a violation (not stale): ' + e.at, all.some(v => v.at === e.at));

  // mutants: each makes the gate red on a copy of real text
  const onboard = readFileSync(join(ROOT, 'tools/client-infra/onboard-live.mjs'), 'utf8');
  const first = "spawnSync('psql', ['-v', 'ON_ERROR_STOP=1'";
  const live = readFileSync(join(ROOT, 'tools/client-infra/live.mjs'), 'utf8'), lfirst = "const args = ['-v', 'ON_ERROR_STOP=1'";
  check('mutant target: onboard-live.mjs holds the spawn text once', onboard.split(first).length === 2);
  check('the real onboard-live.mjs is clean', scan(onboard, 'x').length === 0);
  check('mutant 1: dbUrl put back first in argv is caught', scan(onboard.replace(first, "spawnSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1'"), 'x').length === 1);
  check('mutant 1b: a -v value put back in argv is caught', scan(onboard.replace(first, "spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-v', 'k=1'"), 'x').length === 1);
  check('mutant 1c: a URL in a template is caught', scan(onboard.replace(first, "spawnSync('psql', [`${process.env.STAGING_DB_URL}`, '-v', 'ON_ERROR_STOP=1'"), 'x').length === 1);
  check('mutant 3 target: live.mjs holds its args line once', live.split(lfirst).length === 2);
  check('mutant 3: a URL in an argv held in a variable and spread is caught', scan(live.replace(lfirst, "const args = [dbUrl, '-v', 'ON_ERROR_STOP=1'"), 'x').length === 1);
  check('mutant 4: an argv that is not an array literal is caught', scan("spawnSync('psql', argv, {})", 'x').length === 1 && scan("run('psql', [dbUrl, '-X'])", 'x').length === 1);
  check('mutant 2: an allow entry with no reason is refused', checkAllow([{ at: 'a/b.mjs:1' }]).length === 1 && checkAllow([{ at: 'a/b.mjs:1', reason: '' }]).length === 1);
  check('mutant 2b: an allow entry with no line is refused', checkAllow([{ at: 'a/b.mjs', reason: 'a local throwaway cluster' }]).length === 1);
  console.log(`${failed ? 'FAIL' : 'PASS'} test-psql-argv: ${total - failed}/${total}`);
  process.exit(failed ? 1 : 0);
}
