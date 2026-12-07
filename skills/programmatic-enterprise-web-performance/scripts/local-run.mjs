// local: run the four local checks for a target and write <pewp>/local/<date>/{profile,pack,nap,reviews,summary}.json + report.md.
// Re-runnable, no model. Inputs under <pewp>/ (all optional; each missing one makes its part BLOCKED with the unblock step):
//   business.json                      canonical name / address / phone
//   captures/local/profile.json        the owner's Business Profile API export or a dated manual capture
//   captures/local/competitors/*.json  competitor listings read by hand
//   captures/local/pack/*.json         local-pack captures per query, city and device
//   captures/local/citations.json      directory presence from the collector (capture-directories, --directories-only)
// Usage: node local-run.mjs <url|repo> [--site <snapshot dir or built folder>] [--today YYYY-MM-DD] [--cwd DIR]
import fs from "node:fs";
import { isMain } from "./lib-main.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { locate, markStage } from "./state.mjs";
import { readJson, writeJson, ymd } from "./local-lib.mjs";
import { importProfile, auditProfile, loadCompetitors } from "./local-profile.mjs";
import { importPackCaptures } from "./local-pack.mjs";
import { runNap } from "./local-nap.mjs";
import { reviewGap } from "./local-reviews.mjs";
import { relatedOf, leftOutLine } from "./lib-related.mjs";
import { latestComplete } from "./live-target.mjs";
import { runGridImport } from "./local-grid.mjs";
import { isDay } from "./measure-sources.mjs";
import { halvesOf, recordHalves } from "./lib-halves.mjs";

