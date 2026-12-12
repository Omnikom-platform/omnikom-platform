// browse-collector-2.test.mjs -- BROWSE-LIKE-A-PERSON B2B: the collector's last engine rows. Bing Maps, Google Maps, the own-profile search and the review-site
// directories are reached like a person (start page, the engine's name typed, the query typed one key event per character in the engine's own box);
// a kept wall and an index capture record no built link and no operator; the Google suggest fetch is gone. Fakes only: no browser, no network.
// Run: node --import <netguard-import.mjs> --test --test-timeout=60000 test/browse-collector-2.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { START_PAGE, EXPR_LOC, EXPR_BOX, EXPR_BOXVALUE, EXPR_RESULTS } from '../../scripts/lib-reach-engine.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, '..', 'src');
const fast = { rand: () => 0.5, sleep: async () => {}, settleMs: 0 };
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n + '-'));

// a fake browser: start page box -> results page with the engine's result -> the engine page with its own box; records every navigate and key
function fakeBrowser(engineHost, enginePath = '/') {
  const log = []; const st = { mode: 'blank', host: '', typed: '', focus: false, startPhrase: null, query: null, path: '/', engineKeys: 0 };
  const items = [{ i: 0, host: engineHost, path: enginePath, ad: false, form: false }];
  return { log, st, async send(m, p = {}) {
    if (m === 'Page.navigate') { log.push({ nav: p.url }); st.mode = /^edge:/.test(p.url) ? 'start' : 'engine'; st.host = st.mode === 'start' ? 'newtab' : new URL(p.url).host; return {}; }
    if (m === 'Input.dispatchKeyEvent') {
      if (p.type === 'keyDown' && p.key !== 'Enter' && p.text && st.focus) { st.typed += p.text; if (st.mode === 'engine') st.engineKeys++; }
      if (p.type === 'keyDown' && p.key === 'Enter' && st.focus) { if (st.mode === 'start') { st.startPhrase = st.typed; st.mode = 'results'; st.host = 'www.bing.com'; } else { st.query = st.typed; st.path = '/search'; } }
      return {}; }
    if (m === 'Input.dispatchMouseEvent') { if (p.type === 'mousePressed') { if (p.y === 80) st.focus = true; else if (st.mode === 'results') { st.mode = 'engine'; st.host = engineHost; st.path = enginePath; st.typed = ''; st.focus = false; } } return {}; }
    if (m === 'Runtime.evaluate') {
      const e = String(p.expression || '');
      if (e === EXPR_LOC) return { result: { value: { href: st.mode === 'blank' ? 'about:blank' : 'https://' + st.host + st.path, host: st.host } } };
      if (e === EXPR_BOX) return { result: { value: st.mode === 'blank' ? null : { x: 400, y: 80 } } };
      if (e === EXPR_BOXVALUE) return { result: { value: st.typed } };
      if (e === EXPR_RESULTS) return { result: { value: st.mode === 'results' ? items.map((x) => ({ ...x })) : [] } };
      const mm = /^REVEAL (\d+)/.exec(e); if (mm) return { result: { value: { x: 100, y: 200 } } };
    }
    return {}; } };
}
const navs = (f) => f.log.filter((x) => x.nav !== undefined).map((x) => x.nav);

test('C1 bingLocal reaches Bing Maps through the start page and types the query in its own box; no goto of a built link', async () => {
  const { bingLocal } = await import('../src/bing-local.mjs');
  const f = fakeBrowser('www.bing.com', '/maps'); const gotos = [];
  const cdp = { send: (m, p) => f.send(m, p), detach: async () => {} };
  const page = { on() {}, goto: async (u) => { gotos.push(u); }, context: () => ctx, mouse: { wheel: async () => {} }, waitForTimeout: async () => {} };
  const ctx = { grantPermissions: async () => {}, setGeolocation: async () => {}, newPage: async () => page, newCDPSession: async () => cdp, cookies: async () => [], close: async () => {} };
  const r = await bingLocal('emergency plumber Austin', 30.2, -97.7, { launchFn: async () => ({ ctx }), ensureUsExit: async () => {}, reachOpts: fast }).catch((e) => ({ threw: String(e.message).slice(0, 80) }));
  assert.deepEqual(gotos, [], 'no page.goto: ' + JSON.stringify(gotos));
  assert.deepEqual(navs(f), [START_PAGE], 'only the start page is navigated: ' + JSON.stringify(f.log.slice(0, 3)) + ' ' + JSON.stringify(r).slice(0, 100));
  assert.equal(f.st.startPhrase, 'bing maps');
  assert.equal(f.st.query, 'emergency plumber Austin');
  assert.equal(f.st.engineKeys, 'emergency plumber Austin'.length, 'one key event per character in the Bing Maps box');
});

test('C2 mapsList: Google Maps is reached by name and the query is typed; no searchUrl, no built google link', async () => {
  const m = await import('../src/mapsList.mjs');
  assert.equal(m.searchUrl, undefined, 'searchUrl is gone');
  assert.equal(typeof m.searchMaps, 'function');
  const f = fakeBrowser('google.com', '/maps');
  await m.searchMaps({ send: (a, b) => f.send(a, b) }, 'plumber Austin', fast);
  assert.deepEqual(navs(f), [START_PAGE]);
  assert.equal(f.st.startPhrase, 'google maps');
  assert.equal(f.st.query, 'plumber Austin');
  assert.equal(f.st.engineKeys, 'plumber Austin'.length);
  assert.doesNotMatch(m.EXTRACT_JS, /google\.com/, 'the card extractor builds no google link');
});

