// gather.mjs lists the client's pictures: --media DIR reads DIR/credits.json and the picture files under DIR into digest.media (FEEDER-MEDIA).
// Fixtures: invented. fixtures/gather-media is a media folder of an invented client; odd folders are built in a temp folder.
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
const MEDIA = path.join(HERE, 'fixtures', 'gather-media');
const BAD = path.join(HERE, 'fixtures', 'gather-media-bad');
const EMPTY = path.join(HERE, 'fixtures', 'gather-media-empty');

function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-media-' + tag + '-')); }

function gather(args, script = GATHER) {
  const dir = tmp('out');
  const out = path.join(dir, 'digest.json');
  const r = spawnSync(process.execPath, [script, ...args, '--out', out], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, text, digest: text ? JSON.parse(text) : null };
}
const plain = (extra = [], script = GATHER) => gather(['--run', RUN, '--no-snapshot', ...extra], script);

function mutate(src, from, to, tag) {
  assert.ok(src.includes(from), 'the patch target exists: ' + from);
  const f = path.join(tmp('mut-' + tag), 'gather.mjs');
  fs.writeFileSync(f, src.split(from).join(to));
  return f;
}
const SRC = () => fs.readFileSync(GATHER, 'utf8');

const EXPECTED = [
  { file: 'areas/alder-bay.jpg', src: '/media/areas/alder-bay.jpg', alt: 'Alder Bay harbour at first light', role: 'area', area: 'alder-bay' },
  { file: 'areas/north/cove.jpg', src: '/media/areas/north/cove.jpg', alt: 'North cove at low tide', role: 'hero' },
  { file: 'areas/port-wren.png', src: '/media/areas/port-wren.png', alt: 'Port Wren sea wall in the rain', role: 'area', area: 'port-wren' },
  { file: 'blog/first.webp', src: '/media/blog/first.webp', alt: 'A one pixel test picture', role: 'other' },
  { file: 'gallery/Wide.JPG', src: '/media/gallery/Wide.JPG', alt: 'A wide street at noon', role: 'other' },
  { file: 'hero.jpg', src: '/media/hero.jpg', alt: 'A Marlow Finch Homes front door', role: 'hero' },
  { file: 'portrait.png', src: '/media/portrait.png', alt: 'Marlow Finch, agent, smiling', role: 'portrait' },
];

test('media: one row per picture, sorted by file, with src, trimmed alt and a role', () => {
  const r = plain(['--media', MEDIA]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.digest.media, EXPECTED);
});

test('media: a picture under areas/ is role "area" with its slug, even when its credits row says hero', () => {
  const r = plain(['--media', MEDIA]);
  const row = r.digest.media.find((m) => m.file === 'areas/alder-bay.jpg');
  assert.equal(row.role, 'area');
  assert.equal(row.area, 'alder-bay');
  // a deeper file under areas/ is not areas/<slug>.<ext>: its credits role holds
  assert.equal(r.digest.media.find((m) => m.file === 'areas/north/cove.jpg').role, 'hero');
  assert.equal('area' in r.digest.media.find((m) => m.file === 'hero.jpg'), false);
});

test('media: the credits role counts only when it is hero or portrait; any other role is "other"', () => {
  const r = plain(['--media', MEDIA]);
  const role = (f) => r.digest.media.find((m) => m.file === f).role;
  assert.equal(role('hero.jpg'), 'hero');
  assert.equal(role('portrait.png'), 'portrait');
  assert.equal(role('blog/first.webp'), 'other'); // credits role "banner"
  assert.equal(role('gallery/Wide.JPG'), 'other'); // no role at all
});

test('media: a picture with no credits row or no alt is not listed and is named in unreadable with the reason', () => {
  const r = plain(['--media', MEDIA]);
  const listed = r.digest.media.map((m) => m.file);
  for (const f of ['nocredit.png', 'noalt.jpg', 'blankalt.jpg']) assert.ok(!listed.includes(f), f + ' is not listed');
  const un = r.digest.unreadable.filter((u) => /media/.test(u.path));
  const by = (f) => un.find((u) => u.path.endsWith(f));
  assert.match(by('nocredit.png').error, /picture has no credits row/);
  assert.match(by('noalt.jpg').error, /picture has no alt/);
  assert.match(by('blankalt.jpg').error, /picture has no alt/);
  assert.equal(un.length, 3, JSON.stringify(un));
  // a non-picture file and a credits row whose file is gone are not named
  assert.ok(!un.some((u) => /notes\.txt|ghost/.test(u.path)));
});

