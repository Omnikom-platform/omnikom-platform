// Usage: node test-browser-pages.mjs [--scripts <dir>]   (CHAIN-6: a big site is read in minutes)
// Every page is fetched; only --browser-pages of them (default 12) are measured in the browser: the home page, then one page of
// each group, largest groups first, then round again. A busy machine gets one run per page. Readers and the browser are fakes
// (PEWP_SNAPWALL_SEAM): no network, no browser. The businesses are invented.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pewp-bpages-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 500) });
const J = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };

const seamFile = path.join(tmp, "seam.mjs");
fs.writeFileSync(seamFile, [
  'import fs from "node:fs";',
  'const paths = JSON.parse(process.env.C6_PATHS);',
  'const log = (s) => fs.appendFileSync(process.env.C6_LOG, s + "\\n");',
  'const html = (p) => ({ status: 200, headers: { "content-type": "text/html" }, body: "<html><head><title>Page " + p + "</title></head><body><h1>" + p + "</h1></body></html>" });',
  'export const readers = { plain: async (url) => {',
  '  const u = new URL(url);',
  '  if (u.pathname === "/sitemap.xml") return { status: 200, headers: {}, body: "<urlset>" + paths.map((p) => "<url><loc>" + u.origin + p + "</loc></url>").join("") + "</urlset>" };',
  '  return paths.includes(u.pathname) ? html(u.pathname) : { status: 404, headers: {}, body: "nope" };',
  '} };',
  'export async function launchBrowser() { log("launch"); return { version: "fake", close: async () => {} }; }',
  'export async function measurePage(browser, url) {',
  '  const p = new URL(url).pathname; log("measure " + p);',
  '  return { url, measuredAt: "2030-01-01T00:00:00.000Z", status429: [], timedOut: false, errors: [], serviceWorkers: [], totals: { requests: 3, bytes: 2048 },',
  '    vitals: { lcpMs: 3000, cls: 0, tbtMs: 10, fcpMs: 500, ttfbMs: 50, loadMs: 900 }, page: { title: "Page " + p, h1Count: 1, structuredData: [], robotsMeta: [] } };',
  '}', ""].join("\n"));

const node = (script, args, env = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, [script, ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let so = "", se = "";
  c.stdout.on("data", (d) => (so += d)); c.stderr.on("data", (d) => (se += d));
  const timer = setTimeout(() => { se += "TIMED OUT"; c.kill(); }, 180000);
  c.on("close", (code) => { clearTimeout(timer); resolve({ code, so, se }); });
});
const snap = async (name, paths, extra, cpu = 10) => {
  const out = path.join(tmp, name), log = path.join(tmp, name + ".log");
  fs.writeFileSync(log, "");
  const r = await node(path.join(scriptsDir, "snapshot-site.mjs"), ["http://127.0.0.1:9/", out, "--gap-ms", "0", "--retry-wait-ms", "100", "--max-pages", "80", "--per-group", "30", ...extra],
    { PEWP_SNAPWALL_SEAM: pathToFileURL(seamFile).href, C6_PATHS: JSON.stringify(paths), C6_LOG: log, PEWP_NO_REAL_EDGE: "1", PEWP_TEST_CPU_PCT: String(cpu) });
  const calls = fs.readFileSync(log, "utf8").split("\n").filter((x) => x.startsWith("measure ")).map((x) => x.slice(8));
  return { ...r, out, calls, launched: fs.readFileSync(log, "utf8").includes("launch"), site: J(path.join(out, "_site.json")) };
};
const info = (r) => "exit " + r.code + " | " + r.so.trim().split(/\r?\n/).pop() + " | " + r.se.slice(-300);
const lab = (r) => (r.site?.pages || []).filter((p) => p.mobile);
const groupOf = (p) => p.split("/")[1] || "/";

// an invented plumber: 60 pages, the home page and 6 groups of different sizes
const sizes = { repairs: 20, towns: 15, guides: 10, boilers: 8, drains: 4, team: 2 };
const BIG = ["/", ...Object.entries(sizes).flatMap(([g, n]) => Array.from({ length: n }, (_, i) => "/" + g + "/p" + String(i + 1).padStart(2, "0")))];

