#!/usr/bin/env node
// web-rivals.mjs: a local business's rivals by name, from the titles and addresses of the links the web search found (WEB-READ 5b). Never from a model's words.
// Reads captures/web/*.json and approved/business.json; asks "name town" once per name with no own site (at most 8 a run, inside the run's 60);
// writes research/web-rivals.json and adds its rows to research/competitors-candidates.json (the rivals step's rows stay; a rival named by both stands once).
// A directory link is never a rival, only its title or address may hold one's name. Unsure whether it is a name, or whose site it is: left out.
// Usage: node web-rivals.mjs <url> [--cwd DIR]. Exit 0 also when nothing is found or answered (research/web-rivals.json says why); 3 with no approved business name.
import fs from "node:fs";
import path from "node:path";
import { J, W, iso, context, runCli, writeStep, domainOf, US_STATE_CODES } from "./research-lib.mjs";
import { directoryEntry } from "./lib-growth.mjs";
import { webReadAll, MAX_SEARCHES } from "./lib-web-read.mjs";
import { addUp, coreName, NOT_OWN_SITE, siteOf } from "./competitors-discover.mjs";

export const MAX_NAMES = 8, MAX_AGE_DAYS = 60;
const DAY = 86_400_000;
const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const wordsOf = (s) => String(s ?? "").toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean);
const SUFFIX = /^(llc|inc|co|company|corp|ltd|pllc|llp|the|and)$/;
const stem = (w) => (w.length > 4 ? w.replace(/(ings?|ers?|s)$/, "") : w);
const GENERIC = new Set(["company", "companies", "service", "services", "pro", "pros", "expert", "experts", "solutions", "home", "near", "me", "in", "of", "a", "for", "full", "local", "professional", "professionals", "contractor", "contractors", "repair", "installation", "cleaning", "agent", "agents", "realtor", "real", "estate", "shop", "store", "online", "supply"].map(stem));
// words a list, a search or a button has and a business name is taken not to have
const NOT_A_NAME = /\b(best|top|rated|near|find|compare|quotes?|showing|results?|reviews?|write|get|your|how|costs?|hire|cheap|list|directory|app)\b|^\d|~|\?|!|\S\.(com|net|org|co|io|us|biz|uk)\b/i;

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } };
// a listed directory or a search engine's own host, also in a country form (houzz.co.uk)
function directoryOf(host) {
  if (directoryEntry(host) || /(^|\.)(google|bing|duckduckgo|yahoo)\.[a-z.]+$/.test(host)) return true;
  const m = /([a-z0-9-]+)\.(co\.uk|com\.au|co\.nz|ca)$/.exec(host);
  return !!m && !!directoryEntry(m[1] + ".com");
}

// town: { city, state } | null. The words of one search that name no one: its own words, its place, the usual trade words.
function talk(query, town, wide = []) {
  const everyday = new Set(wide.flatMap(wordsOf).map(stem));   // the words of all the client's searches: no part of a name's own word
  const generic = new Set([...wordsOf(query).map(stem), ...GENERIC]), place = new Set(town ? [...wordsOf(town.city), ...wordsOf(town.state)] : []);
  const core = (s) => wordsOf(s).filter((w) => !SUFFIX.test(w));
  const distinct = (s) => core(s).filter((w) => w.length > 1 && !place.has(w) && !generic.has(stem(w)) && !/^\d+$/.test(w));
  const isName = (s) => { const w = core(s); return !!s && !NOT_A_NAME.test(s) && w.length > 0 && w.length <= 7 && !w.some((x) => /\d{3}|[a-z]\d/.test(x)) && distinct(s).length > 0; };
  // the domain holds the words that are the business's own, and a trade word of its name when it has one (four seasons plumbing is not fourseasons)
  // an address that is exactly the name counts when the link's own title says the trade (sootmaster.net, "Sootmaster Chimney Sweep")
  const carries = (domain, name, title = "") => {
    const label = squash(String(domain).split(".")[0]), own = distinct(name).join(""), all = core(name).join(""), trade = core(name).filter((w) => generic.has(stem(w)) || everyday.has(stem(w)));
    if (label.length < 4 || !own) return false;
    const bare = distinct(name).filter((w) => !everyday.has(stem(w))).join("");
    if (bare.length >= 7 && label === bare && trade.some((w) => wordsOf(title).some((x) => stem(x) === stem(w)))) return true;
    // only the name's own word proves the address: "fireplace" in efireplacestore.com is the trade, not the firm
    return ((all.length >= 6 || label === all) && label.includes(all)) || (bare.length >= 4 && label.includes(bare) && (!trade.length || trade.some((w) => label.includes(stem(w)))));
  };
  return { core, isName, carries, place };
}

