// Usage: node test-plan-worth.mjs [--scripts <dir>] [--no-mutants] [--mutant <part of a name>]
// Test of the page plan's use of the worth check (job PHRASE-WORTH part 3, brief points 4, 5, 6, 8, 10 and the "Part 3" parts): who is on the held
// results page (win), what the plan does with each judgment and the order of the pages, one showing not being enough, the age of the evidence and the
// pages the client already has. Every business, town and firm here is invented; the portals named are public sites. No network, no browser, no model.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, testTmp } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, "..", "fixtures");
const { PLAN_FLAGS } = await import(pathToFileURL(path.join(FIX, "build-fixtures.mjs")).href);
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const W = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, ""));
const TODAY = "2026-12-23";
const org = (...d) => d.map((domain) => ({ domain, url: "https://www." + domain + "/x", title: "A result" }));
const CAP = (query, domains, o = {}) => ({ query, engine: "google", capturedAt: "2026-12-20T10:00:00Z", organic: org(...domains), ...o });
// a town phrase of an invented client; the town decides the cluster's location
const G = (id, primaryQuery, o = {}) => ({ id, primaryQuery, location: /oakton/.test(primaryQuery) ? "Oakton, CA" : /brookby/.test(primaryQuery) ? "Brookby, CA" : /elmford/.test(primaryQuery) ? "Elmford, CA" : /fresno/.test(primaryQuery) ? "Fresno, CA" : /tucson/.test(primaryQuery) ? "Tucson, CA" : null, ...(/ (elmford|oakton|brookby|fresno|tucson) /.test(primaryQuery + " ") ? {} : { intent: "commercial" }), ...o });
const SELL = "sell my house elmford ca", AGENT = "realtor in oakton ca", VALUE = "home value elmford ca", FEW = "home value oakton ca", CASH = "we buy houses elmford ca",
  FAST = "sell my house fast oakton ca", JOB = "real estate agent jobs elmford ca", WIDE = "sell my house", EQUAL_E = "sell my house brookby ca", OLD_PAGE = "realtor in elmford ca";
const GROUPS = [G("c-wide", WIDE), G("c-value", VALUE), G("c-agent", AGENT), G("c-sell", SELL), G("c-few", FEW), G("c-cash", CASH), G("c-fast", FAST), G("c-job", JOB),
  G("c-brook", EQUAL_E), G("c-gone", OLD_PAGE, { targetPage: "/old-agent-page/" })];
const SHOWN = [[WIDE, 900], [VALUE, 60], [FEW, 10], [CASH, 200], [FAST, 80], [JOB, 90], [EQUAL_E, 55], [OLD_PAGE, 70]];
const CAPTURES = [
  CAP(SELL, ["zillow.com", "pinestead-homes.test", "harbor-keys.test", "vale-and-co.test", "realtor.com"]),
  CAP(AGENT, ["zillow.com", "compass.com", "pinestead-homes.test", "yelp.com"], { capturedAt: "2026-10-01T10:00:00Z" }),
];
const TOWNS = ["Elmford", "Oakton", "Brookby"];
const AUTH = { results: [{ domain: "larkfield.test", role: "target", linkingDomains: 1 }, { domain: "pinestead-homes.test", role: "competitor", linkingDomains: 12, harmonicPos: 4411 }] };

