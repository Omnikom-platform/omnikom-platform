// The work-browser lane of a client research run (AUDIT-MINUTES, owner M365/M366). Runs beside the request lane; bounded to 30 min.
// Our own Edge on a debugging port (work-browser.mjs), NEVER a Google page. Every engine is reached like a person (owner 2026-12-12): the tab opens on the browser's start page, the engine's NAME is typed
// there (reachEngine), each phrase is typed in the engine's own box (typeQuery); no built link is loaded. The phrases are the phrase sheet's, after "sheet ok" (sheetPhrases): no sheet = BLOCKED, no ok = WAIT.
// Bing suggestions: the related searches the results page shows after the phrase is typed, content-checked (suggestVerdict), paced, the first robot page stops the host.
// Bing results: the existing read-bing.mjs (its own pace, stop and content check). Assistants run on the pipeline's ai-ask step (ai-ask-engine.mjs), not from this lane.
// A source with no reader yet gets a recorded line: BLOCKED: <what> | unblocks: <what>. Never silence.
// Usage: node work-lane.mjs <url> [--cwd DIR] [--max-seeds N] [--suggest]. Writes <pewp>/lanes/work.json. Last line: WORK LANE: ... Exit 0 (a stop is recorded, not a failure), 2 usage.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { context } from "./research-lib.mjs";
import { ROBOT_PAGE, suggestVerdict } from "./lib-lanes.mjs";
import { reachEngine, typeQuery, START_PAGE } from "./lib-reach-engine.mjs";
import { sheetPhrases } from "./lib-phrase-sheet.mjs";
import { isMain } from "./lib-main.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NO_READER = [
  ["Bing site: check", "no reader: read-bing.mjs reads results pages, the site: check needs its own run", "a reader pinned to site:<domain> that passes on siteResultsVerdict"],
  ["Meta ad library", "no reader for the Meta ad library page", "a reader in the work browser that passes on the advertiser name"],
  ["Copilot", "no engine selectors in work-browser-engines.json (NOT SET)", "the selectors, measured on the signed-in page"],
  ["ChatGPT", "chatgpt selectors are NOT SET in work-browser-engines.json", "the selectors, measured on the signed-in page"],
  ["directories and Zillow", "Zillow refuses a plain request and no work-browser reader exists", "a directory reader that passes on the business name on the page"],
  ["reviews", "no reader for the review sites", "a reader per review site that passes on the business name"],
  ["social", "no work-browser reader (the YouTube channel is in the request lane)", "a reader per profile that passes on the profile name"],
];
export const blockedLine = (what, why, unblocks) => "BLOCKED: " + what + " - " + why + " | unblocks: " + unblocks;
// the phrases of the Bing readers: the sheet's, after "sheet ok" (BLOCKED or WAIT otherwise: nothing is typed before)
export const sheetBingPhrases = (pewp, sheet = sheetPhrases) => sheet(pewp, "bing").map((l) => l.phrase);
// the related searches a Bing results page shows, and the page's own text (for the robot check)
export const EXPR_RELATED = '({text:(document.body?document.body.innerText:"").slice(0,5000),list:Array.prototype.map.call(document.querySelectorAll(".b_rs li a"),function(a){return a.innerText.trim()}).filter(Boolean)})';
const readRelated = async (conn) => { const r = await conn.send("Runtime.evaluate", { expression: EXPR_RELATED, returnByValue: true }); return r?.result?.value || { text: "", list: [] }; };
// reaches the engine by NAME for every phrase (a person's way: start page, the name, the engine's box), types the phrase, reads the results page. The first robot page stops the host.
export async function suggestByTyping({ conn, engine = "bing", phrases, reach = reachEngine, type = typeQuery, read = readRelated, sleep = (n) => new Promise((r) => setTimeout(r, n)), pauseMs = 1500, deadline = Infinity, now = Date.now, opts = {} }) {
  const rows = [], stops = [], set = [];
  let last = 0;
  for (const seed of phrases) {
    if (now() > deadline) { set.push({ seed, why: "the lane's time ended" }); continue; }
    if (stops.length) { set.push({ seed, why: "stopped: " + stops[0].reason }); continue; }
    const wait = last + pauseMs - now(); if (wait > 0) await sleep(wait);
    last = now();
    let page;
    try {
      const reached = await reach(conn, engine, { sleep, ...opts });
      if (!reached.ok) { set.push({ seed, why: "blocked: " + (reached.blocked || "the engine was not reached") }); continue; }
      const typed = await type(conn, seed, { sleep, ...opts });
      if (!typed.ok || !typed.matched) { set.push({ seed, why: "the engine's box did not hold the phrase" + (typed.blocked ? " (" + typed.blocked + ")" : "") }); continue; }
      page = await read(conn);
    } catch (e) { set.push({ seed, why: "the page could not be used: " + String(e.message || e).slice(0, 80) }); continue; }
    if (ROBOT_PAGE.test(String(page.text).slice(0, 5000))) { stops.push({ host: engine, seed, reason: "a robot page" }); set.push({ seed, why: "stopped: a robot page" }); continue; }
    const v = suggestVerdict(seed, seed, page.list);
    if (v.verdict === "ok") rows.push({ seed, list: page.list }); else set.push({ seed, why: v.verdict + ": " + v.reason });
  }
  return { rows, set, stops };
}
async function main() {
  const argv = process.argv.slice(2), usage = "usage: node work-lane.mjs <url> [--cwd DIR] [--max-seeds N] [--suggest]";
  const val = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : null; };
  if (!argv[0] || argv[0].startsWith("--")) { console.error(usage); process.exit(2); }
  const t0 = Date.now(), deadline = t0 + 28 * 60000, ctx = context(argv[0], { cwd: val("cwd") || process.cwd() });
  const out = { startedAt: new Date(t0).toISOString(), parts: {}, blocked: [], stops: [] };
  const lanes = path.join(ctx.pewp, "lanes"); fs.mkdirSync(lanes, { recursive: true });
  const { workPort } = await import("./work-browser.mjs");
  let port = null; try { port = Number(await workPort()) || null; } catch {}
  if (!port) out.blocked.push(blockedLine("the work browser", "it is not open", "node work-browser.mjs open"));
  else {
    const V = await import("./vantage.mjs");
    let cdp = null, tab = null;
    if (argv.includes("--suggest")) try {   // the related searches of the sheet's Bing phrases: the fallback for what the request lane left, opt-in
      const seeds = sheetBingPhrases(ctx.pewp).slice(0, Number(val("max-seeds")) || 80);
      cdp = await V.connect(port);
      tab = await V.openPlain(cdp, START_PAGE);
      const conn = { send: (m, p) => cdp.send(m, p, tab.sessionId) };
      const s = await suggestByTyping({ conn, engine: "bing", phrases: seeds, deadline });
      out.parts.bingSuggest = { seeds: seeds.length, kept: s.rows.length, setAside: s.set.length, rows: s.rows, set: s.set };
      out.stops.push(...s.stops);
      fs.writeFileSync(path.join(lanes, "work-bing-suggest.json"), JSON.stringify(out.parts.bingSuggest, null, 1) + "\n");
    } catch (e) { out.blocked.push(blockedLine("Bing suggestions", /^(WAIT|BLOCKED)/.test(e.message) ? e.message : "the work browser tab failed: " + String(e.message || e).slice(0, 100), /^(WAIT|BLOCKED)/.test(e.message) ? "the phrase sheet and omnikom phrases ok" : "node work-browser.mjs open, then run again")); }
    finally { if (tab) await V.closePage(cdp, tab.targetId); cdp?.close(); }
    else out.parts.bingSuggest = { note: "asked by the request lane; this lane asks only with --suggest" };
    if (Date.now() < deadline) {
      const r = spawnSync(process.execPath, [path.join(HERE, "read-bing.mjs"), argv[0], "--cwd", val("cwd") || process.cwd()], { encoding: "utf8", timeout: Math.max(60000, deadline - Date.now()) });
      const lines = String(r.stdout || "").trim().split("\n"); out.parts.bingResults = { exit: r.status, last: lines[lines.length - 1] || String(r.error || "") };
      for (const l of lines.filter((x) => /^BLOCKED/.test(x))) out.blocked.push(l);
      if (/stopped|stop until|robot|429|403/i.test(out.parts.bingResults.last)) out.stops.push({ host: "www.bing.com", reason: out.parts.bingResults.last });
    }
  }
  for (const [what, why, unb] of NO_READER) out.blocked.push(blockedLine(what, why, unb));
  out.endedAt = new Date().toISOString();
  fs.writeFileSync(path.join(lanes, "work.json"), JSON.stringify(out, null, 1) + "\n");
  console.log("WORK LANE: " + (out.parts.bingSuggest?.kept ?? 0) + " seeds with suggestions, bing results: " + (out.parts.bingResults?.last || "not run") + ", " + out.blocked.length + " BLOCKED lines, " + out.stops.length + " stops, " + Math.round((Date.now() - t0) / 1000) + " s");
}
if (isMain(import.meta.url)) main().catch((e) => { console.error("FAILED: " + e.message); process.exit(1); });