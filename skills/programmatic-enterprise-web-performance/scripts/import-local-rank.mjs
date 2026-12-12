// The client's own local ranking per search, read from what the collector saved: one file per engine and search in <pewp>/captures/local/rank/
// (<engine>-<query>.json). NO script fetches a page here: this reads the saved files and writes ONE normalized JSON, research/local-rank.json.
// Usage: node import-local-rank.mjs <url> [--dir DIR (default <pewp>/captures/local/rank)] [--max-age-days 30] [--cwd DIR]
// One file per engine and search (the collector's own shape): { "engine":"google"|"bing", "query":"roof repair Alder Bay", "city":"Alder Bay, WA", "count":14,
//   "err":null, "myRank":3, "top5":[{"rank":1,"name":"..."}], "capturedAt":"ISO", "capturedIn":"omnikom collector (plain request, US exit)" }
//   myRank is the position of the client's own listing in the list (1 = first), null when it is not in the list; err is a text when the read failed.
// A file without an engine (google or bing), a query, a count or a myRank key is REJECTED with the reason (own-profile.json is the client's own listing read, not a ranking).
// Output: research/local-rank.json { rows:[{engine, query, city, position, status, reason, listed, top5, file, capturedAt, ageDays, stale}],
//   summary:{ seeds:[{query, city, google:{position, status, reason?}, bing:{...}}], googleRanked, bingRanked } }.
//   status: "ranked" (position 1 or more), "not found" (read fine, the client is not in the list), "blocked" (the read failed: reason says why), "not read" (no file for that engine).
import { cli, nonEmpty } from "./lib-captures.mjs";

const ENGINES = ["google", "bing"];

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
    const status = err ? "blocked" : j.myRank === null ? "not found" : "ranked";
    return { errors: [], row: { engine: j.engine, query: j.query.trim(), city: nonEmpty(j.city) ? j.city : null, position: err ? null : j.myRank, status, reason: err, listed: j.count, top5: Array.isArray(j.top5) ? j.top5.slice(0, 5) : [] } };
  },
  summarize(rows) {
    const seeds = [];
    for (const r of rows) {
      let s = seeds.find((x) => x.query.toLowerCase() === r.query.toLowerCase());
      if (!s) seeds.push(s = { query: r.query, city: r.city, google: { position: null, status: "not read" }, bing: { position: null, status: "not read" } });
      s[r.engine] = { position: r.position, status: r.status, ...(r.reason ? { reason: r.reason } : {}) };
    }
    seeds.sort((a, b) => a.query.localeCompare(b.query));
    return { seeds, googleRanked: seeds.filter((s) => s.google.status === "ranked").length, bingRanked: seeds.filter((s) => s.bing.status === "ranked").length };
  },
};

await cli(import.meta.url, def);
