// Job BRAND-READ R1-R4: a client's brand colours read from their own site, offline and live, no AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { readBrand, fetchSite, Blocked, readImageBrand, combineReads, IMAGE_MIN_SHARE } from '../lib/brand-read.mjs';
import { decodePng, readImage } from '../lib/palette-fills.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TMP = process.env.BRAND_READ_TMP || os.tmpdir();   // temp folders are left for the system to clean
const FX = (n) => path.join(HERE, 'fixtures', 'brand-read', n);
const CLI = path.join(HERE, '..', 'brand-read.mjs');
const hexes = (r) => r.top.map((x) => x.hex);
const find = (r, hex) => r.top.find((x) => x.hex === hex);
const run = (args) => new Promise((resolve) => execFile(process.execPath, [CLI, ...args], { timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));

test('R1 a button colour comes first, ahead of a colour used more often', () => {
  const r = readBrand(FX('button'));
  assert.equal(r.top[0].hex, '#d94f1e');
  assert.equal(r.top[0].weight, 3);
  assert.equal(r.top[1].hex, '#2a6f97');
  assert.equal(r.top[1].weight, 2);   // used twice, once each: more uses than the button, less weight
  assert.equal(r.top[1].uses, 2);
  assert.deepEqual(r.top[0].where, ['.btn-primary']);
  assert.equal(r.top.length, 2);      // the white, the near-black and the grey shadow are dropped
});

test('R1 ground and fonts: paper by default or from body, fonts most used first', () => {
  assert.equal(readBrand(FX('button')).ground, 'paper');
  assert.equal(readBrand(FX('night')).ground, 'night');
  assert.equal(readBrand(FX('varchain')).ground, 'paper');   // no body rule: the default
  assert.deepEqual(readBrand(FX('button')).fonts, ['Lora', 'Georgia', 'Inter']);   // generic families are not fonts
});

test('R1 only greys, white and black: an empty list that says so', async () => {
  const r = readBrand(FX('greys'));
  assert.deepEqual(r.top, []);
  assert.match(r.note, /no brand colour/i);
  const cli = await run(['--dir', FX('greys')]);
  assert.equal(cli.code, 0);
  assert.match(cli.stdout, /no brand colour found/);
  const j = JSON.parse((await run(['--dir', FX('greys'), '--json'])).stdout);
  assert.deepEqual(j.brand, []);
});

test('R1 a var() chain counts for the colour it is declared as; a declared colour nobody uses does not count', () => {
  const r = readBrand(FX('varchain'));
  assert.equal(r.top[0].hex, '#1b7f5c');
  assert.equal(r.top[0].weight, 3);
  assert.deepEqual(r.top[0].where, ['.cta']);
  assert.ok(!hexes(r).includes('#c0392b'), 'the unused --unused colour must not show');
  assert.ok(!hexes(r).includes('#ff00ff'), 'a colour of the dark scheme only must not win');
  assert.equal(find(r, '#2966a3').weight, 2);   // hsl(210,60%,40%) on a heading
  assert.ok(find(r, '#008080'), 'a named colour');
  assert.ok(find(r, '#c81e5a'), 'rgb(var(--triplet)) is read through the variable');
});

test('R1 a :root[attr] block that the page\'s own <html> attributes select overrides the plain :root; one it does not select is left out', () => {
  const r = readBrand(FX('varchain'));
  assert.deepEqual(find(r, '#8a2be2').where, ['.pill']);   // <html data-v="2">
  assert.ok(!hexes(r).includes('#c2185b'), 'the plain :root value is overridden');
  assert.ok(!hexes(r).includes('#ff8800'), 'data-v="9" does not apply to this page');
});

test('R6 a css colour outside the css top 5 that the picture also found ranks with the colours both reads found', () => {
  const e = (hex, weight) => ({ hex, weight, uses: 1, where: ['.x'] });
  const css = { top: [e('#d94f1e', 9), e('#1b7f5c', 8), e('#8a2be2', 7), e('#c2185b', 6), e('#b8860b', 5)], all: [e('#d94f1e', 9), e('#1b7f5c', 8), e('#8a2be2', 7), e('#c2185b', 6), e('#b8860b', 5), e('#2a6fd7', 1)], ground: 'paper', fonts: [] };
  const r = combineReads(css, { fills: [{ hex: '#2c6cd8', share: 0.05 }], ground: 'paper' });
  assert.deepEqual(r.top.map((c) => c.hex), ['#2a6fd7', '#d94f1e', '#1b7f5c', '#8a2be2', '#c2185b']);
  assert.deepEqual(r.top[0].found, ['css', 'image']);
});

test('R1 an SVG logo (a file, or an inline svg beside a logo name) weighs x3; a decorative icon x1; script text is not read', () => {
  const r = readBrand(FX('logo'));
  assert.equal(find(r, '#6a1b9a').weight, 3);
  assert.match(find(r, '#6a1b9a').where[0], /logo\.svg/);
  assert.equal(find(r, '#0f7b8a').weight, 3);
  assert.equal(find(r, '#c2185b').weight, 1);
  assert.equal(find(r, '#b8860b').weight, 1);
  assert.ok(!hexes(r).includes('#ff0000'));
  assert.ok(!hexes(r).includes('#ffffff'));
});

test('R1 near-equal colours merge: weights and uses add, the heaviest member names the colour', () => {
  const r = readBrand(FX('merge'));
  assert.equal(r.top.length, 2);
  assert.equal(r.top[0].hex, '#d94f1e');
  assert.equal(r.top[0].weight, 8);   // 3 + 3 + 2
  assert.equal(r.top[0].uses, 3);
  assert.deepEqual(r.top[0].where, ['.btn', '.btn:hover', 'a']);
  assert.equal(r.top[1].hex, '#1b7f5c');
});

test('R1 the same input gives the same output; at most 5 colours', () => {
  const dir = fs.mkdtempSync(path.join(TMP, 'brand-read-top-'));
  const cols = ['#d94f1e', '#1b7f5c', '#2a6fd7', '#8a2be2', '#c2185b', '#b8860b', '#0f7b8a'];
  fs.writeFileSync(path.join(dir, 'a.css'), cols.map((c, i) => '.k' + i + '{border-color:' + c + '}').join('\n'));
  const a = readBrand(dir), b = readBrand(dir);
  assert.deepEqual(a, b);
  assert.equal(a.top.length, 5);
 
  assert.deepEqual(readBrand(FX('merge')), readBrand(FX('merge')));
});

test('R1 a link or junction inside the folder (a media folder) is never followed', () => {
  const real = fs.mkdtempSync(path.join(TMP, 'brand-read-real-')), home = fs.mkdtempSync(path.join(TMP, 'brand-read-home-'));
  fs.writeFileSync(path.join(real, 'x.css'), '.btn{background:#8a2be2}');
  fs.writeFileSync(path.join(home, 'y.css'), '.btn{background:#d94f1e}');
  fs.symlinkSync(real, path.join(home, 'media'), 'junction');
  assert.deepEqual(hexes(readBrand(home)), ['#d94f1e']);
});

test('R3 command line: --json gives brand (best first), ground, fonts and detail', async () => {
  const { code, stdout } = await run(['--dir', FX('button'), '--json']);
  assert.equal(code, 0);
  const j = JSON.parse(stdout);
  assert.deepEqual(j.brand, ['#d94f1e', '#2a6f97']);
  assert.equal(j.ground, 'paper');
  assert.deepEqual(j.fonts, ['Lora', 'Georgia', 'Inter']);
  assert.equal(j.detail[0].hex, '#d94f1e');
  const plain = await run(['--dir', FX('button')]);
  assert.match(plain.stdout, /#d94f1e/);
  assert.match(plain.stdout, /ground: paper/);
  assert.equal((await run([])).code, 1);
  assert.equal((await run(['--url', 'http://127.0.0.1:1/'])).code, 1);   // --url needs --save
});

// ---------------------------------------------------------------- live read, against a local server
function serve(routes) {
  const log = [];
  const srv = http.createServer((req, res) => {
    log.push({ method: req.method, url: req.url, headers: req.headers, at: Date.now() });
    const r = routes[req.url.split('?')[0]];
    if (!r) { res.writeHead(404); return res.end('no'); }
    const x = typeof r === 'function' ? r(req) : r;
    res.writeHead(x.status || 200, { 'content-type': x.type || 'text/html', ...(x.headers || {}) });
    res.end(x.body || '');
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ log, base: 'http://127.0.0.1:' + srv.address().port, close: () => new Promise((ok) => srv.close(ok)) })));
}
const css = fs.readFileSync(path.join(FX('button'), 'style.css'), 'utf8');
const scratch = () => fs.mkdtempSync(path.join(TMP, 'brand-read-live-'));

