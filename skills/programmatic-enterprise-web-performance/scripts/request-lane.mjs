// The request lane of a client research run (AUDIT-MINUTES, owner M366/M369): what a plain request to a public address that is NOT a search or AI engine answers, read in minutes.
//   The YouTube channel page (only through the US exit, after its check says loc=US; no Google-owned request leaves this laptop's own address, head 2026-12-01 00:20).
//   Every search and AI engine (Google and Bing suggestions, the Google ads library, Bing Maps) is reached by NAME in a browser like a person (owner 2026-12-12, CLAUDE.md rule 4): this lane loads no built link on an engine.
//   Its engine phrases come from the phrase sheet after "sheet ok" (lib-phrase-sheet sheetPhrases); engineParts lists them as "left" for the browser lanes (work-lane.mjs types them with reachEngine and typeQuery).
// Rules: only the public address the page itself calls, a plain request with a true client name (lib-lanes makeHost), one request at a time and a fixed pause per host, every fetch with
// AbortSignal.timeout, the FIRST 429, 403 or robot page stops that host (written to the lane's stops, never tried again by request), a reader passes on CONTENT never on HTTP 200 (lib-lanes
// verdicts); no paid API; never a Google results page; nothing is written for an answer that failed its content check. What a reader cannot read is listed in "left" for the browser lanes.
// Usage: node request-lane.mjs <url> [--cwd DIR] [--only suggest,ads,social,directories,maps] [--us-exit-port 1081]
// Output: captures the importers read (captures/social/youtube-<handle>.json, a zillow row in captures/local/citations.json),
//   and <pewp>/lanes/request.json { lane, startedAt, endedAt, wallSec, parts: { <name>: { asked, wrote, left, seconds, ... } }, stops: [] }.
// Last line: REQUEST LANE: <n> written, <m> left for the browser lanes, <s> stops, <sec> s. Exit 0 (a stop is not a failure of the lane: it is recorded), 2 usage, 3 the phrase sheet waits for "sheet ok", 1 blocked.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { makeHost, makeGoogleGuard, suggestVerdict, CLIENT_NAME } from "./lib-lanes.mjs";
import { context, slug, normQuery, placeInQuery, allPlaces, readStep, J } from "./research-lib.mjs";
import { sheetPhrases } from "./lib-phrase-sheet.mjs";
import { isMain } from "./lib-main.mjs";
import { stateDir } from "./lib-engines.mjs";

export const PAUSE = { "www.bing.com": 3000, "suggestqueries.google.com": 1500, "www.google.com": 1500, "www.youtube.com": 4000 };
export const BING = (q) => "https://www.bing.com/osjson.aspx?query=" + encodeURIComponent(q);
export const GSQ = (q) => "https://suggestqueries.google.com/complete/search?client=firefox&q=" + encodeURIComponent(q);
export const GWS = (q) => "https://www.google.com/complete/search?client=gws-wiz&xssi=t&hl=en&gl=us&q=" + encodeURIComponent(q);
export const BINGMAPS = (q, c, d = 0.03) => "https://www.bing.com/maps/overlaybfpr?q=" + encodeURIComponent(q) + "&localMapView=" + [c.lat + d, c.lng - d, c.lat - d, c.lng + d].map((x) => x.toFixed(5)).join("~") + "&filters=MapCardType%3A%22unknown%22%20direction_partner%3A%22maps%22&ads=1&cp=" + c.lat + "~" + c.lng + "&bmpoint=" + c.lat + "%2C" + c.lng + "&count=20&ecount=20&first=0&efirst=1&form=MPSRDF&cardType=unknown&cardWidth=424&srs=na&suppressBrandBundle=1&mapsV10=1";

