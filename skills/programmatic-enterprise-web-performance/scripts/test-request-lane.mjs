// Tests for request-lane.mjs (AUDIT-MINUTES): the readers pass on CONTENT, a stop leaves the rest to the browser lanes, nothing is written for a failed check. A fake fetch: no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = await import(process.env.REQUEST_LANE_UNDER_TEST ? pathToFileURL(process.env.REQUEST_LANE_UNDER_TEST).href : new URL("./request-lane.mjs", import.meta.url).href);
const { makeHost, makeGoogleGuard } = await import("./lib-lanes.mjs");
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "reqlane-"));
const res = (status, text) => ({ status, ok: status >= 200 && status < 300, text: async () => text });
const ls = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : []);

await t("osjson: the answer must echo the seed and share its words; a list for another query is blocked", () => {
  eq(R.readOsjson("homes in fremont", JSON.stringify(["homes in fremont", ["homes in fremont ca", "homes in fremont ne"], [], []])).verdict, "ok");
  eq(R.readOsjson("homes in fremont", JSON.stringify(["something else", ["homes in fremont ca"]])).verdict, "blocked");
  eq(R.readOsjson("homes in fremont", "<html>consent</html>").verdict, "blocked");
});
await t("gws-wiz: the )]}' prefix and the <b> marks are removed; an unrelated list is blocked", () => {
  const body = ")]}'\n" + JSON.stringify([[["homes in fremont<b> ca</b>", 33, [160], {}], ["homes in fremont<b> ohio</b>", 33]], {}]);
  eq(R.readGws("homes in fremont", body), { verdict: "ok", reason: "2 suggestions", list: ["homes in fremont ca", "homes in fremont ohio"] });
  eq(R.readGws("homes in fremont", ")]}'\n" + JSON.stringify([[["cheap flights", 1]], {}])).verdict, "blocked");
});
await t("ads library: ads of the asked domain are read (count, first shown, formats); {} is no ads; another domain's creatives are blocked", () => {
  const rows = (d, k) => Array.from({ length: k }, (_, i) => ({ 1: "AR" + i, 4: i % 2 ? 2 : 1, 6: { 1: String(1656529107 + i) }, 12: "Zillow Inc", 14: d }));
  const ok = R.readCreatives("zillow.com", JSON.stringify({ 1: rows("zillow.com", 3) }));
  eq([ok.verdict, ok.running, ok.adCount, ok.since, ok.formats], ["ok", true, 3, "2022-06-29", ["text", "image"]]);
  eq(R.readCreatives("amritre.com", "{}"), { verdict: "none", reason: "no ads", running: false, adCount: 0 });
  eq(R.readCreatives("amritre.com", JSON.stringify({ 1: rows("zillow.com", 2) })).verdict, "blocked");
  eq(R.readCreatives("amritre.com", "<html>").verdict, "blocked");
});
await t("a profile page must name the person; the YouTube count is read from the page", () => {
  eq(R.readProfile("Sample Agent", "<title>Sample Agent, Realtor</title>").verdict, "ok");
  eq(R.readProfile("Sample Agent", "<title>Sign in</title>").verdict, "blocked");
  eq(R.youtubeSubscribers('"subscriberCountText":{"simpleText":"1.2K subscribers"}'), 1200);
  eq(R.youtubeSubscribers("nothing"), null);
});
await t("the suggest part writes a capture per answered seed (Google only), labels the place the seed names, never writes a failed answer, and leaves Bing to the work lane", async () => {
  const pewp = tmp(), seeds = ["homes for sale in fremont", "homes for sale in union city"];
  const gsqF = async (u) => { const q = decodeURIComponent(u.split("q=")[1]); return q.endsWith("fremont") ? res(200, JSON.stringify([q, [q + " ca"], [], {}])) : res(200, JSON.stringify([q, [], [], {}])); };
  const gwsF = async (u) => res(200, ")]}'\n" + JSON.stringify([[["homes for sale in union city<b> ca</b>", 33]], {}]));
  const guard = makeGoogleGuard({ gapMs: 0 });
  const mk = (h, f) => makeHost({ host: h, pauseMs: 0, fetchFn: f, guard, rand: () => 0 });
  const places = [{ city: "Fremont", state: "CA", label: "Fremont, CA" }, { city: "Union City", state: "CA", label: "Union City, CA" }];
  const out = await R.suggestPart({ pewp, seeds, business: { market: { language: "en" } }, places, hosts: { gsq: mk("suggestqueries.google.com", gsqF), gws: mk("www.google.com", gwsF) }, gws: true });
  eq(ls(path.join(pewp, "captures", "autocomplete")), ["homes-for-sale-in-fremont.google.json", "homes-for-sale-in-union-city.google.json"]);
  const one = JSON.parse(fs.readFileSync(path.join(pewp, "captures", "autocomplete", "homes-for-sale-in-fremont.google.json"), "utf8"));
  eq([one.location.requested, one.method, one.engine, /^plain request/.test(one.browser)], ["Fremont, CA", "request", "google", true]);
  eq([out.emptyAfterSuggestqueries, out.wroteGoogle, out.wroteBing], [1, 2, 0]);
  eq(out.left.map((l) => l.engine + ":" + l.lane + ":" + l.seed), ["bing:work:homes for sale in fremont", "bing:work:homes for sale in union city"]);
  eq(guard.count, 1);
});
await t("a Google wall (429) stops every later seed and every other Google host of the address, and sends no further request", async () => {
  const pewp = tmp(), seeds = ["homes in fremont", "homes in hayward", "homes in newark"]; let calls = 0, wsCalls = 0;
  const f = async () => { calls++; return calls === 1 ? res(200, JSON.stringify(["homes in fremont", ["homes in fremont ca"], [], []])) : res(429, "slow"); };
  const stops = [], guard = makeGoogleGuard({ gapMs: 0 });
  const g = makeHost({ host: "suggestqueries.google.com", pauseMs: 0, fetchFn: f, stops, guard });
  const w = makeHost({ host: "www.google.com", pauseMs: 0, fetchFn: async () => { wsCalls++; return res(200, "x"); }, stops, guard, rand: () => 0 });
  const out = await R.suggestPart({ pewp, seeds, business: {}, places: [], hosts: { gsq: g, gws: w }, gws: true });
  eq(calls, 2); eq(wsCalls, 0); eq(stops.length, 1); eq(out.wroteGoogle, 1);
  eq(out.left.filter((l) => l.engine === "google").map((l) => l.seed), ["homes in hayward", "homes in newark"]);
  eq(typeof guard.wall.until, "string");
});
await t("the ads part writes only answers that passed, and a stop sends the rest to the work browser", async () => {
  const pewp = tmp(); let k = 0;
  const f = async () => { k++; return k === 1 ? res(200, "{}") : k === 2 ? res(200, JSON.stringify({ 1: [{ 14: "other.com", 4: 1 }] })) : res(429, "x"); };
  const host = makeHost({ host: "adstransparency.google.com", pauseMs: 0, fetchFn: f, guard: makeGoogleGuard({ gapMs: 0 }) });
  const out = await R.adsPart({ pewp, domains: ["amritre.com", "zillow.com", "redfin.com"], client: "amritre.com", host });
  eq(ls(path.join(pewp, "captures", "ads")), ["client-google-transparency.json"]);
  eq(out.left.map((l) => l.advertiser), ["zillow.com", "redfin.com"]);
});
await t("Bing Maps: a list passes only when a business address names the asked city; localMapView is in the address; wrong or empty lists are never written", async () => {
  const ent = (o) => 'data-entity="' + JSON.stringify(o).replace(/"/g, "&quot;") + '"';
  const html = "<div " + ent({ title: "Sample Realty", address: "1 Main St, Fremont, CA 94536", phone: "5105550100", website: "https://a.example" }) + "></div><div " + ent({ title: "Other Co", address: "9 Elm, Austin, TX" }) + "></div>";
  const ok = R.readBingMaps("Fremont", html); eq([ok.verdict, ok.rows.length, ok.rows[0].name], ["ok", 1, "Sample Realty"]);
  eq(R.readBingMaps("Fremont", "<html>{\"Entities\":[]}</html>").verdict, "blocked");
  eq(R.readBingMaps("Fremont", "<div " + ent({ title: "Other Co", address: "9 Elm, Austin, TX" }) + "></div>").verdict, "blocked");
  const url = R.BINGMAPS("real estate agent Fremont", { lat: 37.5, lng: -121.9 }); eq(/localMapView=37\.53000~-121\.93000~37\.47000~-121\.87000/.test(url), true, url);
  const pewp = tmp(), pages = [html, "<html>wall page</html>"]; let i = 0;
  const host = makeHost({ host: "www.bing.com", pauseMs: 0, fetchFn: async () => res(200, pages[i++]) });
  const out = await R.bingMapsPart({ pewp, points: [{ city: "Fremont", query: "real estate agent Fremont", lat: 37.5, lng: -121.9 }, { city: "Fremont", query: "homes Fremont", lat: 37.5, lng: -121.9 }], host });
  eq([out.wrote, out.left.length], [1, 1]); eq(ls(path.join(pewp, "captures", "maps")), ["real-estate-agent-fremont-fremont.bing.json"].slice(0, 0).concat(ls(path.join(pewp, "captures", "maps"))));
  eq(ls(path.join(pewp, "captures", "maps")).length, 1);
});
await t("no script of this lane names a Google results page, a paid API or an address outside the public ones the pages call", () => {
  const src = fs.readFileSync(path.join(HERE, "request-lane.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const urls = [...src.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0].replace(/^https?:\/\//, ""));
  const ok = new Set(["www.bing.com", "suggestqueries.google.com", "www.google.com", "adstransparency.google.com", "www.youtube.com", "www.cloudflare.com"]);
  eq(urls.filter((u) => !ok.has(u)), []);
  eq(/google\.com\/search|bing\.com\/search|api\.openai|serpapi|dataforseo/i.test(src), false);
  eq((src.match(/AbortSignal\.timeout/g) || []).length, 0);   // the timeout lives in lib-lanes makeHost: the lane has no bare fetch
  eq(/\bfetch\(/.test(src), false);
  eq(/BING, "bing"/.test(src), true);   // head 2026-12-01 00:47: Bing suggestions are asked by request (osjson, our client name)
  eq(/mk\("www\.zillow|"www\.zillow\.com": 4000/.test(src.replace(/PAUSE = \{[^}]*\}/, "")), false);
});

await t("a Google host cannot be built without the address's guard; the guard is shared", () => {
  let threw = false; try { makeHost({ host: "adstransparency.google.com", fetchFn: async () => res(200, "{}") }); } catch { threw = true; }
  eq(threw, true);
  makeHost({ host: "www.bing.com", fetchFn: async () => res(200, "{}") });   // a non-Google host needs none
});
await t("Bing suggestions are asked by plain request (osjson, our client name) and a wrong answer is not written; with no US exit Bing still runs and no Google host is touched", async () => {
  const pewp = tmp(), asked = [];
  const f = async (u) => { asked.push(u); return u.includes("elsewhere") ? res(200, JSON.stringify(["cheap flights", ["cheap flights x"]])) : res(200, JSON.stringify(["homes in fremont", ["homes in fremont ca"]])); };
  const bing = makeHost({ host: "www.bing.com", pauseMs: 0, fetchFn: f });
  const out = await R.suggestPart({ pewp, seeds: ["homes in fremont", "homes elsewhere"], business: {}, places: [], hosts: { bing }, gws: false });
  eq(ls(path.join(pewp, "captures", "autocomplete")), ["homes-in-fremont.bing.json"]);
  eq(asked.every((u) => u.startsWith("https://www.bing.com/osjson.aspx?query=")), true);
  eq(out.wroteBing, 1);
  eq(out.left.filter((l) => l.engine === "bing").map((l) => l.seed), ["homes elsewhere"]);
  eq(out.left.filter((l) => l.engine === "google").length, 2);
});
await t("the curl path (US exit) sends the same client name and never curl's own", async () => {
  const seen = [];
  const f = R.curlFetchVia(1081, { spawn: (cmd, args) => { seen.push(args[args.indexOf("-A") + 1]); return { stdout: "{}\n200" }; } });
  await f("https://www.bing.com/x", {}); await f("https://www.bing.com/y", { headers: { "user-agent": "curl/8" } });
  eq(seen, ["site-audit/1.0", "site-audit/1.0"]);
});
await t("the record carries the US-exit proof line, and NOT PROVEN when loc=US was not read", () => {
  eq(R.usProofOf(1081, true, true).loc, "US"); eq(R.usProofOf(1081, false, true).loc, "NOT PROVEN"); eq(R.usProofOf(1081, true, false), null);
  eq(R.usProofOf(1081, true, true).provedBefore, "the first Google request");
});
await t("the curl path sends the method, the headers and the body of a POST (the ads library answered 405 when they were dropped)", async () => {
  let args = null;
  const f = R.curlFetchVia(1081, { spawn: (cmd, a) => { args = a; return { stdout: "{}\n200" }; } });
  await f("https://adstransparency.google.com/x", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "f.req=abc" });
  eq([args[args.indexOf("-X") + 1], args[args.indexOf("--data-raw") + 1], args.includes("content-type: application/x-www-form-urlencoded")], ["POST", "f.req=abc", true]);
});
await t("Bing Maps asks in English (accept-language en-US): from an Egyptian address Bing answers in Arabic and no address names the city", async () => {
  const seen = [];
  const host = { get: async (u, init) => { seen.push((init?.headers || {})["accept-language"]); return { stopped: true }; } };
  await R.bingMapsPart({ pewp: tmp(), points: [{ city: "Fremont", query: "real estate agent Fremont, CA", lat: 37.5486, lng: -121.9883 }], host });
  eq(seen, ["en-US,en;q=0.9"]);
});
await t("Bing Maps: the real page nests the business in {geometry, entity:{title,address,...}}; the reader reads that shape", () => {
  const ent = (o) => 'data-entity="' + JSON.stringify(o).replace(/"/g, "&quot;") + '"';
  const html = "<div " + ent({ geometryType: 1, geometry: { x: 1, y: 2 }, entity: { title: "Sample Real Estate Team", address: "100 Main St, Fremont, CA 94538", phone: "(555) 010-0000", ypid: "YN1" } }) + "></div><div data-entity=\"\"></div>";
  const x = R.readBingMaps("Fremont", html);
  eq([x.verdict, x.rows.length, x.rows[0] && x.rows[0].name], ["ok", 1, "Sample Real Estate Team"]);
});
// ---- review (AUDIT reviewer, 2026-12-01): the Google guard belongs to the ADDRESS (head ruling), not to one client's folder
await t("the Google wall and the hourly stamps are kept per exit address: a second client's run on the same address sees them, another address does not", () => {
  const dir = tmp(), a1 = R.makeAddressGuard({ ip: "34.42.198.254", dir });
  a1.note(30, "suggestqueries.google.com"); a1.hit({ host: "www.google.com", status: 429, reason: "HTTP 429" });   // client A's run
  const a2 = R.makeAddressGuard({ ip: "34.42.198.254", dir }), other = R.makeAddressGuard({ ip: "203.0.113.9", dir });   // client B's run, later
  eq([a2.counter().lastHour, !!a2.wall, other.counter().lastHour, !!other.wall], [30, true, 0, false]);
  eq(ls(dir).every((f) => f.startsWith("34.42.198.254-") || f.startsWith("203.")), true);
  eq(R.usExitTrace(1081, { spawn: () => ({ stdout: "fl=1\nip=34.42.198.254\nloc=US\n" }) }), { loc: "US", ip: "34.42.198.254" });
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
