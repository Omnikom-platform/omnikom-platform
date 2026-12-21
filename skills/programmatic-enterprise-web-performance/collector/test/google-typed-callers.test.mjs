// google-typed-callers.test.mjs -- GOOGLE-TYPED-SEARCH: the headless Google reads (serp job, site: index job, Google reputation) hand the headless reader the google.com
// home page plus the query to TYPE; none of them builds a /search URL. typeIntoPage drives a fake patchright page. No browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/google-typed-callers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserJob, serpViaUsBrowser } from '../src/sources.mjs';
import { reputation, reputationFromText } from '../src/sources-extra.mjs';
import { typeIntoPage } from '../src/read.mjs';
import { EXPR_BOX, EXPR_RESULTS, EXPR_NEXT, EXPR_HTML } from '../../scripts/lib-google-typed.mjs';
const noJitter = async () => {};   // browserJob's real 6-14 s desync wait is injected away (seams.jitter)

const noSearch = (url) => assert.ok(!/\/search/.test(url), 'a /search URL was handed to the reader: ' + url);
const seamFor = (calls) => async (args) => { calls.push(args); return { result: 'PASS', status: 200, serp: { organic: [{ url: 'https://a.com', title: 'A' }], resultStats: 'About 1 result' }, names: ['A'], extracted: { rating: 4.5, reviewCount: 10 } }; };

test('C1 browserJob index: the business name is typed through the warm US reader, no /search URL, no headless read', async () => {
  const seen = [], calls = [];
  const read = async (o) => { seen.push(o); return { robot: false, rows: [{ url: 'https://a.com', title: 'A' }], footer: 'About 1 result' }; };
  const out = await browserJob({ type: 'index', domain: 'example.com', name: 'Example Plumbing', egress: 'us' }, true, { read, readPage: seamFor(calls), jitter: noJitter }).catch(() => null);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].query, 'Example Plumbing');   // the business name is typed, never site: (HEAD 13:56)
  assert.equal(out.note, 'indexed count not measured');
  assert.ok(!('url' in seen[0]) || !/\/search/.test(seen[0].url));
  assert.equal(calls.length, 0, 'the headless reader was reached for a Google read');
  assert.ok(out && out.type === 'index');
});

test('C2 browserJob serp: the headless fallback is gone; a read the US reader could not make is an ERROR row and the headless reader is never reached', async () => {
  const calls = [];
  const read = async () => ({ error: 'no reader result' });
  const out = await browserJob({ type: 'serp', s: { query: 'emergency plumber', canonical: 'Austin,Texas,United States', city: 'Austin' }, city: 'Austin', egress: 'us' }, true, { read, readPage: seamFor(calls), jitter: noJitter }).catch(() => null);
  assert.equal(calls.length, 0, 'the headless reader was reached for a Google read');
  assert.ok(out && out.result !== 'PASS', 'result: ' + JSON.stringify(out && out.result));
});

test('C3 reputation google: the query plus " reviews" is typed through the warm US reader; other sites are not typed and not sent there', async () => {
  const calls = [], warmCalls = [];
  const read = async (a) => { calls.push(a); return { extracted: { rating: 4.5, reviewCount: 10 } }; };
  const warmRead = async (a) => { warmCalls.push(a); return { text: 'Acme Plumbing 4.5 (10) reviews' }; };
  const g = await reputation('Acme', 'google', 'Acme Plumbing Denver', { read, warmRead, pace: async () => {} });
  assert.equal(warmCalls[0].query, 'Acme Plumbing Denver reviews');
  assert.equal(calls.length, 0, 'the headless reader was reached for Google');
  assert.ok(g && g.listed === true && g.rating === 4.5 && g.reviewCount === 10, JSON.stringify(g));
  await reputation('Acme', 'yelp', 'Acme Plumbing Denver', { read, warmRead, pace: async () => {} });
  assert.deepEqual(calls[0].reach, { engine: 'yelp', query: 'Acme Plumbing Denver' });   // reached by its name, no search link
  assert.equal(warmCalls.length, 1);
});

test('C3b reputation google: a rival rated first on the page is not the client; the rating nearest after the client\'s name is taken', async () => {
  const warmRead = async () => ({ text: 'Acme Plumbing Denver reviews All Maps Rival Plumbing 3.9 (55) reviews Sponsored Denver plumbers open now Acme Plumbing 4.5 (10) reviews Plumber in Denver' });
  const g = await reputation('client', 'google', 'Acme Plumbing Denver', { read: async () => ({}), warmRead, pace: async () => {} });
  assert.ok(g && g.listed === true && g.rating === 4.5 && g.reviewCount === 10, JSON.stringify(g));
});

test('C3c reputation google: the "4.8 (1,234) Google reviews" form reads 4.8 from 1234 reviews', async () => {
  const warmRead = async () => ({ text: 'Acme Plumbing 4.8 (1,234) Google reviews Plumber in Denver' });
  const g = await reputation('client', 'google', 'Acme Plumbing Denver', { read: async () => ({}), warmRead, pace: async () => {} });
  assert.ok(g && g.listed === true && g.rating === 4.8 && g.reviewCount === 1234, JSON.stringify(g));
});

test('C3d reputation google: a page that never names the client gives no rating (never a rival\'s figure)', async () => {
  const warmRead = async () => ({ text: 'Rival Plumbing 3.9 (55) reviews Other Pipes 4.2 (80) reviews' });
  const g = await reputation('client', 'google', 'Acme Plumbing Denver', { read: async () => ({}), warmRead, pace: async () => {} });
  assert.ok(g && g.listed === false && g.rating === undefined, JSON.stringify(g));
});

test('C3e reputationFromText: the client is named with no rating and a rival\'s rating is within 300 chars -> null, never the rival\'s figure', () => {
  const text = 'Acme Plumbing Denver reviews All Maps Rival Plumbing 3.9 (55) reviews Sponsored Denver plumbers open now';
  const ex = reputationFromText(text, 'Acme Plumbing Denver');
  assert.deepEqual(ex, { rating: null, reviewCount: null }, JSON.stringify(ex));
  assert.deepEqual(reputationFromText('Acme Plumbing 4.8 (1,234) Google reviews Rival Plumbing 3.9 (55) reviews', 'Acme Plumbing Denver'), { rating: 4.8, reviewCount: 1234 });   // the client's own rating still wins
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
