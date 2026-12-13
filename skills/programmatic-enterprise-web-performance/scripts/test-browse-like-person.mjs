// Usage: node test-browse-like-person.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// BROWSE-LIKE-A-PERSON: the repo guard of CLAUDE.md rule 4 (owner 2026-12-12: "use the search boxes that are inside the browser ... use normal phrases,
// not links"). lib-browse-guard.mjs scans the non-test code under scripts/ and collector/src/ for R1 (a navigation or request to an engine host),
// R2 (an engine host written as a URL outside lib-reach-engine.mjs) and R3 (a search operator in a query string, a URL used as a query).
// PENDING holds today's sites, each with its sweep row; the wave 2 builders move them onto reachEngine and delete their entries.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W as writeFile } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const repoRoot = path.resolve(here, "..", "..", "..");   // skills/<skill>/scripts -> the repository root (the real tree, also for a mutant copy)
const P = "skills/programmatic-enterprise-web-performance/";

// every site that still builds an engine link or an operator (file relative to the skill folder; match = the start of its line; row = the sweep row)
const PENDING = [
  {"file":"scripts/ai-ask-engine.mjs","match":"const openUrl=base+'/json/new?'+encodeURIComponent(C.base);","row":"A ai-ask-engine.mjs:51-52, :77","wave":"wave 2"},
  {"file":"scripts/ai-ask-engine.mjs","match":"await cmd('Page.navigate',{url:C.base});","row":"A ai-ask-engine.mjs:51-52, :77","wave":"wave 2"},
  {"file":"scripts/import-index.mjs","match":"if (!/^site:\\S+/i.test(String(j.query || \"\"))) e.push('query is not a \"site:<host>\" search","row":"A import-index.mjs:30 (OPERATOR)","wave":"wave 2"},
  {"file":"scripts/lib-google-typed.mjs","match":"export const HOME = 'https://www.google.com/?hl=en&gl=us';","row":"A lib-google-typed.mjs:6, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/lib-google-typed.mjs","match":"if (!atHome) { await conn.send('Page.enable', {}); await conn.send('Page.navigate', { url:","row":"A lib-google-typed.mjs:6, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/local-grid.mjs","match":"for (const p of pc.points) requests.push({ id: `${slug(pc.city)}__${slug(query)}__${p.id}`","row":"A local-grid.mjs:80 (TYPED-LINK)","wave":"wave 2"},
  {"file":"scripts/local-grid.mjs","match":"const INSTRUCTIONS = \"Open the request's mapsUrl (https://www.google.com/maps/search/<quer","row":"A local-grid.mjs:80 (TYPED-LINK)","wave":"wave 2"},
  {"file":"scripts/read-bing.mjs","match":"return \"https://www.bing.com/search?q=\" + encodeURIComponent(query);","row":"A read-bing.mjs:62 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"export const BING = (q) => \"https://www.bing.com/osjson.aspx?query=\" + encodeURIComponent(","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"export const GSQ = (q) => \"https://suggestqueries.google.com/complete/search?client=firefo","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"export const GWS = (q) => \"https://www.google.com/complete/search?client=gws-wiz&xssi=t&hl","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"export const BINGMAPS = (q, c, d = 0.03) => \"https://www.bing.com/maps/overlaybfpr?q=\" + e","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"export const ADS = \"https://adstransparency.google.com/anji/_/rpc/SearchService/SearchCrea","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/request-lane.mjs","match":"wr(path.join(dir, advertiser + \"-google-transparency.json\"), { advertiser, library: \"googl","row":"A request-lane.mjs:22-26 (FETCH)","wave":"wave 2"},
  {"file":"scripts/vantage.mjs","match":"export const ORIGINS = [\"https://www.google.com\", \"https://www.bing.com\"];","row":"A vantage.mjs:37, :255-257, :513 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/vantage.mjs","match":"export const GOOGLE_HOME = \"https://www.google.com/?gl=us&hl=en\";","row":"A vantage.mjs:37, :255-257, :513 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-browser-engines.json","match":"\"base\": \"https://chatgpt.com/\",","row":"A work-browser-engines.json:15, :34, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-browser-engines.json","match":"\"origin\": \"https://chatgpt.com\",","row":"A work-browser-engines.json:15, :34, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-browser-engines.json","match":"\"base\": \"https://gemini.google.com/app\",","row":"A work-browser-engines.json:15, :34, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-browser-engines.json","match":"\"origin\": \"https://gemini.google.com\",","row":"A work-browser-engines.json:15, :34, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-browser-engines.json","match":"\"url\": \"https://www.perplexity.ai/\",","row":"A work-browser-engines.json:15, :34, :50 (NAVIGATE)","wave":"wave 2"},
  {"file":"scripts/work-lane.mjs","match":"let r; try { r = await evalFn(\"https://www.bing.com/osjson.aspx?query=\" + encodeURICompone","row":"A work-lane.mjs:35, :59","wave":"wave 2"},
  {"file":"scripts/work-lane.mjs","match":"tab = await V.openPlain(cdp, \"https://www.bing.com/\");","row":"A work-lane.mjs:35, :59","wave":"wave 2"},
  {"file":"collector/src/bing-local.mjs","match":"await ctx.grantPermissions(['geolocation'], { origin: 'https://www.bing.com' });","row":"A bing-local.mjs:52 (NAVIGATE)","wave":"wave 2"},
  {"file":"collector/src/bing-local.mjs","match":"await page.goto('https://www.bing.com/maps?q=' + encodeURIComponent(query) + '&cp=' + lat ","row":"A bing-local.mjs:52 (NAVIGATE)","wave":"wave 2"},
  {"file":"collector/src/bing-local.mjs","match":"const cookies = await ctx.cookies('https://www.bing.com');","row":"A bing-local.mjs:52 (NAVIGATE)","wave":"wave 2"},
  {"file":"collector/src/bing-local.mjs","match":"'-H', 'Referer: ' + (h['referer'] || 'https://www.bing.com/maps'),","row":"A bing-local.mjs:52 (NAVIGATE)","wave":"wave 2"},
  {"file":"collector/src/business-profile.mjs","match":"const href = new URL(a.attrs.href || '', 'https://www.google.com/').href;","row":"A business-profile.mjs:143-144 (NAVIGATE); :52 is a base for relative links, not a load","wave":"wave 2"},
  {"file":"collector/src/business-profile.mjs","match":"if (/^\\d{8,}$/.test(s) || feature) return 'https://www.google.com/maps?cid=' + (feature ? ","row":"A business-profile.mjs:143-144 (NAVIGATE); :52 is a base for relative links, not a load","wave":"wave 2"},
  {"file":"collector/src/business-profile.mjs","match":"if (/^ChIJ[\\w-]+$/.test(s)) return 'https://www.google.com/maps/place/?q=place_id:' + s + ","row":"A business-profile.mjs:143-144 (NAVIGATE); :52 is a base for relative links, not a load","wave":"wave 2"},
  {"file":"collector/src/collect-to-captures.mjs","match":"const base = { engine, countSource: indexCountSource(engine), query: 'site:' + b.domain, c","row":"A collect-to-captures.mjs:94 (OPERATOR label)","wave":"wave 2"},
  {"file":"collector/src/keep-pages.mjs","match":"writeKept(dir, 'wall.json', JSON.stringify({ wallKind: rec.wall || null, wallText: rec.wal","row":"A keep-pages.mjs:42 (recorded built URL)","wave":"wave 2"},
  {"file":"collector/src/mapsList.mjs","match":"if (lat != null && lng != null) return 'https://www.google.com/maps/search/' + q + '/@' + ","row":"A sources-extra.mjs:60 / mapsList.mjs:9-10 (NAVIGATE); :46 is a base for relative links","wave":"wave 2"},
  {"file":"collector/src/mapsList.mjs","match":"return 'https://www.google.com/maps/search/' + q + '?hl=en&gl=us';","row":"A sources-extra.mjs:60 / mapsList.mjs:9-10 (NAVIGATE); :46 is a base for relative links","wave":"wave 2"},
  {"file":"collector/src/mapsList.mjs","match":"const abs = (el) => { const raw = el ? el.getAttribute('href') : null; if (!raw) return nu","row":"A sources-extra.mjs:60 / mapsList.mjs:9-10 (NAVIGATE); :46 is a base for relative links","wave":"wave 2"},
  {"file":"collector/src/profile.mjs","match":"directories: [{ name: 'yelp', url: 'https://www.yelp.com/search?find_desc=real+estate+agen","row":"C profile.mjs:37 (review-site directory URL, HEAD decides)","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const abs = (el) => { const raw = el ? el.getAttribute('href') : null; if (!raw) return nu","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const url = 'https://trends.google.com/trends/explore?geo=' + encodeURIComponent(geo || 'U","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const REP_URL = { google: () => GOOGLE_HOME, bbb: (q) => 'https://www.bbb.org/search?find_","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"? 'https://adstransparency.google.com/?region=US'","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":": 'https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=US&q=' +","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const url = 'https://www.bing.com/search?q=' + encodeURIComponent(query) + '&cc=us&setlang","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"try { html = await bingFetch('site:' + d, socksPort); } catch (e) { html = ''; }","row":"A sources-extra.mjs:90,147,196-200,221-222,294","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const r = await fetchDirect({ url: 'https://www.google.com/complete/search?client=chrome&h","row":"A sources.mjs:32,37,61,73-74,79,89","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const r = await fetchDirect({ url: 'https://www.bing.com/osjson.aspx?query=' + encodeURICo","row":"A sources.mjs:32,37,61,73-74,79,89","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, typed: { quer","row":"A sources.mjs:32,37,61,73-74,79,89","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const url = 'https://www.google.com/maps/search/' + encodeURIComponent(job.s.query) + '/@'","row":"A sources.mjs:32,37,61,73-74,79,89","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const url = 'https://www.bing.com/search?q=' + encodeURIComponent(job.s.query) + '&cc=us&s","row":"A sources.mjs:32,37,61,73-74,79,89","wave":"wave 2"},
  {"file":"scripts/ai-ask-engine.mjs","match":"let target=await fetch(openUrl,{method:'PUT'","row":"A ai-ask-engine.mjs:51-52, :77 (indirect, GUARD2)","wave":"wave 2"},
  {"file":"scripts/vantage.mjs","match":"const g = await openPage(cdp, FOOTER_URL);","row":"A vantage.mjs:292 FOOTER_URL (indirect via vantage's own helper, GUARD2; owner J4)","wave":"wave 2"},
  {"file":"scripts/ai-ask-engine.mjs","match":"if(!target||!target.webSocketDebuggerUrl){ target=await fetch(openUrl","row":"A ai-ask-engine.mjs:51-52, :77 (indirect, GUARD2)","wave":"wave 2"},
  {"file":"scripts/work-lane.mjs","match":"let r; try { r = await evalFn(\"https://www.bing.com/osjson.aspx","row":"A work-lane.mjs:35 (indirect, GUARD2; owner B3)","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const r = await readPage({ url, selector: 'widget, .widget, trends-widget'","row":"A sources-extra.mjs:90,147,196-200,221-222,294 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/sources-extra.mjs","match":"const { stdout } = await pexec('curl.exe', ['-s', '-m', '25', '--socks5-hostname', '127.0.0.1:' + socksPort, '-A', DIR_UA, url]","row":"A sources-extra.mjs:90,147,196-200,221-222,294 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"try { return await withSwap(pid, headless, (p, h) => readPage({ url, typed: { query: job.s.query }","row":"A sources.mjs:32,37,61,73-74,79,89 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'a[href*=","row":"A sources.mjs:32,37,61,73-74,79,89 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/sources.mjs","match":"const { r, swaps } = await withSwap(pid, headless, (p, h) => readPage({ url, selector: 'li.b_algo","row":"A sources.mjs:32,37,61,73-74,79,89 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/stream-collect.mjs","match":"try { const { stdout } = await pexec('curl.exe', ['-s','-m','20','--socks5-hostname'","row":"A stream-collect.mjs:28 (indirect, GUARD2; owner B2)","wave":"wave 2"},
  {"file":"collector/src/stream-collect.mjs","match":"const url = 'https://www.google.com/complete/search?client=firefox&hl=en&q=' + encodeURICo","row":"A stream-collect.mjs:28 (NOT CHECKED)","wave":"wave 2"},
  {"file":"collector/src/us-browser-reader.mjs","match":"const url = 'https://trends.google.com/trends/explore?geo=' + encodeURIComponent(geo) + '&","row":"A us-browser-reader.mjs:248, :298, :331","wave":"wave 2"},
  {"file":"collector/src/us-browser-reader.mjs","match":"const url = 'https://trends.google.com/trends/explore?geo=' + encodeURIComponent(geo) + '&","row":"A us-browser-reader.mjs:248, :298, :331","wave":"wave 2"}
];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const g = await import(pathToFileURL(path.join(dir, "lib-browse-guard.mjs")).href + "?" + Math.random());
  const real = g.scan(repoRoot);
  const unlisted = real.filter((v) => !g.isPending(v, PENDING.map((p) => ({ ...p, file: P + p.file }))));
  check("the repo: every R1-R3 site is in PENDING (a new one fails here)", unlisted.length === 0, JSON.stringify(unlisted.slice(0, 4)));
  const stale = PENDING.filter((p) => !real.some((v) => v.file === P + p.file && v.text.includes(p.match)));
  check("PENDING: every entry still matches a line of its file (a fixed site must leave PENDING)", stale.length === 0, JSON.stringify(stale.slice(0, 3)));
  const bad = PENDING.filter((p) => !p.row || p.wave !== "wave 2" || !p.file || !p.match);
  check("PENDING: every entry names its file, its sweep row and 'wave 2'", bad.length === 0 && PENDING.length > 0, JSON.stringify(bad.slice(0, 3)));
  const noReason = g.EXEMPT.filter((e) => !e.reason || String(e.reason).trim().length < 20);
  check("EXEMPT: every entry carries the owner's reason (g3)", g.EXEMPT.length > 0 && noReason.length === 0, JSON.stringify(noReason));
  const gone = g.EXEMPT.filter((e) => { try { return !fs.readFileSync(path.join(repoRoot, e.file), "utf8").includes(e.match); } catch { return true; } });
  check("EXEMPT: every entry still matches a line of its file", gone.length === 0, JSON.stringify(gone.map((e) => e.file)));
  check("EXEMPT: the Maps tbm=map&pb= request, the keyed Bing Webmaster API and the Trends widgetdata host are the only exceptions", g.EXEMPT.every((e) => /tbm=map|ssl\.bing\.com\/webmaster\/api\.svc|const TRENDS_HOST = 'https:\/\/trends\.google\.com';/.test(e.match)),JSON.stringify(g.EXEMPT.map((e) => e.match)));
  // a scratch tree
  const t = mkTmp("browseguard");
  const S1 = "skills/programmatic-enterprise-web-performance/scripts/", C1 = "skills/programmatic-enterprise-web-performance/collector/src/";
  try {
    writeFile(path.join(t, S1, "bad-nav.mjs"), "await conn.send('Page.navigate', { url: 'https://www.google.com/search?q=' + q });\n");
    writeFile(path.join(t, S1, "bad-lit.mjs"), "export const U = 'https://www.bing.com/search?q=x';\n");
    writeFile(path.join(t, C1, "bad-op.mjs"), "const query = 'site:' + domain;\nconst q2 = \x60inurl:\${x}\x60;\n");
    writeFile(path.join(t, C1, "bad-urlq.mjs"), "await typeQuery(conn, pageUrl, opts);\n");
    writeFile(path.join(t, S1, "ok.mjs"), "// the old way was https://www.google.com/search?q=x and 'site:' + d\nconst fine = 'https://example.org/'; const api = 'https://www.googleapis.com/x';\nawait typeQuery(conn, phrase, opts);\n");
    writeFile(path.join(t, S1, "test-thing.mjs"), "const u = 'https://www.google.com/search?q=x'; const q = 'site:' + x;\n");
    writeFile(path.join(t, S1, "lib-reach-engine.mjs"), "const spec = 'https://www.google.com/';\n");
    const v = g.scan(t, { exempt: [] });
    const by = (f) => v.filter((x) => x.file.endsWith(f));
    check("R1: a Page.navigate to an engine host is flagged as R1 with file and line", by("bad-nav.mjs").length === 1 && by("bad-nav.mjs")[0].kind === "R1" && by("bad-nav.mjs")[0].line === 1, JSON.stringify(v));
    check("R2: an engine host written as a URL outside lib-reach-engine.mjs is flagged as R2", by("bad-lit.mjs").length === 1 && by("bad-lit.mjs")[0].kind === "R2", JSON.stringify(by("bad-lit.mjs")));
    check("R3: an operator in a query string is flagged (site: and a template inurl:)", by("bad-op.mjs").length === 2 && by("bad-op.mjs").every((x) => x.kind === "R3"), JSON.stringify(by("bad-op.mjs")));
    check("R3: a URL passed as the query of typeQuery is flagged", by("bad-urlq.mjs").length === 1 && by("bad-urlq.mjs")[0].kind === "R3", JSON.stringify(by("bad-urlq.mjs")));
    check("a comment, a googleapis.com API, a typed phrase, a test file and lib-reach-engine.mjs are not flagged", by("ok.mjs").length === 0 && by("test-thing.mjs").length === 0 && by("lib-reach-engine.mjs").length === 0, JSON.stringify(v.filter((x) => /ok\.mjs|test-thing|lib-reach/.test(x.file))));
    writeFile(path.join(t, S1, "bad-nav2.mjs"), "await conn.send('Page.navigate', { url: 'https://chat.openai.com/?q=' + q });\nawait conn.send('Page.navigate', { url: 'https://copilot.microsoft.com/?q=' + q });\nawait conn.send('Page.navigate', { url: 'https://duckduckgo.com/?q=' + q });\n");
    const v2 = g.scan(t, { exempt: [] }).filter((x) => x.file.endsWith("bad-nav2.mjs"));
    check("R1: a navigate to chat.openai.com, copilot.microsoft.com and duckduckgo.com is flagged (3 lines, R1)", v2.length === 3 && v2.every((x) => x.kind === "R1"), JSON.stringify(v2));
    // indirect navigates (BROWSE-GUARD2): an engine URL held in a variable or passed to a helper in the same file
    writeFile(path.join(t, S1, "ind-var.mjs"), "const u = 'https://www.google.com/search?q=' + q;\nawait conn.send('Page.navigate', { url: u });\nconst target = GOOGLE_HOME;\nawait page.goto(target);\n");
    writeFile(path.join(t, S1, "ind-helper.mjs"), "async function go(u) {\n  await conn.send('Page.navigate', { url: u });\n}\nawait go('https://www.bing.com/search?q=x');\n");
    writeFile(path.join(t, S1, "ind-clean.mjs"), "const u = 'https://example.org/';\nawait conn.send('Page.navigate', { url: u });\nasync function go2(w) {\n  await conn.send('Page.navigate', { url: w });\n}\nawait go2('https://example.org/x');\nconst other = 'a';\nawait page.goto(u2);\n");
    const vi = g.scan(t, { exempt: [] });
    const iv = vi.filter((x) => x.file.endsWith("ind-var.mjs")).filter((x) => x.kind === "R1").map((x) => x.line);
    check("indirect (i): an engine URL held in a const and then passed to Page.navigate or goto is flagged R1 on the navigate line", iv.includes(2) && iv.includes(4), JSON.stringify(vi.filter((x) => x.file.endsWith("ind-var.mjs"))));
    const ih = vi.filter((x) => x.file.endsWith("ind-helper.mjs"));
    check("indirect (ii): a helper that navigates its argument, called with an engine URL, is flagged R1 on the call line", ih.some((x) => x.line === 4 && x.kind === "R1"), JSON.stringify(ih));
    check("indirect (iii): a non-engine URL through a variable or a helper stays clean", vi.filter((x) => x.file.endsWith("ind-clean.mjs")).length === 0, JSON.stringify(vi.filter((x) => x.file.endsWith("ind-clean.mjs"))));
    const ex = g.scan(t, { exempt: [{ file: S1 + "bad-nav.mjs", match: "Page.navigate", reason: "a reason of the owner" }] });
    check("an EXEMPT line is not flagged", ex.every((x) => !x.file.endsWith("bad-nav.mjs")), JSON.stringify(ex));
  } finally { rmTmp(t); }
  // CLAUDE.md rule 4 carries the owner's words and names the three tests
  const claude = fs.existsSync(path.join(repoRoot, "CLAUDE.md")) ? fs.readFileSync(path.join(repoRoot, "CLAUDE.md"), "utf8").replace(/\n\s+/g, " ") : "";
  check("CLAUDE.md rule 4 holds the owner's words and names test-browse-like-person.mjs, test-reach-engine.mjs and test-google-typed-guard.mjs", /use the search boxes that are inside the browser/.test(claude) && /use normal phrases, not links/.test(claude) && /test-browse-like-person\.mjs/.test(claude) && /test-reach-engine\.mjs/.test(claude) && /test-google-typed-guard\.mjs/.test(claude), claude.length ? "rule 4 text not found" : "CLAUDE.md missing");
  return results;
}

const GB = "lib-browse-guard.mjs";
const MUTANTS = [
  { name: "g1 the scan finds no engine URL", patches: [{ file: GB, from: "if (URL_LITERAL.test(text)) at(NAV_VERB.test(text) ? 'R1' : 'R2');", to: "if (false) at(NAV_VERB.test(text) ? 'R1' : 'R2');" }], expect: [/^R1: a Page\.navigate/, /^R2:/] },
  { name: "g2 the scan finds no operator", patches: [{ file: GB, from: "if (OPERATOR_IN_STRING.test(text) || URL_AS_QUERY.test(text)) at('R3');", to: "if (false) at('R3');" }], expect: [/^R3: an operator/, /^R3: a URL passed/] },
  { name: "f2 duckduckgo dropped from the guard hosts", patches: [{ file: GB, from: "|duckduckgo\\\\.com", to: "" }], expect: [/^R1: a navigate to chat\.openai\.com/] },
  { name: "g4 the variable data-flow step removed", patches: [{ file: GB, from: "else if ((INDIRECT_VERB.test(text) && [...tainted[i]].some((n) => word(n, text))) || (viaHelper && [...tainted[i]].some((n) => word(n, text)))) at('R1');", to: "" }], expect: [/^indirect \(i\)/] },
  { name: "g5 the helper step removed", patches: [{ file: GB, from: "at(NAV_VERB.test(text) || viaHelper ? 'R1' : 'R2')", to: "at(NAV_VERB.test(text) ? 'R1' : 'R2')" }], expect: [/^indirect \(ii\)/] },
  { name: "g3 an EXEMPT entry with no reason", patches: [{ file: GB, from: "reason: 'owner: the Google Maps tbm=map&pb= plain HTTP request is exempt (a plain request, no page, has not walled)'", to: "reason: ''" }], expect: [/^EXEMPT: every entry carries/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-browse-like-person.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "BROWSE LIKE A PERSON", scenarios, MUTANTS, scriptsDir, argv: A }));
}
