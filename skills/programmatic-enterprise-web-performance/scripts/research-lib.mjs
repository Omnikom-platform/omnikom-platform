// Shared helpers for the S1 intake and S2 research scripts (research-*.mjs, intake.mjs, research.mjs).
// Rules every step follows: a missing source throws Blocked (the CLI prints "BLOCKED: <what unblocks it>" and exits 3);
// every number leaves a step as a sourced number (cache.mjs fact()); nothing is ever invented.
import fs from "node:fs";
import { isMain } from "./lib-main.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locate } from "./state.mjs";
import { fact, cachedFetch } from "./cache.mjs";
import { intentDetail } from "./lib-growth.mjs";
import { RuleMissing } from "./lib-rules.mjs";
import { readPositionFiles, rulesOf } from "./lib-position.mjs";
export { localeOf } from "./lib-rules.mjs";
export { fact, cachedFetch };

export const UA = "OmnikomAudit/1.0 (+https://omnikom.ai)";
export class Blocked extends Error { constructor(unblock) { super(unblock); this.unblock = unblock; } }
export class Usage extends Error {}
export const iso = () => new Date().toISOString();
export const today = () => iso().slice(0, 10);
// A file saved by Windows PowerShell 5.1 or Notepad may start with a UTF-8 BOM, which JSON.parse refuses: strip it.
export const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
export const J = (p, d = null) => { try { return JSON.parse(stripBom(fs.readFileSync(p, "utf8"))); } catch { return d; } };
// A list the caller NAMED on the command line (--seeds-file, --questions-file, ...): a missing or unreadable file is a usage error, never
// "no items" (that would silently run with nothing). Accepts a JSON array, or an object whose `key` is an array.
export function listFile(f, key) {
  let doc;
  try { doc = JSON.parse(stripBom(fs.readFileSync(f, "utf8"))); } catch (e) { throw new Usage(`${f}: ${e.code === "ENOENT" ? "file not found" : `not valid JSON (${e.message})`}`); }
  const list = Array.isArray(doc) ? doc : Array.isArray(doc?.[key]) ? doc[key] : null;
  if (!list) throw new Usage(`${f}: expected a JSON list or an object with a "${key}" list`);
  return list;
}
export const W = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o, null, 1) + "\n"); };
// A wait is never negative or NaN: setTimeout(-1) prints TimeoutNegativeWarning and waits 1 ms (G19: pace() computes "when I may go" minus "now",
// and the clock can tick between the two readings). Anything that is not a finite number of ms is no wait at all.
export const sleep = (ms) => new Promise((r) => setTimeout(r, Number.isFinite(Number(ms)) ? Math.max(0, Number(ms)) : 0));
export const slug = (s) => String(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "") || "x"; // cut at 60, then never end on a hyphen (ids must match c-<slug>)
export const ageDays = (isoDate) => (Date.now() - Date.parse(isoDate)) / 86400000;

// ---- arguments: --flag value, --bool (declared), repeatable options via all() ----
export function parseArgs(argv, bool = []) {
  const B = new Set(bool), pos = [], opt = new Map();
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x.startsWith("--")) {
      const k = x.slice(2);
      if (B.has(k)) opt.set(k, [...(opt.get(k) || []), true]);
      else { opt.set(k, [...(opt.get(k) || []), argv[i + 1]]); i++; }
    } else pos.push(x);
  }
  // num: a value that is not a number is a usage error (exit 2), never NaN: "--gap-ms abc" was NaN, sleep(NaN) waits ~1 ms, and
  // "--max-requests abc" made `requests >= NaN` never true (no cap). Optional { min, int } per option.
  const num = (k, d, { min = -Infinity, int = false } = {}) => {
    if (!opt.has(k)) return d;
    const raw = opt.get(k).at(-1), v = Number(raw);
    if (raw == null || String(raw).trim() === "" || !Number.isFinite(v) || v < min || (int && !Number.isInteger(v)))
      throw new Usage(`--${k} must be ${int ? "a whole number" : "a number"}${min > -Infinity ? ` of at least ${min}` : ""} (got ${raw == null ? "nothing" : JSON.stringify(String(raw))})`);
    return v;
  };
  return { _: pos, has: (k) => opt.has(k), get: (k, d = null) => (opt.has(k) ? opt.get(k).at(-1) : d), num, all: (k) => opt.get(k) || [] };
}

