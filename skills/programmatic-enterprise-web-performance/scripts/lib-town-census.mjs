// lib-town-census.mjs (TOWN-FACTS slice 2): a town name and a state to the Census's own place, and that place's ACS 5-year row to facts.
// No network and no key here: town-facts-census.mjs asks. One fact = { id, label, value, raw, unit, scope, period, date, source, url, licence,
// notice, text } (value = the text a page prints), plus sourceId and, on a capped figure, capped: true. Layouts and traps: the TOWN-FACTS sources study of
// 2026-12-22, sections 2 and 3.1. Fair housing: no variable about who lives in a place is ever asked (test-town-census.mjs holds the refused tables).
export const YEAR = 2024, PERIOD = "2020-2024";
export const NOTICE = "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.";
const LICENCE = "US government work; Census terms of service revised 2026-04-14";

// code, FIPS, name
export const STATES = ("AL 01 Alabama,AK 02 Alaska,AZ 04 Arizona,AR 05 Arkansas,CA 06 California,CO 08 Colorado,CT 09 Connecticut,DE 10 Delaware,DC 11 District of Columbia,FL 12 Florida," +
  "GA 13 Georgia,HI 15 Hawaii,ID 16 Idaho,IL 17 Illinois,IN 18 Indiana,IA 19 Iowa,KS 20 Kansas,KY 21 Kentucky,LA 22 Louisiana,ME 23 Maine,MD 24 Maryland,MA 25 Massachusetts," +
  "MI 26 Michigan,MN 27 Minnesota,MS 28 Mississippi,MO 29 Missouri,MT 30 Montana,NE 31 Nebraska,NV 32 Nevada,NH 33 New Hampshire,NJ 34 New Jersey,NM 35 New Mexico,NY 36 New York," +
  "NC 37 North Carolina,ND 38 North Dakota,OH 39 Ohio,OK 40 Oklahoma,OR 41 Oregon,PA 42 Pennsylvania,RI 44 Rhode Island,SC 45 South Carolina,SD 46 South Dakota,TN 47 Tennessee," +
  "TX 48 Texas,UT 49 Utah,VT 50 Vermont,VA 51 Virginia,WA 53 Washington,WV 54 West Virginia,WI 55 Wisconsin,WY 56 Wyoming,PR 72 Puerto Rico").split(",")
  .map((s) => ({ code: s.slice(0, 2), fips: s.slice(3, 5), name: s.slice(6) }));
export const stateOf = (s) => { const t = String(s || "").trim().toLowerCase(); return STATES.find((x) => x.code.toLowerCase() === t || x.name.toLowerCase() === t) || null; };

// ---- what is asked: 25 figures and the margins of the five medians ----
const MEDIAN_CODES = ["B25077_001", "B25103_001", "B25088_002", "B25064_001", "B25035_001"];
const UNDER30 = [2, 3, 4, 5, 6, 7].map((n) => "B08303_00" + n + "E");
export const VARS = [
  "B25077_001E", "B25103_001E", "B25088_002E", "B25064_001E", "B25003_001E", "B25003_002E", "B25035_001E", "B25024_001E", "B25024_002E", "B25001_001E", "B25002_003E",
  "B08303_001E", ...UNDER30, "B08303_012E", "B08303_013E", "B08301_001E", "B08301_003E", "B08301_010E", "B08301_021E", "B01003_001E",
  ...MEDIAN_CODES.map((c) => c + "M"),
];
if (VARS.length + 1 > 50) throw new Error("the Census API takes at most 50 variables a query");

// The API's rows (first row = header) to objects, by column name; a column that is not there stops with its name.
export function readRows(table) {
  const head = Array.isArray(table) && Array.isArray(table[0]) ? table[0] : null;
  if (!head) throw new Error("not a Census table: no header row");
  const need = ["NAME", ...VARS, "state", "place"], at = Object.fromEntries(need.map((n) => [n, head.indexOf(n)]));
  const missing = need.filter((n) => at[n] < 0);
  if (missing.length) throw new Error("column(s) missing from the Census answer: " + missing.join(", "));
  return table.slice(1).map((r) => Object.fromEntries(need.map((n) => [n, r[at[n]]])));
}

