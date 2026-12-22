// Usage: node test-town-census.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of TOWN-FACTS slice 2: lib-town-census.mjs and town-facts-census.mjs turn the towns of the page plan into the Census's own places and their
// facts, one request per state, written through the store of lib-town-facts.mjs beside the imported ones; the REAL gate GT-009 reads the result. Made-up towns and figures only; a local server answers in the API's shape (CENSUS_API_BASE, loopback only, is the test hook),
// so the live API answer is UNPROVEN here. The checkFair import is the writer's own fair-housing word list (from the real tree, also for a mutant copy).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { serve, runner, walk, J, W, testTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const KEY = "k3y-made-up-0123456789abcdef";
// a mutant copy of scripts/ has no factory/ above it: the writer's word list is named here for it
process.env.PEWP_FAIR ??= path.join(here, "..", "..", "..", "factory", "gen", "writer", "checks.mjs");
const TODAY = "2026-12-22";
const FIXTURE = J(path.join(here, "fixtures", "census-acs5-made-up.json"));

// the tables a town page may hold; everything about who lives there is refused (race, origin, language, religion, age, sex, household size, income)
const ALLOWED_TABLES = ["B01003", "B08301", "B08303", "B25001", "B25002", "B25003", "B25024", "B25035", "B25064", "B25077", "B25088", "B25103"];
const REFUSED_TABLES = ["B01001", "B01002", "B02", "B03", "B04", "B05", "B09", "B10", "B11", "B12", "B13", "B14", "B16", "B17", "B18", "B19", "B20", "B21", "B22", "B23", "B24",
  "B25007", "B25009", "B25010", "B25011", "B25115", "B25116", "B25118", "B25119", "B25120", "B26", "B27", "B28", "B29", "B99"];

const HEAD = FIXTURE[0];
const rowOf = (name, state, place, over = {}) => HEAD.map((h) => (h === "NAME" ? name : h === "state" ? state : h === "place" ? place : h in over ? over[h] : FIXTURE[1][HEAD.indexOf(h)]));
const OHIO = [HEAD, ...FIXTURE.slice(1),
  rowOf("Quillfield city, Ohio", "39", "10002", { B25077_001E: "321000" }),
  rowOf("Twin Ford city, Ohio", "39", "10003"), rowOf("Twin Ford village, Ohio", "39", "10004"),
  rowOf("Piñon Mesa CDP, Ohio", "39", "10005"),
  rowOf("Marrow metropolitan government (balance), Ohio", "39", "10006"),
  rowOf("Kansas City city, Ohio", "39", "10007"),
];
const TEXAS = [HEAD, rowOf("Quillfield city, Texas", "48", "20002", { B25077_001E: "222100" })];
const COUNTIES = "STATE|STATEFP|COUNTYFP|COUNTYNAME|PLACEFP|PLACENS|PLACENAME|TYPE|CLASSFP|FUNCSTAT\n" +
  "OH|39|001|Tallow County|10003|1|Twin Ford city|INCORPORATED PLACE|C1|A\nOH|39|003|Ember County|10004|2|Twin Ford village|INCORPORATED PLACE|C1|A\n";

