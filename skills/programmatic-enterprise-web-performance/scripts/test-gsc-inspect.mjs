#!/usr/bin/env node
// Usage: node test-gsc-inspect.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// GOOGLE-CRAWL-CHECK R3 (AUDIT head, 2026-12-14): the Search Console URL Inspection API reader for the domains Omnikom holds in its own Search Console account. The key is read by NAME
// (GOOGLE_SERVICE_ACCOUNT_JSON, through lib-google-auth.mjs) and never printed; a domain we do not hold is a BLOCKED row that says what unblocks it, and NO request is made for it.
// FIXTURES ONLY: a mocked fetch that records every request. No network, no key, no token endpoint.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp, W } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const TOKEN = "ya29.FIXTURE-TOKEN-never-printed";
const SITES = { siteEntry: [
  { siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" },
  { siteUrl: "https://other.org/shop/", permissionLevel: "siteFullUser" },
  { siteUrl: "sc-domain:unverified.net", permissionLevel: "siteUnverifiedUser" },
] };
const ANSWER = { inspectionResult: {
  inspectionResultLink: "https://search.google.com/search-console/inspect?resource_id=sc-domain:example.com",
  indexStatusResult: { verdict: "PASS", coverageState: "Submitted and indexed", robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED", lastCrawlTime: "2026-12-10T10:15:00Z", pageFetchState: "SUCCESSFUL", googleCanonical: "https://www.example.com/", userCanonical: "https://www.example.com/", crawledAs: "MOBILE" },
  richResultsResult: { verdict: "PASS", detectedItems: [{ richResultType: "Breadcrumbs", items: [{ name: "Unnamed item" }] }, { richResultType: "FAQ", items: [{ name: "a", issues: [{ issueMessage: "Missing field", severity: "WARNING" }] }, { name: "b" }] }] },
} };

// a mocked Search Console: records every request; inspect(body) -> { status, json }
function mockFetch(inspect) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), method: init.method || "GET", auth: (init.headers || {}).authorization || (init.headers || {}).Authorization || "", body });
    if (/\/webmasters\/v3\/sites$/.test(String(url))) return { status: 200, ok: true, json: async () => SITES, text: async () => JSON.stringify(SITES) };
    const r = inspect(body);
    return { status: r.status, ok: r.status < 300, json: async () => r.json, text: async () => JSON.stringify(r.json) };
  };
  return { fn, calls };
}

