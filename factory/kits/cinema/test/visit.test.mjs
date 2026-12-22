// LEAD-VALUE: the first page of a visit and one word for its source, kept in the tab only and sent with the lead. The block between
// "visit:start" and "visit:end" in src/app.js is run here with a stand-in browser, and with it the cookie banner's own block, which rules it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const block = app.split('// visit:start')[1]?.split('// visit:end')[0];
const banner = '{\n  const KEY = \'$$pfx-consent\'' + app.split('{\n  const KEY = \'$$pfx-consent\'')[1]?.split('/*@m chat*/')[0] + '}';
const load = () => new Function('location', 'document', 'sessionStorage', 'localStorage', 'window', '$', '$$', `${(block + banner).replaceAll('$$pfx', 'x')}\nreturn visit;`);
const tab = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
// one page load. choice: the browser's memory of the banner (localStorage); published: the page's own canonical path (null: the 404 page has none)
function page(url, referrer = '', store = tab(), choice = tab(), published = new URL(url).pathname) {
  const u = new URL(url), press = {};
  const button = (c) => ({ getAttribute: () => c, addEventListener: (_, f) => { press[c] = f; }, focus() {} });
  const buttons = [button('all'), button('necessary')], box = { hidden: true, offsetWidth: 0, classList: { add() {}, remove() {} } };
  const document = { referrer, querySelector: (q) => (q === 'link[rel="canonical"]' && published !== null ? { href: 'https://www.example.test' + published } : null) };
  const send = load()({ pathname: u.pathname, search: u.search, hostname: u.hostname }, document, store, choice, {}, (q) => (q === '[data-ck-box]' ? box : buttons[0]), (q) => (q === '[data-ck-choice]' ? buttons : []));
  return { send, press: (c) => press[c](), box };
}
const open = (...a) => page(...a).send();
const REFUSED = { source: 'visitor-refused' };

test('each source is one word of the closed list, with the path and nothing else', () => {
  const site = 'https://www.example.test/sell/home-value';
  for (const [url, ref, want] of [
    [site, 'https://www.google.com/', 'google'], [site, 'https://www.google.co.uk/', 'google'], [site, 'android-app://com.google.android.googlequicksearchbox/', 'google'],
    [site, 'https://www.bing.com/', 'bing'], [site, 'https://chatgpt.com/', 'ai-assistant'], [site + '?utm_source=chatgpt.com', '', 'ai-assistant'], [site, 'https://www.perplexity.ai/', 'ai-assistant'], [site, 'https://gemini.google.com/', 'ai-assistant'],
    [site, 'https://maps.google.com/', 'map'], [site + '?utm_source=gbp', 'https://www.google.com/', 'map'], [site + '?utm_medium=maps', '', 'map'],
    [site + '?gclid=abc', 'https://www.google.com/', 'ad'], [site + '?utm_medium=cpc', '', 'ad'], [site + '?msclkid=1', 'https://www.bing.com/', 'ad'],
    [site, 'https://news.example.org/a?b=1', 'other-site'], [site, 'https://mail.google.com/', 'other-site'], [site, '', 'direct-or-unknown'], [site, 'not a url', 'direct-or-unknown'],
  ]) assert.deepEqual(open(url, ref), { firstPage: '/sell/home-value', source: want }, url + ' from ' + ref);
});

test('a query with an email address in it and the referring address are never kept or sent', () => {
  const store = tab();
  const got = open('https://example.test/buy?email=jo@example.com', 'https://other.test/search?q=jo@example.com', store);
  assert.deepEqual(got, { firstPage: '/buy', source: 'other-site' });
  assert.ok(!/@|other\.test|\?/.test(JSON.stringify([...store.m.values()]) + JSON.stringify(got)));
});

test('the first page stays for the whole visit; a page reached from inside the site is not called the first one', () => {
  const store = tab();
  open('https://example.test/sell', 'https://www.google.com/', store);
  assert.deepEqual(open('https://example.test/contact', 'https://example.test/sell', store), { firstPage: '/sell', source: 'google' });
  assert.deepEqual(open('https://example.test/contact', 'https://www.example.test/sell'), {}, 'a new tab from an inside link');
});

