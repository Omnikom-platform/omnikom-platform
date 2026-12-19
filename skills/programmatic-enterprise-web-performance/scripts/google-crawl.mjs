// google-crawl.mjs -- the audit step google-crawl (GOOGLE-CRAWL-CHECK, 2026-12-14): does Googlebot get the real page? It runs Google's Rich Results Test (the real Googlebot smartphone, from Google's own
// addresses) on the client's home page and up to 4 key pages, one test at a time in ONE tab of the work browser, and saves for each address the crawl line, the crawl time, the rendered HTML, a
// screenshot and the rich-result items. The Rich Results Test has no public API: the page is driven like a person (lib-google-crawl.mjs: the address typed one key per character, the box read back
// before Enter). A crawl that succeeded but whose saved HTML is a bot-check page ("Just a moment") is BLOCKED-BY-CHALLENGE, never "the real page".
// Usage: node google-crawl.mjs <pewp dir> [--urls a,b,c] [--port N]
//   <pewp dir>  the run's .pewp folder: position.json gives the home page (position.site), the newest complete snapshot (../snapshots) the key pages
//   --urls      test these addresses instead (at most 5)
//   --port      the work browser's debugging port (default: the one work-browser.mjs recorded)
// Output: <pewp>/google-crawl/<slug>.json (+ .html + .png) per address; last line "READ: google-crawl <r> read, <b> blocked, <n> not read" (then "BLOCKED: <what> | unblocks: <what would>" when nothing was read).
// A wall (a robot check, or the test's own quota page): a robot check is recovered the sanctioned way first (tick the box, hard refresh, restart the tab); a wall that stays rests the exit inside this run
// only, 2, then 4, then 8 minutes (at most 15; lib-pace.mjs makeExitRest, in memory), then the address is BLOCKED for this run. Never a 24 h stop, nothing is written for a later run (owner 2026-12-11).
// Exit: 0 at least one address read, 3 BLOCKED (also: no position.json yet, the position step has not run), 4 SKIPPED (the position says no site), 2 usage. No key is needed; none is read.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { makeExitRest } from "./lib-pace.mjs";
import { readPositionFiles, PositionError } from "./lib-position.mjs";
import { latestComplete } from "./live-target.mjs";
import { RRT_URL, readRrt, judge, slugOf, networkCapture, RrtRpcChanged, unknownCodes } from "./lib-google-crawl.mjs";

const USAGE = "usage: node google-crawl.mjs <pewp dir> [--urls a,b,c] [--port N]";
export const MAX_PAGES = 5;          // the home page and up to 4 key pages
export const GAP_MS = 30000;         // between two tests
const MAX_HOLDS = 3;                 // rests of 2, 4 and 8 minutes; a wall after the third is BLOCKED for this address
const MAX_CLEARS = 3;                // recoveries that cleared a robot check, per address
const EXIT = "rich-results-test";
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UNBLOCK_WALL = "the Rich Results Test answers again (its quota page or robot check lifts): run the step again later";
const UNBLOCK_RPC = "read the new shape of that answer from a live Rich Results Test result, then update RPC_IDS and its shape check in lib-google-crawl.mjs and the fixture batch-crawled.txt";

// the real browser: the work browser's own tab, opened plainly (no permission, no location), and the sanctioned wall recovery of read-bing.mjs
export const drv = {
  workPort: async () => (await import("./work-browser.mjs")).workPort(),
  open: async (port, url) => {
    const { connect, openPlain, evalIn, closePage } = await import("./vantage.mjs");
    const { recoverWall } = await import("./lib-wall-io.mjs");
    const cdp = await connect(port);
    let tab = await openPlain(cdp, url);
    const network = networkCapture(cdp, () => tab.sessionId);
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    return {
      network,
      send: (method, params) => cdp.send(method, params, tab.sessionId, 20000),
      eval: (expr) => evalIn(cdp, tab.sessionId, expr),
      goto: async (u) => {
        let timer = null, l = null;
        const loaded = new Promise((res) => { l = (m) => { if (m.sessionId === tab.sessionId && m.method === "Page.loadEventFired") res(true); }; cdp.listeners.add(l); timer = setTimeout(() => res(false), 30000); });
        try { await cdp.send("Page.navigate", { url: u }, tab.sessionId); await loaded; } finally { cdp.listeners.delete(l); clearTimeout(timer); }
      },
      recover: async () => {
        const outcome = await recoverWall({
          readText: async () => { try { return await evalIn(cdp, tab.sessionId, "document.body ? document.body.innerText.slice(0,2000) : document.title"); } catch { return ""; } },
          evalJS: (expr) => evalIn(cdp, tab.sessionId, expr),
          reload: async () => { await cdp.send("Page.reload", { ignoreCache: true }, tab.sessionId, 20000); await nap(2500); },
          clickXY: async (x, y) => { await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, tab.sessionId, 10000); await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, tab.sessionId, 10000); },
          status: async () => { try { return Number(await evalIn(cdp, tab.sessionId, "(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0")) || null; } catch { return null; } },
          restart: async () => { await closePage(cdp, tab.targetId); tab = await openPlain(cdp, url); },
          sleep: () => nap(1500),
        }).catch(() => ({ cleared: false }));
        return outcome;
      },
      close: async () => { network.stop(); await closePage(cdp, tab.targetId); cdp.close(); },
    };
  },
};