// ---- which row is the town ----
const fold = (s) => String(s || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
// the Census's type words, longest first; case matters ("Kansas City city" loses " city" only)
const TYPE = / (metropolitan government|metro government|unified government|consolidated government|city and borough|metro township|urban county|municipality|corporation|zona urbana|comunidad|borough|village|town|city|CDP)$/;
export function splitName(official) {
  const full = String(official), cut = full.lastIndexOf(", ");
  let name = full.slice(0, cut);
  const balance = / \(balance\)$/.test(name);
  name = name.replace(/ \(balance\)$/, "");
  const m = TYPE.exec(name);
  return { town: m ? name.slice(0, m.index) : name, type: m ? m[1] : "", state: full.slice(cut + 2), balance };
}

// File B of the study, national_place_by_county2020.txt (pipe-delimited): which counties a place lies in
export function parseCounties(text) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean), head = lines[0].split("|");
  const i = ["STATEFP", "COUNTYNAME", "PLACEFP"].map((n) => head.indexOf(n));
  if (i.some((x) => x < 0)) throw new Error("not the place-by-county file: STATEFP, COUNTYNAME or PLACEFP missing");
  return lines.slice(1).map((l) => { const c = l.split("|"); return { state: c[i[0]], county: c[i[1]], place: c[i[2]] }; });
}
const countyName = (s) => fold(s).replace(/ (county|parish|borough|census area|municipio)$/, "");

// -> { row, type, official } or { why }. The state is required; the name is compared whole; never the nearest name.
export function matchTown(town, state, rows, county, counties) {
  const st = stateOf(state);
  if (!st) return { why: "no state" };
  const want = fold(town), found = [];
  let balance = null;
  for (const row of rows) {
    if (row.state !== st.fips) continue;
    const n = splitName(row.NAME);
    if (fold(n.town) !== want) continue;
    if (n.balance) balance = row.NAME;
    else found.push({ row, type: n.type, official: row.NAME });
  }
  if (balance) return { why: "a merged city-county (balance), to be read by a person: " + balance };
  if (found.length === 1) return found[0];
  if (!found.length) return { why: "no place of that name in the state's Census rows" };
  const two = found.length + " places of that name (" + found.map((f) => f.official).join("; ") + ")";
  if (!county) return { why: two + " and no county given" };
  if (!counties) return { why: two + " and no county list held" };
  const inCounty = found.filter((f) => counties.some((c) => c.state === st.fips && c.place === f.row.place && countyName(c.county) === countyName(county)));
  return inCounty.length === 1 ? inCounty[0] : { why: two + "; the county " + county + " decides nothing" };
}

// ---- one row to facts ----
const n1 = (v) => Math.round(v).toLocaleString("en-US");
const money = (v) => "$" + n1(v);
const monthly = (v) => money(v) + " a month";
const count = (one, many) => (v) => n1(v) + " " + (v === 1 ? one : many);
// in the order that helps a buyer or seller. median: the column (cap = the Census's coded top value: "or more"; low = its bottom code, "or less": left out); share: [base, parts]; count: the column
const median = (id, code, unit, label, text, print, cap, low) => ({ id, code, unit, label, text, print, cap, low, kind: "median" });
const share = (id, base, parts, label, text) => ({ id, base, parts, unit: "percent", label, text, kind: "share" });
const total = (id, code, unit, label, text, print) => ({ id, code, unit, label, text, print, kind: "count" });
export const FACTS = [
  median("acsHomeValue", "B25077_001", "USD", "Owners' own estimate of their home's value", "In {town}, owners put the median value of their home at {v}", money, 2000001, 9999),
  median("propertyTax", "B25103_001", "USD a year", "Median property tax paid in a year", "The median property tax paid in a year in {town} was {v}", money, 10001, 199),
  median("ownerCost", "B25088_002", "USD a month", "Median monthly cost of owning a home with a mortgage", "The median cost of owning a home with a mortgage in {town} was {v}", monthly, 4001, 99),
  median("medianGrossRent", "B25064_001", "USD a month", "Median monthly rent with utilities", "The median rent with utilities in {town} was {v}", monthly, 3501, 99),
  share("ownerOccPct", "B25003_001E", ["B25003_002E"], "Share of lived-in homes that their owner lives in", "In {town}, {v} of lived-in homes are lived in by their owner"),
  share("singleDetachedPct", "B25024_001E", ["B25024_002E"], "Share of homes that are detached houses", "In {town}, {v} of homes are detached houses"),
  median("medianYearBuilt", "B25035_001", "year", "Median year homes were built", "The median home in {town} was built in {v}", String, null, 1939),
  total("housingUnits", "B25001_001E", "homes", "Number of homes", "{town} had {v}", count("home", "homes")),
  share("vacancyRatePct", "B25001_001E", ["B25002_003E"], "Share of homes standing vacant", "In {town}, {v} of homes stood vacant"),
  share("commuteUnder30minPct", "B08303_001E", UNDER30, "Share of trips to work under 30 minutes, not counting people who work at home", "In {town}, {v} of trips to work take under 30 minutes"),
  share("commute60minPlusPct", "B08303_001E", ["B08303_012E", "B08303_013E"], "Share of trips to work of 60 minutes or more, not counting people who work at home", "In {town}, {v} of trips to work take 60 minutes or more"),
  share("droveAlonePct", "B08301_001E", ["B08301_003E"], "Share of workers who drive to work alone", "In {town}, {v} of workers drive to work alone"),
  share("transitPct", "B08301_001E", ["B08301_010E"], "Share of workers who take public transit to work", "In {town}, {v} of workers take public transit to work"),
  share("workFromHomePct", "B08301_001E", ["B08301_021E"], "Share of workers who work from home", "In {town}, {v} of workers work from home"),
  total("population", "B01003_001E", "people", "Population", "{town} had {v}", count("person", "people")),
];

