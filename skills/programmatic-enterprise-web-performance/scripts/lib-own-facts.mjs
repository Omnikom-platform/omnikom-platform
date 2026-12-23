// lib-own-facts.mjs (OWN-NUMBERS, HEAD 2026-12-23): the business's own pages are counted like the rivals', and the report speaks of HIS numbers.
// ownPages / writeOwnPages: research/own-pages.json = the words of each own page, counted from the raw pages of the snapshot by the function that counts a rival's page
//   (research-competitors.mjs page), with "pages of pages read" and the strengths (a fault found on no page, said with its total).
// notOwnLine: which pointer of "the numbers we report against" is no number about the business. ownCards: the code's cards when none of the model's stand.
// truthOwnLines: a zero of faults is said as its strength; only the home page was timed, so no sentence speaks of the speed of the site.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { page } from "./research-competitors.mjs";
import { latestComplete } from "./live-target.mjs";
import { parsePath } from "./client-copy-data.mjs";
import { OWN_PAGES } from "./analysis-shape.mjs";

export { OWN_PAGES };
export const SHORT_COUNTS = "business-read/evidence.json";   // its counts are of the shortened text the business reader keeps: no report says them
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const bare = (s) => String(s ?? "").toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0].replace(/^www\./, "");

export function ownPages(pewp) {
  const snap = latestComplete(path.join(pewp, "..", "snapshots"));
  if (!snap) return null;
  const rows = [], seen = new Set(), bad = { description: 0, title: 0, oneH1: 0 };
  let of = 0;
  for (const p of snap.site.pages) {
    let url; try { url = new URL(p.finalUrl || p.url); } catch { continue; }
    if (seen.has(url.pathname)) continue;
    seen.add(url.pathname); of++;
    if (Number(p.status) >= 400 || !p.slug) continue;
    let html; try { html = zlib.gunzipSync(fs.readFileSync(path.join(snap.dir, "pages", p.slug, "raw.html.gz"))).toString("utf8"); } catch { continue; }
    const g = page(html, url.href);
    rows.push({ path: url.pathname, words: g.mainWords ?? g.words });
    if (!g.description) bad.description++;
    if (!g.title) bad.title++;
    if (g.h1.length !== 1) bad.oneH1++;
  }
  const read = rows.length, all = (what) => read + " of " + read + " pages " + what;   // the total is the pages read: an address that answers no page is no page without a fault
  const strengths = {};
  if (read && !bad.description) strengths.description = all("have a description");
  if (read && !bad.title) strengths.title = all("have a title");
  if (read && !bad.oneH1) strengths.oneH1 = all("have one main heading");
  return { step: "own-pages", snapshot: "snapshots/" + path.basename(snap.dir), countedBy: "the same count as for the rivals' pages", read, of, pagesRead: read + " of " + of, rows, strengths };
}
/** Writes research/own-pages.json (an older one is emptied when there is no snapshot); true when pages were counted. */
export function writeOwnPages(pewp) {
  const made = ownPages(pewp), file = path.join(pewp, OWN_PAGES);
  if (!made?.read) { if (fs.existsSync(file)) fs.writeFileSync(file, "{}\n"); return false; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(made, null, 1) + "\n");
  return true;
}

