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
import { context, slug, J, placeInQuery, allPlaces, readStep } from "./research-lib.mjs";
import { ROBOT_PAGE, suggestVerdict } from "./lib-lanes.mjs";
import { reachEngine, typeQuery, typePhrase, checkQuery, START_PAGE, EXPR_BOX, EXPR_BOXVALUE } from "./lib-reach-engine.mjs";
import { sheetPhrases, intakeFromBusiness, loadTemplates } from "./lib-phrase-sheet.mjs";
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
// read by another part of the audit, not by this lane: recorded as a note, not as BLOCKED
export const READ_ELSEWHERE = [
  ["Bing Maps local results", "the collector reads Bing local rank: collector/src/bing-local.mjs with mapsGrid (client-plan.mjs:91), not this lane"],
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
// Google suggestions (BROWSE-LIKE-A-PERSON B3D): Google is reached by NAME once, each sheet phrase is typed in Google's own box WITHOUT Enter, and the autocomplete list the box shows is read.
export const googleSheetPhrases = (pewp, sheet = sheetPhrases) => sheet(pewp, "google").map((l) => l.phrase);
export const adsSheetPhrases = (pewp, sheet = sheetPhrases) => sheet(pewp, "adstransparency");   // lines: the ads library's advertiser names (the brand lines)
// the advertisers: the business name and each competitor's name, from the prep the sheet was built from (business.json through intakeFromBusiness); the sheet's "sheet ok" is required first
export function adsAdvertisers(pewp, sheet = sheetPhrases) {
  sheet(pewp, "adstransparency");   // WAIT or BLOCKED before any name is read
  const biz = J(path.join(pewp, "business.json")) || {}, i = intakeFromBusiness({ name: biz.name }), cap = loadTemplates().caps?.adstransparency ?? 5, seen = new Set(), out = [];
  // a competitor with a business name in the prep is typed by that name; one with only a host gets the host's first label (nameFrom says which)
  // business.json keeps plain domains (intake.mjs); the names the owner approved are in approved/competitors.json (rows of { name, domain })
  const hostKey = (d) => String(d || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/^www\./, "");
  const approvedName = new Map(((J(path.join(pewp, "approved", "competitors.json")) || {}).rows || []).filter((r) => r && r.domain && String(r.name || "").trim()).map((r) => [hostKey(r.domain), String(r.name).trim()]));
  const comps = (Array.isArray(biz.competitors) ? biz.competitors : []).map((c) => {
    const nm = (c && typeof c === "object" ? String(c.name || "").trim() : "") || approvedName.get(hostKey(c && typeof c === "object" ? c.domain || c.url : c)) || "";
    if (nm) return { value: nm, nameFrom: "prep" };
    const v = intakeFromBusiness({ competitors: [c && typeof c === "object" ? c.domain || c.url : c] }).competitors[0]?.value;
    return { value: v, nameFrom: "host" };
  });
  for (const x of [{ value: i.name?.value, role: "client", nameFrom: "business" }, ...comps.map((c) => ({ ...c, role: "competitor" }))]) { const v = x.value; if (!v || seen.has(v.toLowerCase())) continue; seen.add(v.toLowerCase()); out.push({ phrase: v, advertiser: slug(v), role: x.role, nameFrom: x.nameFrom }); }
  return out.slice(0, cap);
}
export const EXPR_SUGGEST = '({text:(document.body?document.body.innerText:"").slice(0,5000),list:Array.prototype.map.call(document.querySelectorAll("[role=listbox] [role=option]"),function(e){return (e.innerText||"").split("\\n")[0].trim()}).filter(function(x,i,a){return x&&a.indexOf(x)===i})})';
const readSuggestBox = async (conn) => { const r = await conn.send("Runtime.evaluate", { expression: EXPR_SUGGEST, returnByValue: true }); return r?.result?.value || { text: "", list: [] }; };
const evalV = async (conn, expression) => { try { const r = await conn.send("Runtime.evaluate", { expression, returnByValue: true }); return r?.result?.value ?? null; } catch { return null; } };
// clicks the engine's own box, clears it with key events, types the phrase one key event per character; never presses Enter, so the box keeps its list
export async function typeForSuggest(conn, query, opts = {}) {
  const { rand = Math.random, sleep = (n) => new Promise((r) => setTimeout(r, n)) } = opts;
  checkQuery(query);
  let box = null; for (let t = 0; t <= 10000 && !(box && typeof box.x === "number"); t += 400) { box = await evalV(conn, EXPR_BOX); if (!(box && typeof box.x === "number")) await sleep(400); }
  if (!(box && typeof box.x === "number")) return { ok: false, matched: false, blocked: "no search box" };
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await conn.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
  await sleep(300 + rand() * 400);
  const ctrlA = { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] }, bs = { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
  for (const k of [ctrlA, bs]) { await conn.send("Input.dispatchKeyEvent", { ...k, type: "keyDown" }); await conn.send("Input.dispatchKeyEvent", { ...k, type: "keyUp" }); }
  await typePhrase(conn, query, opts);
  const boxValue = await evalV(conn, EXPR_BOXVALUE);
  return { ok: true, matched: boxValue != null && String(boxValue).trim() === String(query).trim(), boxValue };
}
const holdsPhrase = (list, seed) => (list || []).some((x) => String(x).toLowerCase().includes(String(seed).trim().toLowerCase()));
export async function suggestGoogleByTyping({ conn, phrases, reach = reachEngine, type = typeForSuggest, read = readSuggestBox, sleep = (n) => new Promise((r) => setTimeout(r, n)), pauseMs = 1500, listMs = 1200, pollMs = 400, maxPolls = 12, deadline = Infinity, now = Date.now, opts = {} }) {
  const rows = [], stops = [], set = []; let last = 0, reached = null;
  for (const seed of phrases) {
    if (now() > deadline) { set.push({ seed, why: "the lane's time ended" }); continue; }
    if (stops.length) { set.push({ seed, why: "stopped: " + stops[0].reason }); continue; }
    const wait = last + pauseMs - now(); if (wait > 0) await sleep(wait);
    last = now();
    let page;
    try {
      if (!reached) reached = await reach(conn, "google", { sleep, ...opts });
      if (!reached.ok) { set.push({ seed, why: "blocked: " + (reached.blocked || "the engine was not reached") }); continue; }
      const typed = await type(conn, seed, { sleep, ...opts });
      if (!typed.ok || !typed.matched) { set.push({ seed, why: "the engine's box did not hold the phrase" + (typed.blocked ? " (" + typed.blocked + ")" : "") }); continue; }
      await sleep(listMs);
      page = await read(conn);   // Google may still show its trending list: wait (bounded) until the items hold the typed phrase
      for (let k = 0; k < maxPolls && !holdsPhrase(page.list, seed) && !ROBOT_PAGE.test(String(page.text).slice(0, 5000)); k++) { await sleep(pollMs); page = await read(conn); }
    } catch (e) { set.push({ seed, why: "the page could not be used: " + String(e.message || e).slice(0, 80) }); continue; }
    if (ROBOT_PAGE.test(String(page.text).slice(0, 5000))) { stops.push({ host: "google", seed, reason: "a robot page" }); set.push({ seed, why: "stopped: a robot page" }); continue; }
    const v = suggestVerdict(seed, seed, page.list);
    if (v.verdict === "ok") rows.push({ seed, list: page.list }); else set.push({ seed, why: v.verdict + ": " + v.reason });
  }
  return { rows, set, stops };
}
// one row per station for run-timing.json (BROWSE-TIMING2; the shape lib-run-timing reads): runs one station, times it with the lane's clock, counts the walls (stops) it added; a throw is a row with exit 1, never a lost lane
export async function runStation(station, fn, { now = Date.now, stops = [] } = {}) {
  const t0 = now(), s0 = stops.length; let result = null, error = null;
  try { result = await fn(); } catch (e) { error = String(e?.message || e); }
  if (Array.isArray(result?.stops)) stops.push(...result.stops);   // the walls a typed reader met count BEFORE the timer stops (BROWSE-TMF2)
  const t1 = now(), walls = stops.length - s0;
  return { result, error, row: { station, phrases: Number(result?.phrases ?? result?.asked ?? result?.seeds ?? 0) || 0, started: new Date(t0).toISOString(), ended: new Date(t1).toISOString(), ms: Math.max(0, t1 - t0), walls, exit: error ? 1 : 0, blocked: !!error || walls > 0 || result?.state === "NOT MEASURED" } };
}
const wr = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 1) + "\n"); };
// the file the importers read (the old request reader's shape): captures/autocomplete/<seed>.<engine>.json
export function putSuggest({ pewp, seed, engine, list, language = "en", city = null }) {
  const file = path.join(pewp, "captures", "autocomplete", slug(seed) + "." + engine + ".json");
  wr(file, { seed, engine, capturedAt: new Date().toISOString(), browser: "typed in the engine's own box (reached by name)", language, location: { requested: city, footer: city ? "the seed names the place: " + city : "no place in the seed" }, method: "typed", suggestions: list });
  return file;
}
// writes the typed suggestions of one engine to the importers' files
export function putSuggestRows({ pewp, engine, rows, language = "en", places = [] }) {
  return rows.map((r) => putSuggest({ pewp, seed: r.seed, engine, list: r.list, language, city: placeInQuery(r.seed, places || [])?.label || null }));
}
// Bing's related searches (read from the results page after the phrase was typed) are NOT autocomplete: their own kind, captures/related/<seed>.bing.json
export function putRelated({ pewp, seed, list, language = "en", city = null }) {
  const file = path.join(pewp, "captures", "related", slug(seed) + ".bing.json");
  wr(file, { seed, engine: "bing", kind: "related-searches", capturedAt: new Date().toISOString(), browser: "read from the results page after the phrase was typed (engine reached by name)", language, location: { requested: city, footer: city ? "the seed names the place: " + city : "no place in the seed" }, method: "typed-then-results", related: list });
  return file;
}
export function putRelatedRows({ pewp, rows, language = "en", places = [] }) {
  return rows.map((r) => putRelated({ pewp, seed: r.seed, list: r.list, language, city: placeInQuery(r.seed, places || [])?.label || null }));
}
// the ads library page after the advertiser is typed: it must name the advertiser; "no ads" is a result; a count is a result; anything else is blocked
export function adsVerdict(name, text) {
  const t = String(text || "");
  if (!t.toLowerCase().includes(String(name).toLowerCase())) return { verdict: "blocked", reason: "the page does not name " + name };
  if (/\b(no ads|0 ads|didn't find any ads|did not find any ads)\b/i.test(t)) return { verdict: "none", reason: "no ads", running: false, adCount: 0 };
  const m = /([\d,]+)\s+ads?\b/i.exec(t), n = m ? Number(m[1].replace(/,/g, "")) : 0;
  if (!(n >= 1)) return { verdict: "blocked", reason: "no ad count on the page" };
  return { verdict: "ok", reason: n + " ads", running: true, adCount: n, since: null, formats: [...new Set((t.match(/\b(text|image|video)\b/gi) || []).map((x) => x.toLowerCase()))] };
}
// the file import-ads.mjs reads (the old request reader's shape): captures/ads/<advertiser>-google-transparency.json
export function putAds({ pewp, advertiser, verdict, role, nameFrom }) {
  wr(path.join(pewp, "captures", "ads", slug(advertiser) + "-google-transparency.json"), { advertiser, ...(role ? { role } : {}), ...(nameFrom ? { nameFrom } : {}), library: "google-transparency", region: null, capturedAt: new Date().toISOString(), browser: "typed in the library's own box (reached by name)", url: null, running: verdict.running, ...(verdict.running ? { adCount: verdict.adCount, since: verdict.since, formats: verdict.formats } : {}) });
}
const readPageText = async (conn) => ({ text: String(await evalV(conn, '(document.body?document.body.innerText:"").slice(0,5000)') || "") });
// the ads library is reached by NAME; each advertiser (adsAdvertisers: the business and its competitors, by their real names) is typed in its own box; the file is named by a slug of the name
export async function adsByTyping({ conn, pewp, lines, reach = reachEngine, type = typeQuery, read = readPageText, sleep = (n) => new Promise((r) => setTimeout(r, n)), pauseMs = 2000, deadline = Infinity, now = Date.now, opts = {} }) {
  const left = [], stops = []; let wrote = 0, last = 0, reached = null;
  for (const [i, l] of lines.entries()) {
    const advertiser = l.phrase, miss = (why) => left.push({ advertiser: l.phrase, library: "google-transparency", lane: "work", why });
    if (now() > deadline) { miss("the lane's time ended"); continue; }
    if (stops.length) { miss("stopped: " + stops[0].reason); continue; }
    const wait = last + pauseMs - now(); if (wait > 0) await sleep(wait);
    last = now();
    let page;
    try {
      if (!reached) reached = await reach(conn, "adstransparency", { sleep, ...opts });
      if (!reached.ok) { miss("blocked: " + (reached.blocked || "the library was not reached")); continue; }
      const typed = await type(conn, l.phrase, { sleep, ...opts });
      if (!typed.ok || !typed.matched) { miss("the library's box did not hold the phrase"); continue; }
      await sleep(1500);
      page = await read(conn);
    } catch (e) { miss("the page could not be used: " + String(e.message || e).slice(0, 80)); continue; }
    if (ROBOT_PAGE.test(String(page.text).slice(0, 5000))) { stops.push({ host: "adstransparency", reason: "a robot page" }); miss("stopped: a robot page"); continue; }
    const v = adsVerdict(l.phrase, page.text);
    if (v.verdict === "ok" || v.verdict === "none") { putAds({ pewp, advertiser, verdict: v, role: l.role, nameFrom: l.nameFrom }); wrote++; } else miss(v.reason);
  }
  return { asked: lines.length, wrote, left, stops };
}
async function main() {
  const argv = process.argv.slice(2), usage = "usage: node work-lane.mjs <url> [--cwd DIR] [--max-seeds N] [--suggest]";
  const val = (n) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : null; };
  if (!argv[0] || argv[0].startsWith("--")) { console.error(usage); process.exit(2); }
  const t0 = Date.now(), deadline = t0 + 28 * 60000, ctx = context(argv[0], { cwd: val("cwd") || process.cwd() });
  const out = { startedAt: new Date(t0).toISOString(), parts: {}, blocked: [], stops: [], stations: [] };
  const lanes = path.join(ctx.pewp, "lanes"); fs.mkdirSync(lanes, { recursive: true });
  const station = async (name, fn) => { const x = await runStation(name, fn, { stops: out.stops }); out.stations.push(x.row); if (x.error) throw new Error(x.error); return x.result; };   // a row per station for run-timing.json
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
      const s = await station("bing suggestions", async () => ({ ...(await suggestByTyping({ conn, engine: "bing", phrases: seeds, deadline })), asked: seeds.length }));
      out.parts.bingSuggest = { seeds: seeds.length, kept: s.rows.length, setAside: s.set.length, rows: s.rows, set: s.set };
      const b = ctx.business || J(path.join(ctx.pewp, "business.json")) || {}, places = allPlaces(ctx, (n) => readStep(ctx, n));
      const gSeeds = googleSheetPhrases(ctx.pewp).slice(0, Number(val("max-seeds")) || 80);
      const g = await station("google suggestions", async () => ({ ...(await suggestGoogleByTyping({ conn, phrases: gSeeds, deadline })), asked: gSeeds.length }));
      putSuggestRows({ pewp: ctx.pewp, engine: "google", rows: g.rows, language: b?.market?.language || "en", places });
      putRelatedRows({ pewp: ctx.pewp, rows: s.rows, language: b?.market?.language || "en", places });
      out.parts.googleSuggest = { kept: g.rows.length, setAside: g.set.length, set: g.set };      fs.writeFileSync(path.join(lanes, "work-bing-suggest.json"), JSON.stringify(out.parts.bingSuggest, null, 1) + "\n");
    } catch (e) { out.blocked.push(blockedLine("Bing suggestions", /^(WAIT|BLOCKED)/.test(e.message) ? e.message : "the work browser tab failed: " + String(e.message || e).slice(0, 100), /^(WAIT|BLOCKED)/.test(e.message) ? "the phrase sheet and omnikom phrases ok" : "node work-browser.mjs open, then run again")); }
    finally { if (tab) await V.closePage(cdp, tab.targetId); cdp?.close(); }
    else out.parts.bingSuggest = { note: "asked only with --suggest (Bing, then Google, both typed)" };
    if (argv.includes("--ads")) { let c2 = null, t2 = null; try {   // the ads library, reached by name, one advertiser typed per sheet line
      c2 = await V.connect(port); t2 = await V.openPlain(c2, START_PAGE);
      const a = await station("ads library", () => adsByTyping({ conn: { send: (m, p) => c2.send(m, p, t2.sessionId) }, pewp: ctx.pewp, lines: adsAdvertisers(ctx.pewp), deadline }));
      out.parts.ads = { asked: a.asked, wrote: a.wrote, left: a.left };    } catch (e) { out.blocked.push(blockedLine("the ads library", /^(WAIT|BLOCKED)/.test(e.message) ? e.message : "the work browser tab failed: " + String(e.message || e).slice(0, 100), /^(WAIT|BLOCKED)/.test(e.message) ? "the phrase sheet and omnikom phrases ok" : "node work-browser.mjs open, then run again")); }
    finally { if (t2) await V.closePage(c2, t2.targetId); c2?.close(); } }
    if (Date.now() < deadline) {
      const r = (await station("bing results", async () => { const x = spawnSync(process.execPath, [path.join(HERE, "read-bing.mjs"), argv[0], "--cwd", val("cwd") || process.cwd()], { encoding: "utf8", timeout: Math.max(60000, deadline - Date.now()) }); const ls = String(x.stdout || "").trim().split("\n"); if (/stopped|stop until|robot|429|403/i.test(ls[ls.length - 1] || "")) out.stops.push({ host: "www.bing.com", reason: ls[ls.length - 1] }); return { ...x, state: x.status ? "NOT MEASURED" : undefined }; }));
      const lines = String(r.stdout || "").trim().split("\n"); out.parts.bingResults = { exit: r.status, last: lines[lines.length - 1] || String(r.error || "") };
      for (const l of lines.filter((x) => /^BLOCKED/.test(x))) out.blocked.push(l);
    }
  }
  for (const [what, why, unb] of NO_READER) out.blocked.push(blockedLine(what, why, unb));
  out.readElsewhere = READ_ELSEWHERE.map(([what, why]) => what + " - " + why);
  out.endedAt = new Date().toISOString();
  fs.writeFileSync(path.join(lanes, "work.json"), JSON.stringify(out, null, 1) + "\n");
  console.log("WORK LANE: " + (out.parts.bingSuggest?.kept ?? 0) + " seeds with suggestions, bing results: " + (out.parts.bingResults?.last || "not run") + ", " + out.blocked.length + " BLOCKED lines, " + out.stops.length + " stops, " + Math.round((Date.now() - t0) / 1000) + " s");
}
if (isMain(import.meta.url)) main().catch((e) => { console.error("FAILED: " + e.message); process.exit(1); });