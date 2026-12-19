// us-browser-reader.mjs  (OmniFrame S5 -- Google ORGANIC SERP + Trends via the US-machine real, non-headless Edge)
//
// Why this exists: the datacenter tunnel path through readPage (sources.mjs serp, sources-extra.mjs trends) returns a
// 429 / google /sorry robot wall and an IP-walled Trends. A REAL, non-headless Edge driven through the same US SOCKS
// tunnel loads Google organic results with no check (owner proof 2026-11-21). This module is the WALLED FALLBACK for
// those two sources only.
//
// How it drives the browser: it launches the ACTUAL chrome.exe (Google Chrome, signed into no account; not patchright, not the bundled chromium) headful,
// through the US tunnel, with a dedicated DevTools port (NOT 9333, the owner's debug Edge), and drives it by raw CDP
// over the DevTools WebSocket (Node >=20 global WebSocket/fetch -- zero npm deps so the parser test runs with an empty
// node_modules). It NAVIGATES and READS (document.documentElement.outerHTML + passive network bodies) and recovers a wall
// the ONE sanctioned way (CLAUDE.md rule 4): it ticks a robot checkbox and hard-refreshes, else restarts the tab. It NEVER
// solves an image-grid / no-checkbox wall, never types or clicks beyond that, never fabricates a row or
// number, never uses Claude-in-Chrome / the owner's main Edge / port 9333.
//
// It mirrors head-of-operations/tools/us-vantage-browser.ps1's safety (tunnel on 127.0.0.1:1081, loc=US gate, the
// Local-State profile seed that stops a fresh profile from testing the DELL account's blank password, the same browser
// flags). It cannot CALL that launcher because the launcher opens a port-less window that Edge's single-instance would
// fold a CDP launch into, defeating CDP; so the launch is reproduced here, in scope, with the port added.
//
// Rules that bind every use (CLAUDE.md rule 4, owner 2026-12-02): public data only, politely; a 45s gap between the SERP and Trends reads of one job (below, M373) -- the recovery ladder's own hard-refresh/restart pace is faster, bounded by its per-tab caps. A robot
// checkbox is ticked and bypassed; a 429/403/503 or a lingering wall gets the hard refresh and, if that fails, the tab restarts.
// Only a true image-grid / no-checkbox IP-reputation wall is reported robot:true -- BLOCKED for this run only, never solved.
// Nothing writes a 24 h stop. A wall that stays rests its exit inside the run only (stage2.mjs, lib-pace.mjs makeExitRest; owner 2026-12-11). The recovery is the ONE shared home: recoverWall() in
// ../../scripts/lib-wall-io.mjs (read-bing.mjs's drv.recover is the sibling wiring); never a second ladder here.

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { recoverWall } from '../../scripts/lib-wall-io.mjs';
import { humanClick } from '../../scripts/lib-human-pointer.mjs';   // CAPTCHA-1: the wall click moves like a hand before it presses
import { googleTyped } from '../../scripts/lib-google-typed.mjs';
import { START_PAGE, reachEngine, reachedConn, typeQuery } from '../../scripts/lib-reach-engine.mjs';   // every Google read types the query (CLAUDE.md rule 4, owner 2026-12-12)
import { writeKept } from './keep-pages.mjs';
import { wallKindOf, oneLine } from './stage2.mjs';   // pure helpers; stage2.mjs imports only pool.mjs

import { EngineError } from './errors.mjs';
import { seedLocalState } from './kept-profile.mjs';
import { chromeExe, signedInAccount } from '../../scripts/lib-main.mjs';   // CHROME-SWAP: the one Chrome path helper and the signed-in check
import { makeWarmPool } from '../../scripts/lib-warm-pool.mjs';   // PROFILE-WARM: two warm profiles per exit
import { NAMES as EXIT_NAMES, checkExit, exitForPort, portForExit } from './exits.mjs';   // the registry holds the ports and IPs; the gate is cached per exit
// the tree of the one pid this module's own spawn() returned (KILL RULE: never a name, a port or a process diff)
function killTreeOf(pid) {
  try { execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', timeout: 10000 }); } catch {}
}

// ---- the loc=US gate (never open a browser unless the tunnel really exits at our US machine) ----
export async function exitIsUS(socksPort = portForExit('us')) {
  const ex = exitForPort(socksPort);
  if (!ex) return { ok: false, error: 'port ' + socksPort + ' is not an exit of the registry' };
  try { const r = await checkExit(ex.name); return { ok: true, loc: r.loc, ip: r.ip, exit: ex.name }; }
  catch (e) { return { ok: false, exit: ex.name, code: e.code, error: String(e.message).slice(0, 120) }; }
}

// ---- a tiny raw-CDP client over one page target's WebSocket ----
async function httpJson(url) { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); return r.json(); }
function cdpConn(wsUrl) {
  let ws;
  let nextId = 1; const pending = new Map(); const listeners = new Set();
  const open = (url) => {
    ws = new WebSocket(url);
    const w = ws;
    w.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
      else if (m.method) for (const fn of listeners) try { fn(m); } catch {}
    };
    return new Promise((res, rej) => { w.onopen = () => res(); w.onerror = () => rej(new Error('cdp ws error')); });
  };
  const ready = open(wsUrl);
  return {
    ready,
    // the same conn on another tab (a result the click opened in a new tab is adopted this way): the old socket is closed, events and ids go on
    async retarget(url) { try { ws.close(); } catch {} await open(url); await this.send('Page.enable', {}); await this.send('Network.enable', {}); },
    send(method, params = {}) { const id = nextId++; return new Promise((res, rej) => { pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { try { ws.close(); } catch {} },
  };
}

async function waitFor(fn, ms, step = 400) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, step)); } return null; }

