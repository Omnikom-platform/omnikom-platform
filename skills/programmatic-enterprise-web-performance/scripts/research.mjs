// S2 research: runs the free-source research steps in order from state and writes <pewp>/research/*.json, research/report.md and
// <pewp>/targets.json (schemas/targets.md). Each step is also usable alone (research-*.mjs). A step whose source is missing is recorded
// BLOCKED with what unblocks it and the run goes on; nothing is ever filled from memory. Scripts never prompt and never fetch Google.
// Usage: node research.mjs <url | repo path> [--cwd DIR] [--dry] [--yes] [--lanes]
//   seeds:        --service S (repeat) [--pattern P]... [--query Q]...      (or research/seeds.json already there; with none of these and a business.json
//                 `vocabulary`, the vocabulary is the service list). The seeds are a PROPOSAL (G3): the demand steps (Bing, forums, the capture list)
//                 refuse to run (exit 3, "NEEDS-APPROVAL seeds:") unless <pewp>/approved/seeds.json lists the same queries as research/seeds.json
//                 (node approve.mjs <target> seeds --by NAME) or --yes is given because the owner already agreed. --dry is never blocked.
//   demand:       --gsc-property P  --kwp-file F  --bing-max-calls 60  [--no-related] [--keep-brands]  --wiki-title T (repeat)  --forums [--forum-query Q]...
//                 (--no-related: Bing seed volumes only, no related keywords; --keep-brands: keep related keywords that name another site, e.g. zillow)
//   captures:     --capture-dir DIR (default <pewp>/captures/serp)  --device desktop|mobile (for old text captures)  --use-existing-captures
//   competitors:  --competitor domain (repeat)  --from-serp (also audit the sites that win the captured results pages; listed in the plan)
//                 --max-competitors 12  --authority [--authority-cache DIR --authority-release ID]  [--approved-competitors FILE]
//                 When <pewp>/approved/competitors.json exists (the owner-approved list) the audit reads exactly its rows with a domain (plus --competitor);
//                 --from-serp picks are then only SUGGESTED in the report, never audited.
//   AI answers:   --question Q  (the owner's captures in <pewp>/captures/ai/ by the five commands ai-prompt, ai-lock, ai-ask, ai-count, ai-import; --gemini and --ai-questions are refused)
//   reuse:        --existing-dir DIR (repeat)  --max-age-days 30
//   cost:         --dry prints the plan and the line "capture list from: ..." (which searches the capture list asks for, and why) and fetches nothing; a plan above --confirm-above (default 150) external calls runs only when the owner approved its cost (node approve.mjs <target> research-cost --by NAME, which signs research/research-cost.json) or --yes is given.
// Exit codes: 0 targets.json written (blocked steps are listed in report.md and state), 1 a step crashed or the output failed its checks,
//             2 usage, 3 BLOCKED (no intake yet, no query universe, owner confirmation needed, or NEEDS-APPROVAL seeds).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { markStage } from "./state.mjs";
import { sha256, signedCopy } from "./approve.mjs";
import { RuleMissing } from "./lib-rules.mjs";
import { matchPages, noRival, pageTypeOf, pageTypeOfPage, schemaInfoOf } from "./lib-growth.mjs";
import { htmlInfo } from "./measure-sources.mjs";
import { demandCaptures, otherDeal, Blocked, Usage, J, W, iso, context, needBusiness, runCli, readStep, factor, fact, knownPlaces, allPlaces, classifyIntent, placeInQuery, queryOverlap, tokens, stem, sameQuery, domainOf, normQuery, pathOf, ageDays, localeOf, sameService, isLocalBusiness, noSite, NO_SITE } from "./research-lib.mjs";
import * as existing from "./research-existing.mjs";
import * as seeds from "./research-seeds.mjs";
import { worthOf, byWorth, readSheet } from "./lib-phrase-sheet.mjs";
import * as gsc from "./research-gsc.mjs";
import * as bing from "./research-bing.mjs";
import * as kwp from "./research-kwp.mjs";
import * as wiki from "./research-wiki.mjs";
import * as forums from "./research-forums.mjs";
import * as serp from "./research-serp-import.mjs";
import * as cluster from "./research-cluster.mjs";
import * as competitors from "./research-competitors.mjs";
import { approvedCompetitorRows } from "./research-competitors.mjs";
import * as ai from "./research-ai.mjs";
import * as autocomplete from "./research-autocomplete.mjs";
import { writeStep } from "./research-lib.mjs";
import * as winners from "./research-winners.mjs";
import * as assets from "./research-assets.mjs";
import * as citations from "./research-citations.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Bing's related searches (captures/related/<seed>.bing.json, read from the results page after the phrase was typed): their own step, never mixed into autocomplete
export async function readRelated(ctx) {
  const d = path.join(ctx.pewp, "captures", "related"), files = fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /\.json$/i.test(f)).sort() : [], rows = [], rejected = [];
  for (const f of files) {
    const file = path.join(d, f), j = J(file), why = [];
    if (!j) why.push("not valid JSON");
    else {
      if (!j.seed) why.push("no seed");
      if (!j.capturedAt || Number.isNaN(Date.parse(j.capturedAt))) why.push("no capture date");
      if (!Array.isArray(j.related) || !j.related.length) why.push("no related list");
    }
    if (why.length) { rejected.push({ file, reason: why.join("; ") }); continue; }
    const seen = new Set();
    for (const s of j.related) { const q = normQuery(s); if (!q || seen.has(q)) continue; seen.add(q); rows.push({ seed: normQuery(j.seed), related: q, position: seen.size, engine: String(j.engine || "bing").toLowerCase(), capturedAt: j.capturedAt, file }); }
  }
  return writeStep(ctx, "related", { dir: d, files: files.length, rejected, rows });
}

// ---------- G3: the demand steps run only on seeds the owner approved ----------
// D6: an owner-input file newer than business.json means the owner gave something after the intake (nine cities after two): the research was made from the old one. Same door as the seeds approval: nothing is fetched.
export function staleIntake(ctx) {
  const dir = path.join(ctx.pewp, "owner-input"), bj = path.join(ctx.pewp, "business.json");
  if (!fs.existsSync(dir) || !fs.existsSync(bj)) return null;
  const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : files.push(p); } }; walk(dir);
  const newer = files.filter((f) => fs.statSync(f).mtimeMs > fs.statSync(bj).mtimeMs + 1000).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  return newer ? `redo intake: ${path.relative(ctx.pewp, newer).replaceAll("\\", "/")} is newer than business.json` : null;
}
export class NeedsApproval extends Error { constructor(text) { super(text); this.text = text; } }
const seedKey = (x) => normQuery(typeof x === "string" ? x : x?.query);
// { needed, ok, reason, count }: needed = there are seeds to spend calls on; ok = <pewp>/approved/seeds.json lists exactly the queries of research/seeds.json
export function seedsApproval(ctx) {
  const doc = readStep(ctx, "seeds"), cur = new Set((doc?.status === "ok" ? doc.queries || [] : []).map(seedKey).filter(Boolean));
  if (!cur.size) return { needed: false, ok: true, reason: "no seeds yet", count: 0 };
  const ap = J(path.join(ctx.pewp, "approved", "seeds.json"));
  if (!ap) return { needed: true, ok: false, reason: "have not been approved: approved/seeds.json does not exist", count: cur.size };
  const have = new Set((Array.isArray(ap) ? ap : ap.queries || []).map(seedKey).filter(Boolean));
  const added = [...cur].filter((x) => !have.has(x)), removed = [...have].filter((x) => !cur.has(x));
  if (!added.length && !removed.length) return { needed: true, ok: true, reason: "approved (approved/seeds.json lists the same queries)", count: cur.size };
  return { needed: true, ok: false, reason: `differ from the approved list: ${added.length} not approved yet (${added.slice(0, 3).join("; ")}${added.length > 3 ? "; ..." : ""}), ${removed.length} approved but no longer in research/seeds.json`, count: cur.size };
}
const needsApprovalText = (ctx, g) => `NEEDS-APPROVAL seeds: the ${g.count} seed queries in research/seeds.json ${g.reason}. Bing, forums and the capture list spend calls and the owner's time on exactly these searches, so the owner approves them first. Show the owner ${path.join(ctx.rdir, "seeds.json")} (every query says where it came from), then run: node approve.mjs ${ctx.loc.target} seeds --by NAME   or, when the owner has already agreed to this list, re-run with --yes. Nothing was fetched.`;
const GENERIC = new Set("home homes house houses real estate agent agents realtor realtors company companies service services best top near sell buy cash free quote contact".split(" "));

// ---------- helpers for the targets ----------
export function existingPages(ctx) {
  const snaps = ctx.loc.snapshots; if (!snaps || !fs.existsSync(snaps)) return [];
  const dir = fs.readdirSync(snaps).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(x)).sort().reverse().map((d) => path.join(snaps, d)).find((d) => J(path.join(d, "_site.json"))?.finishedAt);
  if (!dir) return [];
  const site = J(path.join(dir, "_site.json")), out = [];
  for (const p of (site.pages || []).slice(0, 300)) {
    const rd = (f) => { try { return fs.readFileSync(path.join(dir, "pages", p.slug, f), "utf8"); } catch { return ""; } };
    const head = rd("head.html"), body = rd("body.html");
    const title = (head.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || "";
    const h1 = (body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || "";
    const jsonld = [...(head + body).matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi)].map((m) => { try { return { parsed: JSON.parse(m[1]) }; } catch { return { parsed: null }; } });
    out.push({ path: pathOf(p.finalUrl || p.url) || "/", title, h1, jsonld, snapshot: path.basename(dir), slug: p.slug, url: p.finalUrl || p.url });
  }
  return out;
}
function formatOf(top3, ownDomain) {
  const kinds = top3.map((o) => {
    const p = (o.url ? pathOf(o.url) : "") || "";
    if (!o.url) return null;
    if (/\/(blog|news|articles?|guides?|learn|resources)\b|\/(how|what|why|when|can|is|are)-/.test(p)) return "guide";
    if (/calculator|estimate|home-value|valuation|tool/.test(p)) return "tool";
    if (/for-sale|homes-for-sale|listings?|\/homes\b|\/properties/.test(p)) return "listing page";
    if (/agents?|professionals|directory|reviews|best-/.test(p)) return "directory or profile page";
    if (p === "/" || p === "") return "home page";
    return "service or city landing page";
  }).filter(Boolean);
  if (!kinds.length) return "unknown (the capture holds no page addresses)";
  const n = new Map(); kinds.forEach((k) => n.set(k, (n.get(k) || 0) + 1));
  return [...n].sort((a, b) => b[1] - a[1])[0][0];
}
// 9.3 page type of the top results, most common wins (TR-216 winningFormat). The winner audit knows schema types; a bare capture only has URL and host.
export function winningPageType(top, win) {
  const audited = new Map((win?.pages || []).filter((p) => p && !p.error).map((p) => [p.url || p.domain, p]));
  const types = top.map((o) => { const a = audited.get(o.url) || [...audited.values()].find((p) => p.domain === o.domain); return pageTypeOf({ schemaTypes: a?.schemaTypes || [], path: (o.url ? pathOf(o.url) : "") || "/", host: o.domain }); });
  if (!types.length) return "page";
  const n = new Map(); types.forEach((t) => n.set(t, (n.get(t) || 0) + 1));
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
}
const recurring = (titles, qTokens) => {
  const c = new Map();
  for (const t of titles) for (const w of new Set(tokens(t))) if (w.length > 3 && !GENERIC.has(w) && !qTokens.has(w)) c.set(w, (c.get(w) || 0) + 1);
  return [...c].filter(([, n]) => n >= 2).map(([w]) => w).slice(0, 6);
};
// "we buy houses tracy ca" and "we buy houses livermore ca" share 80% of their words but are different searches: queries about different
// places are never the same query (a page per city).
export const queryMatchesPage = (q, text, places) => sameQuery(q, text) && (placeInQuery(q, places)?.label || null) === (placeInQuery(text, places)?.label || null);
const INTENT_WEIGHT = { transactional: 3, local: 3, commercial: 2, informational: 1, navigational: 0.5 };

