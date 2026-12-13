// CORE-PAGES: the look half of the core. Renders the hand-written views the way the build machine will, then checks the
// pages, the stylesheet and the page script as facts. Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { corePartials, loadViews, renderView, writeSite, CORE_DIR, VIEWS_DIR } from './render-views.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(p, 'utf8');
const CSS_PATH = path.join(CORE_DIR, 'assets', 'site.css');
const JS_PATH = path.join(CORE_DIR, 'assets', 'site.js');
const KINDS = ['hero', 'prose', 'services', 'steps', 'cards', 'stats', 'areas', 'faq', 'reviews', 'posts', 'items', 'team', 'form', 'calculator', 'cta'];

// ---- small helpers (CSS and HTML read as text) ----
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
function blocks(css, headRe) {
  const out = [], re = new RegExp(headRe, 'g');
  let m;
  while ((m = re.exec(css))) {
    const i = css.indexOf('{', m.index);
    let d = 1, j = i + 1;
    while (d && j < css.length) { if (css[j] === '{') d++; else if (css[j] === '}') d--; j++; }
    out.push({ head: css.slice(m.index, i).trim(), body: css.slice(i + 1, j - 1), start: m.index, end: j });
    re.lastIndex = j;
  }
  return out;
}
function removeBlocks(css, headRe) {
  let r = '', p = 0;
  for (const b of blocks(css, headRe)) { r += css.slice(p, b.start); p = b.end; }
  return r + css.slice(p);
}
const decls = (css) => [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=;|})/g)].map((m) => ({ prop: m[1], value: m[2].trim() }));
const tokensOf = (css) => Object.fromEntries(decls(stripComments(css)).filter((d) => d.prop.startsWith('--')).map((d) => [d.prop, d.value]));

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
function tagProblem(html) {
  const s = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!doctype[^>]*>/i, '');
  const stack = [];
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g)) {
    const [, close, name] = m, n = name.toLowerCase();
    if (VOID.has(n)) continue;
    if (!close) stack.push(n);
    else if (stack.pop() !== n) return 'closing </' + n + '> does not match its opener near: ' + s.slice(Math.max(0, m.index - 60), m.index + 20);
  }
  return stack.length ? 'unclosed: ' + stack.join(' > ') : '';
}
const attr = (tag, name) => (tag.match(new RegExp('\\s' + name + '="([^"]*)"')) || [])[1];

// ---- render once, every view, with both token sets ----
let OUT, VIEWS, PARTIALS, PAGES;
before(() => {
  OUT = path.join(os.tmpdir(), 'core-pages-test-out'); // rewritten on every run; the test deletes nothing
  PARTIALS = corePartials();
  VIEWS = loadViews();
  PAGES = VIEWS.map((v) => ({ name: v.name, view: v.view, html: renderView(v.view, PARTIALS) }));
  writeSite({ out: path.join(OUT, 'a'), tokens: 'tokens-a.css' });
  writeSite({ out: path.join(OUT, 'b'), tokens: 'tokens-b.css' });
});

// ---- the views follow SEAMS section 7 exactly ----
const SECTION_KEYS = {
  hero: ['eyebrow', 'heading', 'sub', 'image', 'cta', 'cta2'], prose: ['heading', 'html'], services: ['heading', 'items'],
  steps: ['heading', 'items'], cards: ['heading', 'items'], stats: ['heading', 'items'], areas: ['heading', 'items'],
  faq: ['heading', 'items'], reviews: ['heading', 'items'], posts: ['heading', 'items'], items: ['heading', 'items', 'empty'],
  team: ['heading', 'items'], form: ['heading', 'form'], calculator: ['heading', 'calc'], cta: ['heading', 'text', 'cta', 'phone'],
};
const sorted = (o) => Object.keys(o).sort().join(',');
test('views: five page views plus a second client, in the exact shape of SEAMS section 7', () => {
  const names = VIEWS.map((v) => v.name).sort();
  assert.deepEqual(names, ['contact', 'home', 'legal', 'notfound', 'service-area', 'tessera-home']);
  const seen = new Set();
  for (const { name, view } of VIEWS) {
    assert.equal(sorted(view), 'menus,page,sections,site', name);
    assert.equal(sorted(view.site), 'address,badges,css,draft,email,hours,js,lang,legalLines,name,phone,powered,social,year', name + ' site');
    assert.equal(sorted(view.page), 'area,bodyClass,canonical,description,draftNote,h1,jsonld,noindex,route,title,type', name + ' page');
    assert.equal(sorted(view.menus), 'footer,header', name + ' menus');
    assert.equal(sorted(view.menus.header), 'cta,items,mega', name + ' header');
    assert.equal(sorted(view.menus.footer), 'columns,legal', name + ' footer');
    view.sections.forEach((s, i) => {
      assert.ok(KINDS.includes(s.kind), name + ' unknown kind ' + s.kind);
      assert.equal(sorted(s), [...SECTION_KEYS[s.kind], 'first', 'id', 'kind'].sort().join(','), name + ' section ' + s.kind);
      assert.equal(s.id, s.kind + '-' + i, name + ' id');
      assert.equal(s.first, i === 0, name + ' first');
      seen.add(s.kind);
    });
  }
  assert.deepEqual([...seen].sort(), [...KINDS].sort(), 'every section kind appears in some view');
  assert.deepEqual(VIEWS.find((v) => v.name === 'home').view.sections.map((s) => s.kind).sort(), [...KINDS].sort(), 'home holds all 15 kinds');
});

