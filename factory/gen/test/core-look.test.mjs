// CORE-LOOK: the shared pages look finished: one grid, whole words, no empty halves (brief CORE-LOOK, rules 1 to 9).
// The example client is the invented "Marlow Finch Homes" (fixtures/look-marlow: a plan, words with long place names, a table,
// a "Sources:" note, an empty faq, a page with no picture). Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const FX = join(HERE, 'fixtures', 'look-marlow');
const read = (p) => readFileSync(p, 'utf8');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 120000 });

// ---- the built example site (one build for the file) ----
let OUT, BJ, CSS;
const page = (route) => read(join(OUT, route === '/404.html' ? '404.html' : route.slice(1) + 'index.html'));
before(() => {
  const work = mkdtempSync(join(tmpdir(), 'core-look-'));
  const gen = join(work, 'gen');
  const made = node([join(GEN, 'make-generator.mjs'), '--plan', join(FX, 'plan.json'), '--words', join(FX, 'words'), '--media', join(HERE, 'fixtures', 'media-marlow'), '--out', gen]);
  assert.equal(made.status, 0, made.stdout + made.stderr);
  OUT = join(work, 'out');
  const built = node([join(gen, 'build.mjs'), '--out', OUT]);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  BJ = JSON.parse(read(join(OUT, '_factory', 'build.json')));
  CSS = read(join(GEN, 'core', 'assets', 'site.css'));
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
const look = () => import(pathToFileURL(join(GEN, 'core', 'lib', 'look.mjs')).href);
const words = () => import(pathToFileURL(join(GEN, 'core', 'lib', 'words.mjs')).href);

// ---- rule 1: one grid ----
test('R1 look.tocFor: a contents list "On this page" needs 4 or more h2 (links to their ids); 3 give none', async () => {
  const { tocFor } = await look();
  const h = (n) => Array.from({ length: n }, (_, i) => '<h2 id="part-' + i + '">Part ' + i + '</h2><p>x</p>').join('\n');
  assert.equal(tocFor(h(3)), '');
  const t = tocFor(h(4));
  assert.match(t, /^<details class="toc">/);
  assert.match(t, /<summary>On this page<\/summary>/);
  assert.equal((t.match(/<a href="#part-\d">Part \d<\/a>/g) || []).length, 4);
  assert.ok(!/<details[^>]* open/.test(t), 'closed by default');
});

test('R1 the guide with 5 h2 has a contents list above its body; the page with 2 h2 has none', () => {
  const g = page('/guides/moving-costs/');
  const toc = /<details class="toc">([\s\S]*?)<\/details>/.exec(g);
  assert.ok(toc, 'a contents list on the long guide');
  const ids = [...g.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1]);
  const links = [...toc[1].matchAll(/<a href="#([^"]+)">/g)].map((m) => m[1]);
  assert.equal(links.length, 5);
  assert.deepEqual(links, ids, 'one link per body h2, in order, each to an id that exists');
  assert.ok(g.indexOf('class="toc"') < g.indexOf('<h2 id='), 'the contents list sits before the body');
  assert.ok(!/class="toc"/.test(page('/guides/short-note/')));
});

test('R1 css: the reading column starts at the container edge, at most 68 characters, nothing offset or centred', () => {
  assert.equal(find('.prose-sec .wrap').filter((r) => /minmax\(0, 18rem\)/.test(r.body)).length, 0, 'no 18rem heading column that pushes the prose right');
  assert.equal(find('.prose', '(min-width: 900px)').filter((r) => /grid-column: 2/.test(r.body)).length, 0);
  const reading = rules(CSS).filter((r) => /^\.prose( >|\b)/.test(r.sel) && /max-width: 68ch/.test(r.body));
  assert.ok(reading.length > 0, 'a 68ch measure on the prose children');
  assert.ok(!rules(CSS).some((r) => /^\.prose\b/.test(r.sel) && /margin(-inline|-left)?: *auto/.test(r.body)), 'the prose is never centred');
  const nar = declOf('.wrap.narrow', 'max-width');
  assert.ok(nar === null || nar === '78rem' || nar === 'none', 'a narrow wrap is no narrower than the container: ' + nar);
});

test('R1 css: from 960 px the contents list is an aside beside the body, sticky; under 960 a details above it', () => {
  const side = find('.prose > .toc', '(min-width: 960px)');
  assert.ok(side.length, 'a rule for the aside from 960 px');
  assert.ok(side.some((r) => /position: sticky/.test(r.body)), 'sticky');
  assert.ok(find('.prose:has(> .toc)', '(min-width: 960px)').some((r) => /grid-template-columns/.test(r.body)), 'two columns only when a contents list exists');
});

test('R1 css: a form is at most 640 px and sits beside a contact column from 960 px', () => {
  assert.match(declOf('.lead-form', 'max-width') || '', /^(40rem|640px)$/);
  assert.ok(rules(CSS).some((r) => r.sel.startsWith('.form-grid') && r.media === '(min-width: 960px)' && /grid-template-columns: minmax\(0, 40rem\)/.test(r.body)), 'form and contact column side by side');
});

test('R1 the contact column holds only the facts the client has; no fact, no column', async () => {
  const c = page('/contact/');
  const col = /<aside class="form-contact">([\s\S]*?)<\/aside>/.exec(c);
  assert.ok(col, 'the contact column on the contact page');
  assert.match(col[1], /href="tel:\+15550100142"/);
  assert.match(col[1], /href="mailto:hello@marlowfinch\.example"/);
  assert.match(col[1], /18 Tern Street, Suite 2, Alder Bay, OR 97000/);
  assert.match(col[1], /Mon-Sat 9:00-18:00/);
  // a client with no facts: the aside is empty (css hides :empty), so no column
  const { render, loadPartials } = await import(pathToFileURL(join(GEN, 'core', 'lib', 'render.mjs')).href);
  const partials = loadPartials(join(GEN, 'core', 'templates'));
  const none = { site: { phone: false, email: false, address: false, hours: '' }, page: {}, menus: {} };
  const sec = { id: 'form-1', heading: '', form: { id: 'contact', action: '/api/lead', submit: 'Send', fields: [], consent: 'c', hidden: [], draftNote: '' } };
  assert.match(render(partials['section-form'], [none, sec], partials, 'section-form'), /<aside class="form-contact"><\/aside>/);
});

// ---- rule 2: whole words ----
test('R2 css: no rule breaks a word in the middle (no break-all, no anywhere, no word-break: break-word)', () => {
  const bad = rules(CSS).filter((r) => /word-break: *(break-all|break-word)|overflow-wrap: *anywhere/.test(r.body));
  assert.deepEqual(bad.map((r) => r.sel + ' {' + r.body.trim() + '}'), []);
});

test('R2 a table sits in a block that scrolls sideways inside itself; its cells never break a word', () => {
  const g = page('/guides/moving-costs/');
  assert.match(g, /<div class="table-wrap"><table>/);
  assert.equal(declOf('.table-wrap', 'overflow-x'), 'auto');
  assert.ok(declOf('.table-wrap', 'max-width') === '100%' || declOf('.table-wrap', 'width') === '100%');
  const cell = rules(CSS).filter((r) => /^\.(prose )?(td|th)\b|^\.table-wrap (td|th)|^\.prose th/.test(r.sel));
  assert.ok(cell.length > 0 && cell.every((r) => !/break/.test(r.body.replace(/break-inside/g, ''))), 'cells set no break');
  assert.match(declOf('.table-wrap table', 'min-width') || '', /max-content|min-content/, 'the table scrolls instead of squeezing words');
});

// ---- rule 3: a hero without a picture ----
test('R3 css: the hero without a picture is one column, h1 20ch, lede 60ch, a calm surface band, less bottom space', () => {
  assert.equal(declOf('.hero:not(.has-img) h1', 'max-width'), '20ch');
  assert.equal(declOf('.hero:not(.has-img) .lede', 'max-width'), '60ch');
  assert.match(declOf('.hero:not(.has-img)', 'background') || '', /var\(--surface\)/);
  assert.match(declOf('.hero:not(.has-img)', 'border-bottom') || '', /var\(--line\)/);
  assert.ok(declOf('.hero:not(.has-img)', 'padding-bottom'), 'its own bottom space');
  assert.equal(declOf('.has-long-lede .hero .lede', 'font-size'), 'var(--t2)', 'a long lede is set at body size');
});

test('R3 look.ledeIsLong: more than 180 characters is long; 180 is not', async () => {
  const { ledeIsLong } = await look();
  assert.equal(ledeIsLong('x'.repeat(180)), false);
  assert.equal(ledeIsLong('x'.repeat(181)), true);
  assert.equal(ledeIsLong(''), false);
});

test('R3 build.json lists the routes whose lede is longer than 180 characters under "longLede"; the body gets has-long-lede', () => {
  assert.deepEqual(BJ.longLede, ['/guides/short-note/']);
  assert.match(page('/guides/short-note/'), /<body class="page-guide has-long-lede">/);
  assert.match(page('/guides/moving-costs/'), /<body class="page-guide">/);
});

// ---- rule 4: forms ----
test('R4 the consent line sits directly above the Send button, inside the form', () => {
  for (const route of ['/contact/', '/buy/alder-bay/']) {
    const f = /<form[\s\S]*?<\/form>/.exec(page(route))[0];
    const c = f.indexOf('<p class="consent">'), b = f.indexOf('<button type="submit"');
    assert.ok(c > 0 && b > c, route + ': consent before the button');
    assert.ok(!/<(div|p|input|textarea|select|label)\b/.test(f.slice(c + 20, b).replace(/<p class="consent">[\s\S]*?<\/p>/, '')), route + ': nothing between the consent line and the button');
  }
});

test('R4 css: the consent is small, muted, at the form width; no dead space after a form', () => {
  assert.equal(declOf('.consent', 'color'), 'var(--muted)');
  assert.equal(declOf('.consent', 'font-size'), 'var(--t1)');
  assert.ok(declOf('.consent', 'max-width') === null || declOf('.consent', 'max-width') === 'none');
  assert.equal(declOf('.form-status', 'min-height'), null, 'an empty status line leaves no gap');
  assert.equal(declOf('.form-sec', 'padding-bottom'), null, 'the form section keeps the common section space');
});

// two sections on one background share one gap (reviewer): a selector of the css is matched against the class lists of two
// sections that stand one after the other; only compounds of .class and :not(.class) are read, anything else matches nothing
const compound = (s) => {
  const neg = [], t = s.replace(/:not\(\.([\w-]+)\)/g, (_, c) => { neg.push(c); return ''; });
  if (!/^(\.[\w-]+)+$/.test(t)) return null;
  return { pos: t.slice(1).split('.'), neg };
};
const hits = (c, cls) => c && c.pos.every((x) => cls.includes(x)) && !c.neg.some((x) => cls.includes(x));
const sharesGap = (a, b) => rules(CSS).some((r) => r.media === '' && /(^|;|\s)padding-top: *0\s*(;|$)/.test(r.body) && r.sel.includes(' + ') &&
  hits(compound(r.sel.split(' + ')[0]), a) && hits(compound(r.sel.split(' + ')[1]), b));

test('R4 two sections on one background share one gap: the second has no top space; on two backgrounds both keep theirs', () => {
  const banded = rules(CSS).filter((r) => r.media === '' && /^\.[a-z]+-sec$/.test(r.sel) && /background: *var\(--(surface|ink)\)/.test(r.body)).map((r) => r.sel.slice(1));
  assert.deepEqual([...new Set(banded)].sort(), ['cta-sec', 'reviews-sec', 'stats-sec', 'steps-sec'], 'the sections that sit on a band');
  const plain = ['prose-sec', 'form-sec', 'faq-sec', 'cards-sec', 'services-sec', 'areas-sec', 'posts-sec', 'items-sec', 'team-sec', 'calc-sec'];
  for (const a of plain) for (const b of plain) assert.ok(sharesGap(['sec', a], ['sec', b]), a + ' then ' + b + ' share one gap');
  for (const a of ['steps-sec', 'stats-sec', 'reviews-sec']) for (const b of ['steps-sec', 'stats-sec', 'reviews-sec']) assert.ok(sharesGap(['sec', a], ['sec', b]), a + ' then ' + b + ' share one gap');
  for (const a of plain) for (const b of banded) {
    assert.ok(!sharesGap(['sec', a], ['sec', b]), a + ' then ' + b + ': two backgrounds keep both spaces');
    assert.ok(!sharesGap(['sec', b], ['sec', a]), b + ' then ' + a + ': two backgrounds keep both spaces');
  }
  assert.ok(!sharesGap(['sec', 'cta-sec'], ['sec', 'steps-sec']) && !sharesGap(['sec', 'steps-sec'], ['sec', 'cta-sec']), 'ink and surface are two backgrounds');
  const m = /<section class="sec prose-sec[^"]*"[\s\S]*?<\/section>\s*<section class="sec ([a-z]+-sec)/.exec(page('/buy/alder-bay/'));
  assert.ok(m && m[1] === 'form-sec', 'the member page holds a prose section followed by the form, the case the look check saw');
});

