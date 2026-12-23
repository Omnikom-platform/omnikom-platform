// lib-read-area.mjs: the client's places, one list (REPORT-ONE-PASS, repair of point 1, 2026-12-22). Nothing is a place of the client unless it stands on that list, and the writer says
// it only as {place:<id>}; the printer writes it out with its search, town and day. Every other route is refused: a pointer to a place, rank or map number of any file, a written answer of the
// judge or the writer as a source, and typed words that give the client a standing. Rivals and the wording of a page pass, with the line where a page outside the area was read.
//   buildPlaces({ pewp, today }) -> { today, rows, out }    rows: the list; out: what was left out and why (internal, never the client's)
//   printPlace(row, today)       the one way a row is written
//   writePlaces(pewp, list)      research/places.json and the internal sheet internal/places-left-out.json and .md
//   slotProblem(...)             may this pointer's value be said; saidProblem(...) the words rule
// A row gets in only when all hold: the page's own record says where it was read; that town AND state are one the client serves; the row is the client's own by its web address, or by its
// whole name for a map or local list, never by a first word; a day is held. A Bing results page of a local business never gets in (that page has no location setting). A saved local list
// (captures/local/rank) needs own = { name, by } (by holds "website", or "name" with the client's whole name) and the coordinates it was read at, within 5 km of the town's centre
// (captures/local/grid/cities.json). A Search Console place is an average: it carries its first and last day and never a town.
import fs from "node:fs";
import path from "node:path";
import { walk } from "./client-copy-data.mjs";
import { finish, jsonCapture, parseMarkdownCapture, nationalReading } from "./research-serp-import.mjs";
import { isLocalBusiness, footerOutsideUS, knownPlaces, US_STATE_CODES } from "./research-lib.mjs";
import { haversineKm, localizedGrid } from "./local-grid.mjs";

export const MAX_AGE_DAYS = 30, NEAR_KM = 5, MAX_AVERAGE_ROWS = 30, MIN_RESULTS = 5, MIN_LISTED = 3, MAX_MAP_POINTS = 12;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
const bare = (s) => String(s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
const flat = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The client of this run: who it is, how a listing of its own is known, which towns it serves. */
export function clientOf(pewp) {
  const business = readJson(path.join(pewp, "business.json")) || readJson(path.join(pewp, "approved", "business.json")) || {};
  const domain = bare(business.domain), names = [business.name, ...(business.aliases || [])].map(flat).filter(Boolean);
  const site = (v) => { const h = bare(v); return !!domain && !!h && (h === domain || h.endsWith("." + domain)); };
  const wholeName = (v) => names.includes(flat(v));
  return { business, names, domain, site, wholeName, served: knownPlaces(business) };
}

/** "Quillford, OR", "Quillford, Oregon 97000 - From your device" -> { town: "Quillford", state: "OR" }. */
function townOf(text) {
  const parts = String(text || "").split(/\s[-\u2013\u2014]\s/)[0].split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return { town: parts[0] || null, state: null };
  const last = parts[parts.length - 1].replace(/\d{5}(-\d{4})?/, "").trim();
  const state = /^[A-Z]{2}$/.test(last) ? last : US_STATE_CODES[last.toLowerCase()]?.toUpperCase() || null;
  return { town: parts[parts.length - 2], state };
}
const serves = (client, t) => !!t.town && client.served.some((p) => p.city.toLowerCase() === t.town.toLowerCase() && (p.country ? true : !!t.state && p.state === t.state));
function centreOf(pewp, t) {
  const list = readJson(path.join(pewp, "captures", "local", "grid", "cities.json"));
  return (Array.isArray(list) ? list : []).find((c) => { const u = townOf(c.city); return Number.isFinite(c.lat) && Number.isFinite(c.lng) && String(u.town).toLowerCase() === String(t.town).toLowerCase() && u.state === t.state; }) || null;
}
const HEADINGS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** Where a map point lies from the middle of its town, in words ("" for the middle itself). */
function spotOf(centre, lat, lng) {
  const km = haversineKm({ lat, lng }, centre);
  if (km < 0.5) return "";
  const turn = Math.atan2((lng - centre.lng) * Math.cos((centre.lat * Math.PI) / 180), lat - centre.lat) * 180 / Math.PI;
  return Math.max(1, Math.round(km)) + " km " + HEADINGS[Math.round((turn + 360) / 45) % 8];
}
/** Nothing on a page may be the client's: its address or its name stands in no result, listing or advert. Only then may a page say the client is not on it. */
function nowhereOn(client, cap) {
  const { query, notes, note, ...page } = cap, text = JSON.stringify(page), f = flat(text);
  return !!client.domain && client.names.length > 0 && !text.toLowerCase().includes(client.domain) && !client.names.some((x) => f.includes(x));
}
const near = (centre, lat, lng) => !!centre && Number.isFinite(lat) && Number.isFinite(lng) && haversineKm({ lat, lng }, centre) <= NEAR_KM;
const dayOf = (at) => (typeof at === "string" && /^\d{4}-\d{2}-\d{2}/.test(at) && !Number.isNaN(Date.parse(at.slice(0, 10))) ? at.slice(0, 10) : null);
const jsonIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : []);