test('R2 live: one page, its sheets and its svg logo, saved, then read; GET only, no cookie, generic client name, spaced', async () => {
  const s = await serve({
    '/': { body: '<html><head><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/two.css"></head><body><a class="logo"><img src="/mark.svg" class="logo"></a></body></html>' },
    '/style.css': { type: 'text/css', body: css }, '/two.css': { type: 'text/css', body: 'p{margin:0}' },
    '/mark.svg': { type: 'image/svg+xml', body: '<svg><path fill="#6a1b9a"/></svg>' },
  });
  const dir = scratch();
  try {
    const saved = await fetchSite(s.base + '/', dir, { gapMs: 60 });
    assert.equal(saved.files.length, 4);
    assert.deepEqual(s.log.map((x) => x.method), ['GET', 'GET', 'GET', 'GET']);
    for (const x of s.log) {
      assert.equal(x.headers.cookie, undefined);
      assert.match(x.headers['user-agent'], /^[A-Za-z0-9._\/ -]+$/);   // a client name only: no address, no link, no contact
    }
    for (let i = 1; i < s.log.length; i++) assert.ok(s.log[i].at - s.log[i - 1].at >= 55, 'requests are spaced: ' + (s.log[i].at - s.log[i - 1].at) + ' ms');
    const r = readBrand(dir);
    assert.equal(find(r, '#d94f1e').weight, 3);   // the button of the saved sheet
    assert.equal(find(r, '#6a1b9a').weight, 3);   // the saved svg logo
  } finally { await s.close(); }
});