test('blocked storage or a broken kept value gives nothing, and never throws: the lead goes out as before', () => {
  const blocked = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); } };
  assert.deepEqual(open('https://example.test/sell', '', blocked), {});
  const full = tab(); full.setItem = () => { throw new Error('QuotaExceededError'); };
  assert.deepEqual(open('https://example.test/sell', '', full), {});
  const broken = tab(); broken.setItem('x-visit', '{not json');
  assert.deepEqual(open('https://example.test/sell', '', broken), {});
});

test('an unanswered banner is not a refusal, and neither is "Accept all": the visit is kept', () => {
  const store = tab(), choice = tab(), p = page('https://example.test/sell', 'https://www.google.com/', store, choice);
  assert.equal(p.box.hidden, false, 'the banner is asked');
  assert.deepEqual(p.send(), { firstPage: '/sell', source: 'google' });
  p.press('all');
  assert.deepEqual(p.send(), { firstPage: '/sell', source: 'google' });
  assert.deepEqual(open('https://example.test/contact', 'https://example.test/sell', store, choice), { firstPage: '/sell', source: 'google' });
});

test('a refusal takes away what was kept, at the press, and nothing is kept again; the lead says only that the visitor refused', () => {
  const store = tab(), choice = tab(), p = page('https://example.test/sell', 'https://www.google.com/', store, choice);
  assert.equal(store.m.size, 1, 'kept while unanswered');
  p.press('necessary');
  assert.equal(store.m.size, 0, 'gone at the press, before any form is sent');
  assert.deepEqual(p.send(), REFUSED);
  assert.deepEqual(open('https://example.test/buy', 'https://www.bing.com/', store, choice), REFUSED, 'the next page');
  assert.equal(store.m.size, 0, 'nothing stored after a refusal');
});

test('a refusal in another tab counts here too, and a visitor who accepts later gets no guessed first page', () => {
  const store = tab(), choice = tab(), here = page('https://example.test/sell', 'https://www.google.com/', store, choice);
  page('https://example.test/buy', '', tab(), choice).press('necessary');
  assert.deepEqual(here.send(), REFUSED);
  assert.equal(store.m.size, 0);
  const next = page('https://example.test/contact', 'https://example.test/sell', store, choice);
  next.press('all');
  assert.deepEqual(next.send(), {}, 'this is not the first page of the visit');
});

test('a refusal with storage blocked holds for the page, and the lead still goes out', () => {
  const blocked = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); }, removeItem: () => { throw new Error('SecurityError'); } };
  const p = page('https://example.test/sell', '', blocked, blocked);
  p.press('necessary');
  assert.deepEqual(p.send(), REFUSED);
});

test('only the published address of a page is kept: an address typed or made up by someone (the 404 page) is not', () => {
  const store = tab();
  assert.deepEqual(open('https://example.test/jo-smith-12-elm-street', 'https://www.google.com/', store, tab(), null), { firstPage: undefined, source: 'google' });
  assert.ok(!/smith/.test(JSON.stringify([...store.m.values()])));
  assert.deepEqual(open('https://example.test/SELL/index.html#jo@example.com', '', tab(), tab(), '/sell/'), { firstPage: '/sell/', source: 'direct-or-unknown' });
});

test('the privacy and cookie texts say what the code does: the refusal, what it takes away, and that no answer is not a refusal', () => {
  for (const f of ['privacy-policy.md', 'cookie-notice.md']) {
    const t = readFileSync(new URL('../../../../skills/site-legal/templates/' + f, import.meta.url), 'utf8').replace(/\s+/g, ' ');
    for (const words of ['the first page of your visit', 'if you choose "Necessary only"', 'removed from your browser', 'Until you choose, it is kept', 'only that you refused']) assert.ok(t.toLowerCase().includes(words.toLowerCase()), f + ': ' + words);
  }
});

test('the form sends the visit with the lead', () => {
  assert.match(app, /const lead = \{ form: flow, flow, page: location\.pathname, \.\.\.visit\(\),/);
});
