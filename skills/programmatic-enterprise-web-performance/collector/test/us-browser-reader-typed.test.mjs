// us-browser-reader-typed.test.mjs -- GOOGLE-TYPED-SEARCH: read() and spike() of the US reader type the query into google.com; no navigate to a built /search URL.
// No browser, no network: a fake raw-CDP page behind the reader's withEdge seam. Run: node --test --test-timeout=60000 test/us-browser-reader-typed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, spike } from '../src/us-browser-reader.mjs';
import { EXPR_BOX, EXPR_RESULTS, EXPR_NEXT, EXPR_HTML } from '../../scripts/lib-google-typed.mjs';
import { START_PAGE, EXPR_LOC, EXPR_BOX as R_BOX, EXPR_BOXVALUE, EXPR_RESULTS as R_RESULTS } from '../../scripts/lib-reach-engine.mjs';

process.env.PEWP_NO_REAL_EDGE = '1';   // the default Edge launcher throws in this file: a call that misses the seam fails its case, never opens Edge (HEAD 2026-12-12 02:58)
const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const SERP = fs.readFileSync(path.join(fx, 'google-serp-us.html'), 'utf8');

// the reach phase of a fake page (PROFILE-WARM J4): the start page, its box, the results list with the engine's own host, the click on that result; then the wrapped page takes over as google.com
function withReach(inner) {
  const st = { phase: 'blank', typed: '' };
  return { calls: inner.calls, async send(method, p = {}) {
    if (method === 'Page.navigate') { inner.calls.navigate.push(p.url); st.phase = 'start'; return {}; }
    if (method === 'Runtime.evaluate') {
      const e = String(p.expression || '');
      if (e === EXPR_LOC) return { result: { value: st.phase === 'blank' ? { href: 'about:blank', host: '' } : { href: st.phase === 'start' ? START_PAGE : st.phase === 'results' ? 'https://www.bing.com/search' : 'https://www.google.com/', host: st.phase === 'start' ? 'newtab' : st.phase === 'results' ? 'www.bing.com' : 'www.google.com' } } };
      if (e.startsWith('(function(){var a=document.querySelectorAll("a[href]")[')) return { result: { value: { x: 1, y: 1 } } };
      if (st.phase !== 'engine') {
        if (e === R_BOX) return { result: { value: st.phase === 'blank' ? null : { x: 1, y: 1 } } };
        if (e === EXPR_BOXVALUE) return { result: { value: st.typed } };
        if (e === R_RESULTS) return { result: { value: st.phase === 'results' ? [{ i: 0, host: 'www.google.com', path: '/', ad: false, form: false }] : [] } };
      }
    }
    if (st.phase !== 'engine') {
      if (method === 'Input.dispatchKeyEvent') { if (p.type === 'keyDown' && p.key !== 'Enter' && p.text) st.typed += p.text; if (p.type === 'keyDown' && p.key === 'Enter' && st.phase === 'start') st.phase = 'results'; return {}; }
      if (method === 'Input.dispatchMouseEvent') { if (p.type === 'mousePressed' && st.phase === 'results') st.phase = 'engine'; return {}; }
      return {};
    }
    return inner.send(method, p);
  } };
}
function fakeConn({ boxOverride = null } = {}) {
  const calls = { navigate: [], insert: 0, chars: '', clicks: 0, enterLast: false, last: null };
  let atPath = '/';
  return withReach({
    calls,
    async send(method, p = {}) {
      if (method === 'Page.navigate') { calls.navigate.push(p.url); atPath = /\/search/.test(p.url) ? '/search' : '/'; return {}; }
      if (method === 'Input.insertText') { calls.insert++; return {}; }
      if (method === 'Input.dispatchMouseEvent') { if (p.type === 'mousePressed') calls.clicks++; return {}; }
      if (method === 'Input.dispatchKeyEvent') { if ((p.type === 'char' || p.type === 'keyDown') && p.key !== 'Enter' && p.text) calls.chars += p.text; if (p.type === 'keyDown' && p.key === 'Enter') atPath = '/search'; calls.last = p.key; return {}; }
      if (method === 'Runtime.evaluate') {
        const e = String(p.expression || '');
        if (e === EXPR_BOX) return { result: { value: { x: 10, y: 10 } } };
        if (e === EXPR_RESULTS) return { result: { value: { path: atPath, value: atPath === '/search' ? (boxOverride ?? calls.chars) : '' } } };
        if (e === EXPR_NEXT) return { result: { value: null } };
        if (e === EXPR_HTML) return { result: { value: atPath === '/search' ? SERP : '<html>home</html>' } };
        return { result: { value: null } };
      }
      return {};
    },
  });
}
const seam = (conn) => async (_o, work) => work(conn, { runId: 'r1', port: 1, pid: 7 });
const fast = { sleep: async () => {}, rand: () => 0.5, settleMs: 0 };

test('T1 read() serp types the query: only the start page is navigated, Google is reached by its name, rows come back', async () => {
  const conn = fakeConn();
  const r = await read({ which: 'serp', query: '"emergency plumber" Denver CO', withEdge: seam(conn), typed: fast });
  assert.deepEqual(conn.calls.navigate, [START_PAGE]);
  assert.ok(!conn.calls.navigate.some((u) => /\/search/.test(u)), 'no /search URL is navigated');
  assert.equal(conn.calls.chars, '"emergency plumber" Denver CO');
  assert.equal(conn.calls.insert, 0);
  assert.equal(conn.calls.last, 'Enter');
  assert.ok(r.rows.length >= 5, 'rows: ' + r.rows.length);
  assert.ok(!r.error);
});