// ---- launch the real Edge, drive it by CDP, hand the page session to work(), always clean up ----
// deps = the test seam (a stub launcher, gate, CDP client); production passes none.
// the folder that holds the kept profiles (one place for the reader and the run's early copies)
const localRoot = (profileName = null) => (profileName ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), profileName) : (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')));
// PROFILE-WARM J3: stage 2 still calls this at the start of the run, but it copies nothing now: the old omnikom-google-<exit> folders are gone,
// every read takes a warm profile (omnikom-google-<exit>-a or -b) from the warm pool, made by the warm step.
export function prepareExitProfile(exit, root = localRoot()) {
  return null;
}
// PROFILE-WARM (OWNER 03:21 via HEAD 03:27): no Google browser read ever runs on a fresh profile. A profile is warm only when its profile.json says so.
export class ProfileNotWarm extends Error { constructor(msg) { super(msg); this.name = 'ProfileNotWarm'; } }
export const isWarmProfile = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'profile.json'), 'utf8')).state === 'warm'; } catch { return false; } };
export async function withEdge(opts, work) {
  const given = opts.profileDir || null;
  if (!given) throw new ProfileNotWarm('withEdge: no warm profile was given (profileDir): no browser opened');
  if (!opts.allowCold && !isWarmProfile(given)) throw new ProfileNotWarm('withEdge: profile ' + path.basename(given) + ' is not marked warm: no browser opened');   // only the WARM step passes allowCold
  if (process.env.PEWP_NO_REAL_EDGE === '1' && !opts.deps) throw new Error('withEdge: a test reached the real Edge launcher with no seam (PEWP_NO_REAL_EDGE=1): no Edge opened');   // tests set it (HEAD 2026-12-12 02:58)
  const { socksPort = portForExit('us'), profileName = null, deps = {}, signal: sig = null } = opts;   // sig = the stage-2 per-read timeout: it ends work() so the finally closes this Edge and its profile
  const spawnEdge = deps.spawn || spawn, openCdp = deps.cdpConn || cdpConn, killTree = deps.taskkill || killTreeOf;
  const gate = await (deps.exitIsUS || exitIsUS)(socksPort);
  if (!gate.ok) { const why = 'US exit gate failed (' + (gate.error || 'loc=' + gate.loc + ' ip=' + gate.ip) + '): no browser opened'; throw gate.code ? new EngineError(gate.code, why, { exit: gate.exit }) : new Error(why); }
  // the kept profile of this exit (PROFILE): %LOCALAPPDATA%/omnikom-google-<exit>, never deleted, one Edge at a time under a lock file
  const exitName = gate.exit || (exitForPort(socksPort) || {}).name || 'us';
  const profileDir = given, profile = 'kept';   // the pool holds the lock file of this profile for the whole read
  let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(profileDir, 'profile.json'), 'utf8')); } catch {}
  if (meta.exit && meta.exit !== exitName) throw new Error('withEdge: profile ' + path.basename(profileDir) + ' belongs to exit ' + meta.exit + ', not ' + exitName + ': no browser opened');   // never shared between exits
  if (signedInAccount(profileDir)) throw new Error('withEdge: profile ' + path.basename(profileDir) + ' is signed in to a browser account: no browser opened');   // CHROME-SWAP: an audit profile is signed into no account (HEAD 19:32 rule 2)
  seedLocalState(profileDir);   // a profile must not test the account password (fresh-profile lockouts)
  try {
  const runId = path.basename(profileDir);
  const dtapFile = path.join(profileDir, 'DevToolsActivePort');
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { fs.rmSync(dtapFile, { force: true }); } catch {}   // a port file of an earlier launch never counts
    const args = [
      '--user-data-dir=' + profileDir,
      '--proxy-server=socks5://127.0.0.1:' + socksPort,
      '--remote-debugging-port=0',              // Edge picks a free port: parallel lanes never share one (a fixed 9335 sent every lane to lane 1's Edge)
      '--remote-allow-origins=*',               // newer Edge rejects a CDP ws upgrade whose Origin is not allow-listed
      '--disable-sync', '--no-first-run', '--no-default-browser-check',
      '--new-window', '--window-size=1300,900', 'about:blank',
    ];
    const proc = spawnEdge(deps.spawn ? 'chrome' : chromeExe(), args, { detached: false, stdio: 'ignore' });
    let bconn, conn, targetId, port;
    const cleanup = async () => {
      if (conn) conn.close();
      if (bconn) { try { await bconn.send('Target.closeTarget', { targetId }); } catch {} if (conn && conn.targetId && conn.targetId !== targetId) { try { await bconn.send('Target.closeTarget', { targetId: conn.targetId }); } catch {} } bconn.close(); }
      try { proc.kill(); } catch {}
      if (proc.pid) { try { killTree(proc.pid); } catch {} }   // this launch's own Edge tree, by the pid its own spawn returned; the kept folder is never removed
      await new Promise((r) => setTimeout(r, deps.cleanupWaitMs ?? 1200));
    };
    try {
      // The port is read ONLY from this launch's own profile dir (DevToolsActivePort), never from a shared fixed port.
      port = await waitFor(async () => { try { const m = fs.readFileSync(dtapFile, 'utf8').match(/^(\d+)/); return (m && +m[1] > 0) ? m[1] : null; } catch { return null; } }, deps.portWaitMs ?? 15000, deps.pollMs ?? 400);
      const ver = port && await waitFor(async () => { try { return await httpJson('http://127.0.0.1:' + port + '/json/version'); } catch { return null; } }, 8000, deps.pollMs ?? 400);
      if (!ver || !ver.webSocketDebuggerUrl) throw new Error('DevTools endpoint never came up (own DevToolsActivePort, attempt ' + attempt + ')');
      bconn = openCdp(ver.webSocketDebuggerUrl); await bconn.ready;
      const created = await bconn.send('Target.createTarget', { url: 'about:blank' }); targetId = created.targetId;
      conn = openCdp('ws://127.0.0.1:' + port + '/devtools/page/' + targetId); await conn.ready;
      if (typeof conn.retarget === 'function') {   // the reach step adopts the tab a result click opens: this conn moves to it, the old tab is closed
        conn.targetId = targetId;
        conn.listTargets = () => bconn.send('Target.getTargets', {});
        conn.closeTab = (id) => bconn.send('Target.closeTarget', { targetId: id });
        conn.adopt = async ({ targetId: tid }) => { await conn.retarget('ws://127.0.0.1:' + port + '/devtools/page/' + tid); conn.targetId = tid; return { sessionId: null, conn }; };
      }
    } catch (e) {
      lastErr = e; await cleanup();
      if (attempt < 2) { await new Promise((r) => setTimeout(r, deps.retryWaitMs ?? 2000)); continue; }   // retry the LAUNCH only
      throw lastErr;
    }
    // Connected. Run the caller's work exactly once -- a live Google load is never retried (M373 pacing).
    let onAbort;
    const aborted = new Promise((_, rej) => { if (!sig) return; onAbort = () => rej(new Error('read aborted')); if (sig.aborted) onAbort(); else sig.addEventListener('abort', onAbort, { once: true }); });
    aborted.catch(() => {});
    try { const w = Promise.resolve().then(() => work(conn, { runId, port, pid: proc.pid, profile, exit: exitName })); w.catch(() => {}); return await Promise.race([w, aborted]); } finally { if (sig && onAbort) sig.removeEventListener('abort', onAbort); await cleanup(); }
  }
  throw lastErr || new Error('withEdge: all launch attempts failed');
  } finally { /* the pool releases the profile */ }
}

