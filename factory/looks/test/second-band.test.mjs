// Job SECOND-BAND R0-R3: a client's second colour is the band (the deep sections, the footer, the logo tile); a palette made without a second colour does not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as L from '../lib/look.mjs';
import * as D from '../lib/derive.mjs';

const fnd = D.readFoundations();
const SIG = L.readRecipes().recipes.signal;   // the signal recipe's facets (its palette is the kit's own; an own look brings its own)
const mk = (name, palette) => ({ name, palette, type: SIG.type, shape: SIG.shape, depth: SIG.depth, density: SIG.density });
const sha = (r) => crypto.createHash('sha256').update(JSON.stringify({ decls: r.decls, moved: r.moved, warnings: r.warnings })).digest('hex');
const get = (r, k) => new Map(r.decls).get(k);
const near = (a, b, t, what) => assert.ok(Math.abs(a - b) <= t, what + ': ' + a + ' vs ' + b);
const KEYS = ['--ds-bg-inverse', '--ds-text-inverse-soft', '--ds-text-accent-on-band', '--ds-border-focus-on-inverse', '--ds-bg-highlight', '--ds-status-new'];

// ---------------------------------------------------------------- R0 a palette without a second colour is byte-the-same as before this job
// [brand, ground, the six roles, moved count, warning count, sha256 of {decls, moved, warnings}] taken from derivePalette() BEFORE the edit (492 inputs recorded; these are a sample)
const BEFORE = [
  ["#9c1c2b", "paper", ["#270c0d","#a09190","#d8575b","#d8575b","#9c1c2b","#9c1c2b"], 2, 0, 'ad5d7b31af3388e5bb2498f80f4d6f9d8055b63c58a2b1e306170d00014dcfcd'],
  ["#9c1c2b", "night", ["#150102","#988a89","#cf4f54","#cf4f54","#9c1c2b","#bc3e45"], 5, 0, '56b2454744470b57212fdd425eefbd11cd1dc4b6cd2214cb1d17199623b380b0'],
  ["#f2b33d", "paper", ["#201300","#9b9489","#f2b33d","#f2b33d","#f2b33d","#b07c00"], 3, 0, 'c8930b02f913be96c9f4b36bd8c1d60a09765bf3a936b78fbca8edf034d76bbc'],
  ["#f2b33d", "night", ["#0d0600","#948d82","#f2b33d","#f2b33d","#f2b33d","#f2b33d"], 0, 0, 'd0ba9441d440330baaa1ba31e65e9d55535db3ae750b9479834f6bbfd50303e3'],
  ["#101a44", "paper", ["#0f1528","#9195a1","#7081b4","#7081b4","#101a44","#101a44"], 2, 0, 'fabd85b1b085dec677aaae73fc0b827346cd5ffb8cebd7130dac2a458c79e46b'],
  ["#101a44", "night", ["#030617","#898d99","#6779ab","#6779ab","#101a44","#59699b"], 5, 1, 'cdeb2abea6af5badcba4208daed8e8c422f2bea0f071aa85d5dc55c36da6ab40'],
  ["#000000", "paper", ["#161616","#959595","#828282","#828282","#000000","#000000"], 2, 0, 'be1d866ec641e770a0093913b0fb23a11ceec696a682900e31247b3a0f3397c2'],
  ["#ffffff", "night", ["#070707","#8d8d8d","#ffffff","#ffffff","#ffffff","#ffffff"], 0, 0, '122d4b9fed4bdf886402dff0e7c30d4ff603ca55f507fbb41b08a88fe4238a1f'],
  ["#808080", "paper", ["#161616","#959595","#808080","#808080","#808080","#808080"], 1, 0, '6e014e185eb6804613f257a3cf244ea985bd0253066d1c27a77f731a74266e52'],
  ["#808080", "night", ["#070707","#8d8d8d","#808080","#808080","#808080","#808080"], 1, 0, '613aeea14ee7c3edeb6cff028f5ca773f9201228cd8ffd99882e30484282b776'],
  ["#311921", "night", ["#0e0507","#98898d","#91737c","#91737c","#311921","#80636c"], 5, 1, '8534efd48ce3874ef813efdbb797a0c64297ae40e3f7c911be391081f75850fb'],
  ["#222222", "night", ["#070707","#8d8d8d","#7b7b7b","#7b7b7b","#222222","#6c6c6c"], 5, 1, '0db7bbd89f3cfb9ff69efc41dd597fc85f8142b4875726f6a697aceba89fe3eb'],
  ["#ffdbd5", "night", ["#0e0504","#988a87","#ffdbd5","#ffdbd5","#ffdbd5","#ffdbd5"], 0, 0, 'a928e2e660f169901188284c13eb40cd46c94e9064dfb73e5167a604204505ca'],
  ["#222222", "paper", ["#161616","#959595","#828282","#828282","#222222","#222222"], 2, 0, 'dbbd2106936a87ae454e6488423dc11f1ec2de3e0defe65df8b0d99849821c7a'],
  ["#132717", "night", ["#030904","#858f86","#6a816d","#6a816d","#132717","#5a715e"], 5, 1, '780eecd8140262a3011157a876ec6157cbab3cd7948bf8640c3c2a8aa1a17cb0'],
  ["#3c5d56", "paper", ["#0b1916","#8a9995","#678982","#678982","#3c5d56","#3c5d56"], 2, 0, 'fbd3ca3ad9f03647075e41e9ade0f29c643f1e53e87bbdab3e952c6dda54d899'],
  ["#0097aa", "night", ["#00090c","#829194","#0097aa","#0097aa","#0097aa","#0097aa"], 1, 0, 'f28cdf5fd62e05e1b6db6acd271ed0703c7c173244d7af68e8984451d2d56e87'],
  ["#868686", "night", ["#070707","#8d8d8d","#868686","#868686","#868686","#868686"], 1, 0, '37b46efe478ca06f95e1c2805116510202ca66d90ca68f8161d0bf1007db0350'],
  ["#c4a3ff", "paper", ["#191127","#97939f","#c4a3ff","#c4a3ff","#c4a3ff","#9675cd"], 3, 0, 'ab4bd89f05d8335a090c5be27d2f1af2be58f977f0f656a431df726dd5c0d3c8']
];
test('R0 without a second colour the palette is the same bytes as before (' + BEFORE.length + ' pinned inputs, every role by hash)', () => {
  assert.ok(BEFORE.length >= 12);
  for (const [brand, ground, six, moved, warned, hash] of BEFORE) {
    const r = D.derivePalette({ brand, ground });
    assert.deepEqual(KEYS.map((k) => get(r, k)), six, brand + ' ' + ground + ' roles');
    assert.equal(r.moved.length, moved, brand + ' ' + ground + ' moved'); assert.equal(r.warnings.length, warned, brand + ' ' + ground + ' warnings');
    assert.equal(sha(r), hash, brand + ' ' + ground + ' the whole palette');
    assert.equal(r.decls.length, D.ROLES.length, 'the 46 roles and no more');
    assert.equal(r.decls.some(([k]) => k === '--ds-bg-logo'), false, 'no logo role without a second colour');
  }
});

