// The plain pack: the signal kit fed by neutral data alone ("Sample Realty", "Sample City 1", example.com, a 555-01xx phone, flat placeholder pictures).
// It is the proof that the kit holds no client: a build from it carries no word, number, photo or logo of any client.
// Needs ffmpeg for the build (the kit makes responsive copies of its pictures that are 700 px wide or more): ffmpeg on PATH or SIGNAL_FFMPEG.
// SIGNAL_PACK (the real pack folder) is optional: with it, no word of its pack.json "clientWords" may appear in a built page.
// SIGNAL_WORK (optional) is the folder the builds go to (default: a signal-plain-pack folder in the system temp folder).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAIN = path.join(KIT, 'packs', 'plain');
const WORK = process.env.SIGNAL_WORK ? path.join(process.env.SIGNAL_WORK, 'plain-pack-test') : path.join(os.tmpdir(), 'signal-plain-pack');
const ENV = { ...process.env }; delete ENV.SIGNAL_CONTRACTS_DIR;   // the plain pack must pass the repo's own validator, never the proof-only export
const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', env: ENV, maxBuffer: 1 << 26, timeout: 600000 });
const build = (name, extra = []) => { const out = path.join(WORK, name); const r = run([path.join(KIT, 'build.mjs'), '--pack', PLAIN, '--out', out, '--meta', path.join(WORK, 'meta'), '--launch-date', '2026-12-13', ...extra]); return { out, r, text: r.stdout + r.stderr }; };
const walk = (dir, re) => { const o = []; (function go(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) go(p); else if (!re || re.test(n.name)) o.push(p); } })(dir); return o; };
const sizeOf = (dir) => walk(dir).reduce((s, f) => s + fs.statSync(f).size, 0);
const esc = (s) => s.replace(/[.*+?^$|()\[\]{}\\]/g, '\\$&');
const OUT_TEXT = /\.(html|css|js|xml|txt|json|svg|md)$/i;

let main;   // the default-look build, made once
const built = () => (main ||= build('default'));

test('the plain pack is there and small', () => {
  for (const f of ['pack.json', 'rows.json', 'contract.json', 'site-measure.json', 'plan/sitemap.json', 'fragments/areas-map.html', 'assets/apple-touch-icon.png', 'assets/stock/CREDITS.md']) assert.ok(fs.existsSync(path.join(PLAIN, f)), 'missing ' + f);
  const bytes = sizeOf(PLAIN);
  assert.ok(bytes < 2 * 1024 * 1024, 'the plain pack is ' + bytes + ' bytes; the limit is 2 MB');
});

test('check-pack passes the plain pack with one line', () => {
  const r = run([path.join(KIT, 'check-pack.mjs'), '--pack', PLAIN]);
  assert.equal(r.status, 0, 'check-pack exit ' + r.status + ':\n' + r.stdout + r.stderr);
  assert.equal(r.stdout.trim().split(/\r?\n/).length, 1, 'check-pack printed more than one line:\n' + r.stdout);
});

test('the build exits 0, and the contract validator (no SIGNAL_CONTRACTS_DIR) refuses no row', () => {
  const { r, text } = built();
  assert.equal(r.status, 0, 'build exit ' + r.status + ':\n' + text.slice(-1500));
  assert.match(text, /contract VALID, \d+ rows, draft problems 0/, text.slice(-600));
});

test('the build writes the home page, an area page, the team page and 404', () => {
  const { out } = built();
  for (const f of ['index.html', 'realtor-in-sample-city-1/index.html', 'homes-for-sale-in-sample-city-1/index.html', 'team.html', '404.html'])
    assert.ok(fs.existsSync(path.join(out, f)) && fs.statSync(path.join(out, f)).size > 500, 'missing or empty: ' + f);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /Sample Realty Group/);
});

