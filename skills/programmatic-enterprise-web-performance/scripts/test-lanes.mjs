// Tests for lib-lanes.mjs (AUDIT-MINUTES): the run record against decision 7, the content checks, a host's stop, the lane rule of pipeline.json. Plain file test: no network, no browser.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
// LANES_UNDER_TEST points the test at a mutated copy
const L = await import(process.env.LANES_UNDER_TEST ? pathToFileURL(process.env.LANES_UNDER_TEST).href : new URL("./lib-lanes.mjs", import.meta.url).href);
const { judgeRecord, siteResultsVerdict, queryWordsVerdict, suggestVerdict, makeHost, CAPTURE_LANES, laneOf } = L;

let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const has = (list, re, m = "") => { if (!list.some((x) => re.test(x))) throw new Error(m + " no problem matches " + re + " in " + JSON.stringify(list)); };

// the run of record, Amrit 2026-11-14 20:39 to 2026-11-15 09:32 (773 min): the ids, the starts and the ends of seo-run.json, nothing else
const OLD = [
  ["doctor", "2026-11-14T20:39:43.660Z", "2026-11-14T20:39:46.806Z"],
  ["vantage", "2026-11-14T20:39:58.483Z", "2026-11-14T20:41:39.138Z"],
  ["snapshot", "2026-11-14T20:41:53.396Z", "2026-11-14T20:57:55.687Z"],
  ["psi", "2026-11-15T09:29:59.825Z", "2026-11-15T09:30:15.447Z"],
  ["crux", "2026-11-14T21:00:56.539Z", "2026-11-14T21:01:01.239Z"],
  ["checker", "2026-11-14T20:39:43.655Z", "2026-11-14T21:32:49.294Z"],
  ["intake", "2026-11-14T21:06:32.928Z", "2026-11-14T21:06:33.480Z"],
  ["approve-business", "2026-11-14T20:39:43.655Z", "2026-11-14T21:09:57.724Z"],
  ["city-centres", "2026-11-14T21:09:59.944Z", "2026-11-14T21:10:02.473Z"],
  ["seeds", "2026-11-14T21:10:07.006Z", "2026-11-14T21:10:07.807Z"],
  ["approve-seeds", "2026-11-14T20:39:43.655Z", "2026-11-14T21:14:46.856Z"],
  ["demand-bing", "2026-11-14T21:14:48.572Z", "2026-11-14T21:15:26.524Z"],
  ["search-console", "2026-11-14T21:15:29.772Z", "2026-11-14T21:15:30.466Z"],
  ["research-plan", "2026-11-14T21:15:35.841Z", "2026-11-14T21:15:37.037Z"],
  ["capture-google", "2026-11-14T20:39:43.655Z", "2026-11-15T01:06:29.139Z"],
  ["capture-bing", "2026-11-14T20:39:43.655Z", "2026-11-15T01:06:32.890Z"],
  ["capture-index", "2026-11-14T20:39:43.655Z", "2026-11-15T01:06:36.806Z"],
  ["index-import", "2026-11-15T01:06:40.752Z", "2026-11-15T01:06:41.463Z"],
  ["capture-autocomplete", "2026-11-14T20:39:43.655Z", "2026-11-15T01:19:39.427Z"],
  ["autocomplete-import", "2026-11-15T01:19:43.774Z", "2026-11-15T01:19:44.561Z"],
  ["capture-trends", "2026-11-14T20:39:43.655Z", "2026-11-15T03:42:33.237Z"],
  ["trends-import", "2026-11-15T03:42:35.538Z", "2026-11-15T03:42:36.123Z"],
  ["capture-ai", "2026-11-14T20:39:43.655Z", "2026-11-15T09:31:33.067Z"],
  ["ai-import", "2026-11-15T09:31:33.637Z", "2026-11-15T09:31:33.763Z"],
  ["research", "2026-11-15T09:32:46.989Z", "2026-11-15T09:32:48.485Z"],
  ["local-grid-plan", "2026-11-14T22:58:02.263Z", "2026-11-14T22:58:02.398Z"],
  ["capture-maps", "2026-11-14T20:39:43.655Z", "2026-11-15T05:51:32.127Z"],
  ["competitors", "2026-11-15T05:51:33.472Z", "2026-11-15T05:58:25.188Z"],
  ["approve-competitors", "2026-11-14T20:39:43.655Z", "2026-11-15T06:21:28.299Z"],
  ["authority", "2026-11-15T06:30:47.452Z", "2026-11-15T06:39:35.257Z"],
  ["authority-anchors", "2026-11-15T06:40:49.251Z", "2026-11-15T07:10:49.347Z"],
  ["authority-classify", "2026-11-15T09:32:50.127Z", "2026-11-15T09:32:50.302Z"],
  ["authority-vet", "2026-11-15T09:32:50.876Z", "2026-11-15T09:32:51.002Z"],
  ["local-grid-import", "2026-11-15T05:51:32.723Z", "2026-11-15T05:51:32.887Z"],
  ["capture-directories", "2026-11-14T20:39:43.655Z", "2026-11-15T04:21:58.385Z"],
  ["local", "2026-11-15T08:10:03.673Z", "2026-11-15T08:10:03.886Z"],
  ["capture-reputation", "2026-11-14T20:39:43.655Z", "2026-11-15T08:12:21.460Z"],
  ["reputation-import", "2026-11-15T08:12:22.030Z", "2026-11-15T08:12:22.182Z"],
  ["capture-social", "2026-11-14T20:39:43.655Z", "2026-11-15T03:42:25.822Z"],
  ["social-import", "2026-11-15T03:42:28.963Z", "2026-11-15T03:42:30.246Z"],
  ["capture-ads", "2026-11-14T20:39:43.655Z", "2026-11-15T08:10:02.420Z"],
  ["ads-import", "2026-11-15T08:10:02.989Z", "2026-11-15T08:10:03.118Z"],
];
const oldRecord = () => ({ runStartedAt: "2026-11-14T20:39:43.655Z", steps: OLD.map(([id, startedAt, endedAt]) => ({ id, startedAt, endedAt })) });
const min = (m) => new Date(Date.parse("2026-12-01T10:00:00Z") + m * 60000).toISOString();
const goodRecord = () => ({ runStartedAt: min(0), firstAnswerAt: min(6), stops: [{ host: "www.zillow.com", status: 429 }],
  lanes: { request: { startedAt: min(1), endedAt: min(9), steps: ["capture-autocomplete"] }, work: { startedAt: min(2), endedAt: min(24), steps: ["capture-bing"] }, desktop: { startedAt: min(3), endedAt: min(140), state: "done", steps: ["capture-google"] } } });

