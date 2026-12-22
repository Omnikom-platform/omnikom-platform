#!/usr/bin/env node
// town-facts-census.mjs (TOWN-FACTS slice 2): Census facts for the towns of the page plan, one request per state, into <pewp>/plan/programmatic-data.json
// through the store of lib-town-facts.mjs (beside what town-facts.mjs --import wrote: the newer survey years stay).
// Usage: node town-facts-census.mjs <pewp folder> [--town "Name, ST[, County]"]... [--counties <national_place_by_county2020.txt>] [--today YYYY-MM-DD] [--yes]
// --town: only the pages of these towns; the county settles a name two places of one state share. Without it: every page of plan/sitemap.json with a location.
// Without --yes it says which states, how many requests and to which host, and makes none. The key is read from CENSUS_API_KEY only and is written nowhere.
// Each state's answer is kept, without the key, in <pewp>/cache/census-acs5/ and used again for 300 days.
// CENSUS_API_BASE is the test hook (this machine only). Exit 0 done or nothing asked, 2 cannot judge, 3 BLOCKED (nothing written to the plan).
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { UA } from "./research-lib.mjs";
import { openStore, shortLine, parseLocation, townKey, NOTICE } from "./lib-town-facts.mjs";
import { YEAR, VARS, FIPS, readRows, parseCounties, matchTown, factsOf } from "./lib-town-census.mjs";

const HOST = "https://api.census.gov", KEEP_DAYS = 300, FOLDER = "cache/census-acs5";
const USAGE = 'usage: node town-facts-census.mjs <pewp folder> [--town "Name, ST[, County]"]... [--counties <file>] [--today YYYY-MM-DD] [--yes]';
class Blocked extends Error {}

const address = (base, st) => base + "/data/" + YEAR + "/acs/acs5?get=NAME," + VARS.join(",") + "&for=place:*&in=state:" + FIPS[st];
const fileOf = (st) => FOLDER + "/acs5-" + YEAR + "-state-" + FIPS[st] + ".json";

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
    res = await fetch(address(base, st) + "&key=" + encodeURIComponent(key), { redirect: "manual", headers: { "user-agent": UA }, signal: AbortSignal.timeout(60000) });
    body = await res.text();
  } catch (e) { throw new Blocked("the Census request for " + st + " did not get through (" + (e.cause?.code || e.name) + ") | unblocks: the network, then run again"); }
  if (res.status !== 200) throw new Blocked("the Census answered " + res.status + " for " + st + " | unblocks: check the key and api.census.gov, then run again");
  let table;
  try { table = JSON.parse(body); if (!readRows(table).some((r) => r.state === FIPS[st])) throw new Error("no place of the state"); } catch { throw new Blocked("the Census answered 200 for " + st + " but not with the table asked for | unblocks: check that the key is active and the variable names still exist"); }
  if (JSON.stringify(table).includes(key)) throw new Blocked("the Census answer for " + st + " (200) repeats the key, so it is not kept | unblocks: read the answer by hand");
  return { url: address(base, st), vars: VARS.join(","), fetchedAt: new Date().toISOString(), table };
}

