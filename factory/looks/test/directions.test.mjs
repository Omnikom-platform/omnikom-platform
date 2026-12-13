// Job DIRECTIONS R1-R6: three distinct, guarded looks from one client colour (or a list of candidates).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lib/look.mjs';
import * as D from '../lib/directions.mjs';
import { ownLook } from '../lib/derive.mjs';

const fnd = (await import('../lib/derive.mjs')).readFoundations();
const small = { type: ['belleza-lato', 'manrope'], shape: ['crisp', 'pebble'], depth: ['flat', 'lifted'] };
const key = (d) => [d.palette.ground, d.type, d.shape, d.depth].join('|');
const rebuild = (d) => ownLook({ name: d.name, palette: d.palette, type: d.type, shape: d.shape, depth: d.depth, density: d.density }, fnd);

test('R1 the facets are listed from the disk, per axis', () => {
  const t = D.listFacets('type'), s = D.listFacets('shape'), p = D.listFacets('depth');
  for (const id of ['belleza-lato', 'jakarta-inter-tight', 'hanken-grotesk', 'inter-tight', 'manrope', 'poppins', 'system', 'urbanist']) assert.ok(t.includes(id), 'type ' + id);
  for (const id of ['straight-edge', 'signal-round', 'crisp', 'pebble', 'rounded', 'soft', 'square']) assert.ok(s.includes(id), 'shape ' + id);
  for (const id of ['long-shade', 'signal-drop', 'flat', 'hairline-drop', 'lifted', 'neumorphic']) assert.ok(p.includes(id), 'depth ' + id);
  assert.deepEqual(t, [...t].sort());
});

test('R1 the distance counts ground, type, shape and depth, each', () => {
  const a = { palette: { ground: 'paper' }, type: 't1', shape: 's1', depth: 'd1' };
  assert.equal(D.distance(a, a), 0);
  for (const [k, v] of [['type', 't2'], ['shape', 's2'], ['depth', 'd2']]) assert.ok(D.distance(a, { ...a, [k]: v }) > 0, k + ' counts');
  assert.ok(D.distance(a, { ...a, palette: { ground: 'night' } }) > 0, 'ground counts');
  assert.equal(D.distance(a, { palette: { ground: 'night' }, type: 't2', shape: 's2', depth: 'd2' }), D.WEIGHTS.ground + D.WEIGHTS.type + D.WEIGHTS.shape + D.WEIGHTS.depth);
});

test('R1 n directions, named, each one guarded, none equal, the same input gives the same bytes', () => {
  const r = D.directions({ brand: '#7a1f3d', second: '#c8a050' }, { n: 3 });
  assert.equal(r.directions.length, 3);
  assert.deepEqual(r.directions.map((d) => d.name), ['own-7a1f3d-1', 'own-7a1f3d-2', 'own-7a1f3d-3']);
  assert.equal(new Set(r.directions.map(key)).size, 3, 'no two equal');
  for (const d of r.directions) {
    assert.deepEqual(Object.keys(d).sort(), ['density', 'depth', 'moved', 'name', 'palette', 'shape', 'type', 'warnings', 'weak', 'why']);
    assert.deepEqual(d.palette, { brand: '#7a1f3d', second: '#c8a050', ground: d.palette.ground });
    rebuild(d);   // throws when refused
    assert.ok(typeof d.why === 'string' && d.why.length > 20);
  }
  assert.equal(JSON.stringify(D.directions({ brand: '#7a1f3d', second: '#c8a050' }, { n: 3 })), JSON.stringify(r));
  assert.ok(r.considered > 100 && r.refused.count > 0 && typeof r.refused.reasons === 'object', 'the count of refused looks and their reasons are kept');
  assert.equal(r.considered, r.refused.count + r.passed);
});

test('R1 the picks are the most different from each other (the first two differ everywhere)', () => {
  const r = D.directions({ brand: '#0e7c86' }, { n: 3, facets: small });
  const [a, b] = r.directions;
  assert.equal(D.distance(a, b), D.WEIGHTS.ground + D.WEIGHTS.type + D.WEIGHTS.shape + D.WEIGHTS.depth);
  assert.equal(r.directions.length, 3);
});

test('R1 a look refused by the guards or by a missing font is never returned, even when preferred', () => {
  const r = D.directions({ brand: '#e8b730', prefer: { type: ['poppins', 'urbanist'] } }, { n: 3 });
  for (const d of r.directions) assert.ok(!['poppins', 'urbanist'].includes(d.type), 'refused type ' + d.type + ' returned');
  assert.ok(Object.keys(r.refused.reasons).some((k) => /Poppins|Urbanist/.test(k)), 'the missing font is a reason: ' + Object.keys(r.refused.reasons).join(' / '));
});

