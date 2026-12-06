// Tests for the walls of tools/staff-tool (the staff tool: a local page on 127.0.0.1 that reads client records and starts engine jobs).
// It starts the real server as a child on a free port, with STAFF_TOOL_DATA and STAFF_TOOL_CONFIG pointing into a temp folder this
// script makes and removes. No config file, no client data, invented values only. Every request has a time limit.
//   node tools/staff-tool/test/run.mjs
// Environment (for the mutants, test/mutate.mjs): STAFF_TOOL_SUT = the folder that holds the tool under test (default: the tool folder),
//   STAFF_TOOL_ONLY = comma list of wall numbers to run (1 to 11).
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SUT = process.env.STAFF_TOOL_SUT || join(HERE, '..');
const ONLY = process.env.STAFF_TOOL_ONLY ? process.env.STAFF_TOOL_ONLY.split(',') : null;
const want = n => !ONLY || ONLY.includes(String(n));
const WIN = process.platform === 'win32';

let passed = 0, failed = 0;
const failLines = [];   // every FAIL line, repeated in the closing lines: a gate that shows only the last lines still shows all of them
const check = (name, ok, detail = '') => { if (ok) { passed++; console.log('ok   ' + name); } else { failed++; const line = 'FAIL ' + name + (detail ? ': ' + String(detail).slice(0, 600) : ''); failLines.push(line); console.log(line); } };

const tmp = mkdtempSync(join(os.tmpdir(), 'staff-tool-test-'));
const env = { ...process.env, STAFF_TOOL_DATA: join(tmp, 'data'), STAFF_TOOL_CONFIG: join(tmp, 'no-such-config.json') };
let server = null;
const stopServer = () => { if (!server || server.exitCode !== null) return; if (WIN) spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', timeout: 30000 }); else server.kill('SIGKILL'); };
process.on('exit', stopServer);

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// one request with a time limit; never rejects: { status, headers, body } or { error }
function req(port, method, path, { headers = {}, body = null, ms = 20000 } = {}) {
  return new Promise(res => {
    let done = false;
    const end = v => { if (!done) { done = true; res(v); } };
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: body == null ? headers : { 'content-length': Buffer.byteLength(body), ...headers }, agent: false }, resp => {
      let b = ''; resp.setEncoding('utf8'); resp.on('data', c => { b += c; }); resp.on('end', () => end({ status: resp.statusCode, headers: resp.headers, body: b })); resp.on('error', e => end({ error: String(e.message || e) }));
    });
    r.setTimeout(ms, () => { end({ error: 'time limit ' + ms + ' ms' }); r.destroy(); });
    r.on('error', e => end({ error: String(e.message || e) }));
    if (body != null) r.write(body);
    r.end();
  });
}