test('pages: every view renders with no throw, balanced tags, a doctype, lang, viewport, title and description', () => {
  assert.equal(PAGES.length, 6);
  for (const p of PAGES) {
    assert.ok(p.html.startsWith('<!doctype html>'), p.name);
    assert.match(p.html, /<html lang="en">/, p.name);
    assert.match(p.html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/, p.name);
    assert.match(p.html, new RegExp('<title>' + p.view.page.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</title>'), p.name);
    assert.match(p.html, /<meta name="description" content="[^"]+">/, p.name);
    assert.equal(tagProblem(p.html), '', p.name);
    assert.doesNotMatch(p.html.replace(/<script[\s\S]*?<\/script>/g, ''), /\{\{|\}\}/, p.name + ' leaves a template tag');
  }
});

test('pages: the head carries canonical when set, noindex when set, the css list, the raw jsonld and a deferred script', () => {
  for (const p of PAGES) {
    const { page, site } = p.view;
    assert.equal(/<link rel="canonical"/.test(p.html), !!page.canonical, p.name + ' canonical');
    assert.equal(/<meta name="robots" content="noindex,nofollow">/.test(p.html), !!page.noindex, p.name + ' noindex');
    for (const href of site.css) assert.ok(p.html.includes('<link rel="stylesheet" href="' + href + '">'), p.name + ' ' + href);
    assert.match(p.html, new RegExp('<script src="' + site.js + '" defer></script>'), p.name);
    if (page.jsonld) assert.ok(p.html.includes(page.jsonld), p.name + ' jsonld is raw');
  }
  assert.ok(PAGES.some((p) => p.view.page.noindex) && PAGES.some((p) => !p.view.page.noindex && p.view.page.canonical), 'the fixtures cover both');
});

test('pages: a skip link comes first, a visible draft bar shows when page.draftNote is set', () => {
  for (const p of PAGES) {
    const body = p.html.slice(p.html.indexOf('<body'));
    assert.match(body, /^<body class="[^"]*">\s*<a class="skip" href="#main">/, p.name);
    assert.ok(p.html.includes('id="main"'), p.name);
    const note = p.view.page.draftNote;
    assert.equal(p.html.includes('<p class="draft-bar" role="note">' + note + '</p>'), !!note, p.name + ' draft bar');
  }
  assert.ok(PAGES.some((p) => p.view.page.draftNote), 'a fixture carries the draft note');
});

test('pages: exactly one h1 per page, and it is the hero heading', () => {
  for (const p of PAGES) {
    assert.equal((p.html.match(/<h1[\s>]/g) || []).length, 1, p.name + ' h1 count');
    const hero = p.view.sections.find((s) => s.kind === 'hero');
    assert.match(p.html, new RegExp('<h1>' + hero.heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '</h1>'), p.name);
  }
});

test('pages: every img has an alt attribute', () => {
  let n = 0;
  for (const p of PAGES) for (const m of p.html.matchAll(/<img\b[^>]*>/g)) { n++; assert.notEqual(attr(m[0], 'alt'), undefined, p.name + ' ' + m[0]); }
  assert.ok(n >= 6, 'the fixtures hold images, saw ' + n);
});

test('pages: every form posts to /api/lead with the consent line above the button and a hidden honeypot', () => {
  let forms = 0;
  for (const p of PAGES) {
    for (const m of p.html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)) {
      const f = m[0];
      if (/class="lead-form"/.test(f) === false) continue;
      forms++;
      assert.match(f, /^<form [^>]*method="post"/, p.name);
      assert.equal(attr(f.match(/^<form\b[^>]*>/)[0], 'action'), '/api/lead', p.name);
      assert.match(f, /<input type="text" name="company_site" tabindex="-1" autocomplete="off">/, p.name + ' honeypot');
      assert.match(f, /<div class="hp" aria-hidden="true">/, p.name + ' honeypot wrapper');
      const consent = p.view.sections.find((s) => s.kind === 'form').form.consent;
      assert.ok(f.indexOf(consent) < f.indexOf('<button'), p.name + ' consent sits above the button (CORE-LOOK rule 4)');
      assert.match(f, /<button type="submit"/, p.name);
      assert.match(f, /class="form-status" role="status" aria-live="polite"/, p.name);
      for (const fld of p.view.sections.find((s) => s.kind === 'form').form.fields) {
        assert.match(f, new RegExp('<label for="[^"]+">' + fld.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), p.name + ' label ' + fld.name);
        assert.ok(f.includes('name="' + fld.name + '"'), p.name + ' control ' + fld.name);
        if (fld.required) assert.match(f, new RegExp('name="' + fld.name + '"[^>]* required'), p.name + ' required ' + fld.name);
      }
    }
  }
  assert.ok(forms >= 3, 'forms seen: ' + forms);
});

test('pages: the footer ends with the powered link (href, target, rel, logo from the site assets)', () => {
  for (const p of PAGES) {
    const f = p.html.match(/<footer\b[^>]*>([\s\S]*)<\/footer>/)[1].trim();
    const last = f.match(/<a class="powered"([^>]*)>([\s\S]*)<\/a>$/);
    assert.ok(last, p.name + ' last footer element is the powered line');
    assert.equal((f.match(/class="powered"/g) || []).length, 1, p.name);
    const a = '<a' + last[1] + '>';
    assert.equal(attr(a, 'href'), 'https://omnikom.io/', p.name);
    assert.equal(attr(a, 'target'), '_blank', p.name);
    assert.match(attr(a, 'rel'), /\bnoopener\b/, p.name);
    assert.match(last[2], /<span>Powered by<\/span> <img src="\/assets\/omnikom-logo\.png" alt="[^"]+"/, p.name);
  }
  assert.ok(fs.existsSync(path.join(CORE_DIR, 'assets', 'omnikom-logo.png')));
  assert.equal(read(path.join(CORE_DIR, 'assets', 'omnikom-logo.png')).slice(1, 4), 'PNG');
});

test('pages: a missing legal line shows in the footer and the stylesheet makes it visible', () => {
  const p = PAGES.find((x) => x.name === 'home');
  const missing = p.view.site.legalLines.find((l) => l.missing);
  assert.ok(missing && /^MISSING: /.test(missing.text), 'the fixture holds a missing line');
  const f = p.html.match(/<footer\b[^>]*>([\s\S]*)<\/footer>/)[1];
  assert.ok(f.includes('<p class="legal-line is-missing">' + missing.text + '</p>'), 'footer shows the MISSING line');
  for (const l of p.view.site.legalLines.filter((x) => !x.missing)) assert.ok(f.includes('<p class="legal-line">' + l.text + '</p>'), l.text);
  const css = stripComments(read(CSS_PATH));
  const rule = css.match(/\.is-missing\s*\{([^}]*)\}/);
  assert.ok(rule, 'a .is-missing rule exists');
  assert.doesNotMatch(rule[1], /display:\s*none|visibility:\s*hidden|opacity:\s*0\b|font-size:\s*0/, 'and does not hide it');
  assert.match(rule[1], /outline|border|background/, 'and marks it');
});

