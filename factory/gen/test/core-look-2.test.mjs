// CORE-LOOK-2: three look defects of the first real draft, fixed once in the core (brief CORE-LOOK-2, rules 1 to 3).
// 1 a band after the hero keeps its top padding; 2 a person's picture is a square cut from the top, one person is a row; 3 one or two
// stats are compact (no band). The example client is the invented "Marlow Finch Homes" (look2-fixture.mjs). Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildLook2 } from './look2-fixture.mjs';

const read = (p) => readFileSync(p, 'utf8');
let OUT, CSS;
const page = (route) => read(join(OUT, route === '/404.html' ? '404.html' : route.slice(1) + 'index.html'));
before(() => {
  const b = buildLook2();
  OUT = b.out;
  CSS = read(join(b.gen, 'core', 'assets', 'site.css'));
});

// ---- css read as facts: [{media, sel, body}] with the @media condition flattened in ----
function rules(css) {
  const t = css.replace(/\/\*[\s\S]*?\*\//g, ''), out = [];
  const walk = (s, media) => {
    let i = 0;
    while (i < s.length) {
      const o = s.indexOf('{', i);
      if (o < 0) break;
      const head = s.slice(i, o).trim();
      let d = 1, j = o + 1;
      while (d && j < s.length) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
      const body = s.slice(o + 1, j - 1);
      if (head.startsWith('@media')) walk(body, head.slice(6).trim());
      else if (!head.startsWith('@')) for (const sel of head.split(',')) out.push({ media, sel: sel.trim().replace(/\s+/g, ' '), body });
      i = j;
    }
  };
  walk(t, '');
  return out;
}
const decl = (body, prop) => { const m = new RegExp('(?:^|;|\\s)' + prop + '\\s*:\\s*([^;]+)').exec(body); return m ? m[1].trim() : null; };
const find = (sel, media) => rules(CSS).filter((r) => r.sel === sel && (media === undefined || r.media === media));
const declOf = (sel, prop, media) => { for (const r of find(sel, media).reverse()) { const v = decl(r.body, prop); if (v !== null) return v; } return null; };

// a selector of the form ".a:not(.b)" is matched against a class list (anything else matches nothing)
const compound = (s) => {
  s = s.replace(/:where\((.*)\)$/, '$1');
  const neg = [], t = s.replace(/:not\(\.([\w-]+)\)/g, (_, c) => { neg.push(c); return ''; });
  if (!/^(\.[\w-]+)+$/.test(t)) return null;
  return { pos: t.slice(1).split('.'), neg };
};
const hits = (c, cls) => c && c.pos.every((x) => cls.includes(x)) && !c.neg.some((x) => cls.includes(x));
// does the css take the top padding off a section with classes b that stands right after a section with classes a?
const topZero = (a, b) => rules(CSS).some((r) => r.media === '' && /(^|;|\s)padding-top: *0\s*(;|$)/.test(r.body) && r.sel.includes(' + ') &&
  hits(compound(r.sel.split(' + ')[0]), a) && hits(compound(r.sel.split(' + ')[1]), b));
// the cascade for the top padding of section b (classes) right after section a: the matching rule of the highest specificity wins, a tie goes
// to the later rule. Specificity (classes) counts a class and the class inside :not(); :where() counts nothing.
const spec = (sel) => { const w = sel.replace(/:where\([^()]*(\([^()]*\)[^()]*)*\)/g, ''); return (w.match(/\.[\w-]+/g) || []).length; };
const topPadding = (a, b) => {
  let best = null;
  rules(CSS).forEach((r, n) => {
    if (r.media !== '' || !r.sel.includes(' + ')) return;
    const v = decl(r.body, 'padding-top');
    const [l, rt] = r.sel.split(' + ');
    if (v === null || !hits(compound(l), a) || !hits(compound(rt), b)) return;
    const k = [spec(r.sel), n];
    if (!best || k[0] > best.k[0] || (k[0] === best.k[0] && k[1] > best.k[1])) best = { k, v };
  });
  return best && best.v;
};
const BANDS = ['cta-sec', 'reviews-sec', 'stats-sec', 'steps-sec'];
const classesOf = (html, re) => { const m = re.exec(html); assert.ok(m, 'section found: ' + re); return m[1].split(/\s+/); };

// ---- rule 1: a band after the hero ----
test('R1 css: the bands (every .xxx-sec that sets a background) are the four known ones, and no hero-then-X rule takes their top padding', () => {
  const banded = rules(CSS).filter((r) => r.media === '' && /^\.[a-z]+-sec$/.test(r.sel) && /background: *var\(--(surface|ink)\)/.test(r.body)).map((r) => r.sel.slice(1));
  assert.deepEqual([...new Set(banded)].sort(), BANDS);
  for (const b of banded) assert.ok(!topZero(['hero'], ['sec', b]), 'hero then ' + b + ' keeps its top padding');
  for (const p of ['prose-sec', 'form-sec', 'faq-sec', 'cards-sec', 'services-sec', 'areas-sec', 'team-sec']) assert.ok(topZero(['hero'], ['sec', p]), 'hero then plain ' + p + ' still shares the hero gap');
  assert.ok(topZero(['hero'], ['prose-sec']), 'hero then prose-sec still shares the hero gap');
});

test('R1 the gap after a hero without a picture is its own (the zero rule must not out-rank it); after a hero with a picture it is shared', () => {
  assert.match(topPadding(['sec', 'hero'], ['sec', 'prose-sec']) || '', /^clamp\(/);
  assert.match(topPadding(['sec', 'hero'], ['sec', 'faq-sec']) || '', /^clamp\(/);
  assert.equal(topPadding(['sec', 'hero', 'has-img'], ['sec', 'prose-sec']), '0');
  assert.equal(topPadding(['sec', 'hero', 'has-img'], ['sec', 'faq-sec']), '0');
  for (const b of BANDS) assert.equal(topPadding(['sec', 'hero', 'has-img'], ['sec', b]), null, 'no rule sets the top of ' + b + ' after a hero');
});

test('R1 built: a page with the hero then the cta band keeps the cta top padding', () => {
  const h = page('/guides/short-note/');
  const m = /<section class="([^"]*\bhero\b[^"]*)"[\s\S]*?<\/section>\s*<section class="([^"]*cta-sec[^"]*)"/.exec(h);
  assert.ok(m, 'the hero is followed straight by the cta section');
  assert.ok(!topZero(m[1].split(/\s+/), m[2].split(/\s+/)), 'no rule zeroes the top padding of "' + m[2] + '" after "' + m[1] + '"');
});

// ---- rule 2: a person's picture ----
test('R2 css: a person picture is a square cut from the top; the cut is cover', () => {
  assert.equal(declOf('.is-people .tile img', 'aspect-ratio'), '1 / 1');
  assert.equal(declOf('.is-people .tile img', 'object-position'), 'top center');
  assert.equal(declOf('.tile img', 'object-fit'), 'cover');
});

test('R2 built: one person is a lone tile in the people list; the img keeps its width and height', () => {
  const h = page('/about/');
  assert.equal((h.match(/<li class="tile">/g) || []).length, 1);
  assert.match(h, /<ul class="tiles is-people">/);
  assert.match(h, /<img src="\/media\/team-ada\.jpg" alt="Ada Quill at her desk" width="1200" height="800"/);
});

test('R2 css: the solo person is a row on desktop with the picture at most 240px; stacked on the phone, picture at most 200px, centred, name centred, text left', () => {
  const S = '.tiles.is-people > .tile:only-child';
  assert.equal(declOf(S, 'flex-direction', '(min-width: 600px)'), 'row');
  assert.equal(declOf(S + ' img', 'max-width', '(min-width: 600px)'), '15rem');
  assert.equal(declOf(S + ' img', 'max-width', '(max-width: 599px)'), '12.5rem');
  assert.equal(declOf(S + ' img', 'margin-inline', '(max-width: 599px)'), 'auto');
  assert.equal(declOf(S + ' .tile-body h3', 'text-align', '(max-width: 599px)'), 'center');
  assert.equal(declOf(S + ' .tile-body p', 'text-align', '(max-width: 599px)'), 'left');
});

test('R2 built: three people stay a plain people grid (no solo class)', () => {
  const h = page('/sell/');
  assert.match(h, /<ul class="tiles is-people">/);
  assert.equal((h.match(/<li class="tile">/g) || []).length, 3);
});

// ---- rule 3: stats with one or two items ----
// the css decides by the item count alone (the section views keep the exact keys of SEAMS section 7, so no class is added): the selector
// FEW is every stats section that has no third item. The fixture holds one, two and three items.
const FEW = '.stats-sec:not(:has(.stats > li:nth-child(3)))';
test('R3 built: the fixture holds stats sections of one, two and three items', () => {
  const n = (route) => { const s = /<section class="sec stats-sec"[^>]*>[\s\S]*?<\/section>/.exec(page(route)); assert.ok(s, route); return (s[0].match(/<li>/g) || []).length; };
  assert.deepEqual([n('/'), n('/sell/'), n('/areas/')], [1, 2, 3]);
});

test('R3 css: stats-few has no band, half the vertical padding, and the figure and its label on one line group', () => {
  assert.match(declOf(FEW, 'background') || '', /^(none|transparent)$/);
  assert.equal(declOf(FEW, 'padding-top'), 'calc(var(--sec) / 2)');
  assert.equal(declOf(FEW, 'padding-bottom'), 'calc(var(--sec) / 2)');
  assert.equal(declOf(FEW + ' .stats li', 'flex-direction'), 'row');
  assert.equal(declOf(FEW + ' .stats li', 'align-items'), 'baseline');
  assert.equal(declOf('.stats-sec', 'background'), 'var(--surface)', '3 or more: the band stays');
});

// ---- rule 4: nothing else moves ----
test('R4 the new rules add no colour, no font and no animation of their own', () => {
  const mine = rules(CSS).filter((r) => /only-child|:has\(/.test(r.sel));
  assert.ok(mine.length >= 6, 'the new rules are there');
  for (const r of mine) assert.ok(!/#[0-9a-f]{3,8}\b|rgb|hsl|font-family|url\(|transition|animation|@import/i.test(r.body), r.sel);
});

// ---- reviewer: a band after a compact (one or two item) stats section keeps its top padding ----
// the compact stats has no band, so the "two bands share one gap" rules (.stats-sec + .steps-sec, ...) must not take the top space of a
// band that follows it: one rule gives it back (a compact stats after a compact stats keeps its own half space: no override there).
const BACK = [FEW + ' + .steps-sec', FEW + ' + .reviews-sec', FEW + ' + .stats-sec:has(.stats > li:nth-child(3))'];
test('R1+R3 a band after a compact stats section keeps its top padding', () => {
  for (const s of BACK) assert.equal(declOf(s, 'padding-top', ''), 'var(--sec)', s + ': the band after a compact stats gets its full top space back');
  assert.ok(topZero(['sec', 'stats-sec'], ['sec', 'steps-sec']), 'after a banded stats the shared gap stays');
});
