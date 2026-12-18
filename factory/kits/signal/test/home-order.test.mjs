// The home page's order and variants (pack.json "home"), seen on the plain pack: no key is today's page; an order moves the movable sections and
// leaves the hero first and the closing call and footer last; a wrong name stops check-pack and the build with one line each.
// Needs ffmpeg for the build (as plain-pack.test.mjs). SIGNAL_WORK (optional) is the folder the builds go to.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAIN = path.join(KIT, 'packs', 'plain');
const BASE = process.env.SIGNAL_WORK ? path.join(process.env.SIGNAL_WORK, 'home-order-test') : path.join(os.tmpdir(), 'signal-home-order');
fs.mkdirSync(BASE, { recursive: true });
const WORK = fs.mkdtempSync(path.join(BASE, 'run-'));   // a fresh folder per run: nothing is deleted
const PACK = path.join(WORK, 'pack');
const ENV = { ...process.env }; delete ENV.SIGNAL_CONTRACTS_DIR;
const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', env: ENV, maxBuffer: 1 << 26, timeout: 600000 });
let copied = false;
function pack(home) {   // the plain pack with one more key, home (the copy is made once: the picture cache inside it is reused)
  if (!copied) { fs.cpSync(PLAIN, PACK, { recursive: true }); copied = true; }
  const p = JSON.parse(fs.readFileSync(path.join(PLAIN, 'pack.json'), 'utf8'));
  if (home !== undefined) p.home = home;
  fs.writeFileSync(path.join(PACK, 'pack.json'), JSON.stringify(p, null, 2));
}
const checkPack = (home) => { pack(home); return run([path.join(KIT, 'check-pack.mjs'), '--pack', PACK]); };
let n = 0;
const build = (name, home) => { pack(home); const out = path.join(WORK, name + '-' + ++n); const r = run([path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, '--meta', path.join(WORK, 'meta-' + name + '-' + n), '--launch-date', '2026-12-13']); return { out, r, text: r.stdout + r.stderr, html: () => fs.readFileSync(path.join(out, 'index.html'), 'utf8') }; };

// today's home page, frozen here: the ids of its sections in order (the sold block has no rows in the plain pack, so it is not on the page)
const TODAY = ['hero', 'trust', 'three-ways', 'home-value', 'how-we-sell', 'areas', 'listings', 'about-team', 'partners', 'closing-cta'];
const ID = { 'our-listings': 'listings' };   // section name -> the id it prints, where they differ
const ids = (html) => [...html.matchAll(/<section[^>]*\bid="([a-z-]+)"/g)].map((m) => m[1]).filter((i) => TODAY.includes(i));
const MOVABLE = ['trust', 'three-ways', 'home-value', 'how-we-sell', 'areas', 'our-listings', 'recently-sold', 'about-team', 'partners'];

let plain;
const base = () => (plain ||= build('plain'));

test('no home key: the build is today\'s page (the section ids in today\'s order)', () => {
  const b = base();
  assert.equal(b.r.status, 0, b.text.slice(-1200));
  assert.deepEqual(ids(b.html()), TODAY);
});

test('home with an empty object, the default order and the default variants: the same bytes as no key', () => {
  const b = base();
  for (const [name, home] of [['empty', {}], ['order', { order: MOVABLE }], ['variants', { variants: { hero: 'default', 'three-ways': 'default' } }]]) {
    const x = build('same-' + name, home);
    assert.equal(x.r.status, 0, name + ': ' + x.text.slice(-1200));
    assert.equal(x.html(), b.html(), name + ': index.html differs from the build with no home key');
  }
});

test('home.order moves the movable sections: hero first, closing-cta and footer last', () => {
  const order = ['partners', 'about-team', 'recently-sold', 'our-listings', 'areas', 'how-we-sell', 'home-value', 'three-ways', 'trust'];
  const x = build('reversed', { order });
  assert.equal(x.r.status, 0, x.text.slice(-1200));
  const html = x.html();
  assert.deepEqual(ids(html), ['hero', ...order.map((n) => ID[n] || n).filter((i) => TODAY.includes(i)), 'closing-cta']);
  assert.ok(html.indexOf('<footer') > html.indexOf('id="closing-cta"'), 'the footer is not after the closing call');
  assert.equal(html.lastIndexOf('<footer') > html.lastIndexOf('</section>'), true);
});

const BAD = [
  ['an unknown name', { order: [...MOVABLE.slice(0, 8), 'gallery'] }, /home\.order\[8\]: "gallery" is not a movable home section/],
  ['a repeated name', { order: [...MOVABLE.slice(0, 8), 'trust'] }, /home\.order\[8\]: "trust" is named twice/],
  ['a missing movable section', { order: MOVABLE.slice(0, 8) }, /home\.order: is missing the movable section "partners"/],
  ['the hero in the order', { order: ['hero', ...MOVABLE] }, /home\.order\[0\]: "hero" is fixed/],
  ['the closing call in the order', { order: [...MOVABLE, 'closing-cta'] }, /home\.order\[9\]: "closing-cta" is fixed/],
  ['an order that is not a list', { order: 'trust' }, /home\.order: must be a list/],
  ['an unknown variant section', { variants: { gallery: 'cinema' } }, /home\.variants\.gallery: is not a home section/],
  ['an unknown variant name', { variants: { hero: 'nope' } }, /home\.variants\.hero: "nope" is not a variant of hero/],
];
for (const [what, home, re] of BAD) {
  test('R1 ' + what + ': check-pack and the build each stop with one line naming the key', () => {
    const c = checkPack(home);
    assert.equal(c.status, 1, 'check-pack exit ' + c.status + ':\n' + c.stdout + c.stderr);
    const lines = c.stdout.trim().split(/\r?\n/);
    assert.equal(lines.length, 1, 'check-pack printed ' + lines.length + ' lines:\n' + c.stdout);
    assert.match(lines[0], re);
    const b = build('bad', home);
    assert.equal(b.r.status, 1, 'build exit ' + b.r.status);
    assert.match(b.r.stderr, re);
    assert.equal(b.r.stderr.split(/\r?\n/).filter((l) => l.startsWith('check-pack:')).length, 1, 'the build printed more than one fault line:\n' + b.r.stderr);
    assert.ok(!fs.existsSync(path.join(b.out, 'index.html')), 'the build wrote a site after stopping');
  });
}

test('a valid order and variants pass check-pack with one line', () => {
  const c = checkPack({ order: [...MOVABLE].reverse(), variants: { hero: 'default' } });
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.equal(c.stdout.trim().split(/\r?\n/).length, 1);
});
