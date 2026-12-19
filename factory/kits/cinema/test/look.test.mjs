// R2 to R4 proofs: the cinema kit wears a look. The door (pack.json "look" / --recipe), the bridge, "same look" (brass-paper gives the sheet's own
// colours back), the guard (every recipe passes or is refused by name), the table of literals, and builds of the sheet with a recipe.
// Builds need CINEMA_PACK (the pack folder); without it those tests are SKIPPED, never passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as L from '../../../looks/lib/look.mjs';
import * as K from '../look.mjs';
import { censusCss, censusSource, SOURCE_FILES, literalsIn } from '../tools/look-census.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = process.env.CINEMA_PACK;
const SKIP = PACK ? false : 'SKIPPED: set CINEMA_PACK to build with a recipe';
const SHEET = K.sheetCss();
const RECIPES = L.readRecipes();

// ---------------------------------------------------------------- R2 the door
test('R2 no look key, or {"v": 4}, is today\'s path; a recipe by pack.json or by --recipe; anything else is refused', () => {
  assert.equal(K.lookSpec(undefined, null), null);
  assert.equal(K.lookSpec({ v: 4 }, null), null);
  assert.deepEqual(K.lookSpec({ recipe: 'brass-paper' }, null), { recipe: 'brass-paper' });
  assert.deepEqual(K.lookSpec(undefined, 'forest-lime'), { recipe: 'forest-lime' });
  assert.deepEqual(K.lookSpec({ recipe: 'brass-paper' }, 'forest-lime'), { recipe: 'forest-lime' }, 'the command line wins');
  assert.throws(() => K.lookSpec({ v: 3 }, null), /look must be/);
  assert.throws(() => K.lookSpec({ recipe: '' }, null), /recipe name/);
});

