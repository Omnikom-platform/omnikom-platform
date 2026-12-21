// Usage: node test-read-bing-browser.mjs [--scripts <dir>]
// Test of read-bing.mjs through a REAL browser on INVENTED result pages (a server on 127.0.0.1), AB-12. BROWSE-LIKE-A-PERSON: read-bing opens the start page, reaches Bing by its name and types the phrase;
// it loads no Bing address. The driver is the real one (connect, evaluate, close); the only things this test replaces are io.sleep (a recorder: no real wait) and the three seams that touch an engine:
// openPlain (the start page becomes a page on the invented server), reach (a recorder: no engine is reached) and type (its stand-in sends the same tab to the invented server's result page for the
// phrase). Every address the test lets the browser load is on 127.0.0.1 and any other one is REFUSED and recorded, so that no real page is ever loaded. One headless browser on a temp profile for the whole file
// (B5: the test refuses port 9333 and any Edge, the owner's browser). No network, no real site.
// It is a browser test: the head runs it through the machine lock (node ~/.claude/scripts/heavy.mjs -- node test-read-bing-browser.mjs); it is NOT on the GitHub list (ci-tests.json).
// B1 three invented result pages become three captures with the right positions; B2 a page with a check title is recovered (refresh, tab restart), then BLOCKED for the run, no stop, and the page recorded no input event of any kind;
// B3 the tab count never passes 1 and the server saw exactly one request per page (no reload); B4 a page that answers 429 gets the same recovery and no stop (owner 2026-12-02).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
// PEWP_GUARD_ALLOW (review of TEST-PRELOAD): the one headless Chrome on a temp profile that this browser test drives (its own CI step, full.yml search_skill_browser); chrome.exe here, google-chrome on the GitHub runner; never Edge
process.env.PEWP_GUARD_ALLOW = "chrome,google-chrome";
import { fileURLToPath, pathToFileURL } from "node:url";
import { J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";
import { spawnBrowser } from "./lib-browser-profile.mjs";
import { CHROME_PATH, DEVTOOLS_PORT_WAIT_MS } from "./cdp-measure.mjs";
import { START_PAGE } from "./lib-reach-engine.mjs";
import { recoverWall } from "./lib-wall-io.mjs";
import { loadTemplates, writeSheet, markOk } from "./lib-phrase-sheet.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const HOST = "read-bing-browser.test", SITE = "https://" + HOST + "/";
const PACE = { tabsAtOnce: 1, afterLoadSeconds: 3, gapSeconds: 45, maxPagesPerRun: 30 };
const DESC = { result: "li.b_algo", link: "h2 a", title: "h2", related: ".b_rs a", ask: ".rwrl", footerPlace: "#fl" };
// UNIFY fix "bingb" (2026-12-21): GitHub's runner failed B0 at exactly 10 s ("did not open its DevTools port"), the fixed wait that fix "sm" removed from cdp-measure. A RUNNING browser gets the shared
// DEVTOOLS_PORT_WAIT_MS (60 s) to write its port; one that has ENDED without a port fails at once (no waiting out the clock). Returns the port, or null.
export async function waitDevToolsPort({ dir, proc, limitMs = DEVTOOLS_PORT_WAIT_MS, stepMs = 100 }) {
  const until = Date.now() + limitMs;
  for (;;) {
    try { const p = Number(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0].trim()); if (p) return p; } catch { /* not yet */ }
    if (proc.exitCode !== null || proc.signalCode !== null || Date.now() >= until) return null;
    await sleep(stepMs);
  }
}
// B5: the test browser is never the owner's: not the debug port 9333, not an Edge, not a profile outside the temp folder
export const ownerBrowserRefusal = ({ port, exe, dir }) => Number(port) === 9333 ? "port 9333 is the owner's debug Edge" : /msedge|edge/i.test(path.basename(String(exe || ""))) ? "an Edge is the owner's browser" : dir && !path.resolve(String(dir)).startsWith(path.resolve(os.tmpdir())) ? "the profile is not in the temp folder" : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const imp = (dir, f) => import(pathToFileURL(path.join(dir, f)).href);

