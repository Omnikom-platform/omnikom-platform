// browse-collector.test.mjs -- BROWSE-LIKE-A-PERSON B2: the collector reads reach an engine like a person. A typed or reached read opens the
// browser's own start page (chrome://newtab/), never an engine link; an engine host is refused as an entry url; googleTyped reaches Google through
// reachEngine; the bing-serp and localpack jobs hand the reader an engine to reach and a plain phrase to type. Fakes only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryUrl } from '../src/read.mjs';
import { browserJob } from '../src/sources.mjs';
import { typeIntoPage } from '../src/read.mjs';
import { EXPR_BOX as G_BOX, EXPR_RESULTS as G_RES, EXPR_NEXT as G_NEXT, EXPR_HTML as G_HTML } from '../../scripts/lib-google-typed.mjs';
import { START_PAGE, EXPR_LOC, EXPR_BOX, EXPR_BOXVALUE, EXPR_RESULTS, exprReveal } from '../../scripts/lib-reach-engine.mjs';
const noJitter = async () => {};   // browserJob's real 6-14 s desync wait is injected away (seams.jitter)

const seamFor = (calls) => async (args) => { calls.push(args); return { result: 'PASS', status: 200, names: ['A'], serp: { organic: [] } }; };
const fast = { rand: () => 0.5, sleep: async () => {}, settleMs: 0 };

test('B1 entryUrl: a typed or reached read starts on the start page; an engine host is refused; a plain site passes', () => {
  assert.equal(entryUrl({ url: 'https://www.google.com/?hl=en', typed: { query: 'x' } }), START_PAGE);
  assert.equal(entryUrl({ url: 'https://www.bing.com/search?q=x', reach: { engine: 'bing', query: 'x' } }), START_PAGE);
  assert.throws(() => entryUrl({ url: 'https://www.bing.com/search?q=x', strict: true }), /engine host/);
  assert.throws(() => entryUrl({ url: 'https://maps.google.com/x', strict: true }), /engine host/);
  assert.equal(entryUrl({ url: 'https://example.org/', strict: true }), 'https://example.org/');
});

// a fake browser: start page box -> results page (default host bing) with the engine's result -> the engine page with its own box
function fakeBrowser(engineHost) {
  const log = []; const st = { mode: 'blank', host: '', typed: '', focus: false, startPhrase: null, query: null, path: '/' };
  const items = [{ i: 0, host: engineHost, path: '/', ad: false, form: false }];
  return { log, st, async send(m, p = {}) {
    if (m === 'Page.navigate') { log.push({ nav: p.url }); st.mode = /^chrome:/.test(p.url) ? 'start' : 'engine'; st.host = st.mode === 'start' ? 'newtab' : new URL(p.url).host; return {}; }
    if (m === 'Input.dispatchKeyEvent') {
      if ((p.type === 'keyDown') && p.key !== 'Enter' && p.text && st.focus) st.typed += p.text;
      if (p.type === 'keyDown' && p.key === 'Enter' && st.focus) { if (st.mode === 'start') { st.startPhrase = st.typed; st.mode = 'results'; st.host = 'www.bing.com'; } else { st.query = st.typed; st.path = '/search'; } }
      return {}; }
    if (m === 'Input.dispatchMouseEvent') { if (p.type === 'mousePressed') { if (p.y === 80) { st.focus = true; } else if (st.mode === 'results') { st.mode = 'engine'; st.host = engineHost; st.typed = ''; st.focus = false; } } return {}; }
    if (m === 'Runtime.evaluate') {
      const e = String(p.expression || '');
      if (e === EXPR_LOC) return { result: { value: { href: st.mode === 'blank' ? 'about:blank' : 'https://' + st.host + st.path, host: st.host } } };
      if (e === EXPR_BOX || e === G_BOX) return { result: { value: st.mode === 'blank' ? null : { x: 400, y: 80 } } };
      if (e === EXPR_BOXVALUE) return { result: { value: st.typed } };
      if (e === EXPR_RESULTS) return { result: { value: st.mode === 'results' ? items.map((x) => ({ ...x })) : [] } };
      if (e === G_RES) return { result: { value: { path: st.path, value: st.typed } } };
      if (e === G_NEXT) return { result: { value: null } };
      if (e === G_HTML) return { result: { value: '<html></html>' } };
      if (e.startsWith('(function(){var a=document.querySelectorAll("a[href]")[')) return { result: { value: { x: 100, y: 200 } } };
    }
    return {}; } };
}

