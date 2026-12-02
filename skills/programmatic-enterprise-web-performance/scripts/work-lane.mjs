// The work-browser lane of a client research run (AUDIT-MINUTES, owner M365/M366). Runs beside the request lane; bounded to 30 min.
// Our own Edge on a debugging port (work-browser.mjs), NEVER a Google page. Bing suggestions: a same-origin request from a bing.com tab (a plain request
// with our client name gave nothing, so the browser asks), paced, content-checked (readOsjson), the first 429/403/robot answer stops the host.
// Bing results: the existing read-bing.mjs (its own pace, stop and content check). Assistants run on the pipeline's ai-ask step (ai-ask-engine.mjs), not from this lane.
// A source with no reader yet gets a recorded line: BLOCKED: <what> | unblocks: <what>. Never silence.
// Usage: node work-lane.mjs <url> [--cwd DIR] [--seeds-file F] [--max-seeds N]. Writes <pewp>/lanes/work.json. Last line: WORK LANE: ... Exit 0 (a stop is recorded, not a failure), 2 usage.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { J, context, normQuery } from "./research-lib.mjs";
import { readOsjson } from "./request-lane.mjs";
import { ROBOT_PAGE } from "./lib-lanes.mjs";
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
// asks every seed from the page itself; evalFn(url) -> { status, text }. The first 429, 403 or robot page stops the host.
export async function suggestViaPage({ seeds, evalFn, sleep = (n) => new Promise((r) => setTimeout(r, n)), pauseMs = 1500, deadline = Infinity, now = Date.now }) {
  const rows = [], stops = [], set = [];
  let last = 0;
  for (const seed of seeds) {
    if (now() > deadline) { set.push({ seed, why: "the lane's time ended" }); continue; }
    if (stops.length) { set.push({ seed, why: "stopped: " + stops[0].reason }); continue; }
    const wait = last + pauseMs - now(); if (wait > 0) await sleep(wait);
    last = now();
    let r; try { r = await evalFn("https://www.bing.com/osjson.aspx?query=" + encodeURIComponent(seed)); } catch (e) { set.push({ seed, why: "the page could not ask: " + String(e.message || e).slice(0, 80) }); continue; }
    if ([429, 403, 999].includes(r.status) || (r.status === 200 && ROBOT_PAGE.test(String(r.text).slice(0, 5000)) && !/^\s*[\[{]/.test(r.text))) { stops.push({ host: "www.bing.com", status: r.status, seed, reason: r.status === 200 ? "a robot page" : "HTTP " + r.status }); set.push({ seed, why: "stopped: HTTP " + r.status }); continue; }
    const v = readOsjson(seed, r.text);
    if (v.verdict === "ok") rows.push({ seed, list: v.list }); else set.push({ seed, why: v.verdict + ": " + v.reason });
  }
  return { rows, set, stops };
}
async function main() {
  const argv = process.argv.slice(2), usage = "usage: node work-lane.mjs <url> [--cwd DIR] [--seeds-file F] [--max-seeds N]";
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
    const a = J(val("seeds-file") || path.join(ctx.pewp, "approved", "seeds.json")) || {};
    const seeds = [...new Set((Array.isArray(a) ? a : a.queries || []).map((x) => normQuery(typeof x === "string" ? x : x?.query)).filter(Boolean))].slice(0, Number(val("max-seeds")) || 80);
    let cdp = null, tab = null;
    if (argv.includes("--suggest")) try {   // Bing suggestions are the REQUEST lane's (head 00:47); this is the fallback for the seeds it left, opt-in
      cdp = await V.connect(port);
      tab = await V.openPlain(cdp, "https://www.bing.com/");
      const evalFn = async (url) => V.evalIn(cdp, tab.sessionId, "fetch(" + JSON.stringify(url) + ",{signal:AbortSignal.timeout(15000)}).then(async r=>({status:r.status,text:await r.text()}))");
      const s = await suggestViaPage({ seeds, evalFn, deadline });
      out.parts.bingSuggest = { seeds: seeds.length, kept: s.rows.length, setAside: s.set.length, rows: s.rows, set: s.set };
      out.stops.push(...s.stops);
      fs.writeFileSync(path.join(lanes, "work-bing-suggest.json"), JSON.stringify(out.parts.bingSuggest, null, 1) + "\n");
    } catch (e) { out.blocked.push(blockedLine("Bing suggestions", "the work browser tab failed: " + String(e.message || e).slice(0, 100), "node work-browser.mjs open, then run again")); }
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
