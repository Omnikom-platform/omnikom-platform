// seam.mjs: the one place the feeder calls a model. askModel({system, prompt, model}) -> text.
// The real call runs the Claude CLI on the owner's login (no API key): claude -p --model MODEL --output-format text.
// The prompt goes to the child on STDIN: a long argument makes the CLI wait and run with no prompt.
// Tests never call the real one: feed.mjs takes the seam as an injected function.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const TIMEOUT_MS = 15 * 60 * 1000;

export function claudeArgs(model) {
  return ['-p', '--model', model, '--output-format', 'text', '--no-session-persistence'];
}

// OMNIKOM_CLAUDE_EXE, else claude.exe / claude on PATH, else the user's local bin.
export function findClaude(env = process.env) {
  if (env.OMNIKOM_CLAUDE_EXE) return env.OMNIKOM_CLAUDE_EXE;
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(os.homedir(), '.local', 'bin'));
  for (const dir of dirs) for (const name of ['claude.exe', 'claude']) {
    const p = path.join(dir, name);
    try { if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return null;
}

// Ends the child and every process it started, by the pid this spawn returned (claude.exe starts node and shells;
// child.kill() alone leaves them running). Windows: taskkill /T on that pid. Elsewhere: the child's own process group.
function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 }); return; }
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
}

// deps (tests only): exe, preArgs, env, timeoutMs, onSpawn(pid)
export function askModel({ system = '', prompt, model = 'opus' }, deps = {}) {
  return new Promise((resolve, reject) => {
    if (typeof prompt !== 'string' || !prompt) { reject(new Error('askModel: prompt is empty')); return; }
    const exe = deps.exe || findClaude(deps.env || process.env);
    if (!exe) { reject(new Error('askModel: could not start: no claude executable found (set OMNIKOM_CLAUDE_EXE)')); return; }
    const timeoutMs = deps.timeoutMs || TIMEOUT_MS;
    const env = { ...(deps.env || process.env), CLAUDE_SYNC_SKIP: '1', CLAUDE_LEARN_SKIP: '1' };
    const child = spawn(exe, [...(deps.preArgs || []), ...claudeArgs(model)], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    if (deps.onSpawn) deps.onSpawn(child.pid);
    let out = '';
    let err = '';
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => finish(reject, new Error('askModel: could not start ' + exe + ': ' + e.message)));
    child.stdin.on('error', () => {});
    // only the pid this spawn returned is ever killed
    const timer = setTimeout(() => { finish(reject, new Error('askModel: timed out after ' + timeoutMs + ' ms')); killTree(child); }, timeoutMs);
    child.on('close', (code) => {
      if (code === 0) finish(resolve, out);
      else finish(reject, new Error('askModel: claude exit ' + code + ': ' + err.trim().slice(0, 500)));
    });
    child.stdin.end(system ? system + '\n\n---\n\n' + prompt : prompt);
  });
}
