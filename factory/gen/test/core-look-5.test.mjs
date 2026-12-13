// CORE-LOOK-5: a phone number is one unit. Every link whose href starts "tel:" does not wrap (one rule in site.css), in prose and in the
// call block of a cta section alike (brief CORE-LOOK-5). Invented client "Marlow Finch Homes". Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildLook5, PROSE_PHONE } from './look5-fixture.mjs';

const read = (p) => readFileSync(p, 'utf8');
let B, CSS;
before(() => { B = buildLook5(); CSS = read(join(B.gen, 'core', 'assets', 'site.css')); });

// css read as facts: [{media, sel, body}] with the @media condition flattened in (same reader as core-look-4)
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

test('R1 css: a[href^="tel:"] never wraps, on every screen (no media condition)', () => {
  const hit = rules(CSS).filter((r) => r.sel === 'a[href^="tel:"]' && r.media === '' && decl(r.body, 'white-space') === 'nowrap');
  assert.equal(hit.length, 1, 'one nowrap rule for a[href^="tel:"]');
});

test('R1 css: no rule undoes it (no later white-space rule on a tel link)', () => {
  const later = rules(CSS).filter((r) => /tel/.test(r.sel) && r.sel !== 'a[href^="tel:"]' && decl(r.body, 'white-space') !== null);
  assert.deepEqual(later, []);
});

test('R1 built: the phone link in prose and the one in the cta section both have a "tel:" href, so the rule reaches them', () => {
  const h = read(join(B.out, 'about', 'index.html'));
  const prose = new RegExp('<p>[^<]*<a href="(tel:[^"]+)">' + PROSE_PHONE.replace(/[()]/g, '\\$&') + '</a>\\.</p>').exec(h);
  assert.ok(prose, 'the prose phone link is rendered as <a href="tel:...">');
  const cta = /<a class="cta-tel" href="(tel:[^"]+)">/.exec(h);
  assert.ok(cta, 'the cta section phone link is rendered with a "tel:" href');
});

test('R1 built: the site ships the rule in its own site.css', () => {
  assert.ok(rules(read(join(B.out, 'assets', 'site.css'))).some((r) => r.sel === 'a[href^="tel:"]' && decl(r.body, 'white-space') === 'nowrap'));
});
