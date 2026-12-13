// Job LOOKS-FIX: every passing recipe is readable on the signal kit.
//  R1 text over photos and the logo tile have their own roles, set from bridge.css (scoped rules under :root[data-look]);
//  R2 a recipe other than signal shows the token-drawn home-value card; R3 every font family a passing recipe names is shipped with its
//  open licence; R4 nothing old moves (the old path is covered by the kit's same-as-source test, recipe signal by same-look.test.mjs).
// The contrast checks here are written out in full (they do not call lib checkLook), so they do not share their answer with the lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as L from '../lib/look.mjs';
import * as CSS from '../../kits/signal/lib/css.mjs';
import * as LK from '../../kits/signal/lib/look.mjs';

const KIT = path.join(L.LOOKS, '..', 'kits', 'signal');
const read = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8');
const recipes = L.readRecipes();
const bridgeCss = read('design/foundations/bridge.css'), kitBaseCss = read('design/foundations/base.css');
const SHEETS = read('src/v4/site.css') + '\n' + read('src/pages/pages.css') + '\n' + read('build.mjs');
const names = Object.keys(recipes.recipes);
const passing = names.filter((n) => !recipes.refused[n]);

// the places that paint text over a photo (a header over the hero photo, the hero and the page hero, three-ways, the closing-cta photo,
// the partner strip) and the pieces of the kit's band tokens they must not take from the band
const PHOTO = [['.hd', '.hd '], ['#hero.hb', '#hero.hb'], ['#three-ways', '#three-ways'], ['.cc-ph', '.cc-ph {'], ['.pt', '.pt {']].map(([sel, needle]) => ({ sel, needle }));
const BAND = ['--deep', '--on-deep', '--on-deep-2', '--acc-on-deep', '--focus-on-deep'];
const TEXT = ['--on-deep', '--on-deep-2', '--acc-on-deep'];
const SCRIM = '#0c0e10';          // the smoky black the kit's own scrims are drawn from (site.css rgba(12, 14, 16, ...)); a photo under text is always darkened to at most this
const MAP = '#dfe0dc';            // the areas map is an image on a light ground whatever the palette (site.css #areas.ar); its pin labels are drawn in --ink with a near-white halo
const MAP_PLACE = '#areas.ar .ar-stage';
const WORDMARK = '#ffffff';       // the light wordmark file of a pack (assets/brand/<slug>-wordmark-light.svg) is white on the logo tile

const scoped = L.rules(bridgeCss).filter((r) => r.sels.every((s) => s.startsWith(':root[data-look]')))
  .map((r) => ({ sels: r.sels.map((s) => s.replace(':root[data-look]', '').trim()), decls: L.declarations(r.body) }));
const ruleFor = (sel) => scoped.find((r) => r.sels.includes(sel));
function context(decls, chain) {
  const m = new Map(decls);
  for (const sel of chain) { const r = ruleFor(sel); if (r) for (const [k, v] of r.decls) m.set(k, v); }
  return m;
}
const ratio = (m, fg, bgToken) => L.contrast(L.resolve(m, fg), bgToken.startsWith('#') ? bgToken : L.resolve(m, bgToken));
function photoFailures(name) {
  const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss, recipes });
  const bad = [];
  for (const { sel } of PHOTO) {
    const m = context(decls, [sel]);
    for (const fg of TEXT) for (const bg of [SCRIM, '--deep']) { const r = ratio(m, fg, bg); if (r < 4.5) bad.push(fg + ' on ' + (bg === SCRIM ? 'the photo scrim' : '--deep') + ' in ' + sel + ' is ' + r.toFixed(2) + ' (needs 4.5)'); }
  }
  const mp = context(decls, [MAP_PLACE]);
  for (const bg of [MAP, '#fffdf8']) { let r; try { r = L.contrast(L.resolve(mp, '--ink'), bg); } catch (e) { r = 0; } if (r < 4.5) bad.push('--ink (map pin labels) on the map photo ' + bg + ' in ' + MAP_PLACE + ' is ' + r.toFixed(2) + ' (needs 4.5)'); }
  const tile = context(decls, ['.hd', '.hd .hd-mark']);
  let logo;
  try { logo = L.contrast(WORDMARK, L.resolve(tile, '--deep')); } catch (e) { logo = 0; }
  if (logo < 3) bad.push('the logo on its tile is ' + logo.toFixed(2) + ' (needs 3)');
  return bad;
}

