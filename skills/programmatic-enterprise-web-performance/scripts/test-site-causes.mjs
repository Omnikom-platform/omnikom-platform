// Test of SITE-CAUSES (HEAD 2026-12-23): into a client's report goes only what stands on the signed list and is proven on the raw page against the page's own named address;
// and three checks of the site checker (LNK-002, PRV-045, PRF-016) judge a foreign site rightly. Two invented firms in two trades, made snapshots; no network, no browser, no model.
// Usage: node test-site-causes.mjs [--scripts <dir>] [--audit <tools/audit dir>]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const opt = (name, d) => path.resolve(A.includes(name) ? A[A.indexOf(name) + 1] : d);
const dir = opt("--scripts", here), auditDir = opt("--audit", path.join(here, "..", "..", "..", "tools", "audit"));
const load = (d, f) => import(pathToFileURL(path.join(d, f)).href);
const E = await load(auditDir, "index.mjs");
let failed = 0;
const ok = async (name, fn) => { try { const r = await fn(); if (r !== true) throw new Error(r === false ? "not true" : String(r)); console.log("ok " + name); } catch (e) { failed++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 500)); } };
const put = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-causes-"));

const doc = ({ title, desc, canon, robots, ld, body }) => "<html lang=\"en\"><head>" + (title ? "<title>" + title + "</title>" : "") + (desc ? "<meta name=\"description\" content=\"" + desc + "\">" : "")
  + (robots ? "<meta name=\"robots\" content=\"" + robots + "\">" : "") + (canon ? "<link rel=\"canonical\" href=\"" + canon + "\">" : "") + (ld ? "<script type=\"application/ld+json\">" + JSON.stringify(ld) + "</script>" : "")
  + "</head><body><main><h1>" + (title || "Page") + "</h1>" + (body || "<p>Some words for a buyer.</p>") + "</main></body></html>";
const link = (...h) => h.map((x) => "<a href=\"" + x + "\">go</a>").join(" ");

/** a snapshot as snapshot-site.mjs leaves it: pages = [{ slug, path, status, html, to, ttfb, later }] */
function snapshot(root, host, pages, { sitemap = null, robots = "User-agent: *\nAllow: /\n" } = {}) {
  const O = "https://" + host, snap = path.join(root, "snapshots", "2026-01-05");
  const list = pages.map((p) => {
    const url = O + p.path, finalUrl = O + (p.to || p.path), status = p.status || 200;
    fs.mkdirSync(path.join(snap, "pages", p.slug), { recursive: true });
    fs.writeFileSync(path.join(snap, "pages", p.slug, "raw.html.gz"), zlib.gzipSync(p.html || "<html></html>"));
    put(path.join(snap, "pages", p.slug, "response.json"), { url, finalUrl, status, ttfbMs: p.ttfb ?? 90, headers: {}, chain: p.to ? [{ url, status: 301, location: p.to }, { url: finalUrl, status }] : [{ url, status }] });
    if (p.later !== undefined) put(path.join(snap, "pages", p.slug, "browser-mobile.json"), { url, conditions: { latency: 150 }, vitals: { ttfbMs: p.later } });
    return { url, finalUrl, slug: p.slug, status, redirects: p.to ? 1 : 0 };
  });
  put(path.join(snap, "_site.json"), { url: O + "/", finishedAt: "2026-01-05T10:00:00Z", pages: list });
  put(path.join(snap, "site", "robots.txt"), robots);
  put(path.join(snap, "site", "robots.json"), { status: 200, headers: { "content-type": "text/plain" }, bytes: robots.length });
  put(path.join(snap, "site", "sitemaps.json"), sitemap
    ? { declaredInRobots: [], fetched: [{ url: O + "/sitemap.xml", status: 200, entries: sitemap.length, file: "site/sitemap-1.xml" }], urls: sitemap.map((p) => ({ kind: "url", loc: O + p })) }
    : { declaredInRobots: [], fetched: [{ url: O + "/sitemap.xml", status: 404, entries: 0 }], urls: [] });
  return snap;
}
const cause = (rule) => ({ id: "C01", severity: "critical", rules: [rule], problem: rule + ": x", fix: "Meet " + rule, pages: 3, findings: [], scripts: [] });
// review-chain-2: a site that turns our reader away, and a page list our reader was refused: neither is said to be the site's fault; a real 500 and a real 404 are
{ const S = await load(dir, "lib-site-causes.mjs");
  const ids = (name, status, mapStatus) => { const d = path.join(tmp, name), snap = snapshot(d, name + ".example", [{ slug: "home", path: "/", html: doc({ title: "Clinic", desc: "d" }) }, { slug: "team", path: "/team", status }], { sitemap: mapStatus ? null : ["/", "/team"] });
    if (mapStatus) put(path.join(snap, "site", "sitemaps.json"), { fetched: [{ url: "https://" + name + ".example/sitemap.xml", status: mapStatus, entries: 0 }], urls: [] });
    put(path.join(d, "work", "checker", ".checks", "causes.json"), [cause("IDX-001")]); return S.siteCauses(path.join(d, ".pewp")).rows.map((r) => r.id); };
  await ok("a page that refuses our reader (403, 503) is not called closed; a 500 is", () => { const r = [ids("wall", 403), ids("busy", 503), ids("broken", 500)].map((l) => l.includes("closed")); return r.join() === "false,false,true" || r.join(); });
  await ok("a page list that refused our reader is not called missing; a 404 is", () => { const r = [ids("mapwall", 200, 403), ids("nomap", 200, 404)].map((l) => l.includes("no-sitemap")); return r.join() === "false,true" || r.join(); });
}
const HOUSE = ["PRV-043", "PRV-045", "PRV-046", "SEC-010", "DSN-001", "PRF-006", "PRF-016", "MET-004"];
const SIGNABLE = ["LNK-002", "MET-001", "MET-002", "SCH-001", "IDX-001"];

