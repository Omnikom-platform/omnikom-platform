// B-GOV/B-CLEAN: capture is the antidetect collector, not a person in the owner's browser at 45 s pace.
// Every pipeline step driven by scripts/capture-collect.mjs must run HEADLESS, need no person, and carry NO
// human-pacing string (the collector self-paces with antidetect timing + swap-on-catch from the US exit at the
// client location). Pure read of pipeline.json: no network, no US tunnel. Mutant: put a "45 s apart" pace back
// on a collector step -> the pace===null assertion goes red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// CONTRACT_SKILL_ROOT: the mutant driver below points the DIRECTORIES-NO-BROWSER cases at a patched copy of the skill folder
const ROOT = process.env.CONTRACT_SKILL_ROOT ? path.resolve(process.env.CONTRACT_SKILL_ROOT) : path.join(here, '..');
// --mutants (ci-tests.json mutants words): watched-fail only; the plain run (--no-mutants or none) runs the cases
if (process.argv.includes('--mutants')) process.exit(await runMutants());
const pj = JSON.parse(fs.readFileSync(path.join(here, '..', 'pipeline.json'), 'utf8'));
const COLLECTOR = 'scripts/capture-collect.mjs';
const steps = pj.steps.filter((s) => s.script === COLLECTOR);
const HUMAN = /\b45 s\b|owner'?s (edge|browser)|one page at least|stop at the first robot check|45 s apart/i;

test('B-GOV: collector steps exist (not a vacuous pass)', () => {
  assert.ok(steps.length >= 3, 'expected >=3 capture-collect steps, got ' + steps.length + ': ' + steps.map((s) => s.id).join(','));
});

for (const s of steps) {
  test('B-GOV: collector step ' + s.id + ' is headless, person-free, no human-pacing', () => {
    assert.equal(s.needsBrowser, 'headless', s.id + '.needsBrowser must be headless (the collector, not the owner browser)');
    assert.equal(s.needsPerson, false, s.id + '.needsPerson must be false');
    assert.equal(s.needsAi, false, s.id + '.needsAi must be false');
    assert.equal(s.pace, null, s.id + '.pace must be null (the collector self-paces), got ' + JSON.stringify(s.pace));
    assert.ok(!HUMAN.test(JSON.stringify(s.pace)), s.id + '.pace carries a human-pacing remnant');
  });
}

// DIRECTORIES-NO-BROWSER (2026-12-08; stops-2.md row 42): capture-directories ran capture-collect.mjs --directories-only, which says
// "curl-only, no patchright", but collect-directories.mjs -> sources-extra.mjs -> read.mjs imported engine.mjs (patchright) and aim.mjs
// (ghost-cursor) at the top, so a collector folder with no `npm ci` failed with ERR_MODULE_NOT_FOUND before any work. These cases run the
// real entry in a child process with the four collector packages unresolvable (a resolve hook) and the curl call answered by a fixture
// (an execFile stand-in): no network, no browser, no key. Business and city are invented.
const DEPS = 'patchright|ghost-cursor|got-scraping|header-generator';
const HOOK = "export async function resolve(s, c, next) { if (/^(" + DEPS + ")(\\/|$)/.test(s)) { const e = new Error(\"Cannot find package '\" + s + \"' imported from \" + (c.parentURL || '')); e.code = 'ERR_MODULE_NOT_FOUND'; throw e; } return next(s, c); }";
const BLOCK = "import { register } from 'node:module';\nregister('data:text/javascript,' + encodeURIComponent(" + JSON.stringify(HOOK) + "));\n";
const CURL = [
  "import cp from 'node:child_process';",
  "import fs from 'node:fs';",
  "import { syncBuiltinESMExports } from 'node:module';",
  "import { promisify } from 'node:util';",
  "const fake = () => { throw new Error('execFile called without promisify'); };",
  "fake[promisify.custom] = async (file, args) => { fs.appendFileSync(process.env.FAKE_CURL_LOG, file + ' ' + args.join(' ') + '\\n'); return { stdout: fs.readFileSync(process.env.FAKE_BING_HTML, 'utf8'), stderr: '' }; };",
  "cp.execFile = fake; syncBuiltinESMExports();",
  "",
].join('\n');
const BING = '<ol><li class="b_algo"><h2><a href="https://www.yelp.com/biz/kestrel-hollow-plumbing-fakeville">Kestrel Hollow Plumbing - Fakeville, OR - Yelp</a></h2><p>Kestrel Hollow Plumbing, 12 Quill Road, Fakeville, OR 97000. (555) 010-0142</p></li>'
  + '<li class="b_algo"><h2><a href="https://www.example-trades.test/kestrel">Kestrel Hollow Plumbing in Fakeville</a></h2><p>Local plumbers</p></li></ol>';
const READ = [
  "const { readPage } = await import(process.env.READ_URL);",
  "try { await readPage({ url: 'about:blank', selector: 'body' }); console.log(JSON.stringify({ resolved: true })); }",
  "catch (e) { console.log(JSON.stringify({ message: String(e.message) })); }",
  "",
].join('\n');