// The production launcher of every Google read: take a warm profile of this exit from the pool (two per exit take turns, 120 s plus jitter apart),
// run withEdge on it, hand it back, and tell the pool whether the read held a wall (two in a row make a profile worn: the WARM step re-warms it).
// No warm profile at all is ProfileNotWarm (run: omnikom warm <exit>). deps.pool, deps.sleep, deps.waitMaxMs = test seams.
let POOL = null;
const realPool = () => (POOL ||= makeWarmPool({ root: localRoot() }));
// ROTATE (owner 2026-12-13 19:50): the lease comes from ANY ready exit (the least recently used rested profile, an exit that rests skipped); opts.pin = true keeps pick(exit) for a caller that names its exit on purpose.
// deps.exits = the ready exits (default: the five of exits.mjs; an exit with no warm profile is passed over by the pool). A profile that met a wall the recovery did not clear is benched (needs-check) by the pool.
export async function withWarmEdge(opts, work, deps = {}) {
  const pool = deps.pool || realPool(), sleep = deps.sleep || nap, pinned = opts.pin === true, rot = opts.rotation || {}, exits = (rot.exits && rot.exits.length ? rot.exits : null) || deps.exits || EXIT_NAMES;   // rotation: the run's exits and exit rest (stage2)
  const exit = (exitForPort(opts.socksPort ?? portForExit('us')) || {}).name || 'us';
  const take = () => (pinned ? pool.pick(exit) : pool.pickAny(exits, { rest: rot.rest || null }));
  const maxWait = deps.waitMaxMs ?? 1200000; let waited = 0;   // total time slept: the loop ends even when a fake sleep moves no clock
  let lease = await take();
  while (!(lease && lease.name)) {
    if (!lease) throw new ProfileNotWarm(pinned ? 'exit ' + exit + ' has no warm profile: run the warm step first (omnikom warm ' + exit + ')' : 'no exit has a warm profile (every profile is cold or needs a robot check): open the warm panel');
    if ((opts.signal && opts.signal.aborted) || waited > maxWait) throw new Error('read aborted while waiting for a warm profile of ' + (pinned ? exit : 'any exit'));
    const w = Math.min(lease.waitMs || 1000, 30000); waited += w; await sleep(w); lease = await take();
  }
  const leaseExit = lease.exit || exit;
  try {
    const port = lease.exit ? portForExit(lease.exit) : opts.socksPort;   // the gate and the proxy are those of the leased profile's exit
    const r = await withEdge({ ...opts, ...(port ? { socksPort: port } : {}), profileDir: lease.dir }, work);
    if (r && (r.blocked || r.robot)) await pool.onHeldWall(leaseExit, lease.name, { kind: wallKindWord(r), host: 'google' }); else if (pool.onClean) pool.onClean(lease.name);
    return r;
  } finally { await lease.release(); }
}
// the lastWall kind of a held wall: grid | 429 | 403 | 503 | robot
const wallKindWord = (r) => (r.wallKind === 'image-grid' ? 'grid' : [429, 403, 503].includes(Number(r.status)) ? String(r.status) : 'robot');