const parse = (t) => { try { return JSON.parse(String(t).replace(/^\)\]\}'\s*/, "")); } catch { return null; } };
const stripTags = (s) => String(s).replace(/<[^>]+>/g, "");
// osjson / suggestqueries answer [echo, [suggestions], ...]
export function readOsjson(seed, text) {
  const j = parse(text); if (!Array.isArray(j) || !Array.isArray(j[1])) return { verdict: "blocked", reason: "not a suggestion list", list: [] };
  const list = j[1].map(String), v = suggestVerdict(seed, j[0], list); return { ...v, list };
}
// gws-wiz answers )]}' [[ [ "text<b>..</b>", type, [..], {..} ], ... ], {..}]; the echo is not in it, so only the shared-word check runs
export function readGws(seed, text) {
  const j = parse(text); if (!Array.isArray(j) || !Array.isArray(j[0])) return { verdict: "blocked", reason: "not a suggestion list", list: [] };
  const list = j[0].map((x) => stripTags(Array.isArray(x) ? x[0] : x)).filter(Boolean), v = suggestVerdict(seed, seed, list); return { ...v, list };
}
// the ads library: { "1": [ { "12": advertiser name, "13": ..., "14": domain, "4": format 1 text 2 image 3 video, "6": { "1": first shown epoch s } } ] } ; "{}" = no ads
export function readCreatives(domain, text) {
  const j = parse(text); if (!j || typeof j !== "object" || Array.isArray(j)) return { verdict: "blocked", reason: "not the library's answer" };
  const rows = Array.isArray(j["1"]) ? j["1"] : [];
  if (!rows.length) return Object.keys(j).length ? { verdict: "blocked", reason: "an answer with no creatives list: " + Object.keys(j).join(",") } : { verdict: "none", reason: "no ads", running: false, adCount: 0 };
  const off = rows.filter((r) => String(r["14"] || "").toLowerCase().replace(/^www\./, "") !== domain);
  if (off.length) return { verdict: "blocked", reason: off.length + " of " + rows.length + " creatives belong to another domain (" + off[0]["14"] + ")" };
  const first = rows.map((r) => Number(r?.["6"]?.["1"])).filter((n) => n > 0).sort((a, b) => a - b)[0];
  const fm = { 1: "text", 2: "image", 3: "video" };
  return { verdict: "ok", reason: rows.length + " creatives", running: true, adCount: rows.length, since: first ? new Date(first * 1000).toISOString().slice(0, 10) : null, formats: [...new Set(rows.map((r) => fm[r["4"]]).filter(Boolean))], advertiser: rows[0]["12"] || null };
}
// a profile page: it must hold the name we look for (the page that names him), else it is another page
export function readProfile(needle, text) {
  const t = String(text), ok = t.toLowerCase().includes(String(needle).toLowerCase());
  return ok ? { verdict: "ok", reason: "the page names " + needle } : { verdict: "blocked", reason: "the page does not name " + needle };
}
export function youtubeSubscribers(text) {
  const m = /"subscriberCountText":\{"(?:accessibility":\{"accessibilityData":\{"label":"[^"]*"\}\},"simpleText|simpleText)":"([\d.,]+)\s*([KkMm]?)\s*subscribers?"/.exec(text) || /([\d.,]+)\s*([KkMm]?)\s*subscribers/.exec(text);
  if (!m) return null; const n = Number(m[1].replace(/,/g, "")); return Number.isFinite(n) ? Math.round(n * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1)) : null;
}

// the US exit: a request through the ssh tunnel (curl.exe, socks5 with the name resolved at the exit). Only after the exit check says loc=US.
export function curlFetchVia(port, { spawn = spawnSync } = {}) {
  return async (url, init = {}) => {
    const r = spawn("curl.exe", ["-s", "-m", "20", "--socks5-hostname", "127.0.0.1:" + port, "-A", CLIENT_NAME, ...(init.method && init.method !== "GET" ? ["-X", init.method] : []), ...Object.entries(init.headers || {}).filter(([k]) => k.toLowerCase() !== "user-agent").flatMap(([k, v]) => ["-H", k + ": " + v]), ...(init.body != null ? ["--data-raw", String(init.body)] : []), "-w", "\n%{http_code}", url], { encoding: "utf8", timeout: 25000, maxBuffer: 8 << 20 });
    const out = String(r.stdout || ""), i = out.lastIndexOf("\n"), status = Number(out.slice(i + 1)) || 0;
    if (r.error || !status) throw new Error("curl: " + (r.error?.message || "no answer"));
    return { status, ok: status >= 200 && status < 300, text: async () => out.slice(0, i) };
  };
}
export function usExitTrace(port, { spawn = spawnSync } = {}) {
  const r = spawn("curl.exe", ["-s", "-m", "20", "--socks5-hostname", "127.0.0.1:" + port, "https://www.cloudflare.com/cdn-cgi/trace"], { encoding: "utf8", timeout: 25000 }), t = String(r.stdout || "");
  return { loc: /^loc=([A-Z]{2})$/m.exec(t)?.[1] || null, ip: /^ip=([0-9a-fA-F.:]+)$/m.exec(t)?.[1] || null };
}
export const usExitOk = (port, o) => usExitTrace(port, o).loc === "US";
// ONE Google guard per ADDRESS (head ruling: the 120 an hour and the 24 h wall hold for the address, across every client's run): its files sit in the machine's stop folder, keyed by the exit's ip, never in one client's folder
export const guardDir = () => process.env.GOOGLE_GUARD_DIR || path.join(stateDir(), "google-guard");
export function makeAddressGuard({ ip, dir = guardDir(), ...rest } = {}) {
  const key = String(ip || "unknown").replace(/[^0-9a-zA-Z.:-]/g, "_").replace(/:/g, "_");
  return makeGoogleGuard({ file: path.join(dir, key + "-wall.json"), hourFile: path.join(dir, key + "-hour.json"), fs, ...rest });
}

export const usProofOf = (port, usOk, needed) => (needed ? { port, loc: usOk ? "US" : "NOT PROVEN", provedBefore: "the first Google request", at: new Date().toISOString() } : null);
const cityOf = (seed, places) => placeInQuery(seed, places || [])?.label || null;
const wrOld = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 1) + "\n"); };
// one part per call; each returns { asked, wrote, left: [...], seconds, ... }; hosts: { name -> makeHost }
export async function suggestPart({ pewp, seeds, business, places, hosts, gws }) {
  const t0 = Date.now(), dir = path.join(pewp, "captures", "autocomplete"), left = [], wrote = { bing: 0, google: 0 }, said = { google: new Map() };
  const put = (seed, engine, list, how) => { const city = cityOf(seed, places); wrOld(path.join(dir, slug(seed) + "." + engine + ".json"), { seed, engine, capturedAt: new Date().toISOString(), browser: "plain request (" + how + ")", language: business?.market?.language || "en", location: { requested: city, footer: city ? "the seed names the place: " + city : "no place in the seed" }, method: "request", suggestions: list }); wrote[engine]++; };
  const lane = async (name, host, reader, url, engine, how, seed) => {
    const r = await host.get(url(seed)); if (r.stopped) return "stopped"; if (!r.ok) return "error";
    const x = reader(seed, r.text); if (x.verdict !== "ok") return x.verdict; put(seed, engine, x.list, how); return "ok";
  };
  // Bing suggestions: a plain request with our own client name (head 2026-12-01 00:47: lanes.md names the address www.bing.com/osjson.aspx and the content check passed 76 of 76). Then suggestqueries, then the gws call for the empties: one request at a time, one Google guard
  if (hosts.bing) for (const s of seeds) { const v = await lane("b", hosts.bing, readOsjson, BING, "bing", "osjson.aspx", s); if (v === "stopped") break; }
  const goo = !hosts.gsq ? null : (async () => { for (const s of seeds) { const v = await lane("g", hosts.gsq, readOsjson, GSQ, "google", "suggestqueries", s); if (v === "stopped") break; if (v !== "ok") said.google.set(s, v); } })();
  if (hosts.gsq) await goo;
  const empty = seeds.filter((s) => !fs.existsSync(path.join(dir, slug(s) + ".google.json")));
  if (gws && hosts.gws) for (const s of empty) { const v = await lane("gws", hosts.gws, readGws, GWS, "google", "gws-wiz via the US exit", s); if (v === "stopped") break; }
  for (const s of seeds) if (!fs.existsSync(path.join(dir, slug(s) + ".google.json"))) left.push({ seed: s, engine: "google", lane: "desktop" });
  for (const s of seeds) if (!fs.existsSync(path.join(dir, slug(s) + ".bing.json"))) left.push({ seed: s, engine: "bing", lane: "work" });
  return { asked: (hosts.gsq ? seeds.length : 0) + (gws && hosts.gws ? empty.length : 0), wrote: wrote.bing + wrote.google, wroteBing: wrote.bing, wroteGoogle: wrote.google, emptyAfterSuggestqueries: empty.length, left, seconds: Math.round((Date.now() - t0) / 1000) };
}
// one row per station for run-timing.json (BROWSE-TIMING2; the shape lib-run-timing reads): runs one station, times it with the lane's clock, counts the walls (stops) it added; a throw is a row with exit 1, never a lost lane
export async function runStation(station, fn, { now = Date.now, stops = [] } = {}) {
  const t0 = now(), s0 = stops.length; let result = null, error = null;
  try { result = await fn(); } catch (e) { error = String(e?.message || e); }
  const t1 = now(), walls = stops.length - s0;
  return { result, error, row: { station, phrases: Number(result?.phrases ?? result?.asked ?? result?.seeds ?? 0) || 0, started: new Date(t0).toISOString(), ended: new Date(t1).toISOString(), ms: Math.max(0, t1 - t0), walls, exit: error ? 1 : 0, blocked: !!error || walls > 0 || result?.state === "NOT MEASURED" } };
}
const wr = (file, obj) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj, null, 1) + "\n"); };