await t("the 773 min record fails decision 7: first answer after 10 min, a lane over 30 min, no lanes", () => {
  const r = judgeRecord(oldRecord());
  eq(r.ok, false);
  has(r.problems, /^first answer after [\d.]+ min, limit 10 min/);
  has(r.problems, /^the work lane took [\d.]+ min, limit 30 min/);
  has(r.problems, /^the request lane took [\d.]+ min, limit 30 min/);
  has(r.problems, /^no lanes in the record: every capture waited in one queue/);
  console.log("     " + r.problems.join("\n     "));
});
await t("a record with a first answer at 6 min, request 8 min, work 22 min, side by side, a desktop entry and a stops list passes", () => {
  const r = judgeRecord(goodRecord()); eq([r.ok, r.problems], [true, []]); eq(r.firstAnswerMin, 6); eq(r.laneMin, { request: 8, work: 22, desktop: 137 });
});
await t("the desktop queue is timed, never judged: 140 min on the desktop lane still passes", () => { const g = goodRecord(); g.lanes.desktop.endedAt = min(300); eq(judgeRecord(g).ok, true); });
await t("a first answer at 11 min fails; no firstAnswerAt fails", () => {
  const a = goodRecord(); a.firstAnswerAt = min(11); has(judgeRecord(a).problems, /^first answer after 11 min/);
  const b = goodRecord(); delete b.firstAnswerAt; has(judgeRecord(b).problems, /^no first answer/);
});
await t("a request lane of 31 min fails, a work lane of 31 min fails, 30 min passes", () => {
  const a = goodRecord(); a.lanes.request.endedAt = min(32); has(judgeRecord(a).problems, /^the request lane took 31 min/);
  const b = goodRecord(); b.lanes.work.endedAt = min(33); has(judgeRecord(b).problems, /^the work lane took 31 min/);
  const c = goodRecord(); c.lanes.work.endedAt = min(32); eq(judgeRecord(c).ok, true);
});
await t("lanes that run one after another fail: side by side is the point", () => {
  const g = goodRecord(); g.lanes.work.startedAt = min(10); g.lanes.work.endedAt = min(20); g.lanes.desktop.startedAt = min(21); g.lanes.request.startedAt = min(1); g.lanes.request.endedAt = min(9);
  has(judgeRecord(g).problems, /one after another/);
});
await t("a record with no desktop entry or no stops list fails", () => {
  const a = goodRecord(); delete a.lanes.desktop; has(judgeRecord(a).problems, /no entry/);
  const b = goodRecord(); delete b.stops; has(judgeRecord(b).problems, /no stops list/);
});

