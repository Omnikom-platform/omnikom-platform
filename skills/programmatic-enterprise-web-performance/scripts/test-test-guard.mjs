// Usage: node test-test-guard.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// TEST-PRELOAD (2026-12-11): every PEWP test runs under netguard-import.mjs, which refuses an outside program, a socket to the US exits (1081-1085),
// the owner's debug Edge (9333) or a non-local host, and any fetch from the internet. G1 a child program (msedge.exe) is refused by name and logged;
// G2 sockets: own loopback port connects, 1081/9333/non-local throw; G3 node children run and are guarded too (NODE_OPTIONS); G4 ci-tests.mjs starts
// each test under the guard; G5 a kit test run by hand is guarded through lib-test-kit's import; G6 the real us-browser-reader with no stub is refused
// and never opens Edge; G7 cmd.exe, shell: true and exec are refused unless PEWP_GUARD_ALLOW names them; git passes; taskkill only on an own pid.
// Every probe child runs with a TRIPWIRE loaded first (inside the guard): a call the guard lets through ends in "TRIPWIRE", never in a real program
// or a real socket, and PATH is an empty folder. No network, no Edge, no client data.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { mkTmp, rmTmp, W, checker, main } from "./lib-test-kit.mjs";
import { rawChild } from "./netguard-import.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const url = (p) => pathToFileURL(p).href;

const TRIPWIRE = [
  'import cp from "node:child_process"; import net from "node:net"; import { syncBuiltinESMExports } from "node:module";',
  'const real = { ...cp };',
  'const okFile = (f) => { const n = String(f).replace(/\\\\/g, "/").split("/").pop().toLowerCase().replace(/\\.exe$/, ""); return f === process.execPath || n === "node" || n === "git" || n === "taskkill"; };',
  'for (const k of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) cp[k] = function (f, ...r) { if (k !== "exec" && k !== "execSync" && k !== "fork" && okFile(f)) return real[k].call(this, f, ...r); throw new Error("TRIPWIRE: real " + k + " reached " + f); };',
  'const rc = net.Socket.prototype.connect;',
  'net.Socket.prototype.connect = function (...a) { let o = a[0]; if (Array.isArray(o)) o = o[0]; if (o && typeof o === "object" && String(o.port) === process.env.OWN_PORT) return rc.apply(this, a); throw new Error("TRIPWIRE: real connect " + (o && o.host) + ":" + (o && o.port)); };',
  'import dns from "node:dns"; import dgram from "node:dgram";',
  'const twLocal = (h) => /^(localhost|127\\.0\\.0\\.1)$/.test(String(h));',
  'for (const k of ["lookup", "resolve", "resolve4"]) { const rd = dns[k]; dns[k] = function (h, ...r) { if (twLocal(h)) return rd.call(this, h, ...r); throw new Error("TRIPWIRE: real dns " + h); }; }',
  'dns.promises.lookup = (h) => { throw new Error("TRIPWIRE: real dns " + h); };',
  'dgram.Socket.prototype.send = function () { throw new Error("TRIPWIRE: real udp send"); };',
  'syncBuiltinESMExports();',
].join("\n");

