// lib-site-causes.mjs (SITE-CAUSES, HEAD 2026-12-23): into a client's report goes only what keeps him from being found or chosen AND is true on his raw pages.
// {pewp}/site-causes.json = [{ id, level, sentence, count, of, proof }] from the checker's work/checker/.checks/causes.json and the raw pages of the snapshot.
// An entry stands only when (a) it is on the SIGNED list below, (b) the checker named one of its rules (the two marked always do not wait for it) and
// (c) the raw page proves it against the page's own named address. No proof there = left out, and internal/not-gathered.md says so.
// The house rules (fonts, security header, motion, age line, DMCA agent, style sheets first) are for the sites we build: they are on no entry, so they never reach the file.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { page } from "./research-competitors.mjs";
import { latestComplete } from "./live-target.mjs";
import { SITE_CAUSES } from "./analysis-shape.mjs";

export { SITE_CAUSES };
export const SIGNED_ON = "2026-12-23";   // HEAD 7:47 AM: nothing else goes into a client's report from the site checker
const SPEED_LCP_MS = 2500;   // Google's own "good" line for the main content on a phone
export const SIGNED = [
  { id: "closed", level: "critical", rules: ["ENV-001", "IDX-001", "IDX-004", "SE-001"], always: true, sentence: () => "some of your pages cannot be read or are closed to search engines" },
  { id: "dead-link", level: "high", rules: ["LNK-002"], sentence: () => "links on your pages lead to a page that is not there" },
  { id: "detour", level: "high", rules: ["LNK-002"], sentence: () => "links on your own pages go through a redirect before they arrive" },
  { id: "no-title", level: "high", rules: ["MET-001"], sentence: () => "pages have no title for search results" },
  { id: "no-description", level: "high", rules: ["MET-002"], sentence: () => "pages have no description for search results" },
  { id: "same-title", level: "high", rules: ["MET-001"], sentence: () => "two or more of your pages carry the same title" },
  { id: "no-company-details", level: "high", rules: ["SCH-001", "LOC-005"], sentence: () => "search engines can read no company details on your pages" },
  { id: "no-sitemap", level: "high", rules: ["IDX-001", "IDX-004"], sentence: () => "your site has no page list (sitemap) for search engines" },
  { id: "slow-phone", level: "high", rules: ["PRF-001"], always: true, sentence: (x) => "your home page is slow on a phone: its main content shows after " + x.seconds + " seconds in Google's test" },
];

const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const tread = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
const host = (u) => u.hostname.replace(/^www\./, "");
const urlOf = (s, base) => { try { return new URL(s, base); } catch { return null; } };
const some = (list) => list.slice(0, 3).join(", ") + (list.length > 3 ? " and " + (list.length - 3) + " more" : "");

