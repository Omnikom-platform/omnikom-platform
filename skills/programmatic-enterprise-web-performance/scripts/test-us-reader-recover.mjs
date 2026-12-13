// test-us-reader-recover.mjs -- the US real-Edge reader recovers a wall the ONE sanctioned way (CLAUDE.md rule 4, owner 2026-12-02):
// a 429 gets the hard refresh, then the tab restarts, then BLOCKED (no 24 h stop, no cooldown); a robot checkbox is ticked and bypassed.
// No browser, no network, no patchright: the reader's wallIoFor + readWithRecovery are driven by a FAKE raw-CDP conn and a fake load/parse,
// so the shared ladder (recoverWall in lib-wall-io.mjs) is exercised exactly as it runs behind real Edge. node:test; run with plain 'node'.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// the recovery naps (page settle) are real in production; collapse the long ones here so the wiring test runs in ~1s not ~37s
const _setTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => _setTimeout(fn, ms > 50 ? 0 : ms, ...a);
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const READER = path.join(HERE, '..', 'collector', 'src', 'us-browser-reader.mjs');
// MUTANT=<n> runs the WALL-CAPTURE cases against a patched copy of the reader (m1..m4, see MUTANTS at the end); a mutant must turn its case red
const MUT = process.env.MUTANT || '';
const mod = await import(MUT ? pathToFileURL(READER.replace(/\.mjs$/, '.' + MUT + '.mjs')).href : pathToFileURL(READER).href);
const { wallIoFor, readWithRecovery, captureWall, resetWallCaptures } = mod;