const titleParts = (t) => String(t ?? "").split(/\s+[-\u2013\u2014:]\s+|\s*[|\u00b7]\s*/).map((x) => x.replace(/\s+reviews?(\s+\d+)?$/i, "").replace(/\s+logo$/i, "").trim()).filter(Boolean);

const BUSINESS_PAGE = /-reviews(-\d+)?(\.html?)?$|\/service\/\d+|^\/v\/|\/(biz|profile|mip|bp|pro|attorneys)\/|-\d{5,}(\.html?)?$/i;
// the address itself says another town or state; a firm listed under a suburb is left out too (unsure: left out)
function elsewhere(url, town) {
  if (!town) return false;
  const p = new URL(url).pathname.toLowerCase(), said = town.state.toLowerCase(), codes = Object.values(US_STATE_CODES).map((x) => x.toLowerCase()), st = (US_STATE_CODES[said] || said).toLowerCase();
  const a = /^\/(?:[a-z]+\/)?us\/([a-z]{2})\/([^/]+)\//.exec(p) || /^\/([a-z]{2})\/([^/]+)\//.exec(p);
  if (a && codes.includes(a[1])) return a[1] !== st || squash(a[2]) !== squash(town.city);
  const b = /^\/us\/([a-z-]{3,})\//.exec(p), full = Object.keys(US_STATE_CODES).find((n) => US_STATE_CODES[n].toLowerCase() === st);
  return !!b && !!full && b[1].replace(/-/g, " ") !== full.toLowerCase();
}