// one line per lane launch: which lane, the URL it loads, its own DevTools port
// the lane line names the typed query as typed=<encoded query> on the home page (measure-google-reads.mjs reads it); it is a log label, never navigated
const typedLaneUrl = (query) => START_PAGE + ' typed=' + encodeURIComponent(query);   // the lane log line: the start page, then the phrase typed
// ROTATE: the line also names the exit and the profile folder the read leased (exit= profile=), after the lane= url= port= head measure-google-reads.mjs reads
export const laneLine = (lane, url, port, exit, profile) => '[us-browser-reader] lane=' + lane + ' url=' + url + ' port=' + port + ' exit=' + exit + ' profile=' + profile;
function laneLog(lane, url, port, exit, profile) { console.error(laneLine(lane, url, port, exit, profile)); }

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// Build clearWall()'s injected io from this raw-CDP page connection, so the US reader recovers a wall the ONE sanctioned way
// (recoverWall in ../../scripts/lib-wall-io.mjs -- the same home read-bing uses): tick a checkbox, else hard-reload, else
// restart the tab, keyed on the page's HTTP status. 'restart' on a single raw-CDP page = reopen the url by re-navigating.
// Never solves an image grid; never writes a 24 h stop or a cooldown.
// one pointer io per page connection, so the pointer's last position is kept across clicks (lib-human-pointer keys it on this object)
const POINTERS = new WeakMap();
const pointerIo = (conn) => { let p = POINTERS.get(conn); if (!p) { const at = (type) => (x, y) => conn.send('Input.dispatchMouseEvent', type === 'mouseMoved' ? { type, x, y } : { type, x, y, button: 'left', clickCount: 1 }); p = { moveXY: at('mouseMoved'), pressXY: at('mousePressed'), releaseXY: at('mouseReleased') }; POINTERS.set(conn, p); } return p; };
export function wallIoFor(conn, url) {
  const evalJS = async (expr) => {
    try { const r = await conn.send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r && r.result ? r.result.value : null; }
    catch { return null; }
  };
  return {
    readText: async () => { const v = await evalJS("document.body ? document.body.innerText.slice(0,2000) : document.title"); return v || ''; },
    evalJS,
    reload: async () => { try { await conn.send('Page.reload', { ignoreCache: true }); } catch {} await nap(2500); },
    send: (method, params) => conn.send(method, params),   // the page CDP, for the nested-frame lookup of lib-wall-io (CAPTCHA-1)
    clickXY: async (x, y) => { try { await humanClick(pointerIo(conn), { to: { x, y } }); } catch {} },   // CAPTCHA-1: a hand-like move, a dwell, then press and release (never a teleport)
    status: async () => { const v = await evalJS("(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0"); return Number(v) || null; },
    restart: async () => { try { if (url) await conn.send('Page.navigate', { url }); else await conn.send('Page.reload', { ignoreCache: true }); } catch {} await nap(4000); },   // a read with no link of its own (reached by typing) restarts by reloading the page the tab shows
    sleep: () => nap(1500),
  };
}

