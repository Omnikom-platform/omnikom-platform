// Keyword clustering by SHARED TOP-10 RESULTS, exactly as shipgate 06-growth.md section 9.1 (rewritten 2026-10-22):
//   - two queries are linked when their top-10 organic URL sets share at least --shared (= growth.research.clusterOverlap, default 4) URLs;
//   - clusters are the connected components (union-find, lib-growth.mjs clusterByOverlap), queries taken in descending volume order, ties by code point;
//   - a query without SERP data joins the cluster of the captured query whose HEAD TERM equals its own (web-delivery section 12, lib-text.mjs headTerm),
//     else stays a cluster of one, marked serp:false;
//   - the primary query is the highest-volume member (ties: lower difficulty, then code point);
//   - ONE step after the above (added 2026-10-23, validator consistency): a query WITHOUT its own SERP capture that is left as a cluster of one and
//     collides with a member of ANOTHER cluster, by the very test the output checks use (research.mjs checkTargets: research-lib sameQuery, >= 80%
//     token overlap; targets-validate T-003: the same lib-text token set) and in the same place, joins that cluster with basis "token-overlap (no SERP
//     of its own)". Two such singletons merge into one cluster, whose primary is the higher-demand one (the primary rule above). Why: research
//     must never emit clusters its own validator rejects; on the Cedar Ridge target, autocomplete-only queries ("how much do life insurance agents make"
//     / "... a year") stayed separate clusters and checkTargets + T-003 failed on them. A query WITH its own SERP capture is NEVER merged by tokens
//     (the spec clusters those by shared results only): if two captured primaries collide, the validator still reports it, nothing is hidden.
// What changed from the first version (kept here so nobody restores it by accident): the "join the first cluster whose HEAD shares enough" rule
// (min(shared, 40% of the shorter list), a guard against chaining) is gone because the spec chains by design; the "never merge queries about
// different places / on different devices" rules and the 80%-token-overlap "variant" merge are gone (the spec has neither; a query without a
// capture now joins by head term instead); one capture is used per query (wanted engine first, then newest).
// Input is the parsed SERP captures (research-serp-import.mjs), never live Google. A result is identified by its URL; a legacy capture that holds
// only domains uses domain + title for portals (marked in the output).
// Usage: node research-cluster.mjs <target> [--engine google|bing] [--shared 4] [--max-clusters 80] [--cwd DIR]
// Output: research/clusters.json { clusters:[{id, head, queries:[{query, basis}], serp, ...}], portals:[domain] }. No captures => every cluster is a single query (serp:false):
// there is no captured query to join, so nothing is guessed.
import path from "node:path";
import { tierFromSuggestion } from "./research-autocomplete.mjs";
import { clusterByOverlap } from "./lib-growth.mjs";
import { headTerm, tokens as textTokens, typedTimes } from "./lib-text.mjs";
import { placesIn } from "./lib-growth.mjs";
import { GENERAL } from "./lib-industry.mjs";
import { hasPlaceholder, Blocked, context, needBusiness, runCli, readStep, writeStep, knownPlaces, allPlaces, placeInQuery, normQuery, sameQuery, sameService, labelNamedIn, isLocalBusiness, demandCaptures, otherDeal, US_STATE_CODES, normUrl, slug, factor, notMeasured, localeOf } from "./research-lib.mjs";

// A result is identified by its URL. A legacy capture holds only domains: a niche domain then stands for its one page (it rarely ranks two
// pages for a query), while a portal (a domain that fills many results pages) is told apart by domain + title.
const resultKey = (o, portals = []) => (o.url ? normUrl(o.url) : portals.includes(o.domain) ? `${o.domain}|${String(o.title || "").toLowerCase().slice(0, 40)}` : o.domain);
// Order: a measured number beats a tier estimate beats nothing; inside a kind, bigger first.
// A measured 0 is "the source saw no demand": it ranks below a tier estimate and above nothing (2026-10-27: 44 Bing zeros for unnatural seeds
// such as "best buy a home in benicia" filled the 80-cluster cap and pushed out autocomplete-confirmed local phrases).
export const volKey = (v) => (typeof v?.value === "number" ? (v.value > 0 ? [2, v.value] : [0.5, 0]) : v?.rank ? [1, v.rank] : [0, 0]);
const byVolume = (a, b) => { const x = volKey(a.volume), y = volKey(b.volume); return y[0] - x[0] || y[1] - x[1] || a.order - b.order; };