// a stateful fake of cdpConn(): send(method, params) simulates one page. look/box/status/text are read; reload/click/navigate mutate state.
function fakeConn(state) {
  const methods = [];
  const calls = { methods, reload: 0, reloadIgnoreCache: 0, click: 0, navigate: 0, evals: 0 };
  const challenge = () => /just a moment|checking your browser|verify you are (a )?human|are you a robot|attention required|unusual traffic|not a robot|\/sorry\//i.test(state.text || '');
  return {
    calls, state,
    async send(method, params = {}) {
      methods.push(method);
      if (method === 'Page.captureScreenshot') { if (state.shotThrows) throw new Error('no screenshot'); return { data: Buffer.from('PNGDATA').toString('base64') }; }
      if (method === 'Runtime.evaluate') {
        calls.evals++;
        const e = String(params.expression || '');
        if (e.includes('document.body ? document.body.innerText')) return { result: { value: state.text } };
        if (e.includes('api2/bframe') || e.includes('hcaptcha')) return { result: { value: !!state.image } };
        if (e.includes('documentElement.outerHTML')) return { result: { value: '<html><body>' + state.text + '</body></html>' } };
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

const only = (name) => (!MUT || name.startsWith(MUT + ':')) ;
const T = (name, fn) => { if (only(name)) test(name, fn); };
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
T('m6: CAPTCHA-1: the wall click is a human move then press then release (no teleport), and wallIoFor hands the page CDP to the nested-frame lookup', async () => {
  const conn = fakeConn({ status: 200, text: '', image: false, box: null }), ev = [];
  const inner = conn.send; conn.send = async (m, p = {}) => { if (m === 'Input.dispatchMouseEvent') ev.push({ t: p.type, x: p.x, y: p.y }); return inner(m, p); };
  const io = wallIoFor(conn, 'https://x/');
  await io.clickXY(321, 123);
  const kinds = ev.map((e) => e.t), iPress = kinds.indexOf('mousePressed');
  assert.ok(iPress >= 8 && kinds.slice(0, iPress).every((k) => k === 'mouseMoved'), 'at least 8 mouseMoved points come before the press, and nothing else');
  assert.deepEqual(kinds.slice(iPress), ['mousePressed', 'mouseReleased'], 'press then release');
  assert.deepEqual([ev[iPress].x, ev[iPress].y, ev[iPress + 1].x, ev[iPress + 1].y], [321, 123, 321, 123], 'press and release at the target');
  assert.deepEqual([ev[iPress - 1].x, ev[iPress - 1].y], [321, 123], 'the last move settles on the target');
  assert.equal(typeof io.send, 'function', 'wallIoFor passes the page CDP send on, for the nested-frame lookup');
});
T('m7: CAPTCHA-1 (HEAD 12-13): a read that hits no wall makes no pointer call, no frame walk and takes no extra wait', async () => {
  const conn = fakeConn({ status: 200, text: 'results for real estate agent omaha', image: false, box: { x: 10, y: 20, w: 50, h: 50 } });
  const waits = [], prev = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => { waits.push(ms); return prev(fn, ms, ...a); };
  let res;
  try { res = await readWithRecovery(conn, 'https://www.google.com/search?q=x', driver(conn)); } finally { globalThis.setTimeout = prev; }
  assert.equal(res.blocked, false, 'a results page is read as is');
  assert.equal(res.recovered, null, 'no wall: the ladder never runs');
  assert.deepEqual(conn.calls.methods.filter((m) => m === 'Input.dispatchMouseEvent' || m.startsWith('DOM.') || m === 'Page.getFrameTree' || m === 'Page.reload' || m === 'Page.navigate'), [], 'no pointer event, no frame walk, no reload, no restart on a read with no wall');
  assert.deepEqual(waits, [], 'no wait is added to a read with no wall (no pointer step, no dwell, no nap)');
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
// ---- WALL-CAPTURE: a wall that held saves its page once (png + html) into the run's own folder, never inside the repo, never a new request ----
const WALL = 'https://www.google.com/search?q=x';
const sorryState = () => ({ status: 200, text: 'Our systems have detected unusual traffic from your computer network.', image: false, box: null });
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wallcap-'));
const files = (d, ext) => (fs.existsSync(d) ? fs.readdirSync(d).filter((x) => x.endsWith(ext)) : []);
const read = (conn, extra) => readWithRecovery(conn, WALL, { ...driver(conn), ...extra });
const REPO_DIR = path.join(HERE, '..', '..', '..', 'wallcap-test-' + process.pid);   // inside the repo checkout: must never be written

T('m1: a wall that held writes one png and one html under the dumpDir and names the png; a cleared page writes nothing', async () => {
  resetWallCaptures();
  const dir = tmpDir();
  const res = await read(fakeConn(sorryState()), { dumpDir: dir, exit: 'us1' });
  assert.equal(res.blocked, true);
  assert.equal(files(dir, '.png').length, 1, 'wall held and no png written');
  assert.equal(files(dir, '.html').length, 1, 'wall held and no html written');
  assert.equal(res.wallCapture, path.join(dir, files(dir, '.png')[0]));
  assert.equal(fs.readFileSync(res.wallCapture, 'utf8'), 'PNGDATA');
  const clear = tmpDir();
  const state = { status: 200, text: 'Verify you are human', image: false, box: { x: 1, y: 1, w: 50, h: 50 } };
  state.onClick = () => { state.text = 'results'; state.box = null; };
  const ok = await read(fakeConn(state), { dumpDir: clear, exit: 'us1' });
  assert.equal(ok.blocked, false);
  assert.equal(files(clear, '.png').length + files(clear, '.html').length, 0, 'a cleared page writes nothing');
  assert.equal(ok.wallCapture, undefined);
  const none = await read(fakeConn(sorryState()), { exit: 'us1' });
  assert.equal(none.wallCapture, 'none', 'no dumpDir = capture=none');
});

T('m2: a dumpDir inside the repo checkout writes nothing and says refused-in-repo', async () => {
  resetWallCaptures();
  const res = await read(fakeConn(sorryState()), { dumpDir: REPO_DIR, exit: 'us1' });
  const wrote = fs.existsSync(REPO_DIR);
  if (wrote) fs.rmSync(REPO_DIR, { recursive: true, force: true, maxRetries: 3 });
  assert.equal(wrote, false, 'a capture was written inside the repo');
  assert.equal(res.wallCapture, 'refused-in-repo');
  assert.equal(res.blocked, true, 'a refused capture still returns the wall');
});

// HEAD 02:35: git check-ignore can answer only for a path inside this checkout, which the path check already refuses; the holes left are a
// relative path and a junction that lead into the repo: both must be refused (the junction is the real-path half of inRepo)
T('m5: a relative path or a junction into the repo is refused too, and nothing lands in the repo', async () => {
  resetWallCaptures();
  const rel = path.relative(process.cwd(), REPO_DIR);
  const a = await read(fakeConn(sorryState()), { dumpDir: rel, exit: 'us1' });
  const wroteRel = fs.existsSync(REPO_DIR);
  if (wroteRel) fs.rmSync(REPO_DIR, { recursive: true, force: true, maxRetries: 3 });
  assert.equal(wroteRel, false, 'a relative dumpDir wrote a capture inside the repo');
  assert.equal(a.wallCapture, 'refused-in-repo');
  const base = tmpDir(), link = path.join(base, 'into-repo');
  fs.symlinkSync(HERE, link, 'junction');                       // a folder outside the repo by its name, inside it by its real path
  const target = path.join(HERE, 'wallcap-junction-' + process.pid);
  try {
    const b = await read(fakeConn(sorryState()), { dumpDir: path.join(link, 'wallcap-junction-' + process.pid), exit: 'us1' });
    const wroteJ = fs.existsSync(target);
    if (wroteJ) fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
    assert.equal(wroteJ, false, 'a junction into the repo wrote a capture inside the repo');
    assert.equal(b.wallCapture, 'refused-in-repo');
  } finally {
    // remove the link itself, never what it points at: unlink takes a Linux symlink and a Windows junction; rmdir is the fallback for an
    // old Windows junction (rmdir on a Linux symlink is ENOTDIR, CI 48908759293); never rmSync recursive, which could walk into the repo
    try { fs.unlinkSync(link); } catch { fs.rmdirSync(link); }
  }
  assert.equal(fs.existsSync(link) || (() => { try { fs.lstatSync(link); return true; } catch { return false; } })(), false, 'the link was left behind');
  assert.ok(fs.existsSync(path.join(HERE, 'test-us-reader-recover.mjs')), 'the cleanup reached into the folder the link points at');
});

T('m3: at most one capture per exit and wall kind per run', async () => {
  resetWallCaptures();
  const dir = tmpDir();
  const r = [];
  for (let i = 0; i < 3; i++) r.push((await read(fakeConn(sorryState()), { dumpDir: dir, exit: 'us1' })).wallCapture);
  assert.equal(files(dir, '.png').length, 1, 'three walls on one exit and kind must write one png');
  assert.equal(files(dir, '.html').length, 1);
  assert.deepEqual(r.slice(1), ['skipped-cap', 'skipped-cap']);
  await new Promise((x) => _setTimeout(x, 5));
  await read(fakeConn(sorryState()), { dumpDir: dir, exit: 'us2' });
  assert.equal(files(dir, '.png').length, 2, 'a second exit gets its own capture');
  const throttled = fakeConn({ status: 429, text: 'Error 429', image: false, box: null });
  await new Promise((x) => _setTimeout(x, 5));
  await read(throttled, { dumpDir: dir, exit: 'us1' });
  assert.equal(files(dir, '.png').length, 3, 'a different kind on the same exit gets its own capture');
});

T('m4: the capture adds no request: only Page.captureScreenshot and Runtime.evaluate', async () => {
  resetWallCaptures();
  const conn = fakeConn(sorryState());
  const out = await captureWall(conn, { dumpDir: tmpDir(), exit: 'us1', kind: 'sorry' });
  assert.ok(out.endsWith('.png'), 'capture saved');
  const extra = conn.calls.methods.filter((m) => !['Page.captureScreenshot', 'Runtime.evaluate'].includes(m));
  assert.deepEqual(extra, [], 'the capture sent a request beyond the two reads: ' + extra.join(','));
});

T('a failed screenshot never fails the read: still blocked, line says capture=failed', async () => {
  resetWallCaptures();
  const dir = tmpDir();
  const res = await read(fakeConn({ ...sorryState(), shotThrows: true }), { dumpDir: dir, exit: 'us1' });
  assert.equal(res.blocked, true);
  assert.equal(res.wallCapture, 'failed');
  assert.equal(files(dir, '.html').length, 0, 'a failed capture leaves no half pair');
});

// the real chain: read() result -> serpViaUsBrowser -> readSerp -> browserJob record -> stage-2 job line (a stub record hid a dropped field)
T('a held wall\'s capture path reaches the stage-2 job line through the real browserJob', async () => {
  const { browserJob } = await import('../collector/src/sources.mjs');
  const { runStage2 } = await import('../collector/src/stage2.mjs');
  const walled = { robot: true, blocked: true, rows: [], recovered: { wall: 'no-checkbox' }, wallText: 'Our systems have detected unusual traffic', wallKind: 'sorry', wallCapture: '/p/wall-sorry-us1.png', edgePid: 7 };
  const lines = [];
  const job = { type: 'serp', s: { query: 'q', city: 'Austin', state: 'TX', canonical: 'Austin, TX' }, egress: 'us1', city: 'Austin' };   // a city with its state: COLLECT-PIN refuses a stateless city before any read
  const rec = await browserJob(job, true, { read: async () => walled });   // the real record (run first: this file's 0 ms timers would cut a job inside stage 2)
  await runStage2({ jobs: [job], concurrency: 1, browserJob: async () => rec, swap: async (fn) => fn(), log: (l) => lines.push(l) }).catch(() => {});
  const wall = lines.find((l) => l.startsWith('job serp'));
  assert.ok(wall && wall.includes(' capture=/p/wall-sorry-us1.png'), 'the capture path was dropped before the job line: ' + wall);
});

T('stage2 prints capture= on a wall line', async () => {
  const { runStage2 } = await import('../collector/src/stage2.mjs');
  const lines = [];
  const rec = (c) => ({ result: 'BLOCK', wall: 'sorry', wallText: 'x', wallCapture: c, status: 200 });
  const job = { type: 'serp', s: { query: 'q' }, egress: 'us1', city: 'c' };
  for (const c of ['/p/wall.png', undefined]) {
    await runStage2({ jobs: [job], concurrency: 1, browserJob: async () => rec(c), swap: async (fn) => fn(), log: (l) => lines.push(l) }).catch(() => {});
  }
  const walls = lines.filter((l) => l.startsWith('job serp'));
  assert.ok(walls[0] && walls[0].includes(' capture=/p/wall.png'), 'wall line lacks capture=<path>: ' + walls[0]);
  assert.ok(walls[1] && walls[1].includes(' capture=none'), 'wall line lacks capture=none: ' + walls[1]);
});