// ---------------------------------------------------------------- R1
test('R1 every place that paints text over a photo takes its own roles from the bridge, not the band\'s', () => {
  const rootBridge = new Map(L.kitLook('signal', { bridgeCss, kitBaseCss, recipes }).bridged);
  for (const { sel, needle } of PHOTO) {
    assert.ok(SHEETS.includes(needle), sel + ' is not in the kit sheets: the list of photo places is out of date');
    const r = ruleFor(sel);
    assert.ok(r, 'bridge.css has no scoped rule ":root[data-look] ' + sel + '": text over a photo reads the band roles');
    const d = new Map(r.decls);
    for (const t of BAND) { assert.ok(d.has(t), sel + ' does not set ' + t); assert.ok(/^var\(--ds-[\w-]+\)$/.test(d.get(t)), sel + ' ' + t + ' must be a role: ' + d.get(t)); assert.notEqual(d.get(t), rootBridge.get(t), sel + ' ' + t + ' is still the band role'); }
  }
});
test('R1 the map of the areas section has its own ink role (its pin labels sit on a light photo in every palette)', () => {
  assert.ok(SHEETS.includes('.ar-stage {'), MAP_PLACE + ' is not in the kit sheets');
  const r = ruleFor(MAP_PLACE);
  assert.ok(r, 'bridge.css has no scoped rule ":root[data-look] ' + MAP_PLACE + '"');
  assert.deepEqual(r.decls, [['--ink', 'var(--ds-text-on-map)']]);
  assert.ok(/--ds-text-on-map\s*:/.test(L.stripComments(fs.readFileSync(path.join(L.LOOKS, 'site-roles.css'), 'utf8'))), 'site-roles.css does not define --ds-text-on-map');
});
test('R1 the logo tile has its own role', () => {
  const r = ruleFor('.hd .hd-mark');
  assert.ok(r, 'bridge.css has no scoped rule ":root[data-look] .hd .hd-mark"');
  assert.deepEqual(r.decls, [['--deep', 'var(--ds-bg-logo)']]);
  const sheets = L.stripComments(fs.readFileSync(path.join(L.LOOKS, 'site-roles.css'), 'utf8'));
  for (const role of ['--ds-bg-photo', '--ds-text-on-photo', '--ds-text-on-photo-soft', '--ds-text-accent-on-photo', '--ds-border-focus-on-photo-band', '--ds-bg-logo', '--ds-logo-ink']) assert.ok(new RegExp(role + '\\s*:').test(sheets), 'site-roles.css does not define ' + role);
});
for (const name of names) test('R1 recipe ' + name + ': text over a photo reads on the scrim, the logo on its tile', () => {
  const bad = photoFailures(name);
  if (recipes.refused[name]) { if (bad.length) assert.ok(recipes.refused[name].failures.some((f) => /photo|logo/.test(f.pair)), name + ' fails (' + bad.join('; ') + ') but its refusal in recipes.json names no photo or logo pair'); return; }
  assert.deepEqual(bad, [], name + ' is not refused and fails over photos:\n' + bad.join('\n'));
});
test('R1 recipe signal wears the kit\'s own values in every photo place and on the logo tile', () => {
  const standard = L.kitStandard(kitBaseCss, 4);
  const { decls } = L.kitLook('signal', { bridgeCss, kitBaseCss, recipes });
  const mm = context(decls, [MAP_PLACE]);
  assert.equal(L.normalise(L.resolve(mm, '--ink')), L.normalise(L.resolve(standard, '--ink')), 'map --ink');
  for (const chain of [...PHOTO.map((p) => [p.sel]), ['.hd', '.hd .hd-mark']]) {
    const m = context(decls, chain);
    for (const t of BAND) assert.equal(L.normalise(L.resolve(m, t)), L.normalise(L.resolve(standard, t)), chain.join(' > ') + ' ' + t);
  }
});

