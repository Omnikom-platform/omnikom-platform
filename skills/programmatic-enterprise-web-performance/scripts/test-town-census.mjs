// Usage: node test-town-census.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of TOWN-FACTS slice 2: lib-town-census.mjs and town-facts-census.mjs turn a town name and a state into the Census's own place and its facts,
// one request per state. Made-up towns and figures only; a local server answers in the API's shape (CENSUS_API_BASE, loopback only, is the test hook),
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
  const L = await load("lib-town-census.mjs");
  const { checkFair } = await import(pathToFileURL(path.join(here, "..", "..", "..", "factory", "gen", "writer", "checks.mjs")).href);
  const tryIt = (f) => { try { return f(); } catch (e) { return { thrown: e.message }; } };

  if (L) {
    const oh = tryIt(() => L.readRows(OHIO)), tx = tryIt(() => L.readRows(TEXAS));
    const m = (town, st, rows = oh, county, counties) => tryIt(() => L.matchTown(town, st, rows, county, counties)) || {};
    const a = m("Quillfield", "OH"), b = m("Quillfield", "Texas", tx);
    check("match: one town name in two states, each gets its own code", a.row?.place === "10002" && a.row?.state === "39" && b.row?.place === "20002" && b.row?.state === "48", JSON.stringify([a, b]));
    check("match: the type and the official name are kept", a.type === "city" && a.official === "Quillfield city, Ohio", JSON.stringify(a));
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
    check("guard: the population table is the total only", vars.filter((v) => v.startsWith("B01")).join() === "B01003_001E", vars.join(","));
    check("guard: each of the five medians is asked with its margin", ["B25077_001", "B25103_001", "B25088_002", "B25064_001", "B25035_001"].every((c) => vars.includes(c + "E") && vars.includes(c + "M")), vars.join(","));

    // ---- the figures of one made-up town (the fixture's first row) ----
    const row = tryIt(() => L.readRows(FIXTURE))?.[0] || {};
    const opt = { town: "Marrow Creek", date: "2026-12-22", url: "https://api.census.gov/data/2024/acs/acs5?get=NAME" };
    const facts = (over = {}) => tryIt(() => L.factsOf({ ...row, ...over }, opt)) || {};
    const r = facts(), by = (x, id) => (x.facts || []).find((f) => f.id === id);
    const want = { acsHomeValue: "$412,500", propertyTax: "$4,310", ownerCost: "$2,450 a month", medianGrossRent: "$1,625 a month", ownerOccPct: "65.7%", singleDetachedPct: "71.5%", medianYearBuilt: "1988", housingUnits: "5,200 homes",
      vacancyRatePct: "4.0%", commuteUnder30minPct: "55.0%", commute60minPlusPct: "12.5%", droveAlonePct: "60.0%", transitPct: "5.4%", workFromHomePct: "21.2%", population: "12,840 people" };
    check("facts: fifteen facts, in the order that helps a buyer or seller, with the printed values", JSON.stringify((r.facts || []).map((f) => [f.id, f.value])) === JSON.stringify(Object.entries(want)), JSON.stringify((r.facts || []).map((f) => [f.id, f.value])));
    check("facts: every fact has the brief's shape, the source line and the Census sentence", (r.facts || []).length > 0 && r.facts.every((f) => ["id", "label", "value", "raw", "unit", "scope", "period", "date", "source", "url", "licence", "notice", "text"].every((k) => f[k] !== undefined && f[k] !== "") &&
      f.scope === "town" && f.period === "2020-2024" && f.date === "2026-12-22" && /^Source: U\.S\. Census Bureau, 2020-2024 American Community Survey 5-year estimates, table B\d{5}$/.test(f.source) &&
      f.notice === "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau."), JSON.stringify(r.facts?.[0]));
    check("facts: every text is one plain sentence with the town and the value in it, and passes the writer's fair-housing words", (r.facts || []).length > 0 && r.facts.every((f) => f.text.includes(f.value) && f.text.includes("Marrow Creek") && f.text.endsWith(".") && checkFair(f.label + ". " + f.text).length === 0), JSON.stringify(r.facts?.map((f) => f.text)));
    check("facts: the home value is the owners' own estimate, never called a sale price", /owners' own estimate of their home's value, 2020-2024/i.test(by(r, "acsHomeValue")?.label || "") && !/sale price|sold/i.test((by(r, "acsHomeValue")?.label || "x sold") + (by(r, "acsHomeValue")?.text || "")), JSON.stringify(by(r, "acsHomeValue")));
    check("facts: raw is the number", by(r, "acsHomeValue")?.raw === 412500 && by(r, "ownerOccPct")?.raw === 65.7 && by(r, "medianYearBuilt")?.raw === 1988, JSON.stringify(by(r, "ownerOccPct")));

    const cap = facts({ B25077_001E: "2000001", B25077_001M: "-333333333", B25103_001E: "10001", B25088_002E: "4001", B25064_001E: "3501", B25064_001M: null });
    check("capped: a capped figure prints 'or more' and is marked", by(cap, "acsHomeValue")?.value === "$2,000,000 or more" && by(cap, "acsHomeValue").capped === true && by(cap, "acsHomeValue").raw === 2000000 && by(cap, "propertyTax")?.value === "$10,000 or more" && by(cap, "ownerCost")?.value === "$4,000 a month or more" && by(cap, "medianGrossRent")?.value === "$3,500 a month or more", JSON.stringify([by(cap, "acsHomeValue"), by(cap, "propertyTax"), by(cap, "ownerCost"), by(cap, "medianGrossRent")]));
    check("capped: a figure above the Census cap stops (the cap reading is wrong)", /cap/.test(facts({ B25064_001E: "3600" }).thrown || ""), JSON.stringify(facts({ B25064_001E: "3600" }).thrown));
    const why = (x, id) => (x.leftOut || []).find((l) => l.id === id)?.why || "";
    const miss = facts({ B25077_001E: null, B25103_001E: "-666666666", B25064_001E: "-666666666.0", B08301_010E: null });
    check("missing: a null or negative special value is left out and said why", !by(miss, "acsHomeValue") && why(miss, "acsHomeValue") === "no estimate" && !by(miss, "propertyTax") && why(miss, "propertyTax") === "special value" && why(miss, "medianGrossRent") === "special value" && !by(miss, "transitPct") && why(miss, "transitPct") === "no estimate", JSON.stringify(miss.leftOut));
    const wide = facts({ B25077_001M: "137501", B25103_001M: "1436", B25064_001M: "-222222222", B25088_002M: "-333333333" });
    check("margin: a margin over a third of the estimate leaves the fact out, one at or under it stays", !by(wide, "acsHomeValue") && why(wide, "acsHomeValue") === "margin of error over a third" && !!by(wide, "propertyTax"), JSON.stringify(wide.leftOut));
    check("margin: a median with a special margin (too few samples, or an open end) is left out", why(wide, "medianGrossRent") === "special margin" && why(wide, "ownerCost") === "special margin", JSON.stringify(wide.leftOut));
    const none = facts({ B25103_001M: null });
    check("margin: a median that is not capped and comes without its margin is left out", why(none, "propertyTax") === "no margin of error", JSON.stringify(by(none, "propertyTax")));
    const low = facts({ B25077_001E: "9999", B25077_001M: "0", B25103_001E: "199", B25103_001M: "0", B25088_002E: "99", B25088_002M: "0", B25064_001E: "99", B25064_001M: "0" });
    check("bottom: the Census's code for 'or less' is never printed as a figure", ["acsHomeValue", "propertyTax", "ownerCost", "medianGrossRent"].every((id) => !by(low, id) && /bottom of the Census scale/.test(why(low, id))), JSON.stringify((low.facts || []).slice(0, 4).map((f) => [f.id, f.value])));
    const zero = facts({ B25003_001E: "0", B25003_002E: "0", B08301_010E: "0", B01003_001E: "0" });
    check("zero: a base of zero is left out, and so is a share that would print 0.0%", !by(zero, "ownerOccPct") && why(zero, "ownerOccPct") === "base is zero" && !by(zero, "transitPct") && why(zero, "transitPct") === "zero" && why(zero, "population") === "zero", JSON.stringify(zero.leftOut));
    check("check: a part larger than its base stops (the column meaning is wrong)", /larger than/.test(facts({ B25024_002E: "999999" }).thrown || ""), JSON.stringify(facts({ B25024_002E: "999999" }).thrown));
    const year = facts({ B25035_001E: "1939", B25035_001M: "-333333333" });
    check("year: a year at the bottom of the Census scale is left out", !by(year, "medianYearBuilt") && !!why(year, "medianYearBuilt"), JSON.stringify(year.leftOut));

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
    const outputs = [];
    const go = async (pewp, extra, e = env) => { const r = await run("town-facts-census.mjs", [pewp, ...extra], { env: e }); outputs.push(r.out); return r; };
    const towns = (...list) => list.flatMap((t) => ["--town", t]);
    const P = (n) => path.join(tmp, n);
    const THREE = towns("Marrow Creek, OH", "Quillfield, Ohio", "Pinon Mesa, OH");

    let h = srv.reqs.length, r = await go(P("a"), THREE);
    check("command: without --yes no request reaches the server", srv.reqs.length === h, srv.reqs.length - h);
    check("command: without --yes it prints the states, the number of requests and the host", r.code === 0 && /NO REQUEST MADE/.test(r.out) && /OH \(39\)/.test(r.out) && /1 request/.test(r.out) && /api\.census\.gov|127\.0\.0\.1/.test(r.out), r.code + " " + r.out);
    r = await go(P("a"), [...THREE, "--yes"]);
    const q = srv.reqs.slice(h), u = q[0] ? new URL(q[0].url, "http://x") : null, get = u?.searchParams.get("get")?.split(",") || [];
    check("command: with --yes one request for three towns of one state", r.code === 0 && q.length === 1 && q[0].method === "GET", r.code + " " + q.length + " " + r.out);
    check("command: the request asks every place of the state, at most 50 variables, the key in it, an honest user agent", u?.searchParams.get("for") === "place:*" && u.searchParams.get("in") === "state:39" && u.searchParams.get("key") === KEY && get.length > 25 && get.length <= 50 && get[0] === "NAME" && /\+https:\/\/omnikom\.ai/.test(q[0].headers["user-agent"]), JSON.stringify([u?.search.replace(KEY, "KEY"), q[0]?.headers["user-agent"]]));
    const outFile = path.join(P("a"), "plan", "town-facts-census.json");
    const out = fs.existsSync(outFile) ? J(outFile) : {};
    check("command: the facts are written by town with its code, and the left out are counted", out.towns?.length === 3 && out.towns[0].place === "10001" && out.towns[0].facts.length === 15 && out.towns[0].facts[0].date.length === 10 && !out.towns[0].facts[0].url.includes("key=") && typeof out.leftOutCounts === "object", JSON.stringify(out).slice(0, 500));
    h = srv.reqs.length; r = await go(P("a"), [...THREE, "--yes"]);
    check("cache: a second run makes no request", r.code === 0 && srv.reqs.length === h, r.code + " " + (srv.reqs.length - h));
    h = srv.reqs.length; r = await go(P("a"), [...towns("Twin Ford, OH"), "--yes"]);
    check("cache: a second town of the same state makes no request; the two-place name is listed", r.code === 0 && srv.reqs.length === h && /left out: Twin Ford, OH: 2 places/.test(r.out), r.out);
    W(P("counties.txt"), COUNTIES);
    r = await go(P("a"), [...towns("Twin Ford, OH, Ember County"), "--counties", P("counties.txt")]);
    check("command: with the county and the county list the town is taken, and a cached state needs no --yes", r.code === 0 && srv.reqs.length === h && J(outFile).towns?.[0]?.place === "10004", r.out);
    const cache = walk(path.join(P("a"), "cache"))[0];
    const age = (days) => { const c = J(cache); c.fetchedAt = new Date(Date.now() - days * 864e5).toISOString(); W(cache, c); };
    if (cache) age(299);
    h = srv.reqs.length; await go(P("a"), [...THREE, "--yes"]);
    check("cache: an answer 299 days old is used again", !!cache && srv.reqs.length === h, srv.reqs.length - h);
    if (cache) age(301);
    h = srv.reqs.length; await go(P("a"), [...THREE, "--yes"]);
    check("cache: an answer 301 days old is read again", !!cache && srv.reqs.length === h + 1, srv.reqs.length - h);
    h = srv.reqs.length; r = await go(P("two"), [...towns("Quillfield, OH", "Quillfield, TX", "Quillfield"), "--yes"]);
    const t2 = fs.existsSync(path.join(P("two"), "plan", "town-facts-census.json")) ? J(path.join(P("two"), "plan", "town-facts-census.json")) : {};
    check("command: two states take two requests, each town its own code; a town with no state is listed", srv.reqs.length === h + 2 && t2.towns?.map((t) => t.state + t.place).join() === "3910002,4820002" && /left out: Quillfield: no state/.test(r.out), r.out);

    for (const [fail, code, label] of [[500, "500", "a 500 with the key in its text"], [403, "403", "a 403"], [302, "302", "a redirect"], ["html", "200", "a 200 that is not the table"], ["empty", "200", "a table without one place of the state"]]) {
      mode.fail = fail; h = srv.reqs.length;
      const p = P("fail-" + code);
      r = await go(p, [...towns("Quillfield, OH", "Quillfield, TX"), "--yes"]);
      check("blocked: " + label + " is BLOCKED with its code, one request only, nothing cached", r.code === 3 && new RegExp("BLOCKED:.*" + code).test(r.out) && srv.reqs.length === h + 1 && walk(p).length === 0, r.code + " " + (srv.reqs.length - h) + " " + r.out);
    }
    mode.fail = null; h = srv.reqs.length;
    r = await go(P("nokey"), [...THREE, "--yes"], { CENSUS_API_BASE: srv.url, CENSUS_KEY: KEY });
    check("key: with no CENSUS_API_KEY it is BLOCKED with what unblocks it, and nothing is asked", r.code === 3 && /BLOCKED:.*CENSUS_API_KEY/.test(r.out) && srv.reqs.length === h, r.code + " " + r.out);
    r = await go(P("far"), [...THREE, "--yes"], { CENSUS_API_KEY: KEY, CENSUS_API_BASE: "http://census.example.invalid" });
    check("key: the test address is taken on this machine only", r.code === 3 && /BLOCKED:.*CENSUS_API_BASE/.test(r.out), r.code + " " + r.out);
    const files = walk(tmp);
    check("key: it is in no file and in no output, also after the failures", files.length > 0 && !files.some((f) => fs.readFileSync(f, "utf8").includes(KEY)) && !outputs.join("\n").includes(KEY), files.filter((f) => fs.readFileSync(f, "utf8").includes(KEY)).join(" "));
  } finally { srv.close(); }
  return results;
}

const LIB = "lib-town-census.mjs", CMD = "town-facts-census.mjs";
const MUTANTS = [
  { name: "hand: the state of a row is not looked at", patches: [{ file: LIB, from: "if (row.state !== st.fips) continue;", to: "" }], expect: [/^match: a row of another state/] },
  { name: "hand: a wide margin is not looked at", patches: [{ file: LIB, from: "if (moe > v / 3)", to: "if (false)" }], expect: [/^margin: a margin over a third/] },
  { name: "hand: the sign-off is not asked", patches: [{ file: CMD, from: "if (need.length && !yes)", to: "if (false)" }], expect: [/^command: without --yes no request/] },
];

export async function cli(argv = A) { return main({ label: "TOWN CENSUS", scenarios, MUTANTS, scriptsDir, argv }); }
if (isMain(import.meta.url)) process.exit(await cli());
