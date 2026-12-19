// The mixed steps' halves (capture-maps, local): each half that cannot run says so in words, never silence.
// lib-halves.mjs asks applies() of lib-position.mjs for the parts maps, listing and directories; capture-collect.mjs (--maps-only) and
// local-run.mjs use it. No network, no browser: stub collector, invented businesses.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { isMain } from "./lib-main.mjs";
import { checker, main, testTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SKILL = path.resolve(here, "..");
// a mutant copy of scripts/ has no schemas/ beside it. This test is about the position rules and the halves' words, so it reads a copy of the parts list with the
// beta keys of part maps taken off (Maps is not in the beta: its own lines are MB in test-position.mjs; with the key on, the grid half is never ON and these cases would not reach the rules).
const PARTS_NO_MAPS_BETA = path.join(testTmp("pewp-halves-parts-"), "engine-parts.json");
fs.mkdirSync(path.dirname(PARTS_NO_MAPS_BETA), { recursive: true });
fs.writeFileSync(PARTS_NO_MAPS_BETA, JSON.stringify(JSON.parse(fs.readFileSync(path.join(SKILL, "schemas", "engine-parts.json"), "utf8")).map((p) => { if (p.id !== "maps") return p; const { beta, betaWhy, ...rest } = p; return rest; })));
process.env.PEWP_ENGINE_PARTS = PARTS_NO_MAPS_BETA;

const place = (id, city, state, profile, kind = "branch") => ({ id, kind, city, state, address: kind === "branch" ? "1 Test Way" : null, profile });
const POS = {
  full: { site: "https://fake-cafe.test/", reach: "local", places: [place("p1", "Fakeville", "CA", "https://maps.test/p1")] },
  noProfile: { site: "https://fake-cafe.test/", reach: "local", places: [place("p1", "Fakeville", "CA", "none")] },
  notLocal: { site: "https://fake-law.test/", reach: "several-states", places: [place("p1", "Mockton", "NV", "https://maps.test/p2", "served")] },   // a place served only: a branch would make it local (MAPS-PLACE),
  neither: { site: "https://fake-law.test/", reach: "country", places: [] },
  unknown: { site: "https://fake-cafe.test/", reach: "local", places: [place("p1", "Fakeville", "CA", "unknown")] },
};
const sw = (part, mode, reason = "the manager said so") => ({ part, mode, reason, by_staff: "11111111-1111-4111-8111-111111111111", at: "2026-12-04T10:00:00Z" });
const W = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
const R = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return { halves: {}, findings: [], parts: {} }; } };   // a missing file reads as empty, so the assertion fails instead of the run
const J = (v) => JSON.stringify(v);

