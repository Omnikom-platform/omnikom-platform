// lib-gsc-inspect.mjs -- the Search Console URL Inspection API for the domains Omnikom holds in its own Search Console account (GOOGLE-CRAWL-CHECK R3, 2026-12-14).
// It shows Google's INDEXED view of a page (index state, last crawl, whether crawling is allowed, the page fetch, the canonicals, the rich results), not a live test: for a live Googlebot test see
// google-crawl.mjs (the Rich Results Test has no API). A page whose domain we do not hold is a BLOCKED row that says what unblocks it, and NO request is made for it.
// The access token comes from lib-google-auth.mjs (the key by NAME: GOOGLE_SERVICE_ACCOUNT_JSON); this file only receives the token, sends it in the Authorization header and never writes it anywhere.
// UNPROVEN live: the answer's shape is the documented v1 shape (indexStatusResult, richResultsResult.detectedItems), tested against a mocked fetch only.
export const API_BASE = (env = process.env) => (env.GSC_API_BASE || "https://searchconsole.googleapis.com").replace(/\/$/, "");
export const UNBLOCK_HELD = "verify the client's domain as a Domain property in Omnikom's own Search Console account (DNS TXT record; we hold the domains) and add the service-account email as a user of it, then run again";
export const UNBLOCK_USER = "add the service-account email (client_email of GOOGLE_SERVICE_ACCOUNT_JSON) as a user of that property in Search Console, then run again";
export const UNBLOCK_QUOTA = "wait: the URL Inspection API allows 2000 requests a day and 600 a minute per property; run again later";

// the property of our account that holds this page: a URL-prefix property that begins the address (longest first), else the domain property of its host (www and sub-domains included); null when we hold none.
export function heldProperty(sites, pageUrl) {
  let u; try { u = new URL(pageUrl); } catch { return null; }
  const held = (Array.isArray(sites) ? sites : []).filter((s) => s && typeof s.siteUrl === "string" && s.permissionLevel !== "siteUnverifiedUser");
  const host = u.hostname.toLowerCase(), href = u.href.toLowerCase();
  const prefix = held.filter((s) => /^https?:\/\//i.test(s.siteUrl) && href.startsWith(s.siteUrl.toLowerCase())).sort((a, b) => b.siteUrl.length - a.siteUrl.length)[0];
  if (prefix) return prefix.siteUrl;
  const dom = held.find((s) => /^sc-domain:/i.test(s.siteUrl) && (() => { const d = s.siteUrl.slice(10).toLowerCase(); return host === d || host.endsWith("." + d); })());
  return dom ? dom.siteUrl : null;
}

// the documented answer -> the fields the audit keeps
export function parseInspection(json) {
  const r = (json && json.inspectionResult) || {}, ix = r.indexStatusResult || {}, rich = r.richResultsResult || {};
  return {
    index: {
      verdict: ix.verdict || null, coverageState: ix.coverageState || null, indexingState: ix.indexingState || null, robotsTxtState: ix.robotsTxtState || null,
      pageFetchState: ix.pageFetchState || null, lastCrawlTime: ix.lastCrawlTime || null, crawledAs: ix.crawledAs || null, googleCanonical: ix.googleCanonical || null, userCanonical: ix.userCanonical || null,
    },
    richResults: { verdict: rich.verdict || null, items: (rich.detectedItems || []).map((d) => ({ type: d.richResultType || null, count: (d.items || []).length, issues: (d.items || []).reduce((n, i) => n + ((i && i.issues) || []).length, 0) })) },
    link: r.inspectionResultLink || null,
  };
}

// urls -> one row each: READ | BLOCKED. fetchFn(url, init) is the global fetch in the command; sleep and gapMs pace the requests (one at a time, at least gapMs apart).
export async function inspectUrls({ urls, token, fetchFn, base = API_BASE(), sleep, gapMs = 1000 }) {
  const rows = [], auth = { authorization: "Bearer " + token };
  const blockAll = (reason, unblocks) => urls.map((url) => ({ url, status: "BLOCKED", reason, unblocks }));
  let sites = [];
  const sres = await fetchFn(base + "/webmasters/v3/sites", { headers: auth });
  if (!sres.ok) return blockAll("Search Console refused the list of our properties (HTTP " + sres.status + ")", sres.status === 401 || sres.status === 403 ? UNBLOCK_USER : "run again later");
  sites = ((await sres.json()) || {}).siteEntry || [];
  let n = 0, quota = false;
  for (const url of urls) {
    const property = heldProperty(sites, url);
    if (!property) { rows.push({ url, status: "BLOCKED", reason: "the domain is not held in Omnikom's Search Console account (no verified property covers this page)", unblocks: UNBLOCK_HELD }); continue; }
    if (quota) { rows.push({ url, property, status: "BLOCKED", reason: "the API's quota was reached on an earlier page of this run (HTTP 429)", unblocks: UNBLOCK_QUOTA }); continue; }
    if (n > 0) await sleep(gapMs);
    n++;
    const res = await fetchFn(base + "/v1/urlInspection/index:inspect", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ inspectionUrl: url, siteUrl: property, languageCode: "en-US" }) });
    if (res.status === 429) { quota = true; }
    if (res.status === 429) { rows.push({ url, property, status: "BLOCKED", reason: "Search Console's quota answered HTTP 429", unblocks: UNBLOCK_QUOTA }); continue; }
    if (res.status === 401 || res.status === 403) { rows.push({ url, property, status: "BLOCKED", reason: "Search Console refused the request (HTTP " + res.status + ")", unblocks: UNBLOCK_USER }); continue; }
    if (!res.ok) { rows.push({ url, property, status: "BLOCKED", reason: "Search Console answered HTTP " + res.status, unblocks: "run again later" }); continue; }
    let json = null; try { json = await res.json(); } catch { json = null; }
    if (!json || !json.inspectionResult) { rows.push({ url, property, status: "BLOCKED", reason: "Search Console's answer held no inspectionResult", unblocks: "run again later" }); continue; }
    rows.push({ url, property, status: "READ", ...parseInspection(json) });
  }
  return rows;
}
