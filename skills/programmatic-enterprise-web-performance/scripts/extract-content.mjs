#!/usr/bin/env node
// Usage: node extract-content.mjs DIR     (DIR: a folder capture-content.mjs wrote)
// The old site's content as rows for the site contract: pages, posts, areas and team. Writes DIR/content.json and
// DIR/import-contract.json (the contract the rows are checked against; contracts/validate.mjs validateItem, as drafts).
//   rows      [{ collection, row, source: { kind, address, capturedAt } }]  every one passes the validator
//   invalid   the same plus codes[]: a row the validator refuses is listed, never dropped and never cut to fit
//   unplaced  [{ address, why }]: a saved page that fits none of the four collections
//   images    every saved image, rights "unconfirmed"
//   signals   addresses that show listings or reviews, and the hosts of embedded frames
// Nothing is invented and no words are rewritten: a field the page does not state is absent. Text is kept as written; only the markup
// is reduced to the contract's rich text. A page row's type "imported" names this import's own page type, not a planned one.
// The row format is the same when there is no old site: source() takes the other kinds too.
// The contracts folder is the repository's contracts/ (OMNIKOM_CONTRACTS names another copy). Exit 0, 2 usage or a refused folder.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { parseHtml, decode } from "./lib-site.mjs";
import { trackedPart, charsetText, absolute, baseOf, metaOf, imageOf } from "./capture-content.mjs";

export const SOURCE_KINDS = ["old site", "public profile", "form", "default"];
export function source(kind, address, capturedAt) {
  if (!SOURCE_KINDS.includes(kind)) throw new Error(`unknown source kind "${kind}" (one of: ${SOURCE_KINDS.join(", ")})`);
  return { kind, address, capturedAt };
}
const RIGHTS = "unconfirmed";

const LATIN = Object.fromEntries(("iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml").split(" ").map((n, i) => [n, String.fromCharCode(161 + i)]));
// A plain-text field: character references read, white space collapsed.
const plain = (s) => (typeof s === "string" ? decode(s.replace(/&([A-Za-z0-9]+);/g, (m, n) => LATIN[n] ?? m)).replace(/\s+/g, " ").trim() : "") || undefined;
const compact = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length)));
const some = (o) => (Object.keys(o).length ? o : undefined);

// ---- a small tolerant tree of the page ----
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const BLOCKS = new Set("address article blockquote body caption center dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section summary table tbody td tfoot th thead tr ul aside".split(" "));
const SKIP = new Set("head nav footer aside form button select textarea input iframe dialog".split(" "));
function tree(html) {
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<[!?][^>]*>/g, " ");
  const root = { tag: "#root", attrs: {}, kids: [] }, stack = [root];
  const cut = (i) => { if (i > 0) stack.length = i; };
  for (const m of clean.matchAll(/<(\/)?([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+|<)/g)) {
    if (m[4] !== undefined) { stack.at(-1).kids.push(m[4]); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { cut(stack.findLastIndex((n) => n.tag === tag)); continue; }
    if (BLOCKS.has(tag)) cut(stack.findLastIndex((n) => n.tag === "p"));
    if (tag === "li") { const li = stack.findLastIndex((n) => n.tag === "li"); if (li > stack.findLastIndex((n) => n.tag === "ul" || n.tag === "ol")) cut(li); }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    const node = { tag, attrs, kids: [] };
    stack.at(-1).kids.push(node);
    if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) stack.push(node);
  }
  return root;
}
const all = (node, test, out = []) => { for (const k of node.kids) if (typeof k !== "string") { if (test(k)) out.push(k); all(k, test, out); } return out; };
const skipped = (n) => SKIP.has(n.tag) || /^(navigation|contentinfo|banner)$/.test(n.attrs.role || "");
// The part of the page that is its own content, without menus, footers and forms.
function contentOf(doc) {
  const main = all(doc, (n) => n.tag === "main" || n.attrs.role === "main")[0];
  const articles = all(doc, (n) => n.tag === "article");
  const root = main || (articles.length === 1 ? articles[0] : all(doc, (n) => n.tag === "body")[0] || doc);
  const outer = !main && articles.length !== 1; // a <header> of the whole page is the site's, inside the content it is the page's
  const prune = (n) => ({ ...n, kids: n.kids.filter((k) => typeof k === "string" || !(skipped(k) || (outer && k.tag === "header"))).map((k) => (typeof k === "string" ? k : prune(k))) });
  return prune(root);
}
const textOf = (n) => (typeof n === "string" ? n : n.kids.map(textOf).join(BLOCKS.has(n.tag) ? " " : ""));

