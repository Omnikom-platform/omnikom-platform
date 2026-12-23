// Usage: node test-plan-site-file.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--write-example]
// Proof of plan/site.json (lib-plan-site-file.mjs, chain-4 and chain-6 of 2026-12-23): the business's own live pages stay in the plan at their own address, every distinct fact has one home with a
// source a person can open, a search the business has a page for goes to that page, a new page with too few facts of its own is left out by name, and the signing step follows the same rule.
// An invented chimney business with 8 live pages that repeat three facts, on a copy of the plan fixture. No network, no browser. --write-example writes fixtures/plan-rows/example-site.json.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, J, W, mkTmp, rmTmp } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), FIX = path.join(here, "..", "fixtures"), EXAMPLE = path.join(FIX, "plan-rows", "example-site.json");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2), scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
process.env.PEWP_PROFILE_INPUTS ??= path.resolve(here, "..", "schemas", "profile-inputs.json"); process.env.PEWP_INDUSTRIES_DIR ??= path.resolve(here, "..", "rules", "industries"); process.env.PEWP_RULES_DIR ??= path.resolve(here, "..", "rules");
const REPORT = "Every sweep ends with a written report and photos of your flue.", PRICE = "A standard sweep costs $189 and there is no trip fee.", BACK = "If smoke comes back within 12 months, we return and fix it free of charge.", SAME = [REPORT, PRICE, BACK];
const CROWN = ["We rebuild cracked chimney crowns with poured concrete.", "A crown rebuild takes one day and costs from $650.", "Our crown repair work is covered for 10 years."];
const LINER = ["We fit stainless steel chimney liners in 2 sizes.", "A new liner is cut to your flue within 5 days.", "Our liner repair work is covered for 15 years."];
const page = (h1, ps, title = h1 + " | Invented Flues") => ({ title, h1, ps });
const LIVE = {
  "/": page("Clean flues, safe fires.", ["Invented Flues sweeps and repairs chimneys in Springfield.", ...SAME, "Book your sweep today."]),
  "/about": page("About us", ["Ann Example founded Invented Flues in 2009.", "Our team of 4 is certified and insured.", ...SAME]),
  "/pricing": page("Plain prices", [...SAME, "An inspection with a camera costs $95."]),
  "/how-it-works": page("How it works", ["First we lay sheets, then we sweep from the roof down.", ...SAME]),
  "/guarantee": page("Our promise. In writing.", [...SAME]),
  "/chimney-repair": page("Chimney repair", ["We repair brick, mortar and flashing on every chimney.", ...CROWN, ...LINER.slice(0, 2), ...SAME, "What does a crown do?"]),
  "/contact": page("Contact", ["Call (555) 010-0100 to talk to us."]),
  "/privacy": page("Privacy policy", ["We keep your request for 24 months and then delete it."]),
};
const GROUPS = [["c-repair", "chimney repair springfield"], ["c-cost", "chimney sweep cost springfield"], ["c-cost2", "chimney sweep prices springfield"], ["c-crown", "chimney crown repair"], ["c-liner", "chimney liner repair"], ["c-none", "gutter guards"]];
const html = (p) => "<!doctype html><html><head><title>" + p.title + "</title><meta name=\"description\" content=\"About " + p.h1.toLowerCase() + "\"></head><body><header><nav><a href=\"/\">Home</a></nav></header><main><h1>" + p.h1 + "</h1>" + p.ps.map((x) => (x.endsWith("?") ? "<h2>" + x + "</h2>" : "<p>" + x.replace(/&/g, "&amp;") + "</p>")).join("") + "<form><p>We store what you send for 9 days.</p></form></main><footer><p>Invented Flues, 1 Example Street. <a href=\"tel:+15550100100\">Call</a></p></footer></body></html>";

