// lib-phrase-map.mjs: the first page map (FIRST-PAGE-MAP). For every phrase people search, one cell per data item of first-page-contract.json:
// HAVE, INHERITED, MISSING (reason), PARTIAL (count), BLOCKED (reason from a record), NOT AVAILABLE FREE, OWNER DECISION.
// buildPhraseMap is pure: the files are passed in (path inside .pewp -> parsed JSON, undefined when the file is not there). readPhraseFiles is the reader.
// Phrases join on normQuery from research-lib.mjs (lowercase, collapse spaces, trim; no punctuation strip). The department of a gap comes from the contract, never from code.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { normQuery, classifyIntent, knownPlaces } from "./research-lib.mjs";
import { decode } from "./lib-site.mjs";

export const DEPTS = ["OMNIFRAME", "AUDIT", "WEBSITES", "PLATFORM", "OWNER DECISION"];
export const STATUSES = ["HAVE", "INHERITED", "MISSING", "PARTIAL", "BLOCKED", "NOT AVAILABLE FREE", "OWNER DECISION"];
const NOT_RUN = "step not run", NO_REC = "no record";
const stemOf = (q) => String(q ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
const idStem = (id) => stemOf(String(id ?? "").replace(/(-(mobile|desktop))?(\.(google|bing))?$/, ""));
const ageDays = (iso, now) => (Date.parse(now) - Date.parse(iso)) / 864e5;
const RANK = { HAVE: 0, PARTIAL: 1, BLOCKED: 2, MISSING: 3 };
const best = (cells) => cells.slice().sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9) || String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? "")))[0];
const cellOf = (status, reason, x = {}) => ({ status, reason, capturedAt: x.capturedAt ?? null, device: x.device ?? null, scope: x.scope ?? null, ...(x.from ? { from: x.from } : {}) });
// buy = transactional, compare = commercial in classifyIntent; the plain words are accepted too
const MONEY_INTENT = new Set(["buy", "compare", "transactional", "commercial"]);
const isNat = (c) => c.location?.scope === "national" && c.location?.requested === "United States" && String(c.status ?? "").toUpperCase() !== "BLOCKED";

export const isNationalClient = (rules) => rules?.rows?.serp?.reading === "national";

