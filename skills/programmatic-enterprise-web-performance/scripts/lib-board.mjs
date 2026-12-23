// lib-board.mjs: the coverage of one client's .pewp against the floors of client-board-contract.json (CLIENT-BOARD).
// Reads only. No network, no model. A floor lives in the contract file and nowhere else; this file only counts.
// States: OK, GAP, NOT COLLECTED (no usable file, or the file says blocked), NOT BUILT (row 14: no built site), CANNOT CHECK (row 14: demand below floor).
import fs from "node:fs";
import path from "node:path";
// the review summary as every report prints it. An older reputation.json counts listed:false rows with no proof the page was read as sites checked: here they are not readable
export const reviewSubjects = (d) => (d?.summary?.subjects || []).map((s) => {
  const k = (d.rows || []).filter((r) => r.subject === s.subject && r.listed === false && r.read !== true && r.status !== "blocked").length;
  if (!k) return s;
  const sitesChecked = Math.max(0, (s.sitesChecked || 0) - k);
  return { ...s, sitesChecked, notReadable: (s.notReadable || 0) + k, ...(sitesChecked ? {} : { totalReviews: null }) };
});

const cutText = (s) => { s = String(s); return s.length > 90 ? s.slice(0, 90).replace(/\s\S*$/, "") + "..." : s; };
// the ads row of the client: by role (the advertiser carries its real name); the old advertiser named "client" is still read
export const clientAdvertiser = (list) => (list ?? []).find((x) => x?.role === "client") ?? (list ?? []).find((x) => x?.advertiser === "client");
// the ads lines of the report (report-live.mjs lists them under Ads); exported so a test renders them from a fake ads.json summary
export function adsLines(d) {
  const s = (n) => (n === 1 ? "" : "s");
  const y = d.summary || {}, nk = y.advertisersNotKnown ?? 0, cl = clientAdvertiser(y.advertisers || []), libName = (l) => ({ "google-transparency": "Google's ad library", "meta-ad-library": "Meta's ad library" })[l] || l, half = y.clientRunning == null && !!cl && (cl.librariesRead || []).length > 0 && !cl.librariesNotKnown && (cl.librariesNotRead || []).length > 0;
  return [half ? `- ${y.advertisersRunning ?? 0} of ${y.advertisersChecked ?? 0} advertisers are running ads; the business itself: no ads found in ${cl.librariesRead.map(libName).join(" and ")}; ${cl.librariesNotRead.map(libName).join(" and ")}: not read; competitors running: ${y.competitorsRunning ?? 0}` : `- ${y.advertisersRunning ?? 0} of ${y.advertisersChecked ?? 0} advertisers are running ads; ${y.clientRunning == null ? "whether the business itself is running ads is not known" : `the business itself is ${y.clientRunning ? "" : "not "}running ads`}; competitors running: ${y.competitorsRunning ?? 0}`, ...(nk ? [`- Not known: ${nk} advertiser${s(nk)} whose ad library page could not be read or tied to the business (not counted above, and not "no ads")`] : [])];
}
export const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const lc = (s) => String(s ?? "").toLowerCase().trim();
const STOP = new Set(["for", "your", "the", "in", "a", "an", "of", "to", "and", "my", "near", "me"]);
const toks = (s) => lc(s).split(/[^a-z0-9]+/).filter(Boolean);
const stem = (w) => w.slice(0, 4);
// all of the service name's words appear in the text (first 4 letters, so sell and selling match)
export function tiesTo(service, text) {
  const have = new Set(toks(text).map(stem)), want = toks(service).filter((w) => !STOP.has(w));
  return want.length > 0 && want.every((w) => have.has(stem(w)));
}
export const slug = (s) => toks(s).join("-");

export function servicesOf(pewp) {
  for (const f of ["approved/business.json", "business.json", "business.draft.json"]) {
    const b = readJson(path.join(pewp, f));
    if (b && Array.isArray(b.vocabulary) && b.vocabulary.length) return { business: b, services: b.vocabulary.map(String) };
    if (b) return { business: b, services: [] };
  }
  return { business: {}, services: [] };
}

// The phrases a searcher typed, by source kind. A phrase is tied to a service by where it came from first (the seed it was asked for,
// the seed Bing related it to, the query of the results page); the word match is used only when the source gives no seed that names a service.
export function demandOf(pewp, services, tie = "origin") {
  const kinds = {}, blocked = [], files = [];
  const read = (f) => { const d = readJson(path.join(pewp, f)); if (d) files.push(f); if (d && d.status === "blocked") { blocked.push(f + ": " + cutText(d.blocked)); return null; } return d; };
  const add = (kind, phrase, origin, volume) => {
    const p = lc(phrase); if (!p) return;
    const m = (kinds[kind] ??= new Map());
    const e = m.get(p) ?? { services: new Set(), volume: null };
    let t = tie === "origin" && origin ? services.filter((s) => tiesTo(s, origin)) : [];
    if (!t.length) t = services.filter((s) => tiesTo(s, p));
    t.forEach((s) => e.services.add(s));
    if (volume != null) e.volume = Math.max(e.volume ?? 0, volume);
    m.set(p, e);
  };
  const ac = read("research/autocomplete.json");
  for (const r of ac?.rows ?? []) add("autocomplete", r.suggestion, r.seed);
  const bg = read("research/bing.json");
  for (const k of bg?.keywords ?? []) if (k.related === true) add("Bing related", k.query, k.relatedTo, k.volume?.value ?? null);
  const sp = read("research/serp.json");
  for (const c of sp?.captures ?? []) {
    for (const x of c.paa ?? []) add("results-page questions", typeof x === "string" ? x : x.question, c.query);
    for (const x of c.relatedSearches ?? []) add("related searches", typeof x === "string" ? x : x.query, c.query);
  }
  const gs = read("research/gsc.json");
  for (const r of gs?.rows ?? gs?.queries ?? []) add("Search Console", r.query ?? r.keys?.[0], null);
  const all = new Map();
  for (const m of Object.values(kinds)) for (const [p, e] of m) { const a = all.get(p) ?? { services: new Set(), volume: null }; e.services.forEach((s) => a.services.add(s)); if (e.volume != null) a.volume = Math.max(a.volume ?? 0, e.volume); all.set(p, a); }
  const per = Object.fromEntries(services.map((s) => [s, [...all].filter(([, e]) => e.services.has(s)).map(([p, e]) => ({ p, v: e.volume }))]));
  return { kinds, all, per, blocked, files };
}

