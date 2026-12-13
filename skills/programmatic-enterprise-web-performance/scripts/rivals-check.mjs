// The rivals-check step: every row of research/competitors-candidates.json (written by rivals.mjs) is checked against ONE fetched page, then competitors-discover.mjs's own code
// writes research/competitors-proposed.json. Usage: node rivals-check.mjs <target> [--cwd DIR]
// Seven state words, one meaning each (head 2026-12-05):
//   shown         the evidence page answered 2xx and holds the rival's name, domain or handle
//   name-missing  2xx, but neither the name, the domain nor the handle is on the page
//   not-found     the page answered 404 or 410
//   http-error    any other answer that is not 2xx and not 429 (403, 500, ...); the code is in the reason
//   no-answer     the request timed out or failed on the network
//   rate-limited  the page answered 429; no later row on that host is asked in this run
//   not-checked   never asked, because its host had answered 429 earlier in this run
// Only "shown" rows keep their evidence URL; every other row stays in the list with evidenceUrl null (competitors-discover lists it in needsEvidence, approve.mjs refuses it
// until a page shows it), its state, its reason and the page that was tried. One GET per page, 15 s timeout, no retry, no browser.
import fs from "node:fs";
import path from "node:path";
import { context, J, W, UA, runCli } from "./research-lib.mjs";
import { run as discover, table } from "./competitors-discover.mjs";

import { Blocked } from "./research-lib.mjs"; // its own line: RIVALS-LOCAL edits the import lines above
export const STATES = ["shown", "name-missing", "not-found", "http-error", "no-answer", "rate-limited", "not-checked"];
const HEADERS = { "user-agent": UA, accept: "text/html,*/*;q=0.8" };
const strip = (s) => String(s ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

// one GET per page: what the page answered, kept per URL (two rivals on one page are each judged against their own name afterwards)
async function fetchPage(url, timeoutMs, fetchFn) {
  let res, body;
  try {
    res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "follow", headers: HEADERS });
    const code0 = res.status;
    if (code0 >= 200 && code0 < 300) body = await res.text(); else await res.body?.cancel?.();
  } catch (e) {
    return { failed: { state: "no-answer", reason: "no answer from " + url + (e && (e.name === "TimeoutError" || e.name === "AbortError") ? " within " + timeoutMs / 1000 + " s" : " (" + String(e && e.cause?.code || e && e.message || e).slice(0, 60) + ")") } };
  }
  return { code: res.status, body };
}
function judge(row, url, got) {
  if (got.failed) return got.failed;
  const { code, body } = got;
  if (code === 429) return { state: "rate-limited", reason: "429 from " + url };
  if (code === 404 || code === 410) return { state: "not-found", reason: code + " from " + url };
  if (code < 200 || code >= 300) return { state: "http-error", reason: code + " from " + url };
  const page = String(body).toLowerCase();
  const needles = [row.name, strip(row.domain), row.handle].filter(Boolean).map((x) => String(x).toLowerCase());
  if (needles.some((n) => page.includes(n))) return { state: "shown", reason: "page shows " + (needles.find((n) => page.includes(n))) };
  return { state: "name-missing", reason: "the page " + url + " shows neither the name nor the domain" };
}

// ctx: { pewp, rdir, domain, business } -> { counts, limitedHosts }
export async function checkRivals(ctx, { timeoutMs = 15000, fetchFn = fetch } = {}) {
  const candFile = path.join(ctx.rdir, "competitors-candidates.json");
  const doc = J(candFile, null), list = Array.isArray(doc) ? doc : Array.isArray(doc?.rows) ? doc.rows : null;
  if (!list) throw new Blocked("competitors-candidates.json is not readable | unblocks: run the rivals step first");
  const limited = new Set(), seen = new Map(), checkedRows = [], states = new Map();
  for (const row of list) {
    const url = typeof row.evidenceUrl === "string" ? row.evidenceUrl : "";
    let host = null; try { host = new URL(url).host; } catch { /* no usable url */ }
    let checked;
    if (!host) checked = { state: "not-checked", reason: row.ownerNamed ? (row.siteReason || "no site found for this name in public data") : "the row has no usable evidence URL" };   // an owner-named rival with no site says why (competitors-discover's siteReason)
    else if (limited.has(host)) {
      checked = { state: "not-checked", reason: "not asked: " + host + " answered 429 earlier in this run" };
    } else if (!seen.has(url)) {
      seen.set(url, await fetchPage(url, timeoutMs, fetchFn));
    }
    if (host && !checked) {
      checked = judge(row, url, seen.get(url));
      if (checked.state === "rate-limited") limited.add(host);
    }
    const shown = checked.state === "shown";
    const key = strip(row.domain) || String(row.handle || "").toLowerCase() || String(row.name).toLowerCase();
    states.set(key, checked);
    checkedRows.push({ ...row, evidenceUrl: shown ? row.evidenceUrl : null, note: [row.note, "state " + checked.state + ": " + checked.reason].filter(Boolean).join("; ") });
  }
  const checkedFile = path.join(ctx.rdir, "competitors-checked.json");
  W(checkedFile, { by: doc?.by ?? null, model: doc?.model ?? null, playbook: doc?.playbook ?? null, at: doc?.at ?? null, rows: checkedRows, ...(Array.isArray(doc?.marketplaces) && doc.marketplaces.length ? { marketplaces: doc.marketplaces } : {}) });   // marketplaces (portals) ride along; they are never rows, so never counted
  const r = discover(ctx, { candidatesFile: checkedFile });
  if (r.status !== "written") throw new Error("competitors-discover wrote nothing");
  const out = r.doc, outJson = r.files[0];
  for (const x of out.rows) {
    const c = states.get(strip(x.domain) || String(x.handle || "").toLowerCase() || String(x.name).toLowerCase());
    if (c) { x.state = c.state; x.stateReason = c.reason; }
  }
  out.needsEvidence = out.rows.filter((x) => x.state !== "shown" && !x.ownerNamed).map((x) => x.name + " (" + x.state + ": " + x.stateReason + ")");
  W(outJson, out);
  W(r.files[1], table(out));
  const counts = {}; for (const x of out.rows) counts[x.state] = (counts[x.state] || 0) + 1;
  return { counts, limitedHosts: [...limited], file: outJson };
}

await runCli(import.meta.url, "node rivals-check.mjs <target> [--cwd DIR]", [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await checkRivals(ctx);
  console.log("WROTE " + r.file);
  console.log("  " + Object.entries(r.counts).map(([k, n]) => k + " " + n).join(", "));
  if (r.limitedHosts.length) { console.log("BLOCKED: rate limited at " + r.limitedHosts.join(", ") + " | unblocks: a later run"); process.exitCode = 3; }
});
