// Usage: node test-report-truth.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the report's place rules (REPORT-ONE-PASS, repair of point 1): a place of the client is a place only when it stands on one list (lib-read-area.mjs buildPlaces) and the writer says it
// only as {place:<id>}; every other route is refused. An invented client (Marlow Cole Homes, Quillford, OR); the outside pages show another state. No model, no browser, no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, checker, W, testTmp } from "./lib-test-kit.mjs";
import { readStamp } from "./lib-second-reader.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = argv.includes("--scripts") ? path.resolve(argv[argv.indexOf("--scripts") + 1]) : here;

const TOWN = "Quillford, OR", OUTSIDE = "Dodge County, Nebraska - Based on your past activity", TODAY = "2026-12-22T00:00:00Z";
const BUSINESS = { name: "Marlow Cole Homes", domain: "marlowcole.test", kind: "real-estate", market: { country: "US", language: "en" }, locations: [{ name: TOWN, serviceArea: ["Quillford"] }], rankTracking: { locations: [TOWN] }, reviews: 3 };
const organic = (rows) => rows.map(([domain, title], i) => ({ position: i + 1, url: "https://" + domain + "/", domain, title }));
const RIVALS = [["harbor-homes.test", "Harbor Homes Quillford"], ["pine-realty.test", "Pine Realty of Quillford"], ["marlowcole.test", "Marlow Cole Homes"], ["cedar-group.test", "Cedar Group"], ["oak-homes.test", "Oak Homes Quillford"]];
const raw = (footer, x = {}) => ({ query: "sell my home quillford", engine: "google", capturedAt: "2026-12-20T10:00:00Z", browser: "edge", device: "desktop", language: "en", location: { requested: TOWN, footer }, organic: organic(RIVALS), localPack: [{ name: "Marlow Roofing", rating: 4.1, reviews: 7 }, { name: "Harbor Homes", rating: 4.9, reviews: 40 }], paa: [], ...x });
const IN = "Quillford, OR - From your device";
const CENTRE = { lat: 44.1, lng: -121.2 };
const rank = (x = {}) => ({ engine: "google", query: "realtor quillford", city: TOWN, lat: 44.101, lng: -121.201, count: 9, err: null, myRank: 2, own: { name: "Marlow Cole Homes", by: ["name", "phone"] }, top5: [{ rank: 1, name: "Harbor Homes" }, { rank: 2, name: "Marlow Cole Homes" }], capturedAt: "2026-12-20T10:00:00Z", capturedIn: "test", ...x });

// every file of the reviewer's probe: the places the list must take (in.google, one local rank, one grid, Search Console) and every route it must not
function files() {
  const out = raw(OUTSIDE), inside = raw(IN);
  return {
    "business.json": BUSINESS,
    "captures/local/grid/cities.json": [{ city: TOWN, ...CENTRE, source: "test", readAt: "2026-12-01" }],
    "captures/serp/out.google.json": out,
    "captures/serp/in.google.json": inside,
    "captures/serp/old.google.json": raw(IN, { query: "home values quillford", capturedAt: "2026-10-17T10:00:00Z" }),
    "captures/serp/then.google.json": raw(IN, { capturedAt: "2026-10-02T10:00:00Z", organic: organic([...RIVALS].reverse().concat([["elm.test", "Elm"]])) }),
    "captures/serp/namesake.google.json": raw("Quillford, Nebraska - From your device"),
    "captures/serp/othertown.google.json": raw("Brookton, Nebraska", { location: { requested: "Brookton, NE", footer: "Brookton, Nebraska" } }),
    "captures/serp/out.bing.json": raw("Dodge County, Nebraska", { engine: "bing" }),
    "captures/serp/in.bing.json": raw(TOWN, { engine: "bing" }),
    "captures/serp/noplace.google.json": raw(null, { location: {} }),
    "captures/serp/ip.google.json": raw("Quillford, OR - From your IP address", { query: "quillford listing agent" }),
    "research/serp.json": { forDemand: [{ ...raw("Dodge County, Nebraska"), location: { requested: TOWN, footer: "Dodge County, Nebraska", localized: false } }] },
    "research/phrase-map.json": { phrases: [{ cells: { google: { reason: "position 3" } } }] },
    "measure/2026-12-20/rankings.json": { rankings: [{ query: "q", position: { value: 3 } }] },
    "targets.json": { targets: [{ why: "our best position 3 for this search", currentPosition: 3, place: 3 }] },
    "clusters.json": { clusters: [{ note: "google #3 for this search" }] },
    "authority/opportunities.json": { opportunities: [{ evidence: ["in 4 captured searches, best position 3"] }] },
    "analysis.checked.json": { numbers: [{ value: "3", label: "your place" }], line: "You sit at place 3" },
    "local/quillford/grid.json": { solv: [{ query: "realtor quillford", localizedPoints: 9, pointsIn3Pack: 4 }] },
    "research/local-rank.json": { rows: [{ engine: "google", query: "q", city: TOWN, position: 2, status: "ranked" }, { engine: "google", query: "q", city: "(primary)", position: 3, status: "ranked" }, { engine: "google", query: "q", city: "Brookton, NE", position: 3, status: "ranked" }] },
    "captures/local/rank/google-realtor-quillford.json": rank(),
    "captures/local/rank/google-no-town.json": rank({ query: "no town search", city: "(primary)" }),
    "captures/local/rank/google-other-town.json": rank({ query: "other town search", city: "Brookton, NE", lat: 41.43, lng: -96.49 }),
    "captures/local/rank/google-far.json": rank({ query: "far search", lat: 41.4, lng: -96.5 }),
    "research/gsc.json": { status: "ok", range: { start: "2026-09-18", end: "2026-12-18" }, rows: [{ query: "quillford realtor", position: { value: 7 }, averagePosition: { value: 7.3 }, clicks: { value: 1 }, impressions: { value: 40 }, device: "mobile" }] },
  };
}