test('R2 live: at most 8 files, and the default spacing is one second', async () => {
  const routes = { '/': { body: '<html><head>' + Array.from({ length: 12 }, (_, i) => '<link rel="stylesheet" href="/s' + i + '.css">').join('') + '</head></html>' } };
  for (let i = 0; i < 12; i++) routes['/s' + i + '.css'] = { type: 'text/css', body: '.a' + i + '{color:#d94f1e}' };
  const s = await serve(routes), dir = scratch();
  try {
    await fetchSite(s.base + '/', dir, { gapMs: 0 });
    assert.equal(s.log.length, 8);
    assert.equal(fs.readdirSync(dir).length, 8);
  } finally { await s.close(); }
  const t = await serve({ '/': { body: '<link rel="stylesheet" href="/a.css">' }, '/a.css': { type: 'text/css', body: 'a{color:red}' } }), d2 = scratch();
  try {
    await fetchSite(t.base + '/', d2);
    assert.ok(t.log[1].at - t.log[0].at >= 990, 'one second apart: ' + (t.log[1].at - t.log[0].at));
  } finally { await t.close(); }
});

test('R2 live: a file over 2 MB is cut at 2 MB', async () => {
  const s = await serve({ '/': { body: '<link rel="stylesheet" href="/big.css">' }, '/big.css': { type: 'text/css', body: 'a{color:#d94f1e}\n' + ' '.repeat(3 * 1024 * 1024) } }), dir = scratch();
  try {
    await fetchSite(s.base + '/', dir, { gapMs: 0 });
    const size = fs.statSync(path.join(dir, fs.readdirSync(dir).find((n) => n.endsWith('.css')))).size;
    assert.equal(size, 2 * 1024 * 1024);
  } finally { await s.close(); }
});

