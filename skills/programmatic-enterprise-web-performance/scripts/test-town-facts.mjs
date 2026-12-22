// Usage: node test-town-facts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of town-facts.mjs / lib-town-facts.mjs (TOWN-FACTS slice 1): the town files a client already has are read into
// plan/programmatic-data.json, one dated, sourced, licensed fact each, and the REAL gate GT-009 reads the result.
// Every town, county and figure here is made up. No network.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main, testTmp, walk, J, W, checker } from "./lib-test-kit.mjs";
import { isMain } from "./lib-main.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const A = process.argv.slice(2);
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : HERE);
// a mutant copy of scripts/ has no factory/ above it: the writer's word list is named here for it
process.env.PEWP_FAIR ??= path.join(HERE, "..", "..", "..", "factory", "gen", "writer", "checks.mjs");

const TODAY = "2026-12-22";
const ACS = (t) => "census-acs5-" + t;

// ---- the made-up source folder ----------------------------------------------------------------------------------------
function sourceFolder(dir) {
  const src = (id, licence, age, more = {}) => ({ id, name: "Made-up " + id, url: "https://example.test/" + id, licence, maxPeriodAgeDays: age, citation: "Source: made-up " + id, ...more });
  W(path.join(dir, "sources.json"), { sources: [
    src("zillow-zhvi", "made-up terms", 120), src("zillow-zhvi-sfr", "as zillow-zhvi", 120),
    src("redfin-city", "No reuse text found (UNPROVEN)", 120), src("freddie-pmms", "attribution", 120),
    src("census-bps", "US government work", 550, { notice: "Made-up census notice." }), src("ca-dof-e5", "public", 550),
    src("fhfa-cll", "US government work", 550), src("osm-walk", "ODbL 1.0", 120), src("licenceless-src", "", 550), src("dateless-src", "public", 550),
    ...["b25003", "b25035", "b25064", "b08301", "b08303", "b25018"].map((t) => src(ACS(t), "US government work", 800)),
  ] });
  const rf = { medianSale: 309500, medianDaysOnMarket: 23, monthsOfSupply: 2.1, homesSold: 174 };
  const city = (name, county, zhvi, more = {}) => ({ name, county, metro: "Marrow City, OH", zhvi, zhviChange1y: -1.5, ...more });
  W(path.join(dir, "market.json"), {
    zillow: { month: "2026-11-30", read: "2026-12-20" }, redfin: { period: "2026-09-01 to 2026-11-30", read: "2026-12-20" },
    cities: {
      "marrow-creek": city("Marrow Creek", "Tallow County", 311200, { redfin: rf }),
      quillfield: city("Quillfield", "Ember County", 287400, { redfin: rf }),
      "hollow-pine": city("Hollow Pine", "Tallow County", 199100),
      "twin-ford": city("Twin Ford", "Tallow County", 250100), "twin-ford-east": city("Twin Ford", "Ember County", 260100),
      "sable-run": { name: "Sable Run", zhvi: 240300 },
      paradise: { name: "Paradise", metro: "Made Metro, CA", zhvi: 410500 },
    },
  });
  const x = (value, s, period) => ({ value, src: s, period });
  W(path.join(dir, "market-extra.json"), {
    read: { "census-bps": "2026-12-20", "fhfa-cll": "2026-12-20", "freddie-pmms": "2026-12-20", "ca-dof-e5": "2026-12-20", "gone-src": "2026-12-20", "licenceless-src": "2026-12-20" },
    cities: {
      "marrow-creek": {
        rate30y: x(7.15, "freddie-pmms", "2026-12-17"), unitsPermitted: x(88, "census-bps", "2025"), loanLimit1Unit: x(806500, "fhfa-cll", "2026"),
        medianHouseholdIncome: x(91500, "census-bps", "2025"), population: x(12840, "ca-dof-e5", "2026-01-01"),
        singleDetachedPct: x(71.5, "ca-dof-e5", "2026-01-01"), unitsPermitted1Unit: x(52, "census-bps", "2025"),
      },
      quillfield: {
        unitsPermitted: x(41, "census-bps", "2025"), loanLimit1Unit: x(806500, "fhfa-cll", "2026"), population: x(9310, "ca-dof-e5", "2026-01-01"),
        vacancyRatePct: x(4, "gone-src", "2026-01-01"), housingUnits: x(3900, "licenceless-src", "2026-01-01"), typicalRent: x(1800, "dateless-src", "2026-01-01"),
      },
    },
  });
  W(path.join(dir, "census-cities.json"), { vintage: "2020-2024", read: "2026-12-10 (the first towns)", cities: {
    "marrow-creek": {
      name: "Marrow Creek",
      B25003: { B25003_001: [1000, 50], B25003_002: [657, 40] }, B25035: { B25035_001: [1988, 3] },
      B25064: { B25064_001: [3501, null] }, B25064_topCoded: true,
      B08301: { B08301_001: [2000, 100], B08301_003: [1200, 90], B08301_010: [10, 9], B08301_021: [400, 30] },
      B25018: { B25018_001: [4.9, 0.1] }, B08303: { B08303_001: [1600, 90], B08303_002: [800, 60], ...Object.fromEntries([3, 4, 5, 6, 7, 12, 13].map((i) => ["B08303_" + String(i).padStart(3, "0"), [40, 12]])) },
    },
  } });
  W(path.join(dir, "osm-walk.json"), { meta: { read: "2026-12-11", radiusM: 1200 }, cities: {
    "marrow-creek": { shops: 12, cafes: 3, parks: 4, schools: 1, ok: true }, quillfield: { shops: 99, ok: false },
  } });
  const src2 = (t) => "U.S. Census Bureau, made-up table " + t + " (api.census.gov/data/2024/acs/acs5)";
  const f = (label, value, t = "B25077") => ({ label, value, source: src2(t), date: "2026-11-30" });
  W(path.join(dir, "city-facts.json"), { release: { years: "2020-2024" }, cities: { "Quillfield, TX": { facts: [
    f("Median value of owner-occupied homes", "$222,100"), f("Median yearly property tax paid", "$3,190", "B25103"),
    f("Homes lived in by their owner", "61%", "B25003"), f("Median number of rooms in a home", "4.9", "B25018"),
    f("Median household income", "$91,506", "B19013"), f("Median age of residents", "39.1 years", "B01002"), f("Average household size", "2.90 people", "B25010"),
    { label: "Median monthly rent", value: "$1,933", source: src2("B25064") }, { label: "Housing units", value: "5,579", date: "2026-11-30" }, f("Population", "9,120", "B01003"),
    { label: "Average travel time to work", value: "27 minutes", source: "Made-up broker data center", date: "2026-11-30" },
  ] } } });
}

