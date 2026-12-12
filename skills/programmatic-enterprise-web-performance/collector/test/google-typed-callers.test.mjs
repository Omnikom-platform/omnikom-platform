// google-typed-callers.test.mjs -- GOOGLE-TYPED-SEARCH: the headless Google reads (serp job, site: index job, Google reputation) hand the headless reader the google.com
// home page plus the query to TYPE; none of them builds a /search URL. typeIntoPage drives a fake patchright page. No browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/google-typed-callers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserJob, serpViaUsBrowser } from '../src/sources.mjs';
import { reputation } from '../src/sources-extra.mjs';
import { typeIntoPage } from '../src/read.mjs';
import { EXPR_BOX, EXPR_RESULTS, EXPR_NEXT, EXPR_HTML } from '../../scripts/lib-google-typed.mjs';

const noSearch = (url) => assert.ok(!/\/search/.test(url), 'a /search URL was handed to the reader: ' + url);
const seamFor = (calls) => async (args) => { calls.push(args); return { result: 'PASS', status: 200, serp: { organic: [{ url: 'https://a.com', title: 'A' }], resultStats: 'About 1 result' }, names: ['A'], extracted: { rating: 4.5, reviewCount: 10 } }; };

test('C1 browserJob index: site:<domain> is typed on the home page, no /search URL', async () => {
  const calls = [];
  await browserJob({ type: 'index', domain: 'example.com', egress: 'us' }, true, { readPage: seamFor(calls) }).catch(() => {});
  assert.equal(calls.length, 1);
  noSearch(calls[0].url);
  assert.equal(new URL(calls[0].url).pathname, '/');
  assert.equal(calls[0].typed.query, 'site:example.com');
});

test('C2 browserJob serp (headless fallback): the query is typed, no /search URL', async () => {
  const calls = [];
  const read = async () => ({ error: 'no reader result' });   // the US reader gave nothing: the headless path runs
  await browserJob({ type: 'serp', s: { query: 'emergency plumber', canonical: 'Austin,Texas,United States', city: 'Austin' }, city: 'Austin', egress: 'us' }, true, { read, readPage: seamFor(calls) }).catch(() => {});
  assert.ok(calls.length >= 1);
  for (const c of calls) { noSearch(c.url); assert.equal(c.typed.query, 'emergency plumber'); }
});

test('C3 reputation google: the query plus " reviews" is typed; other sites are not typed', async () => {
  const calls = [];
  const read = async (a) => { calls.push(a); return { extracted: { rating: 4.5, reviewCount: 10 } }; };
  await reputation('Acme', 'google', 'Acme Plumbing Denver', { read });
  noSearch(calls[0].url);
  assert.equal(calls[0].typed.query, 'Acme Plumbing Denver reviews');
  await reputation('Acme', 'yelp', 'Acme Plumbing Denver', { read });
  assert.equal(calls[1].typed, null);
});

test('C4 typeIntoPage types through the page\'s own CDP session and never navigates', async () => {
  const log = []; let atPath = '/'; let chars = '';
  const cdp = { async send(m, p = {}) {
    log.push(m);
    if (m === 'Input.dispatchKeyEvent') { if ((p.type === 'char' || p.type === 'keyDown') && p.key !== 'Enter' && p.text) chars += p.text; if (p.key === 'Enter' && p.type === 'keyDown') atPath = '/search'; }
    if (m === 'Runtime.evaluate') {
      const e = p.expression;
      if (e === EXPR_BOX) return { result: { value: { x: 1, y: 1 } } };
      if (e === EXPR_RESULTS) return { result: { value: { path: atPath, value: chars } } };
      if (e === EXPR_NEXT) return { result: { value: null } };
      if (e === EXPR_HTML) return { result: { value: '<html></html>' } };
    }
    return {};
  }, async detach() {} };
  const page = { context: () => ({ newCDPSession: async () => cdp }) };
  const t = await typeIntoPage(page, { query: "Joe's \"near me\"" }, { sleep: async () => {}, rand: () => 0.5, reach: false });   // reach: false = the tab already shows Google (the reach is tested in browse-collector.test.mjs)
  assert.equal(chars, "Joe's \"near me\"");
  assert.equal(t.matched, true);
  assert.ok(!log.includes('Page.navigate') && !log.includes('Input.insertText'));
});

test('C5 serpViaUsBrowser asks the US reader for 2 pages (the num=20 it replaced; HEAD 2026-12-12 02:58)', async () => {
  const seen = [];
  await serpViaUsBrowser({ s: { query: 'emergency plumber Austin TX', city: 'Austin' }, egress: 'us' }, async (o) => { seen.push(o); return { robot: false, rows: [] }; });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].pages, 2);
});
