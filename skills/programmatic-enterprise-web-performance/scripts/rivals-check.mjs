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
// Only "shown" rows stay in the list; every other rival is left out and named in dropped with its state and reason (CHAIN-3). A site that refused or limited us,
// or none left at all, ends the step PARTIAL (exit 0, never BLOCKED). One GET per page, 15 s timeout, no retry.
// Only a 403 is read once more, by the laptop's own Edge (debug Edge 9333, its own tab, no proxy; named reason CLOUDFLARE_LOCAL_EDGE, lib-browse-guard.mjs): never a click on a robot check, never a solve.
// A wall still standing after that read keeps http-error with both reasons.
import fs from "node:fs";
import path from "node:path";
import { context, J, W, UA, runCli, knownPlaces, US_STATE_CODES } from "./research-lib.mjs";
import { run as discover, siteOf, table } from "./competitors-discover.mjs";
import { bySearches } from "./rivals.mjs";
import { wallOf, realReaders, readBy } from "./lib-snapwall.mjs";   // CLOUDFLARE_LOCAL_EDGE: the laptop-edge reader (lib-snapwall.mjs realReaders().laptopEdge via readBy), the one snapshot-site.mjs uses

import { Blocked, namesOtherState } from "./research-lib.mjs"; // its own line: RIVALS-LOCAL edits the import lines above
export const STATES = ["shown", "name-missing", "not-found", "http-error", "no-answer", "rate-limited", "not-checked", "town-not-shown", "moved"];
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
  return { code: res.status, body, at: res.url || null };
}
// a 403 page, read once by the laptop Edge: a page { code, body, edge:true }, or the 403 kept with the Edge's own reason
async function viaEdge(url, edgeFn) {
  let r;
  try { r = await edgeFn(url); } catch (e) { r = { error: String(e && e.message || e).slice(0, 120) }; }
  if (!r || r.error) return { code: 403, edgeWhy: "laptop Edge: " + String(r?.error || "no answer").slice(0, 120) };
  const w = wallOf({ status: r.status, body: r.body, headers: r.headers });
  if (w) return { code: 403, edgeWhy: "laptop Edge: still a wall (" + w.status + ", " + w.kind + ")" };
  const st = Number(r.status);
  if (!(st >= 200 && st < 300)) return { code: 403, edgeWhy: "laptop Edge: answered " + st };
  return { code: st, body: String(r.body ?? ""), edge: true };
}
// for a business with towns, a rival's page also names one of them or the state (CHAIN-3); no towns: as before
const plainWords = (s) => " " + String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
function namesTown(body, places) {
  const text = plainWords(body);
  return places.some((p) => text.includes(plainWords(p.city)) || (p.state && (new RegExp(",\\s*" + p.state + "\\b", "i").test(body) || Object.entries(US_STATE_CODES).some(([a, b]) => (String(a).toLowerCase() === p.state.toLowerCase() && text.includes(plainWords(b))) || (String(b).toLowerCase() === p.state.toLowerCase() && text.includes(plainWords(a)))))));
}
function judge(row, url, got, places = [], townPages = new Map()) {
  if (got.failed) return got.failed;
  const { code, body } = got;
  if (code === 403 && got.edgeWhy) return { state: "http-error", reason: "403 from " + url + "; " + got.edgeWhy };
  if (code === 429) return { state: "rate-limited", reason: "429 from " + url };
  if (code === 404 || code === 410) return { state: "not-found", reason: code + " from " + url };
  if (code < 200 || code >= 300) return { state: "http-error", reason: code + " from " + url };
  // the rival's own address leads to somebody else's site: what stands there is not this rival (UNIFY 2026-12-23, structurely.com)
  if (got.at && row.domain && siteOf(url) === siteOf(row.domain) && siteOf(got.at) !== siteOf(url)) return { state: "moved", reason: "its site now leads to " + siteOf(got.at) + ": renamed or gone, a person looks" };
  const page = String(body).toLowerCase();
  const needles = [row.name, strip(row.domain), row.handle].filter(Boolean).map((x) => String(x).toLowerCase());
  const named = needles.find((n) => page.includes(n));
  if (named) {
    // a national brand's page names no place at all: kept and marked; only a page that names another state and none of ours is left out
    const noTown = places.length && !row.ownerNamed && !namesTown(String(body), places);
    const own = noTown && row.domain && siteOf(url) === siteOf(row.domain) ? townPages.get(siteOf(row.domain)) : null;
    if (own) return { state: "shown", reason: "page shows " + named + '; its own page "' + own.title + '" came up in our searches of the town' + (got.edge ? "; read by laptop Edge (CLOUDFLARE_LOCAL_EDGE)" : "") };
    if (noTown && namesOtherState(String(body), places)) return { state: "town-not-shown", reason: "town not shown: the page " + url + " names another state and none of the business's towns or its state" };
    return { state: "shown", reason: "page shows " + named + (noTown ? "; national or town not shown" : "") + (got.edge ? "; read by laptop Edge (CLOUDFLARE_LOCAL_EDGE)" : "") };
  }
  return { state: "name-missing", reason: "the page " + url + " shows neither the name nor the domain" };
}