const TOWNS = ["/marrow-creek-oh/", "/quillfield-oh/", "/quillfield-tx/"];
function pewpFolder(dir) {
  const pg = (p, location, programmatic = true) => ({ path: p, location, programmatic });
  W(path.join(dir, "plan", "sitemap.json"), { pages: [
    pg("/marrow-creek-oh/", "Marrow Creek, OH"), pg("/quillfield-oh/", "Quillfield, OH"), pg("/quillfield-tx/", "Quillfield, Texas"),
    pg("/hollow-pine-oh/", "Hollow Pine, OH"), pg("/quillfield-bare/", "Quillfield"), pg("/dunmore-flats-tx/", "Dunmore Flats, TX"),
    pg("/twin-ford-oh/", "Twin Ford, OH"), pg("/sable-run-oh/", "Sable Run, OH"), pg("/paradise-ca/", "Paradise, CA"),
    pg("/guide/", null), pg("/about/", null, false),
  ] });
  W(path.join(dir, "business.json"), { domain: "example.test" });
  W(path.join(dir, "plan", "programmatic.json"), { gate: { minWords: 30, minUniqueWords: 10, minLocalFacts: 4, maxSimilarity: 0.9, shingleSize: 5 }, groups: [{ id: "g-city", pages: TOWNS }] });
  W(path.join(dir, "plan", "programmatic-data.json"), { note: "kept note", records: {
    "/marrow-creek-oh/": { facts: [{ label: "trail", value: "Heron Loop Trail", source: "hand sheet", date: "2026-12-01" }] },
    "/quillfield-oh/": { facts: [] },
  } });
}

