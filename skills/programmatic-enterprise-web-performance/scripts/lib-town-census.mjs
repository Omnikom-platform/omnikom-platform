// lib-town-census.mjs (TOWN-FACTS slice 2): a town name and a state to the Census's own place, and that place's ACS 5-year row to facts.
// No network and no key here: town-facts-census.mjs asks. Labels, sentences, caps and the rules that leave a figure out are those of
// lib-town-facts.mjs (makeFact). Layouts and traps: the TOWN-FACTS sources study of 2026-12-22, sections 2 and 3.1.
// Fair housing: no variable about who lives in a place is ever asked (test-town-census.mjs holds the refused tables).
import { FIELDS, NOTICE, makeFact, shareFigure, norm, stateCode } from "./lib-town-facts.mjs";

export const YEAR = 2024, PERIOD = "2020-2024";
export const FIPS = Object.fromEntries(("AL01 AK02 AZ04 AR05 CA06 CO08 CT09 DE10 DC11 FL12 GA13 HI15 ID16 IL17 IN18 IA19 KS20 KY21 LA22 ME23 MD24 MA25 MI26 MN27 MS28 MO29 " +
  "MT30 NE31 NV32 NH33 NJ34 NM35 NY36 NC37 ND38 OH39 OK40 OR41 PA42 RI44 SC45 SD46 TN47 TX48 UT49 VT50 VA51 WA53 WV54 WI55 WY56").split(" ").map((s) => [s.slice(0, 2), s.slice(2)]));

// in the order that helps a buyer or seller: [id, columns, the column they are a share of]
const FACTS = [
  ["acsHomeValue", ["B25077_001"]], ["propertyTax", ["B25103_001"]], ["ownerCost", ["B25088_002"]], ["medianGrossRent", ["B25064_001"]],
  ["ownerOccPct", ["B25003_002"], "B25003_001"],
  ["singleDetachedPct", ["B25024_002"], "B25001_001"], // all homes, as B25024_001 (equal for 1,618 of 1,618 held places), which would be a 50th variable
  ["medianYearBuilt", ["B25035_001"]], ["housingUnits", ["B25001_001"]], ["vacancyRatePct", ["B25002_003"], "B25001_001"],
  ["commuteUnder30minPct", [2, 3, 4, 5, 6, 7].map((n) => "B08303_00" + n), "B08303_001"], ["commute60minPlusPct", ["B08303_012", "B08303_013"], "B08303_001"],
  ["droveAlonePct", ["B08301_003"], "B08301_001"], ["transitPct", ["B08301_010"], "B08301_001"], ["workFromHomePct", ["B08301_021"], "B08301_001"],
  ["population", ["B01003_001"]],
];
// every column with its margin of error; the Census takes at most 50 variables a query, NAME included (the test counts them)
export const VARS = [...new Set(FACTS.flatMap(([, codes, base]) => [...codes, ...(base ? [base] : [])]))].flatMap((c) => [c + "E", c + "M"]);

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
// the Census's type words, longest first; case matters ("Kansas City city" loses " city" only)
const TYPE = / (metropolitan government|metro government|unified government|consolidated government|city and borough|metro township|urban county|municipality|corporation|borough|village|town|city|CDP)$/;
function splitName(official) {
  const full = String(official), name = full.slice(0, full.lastIndexOf(", ")), bare = name.replace(/ \(balance\)$/, "");
  return { town: bare.replace(TYPE, ""), balance: bare !== name };
}

// File B of the study, national_place_by_county2020.txt (pipe-delimited): which counties a place lies in
export function parseCounties(text) {
  const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean), head = lines[0].split("|");
  const i = ["STATEFP", "COUNTYNAME", "PLACEFP"].map((n) => head.indexOf(n));
  if (i.some((x) => x < 0)) throw new Error("not the place-by-county file: STATEFP, COUNTYNAME or PLACEFP missing");
  return lines.slice(1).map((l) => { const c = l.split("|"); return { state: c[i[0]], county: c[i[1]], place: c[i[2]] }; });
}
const countyName = (s) => norm(s).replace(/ (county|parish|borough|census area)$/, "");

