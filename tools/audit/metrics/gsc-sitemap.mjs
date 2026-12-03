// omnikom gsc sitemap <host> <sitemap-url> [--max-locs <n>]: submit a sitemap to Search Console, read it back, and check every <loc> (job GSC-SITEMAP, owner M388 section 30).
// Like cli.mjs this file touches Node (process, node:fs, the entry at the bottom); runGscSitemap itself takes everything from outside (fetch, keys, now, sleep) so a test can fake all of it.
// Steps: (a) fetch the sitemap (plain fetch, no redirect followed), (b) the loc cap, (c) one token and one PUT, (d) read-back up to 3 times 5 s apart while lastSubmitted is old,
// (e) fresh = lastSubmitted >= the PUT answer's Date header minus 120 s (laptop clock when there is no Date), (f) GET every loc, 4 at a time, no redirect followed, 25 min deadline.
// Exits: 0 PASS, 1 FAIL, 2 usage, 3 BLOCKED (the last line is always the tool's own). It writes nothing to disk and prints no key, token or header. The Google addresses are fixed
// in search-console.mjs: no variable moves them (a signed key assertion would go to any host named).
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { client, sleepMs } from "./util.mjs";
import { mintToken, submitSitemap, refusal, keyRefused, GSC, KEY_NAME, SCOPE_WRITE, NOT_CONNECTED } from "./search-console.mjs";

export const UA = "OmnikomSitemapCheck/1 (+https://omnikom.io)";
export const USAGE = "usage: omnikom gsc sitemap <host> <sitemap-url> [--max-locs <n>]";
const FETCH_MS = 15000, WALK_MS = 25 * 60000, READS = 3, WAIT_MS = 5000, SKEW_MS = 120000, CONCURRENCY = 4;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const num = (x) => (x === undefined || x === null || x === "" ? 0 : Number(x));
const clientEmail = (credential) => { try { return JSON.parse(atob(credential)).client_email || "the service account"; } catch { return "the service account"; } };