// ---- the first firm: every fault on the signed list stands on its raw pages
const badHost = "leakfix.example", bad = path.join(tmp, "site-checks", badHost), B = "https://" + badHost;
snapshot(bad, badHost, [
  { slug: "home", path: "/", html: doc({ title: "Leak Fix", desc: "We stop leaks", body: link("/prices", "/old", "/gone", "/elsewhere-unread") }) },
  { slug: "prices", path: "/prices", html: doc({ title: "Leak Fix", canon: B + "/prices", body: link("/gone#top", B + "/old") }) },
  { slug: "quiet", path: "/quiet", html: doc({ title: "Hidden", desc: "d", robots: "noindex" }) },
  { slug: "untitled", path: "/untitled", html: doc({ desc: "d" }) },
  { slug: "old", path: "/old", to: "/prices", html: doc({ title: "Leak Fix", canon: B + "/prices" }) },
  { slug: "gone", path: "/gone", status: 404 },
], {});
const badPewp = path.join(bad, ".pewp");
put(path.join(bad, "work", "checker", ".checks", "causes.json"), [...SIGNABLE, ...HOUSE].map(cause));
put(path.join(badPewp, "psi", "2026-01-05.json"), { pages: [{ url: "https://" + badHost, strategy: "mobile", lcpMs: 4200 }] });
put(path.join(badPewp, "internal", "not-gathered.md"), "A line that was there\n");

// ---- the second firm: a sound foreign site with its own habits (no slash at the end, "children under thirteen", a slow cold call only)
const good = path.join(tmp, "good"), goodHost = "shinyroofs.example", G = "https://" + goodHost;
const org = { "@context": "https://schema.org", "@graph": [{ "@type": "RoofingContractor", name: "Shiny Roofs" }] };
const goodSnap = snapshot(good, goodHost, [
  { slug: "home", path: "/", ttfb: 2100, later: 620, html: doc({ title: "Shiny Roofs", desc: "Roofs", canon: G + "/", ld: org, body: link("/how-it-works", "/privacy") }) },
  { slug: "how-it-works", path: "/how-it-works", later: 300, html: doc({ title: "How it works", desc: "Steps", canon: G + "/how-it-works", body: link("/") }) },
  { slug: "privacy", path: "/privacy", html: doc({ title: "Privacy", desc: "Privacy", canon: G + "/privacy", body: "<p>This website is not directed to children under thirteen and we do not knowingly collect their information.</p>" }) },
], { sitemap: ["/", "/how-it-works", "/privacy"] });
const goodPewp = path.join(good, ".pewp");
put(path.join(good, "work", "checker", ".checks", "causes.json"), [...SIGNABLE, ...HOUSE].map(cause));
put(path.join(goodPewp, "psi", "2026-01-05.json"), { pages: [{ url: "https://" + goodHost, strategy: "mobile", lcpMs: 1500 }] });