await t("the Bing site: trap: a 200 page with ten github.com results is BLOCKED, never a result", () => {
  const urls = Array.from({ length: 10 }, (_, i) => "https://github.com/user/repo" + i);
  const v = siteResultsVerdict("amritre.com", urls); eq(v.verdict, "blocked"); has([v.reason], /10 of 10 results are not on amritre\.com \(first: github\.com\)/);
});
await t("site: results on the site pass; www and sub-domains count; one stray result blocks; no result at all is none", () => {
  eq(siteResultsVerdict("amritre.com", ["https://www.amritre.com/", "https://amritre.com/about", "https://blog.amritre.com/x"]).verdict, "ok");
  eq(siteResultsVerdict("amritre.com", ["https://www.amritre.com/", "https://notamritre.com/"]).verdict, "blocked");
  eq(siteResultsVerdict("amritre.com", []).verdict, "none");
});
await t("a results page must hold the query's words; a robot page is blocked", () => {
  eq(queryWordsVerdict("homes for sale in fremont", "Homes for sale in Fremont, CA - 120 listings").verdict, "ok");
  eq(queryWordsVerdict("homes for sale in fremont", "Welcome to the weather page").verdict, "blocked");
  eq(queryWordsVerdict("homes for sale in fremont", "Our systems have detected unusual traffic from your network. homes fremont").verdict, "blocked");
});
await t("suggestions must answer the typed seed and share its words", () => {
  eq(suggestVerdict("homes in fremont", "homes in fremont", ["homes in fremont ca"]).verdict, "ok");
  eq(suggestVerdict("homes in fremont", "other seed", ["homes in fremont ca"]).verdict, "blocked");
  eq(suggestVerdict("homes in fremont", "homes in fremont", ["cheap flights"]).verdict, "blocked");
  eq(suggestVerdict("homes in fremont", "homes in fremont", []).verdict, "none");
});

const res = (status, text = "{}") => ({ status, ok: status >= 200 && status < 300, text: async () => text });
await t("a host: the first 429 stops it, is written to stops, and no later call sends a request", async () => {
  const calls = []; const stops = [];
  const h = makeHost({ host: "www.zillow.com", pauseMs: 0, stops, fetchFn: async (u, init) => { calls.push([u, init]); return calls.length === 1 ? res(200, "[1]") : res(429, "slow down"); } });
  eq((await h.get("https://x/1")).ok, true);
  const second = await h.get("https://x/2"); eq(second.stopped, true);
  const third = await h.get("https://x/3"); eq(third.stopped, true);
  eq(calls.length, 2); eq(stops.length, 1); eq([stops[0].host, stops[0].status, stops[0].reason], ["www.zillow.com", 429, "HTTP 429"]);
});
await t("a host: 403 and a robot page also stop; a JSON answer that mentions captcha does not", async () => {
  for (const [status, body, stopped] of [[403, "no", true], [200, "<html>Our systems have detected unusual traffic</html>", true], [200, "[\"captcha service\"]", false]]) {
    const h = makeHost({ host: "h", pauseMs: 0, fetchFn: async () => res(status, body) });
    eq(!!(await h.get("https://x")).stopped, stopped, status + " " + body.slice(0, 20));
  }
});
await t("a host: every fetch carries a timeout signal and a plain, true client name; the pause per host is kept", async () => {
  const seen = []; const slept = [];
  const h = makeHost({ host: "h", pauseMs: 1500, sleep: async (ms) => { slept.push(ms); }, fetchFn: async (u, init) => { seen.push(init); return res(200); } });
  await h.get("https://x/1"); await h.get("https://x/2");
  eq(seen.every((i) => i.signal instanceof AbortSignal), true); eq(/^site-audit\/\d/.test(seen[0].headers["user-agent"]), true);
  eq(slept.length, 1); eq(slept[0] > 0 && slept[0] <= 1500, true);
});
await t("a network failure is an error row, not a stop and not a crash", async () => {
  const h = makeHost({ host: "h", pauseMs: 0, fetchFn: async () => { throw new Error("timeout"); } });
  const r = await h.get("https://x"); eq([r.ok, r.status, !!r.stopped], [false, 0, false]);
});