export function buildPhraseMap({ files, contract, business = null, client = { host: "", national: false }, now = new Date().toISOString(), intentOf = null }) {
  const F = (rel) => files[rel];
  const places = knownPlaces(business), labels = places.map((p) => p.label);
  const own = new Set(places.flatMap((p) => [p.label.toLowerCase(), p.city.toLowerCase()]));
  const intentFn = intentOf ?? ((q) => classifyIntent(q, { places }));
  // ---- the phrases, in the order they are first seen
  const U = new Map(), order = [];
  const add = (q, kind) => { const k = normQuery(typeof q === "string" ? q : q?.query); if (!k) return; if (!U.has(k)) { U.set(k, { key: k, sources: new Set(), order: order.length }); order.push(k); } U.get(k).sources.add(kind); };
  const head = new Map(), clusterOf = new Map();
  for (const c of F("research/clusters.json")?.clusters ?? []) { const h = normQuery(c.head); for (const q of c.queries ?? []) { const k = normQuery(q.query); add(q.query, "clusters"); if (!head.has(k)) { head.set(k, h); clusterOf.set(k, c.id); } } add(c.head, "clusters"); if (!head.has(h)) { head.set(h, h); clusterOf.set(h, c.id); } }
  const bing = new Map(); for (const k of F("research/bing.json")?.keywords ?? []) { add(k.query, "Bing"); const v = k.volume?.value; if (v != null) bing.set(normQuery(k.query), { v, at: k.volume.fetchedAt ?? null }); }
  const acPos = new Map(); for (const r of F("research/autocomplete.json")?.rows ?? []) { add(r.suggestion, "autocomplete"); const k = normQuery(r.suggestion); if (r.position != null && (!acPos.has(k) || r.position < acPos.get(k))) acPos.set(k, r.position); }
  const caps = new Map();   // engine|key -> captures
  for (const c of F("research/serp.json")?.captures ?? []) { add(c.query, "results page"); const id = (c.engine ?? "") + "|" + normQuery(c.query); if (!caps.has(id)) caps.set(id, []); caps.get(id).push(c); for (const p of c.paa ?? []) add(p?.question ?? p, "people also ask"); for (const p of c.relatedSearches ?? []) add(p?.query ?? p, "related searches"); }
  for (const r of F("research/gsc.json")?.rows ?? []) add(r.query, "Search Console");
  // ---- the money 20
  const info = (k) => ({ intent: intentFn(k) });
  const rows = order.map((k) => ({ ...U.get(k), intent: info(k).intent }));
  const rank = (r) => (bing.has(r.key) ? [0, -bing.get(r.key).v] : acPos.has(r.key) ? [1, acPos.get(r.key)] : [2, 0]);
  // money rule from the contract: a phrase with a free-download word, or another company's brand, is never a money phrase (the client's own brand is)
  const mr = contract.moneyRule ?? {}, esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), has = (k, list) => list.some((w) => new RegExp("(^|[^a-z0-9])" + esc(w) + "($|[^a-z0-9])", "i").test(k));
  const ownName = [business?.name, business?.domain, client.host].filter(Boolean).map((s) => String(s).toLowerCase()).join(" | ");
  const brands = [...(mr.otherBrands ?? []), ...(business?.competitors ?? []).map((c) => (typeof c === "string" ? c : c?.name)).filter(Boolean)].map((b) => String(b).toLowerCase()).filter((b) => !ownName.includes(b));
  const notMoney = (k) => has(k, mr.notWords ?? []) || has(k, brands);
  const cand = rows.filter((r) => MONEY_INTENT.has(r.intent) && !notMoney(r.key)).sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || a.order - b.order; }).slice(0, 20);
  const moneyOf = new Map(cand.map((r, i) => [r.key, i + 1]));
  rows.sort((a, b) => (moneyOf.has(a.key) ? moneyOf.get(a.key) : 1e9 + a.order) - (moneyOf.has(b.key) ? moneyOf.get(b.key) : 1e9 + b.order));

  // ---- one read of a results page: blocked, stale, empty, partial or have
  const gate = (c, item) => {
    const blocked = (why) => cellOf("BLOCKED", why, { capturedAt: c.capturedAt, device: c.device, scope: client.national ? "national" : "local" });
    if (String(c.status ?? "").toUpperCase() === "BLOCKED") return blocked("status BLOCKED" + (c.blocked ? ": " + (typeof c.blocked === "object" ? c.blocked.reason ?? JSON.stringify(c.blocked) : c.blocked) : ""));
    if (c.robotCheck) return blocked("robot check");
    if (c.id && idStem(c.id) !== stemOf(c.query)) return blocked("capture overwritten: the file " + c.id + " holds " + c.query);
    const req = c.location?.requested;
    if (client.national) { if (!isNat(c)) return blocked("read from the wrong place: asked " + (req ?? "none") + ", the client's places are United States national only (scope national, asked United States)"); }
    else {
      if (req && labels.length && !own.has(String(req).toLowerCase().trim())) return blocked("read from the wrong place: asked " + req + ", the client's places are " + labels.join("; "));
      if (c.engine === "bing") return blocked("not localized: Bing has no location setting");
      if (c.location?.localized !== true) return blocked("not localized: asked " + (req ?? "none") + ", footer " + (c.location?.footer || "none"));
    }
    return null;
  };
  const scope = () => (client.national ? "national" : "local");
  const readCell = (c, item, kind) => {
    const g = gate(c, item); if (g) return g;
    const x = { capturedAt: c.capturedAt, device: c.device, scope: scope() };
    const d = c.capturedAt ? ageDays(c.capturedAt, now) : 0;
    if (c.capturedAt && d > item.maxAgeDays) return cellOf("MISSING", "older than " + item.maxAgeDays + " days (read " + Math.floor(d) + " days ago)", x);
    if (kind === "types") return cellOf("HAVE", "AI overview " + (c.aiOverview?.present ? "yes" : "no") + ", " + (c.paa?.length ?? 0) + " questions, local pack " + (c.localPack?.length ?? 0), x);
    const n = (c.organic ?? []).length;
    if (!n) return cellOf("MISSING", "no results read", x);
    if (kind === "pos") return c.ourPosition ? cellOf("HAVE", c.ourPosition.value != null ? "position " + c.ourPosition.value : "absent: " + (c.ourPosition.unit ?? "not in the results read"), x) : cellOf("MISSING", NO_REC, x);
    if (n < 5) return cellOf("PARTIAL", n + " of 10 results", x);
    return cellOf("HAVE", n + " results", x);
  };
  // own read of this phrase, else the cluster head's (INHERITED, never HAVE), else nothing
  const inherit = (item, k, evalOwn) => {
    const o = evalOwn(k); if (o) return o;
    const h = head.get(k);
    if (h && h !== k) { const hc = evalOwn(h); if (hc) return ["HAVE", "PARTIAL"].includes(hc.status) ? { ...hc, status: "INHERITED", reason: "read from " + h + (hc.status === "PARTIAL" ? " (" + hc.reason + ")" : ""), from: h } : { ...hc, reason: "head " + h + ": " + hc.reason }; }
    return null;
  };
  const serpOwn = (item, engine, kind) => (k) => { const l = caps.get(engine + "|" + k); return l?.length ? best(l.map((c) => readCell(c, item, kind))) : null; };
  const pageOne = (k) => { const item = { maxAgeDays: 9999 }; const find = (kk) => { const l = caps.get("google|" + kk) ?? []; const ok = l.filter((c) => { const r = readCell(c, item, "top"); return r.status === "HAVE" || r.status === "PARTIAL"; }); return ok.sort((a, b) => String(b.capturedAt ?? "").localeCompare(String(a.capturedAt ?? "")))[0]; };
    const o = find(k); if (o) return { cap: o }; const h = head.get(k); if (h && h !== k) { const hc = find(h); if (hc) return { cap: hc, from: h }; } return null; };
  const listCell = (item, k, key, have, label) => {
    const po = pageOne(k); if (!po) return cellOf("MISSING", "no results read", {});
    const urls = (po.cap.organic ?? []).map((o) => o[key]).filter(Boolean), n = urls.length, got = urls.filter(have).length;
    const x = { capturedAt: have.at ?? null, scope: scope() };
    const st = got === 0 ? cellOf("MISSING", NO_REC + ": 0 of " + n + " " + label, x) : got < n ? cellOf("PARTIAL", got + " of " + n + " " + label, x) : cellOf("HAVE", got + " of " + n + " " + label, x);
    return po.from && st.status === "HAVE" ? { ...st, status: "INHERITED", reason: "read from " + po.from + " (" + st.reason + ")", from: po.from } : st;
  };
  const targetOf = (k) => { const t = F("targets.json")?.clusters ?? [], kk = head.get(k) ?? k; return t.find((c) => normQuery(c.primaryQuery) === k || (c.queries ?? []).some((q) => normQuery(q) === k)) ?? t.find((c) => normQuery(c.primaryQuery) === kk || (c.queries ?? []).some((q) => normQuery(q) === kk)) ?? null; };
  const pathOfUrl = (u) => { try { return new URL(u, "https://x.example").pathname.replace(/\/+$/, "") || "/"; } catch { return String(u); } };

  const evalItem = (item, k) => {
    const f = F(item.file), rule = item.rule;
    if (rule === "sources") return cellOf("HAVE", [...U.get(k).sources].join(", "));
    if (rule === "nafree") { const b = bing.get(k); return cellOf("NOT AVAILABLE FREE", b ? "Bing proxy " + b.v + " (Bing impressions, not a Google search count)" : acPos.has(k) ? "autocomplete position, not volume (position " + acPos.get(k) + ")" : "no proxy: no Bing volume and no autocomplete row", { capturedAt: b?.at ?? null }); }
    if (rule === "gsc" && business?.ownerDecision?.[item.id]) return cellOf("OWNER DECISION", String(business.ownerDecision[item.id]));
    if (rule === "intent") { const c = clusterOf.get(k); return f ? (c ? cellOf("HAVE", "intent " + intentFn(k) + ", cluster " + head.get(k)) : cellOf("MISSING", NO_REC)) : cellOf("MISSING", NOT_RUN); }
    if (!f) return cellOf("MISSING", NOT_RUN);
    if (rule === "bing-volume") { const b = bing.get(k); return b ? cellOf("HAVE", b.v + " Bing impressions", { capturedAt: b.at }) : cellOf("MISSING", NO_REC); }
    if (rule === "trend") { const r = (f.rows ?? []).find((x) => normQuery(x.service) === k); return r ? cellOf("HAVE", "state rank " + r.stateRank, { capturedAt: f.generatedAt ?? null, scope: scope() }) : cellOf("MISSING", NO_REC); }
    if (rule.startsWith("serp:")) return inherit(item, k, serpOwn(item, rule.slice(5), "top")) ?? cellOf("MISSING", NO_REC);
    if (rule === "serp-types") return inherit(item, k, serpOwn(item, "google", "types")) ?? cellOf("MISSING", NO_REC);
    if (rule.startsWith("ourpos:")) return inherit(item, k, serpOwn(item, rule.slice(7), "pos")) ?? cellOf("MISSING", NO_REC);
    if (rule === "winners") {
      if (f.fromSerp !== true) return cellOf("MISSING", "no top-10 reads: fromSerp is not true (only cached audits)", { capturedAt: f.generatedAt ?? null });
      return inherit(item, k, (kk) => { const c = (f.clusters ?? []).find((x) => normQuery(x.head) === kk); const pg = (c?.pages ?? []).filter((p) => p.fetchedAt && !p.error); return pg.length ? cellOf("HAVE", pg.length + " pages read", { capturedAt: pg.map((p) => p.fetchedAt).sort().pop() }) : null; }) ?? cellOf("MISSING", NO_REC);
    }
    if (rule === "authority") { const set = new Set((f.results ?? []).filter((r) => r.inGraph !== false).map((r) => String(r.domain).toLowerCase())); const h = (d) => set.has(String(d).toLowerCase()); h.at = f.generatedAt ?? null; return listCell(item, k, "domain", h, "domains"); }
    if (rule === "speed-top10") { const set = new Set((f.pages ?? []).map((p) => p.url)); const h = (u) => set.has(u); h.at = f.generatedAt ?? null; return listCell(item, k, "url", h, "URLs"); }
    if (rule === "target") { const t = targetOf(k); return t ? (t.targetPage ? cellOf("HAVE", "target page " + t.targetPage) : cellOf("MISSING", "no target page")) : cellOf("MISSING", NO_REC); }
    if (rule === "our-page" || rule === "our-speed") {
      const t = targetOf(k); if (!t?.targetPage) return cellOf("MISSING", t ? "no target page" : NO_REC);
      const p = pathOfUrl(t.targetPage);
      if (rule === "our-page") { const pg = f.pages?.[p]; return pg ? cellOf("HAVE", "title and H1 read for " + p, { capturedAt: f.capturedAt ?? null }) : cellOf("MISSING", NO_REC + " for " + p); }
      const hit = (f.pages ?? []).filter((x) => pathOfUrl(x.url) === p); return hit.length ? cellOf("HAVE", hit.length + " reads of " + p, { capturedAt: f.generatedAt ?? null }) : cellOf("MISSING", NO_REC + " for " + p);
    }
    if (rule === "indexed") { const kk = head.get(k) ?? k; const hit = (f.rows ?? []).flatMap((r) => (r.serviceChecks ?? []).map((s) => ({ ...s, engine: r.engine, at: r.capturedAt }))).filter((s) => normQuery(s.service) === k || normQuery(s.service) === kk); return hit.length ? cellOf("HAVE", hit.map((s) => s.engine + (s.listed ? " listed" : " not listed")).join(", "), { capturedAt: hit[0].at ?? null }) : cellOf("MISSING", NO_REC); }
    if (rule === "gsc") { const r = (f.rows ?? []).find((x) => normQuery(x.query) === k); return r ? cellOf("HAVE", (r.impressions ?? "?") + " impressions", { capturedAt: f.generatedAt ?? null }) : cellOf("MISSING", NO_REC); }
    return cellOf("MISSING", "no rule " + rule);
  };

  const phrases = rows.map((r) => ({ phrase: r.key, key: r.key, cluster: clusterOf.get(r.key) ?? null, head: head.get(r.key) ?? null, money: moneyOf.has(r.key), rank: moneyOf.get(r.key) ?? null, intent: r.intent, volume: bing.has(r.key) ? { bing: bing.get(r.key).v, label: "Bing impressions (proxy)" } : acPos.has(r.key) ? { acPosition: acPos.get(r.key), label: "autocomplete position, not volume" } : null, sources: [...r.sources], cells: Object.fromEntries(contract.items.map((i) => [i.id, evalItem(i, r.key)])) }));

  // ---- counts, gap groups (item, status, reason), departments
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])), G = new Map();
  const ownerOf = (item, st) => (st === "OWNER DECISION" ? "OWNER DECISION" : st === "BLOCKED" ? item.ownerBlocked ?? item.owner : item.owner);
  // the gap list groups cells by what is wrong, not by the one place or file name in the text
  const gapReason = (c) => (c.status === "PARTIAL" ? "partial read (under 5 results)" : c.reason.replace(/^capture overwritten:.*/, "capture overwritten").replace(/^(older than \d+ days).*/, "$1").replace(/^(not localized: asked .*?), footer .*/, "$1").replace(/^status BLOCKED: .*/, "status BLOCKED").replace(/^head [^:]*: /, "").replace(/^(no record): .*/, "$1").replace(/^(no record) for .*/, "$1"));
  const group = (item, st, reason, n) => { const id = item.id + "|" + st + "|" + reason; if (!G.has(id)) G.set(id, { item: item.id, what: item.what, owner: ownerOf(item, st), status: st, reason, count: 0, step: item.step }); G.get(id).count += n; };
  for (const p of phrases) for (const item of contract.items) { const c = p.cells[item.id]; counts[c.status]++; if (["MISSING", "BLOCKED", "PARTIAL", "OWNER DECISION"].includes(c.status)) group(item, c.status, gapReason(c), 1); }
  for (const item of contract.items) { if (item.rule === "nafree" || item.rule === "sources") continue; if (business?.ownerDecision?.[item.id]) group(item, "OWNER DECISION", String(business.ownerDecision[item.id]), 0); else if (!F(item.file) && item.rule !== "intent") group(item, "MISSING", NOT_RUN, 0); }
  const gaps = [...G.values()], known = (contract.knownGaps ?? []).map((g) => ({ ...g }));
  const byDept = Object.fromEntries(DEPTS.map((d) => [d, { gaps: 0, cells: 0, known: 0 }]));
  for (const g of gaps) { byDept[g.owner].gaps++; byDept[g.owner].cells += g.count; }
  for (const g of known) { byDept[g.owner].gaps++; byDept[g.owner].known++; }
  const steps = [...new Set(contract.items.filter((i) => gaps.some((g) => g.item === i.id && g.reason === NOT_RUN) && !/^none/.test(i.step)).map((i) => i.step))];
  return { phrases, counts, gaps, known, byDept, steps, client: { host: client.host, national: !!client.national }, now };
}

