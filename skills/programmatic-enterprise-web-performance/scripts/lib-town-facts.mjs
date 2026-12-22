// lib-town-facts.mjs (TOWN-FACTS slice 1): the one store of a town's facts and the reader of the town files a client already
// has. One fact = { id, label, value, raw, unit, scope, period, date, source, url, licence, notice, text, sourceId,
// importedFrom (folder and file it was read from), capped: true when the figure is a top code }. value is the text a page prints (gate-programmatic.mjs looks
// for exactly that), raw the number, date the day the source was read, text one plain sentence holding the value. No network.
// openStore is the one way into plan/programmatic-data.json: town-facts.mjs (import) and town-facts-census.mjs (Census) write through it.
// A source's "permission" word (sources study 2026-12-22): yes = written, unclear = only with --allow, no = never.
// Never read: anything about who lives in a place (income, age, household, race ...), school ratings, crime (PEOPLE below,
// and the writer's own W-FAIR word list on every sentence).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { STATES } from "../collector/src/pin.mjs";

// PEWP_FAIR: the seam for a copy of scripts/ with no factory/ above it (the test's mutants)
const { checkFair } = await import(process.env.PEWP_FAIR ? pathToFileURL(process.env.PEWP_FAIR).href : new URL("../../../factory/gen/writer/checks.mjs", import.meta.url).href);

const CENSUS = "US government work; Census terms of service revised 2026-04-14 (sources study 2026-12-22)";
export const NOTICE = "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.";
// permission and age limit (days after the period's end) per source; licence only where the study settled it or the file names none
export const SOURCES = {
  "census-acs5": { permission: "yes", age: 800, licence: CENSUS },
  "census-bps": { permission: "yes", age: 550, licence: CENSUS },
  "ca-dof-e5": { permission: "yes", age: 550, licence: "State of California public data, general public domain (dof.ca.gov/conditions-of-use, sources study 2026-12-22)" },
  "fhfa-cll": { permission: "yes", age: 550 },
  "osm-walk": { permission: "yes", age: 120 },
  "zillow-zhvi": { permission: "unclear", age: 120 },
  "zillow-zhvi-sfr": { permission: "unclear", age: 120 },
  "zillow-zhvi-condo": { permission: "unclear", age: 120 },
  "zillow-zori": { permission: "unclear", age: 120 },
  "redfin-city": { permission: "no", age: 120 },
};
// a source not in the table is new: off until --allow names it
export const sourceRule = (id) => SOURCES[id] || (String(id).startsWith("census-acs5-") ? SOURCES["census-acs5"] : String(id).startsWith("redfin") ? SOURCES["redfin-city"] : { permission: "unclear" });