test('T2 read() serp: a results box holding another query fails the read, error=query-mismatch, no rows', async () => {
  const conn = fakeConn({ boxOverride: 'something else' });
  const r = await read({ which: 'serp', query: 'roof repair "near me"', withEdge: seam(conn), typed: fast });
  assert.equal(r.error, 'query-mismatch');
  assert.deepEqual(r.rows, []);
});

test('T3 spike() serp types the query too: the only navigate is the start page', async () => {
  const conn = fakeConn();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spike-typed-'));
  const out = await spike({ serpQuery: "Joe's Pizza Austin", dumpDir: dir, withEdge: seam(conn), typed: fast });
  assert.deepEqual(conn.calls.navigate, [START_PAGE]);
  assert.equal(conn.calls.chars, "Joe's Pizza Austin");
  assert.ok(out.serp && out.serp.bytes > 0 && !/\/search/.test(out.serp.url));
});

test('T4 a read or spike with no seam reaches the default Edge launcher, which throws in tests: no Edge opens', async () => {
  // socksPort 1 is no exit of the registry: even with the guard broken this case stops at the exit gate, before any network or Edge
  // PROFILE-WARM: the default launcher takes a warm profile first, so this test gives it one (an invented profile.json state warm in a temp root); no warm profile at all is ProfileNotWarm
  const prevLocal = process.env.LOCALAPPDATA, prevNo = process.env.PEWP_NO_REAL_EDGE, base = fs.mkdtempSync(path.join(os.tmpdir(), 'noseam-'));
  process.env.LOCALAPPDATA = base; process.env.PEWP_NO_REAL_EDGE = '1';
  // ROTATE: the pool keeps the 120 s gap per EXIT and leases over the exits, so read() takes a profile of one exit and spike() one of another: two exits with a warm profile each
  // (one exit would make spike wait out the gap of the exit read() just used; lib-warm-pool leaseFrom exitFreeAt)
  for (const exit of ['us', 'us2']) for (const side of ['a', 'b']) { fs.mkdirSync(path.join(base, 'omnikom-chrome-' + exit + '-' + side), { recursive: true }); fs.writeFileSync(path.join(base, 'omnikom-chrome-' + exit + '-' + side, 'profile.json'), JSON.stringify({ state: 'warm', exit })); }
  try {
    await assert.rejects(read({ which: 'serp', query: 'x', socksPort: 1, typed: fast }), /no seam/);
    await assert.rejects(spike({ serpQuery: 'x', socksPort: 1, dumpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'spike-noseam-')), typed: fast }), /no seam/);
  } finally { if (prevLocal === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = prevLocal; if (prevNo === undefined) delete process.env.PEWP_NO_REAL_EDGE; else process.env.PEWP_NO_REAL_EDGE = prevNo; fs.rmSync(base, { recursive: true, force: true, maxRetries: 0 }); }
});

const serpPage = (k) => '<html><body>' + Array.from({ length: 10 }, (_, i) => '<div class="g"><a href="https://p' + k + '-' + i + '.example/"><h3>Result ' + k + '-' + i + '</h3></a><cite>https://p' + k + '-' + i + '.example</cite></div>').join('') + '</body></html>';
test('T5 read() pages 2: a two-page results set gives 20 rows with one #pnnext click and no navigate after the start page', async () => {
  const calls = { navigate: [], next: 0 }; let atPath = '/', page = 0, chars = '';
  const conn = withReach({ calls, async send(m, p = {}) {
    if (m === 'Page.navigate') { calls.navigate.push(p.url); return {}; }
    if (m === 'Input.dispatchKeyEvent') { if ((p.type === 'char' || p.type === 'keyDown') && p.key !== 'Enter' && p.text) chars += p.text; if (p.type === 'keyDown' && p.key === 'Enter') { atPath = '/search'; page = 1; } return {}; }
    if (m === 'Input.dispatchMouseEvent') { if (p.type === 'mousePressed' && page === 1 && p.x === 50) { page = 2; calls.next++; } return {}; }
    if (m === 'Runtime.evaluate') {
      const e = String(p.expression || '');
      if (e === EXPR_BOX) return { result: { value: { x: 10, y: 10 } } };
      if (e === EXPR_RESULTS) return { result: { value: { path: atPath, value: page ? chars : '' } } };
      if (e === EXPR_NEXT) return { result: { value: page === 1 ? { x: 50, y: 50 } : null } };
      if (e === EXPR_HTML) return { result: { value: page ? serpPage(page) : '<html>home</html>' } };
    }
    return {};
  } });
  const r = await read({ which: 'serp', query: 'water heater repair', pages: 2, withEdge: seam(conn), typed: fast });
  assert.equal(calls.next, 1, 'one #pnnext click');
  assert.deepEqual(calls.navigate.map((u) => new URL(u).pathname), ['/']);
  assert.equal(r.rows.length, 20, 'rows: ' + r.rows.length);
});
