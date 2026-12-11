import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { EngineError } from './errors.mjs';

// The one registry of the five US exits (ENGINE-F21). net.mjs, engine.mjs, us-browser-reader.mjs and work-browser.mjs read their port and IP from here and keep no math of their own.
// socksPort: us=us1=1081 ... us5=1085. expectIp: the IP the exit must show, or null when it is not measured: then the gate checks loc=US only.
// OMNIKOM_EXIT_IPS (JSON object {"us":"<ip>", "us2":"<ip>"} or the path of a JSON file) sets the IPs; it is read once, when this module loads.
export const NAMES = Object.freeze(['us', 'us2', 'us3', 'us4', 'us5']);
const DEFAULT_US_IP = '34.42.198.254';

export function loadExits(env = process.env) {
  let ips = {}, listed = false;
  const raw = (env.OMNIKOM_EXIT_IPS || '').trim();
  if (raw) {
    const text = raw.startsWith('{') ? raw : fs.readFileSync(raw, 'utf8');
    ips = JSON.parse(text);
    // every exit the run uses needs an entry: an IP, or an explicit null (not measured). The base exit us is read at load; the others are refused by name in checkExit.
    if (!Object.hasOwn(ips, 'us')) throw new EngineError('EXIT_NOT_US', 'OMNIKOM_EXIT_IPS has no entry for the exit us (an IP, or null for not measured)', { exit: 'us' });
    listed = true;
  } else ips = { us: DEFAULT_US_IP };
  return Object.freeze(Object.fromEntries(NAMES.map((name, i) => [name, Object.freeze({ name, socksPort: 1081 + i, expectIp: ips[name] || null, notListed: listed && !Object.hasOwn(ips, name) })])));
}
export const EXITS = loadExits();

export function exitFor(name = 'us', exits = EXITS) {
  const key = name === 'us1' ? 'us' : name;
  return Object.hasOwn(exits, key) ? exits[key] : null;
}
// collect's own concurrency option is a cap on the lanes: min(option, live exits); no option, or a bad one, uses every live exit
export function laneCap(option, live) { const n = Number(option); return Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), live) : live; }
export function portForExit(name, exits = EXITS) { const e = exitFor(name || 'us', exits); return e ? e.socksPort : null; }
export function exitForPort(port, exits = EXITS) { return Object.values(exits).find((e) => e.socksPort === port) || null; }
// what engine.mjs launches a browser with for an exit name; null for a name that is not an exit
export function usEgress(name, exits = EXITS) {
  const e = exitFor(name, exits);
  return e ? { proxy: { server: 'socks5://127.0.0.1:' + e.socksPort }, locale: 'en-US', timezoneId: 'America/Chicago' } : null;
}

function curlTrace(port) {
  return execFileSync('curl.exe', ['-s', '-m', '20', '--socks5-hostname', '127.0.0.1:' + port, 'https://www.cloudflare.com/cdn-cgi/trace'], { encoding: 'utf8', timeout: 25000 });
}
const CACHE = new Map();
// The gate: the exit must show loc=US; its IP is compared only when the registry holds one. A pass is kept per exit for the run (this process).
export async function checkExit(name, { exits = EXITS, trace = curlTrace, cache = CACHE } = {}) {
  const ex = exitFor(name, exits);
  if (!ex) throw new EngineError('EXIT_NOT_US', 'unknown exit ' + name, { exit: name });
  if (ex.notListed) throw new EngineError('EXIT_NOT_US', ex.name + ' has no entry in OMNIKOM_EXIT_IPS (an IP, or null for not measured)', { exit: ex.name });
  const key = ex.name;
  if (cache.has(key)) return cache.get(key);
  let out;
  try { out = await trace(ex.socksPort, ex.name); }
  catch (e) { throw new EngineError('EXIT_DOWN', ex.name + ' port ' + ex.socksPort + ' did not answer', { exit: ex.name, cause: e }); }
  const loc = (String(out).match(/^loc=(\S+)/m) || [])[1];
  const ip = (String(out).match(/^ip=(\S+)/m) || [])[1];
  if (loc !== 'US') throw new EngineError('EXIT_NOT_US', 'loc=' + loc, { exit: ex.name });
  if (ex.expectIp && ip !== ex.expectIp) throw new EngineError('EXIT_NOT_US', 'ip=' + ip + ' expected ' + ex.expectIp, { exit: ex.name });
  const res = Object.freeze({ ok: true, name: ex.name, loc, ip });
  cache.set(key, res);
  return res;
}
