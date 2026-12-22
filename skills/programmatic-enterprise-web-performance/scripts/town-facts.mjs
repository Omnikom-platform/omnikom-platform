// Usage: node town-facts.mjs <pewp dir> --import <folder> [--allow <source id>]... [--state <ST>] [--today YYYY-MM-DD] [--json <report file>]
// TOWN-FACTS slice 1: reads the town files a client already has (census-cities, city-facts, market, market-extra, city-local,
// osm-walk, sources) and writes their facts into <pewp>/plan/programmatic-data.json under each town's page path; the page's
// town is plan/sitemap.json "location" (name AND state). The source folder is only read. Facts this tool did not write are
// kept; a second run changes nothing. A fact knows the folder it came from (importedFrom): reading that folder again replaces
// its facts, and of two folders' figures for one fact the newer one stays. No network. Exit 0 = written (what was left out is listed), 2 = cannot judge.
// --allow: write an "unclear" source (a "no" source is never written). --state: the state of held towns whose files name none.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { readFolder, townFacts, parseLocation, townKey, norm, stateCode, sourceRule, periodEnd, ageInDays, OLD, TWO_PLACES } from "./lib-town-facts.mjs";

const USAGE = "usage: node town-facts.mjs <pewp dir> --import <folder> [--allow <source id>]... [--state <ST>] [--today YYYY-MM-DD] [--json <report file>]";
const LISTED = /^(no source|no date|no licence|no period|past its age limit)$/; // named one by one; the rest are counted
const newer = (a, b) => periodEnd(a.period) + a.date > periodEnd(b.period) + b.date;
const inside = (dir, p) => !path.relative(dir, p).startsWith("..") && !path.isAbsolute(path.relative(dir, p));

export function importTowns({ pewp, from, allow = new Set(), state = null, today }) {
  if (!fs.existsSync(from)) throw new Error("source folder not found: " + from);
  [pewp, from] = [pewp, from].map((d) => fs.realpathSync.native(d)); // a junction is another name of the same folder
  const folder = path.relative(pewp, from).split(path.sep).join("/");
  const planDir = path.join(pewp, "plan"), dataFile = path.join(planDir, "programmatic-data.json");
  const json = (f) => JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
  if (inside(from, dataFile)) throw new Error("the source folder is read only and the project is inside it: " + from);
  const sitemapFile = path.join(planDir, "sitemap.json");
  if (!fs.existsSync(sitemapFile)) throw new Error("plan/sitemap.json not found in " + pewp + " (run plan-site.mjs)");
  const sitemap = json(sitemapFile);
  const progFile = path.join(planDir, "programmatic.json");
  const need = (fs.existsSync(progFile) ? json(progFile).gate?.minLocalFacts : null) ?? 4;
  const held = readFolder(from, { state });
  if (!held.files.some((f) => f !== "sources.json")) throw new Error("no town file in " + from);
  const before = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : null;
  const data = before === null ? { note: "A fact counts only with value, source and date.", records: {} } : json(dataFile);
  data.records ||= {};
  const report = { pages: [], unmatched: [], noLocation: [], short: [], listed: [], leftOut: {}, sources: {}, keptOther: 0, unproven: [], allowIgnored: [...allow].filter((id) => sourceRule(id).permission === "no") };
  const seen = new Set(), unproven = new Set();
  const source = (id) => (report.sources[id] ||= { permission: sourceRule(id).permission, written: 0, held: 0 });
  for (const page of sitemap.pages || []) {
    if (!page.location) { if (page.programmatic) report.noLocation.push(page.path); continue; }
    const at = parseLocation(page.location);
    const key = townKey(at.name, at.state);
    const town = held.towns.get(key);
    const why = !at.state ? "no state in the location" : TWO_PLACES[at.state]?.includes(norm(at.name)) ? "two places of this name in " + at.state
      : !town ? (held.stateless.has(norm(at.name)) ? "held, but its files name no state (--state says it)" : "not held")
      : town.two ? "two held towns of this name and state" : null;
    let facts = [], first = false; // first: a town is counted once, however many pages it has
    if (why) report.unmatched.push({ path: page.path, location: page.location, why });
    else {
      const r = townFacts(town, { name: at.name, today, allow, entries: held.entries });
      if (!seen.has(key)) {
        first = Boolean(seen.add(key));
        for (const x of r.leftOut) report.leftOut[x.why] = (report.leftOut[x.why] || 0) + 1;
        for (const id of r.held) source(id).held++;
        for (const id of r.unproven) unproven.add(id);
      }
      facts = r.facts.map((f) => ({ ...f, importedFrom: folder + "/" + f.importedFrom }));
      for (const x of r.leftOut) if (LISTED.test(x.why)) report.listed.push({ path: page.path, id: x.id, why: x.why });
    }
    // this tool's facts from the folder read now are replaced; of another folder's facts only one past its age limit goes
    const rec = data.records[page.path];
    const kept = (rec?.facts || []).filter((f) => {
      if (!f.importedFrom) return true;
      if (path.posix.dirname(f.importedFrom) === folder) return false;
      if (!(ageInDays(f.period, today) > (held.entries.get(f.sourceId)?.maxPeriodAgeDays ?? sourceRule(f.sourceId).age))) return true;
      report.listed.push({ path: page.path, id: f.id, why: OLD });
      return false;
    });
    const written = facts.filter((f) => !kept.some((k) => k.importedFrom && k.id === f.id && !newer(f, k)));
    const all = [...kept.filter((k) => !k.importedFrom || !written.some((f) => f.id === k.id)), ...written];
    if (first) { for (const f of written) source(f.sourceId).written++; report.keptOther += facts.length - written.length; }
    if (rec) rec.facts = all;
    else if (all.length) data.records[page.path] = { facts: all };
    report.pages.push({ path: page.path, town: at.name, state: at.state, written: written.length, total: all.length });
    if (page.programmatic !== false && all.length < need) report.short.push({ path: page.path, town: at.name, facts: all.length, need });
  }
  report.unproven = [...unproven].sort();
  const after = JSON.stringify(data, null, 1) + "\n";
  if (after !== before) {
    const tmp = dataFile + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, after);
    fs.renameSync(tmp, dataFile);
  }
  return report;
}

