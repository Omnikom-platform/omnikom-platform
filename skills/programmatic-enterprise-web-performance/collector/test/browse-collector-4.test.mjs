// browse-collector-4.test.mjs -- PROFILE-WARM J4 (BROWSE-LIKE-A-PERSON wave 2): the rest of the collector reaches each engine like a person.
// googleTyped reaches Google through reachEngine (the start page, the word typed, the result picked by host) and navigates nowhere else;
// the Trends read, the index read, the reviews, ads, directories, Bing index and the Maps grid hand the reader an engine to reach and a plain
// phrase to type, never a built link. Fakes only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector-4.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { googleTyped, EXPR_BOX as G_BOX, EXPR_RESULTS as G_RES, EXPR_NEXT as G_NEXT, EXPR_HTML as G_HTML } from '../../scripts/lib-google-typed.mjs';
import { START_PAGE, EXPR_LOC, EXPR_BOX, EXPR_BOXVALUE, EXPR_RESULTS, exprReveal } from '../../scripts/lib-reach-engine.mjs';
import { read as usRead } from '../src/us-browser-reader.mjs';
import { browserJob } from '../src/sources.mjs';
import { trends, reputation, ads, directories, indexCoverage, mapsGrid } from '../src/sources-extra.mjs';

process.env.PEWP_NO_REAL_EDGE = '1';
const fast = { rand: () => 0.5, sleep: async () => {}, settleMs: 0 };
const noPace = async () => {};
const seam = (conn) => async (_o, work) => work(conn, { runId: 'r1', port: 1, pid: 7 });

// a fake browser: start page box -> results page with the engine's result -> the engine page with its own box
function fakeBrowser(engineHost, { html = '<html></html>' } = {}) {
  const log = []; const st = { mode: 'blank', host: '', typed: '', focus: false, startPhrase: null, query: null, path: '/' };
  const items = [{ i: 0, host: engineHost, path: '/', ad: false, form: false }];
  return { log, st, on: () => () => {}, async send(m, p = {}) {
    if (m === 'Page.navigate') { log.push({ nav: p.url }); st.mode = /^edge:/.test(p.url) ? 'start' : 'engine'; st.host = st.mode === 'start' ? 'newtab' : new URL(p.url).host; return {}; }
    if (m === 'Input.dispatchKeyEvent') {
      if (p.type === 'keyDown' && p.key !== 'Enter' && p.text && st.focus) st.typed += p.text;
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
      if (e === G_HTML) return { result: { value: html } };
      if (e.startsWith('(function(){var a=document.querySelectorAll("a[href]")[')) return { result: { value: { x: 100, y: 200 } } };
    }
    return {}; } };
}
const navsOf = (f) => f.log.filter((x) => x.nav !== undefined).map((x) => x.nav);

test('C1 googleTyped reaches Google through the start page: the word google typed there, then the query; no engine link is navigated', async () => {
  const f = fakeBrowser('www.google.com');
  const r = await googleTyped(f, 'emergency plumber', { ...fast });
  assert.deepEqual(navsOf(f), [START_PAGE]);
  assert.equal(f.st.startPhrase, 'google');
  assert.equal(f.st.query, 'emergency plumber');
  assert.equal(r.matched, true);
});

test('C2 googleTyped: a start page with no search box ends the read with noBox and no engine link', async () => {
  const f = fakeBrowser('www.google.com'); f.st.mode = 'blank';
  const send = f.send.bind(f);
  f.send = async (m, p = {}) => (m === 'Runtime.evaluate' && [EXPR_BOX, G_BOX].includes(String(p.expression)) ? { result: { value: null } } : send(m, p));
  const r = await googleTyped(f, 'x', { ...fast, resultsMs: 0 });
  assert.equal(r.matched, false); assert.equal(r.noBox, true);
  assert.ok(!navsOf(f).some((u) => /google\.com/.test(u)));
});

test('C3 read() trends reaches Google Trends by its name and types the term: only the start page is navigated', async () => {
  const f = fakeBrowser('trends.google.com');
  await usRead({ which: 'trends', query: 'water heater repair', withEdge: seam(f), typed: fast, trendsLoad: { settleMs: 0, waitNetMs: 0 } });
  assert.deepEqual(navsOf(f), [START_PAGE]);
  assert.equal(f.st.startPhrase, 'google trends');
  assert.equal(f.st.query, 'water heater repair');
});

test('C4 the index job types the business name, never site:, and reports that the indexed count is not measured', async () => {
  const calls = [];
  const read = async (o) => { calls.push(o); return { robot: false, rows: [], serp: { organic: [{ url: 'https://pine-street.example/a', title: 'Pine Street Plumbing' }], resultStats: 'About 80 results', footer: '' }, footerCity: '' }; };
  const r = await browserJob({ type: 'index', domain: 'pine-street.example', name: 'Pine Street Plumbing', egress: 'us' }, true, { read });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].query, 'Pine Street Plumbing');
  assert.doesNotMatch(String(calls[0].query), /site:/i);
  assert.equal(r.indexedCount, null);
  assert.equal(r.note, 'indexed count not measured');
  assert.ok(!r.serp || !r.serp.resultStats);
});

const readSeam = (calls, extracted = null) => async (a) => { calls.push(a); return { status: 200, extracted, result: 'PASS', names: [] }; };

