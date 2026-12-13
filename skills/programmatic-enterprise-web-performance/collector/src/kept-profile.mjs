// kept-profile.mjs -- the kept Edge profile per exit (PROFILE, HEAD 2026-12-12 02:21). Pure of engine imports: the reader and its tests use it.
// One folder per exit, %LOCALAPPDATA%/omnikom-google-<exit>, made once, never deleted by us, never shared between two exits, never opened by two Edges at once.
// Only the whole folder is copied at first use (caches and lock files skipped); no file inside it is opened, parsed or printed here.
import fs from 'node:fs';
import path from 'node:path';

export const KEPT_PREFIX = 'omnikom-chrome-';   // CHROME-SWAP: the Chrome profiles; the old omnikom-google-* Edge folders are never used
const SKIP = new Set(['cache', 'code cache', 'gpucache', 'shadercache', 'grshadercache', 'dawncache', 'crashpad', 'cachestorage', 'lockfile', 'devtoolsactiveport', 'lock', 'profile.json']);
export const keptDir = (root, exit) => path.join(root, KEPT_PREFIX + exit);
export const lockPath = (root, exit) => keptDir(root, exit) + '.lock';

// Local State as us-vantage-browser.ps1 seeds it: a fresh profile must not test the account password
export function seedLocalState(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const ls = path.join(dir, 'Local State');
  if (!fs.existsSync(ls)) {
    const micros = String(Math.round((Date.now() + 11644473600000) * 1000));
    fs.writeFileSync(ls, JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: micros } }), 'utf8');
  }
}

// CHROME-SWAP: a fresh Chrome profile never lets the laptop's place leak: Default/Preferences blocks geolocation (2) before the first launch (one source: scripts/lib-main.mjs, also the clean ai lane's)
import { seedPreferences } from '../../scripts/lib-main.mjs';
export { seedPreferences };
// a NEW pool profile: seeded Local State and Preferences BEFORE any launch, cold, nothing copied from another browser's folder
export function makeFreshProfile(dir, exit) {
  seedLocalState(dir); seedPreferences(dir);
  fs.writeFileSync(path.join(dir, 'profile.json'), JSON.stringify({ state: 'cold', exit, browser: 'chrome' }), 'utf8');
}

// Make or reuse the kept profile of one exit. Returns { dir, profile: 'kept' }. Throws, before any launch, when the folder belongs to another exit,
// or when the seasoned omnikom-google-us is missing: no Google read ever runs on a fresh profile (OWNER 03:21 via HEAD 03:27; PROFILE-WARM makes and re-warms it).
// A stale DevToolsActivePort of an earlier launch is removed: only a port file written by the coming launch counts.
export const copyKept = (from, to) => fs.cpSync(from, to, { recursive: true, filter: (p) => !(SKIP.has(path.basename(p).toLowerCase()) || path.basename(p).toLowerCase().startsWith('singleton')) });   // PROFILE-WARM copies the seasoned folder twice per exit
export function prepareProfile({ root, exit, copy = copyKept }) {
  const dir = keptDir(root, exit), meta = path.join(dir, 'profile.json');
  const profile = 'kept';
  if (fs.existsSync(meta)) {
    let owner = null; try { owner = JSON.parse(fs.readFileSync(meta, 'utf8')).exit; } catch {}
    if (owner && owner !== exit) throw new Error('kept profile ' + path.basename(dir) + ' belongs to exit ' + owner + ', not ' + exit);
  } else {
    const source = keptDir(root, 'us');
    if (!fs.existsSync(source)) throw new Error('no seasoned profile ' + path.basename(source) + ': no Google read runs on a fresh profile (PROFILE-WARM makes it)');
    if (exit !== 'us') copy(source, dir);   // only copies of the seasoned folder, signed into nothing (HEAD 03:29)
    seedLocalState(dir);
    fs.writeFileSync(meta, JSON.stringify({ exit, made: new Date().toISOString() }), 'utf8');
  }
  seedLocalState(dir);
  try { fs.rmSync(path.join(dir, 'DevToolsActivePort'), { force: true }); } catch {}
  return { dir, profile };
}

// One Edge per profile: an exclusive-create lock file holding pid and time. A lock whose pid is not alive is taken.
// deps: sleep(ms), alive(pid), now(). Resolves a release function; waits at most maxWaitMs (the read's abort signal ends the wait too).
export async function lockProfile({ root, exit, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), alive = pidAlive, now = Date.now, maxWaitMs = 1200000, signal = null }) {
  const file = lockPath(root, exit), t0 = now();
  fs.mkdirSync(root, { recursive: true });
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, time: now() }), { flag: 'wx' });
      return () => { try { fs.rmSync(file, { force: true }); } catch {} };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    let held = null; try { held = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    if (!held || !held.pid || !alive(held.pid)) { try { fs.rmSync(file, { force: true }); } catch {} continue; }
    if (signal && signal.aborted) throw new Error('read aborted while waiting for the profile lock of ' + exit);
    if (now() - t0 > maxWaitMs) throw new Error('profile lock of ' + exit + ' still held by pid ' + held.pid + ' after ' + Math.round(maxWaitMs / 1000) + ' s');
    await sleep(500);
  }
}
export function pidAlive(pid) { try { process.kill(Number(pid), 0); return true; } catch (e) { return e.code === 'EPERM'; } }
