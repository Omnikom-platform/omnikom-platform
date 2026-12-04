#!/usr/bin/env node
// Usage: node capture-content.mjs <url> --out DIR [--max-pages 500] [--gap-ms 4000]
// Saves a client's OLD site as it is served: every page of its sitemap(s) and every same-site link up to the cap, full HTML, and the
// images those pages show. extract-content.mjs turns the folder into content rows. (snapshot-site.mjs samples pages for the audit:
// HTML only, no images.)
//   - GET only, one request at a time, --gap-ms apart (pages, sitemaps, images alike); robots.txt of every host asked is obeyed.
//   - A 403, 429 or 503, a bot page, or a robots.txt that cannot be read stops that host: no retry, exit 3, what was saved is kept.
//     When it is the site's own host the whole run stops.
//   - DIR may not be in a part of a git checkout that git would track: a client's pages and photos never enter a repository.
// DIR/_capture.json lists every page and image as "saved", "skipped" (why) or "not read" (why); other files linked are in "files".
// DIR/pages/*.html and DIR/images/* are the bytes as received. A capped run says "N of M pages". Under a cap the sections of the site
// (first path segment) take turns, so a long blog does not use the whole allowance.
// Exit: 0 done (also when capped), 2 usage or a refused --out (nothing asked), 3 a host refused.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { parseHtml, decode } from "./lib-site.mjs";
import { parseSitemap } from "./lib-freshness.mjs";
import { parseRobots, pathAllowed } from "./research-competitors.mjs";
import { numArg, politeMs, UsageError, POLITE_GAP_MS, MIN_GAP_MS } from "./lib-polite.mjs";

const AGENT = "PEWP-ContentCapture";
const UA = `Mozilla/5.0 (compatible; ${AGENT}/1.0; read-only)`;
const REFUSALS = [403, 429, 503];
const MAX_BYTES = 25 * 1024 * 1024;
const NOT_PAGE = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|xml|txt|json|zip|docx?|xlsx?|pptx?|mp3|mp4|webm|mov|woff2?|ttf|ics|vcf)$/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bare = (host) => host.toLowerCase().replace(/^www\./, "");

// Why this folder may not take a client's content (it is in a part of a git checkout that git would track), or null.
export function trackedPart(dir) {
  let at = path.resolve(dir);
  const rest = [];
  while (!fs.existsSync(at)) { rest.unshift(path.basename(at)); at = path.dirname(at); }
  const real = path.join(fs.realpathSync.native(at), ...rest);
  let root = real;
  while (!fs.existsSync(path.join(root, ".git"))) { const up = path.dirname(root); if (up === root) return null; root = up; }
  const rel = path.relative(root, real).split(path.sep).join("/");
  const git = (...a) => spawnSync("git", ["-C", root, ...a], { windowsHide: true, encoding: "utf8", timeout: 30000 });
  const say = (why) => `${real} ${why} (git checkout ${root}). A client's pages and photos go into the client-data store or another git-ignored folder.`;
  if (!rel) return say("is the root of a git checkout");
  const ignored = git("check-ignore", "-q", "--", `${rel}/probe.pewp-capture`).status;
  if (ignored !== 0) return say(ignored === 1 ? "is not ignored by git" : "could not be checked with git");
  const listed = git("--literal-pathspecs", "ls-files", "--", rel);
  return listed.status !== 0 || listed.stdout.trim() ? say("holds files git tracks") : null;
}