const byTop = (a, b) => (b.v ?? -1) - (a.v ?? -1) || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0);
export const topPhrases = (list, n) => [...list].sort(byTop).slice(0, n).map((x) => x.p);

function pageHeadings(file) {
  const h = fs.readFileSync(file, "utf8"), strip = (s) => s.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  const out = []; for (const re of [/<title[^>]*>([\s\S]*?)<\/title>/i, /<h1[^>]*>([\s\S]*?)<\/h1>/i]) { const m = re.exec(h); if (m) out.push(strip(m[1])); }
  for (const m of h.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)) out.push(strip(m[1]));
  return out.map(lc);
}
export function pageFor(siteRoot, service) {
  const want = slug(service), first = toks(service).filter((w) => !STOP.has(w))[0];
  let dirs = []; try { dirs = fs.readdirSync(siteRoot).filter((d) => isDir(path.join(siteRoot, d)) && fs.existsSync(path.join(siteRoot, d, "index.html"))); } catch { /* none */ }
  const hit = dirs.find((d) => d === want) ?? (dirs.filter((d) => d === first || d.startsWith(first + "-")).length === 1 ? dirs.find((d) => d === first || d.startsWith(first + "-")) : null);
  return hit ? path.join(siteRoot, hit, "index.html") : null;
}