// the name a directory link holds: its title when the last part of the address says the same, else the name part of a business page's address
export function nameInDirectoryLink(link, t) {
  let p; try { p = decodeURIComponent(new URL(link.url).pathname); } catch { return null; }
  if (/\/(tloc|category|professionals|search|companylist\/[a-z]{2}\/[a-z]{2}\/[^/]+\/[^/]+\.htm$)/i.test(p) && !/-reviews(-\d+)?(\.htm)?$/i.test(p)) return null;
  const last = p.split("/").filter((x) => x && x !== "_").pop() || "", title = (titleParts(link.title)[0] || "").replace(/\s+\d{5,}$/, "");
  if (title && BUSINESS_PAGE.test(p) && t.isName(title) && t.core(last).join("").includes(t.core(title).join(""))) return capitals(title);
  const m = /\/([a-z0-9'-]+?)-reviews(?:-\d+)?(?:\.html?)?$/i.exec(p) || /\/([a-z0-9-]+)\/service\/\d+/i.exec(p) || /^\/v\/([a-z0-9-]+)\//i.exec(p) || /\/biz\/([a-z0-9-]+)/i.exec(p) || /\/profile\/[^/]+\/([a-z0-9-]+?)-\d{4}-\d+/i.exec(p) || /\/mip\/([a-z0-9-]+?)-\d+$/i.exec(p);
  if (!m) return null;
  const w = m[1].split("-").filter(Boolean);
  while (w.length && (t.place.has(w.at(-1).toLowerCase()) || /^\d+$/.test(w.at(-1)))) w.pop();
  const slug = w.join(" ");
  return t.isName(slug) ? capitals(slug) : null;
}

// a name read from an address has no capitals: "scenic city chimney co" -> "Scenic City Chimney Co"
const capitals = (s) => (/[A-Z]/.test(s) ? s : s.replace(/[a-z][a-z']*/g, (w, i) => (/^(llc|pllc|llp)$/.test(w) ? w.toUpperCase() : i && /^(and|of|the|in|for)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))));

const townOf = (requested) => { const m = /^(.+?),\s*([A-Za-z .]+)$/.exec(String(requested || "")); return m ? { city: m[1].trim(), state: m[2].trim() } : null; };

function captures(pewp, now) {
  const dir = path.join(pewp, "captures", "web");
  let files = []; try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort(); } catch { /* none yet */ }
  return files.map((f) => J(path.join(dir, f), null)).filter((c) => c && Array.isArray(c.organic) && now - Date.parse(c.capturedAt) <= MAX_AGE_DAYS * DAY);
}

// The trade, from the client's own searches: the words a quarter of them share. A bare action word (cleaning, repair) counts only when no word is more frequent.
const ACTION = new Set(["repair", "installation", "install", "installer", "cleaning", "cleaner", "replacement", "inspection", "maintenance", "emergency"].map(stem));
const NO_TRADE = new Set(["company", "companies", "service", "services", "pro", "pros", "expert", "experts", "solutions", "near", "me", "in", "of", "a", "for", "to", "the", "and", "full", "local", "professional", "professionals", "contractor", "contractors", "best", "top", "cost", "price", "cheap", "how", "what", "much"].map(stem));
export function tradeOf(caps) {
  const queries = new Map(caps.map((c) => [String(c.query).toLowerCase(), c])), n = new Map();
  for (const [q, c] of queries) { const town = townOf(c.location?.requested), place = new Set(town ? [...wordsOf(town.city), ...wordsOf(town.state)] : []); for (const w of new Set(wordsOf(q).filter((x) => x.length > 2 && !place.has(x)).map(stem))) if (!NO_TRADE.has(w)) n.set(w, (n.get(w) || 0) + 1); }
  const most = Math.max(0, ...n.values());
  return [...n].filter(([w, k]) => k >= queries.size / 4 && (k === most || !ACTION.has(w))).map(([w]) => w);
}

// "Sootmaster Chimney Sweep Chattanooga TN" -> without the town and state at its end
function tidy(name, town) {
  if (!name || !town) return name;
  const w = name.trim().split(/[\s,]+/), end = [...wordsOf(town.city), ...wordsOf(town.state)];
  if (w.length <= end.length || w.slice(-end.length).join(" ").toLowerCase() !== end.join(" ")) return name;
  return w.slice(0, -end.length).join(" ").replace(/\s+(in|of|near)$/i, "");
}

// Who came up in the held searches, counted (the report's own words come from here). Never a place on Google: the list holds no place.
// ownSite counts all searches; listing, googleListing, firms (own site), named (a directory's page of that firm) and directoriesOnly count the searches that named a town.
// each site that is no directory, search engine or social network, in how many of ALL searches it came up (a business with no town has only this)
function sitesOf(caps, own) {
  const n = new Map();
  for (const c of caps) for (const d of new Set(c.organic.map((l) => ({ h: hostOf(l?.url), d: domainOf(l?.url || "") })).filter((x) => x.h && x.d && siteOf(x.d) !== siteOf(own) && !directoryOf(x.h) && !NOT_OWN_SITE.test(x.d) && !/(^|\.)reddit\.com$/.test(x.h)).map((x) => siteOf(x.d)))) n.set(d, (n.get(d) || 0) + 1);
  return [...n].map(([domain, searches]) => ({ domain, searches })).sort((a, b) => b.searches - a.searches || a.domain.localeCompare(b.domain));
}
// a firm's own page that names the searched town in its title: the proof that it works there (rivals-check.mjs reads it; its home page may name only the state next door)
function townPageOf(local, domain) {
  for (const c of local) { const { city, state } = townOf(c.location.requested), says = (t) => { const i = t.toLowerCase().indexOf(city.toLowerCase()); if (i < 0) return false; const code = /^,?\s+([A-Z]{2})\b/.exec(t.slice(i + city.length))?.[1]; return !code || state.length !== 2 || code === state.toUpperCase(); };   // "Springfield IL" is no Springfield, OR
    const l = c.organic.find((x) => x?.title && domainOf(x.url) === domain && says(String(x.title))); if (l) return { townPage: { title: String(l.title).slice(0, 80), url: l.url } }; }
  return {};
}
export function showingOf(caps, business, names) {
  const own = domainOf(business.domain || "") || null, me = coreName(business.name), local = caps.filter((c) => townOf(c.location?.requested));
  const has = (c, test) => c.organic.some((l) => hostOf(l?.url) && test(l, hostOf(l.url))), count = (list, test) => list.filter((c) => has(c, test)).length;
  const isOwn = (l) => !!own && domainOf(l.url) === own, says = (l) => { let p = ""; try { p = decodeURIComponent(new URL(l.url).pathname); } catch { /* a bad address */ } return me.length >= 5 && (coreName(p).includes(me) || coreName(l.title).includes(me)); };
  return { source: "Claude's web search", date: ((days) => (days.size === 1 ? [...days][0] : null))(new Set(caps.map((c) => c.capturedAt.slice(0, 10)))) /* searches of several days are not said to be of one */, searches: caps.length, townSearches: local.length, ownSite: own ? count(caps, isOwn) : null, ownSiteTown: own ? count(local, isOwn) : null,
    listing: count(local, (l, h) => directoryOf(h) && says(l)), googleListing: count(local, (l, h) => /(^|\.)google\./.test(h) && says(l)),
    firms: names.filter((f) => f.domain).map((f) => ({ name: f.name, domain: f.domain, searches: count(local, (l) => domainOf(l.url) === f.domain), ...townPageOf(local, f.domain) })).filter((f) => f.searches).sort((a, b) => b.searches - a.searches),
    named: names.filter((f) => !f.domain).map((f) => ({ name: f.name, directories: f.directories, searches: local.filter((c) => { const town = townOf(c.location.requested), t = talk(c.query, town); return has(c, (l, h) => directoryOf(h) && !elsewhere(l.url, town) && coreName(nameInDirectoryLink(l, t) || "") === coreName(f.name)); }).length })).filter((f) => f.searches).sort((a, b) => b.searches - a.searches),
    ...((sites) => ({ sites, often: sites.filter((s) => s.searches >= 3).map((s) => ({ ...s, titles: [...new Set(caps.flatMap((c) => c.organic).filter((l) => siteOf(l?.url) === s.domain && l.title).map((l) => String(l.title).slice(0, 80)))].slice(0, 3) })) }))(sitesOf(caps, own)),
    directoriesOnly: local.filter((c) => c.organic.length && c.organic.every((l) => directoryOf(hostOf(l?.url)))).length };
}

// The approved rivals' numbers from "showing" (also 0), and the sites in 3 searches or more that nobody approved: a person or the judge says what they are.
export function rivalsShowing(showing, approved) {
  const at = new Map((showing?.sites || []).map((s) => [s.domain, s.searches])), rivals = (approved || []).filter((r) => r.domain).map((r) => ({ name: r.name, domain: r.domain, searches: at.get(siteOf(r.domain)) || 0 }));
  const known = new Set(rivals.map((r) => siteOf(r.domain)));
  return { rivals, toJudge: (showing?.sites || []).filter((s) => s.searches >= 3 && !known.has(s.domain)) };
}

// every name the searches' links hold -> one entry each; the client's own is never one
export function namesFrom(caps, business) {
  const found = new Map(), own = domainOf(business.domain || "") || null, me = coreName(business.name);
  const isClient = (name, domain) => { const k = coreName(name); return (own && domain === own) || k === me || (Math.min(k.length, me.length) >= 8 && (k.startsWith(me) || me.startsWith(k))); };
  const directories = [], sites = [], trade = tradeOf(caps);
  // the name or its listing (title, address) holds the trade; with no trade known no name is refused for it
  const inTrade = (name, link) => { const words = wordsOf(name + " " + link.title + " " + link.url.replace(/^https?:\/\//, "").replace(directoryOf(hostOf(link.url)) ? /^[^/]+/ : "", "")); return !trade.length || trade.some((x) => words.some((w) => w.startsWith(x)) || (!directoryOf(hostOf(link.url)) && hostOf(link.url).includes(x))); };
  const add = (name, t, c, link, domain) => {
    if (isClient(name, domain) || (own && t.carries(own, name)) || !inTrade(name, link)) return;
    const k = coreName(name);
    let f = found.get(k);
    if (f && /&/.test(name) && !/&/.test(f.name)) f.name = name;   // as the listing writes it, not as an address does
    if (!f) found.set(k, (f = { name, domain: null, evidenceUrl: link.url, fromDirectory: false, date: c.capturedAt.slice(0, 10), town: townOf(c.location?.requested), t, directories: [] }));
    if (domain) f.domain ||= domain;
    else { const h = (/[a-z0-9-]+\.(com?\.[a-z]{2}|[a-z]+)$/.exec(hostOf(link.url)) || [hostOf(link.url)])[0]; if (!f.fromDirectory) { f.evidenceUrl = link.url; f.fromDirectory = true; } if (!f.directories.includes(h)) f.directories.push(h); directories.push({ directory: h, url: link.url, rival: f.name, query: c.query }); }
  };
  for (const c of caps) {
    const t = talk(c.query, townOf(c.location?.requested), caps.map((x) => x.query));
    for (const link of c.organic) {
      const host = hostOf(link?.url); if (!host) continue;
      if (directoryOf(host)) { const town = townOf(c.location?.requested); if (!town || elsewhere(link.url, town)) continue; /* a search that names no town shows articles and firms of anywhere */ const name = nameInDirectoryLink(link, t); if (name) add(name, t, c, link, null); continue; }
      const domain = domainOf(link.url);
      if (NOT_OWN_SITE.test(domain) || (own && domain === own)) continue;
      if (townOf(c.location?.requested)) sites.push(domain);
      const name = townOf(c.location?.requested) && tidy(titleParts(link.title).find((x) => t.isName(x) && t.carries(domain, x, link.title)), townOf(c.location?.requested));
      if (name) add(name, t, c, link, domain);
    }
  }
  for (const f of found.values()) f.domain ||= sites.find((d) => f.t.carries(d, f.name)) || null;
  return { names: [...found.values()], directories };
}

// the first link on a domain that carries the name AND says the town: a namesake of another town is not this rival
function ownSite(links, f, own) {
  for (const l of links) {
    const host = hostOf(l.url); if (!host || directoryOf(host)) continue;
    const domain = domainOf(l.url), said = l.title + " " + l.url, state = /,\s*([A-Z]{2})\b/.exec(l.title);
    if (NOT_OWN_SITE.test(domain) || domain === own || !f.t.carries(domain, f.name, l.title)) continue;
    if (!squash(said).includes(squash(f.town.city)) || (state && f.town.state.length === 2 && state[1] !== f.town.state.toUpperCase())) continue;
    return domain;
  }
  return null;
}

export async function run(ctx, { now = Date.now(), run: command } = {}) {
  const done = (doc) => { const out = { asked: 0, rows: [], leftOut: [], directories: [], why: null, ...doc }; writeStep(ctx, "web-rivals", out); return out; };
  const business = J(path.join(ctx.pewp, "approved", "business.json"), null);
  if (!business?.name) return done({ why: "approved/business.json holds no name: no rival name is taken (the business itself could not be told apart)" });
  const caps = captures(ctx.pewp, now), { names, directories } = namesFrom(caps, business);

  const used = (J(path.join(ctx.rdir, "web-read.json"), null)?.rows || []).filter((r) => !r.fromCache).length;
  const room = Math.max(0, Math.min(MAX_NAMES, MAX_SEARCHES - used)), open = names.filter((f) => !f.domain && f.town), ask = open.slice(0, room), left = new Set(open.slice(room));
  const answers = await webReadAll(ask.map((f) => f.name + " " + f.town.city + " " + f.town.state), { cacheDir: path.join(ctx.rdir, "web-read-cache"), now, run: command, max: Math.max(0, MAX_SEARCHES - used) });
  const own = domainOf(business.domain || "") || null;
  ask.forEach((f, i) => { const a = answers[i]; if (a.status === "ok") f.domain = ownSite(a.links, f, own); else f.why = "no own site found: the second search gave no answer (" + a.why + ")"; });

  const rows = names.filter((f) => !left.has(f)).map((f) => {
    const siteReason = f.domain ? null : f.why || (f.town ? "no own site found" : "no own site found: the search named no town, so none was looked up");
    return { name: f.name, domain: f.domain, handle: null, platform: "web", kind: "other", evidenceUrl: f.domain ? "https://" + f.domain + "/" : f.evidenceUrl, closeness: 3,
      note: ["web search, " + f.date, f.directories.length ? "named by " + f.directories.join(", ") : null, siteReason].filter(Boolean).join("; "), foundBy: "web search", ...(siteReason ? { siteReason } : {}) };
  });

  const file = path.join(ctx.rdir, "competitors-candidates.json"), had = fs.existsSync(file), doc = had ? J(file, null) : null;
  const old = Array.isArray(doc) ? doc : doc?.rows;
  let why = null;
  if (had && !Array.isArray(old)) why = "competitors-candidates.json is not a list of rows: left as it is";
  else {
    const others = (old || []).filter((r) => r.foundBy !== "web search");
    if (rows.length || others.length !== (old || []).length) W(file, { ...(doc && !Array.isArray(doc) ? doc : { by: "web-search", at: iso() }), rows: addUp(others, rows) });
  }
  const showing = showingOf(caps, business, names), signed = J(path.join(ctx.pewp, "approved", "competitors.json"), null);
  if (Array.isArray(signed?.rows)) showing.approved = rivalsShowing(showing, signed.rows);   // only on a later run: the rivals are signed after this step
  return done({ showing, asked: ask.length, rows, leftOut: [...left].map((f) => f.name), directories, why });
}

await runCli(import.meta.url, "node web-rivals.mjs <url> [--cwd DIR]", [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await run(ctx);
  if (!J(path.join(ctx.pewp, "approved", "business.json"), null)?.name) { console.log("BLOCKED: approved/business.json holds no name, so no rival name is taken | unblocks: approve the business, then run this step again"); process.exitCode = 3; return; }
  return "OK web-rivals: " + r.rows.length + " rivals named by web search (" + r.rows.filter((x) => x.domain).length + " with their own site), " + r.asked + " asked a second time" + (r.leftOut.length ? ", " + r.leftOut.length + " names left out over the cut" : "") + (r.why ? "; " + r.why : "");
});
