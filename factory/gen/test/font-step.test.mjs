// FONT-STEP: make-generator --fetch-fonts brings the fonts the plan names (the first family of --font-display and --font-text,
// the same two the core reads). The network is a stand-in everywhere; no test reaches the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const MAKE = join(GEN, 'make-generator.mjs');
const FIXTURE = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');   // display Fraunces, text Inter

const tmp = (n) => mkdtempSync(join(tmpdir(), 'fstep-' + n + '-'));
const work = tmp('main');
const core = join(work, 'core');
mkdirSync(core, { recursive: true });
writeFileSync(join(core, 'build.mjs'), 'export function run() {}\n');
const okValidator = join(work, 'ok.mjs');
writeFileSync(okValidator, 'export function validatePlan() { return []; }\n');
const { makeGenerator } = await import(pathToFileURL(MAKE).href);
const { missingFonts, readFonts } = await import(pathToFileURL(join(GEN, 'core', 'lib', 'fonts.mjs')).href);

const CSS2 = (fam, weights) => ['latin-ext', 'latin'].map((sub) => weights.map((w) =>
  '/* ' + sub + ' */\n@font-face {\n  font-family: \'' + fam + '\';\n  font-style: normal;\n  font-weight: ' + w + ';\n  src: url(https://fonts.gstatic.com/s/x/v1/' + sub + '-' + fam.replace(/ /g, '') + w + '.woff2) format(\'woff2\');\n}\n').join('')).join('');
function standIn(over = {}) {
  const calls = [], sleeps = [];
  const http = {
    async text(url) {
      calls.push(url);
      const fam = /family=([^:&]+)/.exec(url)[1].replace(/\+/g, ' ');
      if (over[fam]) return { status: over[fam], body: '' };
      return { status: 200, body: CSS2(fam, /wght@([\d;]+)/.exec(url)[1].split(';')) };
    },
    async bytes(url) { return { status: 200, body: Buffer.from('wOF2 ' + url) }; },
  };
  return { http, calls, sleeps, sleep: async (ms) => { sleeps.push(ms); }, lines: [], log(l) { this.lines.push(l); } };
}
const gen = (name, extra = {}, planFile = FIXTURE) => makeGenerator({ plan: planFile, out: join(work, name), core, validator: okValidator, ...extra });
const rows = (dir) => JSON.parse(readFileSync(join(dir, 'fonts.json'), 'utf8'));
const seedRows = (dir, fams) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'fonts.json'), JSON.stringify(fams.map((family) => ({ family, weight: '400', style: 'normal', file: family.toLowerCase() + '-400.woff2', licence: 'test', source: 'test' }))));
  for (const f of fams) writeFileSync(join(dir, f.toLowerCase() + '-400.woff2'), 'wOF2 seeded ' + f);
};

test('--fetch-fonts: each family the plan names with no row in DIR/fonts.json is fetched at weights 400 and 600, then the generator carries it', async () => {
  const s = standIn(), dir = join(tmp('a'), 'fonts');
  const out = await gen('gen-a', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) });
  assert.deepEqual(s.calls, ['https://fonts.googleapis.com/css2?family=Fraunces:wght@400;600&display=swap', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap']);
  assert.deepEqual(s.sleeps, [2000]);
  assert.deepEqual(rows(dir).map((r) => [r.family, r.weight, r.file]), [['Fraunces', '400', 'fraunces-400.woff2'], ['Fraunces', '600', 'fraunces-600.woff2'], ['Inter', '400', 'inter-400.woff2'], ['Inter', '600', 'inter-600.woff2']]);
  assert.deepEqual(rows(join(out, 'client', 'fonts')), rows(dir));
  for (const r of rows(dir)) assert.ok(existsSync(join(out, 'client', 'fonts', r.file)), r.file);
  assert.deepEqual(s.lines, []);
  assert.deepEqual(readdirSync(dir).filter((f) => !/\.woff2$|^fonts\.json$/.test(f)), [], 'no temp folder is left in DIR');
});

test('--fetch-fonts: a family already in DIR/fonts.json is not fetched again and its rows are kept', async () => {
  const s = standIn(), dir = join(tmp('b'), 'fonts');
  seedRows(dir, ['Fraunces']);
  await gen('gen-b', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) });
  assert.deepEqual(s.calls, ['https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap']);
  assert.deepEqual(s.sleeps, []);
  assert.deepEqual(rows(dir).map((r) => [r.family, r.weight, r.licence]), [['Fraunces', '400', 'test'], ['Inter', '400', 'see source'], ['Inter', '600', 'see source']]);
  assert.equal(readFileSync(join(dir, 'fraunces-400.woff2'), 'utf8'), 'wOF2 seeded Fraunces');
  const s2 = standIn();   // both there now: no call at all
  await gen('gen-b2', { fonts: dir, fetchFonts: true, fontsHttp: s2.http, fontsSleep: s2.sleep, log: (l) => s2.log(l) });
  assert.deepEqual(s2.calls, []);
});

