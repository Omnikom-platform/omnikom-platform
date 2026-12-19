#!/usr/bin/env node
// Usage: node test-google-crawl.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// GOOGLE-CRAWL-CHECK R1, R2, R5 (brief of the AUDIT head, 2026-12-14 01:39): the audit step google-crawl runs Google's Rich Results Test (the real Googlebot smartphone) on the
// client's home page and up to 4 key pages, in ONE tab, typing each address into the page's own box one key per character, and saves the crawl line, the crawl time, the rendered
// HTML, a screenshot and the rich-result items. FIXTURES ONLY: page texts under fixtures/google-crawl/, and a fake page that records every CDP call. No browser, no profile, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const FX = path.join(here, "fixtures", "google-crawl");
const fx = (n) => fs.readFileSync(path.join(FX, n), "utf8");
const HOME = "https://www.example.com/";

// a fake Rich Results Test page: the home view has a box; Enter starts a test of what the key events spelled; polls return a scripted answer per address.
// script[url] = { text, batch = [[body, ...], ...] (the batchexecute bodies the network capture hands over, one list per take, once the crawl line shows), walls = 0 (how many tests of this address end in the wall text first), wallText }
function fakePage(m, script, { held = null, cleared = false } = {}) {
  const log = [], st = { phase: "blank", typed: "", focused: false, cur: null, polls: 0, takes: 0, attempts: {} };
  const page = {
    log, st,
    async goto(u) { log.push({ goto: u }); st.phase = "home"; st.typed = ""; st.focused = false; st.cur = null; st.polls = 0; st.takes = 0; },
    async send(method, p = {}) {
      if (method === "Input.dispatchKeyEvent") {
        log.push({ key: p.type, k: p.key, text: p.text });
        if (p.type === "keyDown") {
          if (p.key === "Enter") { st.phase = "running"; st.cur = script[st.typed] || null; st.polls = 0; st.attempts[st.typed] = (st.attempts[st.typed] || 0) + 1; log.push({ enter: st.typed }); }
          else if (p.text && st.focused) st.typed += p.text;
        }
        return {};
      }
      if (method === "Input.insertText") { log.push({ insert: p.text }); st.typed += p.text; return {}; }
      if (method === "Input.dispatchMouseEvent") { if (p.type === "mousePressed") { log.push({ click: [p.x, p.y] }); if (p.x === 300) st.focused = true; } return {}; }
      if (method === "Page.captureScreenshot") { log.push({ shot: st.typed }); return { data: "" }; }
      return {};
    },
    async eval(e) {
      log.push({ eval: String(e).slice(0, 24) });
      if (e === m.EXPR_BOX) return st.phase === "home" ? { x: 300, y: 200 } : null;
      if (e === m.EXPR_HELD) return held !== null ? held : st.typed;
      if (e === m.EXPR_TEXT) {
        if (st.phase !== "running" || !st.cur) return "Rich Results Test\n\nEnter a URL to test";
        st.polls++;
        if ((st.attempts[st.typed] || 0) <= (st.cur.walls || 0)) return st.cur.wallText || fx("quota.txt");
        return st.polls < 2 ? "Rich Results Test\n\nTesting your page\nRunning the test" : st.cur.text;
      }
      return null;
    },
    network: {
      async start() { log.push({ net: "start", typed: st.typed }); st.takes = 0; },
      async take() { log.push({ net: "take", after: st.polls }); const c = st.cur; if (!c || st.polls < 2) return []; return (c.batch || [])[st.takes++] || []; },
    },
    async recover() { log.push({ recover: true }); return { cleared }; },
    async close() { log.push({ closed: true }); },
  };
  return page;
}
const PNG1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
// the answer that carries the screenshot of one test: the picture is the text "PNG:<address>" so a test can tell whose it is
const shotBody = (u) => { const j = JSON.stringify([["wrb.fr", "YDPhmb", JSON.stringify(["EXAMPLEtestIDxxxxxxxxxx", Buffer.from("PNG:" + u).toString("base64")]), null, null, null, "generic"], ["di", 1]]); return ")]}'\n\n" + j.length + "\n" + j + "\n"; };
const BATCH = [[fx("batch-crawled.txt")], [fx("batch-shot.txt")]];
// a fake CDP connection: listeners (a Set) and send(); bodies[requestId] is what Network.getResponseBody answers
function fakeCdp(bodies) {
  const listeners = new Set(), sent = [];
  return { listeners, sent, emit(m) { for (const l of [...listeners]) l(m); }, async send(method, params, sid) { sent.push({ method, params, sid }); if (method === "Network.getResponseBody") { const b = bodies[params.requestId]; if (!b) throw new Error("No resource with given identifier found"); return b; } return {}; } };
}