// a cell of the answer: a number >= 0, or why it is no figure (the Census writes -666666666 and the like for "no estimate")
const cell = (s) => {
  if (s === null || s === undefined || s === "") return { why: "no estimate" };
  const v = Number(s);
  return !Number.isFinite(v) ? { why: "no estimate" } : v < 0 ? { why: "special value" } : { v };
};

function figure(f, row) {
  if (f.kind === "median") {
    const e = cell(row[f.code + "E"]);
    if (e.why) return e;
    const v = e.v;
    if (f.cap && v > f.cap) throw new Error(f.code + " is " + v + ", above the cap " + f.cap + " this reader assumes: the cap reading is wrong, check the Census notes");
    if (f.cap && v === f.cap) return { raw: f.cap - 1, value: f.print(f.cap - 1) + " or more", capped: true };
    if (v <= f.low) return { why: "at the bottom of the Census scale" };
    const m = row[f.code + "M"];
    if (m === null || m === "") return { why: "no margin of error" };
    if (!(Number(m) >= 0)) return { why: "special margin" };
    if (Number(m) > v / 3) return { why: "margin of error over a third" };
    return { raw: v, value: f.print(v) };
  }
  if (f.kind === "count") {
    const e = cell(row[f.code]);
    return e.why ? e : e.v === 0 ? { why: "zero" } : { raw: e.v, value: f.print(e.v) };
  }
  const base = cell(row[f.base]), parts = f.parts.map((c) => cell(row[c]));
  const bad = [base, ...parts].find((x) => x.why);
  if (bad) return bad;
  if (base.v === 0) return { why: "base is zero" };
  const sum = parts.reduce((a, p) => a + p.v, 0);
  if (sum > base.v) throw new Error(f.parts.join("+") + " (" + sum + ") is larger than " + f.base + " (" + base.v + "): the column meaning is wrong, check the Census variable pages");
  const pct = Math.round((sum / base.v) * 1000) / 10;
  return pct === 0 ? { why: "zero" } : { raw: pct, value: pct.toFixed(1) + "%" };
}

// -> { facts, leftOut: [{ id, why }] }. town: the name as the plan says it; date: the day the answer was read; url: the request without its key.
export function factsOf(row, { town, date, url }) {
  const facts = [], leftOut = [];
  for (const f of FACTS) {
    const x = figure(f, row);
    if (x.why) { leftOut.push({ id: f.id, why: x.why }); continue; }
    const table = (f.code || f.parts[0]).slice(0, 6);
    facts.push({
      id: f.id, label: f.label + ", " + PERIOD, value: x.value, raw: x.raw, unit: f.unit, scope: "town", period: PERIOD, date,
      source: "Source: U.S. Census Bureau, " + PERIOD + " American Community Survey 5-year estimates, table " + table, url, licence: LICENCE, notice: NOTICE,
      text: f.text.replace("{town}", () => town).replace("{v}", () => x.value) + " (Census, " + PERIOD + ").",
      sourceId: "census-acs5-" + table.toLowerCase(), ...(x.capped ? { capped: true } : {}),
    });
  }
  return { facts, leftOut };
}
