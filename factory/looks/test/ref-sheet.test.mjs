// ref-sheet: a reference (a made picture pair and a made page, both with known values) is measured into one design sheet.
// The page tests need a browser (Playwright from the render-gate install); without one they report SKIPPED, never passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(here, '..', 'ref-sheet.mjs');
const PAGE = path.join(here, 'fixtures', 'ref-page');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ref-sheet-'));
const run = (args) => new Promise((ok) => execFile(process.execPath, [CLI, ...args], { timeout: 400000 }, (e, stdout, stderr) => ok({ code: e ? (e.code ?? 1) : 0, out: stdout + stderr })));
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'design-sheet.json'), 'utf8'));
const within = (got, want, px, what) => assert.ok(typeof got === 'number' && Math.abs(got - want) <= px, what + ': ' + got + ' is not within ' + px + ' of ' + want);
const COLOURS = { page: '#f6f3ec', card: '#ffffff', ink: '#1f2a24', softInk: '#5d6b62', accent: '#b4531f', dark: '#17251d', line: '#d9d3c4' };

// ------------------------------------------------------------ the made picture pair
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function canvas(w, h, ground) {
  const px = Buffer.alloc(w * h * 3);
  const box = (x, y, bw, bh, hex) => { const c = rgb(hex); for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) px.set(c, (j * w + i) * 3); };
  box(0, 0, w, h, ground);
  // a photo: every pixel another colour
  const photo = (x, y, bw, bh) => { for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) px.set([(i * 7 + j * 13) % 256, (i * 3 + j * 5) % 256, (i * 11 + j) % 256], (j * w + i) * 3); };
  // a line of text: 2 px strokes every 6 px, as high as its letters
  const text = (x, y, tw, th, hex) => { for (let i = 0; i + 2 <= tw; i += 6) box(x + i, y, 2, th, hex); };
  return { w, h, px, box, text, photo };
}
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function writePng(file, { w, h, px }) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1)); for (let y = 0; y < h; y++) px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
// Five sections by ground colour: nav, hero, three cards (a 1px line above them), dark band, footer. A bar stands for a line of text: its height
// is a letter height, so a font size is height / 0.72 (46 -> 64, 32 -> 44, 24 -> 33, 20 -> 28, 16 -> 22, 14 -> 19, 12 -> 17).
function desktopPicture() {
  const c = canvas(1440, 1560, '#f6f3ec');
  c.box(0, 0, 1440, 80, '#ffffff'); c.text(120, 34, 160, 12, '#1f2a24'); c.text(1100, 34, 220, 12, '#1f2a24');
  c.text(120, 180, 600, 46, '#1f2a24'); c.text(120, 260, 500, 12, '#1f2a24'); c.text(120, 286, 460, 12, '#1f2a24'); c.box(120, 340, 180, 48, '#b4531f'); c.photo(840, 160, 480, 400);
  c.box(0, 640, 1440, 1, '#d9d3c4');
  c.text(120, 700, 400, 32, '#1f2a24');
  for (const x of [120, 520, 920]) { c.box(x, 780, 360, 240, '#ffffff'); c.text(x + 24, 820, 200, 16, '#1f2a24'); for (let k = 0; k < 4; k++) c.text(x + 24, 870 + k * 26, 280, 12, '#5d6b62'); }
  c.box(0, 1100, 1440, 300, '#17251d'); c.text(520, 1190, 400, 32, '#f6f3ec'); c.text(570, 1260, 300, 12, '#f6f3ec');
  c.box(0, 1400, 1440, 160, '#e9e4d6'); c.text(120, 1470, 420, 12, '#5d6b62');
  return c;
}
function phonePicture() {
  const c = canvas(390, 2040, '#f6f3ec');
  c.box(0, 0, 390, 64, '#ffffff'); c.text(20, 26, 120, 12, '#1f2a24');
  c.text(20, 120, 300, 24, '#1f2a24'); c.text(20, 170, 340, 12, '#1f2a24'); c.text(20, 196, 300, 12, '#1f2a24'); c.box(20, 240, 180, 48, '#b4531f'); c.photo(20, 320, 350, 240);
  c.box(0, 640, 390, 1, '#d9d3c4');
  c.text(20, 690, 250, 20, '#1f2a24');
  for (const y of [750, 1010, 1270]) { c.box(20, y, 350, 230, '#ffffff'); c.text(44, y + 30, 180, 14, '#1f2a24'); for (let k = 0; k < 4; k++) c.text(44, y + 80 + k * 26, 280, 12, '#5d6b62'); }
  c.box(0, 1560, 390, 300, '#17251d'); c.text(70, 1650, 250, 20, '#f6f3ec'); c.text(85, 1710, 220, 12, '#f6f3ec');
  c.box(0, 1860, 390, 180, '#e9e4d6'); c.text(20, 1940, 300, 12, '#5d6b62');
  return c;
}
const pics = { desktop: path.join(tmp, 'd.png'), phone: path.join(tmp, 'p.png') };
writePng(pics.desktop, desktopPicture()); writePng(pics.phone, phonePicture());
const picArgs = (out) => ['--desktop', pics.desktop, '--phone', pics.phone, '--out', out];

