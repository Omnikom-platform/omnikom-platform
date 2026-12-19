// Tests for vantage.mjs (work order 43). No network and no browser: pure functions and a temp VANTAGE_HOME.
// Run: node test-vantage.mjs   Mutants: node test-vantage.mjs --mutants (runs mutants-vantage.mjs) (each patches a temp copy of vantage.mjs, must go red; VANTAGE_UNDER_TEST points here)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, spawn } from "node:child_process";
import http from "node:http";
import { createHash } from "node:crypto";
import { EXPR_READY, EXPR_LOC, EXPR_BOX, EXPR_BOXVALUE } from "./lib-reach-engine.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const target = process.env.VANTAGE_UNDER_TEST || path.join(here, "vantage.mjs");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "vantage-test-"));
process.env.VANTAGE_HOME = home;
const V = await import(pathToFileURL(target).href + `?t=${Date.now()}`);

let fails = 0, n = 0;
const pending = [];
const t = (name, fn) => { n++; pending.push((async () => { try { await fn(); console.log(`ok   ${name}`); } catch (e) { fails++; console.log(`FAIL ${name}: ${e.message}`); } })()); };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
const throws = (fn, re) => { try { fn(); } catch (e) { if (!re.test(e.message)) throw new Error(`wrong error: ${e.message}`); return; } throw new Error("did not throw"); };

t("the profile folder is ours, under the vantage home", () => {
  eq(path.basename(V.profileDir()), "omnikom-us-vantage");
  eq(V.assertOwnProfile(V.profileDir()), path.resolve(V.profileDir()));
});
t("the profile is never the owner's default Edge or Chrome profile", () => {
  throws(() => V.assertOwnProfile("C:/Users/x/AppData/Local/Microsoft/Edge/User Data/Default"), /must be named|own profile/);
  throws(() => V.assertOwnProfile("C:/Users/x/AppData/Local/Microsoft/Edge/User Data/omnikom-us-vantage"), /own profile tree/);
  throws(() => V.assertOwnProfile("C:/Users/x/AppData/Local/Google/Chrome/omnikom-us-vantage"), /own profile tree/);
  throws(() => V.assertOwnProfile("D:/elsewhere/other-profile"), /must be named/);
});
t("gap refusal: 45 s between pages of one engine, the other engine is free", () => {
  const now = 1_000_000;
  const st = { last: { google: now - 10_000 } };
  eq(V.gapRemaining(st, "google", now), 35_000);
  eq(V.gapRemaining(st, "bing", now), 0);
  eq(V.gapRemaining(st, "google", now - 10_000 + 45_000), 0);
  eq(V.gapRemaining({}, "google", now), 0);
});
t("a robot-check page is recognised by address or text", () => {
  eq(V.looksLikeRobotCheck("https://www.google.com/sorry/index?continue=x", ""), true);
  eq(V.looksLikeRobotCheck("https://www.google.com/search?q=x", "Our systems have detected unusual traffic from your computer network"), true);
  eq(V.looksLikeRobotCheck("https://www.bing.com/search?q=x", "Please solve this CAPTCHA"), true);
  eq(V.looksLikeRobotCheck("https://www.google.com/search?q=business+loans", "Business loans - Sacramento"), false);
});
t("the footer reads Sacramento or California, never Egypt", () => {
  eq(V.footerIsSacramento("Sacramento, California From your Internet address"), true);
  eq(V.footerIsSacramento("Egypt Use precise location Learn more"), false);
  eq(V.footerIsSacramento(""), false);
  eq(V.footerIsSacramento(null), false);
});
t("the geolocation read-back must be Sacramento", () => {
  eq(V.geoReadsBack({ lat: 38.5816, lon: -121.4944, accuracy: 100 }), true);
  eq(V.geoReadsBack({ lat: 30.0444, lon: 31.2357 }), false, "Cairo");
  eq(V.geoReadsBack({ error: "denied" }), false);
  eq(V.geoReadsBack(null), false);
});
t("docStatusTracker reads the main document status from CDP Network events and ignores other sessions and iframes", () => {
  const sid = "S1", tr = V.docStatusTracker();
  tr.onEvent({ sessionId: "other", method: "Network.responseReceived", params: { type: "Document", frameId: "F", response: { status: 200 } } }, sid);
  eq(tr.status(), null, "another session is ignored");
  tr.onEvent({ sessionId: sid, method: "Network.responseReceived", params: { type: "Document", frameId: "MAIN", requestId: "r1", response: { status: 200 } } }, sid);
  eq([tr.status(), tr.requestId()], [200, "r1"], "the main document fixes the frame and its status");
  tr.onEvent({ sessionId: sid, method: "Network.responseReceived", params: { type: "Document", frameId: "IFRAME", response: { status: 403 } } }, sid);
  eq(tr.status(), 200, "a challenge iframe document does not change the main status");
  tr.onEvent({ sessionId: sid, method: "Network.responseReceived", params: { type: "XHR", frameId: "MAIN", response: { status: 500 } } }, sid);
  eq(tr.status(), 200, "a non-document response is ignored");
  tr.onEvent({ sessionId: sid, method: "Network.responseReceived", params: { type: "Document", frameId: "MAIN", requestId: "r2", response: { status: 429 } } }, sid);
  eq([tr.status(), tr.requestId()], [429, "r2"], "a reload of the main frame updates the status");
});
t("main exits 2 on a usage error and 4 while no browser runs (status)", () => {
  const r = spawnSync(process.execPath, [target, "frobnicate"], { encoding: "utf8", env: process.env, timeout: 30_000 });
  eq(r.status, 2);
  const r2 = spawnSync(process.execPath, [target, "status"], { encoding: "utf8", env: process.env, timeout: 60_000 });
  eq(r2.status, 4);
  eq(r2.stdout.trim().split("\n").pop(), "SKIPPED: no allowed US egress", "last line");
});
t("stop is idempotent: exit 0 when nothing runs, and status is 4 after it", () => {
  const r = spawnSync(process.execPath, [target, "stop"], { encoding: "utf8", env: process.env, timeout: 60_000 });
  eq(r.status, 0);
  eq(/nothing was running/.test(r.stdout), true);
  const r2 = spawnSync(process.execPath, [target, "status"], { encoding: "utf8", env: process.env, timeout: 60_000 });
  eq(r2.status, 4);
  eq(r2.stdout.trim().split("\n").pop(), "SKIPPED: no allowed US egress", "last line");
});