test('media: no --media gives media [] and the digest keeps every earlier key and adds nothing else (the old/new comparison was run by hand: see build.md)', () => {
  const r = plain();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.digest.media, []);
  assert.deepEqual(Object.keys(r.digest), ['schema', 'client', 'areas', 'services', 'phrases', 'rivals', 'existingPages', 'menu', 'audiences', 'marketplaces', 'snapshot', 'brand', 'reviews', 'legal', 'notes', 'orders', 'media', 'inputs', 'excluded', 'absent', 'ignored', 'unreadable', 'cut']);
  assert.ok(!r.digest.inputs.some((i) => /credits\.json$/.test(i.path)), 'no media input without --media');
  assert.ok(!r.digest.unreadable.some((u) => /^media\//.test(u.path)), 'no media line in unreadable without --media');
});

test('media: a folder with no pictures gives media [] and changes nothing else', () => {
  const base = plain();
  const r = plain(['--media', EMPTY]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.digest.media, []);
  assert.deepEqual(r.digest.unreadable, base.digest.unreadable);
  // the only other change: credits.json is read, so it is one more input (rule 4)
  assert.equal(r.digest.inputs.length, base.digest.inputs.length + 1, JSON.stringify(r.digest.inputs.map((i) => i.path)));
  assert.deepEqual(r.digest.inputs.filter((i) => i.path !== 'media/credits.json'), base.digest.inputs);
  const rest = (d) => { const c = { ...d }; delete c.inputs; return c; };
  assert.deepEqual(rest(r.digest), rest(base.digest));
});

test('media: a media folder that does not exist exits 2 with one line', () => {
  const r = plain(['--media', path.join(MEDIA, 'nowhere')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr.trim(), /^gather: media folder not found: .*nowhere$/);
  assert.equal(r.text, '');
});

test('media: a credits.json that is not a JSON list exits 1 with one line naming the file', () => {
  const r = plain(['--media', path.join(BAD, 'object')]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim().split('\n').length, 1);
  assert.match(r.stderr, /credits\.json/);
  const dir = tmp('text');
  fs.writeFileSync(path.join(dir, 'credits.json'), 'this is not json\n');
  fs.copyFileSync(path.join(MEDIA, 'hero.jpg'), path.join(dir, 'a.jpg'));
  const t = plain(['--media', dir]);
  assert.equal(t.status, 1);
  assert.equal(t.stderr.trim().split('\n').length, 1);
  assert.match(t.stderr, /credits\.json/);
});

test('media: digest.inputs lists credits.json like every other file read', () => {
  const r = plain(['--media', MEDIA]);
  const hit = r.digest.inputs.filter((i) => /credits\.json$/.test(i.path));
  assert.equal(hit.length, 1, JSON.stringify(r.digest.inputs.map((i) => i.path)));
  assert.equal(typeof hit[0].size, 'number');
  assert.ok(hit[0].mtime);
});

test('media: the cap never cuts digest.media', () => {
  const r = plain(['--media', MEDIA, '--cap', '500']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Buffer.byteLength(r.text) > 500, 'the digest is over the cap, so the cap was in play');
  assert.ok(Object.keys(r.digest.cut).length > 0, 'something was cut');
  assert.equal('media' in r.digest.cut, false);
  assert.deepEqual(r.digest.media, EXPECTED);
});

test('media: the usage line names --media', () => {
  const r = spawnSync(process.execPath, [GATHER], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\[--media DIR\]/);
});

test('mutant: the area rule off -> the area test goes red', () => {
  const f = mutate(SRC(), "/^areas\\/([^/]+)\\.(jpe?g|png|webp)$/i", "/^areasX\\/([^/]+)\\.(jpe?g|png|webp)$/i", 'area');
  const r = plain(['--media', MEDIA], f);
  assert.notDeepEqual(r.digest.media, EXPECTED);
  assert.equal(r.digest.media.find((m) => m.file === 'areas/port-wren.png').role, 'other');
});

test('mutant: the credits role off -> the hero and portrait roles go to other', () => {
  const f = mutate(SRC(), "row.role === 'hero' || row.role === 'portrait'", 'false', 'role');
  const r = plain(['--media', MEDIA], f);
  assert.notDeepEqual(r.digest.media, EXPECTED);
  assert.equal(r.digest.media.find((m) => m.file === 'hero.jpg').role, 'other');
});