await t("the lane table names each of the 11 capture steps as the head ruled (decision 5)", () => {
  eq(CAPTURE_LANES, { "capture-ads": ["request", "work"], "ai-ask": ["work"], "capture-autocomplete": ["request", "work", "desktop"], "capture-bing": ["work"], "capture-directories": ["work"], "capture-google": ["desktop"], "capture-index": ["work", "desktop"], "capture-maps": ["desktop", "request"], "capture-reputation": ["work"], "capture-social": ["request", "work"], "capture-trends": ["desktop"] });
  eq(laneOf("capture-ai"), "work");
});
await t("pipeline.json: every one of the 11 capture steps carries exactly its lanes, and a manifest that drops one is invalid", async () => {
  const P = await import("./lib-pipeline.mjs");
  const m = JSON.parse(fs.readFileSync(path.join(HERE, "..", "pipeline.json"), "utf8"));
  for (const [id, lanes] of Object.entries(CAPTURE_LANES)) eq(m.steps.find((s) => s.id === id)?.lane, lanes, id);
  const skillDir = path.join(HERE, "..");
  const ok = P.validateManifest(m, { skillDir, repoRoot: path.join(skillDir, "..", ".."), exists: () => true }); eq(ok.problems.filter((p) => p.rule === "lane"), []);
  const bad = JSON.parse(JSON.stringify(m)); delete bad.steps.find((s) => s.id === "capture-ads").lane;
  has(P.validateManifest(bad, { skillDir, repoRoot: path.join(skillDir, "..", ".."), exists: () => true }).problems.filter((p) => p.rule === "lane").map((p) => p.detail), /capture-ads/);
  const wrong = JSON.parse(JSON.stringify(m)); wrong.steps.find((s) => s.id === "capture-google").lane = ["request"];
  has(P.validateManifest(wrong, { skillDir, repoRoot: path.join(skillDir, "..", ".."), exists: () => true }).problems.filter((p) => p.rule === "lane").map((p) => p.detail), /capture-google/);
});

await t("one Google budget per address: 20 requests to www.google.com, then the rest goes to the desktop queue (no wall); the gap is 4 s +/-30%", async () => {
  const guard = L.makeGoogleGuard(), waits = []; let calls = 0;
  const h = makeHost({ host: "www.google.com", pauseMs: 0, fetchFn: async () => { calls++; return { status: 200, ok: true, text: async () => "{}" }; }, guard, sleep: async (ms) => { waits.push(ms); }, rand: () => 0 });
  const rs = []; for (let i = 0; i < 23; i++) rs.push(await h.get("https://www.google.com/complete/search?q=" + i));
  eq(calls, 20); eq(rs.slice(20).every((r) => r.stopped && r.budget), true); eq(guard.wall, null);
  eq(waits.slice(1).every((w) => w >= 4000 * 0.7 - 50 && w <= 4000 * 1.3), true);
  const hi = makeHost({ host: "www.google.com", pauseMs: 0, fetchFn: async () => ({ status: 200, ok: true, text: async () => "{}" }), guard: L.makeGoogleGuard(), sleep: async (ms) => { waits.push(-ms); }, rand: () => 1 });
  await hi.get("u"); await hi.get("u"); eq(Math.min(...waits.filter((w) => w < 0).map((w) => -w)) <= 5200, true);
});
await t("the first wall on any Google host stops every Google host of the address for 24 h, with no retry; a wall is written and a later run starts stopped", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gwall-")), file = path.join(dir, "google-wall.json"); let a = 0, b = 0; const stops = [];
  const guard = L.makeGoogleGuard({ file, fs });
  const ads = makeHost({ host: "adstransparency.google.com", pauseMs: 0, fetchFn: async () => { a++; return { status: 429, ok: false, text: async () => "robot" }; }, guard, stops });
  const sug = makeHost({ host: "suggestqueries.google.com", pauseMs: 0, fetchFn: async () => { b++; return { status: 200, ok: true, text: async () => "[]" }; }, guard, stops });
  const r1 = await ads.get("u"); const r2 = await sug.get("u"); const r3 = await ads.get("u");
  eq([r1.stopped, r2.stopped, r3.stopped, a, b], [true, true, true, 1, 0]);
  eq(/walled this address/.test(r2.stop.reason), true);
  const w = JSON.parse(fs.readFileSync(file, "utf8")); eq([w.host, w.status, Date.parse(w.until) - Date.now() > 23 * 3600e3], ["adstransparency.google.com", 429, true]);
  const later = L.makeGoogleGuard({ file, fs }); eq(!!later.wall, true);
  const old = L.makeGoogleGuard({ file, fs, now: () => Date.now() + 25 * 3600e3 }); eq(old.wall, null);
});
await t("a Google host cannot be built without the address's guard", () => {
  let threw = false; try { makeHost({ host: "www.google.com", fetchFn: async () => ({}) }); } catch { threw = true; } eq(threw, true);
  makeHost({ host: "www.bing.com", fetchFn: async () => ({}) });
});