// ---- how a value is printed ----
const n1 = (v, min = 0, max = 2) => Number(v).toLocaleString("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });
const money = (v) => "$" + n1(Math.round(v));
const monthly = (v) => money(v) + " a month";
const pct = (v) => n1(v, 1) + "%";
const change = (v) => (v > 0 ? "up " + pct(v) : v < 0 ? "down " + pct(-v) : "unchanged");
const count = (one, many) => (v) => n1(v) + " " + (v === 1 ? one : many);
const homes = count("home", "homes");
const signedHomes = (v) => (v > 0 ? "up " + homes(v) : v < 0 ? "down " + homes(-v) : "unchanged");
const year = (v) => String(v);

// ---- the one table: what each fact is called, its unit, how it prints and its sentence ----
// short: the words that go after a value too short to be found on a page. zero: a zero is a figure, not a gap. cap: the Census top code.
// low, high: the ends of the Census scale ("10,000 or less", "1939 or earlier"): a figure there is left out.
const F = (label, unit, print, sentence, more = {}) => ({ label, unit, print, sentence, scope: "town", ...more });
// the held counts are a circle of 1,200 meters round the center, not a walking time
const walk = (what, one, many) => F(what + " mapped within 1,200 meters of the center", many, count(one, many), "OpenStreetMap shows {v} within 1,200 meters of the center of {town}, {when}.");
export const FIELDS = {
  zhvi: F("Typical home value", "USD", money, "The typical home value in {town} was {v} {when}."),
  zhviChange1y: F("Typical home value, change over one year", "percent", change, "The typical home value in {town} was {v} over the year, {when}.", { zero: true }),
  zhviChange5y: F("Typical home value, change over five years", "percent", change, "The typical home value in {town} was {v} over five years, {when}.", { zero: true }),
  houseValue: F("Typical value of a single-family home", "USD", money, "The typical single-family home in {town} was valued at {v} {when}."),
  condoValue: F("Typical value of a condo", "USD", money, "The typical condo in {town} was valued at {v} {when}."),
  typicalRent: F("Typical asking rent", "USD a month", monthly, "The typical asking rent in {town} was {v} {when}."),
  rate30y: F("30-year fixed mortgage rate", "percent", pct, "The 30-year fixed mortgage rate was {v} {when}.", { scope: "national" }),
  population: F("Population", "people", count("person", "people"), "{town} had {v} {when}."),
  housingUnits: F("Homes (housing units)", "homes", homes, "{town} had {v} {when}."),
  housingUnitsChange1y: F("Change in the number of homes over one year", "homes", signedHomes, "The number of homes in {town} was {v}, {when}.", { zero: true }),
  singleDetachedPct: F("Homes that are detached single-family houses", "percent", pct, "In {town}, {v} of homes are detached single-family houses, {when}.", { short: " of homes" }),
  vacancyRatePct: F("Homes standing vacant", "percent", pct, "In {town}, {v} of homes stood vacant, {when}.", { short: " of homes" }),
  ownerOccPct: F("Homes lived in by their owner", "percent", pct, "In {town}, {v} of occupied homes are lived in by their owner, {when}.", { short: " of occupied homes" }),
  occupiedHomes: F("Occupied homes", "homes", count("occupied home", "occupied homes"), "{town} had {v} {when}."),
  medianYearBuilt: F("Median year homes were built", "year", year, "The median home in {town} was built in {v}, Census figures {when}.", { low: 1939 }),
  medianRooms: F("Median number of rooms in a home", "rooms", count("room", "rooms"), "The median home in {town} has {v}, {when}.", { high: 10 }),
  threePlusBedPct: F("Homes with three or more bedrooms", "percent", pct, "In {town}, {v} of homes have three or more bedrooms, {when}."),
  acsHomeValue: F("Median home value, owners' own estimate", "USD", money, "Owners in {town} put the median value of their home at {v} {when}.", { cap: 2000001, low: 9999 }),
  propertyTax: F("Median yearly property tax paid", "USD a year", money, "The median yearly property tax paid in {town} was {v} {when}.", { cap: 10001, low: 199 }),
  ownerCost: F("Median monthly owner cost with a mortgage", "USD a month", monthly, "The median monthly cost of owning a home with a mortgage in {town} was {v} {when}.", { cap: 4001, low: 99 }),
  medianGrossRent: F("Median monthly rent", "USD a month", monthly, "The median monthly rent in {town} was {v} {when}.", { cap: 3501, low: 99 }),
  unitsPermitted: F("New homes permitted", "homes", count("new home permitted", "new homes permitted"), "{town} had {v} {when}."),
  unitsPermitted1Unit: F("New single-family homes permitted", "homes", count("new single-family home permitted", "new single-family homes permitted"), "{town} had {v} {when}."),
  loanLimit1Unit: F("Conforming loan limit for a one-unit home in {area}", "USD", money, "The conforming loan limit for a one-unit home in {area}, where {town} is, is {v} {when}.", { scope: "county" }),
  meanCommute: F("Average travel time to work", "minutes", count("minute", "minutes"), "The average trip to work from {town} took {v}, {when}."),
  commuteUnder30minPct: F("Trips to work under 30 minutes", "percent", pct, "In {town}, {v} of trips to work took under 30 minutes, {when}."),
  commute60minPlusPct: F("Trips to work of an hour or more", "percent", pct, "In {town}, {v} of trips to work took an hour or more, {when}."),
  droveAlonePct: F("Workers who drive to work alone", "percent", pct, "In {town}, {v} of workers drive to work alone, {when}."),
  transitPct: F("Workers who take public transit", "percent", pct, "In {town}, {v} of workers take public transit to work, {when}."),
  workFromHomePct: F("Workers who work from home", "percent", pct, "In {town}, {v} of workers work from home, {when}."),
  walkShops: walk("Shops", "shop", "shops"),
  walkCafes: walk("Cafes", "cafe", "cafes"),
  walkParks: walk("Parks", "park", "parks"),
  walkSchools: walk("Schools", "school", "schools"),
};
// "single-family" is a kind of house, so "family" counts only where it means the people
const PEOPLE = /income|poverty|earnings|median age|\bage of\b|household size|families|famil(y|ial) (size|type|status|household)|\brace\b|ethnic|national origin|religio|gender|disabilit|school rating|crime|safety/i;

const MONTHS = "January February March April May June July August September October November December".split(" ");
const monthOf = (d) => MONTHS[Number(d.slice(5, 7)) - 1] + " " + d.slice(0, 4);
function when(period) {
  const span = /^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/.exec(period);
  if (span) return "from " + monthOf(span[1]) + " to " + monthOf(span[2]);
  if (/^\d{4}-\d{2}-\d{2}$/.test(period)) return "as of " + MONTHS[Number(period.slice(5, 7)) - 1] + " " + Number(period.slice(8)) + ", " + period.slice(0, 4);
  return "in " + period;
}
const periodEnd = (period) => (String(period).match(/\d{4}-\d{2}-\d{2}/g) || []).pop() || ((String(period).match(/\d{4}/g) || []).pop() || "") + "-12-31";
const ageInDays = (period, today) => (Date.parse(today) - Date.parse(periodEnd(period))) / 864e5;
const NEVER = "source never allowed", OLD = "past its age limit";

// One candidate figure to one fact, or the reason it is not one. entry = its source (citation, url, licence, age limit).
export function makeFact(c, { entry, town, county, today }) {
  const no = (refused) => ({ refused });
  const label = c.label || (FIELDS[c.id] ? FIELDS[c.id].label : String(c.id).replace(/([a-z])([A-Z])/g, "$1 $2"));
  if (PEOPLE.test(label)) return no("about who lives there");
  const rule = sourceRule(c.sourceId);
  if (rule.permission === "no") return no(NEVER);
  const row = FIELDS[c.id];
  if (!row) return no("field not in the table");
  if (row.scope === "national") return no("national figure");
  const source = entry && (entry.citation || entry.name);
  if (!source) return no("no source");
  if (!c.date) return no("no date");
  const licence = rule.licence || entry.licence;
  if (!licence) return no("no licence");
  if (!c.period) return no("no period");
  if (typeof c.raw !== "number" || !Number.isFinite(c.raw) || (c.raw === 0 && !row.zero) || (c.raw < 0 && !row.zero)) return no("no value");
  const age = ageInDays(c.period, today);
  const maxAge = entry.maxPeriodAgeDays ?? rule.age;
  if (!Number.isFinite(age) || !maxAge) return no("no period");
  if (age > maxAge) return no(OLD);
  if (c.raw <= row.low || c.raw >= row.high) return no("end of the Census scale");
  // a capped figure (the Census top code, or a held "more than X") prints "X or more" and says capped
  const capped = /^more than /i.test(c.printed || "") || Boolean(row.cap && (c.capped || c.raw >= row.cap));
  if (c.moe === null && !capped) return no("no margin of error"); // null: the source should give one and does not
  if (c.moe > Math.abs(c.raw) / 3) return no("margin of error over a third");
  if (row.scope === "county" && !county) return no("county not named");
  const raw = c.raw >= row.cap ? row.cap - 1 : c.raw;
  // a held share keeps its own decimals ("61%" is not "61.0%"); every other figure is printed with its unit
  let value = /^[\d.]+%$/.test(c.printed || "") ? c.printed : row.print(raw);
  if (capped) value = value.replace(/( a month)?$/, " or more$1");
  const short = value.length < 4 && row.short ? row.short : "";
  value += short;
  if (value.replace(/\s/g, "").length < 4) return no("too short to recognise");
  const fill = (s) => s.replace("{town}", () => town).replace("{area}", () => county).replace("{v}", () => value).replace("{when}", () => when(c.period));
  const named = fill(row.label);
  let text = fill(row.sentence.replace("{v}" + short, "{v}")); // the words the value brought are not said twice
  text = text[0].toUpperCase() + text.slice(1);
  if (checkFair(named + ". " + text, town).length) return no("fair housing word");
  return { fact: { id: c.id, label: named, value, raw, unit: row.unit, scope: row.scope, period: c.period, date: c.date, source, url: entry.url || "", licence, notice: entry.notice || "", text, sourceId: c.sourceId, importedFrom: c.file, ...(capped ? { capped: true } : {}) } };
}

// ---- the one store: plan/programmatic-data.json, by page path ----
const newer = (a, b) => periodEnd(a.period) + a.date > periodEnd(b.period) + b.date;
export function openStore(pewp) {
  const planDir = path.join(pewp, "plan"), dataFile = path.join(planDir, "programmatic-data.json"), sitemapFile = path.join(planDir, "sitemap.json"), progFile = path.join(planDir, "programmatic.json");
  const json = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
  if (!fs.existsSync(sitemapFile)) throw new Error("plan/sitemap.json not found in " + pewp + " (run plan-site.mjs)");
  const need = (fs.existsSync(progFile) ? json(progFile).gate?.minLocalFacts : null) ?? 4;
  const before = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : null;
  const data = before === null ? { note: "A fact counts only with value, source and date.", records: {} } : json(dataFile);
  data.records ||= {};
  return {
    pages: json(sitemapFile).pages || [],
    // The facts read now from one folder, onto a page: that folder's facts are replaced; of another folder's facts only one past its age limit
    // goes, and of two figures for one fact the newer stays. A fact with no importedFrom was made by hand and is never touched.
    put(page, town, facts, { folder, today, ageLimit = (id) => sourceRule(id).age }) {
      const rec = data.records[page.path], old = [];
      const kept = (rec?.facts || []).filter((f) => {
        if (!f.importedFrom) return true;
        if (path.posix.dirname(f.importedFrom) === folder) return false;
        if (!(ageInDays(f.period, today) > ageLimit(f.sourceId))) return true;
        old.push({ path: page.path, id: f.id, why: OLD });
        return false;
      });
      const written = facts.filter((f) => !kept.some((k) => k.importedFrom && k.id === f.id && !newer(f, k)));
      const all = [...kept.filter((k) => !k.importedFrom || !written.some((f) => f.id === k.id)), ...written];
      if (rec) rec.facts = all;
      else if (all.length) data.records[page.path] = { facts: all };
      return { written, total: all.length, old, short: page.programmatic !== false && all.length < need ? { path: page.path, town, facts: all.length, need } : null };
    },
    save() {
      const after = JSON.stringify(data, null, 1) + "\n", tmp = dataFile + ".tmp-" + process.pid;
      if (after === before) return;
      fs.writeFileSync(tmp, after);
      fs.renameSync(tmp, dataFile);
    },
  };
}
export const shortLine = (x) => "SHORT " + x.path + " " + x.town + ": " + x.facts + " of " + x.need + " facts";

// ---- towns ----
export const norm = (s) => String(s || "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const townKey = (name, state) => norm(name) + "|" + state;
// names that are two places of one state once "city"/"CDP" is removed (sources study 2026-12-22, section 2): left out
export const TWO_PLACES = { CA: ["burbank", "el cerrito", "fairfax", "greenfield", "live oak", "mountain view", "paradise", "rolling hills"] };
export const stateCode = (s) => Object.keys(STATES).find((k) => norm(k) === norm(s) || norm(STATES[k]) === norm(s)) || null;
// "City, ST" or "City, State Name" (a ZIP after it is allowed); anything else has no state
export function parseLocation(loc) {
  const [name, ...rest] = String(loc).split(",");
  return { name: name.trim(), state: rest.length === 1 ? stateCode(rest[0].replace(/\s*\d{5}\s*$/, "")) : null };
}

// ---- the held files ----
const CENSUS_LINES = [ // [id, table, numerator lines (empty = the figure itself), rank]
  ["ownerOccPct", "B25003", [2]], ["occupiedHomes", "B25003", [], 1], ["medianYearBuilt", "B25035", []], ["medianGrossRent", "B25064", []],
  ["medianRooms", "B25018", []], ["threePlusBedPct", "B25041", [5, 6, 7]], ["droveAlonePct", "B08301", [3]], ["transitPct", "B08301", [10]],
  ["workFromHomePct", "B08301", [21]], ["commuteUnder30minPct", "B08303", [2, 3, 4, 5, 6, 7]], ["commute60minPlusPct", "B08303", [12, 13]],
  ["singleDetachedPct", "B25024", [2], 6], // behind the state's own yearly figure
];
const CITY_FACT_IDS = {
  "Median value of owner-occupied homes": "acsHomeValue", "Median yearly property tax paid": "propertyTax", "Median monthly owner cost with a mortgage": "ownerCost",
  "Median monthly rent": "medianGrossRent", "Homes lived in by their owner": "ownerOccPct", "Median year homes were built": "medianYearBuilt",
  "Homes that are detached single-family houses": "singleDetachedPct", "Housing units that are vacant": "vacancyRatePct", "Median number of rooms in a home": "medianRooms",
  "Average travel time to work": "meanCommute", "Housing units": "housingUnits", "Population": "population",
};
const line = (t, table, i) => t[table]?.[table + "_" + String(i).padStart(3, "0")];
const moeOf = (m) => (typeof m === "number" && m >= 0 ? m : 0);
// A share in percent and its margin of error, from [estimate, margin] of the whole and of its parts. The Census's rule for a derived proportion:
// root(part margin^2 - share^2 x whole margin^2) / whole, with + when that is negative; the margin of a sum = root of the sum of the squares.
// Source: Census Bureau, "Understanding and Using American Community Survey Data: What All Data Users Need to Know", chapter 8,
// https://www.census.gov/content/dam/Census/library/publications/2020/acs/acs_general_handbook_2020_ch08.pdf
export function shareFigure(whole, parts) {
  const share = parts.reduce((a, p) => a + p[0], 0) / whole[0];
  const up = parts.reduce((a, p) => a + p[1] ** 2, 0), down = (share * whole[1]) ** 2;
  return { raw: Math.round(share * 1000) / 10, moe: (Math.sqrt(up >= down ? up - down : up + down) / whole[0]) * 100 };
}
// one held Census figure or share, with its margin of error
function censusFigure(t, table, nums) {
  if (!nums.length) { const x = line(t, table, 1); return x && { raw: x[0], moe: moeOf(x[1]) }; }
  const den = line(t, table, 1), parts = nums.map((i) => line(t, table, i));
  if (!den || !(den[0] > 0) || parts.some((p) => !p || !(p[0] >= 0))) return null;
  const pair = (x) => [x[0], moeOf(x[1])];
  return shareFigure(pair(den), parts.map(pair));
}

// Reads what the folder holds (read only). towns: Map townKey -> { county, candidates, two }; stateless: names whose files
// say no state; files: the files read; entries: the source list. state (--state) speaks only for a town whose files name none.
export function readFolder(dir, { state = null } = {}) {
  const files = [];
  const read = (name) => {
    const f = path.join(dir, name);
    if (!fs.existsSync(f)) return null;
    files.push(name);
    try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch (e) { throw new Error(name + " is not valid JSON: " + e.message); }
  };
  const entries = new Map((read("sources.json")?.sources || []).map((s) => [s.id, s]));
  for (const [id, s] of entries) { const as = /^as (\S+)$/.exec(s.licence || ""); if (as) entries.set(id, { ...s, licence: entries.get(as[1])?.licence || "" }); }
  const slugs = new Map(); // slug -> { name, county, metro, candidates }
  const slug = (s) => { if (!slugs.has(s)) slugs.set(s, { name: null, county: null, metro: null, candidates: [] }); return slugs.get(s); };
  const add = (s, c) => slug(s).candidates.push(c);

  const census = read("census-cities.json");
  for (const [s, t] of Object.entries(census?.cities || {})) {
    slug(s).name = t.name || null;
    // "<day> (the first towns), <day> (<town>, <town>, ...)": the town's own day when it is named, else the first
    const own = [...String(census.read || "").matchAll(/(\d{4}-\d{2}-\d{2})\s*\(([^)]*)\)/g)].find((m) => m[2].split(",").map(norm).includes(norm(t.name)));
    const date = own ? own[1] : (String(census.read || "").match(/\d{4}-\d{2}-\d{2}/) || [""])[0];
    for (const [id, table, nums, rank = 0] of CENSUS_LINES) {
      const x = censusFigure(t, table, nums);
      if (x) add(s, { id, ...x, capped: Boolean(t[table + "_001_topCoded"] || t[table + "_topCoded"]), sourceId: "census-acs5-" + table.toLowerCase(), date, period: census.vintage, file: "census-cities.json", rank });
    }
  }
  const market = read("market.json");
  for (const [s, t] of Object.entries(market?.cities || {})) {
    Object.assign(slug(s), { name: t.name || slug(s).name, county: t.county || null, metro: t.metro || null });
    const z = { sourceId: "zillow-zhvi", date: market.zillow?.read, period: market.zillow?.month, file: "market.json", rank: 1 };
    for (const id of ["zhvi", "zhviChange1y", "zhviChange5y"]) if (id in t) add(s, { id, raw: t[id], ...z });
    for (const [id, raw] of Object.entries(t.redfin || {})) add(s, { id, raw, sourceId: "redfin-city", date: market.redfin?.read, period: market.redfin?.period, file: "market.json", rank: 1 });
  }
  for (const [name, rank] of [["market-extra.json", 2], ["city-local.json", 3]]) {
    const j = read(name);
    for (const [s, fields] of Object.entries(j?.cities || {})) for (const [id, v] of Object.entries(fields || {})) {
      // the client's market job merges city-local into market-extra: the same figure is one candidate
      if (slug(s).candidates.some((c) => c.id === id && c.file === "market-extra.json" && c.raw === v?.value)) continue;
      add(s, { id, raw: v?.value, sourceId: v?.src, date: j.read?.[v?.src], period: v?.period, file: name, rank });
    }
  }
  const walks = read("osm-walk.json");
  for (const [s, t] of Object.entries(walks?.cities || {})) {
    const read = t.ok !== false && walks.meta?.radiusM === 1200; // a failed read, or a circle the label does not name, is counted as no value
    for (const k of ["shops", "cafes", "parks", "schools"]) add(s, { id: "walk" + k[0].toUpperCase() + k.slice(1), raw: read ? t[k] : null, sourceId: "osm-walk", date: walks.meta?.read, period: walks.meta?.read, file: "osm-walk.json", rank: 4 });
  }

  const towns = new Map(), stateless = new Set();
  const put = (name, st, county, candidates, from) => {
    const key = townKey(name, st);
    const t = towns.get(key) || { county: null, candidates: [], from: new Set(), two: false };
    if (t.from.has(from)) t.two = true; // two towns of one name and state in the same files
    t.from.add(from);
    t.county = t.county || county;
    t.candidates.push(...candidates);
    towns.set(key, t);
  };
  for (const [s, t] of slugs) {
    const name = t.name || s.replace(/-/g, " ");
    const st = /,\s*([A-Z]{2})$/.exec(t.metro || "")?.[1] || (t.metro ? null : state);
    if (st) put(name, st, t.county, t.candidates, "client files");
    else stateless.add(norm(name));
  }
  const cityFacts = read("city-facts.json");
  for (const [key, t] of Object.entries(cityFacts?.cities || {})) {
    const at = parseLocation(key);
    if (!at.state) { stateless.add(norm(at.name)); continue; }
    put(at.name, at.state, null, (t.facts || []).map((f) => {
      const id = CITY_FACT_IDS[f.label] || f.label;
      const api = /\((api\.census\.gov\/[^)\s]*)\)/.exec(f.source || ""), census = /census/i.test(f.source || "");
      return { id, label: CITY_FACT_IDS[f.label] ? null : f.label, raw: Number(String(f.value).replace(/[^0-9.]/g, "") || NaN), printed: String(f.value || ""), sourceId: census ? "census-acs5" : "city-facts", date: f.date, period: cityFacts.release?.years, file: "city-facts.json", rank: 5,
        entry: f.source ? { citation: f.source, url: api ? "https://" + api[1] : "", notice: census ? NOTICE : "" } : null };
    }), "city-facts.json");
  }
  for (const t of towns.values()) t.candidates.sort((a, b) => a.rank - b.rank);
  return { towns, stateless, files, entries };
}

