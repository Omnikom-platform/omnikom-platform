// MAKE-GENERATOR: make-generator.mjs writes the generator folder of SEAMS section 4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, cpSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const MAKE = join(GEN, 'make-generator.mjs');
const FIXTURE = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');

const tmp = (n) => mkdtempSync(join(tmpdir(), 'mkgen-' + n + '-'));
function fakeCore(dir, tag = 'v1') {
  mkdirSync(join(dir, 'lib'), { recursive: true });
  mkdirSync(join(dir, 'templates'), { recursive: true });
  writeFileSync(join(dir, 'build.mjs'), "export function run(url) { console.log('FAKE RUN ' + (url.endsWith('build.mjs') ? 'ok' : 'bad')); }\n// " + tag + '\n');
  writeFileSync(join(dir, 'lib', 'util.mjs'), 'export const u = 1;\r\n');
  writeFileSync(join(dir, 'templates', 'layout.html'), '<html>' + tag + '</html>\n');
  return dir;
}
function validators(dir) {
  const ok = join(dir, 'ok.mjs');
  const bad = join(dir, 'bad.mjs');
  writeFileSync(ok, 'export function validatePlan() { return []; }\n');
  writeFileSync(bad, "export function validatePlan() { return [{ code: 'P-TEST', path: '/pages/0', msg: 'a planted fault' }]; }\n");
  return { ok, bad };
}
const run = (args) => spawnSync(process.execPath, [MAKE, ...args], { encoding: 'utf8', timeout: 30000 });
function listFiles(dir, base = dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else out.push(p.slice(base.length + 1).split('\\').join('/'));
  }
  return out.sort();
}

const work = tmp('main');
const core = fakeCore(join(work, 'core1'));
const { ok, bad } = validators(work);
const plan = JSON.parse(readFileSync(FIXTURE, 'utf8'));

test('fixture is the seed plan', () => {
  assert.equal(plan.schema, 'site-plan/1');
  assert.equal(plan.client.slug, 'marlow-finch');
});

test('makes the SEAMS section 4 folder', () => {
  const out = join(work, 'gen-a');
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', ok]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const files = listFiles(out);
  for (const f of ['build.mjs', 'CORE.lock.json', 'core/build.mjs', 'core/lib/util.mjs', 'core/templates/layout.html',
    'client/site.json', 'client/plan.feeder.json', 'client/tokens.css', 'client/README.md', 'client/words/index.md']) {
    assert.ok(files.includes(f), 'missing ' + f + ' in ' + files.join(','));
  }
  // build.mjs is 3 lines
  const b = readFileSync(join(out, 'build.mjs'), 'utf8');
  assert.equal(b.trimEnd().split('\n').length, 3);
  assert.match(b, /import \{ run \} from '\.\/core\/build\.mjs';/);
  assert.match(b, /run\(import\.meta\.url\);/);
  // core is a byte copy
  for (const f of ['build.mjs', 'lib/util.mjs', 'templates/layout.html']) {
    assert.deepEqual(readFileSync(join(out, 'core', f)), readFileSync(join(core, f)), f);
  }
  // plan bytes
  assert.deepEqual(readFileSync(join(out, 'client', 'plan.feeder.json')), readFileSync(FIXTURE));
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'client', 'site.json'), 'utf8')), plan);
  // lock
  const lock = JSON.parse(readFileSync(join(out, 'CORE.lock.json'), 'utf8'));
  assert.equal(typeof lock.core, 'string');
  assert.deepEqual(Object.keys(lock.files), ['core/build.mjs', 'core/lib/util.mjs', 'core/templates/layout.html']);
  assert.match(lock.files['core/build.mjs'], /^[0-9a-f]{64}$/);
});