test('R4 the words body starts at the top of its section: a first heading adds no top space of its own', () => {
  assert.equal(declOf('.prose > :first-child', 'margin-top', ''), '0', 'a body that opens with a heading gets no extra 2.2em above it');
  assert.match(page('/buy/alder-bay/'), /<div class="prose">\s*<h2 /, 'the member page body opens with a heading, the case the look check saw');
});

// ---- rule 5: nothing empty, nothing twice ----
test('R5 look.dropRepeatedHeadings: a body heading equal to the h1 or to the section heading (case-blind) is dropped', async () => {
  const { dropRepeatedHeadings } = await look();
  const html = '<h2 id="a">MOVING  costs</h2><p>one</p><h2 id="b">Who pays</h2><p>two</p><h3 id="c">before you call</h3><p>three</p>';
  assert.equal(dropRepeatedHeadings(html, ['Moving costs', 'Before you call']), '<p>one</p><h2 id="b">Who pays</h2><p>two</p><p>three</p>');
  assert.equal(dropRepeatedHeadings(html, []), html);
});

test('R5 a section with nothing to show is not rendered and is listed under "emptySections"', () => {
  const g = page('/guides/moving-costs/');
  for (const cls of ['faq-sec', 'steps-sec', 'cards-sec']) assert.ok(!g.includes(cls), cls + ' is not on the page');
  for (const h of ['Questions about moving', 'The steps', 'Cards']) assert.ok(!g.includes('>' + h + '<'), h + ' heading is not on the page');
  const has = (route, section) => BJ.emptySections.some((e) => e.route === route && e.section === section);
  for (const s of ['faq', 'steps', 'cards']) assert.ok(has('/guides/moving-costs/', s), 'listed: ' + s);
  assert.ok(has('/sell/', 'prose'), 'prose with no words file is listed');
  assert.ok(!has('/guides/moving-costs/', 'prose'), 'a prose with words is not');
  assert.deepEqual(Object.keys(BJ.emptySections[0]).sort(), ['route', 'section']);
});