// A town's candidates to its facts. allow: the source ids --allow named. Returns { facts, leftOut: [{ id, why }],
// held: [the source id of each figure held back], unproven: [source ids whose licence line says UNPROVEN] }.
export function townFacts(town, { name, today, allow, entries }) {
  const facts = [], leftOut = [], unproven = new Set(), done = new Set(), held = new Map();
  for (const c of town.candidates) {
    if (done.has(c.id)) continue;
    const entry = c.entry !== undefined ? c.entry : entries.get(c.sourceId);
    if (/UNPROVEN/.test(entry?.licence || "") && !sourceRule(c.sourceId).licence) unproven.add(c.sourceId);
    const r = makeFact(c, { entry, town: name, county: town.county, today });
    if (r.refused === NEVER) { if (typeof c.raw === "number" && !held.has(c.id)) held.set(c.id, c.sourceId); continue; }
    if (r.refused) {
      leftOut.push({ id: c.id, why: r.refused });
      if (r.refused === "margin of error over a third") done.add(c.id); // a copy of the same figure without its margin is not better
      continue;
    }
    if (sourceRule(c.sourceId).permission === "unclear" && !allow.has(c.sourceId)) { if (!held.has(c.id)) held.set(c.id, c.sourceId); continue; }
    done.add(c.id);
    facts.push(r.fact);
  }
  return { facts, leftOut, held: [...held].filter(([id]) => !done.has(id)).map(([, sourceId]) => sourceId), unproven: [...unproven] };
}
