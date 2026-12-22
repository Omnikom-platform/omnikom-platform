// The client's own local ranking per search, read from what the collector saved: one file per engine, search and point in <pewp>/captures/local/rank/
// (<engine>-<query>_<lat>_<lng>.json; a file without a point, older or blocked, is <engine>-<query>.json and is read the same, its point null). NO script fetches a page here: this reads the saved files and writes ONE normalized JSON, research/local-rank.json.
// Usage: node import-local-rank.mjs <url> [--dir DIR (default <pewp>/captures/local/rank)] [--max-age-days 30] [--cwd DIR]
// One file per engine, search and point (the collector's own shape): { "engine":"google"|"bing", "query":"roof repair Alder Bay", "city":"Alder Bay, WA", "lat":47.1, "lng":-122.1, "count":14,
//   "err":null, "myRank":3, "own":{"name":"...","by":["name","phone"]}, "top5":[{"rank":1,"name":"..."}], "capturedAt":"ISO", "capturedIn":"omnikom collector (plain request, US exit)" }
//   myRank is the position of the client's own listing in the list (1 = first), null when it is not in the list; err is a text when the read failed.
//   own says what agreed with the client's record (null: nothing did); a rank is taken only with "name" and a second fact (collector/src/own-listing.mjs).
//   "notSure":{"name","by"} = one side alone agreed. A file without own, or without a town, is "not proven": read again.
// A file without an engine (google or bing), a query, a count or a myRank key is REJECTED with the reason (own-profile.json is the client's own listing read, not a ranking).
// Output: research/local-rank.json { rows:[{engine, query, city, lat, lng, position, status, reason, listed, top5, file, capturedAt, ageDays, stale}],
//   summary:{ seeds:[{query, city, google:{position, status, reason?}, bing:{...}, points:[{lat, lng, city, google:{position, status}, bing:{...}}]}], googleRanked, bingRanked } }.
//   A search has a position of its own only where every point read says the same; points that differ give status "by point" and no position (see points).
//   status: "ranked" (position 1 or more), "not found" (read fine, the client is not in the list), "blocked" (the read failed: reason says why), "not read" (no file for that engine),
//   "not sure" (one side alone agreed: reason names the listing), "not proven" (the file does not say what it matched or names no town). Only "ranked" has a position.
//   "not read" also covers a read that brought no listing at all (count 0, err "not read: ..." or none): never "not found".
import { cli, nonEmpty } from "./lib-captures.mjs";

const ENGINES = ["google", "bing"];
const SECOND = ["phone", "address", "website", "place id"];

export const def = {
  module: "local-rank", dir: "local/rank", out: "local-rank", script: "import-local-rank.mjs",
  how: "the collector reads the Google and Bing local lists for each search and saves one file per engine and search in <pewp>/captures/local/rank/ in the format at the top of scripts/import-local-rank.mjs",
  who: (j) => j.browser || j.capturedIn,
  check(j) {
    const e = [];
    if (!ENGINES.includes(j.engine)) e.push("engine must be google or bing");
    if (!nonEmpty(j.query)) e.push("no query (not a ranking file)");
    if (!Number.isInteger(j.count) || j.count < 0) e.push("no count of the listings read");
    if (!("myRank" in j)) e.push("no myRank (the client's position, or null)");
    else if (j.myRank !== null && !(Number.isInteger(j.myRank) && j.myRank >= 1)) e.push("myRank must be null or a position of 1 or more");
    if (e.length) return { errors: e };
    const err = nonEmpty(j.err) ? j.err.trim() : null;
    const city = nonEmpty(j.city) && j.city !== "(primary)" ? j.city : null, by = j.own?.by || [];
    // OWN-RANK: a rank, or "not found", is taken only from a row that says what it matched and names a town
    const proven = "own" in j && !!city && (j.myRank === null || (by.includes("name") && by.some((x) => SECOND.includes(x))));
    const empty = err ? err.startsWith("not read:") : j.count === 0;
    const status = empty ? "not read" : err ? "blocked" : j.notSure ? "not sure" : !proven ? "not proven" : j.myRank === null ? "not found" : "ranked";
    const reason = err || (empty ? "not read: no listings came back" : null) || (status === "not sure" ? `not sure: "${j.notSure.name}" agrees by ${(j.notSure.by || []).join(" and ")} only${j.notSure.why ? `; ${j.notSure.why}` : ""}`
      : status === "not proven" ? "rank not proven, read again: the file does not say what it matched, or names no town" : null);
    const point = Number.isFinite(j.lat) && Number.isFinite(j.lng);
    return { errors: [], row: { engine: j.engine, query: j.query.trim(), city, lat: point ? j.lat : null, lng: point ? j.lng : null, position: status === "ranked" ? j.myRank : null, status, reason, listed: j.count, top5: Array.isArray(j.top5) ? j.top5.slice(0, 5) : [] } };
  },
  summarize(rows) {
    const seeds = [], unreadYet = () => ({ position: null, status: "not read" });
    for (const r of rows) {
      let s = seeds.find((x) => x.query.toLowerCase() === r.query.toLowerCase());
      if (!s) seeds.push(s = { query: r.query, city: r.city, google: null, bing: null, points: [] });
      s.city ||= r.city;
      let p = s.points.find((x) => x.lat === r.lat && x.lng === r.lng);
      if (!p) s.points.push(p = { lat: r.lat, lng: r.lng, city: r.city, google: unreadYet(), bing: unreadYet() });
      p.city ||= r.city;
      p[r.engine] = { position: r.position, status: r.status, ...(r.reason ? { reason: r.reason } : {}) };
    }
    for (const s of seeds) {
      // one position per search only where every point read says the same; a file without a point never speaks over a read point
      const read = s.points.filter((p) => p.lat !== null), judged = read.length ? read : s.points;
      for (const engine of ENGINES) {
        const same = judged.every((p) => p[engine].status === judged[0][engine].status && p[engine].position === judged[0][engine].position);
        s[engine] = same ? judged[0][engine] : { position: null, status: "by point" };
      }
      // the copy keeps a search when one engine has an answer and then counts the other as not listed: "by point" on one engine is "by point" on both
      if (ENGINES.some((e) => s[e].status === "by point")) for (const e of ENGINES) s[e] = { position: null, status: "by point" };
      // a read's reason is internal only and the copy's data takes the points as they are
      for (const p of s.points) for (const engine of ENGINES) p[engine] = { position: p[engine].position, status: p[engine].status };
    }
    seeds.sort((a, b) => a.query.localeCompare(b.query));
    return { seeds, googleRanked: seeds.filter((s) => s.google.status === "ranked").length, bingRanked: seeds.filter((s) => s.bing.status === "ranked").length };
  },
};

await cli(import.meta.url, def);