export function buildTargets(ctx, { clusters, captures, portals, wikiDoc, forumsDoc, gscDoc, pages, winnersDoc = null }) {
  const b = ctx.business, places = allPlaces(ctx, (n) => readStep(ctx, n)), own = b.domain;
  // navigational = the query names the business (full name or domain stem), not just one word of it ("tracy" is also a city)
  const brand = [normQuery(b.name).replace(/\b(llc|inc|corp|co|ltd)\b\.?/g, "").replace(/\s+/g, " ").trim(), own.split(".")[0].toLowerCase()].filter((x) => x && x.length > 4);
  const entityTitles = (wikiDoc?.entities || []).filter((e) => e.article).map((e) => e.title);
  const capsOf = (q) => captures.filter((c) => normQuery(c.query) === q && c.status !== "BLOCKED");
  const out = [];
  for (const cl of clusters) {
    const head = cl.head, memberCaps = cl.queries.flatMap((m) => capsOf(m.query));
    const headCap = cl.captureOfHead ? captures.find((c) => c.file === cl.captureOfHead.file) : null;
    const place = placeInQuery(head, places);
    const seenHere = memberCaps.filter((c) => c.engine === "google" && c.use !== "demand"); // a demand page says nothing about the map pack
    const localPackSeen = seenHere.length > 0 && seenHere.filter((c) => c.features.includes("local_pack")).length * 2 >= seenHere.length;
    // 9.2 intent: the head capture's SERP (features + organic results) feeds rules 1-4; a cluster without a capture is judged on the query alone.
    const locale = localeOf(b.market);
    const read = classifyIntent(head, { places, brand, localPackSeen, serp: headCap ? { features: headCap.features || [], organic: headCap.organic || [] } : null, locale, extraModifiers: b.intentModifiers || null });
    const location = place ? place.label : read === "local" ? (b.rankTracking?.locations?.[0] || b.locations?.[0]?.name || null) : null;
    const intent = read === "local" && !location && cl.fromSeed ? "commercial" : read;   // a business that names no town has no local search: its own seed stays a target, for a buyer anywhere
    // serp features
    // the queries of one cluster share their results, so the features seen on any of their captures (same engine and device) belong to the cluster
    const sameSerp = headCap ? memberCaps.filter((c) => c.engine === headCap.engine && c.device === headCap.device && c.use === headCap.use) : [];
    const demand = headCap?.use === "demand", web = headCap?.engine === "web";
    const serpFeatures = web ? fact([], `FEATURES NOT CAPTURED: a web search, ${headCap.capturedAt.slice(0, 10)}, gives a list of links only; the empty list means UNKNOWN`, `${headCap.capturedAt.slice(0, 10)}T00:00:00.000Z`, headCap.file, { location: headCap.locationLabel }) : demand ? fact([], "FEATURES NOT CAPTURED: this results page was read from outside the area and is used for demand only; the empty list means UNKNOWN", `${headCap.capturedAt.slice(0, 10)}T00:00:00.000Z`, headCap.file, { location: headCap.locationLabel, device: headCap.device }) : headCap ? fact([...new Set(sameSerp.flatMap((c) => c.features))].sort(), `${headCap.engine} results captured in the browser (${headCap.browser || "browser"}), ${sameSerp.length} capture(s) of this cluster's queries, head ${headCap.status}`, `${headCap.capturedAt.slice(0, 10)}T00:00:00.000Z`, headCap.file, { location: headCap.locationLabel, device: headCap.device })
      : fact([], "NOT CAPTURED: no browser capture of this query yet (research/capture-requests.json); the empty list means UNKNOWN, not 'no features'", iso(), null, {});
    const others = headCap ? headCap.organic.filter((o) => o.domain !== own && !o.domain.endsWith("." + own) && !(web && noRival(o.domain))) : [];
    const top = others.filter((o) => o.url).slice(0, 3); // the contract wants absolute URLs; a capture that holds only domains yields none
    // difficulty: the share of the captured organic slots held by portals (domains that fill many different SERPs); a SIGNAL, labelled
    let difficulty = null;
    if (headCap && !web && portals.length && headCap.organic.length >= 5) {
      const n = headCap.organic.filter((o) => portals.includes(o.domain)).length;
      difficulty = fact(Math.round((100 * n) / headCap.organic.length), `computed from the ${headCap.engine} capture: percent of the ${headCap.organic.length} organic results held by portals/aggregators (domains in 25%+ of all ${captures.length} captured SERPs: ${portals.slice(0, 6).join(", ")}); a signal, not a difficulty score`, `${headCap.capturedAt.slice(0, 10)}T00:00:00.000Z`, headCap.file, { estimate: true, location: headCap.locationLabel, device: headCap.device });
    }
    // questions and entities
    const qs = new Map();
    for (const c of memberCaps) for (const q of c.paa || []) qs.set(normQuery(q), q);
    for (const f of forumsDoc?.questions || []) { const ft = new Set(tokens(f.question)); const ht = tokens(head); if (ht.length && ht.filter((t) => ft.has(t)).length / ht.length >= 0.6) qs.set(normQuery(f.question), f.question); }
    const qTokens = new Set(tokens(`${head} ${cl.queries.map((m) => m.query).join(" ")}`));
    const entities = [...new Set([...(place ? [place.label] : []), ...entityTitles.filter((t) => tokens(t).some((w) => qTokens.has(w)) || [...qs.values()].some((q) => normQuery(q).includes(normQuery(t.split(",")[0])))), ...recurring(top.map((o) => o.title || ""), qTokens)])];
    const win = (winnersDoc?.clusters || []).find((w) => w.clusterId === cl.id); // the winning pages audited for this cluster (or the cached competitor audits)
    const allEntities = [...new Set([...(win?.entities || []), ...entities])];
    // target page: an existing page that already answers the query (title/H1 match >= 80%), else the page Search Console shows for it, else new
    let targetPage = "new", targetWhy = "no existing page matches";
    // 9.7: an existing indexable page matches when its title or h1 contains the primary query's head term AND its page type (9.3) is compatible with the
    // cluster's intent (the plan gives every planned page a cta, so a plain page counts as compatible with a transactional cluster); several matches -> the
    // one with most Search Console clicks for the cluster's queries, else the shortest path.
    const gr = (gscDoc?.rows || []).filter((r) => cl.queries.some((m) => m.query === normQuery(r.query)));
    const clicksByPath = new Map(); for (const r of gr) clicksByPath.set(pathOf(r.page) || r.page, (clicksByPath.get(pathOf(r.page) || r.page) || 0) + (r.clicks?.value ?? 0));
    const cands = pages.map((p) => ({ ...p, pageType: pageTypeOfPage({ path: p.path, jsonld: p.jsonld || [] }) }));
    const m97 = matchPages({ primaryQuery: head, intent }, cands, { locale, clicks: (p) => clicksByPath.get(p.path) || 0, cta: true });
    const pg = m97.match;
    if (pg) { targetPage = pg.path; targetWhy = `title/H1 of ${pg.path} has the head term and its page type (${pg.pageType}) fits the ${intent} intent (snapshot ${pg.snapshot})${m97.others.length ? `; ${m97.others.length} other page(s) match too: cannibalisation candidates ${m97.others.map((o) => o.path).join(", ")}` : ""}`; }
    let rankPos = null;
    if (gr.length) {
      const byPage = new Map(); gr.forEach((r) => byPage.set(r.page, (byPage.get(r.page) || 0) + r.impressions.value));
      const best = [...byPage].sort((a, c) => c[1] - a[1])[0][0];
      if (targetPage === "new") { targetPage = pathOf(best) || "new"; targetWhy = "the page Search Console shows most for this cluster"; }
      rankPos = gr.filter((r) => r.page === best).sort((a, c) => c.impressions.value - a.impressions.value)[0].position.value;
    }
    // a measured volume scores 1 + log10(1 + n); a tier estimate scores 1 + 0.5 x rank (T1 2.5, T2 2, T0 1.5), which sits below a measured 100
    const volScore = typeof cl.volume?.value === "number" ? 1 + Math.log10(1 + cl.volume.value) : 1 + 0.5 * (cl.volume?.rank || 0), cpc = cl.value?.value ?? 0;
    const impact = volScore * (INTENT_WEIGHT[intent] || 1) * (cpc ? 1 + Math.log10(1 + cpc) : 1);
    const ease = Math.max(0.5, (rankPos != null && rankPos <= 20 ? 3 : targetPage !== "new" ? 2 : 1) - (difficulty && difficulty.value >= 60 ? 0.5 : 0));
    out.push({
      id: cl.id, primaryQuery: head, queries: [...new Set(cl.queries.map((m) => m.query))], intent, location, ...(cl.fromSeed ? { seed: true } : {}), // D10: a seed is a target with or without a number
      volume: cl.volume, difficulty, value: cl.value || null, serpFeatures,
      winningFormat: win?.format || (headCap ? formatOf(top, own) : "unknown (no capture yet)"),
      winningPageType: win?.pageType || winningPageType(top, win),
      requiredTerms: win?.requiredTerms || [],
      competitorsTop3: top.map((o) => ({ url: o.url || "", domain: o.domain })),
      ...(win?.wordRange ? { wordRange: win.wordRange } : {}),
      ...(cl.sharedWith?.length ? { sharedWith: cl.sharedWith } : {}), // the source section also names another business: the owner decides
      requiredEntities: allEntities, questions: [...qs.values()].slice(0, 15), targetPage,
      priority: Math.round(impact * ease * 100) / 100,
      _why: { targetWhy, basis: cl.queries.map((m) => m.basis), winnersBasis: win?.basis || null, topDomains: others.slice(0, 3).map((o) => o.domain), captureHasUrls: others.some((o) => o.url), ...(demand ? { demand: true } : {}), ...(web ? { web: headCap.capturedAt.slice(0, 10) } : {}) },
    });
  }
  out.sort((a, c) => c.priority - a.priority || a.primaryQuery.localeCompare(c.primaryQuery));
  const taken = new Map(); // one cluster = one page: the higher-priority cluster keeps an existing page, the other is a new page
  for (const c of out) {
    if (c.targetPage === "new") continue;
    const key = c.targetPage.replace(/\/+$/, "").toLowerCase() || "/";
    if (taken.has(key)) { c._why.targetWhy = `${c.targetPage} already belongs to cluster ${taken.get(key)}; this one needs its own page (${c._why.targetWhy})`; c.targetPage = "new"; } else taken.set(key, c.id);
  }
  return out;
}