// ---------------------------------------------------------------- R2 the bridge
test('R2 the bridge is one :root block that maps every kit colour token and both font tokens to a --ds- role, and holds no colour literal', () => {
  const b = K.bridged();
  assert.deepEqual([...b.keys()].sort(), [...K.BRIDGED].sort());
  for (const [k, v] of b) {
    assert.match(v, /^(var\(--ds-[a-z0-9-]+\)|color-mix\(in srgb,.*\))$/, k + ' is not read from a role: ' + v);
    assert.deepEqual(literalsIn(v), [], k + ' holds a colour literal');
    for (const [, role] of v.matchAll(/var\((--ds-[a-z0-9-]+)\)/g)) assert.ok(L.flatten('brass-paper', RECIPES).has(role), k + ' reads ' + role + ', which no recipe sets');
  }
});
test('R2 the bridge reads only the roles of the farm and of site-roles.css, in the 14 + 2 names the sheet defines', () => {
  const sheetTokens = new Set([...L.rules(SHEET).find((r) => r.sels[0] === ':root').body.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  for (const t of K.BRIDGED) assert.ok(sheetTokens.has(t), 'the sheet\'s :root block does not define ' + t);
});

// ---------------------------------------------------------------- R3 same look
// The tokens whose roles carry no source value: the lifted tone of the dark band and the hairline on it. They are derived (color-mix) and differ
// from the sheet's value by at most 3 per channel (alpha equal). Any other difference fails.
const DERIVED = { '--night-2': 3, '--line-dark': 2 };
test('R3 recipe brass-paper through the bridge gives every kit colour token the sheet\'s own colour; the derived ones differ by at most 3 per channel', () => {
  const m = K.kitMap('brass-paper'), std = L.kitStandard(SHEET, 4), differ = [];
  for (const t of K.COLOUR_TOKENS) {
    const a = L.parseColor(L.resolve(m, t)), b = L.parseColor(std.get(t));
    const d = Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
    assert.ok(Math.abs(a.a - b.a) < 0.0005, t + ' alpha ' + a.a + ' vs ' + b.a);
    if (d > 0.5) differ.push(t + ' ' + Math.round(d));
    if (!DERIVED[t]) assert.ok(d <= 0.5, t + ' differs by ' + d + ': recipe ' + L.resolve(m, t) + ' sheet ' + std.get(t));
    else assert.ok(d <= DERIVED[t], t + ' differs by ' + d + ' (limit ' + DERIVED[t] + ')');
  }
  assert.deepEqual(differ.map((x) => x.split(' ')[0]).sort(), ['--line-dark', '--night-2']);
});
test('R3 the fonts: brass-paper reads Belleza for headings and Lato for body, as the sheet does', () => {
  const m = K.kitMap('brass-paper');
  assert.equal(L.resolve(m, '--serif').split(',')[0].replace(/["']/g, '').trim(), 'Belleza');
  assert.equal(L.resolve(m, '--sans').split(',')[0].replace(/["']/g, '').trim(), 'Lato');
});

// ---------------------------------------------------------------- R4 the guard
// The recipes of recipes.json, passed or refused by the cinema pairs. A change in the farm or in the pairs moves this list.
const PASSED = ['brass-paper', 'forest-lime', 'omnikom-io-draft', 'omnikom-paper', 'signal'];
const REFUSED = ['brass-night', 'ember-poster', 'omnikom-night', 'planify-dark', 'planify-light', 'signal-sheet', 'soft-cobalt'];
test('R4 every recipe of recipes.json passes the cinema pairs or is refused by name, with the pair and the ratio; the lists are pinned', () => {
  const names = Object.keys(RECIPES.recipes).sort();
  assert.deepEqual([...PASSED, ...REFUSED].sort(), names, 'a recipe is in neither list');
  const passed = [], refused = [];
  for (const n of names) {
    const why = K.refusal(n, RECIPES);
    if (why === null) passed.push(n);
    else { refused.push(n); assert.match(why, new RegExp('^recipe "' + n + '" is refused: (--|#)[\\w-]+ on [^;]+ is \\d+(\\.\\d+)?:1, needs 4\\.5:1')); }
  }
  assert.deepEqual(passed, PASSED);
  assert.deepEqual(refused, REFUSED);
});
test('R4 the pairs hold the places the brief names: text, muted, accent text on paper and stone; text, muted, accent on night and night-2; text on the accent fill; text over a photo', () => {
  const have = new Set(K.PAIRS.map(([f, b]) => f + ' on ' + b));
  for (const p of ['--text on --paper', '--text on --stone', '--mute on --paper', '--mute on --stone', '--brass-deep on --paper', '--brass-deep on --stone',
    '--white on --night', '--white on --night-2', '--mute-dark on --night', '--mute-dark on --night-2', '--brass-hi on --night', '--brass-hi on --night-2', '--ink on --brass']) assert.ok(have.has(p), 'no pair ' + p);
  const g = K.guard(K.kitMap('brass-paper'));
  assert.ok(g.ratios.some((r) => /photo/.test(r.pair) && /mid-grey/.test(r.pair)) && g.ratios.some((r) => /photo/.test(r.pair) && /white photo/.test(r.pair)), 'no photo pair');
  assert.deepEqual(g.failures, []); assert.deepEqual(g.unresolved, []);
});
test('R4 a recipe that fails one pair is refused, and the refusal names that pair', () => {
  const rec = JSON.parse(JSON.stringify(RECIPES));
  const m = K.kitMap('brass-paper', rec);
  m.set('--ds-text-accent', '#c9a96e');   // the accent text on paper: too light
  const g = K.guard(m);
  assert.deepEqual(g.failures.map((f) => f.pair), ['--brass-deep on --paper', '--brass-deep on --stone', '--white on --brass-deep'].filter((p) => g.failures.some((f) => f.pair === p)));
  assert.ok(g.failures.some((f) => f.pair === '--brass-deep on --paper'));
});

// ---------------------------------------------------------------- R2 the table of literals
test('R4 fonts: a recipe whose family is neither in the pack fonts.css nor in factory/looks/fonts is refused by name; the list is pinned', () => {
  const FC = "@font-face{font-family:'Belleza';src:url(a.woff2)}@font-face{font-family:'Lato';src:url(b.woff2)}";
  const names = Object.keys(L.readRecipes().recipes);
  const noFont = names.filter((n) => K.fontRefusal(n, FC));
  assert.deepEqual(noFont, ['signal', 'planify-light', 'planify-dark', 'ember-poster', 'signal-sheet', 'omnikom-night', 'omnikom-paper']);
  assert.match(K.fontRefusal('signal', FC), /^recipe "signal" is refused: font family "Inter Tight" has no open licence file/);
  // the colour-clean recipes that can be built at all: pass colour and fonts
  assert.deepEqual(names.filter((n) => !K.refusal(n) && !K.fontRefusal(n, FC)), ['forest-lime', 'omnikom-io-draft', 'brass-paper']);
  // the pack's own families count: with its three families in the pack fonts.css the same recipe is no longer refused for fonts
  assert.equal(K.fontRefusal('signal', FC + "@font-face{font-family:'Inter Tight';src:url(c.woff2)}@font-face{font-family:'Plus Jakarta Sans';src:url(d.woff2)}@font-face{font-family:'JetBrains Mono';src:url(e.woff2)}"), null);
});

test('R2 a group (a) literal of the sheet or of the sources that is not in the table fails here', () => {
  const c = censusCss(SHEET), missing = [];
  for (const l of c.literals) if (l.group === 'a' && !K.TABLE[l.canon]) missing.push(l.canon + ' (' + l.sel + ')');
  for (const f of SOURCE_FILES) for (const r of censusSource(fs.readFileSync(path.join(KIT, f), 'utf8'), f, c.tokens)) if (r.group === 'a' && !K.TABLE[r.canon]) missing.push(r.canon + ' (' + f + ':' + r.line + ')');
  assert.deepEqual(missing, []);
});
test('R2 every table entry is a group (a) literal that is read somewhere, and its replacement is the same colour as the literal (computed from the kit\'s own token values)', () => {
  const c = censusCss(SHEET), used = new Set(c.literals.filter((l) => l.group === 'a').map((l) => l.canon));
  for (const f of SOURCE_FILES) for (const r of censusSource(fs.readFileSync(path.join(KIT, f), 'utf8'), f, c.tokens)) if (r.group === 'a') used.add(r.canon);
  assert.deepEqual(Object.keys(K.TABLE).filter((k) => !used.has(k)), [], 'dead entries');
  const std = L.kitStandard(SHEET, 4);
  for (const [lit, rep] of Object.entries(K.TABLE)) {
    const flat = new Map(std);   // the kit's own token values
    const got = L.parseColor(L.resolveText(flat, rep)), want = L.parseColor(lit);
    for (const ch of ['r', 'g', 'b']) assert.ok(Math.abs(got[ch] - want[ch]) < 0.5, lit + ' -> ' + rep + ' channel ' + ch + ': ' + got[ch] + ' vs ' + want[ch]);
    assert.ok(Math.abs(got.a - want.a) < 0.0005, lit + ' -> ' + rep + ' alpha ' + got.a + ' vs ' + want.a);
  }
});
test('R2 the sheet on the recipe path: one token block first, no token set elsewhere, no group (a) literal left, groups (b) and (c) as they were', () => {
  const worn = K.wearSheet(SHEET, 'brass-paper');
  const before = censusCss(SHEET), after = censusCss(worn);
  assert.deepEqual(after.literals.filter((l) => l.group === 'a'), [], 'a group (a) literal is still written');
  const key = (c, g) => c.literals.filter((l) => l.group === g).map((l) => l.canon + ' ' + l.count).join('|');
  assert.equal(key(after, 'b'), key(before, 'b')); assert.equal(key(after, 'c'), key(before, 'c'));
  assert.deepEqual(after.other, before.other);
  assert.match(worn, /^:root\{/);
  assert.equal([...worn.matchAll(/--paper\s*:/g)].length, 1, '--paper is set once');
  assert.equal([...worn.matchAll(/--ds-bg-surface\s*:/g)].length, 1);
  assert.match(worn, /--paper:var\(--ds-bg-surface\)/);
  for (const t of K.BRIDGED) assert.equal([...worn.matchAll(new RegExp('(?<![\\w-])' + t + '\\s*:', 'g'))].length, 1, t + ' is set more than once');
  assert.match(worn, /--m:\s*max\(/, 'the scale tokens stay');
});
test('R2 a sheet whose :root block lacks a token the bridge sets is refused', () => {
  assert.throws(() => K.wearSheet(SHEET.replace('--brass-deep: #7E5F33;', ''), 'brass-paper'), /expected exactly/);
});

// ---------------------------------------------------------------- R2 builds
const WORK = process.env.CINEMA_TEST_WORK || fs.mkdtempSync(path.join(os.tmpdir(), 'cinema-look-'));
function build(tag, args, env = {}) {
  const out = path.join(WORK, tag + '-' + Date.now());
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, ...args], { env: { ...process.env, CINEMA_MEDIA_READONLY: '1', ...env }, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600000 });
  return { out, r };
}
const read = (out, f) => fs.readFileSync(path.join(out, f), 'utf8');
const cssOf = (out) => { const d = path.join(out, 'assets/v4'); return read(out, 'assets/v4/' + fs.readdirSync(d).find((f) => /^site\.[a-f0-9]{10}\.css$/.test(f))); };
test('R2 a recipe build (--recipe forest-lime): the pages are marked, the sheet has one recipe block, the fonts of the recipe are shipped with their licences', { skip: SKIP }, () => {
  const { out, r } = build('forest-lime', ['--recipe', 'forest-lime']);
  assert.equal(r.status, 0, String(r.stdout).slice(-800) + String(r.stderr).slice(-800));
  for (const f of ['index.html', 'neighborhoods/index.html']) assert.match(read(out, f), /<html lang="en-US" data-look="forest-lime">/);
  const css = cssOf(out);
  assert.match(css, /--paper:var\(--ds-bg-surface\)/); assert.doesNotMatch(css, /--paper:#/i);
  const fonts = fs.readdirSync(path.join(out, 'assets/fonts'));
  assert.ok(fonts.some((f) => /^hanken-grotesk.*\.woff2$/.test(f)), 'no Hanken Grotesk file: ' + fonts.join(','));
  assert.match(read(out, 'assets/fonts/LICENSES.md'), /Hanken Grotesk[\s\S]*SIL OPEN FONT LICENSE/i);
  const theme = /<meta name="theme-color" content="([^"]+)">/.exec(read(out, 'index.html'))[1];
  assert.equal(theme, K.colourOf('forest-lime', '--night'));
});
test('R2 a recipe through pack.json "look" builds the same bytes as --recipe', { skip: SKIP }, () => {
  // a pack folder that is the pack with a look key: pack.json is a modified copy, only .deps is a link, the rest is copied (the pack is read only)
  const tmp = fs.mkdtempSync(path.join(WORK, 'pack-look-'));
  for (const e of fs.readdirSync(PACK, { withFileTypes: true })) {
    if (e.name === 'pack.json') continue;
    if (e.isDirectory() && e.name === '.deps') fs.symlinkSync(path.join(PACK, e.name), path.join(tmp, e.name), 'junction');   // the pinned libraries (165 MB) are linked, the rest copied
    else fs.cpSync(path.join(PACK, e.name), path.join(tmp, e.name), { recursive: true });
  }
  fs.writeFileSync(path.join(tmp, 'pack.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8')), look: { recipe: 'brass-paper' } }));
  const a = build('via-arg', ['--recipe', 'brass-paper']);
  assert.equal(a.r.status, 0, String(a.r.stdout).slice(-600) + String(a.r.stderr).slice(-600));
  const out = path.join(WORK, 'via-json-' + Date.now());
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', tmp, '--out', out], { env: { ...process.env, CINEMA_MEDIA_READONLY: '1' }, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600000 });
  assert.equal(r.status, 0, String(r.stdout).slice(-600) + String(r.stderr).slice(-600));
  for (const f of ['index.html', 'neighborhoods/index.html']) { assert.equal(read(out, f), read(a.out, f), f); assert.match(read(out, f), /data-look="brass-paper"/); }
  assert.equal(cssOf(out), cssOf(a.out));
});
test('R2 a refused recipe stops the build by name before anything is written', { skip: SKIP }, () => {
  const { out, r } = build('refused', ['--recipe', 'omnikom-night']);
  assert.notEqual(r.status, 0);
  assert.match(String(r.stdout) + String(r.stderr), /BUILD STOPPED: LOOK recipe "omnikom-night" is refused: --white on --night is \d/);
  assert.equal(fs.existsSync(out), false, 'the output folder was made');
});
test('R4 a recipe whose font is missing stops the build by name before anything is written', { skip: SKIP }, () => {
  const { out, r } = build('font-refused', ['--recipe', 'signal']);
  assert.equal(r.status, 1);
  assert.match(String(r.stderr) + String(r.stdout), /BUILD STOPPED: LOOK recipe "signal" is refused: font family "Inter Tight" has no open licence file/);
  assert.ok(!fs.existsSync(out), 'no output folder');
});

test('R2 an unknown recipe stops the build and lists the known ones', { skip: SKIP }, () => {
  const { r } = build('unknown', ['--recipe', 'nope']);
  assert.notEqual(r.status, 0);
  assert.match(String(r.stdout) + String(r.stderr), /BUILD STOPPED: LOOK unknown recipe "nope"; known: signal, /);
});