const cap = (h, ...args) => spawnSync(process.execPath, [target, "capture", ...args], { encoding: "utf8", env: { ...process.env, VANTAGE_HOME: h }, timeout: 60_000 });
// stops: { google: {...}, bing: {...} }, one file per engine
const tmpHome = (state, stops = {}) => { const h = fs.mkdtempSync(path.join(os.tmpdir(), "vantage-cap-")); if (state) fs.writeFileSync(path.join(h, "state.json"), JSON.stringify(state)); for (const [e, s] of Object.entries(stops)) { fs.mkdirSync(path.join(h, "stops"), { recursive: true }); fs.writeFileSync(path.join(h, "stops", `${e}.json`), JSON.stringify({ engine: e, hosts: [`${e}.com`], ...s })); } return h; };
const STOP_G = { until: new Date(Date.now() + 3600_000).toISOString(), reason: "robot check on google", setBy: "test", setAt: new Date().toISOString(), evidence: null };
const lastLine = (r) => r.stdout.trim().split("\n").pop();
const G = "https://www.google.com/search?q=business+loans";
const verified = { verified: { ok: true, at: new Date().toISOString(), egressCountry: "EG" } };

t("capture refuses a perplexity.ai address before anything else (exit 1, one REFUSED line, no browser looked for, no file written)", () => {
  const h = tmpHome(verified), out = path.join(h, "p.json"), before = fs.readdirSync(h).sort();
  const r = cap(h, "https://www.perplexity.ai/search?q=business+loans", "--out", out), lines = r.stdout.trim().split("\n");
  eq(r.status, 1, r.stdout + r.stderr);
  eq(lines.length, 1, r.stdout);
  eq(/^REFUSED: /.test(lines[0]) && /Perplexity/.test(lines[0]) && /terms/i.test(lines[0]), true, r.stdout);
  eq(/no vantage browser|BLOCKED/.test(r.stdout), false, "it must refuse before it looks for a browser");
  eq([fs.existsSync(out), fs.readdirSync(h).sort()], [false, before], "no file written, no stop or gap file touched");
  const h2 = tmpHome({}, {}), r2 = cap(h2, "https://perplexity.ai/search?q=a", "--out", path.join(h2, "p.json"));
  eq([r2.status, /^REFUSED: /.test(lastLine(r2))], [1, true], "also with no state at all and the bare host");
});
t("capture usage: no address, a non-search host, a non-json out are exit 2", () => {
  const h = tmpHome(verified);
  eq(cap(h).status, 2); eq(cap(h, "https://example.com/?q=x", "--out", "x.json").status, 2); eq(cap(h, G, "--out", "x.txt").status, 2);
});
t("capture refuses inside the 45 s gap (exit 3) and names the wait", () => {
  const h = tmpHome({ ...verified, last: { google: Date.now() - 5000 } });
  const r = cap(h, G, "--out", path.join(h, "x.json"));
  eq(r.status, 3); eq(/gap: \d+ s left/.test(r.stdout), true, r.stdout); eq(/^BLOCKED: .* \| unblocks: .*/.test(lastLine(r)), true);
});
t("the gap is per engine: a Bing page is not refused for a Google page's gap (it reaches the browser check)", () => {
  const h = tmpHome({ ...verified, last: { google: Date.now() - 5000 } });
  const r = cap(h, "https://www.bing.com/search?q=business+loans", "--out", path.join(h, "x.json"));
  eq(r.status, 3); eq(/no vantage browser running/.test(r.stdout), true, r.stdout);
});
t("override 2026-12-02: a stale stop fixture never refuses a capture — stops are gone, walls recover in-place", () => {
  const h = tmpHome(verified, { google: STOP_G });
  eq(V.captureRefusal(h, "google"), null, "a stop file must NOT block: no 24 h stop exists any more");
  eq(typeof V.writeStop, "undefined", "writeStop export is removed");
  eq(typeof V.activeStop, "undefined", "activeStop export is removed");
});
t("hosts other than Google and Bing need no Sacramento proof, only the browser", () => {
  const h = tmpHome({});
  for (const e of ["chatgpt", "perplexity", "copilot", "linkedin", "facebook", "reddit", "bbb", "trustpilot"]) eq(V.captureRefusal(h, e), null, e);
  eq(V.captureRefusal(h, "google") !== null, true, "google still needs the verified vantage");
  eq(V.captureRefusal(h, "bing") !== null, true, "bing too");
});
t("capture refuses when the vantage is not verified (exit 3)", () => {
  const r = cap(tmpHome({}), G, "--out", "x.json");
  eq(r.status, 3); eq(/not verified/.test(r.stdout), true, r.stdout);
});
t("capture adds the locale parameters only when the agent left them out", () => {
  eq(V.withLocale("https://www.google.com/search?q=a"), "https://www.google.com/search?q=a&gl=us&hl=en");
  eq(V.withLocale("https://www.google.com/search?q=a&gl=ca&hl=fr"), "https://www.google.com/search?q=a&gl=ca&hl=fr");
  eq(V.withLocale("https://www.bing.com/search?q=a"), "https://www.bing.com/search?q=a&cc=US&setlang=en-US");
});
t("the capture shape records the vantage: method, egress country, footer, gl, hl, date", () => {
  const now = new Date("2026-11-11T10:00:00Z");
  const r = V.vantageRecord({ state: { egress: "none", verified: { ok: true, egressCountry: "EG" } }, footer: "Sacramento, California", url: "https://www.google.com/search?q=a&gl=us&hl=en", now });
  eq(r, { method: "geolocation override (CDP, Sacramento)", egressCountry: "EG", footer: "Sacramento, California", footerLocation: "Sacramento, California", gl: "us", hl: "en", date: "2026-11-11T10:00:00.000Z" });
  const b = V.vantageRecord({ state: { egress: "codespace", verified: { ok: true, egressCountry: "US" } }, footer: "x", url: "https://www.bing.com/search?q=a&cc=US&setlang=en-US", now });
  eq([b.method.includes("codespace egress"), b.gl, b.hl, b.egressCountry], [true, "US", "en-US", "US"]);
});

