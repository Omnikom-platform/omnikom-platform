// Google Ads Keyword Planner CSV importer (free Google Ads account; the owner exports "Keyword ideas" as CSV and gives us the file).
// Free accounts show volume RANGES ("1K - 10K"): a range becomes a sourced number with estimate:true (value = midpoint, range kept).
// Usage: node research-kwp.mjs <target> [--place "<Place, ST>"] --file export.csv [--file more.csv] [--dir DIR (default <pewp>/inputs/keyword-planner)] [--cwd DIR]
// Keyword Planner is set to ONE place in Google's tool and the export does not say which. The place of a file is its folder
// (inputs/keyword-planner/<Place, ST>/export.csv) or the --place before its --file; a file with neither is read as the country.
// Reads UTF-16 (the Google export default) or UTF-8, tab or comma separated, with Google's preamble lines. Never invents: a row
// without a parseable volume keeps volume:null with source "NOT MEASURED". The file is copied into <pewp>/cache/keyword-planner/.
// Output: research/kwp.json { files:[...], keywords:[{query, volume, value, competition, byPlace:[{place, volume, value, file}]}], refused?:[{place, file, why}] }.
// volume and value come from ONE place, named in volume.location (see pick()). No readable file => BLOCKED (exit 3).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Blocked, Usage, context, needBusiness, runCli, writeStep, writeBlocked, readStep, factor, notMeasured, parseRange, mid, normQuery, allPlaces, placeInQuery, placesOf, knownPlaces, barePlace, isCityPlace, US_STATE_CODES } from "./research-lib.mjs";

const UNBLOCK = "in Google Ads > Tools > Keyword Planner > Discover new keywords, enter the seeds, set the location to the business market, download 'Keyword ideas' as CSV, and give its path (--file) or drop it in <pewp>/inputs/keyword-planner/<the place it was set to, as 'Town, ST'>/";
const NOT_STATED = "place not stated, read as the country";
const WHY_REFUSED = "not one of the client's places, a county, metro or state written in full, or the country";
const WIDTH = { town: 0, county: 1, metro: 2, state: 3, country: 4 };
const cityOf = (label) => barePlace(label).replace(/,\s*[A-Za-z]{2}$/, "").toLowerCase();
const widthOf = (city, state) => (/\bcounty$/i.test(city) ? "county" : /\bmetro(politan)?( area)?$/i.test(city) ? "metro" : isCityPlace({ city, state }) ? "town" : "state");