// ctx: { pewp, rdir, domain, business } -> { counts, limitedHosts }
export async function checkRivals(ctx, { timeoutMs = 15000, fetchFn = fetch, edgeFn = null } = {}) {
  let readers = null;   // the real laptop Edge reader, made only on the first 403 (PEWP_NO_REAL_EDGE=1 makes it answer an error)
  const edge = edgeFn || (async (url) => { readers ||= realReaders({ ua: UA }); return readBy(readers, "laptop-edge", url); });
  const candFile = path.join(ctx.rdir, "competitors-candidates.json");
  const doc = J(candFile, null), list = Array.isArray(doc) ? doc : Array.isArray(doc?.rows) ? doc.rows : null;
  if (!list) throw new Blocked("competitors-candidates.json is not readable | unblocks: run the rivals step first");
  // each rival's number of our searches is counted again from today's searches: a held list may carry none (HEAD, 2026-12-23 9:23 AM)
  const counted = bySearches(list, J(path.join(ctx.rdir, "web-rivals.json"), null)); list.splice(0, list.length, ...counted);
  if (!list.length) {   // the session gave no list: an empty one with the reason, never a stop (CHAIN-3)
    const why = String(doc.failed || "the rivals session proposed none"), out = { step: "competitors-discover", generatedAt: new Date().toISOString(), business: ctx.domain || null, source: [], rows: [], needsEvidence: [], dropped: [{ name: "no rivals list", why }], allLeftOut: true };
    const file = path.join(ctx.rdir, "competitors-proposed.json");
    W(file, out); W(file.replace(/json$/, "md"), table(out));
    return { counts: {}, limitedHosts: [], file, kept: 0, barred: [], leftOut: out.dropped };
  }
  const limited = new Set(), seen = new Map(), checkedRows = [], states = new Map(), places = knownPlaces(ctx.business || {});
  // a town on a state line: the firm's home page names the state next door, its own page for our town came up in our searches (web-rivals.mjs showing.firms, 2026-12-23)
  const townPages = new Map((J(path.join(ctx.rdir, "web-rivals.json"), null)?.showing?.firms || []).filter((f) => f?.domain && f.townPage?.title).map((f) => [siteOf(f.domain), f.townPage]));
  const read = async (url) => { const got = await fetchPage(url, timeoutMs, fetchFn); return got.code === 403 ? viaEdge(url, edge) : got; };   // R2: only a 403 takes the Edge path
  const asked = [];
  for (const row of list) {
    const url = typeof row.evidenceUrl === "string" ? row.evidenceUrl : "";
    let host = null; try { host = new URL(url).host; } catch { /* no usable url */ }
    let checked, skipped = false;
    if (!host) checked = { state: "not-checked", reason: row.ownerNamed ? (row.siteReason || "no site found for this name in public data") : "the row has no usable evidence URL" };   // an owner-named rival with no site says why (competitors-discover's siteReason)
    else if (limited.has(host)) {
      checked = { state: "not-checked", reason: "not asked: " + host + " answered 429 earlier in this run" };
      skipped = true;
    } else {
      if (!seen.has(url)) seen.set(url, await read(url));   // one read per URL (the seen map)
      checked = judge(row, url, seen.get(url), places, townPages);
      if (checked.state === "rate-limited") limited.add(host);
    }
    asked.push({ row, url, host, checked, skipped });
  }
  // a page that did not answer is asked once more at the end of the step
  const again = new Map();
  for (const a of asked.filter((x) => x.checked.state === "no-answer")) {
    if (!again.has(a.url)) again.set(a.url, await read(a.url));
    a.checked = judge(a.row, a.url, again.get(a.url), places, townPages);
    if (a.checked.state === "rate-limited") limited.add(a.host);
  }
  for (const { row, host, checked, skipped } of asked) {
    const barred = skipped || (!!host && ["http-error", "rate-limited", "no-answer"].includes(checked.state));   // the site refused or limited us (CHAIN-3): the step is PARTIAL
    const shown = checked.state === "shown";
    const key = strip(row.domain) || String(row.handle || "").toLowerCase() || String(row.name).toLowerCase();
    states.set(key, { ...checked, barred });
    checkedRows.push({ ...row, evidenceUrl: shown ? row.evidenceUrl : null, note: [row.note, "state " + checked.state + ": " + checked.reason].filter(Boolean).join("; ") });
  }
  const checkedFile = path.join(ctx.rdir, "competitors-checked.json");
  W(checkedFile, { by: doc?.by ?? null, model: doc?.model ?? null, playbook: doc?.playbook ?? null, at: doc?.at ?? null, ...(doc?.chosenFor ? { chosenFor: doc.chosenFor } : {}), rows: checkedRows, ...(Array.isArray(doc?.marketplaces) && doc.marketplaces.length ? { marketplaces: doc.marketplaces } : {}) });   // marketplaces (portals) ride along; they are never rows, so never counted
  const r = discover(ctx, { candidatesFile: checkedFile });
  const done = r.doc;
  if (r.status !== "written") throw new Error("competitors-discover wrote nothing");
  const out = r.doc, outJson = r.files[0];
  const counts = {};
  try {
  for (const x of out.rows) {
    const c = states.get(strip(x.domain) || String(x.handle || "").toLowerCase() || String(x.name).toLowerCase());
    if (c) { x.state = c.state; x.stateReason = c.reason; if (c.barred) x.barred = true; }
  }
  for (const x of out.rows) counts[x.state] = (counts[x.state] || 0) + 1;
  // CHAIN-3: the list that is signed holds only what a page showed. Every other rival is left out of the numbers and NAMED in dropped with its reason
  // (name-missing and the walled 403 as before; refused, limited, not found, no site too, the owner-named ones included): a rival never stops the run.
  const unchecked = (y) => !y.evidenceUrl || (y.state && y.state !== "shown");
  for (const x of out.rows.filter(unchecked)) out.dropped.push({ name: x.name, why: x.state ? x.state + ": " + x.stateReason : x.ownerNamed && x.siteReason ? x.siteReason : "no page shows it", ...(x.barred ? { barred: true } : {}) });
  out.rows = out.rows.filter((y) => !unchecked(y));
  for (const x of out.rows) delete x.barred;
  if (!out.rows.length && !out.dropped.length) for (const m of out.marketplaces || []) out.dropped.push({ name: m.name || m.domain, why: "a marketplace: listed apart, never a rival to compare" });
  // the list holds six (HEAD 2026-12-23), in the order of our searches; a rival the owner named is never cut
  const room = Math.max(0, 6 - out.rows.filter((y) => y.ownerNamed).length), over = out.rows.filter((y) => !y.ownerNamed).slice(room);
  for (const x of over) out.dropped.push({ name: x.name, domain: x.domain, why: "the list holds six: " + (Number.isInteger(x.searches) ? "came up in " + x.searches + " of our searches" : "less close") });
  out.rows = out.rows.filter((y) => !over.includes(y));
  // a firm only named by directories (WEB-READ 1b): one whose page did not show it is left out with the reason; with no other rival the names stand as left out, so the list can be signed
  const failed = (n) => { const c = states.get(String(n.name).toLowerCase()); return c && ["town-not-shown", "not-found", "name-missing"].includes(c.state) ? c : null; };
  for (const n of out.noSite || []) { const c = failed(n); if (c) out.dropped.push({ name: n.name, why: c.state + ": " + c.reason }); }
  if (out.noSite) out.noSite = out.noSite.filter((n) => !failed(n));
  if (!out.rows.length && !out.dropped.length) for (const n of out.noSite || []) out.dropped.push({ name: n.name, why: "named by directories only, no own site found" });
  if (!out.rows.length && out.dropped.length) out.allLeftOut = true;   // approve.mjs signs an empty list only with this mark and the names
  out.needsEvidence = [];
  W(outJson, out);
  W(r.files[1], table(out));
  } finally { if (readers) await readers.close().catch(() => {}); }   // closes our own tab; the browser stays open
  return { counts, limitedHosts: [...limited], file: outJson, kept: done.rows.length, barred: done.dropped.filter((d) => d.barred), leftOut: done.dropped };
}

await runCli(import.meta.url, "node rivals-check.mjs <target> [--cwd DIR]", [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await checkRivals(ctx);
  console.log("WROTE " + r.file);
  console.log("  " + Object.entries(r.counts).map(([k, n]) => k + " " + n).join(", "));
  const named = (l) => l.map((d) => d.name + " (" + d.why + ")").join("; ");
  if (!r.kept && r.leftOut.length) console.log("PARTIAL: no rival could be checked, none is in the numbers: " + named(r.leftOut));
  else if (r.barred.length) console.log("PARTIAL: " + r.barred.length + " rival(s) left out of the numbers, their sites refused or limited us: " + named(r.barred));
});