const firstError = (out) => out.split('\n').find((l) => /^\w*Error/.test(l)) || out.slice(0, 200);

function noBrowserRun(args) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dir-no-browser-'));
  try {
    const put = (n, s) => { const p = path.join(d, n); fs.writeFileSync(p, s); return p; };
    const block = put('block.mjs', BLOCK), curl = put('curl.mjs', CURL), html = put('bing.html', BING), log = path.join(d, 'curl.log'), read = put('read-run.mjs', READ);
    const pewp = path.join(d, 'pewp'); fs.mkdirSync(pewp);
    const argv = args({ pewp, read });
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(block).href, '--import', pathToFileURL(curl).href, ...argv], {
      cwd: d, encoding: 'utf8', timeout: 60000, windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: '', FAKE_BING_HTML: html, FAKE_CURL_LOG: log, READ_URL: pathToFileURL(path.join(ROOT, 'collector', 'src', 'read.mjs')).href },
    });
    const file = path.join(pewp, 'captures', 'local', 'citations.json');
    return { status: r.status, out: String(r.stdout || '') + String(r.stderr || ''), curlCalls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : [], citations: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null };
  } finally { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); }
}

test('DIR-NO-BROWSER: collect-directories with no patchright installed ends BLOCKED naming npm ci, makes no curl call and writes no read through the fake', () => {
  const r = noBrowserRun(({ pewp }) => [path.join(ROOT, 'collector', 'src', 'collect-directories.mjs'), pewp, 'Kestrel Hollow Plumbing', 'Fakeville, OR', JSON.stringify(['yelp.com', 'bbb.org'])]);
  assert.ok(!/ERR_MODULE_NOT_FOUND/.test(r.out), 'the entry failed on a missing collector package: ' + firstError(r.out));
  assert.equal(r.status, 0, 'collect-directories exit ' + r.status + ': ' + r.out.slice(0, 300));
  assert.deepEqual(r.curlCalls, [], 'no curl fallback: the typed read is the only way (owner typed-search rule): ' + JSON.stringify(r.curlCalls));
  assert.ok(Array.isArray(r.citations), 'citations.json was not written');
  assert.equal(r.citations.length, 2, 'rows: ' + JSON.stringify(r.citations));
  for (const x of r.citations) {
    assert.equal(x.status, 'BLOCKED', x.directory + ' must be BLOCKED, not listed or not listed: ' + JSON.stringify(x));
    assert.ok(String(x.unblock).includes('npm ci in the collector folder'), x.directory + ' must name its unblock, npm ci in the collector folder: ' + JSON.stringify(x));
  }
});

test('DIR-NO-BROWSER: a read that needs the browser, with no browser library installed, ends BLOCKED for that read alone and names npm ci', () => {
  const r = noBrowserRun(({ read }) => [read]);
  const line = r.out.split('\n').find((l) => l.startsWith('{')) || '';
  assert.ok(line, 'readPage did not return: the module failed to load or the process died: ' + firstError(r.out));
  const msg = JSON.parse(line).message || '';
  assert.ok(/^BLOCKED/.test(msg), 'the error must start with BLOCKED: ' + msg);
  assert.ok(msg.includes('npm ci in the collector folder'), 'the error must name its unblock, npm ci in the collector folder: ' + msg);
  assert.ok(!/ERR_MODULE_NOT_FOUND/.test(msg), 'the raw module error leaked: ' + msg);
});

test('DIR-NO-BROWSER: a full run and the maps run still stop at capture-collect.mjs when node_modules/patchright is missing; only the directories read skips it', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'capture-collect.mjs'), 'utf8');
  assert.ok(src.includes("if (!dirOnly && !fs.existsSync(path.join(HOME, 'node_modules', 'patchright')))"), 'the patchright check for every run but --directories-only is gone or changed');
});

