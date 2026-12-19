// Loaded with `node --import scripts/netguard-import.mjs <script>` for EVERY test (ci-tests.mjs, lib-test-kit.mjs at its top, NODE_OPTIONS in node children).
// Three refusals, all logged to PEWP_NETGUARD_LOG when it is set; nothing here talks to a network:
//  1. fetch, http and https: every non-local request (local = 127.0.0.1, localhost, ::1).
//  2. child processes (TEST-PRELOAD, 2026-12-11: a test with a missing stub opened six real Edges): spawn, spawnSync, exec, execSync, execFile,
//     execFileSync and fork refuse every program but node itself (process.execPath), git, and taskkill/kill on a pid this process spawned.
//     cmd.exe and any shell option (shell: true; exec and execSync always use a shell) are refused. A test that truly needs one names it in
//     process.env.PEWP_GUARD_ALLOW (comma list: a program name without .exe, "cmd", "shell", or an exact path; a bare msedge name allows nothing), with the reason in a comment beside it.
//     taskkill and kill pass only on a pid this process spawned (or an exact "pid:<n>" entry for a descendant the test recorded), also when "taskkill" is named.
//     The job holder of lib-browser-job.mjs (powershell -File holder-*.ps1 in a job cache folder) is judged by the browser it starts (G13).
//     The refusal throws "TEST GUARD: refused child <program>".
//  3. sockets (net.Socket.prototype.connect, so net.connect, net.createConnection, tls.connect and undici): a non-local host, and on a local
//     host the US exits 1081-1085 and the owner's debug Edge 9333. Throws "TEST GUARD: refused socket <host>:<port>".
//  4. the other routes out (review 2026-12-12): fork's execPath option, process.binding of spawn/socket bindings, a worker thread (it has no
//     preload of its own; PEWP_GUARD_ALLOW "worker" names one), UDP (dgram connect/send, same rule as sockets), DNS of a non-local name.
// A node child gets this file in its NODE_OPTIONS, so the guard follows every node a test starts.
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import util from "node:util";
import cp from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns";
import wt from "node:worker_threads";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { syncBuiltinESMExports } from "node:module";

const SELF = import.meta.url;
const log = (s) => { if (process.env.PEWP_NETGUARD_LOG) { try { fs.appendFileSync(process.env.PEWP_NETGUARD_LOG, s + "\n"); } catch {} } };
const local = (h) => /^(127\.0\.0\.1|localhost|\[::1\]|::1)$/.test(String(h || ""));
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === "string" ? input : input?.url ?? String(input);
  let h = ""; try { h = new URL(url).hostname; } catch {}
  if (!local(h)) { log(url); return Promise.reject(new Error("NETWORK GUARD: refused non-local request " + url)); }
  return realFetch(input, init);
};
for (const mod of [http, https]) for (const fn of ["request", "get"]) {
  const real = mod[fn];
  mod[fn] = function (...a) {
    const o = a[0];
    const h = typeof o === "string" ? (() => { try { return new URL(o).hostname; } catch { return ""; } })() : o instanceof URL ? o.hostname : (o?.hostname || o?.host || "");
    if (!local(String(h).replace(/:\d+$/, "")) && !allowedRaw().has("socket:" + String(h).replace(/:\d+$/, "").toLowerCase())) { log(fn + " " + h); throw new Error("NETWORK GUARD: refused non-local request " + h); }
    return real.apply(this, a);
  };
}

// ---- sockets ----
const BLOCKED_PORTS = new Set([1081, 1082, 1083, 1084, 1085, 9333]);
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  let o = a[0];
  if (Array.isArray(o)) o = o[0];
  else if (typeof o === "number" || (typeof o === "string" && /^\d+$/.test(o))) o = { port: Number(o), host: typeof a[1] === "string" ? a[1] : undefined };
  if (o && typeof o === "object" && !o.path) {
    const host = String(o.host || o.hostname || "localhost"), port = Number(o.port);
    if ((!local(host) && !allowedRaw().has("socket:" + host.toLowerCase())) || BLOCKED_PORTS.has(port)) { const m = "TEST GUARD: refused socket " + host + ":" + port; log(m); throw new Error(m); }
  }
  return realConnect.apply(this, a);
};