test('R5 the repeated body heading is dropped once, the page keeps one "Moving costs" heading', () => {
  const g = page('/guides/moving-costs/');
  assert.equal((g.match(/<h[12][^>]*>\s*Moving costs\s*<\/h[12]>/gi) || []).length, 1);
  assert.ok(g.includes('repeats the page title'), 'the line under the dropped heading stays; only the heading goes');
});

// ---- rule 6: notes ----
test('R6 words: a paragraph starting "Source:" or "Sources:" is a note; others are not', async () => {
  const { markdown } = await words();
  assert.equal(markdown('Source: a, b'), '<p class="note">Source: a, b</p>');
  assert.equal(markdown('Sources: [x](https://e.example/a)'), '<p class="note">Sources: <a href="https://e.example/a">x</a></p>');
  assert.equal(markdown('A source: not at the start'), '<p>A source: not at the start</p>');
  assert.equal(markdown('Sourcing is not a note'), '<p>Sourcing is not a note</p>');
});

test('R6 css: a note is smaller and muted, its links underlined only on hover', () => {
  assert.equal(declOf('.prose .note', 'font-size'), 'var(--t1)');
  assert.equal(declOf('.prose .note', 'color'), 'var(--muted)');
  assert.equal(declOf('.prose .note a', 'text-decoration'), 'none');
  assert.ok(find('.prose .note a:hover').some((r) => /underline/.test(r.body)));
  assert.match(page('/guides/moving-costs/'), /<p class="note">Sources: /);
  assert.match(page('/buy/alder-bay/'), /<p class="note">Source: /);
});