// ---------------------------------------------------------------- R2
test('R2 a recipe other than signal shows the token-drawn home-value card; signal and the old path keep the image', () => {
  assert.ok(SHEETS.includes('.hv-pc {') && SHEETS.includes('.hv-card .c4'), 'the kit sheets no longer hold .hv-pc and .hv-card .c4');
  const OTHER = ':root[data-look]:not([data-look="signal"])';
  const rule = (sel) => L.rules(bridgeCss).find((r) => r.sels.includes(OTHER + ' ' + sel));
  const card = rule('.hv-card'), pc = rule('.hv-pc');
  assert.ok(card && pc, 'bridge.css has no rule for ' + OTHER + ' .hv-card / .hv-pc');
  assert.deepEqual(L.declarations(card.body), [['display', 'none']]);
  assert.deepEqual(L.declarations(pc.body), [['display', 'grid']]);
  // the old path never sees it: the sheet of a build without a recipe is the kit's sheets, which hold no :root[data-look]
  assert.ok(!/data-look/.test(SHEETS), 'the kit sheets (the old path) hold a data-look rule');
});

// ---------------------------------------------------------------- R3
const GENERIC = new Set(['ui-sans-serif', 'system-ui', 'ui-monospace', '-apple-system', 'sans-serif', 'serif', 'monospace', 'ui-serif']);
const firstFamily = (stack) => stack.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
const slug = (f) => f.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const kitFonts = path.join(KIT, 'design/assets/fonts');
const shippedByKit = new Set();
for (const b of read('design/assets/fonts/fonts.css').split('@font-face').slice(1)) {
  const fam = /font-family:\s*'([^']+)'/.exec(b)[1], file = /url\(([^)]+)\)/.exec(b)[1];
  if (fs.existsSync(path.join(kitFonts, file))) shippedByKit.add(fam);
}
const FONTS = path.join(L.LOOKS, 'fonts');
function families(name) {
  const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss, recipes });
  const out = new Set();
  for (const k of ['--ds-font-sans', '--ds-font-display', '--ds-font-mono']) { const f = firstFamily(L.resolve(decls, k)); if (!GENERIC.has(f)) out.add(f); }
  return [...out];
}
test('R3 the kit ships its three families itself; the others come from factory/looks/fonts', () => {
  assert.deepEqual([...shippedByKit].sort(), ['Inter Tight', 'JetBrains Mono', 'Plus Jakarta Sans']);
});
for (const name of passing) test('R3 recipe ' + name + ': every family it names has its woff2 files and its open licence', () => {
  const need = families(name).filter((f) => !shippedByKit.has(f));
  const built = LK.forRecipe(name, KIT, CSS.parse(L.stripComments(kitBaseCss)));
  for (const fam of need) {
    const dir = path.join(FONTS, slug(fam));
    assert.ok(fs.existsSync(dir), name + ' names "' + fam + '" and factory/looks/fonts/' + slug(fam) + '/ does not exist');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.woff2'));
    assert.ok(files.length >= 1, fam + ': no woff2 file');
    for (const f of files) { const b = fs.readFileSync(path.join(dir, f)); assert.equal(b.subarray(0, 4).toString('latin1'), 'wOF2', fam + '/' + f + ' is not a woff2 file'); assert.ok(b.length > 5000, fam + '/' + f + ' is too small'); }
    const lic = fs.readFileSync(path.join(dir, 'OFL.txt'), 'utf8');
    assert.ok(/SIL OPEN FONT LICENSE Version 1\.1/i.test(lic) && /Copyright/.test(lic), fam + ': OFL.txt is not the SIL Open Font License 1.1 with its copyright line');
    const faces = fs.readFileSync(path.join(dir, 'fonts.css'), 'utf8').split('@font-face').slice(1);
    assert.ok(faces.length >= files.length, fam + ': fonts.css has fewer @font-face rules than files');
    for (const f of files) assert.ok(faces.some((b) => b.includes('url(' + f + ')') && b.includes("font-family: '" + fam + "'")), fam + ': no @font-face for ' + f);
    // the page loads them the way the kit loads its own: @font-face in the page's CSS, the files under /assets/fonts/
    for (const f of files) {
      assert.ok(built.css.includes('url(/assets/fonts/' + f + ')'), name + ': the recipe CSS does not load ' + f);
      assert.ok(built.fontFiles.some((x) => x.to === f && fs.existsSync(x.from)), name + ': ' + f + ' is not in the files the build copies');
    }
    assert.ok(built.fontLicences.some((x) => x.family === fam && /SIL OPEN FONT LICENSE/i.test(x.text)), name + ': ' + fam + ' licence is not in the build\'s licence list');
  }
  if (!need.length) assert.deepEqual(built.fontFiles, [], name + ' needs no extra font and copies none');
});
test('R3 the fonts folder says where each file came from and its hash', () => {
  const src = fs.readFileSync(path.join(FONTS, 'SOURCE.md'), 'utf8');
  const files = fs.readdirSync(FONTS, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(FONTS, d.name)).filter((f) => f.endsWith('.woff2')).map((f) => path.join(FONTS, d.name, f)));
  assert.ok(files.length >= 4, 'woff2 files found: ' + files.length);
  for (const f of files) { const h = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); assert.ok(src.includes(h), path.relative(FONTS, f) + ' sha256 ' + h + ' is not in SOURCE.md'); }
});
test('R3 a family with no open licence file refuses the recipe by name, with the reason', () => {
  const tmp = path.join(os.tmpdir(), 'looks-fix-nolicence');
  assert.throws(() => LK.fontsFor(['Nonexistent Sans'], { fontsDir: tmp, kitFamilies: shippedByKit }), /"Nonexistent Sans".*(no open licence|OFL\.txt)/);
});