// no laptop path ever reaches the board: a drive path is cut to the part inside .pewp (or its last name)
export const hidePaths = (s) => String(s).replace(/[A-Za-z]:[\\/](?![\\/])[^,;"')\n]*/g, (m) => { const k = m.replace(/\\/g, "/"), i = k.indexOf(".pewp/"); return i >= 0 ? k.slice(i + 6) : k.split("/").pop(); });
const cut = (s) => { s = hidePaths(s); return s.length > 90 ? s.slice(0, 90).replace(/\s\S*$/, "") + "..." : s; };
const n0 = (x) => (Number.isFinite(x) ? x : 0);
const latest = (dir, pat) => { try { return fs.readdirSync(dir).filter((f) => pat.test(f)).sort().pop() ?? null; } catch { return null; } };

export function buildCoverage({ pewp, contract, siteRoot = null, client = null }) {
  const { business, services } = servicesOf(pewp);
  const T = (id) => contract.rows.find((r) => r.id === id).thresholds ?? {};
  const rows = [], put = (id, state, count, detail, extra = {}) => {
    const c = contract.rows.find((r) => r.id === id);
    const H = (x) => (typeof x === "string" ? hidePaths(x) : x);
    const rule = ruleOf(id, client), flags = {};
    let needs = c.floor;
    if (rule.national) {   // US national reading (board.json): the floor texts say so; results pages are services x 1 and never fewer than the contract's own count
      needs = NATIONAL_NEEDS[id](c);
      if (id === "serp" && extra.of) {
        extra = { ...extra, of: { ...extra.of, localized: Math.max(extra.of.localized, services.length) } };
        if (state === "OK" && count < services.length) { state = "GAP"; detail += "; US national needs " + services.length + " pages (services x 1)"; }
      }
      flags.reading = "national";
    }
    if (rule.readingRefused) flags.readingRefused = rule.readingRefused;
    if (rule.naRefused) { flags.naRefused = rule.naRefused; detail += " (" + rule.naRefused + ")"; }
    if (rule.na) { state = "NOT APPLICABLE"; detail = "NOT APPLICABLE: " + rule.na.why + " (" + rule.na.source + ")"; flags.na = rule.na; }
    else if (rule.unknown) { state = "UNKNOWN"; detail = "UNKNOWN: " + rule.unknown.why; flags.unknown = rule.unknown; }
    const sc = scoreRow(c, state, extra.have, extra.of, services, T(id));
    if (rule.na) sc.lowest = null;
    rows.push({ n: c.n, id, family: c.family, state, score: sc, got: { count: rule.na || rule.unknown ? null : count, example: H(extra.example ?? null), ...(extra.got ?? {}) }, needs, source: H(extra.source ?? c.files.join(", ")), detail: H(detail), short: H(rule.na || rule.unknown ? detail : extra.short ?? detail), note: H(extra.note ?? ""), fixedBy: c.fixedBy ?? [], ...flags });
  };
  const noRun = !fs.existsSync(pewp);   // a client with no run folder: every applying row says so
  const nc = (id, why, files) => put(id, "NOT COLLECTED", null, noRun ? "no run yet" : why, files ? { source: files } : {});
  const J = (f) => readJson(path.join(pewp, f));
  const blockedOf = (d) => (d && d.status === "blocked" ? cut(typeof d.blocked === "object" ? d.blocked?.reason ?? JSON.stringify(d.blocked) : d.blocked) : null);

  // 1 demand
  const dm = demandOf(pewp, services), th = T("demand");
  const kindNames = Object.keys(dm.kinds), distinct = dm.all.size;
  if (!distinct) nc("demand", "no phrase file holds a phrase" + (dm.blocked.length ? "; " + dm.blocked.join("; ") : ""));
  else {
    const short = services.filter((s) => dm.per[s].length < th.perService);
    const ok = distinct >= th.distinct && kindNames.length >= th.kinds && !short.length;
    const ex = [...dm.kinds[kindNames[0]].keys()].sort()[0];
    put("demand", ok ? "OK" : "GAP", distinct, distinct + " distinct phrases from " + kindNames.length + " source kinds (" + kindNames.map((k) => k + " " + dm.kinds[k].size).join(", ") + ")" +
      (short.length ? "; under " + th.perService + " phrases: " + short.map((s) => s + " " + dm.per[s].length).join(", ") : ""),
      { example: ex, note: dm.blocked.join("; "), short: short.length ? short.length + " of " + services.length + " services have under " + th.perService + " searcher phrases (" + short.map((s) => s + " " + dm.per[s].length).join(", ") + ")" : distinct + " phrases from " + kindNames.length + " source kinds", got: { kinds: kindNames.length, perService: Object.fromEntries(services.map((s) => [s, dm.per[s].length])) }, have: { distinct, kinds: kindNames.length, perService: services.map((s) => dm.per[s].length) } });
  }
  const demandRow = rows[rows.length - 1];

  // 2 trends
  { const d = J("research/trends.json"), b = blockedOf(d);
    if (!d || b) nc("trends", b ?? "no file");
    else { const rs = d.rows ?? [], th2 = T("trends"), rel = (r) => (r.related ?? r.rising ?? []).length;
      const have = services.filter((s) => rs.some((r) => tiesTo(s, r.service) || lc(r.service) === lc(s)));
      const weak = services.filter((s) => !have.includes(s) || rs.filter((r) => tiesTo(s, r.service)).every((r) => rel(r) < th2.perService));
      const relTotal = rs.reduce((a, r) => a + rel(r), 0);
      put("trends", weak.length ? "GAP" : "OK", rs.length, rs.length + " row" + (rs.length === 1 ? "" : "s") + ": " + have.length + " of " + services.length + " services have a region row; " + relTotal + " related queries" + (rs.some((r) => "related" in r || "rising" in r) ? "" : " (the file has no field for them)"),
        { short: have.length + " of " + services.length + " services have a region row, " + relTotal + " related queries", example: rs[0] ? rs[0].service + ", state rank " + rs[0].stateRank + ", metro rank " + rs[0].metroRank : null,
          have: { regionRow: services.map((s) => (have.includes(s) ? 1 : 0)), related: services.map((s) => Math.max(0, ...rs.filter((r) => tiesTo(s, r.service) || lc(r.service) === lc(s)).map(rel))) } }); } }

  // 3 serp
  { const d = J("research/serp.json"), b = blockedOf(d);
    if (!d || b) nc("serp", b ?? "no file");
    else { const k = d.counts ?? {}, caps = n0(k.captures ?? (d.captures ?? []).length);
      // a US national reading: a localized-false capture is a national page when its scope is national, it asked for the United States and it is not BLOCKED
      const isNat = (c) => c.location?.scope === "national" && c.location?.requested === "United States" && String(c.status ?? "").toUpperCase() !== "BLOCKED";
      const nl = ruleOf("serp", client).national && Array.isArray(d.captures) ? d.captures.filter((c) => c.location?.localized === false && !isNat(c)).length : n0(k.notLocalized ?? (d.captures ?? []).filter((c) => c.location?.localized === false).length);
      put("serp", nl ? "GAP" : "OK", caps, caps + " pages, " + nl + " not localized" + (k.blocked ? ", " + k.blocked + " blocked" : ""), { example: d.captures?.[0]?.query ?? null, have: { localized: caps - nl }, of: { localized: caps } }); } }

  // 4 bing
  { const d = J("research/bing.json"), x = J("research/index.json"), b = blockedOf(d);
    if ((!d || b) && !x) nc("bing", b ?? "no file");
    else { const kw = (d?.keywords ?? []).filter((k) => k.volume?.value != null), skipped = (d?.skippedSeeds ?? []).length;
      const site = (x?.rows ?? []).find((r) => r.engine === "bing")?.resultCount ?? null;
      put("bing", !kw.length || skipped || site == null ? "GAP" : "OK", kw.length, kw.length + " keywords with a volume; " + skipped + " seeds skipped by the call budget; site: count " + (site ?? "not read"),
        { example: kw[0] ? kw[0].query + ", " + kw[0].volume.value : null, have: { volume: kw.length, siteCount: site == null ? 0 : 1 }, of: { volume: kw.length + skipped } }); } }

  // 5 maps
  { const base = path.join(pewp, "local"), dir = latest(base, /^\d{4}-\d{2}-\d{2}$/), g = dir ? readJson(path.join(base, dir, "grid.json")) : null, p = dir ? readJson(path.join(base, dir, "pack.json")) : null;
    if (!g || g.status === "blocked") nc("maps", g ? blockedOf(g) ?? "blocked" : "no local folder");
    else { const planned = n0(g.plan?.captures), used = n0(g.summary?.localized ?? g.summary?.used), cities = new Set((g.points ?? []).map((q) => q.city)), area = (business.locations ?? []).flatMap((l) => l.serviceArea ?? []);
      const packOk = p?.status === "ok", ok = used >= planned && packOk && (!area.length || cities.size >= area.length);
      put("maps", ok ? "OK" : "GAP", used, used + " of " + planned + " grid captures localized; " + cities.size + (area.length ? " of " + area.length : "") + " cities; local pack " + (packOk ? "read" : "not read" + (blockedOf(p) ? " (" + blockedOf(p) + ")" : "")), { example: [...cities][0] ?? null, source: "local/" + dir + "/grid.json, pack.json", have: { localized: used, cities: cities.size, pack: packOk ? 1 : 0 }, of: { localized: planned, cities: area.length || cities.size } }); } }

  // 6 competitors
  { const d = J("approved/competitors.json") ?? J("research/competitors.json"), b = blockedOf(d);
    if (!d || b) nc("competitors", b ?? "no file");
    else { const rs = (d.rows ?? []).filter((r) => r.domain || r.evidenceUrl || r.profile), n = rs.length || n0(d.approvedRows);
      put("competitors", n >= T("competitors").atLeast ? "OK" : "GAP", n, n + " named competitors with a site or a profile", { example: rs[0]?.name ?? null, have: { named: n } }); } }

  // 7 reviews
  { const d = J("research/reputation.json"), b = blockedOf(d);
    if (!d || b) nc("reviews", b ?? "no file");
    else { const subs = reviewSubjects(d), listedOn = (s) => new Set((d.rows ?? []).filter((r) => r.subject === s && r.listed).map((r) => lc(r.site))), client = subs.find((s) => s.subject === "client");
      // the floor is per site: Google and at least 1 other site, for the client and the top competitors
      const full = subs.filter((s) => { const on = listedOn(s.subject); return on.has("google") && on.size >= 2; }), clientOk = client && full.includes(client), clientSites = [...listedOn("client")];
      put("reviews", clientOk && full.length >= T("reviews").subjects ? "OK" : "GAP", full.length, full.length + " of " + subs.length + " subjects are rated on Google and at least 1 other site; client is on " + (clientSites.length ? clientSites.join(", ") : client?.notReadable && !client.sitesChecked ? "not known (no review site readable)" : "no site"), { example: full[0] ? full[0].subject + ", " + full[0].totalReviews + " reviews" : null, have: { subjects: full.length, client: clientOk ? 1 : 0 } }); } }

  // 8 ai
  { const o = J("research/ai-oneshot.json"), a = J("research/ai-answers.json"), texts = fs.existsSync(path.join(pewp, "research/ai-oneshot-1.txt")) || fs.existsSync(path.join(pewp, "research/ai-oneshot-prompt.json"));
    if (!o && !a && !texts) nc("ai", "no file");
    else { const eng = [...(o?.engines ?? []).filter((e) => e.status === "read").map((e) => ({ engine: e.engine, counted: e.counted })), ...(a?.summary?.engines ?? []).filter((e) => e.status === "ok" && !(o?.engines ?? []).some((x) => x.engine === e.engine && x.status === "read")).map((e) => ({ engine: e.engine, counted: e.questions }))], names = eng.map((e) => e.engine), counted = eng.reduce((s, e) => s + n0(e.counted), 0);
      const both = ["chatgpt", "gemini"].every((n) => names.includes(n));
      put("ai", both && counted ? "OK" : "GAP", counted, counted ? counted + " answers read on " + names.join(", ") : "texts built and locked, 0 replies counted", { example: names.length ? names[0] : null, have: { engines: ["chatgpt", "gemini"].filter((n) => names.includes(n)).length, answers: counted ? 1 : 0 } }); } }

  // 9 ads
  { const d = J("research/ads.json"), b = blockedOf(d);
    if (!d || b) nc("ads", b ?? "no file");
    else { const ad = d.summary?.advertisers ?? [], libs = (x) => new Set((d.rows ?? []).filter((r) => r.advertiser === x).map((r) => lc(r.library)));
      // the floor is per library: Google Ads Transparency AND Meta Ad Library, for the client and the top competitors
      const both = (x) => libs(x).has("google-transparency") && libs(x).has("meta-ad-library"), full = ad.filter((a) => both(a.advertiser)), cn = clientAdvertiser(ad)?.advertiser, clientOk = cn != null && both(cn), others = full.filter((a) => a.advertiser !== cn).length;
      put("ads", clientOk && others >= T("ads").others ? "OK" : "GAP", full.length, full.length + " of " + ad.length + " advertisers read in both libraries (Google Ads Transparency and Meta Ad Library); client " + (clientOk ? "read in both" : "in " + ([...libs(cn ?? "client")].join(", ") || "none")), { example: full.find((a) => a.running)?.advertiser ?? null, have: { others, client: clientOk ? 1 : 0 } }); } }

  // 10 index
  { const d = J("research/index.json"), b = blockedOf(d);
    if (!d || b) nc("index", b ?? "no file");
    else { const rs = d.rows ?? [], eng = (e) => rs.find((r) => r.engine === e)?.resultCount ?? null, miss = (d.summary?.servicesMissing ?? []).length;
      put("index", n0(eng("google")) > 0 && n0(eng("bing")) > 0 && !miss ? "OK" : "GAP", rs.length, "Bing site: count " + (eng("bing") ?? "not read") + ", Google " + (n0(eng("google")) > 0 ? eng("google") : "not read or 0") + "; " + n0(d.summary?.servicesListed) + " of " + n0(d.summary?.servicesChecked) + " services have an indexed page", { example: rs[0]?.countText ?? null, have: { google: n0(eng("google")) > 0 ? 1 : 0, bing: n0(eng("bing")) > 0 ? 1 : 0, services: Math.max(0, n0(d.summary?.servicesChecked) - miss) }, of: { services: n0(d.summary?.servicesChecked) } }); } }

  // 11 social
  { const d = J("research/social.json"), b = blockedOf(d);
    if (!d || b) nc("social", b ?? "no file");
    else { const s = d.summary ?? {}, read = n0(s.profilesRead), blk = n0(s.blocked);
      put("social", read && !blk ? "OK" : "GAP", read, read + " profiles read, " + blk + " blocked", { example: d.rows?.[0]?.platform ?? null, have: { unblocked: read, read }, of: { unblocked: read + blk } }); } }

  // 12 speed
  { const pf = latest(path.join(pewp, "psi"), /^\d{4}-\d{2}-\d{2}\.json$/), cf = latest(path.join(pewp, "crux"), /\.json$/);
    const ps = pf ? readJson(path.join(pewp, "psi", pf)) : null, cx = cf ? readJson(path.join(pewp, "crux", cf)) : null;
    if (!ps && !cx) nc("speed", "no file");
    else { const pages = ps?.pages ?? [], strat = (s) => pages.some((p) => p.strategy === s && n0(p.medianOf) >= 3);
      put("speed", strat("mobile") && strat("desktop") && cx ? "OK" : "GAP", pages.length, pages.length + " PageSpeed pages (" + [...new Set(pages.map((p) => p.strategy))].join(", ") + "); CrUX " + (cx?.rows ?? []).length + " rows", { example: pages[0] ? pages[0].strategy + " score " + pages[0].performance : null, have: { mobile: strat("mobile") ? 1 : 0, desktop: strat("desktop") ? 1 : 0, crux: cx ? 1 : 0 } }); } }

  // 13 authority
  { const d = J("authority.json"), b = blockedOf(d);
    if (!d || b) nc("authority", b ?? "no file");
    else { const rs = d.results ?? [], inG = rs.filter((r) => r.inGraph !== false);
      put("authority", rs.length && inG.length === rs.length ? "OK" : "GAP", inG.length, inG.length + " of " + rs.length + " domains found in the link data", { example: d.linkGap?.[0]?.domain ?? null, have: { domains: inG.length }, of: { domains: rs.length } }); } }

  // 14 phrases on the site
  { const c = T("site-phrases");
    if (!siteRoot || !isDir(siteRoot)) put("site-phrases", "NOT BUILT", null, "no built site on this laptop for this client");
    else if (demandRow.state !== "OK") put("site-phrases", "CANNOT CHECK", null, "cannot check: demand below floor (row " + demandRow.n + ", " + demandRow.family + ")");
    else { const res = services.map((s) => { const f = pageFor(siteRoot, s); if (!f) return { s, none: true, hit: 0 }; const hs = pageHeadings(f), top = topPhrases(dm.per[s], c.top); return { s, hit: top.filter((p) => hs.some((h) => h.includes(p))).length }; });
      const bad = res.filter((r) => r.hit < c.atLeast);
      put("site-phrases", bad.length ? "GAP" : "OK", res.filter((r) => !r.none).length, res.map((r) => r.s + (r.none ? ": no page found" : ": " + r.hit + " of " + c.top)).join("; "), { got: { perService: res }, have: { phrases: res.map((r) => r.hit) } }); } }

  rows.sort((a, b) => a.n - b.n);
  const gaps = rows.filter((r) => !["OK", "NOT BUILT", "NOT APPLICABLE"].includes(r.state)).map((r) => r.family);
  return { rows, gaps, services, firstBreak: firstBreak(rows), score: scoreOf(rows) };
}

// The chain the owner saw break: demand, then trends, then results pages, then the phrases on the built site.
export const BREAK_CHAIN = ["demand", "trends", "serp", "site-phrases"];
export function firstBreak(rows) {
  for (const id of BREAK_CHAIN) { const r = rows.find((x) => x.id === id); if (r && !["OK", "NOT BUILT"].includes(r.state)) return "First break: " + r.family + ", " + r.short; }
  return "No break in the chain from demand to the phrases on the site";
}

// ---------------------------------------------------------------- the completion score (CLIENT-BOARD-2). The floors of the clauses are in client-board-contract.json (row.score); this only counts.
// A clause scores min(1, collected / floor); a clause marked per:"service" is the mean of that over the approved services. A family scores its lowest clause.
// NOT COLLECTED, NOT BUILT and CANNOT CHECK score 0 and keep their own name. The client's score is the mean of the families.
const clamp = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
function floorOf(def, th, of) {
  if (def.floor === "of") return of;
  if (typeof def.floor === "string" && def.floor.startsWith("thresholds.")) return th[def.floor.slice(11)];
  return def.floor;
}
export function scoreRow(c, state, have, of, services, th) {
  if (state !== "OK" && state !== "GAP") {
    const d0 = (c.score ?? [])[0], f0 = d0 ? floorOf(d0, th ?? {}, undefined) : null;
    return { value: 0, named: state, clauses: [], lowest: d0 ? lowestOf({ id: d0.id, label: d0.label, have: d0.per === "service" ? services.map(() => 0) : 0, floor: Number.isFinite(f0) ? f0 : null, per: d0.per ?? null, value: 0 }, services.length) : null };
  }
  const clauses = (c.score ?? []).map((def) => {
    const f = floorOf(def, th ?? {}, of?.[def.id]), h = have?.[def.id];
    const value = def.per === "service" ? (services.length ? (Array.isArray(h) ? services.reduce((a, _, i) => a + clamp(n0(h[i]) / f), 0) / services.length : 0) : 0) : clamp(n0(h) / f);
    return { id: def.id, label: def.label, have: Array.isArray(h) ? h : n0(h), floor: f, per: def.per ?? null, value };
  });
  const low = clauses.length ? clauses.reduce((a, x) => (x.value < a.value ? x : a)) : null;
  return { value: low ? low.value : 0, named: null, clauses, lowest: low ? lowestOf(low, services.length) : null };
}
// the clause that sets a family's score, with the words its bar carries: "1 of 6 services at floor" or "73 of 150"
function lowestOf(cl, nSvc) {
  const atFloor = cl.per === "service" && Array.isArray(cl.have) ? cl.have.filter((h) => n0(h) >= cl.floor).length : null;
  const text = cl.per === "service" ? atFloor + " of " + nSvc + " services at floor" : cl.have + " of " + (cl.floor == null ? "every one found or planned" : cl.floor);
  return { id: cl.id, label: cl.label, value: cl.value, have: cl.have, floor: cl.floor, per: cl.per, services: nSvc, atFloor, text };
}
// the label of a Gather button: what is short and by how much, from the contract's own clause label and floor. Null when the family is not short.
export function gatherOf(row) {
  const lo = row?.score?.lowest;
  if (!row || !["GAP", "NOT COLLECTED"].includes(row.state) || !lo) return null;
  if (lo.per === "service") return "Gather " + row.family + ": " + lo.label + ", " + (lo.services === 1 ? "1 service needs " : lo.services + " services need ") + (lo.floor ?? "every one found") + (lo.services === 1 ? "; " : " each; ") + lo.atFloor + " of " + lo.services + " at floor";
  return "Gather " + row.family + ": " + lo.label + ", needs " + (lo.floor ?? "every one found or planned") + "; has " + lo.have;
}
// An accepted NOT APPLICABLE row leaves the denominator and counts as neither met nor missing; UNKNOWN stays in and scores 0 (board.json, M392).
export function scoreOf(rows) {
  const app = rows.filter((r) => r.state !== "NOT APPLICABLE"), na = rows.length - app.length, n = app.length || 1;
  const value = app.reduce((a, r) => a + r.score.value, 0) / n, atFloor = app.filter((r) => r.score.value >= 1).length;
  return { value, pct: Math.round(value * 100), atFloor, of: app.length, na, text: Math.round(value * 100) + "% , " + atFloor + " of " + app.length + (na ? " that apply; " + na + " not applicable" : " at floor") };
}
// What board.json says about one row: NOT APPLICABLE (needs a why and a source: an M number or a facts.md row id that exists), UNKNOWN (needs a why),
// or the national reading (only on the rows that carry a city term). A bad entry is refused and the row scores as if it were not there.
const NATIONAL_NEEDS = {
  demand: (c) => c.floor + "; US national: every phrase is US-wide, no city in a phrase",
  trends: (c) => c.floor + "; US national region",
  serp: () => "a US national results page for every service (services x 1), 0 not localized",
  competitors: (c) => c.floor + "; US national competitors, not local ones",
};
function ruleOf(id, client) {
  const s = client?.rows?.[id];
  if (!s || typeof s !== "object") return {};
  const str = (x) => (typeof x === "string" ? x.trim() : ""), out = {};
  if (s.applies === false) {
    const why = str(s.why), source = str(s.source);
    if (why && (/^M\d+$/.test(source) || (client.factIds instanceof Set && client.factIds.has(source)))) out.na = { why, source };
    else out.naRefused = "NA refused: needs why and source";
  } else if (s.applies === "unknown") out.unknown = { why: str(s.why) || "not yet known" };
  if ("reading" in s) { if (s.reading === "national" && NATIONAL_NEEDS[id]) out.national = true; else out.readingRefused = "reading refused: no city term"; }
  return out;
}

// ---------------------------------------------------------------- steps run: how far the audit itself has run (CLIENT-BOARD-2, 2b)
// N = the steps in pipeline.json that a full run owes (not onDemand), read from the object given. n = the steps of the run log {pewp}/seo-run.json that are in that pipeline and ended RUN (an adopted step is RUN too).
// BLOCKED, FAILED, PARTIAL and SKIPPED do not count; a step id the pipeline no longer has does not count. No log = "no run yet" (nothing is built or written).
// With no seo-run.json the record of start.mjs is read: {pewp}/state.json stages, a stage with doneAt and no "skipped" is RUN.
export function ranStepsOf(pewp) {
  const d = readJson(path.join(pewp, "seo-run.json"));
  if (d && Array.isArray(d.steps)) return new Set(d.steps.filter((s) => s.state === "RUN").map((s) => s.id));
  const st = readJson(path.join(pewp, "state.json"))?.stages;
  return new Set(st && typeof st === "object" ? Object.entries(st).filter(([, v]) => v && v.doneAt && !v.skipped).map(([k]) => k) : []);
}
export function stepsRun(pewp, pipeline) {
  const owed = (pipeline?.steps ?? []).filter((s) => !s.onDemand), N = owed.length, ids = new Set(owed.map((s) => s.id)), d = readJson(path.join(pewp, "seo-run.json")), st = readJson(path.join(pewp, "state.json"))?.stages;
  if ((!d || !Array.isArray(d.steps)) && !(st && typeof st === "object")) return { n: null, N, partial: 0, text: "no run yet" };
  if (!d || !Array.isArray(d.steps)) { const n0r = [...ranStepsOf(pewp)].filter((id) => ids.has(id)).length; return { n: n0r, N, partial: 0, text: "steps run: " + n0r + " of " + N }; }
  const n = new Set(d.steps.filter((s) => s.state === "RUN" && ids.has(s.id)).map((s) => s.id)).size;
  const partial = new Set(d.steps.filter((s) => s.state === "PARTIAL" && ids.has(s.id)).map((s) => s.id)).size;
  return { n, N, partial, text: "steps run: " + n + " of " + N };
}

// ---------------------------------------------------------------- the detail of one family: every item collected (CLIENT-BOARD-2, M387)
// The rows it returns are the rows the count counts, nothing cut. Each item has {item, kind, read, services, ...}; read = the date of the file the item came from.
// A service scope keeps the items tied to that service; items no service owns (competitors, ads, index...) are kept. Files are relative names inside .pewp.
const dayOf = (pewp, rel) => { try { return fs.statSync(path.join(pewp, rel)).mtime.toISOString().slice(0, 10); } catch { return null; } };
export function detailOf({ pewp, contract, siteRoot = null, id, service = null, city = null, cov: given = null }) {
  const cov = given ?? buildCoverage({ pewp, contract, siteRoot }), row = cov.rows.find((x) => x.id === id), c = contract.rows.find((x) => x.id === id);
  const services = cov.services, J = (f) => readJson(path.join(pewp, f)), tied = (txt) => services.filter((s) => tiesTo(s, txt) || lc(s) === lc(txt));
  const cityList = cityListOf(pewp), items = [], used = new Set(), it = (file, o) => { const { extra, ...rest } = o; items.push({ read: dayOf(pewp, file), services: [], cities: rest.cities ?? cityHits(rest.item + " " + (extra ?? ""), cityList), ...rest }); used.add(file); };
  if (row && !["NOT COLLECTED", "NOT BUILT", "CANNOT CHECK", "NOT APPLICABLE", "UNKNOWN"].includes(row.state)) {
    if (id === "demand") {
      const dm = demandOf(pewp, services), F = { autocomplete: "research/autocomplete.json", "Bing related": "research/bing.json", "results-page questions": "research/serp.json", "related searches": "research/serp.json", "Search Console": "research/gsc.json" };
      for (const [p, e] of [...dm.all].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const ks = Object.keys(dm.kinds).filter((k) => dm.kinds[k].has(p));
        it(F[ks[0]], { item: p, kind: ks.join(", "), services: [...e.services], volume: e.volume });
      }
    } else if (id === "trends") for (const r of J("research/trends.json")?.rows ?? []) it("research/trends.json", { item: r.service, kind: "region row", services: tied(r.service), related: (r.related ?? r.rising ?? []).length });
    else if (id === "serp") for (const r of J("research/serp.json")?.captures ?? []) it("research/serp.json", { item: r.query, extra: r.locationLabel, kind: "results page", services: tied(r.query), localized: r.location?.localized !== false });
    else if (id === "bing") for (const k of (J("research/bing.json")?.keywords ?? []).filter((x) => x.volume?.value != null)) it("research/bing.json", { item: k.query, kind: k.related ? "related keyword" : "seed keyword", services: tied(k.relatedTo ?? k.query), volume: k.volume.value });
    else if (id === "maps") { const base = path.join(pewp, "local"), dir = latest(base, /^\d{4}-\d{2}-\d{2}$/), g = readJson(path.join(base, dir, "grid.json")); const f = "local/" + dir + "/grid.json"; for (const q of (g?.points ?? []).filter((x) => x.localized !== false).slice(0, row.got.count)) it(f, { item: String(q.city ?? q.label ?? "grid point"), kind: "localized grid capture", cities: q.city ? [String(q.city)] : [] }); }
    else if (id === "competitors") { const f = J("approved/competitors.json") ? "approved/competitors.json" : "research/competitors.json", d = J(f); const rs = (d?.rows ?? []).filter((r) => r.domain || r.evidenceUrl || r.profile); for (const r of rs) it(f, { item: r.name ?? r.domain, extra: r.note, kind: r.domain ? "site" : "profile" }); }
    else if (id === "reviews") { const d = J("research/reputation.json"), listed = (s) => new Set((d.rows ?? []).filter((r) => r.subject === s && r.listed).map((r) => lc(r.site))); for (const s of (d?.summary?.subjects ?? []).filter((s) => listed(s.subject).has("google") && listed(s.subject).size >= 2)) it("research/reputation.json", { item: s.subject, kind: [...listed(s.subject)].join(", "), reviews: s.totalReviews }); }
    else if (id === "ai") { const o = J("research/ai-oneshot.json"), a = J("research/ai-answers.json"); const engs = [...(o?.engines ?? []).filter((e) => e.status === "read").map((e) => ({ e: e.engine, n: n0(e.counted), f: "research/ai-oneshot.json" })), ...(a?.summary?.engines ?? []).filter((e) => e.status === "ok" && !(o?.engines ?? []).some((x) => x.engine === e.engine && x.status === "read")).map((e) => ({ e: e.engine, n: n0(e.questions), f: "research/ai-answers.json" }))]; for (const g of engs) for (let i = 1; i <= g.n; i++) it(g.f, { item: g.e + " answer " + i, kind: g.e }); }
    else if (id === "ads") { const d = J("research/ads.json"), libs = (x) => new Set((d.rows ?? []).filter((r) => r.advertiser === x).map((r) => lc(r.library))); for (const a of (d?.summary?.advertisers ?? []).filter((a) => libs(a.advertiser).has("google-transparency") && libs(a.advertiser).has("meta-ad-library"))) it("research/ads.json", { item: a.advertiser, kind: "both libraries" }); }
    else if (id === "index") for (const r of J("research/index.json")?.rows ?? []) it("research/index.json", { item: r.engine + " site: " + (r.countText ?? r.resultCount), kind: "site: count" });
    else if (id === "social") for (const r of (J("research/social.json")?.rows ?? []).filter((x) => x.status === "read").slice(0, row.got.count)) it("research/social.json", { item: r.platform, kind: "profile read" });
    else if (id === "speed") { const pf = latest(path.join(pewp, "psi"), /^\d{4}-\d{2}-\d{2}\.json$/); for (const p of readJson(path.join(pewp, "psi", pf))?.pages ?? []) it("psi/" + pf, { item: p.url + " " + p.strategy, kind: "PageSpeed, median of " + p.medianOf, score: p.performance }); }
    else if (id === "authority") for (const r of (J("authority.json")?.results ?? []).filter((x) => x.inGraph !== false)) it("authority.json", { item: r.domain, kind: "referring-domain data" });
    else if (id === "site-phrases") for (const r of row.got.perService ?? []) if (!r.none) items.push({ item: r.s, kind: "page " + r.hit + " of the top phrases", read: null, services: [r.s] });
  }
  const files = [...used].filter(Boolean);
  const kept = service ? items.filter((x) => !x.services.length ? !SERVICE_BOUND.has(id) : x.services.includes(service)) : items;
  const byCity = city && CITY_BOUND.has(id) ? kept.filter((x) => x.cities.includes(city)) : kept;
  return { id, count: byCity.length, items: byCity, files: files.length ? files : String(row?.source ?? "").split(", ").filter(Boolean), steps: c?.fixedBy ?? [], row };
}
const SERVICE_BOUND = new Set(["demand", "trends", "serp", "bing", "site-phrases"]);
// the families whose items name a city (a phrase, a results-page query, a grid point, a competitor note); a city pick keeps only their items that name it
export const CITY_BOUND = new Set(["demand", "serp", "bing", "maps", "competitors"]);
// the cities of the client: the distinct city labels of the latest local grid, in file order ("Tracy, CA")
export function cityListOf(pewp) {
  try { const base = path.join(pewp, "local"), g = readJson(path.join(base, latest(base, /^\d{4}-\d{2}-\d{2}$/), "grid.json")); return [...new Set((g?.points ?? []).filter((x) => x.localized !== false && x.city).map((x) => String(x.city)))]; } catch { return []; }
}
const cityHits = (text, list) => { const t = " " + String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ") + " "; return list.filter((l) => t.includes(" " + l.split(",")[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ")); };
// a family's row with the service picked: each per-service clause reads that one service (its count against the floor), the other clauses stay, the state follows the lowest clause
export function scopedRow(row, service, services) {
  const i = services.indexOf(service);
  if (i < 0 || !["OK", "GAP"].includes(row.state) || !row.score.clauses.length) return row;
  const clauses = row.score.clauses.map((cl) => { if (cl.per !== "service") return cl; const h = [n0(Array.isArray(cl.have) ? cl.have[i] : 0)]; return { ...cl, have: h, value: clamp(h[0] / cl.floor) }; });
  const per = clauses.filter((cl) => cl.per === "service");
  if (!per.length) return row;   // no clause about a service: the family reads the same for every service
  const low = per.reduce((a, x) => (x.value < a.value ? x : a));   // the client-wide clauses say nothing of this service, so the service's own clauses set its state and bar
  return { ...row, state: low.value >= 1 ? "OK" : "GAP", score: { ...row.score, value: low.value, clauses, lowest: { ...lowestOf(low, 1), text: low.have[0] + " of " + low.floor } } };
}