// ---- markup reduced to the contract's rich text; the words stay as written (character references untouched) ----
const escapeRaw = (s) => s.replace(/</g, "&lt;").replace(/\s+/g, " ");
const wrap = (open, inner, close) => (inner.trim() ? open + inner + close : inner);
function linkOf(href, base) {
  const h = String(href ?? "").trim();
  if (!h || h.startsWith("#")) return null;
  if (/^mailto:/i.test(h)) return /[\s"'<>\\]/.test(h) ? null : h;
  if (/^tel:/i.test(h)) return /^tel:\+?[0-9 ().-]+$/.test(h) ? h : null;
  const u = absolute(h, base);
  return u && /^https?:/.test(u) ? (new URL(h, base).href).replace(/'/g, "%27").replace(/\\/g, "%5C") : null;
}
function richBody(root, base, titleNode) {
  const out = [];
  let line = "";
  const flush = () => { const t = line.replace(/\s+/g, " ").trim(); if (t) out.push(`<p>${t}</p>`); line = ""; };
  const inline = (n) => {
    if (typeof n === "string") return escapeRaw(n);
    if (n === titleNode) return "";
    if (n.tag === "br") return " ";
    if (n.tag === "ul" || n.tag === "ol") return list(n);
    const inner = n.kids.map(inline).join("");
    if (n.tag === "strong" || n.tag === "b") return wrap("<strong>", inner, "</strong>");
    if (n.tag === "em" || n.tag === "i") return wrap("<em>", inner, "</em>");
    if (n.tag === "a") { const to = linkOf(n.attrs.href, base); return to ? wrap(`<a href="${to}">`, inner, "</a>") : inner; }
    return BLOCKS.has(n.tag) ? ` ${inner} ` : inner;
  };
  const items = (n) => n.kids.flatMap((k) => {
    if (typeof k === "string") return [];
    if (k.tag !== "li") return items(k);
    const t = k.kids.map(inline).join("").replace(/\s+/g, " ").trim();
    return t ? [`<li>${t}</li>`] : [];
  });
  const list = (n) => { const li = items(n); return li.length ? `<${n.tag}>${li.join("")}</${n.tag}>` : ""; };
  const flow = (n) => {
    for (const k of n.kids) {
      if (typeof k === "string") { line += escapeRaw(k); continue; }
      if (k === titleNode) continue;
      if (/^h[1-6]$/.test(k.tag)) { flush(); const t = k.kids.map(inline).join("").replace(/\s+/g, " ").trim(); const h = k.tag <= "h2" ? "h2" : "h3"; if (t) out.push(`<${h}>${t}</${h}>`); }
      else if (k.tag === "ul" || k.tag === "ol") { flush(); const l = list(k); if (l) out.push(l); }
      else if (BLOCKS.has(k.tag)) { flush(); flow(k); flush(); }
      else if (all(k, (x) => BLOCKS.has(x.tag)).length) flow(k);
      else line += inline(k);
    }
  };
  flow(root); flush();
  return out.join("") || undefined;
}

// ---- which collection ----
const LISTING_TYPES = /^(RealEstateListing|SingleFamilyResidence|Residence|Apartment|House)$/;
const REVIEW_TYPES = /^(Review|AggregateRating)$/;
function ldNodes(jsonld) {
  const out = [];
  const visit = (o, d) => { if (d > 8 || !o || typeof o !== "object") return; if (!Array.isArray(o) && o["@type"]) out.push(o); for (const v of Object.values(o)) visit(v, d + 1); };
  for (const j of jsonld) visit(j.parsed, 0);
  return out;
}
const typed = (nodes, re) => nodes.filter((n) => [].concat(n["@type"]).some((t) => re.test(t)));
const segments = (url) => new URL(url).pathname.toLowerCase().replace(/(\/index)?\.(html?|php|aspx?)$/, "").split("/").filter(Boolean);
export const isListingAddress = (url) => /^(listings?|propert(y|ies)|homes?-for-sale|(featured|sold|active|past)-(listings|properties|sales)|sold|idx|mls|home-search|property-search)$/.test(segments(url)[0] || "");
export const isReviewAddress = (url) => segments(url).some((s) => /^(testimonials?|reviews?|client-(reviews|testimonials))$/.test(s));
function classify(url, nodes) {
  const s = segments(url), [head] = s, detail = s.length > 1;
  if (s.some((x) => /^(category|categories|tag|tags|author|search)$/.test(x)) || /\/page\/\d+/.test(new URL(url).pathname)) return { why: "an archive or search page" };
  if (isListingAddress(url) || typed(nodes, LISTING_TYPES).length && detail) return { why: "a listing page: listings are not imported by this slice" };
  if (isReviewAddress(url)) return { why: "a reviews page: reviews are not imported by this slice" };
  const blog = /^(blog|news|insights|articles|posts)$/.test(head); // the blog's own front page lists posts, it is not one
  if (detail && blog || typed(nodes, /^(BlogPosting|NewsArticle)$/).length && s.length && !(blog && !detail)) return { collection: "posts" };
  if (detail && /^(areas?|neighbou?rhoods?|communit(y|ies)|locations?|service-areas?|areas-we-serve)$/.test(head)) return { collection: "areas" };
  if (detail && /^(team|our-team|meet-the-team|agents?|staff|people)$/.test(head)) return { collection: "team" };
  return { collection: "pages" };
}
const slugOf = (url) => (segments(url).at(-1) || "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || undefined;
const day = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : undefined);
const firstString = (v) => [].concat(v ?? []).map((x) => (typeof x === "string" ? x : x?.url)).find(Boolean);

function rowOf(collection, url, html, saved) {
  const meta = parseHtml(html), nodes = ldNodes(meta.jsonld), base = baseOf(html, url), root = contentOf(tree(html));
  const h1 = all(root, (n) => n.tag === "h1")[0];
  const heading = plain(h1 && textOf(h1)) || plain(meta.h1[0]);
  const body = richBody(root, base, h1);
  const title = plain(meta.title), description = plain(meta.metaDescription);
  const seo = some(compact({ title, description }));
  const picture = (address, alt) => { const img = address && saved.get(address); return img ? compact({ asset: img.file, alt: plain(alt ?? img.alt), rights: RIGHTS, address }) : undefined; };
  const shown = all(root, (n) => n.tag === "img").map((n) => ({ url: imageOf(n.attrs, base), alt: n.attrs.alt })).filter((x) => saved.has(x.url));
  const only = shown.length === 1 ? picture(shown[0].url, shown[0].alt) : undefined; // one picture in the content; of several none is picked
  const stated = (v) => picture(v && absolute(v, base));
  const links = (scheme) => { const found = [...new Set(all(root, (n) => n.tag === "a" && scheme.test(n.attrs.href || "")).map((n) => n.attrs.href.replace(scheme, "").split("?")[0].trim()))]; return found.length === 1 ? plain(found[0]) : undefined; };
  if (!heading && !title && !body) return null;
  if (collection === "pages") {
    const u = new URL(url);
    return compact({ path: u.pathname + u.search, type: "imported", title: heading, seo, sections: body ? { content: { body } } : undefined });
  }
  if (collection === "posts") {
    const ld = typed(nodes, /^(BlogPosting|NewsArticle|Article)$/)[0] || {};
    return compact({ title: heading || plain(ld.headline), slug: slugOf(url), excerpt: description, cover: stated(metaOf(html, "og:image")[0]) || stated(firstString(ld.image)), body,
      publishedOn: day(ld.datePublished) || day(metaOf(html, "article:published_time")[0]), updatedOn: day(ld.dateModified) || day(metaOf(html, "article:modified_time")[0]),
      topics: metaOf(html, "article:tag").map((name) => ({ name: plain(name) })), seo });
  }
  if (collection === "areas") return compact({ name: heading, slug: slugOf(url), intro: body, heroImage: only });
  // team: a Person block counts only when it names the person this page is about (a site-wide block often names the owner)
  const persons = typed(nodes, /^Person$/);
  const person = persons.find((p) => heading && plain(p.name)?.toLowerCase() === heading.toLowerCase()) || (!heading && persons.length === 1 ? persons[0] : {});
  return compact({ name: heading || plain(person.name), slug: slugOf(url), role: person.jobTitle, photo: stated(firstString(person.image)) || only, bio: body,
    email: plain(person.email)?.replace(/^mailto:/i, "") || links(/^mailto:/i), phone: plain(person.telephone) || links(/^tel:/i),
    languages: [].concat(person.knowsLanguage ?? []).filter((x) => typeof x === "string").map((name) => ({ name: plain(name) })) });
}

export async function extract(dir) {
  const contracts = process.env.OMNIKOM_CONTRACTS || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../contracts");
  const { validateItem } = await import(pathToFileURL(path.join(contracts, "validate.mjs")).href);
  const types = JSON.parse(fs.readFileSync(path.join(contracts, "types.json"), "utf8"));
  const contract = { note: "the contract an old site's rows are checked against", collections: { areas: { label: "Areas", kind: "collection", ...types.types.Place } },
    pageTypes: { imported: { label: "Imported old page", sections: [{ id: "content", kind: "fields", fields: { body: { type: "richtext" } } }] } } };
  const log = JSON.parse(fs.readFileSync(path.join(dir, "_capture.json"), "utf8"));
  const saved = new Map(log.images.filter((i) => i.state === "saved").map((i) => [i.url, { ...i, alt: undefined }]));
  const content = { site: log.url, capture: log.summary, counts: null, rows: [], invalid: [], unplaced: [], images: [], signals: { listings: [], reviews: [], frames: [] } };
  const frames = new Set(), shownOn = new Map();
  for (const page of log.pages.filter((p) => p.state === "saved")) {
    const url = page.finalUrl || page.url, html = charsetText(fs.readFileSync(path.join(dir, page.file)), page.contentType);
    const meta = parseHtml(html), nodes = ldNodes(meta.jsonld), base = baseOf(html, url);
    for (const i of meta.imgs.filter((x) => x.tag === "img")) { const img = saved.get(imageOf(i.attrs, base)); if (img) { img.alt ||= plain(i.attrs.alt); shownOn.set(img.url, (shownOn.get(img.url) || new Set()).add(page.url)); } }
    for (const m of html.matchAll(/<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) { const u = absolute(decode(m[1]), base); if (u) frames.add(new URL(u).host); }
    if (isListingAddress(url) || typed(nodes, LISTING_TYPES).length) content.signals.listings.push(page.url);
    if (isReviewAddress(url) || typed(nodes, REVIEW_TYPES).length) content.signals.reviews.push(page.url);
    const unplaced = (why) => content.unplaced.push({ address: page.url, why, capturedAt: page.capturedAt });
    const kind = classify(url, nodes);
    if (kind.why) {
      unplaced(kind.why);
      continue;
    }
    const row = rowOf(kind.collection, url, html, saved);
    if (!row) { unplaced("no title, heading or text in the page as served"); continue; }
    const entry = { collection: kind.collection, row, source: source("old site", page.url, page.capturedAt) };
    const codes = validateItem(contract, kind.collection, row, { mode: "draft" });
    if (codes.length) content.invalid.push({ ...entry, codes });
    else content.rows.push(entry);
  }
  content.images = [...saved.values()].map((i) => compact({ file: i.file, address: i.url, alt: i.alt, bytes: i.bytes, capturedAt: i.capturedAt, rights: RIGHTS, pages: [...(shownOn.get(i.url) || [i.page])] }));
  content.signals.frames = [...frames];
  const per = Object.fromEntries(["pages", "posts", "areas", "team"].map((c) => [c, content.rows.filter((r) => r.collection === c).length]));
  content.counts = { pagesSaved: log.pagesSaved, pagesKnown: log.pagesKnown, images: content.images.length, rows: per, invalid: content.invalid.length, unplaced: content.unplaced.length,
    listingPagesRead: content.signals.listings.length, listingAddressesKnown: log.pages.filter((p) => isListingAddress(p.url)).length,
    reviewPagesRead: content.signals.reviews.length, reviewAddressesKnown: log.pages.filter((p) => isReviewAddress(p.url)).length };
  fs.writeFileSync(path.join(dir, "content.json"), JSON.stringify(content, null, 1) + "\n");
  fs.writeFileSync(path.join(dir, "import-contract.json"), JSON.stringify(contract, null, 1) + "\n");
  return content;
}

async function cli(argv) {
  const dir = argv[0] && !argv[0].startsWith("--") ? path.resolve(argv[0]) : null;
  if (!dir || !fs.existsSync(path.join(dir, "_capture.json"))) { console.error("usage: node extract-content.mjs DIR (a folder capture-content.mjs wrote)"); return 2; }
  const tracked = trackedPart(dir);
  if (tracked) { console.error(`REFUSED: ${tracked}`); return 2; }
  const c = await extract(dir);
  console.log(JSON.stringify(c.counts));
  return 0;
}
if (isMain(import.meta.url)) process.exitCode = await cli(process.argv.slice(2));