const of = (rule, status = null) => (r) => r.findings.filter((x) => x.rule === rule && (status ? x.status === status : x.status !== "SKIP"));
const run = (d, rule) => E.audit(d, { rules: [rule] });
await ok("LNK-002 a link written as the page's own canonical (no slash at the end) is right", () => { const l = of("LNK-002")(run(goodSnap, "LNK-002")); return l.length === 0 || JSON.stringify(l.slice(0, 2)); });
await ok("PRV-045 a foreign privacy page that says children under thirteen has its age line", () => { const l = of("PRV-045")(run(goodSnap, "PRV-045")); return l.length === 0 || JSON.stringify(l); });
await ok("PRF-016 a slow cold call is never judged: the later call of the page stands (less the test's own delay)", () => { const l = of("PRF-016")(run(goodSnap, "PRF-016")); return l.length === 0 || JSON.stringify(l); });
await ok("PRF-016 a later call that is slow too is a WARN", () => {
  const slow = snapshot(path.join(tmp, "slow"), "slowpipe.example", [{ slug: "home", path: "/", ttfb: 2100, later: 1150, html: doc({ title: "Slow Pipe" }) }], {});
  const l = of("PRF-016")(run(slow, "PRF-016")); return l.length === 1 && l[0].status === "WARN" && l[0].what.includes("1000 ms") || JSON.stringify(l);
});
await ok("house form: a built folder keeps the figure 13 and the canonical slash", () => {
  const f = path.join(tmp, "built");
  put(path.join(f, "index.html"), doc({ title: "Built", canon: "https://built.example/", body: link("/about") }));
  put(path.join(f, "about", "index.html"), doc({ title: "About", canon: "https://built.example/about/" }));
  put(path.join(f, "privacy", "index.html"), doc({ title: "Privacy", canon: "https://built.example/privacy/", body: "<p>Not for children; we do not knowingly collect their details.</p>" }));
  const r = E.audit(f, { rules: ["LNK-002", "PRV-045"], target: "production" });
  return of("LNK-002")(r).length === 1 && of("PRV-045")(r).length === 1 || JSON.stringify(r.findings);
});