// ---- the sources of the list: each gives rows with keep() and says why it left a listing of the client's out with drop()
function fromPages({ pewp, client, keep, drop }) {
  const dir = path.join(pewp, "captures", "serp"), national = nationalReading(pewp), local = isLocalBusiness(client.business);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter((n) => /\.json$|\.(google|bing)\.md$/i.test(n) && n !== "bing-read.json").sort()) {
    const file = "captures/serp/" + f;
    let cap;
    try { cap = f.endsWith(".json") ? readJson(path.join(dir, f)) : parseMarkdownCapture(fs.readFileSync(path.join(dir, f), "utf8"), path.join(dir, f)); } catch { cap = null; }
    if (!isObj(cap)) continue;
    cap = jsonCapture(cap, path.join(dir, f));
    const mine = [];
    const at = (Array.isArray(cap.organic) ? cap.organic : []).find((o) => client.site(o?.domain || o?.url));
    if (at) mine.push({ surface: "organic", place: at.position ?? cap.organic.indexOf(at) + 1 });
    const pack = Array.isArray(cap.localPack) ? cap.localPack : [], i = pack.findIndex((p) => client.wholeName(p?.name) || client.site(p?.website));
    if (i >= 0) mine.push({ surface: "local list", place: pack[i].position ?? i + 1 });
    // a page read in the client's town may also say that the client is not on it (place: null)
    const absent = !mine.length && (cap.organic || []).length >= MIN_RESULTS && nowhereOn(client, cap);
    if (absent) mine.push({ surface: "organic", place: null });
    if (!mine.length) continue;
    finish(cap, { file: path.join(dir, f), defaultDevice: "desktop", defaultLanguage: "en", nationalReading: national });
    const engine = String(cap.engine).toLowerCase(), base = { search: String(cap.query || ""), engine, file };
    const day = dayOf(cap.capturedAt), where = cap.location || {};
    let town = null, state = null, why = "";
    if (engine === "bing" && local) why = "a Bing results page of a local business: that page has no location setting";
    else if (!base.search) why = "no search is held";
    else if (cap.robotCheck || cap.blocked) why = "the page was not read (a robot check or a block)";
    else if (!local) { if (where.scope === "national" && !footerOutsideUS(where.footer)) town = "the United States"; else why = "the page's own record does not say it was read nationally"; }
    else {
      const t = townOf(where.footer);
      if (!where.footer) why = "the page does not record where it was read";
      else if (!serves(client, t)) why = "read outside the towns the client serves (town and state)";
      else if (!where.localized) why = "the page's own record does not say it was read in that town (read from another place, or from the machine's IP address)";
      else { town = t.town; state = t.state; }
    }
    if (!why && !day) why = "no day is held";
    for (const m of mine) if (why) { if (!absent) drop({ file, search: base.search }, why); } else keep({ ...base, surface: m.surface, place: m.place, town, state, day, point: "" });
  }
}

function fromGrid({ pewp, client, keep, drop }) {
  const dir = path.join(pewp, "captures", "local", "grid");
  for (const f of jsonIn(dir)) {
    const c = readJson(path.join(dir, f));
    if (!isObj(c) || !Array.isArray(c.pack) || c.robotCheck || c.blocked) continue;
    const file = "captures/local/grid/" + f, pack = c.pack.filter((p) => p?.sponsored !== true);
    const i = pack.findIndex((p) => client.wholeName(p?.name) || client.site(p?.website));
    const absent = i < 0 && pack.length >= MIN_LISTED && nowhereOn(client, c);
    if (i < 0 && !absent) continue;
    const t = townOf(c.city), day = dayOf(c.capturedAt), centre = serves(client, t) ? centreOf(pewp, t) : null;
    let why = "";
    if (!serves(client, t)) why = "read outside the towns the client serves (town and state)";
    else if (c.method === "maps-viewport") {
      if (!(isObj(c.viewport) && isObj(c.point) && haversineKm(c.viewport, c.point) <= 0.5 && [13, 14, 15].includes(c.viewport.zoom))) why = "the map's own record does not say it was read at its point";
      else if (!near(centre, c.viewport.lat, c.viewport.lng)) why = "no coordinates of that town recorded (within 5 km)";
    } else if (!localizedGrid(c.locationShown, c.city) || townOf(c.locationShown).state !== t.state) why = "the map's own record does not say it was read in that town";
    if (!why && !day) why = "no day is held";
    if (why) { if (!absent) drop({ file, search: c.query }, why); }
    else keep({ search: String(c.query || ""), engine: "google", surface: "maps", place: absent ? null : pack.length < c.pack.length ? i + 1 : pack[i].position ?? i + 1, town: t.town, state: t.state, day, file, point: String(c.point?.id || ""), ...(c.method === "maps-viewport" ? { spot: spotOf(centre, c.viewport.lat, c.viewport.lng), km: haversineKm(c.viewport, centre) } : {}) });
  }
}