test('C5 trends hands the reader the Trends engine and the term, no explore link', async () => {
  const calls = [];
  await trends('water heater repair', 'US', { read: readSeam(calls, { robot: false, regions: [{ name: 'Texas', value: 90 }] }), usRead: async () => null, pace: noPace });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, null);
  assert.deepEqual(calls[0].reach, { engine: 'trends', query: 'water heater repair' });
});

test('C6 reputation reaches each review site by its name (bbb, trustpilot, yelp), no search link', async () => {
  for (const site of ['bbb', 'trustpilot', 'yelp']) {
    const calls = [];
    await reputation('Pine Street Plumbing', site, 'Pine Street Plumbing Austin', { read: readSeam(calls, { blocked: 'x' }), pace: noPace });
    assert.equal(calls.length, 1, site);
    assert.equal(calls[0].url, null, site);
    assert.deepEqual(calls[0].reach, { engine: site, query: 'Pine Street Plumbing Austin' }, site);
  }
});

test('C7 ads reaches the Google Ads Transparency Center and the Facebook ads library by name, then types the advertiser', async () => {
  for (const [lib, engine] of [['google-transparency', 'adstransparency'], ['facebook', 'fbadslibrary']]) {
    const calls = [];
    await ads('Pine Street Plumbing', lib, 'Pine Street Plumbing', { read: readSeam(calls, { none: true }), pace: noPace });
    assert.equal(calls.length, 1, lib);
    assert.equal(calls[0].url, null, lib);
    assert.deepEqual(calls[0].reach, { engine, query: 'Pine Street Plumbing' }, lib);
  }
});

const BING = '<ol><li class="b_algo"><h2><a href="https://www.yelp.com/biz/pine-street-plumbing-austin">Pine Street Plumbing - Austin</a></h2><p>Pine Street Plumbing, Austin TX</p></li></ol>';
test('C8 directories reads Bing in the browser: Bing reached by name, the name and city typed, no curl and no search link', async () => {
  const calls = [];
  const out = await directories('Pine Street Plumbing', 'Austin, TX', ['yelp.com'], { read: readSeam(calls, BING) });
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.url === null && c.reach && c.reach.engine === 'bing'));
  assert.deepEqual(calls.map((c) => c.reach.query), ['Pine Street Plumbing Austin, TX', 'Pine Street Plumbing Austin']);
  assert.equal(out[0].status, 'listed');
});

test('C9 indexCoverage types the business name into Bing, never site:, and reports no indexed count', async () => {
  const calls = [];
  const html = '<ol><li class="b_algo"><h2><a href="https://pine-street.example/">Pine Street Plumbing</a></h2><p>x</p></li></ol>';
  const r = await indexCoverage('pine-street.example', { name: 'Pine Street Plumbing', read: readSeam(calls, html), sitemap: async () => null });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, null);
  assert.deepEqual(calls[0].reach, { engine: 'bing', query: 'Pine Street Plumbing' });
  assert.equal(r.indexedCount, null);
  assert.equal(r.note, 'indexed count not measured');
  assert.ok(!r.serp || !r.serp.resultStats || !/results/.test(r.serp.resultStats));
});

test('C10 mapsGrid hands the reader Maps and the typed phrase, not the request\'s maps link', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg4-'));
  fs.mkdirSync(path.join(dir, 'captures', 'local', 'grid'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'captures', 'local', 'grid', 'requests.json'), JSON.stringify({ requests: [{ id: 'r1', query: 'plumber Austin', city: 'Austin', point: { id: 'p1' }, mapsUrl: 'LINK-NOT-USED' }] }));
  const calls = [];
  try { await mapsGrid(dir, { egress: 'us', read: readSeam(calls, { robot: true }), pace: noPace }); }
  finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 0 }); }
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, null);
  assert.deepEqual(calls[0].reach, { engine: 'maps', query: 'plumber Austin' });
});

test('C11 the directory job reaches the directory by its engine and types the phrase, not its url (AUDIT 15:00)', async () => {
  const calls = [];
  const seamP = async (a) => { calls.push(a); return { result: 'PASS', status: 200, names: ['A'], listings: [] }; };
  await browserJob({ type: 'directory', dir: { name: 'yelp', engine: 'yelp', search: 'plumber {city}', selector: 'a' }, city: { city: 'Austin', state: 'TX' }, egress: 'us' }, true, { readPage: seamP }).catch(() => {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, null);
  assert.deepEqual(calls[0].reach, { engine: 'yelp', query: 'plumber Austin, TX' });
});

test('C12 readMaps reaches Maps by typing; an engine address with no reach is refused (AUDIT 15:08)', async () => {
  const { readMaps } = await import('../src/profile-reader.mjs');
  const calls = [];
  const read = async (a) => { calls.push(a); return { status: 200, extracted: { url: 'x', html: '<h1>x</h1>', tabs: {} } }; };
  await readMaps(null, { reach: { engine: 'maps', query: 'Pine Street Plumbing Austin' }, read });
  assert.equal(calls[0].url, null);
  assert.deepEqual(calls[0].reach, { engine: 'maps', query: 'Pine Street Plumbing Austin' });
  await assert.rejects(readMaps('https://www.google.com/maps/place/x', { read }), /engine address/);
  assert.equal(calls.length, 1);
});