// A fake page on a fake clock: its text changes at given times, then stops. No real waiting.
const fakePage = (script) => { let clock = 0; const text = () => { let cur = ""; for (const [at, t] of script) if (clock >= at) cur = t; return cur; }; return { now: () => clock, sleep: async (ms) => { clock += ms; }, read: async () => text(), clockNow: () => clock }; };

t("settle: text that changes and then stops is saved 5 s after the last change", async () => {
  const pg = fakePage([[0, "Thinking"], [2000, "Thinking. Business loans are"], [6000, "Business loans are funds a lender provides to a company."]]);
  const r = await V.settle(pg.read, { now: pg.now, sleep: pg.sleep });
  eq(r.text, "Business loans are funds a lender provides to a company.");
  eq([r.settled, r.capped, r.waitedMs], [true, false, 11000], "last change at 6 s + 5 s quiet");
});
t("settle: text that never stops changing ends at the 90 s cap, not settled", async () => {
  const script = []; for (let i = 0; i < 200; i++) script.push([i * 1000, `word ${i}`]);
  const pg = fakePage(script);
  const r = await V.settle(pg.read, { now: pg.now, sleep: pg.sleep });
  eq([r.settled, r.capped, r.waitedMs], [false, true, 90_000]);
});
t("settle: an answer that has not started streaming is not settled (ready gate)", async () => {
  const pg = fakePage([[0, ""], [12_000, "The answer begins here and goes on for a while."]]);
  const r = await V.settle(pg.read, { now: pg.now, sleep: pg.sleep, ready: (x) => x.length >= 40 });
  eq(r.text, "The answer begins here and goes on for a while.");
  eq([r.settled, r.waitedMs], [true, 17_000]);
});
t("settle: a text that never appears is capped, not called settled", async () => {
  const pg = fakePage([[0, ""]]);
  const r = await V.settle(pg.read, { now: pg.now, sleep: pg.sleep, ready: (x) => x.length >= 40 });
  eq([r.settled, r.capped, r.text], [false, true, ""]);
});
t("AI engines get a 60 s gap per host, Google and Bing keep 45 s", () => {
  const now = 1_000_000, st = { last: { chatgpt: now - 50_000, google: now - 50_000, perplexity: now - 10_000 } };
  eq(V.gapRemaining(st, "chatgpt", now), 10_000, "60 s");
  eq(V.gapRemaining(st, "google", now), 0, "45 s");
  eq(V.gapRemaining(st, "perplexity", now), 50_000);
  eq(V.gapRemaining(st, "copilot", now), 0, "another host is free");
});
t("the engine is read from the host: google, bing, chatgpt, perplexity, copilot", () => {
  eq(["https://www.google.com/search?q=a", "https://www.bing.com/search?q=a", "https://chatgpt.com/?q=a", "https://www.perplexity.ai/search?q=a", "https://copilot.microsoft.com/?q=a", "https://example.com/?q=a",
    "https://www.linkedin.com/company/x", "https://www.facebook.com/x", "https://www.reddit.com/r/x", "https://www.bbb.org/us/ca/x", "https://www.trustpilot.com/review/x", "https://maps.google.com/", "https://evil-google.com.example/"].map(V.engineOf),
  ["google", "bing", "chatgpt", "perplexity", "copilot", null, "linkedin", "facebook", "reddit", "bbb", "trustpilot", "google", null]);
});
t("a sign-in wall or CAPTCHA on an AI page is a wall; an answer that mentions them is not", () => {
  eq(V.aiWallReason("https://chatgpt.com/auth/login", "", 0), "redirected to a sign-in page");
  eq(V.aiWallReason("https://chatgpt.com/", "Log in or sign up to continue", 0), "sign-in wall");
  eq(V.aiWallReason("https://www.perplexity.ai/search?q=a", "Just a moment... Verify you are human", 0), "bot wall or CAPTCHA");
  eq(V.aiWallReason("https://copilot.microsoft.com/", "Please sign in", 0), "sign-in wall");
  eq(V.aiWallReason("https://chatgpt.com/", "Log in  Sign up  What can I help with?", 0), null, "buttons alone are not a wall");
  eq(V.aiWallReason("https://chatgpt.com/", "To solve a CAPTCHA you click the boxes. Sign in to continue is a common phrase.", 200), null, "an answer is not a wall");
});