export function reportLines(r, allow) {
  const L = [];
  const yes = Object.values(r.sources).filter((s) => s.permission === "yes").reduce((a, s) => a + s.written, 0);
  L.push("pages with a town: " + r.pages.length + "; yes: " + yes + " fact(s) written");
  for (const [id, s] of Object.entries(r.sources).sort()) {
    if (s.permission === "unclear") L.push("unclear " + id + ": " + (allow.has(id) ? s.written + " written because of --allow" : s.held + " held back (--allow " + id + " writes them)"));
    if (s.permission === "no") L.push("no " + id + ": " + s.held + " held back, never written");
  }
  if (r.keptOther) L.push("kept from another folder: " + r.keptOther + " (its figure is as new or newer)");
  for (const id of allow) if (!r.sources[id] && !r.allowIgnored.includes(id)) L.push("--allow " + id + ": no figure of that source here");
  for (const id of r.allowIgnored) L.push("--allow " + id + " ignored: that source is never written");
  if (r.unproven.length) L.push("licence UNPROVEN: " + r.unproven.join(", "));
  for (const [why, n] of Object.entries(r.leftOut).sort()) L.push("left out, " + why + ": " + n);
  for (const x of r.listed) L.push("REFUSED " + x.path + " " + x.id + ": " + x.why);
  for (const x of r.unmatched) L.push("UNMATCHED " + x.path + " " + x.location + ": " + x.why);
  for (const p of r.noLocation) L.push("NO LOCATION " + p);
  for (const x of r.short) L.push("SHORT " + x.path + " " + x.town + ": " + x.facts + " of " + x.need + " facts");
  return L;
}

function run() {
  const a = process.argv.slice(2);
  if (a.includes("--help")) { console.log(USAGE); return 0; }
  const opts = { "--allow": [] }, pos = [];
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) { pos.push(a[i]); continue; }
    if (!["--import", "--allow", "--state", "--today", "--json"].includes(a[i]) || a[i + 1] === undefined) { console.error(USAGE); return 2; }
    if (a[i] === "--allow") opts[a[i]].push(a[++i]); else opts[a[i]] = a[++i];
  }
  const state = opts["--state"] ? stateCode(opts["--state"]) : null;
  const today = opts["--today"] || new Date().toISOString().slice(0, 10);
  if (pos.length !== 1 || !opts["--import"] || (opts["--state"] && !state) || !Number.isFinite(Date.parse(today))) { console.error(USAGE); return 2; }
  const allow = new Set(opts["--allow"]);
  try {
    const from = path.resolve(opts["--import"]);
    if (opts["--json"] && fs.existsSync(from) && inside(fs.realpathSync.native(from), fs.realpathSync.native(path.dirname(path.resolve(opts["--json"]))))) throw new Error("the source folder is read only: no report inside it");
    const report = importTowns({ pewp: path.resolve(pos[0]), from, allow, state, today });
    console.log(reportLines(report, allow).join("\n"));
    if (opts["--json"]) fs.writeFileSync(path.resolve(opts["--json"]), JSON.stringify(report, null, 1) + "\n");
    return 0;
  } catch (e) { console.error("CANNOT: " + e.message); return 2; }
}
if (isMain(import.meta.url)) process.exitCode = run();
