// CORE-LOOK-3: defects a fresh look-checker found on the first real draft, fixed once in the core (brief CORE-LOOK-3, rules 1 to 5).
// 1 a badge equal to a legal line shows once; 2 a picture of the client's own has no caption and no credits row on the list;
// 3 cards: top aligned, linked titles look like links, four cards are 2 x 2; 4 area cards fill the phone column; 5 the gap after a
// hero with no picture before an areas or cards section is the normal section gap. Invented client "Marlow Finch Homes". Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildLook3 } from './look3-fixture.mjs';
import { siteView } from '../core/lib/view.mjs';
import { creditLine, creditsHtml } from '../core/lib/media.mjs';

const read = (p) => readFileSync(p, 'utf8');
let MAIN, OWN, CSS;
const page = (b, route) => read(join(b.out, route === '/' ? 'index.html' : route.slice(1) + 'index.html'));
before(() => {
  MAIN = buildLook3();
  OWN = buildLook3({ allOwn: true });
  CSS = read(join(MAIN.gen, 'core', 'assets', 'site.css'));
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
const compound = (s) => {
  s = s.replace(/:where\((.*)\)$/, '$1');
  const neg = [], t = s.replace(/:not\(\.([\w-]+)\)/g, (_, c) => { neg.push(c); return ''; });
  if (!/^(\.[\w-]+)+$/.test(t)) return null;
  return { pos: t.slice(1).split('.'), neg };
};
const hits = (c, cls) => c && c.pos.every((x) => cls.includes(x)) && !c.neg.some((x) => cls.includes(x));
const spec = (sel) => { const w = sel.replace(/:where\([^()]*(\([^()]*\)[^()]*)*\)/g, ''); return (w.match(/\.[\w-]+/g) || []).length; };
// the padding-top the cascade gives section b (classes) right after section a (classes)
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

// ---- rule 1: a badge that repeats a legal line ----
test('R1 view: a badge whose label equals a legal line (trimmed, any case) is dropped; a different label stays', () => {
  const plan = { client: { name: 'x', legal: { lines: [{ id: 'a', text: '  Equal Housing opportunity ' }, { id: 'b', missing: true, question: 'Which broker?' }], badges: ['equal-housing', 'mls-member'] } } };
  assert.deepEqual(siteView(plan).badges, [{ id: 'mls-member', label: 'Mls Member' }]);
  plan.client.legal.lines = [{ id: 'a', text: 'Other words' }];
  assert.deepEqual(siteView(plan).badges.map((b) => b.id), ['equal-housing', 'mls-member'], 'no equal line: both stay');
});

test('R1 built footer: the words show once as a line, the box stays only for the badge with other words', () => {
  const h = page(MAIN, '/privacy/'), foot = h.slice(h.indexOf('<footer'));
  assert.equal((foot.match(/Equal housing opportunity/gi) || []).length, 1, 'once in the footer');
  assert.match(foot, /<p class="legal-line">Equal housing opportunity\s*<\/p>/);
  assert.deepEqual([...foot.matchAll(/<li class="badge">([^<]*)<\/li>/g)].map((m) => m[1]), ['Mls Member']);
});

// ---- rule 2: the client's own pictures ----
test('R2 unit: an own row has no caption; a row without own is as before; the credits list skips own rows', () => {
  const r = { author: 'A. Author', licence: 'CC0 1.0', title: 'T' };
  assert.equal(creditLine({ ...r, own: true }), '');
  assert.equal(creditLine(r), 'Photo: A. Author, CC0 1.0');
  assert.equal(creditLine({ ...r, own: false }), 'Photo: A. Author, CC0 1.0');
  const h = creditsHtml([{ ...r, rel: 'a.jpg', title: 'Shown' }, { ...r, rel: 'b.jpg', title: 'Hidden', own: true }]);
  assert.match(h, /Shown/); assert.doesNotMatch(h, /Hidden/);
});

test('R2 built: the own portrait has no caption and is not on /photo-credits/; every other picture keeps both', () => {
  const about = page(MAIN, '/about/');
  assert.match(about, /<img src="\/media\/own-portrait\.jpg"[^>]*>(?!<figcaption)/, 'the portrait is shown');
  assert.doesNotMatch(about, /<figcaption>/, 'no caption on the about page');
  assert.match(page(MAIN, '/areas/alder-bay/'), /<figcaption>Photo: Omnikom test fixture, CC0 1\.0<\/figcaption>/, 'a credited area hero keeps its caption');
  const list = page(MAIN, '/photo-credits/');
  assert.doesNotMatch(list, /Own portrait/);
  assert.match(list, /Houses above the bay/); assert.match(list, /Fern Ridge/);
});

test('R2 G-CREDIT still holds: an own picture needs its row, a row needs its file', () => {
  assert.throws(() => buildLook3({ noOwnRow: true }), (e) => /G-CREDIT/.test(e.stopped) && /own-portrait\.jpg/.test(e.stopped));
  assert.throws(() => buildLook3({ ownMissingFile: true }), (e) => /G-CREDIT/.test(e.stopped) && /not-there\.jpg/.test(e.stopped));
});

test('R2 G-ALT still holds for an own picture: with no alt the build stops', () => {
  assert.throws(() => buildLook3({ ownNoAlt: true }), (e) => /G-ALT/.test(e.stopped || '') && /own-portrait\.jpg/.test(e.stopped || ''), 'an own picture with an empty alt must stop the build');
});

test('R2 built: when every credited picture is own, there is no credits page and no footer link', () => {
  assert.ok(!existsSync(join(OWN.out, 'photo-credits')));
  for (const f of ['index.html', 'about/index.html', 'privacy/index.html', 'areas/alder-bay/index.html']) assert.doesNotMatch(read(join(OWN.out, f)), /photo-credits|Photo credits/, f);
  assert.doesNotMatch(read(join(OWN.out, 'areas', 'alder-bay', 'index.html')), /<figcaption>/, 'an own area picture has no caption');
  assert.doesNotMatch(read(join(OWN.out, '_factory', 'build.json')), /photo-credits/);
  assert.ok(existsSync(join(MAIN.out, 'photo-credits', 'index.html')), 'the main build still has the page');
  assert.match(page(MAIN, '/privacy/'), /<a href="\/photo-credits\/">Photo credits<\/a>/);
});

// ---- rule 3: cards ----
test('R3 css: the tile grid aligns to the top; no tile is pushed down', () => {
  assert.equal(declOf('.tiles', 'align-items'), 'start');
  for (const r of rules(CSS)) if (/^\.tile\b/.test(r.sel)) assert.doesNotMatch(r.body, /margin-top\s*:\s*[1-9]/, r.sel + ' pushes a card down');
});

test('R3 css: a card title that is a link shows as one (underlined, in the accent colour)', () => {
  const td = declOf('.tile h3 a', 'text-decoration');
  assert.ok(td && /underline/.test(td) && !/none/.test(td), 'text-decoration: ' + td);
  assert.match(declOf('.tile h3 a', 'text-decoration-color') || (td || ''), /var\(--accent\)/);
});

test('R3 css: exactly four cards on desktop are 2 x 2 (span 6 each), never 3 + 1', () => {
  const four = rules(CSS).filter((r) => r.media === '(min-width: 900px)' && /:has\(> \.tile:nth-child\(4\):last-child\) > \.tile$/.test(r.sel));
  assert.ok(four.length, 'a four-card rule exists');
  assert.equal(decl(four[0].body, 'grid-column'), 'span 6');
  assert.equal(decl(four[0].body, 'margin-top'), '0');
  assert.equal(decl(four[0].body, 'flex-direction'), 'column');
  assert.ok(rules(CSS).some((r) => r.media === '(min-width: 900px)' && r.sel === '.tile:last-child:nth-child(3n + 1)'), 'the 3 + 1 rule is still there for other counts');
});

test('R3 built: the home page has four cards, each title a link', () => {
  const h = page(MAIN, '/'), sec = /<section class="sec cards-sec"[\s\S]*?<\/section>/.exec(h);
  assert.ok(sec, 'cards section');
  assert.equal((sec[0].match(/<li class="tile">/g) || []).length, 4);
  assert.equal((sec[0].match(/<h3><a href="\/[^"]*">/g) || []).length, 4);
});

// ---- rule 4: area cards on the phone ----
test('R4 css: at 600px and under an area card with a picture fills the column', () => {
  assert.equal(declOf('.area-list li.has-pic', 'max-width', '(max-width: 600px)'), 'none');
  assert.equal(declOf('.area-list li.has-pic', 'flex-basis', '(max-width: 600px)'), '100%');
  assert.equal(declOf('.area-list li.has-pic', 'max-width', ''), '20rem', 'wide screens keep the 20rem cap');
});

test('R4 css: a picture in a card that is not a link sits on the card top like one in a link (block, no baseline gap)', () => {
  assert.equal(declOf('.area-list li.has-pic img', 'display'), 'block');
  assert.equal(declOf('.area-list li.has-pic a', 'padding-top'), '0', 'the linked card has no extra top space');
  assert.equal(declOf('.area-list li.has-pic span', 'padding-top'), '0', 'nor the plain card: both names sit at the same height');
});

test('R4 built: the areas page has four picture cards', () => {
  assert.equal((page(MAIN, '/areas/').match(/<li class="has-pic">/g) || []).length, 4);
});

// ---- rule 5: the gap after a hero with no picture ----
test('R5 css: a hero without a picture, then an areas or cards section: the normal section gap; with a picture it stays shared', () => {
  for (const s of ['areas-sec', 'cards-sec']) {
    assert.equal(topPadding(['sec', 'hero'], ['sec', s]), 'var(--sec)', s + ' after a hero without a picture');
    assert.equal(topPadding(['sec', 'hero', 'has-img'], ['sec', s]), '0', s + ' after a hero with a picture');
  }
});

test('R5 built: the areas index page is a hero with no picture, then the areas section', () => {
  assert.match(page(MAIN, '/areas/'), /<section class="sec hero" [^>]*>[\s\S]*?<\/section>\s*<section class="sec areas-sec"/);
});

// ---- rule 6: nothing else moves ----
test('R6 the new rules animate nothing and add no colour, font or outside address', () => {
  const mine = rules(CSS).filter((r) => /\.tile h3 a|has\(> \.tile:nth-child\(4\)|\.area-list li\.has-pic|\.areas-sec|\.cards-sec/.test(r.sel));
  for (const r of mine) { assert.doesNotMatch(r.body, /transition|animation|font-family|https?:|#[0-9a-f]{3,8}\b|rgb\(/i, r.sel); }
  assert.ok(readdirSync(join(MAIN.out, 'assets')).includes('site.css'));
});