// --- start's footer proof and the status that trusts it (work order 43, the head's design: status loads no Google page) ---
const NOWP = Date.parse("2026-11-11T10:00:00Z");
const goodProof = { ok: true, at: "2026-11-11T09:00:00.000Z", session: "s1", query: "coffee", footerLocation: "Sacramento, California" };
t("footer proof: usable only when it exists, passed, is from this session and is under 12 h old", () => {
  eq(V.footerProofReason({ session: "s1", footerProof: goodProof }, NOWP), null);
  eq(/has not read/.test(V.footerProofReason({ session: "s1" }, NOWP)), true, "none yet");
  eq(/another browser session/.test(V.footerProofReason({ session: "s2", footerProof: goodProof }, NOWP)), true, "other session");
  eq(/another browser session/.test(V.footerProofReason({ footerProof: goodProof }, NOWP)), true, "no session at all");
  eq(/failed: no location/.test(V.footerProofReason({ session: "s1", footerProof: { ...goodProof, ok: false, why: "no location line found" } }, NOWP)), true, "a failed proof");
  eq(/older than 12 hours/.test(V.footerProofReason({ session: "s1", footerProof: goodProof }, NOWP + 12 * 3600_000)), true, "just over 12 h");
  eq(V.footerProofReason({ session: "s1", footerProof: { ...goodProof, at: "2026-11-11T10:00:00.000Z" } }, NOWP + 12 * 3600_000), null, "exactly 12 h still holds");
});
t("footer verdict: Sacramento or California passes; Egypt, another city or nothing fails with the text quoted", () => {
  eq(V.footerVerdict("Sacramento, California").ok, true); eq(V.footerVerdict("Sacramento, CA").ok, true);
  const eg = V.footerVerdict("Egypt"); eq([eg.ok, /"Egypt"/.test(eg.why)], [false, true]);
  eq(V.footerVerdict("Giza, Giza Governorate").ok, false); eq(V.footerVerdict(null).ok, false); eq(/no location line/.test(V.footerVerdict(null).why), true);
});
t("footer location is the place name before Google's own wording (SYNTHETIC strings: no live results page was ever read)", () => {
  eq(V.footerLocationOf("Sacramento, California From your Internet address Use precise location Learn more Help Send feedback Privacy Terms"), "Sacramento, California");
  eq(V.footerLocationOf("Sacramento, California - Using precise location - Update location"), "Sacramento, California");
  eq(V.footerLocationOf("Egypt Based on your past activity Update location Help Privacy Terms"), "Egypt");
  eq(V.footerLocationOf("Results are personalized - Try without personalization Update location Help Send feedback Privacy Terms"), null, "no place named");
  eq(V.footerLocationOf("Advertising Business How Search works Build, create, and do more with AI tools from Google Privacy Terms Settings".repeat(2)), null, "the home page footer is not a location");
  eq(V.footerLocationOf(""), null);
});
t("start --egress codespace is BLOCKED with the quoted terms and what unblocks it (exit 3); a bad --egress is exit 2", () => {
  const h = tmpHome({});
  const r = spawnSync(process.execPath, [target, "start", "--egress", "codespace"], { encoding: "utf8", env: { ...process.env, VANTAGE_HOME: h }, timeout: 60_000 });
  eq(r.status, 3); eq(/unrelated to the development or testing of the software project/.test(r.stdout), true, r.stdout); eq(/\| unblocks: a US egress we are permitted to use/.test(lastLine(r)), true, lastLine(r));
  eq(spawnSync(process.execPath, [target, "start", "--egress", "vpn"], { encoding: "utf8", env: { ...process.env, VANTAGE_HOME: h }, timeout: 60_000 }).status, 2);
});
t("other hosts keep a 60 s gap each", () => {
  const now = 1_000_000, st = { last: { linkedin: now - 50_000, reddit: now - 70_000 } };
  eq([V.gapRemaining(st, "linkedin", now), V.gapRemaining(st, "reddit", now), V.gapRemaining(st, "bbb", now)], [10_000, 0, 0]);
});
t("a wall on another host: a sign-in redirect or a CAPTCHA at the top; a page that only mentions them is fine", () => {
  eq(V.pageWallReason("https://www.linkedin.com/authwall?trk=x", "Join LinkedIn"), "redirected to a sign-in page");
  eq(V.pageWallReason("https://www.facebook.com/login/?next=x", ""), "redirected to a sign-in page");
  eq(V.pageWallReason("https://www.reddit.com/r/x", "Verify you are human to continue"), "bot wall or CAPTCHA");
  eq(V.pageWallReason("https://www.trustpilot.com/review/x", "Reviews of Paragon. ".repeat(100) + "captcha"), null, "far down the page is not a wall");
  eq(V.pageWallReason("https://www.bbb.org/us/ca/sacramento/profile/x", "BBB Business Profile"), null);
});
t("a capture's own footer location is recorded for Google and absent for other hosts", () => {
  const g = V.vantageRecord({ state: {}, footer: "Sacramento, California From your Internet address Update location", url: "https://www.google.com/search?q=a&gl=us&hl=en" });
  eq(g.footerLocation, "Sacramento, California");
  eq(V.vantageRecord({ state: {}, footer: null, url: "https://chatgpt.com/?q=a" }).footerLocation, null);
});

