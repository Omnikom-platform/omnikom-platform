// gather.mjs: a plain program. A finished audit run folder (and client notes) in, a digest out.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATHER = path.join(HERE, '..', 'feeder', 'gather.mjs');
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const CLIENT = path.join(HERE, 'fixtures', 'run-marlow', 'client');
const MARKER = 'OWN-BUILD-MARKER-77';

function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-' + tag + '-')); }

function gather(args, script = GATHER) {
  const dir = tmp('out');
  const out = path.join(dir, 'digest.json');
  const r = spawnSync(process.execPath, [script, ...args, ...(args.includes('--snapshot') ? [] : ['--no-snapshot']), '--out', out], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const digest = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, digest, text: fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '', out };
}

function items(d) {
  const all = [];
  for (const [k, v] of Object.entries(d.client)) { if (Array.isArray(v)) all.push(...v.map((x) => [k, x])); else all.push([k, v]); }
  for (const k of ['areas', 'services', 'phrases', 'rivals', 'existingPages', 'reviews', 'legal', 'notes']) all.push(...d[k].map((x) => [k, x]));
  for (const [k, v] of Object.entries(d.brand)) all.push(...v.map((x) => ['brand.' + k, x]));
  return all;
}

test('every value in the digest carries the file it came from', () => {
  const r = gather(['--run', RUN, '--client', CLIENT]);
  assert.equal(r.status, 0, r.stderr);
  const d = r.digest;
  const all = items(d);
  assert.ok(all.length > 30, 'the digest holds the run: ' + all.length);
  for (const [k, x] of all) assert.match(String(x.source || ''), /^[\w./-]+(#.+)?$/, k + ' has a source: ' + JSON.stringify(x));
  assert.deepEqual(d.client.name, { value: 'Marlow Finch Homes', source: 'business.json#name' });
  assert.equal(d.client.phone.value, '+1-555-010-0142');
  assert.equal(d.client.phone.source, 'business.json#phone');
  assert.deepEqual(d.client.address.value, { street: '18 Tern Street, Suite 2', city: 'Alder Bay', region: 'OR', postal: '97000' });
  assert.ok(d.areas.some((a) => a.name === 'Port Wren' && a.region === 'OR' && a.slug === 'port-wren' && /^business\.json#/.test(a.source)));
  assert.ok(d.services.some((s) => s.name === 'Selling a home'));
  assert.ok(d.rivals.some((x) => x.domain === 'gullstreet.example'));
  assert.ok(d.rivals.some((x) => x.domain === 'harbourhomes.example' && /competitors\.json#sites/.test(x.source)));
  assert.equal(d.rivals.find((x) => x.domain === 'gullstreet.example').title, 'Gull Street Realty | Alder Bay homes');
  assert.deepEqual(d.existingPages.map((p) => p.url), ['/', '/buyers/', '/sellers/']);
  assert.equal(d.reviews.length, 2);
  assert.ok(d.legal.some((l) => /000000001/.test(l.value) && /intake-facts\.json/.test(l.source)));
  assert.deepEqual(d.brand.colours.map((c) => c.value).sort(), ['#0f6b6e', '#1c2a33', '#f6f3ee']);
  assert.ok(d.brand.fonts.some((f) => f.value === 'Inter' && /^client\//.test(f.source)));
  assert.ok(d.brand.tone.some((f) => f.value === 'warm'));
  assert.ok(d.client.socials.some((s) => /instagram/.test(s.value)));
  assert.ok(d.notes.some((n) => /she works alone/i.test(n.text) && /^client\/notes\.md/.test(n.source)));
  assert.ok(d.notes.some((n) => /gsc/.test(n.source) && /blocked/i.test(n.text)), 'a blocked step is said, not skipped');
});

test('phrases are listed by volume first, with the file and the key', () => {
  const d = gather(['--run', RUN]).digest;
  assert.equal(d.phrases[0].text, 'alder bay real estate agent'); // 320, the biggest number
  const vols = d.phrases.map((p) => p.volume);
  for (let i = 1; i < vols.length; i++) assert.ok((vols[i - 1] ?? -1) >= (vols[i] ?? -1), 'sorted at ' + i);
  assert.ok(d.phrases.every((p) => typeof p.source === 'string' && p.source.includes('#')));
  const texts = d.phrases.map((p) => p.text);
  assert.equal(new Set(texts).size, texts.length, 'no phrase twice');
});

test('inputs list every file read with size and mtime; absent lists the expected files not found', () => {
  const d = gather(['--run', RUN, '--client', CLIENT]).digest;
  const biz = d.inputs.find((i) => i.path === 'business.json');
  assert.ok(biz && biz.size > 100 && /^\d{4}-\d\d-\d\dT/.test(biz.mtime), JSON.stringify(biz));
  assert.ok(d.inputs.some((i) => i.path === 'client/notes.md'));
  assert.ok(d.absent.includes('research/summary.json'), JSON.stringify(d.absent));
  assert.ok(!d.absent.includes('business.json'));
  assert.ok(d.ignored.includes('research/own-site-snapshot.json'), 'an unknown file is named, never opened');
});

test('it never invents and never fills a blank', () => {
  const run = tmp('thin');
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Thin Co', phone: '', email: null, services: [], goals: [] }));
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(Object.keys(r.digest.client), ['name']);
  assert.deepEqual(r.digest.areas, []);
  assert.deepEqual(r.digest.phrases, []);
  assert.deepEqual(r.digest.brand, { colours: [], fonts: [], tone: [], photos: [], logo: [], voice: [], platform: [] });
  assert.ok(r.digest.absent.includes('targets.json'));
});

test('--exclude: a file whose path holds the text is never opened', () => {
  const plain = gather(['--run', RUN, '--client', CLIENT]);
  assert.ok(plain.text.includes(MARKER), 'without --exclude the snapshot is read (the test can see the marker)');
  assert.ok(plain.digest.existingPages.length > 0);
  const r = gather(['--run', RUN, '--client', CLIENT, '--exclude', 'snapshots', '--exclude', 'existing']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.text.includes(MARKER), 'the snapshot text is not in the digest');
  assert.deepEqual(r.digest.existingPages, []);
  assert.ok(!r.digest.inputs.some((i) => /snapshots|existing/.test(i.path)));
  const ex = r.digest.excluded.map((e) => e.path + ' <- ' + e.match).sort();
  assert.deepEqual(ex, ['client/snapshots/own-build.md <- snapshots', 'research/existing.json <- existing']);
});

test('mutant: with the exclude gate broken the snapshot leaks (the exclude test measures something)', () => {
  const src = fs.readFileSync(GATHER, 'utf8');
  const head = 'export function excludedBy(file, excludes) {';
  assert.ok(src.includes(head), 'the patch target exists');
  const dir = tmp('mut');
  const mutant = path.join(dir, 'gather.mjs');
  fs.writeFileSync(mutant, src.split(head).join(head + ' return null;'));
  const r = gather(['--run', RUN, '--client', CLIENT, '--exclude', 'snapshots'], mutant);
  assert.ok(r.text.includes(MARKER), 'the mutant reads the file it must not read');
});

test('the digest is capped; phrases go by volume first and the cut is said', () => {
  const run = tmp('big');
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Big Co' }));
  const clusters = [];
  for (let i = 0; i < 400; i++) clusters.push({ primaryQuery: 'phrase number ' + i, volume: i, location: 'Alder Bay, OR' });
  fs.writeFileSync(path.join(run, 'targets.json'), JSON.stringify({ clusters }));
  const r = gather(['--run', run, '--cap', '30000']); // 120 phrases always stay (FEEDER-STYLE cut order), so the cap is above their size
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Buffer.byteLength(r.text) <= 30000, 'size ' + Buffer.byteLength(r.text));
  assert.ok(r.digest.cut.phrases > 100, JSON.stringify(r.digest.cut));
  assert.equal(r.digest.cut.phrases + r.digest.phrases.length, 400);
  assert.equal(r.digest.phrases[0].text, 'phrase number 399', 'the biggest volume stays');
  assert.ok(!r.digest.phrases.some((p) => p.text === 'phrase number 0'), 'the smallest goes first');
  const run2 = tmp('mid');
  fs.writeFileSync(path.join(run2, 'targets.json'), JSON.stringify({ clusters: clusters.slice(0, 150) }));
  const big = gather(['--run', run2]);
  assert.ok(Buffer.byteLength(big.text) <= 60000 && Object.keys(big.digest.cut).length === 0, 'the default cap is 60 kB and 150 phrases fit: ' + Buffer.byteLength(big.text));
  const over = gather(['--run', run]);
  assert.ok(Buffer.byteLength(over.text) <= 60000 && over.digest.cut.phrases > 0, 'the default cap cuts 400 phrases');
});

test('usage: no --run, no --out, or a missing folder exits 2; an empty folder exits 1', () => {
  const noRun = spawnSync(process.execPath, [GATHER, '--out', path.join(tmp('x'), 'd.json')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(noRun.status, 2);
  const noOut = spawnSync(process.execPath, [GATHER, '--run', RUN], { encoding: 'utf8', timeout: 30000 });
  assert.equal(noOut.status, 2);
  const missing = spawnSync(process.execPath, [GATHER, '--run', path.join(tmp('y'), 'nope'), '--out', path.join(tmp('x'), 'd.json')], { encoding: 'utf8', timeout: 30000 });
  assert.equal(missing.status, 2);
  const empty = gather(['--run', tmp('empty')]);
  assert.equal(empty.status, 1);
});