// -> { row, official } or { why }. The state is required; the name is compared whole; never the nearest name.
export function matchTown(town, state, rows, county, counties) {
  const fips = FIPS[stateCode(state)];
  if (!fips) return { why: "no state" };
  const found = [];
  for (const row of rows) {
    if (row.state !== fips) continue;
    const n = splitName(row.NAME);
    if (norm(n.town) !== norm(town)) continue;
    if (n.balance) return { why: "a merged city-county (balance), to be read by a person: " + row.NAME };
    found.push({ row, official: row.NAME });
  }
  if (found.length === 1) return found[0];
  if (!found.length) return { why: "no place of that name in the state's Census rows" };
  const two = found.length + " places of that name (" + found.map((f) => f.official).join("; ") + ")";
  if (!county) return { why: two + " and no county given" };
  if (!counties) return { why: two + " and no county list held" };
  const inCounty = found.filter((f) => counties.some((c) => c.state === fips && c.place === f.row.place && countyName(c.county) === countyName(county)));
  return inCounty.length === 1 ? inCounty[0] : { why: two + "; the county " + county + " decides nothing" };
}

// ---- one row to facts ----
// a column: [estimate, margin], or why it is no figure. The Census writes -666666666 and the like for "no estimate"; a margin of -555555555 = a count
// it fixes itself, no sampling error; any other negative or missing margin is null, and makeFact leaves the figure out.
function cell(row, code) {
  const num = (s) => (s === null || s === "" || !Number.isFinite(Number(s)) ? null : Number(s));
  const e = num(row[code + "E"]), m = num(row[code + "M"]);
  return e === null ? { why: "no estimate" } : e < 0 ? { why: "special value" } : [e, m === -555555555 ? 0 : m === null || m < 0 ? null : m];
}
function figure(id, codes, base, row) {
  const cells = [...codes, ...(base ? [base] : [])].map((c) => cell(row, c)), bad = cells.find((x) => x.why);
  if (bad) return bad;
  if (!base) {
    const [raw, moe] = cells[0], cap = FIELDS[id].cap;
    if (raw > cap) throw new Error(codes[0] + " is " + raw + ", above the cap " + cap + " this reader assumes: the cap reading is wrong, check the Census notes");
    return { raw, moe };
  }
  const whole = cells.pop(), sum = cells.reduce((a, c) => a + c[0], 0);
  if (whole[0] === 0) return { why: "base is zero" };
  if (sum > whole[0]) throw new Error(codes.join("+") + " (" + sum + ") is larger than " + base + " (" + whole[0] + "): the column meaning is wrong, check the Census variable pages");
  const share = shareFigure(whole, cells);
  return [whole, ...cells].some((c) => c[1] === null) ? { raw: share.raw, moe: null } : share;
}

// -> { facts, leftOut: [{ id, why }] }. town: the name as the plan says it; date: the day the answer was read; url: the request without its key;
// file: where the answer is kept, from the project folder.
export function factsOf(row, { town, date, url, file, today }) {
  const facts = [], leftOut = [];
  for (const [id, codes, base] of FACTS) {
    const x = figure(id, codes, base, row), table = codes[0].slice(0, 6);
    const r = x.why ? { refused: x.why } : makeFact({ id, ...x, sourceId: "census-acs5-" + table.toLowerCase(), date, period: PERIOD, file }, {
      entry: { citation: "Source: U.S. Census Bureau, " + PERIOD + " American Community Survey 5-year estimates, table " + table, url, notice: NOTICE }, town, county: null, today });
    if (r.fact) facts.push(r.fact); else leftOut.push({ id, why: r.refused });
  }
  return { facts, leftOut };
}
