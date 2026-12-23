// Usage: node live-target.mjs <url> [--fresh] [--max-age-days 7] [--cwd DIR] [--browser-pages N] [-- <snapshot-site options>]
// A WALLED snapshot (the site answered 403/429/503 or a wall page, new shape _site.json.walled, old shape a home page with such a status) is never complete: it is skipped here, so no reader gets it and no reuse happens.
// Returns the snapshot folder to check for a live URL: the newest COMPLETE snapshot under
// <cwd>/site-checks/<host>/snapshots/<date>/ if it is younger than --max-age-days (default 7: client sites rate-limit,
// so a re-run reuses instead of re-crawling), else takes a new one with snapshot-site.mjs (options after --).
// --fresh always takes a new one. Prints one line: REUSE <dir> | NEW <dir> | FAILED <dir> <why>. Exit 0 / 0 / 1; 2 = usage, or REFUSED: <pewp>/position.json says the business has no site (nothing is fetched).
// Every successful run (a reuse too) writes <cwd>/site-checks/<host>/snapshots/latest.json = { dir, finishedAt, reused, at }: the snapshot this run handed on.
// A reuse writes nothing else, and pipeline.json's evidence for the snapshot step has to be a file written by THIS run.
import fs from "node:fs";
import { isMain } from "./lib-main.mjs";
import { numArg } from "./lib-polite.mjs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { locate } from "./state.mjs";
import { snapshotWalled, wallLine } from "./lib-main.mjs";
import { readPositionFiles, rulesOf, RULE_TEXT, PositionError } from "./lib-position.mjs";

// the date, then the number after it as a number: "-10" is newer than "-2" (a plain text sort puts "-2" last)
const newestFirst = (p, q) => { const [dp, np = "1"] = [p.slice(0, 10), p.slice(11)], [dq, nq = "1"] = [q.slice(0, 10), q.slice(11)]; return dp < dq ? 1 : dp > dq ? -1 : Number(nq || 1) - Number(np || 1); };
export function latestComplete(snapshotsDir) {
  if (!fs.existsSync(snapshotsDir)) return null;
  for (const d of fs.readdirSync(snapshotsDir).filter((x) => /^\d{4}-\d{2}-\d{2}(-\d+)?$/.test(x)).sort(newestFirst)) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(snapshotsDir, d, "_site.json"), "utf8"));
      if (!s.stoppedEarly && s.finishedAt && s.pages?.length && !s.walled && !snapshotWalled(path.join(snapshotsDir, d))) return { dir: path.join(snapshotsDir, d), finishedAt: s.finishedAt, site: s };
    } catch {}
  }
  return null;
}

if (isMain(import.meta.url)) {
  const all = process.argv.slice(2);
  const dd = all.indexOf("--");
  const a = dd >= 0 ? all.slice(0, dd) : all;
  const pass = dd >= 0 ? all.slice(dd + 1) : [];
  const opt = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  // --browser-pages before "--" goes to snapshot-site too (how many pages the browser measures)
  if (a.includes("--browser-pages") && !pass.includes("--browser-pages")) pass.push("--browser-pages", String(opt("--browser-pages")));
  const url = a[0];
  if (!url || !/^https?:\/\//i.test(url)) { console.error("usage: node live-target.mjs <url> [--fresh] [--max-age-days 7] [--cwd DIR] [-- <snapshot-site options>]"); process.exit(2); }
  let loc; try { loc = locate(url, { cwd: opt("--cwd") }); } catch (e) { if (e?.name === "HomeError") { console.error("BLOCKED: " + e.message); process.exit(3); } throw e; }
  // the one script that fetches the site (also a child of run-lanes.mjs, which does not ask plan()): a business with no site is refused here, before any request
  try { const f = readPositionFiles(loc.pewp); if (f.position && rulesOf(f.position).fired.includes("site-none")) { console.error(`REFUSED: ${RULE_TEXT["site-none"]}: this script fetches the site, so nothing was taken (${f.files.position})`); process.exit(2); } }
  catch (e) { if (!(e instanceof PositionError)) throw e; console.error(`REFUSED: ${e.message}`); process.exit(2); }
  // "--max-age-days abc" was NaN: no snapshot was ever young enough, so every run re-crawled the live site. A usage error now.
  let maxAge;
  try { maxAge = numArg("--max-age-days", opt("--max-age-days"), { present: a.includes("--max-age-days"), def: 7, min: 0 }) * 86400000; }
  catch (e) { console.error(`usage: node live-target.mjs <url> [--fresh] [--max-age-days 7] [--cwd DIR] [-- <snapshot-site options>]: ${e.message}`); process.exit(2); }
  const last = latestComplete(loc.snapshots);
  const pointer = (dir, finishedAt, reused) => { fs.mkdirSync(loc.snapshots, { recursive: true }); fs.writeFileSync(path.join(loc.snapshots, "latest.json"), JSON.stringify({ dir, finishedAt, reused, at: new Date().toISOString() }, null, 1) + "\n"); };
  // a snapshot the monthly run took (no browser, so no lab speed) is reused only by a run that opens no browser either
  const noLab = last?.site.neverBrowser === true && !pass.includes("--never-browser") && !pass.includes("--no-browser");
  if (last && !noLab && !a.includes("--fresh") && Date.now() - Date.parse(last.finishedAt) < maxAge) { pointer(last.dir, last.finishedAt, true); console.log(`REUSE ${last.dir} (finished ${last.finishedAt})`); process.exit(0); }
  let name = new Date().toISOString().slice(0, 10);
  for (let n = 2; fs.existsSync(path.join(loc.snapshots, name)); n++) name = `${new Date().toISOString().slice(0, 10)}-${n}`;
  const dir = path.join(loc.snapshots, name);
  // the client's country (position.json country, else business.json market.country): a US client is read by the US exits and the real Edge when the plain request is walled
  let country = ""; try { country = String(readPositionFiles(loc.pewp).position?.country || ""); } catch {} if (!country) { try { country = String(JSON.parse(fs.readFileSync(path.join(loc.pewp, "business.json"), "utf8"))?.market?.country || ""); } catch {} } country = country.toUpperCase();
  const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), "snapshot-site.mjs"), loc.target, dir, ...(country && !pass.includes("--country") ? ["--country", country] : []), ...pass], { stdio: ["ignore", "inherit", "inherit"], timeout: 4 * 3600_000 });
  if (r.error?.code === "ETIMEDOUT") { console.log(`FAILED ${dir}: the snapshot ran over 4 h and was stopped`); process.exit(1); }
  if (r.error) { console.log(`FAILED ${dir}: snapshot-site.mjs could not run (${r.error.code || r.error.message})`); process.exit(1); }
  if (r.status === 0) { let fin = null; try { fin = JSON.parse(fs.readFileSync(path.join(dir, "_site.json"), "utf8")).finishedAt || null; } catch {} pointer(dir, fin, false); console.log(`NEW ${dir}`); }
  else if (r.status === 3 && snapshotWalled(dir)) { const w = JSON.parse(fs.readFileSync(path.join(dir, "_site.json"), "utf8")).walled; console.log(wallLine(w, new URL(loc.target).host, w.exitsTried)); process.exit(3); }   // WALLED: no latest.json, the step is BLOCKED and a resume runs it again
  else { console.log(`FAILED ${dir} exit ${r.status} (see ${path.join(dir, "_site.json")})`); process.exit(1); }
}
