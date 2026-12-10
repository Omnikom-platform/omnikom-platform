// test-us-reader-recover.mjs -- the US real-Edge reader recovers a wall the ONE sanctioned way (CLAUDE.md rule 4, owner 2026-12-02):
// a 429 gets the hard refresh, then the tab restarts, then BLOCKED (no 24 h stop, no cooldown); a robot checkbox is ticked and bypassed.
// No browser, no network, no patchright: the reader's wallIoFor + readWithRecovery are driven by a FAKE raw-CDP conn and a fake load/parse,
// so the shared ladder (recoverWall in lib-wall-io.mjs) is exercised exactly as it runs behind real Edge. node:test; run with plain 'node'.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// the recovery naps (page settle) are real in production; collapse the long ones here so the wiring test runs in ~1s not ~37s
const _setTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => _setTimeout(fn, ms > 50 ? 0 : ms, ...a);
import { wallIoFor, readWithRecovery } from '../collector/src/us-browser-reader.mjs';

// a stateful fake of cdpConn(): send(method, params) simulates one page. look/box/status/text are read; reload/click/navigate mutate state.
function fakeConn(state) {
  const calls = { reload: 0, reloadIgnoreCache: 0, click: 0, navigate: 0, evals: 0 };
  const challenge = () => /just a moment|checking your browser|verify you are (a )?human|are you a robot|attention required|unusual traffic|not a robot|\/sorry\//i.test(state.text || '');
  return {
    calls, state,
    async send(method, params = {}) {
      if (method === 'Runtime.evaluate') {
        calls.evals++;
        const e = String(params.expression || '');
        if (e.includes('document.body ? document.body.innerText')) return { result: { value: state.text } };
        if (e.includes('api2/bframe') || e.includes('hcaptcha')) return { result: { value: !!state.image } };
        if (e.includes('getBoundingClientRect')) return { result: { value: state.box || null } };
        if (e.includes('responseStatus')) return { result: { value: state.status || 0 } };
        return { result: { value: null } };
      }
      if (method === 'Page.reload') { calls.reload++; if (params.ignoreCache) calls.reloadIgnoreCache++; if (state.onReload) state.onReload(); return {}; }
      if (method === 'Input.dispatchMouseEvent') { if (params.type === 'mousePressed') { calls.click++; if (state.onClick) state.onClick(); } return {}; }
      if (method === 'Page.navigate') { calls.navigate++; if (state.onNavigate) state.onNavigate(); return {}; }
      return {};
    },
  };
}
const challengeRe = /just a moment|checking your browser|verify you are (a )?human|are you a robot|attention required|unusual traffic|not a robot|\/sorry\//i;
// FAITHFUL to the real reader: the parser sees only the page TEXT (parseSerpHtml is text-only); the HTTP 429/403/503
// status is NOT visible to parse -- readWithRecovery reads it over CDP (io.status) and must enter the ladder on it too.
const driver = (conn) => ({
  load: async () => ({ text: conn.state.text || '' }),
  parse: (r) => (challengeRe.test(r.text || '') ? { robot: true, rows: [] } : { robot: false, rows: [{ url: 'https://a.com', title: 'A' }] }),
});

test('429 -> hard reload -> tab restart -> BLOCKED (no stop, no cooldown)', async () => {
  const conn = fakeConn({ status: 429, text: 'Error 429 (Too Many Requests)', image: false, box: null }); // throttle never clears
  const res = await readWithRecovery(conn, 'https://www.google.com/search?q=x', driver(conn));
  assert.equal(res.blocked, true, 'a 429 the ladder cannot clear is BLOCKED for this run');
  assert.equal(res.recovered.cleared, false);
  assert.equal(res.recovered.wall, 'throttled', 'a surviving 429/403/503 is recorded throttled, never a 24h stop');
  assert.equal(res.recovered.reloads, 6, '3 hard reloads per tab, over the first tab and the restarted tab');
  assert.equal(res.recovered.restarts, 1, 'the tab restarts once when the hard refresh does not clear it');
  assert.equal(conn.calls.reloadIgnoreCache, 6, 'every reload is a cache-bypass hard refresh');
  assert.equal(conn.calls.navigate, 1, 'the restart reopens the url');
  assert.equal(conn.calls.click, 0, 'a 429 has no checkbox to tick');
});

