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
  { file: "scripts/lib-google-crawl.mjs", match: 'export const RRT_URL = "https://search.google.com/test/rich-results";', row: "GOOGLE-CRAWL: the Rich Results Test address is loaded by a built link (UNIFY merge of check/seo/google-crawl-check; move onto reachEngine)", wave: "wave 2" },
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
  check("PENDING: every entry names its file, its sweep row and 'wave 2'", bad.length === 0, JSON.stringify(bad.slice(0, 3)));
  const noReason = g.EXEMPT.filter((e) => !e.reason || String(e.reason).trim().length < 20);
  check("EXEMPT: every entry carries the owner's reason (g3)", g.EXEMPT.length > 0 && noReason.length === 0, JSON.stringify(noReason));
  const gone = g.EXEMPT.filter((e) => { try { return !fs.readFileSync(path.join(repoRoot, e.file), "utf8").includes(e.match); } catch { return true; } });
  check("EXEMPT: every entry still matches a line of its file", gone.length === 0, JSON.stringify(gone.map((e) => e.file)));
  check("EXEMPT: the Maps tbm=map&pb= request, the keyed Bing Webmaster API and OmniFrame's own network requests (reason 'owner 2026-12-12 16:52: OmniFrame network request') are the only exceptions", g.EXEMPT.every((e) => /tbm=map|ssl\.bing\.com\/webmaster\/api\.svc/.test(e.match) || e.reason.startsWith("owner 2026-12-12 16:52: OmniFrame network request")), JSON.stringify(g.EXEMPT.map((e) => e.match)));
  const sug = g.EXEMPT.filter((e) => /complete\/search|osjson/.test(e.match)), SUGWHY = "owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02";
  check("EXEMPT: the Google and Bing suggest requests sit in sources.mjs and request-lane.mjs, each with the owner's reason", ["collector/src/sources.mjs", "scripts/request-lane.mjs"].every((f) => ["google.com/complete/search", "osjson.aspx"].every((m) => sug.some((e) => e.file === P + f && e.match === m && e.reason === SUGWHY))), JSON.stringify(sug));
  check("EXEMPT: the Trends widgetdata host (the TRENDS-FIX network read) is exempt with the owner's 16:52 reason", g.EXEMPT.some((e) => e.match === "const TRENDS_HOST = 'https://trends.google.com';" && e.reason.startsWith("owner 2026-12-12 16:52: OmniFrame network request")), JSON.stringify(g.EXEMPT.map((e) => e.match)));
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
    writeFile(path.join(t, S1, "bad-nav3.mjs"), ["https://www.google.co.uk/search?q=", "https://www.google.de/search?q=", "https://www.google.com.eg/search?q=", "https://images.google.com/search?q=", "https://www.bing.com/search?q=", "https://gemini.google.com/app?q="].map((u) => "await conn.send('Page.navigate', { url: '" + u + "' + q });").join("\n") + "\nconst ok = 'https://www.googleapis.com/x'; await conn.send('Page.navigate', { url: 'https://www.example.de/' });\n");
    const v3 = g.scan(t, { exempt: [] }).filter((x) => x.file.endsWith("bad-nav3.mjs"));
    check("R1: a navigate to google.co.uk, google.de, google.com.eg, images.google.com, bing and gemini is flagged (6 lines, R1); googleapis and example.de are not", v3.length === 6 && v3.every((x) => x.kind === "R1" && x.line <= 6), JSON.stringify(v3));
    // suggest-like addresses (HEAD 2026-12-12 16:41): only the two owner lines are allowed; any other suggest host or path is R4
    writeFile(path.join(t, S1, "bad-sug.mjs"), ["const a = 'https://suggestqueries.example-search.net/x?q=' + q;", "const b = 'https://www.example-search.net/AS/Suggestions?q=' + q;", "const c = 'https://api.example-search.net/ac/?q=' + q;", "const d = 'https://www.example-search.net/complete/search?q=' + q;"].join("\n") + "\n");
    writeFile(path.join(t, S1, "ok-sug.mjs"), "// the old way: https://suggestqueries.example-search.net/x?q=\nconst docs = 'https://example.org/autocomplete-docs';\n");
    const vs = g.scan(t, { exempt: [] });
    check("R4: a suggest-like host or path outside EXEMPT is flagged (suggestqueries on a new host, /AS/Suggestions, an ac/ path, /complete/search)", vs.filter((x) => x.file.endsWith("bad-sug.mjs") && x.kind === "R4").map((x) => x.line).join() === "1,2,3,4" && vs.filter((x) => x.file.endsWith("ok-sug.mjs")).length === 0, JSON.stringify(vs.filter((x) => /sug/.test(x.file))));
    writeFile(path.join(t, C1, "sources.mjs"), "const r = await fetchDirect({ url: 'https://www.google.com/complete/search?client=chrome&hl=en&gl=us&q=' + encodeURIComponent(q) });\nconst b = await fetchDirect({ url: 'https://www.bing.com/osjson.aspx?query=' + encodeURIComponent(q) });\n");
    writeFile(path.join(t, S1, "request-lane.mjs"), "export const BING = (q) => 'https://www.bing.com/osjson.aspx?query=' + encodeURIComponent(q);\nexport const GSQ = (q) => 'https://suggestqueries.google.com/complete/search?client=firefox&q=' + encodeURIComponent(q);\n");
    const own = g.scan(t, { exempt: g.EXEMPT }).filter((x) => /(sources|request-lane)\.mjs$/.test(x.file));
    check("EXEMPT: the two suggest requests in sources.mjs and request-lane.mjs are not flagged", own.length === 0, JSON.stringify(own));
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
  { name: "g1 the scan finds no engine URL", patches: [{ file: GB, from: "if (URL_LITERAL.test(text)) at(NAV_VERB.test(text) || viaHelper ? 'R1' : 'R2');", to: "if (false) at(NAV_VERB.test(text) || viaHelper ? 'R1' : 'R2');" }], expect: [/^R1: a Page\.navigate/, /^R2:/] },
  { name: "g2 the scan finds no operator", patches: [{ file: GB, from: "if (OPERATOR_IN_STRING.test(text) || URL_AS_QUERY.test(text)) at('R3');", to: "if (false) at('R3');" }], expect: [/^R3: an operator/, /^R3: a URL passed/] },
  { name: "f2 duckduckgo dropped from the guard hosts", patches: [{ file: GB, from: "|duckduckgo\\\\.com", to: "" }], expect: [/^R1: a navigate to chat\.openai\.com/] },
  { name: "g4 the variable data-flow step removed", patches: [{ file: GB, from: "else if ((INDIRECT_VERB.test(text) && [...tainted[i]].some((n) => word(n, text))) || (viaHelper && [...tainted[i]].some((n) => word(n, text)))) at('R1');", to: "" }], expect: [/^indirect \(i\)/] },
  { name: "g5 the helper step removed", patches: [{ file: GB, from: "at(NAV_VERB.test(text) || viaHelper ? 'R1' : 'R2')", to: "at(NAV_VERB.test(text) ? 'R1' : 'R2')" }], expect: [/^indirect \(ii\)/] },
  { name: "z1 the guard host list knows only google.com", patches: [{ file: GB, from: "google\\\\.(?:com?\\\\.)?[a-z]{2,3}", to: "google\\\\.com" }], expect: [/^R1: a navigate to google\.co\.uk/] },
  { name: "m1 the sources.mjs suggest EXEMPT row deleted", patches: [{ file: GB, from: "  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources.mjs', match: 'google.com/complete/search',", to: "  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources.mjs', match: 'never-matches-this',"}], expect: [/^the repo: every R1-R3 site/, /^EXEMPT: the two suggest requests/, /^EXEMPT: every entry still matches/] },
  { name: "m2 the scan finds no suggest-like address", patches: [{ file: GB, from: "if (SUGGEST_LIKE.test(text)) at('R4');", to: "if (false) at('R4');" }], expect: [/^R4: a suggest-like/] },
  { name: "g3 an EXEMPT entry with no reason", patches: [{ file: GB, from: "reason: 'owner: the Google Maps tbm=map&pb= plain HTTP request is exempt (a plain request, no page, has not walled)'", to: "reason: ''" }], expect: [/^EXEMPT: every entry carries/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-browse-like-person.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "BROWSE LIKE A PERSON", scenarios, MUTANTS, scriptsDir, argv: A }));
}