// ---------------------------------------------------------------- R4
test('R4 no client word in the kit or in factory/looks', (t) => {
  if (!process.env.SIGNAL_PACK) return t.skip('SIGNAL_PACK not set');
  const words = JSON.parse(fs.readFileSync(path.join(process.env.SIGNAL_PACK, 'pack.json'), 'utf8')).clientWords;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?<![A-Za-z0-9])(' + words.map(esc).join('|') + ')(?![A-Za-z0-9])', 'gi');
  const hits = [];
  (function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/\.(html|js|mjs|css|json|md|txt|svg)$/i.test(n.name)) { const s = fs.readFileSync(p, 'utf8'); for (const m of s.matchAll(re)) hits.push(path.relative(L.LOOKS, p) + ' "' + m[0] + '"'); } } })(L.LOOKS);
  assert.deepEqual(hits, [], hits.join('\n'));
});
test('R4 the old path never reads the looks layer: no look key or {"v": 4} is no recipe', () => {
  assert.equal(LK.lookSpec(undefined, null), null);
  assert.equal(LK.lookSpec({ v: 4 }, null), null);
});

// ---------------------------------------------------------------- the whole build (needs the pack; SIGNAL_WORK is the scratch folder)
const PACK = process.env.SIGNAL_PACK, WORK = process.env.SIGNAL_WORK;
const skipBuild = !(PACK && WORK) ? 'SKIPPED: set SIGNAL_PACK and SIGNAL_WORK' : false;
function build(recipe) {
  const out = path.join(WORK, 'looks-fix-' + recipe);
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, '--launch-date', '2026-12-13', '--recipe', recipe], { encoding: 'utf8', env: process.env, maxBuffer: 1 << 26, timeout: 600000 });
  assert.equal(r.status, 0, 'the build of ' + recipe + ' stopped:\n' + (r.stdout + r.stderr).slice(-1500));
  return out;
}
for (const [recipe, files] of [['forest-lime', ['hanken-grotesk-normal.woff2', 'ibm-plex-mono-400.woff2']], ['ember-poster', []], ['signal', []]]) {
  test('R1-R3 the built site of ' + recipe + ' carries the roles, the card rules and its fonts', { skip: skipBuild }, () => {
    const out = build(recipe);
    const home = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.ok(home.includes('data-look="' + recipe + '"'));
    assert.ok(home.includes(':root[data-look] #hero.hb{') || home.includes(':root[data-look] .hd,'), 'the home page has no scoped photo rules in its CSS');
    assert.ok(home.includes(':root[data-look]:not([data-look="signal"]) .hv-card{display:none}'), 'home page lacks the rule that hides the image card');
    assert.ok(home.includes(':root[data-look]:not([data-look="signal"]) .hv-pc{display:grid}'), 'home page lacks the rule that shows the token card');
    assert.ok(home.includes(':root[data-look] .hd .hd-mark{--deep:var(--ds-bg-logo)}'), 'home page lacks the logo tile rule');
    for (const f of files) { assert.ok(fs.existsSync(path.join(out, 'assets/fonts', f)), f + ' is not in the build'); assert.ok(home.includes('url(/assets/fonts/' + f + ')'), f + ' is not loaded by the page'); }
    if (files.length) assert.ok(/Hanken Grotesk/.test(fs.readFileSync(path.join(out, 'assets/fonts/LICENSES.md'), 'utf8')), 'assets/fonts/LICENSES.md names no recipe family');
  });
}
