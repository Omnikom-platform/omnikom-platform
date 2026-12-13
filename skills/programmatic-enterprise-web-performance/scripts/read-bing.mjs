// The Bing result pages, read by a script in the work browser (owner, 2026-11-22: the work browser's scripts do the clicks for the assistants, Bing, Maps and the site reads).
// Bing is not a host of the other search company: it is the first results page we may read by script, politely, at one fixed pace, and a robot check is recovered in place, never a hard stop.
// Usage: node read-bing.mjs <url or profile:slug> [--cwd DIR] [--port N] [--pages-file F]
// It reads the phrase sheet of the run (phrases.tsv, only after "sheet ok"; BLOCKED or WAIT before it), takes the bing lines in sheet order (BROWSE-LIKE-A-PERSON: normal phrases, never a built link), leaves out each one whose capture file already exists and is not older than 30 days,
// (each DISTINCT query once, whatever device the request asks for: it is read in the work browser's own desktop window, nothing emulated, and the capture says device "desktop" and, when desktop was
// not asked for, "asked for <devices>; read in a desktop window" in its notes; the importer flags a device other than the wanted one, it never rejects it), and for the others, ONE after another in ONE tab of the work browser: opens the start page once, reaches Bing by its name (lib-reach-engine.mjs), types the phrase in Bing's own box one key event per character, waits afterLoadSeconds, makes the
// robot-check look, reads the page by its description, writes the capture, and waits out the gap before the next load. On a robot check, a 429/403 or a wall it runs the sanctioned recovery
// (tick the checkbox, hard-refresh, restart the tab) and re-reads once; otherwise it opens no second tab, scrolls nothing, and never retries a clean page.
// THE PACE AND THE PAGE DESCRIPTION are one file, read-pages.json: { "pace": { tabsAtOnce 1, afterLoadSeconds 3..60, gapSeconds 45..600 (never under the 45 s of vantage.mjs), maxPagesPerRun 1..60 },
//   "bing": { "selectors": { result, link, title, related } } } (set 2026-11-22 from real Bing pages). A description is { result, link, title, related?, ask?, footerPlace? } (CSS selectors; the object may stand under "selectors" or
//   directly under "bing"). NOT SET = blocked, nothing opened. The pace block is checked before any page is loaded (exit 2, the key named). Every wait goes through pause of lib-ask-pace.mjs
//   (its io.sleep is the one thing a test replaces). Nothing is random, and no flag and no setting outside that file changes a wait.
// A ROBOT CHECK, A 429/403 OR A WALL IS RECOVERED, NEVER STOPPED (owner 2026-12-02): a robot or human check, an HTTP 429 or 403, or a sign-in or consent wall that hides the results is recovered the
//   sanctioned way through drv.recover (lib-wall-io.mjs): the checkbox is ticked, else the page is hard-refreshed, and if that does not clear it the tab is restarted, then the page is re-read once. If the
//   wall still stands it is a true IP-reputation wall: that query is BLOCKED for this run (no capture) and the run ends, but NOTHING writes a 24 h stop (an exit rests only inside a run: 2, 4, 8 minutes, at most 15, owner 2026-12-11); the next run
//   starts fresh. A page whose description matches no result block is not written as an empty capture ("not read"); two of those in a row end the run (the description is stale; no block).
// The tab is opened plainly (openPlain of vantage.mjs): no permission is granted and no location is set. Bing is read from wherever the work browser's exit is, so a reading is a national baseline
// unless the page itself names the place (the capture's location.footer says what the page said).
// What is NOT done here, ever: a changed or invented browser identity, a stealth patch, a faked pointer, a fresh profile, a changed exit, no location override and no permission grant. They disguise a script and are not ours.
// The capture is the one research-serp-import.mjs reads (captures/serp/<id>.bing.json). One record per run: captures/serp/bing-read.json { step, at, read, already, left, blocked } (an exit 3 adds
// status "blocked" (the blocked object keeps the wall reason, or is null for a stale description), so a resume does not take a run that read nothing as done). Last line: READ: bing <r> read, <a> already there, <l> left (, blocked: <reason>).
// Exit 0 = at least one capture read or already there. 3 = BLOCKED (nothing could be read, a wall that did not clear, no work browser, no description). 2 = usage or a bad pace block.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connect, openPlain, evalIn, closePage, looksLikeRobotCheck, aiWallReason, GAP_MS, reachInTab } from "./vantage.mjs";
import { START_PAGE, typeQuery } from "./lib-reach-engine.mjs";
import { sheetPhrases } from "./lib-phrase-sheet.mjs";
import { recoverWall } from "./lib-wall-io.mjs";
import { context, slug } from "./research-lib.mjs";
import { io, pause, PaceError } from "./lib-ask-pace.mjs";
import { isMain } from "./lib-main.mjs";
import { siteResultsVerdict } from "./lib-lanes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const USAGE = "usage: node read-bing.mjs <url or profile:slug> [--cwd DIR] [--port N] [--pages-file F]";
const FLAGS = new Set(["cwd", "port", "pages-file"]);   // no other flag: none of them changes the pace
const FRESH_DAYS = 30;
const CAP_WHY = "over this run's cap";
const NOT_MATCHED = "not read: the page description matched nothing";
const ROBOT_WORDS = /just a moment|verifying you are human|verify you are (?:a )?human|checking your browser|attention required/i;
const CONSENT = /before you continue|accept (?:all )?cookies|we use cookies|cookie (?:consent|preferences)|consent to (?:the use of )?cookies/i;

