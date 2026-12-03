// Usage: node test-content-import.mjs [--no-mutants] [--mutant <name part>] [--json]
// capture-content.mjs and extract-content.mjs against a made-up old site on 127.0.0.1 (no network: netguard-import.mjs). Exit 0 = all pass.
// Covers: sitemap + same-host links, full HTML, images at the same gap, robots.txt, GET only, 403/429/503/bot page stop (exit 3, saved
// files kept), the log of every page and image, "N of M pages", --out refused in a tracked part of a git checkout, contract-checked rows
// with their source, nothing invented, images rights "unconfirmed", invalid rows listed with codes, unplaced pages.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serve, runner, J, W, walk, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS = path.resolve(here, "../../../contracts");
const GAP = 120;
const PNG = "\x89PNG fixture bytes";
const doc = (title, body, head = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>${head}</head><body><header><a href="/">Home</a></header><nav><a href="/about">About</a> <a href="/blog">Blog</a> <p>Menu words</p></nav><main>${body}</main><footer><p>Footer words</p><a href="mailto:office@fixture.example">Mail the office</a></footer></body></html>`;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const LONG = "A very long made up headline " + "that goes on and on ".repeat(6);
const SITE = {
  "/": doc("Fixture Homes", `<h1>Fixture Homes</h1><p>We sell <b>made up</b> houses &amp; caf&eacute;s &lt;fast&gt;.</p><div>Loose text in a box</div><img src="/img/a.png" alt="A made up house"><a href="/contact">Contact</a><a href="https://elsewhere.invalid/x">Elsewhere</a><a href="/private/x">Private</a><a href="/gone">Gone</a><a href="/brochure.pdf">PDF</a>`, '<meta name="description" content="Made up homes.">'),
  "/about": doc("About", `<h1>About us</h1><p>Founded by nobody.</p><ul><li>One</li><li><a href="/contact">Two</a></li></ul><img src="/img/gone.png" alt="">`),
  "/contact": doc("Contact", "<h1>Contact</h1><p>Write to us.</p>"),
  "/blog": doc("Blog", '<h1>Blog</h1><a href="/blog/first-post">First</a><a href="/blog/long-post">Long</a><a href="/blog/category/news">News</a>', ld({ "@type": "Blog", blogPost: [{ "@type": "BlogPosting", headline: "The first post" }] })),
  "/blog/first-post": doc("First post | Fixture", '<article><h1>The first post</h1><p>Body of the first post.</p></article>', '<meta name="description" content="A short summary."><meta property="og:image" content="/img/cover.png">' + ld({ "@type": "BlogPosting", headline: "The first post", datePublished: "2025-03-04T10:00:00Z" })),
  "/blog/long-post": doc("Long", `<h1>${LONG}</h1><p>Text.</p>`),
  "/blog/category/news": doc("News archive", "<h1>News</h1>"),
  "/neighborhoods/maple-hill": doc("Maple Hill", "<h1>Maple Hill</h1><p>A hill with maples.</p>"),
  "/team/jane-example": doc("Jane Example", '<h1>Jane Example</h1><img src="/img/jane.png" alt="Jane Example"><p>Jane likes examples.</p><a href="tel:+15550100200">Call</a>'),
  "/team/sam-sample": doc("Sam Sample", "<h1>Sam Sample</h1><p>Sam.</p>", ld({ "@type": "Person", name: "Sam Sample", jobTitle: "Broker", email: "sam@fixture.example" })),
  "/listings/12-oak": doc("12 Oak", "<h1>12 Oak Street</h1><p>Three rooms.</p>"),
  "/testimonials": doc("Kind words", "<h1>Kind words</h1><blockquote>Nice.</blockquote>"),
  "/hidden-from-links": doc("Only in the sitemap", "<h1>Only in the sitemap</h1><p>Found.</p>"),
  "/private/x": doc("Private", "<h1>Private</h1>"),
};
const IMAGES = ["/img/a.png", "/img/cover.png", "/img/jane.png"];

// refuse: { path: { status, body? } } answers instead of the site
async function oldSite(refuse = {}) {
  let base = "";
  const s = await serve((r) => {
    const u = r.url;
    if (refuse[u]) return { status: refuse[u].status ?? 200, body: refuse[u].body ?? "no", headers: { "content-type": "text/html" } };
    if (u === "/robots.txt") return { status: 200, body: `User-agent: *\nDisallow: /private\nSitemap: ${base}/sitemap.xml\n` };
    if (u === "/sitemap.xml") return { status: 200, body: `<sitemapindex><sitemap><loc>${base}/sitemap-pages.xml</loc></sitemap></sitemapindex>`, headers: { "content-type": "application/xml" } };
    if (u === "/sitemap-pages.xml") return { status: 200, body: `<urlset>${["/", "/hidden-from-links", "/neighborhoods/maple-hill", "/team/jane-example", "/team/sam-sample", "/listings/12-oak", "/testimonials"].map((p) => `<url><loc>${base}${p}</loc></url>`).join("")}</urlset>`, headers: { "content-type": "application/xml" } };
    if (IMAGES.includes(u)) return { status: 200, body: PNG, headers: { "content-type": "image/png" } };
    if (SITE[u]) return { status: 200, body: SITE[u], headers: { "content-type": "text/html; charset=utf-8" } };
    return { status: 404, body: "nope" };
  });
  base = s.url;
  return s;
}

async function scenarios(dir) {
  const results = [], ok = checker(results), tmp = mkTmp("content"), net = path.join(tmp, "net.log");
  const run = runner(dir, tmp, net);
  const env = { OMNIKOM_CONTRACTS: CONTRACTS };
  const capture = (argv) => run("capture-content.mjs", argv, { env, timeout: 90000 });
  const extract = (argv) => run("extract-content.mjs", argv, { env });
  const read = (p) => { try { return J(p); } catch { return null; } };
  const servers = [];
  const site = async (refuse) => { const s = await oldSite(refuse); servers.push(s); return s; };
  try {
    // ---- the whole site ----
    const s = await site(), out = path.join(tmp, "full");
    const r = await capture([s.url, "--out", out, "--gap-ms", String(GAP)]);
    const log = read(path.join(out, "_capture.json")) || { pages: [], images: [] };
    const asked = s.reqs.map((x) => x.url);
    const page = (p) => log.pages.find((x) => x.url === s.url + p);
    const img = (p) => log.images.find((x) => x.url === s.url + p);
    ok("capture: exit 0", r.code === 0, r.out);
    ok("capture: sitemap index and same-host links are all asked", ["/hidden-from-links", "/contact", "/blog/first-post", "/neighborhoods/maple-hill"].every((p) => page(p)?.state === "saved"), JSON.stringify(log.pages.map((x) => [x.url, x.state])));
    ok("capture: the saved file is the full HTML as served", page("/about") && fs.readFileSync(path.join(out, page("/about").file), "utf8") === SITE["/about"]);
    ok("capture: images saved", IMAGES.every((p) => img(p)?.state === "saved" && fs.readFileSync(path.join(out, img(p).file), "utf8") === PNG), JSON.stringify(log.images));
    ok("capture: robots.txt obeyed, the disallowed page never asked and listed as skipped", !asked.includes("/private/x") && page("/private/x")?.state === "skipped" && /robots/.test(page("/private/x").why));
    ok("capture: GET only", s.reqs.every((x) => x.method === "GET"));
    ok("capture: a 404 page and a 404 image are listed as not read with why", page("/gone")?.state === "not read" && /404/.test(page("/gone").why) && img("/img/gone.png")?.state === "not read" && /404/.test(img("/img/gone.png").why), JSON.stringify([page("/gone"), img("/img/gone.png")]));
    const pdf = (log.files || []).find((x) => x.url === s.url + "/brochure.pdf");
    ok("capture: a file that is not a page is listed as skipped and not asked", pdf?.state === "skipped" && !asked.includes("/brochure.pdf"), JSON.stringify(log.files));
    ok("capture: another host is not followed", !log.pages.some((x) => x.url.includes("elsewhere.invalid") && x.state === "saved") && !(fs.existsSync(net) && /elsewhere/.test(fs.readFileSync(net, "utf8"))));
    ok("capture: no address is asked twice", new Set(asked).size === asked.length, asked.join(" "));
    const gaps = s.reqs.slice(1).map((x, i) => x.t - s.reqs[i].t);
    ok("capture: --gap-ms holds between every request, images too", Math.min(...gaps) >= GAP - 25, `min ${Math.min(...gaps)} ms`);

    // ---- a cap ----
    const sc = await site(), capDir = path.join(tmp, "cap");
    const rc = await capture([sc.url, "--out", capDir, "--gap-ms", "0", "--max-pages", "3"]);
    const cl = read(path.join(capDir, "_capture.json")) || { pages: [] };
    ok("cap: exit 0 and 3 pages saved", rc.code === 0 && cl.pages.filter((x) => x.state === "saved").length === 3, rc.out);
    ok("cap: the run says N of M pages", cl.pagesKnown > 3 && rc.so.includes(`3 of ${cl.pagesKnown} pages`) && cl.capped === true, rc.out);
    ok("cap: every other known page is listed as skipped for the cap", cl.pages.length === cl.pagesKnown && cl.pages.some((x) => x.state === "skipped" && /page cap/.test(x.why)), JSON.stringify(cl.pages.map((x) => [x.state, x.why])));

    // ---- refusals stop the host ----
    for (const [label, answer] of [["403", { status: 403 }], ["429", { status: 429 }], ["503", { status: 503 }], ["bot page", { status: 200, body: "<html><head><title>Just a moment...</title></head><body>Checking</body></html>" }]]) {
      const sx = await site({ "/contact": answer }), d = path.join(tmp, "stop-" + label.replace(" ", "-"));
      const rx = await capture([sx.url, "--out", d, "--gap-ms", "0"]);
      const l = read(path.join(d, "_capture.json")) || { pages: [] };
      const after = sx.reqs.map((x) => x.url);
      ok(`stop ${label}: exit 3`, rx.code === 3, `${rx.code} ${rx.out}`);
      ok(`stop ${label}: nothing is asked after it`, after.at(-1) === "/contact" && after.filter((u) => u === "/contact").length === 1, after.join(" "));
      ok(`stop ${label}: what was saved is kept and the rest is listed as not read`, l.pages.some((x) => x.state === "saved" && fs.existsSync(path.join(d, x.file))) && l.pages.some((x) => x.state === "not read" && /stopped/.test(x.why)) && !!l.stopped, JSON.stringify(l.pages.map((x) => [x.state, x.why])));
    }
    const sr = await site({ "/robots.txt": { status: 503 } });
    const rr = await capture([sr.url, "--out", path.join(tmp, "norobots"), "--gap-ms", "0"]);
    ok("stop: robots.txt answered 503: exit 3 and no page asked", rr.code === 3 && sr.reqs.length === 1, `${rr.code} ${sr.reqs.map((x) => x.url).join(" ")}`);

    // ---- where the capture may be written ----
    const repo = path.join(tmp, "repo");
    W(path.join(repo, ".gitignore"), "store/\n");
    const gi = spawnSync("git", ["init", "-q", repo], { windowsHide: true, timeout: 30000 });
    const sg = await site();
    const bad = await capture([sg.url, "--out", path.join(repo, "clients", "old-site"), "--gap-ms", "0"]);
    ok("out: a tracked part of a git checkout is refused (exit 2, nothing asked, nothing written)", gi.status === 0 && bad.code === 2 && /git/i.test(bad.se) && !sg.reqs.length && !fs.existsSync(path.join(repo, "clients")), `${bad.code} ${bad.out}`);
    const root = await capture([sg.url, "--out", repo, "--gap-ms", "0"]);
    ok("out: the checkout root is refused", root.code === 2 && !sg.reqs.length, `${root.code} ${root.out}`);
    const good = await capture([sg.url, "--out", path.join(repo, "store", "site"), "--gap-ms", "0", "--max-pages", "1"]);
    ok("out: a git-ignored folder of a checkout is accepted", good.code === 0 && fs.existsSync(path.join(repo, "store", "site", "_capture.json")), good.out);
    const fast = await capture(["https://old-site.invalid/", "--out", path.join(tmp, "fast"), "--gap-ms", "10"]);
    ok("gap: below the polite minimum for a remote site is exit 2", fast.code === 2 && /polite minimum/.test(fast.se), fast.out);
    const copy = path.join(repo, "leak");
    W(path.join(copy, "_capture.json"), log);
    const ex0 = await extract([copy]);
    ok("out: extract refuses a folder in a tracked part of a checkout", ex0.code === 2 && !fs.existsSync(path.join(copy, "content.json")), ex0.out);

    // ---- rows ----
    const e = await extract([out]);
    const c = read(path.join(out, "content.json")) || { rows: [], invalid: [], unplaced: [], images: [], signals: {} };
    ok("extract: exit 0", e.code === 0, e.out);
    const at = (p) => c.rows.find((x) => x.source?.address === s.url + p);
    const { validateItem } = await import(pathToFileURL(path.join(CONTRACTS, "validate.mjs")).href);
    const contract = read(path.join(out, "import-contract.json"));
    ok("rows: every listed row passes validateItem as a draft", c.rows.length > 0 && contract && c.rows.every((x) => !validateItem(contract, x.collection, x.row, { mode: "draft" }).length), JSON.stringify(c.invalid).slice(0, 300));
    ok("rows: every row names its source (kind, address, time of capture)", c.rows.length > 0 && [...c.rows, ...c.invalid].every((x) => x.source?.kind === "old site" && x.source.address.startsWith(s.url) && !Number.isNaN(Date.parse(x.source.capturedAt)) && x.source.capturedAt === log.pages.find((p) => p.url === x.source.address)?.capturedAt), JSON.stringify(c.rows[0]));
    ok("rows: collections of post, area, team and page", at("/blog/first-post")?.collection === "posts" && at("/neighborhoods/maple-hill")?.collection === "areas" && at("/team/jane-example")?.collection === "team" && at("/about")?.collection === "pages" && at("/blog")?.collection === "pages", JSON.stringify(c.rows.map((x) => [x.collection, x.source.address])));
    const home = at("/")?.row, body = home?.sections?.content?.body || "";
    ok("rows: the client's words are kept as written, in allowed rich text", body.includes("<p>We sell <strong>made up</strong> houses &amp; caf&eacute;s &lt;fast&gt;.</p>") && body.includes("<p>Loose text in a box"), body);
    ok("rows: menu, header and footer words are not page content", !!home && !/Menu words|Footer words|Mail the office/.test(JSON.stringify(c.rows)), body);
    ok("rows: a list keeps its items and links", /<ul><li>One<\/li><li><a href="[^"]+\/contact">Two<\/a><\/li><\/ul>/.test(at("/about")?.row.sections?.content?.body || ""), at("/about")?.row.sections?.content?.body);
    const post = at("/blog/first-post")?.row;
    ok("rows: a post carries what the page states", post?.title === "The first post" && post.slug === "first-post" && post.publishedOn === "2025-03-04" && post.excerpt === "A short summary." && post.seo?.title === "First post | Fixture", JSON.stringify(post));
    ok("rows: images carry rights unconfirmed", post?.cover?.rights === "unconfirmed" && at("/team/jane-example")?.row.photo?.rights === "unconfirmed" && c.images.length === 3 && c.images.every((x) => x.rights === "unconfirmed" && fs.existsSync(path.join(out, x.file))), JSON.stringify(c.images));
    const jane = at("/team/jane-example")?.row, sam = at("/team/sam-sample")?.row, area = at("/neighborhoods/maple-hill")?.row;
    ok("nothing invented: a role, email or date the page does not state is absent", !!jane && !("role" in jane) && !("email" in jane) && jane.phone === "+15550100200" && !!area && !("region" in area) && !("heroImage" in area) && !("seo" in (home?.sections || {})) && !("description" in (at("/about")?.row.seo || {})), JSON.stringify({ jane, area }));
    ok("rows: a stated role and email are carried", sam?.role === "Broker" && sam.email === "sam@fixture.example", JSON.stringify(sam));
    const long = c.invalid.find((x) => x.source.address === s.url + "/blog/long-post");
    ok("invalid: a row that fails is listed with the validator's codes and its row", !!long && long.codes.some((k) => k.code === "I-MAX" && k.path === "title") && long.row.title === LONG.trim() && !at("/blog/long-post"), JSON.stringify(c.invalid).slice(0, 400));
    const un = (p) => c.unplaced.find((x) => x.address === s.url + p);
    ok("unplaced: listing, reviews and archive pages are listed with why", ["/listings/12-oak", "/testimonials", "/blog/category/news"].every((p) => un(p)?.why && !at(p)), JSON.stringify(c.unplaced));
    ok("every saved page ends as a row, an invalid row or unplaced", log.pages.filter((x) => x.state === "saved").length === c.rows.length + c.invalid.length + c.unplaced.length, `${c.rows.length}+${c.invalid.length}+${c.unplaced.length}`);
    ok("signals: listings and reviews on the site are named", c.signals.listings?.includes(s.url + "/listings/12-oak") && c.signals.reviews?.includes(s.url + "/testimonials"), JSON.stringify(c.signals));
    const lib = await import(pathToFileURL(path.join(dir, "extract-content.mjs")).href + "?t=" + Date.now()).catch((x) => ({ error: x.message }));
    let kinds = false;
    try { kinds = JSON.stringify(lib.SOURCE_KINDS) === JSON.stringify(["old site", "public profile", "form", "default"]) && lib.source("form", "intake form", "2026-12-03T00:00:00Z").kind === "form"; lib.source("guess", "x", "y"); kinds = false; } catch { /* an unknown kind must throw */ }
    ok("source: four kinds, an unknown kind is refused", kinds, lib.error || String(lib.SOURCE_KINDS));
    ok("no request left this machine", !fs.existsSync(net) || !fs.readFileSync(net, "utf8").trim(), fs.existsSync(net) ? fs.readFileSync(net, "utf8") : "");
  } finally {
    for (const s of servers) s.close();
    rmTmp(tmp);
  }
  return results;
}

export const MUTANTS = [
  { name: "robots.txt ignored", patches: [{ file: "capture-content.mjs", from: "if (!allowed(url)) {", to: "if (false) {" }], expect: [/robots.txt obeyed/] },
  { name: "a refusal does not stop the host", patches: [{ file: "capture-content.mjs", from: "const REFUSALS = [403, 429, 503];", to: "const REFUSALS = [];" }], expect: [/stop 403: exit 3/, /stop 429: nothing is asked/] },
  { name: "a bot page is saved as a page", patches: [{ file: "capture-content.mjs", from: "if (botPage(res)) refuse(", to: "if (false) refuse(" }], expect: [/stop bot page: exit 3/] },
  { name: "no gap", patches: [{ file: "capture-content.mjs", from: "if (wait > 0) await sleep(wait);", to: "" }], expect: [/gap-ms holds/] },
  { name: "tracked folders accepted", patches: [{ file: "capture-content.mjs", from: "const why = trackedPart(out);", to: "const why = null;" }], expect: [/tracked part of a git checkout is refused/] },
  { name: "the cap is silent", patches: [{ file: "capture-content.mjs", from: "`${saved} of ${log.pagesKnown} pages`", to: "`${saved} pages`" }], expect: [/N of M pages/] },
  { name: "invalid rows dropped", patches: [{ file: "extract-content.mjs", from: "content.invalid.push(", to: "void (" }], expect: [/a row that fails is listed/] },
  { name: "a role is made up", patches: [{ file: "extract-content.mjs", from: "role: person.jobTitle,", to: "role: person.jobTitle || \"Agent\"," }], expect: [/nothing invented/] },
  { name: "image rights assumed", patches: [{ file: "extract-content.mjs", from: "const RIGHTS = \"unconfirmed\";", to: "const RIGHTS = \"confirmed\";" }], expect: [/rights unconfirmed/] },
  { name: "unplaced pages become pages", patches: [{ file: "extract-content.mjs", from: "if (kind.why) {", to: "if (false) {" }], expect: [/unplaced: listing/] },
];

process.exitCode = await main({ label: "CONTENT IMPORT", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) });