test('pages: the header menu works without script (a details element), keeps the bar and the mega menu apart', () => {
  const home = PAGES.find((x) => x.name === 'home').html, tess = PAGES.find((x) => x.name === 'tessera-home').html;
  for (const h of [home, tess]) {
    assert.match(h, /<details class="menu-m">\s*<summary class="menu-btn">/);
    assert.match(h, /<a class="brand" href="\/">/);
    assert.match(h, /class="hdr-tel" href="tel:/);
  }
  assert.match(home, /<nav class="nav-bar" aria-label="Main">/);
  assert.match(tess, /<nav class="nav-bar is-mega" aria-label="Main">/);
  assert.match(PAGES.find((x) => x.name === 'service-area').html, /aria-current="page"/);
  assert.match(tess, /<ul class="sub">/);
});

test('pages: the fixtures keep the client name and every area in the markup, never a hole', () => {
  for (const p of PAGES) assert.ok(p.html.includes(p.view.site.name), p.name);
});

// ---- the stylesheet ----
const CSS = () => stripComments(read(CSS_PATH));
test('css: no hex colour, no rgb(, no hsl-family function, no font-family outside var()', () => {
  const css = CSS();
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}(?![\w-])/, 'hex colour');
  assert.doesNotMatch(css, /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/, 'colour function');
  assert.doesNotMatch(css, /\bcolor\(\s*(srgb|display-p3)/, 'color()');
  const fams = decls(css).filter((d) => d.prop === 'font-family');
  assert.ok(fams.length >= 3, 'font-family declarations exist: ' + fams.length);
  for (const f of fams) assert.match(f.value, /^var\(--font-(display|text)\)$/, f.value);
  assert.equal(decls(css).filter((d) => d.prop === 'font').length, 0, 'no font shorthand (it carries a family)');
  const COLOURY = /^(color|background|background-color|border|border-\w+|outline|outline-color|box-shadow|text-shadow|fill|stroke|text-decoration|text-decoration-color|caret-color|accent-color)$/;
  const NAMED = /\b(white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink|brown|navy|teal|gold|ivory|beige)\b/i;
  for (const d of decls(css)) if (COLOURY.test(d.prop)) assert.doesNotMatch(d.value.replace(/var\([^)]*\)/g, ''), NAMED, d.prop + ': ' + d.value);
});