async function scenarios(dir) {
  const results = [], check = checker(results);
  const load = async (f) => { try { return await import(pathToFileURL(path.join(dir, f)).href + "?t=" + Math.random()); } catch (e) { check("load: " + f + " loads", false, e.message); return null; } };
  const F = await load("lib-town-facts.mjs"), L = await load("lib-town-census.mjs");
  const { checkFair } = await import(pathToFileURL(process.env.PEWP_FAIR).href);
  const tryIt = (f) => { try { return f(); } catch (e) { return { thrown: e.message }; } };

  if (L && F) {
    const near = (x, raw, moe) => x && x.raw === raw && Math.abs(x.moe - moe) < 0.005, S = F.shareFigure || (() => null);
    // by hand: 657 +-40 of 1,000 +-50: root(40^2 - (0.657 x 50)^2) = root(1600 - 1079.1) = 22.82, of 1,000 = 2.28 points
    check("share margin: one part, worked by hand", near(S([1000, 50], [[657, 40]]), 65.7, 2.28), JSON.stringify(S([1000, 50], [[657, 40]])));
    // by hand: 300 +-30 and 100 +-40 = 400 +-50 (root of 900 + 1600), of 1,000 +-0 = 5.00 points
    check("share margin: the margins of several parts are squared, added and rooted", near(S([1000, 0], [[300, 30], [100, 40]]), 40, 5), JSON.stringify(S([1000, 0], [[300, 30], [100, 40]])));
    // by hand: 900 +-10 of 1,000 +-50: 100 - 2025 is negative, so the Census adds: root(2125) = 46.10, of 1,000 = 4.61 points
    check("share margin: a negative root is added instead", near(S([1000, 50], [[900, 10]]), 90, 4.61), JSON.stringify(S([1000, 50], [[900, 10]])));
    const oh = tryIt(() => L.readRows(OHIO)), tx = tryIt(() => L.readRows(TEXAS));
    const m = (town, st, rows = oh, county, counties) => tryIt(() => L.matchTown(town, st, rows, county, counties)) || {};
    const a = m("Quillfield", "OH"), b = m("Quillfield", "Texas", tx);
    check("match: one town name in two states, each gets its own code", a.row?.place === "10002" && a.row?.state === "39" && b.row?.place === "20002" && b.row?.state === "48", JSON.stringify([a, b]));
    check("match: the official name is kept, with its type", a.official === "Quillfield city, Ohio", JSON.stringify(a));
    check("match: a row of another state is never taken", !m("Quillfield", "TX", oh).row && !m("Quillfield", "", oh).row && /state/.test(m("Quillfield", "", oh).why), JSON.stringify(m("Quillfield", "TX", oh)));
    const two = m("Twin Ford", "OH");
    check("match: two places of one name in one state are left out and listed", !two.row && /2 places/.test(two.why), JSON.stringify(two));
    const list = tryIt(() => L.parseCounties(COUNTIES));
    check("match: with the county and a county list, the county decides", m("Twin Ford", "OH", oh, "Ember County", list).row?.place === "10004" && m("Twin Ford", "OH", oh, "Tallow", list).row?.place === "10003", JSON.stringify(m("Twin Ford", "OH", oh, "Ember County", list)));
    check("match: a county with no county list held, or a county that decides nothing, is left out", !m("Twin Ford", "OH", oh, "Ember County").row && !m("Twin Ford", "OH", oh, "Nowhere", list).row, JSON.stringify(m("Twin Ford", "OH", oh, "Ember County")));
    check("match: no row is left out, never the nearest name", !m("Quill", "OH").row && !m("Quillfields", "OH").row && /no place/.test(m("Quill", "OH").why), JSON.stringify(m("Quill", "OH")));
    check("match: 'Kansas City city' keeps its name and 'Kansas' matches nothing", m("Kansas City", "OH").row?.place === "10007" && !m("Kansas", "OH").row, JSON.stringify([m("Kansas City", "OH"), m("Kansas", "OH")]));
    check("match: an accent matches, either way", m("Pinon Mesa", "OH").row?.place === "10005" && m("piñon mesa", "oh").row?.place === "10005", JSON.stringify(m("Pinon Mesa", "OH")));
    const bal = m("Marrow", "OH");
    check("match: a merged city-county '(balance)' row is listed for a person, not taken", !bal.row && /balance/.test(bal.why), JSON.stringify(bal));

    const vars = L.VARS || [];
    check("guard: at most 50 variables in one query, NAME included", vars.length > 0 && vars.length + 1 <= 50, vars.length);
    check("guard: the query holds no table about who lives there", vars.length > 0 && vars.every((v) => ALLOWED_TABLES.includes(v.split("_")[0]) && !REFUSED_TABLES.some((t) => v.startsWith(t))), vars.join(","));
    check("guard: the population table is the total only", vars.filter((v) => v.startsWith("B01")).join() === "B01003_001E,B01003_001M", vars.join(","));
    check("guard: every figure is asked with its margin", vars.length > 0 && vars.every((v) => vars.includes(v.slice(0, -1) + "E") && vars.includes(v.slice(0, -1) + "M")), vars.join(","));

    // ---- the figures of one made-up town (the fixture's first row) ----
    const row = tryIt(() => L.readRows(FIXTURE))?.[0] || {};
    const opt = { town: "Marrow Creek", date: "2026-12-20", url: "https://api.census.gov/data/2024/acs/acs5?get=NAME", file: "cache/census-acs5/made-up.json", today: TODAY };
    const facts = (over = {}) => tryIt(() => L.factsOf({ ...row, ...over }, opt)) || {};
    const r = facts(), by = (x, id) => (x.facts || []).find((f) => f.id === id);
    const want = { acsHomeValue: "$412,500", propertyTax: "$4,310", ownerCost: "$2,450 a month", medianGrossRent: "$1,625 a month", ownerOccPct: "65.7%", singleDetachedPct: "71.5%", medianYearBuilt: "1988", housingUnits: "5,200 homes",
      vacancyRatePct: "4.0%", commuteUnder30minPct: "55.0%", commute60minPlusPct: "12.5%", droveAlonePct: "60.0%", transitPct: "5.4%", workFromHomePct: "21.2%", population: "12,840 people" };
    check("facts: fifteen facts, in the order that helps a buyer or seller, with the printed values", JSON.stringify((r.facts || []).map((f) => [f.id, f.value])) === JSON.stringify(Object.entries(want)), JSON.stringify((r.facts || []).map((f) => [f.id, f.value])));
    check("facts: every fact has the brief's shape, the source line and the Census sentence", (r.facts || []).length > 0 && r.facts.every((f) => ["id", "label", "value", "raw", "unit", "scope", "period", "date", "source", "url", "licence", "notice", "text"].every((k) => f[k] !== undefined && f[k] !== "") &&
      f.scope === "town" && f.period === "2020-2024" && f.date === "2026-12-20" && f.importedFrom === "cache/census-acs5/made-up.json" && f.sourceId === "census-acs5-" + f.source.slice(-6).toLowerCase() && /^Source: U\.S\. Census Bureau, 2020-2024 American Community Survey 5-year estimates, table B\d{5}$/.test(f.source) &&
      f.notice === "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau."), JSON.stringify(r.facts?.[0]));
    check("facts: every text is one plain sentence with the town and the value in it, and passes the writer's fair-housing words", (r.facts || []).length > 0 && r.facts.every((f) => f.text.includes(f.value) && f.text.includes("Marrow Creek") && f.text.endsWith(".") && checkFair(f.label + ". " + f.text).length === 0), JSON.stringify(r.facts?.map((f) => f.text)));
    check("facts: the label is the one of the store's table", (r.facts || []).length > 0 && r.facts.every((f) => f.label === F.FIELDS[f.id].label), JSON.stringify((r.facts || []).map((f) => f.label)));
    check("facts: the home value is the owners' own estimate, never called a sale price", /owners' own estimate/i.test(by(r, "acsHomeValue")?.label || "") && /^Owners in Marrow Creek put/.test(by(r, "acsHomeValue")?.text || "") && !/sale price|sold/i.test((by(r, "acsHomeValue")?.label || "x sold") + (by(r, "acsHomeValue")?.text || "")), JSON.stringify(by(r, "acsHomeValue")));
    check("facts: raw is the number", by(r, "acsHomeValue")?.raw === 412500 && by(r, "ownerOccPct")?.raw === 65.7 && by(r, "medianYearBuilt")?.raw === 1988, JSON.stringify(by(r, "ownerOccPct")));

    const cap = facts({ B25077_001E: "2000001", B25077_001M: "-333333333", B25103_001E: "10001", B25088_002E: "4001", B25064_001E: "3501", B25064_001M: null });
    check("capped: a capped figure prints 'or more' and is marked", by(cap, "acsHomeValue")?.value === "$2,000,000 or more" && by(cap, "acsHomeValue").capped === true && by(cap, "acsHomeValue").raw === 2000000 && by(cap, "propertyTax")?.value === "$10,000 or more" && by(cap, "ownerCost")?.value === "$4,000 or more a month" && by(cap, "medianGrossRent")?.value === "$3,500 or more a month", JSON.stringify([by(cap, "acsHomeValue"), by(cap, "propertyTax"), by(cap, "ownerCost"), by(cap, "medianGrossRent")]));
    check("capped: a figure above the Census cap stops (the cap reading is wrong)", /cap/.test(facts({ B25064_001E: "3600" }).thrown || ""), JSON.stringify(facts({ B25064_001E: "3600" }).thrown));
    const why = (x, id) => (x.leftOut || []).find((l) => l.id === id)?.why || "";
    const miss = facts({ B25077_001E: null, B25103_001E: "-666666666", B25064_001E: "-666666666.0", B08301_010E: null });
    check("missing: a null or negative special value is left out and said why", !by(miss, "acsHomeValue") && why(miss, "acsHomeValue") === "no estimate" && !by(miss, "propertyTax") && why(miss, "propertyTax") === "special value" && why(miss, "medianGrossRent") === "special value" && !by(miss, "transitPct") && why(miss, "transitPct") === "no estimate", JSON.stringify(miss.leftOut));
    const wide = facts({ B25077_001M: "137501", B25103_001M: "1436", B25064_001M: "-222222222", B25088_002M: "-333333333" });
    check("margin: a margin over a third of the estimate leaves the fact out, one at or under it stays", !by(wide, "acsHomeValue") && why(wide, "acsHomeValue") === "margin of error over a third" && !!by(wide, "propertyTax"), JSON.stringify(wide.leftOut));
    check("margin: a median with a special margin (too few samples, or an open end) is left out", why(wide, "medianGrossRent") === "no margin of error" && why(wide, "ownerCost") === "no margin of error", JSON.stringify(wide.leftOut));
    // 624 of 5,200 +-0 = 12.0%, so 4 points are allowed: 208 +-0 of 5,200
    const edge = (m) => facts({ B25001_001M: "0", B25002_003E: "624", B25002_003M: m });
    check("margin: a share with a margin over a third of it is left out, one at a third stays", by(edge("208"), "vacancyRatePct")?.value === "12.0%" && !by(edge("209"), "vacancyRatePct") && why(edge("209"), "vacancyRatePct") === "margin of error over a third", JSON.stringify(edge("209").leftOut));
    const part = facts({ B08303_004M: "-222222222", B25003_001M: null });
    check("margin: a share is left out when the margin of its base or of one part is missing", why(part, "commuteUnder30minPct") === "no margin of error" && why(part, "ownerOccPct") === "no margin of error" && !!by(part, "commute60minPlusPct"), JSON.stringify(part.leftOut));
    const small = facts({ B01003_001E: "120", B01003_001M: "41", B25001_001M: "1800" });
    check("margin: a count is held to the same rule; a count the Census fixes itself (-555555555) has none", why(small, "population") === "margin of error over a third" && why(small, "housingUnits") === "margin of error over a third" && by(r, "population")?.raw === 12840, JSON.stringify(small.leftOut));
    const none = facts({ B25103_001M: null });
    check("margin: a median that is not capped and comes without its margin is left out", why(none, "propertyTax") === "no margin of error", JSON.stringify(by(none, "propertyTax")));
    const low = facts({ B25077_001E: "9999", B25077_001M: "0", B25103_001E: "199", B25103_001M: "0", B25088_002E: "99", B25088_002M: "0", B25064_001E: "99", B25064_001M: "0" });
    check("bottom: the Census's code for 'or less' is never printed as a figure", ["acsHomeValue", "propertyTax", "ownerCost", "medianGrossRent"].every((id) => !by(low, id) && why(low, id) === "end of the Census scale"), JSON.stringify((low.facts || []).slice(0, 4).map((f) => [f.id, f.value])));
    const zero = facts({ B25003_001E: "0", B25003_002E: "0", B08301_010E: "0", B01003_001E: "0" });
    check("zero: a base of zero is left out, and so is a share that would print 0.0%", !by(zero, "ownerOccPct") && why(zero, "ownerOccPct") === "base is zero" && !by(zero, "transitPct") && why(zero, "transitPct") === "no value" && why(zero, "population") === "no value", JSON.stringify(zero.leftOut));
    check("check: a part larger than its base stops (the column meaning is wrong)", /larger than/.test(facts({ B25024_002E: "999999" }).thrown || ""), JSON.stringify(facts({ B25024_002E: "999999" }).thrown));
    const year = facts({ B25035_001E: "1939" });
    check("year: a year at the bottom of the Census scale is left out", !by(year, "medianYearBuilt") && why(year, "medianYearBuilt") === "end of the Census scale", JSON.stringify(year.leftOut));

    const order = [...HEAD.keys()].reverse(), back = FIXTURE.map((x) => order.map((i) => x[i]));
    check("header: the header row in another order reads the same", JSON.stringify(tryIt(() => L.factsOf(L.readRows(back)[0], opt))) === JSON.stringify(r), "differs");
    const i = HEAD.indexOf("B25103_001E"), gone = FIXTURE.map((x) => x.filter((_, k) => k !== i));
    check("header: a missing column stops with its name", /B25103_001E/.test(tryIt(() => L.readRows(gone)).thrown || ""), JSON.stringify(tryIt(() => L.readRows(gone))).slice(0, 200));
  }

  // ---- the command ----
  const tmp = testTmp("pewp-census-");
  const home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog, ["CENSUS_API_KEY", "CENSUS_API_BASE"]);
  const mode = { fail: null };
  const srv = await serve((q) => {
    const u = new URL(q.url, "http://x");
    if (mode.fail === 500) return { status: 500, body: "boom for key " + u.searchParams.get("key") };
    if (mode.fail === 403) return { status: 403, body: "no " + u.searchParams.get("key") };
    if (mode.fail === 302) return { status: 302, body: "", headers: { location: "/elsewhere?key=" + u.searchParams.get("key") } };
    if (mode.fail === "html") return { status: 200, body: "<html>Invalid Key " + u.searchParams.get("key") + "</html>" };
    if (mode.fail === "empty") return { body: [HEAD, ...TEXAS.slice(1)] };
    if (u.pathname !== "/data/2024/acs/acs5") return { status: 404, body: "wrong path" };
    return { body: u.searchParams.get("in") === "state:48" ? TEXAS : OHIO };
  });
  try {
    const env = { CENSUS_API_KEY: KEY, CENSUS_API_BASE: srv.url };
    let outputs = "";
    const go = async (pewp, extra, e = env) => { const r = await run("town-facts-census.mjs", [pewp, "--today", TODAY, ...extra], { env: e }); outputs += r.out; return r; };
    const P = (n) => path.join(tmp, n);
    const pathOf = (loc) => "/" + loc.toLowerCase().replace(/[^a-z]+/g, "-") + "/";
    const project = (name, ...locations) => { W(path.join(P(name), "plan", "sitemap.json"), { pages: [...locations.map((l) => ({ path: pathOf(l), location: l, programmatic: true })), { path: "/guide/", location: null, programmatic: true }] }); return P(name); };
    const dataFile = (pewp) => path.join(pewp, "plan", "programmatic-data.json");
    const facts = (pewp, loc) => (fs.existsSync(dataFile(pewp)) ? J(dataFile(pewp)).records[pathOf(loc)]?.facts : null) || [];
    const kept = (pewp) => walk(path.join(pewp, "cache"));
    const MC = "Marrow Creek, OH", QO = "Quillfield, Ohio", QT = "Quillfield, TX", TF = "Twin Ford, OH";

    const a = project("a", MC, QO, "Pinon Mesa, OH");
    let h = srv.reqs.length, r = await go(a, []);
    check("command: without --yes no request reaches the server", srv.reqs.length === h, srv.reqs.length - h);
    check("command: without --yes it prints the states, the number of requests and the host, and writes nothing", r.code === 0 && /NO REQUEST MADE/.test(r.out) && /OH \(39\)/.test(r.out) && /1 request/.test(r.out) && /api\.census\.gov|127\.0\.0\.1/.test(r.out) && !fs.existsSync(dataFile(a)), r.code + " " + r.out);
    r = await go(a, ["--yes"]);
    const q = srv.reqs.slice(h), u = q[0] ? new URL(q[0].url, "http://x") : null, get = u?.searchParams.get("get")?.split(",") || [];
    check("command: with --yes one request for three towns of one state", r.code === 0 && q.length === 1 && q[0].method === "GET", r.code + " " + q.length + " " + r.out);
    check("command: the request asks every place of the state, at most 50 variables, the key in it, an honest user agent", u?.searchParams.get("for") === "place:*" && u.searchParams.get("in") === "state:39" && u.searchParams.get("key") === KEY && get.length > 25 && get.length <= 50 && get[0] === "NAME" && /\+https:\/\/omnikom\.ai/.test(q[0].headers["user-agent"]), JSON.stringify([u?.search.replace(KEY, "KEY"), q[0]?.headers["user-agent"]]));
    const f0 = facts(a, MC)[0] || {};
    check("command: the facts are in programmatic-data.json under the page, with the file and the day they came from; there is no file of its own", facts(a, MC).length === 15 && facts(a, QO)[0]?.value === "$321,000" && f0.importedFrom === "cache/census-acs5/acs5-2024-state-39.json" && f0.date === J(kept(a)[0]).fetchedAt.slice(0, 10) && !f0.url.includes("key=") && walk(path.join(a, "plan")).length === 2, JSON.stringify(f0) + walk(path.join(a, "plan")).join(" "));
    check("command: a page with no town is listed", /NO LOCATION \/guide\//.test(r.out), r.out);
    const bytes = fs.existsSync(dataFile(a)) ? fs.readFileSync(dataFile(a), "utf8") : "";
    h = srv.reqs.length; r = await go(a, ["--yes"]);
    check("cache: a second run makes no request and changes nothing", r.code === 0 && srv.reqs.length === h && bytes.length > 0 && fs.readFileSync(dataFile(a), "utf8") === bytes, r.code + " " + (srv.reqs.length - h));
    project("a", MC, QO, TF);
    h = srv.reqs.length; r = await go(a, ["--yes"]);
    check("cache: a second town of the same state makes no request; the two-place name is listed", r.code === 0 && srv.reqs.length === h && /left out: \/twin-ford-oh\/ Twin Ford, OH: 2 places/.test(r.out) && !facts(a, TF).length, r.out);
    W(P("counties.txt"), COUNTIES);
    r = await go(a, ["--town", "Twin Ford, OH, Ember County", "--town", "Nowhere Bay, OH", "--counties", P("counties.txt")]);
    check("command: with the county and the county list the town is taken; the pages not named stay; a cached state needs no --yes", r.code === 0 && srv.reqs.length === h && facts(a, TF).length === 15 && /Twin Ford village, Ohio \(3910004\)/.test(r.out) && facts(a, MC).length === 15 && !/marrow/.test(r.out), r.out);
    check("command: a named town that no page is for is said", /left out: Nowhere Bay, OH: no page of the plan/.test(r.out), r.out);
    const cache = kept(a)[0];
    const age = (days) => { const c = J(cache); c.fetchedAt = new Date(Date.now() - days * 864e5).toISOString(); W(cache, c); };
    if (cache) age(299);
    h = srv.reqs.length; await go(a, ["--yes"]);
    check("cache: an answer 299 days old is used again", !!cache && srv.reqs.length === h, srv.reqs.length - h);
    if (cache) age(301);
    h = srv.reqs.length; await go(a, ["--yes"]);
    check("cache: an answer 301 days old is read again", !!cache && srv.reqs.length === h + 1, srv.reqs.length - h);
    const two = project("two", QO, QT, "Quillfield");
    h = srv.reqs.length; r = await go(two, ["--yes"]);
    check("command: two states take two requests, each town its own code; a town with no state is listed", srv.reqs.length === h + 2 && /\(3910002\)/.test(r.out) && /\(4820002\)/.test(r.out) && facts(two, QT)[0]?.value === "$222,100" && /left out: \/quillfield\/ Quillfield: no state/.test(r.out) && !facts(two, "Quillfield").length, r.out);

    // ---- one home: the imported facts and the Census reader's, in any order ----
    const j = project("join", MC, QO, QT), held = (n, years, list) => { W(path.join(P(n), "city-facts.json"), { release: { years }, cities: { [MC]: { facts: list.map(([label, value]) => ({ label, value, source: "U.S. Census Bureau, made-up", date: "2026-11-30" })) } } }); return P(n); };
    W(dataFile(j), { records: { [pathOf(MC)]: { facts: [{ label: "trail", value: "Heron Loop Trail", source: "hand sheet", date: "2026-12-01" }] } } });
    const day = ["--today", "2026-01-15"]; // a day on which the 2019-2023 survey is still inside its age limit
    const folders = [held("older", "2019-2023", [["Median yearly property tax paid", "$3,900"], ["Median number of rooms in a home", "4.9"]]), held("equal", "2020-2024", [["Homes lived in by their owner", "65.7%"]]), held("newer", "2021-2025", [["Population", "13,000"]])];
    const importAll = async () => { for (const d of folders) { const x = await run("town-facts.mjs", [j, "--import", d, ...day]); if (x.code !== 0) check("join: the import runs", false, x.out); } };
    await importAll();
    const one = (id) => { const l = facts(j, MC).filter((f) => f.id === id); return l.length === 1 ? l[0] : { count: l.length }; };
    const imported = one("ownerOccPct"), first = one("propertyTax").value;
    r = await go(j, ["--yes", ...day]);
    check("join: the newer survey years win, whoever read them", first === "$3,900" && one("propertyTax").value === "$4,310" && one("population").value === "13,000 people" && /1 kept from another folder/.test(r.out), JSON.stringify([one("propertyTax"), one("population")]) + r.out);
    check("join: equal years are one fact, with the same label and sentence", one("ownerOccPct").importedFrom?.startsWith("cache/census-acs5/") && !!imported.text && one("ownerOccPct").label === imported.label && one("ownerOccPct").text === imported.text, JSON.stringify([imported, one("ownerOccPct")]));
    check("join: what only the import gave and what was written by hand stay", one("medianRooms").value === "4.9 rooms" && facts(j, MC).some((f) => f.value === "Heron Loop Trail"), JSON.stringify(facts(j, MC)));
    const figures = () => JSON.stringify(facts(j, MC).map((f) => [f.id, f.value]).sort()), now = figures();
    await importAll();
    check("join: importing again after the Census reader changes no figure", facts(j, MC).length === 17 && figures() === now, figures());

    // ---- the real gate GT-009 on made-up built pages ----
    const site = P("site"), pages = [MC, QO, QT].map(pathOf), words = ["harbor lantern meadow copper willow granite orchard juniper", "falcon marble thistle saddle ember quartz bristle clover", "gorse hazel inkwell jasper kestrel linden mallow nettle"];
    W(path.join(j, "business.json"), { domain: "example.test" });
    W(path.join(j, "plan", "programmatic.json"), { gate: { minWords: 30, minUniqueWords: 5, minLocalFacts: 15, maxSimilarity: 1, shingleSize: 5 }, groups: [{ id: "g-city", pages }] });
    [MC, QO, QT].forEach((l, i) => W(path.join(site, pages[i], "index.html"), "<!doctype html><html><body><main><h1>Town " + i + "</h1><p>" + facts(j, l).map((f) => f.text || f.value).join(" ") + "</p><p>" + words[i] + "</p></main></body></html>"));
    const g1 = await run("gate-programmatic.mjs", [j, site]);
    check("gate: GT-009 passes the three town pages on the joined facts", g1.code === 0, g1.code + " " + g1.out);
    const cut = fs.existsSync(dataFile(j)) ? J(dataFile(j)) : { records: {} };
    delete cut.records[pathOf(QT)]?.facts[0].source;
    W(dataFile(j), cut);
    const g2 = await run("gate-programmatic.mjs", [j, site]);
    check("gate: GT-009 fails when the source of one fact is taken away", g2.code === 1 && /quillfield-tx\/: 14 sourced local facts/.test(g2.out), g2.code + " " + g2.out);

    for (const [fail, code, label] of [[500, "500", "a 500 with the key in its text"], [403, "403", "a 403"], [302, "302", "a redirect"], ["html", "200", "a 200 that is not the table"], ["empty", "200", "a table without one place of the state"]]) {
      mode.fail = fail; h = srv.reqs.length;
      const p = project("fail-" + fail, QO, QT);
      r = await go(p, ["--yes"]);
      check("blocked: " + label + " is BLOCKED with its code, one request only, nothing kept or written", r.code === 3 && new RegExp("BLOCKED:.*" + code).test(r.out) && srv.reqs.length === h + 1 && !kept(p).length && !fs.existsSync(dataFile(p)), r.code + " " + (srv.reqs.length - h) + " " + r.out);
    }
    mode.fail = null; h = srv.reqs.length;
    r = await go(project("nokey", MC), ["--yes"], { CENSUS_API_BASE: srv.url, CENSUS_KEY: KEY });
    check("key: with no CENSUS_API_KEY it is BLOCKED with what unblocks it, and nothing is asked", r.code === 3 && /BLOCKED:.*CENSUS_API_KEY/.test(r.out) && srv.reqs.length === h, r.code + " " + r.out);
    r = await go(project("far", MC), ["--yes"], { CENSUS_API_KEY: KEY, CENSUS_API_BASE: "http://census.example.invalid" });
    check("key: the test address is taken on this machine only", r.code === 3 && /BLOCKED:.*CENSUS_API_BASE/.test(r.out), r.code + " " + r.out);
    r = await go(P("no-plan"), ["--yes"]);
    check("command: a folder without a page plan cannot be judged (exit 2)", r.code === 2 && /plan\/sitemap\.json not found/.test(r.out), r.code + " " + r.out);
    const files = walk(tmp);
    check("key: it is in no file and in no output, also after the failures", files.length > 0 && !files.some((f) => fs.readFileSync(f, "utf8").includes(KEY)) && !outputs.includes(KEY), files.filter((f) => fs.readFileSync(f, "utf8").includes(KEY)).join(" "));
  } finally { srv.close(); }
  return results;
}

const LIB = "lib-town-census.mjs", CMD = "town-facts-census.mjs", STORE = "lib-town-facts.mjs";
const MUTANTS = [
  { name: "hand: the state of a row is not looked at", patches: [{ file: LIB, from: "if (row.state !== fips) continue;", to: "" }], expect: [/^match: a row of another state/] },
  { name: "hand: a wide margin is not looked at", patches: [{ file: STORE, from: "if (c.moe > Math.abs(c.raw) / 3)", to: "if (false)" }], expect: [/^margin: a margin over a third/] },
  { name: "hand: the sign-off is not asked", patches: [{ file: CMD, from: "if (need.length && !yes)", to: "if (false)" }], expect: [/^command: without --yes no request/] },
  { name: "a figure of another folder is always replaced", patches: [{ file: STORE, from: "!newer(f, k)", to: "false" }], expect: [/^join: the newer survey years/] },
  { name: "a missing margin is let through", patches: [{ file: STORE, from: "if (c.moe === null && !capped)", to: "if (false)" }], expect: [/^margin: a share is left out when the margin/] },
];

export async function cli(argv = A) { return main({ label: "TOWN CENSUS", scenarios, MUTANTS, scriptsDir, argv }); }
if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-town-census.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await cli());
}