// ---- rule 7: the footer on a phone ----
test('R7 css: on a phone the footer link groups sit in two columns and the social links in one row', () => {
  const ph = '(max-width: 599px)';
  assert.match(declOf('.foot-top', 'grid-template-columns', ph) || '', /repeat\(2,/);
  assert.equal(declOf('.foot-brand', 'grid-column', ph), '1 / -1');
  assert.match(declOf('.foot-social', 'display') || '', /^flex$/);
  assert.match(declOf('.foot-social', 'flex-direction') || 'row', /^row$/);
});

// ---- rule 8: the powered logo ----
test('R8 the powered logo loads eagerly with its width and height on every page', () => {
  const routes = BJ.routes;
  assert.ok(routes.length >= 19);
  for (const r of routes) {
    const img = /<a class="powered"[^>]*>[\s\S]*?(<img[^>]*>)/.exec(page(r))[1];
    assert.ok(!/loading="lazy"/.test(img), r + ': ' + img);
    assert.match(img, /width="\d+"/); assert.match(img, /height="\d+"/);
  }
});

// ---- rule 9: what passes today stays ----
test('R9 css: on a phone h1 and h2 are centred, body text left, buttons full width; only transform and opacity move', () => {
  const ph = '(max-width: 599px)';
  assert.equal(declOf('h1', 'text-align', ph), 'center');
  assert.equal(declOf('.btn', 'width', ph), '100%');
  assert.ok(find('.prose', ph).some((r) => /text-align: left/.test(r.body)), 'body text left on a phone');
  assert.equal(declOf('h2', 'text-align', ph), 'center');
  assert.equal(decl(find('.hero-copy > *', '(prefers-reduced-motion: no-preference)')[0].body, 'animation').startsWith('rise'), true);
});

test('R9 every page of the example keeps exactly one h1 and one hero', () => {
  for (const r of BJ.routes) { const h = page(r); assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, r); assert.equal((h.match(/class="sec hero/g) || []).length, 1, r); }
});
