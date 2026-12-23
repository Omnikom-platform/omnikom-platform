// Usage: node client-profile.mjs <url or profile:slug> [--cwd DIR]
// The profile of one client (AB-4, parts AU.S-3 and AU.S-5): everything the stations gathered, pooled into one file, and the internal sheet of what was not gathered.
//   {pewp}/profile.json                  every step of the stations that gather: gathered, not gathered or not applicable, with its files and each file's own summary,
//                                        and for a gathered step every .json file under its outputs (jsonFiles, at most 300, sorted, relative to {pewp}, forward slashes)
//   {pewp}/internal/not-gathered.json    one row per step that was not gathered (INTERNAL: never shown to a client)
//   {pewp}/internal/not-gathered.md      the same, one line per row; its first line says it is internal
// It reads only: pipeline.json (one folder above scripts/), the run log {pewp}/seo-run.json, {pewp}/stations/sheet.json and rulings.json, the business position ({pewp}/position.json and
// switches.json, through lib-position.mjs) and the halves of the mixed steps ({pewp}/captures/local/halves.json, with the parts of schemas/engine-parts.json), and of each gathered step's
// evidence files the size, the date and, for a JSON object, its top-level status (when text) and summary (when an object). Never a row of a capture or a research file.
// No model, no network. It writes nothing outside {pewp}/profile.json and {pewp}/internal/.
// A step's bucket, from its run log entry: RUN and PARTIAL are gathered (PARTIAL says so: partial true); SKIPPED by a position rule (site-none, profile-none, not-local) or by the manager's switch is not applicable (SKIPPED because every source was ruled not gathered, rule "source-ruled", is not gathered and counts as ruled); everything else,
// and a step with no entry (NOT RUN), is not gathered, and its why is the detail of its row in the sheet, never reworded. The station that holds this step (it is the one running) is left out whole: it makes the report, it gathers nothing, so it is not in the stations, the counts or the internal sheet.
// Refuses (BLOCKED, exit 3, nothing written) when: there is no run log; there is no sheet (or it is no sheet); the sheet is older than the run log; the sheet lacks a station (it was written
// with --station); or the rulings file is no object. A station other than the one that holds this step is OPEN: that is a need for a person's judgement, so exit 3 with a last line NEEDS-INPUT station <id>: <n> to judge, <m> not run | answer: <command> (the runner shows WAITING, nothing written). Exit 0: last line PROFILE: <g> gathered, <n> not gathered (<r> ruled), <a> not applicable. Exit 2: usage.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { loadManifest, makeVars, substitute, norm } from "./lib-pipeline.mjs";
import { readRun } from "./lib-run.mjs";
import { runFolderOf } from "./lib-home.mjs";
import { stationsOf, SOURCE_RULED, NOT_APPLICABLE_RULES } from "./lib-stations.mjs";
import { readPositionFiles, rulesOf, loadParts, RULE_IDS, FINDING_TEXT, PositionError } from "./lib-position.mjs";

const KNOWN_ABOVE = /^\.\.\/(snapshots\/[A-Za-z0-9_][A-Za-z0-9._-]*\/_site\.json|work\/checker\/\.checks\/causes\.json)$/, isKnownAbove = (rel) => KNOWN_ABOVE.test(String(rel));   // the only two places above .pewp a profile lists and a slot may use (the same line is in analysis-check.mjs; test-client-profile.mjs case 16 pins both)
const OWN = "client-profile", MAX_SUMMARY = 4000, MAX_FILES = 5, MAX_JSON = 300;
// A sheet written right after the run log can carry a file time a few ms BEFORE the log's updatedAt: Linux stamps files with a coarse clock, the log's time is Date.now() (CI run 46188534067, 1 ms).
// The guard allows this much; the fixture tools/omnikom-cli/test/fixtures/seo/skill/scripts/sheet-fresh.mjs holds the same number (a test pins both).
const SHEET_SKEW_MS = 50;
const USAGE = "usage: node client-profile.mjs <url or profile:slug> [--cwd DIR]";
const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