test('R1 prefer orders the first pick and the ties', () => {
  const night = D.directions({ brand: '#0e7c86', prefer: { ground: 'night' } }, { n: 3 }).directions[0];
  const paper = D.directions({ brand: '#0e7c86', prefer: { ground: 'paper' } }, { n: 3 }).directions[0];
  assert.equal(night.palette.ground, 'night'); assert.equal(paper.palette.ground, 'paper');
  const f = D.directions({ brand: '#0e7c86', prefer: { type: ['manrope'], shape: ['pebble'], depth: ['lifted'] } }, { n: 3 }).directions[0];
  assert.deepEqual([f.type, f.shape, f.depth], ['manrope', 'pebble', 'lifted']);
});

test('R2 a list of candidates: the first one that gives n strong directions is used, the others are named with the reason', () => {
  // the pale yellow stands out from a night page only; with two grounds and one facet of each kind it gives 1 strong direction, the teal gives 2
  const one = { type: ['manrope'], shape: ['pebble'], depth: ['lifted'] };
  const r = D.directions({ brand: ['nope', '#e8b730', '#0e7c86'] }, { n: 2, facets: one });
  assert.equal(r.brand, '#0e7c86');
  assert.deepEqual(r.dropped.map((x) => x.brand), ['nope', '#e8b730']);
  assert.match(r.dropped[0].why, /brand must be #rrggbb/);
  assert.match(r.dropped[1].why, /1 strong direction.*needs 2/);
  assert.equal(r.directions.length, 2);
  assert.equal(D.directions({ brand: ['#0e7c86', '#e8b730'] }, { n: 2, facets: one }).dropped.length, 0, 'the first is used when it is strong enough');
});

test('R2 when no candidate gives n strong directions the one with the most is used, and the result says so', () => {
  const one = { type: ['manrope'], shape: ['pebble'], depth: ['lifted'] };
  const r = D.directions({ brand: ['#e8b730', '#0e7c86'] }, { n: 3, facets: one });
  assert.equal(r.brand, '#0e7c86');
  assert.match(r.note, /no candidate gives 3 strong directions; #0e7c86 gives 2/);
  assert.deepEqual(r.dropped.map((x) => x.brand), ['#e8b730']);
  assert.equal(r.directions.length, 2);
  assert.equal(D.directions({ brand: ['zzz'] }, { n: 3 }).directions.length, 0);
});

test('R4 a weak fill (under 3:1 against its page) is never returned while a strong one exists for the brand', () => {
  const r = D.directions({ brand: '#e8b730' }, { n: 3 });
  assert.equal(r.directions.length, 3);
  for (const d of r.directions) { assert.equal(d.weak, false); assert.equal(d.palette.ground, 'night', 'pale yellow on paper is weak, so every pick is on night'); }
  assert.equal(r.weakOnly, false);
  assert.ok(D.fillOnPage(rebuild(r.directions[0])) >= 3);
});

test('R4 when no strong direction exists the weak ones are returned, marked weak: true', () => {
  const r = D.directions({ brand: '#e8b730' }, { n: 3, grounds: ['paper'] });
  assert.equal(r.directions.length, 3);
  assert.equal(r.weakOnly, true);
  for (const d of r.directions) { assert.equal(d.weak, true); assert.ok(D.fillOnPage(rebuild(d)) < 3); }
});

// ---------------------------------------------------------------- R3 the command line
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookSpec } from '../../kits/signal/lib/look.mjs';
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'directions.mjs');
const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8', timeout: 120000 });
const tmp = () => fs.mkdtempSync(path.join(process.env.SIGNAL_WORK || os.tmpdir(), 'directions-'));