async function scenarios(dir) {
  const results = [], check = checker(results);
  const href = (f) => pathToFileURL(path.join(dir, f)).href + "?" + Math.random();
  const m = await import(href("lib-gsc-inspect.mjs")).catch((e) => ({ missing: String(e.message) }));
  const s = await import(href("gsc-inspect.mjs")).catch((e) => ({ missing: String(e.message) }));
  if (m.missing || s.missing) { check("the reader exists: lib-gsc-inspect.mjs and gsc-inspect.mjs load", false, JSON.stringify({ lib: m.missing, cli: s.missing })); return results; }
  const sites = SITES.siteEntry;

  // which property holds a page
  check("held: a page of a domain property we own is held by sc-domain:<domain> (www and sub-domains included)", m.heldProperty(sites, "https://www.example.com/a/") === "sc-domain:example.com" && m.heldProperty(sites, "https://example.com/") === "sc-domain:example.com" && m.heldProperty(sites, "https://shop.example.com/x") === "sc-domain:example.com", JSON.stringify(["https://www.example.com/a/", "https://example.com/", "https://shop.example.com/x"].map((u) => m.heldProperty(sites, u))));
  check("held: a page under a URL-prefix property we hold is held by that prefix; one outside it is not", m.heldProperty(sites, "https://other.org/shop/item") === "https://other.org/shop/" && m.heldProperty(sites, "https://other.org/blog/") === null, JSON.stringify([m.heldProperty(sites, "https://other.org/shop/item"), m.heldProperty(sites, "https://other.org/blog/")]));
  check("held: a domain that only ENDS with a held domain's letters is not held (notexample.com)", m.heldProperty(sites, "https://notexample.com/") === null, String(m.heldProperty(sites, "https://notexample.com/")));
  check("held: a property we only have as an unverified user is not held", m.heldProperty(sites, "https://unverified.net/") === null, String(m.heldProperty(sites, "https://unverified.net/")));

  // the mocked answer is read
  const ok = mockFetch(() => ({ status: 200, json: ANSWER }));
  const rows = await m.inspectUrls({ urls: ["https://www.example.com/"], token: TOKEN, fetchFn: ok.fn, base: "https://gsc.test", sleep: async () => {} });
  const r0 = rows[0] || {};
  check("R3: the mocked answer is read: index state, last crawl, crawl allowed, page fetch, canonical, crawled as", r0.status === "READ" && r0.property === "sc-domain:example.com" && r0.index && r0.index.verdict === "PASS" && r0.index.coverageState === "Submitted and indexed" && r0.index.lastCrawlTime === "2026-12-10T10:15:00Z" && r0.index.robotsTxtState === "ALLOWED" && r0.index.indexingState === "INDEXING_ALLOWED" && r0.index.pageFetchState === "SUCCESSFUL" && r0.index.googleCanonical === "https://www.example.com/" && r0.index.crawledAs === "MOBILE", JSON.stringify(r0).slice(0, 600));
  check("R3: the rich results of the answer are read: verdict and each type with its item count and issue count", r0.richResults && r0.richResults.verdict === "PASS" && JSON.stringify(r0.richResults.items) === JSON.stringify([{ type: "Breadcrumbs", count: 1, issues: 0 }, { type: "FAQ", count: 2, issues: 1 }]), JSON.stringify(r0.richResults));
  const post = ok.calls.find((c) => c.method === "POST") || {};
  check("R3: the request: POST <base>/v1/urlInspection/index:inspect with the page, the property it is held under and the language; the token only in the Authorization header", post.url === "https://gsc.test/v1/urlInspection/index:inspect" && post.body && post.body.inspectionUrl === "https://www.example.com/" && post.body.siteUrl === "sc-domain:example.com" && post.body.languageCode === "en-US" && post.auth === "Bearer " + TOKEN && !post.url.includes(TOKEN) && !JSON.stringify(post.body).includes(TOKEN), JSON.stringify(post).replace(TOKEN, "(token)"));
  check("R3: the token is in no row", !JSON.stringify(rows).includes(TOKEN), "the token is in a row");

  // the not-held path
  const nh = mockFetch(() => ({ status: 200, json: ANSWER }));
  const rows2 = await m.inspectUrls({ urls: ["https://www.example.com/", "https://stranger.io/"], token: TOKEN, fetchFn: nh.fn, base: "https://gsc.test", sleep: async () => {} });
  const stranger = rows2[1] || {};
  check("R3: a domain we do not hold is a BLOCKED row that says what unblocks it", stranger.status === "BLOCKED" && /not held|no property/i.test(stranger.reason || "") && /Search Console/.test(stranger.unblocks || "") && /DNS|verify/i.test(stranger.unblocks || ""), JSON.stringify(stranger));
  check("R3: and NO request is made for it (one inspect request only, for the held page)", nh.calls.filter((c) => c.method === "POST").length === 1 && !nh.calls.some((c) => c.body && /stranger/.test(JSON.stringify(c.body))), JSON.stringify(nh.calls.map((c) => c.method + " " + c.url + " " + JSON.stringify(c.body))));
  const none = mockFetch(() => ({ status: 200, json: ANSWER }));
  await m.inspectUrls({ urls: ["https://stranger.io/", "https://notexample.com/"], token: TOKEN, fetchFn: none.fn, base: "https://gsc.test", sleep: async () => {} });
  check("R3: with no held page the account is asked for its property list only (no inspect request at all)", none.calls.every((c) => c.method === "GET"), JSON.stringify(none.calls.map((c) => c.method)));

  // Google's refusals
  const f403 = mockFetch(() => ({ status: 403, json: { error: { message: "User does not have sufficient permission for site" } } }));
  const rows3 = await m.inspectUrls({ urls: ["https://www.example.com/"], token: TOKEN, fetchFn: f403.fn, base: "https://gsc.test", sleep: async () => {} });
  check("R3: a 403 is a BLOCKED row (the service account is not a user of the property), with what unblocks it", rows3[0].status === "BLOCKED" && /403/.test(rows3[0].reason) && /service.account/i.test(rows3[0].unblocks), JSON.stringify(rows3[0]));
  const f429 = mockFetch(() => ({ status: 429, json: { error: { message: "Quota exceeded" } } }));
  const rows4 = await m.inspectUrls({ urls: ["https://www.example.com/", "https://www.example.com/a/", "https://www.example.com/b/"], token: TOKEN, fetchFn: f429.fn, base: "https://gsc.test", sleep: async () => {} });
  check("R3: a 429 (the API's quota) is BLOCKED for that page and the others, and no further request is made after it", rows4.length === 3 && rows4.every((r) => r.status === "BLOCKED" && /429|quota/i.test(r.reason)) && f429.calls.filter((c) => c.method === "POST").length === 1, JSON.stringify({ n: f429.calls.filter((c) => c.method === "POST").length, rows: rows4.map((r) => r.status) }));
  const gaps = []; const slow = mockFetch(() => ({ status: 200, json: ANSWER }));
  await m.inspectUrls({ urls: ["https://www.example.com/", "https://www.example.com/a/"], token: TOKEN, fetchFn: slow.fn, base: "https://gsc.test", sleep: async (ms) => { gaps.push(ms); } });
  check("R3: one request at a time, at least a second apart", gaps.some((ms) => ms >= 1000), JSON.stringify(gaps));

  // the command: <pewp> --urls ...; the key by name, never printed
  const t = mkTmp("gscinspect"), pewp = path.join(t, "site-checks", "example.com", ".pewp");
  fs.mkdirSync(pewp, { recursive: true });
  const lines = [];
  const rr = mockFetch(() => ({ status: 200, json: ANSWER }));
  const r1 = await s.run([pewp, "--urls", "https://www.example.com/,https://stranger.io/"], { out: (l) => lines.push(l), fetchFn: rr.fn, base: "https://gsc.test", sleep: async () => {}, getToken: async () => ({ token: TOKEN, source: "GOOGLE_SERVICE_ACCOUNT_JSON" }) });
  const file = path.join(pewp, "google-crawl", "url-inspection.json");
  const doc = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  check("R3: the command writes <pewp>/google-crawl/url-inspection.json with a READ row and a BLOCKED row, and exits 0 (one page was read)", r1.code === 0 && doc.rows && doc.rows.length === 2 && doc.rows[0].status === "READ" && doc.rows[1].status === "BLOCKED", JSON.stringify({ r1, doc }).slice(0, 500));
  check("R3: its last line counts them: 'READ: gsc-inspect 1 read, 1 blocked'; the token is on no line and not in the file", /^READ: gsc-inspect 1 read, 1 blocked/.test(lines[lines.length - 1] || "") && !lines.join("\n").includes(TOKEN) && !fs.readFileSync(file, "utf8").includes(TOKEN), JSON.stringify(lines));
  const lines2 = [];
  const r2 = await s.run([pewp, "--urls", "https://stranger.io/"], { out: (l) => lines2.push(l), fetchFn: rr.fn, base: "https://gsc.test", sleep: async () => {}, getToken: async () => ({ token: TOKEN, source: "x" }) });
  check("R3: when no page is held the command is BLOCKED (exit 3) and its last line is 'BLOCKED: <what> | unblocks: <what would>'", r2.code === 3 && /^BLOCKED: .+ \| unblocks: .+/.test(lines2[lines2.length - 1] || ""), JSON.stringify({ r2, lines2 }));
  // no key: the variable is named, no request is made
  const lines3 = []; const nokey = mockFetch(() => ({ status: 200, json: ANSWER }));
  const r3 = await s.run([pewp, "--urls", "https://www.example.com/"], { out: (l) => lines3.push(l), fetchFn: nokey.fn, base: "https://gsc.test", sleep: async () => {}, env: { GSC_TOKEN_FILE: path.join(t, "no-such-token.json") } });
  check("R3: no key: BLOCKED (exit 3), the line names GOOGLE_SERVICE_ACCOUNT_JSON as the way in, and no request is made", r3.code === 3 && /GOOGLE_SERVICE_ACCOUNT_JSON/.test(lines3.join("\n")) && nokey.calls.length === 0, JSON.stringify({ r3, lines3, calls: nokey.calls.length }));
  const lines4 = [];
  const r4 = await s.run([pewp, "--bogus", "1"], { out: (l) => lines4.push(l), fetchFn: rr.fn });
  check("R3: an unknown option is a usage error (exit 2)", r4.code === 2, JSON.stringify({ r4, lines4 }));
  rmTmp(t);
  return results;
}