test('tokens.css carries the :root block from plan.style', () => {
  const css = readFileSync(join(work, 'gen-a', 'client', 'tokens.css'), 'utf8');
  assert.match(css, /^:root \{/m);
  assert.match(css, /--bg: #f6f3ee;/);
  assert.match(css, /--ink: #1c2a33;/);
  assert.match(css, /--accent: #0f6b6e;/);
  assert.match(css, /--surface: #ffffff;/);
  assert.match(css, /--muted: #5b6770;/);
  assert.match(css, /--font-display: Fraunces/);
  assert.match(css, /--font-text: Inter/);
  assert.match(css, /--radius: 6px;/);
});

test('stub words: one per page with front matter title, description, h1 and an empty body', () => {
  const words = join(work, 'gen-a', 'client', 'words');
  const files = listFiles(words);
  assert.equal(files.length, plan.pages.length);
  assert.ok(files.includes('index.md') && files.includes('buy.md') && files.includes('404.md'));
  const buy = plan.pages.find((p) => p.route === '/buy/');
  const t = readFileSync(join(words, 'buy.md'), 'utf8');
  assert.ok(t.startsWith('---\n'));
  const fm = t.split('---\n')[1];
  assert.ok(fm.includes('title: ' + buy.title) || fm.includes('title: ' + JSON.stringify(buy.title)), fm);
  const val = (k) => { const line = fm.split('\n').find((l) => l.startsWith(k + ': ')); assert.ok(line, k + ' missing in ' + fm); const v = line.slice(k.length + 2); return v.startsWith('"') ? JSON.parse(v) : v; };
  for (const p of plan.pages) {
    const s = readFileSync(join(words, p.route === '/' ? 'index.md' : p.route.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '').split('/').join('__') + '.md'), 'utf8').split('---\n')[1];
    const v = (k) => { const line = s.split('\n').find((l) => l.startsWith(k + ': ')); assert.ok(line, p.route + ' ' + k + ' missing'); const x = line.slice(k.length + 2); return x.startsWith('"') ? JSON.parse(x) : x; };
    assert.equal(v('title'), p.title ?? '', p.route + ' title');
    assert.equal(v('description'), p.description ?? '', p.route + ' description');
    assert.equal(v('h1'), p.h1 ?? '', p.route + ' h1');
  }
  assert.equal(val('h1'), buy.h1);
  assert.equal(t.split('---\n')[2].trim(), '');
});

test('--words and --media are copied when given', () => {
  const words = join(work, 'my-words');
  mkdirSync(join(words, 'sub'), { recursive: true });
  writeFileSync(join(words, 'index.md'), '---\ntitle: Mine\n---\nHello\n');
  writeFileSync(join(words, 'sub', 'x.md'), 'x');
  const media = join(work, 'my-media');
  mkdirSync(media);
  writeFileSync(join(media, 'credits.json'), '[]');
  writeFileSync(join(media, 'a.jpg'), Buffer.from([1, 2, 3, 255]));
  const out = join(work, 'gen-b');
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', ok, '--words', words, '--media', media]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(listFiles(join(out, 'client', 'words')), ['index.md', 'sub/x.md']);
  assert.deepEqual(readFileSync(join(out, 'client', 'media', 'a.jpg')), Buffer.from([1, 2, 3, 255]));
  assert.ok(existsSync(join(out, 'client', 'media', 'credits.json')));
});

test('no --media: client/media exists and is empty', () => {
  const m = join(work, 'gen-a', 'client', 'media');
  assert.ok(statSync(m).isDirectory());
  assert.equal(readdirSync(m).length, 0);
});

test('README says what may be edited', () => {
  const t = readFileSync(join(work, 'gen-a', 'client', 'README.md'), 'utf8');
  assert.match(t, /client\//);
  assert.match(t, /core\//);
  assert.match(t, /never/i);
});

test('the folder is enclosed: copied alone elsewhere it still runs', () => {
  const copy = join(tmp('copy'), 'moved');
  cpSync(join(work, 'gen-a'), copy, { recursive: true });
  const r = spawnSync(process.execPath, [join(copy, 'build.mjs')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /FAKE RUN ok/);
});

test('refuses a GEN_DIR that exists and is not empty: exit 1, one line, nothing written', () => {
  const out = join(work, 'gen-a');
  const before = listFiles(out);
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', ok]);
  assert.equal(r.status, 1);
  assert.equal((r.stdout + r.stderr).trim().split('\n').length, 1, r.stderr);
  assert.deepEqual(listFiles(out), before);
});

test('an existing EMPTY GEN_DIR is allowed', () => {
  const out = join(work, 'gen-empty');
  mkdirSync(out);
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', ok]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('refuses a plan that fails validation: exit 1, one line, no folder', () => {
  const out = join(work, 'gen-bad');
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', bad]);
  assert.equal(r.status, 1);
  const lines = (r.stdout + r.stderr).trim().split('\n');
  assert.equal(lines.length, 1, r.stderr);
  assert.match(lines[0], /P-TEST/);
  assert.equal(existsSync(out), false);
});

test('refuses when no validator can be found (fail closed)', () => {
  const out = join(work, 'gen-novalidator');
  // a copy of make-generator outside factory/gen/plan: no ./plan/validate.mjs beside it is checked by the real default path
  const r = run(['--plan', FIXTURE, '--out', out, '--core', core, '--validator', join(work, 'nope.mjs')]);
  assert.equal(r.status, 1);
  assert.equal(existsSync(out), false);
});

test('usage errors exit 2', () => {
  assert.equal(run([]).status, 2);
  assert.equal(run(['--plan', FIXTURE]).status, 2);
});

test('an unreadable or non-JSON plan exits 1 with one line', () => {
  const p = join(work, 'broken.json');
  writeFileSync(p, '{ not json');
  const r = run(['--plan', p, '--out', join(work, 'gen-broken'), '--core', core, '--validator', ok]);
  assert.equal(r.status, 1);
  assert.equal((r.stdout + r.stderr).trim().split('\n').length, 1);
});