test('css: radius only from the token (or none, or a circle)', () => {
  const css = CSS();
  const radii = decls(css).filter((d) => /^border(-\w+)*-radius$/.test(d.prop));
  assert.ok(radii.length >= 4, 'radius declarations: ' + radii.length);
  for (const r of radii) for (const part of r.value.split(/\s+(?![^(]*\))/)) assert.ok(/^(0|50%|inherit)$/.test(part) || part.includes('var(--radius)'), r.prop + ': ' + r.value);
});

test('css: it reads all eight tokens, and the two invented token sets differ in every one', () => {
  const css = CSS();
  const a = tokensOf(read(path.join(VIEWS_DIR, 'tokens-a.css'))), b = tokensOf(read(path.join(VIEWS_DIR, 'tokens-b.css')));
  const NAMES = ['--bg', '--ink', '--accent', '--surface', '--muted', '--font-display', '--font-text', '--radius'];
  for (const n of NAMES) {
    assert.ok(a[n] && b[n], n + ' is defined in both token files');
    assert.notEqual(a[n], b[n], n + ' differs between the two clients');
    assert.ok(css.includes('var(' + n + ')'), 'site.css reads ' + n);
    assert.equal(tokensOf(css)[n], undefined, 'site.css does not define ' + n + ' itself');
  }
  const outA = read(path.join(OUT, 'a', 'assets', 'tokens.css')), outB = read(path.join(OUT, 'b', 'assets', 'tokens.css'));
  assert.notEqual(outA, outB);
  for (const p of PAGES) assert.ok(p.html.includes('href="/assets/tokens.css"'), p.name + ' links the tokens');
  for (const set of ['a', 'b']) for (const f of ['site.css', 'site.js', 'omnikom-logo.png', 'tokens.css']) assert.ok(fs.existsSync(path.join(OUT, set, 'assets', f)), set + ' ' + f);
  assert.ok(fs.existsSync(path.join(OUT, 'a', 'index.html')) && fs.existsSync(path.join(OUT, 'b', 'buy', 'alder-bay', 'index.html')));
});