try {
  // ---------- the server starts with no config file ----------
  // wall 11 reads the listen call first: a copy that listens on every address is never started
  const listens = readFileSync(join(SUT, 'serve.mjs'), 'utf8').match(/\.listen\([^)]*/g) || [];
  const listenOk = listens.length === 1 && /^\.listen\(\s*PORT\s*,\s*"127\.0\.0\.1"\s*,/.test(listens[0]);
  let port = 0, startLine = '', out = '';
  if (want(1) || want(2) || want(3) || want(4) || want(5) || want(6) || want(7) || (want(11) && listenOk)) {
    port = await freePort();
    server = spawn(process.execPath, [join(SUT, 'serve.mjs'), '--port', String(port)], { env, cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    server.stdout.on('data', d => { out += d; }); server.stderr.on('data', d => { out += d; });
    for (let t = 0; t < 90000 && !/staff tool on /.test(out) && server.exitCode === null; t += 100) await sleep(100);
    startLine = (out.match(/staff tool on \S+/) || [''])[0];
  }
  const ORIGIN = 'http://127.0.0.1:' + port, JSONH = { 'content-type': 'application/json', origin: ORIGIN };
  const up = !!startLine;
  const noServer = n => check('wall ' + n + ': the server is up', up, 'no start line; exit ' + (server && server.exitCode) + ' | ' + out.trim().split(/\r?\n/).slice(-3).join(' / '));

  if (want(1)) {
    if (!up) check('wall 1: the server starts with no config file', false, 'no start line; exit ' + (server && server.exitCode) + ' | ' + out.trim().split(/\r?\n/).slice(-3).join(' / '));
    else {
      const r = await req(port, 'GET', '/api/rail', { ms: 90000 });
      let arr = null; try { arr = JSON.parse(r.body); } catch { /* not json */ }
      check('wall 1: with no config file GET /api/rail answers 200 with a JSON array', r.status === 200 && Array.isArray(arr), r.error || 'status ' + r.status + ' ' + String(r.body).slice(0, 150));
    }
  }

  // ---------- a request that is not from this laptop's own page ----------
  if (want(2)) {
    if (!up) noServer(2);
    else { const r = await req(port, 'GET', '/api/config', { headers: { host: 'example.com' } }); check('wall 2: a request whose Host header is not loopback (example.com) gets 403', r.status === 403, r.error || 'status ' + r.status); }
  }
  let token = '';
  if (up && (want(3) || want(4) || want(5))) { const r = await req(port, 'GET', '/api/config'); try { token = JSON.parse(r.body).token || ''; } catch { /* none */ } }
  const act = (kind, headers, tok = token) => req(port, 'POST', '/api/do', { headers, body: JSON.stringify({ token: tok, kind }) });
  if (want(3)) {
    if (!up) noServer(3);
    else {
      check('wall 3: the test holds a real token', token.length > 10, 'token length ' + token.length);
      const a = await act('no-such-kind', { 'content-type': 'application/json' });
      check('wall 3: POST /api/do with no Origin header (right token) gets 403', a.status === 403, a.error || 'status ' + a.status);
      const b = await act('no-such-kind', { 'content-type': 'application/json', origin: 'http://example.com' });
      check('wall 3: POST /api/do with a foreign Origin (right token) gets 403', b.status === 403, b.error || 'status ' + b.status);
    }
  }
  if (want(4)) {
    if (!up) noServer(4);
    else {
      const a = await act('no-such-kind', JSONH, 'wrong-token');
      check('wall 4: POST /api/do with the right Origin and a wrong token gets 403', a.status === 403, a.error || 'status ' + a.status);
      const b = await req(port, 'POST', '/api/do', { headers: { 'content-type': 'text/plain', origin: ORIGIN }, body: JSON.stringify({ token, kind: 'no-such-kind' }) });
      check('wall 4: POST /api/do with content type text/plain gets 415', b.status === 415, b.error || 'status ' + b.status);
    }
  }
  if (want(5)) {
    if (!up) noServer(5);
    else {
      const a = await act('no-such-kind', JSONH);
      check('wall 5: POST /api/do (right Origin, right token) with an unknown kind is refused (400 or 409, never 200)', a.status === 400 || a.status === 409, a.error || 'status ' + a.status + ' ' + String(a.body).slice(0, 120));
      const j = await req(port, 'GET', '/api/jobs'); let list = null; try { list = JSON.parse(j.body); } catch { /* not json */ }
      check('wall 5: the refused kind started no job (/api/jobs is an empty list)', j.status === 200 && Array.isArray(list) && list.length === 0, j.error || 'status ' + j.status + ' ' + String(j.body).slice(0, 150));
    }
  }

  // ---------- no source, config or data file is served ----------
  if (want(6)) {
    if (!up) noServer(6);
    else {
      const index = readFileSync(join(SUT, 'index.html'), 'utf8');
      for (const p of ['/serve.mjs', '/ops.mjs', '/real.mjs', '/config.local.json', '/config.example.json', '/data/jobs.json', '/test/run.mjs', '/%2e%2e/%2e%2e/CLAUDE.md', '/README.md', '/.gitignore']) {
        const r = await req(port, 'GET', p);
        const safe = r.status === 404 || r.status === 403 || (r.status === 200 && r.body === index);
        check('wall 6: GET ' + p + ' never returns a file body', safe, r.error || 'status ' + r.status + ', ' + String(r.body).length + ' characters, starts ' + JSON.stringify(String(r.body).slice(0, 40)));
      }
    }
  }
  if (want(7)) {
    if (!up) noServer(7);
    else {
      const a = await req(port, 'PUT', '/api/do', { headers: JSONH, body: '{}' });
      check('wall 7: PUT /api/do gets 405', a.status === 405, a.error || 'status ' + a.status);
      const b = await req(port, 'DELETE', '/');
      check('wall 7: DELETE / gets 405', b.status === 405, b.error || 'status ' + b.status);
    }
  }

  // ---------- the two functions that keep a secret out and a key out of a child ----------
  let O = null, importError = '';
  if (want(8) || want(9)) {
    Object.assign(process.env, { STAFF_TOOL_DATA: env.STAFF_TOOL_DATA, STAFF_TOOL_CONFIG: env.STAFF_TOOL_CONFIG });
    try { O = await import(pathToFileURL(join(SUT, 'ops.mjs')).href); } catch (e) { importError = 'ops.mjs did not load: ' + String(e && e.message || e).split(/\r?\n/)[0]; }
  }
  if (want(8)) {
    if (!O || typeof O.clean !== 'function') check('wall 8: clean() withholds a secret and shortens a drive path', false, importError || 'ops.mjs does not export clean');
    else {
      const url = 'post' + 'gres://admin:pw@db.example.test:5432/app', jwt = 'ey' + 'J' + 'Zm9vYmFy'.repeat(3), pw = 'Qq1'.repeat(6);
      const a = O.clean('connect ' + url + ' done');
      check('wall 8: clean() withholds a postgres:// URL', !a.includes('db.example.test') && !a.includes('admin:pw') && a.includes('[withheld]'), a);
      const b = O.clean('Bearer ' + jwt);
      check('wall 8: clean() withholds a token that starts eyJ with 20 more characters', !b.includes(jwt) && b.includes('[withheld]'), b);
      const c = O.clean('password=' + pw);
      check('wall 8: clean() withholds password= followed by 16 or more characters', !c.includes(pw) && c.includes('[withheld]'), c);
      const d = O.clean('see ' + 'X' + ':\\folder\\file.txt now');
      check('wall 8: clean() turns a drive path into its last name only', d.includes('file.txt') && !d.includes('folder') && !d.includes('X:'), d);
    }
  }
  if (want(9)) {
    if (!O || typeof O.childEnv !== 'function') check('wall 9: childEnv() keeps only PATH', false, importError || 'ops.mjs does not export childEnv');
    else {
      const e = O.childEnv({ OMNIKOM_RUN_ID: 'x', PROD_DB_URL: 'x', DATABASE_URL: 'x', PATH: 'p' });
      check('wall 9: childEnv({OMNIKOM_RUN_ID, PROD_DB_URL, DATABASE_URL, PATH}) keeps only PATH', JSON.stringify(e) === '{"PATH":"p"}', JSON.stringify(e));
    }
  }

  // ---------- the engine commands the tool may start (the list may only shrink) ----------
  if (want(10)) {
    const ALLOW = ['seo resume', 'seo rule', 'seo run', 'seo station', 'seo status', 'seo vantage', 'skill check'];   // from ops.mjs of 2026-12-06
    const FORBIDDEN = ['take', 'publish', 'apply', 'land', 'lead', 'promote', 'deploy'];
    const text = readFileSync(join(SUT, 'ops.mjs'), 'utf8');
    const pairs = [...text.matchAll(/\[CLI,\s*"([^"]+)",\s*"([^"]+)"/g)].map(m => m[1] + ' ' + m[2]);
    const opens = (text.match(/\[CLI\b/g) || []).length;
    check('wall 10: every [CLI, ...] in ops.mjs starts with two quoted words (' + pairs.length + ' pairs)', pairs.length > 0 && opens === pairs.length, opens + ' [CLI occurrences, ' + pairs.length + ' pairs');
    const extra = [...new Set(pairs)].filter(p => !ALLOW.includes(p));
    check('wall 10: every engine command pair of ops.mjs is in the allow list', extra.length === 0, 'not in the list: ' + extra.join('; '));
    const bad = ALLOW.filter(p => p.split(' ').some(w => FORBIDDEN.includes(w)));
    check('wall 10: the allow list holds none of take, publish, apply, land, lead, promote, deploy', bad.length === 0, bad.join('; '));
  }

  // ---------- 127.0.0.1 only ----------
  if (want(11)) {
    check('wall 11: serve.mjs has one listen call and it names 127.0.0.1', listenOk, listens.join(' | '));
    check('wall 11: the start line of the running server names 127.0.0.1', /127\.0\.0\.1/.test(startLine), startLine || 'no server was started: ' + (listenOk ? out.trim().slice(-200) : 'its listen call does not name 127.0.0.1'));
  }
} finally {
  stopServer();
  await sleep(300);
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* still held */ }
}
for (const l of failLines) console.log(l);
console.log('staff-tool tests: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
