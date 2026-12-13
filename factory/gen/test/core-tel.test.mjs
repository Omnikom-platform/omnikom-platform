// CORE-TEL: the client's own phone number, printed in body text, becomes a tel: link (so it never breaks across two lines on a phone).
// Invented client "Marlow Finch Homes". Run: node --test factory/gen/test/core-tel.test.mjs. Node built-ins only.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildTel, PHONE, OTHER } from './core-tel-fixture.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORE = join(HERE, '..', 'core');
const { phoneLinker } = await import(pathToFileURL(join(CORE, 'lib', 'view.mjs')).href);

let B;
before(() => { B = buildTel(); });
const page = (route) => { const f = join(B.out, route.replace(/^\/|\/$/g, ''), 'index.html'); assert.ok(existsSync(f), route + ' was built'); return readFileSync(f, 'utf8'); };
const main = (html) => html.slice(html.indexOf('<main'), html.indexOf('</main>'));
const LINK = '<a href="tel:+15550100142">' + PHONE + '</a>';
const count = (s, t) => s.split(t).length - 1;
const link = phoneLinker({ client: { contact: { phone: '+1-555-010-0142' } } });

test('body text: the lede, a paragraph, a list item, a quote and the cta text link the client number', () => {
  const m = main(page('/about/'));
  assert.ok(m.includes('<p class="lede">Call ' + LINK + ' and ask.</p>'), 'hero lede');
  assert.ok(m.includes('<p>Call ' + LINK + ' any day, or the office at ' + OTHER), 'paragraph');
  assert.ok(m.includes('<li>Lists: ' + LINK + ' is the line</li>'), 'list item');
  assert.ok(m.includes('Say &quot;' + LINK + '&quot; when you call.') || m.includes('Say "' + LINK + '" when you call.'), 'quote');
  assert.ok(m.includes('Call ' + LINK + ' or write.'), 'cta text');
});

test('never inside a link, a heading, an attribute, the title or the meta description; a linked number stays one link', () => {
  const html = page('/about/'), m = main(html);
  assert.ok(m.includes('<a href="tel:+15550100142">ring here</a>'), 'a words link is untouched');
  assert.ok(m.includes('<a href="tel:+15550100142">' + PHONE + '</a>'), 'an already linked number stays one link');
  assert.ok(!/<a[^>]*>[^<]*<a /.test(html), 'no nested link');
  assert.ok(!/<h[1-6][^>]*>[^<]*<a /.test(m), 'no link inside a heading');
  assert.ok(/<h2 id="[^"]*">Reach Marlow at \(555\) 010-0142<\/h2>/.test(m), 'heading stays text');
  assert.ok(html.includes('<title>About Marlow, call (555) 010-0142</title>'), 'title stays text');
  assert.ok(html.includes('<meta name="description" content="Call (555) 010-0142 to talk to Marlow.">'), 'meta description stays text');
  assert.ok(!/="[^"]*<a /.test(html), 'no link inside an attribute');
});

test('a number that is not the client\'s stays plain text', () => {
  const m = main(page('/about/'));
  assert.equal(count(m, OTHER), 2);
  assert.ok(!m.includes('>' + OTHER + '</a>'));
});

test('phoneLinker: no number in the text returns the same string; no phone returns the identity', () => {
  const h = '<main><p>Hello there. Call 555 now.</p><ul><li>One</li></ul></main>';
  assert.equal(link(h), h);
  const none = phoneLinker({ client: { contact: {} } });
  const g = '<p>Call ' + PHONE + '</p>';
  assert.equal(none(g), g);
  assert.equal(phoneLinker({})(g), g);
});

test('phoneLinker: skips a, headings, script, style, button, label, textarea and attributes; matches only whole numbers', () => {
  const p = PHONE;
  assert.equal(link('<p>' + p + '</p>'), '<p><a href="tel:+15550100142">' + p + '</a></p>');
  for (const t of ['a href="/x"', 'h1', 'h2 id="a"', 'h3', 'script', 'style', 'button', 'label', 'textarea']) {
    const name = t.split(' ')[0], h = '<' + t + '>' + p + '</' + name + '>';
    assert.equal(link(h), h, name);
  }
  assert.equal(link('<p title="' + p + '">x</p>'), '<p title="' + p + '">x</p>');
  assert.equal(link('<p>1' + p + '</p>'), '<p>1' + p + '</p>', 'a longer number is not hers');
  assert.equal(link('<p>' + p + '5</p>'), '<p>' + p + '5</p>');
  assert.equal(link('<a href="/y">x</a><p>' + p + ' and ' + p + '</p>'), '<a href="/y">x</a><p>' + '<a href="tel:+15550100142">' + p + '</a> and <a href="tel:+15550100142">' + p + '</a></p>', 'every occurrence; an earlier link does not hide later text');
});