// the highlight and the status roles of a palette with a second colour: as they were before this job
const HIGHLIGHT_BEFORE = [
  ["#f2b33d", "#101a44", "paper", ["#101a44", "#fff9f1", "#101a44", "#101a44"]],
  ["#f2b33d", "#101a44", "night", ["#101a44", "#fff9f1", "#596a9b", "#596a9b"]],
  ["#0b5fa5", "#f2e6c8", "paper", ["#f2e6c8", "#0c1219", "#908569", "#908569"]],
  ["#0b5fa5", "#f2e6c8", "night", ["#f2e6c8", "#0c1219", "#f2e6c8", "#f2e6c8"]],
  ["#1f6f54", "#000000", "paper", ["#000000", "#f3fdf8", "#000000", "#000000"]],
  ["#1f6f54", "#000000", "night", ["#000000", "#f3fdf8", "#6c6c6c", "#6c6c6c"]],
  ["#e8b730", "#808080", "paper", ["#808080", "#151108", "#808080", "#808080"]],
  ["#e8b730", "#808080", "night", ["#808080", "#151108", "#808080", "#808080"]],
  ["#808080", "#ffffff", "paper", ["#ffffff", "#121212", "#858585", "#858585"]],
  ["#808080", "#ffffff", "night", ["#ffffff", "#121212", "#ffffff", "#ffffff"]],
];
test('R1 the highlight and the status roles keep what they did (the second colour, fitted to its own text and dot)', () => {
  for (const [brand, second, ground, four] of HIGHLIGHT_BEFORE) {
    const r = D.derivePalette({ brand, second, ground });
    assert.deepEqual(['--ds-bg-highlight', '--ds-text-on-highlight', '--ds-status-new', '--ds-status-attention'].map((k) => get(r, k)), four, brand + ' ' + second + ' ' + ground);
  }
});