export async function runGscSitemap({ host, sitemapUrl, maxLocs = 1000 }, { fetch, keys, now = Date.now, sleep = sleepMs }) {
  const start = now(), lines = [], secrets = [];
  const c = client({ fetch, secrets, timeoutMs: 30000 });
  const done = (exit, last) => ({ exit, lines: [...lines, last].map((l) => c.scrub(l)) });
  const fail = (why) => done(1, "FAIL gsc-sitemap " + host + ": " + why);
  const block = (reason, unblock) => done(3, "BLOCKED: gsc-sitemap " + host + ": " + reason + " | unblocks: " + unblock);

  let url;
  try { url = new URL(sitemapUrl); } catch { url = null; }
  if (!host || !url || !/^https?:$/.test(url.protocol) || !(url.hostname === host || url.hostname.endsWith("." + host)) || !Number.isInteger(maxLocs) || maxLocs < 1) return { exit: 2, lines: [USAGE] };

  // (a) the sitemap, by the plain fetch (client() cuts text at 300 characters)
  let sm;
  try {
    const r = await fetch(sitemapUrl, { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(FETCH_MS) });
    sm = { status: r.status, text: r.status === 200 ? await r.text() : "" };
    if (r.status !== 200) { try { await r.body?.cancel(); } catch {} }
  } catch { return fail("sitemap no answer"); }
  if (sm.status !== 200) return fail("sitemap " + sm.status);
  if (/<sitemapindex[\s>]/.test(sm.text)) return fail("sitemap index not handled");
  if (!/<urlset[\s>]/.test(sm.text)) return fail("sitemap is not a urlset");
  const locs = [...sm.text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/g)].map((m) => m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").replace(/&amp;/g, "&"));

  // (b) the cap, before any Google call and any loc fetch
  if (locs.length > maxLocs) return block("the sitemap has " + locs.length + " locs, above the cap of " + maxLocs + "; nothing was submitted and no loc was fetched", "run again with --max-locs " + locs.length);

  // (c) one token, one PUT, no retry
  if (!keys?.[KEY_NAME]) return block(NOT_CONNECTED[0], NOT_CONNECTED[1]);
  const m = await mintToken(c, secrets, keys[KEY_NAME], SCOPE_WRITE);
  if (!m.token) return block(...keyRefused(m.why));
  const put = await submitSitemap({ fetch, keys, domain: host, sitemapUrl, token: m.token });
  if (!put.ok) {
    if (put.status === 403) return block("Google refused sc-domain:" + host + " (403): the service account is not an owner or full user of the property, or the property is not in our account", "verify the domain in the Omnikom Search Console account and add " + clientEmail(keys[KEY_NAME]) + " as Owner");
    if (put.status === 404) return block("no property sc-domain:" + host + " in our Search Console account (404)", "verify the domain (DNS record) in the Omnikom Search Console account");
    return block(put.blocked.reason, put.blocked.unblock);
  }
  lines.push("submitted " + sitemapUrl + " HTTP " + put.status);

  // (d) read back, (e) fresh against Google's clock
  const gDate = typeof put.date === "string" ? Date.parse(put.date) : NaN;
  const google = Number.isFinite(gDate), ref = (google ? gDate : start) - SKEW_MS, clock = google ? "google" : "laptop";
  const readUrl = GSC + "/sites/" + encodeURIComponent("sc-domain:" + host) + "/sitemaps/" + encodeURIComponent(sitemapUrl);
  let e = {}, reads = 0, fresh = false;
  while (reads < READS) {
    if (reads > 0) await sleep(WAIT_MS);
    const r = await c.request("sitemap-read", readUrl, { headers: { authorization: "Bearer " + m.token } });
    reads++;
    if (!r.ok) {
      if (r.status === 404) return fail("read-back found no entry for " + sitemapUrl);
      return block(...refusal(r.status, r.error));
    }
    e = r.json && typeof r.json === "object" ? r.json : {};
    const t = Date.parse(e.lastSubmitted);
    fresh = Number.isFinite(t) && t >= ref;
    if (fresh) break;
  }
  const errors = num(e.errors), warnings = num(e.warnings), web = (Array.isArray(e.contents) ? e.contents : []).find((x) => x?.type === "web");
  const last = e.lastSubmitted ?? "none";
  lines.push("lastSubmitted " + last + " " + (fresh ? "fresh" : "STALE") + " (clock " + clock + ", ref " + iso(ref) + ")");
  lines.push("isPending " + (e.isPending === true) + " lastDownloaded " + (e.lastDownloaded ?? "none"));
  lines.push("errors " + errors + " warnings " + warnings);
  const submitted = num(web?.submitted);
  lines.push("contents web submitted " + submitted + " (sitemap has " + locs.length + " locs)");

  // (f) the loc walk: GET, no redirect followed, body cancelled, 15 s each, 4 at a time, no retry, stop at the deadline
  const deadline = start + WALK_MS, bad = [];
  let next = 0, checked = 0, stopped = false;
  const worker = async () => {
    while (true) {
      if (next >= locs.length) return;
      if (now() >= deadline) { stopped = true; return; }
      const i = next++;
      let status;
      try {
        const r = await fetch(locs[i], { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(FETCH_MS) });
        status = r.status;
        try { await r.body?.cancel(); } catch {}
      } catch (x) { status = x?.name === "TimeoutError" || x?.name === "AbortError" ? "timeout" : "error"; }
      checked++;
      if (status !== 200) bad.push({ i, status, loc: locs[i] });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, locs.length) }, worker));
  bad.sort((a, b) => a.i - b.i);
  for (const b of bad) lines.push("loc " + b.status + " " + b.loc);
  const badText = bad.length ? bad.slice(0, 3).map((b) => "loc " + b.status + " " + b.loc).join(", ") + (bad.length > 3 ? " +" + (bad.length - 3) + " more" : "") : "";

  const why = [];
  if (!locs.length) why.push("sitemap has no locs");
  if (!fresh) why.push("lastSubmitted " + last + " STALE (clock " + clock + ", ref " + iso(ref) + ", " + reads + " reads)");
  if (errors !== 0) why.push("errors " + errors);
  if (stopped) why.push("loc walk stopped at deadline, " + checked + " of " + locs.length + " checked" + (badText ? "; " + badText : ""));
  else if (bad.length) why.push(bad.length + " of " + locs.length + " locs bad: " + badText);
  if (why.length) {
    const tail = stopped ? [] : [!bad.length && locs.length ? locs.length + " locs 200" : null, errors === 0 ? "errors 0, warnings " + warnings : "warnings " + warnings].filter(Boolean);
    return fail(why.join("; ") + (tail.length ? "; " + tail.join(", ") : ""));
  }
  return done(0, "PASS gsc-sitemap " + host + ": " + locs.length + " locs 200, errors 0, warnings " + warnings + ", lastSubmitted " + last + " fresh, google submitted " + submitted + " of " + locs.length + " (isPending " + (e.isPending === true) + ")");
}

async function main(argv) {
  const pos = [];
  let maxLocs;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--max-locs") { const v = argv[++i]; maxLocs = /^\d+$/.test(v || "") ? Number(v) : 0; } else pos.push(argv[i]);
  }
  const keys = process.env[KEY_NAME] ? { [KEY_NAME]: process.env[KEY_NAME] } : {};
  const out = pos.length === 2 && maxLocs !== 0 ? await runGscSitemap({ host: pos[0], sitemapUrl: pos[1], ...(maxLocs ? { maxLocs } : {}) }, { fetch, keys }) : { exit: 2, lines: [USAGE] };
  console.log(out.lines.join("\n"));
  process.exitCode = out.exit;
}
const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1] || "").toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })();
if (isMain) await main(process.argv.slice(2));