/** Is what a saved local list took for the client's proven its own: own = { name, by } with the web address, or with the client's whole name (and then a served town). */
function ownProof(client, row) {
  const own = isObj(row?.own) ? row.own : null, by = Array.isArray(own?.by) ? own.by : [];
  if (by.includes("website")) return true;
  return by.includes("name") && client.wholeName(own.name) && serves(client, townOf(row.town || row.city));
}
/** Does a map listing name one of the client's towns in its address or its areas. */
const servedIn = (client, j) => { const t = JSON.stringify([j.address, j.serviceAreas]).toLowerCase(); return client.served.some((p) => p.city && t.includes(p.city.toLowerCase())); };
const NOT_PROVEN = "not proven: the saved list does not say that the web address, or the whole name with a served town, is what made it the client's";

function fromLocalLists({ pewp, client, keep, drop }) {
  const dir = path.join(pewp, "captures", "local", "rank");
  for (const f of jsonIn(dir)) {
    const r = readJson(path.join(dir, f)), file = "captures/local/rank/" + f;
    if (!isObj(r)) continue;
    if (f === "own-profile.json") { if (!ownProof(client, r)) drop({ file }, NOT_PROVEN + " (the client's own profile read: no stars, reviews or phone from it)"); continue; }
    if (!Number.isInteger(r.myRank) || r.myRank < 1 || r.err) continue;
    const t = townOf(r.town || r.city), day = dayOf(r.capturedAt);
    let why = "";
    if (!t.town || !t.state) why = "the saved list names no town with its state";
    else if (!serves(client, t)) why = "read outside the towns the client serves (town and state)";
    else if (!ownProof(client, r)) why = NOT_PROVEN;
    else if (!near(centreOf(pewp, t), r.lat, r.lng ?? r.lon)) why = "no coordinates of that town recorded (within 5 km)";
    else if (!day) why = "no day is held";
    if (why) drop({ file, search: r.query }, why);
    else keep({ search: String(r.query || ""), engine: r.engine === "bing" ? "bing" : "google", surface: "maps", place: r.myRank, town: t.town, state: t.state, day, file, point: "" });
  }
}

/** Search Console: one row per search, the average over its pages and devices weighted by their views, with the first and last day. */
function fromSearchConsole({ pewp, keep, drop }) {
  const file = "research/gsc.json", g = readJson(path.join(pewp, file));
  if (!isObj(g) || !Array.isArray(g.rows) || !g.rows.length) return;
  const from = dayOf(g.range?.start), to = dayOf(g.range?.end);
  if (!from || !to) return drop({ file }, "no first and last day is held");
  const by = new Map();
  for (const r of g.rows) {
    const p = Number(r?.averagePosition?.value ?? r?.position?.value), n = Math.max(1, Number(r?.impressions?.value) || 0);
    if (typeof r?.query !== "string" || !(p >= 1)) continue;
    const s = by.get(r.query) || { sum: 0, n: 0 }; s.sum += p * n; s.n += n; by.set(r.query, s);
  }
  [...by].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1)).forEach(([search, s], i) => {
    if (i >= MAX_AVERAGE_ROWS) return drop({ file, search }, "not among the " + MAX_AVERAGE_ROWS + " most seen searches");
    keep({ search, engine: "google", surface: "average", place: Math.round((s.sum / s.n) * 10) / 10, town: null, state: null, from, to, day: to, file, point: "" });
  });
}

const sameRead = (r) => [r.engine, r.surface, r.search.toLowerCase().replace(/\s+/g, " ").trim(), r.town || "", r.point].join("\u0001");

export function buildPlaces({ pewp, today = null }) {
  const now = dayOf(today) || new Date().toISOString().slice(0, 10), client = clientOf(pewp), found = [], out = [];
  const drop = (at, reason) => out.push({ ...at, reason }), keep = (r) => found.push({ ...r, stale: (Date.parse(now) - Date.parse(r.day)) / 864e5 > MAX_AGE_DAYS });
  for (const from of [fromPages, fromGrid, fromLocalLists, fromSearchConsole]) from({ pewp, client, keep, drop });
  // one row for a search in a town: the newest read of the last 30 days, and beside it the newest older one (then and now); an old read with no newer one is left out
  const groups = new Map(), rows = [];
  for (const r of found) groups.set(sameRead(r), [...(groups.get(sameRead(r)) || []), r]);
  for (const g of groups.values()) {
    g.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    const fresh = g.find((r) => !r.stale), then = fresh && fresh.surface !== "average" ? g.find((r) => r.stale) : null;
    for (const r of g) if (r === fresh || r === then) rows.push(r); else drop({ file: r.file, search: r.search }, fresh ? "another read of the same search in the same town stands for it" : "read more than " + MAX_AGE_DAYS + " days ago and no newer read of the same search in the same town");
  }
  rows.sort((a, b) => (sameRead(a) + a.day < sameRead(b) + b.day ? -1 : 1));
  return { today: now, rows: rows.map((r, i) => ({ id: "p" + (i + 1), ...r })), out };
}