const G1 = [
  'import { spawn } from "node:child_process";',
  'for (const f of ["msedge.exe", "C:\\\\Program Files\\\\Microsoft\\\\Edge\\\\Application\\\\msedge.exe"]) {',
  '  try { spawn(f, ["--x"]).on("error", (e) => console.log("G1 async " + e.message)); console.log("G1 no throw " + f); } catch (e) { console.log("G1 threw: " + e.message); }',
  '}',
].join("\n");
const G2 = [
  'import net from "node:net"; import tls from "node:tls";',
  'const srv = net.createServer((s) => s.end()); await new Promise((r) => srv.listen(0, "127.0.0.1", r)); process.env.OWN_PORT = String(srv.address().port);',
  'const t = (l, f) => { try { f(); console.log(l + " no throw"); } catch (e) { console.log(l + " threw: " + e.message); } };',
  'const own = await new Promise((r) => { const s = net.connect(srv.address().port, "127.0.0.1", () => { s.destroy(); r("connected"); }); s.on("error", (e) => r("error " + e.message)); });',
  'console.log("own: " + own);',
  'for (const p of [1081, 1085, 9333]) t("port" + p, () => net.connect(p, "127.0.0.1").on("error", () => {}));',
  't("createConnection", () => net.createConnection({ port: 1082, host: "localhost" }).on("error", () => {}));',
  't("remote", () => net.connect(443, "example.com").on("error", () => {}));',
  't("tls", () => tls.connect(443, "example.com").on("error", () => {}));',
  'srv.close(); process.exit(0);',
].join("\n");
const G3A = [
  'import { spawn } from "node:child_process";',
  'const c = spawn(process.execPath, [process.argv[2]], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NODE_OPTIONS: "" } });',
  'c.stdout.on("data", (d) => process.stdout.write(d)); c.stderr.on("data", (d) => process.stdout.write(d)); c.on("close", (code) => console.log("G3 grandchild exit " + code));',
].join("\n");
const G3B = [
  'import { spawn } from "node:child_process";',
  'console.log("G3 grandchild ran");',
  'try { spawn("msedge.exe", []).on("error", (e) => console.log("G3 async " + e.message)); console.log("G3 no throw"); } catch (e) { console.log("G3 grandchild threw: " + e.message); }',
].join("\n");
const G4 = [
  'import { spawn } from "node:child_process";',
  'try { spawn("msedge.exe", []).on("error", () => {}); console.log("G4 no throw"); } catch (e) { console.log("G4 stub threw: " + e.message); }',
].join("\n");
const G6 = [
  'const m = (e) => String((e && e.message) || e).slice(0, 160);',
  'import fs from "node:fs"; import path from "node:path";',
  'const warmDir = path.join(process.env.LOCALAPPDATA, "omnikom-chrome-us-a"); fs.mkdirSync(warmDir, { recursive: true }); fs.writeFileSync(path.join(warmDir, "profile.json"), JSON.stringify({ state: "warm", exit: "us" }));   // an invented warm profile in a temp root, so the launcher passes its warm check and reaches the launch',
  'const { read, withEdge } = await import(process.argv[2]);',
  'try { await read({ query: "invented query" }); console.log("G6a resolved"); } catch (e) { console.log("G6a threw: " + m(e)); }',
  'try { await withEdge({ socksPort: 1081, profileDir: warmDir, deps: { exitIsUS: async () => ({ ok: true }) } }, async () => 1); console.log("G6b resolved"); } catch (e) { console.log("G6b threw: " + m(e)); }',
].join("\n");
const G7 = [
  'import { spawn, spawnSync, exec } from "node:child_process";',
  'const t = (l, f) => { try { f(); console.log(l + " ok"); } catch (e) { console.log(l + " threw: " + e.message); } };',
  't("cmd", () => spawnSync("cmd.exe", ["/c", "exit"], { timeout: 10000 }));',
  't("shell", () => spawnSync("git", ["--version"], { shell: true, timeout: 10000 }));',
  't("exec", () => exec("git --version", () => {}));',
  't("git", () => spawnSync("git", ["--version"], { timeout: 10000 }));',
  't("taskkill-foreign", () => spawnSync("taskkill", ["/PID", "999999", "/F"], { timeout: 10000 }));',
  'const c = spawn(process.execPath, [process.argv[2]], { stdio: "ignore" });',
  't("taskkill-own", () => spawnSync("taskkill", ["/PID", String(c.pid), "/F"], { timeout: 10000 }));',
  'c.kill();',
].join("\n");