// ---------------------------------------------------------------- the pace block
const MIN_GAP_SECONDS = GAP_MS / 1000;
const RANGES = { tabsAtOnce: [1, 1], afterLoadSeconds: [3, 60], gapSeconds: [MIN_GAP_SECONDS, 600], maxPagesPerRun: [1, 60] };
export const PACE_KEYS = Object.keys(RANGES);
export function checkReadPace(block) {
  if (!block || typeof block !== "object" || Array.isArray(block)) throw new PaceError("pace", "read-pages.json has no \"pace\" block (an object with the keys " + PACE_KEYS.join(", ") + ")");
  for (const k of Object.keys(block)) if (!Object.hasOwn(RANGES, k)) throw new PaceError(k, "the pace block has a key that is not known: " + k + " (known: " + PACE_KEYS.join(", ") + ")");
  for (const k of PACE_KEYS) {
    const v = block[k], [lo, hi] = RANGES[k];
    if (v === undefined) throw new PaceError(k, "the pace block has no " + k);
    if (typeof v !== "number" || !Number.isInteger(v)) throw new PaceError(k, "pace " + k + " is a whole number, not " + JSON.stringify(v));
    if (k === "tabsAtOnce") { if (v !== 1) throw new PaceError(k, "pace tabsAtOnce must be exactly 1, not " + v); continue; }
    if (v < lo || v > hi) throw new PaceError(k, "pace " + k + " is from " + lo + " to " + hi + ", not " + v);
  }
  return Object.freeze({ ...block });
}

// ---------------------------------------------------------------- the pure parts
export const idOf = (item) => slug(item.id || item.query);

// items: the request file's items; have(id): null (no capture file) or its age in days; cap: maxPagesPerRun
// -> { toRead: [{ id, item, query, devices }], already: [id], left: [{ id, why }] }
// Each DISTINCT bing query is read ONCE (file order of its first appearance) in the work browser's own desktop window, whatever device or devices the requests for it ask for;
// devices is what was asked (in order of appearance), so that the capture can say so. The cap counts distinct queries.
export function selectItems(items, { have, cap }) {
  const toRead = [], already = [], left = [], groups = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it || String(it.engine || "").toLowerCase() !== "bing") continue;
    const query = String(it.query || "").trim();
    if (!query) { left.push({ id: "(no query)", why: "the request has no query" }); continue; }
    const id = idOf(it), device = String(it.device || "desktop").toLowerCase(), key = id;   // one slot per query, whatever the device
    let g = groups.get(key);
    if (!g) { g = { id, item: it, query, devices: [] }; groups.set(key, g); }
    if (!g.devices.includes(device)) g.devices.push(device);
  }
  for (const g of groups.values()) {
    const age = have(g.id);
    if (age !== null && age <= FRESH_DAYS) { already.push(g.id); continue; }
    if (toRead.length >= cap) { left.push({ id: g.id, why: CAP_WHY }); continue; }
    toRead.push(g);
  }
  return { toRead, already, left };
}