class Stop extends Error { constructor(message, exit) { super(message); this.exit = exit; } }
const blocked = (what, unblocks) => new Stop("BLOCKED: " + what + " | unblocks: " + unblocks, 3);
// a person's judgement, not a fault: exit 3 with a NEEDS-INPUT line, which the runner reads as WAITING (lib-pipeline.mjs stepOutcome) and the run screen shows as a named need
const needs = (what, answer) => new Stop("NEEDS-INPUT " + what + " | answer: " + answer, 3);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// one evidence file: its size, its date and, for a JSON object, its status (text) and summary (object; copied whole when its text is short, else only its key names)
function describeFile(pewp, abs) {
  const st = fs.statSync(abs), out = { path: path.posix.relative(norm(pewp), norm(abs)), bytes: st.size, modified: st.mtime.toISOString() };
  if (!/\.json$/i.test(abs)) return out;
  const j = readJson(abs);
  if (!isObj(j)) return out;
  if (typeof j.status === "string") out.status = j.status;
  const sm = j.summary;
  if (isObj(sm)) { if (JSON.stringify(sm).length <= MAX_SUMMARY) out.summary = sm; else out.summaryKeys = Object.keys(sm); }
  return out;
}

function pool(argv) {
  const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const key = argv[0];
  if (!key || key.startsWith("--")) throw new Stop(USAGE, 2);
  let cwd, vars;
  try { cwd = path.resolve(opt("--cwd") || runFolderOf(key).data); vars = makeVars({ url: key, client: "", skillDir, data: cwd }); } catch (e) { throw new Stop(e?.name === "HomeError" ? "BLOCKED: " + e.message : e.message + "\n" + USAGE, e?.name === "HomeError" ? 3 : 2); }   // no --cwd: the run's home (lib-home.mjs); two homes = BLOCKED (3)
  const pewp = vars.pewp, ml = loadManifest(path.join(skillDir, "pipeline.json"));
  if (!ml.ok) throw new Stop(ml.problems.map((p) => p.detail).join("; "), 2);
  const manifest = ml.manifest, own = manifest.steps.find((s) => s.id === OWN);
  if (!own) throw new Stop("the manifest has no step " + OWN, 2);
  const ownStation = own.station;

  const logFile = pewp + "/seo-run.json", sheetFile = pewp + "/stations/sheet.json", rulingsFile = pewp + "/stations/rulings.json";
  const { run, error } = readRun(logFile);
  if (!run) throw blocked(error || "no run log at " + logFile, "run the audit first (omnikom seo run " + key + ")");
  if (!fs.existsSync(sheetFile)) throw blocked("no sheet of the stations at " + sheetFile, "omnikom seo station " + key);
  const sheet = readJson(sheetFile);
  if (!sheet || !Array.isArray(sheet.stations)) throw blocked(sheetFile + " is not a sheet of the stations", "omnikom seo station " + key);
  const sheetMs = fs.statSync(sheetFile).mtimeMs, updatedMs = Date.parse(run.updatedAt);
  if (sheetMs + SHEET_SKEW_MS < updatedMs) throw blocked("the sheet is older than the run log (" + new Date(sheetMs).toISOString() + " against " + run.updatedAt + ")", "omnikom seo station " + key);
  const all = stationsOf(manifest), lacking = all.filter((s) => !sheet.stations.some((x) => x.id === s.id));
  if (lacking.length) throw blocked("the sheet lacks the station" + (lacking.length === 1 ? " " : "s ") + lacking.map((s) => s.id).join(", ") + " (it was written with --station)", "omnikom seo station " + key + " without --station");
  // a step this profile does not wait for (not in its own "after": a slow, optional reader) may still be running: it keeps no station open, the profile lists it as not run (HEAD, 2026-12-23 6:10 AM)
  const waited = new Set(own.after || []), stateNow = (id) => (Array.isArray(run.steps) ? run.steps : []).find((x) => x.id === id)?.state;
  const late = (s) => (own.after ? (all.find((x) => x.id === s.id)?.steps || []).filter((id) => !waited.has(id) && [undefined, "RUNNING"].includes(stateNow(id))).length : 0);
  const open = sheet.stations.find((s) => s.id !== ownStation && s.verdict === "OPEN" && !(s.toJudge + s.notRun <= late(s)));   // a step in flight stands in the live sheet as "interrupted", to judge
  if (open) throw needs("station " + open.id + ": " + open.toJudge + " to judge, " + open.notRun + " not run", "omnikom seo station " + key + ", then judge what it lists");   // the only need here: every other stop above and below is a fault, so it stays BLOCKED
  const rulings = fs.existsSync(rulingsFile) ? readJson(rulingsFile) : {};
  if (!isObj(rulings)) throw blocked(rulingsFile + " is not an object of step id to ruling", "omnikom seo rule " + key + " (or repair that file)");

  // the business position (position.json, switches.json) and the halves of the mixed steps (halves.json): a file that cannot be read stops the profile, nothing is guessed
  let pos;
  try { pos = readPositionFiles(pewp); } catch (e) { if (e instanceof PositionError) throw blocked(e.message, "repair that file (omnikom seo position " + key + ")"); throw e; }
  const halvesFile = pewp + "/captures/local/halves.json";
  let halvesDoc = { halves: {}, findings: [] };
  if (fs.existsSync(halvesFile)) {
    const h = readJson(halvesFile);
    if (!isObj(h) || !isObj(h.halves) || (h.findings !== undefined && !Array.isArray(h.findings))) throw blocked(halvesFile + " cannot be read as halves of the mixed steps", "run the step that writes it again (omnikom seo run " + key + ")");
    halvesDoc = { halves: h.halves, findings: h.findings || [] };
  }
  let parts = [];
  if (Object.keys(halvesDoc.halves).length) { try { parts = loadParts(); } catch (e) { if (e instanceof PositionError) throw blocked(e.message, "repair schemas/engine-parts.json"); throw e; } }
  const halvesOfStep = (id) => parts.filter((p) => p.steps.includes(id) && typeof halvesDoc.halves[p.id] === "string").map((p) => { const line = halvesDoc.halves[p.id]; return { part: p.id, bucket: line.startsWith("not applicable") ? "not applicable" : line.startsWith("BLOCKED") ? "blocked" : "not gathered", line }; });

  // every .json file under a step's outputs (a file output: that file; a folder: all below it), relative to pewp with forward slashes, sorted by code unit, at most MAX_JSON
  const jsonOf = (def) => {
    const found = new Set(), base = norm(pewp), visit = (abs) => {
      let st; try { st = fs.statSync(abs); } catch { return; }
      if (st.isDirectory()) { for (const name of fs.readdirSync(abs)) visit(abs + "/" + name); return; }
      const rel = path.posix.relative(base, norm(abs));
      if (/\.json$/i.test(abs) && (!rel.startsWith("..") || isKnownAbove(rel))) found.add(rel);   // above .pewp only the two known places (KNOWN_ABOVE)
    };
    // a * path part stands for each folder name there (the snapshots of the run: {runDir}/snapshots/*/_site.json)
    const expand = (p) => { const i = p.indexOf("/*/"); if (i < 0) return [p]; let names = []; try { names = fs.readdirSync(p.slice(0, i)); } catch { /* none */ } return names.flatMap((n) => expand(p.slice(0, i) + "/" + n + p.slice(i + 2))); };
    for (const o of def.outputs || []) for (const p of expand(norm(substitute(o, vars)).replace(/\/+$/, ""))) visit(p);
    const all = [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return all.length > MAX_JSON ? { jsonFiles: all.slice(0, MAX_JSON), jsonFilesCut: true } : { jsonFiles: all };
  };
  const steps = new Map(manifest.steps.map((s) => [s.id, s])), outputsOf = (def) => (def.outputs || []).map((o) => {
    const rel = path.posix.relative(norm(pewp), norm(substitute(o, vars)));
    return o.endsWith("/") && !rel.endsWith("/") ? rel + "/" : rel;
  });
  const gatherers = all.filter((s) => s.id !== ownStation);
  const profileStations = [], notGathered = [], rows = [], counts = { steps: 0, gathered: 0, notGathered: 0, ruled: 0, notApplicable: 0 };
  for (const st of gatherers) {
    const ss = sheet.stations.find((x) => x.id === st.id), outSteps = [];
    for (const id of st.steps) {
      const def = steps.get(id), entry = run.steps.find((e) => e.id === id), row = ss.open.find((o) => o.id === id);
      const inFlight = entry?.state === "RUNNING", state = entry && !inFlight ? entry.state : "NOT RUN";
      const gathered = state === "RUN" || state === "PARTIAL", partial = state === "PARTIAL";
      const notApplicable = Boolean(entry) && entry.state === "SKIPPED" && NOT_APPLICABLE_RULES.includes(entry.rule);   // a position rule or the manager's switch: not applicable, never missing
      const bySource = Boolean(entry) && entry.state === "SKIPPED" && entry.rule === SOURCE_RULED;   // skipped because every source was ruled not gathered (AB-11): not gathered, and ruled
      const bucket = gathered ? "gathered" : notApplicable ? "not applicable" : "not gathered";
      const why = bucket === "not gathered" ? (inFlight ? "still running when this profile was made" : bySource ? entry.line ?? null : row ? row.detail : entry?.line ?? null) : partial ? entry.line ?? null : notApplicable ? entry.line ?? entry.reason ?? null : null;
      let ruling = null;
      if (bySource) ruling = { why: entry.line ?? null, by: "the run: every source of this step was ruled not gathered", at: entry.endedAt ?? null };
      else if (bucket === "not gathered" && row && String(row.ruling).startsWith("not gathered:") && isObj(rulings[id])) { const r = rulings[id]; ruling = { why: r.why, by: r.by, at: r.at }; }
      const found = gathered ? [...new Set(entry.evidence || [])].map((p) => path.resolve(cwd, p)).filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) : [];
      const files = found.map((p) => describeFile(pewp, p)).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      const halves = halvesOfStep(id);
      outSteps.push({ id, what: def.what, state, bucket, partial, why, ruling, outputs: outputsOf(def), files: files.slice(0, MAX_FILES), fileCount: files.length, ...(gathered ? jsonOf(def) : {}), ...(halves.length ? { halves } : {}) });
      counts.steps++;
      if (gathered) counts.gathered++;
      else if (notApplicable) counts.notApplicable++;
      else {
        counts.notGathered++;
        if (ruling) counts.ruled++;
        notGathered.push({ station: st.id, step: id, state, why, ruled: ruling !== null });
        rows.push({ station: st.id, step: id, what: def.what, state, why, ruled: ruling !== null, ruledBy: ruling ? ruling.by : null, ruledAt: ruling ? ruling.at : null });
      }
    }
    profileStations.push({ id: st.id, what: st.what, verdict: ss.verdict, steps: outSteps });
  }
  const generatedAt = new Date().toISOString();
  // the position: from position.json when it was given, else (an old run folder) the rule ids the run log's skips carry; the findings are the two the report states (no site, no Google business profile)
  const given = pos.position !== null, fired = given ? rulesOf(pos.position).fired : RULE_IDS.filter((r) => run.steps.some((e) => e.state === "SKIPPED" && e.rule === r));
  const findings = [...new Set([...fired.filter((r) => r === "site-none" || r === "profile-none").map((r) => FINDING_TEXT[r]), ...halvesDoc.findings])];
  const position = { line: typeof run.position === "string" ? run.position : null, state: given ? "given" : "not given", fired, notes: given ? rulesOf(pos.position).notes : [] };
  const profile = { step: OWN, generatedAt, key, host: vars.host, position, findings, stations: profileStations, notGathered, counts };
  const md = ["INTERNAL: never shown to a client", ...rows.map((r) => [r.station, r.step, r.state, r.why, r.ruled ? "ruled by " + r.ruledBy + " on " + String(r.ruledAt).slice(0, 10) : "not ruled"].join(" | "))].join("\n") + "\n";
  fs.mkdirSync(pewp + "/internal", { recursive: true });
  fs.writeFileSync(pewp + "/internal/not-gathered.json", JSON.stringify({ generatedAt, key, rows }, null, 1) + "\n");
  fs.writeFileSync(pewp + "/internal/not-gathered.md", md);
  fs.writeFileSync(pewp + "/profile.json", JSON.stringify(profile, null, 1) + "\n");
  return "PROFILE: " + counts.gathered + " gathered, " + counts.notGathered + " not gathered (" + counts.ruled + " ruled), " + counts.notApplicable + " not applicable";
}

if (isMain(import.meta.url)) {
  if (process.argv.includes("--help")) { console.log(USAGE); process.exit(0); }
  try { console.log(pool(process.argv.slice(2))); } catch (e) { if (!(e instanceof Stop)) throw e; (e.exit === 2 ? console.error : console.log)(e.message); process.exit(e.exit); }
}
