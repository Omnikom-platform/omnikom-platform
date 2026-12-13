// Job CINEMA-LOOK: the look of a second source generator, taken as facets (values only) and worn by the Signal kit.
//  R1 facets: brass-paper and brass-night (palette), belleza-lato (type), straight-edge (shape), long-shade (depth). Every value below is
//     written out here from the source style sheet (:root block and its rules), so this test does not read the facets to learn what they should hold.
//  R2 recipes brass-paper and brass-night are in recipes.json and pass every guard (every-recipe.test.mjs and looks-fix.test.mjs run them too).
//  R3 Belleza and Lato ship as woff2 with their open licence and sha256 (looks-fix.test.mjs checks every family a passing recipe names).
//  R5 no client word in factory/looks or in the kit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../lib/look.mjs';

const KIT = path.join(L.LOOKS, '..', 'kits', 'signal');
const readKit = (...p) => fs.readFileSync(path.join(KIT, ...p), 'utf8');
const recipes = L.readRecipes();
const bridgeCss = readKit('design/foundations/bridge.css'), kitBaseCss = readKit('design/foundations/base.css');
const roles = L.rules(fs.readFileSync(path.join(L.LOOKS, 'site-roles.css'), 'utf8')).find((r) => r.sels[0] === ':root');
const rolesMap = new Map(L.declarations(roles.body));
const map = (axis, id) => new Map(L.facetDecls(axis, id));
const norm = (v) => L.normalise(v).replace(/(?<![\d])\.(\d)/g, '0.$1');   // .14 and 0.14 are one number
const same = (m, k, want, why) => { assert.ok(m.has(k), k + ' is not set'); assert.equal(norm(m.get(k)), norm(want), (why || k) + ': ' + k + ' is ' + m.get(k) + ', the source has ' + want); };