// one run folder: <tmp>/site-checks/example.com/.pewp with position.json and a snapshot of the given pages
function makeRun(t, { site = HOME, pages = [] } = {}) {
  const runDir = path.join(t, "site-checks", "example.com"), pewp = path.join(runDir, ".pewp");
  fs.mkdirSync(pewp, { recursive: true });
  W(path.join(pewp, "position.json"), { position: { site, reach: "local", places: [] } });
  if (pages.length) W(path.join(runDir, "snapshots", "2026-12-14", "_site.json"), { finishedAt: "2026-12-14T00:10:00Z", pages: pages.map((u) => ({ url: u, status: 200 })) });
  return { runDir, pewp, out: path.join(pewp, "google-crawl") };
}
const tree = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map(String).sort() : []);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const href = (f) => pathToFileURL(path.join(dir, f)).href + "?" + Math.random();
  const m = await import(href("lib-google-crawl.mjs")).catch((e) => ({ missing: String(e.message) }));
  const g = await import(href("google-crawl.mjs")).catch((e) => ({ missing: String(e.message) }));
  if (m.missing || g.missing) { check("the step exists: lib-google-crawl.mjs and google-crawl.mjs load", false, JSON.stringify({ lib: m.missing, step: g.missing })); return results; }
  const paceDir = mkTmp("crawl-pace"); process.env.OMNIKOM_PACE_DIR = paceDir;

  // ---- R1: the four page texts
  const none = m.judge({ text: fx("crawled-none.txt"), html: fx("real-page.html") });
  check("R1: 'Crawled successfully' is read: state crawled, the crawl time as the page shows it", none.crawl.state === "crawled" && none.crawl.crawlTime === "Dec 14, 2026, 1:36:22 AM" && /Crawled successfully on/.test(none.crawl.line), JSON.stringify(none.crawl));
  check("R1: 'No items detected' is read: items none, count 0", none.items.kind === "none" && none.items.valid === 0, JSON.stringify(none.items));
  const valid = m.judge({ text: fx("crawled-valid.txt"), html: fx("real-page.html") });
  check("R1: '3 valid items detected' is read: items valid, count 3", valid.items.kind === "valid" && valid.items.valid === 3 && valid.crawl.state === "crawled", JSON.stringify(valid.items));
  const failed = m.judge({ text: fx("crawl-failed.txt"), html: "" });
  check("R1: a crawl failure is read: state failed, verdict CRAWL-FAILED, and it is never 'the real page'", failed.crawl.state === "failed" && failed.verdict === "CRAWL-FAILED" && failed.googlebotGetsRealPage !== true, JSON.stringify({ crawl: failed.crawl, v: failed.verdict }));
  const blank = m.judge({ text: "Rich Results Test\nsomething else", html: "" });
  check("R1: a page that says neither is NOT-READ, never a guess", blank.crawl.state === "unknown" && blank.verdict === "NOT-READ" && blank.googlebotGetsRealPage === null, JSON.stringify(blank));

  // ---- R2: a challenge page is not the real page
  check("R2: the 'Just a moment' challenge fixture is classed challenge", m.classifyHtml(fx("challenge-page.html")) === "challenge", m.classifyHtml(fx("challenge-page.html")));
  check("R2: a real page is classed real, also with a challenge-platform script among a full body", m.classifyHtml(fx("real-page.html")) === "real" && m.classifyHtml(fx("real-page-with-cdn-script.html")) === "real", JSON.stringify([m.classifyHtml(fx("real-page.html")), m.classifyHtml(fx("real-page-with-cdn-script.html"))]));
  const ch = m.judge({ text: fx("crawled-none.txt"), html: fx("challenge-page.html") });
  check("R2: crawled, but the saved HTML is the challenge page: verdict BLOCKED-BY-CHALLENGE and googlebotGetsRealPage false", ch.verdict === "BLOCKED-BY-CHALLENGE" && ch.googlebotGetsRealPage === false, JSON.stringify({ v: ch.verdict, g: ch.googlebotGetsRealPage }));
  check("R2: crawled and the saved HTML is real: GOOGLEBOT-GETS-REAL-PAGE, true", none.verdict === "GOOGLEBOT-GETS-REAL-PAGE" && none.googlebotGetsRealPage === true, JSON.stringify({ v: none.verdict, g: none.googlebotGetsRealPage }));
  const noHtml = m.judge({ text: fx("crawled-none.txt"), html: "" });
  check("R2: crawled but no HTML was saved: googlebotGetsRealPage is null (never true without the HTML)", noHtml.googlebotGetsRealPage === null && noHtml.verdict === "CRAWLED-HTML-NOT-SAVED", JSON.stringify({ v: noHtml.verdict, g: noHtml.googlebotGetsRealPage }));
  check("R5: the quota page and the 'Just a moment' page are walls; a result page is not", m.classifyWall(fx("quota.txt")) === "quota" && m.classifyWall("Just a moment...\nChecking your browser") === "challenge" && m.classifyWall(fx("crawled-none.txt")) === null, JSON.stringify([m.classifyWall(fx("quota.txt")), m.classifyWall("Just a moment..."), m.classifyWall(fx("crawled-none.txt"))]));

  // ---- the answers of the page itself (batchexecute), not its panels: fixtures in the real shape of 2026-12-14
  const X = m.extractRrt([fx("batch-crawled.txt"), fx("batch-shot.txt")]);
  check("R1: the tested page's rendered HTML is the first item of the ueowNe answer, byte for byte", X.html === fx("real-page.html"), JSON.stringify(X.html).slice(0, 120));
  check("R1: the HTTP answer Googlebot got (C4lTm): status, status text, content type and the raw header block", X.http && X.http.status === 200 && X.http.statusText === "OK" && X.http.contentType === "text/html" && /^HTTP\/1\.1 200 OK\r\nDate: /.test(X.http.headers) && /Content-Type: text\/html; charset=utf-8/.test(X.http.headers), JSON.stringify(X.http));
  check("R1: the console messages (C4lTm): level, text, source address and line, in order", JSON.stringify(X.console) === JSON.stringify([{ level: 5, text: "Error with Permissions-Policy header: Unrecognized feature: 'web-share'.", source: "", line: 0 }, { level: 4, text: "[app] layout: narrow screen", source: "https://www.example.com/assets/app.js", line: 6 }]), JSON.stringify(X.console));
  check("R1: the page resources (OFNzWe): address, robots.txt address, kind and code, in order", X.resources.length === 3 && JSON.stringify(X.resources[0]) === JSON.stringify({ url: "https://www.example.com/assets/logo.webp", robotsUrl: "https://www.example.com/robots.txt", kind: 1, code: 2, meaning: "loaded" }) && X.resources[2].kind === 5, JSON.stringify(X.resources));
  const lb = (X.items[0] || {}).groups ? X.items[0].groups[0] : {};
  check("R1: the detected items (zUbeBb): each type with its code and groups; a field is a name, a value (null for a nested object) and a depth", X.items.length === 2 && X.items[0].typeCode === 4 && X.items[1].typeCode === 54 && lb.name === "Example Plumbing" && JSON.stringify(lb.fields.slice(0, 2)) === JSON.stringify([{ depth: 0, name: "type", value: "Organization" }, { depth: 0, name: "type", value: "Plumber" }]) && lb.fields.some((f) => f.name === "areaServed" && f.value === null && f.depth === 0) && lb.fields.some((f) => f.name === "name" && f.value === "Denver, CO" && f.depth === 1), JSON.stringify(X.items).slice(0, 500));
  check("R1: the issues of an item (zUbeBb): the code and the name of the field, and they are not read as fields", JSON.stringify(lb.issues) === JSON.stringify([{ code: 8, field: "priceRange", meaning: "missing field priceRange (optional)" }, { code: 9, field: "image", meaning: "missing field image (optional)" }]) && !lb.fields.some((f) => f.name === "priceRange"), JSON.stringify({ issues: lb.issues, n: lb.fields.length }));
  check("R1: the screenshot (YDPhmb) is the PNG as base64, and the crawl time (HZPzjb) is read as an ISO time", X.screenshot === PNG1 && X.crawledAtIso === "2026-12-13T23:36:22.000Z" && X.testedUrl === "https://www.example.com/", JSON.stringify({ shot: String(X.screenshot).slice(0, 20), at: X.crawledAtIso, url: X.testedUrl }));
  const noise = m.extractRrt([fx("batch-noise.txt"), "", null, "not an answer at all"]);
  check("R1: a body that is noise or broken is skipped without a crash: nothing is read from it", noise.html === "" && noise.items.length === 0 && noise.screenshot === null && noise.http === null && noise.console.length === 0, JSON.stringify(noise).slice(0, 200));
  const later = m.extractRrt([fx("batch-crawled.txt"), fx("batch-challenge.txt")]);
  check("R1: a later answer of the same kind replaces an earlier one (the test of the last address, not the first)", later.html === fx("challenge-page.html"), JSON.stringify(later.html).slice(0, 80));
  check("the tested-page panel is not read: the page's own answers are the only source (no EXPR_VIEW, no EXPR_CODE)", m.EXPR_VIEW === undefined && m.EXPR_CODE === undefined, JSON.stringify([typeof m.EXPR_VIEW, typeof m.EXPR_CODE]));

  // ---- RPC_IDS: one table of the answer ids; a missing or changed answer stops the step; the code tables hold only what was seen live
  const SRCTXT = fs.readFileSync(path.join(dir, "lib-google-crawl.mjs"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const STEPTXT = fs.readFileSync(path.join(dir, "google-crawl.mjs"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  const IDS = { html: "ueowNe", screenshot: "YDPhmb", console: "C4lTm", resources: "OFNzWe", items: "zUbeBb", crawl: "HZPzjb" };
  check("RPC_IDS: one exported table names the six answers (html, screenshot, console and headers, resources, items, crawl info)", JSON.stringify(m.RPC_IDS) === JSON.stringify(IDS) && Object.isFrozen(m.RPC_IDS), JSON.stringify(m.RPC_IDS));
  check("RPC_IDS: every read goes through the table: each id string is written once in the library (the table) and never in the step", Object.values(IDS).every((id) => SRCTXT.split('"' + id + '"').length === 2 && !STEPTXT.includes(id)), JSON.stringify(Object.values(IDS).map((id) => [id, SRCTXT.split('"' + id + '"').length - 1, STEPTXT.includes(id)])));
  // an answer taken out of / changed in the bodies
  const rewrite = (body, id, fn) => String(body).split("\n").map((ln) => { if (!ln.startsWith("[")) return ln; const a = JSON.parse(ln); const out = []; for (const e of a) { if (Array.isArray(e) && e[0] === "wrb.fr" && e[1] === id) { const n = fn(JSON.parse(e[2])); if (n === undefined) continue; out.push([e[0], e[1], JSON.stringify(n), ...e.slice(3)]); } else out.push(e); } return JSON.stringify(out); }).join("\n");
  const caught = (bodies, opts) => { try { m.extractRrt(bodies, { strict: true, ...opts }); return null; } catch (e) { return e; } };
  const OKB = [fx("batch-crawled.txt"), fx("batch-shot.txt")];
  check("RPC shape: the real shape of every answer passes the check, and the check is the same reader as extractRrt", caught(OKB, {}) === null && m.extractRrt(OKB, { strict: true }).html === fx("real-page.html"), String(caught(OKB, {})));
  const missing = Object.entries(IDS).map(([key, id]) => [key, id, caught(key === "screenshot" ? [OKB[0]] : [rewrite(OKB[0], id, () => undefined), OKB[1]], {})]);
  check("RPC shape: an answer that is missing stops with the named error RRT-RPC-CHANGED <id>, for each of the six", missing.every(([, id, e]) => e && e.message === "RRT-RPC-CHANGED " + id && e.rpc === id && e.why === "missing"), JSON.stringify(missing.map(([k, id, e]) => [k, e && e.message])));
  const shaped = [["console", "C4lTm", (d) => d.slice(0, 3)], ["resources", "OFNzWe", () => [[["only-a-url"]], 0, true]], ["items", "zUbeBb", () => [[1], "not a list"]], ["crawl", "HZPzjb", () => [[1], "not a time"]], ["html", "ueowNe", () => [42]]].map(([k, id, fn]) => [k, id, caught([rewrite(OKB[0], id, fn), OKB[1]], {})]);
  check("RPC shape: an answer whose shape changed stops with RRT-RPC-CHANGED <id>, and is never read as an empty result (no issues, no resources)", shaped.every(([, id, e]) => e && e.message === "RRT-RPC-CHANGED " + id && e.why === "shape"), JSON.stringify(shaped.map(([k, id, e]) => [k, e && e.message])));
  const chE = caught([fx("batch-changed.txt"), fx("batch-shot.txt")], {});
  check("RPC shape: the fixture of a changed C4lTm (the header block a bare string) stops with RRT-RPC-CHANGED C4lTm", chE && chE.message === "RRT-RPC-CHANGED C4lTm" && chE.rpc === "C4lTm", String(chE && chE.message));
  const noItems = [rewrite(OKB[0], IDS.items, () => undefined), OKB[1]];
  check("RPC shape: a missing items answer stops the step only when the page said it found items; a page that found none may leave it out", caught(noItems, { itemsExpected: true }) !== null && caught(noItems, { itemsExpected: false }) === null, JSON.stringify([String(caught(noItems, { itemsExpected: true })), caught(noItems, { itemsExpected: false })]));
  check("RPC shape: a lenient read (no strict) of the same changed bodies does not throw (the check is the one place that stops)", (() => { try { m.extractRrt([fx("batch-changed.txt")]); return true; } catch { return false; } })(), "threw");
  // the tables
  check("tables: ISSUE_CODES holds only 8 (missing field priceRange, optional) and 9 (missing field image, optional), each with its source (RRT result IBVveXZufryAi4bxq52VaQ, 2026-12-14)", JSON.stringify(Object.keys(m.ISSUE_CODES)) === JSON.stringify(["8", "9"]) && m.ISSUE_CODES[8].meaning === "missing field priceRange (optional)" && m.ISSUE_CODES[9].meaning === "missing field image (optional)" && Object.values(m.ISSUE_CODES).every((v) => /IBVveXZufryAi4bxq52VaQ/.test(v.source) && /2026-12-14/.test(v.source)), JSON.stringify(m.ISSUE_CODES));
  check("tables: RESOURCE_CODES holds only 2 = loaded (all 10 resources, 'All resources were loaded', same result), with its source; the kind values 1 to 4 have no table", JSON.stringify(Object.keys(m.RESOURCE_CODES)) === JSON.stringify(["2"]) && m.RESOURCE_CODES[2].meaning === "loaded" && /IBVveXZufryAi4bxq52VaQ/.test(m.RESOURCE_CODES[2].source) && /All resources were loaded/.test(m.RESOURCE_CODES[2].source) && m.RESOURCE_KINDS === undefined, JSON.stringify(m.RESOURCE_CODES));
  const U = m.extractRrt([fx("batch-unknown-codes.txt"), fx("batch-shot.txt")]);
  check("tables: a value that is not in a table reads UNKNOWN <code> (issue 77, resource code 9), a known one keeps its meaning, and the list names each once", ((U.items[0].groups[0].issues[0] || {}).meaning) === "UNKNOWN 77" && U.resources[1].meaning === "UNKNOWN 9" && U.resources[0].meaning === "loaded" && JSON.stringify(m.unknownCodes(U)) === JSON.stringify(["UNKNOWN 77 (issue code, field image)", "UNKNOWN 9 (resource code)"]) && m.unknownCodes(X).length === 0, JSON.stringify({ i: U.items[0].groups[0].issues, r: U.resources.map((r) => r.meaning), list: m.unknownCodes(U) }));

  // ---- the capture of those answers: CDP Network, only batchexecute, one session
  { const cdp = fakeCdp({ 1: { body: "ONE", base64Encoded: false }, 3: { body: Buffer.from("THREE-é").toString("base64"), base64Encoded: true } });
    const cap = m.networkCapture(cdp, () => "S1");
    await cap.start();
    const ev = (method, requestId, extra = {}, sessionId = "S1") => cdp.emit({ method, sessionId, params: { requestId, ...extra } });
    const U = "https://search.google.com/_/SearchConsoleUi/data/batchexecute?rpcids=ueowNe";
    ev("Network.responseReceived", "1", { response: { url: U } }); ev("Network.responseReceived", "2", { response: { url: "https://search.google.com/_/SearchConsoleUi/js/app.js" } });
    ev("Network.responseReceived", "3", { response: { url: U + ",C4lTm" } }); ev("Network.responseReceived", "4", { response: { url: U } });
    ev("Network.responseReceived", "5", { response: { url: U } }, "S2");
    for (const id of ["1", "2", "3", "4"]) ev("Network.loadingFinished", id);
    ev("Network.loadingFinished", "5", {}, "S2");
    const got = await cap.take();
    check("net: Network is switched on in the tab's session, and only the batchexecute bodies of that session come back, in the order they finished; a body Chrome cannot give is skipped", cdp.sent.some((c) => c.method === "Network.enable" && c.sid === "S1") && JSON.stringify(got) === JSON.stringify(["ONE", "THREE-é"]) && !cdp.sent.some((c) => c.method === "Network.getResponseBody" && (c.params.requestId === "2" || c.params.requestId === "5")), JSON.stringify({ got, asked: cdp.sent.filter((c) => c.method === "Network.getResponseBody").map((c) => c.params.requestId) }));
    check("net: a base64 body is decoded (as text, not left as base64)", got[1] === "THREE-é", JSON.stringify(got));
    check("net: take hands each body over once; start empties what was kept; stop lets go of the listener", (await cap.take()).length === 0 && (() => { cap.stop(); return cdp.listeners.size === 0; })(), "listeners " + cdp.listeners.size);
  }

  // ---- the step, end to end against the fake page
  const pg = (n) => "https://www.example.com/page-" + n + "/";
  const okScript = (urls) => Object.fromEntries(urls.map((u, i) => [u, { text: i % 2 ? fx("crawled-valid.txt") : fx("crawled-none.txt"), batch: [[fx("batch-crawled.txt")], [shotBody(u)]] }]));
  async function go({ pages = [], script, site = HOME, held = null, cleared = false, args = [] }) {
    const t = mkTmp("crawl"), run = makeRun(t, { site, pages });
    const urls = [site, ...pages.filter((u) => u !== site)];
    const page = fakePage(m, script || okScript(urls), { held, cleared });
    const lines = [], sleeps = []; let opens = 0;
    const drv = { workPort: async () => 9222, open: async (port, url) => { opens++; await page.goto(url); return page; } };
    const r = await g.run([run.pewp, ...args], { drv, out: (l) => lines.push(l), sleep: async (ms) => { sleeps.push(ms); }, rand: () => 0.5 }).catch((e) => ({ crash: String(e.stack || e.message) }));
    const read = (f) => { try { return fs.readFileSync(path.join(run.out, f), "utf8"); } catch { return null; } };
    return { t, run, page, lines, sleeps, opens, r, read, files: tree(run.out), allFiles: tree(t) };
  }
  const slugOf = m.slugOf;

  // R1: home plus up to 4 key pages
  const eight = Array.from({ length: 8 }, (_, i) => pg(i + 1));
  let x = await go({ pages: [HOME, ...eight] });
  const enters = x.page.log.filter((l) => l.enter !== undefined).map((l) => l.enter);
  check("R1: the home page (position.site) first, then up to 4 key pages of the snapshot: 5 tests in all, in that order", x.r.code === 0 && JSON.stringify(enters) === JSON.stringify([HOME, pg(1), pg(2), pg(3), pg(4)]), JSON.stringify({ r: x.r, enters, lines: x.lines.slice(-4) }));
  const j0 = JSON.parse(x.read(slugOf(HOME) + ".json") || "null") || {};
  check("R1: per address a .json, .html, .png, .headers.txt, .console.json, .resources.json and .items.json under <pewp>/google-crawl/, named by the address", ["json", "html", "png", "headers.txt", "console.json", "resources.json", "items.json"].every((e) => x.files.includes(slugOf(HOME) + "." + e)) && x.files.length === 35, JSON.stringify(x.files));
  check("R1: the .json holds the address, the crawl line and time, the items, the verdict and the file names", j0.url === HOME && j0.status === "READ" && j0.crawl && j0.crawl.state === "crawled" && j0.crawl.crawlTime === "Dec 14, 2026, 1:36:22 AM" && j0.items && j0.items.kind === "none" && j0.verdict === "GOOGLEBOT-GETS-REAL-PAGE" && j0.googlebotGetsRealPage === true && j0.files && j0.files.html === slugOf(HOME) + ".html" && j0.files.png === slugOf(HOME) + ".png" && j0.files.headers === slugOf(HOME) + ".headers.txt" && j0.files.console === slugOf(HOME) + ".console.json" && j0.files.resources === slugOf(HOME) + ".resources.json" && j0.files.items === slugOf(HOME) + ".items.json" && j0.http && j0.http.status === 200 && j0.crawl.crawledAtIso === "2026-12-13T23:36:22.000Z" && j0.counts && j0.counts.console === 2 && j0.counts.resources === 3 && j0.counts.itemTypes === 2, JSON.stringify(j0).slice(0, 700));
  const rd = (e) => JSON.parse(x.read(slugOf(HOME) + "." + e) || "null");
  check("R1: the .headers.txt is the raw header block; .console.json, .resources.json and .items.json are what the page's answers held", /^HTTP\/1\.1 200 OK\r\n/.test(x.read(slugOf(HOME) + ".headers.txt") || "") && rd("console.json").length === 2 && rd("resources.json").length === 3 && rd("items.json").length === 2 && rd("items.json")[0].groups[0].issues.length === 2, JSON.stringify([x.read(slugOf(HOME) + ".headers.txt"), rd("console.json"), rd("items.json")]).slice(0, 300));
  check("R1: the .html is the rendered HTML of the page's own answer, byte for byte; the .png is Googlebot's screenshot of THAT test (it came in a later body)", x.read(slugOf(HOME) + ".html") === fx("real-page.html") && x.read(slugOf(HOME) + ".png") === "PNG:" + HOME && x.read(slugOf(pg(1)) + ".png") === "PNG:" + pg(1), String(x.read(slugOf(HOME) + ".html")).slice(0, 80));
  check("R1: the tested-page panel is never opened and the tab is never screenshotted: the answers of the page are the source", !x.page.log.some((l) => l.shot !== undefined) && !x.page.log.some((l) => l.click && l.click[0] === 500), JSON.stringify(x.page.log.filter((l) => l.shot !== undefined || (l.click && l.click[0] === 500)).slice(0, 3)));
  const netLog = x.page.log.filter((l) => l.net || l.enter !== undefined).map((l) => (l.net ? "N:" + l.net : "E"));
  check("reach: the capture of the answers starts before Enter is pressed (the box already holds the address), and is taken only after the crawl line shows", netLog[0] === "N:start" && netLog[1] === "E" && x.page.log.filter((l) => l.net === "take").every((l) => l.after >= 2) && x.page.log.some((l) => l.net === "take"), JSON.stringify(netLog.slice(0, 6)) + JSON.stringify(x.page.log.filter((l) => l.net === "start").slice(0, 1)));
  check("R1: with all five tests read, the screenshot is taken again until it comes: five addresses, five .png files of their own", x.files.filter((f) => /\.png$/.test(f)).length === 5, JSON.stringify(x.files.filter((f) => /\.png$/.test(f))));
  check("R1: the last line counts what was read", /^READ: google-crawl 5 read, 0 blocked/.test(x.lines[x.lines.length - 1] || ""), JSON.stringify(x.lines.slice(-2)));
  rmTmp(x.t);
  x = await go({ pages: [] });
  check("R1: no snapshot: the home page alone is tested", x.r.code === 0 && x.page.log.filter((l) => l.enter !== undefined).length === 1, JSON.stringify({ r: x.r, lines: x.lines }));
  rmTmp(x.t);
  x = await go({ site: "none" });
  check("R1: position.site none: SKIPPED (exit 4), nothing opened", x.r.code === 4 && x.opens === 0 && /^SKIPPED: /.test(x.lines[x.lines.length - 1] || ""), JSON.stringify({ r: x.r, opens: x.opens, lines: x.lines }));
  rmTmp(x.t);
  {
    const t = mkTmp("crawl"), pewp = path.join(t, "site-checks", "example.com", ".pewp"), lines = []; let opens = 0;
    fs.mkdirSync(pewp, { recursive: true });
    const r = await g.run([pewp], { drv: { workPort: async () => 9222, open: async () => { opens++; throw new Error("opened"); } }, out: (l) => lines.push(l), sleep: async () => {} }).catch((e) => ({ crash: String(e.message) }));
    check("R1: no position.json at all (the position step has not run): BLOCKED (exit 3), the last line 'BLOCKED: position.json not found ... | unblocks: ...', nothing opened, nothing written", r.code === 3 && opens === 0 && /^BLOCKED: position\.json not found .* \| unblocks: /.test(lines[lines.length - 1] || "") && tree(pewp).length === 0, JSON.stringify({ r, opens, lines, files: tree(pewp) }));
    rmTmp(t);
  }

  // R2 end to end
  x = await go({ pages: [HOME], script: { [HOME]: { text: fx("crawled-none.txt"), batch: [[fx("batch-challenge.txt")], [fx("batch-shot.txt")]] } } });
  const jc = JSON.parse(x.read(slugOf(HOME) + ".json") || "null") || {};
  check("R2: the step records BLOCKED-BY-CHALLENGE, googlebotGetsRealPage false, and its line says it", jc.verdict === "BLOCKED-BY-CHALLENGE" && jc.googlebotGetsRealPage === false && x.lines.some((l) => /BLOCKED-BY-CHALLENGE/.test(l)), JSON.stringify({ jc: jc.verdict, g: jc.googlebotGetsRealPage, lines: x.lines }));
  rmTmp(x.t);

  x = await go({ pages: [HOME], script: { [HOME]: { text: fx("crawled-none.txt"), batch: [[], [], [], [], []] } } });
  const jn = JSON.parse(x.read(slugOf(HOME) + ".json") || "null") || {};
  check("R2: crawled but the page's answers never came: CRAWLED-HTML-NOT-SAVED, googlebotGetsRealPage null, no .html and no .png written", jn.verdict === "CRAWLED-HTML-NOT-SAVED" && jn.googlebotGetsRealPage === null && !x.files.some((f) => /\.(html|png)$/.test(f)) && !(jn.files && (jn.files.html || jn.files.png)), JSON.stringify({ jn: jn.verdict, g: jn.googlebotGetsRealPage, files: x.files }));
  rmTmp(x.t);

  x = await go({ pages: [HOME, pg(1), pg(2)], script: { [HOME]: { text: fx("crawled-none.txt"), batch: [[fx("batch-crawled.txt")], [shotBody(HOME)]] }, [pg(1)]: { text: fx("crawled-none.txt"), batch: [[fx("batch-changed.txt")], [shotBody(pg(1))]] }, [pg(2)]: { text: fx("crawled-none.txt"), batch: [[fx("batch-crawled.txt")], [shotBody(pg(2))]] } } });
  const jr = JSON.parse(x.read(slugOf(pg(1)) + ".json") || "null") || {};
  check("RPC shape: a changed answer stops the step at once with RRT-RPC-CHANGED <id> (exit 3, the last line names it), the address is BLOCKED with that reason, no .html is saved for it, and the addresses after it are not tested", x.r.code === 3 && /^BLOCKED: RRT-RPC-CHANGED C4lTm \| unblocks: .+/.test(x.lines[x.lines.length - 1] || "") && jr.status === "BLOCKED" && /RRT-RPC-CHANGED C4lTm/.test(jr.reason || "") && !x.files.includes(slugOf(pg(1)) + ".html") && !x.page.log.some((l) => l.enter === pg(2)) && x.files.includes(slugOf(HOME) + ".json"), JSON.stringify({ r: x.r, last: x.lines[x.lines.length - 1], jr: jr.status, enters: x.page.log.filter((l) => l.enter !== undefined).map((l) => l.enter) }));
  rmTmp(x.t);
  x = await go({ pages: [HOME], script: { [HOME]: { text: fx("crawled-none.txt"), batch: [[fx("batch-unknown-codes.txt")], [shotBody(HOME)]] } } });
  const ju = JSON.parse(x.read(slugOf(HOME) + ".json") || "null") || {};
  check("tables: the step prints UNKNOWN <code> for a code that is in no table, and the .json lists it", x.r.code === 0 && x.lines.some((l) => /^UNKNOWN 77 \(issue code, field image\)/.test(l)) && x.lines.some((l) => /^UNKNOWN 9 \(resource code\)/.test(l)) && JSON.stringify(ju.unknown) === JSON.stringify(["UNKNOWN 77 (issue code, field image)", "UNKNOWN 9 (resource code)"]), JSON.stringify({ lines: x.lines, unknown: ju.unknown }));
  rmTmp(x.t);

  // reach: the person's way in
  x = await go({ pages: [HOME, pg(1)] });
  const log = x.page.log, keys = log.filter((l) => l.key);
  const gotos = log.filter((l) => l.goto !== undefined).map((l) => l.goto);
  check("reach: ONE tab for every test (opened once), and the only address it loads is the Rich Results Test page itself", x.opens === 1 && gotos.length >= 2 && gotos.every((u) => u === m.RRT_URL) && /^https:\/\/search\.google\.com\/test\/rich-results$/.test(m.RRT_URL), JSON.stringify({ opens: x.opens, gotos }));
  const firstTyped = [];
  { let cur = ""; for (const l of log) { if (l.key === "keyDown" && l.k !== "Enter") cur += l.text || ""; if (l.enter !== undefined) { firstTyped.push([cur, l.enter]); cur = ""; } } }
  check("reach: the address is typed one key per character (keyDown with its text, then keyUp), no insertText, no value set by script", firstTyped.length === 2 && firstTyped.every(([a, b]) => a === b) && !log.some((l) => l.insert !== undefined) && !log.some((l) => l.eval && /\.value\s*=[^=]/.test(l.eval)) && keys.filter((l) => l.key === "keyDown" && l.k !== "Enter").length === HOME.length + pg(1).length, JSON.stringify({ firstTyped, inserts: log.filter((l) => l.insert !== undefined).length }));
  const enterIdx = log.findIndex((l) => l.enter === HOME), heldIdx = log.map((l, i) => (l.eval === String(m.EXPR_HELD).slice(0, 24) ? i : -1)).filter((i) => i >= 0);
  check("reach: the box is read back (what it holds) before Enter is pressed", heldIdx.length >= 1 && heldIdx[0] < enterIdx, JSON.stringify({ heldIdx, enterIdx }));
  check("reach: one test at a time per tab: each address is typed, run and read (its answers taken) before the next is typed", (() => { const order = log.filter((l) => l.enter !== undefined || (l.net === "take" && l.after >= 2)).map((l) => (l.enter !== undefined ? "E:" + l.enter : "T")); const s = order.join(",").replace(/(T,)+/g, "T,").replace(/(,T)+$/, ",T"); return s === "E:" + HOME + ",T,E:" + pg(1) + ",T"; })(), JSON.stringify(log.filter((l) => l.enter !== undefined || l.net === "take")));
  check("reach: a pause (the gap) sits between two tests", x.sleeps.some((ms) => ms >= 20000 && ms < 120000), JSON.stringify(x.sleeps.filter((ms) => ms > 5000)));
  rmTmp(x.t);
  x = await go({ pages: [HOME], held: "https://www.example.com/typo" });
  check("reach: a box that does not hold the address: Enter is never pressed, the page is NOT-READ and nothing is saved as a result", !x.page.log.some((l) => l.enter !== undefined) && x.r.code === 3 && JSON.parse(x.read(slugOf(HOME) + ".json") || "{}").status === "NOT-READ", JSON.stringify({ r: x.r, enters: x.page.log.filter((l) => l.enter !== undefined).length, files: x.files }));
  rmTmp(x.t);

  // R5: a wall or quota page rests (2, 4, 8 minutes, at most 15), inside the run only, never a 24 h stop
  const REST = [120000, 240000, 480000];
  x = await go({ pages: [HOME, pg(1)], script: { [HOME]: { text: fx("crawled-none.txt"), batch: BATCH, walls: 2 }, [pg(1)]: { text: fx("crawled-valid.txt"), batch: BATCH, walls: 1 } } });
  const rests = x.sleeps.filter((ms) => ms >= 120000);
  check("R5: a quota page rests 2 minutes, then 4 on the second wall of the same run, then the test is read; after a clean read the next wall rests 2 again", x.r.code === 0 && JSON.stringify(rests) === JSON.stringify([120000, 240000, 120000]), JSON.stringify({ rests, r: x.r, lines: x.lines }));
  check("R5: the walled test is typed again after each rest (a fresh test), and the two addresses end READ", x.page.log.filter((l) => l.enter === HOME).length === 3 && JSON.parse(x.read(slugOf(HOME) + ".json")).status === "READ" && JSON.parse(x.read(slugOf(pg(1)) + ".json")).status === "READ", JSON.stringify(x.page.log.filter((l) => l.enter !== undefined).map((l) => l.enter)));
  check("R5: nothing is written but the files of each address: no stop file, no pace file, no 24 h mark", JSON.stringify(x.allFiles.filter((f) => !/google-crawl[\\/][^\\/]+\.(json|html|png|txt)$/.test(f) && !/^site-checks(\\|\/)?(example\.com(\\|\/)?(\.pewp(\\|\/)?(google-crawl|position\.json)?|snapshots)?)?$/.test(f)).filter((f) => !/position\.json$|snapshots/.test(f))) === "[]" && fs.readdirSync(paceDir).length === 0, JSON.stringify({ all: x.allFiles, pace: fs.readdirSync(paceDir) }));
  rmTmp(x.t);
  x = await go({ pages: [HOME, pg(1), pg(2)], script: { [HOME]: { text: fx("crawled-none.txt"), batch: BATCH, walls: 99 }, [pg(1)]: { text: fx("crawled-none.txt"), batch: BATCH }, [pg(2)]: { text: fx("crawled-none.txt"), batch: BATCH } } });
  const big = x.sleeps.filter((ms) => ms >= 120000);
  const jb = JSON.parse(x.read(slugOf(HOME) + ".json") || "null") || {};
  check("R5: a wall that stays after the rests of 2, 4 and 8 minutes is BLOCKED for this address with what unblocks it; no rest is longer than 15 minutes", JSON.stringify(big.slice(0, 3)) === JSON.stringify(REST) && big.every((ms) => ms <= 15 * 60000) && jb.status === "BLOCKED" && /quota/i.test(jb.reason || "") && /\S/.test(jb.unblocks || ""), JSON.stringify({ big, jb }));
  check("R5: the other addresses are not given up on: the run goes on to them after the blocked one", x.r.code === 0 && JSON.parse(x.read(slugOf(pg(1)) + ".json") || "{}").status === "READ" && JSON.parse(x.read(slugOf(pg(2)) + ".json") || "{}").status === "READ", JSON.stringify({ r: x.r, lines: x.lines }));
  rmTmp(x.t);
  x = await go({ pages: [HOME], script: { [HOME]: { text: fx("crawled-none.txt"), batch: BATCH, walls: 99 } } });
  check("R5: when nothing could be read the run is BLOCKED (exit 3) and its last line is 'BLOCKED: <what> | unblocks: <what would>'", x.r.code === 3 && /^BLOCKED: .+ \| unblocks: .+/.test(x.lines[x.lines.length - 1] || ""), JSON.stringify({ r: x.r, last: x.lines[x.lines.length - 1] }));
  rmTmp(x.t);
  x = await go({ pages: [HOME], script: { [HOME]: { text: fx("crawled-none.txt"), batch: BATCH, walls: 1, wallText: "Just a moment...\nChecking your browser before accessing" } } });
  const rc = x.page.log.filter((l) => l.recover).length;
  check("R5: a challenge wall is first given the sanctioned recovery (tick the box, hard refresh, restart the tab); a wall that clears needs no rest", rc === 1 && x.sleeps.filter((ms) => ms >= 120000).length === 1, JSON.stringify({ rc, rests: x.sleeps.filter((ms) => ms >= 120000) }));
  rmTmp(x.t);
  x = await go({ pages: [HOME], cleared: true, script: { [HOME]: { text: fx("crawled-none.txt"), batch: BATCH, walls: 1, wallText: "Just a moment...\nChecking your browser before accessing" } } });
  check("R5: a challenge that the recovery clears is read again at once, with no rest", x.r.code === 0 && x.sleeps.filter((ms) => ms >= 120000).length === 0 && JSON.parse(x.read(slugOf(HOME) + ".json")).status === "READ", JSON.stringify({ r: x.r, rests: x.sleeps.filter((ms) => ms >= 120000) }));
  rmTmp(x.t);
  rmTmp(paceDir);

  // the manifest: the step is in the audit
  const man = JSON.parse(fs.readFileSync(path.join(dir, "..", "pipeline.json"), "utf8"));
  const step = man.steps.find((s) => s.id === "google-crawl");
  check("R1: pipeline.json has the step google-crawl: script, a work-browser step, after the snapshot, evidence in <pewp>/google-crawl/", !!step && step.script === "scripts/google-crawl.mjs" && step.needsBrowser === "work" && (step.dependsOn || []).includes("snapshot") && (step.evidence || []).some((e) => /\{pewp\}\/google-crawl\//.test(e)) && (step.skipWhen || []).includes("site-none"), JSON.stringify(step || null).slice(0, 400));
  return results;
}

const LC = "lib-google-crawl.mjs", GC = "google-crawl.mjs";
const MUTANTS = [
  { name: "m1 Enter is pressed without checking the box", patches: [{ file: LC, from: "if (!matched) return { held, matched, text: await page.eval(EXPR_TEXT), html: \"\", shot: null, wall: null };", to: "" }], expect: [/^reach: a box that does not hold/] },
  { name: "m2 the address is inserted as a block, not typed", patches: [{ file: LC, from: "for (const ch of url) { await typeKey(page, ch); await sleep(keyDelay(rand)); }", to: "await page.send(\"Input.insertText\", { text: url }); await sleep(keyDelay(rand));" }], expect: [/^reach: the address is typed one key/] },
  { name: "m3 a challenge page is read as real", patches: [{ file: LC, from: "if (CHALLENGE_RE.test(title) || CHALLENGE_RE.test(text.slice(0, 400)) || (/challenge-platform/i.test(h) && text.length < 200)) return \"challenge\";", to: "" }], expect: [/^R2: the 'Just a moment'/, /^R2: crawled, but the saved HTML is the challenge/] },
  { name: "m4 no HTML still says the real page", patches: [{ file: LC, from: "const page = classifyHtml(html);", to: "const page = html ? classifyHtml(html) : \"real\";" }], expect: [/^R2: crawled but no HTML was saved/] },
  { name: "m5 a failed crawl is read as crawled", patches: [{ file: LC, from: "if (FAILED_RE.test(text)) return { state: \"failed\", line, crawlTime };", to: "" }], expect: [/^R1: a crawl failure is read/] },
  { name: "m6 the valid-item count is dropped", patches: [{ file: LC, from: "valid: Number(v[1]),", to: "valid: 0," }], expect: [/^R1: '3 valid items detected'/] },
  { name: "m7 a sixth page is tested", patches: [{ file: GC, from: "export const MAX_PAGES = 5;", to: "export const MAX_PAGES = 6;" }], expect: [/^R1: the home page \(position\.site\) first/] },
  { name: "m8 the rest is a flat 2 minutes", patches: [{ file: GC, from: "const minutes = rest.hold(EXIT);", to: "const minutes = (rest.hold(EXIT), 2);" }], expect: [/^R5: a quota page rests 2 minutes, then 4/, /^R5: a wall that stays after/] },
  { name: "m9 a wall ends the whole run with a stop file", patches: [{ file: GC, from: "// MUTANT-ANCHOR wall-stop", to: "fs.writeFileSync(path.join(outDir, \"..\", \"stop-24h.json\"), \"{}\");" }], expect: [/^R5: nothing is written but the files of each address/] },
  { name: "m10 no pause between two tests", patches: [{ file: GC, from: "if (i > 0) await sleep(GAP_MS);", to: "" }], expect: [/^reach: a pause \(the gap\)/] },
  { name: "m11 a challenge wall skips the recovery", patches: [{ file: GC, from: "if (wall === \"challenge\") { const rc = await page.recover();", to: "if (false) { const rc = await page.recover();" }], expect: [/^R5: a challenge wall is first given the sanctioned recovery/] },
  { name: "m12 a blocked address stops the other addresses", patches: [{ file: GC, from: "// MUTANT-ANCHOR keep-going", to: "break;" }], expect: [/^R5: the other addresses are not given up on/] },
  { name: "n1 every response is kept, not only batchexecute", patches: [{ file: LC, from: "if (r && /batchexecute/.test(String(r.url || \"\"))) ids.add(p.requestId);", to: "if (r) ids.add(p.requestId);" }], expect: [/^net: Network is switched on/] },
  { name: "n2 a base64 body is left as base64", patches: [{ file: LC, from: "r.base64Encoded ? Buffer.from(r.body, \"base64\").toString(\"utf8\") : r.body", to: "r.body" }], expect: [/^net: a base64 body is decoded/] },
  { name: "n3 another tab's responses are kept", patches: [{ file: LC, from: "if (!m || m.sessionId !== sid()) return;", to: "if (!m) return;" }], expect: [/^net: Network is switched on/] },
  { name: "n4 the issues are not read", patches: [{ file: LC, from: "if (Array.isArray(e[0]) && Array.isArray(e[0][6])) issues.push(", to: "if (false) issues.push(" }], expect: [/^R1: the issues of an item/] },
  { name: "n5 an earlier answer wins over a later one", patches: [{ file: LC, from: "by.set(a.rpc, a.data);", to: "if (!by.has(a.rpc)) by.set(a.rpc, a.data);" }], expect: [/^R1: a later answer of the same kind/] },
  { name: "n6 the capture is not started before Enter", patches: [{ file: LC, from: "await page.network.start();", to: "" }], expect: [/^reach: the capture of the answers starts before Enter/] },
  { name: "n7 the screenshot is not waited for", patches: [{ file: LC, from: "if (rrt.html && rrt.screenshot) break;", to: "break;" }], expect: [/^R1: the \.html is the rendered HTML/] },
  { name: "n8 the HTTP status is dropped", patches: [{ file: LC, from: "status: typeof hdr[1] === \"number\" ? hdr[1] : null,", to: "status: null," }], expect: [/^R1: the HTTP answer Googlebot got/] },
  { name: "n9 the depth of a field is dropped", patches: [{ file: LC, from: "depth: Number(e[2]) || 0,", to: "depth: 0," }], expect: [/^R1: the detected items/] },
  { name: "p1 a missing answer is not noticed", patches: [{ file: LC, from: "if (!by.has(id)) throw new RrtRpcChanged(id, \"missing\");", to: "" }], expect: [/^RPC shape: an answer that is missing/] },
  { name: "p2 a changed shape is not noticed", patches: [{ file: LC, from: "if (!SHAPES[key](by.get(id))) throw new RrtRpcChanged(id, \"shape\");", to: "" }], expect: [/^RPC shape: an answer whose shape changed/, /^RPC shape: the fixture of a changed C4lTm/] },
  { name: "p3 a missing items answer is never required", patches: [{ file: LC, from: "if (key === \"items\" && !itemsExpected && !by.has(id)) continue;", to: "if (key === \"items\" && !by.has(id)) continue;" }], expect: [/^RPC shape: a missing items answer/] },
  { name: "p4 an unknown code reads as nothing", patches: [{ file: LC, from: "export const unknownOf = (code) => \"UNKNOWN \" + code;", to: "export const unknownOf = (code) => \"\";" }], expect: [/^tables: a value that is not in a table reads UNKNOWN/] },
  { name: "p5 the step goes on after a changed answer", patches: [{ file: GC, from: "if (changed) return finish(", to: "if (false) return finish(" }], expect: [/^RPC shape: a changed answer stops the step/] },
  { name: "p6 an id is written inline, not through the table", patches: [{ file: LC, from: "by.get(RPC_IDS.html)", to: "by.get(\"ueowNe\")" }], expect: [/^RPC_IDS: every read goes through the table/] },
  { name: "p7 issue 8 is given the wrong meaning", patches: [{ file: LC, from: "8: { meaning: \"missing field priceRange (optional)\"", to: "8: { meaning: \"missing field image (optional)\"" }], expect: [/^tables: ISSUE_CODES holds only/, /^R1: the issues of an item/] },
  { name: "p9 an unknown code is not printed by the step", patches: [{ file: GC, from: "for (const u of unk) say(u);", to: "" }], expect: [/^tables: the step prints UNKNOWN/] },
  { name: "p8 the live read is not strict", patches: [{ file: LC, from: "extractRrt(bodies, { strict: true,", to: "extractRrt(bodies, { strict: false," }], expect: [/^RPC shape: a changed answer stops the step/] },
  { name: "n10 the screenshot is not saved", patches: [{ file: GC, from: "if (x && x.screenshot) put(\"png\"", to: "if (false) put(\"png\"" }], expect: [/^R1: per address a \.json/, /^R1: the \.html is the rendered HTML/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-google-crawl.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "GOOGLE CRAWL", scenarios, MUTANTS, scriptsDir, argv: A }));
}
