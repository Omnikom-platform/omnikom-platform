// seam.mjs: askModel() spawns the Claude CLI on the login. Tests use a stand-in executable, never the real one.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { askModel, claudeArgs } from '../feeder/seam.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = path.join(HERE, 'fixtures', 'feeder-fake-claude.mjs');
const deps = (mode, extra = {}) => ({ exe: process.execPath, preArgs: [FAKE], env: { ...process.env, FAKE_MODE: mode }, ...extra });

test('flags: print mode, the model, plain text, no session file; the prompt is not an argument', () => {
  assert.deepEqual(claudeArgs('opus'), ['-p', '--model', 'opus', '--output-format', 'text', '--no-session-persistence']);
});

test('the prompt goes to the child on STDIN (a long one too), never as an argument', async () => {
  const big = 'x'.repeat(300000);
  const out = await askModel({ system: 'SYSTEM-TEXT', prompt: big, model: 'sonnet' }, deps('echo'));
  const got = JSON.parse(out);
  assert.deepEqual(got.args, ['-p', '--model', 'sonnet', '--output-format', 'text', '--no-session-persistence']);
  assert.ok(got.stdinChars >= 300000, 'stdin chars ' + got.stdinChars);
  assert.ok(got.stdinHead.startsWith('SYSTEM-TEXT'), got.stdinHead);
  assert.ok(got.stdinTail.endsWith('xxxx'));
  assert.ok(!got.args.some((a) => a.length > 100), 'no long argument');
});

test('the model defaults to opus', async () => {
  const got = JSON.parse(await askModel({ prompt: 'hi' }, deps('echo')));
  assert.equal(got.args[got.args.indexOf('--model') + 1], 'opus');
});

test('a failing child rejects with its exit code and stderr', async () => {
  await assert.rejects(askModel({ prompt: 'hi' }, deps('fail')), /exit 3.*fake failure/s);
});

test('a hung child is killed at the timeout, by the pid the spawn returned, and the call rejects', async () => {
  let pid = 0;
  await assert.rejects(askModel({ prompt: 'hi' }, deps('hang', { timeoutMs: 700, onSpawn: (p) => { pid = p; } })), /timed out after 700 ms/);
  assert.ok(pid > 0, 'the seam reported its own pid');
  await new Promise((r) => setTimeout(r, 500));
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  assert.equal(alive, false, 'pid ' + pid + ' is gone');
});

test('no executable: a plain error, not a hang', async () => {
  await assert.rejects(askModel({ prompt: 'hi' }, { exe: path.join(HERE, 'no-such-claude.exe'), env: process.env }), /could not start/);
});

test('a hung child is killed with its whole tree (claude.exe starts node and shells), by the pid the spawn returned', async () => {
  const pidfile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-seam-')), 'grandchild.pid');
  await assert.rejects(askModel({ prompt: 'hi' }, deps('hang-tree', { timeoutMs: 1500, env: { ...process.env, FAKE_MODE: 'hang-tree', FAKE_PIDFILE: pidfile } })), /timed out after 1500 ms/);
  const g = Number(fs.readFileSync(pidfile, 'utf8'));
  assert.ok(g > 0, 'the grandchild started');
  await new Promise((r) => setTimeout(r, 800));
  let alive = true;
  try { process.kill(g, 0); } catch { alive = false; }
  assert.equal(alive, false, 'grandchild pid ' + g + ' is gone');
});