test('R2 live: a 429 stops at once (nothing after it is asked, nothing retried); a 403 on the page the same', async () => {
  let n = 0;
  const s = await serve({
    '/': { body: '<link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="/b.css"><link rel="stylesheet" href="/c.css">' },
    '/a.css': { type: 'text/css', body: 'a{color:red}' }, '/b.css': () => { n++; return { status: 429, body: 'slow down' }; }, '/c.css': { type: 'text/css', body: 'a{color:red}' },
  });
  const dir = scratch();
  try {
    await assert.rejects(fetchSite(s.base + '/', dir, { gapMs: 0 }), (e) => e instanceof Blocked && e.status === 429 && e.host === '127.0.0.1');
    assert.equal(n, 1);
    assert.ok(!s.log.some((x) => x.url === '/c.css'));
    const cli = await run(['--url', s.base + '/', '--save', dir]);
    assert.equal(cli.code, 2);
    assert.equal((cli.stdout + cli.stderr).trim(), 'brand-read: BLOCKED 429 127.0.0.1');
  } finally { await s.close(); }
  const w = await serve({ '/': { status: 403, body: 'no' } }), d3 = scratch();
  try {
    const cli = await run(['--url', w.base + '/', '--save', d3]);
    assert.equal(cli.code, 2);
    assert.equal((cli.stdout + cli.stderr).trim(), 'brand-read: BLOCKED 403 127.0.0.1');
    assert.equal(w.log.length, 1);
  } finally { await w.close(); }
});

test('R2 live: a redirect to a host the page does not link is refused; a sheet on a linked host is read', async () => {
  const other = await serve({ '/x.css': { type: 'text/css', body: '.q{background:#2a6fd7}' } });
  const otherUrl = other.base.replace('127.0.0.1', 'localhost');
  const s = await serve({
    '/go': { status: 302, headers: { location: otherUrl + '/x.css' } },
    '/': { body: '<link rel="stylesheet" href="' + otherUrl + '/x.css">' },
  });
  const dir = scratch(), d2 = scratch();
  try {
    await assert.rejects(fetchSite(s.base + '/go', dir, { gapMs: 0 }), /redirect/i);
    assert.equal(other.log.length, 0, 'nothing is asked of the host the page did not link');
    await fetchSite(s.base + '/', d2, { gapMs: 0 });
    assert.equal(other.log.length, 1);   // a stylesheet host the page itself links
  } finally { await s.close(); await other.close(); }
});

// ---------------------------------------------------------------- R6 the picture read
// a PNG made here: fn(x, y) -> [r, g, b] or [r, g, b, a]; colour type 2 (rgb), 6 (rgba) or 3 (palette: fn gives the index and pal the colours); rows use the five filters in turn
function png(w, h, fn, { type = 2, pal = null } = {}) {
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4, 3: 1 }[type], rows = [];
  let prev = Buffer.alloc(w * bpp);
  for (let y = 0; y < h; y++) {
    const cur = Buffer.alloc(w * bpp);
    for (let x = 0; x < w; x++) { const p = fn(x, y); for (let k = 0; k < bpp; k++) cur[x * bpp + k] = p[k]; }
    const f = y % 5, out = Buffer.alloc(1 + cur.length);
    out[0] = f;
    for (let x = 0; x < cur.length; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let pr = 0;
      if (f === 1) pr = a; else if (f === 2) pr = b; else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[1 + x] = (cur[x] - pr) & 255;
    }
    rows.push(out); prev = cur;
  }
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = type;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), ...(pal ? [chunk('PLTE', Buffer.from(pal.flat()))] : []), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const save = (name, buf) => { const f = path.join(TMP, 'brand-read-' + process.pid + '-' + name + '.png'); fs.writeFileSync(f, buf); return f; };
// a made-up page: white, grey text rows, a 60x20 button of #d94f1e with a blurred edge, a 40x10 bar of #2a6f97
const pagePng = (type = 2) => png(300, 200, (x, y) => {
  let p = [255, 255, 255];
  if (y % 20 < 4 && x > 20 && x < 200) p = [51, 51, 51];
  if (x >= 100 && x < 160 && y >= 120 && y < 140) p = [217, 79, 30];
  if (x === 99 && y >= 120 && y < 140) p = [236, 167, 142];   // anti-aliased edge: a blend, many different values
  if (x >= 200 && x < 240 && y >= 20 && y < 30) p = [42, 111, 151];
  return type === 6 ? [...p, 255] : p;
}, { type });

