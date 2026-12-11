// Tests for BL-LOCKMSG: a launchBrowser start that waits for browser.lock says so (who holds it, since when), at once and every 60 s of its own clock.
// M328's live city-hero hung twice with no output while another run held the lock. No browser opens: the holder is this process (alive) and the wait ends BLOCKED.
// Run alone: node tools/omnikom-cli/test/browser-lock-msg.mjs   (OMNIKOM_CLI_DIR picks another copy of the CLI)
import { writeFileSync, rmSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { EventEmitter } from 'node:events';
import { pathToFileURL, fileURLToPath } from 'node:url';

export async function browserLockMsgTests({ check, CLI_ROOT }) {
  const imp = f => import(pathToFileURL(join(CLI_ROOT, f)).href);
  const { launchBrowser } = await imp('lib/browser.mjs');
  const { Blocked } = await imp('lib/errors.mjs');
  const tag = `${process.pid}-${Date.now()}`;
  const run = async (content, lockWaitMs) => {
    const file = join(tmpdir(), `omnikom-lockmsg-${tag}-${Math.random().toString(36).slice(2)}.lock`);
    writeFileSync(file, JSON.stringify(content));
    const notes = []; let t = 0, err = null;
    try { await launchBrowser({ env: { OMNIKOM_BROWSER: process.execPath, OMNIKOM_BROWSER_LOCK: file }, lockWaitMs, clock: { now: () => t, sleep: async ms => { t += ms; } }, notify: l => notes.push(l) }); } catch (e) { err = e; }
    rmSync(file, { force: true });
    return { notes, err };
  };
  const since = '2026-11-29T08:10:00.000Z';
  const a = await run({ pid: process.pid, token: 'fake', label: 'run-stress', since }, 150000);
  const want = `waiting on browser.lock held by ${process.pid} run-stress since ${since}`;
  check('browser lock: a start that waits says "waiting on browser.lock held by <pid> <label> since <time>" at once and again every 60 s (150 s of waiting = 3 lines), then is BLOCKED',
    a.notes.length === 3 && a.notes.every(n => n === want) && a.err instanceof Blocked, JSON.stringify({ notes: a.notes, err: a.err && a.err.message }));
  const b = await run({ pid: process.pid, token: 'old' }, 3000);
  // every mutant of lib/browser.mjs in test/mutate.mjs must still find its target text once (a changed line leaves a stale mutant: CI reads "1 target text missing" and goes red)
  const src = readFileSync(join(CLI_ROOT, 'lib', 'browser.mjs'), 'utf8');
  const rows = readFileSync(join(CLI_ROOT, 'test', 'mutate.mjs'), 'utf8').split('\n').filter(l => /^\s*\[.*["']lib\/browser\.mjs["']/.test(l));
  const bad = rows.map(l => { try { const m = new Function('return ' + l.trim().replace(/,$/, ''))(); return (Array.isArray(m[2]) ? m[2] : [[m[2]]]).every(([a]) => src.split(a).length - 1 === 1) ? null : m[0]; } catch (e) { return 'unreadable row: ' + l.slice(0, 60); } }).filter(Boolean);
  check('browser lock: every mutant of lib/browser.mjs in test/mutate.mjs finds its target text exactly once (' + rows.length + ' rows)', rows.length >= 6 && bad.length === 0, JSON.stringify(bad));
  // LG-TAB-STALL (2026-12-11): a tab behind the others had its timers and frames stopped, so a CDP call waited 30 s; the launch holds the three Chrome switches that stop it
  const seen = []; let spawned = null;
  const fakeSpawn = (exe, args) => { spawned = args; const c = new EventEmitter(); c.pid = 0; setImmediate(() => c.emit('error', new Error('stand-in'))); return c; };
  const lockFile = join(tmpdir(), `omnikom-lockargs-${tag}.lock`);
  try { await launchBrowser({ env: { OMNIKOM_BROWSER: process.execPath, OMNIKOM_BROWSER_LOCK: lockFile }, spawnImpl: fakeSpawn, notify: l => seen.push(l) }); } catch { /* the stand-in fails to start: only the arguments matter */ }
  rmSync(lockFile, { force: true });
  const NEED = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
  check('browser launch: the arguments hold the three switches that stop background-tab throttling (' + NEED.join(' ') + ')', Boolean(spawned) && NEED.every(f => spawned.includes(f)), JSON.stringify(spawned));
  check('browser lock: a lock file written before label and time existed is named with its pid and says label and time are unknown',
    b.notes.length === 1 && b.notes[0] === `waiting on browser.lock held by ${process.pid} (label unknown) since (time unknown)`, JSON.stringify(b.notes));
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const CLI_ROOT = process.env.OMNIKOM_CLI_DIR || join(dirname(fileURLToPath(import.meta.url)), '..');
  let bad = 0;
  await browserLockMsgTests({ CLI_ROOT, check: (name, ok, detail) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' :: ' + detail}`); } });
  process.exit(bad ? 1 : 0);
}