async function scenarios(dir) {
  const results = [], check = checker(results);
  const H = await import(pathToFileURL(path.join(dir, "lib-halves.mjs")).href + "?t=" + Math.random());
  const eq = (name, got, want) => check(name, J(got) === J(want), "got " + J(got) + " want " + J(want));
  const root = testTmp("pewp-halves-");
  let n = 0;
  const pewp = (position, switches) => { const p = path.join(root, "p" + ++n); fs.mkdirSync(p, { recursive: true }); if (position) W(path.join(p, "position.json"), { position, answers: [] }); if (switches) W(path.join(p, "switches.json"), switches); return p; };
  const lines = (p, ids = ["maps", "listing", "directories"]) => Object.fromEntries(Object.entries(H.halvesOf(p, ids).halves).map(([k, v]) => [k, v.line]));

  // --- the statements, per fixture
  eq("halves: a full position runs every half (no line)", lines(pewp(POS.full)), { maps: null, listing: null, directories: null });
  eq("halves: no position.json runs every half (nothing is guessed)", lines(pewp(null)), { maps: null, listing: null, directories: null });
  eq("halves: no profile writes not applicable: profile-none for the listing only", lines(pewp(POS.noProfile)), { maps: null, listing: "not applicable: profile-none", directories: null });
  eq("halves: not local writes not applicable: not-local for maps and directories, the office listing still runs", lines(pewp(POS.notLocal)), { maps: "not applicable: not-local", listing: null, directories: "not applicable: not-local" });
  eq("halves: not local with no profile writes two statements", lines(pewp(POS.neither)), { maps: "not applicable: not-local", listing: "not applicable: profile-none", directories: "not applicable: not-local" });
  { // a part that is off by beta says its own betaWhy, not the rule id "beta" (a parts list where maps carries a beta key; the real list has none since MAPS-ON)
    const why = "Maps is off for this test line, so the half says this line", was = process.env.PEWP_ENGINE_PARTS, real = path.join(path.dirname(PARTS_NO_MAPS_BETA), "engine-parts-beta.json");
    fs.writeFileSync(real, JSON.stringify(JSON.parse(fs.readFileSync(path.join(SKILL, "schemas", "engine-parts.json"), "utf8")).map((p) => (p.id === "maps" ? { ...p, beta: "off", betaWhy: why } : p))));
    process.env.PEWP_ENGINE_PARTS = real;
    try { eq("halves: a part off by beta says not applicable: and its betaWhy, never the rule id beta", [typeof why === "string" && why.length > 20, lines(pewp(POS.full), ["maps"]).maps], [true, "not applicable: " + why]); }
    finally { process.env.PEWP_ENGINE_PARTS = was; }
  }
  const unk = H.halvesOf(pewp(POS.unknown), ["maps", "listing"]);
  eq("halves: an unknown profile runs the listing and says profile unknown", [unk.halves.listing.line, unk.notes.includes("profile unknown")], [null, true]);
  eq("halves: the finding has no Google business profile is written for profile-none", H.halvesOf(pewp(POS.noProfile), ["listing"]).findings, ["has no Google business profile"]);
  eq("halves: no finding when the profile exists", H.halvesOf(pewp(POS.full), ["listing"]).findings, []);
  eq("halves: no finding when the listing half is not asked", H.halvesOf(pewp(POS.noProfile), ["maps"]).findings, []);

  // --- the manager
  eq("halves: manager OFF on maps writes OFF BY MANAGER with its reason", lines(pewp(POS.full, [sw("maps", "off", "no grid this month")])).maps, "not applicable: OFF BY MANAGER: no grid this month");
  const bl = H.halvesOf(pewp(POS.noProfile, [sw("listing", "on", "owner will send it")]), ["listing"]);
  eq("halves: manager ON over profile-none with no profile is BLOCKED with the question", [bl.halves.listing.on, bl.halves.listing.line], [true, "BLOCKED: needs position.place: give the Google business profile of a place"]);
  eq("halves: manager OFF on listing gives no profile-none finding (the manager's word, not the fact)", H.halvesOf(pewp(POS.noProfile, [sw("listing", "off", "skip it")]), ["listing"]).findings, []);
  eq("halves: manager ON over not-local runs maps with no line", lines(pewp(POS.notLocal, [sw("maps", "on", "serves one city")]), ["maps"]).maps, null);
  const bad = pewp(POS.full); W(path.join(bad, "position.json"), "{not json");
  let err = null; try { H.halvesOf(bad, ["maps"]); } catch (e) { err = e; }
  check("halves: a position.json that is not JSON stops the run (no guess)", err && /position\.json/.test(err.message), err && err.message);
  const badSw = pewp(POS.full, [{ part: "maps", mode: "auto", reason: "x y z" }]);
  err = null; try { H.halvesOf(badSw, ["maps"]); } catch (e) { err = e; }
  check("halves: a switch row with mode auto stops the run", !!err, "no error");

  // --- the record file
  const rec = pewp(POS.neither);
  H.recordHalves(rec, H.halvesOf(rec, ["maps", "listing"]));
  H.recordHalves(rec, H.halvesOf(rec, ["directories"]));
  const recFile = path.join(rec, "captures", "local", "halves.json");
  const got = fs.existsSync(recFile) ? R(recFile) : null;
  eq("record: both steps' statements land in captures/local/halves.json, merged", got && { m: got.halves.maps, l: got.halves.listing, d: got.halves.directories, f: got.findings }, { m: "not applicable: not-local", l: "not applicable: profile-none", d: "not applicable: not-local", f: ["has no Google business profile"] });
  const ok2 = pewp(POS.full); H.recordHalves(ok2, H.halvesOf(rec, ["maps"]));
  H.recordHalves(ok2, H.halvesOf(ok2, ["maps"]));
  check("record: a half that runs now clears its old statement", !(R(path.join(ok2, "captures", "local", "halves.json")).halves.maps), "stale line kept");

  // --- the two scripts: capture-collect needs collector/ beside scripts/
  // a mutant copy of scripts/ has no collector/ beside it: copy the skill's own (no node_modules) so the block runs there too
  if (dir !== here && !fs.existsSync(path.join(dir, "..", "collector"))) fs.cpSync(path.join(SKILL, "collector"), path.join(dir, "..", "collector"), { recursive: true, filter: (s) => !s.split(path.sep).includes("node_modules") });
  if (fs.existsSync(path.join(dir, "..", "collector"))) {
    const home = path.join(root, "collector-stub");
    W(path.join(home, "src", "collect-maps.mjs"), 'import fs from "node:fs"; import path from "node:path"; fs.writeFileSync(path.join(process.argv[2], "ran-maps.txt"), "ran");');
    fs.mkdirSync(path.join(home, "node_modules", "patchright"), { recursive: true });
    const cc = (p) => spawnSync(process.execPath, [path.join(dir, "capture-collect.mjs"), p, "--maps-only"], { encoding: "utf8", timeout: 60000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home } });
    const p1 = pewp(POS.neither), r1 = cc(p1);
    check("capture-collect: not local runs no grid, exit 0, says not applicable twice", r1.status === 0 && !fs.existsSync(path.join(p1, "ran-maps.txt")) && /not applicable: not-local/.test(r1.stdout) && /not applicable: profile-none/.test(r1.stdout), r1.status + " " + r1.stdout + r1.stderr);
    check("capture-collect: the finding is never silent", /has no Google business profile/.test(r1.stdout), r1.stdout);
    eq("capture-collect: the statements are recorded", R(path.join(p1, "captures", "local", "halves.json")).halves, { maps: "not applicable: not-local", listing: "not applicable: profile-none" });
    const p2 = pewp(POS.noProfile), r2 = cc(p2);
    check("capture-collect: local with no profile runs the grid, exit 0, writes the listing statement", r2.status === 0 && fs.existsSync(path.join(p2, "ran-maps.txt")) && /not applicable: profile-none/.test(r2.stdout), r2.status + " " + r2.stdout + r2.stderr);
    const p3 = pewp(POS.full), r3 = cc(p3);
    check("capture-collect: a full position runs the grid and writes no statement", r3.status === 0 && fs.existsSync(path.join(p3, "ran-maps.txt")) && !/not applicable/.test(r3.stdout), r3.status + " " + r3.stdout);
    const p4 = pewp(POS.noProfile, [sw("listing", "on", "owner will send it")]), r4 = cc(p4);
    check("capture-collect: the listing ON over profile-none writes BLOCKED with the question, exit 3, the grid still ran", r4.status === 3 && /BLOCKED: needs position.place/.test(r4.stdout) && fs.existsSync(path.join(p4, "ran-maps.txt")), r4.status + " " + r4.stdout);
    const p5 = pewp(POS.full, [sw("maps", "off", "no grid this month")]), r5 = cc(p5);
    check("capture-collect: maps OFF BY MANAGER runs no grid and says why", r5.status === 0 && !fs.existsSync(path.join(p5, "ran-maps.txt")) && /OFF BY MANAGER: no grid this month/.test(r5.stdout), r5.status + " " + r5.stdout);
    const p6 = pewp(null), r6 = cc(p6);
    check("capture-collect: no position runs the grid as before", r6.status === 0 && fs.existsSync(path.join(p6, "ran-maps.txt")), r6.status + " " + r6.stdout + r6.stderr);
    // --- INDEX-LANE-HALF: the full run asks the index half; off or not applicable hands the collector a skip, never starts the index lane
    W(path.join(home, "src", "collect-amrit.mjs"), 'import fs from "node:fs"; import path from "node:path"; fs.writeFileSync(path.join(process.argv[2], "ran-full.txt"), JSON.stringify({ skip: process.env.OMNIFRAME_COLLECT_SKIP || null }));');
    const cf = (p) => spawnSync(process.execPath, [path.join(dir, "capture-collect.mjs"), p], { encoding: "utf8", timeout: 60000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home, OMNIFRAME_COLLECT_TIMEOUT_MS: "20000", OMNIFRAME_COLLECT_SKIP: "" } });
    const fr = (p) => { const f = path.join(p, "ran-full.txt"); return fs.existsSync(f) ? R(f) : null; };
    const hi = (p) => R(path.join(p, "captures", "local", "halves.json")).halves;
    const f1 = pewp(POS.full, [sw("index", "off", "no index read this month")]), g1 = cf(f1);
    check("capture-collect: full run, index OFF BY MANAGER, tells the collector to skip the index lane, says not applicable and records it", g1.status === 0 && fr(f1)?.skip === "index" && /NOTE index: not applicable: OFF BY MANAGER: no index read this month/.test(g1.stdout) && J(hi(f1)) === J({ index: "not applicable: OFF BY MANAGER: no index read this month" }), g1.status + " " + g1.stdout + g1.stderr + J(fr(f1)) + J(hi(f1)));
    const f2 = pewp({ ...POS.full, site: "none" }), g2 = cf(f2);
    check("capture-collect: full run, site none, tells the collector to skip the index lane and says not applicable: site-none", g2.status === 0 && fr(f2)?.skip === "index" && /NOTE index: not applicable: site-none/.test(g2.stdout), g2.status + " " + g2.stdout + g2.stderr + J(fr(f2)));
    const f3 = pewp({ ...POS.full, site: "none" }, [sw("index", "on", "owner will send it")]), g3 = cf(f3), ll3 = g3.stdout.trim().split("\n").pop();
    check("capture-collect: full run, index ON BY MANAGER over site-none with no site fact, BLOCKED with the question last, exit 3, the collector still ran", g3.status === 3 && /^BLOCKED: needs position\.site: give the live url \| unblocks: /.test(ll3) && fr(f3) !== null && fr(f3).skip === null, g3.status + " " + g3.stdout + g3.stderr + J(fr(f3)));
    const f4 = pewp(POS.full), g4 = cf(f4);
    check("capture-collect: full run, a full position skips no lane and writes no statement", g4.status === 0 && fr(f4)?.skip === null && !/not applicable/.test(g4.stdout) && J(hi(f4)) === J({}), g4.status + " " + g4.stdout + g4.stderr + J(fr(f4)));
    const f5 = pewp(null), g5 = cf(f5);
    check("capture-collect: full run, no position.json skips no lane", g5.status === 0 && fr(f5)?.skip === null && !/not applicable/.test(g5.stdout), g5.status + " " + g5.stdout + g5.stderr + J(fr(f5)));
    // --- LISTING-NOT-LOCAL: a business that is not local but has a profile gets its own profile read in the full run (a second child); a local one keeps its one read in capture-maps
    const PROF = (code) => 'import fs from "node:fs"; import path from "node:path"; fs.mkdirSync(path.join(process.argv[2], "captures", "local"), { recursive: true }); fs.writeFileSync(path.join(process.argv[2], "ran-profile.txt"), "ran"); fs.writeFileSync(path.join(process.argv[2], "captures", "local", "profile.json"), JSON.stringify({ status: "ok" })); process.exit(' + code + ');';
    W(path.join(home, "src", "collect-profile.mjs"), PROF(0));
    const rp = (p) => fs.existsSync(path.join(p, "ran-profile.txt"));
    const POS_NONE_NOT_LOCAL = { ...POS.notLocal, places: [place("p1", "Mockton", "NV", "none", "served")] };
    const l1p = pewp(POS.notLocal), m1 = cf(l1p);
    check("listing-half: full run, not local with a profile, runs collect-profile after the main child, exit 0", m1.status === 0 && fr(l1p) !== null && rp(l1p) && !("listing" in hi(l1p)) && R(path.join(l1p, "captures", "local", "profile.json")).status === "ok", m1.status + " " + m1.stdout + m1.stderr + J(hi(l1p)));
    const l2p = pewp(POS.full), m2 = cf(l2p);
    check("listing-half: full run, local, maps ON, starts no collect-profile", m2.status === 0 && fr(l2p) !== null && !rp(l2p), m2.status + " " + m2.stdout + m2.stderr);
    const l3p = pewp(POS_NONE_NOT_LOCAL, [sw("listing", "on", "owner will send it")]), m3 = cf(l3p), ll = m3.stdout.trim().split("\n").pop();
    check("listing-half: full run, listing ON BY MANAGER over profile-none, BLOCKED last, exit 3, the main child ran, no collect-profile", m3.status === 3 && /^BLOCKED: needs position\.place: give the Google business profile of a place \| unblocks: /.test(ll) && fr(l3p) !== null && !rp(l3p), m3.status + " " + m3.stdout + m3.stderr);
    const l4p = pewp(POS_NONE_NOT_LOCAL), m4 = cf(l4p);
    check("listing-half: full run, profile-none, says not applicable: profile-none and records it", m4.status === 0 && /NOTE listing: not applicable: profile-none/.test(m4.stdout) && hi(l4p).listing === "not applicable: profile-none" && !rp(l4p), m4.status + " " + m4.stdout + m4.stderr + J(hi(l4p)));
    const l5p = pewp(null), m5 = cf(l5p);
    check("listing-half: full run, no position.json, starts no collect-profile", m5.status === 0 && !rp(l5p), m5.status + " " + m5.stdout + m5.stderr);
    const l7p = pewp(POS.full, [sw("maps", "off", "no grid this month")]), m7 = cf(l7p);
    check("listing-half: full run, maps OFF BY MANAGER over a local business, reads the listing once here", m7.status === 0 && rp(l7p), m7.status + " " + m7.stdout + m7.stderr);
    W(path.join(home, "src", "collect-profile.mjs"), PROF(1));
    const l6p = pewp(POS.notLocal), m6 = cf(l6p);
    check("listing-half: a profile child that exits 1 ends the run 1, never dressed as a block", m6.status === 1 && !/^BLOCKED/m.test(m6.stdout), m6.status + " " + m6.stdout + m6.stderr);
    W(path.join(home, "src", "collect-profile.mjs"), PROF(0));

    // --- REVIEWS-DIRECTORIES-HALF: --only reviews reads the directories half
    W(path.join(home, "src", "collect-amrit.mjs"), 'import fs from "node:fs"; import path from "node:path"; fs.writeFileSync(path.join(process.argv[2], "ran-amrit.txt"), "ran"); fs.mkdirSync(path.join(process.argv[2], "captures", "reputation"), { recursive: true }); fs.writeFileSync(path.join(process.argv[2], "captures", "reputation", "stub.json"), JSON.stringify({ rating: 4.5 })); fs.mkdirSync(path.join(process.argv[2], "captures", "autocomplete"), { recursive: true }); fs.writeFileSync(path.join(process.argv[2], "captures", "autocomplete", "stub.json"), JSON.stringify({ suggestions: ["a test"] }));');
    W(path.join(home, "src", "collect-directories.mjs"), 'import fs from "node:fs"; import path from "node:path"; fs.writeFileSync(path.join(process.argv[2], "ran-directories.txt"), "ran");');
    const biz = (p) => { W(path.join(p, "business.json"), { name: "Invented Cafe", industry: "cafe", locations: [{ name: "Fakeville, CA", address: "1 Test Way, Fakeville, CA 90000" }] }); W(path.join(p, "research", "capture-requests.json"), {}); return p; };
    const cr = (p, only = "reviews", env = {}) => spawnSync(process.execPath, [path.join(dir, "capture-collect.mjs"), p, "--only", only], { encoding: "utf8", timeout: 60000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home, OMNIFRAME_COLLECT_TIMEOUT_MS: "20000", ...env } });
    const ran = (p, f) => fs.existsSync(path.join(p, f)), hv = (p) => R(path.join(p, "captures", "local", "halves.json")).halves;
    const q1 = biz(pewp(POS.notLocal)), s1 = cr(q1);
    check("reviews-half: not local runs the reputation entry and no city directory read, exit 0, says not applicable: not-local and records it", s1.status === 0 && ran(q1, "ran-amrit.txt") && !ran(q1, "ran-directories.txt") && /NOTE reviews: city directories: not applicable: not-local/.test(s1.stdout) && !/national business/.test(s1.stdout) && J(hv(q1)) === J({ directories: "not applicable: not-local" }), s1.status + " " + s1.stdout + s1.stderr + J(hv(q1)));
    const q2 = biz(pewp(POS.full)), s2 = cr(q2);
    check("reviews-half: local runs both entries and says nothing", s2.status === 0 && ran(q2, "ran-amrit.txt") && ran(q2, "ran-directories.txt") && !/not applicable/.test(s2.stdout) && J(hv(q2)) === J({}), s2.status + " " + s2.stdout + s2.stderr + J(hv(q2)));
    const q3 = biz(pewp(POS.notLocal, [sw("directories", "on", "owner will send it")])), s3 = cr(q3);
    check("reviews-half: directories ON BY MANAGER over not-local runs both entries, exit 0", s3.status === 0 && ran(q3, "ran-amrit.txt") && ran(q3, "ran-directories.txt") && !/not applicable/.test(s3.stdout) && J(hv(q3)) === J({}), s3.status + " " + s3.stdout + s3.stderr + J(hv(q3)));
    const q4 = biz(pewp(null)), s4 = cr(q4);
    check("reviews-half: no position.json runs both entries as before", s4.status === 0 && ran(q4, "ran-amrit.txt") && ran(q4, "ran-directories.txt") && !/not applicable/.test(s4.stdout), s4.status + " " + s4.stdout + s4.stderr);
    const q5 = biz(pewp(POS.notLocal)), s5 = cr(q5, "demand");
    check("reviews-half: another family on a not-local business reads no directories half", s5.status === 0 && ran(q5, "ran-amrit.txt") && !/city directories/.test(s5.stdout) && !("directories" in hv(q5)), s5.status + " " + s5.stdout + s5.stderr + J(hv(q5)));

  }
  // --- local-run: needs no collector/, so a mutant copy of scripts/ runs it too (else the maps mutant never turns anything red)
  {
    const LR = await import(pathToFileURL(path.join(dir, "local-run.mjs")).href + "?t=" + Math.random());
    const runL = (position, switches, withSite = false, citations = null) => {
      const cwd = path.join(root, "lr" + ++n); const pw = path.join(cwd, "site-checks", "invented-cafe", ".pewp");
      fs.mkdirSync(pw, { recursive: true }); W(path.join(pw, "business.json"), { name: "Invented Cafe", address: "1 Test Way, Fakeville CA", phone: "555-0100" });
      if (citations) W(path.join(pw, "captures", "local", "citations.json"), citations);
      if (position) W(path.join(pw, "position.json"), { position, answers: [] }); if (switches) W(path.join(pw, "switches.json"), switches);
      const siteDir = path.join(cwd, "built"); if (withSite) W(path.join(siteDir, "index.html"), '<html><body><a href="tel:+15559999999">call</a></body></html>');
      const res = LR.runLocal("profile:invented-cafe", { cwd, today: "2026-12-04", site: withSite ? siteDir : null, log: () => {} });
      return { res, summary: R(path.join(res.dir, "summary.json")), report: fs.readFileSync(path.join(res.dir, "report.md"), "utf8"), pw };
    };
    const l1 = runL(POS.noProfile);
    eq("local-run: no profile marks the own listing not applicable, never BLOCKED", l1.summary.parts.profile, "not applicable");
    check("local-run: the report says not applicable: profile-none and the finding", /not applicable: profile-none/.test(l1.report) && /has no Google business profile/.test(l1.report), l1.report);
    eq("local-run: the summary carries the finding", l1.summary.findings, ["has no Google business profile"]);
    check("local-run: the directories half still runs for a local business", l1.summary.parts.nap !== "not applicable", J(l1.summary.parts));
    const l2 = runL(POS.notLocal);
    eq("local-run: not local with no site folder: nothing was read, so nap is BLOCKED, never ok", [l2.summary.parts.nap, l2.summary.parts.profile], ["BLOCKED", "BLOCKED"]);
    check("local-run: that BLOCKED names the missing site and keeps the directories line", /NOT MEASURED, nap: .*no site folder or snapshot/.test(l2.report) && /directories: not applicable: not-local/.test(l2.report), l2.report);
    check("local-run: not local says directories: not applicable: not-local", /directories: not applicable: not-local/.test(l2.report), l2.report);
    const l6 = runL(POS.notLocal, [], true);
    check("local-run: not local still checks the site against the business record (the tel link differs)", /Site \/index\.html: phone is "\+15559999999"/.test(l6.report) && /directories: not applicable: not-local/.test(l6.report), l6.report);
    const l7 = runL(POS.full, [sw("directories", "off", "no directory work this month")], true);
    check("local-run: directories OFF BY MANAGER keeps the site check and says why", /Site \/index\.html: phone/.test(l7.report) && /directories: not applicable: OFF BY MANAGER: no directory work this month/.test(l7.report), l7.report);
    const CIT = [{ directory: "yelp.com", url: "https://yelp.test/x", name: "Invented Cafe", address: "1 Test Way, Fakeville CA", phone: "555-0199", capturedAt: "2026-12-01" }];
    const l9 = runL(POS.full, [], true, CIT), l10 = runL(POS.full, [sw("directories", "off", "no directory work this month")], true, CIT);
    check("local-run: directories ON reads the citations (control)", /Listing differs/.test(l9.report), l9.report);
    check("local-run: directories OFF reads no citation even when a file exists", !/Listing differs/.test(l10.report) && /directories: not applicable: OFF BY MANAGER/.test(l10.report), l10.report);
    const l11 = runL({ ...POS.full, site: "none" }, [], false), l12 = runL({ ...POS.full, site: "none" }, [], false, CIT);
    eq("local-run: site none and no citation read: nap is BLOCKED, never ok", l11.summary.parts.nap, "BLOCKED");
    eq("local-run: site none but a citation read: nap is ok (a half ran and read its input)", l12.summary.parts.nap, "ok");
    const l13 = runL(POS.notLocal, [], true);
    eq("local-run: not local with a site read: nap is ok", l13.summary.parts.nap, "ok");
    const l8 = runL({ ...POS.full, site: "none" }, [], true);
    check("local-run: site none says the site check is not applicable: site-none and the directories half still runs", /site name\/address\/phone: not applicable: site-none/.test(l8.report) && !/Site \/index\.html/.test(l8.report) && !/directories: not applicable/.test(l8.report), l8.report);
    check("local-run: the report says not applicable: not-local", /not applicable: not-local/.test(l2.report), l2.report);
    eq("local-run: not local with a profile url: pack, reviews and grid are not applicable, the profile and nap BLOCKED", l2.summary.parts, { profile: "BLOCKED", pack: "not applicable", nap: "BLOCKED", reviews: "not applicable", grid: "not applicable" });
    check("local-run: not local: the report says pack, reviews and grid not applicable: not-local and never NOT MEASURED, grid", l2.report.includes("- pack: not applicable: not-local") && l2.report.includes("- reviews: not applicable: not-local") && l2.report.includes("- grid: not applicable: not-local") && !l2.report.includes("NOT MEASURED, grid") && !l2.report.includes("NOT MEASURED, pack") && !l2.report.includes("NOT MEASURED, reviews"), l2.report);
    eq("local-run: not local: the first line says map pack not applicable", l2.report.split("\n").find((x) => x.startsWith("**")), "**Business Profile not measured; map pack not applicable; name/address/phone not checked.**");
    eq("local-run: not local: partialLine names profile and nap only", LR.partialLine(l2.summary.parts, l2.res.dir), "PARTIAL: profile, nap not measured (BLOCKED); see " + path.join(l2.res.dir, "report.md"));
    const l14 = runL({ ...POS.notLocal, places: [place("p1", "Mockton", "NV", "none", "served")] }, null, true);
    eq("local-run: not local with no profile and a site folder: the site half ran, nap is ok", l14.summary.parts, { profile: "not applicable", pack: "not applicable", nap: "ok", reviews: "not applicable", grid: "not applicable" });
    check("local-run: not local with no profile: profile-none leads the profile and reviews lines, and the site half is read", l14.report.includes("- profile: not applicable: profile-none") && l14.report.includes("- reviews: not applicable: profile-none") && l14.report.includes("Site /index.html: phone is"), l14.report);
    eq("local-run: not local with no profile and a site folder: partialLine is empty", LR.partialLine(l14.summary.parts, l14.res.dir), "");
    const l3 = runL(POS.full);
    check("local-run: a full position writes no statement", !/not applicable/.test(l3.report) && l3.summary.findings === undefined, l3.report);
    const l4 = runL(null);
    check("local-run: no position writes no statement", !/not applicable/.test(l4.report), l4.report);
    const l5 = runL(POS.noProfile, [sw("listing", "on", "owner will send it")]);
    eq("local-run: the listing ON over profile-none is BLOCKED with the question", l5.summary.parts.profile, "BLOCKED");
    check("local-run: the BLOCKED line names the question", /needs position\.place/.test(l5.report), l5.report);
    check("local-run: partialLine does not call a not applicable half PARTIAL", LR.partialLine({ profile: "not applicable", pack: "ok" }, "d") === "", LR.partialLine({ profile: "not applicable", pack: "ok" }, "d"));
  }
  return results;
}