// ---- the numbers we report against are the business's own
const OTHERS = /^(approved\/(competitors|seeds|targets)\b|research\/(competitors|rivals|serp|winners|web-read|web-rivals|bing|kwp|trends|ads|phrase|phrases|seeds|reputation)\b|authority|targets|local\/[^/]+\/pack\.json$)/;
/** Is the value at this pointer a number about the business itself? A file of rivals or of the market says so only in a row that is its own. */
export function aboutClient(pewp, file, where) {
  if (!OTHERS.test(file)) return true;
  const segs = parsePath(where);
  if (file === "research/web-rivals.json" || file === "research/web-read.json") return segs[0]?.key === "showing" && segs[1]?.key !== "firms";
  const business = jread(path.join(pewp, "approved", "business.json")) || jread(path.join(pewp, "business.json")) || {};
  const own = bare(business.domain);
  let v = jread(path.join(pewp, file));
  for (const s of segs) {
    v = s.key !== undefined ? v?.[s.key] : s.index !== undefined ? v?.[s.index] : Array.isArray(v) ? v.find((el) => s.where.every(([k, x]) => String(k.reduce((o, n) => o?.[n], el)) === x)) : undefined;
    if (v && typeof v === "object" && (v.you === true || v.subject === "client" || (own && bare(v.domain) === own))) return true;
  }
  return false;
}
const slots = (s) => [...String(s ?? "").matchAll(/\{\{([^{}#]+)#([^{}]+)\}\}/g)].map((m) => ({ raw: m[0], file: m[1].trim(), where: m[2].trim() }));
export function notOwnLines(pewp, answer) {
  const out = [];
  (Array.isArray(answer?.numbers) ? answer.numbers : []).forEach((c, i) => {
    for (const p of [...slots(c?.value), ...slots(c?.label)]) if (!aboutClient(pewp, p.file, p.where)) { out.push("$.numbers[" + i + "]: " + p.raw + " is not a number about this business (a rival's, or one of the market): the numbers we report against are the business's own: the searches it comes up in, the sites that link to it, its own pages, its phone test"); break; }
  });
  return out;
}
/** The cards the code can make from the business's own files, in HEAD's order; the caller keeps those that pass the number guard. */
export function ownCards(pewp) {
  const out = [], P = (file, where) => "{{" + file + "#" + where + "}}";
  const web = "research/web-rivals.json", s = jread(path.join(pewp, web))?.showing;
  if (Number.isFinite(s?.ownSite) && s.searches > 0) out.push({ value: P(web, "showing.ownSite") + " of " + P(web, "showing.searches"), label: "searches in which your own site comes up" });
  const own = bare((jread(path.join(pewp, "approved", "business.json")) || jread(path.join(pewp, "business.json")) || {}).domain);
  const k = (jread(path.join(pewp, "authority.json"))?.results || []).findIndex((r) => own && bare(r.domain) === own && Number.isFinite(r.linkingDomains));
  if (k >= 0) out.push({ value: P("authority.json", "results[" + k + "].linkingDomains"), label: "sites that link to your site, in public link data" });
  if (jread(path.join(pewp, OWN_PAGES))?.read > 0) out.push({ value: P(OWN_PAGES, "read") + " pages", label: "pages of your own site, each one read" });
  const psi = latestPsi(pewp), at = psi ? psi.pages.findIndex((p) => p.strategy === "mobile" && homeUrl(p.url) && Number.isFinite(p.lcpMs)) : -1;
  if (at >= 0) out.push({ value: P(psi.file, "pages[" + at + "].lcpMs"), label: "until your home page shows its main content on a phone, in Google's test" });
  return out;
}

// ---- only the home page was timed; a zero of faults is a strength
const homeUrl = (u) => { try { return new URL(u).pathname === "/"; } catch { return false; } };
function latestPsi(pewp) {
  let names = []; try { names = fs.readdirSync(path.join(pewp, "psi")).filter((n) => n.endsWith(".json")).sort(); } catch { return null; }
  const file = names.length ? "psi/" + names[names.length - 1] : null, pages = file ? jread(path.join(pewp, file))?.pages : null;
  return Array.isArray(pages) ? { file, pages } : null;
}
const SITE_SPEED = /\b(?:your|the)\s+(?:whole\s+)?(?:web\s?site|site|pages)\b[^.:;]{0,40}?\b(?:fast|quick(?:ly)?|slow(?:ly)?|loads?|speed)\b|\b(?:fast|quick|slow)[\s-]+(?:loading\s+)?(?:web\s?site|site|pages)\b/i;
const FAULTS = { pagesWithoutDescription: "description", pagesWithoutTitle: "title", pagesWithoutOneH1: "oneH1", pagesWithoutStructuredData: null, pagesWithoutCanonical: null, pagesWithoutSharingTags: null, pagesNoindex: null, aiCrawlersBlocked: null };
export function truthOwnLines(pewp, answer) {
  const out = [], files = new Map();
  const read = (f) => { if (!files.has(f)) files.set(f, jread(path.join(pewp, f))); return files.get(f); };
  const psi = latestPsi(pewp), homeOnly = !!psi?.pages.length && psi.pages.every((p) => homeUrl(p.url));
  const strengths = read(OWN_PAGES)?.strengths || {};
  (function walk(v, at) {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, at + "[" + i + "]"));
    if (v && typeof v === "object") return Object.entries(v).forEach(([k, x]) => walk(x, at + "." + k));
    if (typeof v !== "string") return;
    if (homeOnly && SITE_SPEED.test(v.replace(/\{\{[^{}]*\}\}/g, "x"))) out.push(at + ': only the home page was timed: say "your home page", never the site or its pages');
    for (const p of slots(v)) {
      const keys = parsePath(p.where).map((s) => s.key ?? s.index), name = keys.find((k) => Object.hasOwn(FAULTS, k));
      if (!name || keys.includes("of")) continue;
      const fact = keys.slice(0, keys.indexOf(name) + 1).reduce((o, k) => o?.[k], read(p.file));
      const n = fact && typeof fact === "object" ? fact.value : fact;
      if (!(n === 0 || n === "0" || (Array.isArray(n) && !n.length))) continue;
      const say = strengths[FAULTS[name]] ? 'write "{{' + OWN_PAGES + "#strengths." + FAULTS[name] + '}}" instead' : "leave it out";
      out.push(at + ": " + p.raw + " is a count of zero faults, which is a strength and is said with its total, never as a zero: " + say);
    }
  })(answer, "$");
  return out;
}