// ---- head 2026-12-01 00:47: every Google host is paced 4 s +/-30% and ONE hourly counter (120) covers every Google host and the desktop queue
await t("every Google host, not only www.google.com, waits 4 s +/-30% between requests", async () => {
  const guard = L.makeGoogleGuard(), waits = []; let clock = 1e6;
  const h = makeHost({ host: "suggestqueries.google.com", pauseMs: 1500, fetchFn: async () => ({ status: 200, ok: true, text: async () => "{}" }), guard, rand: () => 0, now: () => clock, sleep: async (ms) => { waits.push(ms); } });
  await h.get("https://suggestqueries.google.com/a"); await h.get("https://suggestqueries.google.com/b");
  eq(waits.length >= 1 && waits[waits.length - 1] >= 2790 && waits[waits.length - 1] <= 2810, true, "second wait " + JSON.stringify(waits));
});
await t("the hourly counter: the 121st Google request in an hour stops, counted across hosts and the desktop queue", async () => {
  let clock = Date.now();
  const guard = L.makeGoogleGuard({ now: () => clock });
  const mk = (host) => makeHost({ host, pauseMs: 0, fetchFn: async () => ({ status: 200, ok: true, text: async () => "{}" }), guard, rand: () => 0, now: () => new Date(clock).toISOString(), sleep: async () => {} });
  const a = mk("suggestqueries.google.com"), b = mk("adstransparency.google.com");
  guard.note(20, "desktop");
  for (let i = 0; i < 50; i++) await a.get("https://suggestqueries.google.com/" + i);
  for (let i = 0; i < 50; i++) await b.get("https://adstransparency.google.com/" + i);
  eq(guard.counter().lastHour, 120);
  const r = await a.get("https://suggestqueries.google.com/x");
  eq(r.stopped, true); eq(r.hourly, true); eq(guard.wall, null, "a budget stop is not a wall");
});
await t("requests older than an hour do not count; the counter is in the record shape", async () => {
  let clock = Date.now();
  const guard = L.makeGoogleGuard({ now: () => clock });
  guard.note(120, "desktop"); clock += 61 * 60000;
  eq(guard.counter().lastHour, 0);
  const c = guard.counter(); eq([typeof c.lastHour, typeof c.perRun, c.hourMax, c.byHost && typeof c.byHost], ["number", "number", 120, "object"]);
});
await t("the hourly stamps are kept in a file, so a second run in the same hour starts with them", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lanes-")), "hour.json");
  const g1 = L.makeGoogleGuard({ hourFile: file, fs }); g1.note(7, "desktop");
  eq(L.makeGoogleGuard({ hourFile: file, fs }).counter().lastHour, 7);
});

