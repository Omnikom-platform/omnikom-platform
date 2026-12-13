// Usage: node --import <netguard-import.mjs> test-snapwall.mjs [--scripts <dir>]   (BROWSE-LIKE-A-PERSON SNAPWALL)
// A site that answers a wall (403/429/503, or a 200 page that is a wall) is never a DONE snapshot: the step says WALLED with the status.
// A: the 403 shape of a stored run ends BLOCKED: WALLED 403 and _site.json.walled; B: 429, 503 and wall pages the same; C: a US client reads
// plain, then each US exit (curl socks 1081..1085), then the warm pool's Edge, then the laptop's Edge; D: all walled = every path listed;
// E: latestComplete skips a walled snapshot; F: checker-rules refuses one; G: psi drops a NOT_HTML / wall run; H: the resume adopt
// check (lib-pipeline adoptStep -> notCurrent, the call seo-run doneBefore makes) refuses walled evidence; I: "Just a moment" that clears is no wall.
// Every reader is a fake (PEWP_SNAPWALL_SEAM): no network, no browser. Values are invented TEST values.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-snapwall-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 500) });
const J = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const exists = (p) => fs.existsSync(p);
const url = (f) => pathToFileURL(path.join(scriptsDir, f)).href;

// the shape of the stored 403 (TEST text): a short plain-text Cloudflare "Access denied" answer
const CARA_BODY = "Access denied by Cloudflare security. Your request was blocked.\nCountry: XX\nRay ID: test0000";
const CARA = { status: 403, headers: { "content-type": "text/plain", server: "cloudflare" }, body: CARA_BODY };
const HOME = "<!doctype html><html><head><title>Home</title></head><body><h1>Home</h1><a href=\"/a\">A</a></body></html>";
const NONCF = { status: 403, headers: {}, body: "Forbidden: this address may not read the site." };   // a wall that is NOT Cloudflare: the US exits stay the fallback for it
const CLEAN = "clean";
const seamFile = path.join(tmp, "seam.mjs");
fs.writeFileSync(seamFile, [
  'import fs from "node:fs";',
  'const plan = JSON.parse(process.env.PEWP_SNAPWALL_PLAN || "{}");',
  'const log = (s) => fs.appendFileSync(process.env.PEWP_SNAPWALL_LOG, s + "\\n");',
  'const HOME = ' + JSON.stringify(HOME) + ';',
  'const ans = (spec, url) => {',
  '  if (spec === "clean") { const p = new URL(url).pathname; return p === "/" ? { status: 200, headers: { "content-type": "text/html" }, body: HOME } : { status: 404, headers: {}, body: "nope" }; }',
  '  return spec || { status: 404, headers: {}, body: "nope" };',
  '};',
  'export const readers = {',
  '  plain: async (url) => { log("plain " + new URL(url).pathname); return ans(plan.plain, url); },',
  '  socks: async (url, port) => { log("socks:" + port + " " + new URL(url).pathname); return ans(plan.socks?.[port], url); },',
  '  usEdge: async (url) => { log("us-edge " + new URL(url).pathname); return ans(plan.usEdge, url); },',
  '  laptopEdge: async (url) => { log("laptop-edge " + new URL(url).pathname); return ans(plan.laptopEdge, url); },',
  '};', ""].join("\n"));
const runSnap = (name, plan, extra = []) => new Promise((resolve) => {
  const out = path.join(tmp, name), log = path.join(tmp, name + ".log");
  fs.writeFileSync(log, "");
  const c = spawn(process.execPath, [path.join(scriptsDir, "snapshot-site.mjs"), "http://127.0.0.1:9/", out, "--no-browser", "--gap-ms", "0", "--retry-wait-ms", "100", ...extra],
    { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PEWP_SNAPWALL_SEAM: pathToFileURL(seamFile).href, PEWP_SNAPWALL_PLAN: JSON.stringify(plan), PEWP_SNAPWALL_LOG: log, PEWP_NO_REAL_EDGE: "1" } });
  let so = "", se = "";
  c.stdout.on("data", (d) => (so += d)); c.stderr.on("data", (d) => (se += d));
  const timer = setTimeout(() => { se += "TIMED OUT"; c.kill(); }, 60000);
  c.on("close", (code) => { clearTimeout(timer); resolve({ code, so, se, out, calls: fs.readFileSync(log, "utf8").split("\n").filter(Boolean), site: exists(path.join(out, "_site.json")) ? J(path.join(out, "_site.json")) : null }); });
});
const stdoutLast = (r) => r.so.trim().split(/\r?\n/).filter(Boolean).pop() || "";
const info = (r) => "exit " + r.code + " | " + stdoutLast(r) + " | " + r.se.trim().split(/\r?\n/).pop();