const BIZ = { name: 'Kestrel Hollow Plumbing', locations: [{ city: 'Fakeville', state: 'OR' }], existing: { businessProfile: '0x808fc:0xa2b' } };
const FEED = '<html><body><div role="feed"><a class="hfpxzc" aria-label="Some Other Name" href="https://listing.example/maps/place/x/data=!1s0x808fc:0xa2b"></a><div>You\'ve reached the end of the list.</div></div></body></html>';
test('C3 captureOwnProfile: the search is a reach of Maps with the plain name typed; a given id is found in the results, never loaded as a built link', async () => {
  const { captureOwnProfile } = await import('../src/business-profile.mjs');
  const dir = tmp('bc2-prof'); fs.mkdirSync(path.join(dir, 'approved'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'approved', 'business.json'), JSON.stringify(BIZ));
  const calls = [];
  const read = async (url, opts) => { calls.push({ url, opts }); return opts.kind === 'search' ? { status: 200, url: 'https://listing.example/maps/search/x', html: FEED, tabs: {} } : { status: 200, url, html: '<html></html>', tabs: {} }; };
  const r = await captureOwnProfile(dir, { read, pace: async () => {} });
  assert.ok(calls.length >= 1, 'a read was made: ' + JSON.stringify(r).slice(0, 200));
  assert.deepEqual(calls[0].opts.reach, { engine: 'maps', query: 'Kestrel Hollow Plumbing Fakeville, OR' });
  for (const c of calls) assert.ok(!c.url || !/google\.com\/maps(\?|\/search|\/place\/\?)/.test(c.url), 'no built maps link: ' + c.url);
  assert.ok(calls.some((c) => c.opts.kind === 'place' && /listing\.example/.test(c.url)), 'the card was opened by the result page\'s own link');
});

test('C4 profile.mjs: a review site is a name to reach, not a directory URL; directoryReach gives the engine and a plain phrase', async () => {
  const p = await import('../src/profile.mjs');
  const d = p.SAMPLE.directories[0];
  assert.equal(d.url, undefined, 'no built directory url');
  assert.equal(d.engine, 'yelp');
  assert.equal(typeof p.directoryReach, 'function');
  assert.deepEqual(p.directoryReach(d, 'Fremont'), { engine: 'yelp', query: 'real estate agents Fremont' });
  assert.doesNotMatch(fs.readFileSync(path.join(SRC, 'profile.mjs'), 'utf8'), /yelp\.com\/search/);
});

test('C5 keep-pages: wall.json records the page\'s own final url, never a built search link', async () => {
  const { keepingJob } = await import('../src/keep-pages.mjs');
  const root = tmp('bc2-keep');
  const job = { type: 'serp', s: { query: 'plumber Austin' }, egress: 'us', keepIndex: 1 };
  const run = keepingJob(async () => ({ result: 'BLOCK', wall: 'robot', wallText: 'wall', url: 'https://page.example/sorry/index' }), root);
  await run(job);
  const w = fs.readdirSync(root).map((d) => path.join(root, d, 'wall.json')).find((f) => fs.existsSync(f));
  const rec = JSON.parse(fs.readFileSync(w, 'utf8'));
  assert.equal(rec.url, 'https://page.example/sorry/index');
  assert.doesNotMatch(JSON.stringify(rec), /search\?q=/);
  const run2 = keepingJob(async () => ({ result: 'BLOCK', wall: 'robot', wallText: 'w' }), tmp('bc2-keep'));
  await run2(job);
});

test('C6 index capture: the label holds no operator', async () => {
  const { writeIndexCaptures } = await import('../src/collect-to-captures.mjs');
  const dir = tmp('bc2-idx');
  writeIndexCaptures({ at: '2026-12-01T06:00:00.000Z', egress: 'us', profile: {}, data: { browser: [{ type: 'index', domain: 'kestrel.example', engine: 'google', serp: { resultStats: 'About 12 results', organic: [{ url: 'https://kestrel.example/a' }] } }] } }, dir);
  const cap = JSON.parse(fs.readFileSync(path.join(dir, 'captures', 'index', 'google.json'), 'utf8'));
  assert.doesNotMatch(cap.query, /(^|\s)[a-z]+:/i, 'label: ' + cap.query);
  assert.match(cap.query, /kestrel\.example/);
});

test('C7 stream-collect: the Google suggest fetch is removed', async () => {
  const src = fs.readFileSync(path.join(SRC, 'stream-collect.mjs'), 'utf8');
  assert.doesNotMatch(src, /autocomplete|complete\/search/);
});

test('F4 bingLocal stops (NOT_REACHED) when the Bing Maps box does not hold the typed query', async () => {
  const { bingLocal } = await import('../src/bing-local.mjs');
  const f = fakeBrowser('www.bing.com', '/maps'); let waits = 0;
  const send = async (m, p = {}) => { if (m === 'Runtime.evaluate' && p.expression === EXPR_BOXVALUE && f.st.mode === 'engine') return { result: { value: f.st.typed + ' near me' } }; return f.send(m, p); };
  const cdp = { send, detach: async () => {} };
  const page = { on() {}, goto: async () => {}, context: () => ctx, mouse: { wheel: async () => {} }, waitForTimeout: async () => { waits++; } };
  const ctx = { grantPermissions: async () => {}, setGeolocation: async () => {}, newPage: async () => page, newCDPSession: async () => cdp, cookies: async () => [], close: async () => {} };
  const r = await bingLocal('emergency plumber Austin', 30.2, -97.7, { launchFn: async () => ({ ctx }), ensureUsExit: async () => {}, reachOpts: fast });
  assert.equal(r.status, 'NOT_REACHED', 'went on after a box mismatch: ' + JSON.stringify({ status: r.status, note: r.note, waits }));
  assert.match(r.note, /query/);
  assert.equal(waits, 0, 'no wait or scroll after a box that does not hold the query');
});