// the engine parts: Google and Bing suggestions, the Google ads library and Bing Maps are reached by NAME in a browser (work-lane.mjs); here only the sheet's phrases are listed for them.
// The phrases are the sheet's, after "sheet ok": with no sheet the call throws BLOCKED, with no ok mark it throws WAIT (sheetPhrases).
const ENGINE_PARTS = { ads: [["adstransparency", "work"]] };   // JOIN4: suggest is a plain request (owner 16:52) and Bing Maps is the overlaybfpr request (NETR2), neither is a browser part
export function engineParts({ pewp, only, sheet = sheetPhrases }) {
  const parts = {};
  for (const [name, engines] of Object.entries(ENGINE_PARTS)) if (only.includes(name)) {
    const left = engines.flatMap(([engine, lane]) => sheet(pewp, engine).map((l) => ({ engine, phrase: l.phrase, lane })));
    parts[name] = { asked: 0, wrote: 0, left, seconds: 0, note: "an engine is reached by its name in a browser, not by a request: the " + lanes(engines) + " lane types each phrase" };
  }
  return parts;
}
const lanes = (engines) => [...new Set(engines.map((e) => e[1]))].join(" and ");

// Bing Maps (head 00:28): the list address of the Bing Maps page, one business per data-entity JSON. localMapView is required (without it the list is empty). The reader passes on CONTENT:
// at least one entity whose address names the asked city; an empty list or a list of other places is "blocked", never written.
const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export function readBingMaps(city, html) {
  const rows = [];
  for (const m of String(html).matchAll(/data-entity="([^"]+)"/g)) { try { const e0 = JSON.parse(unesc(m[1])), e = e0 && e0.entity ? e0.entity : e0; if (e && e.title) rows.push({ name: e.title, address: e.address || null, category: e.category || null, phone: e.phone || null, website: e.website || null, ypid: e.ypid || null }); } catch {} }
  if (!rows.length) return { verdict: "blocked", reason: "no business in the list", rows: [] };
  const here = rows.filter((r) => String(r.address || "").toLowerCase().includes(String(city).toLowerCase()));
  return here.length ? { verdict: "ok", reason: here.length + " of " + rows.length + " businesses name " + city, rows: here } : { verdict: "blocked", reason: "none of " + rows.length + " businesses names " + city, rows: [] };
}