// ---- run a step module from the command line: `export async function run(ctx, opts)` + this ----
// Exit codes are set with process.exitCode, never process.exit(): a step that throws while a sibling fetch is still in flight would crash
// node on Windows (libuv assert, exit 3221226505) instead of exiting with the code below. Every fetch carries a timeout, so the process ends.
export async function runCli(metaUrl, usage, bool, fn) {
  if (!isMain(metaUrl)) return;
  const a = parseArgs(process.argv.slice(2), bool);
  try {
    if (!a._[0]) throw new Usage(usage);
    const r = await fn(a);
    if (r !== undefined) console.log(typeof r === "string" ? r : JSON.stringify(r, null, 1));
  } catch (e) {
    if (e instanceof Blocked && e.skip) { console.log("SKIPPED: " + e.skip); process.exitCode = 4; return; }   // nothing to work on: never a stop
    if (e instanceof Blocked) { console.log(`BLOCKED: ${e.unblock}`); process.exitCode = 3; return; }
    if (e instanceof RuleMissing) { console.log(`BLOCKED: ${e.message}`); process.exitCode = 3; return; } // a ruleset or a locale entry is missing: say what to add, do not guess
    if (e instanceof Usage) { console.error(`usage: ${e.message}`); process.exitCode = 2; return; }
    console.error(e.stack || String(e)); process.exitCode = 1;
  }
}

// ---- where a run lives, and what S1 decided ----
export function context(target, { cwd = process.cwd() } = {}) {
  const loc = locate(target, { cwd });
  const business = J(path.join(loc.pewp, "business.json"));
  return { loc, pewp: loc.pewp, rdir: path.join(loc.pewp, "research"), business, market: business?.market || null, domain: business?.domain || loc.host || null };
}
// NOSITE-BING: ONE answer to "has this business no site?" for every call inside a step that must still run (Bing, Search Console): the position's
// rule site-none (lib-position.mjs rulesOf, the same one plan() uses to skip the site-only steps), or the intake answer "not decided yet" when no position was made.
// A call that reads the business's own site (its Bing statistics, its Search Console property) asks this first and is skipped with the reason "no site".
export const NO_SITE = "no site";
export function noSite(ctx) {
  const { position } = readPositionFiles(ctx.pewp);
  if (position && rulesOf(position).fired.includes("site-none")) return true;
  return String(ctx.business?.domain || "").trim().toLowerCase() === "not decided yet";
}
export function needBusiness(ctx) {
  if (!ctx.business) throw new Blocked(`no ${path.join(ctx.pewp, "business.json")} | unblocks: run S1 intake first (node scripts/intake.mjs <target>) and answer its questions`);
  if (!ctx.market?.country || !ctx.market?.language) throw new Blocked("business.json has no market {country, language}: every volume is per country, so intake must set it");
  return ctx.business;
}
export function writeStep(ctx, name, doc) {
  const out = { step: name, status: "ok", generatedAt: iso(), market: ctx.market, ...doc };
  W(path.join(ctx.rdir, `${name}.json`), out);
  return out;
}
export function writeBlocked(ctx, name, unblock) {
  const out = { step: name, status: "blocked", generatedAt: iso(), market: ctx.market, blocked: unblock };
  W(path.join(ctx.rdir, `${name}.json`), out);
  return out;
}
export const readStep = (ctx, name) => J(path.join(ctx.rdir, `${name}.json`));
// A fact factory bound to one response: f(value, extra) -> sourced number.
export const factor = (source, fetchedAt, cacheFile, base = {}) => (value, extra = {}) => fact(value, source, fetchedAt, cacheFile, { ...base, ...extra });
export const notMeasured = (why, extra = {}) => fact(null, `NOT MEASURED: ${why}`, iso(), null, extra);