// ---------------------------------------------------------------- R1
test('R1 palette brass-paper: the light ground of the source (paper, stone, ink, brass, night band)', () => {
  const m = map('palette', 'brass-paper');
  same(m, '--ds-bg-app', '#FBFAF7', 'paper');
  same(m, '--ds-bg-surface', '#FBFAF7', 'paper');
  same(m, '--ds-bg-sunken', '#F1EEE8', 'stone');
  same(m, '--ds-text-primary', '#0F100E', 'ink');
  same(m, '--ds-text-body', '#24231F', 'text');
  same(m, '--ds-text-secondary', '#5E5B53', 'mute');
  same(m, '--ds-border-default', 'rgba(15,16,14,.14)', 'line');
  same(m, '--ds-bg-accent', '#A88450', 'brass');
  same(m, '--ds-text-accent', '#7E5F33', 'brass-deep: brass for small text on paper');
  same(m, '--ds-text-accent-on-band', '#D9BC88', 'brass-hi');
  same(m, '--ds-bg-inverse', '#0E1512', 'night band');
  same(m, '--ds-text-inverse-soft', '#A9ADA5', 'mute-dark');
  same(m, '--ds-ink', '#0F100E', 'ink');
  same(m, '--ds-border-focus', '#A88450', 'focus ring is brass');
});
test('R1 palette brass-night: the night ground of the source (night, night-2, brass-hi on dark)', () => {
  const m = map('palette', 'brass-night');
  same(m, '--ds-bg-surface', '#0E1512', 'night');
  same(m, '--ds-bg-app', '#0E1512', 'night');
  same(m, '--ds-bg-sunken', '#16201B', 'night-2');
  same(m, '--ds-text-primary', '#FFFFFF', 'headings on a night band are #fff');
  same(m, '--ds-text-body', '#E9E7E1', 'text on a night band');
  same(m, '--ds-text-secondary', '#A9ADA5', 'mute-dark');
  same(m, '--ds-text-accent', '#D9BC88', 'brass-hi');
  same(m, '--ds-bg-accent', '#D9BC88', 'brass-hi');
  same(m, '--ds-text-on-accent', '#0F100E', 'ink');
  same(m, '--ds-border-default', 'rgba(233,217,184,.16)', 'line-dark');
  same(m, '--ds-border-focus', '#D9BC88', 'focus on dark');
  same(m, '--ds-ink', '#0F100E', 'ink');
  assert.match(m.get('color-scheme') || '', /dark/);
});
test('R1 type belleza-lato: Belleza display, Lato text, the weights, tracking and case of headings and eyebrows', () => {
  const m = map('type', 'belleza-lato');
  assert.match(m.get('--ds-font-display'), /^["']?Belleza["']?,/, 'display is Belleza first');
  assert.match(m.get('--ds-font-sans'), /^["']?Lato["']?,/, 'text is Lato first');
  assert.match(m.get('--ds-font-mono'), /^["']?Lato["']?,/, 'eyebrows are Lato: the source has no mono face, so the mono role takes the text face');
  same(m, '--ds-weight-display', '400', 'h2 font-weight');
  same(m, '--ds-tracking-display', '.035em', 'h2 letter-spacing');
  same(m, '--ds-case-display', 'uppercase', 'h2 text-transform');
  same(m, '--ds-tracking-eyebrow', '.14em', '.eyebrow letter-spacing');
});
test('R1 shape straight-edge: every corner square; the source rounds only circles and one pill', () => {
  const m = map('shape', 'straight-edge');
  for (const k of ['--ds-radius-xs', '--ds-radius-sm', '--ds-radius-md', '--ds-radius-lg', '--ds-radius-xl', '--ds-radius-control', '--ds-radius-control-sm']) same(m, k, '0', 'buttons, cards, fields and panels have border-radius 0');
});
test('R1 depth long-shade: the source has only long, low, wide shadows with a negative spread', () => {
  const m = map('depth', 'long-shade');
  same(m, '--ds-shadow-1', '0 16px 40px -22px rgba(10,11,10,.5)', 'the grail and the toast');
  same(m, '--ds-shadow-2', '0 40px 80px -40px rgba(15,16,14,.35)', 'the mega panel');
  same(m, '--ds-shadow-3', '0 50px 100px -50px rgba(0,0,0,.5)', 'the value card');
});
test('R1 every facet file exists under factory/looks/facets', () => {
  for (const [axis, id] of [['palette', 'brass-paper'], ['palette', 'brass-night'], ['type', 'belleza-lato'], ['shape', 'straight-edge'], ['depth', 'long-shade']]) {
    const f = path.join(L.LOOKS, 'facets', axis, id + '.css');
    assert.ok(fs.existsSync(f), 'factory/looks/facets/' + axis + '/' + id + '.css does not exist');
  }
});

// ---------------------------------------------------------------- the two new roles (case of display headings, tracking of eyebrows)
test('R1 the case and eyebrow roles: defaults change nothing; the bridge applies them to the display headings and the eyebrows', () => {
  assert.equal(rolesMap.get('--ds-case-display'), 'inherit', 'default case is the browser\'s own: no change for any look that does not set it');
  assert.equal(rolesMap.get('--ds-tracking-eyebrow'), '0.12em', 'default eyebrow tracking is the kit\'s own');
  const scoped = L.scopedRules(bridgeCss);
  const find = (sel) => scoped.find((r) => r.sels.includes(sel));
  for (const sel of ['h1', '.title', '.pg-prose h2']) { const r = find(sel); assert.ok(r, 'bridge.css has no scoped rule for ' + sel); assert.deepEqual(r.decls, [['text-transform', 'var(--ds-case-display)']]); }
  for (const sel of ['.tr-pre', '.hv-pc-eb', '.ft-h', '.hv-b h3']) { const r = find(sel); assert.ok(r, 'bridge.css has no scoped rule for ' + sel); assert.deepEqual(r.decls, [['letter-spacing', 'var(--ds-tracking-eyebrow)']]); }
});
test('R1 recipe signal is not moved by the two roles (case inherits, eyebrow tracking is the kit\'s 0.12em)', () => {
  const { decls } = L.kitLook('signal', { bridgeCss, kitBaseCss, recipes });
  assert.equal(L.resolve(decls, '--ds-case-display'), 'inherit');
  assert.equal(L.resolve(decls, '--ds-tracking-eyebrow'), '0.12em');
});

// ---------------------------------------------------------------- R2
const NEW = { 'brass-paper': { palette: 'brass-paper' }, 'brass-night': { palette: 'brass-night' } };
for (const [name, want] of Object.entries(NEW)) {
  test('R2 recipe ' + name + ' is in recipes.json, passes every guard, and is made of the five facets', () => {
    const r = recipes.recipes[name];
    assert.ok(r, name + ' is not in recipes.json');
    assert.deepEqual({ ...r }, { palette: want.palette, depth: 'long-shade', shape: 'straight-edge', type: 'belleza-lato', density: 'comfortable' });
    assert.equal(recipes.refused[name], undefined, name + ' is refused: ' + JSON.stringify(recipes.refused[name]));
    const { decls } = L.kitLook(name, { bridgeCss, kitBaseCss, recipes });
    const res = L.checkLook(decls, L.scopedRules(bridgeCss));
    assert.deepEqual(res.unresolved, []);
    assert.deepEqual(res.failures, [], name + ' fails: ' + res.failures.map((f) => f.pair + ' ' + f.ratio).join('; '));
  });
}

// ---------------------------------------------------------------- R3
for (const [slug, family, n] of [['belleza', 'Belleza', 1], ['lato', 'Lato', 2]]) {
  test('R3 ' + family + ' ships as woff2 with its open licence', () => {
    const dir = path.join(L.LOOKS, 'fonts', slug);
    assert.ok(fs.existsSync(dir), dir + ' does not exist');
    assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.woff2')).length, n);
    assert.match(fs.readFileSync(path.join(dir, 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/i);
    assert.match(fs.readFileSync(path.join(L.LOOKS, 'fonts', 'SOURCE.md'), 'utf8'), new RegExp('## ' + family));
  });
}
test('R3 fetch-fonts.mjs fetches a named family alone and leaves the files of the others as they are', () => {
  const src = fs.readFileSync(path.join(L.LOOKS, 'fetch-fonts.mjs'), 'utf8');
  assert.match(src, /process\.argv\.slice\(2\)/, 'fetch-fonts.mjs takes the family slugs to fetch as arguments');
  assert.match(src, /slug: 'belleza'/);
  assert.match(src, /slug: 'lato'/);
});

// ---------------------------------------------------------------- R5
test('R5 no client word in factory/looks or in the kit (the four names of the second source, and the pack\'s own words when SIGNAL_PACK is set)', () => {
  const words = ['Fran' + 'cine', 'Masu' + 'di', 'V' + 'TV', 'E' + 'li'];   // written in halves so this file does not hold them
  if (process.env.SIGNAL_PACK) words.push(...JSON.parse(fs.readFileSync(path.join(process.env.SIGNAL_PACK, 'pack.json'), 'utf8')).clientWords);
  const esc = (s) => s.replace(/[.*+?^$\{}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(?<![A-Za-z0-9])(' + words.map(esc).join('|') + ')(?![A-Za-z0-9])', 'gi');
  const hits = [];
  for (const root of [L.LOOKS, KIT]) (function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/\.(html|js|mjs|css|json|md|txt|svg|xml)$/i.test(n.name)) { const s = fs.readFileSync(p, 'utf8'); for (const m of s.matchAll(re)) hits.push(path.relative(root, p) + ':' + s.slice(0, m.index).split('\n').length + ' "' + m[0] + '"'); } } })(root);
  assert.deepEqual(hits, [], hits.slice(0, 30).join('\n'));
});

// ---------------------------------------------------------------- the whole build (needs the pack; SIGNAL_WORK is the scratch folder)
import { spawnSync } from 'node:child_process';
const PACK = process.env.SIGNAL_PACK, WORK = process.env.SIGNAL_WORK;
const skipBuild = !(PACK && WORK) ? 'SKIPPED: set SIGNAL_PACK and SIGNAL_WORK' : false;
for (const [recipe, files] of [['brass-paper', ['belleza-normal.woff2', 'lato-400.woff2', 'lato-700.woff2']], ['brass-night', ['belleza-normal.woff2', 'lato-400.woff2', 'lato-700.woff2']]]) {
  test('R1-R3 the built site of ' + recipe + ' wears the facets: names, rules and fonts are in the page', { skip: skipBuild }, () => {
    const out = path.join(WORK, 'cinema-' + recipe);
    const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, '--launch-date', '2026-12-13', '--recipe', recipe], { encoding: 'utf8', env: process.env, maxBuffer: 1 << 26, timeout: 600000 });
    assert.equal(r.status, 0, 'the build of ' + recipe + ' stopped:\n' + (r.stdout + r.stderr).slice(-1500));
    const home = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.ok(home.includes('data-look="' + recipe + '"'));
    assert.ok(home.includes(':root[data-look] h1,:root[data-look] .title,:root[data-look] .pg-prose h2{text-transform:var(--ds-case-display)}'), 'the page lacks the case rule');
    assert.ok(home.includes(':root[data-look] .tr-pre,:root[data-look] .hv-pc-eb,:root[data-look] .ft-h,:root[data-look] .hv-b h3{letter-spacing:var(--ds-tracking-eyebrow)}'), 'the page lacks the eyebrow tracking rule');
    assert.ok(home.includes('--ds-case-display:uppercase') && home.includes('--ds-tracking-eyebrow:.14em'), 'the page\'s :root block does not carry the type facet');
    for (const f of files) { assert.ok(fs.existsSync(path.join(out, 'assets/fonts', f)), f + ' is not in the build'); assert.ok(home.includes('url(/assets/fonts/' + f + ')'), f + ' is not loaded by the page'); }
    const lic = fs.readFileSync(path.join(out, 'assets/fonts/LICENSES.md'), 'utf8');
    assert.ok(/Belleza/.test(lic) && /Lato/.test(lic), 'assets/fonts/LICENSES.md names no Belleza or Lato');
  });
}