// G8 (review, 2026-12-12): the other routes out: fork's execPath, a relative ./node.exe, process.binding, a worker thread (no preload of its own), UDP, DNS
const G8 = [
  'import cp from "node:child_process"; import dgram from "node:dgram"; import dns from "node:dns"; import { Worker } from "node:worker_threads";',
  'const t = (l, f) => { try { f(); console.log(l + " no throw"); } catch (e) { console.log(l + " threw: " + e.message); } };',
  't("fork", () => cp.fork(process.argv[2], [], { execPath: "C:/nope/msedge.exe", timeout: 5000 }).on("error", () => {}));',
  't("relnode", () => cp.spawnSync("./node.exe", [], { timeout: 5000 }));',
  't("binding", () => process.binding("spawn_sync"));',
  't("worker", () => { const w = new Worker(new URL("data:text/javascript,1")); w.on("error", () => {}); w.unref(); });',
  't("udp-connect", () => { const s = dgram.createSocket("udp4"); s.on("error", () => {}); s.unref(); s.connect(9, "192.0.2.1"); });',
  't("udp-send", () => { const s = dgram.createSocket("udp4"); s.on("error", () => {}); s.unref(); s.send("x", 9333, "127.0.0.1"); });',
  't("dns-lookup", () => dns.lookup("example.com", () => {}));',
  't("dns-resolve", () => dns.resolve4("example.com", () => {}));',
  't("dns-promises", () => { dns.promises.lookup("example.com").catch(() => {}); });',
  't("dns-local", () => dns.lookup("localhost", () => {}));',
].join("\n");
// G9 (review, 2026-12-12): a test that names Chrome must name the binary of BOTH machines: chrome.exe here, /usr/bin/google-chrome on the GitHub runner
const G9 = [
  'import { spawnSync } from "node:child_process";',
  'for (const f of ["C:/x/chrome.exe", "/usr/bin/google-chrome"]) { try { spawnSync(f, ["--version"], { timeout: 5000 }); console.log("G9 no throw " + f); } catch (e) { console.log("G9 threw: " + e.message); } }',
].join("\n");

// G12 (fix, 2026-12-12): a worker thread on a local file runs and carries the guard; eval, data: and http code and a file outside the repo and the temp folder are refused
const G12 = [
  'import cp from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import { Worker } from "node:worker_threads"; import { pathToFileURL } from "node:url";',
  'const dir = path.dirname(process.argv[1]);',
  'const w1 = path.join(dir, "w1.mjs"), w2 = path.join(dir, "w2.mjs");',
  'fs.writeFileSync(w1, "import { parentPort } from \\"node:worker_threads\\"; parentPort.postMessage(\\"hello\\");");',
  'fs.writeFileSync(w2, "import cp from \\"node:child_process\\"; import { parentPort } from \\"node:worker_threads\\"; try { cp.spawn(\\"msedge.exe\\", []).on(\\"error\\", () => {}); parentPort.postMessage(\\"W2 worker no throw\\"); } catch (e) { parentPort.postMessage(\\"W2 worker threw: \\" + e.message); }");',
  'const run = (l, f, o) => new Promise((res) => { try { const w = new Worker(f, o); w.on("message", (m) => { console.log(l + " " + m); w.terminate(); res(); }); w.on("error", (e) => { console.log(l + " error " + e.message); res(); }); } catch (e) { console.log(l + " threw: " + e.message); res(); } });',
  'await run("W1", w1);',
  'await run("W1url", pathToFileURL(w1));',
  'await run("W1merge", w1, { execArgv: ["--no-warnings"] });',
  'await run("W2", w2);',
  'await run("W3a", "require(\\"node:worker_threads\\").parentPort.postMessage(\\"hello\\")", { eval: true });',
  'await run("W3b", "const cp = require(\\"node:child_process\\"); const pp = require(\\"node:worker_threads\\").parentPort; try { cp.spawn(\\"msedge.exe\\", []).on(\\"error\\", () => {}); pp.postMessage(\\"worker no throw\\"); } catch (e) { pp.postMessage(\\"worker threw: \\" + e.message); }", { eval: true });',
  'await run("W3data", new URL("data:text/javascript,1"));',
  'await run("W3http", new URL("http://127.0.0.1:1/x.mjs"));',
  'await run("W3out", path.resolve(process.platform === "win32" ? "C:/Windows/Temp/../x.mjs" : "/etc/x.mjs"));',
  'process.exit(0);',
].join("\n");
// G11 (fix, 2026-12-12): an allow entry may carry an exact path; a name allow for an Edge-like program allows nothing
const G11 = [
  'import { spawnSync } from "node:child_process";',
  'const t = (l, f) => { try { spawnSync(f, ["--x"], { timeout: 5000 }); console.log(l + " no throw"); } catch (e) { console.log(l + " threw: " + e.message); } };',
  't("exact", "C:/a/msedge.exe");',
  't("other", "C:/b/msedge.exe");',
].join("\n");