// ---- national client: the US exit (VANTAGE-US-EXIT). No network: the trace is a file (VANTAGE_TRACE_FILE) or an injected function.
const NAT_WORDS = "national US reading, not city-local";
const mkPewp = (business) => { const p = fs.mkdtempSync(path.join(os.tmpdir(), "vantage-pewp-")); if (business) fs.writeFileSync(path.join(p, "business.json"), JSON.stringify(business)); return p; };
const natBiz = { name: "Test Widgets Co" };
const cityBiz = { name: "Test Dental", locations: [{ name: "Riverton", address: "1 Main St, Riverton, WY 82501" }] };
const traceOf = (loc) => "fl=1\nip=203.0.113.77\nloc=" + loc + "\nts=1\n";
const statusRun = (pewp, trace, h = fs.mkdtempSync(path.join(os.tmpdir(), "vantage-nh-"))) => {
  const env = { ...process.env, VANTAGE_HOME: h }; delete env.VANTAGE_TRACE_FILE;
  if (trace !== undefined) { const f = path.join(h, "trace.txt"); fs.writeFileSync(f, trace); env.VANTAGE_TRACE_FILE = f; }
  return spawnSync(process.execPath, [target, "status", ...(pewp ? ["--pewp", pewp] : [])], { encoding: "utf8", env, timeout: 60_000 });
};
const lines = (r) => r.stdout.trim().split("\n");
const vj = (p) => JSON.parse(fs.readFileSync(path.join(p, "vantage.json"), "utf8"));
t("national client, trace loc=US: exit 0, vantage.json reading national with the words", () => {
  const p = mkPewp(natBiz); const r = statusRun(p, traceOf("US"));
  eq(r.status, 0, "exit"); const j = vj(p);
  eq(j.reading, "national"); eq(j.exit, { country: "US" }); eq(j.words, NAT_WORDS);
});
t("national client, trace loc=EG: exit 4, the line before the last names loc=EG and omnikom tunnels status, the last line is SKIPPED", () => {
  const r = statusRun(mkPewp(natBiz), traceOf("EG")); const l = lines(r);
  eq(r.status, 4, "exit"); eq(l[l.length - 1], "SKIPPED: no allowed US egress");
  eq(/loc=EG, not US/.test(l[l.length - 2]) && /omnikom tunnels status/.test(l[l.length - 2]), true, "hint " + l[l.length - 2]);
});
t("city client with loc=US: still the city gate, exit 4, no national reading", () => {
  const p = mkPewp(cityBiz); const r = statusRun(p, traceOf("US"));
  eq(r.status, 4, "exit"); eq(/no vantage browser running/.test(r.stdout), true, "city gate"); eq(r.stdout.includes(NAT_WORDS), false); eq(vj(p).reading ?? null, null);
});
t("state-only client (knownPlaces not empty, no city): not national, the city gate", () => {
  const p = mkPewp({ name: "Test Roofing Co", rankTracking: { locations: ["California"] } }); const r = statusRun(p, traceOf("US"));
  eq(r.status, 4, "exit"); eq(/no vantage browser running/.test(r.stdout), true, "city gate"); eq(r.stdout.includes(NAT_WORDS), false);
});
t("no business.json and no --pewp: the city gate", () => {
  const r1 = statusRun(mkPewp(null), traceOf("US")); const r2 = statusRun(null, traceOf("US"));
  for (const r of [r1, r2]) { eq(r.status, 4, "exit"); eq(/no vantage browser running/.test(r.stdout), true, "city gate"); }
});
t("the status line and vantage.json carry the national words and never an IP address", () => {
  const p = mkPewp(natBiz); const r = statusRun(p, traceOf("US"));
  eq(r.stdout.includes(NAT_WORDS), true, "status line");
  eq(/203\.0\.113\.77/.test(r.stdout) || /203\.0\.113\.77/.test(fs.readFileSync(path.join(p, "vantage.json"), "utf8")), false, "no ip");
});
t("tunnel down (empty trace file): exit 4, the start-it line is there, the last line is SKIPPED", () => {
  const r = statusRun(mkPewp(natBiz), ""); const l = lines(r);
  eq(r.status, 4, "exit"); eq(l[l.length - 1], "SKIPPED: no allowed US egress");
  eq(/no answer from the US exit at 127\.0\.0\.1:1081; start it with: omnikom tunnels on/.test(l[l.length - 2]), true, "hint " + l[l.length - 2]);
});
t("the seam is marked: trace-file source and the TEST SEAM line (last on a pass); the real branch carries neither", () => {
  const p = mkPewp(natBiz); const r = statusRun(p, traceOf("US")); const l = lines(r);
  eq(vj(p).source, "trace-file"); eq(l[l.length - 1], "TEST SEAM: the trace was read from a file");
  const real = V.readUsExit({ curl: () => traceOf("US"), env: {} });
  eq(real.source, "exit"); eq(real.loc, "US");
  eq(V.readUsExit({ curl: () => { throw new Error("curl must not run"); }, env: { VANTAGE_TRACE_FILE: path.join(os.tmpdir(), "no-such-trace-file") } }).source, "trace-file");
  const q = mkPewp(natBiz); const rr = statusRun(q, traceOf("EG")); const ll = lines(rr);
  eq(ll[ll.length - 1], "SKIPPED: no allowed US egress"); eq(ll.some((x) => x.startsWith("TEST SEAM:")), true, "seam on a fail too");
  eq(ll.findIndex((x) => x.startsWith("TEST SEAM:")) < ll.findIndex((x) => /loc=EG/.test(x)), true, "seam before the hint");
});
t("the home state stays: a national pass never opens a capture and never touches a verified record", () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), "vantage-nh-")); const p = mkPewp(natBiz);
  statusRun(p, traceOf("US"), h);
  eq(V.captureRefusal(h, "google") instanceof Error, true, "still refuses");
  const rec = { verified: { ok: true, at: "2026-11-11T09:00:00.000Z", egressCountry: "EG", footer: null, footerLocation: null } };
  fs.writeFileSync(path.join(h, "state.json"), JSON.stringify(rec)); const before = fs.readFileSync(path.join(h, "state.json"), "utf8");
  statusRun(mkPewp(natBiz), traceOf("US"), h);
  eq(fs.readFileSync(path.join(h, "state.json"), "utf8"), before, "state.json unchanged");
});
const SI = await import(pathToFileURL(process.env.SERP_IMPORT_UNDER_TEST || path.join(here, "research-serp-import.mjs")).href + "?t=" + Date.now());
t("the wall: a footer naming the requested city is not localized when vantage.json reads national", () => {
  const capObj = { query: "widgets riverton", engine: "google", capturedAt: "2026-11-11T09:00:00Z", device: "desktop", language: "en", location: { requested: "Riverton, WY", footer: "Riverton, Wyoming" } };
  const run1 = (flag) => SI.finish(SI.jsonCapture(capObj, "c.json"), { defaultLanguage: "en", file: "c.json", nationalReading: flag }).capture?.location?.localized;
  eq(run1(false), true, "city claim stands without the flag"); eq(run1(true), false, "taken away by the flag");
  const p = mkPewp(null); eq(SI.nationalReading(p), false);
  fs.writeFileSync(path.join(p, "vantage.json"), JSON.stringify({ reading: "national", source: "trace-file" })); eq(SI.nationalReading(p), true, "any source");
  eq(SI.validateCapture(capObj, { defaultLanguage: "en" }).ok, true, "validateCapture unchanged");
});

