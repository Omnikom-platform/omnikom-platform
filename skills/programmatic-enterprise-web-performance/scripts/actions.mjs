// Usage: node actions.mjs <url or profile:slug> [--cwd DIR]
// Writes research/own-pages.json (lib-own-facts.mjs), site-causes.json (lib-site-causes.mjs) and {pewp}/actions.json, what to get done (lib-actions.mjs), after the plan is signed and before the audit writer. No model, no network.
//   reads  {pewp}/report.json; site-causes.json, research/own-pages.json and authority/opportunities.json if they are there; plan/site.json with approved/plan/digest.json (no signature: no new pages are named), the newest psi/<date>.json (Google's phone test) with the raw answer its home row names
// Exit 0 "ACTIONS OK: ...". Exit 2 usage. Exit 3 "BLOCKED: <what> | unblocks: <what>" (the file is then {}: an older list is never left).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { locate } from "./state.mjs";
import { actionsOf } from "./lib-actions.mjs";
import { linkPeriod } from "./lib-program-lines.mjs";
import { writeOwnPages } from "./lib-own-facts.mjs";
import { writeSiteCauses } from "./lib-site-causes.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const USAGE = "usage: node actions.mjs <url or profile:slug> [--cwd DIR]";
const J = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };

// Google's phone test of the home page, read as phone() of lib-program-lines.mjs reads it: the newest psi/<day>.json, the mobile row of "/"
function googleTest(pewp) {
  const dir = path.join(pewp, "psi");
  const newest = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().at(-1) : null;
  const home = (u) => { try { return new URL(u).pathname === "/"; } catch { return false; } };
  const row = (newest ? J(path.join(dir, newest))?.pages || [] : []).find((p) => p?.strategy === "mobile" && home(p.url));
  if (!row) return null;
  let audits = null; try { audits = JSON.parse(J(path.join(pewp, row.cacheFile)).text).lighthouseResult.audits; } catch { /* no raw answer: no part is named */ }
  return { lcpMs: row.lcpMs, tbtMs: row.tbtMs, audits };
}

// a search with a town in it is always 0 in a count of the whole country: that says nothing about it (HEAD, 2026-12-23 8:35 AM)
function townWords(pewp) {
  const b = J(path.join(pewp, "approved", "business.json")) || J(path.join(pewp, "business.json")) || {};
  return (b.locations || []).flatMap((l) => [l?.name, l?.city, ...(l?.serviceArea || [])]).map((x) => String(typeof x === "string" ? x : x?.name || x?.city || "").split(",")[0].trim().toLowerCase()).filter((x) => x.length > 2);
}

// the spellings of his address on his own pages, from the newest day of the address check
function spellingsOf(pewp) {
  const dir = path.join(pewp, "local"), day = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().at(-1) : null;
  const list = day ? J(path.join(dir, day, "nap.json"))?.site?.addresses : null;
  return Array.isArray(list) ? list.filter((x) => x?.said) : null;
}

export function main(argv) {
  const key = argv[0], usage = (why) => { console.log((why ? why + "\n" : "") + USAGE); return 2; };
  if (!key || key.startsWith("--")) return usage("no run was named");
  let loc; try { loc = locate(key, { cwd: path.resolve(argv.includes("--cwd") ? argv[argv.indexOf("--cwd") + 1] : process.cwd()) }); } catch (e) { return usage(e.message); }
  const pewp = loc.pewp, outFile = path.join(pewp, "actions.json");
  const report = J(path.join(pewp, "report.json")), fixes = J(path.join(here, "..", "client-copy", "fixes.json"));
  if (!report?.questions || !Array.isArray(fixes)) {
    if (fs.existsSync(pewp)) fs.writeFileSync(outFile, "{}\n");
    console.log("BLOCKED: there is no " + (report?.questions ? "client-copy/fixes.json" : "report.json of this run") + " | unblocks: run report-live first");
    return 3;
  }
  fs.writeFileSync(outFile, "{}\n");   // a stop in the middle leaves no older list
  writeOwnPages(pewp);   // the words of his own pages, counted before the rows that name the short ones
  writeSiteCauses(pewp);   // the signed list of site faults, proven on the raw pages, before the rows that name them
  const towns = townWords(pewp), hasTown = (q) => /\bnear\b/i.test(q) || towns.some((t) => String(q).toLowerCase().includes(t));
  // signed = the plan that lies there now; one made again after the signature is not
  const signature = J(path.join(pewp, "approved", "plan", "digest.json")), planNow = J(path.join(pewp, "plan", "digest.json"));
  const signed = !!signature && (!planNow || JSON.stringify(signature) === JSON.stringify(planNow));
  const doc = actionsOf({ report, site: J(path.join(pewp, "plan", "site.json")), signed, google: googleTest(pewp), fixes, causes: J(path.join(pewp, "site-causes.json")) || [], ownPages: J(path.join(pewp, "research", "own-pages.json")), opportunities: J(path.join(pewp, "authority", "opportunities.json")), typed: { notOnPages: J(path.join(pewp, "research", "bing.json"))?.notOnPages, counted0: (J(path.join(pewp, "targets.json"))?.clusters || []).filter((c) => c.volume?.value === 0 && !hasTown(c.primaryQuery)).map((c) => c.primaryQuery) }, spellings: spellingsOf(pewp), linkData: linkPeriod(J(path.join(pewp, "authority.json"))?.release) });   // no site-causes.json: no cause rows
  fs.writeFileSync(outFile, JSON.stringify(doc, null, 1) + "\n");
  console.log("ACTIONS OK: " + doc.actions.filter((a) => a.required).length + " to do, " + doc.actions.filter((a) => !a.required).length + " the writer may choose" + (signed ? "" : " (the plan is not signed: no new page is named)"));
  return 0;
}

if (isMain(import.meta.url)) process.exit(process.argv.includes("--help") ? (console.log(USAGE), 0) : main(process.argv.slice(2)));