const LG = "lib-gsc-inspect.mjs", SG = "gsc-inspect.mjs";
const MUTANTS = [
  { name: "g1 a page we do not hold is asked for anyway", patches: [{ file: LG, from: "if (!property) { rows.push({ url, status: \"BLOCKED\"", to: "if (false) { rows.push({ url, status: \"BLOCKED\"" }], expect: [/^R3: a domain we do not hold/, /^R3: and NO request/] },
  { name: "g2 a domain that only ends with a held domain is held", patches: [{ file: LG, from: "host === d || host.endsWith(\".\" + d)", to: "host === d || host.endsWith(d)" }], expect: [/^held: a domain that only ENDS/] },
  { name: "g3 an unverified property counts as held", patches: [{ file: LG, from: "s.permissionLevel !== \"siteUnverifiedUser\"", to: "true" }], expect: [/^held: a property we only have as an unverified user/] },
  { name: "g4 a 429 does not stop the requests", patches: [{ file: LG, from: "if (res.status === 429) { quota = true; }", to: "" }], expect: [/^R3: a 429/] },
  { name: "g5 the token goes into the URL", patches: [{ file: LG, from: "const res = await fetchFn(base + \"/v1/urlInspection/index:inspect\"", to: "const res = await fetchFn(base + \"/v1/urlInspection/index:inspect?access_token=\" + token" }], expect: [/^R3: the request: POST/] },
  { name: "g6 the page is sent as the property", patches: [{ file: LG, from: "siteUrl: property, languageCode", to: "siteUrl: url, languageCode" }], expect: [/^R3: the request: POST/] },
  { name: "g7 the last crawl time is dropped", patches: [{ file: LG, from: "lastCrawlTime: ix.lastCrawlTime || null,", to: "lastCrawlTime: null," }], expect: [/^R3: the mocked answer is read/] },
  { name: "g8 no pause between two requests", patches: [{ file: LG, from: "if (n > 0) await sleep(gapMs);", to: "" }], expect: [/^R3: one request at a time/] },
  { name: "g9 the token is written into the output file", patches: [{ file: SG, from: "fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), rows }, null, 1) + \"\\n\");", to: "fs.writeFileSync(file, JSON.stringify({ generatedAt: new Date().toISOString(), rows, t: tok.token }, null, 1) + \"\\n\");" }], expect: [/^R3: its last line counts them/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-gsc-inspect.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "GSC INSPECT", scenarios, MUTANTS, scriptsDir, argv: A }));
}