const a = await snap("a", BIG, []);
const am = [...new Set(a.calls)];
check("A1 60 pages: all 60 are fetched and saved", a.code === 0 && a.site?.pages?.length === 60 && a.site.pages.every((p) => p.status === 200 && fs.existsSync(path.join(a.out, "pages", p.slug, "raw.html.gz"))), info(a));
check("A2 12 pages are measured (the default), the home page first", am.length === 12 && am[0] === "/", JSON.stringify(am));
check("A3 then one page of each group, largest groups first, then round again", JSON.stringify(am.slice(1).map(groupOf)) === JSON.stringify(["repairs", "towns", "guides", "boilers", "drains", "team", "repairs", "towns", "guides", "boilers", "drains"]), JSON.stringify(am));
check("A4 the other 48 pages carry no browser data (no mobile, no speedTrust, no browser-mobile.json)", lab(a).length === 12 && a.site.pages.filter((p) => !p.mobile).every((p) => !("speedTrust" in p) && !fs.existsSync(path.join(a.out, "pages", p.slug, "browser-mobile.json"))), lab(a).length);
check("A5 _site.json says measured 12 of 60", a.site?.browserPages?.limit === 12 && a.site.browserPages.measured === 12 && a.site.browserPages.of === 60, JSON.stringify(a.site?.browserPages));
check("A6 an idle machine: 3 runs per measured page, runs 3, no reason", a.calls.length === 36 && a.site?.runs === 3 && !a.site.runsWhy, a.calls.length + " " + a.site?.runs + " " + a.site?.runsWhy);

const b = await snap("b", BIG, [], 80);
check("B1 load 80 %: one browser run per measured page", b.code === 0 && b.calls.length === 12 && lab(b).every((p) => p.mobile.runs === 1), info(b) + " calls " + b.calls.length);
check("B2 _site.json says runs 1 and why (the load and the limit)", b.site?.runs === 1 && /80 ?%/.test(b.site.runsWhy || "") && /35 ?%/.test(b.site.runsWhy || ""), b.site?.runs + " " + b.site?.runsWhy);

const c = await snap("c", BIG, ["--browser-pages", "0"]);
const n = await snap("n", BIG, ["--no-browser"]);
check("C1 --browser-pages 0: no browser is opened, no page is measured", c.code === 0 && !c.launched && c.calls.length === 0 && c.site?.pages?.length === 60, info(c) + " launched " + c.launched);
check("C2 --browser-pages 0 leaves _site.json in the shape of --no-browser", c.site && n.site && JSON.stringify(Object.keys(c.site)) === JSON.stringify(Object.keys(n.site)) && c.site.machineLoad === null && JSON.stringify(Object.keys(c.site.pages[1])) === JSON.stringify(Object.keys(n.site.pages[1])), JSON.stringify(Object.keys(c.site || {})) + " vs " + JSON.stringify(Object.keys(n.site || {})));

const FIVE = ["/", "/rooms/one", "/rooms/two", "/menu/lunch", "/contact"]; // an invented guest house
const d = await snap("d", FIVE, []);
check("D a site of 5 pages: all 5 measured", d.code === 0 && lab(d).length === 5 && d.site?.browserPages?.measured === 5 && d.site.browserPages.of === 5, info(d) + " " + lab(d).length);

const x = await snap("x", FIVE, ["--browser-pages", "many"]);
check("E a --browser-pages that is not a number is a usage error (exit 2), nothing fetched", x.code === 2 && !x.site, info(x));