// domains that fill the SERPs of many different queries (aggregators/portals): used for the difficulty signal
export function portalDomains(captures, { minShare = 0.25, minQueries = 3 } = {}) {
  const byQuery = new Map();
  for (const c of captures) { const s = byQuery.get(c.query) || new Set(); c.organic.forEach((o) => s.add(o.domain)); byQuery.set(c.query, s); }
  const n = byQuery.size, count = new Map();
  for (const s of byQuery.values()) for (const d of s) count.set(d, (count.get(d) || 0) + 1);
  return n < 4 ? [] : [...count].filter(([, k]) => k >= minQueries && k / n >= minShare).map(([d]) => d).sort();
}

// The universe: one row per query with its best sourced volume/value and where it was seen.
export function buildUniverse(ctx) {
  const U = new Map(), b = needBusiness(ctx), local = isLocalBusiness(b), own = knownPlaces(b);
  const dropped = [];
  const up = (query, patch) => {
    const q = normQuery(query); if (!q) return;
    if (hasPlaceholder(q)) { dropped.push({ text: q, source: patch.source }); return; } // a template is never a search
    const row = U.get(q) || { query: q, sources: [], volumes: {}, value: null, order: U.size };
    row.sources.push(patch.source);
    if (patch.volume) row.volumes[patch.source] = patch.volume;
    if (patch.value && !row.value) row.value = patch.value;
    if (patch.location) row.location = patch.location;
    if (patch.seed) { row.seed = true; row.service = patch.service || null; }
    if (patch.demand) row.demand = true; // a suggestion read from outside the area
    if (patch.sharedWith) row.sharedWith = [...new Set([...(row.sharedWith || []), ...patch.sharedWith])];
    U.set(q, row);
  };
  for (const s of readStep(ctx, "seeds")?.queries || []) up(s.query, { source: "seed", location: s.location || null, seed: true, service: s.service || null });
  for (const k of readStep(ctx, "kwp")?.keywords || []) up(k.query, { source: "kwp", volume: k.volume, value: k.value });
  for (const k of readStep(ctx, "bing")?.keywords || []) up(k.query, { source: "bing", volume: k.volume });
  const gscDoc = readStep(ctx, "gsc"), gsc = new Map();
  for (const r of gscDoc?.rows || []) { const g = gsc.get(r.query) || { imp: 0, f: r.impressions }; g.imp += r.impressions.value; gsc.set(r.query, g); }
  for (const [q, g] of gsc) {
    const { device: _d, ...f } = g.f;
    up(q, { source: "gsc", volume: { ...f, value: g.imp, estimate: true, unit: "Search Console impressions of OUR site (a lower bound of demand, not a search count)", location: gscDoc.country ? String(gscDoc.country).toUpperCase() : "all countries in the export" } });
  }
  for (const k of readStep(ctx, "existing")?.keywords || []) up(k.query, { source: "existing", volume: k.volume, sharedWith: k.sharedWith });
  for (const r of readStep(ctx, "autocomplete")?.rows || []) up(r.suggestion, { source: "autocomplete", volume: tierFromSuggestion(r), demand: r.use === "demand" });
  for (const c of demandCaptures(readStep(ctx, "serp"), b)) up(c.query, { source: "serp" });
  for (const row of U.values()) {
    const order = ["kwp", "bing", "gsc", "autocomplete", "existing"];
    const src = order.find((s) => row.volumes[s]?.value != null && row.volumes[s].value !== 0) || order.find((s) => row.volumes[s]?.value != null); // a measured 0 yields to any signal of demand
    row.volume = src ? row.volumes[src] : notMeasured("no volume source has this query (Keyword Planner export, Bing key or Search Console would give one)");
    row.volumeSource = src || null;
  }
  // AMRIT-LIST D4: a local business takes a search that is NOT a seed only when it names one of its own cities with no other state after it; "homes for sale in fremont ohio", "homes for sale in italy" and a
  // search with no place never become targets. D2: a capture of the no-state search of a seed ("homes for sale in union city") serves the seed "... union city ca", so that twin is no row of its own.
  const stateless = (q) => q.replace(new RegExp(` (${[...Object.values(US_STATE_CODES), ...Object.keys(US_STATE_CODES)].join("|")})$`), "");
  const twins = new Set([...U.values()].filter((r) => r.seed && r.location).map((r) => stateless(r.query)));
  let rows = [...U.values()];
  if (local) rows = rows.filter((r) => r.seed || (placeInQuery(r.query, own) && !twins.has(r.query)));
  rows.twins = twins;
  rows.dropped = dropped;
  return rows;
}