export function charsetText(buf, contentType = "") {
  const label = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] || /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString("latin1"))?.[1] || "utf-8";
  try { return new TextDecoder(label).decode(buf); } catch { return buf.toString("utf8"); }
}
export const absolute = (href, base) => { try { const u = new URL(String(href).trim(), base); u.hash = ""; return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };
export const baseOf = (html, url) => absolute(/<base\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(html)?.[1] ?? "", url) || url;
export const metaOf = (html, name) => [...html.matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)].flatMap((m) => {
  const a = Object.fromEntries([...m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => [x[1].toLowerCase(), decode(x[2] ?? x[3] ?? "")]));
  return (a.property || a.name || "").toLowerCase() === name && a.content ? [a.content.trim()] : [];
});
// The one file an <img> shows: the widest of its srcset, else the lazy-loading address, else src. A data: placeholder is not a file.
export function imageOf(attrs, base) {
  const set = attrs["data-srcset"] || attrs.srcset || "";
  const widest = [...set.matchAll(/([^\s]+)\s+(\d+(?:\.\d+)?)[wx]\s*(?:,|$)/g)].sort((a, b) => b[2] - a[2])[0]?.[1].replace(/^,+/, "");
  for (const v of [widest, attrs["data-src"], attrs["data-lazy-src"], attrs.src]) {
    if (!v || /^data:/i.test(v.trim())) continue;
    const u = absolute(v, base);
    if (u) return u;
  }
  return null;
}
export function pageImages(html, url) {
  const base = baseOf(html, url);
  const shown = parseHtml(html).imgs.filter((i) => i.tag === "img").map((i) => ({ url: imageOf(i.attrs, base), alt: i.attrs.alt?.trim() || null }));
  return [...shown, ...metaOf(html, "og:image").map((v) => ({ url: absolute(v, base), alt: null }))].filter((x) => x.url);
}
function botPage(res) {
  if (res.headers["cf-mitigated"]) return true;
  if (!/html/i.test(res.headers["content-type"] || "")) return false;
  const html = res.buf.toString("utf8");
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "";
  return /just a moment|attention required|access denied|verify(ing)? (that )?you(\sare|'re) (a )?human|are you a robot|robot check|security check|pardon our interruption/i.test(title)
    || /id=["'](challenge-form|px-captcha)["']/i.test(html);
}

async function capture(start, out, maxPages, gapMs) {
  const log = { tool: "programmatic-enterprise-web-performance/capture-content.mjs", url: start.href, startedAt: new Date().toISOString(), finishedAt: null,
    userAgent: UA, gapMs, maxPages, pagesKnown: 0, pagesSaved: 0, capped: false, summary: "", stopped: null, sitemaps: [], pages: [], images: [], files: [] };
  const write = (rel, data) => { const p = path.join(out, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
  const save = () => write("_capture.json", JSON.stringify(log, null, 1) + "\n");
  const home = bare(start.host);
  let origin = start.origin, last = 0;
  const refused = new Map(), robots = new Map();
  const siteStopped = () => [...refused.keys()].find((h) => bare(h) === home);
  const refuse = (url, why) => { const host = new URL(url).host; refused.set(host, why); log.stopped ||= { url, why }; return { refused: `host stopped: ${why}` }; };

  // One polite GET, redirects not followed.
  async function get(url) {
    const host = new URL(url).host;
    if (refused.has(host) || siteStopped()) return { refused: `run stopped for this host: ${log.stopped.why}` };
    const wait = last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let res;
    try {
      const r = await fetch(url, { redirect: "manual", headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,application/xml,image/*;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(45000) });
      res = { status: r.status, headers: Object.fromEntries(r.headers.entries()), buf: Buffer.from(await r.arrayBuffer()) };
    } catch (e) { return { error: String(e.cause?.code || e.message || e).slice(0, 160) }; }
    last = Date.now();
    if (REFUSALS.includes(res.status)) return refuse(url, `HTTP ${res.status} on ${url}`);
    if (botPage(res)) refuse(url, `bot page on ${url}`);
    return refused.has(host) ? { refused: `host stopped: ${refused.get(host)}` } : res;
  }
  const location = (res, url) => (res.status >= 300 && res.status < 400 && res.headers.location ? absolute(res.headers.location, url) : null);

  async function robotsOf(url) {
    const o = new URL(url).origin;
    if (robots.has(o)) return robots.get(o);
    let at = `${o}/robots.txt`, res;
    for (let hop = 0; hop < 4; hop++) { res = await get(at); const to = !res.refused && !res.error && location(res, at); if (!to) break; at = to; }
    let found = { groups: [], sitemaps: [], origin: new URL(at).origin };
    if (!res.refused) {
      if (res.error || res.status >= 500 || (res.status >= 300 && res.status < 400)) refuse(url, `robots.txt not read (${res.error || "HTTP " + res.status}) on ${o}`);
      else if (res.status === 200 && !/html/i.test(res.headers["content-type"] || "")) found = { ...found, ...parseRobots(res.buf.toString("utf8")) };
    }
    robots.set(o, found);
    return found;
  }
  // A GET that obeys robots.txt on every hop. `may` says why a redirect target is out of bounds.
  async function follow(first, may = () => null) {
    let url = first;
    for (let hop = 0; hop < 6; hop++) {
      const rules = await robotsOf(url);
      if (refused.has(new URL(url).host) || siteStopped()) return { refused: `run stopped for this host: ${log.stopped.why}`, url };
      const allowed = (u) => pathAllowed(rules.groups, AGENT, new URL(u).pathname + new URL(u).search);
      if (!allowed(url)) {
        return { skipped: "robots.txt disallows it", url };
      }
      const res = await get(url);
      const to = !res.refused && !res.error && location(res, url);
      if (!to) return { ...res, url };
      const out_ = may(to);
      if (out_) return { skipped: `redirects to ${to}: ${out_}`, url };
      url = to;
    }
    return { error: "more than 5 redirects", url };
  }

  // ---- the page list ----
  const known = new Map(), files = new Set(), turns = new Map();
  const onSite = (u) => (u && bare(new URL(u).host) === home ? new URL(new URL(u).pathname + new URL(u).search, origin).href : null);
  const add = (raw) => {
    const url = onSite(raw);
    if (!url || known.has(url) || files.has(url)) return;
    if (NOT_PAGE.test(new URL(url).pathname)) { files.add(url); log.files.push({ url, state: "skipped", why: "not a page" }); return; }
    const entry = { url, state: "queued" };
    known.set(url, entry); log.pages.push(entry);
  };
  const section = (url) => new URL(url).pathname.split("/")[1] || "";
  const next = () => log.pages.filter((p) => p.state === "queued").sort((a, b) => (turns.get(section(a.url)) || 0) - (turns.get(section(b.url)) || 0))[0];

  const first = await robotsOf(start.href);
  if (bare(new URL(first.origin).host) === home) origin = first.origin;
  add(start.href);
  const maps = (first.sitemaps.length ? first.sitemaps : [`${origin}/sitemap.xml`]).map((u) => onSite(absolute(u, origin))).filter(Boolean);
  for (let i = 0; i < maps.length && i < 60 && !siteStopped(); i++) {
    const r = await follow(maps[i], (u) => (onSite(u) ? null : "another host"));
    const entry = { url: maps[i], state: "not read", why: r.refused || r.skipped || r.error || `HTTP ${r.status}` };
    log.sitemaps.push(entry);
    if (r.status !== 200) continue;
    let xml;
    try { xml = (r.buf[0] === 0x1f && r.buf[1] === 0x8b ? zlib.gunzipSync(r.buf) : r.buf).toString("utf8"); } catch { entry.why = "broken gzip"; continue; }
    const rows = parseSitemap(xml);
    Object.assign(entry, { state: "saved", why: undefined, addresses: rows.length });
    for (const row of rows) {
      const u = onSite(absolute(decode(row.loc), origin));
      if (!u) continue;
      if (row.kind === "sitemap") { if (!maps.includes(u)) maps.push(u); } else add(u);
    }
  }

  // ---- pages ----
  const wanted = new Map(), got = new Set();
  let n = 0;
  while (!siteStopped() && log.pagesSaved < maxPages) {
    const p = next();
    if (!p) break;
    turns.set(section(p.url), (turns.get(section(p.url)) || 0) + 1);
    const r = await follow(p.url, (u) => (onSite(u) ? null : "another host"));
    if (r.skipped) Object.assign(p, { state: "skipped", why: r.skipped });
    else if (r.refused || r.error) Object.assign(p, { state: "not read", why: r.refused || r.error });
    else if (r.status !== 200) Object.assign(p, { state: "not read", why: `HTTP ${r.status}` });
    else if (!/html/i.test(r.headers["content-type"] || "")) Object.assign(p, { state: "skipped", why: `not a page (${r.headers["content-type"] || "no content type"})` });
    else if (got.has(onSite(r.url) || r.url)) Object.assign(p, { state: "skipped", why: `same page as ${r.url}` });
    else {
      const final = onSite(r.url) || r.url;
      got.add(final);
      if (final !== p.url) { const other = known.get(final); if (other?.state === "queued") Object.assign(other, { state: "skipped", why: `saved under ${p.url}` }); }
      const name = `pages/${String(++n).padStart(4, "0")}-${(new URL(final).pathname.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "home").slice(0, 80)}.html`;
      write(name, r.buf);
      Object.assign(p, { state: "saved", finalUrl: r.url, file: name, contentType: r.headers["content-type"], capturedAt: new Date().toISOString() });
      log.pagesSaved++;
      const html = charsetText(r.buf, p.contentType), base = baseOf(html, r.url);
      for (const link of parseHtml(html).links) add(absolute(link.href, base));
      for (const img of pageImages(html, r.url)) { if (!wanted.has(img.url)) wanted.set(img.url, { url: img.url, state: "queued", page: p.url }); }
      log.images = [...wanted.values()];
    }
    save();
  }
  for (const p of log.pages) if (p.state === "queued") Object.assign(p, siteStopped() ? { state: "not read", why: `run stopped: ${log.stopped.why}` } : { state: "skipped", why: `page cap (--max-pages ${maxPages})` });
  log.pagesKnown = log.pages.length;
  log.capped = !siteStopped() && log.pages.some((p) => p.why?.startsWith("page cap"));

  // ---- images ----
  for (const img of log.images) {
    const r = await follow(img.url);
    const type = (r.headers?.["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (r.skipped) Object.assign(img, { state: "skipped", why: r.skipped });
    else if (r.refused || r.error) Object.assign(img, { state: "not read", why: r.refused || r.error });
    else if (r.status !== 200) Object.assign(img, { state: "not read", why: `HTTP ${r.status}` });
    else if (!type.startsWith("image/")) Object.assign(img, { state: "not read", why: `not an image (${type || "no content type"})` });
    else if (r.buf.length > MAX_BYTES) Object.assign(img, { state: "skipped", why: `larger than ${MAX_BYTES} bytes` });
    else {
      const ext = type.slice(6).replace("jpeg", "jpg").replace("svg+xml", "svg").replace(/[^a-z0-9]/g, "").slice(0, 5) || "img";
      const name = `images/${createHash("sha256").update(img.url).digest("hex").slice(0, 20)}.${ext}`;
      write(name, r.buf);
      Object.assign(img, { state: "saved", file: name, contentType: type, bytes: r.buf.length, capturedAt: new Date().toISOString() });
    }
    save();
  }

  const saved = log.pagesSaved, images = log.images.filter((i) => i.state === "saved").length;
  log.summary = `${saved} of ${log.pagesKnown} pages`;
  log.summary += `${log.capped ? ` (capped at --max-pages ${maxPages})` : ""}, ${images} of ${log.images.length} images saved`;
  if (log.stopped) log.summary += `; STOPPED: ${log.stopped.why}`;
  log.finishedAt = new Date().toISOString();
  save();
  console.log(log.summary);
  return log.stopped ? 3 : 0;
}

async function cli(argv) {
  const usage = (why) => { console.error(`usage: node capture-content.mjs <url> --out DIR [--max-pages N] [--gap-ms 4000]${why ? `: ${why}` : ""}`); return 2; };
  const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const target = argv.find((a, i) => !a.startsWith("--") && !String(argv[i - 1] || "").startsWith("--"));
  let start, maxPages, gapMs;
  try { start = new URL(target); if (!/^https?:$/.test(start.protocol)) throw new Error(); } catch { return usage("an http(s) address is needed"); }
  if (!opt("--out")) return usage("--out DIR is needed");
  try {
    maxPages = numArg("--max-pages", opt("--max-pages"), { present: argv.includes("--max-pages"), def: 500, min: 1, int: true });
    gapMs = politeMs("--gap-ms", numArg("--gap-ms", opt("--gap-ms"), { present: argv.includes("--gap-ms"), def: POLITE_GAP_MS }), [start.href], MIN_GAP_MS);
  } catch (e) { if (!(e instanceof UsageError)) throw e; return usage(e.message); }
  const out = path.resolve(opt("--out"));
  const why = trackedPart(out);
  if (why) { console.error(`REFUSED: ${why} Nothing was fetched.`); return 2; }
  return capture(start, out, maxPages, gapMs);
}
if (isMain(import.meta.url)) process.exitCode = await cli(process.argv.slice(2));
