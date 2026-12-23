// Usage: node test-client-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of client-profile.mjs (AB-4): the pool of everything the stations gathered into {pewp}/profile.json, and the internal sheet of what was not gathered
// ({pewp}/internal/not-gathered.json and .md, never shown to a client). The real script runs as a child process on an invented run folder: a small invented
// manifest of four stations (the last one holds the client-profile step), a run log, a sheet made by the real lib-stations.mjs, rulings and a few research files.
// No network (netguard-import.mjs refuses every non-local request), no browser, no model. Mutants: a patch to a copy of the scripts folder must turn the named case red.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, runner, mkTmp, rmTmp, walk } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
const PIPE = path.join(SKILL, "pipeline.json");
const NOW = "2026-11-22T10:00:00.000Z";
const T0 = Date.parse("2026-11-22T09:00:00.000Z");   // the run log's updatedAt
const norm = (p) => String(p).replace(/\\/g, "/");

const STATIONS = [["alpha", "the first block"], ["beta", "the second block"], ["gamma", "the third block"], ["report", "the report block"]];
const STEPS = [["alpha", "s-a1"], ["alpha", "s-a2"], ["beta", "s-b1"], ["gamma", "s-g1"], ["report", "client-profile"], ["report", "rep-one"]];
const MANIFEST = { stations: STATIONS.map(([id, what]) => ({ id, what })), steps: STEPS.map(([station, id]) => ({
  id, station, what: "what " + id + " does", needsPerson: false,
  outputs: id === "s-g1" ? ["{pewp}/research/", "{runDir}/snapshots/*/_site.json"] : id === "client-profile" ? ["{pewp}/profile.json", "{pewp}/internal/not-gathered.md"] : id === "s-b1" ? ["{pewp}/out/s-b1.json", "{work}/checker/.checks/causes.json", "{work}/checker/.checks/other.json", "{runDir}/leak.json"] : ["{pewp}/out/" + id + ".json"],
})) };

