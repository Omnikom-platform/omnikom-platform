// us-browser-reader-lanes.test.mjs -- no browser, no network. Two parallel lanes (withEdge) must each connect to their OWN Edge:
// the stub launcher gives every profile its own DevToolsActivePort port; a fixed shared port sends lane 2 to lane 1's browser.
// Run: node --test --test-timeout=60000 test/us-browser-reader-lanes.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { withEdge } from '../src/us-browser-reader.mjs';

function stubs() {
  const servers = [], own = new Map();           // profile dir name -> its own port
  const spawn = (_exe, args) => {
    const arg = (k) => (args.find((a) => a.startsWith(k + '=')) || '').slice(k.length + 1);
    const dir = arg('--user-data-dir'), name = path.basename(dir), want = +arg('--remote-debugging-port');
    const srv = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ webSocketDebuggerUrl: 'ws://127.0.0.1:' + srv.address().port + '/devtools/browser/' + name }));
    });
    servers.push(srv);
    const up = () => { own.set(name, srv.address().port); fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), srv.address().port + '\n/devtools/browser/' + name); };
    srv.once('error', () => srv.listen(0, '127.0.0.1', up));   // a taken fixed port: Edge falls back to a random one, as the real one does
    srv.listen(want > 0 ? want : 0, '127.0.0.1', up);
    return { pid: undefined, kill() {} };
  };
  const cdpConn = (url) => ({
    url, ready: Promise.resolve(),
    send: async (m) => (m === 'Target.createTarget' ? { targetId: 'T-' + url.split('/').pop() } : {}),
    on() { return () => {}; }, close() {},
  });
  return { servers, own, deps: { spawn, cdpConn, exitIsUS: async () => ({ ok: true }), taskkill() {} } };   // a recorded-nothing seam: no real taskkill, and the stub's pid is undefined
}

test('L1 two parallel lanes each connect to their own Edge port', async () => {
  const s = stubs();
  const prevLocal = process.env.LOCALAPPDATA, base = fs.mkdtempSync(path.join(os.tmpdir(), 'lanes-')); process.env.LOCALAPPDATA = base;   // the reader's profile root: this test's own temp folder, never the machine's
  // PROFILE-WARM: withEdge takes only a profile folder marked warm; each lane gets its own invented warm profile (profile.json state warm)
  const dirs = [['omnikom-chrome-us-a', 'us'], ['omnikom-chrome-us2-a', 'us2']].map(([n, e]) => { const d = path.join(base, n); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'profile.json'), JSON.stringify({ state: 'warm', exit: e })); return d; });   // lane 2 runs on socksPort 1082 = exit us2: its profile is marked us2 (a profile is never shared between exits)
  const lane = (socksPort, profileDir) => withEdge({ profileDir, socksPort, deps: s.deps }, async (conn) => conn.url);   // one Edge per warm profile: parallel lanes are two profiles
  let urls;
  try { urls = await Promise.all([lane(1081, dirs[0]), lane(1082, dirs[1])]); } finally { for (const x of s.servers) x.close(); if (prevLocal === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = prevLocal; fs.rmSync(base, { recursive: true, force: true, maxRetries: 0 }); }
  assert.equal(urls.length, 2);
  for (const u of urls) {
    const m = u.match(/:(\d+)\/devtools\/page\/T-(.+)$/);
    assert.ok(m, 'page url shape: ' + u);
    assert.equal(+m[1], s.own.get(m[2]), 'lane ' + m[2] + ' connected to port ' + m[1] + ', its own is ' + s.own.get(m[2]));
  }
  assert.notEqual(urls[0].match(/:(\d+)\//)[1], urls[1].match(/:(\d+)\//)[1], 'the two lanes use different ports');
});