import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
const run = promisify(execFile);

// us=us1=1081, us2=1082 ... us5=1085 — same mapping as engine.resolveUs (keep in sync)
export function portForExit(name) {
  const m = /^us(\d*)$/.exec(name || 'us');
  if (!m) return null;
  const n = m[1] ? +m[1] : 1;
  return 1080 + n;
}
export async function exitStatus(name = 'us') {
  const port = portForExit(name);
  if (!port) return { name, port: null, loc: null, ip: null, us: false, error: 'unknown exit ' + name };
  try {
    const { stdout } = await run('curl.exe', ['-s', '-m', '20', '--socks5-hostname', '127.0.0.1:' + port, 'https://www.cloudflare.com/cdn-cgi/trace'], { timeout: 25000 });
    const loc = (stdout.match(/^loc=(\w+)/m) || [])[1];
    const ip = (stdout.match(/^ip=([\d.]+)/m) || [])[1];
    return { name, port, loc, ip, us: loc === 'US' };
  } catch (e) { return { name, port, loc: null, ip: null, us: false, error: String(e.message).slice(0, 80) }; }
}
export async function usExit() { return exitStatus('us'); }
export async function ensureUsExit(name = 'us') {
  const e = await exitStatus(name);
  if (!e.us) throw new Error('FAIL-CLOSED: egress not US (name=' + name + ', loc=' + e.loc + ', ip=' + e.ip + ')');
  return e;
}
// Verify every requested exit is a live US tunnel. The base 'us' is mandatory (fail-closed); other lanes that are down are dropped with a warning, never run on the real IP.
export async function ensureExits(names = ['us']) {
  const uniq = [...new Set(names)];
  const checks = await Promise.all(uniq.map(exitStatus));
  const base = checks.find(c => c.name === 'us') || (await exitStatus('us'));
  if (!base.us) throw new Error('FAIL-CLOSED: base us exit not US (' + JSON.stringify(base) + ')');
  const live = checks.filter(c => c.us).map(c => c.name);
  const dead = checks.filter(c => !c.us);
  return { live: live.length ? live : ['us'], dead, base, checks };
}

import { startBridge } from './socks-http-bridge.mjs';
let _bridge = null;
export async function ensureBridge() {
  if (_bridge) return 'http://127.0.0.1:1080';
  await ensureUsExit();                 // fail-closed: tunnel must be US first
  _bridge = await startBridge({ listen: 1080, socksPort: 1081 });
  return 'http://127.0.0.1:1080';
}

// A per-exit HTTP bridge so the ONE transport (transport.request) can swap the got-scraping path onto
// another live US lane on a bot-catch. 'us'/'us1' keeps the canonical 1080 bridge (engine + legacy
// callers expect it); every other lane gets its own cached bridge on a unique local port.
const _bridges = new Map();   // key 'usN' -> { server, proxyUrl }
export async function ensureBridgeFor(egress = 'us') {
  const socksPort = portForExit(egress);
  if (!socksPort) throw new Error('ensureBridgeFor: unknown exit ' + egress);
  if (egress === 'us' || egress === 'us1' || socksPort === 1081) return ensureBridge();
  const key = 'us' + (socksPort - 1080);
  const have = _bridges.get(key);
  if (have) return have.proxyUrl;
  await ensureUsExit(egress);                 // fail-closed: the swap target must itself be a live US lane
  const listen = 2000 + socksPort;            // unique local HTTP port per exit, clear of 1080
  const server = await startBridge({ listen, socksPort });
  const proxyUrl = 'http://127.0.0.1:' + listen;
  _bridges.set(key, { server, proxyUrl });
  return proxyUrl;
}
export function stopBridge() {
  if (_bridge) { _bridge.close(); _bridge = null; }
  for (const { server } of _bridges.values()) { try { server.close(); } catch {} }
  _bridges.clear();
}

// CLI healthcheck: `node src/net.mjs status [us us2 ...]` prints each exit's loc/ip/US and exits non-zero when the base 'us'
// tunnel is down — an HONEST egress check (the module used to load and exit 0 silently, which read as a false "tunnel up").
const __isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1] || '').toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (__isMain) {
  const names = process.argv.slice(2).filter((a) => /^us\d*$/.test(a));
  const checks = await Promise.all((names.length ? names : ['us']).map(exitStatus));
  for (const c of checks) console.log(`${c.name}: port=${c.port} loc=${c.loc || '(none)'} ip=${c.ip || '(none)'} us=${c.us}${c.error ? ' error=' + c.error : ''}`);
  const base = checks.find((c) => c.name === 'us') || checks[0];
  if (!base || !base.us) { console.log('DOWN: base US tunnel is not up — fail-closed; no capture may run'); process.exit(1); }
  console.log('UP: base US egress verified'); process.exit(0);
}