// G13 (fix-winreports, 2026-12-19): the browser-job holder of lib-browser-job.mjs (Windows PowerShell 5.1 at its one path, -File holder-<mode>-<hash>.ps1 in a job cache folder,
// then the browser and its args) is judged by the browser it starts: a named Chrome and node pass, msedge is refused; any other powershell line stays refused
const G13 = [
  'import { spawnSync } from "node:child_process"; import path from "node:path"; import os from "node:os";',
  'const ps = path.join(process.env.SystemRoot || process.env.windir || "", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");',
  'const holder = (dir, name, exe) => ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, name), exe, "--headless=new"];',
  'const cache = path.join(os.tmpdir(), "omnikom-job-cache"), H = "holder-cache-0123456789abcdef.ps1";',
  'const t = (l, f, a) => { try { spawnSync(f, a, { timeout: 5000 }); console.log(l + " no throw"); } catch (e) { console.log(l + " threw: " + e.message); } };',
  't("chrome", ps, holder(cache, H, "C:/x/chrome.exe"));',
  't("edge", ps, holder(cache, H, "C:/Program Files/Microsoft/Edge/Application/msedge.exe"));',
  't("node", ps, holder(cache, H, process.execPath));',
  't("otherscript", ps, holder(cache, "other.ps1", "C:/x/chrome.exe"));',
  't("otherdir", ps, holder(path.dirname(process.argv[1]), H, "C:/x/chrome.exe"));',
  't("command", ps, ["-NoProfile", "-Command", "Start-Process C:/x/chrome.exe"]);',
  't("barename", "powershell", holder(cache, H, "C:/x/chrome.exe"));',
].join("\n");

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("test-guard"), empty = path.join(tmp, "empty"), tw = path.join(tmp, "tripwire.mjs");
  fs.mkdirSync(empty); W(tw, TRIPWIRE);
  const files = {};
  for (const [k, v] of Object.entries({ G1, G2, G3A, G3B, G4, G6, G7, G8, G9, G11, G12, G13 })) { files[k] = path.join(tmp, k.toLowerCase() + ".mjs"); W(files[k], v); }
  W(path.join(tmp, "idle.mjs"), "setTimeout(() => {}, 20000);");
  let n = 0;
  // one probe child: tripwire first, then the guard of the folder under test; own PATH, own log; raw spawn (the guard of THIS process is not in the way)
  const run = (script, { args = [], env = {}, guard = true, extra = [] } = {}) => {
    const logf = path.join(tmp, "guard-" + (++n) + ".log");
    const r = rawChild.spawnSync(process.execPath, ["--import", url(tw), ...(guard ? ["--import", url(path.join(dir, "netguard-import.mjs"))] : []), ...extra, script, ...args],
      { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PATH: empty, Path: empty, NODE_OPTIONS: "", PEWP_GUARD_ALLOW: "", PEWP_NETGUARD_LOG: logf, ...env } });
    return { out: (r.stdout || "") + (r.stderr || ""), log: fs.existsSync(logf) ? fs.readFileSync(logf, "utf8") : "", code: r.status };
  };
  try {
    const g1 = run(files.G1);
    check("G1: spawn of msedge.exe (bare name and full path) throws 'TEST GUARD: refused child msedge.exe'", (g1.out.match(/TEST GUARD: refused child msedge\.exe/g) || []).length === 2 && !/TRIPWIRE|no throw/.test(g1.out), g1.out);
    check("G1: the log names the refused program", /TEST GUARD: refused child msedge\.exe/.test(g1.log), g1.log || "(empty log)");

    const g2 = run(files.G2);
    check("G2: a connect to the test's own loopback port connects", /own: connected/.test(g2.out), g2.out);
    check("G2: net.connect to 127.0.0.1:1081, 1085 and 9333 throws 'TEST GUARD: refused socket'", ["1081", "1085", "9333"].every((p) => new RegExp("port" + p + " threw: TEST GUARD: refused socket 127\\.0\\.0\\.1:" + p).test(g2.out)), g2.out);
    check("G2: createConnection to localhost:1082, a non-local host and tls.connect throw", /createConnection threw: TEST GUARD: refused socket localhost:1082/.test(g2.out) && /remote threw: TEST GUARD: refused socket example\.com:443/.test(g2.out) && /tls threw: TEST GUARD: refused socket example\.com:443/.test(g2.out), g2.out);
    check("G2: the log names the refused sockets", /refused socket 127\.0\.0\.1:1081/.test(g2.log), g2.log || "(empty log)");

    const g3 = run(files.G3A, { args: [files.G3B] });
    check("G3: spawn(process.execPath, [script]) runs the script", /G3 grandchild ran/.test(g3.out) && /G3 grandchild exit 0/.test(g3.out), g3.out);
    check("G3: that node child is guarded too (it cannot spawn msedge.exe)", /G3 grandchild threw: TEST GUARD: refused child msedge\.exe/.test(g3.out), g3.out);

    // G4: ci-tests.mjs on a stub folder: its stub test must find itself guarded
    const stub = path.join(tmp, "stub"); fs.mkdirSync(stub); W(path.join(stub, "test-stub.mjs"), G4);
    W(path.join(stub, "ci-tests.json"), [{ file: "test-stub.mjs", plain: [], mutants: [] }]);
    const logf4 = path.join(tmp, "g4.log");
    const r4 = rawChild.spawnSync(process.execPath, [path.join(dir, "ci-tests.mjs"), "--scripts", stub], { encoding: "utf8", timeout: 60000, windowsHide: true, env: { ...process.env, PATH: empty, Path: empty, NODE_OPTIONS: "", PEWP_GUARD_ALLOW: "", PEWP_NETGUARD_LOG: logf4 } });
    const o4 = (r4.stdout || "") + (r4.stderr || "");
    check("G4: ci-tests.mjs starts each test under the guard (the stub's spawn of msedge.exe is refused)", /G4 stub threw: TEST GUARD: refused child msedge\.exe/.test(o4), o4);
    check("G4: ci-tests.mjs names netguard-import.mjs in its source", /netguard-import\.mjs/.test(fs.readFileSync(path.join(dir, "ci-tests.mjs"), "utf8")), "no mention");

    // G5: a kit test run by hand (no --import of the guard): lib-test-kit.mjs loads it
    const by = path.join(tmp, "by-hand.mjs");
    W(by, 'import ' + JSON.stringify(url(path.join(dir, "lib-test-kit.mjs"))) + ';\n' + G1);
    const g5 = run(by, { guard: false });
    check("G5: a kit test run by hand without --import is guarded through lib-test-kit's import", /TEST GUARD: refused child msedge\.exe/.test(g5.out) && !/TRIPWIRE/.test(g5.out), g5.out);

    // G6: the real reader, no stub (the 2026-12-11 case, invented data): refused by name, no Edge
    const reader = url(path.join(here, "..", "collector", "src", "us-browser-reader.mjs"));
    const g6 = run(files.G6, { args: [reader], env: { LOCALAPPDATA: path.join(tmp, "local"), HOME: tmp, USERPROFILE: tmp } });
    check("G6: read() with no stub fails and the guard log names the refused program (curl.exe gate, never a browser)", /G6a threw/.test(g6.out) && /TEST GUARD: refused child curl\.exe/.test(g6.log) && !/TRIPWIRE/.test(g6.out), g6.out + " | " + g6.log);
    check("G6: withEdge with the gate stubbed and no launcher stub is refused at chrome.exe (or finds no Chrome) and opens nothing", /G6b threw: (TEST GUARD: refused child chrome\.exe|chrome\.exe not found)/.test(g6.out) && !/TRIPWIRE|G6b resolved/.test(g6.out), g6.out);

    // G7: cmd.exe, shell: true, exec refused; git passes; taskkill on an own pid passes, on another pid is refused
    const idle = path.join(tmp, "idle.mjs");
    const g7 = run(files.G7, { args: [idle] });
    check("G7: spawn of cmd.exe throws 'TEST GUARD: refused child cmd.exe'", /cmd threw: TEST GUARD: refused child cmd\.exe/.test(g7.out), g7.out);
    check("G7: shell: true and exec are refused ('refused child shell git')", /shell threw: TEST GUARD: refused child shell git/.test(g7.out) && /exec threw: TEST GUARD: refused child shell git/.test(g7.out), g7.out);
    check("G7: a git call passes the guard", /git ok/.test(g7.out), g7.out);
    check("G7: taskkill on a pid this process did not spawn is refused; on its own child it passes", /taskkill-foreign threw: TEST GUARD: refused child taskkill on a pid this process did not spawn/.test(g7.out) && /taskkill-own ok/.test(g7.out), g7.out);
    const g7b = run(files.G7, { args: [idle], env: { PEWP_GUARD_ALLOW: "cmd,shell" } });
    check("G7: cmd.exe, shell: true and exec pass the guard when PEWP_GUARD_ALLOW names them", /cmd threw: TRIPWIRE: real spawnSync reached cmd\.exe/.test(g7b.out) && /shell ok/.test(g7b.out) && /exec threw: TRIPWIRE: real exec/.test(g7b.out), g7b.out);
    const g7c = run(files.G1, { env: { PEWP_GUARD_ALLOW: "cmd,shell" } });
    check("G7: naming cmd and shell allows nothing else (msedge.exe still refused)", /TEST GUARD: refused child msedge\.exe/.test(g7c.out), g7c.out);

    // G10: naming taskkill in PEWP_GUARD_ALLOW does not open it to a pid this process did not spawn
    const g10 = run(files.G7, { args: [idle], env: { PEWP_GUARD_ALLOW: "taskkill" } });
    check("G10: with taskkill named in PEWP_GUARD_ALLOW a taskkill of a pid this process did not spawn is still refused; of its own child it passes", /taskkill-foreign threw: TEST GUARD: refused child taskkill on a pid this process did not spawn/.test(g10.out) && /taskkill-own ok/.test(g10.out), g10.out);

    const g10b = run(files.G7, { args: [idle], env: { PEWP_GUARD_ALLOW: "taskkill,pid:999999" } });
    check("G10: an exact pid:<n> entry lets taskkill of that pid through", /taskkill-foreign ok/.test(g10b.out), g10b.out);

    // G11: an exact path allows that binary only; a bare Edge name allows none
    const g11a = run(files.G11, { env: { PEWP_GUARD_ALLOW: "C:/a/msedge.exe" } });
    check("G11: an allow entry with an exact path lets that binary through and refuses msedge.exe at another path", /exact threw: TRIPWIRE: real spawnSync reached C:\/a\/msedge\.exe/.test(g11a.out) && /other threw: TEST GUARD: refused child msedge\.exe/.test(g11a.out), g11a.out);
    const g11b = run(files.G11, { env: { PEWP_GUARD_ALLOW: "msedge" } });
    check("G11: a bare msedge name in PEWP_GUARD_ALLOW allows no msedge.exe at any path", (g11b.out.match(/TEST GUARD: refused child msedge\.exe/g) || []).length === 2 && !/TRIPWIRE/.test(g11b.out), g11b.out);

    // G12: a worker thread on a local file passes and is guarded inside; code from eval, data:, http and a foreign folder is refused
    const g12 = run(files.G12);
    check("G12 W1: a Worker on a local .mjs file (path, file: URL, own execArgv) runs and posts its result", /W1 hello/.test(g12.out) && /W1url hello/.test(g12.out) && /W1merge hello/.test(g12.out), g12.out);
    check("G12 W2: a child process started from inside that worker is refused by the guard", /W2 worker threw: TEST GUARD: refused child msedge\.exe/.test(g12.out) && !/TRIPWIRE|W2 worker no throw/.test(g12.out), g12.out);
    check("G12 W3a: a Worker from eval code runs and posts its result", /W3a hello/.test(g12.out), g12.out);
    check("G12 W3b: a child process started from inside an eval worker is refused by the guard", /W3b worker threw: TEST GUARD: refused child msedge\.exe/.test(g12.out) && !/TRIPWIRE|W3b worker no throw/.test(g12.out), g12.out);
    check("G12 W3c: a Worker from a data: URL, an http URL or a file outside the repo and the temp folder is refused", ["W3data", "W3http", "W3out"].every((k) => new RegExp(k + " threw: TEST GUARD: refused child worker").test(g12.out)), g12.out);
    const g12b = run(files.G12, { env: { PEWP_GUARD_ALLOW: "worker" } });
    check("G12: PEWP_GUARD_ALLOW worker still lets an eval worker start", /W1 hello/.test(g12b.out) && /W3a hello/.test(g12b.out) && !/W3a threw/.test(g12b.out), g12b.out);

    // G8: the other routes out are refused by name too
    const g8 = run(files.G8, { args: [idle] });
    check("G8: fork with an execPath that is not node is refused by name", /fork threw: TEST GUARD: refused child msedge\.exe/.test(g8.out), g8.out);
    check("G8: a relative ./node.exe is not node itself and is refused", /relnode threw: TEST GUARD: refused child node\.exe/.test(g8.out), g8.out);
    check("G8: process.binding('spawn_sync') and a worker thread are refused", /binding threw: TEST GUARD: refused/.test(g8.out) && /worker threw: TEST GUARD: refused child worker/.test(g8.out), g8.out);
    check("G8: UDP to a non-local host or to port 9333 is refused", /udp-connect threw: TEST GUARD: refused socket 192\.0\.2\.1:9/.test(g8.out) && /udp-send threw: TEST GUARD: refused socket 127\.0\.0\.1:9333/.test(g8.out), g8.out);
    check("G8: DNS of a non-local name is refused (lookup, resolve4, promises); localhost passes", /dns-lookup threw: TEST GUARD: refused dns example\.com/.test(g8.out) && /dns-resolve threw: TEST GUARD: refused dns example\.com/.test(g8.out) && /dns-promises threw: TEST GUARD: refused dns example\.com/.test(g8.out) && /dns-local no throw/.test(g8.out) && !/TRIPWIRE/.test(g8.out), g8.out);

    // G13: the browser-job holder is judged by the browser it starts (fix-winreports: test-reports.mjs case G and every PNG render were refused at powershell.exe on Windows)
    const g13 = run(files.G13, { env: { PEWP_GUARD_ALLOW: "chrome,google-chrome" } });
    check("G13: the job holder of a named Chrome and of node itself passes the guard (it reaches the real powershell.exe)", /chrome threw: TRIPWIRE: real spawnSync reached .*powershell\.exe/.test(g13.out) && /node threw: TRIPWIRE: real spawnSync reached .*powershell\.exe/.test(g13.out), g13.out);
    check("G13: the job holder of msedge.exe is refused by the browser's name", /edge threw: TEST GUARD: refused child msedge\.exe/.test(g13.out) && !/edge threw: TRIPWIRE/.test(g13.out), g13.out);
    check("G13: another script, a holder outside the job cache folders, a -Command line and a bare powershell name stay refused at powershell", ["otherscript", "otherdir", "command", "barename"].every((k) => new RegExp(k + " threw: TEST GUARD: refused child powershell(\\.exe)?$", "m").test(g13.out)), g13.out);
    const g13b = run(files.G13);
    check("G13: with nothing named, the job holder of Chrome is refused at chrome.exe", /chrome threw: TEST GUARD: refused child chrome\.exe/.test(g13b.out) && !/chrome threw: TRIPWIRE/.test(g13b.out), g13b.out);

    // G9: each Chrome test's own PEWP_GUARD_ALLOW lets the runner's Chrome through on Windows and on Linux (the guard passes it on to the tripwire)
    for (const f of ["test-reports.mjs", "test-browser-leftovers.mjs", "test-read-bing-browser.mjs"]) {
      const allow = /process\.env\.PEWP_GUARD_ALLOW = "([^"]*)"/.exec(fs.readFileSync(path.join(dir, f), "utf8"))?.[1] ?? "";
      const g9 = run(files.G9, { env: { PEWP_GUARD_ALLOW: allow } });
      check("G9: " + f + " names the runner's Chrome on Windows (chrome.exe) and on Linux (google-chrome)", /TRIPWIRE: real spawnSync reached C:\/x\/chrome\.exe/.test(g9.out) && /TRIPWIRE: real spawnSync reached \/usr\/bin\/google-chrome/.test(g9.out) && !/TEST GUARD/.test(g9.out), allow + " | " + g9.out);
    }
  } finally { rmTmp(tmp); }
  return results;
}