const hrefs = (html) => [...html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, " ").matchAll(/<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
  .map((m) => (m[1] ?? m[2] ?? m[3] ?? "").replace(/&amp;/g, "&").trim()).filter((h) => h && !/^(#|mailto:|tel:|sms:|javascript:|data:)/i.test(h));

// a node that says who the company is: a named Organization or business of any kind, as JSON-LD or as microdata
const COMPANY = /(Organization|Corporation|Business|Agent|Store)$/;
function namesCompany(html, kinds) {
  const is = (t) => COMPANY.test(String(t)) || kinds.has(String(t));
  const walk = (n) => Array.isArray(n) ? n.some(walk) : !!n && typeof n === "object" && ((!!n.name && [].concat(n["@type"] ?? []).some(is)) || Object.values(n).some(walk));
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { if (walk(JSON.parse(m[1]))) return true; } catch { /* unreadable: search engines read nothing from it */ } }
  return [...html.matchAll(/itemtype\s*=\s*["']https?:\/\/schema\.org\/(\w+)["']/gi)].some((m) => is(m[1]));
}

/** robots.txt for every crawler: the Disallow line that closes this path, or null (lines with a wildcard are not judged) */
function disallowed(robots, pathname) {
  let mine = false, agents = false, best = null;
  for (const line of robots.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(), v = m[2].trim();
    if (key === "user-agent") { mine = (agents && mine) || v === "*"; agents = true; continue; }
    agents = false;
    if (mine && v && !/[*$]/.test(v) && pathname.startsWith(v) && (!best || v.length >= best.v.length)) best = { v, allow: key === "allow" };
  }
  return best && !best.allow ? best.v : null;
}

/** What the raw pages of the newest complete snapshot say, or null when there is none */
function rawSite(pewp) {
  const snap = latestComplete(path.join(pewp, "..", "snapshots"));
  if (!snap) return null;
  const home = urlOf(snap.site.url || snap.site.pages[0]?.url);
  if (!home) return null;
  const records = [], read = [], seen = new Set();
  for (const p of snap.site.pages) {
    const url = urlOf(p.url || p.finalUrl), fin = urlOf(p.finalUrl || p.url);
    if (!url || !fin) continue;
    const base = path.join(snap.dir, "pages", p.slug || "-"), resp = jread(path.join(base, "response.json")) || {};
    const first = resp.chain?.[0]?.status;
    records.push({ url, fin, status: Number(p.status) || 0, redirected: (first >= 300 && first < 400) || url.href !== fin.href });
    if (Number(p.status) !== 200 || !p.slug || seen.has(fin.pathname)) continue;
    let html; try { html = zlib.gunzipSync(fs.readFileSync(path.join(base, "raw.html.gz"))).toString("utf8"); } catch { continue; }
    seen.add(fin.pathname);
    const g = page(html, fin.href), xr = Object.entries(resp.headers || {}).filter(([k]) => k.toLowerCase() === "x-robots-tag").map(([, v]) => String(v)).join(", ");
    read.push({ url: fin, html, title: (g.title || "").trim(), description: (g.description || "").trim(), elsewhere: g.canonicalPointsElsewhere === true, noindex: g.noindex || /\bnoindex\b|\bnone\b/i.test(xr), hrefs: hrefs(html) });
  }
  const sitemaps = jread(path.join(snap.dir, "site", "sitemaps.json"));
  const listed = (sitemaps?.urls || []).map((u) => urlOf(u.loc)).filter(Boolean);
  return { dir: snap.dir, home, records, read, sitemaps, listed, robots: tread(path.join(snap.dir, "site", "robots.txt")), robotsStatus: jread(path.join(snap.dir, "site", "robots.json"))?.status };
}

/** the record the crawl has for a link's own address, exactly as written */
const answered = (site, u) => site.records.find((r) => host(r.url) === host(u) && r.url.pathname === u.pathname) || site.records.find((r) => host(r.fin) === host(u) && r.fin.pathname === u.pathname);

function linkFaults(site, test) {
  const holders = [], targets = new Set();
  for (const p of site.read) {
    let mine = false;
    for (const h of p.hrefs) {
      const u = urlOf(h, p.url.href);
      if (!u || !/^https?:$/.test(u.protocol) || host(u) !== host(site.home)) continue;
      const r = answered(site, u);
      if (r && test(r, u)) { mine = true; targets.add(u.pathname); }
    }
    if (mine) holders.push(p.url.pathname);
  }
  return holders.length ? { count: holders.length, of: site.read.length, proof: "links to " + some([...targets]) + " on " + some(holders) } : null;
}
const found = (list, of, what) => (list.length ? { count: list.length, of: of.length, proof: what + ": " + some(list) } : null);
const indexable = (site) => site.read.filter((p) => !p.noindex && !p.elsewhere);
const DEAD = (s) => s === 404 || s === 410;
const WALL = (s) => s === 403 || s === 429 || s === 503;   // the site turned our reader away: no proof that it is closed to anyone else

const PROVE = {
  closed(site) {
    const named = new Set(site.listed.map((u) => u.pathname));
    const bad = new Map();
    for (const p of site.read) {
      if (p.noindex && (named.has(p.url.pathname) || p.url.pathname === "/")) bad.set(p.url.pathname, "noindex");
      else if (named.has(p.url.pathname) && disallowed(site.robots, p.url.pathname)) bad.set(p.url.pathname, "robots.txt says Disallow");
    }
    for (const r of site.records) if (named.has(r.url.pathname) && r.status >= 400 && !WALL(r.status)) bad.set(r.url.pathname, "answers " + r.status);
    if (site.robotsStatus >= 500 && !WALL(site.robotsStatus)) bad.set("/robots.txt", "answers " + site.robotsStatus);
    const of = new Set([...site.read.map((p) => p.url.pathname), ...named]);
    return bad.size ? { count: bad.size, of: of.size, proof: some([...bad].map(([p, why]) => p + " " + why)) } : null;
  },
  "dead-link": (site) => linkFaults(site, (r) => DEAD(r.status)),
  detour: (site) => linkFaults(site, (r, u) => !DEAD(r.status) && r.redirected && r.url.pathname === u.pathname),
  "no-title": (site) => found(indexable(site).filter((p) => !p.title).map((p) => p.url.pathname), indexable(site), "no title"),
  "no-description": (site) => found(indexable(site).filter((p) => !p.description).map((p) => p.url.pathname), indexable(site), "no description"),
  "same-title"(site) {
    const all = indexable(site), by = new Map();
    for (const p of all) if (p.title) by.set(p.title.toLowerCase(), [...(by.get(p.title.toLowerCase()) || []), p.url.pathname]);
    return found([...by.values()].filter((l) => l.length > 1).flat(), all, "the same title");
  },
  "no-company-details"(site, ctx) {
    if (!site.read.length || site.read.some((p) => namesCompany(p.html, ctx.kinds))) return null;
    return found(site.read.map((p) => p.url.pathname), site.read, "no named company in the structured data of any page read");
  },
  "no-sitemap"(site) {
    const got = site.sitemaps?.fetched;
    if (!Array.isArray(got) || got.some((f) => (f.status === 200 ? f.entries > 0 : !DEAD(f.status))) || site.listed.length) return null;   // only a clear "not there" proves it
    return { count: 0, of: 0, proof: "no sitemap answered: " + (some(got.map((f) => f.url + " " + f.status)) || "none named") };
  },
  "slow-phone"(site, ctx) {
    let names = []; try { names = fs.readdirSync(path.join(ctx.pewp, "psi")).filter((n) => n.endsWith(".json")).sort(); } catch { return null; }
    const file = names[names.length - 1], home = (u) => { const x = urlOf(u); return !!x && x.pathname === "/" && host(x) === host(site.home); };
    const p = file && jread(path.join(ctx.pewp, "psi", file))?.pages?.find((x) => x.strategy === "mobile" && home(x.url) && Number.isFinite(x.lcpMs));
    return p && p.lcpMs > SPEED_LCP_MS ? { count: 0, of: 0, seconds: (p.lcpMs / 1000).toFixed(1), proof: "Google's phone test psi/" + file + ": lcpMs " + p.lcpMs } : null;
  },
};

const SHEET = "Site checker, left out";
/** { rows, left }: the causes that stand, and the sheet lines for what the checker named and the report does not hold. null = no snapshot */
export function siteCauses(pewp) {
  const site = rawSite(pewp);
  if (!site) return null;
  const list = jread(path.join(pewp, "..", "work", "checker", ".checks", "causes.json"));
  const flagged = new Set((Array.isArray(list) ? list : []).flatMap((c) => c?.rules || []));
  const kinds = new Set(jread(new URL("../rules/schema-subtypes.json", import.meta.url))?.LocalBusiness || []);
  const rows = [], proven = new Set();
  for (const e of SIGNED) {
    const named = e.rules.filter((r) => flagged.has(r));
    if (!named.length && !e.always) continue;
    const x = PROVE[e.id](site, { pewp, kinds });
    if (!x) continue;
    for (const r of named) proven.add(r);
    rows.push({ id: e.id, level: e.level, sentence: e.sentence(x), count: x.count, of: x.of, proof: (named.length ? named.join(", ") + "; " : "") + "raw pages of " + path.basename(site.dir) + ": " + x.proof });
  }
  const signed = new Set(SIGNED.flatMap((e) => e.rules));
  const off = [...flagged].filter((r) => !signed.has(r)).sort(), unproven = [...flagged].filter((r) => signed.has(r) && !proven.has(r)).sort();
  const left = [...(off.length ? [SHEET + " (not on the signed list of " + SIGNED_ON + "): " + off.join(", ")] : []), ...(unproven.length ? [SHEET + " (no raw page proves it): " + unproven.join(", ")] : [])];
  return { rows, left };
}

/** Writes {pewp}/site-causes.json and its lines on the internal sheet; the number of causes (0 also when there is no snapshot: an older file is emptied) */
export function writeSiteCauses(pewp) {
  const made = siteCauses(pewp), file = path.join(pewp, SITE_CAUSES);
  if (!made) { if (fs.existsSync(file)) fs.writeFileSync(file, "[]\n"); return 0; }
  fs.mkdirSync(pewp, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(made.rows, null, 1) + "\n");
  const sheet = path.join(pewp, "internal", "not-gathered.md");
  const rest = tread(sheet).split(/\r?\n/).filter((l) => l && !l.startsWith(SHEET));
  if (made.left.length || fs.existsSync(sheet)) { fs.mkdirSync(path.dirname(sheet), { recursive: true }); fs.writeFileSync(sheet, [...rest, ...made.left].join("\n") + "\n"); }
  return made.rows.length;
}
