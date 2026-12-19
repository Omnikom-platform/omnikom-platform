// chrome-swap.test.mjs -- CHROME-SWAP (owner 2026-12-13 19:30 "lets swap to google chrome"): every audit browser read runs in Google Chrome on a profile
// signed into no account. No browser, no network: fakes for spawn, CDP and the exit gate; every folder is a temp folder.
// Run: node --import ../scripts/netguard-import.mjs --test --test-timeout=60000 test/chrome-swap.test.mjs   (from the collector folder)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { withEdge } from '../src/us-browser-reader.mjs';
import { START_PAGE } from '../../scripts/lib-reach-engine.mjs';
import { makeWarmPool, profileName } from '../../scripts/lib-warm-pool.mjs';
import { chromeExe, signedInAccount } from '../../scripts/lib-main.mjs';
import { openBrowser, realIo as cleanIo, cleanDir } from '../../scripts/clean-browser.mjs';
import { CODES } from '../src/errors.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-swap-'));
const warmDir = (root, name = 'omnikom-chrome-us-a', extra = {}) => { const d = path.join(root, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'profile.json'), JSON.stringify({ state: 'warm', exit: 'us', ...extra })); return d; };
// a launch that stops at the first CDP step: the fake spawn records the program and its arguments, and no DevToolsActivePort ever appears
async function launch(profileDir) {
  const calls = [];
  const deps = { portWaitMs: 50, cleanupWaitMs: 0, retryWaitMs: 0, spawn: (exe, args) => { calls.push({ exe, args }); return { pid: undefined, kill() {} }; }, cdpConn: () => ({ ready: Promise.resolve(), send: async () => ({}), close() {} }), exitIsUS: async () => ({ ok: true }), taskkill() {} };
  const err = await withEdge({ profileDir, deps }, async () => 'ran').then(() => null, (e) => e);
  return { calls, err };
}