// ---- the mutant driver (run by ci-tests.json "mutants": ["--mutants"]): each fault is applied to a copy of collector/src and scripts, this file is run
// against the copy (CONTRACT_SKILL_ROOT), and the named cases must be red. Function declarations only: it is called before the tests are registered.
function mutantList() {
  const R = 'collector/src/read.mjs';
  return [
    { name: 'the engine import is static again', patches: [{ file: R, from: "import { classifyBlock } from './diagnose.mjs';", to: "import { classifyBlock } from './diagnose.mjs';\nimport './engine.mjs';" }], expect: [/^DIR-NO-BROWSER: collect-directories with no patchright/, /^DIR-NO-BROWSER: a read that needs the browser/] },
    { name: 'the aim import (ghost-cursor) is static again', patches: [{ file: R, from: "import { classifyBlock } from './diagnose.mjs';", to: "import { classifyBlock } from './diagnose.mjs';\nimport './aim.mjs';" }], expect: [/^DIR-NO-BROWSER: collect-directories with no patchright/, /^DIR-NO-BROWSER: a read that needs the browser/] },
    { name: 'a missing browser library is not named BLOCKED', patches: [{ file: R, from: "throw new Error('BLOCKED: ", to: "throw new Error('" }], expect: [/^DIR-NO-BROWSER: a read that needs the browser/] },
    { name: 'the missing browser library has no unblock', patches: [{ file: R, from: "npm ci in the collector folder", to: "install it" }], expect: [/^DIR-NO-BROWSER: a read that needs the browser/] },
    { name: 'a directories read with no browser library is not named BLOCKED with npm ci', patches: [{ file: 'collector/src/sources-extra.mjs', from: 'if (!fetched && noBrowser) return', to: 'if (false && noBrowser) return' }], expect: [/^DIR-NO-BROWSER: collect-directories with no patchright/] },
    { name: 'the full run no longer checks for patchright', patches: [{ file: 'scripts/capture-collect.mjs', from: "if (!dirOnly && !fs.existsSync(path.join(HOME, 'node_modules', 'patchright')))", to: "if (false && !fs.existsSync(path.join(HOME, 'node_modules', 'patchright')))" }], expect: [/^DIR-NO-BROWSER: a full run and the maps run/] },
  ];
}

async function runMutants() {
  const run = (root, env = {}) => spawnSync(process.execPath, ['--test-reporter=tap', fileURLToPath(import.meta.url)], { encoding: 'utf8', timeout: 5 * 60000, windowsHide: true, env: { ...process.env, NODE_OPTIONS: '', CONTRACT_SKILL_ROOT: root, ...env } });
  const redOf = (r) => [...String(r.stdout).matchAll(/^not ok \d+ - (.+)$/gm)].map((m) => m[1].trim());
  // a crash is never a catch (HEAD 13:00, as test-run-home.mjs): a run with no TAP plan (the process ended with no result, a timeout or a
  // signal) or one that names a file module missing from the copy (Cannot find module, e.g. ../schemas/engine-parts.json, which lib-position.mjs
  // imports since d2548e63) crashed. The collector packages the hook hides fail as "Cannot find package", which stays a real red.
  const crashOf = (r) => r.status === null || r.error ? 'no exit (' + (r.signal || r.error) + ')' : !/^1\.\.\d+$/m.test(String(r.stdout)) ? 'no TAP plan (exit ' + r.status + ')' : /Cannot find module '/.test(String(r.stdout) + String(r.stderr)) ? 'a module missing from the copy: ' + ((String(r.stdout) + String(r.stderr)).match(/Cannot find module '[^']*'/) || [''])[0] : '';
  // the copy: collector/src, scripts and schemas (lib-position.mjs imports ../schemas/engine-parts.json)
  const copyTree = (dir) => { for (const p of [['collector', 'src'], ['scripts'], ['schemas']]) fs.cpSync(path.join(ROOT, ...p), path.join(dir, ...p), { recursive: true }); };
  const base = run(ROOT);
  if (base.status !== 0) { console.log('MUTANTS FAIL: the unmutated tree is not green (exit ' + base.status + '): ' + redOf(base).join('; ')); return 1; }
  // a copy with no change must be green first: a copy that misses a folder the code reaches would make every mutant red for the wrong reason
  { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dir-no-browser-mut-')); try { copyTree(dir); const r = run(dir), c = crashOf(r);
    if (r.status !== 0 || c) { console.log('MUTANTS FAIL: the unmutated copy is not green (exit ' + r.status + (c ? ', crashed: ' + c : '') + '): ' + redOf(r).join('; ')); return 1; } }
    finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } }
  let caught = 0, ran = 0;
  for (const mu of mutantList()) {
    ran++;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dir-no-browser-mut-'));
    try {
      copyTree(dir);
      let applied = true;
      for (const p of mu.patches) {
        const target = path.join(dir, p.file), src = fs.readFileSync(target, 'utf8'), n = src.split(p.from).length - 1;
        if (n !== 1) { console.log('FAIL mutant "' + mu.name + '": patch target found ' + n + ' times in ' + p.file + ' (the patch did not apply)'); applied = false; break; }
        fs.writeFileSync(target, src.replace(p.from, () => p.to));
      }
      if (!applied) continue;
      const res = run(dir), red = redOf(res), crash = crashOf(res);
      const missing = mu.expect.filter((re) => !red.some((n) => re.test(n)));
      const ok = red.length > 0 && !missing.length && !crash;
      if (ok) caught++;
      console.log((ok ? 'RED (caught) ' : 'FAIL (survived) ') + mu.name + ': ' + red.length + ' case(s) red' + (missing.length ? '; expected red but green: ' + missing.join(' ') : '') + (crash ? '; CRASHED: ' + crash : ''));
    } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  }
  console.log((caught === ran ? 'MUTANTS PASS: ' : 'MUTANTS FAIL: ') + caught + ' of ' + ran + ' caught');
  return caught === ran ? 0 : 1;
}