async function scenarios(dir) {
  const results = [], check = checker(results);
  let lib;
  try { lib = await import(pathToFileURL(path.join(dir, "lib-stations.mjs")).href + "?" + Math.random()); }
  catch (e) { check("0: lib-stations.mjs loads", false, e.message); return results; }
  const root = mkTmp("cprofile"), skill = path.join(root, "skill"), home = path.join(root, "home");
  try {
    fs.cpSync(dir, path.join(skill, "scripts"), { recursive: true }); fs.mkdirSync(path.join(skill, "schemas"), { recursive: true }); fs.copyFileSync(path.join(dir, "..", "schemas", "engine-parts.json"), path.join(skill, "schemas", "engine-parts.json"));;   // the script finds its manifest one folder above scripts/
    fs.writeFileSync(path.join(skill, "pipeline.json"), JSON.stringify(MANIFEST, null, 1));
    fs.mkdirSync(home, { recursive: true });
    const exec = runner(path.join(skill, "scripts"), home, path.join(root, "net.log"));
    let n = 0;
    check("0: client-profile.mjs exists next to the other scripts", fs.existsSync(path.join(dir, "client-profile.mjs")), "the script is not there yet");

    // a run folder: spec = { stepId: { state, line, rule, files: [{ name, body }], missing: [name], evidence: [names in the order the log keeps them] } }; a step with no entry was not run
    const mk = (spec, o = {}) => {
      const key = o.key || "https://client.test/", host = key.startsWith("profile:") ? key.slice(8) : "client.test";
      const data = path.join(root, "d" + ++n), pewp = path.join(data, "site-checks", host, ".pewp");
      fs.mkdirSync(pewp, { recursive: true });
      const entries = [];
      for (const [id, s] of Object.entries(spec)) {
        const files = s.files || [];
        for (const f of files) { fs.mkdirSync(path.dirname(path.join(pewp, f.name)), { recursive: true }); fs.writeFileSync(path.join(pewp, f.name), typeof f.body === "string" ? f.body : JSON.stringify(f.body)); }
        const names = s.evidence || [...files.map((f) => f.name), ...(s.missing || [])];
        entries.push({ id, state: s.state || "RUN", line: s.line ?? "ok", exit: s.exit ?? 0, ...(s.rule ? { rule: s.rule } : {}), evidence: names.map((x) => norm(path.join(pewp, x))), evidenceCount: names.length });
      }
      const rows = MANIFEST.steps.map((st) => { const e = entries.find((x) => x.id === st.id);
        return !e ? { id: st.id, state: "NOT RUN", detail: "not run yet" } : { id: st.id, state: e.state, detail: e.state === "RUN" ? e.evidence[0] : "exit " + e.exit + ": " + e.line, ...(e.rule ? { rule: e.rule } : {}) }; });
      let rulings = {};
      for (const [id, why] of Object.entries(o.rulings || {})) rulings = lib.ruleStep(MANIFEST, rows, rulings, { step: id, why, by: "agent", now: NOW });
      const sheet = lib.buildSheet(MANIFEST, rows, rulings, o.sheetStation ? { station: o.sheetStation } : {});
      if (!o.noRun) fs.writeFileSync(path.join(pewp, "seo-run.json"), JSON.stringify({ version: 1, updatedAt: new Date(T0).toISOString(), steps: entries }));
      fs.mkdirSync(path.join(pewp, "stations"), { recursive: true });
      if (!o.noSheet) { const sf = path.join(pewp, "stations", "sheet.json"); fs.writeFileSync(sf, JSON.stringify(sheet)); const t = new Date(T0 + (o.sheetOffsetMs ?? 60000)); fs.utimesSync(sf, t, t); }
      if (Object.keys(rulings).length) fs.writeFileSync(path.join(pewp, "stations", "rulings.json"), JSON.stringify(rulings));
      return { key, data, pewp, rows, sheet, host };
    };
    const go = async (m, extra = [], env = {}) => { const r = await exec("client-profile.mjs", [m.key, "--cwd", m.data, ...extra], { env }); return { ...r, last: r.out.trim().split(/\r?\n/).pop() }; };
    const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return null; } };
    const prof = (m) => readJ(path.join(m.pewp, "profile.json"));
    const intJ = (m) => readJ(path.join(m.pewp, "internal", "not-gathered.json"));
    const intMd = (m) => { try { return fs.readFileSync(path.join(m.pewp, "internal", "not-gathered.md"), "utf8"); } catch { return null; } };
    const stepOf = (p, id) => (p && p.stations ? p.stations.flatMap((s) => s.steps) : []).find((x) => x.id === id) || {};
    const nothing = (m) => !fs.existsSync(path.join(m.pewp, "profile.json")) && !fs.existsSync(path.join(m.pewp, "internal"));
    const RUNS = (extra = {}) => ({ "s-a1": { files: [{ name: "research/a.json", body: { status: "ok", summary: { rows: 3 }, rows: ["SECRET-ROW-VALUE"] } }] }, "s-a2": { files: [{ name: "research/b.json", body: {} }] },
      "s-b1": { files: [{ name: "research/c.json", body: { summary: { hits: 2 } } }] }, "s-g1": { files: [{ name: "research/d.json", body: { status: "done" } }] }, "rep-one": { files: [{ name: "report.json", body: { status: "ok" } }] }, ...extra });
    const BL = "BLOCKED: no key | unblocks: set the key";

    // 1. every step RUN
    { const m = mk(RUNS()), before = walk(m.data).map(norm), r = await go(m), p = prof(m), i = intJ(m), md = intMd(m), a = stepOf(p, "s-a1"), after = walk(m.data).map(norm).filter((f) => !before.includes(f)).sort();
      check("1: every step RUN: exit 0 and the PROFILE line", r.code === 0 && r.last === "PROFILE: 4 gathered, 0 not gathered (0 ruled), 0 not applicable", r.out);
      check("1: the profile holds step, key, host, the three stations that gather, in order, and the counts", p && p.step === "client-profile" && p.key === "https://client.test/" && p.host === "client.test" && !Number.isNaN(Date.parse(p.generatedAt)) && p.stations.map((s) => s.id).join() === "alpha,beta,gamma" && p.stations[0].what === "the first block" && p.stations[0].verdict === "CLOSED"
        && JSON.stringify(p.counts) === JSON.stringify({ steps: 4, gathered: 4, notGathered: 0, ruled: 0, notApplicable: 0 }) && Array.isArray(p.notGathered) && p.notGathered.length === 0, JSON.stringify(p && p.counts));
      check("1: a step is under its station with bucket, files, the file's status and summary, no why and no ruling; the report station (the profile's own, with rep-one) is in no part of it", a.state === "RUN" && a.bucket === "gathered" && a.partial === false && a.why === null && a.ruling === null && a.what === "what s-a1 does" && a.fileCount === 1 && a.files.length === 1 && a.files[0].path === "research/a.json"
        && a.files[0].bytes === fs.statSync(path.join(m.pewp, "research", "a.json")).size && !Number.isNaN(Date.parse(a.files[0].modified)) && a.files[0].status === "ok" && JSON.stringify(a.files[0].summary) === '{"rows":3}' && !stepOf(p, "client-profile").id && !stepOf(p, "rep-one").id && !JSON.stringify(p).includes("rep-one") && !JSON.stringify(p).includes("report"), JSON.stringify(a));
      check("1: no row of a research file is copied into the profile", p && !JSON.stringify(p).includes("SECRET-ROW-VALUE"), "a row was copied");
      check("1: the internal sheet has no row; the run wrote only profile.json and internal/not-gathered.json and .md", i && i.rows.length === 0 && i.key === "https://client.test/" && !Number.isNaN(Date.parse(i.generatedAt)) && md !== null && md.trim().split(/\r?\n/).length === 1
        && after.join() === [m.pewp + "/internal/not-gathered.json", m.pewp + "/internal/not-gathered.md", m.pewp + "/profile.json"].map(norm).sort().join(), after.join(" ")); }

    // 2. a BLOCKED step with a ruling that counts
    { const m = mk(RUNS({ "s-a1": { state: "BLOCKED", exit: 3, line: BL } }), { rulings: { "s-a1": "the key is not ours to get" } }), r = await go(m), p = prof(m), a = stepOf(p, "s-a1"), i = intJ(m), md = intMd(m);
      check("2: BLOCKED and ruled: exit 0, 4 gathered, 1 not gathered (1 ruled)", r.code === 0 && r.last === "PROFILE: 3 gathered, 1 not gathered (1 ruled), 0 not applicable", r.out);
      check("2: the step is not gathered; why is the sheet's own words word for word; the ruling holds why, by and at; no files", a.bucket === "not gathered" && a.state === "BLOCKED" && a.why === "exit 3: " + BL && a.partial === false && JSON.stringify(a.ruling) === JSON.stringify({ why: "the key is not ours to get", by: "agent", at: NOW }) && a.files.length === 0 && a.fileCount === 0, JSON.stringify(a));
      check("2: notGathered and counts name it as ruled", p && p.notGathered.length === 1 && JSON.stringify(p.notGathered[0]) === JSON.stringify({ station: "alpha", step: "s-a1", state: "BLOCKED", why: "exit 3: " + BL, ruled: true }) && p.counts.ruled === 1 && p.counts.notGathered === 1, JSON.stringify(p && p.notGathered));
      check("2: one internal row and one .md line with 'ruled by'", i && i.rows.length === 1 && JSON.stringify(i.rows[0]) === JSON.stringify({ station: "alpha", step: "s-a1", what: "what s-a1 does", state: "BLOCKED", why: "exit 3: " + BL, ruled: true, ruledBy: "agent", ruledAt: NOW })
        && md && md.trim().split(/\r?\n/).length === 2 && md.trim().split(/\r?\n/)[1] === "alpha | s-a1 | BLOCKED | exit 3: " + BL + " | ruled by agent on 2026-11-22", md); }

    // 3. a station other than the profile's own is OPEN: a need (exit 3, NEEDS-INPUT, the runner shows WAITING), never BLOCKED (PROFILE-STATION-NEED, owner words via HEAD 2026-12-08)
    { const m = mk(RUNS({ "s-a1": { state: "BLOCKED", exit: 3, line: BL }, "s-b1": { state: "FAILED", exit: 1, line: "boom" } })), r = await go(m);
      const WANT = "NEEDS-INPUT station alpha: 1 to judge, 0 not run | answer: omnikom seo station https://client.test/, then judge what it lists";
      check("3: a station before the profile's own is OPEN: exit 3, the last line is a NEEDS-INPUT line naming the first open station with its counts and the command to answer", r.code === 3 && r.last === WANT, r.out);
      check("3: an OPEN station prints no BLOCKED line at all", !/BLOCKED/.test(r.out), r.out);
      check("3: neither profile.json nor the internal files exist", nothing(m), "something was written");
      let pl = null, rw = null;
      try { pl = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random()); rw = await import(pathToFileURL(path.join(dir, "lib-run-writer.mjs")).href + "?" + Math.random()); } catch (e) { check("3: lib-pipeline.mjs and lib-run-writer.mjs load", false, e.message); }
      if (pl && rw) {
        const oc = pl.stepOutcome({}, { code: r.code, lastLine: [r.last], output: r.out }), state = pl.outcomeState(oc);
        check("3: the runner (lib-pipeline.mjs stepOutcome) reads the OPEN-station stop as needs-input, state WAITING, its message names the station", oc && oc.outcome === "needs-input" && state === "WAITING" && /station alpha/.test(String(oc.message)), JSON.stringify(oc));
        let row = null;
        try { row = rw.toRows({ id: "client-profile" }, { state, exit: r.code, line: oc.line, waiting: { who: ["the owner's answers"], brief: oc.message } }); } catch (e) { row = { error: e.message }; }
        check("3: the run screen's row (lib-run-writer.mjs toRows) is pending with the need naming the station and the count to judge", row && row.state === "pending" && /station alpha: 1 to judge/.test(String(row.need)), JSON.stringify(row));
        const ob = pl.stepOutcome({}, { code: 3, lastLine: ["BLOCKED: x | unblocks: y"], output: "BLOCKED: x | unblocks: y" });
        check("3: a BLOCKED line still reads as blocked (the control for the case above)", ob.outcome === "blocked" && pl.outcomeState(ob) === "BLOCKED", JSON.stringify(ob));
      } }
    // 3b. only an OPEN station is a need: an OPEN station behind an old sheet is still BLOCKED by the old sheet (a command fixes it, no judgement)
    { const m = mk(RUNS({ "s-a1": { state: "BLOCKED", exit: 3, line: BL } }), { sheetOffsetMs: -60000 }), r = await go(m);
      check("3b: an old sheet with an OPEN station: exit 3, BLOCKED (not a need), nothing written", r.code === 3 && /^BLOCKED: the sheet is older than the run log .* \| unblocks: omnikom seo station /.test(r.last) && !/NEEDS-INPUT/.test(r.out) && nothing(m), r.code + " " + r.out); }

    // 3c. a step the profile does not wait for (not in its own "after") that still runs or has not begun keeps no station open; a step it waits for does (HEAD, 2026-12-23 6:15 AM)
    { const file = path.join(skill, "pipeline.json"), before = fs.readFileSync(file, "utf8");
      fs.writeFileSync(file, JSON.stringify({ ...MANIFEST, steps: MANIFEST.steps.map((s) => (s.id === "client-profile" ? { ...s, after: ["s-a1", "s-a2", "s-b1"] } : s)) }, null, 1));
      { const m = mk(RUNS({ "s-g1": { state: "RUNNING", line: "", evidence: [] } })), r = await go(m), g = stepOf(prof(m), "s-g1");
        check("3c: a step the profile does not wait for still runs: exit 0, the step is not gathered and its why says it still runs", r.code === 0 && g.state === "NOT RUN" && g.bucket === "not gathered" && g.why === "still running when this profile was made", r.out + JSON.stringify(g)); }
      { const spec = RUNS(); delete spec["s-g1"]; const m = mk(spec), r = await go(m), g = stepOf(prof(m), "s-g1");
        check("3c: a step the profile does not wait for has not begun: exit 0, not gathered, not run yet", r.code === 0 && g.state === "NOT RUN" && g.why === "not run yet", r.out + JSON.stringify(g)); }
      { const m = mk(RUNS({ "s-b1": { state: "RUNNING", line: "", evidence: [] } })), r = await go(m);
        check("3c: a step the profile waits for that has not ended keeps its station open: exit 3, nothing written", r.code === 3 && /^NEEDS-INPUT station beta: /.test(r.last) && nothing(m), r.out); }
      { const m = mk(RUNS({ "s-g1": { state: "BLOCKED", exit: 3, line: BL } })), r = await go(m);
        check("3c: a step the profile does not wait for that ended BLOCKED without a ruling is still a need", r.code === 3 && /^NEEDS-INPUT station gamma: 1 to judge/.test(r.last), r.out); }
      fs.writeFileSync(file, before); }

    // 4. the report station (the profile's own) is left out whole, run or not
    { const spec = RUNS(); delete spec["rep-one"]; const m = mk(spec), r = await go(m), p = prof(m), i = intJ(m), md = intMd(m) || "", all = JSON.stringify(p) + JSON.stringify(i) + md;
      check("4: the report station holding a step that was not run does not block and is not counted: exit 0, 4 gathered, 0 not gathered", r.code === 0 && r.last === "PROFILE: 4 gathered, 0 not gathered (0 ruled), 0 not applicable", r.out);
      check("4: the report station's steps are in no part of profile.json and on no line of the internal sheet", p && i && !all.includes("rep-one") && !JSON.stringify(p.stations).includes("client-profile") && !all.includes("NOT RUN") && p.notGathered.length === 0 && i.rows.length === 0 && md.trim().split(/\r?\n/).length === 1, all.slice(0, 300)); }

    // 5. SKIPPED with and without a rule
    { const m = mk(RUNS({ "s-a1": { state: "SKIPPED", exit: 4, rule: "site-none", line: "SKIPPED: client has no site" }, "s-a2": { state: "SKIPPED", exit: 4, line: "SKIPPED: no US egress" } }), { rulings: { "s-a2": "no US machine today" } }), r = await go(m), p = prof(m), a = stepOf(p, "s-a1"), b = stepOf(p, "s-a2"), i = intJ(m);
      check("5: SKIPPED by the manifest's rule: not applicable, why is its line, no internal row; the counts say so", r.code === 0 && r.last === "PROFILE: 2 gathered, 1 not gathered (1 ruled), 1 not applicable" && a.bucket === "not applicable" && a.why === "SKIPPED: client has no site" && a.ruling === null && i && i.rows.length === 1 && i.rows[0].step === "s-a2" && p.counts.notApplicable === 1, r.out + JSON.stringify(a));
      check("5: SKIPPED without a rule, ruled: not gathered, with its ruling", b.bucket === "not gathered" && b.state === "SKIPPED" && b.ruling && b.ruling.why === "no US machine today", JSON.stringify(b)); }

    // 6. PARTIAL
    { const m = mk(RUNS({ "s-b1": { state: "PARTIAL", exit: 0, line: "PARTIAL: read 10 of 25", files: [{ name: "research/p.json", body: { status: "partial" } }] } }), { rulings: { "s-b1": "the rest is not reachable" } }), r = await go(m), p = prof(m), a = stepOf(p, "s-b1");
      check("6: PARTIAL is gathered with partial true, why is the run log's line, its files are listed, no internal row", r.code === 0 && r.last === "PROFILE: 4 gathered, 0 not gathered (0 ruled), 0 not applicable" && a.bucket === "gathered" && a.state === "PARTIAL" && a.partial === true && a.why === "PARTIAL: read 10 of 25" && a.files.length === 1 && a.files[0].status === "partial" && intJ(m).rows.length === 0, r.out + JSON.stringify(a)); }

    // 7. nothing to pool from
    { const bad = [["no run log", mk(RUNS(), { noRun: true }), /^BLOCKED: no run log at .*seo-run\.json \| unblocks: /],
        ["no sheet", mk(RUNS(), { noSheet: true }), /^BLOCKED: no sheet of the stations at .*sheet\.json \| unblocks: omnikom seo station /],
        ["a sheet older than the run log", mk(RUNS(), { sheetOffsetMs: -60000 }), /^BLOCKED: the sheet is older than the run log .* \| unblocks: omnikom seo station /],
        ["a sheet that lacks stations", mk(RUNS(), { sheetStation: "alpha" }), /^BLOCKED: the sheet lacks the stations beta, gamma, report \(it was written with --station\) \| unblocks: omnikom seo station /]];
      for (const [name, m, re] of bad) { const r = await go(m); check("7: " + name + ": exit 3, its own BLOCKED line, nothing written", r.code === 3 && re.test(r.last) && nothing(m), r.code + " " + r.last); check("7: " + name + ": no NEEDS-INPUT line (a fault, not a person's judgement)", !/NEEDS-INPUT/.test(r.out), r.out); }
      { const mBad = mk(RUNS()), mRul = mk(RUNS());
        const sf = path.join(mBad.pewp, "stations", "sheet.json"); fs.writeFileSync(sf, "{}"); const tt = new Date(T0 + 60000); fs.utimesSync(sf, tt, tt);
        fs.writeFileSync(path.join(mRul.pewp, "stations", "rulings.json"), "[]");
        for (const [name, m, re] of [["a sheet that is not a sheet", mBad, /^BLOCKED: .*sheet\.json is not a sheet of the stations \| unblocks: omnikom seo station /], ["a rulings file that is not an object", mRul, /^BLOCKED: .*rulings\.json is not an object of step id to ruling \| unblocks: omnikom seo rule /]]) {
          const r = await go(m); check("7: " + name + ": exit 3, its own BLOCKED line, no NEEDS-INPUT line, nothing written", r.code === 3 && re.test(r.last) && !/NEEDS-INPUT/.test(r.out) && nothing(m), r.code + " " + r.out); } }
      // the guard allows a small skew (SHEET_SKEW_MS = 50): Linux stamps a file with a coarse clock, so a sheet written AFTER the log's updatedAt can carry a time 1 ms before it (CI run 46188534067)
      { const near = await go(mk(RUNS(), { sheetOffsetMs: -1 })), edge = await go(mk(RUNS(), { sheetOffsetMs: -50 })), past = mk(RUNS(), { sheetOffsetMs: -51 }), pr = await go(past);
        check("7: a sheet 1 ms older than the run log is accepted (coarse file clock): exit 0", near.code === 0, near.code + " " + near.last);
        check("7: a sheet exactly 50 ms older is accepted, one 51 ms older is refused with its own BLOCKED line and nothing written", edge.code === 0 && pr.code === 3 && /^BLOCKED: the sheet is older than the run log /.test(pr.last) && nothing(past), edge.code + " " + pr.code + " " + pr.last); }
      const u = await exec("client-profile.mjs", []), repo = await exec("client-profile.mjs", [path.join(root, "somewhere"), "--cwd", root]);
      check("7: no argument, and a path that is no url or profile key: exit 2 (usage)", u.code === 2 && repo.code === 2, u.code + " " + repo.code + " " + repo.out); }

    // 8. the summary limit, the file limit, a missing file
    { const edge = (len) => ({ k: "x".repeat(len - 8) });   // JSON text of {"k":"..."} is len characters
      const files = [];
      for (let k = 7; k >= 1; k--) files.push({ name: "research/f" + k + ".json", body: {} });
      const m = mk(RUNS({ "s-a1": { files: [{ name: "research/big.json", body: { status: "ok", summary: { blob: "x".repeat(5000), a: 1, b: 2 } } }, { name: "research/edge.json", body: { summary: edge(4000) } }, { name: "research/over.json", body: { summary: edge(4001) } }] },
        "s-a2": { files, missing: ["research/gone.json"], evidence: [...files.map((f) => f.name), "research/gone.json"] } })), r = await go(m), p = prof(m), a = stepOf(p, "s-a1"), b = stepOf(p, "s-a2");
      const f = (name) => (a.files || []).find((x) => x.path === "research/" + name) || {};
      check("8: a summary of more than 4000 characters gives summaryKeys and no summary (status kept)", r.code === 0 && f("big.json").summary === undefined && JSON.stringify(f("big.json").summaryKeys) === '["blob","a","b"]' && f("big.json").status === "ok", JSON.stringify(f("big.json")));
      check("8: a summary of exactly 4000 characters is copied, one of 4001 is not", f("edge.json").summary !== undefined && f("edge.json").summaryKeys === undefined && f("over.json").summary === undefined && Array.isArray(f("over.json").summaryKeys), JSON.stringify([f("edge.json").summaryKeys, f("over.json").summary === undefined]));
      check("8: 7 evidence files give 5 listed in name order and fileCount 7; the missing path is not listed", b.fileCount === 7 && b.files.length === 5 && b.files.map((x) => x.path).join() === [1, 2, 3, 4, 5].map((k) => "research/f" + k + ".json").join() && !JSON.stringify(b.files).includes("gone"), JSON.stringify(b.files && b.files.map((x) => x.path))); }

    // 9. a file that is not an object
    { const m = mk(RUNS({ "s-a1": { files: [{ name: "research/notes.txt", body: "plain text" }, { name: "research/list.json", body: [1, 2, 3] }, { name: "research/bad.json", body: "{not json" }, { name: "research/odd.json", body: { status: 5, summary: [1] } }] } })), r = await go(m), a = stepOf(prof(m), "s-a1");
      const ok = a.files && a.files.length === 4 && a.files.every((x) => x.summary === undefined && x.summaryKeys === undefined && x.status === undefined);
      check("9: a text file, a JSON list, a broken JSON file and a status that is no text: all listed, no summary, no status, no crash", r.code === 0 && ok, r.out + JSON.stringify(a.files)); }

    // 10. the .md file and the outputs; a profile key
    { const none = mk(RUNS({ "s-a1": { state: "BLOCKED", exit: 3, line: BL } }), { rulings: { "s-a1": "w" } }), r = await go(none), md = intMd(none), p = prof(none);
      check("10: the .md file's first line is exactly 'INTERNAL: never shown to a client'", r.code === 0 && md !== null && md.split(/\r?\n/)[0] === "INTERNAL: never shown to a client", md);
      check("10: outputs hold the manifest's outputs relative to the run folder, a folder ending with a slash", JSON.stringify(stepOf(p, "s-g1").outputs) === '["research/","../snapshots/*/_site.json"]' && JSON.stringify(stepOf(p, "s-a1").outputs) === '["out/s-a1.json"]', JSON.stringify(stepOf(p, "s-g1").outputs));
      const pr = mk(RUNS(), { key: "profile:acme" }), r2 = await go(pr), p2 = prof(pr);
      check("10: a profile:<slug> key works the same way (key and host in the profile)", r2.code === 0 && p2 && p2.key === "profile:acme" && p2.host === "acme", r2.out); }

    // 13. AB-11: a step skipped because its source was ruled not gathered is NOT GATHERED (counted under ruled), never "not applicable"; only the position rules and the manager's switch are
    { const SKIP_LINE = "SKIPPED: its source s-a1 was ruled not gathered", SITE_LINE = "SKIPPED: the client has no site (run-key.json)";
      const m = mk(RUNS({ "s-a1": { state: "WAITING", exit: 0, line: "needs the owner's browser" }, "s-a2": { state: "SKIPPED", exit: 4, rule: "source-ruled", line: SKIP_LINE }, "s-b1": { state: "SKIPPED", exit: 4, rule: "site-none", line: SITE_LINE } }), { rulings: { "s-a1": "the page cannot be had" } });
      const r = await go(m), p = prof(m), a1 = stepOf(p, "s-a1"), a2 = stepOf(p, "s-a2"), b1 = stepOf(p, "s-b1"), i = intJ(m), md = intMd(m);
      check("13: the rule value the runner writes for a step skipped because its source was ruled is the constant lib-stations.mjs exports (one value, pinned: tools/omnikom-cli/test/seo-run.mjs checks the runner's row says it)", lib.SOURCE_RULED === "source-ruled", String(lib.SOURCE_RULED));
      check("13: a ruled capture, its importer skipped because of it, and a site-none skip in one run: the last line counts 1 gathered, 2 not gathered (2 ruled), 1 not applicable", r.code === 0 && r.last === "PROFILE: 1 gathered, 2 not gathered (2 ruled), 1 not applicable", r.out);
      check("13: the step skipped because its source was ruled is not gathered, why is the runner's line word for word, and it counts as ruled", a2.bucket === "not gathered" && a2.state === "SKIPPED" && a2.why === SKIP_LINE && a2.ruling !== null && a2.ruling.why === SKIP_LINE && p.notGathered.some((x) => x.step === "s-a2" && x.ruled === true && x.why === SKIP_LINE), JSON.stringify(a2));
      check("13: the ruled capture is not gathered with its own ruling, the site-none skip is not applicable with no internal row", a1.bucket === "not gathered" && a1.ruling && a1.ruling.why === "the page cannot be had" && b1.bucket === "not applicable" && b1.why === SITE_LINE && b1.ruling === null, JSON.stringify([a1.bucket, b1.bucket]));
      check("13: the internal sheet lists both not gathered steps (and not the site-none one), in the .json and in the .md", i && i.rows.length === 2 && i.rows.some((x) => x.step === "s-a1" && x.ruled === true) && i.rows.some((x) => x.step === "s-a2" && x.ruled === true && x.why === SKIP_LINE) && !i.rows.some((x) => x.step === "s-b1") && md && md.trim().split(/\r?\n/).length === 3 && md.includes("s-a2") && !md.includes("s-b1"), JSON.stringify(i && i.rows) + md); }
    // 14. BETA-POSITION A5: every rule id of lib-position.mjs (and the manager's switch) skips a step as "not applicable"; the POSITION line, the rules fired and the findings
    // ("has no site", "has no Google business profile") reach the profile; a half of a mixed step that runs on only one half (halves.json) says which half is not applicable
    { const NA = (rule, line) => ({ state: "SKIPPED", exit: 4, rule, line });
      const mA = mk(RUNS({ "s-a1": NA("not-local", "SKIPPED: the business is not local (position.reach is not local)"), "s-a2": NA("profile-none", "SKIPPED: the business has no Google business profile"), "s-b1": NA("manager", "SKIPPED: OFF BY MANAGER: the owner closed it") }));
      const rA = await go(mA), pA = prof(mA);
      check("14: a step skipped by not-local, profile-none or the manager is not applicable (not gathered would list it in the internal sheet): the last line counts 1 gathered, 0 not gathered, 3 not applicable", rA.code === 0 && rA.last === "PROFILE: 1 gathered, 0 not gathered (0 ruled), 3 not applicable", rA.out);
      check("14: each of the three says not applicable, its why is the runner's line, and no internal row is written", ["s-a1", "s-a2", "s-b1"].every((id) => stepOf(pA, id).bucket === "not applicable") && stepOf(pA, "s-a1").why === "SKIPPED: the business is not local (position.reach is not local)" && stepOf(pA, "s-b1").why === "SKIPPED: OFF BY MANAGER: the owner closed it" && intJ(mA).rows.length === 0, JSON.stringify(pA && pA.counts));
      const mU = mk(RUNS({ "s-a1": NA("banana", "SKIPPED: by a rule nobody knows") })), rU = await go(mU);
      check("14: a skip by a rule the engine does not know is not gathered, never not applicable", rU.code === 0 && stepOf(prof(mU), "s-a1").bucket === "not gathered", rU.out);

      // the position: written by position.mjs ({ position, answers }); the run log keeps the first line of the run
      const LINE = "POSITION: given from position.json (rules fired: site-none, profile-none, not-local)";
      const mP = mk(RUNS()); fs.writeFileSync(path.join(mP.pewp, "position.json"), JSON.stringify({ position: { site: "none", reach: "online", places: [] }, answers: [] }));
      const logP = JSON.parse(fs.readFileSync(path.join(mP.pewp, "seo-run.json"), "utf8")); fs.writeFileSync(path.join(mP.pewp, "seo-run.json"), JSON.stringify({ ...logP, position: LINE }));
      const rP = await go(mP), pP = prof(mP);
      check("14: position.json reaches the profile: the run's POSITION line, state given, the rules fired in rule order, no notes", rP.code === 0 && pP && JSON.stringify(pP.position) === JSON.stringify({ line: LINE, state: "given", fired: ["site-none", "profile-none", "not-local"], notes: [] }), rP.out + JSON.stringify(pP && pP.position));
      check("14: the findings the position writes reach the profile (no site, no Google business profile; not local is not a finding)", pP && JSON.stringify(pP.findings) === JSON.stringify(["has no site", "has no Google business profile"]), JSON.stringify(pP && pP.findings));
      // no position at all: stated, never guessed
      const m0 = mk(RUNS()), r0 = await go(m0), p0 = prof(m0);
      check("14: no position.json and no POSITION line: state not given, nothing fired, no finding", r0.code === 0 && p0 && JSON.stringify(p0.position) === JSON.stringify({ line: null, state: "not given", fired: [], notes: [] }) && JSON.stringify(p0.findings) === "[]", r0.out + JSON.stringify(p0 && p0.position));
      // an old run folder (run-key.json said site none): no position.json, but the run log's site-none skip still writes the finding
      const mO = mk(RUNS({ "s-a1": NA("site-none", "SKIPPED: the business has no site (run-key.json)") })), OL = "POSITION: site: none, read from run-key.json (old run folder); profile and reach unknown";
      const logO = JSON.parse(fs.readFileSync(path.join(mO.pewp, "seo-run.json"), "utf8")); fs.writeFileSync(path.join(mO.pewp, "seo-run.json"), JSON.stringify({ ...logO, position: OL }));
      const rO = await go(mO), pO = prof(mO);
      check("14: an old run folder (no position.json, a site-none skip): the line is kept, site-none counts as fired and the no-site finding is written", rO.code === 0 && pO && pO.position && pO.position.line === OL && pO.position.state === "not given" && JSON.stringify(pO.position.fired) === '["site-none"]' && JSON.stringify(pO.findings) === '["has no site"]', rO.out + JSON.stringify(pO && pO.position));
      // a position.json that cannot be read stops the profile (nothing is written)
      const mB = mk(RUNS()); fs.writeFileSync(path.join(mB.pewp, "position.json"), "{ not json");
      const rB = await go(mB);
      check("14: a position.json that is not JSON is BLOCKED (exit 3) naming the file, and nothing is written", rB.code === 3 && /^BLOCKED: .*position\.json/.test(rB.last) && nothing(mB), rB.out);

      // the halves of the mixed steps (halves.json, written by the steps themselves) read as not applicable, not as missing
      const PARTS = path.join(root, "parts14.json");
      fs.writeFileSync(PARTS, JSON.stringify([{ id: "maps", label: "maps", steps: ["s-a2"], offWhen: ["not-local"] }, { id: "listing", label: "listing", steps: ["s-a2"], offWhen: ["profile-none"] }, { id: "ai", label: "ai", steps: ["s-b1"], offWhen: [] }]));
      const BLQ = "BLOCKED: needs position.place: give the Google business profile of a place";
      const mH = mk(RUNS()); fs.mkdirSync(path.join(mH.pewp, "captures", "local"), { recursive: true });
      fs.writeFileSync(path.join(mH.pewp, "captures", "local", "halves.json"), JSON.stringify({ halves: { maps: "not applicable: not-local", listing: BLQ, ai: "not applicable: OFF BY MANAGER: the owner closed it" }, findings: ["has no Google business profile"] }));
      const rH = await go(mH, [], { PEWP_ENGINE_PARTS: PARTS }), pH = prof(mH), hA = stepOf(pH, "s-a2"), hB = stepOf(pH, "s-b1");
      check("14: halves.json reaches the step that holds each half: not applicable (a rule, then the manager) or blocked, in the parts' order, with the line word for word", rH.code === 0 && JSON.stringify(hA.halves) === JSON.stringify([{ part: "maps", bucket: "not applicable", line: "not applicable: not-local" }, { part: "listing", bucket: "blocked", line: BLQ }]) && JSON.stringify(hB.halves) === JSON.stringify([{ part: "ai", bucket: "not applicable", line: "not applicable: OFF BY MANAGER: the owner closed it" }]), rH.out + JSON.stringify(hA.halves) + JSON.stringify(hB.halves));
      check("14: a half that is not applicable is never a not-gathered row and never moves the counts; a step without halves has no halves key; the halves' finding joins the profile's", JSON.stringify(pH.counts) === JSON.stringify({ steps: 4, gathered: 4, notGathered: 0, ruled: 0, notApplicable: 0 }) && intJ(mH).rows.length === 0 && !("halves" in stepOf(pH, "s-g1")) && JSON.stringify(pH.findings) === '["has no Google business profile"]', JSON.stringify(pH && pH.counts) + JSON.stringify(pH && pH.findings));
      const mH2 = mk(RUNS()); fs.mkdirSync(path.join(mH2.pewp, "captures", "local"), { recursive: true }); fs.writeFileSync(path.join(mH2.pewp, "captures", "local", "halves.json"), "[1");
      const rH2 = await go(mH2, [], { PEWP_ENGINE_PARTS: PARTS });
      check("14: a halves.json that cannot be read is BLOCKED (exit 3) naming the file, nothing written", rH2.code === 3 && /^BLOCKED: .*halves\.json/.test(rH2.last) && nothing(mH2), rH2.out);

      // the live path: the halves file is written by the REAL writer of the mixed steps (lib-halves.mjs recordHalves, as capture-collect and local-run call it) from a real position.json, then read by the profile
      const mL = mk(RUNS());
      fs.writeFileSync(path.join(mL.pewp, "position.json"), JSON.stringify({ position: { industry: "invented", type: "x", site: "https://invented.test", reach: "one-state", places: [{ id: "p1", kind: "served", city: "A", state: "IL", address: null, profile: "none" }] }, answers: [] }));
      const lh = await import(pathToFileURL(path.join(scriptsDir, "lib-halves.mjs")).href), oldEnv = process.env.PEWP_ENGINE_PARTS;
      process.env.PEWP_ENGINE_PARTS = PARTS;
      try { lh.recordHalves(mL.pewp, lh.halvesOf(mL.pewp, ["maps", "listing"])); } finally { if (oldEnv === undefined) delete process.env.PEWP_ENGINE_PARTS; else process.env.PEWP_ENGINE_PARTS = oldEnv; }
      const rL = await go(mL, [], { PEWP_ENGINE_PARTS: PARTS }), pL = prof(mL), hL = stepOf(pL, "s-a2");
      check("14: the live path: halves.json as the real writer wrote it reaches the profile (maps not-local, listing profile-none: both not applicable) with the finding", rL.code === 0 && JSON.stringify((hL.halves || []).map((h) => [h.part, h.bucket])) === '[["maps","not applicable"],["listing","not applicable"]]' && (pL.findings || []).includes("has no Google business profile"), rL.out + JSON.stringify(hL.halves) + JSON.stringify(pL.findings));
    }
  } finally { rmTmp(root); }

  // 12. jsonFiles: every .json file under a gathered step's outputs (AB-4b)
  { const root2 = mkTmp("cprofile12"), skill2 = path.join(root2, "skill"), home2 = path.join(root2, "home");
    try {
      fs.cpSync(dir, path.join(skill2, "scripts"), { recursive: true }); fs.mkdirSync(path.join(skill2, "schemas"), { recursive: true }); fs.copyFileSync(path.join(dir, "..", "schemas", "engine-parts.json"), path.join(skill2, "schemas", "engine-parts.json"));;
      fs.writeFileSync(path.join(skill2, "pipeline.json"), JSON.stringify(MANIFEST, null, 1));
      fs.mkdirSync(home2, { recursive: true });
      const exec2 = runner(path.join(skill2, "scripts"), home2, path.join(root2, "net.log"));
      let k = 0;
      // one run folder: the steps other than s-g1 leave their file under out/; s-g1's folder output research/ holds what the caller gives
      const mk2 = (gFiles, over = {}) => {
        const data = path.join(root2, "d" + ++k), pewp = path.join(data, "site-checks", "client.test", ".pewp"), put = (name, body) => { fs.mkdirSync(path.dirname(path.join(pewp, name)), { recursive: true }); fs.writeFileSync(path.join(pewp, name), body); };
        const ids = ["s-a1", "s-a2", "s-b1", "s-g1", "rep-one"], entries = [];
        for (const id of ids) { const state = (over[id] && over[id].state) || "RUN", names = id === "s-g1" ? gFiles.map((f) => f[0]) : ["out/" + id + ".json"];
          if (id === "s-g1") for (const [nm, body] of gFiles) put(nm, body); else put(names[0], "{}");
          entries.push({ id, state, line: state === "RUN" ? "ok" : "exit 3: BLOCKED: x | unblocks: y", exit: state === "RUN" ? 0 : 3, evidence: names.map((x) => norm(path.join(pewp, x))), evidenceCount: names.length }); }
        const rows = MANIFEST.steps.map((s) => { const e = entries.find((x) => x.id === s.id); return e ? { id: s.id, state: e.state, detail: e.state === "RUN" ? e.evidence[0] : e.line } : { id: s.id, state: "NOT RUN", detail: "not run yet" }; });
        let rulings = {};
        for (const id of Object.keys(over)) rulings = lib.ruleStep(MANIFEST, rows, rulings, { step: id, why: "w", by: "agent", now: NOW });
        fs.mkdirSync(path.join(pewp, "stations"), { recursive: true });
        fs.writeFileSync(path.join(pewp, "seo-run.json"), JSON.stringify({ version: 1, updatedAt: new Date(T0).toISOString(), steps: entries }));
        const sf = path.join(pewp, "stations", "sheet.json"); fs.writeFileSync(sf, JSON.stringify(lib.buildSheet(MANIFEST, rows, rulings, {}))); const tt = new Date(T0 + 60000); fs.utimesSync(sf, tt, tt);
        if (Object.keys(rulings).length) fs.writeFileSync(path.join(pewp, "stations", "rulings.json"), JSON.stringify(rulings));
        return { data, pewp };
      };
      const run2 = async (m) => { const r = await exec2("client-profile.mjs", ["https://client.test/", "--cwd", m.data]); let p = null; try { p = JSON.parse(fs.readFileSync(path.join(m.pewp, "profile.json"), "utf8")); } catch { /* red below */ } return { r, p, step: (id) => (p && p.stations ? p.stations.flatMap((s) => s.steps) : []).find((x) => x.id === id) || {} }; };
      // (b) a folder output with 8 .json files (one deep, names out of order) and 2 other files
      const eight = ["research/z8.json", "research/b2.json", "research/deep/sub/h7.json", "research/a1.json", "research/c3.JSON", "research/d4.json", "research/e5.json", "research/f6.json"];
      const m1 = mk2([...eight.map((n) => [n, "{}"]), ["research/notes.txt", "x"], ["research/pic.png", "x"]]), x1 = await run2(m1), g = x1.step("s-g1");
      const want = [...eight].filter((n) => /\.json$/i.test(n)).sort();
      check("12: a gathered step with 8 .json files and 2 others under a folder output: jsonFiles has the .json files, sorted, relative, forward slashes; files still holds 5; no cut mark", x1.r.code === 0 && JSON.stringify(g.jsonFiles) === JSON.stringify(want) && g.jsonFiles.length === 8 && g.files.length === 5 && g.fileCount === 10 && g.jsonFilesCut === undefined && !g.jsonFiles.some((f) => f.includes("\\") || f.startsWith("/") || f.includes(":")), x1.r.out + JSON.stringify(g.jsonFiles));
      check("12: a gathered step whose output is one file lists that file", JSON.stringify(x1.step("s-a2").jsonFiles) === '["out/s-a2.json"]', JSON.stringify(x1.step("s-a2").jsonFiles));
      // (c) a step that is not gathered has no jsonFiles key, although its output file exists
      const m2 = mk2([["research/d.json", "{}"]], { "s-a1": { state: "BLOCKED" } }), x2 = await run2(m2), a = x2.step("s-a1");
      check("12: a step that is not gathered has no jsonFiles key (and no jsonFilesCut)", x2.r.code === 0 && a.bucket === "not gathered" && !("jsonFiles" in a) && !("jsonFilesCut" in a), x2.r.out + JSON.stringify(a));
      // (d) 301 files
      const many = Array.from({ length: 301 }, (_, i) => "research/g" + String(i).padStart(3, "0") + ".json");
      const m3 = mk2(many.map((n) => [n, "{}"])), x3 = await run2(m3), g3 = x3.step("s-g1");
      check("12: 301 .json files: the first 300 in order and jsonFilesCut true", x3.r.code === 0 && Array.isArray(g3.jsonFiles) && g3.jsonFiles.length === 300 && g3.jsonFiles[0] === many[0] && g3.jsonFiles[299] === many[299] && g3.jsonFilesCut === true, x3.r.out + String(g3.jsonFiles && g3.jsonFiles.length));
      // (e) JUDGE-FEED: the causes file and the snapshot facts at their known place one level above .pewp are listed; any other file above it is still left out
      const m4 = mk2([["research/a.json", "{}"]]), above = path.join(m4.pewp, ".."), put4 = (rel, body) => { fs.mkdirSync(path.dirname(path.join(above, rel)), { recursive: true }); fs.writeFileSync(path.join(above, rel), body); };
      put4("work/checker/.checks/causes.json", "{}"); put4("work/checker/.checks/other.json", "{}"); put4("leak.json", "{}"); put4("snapshots/home/_site.json", "{}");
      fs.writeFileSync(path.join(m4.pewp, "out", "s-b1.json"), "{}");
      const x4 = await run2(m4), b4 = x4.step("s-b1").jsonFiles || [], g4 = x4.step("s-g1").jsonFiles || [];
      check("15: the causes file and the snapshot facts one level above .pewp are listed as json files of their steps; another file above .pewp (leak.json, checker/.checks/other.json) is still left out", x4.r.code === 0 && JSON.stringify(b4) === '["../work/checker/.checks/causes.json","out/s-b1.json"]' && g4.includes("../snapshots/home/_site.json") && !g4.some((f) => f.startsWith("../") && f !== "../snapshots/home/_site.json"), x4.r.out + JSON.stringify([b4, g4]));
    } finally { rmTmp(root2); } }

  // 16. JUDGE-FEED: the allow-list of the two places above .pewp is one text in client-profile.mjs and in analysis-check.mjs (kept twice on purpose: icm); the two must not drift
  { const lineOf = (f) => { try { return (fs.readFileSync(path.join(dir, f), "utf8").split("\n").find((l) => l.startsWith("const KNOWN_ABOVE = ")) || "").replace(/\/\/.*$/, "").trim(); } catch { return ""; } };
    const a16 = lineOf("client-profile.mjs"), b16 = lineOf("analysis-check.mjs");
    check("16: the KNOWN_ABOVE allow-list is the same text in client-profile.mjs and analysis-check.mjs", a16.startsWith("const KNOWN_ABOVE = /^") && a16 === b16, JSON.stringify([a16.slice(0, 80), b16.slice(0, 80)])); }

  // 11. the real pipeline.json
  { let m = null; try { m = JSON.parse(fs.readFileSync(PIPE, "utf8")); } catch (e) { /* red below */ }
    const L = await import(pathToFileURL(path.join(dir, "lib-pipeline.mjs")).href + "?" + Math.random());
    const v = m ? L.validateManifest(m, { skillDir: SKILL }) : { ok: false, problems: [{ detail: "no manifest" }] };
    const i = m ? m.steps.findIndex((s) => s.id === "client-profile") : -1;
    check("11: the real pipeline.json is valid (validateManifest)", v.ok === true, v.problems.map(L.describe).join("; "));
    check("11: the real pipeline.json holds client-profile in station report, then analysis-judge, directly before report-live", i > 0 && m.steps[i].station === "report" && m.steps[i + 1] && m.steps[i + 1].id === "analysis-judge" && m.steps[i + 2] && m.steps[i + 2].id === "report-live", String(i)); }
  return results;
}

