// Mutants of the walls of tools/staff-tool: each one breaks one line in a COPY of the tool (in the temp folder, never on disk in the
// repository), runs the wall that covers that line, and requires the test to go RED for the right reason (the first FAIL line must match
// 'expect'). A mutant that stays green means the check measures nothing; a mutant whose target text does not occur exactly once is BROKEN
// (the patch would apply nothing, or the wrong thing). The copy sits in <temp>/tools/staff-tool with the folders skills and clients linked
// beside it, so the tool finds the repository the way it does in a checkout: with no config file, <tool folder>/../..
//   node tools/staff-tool/test/mutate.mjs [name substring]
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, '..');
const REPO = join(TOOL, '..', '..');
const FILTER = process.argv[2] || '';
const COPIED = ['serve.mjs', 'ops.mjs', 'real.mjs', 'app.js', 'app.css', 'index.html', 'config.example.json', 'README.md'];

// [name, wall, expect, file, [[find, replace], ...]]
const MUTANTS = [
  ['the config read throws again when the file is missing', 1, /^FAIL wall 1:/, 'ops.mjs',
    [['if (e.code === "ENOENT") return {}; throw e;', 'throw e;']]],
  ['the loopback test is removed', 2, /^FAIL wall 2:/, 'serve.mjs',
    [['if (!LOOPBACK.test(req.headers.host || "")) { res.writeHead(403); return res.end("Loopback only"); }', '']]],
  ['the Origin test is removed', 3, /^FAIL wall 3: POST/, 'serve.mjs',
    [['if (!ORIGIN.test(req.headers.origin || "")) return json(res, 403, { error: "This action must come from the tool\'s own page." });', '']]],
  ['the token compare is always true', 4, /^FAIL wall 4: POST \/api\/do with the right Origin and a wrong token/, 'serve.mjs',
    [['if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return json(res, 403,', 'if (false) return json(res, 403,']]],
  ['the refused answer returns 200', 5, /^FAIL wall 5: POST/, 'serve.mjs',
    [['return json(res, out.refused ? 409 : 200, out.refused', 'return json(res, 200, out.refused']]],
  ['PRIVATE is emptied', 6, /^FAIL wall 6: GET \/(config\.example\.json|README\.md)/, 'serve.mjs',
    [['const PRIVATE = ', 'const PRIVATE = /(?!)/; const PRIVATE_WAS = ']]],
  ['the 405 line is removed', 7, /^FAIL wall 7:/, 'serve.mjs',
    [['if (req.method !== "GET") { res.writeHead(405, { allow: "GET" }); return res.end("GET only"); }', '']]],
  ['the SECRET replace is removed from clean()', 8, /^FAIL wall 8: clean\(\) withholds/, 'ops.mjs',
    [['.replace(SECRET, "[withheld]")', '']]],
  ['the delete is removed from childEnv()', 9, /^FAIL wall 9:/, 'ops.mjs',
    [['if (/^OMNIKOM_RUN_ID$|DB_URL|DATABASE_URL/i.test(k)) delete e[k];', '']]],
  ['one pair [CLI, "seo", "take" is added', 10, /^FAIL wall 10: every engine command pair/, 'ops.mjs',
    [['class Refused extends Error {}', 'class Refused extends Error {}\nconst MUTANT_PAIR = [CLI, "seo", "take"];']]],
  ['the server listens on 0.0.0.0', 11, /^FAIL wall 11: serve\.mjs has one listen call/, 'serve.mjs',
    [['server.listen(PORT, "127.0.0.1"', 'server.listen(PORT, "0.0.0.0"']]],
];