// ---------------------------------------------------------------- the invented pages. Every page records each input event it gets (a beacon to /__ev), so that "nothing was typed, clicked or scrolled" is read from the server's log.
const EVENTS = ["keydown", "keypress", "keyup", "input", "click", "mousedown", "mouseup", "mousemove", "pointerdown", "wheel", "scroll", "touchstart", "focusin"];
const REC = "<script>for(const k of " + JSON.stringify(EVENTS) + ")addEventListener(k,()=>navigator.sendBeacon('/__ev?k='+k),true);</script>";
function html(q) {
  if (q.startsWith("check")) return "<!doctype html><html><head><title>Verify you are human</title></head><body><h1>One more step</h1><p>Please verify you are human to continue.</p><input id=\"box\">" + REC + "</body></html>";
  const n = q.replace(/\W/g, "");
  return "<!doctype html><html><head><title>" + q + " - Search</title></head><body><ol>"
    + "<li class=\"b_algo\"><h2><a href=\"https://" + n + "-a.test/one\">First " + q + "</a></h2></li>"
    + "<li class=\"b_algo\"><h2>No link here</h2></li>"
    + "<li class=\"b_algo\"><h2><a href=\"javascript:void(0)\">Script link</a></h2></li>"
    + "<li class=\"b_algo\"><h2><a href=\"https://" + n + "-b.test/two\">Second   " + q + "</a></h2></li>"
    + "</ol><div class=\"b_rs\"><a>related " + q + "</a></div><div class=\"rwrl\">Question about " + q + "?</div><div id=\"fl\">Tracy, California</div>" + REC + "</body></html>";
}
async function startServer() {
  const log = [], server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/__ev") { log.push({ kind: "event", x: u.searchParams.get("k") }); res.statusCode = 204; return res.end(); }
    if (u.pathname === "/start") { log.push({ kind: "start" }); res.setHeader("content-type", "text/html; charset=utf-8"); return res.end("<!doctype html><title>Start</title><p>Start page</p>"); }
    if (u.pathname === "/search") {
      const q = u.searchParams.get("q") || "";
      log.push({ kind: "load", q });
      res.setHeader("content-type", "text/html; charset=utf-8");
      if (q.startsWith("limit")) { res.statusCode = 429; return res.end("<!doctype html><title>Too many requests</title><p>Slow down.</p>"); }
      return res.end(html(q));
    }
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: "http://127.0.0.1:" + server.address().port, log, close: () => server.close() };
}