// ---- polite pacing; the gap is shortened only for a local test server, never for a real site ----
const nextAt = new Map();
export async function pace(url, gapMs) {
  const host = new URL(url).host;
  const local = /^(127\.0\.0\.1|localhost)(:|$)/.test(host);
  // PEWP_TEST_GAP_MS shortens the gap for a local test server only; a value that is not a number of ms >= 0 is ignored (the real gap applies),
  // and a caller gap that is not a number of ms >= 0 is the polite default of 1 s, never NaN.
  const testGap = local && process.env.PEWP_TEST_GAP_MS != null && process.env.PEWP_TEST_GAP_MS !== "" ? Number(process.env.PEWP_TEST_GAP_MS) : NaN;
  const own = Number.isFinite(Number(gapMs)) && Number(gapMs) >= 0 ? Number(gapMs) : 1000;
  const gap = Number.isFinite(testGap) && testGap >= 0 ? testGap : own;
  const at = Math.max(Date.now(), nextAt.get(host) ?? 0);
  nextAt.set(host, at + gap);
  await sleep(at - Date.now());
}

// ---- words: stop words, a light stemmer, the 80% query match used by the gate (review item 11) ----
const STOP = new Set("a an the and or of in on at to for from by with near me my our your is are was be do does can how what why when which who".split(" "));
export const stem = (w) => {
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 5 && /(ing|ed)$/.test(w)) return w.replace(/(ing|ed)$/, "");
  if (w.length > 4 && /(ch|sh|x|ss|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};
export const tokens = (s) => [...new Set(String(s || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)).map(stem))];
export function queryOverlap(a, b) {
  const A = tokens(a), B = new Set(tokens(b));
  if (!A.length || !B.size) return 0;
  return A.filter((t) => B.has(t)).length / Math.max(A.length, B.size);
}
export const sameQuery = (a, b) => queryOverlap(a, b) >= 0.8;
export const normQuery = (q) => String(q || "").toLowerCase().replace(/\s+/g, " ").trim();

// ---- urls ----
export const domainOf = (u) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return String(u || "").toLowerCase(); } };
export const normUrl = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase(); } catch { return String(u).toLowerCase(); } };
export const pathOf = (u) => { try { return new URL(u).pathname || "/"; } catch { return null; } };

