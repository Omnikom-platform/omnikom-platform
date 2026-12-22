#!/usr/bin/env node
// town-facts-census.mjs (TOWN-FACTS slice 2): Census facts for named towns, one request per state.
// Usage: node town-facts-census.mjs <pewp folder> --town "Name, ST[, County]" [--town ...] [--counties <national_place_by_county2020.txt>] [--out <file>] [--yes]
// Without --yes it says which states, how many requests and to which host, and makes none. The key is read from CENSUS_API_KEY only and is written nowhere.
// Each state's answer is kept, without the key, in <pewp>/cache/census-acs5/ and used again for 300 days. The facts go to <pewp>/plan/town-facts-census.json.
// CENSUS_API_BASE is the test hook (this machine only). Exit 0 done or nothing asked, 2 usage, 3 BLOCKED.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { UA } from "./research-lib.mjs";
import { YEAR, VARS, NOTICE, stateOf, readRows, parseCounties, matchTown, factsOf } from "./lib-town-census.mjs";

const HOST = "https://api.census.gov", KEEP_DAYS = 300;
const USAGE = 'usage: node town-facts-census.mjs <pewp folder> --town "Name, ST[, County]" [--town ...] [--counties <file>] [--out <file>] [--yes]';
class Blocked extends Error {}

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", text);
  fs.renameSync(file + ".tmp", file);
};
const address = (base, fips) => base + "/data/" + YEAR + "/acs/acs5?get=NAME," + VARS.join(",") + "&for=place:*&in=state:" + fips;

function cached(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, "utf8"));
    return c.vars === VARS.join(",") && Date.now() - Date.parse(c.fetchedAt) < KEEP_DAYS * 86400000 ? c : null;
  } catch { return null; }
}

// one attempt; nothing of the answer is printed or kept unless it is the table (a server may repeat the key back)
async function ask(base, st, key) {
  let res, body;
  try {
    res = await fetch(address(base, st.fips) + "&key=" + encodeURIComponent(key), { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(60000) });
    body = await res.text();
  } catch (e) { throw new Blocked("the Census request for " + st.code + " did not get through (" + (e.cause?.code || e.name) + ") | unblocks: the network, then run again"); }
  if (res.status !== 200) throw new Blocked("the Census answered " + res.status + " for " + st.code + " | unblocks: check the key and api.census.gov, then run again");
  let table;
  try { table = JSON.parse(body); if (!readRows(table).some((r) => r.state === st.fips)) throw new Error("no place of the state"); } catch { throw new Blocked("the Census answered 200 for " + st.code + " but not with the table asked for | unblocks: check that the key is active and the variable names still exist"); }
  if (JSON.stringify(table).includes(key)) throw new Blocked("the Census answer for " + st.code + " (200) repeats the key, so it is not kept | unblocks: read the answer by hand");
  return { url: address(base, st.fips), vars: VARS.join(","), fetchedAt: new Date().toISOString(), table };
}

async function run(argv) {
  const opt = { town: [] };
  let pewp = null, yes = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") yes = true;
    else if (a === "--town" && argv[i + 1]) opt.town.push(argv[++i]);
    else if ((a === "--counties" || a === "--out") && argv[i + 1]) opt[a.slice(2)] = argv[++i];
    else if (!a.startsWith("--") && !pewp) pewp = a;
    else { console.log(USAGE); return 2; }
  }
  if (!pewp || !opt.town.length) { console.log(USAGE); return 2; }

  const base = process.env.CENSUS_API_BASE || HOST;
  if (base !== HOST && !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Blocked("CENSUS_API_BASE is a test address of this machine only, and the key goes to " + HOST + " | unblocks: unset CENSUS_API_BASE");
  const counties = opt.counties ? parseCounties(fs.readFileSync(opt.counties, "utf8")) : null;
  const towns = opt.town.map((t) => { const [town, state, county] = t.split(",").map((x) => x.trim()); return { asked: t, town, county: county || null, st: stateOf(state) }; });
  const states = [...new Set(towns.map((t) => t.st).filter(Boolean))];
  const cacheFile = (st) => path.join(pewp, "cache", "census-acs5", "acs5-" + YEAR + "-state-" + st.fips + ".json");
  const held = new Map(states.map((st) => [st, cached(cacheFile(st))]));
  const need = states.filter((st) => !held.get(st));
  console.log("states: " + (states.map((s) => s.code + " (" + s.fips + ")").join(", ") || "none") + "; " + need.length + " request" + (need.length === 1 ? "" : "s") + " to " + new URL(base).host + (states.length > need.length ? "; " + (states.length - need.length) + " state(s) held in the cache" : ""));
  if (need.length && !yes) { console.log("NO REQUEST MADE: add --yes to make " + (need.length === 1 ? "it" : "them")); return 0; }
  const key = process.env.CENSUS_API_KEY;
  if (need.length && !key) throw new Blocked("no CENSUS_API_KEY in the environment | unblocks: set CENSUS_API_KEY for this process (a free key from api.census.gov/data/key_signup.html)");
  for (const st of need) {
    const answer = await ask(base, st, key);
    write(cacheFile(st), JSON.stringify(answer) + "\n");
    held.set(st, answer);
  }

  const rows = new Map(states.map((st) => [st, readRows(held.get(st).table)]));
  const done = [], unmatched = [], leftOutCounts = {};
  for (const t of towns) {
    const hit = t.st ? matchTown(t.town, t.st.code, rows.get(t.st), t.county, counties) : { why: "no state" };
    if (!hit.row) { unmatched.push({ asked: t.asked, why: hit.why }); console.log("left out: " + t.asked + ": " + hit.why); continue; }
    const answer = held.get(t.st);
    const r = factsOf(hit.row, { town: t.town, date: answer.fetchedAt.slice(0, 10), url: answer.url });
    for (const l of r.leftOut) leftOutCounts[l.why] = (leftOutCounts[l.why] || 0) + 1;
    done.push({ asked: t.asked, town: t.town, state: hit.row.state, county: t.county, place: hit.row.place, type: hit.type, official: hit.official, facts: r.facts, leftOut: r.leftOut });
    console.log(t.asked + ": " + hit.official + " (" + hit.row.state + hit.row.place + "), " + r.facts.length + " facts, " + r.leftOut.length + " left out");
  }
  const out = opt.out || path.join(pewp, "plan", "town-facts-census.json");
  write(out, JSON.stringify({ notice: NOTICE, towns: done, unmatched, leftOutCounts }, null, 1) + "\n");
  console.log(done.length + " of " + towns.length + " town(s) -> " + out + (Object.keys(leftOutCounts).length ? "; facts left out: " + Object.entries(leftOutCounts).map(([w, n]) => n + " " + w).join(", ") : ""));
  console.log(NOTICE);
  return 0;
}

export async function cli(argv = process.argv.slice(2)) {
  try { return await run(argv); }
  catch (e) {
    const key = process.env.CENSUS_API_KEY;
    console.log((e instanceof Blocked ? "BLOCKED: " : "ERROR: ") + (key ? String(e.message).split(key).join("***") : e.message));
    return e instanceof Blocked ? 3 : 2;
  }
}
if (isMain(import.meta.url)) process.exitCode = await cli();