test('R6 the picture read: the accent fill of a page-like picture (one per hue family, snapped to 4 as the farm does), greys and white skipped', () => {
  const r = readImage(save('page', pagePng()));
  assert.deepEqual(r.fills.map((f) => f.hex), ['#d85020', '#287098']);
  assert.equal(r.fills[0].share, 0.0203);   // 1200 + 20 edge pixels of 60000: the whole hue family
  assert.equal(r.fills[1].share, 0.0067);
  assert.equal(r.dominant, '#ffffff');
  assert.equal(readImageBrand(save('page2', pagePng())).ground, 'paper');
});

test('R6 the decoder reads rgba (a transparent surround is no colour), palette pictures and all five filters; a night page is night', () => {
  const a = readImage(save('rgba', pagePng(6)));
  assert.deepEqual(a.fills.map((f) => f.hex), ['#d85020', '#287098']);
  const logo = png(40, 40, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? [106, 27, 154, 255] : [255, 0, 0, 0]), { type: 6 });
  const l = readImage(save('logo', logo));
  assert.deepEqual(l.fills.map((f) => f.hex), ['#681c98']);       // 106/4 = 26.5 goes to the even 26, as Python's round() does; the hidden red of the surround is not read
  assert.equal(l.fills[0].share, 0.25);
  const pal = png(20, 20, (x, y) => [x < 10 && y < 10 ? 1 : 0], { type: 3, pal: [[255, 255, 255], [27, 127, 92]] });
  assert.deepEqual(readImage(save('pal', pal)).fills.map((f) => f.hex), ['#1c805c']);
  const night = png(50, 50, (x, y) => (x < 10 && y < 10 ? [224, 160, 48] : [16, 20, 24]));
  assert.equal(readImageBrand(save('night', night)).ground, 'night');
  assert.throws(() => decodePng(Buffer.from('not a png at all, not a png at all, not a png')), /not a PNG/);
});

test('R6 a picture of greys only gives no colour, in grey types too (a dark one is night)', () => {
  assert.equal(readImageBrand(save('g0', png(8, 8, () => [240], { type: 0 }))).ground, 'paper');
  assert.equal(readImageBrand(save('g4', png(8, 8, () => [240, 255], { type: 4 }))).ground, 'paper');
  assert.deepEqual(readImageBrand(save('g4b', png(8, 8, () => [20, 255], { type: 4 }))).fills, []);
  const r = readImageBrand(save('grey', png(50, 50, (x, y) => [x * 5, x * 5, x * 5])));
  assert.deepEqual(r.fills, []);
});

test('R6 both reads: a colour both found ranks first and says so; then css only; then picture only', () => {
  const css = readBrand(FX('button'));   // css: orange (weight 3), blue (weight 2)
  const blueOnly = png(100, 100, (x, y) => (x < 30 && y < 30 ? [42, 111, 151] : x > 80 && y > 80 ? [27, 127, 92] : [250, 250, 250]));
  const r = combineReads(css, readImageBrand(save('blue', blueOnly)));
  assert.deepEqual(r.top.map((c) => [c.hex, c.found.join('+')]), [['#2a6f97', 'css+image'], ['#d94f1e', 'css'], ['#1c805c', 'image']]);
  assert.equal(r.top[0].hex, '#2a6f97');    // the css hex is kept when both found it
  assert.equal(r.top[0].weight, 2);
  assert.ok(r.top[0].share > 0);
  assert.deepEqual(combineReads(null, readImageBrand(save('blue2', blueOnly))).top.map((c) => c.found.join('+')), ['image', 'image']);
});