test('picture pair: sections counted, colours exact, columns and sizes measured', async () => {
  const out = path.join(tmp, 'pic');
  const r = await run(picArgs(out));
  assert.equal(r.code, 0, r.out);
  const s = read(out);
  assert.deepEqual(s.tokens.color, COLOURS);
  assert.deepEqual(s.pageTypes.home, ['nav', 'hero', 'grid', 'band', 'footer']);
  assert.deepEqual(s.kinds.grid.measured.columns, [1, 3]);
  assert.deepEqual(s.kinds.band.measured.align, ['center', 'center']);
  assert.deepEqual(s.kinds.grid.measured.align[1], 'left');
  assert.deepEqual(s.kinds.hero.measured.media, [1, 1]);
  assert.deepEqual(s.kinds.grid.measured.media, [0, 0]);
  within(s.kinds.band.measured.height[1], 300, 1, 'band height');
  // letter height / 0.72: about 1 in 10
  within(s.tokens.type.sizes.hero[0], 34, 2, 'hero phone'); within(s.tokens.type.sizes.hero[1], 64, 3, 'hero desktop');
  within(s.tokens.type.sizes.title[1], 44, 3, 'title desktop'); within(s.tokens.type.sizes.body[1], 17, 1, 'body desktop');
  assert.equal(s.reference.kind, 'image');
  assert.deepEqual(s.reference.widths, [390, 1440]);
});

test('picture pair: what a picture cannot tell is null with a reason, never guessed', async () => {
  const out = path.join(tmp, 'pic-null');
  assert.equal((await run(picArgs(out))).code, 0);
  const s = read(out);
  assert.deepEqual(s.tokens.type.face, { display: null, text: null });
  assert.deepEqual(s.tokens.motion, { hover: null, enter: null, shift: null });
  const why = Object.fromEntries(s.notMeasured.map((n) => [n.field, n.why]));
  for (const f of ['tokens.type.face', 'tokens.type.weights', 'tokens.motion', 'tokens.shadow', 'tokens.radius']) assert.ok(why[f] && why[f].length > 10, 'no reason for ' + f);
});

test('three lists: never take holds words, photos, logo; take is proposed; beat says not written yet until a read is given', async () => {
  const out = path.join(tmp, 'pic-lists');
  assert.equal((await run(picArgs(out))).code, 0);
  const s = read(out);
  assert.match(s.lists.neverTake.join(' | '), /words/); assert.match(s.lists.neverTake.join(' | '), /photos/); assert.match(s.lists.neverTake.join(' | '), /logo/);
  assert.ok(s.lists.take.length >= 3, 'take: ' + JSON.stringify(s.lists.take));
  assert.deepEqual(s.lists.beat, ['not written yet']);
  const read1 = path.join(tmp, 'beat.txt'); fs.writeFileSync(read1, 'by: a person, 2026-12-22\n- centre the header on phones\n- give the cards one size\n');
  const out2 = path.join(tmp, 'pic-beat');
  assert.equal((await run([...picArgs(out2), '--beat', read1])).code, 0);
  assert.deepEqual(read(out2).lists.beat, ['centre the header on phones (read by a person, 2026-12-22)', 'give the cards one size (read by a person, 2026-12-22)']);
  fs.writeFileSync(read1, '- no author line\n');
  const bad = await run([...picArgs(path.join(tmp, 'pic-beat-bad')), '--beat', read1]);
  assert.equal(bad.code, 2, bad.out);
});

