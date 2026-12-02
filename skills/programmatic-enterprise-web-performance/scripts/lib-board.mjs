// lib-board.mjs: the coverage of one client's .pewp against the floors of client-board-contract.json (CLIENT-BOARD).
// Reads only. No network, no model. A floor lives in the contract file and nowhere else; this file only counts.
// States: OK, GAP, NOT COLLECTED (no usable file, or the file says blocked), NOT BUILT (row 14: no built site), CANNOT CHECK (row 14: demand below floor).
import fs from "node:fs";
import path from "node:path";

const cutText = (s) => { s = String(s); return s.length > 90 ? s.slice(0, 90).replace(/\s\S*$/, "") + "..." : s; };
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

export function buildCoverage({ pewp, contract, siteRoot = null }) {
  const { business, services } = servicesOf(pewp);
  const T = (id) => contract.rows.find((r) => r.id === id).thresholds ?? {};
  const rows = [], put = (id, state, count, detail, extra = {}) => {
    const c = contract.rows.find((r) => r.id === id);
    const H = (x) => (typeof x === "string" ? hidePaths(x) : x);
    rows.push({ n: c.n, id, family: c.family, state, got: { count, example: H(extra.example ?? null), ...(extra.got ?? {}) }, needs: c.floor, source: H(extra.source ?? c.files.join(", ")), detail: H(detail), short: H(extra.short ?? detail), note: H(extra.note ?? ""), fixedBy: c.fixedBy ?? [] });
  };
  const nc = (id, why, files) => put(id, "NOT COLLECTED", null, why, files ? { source: files } : {});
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
      { example: ex, note: dm.blocked.join("; "), short: short.length ? short.length + " of " + services.length + " services have under " + th.perService + " searcher phrases (" + short.map((s) => s + " " + dm.per[s].length).join(", ") + ")" : distinct + " phrases from " + kindNames.length + " source kinds", got: { kinds: kindNames.length, perService: Object.fromEntries(services.map((s) => [s, dm.per[s].length])) } });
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
        { short: have.length + " of " + services.length + " services have a region row, " + relTotal + " related queries", example: rs[0] ? rs[0].service + ", state rank " + rs[0].stateRank + ", metro rank " + rs[0].metroRank : null }); } }

  // 3 serp
  { const d = J("research/serp.json"), b = blockedOf(d);
    if (!d || b) nc("serp", b ?? "no file");
    else { const k = d.counts ?? {}, caps = n0(k.captures ?? (d.captures ?? []).length), nl = n0(k.notLocalized ?? (d.captures ?? []).filter((c) => c.location?.localized === false).length);
      put("serp", nl ? "GAP" : "OK", caps, caps + " pages, " + nl + " not localized" + (k.blocked ? ", " + k.blocked + " blocked" : ""), { example: d.captures?.[0]?.query ?? null }); } }

  // 4 bing
  { const d = J("research/bing.json"), x = J("research/index.json"), b = blockedOf(d);
    if ((!d || b) && !x) nc("bing", b ?? "no file");
    else { const kw = (d?.keywords ?? []).filter((k) => k.volume?.value != null), skipped = (d?.skippedSeeds ?? []).length;
      const site = (x?.rows ?? []).find((r) => r.engine === "bing")?.resultCount ?? null;
      put("bing", !kw.length || skipped || site == null ? "GAP" : "OK", kw.length, kw.length + " keywords with a volume; " + skipped + " seeds skipped by the call budget; site: count " + (site ?? "not read"),
        { example: kw[0] ? kw[0].query + ", " + kw[0].volume.value : null }); } }

  // 5 maps
  { const base = path.join(pewp, "local"), dir = latest(base, /^\d{4}-\d{2}-\d{2}$/), g = dir ? readJson(path.join(base, dir, "grid.json")) : null, p = dir ? readJson(path.join(base, dir, "pack.json")) : null;
    if (!g || g.status === "blocked") nc("maps", g ? blockedOf(g) ?? "blocked" : "no local folder");
    else { const planned = n0(g.plan?.captures), used = n0(g.summary?.localized ?? g.summary?.used), cities = new Set((g.points ?? []).map((q) => q.city)), area = (business.locations ?? []).flatMap((l) => l.serviceArea ?? []);
      const packOk = p?.status === "ok", ok = used >= planned && packOk && (!area.length || cities.size >= area.length);
      put("maps", ok ? "OK" : "GAP", used, used + " of " + planned + " grid captures localized; " + cities.size + (area.length ? " of " + area.length : "") + " cities; local pack " + (packOk ? "read" : "not read" + (blockedOf(p) ? " (" + blockedOf(p) + ")" : "")), { example: [...cities][0] ?? null, source: "local/" + dir + "/grid.json, pack.json" }); } }

  // 6 competitors
  { const d = J("approved/competitors.json") ?? J("research/competitors.json"), b = blockedOf(d);
    if (!d || b) nc("competitors", b ?? "no file");
    else { const rs = (d.rows ?? []).filter((r) => r.domain || r.evidenceUrl || r.profile), n = rs.length || n0(d.approvedRows);
      put("competitors", n >= T("competitors").atLeast ? "OK" : "GAP", n, n + " named competitors with a site or a profile", { example: rs[0]?.name ?? null }); } }

  // 7 reviews
  { const d = J("research/reputation.json"), b = blockedOf(d);
    if (!d || b) nc("reviews", b ?? "no file");
    else { const subs = d.summary?.subjects ?? [], listedOn = (s) => new Set((d.rows ?? []).filter((r) => r.subject === s && r.listed).map((r) => lc(r.site))), client = subs.find((s) => s.subject === "client");
      // the floor is per site: Google and at least 1 other site, for the client and the top competitors
      const full = subs.filter((s) => { const on = listedOn(s.subject); return on.has("google") && on.size >= 2; }), clientOk = client && full.includes(client), clientSites = [...listedOn("client")];
      put("reviews", clientOk && full.length >= T("reviews").subjects ? "OK" : "GAP", full.length, full.length + " of " + subs.length + " subjects are rated on Google and at least 1 other site; client is on " + (clientSites.length ? clientSites.join(", ") : "no site"), { example: full[0] ? full[0].subject + ", " + full[0].totalReviews + " reviews" : null }); } }

  // 8 ai
  { const o = J("research/ai-oneshot.json"), a = J("research/ai-answers.json"), texts = fs.existsSync(path.join(pewp, "research/ai-oneshot-1.txt")) || fs.existsSync(path.join(pewp, "research/ai-oneshot-prompt.json"));
    if (!o && !a && !texts) nc("ai", "no file");
    else { const eng = [...(o?.engines ?? []).filter((e) => e.status === "read").map((e) => ({ engine: e.engine, counted: e.counted })), ...(a?.summary?.engines ?? []).filter((e) => e.status === "ok" && !(o?.engines ?? []).some((x) => x.engine === e.engine && x.status === "read")).map((e) => ({ engine: e.engine, counted: e.questions }))], names = eng.map((e) => e.engine), counted = eng.reduce((s, e) => s + n0(e.counted), 0);
      const both = ["chatgpt", "gemini"].every((n) => names.includes(n));
      put("ai", both && counted ? "OK" : "GAP", counted, counted ? counted + " answers read on " + names.join(", ") : "texts built and locked, 0 replies counted", { example: names.length ? names[0] : null }); } }

  // 9 ads
  { const d = J("research/ads.json"), b = blockedOf(d);
    if (!d || b) nc("ads", b ?? "no file");
    else { const ad = d.summary?.advertisers ?? [], libs = (x) => new Set((d.rows ?? []).filter((r) => r.advertiser === x).map((r) => lc(r.library)));
      // the floor is per library: Google Ads Transparency AND Meta Ad Library, for the client and the top competitors
      const both = (x) => libs(x).has("google-transparency") && libs(x).has("meta-ad-library"), full = ad.filter((a) => both(a.advertiser)), clientOk = ad.some((a) => a.advertiser === "client") && both("client"), others = full.filter((a) => a.advertiser !== "client").length;
      put("ads", clientOk && others >= T("ads").others ? "OK" : "GAP", full.length, full.length + " of " + ad.length + " advertisers read in both libraries (Google Ads Transparency and Meta Ad Library); client " + (clientOk ? "read in both" : "in " + ([...libs("client")].join(", ") || "none")), { example: full.find((a) => a.running)?.advertiser ?? null }); } }

  // 10 index
  { const d = J("research/index.json"), b = blockedOf(d);
    if (!d || b) nc("index", b ?? "no file");
    else { const rs = d.rows ?? [], eng = (e) => rs.find((r) => r.engine === e)?.resultCount ?? null, miss = (d.summary?.servicesMissing ?? []).length;
      put("index", n0(eng("google")) > 0 && n0(eng("bing")) > 0 && !miss ? "OK" : "GAP", rs.length, "Bing site: count " + (eng("bing") ?? "not read") + ", Google " + (n0(eng("google")) > 0 ? eng("google") : "not read or 0") + "; " + n0(d.summary?.servicesListed) + " of " + n0(d.summary?.servicesChecked) + " services have an indexed page", { example: rs[0]?.countText ?? null }); } }

  // 11 social
  { const d = J("research/social.json"), b = blockedOf(d);
    if (!d || b) nc("social", b ?? "no file");
    else { const s = d.summary ?? {}, read = n0(s.profilesRead), blk = n0(s.blocked);
      put("social", read && !blk ? "OK" : "GAP", read, read + " profiles read, " + blk + " blocked", { example: d.rows?.[0]?.platform ?? null }); } }

  // 12 speed
  { const pf = latest(path.join(pewp, "psi"), /^\d{4}-\d{2}-\d{2}\.json$/), cf = latest(path.join(pewp, "crux"), /\.json$/);
    const ps = pf ? readJson(path.join(pewp, "psi", pf)) : null, cx = cf ? readJson(path.join(pewp, "crux", cf)) : null;
    if (!ps && !cx) nc("speed", "no file");
    else { const pages = ps?.pages ?? [], strat = (s) => pages.some((p) => p.strategy === s && n0(p.medianOf) >= 3);
      put("speed", strat("mobile") && strat("desktop") && cx ? "OK" : "GAP", pages.length, pages.length + " PageSpeed pages (" + [...new Set(pages.map((p) => p.strategy))].join(", ") + "); CrUX " + (cx?.rows ?? []).length + " rows", { example: pages[0] ? pages[0].strategy + " score " + pages[0].performance : null }); } }

  // 13 authority
  { const d = J("authority.json"), b = blockedOf(d);
    if (!d || b) nc("authority", b ?? "no file");
    else { const rs = d.results ?? [], inG = rs.filter((r) => r.inGraph !== false);
      put("authority", rs.length && inG.length === rs.length ? "OK" : "GAP", inG.length, inG.length + " of " + rs.length + " domains found in the link data", { example: d.linkGap?.[0]?.domain ?? null }); } }

  // 14 phrases on the site
  { const c = T("site-phrases");
    if (!siteRoot || !isDir(siteRoot)) put("site-phrases", "NOT BUILT", null, "no built site on this laptop for this client");
    else if (demandRow.state !== "OK") put("site-phrases", "CANNOT CHECK", null, "cannot check: demand below floor (row " + demandRow.n + ", " + demandRow.family + ")");
    else { const res = services.map((s) => { const f = pageFor(siteRoot, s); if (!f) return { s, none: true, hit: 0 }; const hs = pageHeadings(f), top = topPhrases(dm.per[s], c.top); return { s, hit: top.filter((p) => hs.some((h) => h.includes(p))).length }; });
      const bad = res.filter((r) => r.hit < c.atLeast);
      put("site-phrases", bad.length ? "GAP" : "OK", res.filter((r) => !r.none).length, res.map((r) => r.s + (r.none ? ": no page found" : ": " + r.hit + " of " + c.top)).join("; "), { got: { perService: res } }); } }

  rows.sort((a, b) => a.n - b.n);
  const gaps = rows.filter((r) => !["OK", "NOT BUILT"].includes(r.state)).map((r) => r.family);
  return { rows, gaps, services, firstBreak: firstBreak(rows) };
}

// The chain the owner saw break: demand, then trends, then results pages, then the phrases on the built site.
export function firstBreak(rows) {
  for (const id of ["demand", "trends", "serp", "site-phrases"]) { const r = rows.find((x) => x.id === id); if (r && !["OK", "NOT BUILT"].includes(r.state)) return "First break: " + r.family + ", " + r.short; }
  return "No break in the chain from demand to the phrases on the site";
}