test('503 with no robot text -> status wall enters the ladder -> BLOCKED (the parser cannot see the status)', async () => {
  const conn = fakeConn({ status: 503, text: '', image: false, box: null }); // a bare 503 page: no robot text at all
  const res = await readWithRecovery(conn, 'https://www.google.com/search?q=x', driver(conn));
  assert.equal(res.blocked, true, 'a 503 the ladder cannot clear is BLOCKED for this run');
  assert.equal(res.recovered.wall, 'throttled', 'a surviving 503 is recorded throttled, never a 24h stop');
  assert.ok(res.recovered.reloads >= 3, 'a 503 with no checkbox is hard-reloaded, not ignored');
  assert.equal(conn.calls.click, 0, 'a 503 has no checkbox to tick');
});

test('robot checkbox -> ticked and bypassed -> cleared, rows read', async () => {
  const state = { status: 200, text: 'Verify you are human before you continue', image: false, box: { x: 10, y: 20, w: 50, h: 50 } };
  state.onClick = () => { state.text = 'results for real estate agent omaha'; state.box = null; }; // ticking the box clears the wall
  const conn = fakeConn(state);
  const res = await readWithRecovery(conn, 'https://www.google.com/search?q=x', driver(conn));
  assert.equal(res.blocked, false, 'a ticked checkbox clears the wall: not blocked');
  assert.equal(res.recovered.cleared, true);
  assert.equal(res.recovered.clicks, 1, 'the checkbox is ticked once');
  assert.equal(res.recovered.reloads, 0, 'a checkbox is ticked before any reload');
  assert.equal(conn.calls.click, 1, 'exactly one trusted click on the checkbox');
  assert.ok(res.rows.length > 0, 'the re-read after the tick returns rows');
});

test('wallIoFor wires the CDP primitives (reload=ignoreCache, status from navigation, restart=navigate)', async () => {
  const conn = fakeConn({ status: 503, text: '', image: false, box: null });
  const io = wallIoFor(conn, 'https://x/');
  assert.equal(await io.status(), 503, 'status is read from the navigation responseStatus');
  await io.reload(); assert.equal(conn.calls.reloadIgnoreCache, 1);
  await io.clickXY(5, 5); assert.equal(conn.calls.click, 1);
  await io.restart(); assert.equal(conn.calls.navigate, 1);
});
test('a wall that held carries its kind and the first 160 characters of its page text; a cleared read carries neither', async () => {
  const sorry = fakeConn({ status: 200, text: 'Our systems have detected unusual traffic from your computer network.\n' + 'y'.repeat(300), image: false, box: null });
  const res = await readWithRecovery(sorry, 'https://www.google.com/search?q=x', driver(sorry));
  assert.equal(res.blocked, true);
  assert.equal(res.wallKind, 'sorry');
  assert.equal(res.wallText, ('Our systems have detected unusual traffic from your computer network. ' + 'y'.repeat(300)).slice(0, 160));
  const grid = fakeConn({ status: 200, text: 'Verify you are human', image: true, box: null });
  assert.equal((await readWithRecovery(grid, 'https://www.google.com/search?q=x', driver(grid))).wallKind, 'image-grid');
  const throttled = fakeConn({ status: 429, text: 'Error 429', image: false, box: null });
  assert.equal((await readWithRecovery(throttled, 'https://www.google.com/search?q=x', driver(throttled))).wallKind, 'status');
  const state = { status: 200, text: 'Verify you are human', image: false, box: { x: 1, y: 1, w: 50, h: 50 } };
  state.onClick = () => { state.text = 'results'; state.box = null; };
  const ok = await readWithRecovery(fakeConn(state), 'https://www.google.com/search?q=x', driver(fakeConn(state)));
  assert.equal(ok.wallKind, undefined);
});