const score = (v) => { const [k, n] = volKey(v); return k * 1e12 + n; }; // measured > tier estimate > nothing, then bigger first

// Validator consistency (see the header): "the same query" is decided by the output checks' own functions, never by a number kept here.
// research.mjs checkTargets uses research-lib sameQuery (the 80% threshold lives there); targets-validate T-003 compares the lib-text token set.
const tokKey = (q) => [...new Set(textTokens(q))].sort().join(" ");
// AMRIT-LIST D11: two searches that name the same place are compared on their service part (the place words taken out), so "homes for sale in union city ca" and "home value in union city ca" (0.80 with the place) are two.
export const collides = (a, b, label = null) => (label ? sameService(a, b, label) : sameQuery(a, b)) || (tokKey(a) !== "" && tokKey(a) === tokKey(b));
const cmpCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// raw: clusterByOverlap output (a serp:false cluster is always a single query without a capture). Only those singletons move; a captured query never does.
export function mergeTokenOverlap(raw, { rows, placeOf }) {
  const idx = new Map(raw.map((c, i) => [c, i]));
  const loose = raw.filter((c) => !c.serp && c.members.length === 1);
  const gone = new Set(), touched = new Set();
  let candidates = raw.filter((c) => !loose.includes(c)); // clusters that may receive a query; a singleton that found no home becomes one for the next
  for (const L of loose) {
    const q = L.primary, place = placeOf(q);
    const home = candidates.find((c) => c.members.some((m) => placeOf(m.query) === place && collides(q, m.query, place)));
    if (!home) { candidates = [...candidates, L].sort((a, b) => idx.get(a) - idx.get(b)); continue; }
    home.members.push({ ...L.members[0], via: "token-overlap" });
    gone.add(L); touched.add(home);
  }
  if (!gone.size) return raw;
  const vol = (m) => (typeof m.volume === "number" ? m.volume : -1), dif = (m) => (typeof m.difficulty === "number" ? m.difficulty : Infinity);
  for (const c of touched) {
    c.members.sort((a, b) => vol(b) - vol(a) || dif(a) - dif(b) || cmpCode(a.query, b.query)); // the primary rule of 9.1: highest demand, then lower difficulty, then code point
    c.primary = c.members[0].query;
    for (const m of c.members) m.via = m.query === c.primary ? "primary" : m.via === "primary" ? (m.serp ? "serp-overlap" : c.serp ? "head-term" : "token-overlap") : m.via; // a demoted primary keeps an honest basis
  }
  const volOf = new Map(rows.map((r) => [r.query, typeof r.volume === "number" ? r.volume : -1]));
  const out = raw.filter((c) => !gone.has(c));
  return out.sort((a, b) => volOf.get(b.primary) - volOf.get(a.primary) || cmpCode(a.primary, b.primary));
}
// For a trade with no file of its own (the others have their own rules): ownPages, the services the business sells, each a page of its own; typed, how often people typed a search by its words without the town (lib-text.mjs)
export function clusterQueries({ universe, captures, engine = "google", shared = 4, maxClusters = 80, places = [], locale = "en-US", ownPages = [], typed = () => null }) {
  const stateless = (q) => { const m = q.match(/^(.*) ([a-z]{2})$/); return m && Object.values(US_STATE_CODES).includes(m[2]) ? m[1] : q; };
  const capOf = new Map(), far = (c) => c.use === "demand"; // a page read in the town always goes before one read from outside, also a newer one
  for (const c of captures.filter((c) => c.status !== "BLOCKED").sort((a, b) => far(a) - far(b) || String(b.capturedAt).localeCompare(String(a.capturedAt)))) {
    const prefer = c.engine === engine;
    const key = `${normQuery(c.query)}|${c.device}`;
    const have = capOf.get(key);
    if (!have || (prefer && !have._prefer && !(far(c) && !far(have)))) capOf.set(key, { ...c, _prefer: prefer }); // newest first, wanted engine beats the other
  }
  const capOne = (q) => [...capOf.entries()].filter(([k]) => k.startsWith(q + "|")).map(([, v]) => v).sort((a, b) => far(a) - far(b) || Number(b._prefer) - Number(a._prefer))[0] || null;
  const capFor = (q, seed) => [capOne(q), seed ? capOne(stateless(q)) : null].filter(Boolean).sort((a, b) => far(a) - far(b))[0] || null; // D2: the capture of "x in city" counts for the seed "x in city st"
  // KEEP-GOOGLE-DATA: two towns' searches never merge on results read from outside (a domain's home page shows for every town); a bare home address is then told apart by its title
  const demandKey = (q, cap, o) => (cap.use !== "demand" ? null : `${placeInQuery(q, places)?.label || ""}|${/^https?:\/\/[^/]+\/?$/.test(o.url || "") ? `${o.domain}|${String(o.title || "").toLowerCase()}` : resultKey(o, portals)}`);
  const portals = portalDomains(captures.filter((c) => c.engine === engine || c.engine === "web")); // a web row is here only for a query with no held Google page
  const byQuery = new Map(universe.map((u) => [u.query, u]));
  const rows = universe.map((u) => { const cap = capFor(u.query, u.seed && u.location); return { query: u.query, seed: !!u.seed, service: u.service || null, location: u.location || null, volume: score(typed(u.query) ? { value: typed(u.query).times } : u.volume), difficulty: typeof u.difficulty?.value === "number" ? u.difficulty.value : null, top10: cap ? cap.organic.slice(0, 10).map((o) => demandKey(u.query, cap, o) ?? resultKey(o, portals)) : null, cap }; });
  const heads = new Map();
  // The head term (9.1: "joins the captured query whose head term equals its own") has place names removed, so taken alone it would pour "realtor in manteca ca" into the
  // cluster of "realtor in tracy ca" whenever Manteca has no capture, and a local site needs a page per city (06 TR-232 builds families out of clusters that differ only by place).
  // SKILL CHOICE, recorded in the build report: the join key is the head term PLUS the places the query names (gazetteer, the business's places and the "<city> ca" shape).
  const headKey = (q) => { if (!heads.has(q)) heads.set(q, `${headTerm(q, { locale }).words.slice().sort().join(" ")}|${[...new Set([...placesIn(q, { locale }), placeInQuery(q, places)?.label?.toLowerCase()].filter(Boolean))].sort().join(",")}`); return heads.get(q); };
  const placeOf = (q) => placeInQuery(q, places)?.label || null;
  const rowOf = new Map(rows.map((r) => [r.query, r]));
  // AMRIT-LIST D8/D5. A seed cluster is one service in one city (or one bare service): "best X in city" joins "X in city" from the seeds' OWN service and city fields, never by words. Seeds of different services or
  // cities merge only when two LOCALIZED captures share results (clusterByOverlap below sees only captured rows). The cap counts the non-seed clusters only: a seed is never cut.
  const seedRows = rows.filter((r) => r.seed && r.service), seedAll = new Set(rows.filter((r) => r.seed).map((r) => r.query)), seedKey = (r) => `${r.service}|${r.location || ""}`, keyed = new Map();
  for (const r of seedRows) { const k = seedKey(r); (keyed.get(k) || keyed.set(k, []).get(k)).push(r); }
  const grouped = [...keyed.values()].map((g) => g.slice().sort((a, b) => b.volume - a.volume || a.query.length - b.query.length || cmpCode(a.query, b.query)));
  const asRaw = (g) => ({ primary: g[0].query, serp: g.some((r) => r.top10), members: g.map((r, i) => ({ query: r.query, volume: r.volume, difficulty: r.difficulty, serp: !!r.top10, via: i === 0 ? "primary" : "seed-of-same-service-and-place" })) });
  const seedClusters = grouped.map(asRaw);
  // In a small town the same sites stand on every results page of a trade, so shared results say nothing on whether two services are one page (seen 2026-12-23: "chimney repair" went into the
  // group of "chimney inspection", and the plan had no page for repairs). The services come first: a search for no service of its own joins theirs, never the other way round.
  const sold = new Set(ownPages.map(normQuery)), soldIn = (c) => c.members.map((m) => normQuery(rowOf.get(m.query).service || "")).filter((s) => sold.has(s)), apart = (a, b) => new Set([...soldIn(a), ...soldIn(b)]).size > 1;
  seedClusters.sort((a, b) => Number(soldIn(b).length > 0) - Number(soldIn(a).length > 0));
  for (let i = 0; i < seedClusters.length; i++) for (let j = i + 1; j < seedClusters.length; j++) { // two LOCALIZED captures that share enough results join their clusters (the only way two services or cities merge)
    const tops = (c) => c.members.map((m) => rowOf.get(m.query).top10).filter(Boolean), A = tops(seedClusters[i]), B = tops(seedClusters[j]);
    if (!apart(seedClusters[i], seedClusters[j]) && A.some((a) => B.some((b) => b.filter((k) => a.includes(k)).length >= shared))) { seedClusters[i].members.push(...seedClusters[j].members.map((m) => ({ ...m, via: "serp-overlap" }))); seedClusters[i].serp = true; seedClusters.splice(j, 1); j--; }
  }
  const free = rows.filter((r) => !(r.seed && r.service)); // a seed with no service of its own (--query, --file, an industry pack) clusters the old way, but its cluster is never cut either
  const overlapped = mergeTokenOverlap(clusterByOverlap(free, { overlap: shared, headOf: headKey }), { rows: free, placeOf });
  // KEEP-GOOGLE-DATA: a group with no localized results page (none, or demand pages only) that is the same search as another group, in the same place, joins it: two
  // targets for one search fail the validator, and a seed gets its rivals and page type from the demand page of "x in town". A localized page keeps its own group.
  // Only for a client that holds something read from outside: with everything read in the town the groups stay as they were. Buying and selling never join (otherDeal).
  const soft = (c) => c.members.every((m) => { const cap = rowOf.get(m.query).cap; return !cap || cap.use === "demand"; });
  const homes = [...seedClusters, ...overlapped.filter((c) => !soft(c))], folded = new Set(), outside = captures.some(far) || universe.some((u) => u.demand);
  if (outside) for (const c of overlapped.filter(soft)) {
    const place = placeOf(c.primary), home = homes.find((h) => h.members.some((m) => placeOf(m.query) === place && collides(c.primary, m.query, place)) && !h.members.some((m) => c.members.some((x) => otherDeal(x.query, m.query))));
    if (!home) { homes.push(c); continue; }
    home.members.push(...c.members.map((m) => ({ ...m, via: "token-overlap" }))); home.serp = home.serp || c.serp; folded.add(c);
  }
  const merged = overlapped.filter((c) => !folded.has(c));
  const hasSeed = (c) => c.members.some((m) => seedAll.has(m.query)), raw = [...seedClusters, ...merged.filter(hasSeed), ...merged.filter((c) => !hasSeed(c)).slice(0, maxClusters)].sort((a, b) => rowOf.get(b.primary).volume - rowOf.get(a.primary).volume || cmpCode(a.primary, b.primary));
  const sharedWith = (q, members) => { // the most results q shares with another captured member
    const a = new Set(rowOf.get(q).top10 || []); let best = 0, of = 0;
    for (const m of members) if (m.query !== q && rowOf.get(m.query).top10) { const b = rowOf.get(m.query).top10; const n = b.filter((k) => a.has(k)).length; if (n > best) { best = n; of = Math.min(a.size, b.length); } }
    return `serp-overlap (${best} shared of ${of})`;
  };
  const used = new Set(), seedQueries = seedAll;
  return raw.map((c) => {
    const head = byQuery.get(c.primary), hr = rowOf.get(c.primary);
    const near = (q) => { const k = rowOf.get(q).cap; return !!k && !far(k); };
    const capMember = near(c.primary) ? c.primary : c.members.find((m) => near(m.query))?.query || (hr.cap ? c.primary : c.members.find((m) => m.serp)?.query); // the capture that stands for the cluster: the primary's, else the biggest captured member's
    const cap = capMember ? rowOf.get(capMember).cap : null;
    let id = `c-${slug(head.query)}`; for (let n = 2; used.has(id); n++) id = `c-${slug(head.query)}-${n}`; used.add(id);
    const identity = cap ? (cap.organic.some((o) => o.url) ? "url" : "domain (portals: domain+title); the capture holds no URLs") : null;
    const basis = (m) => (m.via === "primary" ? (hr.cap ? "head" : "no capture") : m.via === "serp-overlap" ? sharedWith(m.query, c.members) : m.via === "head-term" ? "head term (no SERP of its own)" : m.via === "token-overlap" ? (rowOf.get(m.query).cap ? "token-overlap (its own page was read from outside the area)" : "token-overlap (no SERP of its own)") : "no capture");
    return { id, sharedWith: [...new Set(c.members.flatMap((m) => byQuery.get(m.query)?.sharedWith || []))], head: head.query, place: rowOf.get(head.query).seed ? labelNamedIn(head.query, rowOf.get(head.query).location) : placeOf(head.query), fromSeed: c.members.some((m) => seedQueries.has(m.query)), serp: c.serp, captureOfHead: cap ? { id: cap.id, engine: cap.engine, capturedAt: cap.capturedAt, device: cap.device, location: cap.locationLabel, file: cap.file, ...(cap.use ? { use: cap.use } : {}), ...(capMember !== c.primary ? { fromMember: capMember } : {}) } : null, identity, queries: c.members.map((m) => ({ query: m.query, basis: basis(m) })), sources: head.sources, volume: head.volume, volumeSource: head.volumeSource, value: head.value };
  });
}