test('--fetch-fonts: the match of a family is not case sensitive, and a generic family is never fetched', async () => {
  const s = standIn(), dir = join(tmp('c'), 'fonts');
  seedRows(dir, ['Fraunces']);
  const plan = JSON.parse(readFileSync(FIXTURE, 'utf8'));
  plan.style.type.display.value = 'FRAUNCES';
  plan.style.type.text.value = 'system-ui';
  const planFile = join(work, 'plan-c.json');
  writeFileSync(planFile, JSON.stringify(plan));
  await gen('gen-c', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) }, planFile);
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.lines, [], 'no FONT NOT FETCHED line for a generic family');
});

test('--fetch-fonts: a failed fetch prints FONT NOT FETCHED, does not stop the generator, and the other family is still fetched', async () => {
  const s = standIn({ Fraunces: 500 }), dir = join(tmp('d'), 'fonts');
  const out = await gen('gen-d', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) });
  assert.equal(s.lines.length, 1, s.lines.join('|'));
  assert.match(s.lines[0], /^FONT NOT FETCHED: Fraunces: .*HTTP 500/);
  assert.ok(existsSync(join(out, 'client', 'site.json')));
  assert.deepEqual(rows(join(out, 'client', 'fonts')).map((r) => r.family), ['Inter', 'Inter']);
  // the core later reports the face it still lacks, as today
  const client = join(out, 'client');
  assert.deepEqual(missingFonts(readFileSync(join(client, 'tokens.css'), 'utf8'), readFonts(client).rows), ['Fraunces']);
});

test('--fetch-fonts asks for the faces through the core\'s own reader (missingFonts), not a copy of it', () => {
  const src = readFileSync(MAKE, 'utf8');
  assert.match(src, /import \{[^}]*\bmissingFonts\b[^}]*\} from '\.\/core\/lib\/fonts\.mjs'/);
  assert.ok(!/new Set\(\['serif'/.test(src), 'make-generator keeps no generic-family list of its own');
});

test('--fetch-fonts: a 429 stops all asking; every family left is named FONT NOT FETCHED, nothing else is requested', async () => {
  const s = standIn({ Fraunces: 429 }), dir = join(tmp('e'), 'fonts');
  const out = await gen('gen-e', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) });
  assert.equal(s.calls.length, 1);
  assert.deepEqual(s.lines.map((l) => l.split(':').slice(0, 2).join(':')), ['FONT NOT FETCHED: Fraunces', 'FONT NOT FETCHED: Inter']);
  assert.ok(existsSync(join(out, 'client', 'site.json')));
  assert.ok(!existsSync(join(out, 'client', 'fonts', 'fonts.json')));
});

test('without --fetch-fonts nothing is fetched and DIR is copied as it is (off by default)', async () => {
  const s = standIn(), dir = join(tmp('f'), 'fonts');
  seedRows(dir, ['Fraunces']);
  const out = await gen('gen-f', { fonts: dir, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) });
  assert.deepEqual(s.calls, []);
  assert.deepEqual(rows(join(out, 'client', 'fonts')), rows(dir));
  assert.deepEqual(rows(dir).map((r) => r.family), ['Fraunces']);
});

test('--fetch-fonts without --fonts is an error with one clear line, in the function and on the command line, and writes nothing', async () => {
  await assert.rejects(gen('gen-g', { fetchFonts: true }), /--fetch-fonts needs --fonts DIR/);
  assert.ok(!existsSync(join(work, 'gen-g')));
  const out = join(work, 'gen-g2');
  const r = spawnSync(process.execPath, [MAKE, '--plan', FIXTURE, '--out', out, '--core', core, '--validator', okValidator, '--fetch-fonts'], { encoding: 'utf8', timeout: 30000 });
  assert.notEqual(r.status, 0);
  assert.equal((r.stdout + r.stderr).trim(), 'make-generator: --fetch-fonts needs --fonts DIR');
  assert.ok(!existsSync(out));
});

test('the usage line names --fetch-fonts', () => {
  const r = spawnSync(process.execPath, [MAKE], { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\[--fetch-fonts\]/);
});

test('--fetch-fonts: a DIR/fonts.json that cannot be read is refused with one line and nothing is fetched', async () => {
  const s = standIn(), dir = join(tmp('h'), 'fonts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'fonts.json'), '{ not json');
  await assert.rejects(gen('gen-h', { fonts: dir, fetchFonts: true, fontsHttp: s.http, fontsSleep: s.sleep, log: (l) => s.log(l) }), /fonts\.json cannot be read/);
  assert.deepEqual(s.calls, []);
});