t("the wall through run(): a capture whose footer names the requested city is not localized when {pewp}/vantage.json reads national", async () => {
  const pewp = mkPewp({ name: "Test Widgets Co", domain: "widgets.test", market: { country: "US", language: "en" } });
  const dir = path.join(pewp, "captures", "serp"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "c.json"), JSON.stringify({ query: "widgets riverton", engine: "google", capturedAt: new Date().toISOString(), device: "desktop", language: "en", location: { requested: "Riverton, WY", footer: "Riverton, Wyoming" }, organic: [] }));
  const ctx = { pewp, rdir: path.join(pewp, "research"), business: JSON.parse(fs.readFileSync(path.join(pewp, "business.json"), "utf8")), market: { country: "US", language: "en" }, domain: "widgets.test" };
  const one = async () => (await SI.run(ctx)).captures[0]?.location?.localized;
  eq(await one(), true, "no vantage.json: the city claim stands");
  fs.writeFileSync(path.join(pewp, "vantage.json"), JSON.stringify({ reading: "national", source: "trace-file" }));
  eq(await one(), false, "vantage.json national: run() takes the city claim away");
});

// PD3 (BROWSE-LIKE-A-PERSON): the footer proof is reached like a person; no engine address is kept as a named home link.
t("footerProof opens the browser's own start page, never an engine link; GOOGLE_HOME is gone", async () => {
  eq(V.GOOGLE_HOME, undefined, "GOOGLE_HOME must not exist");
  const nav = [];
  const cdp = { listeners: new Set(), send: async (m, p) => { if (m === "Page.navigate") { nav.push({ m, url: p?.url }); throw new Error("stop at the first navigation"); } return m === "Target.createTarget" ? { targetId: "T1" } : m === "Target.attachToTarget" ? { sessionId: "S1" } : {}; } };
  await V.footerProof(cdp, home, home).catch(() => {});
  const first = nav.find((x) => x.url);
  eq(first?.url, "chrome://newtab/", "first page opened");
  eq(nav.some((x) => /^https?:\/\/[^/]*(google|bing)\.com/.test(x.url || "")), false, "no engine link navigated");
});
t("ORIGINS (permission grant) holds the same two engine origins and no engine link is written in the source", () => {
  eq(V.ORIGINS, ["https://www.google.com", "https://www.bing.com"]);
  const src = fs.readFileSync(target, "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l));
  eq(src.filter((l) => /https?:\/\/(?:[\w-]+\.)*(?:google|bing)\.com/.test(l)).length, 0, "engine URL literal in vantage.mjs");
});

// vantage.mjs capture records the results page's own address (vantage-capture ca01ed2e), not the start page it opened on. A fake CDP browser (a local
// http + websocket server, no real browser) walks the real capture path for bing: start page -> typed engine name -> typed query -> results page.
// Its READ_FOOTER answer holds the results page's address; the capture JSON's vantage record must read gl and hl from that address.
const fakeBrowser = () => new Promise((resolve) => {
  const RESULTS = "https://www.bing.com/search?q=widgets+loans&cc=US&setlang=en-US";
  const CAP = { query: "widgets loans", engine: "bing", capturedAt: new Date().toISOString(), device: "desktop", language: "en", location: { requested: "Sacramento, CA", footer: "Sacramento, California", method: "fake page" }, organic: [], localPack: [], robotCheck: false };
  let loc = "about:blank", buf = "", enters = 0;
  const value = (expr) => {
    if (expr === EXPR_READY) return true;
    if (expr === EXPR_LOC) return { href: loc, host: (/^https?:\/\/([^/]+)/.exec(loc) || [, "newtab"])[1] };
    if (expr === EXPR_BOX) return { x: 100, y: 100 };
    if (expr === EXPR_BOXVALUE) return buf;
    if (expr === V.READ_FOOTER) return { footer: "Sacramento, California From your Internet address", url: RESULTS, title: "widgets loans - Bing", body: "About 10 results" };
    if (expr.includes("__pewpCapture(")) return JSON.stringify(CAP);
    if (expr.includes("document.documentElement.outerHTML")) return "<html></html>";
    if (expr.includes("document.body.innerText.slice(0,2000)")) return "About 10 results";
    return null;
  };
  const server = http.createServer((req, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ Browser: "Fake/1", "User-Agent": "fake", webSocketDebuggerUrl: `ws://127.0.0.1:${server.address().port}/devtools/browser/x` })); });
  server.on("upgrade", (req, sock) => {
    sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + "\r\n\r\n");
    const out = (obj) => { const p = Buffer.from(JSON.stringify(obj)), n = p.length; const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); if (!sock.destroyed) sock.write(Buffer.concat([h, p])); };
    const handle = (m) => {
      const { id, method, params = {}, sessionId } = m, ev = (method2, p2) => out({ method: method2, params: p2, sessionId });
      let result = {};
      if (method === "Target.createTarget") result = { targetId: "T1" };
      else if (method === "Target.attachToTarget") result = { sessionId: "S1" };
      else if (method === "Target.getTargets") result = { targetInfos: [] };
      else if (method === "Page.captureScreenshot") result = { data: Buffer.from("png").toString("base64") };
      else if (method === "Network.getResponseBody") result = { body: "<html></html>", base64Encoded: false };
      else if (method === "Runtime.evaluate") result = { result: { value: value(String(params.expression)) } };
      else if (method === "Page.navigate") { loc = params.url; setTimeout(() => { ev("Network.responseReceived", { type: "Document", frameId: "F", requestId: "r1", response: { status: 200 } }); ev("Page.loadEventFired", {}); }, 20); }
      else if (method === "Input.dispatchKeyEvent" && params.type === "keyDown") {
        if (params.key === "Backspace") buf = "";
        else if (params.key === "Enter") { enters++; loc = enters === 1 ? "https://www.bing.com/search?q=bing" : RESULTS; }
        else if (params.text && params.text.length === 1) buf += params.text;
      }
      out({ id, result, sessionId });
    };
    let acc = Buffer.alloc(0);
    sock.on("data", (d) => {
      acc = Buffer.concat([acc, d]);
      for (;;) {
        if (acc.length < 2) return;
        let len = acc[1] & 127, off = 2;
        if (len === 126) { if (acc.length < 4) return; len = acc.readUInt16BE(2); off = 4; } else if (len === 127) { if (acc.length < 10) return; len = Number(acc.readBigUInt64BE(2)); off = 10; }
        if (acc.length < off + 4 + len) return;
        const mask = acc.subarray(off, off + 4), body = Buffer.from(acc.subarray(off + 4, off + 4 + len)); for (let i = 0; i < len; i++) body[i] ^= mask[i % 4];
        const op = acc[0] & 15; acc = acc.subarray(off + 4 + len);
        if (op === 8) { sock.end(); return; }
        if (op === 1) handle(JSON.parse(body.toString("utf8")));
      }
    });
    sock.on("error", () => {});
  });
  server.listen(0, "127.0.0.1", () => resolve(server));
});
// the person-like pauses (1.5-4 s each, key gaps) are real setTimeout waits; the child runs them 50 times shorter (waits of 5 s or less only), so the walk takes seconds
const FAST = "data:text/javascript," + encodeURIComponent("const st=globalThis.setTimeout;globalThis.setTimeout=(f,ms,...a)=>st(f,ms<=5000?Math.ceil(ms/50):ms,...a);");
t("capture records the results page's own address (gl, hl), not the start page it opened on", async () => {
  const server = await fakeBrowser();
  try {
    const h = tmpHome({ ...verified, pid: process.pid, port: server.address().port }), out = path.join(h, "bing.json");
    const r = await new Promise((res) => { const c = spawn(process.execPath, ["--import", FAST, target, "capture", "bing", "--query", "widgets loans", "--out", out], { env: { ...process.env, VANTAGE_HOME: h, PEWP_SIGNALS: "off" } }); let o = ""; c.stdout.on("data", (d) => { o += d; }); c.stderr.on("data", (d) => { o += d; }); const to = setTimeout(() => c.kill(), 110_000); c.on("close", (code) => { clearTimeout(to); res({ code, o }); }); });
    eq(r.code, 0, r.o);
    const rec = JSON.parse(fs.readFileSync(out, "utf8")).vantage;
    eq([rec.gl, rec.hl], ["US", "en-US"], "the vantage record reads the results page's address; " + r.o);
  } finally { server.close(); server.closeAllConnections?.(); }
});

await Promise.all(pending);
fs.rmSync(home, { recursive: true, force: true });
console.log(`\n${n - fails}/${n} passed`);
if (!fails && process.argv.includes("--mutants")) { // CI: after the cases pass, the mutant rows of mutants-vantage.mjs
  const mv = spawnSync(process.execPath, [path.join(here, "mutants-vantage.mjs")], { stdio: "inherit", timeout: 3300000 });
  process.exit(mv.status === null ? 1 : mv.status);
}
process.exit(fails ? 1 : 0);