// ---- places the business serves ("Tracy, CA"), and the intent of a query ----
const US_STATES = new Set(["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia"]);
// G16: a location whose name lists several places ("California, New York and Florida", "Tracy; Manteca", "A & B", "A, B, C") is a LABEL, not a place:
// it is never expanded into seeds or tracked as a city. Each serviceArea entry is its own place.
// NATIONAL-MODE: a location written "United States", "nationwide" or "remote" says the business has no city. It is never a place, so it never makes a business local.
// A parenthesis qualifies a place and is no part of its name ("United States (nationwide, where licensed)", "Tracy, CA (home office)"); a name that is only a parenthesis is read as written.
export function barePlace(name) { const s = String(name ?? ""); return s.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").replace(/ ,/g, ",").trim() || s.trim(); }
const NATIONAL_WORD = /^(?:usa|us|nationwide|national|nationally|remote|online|virtual|worldwide|global|anywhere)$/;
export function isNationalPlace(name) {
  const w = barePlace(name).toLowerCase().replace(/\./g, "").replace(/\bunited states(?: of america)?\b/g, "usa").replace(/\bnation[\s-]wide\b/g, "nationwide").split(/[^a-z]+/).filter((x) => x && !/^(?:only|the|across|all|of|over|wide)$/.test(x));
  return w.length > 0 && w.every((x) => NATIONAL_WORD.test(x));
}
export const isPlaceLabel = (name) => / and /i.test(String(name ?? "")) || /[&;]/.test(String(name ?? "")) || (String(name ?? "").match(/,/g) || []).length >= 2;
// the places the writer saves: every business.locations[].serviceArea string, trimmed, once (the writer builds no top-level serviceArea)
const areaPlaces = (business) => [...new Set((business?.locations || []).flatMap((l) => l?.serviceArea || []).map((p) => String(p).trim()).filter(Boolean))];
// when no location lists a service area, the places are the locations' own names ("Tracy, CA"); a label or a national word is no place; a service area that exists wins
export const placesOf = (business) => { const own = areaPlaces(business); return own.length ? own : [...new Set((business?.locations || []).map((l) => String(l?.name ?? "").trim()).filter((n) => n && !isPlaceLabel(n) && !isNationalPlace(n)))]; };
export function knownPlaces(business) {
  const out = new Map();
  const add = (city, state) => {
    const c = barePlace(city || ""); if (!c) return;
    const m = c.match(/^(.*?),\s*([A-Za-z]{2})$/);
    const name = (m ? m[1] : c).trim();
    if (isNationalPlace(name)) return;
    // a whole state ("Florida") is its own place and needs no ", FL" (the address of a Miami office must not turn it into "Florida, FL")
    const st = !m && US_STATES.has(name.toLowerCase()) ? null : (m ? m[2] : state || null);
    const key = name.toLowerCase();
    if (!out.has(key) || (!out.get(key).state && st)) out.set(key, { city: name, state: st ? st.toUpperCase() : null, label: st ? `${name}, ${st.toUpperCase()}` : name });
  };
  for (const l of business?.rankTracking?.locations || []) add(l);
  for (const loc of business?.locations || []) {
    const st = String(loc.address || "").match(/,\s*([A-Z]{2})\b\s*\d{0,5}/)?.[1] || null;
    if (!isPlaceLabel(loc.name)) add(loc.name, st);
    for (const c of loc.serviceArea || []) add(c, st);
  }
  return withCountry([...out.values()].sort((a, b) => b.city.length - a.city.length), business);
}
// a client outside the US: its places carry the country, so "london uk" or "cairo egypt" is still its own town
const withCountry = (list, business) => { const c = String(business?.market?.country || "").trim().toUpperCase().replace(/^UK$/, "GB"); return /^[A-Z]{2}$/.test(c) && c !== "US" ? list.map((p) => ({ ...p, country: c })) : list; };
// Places known from the business, the owner's keyword map (City column), the seeds and the captures (the city each capture asked for).
export function allPlaces(ctx, read) {
  const out = new Map(), add = (city, state) => { const c = barePlace(city || "").replace(/\s+/g, " "); if (!c || c.length > 40) return; if (isNationalPlace(c)) return; const k = c.toLowerCase(); if (!out.has(k) || (!out.get(k).state && state)) out.set(k, { city: c, state: state || null, label: state ? `${c}, ${state}` : c }); };
  for (const p of knownPlaces(ctx.business)) add(p.city, p.state);
  const st = (s) => (/^california$/i.test(s) ? "CA" : /^[A-Za-z]{2}$/.test(s || "") ? s.toUpperCase() : null);
  for (const k of read("existing")?.keywords || []) for (const part of barePlace(k.location || "").split(/\s*[\/;]\s*|\s+and\s+/)) { const m = part.match(/^(.*?),\s*([A-Za-z]+)$/); if (m) add(m[1], st(m[2])); else if (/^[A-Z][A-Za-z .'-]+$/.test(part.trim())) add(part, null); }
  for (const s of read("seeds")?.queries || []) { const m = String(s.location || "").match(/^(.*?),\s*([A-Z]{2})$/); if (m) add(m[1], m[2]); }
  for (const c of [...(read("serp")?.captures || []), ...(read("serp")?.setAsideNotLocalized || []), ...(read("serp")?.forDemand || [])]) { const m = String(c.location?.requested || "").match(/^(.*?),\s*([A-Za-z]+)$/); if (m) add(m[1], st(m[2])); }
  return withCountry([...out.values()].sort((a, b) => b.city.length - a.city.length), ctx.business);
}
const NOT_PLACE = new Set("offer offers fast cash now today agent agents realtor realtors house houses home homes buyer buyers sale sell value estimate cost price prices calculator loan loans listing listings".split(" "));
const CITY_PREFIX = new Set("san santa el elk la los las palo mountain walnut castro union pleasant foster half daly rancho lake fort port new north south east west mount st".split(" "));
// A city the lists above do not know, taken from the shape "... <city> ca" / "... <city> california" (only for the states the business is in).
export function inferPlace(query, places) {
  const states = [...new Set(places.map((p) => p.state).filter(Boolean))];
  const names = states.flatMap((s) => (s === "CA" ? ["ca", "california"] : [s.toLowerCase()]));
  if (!names.length) return null;
  const w = normQuery(query).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  if (w.length < 3 || !names.includes(w.at(-1))) return null;
  const last = w.at(-2); if (NOT_PLACE.has(last) || /^(in|near|at|for|the|a)$/.test(last)) return null;
  const two = w.length >= 4 && CITY_PREFIX.has(w.at(-3)) ? [w.at(-3), last] : [last];
  const city = two.map((x) => x[0].toUpperCase() + x.slice(1)).join(" ");
  const st = states.length === 1 ? states[0] : null;
  return { city, state: st, label: st ? `${city}, ${st}` : city, inferred: true };
}
// state name -> two-letter code. AMRIT-LIST (owner M362): "fremont ohio" and "union city nj" are other towns with the same name, never the business's city.
export const US_STATE_CODES = { alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga", hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia", kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv", "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc", "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt", virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi", wyoming: "wy", "district of columbia": "dc" };
const STATE_CODE_SET = new Set(Object.values(US_STATE_CODES));
// Does a results-page footer name a place outside the United States ("Cairo Governorate, Egypt - From your IP address")? An empty footer names none.
export function footerOutsideUS(footer) {
  const place = String(footer || "").split(/\s[-\u2013\u2014]\s/)[0].trim();
  if (!place || /^(?:none|from your ip address)$/i.test(place) || /\b(?:united states|usa)\b/i.test(place)) return false;
  const last = place.split(",").at(-1).replace(/\d{5}(?:-\d{4})?/, "").trim();
  return !(STATE_CODE_SET.has(last.toLowerCase()) && /^[A-Z]{2}$/.test(last)) && !Object.hasOwn(US_STATE_CODES, last.toLowerCase());
}
const WORD_CODES = new Set("hi id in la me ma oh ok or pa de ar".split(" ")); // two letters that are also English words: never read as a state after a city
// words after a city that name another state (full name, code) or a county: the search is about another place
// KEEP-GOOGLE-DATA: every country's name (from Node's own table) and the big cities that are searched beside a namesake town
const regionNames = new Intl.DisplayNames(["en"], { type: "region" }), AZ = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const plain = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// country names that are also common words ("turkey farm"): another country only when the name stands alone straight after the town. "reunion" is never read as the island.
const WORD_COUNTRIES = { turkey: "TR", jersey: "JE", jordan: "JO", chad: "TD", guinea: "GN", china: "CN" };
// [name, where it is]: a country code, or "us-" + the state of a big US city
const ELSEWHERE = [...AZ.flatMap((a) => AZ.map((b) => a + b)).filter((c) => c !== "US").map((c) => [c, regionNames.of(c)]).filter(([c, n]) => n && n !== c).map(([c, n]) => [plain(n), c]).filter(([n]) => n && n !== "reunion" && !WORD_COUNTRIES[n]),
  ..."uk:GB|england:GB|scotland:GB|wales:GB|cairo:EG|giza:EG|london:GB|paris:FR|toronto:CA|dubai:AE|los angeles:us-ca|chicago:us-il|houston:us-tx|phoenix:us-az|philadelphia:us-pa|san antonio:us-tx|san diego:us-ca|dallas:us-tx|austin:us-tx|jacksonville:us-fl|columbus:us-oh|charlotte:us-nc|indianapolis:us-in|seattle:us-wa|denver:us-co|boston:us-ma|nashville:us-tn|detroit:us-mi|portland:us-or|las vegas:us-nv|memphis:us-tn|louisville:us-ky|baltimore:us-md|milwaukee:us-wi|atlanta:us-ga|miami:us-fl".split("|").map((x) => x.split(":"))];
const NAMES_STATES = new RegExp(` (${Object.keys(US_STATE_CODES).join("|")})(?= )`, "g");
// another country or big city anywhere in the text; the client's own towns and state names are taken out first ("new jersey" is not "jersey"). The client's own country, and a big city of its own state
// ("pasadena los angeles"), are not another place.
function namesElsewhere(text, places = []) {
  let t = ` ${plain(text)} `.replace(NAMES_STATES, " ");
  for (const p of places) t = t.split(` ${plain(p.city)} `).join(" ");
  const home = new Set(places.map((p) => p.country || `us-${String(p.state || "").toLowerCase()}`));
  return ELSEWHERE.some(([n, where]) => !home.has(where) && t.includes(` ${n} `));
}
// a US state other than the client's own, by full name anywhere in the text ("ohio homes for sale <town>"). The longest name wins: "new york" is the state, not the town York; "kansas city" is the town.
export function namesOtherState(text, towns) {
  const own = new Set(towns.map((p) => String(p.state || "").toLowerCase()).filter(Boolean)), cities = new Set(towns.map((p) => plain(p.city)));
  if (!own.size) return false;
  const names = [...cities, ...Object.keys(US_STATE_CODES)].filter(Boolean).sort((a, b) => b.length - a.length);
  return [...` ${plain(text)} `.matchAll(new RegExp(` (${names.join("|")})(?= )`, "g"))].some(([, n]) => !cities.has(n) && !own.has(US_STATE_CODES[n]));
}
function namesOtherPlace(after, state) {
  // a longer town name ("saratoga springs", "newark on trent", "x upon tyne") is another town
  if (after[0] === "springs" || after[0] === "upon" || (after[0] === "on" && after[1] === "trent")) return true;
  const own = state ? state.toLowerCase() : null; if (!own) return false;
  // a state code straight after the town that ends the phrase or has a ZIP after it is a state, also when it is an English word (de, ok, pa, in, or, me)
  if (STATE_CODE_SET.has(after[0]) && after[0] !== own && (after.length === 1 || /^\d{5}$/.test(after[1]))) return true;
  const text = ` ${after.join(" ")} `;
  return after.includes("county") || Object.entries(US_STATE_CODES).some(([n, c]) => c !== own && text.includes(` ${n} `)) || after.some((t) => STATE_CODE_SET.has(t) && !WORD_CODES.has(t) && t !== own);
}
// A place is a city unless its name is only a state's; a state's name written WITH a state code ("New York, NY", "Washington, DC") is the city.
export const isCityPlace = (p) => !Object.hasOwn(US_STATE_CODES, String(p.city).toLowerCase()) || STATE_CODE_SET.has(String(p.state || "").toLowerCase());
// A business with a known city is local: its searches are held to its own area (AMRIT-LIST).
// (a place that is only a state name is no city: a business that serves "California, New York and Florida" is not local, its searches are not held to one city)
export const isLocalBusiness = (business) => knownPlaces(business).some(isCityPlace);
// A capture or a suggestion list that was not localized to the requested city (its footer shows another place) says nothing about that city: a local business takes nothing from it.
export const localizedOnly = (business, list) => (isLocalBusiness(business) ? (list || []).filter((x) => (x.location ? x.location.localized : x.localized) === true) : list || []);
export function placeInQuery(query, places) {
  const q = ` ${normQuery(query).replace(/[^a-z0-9\s]/g, " ")} `;
  for (const p of places) {
    const key = ` ${p.city.toLowerCase().replace(/[^a-z0-9\s]/g, " ")} `, at = q.indexOf(key);
    if (at >= 0) {
      if (/ net worth /.test(q) || namesElsewhere(q, places)) return null; // a person's name, another country or city
      const last = q.slice(at + key.length).trim(), abroad = Object.hasOwn(WORD_COUNTRIES, last) && WORD_COUNTRIES[last];
      if (abroad && abroad !== p.country) return null;
      return namesOtherPlace(q.slice(at + key.length - 1).split(" ").filter(Boolean), p.state) ? null : p;
    }
  }
  return inferPlace(query, places);
}
// ---- KEEP-GOOGLE-DATA: what a local business may still take from a page or a suggestion read from outside its area ----
// The footer never shows the town (we read through a US exit), so the TOWN MUST BE IN THE TEXT: the query of a page, the suggestion itself.
// Demand use only (phrases, page type, rivals, titles and wording, questions): never our position, the map pack or a localized count.
// -> null when the text names one of the client's towns and no other place, else why it is left out
export function demandRefusal(text, business) {
  const towns = knownPlaces(business).filter(isCityPlace), p = placeInQuery(text, towns), t = ` ${plain(text)} `;
  if (p && !p.inferred) return namesOtherState(text, towns) ? "another place" : null;
  if (namesElsewhere(text, towns) || / net worth /.test(t) || towns.some((x) => t.includes(` ${plain(x.city)} `))) return "another place";
  if (p) return "another town";
  const name = tokens(business?.name), own = tokens(text);
  return own.length && own.every((w) => name.includes(w)) ? "the business's own name, no town" : "state or national";
}
// a page whose results are mostly about a state that is none of the client's is not about the client's town -> that state's name, else null
export function otherStateOf(cap, business) {
  const towns = knownPlaces(business).filter(isCityPlace), own = new Set(towns.map((p) => String(p.state || "").toLowerCase()).filter(Boolean));
  const rows = (cap.organic || []).filter((o) => o.title || o.url);
  if (!own.size || !rows.length) return null;
  const codes = new Set(Object.values(US_STATE_CODES)), names = towns.map((t) => plain(t.city)), count = new Map();
  // a state code counts only written in capitals after a comma or a client town ("Quillford, NE", "Quillford NE"), or as the town's own slug in the address
  const inTitle = new RegExp(`(?:,|\\b(?:${names.map((n) => n.replace(/ /g, "[ -]")).join("|")}))[ -]+([a-z]{2})\\b`, "gi");
  const inUrl = new RegExp(`(?:${names.map((n) => n.replace(/ /g, "[-_]")).join("|")})[-_]([a-z]{2})(?![a-z])`, "gi");
  for (const o of rows) {
    const title = ` ${plain(o.title || "")} `;
    const named = new Set(Object.entries(US_STATE_CODES).filter(([n]) => title.includes(` ${n} `)).map(([, c]) => c));
    for (const m of String(o.title || "").matchAll(inTitle)) if (m[1] === m[1].toUpperCase() && codes.has(m[1].toLowerCase())) named.add(m[1].toLowerCase());
    if (!named.size) for (const m of String(o.url || "").matchAll(inUrl)) if (codes.has(m[1].toLowerCase())) named.add(m[1].toLowerCase()); // the address speaks only when the title names no state
    if (named.size && ![...named].some((c) => own.has(c))) for (const c of named) count.set(c, (count.get(c) || 0) + 1);
  }
  const [code, n] = [...count].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  return n * 2 > rows.length ? Object.keys(US_STATE_CODES).find((k) => US_STATE_CODES[k] === code) : null;
}
// THE ONE DOOR to serp.forDemand. The localized captures as they are, then each demand page with no position, no map pack, no features, no AI
// Overview, without the client's own result, and without a question that belongs to another place. use:"demand" marks it for the reader.
export function demandCaptures(serp, business) {
  const own = domainOf(business?.domain || ""), mine = (d) => !!own && (d === own || String(d).endsWith("." + own));
  const towns = knownPlaces(business).filter(isCityPlace);
  return [...(serp?.captures || []), ...(serp?.forDemand || []).map(({ ourPosition, ...c }) => ({ ...c, use: "demand", location: { ...c.location, localized: false }, organic: (c.organic || []).filter((o) => !mine(o.domain)).map((o) => (c.engine === "web" ? { ...o, position: null } : o)), paa: (c.paa || []).filter((q) => !namesElsewhere(q, towns) && !namesOtherState(q, towns)), localPack: [], features: [], aiOverview: { present: null, text: null, sources: [] } }))];
}
// The service part of a search of one place: the place's own words (city, state code, state name) taken out, so "homes for sale in union city ca" and "home value in union city ca"
// are compared on "homes for sale" and "home value" (AMRIT-LIST cause i: the place words alone made two services 0.80 alike).
export function serviceTokens(query, label) {
  const [city, st] = String(label || "").toLowerCase().split(",").map((s) => s.trim());
  const drop = new Set([...tokens(city || ""), ...(st ? [st, ...tokens(Object.keys(US_STATE_CODES).find((n) => US_STATE_CODES[n] === st) || "")] : [])]);
  return tokens(query).filter((t) => !drop.has(t));
}
export function sameService(a, b, label) {
  const A = serviceTokens(a, label), B = new Set(serviceTokens(b, label));
  return A.length > 0 && B.size > 0 && A.filter((t) => B.has(t)).length / Math.max(A.length, B.size) >= 0.8;
}
// buying, selling and renting are different services however many other words two searches share ("cost to sell a house", "cost to buy a house"): never one group, never "the same query"
const DEALS = [/\b(buy|buyers?|buying|purchas(e|ing)|for sale)\b/, /\b(sell|sellers?|selling)\b/, /\b(rent|rents|rentals?|renting|renters?|lease|leasing)\b/];
export function otherDeal(a, b) { const [A, B] = [a, b].map((q) => DEALS.map((r) => r.test(normQuery(q)))); return A.some(Boolean) && B.some(Boolean) && !A.some((x, i) => x && B[i]); }
// The place a search of a cluster is about: the label only when the search itself names the city (a bare service has no city, whatever the cluster's location says).
export const labelNamedIn = (query, label) => (label && tokens(String(label).split(",")[0]).every((t) => tokens(query).includes(t)) ? label : null);
// Intent by shipgate 06-growth 9.2 (ordered rules, first match wins; implementation in lib-growth.mjs intentDetail). CHANGED 2026-10-22: the old
// regex ladder (question words first, "contains the brand", a fixed word list) is gone. What this wrapper adds to the spec is only data: the
// business's own places (places[]; the gazetteer lists towns above 1,000 people, a service area may hold smaller ones) count as place names,
// brand[] are intake brands (a query EQUAL to one is navigational, 9.2 rule 4), localPackSeen is a local pack seen on the cluster's SERPs, and serp is
// the head query's capture ({ features, organic:[{url,domain,title}] }) for the SERP-based rules.
export function classifyIntent(query, { places = [], brand = [], localPackSeen = false, serp = null, locale, country, extraModifiers = null } = {}) {
  const loc = locale || "en-US";
  const q = normQuery(query);
  const feats = [...new Set([...(serp?.features || []), ...(localPackSeen ? ["local_pack"] : [])])];
  const organic = (serp?.organic || []).map((o) => ({ ...o, url: o.url || (o.domain ? `https://${o.domain}/` : "") }));
  const d = intentDetail(q, { locale: loc, country, serp: { features: feats, organic }, brands: brand, extraModifiers });
  if (d.local || places.some((p) => ` ${q.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ")} `.includes(` ${String(p.city).toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim()} `))) return "local";
  return d.intent;
}

// ---- number parsing used by importers ----
// A template row ("home value {city} ca") is a pattern, not a search. Expand it per service-area city, or return [] so the caller drops it and lists it.
export const hasPlaceholder = (s) => /[{}]/.test(String(s ?? ""));
export function expandTemplate(text, cities) {
  const t = String(text ?? "");
  if (!hasPlaceholder(t)) return [t];
  if (!/\{city\}/i.test(t) || !cities.length) return [];
  const out = cities.map((c) => t.replace(/\{city\}/gi, c));
  return out.some(hasPlaceholder) ? [] : out;
}
export function parseCount(s) {
  const t = String(s ?? "").trim().replace(/,/g, "").toUpperCase();
  const m = t.match(/^(\d+(?:\.\d+)?)\s*([KM]?)$/);
  if (!m) return null;
  return Math.round(Number(m[1]) * (m[2] === "K" ? 1e3 : m[2] === "M" ? 1e6 : 1));
}
// "1K – 10K" -> { lo: 1000, hi: 10000 }; "320" -> { lo: 320, hi: 320 }; anything else -> null
export function parseRange(s) {
  const parts = String(s ?? "").trim().split(/\s*[–—]\s*|\s+-\s+|\s+to\s+|(?<=[0-9KkMm])-(?=[0-9])/i).map((x) => parseCount(x));
  if (parts.length === 2 && parts.every((x) => x != null)) return { lo: Math.min(...parts), hi: Math.max(...parts) };
  const one = parseCount(s);
  return one != null ? { lo: one, hi: one } : null;
}
export const mid = (r) => Math.round((r.lo + r.hi) / 2);