export function notReadLine(b) { return "- NOT READ, " + b.id + ": " + String(b.reason).replace(/[.\s]+$/, "") + "." + (b.unblock ? " To fix: " + b.unblock : ""); }
export function partialLine(parts, dir) { const bad = Object.entries(parts).filter(([, v]) => v !== "ok" && v !== "not applicable").map(([k]) => k); return bad.length ? `PARTIAL: ${bad.join(", ")} not measured (BLOCKED); see ${path.join(dir, "report.md")}` : ""; }
export function runLocal(target, { cwd = process.cwd(), site = null, today = null, log = console.log } = {}) {
  const loc = locate(target, { cwd }); const now = today ? new Date(`${today}T12:00:00Z`) : new Date(); const date = ymd(now);
  const dir = path.join(loc.pewp, "local", date); fs.mkdirSync(dir, { recursive: true });
  const cap = path.join(loc.pewp, "captures", "local"); const business = readJson(path.join(loc.pewp, "business.json"));
  const out = { date, parts: {} };
  // the business position decides two halves: the own listing (part listing: the Business Profile and what hangs on it) and the directories (part directories: name/address/phone)
  const hv = halvesOf(loc.pewp, ["listing", "directories", "site-checks", "maps"]); recordHalves(loc.pewp, hv);
  const naOf = (x, source) => (x.line.startsWith("BLOCKED: ") ? { status: "blocked", blocked: { source, reason: x.line.slice(9), unblock: "The manager gives that fact in position.json." } } : { status: "na", line: x.line });
  // profile
  const pf = path.join(cap, "profile.json");
  if (hv.halves.listing.line) out.profile = naOf(hv.halves.listing, "business-profile");
  else if (fs.existsSync(pf)) {
    const p = importProfile(readJson(pf), { file: pf });
    if (p.ok) { const au = auditProfile(p, loadCompetitors(path.join(cap, "competitors")), { now }); out.profile = { status: "ok", profile: p, ...au }; } else out.profile = { status: "blocked", blocked: p.blocked };
  } else out.profile = { status: "blocked", blocked: { source: "business-profile", reason: `no profile file at ${pf}`, unblock: "Give the owner's Business Profile API export (needs the owner's OAuth and Google's API approval) or a dated manual capture of the public listing." } };
  // pack
  const pk = path.join(cap, "pack");
  if (hv.halves.maps.line) out.pack = naOf(hv.halves.maps, "local-pack captures");
  else if (fs.existsSync(pk) && fs.readdirSync(pk).some((f) => f.endsWith(".json"))) { const r = importPackCaptures(pk, { name: business?.name, domain: business?.domain, phone: business?.phone }); out.pack = { status: "ok", ...r }; }
  else out.pack = { status: "blocked", blocked: { source: "local-pack captures", reason: `no captures in ${pk}`, unblock: "The owner searches '<service> <city>' on a phone in each city (or a confirmed-location browser), one page at a time, at least 45 s apart, and saves each result as JSON (see local-pack.mjs header)." } };
  // nap
  const citationsFile = path.join(cap, "citations.json");
  let siteDir = site; if (!siteDir && loc.kind === "url") { const l = latestComplete(loc.snapshots); siteDir = l?.dir || null; }
  // a part turns off only what it names: directories off keeps the site check, site-checks off (site-none) keeps the directories half
  const dl = hv.halves.directories.line, sl = hv.halves["site-checks"].line, dirNa = dl && !dl.startsWith("BLOCKED: ");
  out.nap = dl && (sl || !dirNa) ? naOf(hv.halves.directories, "directories") : runNap({ business, siteDir: sl ? null : siteDir, citations: dirNa ? null : readJson(citationsFile), sources: readJson(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "rules", "citation-sources.json")), now });
  if (out.nap.status === "ok") {
    if (dirNa) out.nap.parts.citations = { status: "na", line: dl }; if (sl) out.nap.parts.site = { status: "na", line: sl };
    // ok only when a half ran and read its input: a half switched off leaves the other one blocked = nothing was read
    if ((dirNa || sl) && out.nap.parts.site.status !== "ok" && out.nap.parts.citations.status !== "ok") out.nap = { status: "blocked", blocked: (out.nap.parts.site.blocked || out.nap.parts.citations.blocked), parts: out.nap.parts };
  }
  // reviews
  const relRows = relatedOf(loc.pewp).rows; // a teammate or the brokerage is no business to compare reviews with (lib-related.mjs)
  out.reviews = out.profile.status === "na" ? { status: "na", line: out.profile.line } : out.pack.status === "na" ? { status: "na", line: out.pack.line } : out.profile.status === "ok" && out.pack.status === "ok" ? reviewGap(out.profile.profile, out.pack.rows, relRows.map((r) => r.name).filter(Boolean)) : { status: "blocked", blocked: { source: out.profile.status !== "ok" ? "business-profile" : "local-pack captures", reason: "needs both our profile and local-pack captures", unblock: (out.profile.status !== "ok" ? out.profile.blocked : out.pack.blocked)?.unblock } };
  for (const k of ["profile", "pack", "nap", "reviews"]) { writeJson(path.join(dir, `${k}.json`), out[k]); out.parts[k] = out[k].status === "ok" ? "ok" : out[k].status === "na" ? "not applicable" : "BLOCKED"; }
  // the local grid: captures per grid point (local-grid.mjs plan writes the requests, a person captures them, this imports them)
  if (hv.halves.maps.line) { out.grid = naOf(hv.halves.maps, "local-grid"); out.parts.grid = out.grid.status === "na" ? "not applicable" : "BLOCKED"; } else { const gr = runGridImport(target, { cwd, today, log: () => {} });
  out.grid = gr.status === "ok" ? gr : { status: "blocked", blocked: gr.blocked }; out.parts.grid = gr.status === "ok" ? "ok" : "BLOCKED"; }
  const nr = out.profile.status === "ok" ? out.profile.blocked : []; const L = [`# Local search, ${date}`, "", `**${out.parts.profile === "ok" ? `${out.profile.findings.length} profile findings${nr.length ? `, ${nr.length} profile checks not read` : ""}` : out.parts.profile === "not applicable" ? "Business Profile not applicable" : "Business Profile not measured"}; ${out.parts.pack === "ok" ? `in the map pack for ${out.pack.summary.inPack} of ${out.pack.summary.localized} confirmed city/device searches` : out.parts.pack === "not applicable" ? "map pack not applicable" : "map pack not measured"}; ${out.parts.nap === "ok" && out.nap.parts.citations.status === "na" ? `${out.nap.site ? `${out.nap.site.issues.length} site name/address/phone issues` : "site name/address/phone not checked"}, directories not applicable` : out.parts.nap === "ok" ? `${out.nap.mismatches.length} listing mismatches, ${out.nap.missingDirectories.length} directories without a listing` : out.parts.nap === "not applicable" ? "directories not applicable" : "name/address/phone not checked"}.**`, ""];
  for (const k of ["profile", "pack", "nap", "reviews", "grid"]) if (out[k].status === "na") L.push(`- ${k === "nap" ? "directories" : k}: ${out[k].line}`);
  if (out.nap.parts) for (const [k, label] of [["site", "site name/address/phone"], ["citations", "directories"]]) if (out.nap.parts[k].status === "na") L.push(`- ${label}: ${out.nap.parts[k].line}`);
  for (const f of hv.findings) L.push(`- Finding: ${f}`);
  for (const k of ["profile", "pack", "nap", "reviews"]) if (out[k].status === "blocked") L.push(`- NOT MEASURED, ${k}: ${out[k].blocked.reason}. To fix: ${out[k].blocked.unblock}`);
  if (out.profile.status === "ok") for (const f of out.profile.findings) L.push(`- ${f.id} ${f.title}: ${f.detail} Fix: ${f.fix}`);
  for (const b of nr) L.push(notReadLine(b));
  if (out.nap.status === "ok") { for (const m of out.nap.mismatches) L.push(`- Listing differs: ${m.detail}`); if (out.nap.consistency) L.push(`- Listings consistent with the business record: ${out.nap.consistency.text}`); for (const x of out.nap.notCheckedDirectories || []) L.push(`- NOT CHECKED, ${x.directory} (${x.status}): ${x.reason}`); for (const i of (out.nap.site?.issues || []).filter((x) => !x.lowConfidence).slice(0, 20)) L.push(`- Site ${i.page}: ${i.field} is "${i.found}", the business record says "${i.expected}" (${i.where})`); }
  if (out.reviews.status === "ok") for (const r of out.reviews.rows) L.push(`- ${r.city} (${r.device}): ${r.ourReviews.value} reviews against ${r.packThirdPlaceReviews.value ?? "?"} for 3rd place in the pack.`);
  for (const r of relRows.filter((x) => x.name)) L.push(`- Left out of the review comparison: ${leftOutLine(r)}`);
  if (out.grid.status === "blocked") L.push(`- NOT MEASURED, grid: ${out.grid.blocked.reason}. To fix: ${out.grid.blocked.unblock}`);
  else if (out.grid.status === "ok") for (const s of out.grid.solv) L.push(`- Grid, "${s.query}" around ${s.city}: in the 3-pack at ${s.pointsIn3Pack} of ${s.localizedPoints} points${s.solv3.value != null ? ` (${Math.round(s.solv3.value * 100)}%)` : ""}. Heat map: ${path.join(out.grid.dir, "grid.html")}`);
  fs.writeFileSync(path.join(dir, "report.md"), L.join("\n") + "\n");
  writeJson(path.join(dir, "summary.json"), { date, parts: out.parts, ...(hv.findings.length ? { findings: hv.findings } : {}) });
  markStage(loc, "local", { "local dir": dir }, { date });
  log(`local ${date}: ${Object.entries(out.parts).map(([k, v]) => `${k}=${v}`).join(" ")}; wrote ${dir}`);
  return { dir, ...out };
}
if (isMain(import.meta.url)) {
  const a = process.argv.slice(2); const opt = (k, d = null) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  if (!a[0] || a[0].startsWith("--")) { console.error("usage: node local-run.mjs <url|repo> [--site <dir>] [--today YYYY-MM-DD] [--cwd DIR]"); process.exit(2); }
  if (opt("--today") && !isDay(opt("--today"))) { console.error(`--today must be a real day as YYYY-MM-DD (got ${opt("--today")})`); process.exit(2); }
  const res = runLocal(a[0], { cwd: opt("--cwd", process.cwd()), site: opt("--site"), today: opt("--today") });
  const pl = partialLine(res.parts, res.dir); if (pl) console.log(pl);
}