const NG = "netguard-import.mjs";
const MUTANTS = [
  { name: "the child guard is removed", patches: [{ file: NG, from: 'cp.spawn = wrapSpawn("spawn"); cp.spawnSync = wrapSpawn("spawnSync", true);', to: "" }], expect: [/^G1: spawn of msedge/] },
  { name: "port 1081 is allowed", patches: [{ file: NG, from: "new Set([1081, 1082, 1083, 1084, 1085, 9333])", to: "new Set([1082, 1083, 1084, 1085, 9333])" }], expect: [/^G2: net\.connect to 127\.0\.0\.1:1081/] },
  { name: "ci-tests.mjs does not pass the --import", patches: [{ file: "ci-tests.mjs", from: '["--import", pathToFileURL(path.join(here, "netguard-import.mjs")).href, "--max-old-space-size=256"', to: '["--max-old-space-size=256"' }], expect: [/^G4: ci-tests\.mjs starts each test under the guard/] },
  { name: "the DNS guard is removed", patches: [{ file: NG, from: "for (const o of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) for", to: "for (const o of []) for" }], expect: [/^G8: DNS of a non-local name/] },
  { name: "taskkill passes on any pid once it is named", patches: [{ file: NG, from: 'if (n === "taskkill" || n === "kill") {', to: 'if (false) {' }], expect: [/^G10:/] },
  { name: "the own-pid check is removed", patches: [{ file: NG, from: 'if (pids.length && pids.every((p) => ownPids.has(Number(p)) || allowedRaw().has("pid:" + Number(p)))) return false;', to: "return false;" }], expect: [/^G7: taskkill on a pid/, /^G10:/] },
  { name: "a bare Edge name is allowed", patches: [{ file: NG, from: 'const NAME_NEVER = new Set(["msedge", "edge"]);', to: "const NAME_NEVER = new Set();" }], expect: [/^G11: a bare msedge/] },
  { name: "an eval worker runs without the guard", patches: [{ file: NG, from: "o && o.eval && typeof f === \"string\" ? \"require(\"", to: "false && typeof f === \"string\" ? \"require(\"" }], expect: [/^G12 W3b:/] },
  { name: "the worker runs without the guard", patches: [{ file: NG, from: "execArgv: ea", to: "execArgv: []" }], expect: [/^G12 W2:/] },
  { name: "the job holder's browser is not judged", patches: [{ file: NG, from: "if (job) return check(job.exe, job.args, {});", to: "if (job) return false;" }], expect: [/^G13: the job holder of msedge/] },
  { name: "any powershell script passes as the job holder", patches: [{ file: NG, from: "!/^holder-(cache|compile)-[0-9a-f]{16}\\.ps1$/.test(path.basename(script)) || ", to: "" }], expect: [/^G13: another script/] },
  { name: "a job holder in any folder passes", patches: [{ file: NG, from: " || !holderDirs().includes(norm(path.dirname(script)))", to: "" }], expect: [/^G13: another script/] },
  { name: "NODE_OPTIONS is not passed to node children", patches: [{ file: NG, from: "if (cur.includes(SELF)) return a;", to: "if (cur.includes(SELF) || true) return a;" }], expect: [/^G3: that node child is guarded too/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-test-guard.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "TEST GUARD", scenarios, MUTANTS, scriptsDir, argv: A }));
}