export async function bingMapsPart({ pewp, points, host }) {
  const t0 = Date.now(), dir = path.join(pewp, "captures", "maps"), left = []; let wrote = 0;
  for (const p of points) {
    const r = await host.get(BINGMAPS(p.query, p), { headers: { "accept-language": "en-US,en;q=0.9" } });
    if (r.stopped || !r.ok) { left.push({ ...p, why: r.stopped ? "stopped" : "HTTP " + r.status }); continue; }
    const x = readBingMaps(p.city, r.text); if (x.verdict !== "ok") { left.push({ ...p, why: x.reason }); continue; }
    wr(path.join(dir, slug(p.city + " " + p.query) + ".bing.json"), { engine: "bing-maps", city: p.city, query: p.query, point: { lat: p.lat, lng: p.lng }, capturedAt: new Date().toISOString(), browser: "plain request (bing maps list)", businesses: x.rows }); wrote++;
  }
  return { asked: points.length, wrote, left, seconds: Math.round((Date.now() - t0) / 1000) };
}

export async function pageReadPart({ pewp, host, url, needle, kind }) {
  const t0 = Date.now(), r = await host.get(url);
  if (r.stopped || !r.ok) return { asked: 1, wrote: 0, left: [{ url, kind, why: r.stopped ? "stopped" : "HTTP " + r.status }], seconds: Math.round((Date.now() - t0) / 1000) };
  const v = readProfile(needle, r.text); if (v.verdict !== "ok") return { asked: 1, wrote: 0, left: [{ url, kind, why: v.reason }], seconds: Math.round((Date.now() - t0) / 1000) };
  const at = new Date().toISOString();
  if (kind === "youtube") {
    const followers = youtubeSubscribers(r.text); if (followers == null) return { asked: 1, wrote: 0, left: [{ url, kind, why: "the page names the channel but shows no subscriber count" }], seconds: Math.round((Date.now() - t0) / 1000) };
    wr(path.join(pewp, "captures", "social", "youtube-" + slug(needle) + ".json"), { platform: "youtube", kind: "channel", handle: needle, profileUrl: url, capturedAt: at, browser: "plain request", followers, posts: null, views: null, newestPostDate: null, linkTarget: null, linkStatus: null });
  } else {
    const f = path.join(pewp, "captures", "local", "citations.json"), rows = (J(f) || []).filter((x) => x.directory !== "zillow.com");
    rows.push({ directory: "zillow.com", url, name: needle, address: null, phone: null, capturedAt: at, capturedIn: "plain request", status: "listed", reason: "the profile page answered 200 and names " + needle });
    wr(f, rows);
  }
  return { asked: 1, wrote: 1, left: [], seconds: Math.round((Date.now() - t0) / 1000) };
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2), usage = "usage: node request-lane.mjs <url> [--cwd DIR] [--only suggest,ads,social,directories,maps] [--us-exit-port 1081]";
  const val = (k) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : null; };
  if (!argv[0] || argv.includes("--help")) { console.log(usage); process.exit(argv[0] ? 0 : 2); }
  const ctx = context(argv[0], { cwd: val("cwd") || process.cwd() }), only = (val("only") || "suggest,ads,social,directories,maps").split(",");
  const stops = [], mk = (host, fetchFn) => makeHost({ host, pauseMs: PAUSE[host] || 2000, stops, ...(fetchFn ? { fetchFn } : {}) });
  const port = Number(val("us-exit-port") || 1081);
  // Google-owned hosts exist only through the proven US exit, all on one guard (budget and wall) kept per exit address in the machine's stop folder (google-guard/<ip>-wall.json, -hour.json)
  const needsGoogle = only.some((o) => ["suggest", "social"].includes(o)), trace = needsGoogle ? usExitTrace(port) : { loc: null, ip: null }, usOk = trace.loc === "US";
  const guard = makeAddressGuard({ ip: trace.ip || "port-" + port });   // one budget and one wall per address, kept in the machine's stop folder (guardDir)
  const dsk = J(path.join(ctx.pewp, "lanes", "desktop.json")), dtag = ctx.pewp + "|" + dsk?.startedAt; if (Number(dsk?.googleRequests) > 0 && !guard.stamps.some((x) => x.host === "desktop" && x.tag === dtag)) guard.note(Number(dsk.googleRequests), "desktop", dtag); // the desktop queue's searches count in the same hour, once per desktop record
  const gmk = (host) => (usOk ? makeHost({ host, pauseMs: PAUSE[host] || 2000, stops, guard, fetchFn: curlFetchVia(port) }) : null);
  const usProof = usProofOf(port, usOk, needsGoogle); // written to the record: no Google host exists unless loc=US was read first
  const hosts = { bing: mk("www.bing.com"), gsq: gmk("suggestqueries.google.com"), gws: gmk("www.google.com") };
  const startedAt = new Date().toISOString(), t0 = Date.now(), parts = {}, b = ctx.business || J(path.join(ctx.pewp, "business.json")) || {};
  let sheetSeeds = [];
  try { Object.assign(parts, engineParts({ pewp: ctx.pewp, only })); if (only.includes("suggest")) sheetSeeds = [...new Set(["google", "bing"].flatMap((e) => sheetPhrases(ctx.pewp, e).map((l) => l.phrase)))]; }   // the engine phrases come from the sheet after "sheet ok": no sheet = BLOCKED, no ok = WAIT
  catch (e) { console.log(e.message); process.exit(/^WAIT/.test(e.message) ? 3 : 1); }
  const tasks = [], stations = [];
  if (only.includes("suggest")) tasks.push((async () => { if (!usOk) { parts.suggest = await suggestPart({ pewp: ctx.pewp, seeds: sheetSeeds, business: b, places: allPlaces(ctx, (n) => readStep(ctx, n)), hosts: { bing: hosts.bing }, gws: false }); parts.suggest.note = "Bing only: no proven US exit (port " + port + " did not say loc=US), so no Google request was made; the Google seeds are NOT MEASURED"; return; }
    parts.suggest = await suggestPart({ pewp: ctx.pewp, seeds: sheetSeeds, business: b, places: allPlaces(ctx, (n) => readStep(ctx, n)), hosts, gws: usOk }); if (guard.wall) parts.suggest.note = "Google wall: " + guard.wall.reason; })());
  const own = J(path.join(ctx.pewp, "intake-facts.json")) || {}, links = JSON.stringify(own);
  if (only.includes("social")) tasks.push(runStation("youtube channel", async () => { if (!usOk) { parts.social = { asked: 0, wrote: 0, left: [], seconds: 0, state: "NOT MEASURED", note: "no proven US exit: no Google request was made" }; return parts.social; }
    const m = /youtube\.com\/(user\/|c\/|channel\/|@)([A-Za-z0-9_.-]+)/.exec(links); parts.social = m ? await pageReadPart({ pewp: ctx.pewp, host: gmk("www.youtube.com"), url: "https://www.youtube.com/" + m[1] + m[2], needle: m[2], kind: "youtube" }) : { asked: 0, wrote: 0, left: [], seconds: 0, note: "no YouTube channel on the site" }; return parts.social; }, { stops }).then((x) => { stations.push(x.row); if (x.error) parts.social = { asked: 0, wrote: 0, left: [], seconds: 0, state: "FAILED", note: x.error }; }));
  if (only.includes("directories")) parts.directories = { asked: 0, wrote: 0, left: [{ kind: "zillow", lane: "work", why: "Zillow answers a true client name with 403 and a robot page: work-browser lane" }], seconds: 0, note: "no directory is read by request" };
  if (only.includes("maps")) tasks.push((async () => {
    const cities = J(path.join(ctx.pewp, "captures", "local", "grid", "cities.json")) || [], q = (b.services?.[0]?.name || b.services?.[0] || "real estate agent");
    const points = cities.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng)).map((c) => ({ city: String(c.city).split(",")[0], query: String(q) + " " + c.city, lat: c.lat, lng: c.lng }));
    parts.maps = points.length ? await bingMapsPart({ pewp: ctx.pewp, points, host: mk("www.bing.com") }) : { asked: 0, wrote: 0, left: [], seconds: 0, state: "NOT MEASURED", note: "no city centres in captures/local/grid/cities.json" };
  })());
  parts.googleMaps = { state: "NOT MEASURED", note: "waits AUDIT-MAPS (owner M370)" };
  await Promise.all(tasks);
  const endedAt = new Date().toISOString(), wrote = Object.values(parts).reduce((n, p) => n + (p.wrote || 0), 0), left = Object.values(parts).reduce((n, p) => n + (p.left?.length || 0), 0);
  wr(path.join(ctx.pewp, "lanes", "request.json"), { lane: "request", startedAt, endedAt, stations, wallSec: Math.round((Date.now() - t0) / 1000), usExit: usProof, googleCounter: guard.counter(), parts, stops });
  console.log("REQUEST LANE: " + wrote + " written, " + left + " left for the browser lanes, " + stops.length + " stops, " + Math.round((Date.now() - t0) / 1000) + " s" + stops.map((s) => "\n  STOP " + s.host + ": " + s.reason).join(""));
}