// ---- the reader: every file the contract names, plus the files the phrases come from, plus the newest speed and snapshot reads
const rj = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
// The title of a saved page the browser did not measure (snapshot-site --browser-pages), from the HTML as sent; null when there is none.
function savedTitle(dir) {
  try { const t = zlib.gunzipSync(fs.readFileSync(path.join(dir, "raw.html.gz"))).toString("utf8").match(/<title[^>]*>([\s\S]*?)<\/title>/i); return t ? decode(t[1]).replace(/\s+/g, " ").trim() : null; } catch { return null; }
}
export function readPhraseFiles(pewp, contract) {
  const out = {}, rels = new Set(["research/clusters.json", "research/bing.json", "research/autocomplete.json", "research/serp.json", "research/gsc.json", "targets.json", ...contract.items.map((i) => i.file)]);
  for (const rel of rels) { if (rel === "psi/latest.json" || rel === "snapshots/pages.json") continue; const d = rj(path.join(pewp, rel)); if (d !== undefined) out[rel] = d; }
  try { const f = fs.readdirSync(path.join(pewp, "psi")).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().pop(); if (f) { const d = rj(path.join(pewp, "psi", f)); if (d) out["psi/latest.json"] = { generatedAt: d.generatedAt ?? f.slice(0, 10) + "T00:00:00.000Z", pages: d.pages ?? [] }; } } catch { /* none */ }
  try {
    const base = path.join(pewp, "..", "snapshots"), day = fs.readdirSync(base).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(x)).sort().pop();
    if (day) { const pagesDir = path.join(base, day, "pages"), pages = {}; for (const slug of fs.readdirSync(pagesDir)) { const dir = path.join(pagesDir, slug), d = rj(path.join(dir, "browser-mobile.json")), r = d ? null : rj(path.join(dir, "response.json")), title = d ? d.page?.title ?? null : r?.status === 200 ? savedTitle(dir) : null, at = d ? d.page?.url : r?.finalUrl || r?.url; if (d || title !== null) pages[at ? new URL(at, "https://x.example").pathname.replace(/\/+$/, "") || "/" : slug === "home" || slug === "index" ? "/" : "/" + slug] = { title, words: d?.page?.words ?? null }; } out["snapshots/pages.json"] = { capturedAt: day.slice(0, 10) + "T00:00:00.000Z", pages }; }
  } catch { /* none */ }
  return out;
}
export const readContract = (dir) => rj(path.join(dir, "first-page-contract.json"));
export function readPhraseMap({ pewp, contract, business, client, now }) { return buildPhraseMap({ files: readPhraseFiles(pewp, contract), contract, business, client, now }); }