// ---- A: the 403 of a stored run
const a = await runSnap("a", { plain: CARA, laptopEdge: CARA }, ["--country", "XX"]);
check("A1 a 403 home page: exit 3 (BLOCKED), never 0", a.code === 3, info(a));
check("A2 last stdout line starts BLOCKED: WALLED 403, names the host, has | unblocks:", /^BLOCKED: WALLED 403 .*127\.0\.0\.1.* \| unblocks: /.test(stdoutLast(a)), stdoutLast(a));
check("A3 _site.json.walled = { status 403, where, text (first 120 chars), exitsTried }", a.site?.walled?.status === 403 && a.site.walled.where && a.site.walled.text === CARA_BODY.slice(0, 120) && Array.isArray(a.site.walled.exitsTried), JSON.stringify(a.site?.walled));
check("A4 a non-US client tries plain, then the laptop Edge, nothing else", JSON.stringify(a.site?.walled?.exitsTried?.map((x) => x.path)) === JSON.stringify(["plain", "laptop-edge"]), JSON.stringify(a.site?.walled?.exitsTried));
check("A5 the walled page is not written as a page (no pages, no SNAPSHOT DONE)", a.site && a.site.pages.length === 0 && !/SNAPSHOT DONE/.test(a.so), JSON.stringify(a.site?.pages) + a.so.slice(-200));

// ---- B: other statuses and wall pages
const html200 = (b) => ({ status: 200, headers: { "content-type": "text/html" }, body: "<html><head>" + b + "</head><body>x</body></html>" });
for (const [nm, spec] of [["429", { status: 429, headers: {}, body: "slow down" }], ["503", { status: 503, headers: {}, body: "unavailable" }],
  ["200 Access denied", html200("<title>Access denied</title>")], ["200 Attention Required", html200("<title>Attention Required! | Cloudflare</title>")],
  ["200 Just a moment", html200("<title>Just a moment...</title>")], ["200 captcha", html200("<title>Verify</title><div class=\"g-recaptcha\"></div>")]]) {
  const r = await runSnap("b" + nm.replace(/\W/g, ""), { plain: spec, laptopEdge: spec }, ["--country", "XX"]);
  check("B " + nm + ": BLOCKED: WALLED, exit 3, nothing DONE", r.code === 3 && /^BLOCKED: WALLED /.test(stdoutLast(r)) && !/SNAPSHOT DONE/.test(r.so) && r.site?.walled, info(r));
}