const dayWords = (day, now) => { const [y, m, d] = day.split("-").map(Number); return d + " " + MONTHS[m - 1] + (String(y) === String(now).slice(0, 4) ? "" : " " + y); };
const WHERE = { organic: (e) => "on " + e, "local list": (e) => "in " + e + "'s local list", maps: (e) => "on " + e + " Maps" };
/** The one way a place is written. */
export function printPlace(r, today) {
  const engine = r.engine === "bing" ? "Bing" : "Google", q = '"' + r.search.toLowerCase() + '"';
  if (r.surface === "average") return "for " + q + " on " + engine + ": average place " + r.place + ", " + dayWords(r.from, today) + " to " + dayWords(r.to, today) + ", all places together";
  const where = r.spot ? r.spot + " of the middle of " + r.town : "in " + r.town;
  if (r.place === null) return "not on the " + (r.surface === "maps" ? "list" : "page") + " we read " + WHERE[r.surface](engine) + " for " + q + ", read " + where + " on " + dayWords(r.day, today);
  return "place " + r.place + " " + WHERE[r.surface](engine) + " for " + q + ", read " + where + " on " + dayWords(r.day, today);
}

/** The map chart of one mark: every fresh map point of the same search in the same town (the nearest to the middle when there are more than MAX_MAP_POINTS), or null when the mark is not one or there is one point only. */
export function mapPoints(list, id) {
  const r = list.rows.find((x) => x.id === id);
  if (!r || r.surface !== "maps" || r.stale || typeof r.km !== "number") return null;
  const all = list.rows.filter((x) => typeof x.km === "number" && !x.stale && sameRead({ ...x, point: "" }) === sameRead({ ...r, point: "" })).sort((a, b) => a.km - b.km);
  if (all.length < 2) return null;
  const points = all.slice(0, MAX_MAP_POINTS), days = points.map((p) => p.day).sort(), from = dayWords(days[0], list.today), to = dayWords(days[days.length - 1], list.today);
  return { notes: ['"' + r.search.toLowerCase() + '" on Google Maps', "Read in " + r.town + (from === to ? " on " + from : ", " + from + " to " + to)], points: points.map((p) => ({ label: p.spot || "Middle of town", place: p.place, row: p })) };
}

/** The list as the writer is told it: one line for each mark. */
export function placeLines(list) {
  if (!list.rows.length) return "(none: write no rank sentence)";
  return list.rows.map((r) => "- {place:" + r.id + "}: " + printPlace(r, list.today) + (r.stale ? " (older than " + MAX_AGE_DAYS + " days: only beside the newer mark of the same search and town, as then and now)" : "") + (mapPoints(list, r.id) ? " (may stand in a map chart)" : "")).join("\n");
}

