// test-warm-panel.mjs -- WARM-PANEL: the owner's profile status window. Usage: node --import <netguard-import.mjs url> test-warm-panel.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Fakes for the probe, the exit trace, spawn, kill, the clock, typeQuery and the page; the file system root is a temp folder. No browser, no profile under %LOCALAPPDATA%, no internet.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";
const A = process.argv.slice(2);
if (A.includes("--help")) { console.log("usage: node test-warm-panel.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const T0 = Date.UTC(2026, 11, 13, 20, 0, 0);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const panelM = await imp(dir, "lib-warm-panel.mjs");
  const poolM = await imp(dir, "lib-warm-pool.mjs");
  const NAME = poolM.profileName;
  const tmp = mkTmp("warmpanel");
  let n = 0;
  try {
    const mkRoot = () => path.join(tmp, "r" + n++);
    const dirOf = (root, e, s) => path.join(root, NAME(e, s));
    const seed = (root, e, s, meta) => writeFile(path.join(dirOf(root, e, s), "profile.json"), meta);
    const lockOf = (root, e, s) => dirOf(root, e, s) + ".lock";
    function mk(root, over = {}) {
      const calls = { spawn: [], kill: [], probe: [], atSpawn: [] };
      const deps = {
        root, now: () => T0, pidAlive: (pid) => pid === 111 || pid === 777 || pid === 9001,
        probe: async (port) => { calls.probe.push(port); return [1081, 1083, 1084].includes(port); },
        trace: async () => ({ ip: "34.1.2.3", loc: "US" }),
        spawnChrome: (exe, args) => { const dd = args.find((a) => a.startsWith("--user-data-dir=")).slice(16); calls.atSpawn.push({ localState: fs.existsSync(path.join(dd, "Local State")), prefs: readJ(path.join(dd, "Default", "Preferences")), meta: readJ(path.join(dd, "profile.json")) }); calls.spawn.push({ exe, args }); return { pid: 9001 }; },
        kill: (pid) => { calls.kill.push(pid); },
        ...over,
      };
      return { p: panelM.makeWarmPanel(deps), calls };
    }

    // (a) status
    { const root = mkRoot();
      seed(root, "us", "a", { state: "warm", exit: "us", warmedAt: "2026-12-12T10:00:00Z", lastUsedAt: "2026-12-13T09:00:00Z", lastWall: { at: "2026-12-13T08:00:00Z", kind: "robot", host: "www.google.com" } });
      seed(root, "us3", "a", { state: "cold" });
      seed(root, "us4", "a", { state: "needs-check" });
      fs.mkdirSync(dirOf(root, "us2", "a"), { recursive: true }); fs.writeFileSync(path.join(dirOf(root, "us2", "a"), "profile.json"), "{ not json");
      writeFile(lockOf(root, "us3", "a"), { pid: 111, time: T0 });
      writeFile(lockOf(root, "us4", "a"), { pid: 777, time: T0, by: "panel" });
      const { p, calls } = mk(root);
      const st = await p.status();
      const row = (e) => (st.exits || []).find((r) => r.exit === e) || {};
      const cell = (e, s) => (row(e).profiles || {})[s] || {};
      check("(a) one row per exit, five rows", (st.exits || []).map((r) => r.exit).join() === "us,us2,us3,us4,us5", JSON.stringify((st.exits || []).map((r) => r.exit)));
      check("(a) tunnel up only where the port answers; the probe saw 1081-1085", [row("us").up, row("us2").up, row("us3").up, row("us4").up, row("us5").up].join() === "true,false,true,true,false" && calls.probe.slice().sort().join() === "1081,1082,1083,1084,1085", JSON.stringify([calls.probe, row("us2")]));
      check("(a) a warm cell shows state, warmedAt, lastUsedAt and lastWall", cell("us", "a").state === "warm" && cell("us", "a").warmedAt === "2026-12-12T10:00:00Z" && cell("us", "a").lastUsedAt === "2026-12-13T09:00:00Z" && cell("us", "a").lastWall && cell("us", "a").lastWall.kind === "robot", JSON.stringify(cell("us", "a")));
      check("(a) no folder is missing, never a crash", cell("us", "b").state === "missing" && cell("us5", "a").state === "missing", JSON.stringify(cell("us", "b")));
      check("(a) a broken profile.json shows missing", cell("us2", "a").state === "missing", JSON.stringify(cell("us2", "a")));
      check("(a) a live pool lock without the panel mark is in use", cell("us3", "a").inUse === true && cell("us3", "a").openInPanel === false, JSON.stringify(cell("us3", "a")));
      check("(a) a live panel lock is open in the panel, not in use", cell("us4", "a").openInPanel === true && cell("us4", "a").inUse === false && cell("us4", "a").state === "needs-check", JSON.stringify(cell("us4", "a")));
    }
    { const root = mkRoot(); writeFile(lockOf(root, "us", "a"), { pid: 55555, time: T0 });
      const { p } = mk(root); const st = await p.status();
      check("(a) a lock whose pid is dead is not in use", st.exits[0].profiles.a.inUse === false, JSON.stringify(st.exits[0].profiles.a)); }

    // (b) open
    { const root = mkRoot(); const { p, calls } = mk(root);
      const r = await p.open("us3", "a");
      const sp = calls.spawn[0] || { args: [] }, at = calls.atSpawn[0] || {};
      check("(b) open on a fresh exit succeeds and starts one chrome", r.ok === true && calls.spawn.length === 1 && /chrome\.exe$/i.test(sp.exe), JSON.stringify(r));
      check("(b) Local State is seeded BEFORE the first launch", at.localState === true, JSON.stringify(at));
      check("(b) Preferences geolocation=2 and profile.json cold, written before launch", at.prefs && at.prefs.profile.default_content_setting_values.geolocation === 2 && at.meta && at.meta.state === "cold" && at.meta.exit === "us3", JSON.stringify(at));
      for (const f of ["--user-data-dir=" + dirOf(root, "us3", "a"), "--proxy-server=socks5://127.0.0.1:1083", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--remote-debugging-port=0", "chrome://newtab/"])
        check("(b) chrome arg " + f, sp.args.includes(f), JSON.stringify(sp.args));
      check("(b) the panel writes its own lock with the chrome pid", (readJ(lockOf(root, "us3", "a")) || {}).pid === 9001 && (readJ(lockOf(root, "us3", "a")) || {}).by === "panel", JSON.stringify(readJ(lockOf(root, "us3", "a"))));
      const r2 = await p.open("us3", "a");
      check("(b) a second open on the same profile is refused", r2.ok === false && calls.spawn.length === 1, JSON.stringify(r2)); }
    { const root = mkRoot(); const { p, calls } = mk(root, { trace: async () => null });
      const r = await p.open("us3", "a");
      check("(b) a failed exit IP check starts no chrome and makes no folder", r.ok === false && calls.spawn.length === 0 && !fs.existsSync(dirOf(root, "us3", "a")), JSON.stringify(r)); }
    { const root = mkRoot(); const { p, calls } = mk(root, { trace: async () => ({ ip: "41.1.1.1", loc: "EG" }) });
      const r = await p.open("us3", "a");
      check("(b) an exit that answers outside the US starts no chrome and names the place", r.ok === false && calls.spawn.length === 0 && /EG/.test(r.error || ""), JSON.stringify(r)); }
    { const root = mkRoot(); const { p, calls } = mk(root, { probe: async () => false });
      const r = await p.open("us3", "a");
      check("(b) a tunnel that is down starts no chrome", r.ok === false && calls.spawn.length === 0, JSON.stringify(r)); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "warm" }); writeFile(lockOf(root, "us3", "a"), { pid: 111, time: T0 });
      const { p, calls } = mk(root);
      const r = await p.open("us3", "a");
      check("(b) open is REFUSED while a run holds the lock (live pid)", r.ok === false && calls.spawn.length === 0 && (readJ(lockOf(root, "us3", "a")) || {}).pid === 111, JSON.stringify(r)); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "warm" });
      const { p, calls } = mk(root, { trace: async () => { writeFile(lockOf(root, "us3", "a"), { pid: 111, time: T0 }); return { ip: "34.1.2.3", loc: "US" }; } });
      const r = await p.open("us3", "a");
      check("(b) a run that takes the lock while the IP check runs keeps it: open is refused, its lock stays", r.ok === false && calls.spawn.length === 0 && (readJ(lockOf(root, "us3", "a")) || {}).pid === 111, JSON.stringify([r, readJ(lockOf(root, "us3", "a"))])); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "warm", warmedBy: "owner" }); writeFile(lockOf(root, "us3", "a"), { pid: 55555, time: T0 });
      const { p, calls } = mk(root);
      const r = await p.open("us3", "a");
      check("(b) a stale lock (dead pid) does not refuse; an existing profile.json is not touched", r.ok === true && calls.spawn.length === 1 && (readJ(path.join(dirOf(root, "us3", "a"), "profile.json")) || {}).state === "warm", JSON.stringify(r)); }
    { const { p } = mk(mkRoot()); const r = await p.open("us9", "a"); const r2 = await p.open("us", "c");
      check("(b) an unknown exit or side is refused", r.ok === false && r2.ok === false, JSON.stringify([r, r2])); }

    // (c) mark warm
    { const root = mkRoot(); seed(root, "us", "a", { state: "needs-check", exit: "us", lastUsedAt: "L", lastWall: { kind: "robot" } }); seed(root, "us", "b", { state: "cold", exit: "us" });
      const { p } = mk(root);
      const r = await p.markWarm("us", "a"), m = readJ(path.join(dirOf(root, "us", "a"), "profile.json"));
      check("(c) mark warm writes state, warmedBy owner, warmedAt and (from needs-check) checkedAt", r.ok && m.state === "warm" && m.warmedBy === "owner" && m.warmedAt === new Date(T0).toISOString() && m.checkedAt === new Date(T0).toISOString(), JSON.stringify(m));
      check("(c) the panel leaves ROTATE's fields alone", m.lastUsedAt === "L" && m.lastWall && m.lastWall.kind === "robot" && m.exit === "us", JSON.stringify(m));
      await p.markWarm("us", "b"); const m2 = readJ(path.join(dirOf(root, "us", "b"), "profile.json"));
      check("(c) from cold: warm, no checkedAt", m2.state === "warm" && m2.warmedBy === "owner" && !("checkedAt" in m2), JSON.stringify(m2));
      const r3 = await p.markWarm("us2", "a");
      check("(c) a missing profile is refused and no folder is made", r3.ok === false && !fs.existsSync(dirOf(root, "us2", "a")), JSON.stringify(r3)); }

    // (d) test read
    const readOver = (footer, over = {}) => {
      const sent = [];
      return { sent, openConn: async (port) => ({ port, send: async (m, pr) => { sent.push(m); if (m === "Runtime.evaluate") return { result: { value: { wall: false, organic: 7, footer, ...over } } }; return {}; }, close() {} }), typeQuery: async (conn, q) => { sent.push("typeQuery:" + q); return { ok: true, matched: true }; } };
    };
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold", exit: "us3" }); writeFile(lockOf(root, "us3", "a"), { pid: 777, time: T0, by: "panel" }); fs.writeFileSync(path.join(dirOf(root, "us3", "a"), "DevToolsActivePort"), "51234\n/devtools/browser/x");
      const o = readOver("Al Jizah - From your IP address - Update location"); const { p } = mk(root, o);
      const r = await p.testRead("us3", "a");
      check("(d) the test read ran one typed query through typeQuery and read the page", r.ok === true && o.sent.filter((x) => x.startsWith("typeQuery:")).length === 1, JSON.stringify([r, o.sent]));
      check("(d) it names its exit, the result count and wall no", r.exit === "us3" && r.results === 7 && r.wall === false && r.ip === "34.1.2.3", JSON.stringify(r));
      check("(d) a footer place outside the US shows NOT IN THE US with the exit name", r.notUS === true && /NOT IN THE US/.test(r.alert || "") && /us3/.test(r.alert) && /Al Jizah/.test(r.alert) && r.place === "Al Jizah", JSON.stringify(r)); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold", exit: "us3" }); writeFile(lockOf(root, "us3", "a"), { pid: 777, time: T0, by: "panel" }); fs.writeFileSync(path.join(dirOf(root, "us3", "a"), "DevToolsActivePort"), "51234\n/x");
      const { p } = mk(root, readOver("Dallas, Texas - From your IP address - Update location", { wall: true, organic: 0 }));
      const r = await p.testRead("us3", "a");
      check("(d) a US footer place has no alert; a wall shows yes", r.ok && r.notUS === false && !r.alert && r.wall === true && r.place === "Dallas, Texas", JSON.stringify(r));
      const q = mk(root, readOver("Austin, TX 78701 - From your IP address - Update location")); const r2 = await q.p.testRead("us3", "a");
      check("(d) a state letter pair with a zip is a US place", r2.notUS === false, JSON.stringify(r2));
      const u = mk(root, readOver("no footer here")); const r3 = await u.p.testRead("us3", "a");
      check("(d) an unreadable footer says so and is not called a leak", r3.ok && r3.place === null && r3.notUS === null && /not found/i.test(r3.note || ""), JSON.stringify(r3)); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold", exit: "us3" }); writeFile(lockOf(root, "us3", "a"), { pid: 777, time: T0, by: "panel" }); fs.writeFileSync(path.join(dirOf(root, "us3", "a"), "DevToolsActivePort"), "51234\n/x");
      const { p } = mk(root, readOver("Dallas - From your IP address - Update location"));
      const r = await p.testRead("us3", "a");
      check("(d) a US city with no state is CHECK (amber), never NOT IN THE US", r.ok && r.where === "check" && r.notUS === false && !r.alert && /^CHECK: Dallas/.test(r.check || "") && /us3/.test(r.check || ""), JSON.stringify(r)); }
    { const cls = panelM.placeClass || (() => "none");
      const off = (list, k) => list.filter((pl) => cls(pl) !== k).map((pl) => pl + "=" + cls(pl));
      const US = ["Seattle, Washington", "Washington", "Washington, DC", "Austin, TX 78701", "Austin TX", "Albuquerque New Mexico", "Cairo, Georgia", "United States"];
      const NOT = ["Al Jizah", "Giza", "Cairo", "Egypt", "6th of October City, Giza Governorate, Egypt", "London, United Kingdom", "Toronto, Ontario, Canada", "Mexico City, Mexico"];
      const CHK = ["Dallas", "Springfield", "Portland"];
      check("(d) placeClass: a US state (full name or two letters, Washington too) or United States is US", !off(US, "us").length, JSON.stringify(off(US, "us")));
      check("(d) placeClass: another country or the laptop's own places (Giza, Al Jizah, Cairo, Egypt) is NOT IN THE US", !off(NOT, "not-us").length, JSON.stringify(off(NOT, "not-us")));
      check("(d) placeClass: a place with no state and no country is CHECK", !off(CHK, "check").length, JSON.stringify(off(CHK, "check"))); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold" }); const o = readOver("x"); const { p } = mk(root, o);
      const r = await p.testRead("us3", "a");
      check("(d) a test read on a profile that is not open is refused and types nothing", r.ok === false && !o.sent.length, JSON.stringify(r)); }

    // (e) close
    { const root = mkRoot(); const { p, calls } = mk(root); const o = await p.open("us3", "a"); const r = await p.close("us3", "a");
      check("(e) close ends the pid the panel started and removes its lock", o.ok === true && r.ok === true && calls.kill.join() === "9001" && !fs.existsSync(lockOf(root, "us3", "a")), JSON.stringify([o, r, calls.kill])); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold" }); writeFile(lockOf(root, "us3", "a"), { pid: 777, time: T0, by: "panel" });
      const { p, calls } = mk(root); const r = await p.close("us3", "a");
      check("(e) a panel lock this panel did not start (an earlier panel; the pid may be reused) is never killed", r.ok === false && calls.kill.length === 0 && fs.existsSync(lockOf(root, "us3", "a")), JSON.stringify([r, calls.kill])); }
    { const root = mkRoot(); seed(root, "us3", "a", { state: "cold" }); writeFile(lockOf(root, "us3", "a"), { pid: 55555, time: T0, by: "panel" });
      const { p, calls } = mk(root); const r = await p.close("us3", "a");
      check("(e) a panel lock whose window is gone is cleared without a kill", r.ok === true && calls.kill.length === 0 && !fs.existsSync(lockOf(root, "us3", "a")), JSON.stringify([r, calls.kill])); }
    { const root = mkRoot(); seed(root, "us3", "b", { state: "warm" }); writeFile(lockOf(root, "us3", "b"), { pid: 4242, time: T0 });
      const { p, calls } = mk(root, { pidAlive: () => true }); const r = await p.close("us3", "b");
      check("(e) close never ends a pid the panel did not start (a run's lock)", r.ok === false && calls.kill.length === 0 && fs.existsSync(lockOf(root, "us3", "b")), JSON.stringify([r, calls.kill])); }
    { const root = mkRoot(); const { p, calls } = mk(root); const r = await p.close("us3", "a");
      check("(e) close with no lock kills nothing", r.ok === false && calls.kill.length === 0, JSON.stringify(r)); }

    // (f) the page and the server
    { const root = mkRoot(); seed(root, "us", "a", { state: "needs-check" });
      const { p } = mk(root); const srv = await panelM.startServer(p, { port: 0 });
      try {
        const get = (u, hdr = {}) => new Promise((ok, bad) => { const rq = http.request({ host: "127.0.0.1", port: srv.port, path: u, headers: hdr }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => ok({ code: res.statusCode, body: b })); }); rq.on("error", bad); rq.end(); });
        const post = (u, body, hdr = { "x-requested-with": "panel" }) => new Promise((ok, bad) => { const rq = http.request({ host: "127.0.0.1", port: srv.port, path: u, method: "POST", headers: { "content-type": "application/json", ...hdr } }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => ok({ code: res.statusCode, body: b })); }); rq.on("error", bad); rq.end(JSON.stringify(body)); });
        check("(f) the server listens on 127.0.0.1 only", srv.host === "127.0.0.1" && srv.server.address().address === "127.0.0.1", JSON.stringify(srv.server.address()));
        const s = await get("/api/status"); let js = null; try { js = JSON.parse(s.body); } catch {}
        check("(f) /api/status answers the status JSON", s.code === 200 && js && js.exits && js.exits.length === 5 && js.exits[0].profiles.a.state === "needs-check", s.body.slice(0, 200));
        const h = await get("/"); const html = h.body;
        check("(f) the page refreshes the status every 5 s", h.code === 200 && /setInterval\([^;]*,\s*5000\)/.test(html), html.slice(0, 100));
        check("(f) big buttons in plain words: Open, Mark warm, Test read, Close", ["Open", "Mark warm", "Test read", "Close"].every((w) => html.includes(">" + w + "<") || html.includes("'" + w + "'") || html.includes('"' + w + '"')), "labels");
        check("(f) the page shows a CHECK line in amber (white on #b45309, 5.0:1)", /r\.check/.test(html) && /#msg \.check\{[^}]*color:#fff;background:#b45309/.test(html), "check");
        check("(f) a red row for needs-check or tunnel down", /needs-check/.test(html) && /\.red|class="red|"red"|'red'/.test(html) && /NOT IN THE US|alert/.test(html), "red");
        check("(f) no external file, no hue gradient, no emoji on the page", !/https?:\/\/(?!127\.0\.0\.1)/.test(html) && !/gradient/i.test(html) && !/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(html), "page");
        const bad = await get("/api/status", { host: "evil.example" });
        check("(f) a request with a foreign Host header is refused", bad.code === 403, String(bad.code));
        const np = await post("/api/open", { exit: "us9", side: "a" }, {});
        check("(f) a POST without the panel header is refused", np.code === 403, String(np.code));
        const op = await post("/api/open", { exit: "us9", side: "a" });
        check("(f) a POST /api/open reaches the panel (unknown exit refused, JSON)", op.code === 200 && JSON.parse(op.body).ok === false, op.body.slice(0, 200));
        const mw = await post("/api/mark-warm", { exit: "us", side: "a" });
        check("(f) a POST /api/mark-warm writes the stamp", JSON.parse(mw.body).ok === true && readJ(path.join(dirOf(root, "us", "a"), "profile.json")).state === "warm", mw.body.slice(0, 200));
      } finally { await srv.stop(); } }

    // (g) the launcher and the sources
    { const cmd = fs.readFileSync(path.join(dir, "warm-panel.cmd"), "utf8"), inst = fs.readFileSync(path.join(dir, "install-warm-panel-shortcut.cmd"), "utf8");
      check("(g) the launcher .cmd opens chrome.exe --app=http://127.0.0.1 on its own panel profile", /chrome\.exe"?\s+--app=http:\/\/127\.0\.0\.1/i.test(cmd) && /omnikom-chrome-panel/.test(cmd) && !/omnikom-google/.test(cmd), cmd);
      check("(g) the launcher starts the panel server", /warm-panel\.mjs/.test(cmd), cmd);
      const lines = cmd.split(/\r?\n/);
      const si = lines.findIndex((l) => /^node\s+"%~dp0warm-panel\.mjs"\s+--seed-panel\b/.test(l)), ci = lines.findIndex((l) => /chrome\.exe/i.test(l));
      check("(g) the launcher seeds the panel profile's Local State and stops on a failure BEFORE chrome starts", si >= 0 && ci > si && lines.slice(si + 1, ci).some((l) => /errorlevel 1 exit/i.test(l)), lines.join(" | "));
      const root = mkRoot(), env = { ...process.env, NODE_OPTIONS: "" };
      const sd = spawnSync(process.execPath, [path.join(dir, "warm-panel.mjs"), "--seed-panel", "--root", root, "--port", "0"], { encoding: "utf8", timeout: 20000, windowsHide: true, env });
      check("(g) warm-panel.mjs --seed-panel writes Local State into omnikom-chrome-panel and exits", sd.status === 0 && fs.existsSync(path.join(root, "omnikom-chrome-panel", "Local State")), JSON.stringify([sd.status, sd.error && sd.error.code, (sd.stdout || "").slice(0, 120)]));
      const hp = spawnSync(process.execPath, [path.join(dir, "warm-panel.mjs"), "--help", "--root", root, "--port", "0"], { encoding: "utf8", timeout: 20000, windowsHide: true, env });
      check("(g) warm-panel.mjs --help prints its usage and exits; it starts no server", hp.status === 0 && /usage/i.test(hp.stdout || ""), JSON.stringify([hp.status, hp.error && hp.error.code, (hp.stdout || "").slice(0, 120)]));
      check("(g) the install .cmd makes a desktop shortcut Omnikom Profiles to the launcher", /Omnikom Profiles/.test(inst) && /warm-panel\.cmd/.test(inst) && /Desktop/i.test(inst), inst); }
    { const lib = fs.readFileSync(path.join(dir, "lib-warm-panel.mjs"), "utf8"), cli = fs.readFileSync(path.join(dir, "warm-panel.mjs"), "utf8");
      check("(g) the profile name comes from lib-warm-pool, never hard-coded", /import \{[^}]*profileName[^}]*\} from "\.\/lib-warm-pool\.mjs"/.test(lib) && !/omnikom-(google|chrome)-/.test(lib), "profileName");
      check("(g) ports come from exits.mjs", /portForExit/.test(lib) && /collector\/src\/exits\.mjs/.test(lib), "exits");
      check("(g) the typed read is lib-reach-engine typeQuery", /import \{[^}]*typeQuery[^}]*\} from "\.\/lib-reach-engine\.mjs"/.test(lib + cli), "typeQuery");
      check("(g) the server binds 127.0.0.1", /listen\([^)]*"127\.0\.0\.1"/.test(lib) && !/0\.0\.0\.0/.test(lib + cli), "bind"); }
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "m1: open without the Local State seed", patches: [{ file: "lib-warm-panel.mjs", from: "child = spawnBrowser({ exe: chrome, dir, args }, { spawn: spawnChrome });", to: "child = spawnChrome(chrome, [`--user-data-dir=${dir}`, ...args]);" }], expect: [/^\(b\) Local State is seeded/] },
  { name: "m2: open while a run holds the lock", patches: [{ file: "lib-warm-panel.mjs", from: "if (held) return { ok: false, error:", to: "if (false) return { ok: false, error:" }, { file: "lib-warm-panel.mjs", from: "if (!takeLock(e, s)) {", to: "if (false) {" }], expect: [/^\(b\) open is REFUSED/] },
  { name: "m3: close kills a pid it did not start", patches: [{ file: "lib-warm-panel.mjs", from: "if (lock.by !== \"panel\")", to: "if (false)" }, { file: "lib-warm-panel.mjs", from: "if (!started.has(Number(lock.pid)))", to: "if (false)" }], expect: [/^\(e\) close never ends/] },
  { name: "m4: open starts chrome on an exit outside the US", patches: [{ file: "lib-warm-panel.mjs", from: "if (!t || t.loc !== \"US\")", to: "if (!t)" }], expect: [/^\(b\) an exit that answers outside the US/] },
  { name: "m5: a footer place outside the US raises no alert", patches: [{ file: "lib-warm-panel.mjs", from: "if (where === \"not-us\") r.alert", to: "if (false) r.alert" }], expect: [/^\(d\) a footer place outside the US/] },
  { name: "m6a: a US state name is not seen", patches: [{ file: "lib-warm-panel.mjs", from: "if (US_STATES.some((st) => low === st || low.endsWith(\" \" + st))) return \"us\";", to: "" }], expect: [/^\(d\) placeClass: a US state/] },
  { name: "m6b: another country is not called NOT IN THE US", patches: [{ file: "lib-warm-panel.mjs", from: "return \"not-us\";", to: "return \"check\";" }], expect: [/^\(d\) placeClass: another country/] },
  { name: "m6c: a US city with no state is called NOT IN THE US (the false alarm)", patches: [{ file: "lib-warm-panel.mjs", from: "return \"check\";", to: "return \"not-us\";" }], expect: [/^\(d\) a US city with no state is CHECK/] },
  { name: "m7: close kills a panel pid an earlier panel started (pid reuse)", patches: [{ file: "lib-warm-panel.mjs", from: "if (!started.has(Number(lock.pid))) return bad(", to: "if (false) return bad(" }], expect: [/^\(e\) a panel lock this panel did not start/] },
  { name: "m8: open takes the lock only after the launch (a run's lock is overwritten)", patches: [{ file: "lib-warm-panel.mjs", from: "if (!takeLock(e, s)) {", to: "if (false) {" }], expect: [/^\(b\) a run that takes the lock while the IP check runs/] },
  { name: "m9: the launcher starts chrome on an unseeded panel profile", patches: [{ file: "warm-panel.cmd", from: "node \"%~dp0warm-panel.mjs\" --seed-panel", to: "rem no seed" }], expect: [/^\(g\) the launcher seeds/] },
  { name: "m10: --help starts the server", patches: [{ file: "warm-panel.mjs", from: "if (argv.includes(\"--help\"))", to: "if (false)" }], expect: [/^\(g\) warm-panel\.mjs --help/] },
  { name: "m11: --seed-panel is ignored", patches: [{ file: "warm-panel.mjs", from: "if (argv.includes(\"--seed-panel\"))", to: "if (false)" }], expect: [/^\(g\) warm-panel\.mjs --seed-panel/] },
];
if (isMain(import.meta.url)) process.exit(await main({ label: "WARM PANEL", scenarios, MUTANTS, scriptsDir, argv: A }));