// ---------------------------------------------------------------- R1 the band is the second colour
test('R1 a second colour that holds its texts is the band as given, on both grounds; the logo tile follows the band', () => {
  for (const ground of ['paper', 'night']) {
    const r = D.derivePalette({ brand: '#f2b33d', second: '#101a44', ground });
    assert.equal(get(r, '--ds-bg-inverse'), '#101a44', ground + ' band');
    assert.equal(get(r, '--ds-bg-logo'), 'var(--ds-bg-inverse)', ground + ' logo tile');
    assert.equal(r.moved.some((x) => x.role === '--ds-bg-inverse'), false, 'a band that is not moved is not listed');
    const band = get(r, '--ds-bg-inverse');
    assert.ok(L.contrast(get(r, '--ds-text-inverse'), band) >= 6, 'text on the band');
    assert.ok(L.contrast(get(r, '--ds-text-inverse-soft'), band) >= 6, 'quiet text on the band');
    assert.ok(L.contrast(get(r, '--ds-text-accent-on-band'), band) >= 4.5, 'accent text on the band');
    assert.ok(L.contrast(get(r, '--ds-border-focus-on-inverse'), band) >= 3, 'focus ring on the band');
    assert.ok(L.contrast('#ffffff', band) >= 3, 'the white wordmark on the logo tile');
    const without = D.derivePalette({ brand: '#f2b33d', ground });
    assert.notEqual(get(without, '--ds-bg-inverse'), band, 'the band came from the brand hue before');
    assert.equal(get(r, '--ds-bg-accent'), get(without, '--ds-bg-accent'), 'the brand still takes the accent');
  }
});

test('R1 a second colour that cannot hold the texts moves its lightness only, as little as needed, and says so', () => {
  for (const second of ['#f2e6c8', '#c8a050', '#7fd0ff', '#ffffff', '#808080', '#e04a2f']) for (const ground of ['paper', 'night']) {
    const r = D.derivePalette({ brand: '#0b5fa5', second, ground }), band = get(r, '--ds-bg-inverse'), pap = get(r, '--ds-text-inverse');
    const mv = r.moved.filter((x) => x.role === '--ds-bg-inverse');
    assert.equal(mv.length, 1, second + ' ' + ground + ': the move is listed once');
    assert.equal(mv[0].from, second); assert.equal(mv[0].to, band); assert.ok(mv[0].why.length > 10);
    const a = D.hexToOklch(second), b = D.hexToOklch(band);
    assert.ok(b.L < a.L, second + ': the band got darker');
    if (a.C > 0.02) near(((b.h - a.h + 540) % 360) - 180, 0, 6, second + ' hue');
    assert.ok(L.contrast(pap, band) >= 6.2, second + ' ' + ground + ' text on the band');
    // the least move: the same hue and chroma, the lightness walked in steps of 0.002 from the second: the first step that passes is the band
    let first = null;
    for (let i = 1; i <= 500 && !first; i++) { const c = D.oklchToHex(a.L - i * 0.002, a.C, a.h); if (L.contrast(pap, c) >= 6.2) first = c; }
    assert.equal(band, first, second + ' ' + ground + ' the least move');
    assert.equal(get(r, '--ds-bg-logo'), 'var(--ds-bg-inverse)');
  }
  // a second colour that passes is not moved even when it sits close to the minimum
  const pass = D.derivePalette({ brand: '#f2b33d', second: '#2a2a2a', ground: 'paper' });
  assert.equal(get(pass, '--ds-bg-inverse'), '#2a2a2a');
});

test('R1 a second colour equal to the brand is the band, and the palette warns that a button does not stand out on it', () => {
  const r = D.derivePalette({ brand: '#1f3a8a', second: '#1f3a8a', ground: 'paper' });
  assert.equal(get(r, '--ds-bg-inverse'), '#1f3a8a');
  assert.ok(r.warnings.some((w) => /^--ds-bg-accent is [\d.]+:1 against the band: /.test(w)), r.warnings.join(' | '));
  assert.equal(D.derivePalette({ brand: '#f2b33d', second: '#101a44', ground: 'paper' }).warnings.some((w) => /against the band/.test(w)), false);
});