const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
const uniq = (xs) => [...new Set((Array.isArray(xs) ? xs : []).map(clean).filter(Boolean))];
// page: { blocks: [{ url, title }], related, asks, footer } as the page gave it; devices: what the requests asked for (default: the item's own) -> { capture, dropped: { noLink, nonHttp }, matched }
// (matched = result blocks that gave a usable address). The capture always says device "desktop": it was read in the work browser's own desktop window, nothing emulated.
export function buildCapture({ item, page, now = new Date(), devices = [item.device || "desktop"] }) {
  const organic = []; let noLink = 0, nonHttp = 0;
  for (const b of page.blocks || []) {
    const u = clean(b && b.url);
    if (!u) { noLink++; continue; }
    if (!/^https?:\/\//i.test(u)) { nonHttp++; continue; }
    organic.push({ position: organic.length + 1, url: u, title: clean(b.title) });
  }
  const out = [];
  if (noLink) out.push(noLink + " block" + (noLink === 1 ? "" : "s") + " with no link");
  if (nonHttp) out.push(nonHttp + " address" + (nonHttp === 1 ? "" : "es") + " not http or https");
  const capture = {
    query: clean(item.query), engine: "bing", capturedAt: now.toISOString(), browser: "work browser", device: "desktop", language: item.language == null ? null : item.language,
    location: { requested: item.location == null ? null : item.location, footer: clean(page.footer), method: "work browser's own exit" },
    organic, localPack: [], paa: uniq(page.asks), aiOverview: { present: false }, relatedSearches: uniq(page.related), robotCheck: false,
    notes: "read by script in the work browser" + (out.length ? "; left out: " + out.join(", ") : "") + (devices.includes("desktop") ? "" : ". asked for " + devices.join(", ") + "; read in a desktop window"),
  };
  return { capture, dropped: { noLink, nonHttp }, matched: organic.length };
}

// the decision after a load: { status, check, wall, matched } -> { act: "read" } | { act: "wall", reason } | { act: "notread", why }
// content: { query, urls } (AUDIT-MINUTES decision 2: a page passes on CONTENT, never on HTTP 200): a site:<host> query whose results are on other sites (Bing answered site:amritre.com with ten github.com results) is BLOCKED, not read
export function decide({ status, check, wall, matched, content = null }) {
  if (status === 429 || status === 403) return { act: "wall", reason: "bing answered HTTP " + status };
  if (check) return { act: "wall", reason: "a robot or human check showed on the results page" };
  if (wall) return { act: "wall", reason: wall + " hides the results" };
  if (!(matched > 0)) return { act: "notread", why: NOT_MATCHED };
  const site = content && /^\s*site:(\S+)/i.exec(String(content.query));
  const v = site ? siteResultsVerdict(site[1], content.urls) : null;
  if (v && v.verdict === "blocked") return { act: "notread", why: "BLOCKED content: " + v.reason };
  return { act: "read" };
}

export const makeRecord = ({ at, read, already, left, blocked }) => ({ step: "capture-bing", at, read, already, left, blocked });
export const lastLine = (rec) => "READ: bing " + rec.read.length + " read, " + rec.already.length + " already there, " + rec.left.length + " left" + (rec.blocked ? ", blocked: " + rec.blocked.reason : "");
// exit 0 when at least one capture is read or already there, else 3 (and the line for it)
export function endOf(rec, blockedLine = null) {
  const line = lastLine(rec);
  if (rec.read.length + rec.already.length > 0) return { code: 0, lines: [line] };
  const why = rec.left.length ? [...new Set(rec.left.map((l) => l.why))].join("; ") : "no bing phrase in the phrase sheet";
  return { code: 3, lines: [line, blockedLine || "BLOCKED: no bing page could be read (" + (rec.blocked ? rec.blocked.reason : why) + ")"] };
}

// what a wall is, outside a robot check: a sign-in wall or a consent wall (the page text is tested here and thrown away)
function wallOf(href, text) {
  const w = aiWallReason(href, text, 0);
  if (w === "redirected to a sign-in page" || w === "sign-in wall") return w;
  return CONSENT.test(text) ? "consent wall" : null;
}
function isCheck(href, title, text) {
  const w = aiWallReason(href, text, 0);
  return looksLikeRobotCheck(href, text) || w === "bot wall or CAPTCHA" || w === "robot check" || ROBOT_WORDS.test(title) || ROBOT_WORDS.test(text);
}

// ---------------------------------------------------------------- the browser: every function the driver asks of it is here, so that a test can replace them
function readInPage(d) {
  const txt = (e) => (e ? (e.textContent || "").replace(/\s+/g, " ").trim() : "");
  const all = (sel) => (sel ? Array.from(document.querySelectorAll(sel)) : []);
  const blocks = all(d.result).map((b) => {
    const a = d.link ? b.querySelector(d.link) : null, t = d.title ? b.querySelector(d.title) : null;
    return { url: a ? String(a.href || a.getAttribute("href") || "") : "", title: txt(t) };
  });
  const nav = performance.getEntriesByType("navigation")[0], fp = d.footerPlace ? document.querySelector(d.footerPlace) : null;
  return { href: location.href, title: document.title, status: nav && Number.isFinite(nav.responseStatus) ? nav.responseStatus : 0, bodyText: document.body ? document.body.innerText.slice(0, 20000) : "", blocks, related: all(d.related).map(txt), asks: all(d.ask).map(txt), footer: txt(fp).slice(0, 200) };
}
const readerExpr = (desc) => "(" + readInPage.toString() + ")(" + JSON.stringify(desc) + ")";

// the tab session's own commands: reach Bing by its name from the start page, type a phrase in Bing's own box (no address is ever loaded)
const conn = (cdp, tab) => ({ send: (m, p) => cdp.send(m, p, tab.sessionId) });
const reachBing = (cdp, tab, name = "bing") => reachInTab(cdp, tab.sessionId, name);
const typeIn = (cdp, tab, query) => typeQuery(conn(cdp, tab), query);
export const drv = {
  // CHROME-SWAP follow-up (AUDIT head 20:33): the read runs in a warm Chrome profile of the pool on a US exit (withWarmEdge, chrome.exe), never in the signed-in work browser.
  // reader: the path of us-browser-reader.mjs; run() passes opts.reader (a test's mutant copy of scripts/ has no collector/ beside it).
  launch: async (opts, work, deps, reader) => (await import(pathToFileURL(reader || path.join(here, "..", "collector", "src", "us-browser-reader.mjs")).href)).withWarmEdge(opts, work, deps),
  connect, openPlain, evalIn, closePage, reach: reachBing, type: typeIn,
  // owner 2026-12-02: the sanctioned recovery — tick the checkbox, else hard-refresh, else restart the tab, keyed on the page's HTTP status; never a 24 h stop. Returns { outcome, tab } (tab may be a fresh one after a restart).
  recover: async (cdp, tab, query) => {
    let p = tab;
    const outcome = await recoverWall({
      readText: async () => { try { return await drv.evalIn(cdp, p.sessionId, "document.body ? document.body.innerText.slice(0,2000) : document.title"); } catch { return ""; } },
      evalJS: (expr) => drv.evalIn(cdp, p.sessionId, expr),
      reload: async () => { await cdp.send("Page.reload", { ignoreCache: true }, p.sessionId, 20000); await io.sleep(2500); },
      clickXY: async (x, y) => { await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, p.sessionId, 10000); await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 }, p.sessionId, 10000); },
      status: async () => { try { const r = await drv.evalIn(cdp, p.sessionId, "(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0"); return Number(r) || null; } catch { return null; } },
      restart: async () => { await drv.closePage(cdp, p.targetId); p = await drv.openPlain(cdp, START_PAGE); await drv.reach(cdp, p, "bing"); await drv.type(cdp, p, query); },
      sleep: () => io.sleep(1500),
    }).catch(() => ({ cleared: false }));
    return { outcome, tab: p };
  },
};