/** The list and, for us only, what was left out and why. */
export function writePlaces(pewp, list) {
  const W = (f, text) => { const to = path.join(pewp, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
  W("research/places.json", JSON.stringify({ today: list.today, rows: list.rows.map((r) => ({ ...r, text: printPlace(r, list.today) })) }, null, 1) + "\n");
  W("internal/places-left-out.json", JSON.stringify({ today: list.today, rows: list.out }, null, 1) + "\n");
  const why = list.rows.length ? [] : ["No place is on the list, so the report holds no rank sentence." + (list.out.length ? " Why: the lines below." : " Why: no saved results page, map list or Search Console read shows the client.")];
  W("internal/places-left-out.md", ["INTERNAL: places left out of the client's report (never shown to a client)", ...why, ...list.out.map((o) => "- " + o.file + (o.search ? " (" + o.search + ")" : "") + ": " + o.reason)].join("\n") + "\n");
}

// ---- every other route: a pointer
const ANSWERS = /^((analysis|writer|judge)[\w.-]*\.json|(judge|writer|analysis|client-copy|internal)\/.*)$/;   // a written answer of the judge or the writer is never a source
const PAGE_WORDS = /^(captures\/(serp|autocomplete)\/|research\/(serp|autocomplete|trends)\.json$)/;
const NOT_A_PAGE = /^(research\/(gsc|bing|trends|autocomplete|local-rank|ai-[a-z-]+)\.json$|research\/ai-points\/|captures\/(ai|ai-oneshot|autocomplete|trends|local\/rank)\/|authority)/;
const RANK_KEYS = new Set(["position", "ourPosition", "myRank", "rank", "bestPosition", "best", "averagePosition", "medianPosition", "inPack", "packSize", "localPack", "pack", "top3", "solv3", "presence", "pointsIn3Pack", "pointsInPack", "pointsAbsent"]);
const PLACE_KEY = /(position|rank|ranking|standing|placement|spot|slot)$|^(pos|best|inPack|packSize|top3|solv3|presence|pointsIn3Pack|pointsInPack|pointsAbsent)$/i;
const WORDING_KEY = /^(name|title|domain|url|website|query|snippet|question|category|address|location|unit|source|device|date)$/i;
const PLACE_TEXT = /\b(position|place|rank(s|ed)?)\s*(is\s+|of\s+|at\s+)?(#|no\.?\s*|number\s+)?\d{1,3}\b|(^|\s)#\d{1,3}\b|\b\d{1,3}(st|nd|rd|th)\s+(place|result|spot|position)\b|^\s*(absent|not found|ranked)\b/i;   // a standing written out as a text value

/** Is the value a place, a rank or a map number. A demand tier (volume.rank) is not; a name or an address beside one is not. */
export function isPlaceValue(segs, value) {
  const keys = segs.map((s) => s.key).filter((k) => k !== undefined), leaf = keys[keys.length - 1];
  if (WORDING_KEY.test(leaf || "")) return false;
  if (keys.some((k, i) => PLACE_KEY.test(k) && !(k === "rank" && keys[i - 1] === "volume"))) return true;
  return leaf === "place" && /^\d+(\.\d+)?$/.test(String(value));
}
const onRankList = (segs) => segs.some((s, i) => RANK_KEYS.has(s.key) && !(s.key === "rank" && segs[i - 1]?.key === "volume"));

/** Is the value a line about the business itself (its own row on the page, or its own name or address). The search we typed is not one. */
function isOwnLine(client, json, segs, value) {
  if (segs[segs.length - 1]?.key === "query") return false;
  const mine = (v) => client.site(v) || client.wholeName(v);
  if (mine(value)) return true;
  for (let k = segs.length - 1; k >= 0; k--) { const n = walk(json, segs.slice(0, k)); if (isObj(n) && ("domain" in n || "url" in n || "name" in n)) return mine(n.domain) || mine(n.url) || mine(n.name); }
  return false;
}

/** The importer's rule on one saved results page. */
function rawInArea(pewp, json, file, business) {
  if (!isObj(json)) return false;
  const copy = JSON.parse(JSON.stringify(json)), cap = jsonCapture(copy, file);
  finish(cap, { file, nationalReading: nationalReading(pewp) });
  return cap.location?.localized === true || (!isLocalBusiness(business) && cap.location?.scope === "national");
}

/** What the nearest record on the way to the value says: { seen, inArea }. */
function recordSays(file, segs, json, business) {
  for (let k = segs.length - 1; k >= 0; k--) {
    const n = walk(json, segs.slice(0, k));
    if (!isObj(n)) continue;
    if (typeof n.localized === "boolean") return { seen: true, inArea: n.localized };
    if (isObj(n.location) && typeof n.location.localized === "boolean") return { seen: true, inArea: n.location.localized || (!isLocalBusiness(business) && n.location.scope === "national") };
    if (typeof n.localizedPoints === "number") return { seen: true, inArea: n.localizedPoints > 0 };
    if (k === 0 && file.startsWith("captures/local/grid/") && isObj(n.point)) {
      const inArea = n.method === "maps-viewport" ? isObj(n.viewport) && haversineKm(n.viewport, n.point) <= 0.5 && [13, 14, 15].includes(n.viewport.zoom) : localizedGrid(n.locationShown, n.city);
      return { seen: true, inArea };
    }
  }
  return { seen: false, inArea: false };
}

/** The source line of a page that came from a web search by program: it is no results page of Google or Bing, and never said to be one (the first real report of 2026-12-23 said "Google, read in the US"). */
export const WEB_READ = "From a web search, not from Google's own results page";

/** Where a page read outside the area was read, for the source line of the report. */
export function readLine(json, segs) {
  let footer = null, engine = null;
  for (let k = segs.length - 1; k >= 0; k--) { const n = walk(json, segs.slice(0, k)); if (!isObj(n)) continue; footer ??= n.location?.footer ?? null; engine ??= typeof n.engine === "string" ? n.engine : null; }
  if (/^web$/i.test(engine || "")) return WEB_READ;
  return (/^bing$/i.test(engine || "") ? "Bing" : "Google") + ", read " + (footerOutsideUS(footer) ? "outside the US" : "in the US");
}

/** The source line of a count of searches, from the record that holds it (research/bing.json: location "US", unit "Bing impressions 2026-09-24..2026-12-23 (...)"): whose count, where, which days. "" when the record
 * does not say its days (Omnikom's own report of 2026-12-23 said "by estimate, in recent months", and under it "from a web search"). */
export function countLine(json, segs) {
  for (let k = segs.length - 1; k > 0; k--) {
    const n = walk(json, segs.slice(0, k)), m = isObj(n) && /^Bing impressions (\d{4})-(\d\d)-(\d\d)\.\.(\d{4})-(\d\d)-(\d\d)/.exec(String(n.unit ?? ""));
    if (!m) continue;
    if (!/^(value|broad|impressions\w*)$/.test(String(segs[segs.length - 1]?.key ?? ""))) return "";   // the words of a search or a count of the client's own pages are no count of searches
    const day = (y, mo, d) => MONTHS[Number(mo) - 1] + " " + Number(d) + (y ? ", " + y : "");
    return "Bing's estimate" + (n.location === "US" || /United States/i.test(String(n.area ?? "")) ? " for the whole US" : typeof n.location === "string" && n.location ? " for " + n.location : "") + ", " + day(m[1] === m[4] ? "" : m[1], m[2], m[3]) + " to " + day(m[4], m[5], m[6]);
  }
  return "";
}

const AS_A_PLACE = "a place of the business is written only as {place:<id>} from the list of places";
/** May this value of a gathered file be said at all: { refuse: "<why>" | "", place: true when the refusal is about a place, outside: the value rests on a page read outside the area }. */
export function slotProblem({ pewp, client, file, segs, json, value }) {
  const no = (refuse, outside = false) => ({ refuse, place: true, outside });
  if (ANSWERS.test(file)) return no("a written answer of the judge or the writer is never a source");
  if (file === "research/places.json") return no(AS_A_PLACE + ", never as a pointer to the list");
  if (file.startsWith("captures/local/rank/")) {
    const top = segs[0]?.key;
    if ((file.endsWith("/own-profile.json") || !["top5", "competitorDomains", "query", "city", "town"].includes(top)) && !ownProof(client, json)) return no(NOT_PROVEN);
  }
  if (file === "captures/local/profile.json" && !(client.site(json?.website) || (client.wholeName(json?.name) && servedIn(client, json)) || ownProof(client, json))) return { refuse: NOT_PROVEN, place: false, outside: false };
  let outside = false;
  if (!NOT_A_PAGE.test(file)) {
    const rec = file.startsWith("captures/serp/") ? { seen: true, inArea: rawInArea(pewp, json, file, client.business) } : recordSays(file, segs, json, client.business);
    outside = rec.seen && !rec.inArea;
  }
  if (outside && isOwnLine(client, json, segs, value)) return no("the page this value comes from was not read in the client's area and this is the business's own line on it: name the others and the wording, never the business's own showing there", outside);
  if (outside && onRankList(segs)) return no("the page this value comes from was not read in the client's area: say who shows up and the wording, never a place, rank or map number", outside);
  if (PAGE_WORDS.test(file) && (client.names.some((x) => flat(value).includes(x))) && (STRONG.test(value) || STANDING.test(value))) return no("a page's own words that give the business a standing: " + AS_A_PLACE, outside);
  if (isPlaceValue(segs, value) || (!PAGE_WORDS.test(file) && PLACE_TEXT.test(String(value)))) return no("this value is a place, rank or map number: " + AS_A_PLACE, outside);
  return { refuse: "", place: false, outside };
}
export const isPageWording = (file) => PAGE_WORDS.test(file);

// ---- every other route: typed words. Two walls: a list of words (English, never complete), and the shape of the sentence, which needs no list: a text that puts the business beside a search
// engine, the map, another business or its town, or says it is found or seen, stands only with a counted number ("{{...}} reviews") or a {place:} mark.
const ENGINE_WORD = /\b(google|bing|yahoo|maps?|results?|search engines?|(in|on) search|search page|local (list|pack))\b/i;
const ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
// words that give a standing beside a search engine or the map
const STANDING = /\b(top|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|near|above|below|high(er|est|ly)?|low(er|est)?|places?|placed|spots?|slots?|page (one|two|\d+)|best|better|worse|worst|prominent(ly)?|prefers?|preferred|favou?rs?|absent|missing|before|after|over|under|last|sooner|faster|quicker|earlier)\b|#\s?\d/i;
// words that give a standing with no engine named
const STRONG = new RegExp("\\b(first(?!\\s+(response|visit|step|time)\\b)|" + "(" + ORDINAL.slice(1).join("|") + ")(?=\\W*$|\\s+(name|place|result|spot|one|business|firm|company|agent|choice|on|in|for|to|only|best|after|there)\\b)|firstly|top|rank(s|ed|ing|ings)?|position(s|ed|ing)?|ahead|behind|in front|(the |up )front|front page|(better|worse|stronger|bigger) than|heads? the|of choice|go-to|eclipses?|beats?|beaten|beating|unbeaten|unrivall?ed|unmatched|outranks?|outranked|outperforms?|outshines?|overtakes?|surpass(es)?|dominat\\w*|win|wins|winning|winner|(take|wear|hold|claim|steal|keep|win)(s|ing)? (the|its|your|this|a) crown|king|queen|podium|" +
  "in the lead|leading|leaders?|(you|we|business) (\\w+ )?leads?|number one|no one|nobody|no other|(everyone|everybody|anyone|anybody) else|(before|after|above|below|under|over|past) (you|your|us|them|everyone|everybody|anyone|anybody|others?|any|all|every|each|xotherx|xclientx|the (others?|rest|competition|rivals?|field))|" +
  "(is|are|come|comes|dead) last|page (one|two)|(you|we|business) (\\w+ )?stands?|top of the list|invisible|nowhere|(not|never) (shown|listed|found|seen|appear(ing)?|show(ing)? up)|(do|does|did) not (appear|show))\\b", "i");
const AS_YOURS = /\b(you|your|yours|yourself|xclientx|(this|the) (business|firm|company|client))\b/i;
const YOU = "(you|us|xclientx|your (own )?(name|business|firm|company|site|website|pages?|listing|brand))";
const SEEN = new RegExp("\\b(finds?|sees?|meets?|notices?|discovers?|spots?|reach(es)?|picks?|chooses?|shows?|puts?|lists?) " + YOU + "\\b|\\b" + YOU + " ((is|are|was|were|do|does|to be|get|gets|also|still|not|never|always|often|\\w+ly) ){0,3}(comes? up|shows? up|pops? up|turns? up|appears?|surfaces?|found|seen|shown|listed|visible|noticed)\\b", "i");
const UNITS = "(reviews?|ratings?|stars?|words?|pages?|links?|sites?|searches|times|answers?|photos?|pictures?|posts?|questions?|seconds?|listings?|points|homes?|businesses|visits?|clicks?|views?|months?|days?|years?)";
const LINKING = "(?:(?!(?:on|in|at|of|for|from|to|by|with|and|or|is|are|when|where|as|there|if)\\b)[\\w'-]+\\W+){0,2}";
// a number that counts something, or the rating itself; a value printed with its own unit is one too (xvaluex)
const COUNTED = new RegExp("\\bxvaluex\\b|\\bxnumx\\W+" + LINKING + UNITS + "\\b|\\b(rating|score|stars?)( is| of)?\\W+xnumx\\b", "i");
const AS_PLACE = new RegExp("(?<!\\b(?:rating|score|average|total) )\\b(are|is|sits?|at|as|number|no|stands?|comes?|hold|holds)\\W+xnumx\\b(?!\\W+" + LINKING + UNITS + "\\b)(?=\\W*$|\\W+(on|in|at|of|for|there|here|when|where|today|now)\\b)", "i");
const ASSISTANT = /^(chatgpt|gemini|perplexity|copilot|claude|grok|google ai (overviews?|mode))$/i;   // an AI assistant answers, it is no rival
const ASSET = /\byour (own )?((google|bing|maps?|business) )+(listing|profile|reviews?|rating|description)\b/gi;   // a thing the business owns, named by where it stands ("your map listing")
const TOPIC_LINE = /^(how|where|what)\b[^.,;:!?]{0,70}\??$/i;   // a heading that asks and states nothing ("How you are seen on the map")
const NAMES_OTHER = /^(name|domain|title|url|brand|competitor|rival|website)$/i;

/** Is this slot the name of another business (not the client's own). */
export const isOtherBusiness = (client, { file, segs, value }) => file !== "business.json" && NAMES_OTHER.test(segs[segs.length - 1]?.key || "") && !client.wholeName(value) && !client.site(value);
/** What a slot is in the shape of its sentence. */
export function slotWord(client, slot) {
  if (client.wholeName(slot.value) || client.site(slot.value)) return "xclientx";
  const v = slot.shown ?? slot.value;   // as it is printed: "4.2 s" carries its own unit
  if (/^[\d.,]+$/.test(v)) return "xnumx";
  if (/^[\d.,]+\s*(%|s|ms|seconds?|stars?|KB|MB)$/i.test(v)) return "xvaluex";
  return isOtherBusiness(client, slot) && !ASSISTANT.test(slot.value) ? "xotherx" : "xtextx";
}
/** The place a page's own row gives another business: its position, or its order on the page. */
function placeOnPage(slot) {
  const segs = slot.segs.slice(0, -1), row = walk(slot.json, segs), last = segs[segs.length - 1] || {};
  if (!isObj(row)) return null;
  if (Number.isInteger(row.position)) return row.position;
  if (Number.isInteger(row.rank)) return row.rank;
  const i = last.index ?? last.i ?? null;
  return Number.isInteger(i) && ["organic", "localPack", "pack"].includes(last.key ?? segs[segs.length - 2]?.key) ? i + 1 : null;
}
const RIVAL_LINE = new RegExp("^\\W*xotherx (?:is|comes|ranks|stands|sits|shows up|appears) (" + ORDINAL.join("|") + ")(?: on (?:google|bing)(?: maps)?| on the map| in the results)?(?: for (?:this|that) search| for \\W?xtextx\\W?)?\\W*$", "i");

/** A number of research/reputation.json belongs to its row's own subject: "" or the number that stands as another business's. */
function ratingsOfAnother(client, slots, text) {
  if (!client.names.length && !client.domain) return "";
  const mine = /\b(you|your|yours|xclientx)\b/i.test(text), named = slots.some((s) => slotWord(client, s) === "xotherx" || (s.segs[s.segs.length - 1]?.key === "subject" && s.value !== "client")), rivals = named || /\b(rivals?|competitors?|others?|they|their)\b/i.test(text);
  for (const s of slots) {
    if (s.file !== "research/reputation.json" || !/^[\d.]+$/.test(s.value)) continue;
    let subject = null; for (let k = s.segs.length - 1; k > 0 && !subject; k--) subject = walk(s.json, s.segs.slice(0, k))?.subject ?? null;
    if (subject === "client" ? named && !mine : mine && !rivals) return s.value;
  }
  return "";
}

/** The words of one text outside its pointers and marks: "" or why they are refused. said = the written words and the values of files that are not a page's wording; shape = the text with each
 *  slot as its kind (slotWord) and each mark as xplacex; part = true for a cell or a label that is read together with its neighbours (the shape is then asked of the whole). */
export function saidProblem({ client, said, written, shape, slots, marks, list, part = false }) {
  const byId = marks.map((id) => list.rows.find((r) => r.id === id)).filter(Boolean);
  if (byId.some((r) => r.surface === "average")) {
    if (byId.some((r) => r.surface !== "average")) return { words: "{place:}", reason: "a Search Console average is over many days and places: it never stands beside a page read on one day" };
    const w = /\b(rank(s|ed|ing)?|number|position(ed)?|places?|today|now|currently)\b/i.exec(written);
    if (w) return { words: w[0], reason: "beside a Search Console average write no rank, number, place or today: the printer writes it" };
  }
  for (const r of byId) if (r.stale && !byId.some((n) => !n.stale && sameRead(n) === sameRead(r))) return { words: "{place:" + r.id + "}", reason: "read more than " + MAX_AGE_DAYS + " days ago: say it only beside the newer read of the same search and town (then and now)" };
  const text = shape.replace(/\s+/g, " ").trim(), no = (words, reason) => ({ words, reason: reason + (list.rows.length ? ": " + AS_A_PLACE + "; write the sentence again" : ": no place is on the list, so the report holds no rank sentence; leave it out") });
  const wrong = ratingsOfAnother(client, slots, text);
  if (wrong) return { words: wrong, reason: "the ratings of one business stand as another's: name the business the number belongs to" };
  // another business's standing: one closed form, and only the place its own row on the page holds
  const rival = RIVAL_LINE.exec(text);
  if (rival && list.rows.length) {
    const s = slots.find((x) => slotWord(client, x) === "xotherx");
    if (placeOnPage(s) === ORDINAL.indexOf(rival[1].toLowerCase()) + 1) return null;
    return no(rival[1], "the page this name comes from does not hold it at that place");
  }
  const all = (said + " " + text).replace(ASSET, "your listing"), engine = ENGINE_WORD.exec(all), hit = STRONG.exec(all) || (engine ? STANDING.exec(all) : null);
  if (hit) return no(hit[0].trim(), "a standing said in words");
  if (part || marks.length) return null;
  const mine = AS_YOURS.test(all) || client.names.some((x) => flat(all).includes(x)), others = /\bxotherx\b/.test(text), counted = COUNTED.test(text);
  const bareNumber = AS_PLACE.exec(text);
  if (bareNumber && (mine || engine)) return no("a number that counts nothing", "it reads as a place");
  if (mine && others && (text.match(/\bx(num|value)x\b/g) || []).length < 2) return no("the business beside another one", "a comparison holds a counted number for each of them");   // one number says nothing about the other
  if (counted || (TOPIC_LINE.test(text) && !/\bx(num|other|text|client)x\b/.test(text))) return null;
  const reads = /^search engines?$/i.test(engine?.[0] || "") && /\b(words?|text|read)\b/i.test(text) && !/\b(google|bing|yahoo|maps?)\b/i.test(all);   // what a page gives search engines to read is no standing
  if (engine && !reads && (mine || !/\bx(other|text|num)x\b/.test(text))) return no(engine[0], "the business beside a search engine or the map, with no counted number");
  const seen = SEEN.exec(text);
  if (seen) return no(seen[0], "being found or seen, with no counted number");
  const town = mine && !/\bxtextx\b/.test(text) ? client.served.find((p) => p.city && new RegExp("\\b" + p.city.replace(/[^\w ]/g, ".") + "\\b", "i").test(all)) : null;
  if (town || (mine && /\bin (your|the|this) (town|area|city)\b/i.test(text) && !/\bxtextx\b/.test(text))) return no(town ? town.city : "in your town", "the business in its town, with no counted number");
  return null;
}