// ---------------------------------------------------------------- R2 the sweep, through ownLook with the kit's bridge
test('R2 SWEEP: 8 second colours x 60 brands x 2 grounds through ownLook: every case passes every pair or is refused by pair name, none unreadable', () => {
  const brands = [], Ls = [0.25, 0.42, 0.6, 0.78, 0.93], Cs = [0.03, 0.09, 0.15, 0.22];
  for (let h = 0; h < 12; h++) for (let l = 0; l < 5; l++) brands.push(D.oklchToHex(Ls[l], Cs[(h + l) % 4], h * 30 + 10));
  const seconds = []; for (let i = 0; i < 8; i++) seconds.push(D.oklchToHex(i % 2 ? 0.88 : 0.3, 0.12, i * 45));
  assert.equal(brands.length, 60); assert.equal(new Set(seconds).size, 8);
  let cases = 0, passed = 0, refusedNamed = 0, bandAsGiven = 0, bandMoved = 0, warned = 0;
  for (const second of seconds) for (const brand of brands) for (const ground of ['paper', 'night']) {
    cases++;
    let r;
    try { r = D.ownLook(mk('sweep', { brand, second, ground }), fnd); } catch (e) {
      assert.match(e.message, /^look sweep is refused: ([^;]+ on [^;]+ is [\d.]+:1, needs [\d.]+:1)(; [^;]+ on [^;]+ is [\d.]+:1, needs [\d.]+:1)*$/, brand + ' ' + second + ' ' + ground + ': ' + e.message);
      refusedNamed++; continue;
    }
    passed++;
    for (const x of r.ratios) assert.ok(x.ratio >= x.min, brand + ' ' + second + ' ' + ground + ' ' + x.pair + ' is ' + x.ratio);
    const band = L.resolve(r.decls, '--deep'), moved = r.moved.some((x) => x.role === '--ds-bg-inverse');
    if (moved) bandMoved++; else { assert.equal(band, second, 'the band is the second colour as given'); bandAsGiven++; }
    assert.equal(L.resolve(r.decls, '--ds-bg-logo'), band, 'the logo tile is the band');
    assert.ok(L.contrast('#ffffff', band) >= 3, 'the wordmark on the tile');
    if (r.warnings.length) warned++;
  }
  console.log('SWEEP second-band cases=' + cases + ' passed=' + passed + ' refused-by-pair-name=' + refusedNamed + ' band-as-given=' + bandAsGiven + ' band-moved=' + bandMoved + ' with-warning=' + warned);
  assert.equal(cases, 960); assert.equal(passed + refusedNamed, cases);
});

// ---------------------------------------------------------------- R3 the kit builds it
const KIT = path.join(L.LOOKS, '..', 'kits', 'signal'), PLAIN = path.join(KIT, 'packs', 'plain');
const WORK = path.join(process.env.SIGNAL_WORK || os.tmpdir(), 'second-band-test');
const ENV = { ...process.env }; delete ENV.SIGNAL_CONTRACTS_DIR;
fs.mkdirSync(WORK, { recursive: true });
const build = (name, palette) => {
  const dir = fs.mkdtempSync(path.join(WORK, 'run-')), look = path.join(dir, name + '.json'), out = path.join(dir, name);
  fs.writeFileSync(look, JSON.stringify(mk(name, palette)));
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PLAIN, '--out', out, '--meta', path.join(dir, 'meta'), '--launch-date', '2026-12-13', '--look', look], { encoding: 'utf8', env: ENV, maxBuffer: 1 << 26, timeout: 600000 });
  return { out, r, text: r.stdout + r.stderr, home: () => fs.readFileSync(path.join(out, 'index.html'), 'utf8') };
};
test('R3 the kit builds the gold on navy own look (the signal recipe facets) and its band is the navy', () => {
  const b = build('gold-on-navy', { brand: '#f2b33d', second: '#101a44', ground: 'paper' });
  assert.equal(b.r.status, 0, b.text.slice(-1500));
  const home = b.home();
  assert.match(home, /--ds-bg-inverse:#101a44[;}]/i); assert.match(home, /--ds-bg-accent:#f2b33d[;}]/i);
  assert.match(home, /--ds-bg-logo:var\(--ds-bg-inverse\)/); assert.match(home, /--deep:var\(--ds-bg-inverse\)/);
});
test('R3 an own look whose second colour is far from the brand hue builds and puts the band there', () => {
  const b = build('blue-on-wine', { brand: '#0b5fa5', second: '#7a1f3d', ground: 'paper' });
  assert.equal(b.r.status, 0, b.text.slice(-1500));
  assert.match(b.home(), /--ds-bg-inverse:#7a1f3d[;}]/i);
});