const hashes = (d) => walk(d).sort().map((f) => path.relative(d, f) + " " + crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex")).join("\n");

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = testTmp("pewp-town-");
  const src = path.join(tmp, "source"), pewp = path.join(tmp, "pewp"), site = path.join(tmp, "site");
  sourceFolder(src);
  pewpFolder(pewp);
  const dataFile = path.join(pewp, "plan", "programmatic-data.json"), repFile = path.join(tmp, "report.json");
  const run = (extra = [], today = TODAY) => spawnSync(process.execPath, [path.join(dir, "town-facts.mjs"), pewp, "--import", src, "--today", today, "--json", repFile, ...extra], { encoding: "utf8", timeout: 60000 });
  const data = () => (fs.existsSync(dataFile) ? J(dataFile) : { records: {} });
  const facts = (p) => data().records?.[p]?.facts || [];
  const fact = (p, id) => facts(p).find((f) => f.id === id);
  const rep = () => (fs.existsSync(repFile) ? J(repFile) : {});
  const listed = (p, id, re) => (rep().listed || []).some((l) => l.path === p && l.id === id && re.test(l.why));
  const ZIL = ["--allow", "zillow-zhvi", "--allow", "zillow-zhvi-sfr"];

  // ---- the default run: "yes" sources only
  const before = hashes(src);
  const r1 = run();
  const out = String(r1.stdout) + String(r1.stderr);
  check("run: the import exits 0", r1.status === 0, r1.status + " " + out);
  check("readonly: the source folder is byte-identical after the run", hashes(src) === before, "changed");
  const m = "/marrow-creek-oh/", qo = "/quillfield-oh/", qt = "/quillfield-tx/";
  const own = fact(m, "ownerOccPct");
  check("shape: a fact carries every field", own && ["id", "label", "value", "raw", "unit", "scope", "period", "date", "source", "url", "licence", "notice", "text"].every((k) => k in own), JSON.stringify(own));
  check("shape: the value is the text a page prints, raw the number", own?.value === "65.7%" && own?.raw === 65.7 && own?.date === "2026-12-10", JSON.stringify(own));
  check("shape: every fact's text is a sentence with its value in it, and the gate can find the value", TOWNS.every((p) => facts(p).filter((f) => f.id).length >= 3 && facts(p).filter((f) => f.id).every((f) => f.text.includes(f.value) && f.text.endsWith(".") && f.value.replace(/\s/g, "").length >= 4)), JSON.stringify(TOWNS.map(facts)));
  check("shape: a held figure is printed as this tool prints it, with its unit", fact(qt, "propertyTax")?.value === "$3,190" && fact(qt, "population")?.value === "9,120 people" && fact(qt, "population").text === "Quillfield had 9,120 people in 2020-2024.", JSON.stringify(fact(qt, "population")));
  check("shape: the sentence of a short share reads once, and says what it is a share of", fact(qt, "ownerOccPct")?.text === "In Quillfield, 61% of occupied homes are lived in by their owner, in 2020-2024.", JSON.stringify(fact(qt, "ownerOccPct")));
  check("left out: the four counts of a town whose map read failed are counted", rep().leftOut?.["no value"] === 4, JSON.stringify(rep().leftOut));
  check("shape: a count around the center says the distance that was measured, not a walking time", fact(m, "walkShops")?.text === "OpenStreetMap shows 12 shops within 1,200 meters of the center of Marrow Creek, as of December 11, 2026." && !/walk of/.test(fact(m, "walkShops").label), JSON.stringify(fact(m, "walkShops")));
  check("shape: a commute share is a share of trips to work, not of all workers (those at home are not in it)", fact(m, "commuteUnder30minPct")?.text === "In Marrow Creek, 62.5% of trips to work took under 30 minutes, in 2020-2024." && /trips to work took an hour or more/.test(fact(m, "commute60minPlusPct")?.text), JSON.stringify([fact(m, "commuteUnder30minPct"), fact(m, "commute60minPlusPct")]));
  check("shape: a count is written with its unit", fact(m, "walkSchools")?.value === "1 school" && fact(qt, "medianRooms")?.value === "4.9 rooms" && fact(qt, "ownerOccPct")?.value === "61% of occupied homes", JSON.stringify([fact(m, "walkSchools"), fact(qt, "medianRooms"), fact(qt, "ownerOccPct")]));
  check("cap: a capped median reads 'or more' and says capped", fact(m, "medianGrossRent")?.value === "$3,500 or more a month" && fact(m, "medianGrossRent")?.capped === true && !("capped" in (fact(m, "ownerOccPct") || { capped: 1 })), JSON.stringify(fact(m, "medianGrossRent")));

  check("national: the mortgage rate is not written as a town fact", facts(m).length > 0 && !fact(m, "rate30y") && !JSON.stringify(data()).includes("7.15") && rep().leftOut?.["national figure"] >= 1, JSON.stringify(rep().leftOut));
  check("county: a county figure names its county in its label, on two towns of two counties", fact(m, "loanLimit1Unit")?.scope === "county" && fact(m, "loanLimit1Unit").label.includes("Tallow County") && fact(qo, "loanLimit1Unit")?.label.includes("Ember County"), JSON.stringify([fact(m, "loanLimit1Unit"), fact(qo, "loanLimit1Unit")]));

  check("match: two towns of one name in two states get their own figures", fact(qt, "acsHomeValue")?.value === "$222,100" && !fact(qt, "unitsPermitted") && !fact(qo, "acsHomeValue") && fact(qo, "unitsPermitted")?.raw === 41, JSON.stringify([facts(qo), facts(qt)]));
  const um = (p, re) => (rep().unmatched || []).some((u) => u.path === p && re.test(u.why)) && !facts(p).length;
  check("match: a location without a state is left out and listed", um("/quillfield-bare/", /no state/), JSON.stringify(rep().unmatched));
  check("match: a town the files do not hold is left out and listed", um("/dunmore-flats-tx/", /not held/), JSON.stringify(rep().unmatched));
  check("match: two held towns of one name and state are left out and listed", um("/twin-ford-oh/", /two/), JSON.stringify(rep().unmatched));
  check("match: a held town whose files name no state is left out and listed", um("/sable-run-oh/", /state/), JSON.stringify(rep().unmatched));
  check("match: a name two places of one state share is left out and listed", um("/paradise-ca/", /two places/), JSON.stringify(rep().unmatched));
  check("match: a programmatic page with no location is listed, not guessed", JSON.stringify(rep().noLocation) === '["/guide/"]', JSON.stringify(rep().noLocation));

  check("refused: a fact without a source is refused and named", !fact(qo, "vacancyRatePct") && listed(qo, "vacancyRatePct", /no source/) && !fact(qt, "housingUnits") && listed(qt, "housingUnits", /no source/), JSON.stringify(rep().listed));
  check("refused: a fact without a date is refused and named", !fact(qt, "medianGrossRent") && listed(qt, "medianGrossRent", /no date/) && !fact(qo, "typicalRent") && listed(qo, "typicalRent", /no date/), JSON.stringify(rep().listed));
  check("refused: a fact without a licence is refused and named", !fact(qo, "housingUnits") && listed(qo, "housingUnits", /no licence/), JSON.stringify(rep().listed));
  check("refused: a figure of city-facts.json that is not from the Census gets no Census licence", !fact(qt, "meanCommute") && listed(qt, "meanCommute", /no licence/), JSON.stringify(fact(qt, "meanCommute")));
  check("refused: the refusals are printed by town and fact", /REFUSED \/quillfield-oh\/ vacancyRatePct: no source/.test(out), out);

  check("margin: a margin of error over a third of the figure leaves the fact out", !fact(m, "transitPct") && !!fact(m, "droveAlonePct") && rep().leftOut?.["margin of error over a third"] === 1, JSON.stringify(rep().leftOut));
  check("people: income, age and household size are left out and counted", !/income|\$91|39\.1|2\.90/i.test(JSON.stringify(data())) && rep().leftOut?.["about who lives there"] === 4, JSON.stringify(rep().leftOut));

  check("homes: a figure about single-family houses is about homes, not about people", fact(m, "singleDetachedPct")?.value === "71.5%" && fact(m, "unitsPermitted1Unit")?.raw === 52, JSON.stringify(rep().leftOut));

  check("permission: by default no unclear and no refused source is written", !fact(m, "zhvi") && !fact(m, "medianSale") && !JSON.stringify(data()).includes("311,200") && !JSON.stringify(data()).includes("309,500"), JSON.stringify(facts(m)));
  check("permission: the output counts and names all three", /yes: \d+ fact\(s\) written/.test(out) && /unclear zillow-zhvi: \d+ held back/.test(out) && /no redfin-city: 8 held back, never written/.test(out), out);
  check("permission: the sources with an UNPROVEN licence are listed", /licence UNPROVEN: [^\n]*redfin-city/.test(out), out);

  check("short: a town under the gate's 4 facts is listed by name", (rep().short || []).some((s) => s.path === "/hollow-pine-oh/" && s.town === "Hollow Pine" && s.facts === 0 && s.need === 4) && /SHORT \/hollow-pine-oh\/ Hollow Pine: 0 of 4/.test(out), JSON.stringify(rep().short) + out);
  check("keep: the hand-made fact and the note stay", facts(m).some((f) => f.value === "Heron Loop Trail" && f.source === "hand sheet" && !f.importedFrom) && data().note === "kept note", JSON.stringify(data()));
  const bytes = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : "";
  run();
  check("keep: a second run changes nothing", bytes.length > 0 && fs.readFileSync(dataFile, "utf8") === bytes, "differs");

  // ---- a second folder adds what the first did not give and replaces nothing of it
  const src2nd = path.join(tmp, "second");
  W(path.join(src2nd, "city-facts.json"), { release: { years: "2020-2024" }, cities: { "Marrow Creek, OH": { facts: [
    { label: "Homes lived in by their owner", value: "70%", source: "U.S. Census Bureau, made-up", date: "2026-11-30" },
    { label: "Median yearly property tax paid", value: "$2,950", source: "U.S. Census Bureau, made-up", date: "2026-11-30" },
    { label: "Median value of owner-occupied homes", value: "more than $2,000,000", source: "U.S. Census Bureau, made-up", date: "2026-11-30" },
  ] } } });
  const out2nd = String(run(["--import", src2nd]).stdout);
  check("folders: a second folder adds what is new and replaces nothing of the first", fact(m, "propertyTax")?.value === "$2,950" && fact(m, "ownerOccPct")?.value === "65.7%" && facts(m).filter((f) => f.id === "ownerOccPct").length === 1 && !!fact(m, "medianYearBuilt"), JSON.stringify(facts(m)));

  check("cap: a held 'more than' figure is printed 'or more'", fact(m, "acsHomeValue")?.value === "$2,000,000 or more" && fact(m, "acsHomeValue")?.capped === true && !JSON.stringify(data()).includes("more than"), JSON.stringify(fact(m, "acsHomeValue")));

  check("folders: a figure another folder already gave is said, not counted as written", /kept from another folder: 1\b/.test(out2nd) && /; yes: 2 fact/.test(out2nd), out2nd);

  // ---- a folder with the same file names is another folder; the newer figure of one id wins, whichever folder is read last
  const third = path.join(tmp, "third");
  const tax = (value, date) => W(path.join(third, "city-facts.json"), { release: { years: "2020-2024" }, cities: { "Marrow Creek, OH": { facts: [
    { label: "Median yearly property tax paid", value, source: "U.S. Census Bureau, made-up", date }, { label: "Housing units", value: "5,100", source: "U.S. Census Bureau, made-up", date },
  ] } } });
  tax("$2,111", "2026-11-01");
  run(["--import", third]);
  check("folders: two folders that both hold city-facts.json do not take each other's facts", fact(m, "propertyTax")?.value === "$2,950" && !!fact(m, "acsHomeValue") && fact(m, "housingUnits")?.value === "5,100 homes", JSON.stringify(facts(m)));
  tax("$3,040", "2026-12-15");
  run(["--import", third]);
  check("folders: the newer figure of the same fact replaces the older one of another folder, once", fact(m, "propertyTax")?.value === "$3,040" && facts(m).filter((f) => f.id === "propertyTax").length === 1 && !!fact(m, "acsHomeValue"), JSON.stringify(facts(m)));
  const figures = () => JSON.stringify(facts(m).map((f) => [f.id, f.value]).sort()), three = figures();
  for (const d of [src2nd, src, third]) run(["--import", d]);
  check("folders: reading all three again changes no figure", facts(m).length > 5 && figures() === three, figures());
  W(path.join(tmp, "empty", "notes.txt"), "nothing");
  const none = run(["--import", path.join(tmp, "empty")]);
  check("folders: a folder without one town file cannot be judged (exit 2), and changes nothing", none.status === 2 && /no town file/.test(none.stderr) && figures() === three, none.status + " " + none.stdout + none.stderr);

  // ---- the label filter refuses by what a figure means, not by a group of letters
  const lib = await import(pathToFileURL(path.join(dir, "lib-town-facts.mjs")).href);
  const made = (label) => lib.makeFact({ id: "singleDetachedPct", label, raw: 56, sourceId: "census-acs5", date: "2026-11-30", period: "2020-2024" }, { entry: { citation: "made-up" }, town: "Marrow Creek", county: null, today: TODAY });
  check("homes: the label 'detached single-family houses' is a fact", made("detached single-family houses").fact?.value === "56.0%", JSON.stringify(made("detached single-family houses")));
  check("people: family type, household size and family size are refused", ["Family type", "Average household size", "Average family size", "Households that are families"].every((l) => made(l).refused === "about who lives there"), JSON.stringify(made("Family type")));

  const direct = (id, raw, more = {}) => lib.makeFact({ id, raw, sourceId: "census-acs5", date: "2026-11-30", period: "2020-2024", ...more }, { entry: { citation: "made-up", licence: "made-up", maxPeriodAgeDays: 800 }, town: "Marrow Creek", county: null, today: TODAY });
  check("permission: a known figure from a never-allowed source is no fact, whoever asks", ["redfin-city", "redfin-zip"].every((sourceId) => direct("propertyTax", 3000, { sourceId }).refused === "source never allowed"), JSON.stringify(direct("propertyTax", 3000, { sourceId: "redfin-city" })));
  check("cap: a year at the bottom of the Census scale (1939 or earlier) is not printed as the year", !!direct("medianYearBuilt", 1939).refused && direct("medianYearBuilt", 1940).fact?.value === "1940", JSON.stringify(direct("medianYearBuilt", 1939)));
  check("cap: the Census's codes for 'or less', and for more rooms than its scale has, are not printed as figures", [["acsHomeValue", 9999], ["propertyTax", 199], ["ownerCost", 99], ["medianGrossRent", 99], ["medianRooms", 10]].every(([id, raw]) => direct(id, raw).refused === "end of the Census scale") && direct("propertyTax", 200).fact?.value === "$200", JSON.stringify(direct("propertyTax", 199)));
  check("cap: raw is the figure of the top code, not the code", direct("medianGrossRent", 3501).fact?.raw === 3500, JSON.stringify(direct("medianGrossRent", 3501)));
  const same = direct("housingUnitsChange1y", 0, { period: "2025-01-01 to 2026-01-01" });
  check("shape: no change in the number of homes reads 'unchanged'", same.fact?.value === "unchanged", JSON.stringify(same));

  // ---- "unclear" allowed, "no" never
  const r2 = run([...ZIL, "--allow", "redfin-city", "--allow", "zilow-typo", "--state", "OH"]);
  const out2 = String(r2.stdout) + String(r2.stderr);
  check("permission: --allow writes an unclear source and says so", fact(m, "zhvi")?.value === "$311,200" && fact(m, "zhviChange1y")?.value === "down 1.5%" && /unclear zillow-zhvi: \d+ written because of --allow/.test(out2), out2 + JSON.stringify(facts(m)));
  check("permission: a no source is never written, --allow or not, and says so", !fact(m, "medianSale") && !JSON.stringify(data()).includes("309,500") && /no redfin-city: \d+ held back, never written/.test(out2) && /--allow redfin-city ignored/.test(out2), out2);
  check("permission: an --allow that names no source of the folder is said", /--allow zilow-typo: no figure of that source/.test(out2) && !/--allow zillow-zhvi: no/.test(out2), out2);
  check("match: --state says the state of a held town whose files name none", fact("/sable-run-oh/", "zhvi")?.value === "$240,300", JSON.stringify(facts("/sable-run-oh/")));

  // ---- the real gate GT-009 on made-up built pages
  const words = ["harbor lantern meadow copper willow granite orchard juniper bramble cedar", "falcon marble thistle saddle ember quartz bristle clover dapple fennel", "gorse hazel inkwell jasper kestrel linden mallow nettle osprey pebble"];
  TOWNS.forEach((p, i) => W(path.join(site, p, "index.html"), "<!doctype html><html><body><main><h1>Town " + i + "</h1><p>" + facts(p).map((f) => f.text || f.value).join(" ") + "</p><p>" + words[i] + " " + words[i].split(" ").reverse().join(" ") + "</p></main></body></html>"));
  const gate = () => spawnSync(process.execPath, [path.join(dir, "gate-programmatic.mjs"), pewp, site], { encoding: "utf8", timeout: 60000 });
  const g1 = gate();
  check("gate: GT-009 passes the three town pages on the written file", g1.status === 0, g1.status + " " + g1.stdout + g1.stderr);
  const cut = data();
  if (cut.records?.[qt]?.facts.length) { cut.records[qt].facts.pop(); delete cut.records[qt].facts[0].source; W(dataFile, cut); }
  check("gate: the Texas page holds exactly the 4 facts the gate needs", facts(qt).length === 4, JSON.stringify(facts(qt)));
  const g2 = gate();
  check("gate: GT-009 fails when one of the 4 facts it needs loses its source", g2.status === 1 && /quillfield-tx\/: 3 sourced local facts/.test(g2.stdout), g2.status + " " + g2.stdout);

  // ---- age
  run(ZIL, "2027-04-15");
  check("age: a fact past its source's age limit is taken out and listed", !fact(m, "zhvi") && listed(m, "zhvi", /past its age limit/) && !!fact(m, "unitsPermitted"), JSON.stringify(rep().listed));
  const old = String(run(["--import", third], "2030-01-01").stdout);
  check("age: a fact another folder gave is taken out and listed once it is past its age limit", facts(m).length === 1 && /REFUSED \/marrow-creek-oh\/ unitsPermitted: past its age limit/.test(old), old + JSON.stringify(facts(m)));
  check("keep: the hand-made fact survives every run", facts(m).some((f) => f.value === "Heron Loop Trail"), JSON.stringify(facts(m)));
  check("readonly: the source folder is byte-identical after every run", hashes(src) === before, "changed");

  // ---- the command line
  const h = spawnSync(process.execPath, [path.join(dir, "town-facts.mjs"), "--help"], { encoding: "utf8", timeout: 60000 });
  check("cli: --help prints the usage and exits 0", h.status === 0 && /usage: node town-facts\.mjs/.test(h.stdout), h.status + " " + h.stdout);
  const bad = spawnSync(process.execPath, [path.join(dir, "town-facts.mjs"), pewp, "--import", path.join(tmp, "nowhere")], { encoding: "utf8", timeout: 60000 });
  check("cli: a missing source folder cannot be judged (exit 2)", bad.status === 2 && /not found/.test(bad.stderr), bad.status + " " + bad.stderr);
  const inside = path.join(src, "pewp");
  pewpFolder(inside);
  const wr = spawnSync(process.execPath, [path.join(dir, "town-facts.mjs"), inside, "--import", src], { encoding: "utf8", timeout: 60000 });
  check("cli: a project inside the source folder is refused (exit 2)", wr.status === 2 && /read only/.test(wr.stderr), wr.status + " " + wr.stderr);
  return results;
}