// ---------- checks on targets.json (ours; targets-validate.mjs is also called when it exists) ----------
export const NO_VOLUME = "no volume"; // PLAN-NO-VOLUME-FALLBACK: the reason a target carries a null volume when no search in the run has one (a seed needs none)
// a no-site business gives a bare service ("drain cleaning") the business's own city as location, the same as its city twin ("drain cleaning in tracy ca"); they are two searches: a general one and a city one
const namesCity = (q, label) => tokens(String(label).split(",")[0]).every((w) => tokens(q).includes(w));
export const sameTarget = (a, b) => (a.location ?? null) === (b.location ?? null) && (a.location ? namesCity(a.primaryQuery, a.location) === namesCity(b.primaryQuery, a.location) && sameService(a.primaryQuery, b.primaryQuery, a.location) : sameQuery(a.primaryQuery, b.primaryQuery)) && !otherDeal(a.primaryQuery, b.primaryQuery);
// a search proposed from the client's own page that is the same search as another target joins it: one page, never two (the check below stays as strict as it was)
export function foldProposed(list, proposed) {
  const isProposed = (c) => proposed.has(normQuery(c.primaryQuery)), out = [];
  for (const c of [...list.filter((x) => !isProposed(x)), ...list.filter(isProposed)]) {
    const home = isProposed(c) ? out.find((x) => sameTarget(x, c)) : null;
    if (home) home.queries = [...new Set([...home.queries, ...c.queries])]; else out.push(c);
  }
  return list.filter((c) => out.includes(c));
}
export function checkTargets(t) {
  const errs = [], ids = new Set(), pq = [];
  if (!t.market?.country || !t.market?.language) errs.push("market missing");
  const isFact = (f) => f && typeof f === "object" && "value" in f && f.source && f.fetchedAt && "cacheFile" in f;
  for (const c of t.clusters || []) {
    if (!/^c-[a-z0-9]+(-[a-z0-9]+)*$/.test(c.id)) errs.push(`id "${c.id}" does not look like c-<slug>`);
    if (ids.has(c.id)) errs.push(`duplicate id ${c.id}`); ids.add(c.id);
    for (const q of pq) if (q === normQuery(c.primaryQuery)) errs.push(`two clusters share primaryQuery "${c.primaryQuery}"`);
    pq.push(normQuery(c.primaryQuery));
    for (const k of ["volume", "serpFeatures"]) if (!isFact(c[k])) errs.push(`${c.id}.${k} is not a sourced number`);
    if (c.volume?.value == null && c.seed !== true && c.volume?.reason !== NO_VOLUME) errs.push(`${c.id}.volume has no number (an unmeasured search stays out of targets.json)`);
    for (const x of c.competitorsTop3 || []) if (!/^https?:\/\//.test(x.url || "")) errs.push(`${c.id}.competitorsTop3 url "${x.url}" is not absolute`);
    for (const k of ["difficulty", "value"]) if (c[k] != null && !isFact(c[k])) errs.push(`${c.id}.${k} is not a sourced number`);
    for (const [k, v] of [["primaryQuery", c.primaryQuery], ["location", c.location], ...(c.queries || []).map((q) => ["queries", q]), ...(c.questions || []).map((q) => ["questions", q]), ...(c.requiredEntities || []).map((q) => ["requiredEntities", q])]) if (/[{}]/.test(String(v ?? ""))) errs.push(`${c.id}.${k} contains an unfilled placeholder: "${v}"`);
    if (c.intent === "local" && !c.location) errs.push(`${c.id} is local but has no location`);
    if (!(c.targetPage === "new" || String(c.targetPage).startsWith("/"))) errs.push(`${c.id}.targetPage "${c.targetPage}" is not a path or "new"`);
    if (!c.queries?.includes(c.primaryQuery)) errs.push(`${c.id}.queries lacks the primary query`);
  }
  const prim = (t.clusters || []).map((c) => c.primaryQuery);
  const cls = t.clusters || [];
  for (let i = 0; i < prim.length; i++) for (let j = i + 1; j < prim.length; j++) if (sameTarget(cls[i], cls[j])) errs.push(`cannibalisation: "${prim[i]}" and "${prim[j]}" are the same query (>= 80% token overlap)`);
  return errs;
}

// ---------- the plain-words report ----------
export function reportMd(ctx, S, targets, steps, req, why = {}, unmeasured = []) {
  const b = ctx.business, cl = targets.clusters, f = (x) => (x?.value == null ? "not measured" : Array.isArray(x.value) ? x.value.join(", ") : x.value);
  const tier = cl.filter((c) => c.volume.rank);
  const vol = (x) => (x?.value == null ? "not measured" : typeof x.value === "string" ? `${x.value}, an estimate` : `${x.estimate ? "about " : ""}${x.value}${x.range ? ` (range ${x.range[0]} to ${x.range[1]})` : ""}`);
  const blocked = steps.filter((s) => s.status === "blocked"), failed = steps.filter((s) => s.status === "failed");
  const caps = S.serp?.captures || [];
  const aiRows = S.ai?.rows || [], outside = S.serp?.forDemand || [], kept = outside.filter((c) => c.engine !== "web"), webRows = outside.filter((c) => c.engine === "web");
  const L = [];
  L.push(`# Research: ${b.name} (${b.domain}), ${iso().slice(0, 10)}`, "");
  L.push(`**Short answer:** ${cl.length} search topics (clusters) found for ${b.name} in ${b.market?.country || ctx.market.country}; ${cl.filter((c) => !/^(NOT CAPTURED|FEATURES NOT CAPTURED: a web search)/.test(c.serpFeatures.source)).length} have a captured results page, ${cl.filter((c) => typeof c.volume.value === "number").length} have a measured demand number${tier.length ? ` and ${tier.length} rest on a free demand-tier estimate (no count)` : ""}, ${blocked.length} of ${steps.length} research steps are BLOCKED${failed.length ? `, ${failed.length} FAILED` : ""}. ${blocked.length ? "Nothing blocked was filled in from memory." : ""}`, "");
  L.push("Words used: a **cluster** is a group of searches that one page should answer (they get mostly the same results). **SERP** means the search results page. **Volume** is how often a search happens in a month; where it is marked an estimate it is a range or a stand-in (Keyword Planner ranges, Bing impressions, our own Search Console impressions), never an exact count. **Captured in browser** means a person looked at the real results page in a browser, at human pace, and saved it.", "");
  L.push("## What ran, and what is blocked", "", "| Step | Result | What it needs |", "|---|---|---|");
  for (const s of steps) L.push(`| ${s.step} | ${s.status.toUpperCase()}${s.note ? `: ${s.note}` : ""} | ${s.unblock || s.error || ""} |`);
  L.push("", "## 1. Demand: what people search (top clusters first)", "", "| # | Primary search | Intent | Place | Volume (source) | Page to target | Priority |", "|---|---|---|---|---|---|---|");
  cl.slice(0, 40).forEach((c, i) => L.push(`| ${i + 1} | ${c.primaryQuery} (+${c.queries.length - 1} variants) | ${c.intent} | ${c.location || "-"} | ${vol(c.volume)} (${String(c.volume.source).slice(0, 70)}) | ${c.targetPage} | ${c.priority} |`));
  if (cl.length > 40) L.push(`| | ... ${cl.length - 40} more in targets.json | | | | | |`);
  if (tier.length) L.push("", `**Clusters resting on a tier estimate, not a measured volume (${tier.length}):** ${tier.slice(0, 15).map((c) => `${c.primaryQuery} (${c.volume.value.slice(0, 2)})`).join("; ")}${tier.length > 15 ? " ..." : ""}. The tier is the Bing autocomplete signal recorded in ${[...new Set(tier.map((c) => path.basename(String(c.volume.cacheFile))))].join(", ")} (dated ${[...new Set(tier.map((c) => c.volume.fetchedAt.slice(0, 10)))].join(", ")}): T1 = people type this phrase, T2 = only related phrases appear, T0 = not tested, so only the results page shows interest. It orders the work; it is not a search count. A measured volume (Search Console, Bing, Keyword Planner) replaces it as soon as one exists.`);
  const sharedCl = cl.filter((c) => c.sharedWith?.length);
  if (sharedCl.length) L.push("", `**Shared with another business: owner decides (${sharedCl.length}).** These clusters come from a keyword-map section that names ${[...new Set(sharedCl.flatMap((c) => c.sharedWith))].join(", ")} as well as ${b.name} (for example "${sharedCl[0].primaryQuery}"). They are marked \`sharedWith\` in targets.json; keep, give to the other business, or drop each: ${sharedCl.slice(0, 12).map((c) => c.primaryQuery).join("; ")}${sharedCl.length > 12 ? " ..." : ""}.`);
  const refSec = (S.existing?.refused || []).filter((r) => r.section);
  if (refSec.length) L.push("", `Not imported (a section that names only another business): ${refSec.map((r) => `"${r.section}" in ${path.basename(r.file)}`).join("; ")}.`);
  if (S.bing?.status === "ok" && Array.isArray(S.bing.droppedOffTopic)) L.push("", `Bing related keywords dropped as off-topic: ${S.bing.droppedOffTopic.length} (see research/bing.json droppedOffTopic)`);
  if (S.related?.rows?.length) {
    const bySeed = new Map(); for (const r of S.related.rows) bySeed.set(r.seed, [...(bySeed.get(r.seed) || []), r.related]);
    L.push("", `**Related searches (${S.related.rows.length} from ${S.related.files} capture files, ${(S.related.rejected || []).length} rejected):** read from the results page after the phrase was typed; a separate list from autocomplete.`, ...[...bySeed].slice(0, 15).map(([seed, rel]) => `- ${seed}: ${rel.slice(0, 8).join("; ")}`));
  }
  L.push("", "Priority is computed (demand x intent weight x ease), not measured: transactional and local searches weigh 3, commercial 2, informational 1; ease is 3 when we already rank in the top 20, 2 when a page exists, 1 when it must be built. Use it to order work, not to forecast traffic.", "");
  L.push("## 2. What the results pages look like", "");
  if (kept.length) L.push(`${kept.length} results page(s) were read from outside your area. They are used for search topics, page types, rivals, wording and questions only; they say nothing about where you stand or about the map.`, "");
  if (webRows.length) {
    const days = [...new Set(webRows.map((c) => String(c.capturedAt).slice(0, 10)))].sort(), sites = [...new Set(cl.filter((c) => why[c.id]?.web).flatMap((c) => why[c.id]?.topDomains || []))];
    L.push(`${webRows.length} search(es) with no results page held were read by web search, ${days.join(", ")}. It gives sites to study, in no order, and says nothing about where you stand${sites.length ? `: ${sites.slice(0, 15).join(", ")}` : ""}.`, "");
  }
  if (!caps.length && !kept.length && !webRows.length) L.push("BLOCKED: no captured results pages yet. The main session captures them in the owner's browser (list: research/capture-requests.json).", "");
  else {
    if (caps.some((c) => c.status !== "BLOCKED") || (!kept.length && !webRows.length)) {
      const g = caps.filter((c) => c.engine === "google");
      L.push(`${caps.length} captures (${g.length} Google, ${caps.length - g.length} Bing); ${caps.filter((c) => !c.location.localized).length} are NOT LOCALIZED (the page footer did not show the searched city, so they show what a searcher at the capture machine sees, not in the city). ${g.filter((c) => c.aiOverview.present).length} of ${g.length} Google captures show an AI Overview; ${g.filter((c) => c.features.includes("local_pack")).length} show a map pack. Portals that fill many results pages: ${S.clusters?.portals?.join(", ") || "none detected (needs 4+ captures)"}.`, "");
    }
    const shown = cl.filter((c) => !/^NOT CAPTURED/.test(c.serpFeatures.source) && !why[c.id]?.web);
    if (shown.length) L.push("| Search | Winning format | Top 3 (competitors) | Features |", "|---|---|---|---|");
    shown.slice(0, 25).forEach((c) => L.push(`| ${c.primaryQuery} | ${c.winningFormat} | ${(c.competitorsTop3.length ? c.competitorsTop3.map((x) => x.domain) : why[c.id]?.topDomains || []).join(", ") || "-"} | ${why[c.id]?.demand ? "not used" : f(c.serpFeatures) || "none"} |`));
    L.push("");
  }
  const dm = S.serp?.deviceMismatch;
  if (dm) L.push(`Captures taken on ${[].concat(dm.captured || []).join(", ")} while rankTracking.devices is ${[].concat(dm.wanted || []).join(", ")}: baseline only, no device claim${dm.count != null ? ` (${dm.count} captures)` : ""}.`, "");
  L.push("## 3. Competitors and authority", "");
  const sites = S.competitors?.sites || [];
  if (S.competitors?.approvedFile) L.push(`Audited: the owner-approved list (${S.competitors.audited.length} websites from ${S.competitors.approvedRows} rows).${S.competitors.withoutDomain?.length ? ` Kept for the report and the offsite plan, not audited (no website): ${S.competitors.withoutDomain.map((x) => x.handle || x.name).join(", ")}.` : ""}${S.competitors.suggested?.length ? ` Suggested from the captured results pages, NOT audited (not on the approved list): ${S.competitors.suggested.join(", ")}.` : ""}`, "");
  if (!sites.length) L.push("BLOCKED: no competitor audit yet.", "");
  else {
    L.push("| Site | Platform | Schema | FAQ items | City pages | Sitemap URLs | AI search bots blocked |", "|---|---|---|---|---|---|---|");
    for (const s of sites) L.push(s.facts ? `| ${s.domain} | ${s.page?.platform || "-"} | ${f(s.facts.schemaTypes)} | ${f(s.facts.faqQuestions)} | ${f(s.facts.cityPages)} | ${f(s.facts.sitemapPages)} | ${f(s.facts.aiSearchBotsBlocked) || "none"} |` : `| ${s.domain} | NOT READ: ${s.error || "?"} | | | | | |`);
    const au = S.competitors?.authority;
    L.push("", au?.domains ? `Authority (Common Crawl web graph ${au.release}, domain level, compare sites with each other, not as absolutes): ${au.domains.map((d) => `${d.domain} ${d.inGraph === false ? "not in graph" : `${f(d.linkingDomains)} linking domains, strength rank ${f(d.strengthRank)}`}`).join("; ")}. Link gap (sites linking to 2+ competitors but not us): ${au.linkGap?.slice(0, 15).map((g) => g.domain).join(", ") || "none"}.` : `Authority: ${au?.status || "not run"}${au?.why ? ` (${au.why})` : ""}.`, "");
  }
  L.push("## 4. Adjacent demand: questions and entities", "");
  const qn = [...new Set(cl.flatMap((c) => c.questions))];
  L.push(qn.length ? `${qn.length} real questions found (People Also Ask in captures, forum threads): ${qn.slice(0, 12).join(" | ")}${qn.length > 12 ? " ..." : ""}` : "No question data yet (needs captures with People Also Ask, or forum access).", "");
  const ent = S.wiki?.entities || [];
  if (ent.length) L.push(`Entities with Wikipedia pageviews: ${ent.map((e) => `${e.title} ${e.article ? f(e.monthlyViews) + " views/month" : "no article"}`).join("; ")}.`, "");
  L.push("## 5. AI answers", "");
  if (!aiRows.length) L.push("BLOCKED: no AI answer data yet (the owner's captures, asked with ai-prompt, ai-lock, ai-ask, ai-count and ai-import).", "");
  else {
    L.push("| Question | Engine | Runs | We are cited in | Others cited (most often) |", "|---|---|---|---|---|");
    aiRows.slice(0, 30).forEach((r) => L.push(`| ${r.question} | ${r.engine} | ${r.runs}${r.lowRuns ? " (few)" : ""} | ${Math.round(r.citedShare.value * 100)}% of runs | ${r.citedSources.slice(0, 5).join(", ") || "-"} |`));
    L.push("", `Cited instead of us, across all rows: ${(S.ai.citedInstead || []).slice(0, 10).map((x) => `${x.domain} (${x.answers})`).join(", ") || "-"}. Answers change run to run, so read the share of runs, not one answer.`, "");
  }
  L.push("## 6. Linkable asset ideas (each with the evidence behind it)", "");
  const ideas = S.assets?.ideas || [];
  if (!ideas.length) L.push("None yet: an idea needs evidence (2+ winning pages offering a tool, 3+ real questions about prices, 2+ about living there, a competitor publishing situation pages, or a link gap of 3+ sites).", "");
  else for (const i of ideas) L.push(`- **${i.title}** (${i.type}, effort ${i.effort}). ${i.why}. Evidence: ${i.evidence.slice(0, 3).map((e) => `${e.ref}: ${e.detail}`).join(" | ")}${i.evidence.length > 3 ? ` (+${i.evidence.length - 3} more in research/assets.json)` : ""}`, "");
  L.push("## 7. Local citation sources (directories to be listed on)", "");
  const cit = S.citations?.sources || [];
  if (!cit.length) L.push("None found yet: needs captured results pages in several searches, or the link graph (authority.json).", "");
  else { L.push("| Site | Why | Searches it appears in | Competitors it links to | Is the business listed? |", "|---|---|---|---|---|"); cit.slice(0, 25).forEach((c) => L.push(`| ${c.domain} | ${c.why} | ${c.searches} | ${c.linkedCompetitors} | ${c.status === "listed" ? "yes: " + c.statusEvidence : "unknown: look it up by hand"} |`)); L.push(""); }
  const wn = S.winners?.clusters || [];
  if (wn.length) L.push(`Winner pages: ${wn.filter((c) => c.wordRange).length} of ${wn.length} top clusters have a word range from audited winners; ${S.winners.pagesFetched} page(s) were fetched this run; the rest came from competitor audits already cached (see research/winners.json for each cluster's basis).`, "");
  L.push("## 8. Still to do", "");
  if (req?.items?.length && req.reader) L.push(`- A person reads ${req.items.length} results pages in a normal browser, best first: the google lines of phrases.tsv (list in research/capture-requests.json).`);
  else if (req?.items?.length) L.push(`- Capture ${req.items.length} results pages, one search per cluster: the request lane and the work browser run side by side (node run-lanes.mjs, or --lanes), Google results: NOT MEASURED, waits RESULTS-READER (at most 20 Google requests a run); list in research/capture-requests.json.`);
  if (req?.autocompleteRequests?.length) L.push(`- Capture autocomplete for ${req.autocompleteRequests.length} seed x engine pairs (type the seed, do not press Enter, save the list); list in research/capture-requests.json.`);
  const nDropped = [S.existing, S.seeds, S.clusters].reduce((n, x) => n + (x?.droppedTemplates?.length || 0), 0);
  if (nDropped) L.push(`- ${nDropped} template rows (like "home value {city} ca") had no service-area city to fill, so they were dropped, not written (research/summary.json, droppedTemplates).`);
  if (unmeasured.length) L.push(`- ${unmeasured.length} searches have no demand number from any free source, so they are NOT in targets.json (list: research/unmeasured.json): ${unmeasured.slice(0, 8).map((u) => u.primaryQuery).join("; ")}${unmeasured.length > 8 ? " ..." : ""}. A Keyword Planner export, a Bing key or Search Console would give them a number.`);
  for (const s of blocked) L.push(`- ${s.step}: ${s.unblock}`);
  if (cl.length && cl.every((c) => c.volume?.reason === NO_VOLUME)) L.push("", "- No search has a volume (no free source gave one): all searches stay in the plan, ranked by the other signals, each marked no volume. A Keyword Planner export, a Bing key or Search Console would add the numbers.");
  L.push("", "Every number in targets.json carries its source, date and file. Numbers marked 'not measured' were not available from a free source; they are blank on purpose.");
  return L.join("\n") + "\n";
}

// ---------- the run ----------
export async function run(ctx, o = {}) {
  const b = needBusiness(ctx);
  const stale = staleIntake(ctx); if (stale) throw new Blocked(stale); // D6: nothing is fetched on research made from an older intake
  const steps = [], S = {};
  const step = async (name, fn, note) => {
    try { const r = await fn(); steps.push({ step: name, status: "ok", note: note ? note(r) : "" }); return r; }
    catch (e) {
      if (e instanceof Blocked) { steps.push({ step: name, status: "blocked", unblock: e.unblock }); return null; }
      if (e instanceof RuleMissing) { steps.push({ step: name, status: "blocked", unblock: e.message }); return null; }
      steps.push({ step: name, status: "failed", error: String(e.message || e).slice(0, 300) }); return null;
    }
  };
  const skip = (name, why) => steps.push({ step: name, status: "skipped", note: why });
  const age = o.maxAgeDays ?? 30;

  // 1 reuse what exists
  S.existing = await step("existing research", () => existing.run(ctx, { dirs: o.existingDirs || [], maxAgeDays: age, aliases: o.existingAliases || [] }), (r) => `${r.files.length} files, ${r.keywords.length} keyword rows, ${Object.keys(r.competitorAudits).length} competitor audits`);
  if (!S.existing) { const i = steps.findIndex((s) => s.step === "existing research"); if (steps[i].status === "blocked") steps[i] = { step: "existing research", status: "skipped", note: "nothing to reuse" }; }
  // 2 seeds
  if (o.services?.length || o.patterns?.length || o.queries?.length) S.seeds = await step("seeds", () => seeds.run(ctx, { services: o.services, patterns: o.patterns, raw: o.queries }), (r) => `${r.queries.length} seed queries`);
  else if (readStep(ctx, "seeds")?.status === "ok") { S.seeds = readStep(ctx, "seeds"); skip("seeds", `${S.seeds.queries.length} seed queries from research/seeds.json`); }
  else { S.seeds = await seeds.run(ctx, { sheetWait: false }); steps.push({ step: "seeds", status: "ok", note: `${S.seeds.queries.length} seed queries from the phrase sheet (phrases.tsv, sheet ok; the owner approves them)` }); } // PHRASES-FROM-PREP PB2C: no sheet or no "sheet ok" = BLOCKED (exit 3), nothing below runs
  if (!o.yes) { const g = seedsApproval(ctx); if (g.needed && !g.ok) throw new NeedsApproval(needsApprovalText(ctx, g)); } // G3: nothing below spends a call on unapproved seeds
  const seedList = (readStep(ctx, "seeds")?.queries || []).map((s) => s.query);
  // D3/D7: a local business never asks Bing for related keywords, and asks a volume for the bare services only (a city seed has no number there; the related list is US-wide)
  const fromSheet = readStep(ctx, "seeds")?.serviceListFrom === seeds.SHEET_LIST; // seeds made from the phrase sheet: Bing is asked the sheet's bing lines
  const bingSeeds = fromSheet ? seeds.sheetBingSeeds(ctx) : isLocalBusiness(b) ? (readStep(ctx, "seeds")?.queries || []).filter((s) => s.service && !s.location).map((s) => s.query) : seedList;
  // 3 demand sources
  if (noSite(ctx)) skip("Search Console", NO_SITE); // NOSITE-BING: the same guard the Bing own-site call reads
  else S.gsc = await step("Search Console", () => gsc.run(ctx, { property: o.gscProperty }), (r) => (r.rowCount === undefined ? "skipped: " + (r.reason || r.note || "no Search Console data") : `${r.rowCount} rows`));
  if (S.gsc && S.gsc.rowCount === undefined) { const last = steps.findLast((s) => s.step === "Search Console"); if (last) last.status = "skipped"; }
  const sold = new Map((worthOf(ctx.pewp) || []).map((r) => [normQuery(r.phrase), r.sells?.value === "yes" && !r.brand])), soldSeeds = bingSeeds.filter((q) => sold.get(normQuery(q)));
  S.bing = await step("Bing Webmaster", () => (o.bingRun || bing.run)(ctx, { seeds: bingSeeds.slice(0, 40), related: !isLocalBusiness(b) && o.related !== false, national: o.related !== false, nationalSeeds: soldSeeds.length ? soldSeeds : null, keepBrands: !!o.keepBrands, siteStats: true, maxCalls: o.bingMaxCalls ?? 60 }), (r) => `${r.keywords.length} keywords, ${r.calls} calls`);
  S.kwp = await step("Keyword Planner CSV", () => kwp.run(ctx, { files: o.kwpFiles || [] }), (r) => `${r.keywords.length} keywords`);
  if (o.wikiTitles?.length) S.wiki = await step("Wikipedia pageviews", () => wiki.run(ctx, { titles: o.wikiTitles }), (r) => `${r.entities.length} titles`); else skip("Wikipedia pageviews", "no --wiki-title given");
  if (o.forums || o.forumQueries?.length) S.forums = await step("forum questions", () => forums.run(ctx, { queries: o.forumQueries?.length ? o.forumQueries : seedList.slice(0, 6), subreddits: o.subreddits || [] }), (r) => `${r.questions.length} questions${r.stoppedBy ? ", stopped by " + r.stoppedBy : ""}`); else skip("forum questions", "not requested (--forums)");
  // 4 SERP captures
  const seenDir = new Set(), extraDirs = [...(o.captureDirs || []), ...(o.useExistingCaptures ? S.existing?.serpDirs || [] : [])].map((d) => path.resolve(d)).filter((d) => { const k = d.toLowerCase(); if (seenDir.has(k)) return false; seenDir.add(k); return true; }); // the same folder named twice is read once
  S.serp = await step("SERP captures", () => serp.run(ctx, { dirs: extraDirs.length ? [path.join(ctx.pewp, "captures", "serp"), ...extraDirs] : [], defaultDevice: o.device || null, maxAgeDays: age }), (r) => `${r.counts.captures} captures, ${r.counts.rejected} rejected, ${r.counts.stale} stale${r.counts.forDemand != null ? `, ${r.counts.forDemand} kept for demand only` : ""}`);
  // 4b autocomplete suggestions captured by the main session (never fetched by a script)
  if (fs.existsSync(path.join(ctx.pewp, "captures", "autocomplete"))) S.autocomplete = await step("autocomplete suggestions", () => autocomplete.run(ctx, { maxAgeDays: age }), (r) => autocomplete.runLine(r));
  else skip("autocomplete suggestions", "no captures yet; the seeds to type are in research/capture-requests.json (autocompleteRequests)");
  if (fs.existsSync(path.join(ctx.pewp, "captures", "related"))) S.related = await step("related searches", () => readRelated(ctx), (r) => `${r.rows.length} related searches from ${r.files} capture files, ${r.rejected.length} rejected`);
  // 5 clusters. The worth check judges first all that was found: what the business does not sell is in no group, so nothing after this reads it (winner pages, the assistants' questions, targets, the report)
  await judgeWorth(ctx, o);
  S.bing = peopleType(ctx, S.bing);
  S.clusters = await step("clusters", () => cluster.run(ctx, { engine: "google", shared: o.shared ?? 4, maxClusters: o.maxClusters ?? 80, notSold: refuser(worthOf(ctx.pewp)) }), (r) => `${r.clusters.length} clusters from ${r.universe} queries`);
  // 6 competitors
  if (o.rivalsLater) skip("competitor audit", "the competitors step reads the signed rivals after this one");
  else if (S.clusters) {
    const approvedFile = o.approvedCompetitors ?? approvedCompetitorsFile(ctx);
    let named = (b.competitors || []).length || (o.competitors || []).length;
    if (approvedFile) { try { named = approvedCompetitorRows(approvedFile).domains.length + (o.competitors || []).length; } catch { named = 1; } } // an unreadable file: let the step report it
    if (named || (o.competitorsFromSerp && S.serp)) S.competitors = await step("competitor audit", () => competitors.run(ctx, { domains: o.competitors || [], approvedFile, fromSerp: !!(o.competitorsFromSerp && S.serp), max: o.maxCompetitors ?? 12, authority: !!o.authority, authorityCache: o.authorityCache, authorityRelease: o.authorityRelease, maxAgeDays: age }), (r) => `${r.sites.length} sites; authority ${r.authority.status}`);
    else skip("competitor audit", "no named competitors; add --from-serp to audit the sites that win the captured results pages (they are listed in the plan first)");
  }
  // 6b winner pages: the pages that already rank (needs --from-serp to fetch; otherwise the competitor audits already cached)
  if (S.clusters && S.serp) S.winners = await step("winner pages", () => winners.run(ctx, { fromSerp: !!o.competitorsFromSerp, maxPages: o.winnerPages ?? 20, perCluster: o.winnersPerCluster ?? 3, topClusters: o.winnerClusters ?? 10 }), (r) => `${r.pagesFetched} page(s) fetched, ${r.clusters.filter((c) => c.wordRange).length} of ${r.clusters.length} clusters with a word range`);
  else skip("winner pages", "needs SERP captures and clusters");
  // 7 AI citations (questions: the biggest non-navigational clusters)
  if (S.clusters) {
    const qs = [...(o.aiQuestions || []), ...S.clusters.clusters.filter((c) => classifyIntent(c.head, { places: allPlaces(ctx, (n) => readStep(ctx, n)) }) !== "navigational").slice(0, o.aiQuestionCount ?? 8).map((c) => c.head)];
    S.ai = await step("AI citations", () => ai.run(ctx, { questions: qs, maxAgeDays: 7 }), (r) => `${r.rows.length} rows`);
  }
  // 7b what can be derived from everything above (no source needed): linkable-asset ideas and local citation sources
  if (S.clusters) {
    S.assets = await step("linkable-asset ideas", () => assets.run(ctx), (r) => `${r.ideas.length} ideas`);
    S.citations = await step("local citation sources", () => citations.run(ctx), (r) => `${r.sources.length} candidates`);
  }
  // 8 capture requests (what the main session still has to capture), then targets
  const req = captureRequests(ctx, S, o);
  writeRequests(ctx, req);
  S.serp = readStep(ctx, "serp"); S.clusters = readStep(ctx, "clusters"); S.competitors = readStep(ctx, "competitors"); S.ai = readStep(ctx, "ai-citations"); S.wiki = readStep(ctx, "wiki"); S.forums = readStep(ctx, "forums"); S.gsc = readStep(ctx, "gsc"); S.winners = readStep(ctx, "winners"); S.assets = readStep(ctx, "assets"); S.citations = readStep(ctx, "citations"); S.autocomplete = readStep(ctx, "autocomplete");
  if (S.clusters?.status !== "ok") { const m = "no query universe, so no clusters: give seeds (--service), connect Search Console / Bing, supply a Keyword Planner CSV, or import captures"; W(path.join(ctx.rdir, "summary.json"), { generatedAt: iso(), steps }); throw new Blocked(m); }
  const built = buildTargets(ctx, { clusters: S.clusters.clusters, captures: S.serp?.status === "ok" ? demandCaptures(S.serp, b) : [], portals: S.clusters.portals || [], wikiDoc: S.wiki, forumsDoc: S.forums, gscDoc: S.gsc?.status === "ok" ? S.gsc : null, pages: existingPages(ctx), winnersDoc: S.winners?.status === "ok" ? S.winners : null });
  // The contract (T-004) wants a real number in volume: a search no source has measured is listed, never given a made-up number.
  const nowhere = (c) => c.intent === "local" && !c.location;   // a search for a place, and the business names no town: never a target, whatever its number
  const noDemand = (c) => c.seed !== true && (nowhere(c) || c.volume.value == null || c.volume.value === 0); // a measured 0 is no demand: such a NON-SEED search is not a target either (a seed always is: D10)
  let clusters = built.filter((c) => !noDemand(c)), unmeasured = built.filter(noDemand);
  // PLAN-NO-VOLUME-FALLBACK: when no search has a volume (seeds, which are targets without one, do not count as a volume) the plan is still made: every search stays, ranked by the other signals (built is sorted by priority), each volume null with the reason
  const noVolumeFallback = built.length > 0 && built.every((c) => c.volume?.value == null); // a measured 0 is a volume (no demand), not a gap: it never rides the fallback
  if (noVolumeFallback) { clusters = built.filter((c) => !nowhere(c)).map((c) => (c.volume?.value == null ? { ...c, volume: { ...c.volume, reason: NO_VOLUME } } : c)); unmeasured = built.filter(nowhere); }
  clusters = foldProposed(clusters, new Set((readStep(ctx, "seeds")?.queries || []).filter((s) => s.source === "claude").map((s) => normQuery(s.query))));
  W(path.join(ctx.rdir, "unmeasured.json"), { generatedAt: iso(), why: "no free source gave a volume for these searches (Keyword Planner export, Bing key or Search Console would); they are not in targets.json", searches: unmeasured.map((c) => ({ primaryQuery: c.primaryQuery, queries: c.queries, intent: c.intent, location: c.location, volume: c.volume, ...(nowhere(c) ? { why: "a search for a place, and the business names no town" } : {}) })) });
  if (!clusters.length) { const m = `none of the ${built.length} searches has a sourced volume, so targets.json is not written (a volume is never invented): export Keyword Planner ideas as CSV (--kwp-file), set BING_WEBMASTER_KEY, or connect Search Console`; W(path.join(ctx.rdir, "summary.json"), { generatedAt: iso(), steps }); W(path.join(ctx.rdir, "report.md"), reportMd(ctx, S, { clusters: [] }, steps, req, {}, unmeasured)); throw new Blocked(m); }
  const targets = { version: 1, business: b.domain, market: b.market, createdAt: iso(), clusters: clusters.map(({ _why, ...c }) => c) };
  const tfile = path.join(ctx.pewp, "targets.json");
  W(tfile, targets);
  // what only the groups added is judged too; a "no" never stands in targets.json when this step ends (HEAD, 2026-12-23): it is listed with its reason in research/not-sold.json
  await judgeWorth(ctx, o);
  const no = refuser(worthOf(ctx.pewp)), late = clusters.filter((c) => no(c.primaryQuery)), notSold = [...(S.clusters.notSold || []), ...late.map((c) => ({ query: c.primaryQuery, sells: no(c.primaryQuery), volume: c.volume?.value ?? null }))];
  if (late.length) {
    clusters = clusters.filter((c) => !late.includes(c)); targets.clusters = targets.clusters.filter((c) => !no(c.primaryQuery));
    if (!clusters.length) { fs.rmSync(tfile, { force: true }); throw new Blocked("the worth check says the business sells none of the searches found, so targets.json is not written: read research/phrase-worth.json, and what the business sells in business.json"); }
    W(tfile, targets);
  }
  W(path.join(ctx.rdir, "not-sold.json"), { generatedAt: iso(), why: "the worth check says the business does not sell this, or that the searcher is no client: no group, no target and no page is made for it", searches: notSold });
  const why = Object.fromEntries(clusters.map((c) => [c.id, c._why]));
  const errs = checkTargets(targets);
  const vFile = path.join(HERE, "targets-validate.mjs");
  let validator = "targets-validate.mjs not present (own checks only)";
  if (fs.existsSync(vFile)) {
    const v = spawnSync(process.execPath, [vFile, tfile], { encoding: "utf8", timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
    const why = v.error ? (v.error.code === "ETIMEDOUT" ? "did not finish in 60 s (killed)" : `could not run (${v.error.code || v.error.message})`) : null; // a killed validator is a failure, never a pass
    validator = why ? `targets-validate.mjs ${why}` : `targets-validate.mjs exit ${v.status}`;
    if (why || v.status !== 0) errs.push(`targets-validate.mjs: ${why || `${v.stdout || ""}${v.stderr || ""}`.trim().slice(0, 400)}`);
  }
  W(path.join(ctx.rdir, "report.md"), reportMd(ctx, S, targets, steps, req, why, unmeasured));
  W(path.join(ctx.rdir, "summary.json"), { generatedAt: iso(), steps, clusterWhy: why, unmeasured: unmeasured.length, ...(noVolumeFallback ? { noVolumeFallback: true } : {}), sharedClusters: clusters.filter((c) => c.sharedWith?.length).map((c) => ({ primaryQuery: c.primaryQuery, sharedWith: c.sharedWith })), refusedSections: (S.existing?.refused || []).filter((r) => r.section), droppedTemplates: [...(S.existing?.droppedTemplates || []), ...(S.seeds?.droppedTemplates || []), ...(S.clusters?.droppedTemplates || [])], tierEstimateClusters: clusters.filter((c) => c.volume.rank).map((c) => c.primaryQuery), checks: { own: errs, validator } });
  if (errs.length) { console.error(`targets.json FAILED its checks:\n- ${errs.join("\n- ")}`); return { status: "invalid", errs, steps }; }
  markStage(ctx.loc, "research", { "targets.json": tfile, "report.md": path.join(ctx.rdir, "report.md") }, { partial: steps.some((s) => s.status === "blocked"), blocked: steps.filter((s) => s.status === "blocked").map((s) => s.step) });
  return { status: "ok", targets: tfile, report: path.join(ctx.rdir, "report.md"), clusters: targets.clusters.length, steps, validator, requests: req.items.length };
}

// The worth step judged before this list existed: what Bing, suggestions and the captures added is judged now, kept answers are not asked again (else the rule signs none of them). ask: a test hands in recorded answers
async function judgeWorth(ctx, { ask } = {}) {
  if (!fs.existsSync(path.join(ctx.rdir, "phrase-worth.json"))) return;
  try { await (await import("./phrase-worth.mjs")).judgeRun(ctx.pewp, { skillDir: path.join(HERE, ".."), ...(ask ? { ask } : {}) }); } catch (e) { console.log("  NOTE the new searches were not judged for worth: " + String(e.message).slice(0, 200)); }
}
// (search) -> null | why the worth check keeps it out: the business does not sell it, or the searcher is never a client. Its own name is never refused, and a search with no judgment is not refused here (the rule signs it only with one)
export const refuser = (rows) => { const judged = new Map((rows || []).map((r) => [normQuery(r.phrase), r])); return (q) => { const r = judged.get(normQuery(q)); if (!r || r.brand) return null; return String(r.sells?.value || "").startsWith("no") ? r.sells.value : r.near?.value === "not a client" ? "not a client" : null; }; };

// What people type most for what this business sells, held against the words of its own pages: "the search typed most is chimney sweeps near me; the word sweep is on none of your 6 pages" (HEAD, 2026-12-23
// 7:29 AM: for any business, in code, no model). Only searches the worth check says yes to; each row keeps its count, engine, area and days beside the search. A word counts as on the site in any form (sweep,
// sweeps, sweeping). A site whose raw pages hold hardly any text (a script writes them) gets no "missing" word: not read is not missing.
// One word in all its forms: sweep, sweeps, sweeping; clean, cleaner, cleaning; replace, replacement. A wrong join only hides a "missing" word, it never makes one.
const root = (w) => { const r = w.replace(/(?:ations?|ments?|ings?|ions?|ers?|ors?|als?|ed|es|s)$/, ""), x = r.length >= 4 ? r : w; return x.length > 4 ? x.replace(/e$/, "") : x; };
const forms = (s) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => root(stem(w)));
const SAYS_NOTHING = new Set(forms("near nearby me my local area best top good cheap affordable professional service company contractor cost price quote online find hire how what when where much many more not enough vs does do is are can you your a an the in of for to with and or i need get"));
const EDGE = new Set([...SAYS_NOTHING].filter((t) => t !== root("cost"))); // "cost" is what buyers call the price: a page that never says it is a finding
const typedOf = (s) => String(s || "").split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => [forms(w)[0], single(w)]);
const single = (w) => (/(?:s|x|z|ch|sh)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
export function peopleType(ctx, doc) {
  if (!Array.isArray(doc?.national)) return doc;
  const judged = new Map((worthOf(ctx.pewp) || []).map((r) => [normQuery(r.phrase), r])), all = existingPages(ctx);
  const read = all.map((p) => { const i = htmlInfo(["head.html", "body.html"].map((f) => { try { return fs.readFileSync(path.join(ctx.loc.snapshots, p.snapshot, "pages", p.slug, f), "utf8"); } catch { return ""; } }).join("\n")); const line = forms([i.text, i.description].join(" ")); return { path: p.path, words: new Set(line), seq: line, line: " " + line.join(" ") + " " }; }).filter((p) => p.words.size >= 25);
  const sure = read.length > 0 && read.length >= all.length * 0.6, rows = [], leftOut = [], gone = new Map();
  for (const n of doc.national) {
    const r = judged.get(normQuery(n.query)), why = !r ? "the worth check did not judge it" : r.brand ? "a name" : r.sells?.value !== "yes" ? "the worth check says " + r.sells?.value : r.near?.value === "not a client" ? "not a client" : null;
    if (why) { leftOut.push({ query: n.query, impressions: n.impressions, why }); continue; }
    const typed = typedOf(n.query), own = typed.filter(([t]) => !SAYS_NOTHING.has(t)), words = [...new Map([...own].reverse())].reverse();
    const missing = sure ? words.filter(([t]) => !read.some((p) => p.words.has(t))) : [], core = own.map(([t]) => t).join(" ");
    // the words of the search next to each other, as a page would say them ("appointment setting"); a search whose own words stand apart has none
    const phrase = own.length > 1 && own.length < 5 && (" " + typed.map(([t]) => t).join(" ") + " ").includes(" " + core + " ") ? own.map(([, w]) => w).join(" ") : null;
    rows.push({ ...n, words: words.map(([, w]) => w), pagesRead: read.length, pagesWithWords: sure && words.length ? read.filter((p) => words.every(([t]) => p.words.has(t))).length : null, phrase, pagesWithPhrase: sure && phrase ? read.filter((p) => p.line.includes(" " + core + " ")).length : null, missing: missing.map(([, w]) => w) });
    for (const [t, w] of missing) gone.set(t, { word: gone.get(t)?.word || w, list: [...(gone.get(t)?.list || []), n] });
  }
  const total = rows.reduce((s, x) => s + x.impressions, 0), missingWords = [...gone.values()].map(({ word, list }) => { const top = list[0], sum = list.reduce((s, x) => s + x.impressions, 0); return { word, query: top.query, impressions: top.impressions, searchesWithTheWord: list.length, impressionsWithTheWord: sum, shareOfImpressions: total ? Math.round((sum / total) * 100) / 100 : null, engine: top.engine, area: top.area, from: top.from, to: top.to, days: top.days, pagesRead: read.length }; }).sort((x, y) => y.impressionsWithTheWord - x.impressionsWithTheWord);
  // The words of what he sells that stand on none of his pages, from EVERY search the worth check says yes to, counted by Bing or not: the longest run of words two or more of those searches share
  // ("appointment setting", "pay per appointment"), with how many of them use it.
  const sold = [...judged.values()].filter((r) => !r.brand && r.sells?.value === "yes" && r.near?.value !== "not a client"), runs = new Map();
  for (const r of sure ? sold : []) { const w = typedOf(r.phrase); for (let i = 0; i < w.length; i++) for (let k = 1; k < 7 && i + k <= w.length; k++) {
    const part = w.slice(i, i + k), key = part.map(([t]) => t).join(" "), next = (x) => (x && !EDGE.has(x[0]) ? x[0] : ""); if (EDGE.has(part[0][0]) || EDGE.has(part.at(-1)[0])) continue;
    if (!runs.has(key)) runs.set(key, { key: " " + key + " ", bag: part.map(([t]) => t).sort().join(" "), k, words: part.map(([, x]) => x).join(" "), used: new Set(), before: new Set(), after: new Set() });
    const run = runs.get(key); run.used.add(r.phrase); run.before.add(next(w[i - 1])); run.after.add(next(w[i + k]));
  } }
  // the same words next to each other in another order are the same thing said ("appointments real estate", "real estate appointments")
  const turned = (x) => { const own = new Set(x.bag.split(" ")); return read.some((p) => p.seq.some((t, i) => own.has(t) && p.seq.slice(i, i + x.k).sort().join(" ") === x.bag)); };
  // a run that always has the same word beside it is a piece of a longer one ("appointment real" of "real estate")
  const whole = (x) => [x.before, x.after].every((s) => s.size > 1 || s.has(""));
  const absent = [...runs.values()].filter((x) => x.used.size > 1 && whole(x) && !read.some((p) => p.line.includes(x.key)) && !turned(x));
  const notOnPages = absent.filter((x) => !absent.some((y) => y !== x && y.key.includes(x.key) && y.used.size >= x.used.size)).map((x) => { const hit = rows.filter((n) => (" " + typedOf(n.query).map(([t]) => t).join(" ") + " ").includes(x.key));
    return { words: x.words, inSearches: x.used.size, ofSearches: sold.length, examples: [...x.used].slice(0, 3), impressions: hit.length ? hit.reduce((s, n) => s + n.impressions, 0) : null, ...(hit[0] ? { engine: hit[0].engine, area: hit[0].area, from: hit[0].from, to: hit[0].to, days: hit[0].days } : {}), pagesRead: read.length, pagesWithWords: 0 }; }).sort((x, y) => (y.impressions || 0) - (x.impressions || 0) || y.inSearches - x.inSearches).slice(0, 10);
  const next = { ...doc, national: rows, missingWords, notOnPages, nationalLeftOut: leftOut, nationalNote: "What people typed on this engine in the whole area in these days (its own estimate of how often a search came up), never a number for the town, and never a target." + (sure ? "" : " The pages' own words were not held against it: too few of them could be read.") };
  W(path.join(ctx.rdir, "bing.json"), next);
  return next;
}

// SKILL-PLAN-1: the searches the capture list asks for. Clusters made before the seeds now approved were approved (clusters.json generatedAt against approved/lock.json
// seeds.approvedAt; approve.mjs copies approved/seeds.json byte for byte, so the lock holds the approval's time) plan nothing: the approved seeds do. No approved/seeds.json:
// as before (the clusters, else research/seeds.json). An approval with no time in the lock (a hand copy) cannot date the clusters: they plan as before.
function captureUniverse(ctx) {
  const cl = readStep(ctx, "clusters"), heads = cl?.status === "ok" ? cl.clusters.map((c) => c.head) : null;
  const ap = J(path.join(ctx.pewp, "approved", "seeds.json")), at = J(path.join(ctx.pewp, "approved", "lock.json"))?.seeds?.approvedAt;
  if (!ap) return heads ? { universe: "clusters", queries: heads } : { universe: "seeds", queries: (readStep(ctx, "seeds")?.queries || []).map((s) => s.query) };
  if (heads && (!at || Date.parse(cl.generatedAt) > Date.parse(at))) return { universe: "clusters", queries: heads };
  return { universe: "approved seeds", queries: (Array.isArray(ap) ? ap : ap.queries || []).map(seedKey).filter(Boolean), ...(heads ? { clustersPassedOver: { generatedAt: cl.generatedAt, approvedAt: at, count: heads.length } } : {}) };
}

export function captureRequests(ctx, S, o) {
  const b = ctx.business, places = allPlaces(ctx, (n) => readStep(ctx, n)), age = o.maxAgeDays ?? 30;
  const devices = b.rankTracking?.devices?.length ? b.rankTracking.devices : ["mobile"];
  const caps = (readStep(ctx, "serp")?.captures || []);
  const { queries: universe, ...source } = captureUniverse(ctx), fromSeeds = source.universe === "approved seeds";   // source: { universe, clustersPassedOver? }, written below
  // PHRASE-WORTH: with judgments held the list follows the sheet's cut: the results pages are the hand list (the sheet's google lines, for a person; none of Bing's),
  // and no seed the client does not sell is typed. A phrase with no judgment counts as "maybe": last.
  const rows = worthOf(ctx.pewp), judged = rows && new Map(rows.map((r) => [normQuery(r.phrase), r])), dropped = {};
  const refused = refuser(rows);
  const cut = (list) => !judged ? list : list.filter((q) => { const why = refused(q); if (why) dropped[why] = (dropped[why] || 0) + 1; return !why; })
    .sort((a, b) => { const x = judged.get(normQuery(a)), y = judged.get(normQuery(b)); return x && y ? byWorth(x, y) : x ? -1 : y ? 1 : 0; });
  const sheet = rows && fs.existsSync(path.join(ctx.pewp, "phrases.tsv")) ? readSheet(ctx.pewp) : null, own = sheet && Array.isArray(b.notAsked) ? cut(sheet.filter((l) => l.engine === "claude" && l.kind === "query").map((l) => l.phrase)) : [];
  const hand = sheet && [...new Map([...sheet.filter((l) => l.engine === "google").map((l) => l.phrase), ...own].map((q) => [normQuery(q), q])).values()];
  const heads = fromSeeds ? universe : (readStep(ctx, "clusters")?.clusters || []).map((c) => c.head);   // what the AI questions and autocomplete seeds are drawn from
  // AUDIT-MINUTES decision 4: ONE results search per cluster (its primary query), not one per seed; the seeds' own asks are the autocomplete list below
  const clusterHeads = (readStep(ctx, "clusters")?.clusters || []).map((c) => c.head).filter(Boolean), resultQs = clusterHeads.length ? clusterHeads : universe;
  const items = [];
  for (const q of hand?.length ? hand : hand ? cut(resultQs) : resultQs) for (const engine of hand?.length ? ["google"] : ["google", "bing"]) for (const device of hand?.length ? devices.slice(0, 1) : devices) {
    const have = caps.find((c) => normQuery(c.query) === normQuery(q) && c.engine === engine && c.device === device && ageDays(c.capturedAt) <= age && c.status !== "BLOCKED");
    if (have) continue;
    items.push({ query: q, engine, device, location: placeInQuery(q, places)?.label || b.rankTracking?.locations?.[0] || null, language: b.market.language });
  }
  const cap = o.maxRequests ?? items.length;   // no hidden cut: an explicit --max-requests truncates, and "truncated" then says how many
  const ac = readStep(ctx, "autocomplete"), covered = new Set((ac?.rows || []).filter((r) => !r.stale && r.use !== "demand").map((r) => `${r.engine}|${r.seed}`));
  // PHRASES: at most 10 of the seeds Claude proposed (source "claude" in seeds.json) are typed into the autocomplete boxes; the rest are measured by Bing only
  const claudeSeeds = new Set((readStep(ctx, "seeds")?.queries || []).filter((s) => s.source === "claude").map((s) => normQuery(s.query))); let claudeTaken = 0;
  const askable = cut(fromSeeds ? heads : heads.slice(0, 20)).filter((q) => !claudeSeeds.has(normQuery(q)) || ++claudeTaken <= 10);
  const autocompleteRequests = askable.flatMap((q) => ["google", "bing"].filter((e) => !covered.has(`${e}|${normQuery(q)}`)).map((e) => ({ seed: q, engine: e, location: placeInQuery(q, places)?.label || b.rankTracking?.locations?.[0] || null, language: b.market.language, how: "type the seed slowly into the search box, do not press Enter, save the suggestion list", saveAs: `captures/autocomplete/<id>.${e}.json` })));
  return { generatedAt: iso(), ...source, autocompleteRequests, rules: "one page at a time, at least 45 s apart, stop at the first robot check, never sign in or accept terms, record date/browser/location/device in each file", saveAs: "<pewp>/captures/serp/<id>.<engine>.json and <pewp>/captures/ai/<id>.json (formats in stages/research.md)", paceSeconds: 45, count: items.length, items: items.slice(0, cap), truncated: Math.max(0, items.length - cap), ...(hand ? { reader: "the results pages are read by a person in a normal browser, best first", dropped } : { estimatedMinutes: Math.ceil((Math.min(items.length, cap) * 45) / 60) }) };   // owner M380: no AI question here; the assistants get the two locked texts (ai-oneshot)
}

// SKILL-ADOPT-1 R3: research/capture-requests.json is written only when what it asks for changes (its generatedAt apart), so the captures made from it stay adopted.
// Not for a file whose write time is the information (a capture, an approval, a stamp, evidence that must be newer than its step's start). -> true when written
export function writeRequests(ctx, req) {
  const file = path.join(ctx.rdir, "capture-requests.json"), { generatedAt, ...next } = req, { generatedAt: was, ...prev } = J(file, {}) || {};
  if (JSON.stringify(next) === JSON.stringify(prev)) return false;
  W(file, req);
  return true;
}

export const approvedCompetitorsFile = (ctx) => { const f = path.join(ctx.pewp, "approved", "competitors.json"); return fs.existsSync(f) ? f : null; };
export function plannedCompetitors(ctx, o) {
  if (o.rivalsLater) return [];   // --rivals-later (the run): the signed rivals are read by the competitors step, after this one; a list signed in between never makes the signed cost stale
  const approvedFile = o.approvedCompetitors ?? approvedCompetitorsFile(ctx);
  if (approvedFile) { try { return [...new Set([...approvedCompetitorRows(approvedFile).domains, ...(o.competitors || [])])]; } catch { return [...(o.competitors || [])]; } } // the approved list is audited whole (--max-competitors does not cut it)
  const named = [...(o.competitors || []), ...(ctx.business.competitors || [])];
  return [...new Set(o.competitorsFromSerp ? competitors.pickCompetitors(ctx, { max: o.maxCompetitors ?? 12, extra: named }) : named)].slice(0, o.maxCompetitors ?? 12);
}

// SKILL-RESEARCHCOST-1: what the plan costs, written down so the owner's approval of it is a record (approved/research-cost.json), not a flag on a command.
export const COST_IN_MONEY = "$0 (free sources only)";
export const costDocument = (plan) => ({ step: "research-cost", calls: Object.fromEntries(Object.entries(plan.calls).filter(([, n]) => n > 0)), total: plan.total, costInMoney: COST_IN_MONEY, competitors: { sites: plan.sites, sha256: sha256(JSON.stringify(plan.sites)) } });
// research/research-cost.json carries no time and is written only when what it says changes: an approval must not go stale because the plan was printed again. -> true when written
export function writeCost(ctx, plan) {
  const file = path.join(ctx.rdir, "research-cost.json"), doc = costDocument(plan);
  if (JSON.stringify(J(file)) === JSON.stringify(doc)) return false;
  W(file, doc);
  return true;
}
// A plan above the limit passes without --yes only on a signed record that this run's plan fits: no source above the record's number, the same cost in money, the same competitor list.
export function costGate(ctx, plan, limit) {
  const how = `node approve.mjs ${ctx.loc.target} research-cost --by "<name>"`, s = signedCopy(ctx.pewp, "research-cost");
  if (!s.signed) return { ok: false, reason: `the plan is ${plan.total} external calls, above ${limit}: the owner approves it (${how}; it records the plan's numbers and its competitor list), then run the step again` };
  if (!s.ok) return { ok: false, reason: `${s.reason}: restore the signed file, then the owner approves the plan with ${how}, then run the step again` };
  const now = costDocument(plan), rec = s.doc || {}, why = [];
  const over = Object.entries(now.calls).filter(([k, n]) => n > (rec.calls?.[k] ?? 0));
  if (over.length) why.push(`the plan is larger than the approved one: ${over.map(([k, n]) => `${k} ${n} against ${rec.calls?.[k] ?? 0} approved`).join(", ")}, total ${now.total} against ${rec.total} approved`);
  if (now.competitors.sha256 !== rec.competitors?.sha256) why.push(`the competitor list is not the approved plan's (now ${now.competitors.sites.length} sites, list ${now.competitors.sha256.slice(0, 8)}; approved ${rec.competitors?.sites?.length ?? 0} sites, list ${String(rec.competitors?.sha256).slice(0, 8)})`);
  if (now.costInMoney !== rec.costInMoney) why.push(`the cost in money is not the approved plan's (now ${now.costInMoney}; approved ${rec.costInMoney})`);
  if (why.length) return { ok: false, reason: `${why.join("; ")}: the owner approves the plan as it stands now with ${how}, then run the step again` };
  return { ok: true, line: `  cost: approved by ${s.entry.approvedBy} at ${s.entry.approvedAt} (${rec.total} external calls approved; this plan ${plan.total})` };
}

export function planText(ctx, o) {
  const b = ctx.business, sites = plannedCompetitors(ctx, o);
  const seedN = (o.services?.length || (Array.isArray(b.vocabulary) ? b.vocabulary.filter(Boolean).length : 0)) * Math.max(1, knownPlaces(b).length) * (o.patterns?.length || 2) + (o.queries?.length || 0) + (readStep(ctx, "seeds")?.queries?.length || 0);
  const calls = { "Search Console": 3, "Bing Webmaster": Math.min(o.bingMaxCalls ?? 60, seedN * (o.related === false ? 1 : 2) || 0) + 1, Wikipedia: o.wikiTitles?.length || 0, Reddit: o.forums || o.forumQueries?.length ? 12 : 0, "competitor sites (1 request/s each, ~14 requests)": sites.length * 14, "winner pages (robots + page each)": o.competitorsFromSerp ? (winners.plannedWinnerUrls(ctx, { perCluster: o.winnersPerCluster ?? 3, topClusters: o.winnerClusters ?? 10, maxPages: o.winnerPages ?? 20 })?.length ?? 0) * 2 : 0 };
  const total = Object.values(calls).reduce((s, n) => s + n, 0);
  const text = [`PLAN research ${ctx.loc.target}`, `  stages: existing research, seeds, Search Console, Bing, Keyword Planner CSV, Wikipedia, forums, SERP capture import, autocomplete import, clusters, competitor audit${o.authority ? " + authority (disk, 15-30 min)" : ""}, winner pages, AI citations, asset ideas, citation sources, targets + report`,
    ...(o.competitorsFromSerp ? [`  winner pages to audit (--from-serp, robots first, 1 request/s per site, hard page budget ${o.winnerPages ?? 20}): ${(winners.plannedWinnerUrls(ctx, { perCluster: o.winnersPerCluster ?? 3, topClusters: o.winnerClusters ?? 10, maxPages: o.winnerPages ?? 20 }) || []).join(", ") || "(listed once the captures are imported and clustered)"}`] : []),
    `  seeds: ${(() => { const g = seedsApproval(ctx); return g.needed ? `${g.count} in research/seeds.json, ${g.ok ? "owner-approved" : "NOT approved (the demand steps need approved/seeds.json or --yes)"}` : "none written yet"; })()}`,
    "  workers: 0 (scripts only; the main session captures results pages and AI answers in the owner's browser)", `  external calls, upper bound: ${Object.entries(calls).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ") || "none"} (total ${total}); model tokens: none for the scripts`, `  cost in money: ${COST_IN_MONEY}`, `  competitor sites to audit (robots.txt first, 1 request/s, stop at the first 403/429): ${sites.join(", ") || "none"}`].join("\n");
  return { text, total, calls, sites };
}

await runCli(import.meta.url, "node research.mjs <url | repo path> [--dry] [--yes] [options: see the top of the file]", ["dry", "yes", "forums", "authority", "gemini", "use-existing-captures", "from-serp", "no-related", "keep-brands", "lanes", "rivals-later"], async (a) => {
  if (a.has("gemini")) throw new Usage(ai.GEMINI_REFUSED);
  if (a.has("ai-questions")) throw new Usage("--ai-questions is refused: the AI questions are the two locked prompts (message 1 and the follow-up) built and locked by node ai-oneshot.mjs build and lock; research.mjs builds none of its own");
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  needBusiness(ctx);
  const o = {
    yes: a.has("yes"), related: !a.has("no-related"), keepBrands: a.has("keep-brands"), rivalsLater: a.has("rivals-later"), approvedCompetitors: a.get("approved-competitors") || undefined,
    services: a.all("service"), patterns: a.all("pattern"), queries: a.all("query"), gscProperty: a.get("gsc-property"), kwpFiles: a.all("kwp-file"), bingMaxCalls: a.num("bing-max-calls", 60), wikiTitles: a.all("wiki-title"),
    forums: a.has("forums"), forumQueries: a.all("forum-query"), subreddits: a.all("subreddit"), captureDirs: a.all("capture-dir"), device: a.get("device"), useExistingCaptures: a.has("use-existing-captures"),
    competitors: a.all("competitor"), competitorsFromSerp: a.has("from-serp"), winnerPages: a.num("winner-pages", 20), winnersPerCluster: a.num("winner-per-cluster", 3), winnerClusters: a.num("winner-clusters", 10), existingAliases: a.all("existing-alias"), maxCompetitors: a.num("max-competitors", 12), authority: a.has("authority"), authorityCache: a.get("authority-cache"), authorityRelease: a.get("authority-release"),
    aiQuestionCount: a.num("ai-questions", 8), aiQuestions: a.all("question"), existingDirs: a.all("existing-dir").map((d) => path.resolve(d)), maxAgeDays: a.num("max-age-days", 30), maxClusters: a.num("max-clusters", 80), shared: a.num("shared", 4), maxRequests: a.num("max-requests"),
  };
  // --lanes (opt-in, AUDIT-MINUTES): the capture lanes run side by side first (run-lanes.mjs: request, work browser, desktop queue); what they write is read by the steps below
  if (a.has("lanes") && !a.has("dry")) {
    const lr = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "run-lanes.mjs"), a._[0], "--cwd", a.get("cwd") || process.cwd()], { encoding: "utf8", timeout: 40 * 60000 });
    console.log(String(lr.stdout || "").trim().split("\n").slice(-1)[0] || "LANES: no output (exit " + lr.status + ")");
  }
  const plan = planText(ctx, o);
  console.log(plan.text);
  if (a.has("dry")) {
    // nothing is fetched, but the list of what the owner's browser still has to capture is computed from what is already on disk (captureRequests reads the stored steps), so it is
    // written here too, only when it changes (writeRequests); the plan's cost (research/research-cost.json, no time in it) is written the same way, for the owner to approve with
    // approve.mjs <target> research-cost; research/research-plan.json, written every run, is the research-plan step's evidence
    const S = Object.fromEntries([["serp", "serp"], ["clusters", "clusters"], ["competitors", "competitors"], ["ai", "ai-citations"], ["wiki", "wiki"], ["forums", "forums"], ["gsc", "gsc"], ["winners", "winners"], ["assets", "assets"], ["citations", "citations"], ["autocomplete", "autocomplete"]].map(([k, n]) => [k, readStep(ctx, n)]));
    const U = captureUniverse(ctx), p = U.clustersPassedOver;   // SKILL-PLAN-1 Q2: the printed plan says which list plans the captures
    console.log(`  capture list from: ${U.universe} (${U.queries.length})${p ? `; passed over: ${p.count} clusters made ${p.generatedAt}, before the seeds were approved at ${p.approvedAt}` : ""}`);
    const changed = writeRequests(ctx, captureRequests(ctx, S, o));
    const costWritten = writeCost(ctx, plan);   // SKILL-RESEARCHCOST-1: the plan's cost, for the owner to approve (approve.mjs research-cost)
    W(path.join(ctx.rdir, "research-plan.json"), { step: "research-plan", status: "ok", generatedAt: iso(), requestsRewritten: changed });   // the step's evidence
    return `DRY RUN: nothing fetched; research/capture-requests.json ${changed ? "written" : "unchanged (not rewritten)"} from what is already on disk; research/research-cost.json ${costWritten ? "written" : "unchanged"}.`;
  }
  if (plan.total > a.num("confirm-above", 150) && !a.has("yes")) {
    const g = costGate(ctx, plan, a.num("confirm-above", 150));
    if (!g.ok) { writeCost(ctx, plan); throw new Blocked(g.reason); }   // the refused plan's cost is written, so the command the message names approves exactly this plan
    console.log(g.line);
  }
  let r;
  try { r = await run(ctx, o); } catch (e) { if (e instanceof NeedsApproval) { console.log(e.text); process.exitCode = 3; return; } throw e; }
  for (const s of r.steps) console.log(`  ${s.status.toUpperCase().padEnd(8)} ${s.step}${s.note ? ": " + s.note : ""}${s.unblock ? "\n           BLOCKED: " + s.unblock : ""}${s.error ? "\n           ERROR: " + s.error : ""}`);
  if (r.status !== "ok") { process.exitCode = 1; return; } // exitCode, not process.exit(): see research-lib.mjs runCli
  console.log(`DONE ${r.clusters} clusters -> ${r.targets}\n     report ${r.report}\n     ${r.requests} results pages still to capture (research/capture-requests.json); ${r.validator}`);
  // a broken part never hides the targets that were written: PARTIAL is the last line, exit 0, and the manifest lets it settle (HEAD 2026-12-23 4:02 AM)
  const broken = r.steps.filter((s) => s.status === "failed");
  if (broken.length) console.log(`PARTIAL: ${broken.length} step(s) FAILED (${broken.map((s) => s.step).join(", ")}); targets written from what ran`);
});