async function run(argv) {
  const named = new Map(), opt = { today: new Date().toISOString().slice(0, 10) }; // named: town key -> { asked, county }
  let pewp = null, yes = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes") yes = true;
    else if (a === "--town" && argv[i + 1]) {
      const [name, state = "", county] = argv[++i].split(",").map((x) => x.trim()), at = parseLocation(name + "," + state);
      named.set(townKey(at.name, at.state), { asked: argv[i], county });
    } else if ((a === "--counties" || a === "--today") && argv[i + 1]) opt[a.slice(2)] = argv[++i];
    else if (!a.startsWith("--") && !pewp) pewp = a;
    else { console.log(USAGE); return 2; }
  }
  if (!pewp || !Number.isFinite(Date.parse(opt.today))) { console.log(USAGE); return 2; }

  const base = process.env.CENSUS_API_BASE || HOST;
  if (base !== HOST && !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Blocked("CENSUS_API_BASE is a test address of this machine only, and the key goes to " + HOST + " | unblocks: unset CENSUS_API_BASE");
  const counties = opt.counties ? parseCounties(fs.readFileSync(opt.counties, "utf8")) : null;
  const store = openStore(pewp);
  const located = store.pages.filter((p) => p.location).map((page) => { const at = parseLocation(page.location); return { page, at, key: townKey(at.name, at.state) }; });
  const towns = located.filter((t) => !named.size || named.has(t.key));
  for (const p of store.pages) if (!p.location && p.programmatic) console.log("NO LOCATION " + p.path);
  for (const [key, n] of named) if (!towns.some((t) => t.key === key)) console.log("left out: " + n.asked + ": no page of the plan is for it");
  const states = [...new Set(towns.map((t) => t.at.state).filter(Boolean))];
  const held = new Map(states.map((st) => [st, cached(path.join(pewp, fileOf(st)))]));
  const need = states.filter((st) => !held.get(st));
  console.log("states: " + (states.map((st) => st + " (" + FIPS[st] + ")").join(", ") || "none") + "; " + need.length + " request" + (need.length === 1 ? "" : "s") + " to " + new URL(base).host + (states.length > need.length ? "; " + (states.length - need.length) + " state(s) held in the cache" : ""));
  if (need.length && !yes) { console.log("NO REQUEST MADE: add --yes to make " + (need.length === 1 ? "it" : "them")); return 0; }
  const key = process.env.CENSUS_API_KEY;
  if (need.length && !key) throw new Blocked("no CENSUS_API_KEY in the environment | unblocks: set CENSUS_API_KEY for this process (a free key from api.census.gov/data/key_signup.html)");
  for (const st of need) {
    const answer = await ask(base, st, key), file = path.join(pewp, fileOf(st));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".tmp", JSON.stringify(answer) + "\n");
    fs.renameSync(file + ".tmp", file);
    held.set(st, answer);
  }

  const rows = new Map(states.map((st) => [st, readRows(held.get(st).table)])), leftOut = {};
  let filled = 0;
  for (const { page, at, key: town } of towns) {
    const who = page.path + " " + page.location, answer = held.get(at.state);
    const hit = matchTown(at.name, at.state, rows.get(at.state) || [], named.get(town)?.county, counties);
    const r = hit.row ? factsOf(hit.row, { town: at.name, date: answer.fetchedAt.slice(0, 10), url: answer.url, file: fileOf(at.state), today: opt.today }) : { facts: [], leftOut: [] };
    const put = store.put(page, at.name, r.facts, { folder: FOLDER, today: opt.today });
    for (const l of r.leftOut) leftOut[l.why] = (leftOut[l.why] || 0) + 1;
    if (hit.row) {
      filled++;
      console.log(who + ": " + hit.official + " (" + hit.row.state + hit.row.place + "), " + put.written.length + " facts written, " + (r.facts.length - put.written.length) + " kept from another folder (as new or newer)" +
        (r.leftOut.length ? ", left out: " + r.leftOut.map((l) => l.id + " (" + l.why + ")").join(", ") : ""));
    } else console.log("left out: " + who + ": " + hit.why);
    for (const x of put.old) console.log("REFUSED " + x.path + " " + x.id + ": " + x.why);
    if (put.short) console.log(shortLine(put.short));
  }
  store.save();
  console.log(filled + " of " + towns.length + " page(s) -> plan/programmatic-data.json" + (Object.keys(leftOut).length ? "; facts left out: " + Object.entries(leftOut).map(([w, n]) => n + " " + w).join(", ") : ""));
  console.log(NOTICE);
  return 0;
}

export async function cli(argv = process.argv.slice(2)) {
  try { return await run(argv); }
  catch (e) {
    const key = process.env.CENSUS_API_KEY;
    console.log((e instanceof Blocked ? "BLOCKED: " : "CANNOT: ") + (key ? String(e.message).split(key).join("***") : e.message));
    return e instanceof Blocked ? 3 : 2;
  }
}
if (isMain(import.meta.url)) process.exitCode = await cli();