// WALL-CAPTURE (owner 2026-12-12): a wall that held saves the page already open (png + html) once per exit and wall kind per run, only into the run's
// own dumpDir and never inside the repo (a sorry page prints the exit's IP). Reads only: Page.captureScreenshot + Runtime.evaluate, never a navigate or reload.
// Returns the png path, or none | failed | skipped-cap | refused-in-repo; it never throws, so a failed capture never fails the read.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const realOf = (p) => { let cur = path.resolve(p); const rest = []; while (!fs.existsSync(cur)) { const up = path.dirname(cur); if (up === cur) return path.resolve(p); rest.unshift(path.basename(cur)); cur = up; } try { return path.join(fs.realpathSync.native(cur), ...rest); } catch { return path.resolve(p); } };
const underRoot = (root, p) => { const rel = path.relative(root, p); return !rel.startsWith('..') && !path.isAbsolute(rel); };
const inRepo = (dir) => underRoot(path.resolve(REPO_ROOT), path.resolve(dir)) || underRoot(realOf(REPO_ROOT), realOf(dir));
const CAPTURED = new Set();   // exit + kind, in this process only: it ends with the run
export function resetWallCaptures() { CAPTURED.clear(); }
export async function captureWall(conn, { dumpDir = null, exit = 'x', kind = 'wall' } = {}) {
  if (!dumpDir) return 'none';
  if (inRepo(dumpDir)) return 'refused-in-repo';
  const key = exit + '|' + kind;
  if (CAPTURED.has(key)) return 'skipped-cap';
  try {
    const shot = await conn.send('Page.captureScreenshot', { format: 'png' });
    const doc = await conn.send('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true });
    const html = doc && doc.result && typeof doc.result.value === 'string' ? doc.result.value : null;
    if (!shot || typeof shot.data !== 'string' || !shot.data || html === null) return 'failed';
    const base = path.join(dumpDir, 'wall-' + kind + '-' + String(exit).replace(/[^a-z0-9_-]/gi, '') + '-' + Date.now());
    fs.mkdirSync(dumpDir, { recursive: true });
    fs.writeFileSync(base + '.html', html, 'utf8');
    fs.writeFileSync(base + '.png', Buffer.from(shot.data, 'base64'));
    CAPTURED.add(key);
    return base + '.png';
  } catch { return 'failed'; }
}

// One wall-aware read: load+parse once; on a wall run the ONE sanctioned ladder (recoverWall), then re-read ONCE. robot stays
// true only if the ladder could not clear it = BLOCKED for this run (never a stop or a cooldown). Browser-pure: load/parse/conn injected.
export async function readWithRecovery(conn, url, { load, parse, dumpDir = null, exit = 'x' }) {
  const io = wallIoFor(conn, url);
  const statusWall = async () => [429, 403, 503].includes(Number(await io.status().catch(() => null)));
  let parsed = parse(await load());
  // enter recovery on a robot/CAPTCHA page OR an HTTP 429/403/503 -- the status wall a text-only parser cannot see (CLAUDE.md rule 4)
  if (!parsed.robot && !(await statusWall())) return { ...parsed, blocked: false, recovered: null };
  const recovered = await recoverWall(io).catch(() => ({ cleared: false }));
  parsed = parse(await load());                       // re-read once after the ladder cleared (or did not clear) the wall
  const stillWalled = !!parsed.robot || (await statusWall());   // still robot, or still 429/403/503 = BLOCKED for this run (never a stop or a cooldown)
  if (!stillWalled) return { ...parsed, blocked: false, recovered };
  // the wall held: its kind and the first 160 characters of its page text go to the stage-2 outcome line (why the wall held)
  const wallText = oneLine(await io.readText().catch(() => ''));
  const wallKind = wallKindOf({ wall: recovered && recovered.wall, text: wallText, status: await io.status().catch(() => null) });
  const wallCapture = await captureWall(conn, { dumpDir, exit, kind: wallKind });
  return { ...parsed, blocked: true, recovered, wallText, wallKind, wallCapture };
}

// read the fully rendered HTML of the current page
async function renderedHtml(conn) {
  const r = await conn.send('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true });
  return (r && r.result && typeof r.result.value === 'string') ? r.result.value : '';
}

// navigate, settle (human pace), return rendered HTML + any captured trends widget bodies
async function loadAndRead(conn, url, { settleMs = 6000, captureNet = null, waitForSel = null, scroll = false, waitNet = false, waitNetMs = 16000, drive = null, afterMs = 1500 } = {}) {   // drive = reach the engine by typing instead of loading url
  const bodies = [];
  let offNet = null;
  if (captureNet) {
    await conn.send('Network.enable', {});
    const reqUrl = new Map();
    offNet = conn.on(async (m) => {
      if (m.method === 'Network.requestWillBeSent') reqUrl.set(m.params.requestId, m.params.request.url);
      else if (m.method === 'Network.loadingFinished') {
        const u = reqUrl.get(m.params.requestId);
        if (u && captureNet.test(u)) {
          try { const b = await conn.send('Network.getResponseBody', { requestId: m.params.requestId }); bodies.push({ url: u, body: b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body }); } catch {}
        }
      }
    });
  }
  await conn.send('Page.enable', {});
  if (drive) await drive(); else await conn.send('Page.navigate', { url });
  await new Promise(r => setTimeout(r, settleMs));
  // wait for the first captured XHR body (the Trends explore SPA fires /api/explore then the widgetdata calls; this can
  // take well over the initial settle, especially on a cold profile) -- poll the bodies the network listener fills
  if (captureNet && waitNet) { await waitFor(async () => bodies.length >= 1, waitNetMs, 500); await new Promise(r => setTimeout(r, afterMs)); }
  // wait for the content selector to hydrate (organic results can render after domcontentloaded), then scroll to pull
  // lazy blocks into the DOM; purely reading, no clicks/typing
  if (waitForSel) {
    await waitFor(async () => { try { const r = await conn.send('Runtime.evaluate', { expression: 'document.querySelectorAll(' + JSON.stringify(waitForSel) + ').length', returnByValue: true }); return r && r.result && r.result.value > 0; } catch { return false; } }, 9000, 600);
  }
  if (scroll) { try { await conn.send('Runtime.evaluate', { expression: 'window.scrollTo(0, document.body.scrollHeight); window.scrollTo(0, 0);' }); } catch {} await new Promise(r => setTimeout(r, afterMs)); }
  const html = await renderedHtml(conn);
  if (offNet) offNet();
  return { html, bodies };
}

// a domain as a plain phrase a person would type when no business name is given: the host without www and its suffix, words split at - and . ("pine-street.example" -> "pine street")
export function phraseOfDomain(domain) {
  const h = String(domain || '').toLowerCase().trim().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const parts = h.split('.'); if (parts.length > 1) parts.pop();
  return parts.join(' ').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// reach an engine like a person (the start page, its name typed, its result picked by host) and type the query in its own box (lib-reach-engine.mjs)
async function reachAndType(conn, engine, query, opts = {}) {
  const rr = await reachEngine(conn, engine, opts);
  if (!rr.ok) return { ok: false, blocked: rr.blocked };
  return typeQuery(reachedConn(rr, conn), query, opts);
}

// ---- dry smoke test (non-Google): launch + CDP + navigate + read outerHTML, to validate the mechanism ----
export async function dry({ url = 'https://example.com/', socksPort = portForExit('us'), lane = null } = {}) {
  return withWarmEdge({ socksPort }, async (conn, { runId, port, exit }) => {
    laneLog(lane || runId, url, port, exit, runId);
    const { html } = await loadAndRead(conn, url, { settleMs: 4000 });
    const loaded = await conn.send('Runtime.evaluate', { expression: 'location.href', returnByValue: true }).then((r) => r.result.value).catch(() => null);
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    return { url, loaded, bytes: html.length, title: title.trim().slice(0, 80), sample: html.slice(0, 200) };
  });
}

// ---- public reader ----
// opts: { query, city, geo, which:'serp'|'trends', socksPort, dumpDir, lane }
// returns {rows, footer, footerCity, robot} for serp, or {series, regions, robot} for trends.
export async function read(opts) {
  const { which = 'serp', query = '', geo = 'US', socksPort = portForExit('us'), dumpDir = null, lane = null, signal = null, withEdge: edge = withWarmEdge, typed = {}, pages = 1, withText = false, trendsLoad = {}, rotation = null } = opts;   // withEdge, typed, trendsLoad = test seams
  const requestedExit = (exitForPort(socksPort) || {}).name || String(socksPort);
  return edge({ socksPort, signal, ...(rotation ? { rotation } : {}) }, async (conn, { runId, port, pid, profile, exit: leased }) => {
    const exitName = leased || requestedExit;   // the exit of the leased profile, which may not be the one asked for
    if (which === 'serp') {
      const url = null;   // no link: the start page is opened, Google is reached by its name, the query is typed into its box
      laneLog(lane || runId, typedLaneUrl(query), port, exitName, runId);
      const result = await readWithRecovery(conn, url, {
        dumpDir, exit: exitName,
        load: () => googleTyped(conn, query, { pages, ...typed }),
        parse: (r) => {
          if (dumpDir) writeKept(dumpDir, 'google-serp-us.html', r.html);
          const p = parseSerpHtml(r.html);
          // the results box must hold the typed query, or the read fails and no row is kept (a robot page has no box: the wall ladder judges it)
          if (!r.matched && !p.robot) return { robot: false, rows: [], footer: '', footerCity: '', error: r.noBox ? 'no-search-box' : 'query-mismatch', boxValue: r.boxValue, htmlBytes: r.html.length };
          return { ...p, boxHeld: Boolean(r.matched), htmlBytes: r.html.length, ...(withText ? { text: r.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 8000) } : {}) };   // withText: the reputation read parses the page text
        },
      });
      return { which, query, url: START_PAGE, typed: true, ...result, edgePid: pid, profile, leasedExit: exitName };
    } else {
      const url = 'https://trends.google.com/trends/explore?geo=' + encodeURIComponent(geo) + '&q=' + encodeURIComponent(query);   // owner 2026-12-12 restore (068e4843): the geo code and the term are in the address
      laneLog(lane || runId, url, port, exitName, runId);
      const loadOpts = { settleMs: 10000, captureNet: /\/trends\/api\/widgetdata\/(comparedgeo|multiline)/i, waitNet: true, waitNetMs: 18000, scroll: true, ...trendsLoad };
      const result = await readWithRecovery(conn, url, {
        dumpDir, exit: exitName,
        load: () => loadAndRead(conn, url, loadOpts),
        parse: (r) => {
          if (dumpDir) {
            fs.writeFileSync(path.join(dumpDir, 'google-trends-us.html'), r.html, 'utf8');
            r.bodies.forEach((b, i) => fs.writeFileSync(path.join(dumpDir, 'google-trends-payload-' + i + '.json'), b.body, 'utf8'));
          }
          return { ...parseTrendsResult(r.html, r.bodies), htmlBytes: r.html.length, payloads: r.bodies.length };
        },
      });
      return { which, query, geo, url, ...result, leasedExit: exitName };
    }
  });
}

// ---- WALK spike: dump raw rendered HTML + trends payloads, NO parsing (used to capture the test fixtures) ----
export async function spike({ serpQuery, trendsQuery, geo = 'US', socksPort = portForExit('us'), dumpDir, withEdge: edge = withWarmEdge, typed = {}, trendsLoad = {} }) {   // withEdge, typed = test seams
  fs.mkdirSync(dumpDir, { recursive: true });
  return edge({ socksPort }, async (conn) => {
    const out = {};
    if (serpQuery) {
      const url = START_PAGE;
      const { html, matched, boxValue } = await googleTyped(conn, serpQuery, { pages: 2, ...typed });   // 2 pages by #pnnext: the num=20 it replaced
      const f = path.join(dumpDir, 'google-serp-us.html');
      fs.writeFileSync(f, html, 'utf8');
      out.serp = { url, typed: serpQuery, matched, boxValue, file: f, bytes: html.length, robotSniff: /unusual traffic|our systems have detected|not a robot|\/sorry\/|recaptcha/i.test(html) };
    }
    if (serpQuery && trendsQuery) await new Promise(r => setTimeout(r, 45000)); // M373: 45s gap between loads
    if (trendsQuery) {
      const url = START_PAGE;
      const { html, bodies } = await loadAndRead(conn, null, { settleMs: 12000, captureNet: /\/trends\/api\/widgetdata\/(comparedgeo|multiline)/i, drive: () => reachAndType(conn, 'trends', trendsQuery, typed), ...trendsLoad });
      const hf = path.join(dumpDir, 'google-trends-us.html');
      fs.writeFileSync(hf, html, 'utf8');
      const pf = bodies.map((b, i) => { const p = path.join(dumpDir, 'google-trends-payload-' + i + '.json'); fs.writeFileSync(p, b.body, 'utf8'); return { url: b.url, file: p, bytes: b.body.length }; });
      out.trends = { url, htmlFile: hf, htmlBytes: html.length, payloads: pf };
    }
    return out;
  });
}

// =====================================================================================================================
// PARSERS  (pure, dependency-free, network-free -- the test targets).
// =====================================================================================================================

// Pick the Trends series/regions from the captured widgetdata XHRs first, then the rendered HTML; a wall yields robot:true
// (never a fabricated number). Pure: the same transform read() used inline, factored so readWithRecovery can re-run it.
export function parseTrendsResult(html, bodies = []) {
  for (const b of bodies) { const r = parseTrends(b.body); if (r && ((r.regions || []).length || (r.series || []).length)) return { ...r, robot: !!r.robot }; }
  const h = parseTrends(html);
  if (h) return { ...h, robot: !!h.robot };
  return { robot: /unusual traffic|\/sorry|not a robot|error 429|too many requests/i.test(String(html || '')), regions: [], series: [] };
}

// A real Google /search results page links to /sorry/ in its own markup, so a bare '/sorry/' substring is NOT a robot
// signal. Flag robot only on the sorry page's own distinctive text / title.
const SERP_ROBOT = /our systems have detected unusual traffic|unusual traffic from your (?:computer|device) network|detected unusual traffic|are you a robot|please (?:solve|complete) the (?:captcha|security check)/i;

export function parseSerpHtml(html) {
  const h = String(html || '');
  if (SERP_ROBOT.test(h) || /<title[^>]*>\s*(?:sorry|error 429)/i.test(h)) return { robot: true, rows: [], footer: '', footerCity: '' };
  const decodeHref = (s) => s.replace(/&amp;/g, '&').replace(/&#38;/g, '&');
  const decodeText = (s) => { let t = s.replace(/<[^>]+>/g, ' '); for (let i = 0; i < 2; i++) t = t.replace(/&amp;/g, '&'); return t.replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim(); };
  const isOrganicUrl = (u) => {
    if (!/^https?:\/\//i.test(u)) return false;
    if (/\/aclk\?|\/search\?|\/goto\?/i.test(u)) return false;
    let host = ''; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch { return false; }
    return !(/(?:^|\.)google\.com$/i.test(host) || /(?:^|\.)googleadservices\.com$/i.test(host) || /(?:^|\.)googleusercontent\.com$/i.test(host) || /(?:^|\.)gstatic\.com$/i.test(host));
  };
  // modern Google hides the organic destination behind /goto?url=<opaque token>; the real URL survives only in the
  // visible <cite> display line ("https://host > path"). Take its origin -- the ranking domain the audit needs.
  const citeOrigin = (raw) => { let t = decodeText(raw).split(/\u203a/)[0].trim(); if (!t) return ''; if (!/^https?:\/\//i.test(t)) t = 'https://' + t.replace(/^\/+/, ''); try { return new URL(t).origin; } catch { return ''; } };
  const anchors = [...h.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>/gi)].map((m) => ({ i: m.index, end: m.index + m[0].length, href: m[1] }));
  const cites = [...h.matchAll(/<cite[^>]*>([\s\S]*?)<\/cite>/gi)].map((m) => ({ i: m.index, url: citeOrigin(m[1]) }));
  const rows = []; const seen = new Set();
  for (const m of h.matchAll(/<h3\b([^>]*)>([\s\S]*?)<\/h3>/gi)) {
    const h3i = m.index; const isLC = /LC20lb/.test(m[1] || '');
    let url = '';
    // classic layout: an organic result is a:has(h3) -- the nearest preceding anchor that still wraps this h3
    let cand = null;
    for (const a of anchors) { if (a.i < h3i) cand = a; else break; }
    if (cand && !h.slice(cand.end, h3i).includes('</a>')) {
      let u = decodeHref(cand.href);
      const q = u.match(/^\/url\?(?:[^#]*&)?q=([^&]+)/); if (q) { try { u = decodeURIComponent(q[1]); } catch {} }
      if (isOrganicUrl(u)) url = u;
    }
    // goto layout: no organic href on the anchor; pair the LC20lb title h3 with its nearest following <cite> origin
    if (!url && isLC) {
      let best = null;
      for (const c of cites) { const d = c.i - h3i; if (d > 0 && d < 2500 && c.url && (best === null || d < best.d)) best = { d, url: c.url }; }
      if (best && isOrganicUrl(best.url)) url = best.url;
    }
    if (!url || seen.has(url)) continue;
    const title = decodeText(m[2]); if (!title) continue;
    seen.add(url);
    rows.push({ title: title.slice(0, 160), url });
  }
  // located city: Google's results footer ('#footcnt'): "<City, ST> - From your IP address"
  let footer = '';
  const fi = h.indexOf('id="footcnt"');
  if (fi >= 0) footer = h.slice(fi, fi + 2500).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  let footerCity = '';
  const mi = footer.match(/([A-Za-z][A-Za-z.\s,]+?)\s*[-\u2013]\s*(?:From your IP address|Based on your)/i);
  if (mi) footerCity = mi[1].replace(/^Results are not personalized\s*/i, '').trim();
  if (!footerCity) { const rf = h.match(/Results for\s+([A-Za-z][A-Za-z.\s,]+?)\s*[<\n]/i); if (rf) footerCity = rf[1].trim(); }
  return { robot: false, rows, footer, footerCity };
}

// Google Trends widgetdata (comparedgeo = interest by region; multiline = interest over time). The response is XSSI-
// guarded JSON (")]}',\n" prefix). Returns {regions:[{name,value}], series:[n]} or null (robot/empty -> no fake number).
export function parseTrends(payload) {
  const s = String(payload || '');
  if (/unusual traffic|are you a robot|captcha|<html/i.test(s)) return null;    // robot / HTML, not a data payload
  let json; try { json = JSON.parse(s.replace(/^\)\]\}'?,?\s*/, '')); } catch { return null; }
  const def = json && json.default; if (!def) return null;
  let regions = [], series = [];
  if (Array.isArray(def.geoMapData)) {
    regions = def.geoMapData
      .filter((d) => d && (Array.isArray(d.hasData) ? d.hasData[0] : true) && Array.isArray(d.value))
      .map((d) => ({ name: d.geoName, value: d.value[0] }))
      .filter((g) => g.name && Number.isFinite(g.value) && g.value > 0);
  }
  if (Array.isArray(def.timelineData)) {
    series = def.timelineData.map((d) => (Array.isArray(d.value) ? d.value[0] : d.value)).filter(Number.isFinite);
  }
  if (!regions.length && !series.length) return null;
  return { regions, series, robot: false };
}

// ---- CLI ----
function argOf(flag, def) { const i = process.argv.indexOf(flag); return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def; }
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1] || '').toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (isMain) {
  const mode = argOf('--mode', 'read');
  if (mode === 'dry') {
    dry({ url: argOf('--url', 'https://example.com/'), socksPort: +argOf('--socks', String(portForExit('us'))), lane: argOf('--lane', null) })
      .then((r) => { console.log(JSON.stringify(r)); process.exit(0); })
      .catch((e) => { console.error('DRY ERROR:', e.message); process.exit(1); });
  } else if (mode === 'spike') {
    const serpQuery = argOf('--serp', '');
    const trendsQuery = argOf('--trends', '');
    const geo = argOf('--geo', 'US');
    const dumpDir = argOf('--dump', '.');
    spike({ serpQuery, trendsQuery, geo, dumpDir, socksPort: +argOf('--socks', String(portForExit('us'))) })
      .then((r) => { console.log(JSON.stringify(r, null, 1)); process.exit(0); })
      .catch((e) => { console.error('SPIKE ERROR:', e.message); process.exit(1); });
  } else {
  const which = argOf('--which', 'serp');
  const query = argOf('--query', '');
  const geo = argOf('--geo', 'US');
  const dumpDir = argOf('--dump', null);
  const socksPort = +argOf('--socks', String(portForExit('us')));
  read({ which, query, geo, dumpDir, socksPort, lane: argOf('--lane', null) })
    .then((r) => { console.log(JSON.stringify(r)); process.exit(0); })
    .catch((e) => { console.error('READER ERROR:', e.message); process.exit(1); });
  }
}