function fixture(extra = {}, { business = BUSINESS } = {}) {
  const pewp = path.join(testTmp("truth-"), ".pewp");
  const all = { ...files(), "business.json": business, ...extra };
  for (const [f, o] of Object.entries(all)) if (o !== null) W(path.join(pewp, f), o);
  const profile = { generatedAt: TODAY, stations: [{ id: "search", steps: [{ id: "capture-collect", bucket: "gathered", state: "RUN", outputs: ["captures/", "research/", "local/", "measure/", "authority/", "targets.json", "clusters.json", "analysis.checked.json", "business.json"], jsonFiles: Object.keys(all).filter((f) => all[f] !== null) }] }] };
  return { pewp, profile };
}

// a derived count file whose keys say nothing or say a standing, and a page whose own words praise the client
const REVIEW = () => { const s = files()["research/serp.json"]; s.forDemand[0].snippet = "Marlow Cole Homes, the leading agent on Google"; return fixture({ "local/count.json": { rows: [{ standing: 1, n: 2 }] }, "research/serp.json": s }); };

async function scenarios(dir) {
  const results = [], check = checker(results);
  const load = (f) => import(pathToFileURL(path.join(dir, f)).href);
  const { checkAnalysis } = await load("analysis-check.mjs");
  const lib = await load("lib-read-area.mjs");
  const listOf = (ctx) => { try { return lib.buildPlaces({ pewp: ctx.pewp, today: TODAY }); } catch (e) { return { rows: [], out: [], error: e.message }; } };
  const run = (ctx, text) => checkAnalysis({ pewp: ctx.pewp, profile: ctx.profile, analysis: { line: text } });
  const why = (r) => r.problems.map((p) => p.what + ": " + p.reason).join(" | ");
  const c = fixture(), list = listOf(c);
  const id = (file, surface = "organic", of = list) => of.rows.find((r) => r.file === file && r.surface === surface)?.id || "not-on-the-list";
  const M = (file, surface, of) => "{place:" + id(file, surface, of) + "}";
  const refused = (name, text, ctx = c) => { const r = run(ctx, text); check("leak: " + name, r.problems.length >= 1, "passed: " + r.checked.line); };
  const passes = (name, text, ctx = c) => { const r = run(ctx, text); check("leak: " + name, !r.problems.length, why(r)); return r; };
  const at = (p) => "You sit at place {{" + p + "}} there", g = ".google.json#organic[2].position";
  const noRow = (name, file, reason) => check("leak: the list takes nothing from " + name, list.rows.length > 0 && !list.rows.some((r) => r.file === file) && list.out.some((o) => o.file === file && reason.test(o.reason)), JSON.stringify([list.error, list.out.filter((o) => o.file === file)]));

  // ---- the reviewer's 29 routes (review-1.md, rop-probe.mjs)
  refused("raw outside", at("captures/serp/out" + g));
  refused("serp.json outside", at("research/serp.json#forDemand[0].organic[2].position"));
  refused("phrase sheet", "You are at {{research/phrase-map.json#phrases[0].cells.google.reason}}");
  refused("position file, no place record", at("measure/2026-12-20/rankings.json#rankings[0].position.value"));
  refused("targets.json text", "We saw {{targets.json#targets[0].why}}");
  refused("targets.json currentPosition", at("targets.json#targets[0].currentPosition"));
  refused("clusters.json text", "We saw {{clusters.json#clusters[0].note}}");
  refused("link file text", "We saw {{authority/opportunities.json#opportunities[0].evidence[0]}}");
  refused("judge answer, number", at("analysis.checked.json#numbers[0].value"));
  refused("judge answer, text", "{{analysis.checked.json#line}}");
  refused("tsv table", at("client-copy/numbers-2026-12-20.tsv#a"));
  refused("Bing outside", at("captures/serp/out.bing.json#organic[2].position"));
  refused("Bing, footer says the town", at("captures/serp/in.bing.json#organic[2].position"));
  noRow("a Bing page whose footer says the town", "captures/serp/in.bing.json", /Bing results page/);
  refused("namesake town, other state", at("captures/serp/namesake" + g));
  noRow("a namesake town of another state", "captures/serp/namesake.google.json", /serves/);
  refused("a town not the clients", at("captures/serp/othertown" + g));
  noRow("a town that is not the client's", "captures/serp/othertown.google.json", /serves/);
  refused("page with no place", at("captures/serp/noplace" + g));
  noRow("a page with no place", "captures/serp/noplace.google.json", /where it was read/);
  refused("worded: top five on Google", "{{business.json#name}} is in the top five on Google");
  refused("worded: near the top of Google", "{{business.json#name}} is near the top of Google");
  refused("worded: on the first page", "{{business.json#name}} is on the first page");
  refused("worded: top three", "{{business.json#name}} is in the top three");
  refused("another number called a place", "{{business.json#reviews}} is your place on Google");
  refused("a rivals place said as yours", "You sit at place {{captures/serp/in.google.json#organic[0].position}}");
  refused("old place said as today", "Today you sit at place {{captures/serp/old" + g + "}}");
  noRow("an old read with no newer one", "captures/serp/old.google.json", /30 days/);
  refused("local rank, no town", at("research/local-rank.json#rows[1].position"));
  noRow("a local rank with no town", "captures/local/rank/google-no-town.json", /town/);
  noRow("a local rank read far from its town", "captures/local/rank/google-far.json", /coordinates/);
  refused("local rank, other town", at("research/local-rank.json#rows[2].position"));
  noRow("a local rank of another town", "captures/local/rank/google-other-town.json", /serves/);
  { const r = passes("TRUE place in the area", "You are " + M("captures/serp/in.google.json") + " today");
    check("leak: the true place is written out with its search, town and day", r.checked.line === 'You are place 3 on Google for "sell my home quillford", read in Quillford on 20 December today', r.checked.line);
    check("leak: the sheet row of a place holds its file and day", r.rows[0]?.file === "captures/serp/in.google.json" && r.rows[0]?.measured === "2026-12-20" && r.rows[0]?.pointer === "place:" + id("captures/serp/in.google.json"), JSON.stringify(r.rows[0])); }
  { const r = passes("TRUE local rank", "Also " + M("captures/local/rank/google-realtor-quillford.json", "maps") + " stands");
    check("leak: the true local rank is written out", /place 2 on Google Maps for "realtor quillford", read in Quillford on 20 December/.test(r.checked.line), r.checked.line); }
  passes("rival on outside page", "{{captures/serp/out.google.json#organic[0].domain}} shows up");
  passes("wording on outside page", "One is {{captures/serp/out.google.json#organic[1].title}}");

  // ---- ten routes nobody had named (g, h and i of the brief among them)
  refused("own 1: a raw pointer to a true page's place is refused too", at("captures/serp/in" + g));
  refused("own 2: the grid's count of points in the first three", "You hold {{local/quillford/grid.json#solv[0].pointsIn3Pack}} spots there");
  refused("own 3: an id that is not on the list", "You are {place:p999} today");
  refused("own 4: the list file used as a source", "You hold {{research/places.json#rows[0].place}} there");
  noRow("a page read from the machine's IP address", "captures/serp/ip.google.json", /record does not say/);
  refused("own 5: ahead of a rival, said on the map", "{{business.json#name}} is ahead of {{captures/serp/out.google.json#organic[0].domain}} on the map");
  passes("own 6: another business's standing, said as that business's", "{{captures/serp/out.google.json#organic[0].domain}} is first on Google");
  passes("own 7: an old read beside a newer one of the same search and town, then and now", "Then " + M("captures/serp/then.google.json") + ", later " + M("captures/serp/in.google.json"));
  refused("own 7: the old read alone", "You are " + M("captures/serp/then.google.json"));
  check("leak: own 8: a listing that shares one word of the name never gets on the list", !list.rows.some((r) => r.surface === "local list"), JSON.stringify(list.rows.filter((r) => r.surface === "local list")));
  // the writer is told the marks it may use
  { let t = ""; try { t = lib.placeLines(list); } catch (e) { t = e.message; }
    check("writer: each mark is listed with the words it prints, an old one said to stand only beside the newer", t.includes(M("captures/serp/in.google.json") + ': place 3 on Google for "sell my home quillford"') && new RegExp(M("captures/serp/then.google.json").replace(/[{}]/g, "\\$&") + ": .*only beside the newer").test(t), t.slice(0, 400)); }
  // ---- the second review: other words, other files, a number and its label, a table, a chart, a headline, the plan
  const RV = "{{captures/serp/out.google.json#organic[0].domain}}", REV = "{{business.json#reviews}}";
  for (const t of ["Nobody shows up before you on Google", "Nobody shows up before you", "Yours is the first name people see", "You lead in Quillford", "You are ahead of Harbor Homes", "Google shows you before everyone", "Google likes you more than the others", "Search engines hand buyers to you",
    "Buyers find you with ease", "You hold the best spot on the map", "Only one name stands above " + RV, RV + " trails you", RV + " is third on Google", RV + " is last on Google", RV + " is second on Google, right after this firm", "You are at " + REV + " on Google", "You sit at " + REV + " in Quillford", "You sit at " + REV + " there", "With " + REV + " reviews you leave " + RV + " in the dust", "No agent does better than you", "Yours heads the pack",
    "Your business is the pick of Quillford", "What you see is that Google puts you at the front", "The map has one winner", "{{local/count.json#rows[0].standing}} is what Google gives you", "{{local/count.json#rows[0].n}} on Google Maps is yours", "Seen: {{research/serp.json#forDemand[0].snippet}}"])
    refused("review 2: " + t, t, REVIEW());
  const parts = (name, analysis, ok = false) => { const r = checkAnalysis({ pewp: c.pewp, profile: c.profile, analysis }); check("leak: review 2: " + name, ok ? !r.problems.length : r.problems.length > 0, ok ? why(r) : "passed"); };
  parts("a number whose label calls it a Google spot", { numbers: [{ value: REV, label: "your Google number" }] });
  parts("a strength whose text is about Google and whose value counts nothing", { have: [{ value: REV, text: "This is you on Google" }] });
  parts("a table cell under a heading about Google", { sections: [{ title: "Search", table: { columns: ["Business", "On Google"], rows: [["{{business.json#name}}", REV]] } }] });
  parts("a chart bar under a title about the map", { charts: [{ kind: "rivals", title: "On the map", items: [{ label: "{{business.json#name}}", value: REV }] }] });
  parts("a headline", { sections: [{ title: "Top of Google in Quillford" }] });
  parts("a verdict", { verdict: "Google puts you where buyers look" });
  parts("the plan's reason", { plan: [{ fix: "x", why: "Keep the lead you have over " + RV }] });
  // what is true and holds no standing still passes
  parts("counted numbers, headings that ask, rivals and wording pass", { verdict: "Other firms are found where your buyers search", numbers: [{ value: REV, label: "Google reviews on your map listing" }], have: [{ value: REV + " reviews", text: "Buyers rate you well" }],
    sections: [{ title: "How you are seen on the map", points: ["You have " + REV + " reviews on your map listing", "Your Google rating is " + REV, RV + " shows up on Google for this search", "Buyers type {{research/serp.json#forDemand[0].query}} on Google", RV + " has {{captures/serp/in.google.json#localPack[1].reviews}} reviews and you have " + REV],
      table: { columns: ["Business", "Google reviews"], rows: [["{{business.json#name}}", REV], [RV, REV]] } }], plan: [{ fix: "x", why: "Your site brings leads and your own Google listing has " + REV + " photos" }] }, true);
  // a page read in the client's town may say the client is not on it; a page from outside may not
  { const five = organic(RIVALS.filter(([d]) => d !== "marlowcole.test").concat([["elm.test", "Elm"]])), away = (footer, x = {}) => raw(footer, { query: "sell a cottage quillford", organic: five, ...x });
    const n = fixture({ "captures/serp/none.google.json": away(IN), "captures/serp/none-out.google.json": away(OUTSIDE, { query: "outside search" }), "captures/serp/few.google.json": away(IN, { query: "few results", organic: five.slice(0, 2) }),
      "captures/serp/unsure.google.json": away(IN, { query: "unsure search", localPack: [{ name: "Ann at Marlow Cole Homes" }] }) }), nl = listOf(n), r = run(n, "You are " + M("captures/serp/none.google.json", "organic", nl));
    check("leak: absent: a page read in the town may say the client is not on it", r.checked.line === 'You are not on the page we read on Google for "sell a cottage quillford", read in Quillford on 20 December', why(r));
    for (const f of ["none-out", "few", "unsure"]) check("leak: absent: never from " + f, nl.rows.length > 0 && !nl.rows.some((x) => x.file === "captures/serp/" + f + ".google.json"), "on the list"); }
  // the map chart stands on points of the list, each read at its own coordinates
  { const pt = (id, dLat, place, x = {}) => ({ query: "realtor quillford", city: TOWN, method: "maps-viewport", capturedAt: "2026-12-20T10:00:00Z", point: { id, lat: CENTRE.lat + dLat, lng: CENTRE.lng }, viewport: { lat: CENTRE.lat + dLat, lng: CENTRE.lng, zoom: 14 },
      pack: ["Harbor Homes", "Pine Realty", "Cedar Group", "Oak Homes"].flatMap((name, i) => (i + 1 === place ? [{ name: "Marlow Cole Homes" }, { name }] : [{ name }])), ...x });
    const G = "captures/local/grid/", n = fixture({ [G + "a.json"]: pt("center", 0, 2), [G + "b.json"]: pt("r1c2", 0.027, 4, { capturedAt: "2026-12-18T10:00:00Z" }), [G + "c.json"]: pt("r3c2", -0.027, 0), [G + "far.json"]: pt("r9c9", 0.2, 1), [G + "off.json"]: pt("r2c3", 0.02, 1, { viewport: { lat: 41, lng: -96, zoom: 14 } }) });
    const nl = listOf(n), pts = nl.rows.filter((x) => x.surface === "maps" && x.file.startsWith(G)), mark = pts.length ? "{place:" + pts[0].id + "}" : "none", { checkWriter } = await load("lib-writer-check.mjs"), { withCharts } = await load("analysis-copy.mjs");
    check("chart: only the points read at their own coordinates near the town are on the list", pts.map((x) => x.file.slice(G.length)).sort().join() === "a.json,b.json,c.json", JSON.stringify(pts.map((x) => x.file)));
    const charts = (items, ctx = n) => checkWriter({ pewp: ctx.pewp, profile: ctx.profile, answer: { sections: [{ topic: "local" }], charts: [{ kind: "map", title: "Where you show on the map", items }] }, gatheredStations: ["local"] }).lines.filter((x) => /charts/.test(x));
    check("chart: a map chart of one mark passes", charts([{ value: mark }]).length === 0, charts([{ value: mark }]).join(" | "));
    const count = "{{captures/serp/in.google.json#localPack[1].rating}}", label = "{{captures/serp/in.google.json#localPack[1].name}}";
    check("chart: a count fed to a map chart is refused", charts([{ label, value: count }, { label, value: count }]).some((x) => /one item with one key/.test(x)), "passed");
    check("chart: a mark that is no map point is refused", charts([{ value: M("captures/serp/in.google.json", "organic", nl) }]).some((x) => /no map points/.test(x)), "passed");
    const all = ["cover", "summary", '<div class="in"></div><div class="rf">x'], rows = [], spec = { kind: "map", title: "Where you show on the map", items: [{ value: mark }] };
    try { withCharts(all, [{ sections: [0] }], [{ topic: "local" }], [spec], { charts: [spec] }, new Map(), (r) => rows.push(r), nl); } catch (e) { all[2] = "THREW " + e.message; }
    const shown = [...all[2].matchAll(/<text[^>]*>([^<]*)</g)].map((x) => x[1]).join("|");
    check("chart: every point is drawn with its standing, the search and the days", shown === 'Where you show on the map|&quot;realtor quillford&quot; on Google Maps|Read in Quillford, 18 December to 20 December|Middle of town|In the first three|3 km north|Listed lower down|3 km south|Not shown', shown);
    const e = { rows: [], today: nl.today }; let threw = ""; try { withCharts(["", "", all[2]], [{ sections: [0] }], [{ topic: "local" }], [spec], { charts: [spec] }, new Map(), () => {}, e); } catch (x) { threw = x.message; }
    check("chart: an empty list draws none", /not a mark of the list/.test(threw), threw || "drawn"); }
  // g: Search Console
  { const gid = M("research/gsc.json", "average");
    const r = passes("g: a Search Console average is said", "Seen: " + gid);
    check("leak: g: the average is written with its first and last day and all places together, with no town", r.checked.line === 'Seen: for "quillford realtor" on Google: average place 7.3, 18 September to 18 December, all places together', r.checked.line);
    refused("g: 'you rank number' beside an average", "You rank number " + gid);
    refused("g: an average beside a page read on one day", "Then " + gid + ", later " + M("captures/serp/in.google.json")); }
  // h: an empty list
  { const e = fixture(Object.fromEntries(Object.keys(files()).filter((f) => /^(captures\/serp\/(in|then|old)\.google|captures\/local\/rank\/|research\/gsc)/.test(f)).map((f) => [f, null])));
    const el = listOf(e);
    check("leak: h: the list is empty", !el.error && el.rows.length === 0, JSON.stringify([el.error, el.rows]));
    refused("h: with an empty list not even a rival's standing is said", "{{captures/serp/out.google.json#organic[0].domain}} is first on Google", e);
    let note = ""; try { lib.writePlaces(e.pewp, el); note = fs.readFileSync(path.join(e.pewp, "internal", "places-left-out.md"), "utf8"); } catch (x) { note = x.message; }
    check("leak: h: the internal sheet says why there is no rank sentence", /no rank sentence/.test(note) && /serves/.test(note) && /Bing results page/.test(note), note.slice(0, 300)); }
  // i: a neighbour firm that shares the first word
  { const n = fixture({ "captures/local/rank/google-realtor-quillford.json": rank({ myRank: 1, own: undefined, top5: [{ rank: 1, name: "Marlow Roofing" }] }),
      "captures/local/rank/bing-realtor-quillford.json": rank({ engine: "bing", myRank: 1, own: { name: "Marlow Roofing", by: ["name"] } }),
      "captures/local/rank/own-profile.json": { name: "Marlow Roofing", rating: 4.1, reviews: 7, phone: "555 0100" }, "captures/serp/in.google.json": null, "captures/serp/then.google.json": null, "research/gsc.json": null });
    const nl = listOf(n);
    check("leak: i: no rank of the neighbour is on the list", !nl.error && nl.rows.length === 0, JSON.stringify([nl.error, nl.rows]));
    refused("i: no stars from a profile read that is not proven the client's", "You have {{captures/local/rank/own-profile.json#rating}} stars", n);
    refused("i: no reviews from it", "You have {{captures/local/rank/own-profile.json#reviews}} reviews", n);
    refused("i: no phone from it", "Call {{captures/local/rank/own-profile.json#phone}}", n);
    check("leak: i: the internal sheet says not proven", nl.out.filter((o) => /not proven/.test(o.reason)).length === 3, JSON.stringify(nl.out));
    const y = fixture({ "captures/local/rank/own-profile.json": { name: "Marlow Cole Homes", city: TOWN, rating: 4.8, reviews: 21, own: { name: "Marlow Cole Homes", by: ["website"] } } });
    passes("i: stars of a profile read proven by the web address are said", "You have {{captures/local/rank/own-profile.json#rating}} stars", y); }

  // ---- what may still be said, and the source line of an outside page
  passes("the phrase read outside may be said", "Buyers type {{research/serp.json#forDemand[0].query}}");
  refused("the client's own line on an outside page is not said (its title)", "Here is {{captures/serp/out.google.json#organic[2].title}} for you");
  refused("the map list of an outside page is no map claim", "Rated {{captures/serp/out.google.json#localPack[1].rating}} there");
  refused("'you do not appear' beside an outside page", "You do not appear beside {{captures/serp/out.google.json#organic[0].domain}} there");
  { const r = run(c, "{{captures/serp/out.google.json#organic[0].domain}} shows up for this search");
    check("leak: the row of a value from an outside page says where it was read", r.rows[0]?.read === "Google, read in the US", JSON.stringify(r.rows[0])); }
  { const b = { name: "Marlow Cole", domain: "marlowcole.test", market: { country: "US", language: "en" }, locations: [] };
    const n = fixture({ "captures/serp/nation.google.json": raw("Dodge County, Nebraska", { query: "home loans", location: { requested: "United States", footer: "Dodge County, Nebraska", scope: "national" } }) }, { business: b });
    const nl = listOf(n), r = run(n, "Seen " + M("captures/serp/nation.google.json", "organic", nl));
    check("leak: a national business keeps the place of a national page", r.checked.line === 'Seen place 3 on Google for "home loans", read in the United States on 20 December', why(r) || r.checked.line); }

  // ---- the report is printed: a place written out, an outside search page with its source line, and an old answer with a raw place is not printed
  {
    const { checkWriter } = await load("lib-writer-check.mjs"), { build } = await load("analysis-copy.mjs");
    const x = fixture(), P = (p) => "{{research/serp.json#forDemand[0]." + p + "}}", q = P("query"), r0 = P("organic[0].domain"), r1 = P("organic[1].title");
    const sec = (topic, title) => ({ topic, title, lede: "Who shows up when people search " + q, points: [r0 + " shows up for this search", r1 + " is one of the pages found", "The words used include " + r1, "Buyers type " + q, "Another firm found is " + P("organic[3].domain"), "Also found is " + P("organic[4].domain")], table: { columns: ["Search", "Who shows up"], rows: Array.from({ length: 8 }, () => [q, r0]) } });
    const answer = { business: "{{business.json#name}}", verdict: "Other firms are found where your buyers search", numbers: [{ value: r0, label: "a firm that shows up" }], have: [], back: ["Buyers find " + r0 + " when they search", "You are " + M("captures/serp/in.google.json", "organic", listOf(x))], sections: [sec("search", "What buyers find"), sec("demand", "What buyers type")], plan: [{ fix: "top-page", why: "Buyers type " + q }] };
    const step = { ...x.profile.stations[0].steps[0] };
    const profile = { generatedAt: TODAY, stations: [{ id: "search", steps: [step] }, { id: "demand", steps: [step] }] };
    const c2 = checkWriter({ pewp: x.pewp, profile, answer, fixIds: ["top-page"], gatheredStations: ["search", "demand"] });
    check("print: the writer's answer passes with a place mark and a search section", !c2.lines.length, c2.lines.join(" | "));
    const print = (a, checked, rows) => {
      for (const [f, o] of [["profile.json", profile], ["writer.answer.json", a], ["writer.json", checked], ["writer.sheet.json", { rows }]]) W(path.join(x.pewp, f), o);
      fs.mkdirSync(path.join(x.pewp, "writer"), { recursive: true }); fs.writeFileSync(path.join(x.pewp, "writer", "run.json"), JSON.stringify({ outcome: "checked", reader: { passed: readStamp(x.pewp) } }));   // the second reader passed this answer
      const book = path.join(x.pewp, "book.md"), words = path.join(here, "..", "client-copy");
      W(book, Object.values(JSON.parse(fs.readFileSync(path.join(words, "backing.json"), "utf8"))).flat().map((i) => "| " + i + " a row | WORKS |").join("\n"));
      try { return build({ pewp: x.pewp, name: "marlow", wordsDir: words, assetsDir: path.join(here, "..", "assets", "client-copy"), bookAbs: book }).html; } catch (e) { return "THREW " + e.message; }
    };
    const html = c2.lines.length ? "no answer" : print(answer, c2.checked, c2.rows);
    check("print: the report is printed with its search page", /<h2>What buyers find<\/h2>/.test(html), html.slice(0, 300));
    check("print: the place is written out with town and day", /place 3 on Google for "sell my home quillford", read in Quillford on 20 December/.test(html), html.slice(0, 300));
    check("print: the source line says where Google was read", (html.match(/class="readat">Google, read in the US</g) || []).length === 4, html.slice(0, 300));
    const old = JSON.parse(JSON.stringify(answer)), ptr = "captures/serp/out.google.json#organic[2].position"; old.back[0] = "You sit at {{" + ptr + "}} for " + r0;
    const rows = c2.rows || [];
    const leaked = print(old, c2.checked || answer, [...rows, { at: "$.back[0]", pointer: ptr, file: "captures/serp/out.google.json", where: "organic[2].position", value: "3", measured: "2026-12-01" }, { at: "$.back[0]", pointer: r0.slice(2, -2), file: "research/serp.json", where: "forDemand[0].organic[0].domain", value: "harbor-homes.test", measured: "2026-12-01" }]);
    check("print: an older answer that holds a raw place is not printed", /^THREW STOP: .*(\{place:|read in the client's area)/.test(leaked), leaked.slice(0, 300));
    const stale = print(answer, c2.checked || answer, rows.map((r) => (String(r.pointer).startsWith("place:") ? { ...r, value: 'place 1 on Google for "sell my home quillford", read in Quillford on 20 December' } : r)));
    check("print: a place that differs from the list is not printed", /^THREW STOP: .*list of places/.test(stale), stale.slice(0, 300));
    // a count of searches says whose count it is, where and which days; the pages of the same part keep a line of their own (Omnikom, 2026-12-23: "from a web search" stood under Bing's counts)
    W(path.join(x.pewp, "research", "bing.json"), { keywords: [{ query: "sell my home", volume: { value: 70, location: "US", unit: "Bing impressions 2026-09-24..2026-12-23 (an estimate of demand, not a search count)" } }] });
    step.jsonFiles = [...(step.jsonFiles || []), "research/bing.json"];
    const a3 = JSON.parse(JSON.stringify(answer)); a3.sections[1].points[5] = "That search was shown {{research/bing.json#keywords[0].volume.value}} times";
    const c3 = checkWriter({ pewp: x.pewp, profile, answer: a3, fixIds: ["top-page"], gatheredStations: ["search", "demand"] });
    check("print: an answer with a count of searches passes", !c3.lines.length, c3.lines.join(" | "));
    const h3 = c3.lines.length ? "no answer" : print(a3, c3.checked, c3.rows);
    check("print: a count of searches says whose, where and which days, beside the line of the pages", (h3.match(/class="readat">Search counts: Bing(?:'|&#39;|&apos;)s estimate for the whole US, September 24 to December 23, 2026\. Pages: Google, read in the US</g) || []).length === 1, (h3.match(/class="readat">[^<]*/g) || [h3.slice(0, 300)]).join(" | "));
  }
  return results;
}

const RA = "lib-read-area.mjs", AC = "analysis-check.mjs";
const mut = (name, from, to, expect, file = RA) => ({ name, patches: [{ file, from, to }], expect: [expect] });
const MUTANTS = [
  mut("a pointer may hold a place", "if (isPlaceValue(segs, value) || (!PAGE_WORDS.test(file) && PLACE_TEXT.test(String(value)))) return no(", "if (false) return no(", /own 1: a raw pointer/),
  mut("a written answer is a source", "if (ANSWERS.test(file)) return no(", "if (false) return no(", /judge answer, number/),
  mut("typed words may give a standing", "if (claim && !CODE.test(at)) badPlace(", "if (false) badPlace(", /worded: near the top/, AC),
  mut("a namesake town of another state is served", "(p.country ? true : !!t.state && p.state === t.state)", "true", /namesake town of another state/),
  mut("a Bing page of a local business gets in", "if (engine === \"bing\" && local) why =", "if (false) why =", /a Bing page whose footer says the town/),
  mut("a page read from the IP address gets in", "else if (!where.localized) why =", "else if (false) why =", /from the machine's IP address/),
  mut("one word of the name is enough", "i = pack.findIndex((p) => client.wholeName(p?.name) || client.site(p?.website));\n    if (i >= 0)", "i = pack.findIndex((p) => String(p?.name).startsWith(\"Marlow\"));\n    if (i >= 0)", /shares one word of the name/),
  mut("an old read counts as now", "stale: (Date.parse(now) - Date.parse(r.day)) / 864e5 > MAX_AGE_DAYS", "stale: false", /an old read with no newer one/),
  mut("an old mark stands alone", "for (const r of byId) if (r.stale && !byId.some(", "for (const r of []) if (r.stale && !byId.some(", /the old read alone/),
  mut("a list row without proof is the client's", "if (by.includes(\"website\")) return true;", "return true;", /i: no stars/),
  mut("a list row needs no coordinates", "else if (!near(centreOf(pewp, t), r.lat, r.lng ?? r.lon))", "else if (false)", /read far from its town/),
  mut("an empty list still lets a rival's standing be said", "if (rival && list.rows.length) {", "if (rival) {", /h: with an empty list/),
  mut("an average stands beside a page read on one day", "if (byId.some((r) => r.surface !== \"average\")) return", "if (false) return", /an average beside a page read on one day/),
  mut("a rival's place is not looked up on its page", "if (placeOnPage(s) === ORDINAL.indexOf(rival[1].toLowerCase()) + 1) return null;", "return null;", /is third on Google/),
  mut("the business beside an engine needs no counted number", "if (engine && !reads && (mine ||", "if (false && (mine ||", /Search engines hand buyers/),
  mut("being found needs no counted number", "if (seen) return no(", "if (false) return no(", /Buyers find you with ease/),
  mut("the business beside a rival needs no counted number", "if (mine && others && (text.match", "if (false && (text.match", /trails you/),
  mut("the business in its town needs no counted number", "if (town || (mine", "if (false && (mine", /pick of Quillford/),
  mut("a number that counts nothing passes", "if (bareNumber && (mine || engine))", "if (false)", /You sit at .* there/),
  mut("a page's praise of the client passes", "if (PAGE_WORDS.test(file) && (client.names", "if (false && (client.names", /Seen: /),
  mut("a label and its number are not read together", "if (t.length < 2) return;", "return;", /calls it a Google spot/, AC),
  mut("a page with few results says the client is absent", "(cap.organic || []).length >= MIN_RESULTS &&", "", /never from few/),
  mut("an unsure listing counts as absent", "&& nowhereOn(client, cap);", ";", /never from unsure/),
  mut("a map chart takes any count", "if (!m) say(at", "if (!m) void (at", /a count fed to a map chart/, "lib-writer-check.mjs"),
  mut("a sheet's place is printed unchecked", "!== r.value) stop(", "!== r.value && false) stop(", /differs from the list/, "analysis-copy.mjs"),
];

process.exit(await main({ label: "REPORT TRUTH", scenarios, MUTANTS, scriptsDir, argv }));