const norm = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + x.search).toLowerCase(); } catch { return String(u); } };

// the home page first, then the key pages of the newest complete snapshot, at most MAX_PAGES in all
export function addressesOf(home, snapshotPages) {
  const out = [], seen = new Set();
  for (const u of [home, ...snapshotPages]) { const k = norm(u); if (!u || seen.has(k)) continue; seen.add(k); out.push(u); if (out.length >= MAX_PAGES) break; }
  return out;
}

// the addresses of a run: { urls } from position.site and the newest complete snapshot, or { skip: why } when the position has no site (PositionError for a position file that cannot be read)
export function siteAddresses(pewp) {
  const position = readPositionFiles(pewp).position;
  const site = position && typeof position.site === "string" ? position.site.trim() : "";
  if (!site || /^(none|not decided yet)$/i.test(site)) return { skip: "the position has no site (position.site), so there is no page for Googlebot to get" };
  const home = /^https?:\/\//i.test(site) ? site : "https://" + site;
  let snap = null; try { snap = latestComplete(path.join(pewp, "..", "snapshots")); } catch { snap = null; }
  return { urls: addressesOf(new URL(home).href, snap ? snap.site.pages.filter((p) => p && p.status === 200 && p.url).map((p) => p.url) : []) };
}

export async function run(argv, opts = {}) {
  const say = (line, isErr = false) => (opts.out ? opts.out(line) : (isErr ? console.error : console.log)(line));
  const bye = (code, line) => { say(line, code === 2); return { code }; };
  const sleep = opts.sleep || realSleep, d = opts.drv || drv;
  const pos = [], opt = new Map();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) { pos.push(argv[i]); continue; }
    if (!["urls", "port"].includes(argv[i].slice(2))) return bye(2, "unknown option " + argv[i] + "\n" + USAGE);
    if (i + 1 >= argv.length) return bye(2, argv[i] + " needs a value\n" + USAGE);
    opt.set(argv[i].slice(2), argv[++i]);
  }
  if (pos.length !== 1) return bye(2, "the run's .pewp folder is needed\n" + USAGE);
  const pewp = path.resolve(pos[0]), outDir = path.join(pewp, "google-crawl");
  let port = opt.has("port") ? Number(opt.get("port")) : null;
  if (opt.has("port") && !Number.isInteger(port)) return bye(2, "--port is a whole number\n" + USAGE);

  let urls;
  if (opt.has("urls")) {
    urls = addressesOf("", opt.get("urls").split(",").map((s) => s.trim()).filter(Boolean));
    if (!urls.length || urls.some((u) => !/^https?:\/\//i.test(u))) return bye(2, "--urls takes full addresses, comma apart\n" + USAGE);
  } else {
    // no position.json at all is a missing input (the position step has not run), not "no site": BLOCKED like confirm-profile, never SKIPPED
    if (!fs.existsSync(path.join(pewp, "position.json"))) return bye(3, "BLOCKED: position.json not found in " + pewp + " | unblocks: answer the position questions first (position.mjs writes position.json)");
    let sa; try { sa = siteAddresses(pewp); } catch (e) { if (e instanceof PositionError) return bye(2, e.message); throw e; }
    if (sa.skip) return bye(4, "SKIPPED: " + sa.skip);
    urls = sa.urls;
  }

  const write = (url, row, rr) => {
    fs.mkdirSync(outDir, { recursive: true });
    const slug = slugOf(url), files = {}, x = rr && rr.rrt, put = (key, name, data) => { fs.writeFileSync(path.join(outDir, name), data); files[key] = name; };
    if (x && x.html) put("html", slug + ".html", x.html);
    if (x && x.screenshot) put("png", slug + ".png", Buffer.from(x.screenshot, "base64"));
    if (x && x.http && x.http.headers) put("headers", slug + ".headers.txt", x.http.headers);
    if (x && x.console.length) put("console", slug + ".console.json", JSON.stringify(x.console, null, 1) + "\n");
    if (x && x.resources.length) put("resources", slug + ".resources.json", JSON.stringify(x.resources, null, 1) + "\n");
    if (x && x.items.length) put("items", slug + ".items.json", JSON.stringify(x.items, null, 1) + "\n");
    const extra = x ? { http: x.http ? { status: x.http.status, statusText: x.http.statusText, contentType: x.http.contentType } : null, counts: { console: x.console.length, resources: x.resources.length, itemTypes: x.items.length } } : {};
    const doc = { url, slug, source: RRT_URL, readAt: new Date().toISOString(), ...row, ...extra, files };
    if (x && x.crawledAtIso && doc.crawl) doc.crawl = { ...doc.crawl, crawledAtIso: x.crawledAtIso };
    fs.writeFileSync(path.join(outDir, slug + ".json"), JSON.stringify(doc, null, 1) + "\n");
  };

  const rows = [];
  const finish = (blockedLine = null, force = false) => {
    const read = rows.filter((r) => r === "READ").length, blocked = rows.filter((r) => r === "BLOCKED").length, notRead = rows.filter((r) => r === "NOT-READ").length;
    say("READ: google-crawl " + read + " read, " + blocked + " blocked, " + notRead + " not read");
    if (read > 0 && !force) return { code: 0 };
    say(blockedLine || "BLOCKED: no address could be tested (" + (blocked ? "a wall that stayed" : "the page was not read") + ") | unblocks: " + UNBLOCK_WALL);
    return { code: 3 };
  };

  if (!port) { try { port = Number(await d.workPort()) || null; } catch { port = null; } }
  if (!port) {
    for (const u of urls) { rows.push("BLOCKED"); write(u, { status: "BLOCKED", reason: "the work browser is not open", unblocks: "node work-browser.mjs open" }); }
    return finish("BLOCKED: the work browser is not open | unblocks: node work-browser.mjs open");
  }

  const rest = makeExitRest();   // in memory only: ends with this run
  let page = null;
  try {
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      if (i > 0) await sleep(GAP_MS);
      let holds = 0, clears = 0, rr = null, blocked = null, changed = null;
      for (;;) {
        try {
          if (!page) page = await d.open(port, RRT_URL); else await page.goto(RRT_URL);
          rr = await readRrt(page, url, { sleep, rand: opts.rand || Math.random });
        } catch (e) {
          rr = null;
          if (e instanceof RrtRpcChanged) { changed = e; blocked = { reason: e.message + ": the page's answer " + e.rpc + (e.why === "missing" ? " did not come" : " has a new shape") + ", so nothing of this test is read", unblocks: UNBLOCK_RPC }; break; }
          blocked = { reason: "the page could not be driven: " + e.message, unblocks: "node work-browser.mjs open (the work browser answers)" }; break; }
        const wall = rr.wall;
        if (!wall) { rest.clean(EXIT); break; }
        if (wall === "challenge") { const rc = await page.recover(); if (rc && rc.cleared) { if (++clears <= MAX_CLEARS) continue; } }
        if (holds >= MAX_HOLDS) { blocked = { reason: "the Rich Results Test showed its " + (wall === "quota" ? "quota page" : "robot check") + " and it stayed after rests of 2, 4 and 8 minutes", unblocks: UNBLOCK_WALL }; break; }
        const minutes = rest.hold(EXIT);
        holds++;
        say("rest " + minutes + " min: " + url + " (the Rich Results Test showed its " + (wall === "quota" ? "quota page" : "robot check") + ")");
        // MUTANT-ANCHOR wall-stop
        await sleep(minutes * 60000);
      }
      if (blocked) {
        rows.push("BLOCKED");
        write(url, { status: "BLOCKED", ...blocked }, null);
        say("BLOCKED " + url + ": " + blocked.reason);
        if (changed) return finish("BLOCKED: " + changed.message + " | unblocks: " + UNBLOCK_RPC, true);
        // MUTANT-ANCHOR keep-going
        continue;
      }
      if (!rr.matched || rr.noResult || rr.noBox) {
        const reason = rr.noBox ? "the Rich Results Test page showed no box to type the address into" : rr.noResult ? "no crawl line appeared in the time allowed" : "the box held " + JSON.stringify(String(rr.held)) + ", not the address: Enter was not pressed";
        rows.push("NOT-READ");
        write(url, { status: "NOT-READ", reason, unblocks: "run the step again; if the page changed, its box and result selectors (lib-google-crawl.mjs) need a new look" }, null);
        say("NOT-READ " + url + ": " + reason);
        continue;
      }
      const j = judge({ text: rr.text, html: rr.html });
      const read = j.verdict !== "NOT-READ";
      rows.push(read ? "READ" : "NOT-READ");
      const unk = unknownCodes(rr.rrt);
      write(url, { status: read ? "READ" : "NOT-READ", verdict: j.verdict, googlebotGetsRealPage: j.googlebotGetsRealPage, crawl: j.crawl, items: j.items, htmlClass: j.htmlClass, unknown: unk }, rr);
      say((read ? "read " : "NOT-READ ") + url + ": " + j.verdict + (j.crawl.crawlTime ? " (crawled " + j.crawl.crawlTime + ")" : "") + ", items " + j.items.kind + (j.items.kind === "valid" ? " " + j.items.valid : ""));
      for (const u of unk) say(u);
    }
  } finally {
    if (page) { try { await page.close(); } catch { /* the tab is gone */ } }
  }
  return finish();
}

if (isMain(import.meta.url)) {
  let r;
  try { r = await run(process.argv.slice(2)); } catch (e) { console.error(e.stack || e); r = { code: 1 }; }
  process.exit(r.code);
}