const CP = "client-profile.mjs";
const MUTANTS = [
  { name: "an OPEN station does not block", patches: [{ file: CP, from: 's.id !== ownStation && s.verdict === "OPEN"', to: 's.id !== ownStation && s.verdict === "NEVER"' }], expect: [/^3: a station before the profile's own is OPEN/] },
  { name: "an OPEN station ends BLOCKED, not as a need", patches: [{ file: CP, from: "if (open) throw needs(", to: "if (open) throw blocked(" }], expect: [/^3: a station before the profile's own is OPEN/, /^3: an OPEN station prints no BLOCKED line/, /^3: the runner/] },
  { name: "an old sheet is a need", patches: [{ file: CP, from: 'throw blocked("the sheet is older than the run log', to: 'throw needs("the sheet is older than the run log' }], expect: [/^7: a sheet older than the run log: no NEEDS-INPUT/, /^3b:/] },
  { name: "no run log is a need", patches: [{ file: CP, from: 'throw blocked(error || "no run log', to: 'throw needs(error || "no run log' }], expect: [/^7: no run log: no NEEDS-INPUT/] },
  { name: "no sheet is a need", patches: [{ file: CP, from: 'throw blocked("no sheet of the stations', to: 'throw needs("no sheet of the stations' }], expect: [/^7: no sheet: no NEEDS-INPUT/] },
  { name: "a sheet that is not a sheet is a need", patches: [{ file: CP, from: 'throw blocked(sheetFile + " is not a sheet', to: 'throw needs(sheetFile + " is not a sheet' }], expect: [/^7: a sheet that is not a sheet:/] },
  { name: "a sheet that lacks stations is a need", patches: [{ file: CP, from: 'throw blocked("the sheet lacks the station"', to: 'throw needs("the sheet lacks the station"' }], expect: [/^7: a sheet that lacks stations: no NEEDS-INPUT/] },
  { name: "bad rulings are a need", patches: [{ file: CP, from: 'throw blocked(rulingsFile + " is not an object', to: 'throw needs(rulingsFile + " is not an object' }], expect: [/^7: a rulings file that is not an object:/] },
  { name: "a rule skip is counted as not gathered", patches: [{ file: CP, from: 'NOT_APPLICABLE_RULES.includes(entry.rule)', to: "false" }], expect: [/^5: SKIPPED by the manifest's rule/, /^14: a step skipped by not-local/] },
  { name: "a step skipped because its source was ruled reads as not applicable", patches: [{ file: CP, from: 'NOT_APPLICABLE_RULES.includes(entry.rule)', to: 'Boolean(entry.rule)' }], expect: [/^13: a ruled capture, its importer skipped/, /^13: the step skipped because its source was ruled/] },
  { name: "the manager's switch is not applicable", patches: [{ file: "lib-stations.mjs", from: '[...RULE_IDS, "manager"]', to: "[...RULE_IDS]" }], expect: [/^14: a step skipped by not-local/] },
  { name: "position.json is not read into the profile", patches: [{ file: CP, from: "const given = pos.position !== null,", to: "const given = false," }], expect: [/^14: position\.json reaches the profile/] },
  { name: "the no-profile finding is dropped", patches: [{ file: CP, from: 'r === "site-none" || r === "profile-none"', to: 'r === "site-none"' }], expect: [/^14: the findings the position writes/] },
  { name: "an old run folder's site-none skip is not counted as fired", patches: [{ file: CP, from: 'e.state === "SKIPPED" && e.rule === r', to: "false" }], expect: [/^14: an old run folder/] },
  { name: "a position.json that cannot be read is not BLOCKED", patches: [{ file: CP, from: "if (e instanceof PositionError) throw blocked(e.message, \"repair that file (omnikom", to: "if (false) throw blocked(e.message, \"repair that file (omnikom" }], expect: [/^14: a position\.json that is not JSON is BLOCKED/] },
  { name: "a halves.json that cannot be read is not BLOCKED", patches: [{ file: CP, from: "const h = readJson(halvesFile);", to: "const h = readJson(halvesFile) ?? { halves: {} };" }], expect: [/^14: a halves\.json that cannot be read is BLOCKED/] },
  { name: "the halves are not joined to the step", patches: [{ file: CP, from: 'typeof halvesDoc.halves[p.id] === "string"', to: "false" }], expect: [/^14: halves\.json reaches the step/] },
  { name: "a half is joined to every step", patches: [{ file: CP, from: "p.steps.includes(id) &&", to: "true &&" }], expect: [/^14: halves\.json reaches the step/] },
  { name: "a half that is not applicable reads as not gathered", patches: [{ file: CP, from: 'line.startsWith("not applicable") ? "not applicable"', to: 'line.startsWith("not applicable") ? "not gathered"' }], expect: [/^14: halves\.json reaches the step/] },
  { name: "the findings of halves.json are dropped", patches: [{ file: CP, from: "...halvesDoc.findings])]", to: "])]" }], expect: [/^14: a half that is not applicable is never/] },
  { name: "a stale sheet is accepted", patches: [{ file: CP, from: "sheetMs + SHEET_SKEW_MS < updatedMs", to: "false" }], expect: [/^7: a sheet older than the run log/] },
  { name: "the skew is removed: a sheet 1 ms older is refused", patches: [{ file: CP, from: "sheetMs + SHEET_SKEW_MS < updatedMs", to: "sheetMs < updatedMs" }], expect: [/^7: a sheet 1 ms older than the run log is accepted/] },
  { name: "the skew is wide: a sheet 51 ms older is accepted", patches: [{ file: CP, from: "SHEET_SKEW_MS = 50", to: "SHEET_SKEW_MS = 5000" }], expect: [/^7: a sheet exactly 50 ms older is accepted/] },
  { name: "the summary limit is removed", patches: [{ file: CP, from: "JSON.stringify(sm).length <= MAX_SUMMARY", to: "true" }], expect: [/^8: a summary of more than 4000/] },
  { name: "the ruling's by is dropped", patches: [{ file: CP, from: "{ why: r.why, by: r.by, at: r.at }", to: "{ why: r.why, at: r.at }" }], expect: [/^2: the step is not gathered/] },
  { name: "why is taken from the run log, not the sheet's detail", patches: [{ file: CP, from: ": row ? row.detail : null)", to: ": entry ? entry.line : null)" }], expect: [/^2: the step is not gathered/] },
  { name: "the file limit is removed", patches: [{ file: CP, from: ".slice(0, MAX_FILES)", to: ".slice(0, 99)" }], expect: [/^8: 7 evidence files/] },
  { name: "the report station is listed again", patches: [{ file: CP, from: "all.filter((s) => s.id !== ownStation)", to: "all" }], expect: [/^4: the report station/] },
  { name: "any file above .pewp is listed", patches: [{ file: CP, from: "(!rel.startsWith(\"..\") || isKnownAbove(rel))", to: "true" }], expect: [/^15:/] },
  { name: "the two allow-lists above .pewp differ", patches: [{ file: "analysis-check.mjs", from: "work\\/checker\\/\\.checks\\/causes", to: "work\\/checker\\/\\.checks\\/cause" }], expect: [/^16:/] },
  { name: "the known places above .pewp are not listed", patches: [{ file: CP, from: "|| isKnownAbove(rel))", to: ")" }], expect: [/^15:/] },
  { name: "jsonFiles is cut to 5", patches: [{ file: CP, from: "MAX_JSON = 300", to: "MAX_JSON = 5" }], expect: [/^12: a gathered step with 8/, /^12: 301/] },
  { name: "a folder output is not walked", patches: [{ file: CP, from: "st.isDirectory()", to: "false" }], expect: [/^12: a gathered step with 8/] },
  { name: "a not gathered step gets jsonFiles", patches: [{ file: CP, from: "...(gathered ? jsonOf(def) : {})", to: "...jsonOf(def)" }], expect: [/^12: a step that is not gathered/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-client-profile.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "CLIENT PROFILE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
