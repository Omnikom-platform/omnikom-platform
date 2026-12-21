// Usage: node test-client-board-server.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of board-server.mjs (CLIENT-BOARD-2): the local app serves the board's data to staff on this laptop only.
// It binds 127.0.0.1 and nothing else, answers only a loopback Host (DNS rebinding), has GET routes only, builds every answer from the files on each request,
// keeps one default port and falls back to a free one, printing which. No network beyond loopback, no browser.
import fs from "node:fs";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FX = path.join(here, "board-fixtures");

// one request with a chosen method and Host header; resolves {status, body, headers} or {error}
const ask = (port, { method = "GET", p = "/", host } = {}) => new Promise((res) => {
  const q = http.request({ host: "127.0.0.1", port, method, path: p, headers: host === undefined ? {} : { Host: host }, timeout: 5000 }, (r) => { let b = ""; r.on("data", (c) => (b += c)); r.on("end", () => res({ status: r.statusCode, body: b, headers: r.headers })); });
  q.on("error", (e) => res({ error: e.code || e.message })); q.on("timeout", () => { q.destroy(); res({ error: "timeout" }); }); q.end();
});
const busy = (port) => new Promise((res) => { const s = net.createServer(); s.once("error", () => res(null)); s.listen(port, "127.0.0.1", () => res(s)); });

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("board-server-");
  // JOB-13 A12b2c: the host list scans the workspace; point it at an empty fixture so no run reads the machine file or the real workspace
  fs.mkdirSync(path.join(tmp, "ws"), { recursive: true }); process.env.PEWP_WORKSPACE_DIR = path.join(tmp, "ws");
  // one workspace record that names no host the test asks for: a route that drops its clients folder reads this default list (defaultRecords, 1e6ac9d6) and answers "no such client", never an uncaught NoRecordsError that ends the process (6c's POST mutant)
  fs.mkdirSync(path.join(tmp, "ws", "clients", "ws-only", "record", "ws-only-rec"), { recursive: true });
  const closers = [];
  try {
    let mod;
    try { mod = await import(pathToFileURL(path.join(dir, "board-server.mjs")).href + "?" + Math.random()); }
    catch (e) { check("1: board-server.mjs loads", false, e.message); return results; }
    const contract = JSON.parse(fs.readFileSync(path.join(dir, "client-board-contract.json"), "utf8"));
    const root = path.join(tmp, "skill"), clients = path.join(tmp, "clients");
    fs.cpSync(path.join(FX, "sparse-shape", "pewp"), path.join(root, "site-checks", "fixture-one.example", ".pewp"), { recursive: true });
    fs.mkdirSync(path.join(clients, "fixture-one"), { recursive: true }); fs.writeFileSync(path.join(clients, "fixture-one", "profile.md"), "# Fixture Co One\n");
    fs.copyFileSync(path.join(here, "..", "pipeline.json"), path.join(root, "pipeline.json"));
    fs.copyFileSync(path.join(dir, "client-board-contract.json"), path.join(root, "client-board-contract.json"));
    const opts = { skillDir: root, clientsDir: clients };
    const up = async (o = {}) => { const s = await mod.startBoardServer({ ...opts, port: 0, ...o }); closers.push(s); return s; };

    check("2: the default port is one fixed number, in range, and not 0", Number.isInteger(mod.DEFAULT_PORT) && mod.DEFAULT_PORT > 1024 && mod.DEFAULT_PORT < 32768, String(mod.DEFAULT_PORT));
    const s = await up();
    check("3a: the server listens on 127.0.0.1 and on no other address", s.server?.address?.().address === "127.0.0.1" && s.url === "http://127.0.0.1:" + s.port + "/", JSON.stringify([s.server?.address?.(), s.url]));
    const refused = await mod.startBoardServer({ ...opts, port: 0, host: "0.0.0.0" }).then((x) => { closers.push(x); return "bound"; }, (e) => "refused: " + e.message);
    check("3b: asking for 0.0.0.0 is refused by the board's own loopback guard, nothing listens", /^refused: .*binds 127\.0\.0\.1 only/.test(refused), refused);
    const refused2 = await mod.startBoardServer({ ...opts, port: 0, host: "::" }).then((x) => { closers.push(x); return "bound"; }, (e) => "refused: " + e.message);
    check("3c: asking for :: is refused too, by the same loopback guard", /^refused: .*binds 127\.0\.0\.1 only/.test(refused2), refused2);
    const lan = Object.values((await import("node:os")).networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal);
    if (lan) { process.env.PEWP_GUARD_ALLOW = "socket:" + lan.address; /* TEST-PRELOAD: this probe asks the machine's own network address and must see it refuse; only that address is named */ const x = await new Promise((res) => { const c = net.connect({ host: lan.address, port: s.port, timeout: 2000 }, () => { c.destroy(); res("connected"); }); c.on("error", (e) => res(e.code)); c.on("timeout", () => { c.destroy(); res("timeout"); }); }); check("3d: the laptop's own network address does not answer", x !== "connected", x); }

    check("4a: a loopback Host answers 200 on 127.0.0.1:port and on localhost:port", (await ask(s.port, { host: "127.0.0.1:" + s.port })).status === 200 && (await ask(s.port, { host: "localhost:" + s.port })).status === 200, "");
    const f1 = await ask(s.port, { host: "evil.example:" + s.port }), f2 = await ask(s.port, { host: "127.0.0.1:" + (s.port + 1) }), f3 = await ask(s.port, { host: "127.0.0.1.evil.example:" + s.port }), f4 = await new Promise((res) => { const c = net.connect(s.port, "127.0.0.1", () => c.write("GET / HTTP/1.0\r\n\r\n")); let b = ""; c.on("data", (d) => (b += d)); c.on("close", () => res({ status: +(/^HTTP\/1\.\d (\d+)/.exec(b)?.[1] ?? 0), body: b })); c.on("error", () => res({ status: 0, body: "" })); });
    check("4b: a foreign Host (a rebound name) gets 403 and no data", [f1, f2, f3, f4].every((x) => x.status === 403 && !/Fixture Co One/.test(x.body)), JSON.stringify([f1.status, f2.status, f3.status, f4.status]));

    const meths = {};
    for (const m of ["POST", "PUT", "DELETE", "PATCH"]) meths[m] = (await ask(s.port, { method: m, host: "127.0.0.1:" + s.port })).status;
    const post2 = await ask(s.port, { method: "POST", p: "/api/anything", host: "127.0.0.1:" + s.port });
    check("5a: POST, PUT, DELETE and PATCH return 405 with an Allow of GET", Object.values(meths).every((x) => x === 405) && post2.status === 405 && /GET/.test(post2.headers?.allow ?? ""), JSON.stringify([meths, post2.status, post2.headers?.allow]));
    const before = fs.readdirSync(root, { recursive: true }).length; await ask(s.port, { host: "127.0.0.1:" + s.port }); await ask(s.port, { p: "/", host: "127.0.0.1:" + s.port });
    check("5b: serving writes nothing under the skill folder or the clients folder", fs.readdirSync(root, { recursive: true }).length === before && fs.readdirSync(clients, { recursive: true }).length === 1 + 1, "files " + before);

    // fresh on every request: change a file, the next answer shows it
    const pw = path.join(root, "site-checks", "fixture-one.example", ".pewp");
    const h1 = (await ask(s.port, { host: "127.0.0.1:" + s.port })).body;
    fs.writeFileSync(path.join(pw, "business.json"), JSON.stringify({ name: "Renamed Co", domain: "fixture-one.example", vocabulary: ["service one"] }));
    const h2 = (await ask(s.port, { host: "127.0.0.1:" + s.port })).body;
    check("6a: a changed file shows in the very next answer (nothing cached)", h1 !== h2 && /Renamed Co/.test(h2 + (await ask(s.port, { p: "/client/fixture-one.example", host: "127.0.0.1:" + s.port })).body), "same page twice");
    // OMNIKOM-IO-PROFILE-FIX: a client named only by board.json (no run folder) is served at its own page, not a 404
    fs.mkdirSync(path.join(clients, "no-run-co"), { recursive: true }); fs.writeFileSync(path.join(clients, "no-run-co", "board.json"), JSON.stringify({ host: "norun.example", rows: {} }));
    const nr = await ask(s.port, { p: "/client/norun.example", host: "127.0.0.1:" + s.port }), nx = await ask(s.port, { p: "/client/unlisted.example", host: "127.0.0.1:" + s.port });
    check("6b: a client listed only by its board.json host is served (200, 'no run yet'); an unlisted host is still 404", nr.status === 200 && /no run yet/.test(nr.body) && nx.status === 404, JSON.stringify([nr.status, nx.status]));
    // the Gather routes use the same list: a client with no run folder is not "no such client" (family "nope" is refused before any gather starts)
    const hh = "127.0.0.1:" + s.port, tok = /data-token="([A-Za-z0-9_-]{16,})"/.exec(nr.body)?.[1];
    const gst = await ask(s.port, { p: "/gather/status?client=norun.example", host: hh });
    const gpost = await new Promise((res) => { const q = http.request({ host: "127.0.0.1", port: s.port, method: "POST", path: "/gather", headers: { Host: hh, Origin: "http://" + hh, "content-type": "application/json" } }, (r) => { r.resume(); r.on("end", () => res(r.statusCode)); }); q.on("error", () => res(0)); q.end(JSON.stringify({ token: tok, client: "norun.example", family: "nope" })); });
    check("6c: for a client with no run folder GET /gather/status answers 200 and POST /gather is not 404 'no such client' (400 'no such family')", !!tok && gst.status === 200 && gpost === 400, JSON.stringify([!!tok, gst.status, gpost]));

    // the default port, taken: fall back to a free one and say so
    const hold = await busy(mod.DEFAULT_PORT);
    if (!hold) check("7: the default port is taken by someone else already; the test cannot hold it (UNPROVEN here)", true, "");
    else {
      closers.push({ close: () => hold.close() });
      const lines = [], fb = await mod.startBoardServer({ ...opts, log: (l) => lines.push(l) }); closers.push(fb);
      check("7a: with the default port taken the server falls back to a free port and says which one", fb.port !== mod.DEFAULT_PORT && fb.usedFallback === true && lines.some((l) => l.includes("127.0.0.1:" + fb.port) && /default port/i.test(l) && l.includes(String(mod.DEFAULT_PORT))), JSON.stringify([fb.port, lines]));
      await new Promise((res) => hold.close(res)); closers.pop();
      const lines2 = [], free = await mod.startBoardServer({ ...opts, log: (l) => lines2.push(l) }); closers.push(free);
      check("7b: with the default port free the server uses it, prints it and uses no fallback", free.port === mod.DEFAULT_PORT && free.usedFallback === false && lines2.some((l) => l.includes("http://127.0.0.1:" + mod.DEFAULT_PORT + "/")), JSON.stringify([free.port, lines2]));
    }
    check("7c: a port the caller asked for and cannot get is an error, not a silent fallback", await (async () => { const b = await busy(0); const pt = b.address().port; closers.push({ close: () => b.close() }); return mod.startBoardServer({ ...opts, port: pt }).then((x) => { closers.push(x); return false; }, () => true); })(), "");

    // 8: the CLI verb: node board.mjs --serve prints its URL, serves on loopback, and a bad port is a wrong command line
    const cli = (args) => new Promise((res) => {
      const cp = spawn(process.execPath, [path.join(dir, "board.mjs"), ...args], { stdio: ["ignore", "pipe", "pipe"], timeout: 20000 });
      let out = "", err = "", done = false; const fin = (v) => { if (!done) { done = true; if (!v.url) { try { cp.kill(); } catch { /* gone */ } } else closers.push({ close: () => { try { cp.kill(); } catch { /* gone */ } } }); res(v); } };
      cp.stdout.on("data", (d) => { out += d; const m = /(http:\/\/127\.0\.0\.1:(\d+)\/)/.exec(out); if (m) fin({ out, url: m[1], port: +m[2] }); });
      cp.stderr.on("data", (d) => (err += d)); cp.on("close", (code) => fin({ out, err, code })); setTimeout(() => fin({ out, err, code: "timeout" }), 15000);
    });
    const cs = await cli(["--serve", "--port", "0", "--root", root, "--clients", clients]);
    check("8a: board.mjs --serve --port 0 prints the loopback URL of its one page", !!cs.url && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(cs.url), JSON.stringify(cs).slice(0, 200));
    check("8b: the printed URL answers with the board page", cs.port ? (await ask(cs.port, { host: "127.0.0.1:" + cs.port })).status === 200 : false, "no port");
    const cb = await cli(["--serve", "--port", "abc", "--root", root, "--clients", clients]);
    check("8c: a port that is not a number is exit 2 and nothing serves", cb.code === 2 && !cb.url, JSON.stringify([cb.code, cb.err]));
    // C2b: no records folder = exit 3 with the unblock line (the gate CLI, the workspace empty)
    const wsG = path.join(tmp, "wsgate"); fs.mkdirSync(path.join(wsG, "clients"), { recursive: true });
    const gg = await new Promise((res) => { let o = "", e = ""; const cp = spawn(process.execPath, [path.join(dir, "gather-gate.mjs"), "some-client", "seo", "doctor"], { env: { ...process.env, PEWP_WORKSPACE_DIR: wsG }, windowsHide: true }); cp.stdout.on("data", (d) => (o += d)); cp.stderr.on("data", (d) => (e += d)); const to = setTimeout(() => { cp.kill(); res({ code: "timeout", o, e }); }, 60000); cp.on("close", (code) => { clearTimeout(to); res({ code, o, e }); }); });
    check("GATE3: the gate with no records folder is exit 3 and the unblock line", gg.code === 3 && /BLOCKED: no client records folder .*unblocks/.test(gg.e), JSON.stringify([gg.code, gg.e.slice(0, 200)]));
  } finally { for (const c of closers) { try { c.server ? await new Promise((r) => c.server.close(r)) : c.close?.(); } catch { /* closed */ } } rmTmp(tmp); }
  return results;
}