const S = await load(dir, "lib-site-causes.mjs").catch((e) => ({ error: e }));
const read = (pewp) => JSON.parse(fs.readFileSync(path.join(pewp, "site-causes.json"), "utf8"));
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));
await ok("the signed list is one list in code with its date", () => !S.error && S.SIGNED_ON === "2026-12-23" && Array.isArray(S.SIGNED) || String(S.error?.message || S.SIGNED_ON));
await ok("first firm: each signed fault comes through, proven on its raw pages, with its count", () => {
  S.writeSiteCauses(badPewp); const r = byId(read(badPewp));
  const want = { closed: null, "dead-link": [2, 4], detour: [2, 4], "no-title": [1, 3], "no-description": [1, 3], "same-title": [2, 3], "no-company-details": [4, 4], "no-sitemap": [0, 0], "slow-phone": [0, 0] };
  delete want.closed;
  const got = Object.fromEntries(Object.values(r).map((x) => [x.id, [x.count, x.of]]));
  if (JSON.stringify(got) !== JSON.stringify(want)) return JSON.stringify(got);
  const shape = Object.values(r).every((x) => Object.keys(x).join() === "id,level,sentence,count,of,proof" && /^(critical|high)$/.test(x.level) && x.sentence && x.proof);
  return shape && r["slow-phone"].sentence.includes("4.2 seconds") || JSON.stringify(Object.values(r));
});
await ok("a page hidden on purpose and named by nothing is no cause; the home page hidden is", () => {
  S.writeSiteCauses(badPewp); if (byId(read(badPewp)).closed) return "closed: " + byId(read(badPewp)).closed.proof;
  const shut = path.join(tmp, "shut");
  snapshot(shut, "shutdoor.example", [{ slug: "home", path: "/", html: doc({ title: "Shut", desc: "d", robots: "noindex", ld: org }) }], { sitemap: ["/"] });
  S.writeSiteCauses(path.join(shut, ".pewp")); const r = read(path.join(shut, ".pewp"));
  return r.length === 1 && r[0].id === "closed" && r[0].level === "critical" && r[0].count === 1 || JSON.stringify(r);
});
await ok("a house rule can never reach the file, and the internal sheet names what was left out", () => {
  S.writeSiteCauses(badPewp); S.writeSiteCauses(badPewp);
  const text = fs.readFileSync(path.join(badPewp, "site-causes.json"), "utf8"), sheet = fs.readFileSync(path.join(badPewp, "internal", "not-gathered.md"), "utf8");
  const got = HOUSE.filter((h) => text.includes(h));
  if (got.length) return "in the file: " + got;
  const lines = sheet.split("\n").filter((l) => l.startsWith("Site checker, left out"));
  return sheet.startsWith("A line that was there") && lines.length === 1 && HOUSE.every((h) => lines[0].includes(h)) && lines[0].includes("2026-12-23") || sheet;
});
await ok("second firm: a sound foreign site gives no cause, though the checker named them all; each unproven one is on the sheet", () => {
  S.writeSiteCauses(goodPewp); const r = read(goodPewp);
  const sheet = fs.readFileSync(path.join(goodPewp, "internal", "not-gathered.md"), "utf8");
  return r.length === 0 && SIGNABLE.every((x) => new RegExp("no raw page proves it[^\\n]*" + x).test(sheet)) || JSON.stringify(r) + " | " + sheet;
});
await ok("no checker cause, no cause: a fault the checker did not name stays out (the home page hidden and Google's phone test aside)", () => {
  const p = path.join(tmp, "quietbad");
  snapshot(p, "nocheck.example", [{ slug: "home", path: "/", html: doc({}) }], { sitemap: ["/"] });
  S.writeSiteCauses(path.join(p, ".pewp")); const r = read(path.join(p, ".pewp"));
  return r.length === 0 || JSON.stringify(r);
});
await ok("the writer's step writes the file and names it to the writer", async () => {
  const W = await load(dir, "audit-writer.mjs");
  const step = (id, ...outputs) => ({ id, bucket: "gathered", state: "RUN", outputs, jsonFiles: outputs.filter((o) => o.endsWith(".json")) });
  put(path.join(badPewp, "report.json"), { questions: [{ n: 1, facts: {} }] });
  put(path.join(badPewp, "approved", "business.json"), { name: "Leak Fix", domain: badHost, offer: "plumbing", vocabulary: ["plumbing"] });
  put(path.join(badPewp, "business.json"), { name: "Leak Fix", domain: badHost });
  put(path.join(badPewp, "business-read.json"), { step: "business-read" });
  put(path.join(badPewp, "research", "competitors.json"), { sites: [{ domain: "drainfolk.example", page: { mainWords: 2400 } }] });
  put(path.join(badPewp, "research", "bing.json"), { rows: [{ phrase: "leak repair", searches: 70 }] });
  put(path.join(badPewp, "research", "web-rivals.json"), { rows: [], showing: { searches: 20, ownSite: 3, firms: [{ name: "drainfolk.example", searches: 5 }] } });
  put(path.join(badPewp, "research", "phrase-worth.json"), { phrases: [{ phrase: "leak repair quote", near: { value: "now" } }] });
  put(path.join(badPewp, "authority.json"), { target: badHost, results: [{ domain: badHost, inGraph: true, linkingDomains: 4 }] });
  const profile = { generatedAt: "2026-01-05T11:00:00Z", host: badHost, key: B + "/", stations: [
    { id: "site", steps: [step("psi", "psi/2026-01-05.json")] },
    { id: "business", steps: [step("business-read", "business-read.json"), step("approve-business", "approved/business.json"), step("competitors", "research/competitors.json"), step("demand-bing", "research/bing.json"), step("web-rivals", "research/web-rivals.json"), step("phrase-worth", "research/phrase-worth.json"), step("authority", "authority.json")] }] };
  put(path.join(badPewp, "profile.json"), profile);
  let prompt = "";
  fs.rmSync(path.join(badPewp, "site-causes.json"), { force: true });
  await W.write({ log: () => {}, now: () => Date.now(), brief: () => "{{FILES}}", playbook: () => "", fixes: () => [{ id: "words", fix: "Write more", evidence: ["site"] }], ask: async (o) => { prompt = o.prompt; return { kind: "spawn", said: "no model in a test" }; } }, [profile.key, "--cwd", tmp]);
  return prompt.includes("- site-causes.json") && read(badPewp).length > 0 || "files: " + prompt.slice(0, 300);
});
console.log(failed ? "FAILED " + failed : "all ok");
process.exit(failed ? 1 : 0);