// Each mutant breaks one line; the named assertions must turn red.
const MUTANTS = [
  { name: "maps: the maps half is not acted on (pack and grid)", patches: [{ file: "local-run.mjs", from: "if (hv.halves.maps.line) out.pack = naOf(", to: "if (false) out.pack = naOf(" }, { file: "local-run.mjs", from: "if (hv.halves.maps.line) { out.grid = naOf(", to: "if (false) { out.grid = naOf(" }], expect: [/^local-run: not local with a profile url: pack, reviews and grid are not applicable/, /^local-run: not local: the report says pack, reviews and grid not applicable/, /^local-run: not local: the first line says map pack not applicable/, /^local-run: not local: partialLine names profile and nap only/, /^local-run: not local with no profile and a site folder: the site half ran, nap is ok/, /^local-run: not local with no profile and a site folder: partialLine is empty/] },
  { name: "cross: profile-none never fires", patches: [{ file: "lib-position.mjs", from: "else fired.push(\"profile-none\");", to: "else { /* never */ }" }], expect: [/^halves: no profile writes not applicable: profile-none/, /^halves: the finding has no Google business profile is written/] },
  { name: "[rdh] :152 ignores the collector home env again", patches: [{ file: "capture-collect.mjs", from: "envHome && fs.existsSync(path.join(envHome, 'src')) ? envHome : path.join(skill, 'collector'), root = path.resolve(pewp), again", to: "path.join(skill, 'collector'), root = path.resolve(pewp), again" }], expect: [/^reviews-half: not local/, /^reviews-half: local runs both/, /^reviews-half: directories ON/, /^reviews-half: no position/, /^reviews-half: another family/] },
  { name: "[rdh] reviews drop of collect-directories removed", patches: [{ file: "capture-collect.mjs", from: "dirOff = !d.on;", to: "dirOff = false;" }], expect: [/^reviews-half: not local/] },
  { name: "[rdh] reviews halves are not recorded", patches: [{ file: "capture-collect.mjs", from: "recordHalves(root, h);\n    const d = h.halves.directories;", to: "const d = h.halves.directories;" }], expect: [/^reviews-half: not local/] },
  { name: "[rdh] halves are read for every family", patches: [{ file: "capture-collect.mjs", from: "if (fam.row === 'reviews') {   // the directories half", to: "if (true) {   // the directories half" }], expect: [/^reviews-half: another family/] },
];

if (isMain(import.meta.url) && A.includes("--help")) { console.log("usage: node test-position-halves.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
if (isMain(import.meta.url)) process.exit(await main({ label: "POSITION HALVES", scenarios, MUTANTS, scriptsDir, argv: A }));