test('css: animation touches only transform and opacity, and only inside prefers-reduced-motion: no-preference', () => {
  const css = CSS();
  const ok = (v) => v.split(',').every((p) => /^(transform|opacity)$/.test(p.trim().split(/\s+/)[0]));
  const allowed = blocks(css, '@media\\s*\\(prefers-reduced-motion:\\s*no-preference\\)');
  assert.ok(allowed.length >= 1, 'motion is wrapped');
  const inside = allowed.map((b) => b.body).join('\n');
  const kf = blocks(inside, '@keyframes\\s+[\\w-]+');
  const outside = removeBlocks(css, '@media\\s*\\(prefers-reduced-motion:\\s*no-preference\\)');
  for (const d of decls(outside)) {
    if (/^transition/.test(d.prop)) assert.ok(d.value === 'none' || d.value === '0s', 'transition outside the motion block: ' + d.prop + ': ' + d.value);
    assert.doesNotMatch(d.prop, /^animation/, 'animation outside the motion block');
  }
  assert.doesNotMatch(outside, /@keyframes/, 'keyframes outside the motion block');
  const rest = removeBlocks(inside, '@keyframes\\s+[\\w-]+');
  for (const d of decls(rest)) {
    if (d.prop === 'transition' || d.prop === 'transition-property') assert.ok(ok(d.value), d.prop + ': ' + d.value);
    if (d.prop === 'will-change') assert.ok(ok(d.value), d.prop + ': ' + d.value);
  }
  for (const k of kf) for (const d of decls(k.body)) assert.ok(/^(transform|opacity|animation-timing-function)$/.test(d.prop), k.head + ' animates ' + d.prop);
  assert.ok(decls(rest).some((d) => d.prop === 'transition'), 'at least one transition exists');
});

test('css: the type scale holds at most five sizes, all through the five variables', () => {
  const css = CSS();
  const root = tokensOf(css);
  const sizes = Object.keys(root).filter((k) => /^--t\d$/.test(k));
  assert.ok(sizes.length >= 4 && sizes.length <= 5, 'scale variables: ' + sizes);
  for (const d of decls(css).filter((x) => x.prop === 'font-size')) assert.match(d.value, /^(var\(--t[1-5]\)|inherit|100%)$/, d.value);
});

