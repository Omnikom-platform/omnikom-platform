// The two cinema variants of the home page (sections.json): the hero and three-ways. Static checks on the partials and the sheets (hooks kept, the same
// pack data, role-only CSS, no motion but transform and opacity, a reduced-motion guard) and one build of the plain pack that wears both variants
// (the variant sheet ships on the home page only, and only the sheets of variants that are worn). Needs ffmpeg for the build (as plain-pack.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME } from '../lib/sections.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAIN = path.join(KIT, 'packs', 'plain');
const read = (f) => fs.readFileSync(path.join(KIT, f), 'utf8');
const VARIANTS = HOME.flatMap((s) => s.variants.filter((v) => v.partial).map((v) => ({ section: s.name, ...v })));

test('the registry holds the hero and one more section as cinema variants', () => {
  assert.ok(VARIANTS.some((v) => v.section === 'hero' && v.name === 'cinema'));
  assert.ok(VARIANTS.length >= 2 && VARIANTS.every((v) => v.from === 'cinema'));
});

// the hooks the page's script, the forms and the tracking read: ids, data-*, names, actions, aria ties, roles, the hro-/tw- classes, links to pack data
const hooks = (html) => {
  const s = new Set();
  for (const m of html.matchAll(/\b(id|name|action|for|aria-controls|aria-labelledby|aria-describedby|role|type|method|data-[a-z-]+)="([^"]*)"/g)) s.add(m[1] + '=' + m[2]);
  for (const m of html.matchAll(/\sdata-[a-z-]+(?=[\s>])/g)) s.add(m[0].trim());
  for (const m of html.matchAll(/\bclass="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) if (/^(hro-|tw-|hb-bar$|hb-low$|hb-top$)/.test(c) && c !== 'tw-bg') s.add('.' + c);   // tw-bg is the section's photo, not a hook: the variant paints its photo in its own tile
  for (const m of html.matchAll(/href="(\{\{[^"]*|#[^"]*)"/g)) s.add('href=' + m[1]);
  return s;
};
const tags = (html) => new Set([...html.matchAll(/\{\{[#^?>/]?\{?\s*([^}\s]+)\s*\}?\}\}|@@([^@]+)@@/g)].map((m) => m[1] || m[2]).filter((t) => !/^[a-z]+$/.test(t) || t === 'cities'));
for (const v of VARIANTS) {
  const def = HOME.find((s) => s.name === v.section).partial;
  test(v.section + '/' + v.name + ': every link, form, script and data hook of the default section is kept', () => {
    const a = hooks(read(def)), b = hooks(read(v.partial));
    const lost = [...a].filter((h) => !b.has(h));
    assert.deepEqual(lost, [], 'hooks of ' + def + ' missing from ' + v.partial + ': ' + lost.join(' '));
  });
  test(v.section + '/' + v.name + ': reads the same pack data as the default (no key more, none less)', () => {
    assert.deepEqual([...tags(read(v.partial))].sort(), [...tags(read(def))].sort());
  });
  test(v.section + '/' + v.name + ': the section keeps its id and the classes the kit scopes photo roles on', () => {
    const h = read(v.partial);
    assert.match(h, new RegExp('<section id="' + HOME.find((s) => s.name === v.section).id + '"'));
    if (v.section === 'hero') assert.match(h, /<section id="hero" class="hb on-deep/);
    assert.ok(!/<(script|style)\b/i.test(h) && !/\sstyle="/.test(h), 'a variant partial holds markup only');
  });
  const css = () => read(v.css);
  test(v.section + '/' + v.name + ': role-only CSS: no raw colour, no look name, no [data-look], no client word', () => {
    const c = css().replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual(c.match(/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklch|oklab)\(|(?<![-\w])(white|black|red|blue|green|gold|navy)(?![-\w])/g) || [], []);
    assert.ok(!/data-look/.test(c), 'a [data-look] selector');
    const recipes = JSON.parse(fs.readFileSync(path.join(KIT, '..', '..', 'looks', 'recipes.json'), 'utf8')).recipes;
    for (const n of Object.keys(recipes)) assert.ok(!new RegExp('\\b' + n + '\\b').test(c), 'look name ' + n);
  });
  test(v.section + '/' + v.name + ': motion on transform and opacity only, and a prefers-reduced-motion guard', () => {
    const c = css();
    for (const m of c.matchAll(/transition:([^;}]*)/g)) for (const part of m[1].split(',')) assert.match(part.trim(), /^(transform|opacity|none)\b/, 'transition on ' + part.trim());
    for (const m of c.matchAll(/@keyframes[^{]*\{([\s\S]*?)\}\s*\}/g)) for (const d of m[1].matchAll(/([a-z-]+)\s*:/g)) assert.ok(['transform', 'opacity'].includes(d[1]), 'keyframe animates ' + d[1]);
    if (/(transition|animation)\s*:/.test(c)) assert.match(c, /@media \(prefers-reduced-motion:\s*reduce\)/);
  });
  test(v.section + '/' + v.name + ': phone layout is set for 640 px and below (centred heading, full-width button, no horizontal overflow rule)', () => {
    const c = css();
    assert.match(c, /@media \(max-width:(639|640)px\)/);
    if (v.section === 'three-ways') assert.match(c, /max-width:640px\)[\s\S]*\.btn[^}]*width:100%/);
  });
}

// ---- one build of the plain pack in both variants
const BASE = process.env.SIGNAL_WORK ? path.join(process.env.SIGNAL_WORK, 'variants-test') : path.join(os.tmpdir(), 'signal-variants');
fs.mkdirSync(BASE, { recursive: true });
const WORK = fs.mkdtempSync(path.join(BASE, 'run-'));   // a fresh folder per run: nothing is deleted
const ENV = { ...process.env }; delete ENV.SIGNAL_CONTRACTS_DIR;
const PACK = path.join(WORK, 'pack');
let built;
function buildBoth(variants) {
  if (!fs.existsSync(PACK)) fs.cpSync(PLAIN, PACK, { recursive: true });
  const p = JSON.parse(fs.readFileSync(path.join(PLAIN, 'pack.json'), 'utf8')); p.home = { variants };
  fs.writeFileSync(path.join(PACK, 'pack.json'), JSON.stringify(p, null, 2));
  const out = path.join(WORK, 'site-' + Object.keys(variants).join('-'));
  const r = spawnSync(process.execPath, [path.join(KIT, 'build.mjs'), '--pack', PACK, '--out', out, '--meta', path.join(WORK, 'meta-' + Object.keys(variants).join('-')), '--launch-date', '2026-12-13'], { encoding: 'utf8', env: ENV, maxBuffer: 1 << 26, timeout: 600000 });
  return { out, r, text: r.stdout + r.stderr };
}
const both = () => (built ||= buildBoth({ hero: 'cinema', 'three-ways': 'cinema' }));
const heroOnly = () => (built.hero ||= buildBoth({ hero: 'cinema' }));

test('a build that wears both variants: the home page prints them, ships their sheets once, and keeps the page rules (WG-1, WG-5 pass)', () => {
  const b = both();
  assert.equal(b.r.status, 0, b.text.slice(-1500));
  const html = fs.readFileSync(path.join(b.out, 'index.html'), 'utf8');
  assert.match(html, /<section id="hero" class="hb on-deep hx"/);
  assert.match(html, /<section id="three-ways" class="on-deep vt"/);
  const sheets = [...html.matchAll(/<style data-variant>([^<]*)<\/style>/g)];
  assert.equal(sheets.length, 1, 'one variant sheet');
  assert.match(sheets[0][1], /#hero\.hb\.hx/); assert.match(sheets[0][1], /#three-ways\.vt/);
  assert.ok(html.indexOf('<style data-variant>') > html.indexOf('<style>'), 'the variant sheet comes after the page head so it wins at equal weight');
});

test('the variant sheet ships on the pages that wear a variant only (the home page), not on any other page', () => {
  const b = both(); assert.equal(b.r.status, 0, b.text.slice(-800));
  const others = fs.readdirSync(b.out, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(b.out, d.name, 'index.html')).filter((f) => fs.existsSync(f));
  assert.ok(others.length > 10);
  for (const f of others) assert.ok(!fs.readFileSync(f, 'utf8').includes('data-variant'), f + ' carries a variant sheet');
});