test('the same pictures give the same sheet twice', async () => {
  const a = path.join(tmp, 'twice-a'), b = path.join(tmp, 'twice-b');
  assert.equal((await run(picArgs(a))).code, 0); assert.equal((await run(picArgs(b))).code, 0);
  for (const f of ['design-sheet.json', 'sheet.html']) assert.equal(fs.readFileSync(path.join(a, f), 'utf8'), fs.readFileSync(path.join(b, f), 'utf8'), f);
});

test('format check: a whole sheet passes, a missing field is refused', async () => {
  const out = path.join(tmp, 'fmt');
  assert.equal((await run(picArgs(out))).code, 0);
  const file = path.join(out, 'design-sheet.json');
  const ok = await run(['--check', file]); assert.equal(ok.code, 0, ok.out);
  for (const drop of [(s) => delete s.lists.neverTake, (s) => delete s.tokens.type.sizes, (s) => delete s.notMeasured, (s) => delete s.pageTypes, (s) => delete s.kinds.hero.variants]) {
    const s = read(out); drop(s);
    const f = path.join(tmp, 'broken.json'); fs.writeFileSync(f, JSON.stringify(s));
    const r = await run(['--check', f]); assert.equal(r.code, 1, r.out); assert.match(r.out, /missing/);
  }
  // a null without a reason is a gap too
  const s = read(out); s.notMeasured = s.notMeasured.filter((n) => n.field !== 'tokens.motion');
  const f = path.join(tmp, 'noreason.json'); fs.writeFileSync(f, JSON.stringify(s));
  const r = await run(['--check', f]); assert.equal(r.code, 1, r.out); assert.match(r.out, /tokens\.motion/);
});

test('the copy guard finds a sentence of the reference in what would be written, and passes our own words', async () => {
  const { copied } = await import('../lib/ref-sheet.mjs');
  const words = ['Each bench is cut, joined and oiled by two people.', 'Plan a visit'];
  assert.equal(copied(words, '{"a":"EACH  BENCH is cut, joined and\\noiled by two people."}'.replace('\\n', ' ')).length, 1);
  assert.equal(copied(words, 'Plan a visit', 'Section order: nav, hero').length, 0);
});

test('a thin even stripe inside a full-width photo does not cut it in two', async () => {
  const { measurePicture } = await import('../lib/ref-picture.mjs');
  const c = canvas(390, 1000, '#f6f3ec');
  c.photo(0, 300, 390, 400); c.box(0, 500, 390, 2, '#1f2a24');
  const file = path.join(tmp, 'stripe.png'); writePng(file, c);
  assert.deepEqual(measurePicture(file, 390).sections.map((s) => s.key), ['#f6f3ec', 'photo', '#f6f3ec']);
});

test('a shape whose weight sits in its top row is not read as 1 px type', async () => {
  const { measurePicture } = await import('../lib/ref-picture.mjs');
  const c = canvas(390, 200, '#f6f3ec');
  c.box(20, 80, 200, 1, '#1f2a24'); for (const x of [20, 120, 219]) c.box(x, 81, 1, 9, '#1f2a24');
  const file = path.join(tmp, 'ticks.png'); writePng(file, c);
  assert.equal(measurePicture(file, 390).sizes.body, null);
});

test('review: letters under 11 px in a picture are not measured, with the reason', async () => {
  const a = desktopPicture(), b = phonePicture();
  a.text(120, 1510, 420, 7, '#5d6b62'); b.text(20, 1990, 300, 7, '#5d6b62');
  const d = path.join(tmp, 'tiny-d.png'), p = path.join(tmp, 'tiny-p.png'), out = path.join(tmp, 'tiny');
  writePng(d, a); writePng(p, b);
  const r = await run(['--desktop', d, '--phone', p, '--out', out]); assert.equal(r.code, 0, r.out);
  const s = read(out);
  assert.equal((s.tokens.type.sizes.small || []).find((v) => v !== null), undefined, 'small: ' + JSON.stringify(s.tokens.type.sizes.small));
  assert.match(s.notMeasured.find((n) => n.field === 'tokens.type.sizes.small').why, /under 11 px/);
});