// notSold: (search) -> null | why the worth check keeps it out; such a search is in no group and is listed with its reason
export async function run(ctx, { engine = "google", shared = 4, maxClusters = 80, notSold = () => null } = {}) {
  const b = needBusiness(ctx);
  const all = buildUniverse(ctx), refused = all.map((u) => ({ query: u.query, sells: notSold(u.query), volume: u.volume?.value ?? null })).filter((x) => x.sells), universe = all.filter((u) => !notSold(u.query));
  if (all.length && !universe.length) throw new Blocked(`the worth check says the business sells none of the ${all.length} searches found, so no group is made: read research/phrase-worth.json, and what the business sells in business.json`);
  if (!universe.length) throw new Blocked("no queries at all: write research/seeds.json (research-seeds.mjs), or connect Search Console / Bing / a Keyword Planner export, or import captures");
  const serp = readStep(ctx, "serp");
  const captures = serp?.status === "ok" ? demandCaptures(serp, b) : [];
  const places = allPlaces(ctx, (n) => readStep(ctx, n));
  const clusters = clusterQueries({ universe, captures, engine, shared, maxClusters, places, locale: localeOf(ctx.market), ...((b.industry || GENERAL) === GENERAL ? { ownPages: (Array.isArray(b.services) ? b.services : []).map((s) => String(s?.name ?? s)), typed: typedTimes(readStep(ctx, "bing")?.national, knownPlaces(b).map((p) => p.city)) } : {}) });
  const portals = portalDomains(captures.filter((c) => c.engine === engine || c.engine === "web")); // a web row is here only for a query with no held Google page
  const cut = universe.length - clusters.reduce((n, c) => n + c.queries.length, 0);
  return writeStep(ctx, "clusters", { engine, shared, universe: universe.length, droppedTemplates: all.dropped || [], notSold: refused, withCapture: clusters.filter((c) => c.captureOfHead).length, droppedByCap: cut, portals, clusters });
}

await runCli(import.meta.url, "node research-cluster.mjs <target> [--engine google|bing] [--shared 4] [--max-clusters 80] [--cwd DIR]", [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await run(ctx, { engine: a.get("engine", "google"), shared: a.num("shared", 4), maxClusters: a.num("max-clusters", 80) });
  return `OK clusters: ${r.clusters.length} clusters from ${r.universe} queries (${r.withCapture} with a captured SERP${r.droppedByCap ? `, ${r.droppedByCap} queries over the cap` : ""}); portals: ${r.portals.join(", ") || "none detected"} -> ${path.join(ctx.rdir, "clusters.json")}`;
});
