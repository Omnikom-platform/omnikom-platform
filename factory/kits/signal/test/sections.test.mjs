// The registry of the home page's sections (sections.json): its shape, its agreement with SECTIONS.md and with the code, and that the
// no-client-words scan reaches every file of the variants.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REG, HOME, MOVABLE, NAMES, homeOrder, homeVariants, checkHome, lineOf } from '../lib/sections.mjs';
import { textFiles, rel } from '../lib/client-scan.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('SECTIONS.md is what sections.json and the code give now (node tools/make-sections-md.mjs --check)', () => {
  const r = spawnSync(process.execPath, [path.join(KIT, 'tools', 'make-sections-md.mjs'), '--check'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('today\'s order, frozen: hero first, the nine movable sections, the closing call last', () => {
  assert.deepEqual(NAMES, ['hero', 'trust', 'three-ways', 'home-value', 'how-we-sell', 'areas', 'our-listings', 'recently-sold', 'about-team', 'partners', 'closing-cta']);
  assert.deepEqual(homeOrder(undefined), NAMES);
  assert.deepEqual(MOVABLE, NAMES.slice(1, -1));
  assert.equal(HOME.filter((s) => !s.movable).map((s) => s.name).join(), 'hero,closing-cta');
});

test('every section names its code, its style unit, the pack data it reads, whether it moves, and a default variant from signal', () => {
  for (const s of HOME) {
    assert.ok(s.id && s.partial && s.code && s.css?.file && s.css?.anchor, s.name + ': a field is missing');
    assert.ok(Array.isArray(s.reads) && s.reads.length, s.name + ': reads is empty');
    assert.equal(typeof s.movable, 'boolean', s.name + ': movable');
    assert.deepEqual(s.variants[0], { name: 'default', from: 'signal' }, s.name + ': the first variant is the default, from signal');
    assert.ok(lineOf(REG.buildFile, s.code, REG.buildAfter) > 0);
    assert.ok(lineOf(s.css.file, s.css.anchor) > 0);
  }
});

test('every variant: a client-free name, from signal or cinema, with its partial and its sheet in src/variants', () => {
  let n = 0;
  for (const s of HOME) for (const v of s.variants) {
    assert.match(v.name, /^[a-z][a-z-]*$/, s.name + ': variant name');
    assert.ok(['signal', 'cinema'].includes(v.from), s.name + '/' + v.name + ': from');
    if (v.name === 'default') continue;
    n++;
    for (const f of [v.partial, v.css]) { assert.match(f, /^src\/variants\/[a-z-]+\.(html|css)$/); assert.ok(fs.existsSync(path.join(KIT, f)), f + ' is not there'); }
    assert.ok(v.harvested, s.name + '/' + v.name + ': says what it was harvested from');
  }
  assert.ok(n >= 2, 'the hero and one more section have a cinema variant');
});

test('the cinema half of the registry: every section has its code, its style unit, its nearest signal section and how it differs', () => {
  const cin = path.join(KIT, '..', 'cinema');
  for (const c of REG.cinema.home) {
    assert.ok(lineOf('build.mjs', c.code, c.defined ? null : REG.cinema.buildAfter, cin) > 0, c.name + ': code');
    assert.ok(lineOf(REG.cinema.cssFile, c.css, null, cin) > 0, c.name + ': style unit');
    assert.ok(c.nearest === null || NAMES.includes(c.nearest), c.name + ': nearest');
    assert.ok(c.differs && c.differs.length > 40, c.name + ': says how the composition differs');
  }
  for (const v of HOME.flatMap((s) => s.variants.filter((x) => x.from === 'cinema'))) assert.ok(REG.cinema.home.some((c) => c.harvested && c.harvested.includes(v.harvested.split(' ')[0]) || c.name === v.harvested.split(' ')[0]), v.harvested + ' is a cinema section of the list');
});

test('the faults: the registry names are the only names', () => {
  assert.deepEqual(checkHome(undefined), []);
  assert.deepEqual(checkHome({ order: [...MOVABLE].reverse(), variants: homeVariants(undefined) }), []);
  assert.equal(checkHome({ order: ['trust'] }).length, 8, 'eight movable sections are missing');
  assert.equal(checkHome({ variants: { hero: 'x' } }).length, 1);
});

test('the no-client-words scan reaches the registry, SECTIONS.md and every variant file', () => {
  const seen = textFiles(KIT).map((f) => rel(KIT, f));
  const must = ['sections.json', 'SECTIONS.md', 'lib/sections.mjs', 'tools/make-sections-md.mjs', 'test/sections.test.mjs', 'test/home-order.test.mjs', ...HOME.flatMap((s) => s.variants.flatMap((v) => (v.partial ? [v.partial, v.css] : [])))];
  for (const f of must) assert.ok(seen.includes(f), f + ' is not scanned');
});