test('B2 typeIntoPage reaches Google through the start page (the name typed in its box), then types the query; no engine link is navigated', async () => {
  const f = fakeBrowser('www.google.com');
  const page = { context: () => ({ newCDPSession: async () => ({ send: (m, p) => f.send(m, p), detach: async () => {} }) }) };
  const r = await typeIntoPage(page, { query: 'emergency plumber' }, { ...fast });
  const navs = f.log.filter((x) => x.nav !== undefined).map((x) => x.nav);
  assert.deepEqual(navs, [START_PAGE]);
  assert.equal(f.st.startPhrase, 'google');
  assert.equal(f.st.query, 'emergency plumber');
  assert.equal(r.matched, true);
});

test('B3 browserJob bing-serp: the reader gets the engine to reach and the phrase, not a bing URL', async () => {
  const calls = [];
  await browserJob({ type: 'bing-serp', s: { query: 'emergency plumber Austin', city: 'Austin', state: 'TX' }, egress: 'us' }, true, { readPage: seamFor(calls), jitter: noJitter }).catch(() => {});
  assert.equal(calls.length, 1);
  assert.doesNotMatch(String(calls[0].url), /bing\.com/);
  assert.deepEqual(calls[0].reach, { engine: 'bing', query: 'emergency plumber Austin, TX', fit: { phrase: 'emergency plumber Austin', city: 'Austin', state: 'TX' } });   // COLLECT-FIT PIN: the state is typed with the phrase
});

test('B4 browserJob localpack: the reader gets Maps to reach and the phrase typed in its own box, not a maps URL', async () => {
  const calls = [];
  await browserJob({ type: 'localpack', s: { query: 'plumber Austin', city: 'Austin', lat: 30.2, lng: -97.7 }, egress: 'us' }, true, { readPage: seamFor(calls), jitter: noJitter }).catch(() => {});
  assert.equal(calls.length, 1);
  assert.doesNotMatch(String(calls[0].url), /google\.com/);
  assert.deepEqual(calls[0].reach, { engine: 'maps', query: 'plumber Austin' });
});
test('S1 entryUrl refuses an engine address by default; S2 no allow option passes any engine link', () => {
  assert.throws(() => entryUrl({ url: 'https://www.bing.com/search?q=x' }), /engine host refused/);
  assert.throws(() => entryUrl({ url: 'https://www.google.com/search?q=x', allow: true }), /engine host refused/);   // allow is gone: no pass
  const ex = 'https://www.google.com/search?tbm=map&authuser=0&hl=en&gl=us&q=x&pb=y';
  assert.throws(() => entryUrl({ url: ex }), /engine host refused/);
  assert.throws(() => entryUrl({ url: ex, allow: true }), /engine host refused/);
  assert.equal(entryUrl({ url: 'https://example.org/' }), 'https://example.org/');
  assert.equal(entryUrl({ url: null, reach: { engine: 'bing', query: 'x' } }), START_PAGE);
});
test('F1 strict refuses a built link on every search and AI engine, Google with any ending included', () => {
  for (const u of ['https://duckduckgo.com/?q=plumber+austin', 'https://chatgpt.com/?q=plumber+austin', 'https://copilot.microsoft.com/?q=plumber+austin', 'https://www.google.co.uk/search?q=plumber+austin', 'https://www.google.com.eg/maps', 'https://gemini.google.com/app', 'HTTPS://WWW.BING.COM./search'])
    assert.throws(() => entryUrl({ url: u }), /engine host refused/, 'loaded as an entry url: ' + u);
  assert.equal(entryUrl({ url: 'https://googleplex.example/' }), 'https://googleplex.example/');
});
test('F2 allow passes no Google web search link that only holds the text tbm=map', () => {
  assert.throws(() => entryUrl({ url: 'https://www.google.com/search?q=plumber+austin&src=tbm=map', allow: true }), /engine host refused/);
});

test('B2b typeIntoPage hands its sleep seam to the engine reach: every wait of the reach goes through it, none is real', async () => {
  const f = fakeBrowser('www.google.com');
  const page = { context: () => ({ newCDPSession: async () => ({ send: (m, p) => f.send(m, p), detach: async () => {} }) }) };
  const waits = [];
  const t0 = Date.now();
  await typeIntoPage(page, { query: 'emergency plumber' }, { ...fast, sleep: async (ms) => { waits.push(ms); } });
  assert.ok(waits.length > 10, 'the reach and the typing waited through the seam: ' + waits.length);
  assert.ok(Date.now() - t0 < 3000, 'no real wait: ' + (Date.now() - t0) + ' ms');
});