test('R3 the command line writes direction-1..n.json, each one a look the kit takes as is, and prints one line per direction and per dropped candidate', () => {
  const out = tmp(), p = run('--brand', 'nope,#0e7c86', '--second', '#c8a050', '--n', '3', '--prefer-ground', 'night', '--out', out);
  assert.equal(p.status, 0, p.stderr);
  const lines = p.stdout.trim().split('\n');
  assert.match(lines[0], /^dropped nope: brand must be #rrggbb/);
  assert.equal(lines.filter((l) => /^direction-\d own-0e7c86-\d /.test(l)).length, 3);
  assert.match(lines[1], /^direction-1 own-0e7c86-1 night /);
  for (let i = 1; i <= 3; i++) {
    const d = JSON.parse(fs.readFileSync(path.join(out, 'direction-' + i + '.json'), 'utf8'));
    const spec = lookSpec(null, null, d);        // the kit's own reading of --look <file>
    assert.equal(spec.own.name, d.name);
    rebuild(d);
  }
  assert.equal(fs.readFileSync(path.join(out, 'direction-1.json'), 'utf8'), JSON.stringify(D.directions({ brand: ['nope', '#0e7c86'], second: '#c8a050', prefer: { ground: 'night' } }, { n: 3 }).directions[0], null, 2) + '\n');
});

test('R3 exit 1 with one clear line when no direction passes, and on bad input', () => {
  for (const a of [['--brand', 'zzz', '--out', tmp()], ['--brand', '#7a1f3d'], ['--brand', '#7a1f3d', '--n', '0', '--out', tmp()], ['--brand', '#7a1f3d', '--prefer-ground', 'dusk', '--out', tmp()], ['--brand', '#7a1f3d', '--bogus', '1', '--out', tmp()]]) {
    const p = run(...a);
    assert.equal(p.status, 1, a.join(' '));
    assert.equal(p.stderr.trim().split('\n').length, 1, 'one line: ' + p.stderr);
  }
  assert.match(run('--brand', 'zzz', '--out', tmp()).stderr, /^no direction passes/);
});

test('R4 the command line says so when a direction is weak', () => {
  const p = run('--brand', '#e8b730', '--only-ground', 'paper', '--out', tmp());
  assert.equal(p.status, 0, p.stderr);
  assert.equal(p.stdout.split('\n').filter((l) => /^direction-\d .* WEAK \(/.test(l)).length, 3);
  assert.equal(run('--brand', '#e8b730', '--out', tmp()).stdout.includes('WEAK'), false, 'a strong direction exists on the other ground');
});

// ---------------------------------------------------------------- SECOND-BAND R5 --second reaches the band
test('R5 --second reaches the band: every direction written by the command line has the second colour as its band (a dark one as given, a light one only darker)', () => {
  for (const [second, asGiven] of [['#101a44', true], ['#f2e6c8', false]]) {
    const out = tmp(), p = run('--brand', '#f2b33d', '--second', second, '--n', '3', '--out', out);
    assert.equal(p.status, 0, p.stderr);
    for (let i = 1; i <= 3; i++) {
      const d = JSON.parse(fs.readFileSync(path.join(out, 'direction-' + i + '.json'), 'utf8')), look = rebuild(d), band = L.resolve(look.decls, '--deep');
      assert.equal(d.palette.second, second);
      if (asGiven) { assert.equal(band, second, d.name + ' band'); assert.equal(d.moved.some((x) => x.role === '--ds-bg-inverse'), false); }
      else { const mv = d.moved.find((x) => x.role === '--ds-bg-inverse'); assert.ok(mv && mv.from === second && mv.to === band, d.name + ': the move is listed'); }
      assert.equal(L.resolve(look.decls, '--ds-bg-logo'), band, d.name + ' logo tile');
    }
  }
});

// ---------------------------------------------------------------- R6 the sweep
test('R6 SWEEP: 60 brand colours over hue, lightness and chroma', () => {
  const brands = [];
  const Ls = [0.25, 0.42, 0.6, 0.78, 0.93], Cs = [0.03, 0.09, 0.15, 0.22];
  for (let h = 0; h < 12; h++) for (let l = 0; l < 5; l++) brands.push(L_hex(Ls[l], Cs[(h + l) % 4], h * 30 + 10));
  assert.equal(brands.length, 60);
  let passed = 0, weakOnly = 0, strongTotal = 0, refusedTotal = 0;
  for (const brand of brands) {
    const r = D.directions({ brand }, { n: 3 });
    assert.equal(r.directions.length, 3, brand + ' gives 3 directions');
    assert.equal(new Set(r.directions.map(key)).size, 3, brand + ': no two equal');
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) assert.ok(D.distance(r.directions[a], r.directions[b]) >= D.WEIGHTS.type + D.WEIGHTS.shape + D.WEIGHTS.depth, brand + ': picks ' + a + ' and ' + b + ' differ in type, shape and depth');
    for (const d of r.directions) { rebuild(d); passed++; if (!d.weak) strongTotal++; }
    if (r.weakOnly) weakOnly++;
    assert.equal(r.weakOnly, false, brand + ': a strong direction exists, so none is weak');
    for (const d of r.directions) assert.equal(d.weak, false, brand + ' returned a weak fill');
    refusedTotal += r.refused.count;
  }
  console.log('SWEEP brands=' + brands.length + ' directions=' + passed + ' strong=' + strongTotal + ' weak-only-brands=' + weakOnly + ' refused-combinations=' + refusedTotal);
});
import { oklchToHex } from '../lib/derive.mjs';
function L_hex(l, c, h) { return oklchToHex(l, c, h); }