// ---- child processes ----
const real = { spawn: cp.spawn, spawnSync: cp.spawnSync, exec: cp.exec, execSync: cp.execSync, execFile: cp.execFile, execFileSync: cp.execFileSync, fork: cp.fork };
export const rawChild = real;   // for test-test-guard.mjs only: it starts children with their own guard and their own NODE_OPTIONS
const norm = (p) => path.resolve(String(p)).toLowerCase();
const nameOf = (f) => path.basename(String(f).replace(/\\/g, "/")).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, "");
const allowedRaw = () => new Set(String(process.env.PEWP_GUARD_ALLOW || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
const NAME_NEVER = new Set(["msedge", "edge"]);   // a browser of the owner is never allowed by its bare name: only by an exact path
const isPathEntry = (x) => /[\\/]/.test(x);
const allowed = () => new Set([...allowedRaw()].filter((x) => !x.startsWith("socket:") && !isPathEntry(x)).map(nameOf).filter((x) => !NAME_NEVER.has(x)));
const allowedPaths = () => new Set([...allowedRaw()].filter((x) => isPathEntry(x)).map(norm));   // an exact path: that binary only
const ownPids = new Set();
const refuse = (what) => { const m = "TEST GUARD: refused child " + what; log(m); throw new Error(m); };
const isNode = (f) => nameOf(f) === "node" && (path.isAbsolute(String(f)) ? norm(f) === norm(process.execPath) : true);
const objAt = (a, i) => (a[i] && typeof a[i] === "object" && !Array.isArray(a[i]) ? a[i] : null);

// The job holder of lib-browser-job.mjs (Windows: the browser runs inside a kill-on-close job object, BROWSER-JOB-OBJECT): Windows PowerShell 5.1 at its
// one path with the holder's own argv (-File holder-<mode>-<hash>.ps1 in a job cache folder of cacheDir(), then the browser and its args). The guard judges
// the BROWSER it starts by the same rules as a direct spawn (a named Chrome or node passes, msedge is refused); any other powershell line stays refused
// unless "powershell" is named (fix-winreports 2026-12-19: test-reports.mjs case G and every PNG render were refused at powershell.exe on Windows).
const HOLDER_PS = () => path.join(process.env.SystemRoot || process.env.windir || "", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const HOLDER_ARGS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"];
const holderDirs = () => [process.env.OMNIKOM_JOB_CACHE, path.join(path.dirname(fileURLToPath(SELF)), ".job-cache"), path.join(os.tmpdir(), "omnikom-job-cache")].filter(Boolean).map(norm);
function jobHolder(file, args) {
  if (norm(file) !== norm(HOLDER_PS()) || !Array.isArray(args) || args.length < 7 || !HOLDER_ARGS.every((x, i) => String(args[i]) === x)) return null;
  const script = String(args[5]);
  if (!/^holder-(cache|compile)-[0-9a-f]{16}\.ps1$/.test(path.basename(script)) || !holderDirs().includes(norm(path.dirname(script)))) return null;
  return { exe: String(args[6]), args: args.slice(7) };
}

function check(file, args, opts) {
  const shown = path.basename(String(file).replace(/\\/g, "/"));
  const n = nameOf(file), allow = allowed();
  if (opts && opts.shell) { if (!allow.has("shell")) refuse("shell " + shown); return true; }   // a named shell line: the programs it starts are guarded through NODE_OPTIONS
  if (norm(file) === norm(process.execPath) || /^node(\.exe)?$/i.test(String(file))) return true;   // node itself (a bare "node"; a path such as ./node.exe is another program)
  const job = opts && opts.shell ? null : jobHolder(file, args);
  if (job) return check(job.exe, job.args, {});   // true (node in the job): its env carries this guard through the holder
  if (n === "cmd" && !allow.has("cmd")) refuse(shown);
  if (n === "taskkill" || n === "kill") {   // before the allow list: naming taskkill never opens it to a pid this process did not spawn
    const list = (args || []).map(String);
    const pids = n === "taskkill" ? list.filter((x, i) => /^\/pid$/i.test(list[i - 1] || "")) : list.filter((x) => /^\d+$/.test(x));
    if (pids.length && pids.every((p) => ownPids.has(Number(p)) || allowedRaw().has("pid:" + Number(p)))) return false;   // "pid:<n>" in the allow list: a descendant pid the test itself recorded
    refuse(shown + " on a pid this process did not spawn");
  }
  if (n === "git" || allow.has(n) || allowedPaths().has(norm(file))) return false;
  refuse(shown);
}
// the env of a node child carries this guard: appended to NODE_OPTIONS, whatever the caller put there (also an empty string)
function withGuardEnv(a, optIdx) {
  const o = objAt(a, optIdx), base = (o && o.env) || process.env, cur = String(base.NODE_OPTIONS || "");
  if (cur.includes(SELF)) return a;
  const env = { ...base, NODE_OPTIONS: (cur + " --import " + SELF).trim() };
  const b = a.slice();
  if (o) b[optIdx] = { ...o, env }; else b.splice(optIdx, 0, { env });
  return b;
}
const optIndex = (a) => (Array.isArray(a[1]) ? 2 : 1);
const wrapSpawn = (name, isSync) => function (...a) {
  const args = Array.isArray(a[1]) ? a[1] : [], i = optIndex(a), opts = objAt(a, i);
  const node = check(a[0], args, opts);
  const r = real[name].apply(this, node ? withGuardEnv(a, i) : a);
  const pid = isSync ? r && r.pid : r && r.pid;
  if (pid) ownPids.add(pid);
  return r;
};
const wrapFile = (name) => function (...a) {
  const args = Array.isArray(a[1]) ? a[1] : [], i = optIndex(a), opts = objAt(a, i);
  const node = check(a[0], args, opts);
  const r = real[name].apply(this, node ? withGuardEnv(a, i) : a);
  if (r && r.pid) ownPids.add(r.pid);
  return r;
};
const wrapShell = (name) => function (...a) {
  const first = String(a[0] || "").trim().split(/\s+/)[0];
  if (!allowed().has("shell")) refuse("shell " + (first ? path.basename(first.replace(/\\/g, "/")) : "(empty)"));
  const r = real[name].apply(this, withGuardEnv(a, 1));
  if (r && r.pid) ownPids.add(r.pid);
  return r;
};
cp.spawn = wrapSpawn("spawn"); cp.spawnSync = wrapSpawn("spawnSync", true);
cp.execFile = wrapFile("execFile"); cp.execFileSync = function (...a) { const args = Array.isArray(a[1]) ? a[1] : [], i = optIndex(a), node = check(a[0], args, objAt(a, i)); return real.execFileSync.apply(this, node ? withGuardEnv(a, i) : a); };
cp.exec = wrapShell("exec"); cp.execSync = wrapShell("execSync");
cp.fork = function (mod, ...rest) {
  const a = [mod, ...rest], args = Array.isArray(a[1]) ? a[1] : [], i = optIndex(a), fo = objAt(a, i);
  if (fo && fo.execPath) check(fo.execPath, [], fo);   // fork starts its execPath option, not always node
  const r = real.fork.apply(this, withGuardEnv(a, i));
  if (r && r.pid) ownPids.add(r.pid);
  return r;
};
for (const k of ["exec", "execFile"]) cp[k][util.promisify.custom] = (...a) => new Promise((res, rej) => { cp[k](...a, (err, stdout, stderr) => (err ? rej(Object.assign(err, { stdout, stderr })) : res({ stdout, stderr }))); });
// ---- the other routes out (review 2026-12-12): raw bindings, worker threads (no preload of their own), UDP, DNS ----
const realBinding = process.binding;
process.binding = function (name) { if (["spawn_sync", "process_wrap", "tcp_wrap", "udp_wrap", "cares_wrap"].includes(String(name))) refuse("binding " + name); return realBinding.apply(this, arguments); };
const RealWorker = wt.Worker;
// A worker thread does not carry this guard by itself: the wrapper loads it in the worker (execArgv --import, merged with the caller's), and starts only a worker
// whose code is eval code or a local file in the repo or the temp folder (no data: or http code). PEWP_GUARD_ALLOW "worker" lifts the file rule, not the guard in the worker.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(SELF)), "..", "..", "..");
const inside = (p, root) => { const r = path.relative(norm(root), norm(p)); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
const workerFile = (f, o) => {
  if (o && o.eval) return true;   // eval code runs in the worker, which carries this guard like a file worker
  try {
    const p = f instanceof URL ? (f.protocol === "file:" ? fileURLToPath(f) : null) : /^file:/i.test(String(f)) ? fileURLToPath(String(f)) : /^[a-z][a-z0-9+.-]+:/i.test(String(f)) && !/^[a-z]:[\\/]/i.test(String(f)) ? null : path.resolve(String(f));
    return !!p && (inside(p, REPO_ROOT) || inside(p, os.tmpdir()));
  } catch { return false; }
};
wt.Worker = class extends RealWorker {
  constructor(f, o, ...rest) {
    if (!allowed().has("worker") && !workerFile(f, o)) refuse("worker");
    const ea = [...((o && o.execArgv) || process.execArgv)];
    if (!ea.some((x) => String(x).includes(SELF))) ea.push("--import", SELF);
    // an eval worker does not run --import before its code: it loads the guard first, as its own first statement
    const code = o && o.eval && typeof f === "string" ? "require(" + JSON.stringify(fileURLToPath(SELF)) + ");" + f : f;
    super(code, { ...(o || {}), execArgv: ea }, ...rest);
  }
};
const udpCheck = (host, port) => { host = String(host || "localhost"); if ((!local(host) && !allowedRaw().has("socket:" + host.toLowerCase())) || BLOCKED_PORTS.has(Number(port))) { const m = "TEST GUARD: refused socket " + host + ":" + port; log(m); throw new Error(m); } };
const realUdpConnect = dgram.Socket.prototype.connect, realUdpSend = dgram.Socket.prototype.send;
dgram.Socket.prototype.connect = function (port, host, ...r) { udpCheck(typeof host === "string" ? host : "", port); return realUdpConnect.call(this, port, host, ...r); };
dgram.Socket.prototype.send = function (msg, ...r) {
  const v = r.filter((x) => typeof x !== "function"), long = typeof v[0] === "number" && typeof v[1] === "number" && v.length >= 3;
  const port = long ? v[2] : v[0], host = long ? v[3] : v[1];
  if (port !== undefined && port !== null) udpCheck(host, port);
  return realUdpSend.call(this, msg, ...r);
};
const dnsCheck = (h) => { const s = String(h || ""); if (!local(s) && !allowedRaw().has("socket:" + s.toLowerCase())) { const m = "TEST GUARD: refused dns " + s; log(m); throw new Error(m); } };
const DNS_FNS = ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "resolveAny", "resolveCaa", "resolveCname", "resolveMx", "resolveNaptr", "resolveNs", "resolvePtr", "resolveSoa", "resolveSrv", "resolveTxt", "reverse"];
for (const o of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) for (const k of DNS_FNS) if (typeof o[k] === "function") { const rf = o[k]; o[k] = function (h, ...r) { dnsCheck(h); return rf.call(this, h, ...r); }; }
syncBuiltinESMExports();