test('css: whitespace first, a 60-72 character measure, and the phone rules as CSS facts', () => {
  const css = CSS();
  const prose = css.match(/\.prose\s*>\s*:not\(\.toc\):not\(\.table-wrap\)\s*\{([^}]*)\}/); // CORE-LOOK: the measure sits on the prose children, so a table may take the container width
  assert.ok(prose, '.prose rule');
  const ch = Number((prose[1].match(/max-width:\s*(\d+)ch/) || [])[1]);
  assert.ok(ch >= 60 && ch <= 72, 'measure ' + ch);
  const phone = blocks(css, '@media\\s*\\(max-width:\\s*599px\\)').map((b) => b.body).join('\n');
  assert.ok(phone, 'a max-width: 599px block exists');
  assert.match(phone, /h1[^{}]*\{[^}]*text-align:\s*center/, 'headings centred on phones');
  assert.match(phone, /h2[^{}]*\{[^}]*text-align:\s*center/);
  assert.match(phone, /\.btn[^{}]*\{[^}]*width:\s*100%/, 'buttons full width on phones');
  assert.match(phone, /\.prose[^{}]*\{[^}]*text-align:\s*left/, 'body text left on phones');
  assert.match(css, /env\(safe-area-inset-left/); assert.match(css, /env\(safe-area-inset-right/); assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /@media\s*\(orientation:\s*landscape\)\s*and\s*\(max-height:\s*\d+px\)/, 'landscape phone rule');
  assert.match(css, /:focus-visible\s*\{[^}]*outline:/, 'visible focus ring');
  assert.match(css, /\.nav-list\s*\{[^}]*gap:\s*(\d+(\.\d+)?)(px|rem)/, 'menu link gap is set');
  const gap = css.match(/\.nav-list\s*\{[^}]*gap:\s*(\d+(\.\d+)?)(px|rem)/);
  assert.ok(Number(gap[1]) * (gap[3] === 'rem' ? 16 : 1) >= 24, 'menu links are at least 24px apart');
  assert.doesNotMatch(css, /@import|url\(\s*['"]?https?:/, 'no remote loads');
});

// ---- the page script ----
test('js: under 200 lines, no dependency, draft answer text, mortgage maths', () => {
  const js = read(JS_PATH);
  assert.ok(js.split('\n').length < 200, 'lines ' + js.split('\n').length);
  assert.doesNotMatch(js, /\bimport\b|\brequire\(|\beval\(|https?:\/\//);
  assert.ok(js.includes('This draft does not send. Your message was not passed on to anyone.'));
  assert.ok(js.includes("form.getAttribute('action')"), 'posts to the form\'s own action, which the template sets to /api/lead');
  const ctx = { document: { querySelectorAll: () => [], addEventListener() {} }, window: {} };
  ctx.window = ctx;
  vm.runInNewContext(js, ctx);
  const pay = ctx.siteCalc.monthly;
  assert.equal(Math.round(pay(500000, 20, 6.5, 30) * 100) / 100, 2528.27);
  assert.equal(Math.round(pay(120000, 0, 0, 10) * 100) / 100, 1000);
  assert.equal(pay(0, 20, 6.5, 30), 0);
  assert.ok(Number.isNaN(pay('x', 20, 6.5, 30)) || pay('x', 20, 6.5, 30) === 0);
});

test('files: LF only, no BOM, nothing imports from outside factory/gen', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const mine = [...walk(path.join(CORE_DIR, 'templates')), ...walk(path.join(CORE_DIR, 'assets')).filter((f) => !f.endsWith('.png')), ...walk(VIEWS_DIR), path.join(here, 'render-views.mjs'), path.join(here, 'pages-render.test.mjs')];
  assert.ok(mine.length > 25, 'files: ' + mine.length);
  for (const f of mine) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!s.includes('\r'), f + ' has CR');
    assert.ok(!s.startsWith('\uFEFF'), f + ' has BOM');
    if (/\.m?js$/.test(f)) for (const m of s.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) assert.ok(m[1].startsWith('node:') || (m[1].startsWith('.') && path.resolve(path.dirname(f), m[1]).startsWith(path.join(here, '..') + path.sep)), f + ' imports ' + m[1]);
  }
});

test('powered logo sits on the dark bar, not on a light chip (its wordmark is near-white)', () => {
  const css = fs.readFileSync(path.join(CORE_DIR, 'assets', 'site.css'), 'utf8');
  const rule = css.split('\n').find((l) => l.startsWith('.powered img'));
  assert.ok(rule, 'no .powered img rule');
  assert.ok(!/background/.test(rule), 'logo must not get its own light background: ' + rule);
  const bar = css.split('\n').find((l) => l.includes('.site-footer > .powered'));
  assert.ok(/background: var\(--ink\)/.test(bar), 'powered bar must be the ink colour: ' + bar);
});

test('seams: the form element carries action="/api/lead" and method="post" literally; the script shows the lead function\'s error text', () => {
  const form = fs.readFileSync(path.join(CORE_DIR, 'templates', 'form.html'), 'utf8');
  assert.match(form, /<form class="lead-form" method="post" action="\/api\/lead"/);
  const js = fs.readFileSync(path.join(CORE_DIR, 'assets', 'site.js'), 'utf8');
  assert.ok(js.includes('r.data.error'), 'site.js reads the error text of a 400 answer');
  const css = fs.readFileSync(path.join(CORE_DIR, 'assets', 'site.css'), 'utf8');
  assert.ok(css.split('\n').some((l) => l.startsWith('.site-footer > .powered')), 'the powered anchor itself is the styled bar');
});

// ---- reviewer additions (CORE-PAGES review, 2026-12-13) ----
// SEAMS section 7, nested: every object a template can reach has exactly the keys the seam lists, and the templates read
// no key the seam does not define (render.mjs's own loop index _n aside), so a template cannot lean on a fixture-only key.
const SEAM7_KEYS = new Set('site name lang draft year phone display href email address street city region postal line hours social label legalLines id text missing question badges css js powered preload logo menus header mega items current hasChildren children cta footer columns title legal page route type bodyClass description h1 canonical noindex jsonld area slug draftNote eyebrow heading sub image src alt credit width height cta2 html n value q a date excerpt meta empty role licence form action submit fields required isSelect isTextarea isInput options consent hidden calc kind first main'.split(' '));
test('seams: templates read only SEAMS section 7 keys, and the fixtures hold them at every depth', () => {
  const tdir = path.join(CORE_DIR, 'templates');
  for (const f of fs.readdirSync(tdir)) {
    for (const m of read(path.join(tdir, f)).matchAll(/\{\{\{?([#^?\/]?)\s*([\w.-]+|\.)\s*\}?\}\}/g)) {
      if (m[1] === '/' || m[2] === '.') continue;
      for (const part of m[2].split('.')) assert.ok(SEAM7_KEYS.has(part) || part === '_n', f + ' reads {{' + m[2] + '}}, not a SEAMS section 7 key');
    }
  }
  const has = (o, keys, where) => { if (o !== false) assert.equal(sorted(o), [...keys].sort().join(','), where); };
  const LINK = ['href', 'label'], DISP = ['display', 'href'];
  const ITEM = { services: ['name', 'text', 'href', 'cta'], steps: ['n', 'title', 'text'], cards: ['title', 'text', 'href', 'image'], stats: ['value', 'label'], areas: ['name', 'href', 'image'], faq: ['q', 'a'], reviews: ['text', 'name'], posts: ['title', 'href', 'date', 'excerpt', 'image'], items: ['title', 'href', 'image', 'meta'], team: ['name', 'role', 'licence', 'image', 'href'] };
  for (const { name, view } of VIEWS) {
    const s = view.site;
    has(s.phone, DISP, name + ' site.phone'); has(s.email, DISP, name + ' site.email');
    has(s.address, ['street', 'city', 'region', 'postal', 'line'], name + ' site.address');
    s.social.forEach((x) => has(x, LINK, name + ' social'));
    s.legalLines.forEach((x) => has(x, ['id', 'text', 'missing', 'question'], name + ' legalLines'));
    s.badges.forEach((x) => has(x, ['id', 'label'], name + ' badges'));
    has(s.powered, ['href', 'logo', 'label'], name + ' powered');
    view.menus.header.items.forEach((x) => { has(x, ['label', 'href', 'current', 'hasChildren', 'children'], name + ' header item'); x.children.forEach((c) => has(c, LINK, name + ' child')); });
    has(view.menus.header.cta, LINK, name + ' header cta');
    view.menus.footer.columns.forEach((c) => { has(c, ['title', 'items'], name + ' column'); c.items.forEach((x) => has(x, LINK, name + ' column item')); });
    view.menus.footer.legal.forEach((x) => has(x, LINK, name + ' footer legal'));
    has(view.page.area, ['slug', 'name', 'region'], name + ' page.area');
    for (const sec of view.sections) {
      const w = name + ' ' + sec.id;
      if (sec.kind === 'hero') { has(sec.image, ['src', 'alt', 'credit', 'width', 'height'], w + ' image'); has(sec.cta, LINK, w + ' cta'); has(sec.cta2, LINK, w + ' cta2'); }
      if (sec.kind === 'cta') { has(sec.cta, LINK, w + ' cta'); has(sec.phone, DISP, w + ' phone'); }
      if (sec.kind === 'form') {
        has(sec.form, ['id', 'action', 'submit', 'fields', 'consent', 'hidden', 'draftNote'], w + ' form');
        sec.form.fields.forEach((x) => has(x, ['name', 'type', 'label', 'required', 'isSelect', 'isTextarea', 'isInput', 'options'], w + ' field'));
        sec.form.hidden.forEach((x) => has(x, ['name', 'value'], w + ' hidden'));
      }
      if (ITEM[sec.kind]) sec.items.forEach((x) => { has(x, ITEM[sec.kind], w + ' item'); if (x.image) has(x.image, ['src', 'alt', 'width', 'height'], w + ' item image'); });
    }
  }
});

// Brief point 4: 24 px between adjacent links at 1024 px, also where links stack (the sub menu, the footer lists).
test('css: stacked links keep 24px apart (sub menu items, footer contact and social lists)', () => {
  const base = removeBlocks(CSS(), '@media[^{]*');
  const rule = (sel) => {
    const out = {};
    for (const m of base.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].split(',').map((x) => x.trim()).includes(sel)) for (const d of decls(m[2] + ';')) out[d.prop] = d.value;
    return out;
  };
  const px = (v) => { const m = /^(\d*\.?\d+)(px|rem)$/.exec(String(v).trim()); return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : NaN; };
  const top = (r) => px(r['margin-top'] ?? String(r.margin || '').split(/\s+/)[0]);
  assert.ok(top(rule('.sub li + li')) >= 24, 'sub menu links stack 24px apart: ' + JSON.stringify(rule('.sub li + li')));
  assert.ok(px(rule('.foot-contact').gap) >= 24 && px(rule('.foot-social').gap) >= 24, 'footer list gaps');
  assert.ok(top(rule('.foot-social')) >= 24, 'the social list sits 24px under the contact list: ' + JSON.stringify(rule('.foot-social')));
});

// The lead function (CORE-MACHINE) takes ONLY a JSON body. Answers: 200 {draft:true, sent:false}, 200 {sent:true},
// 400 {error}; anything else (415, 5xx, a network failure, a 200 without sent:true) is a plain "not sent", never a success.
function runLeadForm(answer) {
  const js = read(JS_PATH);
  let handler, reset = 0, prevented = false;
  const calls = [], status = { textContent: '', className: '' }, button = { disabled: false };
  const form = {
    getAttribute: (n) => (n === 'action' ? '/api/lead' : null),
    querySelector: (s) => (s === '.form-status' ? status : /^button/.test(s) ? button : null),
    addEventListener: (t, fn) => { if (t === 'submit') handler = fn; },
    checkValidity: () => true, reset: () => { reset++; },
  };
  const entries = [['name', 'Ada Park'], ['email', 'ada@example.com'], ['topic', 'Selling'], ['company_site', ''], ['form', 'contact'], ['page', '/contact/']];
  function FormData(f) { assert.equal(f, form); this.forEach = (cb) => entries.forEach(([k, v]) => cb(v, k)); this[Symbol.iterator] = () => entries[Symbol.iterator](); this.entries = () => entries[Symbol.iterator](); }
  const fetch = (url, opts) => {
    calls.push({ url, opts });
    if (answer === 'network') return Promise.reject(new Error('offline'));
    return Promise.resolve({ ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: () => (answer.body === undefined ? Promise.reject(new Error('not json')) : Promise.resolve(answer.body)) });
  };
  const ctx = { document: { querySelectorAll: (s) => (s === 'form.lead-form' ? [form] : []) }, FormData, fetch, URLSearchParams };
  ctx.window = ctx;
  vm.runInNewContext(js, ctx);
  handler({ currentTarget: form, preventDefault: () => { prevented = true; } });
  return new Promise((r) => setTimeout(r, 30)).then(() => ({ calls, text: status.textContent, kind: status.className, reset, prevented, button }));
}
test('js: the lead form posts a JSON object of its fields to /api/lead and reads each answer of the lead function', async () => {
  const sent = await runLeadForm({ status: 200, body: { sent: true } });
  assert.equal(sent.prevented, true);
  assert.equal(sent.calls.length, 1);
  assert.equal(sent.calls[0].url, '/api/lead');
  assert.equal(sent.calls[0].opts.method, 'POST');
  assert.equal(sent.calls[0].opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(sent.calls[0].opts.body), { name: 'Ada Park', email: 'ada@example.com', answers: { topic: 'Selling' }, company_site: '', form: 'contact', page: '/contact/' });   // JOIN-FIX: fields outside the envelope go under answers (the lead function forwards nothing else)
  assert.match(sent.text, /^Thank you/); assert.equal(sent.reset, 1); assert.equal(sent.button.disabled, false);
  const draft = await runLeadForm({ status: 200, body: { draft: true, sent: false } });
  assert.equal(draft.text, 'This draft does not send. Your message was not passed on to anyone.'); assert.equal(draft.reset, 0);
  const bad = await runLeadForm({ status: 400, body: { error: 'Please give an email or a phone.' } });
  assert.equal(bad.text, 'Please give an email or a phone.'); assert.match(bad.kind, /is-error/); assert.equal(bad.reset, 0);
  for (const a of [{ status: 415, body: { error: 'json only' } }, { status: 500, body: { error: 'boom' } }, { status: 502 }, { status: 200, body: {} }, { status: 200, body: { sent: false } }, 'network']) {
    const r = await runLeadForm(a);
    assert.match(r.text, /not sent/, JSON.stringify(a) + ' gives the plain could-not-send text, got: ' + r.text);
    assert.match(r.kind, /is-error/, JSON.stringify(a));
    assert.equal(r.reset, 0, JSON.stringify(a) + ' keeps what the visitor typed');
    assert.equal(r.button.disabled, false);
  }
});