const work = mkdtempSync(join(os.tmpdir(), 'staff-tool-mut-'));
const links = [];
let caught = 0, escaped = 0, broken = 0;
const notCaught = [];   // one line per mutant that was not caught, repeated at the end (the gate shows only the last lines of this output)
const bad = (kind, name, text) => { console.log(kind + ' ' + name + text); notCaught.push(kind + ' ' + name); };
const runTests = (extraEnv, ms) => spawnSync(process.execPath, [join(HERE, 'run.mjs')], { env: { ...process.env, ...extraEnv }, encoding: 'utf8', timeout: ms, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
try {
  // The unmutated tool must pass every wall first: a mutant measured against a red baseline proves nothing.
  const env0 = { ...process.env }; delete env0.STAFF_TOOL_SUT; delete env0.STAFF_TOOL_ONLY;
  const base = spawnSync(process.execPath, [join(HERE, 'run.mjs')], { env: env0, encoding: 'utf8', timeout: 10 * 60 * 1000, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  if (base.status !== 0) {
    console.log(((base.stdout || '') + (base.stderr || '')).trim().split(/\r?\n/).filter(l => /^FAIL |^staff-tool tests:/.test(l)).join('\n'));
    console.log('FAILED: the unmutated tool does not pass; nothing to measure');
    process.exitCode = 1;
  } else {
    console.log('baseline: the unmutated tool passes every wall');
    MUTANTS.forEach(([name, wall, expect, file, edits], i) => {
      if (FILTER && !name.includes(FILTER)) return;
      let text = readFileSync(join(TOOL, file), 'utf8');
      const before = text;
      for (const [find, replace] of edits) {
        const hits = text.split(find).length - 1;
        if (hits !== 1) { broken++; bad('BROKEN ', name, ': the target text occurs ' + hits + ' times in ' + file + ' (needs exactly 1): ' + find.slice(0, 70)); return; }
        text = text.split(find).join(replace);
      }
      if (text === before) { broken++; bad('BROKEN ', name, ': the patch changed nothing'); return; }
      const root = join(work, 'm' + i), dir = join(root, 'tools', 'staff-tool');
      mkdirSync(dir, { recursive: true });
      for (const f of COPIED) if (existsSync(join(TOOL, f))) copyFileSync(join(TOOL, f), join(dir, f));
      writeFileSync(join(dir, file), text);
      for (const d of ['skills', 'clients']) { symlinkSync(join(REPO, d), join(root, d), 'junction'); links.push(join(root, d)); }
      const r = runTests({ STAFF_TOOL_SUT: dir, STAFF_TOOL_ONLY: String(wall) }, 10 * 60 * 1000);
      const out = (r.stdout || '') + (r.stderr || '');
      const fails = out.split(/\r?\n/).filter(l => /^FAIL /.test(l));
      if (r.status === 0) { escaped++; bad('ESCAPED', name, ' (wall ' + wall + ' stayed green)'); }
      else if (!fails.length) { broken++; bad('UNCLEAR', name, ': exit ' + r.status + ', no FAIL line: ' + out.trim().split(/\r?\n/).slice(-4).join(' / ').slice(0, 400)); }
      else if (!expect.test(fails[0])) { broken++; bad('WRONG REASON', name, ': first FAIL is "' + fails[0].slice(0, 200) + '" (wanted ' + expect + ')'); }
      else { caught++; console.log('caught  ' + name + '\n          by: ' + fails[0].slice(0, 170) + (fails.length > 1 ? ' (+' + (fails.length - 1) + ' more)' : '')); }
    });
  }
} finally {
  for (const l of links) { try { rmSync(l, { recursive: true, force: true }); } catch { /* gone */ } }   // the link only, never what it points to
  rmSync(work, { recursive: true, force: true });
}
for (const l of notCaught) console.log('NOT CAUGHT ' + l);
console.log('mutants: ' + caught + ' caught, ' + escaped + ' escaped, ' + broken + ' broken, wrong or unclear' + (notCaught.length ? ' [' + notCaught.join('; ') + ']' : ''));
process.exit(process.exitCode || escaped || broken || caught !== MUTANTS.filter(m => !FILTER || m[0].includes(FILTER)).length ? 1 : 0);