// ---- C: a US client
const US = ["--country", "US"];
const c1 = await runSnap("c1", { plain: NONCF, laptopEdge: NONCF, socks: { 1081: NONCF, 1082: NONCF, 1083: CLEAN } }, US);
check("C1 US client, plain and the laptop Edge walled: each US exit in turn (curl socks); the first clean answer (socks 1083) reads the site", c1.code === 0 && c1.site?.read?.path === "socks:1083" && JSON.stringify(c1.calls.slice(0, 5)) === JSON.stringify(["plain /", "laptop-edge /", "socks:1081 /", "socks:1082 /", "socks:1083 /"]), info(c1) + " " + JSON.stringify(c1.site?.read) + " " + c1.calls.slice(0, 5));
check("C2 after the gate every later request goes by the path that worked (robots.txt by socks:1083, never plain)", c1.calls.includes("socks:1083 /robots.txt") && !c1.calls.slice(1).some((x) => /^plain /.test(x)), c1.calls.join("|"));
const allSocks = { 1081: CARA, 1082: CARA, 1083: CARA, 1084: CARA, 1085: CARA };
const c3 = await runSnap("c3", { plain: NONCF, laptopEdge: NONCF, socks: allSocks, usEdge: CLEAN }, US);
check("C3 laptop Edge and all curl exits walled: the warm pool's Edge (the last fallback) on the US exit reads it", c3.code === 0 && c3.site?.read?.path === "us-edge" && c3.calls.includes("us-edge /"), info(c3) + JSON.stringify(c3.site?.read));
const c4 = await runSnap("c4", { plain: CARA, socks: allSocks, usEdge: CARA, laptopEdge: CLEAN }, US);
check("C4 plain walled: the laptop's own Edge (no proxy) reads it FIRST, no US exit and no US Edge is touched (they are datacenter addresses)", c4.code === 0 && c4.site?.read?.path === "laptop-edge" && !c4.calls.some((x) => /^(socks|us-edge)/.test(x)), info(c4) + JSON.stringify(c4.site?.read));
const c6 = await runSnap("c6", { plain: CARA, laptopEdge: CARA, socks: { 1081: CLEAN, 1082: CLEAN, 1083: CLEAN, 1084: CLEAN, 1085: CLEAN }, usEdge: CLEAN }, US);
check("C6 OWNER RULE 2026-12-13 05:14: a Cloudflare-walled site page is read by the laptop Edge only; when that is walled too the step is BLOCKED and NO US exit and NO US Edge is tried", c6.code === 3 && /^BLOCKED: WALLED /.test(stdoutLast(c6)) && c6.calls.some((x) => x === "laptop-edge /") && !c6.calls.some((x) => /^(socks|us-edge)/.test(x)), info(c6) + c6.calls.join("|"));
const GUARD = fs.readFileSync(path.join(scriptsDir, "lib-browse-guard.mjs"), "utf8");
check("C7 lib-browse-guard.mjs holds the named reason CLOUDFLARE_LOCAL_EDGE with the owner's words", /CLOUDFLARE_LOCAL_EDGE/.test(GUARD) && /that cloudflare error that means it is due to the datacenter ip address/.test(GUARD) && /use my local browser since it won't affect the quality of the data gathering/.test(GUARD), "no named reason in lib-browse-guard.mjs");
const c5 = await runSnap("c5", { plain: CLEAN }, US);
check("C5 a clean plain answer reads plain and no other path is touched", c5.code === 0 && c5.site?.read?.path === "plain" && c5.calls.every((x) => x.startsWith("plain ")), info(c5) + c5.calls.join("|"));

// ---- D: every path walled
const d = await runSnap("d", { plain: NONCF, socks: { ...allSocks, 1082: { status: 429, headers: {}, body: "x" } }, usEdge: NONCF, laptopEdge: { status: 503, headers: {}, body: "x" } }, US);
const dt = d.site?.walled?.exitsTried || [];
check("D every path walled: WALLED, never DONE, all 8 paths listed with their status", d.code === 3 && /^BLOCKED: WALLED /.test(stdoutLast(d)) && dt.length === 8 && dt.find((x) => x.path === "socks:1082")?.status === 429 && dt.find((x) => x.path === "laptop-edge")?.status === 503, info(d) + JSON.stringify(dt.map((x) => x.path + ":" + x.status)));

// ---- the library (imported late so a missing lib is one red line per check, not a crash)
let lib = null, libErr = "";
try { lib = await import(url("lib-snapwall.mjs")); } catch (e) { libErr = String(e.message).slice(0, 160); }
const L = (name, fn) => { try { if (!lib) throw new Error("lib-snapwall.mjs missing: " + libErr); const v = fn(); check(name, v === true, "got " + JSON.stringify(v)); } catch (e) { check(name, false, e.message); } };
const wr = (dir, rel, o) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
// a stored OLD-shape snapshot of a walled site: finished, no "walled" field, home status 403 (the shape of the run that made the defect)
const oldWalled = (snaps, day) => {
  const d = path.join(snaps, day);
  wr(d, "_site.json", { url: "https://wall.test/", finishedAt: day + "T02:00:00.000Z", stoppedEarly: null, pages: [{ url: "https://wall.test/", slug: "home", status: 403, files: ["head.html", "body.html"] }] });
  wr(d, "pages/home/response.json", { url: "https://wall.test/", status: 403, headers: { "content-type": "text/plain", server: "cloudflare" }, htmlBytes: CARA_BODY.length });
  return d;
};
const goodSnap = (snaps, day) => { const d = path.join(snaps, day); wr(d, "_site.json", { url: "https://ok.test/", finishedAt: day + "T02:00:00.000Z", stoppedEarly: null, pages: [{ url: "https://ok.test/", slug: "home", status: 200 }] }); wr(d, "pages/home/response.json", { status: 200, htmlBytes: 5000 }); return d; };

L("W1 wallOf: 403, 429, 503 are walls", () => [403, 429, 503].every((s) => lib.wallOf({ status: s, body: "x" })?.status === s));
L("W2 wallOf: 200 wall pages (Access denied, Attention Required, Just a moment, captcha) are walls", () => ["<title>Access denied</title>", "<title>Attention Required! | Cloudflare</title>", "<title>Just a moment...</title>", "<div class=\"g-recaptcha\"></div>"].every((b) => lib.wallOf({ status: 200, body: "<html><head>" + b + "</head><body>x</body></html>" })));
L("W3 wallOf: a normal 200 page, a big 200 page that only mentions a captcha, and a 404 are not walls", () => !lib.wallOf({ status: 200, body: HOME }) && !lib.wallOf({ status: 200, body: "<html><head><title>Home</title></head><body>" + "x".repeat(40000) + " g-recaptcha </body></html>" }) && !lib.wallOf({ status: 404, body: "nope" }));
// I: a challenge that clears is no wall
{
  let n = 0, clears = 0;
  const io = { navigate: async () => {}, look: async () => { n++; return n <= 2 ? { status: 200, title: "Just a moment...", text: "Checking your browser" } : { status: 200, title: "Home", text: "Welcome" }; }, clearWall: async () => { clears++; return { cleared: false }; }, fetchText: async () => ({ status: 200, headers: {}, text: HOME }), sleep: async () => {} };
  try { const r = await lib.readTab(io, { waitMs: 30000, pollMs: 1000 }); check("I1 readTab: 'Just a moment' that clears inside the wait is no wall (status 200, the page text, no wall tool used)", r.status === 200 && r.body.toString().includes("<h1>Home</h1>") && clears === 0 && !r.walled, JSON.stringify(r).slice(0, 200)); } catch (e) { check("I1 readTab clears", false, e.message + libErr); }
  let m = 0, clears2 = 0;
  const io2 = { ...io, look: async () => ({ status: 200, title: "Just a moment...", text: "Checking your browser" }), clearWall: async () => { clears2++; return { cleared: false, wall: "no-checkbox" }; }, sleep: async (ms) => { m += ms; } };
  try { const r2 = await lib.readTab(io2, { waitMs: 30000, pollMs: 1000 }); check("I2 readTab: a challenge still there after 30 s: clearWall once, then WALLED (never solved)", r2.walled === true && clears2 === 1 && m >= 29000 && m <= 33000, JSON.stringify(r2).slice(0, 200) + " waited " + m); } catch (e) { check("I2 readTab walled", false, e.message + libErr); }
  // I3: Cloudflare's challenge page answers 403 (a real Edge shows the navigation status 403); the wait must run on the title, not on the status, and the cleared page is judged by what it shows (HEAD 2026-12-13 06:53)
  let k = 0, clears3 = 0;
  const io3 = { navigate: async () => {}, look: async () => { k++; return k <= 2 ? { status: 403, title: "Just a moment...", text: "Performing security verification" } : { status: 403, title: "Intero Real Estate Services", text: "Welcome to the real page" }; }, clearWall: async () => { clears3++; return { cleared: false }; }, fetchText: async () => ({ status: 200, headers: {}, text: HOME }), sleep: async () => {} };
  try { const r3 = await lib.readTab(io3, { waitMs: 30000, pollMs: 1000 }); check("I3 readTab: a 403 'Just a moment' challenge that clears is waited out, then read (status 200, not walled, no wall tool used)", r3.status === 200 && !r3.walled && clears3 === 0 && k >= 3, JSON.stringify(r3).slice(0, 200) + " looks " + k); } catch (e) { check("I3 readTab 403 challenge", false, e.message + libErr); }
  let m4 = 0;
  const io4 = { ...io3, look: async () => ({ status: 403, title: "Just a moment...", text: "x" }), sleep: async (ms) => { m4 += ms; } };
  try { const r4 = await lib.readTab(io4, { waitMs: 30000, pollMs: 1000 }); check("I4 readTab: a 403 challenge that never clears stays WALLED after 30 s", r4.walled === true && m4 >= 29000 && m4 <= 33000, JSON.stringify(r4).slice(0, 160) + " waited " + m4); } catch (e) { check("I4 readTab 403 never", false, e.message + libErr); }
}
// E: the doors
try {
  const lt = await import(url("live-target.mjs"));
  const eRoot = path.join(tmp, "e", "snapshots"); oldWalled(eRoot, "2026-12-12");
  check("E1 latestComplete skips a walled snapshot (old shape: home status 403)", lt.latestComplete(eRoot) === null, JSON.stringify(lt.latestComplete(eRoot))?.slice(0, 120));
  const good = goodSnap(eRoot, "2026-12-10");
  check("E2 with an older clean snapshot beside it, latestComplete returns the clean one, not the newer walled one", lt.latestComplete(eRoot)?.dir === good, JSON.stringify(lt.latestComplete(eRoot)?.dir));
  const wnew = path.join(tmp, "e2", "snapshots"); wr(path.join(wnew, "2026-12-13"), "_site.json", { url: "https://wall.test/", finishedAt: "2026-12-13T02:00:00.000Z", stoppedEarly: null, walled: { status: 403, where: "home page", text: "x", exitsTried: [] }, pages: [{ slug: "home", status: 403 }] });
  check("E3 a snapshot with a walled field is skipped too", lt.latestComplete(wnew) === null, JSON.stringify(lt.latestComplete(wnew))?.slice(0, 120));
  check("E4 live-target prints the BLOCKED line and exit 3 for a walled run (source)", /walled/.test(fs.readFileSync(path.join(scriptsDir, "live-target.mjs"), "utf8")) && /wallLine\(/.test(fs.readFileSync(path.join(scriptsDir, "live-target.mjs"), "utf8")), "live-target.mjs does not handle a walled snapshot run");
} catch (e) { check("E latestComplete", false, e.message); }
// H: the adopt check seo-run doneBefore makes
try {
  const lp = await import(url("lib-pipeline.mjs"));
  const run = path.join(tmp, "h", "site-checks", "wall.test"), snaps = path.join(run, "snapshots"), dd = oldWalled(snaps, "2026-12-13");
  wr(snaps, "latest.json", { dir: dd, finishedAt: "2026-12-13T02:00:00.000Z", reused: false, at: new Date().toISOString() });
  const step = { id: "snapshot", evidence: ["{runDir}/snapshots/latest.json"], inputs: [], outputs: ["{runDir}/snapshots/"], maxAgeDays: 7 };
  const r = lp.adoptStep(step, { vars: { runDir: run.replace(/\\/g, "/") } });
  check("H adoptStep (the resume check): evidence that points at a walled snapshot is refused, so a Resume runs the step again", r.ok === false && r.rule === "walled-snapshot" && /WALLED/.test(r.reason), JSON.stringify(r).slice(0, 300));
  const run2 = path.join(tmp, "h2", "site-checks", "ok.test"), dg = goodSnap(path.join(run2, "snapshots"), "2026-12-13");
  wr(path.join(run2, "snapshots"), "latest.json", { dir: dg, finishedAt: "2026-12-13T02:00:00.000Z", reused: false, at: new Date().toISOString() });
  const r2 = lp.adoptStep(step, { vars: { runDir: run2.replace(/\\/g, "/") } });
  check("H2 the same check adopts a clean snapshot (the rule does not refuse everything)", r2.ok === true, JSON.stringify(r2).slice(0, 300));
  const sr = fs.readFileSync(path.join(here, "..", "..", "..", "tools", "omnikom-cli", "lib", "seo-run.mjs"), "utf8");
  check("H3 seo-run doneBefore calls notCurrent on the evidence files (the refusal reaches it)", /function doneBefore[\s\S]{0,900}notCurrent\(step, ev\.files\)/.test(sr), "doneBefore no longer calls notCurrent");
} catch (e) { check("H adopt", false, e.message); }
// J (change 04:59): a prior step whose rows are ALL blocked or errored is not valid evidence: a Resume runs the step again
try {
  const lp = await import(url("lib-pipeline.mjs"));
  const row = (i, st) => ({ directory: "dir" + i + ".test", status: st, url: null, reason: "the browser library is not installed (TEST)", unblock: "npm ci in the collector folder", via: "bing-web-fetch", at: 1797130377916, blocked: "the browser library is not installed (TEST)" });
  const pewp = path.join(tmp, "j", ".pewp"), cit = path.join(pewp, "captures", "local", "citations.json");
  wr(path.dirname(cit), "citations.json", Array.from({ length: 19 }, (_, i) => row(i, "BLOCKED")));
  const step = { id: "citations", evidence: ["{pewp}/captures/local/citations.json"], inputs: [], outputs: [], maxAgeDays: 7 };
  const r = lp.adoptStep(step, { vars: { pewp: pewp.replace(/\\/g, "/") } });
  check("J 19 rows, every one BLOCKED: not valid prior evidence, so the step runs again on a Resume", r.ok === false && r.rule === "all-rows-blocked", JSON.stringify(r).slice(0, 300));
  wr(path.dirname(cit), "citations.json", [...Array.from({ length: 18 }, (_, i) => row(i, "BLOCKED")), { directory: "found.test", status: "FOUND", url: "https://found.test/x" }]);
  const r2 = lp.adoptStep(step, { vars: { pewp: pewp.replace(/\\/g, "/") } });
  check("J2 one row that was read is enough: the same file is adopted", r2.ok === true, JSON.stringify(r2).slice(0, 300));
} catch (e) { check("J adopt rows", false, e.message); }
// F: checker-rules
try {
  const cr = await import(url("checker-rules.mjs"));
  const data = path.join(tmp, "f"), h = "wall.test"; oldWalled(path.join(data, "site-checks", h, "snapshots"), "2026-12-13");
  const r = await cr.checkerRules(["https://" + h + "/", "--cwd", data], { audit: async () => ({ pages: [], findings: [] }), listRules: () => [], skillDir: path.resolve(scriptsDir, "..") });
  check("F checker-rules: a walled snapshot is refused with a BLOCKED line that says WALLED", r.code === 3 && /^BLOCKED: .*WALLED/.test(r.line || ""), JSON.stringify(r).slice(0, 300));
} catch (e) { check("F checker", false, e.message); }
// G: psi
{
  const walls = { "/notml": { lighthouseResult: { requestedUrl: "x", finalUrl: "x", runtimeError: { code: "NOT_HTML", message: "The page provided is not HTML (served as MIME type text/plain)." }, categories: {}, audits: {} } },
    "/w403": { lighthouseResult: { requestedUrl: "x", finalUrl: "x", categories: { performance: { score: 0.75 } }, audits: { "largest-contentful-paint": { numericValue: 4000 }, "network-requests": { details: { items: [{ url: "https://wall.test/", statusCode: 403 }] } } } } } };
  const srv = http.createServer((req, res) => { const q = new URL(req.url, "http://x").searchParams.get("url") || ""; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(walls[q.includes("/notml") ? "/notml" : "/w403"])); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = "http://127.0.0.1:" + srv.address().port;
  const home = path.join(tmp, "g-home"); fs.mkdirSync(home);
  for (const k of ["/notml", "/w403"]) {
    const cwd = path.join(tmp, "g" + k.slice(1)); fs.mkdirSync(cwd);
    const r = await new Promise((resolve) => { const c = spawn(process.execPath, [path.join(scriptsDir, "psi.mjs"), "https://wall.test" + k, "--cwd", cwd, "--strategy", "mobile", "--gap-ms", "0"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, USERPROFILE: home, HOME: home, PSI_API_BASE: base, PSI_API_KEY: "TESTKEY-not-real-0000", NODE_OPTIONS: "" } }); let o = ""; c.stdout.on("data", (x) => (o += x)); c.stderr.on("data", (x) => (o += x)); const t = setTimeout(() => c.kill(), 30000); c.on("close", (code) => { clearTimeout(t); resolve({ code, o }); }); });
    const wrote = (() => { try { return fs.readdirSync(path.join(cwd, "psi")).length; } catch { return 0; } })();
    check("G " + (k === "/notml" ? "NOT_HTML run" : "run whose final page answered 403") + ": dropped; no clean run left = BLOCKED: WALLED (exit 3), no score file", r.code === 3 && /BLOCKED: WALLED/.test(r.o) && wrote === 0, "exit " + r.code + " wrote " + wrote + " " + r.o.slice(-200));
  }
  srv.close();
}

const bad = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? "ok   " : "FAIL ") + r.name + (r.ok ? "" : "  <- " + r.detail));
console.log((results.length - bad.length) + "/" + results.length + " passed");
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad.length ? 1 : 0);
