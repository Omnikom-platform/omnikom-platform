// CORE-LOOK-4: two small core defects of the second look-check (brief CORE-LOOK-4).
// 1 one person on the phone: every text line of the lone tile is centred, as the name is; two or more people and desktop do not move.
// 2 the draft answer a visitor reads after a send no longer says "Nothing left your browser" (the browser did post to /api/lead):
//   it says "Your message was not passed on to anyone." everywhere the sentence lives. Invented client "Marlow Finch Homes". Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildLook2 } from './look2-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const read = (p) => readFileSync(p, 'utf8');
let B, CSS;
before(() => { B = buildLook2(); CSS = read(join(B.gen, 'core', 'assets', 'site.css')); });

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

// the text-align a line of the lone tile gets on a 390px phone: the rule on the element itself, else the one on .tile-body, else on the tile
// (text-align inherits), else the browser's start. Only rules that apply at 390px count: no media, or max-width 599px.
const S = '.tiles.is-people > .tile:only-child';
const PHONE = (m) => m === '' || m === '(max-width: 599px)';
const ELEMENT = { h3: ['h3'], role: ['p'], licence: ['p', 'p.fine', '.fine'], link: ['a'] };
// A rule set on the element itself beats anything inherited, whatever its selector (".tile-body p" or "p" alone would undo the
// centring): so a phone rule whose last compound targets the element counts too; one for the lone tile wins (more specific).
const last = (sel) => sel.split(/[\s>+~]+/).pop();
function align(tag) {
  const rs = rules(CSS).filter((r) => PHONE(r.media) && decl(r.body, 'text-align') !== null);
  const val = (sel) => { const hit = rs.filter((r) => r.sel === sel); return hit.length ? decl(hit[hit.length - 1].body, 'text-align') : null; };
  for (const e of ELEMENT[tag]) { const v = val(S + ' .tile-body ' + e); if (v !== null) return v; }
  const direct = rs.filter((r) => ELEMENT[tag].includes(last(r.sel)));
  if (direct.length) return decl(direct[direct.length - 1].body, 'text-align');
  return val(S + ' .tile-body') ?? val(S) ?? 'start';
}

test('R1 built: the lone person tile holds a name, a role line and a licence line', () => {
  const h = read(join(B.out, 'about', 'index.html'));
  assert.match(h, /<li class="tile"><img [^>]*><div class="tile-body"><h3>Ada Quill<\/h3><p>Buyer agent<\/p><p class="fine">OR 000000002<\/p><\/div><\/li>/);
});

for (const tag of ['h3', 'role', 'licence', 'link']) {
  test('R1 css: on the phone the lone tile\'s ' + tag + ' line is centred', () => assert.equal(align(tag), 'center'));
}

test('R1 css: desktop and two or more people do not move: every text-align rule of the people tiles is phone-only and for the lone tile', () => {
  const mine = rules(CSS).filter((r) => /is-people/.test(r.sel) && decl(r.body, 'text-align') !== null);
  assert.ok(mine.length >= 1, 'the phone rule is there');
  for (const r of mine) {
    assert.equal(r.media, '(max-width: 599px)', r.sel + ' is phone-only');
    assert.ok(r.sel.startsWith(S), r.sel + ' is for the lone tile only');
  }
});

// ---- rule 2: the draft answer ----
const OLD = 'Nothing left your' + ' browser';
const NEW = 'This draft does not send. Your message was not passed on to anyone.';
const walkFiles = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === 'node_modules' ? [] : walkFiles(p)) : [p]; });

test('R2 the page script holds the new draft sentence and no other', () => {
  const js = read(join(GEN, 'core', 'assets', 'site.js'));
  const m = /var DRAFT_TEXT = '([^']*)';/.exec(js);
  assert.ok(m, 'DRAFT_TEXT is there');
  assert.equal(m[1], NEW);
});

test('R2 the lead function answers a draft post (JSON and the plain page) with the new sentence', async () => {
  const { onRequestPost } = await import(pathToFileURL(join(GEN, 'core', 'functions', 'api', 'lead.js')).href + '?t=' + Date.now());
  const fields = { form: 'contact', page: '/contact/', name: 'Jo Test', email: 'jo@example.com', message: 'TEST Omnikom check - please ignore', company_site: '' };
  const post = (body, headers) => onRequestPost({ request: new Request('https://site.example/api/lead', { method: 'POST', headers, body }), env: {} });
  const html = await (await post(new URLSearchParams(fields).toString(), { 'content-type': 'application/x-www-form-urlencoded' })).text();
  assert.ok(html.includes(NEW), 'the plain page says the new sentence');
  assert.ok(!html.includes(OLD));
  const res = await post(JSON.stringify(fields), { 'content-type': 'application/json' });
  const body = await res.json();
  assert.equal(body.draft, true); assert.equal(body.sent, false);
  assert.ok(!JSON.stringify(body).includes(OLD));
});

test('R2 the old sentence lives nowhere under factory/gen (code, tests, docs, views) and the built draft site carries the new one', () => {
  for (const f of walkFiles(GEN)) { if (f === fileURLToPath(import.meta.url)) continue; assert.ok(!read(f).includes(OLD), f + ' still says the old sentence'); }
  assert.ok(read(join(B.gen, 'core', 'assets', 'site.js')).includes(NEW) || walkFiles(B.out).some((f) => f.endsWith('site.js') && read(f).includes(NEW)), 'the built site ships the new sentence');
  assert.ok(walkFiles(B.out).every((f) => !/\.(js|html|css|json|txt)$/.test(f) || !read(f).includes(OLD)), 'no built file says the old sentence');
});