test('R6 command line: --image alone, --image with --dir, and a file that is no picture', async () => {
  const f = save('cli', pagePng());
  const one = JSON.parse((await run(['--image', f, '--json'])).stdout);
  assert.deepEqual(one.brand, ['#d85020']);   // the 0.67% bar is under the share floor (R4)
  assert.deepEqual(one.detail.map((d) => d.found), [['image']]);
  const both = JSON.parse((await run(['--dir', FX('button'), '--image', f, '--json'])).stdout);
  assert.deepEqual(both.brand, ['#d94f1e', '#2a6f97']);
  assert.deepEqual(both.detail.map((d) => d.found), [['css', 'image'], ['css']]);
  assert.match((await run(['--dir', FX('button'), '--image', f])).stdout, /found: css\+image/);
  const bad = path.join(TMP, 'brand-read-' + process.pid + '-bad.png');
  fs.writeFileSync(bad, 'nope nope nope nope nope nope nope nope nope nope');
  const r = await run(['--image', bad]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /not a PNG/);
});

// ---------------------------------------------------------------- SECOND-BAND R4: a photo colour is not a brand colour
// the farm's own floors (tools/palette.py: fills() 0.1%, extract() 0.2%) keep a plant (0.10%) and a portrait's backdrop (1.20%) that a real page gave as the brand colour;
// the floor here is chosen from measurements: the signal baseline home capture gives #101844 at 4.98% and #f0b43c at 3.52%, those two photo colours 0.10% and 1.20%
// (the geometric middle of 1.20% and 3.52% is 2.05%)
const W4 = 400, H4 = 250;   // 100000 pixels: one pixel is 0.001%
const blockPng = (blocks) => png(W4, H4, (x, y) => { let end = 0; for (const [px, c] of blocks) { end += px; if (y * W4 + x < end) return c; } return [250, 250, 250]; });
// each block is px pixels in reading order, one after the other: its share is px / 100000
test('R4 the floor is chosen between the photo colours and the baseline colours', () => {
  assert.ok(IMAGE_MIN_SHARE > 0.012 && IMAGE_MIN_SHARE < 0.0352, 'the floor ' + IMAGE_MIN_SHARE);
});
test('R4 a chromatic colour under the share floor is not returned; the result says no brand colour was found in the picture', () => {
  for (const [what, rgb, px] of [['a plant at 0.10%', [24, 60, 16], 100], ['a portrait backdrop at 1.20%', [72, 20, 0], 1200], ['just under the floor', [24, 60, 16], Math.round(IMAGE_MIN_SHARE * 100000) - 50]]) {
    const f = save('floor-' + px, blockPng([[px, rgb]]));
    assert.equal(readImage(f).fills.length, 1, what + ': the farm method still finds it');
    const r = readImageBrand(f);
    assert.deepEqual(r.fills, [], what);
    assert.match(r.note, /^no brand colour found in the picture: only greys, white, black and colours under 2% of it$/, what);
    assert.deepEqual(combineReads(null, r).top, [], what + ': nothing reaches the candidate list');
    assert.match(combineReads(null, r).note, /^no brand colour found in the picture/);
  }
  const at = readImageBrand(save('floor-at', blockPng([[Math.round(IMAGE_MIN_SHARE * 100000), [24, 60, 16]]])));
  assert.equal(at.fills.length, 1, 'at the floor it is returned'); assert.equal(at.note, '');
});
test('R4 the baseline home colours (a navy at 4.98%, a gold at 3.52%) are still returned, with a photo colour at 0.10% beside them', () => {
  const r = readImageBrand(save('baseline', blockPng([[4980, [16, 24, 68]], [3520, [240, 180, 60]], [100, [24, 60, 16]]])));
  assert.deepEqual(r.fills.map((x) => x.hex), ['#101844', '#f0b43c']);
  assert.deepEqual(r.fills.map((x) => x.share), [0.0498, 0.0352]); assert.equal(r.note, '');
});
test('R4 on the command line a picture with only a photo colour gives no brand colour', async () => {
  const f = save('cli-photo', blockPng([[1200, [72, 20, 0]]]));
  const r = await run(['--image', f]);
  assert.equal(r.code, 0); assert.match(r.stdout, /^no brand colour found: only greys, white and black \(or nothing\) in the image$/m);
  assert.deepEqual(JSON.parse((await run(['--image', f, '--json'])).stdout).brand, []);
});