// ---- head 2026-12-01 00:50: ONE client name in every request of the lane, never a library's default
await t("every request leaves with the one client name site-audit/<version>; a caller cannot replace it", async () => {
  const seen = [];
  const f = async (u, init) => { seen.push(init.headers["user-agent"]); return { status: 200, ok: true, text: async () => "{}" }; };
  const h = makeHost({ host: "www.bing.com", pauseMs: 0, fetchFn: f, sleep: async () => {} });
  await h.get("https://www.bing.com/a"); await h.get("https://www.bing.com/b", { headers: { "user-agent": "Mozilla/5.0 Chrome" } }); await h.get("https://www.bing.com/c", { headers: { "User-Agent": "curl/8" } });
  eq(seen, ["site-audit/1.0", "site-audit/1.0", "site-audit/1.0"]);
  eq(L.CLIENT_NAME, "site-audit/1.0");
});
// ---- head 2026-12-01 00:59 (owner M373): the desktop queue is only Gemini, then Google Trends; Google results and the Google site: check wait for RESULTS-READER
await t("the desktop queue is only Google Trends (owner M380: no assistant is asked a search phrase); Google results and the site: check are NOT in it", () => {
  eq(L.DESKTOP_QUEUE, ["capture-trends"]);
  eq(L.WAITS_RESULTS_READER, ["capture-google", "capture-index"]);
});
// ---- send-back 2 (2026-12-01): a step that ended on its time bound is not done; the first answer then is NOT MET, never a time
const T0 = "2026-12-01T10:00:00.000Z", at = (m) => new Date(Date.parse(T0) + m * 60000).toISOString();
const goodRec = () => ({ runStartedAt: T0, firstAnswerAt: at(8), steps: [{ id: "snapshot", startedAt: T0, endedAt: at(8), exit: 0 }, { id: "research-plan", startedAt: T0, endedAt: at(1), exit: 0 }], stops: [], lanes: { request: { startedAt: at(8), endedAt: at(18) }, work: { startedAt: at(8), endedAt: at(30) }, desktop: { startedAt: at(1), endedAt: at(2), state: "NOT RUN" } } });
await t("a snapshot that ended on its 9-min bound is not a first answer: NOT MET, no minutes", () => {
  eq(judgeRecord(goodRec()).ok, true, "control");
  const r = goodRec(); r.steps[0].endedOnBound = true; r.steps[0].endedAt = at(9);
  const j = judgeRecord(r); has(j.problems, /first answer NOT MET.*snapshot.*bound/); eq(j.firstAnswerMin, null); eq(j.ok, false);
});
await t("a lane that ended on its 30-min bound is not done", () => {
  const r = goodRec(); r.lanes.request.endedOnBound = true;
  has(judgeRecord(r).problems, /request lane ended on its .*bound/);
});
// ---- review (AUDIT reviewer, 2026-12-01): a redirect to Google's /sorry/ page is a robot wall, not an error row (curl does not follow redirects)
await t("a Google host that answers 302 to /sorry/ is a wall: it stops every Google host of the address; a 302 to a channel page is not", async () => {
  const sorry = '<HTML><HEAD><TITLE>302 Moved</TITLE></HEAD><BODY><A HREF="https://www.google.com/sorry/index?continue=https://www.google.com/complete/search">here</A>.</BODY></HTML>';
  const guard = L.makeGoogleGuard(), stops = []; let n2 = 0;
  const h = makeHost({ host: "www.google.com", pauseMs: 0, fetchFn: async () => { n2++; return { status: 302, ok: false, text: async () => sorry }; }, guard, stops, sleep: async () => {}, rand: () => 0 });
  const a = await h.get("https://www.google.com/complete/search?q=a"), b = await h.get("https://www.google.com/complete/search?q=b");
  eq([a.stopped, b.stopped, n2, stops.length, !!guard.wall], [true, true, 1, 1, true]);
  const yg = L.makeGoogleGuard(), yt = makeHost({ host: "www.youtube.com", pauseMs: 0, fetchFn: async () => ({ status: 301, ok: false, text: async () => '<A HREF="https://www.youtube.com/@x">moved</A>' }), guard: yg, sleep: async () => {}, rand: () => 0 });
  const c = await yt.get("https://www.youtube.com/c/x"); eq([!!c.stopped, yg.wall], [false, null]);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
