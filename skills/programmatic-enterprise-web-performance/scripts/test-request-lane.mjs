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
await t("Bing Maps reader: a list passes only when a business address names the asked city; wrong or empty lists are never read", async () => {
  const ent = (o) => 'data-entity="' + JSON.stringify(o).replace(/"/g, "&quot;") + '"';
  const html = "<div " + ent({ title: "Sample Realty", address: "1 Main St, Fremont, CA 94536", phone: "5105550100", website: "https://a.example" }) + "></div><div " + ent({ title: "Other Co", address: "9 Elm, Austin, TX" }) + "></div>";
  const ok = R.readBingMaps("Fremont", html); eq([ok.verdict, ok.rows.length, ok.rows[0].name], ["ok", 1, "Sample Realty"]);
  eq(R.readBingMaps("Fremont", "<html>{\"Entities\":[]}</html>").verdict, "blocked");
  eq(R.readBingMaps("Fremont", "<div " + ent({ title: "Other Co", address: "9 Elm, Austin, TX" }) + "></div>").verdict, "blocked");
});
await t("no script of this lane names a Google results page, a paid API or an address outside the public ones the pages call", () => {
  const src = fs.readFileSync(path.join(HERE, "request-lane.mjs"), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const urls = [...src.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0].replace(/^https?:\/\//, ""));
  const ok = new Set(["www.youtube.com", "www.cloudflare.com", "www.bing.com", "suggestqueries.google.com", "www.google.com"]);   // the suggest requests (owner 2026-12-12 16:52) and the overlaybfpr request of master (NETR2); EXEMPT in lib-browse-guard.mjs
  eq(urls.filter((u) => !ok.has(u)), []);
  eq(/google\.com\/search|bing\.com\/search|api\.openai|serpapi|dataforseo/i.test(src), false);
  eq((src.match(/AbortSignal\.timeout/g) || []).length, 0);   // the timeout lives in lib-lanes makeHost: the lane has no bare fetch
  eq(/\bfetch\(/.test(src), false);
  eq(/mk\("www\.zillow|"www\.zillow\.com": 4000/.test(src.replace(/PAUSE = \{[^}]*\}/, "")), false);
});

await t("a Google host cannot be built without the address's guard; the guard is shared", () => {
  let threw = false; try { makeHost({ host: "adstransparency.google.com", fetchFn: async () => res(200, "{}") }); } catch { threw = true; }
  eq(threw, true);
  makeHost({ host: "www.bing.com", fetchFn: async () => res(200, "{}") });   // a non-Google host needs none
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

await t("station rows: two stations of a fake run give two rows with ms, phrases and walls; a walled station shows blocked (BROWSE-TIMING2)", async () => {
  let clock = Date.parse("2026-01-01T00:00:00.000Z"); const now = () => clock, stops = [], rows = [];
  const a = await R.runStation("bing suggestions", async () => { clock += 4000; return { asked: 3, wrote: 3 }; }, { now, stops }); rows.push(a.row);
  const b = await R.runStation("google suggestions", async () => { clock += 2500; stops.push({ host: "google", reason: "a robot page" }); return { asked: 2, wrote: 0 }; }, { now, stops }); rows.push(b.row);
  eq(a.result, { asked: 3, wrote: 3 });
  eq(rows, [
    { station: "bing suggestions", phrases: 3, started: "2026-01-01T00:00:00.000Z", ended: "2026-01-01T00:00:04.000Z", ms: 4000, walls: 0, exit: 0, blocked: false },
    { station: "google suggestions", phrases: 2, started: "2026-01-01T00:00:04.000Z", ended: "2026-01-01T00:00:06.500Z", ms: 2500, walls: 1, exit: 0, blocked: true }]);
});
await t("a station that throws still leaves a row: exit 1, blocked, and the error is passed on as a result", async () => {
  let clock = 0; const x = await R.runStation("ads", async () => { clock += 10; throw new Error("tab failed"); }, { now: () => clock, stops: [] });
  eq([x.row.exit, x.row.blocked, x.row.ms, x.row.phrases], [1, true, 10, 0]); eq(x.error, "tab failed");
});
await t("the lane file written by main carries the stations list", () => {
  const src = fs.readFileSync(path.join(HERE, "request-lane.mjs"), "utf8");
  eq(/stations/.test(src.split("\n").filter((l) => /writeFileSync|wr\(path\.join\(ctx\.pewp, "lanes"/.test(l)).join("\n")), true);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