test('review: a picture with full-width photos says its sections are not certain, and proposes none as fact', async () => {
  const a = desktopPicture(), b = phonePicture();
  a.photo(0, 1100, 1440, 300); b.photo(0, 1560, 390, 300);
  const d = path.join(tmp, 'photo-d.png'), p = path.join(tmp, 'photo-p.png'), out = path.join(tmp, 'photo'), sure = path.join(tmp, 'sure');
  writePng(d, a); writePng(p, b);
  const r = await run(['--desktop', d, '--phone', p, '--out', out]); assert.equal(r.code, 0, r.out);
  const s = read(out), SAYS = /sections not certain, a person merges them/, row = (f) => (s.notMeasured.find((n) => n.field === f) || {}).why;
  assert.match(r.out, SAYS); assert.doesNotMatch(r.out, /\d+ sections \(/);
  assert.match(row('pageTypes.home') || '', SAYS);
  assert.match(fs.readFileSync(path.join(out, 'sheet.html'), 'utf8').split('<h2>Sections</h2>')[1].slice(0, 200), SAYS);
  assert.doesNotMatch(s.lists.take.join('|'), /Section order|Layout of|Section padding/);
  // what was picked by those bands is not a measure either; the reading goes in the reason
  assert.equal(s.tokens.section, null); assert.equal(s.tokens.type.sizes.hero, null); assert.equal(s.tokens.type.sizes.title, null);
  assert.match(row('tokens.type.sizes.hero'), /a person confirms/);
  // a null inside a section has its reason, and the check asks for it
  const [name] = Object.entries(s.kinds).find(([, k]) => k.measured.align.includes(null) && !k.measured.height.includes(null));
  assert.ok(row('kinds.' + name + '.measured.align'), 'no reason for the null align of ' + name);
  s.notMeasured = s.notMeasured.filter((n) => n.field !== 'kinds.' + name + '.measured.align');
  const f = path.join(tmp, 'kind-noreason.json'); fs.writeFileSync(f, JSON.stringify(s));
  const c = await run(['--check', f]); assert.equal(c.code, 1, c.out); assert.match(c.out, /measured\.align/);
  // a band that only one of the two pictures shows is the same doubt
  const e = phonePicture(), lone = path.join(tmp, 'lone-p.png'); e.box(0, 1560, 390, 300, '#f6f3ec'); writePng(lone, e);
  const one = await run(['--desktop', pics.desktop, '--phone', lone, '--out', path.join(tmp, 'lone')]); assert.equal(one.code, 0, one.out); assert.match(one.out, SAYS);
  // the made pair has no such photo: its sections are stated
  const ok = await run(picArgs(sure)); assert.doesNotMatch(ok.out, SAYS); assert.match(ok.out, /5 sections \(/);
});

test('a missing input is a usage error', async () => {
  const r = await run(['--desktop', pics.desktop, '--out', path.join(tmp, 'x')]);
  assert.equal(r.code, 2, r.out); assert.match(r.out, /usage/);
});

// ------------------------------------------------------------ the made page, over http
const browserReason = await (async () => {
  try { const { lib } = await import('../../../tools/design-engine/lib/browser.mjs'); await (await lib.launch()).close(); return false; }
  catch (e) { return 'SKIPPED: no browser (' + String(e.message).split('\n')[0].slice(0, 120) + ')'; }
})();
async function served(dir, fn) {
  const { serve } = await import('../../../skills/programmatic-enterprise-web-performance/scripts/lib-shots.mjs');
  const { server, port } = await serve(path.resolve(dir));
  try { return await fn('http://127.0.0.1:' + port + '/index.html'); } finally { server.close(); server.closeAllConnections?.(); }
}
// every sentence, heading and button label of the made page
const WORDS = [...fs.readFileSync(path.join(PAGE, 'index.html'), 'utf8').split('<body>')[1].matchAll(/>([^<>\n]{8,})</g)].map((m) => m[1]);

test('made page: values within 1 px, colours exact, sections counted, no sentence of the page in the sheet, same twice', { skip: browserReason }, async () => {
  const out = path.join(tmp, 'page'), out2 = path.join(tmp, 'page2');
  await served(PAGE, async (url) => {
    const r = await run(['--ref', url, '--out', out]); assert.equal(r.code, 0, r.out);
    const r2 = await run(['--ref', url, '--out', out2]); assert.equal(r2.code, 0, r2.out);
  });
  const s = read(out);
  assert.equal(fs.readFileSync(path.join(out, 'design-sheet.json'), 'utf8').replace(/127\.0\.0\.1:\d+/g, ''), fs.readFileSync(path.join(out2, 'design-sheet.json'), 'utf8').replace(/127\.0\.0\.1:\d+/g, ''));
  assert.deepEqual(s.tokens.color, COLOURS);
  assert.deepEqual(s.tokens.type.face, { display: 'Georgia', text: 'Verdana' });
  const want = { hero: [34, 64], title: [28, 44], card: [19, 22], body: [16, 17], small: [14, 14] };
  for (const [role, [ph, dt]] of Object.entries(want)) { within(s.tokens.type.sizes[role][0], ph, 1, role + ' phone'); within(s.tokens.type.sizes[role][1], dt, 1, role + ' desktop'); }
  assert.deepEqual(s.tokens.type.weights, { text: 400, label: 600, title: 700 });
  assert.deepEqual(s.tokens.section, [48, 96]);
  assert.deepEqual(s.tokens.radius, { control: '999px', card: '16px', frame: '24px' });
  assert.match(s.tokens.shadow, /0px 8px 24px/);
  assert.equal(s.tokens.motion.hover, '200ms cubic-bezier(0.22,1,0.36,1)');
  assert.equal(s.tokens.motion.enter, '400ms cubic-bezier(0.22,1,0.36,1)');
  assert.equal(s.tokens.motion.shift, null);
  assert.deepEqual(s.pageTypes.home, ['nav', 'hero', 'grid', 'band', 'footer']);
  assert.deepEqual(s.kinds.grid.measured.columns, [1, 3]);
  assert.deepEqual(s.kinds.hero.measured.columns, [1, 2]);
  assert.deepEqual(s.kinds.hero.measured.media, [1, 1]);
  assert.deepEqual(s.kinds.band.measured.align, ['center', 'center']);
  assert.equal(s.reference.kind, 'url');
  assert.ok(WORDS.length >= 12, 'fixture words: ' + WORDS.length);
  const all = fs.readFileSync(path.join(out, 'design-sheet.json'), 'utf8') + fs.readFileSync(path.join(out, 'sheet.html'), 'utf8');
  for (const w of WORDS) assert.ok(!all.includes(w), 'the sheet copies the reference: ' + w);
  for (const f of ['shot-phone.png', 'shot-desktop.png']) assert.ok(fs.statSync(path.join(out, f)).size > 1000, f);
});

test('review: a live page: no entrance is claimed that was not seen, type under 11 px is not written, a coloured wrapper is the page colour', { skip: browserReason }, async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'plain-')), out = path.join(tmp, 'plain-out');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta name="viewport" content="width=device-width"><style>*{margin:0}#root{background:#f6f3ec}section{padding:64px 24px;min-height:300px;color:#1f2a24;font:16px Verdana}small{font-size:10px}</style><div id="root"><section><h1>Oak benches</h1><p>Benches made by two people in one shed.</p></section><section><h2>Visit</h2><p>Open on most mornings.</p><small>Closed in the snow</small></section></div>');
  await served(dir, async (url) => { const r = await run(['--ref', url, '--out', out]); assert.equal(r.code, 0, r.out); });
  const s = read(out), why = (f) => (s.notMeasured.find((n) => n.field === f) || {}).why || '';
  assert.deepEqual([s.tokens.color.page, s.tokens.motion.enter, s.tokens.type.sizes.small], ['#f6f3ec', null, null]);
  assert.match(why('tokens.motion.enter'), /script/); assert.match(why('tokens.type.sizes.small'), /under 11 px/);
});

test('a robot check stops the read', { skip: browserReason }, async () => {
  const dir = fs.mkdtempSync(path.join(tmp, 'robot-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<title>Check</title><p>Please verify you are human</p>');
  await served(dir, async (url) => {
    const out = path.join(tmp, 'robot-out');
    const r = await run(['--ref', url, '--out', out]);
    assert.equal(r.code, 2, r.out); assert.match(r.out, /BLOCKED/); assert.ok(!fs.existsSync(path.join(out, 'design-sheet.json')));
  });
});