const LIB = "lib-town-facts.mjs";
const MUTANTS = [
  { name: "no age limit", patches: [{ file: LIB, from: "if (age > maxAge)", to: "if (false)" }], expect: [/^age: /] },
  { name: "a town is matched by its name alone", patches: [{ file: LIB, from: 'export const townKey = (name, state) => norm(name) + "|" + state;', to: "export const townKey = (name) => norm(name);" }], expect: [/^match: two towns of one name/] },
  { name: "the refused source is allowed", patches: [{ file: LIB, from: '"redfin-city": { permission: "no"', to: '"redfin-city": { permission: "yes"' }], expect: [/^permission: a known figure from a never/] },
  { name: "a folder is known by its file names alone", patches: [{ file: LIB, from: "path.posix.dirname(f.importedFrom) === folder", to: "facts.some((n) => path.posix.basename(n.importedFrom) === path.posix.basename(f.importedFrom))" }], expect: [/^folders: two folders that both/] },
  { name: "hand-made facts are dropped", patches: [{ file: LIB, from: "if (!f.importedFrom) return true;", to: "if (!f.importedFrom) return false;" }], expect: [/^keep: the hand-made fact and the note/] },
  { name: "the margin of error is not looked at", patches: [{ file: LIB, from: "if (c.moe > Math.abs(c.raw) / 3)", to: "if (false)" }], expect: [/^margin: /] },
  { name: "a national figure is written", patches: [{ file: LIB, from: 'if (row.scope === "national")', to: "if (false)" }], expect: [/^national: /] },
  { name: "a source needs no licence", patches: [{ file: LIB, from: 'if (!licence) return no("no licence");', to: "" }], expect: [/^refused: a fact without a licence/] },
  { name: "any family word is taken for people", patches: [{ file: LIB, from: "families|famil(y|ial) (size|type|status|household)", to: "famil" }], expect: [/^homes: the label/] },
  { name: "income is not counted as about people", patches: [{ file: LIB, from: "if (PEOPLE.test(label))", to: "if (false)" }], expect: [/^people: /] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-town-facts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "TOWN FACTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