test('no word of the real pack\'s clientWords in the built site', (t) => {
  if (!process.env.SIGNAL_PACK) return t.skip('SIGNAL_PACK not set: the client word list is the real pack\'s');
  const words = JSON.parse(fs.readFileSync(path.join(process.env.SIGNAL_PACK, 'pack.json'), 'utf8')).clientWords;
  assert.ok(Array.isArray(words) && words.length > 20, 'pack.json clientWords is empty');
  const re = new RegExp('(?<![A-Za-z0-9])(' + words.map(esc).join('|') + ')(?![A-Za-z0-9])', 'gi');
  const { out } = built();
  const hits = [];
  for (const f of walk(out, OUT_TEXT)) for (const m of fs.readFileSync(f, 'utf8').matchAll(re)) hits.push(path.relative(out, f) + ' "' + m[0] + '"');
  assert.deepEqual(hits, [], hits.length + ' client word(s) in the built site:\n' + hits.slice(0, 30).join('\n'));
});

test('the built site holds no US phone but 555-01xx, and no domain but example.com, schema.org, w3.org and sitemaps.org', () => {
  const { out } = built();
  const bad = [];
  for (const f of walk(out, /\.(html|xml|txt|json)$/i)) {
    const t = fs.readFileSync(f, 'utf8'), rel = path.relative(out, f);
    for (const m of t.matchAll(/(?<![\d.])(\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]\d{4}(?![\d])/g)) if (!/555[\s.-]?01\d\d$/.test(m[0])) bad.push(rel + ' phone "' + m[0] + '"');
    for (const m of t.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)) if (!/^([a-z]+\.)?(example\.(com|org|net)|schema\.org|w3\.org|sitemaps\.org)$/.test(m[1])) bad.push(rel + ' domain "' + m[0] + '"');
  }
  assert.deepEqual(bad, [], bad.slice(0, 30).join('\n'));
});

test('no unresolved @@ or __PK_ token in the built site', () => {
  const { out } = built();
  const bad = [];
  for (const f of walk(out, OUT_TEXT)) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(/@@[^@\s]*@@?|__PK_[A-Za-z0-9_]*__/g)) bad.push(path.relative(out, f) + ' "' + m[0] + '"'); }
  assert.deepEqual(bad, [], bad.slice(0, 30).join('\n'));
});

for (const recipe of ['brass-paper', 'forest-lime']) {
  test('the plain pack builds with --recipe ' + recipe, () => {
    const { r, text, out } = build('recipe-' + recipe, ['--recipe', recipe]);
    assert.equal(r.status, 0, 'build exit ' + r.status + ':\n' + text.slice(-1500));
    assert.ok(fs.existsSync(path.join(out, 'index.html')));
  });
}

// the committed pack is what tools/make-plain-pack.mjs writes: text files byte for byte; pictures by name and size
// (a picture's bytes depend on the ffmpeg version, so those are compared by name and width x height)
const picSize = (f) => {
  const b = fs.readFileSync(f);
  if (/\.png$/i.test(f)) return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20);
  for (let i = 2; i < b.length;) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return b.readUInt16BE(i + 7) + 'x' + b.readUInt16BE(i + 5); i += 2 + b.readUInt16BE(i + 2); }
  return 'unknown';
};
const listOf = (dir) => walk(dir).map((f) => path.relative(dir, f).split(path.sep).join('/')).sort();
test('the committed plain pack is what tools/make-plain-pack.mjs writes', () => {
  fs.mkdirSync(WORK, { recursive: true });
  const gen = fs.mkdtempSync(path.join(WORK, 'gen-'));
  const r = run([path.join(KIT, 'tools', 'make-plain-pack.mjs'), '--out', gen]);
  assert.equal(r.status, 0, 'make-plain-pack exit ' + r.status + ':\n' + (r.stdout + r.stderr).slice(-1500));
  assert.deepEqual(listOf(gen), listOf(PLAIN), 'the generator and the committed pack hold different files');
  const bad = [];
  for (const f of listOf(PLAIN)) {
    const a = path.join(PLAIN, f), b = path.join(gen, f);
    if (/\.(jpe?g|png)$/i.test(f)) { if (picSize(a) !== picSize(b)) bad.push(f + ' is ' + picSize(a) + ' in the pack, the generator writes ' + picSize(b)); }
    else if (!fs.readFileSync(a).equals(fs.readFileSync(b))) bad.push(f + ' differs from what the generator writes');
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});