const one = (name, file, from, to, ...expect) => ({ name, patches: [{ file, from, to }], expect });
const MUTANTS = [
  one("the gather status route ignores the clients folder", "board-server.mjs", "cl = hostsOf(skillDir, clientsDir).includes(h)", "cl = hostsOf(skillDir).includes(h)", /^6c[a-z]?:/),
  one("the gather POST route ignores the clients folder", "board-server.mjs", "!hostsOf(skillDir, clientsDir).includes(b.client)", "!hostsOf(skillDir).includes(b.client)", /^6c[a-z]?:/),
  one("the server's host list ignores the clients folder", "board-server.mjs", "hostsOf(skillDir, clientsDir).includes(hostName)", "hostsOf(skillDir).includes(hostName)", /^6b[a-z]?:/),
  one("--serve is not read by the verb", "board.mjs", 'A.includes("--serve")', 'A.includes("--serv3")', /^8a[a-z]?:/, /^8b[a-z]?:/),
  one("the gate exits 2 where no records folder blocks", "gather-gate.mjs", "return { code: 3, error: e.message, line: null }", "return { code: 2, error: e.message, line: null }", /^GATE3:/),
  one("the server binds every address", "board-server.mjs", "if (host !== \"127.0.0.1\") return Promise.reject(", "if (false) return Promise.reject(", /^3b[a-z]?:/, /^3c[a-z]?:/),
  one("the Host is not checked", "board-server.mjs", "if (!ok.includes(String(req.headers.host ?? \"\")))", "if (false)", /^4b[a-z]?:/),
  one("a POST is answered", "board-server.mjs", "if (req.method !== \"GET\")", "if (false)", /^5a[a-z]?:/),
  one("a fallback is not reported", "board-server.mjs", "usedFallback = true;", "usedFallback = false;", /^7a[a-z]?:/),
  one("a port asked for falls back silently", "board-server.mjs", "if (port !== undefined || e.code !== \"EADDRINUSE\") throw e;", "if (e.code !== \"EADDRINUSE\") throw e;", /^7c[a-z]?:/),
  one("the default port is 80", "board-server.mjs", "DEFAULT_PORT = 4717", "DEFAULT_PORT = 80", /^2[a-z]?:/),
  one("a page is cached", "board-server.mjs", "const html = renderApp({ skillDir, clientsDir, host: hostName, query: Object.fromEntries(u.searchParams), token });", "globalThis.__bc ??= {}; const html = (globalThis.__bc[req.url] ??= renderApp({ skillDir, clientsDir, host: hostName, query: Object.fromEntries(u.searchParams), token }));", /^6a[a-z]?:/),
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-board-server.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT BOARD SERVER", scenarios, MUTANTS, scriptsDir, argv: A }));
}