export function makeRun(root, { live = LIVE, groups = GROUPS, business = {}, kept = groups.filter(([id]) => id !== "c-none").map(([, q]) => q) } = {}) {
  const pewp = path.join(root, ".pewp"); fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true }); fs.rmSync(path.join(pewp, "plan"), { recursive: true, force: true });
  const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((c) => c.targetPage === "new") || t.clusters[1];
  t.clusters = groups.map(([id, q], i) => ({ ...base, id, primaryQuery: q, queries: [q], secondaryQueries: [], targetPage: "new", priority: 9 - i, intent: /springfield/.test(q) ? "local" : "commercial", winningFormat: "service page", location: /springfield/.test(q) ? "Springfield, IL" : null, requiredEntities: [], requiredTerms: [], questions: id === "c-crown" ? ["How long does a chimney crown last?"] : [], volume: { value: 0, source: "invented", fetchedAt: "2026-10-20", cacheFile: null } }));
  W(path.join(pewp, "targets.json"), t);
  const b = { ...J(path.join(pewp, "business.json")), name: "Invented Flues", domain: "invented-flues.test", kind: "chimney sweep", industry: "general", offer: "Chimney sweeping and repair", services: ["chimney sweeping", "chimney repair"], audience: "home owners", competitors: [], phone: null, ...business };
  b.existing = { ...b.existing, socials: [] }; b.locations = [{ name: "Springfield, IL", address: "1 Example Street, Springfield, IL 62701", ["service" + "Area"]: ["Springfield, IL"] }]; delete b.rankTracking; delete b.credentials;
  W(path.join(pewp, "business.json"), b);
  W(path.join(pewp, "research", "phrases-checked.json"), { kept: kept.map((phrase) => ({ phrase })), notMeasured: [] });
  for (const f of ["research/phrases-dropped.json", "research/autocomplete.json", "phrases.json", "research/serp.json"]) fs.rmSync(path.join(pewp, f), { force: true });
  const snap = path.join(root, "snapshots", "2026-12-20"), rows = Object.entries(live).map(([p, x]) => ({ p, x, slug: p === "/" ? "home" : p.slice(1).replace(/\//g, "__") }));
  for (const { x, slug } of rows) { const h = html(x), d = path.join(snap, "pages", slug); W(path.join(d, "head.html"), h.slice(h.indexOf("<head>"), h.indexOf("</head>") + 7)); W(path.join(d, "body.html"), h.slice(h.indexOf("<body>"))); }
  if (rows.length) W(path.join(snap, "_site.json"), { finishedAt: "2026-12-20T10:00:00Z", pages: rows.map(({ p, slug }) => ({ slug, url: "https://invented-flues.test" + p, finalUrl: "https://invented-flues.test" + p, status: 200 })) });
  return pewp;
}
export function plan(dir, pewp, extra = []) {
  const r = spawnSync(process.execPath, [path.join(dir, "plan-site.mjs"), pewp, ...PLAN_FLAGS, ...extra], { encoding: "utf8", timeout: 170000 }), f = (x) => path.join(pewp, "plan", x), js = (x) => (fs.existsSync(f(x)) ? J(f(x)) : null);
  return { code: r.status, out: (r.stdout || "") + (r.stderr || ""), last: String(r.stdout || "").trim().split("\n").pop(), site: js("site.json"), sm: js("sitemap.json"), rows: js("pages.json"), menu: js("menu.json"), sum: fs.existsSync(f("summary.md")) ? fs.readFileSync(f("summary.md"), "utf8") : "", dir: path.join(pewp, "plan"), pewp };
}
// the example both teams read: a home page, one hub, two pages under it, about and contact
const SIX = { "/": LIVE["/"], "/about": LIVE["/about"], "/contact": LIVE["/contact"], "/chimney-repair": page("Chimney repair", ["We repair brick, mortar and flashing on every chimney.", ...CROWN, ...LINER, "What does a crown do?"]) };
const SIX_GROUPS = [["c-repair", "chimney repair"], ["c-crown", "chimney crown repair"], ["c-liner", "chimney liner repair"]];

async function scenarios(dir) {
  const R = [], check = checker(R), tmp = mkTmp("plan-site-file");
  try {
    const a = plan(dir, makeRun(path.join(tmp, "a"))), P = a.site?.pages || [], at = (p) => P.find((x) => x.address === p), every = P.flatMap((p) => p.facts.map((f) => ({ ...f, page: p.address }))), all = every.filter((f) => f.own), also = every.filter((f) => !f.own);
    check("file: the plan step writes plan/site.json, exit 0, with the pages of the plan and no other, under the ids and addresses of plan/pages.json", a.code === 0 && P.length > 0 && JSON.stringify(P.map((p) => [p.id, p.address]).sort()) === JSON.stringify((a.rows?.rows || []).map((r) => [r.id, r.page.address]).sort()) && JSON.stringify(P.map((p) => p.address).sort()) === JSON.stringify((a.sm?.pages || []).map((p) => p.path).sort()) && a.site.planId === a.rows.planId, a.code + " " + a.out.slice(-600) + JSON.stringify([P.map((p) => p.id + p.address), a.rows?.rows?.map((r) => r.id + r.page.address)]));
    const KEYS = "address,audience,facts,green,h1,id,kept,kind,links,metaDescription,note,parent,questions,role,search,service,title,town";
    check("file: every row holds every field of the agreed shape, and the business block too", P.every((p) => Object.keys(p).sort().join() === KEYS) && Object.keys(a.site?.business || {}).sort().join() === "address,brand,email,hours,legal,name,phone,pictures,services,social,towns,trade" && a.site.business.trade.words === "chimney sweep" && a.site.business.towns[0]?.name === "Springfield" && a.site.business.services.some((s) => s.name === "chimney repair"), JSON.stringify([Object.keys(P[0] || {}).sort().join(), a.site?.business]).slice(0, 900));
    check("own pages: all 8 live pages stand in the plan at their own address, marked kept, with their own title when no search took them", Object.keys(LIVE).every((p) => at(p === "/" ? "/" : p + "/")?.kept === true) && at("/guarantee/")?.title === "Our promise. In writing. | Invented Flues", JSON.stringify(P.map((p) => [p.address, p.kept, p.title])));
    check("one home: each of the three facts that all pages repeat stands once in the whole file: the price on pricing, the return on the guarantee", SAME.every((s) => all.filter((f) => f.text === s).length === 1) && all.find((f) => f.text === PRICE)?.page === "/pricing/" && all.find((f) => f.text === BACK)?.page === "/guarantee/", JSON.stringify(all.filter((f) => SAME.includes(f.text)).map((f) => [f.page, f.text])));
    const words = (u) => { const p = new URL(u).pathname, x = LIVE[p] || LIVE[p.replace(/\/$/, "")]; return x ? x.ps.join(" ") : ""; };
    check("sources: every fact stands word for word on the page its source names, with a date; nothing from the form, the menu, the foot or the privacy text is a fact", all.length >= 10 && all.every((f) => (f.page === "/" && f.source.file === "business.json") || (f.source.url && f.source.date === "2026-12-20" && words(f.source.url).includes(f.text))) && !all.some((f) => /9 days|Example Street|24 months/.test(f.text)), JSON.stringify(all.map((f) => [f.text, f.source])).slice(0, 900));
    check("named too: a kept page may name a fact it says today though its home is another page, marked own false, six at most; a new page never", also.length > 0 && also.every((f) => at(f.page).kept && words("https://x.test" + f.page).includes(f.text) && all.some((g) => g.text === f.text && g.page !== f.page)) && P.every((p) => p.facts.filter((f) => !f.own).length <= 6), JSON.stringify(also.map((f) => [f.page, f.text])));
    check("kept: home, about, how it works and guarantee hold a fact each; contact and privacy hold none", ["/", "/about/", "/how-it-works/", "/guarantee/"].every((p) => at(p)?.facts.some((f) => f.own)) && at("/contact/")?.facts.length === 0 && at("/privacy/")?.facts.length === 0, JSON.stringify(P.map((p) => [p.address, p.facts.length])));
    check("links: a page that said a fact links to the page where it stands now (home to the prices)", at("/")?.links.some((l) => l.to === at("/pricing/")?.id && l.words) && at("/about/")?.links.some((l) => l.to === at("/guarantee/")?.id && l.words === "our guarantee"), JSON.stringify([at("/")?.links, at("/about/")?.links]));
    check("searches: a search the business has a page for is that page's: repair is /chimney-repair/, cost is /pricing/, and a second search for prices joins it", at("/chimney-repair/")?.search.phrase === "chimney repair springfield" && at("/pricing/")?.search.phrase === "chimney sweep cost springfield" && at("/pricing/")?.search.others.includes("chimney sweep prices springfield") && a.sm.merged.some((m) => m.id === "c-cost2" && m.into === "c-cost" && m.intoPath === "/pricing/"), JSON.stringify([P.map((p) => [p.address, p.search]), a.sm?.merged]));
    check("searches: no two pages share a main search, and each has one with its source; a page no search took is searched by name (about Invented Flues, how Invented Flues works)", new Set(P.map((p) => p.search.phrase.toLowerCase())).size === P.length && P.every((p) => p.search.phrase && p.search.source) && at("/about/")?.search.phrase === "about Invented Flues" && at("/how-it-works/")?.search.phrase === "how Invented Flues works" && at("/")?.search.phrase === "Invented Flues", JSON.stringify(P.map((p) => [p.address, p.search.phrase])));
    check("new pages: the crown page has its three facts and the question people ask; without the floor the liner page stays with two", at("/chimney-crown-repair/")?.kept === false && at("/chimney-crown-repair/").facts.length >= 3 && at("/chimney-crown-repair/").questions[0]?.text === "How long does a chimney crown last?" && at("/chimney-liner-repair/")?.facts.length === 2, JSON.stringify(P.filter((p) => !p.kept).map((p) => [p.address, p.facts.map((f) => f.text)])));

    const b = plan(dir, makeRun(path.join(tmp, "b")), ["--own-facts"]), gone = "/chimney-liner-repair/", left = b.sm?.leftOut?.find((x) => x.id === "c-liner");
    check("floor: with --own-facts the page with two facts leaves by name and reason, out of the plan, the menu, the briefs, pages.json and site.json; its facts go to a page that stays", b.code === 0 && /2 fact\(s\) of its own.*needs 3/.test(left?.reason || "") && ![b.sm?.pages, b.site?.pages, b.menu?.items].some((l) => JSON.stringify(l).includes(gone)) && !fs.existsSync(path.join(b.dir, "briefs", "chimney-liner-repair.md")) && b.rows.leftOut.some((l) => l.search.phrase === "chimney liner repair") && b.sum.includes("chimney liner repair") && b.site.pages.flatMap((p) => p.facts).filter((f) => f.own && /liner/.test(f.text)).length === 2, JSON.stringify([left, b.site?.pages.map((p) => [p.address, p.facts.length])]) + b.out.slice(-300));
    const signer = await import(pathToFileURL(path.join(dir, "sign-by-rule.mjs")).href), judged = b.site ? signer.judgePlan(b.sm, b.site, J(path.join(b.pewp, "business.json")), 60) : { notSigned: ["no file"] };
    check("signing: the rule signs every page of that plan, the 8 kept ones too", judged.notSigned.length === 0 && judged.signed.size === b.site.pages.length, JSON.stringify(judged.notSigned));
    const thinPage = structuredClone(b.site || { pages: [] }), np = thinPage.pages.find((p) => !p.kept) || { facts: [] }; np.facts = np.facts.slice(0, 2);
    const kp = thinPage.pages.find((p) => p.address === "/guarantee/") || {}; kp.facts = [];
    const j2 = !b.site ? ["no file"] : signer.judgePlan(b.sm, thinPage, J(path.join(b.pewp, "business.json")), 60).notSigned.map((x) => x.name).sort();
    check("signing: a new page with two facts and a kept page with none are not signed", JSON.stringify(j2) === JSON.stringify(["/chimney-crown-repair/", "/guarantee/"]), JSON.stringify(j2));
    const dg = await import(pathToFileURL(path.join(dir, "lib-plan-digest.mjs")).href), sf = path.join(b.dir, "site.json"), clean = dg.digestProblems(b.dir).length; if (b.site) fs.appendFileSync(sf, " ");
    check("digest: the plan's digest covers site.json: one changed byte breaks the signature", clean === 0 && dg.digestProblems(b.dir).some((x) => /site\.json: changed/.test(x)), clean + " " + dg.digestProblems(b.dir).join());

    const GONE = "/chimney-liner-repair/", refused = signer.judgePlan(a.sm, a.site, J(path.join(a.pewp, "business.json")), 60); signer.cutPlan(a.dir, a.sm, a.site, refused);
    const still = fs.readdirSync(a.dir, { recursive: true }).map(String).filter((f) => !/summary\.md$/.test(f) && fs.statSync(path.join(a.dir, f)).isFile()).filter((f) => { const t = fs.readFileSync(path.join(a.dir, f), "utf8"); return (/sitemap\.json$/.test(f) ? JSON.stringify({ ...JSON.parse(t), notSigned: 0, leftOut: 0 }) : t).includes(GONE); });
    check("cut: a page the rule does not sign leaves every plan file that names it (menu, work list, off-site list, briefs, links), and the digest is right again", JSON.stringify(refused.notSigned.map((x) => x.name)) === JSON.stringify([GONE]) && JSON.stringify(a.menu).includes(GONE) && still.length === 0 && dg.digestProblems(a.dir).length === 0, JSON.stringify([refused.notSigned, still, dg.digestProblems(a.dir)]));

    const lib = await import(pathToFileURL(path.join(dir, "lib-plan-site-file.mjs")).href), says = lib.statementsOf({ sentences: lib.sentencesOf("<main><h1>Sweeps</h1><p>We sweep from the roof down.</p><h2>Basic sweep</h2><p><b>$189</b><span>per flue</span></p><h2>What is included</h2><ul><li>Written report</li><li>Photos of the flue</li><li>Clean room</li></ul><h2>Do you sweep gas flues?</h2><p>Yes.</p><p>We sweep gas and oil flues.</p><a>Book now</a><p>No setup fees.</p><p>Breathe easy.</p><p>It takes one hour.</p></main>") }).map((x) => x.text);
    check("reader: a short line keeps its label, a list its heading, an answer its question; a slogan, a button and a line that leans on the one before are no facts", JSON.stringify(says) === JSON.stringify(["We sweep from the roof down.", "Basic sweep: $189 per flue", "What is included: Written report; Photos of the flue; Clean room.", "Do you sweep gas flues? Yes. We sweep gas and oil flues.", "No setup fees."]), JSON.stringify(says));
    const L = (p, h1, body) => ({ path: p, url: "https://invented-flues.test" + p, date: "2026-12-20", title: h1, h1, description: "", purpose: lib.purposeOf(p), sentences: lib.sentencesOf("<main><h1>" + h1 + "</h1>" + body + "</main>"), headings: [], questions: ["How much is a sweep?"], contacts: {} });
    const QA = "<h2>How much is a sweep?</h2><p>A sweep costs $189.</p>", biz = { name: "Invented Flues", industry: "general", offer: "Chimney repair", kind: "chimney sweep", services: [], locations: [] }, HOME = () => ({ path: "/", kind: "home", cluster: null, isNew: false });
    const two = lib.settle({ business: biz, pages: [HOME()], live: [L("/pricing/", "Prices", "<p>An inspection costs $95 per flue.</p>" + QA), L("/faq/", "Questions", QA)], chosen: { merged: [] } }).pages, on = (p) => { const x = two.find((y) => y.path === p); return [x?.facts.filter((f) => /^How much/.test(f.text)).length, x?.own?.questions.length]; };
    check("answers: a question with its answer that two pages hold stands on the questions page; the other page no longer asks it", JSON.stringify([on("/faq/"), on("/pricing/")]) === "[[1,1],[0,0]]", JSON.stringify([on("/faq/"), on("/pricing/")]));
    const goes = (industry, offer, q, live, location = null) => lib.settle({ business: { ...biz, industry, offer }, pages: [HOME(), { path: "/new-page/", kind: "money", isNew: true, cluster: { id: "c", primaryQuery: q, location } }], live, chosen: { merged: [] }, places: [{ city: "Springfield", state: "IL" }] }).pages.find((x) => x.cluster).path;
    const went = [goes("real-estate-agent", "Homes", "homes for sale springfield", [L("/homes-for-sale/", "Find yours", "")], "Springfield, IL"), goes("general", "Chimney repair", "chimney crown repair", [L("/stone-work/", "Chimney crown repair", "")]), goes("general", "Chimney repair", "gutter guards", [L("/stone-work/", "Chimney crown repair", "")])];
    check("searches: in every trade a search takes the live page whose address or heading holds its words before a new page is made", JSON.stringify(went) === JSON.stringify(["/homes-for-sale/", "/stone-work/", "/new-page/"]), JSON.stringify(went));

    const c = plan(dir, makeRun(path.join(tmp, "c"), { live: { ...LIVE, "/": page("Clean flues, safe fires.", ["Book your sweep today."]) }, kept: [], groups: [["c-none", "gutter guards"], ["c-none2", "gutter covers"]] }), ["--own-facts", "--as-step"]);
    check("no data: with no search that data supports, the plan is the business's own 8 pages and ends PARTIAL with the missing searches named", c.code === 0 && /^PARTIAL: .*own 8 pages/.test(c.last) && /^search: gutter guards$/m.test(c.out) && c.site?.pages.length === 8, c.code + " " + c.out.slice(-700));
    const home = c.site?.pages.find((p) => p.address === "/"), signedC = c.site ? signer.judgePlan(c.sm, c.site, J(path.join(c.pewp, "business.json")), 60).signed : new Set();
    check("home: its first facts are the record's own words (what, for whom, where), its search is the business's name, and the rule signs it though its live page says nothing", home?.search.phrase === "Invented Flues" && home.search.source === "the client's record" && signedC.has("/") && home.facts.slice(0, 4).every((f) => f.own && f.source.file === "business.json")
      && JSON.stringify(home.facts.slice(0, 4).map((f) => f.text)) === JSON.stringify(["What Invented Flues does: Chimney sweeping and repair.", "Services of Invented Flues: chimney sweeping; chimney repair.", "Who Invented Flues serves: home owners.", "Where Invented Flues works: Springfield, IL."]), JSON.stringify([home, [...signedC]]).slice(0, 1200));
    const d = plan(dir, makeRun(path.join(tmp, "d"), { kept: [], live: {}, groups: [["c-none", "gutter guards"], ["c-none2", "gutter covers"]] }), ["--own-facts", "--as-step"]);
    check("no data: with no live page either it stops as before, BLOCKED, nothing written", d.code === 3 && /^BLOCKED: /.test(d.last) && !d.site, d.code + " " + d.last);

    const e = plan(dir, makeRun(path.join(tmp, "e"), { live: SIX, groups: SIX_GROUPS }), ["--own-facts"]), text = JSON.stringify(e.site, null, 1) + "\n";
    if (argv.includes("--write-example") && dir === here) W(EXAMPLE, text);
    check("example: fixtures/plan-rows/example-site.json is what the program writes: home, a hub, two pages under it, about, contact", e.site?.pages.length === 6 && e.site.pages.filter((p) => p.role === "hub").length === 1 && e.site.pages.filter((p) => p.parent === e.site.pages.find((x) => x.role === "hub").id).length === 2 && fs.existsSync(EXAMPLE) && fs.readFileSync(EXAMPLE, "utf8").replace(/\r\n/g, "\n") === text, JSON.stringify(e.site?.pages.map((p) => [p.address, p.role, p.facts.length])) + e.out.slice(-300));
  } finally { rmTmp(tmp); }
  return R;
}

const SF = "lib-plan-site-file.mjs";
const MUTANTS = [
  { name: "a live page no search took is dropped", patches: [{ file: SF, from: "let list = [...pages, ...own]", to: "let list = [...pages]" }], expect: [/^own pages/] },
  { name: "a fact stands on every page that says it", patches: [{ file: SF, from: "if (known) known.at.add(p.path); else out.push(f);", to: "out.push(f);" }], expect: [/^one home/] },
  { name: "the form speaks for the business", patches: [{ file: SF, from: "nav|footer|form|iframe|blockquote", to: "nav|footer|iframe|blockquote" }], expect: [/^sources/] },
  { name: "a new page needs no facts", patches: [{ file: SF, from: "if (!floor) break;", to: "break;" }], expect: [/^floor/] },
  { name: "a search never goes to a live page", patches: [{ file: SF, from: "for (const pg of [...pages].filter((p) => p.isNew && p.cluster)", to: "for (const pg of [].filter((p) => p.isNew && p.cluster)" }], expect: [/^searches: a search the business/] },
  { name: "two pages may share a main search", patches: [{ file: SF, from: "used.add(one.toLowerCase()); return", to: "return" }, { file: SF, from: "about: (b) => [\"about \" + b, ", to: "about: (b) => [b, " }], expect: [/^searches: no two/] },
  { name: "the signing step keeps its own count", patches: [{ file: "sign-by-rule.mjs", from: "need = r ? factsNeeded(r) : few ? 2 : 3", to: "need = few ? 2 : 3" }], expect: [/^signing: the rule signs/] },
  { name: "the home page forgets the record", patches: [{ file: SF, from: "const facts = [...recordFacts(business, { places, audience, date: day }), ...factsOf(live", to: "const facts = [...factsOf(live" }], expect: [/^home/] },
  { name: "an answer loses its question", patches: [{ file: SF, from: "out.push({ text: s.text + \" \" + says.join(\" \"), say", to: "out.push({ text: says.join(\" \"), say" }], expect: [/^reader/, /^answers/] },
  { name: "the menu keeps a page that is not signed", patches: [{ file: "sign-by-rule.mjs", from: "change(\"menu.json\", (d) =>", to: "change(\"menu-gone.json\", (d) =>" }], expect: [/^cut/] },
  { name: "no page of the business's own saves a plan without data", patches: [{ file: "plan-site.mjs", from: "if (thin) chosen.blocked = null;", to: "" }], expect: [/^no data: with no search/] },
];
if (isMain(import.meta.url)) {
if (argv.includes("--help")) { console.log("usage: node test-plan-site-file.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>] [--write-example]"); process.exit(0); }
process.exit(await main({ label: "PLAN SITE FILE", scenarios, MUTANTS, scriptsDir, argv }));
}