// what reads the browser data
const rl = path.join(tmp, "rl");
fs.mkdirSync(rl, { recursive: true });
const r = await node(path.join(scriptsDir, "report-live.mjs"), ["http://127.0.0.1:9/", "--snapshot", a.out, "--cwd", rl]);
const texts = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? texts(path.join(dir, e.name)) : [fs.readFileSync(path.join(dir, e.name), "utf8")]));
const all = r.so + texts(rl).join("\n");
check("F1 report-live's speed line says measured on 12 of 60 pages", /Phone speed \(lab\)[^\n]*measured on 12 of 60 pages/.test(all), "exit " + r.code + " " + r.se.slice(-300) + (all.match(/Phone speed[^\n]*/) || [""])[0]);
check("F2 report-live's counts from the rendered pages say on how many", /without sharing tags[^\n]*measured on 12 of 60 pages/.test(all), (all.match(/without sharing tags[^\n]*/) || [""])[0]);
check("F3 report-live's speed fact says measured on 12 of 60 pages", /"lcpMedianMs"[\s\S]{0,400}?measured on 12 of 60 pages/.test(all), (all.match(/"lcpMedianMs"[\s\S]{0,200}/) || [""])[0]);
// 2026-12-23: "5 pages have no description" beside "6 pages read": the sixth was not measured, and had none either
const factsAt = (dir) => { const f = fs.readdirSync(dir, { recursive: true }).map(String).find((x) => x.endsWith("report.json")); return f ? J(path.join(dir, f))?.questions?.[0]?.facts || {} : {}; };
const f1 = factsAt(rl);
check("F6 what the raw page and the rendered page of every measured page agree on is counted on all 60 pages, and the count says so", f1.pagesWithoutDescription?.value === 60 && f1.pagesWithoutDescription.of === 60 && f1.pagesWithoutCanonical?.of === 60 && /raw page of 48 more/.test(f1.pagesWithoutDescription.source) && /without a description: 60 of 60/.test(all), JSON.stringify([f1.pagesWithoutDescription, f1.pagesWithoutCanonical]));
const mixed = path.join(tmp, "mixed"), rl2 = path.join(tmp, "rl2"), one = a.site.pages.find((p) => p.mobile);
fs.cpSync(a.out, mixed, { recursive: true }); fs.mkdirSync(rl2, { recursive: true });
const shownFile = path.join(mixed, "pages", one.slug, "browser-mobile.json"), shownPage = J(shownFile); shownPage.page.metaDescription = "written by a script"; fs.writeFileSync(shownFile, JSON.stringify(shownPage));
await node(path.join(scriptsDir, "report-live.mjs"), ["http://127.0.0.1:9/", "--snapshot", mixed, "--cwd", rl2]);
const f2 = factsAt(rl2);
check("F7 a site whose script adds a description on one page: only the measured pages count, 11 of 12", f2.pagesWithoutDescription?.value === 11 && f2.pagesWithoutDescription.of === 12 && /measured on 12 of 60 pages/.test(f2.pagesWithoutDescription.source), JSON.stringify(f2.pagesWithoutDescription));
const prf = await import(pathToFileURL(path.resolve(scriptsDir, "../../../tools/audit/checks/prf-001.mjs")).href);
const notOne = a.site?.pages?.find((p) => !p.mobile) || { slug: "none" };
const lines = prf.run({ mode: "snapshot", config: { speed: { lcpMs: 2500, cls: 0.1, tbtMs: 200 } }, psi: null, meta: a.site, pageList: [{ path: "/p", slug: notOne.slug, url: "http://127.0.0.1:9/p" }], readJson: () => null });
check("F4 the checker's skip on an unmeasured page says measured on 12 of 60 pages", /measured on 12 of 60 pages/.test(JSON.stringify(lines)), JSON.stringify(lines));

// the phrase map still knows the title of every saved page
const pm = path.join(tmp, "pm");
fs.cpSync(a.out, path.join(pm, "snapshots", "2030-01-01"), { recursive: true });
const { readPhraseFiles } = await import(pathToFileURL(path.join(scriptsDir, "lib-phrase-map.mjs")).href);
const known = readPhraseFiles(path.join(pm, "pewp"), { items: [] })["snapshots/pages.json"]?.pages || {};
check("F5 the phrase map's page titles cover all 60 pages, measured or not", Object.keys(known).length === 60 && known["/towns/p07"]?.title === "Page /towns/p07", Object.keys(known).length + " " + JSON.stringify(known["/towns/p07"]));

const lt = await node(path.join(scriptsDir, "live-target.mjs"), ["http://127.0.0.1:9/", "--cwd", path.join(tmp, "lt"), "--browser-pages", "2", "--", "--gap-ms", "0", "--max-pages", "10"],
  { PEWP_SNAPWALL_SEAM: pathToFileURL(seamFile).href, C6_PATHS: JSON.stringify(FIVE), C6_LOG: path.join(tmp, "lt.log"), PEWP_NO_REAL_EDGE: "1", PEWP_TEST_CPU_PCT: "10" });
const ltDir = (lt.so.match(/^NEW (.*)$/m) || [])[1];
check("G live-target passes --browser-pages on: 2 of 5 pages measured", ltDir && J(path.join(ltDir.trim(), "_site.json"))?.browserPages?.measured === 2, "exit " + lt.code + " " + lt.so.slice(-200) + lt.se.slice(-200));

const bad = results.filter((y) => !y.ok);
for (const y of results) console.log((y.ok ? "ok   " : "FAIL ") + y.name + (y.ok ? "" : "  <- " + y.detail));
console.log((results.length - bad.length) + "/" + results.length + " passed");
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad.length ? 1 : 0);