export function decodeFile(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString("utf16le");
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString("utf8");
  if (buf.length > 3 && buf[1] === 0 && buf[3] === 0) return buf.toString("utf16le"); // UTF-16LE without a BOM
  return buf.toString("utf8");
}
export function splitRow(line, delim) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === delim) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}
export function parseKeywordPlanner(text) {
  const lines = text.replace(/\r/g, "").split("\n");
  const hi = lines.findIndex((l) => /^"?keyword"?[\t,]/i.test(l.trim()));
  if (hi < 0) throw new Error("no header row starting with 'Keyword' (is this a Keyword Planner export?)");
  const delim = lines[hi].includes("\t") ? "\t" : ",";
  const head = splitRow(lines[hi], delim).map((h) => h.toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  const c = { kw: 0, vol: col(/^avg\.? monthly searches/), comp: col(/^competition$/), compIdx: col(/competition \(indexed/), lo: col(/top of page bid \(low/), hi: col(/top of page bid \(high/), cur: col(/^currency/) };
  if (c.vol < 0) throw new Error("no 'Avg. monthly searches' column");
  const dateLine = lines.slice(0, hi).join(" ").match(/(\d{4}-\d{2}-\d{2})/);
  const rows = [];
  for (const l of lines.slice(hi + 1)) {
    if (!l.trim()) continue;
    const f = splitRow(l, delim);
    const kw = normQuery(f[c.kw]);
    if (!kw) continue;
    const money = (s) => { const n = Number(String(s ?? "").replace(/[^0-9.]/g, "")); return s && Number.isFinite(n) && n > 0 ? n : null; };
    const lo = c.lo >= 0 ? money(f[c.lo]) : null, hi2 = c.hi >= 0 ? money(f[c.hi]) : null;
    rows.push({ query: kw, range: parseRange(f[c.vol]), rawVolume: f[c.vol] ?? "", competition: c.comp >= 0 ? f[c.comp] || null : null, competitionIndex: c.compIdx >= 0 ? Number(f[c.compIdx]) || null : null,
      bid: lo != null || hi2 != null ? { low: lo, high: hi2, currency: c.cur >= 0 ? f[c.cur] || "USD" : "USD" } : null });
  }
  return { exportDate: dateLine ? dateLine[1] : null, rows };
}

// A folder or --place name -> { place, width, city }, or null when it is no place this run can stand behind.
function readPlace(ctx, known, name) {
  const n = String(name).trim(), country = String(ctx.market.country);
  const countryNames = [country.toLowerCase(), ...(country.toUpperCase() === "US" ? ["usa", "united states", "united states of america"] : [])];
  if (countryNames.includes(n.toLowerCase())) return { place: country, width: "country", city: null };
  const m = n.match(/^(.*?),\s*([A-Za-z]{2})$/), city = (m ? m[1] : n).trim(), st = m ? m[2].toUpperCase() : null;
  const stateName = !st && US_STATE_CODES[city.toLowerCase()]?.toUpperCase(); // "New York" is the state, "New York, NY" the city
  if (stateName) return { place: n, width: "state", city: city.toLowerCase(), state: stateName };
  const p = known.find((x) => x.city.toLowerCase() === city.toLowerCase() && (!st || !x.state || x.state.toUpperCase() === st));
  if (p) return { place: p.label, width: widthOf(p.city, st || p.state), city: p.city.toLowerCase(), state: p.state || st };
  const width = widthOf(city, st);
  if (width === "county" || width === "metro") return { place: n, width, city: city.toLowerCase(), state: st };
  return null;
}

// The one place whose numbers stand for a phrase.
// The phrase names a town: the widest place held (people outside the town search it too).
// It names none: the smallest place held that the client serves, in the client's own order.
// A place that cannot hold the searches (a town not served, another town than the one named, a county or state of another state) is
// never used: with only such places held there is no volume, and the source names them. When the chosen place shows no number, the
// next one that can hold them and shows one stands in, and the source says so.
function pick(entries, query, known, homeStates) {
  const named = placeInQuery(query, known), town = named && widthOf(named.city, named.state) === "town" ? named : null;
  const states = town ? [town.state].filter(Boolean) : homeStates;
  const holds = (e) => (e.width === "town" ? (town ? e.city === town.city.toLowerCase() : e.served) : !e.state || !states.length || states.includes(e.state));
  const sorted = entries.filter(holds).sort((a, b) => (town ? -1 : 1) * (WIDTH[a.width] - WIDTH[b.width]) || a.turn - b.turn);
  if (!sorted.length) return { volume: notMeasured(`no file for this client's place; held for: ${entries.map((e) => e.place).join(", ")}`), value: null, competition: null };
  const chosen = sorted[0], best = sorted.find((e) => e.volume.value != null) || chosen;
  return best === chosen ? best : { ...best, volume: { ...best.volume, source: `${best.volume.source}; the ${chosen.place} file showed no number for this phrase` } };
}

// every export under the inputs folder: straight in it (no place) or one folder down (the folder is the place); a folder without one is named
function filesIn(inDir) {
  const isExport = (f) => /\.(csv|tsv|txt)$/i.test(f);
  return fs.readdirSync(inDir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(inDir, e.name);
    if (!e.isDirectory()) return isExport(e.name) ? [{ file: at, place: null }] : [];
    const own = fs.readdirSync(at).filter(isExport).map((f) => ({ file: path.join(at, f), place: null })); // run() reads the place from the folder
    return own.length ? own : [{ file: at, place: e.name, why: "no .csv, .tsv or .txt export straight in this folder" }];
  });
}

// files: paths, or { file, place } where --place named it
export async function run(ctx, { files = [], dir = null } = {}) {
  needBusiness(ctx);
  const inDir = dir || path.join(ctx.pewp, "inputs", "keyword-planner");
  const all = files.map((f) => (typeof f === "string" ? { file: f, place: null } : f));
  if (!all.length && fs.existsSync(inDir)) all.push(...filesIn(inDir));
  if (!all.length) { writeBlocked(ctx, "kwp", UNBLOCK); throw new Blocked(UNBLOCK); }
  const known = allPlaces(ctx, (name) => readStep(ctx, name));
  const order = placesOf(ctx.business).map(cityOf);
  const homeStates = knownPlaces(ctx.business).map((p) => p.state || US_STATE_CODES[p.city.toLowerCase()]?.toUpperCase()).filter(Boolean);
  const served = new Set([...order, ...knownPlaces(ctx.business).map((p) => p.city.toLowerCase())]);
  const keywords = new Map(), used = [], refused = [];
  for (const { file, place: given, why } of all) {
    if (why) { refused.push({ place: given, file, why }); continue; }
    // a --file that lies in a town folder of the inputs takes that folder's place
    const folder = path.resolve(path.dirname(path.dirname(file))) === path.resolve(inDir) ? path.basename(path.dirname(file)) : null;
    const name = given ?? folder;
    const stated = name != null ? readPlace(ctx, known, name) : null;
    if (name != null && !stated) { refused.push({ place: name, file, why: WHY_REFUSED }); continue; }
    const where = stated || { place: ctx.market.country, width: "country", city: null };
    const at = order.indexOf(where.city), turn = at >= 0 ? at : order.length;
    if (!fs.existsSync(file)) throw new Blocked(`${file} does not exist: ${UNBLOCK}`);
    const buf = fs.readFileSync(file);
    const parsed = parseKeywordPlanner(decodeFile(buf));
    const copy = path.join(ctx.pewp, "cache", "keyword-planner", `${createHash("sha256").update(buf).digest("hex").slice(0, 12)}-${path.basename(file)}`);
    fs.mkdirSync(path.dirname(copy), { recursive: true }); fs.writeFileSync(copy, buf);
    const fetchedAt = parsed.exportDate ? `${parsed.exportDate}T00:00:00.000Z` : fs.statSync(file).mtime.toISOString();
    const location = stated ? `${where.place}, from ${given != null ? "--place" : "its folder"}` : `business market ${ctx.market.country}; ${NOT_STATED}`;
    const f = factor(`Google Ads Keyword Planner export ${path.basename(file)} (owner-supplied; location = ${location})`, fetchedAt, copy, { location: where.place });
    const noNumber = (n) => ({ ...n, source: `${n.source}: no number shown by the planner, which is not zero demand`, location: where.place });
    used.push({ file, cacheFile: copy, exportDate: parsed.exportDate, rows: parsed.rows.length, place: where.place, ...(stated ? {} : { note: NOT_STATED }) });
    // a 0 for a town, county or state is a rounded-away number, not zero demand; for the whole country it is a measured 0 (test-research-no-volume.mjs)
    for (const r of parsed.rows) {
      const isRange = r.range && r.range.lo !== r.range.hi;
      const row = {
        query: r.query,
        volume: r.range && (r.range.hi > 0 || where.width === "country") ? f(mid(r.range), { estimate: isRange, range: [r.range.lo, r.range.hi], unit: "average monthly searches (Keyword Planner)" }) : noNumber({ ...notMeasured(`Keyword Planner gave no volume for this row ("${r.rawVolume}")`), cacheFile: copy }),
        value: r.bid && (r.bid.low != null || r.bid.high != null) ? f(Math.round(((r.bid.low ?? r.bid.high) + (r.bid.high ?? r.bid.low)) / 2 * 100) / 100, { estimate: true, unit: `${r.bid.currency} per click, midpoint of the top-of-page bid range`, range: [r.bid.low, r.bid.high] }) : null,
        competition: r.competition, // advertiser competition, NOT SEO difficulty: never used as difficulty
      };
      // one number per phrase AND place: the later export date wins; on the same date, the larger number
      const places = keywords.get(r.query) || new Map(), key = where.place.toLowerCase(), prev = places.get(key);
      if (!prev || fetchedAt > prev.fetchedAt || (fetchedAt === prev.fetchedAt && (row.volume.value ?? -1) > (prev.volume.value ?? -1)))
        places.set(key, { ...row, fetchedAt, place: where.place, width: where.width, city: where.city, state: where.state, served: served.has(where.city), turn, file });
      keywords.set(r.query, places);
    }
  }
  if (!used.length) {
    const why = `no Keyword Planner file could be read: ${refused.map((x) => `"${x.place}": ${x.why}`).join("; ")} | ${UNBLOCK}`;
    writeBlocked(ctx, "kwp", why); throw new Blocked(why);
  }
  const rows = [...keywords.entries()].map(([query, places]) => {
    const entries = [...places.values()], best = pick(entries, query, known, homeStates);
    return { query, volume: best.volume, value: best.value, competition: best.competition, byPlace: entries.map((e) => ({ place: e.place, volume: e.volume, value: e.value, file: e.file })) };
  });
  return writeStep(ctx, "kwp", { files: used, keywords: rows, ...(refused.length ? { refused } : {}) });
}

// --place names the place of the --file that follows it, so the two are read in the order given
function filesOf(argv) {
  const out = [], usage = '--place "<Place, ST>" goes before the --file it is for';
  let place = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--place") { if (place != null || argv[i + 1] == null) throw new Usage(usage); place = argv[++i]; }
    else if (argv[i] === "--file") { if (argv[i + 1] == null) throw new Usage("--file needs the path of an export"); out.push({ file: argv[++i], place }); place = null; }
  }
  if (place != null) throw new Usage(usage);
  return out;
}

await runCli(import.meta.url, 'node research-kwp.mjs <target> [--place "<Place, ST>"] --file export.csv [--dir DIR] [--cwd DIR]', [], async (a) => {
  const ctx = context(a._[0], { cwd: a.get("cwd") || process.cwd() });
  const r = await run(ctx, { files: filesOf(process.argv.slice(2)), dir: a.get("dir") });
  const unstated = r.files.filter((f) => f.note).length;
  return `OK kwp: ${r.keywords.length} keywords from ${r.files.length} file(s), ${r.keywords.filter((k) => k.volume.estimate).length} volumes are ranges (estimate)`
    + (unstated ? `; ${unstated} file(s): ${NOT_STATED}` : "")
    + (r.refused ? `; NOT READ: ${r.refused.map((x) => `"${x.place}" (${x.why})`).join("; ")}` : "")
    + ` -> ${path.join(ctx.rdir, "kwp.json")}`;
});