// ---------------------------------------------------------------- the run
const haveOf = (serp) => (id) => {
  const f = path.join(serp, id + ".bing.json");
  let st; try { st = fs.statSync(f); } catch { return null; }
  let at = NaN; try { at = Date.parse(JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")).capturedAt); } catch { /* an unreadable file: its own date */ }
  return Math.max(0, (Date.now() - (Number.isFinite(at) ? at : st.mtimeMs)) / 86400000);
};

export async function run(argv, opts = {}) {
  const say = (line, isErr = false) => (opts.out ? opts.out(line) : (isErr ? console.error : console.log)(line));
  const bye = (code, line) => { say(line, code === 2); return { code }; };
  const pos = [], opt = new Map();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) { pos.push(argv[i]); continue; }
    if (!FLAGS.has(argv[i].slice(2))) return bye(2, "unknown option " + argv[i] + " (no flag changes the pace; it is the pace block of read-pages.json)\n" + USAGE);
    if (i + 1 >= argv.length) return bye(2, argv[i] + " needs a value\n" + USAGE);
    opt.set(argv[i].slice(2), argv[++i]);
  }
  if (pos.length !== 1) return bye(2, "the site's address is needed\n" + USAGE);
  const url = pos[0], cwd = opt.get("cwd") || process.cwd(), pagesFile = opt.get("pages-file") || path.join(here, "read-pages.json");
  let port = opt.has("port") ? Number(opt.get("port")) : null;
  if (opt.has("port") && !Number.isInteger(port)) return bye(2, "--port is a whole number\n" + USAGE);

  let pages, pace;
  try { pages = JSON.parse(fs.readFileSync(pagesFile, "utf8").replace(/^﻿/, "")); } catch (e) { return bye(2, "cannot read " + pagesFile + ": " + e.message); }
  try { pace = checkReadPace(pages.pace); } catch (e) { if (e instanceof PaceError) return bye(2, e.message + " (key: " + e.key + ")\n" + USAGE); throw e; }   // before any page is loaded
  const cfg = pages.bing;
  if (!cfg || cfg.selectors === "NOT SET") return bye(3, "BLOCKED: no page description for bing yet | unblocks: set it in scripts/read-pages.json");
  const desc = cfg.selectors && typeof cfg.selectors === "object" ? cfg.selectors : cfg;
  for (const k of ["result", "link", "title"]) if (typeof desc[k] !== "string" || !desc[k].trim()) return bye(2, "the page description for bing has no " + k + " (a CSS selector)\n" + USAGE);
  for (const k of ["related", "ask", "footerPlace"]) if (desc[k] !== undefined && typeof desc[k] !== "string") return bye(2, "the page description for bing: " + k + " is a CSS selector (a string)\n" + USAGE);

  let ctx;
  try { ctx = context(url, { cwd }); } catch (e) { return bye(2, "cannot place the run for " + url + ": " + e.message + "\n" + USAGE); }
  const serp = path.join(ctx.pewp, "captures", "serp"), recFile = path.join(serp, "bing-read.json");
  let lines;
  try { lines = sheetPhrases(ctx.pewp, "bing"); } catch (e) { return bye(3, String(e.message)); }   // BLOCKED: no phrase sheet, or WAIT: sheet not ok
  const items = lines.filter((l) => l.kind === "query").map((l) => ({ query: l.phrase, engine: "bing", device: "desktop", location: l.place || null, language: ctx.market && ctx.market.language || null }));

  const sel = selectItems(items, { have: haveOf(serp), cap: pace.maxPagesPerRun });
  const read = [], left = [...sel.left];
  let blocked = null;
  // one record per run, written on every exit from here on; the last lines say what happened
  const finish = (blockedLine = null) => {
    const rec = makeRecord({ at: new Date().toISOString(), read, already: sel.already, left, blocked }), e = endOf(rec, blockedLine);
    const doc = e.code === 3 ? { ...rec, status: "blocked" } : rec;
    fs.mkdirSync(serp, { recursive: true });
    fs.writeFileSync(recFile, JSON.stringify(doc, null, 1) + "\n");
    for (const l of e.lines) say(l);
    return { code: e.code };
  };
  const restLeft = (from, why) => { for (const t of sel.toRead.slice(from)) left.push({ id: t.id, why }); };

  if (!sel.toRead.length) return finish();   // nothing to load: no browser is needed
  const session = async (port) => {
  let cdp = null, tab = null;
  try { cdp = await drv.connect(port); } catch (e) { restLeft(0, "no Chrome reader"); return finish("BLOCKED: the Chrome reader does not answer on port " + port + " (" + e.message + ") | unblocks: omnikom warm us"); }

  try {
    let notRead = 0;
    for (let i = 0; i < sel.toRead.length; i++) {
      const t = sel.toRead[i];
      if (i > 0) await pause(pace.gapSeconds, "gap before the next load");
      let pg;
      try {
        if (!tab) {
          tab = await drv.openPlain(cdp, START_PAGE);
          const rr = await drv.reach(cdp, tab, "bing");
          if (!rr || !rr.ok) throw new Error("Bing was not reached by its name" + (rr && rr.blocked ? " (" + rr.blocked + ")" : ""));
        }
        const ty = await drv.type(cdp, tab, t.query);
        if (!ty || !ty.ok) throw new Error("the phrase could not be typed" + (ty && ty.blocked ? " (" + ty.blocked + ")" : ""));
        await pause(pace.afterLoadSeconds, "after load");
        pg = await drv.evalIn(cdp, tab.sessionId, readerExpr(desc));
        if (!pg || typeof pg !== "object") throw new Error("the page gave nothing");
      } catch (e) {
        left.push({ id: t.id, why: "the page could not be read: " + e.message });
        restLeft(i + 1, "the run ended: the page could not be read");
        break;
      }
      let built = buildCapture({ item: t.item, page: pg, now: new Date(), devices: t.devices });
      const mkVerdict = () => { const href = String(pg.href || ""), title = String(pg.title || ""), text = String(pg.bodyText || ""); return decide({ status: Number(pg.status), check: isCheck(href, title, text), wall: built.matched > 0 ? null : wallOf(href, text), matched: built.matched, content: { query: t.item.query, urls: built.capture.organic.map((o) => o.url) } }); };
      let verdict = mkVerdict();
      if (verdict.act === "wall") {
        // owner 2026-12-02: a robot check, a 429/403 or a lingering wall is recovered the sanctioned way (tick the box, hard-refresh, restart the tab) and the page re-read once; never a 24 h stop.
        const rc = await drv.recover(cdp, tab, t.query);
        tab = rc.tab;
        if (rc.outcome && rc.outcome.cleared && tab) {
          pg = await drv.evalIn(cdp, tab.sessionId, readerExpr(desc));
          if (pg && typeof pg === "object") { built = buildCapture({ item: t.item, page: pg, now: new Date(), devices: t.devices }); verdict = mkVerdict(); }
        }
        if (verdict.act === "wall") {   // still walled after refresh and restart: a true IP-reputation wall, BLOCKED for this run only, NO 24 h stop and NO cooldown
          if (tab) { await drv.closePage(cdp, tab.targetId); tab = null; }
          const reason = verdict.reason + (rc.outcome && rc.outcome.wall ? " (did not clear after refresh and tab restart: " + rc.outcome.wall + ")" : "");
          blocked = { reason };
          left.push({ id: t.id, why: reason });
          restLeft(i + 1, "the run was blocked: " + reason);
          break;
        }
      }
      if (verdict.act === "notread") {
        left.push({ id: t.id, why: verdict.why });
        notRead++;
        if (notRead >= 2) { restLeft(i + 1, "the run ended: the page description matched nothing twice in a row"); break; }
        continue;
      }
      notRead = 0;
      fs.mkdirSync(serp, { recursive: true });
      fs.writeFileSync(path.join(serp, t.id + ".bing.json"), JSON.stringify(built.capture, null, 1) + "\n");
      read.push(t.id);
      say("read " + t.id + " (" + built.matched + " results)");
    }
  } finally {
    if (tab) await drv.closePage(cdp, tab.targetId);
    cdp.close();
  }
  return finish();
  };
  if (port) return session(port);   // --port: a Chrome reader already open on that port
  let res = null;
  try { return await drv.launch({ deps: opts.edgeDeps }, async (_conn, { port: p }) => (res = await session(p)), opts.poolDeps, opts.reader); }
  catch (e) { if (res) return res; restLeft(0, "no Chrome reader"); return finish("BLOCKED: the Chrome reader did not start (" + String((e && e.message) || e).replace(/\s+/g, " ").slice(0, 160) + ") | unblocks: omnikom warm us"); }
}

if (isMain(import.meta.url)) {
  let r;
  try { r = await run(process.argv.slice(2)); } catch (e) { console.error(e.stack || e); r = { code: 1 }; }
  process.exit(r.code);
}