// ---------------------------------------------------------------- one real headless browser for the whole file
let BR = null;
async function browser() {
  if (BR) return BR;
  if (!CHROME_PATH) throw new Error("no Chrome found (set CHROME_PATH)");
  const refused = ownerBrowserRefusal({ exe: CHROME_PATH });
  if (refused) throw new Error("refused to start: " + refused);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-rb-chrome-"));
  const proc = spawnBrowser({ exe: CHROME_PATH, dir, args: ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "about:blank"], options: { stdio: "ignore", windowsHide: true } });
  proc.on("error", () => {});
  const port = await waitDevToolsPort({ dir, proc });
  BR = { proc, dir, port };
  if (!port) { closeBrowser(); throw new Error("the test browser did not open its DevTools port"); }
  const refusedPort = ownerBrowserRefusal({ port, dir });
  if (refusedPort) { closeBrowser(); throw new Error("refused to drive: " + refusedPort); }
  return BR;
}
function closeBrowser() {
  if (!BR) return;
  const { proc, dir } = BR; BR = null;
  if (proc.exitCode === null && proc.signalCode === null) {
    if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(proc.pid)], { stdio: "ignore", timeout: 10000, windowsHide: true });
    else { try { proc.kill("SIGKILL"); } catch { /* gone */ } }
  }
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the reaper takes it */ }
}
process.on("exit", closeBrowser);
const pageTabs = async (port, base) => { try { return (await (await fetch("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(10000) })).json()).filter((t) => t.type === "page" && String(t.url).startsWith(base)); } catch { return null; } };

// the sheet of the run (phrases.tsv + "sheet ok"): one bing line per phrase; read-bing types these, it reads no request file
function SHEET(pewp, phrases) {
  const tpl = loadTemplates(), lines = phrases.map((q, i) => ({ engine: "bing", kind: "query", template: "t" + i, phrase: q, audience: "buy", place: "Tracy, CA", vars: { place: { value: "Tracy, CA", source: "answers.places[0]" } } }));
  writeSheet(pewp, { lines, missing: [], dropped: [], counts: { bing: lines.length }, caps: tpl.caps, probe: {} }); markOk(pewp, tpl);
}
function fresh(tmp, n, phrases) {
  const cwd = path.join(tmp, n), pewp = path.join(cwd, "site-checks", HOST, ".pewp"), serp = path.join(pewp, "captures", "serp");
  W(path.join(pewp, "business.json"), { name: "Read Bing Browser Realty", domain: HOST, market: { country: "US", language: "en" }, vocabulary: ["homes"], offer: "homes" });
  SHEET(pewp, phrases);
  return { cwd, serp, rec: () => J(path.join(serp, "bing-read.json")), cap: (id) => J(path.join(serp, id + ".bing.json")), has: (id) => fs.existsSync(path.join(serp, id + ".bing.json")) };
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  // B5 first: no browser is needed to prove that the test refuses the owner's browser
  check("B5: the test refuses port 9333, any Edge and a profile outside the temp folder, and accepts its own temp Chrome", ownerBrowserRefusal({ port: 9333 }) !== null && ownerBrowserRefusal({ exe: "C:/x/msedge.exe" }) !== null && ownerBrowserRefusal({ dir: path.join(path.parse(os.tmpdir()).root, "owner-profile") }) !== null && ownerBrowserRefusal({ port: 41234, exe: "C:/x/chrome.exe", dir: path.join(os.tmpdir(), "p") }) === null, "");
  // B6/B7: the port wait (no browser needed): the limit is the shared 60 s, and a browser that has ended fails at once, not after the limit
  check("B6: a running browser gets the shared DEVTOOLS_PORT_WAIT_MS (60 s) to write its port, not a fixed 10 s", DEVTOOLS_PORT_WAIT_MS === 60000 && /limitMs = DEVTOOLS_PORT_WAIT_MS/.test(waitDevToolsPort.toString()), "DEVTOOLS_PORT_WAIT_MS is " + DEVTOOLS_PORT_WAIT_MS);
  { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-rb-wait-")), ended = spawnSync(process.execPath, ["-e", "0"], { stdio: "ignore", timeout: 10000 }), t0 = Date.now();
    const gone = await waitDevToolsPort({ dir: d, proc: { exitCode: ended.status, signalCode: null } }), ms = Date.now() - t0;
    const t1 = Date.now(), live = await waitDevToolsPort({ dir: d, proc: { exitCode: null, signalCode: null }, limitMs: 1500, stepMs: 50 }), liveMs = Date.now() - t1;
    setTimeout(() => fs.writeFileSync(path.join(d, "DevToolsActivePort"), "41234\n/devtools/browser/x"), 400);
    const late = await waitDevToolsPort({ dir: d, proc: { exitCode: null, signalCode: null }, limitMs: 5000, stepMs: 50 });
    fs.rmSync(d, { recursive: true, force: true });
    check("B7: a browser that ended without a port fails at once (under 1 s, not the limit); a running one is waited for up to the limit and a port written late (after 0.4 s) is read", gone === null && ms < 1000 && live === null && liveMs >= 1400 && late === 41234, JSON.stringify({ gone, ms, live, liveMs, late })); }
  let br;
  try { br = await browser(); } catch (e) { check("B0: the test browser opens on its own temp profile", false, "no test browser: " + e.message); return results; }
  const tmp = mkTmp("read-bing-browser"), srv = await startServer();
  const mod = await imp(dir, "read-bing.mjs"), ace = await imp(dir, "lib-ask-pace.mjs");
  const pf = path.join(tmp, "pages.json"); W(pf, { pace: PACE, bing: { selectors: DESC } });
  let n = 0;
  // one run through the real driver; the start page and the typed phrase are turned to the invented server (any other address is refused), and only io.sleep is replaced
  async function go(phrases) {
    const f = fresh(tmp, "run" + ++n, phrases), stops = path.join(tmp, "stops" + n); fs.mkdirSync(stops, { recursive: true });
    process.env.OMNIKOM_STOPS_DIR = stops;
    srv.log.length = 0;
    const real = { ...mod.drv }, savedSleep = ace.io.sleep, waits = [], tabs = [], lines = [], navs = [], reached = [], refused = [];
    const local = (u) => { if (!String(u).startsWith(srv.base + "/")) { refused.push(String(u)); throw new Error("refused: not the invented server: " + u); } return u; };
    const settle = async (c, t) => { for (let i = 0; i < 100; i++) { try { if (await real.evalIn(c, t.sessionId, "document.readyState") === "complete") return; } catch { /* mid-load */ } await sleep(100); } };
    mod.drv.openPlain = async (c, u) => { if (u !== START_PAGE) { refused.push(String(u)); throw new Error("refused: the tab opens on the start page only, not " + u); } navs.push(srv.base + "/start"); return real.openPlain(c, srv.base + "/start"); };
    mod.drv.reach = async (c, t, name) => { reached.push(name); return { ok: true }; };   // no engine is reached; the recorder says by which name it was asked
    mod.drv.type = async (c, t, q) => { const u = local(srv.base + "/search?q=" + encodeURIComponent(q)); navs.push(u); await c.send("Page.navigate", { url: u }, t.sessionId); await settle(c, t); return { ok: true }; };   // stand-in for Bing's own box
    // the real recovery steps (refresh, tab restart) through recoverWall; the restart goes through the seams above (the module's own drv.recover restarts with functions that bypass them)
    mod.drv.recover = async (c, t, query) => {
      let p = t;
      const outcome = await recoverWall({
        readText: async () => { try { return await real.evalIn(c, p.sessionId, "document.body ? document.body.innerText.slice(0,2000) : document.title"); } catch { return ""; } },
        evalJS: (x) => real.evalIn(c, p.sessionId, x),
        reload: async () => { await c.send("Page.reload", { ignoreCache: true }, p.sessionId, 20000); await settle(c, p); },
        clickXY: async () => {},
        status: async () => { try { return Number(await real.evalIn(c, p.sessionId, "(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0")) || null; } catch { return null; } },
        restart: async () => { await real.closePage(c, p.targetId); p = await mod.drv.openPlain(c, START_PAGE); await mod.drv.reach(c, p, "bing"); await mod.drv.type(c, p, query); },
        sleep: async () => {},
      }).catch(() => ({ cleared: false }));
      return { outcome, tab: p };
    };
    mod.drv.evalIn = async (c, s, x) => { const t = await pageTabs(br.port, srv.base); tabs.push(t ? t.length : -1); return real.evalIn(c, s, x); };
    ace.io.sleep = async (ms) => { waits.push(ms / 1000); };
    try {
      const r = await mod.run([SITE, "--cwd", f.cwd, "--port", String(br.port), "--pages-file", pf], { out: (l) => lines.push(l) });
      await sleep(300);
      return { ...r, f, waits, tabs, lines, navs, reached, refused, last: lines[lines.length - 1] || "", stopFile: path.join(stops, "bing.json"), tabsAfter: await pageTabs(br.port, srv.base) };
    } finally { Object.assign(mod.drv, real); ace.io.sleep = savedSleep; delete process.env.OMNIKOM_STOPS_DIR; }
  }
  try {
    // B1 and B3: three invented phrases, typed, then counted
    const x = await go(["ok one", "ok two", "ok three"]);
    const bad = [];
    if (x.code !== 0 || x.f.rec().read.join() !== "ok-one,ok-two,ok-three") bad.push("exit " + x.code + " " + x.last);
    for (const id of ["ok-one", "ok-two", "ok-three"]) {
      if (!x.f.has(id)) { bad.push("no " + id); continue; }
      const c = x.f.cap(id), q = id.replace(/-/g, ""), o = c.organic;
      if (o.length !== 2 || o[0].position !== 1 || o[1].position !== 2 || o[0].url !== "https://" + q + "-a.test/one" || o[1].url !== "https://" + q + "-b.test/two" || o[1].title !== "Second " + id.replace(/-/g, " ")) bad.push(id + " organic " + JSON.stringify(o));
      if (c.location.footer !== "Tracy, California" || c.relatedSearches.length !== 1 || c.paa.length !== 1 || c.engine !== "bing" || c.browser !== "work browser" || c.device !== "desktop" || !/1 block with no link/.test(c.notes)) bad.push(id + " fields " + JSON.stringify({ l: c.location, r: c.relatedSearches, p: c.paa, n: c.notes }));
    }
    check("B1: three typed phrases are read through the real driver into three captures with the right positions, the footer place, the related searches and the questions, device desktop", bad.length === 0, bad.join(" | "));
    const loads = srv.log.filter((e) => e.kind === "load").map((e) => e.q), starts = srv.log.filter((e) => e.kind === "start").length;
    check("B3: the tab count never passes 1 (looked at after each read), the tab is gone at the end, the start page was opened once, Bing was reached by its name once, each phrase was typed once in order (no reload), and nothing but the invented server was loaded", x.tabs.length === 3 && x.tabs.every((t) => t === 1) && Array.isArray(x.tabsAfter) && x.tabsAfter.length === 0 && starts === 1 && x.reached.join() === "bing" && loads.join("|") === "ok one|ok two|ok three" && x.waits.join() === "3,45,3,45,3" && x.refused.length === 0 && x.navs.every((u) => u.startsWith(srv.base + "/") && !/bing\.com/i.test(u)), JSON.stringify({ tabs: x.tabs, after: x.tabsAfter && x.tabsAfter.length, starts, reached: x.reached, loads, waits: x.waits, refused: x.refused }));
    // B2: a check page first. Owner 2026-12-02: recovered (hard refresh, then tab restart), never a stop; the page stays walled, so the run is BLOCKED for this run only
    const y = await go(["check one", "ok two"]);
    const touched = srv.log.filter((e) => e.kind === "event"), yl = srv.log.filter((e) => e.kind === "load").map((e) => e.q), yr = fs.existsSync(path.join(y.f.serp, "bing-read.json")) ? y.f.rec() : {};
    check("B2: a page with a check title is recovered (refreshed and the tab restarted: the phrase loaded 3 times, the restart from the start page), still walled it is BLOCKED for this run only: exit 3, no stop file, no capture, the second phrase never typed, the tab closed, no input event", y.code === 3 && !fs.existsSync(y.stopFile) && !yr.stop && yr.status === "blocked" && !y.f.has("check-one") && yl.length >= 3 && yl.every((q) => q === "check one") && y.tabsAfter && y.tabsAfter.length === 0 && touched.length === 0 && y.refused.length === 0, JSON.stringify({ code: y.code, last: y.last, touched, loads: yl, rec: yr, after: y.tabsAfter && y.tabsAfter.length, refused: y.refused }));
    // B4: a 429, same recovery
    const z = await go(["limit one", "ok two"]);
    const zl = srv.log.filter((e) => e.kind === "load").map((e) => e.q), zr = fs.existsSync(path.join(z.f.serp, "bing-read.json")) ? z.f.rec() : {};
    check("B4: a page that answers 429 is recovered (refreshed and the tab restarted: the phrase loaded 3 times), still 429 it is BLOCKED for this run only: exit 3, no stop file, no capture, the second phrase never typed, the tab closed", z.code === 3 && !fs.existsSync(z.stopFile) && !zr.stop && zr.status === "blocked" && !z.f.has("limit-one") && zl.length >= 3 && zl.every((q) => q === "limit one") && z.tabsAfter && z.tabsAfter.length === 0 && z.refused.length === 0, JSON.stringify({ code: z.code, last: z.last, loads: zl, rec: zr }));
  } finally { srv.close(); rmTmp(tmp); }
  return results;
}

const RB = "read-bing.mjs", RC = "const rc = await drv.recover(cdp, tab, t.query);";
const MUTANTS = [
  { name: "a robot check is not recovered", patches: [{ file: RB, from: RC, to: 'const rc = t.query.startsWith("check") ? { outcome: null, tab } : await drv.recover(cdp, tab, t.query);' }], expect: [/^B2:/] },
  { name: "a 429 is not recovered", patches: [{ file: RB, from: RC, to: 'const rc = t.query.startsWith("limit") ? { outcome: null, tab } : await drv.recover(cdp, tab, t.query);' }], expect: [/^B4:/] },
];
const code = await main({ label: "READ BING BROWSER", scenarios, MUTANTS, scriptsDir, argv: A.includes("--mutant") ? A : [...A, "--no-mutants"] });
closeBrowser();
process.exit(code);