test('a: the launcher spawns chrome.exe, never msedge; no Edge fallback when Chrome is missing', async () => {
  const root = tmp(), prevPath = process.env.CHROME_PATH;
  try {
    const exe = path.join(root, 'chrome.exe'); fs.writeFileSync(exe, '');
    assert.equal(chromeExe({ CHROME_PATH: exe }), exe);
    const edge = path.join(root, 'msedge.exe'); fs.writeFileSync(edge, '');
    assert.throws(() => chromeExe({ CHROME_PATH: edge, LOCALAPPDATA: path.join(root, 'none') }, (p) => fs.existsSync(p) && /msedge/i.test(p)), /chrome\.exe not found/);
    const { calls } = await launch(warmDir(root));
    assert.ok(calls.length >= 1);
    for (const c of calls) { assert.match(path.basename(c.exe), /^chrome(\.exe)?$/i); assert.doesNotMatch(c.exe, /msedge/i); }
    const src = fs.readFileSync(new URL('../src/us-browser-reader.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /msedge/i);
  } finally { if (prevPath === undefined) delete process.env.CHROME_PATH; fs.rmSync(root, { recursive: true, force: true }); }
});

test('b: the start page is the Chrome one', () => { assert.equal(START_PAGE, 'chrome://newtab/'); });

test('c: the pool hands out only omnikom-chrome-<exit>-<a|b>', async () => {
  const root = tmp();
  try {
    assert.equal(profileName('us', 'a'), 'omnikom-chrome-us-a');
    warmDir(root, 'omnikom-google-us-a');   // an old Edge folder marked warm: never handed out
    const pool = makeWarmPool({ root });
    assert.equal(await pool.pick('us'), null);
    warmDir(root, 'omnikom-chrome-us-b');
    const lease = await pool.pick('us');
    assert.equal(lease.name, 'omnikom-chrome-us-b'); await lease.release();
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('d: a NEW pool profile is made fresh: seeded Local State, location blocked, cold chrome, nothing copied from an Edge folder', async () => {
  const root = tmp();
  try {
    const old = path.join(root, 'omnikom-google-us'); fs.mkdirSync(path.join(old, 'Default'), { recursive: true }); fs.writeFileSync(path.join(old, 'Default', 'Cookies'), 'edge-marker');
    const pool = makeWarmPool({ root });
    await pool.ensure('us');
    for (const s of ['a', 'b']) {
      const d = path.join(root, 'omnikom-chrome-us-' + s);
      assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'Local State'), 'utf8')).password_manager.os_password_blank, false);
      assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'Default', 'Preferences'), 'utf8')).profile.default_content_setting_values.geolocation, 2);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'profile.json'), 'utf8')), { state: 'cold', exit: 'us', browser: 'chrome' });
      assert.ok(!fs.existsSync(path.join(d, 'Default', 'Cookies')), 'nothing is copied from an Edge folder');
    }
    // the ai-ask clean lane's real seed (CHROME-SWAP review): Local State AND location blocked before its first launch
    const ai = path.join(root, 'omnikom-chrome-ai'); cleanIo({}).seed(ai);
    assert.equal(JSON.parse(fs.readFileSync(path.join(ai, 'Local State'), 'utf8')).password_manager.os_password_blank, false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(ai, 'Default', 'Preferences'), 'utf8')).profile.default_content_setting_values.geolocation, 2, 'clean lane: geolocation blocked');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('e: a profile whose Local State shows a signed-in account is refused before any spawn, and the account is never printed', async () => {
  const root = tmp();
  try {
    const cases = [{ user_name: 'someone@example.test' }, { edge_account_type: 1 }, { gaia_id: '1234567890' }, { signed: true }];   // signed=true is the flag measured on the Edge audit profiles (brief, 19:21)
    for (const entry of cases) {
      const d = warmDir(root, 'omnikom-chrome-us-a'); fs.writeFileSync(path.join(d, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: entry } } }));
      assert.equal(signedInAccount(d), true);
      const { calls, err } = await launch(d);
      assert.equal(calls.length, 0, 'no browser is spawned');
      assert.match(String(err && err.message), /signed in/);
      assert.doesNotMatch(String(err && err.message), /someone@example|1234567890/);
    }
    const ok = warmDir(root, 'omnikom-chrome-us2-a', { exit: 'us' }); fs.writeFileSync(path.join(ok, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { user_name: '', gaia_id: '', signed: false } } } }));
    assert.equal(signedInAccount(ok), false);
    assert.equal(signedInAccount(path.join(root, 'nothing-here')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('f: the launch args hold --disable-sync and --no-first-run and no Edge-only flag', async () => {
  const root = tmp();
  try {
    const { calls } = await launch(warmDir(root));
    const args = calls[0].args;
    assert.ok(args.includes('--disable-sync') && args.includes('--no-first-run'));
    assert.ok(!args.some((a) => /msImplicitSignin|edge:|msedge/i.test(a)), args.join(' '));
    assert.ok(args.some((a) => a.startsWith('--proxy-server=socks5://')), 'a Google read goes through the exit');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('g: the ai-ask clean lane launches Chrome with no proxy on its own fresh logged-out profile', async () => {
  const dir = tmp(); const opened = [];
  const io = {
    env: { OMNIKOM_AI_CLEAN_DIR: path.join(dir, 'omnikom-chrome-ai'), CLEAN_BROWSER_HOME: path.join(dir, 'state') }, fs, now: (() => { let t = 0; return () => (t += 1000); })(), sleep: async () => {}, log() {},
    seed: (d) => fs.mkdirSync(d, { recursive: true }), chromeExe: () => 'C:/x/chrome.exe', failedLogons: async () => 0,
    spawnBrowser: (o) => { opened.push(o); return { pid: 1 }; }, listProcs: async () => [], kill: async () => {}, fetchJson: async () => { throw new Error('down'); }, activePort: async () => null,
    listenerAddresses: async () => ['127.0.0.1'], browserClose: async () => {},
  };
  await openBrowser(io);
  assert.equal(opened.length, 1);
  assert.match(path.basename(opened[0].exe), /^chrome/i);
  assert.ok(!opened[0].args.some((a) => /proxy-server|msImplicitSignin|edge:/i.test(a)), opened[0].args.join(' '));
  assert.ok(opened[0].args.includes('--disable-sync'));
  assert.equal(path.basename(opened[0].dir), 'omnikom-chrome-ai');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('h: vantage and cdp-measure find Chrome through chromeExe(), never an Edge path (direct-browser and work-browser stay on Edge: AUDIT head 20:33)', async () => {
  const root = tmp();
  try {
    const exe = path.join(root, 'chrome.exe'); fs.writeFileSync(exe, '');
    const edge = path.join(root, 'msedge.exe'); fs.writeFileSync(edge, '');
    assert.equal(chromeExe({ CHROME_PATH: exe }), exe);
    assert.doesNotMatch(String((() => { try { return chromeExe({ CHROME_PATH: edge, LOCALAPPDATA: path.join(root, 'none') }); } catch { return ''; } })()), /msedge/i, 'an Edge CHROME_PATH is never taken');
    for (const f of ['vantage.mjs', 'cdp-measure.mjs']) {
      const src = fs.readFileSync(new URL('../../scripts/' + f, import.meta.url), 'utf8');
      assert.doesNotMatch(src, /msedge|EDGE_PATH|edgeExe/i, f + ' names an Edge launch path');
      assert.match(src, /chromeExe\(/, f + ' uses chromeExe()');
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('j: no search-engine read (read-bing, us-browser-reader, the ai-ask clean lane, the pool) ever opens omnikom-audit-browser or asks the work or direct browser', () => {
  const code = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
  for (const rel of ['../../scripts/read-bing.mjs', '../src/us-browser-reader.mjs', '../../scripts/clean-browser.mjs', '../../scripts/lib-warm-pool.mjs', '../src/kept-profile.mjs']) {
    assert.doesNotMatch(code(rel), /omnikom-audit-browser|work-browser\.mjs|direct-browser\.mjs|workPort|directPort|auditDir/, rel);
  }
  // CHROME-SWAP-2: work-lane.mjs too, except its ads library block (not a search engine; the only reader that still asks the work browser)
  const wl = code('../../scripts/work-lane.mjs'), a = wl.indexOf('if (argv.includes("--ads"))'), b = wl.indexOf('if (Date.now() < deadline)', a);
  assert.ok(a > 0 && b > a, 'work-lane anchors');
  assert.doesNotMatch(wl.slice(0, a) + wl.slice(b), /omnikom-audit-browser|work-browser\.mjs|direct-browser\.mjs|workPort|directPort|auditDir/, 'work-lane.mjs');
  assert.equal(path.win32.basename(cleanDir({ LOCALAPPDATA: 'C:/x' })), 'omnikom-chrome-ai');   // the clean lane's own folder, never the audit profile
});

test('i: the engine error rows for a browser launch or drop name Chrome, not Edge; the codes stay', () => {
  for (const k of ['EDGE_LAUNCH', 'CDP_TIMEOUT', 'CDP_CLOSED']) {
    assert.ok(CODES[k], k);
    const t = JSON.stringify(CODES[k]);
    assert.doesNotMatch(t, /\bEdge\b|msedge/i, k + ': ' + t);
  }
  assert.match(CODES.EDGE_LAUNCH.confirm, /chrome\.exe/);
});
