// Counts again, from the RAW files of a run alone, what a report prints: pages, words, addresses, phones, the rivals' home pages and address lists, searches, speed, Bing's counts.
// The verify step holds every printed number against its file of the run; those files are the engine's own answers, so a wrong count agreed with itself ("your address is on 6 pages": the raw pages
// show it on 2). A file of the run is opened here only to learn WHICH page, firm or search a number speaks of, never for its value. No network, no model. (HEAD and ENGINE, 2026-12-23 8:06 AM)
// Two readers: the writer's gate (wrongCounts: the sentence with a wrong count is refused at its place, the cut takes it out and the report goes on) and verify (the wall behind it: no copy is printed).
// recounter(pewp) -> (file, where) -> the number the raw files hold | a sentence when the raw file is another firm's page | undefined when no raw file could prove it
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { page, visibleText } from "./research-competitors.mjs";

const read = (f) => { try { return f.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(f)).toString("utf8") : fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""); } catch { return ""; } };
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };
const host = (u) => { try { return new URL(/^https?:/i.test(String(u)) ? u : "https://" + u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const slashless = (p) => String(p ?? "").replace(/\/$/, "");
const at = (o, where) => String(where).split(/[.[\]"]+/).filter(Boolean).reduce((c, k) => (c == null ? c : c[k]), o);
const HAS = {
  Description: /<meta[^>]+name=["']?description["']?[^>]+content=["'][^"']+|<meta[^>]+content=["'][^"']+["'][^>]+name=["']?description/i,
  Canonical: /<link[^>]+rel=["']?canonical/i,
  StructuredData: /application\/ld\+json/i,
};

// rows [{ at, file, where, value }]: the pointers a text or a card stands on -> those the raw files count otherwise [{ at, file, where, printed, raw }]
export function wrongCounts(pewp, rows) {
  const again = recounter(pewp), n = (v) => (/^-?[\d,]+(\.\d+)?$/.test(String(v ?? "").trim()) ? Number(String(v).replace(/,/g, "")) : null);
  return (rows || []).map((r) => ({ at: r.at, file: r.file, where: r.where, printed: r.value, raw: again(r.file, r.where) })).filter((x) => x.raw !== undefined && n(x.raw) !== n(x.printed));
}

export function recounter(pewp) {
  const memo = new Map(), once = (k, make) => { if (!memo.has(k)) memo.set(k, make()); return memo.get(k); };
  const file = (f) => once("f:" + f, () => json(path.join(pewp, f)));
  const business = () => file("approved/business.json") || file("business.json") || {};
  const saved = () => once("saved", () => {
    const root = path.join(pewp, "..", "snapshots"), named = /^snapshots\/([\w.-]+)$/.exec(String(file("report.json")?.snapshot || ""))?.[1];
    const day = [named, ...ls(root).reverse()].filter(Boolean).find((d) => json(path.join(root, d, "_site.json"))?.finishedAt); return day ? path.join(root, day) : null;
  });
  const listed = () => once("listed", () => new Set(saved() ? ls(path.join(saved(), "site")).filter((f) => /^sitemap-\d+\.xml$/.test(f)).map((f) => read(path.join(saved(), "site", f))).filter((x) => /<urlset/i.test(x)).flatMap((x) => [...x.matchAll(/<loc>\s*([^<\s]+)/gi)].map((m) => slashless(m[1]))) : []));
  // every page the snapshot saved, one the browser could not open included: its raw page was read
  const pages = () => once("pages", () => {
    const dir = saved(), site = dir && json(path.join(dir, "_site.json")); if (!dir) return [];
    return ls(path.join(dir, "pages")).map((slug) => {
      const at = path.join(dir, "pages", slug), raw = read(path.join(at, "raw.html.gz")) || read(path.join(at, "head.html")) + read(path.join(at, "body.html"));
      const url = (site.pages || []).find((p) => p.slug === slug); const t = visibleText(raw);
      return { slug, raw, path: slashless(new URL(url?.finalUrl || url?.url || "https://x.invalid/" + slug).pathname), text: typeof t === "string" ? t : t.all || "" };
    }).filter((p) => p.raw);
  });
  const words = (p) => { const w = page(p.raw, "https://x.invalid" + (p.path || "/")); return w.mainWords ?? w.words; };
  const cached = (kind) => once("c:" + kind, () => ls(path.join(pewp, "cache", kind)).map((f) => json(path.join(pewp, "cache", kind, f))).filter(Boolean));
  const body = (c) => { const b = c.body ?? c.text ?? ""; return typeof b === "string" ? b : JSON.stringify(b); };
  const rivals = () => once("rivals", () => {
    const home = new Map(), questions = new Map(), lists = new Map();
    for (const c of cached("competitors")) {
      const b = body(c), asked = host(c.url), went = host(c.finalUrl || c.url);
      if (/<urlset/i.test(b)) { if (!lists.has(went)) lists.set(went, new Set()); for (const m of b.matchAll(/<loc>\s*([^<\s]+)/gi)) lists.get(went).add(slashless(m[1])); }
      else if (/<html/i.test(b) && new URL(c.url).pathname === "/") { const w = page(b, c.url); home.set(asked, went === asked ? w.mainWords ?? w.words : "leads to " + went + ", another site"); questions.set(asked, (b.match(/"@type"\s*:\s*"Question"/g) || []).length); }
    }
    return { home, questions, lists };
  });
  const searches = () => once("web", () => ls(path.join(pewp, "captures", "web")).map((f) => json(path.join(pewp, "captures", "web", f))).filter((c) => Array.isArray(c?.organic)));
  const inSearches = (f) => searches().filter((c) => c.organic.some((o) => o && f(o))).length;
  const typed = () => once("typed", () => { const m = new Map(); for (const c of cached("bing")) { let d; try { d = JSON.parse(body(c)).d; } catch { continue; } for (const x of [].concat(d || [])) if (x?.Query) m.set(x.Query.toLowerCase(), Math.max(m.get(x.Query.toLowerCase()) || 0, x.Impressions || 0)); } return m; });
  const speed = () => once("speed", () => { const m = new Map(); for (const c of cached("psi")) { let j = c; try { j = JSON.parse(body(c)); } catch { /* the answer itself */ } const v = j?.lighthouseResult?.audits?.["largest-contentful-paint"]?.numericValue, k = slashless(j?.lighthouseResult?.finalUrl) + " " + j?.lighthouseResult?.configSettings?.formFactor; if (v) m.set(k, [...(m.get(k) || []), Math.round(v)]); } return m; });
  // the business's street address as its own pages write it: the street number, up to 40 characters, the street's own word
  const addresses = () => once("addr", () => {
    const said = new Set(), on = new Set();
    for (const l of business().locations || []) {
      const m = /(\d+)\s+([^,]+)/.exec(String(l?.address || "")); if (!m) continue;
      const street = m[2].split(/\s+/).find((w) => w.length > 3) || m[2], re = new RegExp("\\b" + m[1] + "\\s+[^,<]{0,40}" + street.replace(/[^\w]/g, ".") + "[^,<]{0,20}", "gi");
      for (const p of pages()) for (const x of p.text.match(re) || []) { said.add(x.trim().toLowerCase()); on.add(p.slug); }
    }
    return { said, on };
  });
  const phones = () => new Set(pages().flatMap((p) => (p.text.match(/\(?\b[2-9]\d{2}\)?[ .-]?\d{3}[ .-]\d{4}\b/g) || []).map((x) => x.replace(/\D/g, ""))));

  return (f, where) => {
    const w = String(where ?? ""), up = (n) => at(file(f), w.replace(new RegExp("(\\.[^.]+){" + n + "}$"), "")), some = (n) => (pages().length ? n() : undefined);
    if (f === "report.json") { const m = /\.pagesWithout(Description|Canonical|StructuredData)\.value$/.exec(w); if (m) return some(() => pages().filter((p) => !HAS[m[1]].test(p.raw)).length); if (/\.pagesNoindex\.value$/.test(w)) return some(() => pages().filter((p) => /<meta[^>]+robots[^>]+noindex/i.test(p.raw)).length); if (/\.pagesChecked\.value$|\.pagesWithout\w+\.of$/.test(w)) return some(() => pages().length); if (/\.sitemapUrls\.value$/.test(w)) return listed().size || undefined; return undefined; }
    if (/(^|\/)evidence\.json$/.test(f) && /\.words$/.test(w)) { const p = pages().find((x) => x.path === slashless(up(1)?.path)); return p && up(1)?.path ? words(p) : undefined; }
    if (/(^|\/)nap\.json$/.test(f) && addresses().on.size) { if (/^site\.(pagesWithNap|pagesWithAddress)$/.test(w)) return addresses().on.size; if (w === "site.distinct.addresses") return addresses().said.size; if (w === "site.distinct.phones") return phones().size || undefined; if (w === "site.pages") return pages().length; }
    if (f === "research/competitors.json") { const d = host(up(2)?.domain); if (/\.page\.mainWords$/.test(w)) return rivals().home.get(d); if (/\.sitemap\.pages$/.test(w)) return rivals().lists.get(d)?.size; if (/\.schema\.questions$/.test(w)) return rivals().questions.get(d); }
    if (/(^|\/)psi\//.test(f) && /\.lcpMs$/.test(w)) { const r = up(1), l = speed().get(slashless(r?.url) + " " + (r?.strategy || r?.device)); return l && (l.includes(Math.round(r.lcpMs)) ? r.lcpMs : l.at(-1)); } // measured more than once: any of the raw answers will do
    if (f === "research/bing.json" && typed().size) { if (/\.volume\.value$/.test(w)) return typed().get(String(up(2)?.query).toLowerCase()); if (/^(national|missingWords)\[\d+\]\.impressions$/.test(w)) return typed().get(String(up(1)?.query).toLowerCase()); if (/\.pagesRead$/.test(w)) return some(() => pages().length); }
    if (f === "research/web-rivals.json" && searches().length) { if (w === "showing.searches") return searches().length; if (w === "showing.ownSite") return inSearches((o) => host(o.url) === host(business().domain)); if (/^showing\.firms\[\d+\]\.searches$/.test(w) && up(1)?.domain) return inSearches((o) => host(o.url) === host(up(1).domain)); }
    if (f === "research/web-read.json" && w === "asked") return searches().length || undefined;
    return undefined;
  };
}