async function scenarios(dir) {
  const R = [];
  const check = checker(R);
  const tmp = testTmp("planworth-");
  const node = (script, args) => spawnSync(process.execPath, [path.join(dir, script), ...args], { encoding: "utf8", timeout: 120000 });
  const mod = (f) => import(pathToFileURL(path.join(dir, f)).href);

  // ---- (1) who can win: the judgment of one held results page ----
  let W1 = null;
  try { W1 = await mod("lib-plan-worth.mjs"); } catch (e) { check("A0: lib-plan-worth.mjs loads", false, e.message); }
  if (W1) {
    const lists = W1.siteLists(path.join(dir, ".."), J(path.join(dir, "..", "rules", "industries", "real-estate-agent.json")));
    const win = (domains, o = {}, extra = {}) => W1.winOf(domains === null ? null : CAP("q", domains, o), { lists, own: "larkfield.test", ...extra });
    const open = win(["zillow.com", "pinestead-homes.test", "harbor-keys.test", "compass.com", "vale-and-co.test", "realtor.com"], {}, { authority: AUTH });
    const narrow = win(["zillow.com", "compass.com", "pinestead-homes.test", "larkfield.test", "m.yelp.com", "cityofoakton.gov"]);
    const closed = win(["zillow.com", "redfin.com", "coldwellbanker.com", "www.realtor.com"]);
    check("A1: three small local firms on the first page: open", open.value === "open", JSON.stringify(open));
    check("A2: one small firm: narrow; the client's own site, a public body and a portal's phone address are no small firm", narrow.value === "narrow" && /pinestead-homes\.test/.test(narrow.reason) && !/larkfield\.test|cityofoakton|m\.yelp/.test(narrow.reason.split(";")[0]), JSON.stringify(narrow));
    check("A3: only portals, brands and big brokerages: closed", closed.value === "closed", JSON.stringify(closed));
    check("A4: who is there is said by name, with the date and where it was read", /pinestead-homes\.test/.test(open.reason) && /zillow\.com/.test(open.reason) && /compass\.com/.test(open.reason) && open.date === "2026-12-20" && open.source === "Google results page, 20 December 2026", JSON.stringify(open));
    check("A5: the small firms' links beside the client's own, and a missing one is said", /pinestead-homes\.test 12/.test(open.reason) && /harbor-keys\.test not measured/.test(open.reason) && /own site: 1\b/.test(open.reason), open.reason);
    check("A6: never a rank and never a percent", [open, narrow, closed].every((x) => !/%|percent|position|rank|4411|#\s*\d/i.test(x.reason)), JSON.stringify([open, narrow, closed]));
    const wall = win(["zillow.com"], { robotCheck: true }), none = win(null);
    check("A7: a held page that could not be read is unknown", wall.value === "unknown" && !!wall.reason, JSON.stringify(wall));
    check("A8: no results page held: no judgment, 'not checked yet'", none.value === null && none.reason === "not checked yet" && none.date === null && none.source === null, JSON.stringify(none));
    check("A9: only the first ten results count", win(["zillow.com", "redfin.com", "realtor.com", "yelp.com", "trulia.com", "homes.com", "movoto.com", "compass.com", "remax.com", "century21.com", "pinestead-homes.test"]).value === "closed", "eleventh counted");
  }

  // ---- the plan itself ----
  const mk = (name, { groups = GROUPS, towns = TOWNS, business = {}, captures = CAPTURES, shown = SHOWN, suggestions = [SELL, AGENT], worth = true, snapshot = null, existing = null, rows = null } = {}) => {
    const run = path.join(tmp, name), pewp = path.join(run, ".pewp");
    fs.cpSync(path.join(FIX, "pewp"), pewp, { recursive: true });
    for (const d of ["plan", "research", "measure", "captures", "approved"]) fs.rmSync(path.join(pewp, d), { recursive: true, force: true });
    for (const f of ["business-read.json", "plan-ids.json", "authority.json", "phrases.json"]) fs.rmSync(path.join(pewp, f), { force: true });
    const t = J(path.join(pewp, "targets.json")), base = t.clusters.find((c) => c.targetPage === "new") || t.clusters[1];
    t.clusters = groups.map((g) => ({ ...base, queries: [g.primaryQuery], targetPage: "new", priority: 5, intent: "local", winningFormat: "city landing page", requiredEntities: [], questions: [],
      volume: { value: 0, source: "fixture (invented)", fetchedAt: "2026-12-20", cacheFile: null }, ...g }));
    W(path.join(pewp, "targets.json"), t);
    const b = J(path.join(pewp, "business.json"));
    Object.assign(b, { name: "Larkfield Homes Group", domain: "larkfield.test", industry: "real-estate-agent", offer: "residential home buying and selling, listing agent, free home valuation", services: ["home selling", "home buying", "home valuation"],
      notOffer: "not a cash home buyer, not a property manager", audience: "home buyers and sellers", competitors: [], ...business });
    b.locations = [{ name: "Main office", address: "1 Main St, Elmford, CA 95000", ["service" + "Area"]: towns }];
    delete b.rankTracking;
    W(path.join(pewp, "business.json"), b);
    W(path.join(pewp, "approved", "business.json"), b);
    W(path.join(pewp, "research", "autocomplete.json"), { rows: suggestions.map((suggestion) => ({ suggestion })) });
    W(path.join(pewp, "research", "serp.json"), { captures });
    W(path.join(pewp, "authority.json"), AUTH);
    W(path.join(pewp, "measure", "2026-12-22", "query-date-device.json"), { dimensions: ["query", "date", "device"], range: { endDate: "2026-12-21" },
      rows: rows || shown.map(([q, n]) => ({ keys: [q, "2026-12-10", "MOBILE"], impressions: n, clicks: 0 })) });
    if (snapshot) W(path.join(run, "snapshots", "2026-12-20", "_site.json"), { finishedAt: "2026-12-20T00:00:00Z", pages: snapshot.map((p) => ({ url: "https://larkfield.test" + p, finalUrl: "https://larkfield.test" + p, status: 200, slug: p.replace(/\//g, "") || "home" })) });
    if (existing) W(path.join(pewp, "research", "existing.json"), existing);
    let pw = null;
    if (worth) pw = node("phrase-worth.mjs", [pewp, "--no-model"]);
    const r = node("plan-site.mjs", [pewp, ...PLAN_FLAGS.filter((f, i, a) => f !== "--today" && a[i - 1] !== "--today"), "--today", TODAY]);
    const rd = (f) => (fs.existsSync(path.join(pewp, "plan", f)) ? fs.readFileSync(path.join(pewp, "plan", f), "utf8") : "");
    const sm = rd("sitemap.json") ? JSON.parse(rd("sitemap.json")) : null;
    const pageOf = (id) => sm?.pages.find((p) => p.cluster === id);
    return { pewp, r, pw, out: (r.stdout || "") + (r.stderr || "") + (pw ? pw.stdout + pw.stderr : ""), sm, sum: rd("summary.md"), rd, pageOf, left: (id) => sm?.leftOut?.find((x) => x.id === id),
      order: sm ? sm.pages.map((p) => p.cluster).filter(Boolean) : [] };
  };
  const a = mk("a");
  const said = () => a.r.status + " " + a.out.slice(0, 900) + " | pages " + a.order.join(",") + " | left " + JSON.stringify(a.sm?.leftOut);

  // ---- (2) what the plan does with no / maybe / partner / not a client, and the order ----
  check("B1: a 'no' makes no page and is listed as not offered", a.r.status === 0 && !a.pageOf("c-cash") && a.left("c-cash")?.kind === "not offered", said());
  check("B2: a 'maybe' people search for is planned as a draft, marked, behind every yes, and stands on the owner's list", !a.left("c-fast") && /\S/.test(a.pageOf("c-fast")?.draft || "") && a.order.at(-1) === "c-fast" && !a.pageOf("c-sell")?.draft && /Your answer needed[^\n]*\n+(\* [^\n]*\n)*\* [^\n]*sell my house fast/i.test(a.sum) && /^\* \/sell-my-house-fast[^\n]*draft: your answer needed/m.test(a.sum), said() + "\n" + a.sum);
  check("B3: a job search is not a client: no page", !a.pageOf("c-job") && a.left("c-job")?.kind === "not a client", said());
  const partner = mk("partner", { business: { related: [{ relation: "partner", name: "Quickoffer Buyers", domain: null, sells: ["cash buyer"] }] } });
  check("B4: with a partner that buys homes the same search is listed apart and makes no page", !partner.pageOf("c-cash") && partner.left("c-cash")?.kind === "partner business" && /partner business[^\n]*\n+(\* [^\n]*\n)*\* [^\n]*we buy houses elmford/i.test(partner.sum), partner.r.status + " " + JSON.stringify(partner.sm?.leftOut) + "\n" + partner.sum);
  const sheet = a.rd("pages.json") ? JSON.parse(a.rd("pages.json")) : { rows: [], leftOut: [] }, rowFor = (q) => sheet.rows.find((r) => r.search.phrase === q), lineFor = (q) => sheet.leftOut.find((r) => r.search.phrase === q);
  check("H1: the rows the person reads carry the three judgments, a maybe is not green, and a no says why", rowFor(SELL)?.sells.value === "yes" && rowFor(SELL).win.value === "open" && rowFor(FAST)?.sells.value === "maybe" && rowFor(FAST).green === false && lineFor(CASH)?.kind === "not offered" && lineFor(JOB)?.kind === "not a client", JSON.stringify([rowFor(SELL), rowFor(FAST), lineFor(CASH), lineFor(JOB)]));
  const at = (id) => a.order.indexOf(id);
  check("B5: nearness first (now before choosing, also with a harder place), then the place to win (open before not checked)", at("c-agent") >= 0 && at("c-agent") < at("c-sell") && at("c-sell") < at("c-value"), a.order.join(","));
  check("B6: a town phrase stands before one that names no town, whatever its showings", at("c-brook") >= 0 && at("c-wide") >= 0 && at("c-brook") < at("c-wide"), a.order.join(","));
  const table = a.sum.split("\n").find((l) => l.startsWith("* /") && /sells /.test(l) && /sell-my-house-elmford/.test(l)) || "";
  check("B7: the three judgments are printed side by side, each with its reason, and no single score", /sells yes \(.+\)/.test(table) && /how near choosing \(.+\)/.test(table) && /can win open \(.+\)/.test(table) && !/score/i.test(table), table || a.sum);
  const J3 = a.pageOf("c-sell")?.judged;
  check("B8: the plan holds three values, each with reason, source and date, and nothing sums them", !!J3 && ["sells", "near", "win"].every((k) => J3[k] && "value" in J3[k] && J3[k].reason && J3[k].source && "date" in J3[k]) && Object.keys(J3).join() === "sells,near,win", JSON.stringify(J3));
  const pri = a.sm ? JSON.parse(a.rd("priorities.json")).items.filter((x) => x.kind === "page" && !x.id.startsWith("support-")).map((x) => x.id) : [];
  check("B9: the priority list is in the same order", pri.slice(0, 3).join() === a.order.slice(0, 3).join() && pri.indexOf("c-brook") < pri.indexOf("c-wide"), pri.join(",") + " / " + a.order.join(","));
  const lib = W1?.loadWorth ? W1.loadWorth(a.pewp, { today: TODAY }) : null;
  const three = lib ? lib.judge([SELL]) : null, not = lib ? lib.judge(["llama trekking elmford ca"]) : null;
  check("B10: one function gives the three judgments of a page; a search nobody judged is 'not checked yet'", three?.sells.value === "yes" && three.near.value === "choosing" && three.win.value === "open" && not?.sells.value === null && not.sells.reason === "not checked yet" && not.near.value === null && not.win.value === null, JSON.stringify([three, not]));
  const equal = mk("equal", { groups: [G("c-e", SELL), G("c-b", EQUAL_E)], captures: [], suggestions: [SELL, EQUAL_E], shown: [[SELL, 70], [EQUAL_E, 55]] });
  const paid = mk("paid", { groups: [G("c-e", SELL), G("c-b", EQUAL_E)], captures: [], suggestions: [SELL, EQUAL_E], shown: [[SELL, 70], [EQUAL_E, 55]], business: { topEarner: { area: "Brookby", by: "owner", at: "2026-12-01" } } });
  check("B11: empty worth order: two equal pages stand by demand and the plan says not asked yet; filled: it orders them", equal.order.join() === "c-e,c-b" && /What earns the most: not asked yet/.test(equal.sum) && paid.order.join() === "c-b,c-e", equal.order.join() + " / " + paid.order.join() + "\n" + equal.out.slice(0, 500));

  // ---- (3) too few people seen searching ----
  check("C1: one search with 10 showings, no suggestion and no results page carries no page", !a.pageOf("c-few") && /^too few people seen searching/i.test(a.left("c-few")?.reason || ""), said());
  check("C2: 60 showings of the need in the town carry it", !!a.pageOf("c-value"), said());
  const two = mk("two", { groups: [G("c-v1", VALUE), G("c-s", SELL)], shown: [[VALUE, 30], ["home valuation elmford ca", 25], [SELL, 1]] });
  check("C3: the showings of one need in one town are counted together", !!two.pageOf("c-v1"), two.r.status + " " + JSON.stringify(two.sm?.leftOut) + two.out.slice(0, 500));
  check("C4: a suggestion or a held results page carries a page with hardly any showings", !!two.pageOf("c-s"), JSON.stringify(two.sm?.leftOut));
  // the same count town after town, all on desktop, day after day: nobody searching (lib-machine-showings)
  const places = ["fresno", "tucson", "spokane", "reno", "boise"]; // real towns: the automated-showings rule reads places by the gazetteer
  const robot = places.flatMap((town) => Array.from({ length: 20 }, (_, d) => ({ keys: ["home value " + town + " ca", "2026-12-" + String(d + 1).padStart(2, "0"), "DESKTOP"], impressions: 3, clicks: 0 })));
  const auto = mk("auto", { towns: ["Fresno", "Tucson", "Spokane", "Reno", "Boise"], groups: [G("c-v1", "home value fresno ca"), G("c-s", "sell my house fresno ca"), G("c-b", "sell my house tucson ca")], captures: [], suggestions: ["sell my house fresno ca", "sell my house tucson ca"], rows: robot });
  check("C5: showings that look automated carry no page", auto.r.status === 0 && !auto.pageOf("c-v1") && /^too few people seen searching/i.test(auto.left("c-v1")?.reason || ""), auto.r.status + " " + auto.order.join() + " " + JSON.stringify(auto.sm?.leftOut) + auto.out.slice(0, 500));

  // ---- (4) how old the evidence is ----
  const head = a.sum.split("\n").slice(0, 8).join("\n");
  check("D1: the plan's first lines say how many pages need a fresh read before the owner signs", /1 of 2 pages that rest on a results page need a fresh read before you sign/.test(head), head);
  check("D2: only the old page is marked, with its date", a.pageOf("c-agent")?.oldResultsPage === "2026-10-01" && !a.pageOf("c-sell")?.oldResultsPage && /\/realtor-in-oakton[^\n]*old: results page of 1 October 2026/.test(a.sum) && !/\/sell-my-house-elmford[^\n]*old: results page/.test(a.sum), JSON.stringify([a.pageOf("c-agent")?.oldResultsPage]) + "\n" + a.sum);

  // ---- (5) the pages the client already has ----
  const have = mk("have", { snapshot: ["/", "/sell/elmford/", "/sell/oakton/", "/home-valuation/elmford/", "/contact/"], existing: { pages: [{ url: "https://larkfield.test/old-agent-page/" }] } });
  check("E1: a planned page that exists is an order to improve it, at its address", have.pageOf("c-sell")?.path === "/sell/elmford/" && have.pageOf("c-sell").isNew === false && have.pageOf("c-value")?.path === "/home-valuation/elmford/" && have.pageOf("c-value").isNew === false, have.r.status + " " + JSON.stringify(have.sm?.pages.map((p) => [p.cluster, p.path, p.isNew])) + have.out.slice(0, 500));
  check("E2: a page of another town or need stays new", have.pageOf("c-agent")?.isNew === true && have.pageOf("c-brook")?.isNew === true && have.pageOf("c-wide")?.isNew === true, JSON.stringify(have.sm?.pages.map((p) => [p.cluster, p.path, p.isNew])));
  check("E3: an address only the old list holds is not a page she has: the newest snapshot decides", have.pageOf("c-gone")?.isNew === true && have.pageOf("c-gone").path !== "/old-agent-page/", JSON.stringify(have.pageOf("c-gone")));
  check("E4: the plan says how many pages she has already, a draft on a page she has among them", /3 pages of the plan are pages you have already/.test(have.sum) && have.pageOf("c-fast")?.path === "/sell/oakton/" && !!have.pageOf("c-fast").draft, have.sum);

  // ---- (7) another trade: a chimney sweep in two towns, no list of services, no trade file of its own ----
  const SWEEP = { name: "Rookery Flue Care", industry: "general", kind: "chimney-sweep", offer: "chimney sweeping and chimney inspection for homes", services: [], notOffer: "no masonry rebuilding", audience: "homeowners", audiences: undefined };
  const flue = [G("c-s1", "chimney sweep elmford ca"), G("c-s2", "chimney sweep oakton ca"), G("c-i1", "chimney inspection elmford ca"), G("c-m1", "masonry rebuilding elmford ca")];
  const sweep = mk("sweep", { groups: flue, towns: ["Elmford", "Oakton"], business: SWEEP, captures: [], shown: [], suggestions: [] });
  const told = (x) => x.r.status + " " + x.order.join() + " " + JSON.stringify(x.sm?.leftOut) + " " + x.out.slice(0, 900) + "\n" + x.sum.slice(0, 1500);
  check("G1: nothing was measured: the plan is not empty, each page is kept and says its demand is not checked yet", sweep.r.status === 0 && ["c-s1", "c-s2", "c-i1"].every((id) => sweep.pageOf(id)?.demand === "not checked yet") && /not checked yet[^\n]*how many people search/.test(sweep.sum), told(sweep));
  check("G2: what the record says it does not sell is still no page", sweep.r.status === 0 && !sweep.pageOf("c-m1") && sweep.left("c-m1")?.kind === "not offered", told(sweep));
  const seen = mk("sweepseen", { groups: flue, towns: ["Elmford", "Oakton"], business: SWEEP, captures: [], shown: [["chimney sweep elmford ca", 80]], suggestions: ["chimney inspection elmford ca"], snapshot: ["/", "/chimney-sweep/elmford/", "/contact/"] });
  check("G3: once people's searches were read, a search nobody makes is left out and the others stand", seen.r.status === 0 && !!seen.pageOf("c-s1") && !!seen.pageOf("c-i1") && !seen.pageOf("c-s2") && /^too few/.test(seen.left("c-s2")?.reason || "") && !seen.pageOf("c-s1").demand, told(seen));
  check("G4: a page the client has for a need no table knows is improved, not built twice", seen.pageOf("c-s1")?.path === "/chimney-sweep/elmford/" && seen.pageOf("c-s1").isNew === false && seen.pageOf("c-i1")?.isNew === true, JSON.stringify(seen.sm?.pages.map((p) => [p.cluster, p.path, p.isNew])));
  const generic = mk("sweepgeneric", { groups: flue, towns: ["Elmford", "Oakton"], business: SWEEP, captures: [], shown: [["chimney sweep elmford ca", 3]], suggestions: ["chimney sweep near me", "chimney sweep cost"] });
  check("G6: suggestions that name no town, and a few showings, are no proof that nobody in the town searches", generic.pageOf("c-s1")?.demand === "not checked yet" && generic.pageOf("c-s2")?.demand === "not checked yet", told(generic));
  if (W1) {
    const lists = W1.siteLists(path.join(dir, ".."), J(path.join(dir, "..", "rules", "industries", "general.json")));
    const w = (d) => W1.winOf(CAP("q", d), { lists, own: "rookery.test" });
    const mixed = w(["yelp.com", "bigbrand.test", "otherbrand.test", "thirdbrand.test"]);
    check("G5: a trade with no list of its big names: a site is never called a small local firm; only known portals is closed", mixed.value === "unknown" && !/small local firm/.test(mixed.reason) && /bigbrand\.test/.test(mixed.reason) && w(["yelp.com"]).value === "closed", JSON.stringify([mixed, w(["yelp.com"])]));
  }

  // ---- (6) the fallback ----
  const bare = mk("bare", { groups: [G("c-sell", SELL), G("c-cash", CASH)], worth: false, suggestions: [SELL, CASH] });
  check("F1: with no worth check the plan stands as before and says so for each phrase", bare.r.status === 0 && !!bare.pageOf("c-cash") && /fallback/.test(bare.sum) && bare.sum.split("\n").some((l) => l.includes(CASH) && /fallback/.test(l)), bare.r.status + " " + bare.out.slice(0, 500) + bare.sum);
  return R;
}

const M = (name, file, from, to, expect) => ({ name, patches: [{ file, from, to }], expect: [expect] });
const L = "lib-plan-worth.mjs";
const P = "lib-plan-data.mjs";
const MUTANTS = [
  M("two small firms are already open", L, "small.length >= OPEN_FIRMS ?", "small.length >= 2 ?", /^A[29]:/),
  M("a big brokerage counts as a small firm", L, "const small = hosts.filter((h) => !brokers.includes(h) && ", "const small = hosts.filter((h) => ", /^A3:/),
  M("a missing results page is called unknown", L, "if (!capture) return NOT_CHECKED();", 'if (!capture) return { value: "unknown", reason: "", source: null, date: null };', /^A8:/),
  M("a no is planned after all", L, 'if (r.sells.value === "no") return no("not offered", r.sells.reason);', "", /^B1:/),
  M("the rows the person reads lose the judgments", "plan-site.mjs", ", judged: pg.judged })", " })", /^H1:/),
  M("a maybe is not marked as a draft", L, "if (drafts.has(c.id)) pg.draft = drafts.get(c.id);", "", /^B2:/),
  M("not checked yet counts as nobody searches", L, 'if (!demandRead(g.primaryQuery)) { unread.add(g.id); return carry("demand not checked yet"); }', "", /^G1:/),
  M("a trade with no list of big names calls every site a small firm", L, "if (small.length && lists.complete === false)", "if (false)", /^G5:/),
  M("a page for a need no table knows is built twice", L, "(!!want.known || (!!want.need && have.need === want.need))", "!!want.known", /^G4:/),
  M("a partner's business makes our page", L, 'if (r.sells.value === "no, partner") return no("partner business", r.sells.reason);', "", /^B4:/),
  M("the place to win comes before nearness", L, "near < 0 ? NEARS.length : near, WINS[pg.judged.win.value] ?? 2,", "WINS[pg.judged.win.value] ?? 2, near < 0 ? NEARS.length : near,", /^B5:/),
  M("a search with no town outranks a town search", L, "readOne(c.primaryQuery).town.length ? 0 : 1,", "0,", /^B6:/),
  M("the client's worth order is not read", L, "-earns(phrases),", "0,", /^B11:/),
  M("one showing is enough", L, "export const MIN_SHOWINGS = 50,", "export const MIN_SHOWINGS = 1,", /^C1:/),
  M("a carried page still needs the old data rules", P, "d.support = [worth.carry];", "d.support = [];", /^C2:/),
  M("an old results page is not marked", L, "> freshDays;", "> 9999;", /^D[12]:/),
  M("the old list still says what she has", L, 'if (c.targetPage !== "new" && !paths.includes(normPath(c.targetPage))) c.targetPage = "new";', "", /^E3:/),
  M("a page she has is planned as new", L, "if (!first) { g.existingAt = at; taken.set(at, g); continue; }", "if (!first) continue;", /^E1:/),
  M("an unjudged plan does not say so", L, "searched.filter((x) => !present || x.judged.sells.value === null)", "searched.filter((x) => present && x.judged.sells.value === null)", /^F1:/),
];
process.exit(await main({ label: "PLAN WORTH", scenarios, MUTANTS, scriptsDir, argv }));
